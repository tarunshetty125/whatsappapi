const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const { renderDashboardHtml } = require("./dashboard");
const { stampQrBatchBanner, createRecipientBatchSequencer } = require("./qr-batch-banner");
const { createBookingCardStore, buildBookingCardCaption } = require("./booking-cards");
const { createFreeCardStore, buildFreeCardCaption } = require("./free-cards");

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
const MAX_SSE_CLIENTS = 16;
const SSE_KEEPALIVE_INTERVAL_MS = 15000;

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
  const direct = jsQR(png.data, png.width, png.height, { inversionAttempts: "dontInvert" });
  if (direct?.data) return direct.data;
  const fallback = jsQR(png.data, png.width, png.height, { inversionAttempts: "attemptBoth" });
  return fallback?.data || null;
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

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function writeJsonFileAtomic0600(
  filePath,
  payload,
  { ensureDirMode = null, logger = console, warnLabel = "state" } = {},
) {
  if (!filePath) return false;
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    if (ensureDirMode !== null) {
      const parentDir = path.dirname(filePath);
      fs.mkdirSync(parentDir, { recursive: true, mode: ensureDirMode });
      try {
        fs.chmodSync(parentDir, ensureDirMode);
      } catch (_) {}
    }
    fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600, encoding: "utf8" });
    try {
      fs.chmodSync(tmpPath, 0o600);
    } catch (_) {}
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch (_) {}
    logger?.warn?.(`[WA-Bridge] Could not persist ${warnLabel}: ${err?.message || "write error"}`);
    return false;
  }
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
      svc.includes("nijapada") ||
      svc.includes("float festival") ||
      svc.includes("teppotsav") ||
      svc.includes("theppotsav")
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
const DEFAULT_QR_BATCH_RESET_MS = 30 * 60 * 1000;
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

function normalizePayCode(value) {
  const clean = sanitizeText(String(value || ""), 16)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
  return clean.length >= 4 ? clean : "";
}

function generateCustomerPayCode(usedCodes = new Set()) {
  const used = usedCodes instanceof Set
    ? usedCodes
    : new Set(Array.isArray(usedCodes) ? usedCodes : []);
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const code = String(crypto.randomInt(1000, 10000));
    if (!used.has(code)) return code;
  }
  return String(crypto.randomInt(100000, 1000000));
}

function buildCaption({ contactPerson, timerText, paymentDetails, verifiedUpiPayUrl, batchNumber = 0, payCode = "" } = {}) {
  const safeName = sanitizeCaptionFragment(contactPerson, 80);
  const safeTimerLabel = formatReceiptTimerLabel(formatBufferedTimerText(timerText));
  const details = sanitizePaymentDetails(paymentDetails);
  const safeBatchNumber = Number.isInteger(Number(batchNumber)) && Number(batchNumber) > 0
    ? Number(batchNumber)
    : 0;
  const safePayCode = normalizePayCode(payCode);

  const safePilgrims = sanitizeCaptionFragment(details.pilgrimNames, 140);
  const safeDate = sanitizeCaptionFragment(details.dateLabel, 40);
  const safeSlot = sanitizeCaptionFragment(details.slotLabel, 40);

  const headerParts = [safeBatchNumber > 0 ? `⚡ *PAY NOW — QR #${safeBatchNumber}*` : "⚡ *PAY NOW*"];
  if (safePayCode) {
    headerParts.push(`\`ID: ${safePayCode}\``);
  }
  const header = headerParts.join(" • ");

  const metaAndItems = [];
  // Commented out per user preference (keep temporarily hidden from QR caption):
  // if (safePilgrims) {
  //   metaAndItems.push(`👥 ${safePilgrims}`);
  // } else if (safeName) {
  //   metaAndItems.push(`👤 ${safeName}`);
  // }
  const dateSlotText = [safeDate, safeSlot].filter(Boolean).join(" • ");
  if (dateSlotText) {
    metaAndItems.push(`📅 ${dateSlotText}`);
  }
  // if (safeTimerLabel) {
  //   metaAndItems.push(`⏳ *${safeTimerLabel}*`);
  // }

  const ctaLine = verifiedUpiPayUrl
    ? "👇 *Tap to Pay (UPI):*"
    : "👇 *Scan QR to Pay (UPI)*";
  const footerBlock = `\n\n${ctaLine}${verifiedUpiPayUrl ? `\n${verifiedUpiPayUrl}` : ""}`;

  const detailsBlock = metaAndItems.join("\n");
  const full = [header, detailsBlock].filter(Boolean).join("\n") + footerBlock;
  if (full.length <= MAX_WHATSAPP_CAPTION_LENGTH) return full;

  // Compact middle details inside budget while keeping header and verified UPI link intact.
  const fixedLen = header.length + footerBlock.length + 1;
  const budget = Math.max(0, MAX_WHATSAPP_CAPTION_LENGTH - fixedLen);
  if (budget <= 4) {
    return `${header}${footerBlock}`.slice(0, MAX_WHATSAPP_CAPTION_LENGTH);
  }
  const trimmedDetails = detailsBlock.length > budget
    ? `${detailsBlock.slice(0, budget - 1).trimEnd()}…`
    : detailsBlock;
  return [header, trimmedDetails].filter(Boolean).join("\n") + footerBlock;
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
    verifiedUpiPayUrl,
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
    return /^chrome-extension:\/\/[a-p]{32}$/i.test(origin);
  }
  return /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin);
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
  getSecretKey = "",
  cacheFilePath = "",
  nowFn = () => Date.now(),
  logger = console,
} = {}) {
  const safeTtlMs = Math.max(100, Number(ttlMs) || DEFAULT_JID_CACHE_TTL_MS);
  const safeMaxEntries = Math.max(1, Math.floor(Number(maxEntries) || 500));
  const cache = cacheStore || createMemoryCacheStore({ ttlMs: safeTtlMs, maxEntries: safeMaxEntries });
  const diskEntries = new Map();

  function buildKey(whatsappNumber) {
    const acct = String((typeof getAccountKey === "function" ? getAccountKey() : getAccountKey) || "default").trim() || "default";
    return `${acct}:${whatsappNumber}`;
  }

  function resolveSecret() {
    const raw = typeof getSecretKey === "function" ? getSecretKey() : getSecretKey;
    return String(raw || "").trim();
  }

  function hashDiskKey(cacheKey) {
    const secret = resolveSecret();
    return secret
      ? crypto.createHmac("sha256", secret).update(`ttd-jid-key-v1:${cacheKey}`).digest("hex")
      : sha256Hex(cacheKey);
  }

  function deriveJidCipherKey(cacheKey) {
    const secret = resolveSecret();
    return secret
      ? crypto.createHmac("sha256", secret).update(`ttd-jid-v1:${cacheKey}`).digest()
      : crypto.createHash("sha256").update(`ttd-jid-v1:${cacheKey}`).digest();
  }

  function encryptJidValue(cacheKey, jid) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", deriveJidCipherKey(cacheKey), iv);
    const enc = Buffer.concat([cipher.update(String(jid), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
  }

  function decryptJidValue(cacheKey, packed) {
    const parts = String(packed || "").split(":");
    if (parts.length !== 3) return "";
    const [ivHex, tagHex, encHex] = parts;
    if (!/^[0-9a-f]{24}$/i.test(ivHex) || !/^[0-9a-f]{32}$/i.test(tagHex) || !/^[0-9a-f]+$/i.test(encHex)) {
      return "";
    }
    try {
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        deriveJidCipherKey(cacheKey),
        Buffer.from(ivHex, "hex"),
      );
      decipher.setAuthTag(Buffer.from(tagHex, "hex"));
      const dec = Buffer.concat([decipher.update(Buffer.from(encHex, "hex")), decipher.final()]);
      return dec.toString("utf8").trim();
    } catch (_) {
      return "";
    }
  }

  function pruneDiskEntries(now = nowFn()) {
    let changed = false;
    for (const [k, entry] of diskEntries.entries()) {
      if (!entry || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= now) {
        diskEntries.delete(k);
        changed = true;
      }
    }
    while (diskEntries.size > safeMaxEntries) {
      const oldest = diskEntries.keys().next().value;
      if (!oldest) break;
      diskEntries.delete(oldest);
      changed = true;
    }
    return changed;
  }

  function persistDiskCache() {
    if (!cacheFilePath) return;
    pruneDiskEntries();
    const entries = {};
    for (const [keyHash, entry] of diskEntries.entries()) {
      entries[keyHash] = entry;
    }
    writeJsonFileAtomic0600(
      cacheFilePath,
      { version: 1, entries },
      { logger, warnLabel: "JID cache" },
    );
  }

  function loadDiskCache() {
    if (!cacheFilePath) return;
    try {
      if (!fs.existsSync(cacheFilePath)) return;
      const parsed = JSON.parse(fs.readFileSync(cacheFilePath, "utf8"));
      const rawEntries = parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.entries && typeof parsed.entries === "object"
        ? parsed.entries
        : null;
      if (!rawEntries) return;
      const now = nowFn();
      let pruned = false;
      for (const [keyHash, item] of Object.entries(rawEntries)) {
        if (!/^[0-9a-f]{64}$/i.test(keyHash) || !item || typeof item !== "object") {
          pruned = true;
          continue;
        }
        const expiresAt = Number(item.expiresAt);
        const cachedAt = Number(item.cachedAt) || 0;
        if (
          item.verified === true &&
          typeof item.jidEnc === "string" &&
          Number.isFinite(expiresAt) &&
          expiresAt > now
        ) {
          diskEntries.set(keyHash.toLowerCase(), {
            jidEnc: item.jidEnc,
            verified: true,
            cachedAt: Number.isFinite(cachedAt) ? cachedAt : now,
            expiresAt,
          });
        } else {
          pruned = true;
        }
      }
      if (pruneDiskEntries(now) || pruned) {
        persistDiskCache();
      }
    } catch (err) {
      logger?.warn?.(`[WA-Bridge] Could not load persisted JID cache: ${err?.message || "read error"}`);
    }
  }

  function readCachedJid(cacheKey) {
    const now = nowFn();
    const mem = cache.get(cacheKey);
    if (mem && mem.verified === true && typeof mem.jid === "string" && mem.jid) {
      if (!Number.isFinite(mem.expiresAt) || mem.expiresAt > now) {
        if (cacheFilePath) {
          const keyHash = hashDiskKey(cacheKey);
          const disk = diskEntries.get(keyHash);
          if (disk) {
            diskEntries.delete(keyHash);
            diskEntries.set(keyHash, disk);
          }
        }
        return mem.jid;
      }
      cache.del?.(cacheKey);
    }
    if (!cacheFilePath) return "";
    const keyHash = hashDiskKey(cacheKey);
    const disk = diskEntries.get(keyHash);
    if (!disk) return "";
    if (!Number.isFinite(disk.expiresAt) || disk.expiresAt <= now) {
      diskEntries.delete(keyHash);
      persistDiskCache();
      return "";
    }
    const decrypted = decryptJidValue(cacheKey, disk.jidEnc);
    if (!decrypted) {
      diskEntries.delete(keyHash);
      persistDiskCache();
      return "";
    }
    diskEntries.delete(keyHash);
    diskEntries.set(keyHash, disk);
    cache.set(
      cacheKey,
      { jid: decrypted, verified: true, cachedAt: disk.cachedAt || now, expiresAt: disk.expiresAt },
      Math.max(100, disk.expiresAt - now),
    );
    return decrypted;
  }

  function writeCachedJid(cacheKey, resolvedJid) {
    const now = nowFn();
    const expiresAt = now + safeTtlMs;
    cache.set(cacheKey, { jid: resolvedJid, verified: true, cachedAt: now, expiresAt }, safeTtlMs);
    if (cacheFilePath) {
      const keyHash = hashDiskKey(cacheKey);
      if (diskEntries.has(keyHash)) diskEntries.delete(keyHash);
      diskEntries.set(keyHash, {
        jidEnc: encryptJidValue(cacheKey, resolvedJid),
        verified: true,
        cachedAt: now,
        expiresAt,
      });
      persistDiskCache();
    }
  }

  function deleteCachedJid(cacheKey) {
    cache.del(cacheKey);
    if (cacheFilePath) {
      const keyHash = hashDiskKey(cacheKey);
      if (diskEntries.delete(keyHash)) {
        persistDiskCache();
      }
    }
  }

  loadDiskCache();

  return {
    async resolve(whatsappNumber, lookupFn, fallbackJid) {
      const cleanNumber = String(whatsappNumber || "").trim();
      const defaultJid = fallbackJid || `${cleanNumber}@s.whatsapp.net`;
      const cacheKey = buildKey(cleanNumber);
      const cachedJid = readCachedJid(cacheKey);
      if (cachedJid) {
        return { jid: cachedJid, cached: true, verified: true };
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
          deleteCachedJid(cacheKey);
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
        deleteCachedJid(cacheKey);
        throw new Error("Recipient number is not registered on WhatsApp");
      }

      if (entry && entry.exists === true) {
        const resolvedJid = typeof entry.jid === "string" && entry.jid.trim() ? entry.jid.trim() : defaultJid;
        writeCachedJid(cacheKey, resolvedJid);
        return { jid: resolvedJid, cached: false, verified: true };
      }

      // Ambiguous or empty lookup response — use default JID for this send only, never cache as verified.
      return { jid: defaultJid, cached: false, verified: false };
    },
    invalidate(whatsappNumber) {
      const cleanNumber = String(whatsappNumber || "").trim();
      if (!cleanNumber) return;
      deleteCachedJid(buildKey(cleanNumber));
    },
    clear() {
      cache.flushAll();
      if (cacheFilePath) {
        diskEntries.clear();
        persistDiskCache();
      }
    },
  };
}

function normalizeBookingStatusTicketId(value) {
  const clean = sanitizeText(String(value || "").trim().replace(/^#+/, ""), 48).toUpperCase();
  return /^[A-Z0-9_-]{1,48}$/.test(clean) ? clean : "";
}

function bookingStatusKey(ticketId, outcome) {
  const cleanTicket = normalizeBookingStatusTicketId(ticketId);
  const cleanOutcome = String(outcome || "").trim().toUpperCase();
  if (!cleanTicket || !["SUCCESS", "FAILED"].includes(cleanOutcome)) return "";
  return `${cleanTicket}:${cleanOutcome}`;
}

function buildBookingStatusMessage(logEntry = {}, recipientContext = {}) {
  const outcome = String(logEntry.status || "").trim().toUpperCase();
  if (!["SUCCESS", "FAILED"].includes(outcome)) return "";
  const date = sanitizeCaptionFragment(logEntry.slotDate || recipientContext.dateLabel || "", 40);
  const slot = sanitizeCaptionFragment(logEntry.slotTime || recipientContext.slotLabel || "", 40);
  const contact = sanitizeCaptionFragment(recipientContext.contactPerson || "", 80);
  const pilgrimNames = sanitizeCaptionFragment(recipientContext.pilgrimNames || "", 100);
  const rawBatch = recipientContext.batchNumber ?? logEntry.batchNumber;
  const safeBatchNumber = Number.isInteger(Number(rawBatch)) && Number(rawBatch) > 0
    ? Number(rawBatch)
    : 0;
  const safePayCode = normalizePayCode(recipientContext.payCode || logEntry.payCode || "");

  const statusTitle = outcome === "SUCCESS"
    ? (safeBatchNumber > 0 ? `✅ *CONFIRMED — QR #${safeBatchNumber}*` : "✅ *BOOKING CONFIRMED*")
    : (safeBatchNumber > 0 ? `❌ *PAYMENT FAILED — QR #${safeBatchNumber}*` : "❌ *PAYMENT FAILED*");
  const header = safePayCode ? `${statusTitle} • \`ID: ${safePayCode}\`` : statusTitle;

  const lines = [header];
  // Commented out per user preference (keep temporarily hidden from status text):
  // if (pilgrimNames) {
  //   lines.push(`👥 ${pilgrimNames}`);
  // } else if (contact) {
  //   lines.push(`👤 ${contact}`);
  // }
  // const slotText = [date, slot].filter(Boolean).join(" • ");
  // if (slotText) lines.push(`📅 ${slotText}`);
  lines.push("");
  lines.push(outcome === "SUCCESS"
    ? "_Paid & confirmed — you can pay the next QR now._"
    : "_Payment did not complete — check UPI before retrying._");
  const full = lines.join("\n");
  if (full.length <= MAX_WHATSAPP_CAPTION_LENGTH) return full;
  return `${full.slice(0, MAX_WHATSAPP_CAPTION_LENGTH - 1).trimEnd()}…`;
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
  sendTextFn = null,
  autoSendBookingStatus = false,
  autoStatusSuccessDelayMs = 0,
  resolveJidFn = null,
  logBookingFn = null,
  getDashboardBookingsFn = null,
  sentDedupFilePath = "",
  qrHistoryDir = "",
  nowFn = () => Date.now(),
  logger = console,
  dedupTtlMs = DEFAULT_DEDUP_TTL_MS,
  minSendIntervalMs = DEFAULT_MIN_SEND_INTERVAL_MS,
  maxSendJitterMs = 0,
  randomFn = Math.random,
  maxQueueDepth = DEFAULT_MAX_QUEUE_DEPTH,
  sendTimeoutMs = 0,
  sendExecutionTimeoutMs = 0,
  enableQrBatchBanner = true,
  qrBatchResetMs = DEFAULT_QR_BATCH_RESET_MS,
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
  const parsedAutoSuccessDelay = Number(autoStatusSuccessDelayMs);
  const safeAutoStatusSuccessDelayMs = Number.isFinite(parsedAutoSuccessDelay)
    ? Math.max(0, Math.min(10 * 60 * 1000, Math.floor(parsedAutoSuccessDelay)))
    : 0;
  const parsedJitter = Number(maxSendJitterMs);
  const safeMaxSendJitterMs = Number.isFinite(parsedJitter)
    ? Math.max(0, Math.min(MAX_MIN_SEND_INTERVAL_MS, Math.floor(parsedJitter)))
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
  let executeQueuedBridgeDispatch;
  const pendingQueueJobs = [];
  let nextQueueJobSeq = 0;
  let lastSendSettledAt = 0;
  const serverStartedAt = nowFn();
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
  let sseKeepaliveTimer = null;
  let isQueuePaused = false;
  const qrBatchSequencer = enableQrBatchBanner
    ? createRecipientBatchSequencer({ resetAfterMs: qrBatchResetMs, nowFn })
    : null;
  const pauseWaiters = new Set();
  let isDraining = false;
  let isClosed = false;
  const drainWaiters = new Set();

  function waitWhileQueuePaused() {
    if (!isQueuePaused) return Promise.resolve();
    if (isDraining || isClosed) {
      const err = new Error("WhatsApp bridge is shutting down while queue was paused");
      err.statusCode = 503;
      return Promise.reject(err);
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      pauseWaiters.add(waiter);
    });
  }

  function resolveQueuePauseWaiters() {
    for (const waiter of Array.from(pauseWaiters)) {
      pauseWaiters.delete(waiter);
      waiter.resolve();
    }
  }

  function rejectQueuePauseWaiters(message) {
    const err = new Error(String(message || "WhatsApp bridge is shutting down while queue was paused"));
    err.statusCode = 503;
    for (const waiter of Array.from(pauseWaiters)) {
      pauseWaiters.delete(waiter);
      waiter.reject(err);
    }
  }

  function setQueuePaused(nextPaused) {
    const target = Boolean(nextPaused);
    if (target === isQueuePaused) return isQueuePaused;
    isQueuePaused = target;
    if (!isQueuePaused) {
      resolveQueuePauseWaiters();
    }
    scheduleDashboardBroadcast();
    return isQueuePaused;
  }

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

  const dashByMessageId = new Map();
  const earlyDeliveryAckByMessageId = new Map();

  function trackDashMessageRecord(messageId, rec) {
    const cleanId = sanitizeText(String(messageId || ""), 80);
    if (!cleanId || !rec) return;
    if (dashByMessageId.has(cleanId)) dashByMessageId.delete(cleanId);
    dashByMessageId.set(cleanId, rec);
    while (dashByMessageId.size > MAX_RECENT_QR_HISTORY * 2) {
      const oldestKey = dashByMessageId.keys().next().value;
      if (!oldestKey) break;
      dashByMessageId.delete(oldestKey);
    }
  }

  function hydrateDashDedupFromRecords(records, dayStamp, { asLiveRefs = false } = {}) {
    for (let i = records.length - 1; i >= 0; i -= 1) {
      const rec = records[i];
      if (!rec) continue;
      if (!rec.dayStamp && dayStamp) rec.dayStamp = dayStamp;
      const targetRec = asLiveRefs ? rec : { ...rec, dayStamp };
      if (rec.dedupHash) {
        trackDashDedupRecord(rec.dedupHash, targetRec);
      }
      if (rec.messageId) {
        trackDashMessageRecord(rec.messageId, targetRec);
      }
    }
  }

  function normalizeDeliveryAck(rawAck) {
    const code = Math.floor(Number(rawAck));
    if (code === 2) return 2;
    if (code === 3) return 3;
    if (code === 4 || code === 5) return 4;
    return 0;
  }

  function pruneEarlyDeliveryAcks(now = nowFn()) {
    for (const [msgId, entry] of earlyDeliveryAckByMessageId.entries()) {
      if (!entry || entry.expiresAt <= now) {
        earlyDeliveryAckByMessageId.delete(msgId);
      }
    }
    while (earlyDeliveryAckByMessageId.size > 200) {
      const oldestKey = earlyDeliveryAckByMessageId.keys().next().value;
      if (!oldestKey) break;
      earlyDeliveryAckByMessageId.delete(oldestKey);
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
    const safeTs = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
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
      payCode: normalizePayCode(rec.payCode || ""),
      batchNumber: Number.isInteger(Number(rec.batchNumber)) && Number(rec.batchNumber) > 0
        ? Number(rec.batchNumber)
        : 0,
      amountText: rec.amountText || "",
      timerText: rec.timerText || "",
      paymentExpiresAt: Number(rec.paymentExpiresAt) || 0,
      enqueuedAt: rec.enqueuedAt || 0,
      startedAt: rec.startedAt || 0,
      settledAt: rec.settledAt || 0,
      serverAckAt: safeTs(rec.serverAckAt),
      deliveredAt: safeTs(rec.deliveredAt),
      readAt: safeTs(rec.readAt),
      durationMs: rec.durationMs ?? null,
      dedupHits: Math.max(0, Math.floor(Number(rec.dedupHits) || 0)),
      dedupHash: /^[0-9a-f]{64}$/i.test(String(rec.dedupHash || ""))
        ? String(rec.dedupHash).toLowerCase()
        : "",
      recipientHash: /^[0-9a-f]{64}$/i.test(String(rec.recipientHash || ""))
        ? String(rec.recipientHash).toLowerCase()
        : "",
      deliveryAck: normalizeDeliveryAck(rec.deliveryAck),
      repliedAt: safeTs(rec.repliedAt),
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
    const recipientHash = /^[0-9a-f]{64}$/i.test(String(raw.recipientHash || ""))
      ? String(raw.recipientHash).toLowerCase()
      : "";
    const deliveryAck = normalizeDeliveryAck(raw.deliveryAck);
    const parseOptTs = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
    const serverAckAt = parseOptTs(raw.serverAckAt);
    const deliveredAt = parseOptTs(raw.deliveredAt);
    const readAt = parseOptTs(raw.readAt);
    const repliedAt = parseOptTs(raw.repliedAt);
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
        payCode: normalizePayCode(raw.payCode || ""),
        batchNumber: Number.isInteger(Number(raw.batchNumber)) && Number(raw.batchNumber) > 0
          ? Number(raw.batchNumber)
          : 0,
        amountText: sanitizeText(String(raw.amountText || ""), 40),
        timerText,
        paymentExpiresAt,
        enqueuedAt,
        startedAt,
        settledAt,
        serverAckAt,
        deliveredAt,
        readAt,
        durationMs,
        dedupHits,
        dedupHash,
        recipientHash,
        deliveryAck,
        repliedAt,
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
    const payload = {
      dateStamp,
      sentTotal: Math.max(0, Math.floor(Number(stateSnapshot?.sentTotal) || 0)),
      failedTotal: Math.max(0, Math.floor(Number(stateSnapshot?.failedTotal) || 0)),
      dedupTotal: Math.max(0, Math.floor(Number(stateSnapshot?.dedupTotal) || 0)),
      recentQr: Array.isArray(stateSnapshot?.recentQr)
        ? stateSnapshot.recentQr.slice(0, MAX_RECENT_QR_HISTORY).map(serializeQrRecord)
        : [],
    };
    writeJsonFileAtomic0600(filePath, payload, {
      ensureDirMode: 0o700,
      logger,
      warnLabel: "QR history",
    });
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

  function syncUpdatedRecordToArchivedDay(rec, updater) {
    if (!rec?.dayStamp || rec.dayStamp === activeHistoryDate || !qrHistoryDir) return false;
    const archived = readQrHistoryFile(rec.dayStamp, { recoverInterrupted: false });
    if (!archived.exists) return false;
    const idx = archived.recentQr.findIndex(
      (r) => r.seq === rec.seq || (rec.dedupHash && r.dedupHash && r.dedupHash === rec.dedupHash),
    );
    if (idx < 0) return false;
    updater(archived.recentQr[idx], archived);
    writeQrHistoryFile(rec.dayStamp, archived);
    return true;
  }

  function recordDashboardDuplicateHit(dedupKey) {
    ensureCurrentDayHistory();
    dedupTotal += 1;
    if (dedupKey) {
      const dHash = hashDedupKey(dedupKey);
      const dupRec = dashByDedupHash.get(dHash);
      if (dupRec) {
        dupRec.dedupHits = (dupRec.dedupHits || 0) + 1;
        syncUpdatedRecordToArchivedDay(dupRec, (archRec) => {
          archRec.dedupHits = dupRec.dedupHits;
        });
      }
    }
    persistActiveQrHistory();
    scheduleDashboardBroadcast();
  }

  function applyDeliveryAckFields(rec, nextAck, tsSource = {}) {
    if (!rec || nextAck < 2) return false;
    const prevAck = normalizeDeliveryAck(rec.deliveryAck);
    let changed = false;
    if (nextAck > prevAck) {
      rec.deliveryAck = nextAck;
      changed = true;
    }
    const fallbackTs = Number(tsSource.fallbackNow || nowFn());
    if (nextAck >= 2 && !rec.serverAckAt) {
      rec.serverAckAt = Number(tsSource.serverAckAt) || fallbackTs;
      changed = true;
    }
    if (nextAck >= 3 && !rec.deliveredAt) {
      rec.deliveredAt = Number(tsSource.deliveredAt) || fallbackTs;
      changed = true;
    }
    if (nextAck >= 4 && !rec.readAt) {
      rec.readAt = Number(tsSource.readAt) || fallbackTs;
      changed = true;
    }
    return changed;
  }

  const bookingStatusJobsByDay = new Map();
  const bookingStatusUnreadableDays = new Set();
  const bookingStatusRecipients = new Map();
  const pendingAutoStatusTimers = new Map();
  const suppressedAutoStatusKeys = new Set();
  const bookingCardStore = createBookingCardStore({
    historyDir: qrHistoryDir,
    writeJsonAtomicFn: writeJsonFileAtomic0600,
    nowFn,
    logger,
  });
  const freeCardStore = createFreeCardStore({
    historyDir: qrHistoryDir,
    writeJsonAtomicFn: writeJsonFileAtomic0600,
    nowFn,
    logger,
  });
  const STATUS_RECIPIENT_TTL_MS = 24 * 60 * 60 * 1000;
  const STATUS_RECIPIENT_LIMIT = 200;
  let autoStatusEnabled = Boolean(autoSendBookingStatus);
  let bookingStatusRecoveryComplete = false;

  function bookingStatusFilePath(dayStamp) {
    if (!qrHistoryDir || !/^\d{4}-\d{2}-\d{2}$/.test(String(dayStamp || ""))) return "";
    return path.join(qrHistoryDir, `booking-status-${dayStamp}.json`);
  }

  function sanitizePublicStatusError(value) {
    return sanitizeText(String(value || ""), 120)
      .replace(/\+?\d[\d\s().-]{8,}\d/g, "••••");
  }

  function publicBookingStatusJob(rec) {
    return {
      jobId: Number(rec.jobId) || 0,
      ticketId: rec.ticketId,
      outcome: rec.outcome,
      state: rec.status,
      trigger: rec.trigger || "manual",
      sourceDateStamp: rec.sourceDateStamp || rec.dayStamp || "",
      messageId: rec.messageId || null,
      deliveryAck: normalizeDeliveryAck(rec.deliveryAck),
      serverAckAt: Number(rec.serverAckAt) || 0,
      deliveredAt: Number(rec.deliveredAt) || 0,
      readAt: Number(rec.readAt) || 0,
      enqueuedAt: Number(rec.enqueuedAt) || 0,
      startedAt: Number(rec.startedAt) || 0,
      settledAt: Number(rec.settledAt) || 0,
      dispatchStarted: Boolean(rec.dispatchStarted),
      retryable: Boolean(rec.retryable),
      stalled: Boolean(rec.stalled),
      attempt: Math.max(1, Math.floor(Number(rec.attempt) || 1)),
      errorCode: sanitizeText(rec.errorCode || "", 40),
      error: sanitizePublicStatusError(rec.error),
    };
  }

  function normalizeBookingStatusJob(raw, fallbackDay) {
    const ticketId = normalizeBookingStatusTicketId(raw?.ticketId);
    const outcome = String(raw?.outcome || "").trim().toUpperCase();
    const status = String(raw?.status || raw?.state || "").trim().toUpperCase();
    if (!bookingStatusKey(ticketId, outcome) || !["QUEUED", "ACTIVE", "SENT", "FAILED"].includes(status)) return null;
    return {
      jobId: Math.max(0, Math.floor(Number(raw.jobId) || 0)),
      ticketId,
      outcome,
      status,
      trigger: raw.trigger === "auto" ? "auto" : "manual",
      dayStamp: fallbackDay,
      sourceDateStamp: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.sourceDateStamp || "")) ? raw.sourceDateStamp : fallbackDay,
      messageId: raw.messageId ? sanitizeText(String(raw.messageId), 80) : null,
      deliveryAck: normalizeDeliveryAck(raw.deliveryAck),
      serverAckAt: Number(raw.serverAckAt) || 0,
      deliveredAt: Number(raw.deliveredAt) || 0,
      readAt: Number(raw.readAt) || 0,
      enqueuedAt: Number(raw.enqueuedAt) || 0,
      startedAt: Number(raw.startedAt) || 0,
      settledAt: Number(raw.settledAt) || 0,
      dispatchStarted: Boolean(raw.dispatchStarted),
      retryable: Boolean(raw.retryable),
      stalled: Boolean(raw.stalled),
      attempt: Math.max(1, Math.floor(Number(raw.attempt) || 1)),
      errorCode: sanitizeText(raw.errorCode || "", 40),
      error: sanitizeText(raw.error || "", 120),
    };
  }

  function writeBookingStatusDay(dayStamp) {
    const filePath = bookingStatusFilePath(dayStamp);
    if (!filePath) return;
    const jobs = Array.from((bookingStatusJobsByDay.get(dayStamp) || new Map()).values())
      .map(publicBookingStatusJob);
    const ok = writeJsonFileAtomic0600(filePath, {
      dateStamp: dayStamp,
      jobs,
    }, { ensureDirMode: 0o700, logger, warnLabel: "booking status history" });
    if (!ok) {
      const err = new Error("Could not persist booking status state");
      err.code = "ESTATUSPERSIST";
      throw err;
    }
  }

  function loadBookingStatusDay(dayStamp, { recoverInterrupted = false } = {}) {
    if (bookingStatusJobsByDay.has(dayStamp)) return bookingStatusJobsByDay.get(dayStamp);
    const jobs = new Map();
    bookingStatusJobsByDay.set(dayStamp, jobs);
    const filePath = bookingStatusFilePath(dayStamp);
    if (!filePath || !fs.existsSync(filePath)) return jobs;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.jobs)) {
        throw new Error("Invalid booking status history shape");
      }
      let recovered = 0;
      for (const raw of parsed.jobs) {
        const job = normalizeBookingStatusJob(raw, dayStamp);
        if (!job) continue;
        if (recoverInterrupted && (job.status === "QUEUED" || job.status === "ACTIVE")) {
          job.status = "FAILED";
          job.retryable = !job.dispatchStarted;
          job.stalled = Boolean(job.dispatchStarted);
          job.errorCode = "ERESTART";
          job.error = "Bridge restarted before booking status settled";
          job.settledAt = nowFn();
          recovered += 1;
        }
        jobs.set(bookingStatusKey(job.ticketId, job.outcome), job);
        if (job.messageId) trackDashMessageRecord(job.messageId, job);
      }
      if (recovered > 0) writeBookingStatusDay(dayStamp);
    } catch (err) {
      bookingStatusUnreadableDays.add(dayStamp);
      jobs.clear();
      logger?.warn?.(`[WA-Bridge] Could not load booking status history: ${err?.message || "read error"}`);
    }
    return jobs;
  }

  function listBookingStatusDates() {
    if (!qrHistoryDir) return [];
    try {
      if (!fs.existsSync(qrHistoryDir)) return [];
      return fs.readdirSync(qrHistoryDir)
        .map(name => name.match(/^booking-status-(\d{4}-\d{2}-\d{2})\.json$/)?.[1] || "")
        .filter(Boolean);
    } catch (_) {
      return [];
    }
  }

  function ensureBookingStatusHistory() {
    const today = todayDateStamp();
    const yesterday = dateStampForOffsetDays(-1);
    const recoverInterrupted = !bookingStatusRecoveryComplete;
    loadBookingStatusDay(today, { recoverInterrupted });
    loadBookingStatusDay(yesterday, { recoverInterrupted });
    bookingStatusRecoveryComplete = true;
    return { today, yesterday };
  }

  function rememberBookingStatusRecipient(dashRecord, payload, details = {}) {
    const ticketId = normalizeBookingStatusTicketId(payload?.paymentDetails?.ticketId);
    if (!ticketId || !dashRecord?.dayStamp) return;
    const whatsappNumber = normalizeWhatsappNumber(payload?.whatsappNumber || "");
    if (!whatsappNumber) return;
    const key = `${dashRecord.dayStamp}:${ticketId}`;
    const previous = bookingStatusRecipients.get(key);
    if (previous && previous.whatsappNumber !== whatsappNumber) {
      previous.ambiguous = true;
      return;
    }
    bookingStatusRecipients.delete(key);
    bookingStatusRecipients.set(key, {
      qrSeq: dashRecord.seq,
      dayStamp: dashRecord.dayStamp,
      ticketId,
      payCode: normalizePayCode(dashRecord.payCode || payload?.payCode || ""),
      batchNumber: Number.isInteger(Number(dashRecord.batchNumber)) && Number(dashRecord.batchNumber) > 0
        ? Number(dashRecord.batchNumber)
        : 0,
      qrMessageId: sanitizeText(String(details?.messageId || dashRecord.messageId || ""), 80) || null,
      whatsappNumber,
      contactPerson: String(payload.contactPerson || "").slice(0, 80),
      serviceLabel: payload.paymentDetails?.serviceLabel || "",
      dateLabel: payload.paymentDetails?.dateLabel || "",
      slotLabel: payload.paymentDetails?.slotLabel || "",
      amountText: payload.amountText || "",
      pilgrimCount: payload.paymentDetails?.pilgrimCount || 0,
      pilgrimNames: payload.paymentDetails?.pilgrimNames || "",
      addonsText: payload.paymentDetails?.addonsText || "",
      savedAt: nowFn(),
      expiresAt: nowFn() + STATUS_RECIPIENT_TTL_MS,
      ambiguous: false,
    });
    for (const [k, rec] of bookingStatusRecipients) {
      if (rec.expiresAt <= nowFn()) bookingStatusRecipients.delete(k);
    }
    while (bookingStatusRecipients.size > STATUS_RECIPIENT_LIMIT) {
      bookingStatusRecipients.delete(bookingStatusRecipients.keys().next().value);
    }
  }

  function forgetBookingStatusRecipient(dashRecord) {
    const ticketId = normalizeBookingStatusTicketId(dashRecord?.ticketId);
    if (!ticketId) return;
    const key = `${dashRecord.dayStamp}:${ticketId}`;
    if (bookingStatusRecipients.get(key)?.qrSeq === dashRecord.seq) {
      bookingStatusRecipients.delete(key);
    }
  }

  function resolveBookingStatusRecipient(ticketId, dayStamp) {
    const cleanTicket = normalizeBookingStatusTicketId(ticketId);
    if (!cleanTicket) return null;
    const days = [...new Set([dayStamp, dateStampForOffsetDays(-1)].filter(Boolean))];
    for (const day of days) {
      const key = `${day}:${cleanTicket}`;
      const direct = bookingStatusRecipients.get(key);
      if (!direct) continue;
      if (direct.expiresAt <= nowFn()) {
        bookingStatusRecipients.delete(key);
        continue;
      }
      if (direct.ambiguous) return null;
      return direct;
    }
    if (dayStamp !== activeHistoryDate) return null;
    let found = null;
    for (const rec of recentQrList) {
      if (rec.status !== "SENT" || normalizeBookingStatusTicketId(rec.ticketId) !== cleanTicket) continue;
      const match = String(rec.recipientLabel || "").trim().match(/^(\+91\s+[6-9]\d{4}\s+\d{5}|\+[1-9]\d{9,14})(?:\s*\(|$)/);
      if (!match) continue;
      const phone = normalizeWhatsappNumber(match[1]);
      if (!phone) continue;
      if (found && found.whatsappNumber !== phone) return null;
      found = {
        whatsappNumber: phone,
        contactPerson: "",
        serviceLabel: rec.serviceLabel || "",
        dateLabel: rec.dateLabel || "",
        slotLabel: rec.slotLabel || "",
        amountText: rec.amountText || "",
        ticketId: rec.ticketId || cleanTicket,
        payCode: normalizePayCode(rec.payCode || ""),
        batchNumber: Number.isInteger(Number(rec.batchNumber)) && Number(rec.batchNumber) > 0
          ? Number(rec.batchNumber)
          : 0,
        qrMessageId: rec.messageId || null,
        pilgrimCount: 0,
        pilgrimNames: "",
        addonsText: "",
      };
    }
    return found;
  }

  function bookingStatusEligibility(dayStamp) {
    const candidates = new Set();
    const eligibleDays = new Set([dayStamp, dateStampForOffsetDays(-1)]);
    for (const rec of bookingStatusRecipients.values()) {
      if (eligibleDays.has(rec.dayStamp) && rec.expiresAt > nowFn() && !rec.ambiguous) candidates.add(rec.ticketId);
    }
    if (dayStamp === activeHistoryDate) {
      for (const rec of recentQrList) {
        const ticketId = normalizeBookingStatusTicketId(rec.ticketId);
        if (rec.status === "SENT" && ticketId) candidates.add(ticketId);
      }
    }
    const eligible = [];
    for (const ticketId of candidates) {
      if (resolveBookingStatusRecipient(ticketId, dayStamp)) eligible.push(ticketId);
    }
    return eligible.sort();
  }

  function getBookingStatusDedupDays(dayStamp = "") {
    ensureCurrentDayHistory();
    const { today, yesterday } = ensureBookingStatusHistory();
    return [...new Set([dayStamp, today, yesterday].filter(Boolean))];
  }

  function bookingStatusDedup(ticketId, outcome, dayStamp = "") {
    const key = bookingStatusKey(ticketId, outcome);
    if (!key) return null;
    const days = getBookingStatusDedupDays(dayStamp);
    let retryableFailure = null;
    for (const day of days) {
      const rec = loadBookingStatusDay(day).get(key);
      if (!rec) continue;
      if (rec.status === "SENT" || rec.status === "QUEUED" || rec.status === "ACTIVE" || rec.dispatchStarted || rec.stalled) {
        return rec;
      }
      if (!retryableFailure) retryableFailure = rec;
    }
    return retryableFailure;
  }

  function hasSuccessfulBookingOutcome(ticketId, dayStamp = "") {
    const cleanTicket = normalizeBookingStatusTicketId(ticketId);
    if (!cleanTicket) return false;
    const days = getBookingStatusDedupDays(dayStamp);
    for (const day of days) {
      const successJob = loadBookingStatusDay(day).get(bookingStatusKey(cleanTicket, "SUCCESS"));
      if (successJob?.status === "SENT") return true;
      if (typeof getDashboardBookingsFn === "function") {
        try {
          const data = getDashboardBookingsFn(day);
          if ((Array.isArray(data?.rows) ? data.rows : []).some((row) =>
            normalizeBookingStatusTicketId(row?.ticketId) === cleanTicket && String(row?.status || "").toUpperCase() === "SUCCESS"
          )) return true;
        } catch (_) {}
      }
    }
    return false;
  }

  function settleBookingStatusJob(rec, nextStatus, { messageId = null, error = "", errorCode = "", deliveryAck = 0 } = {}) {
    if (!rec) return;
    rec.status = nextStatus;
    rec.error = sanitizeText(error, 120);
    rec.errorCode = sanitizeText(errorCode, 40);
    rec.settledAt = nowFn();
    if (messageId) {
      rec.messageId = sanitizeText(String(messageId), 80) || null;
      trackDashMessageRecord(rec.messageId, rec);
    }
    if (nextStatus === "SENT") {
      rec.retryable = false;
      rec.stalled = false;
      rec.error = "";
      rec.errorCode = "";
      pruneEarlyDeliveryAcks();
      const earlyEntry = rec.messageId ? earlyDeliveryAckByMessageId.get(rec.messageId) : null;
      const nextAck = Math.max(
        normalizeDeliveryAck(rec.deliveryAck),
        normalizeDeliveryAck(deliveryAck),
        earlyEntry?.ack || 0,
      );
      if (nextAck >= 2) {
        applyDeliveryAckFields(rec, nextAck, {
          serverAckAt: earlyEntry?.serverAckAt || 0,
          deliveredAt: earlyEntry?.deliveredAt || 0,
          readAt: earlyEntry?.readAt || 0,
          fallbackNow: rec.settledAt,
        });
      }
      if (rec.messageId) earlyDeliveryAckByMessageId.delete(rec.messageId);
    } else {
      rec.retryable = !rec.dispatchStarted;
      rec.stalled = Boolean(rec.dispatchStarted) && ["ESENDSTALLED", "ESENDEXECUTIONTIMEOUT"].includes(rec.errorCode);
    }
    writeBookingStatusDay(rec.dayStamp);
    scheduleDashboardBroadcast();
  }

  ensureBookingStatusHistory();

  function settleDashRecord(dashRecord, nextStatus, { messageId = null, error = "", deliveryAck = 0 } = {}) {
    if (!dashRecord) return;
    const prevStatus = dashRecord.status;
    dashRecord.status = nextStatus;
    dashRecord.error = nextStatus === "FAILED" ? String(error || "WhatsApp send failed").slice(0, 120) : "";
    if (messageId !== undefined && messageId !== null) {
      const cleanMessageId = sanitizeText(String(messageId), 80);
      dashRecord.messageId = cleanMessageId || null;
      if (cleanMessageId) {
        trackDashMessageRecord(cleanMessageId, dashRecord);
        pruneEarlyDeliveryAcks();
        const earlyEntry = earlyDeliveryAckByMessageId.get(cleanMessageId);
        const nextAck = Math.max(
          normalizeDeliveryAck(dashRecord.deliveryAck),
          normalizeDeliveryAck(deliveryAck),
          earlyEntry?.ack || 0,
        );
        if (nextStatus === "SENT" && nextAck >= 2) {
          applyDeliveryAckFields(dashRecord, nextAck, {
            serverAckAt: earlyEntry?.serverAckAt || 0,
            deliveredAt: earlyEntry?.deliveredAt || 0,
            readAt: earlyEntry?.readAt || 0,
            fallbackNow: nowFn(),
          });
        }
        earlyDeliveryAckByMessageId.delete(cleanMessageId);
      }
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

  function recordMessageDeliveryStatus({ messageId, statusCode } = {}) {
    if (isClosed) return { updated: false, deliveryAck: 0 };
    const cleanMsgId = sanitizeText(String(messageId || ""), 80);
    const nextAck = normalizeDeliveryAck(statusCode);
    if (!cleanMsgId || nextAck < 2) return { updated: false, deliveryAck: 0 };

    ensureCurrentDayHistory();
    const rec =
      dashByMessageId.get(cleanMsgId) ||
      recentQrList.find((r) => r.messageId === cleanMsgId) ||
      bookingCardStore.getByMessageId(cleanMsgId) ||
      freeCardStore.getByMessageId(cleanMsgId);
    const now = nowFn();
    if (!rec) {
      pruneEarlyDeliveryAcks(now);
      const prevEntry = earlyDeliveryAckByMessageId.get(cleanMsgId) || { ack: 0, serverAckAt: 0, deliveredAt: 0, readAt: 0 };
      const mergedAck = Math.max(prevEntry.ack || 0, nextAck);
      earlyDeliveryAckByMessageId.set(cleanMsgId, {
        ack: mergedAck,
        serverAckAt: prevEntry.serverAckAt || (nextAck >= 2 ? now : 0),
        deliveredAt: prevEntry.deliveredAt || (nextAck >= 3 ? now : 0),
        readAt: prevEntry.readAt || (nextAck >= 4 ? now : 0),
        expiresAt: now + 5 * 60 * 1000,
      });
      return { updated: false, deliveryAck: mergedAck, buffered: true };
    }
    if (rec.status === "FAILED") {
      return { updated: false, deliveryAck: Number(rec.deliveryAck) || 0 };
    }
    const currentAck = normalizeDeliveryAck(rec.deliveryAck);
    if (nextAck <= currentAck) {
      return { updated: false, deliveryAck: currentAck };
    }
    applyDeliveryAckFields(rec, nextAck, { fallbackNow: now });
    if (rec.isFreeCard) {
      freeCardStore.persistDay(rec.dayStamp);
    } else if (rec.cardKey || (rec.outcome && rec.sizeBytes !== undefined)) {
      bookingCardStore.persistDay(rec.dayStamp);
    } else if (rec.outcome) {
      writeBookingStatusDay(rec.dayStamp);
    } else if (!rec.dayStamp || rec.dayStamp === activeHistoryDate) {
      persistActiveQrHistory();
    } else {
      syncUpdatedRecordToArchivedDay(rec, (archRec) => {
        applyDeliveryAckFields(archRec, nextAck, {
          serverAckAt: rec.serverAckAt,
          deliveredAt: rec.deliveredAt,
          readAt: rec.readAt,
          fallbackNow: now,
        });
      });
    }
    scheduleDashboardBroadcast();
    return { updated: true, deliveryAck: nextAck, seq: rec.seq };
  }

  function buildRecipientHashes(candidates) {
    const list = Array.isArray(candidates) ? candidates : [candidates];
    const hashes = new Set();
    for (const item of list.slice(0, 12)) {
      const stripped = String(item || "").trim().split("@")[0].split(":")[0].trim();
      if (!stripped) continue;
      const norm = normalizeWhatsappNumber(stripped) || stripped.replace(/\D/g, "");
      if (/^\d{10,15}$/.test(norm)) {
        hashes.add(hashDedupKey(`recip:${norm}`));
      }
      const rawDigits = stripped.replace(/\D/g, "");
      if (/^[6-9]\d{9}$/.test(rawDigits)) {
        hashes.add(hashDedupKey(`recip:91${rawDigits}`));
      }
    }
    return hashes;
  }

  function isEligibleForReplyBadge(rec, targetHashes, now, messageTimestampMs = 0) {
    if (!rec || !rec.recipientHash || !targetHashes.has(rec.recipientHash)) return false;
    if (rec.status !== "SENT" && rec.status !== "ACTIVE" && rec.status !== "QUEUED") return false;
    if (Number(rec.repliedAt) > 0) return false;
    if (messageTimestampMs > 0 && Number(rec.enqueuedAt) > 0 && messageTimestampMs < Number(rec.enqueuedAt) - 10_000) {
      return false;
    }
    const expiresAt = Number(rec.paymentExpiresAt) || 0;
    if (expiresAt > 0) {
      return now <= expiresAt + 30 * 60 * 1000;
    }
    return now - (Number(rec.enqueuedAt) || 0) <= 2 * 60 * 60 * 1000;
  }

  function recordCustomerReplySignal({ phoneNumbers, messageTimestampMs = 0 } = {}) {
    if (isClosed) return { updated: false, count: 0 };
    const targetHashes = buildRecipientHashes(phoneNumbers);
    if (targetHashes.size === 0) return { updated: false, count: 0 };
    const safeMsgTs = Number.isFinite(Number(messageTimestampMs)) && Number(messageTimestampMs) > 0
      ? Number(messageTimestampMs)
      : 0;

    ensureCurrentDayHistory();
    const now = nowFn();
    let count = 0;
    for (const rec of recentQrList) {
      if (isEligibleForReplyBadge(rec, targetHashes, now, safeMsgTs)) {
        rec.repliedAt = now;
        count += 1;
      }
    }
    if (count > 0) {
      persistActiveQrHistory();
      scheduleDashboardBroadcast();
      return { updated: true, count };
    }
    // Check yesterday only in the first 2 hours after midnight for active QRs sent before 00:00.
    if (qrHistoryDir && new Date(now).getHours() < 2) {
      const yesterday = dateStampForOffsetDays(-1);
      const archived = readQrHistoryFile(yesterday, { recoverInterrupted: false });
      if (archived.exists) {
        let archCount = 0;
        for (const rec of archived.recentQr) {
          if (isEligibleForReplyBadge(rec, targetHashes, now, safeMsgTs)) {
            rec.repliedAt = now;
            archCount += 1;
          }
        }
        if (archCount > 0) {
          writeQrHistoryFile(yesterday, archived);
          scheduleDashboardBroadcast();
          return { updated: true, count: archCount };
        }
      }
    }
    return { updated: false, count: 0 };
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
      reconnectCount: Math.max(0, Math.floor(Number(st.reconnectCount) || 0)),
      mediaWarmAt: Number(st.mediaWarmAt) || 0,
      startedAt: Number(st.startedAt) || serverStartedAt,
      linkingQr: !connected && !terminalError ? sanitizeLinkingQr(st.linkingQr) : null,
    };
  }

  function serializePublicSnapshotQr(rec, { livePos = 0, dayStamp = "" } = {}) {
    const parsedMeta = parseSevaMetadata(rec.serviceLabel || "");
    return {
      seq: rec.seq,
      ...(dayStamp ? { dayStamp } : {}),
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
      payCode: normalizePayCode(rec.payCode || ""),
      batchNumber: Number.isInteger(Number(rec.batchNumber)) && Number(rec.batchNumber) > 0
        ? Number(rec.batchNumber)
        : 0,
      amountText: rec.amountText,
      timerText: rec.timerText || "",
      paymentExpiresAt: Number(rec.paymentExpiresAt) || 0,
      enqueuedAt: rec.enqueuedAt,
      startedAt: rec.startedAt || 0,
      settledAt: rec.settledAt,
      serverAckAt: Number(rec.serverAckAt) || 0,
      deliveredAt: Number(rec.deliveredAt) || 0,
      readAt: Number(rec.readAt) || 0,
      durationMs: rec.durationMs,
      dedupHits: rec.dedupHits || 0,
      deliveryAck: normalizeDeliveryAck(rec.deliveryAck),
      repliedAt: Number(rec.repliedAt) || 0,
      messageId: rec.messageId,
      error: rec.error,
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
      return serializePublicSnapshotQr(rec, { livePos });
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
      ...listBookingStatusDates(),
      ...bookingCardStore.listDates(),
      ...freeCardStore.listDates(),
    ]);
    const availableDates = Array.from(availableDateSet).sort((a, b) => b.localeCompare(a));
    const statusJobs = Array.from(loadBookingStatusDay(cleanDate).values())
      .map(publicBookingStatusJob)
      .sort((a, b) => Number(b.enqueuedAt || 0) - Number(a.enqueuedAt || 0));

    return {
      ok: true,
      generatedAt: nowFn(),
      socket: formatDashboardSocketState(st),
      bookingStatus: {
        autoSend: autoStatusEnabled,
        recipients: bookingStatusEligibility(cleanDate),
        jobs: statusJobs,
      },
      stats: {
        queuedCount: pendingQueueJobs.length,
        queuePaused: isQueuePaused,
        maxQueueDepth: safeMaxQueueDepth,
        minSendIntervalMs: safeMinIntervalMs,
        maxSendJitterMs: safeMaxSendJitterMs,
        startedAt: serverStartedAt,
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
      bookingCards: bookingCardStore.listPublicCards(cleanDate),
      freeCards: freeCardStore.listPublicCards(cleanDate),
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

  function listAllDashboardDates(currentDay, maxDays = 60) {
    let bookingDates = [];
    if (typeof getDashboardBookingsFn === "function") {
      try {
        const cur = getDashboardBookingsFn(currentDay);
        if (Array.isArray(cur?.availableDates)) bookingDates = cur.availableDates;
      } catch (_) {}
    }
    return Array.from(new Set([currentDay, ...bookingDates, ...listAvailableQrDates()]))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a))
      .slice(0, maxDays);
  }

  function buildDashboardRollup(maxDays = 60) {
    const currentDay = ensureCurrentDayHistory();
    const allDates = listAllDashboardDates(currentDay, maxDays);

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

  function searchDashboardHistory(rawQuery, { maxDays = 60, maxPerBucket = 80 } = {}) {
    const cleanQuery = sanitizeText(String(rawQuery || ""), 80);
    const q = cleanQuery.toLowerCase();
    const currentDay = ensureCurrentDayHistory();
    const allDates = listAllDashboardDates(currentDay, maxDays);

    if (q.length < 2) {
      return { ok: true, query: cleanQuery, daysScanned: allDates.length, qrMatches: [], bookingMatches: [] };
    }

    const qrMatches = [];
    const bookingMatches = [];
    for (const d of allDates) {
      if (qrMatches.length >= maxPerBucket && bookingMatches.length >= maxPerBucket) break;
      if (qrMatches.length < maxPerBucket) {
        const qrState = d === currentDay
          ? { recentQr: recentQrList }
          : readQrHistoryFile(d, { recoverInterrupted: false });
        for (const rec of qrState.recentQr || []) {
          const hay = [
            rec.recipientLabel,
            rec.serviceLabel,
            rec.serviceCode,
            rec.sevaName,
            rec.templeLabel,
            rec.ticketId,
            rec.dateLabel,
            rec.slotLabel,
            rec.messageId,
            rec.status,
            rec.error,
          ].join(" ").toLowerCase();
          if (hay.includes(q)) {
            qrMatches.push(serializePublicSnapshotQr(rec, { dayStamp: d }));
            if (qrMatches.length >= maxPerBucket) break;
          }
        }
      }
      if (bookingMatches.length < maxPerBucket && typeof getDashboardBookingsFn === "function") {
        let rows = [];
        try {
          const b = getDashboardBookingsFn(d);
          rows = Array.isArray(b?.rows) ? b.rows : [];
        } catch (_) {}
        for (const r of rows) {
          const hay = [
            r.recordedAt,
            r.status,
            r.service,
            r.bookingRefNo,
            r.ticketId,
            r.amountText,
            r.slotDate,
            r.routePath,
          ].join(" ").toLowerCase();
          if (hay.includes(q)) {
            bookingMatches.push({ ...r, dayStamp: d });
            if (bookingMatches.length >= maxPerBucket) break;
          }
        }
      }
    }
    return {
      ok: true,
      query: cleanQuery,
      daysScanned: allDates.length,
      qrMatches,
      bookingMatches,
    };
  }

  function stopSseKeepaliveIfIdle() {
    if (sseClients.size === 0 && sseKeepaliveTimer) {
      clearInterval(sseKeepaliveTimer);
      sseKeepaliveTimer = null;
    }
  }

  function removeSseClient(client) {
    sseClients.delete(client);
    stopSseKeepaliveIfIdle();
  }

  function ensureSseKeepaliveTimer() {
    if (isClosed || sseKeepaliveTimer || sseClients.size === 0) return;
    sseKeepaliveTimer = setInterval(() => {
      for (const client of Array.from(sseClients)) {
        if (!client.res || client.res.writableEnded || client.res.destroyed) {
          removeSseClient(client);
          continue;
        }
        try {
          client.res.write(": keepalive\n\n");
        } catch (_) {
          removeSseClient(client);
        }
      }
      stopSseKeepaliveIfIdle();
    }, SSE_KEEPALIVE_INTERVAL_MS);
    if (typeof sseKeepaliveTimer.unref === "function") {
      sseKeepaliveTimer.unref();
    }
  }

  function flushDashboardBroadcast() {
    dashboardBroadcastTimer = null;
    if (sseClients.size === 0) return;
    const cacheByDate = new Map();
    for (const client of Array.from(sseClients)) {
      if (!client.res || client.res.writableEnded || client.res.destroyed) {
        removeSseClient(client);
        continue;
      }
      const dKey = client.dateStamp || "";
      if (!cacheByDate.has(dKey)) {
        cacheByDate.set(dKey, `event: snapshot\ndata: ${JSON.stringify(buildDashboardSnapshot(dKey))}\n\n`);
      }
      try {
        client.res.write(cacheByDate.get(dKey));
      } catch (_) {
        removeSseClient(client);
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
    const obj = {};
    for (const [hash, exp] of persistedSentDedup.entries()) {
      obj[hash] = exp;
    }
    writeJsonFileAtomic0600(sentDedupFilePath, obj, {
      logger,
      warnLabel: "send dedup",
    });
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

      executeQueuedBridgeDispatch = async function executeQueuedBridgeDispatch({
        queueEntry,
        dashRecord,
        payload,
        dedupKey,
        dispatchFn,
        logRecipient,
        onSettled,
        kind,
      }) {
        let failureSettled = false;
        const setJobActiveState = () => {
          queueEntry.state = "active";
          dashRecord.status = "ACTIVE";
          dashRecord.startedAt = nowFn();
          if (kind === "QR" && dashRecord.dayStamp === activeHistoryDate) {
            persistActiveQrHistory();
          }
          scheduleDashboardBroadcast();
        };
        const ensureReadySocketConnection = async () => {
          if (typeof waitForConnectionFn !== "function") return;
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
        };
        try {
          await waitWhileQueuePaused();
          setJobActiveState();
          await ensureReadySocketConnection();

          const jitterWait = safeMaxSendJitterMs > 0
            ? Math.floor(Math.max(0, Math.min(0.999999999, Number(randomFn()) || 0)) * (safeMaxSendJitterMs + 1))
            : 0;
          const targetGapMs = safeMinIntervalMs + jitterWait;
          if (targetGapMs > 0 && lastSendSettledAt > 0) {
            const elapsed = Date.now() - lastSendSettledAt;
            const remaining = targetGapMs - elapsed;
            if (remaining > 0) {
              await delayMs(remaining);
            }
          }

          while (isQueuePaused) {
            if (queueEntry.state !== "queued") {
              queueEntry.state = "queued";
              dashRecord.status = "QUEUED";
              scheduleDashboardBroadcast();
            }
            await waitWhileQueuePaused();
            setJobActiveState();
            await ensureReadySocketConnection();
          }

          let sendError = null;
          let sendExecutionTimedOut = false;
          try {
            const sendAttemptPromise = Promise.resolve().then(() =>
              dispatchFn(payload, () => {
                if (kind === "BOOKING_STATUS") {
                  const previous = {
                    dispatchStarted: Boolean(dashRecord.dispatchStarted),
                    retryable: Boolean(dashRecord.retryable),
                  };
                  try {
                    if (sendExecutionTimedOut) {
                      const err = new Error("WhatsApp send stalled — check WhatsApp before retrying");
                      err.code = "ESENDSTALLED";
                      throw err;
                    }
                    dashRecord.dispatchStarted = true;
                    dashRecord.retryable = false;
                    writeBookingStatusDay(dashRecord.dayStamp);
                  } catch (err) {
                    dashRecord.dispatchStarted = previous.dispatchStarted;
                    dashRecord.retryable = previous.retryable;
                    throw err;
                  }
                }
              }),
            );
            // A timed-out dispatch cannot be cancelled. If it later proves to
            // have succeeded, make that outcome visible before any manual retry.
            sendAttemptPromise
              .then((result) => {
                if (!sendExecutionTimedOut || !dedupKey) return;
                recordSentDedup(dedupKey);
                setJobStatus(dedupKey, {
                  status: "sent",
                  messageId: result?.messageId || null,
                  recipientMasked: maskPhone(payload.whatsappNumber),
                });
                onSettled("SENT", {
                  messageId: result?.messageId || null,
                  deliveryAck: result?.statusCode || 0,
                });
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
            if (dedupKey) {
              recordSentDedup(dedupKey);
              setJobStatus(dedupKey, {
                status: "sent",
                messageId: result?.messageId || null,
                recipientMasked: maskedRecip,
              });
            }
            onSettled("SENT", {
              messageId: result?.messageId || null,
              deliveryAck: result?.statusCode || 0,
            });
            if (kind === "QR") {
              logger?.log?.(`[WA-Bridge] Sent QR image (${payload.pngBuffer.length} bytes) to ${logRecipient}`);
            } else {
              logger?.log?.(`[WA-Bridge] Sent booking status to ${logRecipient}`);
            }
            return result;
          } catch (err) {
            if (err?.code === "ESENDSTALLED") sendExecutionTimedOut = true;
            sendError = err;
            throw err;
          } finally {
            lastSendSettledAt = Date.now();
            if (sendError) {
              const errMsg = String(sendError?.message || "WhatsApp send failed").slice(0, 120);
              setJobStatus(dedupKey, {
                status: "failed",
                error: errMsg,
              });
              onSettled("FAILED", { error: errMsg, errorCode: sendError?.code || "" });
              failureSettled = true;
              logger?.warn?.(
                `[WA-Bridge] Failed to send ${kind === "QR" ? "QR" : "booking status"} to ${logRecipient}: ${sendError?.message || "unknown error"}`,
              );
            }
          }
        } catch (err) {
          if (!failureSettled) {
            const errMsg = String(err?.message || "WhatsApp send failed").slice(0, 120);
            setJobStatus(dedupKey, {
              status: "failed",
              error: errMsg,
            });
            onSettled("FAILED", { error: errMsg, errorCode: err?.code || "" });
          }
          throw err;
        } finally {
          const idx = pendingQueueJobs.indexOf(queueEntry);
          if (idx >= 0) pendingQueueJobs.splice(idx, 1);
          resolveDrainWaitersIfIdle();
          scheduleDashboardBroadcast();
        }
      };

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

    const rejectCrossSite = () => {
      if (secFetchSite !== "cross-site") return false;
      writeJson(res, 403, { ok: false, error: "Forbidden cross-site request" }, origin);
      return true;
    };

    if (
      (req.method === "GET" || req.method === "HEAD") &&
      (reqUrl.pathname === "/" ||
        reqUrl.pathname === "/index.html" ||
        reqUrl.pathname === "/dashboard.html")
    ) {
      if (rejectCrossSite()) return;
      res.writeHead(302, {
        Location: "/dashboard",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end();
      return;
    }

    if ((req.method === "GET" || req.method === "HEAD") && reqUrl.pathname === "/favicon.ico") {
      if (rejectCrossSite()) return;
      res.writeHead(204, {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end();
      return;
    }

    if (
      (req.method === "GET" || req.method === "HEAD") &&
      (reqUrl.pathname === "/dashboard" || reqUrl.pathname === "/dashboard/")
    ) {
      if (rejectCrossSite()) return;
      const boundPort = server.address()?.port || port;
      const html = req.method === "HEAD"
        ? ""
        : renderDashboardHtml({
            dashboardToken,
            initialDateStamp: todayDateStamp(),
            host,
            port: boundPort,
            initialAutoSend: autoStatusEnabled,
          });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; object-src 'none'",
        "Set-Cookie": `ttd_dash=${dashboardToken}; HttpOnly; SameSite=Strict; Path=/dashboard`,
      });
      res.end(html);
      return;
    }

    if (
      (req.method === "GET" || req.method === "POST") &&
      (reqUrl.pathname === "/dashboard/data" ||
        reqUrl.pathname === "/dashboard/stream" ||
        reqUrl.pathname === "/dashboard/csv" ||
        reqUrl.pathname === "/dashboard/rollup" ||
        reqUrl.pathname === "/dashboard/search" ||
        reqUrl.pathname === "/dashboard/queue-control" ||
        reqUrl.pathname === "/dashboard/status-control" ||
        reqUrl.pathname === "/dashboard/send-booking-status" ||
        reqUrl.pathname === "/dashboard/send-free-card" ||
        reqUrl.pathname === "/dashboard/booking-card-preview")
    ) {
      if (rejectCrossSite()) return;
      if (!isDashboardAuthValid(req, reqUrl, activeExpectedToken)) {
        writeJson(res, 401, { ok: false, error: "Unauthorized dashboard access" }, origin);
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/dashboard/status-control") {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          writeJson(res, err?.statusCode || 400, { ok: false, error: err?.message || "Invalid JSON" }, origin);
          return;
        }
        const action = String(body?.action || "").trim().toLowerCase();
        if (action === "enable") autoStatusEnabled = true;
        else if (action === "disable") autoStatusEnabled = false;
        else if (action === "toggle") autoStatusEnabled = !autoStatusEnabled;
        else {
          writeJson(res, 400, { ok: false, error: "Expected action: enable | disable | toggle" }, origin);
          return;
        }
        scheduleDashboardBroadcast();
        writeJson(res, 200, {
          ok: true,
          autoSendBookingStatus: autoStatusEnabled,
          queuePaused: isQueuePaused,
          queuedCount: pendingQueueJobs.length,
        }, origin);
        return;
      }
      if (reqUrl.pathname === "/dashboard/status-control") {
        writeJson(res, 405, { ok: false, error: "Method not allowed" }, origin);
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/dashboard/send-booking-status") {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          writeJson(res, err?.statusCode || 400, { ok: false, error: err?.message || "Invalid JSON" }, origin);
          return;
        }
        const resolved = resolveManualBookingStatusInput(body);
        if (!resolved.ok) {
          writeJson(res, resolved.statusCode || 400, {
            ok: false,
            code: resolved.code || "ESTATUSINPUT",
            error: resolved.error,
          }, origin);
          return;
        }
        if (resolved.skipped) {
          writeJson(res, 200, { ok: true, skipped: true, reason: resolved.reason }, origin);
          return;
        }
        if (resolved.duplicate) {
          writeJson(res, resolved.statusCode || 200, {
            ok: resolved.statusCode < 400,
            duplicate: true,
            ...(resolved.error ? { error: resolved.error } : {}),
            job: resolved.job,
          }, origin);
          return;
        }
        const queued = enqueueBookingStatusDispatch(resolved.logEntry, resolved.recipient, {
          trigger: "manual",
          dayStamp: resolved.dayStamp,
        });
        writeJson(res, queued.statusCode || 500, {
          ok: queued.ok,
          duplicate: Boolean(queued.duplicate),
          ...(queued.code ? { code: queued.code } : {}),
          ...(queued.error ? { error: queued.error } : {}),
          job: queued.job || null,
        }, origin);
        return;
      }
      if (reqUrl.pathname === "/dashboard/send-booking-status") {
        writeJson(res, 405, { ok: false, error: "Method not allowed" }, origin);
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/dashboard/send-free-card") {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          writeJson(res, err?.statusCode || 400, { ok: false, error: err?.message || "Invalid JSON" }, origin);
          return;
        }
        const dayStamp = String(body?.dayStamp || ensureCurrentDayHistory()).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dayStamp)) {
          writeJson(res, 400, { ok: false, error: "Invalid dayStamp" }, origin);
          return;
        }
        const seq = Math.floor(Number(body?.seq) || 0);
        if (seq < 1) {
          writeJson(res, 400, { ok: false, error: "Invalid free card seq" }, origin);
          return;
        }
        const cardRec = freeCardStore.findBySeq(dayStamp, seq);
        if (!cardRec) {
          writeJson(res, 404, { ok: false, error: "Free booking card not found" }, origin);
          return;
        }
        if (cardRec.status === "SENT" || cardRec.status === "QUEUED" || cardRec.status === "ACTIVE") {
          writeJson(res, 200, { ok: true, duplicate: true, card: freeCardStore.publicCard(cardRec) }, origin);
          return;
        }
        if (cardRec.dispatchStarted) {
          writeJson(
            res,
            409,
            { ok: false, error: "Previous send already started — check WhatsApp before resending" },
            origin,
          );
          return;
        }
        const whatsappNumber = freeCardStore.getRecipientPhone(dayStamp, seq);
        if (!whatsappNumber) {
          writeJson(
            res,
            409,
            { ok: false, error: "Recipient cleared after bridge restart — click Save Free on the tab again" },
            origin,
          );
          return;
        }
        const pngBuffer = freeCardStore.readCardPng(dayStamp, seq);
        if (!pngBuffer) {
          writeJson(res, 404, { ok: false, error: "Saved free card PNG is missing — click Save Free again" }, origin);
          return;
        }
        if (isDraining || isClosed) {
          writeJson(res, 503, { ok: false, error: "WhatsApp bridge is shutting down" }, origin);
          return;
        }
        if (pendingQueueJobs.length >= safeMaxQueueDepth) {
          writeJson(res, 503, { ok: false, error: `Bridge send queue is busy (limit ${safeMaxQueueDepth})` }, origin);
          return;
        }
        const resultPromise = enqueueFreeCardDispatch(cardRec, { dayStamp, whatsappNumber, pngBuffer });
        try {
          const out = await resultPromise;
          writeJson(res, 200, { ok: true, duplicate: false, ...out }, origin);
        } catch (err) {
          writeJson(res, 502, { ok: false, error: err?.message || "Failed to send free booking card" }, origin);
        }
        return;
      }
      if (reqUrl.pathname === "/dashboard/send-free-card") {
        writeJson(res, 405, { ok: false, error: "Method not allowed" }, origin);
        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/dashboard/booking-card-preview") {
        const kind = String(reqUrl.searchParams.get("kind") || "booking").trim().toLowerCase();
        if (kind !== "booking" && kind !== "free") {
          writeJson(res, 400, { ok: false, error: "Invalid kind" }, origin);
          return;
        }
        const dayStamp = String(reqUrl.searchParams.get("dayStamp") || "").trim();
        const rawSeq = String(reqUrl.searchParams.get("seq") || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dayStamp) || !/^\d+$/.test(rawSeq)) {
          writeJson(res, 400, { ok: false, error: "Invalid dayStamp or seq" }, origin);
          return;
        }
        const seq = Number.parseInt(rawSeq, 10);
        if (!Number.isSafeInteger(seq) || seq < 1) {
          writeJson(res, 400, { ok: false, error: "Invalid seq" }, origin);
          return;
        }
        const targetStore = kind === "free" ? freeCardStore : bookingCardStore;
        const pngBuffer = targetStore.readCardPng(dayStamp, seq);
        if (!pngBuffer) {
          writeJson(res, 404, { ok: false, error: "Card PNG not found" }, origin);
          return;
        }
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": String(pngBuffer.length),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(pngBuffer);
        return;
      }
      if (reqUrl.pathname === "/dashboard/booking-card-preview") {
        writeJson(res, 405, { ok: false, error: "Method not allowed" }, origin);
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/dashboard/queue-control") {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          writeJson(res, err?.statusCode || 400, { ok: false, error: err?.message || "Invalid JSON" }, origin);
          return;
        }
        const action = String(body?.action || "").trim().toLowerCase();
        if (action === "pause") setQueuePaused(true);
        else if (action === "resume") setQueuePaused(false);
        else if (action === "toggle") setQueuePaused(!isQueuePaused);
        else if (typeof body?.paused === "boolean") setQueuePaused(body.paused);
        else {
          writeJson(res, 400, { ok: false, error: "Expected action: pause | resume | toggle" }, origin);
          return;
        }
        writeJson(
          res,
          200,
          { ok: true, paused: isQueuePaused, queuedCount: pendingQueueJobs.length },
          origin,
        );
        return;
      }
      if (reqUrl.pathname === "/dashboard/queue-control") {
        writeJson(res, 405, { ok: false, error: "Method not allowed" }, origin);
        return;
      }
      if (req.method !== "GET") {
        writeJson(res, 405, { ok: false, error: "Method not allowed" }, origin);
        return;
      }

      const requestedDate = sanitizeText(reqUrl.searchParams.get("date") || "", 16);
      if (reqUrl.pathname === "/dashboard/rollup") {
        writeJson(res, 200, buildDashboardRollup(), origin);
        return;
      }
      if (reqUrl.pathname === "/dashboard/search") {
        const searchQ = reqUrl.searchParams.get("q") || "";
        writeJson(res, 200, searchDashboardHistory(searchQ), origin);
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
      if (sseClients.size >= MAX_SSE_CLIENTS) {
        writeJson(
          res,
          429,
          { ok: false, error: `Too many dashboard stream connections (max ${MAX_SSE_CLIENTS})` },
          origin,
        );
        return;
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      });
      const client = { res, dateStamp: requestedDate };
      const cleanupClient = () => removeSseClient(client);
      sseClients.add(client);
      ensureSseKeepaliveTimer();
      req.on("close", cleanupClient);
      res.on("close", cleanupClient);
      try {
        res.write(": connected\n\n");
        const initialSnap = buildDashboardSnapshot(requestedDate);
        const st = await Promise.resolve(getSocketState());
        initialSnap.socket = formatDashboardSocketState(st);
        if (res.writableEnded || res.destroyed) {
          cleanupClient();
          return;
        }
        res.write(`event: snapshot\ndata: ${JSON.stringify(initialSnap)}\n\n`);
      } catch (_) {
        cleanupClient();
      }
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
            paused: isQueuePaused,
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

      const usedPayCodes = new Set();
      for (const rec of recentQrList) {
        if (rec?.payCode) usedPayCodes.add(rec.payCode);
      }
      for (const rec of bookingStatusRecipients.values()) {
        if (rec?.payCode) usedPayCodes.add(rec.payCode);
      }
      const payCode = generateCustomerPayCode(usedPayCodes);
      payload.payCode = payCode;
      payload.caption = buildCaption({
        contactPerson: payload.contactPerson,
        amountText: payload.amountText,
        timerText: payload.timerText,
        paymentDetails: payload.paymentDetails,
        verifiedUpiPayUrl: payload.verifiedUpiPayUrl,
        payCode,
      });

      const dedupHash = payload.dedupKey ? hashDedupKey(payload.dedupKey) : "";
      const recipientHash = payload.whatsappNumber ? hashDedupKey(`recip:${payload.whatsappNumber}`) : "";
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
        payCode,
        batchNumber: 0,
        amountText: payload.amountText || "",
        timerText: payload.timerText || "",
        paymentExpiresAt,
        enqueuedAt,
        startedAt: 0,
        settledAt: 0,
        serverAckAt: 0,
        deliveredAt: 0,
        readAt: 0,
        durationMs: null,
        dedupHits: 0,
        dedupHash,
        recipientHash,
        deliveryAck: 0,
        repliedAt: 0,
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

      const executeQueuedSend = async () => executeQueuedBridgeDispatch({
        queueEntry,
        dashRecord,
        payload,
        dedupKey: payload.dedupKey,
        kind: "QR",
        logRecipient: formatRecipientLogLabel(payload),
        dispatchFn: async (args) => {
          if (!qrBatchSequencer) return sendImageFn(args);
          const batchNumber = qrBatchSequencer.next(args.whatsappNumber);
          dashRecord.batchNumber = batchNumber;
          if (dashRecord.dayStamp === activeHistoryDate) {
            persistActiveQrHistory();
          }
          const stamped = stampQrBatchBanner(args.pngBuffer, {
            batchNumber,
            payCode: args.payCode,
            pilgrimNames: args.paymentDetails?.pilgrimNames || "",
            contactPerson: args.contactPerson || "",
          });
          const nextCaption = buildCaption({
            contactPerson: args.contactPerson,
            amountText: args.amountText,
            timerText: args.timerText,
            paymentDetails: args.paymentDetails,
            verifiedUpiPayUrl: args.verifiedUpiPayUrl,
            batchNumber,
            payCode: args.payCode,
          });
          return sendImageFn({
            ...args,
            pngBuffer: stamped.pngBuffer,
            caption: nextCaption,
            batchNumber,
            payCode: args.payCode,
          });
        },
        onSettled: (nextStatus, details) => {
          if (nextStatus === "SENT") {
            rememberBookingStatusRecipient(dashRecord, payload, details);
          } else {
            forgetBookingStatusRecipient(dashRecord);
          }
          settleDashRecord(dashRecord, nextStatus, details);
        },
      });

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
            payCode,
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

    function enqueueBookingStatusDispatch(logEntry, recipient, { trigger = "manual", dayStamp = activeHistoryDate } = {}) {
      const outcome = String(logEntry?.status || "").toUpperCase();
      const ticketId = normalizeBookingStatusTicketId(logEntry?.ticketId);
      const compositeKey = bookingStatusKey(ticketId, outcome);
      if (!compositeKey || !recipient?.whatsappNumber) {
        return { ok: false, statusCode: 409, error: "No QR-backed recipient for this booking" };
      }
      const key = bookingStatusKey(ticketId, outcome);
      const existing = bookingStatusDedup(ticketId, outcome, dayStamp);
      if (existing) {
        if (existing.status === "SENT" || existing.status === "QUEUED" || existing.status === "ACTIVE") {
          return { ok: true, statusCode: existing.status === "SENT" ? 200 : 202, duplicate: true, job: publicBookingStatusJob(existing) };
        }
        if (trigger === "auto" || existing.dispatchStarted || existing.stalled) {
          return {
            ok: false,
            statusCode: 409,
            code: "ESTATUSRETRYNOTSAFE",
            error: "stalled — check WhatsApp",
            job: publicBookingStatusJob(existing),
          };
        }
      }
      if (existing?.status === "FAILED" && !existing.dispatchStarted && !existing.retryable) {
        return {
          ok: false,
          statusCode: 409,
          code: "ESTATUSRETRYNOTSAFE",
          error: "stalled — check WhatsApp",
          job: publicBookingStatusJob(existing),
        };
      }
      const checkedDays = getBookingStatusDedupDays(dayStamp);
      if (checkedDays.some((d) => bookingStatusUnreadableDays.has(d))) {
        return { ok: false, statusCode: 503, error: "Booking status history is unreadable" };
      }
      if (typeof sendTextFn !== "function") {
        return { ok: false, statusCode: 503, error: "Booking status text dispatch is not configured" };
      }
      if (isDraining || isClosed) {
        return { ok: false, statusCode: 503, error: "WhatsApp bridge is shutting down" };
      }
      if (pendingQueueJobs.length >= safeMaxQueueDepth) {
        return { ok: false, statusCode: 503, error: `Bridge send queue is busy (limit ${safeMaxQueueDepth})` };
      }
      const socketState = (() => {
        try {
          const value = getSocketState();
          return value && typeof value.then === "function" ? null : value;
        } catch (_) {
          return null;
        }
      })();
      if (socketState?.terminalError) {
        return { ok: false, statusCode: 503, error: sanitizeText(socketState.terminalError, 120) };
      }
      if (socketState && !socketState.connected && typeof waitForConnectionFn !== "function") {
        return { ok: false, statusCode: 503, error: "WhatsApp is not connected yet" };
      }

      const dedupKey = `booking-status:${compositeKey}`;
      if (hasSentDedup(dedupKey)) {
        const rec = existing || loadBookingStatusDay(dayStamp).get(compositeKey);
        return {
          ok: true,
          statusCode: 200,
          duplicate: true,
          job: rec ? publicBookingStatusJob(rec) : { ticketId, outcome, state: "SENT", sourceDateStamp: dayStamp },
        };
      }
      if (inFlightDedup.has(dedupKey)) {
        const rec = existing || loadBookingStatusDay(dayStamp).get(compositeKey);
        return {
          ok: true,
          statusCode: 202,
          duplicate: true,
          job: rec ? publicBookingStatusJob(rec) : { ticketId, outcome, state: "ACTIVE", sourceDateStamp: dayStamp },
        };
      }

      const queueEntry = {
        jobId: ++nextQueueJobSeq,
        dedupKey,
        state: "queued",
        kind: "BOOKING_STATUS",
      };
      const now = nowFn();
      const canReuseInPlace = existing && existing.dayStamp === dayStamp;
      const rec = canReuseInPlace ? existing : {
        jobId: queueEntry.jobId,
        ticketId,
        outcome,
        status: "QUEUED",
        trigger,
        dayStamp,
        sourceDateStamp: dayStamp,
        messageId: null,
        deliveryAck: 0,
        serverAckAt: 0,
        deliveredAt: 0,
        readAt: 0,
        enqueuedAt: now,
        startedAt: 0,
        settledAt: 0,
        dispatchStarted: false,
        retryable: false,
        stalled: false,
        attempt: existing ? Math.max(0, Number(existing.attempt || 0)) : 0,
        errorCode: "",
        error: "",
      };
      const previous = canReuseInPlace ? { ...existing } : null;
      rec.jobId = queueEntry.jobId;
      rec.status = "QUEUED";
      rec.trigger = trigger;
      rec.dayStamp = dayStamp;
      rec.sourceDateStamp = dayStamp;
      rec.enqueuedAt = now;
      rec.startedAt = 0;
      rec.settledAt = 0;
      rec.messageId = null;
      rec.deliveryAck = 0;
      rec.serverAckAt = 0;
      rec.deliveredAt = 0;
      rec.readAt = 0;
      rec.dispatchStarted = false;
      rec.retryable = false;
      rec.stalled = false;
      rec.error = "";
      rec.errorCode = "";
      rec.attempt = Math.max(1, Number(rec.attempt || 0) + 1);
      loadBookingStatusDay(dayStamp).set(compositeKey, rec);
      try {
        writeBookingStatusDay(dayStamp);
      } catch (err) {
        if (previous) loadBookingStatusDay(dayStamp).set(compositeKey, previous);
        else loadBookingStatusDay(dayStamp).delete(compositeKey);
        return { ok: false, statusCode: 503, error: err?.message || "Could not persist booking status state" };
      }

      const payload = {
        whatsappNumber: recipient.whatsappNumber,
        jid: `${recipient.whatsappNumber}@s.whatsapp.net`,
        contactPerson: recipient.contactPerson || "",
        text: buildBookingStatusMessage(logEntry, recipient),
        quotedMessageId: recipient.qrMessageId || null,
        dedupKey,
      };
      pendingQueueJobs.push(queueEntry);
      scheduleDashboardBroadcast();
      const execute = () => executeQueuedBridgeDispatch({
        queueEntry,
        dashRecord: rec,
        payload,
        dedupKey,
        kind: "BOOKING_STATUS",
        logRecipient: formatRecipientLogLabel(payload),
        dispatchFn: async (args, onDispatchStart) => sendTextFn({ ...args, onDispatchStart }),
        onSettled: (nextStatus, details) => {
          settleBookingStatusJob(rec, nextStatus, details);
        },
      });
      const jobPromise = sendQueue.then(execute, execute);
      sendQueue = jobPromise.catch(() => {});
      inFlightDedup.set(dedupKey, jobPromise);
      jobPromise.finally(() => {
        if (inFlightDedup.get(dedupKey) === jobPromise) inFlightDedup.delete(dedupKey);
      }).catch(() => {});
      return { ok: true, statusCode: 202, duplicate: false, job: publicBookingStatusJob(rec) };
    }

    function resolveManualBookingStatusInput(body) {
      const ticketId = normalizeBookingStatusTicketId(body?.ticketId);
      if (!ticketId) return { ok: false, statusCode: 400, error: "A valid ticketId is required" };
      const requestedOutcome = String(body?.status || "").trim().toUpperCase();
      if (requestedOutcome === "PENDING") return { ok: true, skipped: true, reason: "PENDING" };
      if (requestedOutcome && !["SUCCESS", "FAILED"].includes(requestedOutcome)) {
        return { ok: false, statusCode: 400, error: "status must be SUCCESS or FAILED" };
      }
      const explicitDate = body?.dateStamp !== undefined && body?.dateStamp !== null
        ? String(body.dateStamp).trim()
        : "";
      if (body?.dateStamp !== undefined && body?.dateStamp !== null && !explicitDate) {
        return { ok: false, statusCode: 400, error: "dateStamp must be a real YYYY-MM-DD date" };
      }
      if (explicitDate) {
        const match = explicitDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const valid = match && (() => {
          const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
          return d.getFullYear() === Number(match[1]) && d.getMonth() === Number(match[2]) - 1 && d.getDate() === Number(match[3]);
        })();
        if (!valid) return { ok: false, statusCode: 400, error: "dateStamp must be a real YYYY-MM-DD date" };
      }
      if (typeof getDashboardBookingsFn !== "function") {
        return { ok: false, statusCode: 503, error: "Booking log directory unavailable" };
      }
      ensureCurrentDayHistory();
      ensureBookingStatusHistory();
      const today = todayDateStamp();
      const yesterday = dateStampForOffsetDays(-1);
      if (explicitDate && explicitDate !== today && explicitDate !== yesterday) {
        return { ok: false, statusCode: 409, error: "dateStamp is outside the send window" };
      }
      const days = explicitDate ? [explicitDate] : [today, yesterday];
      const candidates = [];
      let sawPending = false;
      for (let dayIndex = 0; dayIndex < days.length; dayIndex += 1) {
        const day = days[dayIndex];
        let rows = [];
        try {
          const data = getDashboardBookingsFn(day);
          rows = Array.isArray(data?.rows) ? data.rows : [];
        } catch (_) {
          return { ok: false, statusCode: 503, error: "Could not read booking history" };
        }
        for (const row of rows) {
          if (normalizeBookingStatusTicketId(row?.ticketId) !== ticketId) continue;
          const outcome = String(row?.status || "").toUpperCase();
          if (requestedOutcome && outcome !== requestedOutcome) continue;
          if (outcome === "PENDING") {
            sawPending = true;
            continue;
          }
          if (!["SUCCESS", "FAILED"].includes(outcome)) continue;
          if (body?.bookingRefNo && String(row?.bookingRefNo || "") !== String(body.bookingRefNo).trim()) continue;
          candidates.push({ row, day, dayIndex, rank: outcome === "SUCCESS" ? 2 : 1 });
        }
      }
      if (!candidates.length) {
        return sawPending
          ? { ok: true, skipped: true, reason: "PENDING" }
          : { ok: false, statusCode: 409, error: "No settled booking found for this ticket" };
      }
      candidates.sort((a, b) => (b.rank - a.rank) || (a.dayIndex - b.dayIndex));
      const selected = candidates[0];
      const logEntry = {
        ...selected.row,
        ticketId: selected.row.ticketId || ticketId,
        status: selected.row.status,
      };
      if (requestedOutcome === "FAILED" && hasSuccessfulBookingOutcome(ticketId, selected.day)) {
        return {
          ok: false,
          statusCode: 409,
          code: "ESTATUSOUTCOME_CONFLICT",
          error: "A successful booking is already settled for this ticket",
        };
      }
      const existing = bookingStatusDedup(logEntry.ticketId, logEntry.status, selected.day);
      if (existing && (existing.status !== "FAILED" || existing.dispatchStarted || existing.stalled)) {
        return {
          ok: true,
          duplicate: true,
          statusCode: existing.status === "SENT" ? 200 : existing.dispatchStarted || existing.stalled ? 409 : 202,
          error: existing.dispatchStarted || existing.stalled ? "stalled — check WhatsApp" : "",
          job: publicBookingStatusJob(existing),
        };
      }
      const recipient = resolveBookingStatusRecipient(logEntry.ticketId, selected.day);
      if (!recipient) return { ok: false, statusCode: 409, error: "No QR-backed recipient for this booking" };
      return { ok: true, logEntry, recipient, dayStamp: selected.day };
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
        const loggedDayStamp = String(result?.fileName || "").match(/(\d{4}-\d{2}-\d{2})/)?.[1] || ensureCurrentDayHistory();
        const autoSuppressKey = bookingStatusKey(logEntry.ticketId, logEntry.status);
        if (
          autoStatusEnabled &&
          !result?.duplicate &&
          !(autoSuppressKey && suppressedAutoStatusKeys.has(autoSuppressKey)) &&
          ["SUCCESS", "FAILED"].includes(logEntry.status) &&
          !(logEntry.status === "FAILED" && hasSuccessfulBookingOutcome(logEntry.ticketId, loggedDayStamp))
        ) {
          try {
            const recipient = resolveBookingStatusRecipient(logEntry.ticketId, loggedDayStamp);
            if (recipient) {
              if (logEntry.status === "SUCCESS" && safeAutoStatusSuccessDelayMs > 0) {
                const timerKey = bookingStatusKey(logEntry.ticketId, "SUCCESS");
                if (timerKey && !pendingAutoStatusTimers.has(timerKey)) {
                  const entrySnap = { ...logEntry };
                  const recipientSnap = { ...recipient };
                  const timer = setTimeout(() => {
                    pendingAutoStatusTimers.delete(timerKey);
                    if (isDraining || isClosed || !autoStatusEnabled) return;
                    try {
                      enqueueBookingStatusDispatch(entrySnap, recipientSnap, { trigger: "auto", dayStamp: loggedDayStamp });
                    } catch (_) {
                      // Booking CSV settlement is authoritative; status delivery must never affect it.
                    }
                  }, safeAutoStatusSuccessDelayMs);
                  timer.unref?.();
                  pendingAutoStatusTimers.set(timerKey, timer);
                }
              } else {
                enqueueBookingStatusDispatch(logEntry, recipient, { trigger: "auto", dayStamp: loggedDayStamp });
              }
            }
          } catch (_) {
            // Booking CSV settlement is authoritative; status delivery must never affect it.
          }
        }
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

    if (req.method === "POST" && reqUrl.pathname === "/send-booking-card") {
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.includes("application/json")) {
        writeJson(res, 415, { ok: false, error: "Content-Type must be application/json" }, origin);
        return;
      }
      let parsedBody;
      try {
        parsedBody = await readJsonBody(req);
      } catch (err) {
        writeJson(res, err?.statusCode || 400, { ok: false, error: err?.message || "Invalid JSON" }, origin);
        return;
      }
      const whatsappNumber = normalizeWhatsappNumber(String(parsedBody?.whatsappNumber || ""));
      if (!whatsappNumber) {
        writeJson(res, 400, { ok: false, error: "Invalid recipient WhatsApp number" }, origin);
        return;
      }
      const outcome = String(parsedBody?.outcome || "SUCCESS").trim().toUpperCase();
      if (outcome !== "SUCCESS" && outcome !== "FAILED") {
        writeJson(res, 400, { ok: false, error: "outcome must be SUCCESS or FAILED" }, origin);
        return;
      }
      let pngBuffer;
      try {
        pngBuffer = decodePngDataUrl(parsedBody?.cardDataUrl || parsedBody?.pngDataUrl || "");
      } catch (err) {
        writeJson(res, 400, { ok: false, error: err?.message || "Invalid booking card PNG" }, origin);
        return;
      }
      const ticketId = normalizeBookingStatusTicketId(parsedBody?.ticketId || "");
      const bookingRefNo = sanitizeText(String(parsedBody?.bookingRefNo || "").replace(/^#+/, ""), 48);
      const service = sanitizeText(String(parsedBody?.service || "TTD Booking"), 80);
      const contactPerson = sanitizeText(String(parsedBody?.contactPerson || ""), 80);
      const dayStamp = ensureCurrentDayHistory();
      const phoneTag = crypto.createHash("sha256").update(whatsappNumber).digest("hex").slice(0, 8);
      const rawDedupKey = sanitizeText(String(parsedBody?.dedupKey || ""), 148);
      const dedupKey = (!ticketId && !bookingRefNo)
        ? sanitizeText(
            rawDedupKey ? `${rawDedupKey}:${phoneTag}` : `booking-card:${dayStamp}:${service}:${outcome}:${phoneTag}`,
            160,
          )
        : sanitizeText(
            rawDedupKey || `booking-card:${dayStamp}:${ticketId || bookingRefNo}:${outcome}`,
            160,
          );

      const existingCard = bookingCardStore.findByDedupKey(dedupKey, dayStamp);
      if (existingCard && ["QUEUED", "ACTIVE", "SENT"].includes(existingCard.status)) {
        writeJson(
          res,
          200,
          { ok: true, duplicate: true, card: bookingCardStore.publicCard(existingCard) },
          origin,
        );
        return;
      }
      if (existingCard && existingCard.dispatchStarted) {
        writeJson(
          res,
          409,
          { ok: false, error: "Previous send already started — check WhatsApp before resending" },
          origin,
        );
        return;
      }
      if (isDraining || isClosed) {
        writeJson(res, 503, { ok: false, error: "WhatsApp bridge is shutting down" }, origin);
        return;
      }
      if (pendingQueueJobs.length >= safeMaxQueueDepth) {
        writeJson(res, 503, { ok: false, error: `Bridge send queue is busy (limit ${safeMaxQueueDepth})` }, origin);
        return;
      }

      const recipient = ticketId ? resolveBookingStatusRecipient(ticketId, dayStamp) : null;
      const payCode = normalizePayCode(recipient?.payCode || "");
      const batchNumber = Number(recipient?.batchNumber || 0);
      const qrMessageId = recipient?.qrMessageId || null;
      const caption = buildBookingCardCaption({ outcome, batchNumber, payCode });

      // Cancel/suppress any pending 30s auto-confirmed text for this ticket so customer gets no duplicate.
      if (ticketId) {
        const timerKey = bookingStatusKey(ticketId, outcome);
        if (timerKey) {
          suppressedAutoStatusKeys.add(timerKey);
          const pendingTimer = pendingAutoStatusTimers.get(timerKey);
          if (pendingTimer) {
            clearTimeout(pendingTimer);
            pendingAutoStatusTimers.delete(timerKey);
          }
        }
      }

      const cardRec = existingCard || bookingCardStore.createRecord(dayStamp, {
        dedupKey,
        ticketId,
        outcome,
        service,
        recipientMasked: maskPhone(whatsappNumber),
        contactPerson: contactPerson || recipient?.contactPerson || "",
        payCode,
        batchNumber,
        sizeBytes: pngBuffer.length,
        status: "QUEUED",
        enqueuedAt: nowFn(),
      }, { pngBuffer });
      if (existingCard) {
        if (bookingCardStore.saveCardPng(dayStamp, cardRec.seq, pngBuffer)) {
          cardRec.hasPng = true;
        }
        cardRec.sizeBytes = pngBuffer.length;
        cardRec.recipientMasked = maskPhone(whatsappNumber);
        cardRec.contactPerson = contactPerson || recipient?.contactPerson || cardRec.contactPerson;
      }
      const resultPromise = enqueueCardImageDispatch({
        cardRec,
        store: bookingCardStore,
        dayStamp,
        whatsappNumber,
        pngBuffer,
        caption,
        quotedMessageId: qrMessageId,
        jobId: 1000000 + cardRec.seq,
      });

      try {
        const out = await resultPromise;
        writeJson(res, 200, { ok: true, duplicate: false, ...out }, origin);
      } catch (err) {
        writeJson(res, 502, { ok: false, error: err?.message || "Failed to send booking card" }, origin);
      }
      return;
    }

    if (
      req.method === "POST" &&
      (reqUrl.pathname === "/free-sevas/stage" || reqUrl.pathname === "/free-sevas/send")
    ) {
      const sendImmediately = reqUrl.pathname === "/free-sevas/send";
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.includes("application/json")) {
        writeJson(res, 415, { ok: false, error: "Content-Type must be application/json" }, origin);
        return;
      }
      let parsedBody;
      try {
        parsedBody = await readJsonBody(req);
      } catch (err) {
        writeJson(res, err?.statusCode || 400, { ok: false, error: err?.message || "Invalid JSON" }, origin);
        return;
      }
      const whatsappNumber = normalizeWhatsappNumber(String(parsedBody?.whatsappNumber || ""));
      if (!whatsappNumber) {
        writeJson(res, 400, { ok: false, error: "Invalid recipient WhatsApp number" }, origin);
        return;
      }
      const outcome = String(parsedBody?.outcome || "SUCCESS").trim().toUpperCase();
      if (outcome !== "SUCCESS" && outcome !== "FAILED") {
        writeJson(res, 400, { ok: false, error: "outcome must be SUCCESS or FAILED" }, origin);
        return;
      }
      let pngBuffer;
      try {
        pngBuffer = decodePngDataUrl(parsedBody?.cardDataUrl || parsedBody?.pngDataUrl || "");
      } catch (err) {
        writeJson(res, 400, { ok: false, error: err?.message || "Invalid free card PNG" }, origin);
        return;
      }
      const ticketId = normalizeBookingStatusTicketId(parsedBody?.ticketId || "");
      const bookingRefNo = sanitizeText(String(parsedBody?.bookingRefNo || "").replace(/^#+/, ""), 48);
      const service = sanitizeText(String(parsedBody?.service || "Free Seva"), 80);
      const slotDate = sanitizeText(String(parsedBody?.slotDate || ""), 40);
      const slotTime = sanitizeText(String(parsedBody?.slotTime || ""), 40);
      const contactPerson = sanitizeText(String(parsedBody?.contactPerson || ""), 80);
      const dayStamp = ensureCurrentDayHistory();
      const phoneTag = crypto.createHash("sha256").update(whatsappNumber).digest("hex").slice(0, 8);
      const rawDedupKey = sanitizeText(String(parsedBody?.dedupKey || ""), 148);
      const dedupKey = (!ticketId && !bookingRefNo)
        ? sanitizeText(
            rawDedupKey
              ? `${rawDedupKey}:${phoneTag}`
              : `free-card:${dayStamp}:${service}:${slotDate}:${outcome}:${phoneTag}`,
            160,
          )
        : sanitizeText(
            rawDedupKey || `free-card:${dayStamp}:${ticketId || bookingRefNo}:${outcome}`,
            160,
          );

      let cardRec = freeCardStore.findByDedupKey(dedupKey, dayStamp);
      if (cardRec) {
        if (["QUEUED", "ACTIVE", "SENT"].includes(cardRec.status)) {
          writeJson(
            res,
            200,
            { ok: true, duplicate: true, card: freeCardStore.publicCard(cardRec) },
            origin,
          );
          return;
        }
        if (sendImmediately && cardRec.dispatchStarted) {
          writeJson(
            res,
            409,
            { ok: false, error: "Previous send already started — check WhatsApp before resending" },
            origin,
          );
          return;
        }
        if (!freeCardStore.saveCardPng(dayStamp, cardRec.seq, pngBuffer)) {
          writeJson(res, 500, { ok: false, error: "Failed to persist free card PNG" }, origin);
          return;
        }
        cardRec.hasPng = true;
        cardRec.sizeBytes = pngBuffer.length;
        cardRec.service = service || cardRec.service;
        cardRec.slotDate = slotDate || cardRec.slotDate;
        cardRec.slotTime = slotTime || cardRec.slotTime;
        cardRec.recipientMasked = maskPhone(whatsappNumber);
        cardRec.contactPerson = contactPerson || cardRec.contactPerson;
        cardRec.error = "";
        freeCardStore.setRecipientPhone(dayStamp, cardRec.seq, whatsappNumber);
        freeCardStore.persistDay(dayStamp);
      } else {
        cardRec = freeCardStore.createRecord(
          dayStamp,
          {
            dedupKey,
            ticketId,
            outcome,
            service,
            slotDate,
            slotTime,
            recipientMasked: maskPhone(whatsappNumber),
            contactPerson,
            status: "READY",
          },
          { pngBuffer, recipientPhone: whatsappNumber },
        );
        if (!cardRec) {
          writeJson(res, 500, { ok: false, error: "Failed to save free booking card" }, origin);
          return;
        }
      }

      if (!sendImmediately) {
        scheduleDashboardBroadcast();
        writeJson(
          res,
          200,
          { ok: true, staged: true, duplicate: false, card: freeCardStore.publicCard(cardRec) },
          origin,
        );
        return;
      }

      if (isDraining || isClosed) {
        writeJson(res, 503, { ok: false, error: "WhatsApp bridge is shutting down" }, origin);
        return;
      }
      if (pendingQueueJobs.length >= safeMaxQueueDepth) {
        writeJson(res, 503, { ok: false, error: `Bridge send queue is busy (limit ${safeMaxQueueDepth})` }, origin);
        return;
      }

      const resultPromise = enqueueFreeCardDispatch(cardRec, { dayStamp, whatsappNumber, pngBuffer });
      try {
        const out = await resultPromise;
        writeJson(res, 200, { ok: true, duplicate: false, ...out }, origin);
      } catch (err) {
        writeJson(res, 502, { ok: false, error: err?.message || "Failed to send free booking card" }, origin);
      }
      return;
    }

    writeJson(res, 404, { ok: false, error: "Not found" }, origin);
  });

  function enqueueCardImageDispatch({
    cardRec,
    store,
    dayStamp,
    whatsappNumber,
    pngBuffer,
    caption,
    quotedMessageId = null,
    jobId,
  }) {
    cardRec.status = "QUEUED";
    cardRec.error = "";
    cardRec.enqueuedAt = nowFn();
    store.persistDay(dayStamp);
    scheduleDashboardBroadcast();

    const applySentResult = (out) => {
      cardRec.status = "SENT";
      cardRec.error = "";
      cardRec.settledAt = nowFn();
      if (out?.messageId) {
        store.setMessageId(cardRec, out.messageId);
        const early = earlyDeliveryAckByMessageId.get(out.messageId);
        if (early) {
          applyDeliveryAckFields(cardRec, early.ack, early);
          earlyDeliveryAckByMessageId.delete(out.messageId);
        } else {
          applyDeliveryAckFields(cardRec, out?.statusCode >= 2 ? out.statusCode : 2, { fallbackNow: nowFn() });
        }
      }
      store.persistDay(dayStamp);
      scheduleDashboardBroadcast();
    };

    const queueEntry = {
      jobId,
      state: "queued",
      run: async () => {
        let sendExecutionTimedOut = false;
        try {
          await waitWhileQueuePaused();
          queueEntry.state = "active";
          cardRec.status = "ACTIVE";
          store.persistDay(dayStamp);
          scheduleDashboardBroadcast();

          const jitterWait = safeMaxSendJitterMs > 0
            ? Math.floor(Math.max(0, Math.min(0.999999999, Number(randomFn()) || 0)) * (safeMaxSendJitterMs + 1))
            : 0;
          const targetGapMs = safeMinIntervalMs + jitterWait;
          if (targetGapMs > 0 && lastSendSettledAt > 0) {
            const remaining = targetGapMs - (Date.now() - lastSendSettledAt);
            if (remaining > 0) await delayMs(remaining);
          }

          while (isQueuePaused) {
            queueEntry.state = "queued";
            cardRec.status = "QUEUED";
            scheduleDashboardBroadcast();
            await waitWhileQueuePaused();
            queueEntry.state = "active";
            cardRec.status = "ACTIVE";
            scheduleDashboardBroadcast();
          }

          const sendAttemptPromise = Promise.resolve().then(() =>
            sendImageFn({
              whatsappNumber,
              jid: `${whatsappNumber}@s.whatsapp.net`,
              pngBuffer,
              caption,
              quotedMessageId,
              onDispatchStart: () => {
                if (sendExecutionTimedOut) {
                  const err = new Error("WhatsApp send stalled — check WhatsApp before retrying");
                  err.code = "ESENDSTALLED";
                  throw err;
                }
                cardRec.dispatchStarted = true;
                store.persistDay(dayStamp);
              },
            }),
          );
          sendAttemptPromise
            .then((lateOut) => {
              if (!sendExecutionTimedOut) return;
              applySentResult(lateOut);
            })
            .catch(() => {});

          const out = safeSendExecutionTimeoutMs > 0
            ? await withTimeout(
                sendAttemptPromise,
                safeSendExecutionTimeoutMs,
                "WhatsApp send stalled — check WhatsApp before retrying",
                "ESENDSTALLED",
              )
            : await sendAttemptPromise;
          applySentResult(out);
          return { ok: true, messageId: out?.messageId || null, card: store.publicCard(cardRec) };
        } catch (err) {
          if (err?.code === "ESENDSTALLED") sendExecutionTimedOut = true;
          cardRec.status = "FAILED";
          cardRec.settledAt = nowFn();
          cardRec.error = sanitizePublicStatusError(err?.message || "Send failed");
          store.persistDay(dayStamp);
          scheduleDashboardBroadcast();
          throw err;
        } finally {
          lastSendSettledAt = Date.now();
        }
      },
    };
    pendingQueueJobs.push(queueEntry);
    const resultPromise = sendQueue.then(() => queueEntry.run()).finally(() => {
      const idx = pendingQueueJobs.indexOf(queueEntry);
      if (idx >= 0) pendingQueueJobs.splice(idx, 1);
    });
    sendQueue = resultPromise.catch(() => {});
    return resultPromise;
  }

  function enqueueFreeCardDispatch(cardRec, { dayStamp, whatsappNumber, pngBuffer }) {
    const caption = buildFreeCardCaption({
      outcome: cardRec.outcome,
      service: cardRec.service,
      slotDate: cardRec.slotDate,
      slotTime: cardRec.slotTime,
    });
    return enqueueCardImageDispatch({
      cardRec,
      store: freeCardStore,
      dayStamp,
      whatsappNumber,
      pngBuffer,
      caption,
      quotedMessageId: null,
      jobId: 2000000 + cardRec.seq,
    });
  }

  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;

  return {
    server,
    notifyDashboardChange: () => scheduleDashboardBroadcast(),
    recordMessageDeliveryStatus,
    recordCustomerReplySignal,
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
      rejectQueuePauseWaiters("WhatsApp bridge is shutting down while queue was paused");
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
        for (const timer of pendingAutoStatusTimers.values()) {
          clearTimeout(timer);
        }
        pendingAutoStatusTimers.clear();
        rejectQueuePauseWaiters("WhatsApp bridge is closing");
        resolveDrainWaitersIfIdle();
        if (dashboardBroadcastTimer) {
          clearTimeout(dashboardBroadcastTimer);
          dashboardBroadcastTimer = null;
        }
        if (sseKeepaliveTimer) {
          clearInterval(sseKeepaliveTimer);
          sseKeepaliveTimer = null;
        }
        for (const client of sseClients) {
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
      entries.delete(k);
      entries.set(k, item);
      return item.value;
    },
    set(key, value, ttlOverrideMs) {
      if (key === undefined || key === null) return;
      const k = String(key);
      const now = Date.now();
      pruneExpired(now);
      const parsedTtl = Number(ttlOverrideMs);
      const effectiveTtl = Number.isFinite(parsedTtl) && parsedTtl > 0
        ? Math.max(1, Math.min(ttl, Math.floor(parsedTtl)))
        : ttl;
      if (entries.has(k)) entries.delete(k);
      entries.set(k, { value, expiresAt: now + effectiveTtl });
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
      let key = null;
      let message = null;
      if (typeof msgOrId === "string") {
        id = msgOrId.trim();
        message = maybeMessage || null;
      } else if (msgOrId && typeof msgOrId === "object") {
        id = String(msgOrId.key?.id || "").trim();
        key = msgOrId.key && typeof msgOrId.key === "object" ? { ...msgOrId.key } : null;
        message = msgOrId.message || maybeMessage || null;
      }
      if (!id || !message) return false;
      cache.set(id, { key, message });
      return true;
    },
    async getMessage(key) {
      const id = String(key?.id || "").trim();
      if (!id) return undefined;
      const entry = cache.get(id);
      return entry?.message;
    },
    getFullMessage(idOrKey) {
      const id = typeof idOrKey === "string"
        ? idOrKey.trim()
        : String(idOrKey?.id || "").trim();
      if (!id) return null;
      const entry = cache.get(id);
      if (!entry?.key || !entry?.message) return null;
      return { key: entry.key, message: entry.message };
    },
    clear() {
      cache.flushAll();
    },
  };
}

function createSocketSessionPrewarmer({
  cacheStore = null,
  ttlMs = 5 * 60 * 1000,
  maxEntries = 300,
  mediaRefreshIntervalMs = 15 * 60 * 1000,
  isCurrentSocket = () => true,
  getMediaWarmAt = () => 0,
  onMediaWarm = () => {},
  nowFn = () => Date.now(),
} = {}) {
  const cache = cacheStore || createMemoryCacheStore({ ttlMs, maxEntries });

  return {
    cache,
    prewarm(sock, targetJid) {
      if (!sock || !isCurrentSocket(sock) || !targetJid) return Promise.resolve(false);
      if (cache.get(targetJid)) return Promise.resolve(false);
      cache.set(targetJid, true);
      return Promise.resolve().then(async () => {
        try {
          if (!isCurrentSocket(sock)) {
            cache.del(targetJid);
            return false;
          }
          const warmedAt = Number(getMediaWarmAt()) || 0;
          if (
            typeof sock.refreshMediaConn === "function" &&
            (!warmedAt || nowFn() - warmedAt > mediaRefreshIntervalMs)
          ) {
            await sock.refreshMediaConn(false);
            if (!isCurrentSocket(sock)) {
              cache.del(targetJid);
              return false;
            }
            onMediaWarm(nowFn());
          }
          if (!isCurrentSocket(sock)) {
            cache.del(targetJid);
            return false;
          }
          const ownId = String(sock.user?.id || "").trim();
          const targets = ownId ? [ownId.replace(/:\d+(?=@)/, ""), targetJid] : [targetJid];
          if (typeof sock.getUSyncDevices === "function") {
            await sock.getUSyncDevices(targets, true, false);
            if (!isCurrentSocket(sock)) {
              cache.del(targetJid);
              return false;
            }
          }
          if (typeof sock.assertSessions === "function") {
            await sock.assertSessions([targetJid], false);
            if (!isCurrentSocket(sock)) {
              cache.del(targetJid);
              return false;
            }
          }
          return true;
        } catch (_) {
          cache.del(targetJid);
          return false;
        }
      });
    },
  };
}

function extractReceiptDeliveryUpdates(node) {
  if (!node || typeof node !== "object") return [];
  const attrs = node.attrs && typeof node.attrs === "object" ? node.attrs : {};
  if (attrs.error) return [];
  const rawType = attrs.type === undefined || attrs.type === null
    ? ""
    : String(attrs.type).trim().toLowerCase();

  let statusCode = 0;
  if (!rawType) {
    statusCode = 3; // DELIVERY_ACK
  } else if (rawType === "read" || rawType === "played") {
    statusCode = 4; // READ / PLAYED
  } else if (rawType === "sender") {
    statusCode = 2; // SERVER_ACK
  } else {
    return [];
  }

  const ids = new Set();
  const primaryId = sanitizeText(String(attrs.id || ""), 80);
  if (primaryId) ids.add(primaryId);

  const collectChildIds = (children) => {
    if (!Array.isArray(children)) return;
    for (const child of children) {
      if (!child || typeof child !== "object") continue;
      if (child.tag === "item") {
        const itemId = sanitizeText(String(child.attrs?.id || ""), 80);
        if (itemId) ids.add(itemId);
      } else if (Array.isArray(child.content)) {
        collectChildIds(child.content);
      }
    }
  };
  collectChildIds(node.content);

  return [...ids].map((messageId) => ({ messageId, statusCode }));
}

module.exports = {
  PNG_MAGIC,
  MAX_PNG_BYTES,
  DEFAULT_JID_CACHE_TTL_MS,
  DEFAULT_MAX_QUEUE_DEPTH,
  DEFAULT_WA_TIMER_BUFFER_SECONDS,
  DEFAULT_QR_BATCH_RESET_MS,
  MAX_SSE_CLIENTS,
  writeJsonFileAtomic0600,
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
  normalizePayCode,
  generateCustomerPayCode,
  buildCaption,
  normalizeBookingStatusTicketId,
  bookingStatusKey,
  buildBookingStatusMessage,
  parseAndValidateSendRequest,
  parseAndValidateBookingLogRequest,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
  createSocketSessionPrewarmer,
  stampQrBatchBanner,
  extractReceiptDeliveryUpdates,
};
