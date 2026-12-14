const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const { renderDashboardHtml } = require("./dashboard");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = 7 * 1024 * 1024;
const DEFAULT_DEDUP_TTL_MS = 15 * 60 * 1000;
const MAX_DEDUP_ENTRIES = 500;
const DEFAULT_JID_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_MAX_QUEUE_DEPTH = 20;
const DEFAULT_LOOKUP_TIMEOUT_MS = 2500;
const DEFAULT_MIN_SEND_INTERVAL_MS = 0;
const MAX_MIN_SEND_INTERVAL_MS = 15000;
const MAX_WHATSAPP_CAPTION_LENGTH = 1024;
const MAX_VERIFIED_UPI_URL_LENGTH = 512;

function normalizeWhatsappNumber(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !/^[+\d\s()-]+$/.test(trimmed)) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  if (!hasPlus) {
    if (/^[6-9]\d{9}$/.test(digits)) {
      return `91${digits}`;
    }
    if (/^0[6-9]\d{9}$/.test(digits)) {
      return `91${digits.slice(1)}`;
    }
  }

  if (digits.length < 10 || digits.length > 15 || digits.startsWith("0")) {
    return null;
  }
  return digits;
}

function formatWhatsappDisplay(digits) {
  if (!digits) return "";
  if (/^91[6-9]\d{9}$/.test(digits)) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

function maskPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length <= 4) return "••••";
  return `••••${digits.slice(-4)}`;
}

function sanitizeText(value, maxLen = 120) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function parseInrMinorUnits(value) {
  const text = String(value || "").trim().replace(/[₹,\s]/g, "");
  const match = text.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const rupees = Number.parseInt(match[1], 10);
  const paise = Number.parseInt((match[2] || "").padEnd(2, "0"), 10);
  if (!Number.isSafeInteger(rupees) || !Number.isSafeInteger(paise)) return null;
  const total = rupees * 100 + paise;
  return total > 0 && total <= 10_000_000_00 ? total : null;
}

/**
 * Accept only an exact standard UPI payment intent recovered from the official
 * QR image. This bridge never builds an intent, substitutes a payee, or sends
 * a collect request to a customer's number.
 */
function validateVerifiedUpiPayUrl(rawUrl, expectedAmountText) {
  if (typeof rawUrl !== "string" || rawUrl.length < 16 || rawUrl.length > MAX_VERIFIED_UPI_URL_LENGTH) return null;
  if (/[\u0000-\u001f\u007f\s]/.test(rawUrl)) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch (_) {
    return null;
  }
  if (url.protocol !== "upi:" || url.hostname.toLowerCase() !== "pay" || url.hash) return null;

  const pa = String(url.searchParams.get("pa") || "").trim();
  const pn = String(url.searchParams.get("pn") || "").trim();
  const amount = parseInrMinorUnits(url.searchParams.get("am"));
  const currency = String(url.searchParams.get("cu") || "").trim().toUpperCase();
  const transactionRef = String(url.searchParams.get("tr") || "").trim();
  const expectedAmount = parseInrMinorUnits(expectedAmountText);

  if (!/^[A-Za-z0-9._-]{2,128}@[A-Za-z0-9.-]{2,128}$/.test(pa)) return null;
  if (!pn || pn.length > 80 || /[\u0000-\u001f\u007f]/.test(pn)) return null;
  if (!amount || !expectedAmount || amount !== expectedAmount || currency !== "INR") return null;
  if (!/^[A-Za-z0-9._-]{4,128}$/.test(transactionRef)) return null;

  return url.toString();
}

function cropPngAroundCenter(png, scale) {
  const width = Math.max(1, Math.floor(png.width * scale));
  const height = Math.max(1, Math.floor(png.height * scale));
  const left = Math.floor((png.width - width) / 2);
  const top = Math.floor((png.height - height) / 2);
  const cropped = new PNG({ width, height });

  for (let y = 0; y < height; y += 1) {
    const from = ((top + y) * png.width + left) * 4;
    const to = y * width * 4;
    png.data.copy(cropped.data, to, from, from + width * 4);
  }
  return cropped;
}

function decodeQrText(png) {
  const decoded = jsQR(png.data, png.width, png.height, { inversionAttempts: "attemptBoth" });
  return decoded?.data || null;
}

function extractVerifiedUpiPayUrlFromPng(pngBuffer, expectedAmountText) {
  try {
    const png = PNG.sync.read(pngBuffer);
    // Normal cropped payment-card captures decode directly. Full-tab captures
    // can leave the QR too small, so retry two center crops without ever
    // changing the image that will actually be sent to WhatsApp.
    const candidates = [png, cropPngAroundCenter(png, 0.82), cropPngAroundCenter(png, 0.66)];
    for (const candidate of candidates) {
      const verified = validateVerifiedUpiPayUrl(decodeQrText(candidate), expectedAmountText);
      if (verified) return verified;
    }
    return null;
  } catch (_) {
    return null;
  }
}

function formatRecipientLogLabel({ whatsappNumber, contactPerson, paymentDetails } = {}) {
  const masked = maskPhone(whatsappNumber);
  const safeContact = sanitizeText(contactPerson || "", 60);
  if (safeContact) {
    return `${masked} (${safeContact.toUpperCase()}'S PAYMENT)`;
  }
  const safePilgrims = sanitizeText(paymentDetails?.pilgrimNames || "", 60);
  if (safePilgrims) {
    return `${masked} (${safePilgrims})`;
  }
  return masked;
}

function formatDashboardRecipientLabel({ whatsappNumber, contactPerson, paymentDetails } = {}) {
  const fullNumber = formatWhatsappDisplay(whatsappNumber);
  const cleanName = sanitizeText(contactPerson || "", 60)
    .replace(/'s\s+payment$/i, "")
    .trim();
  const safeName = cleanName || sanitizeText(paymentDetails?.pilgrimNames || "", 60);
  if (fullNumber && safeName) {
    return `${fullNumber} (${safeName})`;
  }
  return fullNumber || safeName || maskPhone(whatsappNumber);
}

function loadOrCreateToken(baseDir) {
  if (process.env.TTD_BRIDGE_TOKEN && String(process.env.TTD_BRIDGE_TOKEN).trim().length >= 16) {
    return String(process.env.TTD_BRIDGE_TOKEN).trim();
  }
  const tokenPath = path.join(baseDir, ".bridge-token");
  try {
    const existing = fs.readFileSync(tokenPath, "utf8").trim();
    if (/^[0-9a-f]{32,}$/i.test(existing) || existing.length >= 24) {
      try {
        fs.chmodSync(tokenPath, 0o600);
      } catch (_) {}
      return existing;
    }
  } catch (_) {}
  const token = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(tokenPath, `${token}\n`, { mode: 0o600, encoding: "utf8" });
  try {
    fs.chmodSync(tokenPath, 0o600);
  } catch (_) {}
  return token;
}

function findSiblingExtensionDirs(baseDir, explicitDirs = []) {
  const candidates = new Set();
  const addCandidate = (dir) => {
    const clean = String(dir || "").trim();
    if (clean) candidates.add(path.resolve(clean));
  };
  if (Array.isArray(explicitDirs)) {
    for (const dir of explicitDirs) addCandidate(dir);
  } else if (typeof explicitDirs === "string") {
    addCandidate(explicitDirs);
  }
  if (process.env.TTD_BRIDGE_EXTENSION_DIR) {
    addCandidate(process.env.TTD_BRIDGE_EXTENSION_DIR);
  }

  if (baseDir) {
    const parentDir = path.dirname(path.resolve(baseDir));
    try {
      const entries = fs.readdirSync(parentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const fullDir = path.join(parentDir, entry.name);
        const manifestPath = path.join(fullDir, "manifest.json");
        try {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
          if (String(manifest?.name || "").toLowerCase().includes("ttd fast-book")) {
            candidates.add(fullDir);
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  return Array.from(candidates).filter((dir) => {
    try {
      return fs.statSync(path.join(dir, "manifest.json")).isFile();
    } catch (_) {
      return false;
    }
  });
}

/**
 * Writes the current bridge URL and token into sibling extension folder(s) (gitignored local file).
 */
function syncExtensionBridgeConfig({
  baseDir,
  bridgeUrl = "http://127.0.0.1:3847",
  bridgeToken,
  extensionDirs = [],
  fileName = "wa-bridge.local.json",
  logger = console,
} = {}) {
  const cleanToken = String(bridgeToken || "").trim();
  if (cleanToken.length < 16) {
    throw new Error("syncExtensionBridgeConfig requires a strong bridgeToken");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(String(bridgeUrl || "http://127.0.0.1:3847"));
  } catch (_) {
    throw new Error("syncExtensionBridgeConfig requires a valid loopback URL");
  }
  if (!isLoopbackHost(parsedUrl.hostname)) {
    throw new Error(`Refusing non-loopback bridgeUrl in extension sync: ${parsedUrl.hostname}`);
  }

  const dirs = findSiblingExtensionDirs(baseDir, extensionDirs);
  const writtenPaths = [];
  const payloadText = `${JSON.stringify(
    {
      bridgeUrl: parsedUrl.origin,
      bridgeToken: cleanToken,
      updatedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`;

  for (const dir of dirs) {
    const targetPath = path.join(dir, fileName);
    try {
      fs.writeFileSync(targetPath, payloadText, { mode: 0o600, encoding: "utf8" });
      try {
        fs.chmodSync(targetPath, 0o600);
      } catch (_) {}
      writtenPaths.push(targetPath);
    } catch (err) {
      logger?.warn?.(`[WA-Bridge] Could not sync ${fileName} to ${path.basename(dir)}: ${err?.message || "write error"}`);
    }
  }
  return { writtenPaths };
}

function verifyBridgeToken(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  const a = provided.trim();
  const b = expected.trim();
  if (!a || !b) return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function decodePngDataUrl(rawDataUrl) {
  if (typeof rawDataUrl !== "string") {
    throw new Error("Missing QR PNG payload");
  }
  const match = rawDataUrl.trim().match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error("QR payload must be a valid image/png data URL");
  }
  const estimatedBytes = Math.floor((match[1].length * 3) / 4);
  if (estimatedBytes > MAX_PNG_BYTES) {
    throw new Error("QR PNG exceeds 5 MB limit");
  }
  const buffer = Buffer.from(match[1], "base64");
  if (buffer.length <= PNG_MAGIC.length || buffer.length > MAX_PNG_BYTES) {
    throw new Error("Invalid QR PNG buffer size");
  }
  if (!buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw new Error("QR payload does not match PNG header signature");
  }
  return buffer;
}

const ACRONYM_PARENS_RE = /^(?:apd|agp|pld|sed|ssd|spat|sri\s*pat|virtual|edip|ttd)$/i;

function parseSevaMetadata(rawService, refNo = "", routePath = "") {
  const cleaned = sanitizeText(String(rawService || "").replace(/^#+/, ""), 100);
  const ref = String(refNo || "").trim().toUpperCase();
  const route = String(routePath || "").trim().toLowerCase();

  let sevaTitle = cleaned;
  let templeLabel = "";
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^()]{2,80})\)\s*$/);
  if (parenMatch) {
    const outer = parenMatch[1].trim();
    const inner = parenMatch[2].trim();
    if (!ACRONYM_PARENS_RE.test(inner)) {
      sevaTitle = outer;
      templeLabel = inner;
    }
  }
  const normalizedSeva = sevaTitle.replace(/^Arjitha\s*Seva\s*[—:-]+\s*/i, "").trim();

  let serviceCode = "";
  if (ref.startsWith("IDJP") || route.includes("/spat/") || route.includes("/ssdpat/")) serviceCode = "SPAT";
  else if (ref.startsWith("IDJ")) serviceCode = "SED";
  else if (ref.startsWith("IAJV") || route.includes("/accommodation/")) serviceCode = "ACCOM";
  else if (ref.startsWith("AS") || route.includes("/arjitha-seva/")) serviceCode = "ARJITHA";
  else if (ref.startsWith("APD") || route.includes("/apd/") || route.includes("/agp/")) serviceCode = "APD";
  else if (route.includes("/virtual-seva/")) serviceCode = "VIRTUAL";
  else if (route.includes("/pld/")) serviceCode = "PLD";
  else if (route.includes("/infant-darshan/")) serviceCode = "INFANT";
  else if (route.includes("/hundi/")) serviceCode = "HUNDI";

  if (!serviceCode) {
    const svc = cleaned.toLowerCase();
    if (!svc) serviceCode = "";
    else if (svc.includes("virtual seva") || svc === "virtual") serviceCode = "VIRTUAL";
    else if (svc.includes("privilege darshan") || svc === "pld") serviceCode = "PLD";
    else if (svc.includes("infant darshan")) serviceCode = "INFANT";
    else if (svc.includes("hundi")) serviceCode = "HUNDI";
    else if (
      svc.includes("padmavathi") ||
      svc.includes("sri pat") ||
      svc.includes("sripat") ||
      svc.includes("slotted sarva darshan") ||
      svc.includes("spat")
    ) {
      serviceCode = "SPAT";
    } else if (svc.includes("sarva darshanam") || svc.includes("sarva darshan")) serviceCode = "SSD";
    else if (svc.includes("accommodation") || svc.includes("accom")) serviceCode = "ACCOM";
    else if (svc.includes("angapradakshinam") || svc.includes("(apd)") || svc === "apd" || svc === "agp") serviceCode = "APD";
    else if (svc.includes("special entry") || svc === "sed") serviceCode = "SED";
    else if (
      svc.includes("arjitha") ||
      svc.includes("seva") ||
      svc.includes("suprabhat") ||
      svc.includes("thomala") ||
      svc.includes("archana") ||
      svc.includes("kalyano") ||
      svc.includes("unjal") ||
      svc.includes("brahmotsav") ||
      svc.includes("sahasra") ||
      svc.includes("vasanthotsav") ||
      svc.includes("pavitrotsav") ||
      svc.includes("astadala") ||
      svc.includes("nijapada")
    ) {
      serviceCode = "ARJITHA";
    } else {
      serviceCode = "OTHER";
    }
  }

  return {
    serviceCode,
    sevaTitle: normalizedSeva || sevaTitle || cleaned,
    templeLabel,
  };
}

function sanitizeLinkingQr(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const size = Number(raw.size);
  if (!Number.isInteger(size) || size < 17 || size > 177) return null;
  if (!Array.isArray(raw.rows) || raw.rows.length !== size) return null;
  const cleanRows = [];
  for (const row of raw.rows) {
    if (typeof row !== "string" || row.length !== size || !/^[01]+$/.test(row)) {
      return null;
    }
    cleanRows.push(row);
  }
  return { size, rows: cleanRows };
}

function sanitizePaymentDetails(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const countNum = Number(raw.pilgrimCount);
  const pilgrimCount =
    Number.isInteger(countNum) && countNum > 0 && countNum <= 50 ? countNum : 0;

  let pilgrimNames = "";
  if (Array.isArray(raw.pilgrimNames)) {
    const cleanNames = raw.pilgrimNames
      .map((n) => sanitizeText(String(n || ""), 40))
      .filter(Boolean)
      .slice(0, 6);
    pilgrimNames = sanitizeText(cleanNames.join(", "), 140);
  } else if (typeof raw.pilgrimNames === "string") {
    pilgrimNames = sanitizeText(raw.pilgrimNames, 140);
  }

  return {
    serviceLabel: sanitizeText(raw.serviceLabel || "", 80),
    dateLabel: sanitizeText(raw.dateLabel || "", 40),
    slotLabel: sanitizeText(raw.slotLabel || "", 40),
    ticketId: sanitizeText(String(raw.ticketId || "").replace(/^#+/, ""), 40),
    pilgrimCount,
    pilgrimNames,
    addonsText: sanitizeText(raw.addonsText || "", 60),
  };
}

const DEFAULT_WA_TIMER_BUFFER_SECONDS = 150;
const MAX_TRACKED_PAYMENT_TIMER_SECONDS = 3600;

function findPaymentTimerMatch(timerText) {
  const safe = sanitizeCaptionFragment(timerText, 64);
  if (!safe) return null;
  const re = /(?<![\d:])\b(\d{1,2}):(\d{2})\b(?![:\d])(?!\s*(?:am|pm)\b)/gi;
  let match;
  while ((match = re.exec(safe)) !== null) {
    const idx = match.index;
    // Reject negative-number forms ("-01:00", " -01:00") while allowing word-hyphen punctuation ("Timer-06:12").
    if (idx > 0 && safe[idx - 1] === "-") {
      const chBeforeHyphen = idx >= 2 ? safe[idx - 2] : "";
      if (!/[A-Za-z]/.test(chBeforeHyphen)) {
        continue;
      }
    }
    const mins = Number.parseInt(match[1], 10);
    const secs = Number.parseInt(match[2], 10);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs < 0 || secs >= 60) {
      return null;
    }
    return { safe, index: idx, rawMatch: match[0], totalSeconds: mins * 60 + secs };
  }
  return null;
}

function parsePaymentTimerSeconds(timerText) {
  const hit = findPaymentTimerMatch(timerText);
  return hit ? hit.totalSeconds : null;
}

function sanitizeCaptionFragment(value, maxLen = 120) {
  return sanitizeText(String(value || "").replace(/[*_~`<>]/g, " "), maxLen);
}

/**
 * Subtract a safety buffer (default 2.5 mins) from the WhatsApp caption timer
 * so recipients pay ahead of TTD's real QR cutoff without altering TTD UI/QR.
 */
function formatBufferedTimerText(timerText, bufferSeconds = DEFAULT_WA_TIMER_BUFFER_SECONDS) {
  const safe = sanitizeCaptionFragment(timerText, 64);
  if (!safe) return "";
  const hit = findPaymentTimerMatch(safe);
  if (!hit) return safe;
  const offset = Number.isFinite(bufferSeconds)
    ? Math.max(0, Math.floor(bufferSeconds))
    : DEFAULT_WA_TIMER_BUFFER_SECONDS;
  if (hit.totalSeconds <= offset) {
    return "Approve payment immediately";
  }
  const bufferedSeconds = hit.totalSeconds - offset;
  const outMins = String(Math.floor(bufferedSeconds / 60)).padStart(2, "0");
  const outSecs = String(bufferedSeconds % 60).padStart(2, "0");
  return `${hit.safe.slice(0, hit.index)}${outMins}:${outSecs}${hit.safe.slice(hit.index + hit.rawMatch.length)}`;
}

const RECEIPT_DIVIDER = "──────────";

function formatReceiptTimerLabel(bufferedTimerText) {
  const clean = sanitizeText(bufferedTimerText || "", 64);
  if (!clean) return "";
  const withinMatch = clean.match(/^Approve\s+payment\s+within\s+(.+)$/i);
  if (withinMatch) return `Pay within: ${withinMatch[1]}`;
  if (/immediately/i.test(clean)) return "Pay now: Immediately";
  return `Pay within: ${clean}`;
}

function buildCaption({ contactPerson, amountText, timerText, paymentDetails, verifiedUpiPayUrl } = {}) {
  const safeName = sanitizeCaptionFragment(contactPerson, 80);
  const safeAmount = sanitizeCaptionFragment(amountText, 40);
  const safeTimerLabel = formatReceiptTimerLabel(formatBufferedTimerText(timerText));
  const details = sanitizePaymentDetails(paymentDetails);

  const safeService = sanitizeCaptionFragment(details.serviceLabel, 80);
  const safeDate = sanitizeCaptionFragment(details.dateLabel, 40);
  const safeSlot = sanitizeCaptionFragment(details.slotLabel, 40);
  const safeTicket = sanitizeText(String(details.ticketId || "").replace(/[`<>]/g, ""), 40);
  const safePilgrims = sanitizeCaptionFragment(details.pilgrimNames, 140);
  const safeAddons = sanitizeCaptionFragment(details.addonsText, 60);

  const header = [
    "🧾 *TTD PAYMENT RECEIPT*",
    "_Tirumala Tirupati Devasthanams_",
    RECEIPT_DIVIDER,
  ].join("\n");

  const metaAndItems = [];
  if (safeTicket) {
    metaAndItems.push(`🎫 *Ticket:* \`#${safeTicket}\``);
  }
  if (safeDate && safeSlot) {
    metaAndItems.push(`📅 *Slot:* ${safeDate} • ${safeSlot}`);
  } else if (safeDate) {
    metaAndItems.push(`📅 *Date:* ${safeDate}`);
  } else if (safeSlot) {
    metaAndItems.push(`⏰ *Slot:* ${safeSlot}`);
  }
  if (safeName) {
    metaAndItems.push(`👤 *Customer:* ${safeName}`);
  }
  const qtySuffix = details.pilgrimCount > 0 ? ` (×${details.pilgrimCount})` : "";
  if (safeService) {
    metaAndItems.push(`🛕 *Service:* ${safeService}${qtySuffix}`);
  } else if (details.pilgrimCount > 0) {
    metaAndItems.push(`🛕 *Booking:* ${details.pilgrimCount} Pilgrim${details.pilgrimCount === 1 ? "" : "s"}`);
  }
  if (details.pilgrimCount > 0 && safePilgrims) {
    metaAndItems.push(`👥 *Pilgrims (${details.pilgrimCount}):* ${safePilgrims}`);
  } else if (safePilgrims) {
    metaAndItems.push(`👥 *Pilgrims:* ${safePilgrims}`);
  }
  if (safeAddons) {
    metaAndItems.push(`✨ *Add-ons:* ${safeAddons}`);
  }

  const footerLines = [RECEIPT_DIVIDER];
  if (safeAmount) {
    footerLines.push(`💰 *TOTAL: ${safeAmount}*`);
  }
  if (safeTimerLabel) {
    footerLines.push(`⏳ *${safeTimerLabel}*`);
  }
  footerLines.push(
    verifiedUpiPayUrl
      ? "> _Pay via Official UPI — Tap link below or scan QR:_"
      : "> _Pay via Official UPI — Scan QR in GPay / PhonePe_",
  );
  const footerCore = footerLines.join("\n");
  const urlBlock = verifiedUpiPayUrl ? `\n\n${verifiedUpiPayUrl}` : "";

  const detailsBlock = metaAndItems.join("\n");
  const full = [header, detailsBlock, footerCore].filter(Boolean).join("\n") + urlBlock;
  if (full.length <= MAX_WHATSAPP_CAPTION_LENGTH) return full;

  // Compact middle details inside budget while keeping receipt footer & verified UPI link intact.
  const fixedLen = header.length + footerCore.length + urlBlock.length + 2;
  const budget = Math.max(0, MAX_WHATSAPP_CAPTION_LENGTH - fixedLen);
  if (budget <= 4) {
    return `${header}\n${footerCore}${urlBlock}`.slice(0, MAX_WHATSAPP_CAPTION_LENGTH);
  }
  const trimmedDetails = detailsBlock.length > budget
    ? `${detailsBlock.slice(0, budget - 1).trimEnd()}…`
    : detailsBlock;
  return [header, trimmedDetails, footerCore].filter(Boolean).join("\n") + urlBlock;
}

function parseAndValidateSendRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Invalid JSON request body");
  }
  const whatsappNumber = normalizeWhatsappNumber(String(body.whatsappNumber || ""));
  if (!whatsappNumber) {
    throw new Error("Invalid recipient WhatsApp number");
  }
  const pngBuffer = decodePngDataUrl(body.qrDataUrl);
  const contactPerson = sanitizeText(body.contactPerson || "", 80);
  const amountText = sanitizeText(body.amountText || "", 40);
  const timerText = sanitizeText(body.timerText || "", 64);
  const paymentDetails = sanitizePaymentDetails(body.paymentDetails);
  const dedupKey = sanitizeText(body.dedupKey || "", 160);
  const verifiedUpiPayUrl = extractVerifiedUpiPayUrlFromPng(pngBuffer, amountText);
  return {
    whatsappNumber,
    jid: `${whatsappNumber}@s.whatsapp.net`,
    pngBuffer,
    contactPerson,
    amountText,
    timerText,
    paymentDetails,
    dedupKey,
    caption: buildCaption({ contactPerson, amountText, timerText, paymentDetails, verifiedUpiPayUrl }),
  };
}

function isLoopbackHost(host) {
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
}

function isAllowedHostHeader(hostHeader) {
  if (typeof hostHeader !== "string" || !hostHeader.trim()) {
    return true;
  }
  const raw = hostHeader.trim().toLowerCase();
  if (raw.startsWith("[")) {
    const endIdx = raw.indexOf("]");
    if (endIdx < 0) return false;
    const bracketedHost = raw.slice(1, endIdx);
    const rest = raw.slice(endIdx + 1);
    if (rest && !/^:\d+$/.test(rest)) return false;
    return bracketedHost === "::1";
  }
  const colonIdx = raw.lastIndexOf(":");
  const hostname = colonIdx >= 0 && /^\d+$/.test(raw.slice(colonIdx + 1))
    ? raw.slice(0, colonIdx)
    : raw;
  return hostname === "127.0.0.1" || hostname === "localhost";
}

function isAllowedOriginHeader(originHeader) {
  if (typeof originHeader !== "string" || !originHeader.trim()) {
    return true;
  }
  const origin = originHeader.trim();
  if (origin.startsWith("chrome-extension://")) {
    return /^chrome-extension:\/\/[a-p]{32}$/i.test(origin) || origin.length > "chrome-extension://".length;
  }
  return /^http:\/\/127\.0\.0\.1(?::\d+)?$/i.test(origin);
}

function withTimeout(promise, timeoutMs, timeoutMessage = "Operation timed out", timeoutCode = "ETIMEDOUT") {
  const ms = Number(timeoutMs);
  if (!Number.isFinite(ms) || ms <= 0) {
    return Promise.resolve(promise);
  }
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(timeoutMessage);
      err.code = timeoutCode;
      err.isTimeout = true;
      reject(err);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function delayMs(ms) {
  const wait = Math.max(0, Number(ms) || 0);
  if (wait <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, wait));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on("data", (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        aborted = true;
        const err = new Error("Payload too large");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : null);
      } catch (_) {
        const err = new Error("Malformed JSON body");
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on("error", (err) => {
      if (!aborted) reject(err);
    });
  });
}

function writeJson(res, statusCode, data, origin = "") {
  if (res.writableEnded || res.destroyed) return;
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && isAllowedOriginHeader(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  headers["Access-Control-Allow-Headers"] = "Content-Type, X-TTD-Bridge-Token, X-TTD-Dashboard-Token";
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(data));
}

/**
 * Classifies Baileys WebSocket disconnect status codes into reconnect policy.
 * @param {number|undefined} statusCode
 * @param {Record<string, number>} [disconnectEnum]
 * @returns {{ shouldReconnect: boolean, clearJidCache: boolean, reasonLabel: string, baseDelayMs: number }}
 */
function classifyDisconnectReason(statusCode, disconnectEnum = {}) {
  const code = Number(statusCode);
  const policyByCode = new Map([
    [Number(disconnectEnum.loggedOut ?? 401), { shouldReconnect: false, clearJidCache: true, reasonLabel: "loggedOut", baseDelayMs: 0 }],
    [Number(disconnectEnum.forbidden ?? 403), { shouldReconnect: false, clearJidCache: true, reasonLabel: "forbidden", baseDelayMs: 0 }],
    [Number(disconnectEnum.connectionReplaced ?? 440), { shouldReconnect: false, clearJidCache: false, reasonLabel: "connectionReplaced", baseDelayMs: 0 }],
    [Number(disconnectEnum.multideviceMismatch ?? 411), { shouldReconnect: false, clearJidCache: true, reasonLabel: "multideviceMismatch", baseDelayMs: 0 }],
    [Number(disconnectEnum.restartRequired ?? 515), { shouldReconnect: true, clearJidCache: false, reasonLabel: "restartRequired", baseDelayMs: 1000 }],
    [Number(disconnectEnum.badSession ?? 500), { shouldReconnect: true, clearJidCache: false, reasonLabel: "badSession", baseDelayMs: 3000 }],
  ]);
  return policyByCode.get(code) || {
    shouldReconnect: true,
    clearJidCache: false,
    reasonLabel: "transient",
    baseDelayMs: 1500,
  };
}

/**
 * Computes bounded reconnect delay with capped exponential backoff.
 */
function computeReconnectDelayMs(
  attempt,
  { baseMs = 1500, maxMs = 30000, jitterMs = 250, randomFn = Math.random } = {},
) {
  const safeAttempt = Math.max(0, Number(attempt) || 0);
  const safeBase = Math.max(100, Number(baseMs) || 1500);
  const safeMax = Math.max(safeBase, Number(maxMs) || 30000);
  const exp = Math.min(safeMax, safeBase * (2 ** Math.min(safeAttempt, 6)));
  const safeJitter = Math.max(0, Number(jitterMs) || 0);
  const jitter = safeJitter > 0 ? Math.floor((Number(randomFn()) || 0) * safeJitter) : 0;
  return Math.min(safeMax, exp + jitter);
}

/**
 * In-memory bounded JID lookup cache so repeated sends reuse verified JIDs without caching transient errors.
 */
function createJidResolver({
  cacheStore = null,
  ttlMs = DEFAULT_JID_CACHE_TTL_MS,
  maxEntries = 500,
  lookupTimeoutMs = DEFAULT_LOOKUP_TIMEOUT_MS,
  getAccountKey = () => "default",
  logger = console,
} = {}) {
  const cache = cacheStore || createMemoryCacheStore({ ttlMs, maxEntries });

  function buildKey(whatsappNumber) {
    const acct = String((typeof getAccountKey === "function" ? getAccountKey() : getAccountKey) || "default").trim() || "default";
    return `${acct}:${whatsappNumber}`;
  }

  return {
    async resolve(whatsappNumber, lookupFn, fallbackJid) {
      const cleanNumber = String(whatsappNumber || "").trim();
      const defaultJid = fallbackJid || `${cleanNumber}@s.whatsapp.net`;
      const cacheKey = buildKey(cleanNumber);
      const cached = cache.get(cacheKey);
      if (cached && cached.verified === true && typeof cached.jid === "string" && cached.jid) {
        return { jid: cached.jid, cached: true, verified: true };
      }

      if (typeof lookupFn !== "function") {
        // Never fabricate confirmed validity or populate cache without an actual lookup function.
        return { jid: defaultJid, cached: false, verified: false };
      }

      let results;
      try {
        results = await withTimeout(
          Promise.resolve().then(() => lookupFn(cleanNumber)),
          lookupTimeoutMs,
          "WhatsApp JID lookup timed out",
          "EJIDTIMEOUT",
        );
      } catch (err) {
        if (String(err?.message || "").includes("not registered")) {
          cache.del(cacheKey);
          throw err;
        }
        // Safeguard 4: transient failures must never be cached or marked as confirmed valid.
        logger?.warn?.(
          `[WA-Bridge] Transient JID lookup issue for ${maskPhone(cleanNumber)}: ${err?.message || "lookup error"}`,
        );
        return { jid: defaultJid, cached: false, verified: false, lookupError: err?.message || "lookup error" };
      }

      const entry = Array.isArray(results) ? results[0] : results;
      if (entry && entry.exists === false) {
        cache.del(cacheKey);
        throw new Error("Recipient number is not registered on WhatsApp");
      }

      if (entry && entry.exists === true) {
        const resolvedJid = typeof entry.jid === "string" && entry.jid.trim() ? entry.jid.trim() : defaultJid;
        cache.set(cacheKey, { jid: resolvedJid, verified: true, cachedAt: Date.now() });
        return { jid: resolvedJid, cached: false, verified: true };
      }

      // Ambiguous or empty lookup response — use default JID for this send only, never cache as verified.
      return { jid: defaultJid, cached: false, verified: false };
    },
    invalidate(whatsappNumber) {
      const cleanNumber = String(whatsappNumber || "").trim();
      if (!cleanNumber) return;
      cache.del(buildKey(cleanNumber));
    },
    clear() {
      cache.flushAll();
    },
  };
}

function parseAndValidateBookingLogRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Invalid JSON request body");
  }

  const rawStatus = sanitizeText(String(body.status || ""), 24).toUpperCase();
  if (!["SUCCESS", "FAILED", "PENDING"].includes(rawStatus)) {
    throw new Error("status must be SUCCESS, FAILED, or PENDING");
  }

  const bookingRefNo = sanitizeText(
    String(body.bookingRefNo || "").replace(/^#+/, ""),
    48,
  );
  if (bookingRefNo && !/^[A-Za-z0-9_-]{4,48}$/.test(bookingRefNo)) {
    throw new Error("Invalid bookingRefNo format");
  }

  const ticketId = sanitizeText(
    String(body.ticketId || "").replace(/^#+/, ""),
    48,
  );
  if (ticketId && !/^[A-Za-z0-9_-]{1,48}$/.test(ticketId)) {
    throw new Error("Invalid ticketId format");
  }

  if (!bookingRefNo && !ticketId) {
    throw new Error("Missing stable bookingRefNo or ticketId");
  }

  const service = sanitizeText(String(body.service || body.serviceType || "TTD Booking"), 80) || "TTD Booking";
  const amountText = sanitizeText(String(body.amountText || ""), 40);
  const txnDateTime = sanitizeText(String(body.txnDateTime || ""), 64);
  const slotDate = sanitizeText(String(body.slotDate || ""), 32);
  const slotTime = sanitizeText(String(body.slotTime || ""), 32);

  let routePath = sanitizeText(String(body.routePath || ""), 160);
  if (routePath) {
    if (/^https?:\/\//i.test(routePath)) {
      try {
        routePath = new URL(routePath).pathname;
      } catch (_) {
        routePath = routePath.split(/[?#]/)[0];
      }
    } else {
      routePath = routePath.split(/[?#]/)[0];
    }
    if (routePath && !routePath.startsWith("/")) {
      routePath = `/${routePath}`;
    }
    routePath = sanitizeText(routePath, 120);
  }

  return {
    status: rawStatus,
    service,
    bookingRefNo,
    ticketId,
    amountText,
    txnDateTime,
    slotDate,
    slotTime,
    routePath,
  };
}

function parseRequestCookies(cookieHeader) {
  const out = {};
  const raw = String(cookieHeader || "");
  if (!raw) return out;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch (_) {
        out[key] = val;
      }
    }
  }
  return out;
}

function createBridgeServer({
  host = "127.0.0.1",
  port = 3847,
  expectedToken,
  getSocketState = () => ({ connected: false, selfPhoneMasked: "" }),
  waitForConnectionFn = null,
  sendImageFn,
  resolveJidFn = null,
  logBookingFn = null,
  getDashboardBookingsFn = null,
  sentDedupFilePath = "",
  qrHistoryDir = "",
  nowFn = () => Date.now(),
  logger = console,
  dedupTtlMs = DEFAULT_DEDUP_TTL_MS,
  minSendIntervalMs = DEFAULT_MIN_SEND_INTERVAL_MS,
  maxQueueDepth = DEFAULT_MAX_QUEUE_DEPTH,
  sendTimeoutMs = 0,
  sendExecutionTimeoutMs = 0,
} = {}) {
  if (!isLoopbackHost(host)) {
    throw new Error(`Refusing to bind WhatsApp bridge to non-loopback host: ${host}`);
  }
  const resolveExpectedToken = typeof expectedToken === "function"
    ? () => String(expectedToken() || "").trim()
    : () => String(expectedToken || "").trim();
  const initialToken = resolveExpectedToken();
  if (initialToken.length < 16) {
    throw new Error("Bridge requires a strong expectedToken");
  }
  if (typeof sendImageFn !== "function") {
    throw new Error("sendImageFn is required");
  }

  const parsedInterval = Number(minSendIntervalMs);
  const safeMinIntervalMs = Number.isFinite(parsedInterval)
    ? Math.max(0, Math.min(MAX_MIN_SEND_INTERVAL_MS, parsedInterval))
    : 0;
  const parsedQueueDepth = Number(maxQueueDepth);
  const safeMaxQueueDepth = Number.isFinite(parsedQueueDepth) && parsedQueueDepth >= 1
    ? Math.floor(parsedQueueDepth)
    : DEFAULT_MAX_QUEUE_DEPTH;
  const parsedTimeout = Number(sendTimeoutMs);
  const safeSendTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0
    ? parsedTimeout
    : 0;
  const parsedExecutionTimeout = Number(sendExecutionTimeoutMs);
  const safeSendExecutionTimeoutMs = Number.isFinite(parsedExecutionTimeout) && parsedExecutionTimeout > 0
    ? Math.max(parsedExecutionTimeout, safeSendTimeoutMs > 0 ? safeSendTimeoutMs + 50 : 0)
    : 0;

  let sendQueue = Promise.resolve();
  const pendingQueueJobs = [];
  let nextQueueJobSeq = 0;
  let lastSendSettledAt = 0;
  const sentDedup = new Map();
  const persistedSentDedup = new Map();
  const inFlightDedup = new Map();
  const jobStatusMap = new Map();
  const dashboardToken = crypto.randomBytes(24).toString("hex");
  const sseClients = new Set();
  const MAX_RECENT_QR_HISTORY = 200;
  let activeHistoryDate = "";
  let recentQrList = [];
  let sentTotal = 0;
  let failedTotal = 0;
  let dedupTotal = 0;
  let dashboardBroadcastTimer = null;
  let isDraining = false;
  let isClosed = false;
  const drainWaiters = new Set();

  function resolveDrainWaitersIfIdle() {
    if (pendingQueueJobs.length > 0 || drainWaiters.size === 0) return;
    for (const finish of Array.from(drainWaiters)) {
      drainWaiters.delete(finish);
      finish({ drained: true, remaining: 0 });
    }
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function dateStampForOffsetDays(offsetDays = 0) {
    const d = new Date(nowFn());
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function todayDateStamp() {
    return dateStampForOffsetDays(0);
  }

  function getQrHistoryFilePath(dateStamp) {
    if (!qrHistoryDir || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStamp || ""))) return "";
    return path.join(qrHistoryDir, `qr-history-${dateStamp}.json`);
  }

  function listAvailableQrDates() {
    if (!qrHistoryDir) return [];
    try {
      if (!fs.existsSync(qrHistoryDir)) return [];
      return fs
        .readdirSync(qrHistoryDir)
        .map((name) => name.match(/^qr-history-(\d{4}-\d{2}-\d{2})\.json$/)?.[1] || "")
        .filter(Boolean);
    } catch (_) {
      return [];
    }
  }

  const dashByDedupHash = new Map();

  function trackDashDedupRecord(dedupHash, rec) {
    const cleanHash = /^[0-9a-f]{64}$/i.test(String(dedupHash || ""))
      ? String(dedupHash).toLowerCase()
      : "";
    if (!cleanHash || !rec) return;
    if (dashByDedupHash.has(cleanHash)) dashByDedupHash.delete(cleanHash);
    dashByDedupHash.set(cleanHash, rec);
    while (dashByDedupHash.size > MAX_RECENT_QR_HISTORY * 2) {
      const oldestKey = dashByDedupHash.keys().next().value;
      if (!oldestKey) break;
      dashByDedupHash.delete(oldestKey);
    }
  }

  function hydrateDashDedupFromRecords(records, dayStamp, { asLiveRefs = false } = {}) {
    for (let i = records.length - 1; i >= 0; i -= 1) {
      const rec = records[i];
      if (!rec?.dedupHash) continue;
      if (!rec.dayStamp && dayStamp) rec.dayStamp = dayStamp;
      trackDashDedupRecord(rec.dedupHash, asLiveRefs ? rec : { ...rec, dayStamp });
    }
  }

  function parseInrAmountNumber(rawText) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed || trimmed.startsWith("-")) return 0;
    const m = trimmed.match(/^(?:(?:₹|INR|Rs\.?)\s*)?(\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)(?:\.(\d{1,2}))?$/i);
    if (!m) return 0;
    const whole = m[1].replace(/,/g, "");
    const frac = m[2] ? `.${m[2]}` : "";
    const n = Number(whole + frac);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function serializeQrRecord(rec) {
    return {
      seq: rec.seq,
      status: rec.status,
      recipientLabel: rec.recipientLabel || "",
      serviceLabel: rec.serviceLabel || "",
      serviceCode: rec.serviceCode || "",
      sevaName: rec.sevaName || "",
      templeLabel: rec.templeLabel || "",
      dateLabel: rec.dateLabel || "",
      slotLabel: rec.slotLabel || "",
      ticketId: rec.ticketId || "",
      amountText: rec.amountText || "",
      timerText: rec.timerText || "",
      paymentExpiresAt: Number(rec.paymentExpiresAt) || 0,
      enqueuedAt: rec.enqueuedAt || 0,
      startedAt: rec.startedAt || 0,
      settledAt: rec.settledAt || 0,
      durationMs: rec.durationMs ?? null,
      dedupHits: Math.max(0, Math.floor(Number(rec.dedupHits) || 0)),
      dedupHash: /^[0-9a-f]{64}$/i.test(String(rec.dedupHash || ""))
        ? String(rec.dedupHash).toLowerCase()
        : "",
      messageId: rec.messageId || null,
      error: rec.error || "",
    };
  }

  function normalizeStoredQrRecord(raw, { recoverInterrupted = false, fallbackNow = nowFn() } = {}) {
    if (!raw || typeof raw !== "object") return null;
    const rawSeq = Number(raw.seq);
    const seq = Number.isFinite(rawSeq) && rawSeq > 0 ? Math.floor(rawSeq) : 0;
    if (!seq) return null;
    let status = String(raw.status || "").trim().toUpperCase();
    if (!["QUEUED", "ACTIVE", "SENT", "FAILED"].includes(status)) return null;
    const enqueuedAt = Number.isFinite(Number(raw.enqueuedAt)) ? Number(raw.enqueuedAt) : fallbackNow;
    const startedAt = Number.isFinite(Number(raw.startedAt)) ? Math.max(0, Number(raw.startedAt)) : 0;
    let settledAt = Number.isFinite(Number(raw.settledAt)) ? Number(raw.settledAt) : 0;
    let durationMs =
      raw.durationMs === null || raw.durationMs === undefined
        ? null
        : (Number.isFinite(Number(raw.durationMs)) ? Math.max(0, Number(raw.durationMs)) : null);
    const rawDedupHits = Number(raw.dedupHits);
    const dedupHits = Number.isFinite(rawDedupHits) && rawDedupHits > 0 ? Math.floor(rawDedupHits) : 0;
    const dedupHash = /^[0-9a-f]{64}$/i.test(String(raw.dedupHash || ""))
      ? String(raw.dedupHash).toLowerCase()
      : "";
    let error = sanitizeText(String(raw.error || ""), 120);
    let recoveredFailed = false;
    if (recoverInterrupted && (status === "QUEUED" || status === "ACTIVE")) {
      status = "FAILED";
      error = error || "Bridge restarted before send settled";
      if (!settledAt) settledAt = fallbackNow;
      if (durationMs === null) durationMs = Math.max(0, settledAt - enqueuedAt);
      recoveredFailed = true;
    }
    const rawServiceLabel = sanitizeText(String(raw.serviceLabel || ""), 100);
    const parsedMeta = parseSevaMetadata(rawServiceLabel);
    const serviceCode = sanitizeText(String(raw.serviceCode || parsedMeta.serviceCode || ""), 24).toUpperCase();
    const sevaName = sanitizeText(String(raw.sevaName || parsedMeta.sevaTitle || ""), 100);
    const templeLabel = sanitizeText(String(raw.templeLabel || parsedMeta.templeLabel || ""), 80);
    const timerText = sanitizeText(String(raw.timerText || ""), 64);
    let paymentExpiresAt = Number.isFinite(Number(raw.paymentExpiresAt)) && Number(raw.paymentExpiresAt) > 0
      ? Math.floor(Number(raw.paymentExpiresAt))
      : 0;
    if (!paymentExpiresAt && timerText) {
      const secs = parsePaymentTimerSeconds(timerText);
      if (secs !== null && secs <= MAX_TRACKED_PAYMENT_TIMER_SECONDS) {
        paymentExpiresAt = enqueuedAt + secs * 1000;
      }
    }
    return {
      recoveredFailed,
      record: {
        seq,
        status,
        recipientLabel: sanitizeText(String(raw.recipientLabel || ""), 120),
        serviceLabel: rawServiceLabel,
        serviceCode,
        sevaName,
        templeLabel,
        dateLabel: sanitizeText(String(raw.dateLabel || ""), 32),
        slotLabel: sanitizeText(String(raw.slotLabel || ""), 40),
        ticketId: sanitizeText(String(raw.ticketId || ""), 48),
        amountText: sanitizeText(String(raw.amountText || ""), 40),
        timerText,
        paymentExpiresAt,
        enqueuedAt,
        startedAt,
        settledAt,
        durationMs,
        dedupHits,
        dedupHash,
        messageId: raw.messageId ? sanitizeText(String(raw.messageId), 80) : null,
        error,
      },
    };
  }

  function readQrHistoryFile(dateStamp, { recoverInterrupted = false } = {}) {
    const empty = {
      exists: false,
      recoveredCount: 0,
      sentTotal: 0,
      failedTotal: 0,
      dedupTotal: 0,
      recentQr: [],
    };
    const filePath = getQrHistoryFilePath(dateStamp);
    if (!filePath) return empty;
    try {
      if (!fs.existsSync(filePath)) return empty;
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
      const rawList = Array.isArray(parsed.recentQr) ? parsed.recentQr : [];
      const fallbackNow = nowFn();
      let recoveredCount = 0;
      const recentQr = [];
      for (const item of rawList) {
        if (recentQr.length >= MAX_RECENT_QR_HISTORY) break;
        const normalized = normalizeStoredQrRecord(item, { recoverInterrupted, fallbackNow });
        if (!normalized) continue;
        if (normalized.recoveredFailed) recoveredCount += 1;
        recentQr.push(normalized.record);
      }
      const safeCount = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);
      return {
        exists: true,
        recoveredCount,
        sentTotal: safeCount(parsed.sentTotal),
        failedTotal: safeCount(parsed.failedTotal) + recoveredCount,
        dedupTotal: safeCount(parsed.dedupTotal),
        recentQr,
      };
    } catch (err) {
      logger?.warn?.(`[WA-Bridge] Could not load QR history for ${dateStamp}: ${err?.message || "read error"}`);
      return empty;
    }
  }

  function writeQrHistoryFile(dateStamp, stateSnapshot) {
    if (isClosed) return;
    const filePath = getQrHistoryFilePath(dateStamp);
    if (!filePath) return;
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(qrHistoryDir, { recursive: true, mode: 0o700 });
      try {
        fs.chmodSync(qrHistoryDir, 0o700);
      } catch (_) {}
      const payload = {
        dateStamp,
        sentTotal: Math.max(0, Math.floor(Number(stateSnapshot?.sentTotal) || 0)),
        failedTotal: Math.max(0, Math.floor(Number(stateSnapshot?.failedTotal) || 0)),
        dedupTotal: Math.max(0, Math.floor(Number(stateSnapshot?.dedupTotal) || 0)),
        recentQr: Array.isArray(stateSnapshot?.recentQr)
          ? stateSnapshot.recentQr.slice(0, MAX_RECENT_QR_HISTORY).map(serializeQrRecord)
          : [],
      };
      fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600, encoding: "utf8" });
      try {
        fs.chmodSync(tmpPath, 0o600);
      } catch (_) {}
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      try {
        fs.unlinkSync(tmpPath);
      } catch (_) {}
      logger?.warn?.(`[WA-Bridge] Could not persist QR history: ${err?.message || "write error"}`);
    }
  }

  function persistActiveQrHistory() {
    if (!qrHistoryDir || !activeHistoryDate) return;
    writeQrHistoryFile(activeHistoryDate, {
      sentTotal,
      failedTotal,
      dedupTotal,
      recentQr: recentQrList,
    });
  }

  function ensureCurrentDayHistory() {
    const currentDay = todayDateStamp();
    if (!activeHistoryDate) {
      activeHistoryDate = currentDay;
      if (qrHistoryDir) {
        const yesterday = dateStampForOffsetDays(-1);
        const archivedDates = listAvailableQrDates()
          .filter((d) => d !== currentDay)
          .sort((a, b) => a.localeCompare(b));
        for (const histDate of archivedDates) {
          const histLoaded = readQrHistoryFile(histDate, { recoverInterrupted: true });
          if (!histLoaded.exists) continue;
          if (histLoaded.recoveredCount > 0) {
            writeQrHistoryFile(histDate, histLoaded);
          }
          if (histDate === yesterday) {
            hydrateDashDedupFromRecords(histLoaded.recentQr, histDate, { asLiveRefs: false });
          }
        }
      }
      const loaded = readQrHistoryFile(currentDay, { recoverInterrupted: true });
      recentQrList = loaded.recentQr.map((r) => ({ ...r, dayStamp: currentDay }));
      hydrateDashDedupFromRecords(recentQrList, currentDay, { asLiveRefs: true });
      sentTotal = loaded.sentTotal;
      failedTotal = loaded.failedTotal;
      dedupTotal = loaded.dedupTotal;
      let maxSeq = nextQueueJobSeq;
      for (const r of recentQrList) {
        if (r.seq > maxSeq) maxSeq = r.seq;
      }
      nextQueueJobSeq = maxSeq;
      if (loaded.recoveredCount > 0) {
        persistActiveQrHistory();
      }
      return currentDay;
    }
    if (currentDay !== activeHistoryDate) {
      persistActiveQrHistory();
      activeHistoryDate = currentDay;
      const loaded = readQrHistoryFile(currentDay, { recoverInterrupted: true });
      recentQrList = loaded.recentQr.map((r) => ({ ...r, dayStamp: currentDay }));
      hydrateDashDedupFromRecords(recentQrList, currentDay, { asLiveRefs: true });
      sentTotal = loaded.sentTotal;
      failedTotal = loaded.failedTotal;
      dedupTotal = loaded.dedupTotal;
      let maxSeq = 0;
      for (const r of recentQrList) {
        if (r.seq > maxSeq) maxSeq = r.seq;
      }
      nextQueueJobSeq = maxSeq;
      if (loaded.recoveredCount > 0) {
        persistActiveQrHistory();
      }
    }
    return activeHistoryDate;
  }

  function recordDashboardDuplicateHit(dedupKey) {
    ensureCurrentDayHistory();
    dedupTotal += 1;
    if (dedupKey) {
      const dHash = hashDedupKey(dedupKey);
      const dupRec = dashByDedupHash.get(dHash);
      if (dupRec) {
        dupRec.dedupHits = (dupRec.dedupHits || 0) + 1;
        if (dupRec.dayStamp && dupRec.dayStamp !== activeHistoryDate && qrHistoryDir) {
          const archived = readQrHistoryFile(dupRec.dayStamp, { recoverInterrupted: false });
          if (archived.exists) {
            const idx = archived.recentQr.findIndex(
              (r) => r.seq === dupRec.seq || (r.dedupHash && r.dedupHash === dHash),
            );
            if (idx >= 0) {
              archived.recentQr[idx].dedupHits = dupRec.dedupHits;
              writeQrHistoryFile(dupRec.dayStamp, archived);
            }
          }
        }
      }
    }
    persistActiveQrHistory();
    scheduleDashboardBroadcast();
  }

  function settleDashRecord(dashRecord, nextStatus, { messageId = null, error = "" } = {}) {
    if (!dashRecord) return;
    const prevStatus = dashRecord.status;
    dashRecord.status = nextStatus;
    dashRecord.error = nextStatus === "FAILED" ? String(error || "WhatsApp send failed").slice(0, 120) : "";
    if (messageId !== undefined && messageId !== null) {
      dashRecord.messageId = messageId;
    }
    dashRecord.settledAt = nowFn();
    dashRecord.durationMs = Math.max(0, dashRecord.settledAt - dashRecord.enqueuedAt);

    const recordDay = dashRecord.dayStamp || activeHistoryDate;
    ensureCurrentDayHistory();

    if (recordDay === activeHistoryDate) {
      if (nextStatus === "SENT") {
        if (prevStatus === "FAILED") failedTotal = Math.max(0, failedTotal - 1);
        if (prevStatus !== "SENT") sentTotal += 1;
      } else if (nextStatus === "FAILED") {
        if (prevStatus === "SENT") sentTotal = Math.max(0, sentTotal - 1);
        if (prevStatus !== "FAILED") failedTotal += 1;
      }
      persistActiveQrHistory();
    } else if (qrHistoryDir) {
      const archived = readQrHistoryFile(recordDay, { recoverInterrupted: false });
      const idx = archived.recentQr.findIndex((r) => r.seq === dashRecord.seq);
      const serialized = serializeQrRecord(dashRecord);
      if (idx >= 0) archived.recentQr[idx] = serialized;
      else archived.recentQr.unshift(serialized);
      if (nextStatus === "SENT") {
        if (prevStatus === "FAILED") archived.failedTotal = Math.max(0, archived.failedTotal - 1);
        if (prevStatus !== "SENT") archived.sentTotal += 1;
      } else if (nextStatus === "FAILED") {
        if (prevStatus === "SENT") archived.sentTotal = Math.max(0, archived.sentTotal - 1);
        if (prevStatus !== "FAILED") archived.failedTotal += 1;
      }
      writeQrHistoryFile(recordDay, archived);
    }
    scheduleDashboardBroadcast();
  }

  ensureCurrentDayHistory();

  function formatDashboardSocketState(raw) {
    const st = raw && typeof raw === "object" ? raw : {};
    const connected = Boolean(st.connected);
    const terminalError = sanitizeText(st.terminalError || "", 180);
    return {
      connected,
      selfPhoneMasked: st.selfPhoneMasked || "",
      terminalError,
      linkingQr: !connected && !terminalError ? sanitizeLinkingQr(st.linkingQr) : null,
    };
  }

  function buildDashboardSnapshot(requestedDate = "") {
    pruneDedup();
    const currentDay = ensureCurrentDayHistory();
    const st = (() => {
      try {
        const raw = getSocketState();
        return raw && typeof raw.then !== "function" ? raw : { connected: false, selfPhoneMasked: "" };
      } catch (_) {
        return { connected: false, selfPhoneMasked: "" };
      }
    })();

    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(requestedDate || "").trim())
      ? String(requestedDate).trim()
      : currentDay;
    let rawBookings = null;
    if (typeof getDashboardBookingsFn === "function") {
      try {
        rawBookings = getDashboardBookingsFn(cleanDate);
      } catch (_) {}
    }

    const activeQueuePositions = new Map();
    pendingQueueJobs.forEach((entry, idx) => {
      activeQueuePositions.set(entry.jobId, idx + 1);
    });

    const isViewingToday = cleanDate === currentDay;
    const sourceQrState = isViewingToday
      ? { recentQr: recentQrList, sentTotal, failedTotal, dedupTotal }
      : readQrHistoryFile(cleanDate, { recoverInterrupted: false });

    const recentQr = sourceQrState.recentQr.map((rec) => {
      const livePos = isViewingToday ? (activeQueuePositions.get(rec.seq) || 0) : 0;
      const parsedMeta = parseSevaMetadata(rec.serviceLabel || "");
      return {
        seq: rec.seq,
        status: rec.status,
        queuePosition: rec.status === "QUEUED" || rec.status === "ACTIVE" ? livePos : 0,
        recipientLabel: rec.recipientLabel,
        serviceLabel: rec.serviceLabel,
        serviceCode: rec.serviceCode || parsedMeta.serviceCode || "",
        sevaName: rec.sevaName || parsedMeta.sevaTitle || "",
        templeLabel: rec.templeLabel || parsedMeta.templeLabel || "",
        dateLabel: rec.dateLabel,
        slotLabel: rec.slotLabel,
        ticketId: rec.ticketId,
        amountText: rec.amountText,
        timerText: rec.timerText || "",
        paymentExpiresAt: Number(rec.paymentExpiresAt) || 0,
        enqueuedAt: rec.enqueuedAt,
        startedAt: rec.startedAt || 0,
        settledAt: rec.settledAt,
        durationMs: rec.durationMs,
        dedupHits: rec.dedupHits || 0,
        messageId: rec.messageId,
        error: rec.error,
      };
    });

    const settledDurations = recentQrList
      .filter((r) => (r.status === "SENT" || r.status === "FAILED") && Number.isFinite(Number(r.durationMs)) && Number(r.durationMs) > 0)
      .slice(0, 20)
      .map((r) => Number(r.durationMs));
    const avgSendDurationMs =
      settledDurations.length > 0
        ? Math.round(settledDurations.reduce((acc, v) => acc + v, 0) / settledDurations.length)
        : 0;

    const availableDateSet = new Set([
      currentDay,
      ...(Array.isArray(rawBookings?.availableDates) ? rawBookings.availableDates : []),
      ...listAvailableQrDates(),
    ]);
    const availableDates = Array.from(availableDateSet).sort((a, b) => b.localeCompare(a));

    return {
      ok: true,
      generatedAt: nowFn(),
      socket: formatDashboardSocketState(st),
      stats: {
        queuedCount: pendingQueueJobs.length,
        maxQueueDepth: safeMaxQueueDepth,
        minSendIntervalMs: safeMinIntervalMs,
        avgSendDurationMs,
        sentDedupCount: Math.max(sentDedup.size, persistedSentDedup.size),
        sentTotal: sourceQrState.sentTotal,
        failedTotal: sourceQrState.failedTotal,
        dedupTotal: sourceQrState.dedupTotal,
      },
      queueJobs: pendingQueueJobs.map((j, idx) => ({
        jobId: j.jobId,
        state: j.state,
        queuePosition: idx + 1,
      })),
      recentQr,
      bookings: rawBookings
        ? {
            dateStamp: rawBookings.dateStamp || cleanDate,
            fileName: rawBookings.fileName || `bookings-${cleanDate}.csv`,
            exists: Boolean(rawBookings.exists),
            availableDates,
            rows: Array.isArray(rawBookings.rows) ? rawBookings.rows : [],
          }
        : {
            dateStamp: cleanDate,
            fileName: `bookings-${cleanDate}.csv`,
            exists: false,
            availableDates,
            rows: [],
          },
    };
  }

  function buildDashboardRollup(maxDays = 60) {
    const currentDay = ensureCurrentDayHistory();
    let bookingDates = [];
    if (typeof getDashboardBookingsFn === "function") {
      try {
        const cur = getDashboardBookingsFn(currentDay);
        if (Array.isArray(cur?.availableDates)) bookingDates = cur.availableDates;
      } catch (_) {}
    }
    const allDates = Array.from(new Set([currentDay, ...bookingDates, ...listAvailableQrDates()]))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a))
      .slice(0, maxDays);

    const days = [];
    const totals = {
      daysCount: 0,
      qrSent: 0,
      qrFailed: 0,
      qrDedup: 0,
      csvSuccess: 0,
      csvFailed: 0,
      csvPending: 0,
      csvTotal: 0,
      confirmedInr: 0,
    };

    for (const d of allDates) {
      const qrState = d === currentDay
        ? { sentTotal, failedTotal, dedupTotal }
        : readQrHistoryFile(d, { recoverInterrupted: false });
      let rows = [];
      if (typeof getDashboardBookingsFn === "function") {
        try {
          const b = getDashboardBookingsFn(d);
          rows = Array.isArray(b?.rows) ? b.rows : [];
        } catch (_) {}
      }
      let csvSuccess = 0;
      let csvFailed = 0;
      let csvPending = 0;
      let confirmedInr = 0;
      for (const r of rows) {
        const st = String(r?.status || "").toUpperCase();
        if (st === "SUCCESS") {
          csvSuccess += 1;
          confirmedInr += parseInrAmountNumber(r?.amountText);
        } else if (st === "FAILED") {
          csvFailed += 1;
        } else if (st === "PENDING") {
          csvPending += 1;
        }
      }
      confirmedInr = Math.round(confirmedInr * 100) / 100;
      const dayEntry = {
        dateStamp: d,
        qrSent: Number(qrState?.sentTotal || 0),
        qrFailed: Number(qrState?.failedTotal || 0),
        qrDedup: Number(qrState?.dedupTotal || 0),
        csvSuccess,
        csvFailed,
        csvPending,
        csvTotal: rows.length,
        confirmedInr,
      };
      days.push(dayEntry);
      totals.qrSent += dayEntry.qrSent;
      totals.qrFailed += dayEntry.qrFailed;
      totals.qrDedup += dayEntry.qrDedup;
      totals.csvSuccess += dayEntry.csvSuccess;
      totals.csvFailed += dayEntry.csvFailed;
      totals.csvPending += dayEntry.csvPending;
      totals.csvTotal += dayEntry.csvTotal;
      totals.confirmedInr = Math.round((totals.confirmedInr + dayEntry.confirmedInr) * 100) / 100;
    }
    totals.daysCount = days.length;
    return { ok: true, generatedAt: nowFn(), days, totals };
  }

  function flushDashboardBroadcast() {
    dashboardBroadcastTimer = null;
    if (sseClients.size === 0) return;
    const cacheByDate = new Map();
    for (const client of sseClients) {
      if (!client.res || client.res.writableEnded || client.res.destroyed) {
        clearInterval(client.keepaliveTimer);
        sseClients.delete(client);
        continue;
      }
      const dKey = client.dateStamp || "";
      if (!cacheByDate.has(dKey)) {
        cacheByDate.set(dKey, `event: snapshot\ndata: ${JSON.stringify(buildDashboardSnapshot(dKey))}\n\n`);
      }
      try {
        client.res.write(cacheByDate.get(dKey));
      } catch (_) {
        clearInterval(client.keepaliveTimer);
        sseClients.delete(client);
      }
    }
  }

  function scheduleDashboardBroadcast() {
    if (isClosed || sseClients.size === 0 || dashboardBroadcastTimer) return;
    dashboardBroadcastTimer = setTimeout(flushDashboardBroadcast, 25);
  }

  function isDashboardAuthValid(req, reqUrl, activeExpectedToken) {
    const headerBridge = req.headers["x-ttd-bridge-token"];
    if (typeof headerBridge === "string" && verifyBridgeToken(headerBridge, activeExpectedToken)) {
      return true;
    }
    const headerDash = req.headers["x-ttd-dashboard-token"];
    if (typeof headerDash === "string" && verifyBridgeToken(headerDash, dashboardToken)) {
      return true;
    }
    const queryDash = reqUrl.searchParams.get("dashToken") || "";
    if (queryDash && verifyBridgeToken(queryDash, dashboardToken)) {
      return true;
    }
    const cookies = parseRequestCookies(req.headers.cookie);
    if (cookies.ttd_dash && verifyBridgeToken(cookies.ttd_dash, dashboardToken)) {
      return true;
    }
    return false;
  }

  function hashDedupKey(dedupKey) {
    return crypto.createHash("sha256").update(String(dedupKey || "")).digest("hex");
  }

  function loadPersistedSentDedup() {
    if (!sentDedupFilePath) return;
    try {
      if (!fs.existsSync(sentDedupFilePath)) return;
      const parsed = JSON.parse(fs.readFileSync(sentDedupFilePath, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      const now = nowFn();
      for (const [hash, exp] of Object.entries(parsed)) {
        if (/^[0-9a-f]{64}$/i.test(hash) && Number.isFinite(exp) && exp > now) {
          persistedSentDedup.set(hash.toLowerCase(), exp);
        }
      }
    } catch (err) {
      logger?.warn?.(`[WA-Bridge] Could not load persisted send dedup: ${err?.message || "read error"}`);
    }
  }

  function persistSentDedup() {
    if (!sentDedupFilePath) return;
    const tmpPath = `${sentDedupFilePath}.${process.pid}.tmp`;
    try {
      const obj = {};
      for (const [hash, exp] of persistedSentDedup.entries()) {
        obj[hash] = exp;
      }
      fs.writeFileSync(tmpPath, `${JSON.stringify(obj, null, 2)}\n`, { mode: 0o600, encoding: "utf8" });
      try {
        fs.chmodSync(tmpPath, 0o600);
      } catch (_) {}
      fs.renameSync(tmpPath, sentDedupFilePath);
    } catch (err) {
      try {
        fs.unlinkSync(tmpPath);
      } catch (_) {}
      logger?.warn?.(`[WA-Bridge] Could not persist send dedup: ${err?.message || "write error"}`);
    }
  }

  loadPersistedSentDedup();

  function pruneMapEntries(map, isExpired) {
    for (const [k, v] of map.entries()) {
      if (isExpired(v)) map.delete(k);
    }
    while (map.size > MAX_DEDUP_ENTRIES) {
      const oldest = map.keys().next().value;
      if (!oldest) break;
      map.delete(oldest);
    }
  }

  function pruneDedup() {
    const now = nowFn();
    const expiredCountBefore = persistedSentDedup.size;
    pruneMapEntries(sentDedup, (exp) => exp <= now);
    pruneMapEntries(persistedSentDedup, (exp) => exp <= now);
    pruneMapEntries(jobStatusMap, (info) => (info?.expiresAt || 0) <= now);
    if (sentDedupFilePath && persistedSentDedup.size !== expiredCountBefore) {
      persistSentDedup();
    }
  }

  function hasSentDedup(dedupKey) {
    if (!dedupKey) return false;
    return sentDedup.has(dedupKey) || persistedSentDedup.has(hashDedupKey(dedupKey));
  }

  function recordSentDedup(dedupKey) {
    if (!dedupKey) return;
    const exp = nowFn() + dedupTtlMs;
    sentDedup.set(dedupKey, exp);
    persistedSentDedup.set(hashDedupKey(dedupKey), exp);
    pruneDedup();
    persistSentDedup();
  }

  function getQueueProgress(dedupKey) {
    const queueDepth = pendingQueueJobs.length;
    if (!dedupKey) {
      return { queuePosition: 0, queueDepth, waitingAhead: 0 };
    }
    const idx = pendingQueueJobs.findIndex((entry) => entry.dedupKey === dedupKey);
    if (idx < 0) {
      return { queuePosition: 0, queueDepth, waitingAhead: 0 };
    }
    return {
      queuePosition: idx + 1,
      queueDepth,
      waitingAhead: idx,
    };
  }

  function setJobStatus(dedupKey, statusObj) {
    if (!dedupKey) return;
    pruneDedup();
    if (jobStatusMap.has(dedupKey)) jobStatusMap.delete(dedupKey);
    jobStatusMap.set(dedupKey, { ...statusObj, expiresAt: nowFn() + dedupTtlMs });
  }

  const server = http.createServer(async (req, res) => {
    const origin = String(req.headers.origin || "");
    if (!isAllowedHostHeader(req.headers.host)) {
      writeJson(res, 403, { ok: false, error: "Forbidden host header" });
      return;
    }
    if (!isAllowedOriginHeader(origin)) {
      writeJson(res, 403, { ok: false, error: "Forbidden request origin" });
      return;
    }

    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");

    if (req.method === "OPTIONS") {
      writeJson(res, 204, {}, origin);
      return;
    }

    const activeExpectedToken = resolveExpectedToken();
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();

    if (
      req.method === "GET" &&
      (reqUrl.pathname === "/dashboard" || reqUrl.pathname === "/dashboard/")
    ) {
      if (secFetchSite === "cross-site") {
        writeJson(res, 403, { ok: false, error: "Forbidden cross-site request" }, origin);
        return;
      }
      const boundPort = server.address()?.port || port;
      const html = renderDashboardHtml({
        dashboardToken,
        initialDateStamp: todayDateStamp(),
        host,
        port: boundPort,
      });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'; connect-src 'self'; img-src 'none'; object-src 'none'",
        "Set-Cookie": `ttd_dash=${dashboardToken}; HttpOnly; SameSite=Strict; Path=/dashboard`,
      });
      res.end(html);
      return;
    }

    if (
      req.method === "GET" &&
      (reqUrl.pathname === "/dashboard/data" ||
        reqUrl.pathname === "/dashboard/stream" ||
        reqUrl.pathname === "/dashboard/csv" ||
        reqUrl.pathname === "/dashboard/rollup")
    ) {
      if (secFetchSite === "cross-site") {
        writeJson(res, 403, { ok: false, error: "Forbidden cross-site request" }, origin);
        return;
      }
      if (!isDashboardAuthValid(req, reqUrl, activeExpectedToken)) {
        writeJson(res, 401, { ok: false, error: "Unauthorized dashboard access" }, origin);
        return;
      }

      const requestedDate = sanitizeText(reqUrl.searchParams.get("date") || "", 16);
      if (reqUrl.pathname === "/dashboard/rollup") {
        writeJson(res, 200, buildDashboardRollup(), origin);
        return;
      }
      if (reqUrl.pathname === "/dashboard/data") {
        const snap = buildDashboardSnapshot(requestedDate);
        const st = await Promise.resolve(getSocketState());
        snap.socket = formatDashboardSocketState(st);
        writeJson(res, 200, snap, origin);
        return;
      }

      if (reqUrl.pathname === "/dashboard/csv") {
        if (typeof getDashboardBookingsFn !== "function") {
          writeJson(res, 404, { ok: false, error: "Booking log directory unavailable" }, origin);
          return;
        }
        const info = getDashboardBookingsFn(requestedDate);
        if (!info?.exists || !info?.filePath || !fs.existsSync(info.filePath)) {
          writeJson(res, 404, { ok: false, error: "No CSV log for selected date" }, origin);
          return;
        }
        const safeName = String(info.fileName || "bookings.csv").replace(/[^A-Za-z0-9._-]/g, "");
        const csvBytes = fs.readFileSync(info.filePath);
        res.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "X-Content-Type-Options": "nosniff",
        });
        res.end(csvBytes);
        return;
      }

      // GET /dashboard/stream (SSE realtime feed)
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      });
      res.write(": connected\n\n");
      const initialSnap = buildDashboardSnapshot(requestedDate);
      const st = await Promise.resolve(getSocketState());
      initialSnap.socket = formatDashboardSocketState(st);
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: snapshot\ndata: ${JSON.stringify(initialSnap)}\n\n`);

      const keepaliveTimer = setInterval(() => {
        if (res.writableEnded || res.destroyed) {
          clearInterval(keepaliveTimer);
          return;
        }
        try {
          res.write(": keepalive\n\n");
        } catch (_) {
          clearInterval(keepaliveTimer);
        }
      }, 15000);
      const client = { res, dateStamp: requestedDate, keepaliveTimer };
      sseClients.add(client);
      req.on("close", () => {
        clearInterval(keepaliveTimer);
        sseClients.delete(client);
      });
      return;
    }

    const providedToken = req.headers["x-ttd-bridge-token"];
    if (!verifyBridgeToken(typeof providedToken === "string" ? providedToken : "", activeExpectedToken)) {
      writeJson(res, 401, { ok: false, error: "Unauthorized: invalid X-TTD-Bridge-Token" }, origin);
      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/health") {
      const st = await Promise.resolve(getSocketState());
      writeJson(
        res,
        200,
        {
          ok: true,
          connected: Boolean(st?.connected),
          selfPhoneMasked: st?.selfPhoneMasked || "",
        },
        origin,
      );
      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/send-status") {
      const dedupKey = sanitizeText(reqUrl.searchParams.get("dedupKey") || "", 160);
      if (!dedupKey) {
        writeJson(res, 400, { ok: false, error: "Missing dedupKey" }, origin);
        return;
      }
      pruneDedup();
      if (inFlightDedup.has(dedupKey)) {
        const progress = getQueueProgress(dedupKey);
        writeJson(
          res,
          200,
          {
            ok: true,
            status: "pending",
            queuePosition: progress.queuePosition,
            queueDepth: progress.queueDepth,
            waitingAhead: progress.waitingAhead,
          },
          origin,
        );
        return;
      }
      const recorded = jobStatusMap.get(dedupKey);
      if (hasSentDedup(dedupKey) || recorded?.status === "sent") {
        writeJson(
          res,
          200,
          {
            ok: true,
            status: "sent",
            messageId: recorded?.messageId || null,
            recipientMasked: recorded?.recipientMasked || "",
            restored: !recorded && hasSentDedup(dedupKey),
          },
          origin,
        );
        return;
      }
      if (recorded?.status === "failed") {
        writeJson(
          res,
          200,
          {
            ok: true,
            status: "failed",
            error: recorded.error || "WhatsApp send failed",
          },
          origin,
        );
        return;
      }
      writeJson(res, 200, { ok: true, status: "unknown" }, origin);
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/send-qr") {
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.includes("application/json")) {
        writeJson(res, 415, { ok: false, error: "Content-Type must be application/json" }, origin);
        return;
      }

      let parsedBody;
      try {
        parsedBody = await readJsonBody(req);
      } catch (err) {
        writeJson(res, err.statusCode || 400, { ok: false, error: err.message }, origin);
        return;
      }

      let payload;
      try {
        payload = parseAndValidateSendRequest(parsedBody);
      } catch (err) {
        writeJson(res, 400, { ok: false, error: err.message }, origin);
        return;
      }

      pruneDedup();
      let sendReservation = null;
      if (payload.dedupKey) {
        if (hasSentDedup(payload.dedupKey)) {
          recordDashboardDuplicateHit(payload.dedupKey);
          writeJson(
            res,
            200,
            { ok: true, duplicate: true, message: "QR already sent for this payment session" },
            origin,
          );
          return;
        }
        if (inFlightDedup.has(payload.dedupKey)) {
          recordDashboardDuplicateHit(payload.dedupKey);
          try {
            // Wait up to sendTimeoutMs on the still-running underlying send so retries never duplicate or hang forever.
            const firstResult = await withTimeout(
              inFlightDedup.get(payload.dedupKey),
              safeSendTimeoutMs,
              "Previous WhatsApp send still finishing — check WhatsApp before retrying",
              "ESENDTIMEOUT",
            );
            writeJson(
              res,
              200,
              {
                ok: true,
                duplicate: true,
                messageId: firstResult?.messageId || null,
                message: "QR send already in progress for this payment session",
              },
              origin,
            );
          } catch (err) {
            const status = err?.statusCode || (err?.isTimeout ? 504 : 502);
            writeJson(res, status, { ok: false, error: err?.message || "Send failed" }, origin);
          }
          return;
        }

        // Reserve synchronously before the first await so another request cannot
        // pass the dedup checks while socket state or queue capacity is pending.
        let resolveReservation;
        let rejectReservation;
        const reservationPromise = new Promise((resolve, reject) => {
          resolveReservation = resolve;
          rejectReservation = reject;
        });
        reservationPromise.catch(() => {});
        sendReservation = {
          promise: reservationPromise,
          resolve: resolveReservation,
          reject: rejectReservation,
        };
        inFlightDedup.set(payload.dedupKey, reservationPromise);
      }

      const rejectReservedSend = (reason) => {
        const err = reason instanceof Error ? reason : new Error(String(reason || "Send rejected"));
        err.statusCode = 503;
        if (sendReservation) {
          if (inFlightDedup.get(payload.dedupKey) === sendReservation.promise) {
            inFlightDedup.delete(payload.dedupKey);
          }
          sendReservation.reject(err);
        }
        writeJson(res, 503, { ok: false, error: err.message }, origin);
      };

      let st;
      if (isDraining || isClosed) {
        if (sendReservation) {
          if (inFlightDedup.get(payload.dedupKey) === sendReservation.promise) {
            inFlightDedup.delete(payload.dedupKey);
          }
          sendReservation.reject(new Error("WhatsApp bridge is shutting down"));
        }
        writeJson(res, 503, { ok: false, error: "WhatsApp bridge is shutting down" }, origin);
        return;
      }

      try {
        st = await Promise.resolve(getSocketState());
      } catch (err) {
        rejectReservedSend(err);
        return;
      }
      if (isDraining || isClosed) {
        rejectReservedSend("WhatsApp bridge is shutting down");
        return;
      }
      if (st?.terminalError) {
        rejectReservedSend(st.terminalError);
        return;
      }
      if (!st?.connected && typeof waitForConnectionFn !== "function") {
        rejectReservedSend("WhatsApp is not connected yet — scan Linked Devices QR in bridge terminal");
        return;
      }

      if (pendingQueueJobs.length >= safeMaxQueueDepth) {
        rejectReservedSend(`Bridge send queue is busy (limit ${safeMaxQueueDepth}) — try again shortly`);
        return;
      }

      const recordDay = ensureCurrentDayHistory();
      const queueEntry = {
        jobId: ++nextQueueJobSeq,
        dedupKey: payload.dedupKey || "",
        state: "queued",
      };
      pendingQueueJobs.push(queueEntry);
      setJobStatus(payload.dedupKey, { status: "pending" });

      const enqueuedAt = nowFn();
      const parsedSeva = parseSevaMetadata(payload.paymentDetails?.serviceLabel || "");
      const parsedTimerSecs = parsePaymentTimerSeconds(payload.timerText || "");
      const paymentExpiresAt =
        parsedTimerSecs !== null && parsedTimerSecs <= MAX_TRACKED_PAYMENT_TIMER_SECONDS
          ? enqueuedAt + parsedTimerSecs * 1000
          : 0;

      const dedupHash = payload.dedupKey ? hashDedupKey(payload.dedupKey) : "";
      const dashRecord = {
        seq: queueEntry.jobId,
        dayStamp: recordDay,
        status: "QUEUED",
        recipientLabel: formatDashboardRecipientLabel(payload),
        serviceLabel: payload.paymentDetails?.serviceLabel || "",
        serviceCode: parsedSeva.serviceCode,
        sevaName: parsedSeva.sevaTitle,
        templeLabel: parsedSeva.templeLabel,
        dateLabel: payload.paymentDetails?.dateLabel || "",
        slotLabel: payload.paymentDetails?.slotLabel || "",
        ticketId: payload.paymentDetails?.ticketId || "",
        amountText: payload.amountText || "",
        timerText: payload.timerText || "",
        paymentExpiresAt,
        enqueuedAt,
        startedAt: 0,
        settledAt: 0,
        durationMs: null,
        dedupHits: 0,
        dedupHash,
        messageId: null,
        error: "",
      };
      if (dedupHash) {
        trackDashDedupRecord(dedupHash, dashRecord);
      }
      recentQrList.unshift(dashRecord);
      while (recentQrList.length > MAX_RECENT_QR_HISTORY) recentQrList.pop();
      persistActiveQrHistory();
      scheduleDashboardBroadcast();

      const executeQueuedSend = async () => {
        queueEntry.state = "active";
        dashRecord.status = "ACTIVE";
        dashRecord.startedAt = nowFn();
        if (dashRecord.dayStamp === activeHistoryDate) {
          persistActiveQrHistory();
        }
        scheduleDashboardBroadcast();
        try {
          if (typeof waitForConnectionFn === "function") {
            const ready = await waitForConnectionFn();
            if (!ready) {
              const latestState = await Promise.resolve(getSocketState());
              const err = new Error(
                latestState?.terminalError ||
                  "WhatsApp is not connected yet — scan Linked Devices QR in bridge terminal",
              );
              err.statusCode = 503;
              throw err;
            }
          }

          if (safeMinIntervalMs > 0 && lastSendSettledAt > 0) {
            const elapsed = Date.now() - lastSendSettledAt;
            const remaining = safeMinIntervalMs - elapsed;
            if (remaining > 0) {
              await delayMs(remaining);
            }
          }

          const logRecipient = formatRecipientLogLabel(payload);
          let sendError = null;
          let sendExecutionTimedOut = false;
          try {
            const sendAttemptPromise = Promise.resolve().then(() =>
              sendImageFn({
                whatsappNumber: payload.whatsappNumber,
                jid: payload.jid,
                pngBuffer: payload.pngBuffer,
                caption: payload.caption,
                contactPerson: payload.contactPerson,
                dedupKey: payload.dedupKey,
              }),
            );
            // A timed-out dispatch cannot be cancelled. If it later proves to
            // have succeeded, make that outcome visible before any manual retry.
            sendAttemptPromise
              .then((result) => {
                if (!sendExecutionTimedOut || !payload.dedupKey) return;
                recordSentDedup(payload.dedupKey);
                setJobStatus(payload.dedupKey, {
                  status: "sent",
                  messageId: result?.messageId || null,
                  recipientMasked: maskPhone(payload.whatsappNumber),
                });
                settleDashRecord(dashRecord, "SENT", { messageId: result?.messageId || null });
              })
              .catch(() => {});
            const result = safeSendExecutionTimeoutMs > 0
              ? await withTimeout(
                  sendAttemptPromise,
                  safeSendExecutionTimeoutMs,
                  "WhatsApp send stalled — check WhatsApp before retrying",
                  "ESENDSTALLED",
                )
              : await sendAttemptPromise;
            const maskedRecip = maskPhone(payload.whatsappNumber);
            if (payload.dedupKey) {
              recordSentDedup(payload.dedupKey);
              setJobStatus(payload.dedupKey, {
                status: "sent",
                messageId: result?.messageId || null,
                recipientMasked: maskedRecip,
              });
            }
            settleDashRecord(dashRecord, "SENT", { messageId: result?.messageId || null });
            logger?.log?.(
              `[WA-Bridge] Sent QR image (${payload.pngBuffer.length} bytes) to ${logRecipient}`,
            );
            return result;
          } catch (err) {
            if (err?.code === "ESENDSTALLED") sendExecutionTimedOut = true;
            sendError = err;
            throw err;
          } finally {
            lastSendSettledAt = Date.now();
            if (sendError) {
              const errMsg = String(sendError?.message || "WhatsApp send failed").slice(0, 120);
              setJobStatus(payload.dedupKey, {
                status: "failed",
                error: errMsg,
              });
              settleDashRecord(dashRecord, "FAILED", { error: errMsg });
              logger?.warn?.(
                `[WA-Bridge] Failed to send QR to ${logRecipient}: ${sendError?.message || "unknown error"}`,
              );
            }
          }
        } catch (err) {
          const errMsg = String(err?.message || "WhatsApp send failed").slice(0, 120);
          setJobStatus(payload.dedupKey, {
            status: "failed",
            error: errMsg,
          });
          settleDashRecord(dashRecord, "FAILED", { error: errMsg });
          throw err;
        } finally {
          const idx = pendingQueueJobs.indexOf(queueEntry);
          if (idx >= 0) pendingQueueJobs.splice(idx, 1);
          resolveDrainWaitersIfIdle();
          scheduleDashboardBroadcast();
        }
      };

      const jobPromise = sendQueue.then(executeQueuedSend, executeQueuedSend);
      // Chain subsequent queue jobs strictly on jobPromise so timed-out sends never overlap new sends.
      sendQueue = jobPromise.catch(() => {});

      if (payload.dedupKey) {
        // Waiters that captured the reservation follow the real queued job;
        // later waiters observe jobPromise directly.
        sendReservation.resolve(jobPromise);
        inFlightDedup.set(payload.dedupKey, jobPromise);
        jobPromise
          .finally(() => {
            if (inFlightDedup.get(payload.dedupKey) === jobPromise) {
              inFlightDedup.delete(payload.dedupKey);
            }
          })
          .catch(() => {});
      }

      try {
        const out = await withTimeout(
          jobPromise,
          safeSendTimeoutMs,
          "WhatsApp send timed out — check WhatsApp before retrying",
          "ESENDTIMEOUT",
        );
        writeJson(
          res,
          200,
          {
            ok: true,
            duplicate: false,
            messageId: out?.messageId || null,
            recipientMasked: maskPhone(payload.whatsappNumber),
          },
          origin,
        );
      } catch (err) {
        const timeoutProgress = err?.isTimeout ? getQueueProgress(payload.dedupKey) : null;
        if (err?.isTimeout) {
          logger?.warn?.(
            `[WA-Bridge] HTTP wait timed out for ${formatRecipientLogLabel(payload)} while underlying queue continues safely`,
          );
        }
        const status = err?.statusCode || (err?.isTimeout ? 504 : 502);
        writeJson(
          res,
          status,
          {
            ok: false,
            error: err?.message || "WhatsApp send failed",
            ...(timeoutProgress && timeoutProgress.queuePosition > 0
              ? {
                  queuePosition: timeoutProgress.queuePosition,
                  queueDepth: timeoutProgress.queueDepth,
                  waitingAhead: timeoutProgress.waitingAhead,
                }
              : {}),
          },
          origin,
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/resolve-jid") {
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.includes("application/json")) {
        writeJson(res, 415, { ok: false, error: "Content-Type must be application/json" }, origin);
        return;
      }

      let parsedBody;
      try {
        parsedBody = await readJsonBody(req);
      } catch (err) {
        writeJson(res, err.statusCode || 400, { ok: false, error: err.message }, origin);
        return;
      }

      const whatsappNumber = normalizeWhatsappNumber(String(parsedBody?.whatsappNumber || ""));
      if (!whatsappNumber) {
        writeJson(res, 400, { ok: false, error: "Invalid recipient WhatsApp number" }, origin);
        return;
      }

      if (typeof resolveJidFn !== "function") {
        writeJson(res, 503, { ok: false, error: "JID pre-warm is not configured" }, origin);
        return;
      }

      if (isDraining || isClosed) {
        writeJson(res, 503, { ok: false, error: "WhatsApp bridge is shutting down" }, origin);
        return;
      }

      let st;
      try {
        st = await Promise.resolve(getSocketState());
      } catch (err) {
        writeJson(res, 503, { ok: false, error: err?.message || "Socket check failed" }, origin);
        return;
      }
      if (st?.terminalError) {
        writeJson(res, 503, { ok: false, error: st.terminalError }, origin);
        return;
      }
      if (!st?.connected) {
        writeJson(
          res,
          503,
          { ok: false, connected: false, error: "WhatsApp is not connected yet — scan Linked Devices QR in bridge terminal" },
          origin,
        );
        return;
      }

      try {
        const resolved = await resolveJidFn(whatsappNumber);
        if (resolved?.lookupError) {
          writeJson(
            res,
            502,
            {
              ok: false,
              prewarmed: false,
              cached: false,
              error: sanitizeText(resolved.lookupError, 80) || "JID lookup temporarily unavailable",
            },
            origin,
          );
          return;
        }
        const isVerified = resolved?.verified === true;
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(isVerified ? { registered: true } : {}),
            prewarmed: isVerified,
            cached: Boolean(resolved?.cached),
          },
          origin,
        );
      } catch (err) {
        const msg = String(err?.message || "JID pre-warm failed");
        const isUnregistered = /not registered/i.test(msg);
        writeJson(
          res,
          isUnregistered ? 422 : 502,
          {
            ok: false,
            ...(isUnregistered ? { registered: false } : {}),
            error: msg,
          },
          origin,
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/log-booking") {
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.includes("application/json")) {
        writeJson(res, 415, { ok: false, error: "Content-Type must be application/json" }, origin);
        return;
      }

      let parsedBody;
      try {
        parsedBody = await readJsonBody(req);
      } catch (err) {
        writeJson(res, err.statusCode || 400, { ok: false, error: err.message }, origin);
        return;
      }

      let logEntry;
      try {
        logEntry = parseAndValidateBookingLogRequest(parsedBody);
      } catch (err) {
        writeJson(res, 400, { ok: false, error: err.message }, origin);
        return;
      }

      if (typeof logBookingFn !== "function") {
        writeJson(res, 503, { ok: false, error: "Booking CSV logger is not configured" }, origin);
        return;
      }

      try {
        const result = await logBookingFn(logEntry);
        scheduleDashboardBroadcast();
        writeJson(
          res,
          200,
          {
            ok: true,
            duplicate: Boolean(result?.duplicate),
            fileName: result?.fileName || "",
          },
          origin,
        );
      } catch (err) {
        writeJson(res, 500, { ok: false, error: err?.message || "Failed to write booking log" }, origin);
      }
      return;
    }

    writeJson(res, 404, { ok: false, error: "Not found" }, origin);
  });

  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;

  return {
    server,
    notifyDashboardChange: () => scheduleDashboardBroadcast(),
    getQueueStats: () => ({
      queuedCount: pendingQueueJobs.length,
      inFlightDedupCount: inFlightDedup.size,
      sentDedupCount: Math.max(sentDedup.size, persistedSentDedup.size),
    }),
    listen: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.removeListener("error", reject);
          resolve(server.address());
        });
      }),
    beginShutdownDrain: ({ timeoutMs = 8000 } = {}) => {
      isDraining = true;
      if (pendingQueueJobs.length === 0) {
        return Promise.resolve({ drained: true, remaining: 0 });
      }
      const waitMs = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) >= 0 ? Number(timeoutMs) : 0;
      if (waitMs === 0) {
        return Promise.resolve({ drained: false, remaining: pendingQueueJobs.length });
      }
      return new Promise((resolve) => {
        let timer = null;
        const finish = (outcome) => {
          drainWaiters.delete(finish);
          if (timer) clearTimeout(timer);
          resolve(outcome);
        };
        drainWaiters.add(finish);
        timer = setTimeout(() => {
          finish({ drained: pendingQueueJobs.length === 0, remaining: pendingQueueJobs.length });
        }, waitMs);
        timer.unref?.();
      });
    },
    close: () =>
      new Promise((resolve) => {
        isDraining = true;
        isClosed = true;
        resolveDrainWaitersIfIdle();
        if (dashboardBroadcastTimer) {
          clearTimeout(dashboardBroadcastTimer);
          dashboardBroadcastTimer = null;
        }
        for (const client of sseClients) {
          clearInterval(client.keepaliveTimer);
          try {
            client.res.end();
          } catch (_) {}
        }
        sseClients.clear();
        server.close(() => resolve());
      }),
  };
}

function createMemoryCacheStore({ ttlMs = 30 * 60 * 1000, maxEntries = 500 } = {}) {
  const entries = new Map();
  const limit = Math.max(1, Number(maxEntries) || 500);
  const ttl = Math.max(100, Number(ttlMs) || 30 * 60 * 1000);

  function pruneExpired(now) {
    for (const [key, item] of entries) {
      if (item.expiresAt <= now) {
        entries.delete(key);
      }
    }
  }

  return {
    get(key) {
      if (key === undefined || key === null) return undefined;
      const k = String(key);
      const item = entries.get(k);
      if (!item) return undefined;
      const now = Date.now();
      if (item.expiresAt <= now) {
        entries.delete(k);
        return undefined;
      }
      return item.value;
    },
    set(key, value) {
      if (key === undefined || key === null) return;
      const k = String(key);
      const now = Date.now();
      pruneExpired(now);
      if (entries.has(k)) entries.delete(k);
      entries.set(k, { value, expiresAt: now + ttl });
      while (entries.size > limit) {
        const oldestKey = entries.keys().next().value;
        entries.delete(oldestKey);
      }
    },
    del(key) {
      if (key === undefined || key === null) return;
      entries.delete(String(key));
    },
    flushAll() {
      entries.clear();
    },
  };
}

function createSentMessageStore({ ttlMs = 30 * 60 * 1000, maxEntries = 100 } = {}) {
  const cache = createMemoryCacheStore({ ttlMs, maxEntries });

  return {
    remember(msgOrId, maybeMessage) {
      let id = "";
      let message = null;
      if (typeof msgOrId === "string") {
        id = msgOrId.trim();
        message = maybeMessage || null;
      } else if (msgOrId && typeof msgOrId === "object") {
        id = String(msgOrId.key?.id || "").trim();
        message = msgOrId.message || maybeMessage || null;
      }
      if (!id || !message) return false;
      cache.set(id, message);
      return true;
    },
    async getMessage(key) {
      const id = String(key?.id || "").trim();
      if (!id) return undefined;
      return cache.get(id);
    },
    clear() {
      cache.flushAll();
    },
  };
}

module.exports = {
  PNG_MAGIC,
  MAX_PNG_BYTES,
  DEFAULT_JID_CACHE_TTL_MS,
  DEFAULT_MAX_QUEUE_DEPTH,
  DEFAULT_WA_TIMER_BUFFER_SECONDS,
  normalizeWhatsappNumber,
  formatWhatsappDisplay,
  maskPhone,
  sanitizeText,
  formatRecipientLogLabel,
  loadOrCreateToken,
  findSiblingExtensionDirs,
  syncExtensionBridgeConfig,
  verifyBridgeToken,
  isAllowedHostHeader,
  isAllowedOriginHeader,
  withTimeout,
  classifyDisconnectReason,
  computeReconnectDelayMs,
  createJidResolver,
  decodePngDataUrl,
  parseInrMinorUnits,
  validateVerifiedUpiPayUrl,
  extractVerifiedUpiPayUrlFromPng,
  sanitizePaymentDetails,
  parseSevaMetadata,
  parsePaymentTimerSeconds,
  formatBufferedTimerText,
  buildCaption,
  parseAndValidateSendRequest,
  parseAndValidateBookingLogRequest,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
};
