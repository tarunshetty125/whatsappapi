const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAX_FREE_CARDS_PER_DAY = 200;
const FREE_RECIPIENT_TTL_MS = 24 * 60 * 60 * 1000;
const FREE_RECIPIENT_LIMIT = 200;
const DATE_STAMP_RE = /^\d{4}-\d{2}-\d{2}$/;

function writeBufferFileAtomic0600(filePath, buffer, { ensureDirMode = 0o700, logger = console } = {}) {
  const dir = path.dirname(filePath);
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: ensureDirMode });
    fs.writeFileSync(tmpPath, buffer, { mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {}
    logger?.warn?.(`[WA-Bridge] Could not persist free card PNG: ${err?.message || "write error"}`);
    return false;
  }
}

function createFreeCardStore({
  historyDir = "",
  writeJsonAtomicFn,
  nowFn = () => Date.now(),
  logger = console,
} = {}) {
  const days = new Map();
  const byMessageId = new Map();
  // Raw WhatsApp numbers stay strictly in memory (never written to disk).
  const recipients = new Map();

  function recipientMapKey(dayStamp, seq) {
    return `${dayStamp}:${seq}`;
  }

  function pruneRecipients() {
    const now = nowFn();
    for (const [k, entry] of recipients) {
      if (!entry || entry.expiresAt <= now) recipients.delete(k);
    }
    while (recipients.size > FREE_RECIPIENT_LIMIT) {
      recipients.delete(recipients.keys().next().value);
    }
  }

  function setRecipientPhone(dayStamp, seq, phone) {
    const cleanPhone = String(phone || "").replace(/\D/g, "");
    if (!DATE_STAMP_RE.test(String(dayStamp || "")) || !Number.isInteger(seq) || seq < 1 || !cleanPhone) return;
    pruneRecipients();
    const key = recipientMapKey(dayStamp, seq);
    recipients.delete(key);
    recipients.set(key, {
      phone: cleanPhone,
      expiresAt: nowFn() + FREE_RECIPIENT_TTL_MS,
    });
  }

  function getRecipientPhone(dayStamp, seq) {
    pruneRecipients();
    const entry = recipients.get(recipientMapKey(dayStamp, seq));
    return entry?.phone || "";
  }

  function filePathForDay(dayStamp) {
    if (!historyDir || !DATE_STAMP_RE.test(String(dayStamp || ""))) return "";
    return path.join(historyDir, `free-cards-${dayStamp}.json`);
  }

  function pngPathForCard(dayStamp, seq) {
    if (!historyDir || !DATE_STAMP_RE.test(String(dayStamp || ""))) return "";
    const safeSeq = Math.floor(Number(seq) || 0);
    if (safeSeq < 1) return "";
    return path.join(historyDir, `free-cards-${dayStamp}`, `card-${safeSeq}.png`);
  }

  function normalizeCard(raw, dayStamp) {
    if (!raw || typeof raw !== "object") return null;
    const outcome = String(raw.outcome || "").trim().toUpperCase();
    if (outcome !== "SUCCESS" && outcome !== "FAILED") return null;
    const seq = Math.max(1, Math.floor(Number(raw.seq) || 1));
    let status = String(raw.status || "READY").trim().toUpperCase();
    if (!["READY", "QUEUED", "ACTIVE", "SENT", "FAILED"].includes(status)) status = "READY";
    return {
      isFreeCard: true,
      seq,
      dayStamp,
      dedupKey: String(raw.dedupKey || "").slice(0, 160),
      ticketId: String(raw.ticketId || "").slice(0, 48),
      outcome,
      service: String(raw.service || "Free Seva").slice(0, 80),
      slotDate: String(raw.slotDate || "").slice(0, 40),
      slotTime: String(raw.slotTime || "").slice(0, 40),
      recipientMasked: String(raw.recipientMasked || "").slice(0, 24),
      contactPerson: String(raw.contactPerson || "").slice(0, 80),
      sizeBytes: Math.max(0, Math.floor(Number(raw.sizeBytes) || 0)),
      hasPng: Boolean(raw.hasPng),
      status,
      dispatchStarted: Boolean(raw.dispatchStarted),
      messageId: raw.messageId ? String(raw.messageId).slice(0, 80) : null,
      deliveryAck: Math.max(0, Math.floor(Number(raw.deliveryAck) || 0)),
      serverAckAt: Number(raw.serverAckAt) || 0,
      deliveredAt: Number(raw.deliveredAt) || 0,
      readAt: Number(raw.readAt) || 0,
      createdAt: Number(raw.createdAt) || 0,
      enqueuedAt: Number(raw.enqueuedAt) || 0,
      settledAt: Number(raw.settledAt) || 0,
      error: raw.error ? String(raw.error).slice(0, 160) : "",
    };
  }

  function loadDay(dayStamp, { recoverInterrupted = false } = {}) {
    if (!DATE_STAMP_RE.test(String(dayStamp || ""))) return [];
    if (days.has(dayStamp)) return days.get(dayStamp);
    const list = [];
    const fp = filePathForDay(dayStamp);
    let dirty = false;
    if (fp && fs.existsSync(fp)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
        const rawCards = Array.isArray(parsed?.cards) ? parsed.cards : [];
        for (const raw of rawCards) {
          const card = normalizeCard(raw, dayStamp);
          if (!card) continue;
          if (recoverInterrupted && (card.status === "QUEUED" || card.status === "ACTIVE")) {
            card.status = "FAILED";
            card.error = card.error || (card.dispatchStarted
              ? "Interrupted mid-send — check WhatsApp before resending"
              : "Interrupted before send — re-save to send");
            dirty = true;
          }
          list.push(card);
          if (card.messageId) byMessageId.set(card.messageId, card);
        }
      } catch (err) {
        logger?.warn?.(`[WA-Bridge] Could not load free cards for ${dayStamp}: ${err?.message || "parse error"}`);
      }
    }
    days.set(dayStamp, list);
    if (dirty) persistDay(dayStamp);
    return list;
  }

  function persistDay(dayStamp) {
    const fp = filePathForDay(dayStamp);
    if (!fp || typeof writeJsonAtomicFn !== "function") return false;
    const list = days.get(dayStamp) || [];
    const serializable = list.slice(0, MAX_FREE_CARDS_PER_DAY).map(({ isFreeCard: _ignored, ...rest }) => rest);
    return writeJsonAtomicFn(
      fp,
      { dateStamp: dayStamp, cards: serializable },
      { ensureDirMode: 0o700, logger, warnLabel: `free cards (${dayStamp})` },
    );
  }

  function listDates() {
    if (!historyDir || !fs.existsSync(historyDir)) return [];
    try {
      return fs
        .readdirSync(historyDir)
        .map((n) => n.match(/^free-cards-(\d{4}-\d{2}-\d{2})\.json$/)?.[1] || "")
        .filter(Boolean)
        .sort((a, b) => b.localeCompare(a));
    } catch (_) {
      return [];
    }
  }

  function findByDedupKey(dedupKey, dayStamp) {
    if (!dedupKey) return null;
    const list = loadDay(dayStamp);
    return list.find((c) => c.dedupKey === dedupKey) || null;
  }

  function findBySeq(dayStamp, seq) {
    const safeSeq = Math.floor(Number(seq) || 0);
    if (safeSeq < 1) return null;
    const list = loadDay(dayStamp, { recoverInterrupted: true });
    return list.find((c) => c.seq === safeSeq) || null;
  }

  function saveCardPng(dayStamp, seq, pngBuffer) {
    const fp = pngPathForCard(dayStamp, seq);
    if (!fp || !Buffer.isBuffer(pngBuffer) || pngBuffer.length === 0) return false;
    return writeBufferFileAtomic0600(fp, pngBuffer, { ensureDirMode: 0o700, logger });
  }

  function readCardPng(dayStamp, seq) {
    const fp = pngPathForCard(dayStamp, seq);
    if (!fp || !fs.existsSync(fp)) return null;
    try {
      return fs.readFileSync(fp);
    } catch (err) {
      logger?.warn?.(`[WA-Bridge] Could not read free card PNG: ${err?.message || "read error"}`);
      return null;
    }
  }

  function createRecord(dayStamp, fields, { pngBuffer = null, recipientPhone = "" } = {}) {
    const list = loadDay(dayStamp, { recoverInterrupted: true });
    const nextSeq = list.reduce((max, c) => Math.max(max, c.seq), 0) + 1;
    const hasPng = pngBuffer ? saveCardPng(dayStamp, nextSeq, pngBuffer) : Boolean(fields.hasPng);
    if (pngBuffer && !hasPng) {
      return null;
    }
    const now = nowFn();
    const rec = normalizeCard(
      {
        ...fields,
        seq: nextSeq,
        dayStamp,
        hasPng,
        sizeBytes: pngBuffer ? pngBuffer.length : (fields.sizeBytes || 0),
        createdAt: fields.createdAt || now,
      },
      dayStamp,
    );
    list.unshift(rec);
    if (list.length > MAX_FREE_CARDS_PER_DAY) list.length = MAX_FREE_CARDS_PER_DAY;
    if (recipientPhone) setRecipientPhone(dayStamp, rec.seq, recipientPhone);
    persistDay(dayStamp);
    return rec;
  }

  function setMessageId(rec, messageId) {
    if (!rec || !messageId) return;
    rec.messageId = String(messageId).slice(0, 80);
    byMessageId.set(rec.messageId, rec);
  }

  function getByMessageId(messageId) {
    if (!messageId) return null;
    return byMessageId.get(String(messageId)) || null;
  }

  function publicCard(rec) {
    if (!rec) return null;
    const recipientAvailable = Boolean(getRecipientPhone(rec.dayStamp, rec.seq));
    const pngExists = Boolean(rec.hasPng && pngPathForCard(rec.dayStamp, rec.seq) && fs.existsSync(pngPathForCard(rec.dayStamp, rec.seq)));
    const retryableState = rec.status === "READY" || (rec.status === "FAILED" && !rec.dispatchStarted);
    return {
      seq: rec.seq,
      dayStamp: rec.dayStamp,
      ticketId: rec.ticketId,
      outcome: rec.outcome,
      service: rec.service,
      slotDate: rec.slotDate,
      slotTime: rec.slotTime,
      recipientMasked: rec.recipientMasked,
      contactPerson: rec.contactPerson,
      sizeBytes: rec.sizeBytes,
      status: rec.status,
      dispatchStarted: Boolean(rec.dispatchStarted),
      recipientAvailable,
      hasPng: pngExists,
      canSend: Boolean(retryableState && recipientAvailable && pngExists),
      deliveryAck: rec.deliveryAck,
      serverAckAt: rec.serverAckAt,
      deliveredAt: rec.deliveredAt,
      readAt: rec.readAt,
      createdAt: rec.createdAt,
      enqueuedAt: rec.enqueuedAt,
      settledAt: rec.settledAt,
      error: rec.error,
    };
  }

  function listPublicCards(dayStamp) {
    return loadDay(dayStamp).map(publicCard);
  }

  return {
    loadDay,
    persistDay,
    listDates,
    findByDedupKey,
    findBySeq,
    saveCardPng,
    readCardPng,
    setRecipientPhone,
    getRecipientPhone,
    createRecord,
    setMessageId,
    getByMessageId,
    publicCard,
    listPublicCards,
  };
}

function buildFreeCardCaption({ outcome } = {}) {
  return String(outcome || "").toUpperCase() === "SUCCESS" ? "Confirmed" : "Booking failed";
}

module.exports = {
  createFreeCardStore,
  buildFreeCardCaption,
};
