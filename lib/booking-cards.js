const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAX_BOOKING_CARDS_PER_DAY = 300;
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
    logger?.warn?.(`[WA-Bridge] Could not persist booking card PNG: ${err?.message || "write error"}`);
    return false;
  }
}

function createBookingCardStore({
  historyDir = "",
  writeJsonAtomicFn,
  nowFn = () => Date.now(),
  logger = console,
} = {}) {
  const days = new Map();
  const byMessageId = new Map();

  function filePathForDay(dayStamp) {
    if (!historyDir || !DATE_STAMP_RE.test(String(dayStamp || ""))) return "";
    return path.join(historyDir, `booking-cards-${dayStamp}.json`);
  }

  function pngPathForCard(dayStamp, seq) {
    if (!historyDir || !DATE_STAMP_RE.test(String(dayStamp || ""))) return "";
    const safeSeq = Math.floor(Number(seq) || 0);
    if (safeSeq < 1) return "";
    return path.join(historyDir, `booking-cards-${dayStamp}`, `card-${safeSeq}.png`);
  }

  function normalizeCard(raw, dayStamp) {
    if (!raw || typeof raw !== "object") return null;
    const outcome = String(raw.outcome || "").trim().toUpperCase();
    if (outcome !== "SUCCESS" && outcome !== "FAILED") return null;
    const seq = Math.max(1, Math.floor(Number(raw.seq) || 1));
    let status = String(raw.status || "QUEUED").trim().toUpperCase();
    if (!["QUEUED", "ACTIVE", "SENT", "FAILED"].includes(status)) status = "QUEUED";
    return {
      seq,
      dayStamp,
      dedupKey: String(raw.dedupKey || "").slice(0, 160),
      ticketId: String(raw.ticketId || "").slice(0, 48),
      outcome,
      service: String(raw.service || "TTD Booking").slice(0, 80),
      recipientMasked: String(raw.recipientMasked || "").slice(0, 24),
      contactPerson: String(raw.contactPerson || "").slice(0, 80),
      payCode: String(raw.payCode || "").slice(0, 12),
      batchNumber: Math.max(0, Math.floor(Number(raw.batchNumber) || 0)),
      sizeBytes: Math.max(0, Math.floor(Number(raw.sizeBytes) || 0)),
      hasPng: Boolean(raw.hasPng),
      status,
      dispatchStarted: Boolean(raw.dispatchStarted),
      messageId: raw.messageId ? String(raw.messageId).slice(0, 80) : null,
      deliveryAck: Math.max(0, Math.floor(Number(raw.deliveryAck) || 0)),
      serverAckAt: Number(raw.serverAckAt) || 0,
      deliveredAt: Number(raw.deliveredAt) || 0,
      readAt: Number(raw.readAt) || 0,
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
              : "Interrupted by bridge restart");
            dirty = true;
          }
          list.push(card);
          if (card.messageId) byMessageId.set(card.messageId, card);
        }
      } catch (err) {
        logger?.warn?.(`[WA-Bridge] Could not load booking cards for ${dayStamp}: ${err?.message || "parse error"}`);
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
    return writeJsonAtomicFn(
      fp,
      { dateStamp: dayStamp, cards: list.slice(0, MAX_BOOKING_CARDS_PER_DAY) },
      { ensureDirMode: 0o700, logger, warnLabel: `booking cards (${dayStamp})` },
    );
  }

  function listDates() {
    if (!historyDir || !fs.existsSync(historyDir)) return [];
    try {
      return fs
        .readdirSync(historyDir)
        .map((n) => n.match(/^booking-cards-(\d{4}-\d{2}-\d{2})\.json$/)?.[1] || "")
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
      logger?.warn?.(`[WA-Bridge] Could not read booking card PNG: ${err?.message || "read error"}`);
      return null;
    }
  }

  function createRecord(dayStamp, fields, { pngBuffer = null } = {}) {
    const list = loadDay(dayStamp, { recoverInterrupted: true });
    const nextSeq = list.reduce((max, c) => Math.max(max, c.seq), 0) + 1;
    const hasPng = pngBuffer ? saveCardPng(dayStamp, nextSeq, pngBuffer) : Boolean(fields.hasPng);
    const rec = normalizeCard(
      {
        ...fields,
        seq: nextSeq,
        dayStamp,
        hasPng,
        sizeBytes: pngBuffer ? pngBuffer.length : (fields.sizeBytes || 0),
        enqueuedAt: fields.enqueuedAt || nowFn(),
      },
      dayStamp,
    );
    list.unshift(rec);
    if (list.length > MAX_BOOKING_CARDS_PER_DAY) list.length = MAX_BOOKING_CARDS_PER_DAY;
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
    const pngPath = pngPathForCard(rec.dayStamp, rec.seq);
    const hasPng = Boolean(rec.hasPng && pngPath && fs.existsSync(pngPath));
    return {
      seq: rec.seq,
      dayStamp: rec.dayStamp,
      ticketId: rec.ticketId,
      outcome: rec.outcome,
      service: rec.service,
      recipientMasked: rec.recipientMasked,
      contactPerson: rec.contactPerson,
      payCode: rec.payCode,
      batchNumber: rec.batchNumber,
      sizeBytes: rec.sizeBytes,
      hasPng,
      status: rec.status,
      dispatchStarted: Boolean(rec.dispatchStarted),
      deliveryAck: rec.deliveryAck,
      serverAckAt: rec.serverAckAt,
      deliveredAt: rec.deliveredAt,
      readAt: rec.readAt,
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
    saveCardPng,
    readCardPng,
    createRecord,
    setMessageId,
    getByMessageId,
    publicCard,
    listPublicCards,
  };
}

function buildBookingCardCaption({ outcome } = {}) {
  return String(outcome || "").toUpperCase() === "SUCCESS" ? "Confirmed" : "Payment failed";
}

module.exports = {
  createBookingCardStore,
  buildBookingCardCaption,
};
