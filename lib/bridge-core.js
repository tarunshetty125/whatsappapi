const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = 7 * 1024 * 1024;
const DEFAULT_DEDUP_TTL_MS = 15 * 60 * 1000;
const MAX_DEDUP_ENTRIES = 500;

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

function buildCaption({ contactPerson, amountText, timerText, paymentDetails } = {}) {
  const safeName = sanitizeText(contactPerson, 80);
  const safeAmount = sanitizeText(amountText, 40);
  const safeTimer = sanitizeText(timerText, 64);
  const details = sanitizePaymentDetails(paymentDetails);

  const lines = [];
  if (safeName) {
    lines.push(`*${safeName.toUpperCase()}'S TTD PAYMENT*`);
  } else {
    lines.push("*TTD PAYMENT*");
  }
  if (details.serviceLabel) {
    lines.push(`Service: ${details.serviceLabel}`);
  }
  if (details.dateLabel && details.slotLabel) {
    lines.push(`Date & Slot: ${details.dateLabel} • ${details.slotLabel}`);
  } else if (details.dateLabel) {
    lines.push(`Date: ${details.dateLabel}`);
  } else if (details.slotLabel) {
    lines.push(`Slot: ${details.slotLabel}`);
  }
  if (details.ticketId) {
    lines.push(`Ticket ID: #${details.ticketId}`);
  }
  if (details.pilgrimCount > 0 && details.pilgrimNames) {
    lines.push(`Pilgrims (${details.pilgrimCount}): ${details.pilgrimNames}`);
  } else if (details.pilgrimCount > 0) {
    lines.push(`Pilgrims: ${details.pilgrimCount}`);
  } else if (details.pilgrimNames) {
    lines.push(`Pilgrims: ${details.pilgrimNames}`);
  }
  if (details.addonsText) {
    lines.push(`Add-ons: ${details.addonsText}`);
  }
  if (safeAmount) {
    lines.push(`Amount: ${safeAmount}`);
  }
  if (safeTimer) {
    lines.push(`Time Left: ${safeTimer}`);
  }
  lines.push("");
  lines.push("Payee: Tirumala Tirupati Devasthanams (Official UPI)");
  lines.push("Scan the TTD QR card above using GPay / PhonePe / Paytm before timer expires.");
  return lines.join("\n");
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
  return {
    whatsappNumber,
    jid: `${whatsappNumber}@s.whatsapp.net`,
    pngBuffer,
    contactPerson,
    amountText,
    timerText,
    paymentDetails,
    dedupKey,
    caption: buildCaption({ contactPerson, amountText, timerText, paymentDetails }),
  };
}

function isLoopbackHost(host) {
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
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
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && (origin.startsWith("chrome-extension://") || origin.startsWith("http://127.0.0.1"))) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  headers["Access-Control-Allow-Headers"] = "Content-Type, X-TTD-Bridge-Token";
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(data));
}

function createBridgeServer({
  host = "127.0.0.1",
  port = 3847,
  expectedToken,
  getSocketState = () => ({ connected: false, selfPhoneMasked: "" }),
  sendImageFn,
  logger = console,
  dedupTtlMs = DEFAULT_DEDUP_TTL_MS,
} = {}) {
  if (!isLoopbackHost(host)) {
    throw new Error(`Refusing to bind WhatsApp bridge to non-loopback host: ${host}`);
  }
  if (typeof expectedToken !== "string" || expectedToken.trim().length < 16) {
    throw new Error("Bridge requires a strong expectedToken");
  }
  if (typeof sendImageFn !== "function") {
    throw new Error("sendImageFn is required");
  }

  let sendQueue = Promise.resolve();
  const sentDedup = new Map();
  const inFlightDedup = new Map();

  function pruneDedup() {
    const now = Date.now();
    for (const [k, exp] of sentDedup.entries()) {
      if (exp <= now) sentDedup.delete(k);
    }
    while (sentDedup.size > MAX_DEDUP_ENTRIES) {
      const oldest = sentDedup.keys().next().value;
      if (!oldest) break;
      sentDedup.delete(oldest);
    }
  }

  const server = http.createServer(async (req, res) => {
    const origin = String(req.headers.origin || "");
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");

    if (req.method === "OPTIONS") {
      writeJson(res, 204, {}, origin);
      return;
    }

    const providedToken = req.headers["x-ttd-bridge-token"];
    if (!verifyBridgeToken(typeof providedToken === "string" ? providedToken : "", expectedToken)) {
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
      if (payload.dedupKey) {
        if (sentDedup.has(payload.dedupKey)) {
          writeJson(
            res,
            200,
            { ok: true, duplicate: true, message: "QR already sent for this payment session" },
            origin,
          );
          return;
        }
        if (inFlightDedup.has(payload.dedupKey)) {
          try {
            const firstResult = await inFlightDedup.get(payload.dedupKey);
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
            writeJson(res, 502, { ok: false, error: err?.message || "Send failed" }, origin);
          }
          return;
        }
      }

      const st = await Promise.resolve(getSocketState());
      if (!st?.connected) {
        writeJson(res, 503, { ok: false, error: "WhatsApp is not connected yet — scan Linked Devices QR in bridge terminal" }, origin);
        return;
      }

      const runSend = async () => {
        const result = await sendImageFn({
          whatsappNumber: payload.whatsappNumber,
          jid: payload.jid,
          pngBuffer: payload.pngBuffer,
          caption: payload.caption,
          contactPerson: payload.contactPerson,
        });
        if (payload.dedupKey) {
          sentDedup.set(payload.dedupKey, Date.now() + dedupTtlMs);
        }
        logger?.log?.(
          `[WA-Bridge] Sent QR image (${payload.pngBuffer.length} bytes) to ${maskPhone(payload.whatsappNumber)}`,
        );
        return result;
      };

      const queuedPromise = sendQueue.then(runSend, runSend);
      sendQueue = queuedPromise.catch(() => {});

      if (payload.dedupKey) {
        inFlightDedup.set(payload.dedupKey, queuedPromise);
      }

      try {
        const out = await queuedPromise;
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
        logger?.warn?.(
          `[WA-Bridge] Failed to send QR to ${maskPhone(payload.whatsappNumber)}: ${err?.message || "unknown error"}`,
        );
        writeJson(res, 502, { ok: false, error: err?.message || "WhatsApp send failed" }, origin);
      } finally {
        if (payload.dedupKey) {
          inFlightDedup.delete(payload.dedupKey);
        }
      }
      return;
    }

    writeJson(res, 404, { ok: false, error: "Not found" }, origin);
  });

  return {
    server,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.removeListener("error", reject);
          resolve(server.address());
        });
      }),
    close: () =>
      new Promise((resolve) => {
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
  normalizeWhatsappNumber,
  formatWhatsappDisplay,
  maskPhone,
  sanitizeText,
  loadOrCreateToken,
  verifyBridgeToken,
  decodePngDataUrl,
  sanitizePaymentDetails,
  buildCaption,
  parseAndValidateSendRequest,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
};
