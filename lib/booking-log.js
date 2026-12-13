const fs = require("node:fs");
const path = require("node:path");
const { sanitizeText } = require("./bridge-core");

const CSV_HEADERS = [
  "Recorded At",
  "Status",
  "Service",
  "Booking Ref",
  "Ticket ID",
  "Amount",
  "Txn DateTime",
  "Slot Date",
  "Slot Time",
  "Route Path",
];

const DEFAULT_BOOKING_DEDUP_TTL_MS = 48 * 60 * 60 * 1000;
const MAX_BOOKING_DEDUP_ENTRIES = 1000;

function pad2(num) {
  return String(num).padStart(2, "0");
}

function formatLocalDateStamp(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatLocalTimestamp(ms = Date.now()) {
  const d = new Date(ms);
  return `${formatLocalDateStamp(ms)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function escapeCsvCell(rawValue, maxLen = 160) {
  let clean = sanitizeText(String(rawValue ?? ""), maxLen);
  if (!clean) return "";
  if (/^[=+\-@\t\r]/.test(clean)) {
    clean = `'${clean}`;
  }
  if (/[",\n\r]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

function maskBookingIdentifier(refNo, ticketId) {
  const value = sanitizeText(String(refNo || ticketId || ""), 48);
  if (!value) return "••••";
  if (value.length <= 4) return `••••${value}`;
  return `••••${value.slice(-4)}`;
}

function normalizeServiceKey(service) {
  const clean = sanitizeText(String(service || ""), 80).toUpperCase();
  if (!clean) return "UNKNOWN";
  if (clean.includes("ARJITHA")) return "ARJITHA";
  if (clean.includes("PADMAVATHI") || clean.includes("PAT") || clean.includes("SPAT")) return "SPAT";
  if (clean.includes("ACCOMMODATION") || clean === "ACC") return "ACCOMMODATION";
  if (clean.includes("ANGAPRADAKSHINAM") || clean === "APD" || clean === "AGP") return "APD";
  if (clean.includes("SPECIAL ENTRY") || clean === "SED") return "SED";
  return clean.replace(/[^A-Z0-9_-]+/g, "_").slice(0, 40) || "UNKNOWN";
}

function buildBookingDedupKey({ status, service, bookingRefNo, ticketId }) {
  const cleanStatus = sanitizeText(String(status || ""), 24).toUpperCase();
  const cleanService = normalizeServiceKey(service);
  const identifier = sanitizeText(String(bookingRefNo || ticketId || "").replace(/^#+/, ""), 48).toUpperCase();
  if (!cleanStatus || !identifier) {
    throw new Error("Booking dedup key requires status and bookingRefNo or ticketId");
  }
  return `${cleanStatus}:${cleanService}:${identifier}`;
}

function loadDedupMap(dedupFilePath, now = Date.now()) {
  const map = new Map();
  if (!dedupFilePath) return map;
  try {
    if (!fs.existsSync(dedupFilePath)) return map;
    const parsed = JSON.parse(fs.readFileSync(dedupFilePath, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [key, exp] of Object.entries(parsed)) {
        if (typeof key === "string" && Number.isFinite(exp) && exp > now) {
          map.set(key, exp);
        }
      }
    }
  } catch (_) {}
  return map;
}

function saveDedupMap(dedupFilePath, map) {
  if (!dedupFilePath) return;
  const obj = {};
  for (const [k, v] of map.entries()) {
    obj[k] = v;
  }
  fs.writeFileSync(dedupFilePath, `${JSON.stringify(obj, null, 2)}\n`, { mode: 0o600, encoding: "utf8" });
  try {
    fs.chmodSync(dedupFilePath, 0o600);
  } catch (_) {}
}

/**
 * Serialize per-bridge booking CSV writes across all Chrome profiles with
 * persistent cross-profile deduplication keyed by STATUS:SERVICE:REF_OR_TICKET.
 */
function createBookingCsvLogger({
  baseDir,
  logsDirName = "logs",
  dedupFileName = ".booking-log-dedup.json",
  dedupTtlMs = DEFAULT_BOOKING_DEDUP_TTL_MS,
  maxDedupEntries = MAX_BOOKING_DEDUP_ENTRIES,
  nowFn = () => Date.now(),
  logger = console,
} = {}) {
  if (!baseDir) {
    throw new Error("createBookingCsvLogger requires baseDir");
  }
  const logsDir = path.join(baseDir, logsDirName);
  const dedupFilePath = dedupFileName ? path.join(baseDir, dedupFileName) : "";
  const dedupMap = loadDedupMap(dedupFilePath, nowFn());
  let writeChain = Promise.resolve();

  function pruneDedup(now) {
    for (const [k, exp] of dedupMap.entries()) {
      if (exp <= now) dedupMap.delete(k);
    }
    while (dedupMap.size > maxDedupEntries) {
      const oldest = dedupMap.keys().next().value;
      if (!oldest) break;
      dedupMap.delete(oldest);
    }
  }

  function appendCsvRow(entry) {
    const now = nowFn();
    pruneDedup(now);

    const dedupKey = buildBookingDedupKey(entry);
    const existingExp = dedupMap.get(dedupKey);
    const fileName = `bookings-${formatLocalDateStamp(now)}.csv`;
    const filePath = path.join(logsDir, fileName);

    if (existingExp && existingExp > now) {
      return { ok: true, duplicate: true, fileName, filePath, dedupKey };
    }

    fs.mkdirSync(logsDir, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(logsDir, 0o700);
    } catch (_) {}

    const needsHeader = !fs.existsSync(filePath) || fs.statSync(filePath).size === 0;
    const rowValues = [
      formatLocalTimestamp(now),
      entry.status,
      entry.service,
      entry.bookingRefNo || "",
      entry.ticketId || "",
      entry.amountText || "",
      entry.txnDateTime || "",
      entry.slotDate || "",
      entry.slotTime || "",
      entry.routePath || "",
    ].map((cell) => escapeCsvCell(cell));

    const chunk = `${needsHeader ? `\uFEFF${CSV_HEADERS.join(",")}\n` : ""}${rowValues.join(",")}\n`;
    fs.appendFileSync(filePath, chunk, { encoding: "utf8", mode: 0o600 });
    try {
      fs.chmodSync(filePath, 0o600);
    } catch (_) {}

    if (dedupMap.has(dedupKey)) dedupMap.delete(dedupKey);
    dedupMap.set(dedupKey, now + dedupTtlMs);
    pruneDedup(now);
    try {
      saveDedupMap(dedupFilePath, dedupMap);
    } catch (_) {}

    const maskedId = maskBookingIdentifier(entry.bookingRefNo, entry.ticketId);
    logger?.log?.(`[WA-Bridge] Logged booking ${entry.status} (${maskedId}) -> ${logsDirName}/${fileName}`);
    return { ok: true, duplicate: false, fileName, filePath, dedupKey };
  }

  return {
    logsDir,
    logBooking(entry) {
      const next = writeChain.then(() => appendCsvRow(entry));
      writeChain = next.catch(() => {});
      return next;
    },
    readBookings(requestedDate = "") {
      const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(requestedDate || "").trim())
        ? String(requestedDate).trim()
        : formatLocalDateStamp(nowFn());
      const availableDates = listAvailableBookingDates(logsDir);
      const fileName = `bookings-${targetDate}.csv`;
      const filePath = path.join(logsDir, fileName);
      const rows = readBookingCsvFile(filePath);
      return {
        dateStamp: targetDate,
        fileName,
        filePath,
        exists: fs.existsSync(filePath),
        availableDates,
        rows,
      };
    },
  };
}

function parseCsvRow(line) {
  const fields = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function unescapeSpreadsheetGuard(value) {
  const s = String(value ?? "");
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

function listAvailableBookingDates(logsDir) {
  try {
    if (!fs.existsSync(logsDir)) return [];
    return fs
      .readdirSync(logsDir)
      .map((name) => name.match(/^bookings-(\d{4}-\d{2}-\d{2})\.csv$/)?.[1] || "")
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a));
  } catch (_) {
    return [];
  }
}

function readBookingCsvFile(filePath, maxRows = 500) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length <= 1) return [];
    const out = [];
    for (let i = lines.length - 1; i >= 1 && out.length < maxRows; i -= 1) {
      const cols = parseCsvRow(lines[i]);
      out.push({
        recordedAt: unescapeSpreadsheetGuard(cols[0] || ""),
        status: unescapeSpreadsheetGuard(cols[1] || ""),
        service: unescapeSpreadsheetGuard(cols[2] || ""),
        bookingRefNo: unescapeSpreadsheetGuard(cols[3] || ""),
        ticketId: unescapeSpreadsheetGuard(cols[4] || ""),
        amountText: unescapeSpreadsheetGuard(cols[5] || ""),
        txnDateTime: unescapeSpreadsheetGuard(cols[6] || ""),
        slotDate: unescapeSpreadsheetGuard(cols[7] || ""),
        slotTime: unescapeSpreadsheetGuard(cols[8] || ""),
        routePath: unescapeSpreadsheetGuard(cols[9] || ""),
      });
    }
    return out;
  } catch (_) {
    return [];
  }
}

module.exports = {
  CSV_HEADERS,
  escapeCsvCell,
  normalizeServiceKey,
  parseCsvRow,
  readBookingCsvFile,
  listAvailableBookingDates,
  buildBookingDedupKey,
  createBookingCsvLogger,
};
