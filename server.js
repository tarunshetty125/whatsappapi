const path = require("node:path");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const QRCode = require("qrcode-terminal/vendor/QRCode");
const QRErrorCorrectLevel = require("qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel");
const {
  maskPhone,
  normalizeWhatsappNumber,
  loadOrCreateToken,
  syncExtensionBridgeConfig,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
  createJidResolver,
  createSocketSessionPrewarmer,
  withTimeout,
  classifyDisconnectReason,
  computeReconnectDelayMs,
  extractReceiptDeliveryUpdates,
} = require("./lib/bridge-core");
const { createBookingCsvLogger } = require("./lib/booking-log");

function readIntEnv(name, fallback, min = 0, max = 86400000) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

const HOST = "127.0.0.1";
const PORT = readIntEnv("TTD_BRIDGE_PORT", 3847, 1, 65535);
const AUTH_DIR = path.join(__dirname, "auth_info");
const SENT_DEDUP_FILE = path.join(__dirname, ".sent-qr-dedup.json");
const JID_CACHE_FILE = path.join(__dirname, ".jid-cache.json");
const MIN_SEND_INTERVAL_MS = readIntEnv("TTD_BRIDGE_MIN_SEND_INTERVAL_MS", 350, 0, 15000);
const SEND_JITTER_MS = readIntEnv("TTD_BRIDGE_SEND_JITTER_MS", 750, 0, 15000);
const JID_CACHE_TTL_MS = readIntEnv("TTD_BRIDGE_JID_CACHE_TTL_MS", 21600000, 1000, 7 * 24 * 60 * 60 * 1000);
const SEND_TIMEOUT_MS = readIntEnv("TTD_BRIDGE_SEND_TIMEOUT_MS", 8000, 500, 60000);
const SEND_EXECUTION_TIMEOUT_MS = Math.max(
  SEND_TIMEOUT_MS + 2000,
  readIntEnv(
    "TTD_BRIDGE_SEND_EXECUTION_TIMEOUT_MS",
    Math.max(SEND_TIMEOUT_MS + 10000, 25000),
    1000,
    120000,
  ),
);
const RECONNECT_GRACE_MS = readIntEnv("TTD_BRIDGE_RECONNECT_GRACE_MS", 2000, 0, 10000);
const MAX_QUEUE_DEPTH = readIntEnv("TTD_BRIDGE_MAX_QUEUE_DEPTH", 20, 1, 200);
const QR_BATCH_BANNER_ENABLED = process.env.TTD_BRIDGE_QR_BATCH_LABEL !== "0";
const QR_BATCH_RESET_MS = readIntEnv("TTD_BRIDGE_BATCH_RESET_MS", 30 * 60 * 1000, 60 * 1000, 24 * 60 * 60 * 1000);
const AUTO_STATUS_SUCCESS_DELAY_MS = readIntEnv("TTD_BRIDGE_AUTO_SUCCESS_DELAY_MS", 30000, 0, 10 * 60 * 1000);
const MEDIA_UPLOAD_TIMEOUT_MS = Math.min(SEND_TIMEOUT_MS, 6000);

let baileysModule = null;
async function getBaileys() {
  if (!baileysModule) {
    baileysModule = await import("@whiskeysockets/baileys");
  }
  return baileysModule;
}

const waLogger = pino({ level: "silent" });
const msgRetryCounterCache = createMemoryCacheStore({ ttlMs: 60 * 60 * 1000, maxEntries: 500 });
const userDevicesCache = createMemoryCacheStore({ ttlMs: 60 * 60 * 1000, maxEntries: 500 });
const placeholderResendCache = createMemoryCacheStore({ ttlMs: 10 * 60 * 1000, maxEntries: 200 });
const sentMessageStore = createSentMessageStore({ ttlMs: 30 * 60 * 1000, maxEntries: 100 });

function installSignalLogFilter() {
  const origInfo = console.info.bind(console);
  console.info = (...args) => {
    const first = typeof args[0] === "string" ? args[0] : "";
    if (first === "Closing session:" || first === "Opening session:") {
      return;
    }
    origInfo(...args);
  };
  const origWarn = console.warn.bind(console);
  console.warn = (...args) => {
    const first = typeof args[0] === "string" ? args[0] : "";
    if (first === "Closing open session in favor of incoming prekey bundle") {
      return;
    }
    origWarn(...args);
  };
  const origError = console.error.bind(console);
  console.error = (...args) => {
    const first = typeof args[0] === "string" ? args[0] : "";
    const second = typeof args[1] === "string" ? args[1] : "";
    if (
      first === "Failed to decrypt message with any known session..." ||
      (first.startsWith("Session error:") &&
        (/Bad MAC/i.test(first) || second.includes("libsignal/src/session_cipher.js")))
    ) {
      return;
    }
    origError(...args);
  };
}

let activeSocket = null;
let isConnected = false;
let selfPhoneMasked = "";
let activeAccountKey = "";
let currentBridgeToken = "";
let terminalDisconnectMessage = "";
let currentLinkingQr = null;
let reconnectAttempt = 0;
let totalReconnects = 0;
let mediaWarmAt = 0;
const bridgeStartedAt = Date.now();
let reconnectTimer = null;
let shuttingDown = false;
let shutdownPromise = null;
let activeBridge = null;
const connectionWaiters = new Set();

function buildLinkingQrMatrix(qrText) {
  const raw = String(qrText || "").trim();
  if (!raw) return null;
  try {
    const model = new QRCode(-1, QRErrorCorrectLevel.L);
    model.addData(raw);
    model.make();
    const size = model.getModuleCount();
    if (!Number.isInteger(size) || size < 17 || size > 177) return null;
    const rows = [];
    for (let r = 0; r < size; r += 1) {
      let line = "";
      for (let c = 0; c < size; c += 1) {
        line += model.isDark(r, c) ? "1" : "0";
      }
      rows.push(line);
    }
    return { size, rows };
  } catch (_) {
    return null;
  }
}

function refreshBridgeTokenAndSync(reason = "startup") {
  currentBridgeToken = loadOrCreateToken(__dirname);
  const synced = syncExtensionBridgeConfig({
    baseDir: __dirname,
    bridgeUrl: `http://${HOST}:${PORT}`,
    bridgeToken: currentBridgeToken,
  });
  if (synced.writtenPaths.length > 0 && reason === "startup") {
    const targets = synced.writtenPaths.map((p) => `${path.basename(path.dirname(p))}/${path.basename(p)}`);
    console.log(`[WA-Bridge] Auto-synced token config -> ${targets.join(", ")}`);
  }
  return currentBridgeToken;
}

const jidResolver = createJidResolver({
  ttlMs: JID_CACHE_TTL_MS,
  maxEntries: 500,
  getAccountKey: () => activeAccountKey || "default",
  getSecretKey: () => currentBridgeToken || loadOrCreateToken(__dirname),
  cacheFilePath: JID_CACHE_FILE,
  logger: console,
});

async function extractIncomingReplyPhones(sock, msg) {
  const key = msg?.key;
  if (!key || key.fromMe) return [];
  const remoteJid = String(key.remoteJid || "").trim();
  if (
    !remoteJid ||
    remoteJid === "status@broadcast" ||
    remoteJid.endsWith("@g.us") ||
    remoteJid.endsWith("@broadcast") ||
    remoteJid.endsWith("@newsletter")
  ) {
    return [];
  }
  const candidates = [key.remoteJidAlt, key.participantAlt, key.senderPn, key.participantPn];
  if (remoteJid.endsWith("@s.whatsapp.net") || remoteJid.endsWith("@c.us")) {
    candidates.push(remoteJid);
  }
  const out = new Set();
  const pushCandidate = (raw) => {
    const clean = String(raw || "").trim().split("@")[0].split(":")[0].trim();
    if (!clean) return;
    const norm = normalizeWhatsappNumber(clean) || clean.replace(/\D/g, "");
    if (/^\d{10,15}$/.test(norm)) out.add(norm);
  };
  for (const item of candidates) pushCandidate(item);
  if (out.size === 0 && remoteJid.endsWith("@lid") && sock?.signalRepository?.lidMapping?.getPNForLID) {
    try {
      const pnJid = await sock.signalRepository.lidMapping.getPNForLID(remoteJid);
      pushCandidate(pnJid);
    } catch (_) {}
  }
  return Array.from(out);
}

function resolveConnectionWaiters(ready) {
  for (const waiter of connectionWaiters) {
    clearTimeout(waiter.timer);
    connectionWaiters.delete(waiter);
    waiter.resolve(Boolean(ready));
  }
}

function waitForConnectedSocket(graceMs = RECONNECT_GRACE_MS) {
  if (isConnected && activeSocket) {
    return Promise.resolve(true);
  }
  if (shuttingDown || terminalDisconnectMessage || graceMs <= 0) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const waiter = { resolve, timer: null };
    waiter.timer = setTimeout(() => {
      connectionWaiters.delete(waiter);
      resolve(Boolean(isConnected && activeSocket));
    }, graceMs);
    connectionWaiters.add(waiter);
  });
}

function isLikelyRecipientOrJidError(err) {
  const msg = String(err?.message || "").toLowerCase();
  const code = Number(err?.output?.statusCode || err?.data || 0);
  return (
    code === 404 ||
    msg.includes("not registered") ||
    msg.includes("item-not-found") ||
    msg.includes("invalid jid") ||
    msg.includes("recipient")
  );
}

function scheduleReconnect(decision) {
  if (shuttingDown || terminalDisconnectMessage || reconnectTimer) return false;
  const waitDelayMs = computeReconnectDelayMs(reconnectAttempt, { baseMs: decision.baseDelayMs });
  reconnectAttempt += 1;
  console.warn(
    `[WA-Bridge] Connection closed (${decision.reasonLabel}) — reconnecting in ${waitDelayMs}ms (attempt ${reconnectAttempt})...`,
  );
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startWhatsAppSocket().catch((err) => {
      console.error("[WA-Bridge] Reconnect error:", err.message);
      scheduleReconnect(decision);
    });
  }, waitDelayMs);
  return true;
}

async function startWhatsAppSocket() {
  if (shuttingDown) return;
  const baileys = await getBaileys();
  const makeWASocket = baileys.default || baileys.makeWASocket;
  const {
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    Browsers,
  } = baileys;

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch (_) {
    version = undefined;
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: {
      creds: state.creds,
      keys: typeof makeCacheableSignalKeyStore === "function"
        ? makeCacheableSignalKeyStore(state.keys, waLogger)
        : state.keys,
    },
    logger: waLogger,
    browser: typeof Browsers?.macOS === "function"
      ? Browsers.macOS("Chrome")
      : ["TTD QR Bridge", "Chrome", "1.0.0"],
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    markOnlineOnConnect: false,
    enableAutoSessionRecreation: true,
    enableRecentMessageCache: true,
    msgRetryCounterCache,
    userDevicesCache,
    placeholderResendCache,
    getMessage: async (key) => sentMessageStore.getMessage(key),
  });

  activeSocket = sock;
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("messages.upsert", (event) => {
    if (sock !== activeSocket) return;
    const msgs = Array.isArray(event?.messages) ? event.messages : [];
    for (const msg of msgs) {
      if (msg?.key?.fromMe && msg?.key?.id && msg?.message) {
        sentMessageStore.remember(msg);
      } else if (msg?.key && !msg.key.fromMe) {
        const rawTs = Number(msg?.messageTimestamp?.low ?? msg?.messageTimestamp ?? 0);
        const messageTimestampMs = Number.isFinite(rawTs) && rawTs > 0
          ? (rawTs < 1e12 ? rawTs * 1000 : rawTs)
          : 0;
        extractIncomingReplyPhones(sock, msg)
          .then((phoneNumbers) => {
            if (sock === activeSocket && phoneNumbers.length > 0) {
              activeBridge?.recordCustomerReplySignal?.({ phoneNumbers, messageTimestampMs });
            }
          })
          .catch(() => {});
      }
    }
  });

  // Baileys consumes normal server ACKs silently in handleBadAck unless attrs.error is set;
  // observe positive server ACKs directly so ✓ server updates immediately.
  sock.ws?.on?.("CB:ack,class:message", (node) => {
    if (sock !== activeSocket) return;
    const attrs = node?.attrs;
    const messageId = String(attrs?.id || "").trim();
    if (messageId && !attrs?.error) {
      activeBridge?.recordMessageDeliveryStatus?.({ messageId, statusCode: 2 });
    }
  });

  // Observe raw WhatsApp receipt stanzas directly so delivered (3) and read (4) ticks
  // never get dropped by LID/multi-device fromMe heuristics or batched <list> receipts.
  sock.ws?.on?.("CB:receipt", (node) => {
    if (sock !== activeSocket) return;
    const updates = extractReceiptDeliveryUpdates(node);
    for (const { messageId, statusCode } of updates) {
      activeBridge?.recordMessageDeliveryStatus?.({ messageId, statusCode });
    }
  });

  sock.ev.on("messages.update", (updates) => {
    if (sock !== activeSocket || !Array.isArray(updates)) return;
    for (const item of updates) {
      const rawStatus = item?.update?.status;
      if (rawStatus === undefined || rawStatus === null) continue;
      const messageId = String(item?.key?.id || "").trim();
      const statusCode = Number(rawStatus);
      if (messageId && Number.isFinite(statusCode)) {
        activeBridge?.recordMessageDeliveryStatus?.({ messageId, statusCode });
      }
    }
  });

  sock.ev.on("message-receipt.update", (updates) => {
    if (sock !== activeSocket || !Array.isArray(updates)) return;
    for (const item of updates) {
      const messageId = String(item?.key?.id || "").trim();
      const receipt = item?.receipt;
      if (!messageId || !receipt) continue;
      let statusCode = 0;
      if (receipt.readTimestamp || receipt.playedTimestamp) {
        statusCode = 4;
      } else if (receipt.receiptTimestamp) {
        statusCode = 3;
      }
      if (statusCode > 0) {
        activeBridge?.recordMessageDeliveryStatus?.({ messageId, statusCode });
      }
    }
  });

  sock.ev.on("connection.update", (update) => {
    if (sock !== activeSocket) return;
    const { connection, lastDisconnect, qr } = update || {};
    if (qr) {
      terminalDisconnectMessage = "";
      currentLinkingQr = buildLinkingQrMatrix(qr);
      refreshBridgeTokenAndSync("qr");
      console.log("\n[WA-Bridge] Scan this WhatsApp Linked Devices QR (use a dedicated/spare SIM if available):");
      qrcode.generate(qr, { small: true });
      activeBridge?.notifyDashboardChange?.();
    }
    if (connection === "open") {
      const rawAccount = String(sock.user?.id?.split(":")[0] || sock.user?.id || "");
      if (activeAccountKey && rawAccount && activeAccountKey !== rawAccount) {
        jidResolver.clear();
      }
      activeAccountKey = rawAccount || activeAccountKey;
      isConnected = true;
      terminalDisconnectMessage = "";
      currentLinkingQr = null;
      reconnectAttempt = 0;
      selfPhoneMasked = maskPhone(rawAccount);
      refreshBridgeTokenAndSync("open");
      if (typeof sock.refreshMediaConn === "function") {
        sock.refreshMediaConn(false)
          .then(() => {
            if (sock === activeSocket) {
              mediaWarmAt = Date.now();
              activeBridge?.notifyDashboardChange?.();
            }
          })
          .catch(() => {});
      }
      resolveConnectionWaiters(true);
      activeBridge?.notifyDashboardChange?.();
      console.log(`[WA-Bridge] WhatsApp connected (${selfPhoneMasked})`);
      return;
    }
    if (connection === "close") {
      isConnected = false;
      selfPhoneMasked = "";
      currentLinkingQr = null;
      mediaWarmAt = 0;
      totalReconnects += 1;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const decision = classifyDisconnectReason(statusCode, DisconnectReason);
      if (decision.clearJidCache) {
        jidResolver.clear();
      }
      if (!decision.shouldReconnect) {
        terminalDisconnectMessage =
          `WhatsApp session closed (${decision.reasonLabel}) — check auth_info/ and re-link in bridge terminal`;
        resolveConnectionWaiters(false);
        activeBridge?.notifyDashboardChange?.();
        console.warn(`[WA-Bridge] ${terminalDisconnectMessage}`);
        return;
      }
      activeBridge?.notifyDashboardChange?.();
      scheduleReconnect(decision);
    }
  });
}

const sessionPrewarmer = createSocketSessionPrewarmer({
  ttlMs: 5 * 60 * 1000,
  maxEntries: 300,
  mediaRefreshIntervalMs: 15 * 60 * 1000,
  isCurrentSocket: (sock) => Boolean(sock && sock === activeSocket && isConnected),
  getMediaWarmAt: () => mediaWarmAt,
  onMediaWarm: (ts) => {
    mediaWarmAt = ts;
    activeBridge?.notifyDashboardChange?.();
  },
});

async function resolveRecipientJid(whatsappNumber, fallbackJid) {
  if (!activeSocket || !isConnected) {
    throw new Error(terminalDisconnectMessage || "WhatsApp socket is not connected");
  }

  const lookupFn = typeof activeSocket.onWhatsApp === "function"
    ? (num) => activeSocket.onWhatsApp(num)
    : null;
  const resolved = await jidResolver.resolve(whatsappNumber, lookupFn, fallbackJid);
  if (resolved?.verified && resolved?.jid) {
    sessionPrewarmer.prewarm(activeSocket, resolved.jid);
  }
  return resolved;
}

async function dispatchWhatsAppMessage({
  whatsappNumber,
  jid,
  content,
  media = false,
  quoted = null,
  onDispatchStart = null,
}) {
  const resolved = await resolveRecipientJid(whatsappNumber, jid);
  const targetJid = resolved.jid || jid;

  if (!activeSocket || !isConnected) {
    throw new Error(terminalDisconnectMessage || "WhatsApp socket disconnected before send dispatch");
  }

  const attemptMessageId = typeof baileysModule?.generateMessageIDV2 === "function"
    ? baileysModule.generateMessageIDV2(activeSocket.user?.id)
    : undefined;

  // Safeguard 1: Once sendMessage dispatch begins, never auto-resend on error/timeout.
  try {
    const rawSendPromise = Promise.resolve().then(() => {
      if (typeof onDispatchStart === "function") onDispatchStart();
      return activeSocket.sendMessage(
        targetJid,
        content,
        {
          ...(media ? { mediaUploadTimeoutMs: MEDIA_UPLOAD_TIMEOUT_MS } : {}),
          ...(attemptMessageId ? { messageId: attemptMessageId } : {}),
          ...(quoted ? { quoted } : {}),
        },
      );
    });
    rawSendPromise.catch(() => {});
    const socketDeadlineMs = Math.max(1000, SEND_EXECUTION_TIMEOUT_MS - 1000);
    const sent = await withTimeout(
      rawSendPromise,
      socketDeadlineMs,
      "WhatsApp send timed out — check WhatsApp before retrying",
      "ESENDEXECUTIONTIMEOUT",
    );
    sentMessageStore.remember(sent);
    return {
      messageId: sent?.key?.id || attemptMessageId || null,
      statusCode: Number(sent?.status) || 0,
    };
  } catch (err) {
    if (attemptMessageId) {
      const echoed = await sentMessageStore.getMessage({ id: attemptMessageId });
      if (echoed) {
        return { messageId: attemptMessageId };
      }
    }
    if (resolved.cached && isLikelyRecipientOrJidError(err)) {
      jidResolver.invalidate(whatsappNumber);
    }
    if (!isConnected) {
      throw new Error("WhatsApp disconnected during send — check WhatsApp before retrying");
    }
    throw err;
  }
}

async function sendQrImage({ whatsappNumber, jid, pngBuffer, caption, quotedMessageId = null, onDispatchStart = null }) {
  const quoted = quotedMessageId ? sentMessageStore.getFullMessage(quotedMessageId) : null;
  return dispatchWhatsAppMessage({
    whatsappNumber,
    jid,
    content: {
      image: pngBuffer,
      mimetype: "image/png",
      caption,
    },
    media: true,
    quoted,
    onDispatchStart,
  });
}

async function sendStatusMessage({ whatsappNumber, jid, text, quotedMessageId = null, onDispatchStart = null }) {
  const quoted = quotedMessageId ? sentMessageStore.getFullMessage(quotedMessageId) : null;
  return dispatchWhatsAppMessage({
    whatsappNumber,
    jid,
    content: { text },
    quoted,
    onDispatchStart,
  });
}

async function main() {
  installSignalLogFilter();
  refreshBridgeTokenAndSync("startup");
  const bookingLogger = createBookingCsvLogger({ baseDir: __dirname, logger: console });
  const bridge = createBridgeServer({
    host: HOST,
    port: PORT,
    expectedToken: () => currentBridgeToken,
    minSendIntervalMs: MIN_SEND_INTERVAL_MS,
    maxSendJitterMs: SEND_JITTER_MS,
    maxQueueDepth: MAX_QUEUE_DEPTH,
    sendTimeoutMs: SEND_TIMEOUT_MS,
    sendExecutionTimeoutMs: SEND_EXECUTION_TIMEOUT_MS,
    enableQrBatchBanner: QR_BATCH_BANNER_ENABLED,
    qrBatchResetMs: QR_BATCH_RESET_MS,
    getSocketState: () => ({
      connected: isConnected,
      selfPhoneMasked,
      terminalError: terminalDisconnectMessage || "",
      reconnectCount: totalReconnects,
      mediaWarmAt,
      startedAt: bridgeStartedAt,
      linkingQr: !isConnected && !terminalDisconnectMessage ? currentLinkingQr : null,
    }),
    waitForConnectionFn: () => waitForConnectedSocket(RECONNECT_GRACE_MS),
    sendImageFn: sendQrImage,
    sendTextFn: sendStatusMessage,
    autoSendBookingStatus: process.env.TTD_BRIDGE_AUTO_STATUS_SEND === "1",
    autoStatusSuccessDelayMs: AUTO_STATUS_SUCCESS_DELAY_MS,
    resolveJidFn: resolveRecipientJid,
    sentDedupFilePath: SENT_DEDUP_FILE,
    qrHistoryDir: bookingLogger.logsDir,
    logBookingFn: (entry) => bookingLogger.logBooking(entry),
    getDashboardBookingsFn: (dateStamp) => bookingLogger.readBookings(dateStamp),
  });
  activeBridge = bridge;

  await bridge.listen();
  console.log("=========================================================");
  console.log(`TTD WhatsApp Bridge listening on http://${HOST}:${PORT}`);
  console.log(`Local SQL Dashboard:   http://${HOST}:${PORT}/dashboard`);
  console.log("Bridge token loaded from local secure configuration.");
  console.log(
    `Queue pacing: ${MIN_SEND_INTERVAL_MS}ms (+0..${SEND_JITTER_MS}ms jitter) | Send timeout: ${SEND_TIMEOUT_MS}ms | JID cache TTL: ${Math.round(JID_CACHE_TTL_MS / 3600000)}h | QR batch label: ${QR_BATCH_BANNER_ENABLED ? `on (reset ${Math.round(QR_BATCH_RESET_MS / 60000)}m)` : "off"} | Auto-confirmed delay: ${Math.round(AUTO_STATUS_SUCCESS_DELAY_MS / 1000)}s`,
  );
  console.log("Shared booking CSV log: logs/bookings-YYYY-MM-DD.csv");
  console.log("The paired extension config is synced locally when available.");
  console.log("=========================================================");

  await startWhatsAppSocket();

  const shutdown = () => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      shuttingDown = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (!isConnected) {
        resolveConnectionWaiters(false);
      }
      try {
        await bridge.beginShutdownDrain({ timeoutMs: SEND_TIMEOUT_MS + 1000 });
      } catch (_) {}
      resolveConnectionWaiters(false);
      try {
        activeSocket?.end?.(undefined);
      } catch (_) {}
      await bridge.close();
      process.exit(0);
    })();
    return shutdownPromise;
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[WA-Bridge] Fatal startup error:", err.message);
  process.exit(1);
});
