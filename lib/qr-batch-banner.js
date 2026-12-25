const { PNG } = require("pngjs");

// Crisp 5x7 uppercase bitmap font (zero external font/native dependencies).
const FONT_5X7 = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "#": ["01010", "11111", "01010", "01010", "11111", "01010", "00000"],
  ",": ["00000", "00000", "00000", "00000", "00110", "00100", "01000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
};

const BG_WHITE = [255, 255, 255, 255];
const BORDER_GRAY = [226, 232, 240, 255]; // subtle #E2E8F0 hairline
const TEXT_DARK = [17, 24, 39, 255];      // crisp #111827 near-black

function toBannerAscii(value, { maxLen = 96 } = {}) {
  const raw = String(value || "")
    .replace(/\u2022/g, "-")
    .replace(/·/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
  let out = "";
  for (const ch of raw) {
    if (Object.prototype.hasOwnProperty.call(FONT_5X7, ch)) {
      out += ch;
    }
  }
  const cleaned = out.replace(/\s+/g, " ").trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function measureBitmapText(text, scale, gap = Math.max(1, Math.round(scale * 0.7)), bold = true) {
  if (!text) return 0;
  return text.length * 5 * scale + Math.max(0, text.length - 1) * gap + (bold ? 1 : 0);
}

function fitBitmapText(text, maxWidthPx, scale, gap, bold = true) {
  if (!text || maxWidthPx <= 0) return "";
  if (measureBitmapText(text, scale, gap, bold) <= maxWidthPx) return text;
  const ellipsis = "...";
  let trimmed = text;
  while (trimmed.length > 0 && measureBitmapText(trimmed + ellipsis, scale, gap, bold) > maxWidthPx) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return trimmed ? trimmed + ellipsis : "";
}

function fillRect(data, width, height, x0, y0, w, h, rgba) {
  const sx = Math.max(0, Math.floor(x0));
  const sy = Math.max(0, Math.floor(y0));
  const ex = Math.min(width, Math.ceil(x0 + w));
  const ey = Math.min(height, Math.ceil(y0 + h));
  const [r, g, b, a] = rgba;
  for (let y = sy; y < ey; y += 1) {
    let offset = (y * width + sx) * 4;
    for (let x = sx; x < ex; x += 1) {
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
      offset += 4;
    }
  }
}

function drawBitmapText(data, width, height, text, xStart, yStart, scale, rgba, { bold = true, gap } = {}) {
  const stepGap = gap !== undefined ? gap : Math.max(1, Math.round(scale * 0.7));
  let x = Math.round(xStart);
  const y = Math.round(yStart);
  const pxW = bold ? scale + 1 : scale;
  for (const ch of text) {
    const glyph = FONT_5X7[ch] || FONT_5X7[" "];
    for (let gy = 0; gy < 7; gy += 1) {
      const row = glyph[gy];
      for (let gx = 0; gx < 5; gx += 1) {
        if (row[gx] === "1") {
          fillRect(data, width, height, x + gx * scale, y + gy * scale, pxW, scale, rgba);
        }
      }
    }
    x += 5 * scale + stepGap;
  }
}

function wrapLinesForWidth(prefix, items, fallbackFull, maxWidthPx, scale, gap, bold) {
  const singleLine = prefix ? `${prefix}${items.join(", ") || fallbackFull}` : (items.join(", ") || fallbackFull);
  if (measureBitmapText(singleLine, scale, gap, bold) <= maxWidthPx) {
    return { lines: [singleLine], fitsClean: true };
  }

  if (items.length >= 2) {
    let line1 = prefix ? `${prefix}${items[0]}` : items[0];
    let idx = 1;
    while (idx < items.length) {
      const candidate = `${line1}, ${items[idx]}`;
      if (measureBitmapText(candidate, scale, gap, bold) <= maxWidthPx) {
        line1 = candidate;
        idx += 1;
      } else {
        break;
      }
    }
    const rest = items.slice(idx).join(", ");
    const rawLines = rest ? [line1, rest] : [line1];
    const fitsClean = rawLines.every((l) => measureBitmapText(l, scale, gap, bold) <= maxWidthPx);
    return {
      lines: rawLines.map((l) => fitBitmapText(l, maxWidthPx, scale, gap, bold)).filter(Boolean),
      fitsClean,
    };
  }

  const words = singleLine.split(" ").filter(Boolean);
  if (words.length <= 1) {
    const fitsClean = measureBitmapText(singleLine, scale, gap, bold) <= maxWidthPx;
    return { lines: [fitBitmapText(singleLine, maxWidthPx, scale, gap, bold)].filter(Boolean), fitsClean };
  }
  let line1 = "";
  let idx = 0;
  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (measureBitmapText(candidate, scale, gap, bold) <= maxWidthPx) {
      line1 = candidate;
      idx += 1;
    } else {
      break;
    }
  }
  if (idx === 0) {
    line1 = words[0];
    idx = 1;
  }
  const line2 = words.slice(idx).join(" ");
  const rawLines = line2 ? [line1, line2] : [line1];
  const fitsClean = rawLines.every((l) => measureBitmapText(l, scale, gap, bold) <= maxWidthPx);
  return {
    lines: rawLines.map((l) => fitBitmapText(l, maxWidthPx, scale, gap, bold)).filter(Boolean),
    fitsClean,
  };
}

/**
 * Prepends a plain white label strip with "#N  NAME" (or "#N - ID XXXX  NAME") strictly ABOVE the original QR PNG.
 * Zero changes to the existing QR/payment-card image pixels (copied verbatim via bulk memcpy).
 * Falls back gracefully to the untouched pngBuffer on any decode error.
 */
function stampQrBatchBanner(pngBuffer, {
  batchNumber,
  payCode = "",
  pilgrimNames = "",
  contactPerson = "",
} = {}) {
  const seq = Number(batchNumber);
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 24 || !Number.isInteger(seq) || seq < 1) {
    return { pngBuffer, stamped: false, bannerHeight: 0 };
  }

  let src;
  try {
    src = PNG.sync.read(pngBuffer);
  } catch {
    return { pngBuffer, stamped: false, bannerHeight: 0 };
  }

  const width = src.width;
  const srcHeight = src.height;
  if (!width || !srcHeight || width < 140) {
    return { pngBuffer, stamped: false, bannerHeight: 0 };
  }

  const rawItems = Array.isArray(pilgrimNames)
    ? pilgrimNames
    : String(pilgrimNames || "").split(",");
  const nameItems = rawItems
    .map((item) => toBannerAscii(item, { maxLen: 48 }))
    .filter(Boolean);
  const fallbackName = toBannerAscii(contactPerson || "", { maxLen: 80 });
  const cleanPayCode = toBannerAscii(payCode || "", { maxLen: 12 });
  const seqLabel = cleanPayCode ? `#${seq} - ID ${cleanPayCode}` : `#${seq}`;
  const prefix = `${seqLabel}${nameItems.length > 0 || fallbackName ? "  " : ""}`;
  const fullSingle = nameItems.length > 0 ? `${prefix}${nameItems.join(", ")}` : `${prefix}${fallbackName}`.trim();

  const padX = Math.max(16, Math.round(width * 0.032));
  const maxTextW = width - padX * 2;
  const maxScale = Math.max(2, Math.min(5, Math.floor(width / 180)));

  let chosen = null;
  // 1) Prefer one crisp centered line.
  for (let scale = maxScale; scale >= Math.max(2, Math.min(4, maxScale)); scale -= 1) {
    const gap = Math.max(1, Math.round(scale * 0.7));
    if (measureBitmapText(fullSingle, scale, gap, true) <= maxTextW) {
      chosen = { lines: [fullSingle], scale, gap };
      break;
    }
  }
  // 2) Otherwise wrap cleanly onto 2 readable lines; if even scale 2 overflows, keep scale 2 so the most text stays visible.
  if (!chosen) {
    let smallestFallback = null;
    for (let scale = Math.min(4, maxScale); scale >= 2; scale -= 1) {
      const gap = Math.max(1, Math.round(scale * 0.7));
      const wrapped = wrapLinesForWidth(prefix, nameItems, fallbackName, maxTextW, scale, gap, true);
      if (wrapped.fitsClean) {
        chosen = { lines: wrapped.lines, scale, gap };
        break;
      }
      smallestFallback = { lines: wrapped.lines, scale, gap };
    }
    if (!chosen) {
      chosen = smallestFallback;
    }
  }

  const lines = chosen?.lines?.length ? chosen.lines : [fitBitmapText(seqLabel, maxTextW, 2, 1, true)];
  const scale = chosen?.scale || 2;
  const gap = chosen?.gap || 1;
  const lineGap = lines.length > 1 ? Math.max(6, Math.round(scale * 2.2)) : 0;
  const textBlockH = lines.length * 7 * scale + (lines.length - 1) * lineGap;
  const padY = Math.max(12, Math.round(scale * 4.5));
  const borderH = Math.max(2, Math.round(width * 0.0022));
  const bannerHeight = textBlockH + padY * 2 + borderH;

  const out = new PNG({ width, height: srcHeight + bannerHeight });

  // Plain white strip + subtle hairline separator above the untouched original image.
  fillRect(out.data, width, out.height, 0, 0, width, bannerHeight - borderH, BG_WHITE);
  fillRect(out.data, width, out.height, 0, bannerHeight - borderH, width, borderH, BORDER_GRAY);

  // Copy original QR / payment-card PNG bit-for-bit untouched below the top strip.
  src.data.copy(out.data, bannerHeight * width * 4);

  let y = Math.round((bannerHeight - borderH - textBlockH) / 2);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineW = measureBitmapText(line, scale, gap, true);
    const x = Math.max(padX, Math.round((width - lineW) / 2));
    drawBitmapText(out.data, width, out.height, line, x, y, scale, TEXT_DARK, { bold: true, gap });
    y += 7 * scale + (i < lines.length - 1 ? lineGap : 0);
  }

  return {
    pngBuffer: PNG.sync.write(out),
    stamped: true,
    bannerHeight,
  };
}

/**
 * Tracks strictly sequential per-recipient QR batch numbers (#1, #2, ...) in FIFO send order.
 * Auto-resets to #1 after `resetAfterMs` idle time for that recipient.
 */
function createRecipientBatchSequencer({
  resetAfterMs = 30 * 60 * 1000,
  nowFn = () => Date.now(),
} = {}) {
  const safeResetMs = Number.isFinite(Number(resetAfterMs)) && Number(resetAfterMs) > 0
    ? Number(resetAfterMs)
    : 30 * 60 * 1000;
  const state = new Map();

  return {
    next(whatsappNumber) {
      const key = String(whatsappNumber || "").trim();
      if (!key) return 0;
      const now = nowFn();
      const prev = state.get(key);
      const count = prev && now - prev.lastAt <= safeResetMs ? prev.count + 1 : 1;
      state.set(key, { count, lastAt: now });
      return count;
    },
    peek(whatsappNumber) {
      const key = String(whatsappNumber || "").trim();
      const prev = state.get(key);
      if (!prev) return 0;
      return nowFn() - prev.lastAt <= safeResetMs ? prev.count : 0;
    },
    reset(whatsappNumber) {
      if (whatsappNumber) state.delete(String(whatsappNumber).trim());
      else state.clear();
    },
  };
}

module.exports = {
  FONT_5X7,
  toBannerAscii,
  stampQrBatchBanner,
  createRecipientBatchSequencer,
};
