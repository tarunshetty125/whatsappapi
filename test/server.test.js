const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  PNG_MAGIC,
  normalizeWhatsappNumber,
  formatWhatsappDisplay,
  maskPhone,
  loadOrCreateToken,
  verifyBridgeToken,
  decodePngDataUrl,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
} = require("../lib/bridge-core");

function makeSamplePngDataUrl() {
  const bytes = Buffer.concat([PNG_MAGIC, Buffer.from("TEST_QR_PNG_DATA")]);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

test("normalizeWhatsappNumber auto-prefixes 91 for 10-digit Indian numbers and preserves explicit country codes", () => {
  assert.equal(normalizeWhatsappNumber("9876543210"), "919876543210");
  assert.equal(normalizeWhatsappNumber("98765-43210"), "919876543210");
  assert.equal(normalizeWhatsappNumber("09876543210"), "919876543210");
  assert.equal(normalizeWhatsappNumber("+91 98765 43210"), "919876543210");
  assert.equal(normalizeWhatsappNumber("919876543210"), "919876543210");
  assert.equal(normalizeWhatsappNumber("+1 (415) 555-0199"), "14155550199");
  assert.equal(normalizeWhatsappNumber("447700900123"), "447700900123");
  assert.equal(normalizeWhatsappNumber("12345"), null);
  assert.equal(normalizeWhatsappNumber("abc9876543210"), null);
  assert.equal(normalizeWhatsappNumber(""), null);
  assert.equal(formatWhatsappDisplay("919876543210"), "+91 98765 43210");
  assert.equal(formatWhatsappDisplay("14155550199"), "+14155550199");
});

test("loadOrCreateToken persists high-entropy token with restrictive permissions and constant-time check", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-wa-token-"));
  try {
    const t1 = loadOrCreateToken(tmpDir);
    const t2 = loadOrCreateToken(tmpDir);
    assert.equal(t1, t2);
    assert.ok(t1.length >= 48);
    assert.equal(verifyBridgeToken(t1, t1), true);
    assert.equal(verifyBridgeToken("wrong-token", t1), false);
    assert.equal(verifyBridgeToken("", t1), false);
    const mode = fs.statSync(path.join(tmpDir, ".bridge-token")).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("createBridgeServer refuses non-loopback host binding", () => {
  assert.throws(() => {
    createBridgeServer({
      host: "0.0.0.0",
      port: 0,
      expectedToken: "a".repeat(48),
      sendImageFn: async () => ({ messageId: "m1" }),
    });
  }, /non-loopback/);
});

test("bridge rejects unauthenticated requests, rejects invalid PNGs, deduplicates sessions, and never logs numbers/QR", async () => {
  const logs = [];
  const sentCalls = [];
  const token = "secret-bridge-token-1234567890abcdef";
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    getSocketState: () => ({ connected: true, selfPhoneMasked: maskPhone("919999990001") }),
    sendImageFn: async (payload) => {
      await new Promise((r) => setTimeout(r, 20));
      sentCalls.push(payload);
      return { messageId: `msg-${sentCalls.length}` };
    },
    logger: {
      log: (m) => logs.push(String(m)),
      warn: (m) => logs.push(String(m)),
    },
  });

  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    // 1. Unauthenticated health & send rejected with 401
    const unauthHealth = await fetch(`${baseUrl}/health`);
    assert.equal(unauthHealth.status, 401);

    const unauthSend = await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(unauthSend.status, 401);

    // 2. Wrong token rejected with 401
    const badTokenHealth = await fetch(`${baseUrl}/health`, {
      headers: { "X-TTD-Bridge-Token": "wrong-token" },
    });
    assert.equal(badTokenHealth.status, 401);

    // 3. Valid token returns masked connected health
    const okHealth = await fetch(`${baseUrl}/health`, {
      headers: { "X-TTD-Bridge-Token": token },
    });
    assert.equal(okHealth.status, 200);
    const healthJson = await okHealth.json();
    assert.deepEqual(healthJson, {
      ok: true,
      connected: true,
      selfPhoneMasked: "••••0001",
    });

    // 4. Reject non-PNG payload cleanly
    const badImg = await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TTD-Bridge-Token": token,
      },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun Shetty",
        qrDataUrl: "data:text/html;base64,PGgxPmg8L2gxPg==",
      }),
    });
    assert.equal(badImg.status, 400);

    // 5. Concurrent sends for same payment session dedupKey only deliver once
    const qrDataUrl = makeSamplePngDataUrl();
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/send-qr`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
        body: JSON.stringify({
          whatsappNumber: "9876543210",
          contactPerson: "Tarun Shetty",
          amountText: "₹250.00",
          timerText: "Approve payment within 08:57 mins",
          paymentDetails: {
            serviceLabel: "Special Entry Darshan",
            dateLabel: "15 Dec 2026",
            slotLabel: "09:00 AM",
            ticketId: "#5677381",
            pilgrimCount: 2,
            pilgrimNames: ["Ravi Kumar", "Sita Devi"],
          },
          dedupKey: "session-6508077-hash1",
          qrDataUrl,
        }),
      }),
      fetch(`${baseUrl}/send-qr`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
        body: JSON.stringify({
          whatsappNumber: "9876543210",
          contactPerson: "Tarun Shetty",
          amountText: "₹250.00",
          dedupKey: "session-6508077-hash1",
          qrDataUrl,
        }),
      }),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const j1 = await r1.json();
    const j2 = await r2.json();
    assert.equal(j1.duplicate, false);
    assert.equal(j2.duplicate, true);
    assert.equal(sentCalls.length, 1);
    assert.equal(sentCalls[0].jid, "919876543210@s.whatsapp.net");
    assert.ok(sentCalls[0].caption.includes("*TARUN SHETTY'S TTD PAYMENT*"));
    assert.ok(sentCalls[0].caption.includes("Service: Special Entry Darshan"));
    assert.ok(sentCalls[0].caption.includes("Date & Slot: 15 Dec 2026 • 09:00 AM"));
    assert.ok(sentCalls[0].caption.includes("Ticket ID: #5677381"));
    assert.ok(sentCalls[0].caption.includes("Pilgrims (2): Ravi Kumar, Sita Devi"));
    assert.ok(sentCalls[0].caption.includes("Amount: ₹250.00"));
    assert.ok(sentCalls[0].caption.includes("Time Left: Approve payment within 08:57 mins"));
    assert.ok(sentCalls[0].caption.includes("Payee: Tirumala Tirupati Devasthanams (Official UPI)"));

    // 6. Repeat post-completion request with same dedupKey also blocked from double send
    const r3 = await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun Shetty",
        dedupKey: "session-6508077-hash1",
        qrDataUrl,
      }),
    });
    assert.equal(r3.status, 200);
    assert.equal((await r3.json()).duplicate, true);
    assert.equal(sentCalls.length, 1);

    // 7. Logs never expose token, base64 QR data, or full phone number
    const allLogText = logs.join("\n");
    assert.ok(!allLogText.includes(token));
    assert.ok(!allLogText.includes("9876543210"));
    assert.ok(!allLogText.includes("TEST_QR_PNG_DATA"));
    assert.ok(allLogText.includes("••••3210"));
  } finally {
    await bridge.close();
  }
});

test("decodePngDataUrl enforces PNG size and header signature", () => {
  assert.throws(() => decodePngDataUrl("data:image/png;base64,Tm90QVBORw=="), /buffer size/);
  const fakePng = Buffer.from("NotAPNGPayloadHeader1234").toString("base64");
  assert.throws(() => decodePngDataUrl(`data:image/png;base64,${fakePng}`), /PNG header/);
});

test("createMemoryCacheStore supports Baileys CacheStore API with TTL and bounded capacity", async () => {
  const store = createMemoryCacheStore({ ttlMs: 120, maxEntries: 2 });
  store.set("k1", 1);
  store.set("k2", 2);
  store.set("k3", 3);
  assert.equal(store.get("k1"), undefined);
  assert.equal(store.get("k2"), 2);
  assert.equal(store.get("k3"), 3);
  store.del("k2");
  assert.equal(store.get("k2"), undefined);
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(store.get("k3"), undefined);
  store.set("k4", 4);
  store.flushAll();
  assert.equal(store.get("k4"), undefined);
});

test("createSentMessageStore returns cached proto message across JID variants for Baileys retries", async () => {
  const sentStore = createSentMessageStore({ ttlMs: 1000, maxEntries: 5 });
  const fakeMessage = { imageMessage: { mimetype: "image/png", caption: "Payment QR" } };
  assert.equal(sentStore.remember({ key: { id: "BAE5-MSG-001", remoteJid: "917026994673@s.whatsapp.net" }, message: fakeMessage }), true);
  assert.deepEqual(
    await sentStore.getMessage({ id: "BAE5-MSG-001", remoteJid: "12345@lid", fromMe: true }),
    fakeMessage,
  );
  assert.equal(await sentStore.getMessage({ id: "UNKNOWN-ID" }), undefined);
});
