const path = require("node:path");
const baileys = require("@whiskeysockets/baileys");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const {
  maskPhone,
  loadOrCreateToken,
  createBridgeServer,
} = require("./lib/bridge-core");

const HOST = "127.0.0.1";
const PORT = Number(process.env.TTD_BRIDGE_PORT || 3847);
const AUTH_DIR = path.join(__dirname, "auth_info");

const makeWASocket = baileys.default || baileys.makeWASocket;
const {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = baileys;

let activeSocket = null;
let isConnected = false;
let selfPhoneMasked = "";
let reconnectTimer = null;
let shuttingDown = false;

async function startWhatsAppSocket() {
  if (shuttingDown) return;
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
    auth: state,
    logger: pino({ level: "silent" }),
    browser: ["TTD QR Bridge", "Chrome", "1.0.0"],
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  activeSocket = sock;
  sock.ev.on("creds.update", saveCreds);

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
  return { messageId: sent?.key?.id || null };
}

async function main() {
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
