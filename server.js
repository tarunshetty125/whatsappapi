const path = require("node:path");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const {
  maskPhone,
  loadOrCreateToken,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
} = require("./lib/bridge-core");

const HOST = "127.0.0.1";
const PORT = Number(process.env.TTD_BRIDGE_PORT || 3847);
const AUTH_DIR = path.join(__dirname, "auth_info");

let baileysModule = null;
async function getBaileys() {
  if (!baileysModule) {
    baileysModule = await import("@whiskeysockets/baileys");
  }
  return baileysModule;
}

const waLogger = pino({ level: "silent" });
const msgRetryCounterCache = createMemoryCacheStore({ ttlMs: 60 * 60 * 1000, maxEntries: 500 });
const userDevicesCache = createMemoryCacheStore({ ttlMs: 10 * 60 * 1000, maxEntries: 200 });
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
}

let activeSocket = null;
let isConnected = false;
let selfPhoneMasked = "";
let reconnectTimer = null;
let shuttingDown = false;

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
    const msgs = Array.isArray(event?.messages) ? event.messages : [];
    for (const msg of msgs) {
      if (msg?.key?.fromMe && msg?.key?.id && msg?.message) {
        sentMessageStore.remember(msg);
      }
    }
  });

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update || {};
    if (qr) {
      console.log("\n[WA-Bridge] Scan this WhatsApp Linked Devices QR (use a dedicated/spare SIM if available):");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      isConnected = true;
      selfPhoneMasked = maskPhone(sock.user?.id?.split(":")[0] || sock.user?.id || "");
      console.log(`[WA-Bridge] WhatsApp connected (${selfPhoneMasked})`);
      return;
    }
    if (connection === "close") {
      isConnected = false;
      selfPhoneMasked = "";
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      if (loggedOut) {
        console.warn("[WA-Bridge] WhatsApp device logged out. Delete auth_info/ and restart to re-link.");
        return;
      }
      if (!shuttingDown && !reconnectTimer) {
        console.warn("[WA-Bridge] Connection closed — reconnecting in 3s...");
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          startWhatsAppSocket().catch((err) =>
            console.error("[WA-Bridge] Reconnect error:", err.message),
          );
        }, 3000);
      }
    }
  });
}

async function sendQrImage({ whatsappNumber, jid, pngBuffer, caption }) {
  if (!activeSocket || !isConnected) {
    throw new Error("WhatsApp socket is not connected");
  }
  let targetJid = jid;
  if (typeof activeSocket.onWhatsApp === "function") {
    try {
      const results = await activeSocket.onWhatsApp(whatsappNumber);
      const entry = Array.isArray(results) ? results[0] : null;
      if (entry && entry.exists === false) {
        throw new Error("Recipient number is not registered on WhatsApp");
      }
      if (entry?.jid) targetJid = entry.jid;
    } catch (err) {
      if (String(err?.message || "").includes("not registered")) {
        throw err;
      }
    }
  }

  const sent = await activeSocket.sendMessage(targetJid, {
    image: pngBuffer,
    mimetype: "image/png",
    caption,
  });
  sentMessageStore.remember(sent);
  return { messageId: sent?.key?.id || null };
}

async function main() {
  installSignalLogFilter();
  const token = loadOrCreateToken(__dirname);
  const bridge = createBridgeServer({
    host: HOST,
    port: PORT,
    expectedToken: token,
    getSocketState: () => ({ connected: isConnected, selfPhoneMasked }),
    sendImageFn: sendQrImage,
  });

  await bridge.listen();
  console.log("=========================================================");
  console.log(`TTD WhatsApp Bridge listening on http://${HOST}:${PORT}`);
  console.log(`X-TTD-Bridge-Token: ${token}`);
  console.log("(Paste this token once into Chrome Extension Bridge Settings)");
  console.log("=========================================================");

  await startWhatsAppSocket();

  const shutdown = async () => {
    shuttingDown = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    try {
      activeSocket?.end?.(undefined);
    } catch (_) {}
    await bridge.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[WA-Bridge] Fatal startup error:", err.message);
  process.exit(1);
});
