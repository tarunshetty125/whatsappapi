const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const QRCode = require("qrcode-terminal/vendor/QRCode");
const QRErrorCorrectLevel = require("qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel");
const { PNG } = require("pngjs");
const {
  PNG_MAGIC,
  normalizeWhatsappNumber,
  formatWhatsappDisplay,
  maskPhone,
  loadOrCreateToken,
  syncExtensionBridgeConfig,
  verifyBridgeToken,
  isAllowedOriginHeader,
  MAX_SSE_CLIENTS,
  decodePngDataUrl,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
  createJidResolver,
  createSocketSessionPrewarmer,
  classifyDisconnectReason,
  computeReconnectDelayMs,
  parseSevaMetadata,
  parsePaymentTimerSeconds,
  formatBufferedTimerText,
  normalizePayCode,
  generateCustomerPayCode,
  buildCaption,
  parseInrMinorUnits,
  validateVerifiedUpiPayUrl,
  extractVerifiedUpiPayUrlFromPng,
  parseAndValidateBookingLogRequest,
  buildBookingStatusMessage,
  bookingStatusKey,
  extractReceiptDeliveryUpdates,
} = require("../lib/bridge-core");
const {
  CSV_HEADERS,
  escapeCsvCell,
  buildBookingDedupKey,
  createBookingCsvLogger,
} = require("../lib/booking-log");
const { renderDashboardHtml } = require("../lib/dashboard");

function makeSamplePngDataUrl() {
  const bytes = Buffer.concat([PNG_MAGIC, Buffer.from("TEST_QR_PNG_DATA")]);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

function makeQrPngBuffer(text, { invert = false } = {}) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(text);
  qr.make();

  const border = 4;
  const scale = 8;
  const modules = qr.getModuleCount();
  const size = (modules + border * 2) * scale;
  const png = new PNG({ width: size, height: size });

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const moduleX = Math.floor(x / scale) - border;
      const moduleY = Math.floor(y / scale) - border;
      const dark = moduleX >= 0 && moduleY >= 0 && moduleX < modules && moduleY < modules
        ? qr.modules[moduleY][moduleX]
        : false;
      const value = invert ? (dark ? 255 : 0) : (dark ? 0 : 255);
      const offset = (y * size + x) * 4;
      png.data[offset] = value;
      png.data[offset + 1] = value;
      png.data[offset + 2] = value;
      png.data[offset + 3] = 255;
    }
  }

  return PNG.sync.write(png);
}

test("server startup never writes the bridge token to console output", () => {
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.equal(
    /X-TTD-Bridge-Token:\s*\$\{[^}]*token[^}]*\}/.test(serverSource),
    false,
    "startup logging must not interpolate the secret bridge token",
  );
  assert.ok(serverSource.includes("Bridge token loaded from local secure configuration."));
});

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
    const qrIntent = "upi://pay?pa=ttd.official%40bank&pn=Tirumala%20Tirupati%20Devasthanams&am=250.00&cu=INR&tr=TTD2600002";
    const qrDataUrl = `data:image/png;base64,${makeQrPngBuffer(qrIntent).toString("base64")}`;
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
    assert.match(String(j1.payCode || ""), /^\d{4}$/, "send-qr response must include a 4-digit customer payCode");
    assert.equal(sentCalls.length, 1);
    assert.equal(sentCalls[0].jid, "919876543210@s.whatsapp.net");
    assert.ok(sentCalls[0].caption.includes("⚡ *PAY NOW — QR #1*"));
    assert.ok(sentCalls[0].caption.includes(`\`ID: ${j1.payCode}\``));
    assert.ok(!sentCalls[0].caption.includes("5677381"), "backend TTD ticketId must never be exposed in customer caption");
    assert.ok(!sentCalls[0].caption.includes("₹250.00"), "total amount must not be printed in caption");
    assert.ok(!sentCalls[0].caption.includes("Pay within:"), "timer line is commented out in QR caption");
    assert.ok(!sentCalls[0].caption.includes("08:57"), "WhatsApp caption timer must subtract 2.5 mins buffer");
    assert.ok(sentCalls[0].caption.includes("👇 *Tap to Pay (UPI):*"));
    assert.ok(sentCalls[0].caption.includes(qrIntent), "the image and the caption must carry the exact same verified QR intent");
    assert.ok(!sentCalls[0].caption.includes("┌"), "must avoid fragile ASCII boxes that wrap on mobile Android");
    assert.ok(!sentCalls[0].caption.includes("│"), "must avoid right-edge borders that misalign on proportional mobile fonts");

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

    // 7. Logs never expose token, base64 QR data, or full phone number, while including banner name label
    const allLogText = logs.join("\n");
    assert.ok(!allLogText.includes(token));
    assert.ok(!allLogText.includes("9876543210"));
    assert.ok(!allLogText.includes("TEST_QR_PNG_DATA"));
    assert.ok(allLogText.includes("••••3210"));
    assert.ok(allLogText.includes("••••3210 (TARUN SHETTY'S PAYMENT)"));
  } finally {
    await bridge.close();
  }
});

test("concurrent identical dedupKey requests reserve before async socket state and send exactly once", async () => {
  const token = "reservation-barrier-token-1234567890";
  let socketStateCalls = 0;
  let sendCalls = 0;
  let releaseSocketState;
  const socketStateBarrier = new Promise((resolve) => {
    releaseSocketState = resolve;
  });
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    sendTimeoutMs: 250,
    getSocketState: async () => {
      socketStateCalls += 1;
      await socketStateBarrier;
      return { connected: true, selfPhoneMasked: "••••0001" };
    },
    sendImageFn: async () => {
      sendCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { messageId: "msg-reserved-once" };
    },
    logger: { log() {}, warn() {} },
  });
  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const qrDataUrl = makeSamplePngDataUrl();
  const post = () =>
    fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        dedupKey: "barrier-controlled-same-key",
        qrDataUrl,
      }),
    });

  try {
    const firstRequest = post();
    const concurrentRequest = post();
    await new Promise((resolve) => setTimeout(resolve, 25));
    releaseSocketState();
    const responses = await Promise.all([firstRequest, concurrentRequest]);
    const bodies = await Promise.all(responses.map((response) => response.json()));

    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    assert.deepEqual(
      bodies.map((body) => body.duplicate).sort((a, b) => Number(a) - Number(b)),
      [false, true],
    );
    assert.equal(socketStateCalls, 1, "the concurrent duplicate must wait on the reservation before reading socket state");
    assert.equal(sendCalls, 1, "identical requests crossing the socket-state barrier must invoke one underlying send");
  } finally {
    releaseSocketState();
    await bridge.close();
  }
});

test("decodePngDataUrl enforces PNG size and header signature", () => {
  assert.throws(() => decodePngDataUrl("data:image/png;base64,Tm90QVBORw=="), /buffer size/);
  const fakePng = Buffer.from("NotAPNGPayloadHeader1234").toString("base64");
  assert.throws(() => decodePngDataUrl(`data:image/png;base64,${fakePng}`), /PNG header/);
});

test("verified UPI link is accepted only when it is a standard pay intent with the QR's exact amount", () => {
  const intent = "upi://pay?pa=ttd.official%40bank&pn=Tirumala%20Tirupati%20Devasthanams&am=600.00&cu=INR&tr=TTD2600001";
  const qrPng = makeQrPngBuffer(intent);
  assert.equal(parseInrMinorUnits("₹600.00"), 60000);
  assert.equal(validateVerifiedUpiPayUrl(intent, "₹600.00"), intent);
  assert.equal(validateVerifiedUpiPayUrl(intent, "₹300.00"), null, "amount mismatch must fail closed");
  assert.equal(validateVerifiedUpiPayUrl(intent.replace("upi://pay", "https://pay.example"), "₹600.00"), null);
  assert.equal(validateVerifiedUpiPayUrl(intent.replace("tr=TTD2600001", ""), "₹600.00"), null);
  assert.equal(extractVerifiedUpiPayUrlFromPng(qrPng, "₹600.00"), intent, "the caption link must be recovered from the same sent QR PNG");
  assert.equal(extractVerifiedUpiPayUrlFromPng(qrPng, "₹300.00"), null, "a QR amount mismatch must not add a link");
  assert.equal(extractVerifiedUpiPayUrlFromPng(Buffer.concat([PNG_MAGIC, Buffer.from("not a real QR")]), "₹600.00"), null);

  const caption = buildCaption({ amountText: "₹600.00", verifiedUpiPayUrl: intent });
  assert.ok(caption.includes(intent), "only a verified exact intent is added to WhatsApp caption");
  assert.ok(caption.includes("Tap to Pay (UPI):"));
  assert.ok(caption.endsWith(intent), "verified UPI link must sit cleanly at the end outside fences");

  const longCaption = buildCaption({
    contactPerson: "A".repeat(80),
    amountText: "₹600.00",
    timerText: "Approve payment within 09:59 mins",
    paymentDetails: {
      serviceLabel: "S".repeat(80),
      dateLabel: "D".repeat(40),
      slotLabel: "L".repeat(40),
      ticketId: "T".repeat(40),
      pilgrimCount: 6,
      pilgrimNames: "P".repeat(140),
      addonsText: "A".repeat(60),
    },
    verifiedUpiPayUrl: intent,
  });
  assert.ok(longCaption.length <= 1024, "caption must stay within WhatsApp's safe caption budget");
  assert.ok(longCaption.endsWith(intent), "caption truncation must never split or drop the verified UPI link");
});

test("createMemoryCacheStore supports Baileys CacheStore API with TTL and bounded LRU eviction", async () => {
  const store = createMemoryCacheStore({ ttlMs: 120, maxEntries: 2 });
  store.set("k1", 1);
  store.set("k2", 2);
  // Touch k1 so k2 becomes least-recently-used without extending k1 expiry
  assert.equal(store.get("k1"), 1);
  store.set("k3", 3);
  assert.equal(store.get("k2"), undefined, "least-recently-used key k2 must be evicted");
  assert.equal(store.get("k1"), 1);
  assert.equal(store.get("k3"), 3);
  store.del("k1");
  assert.equal(store.get("k1"), undefined);
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(store.get("k3"), undefined);
  store.set("k4", 4);
  store.flushAll();
  assert.equal(store.get("k4"), undefined);
});

test("createSentMessageStore returns cached proto message across JID variants for Baileys retries", async () => {
  const sentStore = createSentMessageStore({ ttlMs: 1000, maxEntries: 5 });
  const fakeKey = { id: "BAE5-MSG-001", remoteJid: "917026994673@s.whatsapp.net", fromMe: true };
  const fakeMessage = { imageMessage: { mimetype: "image/png", caption: "Payment QR" } };
  assert.equal(sentStore.remember({ key: fakeKey, message: fakeMessage }), true);
  assert.deepEqual(
    await sentStore.getMessage({ id: "BAE5-MSG-001", remoteJid: "12345@lid", fromMe: true }),
    fakeMessage,
  );
  assert.deepEqual(sentStore.getFullMessage("BAE5-MSG-001"), { key: fakeKey, message: fakeMessage });
  assert.equal(sentStore.getFullMessage("UNKNOWN-ID"), null);
  assert.equal(await sentStore.getMessage({ id: "UNKNOWN-ID" }), undefined);
});

test("createJidResolver caches verified JIDs per account and never caches transient errors or unregistered numbers", async () => {
  let account = "919900001111";
  let lookupCalls = 0;
  let mode = "transient-error";
  const warnings = [];
  const resolver = createJidResolver({
    ttlMs: 160,
    maxEntries: 5,
    lookupTimeoutMs: 50,
    getAccountKey: () => account,
    logger: { warn: (m) => warnings.push(String(m)) },
  });

  const lookupFn = async (num) => {
    lookupCalls += 1;
    if (mode === "transient-error") throw new Error("Socket busy");
    if (mode === "hang") return new Promise(() => {});
    if (mode === "empty") return [];
    if (mode === "unregistered") return [{ exists: false, jid: `${num}@s.whatsapp.net` }];
    return [{ exists: true, jid: `${num}@s.whatsapp.net` }];
  };

  // 1. Transient error never caches confirmed validity -> second call still performs lookup
  const rErr = await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(rErr.verified, false);
  assert.equal(rErr.cached, false);
  assert.equal(warnings.length, 1);

  mode = "hang";
  const rTimeout = await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(rTimeout.verified, false);
  assert.equal(rTimeout.cached, false);
  assert.equal(lookupCalls, 2);

  mode = "empty";
  const rEmpty = await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(rEmpty.verified, false);
  assert.equal(lookupCalls, 3);

  // 2. Unregistered number throws cleanly without caching
  mode = "unregistered";
  await assert.rejects(
    () => resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net"),
    /not registered/,
  );
  assert.equal(lookupCalls, 4);

  // 3. Confirmed exists:true caches JID and eliminates duplicate lookups
  mode = "valid";
  const rOk1 = await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  const rOk2 = await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(rOk1.verified, true);
  assert.equal(rOk1.cached, false);
  assert.equal(rOk2.verified, true);
  assert.equal(rOk2.cached, true);
  assert.equal(lookupCalls, 5);

  // 4. Switching linked account forces fresh lookup
  account = "919900002222";
  const rAcct = await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(rAcct.cached, false);
  assert.equal(lookupCalls, 6);

  // 5. Invalidate & TTL expiry trigger fresh lookup
  resolver.invalidate("919876543210");
  await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(lookupCalls, 7);
  await new Promise((r) => setTimeout(r, 180));
  await resolver.resolve("919876543210", lookupFn, "919876543210@s.whatsapp.net");
  assert.equal(lookupCalls, 8);
});

test("classifyDisconnectReason and computeReconnectDelayMs separate terminal stops from transient backoff", () => {
  const enumMock = {
    loggedOut: 401,
    forbidden: 403,
    multideviceMismatch: 411,
    connectionReplaced: 440,
    badSession: 500,
    restartRequired: 515,
    connectionClosed: 428,
  };
  assert.equal(classifyDisconnectReason(401, enumMock).shouldReconnect, false);
  assert.equal(classifyDisconnectReason(401, enumMock).clearJidCache, true);
  assert.equal(classifyDisconnectReason(440, enumMock).shouldReconnect, false);
  assert.equal(classifyDisconnectReason(403, enumMock).shouldReconnect, false);
  assert.equal(classifyDisconnectReason(515, enumMock).shouldReconnect, true);
  assert.equal(classifyDisconnectReason(428, enumMock).shouldReconnect, true);

  assert.equal(computeReconnectDelayMs(0, { baseMs: 1000, maxMs: 10000, jitterMs: 0 }), 1000);
  assert.equal(computeReconnectDelayMs(2, { baseMs: 1000, maxMs: 10000, jitterMs: 0 }), 4000);
  assert.equal(computeReconnectDelayMs(8, { baseMs: 1000, maxMs: 10000, jitterMs: 0 }), 10000);
});

test("sequential queue enforces operational pacing, non-overlapping timed-out sends, ambiguous dedup, and queue cap", async () => {
  const token = "queue-pacing-token-1234567890abcd";
  const events = [];
  let active = 0;
  let maxActive = 0;

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    minSendIntervalMs: 45,
    maxQueueDepth: 2,
    sendTimeoutMs: 150,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••0001" }),
    sendImageFn: async (payload) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const startAt = Date.now();
      events.push({ type: "start", key: payload.contactPerson, at: startAt });
      let workMs = 10;
      if (payload.contactPerson === "Slow") workMs = 260;
      else if (payload.contactPerson === "Cap1") workMs = 55;
      await new Promise((r) => setTimeout(r, workMs));
      const endAt = Date.now();
      events.push({ type: "end", key: payload.contactPerson, at: endAt });
      active -= 1;
      return { messageId: `msg-${payload.contactPerson}` };
    },
    logger: { log() {}, warn() {} },
  });

  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const qrDataUrl = makeSamplePngDataUrl();
  const postQr = (contactPerson, dedupKey) =>
    fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210", contactPerson, dedupKey, qrDataUrl }),
    });

  try {
    // 1. Two paced quick sends run strictly sequentially with >= minSendIntervalMs gap
    const [p1, p2] = await Promise.all([postQr("Fast1", "k-fast-1"), postQr("Fast2", "k-fast-2")]);
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);
    assert.equal(maxActive, 1);
    const fast1End = events.find((e) => e.type === "end" && e.key === "Fast1").at;
    const fast2Start = events.find((e) => e.type === "start" && e.key === "Fast2").at;
    assert.ok(fast2Start - fast1End >= 35, `expected >= ~45ms pacing gap, got ${fast2Start - fast1End}ms`);

    // 2. Queue depth limit rejects excess requests above maxQueueDepth (2) cleanly with 503
    await new Promise((r) => setTimeout(r, 55));
    const q1 = postQr("Cap1", "k-cap-1");
    const q2 = postQr("Cap2", "k-cap-2");
    await new Promise((r) => setTimeout(r, 15));
    const qOverflow = await postQr("CapOverflow", "k-cap-overflow");
    assert.equal(qOverflow.status, 503);
    const [rCap1, rCap2] = await Promise.all([q1, q2]);
    assert.equal(rCap1.status, 200);
    assert.equal(rCap2.status, 200);

    // 3. Timed-out slow send returns 504 at 150ms, keeps dedupKey active while finishing at ~260ms,
    // and blocks another queued send from overlapping it on the socket
    await new Promise((r) => setTimeout(r, 55));
    const slowRes = await postQr("Slow", "k-slow");
    assert.equal(slowRes.status, 504);

    // Wait 55ms (~205ms elapsed; Slow still has ~55ms remaining) before retry + queued send
    await new Promise((r) => setTimeout(r, 55));
    const [retrySlowRes, afterSlowRes] = await Promise.all([
      postQr("Slow", "k-slow"),
      postQr("AfterSlow", "k-after-slow"),
    ]);
    assert.equal(retrySlowRes.status, 200);
    assert.equal((await retrySlowRes.json()).duplicate, true);
    assert.equal(afterSlowRes.status, 200);

    // Post-completion retry with same dedupKey also returns duplicate: true
    const afterCompletionRetry = await postQr("Slow", "k-slow");
    assert.equal(afterCompletionRetry.status, 200);
    assert.equal((await afterCompletionRetry.json()).duplicate, true);

    const slowStarts = events.filter((e) => e.type === "start" && e.key === "Slow");
    assert.equal(slowStarts.length, 1, "timed-out slow dedupKey must never start twice");
    const slowEnd = events.find((e) => e.type === "end" && e.key === "Slow").at;
    const afterStart = events.find((e) => e.type === "start" && e.key === "AfterSlow").at;
    assert.ok(afterStart >= slowEnd, "timed-out still-running send must never overlap next queued send");
    assert.equal(maxActive, 1);
  } finally {
    await bridge.close();
  }
});

test("bridge waitForConnectionFn recovers brief disconnects and rejects untrusted Host/Origin with 403", async () => {
  const token = "security-disconnect-token-1234567890";
  let connected = false;
  let sendCount = 0;

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    getSocketState: () => ({ connected, selfPhoneMasked: connected ? "••••1111" : "" }),
    waitForConnectionFn: async () => {
      if (connected) return true;
      await new Promise((r) => setTimeout(r, 35));
      return connected;
    },
    sendImageFn: async () => {
      sendCount += 1;
      return { messageId: `msg-${sendCount}` };
    },
    logger: { log() {}, warn() {} },
  });

  const addr = await bridge.listen();
  const qrDataUrl = makeSamplePngDataUrl();
  try {
    // 1. Untrusted browser Origin rejected with 403
    const badOrigin = await fetch(`http://127.0.0.1:${addr.port}/send-qr`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example.com",
        "Content-Type": "application/json",
        "X-TTD-Bridge-Token": token,
      },
      body: JSON.stringify({}),
    });
    assert.equal(badOrigin.status, 403);

    // 2. DNS-rebinding Host header rejected with 403 via raw http.request
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: addr.port,
          path: "/health",
          method: "GET",
          headers: {
            Host: "attacker.example.com:3847",
            "X-TTD-Bridge-Token": token,
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(badHostStatus, 403);

    // 3. Allowed Chrome extension Origin succeeds cleanly
    connected = true;
    const extHealth = await fetch(`http://127.0.0.1:${addr.port}/health`, {
      headers: {
        Origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "X-TTD-Bridge-Token": token,
      },
    });
    assert.equal(extHealth.status, 200);
    assert.equal(
      extHealth.headers.get("access-control-allow-origin"),
      "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );

    // 4. Stays disconnected through grace wait -> 503 without calling sendImageFn
    connected = false;
    const resOffline = await fetch(`http://127.0.0.1:${addr.port}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "k-offline", qrDataUrl }),
    });
    assert.equal(resOffline.status, 503);
    assert.equal(sendCount, 0);

    // 5. Reconnects during grace wait -> sends cleanly on same request
    setTimeout(() => {
      connected = true;
    }, 15);
    const resRecovered = await fetch(`http://127.0.0.1:${addr.port}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "k-recovered", qrDataUrl }),
    });
    assert.equal(resRecovered.status, 200);
    assert.equal(sendCount, 1);
  } finally {
    await bridge.close();
  }
});

test("syncExtensionBridgeConfig writes local extension config cleanly and createBridgeServer supports live token updates", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-wa-sync-"));
  const bridgeDir = path.join(tmpRoot, "ttd-whatsapp-bridge");
  const extDir = path.join(tmpRoot, "ttd-fast-book-copy");
  const nonTtdDir = path.join(tmpRoot, "other-ext");
  fs.mkdirSync(bridgeDir, { recursive: true });
  fs.mkdirSync(extDir, { recursive: true });
  fs.mkdirSync(nonTtdDir, { recursive: true });
  fs.writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify({ name: "TTD Fast-Book V2 (API)" }));
  fs.writeFileSync(path.join(nonTtdDir, "manifest.json"), JSON.stringify({ name: "Unrelated Extension" }));

  try {
    let activeToken = loadOrCreateToken(bridgeDir);
    const firstSync = syncExtensionBridgeConfig({
      baseDir: bridgeDir,
      bridgeUrl: "http://127.0.0.1:3847",
      bridgeToken: activeToken,
    });
    assert.equal(firstSync.writtenPaths.length, 1);
    assert.equal(firstSync.writtenPaths[0], path.join(extDir, "wa-bridge.local.json"));
    assert.equal(fs.existsSync(path.join(nonTtdDir, "wa-bridge.local.json")), false);

    const parsed1 = JSON.parse(fs.readFileSync(firstSync.writtenPaths[0], "utf8"));
    assert.equal(parsed1.bridgeUrl, "http://127.0.0.1:3847");
    assert.equal(parsed1.bridgeToken, activeToken);

    assert.throws(
      () => syncExtensionBridgeConfig({ baseDir: bridgeDir, bridgeUrl: "https://evil.example.com", bridgeToken: activeToken }),
      /non-loopback/,
    );

    const bridge = createBridgeServer({
      host: "127.0.0.1",
      port: 0,
      expectedToken: () => activeToken,
      getSocketState: () => ({ connected: true, selfPhoneMasked: "••••0001" }),
      sendImageFn: async () => ({ messageId: "m1" }),
      logger: { log() {}, warn() {} },
    });
    const addr = await bridge.listen();
    try {
      const okOld = await fetch(`http://127.0.0.1:${addr.port}/health`, {
        headers: { "X-TTD-Bridge-Token": activeToken },
      });
      assert.equal(okOld.status, 200);

      // Simulate revoked .bridge-token rotated to fresh token + rewritten extension JSON
      const prevToken = activeToken;
      activeToken = "fresh-rotated-bridge-token-9988776655443322";
      syncExtensionBridgeConfig({
        baseDir: bridgeDir,
        bridgeUrl: `http://127.0.0.1:${addr.port}`,
        bridgeToken: activeToken,
      });
      const parsed2 = JSON.parse(fs.readFileSync(path.join(extDir, "wa-bridge.local.json"), "utf8"));
      assert.equal(parsed2.bridgeToken, activeToken);

      const staleRes = await fetch(`http://127.0.0.1:${addr.port}/health`, {
        headers: { "X-TTD-Bridge-Token": prevToken },
      });
      assert.equal(staleRes.status, 401);

      const freshRes = await fetch(`http://127.0.0.1:${addr.port}/health`, {
        headers: { "X-TTD-Bridge-Token": activeToken },
      });
      assert.equal(freshRes.status, 200);
    } finally {
      await bridge.close();
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("urgent 17-tab burst keeps queued jobs alive past 504 timeout and reports sent/failed via authenticated /send-status", async () => {
  const token = "urgent-burst-17-token-1234567890ab";
  const sentKeys = [];
  let active = 0;
  let maxActive = 0;

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    minSendIntervalMs: 5,
    maxQueueDepth: 20,
    sendTimeoutMs: 45,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••0001" }),
    sendImageFn: async (payload) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 20));
      active -= 1;
      if (payload.dedupKey === "fail-tab-1") {
        throw new Error("Simulated recipient socket error");
      }
      sentKeys.push(payload.dedupKey);
      return { messageId: `msg-${sentKeys.length}` };
    },
    logger: { log() {}, warn() {} },
  });

  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const qrDataUrl = makeSamplePngDataUrl();

  try {
    // 1. Auth & validation guards on GET /send-status
    const unauthStatus = await fetch(`${baseUrl}/send-status?dedupKey=k-1`);
    assert.equal(unauthStatus.status, 401);
    const badKeyStatus = await fetch(`${baseUrl}/send-status`, {
      headers: { "X-TTD-Bridge-Token": token },
    });
    assert.equal(badKeyStatus.status, 400);
    const unknownRes = await fetch(`${baseUrl}/send-status?dedupKey=non-existent`, {
      headers: { "X-TTD-Bridge-Token": token },
    });
    assert.equal(unknownRes.status, 200);
    assert.equal((await unknownRes.json()).status, "unknown");

    // 2. Blast 17 distinct QR sends at once (<1s burst); later ones return 504 at 45ms
    const burstReqs = [];
    for (let i = 1; i <= 17; i += 1) {
      burstReqs.push(
        fetch(`${baseUrl}/send-qr`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
          body: JSON.stringify({
            whatsappNumber: "9876543210",
            contactPerson: `Profile ${i}`,
            dedupKey: `burst-key-${i}`,
            qrDataUrl,
          }),
        }),
      );
    }
    const burstResponses = await Promise.all(burstReqs);
    assert.ok(burstResponses.some((r) => r.status === 200));
    assert.ok(burstResponses.some((r) => r.status === 504));

    // Mid-drain check on last job (pending or sent, never dropped)
    const check17Mid = await fetch(`${baseUrl}/send-status?dedupKey=burst-key-17`, {
      headers: { "X-TTD-Bridge-Token": token },
    });
    const midJson = await check17Mid.json();
    assert.ok(midJson.status === "pending" || midJson.status === "sent");

    // Wait for full 17-item queue to drain (~17 * 25ms = 425ms -> wait 550ms)
    await new Promise((r) => setTimeout(r, 550));
    assert.equal(sentKeys.length, 17, "all 17 queued sends must complete 1-by-1 without keep-alive abort");
    assert.equal(maxActive, 1);

    for (let i = 1; i <= 17; i += 1) {
      const stRes = await fetch(`${baseUrl}/send-status?dedupKey=burst-key-${i}`, {
        headers: { "X-TTD-Bridge-Token": token },
      });
      const stJson = await stRes.json();
      assert.equal(stJson.status, "sent");
      assert.ok(stJson.messageId);
    }

    // 3. Genuine failure surfaces status: "failed" cleanly via /send-status
    const failRes = await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210", contactPerson: "FailTab", dedupKey: "fail-tab-1", qrDataUrl }),
    });
    assert.equal(failRes.status, 502);
    const failStatus = await fetch(`${baseUrl}/send-status?dedupKey=fail-tab-1`, {
      headers: { "X-TTD-Bridge-Token": token },
    });
    const failJson = await failStatus.json();
    assert.equal(failJson.status, "failed");
    assert.ok(failJson.error.includes("Simulated recipient socket error"));
  } finally {
    await bridge.close();
  }
});

test("formatBufferedTimerText subtracts 2.5 minutes for WhatsApp caption only and guards low remaining times", () => {
  assert.equal(formatBufferedTimerText("Approve payment within 09:56 mins"), "Approve payment within 07:26 mins");
  assert.equal(formatBufferedTimerText("Approve payment within 08:57 mins"), "Approve payment within 06:27 mins");
  assert.equal(formatBufferedTimerText("09:56 mins"), "07:26 mins");
  assert.equal(formatBufferedTimerText("Approve payment within 03:00 mins"), "Approve payment within 00:30 mins");
  assert.equal(formatBufferedTimerText("Approve payment within 02:30 mins"), "Approve payment immediately");
  assert.equal(formatBufferedTimerText("Approve payment within 01:15 mins"), "Approve payment immediately");

  const caption = buildCaption({
    contactPerson: "Tarun Shetty",
    amountText: "₹250.00",
    timerText: "Approve payment within 09:56 mins",
  });
  assert.ok(!caption.includes("Pay within:"), "timer line is commented out in QR caption");
  assert.ok(!caption.includes("👤"), "name line is commented out in QR caption");
});

test("booking CSV logger enforces auth, formula escaping, STATUS:SERVICE:ID dedup, route-only paths, and zero PII columns", async () => {
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeCsvCell('-cmd'), "'-cmd");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(CSV_HEADERS.length, 10);
  assert.equal(CSV_HEADERS.join(","), "Recorded At,Status,Service,Booking Ref,Ticket ID,Amount,Txn DateTime,Slot Date,Slot Time,Route Path");

  assert.equal(
    buildBookingDedupKey({ status: "success", service: "Arjitha Seva", bookingRefNo: "AS22092601862293" }),
    "SUCCESS:ARJITHA:AS22092601862293",
  );
  assert.notEqual(
    buildBookingDedupKey({ status: "success", service: "SED", ticketId: "123456" }),
    buildBookingDedupKey({ status: "success", service: "APD", ticketId: "123456" }),
  );
  assert.throws(() => buildBookingDedupKey({ status: "SUCCESS", service: "SED" }), /bookingRefNo or ticketId/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-booking-csv-"));
  const fixedNow = new Date(2026, 11, 4, 17, 15, 0).getTime();
  const loggedMsgs = [];
  const token = "booking-csv-bridge-token-1234567890";

  const createLogger = () =>
    createBookingCsvLogger({
      baseDir: tmpDir,
      nowFn: () => fixedNow,
      logger: { log: (m) => loggedMsgs.push(m), warn: (m) => loggedMsgs.push(m) },
    });

  let bookingLogger = createLogger();
  let bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    sendImageFn: async () => ({ messageId: "unused" }),
    logBookingFn: (entry) => bookingLogger.logBooking(entry),
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Auth + Origin + validation checks
    const noAuth = await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "SUCCESS", service: "SED", bookingRefNo: "IDJ30112621366360" }),
    });
    assert.equal(noAuth.status, 401);

    const badOrigin = await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token, Origin: "https://evil.example" },
      body: JSON.stringify({ status: "SUCCESS", service: "SED", bookingRefNo: "IDJ30112621366360" }),
    });
    assert.equal(badOrigin.status, 403);

    const noId = await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ status: "SUCCESS", service: "SED" }),
    });
    assert.equal(noId.status, 400);

    // Query params stripped + accidental PII keys ignored by validator
    const validated = parseAndValidateBookingLogRequest({
      status: "success",
      service: "Arjitha Seva",
      bookingRefNo: "AS22092601862293",
      ticketId: "5683944",
      routePath: "https://ttdevasthanams.ap.gov.in/arjitha-seva/slot-booking?section=booking-details&authtoken=secret",
      whatsappNumber: "919876543210",
      contactPerson: "Secret Contact",
      pilgrimNames: "Secret Pilgrim",
    });
    assert.equal(validated.routePath, "/arjitha-seva/slot-booking");
    assert.equal("whatsappNumber" in validated, false);
    assert.equal("contactPerson" in validated, false);

    // 2. PENDING followed by reload (dedup) followed by SUCCESS transition
    const postLog = (payload) =>
      fetch(`${baseUrl}/log-booking`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
        body: JSON.stringify(payload),
      });

    const p1 = await postLog({
      status: "PENDING",
      service: "SED",
      bookingRefNo: "IDJ30112621366360",
      ticketId: "118282111",
      amountText: "₹600",
      routePath: "/booking-details?authtoken=MUST_NOT_APPEAR",
    });
    assert.equal(p1.status, 200);
    assert.equal((await p1.json()).duplicate, false);

    const p1Dup = await postLog({
      status: "PENDING",
      service: "SED",
      bookingRefNo: "IDJ30112621366360",
      ticketId: "118282111",
      routePath: "/booking-details",
    });
    assert.equal((await p1Dup.json()).duplicate, true);

    const s1 = await postLog({
      status: "SUCCESS",
      service: "SED",
      bookingRefNo: "IDJ30112621366360",
      ticketId: "118282111",
      amountText: "₹600",
      txnDateTime: "30/11/2026 10:04 am",
      slotDate: "24 Dec 2026",
      slotTime: "02:00 PM",
      routePath: "/booking-details?user_id=999&authtoken=SECRET",
    });
    const s1Json = await s1.json();
    assert.equal(s1Json.duplicate, false);
    assert.equal(s1Json.fileName, "bookings-2026-12-04.csv");

    // Same ticket ID under different service (APD vs SED) is NOT suppressed
    const apd = await postLog({
      status: "SUCCESS",
      service: "Angapradakshinam (APD)",
      ticketId: "118282111",
      amountText: "₹0",
      routePath: "/apd/receipt?ticket_id=118282111",
    });
    assert.equal((await apd.json()).duplicate, false);

    // 3. Survives bridge restart via .booking-log-dedup.json
    await bridge.close();
    bookingLogger = createLogger();
    bridge = createBridgeServer({
      host: "127.0.0.1",
      port: 0,
      expectedToken: token,
      sendImageFn: async () => ({ messageId: "unused" }),
      logBookingFn: (entry) => bookingLogger.logBooking(entry),
      logger: { log() {}, warn() {} },
    });
    const addr2 = await bridge.listen();
    const afterRestart = await fetch(`http://127.0.0.1:${addr2.port}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        status: "SUCCESS",
        service: "SED",
        bookingRefNo: "IDJ30112621366360",
        ticketId: "118282111",
        routePath: "/booking-details",
      }),
    });
    assert.equal((await afterRestart.json()).duplicate, true);

    const csvPath = path.join(tmpDir, "logs", "bookings-2026-12-04.csv");
    const csvContent = fs.readFileSync(csvPath, "utf8");
    assert.ok(csvContent.startsWith("\uFEFFRecorded At,Status,Service,Booking Ref,Ticket ID,Amount,Txn DateTime,Slot Date,Slot Time,Route Path\n"));
    const lines = csvContent.replace(/^\uFEFF/, "").trim().split("\n");
    assert.equal(lines.length, 4, "header + 3 unique events (PENDING SED, SUCCESS SED, SUCCESS APD)");
    assert.ok(!csvContent.includes("MUST_NOT_APPEAR"));
    assert.ok(!csvContent.includes("SECRET"));
    assert.ok(!csvContent.includes("ticket_id="));
    assert.ok(loggedMsgs.every((m) => !m.includes("IDJ30112621366360")), "logs must mask booking refs");
  } finally {
    await bridge.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("stalled sendImageFn times out after sendExecutionTimeoutMs, marks failed, and unblocks queued tabs without auto-resending", async () => {
  const token = "stalled-send-token-1234567890abcdef";
  let hungCalls = 0;
  let nextCalls = 0;
  let unhandledErrors = 0;
  let triggerLateReject = null;
  let resolveHungStarted = null;
  const hungStarted = new Promise((resolve) => {
    resolveHungStarted = resolve;
  });
  const order = [];
  const onUnhandled = () => {
    unhandledErrors += 1;
  };
  process.on("unhandledRejection", onUnhandled);

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    minSendIntervalMs: 5,
    maxQueueDepth: 5,
    sendTimeoutMs: 50,
    sendExecutionTimeoutMs: 110,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••0001" }),
    sendImageFn: async (payload) => {
      if (payload.dedupKey === "k-hung") {
        hungCalls += 1;
        order.push("hung-started");
        resolveHungStarted();
        return new Promise((_, reject) => {
          triggerLateReject = () => {
            order.push("hung-late-rejected");
            reject(new Error("late socket rejection"));
          };
        });
      }
      nextCalls += 1;
      order.push("next-sent");
      return { messageId: "msg-unblocked" };
    },
    logger: { log() {}, warn() {} },
  });

  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const qrDataUrl = makeSamplePngDataUrl();

  try {
    // Post k-hung first and await hungStarted barrier before posting k-next
    const hungReq = fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210", contactPerson: "Tab1", dedupKey: "k-hung", qrDataUrl }),
    });
    await hungStarted;
    const nextReq = fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543211", contactPerson: "Tab2", dedupKey: "k-next", qrDataUrl }),
    });

    const [hungRes, nextRes] = await Promise.all([hungReq, nextReq]);
    assert.equal(hungRes.status, 504);
    assert.equal(nextRes.status, 504);

    // Wait past execution timeout (110ms) BEFORE triggering k-hung's late rejection
    await new Promise((r) => setTimeout(r, 100));

    const hungStatusBeforeReject = await (
      await fetch(`${baseUrl}/send-status?dedupKey=k-hung`, { headers: { "X-TTD-Bridge-Token": token } })
    ).json();
    const nextStatusBeforeReject = await (
      await fetch(`${baseUrl}/send-status?dedupKey=k-next`, { headers: { "X-TTD-Bridge-Token": token } })
    ).json();

    assert.equal(hungCalls, 1, "hung send must never auto-retry");
    assert.equal(hungStatusBeforeReject.status, "failed");
    assert.ok(String(hungStatusBeforeReject.error || "").includes("check WhatsApp"), `got error: ${hungStatusBeforeReject.error}`);
    assert.equal(nextCalls, 1, "queued tab behind hung send must drain before late rejection arrives");
    assert.equal(nextStatusBeforeReject.status, "sent");
    assert.equal(nextStatusBeforeReject.messageId, "msg-unblocked");

    // Now fire k-hung's late rejection and confirm zero unhandledRejection errors
    triggerLateReject();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(order, ["hung-started", "next-sent", "hung-late-rejected"]);
    assert.equal(unhandledErrors, 0, "late rejection after execution deadline must not emit unhandledRejection");

    // Verify sendExecutionTimeoutMs clamps above sendTimeoutMs when configured smaller
    const clampedBridge = createBridgeServer({
      host: "127.0.0.1",
      port: 0,
      expectedToken: token,
      sendTimeoutMs: 60,
      sendExecutionTimeoutMs: 15,
      getSocketState: () => ({ connected: true, selfPhoneMasked: "••••0001" }),
      sendImageFn: () => new Promise(() => {}),
      logger: { log() {}, warn() {} },
    });
    const clampedAddr = await clampedBridge.listen();
    try {
      const clampedRes = await fetch(`http://127.0.0.1:${clampedAddr.port}/send-qr`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
        body: JSON.stringify({ whatsappNumber: "9876543210", contactPerson: "Clamp", dedupKey: "k-clamp", qrDataUrl }),
      });
      assert.equal(clampedRes.status, 504, "clamped execution timeout must never fire before sendTimeoutMs");
      const midStatus = await (
        await fetch(`http://127.0.0.1:${clampedAddr.port}/send-status?dedupKey=k-clamp`, {
          headers: { "X-TTD-Bridge-Token": token },
        })
      ).json();
      assert.equal(midStatus.status, "pending", "at HTTP 504 (60ms), clamped execution (~110ms) must still be pending");
      await new Promise((r) => setTimeout(r, 75));
      const postStatus = await (
        await fetch(`http://127.0.0.1:${clampedAddr.port}/send-status?dedupKey=k-clamp`, {
          headers: { "X-TTD-Bridge-Token": token },
        })
      ).json();
      assert.equal(postStatus.status, "failed", "clamped execution timeout must settle shortly after sendTimeoutMs");
    } finally {
      await clampedBridge.close();
    }
  } finally {
    process.off("unhandledRejection", onUnhandled);
    await bridge.close();
  }
});

test("late ESENDSTALLED success promotes status to sent and suppresses a later same-key retry", async () => {
  const token = "late-success-token-1234567890abcdef";
  let lateCalls = 0;
  let nextCalls = 0;
  let resolveLateSend;
  let markLateStarted;
  const lateStarted = new Promise((resolve) => {
    markLateStarted = resolve;
  });
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    minSendIntervalMs: 5,
    sendTimeoutMs: 40,
    sendExecutionTimeoutMs: 90,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••0001" }),
    sendImageFn: (payload) => {
      if (payload.dedupKey === "k-late-success") {
        lateCalls += 1;
        markLateStarted();
        return new Promise((resolve) => {
          resolveLateSend = resolve;
        });
      }
      nextCalls += 1;
      return Promise.resolve({ messageId: "msg-next-drained" });
    },
    logger: { log() {}, warn() {} },
  });
  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const qrDataUrl = makeSamplePngDataUrl();
  const post = (dedupKey) =>
    fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey, qrDataUrl }),
    });
  const status = (dedupKey) =>
    fetch(`${baseUrl}/send-status?dedupKey=${dedupKey}`, {
      headers: { "X-TTD-Bridge-Token": token },
    }).then((response) => response.json());

  try {
    const lateRequest = post("k-late-success");
    await lateStarted;
    const nextRequest = post("k-next-after-late");
    const [lateResponse, nextResponse] = await Promise.all([lateRequest, nextRequest]);
    assert.equal(lateResponse.status, 504);
    assert.equal(nextResponse.status, 504);

    await new Promise((resolve) => setTimeout(resolve, 70));
    const failedLate = await status("k-late-success");
    const drainedNext = await status("k-next-after-late");
    assert.equal(failedLate.status, "failed", "the execution timeout must still expose failed before late settlement");
    assert.equal(drainedNext.status, "sent", "the next tab must drain without waiting for the uncancellable send");
    assert.equal(lateCalls, 1);
    assert.equal(nextCalls, 1);

    resolveLateSend({ messageId: "msg-late-success" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const promotedLate = await status("k-late-success");
    assert.equal(promotedLate.status, "sent");
    assert.equal(promotedLate.messageId, "msg-late-success");

    const retryResponse = await post("k-late-success");
    const retryBody = await retryResponse.json();
    assert.equal(retryResponse.status, 200);
    assert.equal(retryBody.duplicate, true);
    assert.equal(lateCalls, 1, "late success must prevent a second underlying send for the same key");
    assert.equal(nextCalls, 1);
  } finally {
    resolveLateSend?.({ messageId: "msg-cleanup" });
    await bridge.close();
  }
});

test("reconnect scheduler retries rejected socket attempts with bounded backoff", async () => {
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const helperStart = serverSource.indexOf("function scheduleReconnect(decision) {");
  const helperEnd = serverSource.indexOf("\nasync function startWhatsAppSocket", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, "scheduleReconnect helper must be extractable");

  const timers = [];
  const context = {
    shuttingDown: false,
    terminalDisconnectMessage: "",
    reconnectAttempt: 0,
    reconnectTimer: null,
    computeReconnectDelayMs,
    startWhatsAppSocket: async () => {
      throw new Error("mock reconnect failure");
    },
    setTimeout(fn, ms) {
      const timer = { fn, ms };
      timers.push(timer);
      return timer;
    },
    console: { warn() {}, error() {} },
  };
  vm.createContext(context);
  vm.runInContext(
    `${serverSource.slice(helperStart, helperEnd)}\nthis.scheduleReconnect = scheduleReconnect;`,
    context,
  );

  const decision = { reasonLabel: "transient", baseDelayMs: 1500 };
  assert.equal(context.scheduleReconnect(decision), true);
  assert.equal(timers.length, 1);
  const firstDelay = timers[0].ms;

  timers[0].fn();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(timers.length, 2, "a rejected socket attempt must schedule the next retry");
  assert.ok(timers[1].ms > firstDelay, "retry must use exponential backoff");
  assert.ok(timers[1].ms <= 30000, "retry delay must remain bounded");
  assert.equal(context.scheduleReconnect(decision), false, "a pending retry timer must not be duplicated");

  context.terminalDisconnectMessage = "terminal stop";
  timers[1].fn();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(timers.length, 2, "terminal disconnect must stop further retries");
});

test("/send-status reports live queuePosition, queueDepth, and waitingAhead during queued bursts", async () => {
  const token = "queue-pos-token-1234567890abcdef";
  const gates = new Map();
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    sendTimeoutMs: 40,
    sendExecutionTimeoutMs: 5000,
    getSocketState: () => ({ connected: true, selfPhoneMasked: maskPhone("919900001111") }),
    sendImageFn: ({ dedupKey }) =>
      new Promise((resolve) => {
        gates.set(dedupKey, resolve);
      }),
    logger: { log() {}, warn() {} },
  });
  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = (dedupKey) =>
    fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        dedupKey,
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });

  const status = (dedupKey) =>
    fetch(`${baseUrl}/send-status?dedupKey=${encodeURIComponent(dedupKey)}`, {
      headers: { "X-TTD-Bridge-Token": token },
    }).then((r) => r.json());

  try {
    const p1 = post("q-1");
    await new Promise((r) => setTimeout(r, 10));
    const p2 = post("q-2");
    await new Promise((r) => setTimeout(r, 10));
    const p3 = post("q-3");

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.equal(r1.status, 504);
    assert.equal(r2.status, 504);
    assert.equal(r3.status, 504);
    const b3 = await r3.json();
    assert.equal(b3.queuePosition, 3);
    assert.equal(b3.queueDepth, 3);

    const s1 = await status("q-1");
    const s2 = await status("q-2");
    const s3 = await status("q-3");
    assert.deepEqual(
      { pos: s1.queuePosition, depth: s1.queueDepth, ahead: s1.waitingAhead },
      { pos: 1, depth: 3, ahead: 0 },
    );
    assert.deepEqual(
      { pos: s2.queuePosition, depth: s2.queueDepth, ahead: s2.waitingAhead },
      { pos: 2, depth: 3, ahead: 1 },
    );
    assert.deepEqual(
      { pos: s3.queuePosition, depth: s3.queueDepth, ahead: s3.waitingAhead },
      { pos: 3, depth: 3, ahead: 2 },
    );

    gates.get("q-1")({ messageId: "m1" });
    await new Promise((r) => setTimeout(r, 15));
    const s3After1 = await status("q-3");
    assert.deepEqual(
      { pos: s3After1.queuePosition, depth: s3After1.queueDepth, ahead: s3After1.waitingAhead },
      { pos: 2, depth: 2, ahead: 1 },
    );

    gates.get("q-2")({ messageId: "m2" });
    await new Promise((r) => setTimeout(r, 15));
    gates.get("q-3")({ messageId: "m3" });
    await new Promise((r) => setTimeout(r, 15));

    const done3 = await status("q-3");
    assert.equal(done3.status, "sent");
    assert.equal(done3.messageId, "m3");
  } finally {
    for (const resolve of gates.values()) resolve({ messageId: "cleanup" });
    await bridge.close();
  }
});

test("POST /resolve-jid validates payload, rejects disconnected state, pre-warms JID cache, and reports unregistered recipients", async () => {
  const token = "resolve-jid-token-1234567890abcd";
  let connected = false;
  let lookupCalls = 0;
  const resolver = createJidResolver({ ttlMs: 60000, getAccountKey: () => "acct-prewarm" });

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    getSocketState: () => ({ connected, selfPhoneMasked: maskPhone("919900001111") }),
    sendImageFn: async () => ({ messageId: "ok" }),
    resolveJidFn: async (whatsappNumber) => {
      return resolver.resolve(whatsappNumber, async (num) => {
        lookupCalls += 1;
        if (num === "919111111111") return [{ exists: false }];
        if (num === "919222222222") throw new Error("socket temporarily unavailable");
        if (num === "919333333333") return [];
        return [{ exists: true, jid: `${num}@s.whatsapp.net` }];
      });
    },
    logger: { log() {}, warn() {} },
  });
  const addr = await bridge.listen();
  const url = `http://127.0.0.1:${addr.port}/resolve-jid`;

  try {
    const badCt = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain", "X-TTD-Bridge-Token": token },
      body: "{}",
    });
    assert.equal(badCt.status, 415);

    const badPhone = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "123" }),
    });
    assert.equal(badPhone.status, 400);

    const offlineRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210" }),
    });
    assert.equal(offlineRes.status, 503);

    connected = true;
    const warm1 = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210" }),
    });
    const warmBody1 = await warm1.json();
    assert.equal(warm1.status, 200);
    assert.equal(warmBody1.ok, true);
    assert.equal(warmBody1.prewarmed, true);
    assert.equal(warmBody1.cached, false);
    assert.equal(lookupCalls, 1);

    // Subsequent pre-warm or send hits the warmed JID cache without calling onWhatsApp again
    const warm2 = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9876543210" }),
    });
    const warmBody2 = await warm2.json();
    assert.equal(warm2.status, 200);
    assert.equal(warmBody2.cached, true);
    assert.equal(lookupCalls, 1);

    const unregRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9111111111" }),
    });
    const unregBody = await unregRes.json();
    assert.equal(unregRes.status, 422);
    assert.equal(unregBody.ok, false);
    assert.equal(unregBody.registered, false);

    // Transient lookup failure must return 502 + prewarmed:false (never registered:true)
    const transientRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9222222222" }),
    });
    const transientBody = await transientRes.json();
    assert.equal(transientRes.status, 502);
    assert.equal(transientBody.ok, false);
    assert.equal(transientBody.prewarmed, false);
    assert.equal(transientBody.registered, undefined);

    // Ambiguous/empty lookup must not falsely claim registered:true
    const ambiguousRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({ whatsappNumber: "9333333333" }),
    });
    const ambiguousBody = await ambiguousRes.json();
    assert.equal(ambiguousRes.status, 200);
    assert.equal(ambiguousBody.ok, true);
    assert.equal(ambiguousBody.prewarmed, false);
    assert.equal(ambiguousBody.registered, undefined);
  } finally {
    await bridge.close();
  }
});

test("persisted sentDedup prevents duplicate sends across bridge restarts without storing plaintext keys or phones", async () => {
  const token = "persist-dedup-token-1234567890ab";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-sent-dedup-"));
  const sentDedupFilePath = path.join(tmpDir, ".sent-qr-dedup.json");
  let fakeNow = 1_700_000_000_000;
  let sends = 0;

  const makeBridge = () =>
    createBridgeServer({
      host: "127.0.0.1",
      port: 0,
      expectedToken: token,
      sentDedupFilePath,
      dedupTtlMs: 15 * 60 * 1000,
      nowFn: () => fakeNow,
      getSocketState: () => ({ connected: true, selfPhoneMasked: maskPhone("919900001111") }),
      sendImageFn: async () => {
        sends += 1;
        return { messageId: `msg-${sends}` };
      },
      logger: { log() {}, warn() {} },
    });

  const bridgeA = makeBridge();
  const addrA = await bridgeA.listen();
  try {
    const res1 = await fetch(`http://127.0.0.1:${addrA.port}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        dedupKey: "qr-pay-restart-9876543210",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(res1.status, 200);
    assert.equal(sends, 1);

    const diskText = fs.readFileSync(sentDedupFilePath, "utf8");
    assert.ok(!diskText.includes("qr-pay-restart"), "persisted dedup file must hash dedupKey");
    assert.ok(!diskText.includes("9876543210"), "persisted dedup file must not contain plaintext phone");
    assert.ok(/[0-9a-f]{64}/i.test(diskText), "persisted dedup file must store SHA-256 hash keys");
  } finally {
    await bridgeA.close();
  }

  // Simulated process restart 5 minutes later -> still deduplicated
  fakeNow += 5 * 60 * 1000;
  const bridgeB = makeBridge();
  const addrB = await bridgeB.listen();
  try {
    const statusAfterRestart = await fetch(
      `http://127.0.0.1:${addrB.port}/send-status?dedupKey=${encodeURIComponent("qr-pay-restart-9876543210")}`,
      { headers: { "X-TTD-Bridge-Token": token } },
    ).then((r) => r.json());
    assert.equal(statusAfterRestart.status, "sent");
    assert.equal(statusAfterRestart.restored, true);

    const dupAfterRestart = await fetch(`http://127.0.0.1:${addrB.port}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        dedupKey: "qr-pay-restart-9876543210",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    }).then((r) => r.json());
    assert.equal(dupAfterRestart.ok, true);
    assert.equal(dupAfterRestart.duplicate, true);
    assert.equal(sends, 1, "restart must prevent duplicate WhatsApp dispatch within 15m TTL");
  } finally {
    await bridgeB.close();
  }

  // Simulated restart after 15m TTL expires -> stale hash evicted cleanly
  fakeNow += 11 * 60 * 1000;
  const bridgeC = makeBridge();
  const addrC = await bridgeC.listen();
  try {
    const freshAfterTtl = await fetch(`http://127.0.0.1:${addrC.port}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        dedupKey: "qr-pay-restart-9876543210",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    }).then((r) => r.json());
    assert.equal(freshAfterTtl.duplicate, false);
    assert.equal(sends, 2);
  } finally {
    await bridgeC.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("failed persistSentDedup cleans up temporary file instead of leaking .tmp files", async () => {
  const token = "tmp-cleanup-token-1234567890abcd";
  const parentDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-tmp-cleanup-"));
  const dirAsFileTarget = path.join(parentDir, "blocked-target");
  fs.mkdirSync(dirAsFileTarget);

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    sentDedupFilePath: dirAsFileTarget,
    getSocketState: () => ({ connected: true, selfPhoneMasked: maskPhone("919900001111") }),
    sendImageFn: async () => ({ messageId: "msg-tmp-1" }),
    logger: { log() {}, warn() {} },
  });
  const addr = await bridge.listen();
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": token },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        dedupKey: "qr-tmp-cleanup-1",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(res.status, 200);
    const entries = fs.readdirSync(parentDir);
    assert.deepEqual(entries, ["blocked-target"], "failed renameSync must unlink its .tmp file cleanly");
  } finally {
    await bridge.close();
    fs.rmSync(parentDir, { recursive: true, force: true });
  }
});

test("standalone local SQL dashboard auto-authenticates loopback session, streams live burst/CSV SSE updates, and never exposes bridge token or raw phones", async () => {
  const masterToken = "master-secret-bridge-token-999988887777";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-dash-test-"));
  const bookingLogger = createBookingCsvLogger({ baseDir: tmpDir, logger: { log() {}, warn() {} } });

  let releaseSend = null;
  let socketConnected = true;
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: socketConnected, selfPhoneMasked: "••••1111" }),
    sendImageFn: () =>
      new Promise((resolve) => {
        releaseSend = resolve;
      }),
    logBookingFn: (entry) => bookingLogger.logBooking(entry),
    getDashboardBookingsFn: (dateStamp) => bookingLogger.readBookings(dateStamp),
    logger: { log() {}, warn() {} },
  });
  const addr = await bridge.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Cross-site access is blocked and unauthenticated /dashboard/data fails closed
    const crossSite = await fetch(`${baseUrl}/dashboard`, {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    assert.equal(crossSite.status, 403);

    const unauthData = await fetch(`${baseUrl}/dashboard/data`);
    assert.equal(unauthData.status, 401);

    // 2. Direct browser GET /dashboard returns standalone SQL-terminal UI with auto-session cookie & token (never masterToken!)
    const dashRes = await fetch(`${baseUrl}/dashboard`);
    assert.equal(dashRes.status, 200);
    const setCookie = String(dashRes.headers.get("set-cookie") || "");
    assert.match(setCookie, /ttd_dash=[0-9a-f]{48};.*HttpOnly;.*SameSite=Strict/i);
    const html = await dashRes.text();
    assert.ok(!html.includes(masterToken), "dashboard HTML must NEVER expose the master .bridge-token");
    assert.ok(html.includes("border:1px dashed"), "dashboard UI must match reference 1px dashed blueprint grid styling");
    assert.ok(html.includes("Live QR dispatch queue") && html.includes("qrSummaryBar"));
    assert.ok(html.includes("Daily bookings CSV") && html.includes("csvTableBody") && html.includes("csvSummaryBar"));
    assert.ok(
      html.includes("logDateSeg") &&
      html.includes("qrServiceSeg") &&
      html.includes("qrDateSeg") &&
      html.includes("csvServiceSeg") &&
      html.includes("csvDateSeg"),
      "dashboard UI must render quick-filter button bars for log dates, Sevas, and Darshan dates"
    );
    assert.ok(!html.includes("SELECT ") && !html.includes("ORDER BY"), "dashboard UI must use plain professional status text instead of SQL queries");
    assert.ok(
      !html.includes("qrRunBtn") && !html.includes("csvRunBtn") && !html.includes("refreshBtn") && !html.includes("▶ Run"),
      "dashboard UI must rely on auto-refresh only without manual Run/Refresh buttons"
    );
    assert.ok(
      !html.includes('html[data-theme="console"]') &&
      html.includes('html[data-theme="dark"]') &&
      html.includes('html[data-theme="white"]'),
      "dashboard UI must define Dark and White themes without Console"
    );
    assert.ok(
      html.includes('id="themeToggleBtn"') &&
      html.includes('data-theme-current="dark"') &&
      html.includes("THEME_ORDER = ['dark', 'white']") &&
      !html.includes("data-theme-choice="),
      "dashboard UI must render a single Dark/White theme toggle button"
    );
    const dashTokenMatch = html.match(/"token":"([0-9a-f]{48})"/);
    assert.ok(dashTokenMatch, "dashboard HTML must inject ephemeral read-only session token");
    const dashToken = dashTokenMatch[1];

    // 3. Connect SSE /dashboard/stream using auto-session token and verify live queue -> sent -> dedup -> CSV sync
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/dashboard/stream?dashToken=${dashToken}`, { signal: sseAbort.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";
    const receivedSnapshots = [];

    const readNextSnapshots = async (predicate, timeoutMs = 1500) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (receivedSnapshots.some(predicate)) return receivedSnapshots.find(predicate);
        const readPromise = reader.read();
        const race = await Promise.race([
          readPromise,
          new Promise((r) => setTimeout(() => r({ timeout: true }), Math.max(20, deadline - Date.now()))),
        ]);
        if (race.timeout) break;
        if (race.done) break;
        sseBuffer += decoder.decode(race.value, { stream: true });
        let sepIdx;
        while ((sepIdx = sseBuffer.indexOf("\n\n")) >= 0) {
          const chunk = sseBuffer.slice(0, sepIdx);
          sseBuffer = sseBuffer.slice(sepIdx + 2);
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (dataLine) {
            receivedSnapshots.push(JSON.parse(dataLine.slice(6)));
          }
        }
      }
      return receivedSnapshots.find(predicate) || null;
    };

    const initialSnap = await readNextSnapshots((s) => s.ok === true);
    assert.ok(initialSnap, "SSE stream must emit initial snapshot immediately");
    assert.equal(initialSnap.socket.connected, true);

    // Enqueue slow QR job -> ACTIVE snapshot streamed over SSE cleanly
    const sendPromise = fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun Shetty",
        amountText: "₹600",
        dedupKey: "dash-live-1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "881122", slotLabel: "16:00" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });

    const activeSnap = await readNextSnapshots((s) => s.recentQr?.[0]?.status === "ACTIVE");
    assert.ok(activeSnap, "SSE must stream ACTIVE queue state immediately");
    assert.equal(activeSnap.stats.queuedCount, 1);
    assert.equal(activeSnap.recentQr[0].recipientLabel, "+91 98765 43210 (Tarun Shetty)");
    assert.ok(!activeSnap.recentQr[0].recipientLabel.includes("PAYMENT"), "dashboard recipient label must show clean name without 'S PAYMENT");

    releaseSend({ messageId: "wamid-dash-1" });
    await sendPromise;

    const sentSnap = await readNextSnapshots((s) => s.recentQr?.[0]?.status === "SENT");
    assert.ok(sentSnap, "SSE must stream settled SENT state cleanly");
    assert.equal(sentSnap.stats.sentTotal, 1);
    assert.equal(sentSnap.recentQr[0].messageId, "wamid-dash-1");

    // Log settled CSV booking -> SSE immediately includes new CSV row cleanly
    const logRes = await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        status: "SUCCESS",
        service: "Special Entry Darshan",
        bookingRefNo: "IDJ778899",
        ticketId: "881122",
        amountText: "₹600",
        slotDate: "20 Dec 2026",
        slotTime: "04:00 PM",
        routePath: "/booking-details",
      }),
    });
    assert.equal(logRes.status, 200);

    const csvSnap = await readNextSnapshots((s) => s.bookings?.rows?.some((r) => r.bookingRefNo === "IDJ778899"));
    assert.ok(csvSnap, "SSE must stream newly logged CSV row in real time");
    assert.equal(csvSnap.bookings.rows[0].status, "SUCCESS");

    // /dashboard/data & /dashboard/csv work via cookie or header cleanly
    const dataRes = await fetch(`${baseUrl}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.equal(dataRes.ok, true);
    assert.equal(dataRes.bookings.rows[0].bookingRefNo, "IDJ778899");

    const csvDownload = await fetch(`${baseUrl}/dashboard/csv`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    });
    assert.equal(csvDownload.status, 200);
    assert.match(String(csvDownload.headers.get("content-type") || ""), /text\/csv/i);
    const csvText = await csvDownload.text();
    assert.ok(csvText.includes("IDJ778899"));

    sseAbort.abort();
  } finally {
    await bridge.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("daily QR dispatch history and counters persist across bridge restarts with interrupted-job recovery, multi-date lookup, and midnight rollover", async () => {
  const masterToken = "master-qr-persist-token-123456789012";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-qr-persist-"));
  let currentNowMs = new Date(2026, 11, 13, 21, 30, 0).getTime();
  const bookingLogger = createBookingCsvLogger({
    baseDir: tmpDir,
    nowFn: () => currentNowMs,
    logger: { log() {}, warn() {} },
  });

  const bridge1 = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1111" }),
    qrHistoryDir: bookingLogger.logsDir,
    nowFn: () => currentNowMs,
    logBookingFn: (entry) => bookingLogger.logBooking(entry),
    getDashboardBookingsFn: (dateStamp) => bookingLogger.readBookings(dateStamp),
    sendImageFn: async ({ dedupKey }) => {
      if (dedupKey === "qr-fail-1") {
        throw new Error("Simulated send error");
      }
      return { messageId: `wamid-${dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });
  const addr1 = await bridge1.listen();
  const baseUrl1 = `http://127.0.0.1:${addr1.port}`;

  try {
    const r1 = await fetch(`${baseUrl1}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun Shetty",
        amountText: "₹600",
        dedupKey: "qr-ok-1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "1001" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(r1.status, 200);

    // Repeat click -> blocked duplicate counter saved
    const rDup = await fetch(`${baseUrl1}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun Shetty",
        amountText: "₹600",
        dedupKey: "qr-ok-1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "1001" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(rDup.status, 200);

    // Failed send -> saved as FAILED
    const rFail = await fetch(`${baseUrl1}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Sita Devi",
        amountText: "₹500",
        dedupKey: "qr-fail-1",
        paymentDetails: { serviceLabel: "Srivari Seva", ticketId: "1002" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(rFail.status, 502);
  } finally {
    await bridge1.close();
  }

  // Verify history file exists with 0600 permissions and simulate an interrupted ACTIVE job from crash
  const day1File = path.join(bookingLogger.logsDir, "qr-history-2026-12-13.json");
  assert.ok(fs.existsSync(day1File), "daily qr-history file must be created on disk");
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(day1File).mode & 0o777, 0o600);
  }
  const diskBeforeRestart = JSON.parse(fs.readFileSync(day1File, "utf8"));
  assert.equal(diskBeforeRestart.sentTotal, 1);
  assert.equal(diskBeforeRestart.failedTotal, 1);
  assert.equal(diskBeforeRestart.dedupTotal, 1);
  assert.equal(diskBeforeRestart.recentQr.length, 2);

  // Inject an interrupted ACTIVE row to simulate Ctrl+C mid-send before Bridge 2 boots
  diskBeforeRestart.recentQr.unshift({
    seq: 9,
    status: "ACTIVE",
    recipientLabel: "+91 98765 43210 (Interrupted User)",
    serviceLabel: "Accommodation",
    dateLabel: "15 Dec 2026",
    slotLabel: "09:00 AM",
    ticketId: "1009",
    amountText: "₹100",
    enqueuedAt: currentNowMs - 1000,
    settledAt: 0,
    durationMs: null,
    messageId: null,
    error: "",
  });
  fs.writeFileSync(day1File, JSON.stringify(diskBeforeRestart, null, 2), { mode: 0o600 });

  // Boot Bridge 2 on the same date -> retains SENT + FAILED + interrupted job recovered cleanly + seq continues > 9
  const bridge2 = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1111" }),
    qrHistoryDir: bookingLogger.logsDir,
    nowFn: () => currentNowMs,
    logBookingFn: (entry) => bookingLogger.logBooking(entry),
    getDashboardBookingsFn: (dateStamp) => bookingLogger.readBookings(dateStamp),
    sendImageFn: async ({ dedupKey }) => ({ messageId: `wamid-${dedupKey}` }),
    logger: { log() {}, warn() {} },
  });
  const addr2 = await bridge2.listen();
  const baseUrl2 = `http://127.0.0.1:${addr2.port}`;

  try {
    const dash2Res = await fetch(`${baseUrl2}/dashboard`);
    const dash2Html = await dash2Res.text();
    const token2 = dash2Html.match(/"token":"([0-9a-f]{48})"/)?.[1];
    assert.ok(token2);

    const restoredSnap = await fetch(`${baseUrl2}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": token2 },
    }).then((r) => r.json());
    assert.equal(restoredSnap.stats.sentTotal, 1);
    assert.equal(restoredSnap.stats.failedTotal, 2);
    assert.equal(restoredSnap.stats.dedupTotal, 1);
    assert.equal(restoredSnap.recentQr.length, 3);
    assert.equal(restoredSnap.recentQr[0].status, "FAILED");
    assert.match(restoredSnap.recentQr[0].error, /restarted/i);

    // Next send continues seq cleanly (> 9)
    const rNext = await fetch(`${baseUrl2}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun Shetty",
        amountText: "₹600",
        dedupKey: "qr-ok-10",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "1010" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(rNext.status, 200);

    // Advance clock across midnight -> new day starts fresh while yesterday remains queryable by date
    currentNowMs = new Date(2026, 11, 14, 0, 5, 0).getTime();
    const rDay2 = await fetch(`${baseUrl2}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Arjun Rao",
        amountText: "₹300",
        dedupKey: "qr-day2-1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "2001" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(rDay2.status, 200);

    const day2Snap = await fetch(`${baseUrl2}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": token2 },
    }).then((r) => r.json());
    assert.equal(day2Snap.bookings.dateStamp, "2026-12-14");
    assert.equal(day2Snap.stats.sentTotal, 1);
    assert.equal(day2Snap.stats.failedTotal, 0);
    assert.equal(day2Snap.recentQr.length, 1);
    assert.equal(day2Snap.recentQr[0].seq, 1);
    assert.ok(day2Snap.bookings.availableDates.includes("2026-12-14"));
    assert.ok(day2Snap.bookings.availableDates.includes("2026-12-13"));

    const day1Archive = await fetch(`${baseUrl2}/dashboard/data?date=2026-12-13`, {
      headers: { "X-TTD-Dashboard-Token": token2 },
    }).then((r) => r.json());
    assert.equal(day1Archive.stats.sentTotal, 2);
    assert.equal(day1Archive.stats.failedTotal, 2);
    assert.equal(day1Archive.stats.dedupTotal, 1);
    assert.equal(day1Archive.recentQr.length, 4);
    assert.equal(day1Archive.recentQr[0].seq, 10);

    const logFiles = fs.readdirSync(bookingLogger.logsDir);
    assert.ok(!logFiles.some((f) => f.endsWith(".tmp")), "no leftover .tmp files in logs dir");
  } finally {
    await bridge2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("dashboard rollup aggregates multi-day revenue/counts, tracks dedupHits/startedAt, and inline scripts parse & classify Virtual Seva cleanly", async () => {
  const { renderDashboardHtml } = require("../lib/dashboard");
  const htmlSample = renderDashboardHtml({
    dashboardToken: "tok-sample-1234",
    initialDateStamp: "2026-12-14",
    host: "127.0.0.1",
    port: 3847,
  });

  // Extract and syntax-check every inline <script> emitted by /dashboard
  const scripts = [...htmlSample.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 2, "dashboard HTML should contain theme bootstrap and app script");
  for (const code of scripts) {
    new vm.Script(code, { filename: "dashboard-inline.js" });
  }
  assert.ok(!htmlSample.includes("new AudioContext") && !htmlSample.includes("Audio("), "sound alert feature must remain excluded");
  assert.ok(htmlSample.includes('data-qr-filter="AWAITING"'), "awaiting filter button must be present");
  assert.ok(htmlSample.includes('id="downloadFilteredCsvBtn"'), "filtered CSV export button must be present");
  assert.ok(htmlSample.includes('id="rollupPanel"'), "multi-day rollup panel must be present");

  // Exercise classifyServiceFamily, parseInrAmount, formatInr, buildOutcomeByTicketMap, escapeCsvCellBrowser inside minimal VM
  const appScript = scripts[1];
  const fnSnippets = appScript.slice(
    appScript.indexOf("function classifyServiceFamily"),
    appScript.indexOf("async function copyTextWithFeedback"),
  );
  const escSnippet = appScript.slice(
    appScript.indexOf("function escapeCsvCellBrowser"),
    appScript.indexOf("function normalizeDarshanDate"),
  );
  const sandbox = {};
  vm.runInNewContext(`${fnSnippets}\n${escSnippet}\nglobalThis.__out = { classifyServiceFamily, formatLocalDateStamp, parseInrAmount, formatInr, buildOutcomeByTicketMap, escapeCsvCellBrowser };`, sandbox);
  const helpers = sandbox.__out;

  assert.equal(helpers.classifyServiceFamily("Virtual Seva", "", "/virtual-seva/booking-details"), "VIRTUAL", "Virtual Seva must not be misclassified as ARJITHA");
  assert.equal(helpers.classifyServiceFamily("Kalyanotsavam", "AS123456", "/arjitha-seva/booking-details"), "ARJITHA");
  assert.equal(helpers.classifyServiceFamily("Sri Padmavathi Ammavari Temple,Tiruchanoor – Slotted Sarva Darshan", "", "/ssdpat/booking-details"), "SPAT");
  assert.equal(helpers.classifyServiceFamily("Sarva Darshanam", "", "/booking-details"), "SSD");
  assert.equal(helpers.classifyServiceFamily("Srivari Hundi", "", "/hundi/booking-details"), "HUNDI");

  assert.equal(helpers.parseInrAmount("₹1,500.50"), 1500.5);
  assert.equal(helpers.parseInrAmount("₹1,23,456.78"), 123456.78);
  assert.equal(helpers.parseInrAmount("₹600"), 600);
  assert.equal(helpers.parseInrAmount("₹1,23"), 0);
  assert.equal(helpers.parseInrAmount("₹12,34"), 0);
  assert.equal(helpers.parseInrAmount("₹1,234,56"), 0);
  assert.equal(helpers.parseInrAmount("USD 100"), 0);
  assert.equal(helpers.parseInrAmount("-₹100"), 0);
  assert.equal(helpers.parseInrAmount("₹1.234"), 0);
  assert.equal(helpers.parseInrAmount(""), 0);
  assert.equal(helpers.formatLocalDateStamp(new Date(2026, 11, 15, 0, 5, 0).getTime()), "2026-12-15");
  assert.equal(helpers.escapeCsvCellBrowser("=CMD()"), "'=CMD()");

  const outcomeMap = helpers.buildOutcomeByTicketMap([
    { ticketId: "T1", status: "PENDING", bookingRefNo: "IDJ1" },
    { ticketId: "T1", status: "SUCCESS", bookingRefNo: "IDJ1" },
    { ticketId: "T2", status: "FAILED", bookingRefNo: "IDJ2" },
  ]);
  assert.equal(outcomeMap.get("T1").status, "SUCCESS", "SUCCESS must take precedence over PENDING");
  assert.equal(outcomeMap.get("T2").status, "FAILED");

  // Bridge integration: startedAt, avgSendDurationMs, dedupHits, and GET /dashboard/rollup across 2 days
  const masterToken = "master-rollup-token-123456789012";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-dash-rollup-"));
  let nowMs = new Date(2026, 11, 13, 14, 0, 0).getTime();
  const bookingLogger = createBookingCsvLogger({
    baseDir: tmpDir,
    nowFn: () => nowMs,
    logger: { log() {}, warn() {} },
  });
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••2222" }),
    qrHistoryDir: bookingLogger.logsDir,
    nowFn: () => nowMs,
    logBookingFn: (entry) => bookingLogger.logBooking(entry),
    getDashboardBookingsFn: (dateStamp) => bookingLogger.readBookings(dateStamp),
    sendImageFn: async ({ dedupKey }) => {
      nowMs += 1200;
      return { messageId: `wamid-${dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const dashHtml = await fetch(`${baseUrl}/dashboard`).then((r) => r.text());
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)?.[1];
    assert.ok(dashToken);

    // Day 1: 1 sent QR + 1 duplicate click + 1 confirmed booking ₹600
    await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        amountText: "₹600",
        dedupKey: "rollup-k1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "9001" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    const dupRes = await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        amountText: "₹600",
        dedupKey: "rollup-k1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "9001" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    }).then((r) => r.json());
    assert.equal(dupRes.duplicate, true);

    await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", bookingRefNo: "IDJ9001", ticketId: "9001", amountText: "₹600" }),
    });

    // Day 2: advance midnight, 1 sent QR + 1 SUCCESS ₹1,000 + 1 FAILED ₹300
    nowMs = new Date(2026, 11, 14, 10, 0, 0).getTime();
    await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543211",
        contactPerson: "Ravi",
        amountText: "₹1000",
        dedupKey: "rollup-k2",
        paymentDetails: { serviceLabel: "Arjitha Seva", ticketId: "9002" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({ status: "SUCCESS", service: "Arjitha Seva", bookingRefNo: "AS9002", ticketId: "9002", amountText: "₹1,000" }),
    });
    await fetch(`${baseUrl}/log-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", bookingRefNo: "IDJ9003", ticketId: "9003", amountText: "₹300" }),
    });

    // Auth guard check on /dashboard/rollup
    const unauthRollup = await fetch(`${baseUrl}/dashboard/rollup`);
    assert.equal(unauthRollup.status, 401);
    const crossSiteRollup = await fetch(`${baseUrl}/dashboard/rollup`, {
      headers: { "X-TTD-Dashboard-Token": dashToken, "Sec-Fetch-Site": "cross-site" },
    });
    assert.equal(crossSiteRollup.status, 403);

    const day2Data = await fetch(`${baseUrl}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.ok(day2Data.stats.avgSendDurationMs >= 1200);
    assert.ok(day2Data.recentQr[0].startedAt > 0);

    const day1Data = await fetch(`${baseUrl}/dashboard/data?date=2026-12-13`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.equal(day1Data.recentQr[0].dedupHits, 1);

    const rollup = await fetch(`${baseUrl}/dashboard/rollup`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.equal(rollup.ok, true);
    assert.equal(rollup.totals.daysCount, 2);
    assert.equal(rollup.totals.qrSent, 2);
    assert.equal(rollup.totals.qrDedup, 1);
    assert.equal(rollup.totals.csvSuccess, 2);
    assert.equal(rollup.totals.csvFailed, 1);
    assert.equal(rollup.totals.confirmedInr, 1600);
    assert.equal(rollup.days[0].dateStamp, "2026-12-14");
    assert.equal(rollup.days[0].confirmedInr, 1000);
    assert.equal(rollup.days[1].dateStamp, "2026-12-13");
    assert.equal(rollup.days[1].confirmedInr, 600);
  } finally {
    await bridge.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("parseSevaMetadata and parsePaymentTimerSeconds extract short codes, temples, and countdown seconds from WhatsApp details", () => {
  assert.deepEqual(parseSevaMetadata("Special Entry Darshan"), {
    serviceCode: "SED",
    sevaTitle: "Special Entry Darshan",
    templeLabel: "",
  });
  assert.deepEqual(parseSevaMetadata("Sri Padmavathi Darshan"), {
    serviceCode: "SPAT",
    sevaTitle: "Sri Padmavathi Darshan",
    templeLabel: "",
  });
  assert.deepEqual(parseSevaMetadata("Kalyanotsavam (Srivari Temple)"), {
    serviceCode: "ARJITHA",
    sevaTitle: "Kalyanotsavam",
    templeLabel: "Srivari Temple",
  });
  assert.deepEqual(parseSevaMetadata("Arjitha Seva — Suprabhatam"), {
    serviceCode: "ARJITHA",
    sevaTitle: "Suprabhatam",
    templeLabel: "",
  });
  assert.deepEqual(parseSevaMetadata("Accommodation (Tirumala)"), {
    serviceCode: "ACCOM",
    sevaTitle: "Accommodation",
    templeLabel: "Tirumala",
  });
  assert.deepEqual(parseSevaMetadata("Angapradakshinam (APD)"), {
    serviceCode: "APD",
    sevaTitle: "Angapradakshinam (APD)",
    templeLabel: "",
  });
  assert.deepEqual(parseSevaMetadata("Special Entry Darshan (Sri PAT)"), {
    serviceCode: "SPAT",
    sevaTitle: "Special Entry Darshan (Sri PAT)",
    templeLabel: "",
  });
  assert.deepEqual(parseSevaMetadata("Float Festival (Srivari Temple)"), {
    serviceCode: "ARJITHA",
    sevaTitle: "Float Festival",
    templeLabel: "Srivari Temple",
  });

  assert.equal(parsePaymentTimerSeconds("Approve payment within 06:12"), 372);
  assert.equal(parsePaymentTimerSeconds("00:00 mins"), 0);
  assert.equal(parsePaymentTimerSeconds("Timer-06:12"), 372);
  assert.equal(formatBufferedTimerText("Timer-06:12"), "Timer-03:42");
  assert.equal(parsePaymentTimerSeconds("14:18:05 then 06:12"), 372);
  assert.equal(formatBufferedTimerText("14:18:05 then 06:12"), "14:18:05 then 03:42");
  assert.equal(parsePaymentTimerSeconds("01:05pm?"), null);
  assert.equal(parsePaymentTimerSeconds("01:05 pm"), null);
  assert.equal(parsePaymentTimerSeconds("abc06:12def"), null);
  assert.equal(parsePaymentTimerSeconds("X06:12"), null);
  assert.equal(parsePaymentTimerSeconds("06:12xyz"), null);
  assert.equal(parsePaymentTimerSeconds("Approve payment within -01:00"), null);
  assert.equal(parsePaymentTimerSeconds("14:18:05"), null);
  assert.equal(parsePaymentTimerSeconds("Approve payment within 01:65"), null);
  assert.equal(parsePaymentTimerSeconds(""), null);
});

test("bridge persists Seva short codes, temple metadata, real paymentExpiresAt timers, and linking QR cleanly for /dashboard", async () => {
  const { renderDashboardHtml } = require("../lib/dashboard");
  const htmlSample = renderDashboardHtml({
    dashboardToken: "tok-seva-timer-1234567890",
    initialDateStamp: "2026-12-14",
    host: "127.0.0.1",
    port: 3847,
  });
  const scripts = [...htmlSample.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 2);
  for (const code of scripts) {
    new vm.Script(code, { filename: "dashboard-inline-seva.js" });
  }
  for (const flag of ["ALL", "INFLIGHT", "SENT", "AWAITING", "PENDING", "EXPIRED", "FAILED", "DEDUP"]) {
    assert.ok(htmlSample.includes(`data-qr-filter="${flag}"`), `missing status pill ${flag}`);
  }
  assert.ok(htmlSample.includes('id="linkingPanel"'), "linking QR panel must be rendered");

  const appScript = scripts[1];
  const fnSnippet = appScript.slice(
    appScript.indexOf("const ACRONYM_PARENS_RE"),
    appScript.indexOf("async function copyTextWithFeedback"),
  );
  const sandbox = {
    document: {
      createElementNS: (_ns, tag) => {
        const attrs = {};
        const children = [];
        return {
          tag,
          attrs,
          children,
          setAttribute: (k, v) => { attrs[k] = v; },
          appendChild: (c) => { children.push(c); },
        };
      },
    },
  };
  vm.runInNewContext(
    `${fnSnippet}\nglobalThis.__dashHelpers = { parseSevaDisplayInfo, formatShortCodeSummary, classifyQrLifecycle, formatCountdownMmSs, renderLinkingQrSvg };`,
    sandbox,
  );
  const dh = sandbox.__dashHelpers;

  const kalyanoInfo = dh.parseSevaDisplayInfo("Kalyanotsavam (Srivari Temple)", "", "", "", "");
  assert.equal(kalyanoInfo.shortCode, "ARJITHA");
  assert.equal(kalyanoInfo.sevaTitle, "Kalyanotsavam");
  assert.equal(kalyanoInfo.templeLabel, "Srivari Temple");

  const now = 1_700_000_000_000;
  const activeLife = dh.classifyQrLifecycle(
    { item: { status: "SENT", paymentExpiresAt: now + 60_000, dedupHits: 2 }, cleanTid: "901", outcome: null },
    now,
  );
  assert.equal(activeLife.isAwaiting, true);
  assert.equal(activeLife.isExpired, false);
  assert.equal(activeLife.hasDedup, true);

  const expiredLife = dh.classifyQrLifecycle(
    { item: { status: "SENT", paymentExpiresAt: now - 1000, dedupHits: 0 }, cleanTid: "901", outcome: null },
    now,
  );
  assert.equal(expiredLife.isAwaiting, false);
  assert.equal(expiredLife.isExpired, true);

  const settledLife = dh.classifyQrLifecycle(
    { item: { status: "SENT", paymentExpiresAt: now - 1000 }, cleanTid: "901", outcome: { status: "SUCCESS", bookingRefNo: "AS901" } },
    now,
  );
  assert.equal(settledLife.isExpired, false);
  assert.equal(dh.formatShortCodeSummary([{ sevaInfo: { shortCode: "SPAT" } }, { sevaInfo: { shortCode: "SED" } }, { sevaInfo: { shortCode: "SPAT" } }]), "SED 1 · SPAT 2");

  const qrSvg = dh.renderLinkingQrSvg({ size: 17, rows: Array(17).fill("1".repeat(17)) });
  assert.equal(qrSvg.tag, "svg");
  assert.equal(qrSvg.children.length, 2);

  // Bridge integration: verify /send-qr stores serviceCode, templeLabel, paymentExpiresAt, and /health never leaks linkingQr
  const masterToken = "master-seva-timer-token-1234567890";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-seva-timer-"));
  let baseNow = new Date(2026, 11, 14, 11, 0, 0).getTime();
  let connectedFlag = false;
  const linkingMatrix = { size: 17, rows: Array(17).fill("10101010101010101") };
  const bookingLogger = createBookingCsvLogger({
    baseDir: tmpDir,
    nowFn: () => baseNow,
    logger: { log() {}, warn() {} },
  });

  const makeBridge = () => createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({
      connected: connectedFlag,
      selfPhoneMasked: connectedFlag ? "••••4406" : "",
      linkingQr: connectedFlag ? null : linkingMatrix,
    }),
    qrHistoryDir: bookingLogger.logsDir,
    nowFn: () => baseNow,
    sendImageFn: async () => ({ messageId: "wamid-seva-1" }),
    logger: { log() {}, warn() {} },
  });

  const bridge1 = makeBridge();
  try {
    const addr1 = await bridge1.listen();
    const url1 = `http://127.0.0.1:${addr1.port}`;
    const dashHtml = await fetch(`${url1}/dashboard`).then((r) => r.text());
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)?.[1];

    // While unlinked: /dashboard/data receives linkingQr, /health stays strict
    const healthRes = await fetch(`${url1}/health`, {
      headers: { "X-TTD-Bridge-Token": masterToken },
    }).then((r) => r.json());
    assert.deepEqual(healthRes, { ok: true, connected: false, selfPhoneMasked: "" });

    const unlinkedDash = await fetch(`${url1}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.deepEqual(unlinkedDash.socket.linkingQr, linkingMatrix);

    // Connect socket -> linkingQr clears and /send-qr extracts Seva + temple + real expiry
    connectedFlag = true;
    await fetch(`${url1}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Arjun",
        amountText: "₹1,000",
        timerText: "Approve payment within 05:30",
        dedupKey: "kalyano-srivari-1",
        paymentDetails: {
          serviceLabel: "Kalyanotsavam (Srivari Temple)",
          ticketId: "90805",
          dateLabel: "26 Dec 2026",
          slotLabel: "06:00 AM",
        },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });

    const liveDash = await fetch(`${url1}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.equal(liveDash.socket.linkingQr, null);
    assert.equal(liveDash.recentQr[0].serviceCode, "ARJITHA");
    assert.equal(liveDash.recentQr[0].sevaName, "Kalyanotsavam");
    assert.equal(liveDash.recentQr[0].templeLabel, "Srivari Temple");
    assert.equal(liveDash.recentQr[0].paymentExpiresAt, baseNow + 330 * 1000);
  } finally {
    await bridge1.close();
  }

  // Restart recovery retains serviceCode, templeLabel, and paymentExpiresAt from disk
  const bridge2 = makeBridge();
  try {
    const addr2 = await bridge2.listen();
    const url2 = `http://127.0.0.1:${addr2.port}`;
    const dashHtml2 = await fetch(`${url2}/dashboard`).then((r) => r.text());
    const dashToken2 = dashHtml2.match(/"token":"([0-9a-f]{48})"/)?.[1];
    const restored = await fetch(`${url2}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashToken2 },
    }).then((r) => r.json());
    assert.equal(restored.recentQr[0].serviceCode, "ARJITHA");
    assert.equal(restored.recentQr[0].templeLabel, "Srivari Temple");
    assert.equal(restored.recentQr[0].paymentExpiresAt, baseNow + 330 * 1000);
  } finally {
    await bridge2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("beginShutdownDrain rejects new /send-qr requests with 503 while letting the active send settle cleanly", async () => {
  const masterToken = "master-drain-token-12345678901234";
  let releaseActiveSend;
  let markStarted;
  const activeStarted = new Promise((resolve) => {
    markStarted = resolve;
  });
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sendImageFn: async () => {
      markStarted();
      await new Promise((resolve) => { releaseActiveSend = resolve; });
      return { messageId: "wamid-drained-1" };
    },
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const inflightPromise = fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        amountText: "₹600",
        dedupKey: "drain-job-1",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await activeStarted;

    const drainPromise = bridge.beginShutdownDrain({ timeoutMs: 2000 });

    const rejectedRes = await fetch(`${baseUrl}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543211",
        contactPerson: "Ravi",
        amountText: "₹600",
        dedupKey: "drain-job-2",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(rejectedRes.status, 503);

    releaseActiveSend();
    const [drainOutcome, okHttp] = await Promise.all([drainPromise, inflightPromise]);
    assert.deepEqual(drainOutcome, { drained: true, remaining: 0 });
    assert.equal(okHttp.status, 200);
    const body = await okHttp.json();
    assert.equal(body.ok, true);
    assert.equal(body.messageId, "wamid-drained-1");
  } finally {
    await bridge.close();
  }
});

test("historical views do not falsely crash live overnight jobs, dedupHits persist across restarts/midnight, and async getSocketState respects shutdown drain", async () => {
  // 1. Overnight active job + dedupHits persisted across midnight & restart
  const masterToken = "master-audit-fixes-token-1234567890";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-audit-fixes-"));
  let nowMs = new Date(2026, 11, 13, 23, 59, 58).getTime();
  let releaseOvernight;
  let overnightStartedResolve;
  const overnightStarted = new Promise((r) => { overnightStartedResolve = r; });

  const makeLogger = () => createBookingCsvLogger({
    baseDir: tmpDir,
    nowFn: () => nowMs,
    logger: { log() {}, warn() {} },
  });

  const bridgeA = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: makeLogger().logsDir,
    nowFn: () => nowMs,
    sendImageFn: async ({ dedupKey }) => {
      if (dedupKey === "overnight-1") {
        overnightStartedResolve();
        await new Promise((r) => { releaseOvernight = r; });
      }
      return { messageId: `wamid-${dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });

  const addrA = await bridgeA.listen();
  const urlA = `http://127.0.0.1:${addrA.port}`;
  const dashHtmlA = await fetch(`${urlA}/dashboard`).then((r) => r.text());
  const dashTokenA = dashHtmlA.match(/"token":"([0-9a-f]{48})"/)?.[1];

  const overnightHttp = fetch(`${urlA}/send-qr`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
    body: JSON.stringify({
      whatsappNumber: "9876543210",
      contactPerson: "Tarun",
      amountText: "₹600",
      dedupKey: "overnight-1",
      paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "7001" },
      qrDataUrl: makeSamplePngDataUrl(),
    }),
  });
  await overnightStarted;

  // Cross midnight while overnight job is still ACTIVE on Day 1
  nowMs = new Date(2026, 11, 14, 0, 0, 2).getTime();
  // Trigger Day 2 history initialization via /dashboard/data?date=2026-12-13
  const day1WhileActive = await fetch(`${urlA}/dashboard/data?date=2026-12-13`, {
    headers: { "X-TTD-Dashboard-Token": dashTokenA },
  }).then((r) => r.json());
  assert.equal(day1WhileActive.recentQr[0].status, "ACTIVE", "live overnight job must NOT be marked FAILED");
  assert.equal(day1WhileActive.stats.failedTotal, 0);

  // Duplicate while in-flight across midnight updates Day 1 record's dedupHits on disk too
  const dupWhileInFlight = fetch(`${urlA}/send-qr`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
    body: JSON.stringify({
      whatsappNumber: "9876543210",
      contactPerson: "Tarun",
      amountText: "₹600",
      dedupKey: "overnight-1",
      qrDataUrl: makeSamplePngDataUrl(),
    }),
  });
  await new Promise((r) => setTimeout(r, 30));

  releaseOvernight();
  const [res1, resDup] = await Promise.all([overnightHttp, dupWhileInFlight]);
  assert.equal(res1.status, 200);
  assert.equal(resDup.status, 200);

  // Seed an older 3-day-old interrupted history file before Bridge B starts on 2026-12-14
  const olderDayFile = path.join(makeLogger().logsDir, "qr-history-2026-12-11.json");
  fs.writeFileSync(
    olderDayFile,
    JSON.stringify({
      dateStamp: "2026-12-11",
      sentTotal: 0,
      failedTotal: 0,
      dedupTotal: 0,
      recentQr: [
        {
          seq: 1,
          status: "ACTIVE",
          recipientLabel: "+91 98765 43210 (Older Crash)",
          serviceLabel: "Special Entry Darshan",
          ticketId: "7000",
          amountText: "₹300",
          enqueuedAt: new Date(2026, 11, 11, 20, 0, 0).getTime(),
          settledAt: 0,
          durationMs: null,
        },
      ],
    }),
    { mode: 0o600 },
  );

  // Close Bridge A and boot Bridge B on Day 2 (2026-12-14)
  await bridgeA.close();
  const bridgeB = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: makeLogger().logsDir,
    nowFn: () => nowMs,
    sendImageFn: async () => ({ messageId: "unused" }),
    logger: { log() {}, warn() {} },
  });

  try {
    const addrB = await bridgeB.listen();
    const urlB = `http://127.0.0.1:${addrB.port}`;
    const dashHtmlB = await fetch(`${urlB}/dashboard`).then((r) => r.text());
    const dashTokenB = dashHtmlB.match(/"token":"([0-9a-f]{48})"/)?.[1];

    // Send another duplicate of yesterday's pre-restart QR after Bridge B restarts
    const postRestartDup = await fetch(`${urlB}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        amountText: "₹600",
        dedupKey: "overnight-1",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    }).then((r) => r.json());
    assert.equal(postRestartDup.duplicate, true);

    const day1AfterRestartDup = await fetch(`${urlB}/dashboard/data?date=2026-12-13`, {
      headers: { "X-TTD-Dashboard-Token": dashTokenB },
    }).then((r) => r.json());
    assert.equal(day1AfterRestartDup.recentQr[0].status, "SENT");
    assert.equal(day1AfterRestartDup.recentQr[0].dedupHits, 2, "both in-flight midnight dup and post-restart dup must persist on archived row");

    const olderRecovered = await fetch(`${urlB}/dashboard/data?date=2026-12-11`, {
      headers: { "X-TTD-Dashboard-Token": dashTokenB },
    }).then((r) => r.json());
    assert.equal(olderRecovered.recentQr[0].status, "FAILED");
    assert.equal(olderRecovered.stats.failedTotal, 1);
    const rollupB = await fetch(`${urlB}/dashboard/rollup`, {
      headers: { "X-TTD-Dashboard-Token": dashTokenB },
    }).then((r) => r.json());
    const dec11Rollup = rollupB.days.find((d) => d.dateStamp === "2026-12-11");
    assert.equal(dec11Rollup.qrFailed, 1, "older recovered archive must match rollup");
  } finally {
    await bridgeB.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. Async getSocketState must re-check isDraining before enqueuing
  let resolveSocketCheck;
  let socketCheckEntered;
  const enteredPromise = new Promise((r) => { socketCheckEntered = r; });
  let sendCalls = 0;
  const asyncBridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => {
      socketCheckEntered();
      return new Promise((r) => { resolveSocketCheck = r; });
    },
    sendImageFn: async () => {
      sendCalls += 1;
      return { messageId: "never" };
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addrAsync = await asyncBridge.listen();
    const urlAsync = `http://127.0.0.1:${addrAsync.port}`;
    const raceHttp = fetch(`${urlAsync}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Tarun",
        amountText: "₹600",
        dedupKey: "async-drain-race",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await enteredPromise;
    const drainOut = await asyncBridge.beginShutdownDrain({ timeoutMs: 200 });
    assert.deepEqual(drainOut, { drained: true, remaining: 0 });
    resolveSocketCheck({ connected: true, selfPhoneMasked: "••••4406" });
    const raceRes = await raceHttp;
    assert.equal(raceRes.status, 503);
    assert.equal(sendCalls, 0);
  } finally {
    await asyncBridge.close();
  }
});

test("createJidResolver persists SHA-256 keyed encrypted cache across restarts with 0600 permissions", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-jid-persist-"));
  const cacheFilePath = path.join(tmpDir, ".jid-cache.json");
  let accountKey = "919900112233";
  let currentNow = 1_700_000_000_000;

  try {
    const resolverA = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 50,
      getAccountKey: () => accountKey,
      cacheFilePath,
      nowFn: () => currentNow,
      logger: { log() {}, warn() {} },
    });

    let lookupCallsA = 0;
    const res1 = await resolverA.resolve("9876543210", async (num) => {
      lookupCallsA += 1;
      return [{ exists: true, jid: `${num}@s.whatsapp.net` }];
    });
    assert.deepEqual(res1, { jid: "9876543210@s.whatsapp.net", cached: false, verified: true });
    assert.equal(lookupCallsA, 1);

    // Inspect disk file: must be mode 0600 and contain ZERO plaintext phone digits or raw JID
    const stat = fs.statSync(cacheFilePath);
    assert.equal(stat.mode & 0o777, 0o600);
    const rawDisk = fs.readFileSync(cacheFilePath, "utf8");
    assert.equal(rawDisk.includes("9876543210"), false, "plaintext recipient phone must not exist in .jid-cache.json");
    assert.equal(rawDisk.includes("919900112233"), false, "plaintext self phone must not exist in .jid-cache.json");
    assert.equal(rawDisk.includes("@s.whatsapp.net"), false, "raw JID must not exist in .jid-cache.json");

    // Simulate process restart with empty memory store
    const resolverB = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 50,
      getAccountKey: () => accountKey,
      cacheFilePath,
      nowFn: () => currentNow + 5_000,
      logger: { log() {}, warn() {} },
    });

    const res2 = await resolverB.resolve("9876543210", async () => {
      throw new Error("lookupFn should not run on persistent cache hit");
    });
    assert.deepEqual(res2, { jid: "9876543210@s.whatsapp.net", cached: true, verified: true });

    // Switching self WhatsApp account must isolate keys
    accountKey = "918800112233";
    let acct2Lookups = 0;
    const resAcct2 = await resolverB.resolve("9876543210", async () => {
      acct2Lookups += 1;
      return [{ exists: true, jid: "919876543210@s.whatsapp.net" }];
    });
    assert.equal(acct2Lookups, 1);
    assert.equal(resAcct2.cached, false);

    // invalidate removes only that account+recipient entry from disk across restart
    accountKey = "919900112233";
    resolverB.invalidate("9876543210");
    const resolverC = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 50,
      getAccountKey: () => accountKey,
      cacheFilePath,
      nowFn: () => currentNow + 6_000,
      logger: { log() {}, warn() {} },
    });
    let lookupAfterInv = 0;
    await resolverC.resolve("9876543210", async () => {
      lookupAfterInv += 1;
      return [{ exists: true, jid: "919876543210@s.whatsapp.net" }];
    });
    assert.equal(lookupAfterInv, 1);

    // TTL expiration evicts stale cache on next load
    currentNow += 70_000;
    const resolverD = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 50,
      getAccountKey: () => accountKey,
      cacheFilePath,
      nowFn: () => currentNow,
      logger: { log() {}, warn() {} },
    });
    const postExpiry = JSON.parse(fs.readFileSync(cacheFilePath, "utf8"));
    assert.equal(Object.keys(postExpiry.entries || {}).length, 0);

    // clear() empties disk store immediately
    await resolverD.resolve("9876543210", async () => [{ exists: true, jid: "919876543210@s.whatsapp.net" }]);
    assert.equal(Object.keys(JSON.parse(fs.readFileSync(cacheFilePath, "utf8")).entries).length, 1);
    resolverD.clear();
    assert.equal(Object.keys(JSON.parse(fs.readFileSync(cacheFilePath, "utf8")).entries).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("recordMessageDeliveryStatus enforces monotonic receipts and recordCustomerReplySignal stores zero PII/chat text", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-ack-reply-"));
  const masterToken = "token-0123456789abcdef";
  const nowMs = new Date(2026, 11, 14, 15, 30, 0).getTime();
  const logsDir = path.join(tmpDir, "logs");

  const bridgeA = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: logsDir,
    nowFn: () => nowMs,
    sendImageFn: async ({ whatsappNumber }) => {
      if (whatsappNumber === "919876543210") {
        // Simulate early receipt arriving just before send resolves
        bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.early", statusCode: 3 });
        return { messageId: "wamid.early" };
      }
      return { messageId: "wamid.second" };
    },
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridgeA.listen();
    const url = `http://127.0.0.1:${addr.port}`;
    const send = (num, dedupKey) =>
      fetch(`${url}/send-qr`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
        body: JSON.stringify({
          whatsappNumber: num,
          contactPerson: "Buyer",
          amountText: "₹600",
          dedupKey,
          qrDataUrl: makeSamplePngDataUrl(),
        }),
      });

    assert.equal((await send("9876543210", "ack-k1")).status, 200);
    assert.equal((await send("9988776655", "ack-k2")).status, 200);

    // Monotonic receipt progression for second message: 2 -> 4 -> ignore downgrade 3
    assert.deepEqual(bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.second", statusCode: 2 }), {
      updated: true,
      deliveryAck: 2,
      seq: 2,
    });
    assert.deepEqual(bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.second", statusCode: 4 }), {
      updated: true,
      deliveryAck: 4,
      seq: 2,
    });
    assert.deepEqual(bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.second", statusCode: 3 }), {
      updated: false,
      deliveryAck: 4,
    });

    // Stale pre-QR message timestamp must NOT flag a later QR as replied
    const repStale = bridgeA.recordCustomerReplySignal({
      phoneNumbers: ["919988776655@s.whatsapp.net"],
      messageTimestampMs: nowMs - 60_000,
    });
    assert.deepEqual(repStale, { updated: false, count: 0 });

    // Trigger privacy-safe customer reply signal for first buyer only
    const rep1 = bridgeA.recordCustomerReplySignal({
      phoneNumbers: ["919876543210@s.whatsapp.net"],
      messageTimestampMs: nowMs + 500,
    });
    assert.deepEqual(rep1, { updated: true, count: 1 });
    // Second reply is idempotent once flagged
    const repDup = bridgeA.recordCustomerReplySignal({ phoneNumbers: ["9876543210"] });
    assert.deepEqual(repDup, { updated: false, count: 0 });

    const dashHtml = await fetch(`${url}/dashboard`).then((r) => r.text());
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)?.[1];
    const snap = await fetch(`${url}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());

    const row1 = snap.recentQr.find((r) => r.seq === 1);
    const row2 = snap.recentQr.find((r) => r.seq === 2);
    assert.equal(row1.deliveryAck, 3, "early receipt must merge on settle");
    assert.equal(row1.repliedAt, nowMs);
    assert.equal(row2.deliveryAck, 4);
    assert.equal(row2.repliedAt, 0);
    assert.equal("recipientHash" in row1, false, "internal hash must not leak to browser snapshot");
    assert.equal("dedupHash" in row1, false, "internal hash must not leak to browser snapshot");
  } finally {
    await bridgeA.close();
  }

  // Reboot bridge against same logsDir and verify deliveryAck + repliedAt persist
  const bridgeB = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: logsDir,
    nowFn: () => nowMs + 10_000,
    sendImageFn: async () => ({ messageId: "unused" }),
    logger: { log() {}, warn() {} },
  });
  try {
    const addrB = await bridgeB.listen();
    const urlB = `http://127.0.0.1:${addrB.port}`;
    const dashHtmlB = await fetch(`${urlB}/dashboard`).then((r) => r.text());
    const dashTokenB = dashHtmlB.match(/"token":"([0-9a-f]{48})"/)?.[1];
    const snapB = await fetch(`${urlB}/dashboard/data`, {
      headers: { "X-TTD-Dashboard-Token": dashTokenB },
    }).then((r) => r.json());
    const row1 = snapB.recentQr.find((r) => r.seq === 1);
    const row2 = snapB.recentQr.find((r) => r.seq === 2);
    assert.equal(row1.deliveryAck, 3);
    assert.equal(row1.repliedAt, nowMs);
    assert.equal(row2.deliveryAck, 4);
    assert.equal(row2.repliedAt, 0);
  } finally {
    await bridgeB.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("renderDashboardHtml compiles cleanly in vm and updates urgent strip, title count, customer focus, Seva analytics, and EOD summary", async () => {
  const html = renderDashboardHtml({
    dashboardToken: "test-dash-token-0123456789abcdef0123456789abcdef",
    initialDateStamp: "2026-12-14",
    host: "127.0.0.1",
    port: 3847,
  });

  // Security check: zero innerHTML anywhere in dashboard source/output
  assert.equal(html.includes("innerHTML"), false);

  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 2);
  for (let i = 0; i < scripts.length; i += 1) {
    new vm.Script(scripts[i], { filename: `dashboard-script-${i}.js` });
  }

  // Extract element IDs referenced in HTML for lightweight DOM simulation
  const allIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const elementsById = new Map();
  const elementsByAttr = new Map();

  function makeEl(tagName = "div") {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const clsSet = new Set();
    const el = {
      tagName: tagName.toUpperCase(),
      hidden: false,
      disabled: false,
      value: "",
      dataset: {},
      options: children,
      style: {},
      classList: {
        add(c) { if (c) clsSet.add(c); },
        remove(c) { clsSet.delete(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (clsSet.has(c)) clsSet.delete(c);
            else clsSet.add(c);
          } else if (force) clsSet.add(c);
          else clsSet.delete(c);
        },
        contains(c) { return clsSet.has(c); },
      },
      set className(v) {
        clsSet.clear();
        for (const p of String(v || "").split(/\s+/).filter(Boolean)) clsSet.add(p);
      },
      get className() {
        return Array.from(clsSet).join(" ");
      },
      _text: "",
      get textContent() {
        if (children.length > 0 && !this._text) {
          return children.map((c) => c.textContent || "").join("");
        }
        return this._text + children.map((c) => c.textContent || "").join("");
      },
      set textContent(v) {
        children.length = 0;
        this._text = String(v ?? "");
      },
      get children() { return children; },
      appendChild(child) {
        children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (!elementsByAttr.has(k)) elementsByAttr.set(k, new Set());
        elementsByAttr.get(k).add(el);
        if (k === "value") el.value = String(v);
      },
      getAttribute(k) {
        return attrs.has(k) ? attrs.get(k) : null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of listeners.get("click") || []) fn({ target: el, preventDefault() {} });
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (m && ch.getAttribute && ch.getAttribute(m[1]) !== null) {
              if (m[2] === undefined || ch.getAttribute(m[1]) === m[2]) out.push(ch);
            }
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      scrollIntoView() {},
    };
    return el;
  }

  for (const id of allIds) {
    elementsById.set(id, makeEl("div"));
  }
  const attrMatches = [...html.matchAll(/data-(qr-filter|qr-count|wa-filter|wa-count|csv-filter|csv-count|csv-notify|csv-notify-count|theme-current|qr-sort|csv-sort|view-mode)="([^"]+)"/g)];
  for (const m of attrMatches) {
    const el = makeEl("button");
    el.setAttribute(`data-${m[1]}`, m[2]);
  }

  let streamInstance = null;
  let copiedText = "";
  let queuePausedMock = false;
  let statusAutoMock = false;
  const statusJobsMock = [];
  const statusRequests = [];
  const createdIntervals = [];
  const intervalCallbacks = [];
  const createdTimeouts = [];
  const createdBlobs = [];
  const createdNotifications = [];
  const docListeners = new Map();
  const baseNow = Date.now();
  const sampleSnap = {
    ok: true,
    generatedAt: baseNow,
    socket: {
      connected: true,
      selfPhoneMasked: "••••4406",
      terminalError: "",
      linkingQr: null,
      reconnectCount: 1,
      mediaWarmAt: baseNow - 10_000,
      startedAt: baseNow - 125_000,
    },
    stats: {
      queuedCount: 1,
      maxQueueDepth: 20,
      minSendIntervalMs: 350,
      maxSendJitterMs: 750,
      avgSendDurationMs: 900,
      sentDedupCount: 1,
      sentTotal: 2,
      failedTotal: 1,
      dedupTotal: 0,
      queuePaused: false,
      startedAt: baseNow - 125_000,
    },
    queueJobs: [{ jobId: 3, state: "active", queuePosition: 1 }],
    recentQr: [
      {
        seq: 3, status: "SENT", queuePosition: 0,
        recipientLabel: "+91 98765 43210 (Tarun Shetty)",
        serviceLabel: "Kalyanotsavam (Srivari Temple)", serviceCode: "ARJITHA", sevaName: "Kalyanotsavam", templeLabel: "Srivari Temple",
        dateLabel: "24 Dec 2026", slotLabel: "09:00 AM", ticketId: "90810", amountText: "₹1,000",
        timerText: "Approve payment within 01:30", paymentExpiresAt: baseNow + 90_000,
        enqueuedAt: baseNow - 20_000, startedAt: baseNow - 19_000, settledAt: baseNow - 18_100, durationMs: 900,
        dedupHits: 0, deliveryAck: 3, serverAckAt: baseNow - 17_900, deliveredAt: baseNow - 17_500, readAt: 0,
        repliedAt: baseNow - 5_000, messageId: "wamid.1", error: "",
      },
      {
        seq: 2, status: "SENT", queuePosition: 0,
        recipientLabel: "+91 98765 43210 (Tarun Shetty)",
        serviceLabel: "Special Entry Darshan", serviceCode: "SED", sevaName: "Special Entry Darshan", templeLabel: "",
        dateLabel: "24 Dec 2026", slotLabel: "10:00 AM", ticketId: "90809", amountText: "₹600",
        timerText: "Approve payment within 05:00", paymentExpiresAt: baseNow + 240_000,
        enqueuedAt: baseNow - 90_000, startedAt: baseNow - 89_000, settledAt: baseNow - 88_000, durationMs: 1000,
        dedupHits: 0, deliveryAck: 4, serverAckAt: baseNow - 87_800, deliveredAt: baseNow - 87_200, readAt: baseNow - 82_000,
        repliedAt: 0, messageId: "wamid.2", error: "",
      },
      {
        seq: 1, status: "FAILED", queuePosition: 0,
        recipientLabel: "+91 94480 66778 (Raghav)",
        serviceLabel: "Sri Padmavathi Darshan", serviceCode: "SPAT", sevaName: "Sri Padmavathi Darshan", templeLabel: "",
        dateLabel: "25 Dec 2026", slotLabel: "11:00 AM", ticketId: "90808", amountText: "₹300",
        timerText: "", paymentExpiresAt: 0,
        enqueuedAt: baseNow - 120_000, startedAt: baseNow - 119_000, settledAt: baseNow - 118_000, durationMs: 1000,
        dedupHits: 0, deliveryAck: 0, serverAckAt: 0, deliveredAt: 0, readAt: 0, repliedAt: 0,
        messageId: null, error: "Recipient not registered",
      },
    ],
    bookingStatus: {
      autoSend: false,
      recipients: ["90809", "90810"],
      jobs: statusJobsMock,
    },
    bookings: {
      dateStamp: "2026-12-14",
      fileName: "bookings-2026-12-14.csv",
      exists: true,
      availableDates: ["2026-12-14", "2026-12-13"],
      rows: [
        {
          recordedAt: "2026-12-14 14:10:00", status: "SUCCESS", service: "Special Entry Darshan",
          bookingRefNo: "IDJ1412260090809", ticketId: "90809", amountText: "₹600",
          txnDateTime: "2026-12-14 14:09:50", slotDate: "24 Dec 2026", slotTime: "10:00 AM", routePath: "/sed/booking-details",
        },
      ],
    },
  };

  const docEl = makeEl("html");
  const mockDoc = {
    title: "TTD Booking Monitor — SQL Console",
    documentElement: docEl,
    body: makeEl("body"),
    hidden: false,
    activeElement: null,
    getElementById(id) { return elementsById.get(id) || null; },
    createElement(tag) { return makeEl(tag); },
    createElementNS(_ns, tag) { return makeEl(tag); },
    createTextNode(t) { return { textContent: String(t ?? ""), children: [] }; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    querySelectorAll(sel) {
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (!m) return [];
      const set = elementsByAttr.get(m[1]);
      if (!set) return [];
      const list = Array.from(set);
      return m[2] === undefined ? list : list.filter((e) => e.getAttribute(m[1]) === m[2]);
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  const storageMap = new Map();
  class MockNotification {
    constructor(title, opts) {
      createdNotifications.push({ title, ...opts });
    }
    static async requestPermission() {
      MockNotification.permission = "granted";
      return "granted";
    }
  }
  MockNotification.permission = "default";

  const ctx = vm.createContext({
    document: mockDoc,
    window: { location: { href: "" } },
    Notification: MockNotification,
    navigator: { clipboard: { writeText: async (txt) => { copiedText = txt; } } },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => { storageMap.set(k, String(v)); },
    },
    performance: { now: () => 100 },
    URLSearchParams,
    URL: { createObjectURL: () => "blob:1", revokeObjectURL() {} },
    Blob: class {
      constructor(parts) {
        this.parts = parts;
        createdBlobs.push(parts.join(""));
      }
    },
    EventSource: class {
      constructor() { this.readyState = 1; this._l = {}; streamInstance = this; }
      addEventListener(k, fn) { (this._l[k] = this._l[k] || []).push(fn); }
      close() { this.readyState = 2; }
    },
    fetch: async (rawUrl, options = {}) => {
      const u = String(rawUrl || "");
      if (u.startsWith("/dashboard/status-control")) {
        statusAutoMock = !statusAutoMock;
        return { ok: true, json: async () => ({ ok: true, autoSendBookingStatus: statusAutoMock, queuePaused: queuePausedMock, queuedCount: 0 }) };
      }
      if (u.startsWith("/dashboard/send-booking-status")) {
        const body = JSON.parse(options.body || "{}");
        statusRequests.push(body);
        const job = {
          ticketId: body.ticketId,
          outcome: body.status,
          state: "QUEUED",
          sourceDateStamp: body.dateStamp,
          messageId: null,
          deliveryAck: 0,
          dispatchStarted: false,
          retryable: false,
          stalled: false,
          attempt: 1,
        };
        statusJobsMock.splice(0, statusJobsMock.length, job);
        return { ok: true, json: async () => ({ ok: true, duplicate: false, job }) };
      }
      if (u.startsWith("/dashboard/queue-control")) {
        queuePausedMock = !queuePausedMock;
        return { ok: true, json: async () => ({ ok: true, paused: queuePausedMock, queuedCount: 1 }) };
      }
      if (u.startsWith("/dashboard/rollup")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            days: [
              { dateStamp: "2026-12-14", qrSent: 2, qrFailed: 1, qrDedup: 0, csvSuccess: 1, csvFailed: 0, csvPending: 0, csvTotal: 1, confirmedInr: 600 },
              { dateStamp: "2026-12-13", qrSent: 4, qrFailed: 0, qrDedup: 1, csvSuccess: 3, csvFailed: 1, csvPending: 0, csvTotal: 4, confirmedInr: 1800 },
            ],
            totals: { daysCount: 2, qrSent: 6, qrFailed: 1, qrDedup: 1, csvSuccess: 4, csvFailed: 1, csvPending: 0, csvTotal: 5, confirmedInr: 2400 },
          }),
        };
      }
      if (u.startsWith("/dashboard/search")) {
        const q = new URLSearchParams(u.split("?")[1] || "").get("q") || "";
        if (q === "slow") {
          await new Promise((r) => setTimeout(r, 35));
          return {
            ok: true,
            json: async () => ({
              ok: true,
              query: "slow",
              daysScanned: 2,
              qrMatches: [{ dayStamp: "2026-12-13", seq: 77, status: "SENT", recipientLabel: "+91 90000 77777 (Stale)", serviceLabel: "Special Entry Darshan", serviceCode: "SED", dateLabel: "23 Dec 2026", ticketId: "88077", amountText: "₹600" }],
              bookingMatches: [],
            }),
          };
        }
        if (q === "88077") {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              query: "88077",
              daysScanned: 2,
              qrMatches: [{ dayStamp: "2026-12-13", seq: 77, status: "SENT", recipientLabel: "+91 91111 77777 (Day1 Buyer)", serviceLabel: "Special Entry Darshan", serviceCode: "SED", dateLabel: "23 Dec 2026", ticketId: "88077", amountText: "₹600" }],
              bookingMatches: [],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            query: "90809",
            daysScanned: 2,
            qrMatches: [{ dayStamp: "2026-12-14", seq: 2, status: "SENT", recipientLabel: "+91 98765 43210 (Tarun Shetty)", serviceLabel: "Special Entry Darshan", serviceCode: "SED", dateLabel: "24 Dec 2026", ticketId: "90809", amountText: "₹600" }],
            bookingMatches: [{ dayStamp: "2026-12-14", status: "SUCCESS", bookingRefNo: "IDJ1412260090809", ticketId: "90809", service: "Special Entry Darshan", slotDate: "24 Dec 2026", slotTime: "10:00 AM", amountText: "₹600", routePath: "/sed/booking-details" }],
          }),
        };
      }
      if (u.includes("date=2026-12-13")) {
        return {
          ok: true,
          json: async () => ({
            ...sampleSnap,
            stats: { ...sampleSnap.stats, queuePaused: queuePausedMock },
            bookingStatus: { ...sampleSnap.bookingStatus, autoSend: statusAutoMock },
            recentQr: [
              {
                seq: 77, status: "SENT", queuePosition: 0,
                recipientLabel: "+91 91111 77777 (Day1 Buyer)",
                serviceLabel: "Special Entry Darshan", serviceCode: "SED", sevaName: "Special Entry Darshan", templeLabel: "",
                dateLabel: "23 Dec 2026", slotLabel: "08:00 AM", ticketId: "88077", amountText: "₹600",
                timerText: "", paymentExpiresAt: 0,
                enqueuedAt: baseNow - 86_400_000, startedAt: baseNow - 86_399_000, settledAt: baseNow - 86_398_000, durationMs: 850,
                dedupHits: 0, deliveryAck: 3, serverAckAt: baseNow - 86_397_500, deliveredAt: baseNow - 86_397_000, readAt: 0,
                repliedAt: 0, messageId: "wamid.88077", error: "",
              },
            ],
            bookings: { dateStamp: "2026-12-13", fileName: "bookings-2026-12-13.csv", exists: true, availableDates: ["2026-12-14", "2026-12-13"], rows: [] },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          ...sampleSnap,
          stats: { ...sampleSnap.stats, queuePaused: queuePausedMock },
          bookingStatus: { ...sampleSnap.bookingStatus, autoSend: statusAutoMock },
        }),
      };
    },
    AbortController,
    setTimeout: (fn, ms) => {
      const id = setTimeout(fn, ms);
      id.unref?.();
      createdTimeouts.push(id);
      return id;
    },
    clearTimeout,
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      id.unref?.();
      createdIntervals.push(id);
      intervalCallbacks.push({ fn, ms });
      return id;
    },
    clearInterval,
    Date,
    Math,
    Number,
    String,
    Array,
    Map,
    Set,
  });

  try {
    vm.runInContext(scripts[0], ctx);
    vm.runInContext(scripts[1], ctx);

    // Emit live snapshot through mocked SSE
    const listeners = streamInstance._l["snapshot"] || [];
    assert.equal(listeners.length, 1);
    listeners[0]({ data: JSON.stringify(sampleSnap) });

    // 1. Dynamic browser title + Needs Attention panel
    assert.equal(mockDoc.title, "(2 urgent · 1 queued) TTD Booking Monitor");
    assert.equal(elementsById.get("urgentPanel").hidden, false);
    assert.equal(elementsById.get("urgentList").children.length, 2);

    // 2. Reordered QR table (#, service, ticket_id, customer_recipient, status, whatsapp_status, ...) + customer focus
    const qrRows = elementsById.get("qrTableBody").children;
    assert.equal(qrRows.length, 3);
    assert.equal(qrRows[0].children.length, 9, "QR table must render 9 columns including whatsapp_status");
    assert.equal(qrRows[0].children[1].textContent.includes("Kalyanotsavam"), true);
    assert.equal(qrRows[0].children[2].textContent.includes("#90810"), true);
    assert.equal(qrRows[0].children[3].textContent.includes("Tarun Shetty"), true);
    assert.equal(qrRows[0].children[4].textContent.includes("sent"), true);
    const waStatusCell = qrRows[0].children[5];
    const waStatusRow2 = qrRows[1].children[5];
    const timingCell = qrRows[0].children[8];
    assert.equal(waStatusCell.textContent.includes("✓✓ delivered"), true);
    assert.equal(waStatusCell.textContent.includes("💬 replied"), true);
    assert.equal(waStatusCell.children[0].children[0].classList.contains("is-delivered"), true);
    assert.equal(waStatusCell.children[0].children[1].classList.contains("is-replied"), true);
    assert.equal(waStatusRow2.children[0].children[0].classList.contains("is-read"), true);
    assert.equal(timingCell.textContent.includes("✓✓ delivered"), false, "delivery tick must live in dedicated whatsapp_status column");
    assert.equal(qrRows[2].children[5].textContent.includes("not sent"), true);
    assert.equal(qrRows[2].children[5].children[0].children[0].classList.contains("is-failed"), true);
    assert.equal(qrRows[0].textContent.includes("2x"), true);

    assert.equal(html.includes('class="hd-top"') && html.includes('class="hd-top-right"') && html.includes('class="hd-bar"'), true);
    assert.ok(
      html.indexOf('id="themeToggleBtn"') > html.indexOf('class="hd-top"') &&
      html.indexOf('id="themeToggleBtn"') < html.indexOf('class="hd-bar"'),
      "single theme toggle button must live in the top-right header row"
    );
    assert.equal(docEl.getAttribute("data-theme"), "dark");
    assert.equal(elementsById.get("themeToggleLabel").textContent, "theme: dark");
    assert.equal(elementsById.get("themeToggleBtn").getAttribute("data-theme-current"), "dark");
    assert.equal(elementsById.get("csvAutoModeTag").textContent, "notify: manual");
    const initialCsvRows = elementsById.get("csvTableBody").children;
    assert.equal(initialCsvRows[0].children.length, 11, "CSV table must include wa_notify as column 11");
    assert.equal(html.includes("<th>payment_status<small>enum</small></th>"), true);
    assert.equal(initialCsvRows[0].children[2].textContent, "IDJ1412260090809");
    assert.equal(initialCsvRows[0].children[3].textContent, "90809");
    assert.equal(initialCsvRows[0].children[4].textContent, "success");
    assert.equal(initialCsvRows[0].children[10].children[0].classList.contains("mini-btn"), true, "clickable wa_notify button must use mini-btn pill");
    elementsById.get("statusAutoBtn").click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(elementsById.get("statusAutoBtn").textContent, "status auto: on");
    assert.equal(elementsById.get("csvAutoModeTag").textContent, "notify: auto ON");
    initialCsvRows[0].children[10].children[0].click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(statusRequests[0].ticketId, "90809");
    assert.equal(statusRequests[0].status, "SUCCESS");
    assert.equal(statusRequests[0].dateStamp, "2026-12-14");
    assert.equal(elementsById.get("csvTableBody").children[0].children[10].textContent.includes("queued"), true);
    assert.equal(elementsById.get("csvSummaryBar").textContent.includes("Queued status msg for #90809"), true);
    const csvNotifySentBtn = mockDoc.querySelector('[data-csv-notify="SENT"]');
    const csvNotifyActionBtn = mockDoc.querySelector('[data-csv-notify="ACTION"]');
    const csvNotifyAllBtn = mockDoc.querySelector('[data-csv-notify="ALL"]');
    assert.ok(csvNotifySentBtn && csvNotifyActionBtn && csvNotifyAllBtn);
    csvNotifyActionBtn.click();
    assert.equal(elementsById.get("csvTableBody").children[0].textContent.includes("0 rows — no booking rows match this query"), true);
    csvNotifySentBtn.click();
    assert.equal(elementsById.get("csvTableBody").children.length, 1);
    csvNotifyAllBtn.click();
    assert.equal(elementsById.get("csvTableBody").children.length, 1);

    // Click customer button in first row to filter both rows for Tarun (col index 3 after whatsapp_status)
    const recipCellBtn = qrRows[0].children[3].children[0];
    recipCellBtn.click();
    assert.equal(elementsById.get("customerFocusBar").hidden, false);
    assert.equal(elementsById.get("qrTableBody").children.length, 2);
    elementsById.get("clearCustomerFocusBtn").click();
    assert.equal(elementsById.get("customerFocusBar").hidden, true);
    assert.equal(elementsById.get("qrTableBody").children.length, 3);

    // 2b. Clickable whatsapp_status chips & wa quick filter pills
    const repliedChip = qrRows[0].children[5].children[0].children[1];
    repliedChip.click();
    assert.equal(elementsById.get("qrTableBody").children.length, 1);
    const readPill = mockDoc.querySelector('[data-wa-filter="READ"]');
    assert.ok(readPill);
    readPill.click();
    assert.equal(elementsById.get("qrTableBody").children.length, 1);
    assert.equal(elementsById.get("qrTableBody").children[0].children[5].textContent.includes("✓✓ read"), true);
    const unreadPill = mockDoc.querySelector('[data-wa-filter="UNREAD"]');
    unreadPill.click();
    assert.equal(elementsById.get("qrTableBody").children.length, 1);
    assert.equal(elementsById.get("qrTableBody").children[0].children[5].textContent.includes("✓✓ delivered"), true);
    mockDoc.querySelector('[data-wa-filter="ALL"]').click();
    assert.equal(elementsById.get("qrTableBody").children.length, 3);

    // 4. Clicking an urgent expiring card clears FAILED filter, pins row, and expands its 9-step timeline drawer
    elementsById.get("urgentFilterFailedBtn").click();
    assert.equal(elementsById.get("qrTableBody").children.length, 1);
    elementsById.get("urgentList").children[0].click();
    const afterJumpRows = elementsById.get("qrTableBody").children;
    assert.equal(afterJumpRows.length, 4, "3 queue rows + 1 expanded timeline drawer");
    assert.equal(afterJumpRows[0].classList.contains("row-linked"), true);
    assert.equal(afterJumpRows[1].classList.contains("timeline-row"), true);
    assert.equal(afterJumpRows[1].textContent.includes("4. Server ACK"), true);
    assert.equal(afterJumpRows[1].textContent.includes("7. Replied"), true);
    // Toggle timeline closed via #seq button
    afterJumpRows[0].children[0].children[0].click();
    assert.equal(elementsById.get("qrTableBody").children.length, 3);

    // 5. Telemetry chip, 5-stage Funnel + Seva revenue track, Multi-day SVG chart
    assert.equal(elementsById.get("telemetryChip").textContent.includes("up 2m"), true);
    assert.equal(elementsById.get("telemetryChip").textContent.includes("media:warm"), true);
    assert.equal(elementsById.get("telemetryChip").textContent.includes("recon:1"), true);

    // 1-second ticker must advance uptime & expire media:warm -> media:cold without refresh or new SSE snapshot
    const tickerEntry = intervalCallbacks.find((entry) => entry.ms === 1000);
    assert.ok(tickerEntry, "expected 1000ms ticker interval");
    const realDateNow = Date.now;
    try {
      Date.now = () => baseNow + 15 * 60_000;
      tickerEntry.fn();
    } finally {
      Date.now = realDateNow;
    }
    assert.equal(elementsById.get("telemetryChip").textContent.includes("up 17m"), true);
    assert.equal(elementsById.get("telemetryChip").textContent.includes("media:cold"), true);
    assert.equal(elementsById.get("telemetryChip").textContent.includes("recon:1"), true);

    elementsById.get("sevaToggleBtn").click();
    assert.equal(elementsById.get("sevaPanel").hidden, false);
    assert.equal(elementsById.get("sevaTableBody").children.length, 3);
    assert.equal(elementsById.get("funnelStagesHost").children.length, 5);
    assert.equal(elementsById.get("funnelStagesHost").children[4].textContent.includes("₹600"), true);

    elementsById.get("rollupToggleBtn").click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(elementsById.get("rollupPanel").hidden, false);
    const svgEl = elementsById.get("rollupChartHost").children[0];
    assert.equal(svgEl.tagName, "SVG");
    assert.equal(svgEl.children.some((c) => c.tagName === "POLYLINE"), true);

    // 6. Queue Pause control, Cross-day search, Compact density, Reconciled CSV, and Ghost Unconfirmed + Silent Notification
    elementsById.get("queuePauseBtn").click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(elementsById.get("queuePauseBtn").textContent, "resume queue");
    assert.equal(elementsById.get("kpiQueueSub").textContent.startsWith("PAUSED"), true);

    elementsById.get("searchToggleBtn").click();
    // Stale slow query followed quickly by 90809 -> newer result must win
    elementsById.get("globalSearchInput").value = "slow";
    elementsById.get("globalSearchBtn").click();
    elementsById.get("globalSearchInput").value = "90809";
    elementsById.get("globalSearchBtn").click();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(elementsById.get("searchQrList").children.length, 1);
    assert.equal(elementsById.get("searchQrList").children[0].textContent.includes("#90809"), true);
    assert.equal(elementsById.get("searchBookingList").children.length, 1);

    // Same-day search hit click must close Search, pin matching row, and expand timeline
    elementsById.get("searchQrList").children[0].click();
    assert.equal(elementsById.get("searchPanel").hidden, true);
    const sameDayPinned = elementsById.get("qrTableBody").children;
    assert.equal(sameDayPinned.length, 4, "same-day search hit must expand its timeline row");
    assert.equal(sameDayPinned[1].classList.contains("row-linked"), true);
    assert.equal(sameDayPinned[2].classList.contains("timeline-row"), true);

    elementsById.get("densityToggleBtn").click();
    assert.equal(docEl.getAttribute("data-density"), "compact");

    // Single top-right theme toggle cycles Dark -> White -> Dark cleanly
    const themeToggleBtn = elementsById.get("themeToggleBtn");
    const themeToggleLabel = elementsById.get("themeToggleLabel");
    themeToggleBtn.click();
    assert.equal(docEl.getAttribute("data-theme"), "white");
    assert.equal(themeToggleLabel.textContent, "theme: white");
    assert.equal(themeToggleBtn.getAttribute("data-theme-current"), "white");
    assert.equal(storageMap.get("ttd_dash_theme"), "white");
    themeToggleBtn.click();
    assert.equal(docEl.getAttribute("data-theme"), "dark");
    assert.equal(themeToggleLabel.textContent, "theme: dark");
    assert.equal(themeToggleBtn.getAttribute("data-theme-current"), "dark");
    assert.equal(storageMap.get("ttd_dash_theme"), "dark");
    for (const fn of docListeners.get("keydown") || []) {
      fn({ key: "t", metaKey: false, ctrlKey: false, altKey: false });
    }
    assert.equal(docEl.getAttribute("data-theme"), "white");
    mockDoc.activeElement = { tagName: "INPUT" };
    for (const fn of docListeners.get("keydown") || []) {
      fn({ key: "t", metaKey: false, ctrlKey: false, altKey: false });
    }
    assert.equal(docEl.getAttribute("data-theme"), "white", "typing t inside an input must not cycle theme");
    mockDoc.activeElement = null;
    for (const fn of docListeners.get("keydown") || []) {
      fn({ key: "t", metaKey: false, ctrlKey: false, altKey: false });
    }
    assert.equal(docEl.getAttribute("data-theme"), "dark");
    themeToggleBtn.click();
    assert.equal(docEl.getAttribute("data-theme"), "white");

    elementsById.get("exportReconciledBtn").click();
    assert.equal(createdBlobs.length, 1);
    assert.equal(createdBlobs[0].startsWith("\uFEFF"), true);
    assert.equal(createdBlobs[0].includes("IDJ1412260090809"), true);
    assert.equal(createdBlobs[0].includes("WA Delivery Status"), true);
    assert.equal(createdBlobs[0].includes(",delivered,"), true);
    assert.equal(createdBlobs[0].includes("delivered unread"), false, "CSV must export clean status label rather than search keyword");
    assert.equal(createdBlobs[0].includes("server unread"), false);

    // Expired-but-unread row must NOT trigger Ghost Unconfirmed; read expired row MUST trigger
    await elementsById.get("alertsToggleBtn").click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(elementsById.get("alertsToggleBtn").textContent, "alerts: on");
    mockDoc.hidden = true;
    listeners[0]({
      data: JSON.stringify({
        ...sampleSnap,
        recentQr: [
          {
            seq: 5, status: "SENT", queuePosition: 0,
            recipientLabel: "+91 90000 22222 (Unread Buyer)",
            serviceLabel: "Special Entry Darshan", serviceCode: "SED", sevaName: "Special Entry Darshan", templeLabel: "",
            dateLabel: "24 Dec 2026", slotLabel: "10:00 AM", ticketId: "90812", amountText: "₹600",
            timerText: "Approve payment within 02:00", paymentExpiresAt: baseNow - 75_000,
            enqueuedAt: baseNow - 200_000, startedAt: baseNow - 199_000, settledAt: baseNow - 198_000, durationMs: 900,
            dedupHits: 0, deliveryAck: 3, serverAckAt: baseNow - 197_500, deliveredAt: baseNow - 197_000, readAt: 0,
            repliedAt: 0, messageId: "wamid.5", error: "",
          },
          {
            seq: 4, status: "SENT", queuePosition: 0,
            recipientLabel: "+91 90000 11111 (Ghost Buyer)",
            serviceLabel: "Special Entry Darshan", serviceCode: "SED", sevaName: "Special Entry Darshan", templeLabel: "",
            dateLabel: "24 Dec 2026", slotLabel: "10:00 AM", ticketId: "90811", amountText: "₹600",
            timerText: "Approve payment within 02:00", paymentExpiresAt: baseNow - 75_000,
            enqueuedAt: baseNow - 200_000, startedAt: baseNow - 199_000, settledAt: baseNow - 198_000, durationMs: 900,
            dedupHits: 0, deliveryAck: 4, serverAckAt: baseNow - 197_500, deliveredAt: baseNow - 197_000, readAt: baseNow - 180_000,
            repliedAt: 0, messageId: "wamid.4", error: "",
          },
          ...sampleSnap.recentQr,
        ],
      }),
    });
    assert.equal(elementsById.get("urgentList").textContent.includes("#04"), true);
    assert.equal(elementsById.get("urgentList").textContent.includes("#05"), false, "unread expired QR must not trigger ghost alert");
    assert.equal(elementsById.get("urgentList").textContent.includes("? unconfirmed"), true);
    assert.equal(createdNotifications.some((n) => n.silent === true && n.title.includes("Ghost Outcome")), true);

    elementsById.get("copyEodBtn").click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(copiedText.includes("*TTD Booking EOD Summary — 2026-12-14*"), true);
    assert.equal(copiedText.includes("Total Collected: ₹600"), true);
    assert.equal(copiedText.includes("Kalyanotsavam (Srivari Temple)"), true);
    assert.equal(copiedText.includes("98765"), false, "EOD summary must contain zero phone numbers");
    assert.equal(copiedText.includes("Tarun"), false, "EOD summary must contain zero customer names");

    // Cross-day search hit click must preserve focusTicketId & expandedSeq across selectLogDate fetch
    elementsById.get("searchToggleBtn").click();
    elementsById.get("globalSearchInput").value = "88077";
    elementsById.get("globalSearchBtn").click();
    await new Promise((r) => setTimeout(r, 15));
    elementsById.get("searchQrList").children[0].click();
    await new Promise((r) => setTimeout(r, 25));
    const crossDayRows = elementsById.get("qrTableBody").children;
    assert.equal(crossDayRows.length, 2, "cross-day search hit must pin row and keep timeline expanded after date switch");
    assert.equal(crossDayRows[0].classList.contains("row-linked"), true);
    assert.equal(crossDayRows[1].classList.contains("timeline-row"), true);

    // 7. AdminCN shell controls: sidebar collapse, view-mode tabs, KPI progress strip, filter collapse, tall height, reset-all pill, sort & ? shortcuts
    assert.equal(elementsById.get("sbWaTitle").textContent.includes("Connected"), true);
    assert.equal(elementsById.get("kpiQueueBar").style.width, "5%");
    elementsById.get("sidebarToggleBtn").click();
    assert.equal(docEl.getAttribute("data-sidebar"), "collapsed");
    assert.equal(storageMap.get("ttd_dash_sidebar"), "collapsed");
    elementsById.get("sidebarToggleBtn").click();
    assert.equal(docEl.getAttribute("data-sidebar"), "expanded");

    elementsById.get("navQueueBtn").click();
    assert.equal(elementsById.get("qrSection").hidden, false);
    assert.equal(elementsById.get("csvSection").hidden, true);
    assert.equal(elementsById.get("breadcrumbView").textContent, "QR Dispatch Queue");
    elementsById.get("navCsvBtn").click();
    assert.equal(elementsById.get("qrSection").hidden, true);
    assert.equal(elementsById.get("csvSection").hidden, false);
    assert.equal(elementsById.get("breadcrumbView").textContent, "Daily Bookings CSV");
    elementsById.get("navOverviewBtn").click();
    assert.equal(elementsById.get("qrSection").hidden, false);
    assert.equal(elementsById.get("csvSection").hidden, false);

    elementsById.get("qrFilterToggleBtn").click();
    assert.equal(elementsById.get("qrFilterBar").hidden, true);
    elementsById.get("qrExpandBtn").click();
    assert.equal(elementsById.get("qrTableWrap").classList.contains("is-tall"), true);

    assert.equal(elementsById.get("resetAllFiltersBtn").hidden, false);
    elementsById.get("resetAllFiltersBtn").click();
    assert.equal(elementsById.get("resetAllFiltersBtn").hidden, true);
    assert.equal(elementsById.get("resetAllFiltersBtn").textContent, "reset filters");
    assert.equal(html.includes('class="bg-glow"'), true);
    assert.equal(html.includes('id="bgGridCanvas"'), false);
    assert.equal(html.includes("background-size:32px 32px"), true);
    assert.equal(html.includes("rgba(139,92,246,0.24)"), true);
    assert.equal(html.includes("rgba(56,189,248,0.14)"), true);
    assert.equal(html.includes('html[data-theme="dark"] .bg-glow'), true);
    assert.equal(html.includes("rgba(255,255,255,0.16)"), true);
    assert.equal(html.includes("[hidden] { display:none !important; }"), true);
    assert.equal(elementsById.get("toastHost").children.length > 0, true);

    for (const fn of docListeners.get("keydown") || []) {
      fn({ key: "?", metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
    }
    assert.equal(elementsById.get("shortcutsModal").hidden, false);
    for (const fn of docListeners.get("keydown") || []) {
      fn({ key: "Escape", metaKey: false, ctrlKey: false, altKey: false });
    }
    assert.equal(elementsById.get("shortcutsModal").hidden, true);

    // Column sort cycling updates data-sort-dir cleanly
    const qrAmountTh = mockDoc.querySelector('[data-qr-sort="amount"]');
    assert.ok(qrAmountTh);
    qrAmountTh.click();
    assert.equal(qrAmountTh.getAttribute("data-sort-dir"), "desc");
    qrAmountTh.click();
    assert.equal(qrAmountTh.getAttribute("data-sort-dir"), "asc");
  } finally {
    for (const id of createdIntervals) clearInterval(id);
    for (const id of createdTimeouts) clearTimeout(id);
  }
});

test("queue pause control and randomized jitter enforce safe dispatch and shutdown abort", async () => {
  const masterToken = "q".repeat(48);
  const dispatchTimes = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-qctl-"));
  const logsDir = path.join(tmpDir, "logs");

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    minSendIntervalMs: 60,
    maxSendJitterMs: 40,
    randomFn: () => 0.5,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: logsDir,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406", reconnectCount: 2, mediaWarmAt: Date.now() }),
    sendImageFn: async ({ dedupKey }) => {
      dispatchTimes.push({ dedupKey, at: Date.now() });
      return { messageId: `wamid.${dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const url = `http://127.0.0.1:${addr.port}`;
    const dashHtml = await fetch(`${url}/dashboard`).then((r) => r.text());
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)?.[1];

    // Auth and cross-site guards
    const unauth = await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pause" }),
    });
    assert.equal(unauth.status, 401);

    const crossSite = await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken, "Sec-Fetch-Site": "cross-site" },
      body: JSON.stringify({ action: "pause" }),
    });
    assert.equal(crossSite.status, 403);

    // Pause queue -> new /send-qr enters QUEUED and stays paused until resumed
    const pauseRes = await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "pause" }),
    }).then((r) => r.json());
    assert.deepEqual(pauseRes, { ok: true, paused: true, queuedCount: 0 });

    const req1 = fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Buyer 1",
        amountText: "₹600",
        dedupKey: "pause-j1",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(dispatchTimes.length, 0, "paused queue must hold QR before sendMessage dispatch");

    const statusPaused = await fetch(`${url}/send-status?dedupKey=pause-j1`, {
      headers: { "X-TTD-Bridge-Token": masterToken },
    }).then((r) => r.json());
    assert.equal(statusPaused.status, "pending");
    assert.equal(statusPaused.paused, true);

    // Resume queue -> flushes pending job + second job honors base + jitter gap (>= 75ms)
    const resumeRes = await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "resume" }),
    }).then((r) => r.json());
    assert.equal(resumeRes.paused, false);

    const res1 = await req1;
    assert.equal(res1.status, 200);

    const res2 = await fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "919988776655",
        contactPerson: "Buyer 2",
        amountText: "₹600",
        dedupKey: "pause-j2",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(res2.status, 200);
    assert.equal(dispatchTimes.length, 2);
    assert.ok(dispatchTimes[1].at - dispatchTimes[0].at >= 70, "send gap must include randomized jitter offset");

    // Re-pause and call beginShutdownDrain -> must abort queued waiter cleanly without sending
    await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "pause" }),
    });
    const req3 = fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "919111222333",
        contactPerson: "Buyer 3",
        amountText: "₹600",
        dedupKey: "pause-j3",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await new Promise((r) => setTimeout(r, 40));
    const drainOut = await bridge.beginShutdownDrain({ timeoutMs: 300 });
    assert.equal(drainOut.drained, true);
    const res3 = await req3;
    assert.ok(res3.status >= 500);
    assert.equal(dispatchTimes.length, 2, "paused job must not dispatch during shutdown drain");
  } finally {
    await bridge.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("monotonic serverAckAt/deliveredAt/readAt timestamps persist and GET /dashboard/search scans multi-day history safely", async () => {
  const masterToken = "s".repeat(48);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-search-"));
  const logsDir = path.join(tmpDir, "logs");
  fs.mkdirSync(logsDir, { recursive: true });
  let clock = new Date(2026, 11, 13, 11, 0, 0).getTime();

  // Seed historical Day 1 CSV + QR history
  const csvLogger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => clock });
  await csvLogger.logBooking({
    status: "SUCCESS",
    service: "Kalyanotsavam (Srivari Temple)",
    bookingRefNo: "AS1312260011223",
    ticketId: "112233",
    amountText: "₹1,000",
    slotDate: "20 Dec 2026",
    slotTime: "06:00 AM",
    routePath: "/arjitha/booking-details",
  });

  const bridgeA = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    nowFn: () => clock,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: logsDir,
    getDashboardBookingsFn: (dateStamp) => csvLogger.readBookings(dateStamp),
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sendImageFn: async () => ({ messageId: "wamid.life1" }),
    logger: { log() {}, warn() {} },
  });

  try {
    const addrA = await bridgeA.listen();
    const urlA = `http://127.0.0.1:${addrA.port}`;
    const sendRes = await fetch(`${urlA}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Sita",
        paymentDetails: {
          serviceLabel: "Kalyanotsavam (Srivari Temple)",
          ticketId: "112233",
          dateLabel: "20 Dec 2026",
          slotLabel: "06:00 AM",
        },
        amountText: "₹1,000",
        dedupKey: "search-k1",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(sendRes.status, 200);

    clock += 1000;
    bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.life1", statusCode: 2 });
    clock += 1500;
    bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.life1", statusCode: 3 });
    clock += 2000;
    bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.life1", statusCode: 4 });
    clock += 1000;
    // Lower status code must never overwrite timestamps or deliveryAck
    bridgeA.recordMessageDeliveryStatus({ messageId: "wamid.life1", statusCode: 2 });
  } finally {
    await bridgeA.close();
  }

  // Advance clock to Day 2 and boot a fresh bridge
  clock = new Date(2026, 11, 14, 11, 0, 0).getTime();
  const bridgeB = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    nowFn: () => clock,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    qrHistoryDir: logsDir,
    getDashboardBookingsFn: (dateStamp) => csvLogger.readBookings(dateStamp),
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sendImageFn: async () => ({ messageId: "unused" }),
    logger: { log() {}, warn() {} },
  });

  try {
    const addrB = await bridgeB.listen();
    const urlB = `http://127.0.0.1:${addrB.port}`;
    const dashHtml = await fetch(`${urlB}/dashboard`).then((r) => r.text());
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)?.[1];

    const unauthSearch = await fetch(`${urlB}/dashboard/search?q=112233`);
    assert.equal(unauthSearch.status, 401);

    const shortSearch = await fetch(`${urlB}/dashboard/search?q=a`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.deepEqual(shortSearch.qrMatches, []);
    assert.deepEqual(shortSearch.bookingMatches, []);

    const crossDaySearch = await fetch(`${urlB}/dashboard/search?q=112233`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    }).then((r) => r.json());
    assert.equal(crossDaySearch.ok, true);
    assert.ok(crossDaySearch.daysScanned >= 1);
    assert.equal(crossDaySearch.qrMatches.length, 1);
    assert.equal(crossDaySearch.bookingMatches.length, 1);
    assert.equal(crossDaySearch.qrMatches[0].dayStamp, "2026-12-13");
    assert.equal(crossDaySearch.qrMatches[0].deliveryAck, 4);
    assert.ok(crossDaySearch.qrMatches[0].serverAckAt > 0);
    assert.ok(crossDaySearch.qrMatches[0].deliveredAt > crossDaySearch.qrMatches[0].serverAckAt);
    assert.ok(crossDaySearch.qrMatches[0].readAt > crossDaySearch.qrMatches[0].deliveredAt);
    assert.equal("dedupHash" in crossDaySearch.qrMatches[0], false);
    assert.equal("recipientHash" in crossDaySearch.qrMatches[0], false);
    assert.equal(crossDaySearch.bookingMatches[0].bookingRefNo, "AS1312260011223");

    // /dashboard/queue-control validates HTTP method (405) and invalid action (400)
    const getCtl = await fetch(`${urlB}/dashboard/queue-control`, {
      headers: { "X-TTD-Dashboard-Token": dashToken },
    });
    assert.equal(getCtl.status, 405);
    const badCtl = await fetch(`${urlB}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "invalid" }),
    });
    assert.equal(badCtl.status, 400);
  } finally {
    await bridgeB.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("extractVerifiedUpiPayUrlFromPng decodes both normal and inverted QR PNGs cleanly", () => {
  const payUrl = "upi://pay?pa=ttd@jio&pn=TTD&tr=TTDREF90809&am=600.00&cu=INR";
  const normalPng = makeQrPngBuffer(payUrl, { invert: false });
  const invertedPng = makeQrPngBuffer(payUrl, { invert: true });
  const normalRes = extractVerifiedUpiPayUrlFromPng(normalPng, "₹600");
  const invertedRes = extractVerifiedUpiPayUrlFromPng(invertedPng, "₹600");
  assert.equal(normalRes, payUrl);
  assert.equal(invertedRes, payUrl);
});

test("createJidResolver preserves remaining disk TTL across restart, evicts LRU, and binds cipher/hash to secret", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-jid-ttl-lru-"));
  const cacheFilePath = path.join(tmpDir, ".jid-cache.json");
  let clock = 1_700_000_000_000;

  try {
    // 1. Store 60s entry with secret A
    const rA = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 2,
      getAccountKey: () => "919900112233",
      getSecretKey: () => "bridge-secret-A",
      cacheFilePath,
      nowFn: () => clock,
      logger: { log() {}, warn() {} },
    });
    await rA.resolve("9876543210", async () => [{ exists: true, jid: "919876543210@s.whatsapp.net" }]);

    // 2. Restart at 55s -> disk hit promotes into memory with remaining 5s ONLY (not fresh 60s!)
    clock += 55_000;
    const rB = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 2,
      getAccountKey: () => "919900112233",
      getSecretKey: () => "bridge-secret-A",
      cacheFilePath,
      nowFn: () => clock,
      logger: { log() {}, warn() {} },
    });
    const preExpiry = await rB.resolve("9876543210", async () => {
      throw new Error("should hit promoted cache at 55s");
    });
    assert.equal(preExpiry.cached, true);

    // Advance same resolver past original 60s (to 65s) -> must NOT outlive original TTL
    clock += 10_000;
    let lateLookups = 0;
    const postExpiry = await rB.resolve("9876543210", async () => {
      lateLookups += 1;
      return [{ exists: true, jid: "919876543210@s.whatsapp.net" }];
    });
    assert.equal(postExpiry.cached, false);
    assert.equal(lateLookups, 1);

    // 3. Different secret must not read entries encrypted/keyed under secret A
    const wrongSecret = createJidResolver({
      ttlMs: 60_000,
      maxEntries: 2,
      getAccountKey: () => "919900112233",
      getSecretKey: () => "wrong-secret-B",
      cacheFilePath,
      nowFn: () => clock,
      logger: { log() {}, warn() {} },
    });
    let wrongSecretLookups = 0;
    const wrongRes = await wrongSecret.resolve("9876543210", async () => {
      wrongSecretLookups += 1;
      return [{ exists: true, jid: "919876543210@s.whatsapp.net" }];
    });
    assert.equal(wrongRes.cached, false);
    assert.equal(wrongSecretLookups, 1);

    // 4. LRU touch on disk/memory cache keeps most-recently-read entry over oldest unread entry
    const lruDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-jid-lru-"));
    try {
      const lruFile = path.join(lruDir, ".jid-cache.json");
      const rLru = createJidResolver({
        ttlMs: 60_000,
        maxEntries: 2,
        getAccountKey: () => "919900112233",
        getSecretKey: () => "lru-sec",
        cacheFilePath: lruFile,
        nowFn: () => clock,
        logger: { log() {}, warn() {} },
      });
      await rLru.resolve("9111111111", async () => [{ exists: true, jid: "919111111111@s.whatsapp.net" }]);
      await rLru.resolve("9222222222", async () => [{ exists: true, jid: "919222222222@s.whatsapp.net" }]);
      // Touch 9111111111 so 9222222222 becomes least-recently-used
      assert.equal((await rLru.resolve("9111111111", async () => { throw new Error("should hit"); })).cached, true);
      await rLru.resolve("9333333333", async () => [{ exists: true, jid: "919333333333@s.whatsapp.net" }]);

      // Reboot and confirm 9111111111 survived while 9222222222 was evicted on disk
      const rLruReload = createJidResolver({
        ttlMs: 60_000,
        maxEntries: 2,
        getAccountKey: () => "919900112233",
        getSecretKey: () => "lru-sec",
        cacheFilePath: lruFile,
        nowFn: () => clock,
        logger: { log() {}, warn() {} },
      });
      assert.equal((await rLruReload.resolve("9111111111", async () => { throw new Error("9111111111 should remain"); })).cached, true);
      let evictedLookups = 0;
      const evictedRes = await rLruReload.resolve("9222222222", async () => {
        evictedLookups += 1;
        return [{ exists: true, jid: "919222222222@s.whatsapp.net" }];
      });
      assert.equal(evictedRes.cached, false);
      assert.equal(evictedLookups, 1);
    } finally {
      fs.rmSync(lruDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pausing mid-wait during connection wait or pacing delay holds dispatch until resumed or aborts cleanly on shutdown", async () => {
  const masterToken = "m".repeat(48);
  const dispatches = [];
  let signalConnEntered = null;
  let releaseConnWait = null;
  let deferNextConn = true;

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    minSendIntervalMs: 120,
    waitForConnectionFn: () => {
      if (!deferNextConn) return Promise.resolve(true);
      deferNextConn = false;
      signalConnEntered?.();
      return new Promise((r) => {
        releaseConnWait = r;
      });
    },
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sendImageFn: async ({ dedupKey }) => {
      dispatches.push(dedupKey);
      return { messageId: `wamid.${dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const url = `http://127.0.0.1:${addr.port}`;
    const dashHtml = await fetch(`${url}/dashboard`).then((r) => r.text());
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)?.[1];

    // A. Pause while job 1 is blocked inside waitForConnectionFn
    const connEnteredPromise = new Promise((r) => { signalConnEntered = r; });
    const req1 = fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Mid1",
        amountText: "₹600",
        dedupKey: "mid-conn-1",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await connEnteredPromise;

    const pause1 = await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "pause" }),
    }).then((r) => r.json());
    assert.equal(pause1.paused, true);

    releaseConnWait(true);
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(dispatches, [], "pausing during connection wait must prevent sendImageFn dispatch");

    const req2 = fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "919988776655",
        contactPerson: "Mid2",
        amountText: "₹600",
        dedupKey: "mid-conn-2",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(dispatches, []);

    await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "resume" }),
    });
    assert.equal((await req1).status, 200);
    assert.equal((await req2).status, 200);
    assert.deepEqual(dispatches, ["mid-conn-1", "mid-conn-2"]);

    // B. Pause while job 3 is sleeping in the 120ms pacing gap, then shut down -> must abort with 503 and zero dispatch
    const req3 = fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify({
        whatsappNumber: "919111222333",
        contactPerson: "Mid3",
        amountText: "₹600",
        dedupKey: "mid-gap-3",
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await new Promise((r) => setTimeout(r, 20));
    await fetch(`${url}/dashboard/queue-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
      body: JSON.stringify({ action: "pause" }),
    });
    await new Promise((r) => setTimeout(r, 140));
    assert.deepEqual(dispatches, ["mid-conn-1", "mid-conn-2"], "pausing during pacing gap must block sendImageFn");

    const drainRes = await bridge.beginShutdownDrain({ timeoutMs: 250 });
    assert.equal(drainRes.drained, true);
    assert.equal((await req3).status, 503);
    assert.deepEqual(dispatches, ["mid-conn-1", "mid-conn-2"]);
  } finally {
    await bridge.close();
  }
});

test("createSocketSessionPrewarmer aborts cleanly without stale queries when socket is replaced mid-prewarm", async () => {
  const staleCalls = [];
  const freshCalls = [];
  let finishMediaA;
  let activeSock = null;
  let warmTs = 0;

  const sockA = {
    user: { id: "919900001111:1@s.whatsapp.net" },
    refreshMediaConn: () => new Promise((r) => { finishMediaA = r; }),
    getUSyncDevices: async () => { staleCalls.push("devices"); },
    assertSessions: async () => { staleCalls.push("sessions"); },
  };
  const sockB = {
    user: { id: "919900001111:2@s.whatsapp.net" },
    refreshMediaConn: async () => { freshCalls.push("media"); },
    getUSyncDevices: async () => { freshCalls.push("devices"); },
    assertSessions: async () => { freshCalls.push("sessions"); },
  };
  activeSock = sockA;

  const prewarmer = createSocketSessionPrewarmer({
    isCurrentSocket: (s) => s === activeSock,
    getMediaWarmAt: () => warmTs,
    onMediaWarm: (ts) => { warmTs = ts; },
  });

  const pA = prewarmer.prewarm(sockA, "919876543210@s.whatsapp.net");
  await new Promise((r) => setTimeout(r, 10));
  activeSock = sockB;
  finishMediaA();
  const okA = await pA;

  assert.equal(okA, false);
  assert.deepEqual(staleCalls, [], "replaced socket must not run getUSyncDevices or assertSessions");
  assert.equal(warmTs, 0);

  // Replaced failure must not block fresh sockB prewarm for the same JID
  const okB = await prewarmer.prewarm(sockB, "919876543210@s.whatsapp.net");
  assert.equal(okB, true);
  assert.deepEqual(freshCalls, ["media", "devices", "sessions"]);
  assert.ok(warmTs > 0);
});

test("booking status auto/manual dispatch dedups outcomes and preserves privacy", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-booking-status-"));
  const token = "booking-status-token-123456";
  const now = { value: new Date(2026, 11, 14, 23, 59, 50).getTime() };
  const sentTexts = [];
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  const makeBridge = () => createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    autoSendBookingStatus: true,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••3210" }),
    sendImageFn: async () => ({ messageId: "qr-status-1" }),
    sendTextFn: async ({ text, onDispatchStart, dedupKey }) => {
      onDispatchStart();
      sentTexts.push({ text, dedupKey });
      return { messageId: `status-${sentTexts.length}` };
    },
    logger: { log() {}, warn() {} },
  });
  const bridge = makeBridge();
  let bridgeB;
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    const qrRes = await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Buyer",
        amountText: "₹600",
        dedupKey: "qr-status-1",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "AbC123", dateLabel: "20 Dec 2026", slotLabel: "09:00 AM" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    assert.equal(qrRes.status, 200);
    const successRes = await fetch(`${base}/log-booking`, {
      method: "POST", headers,
      body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "aBc123", bookingRefNo: "IDJ123", amountText: "₹600" }),
    });
    assert.equal(successRes.status, 200);
    await new Promise((r) => setTimeout(r, 30));
    const repeat = await fetch(`${base}/log-booking`, {
      method: "POST", headers,
      body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "ABC123", bookingRefNo: "IDJ123", amountText: "₹600" }),
    });
    assert.equal((await repeat.json()).duplicate, true);
    await fetch(`${base}/log-booking`, {
      method: "POST", headers,
      body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "ABC123", amountText: "₹600" }),
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sentTexts.length, 2, "SUCCESS and FAILED must use distinct status jobs");
    assert.ok(sentTexts[0].text.includes("PAYMENT FAILED"));
    assert.ok(sentTexts[1].text.includes("CONFIRMED"));
    assert.ok(!sentTexts[0].text.includes("ABC123"), "backend ticketId must never leak in FAILED status message");
    assert.ok(!sentTexts[1].text.includes("ABC123"), "backend ticketId must never leak in CONFIRMED status message");

    const snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(snap.bookingStatus.jobs.length, 2);
    assert.deepEqual(new Set(snap.bookingStatus.jobs.map((j) => j.outcome)), new Set(["SUCCESS", "FAILED"]));
    assert.ok(snap.bookingStatus.jobs.every((j) => j.ticketId === "ABC123" && j.state === "SENT" && j.dispatchStarted));
    assert.ok(snap.bookingStatus.recipients.includes("ABC123"));
    assert.equal(JSON.stringify(snap.bookingStatus).includes("recipientHash"), false);
    assert.equal(JSON.stringify(snap.bookingStatus).includes("dedupHash"), false);

    bridge.recordMessageDeliveryStatus({ messageId: "status-1", statusCode: 4 });
    bridge.recordMessageDeliveryStatus({ messageId: "status-1", statusCode: 3 });
    const ackSnap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(ackSnap.bookingStatus.jobs.find((j) => j.messageId === "status-1").deliveryAck, 4);

    const pending = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "abc123", status: "PENDING" }),
    });
    assert.equal(pending.status, 200);
    assert.equal((await pending.json()).reason, "PENDING");

    const historyText = fs.readFileSync(path.join(logger.logsDir, "booking-status-2026-12-14.json"), "utf8");
    assert.equal(historyText.includes("9876543210"), false);
    assert.equal(historyText.includes("Buyer"), false);
    assert.equal(historyText.includes("@s.whatsapp.net"), false);

    await bridge.close();
    now.value += 16 * 60 * 1000;
    bridgeB = makeBridge();
    const addrB = await bridgeB.listen();
    const baseB = `http://127.0.0.1:${addrB.port}`;
    const duplicate = await fetch(`${baseB}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "AbC123", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).duplicate, true);
    assert.equal(sentTexts.length, 2, "full-day persisted dedup must outlive QR's 15m TTL");
  } finally {
    await bridge.close().catch(() => {});
    if (bridgeB) await bridgeB.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const formatted = buildBookingStatusMessage(
    { status: "FAILED", ticketId: "T1" },
    { serviceLabel: "Special Entry Darshan", dateLabel: "20 Dec 2026", slotLabel: "09:00 AM", amountText: "₹600", contactPerson: "Buyer" },
  );
  assert.ok(!formatted.includes("20 Dec 2026"), "date line is commented out in status message");
  assert.ok(!formatted.includes("09:00 AM"), "slot line is commented out in status message");
  assert.ok(!formatted.includes("₹600"), "total amount must not be printed in booking status message");
  assert.equal(buildBookingStatusMessage({ status: "PENDING", ticketId: "T1" }, {}), "");
  assert.equal(bookingStatusKey("#aBc123", "SUCCESS"), "ABC123:SUCCESS");
});

test("booking status retry boundary permits only pre-dispatch failures and merges late success", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-retry-"));
  const token = "status-retry-token-123456";
  const now = { value: new Date(2026, 11, 14, 12, 0, 0).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  let mode = "pre-fail";
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendExecutionTimeoutMs: 30,
    sendImageFn: async () => ({ messageId: "retry-qr" }),
    sendTextFn: async ({ onDispatchStart }) => {
      if (mode === "pre-fail") {
        const err = new Error("offline before dispatch");
        err.statusCode = 503;
        throw err;
      }
      onDispatchStart();
      if (mode === "success") return { messageId: "retry-success" };
      return new Promise((resolve) => {
        setTimeout(() => resolve({ messageId: "late-success" }), 90);
      });
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "retry-qr", paymentDetails: { ticketId: "Retry1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Retry1" }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Stall1" }),
    });
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "stall-qr", paymentDetails: { ticketId: "Stall1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    const send = (ticketId) => fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId, status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    assert.equal((await send("Retry1")).status, 202);
    await new Promise((r) => setTimeout(r, 40));
    let snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    let job = snap.bookingStatus.jobs.find((j) => j.ticketId === "RETRY1");
    assert.equal(job.state, "FAILED");
    assert.equal(job.retryable, true);
    assert.equal(job.dispatchStarted, false);

    mode = "success";
    assert.equal((await send("Retry1")).status, 202);
    await new Promise((r) => setTimeout(r, 30));
    snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    job = snap.bookingStatus.jobs.find((j) => j.ticketId === "RETRY1");
    assert.equal(job.state, "SENT");
    assert.equal(job.attempt, 2);

    mode = "stall";
    assert.equal((await send("Stall1")).status, 202);
    await new Promise((r) => setTimeout(r, 55));
    const blocked = await send("Stall1");
    assert.equal(blocked.status, 409);
    assert.equal((await blocked.json()).error, "stalled — check WhatsApp");
    await new Promise((r) => setTimeout(r, 70));
    snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    job = snap.bookingStatus.jobs.find((j) => j.ticketId === "STALL1");
    assert.equal(job.state, "SENT");
    assert.equal(job.messageId, "late-success");
    assert.equal(job.stalled, false);
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("booking status history recovery, date fallback, and corrupt-file guards work safely", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-history-"));
  const token = "status-history-token-123456";
  const now = { value: new Date(2026, 11, 14, 23, 59, 40).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  const sent = [];
  const makeBridge = (auto = false) => createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    autoSendBookingStatus: auto,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendImageFn: async () => ({ messageId: "history-qr" }),
    sendTextFn: async ({ onDispatchStart, dedupKey }) => {
      onDispatchStart();
      sent.push(dedupKey);
      return { messageId: `history-${sent.length}` };
    },
    logger: { log() {}, warn() {} },
  });
  let bridge = makeBridge();
  let bridgeB;
  let bridgeC;
  try {
    let addr = await bridge.listen();
    let base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", contactPerson: "Buyer", dedupKey: "history-qr", paymentDetails: { ticketId: "Old1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "Old1" }),
    });
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "history-qr-2", paymentDetails: { ticketId: "Old2", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Old2" }),
    });
    fs.writeFileSync(path.join(logger.logsDir, "booking-status-2026-12-14.json"), JSON.stringify({
      dateStamp: "2026-12-14",
      jobs: [
        { ticketId: "OLD1", outcome: "FAILED", state: "QUEUED", status: "QUEUED", dispatchStarted: false, retryable: false, attempt: 1, sourceDateStamp: "2026-12-14" },
        { ticketId: "OLD2", outcome: "SUCCESS", state: "ACTIVE", status: "ACTIVE", dispatchStarted: true, retryable: false, attempt: 1, sourceDateStamp: "2026-12-14" },
      ],
    }), { mode: 0o600 });
    await bridge.close();

    bridgeB = makeBridge();
    addr = await bridgeB.listen();
    base = `http://127.0.0.1:${addr.port}`;
    let snap = await (await fetch(`${base}/dashboard/data?date=2026-12-14`, { headers })).json();
    const old1 = snap.bookingStatus.jobs.find((j) => j.ticketId === "OLD1");
    const old2 = snap.bookingStatus.jobs.find((j) => j.ticketId === "OLD2");
    assert.equal(old1.state, "FAILED");
    assert.equal(old1.retryable, true);
    assert.equal(old2.retryable, false);
    assert.equal(old2.stalled, true);

    const oldRetry = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "old1", status: "FAILED", dateStamp: "2026-12-14" }),
    });
    assert.equal(oldRetry.status, 202);
    const oldBlocked = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "OLD2", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    assert.equal(oldBlocked.status, 409);

    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Old1" }),
    });
    await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "old1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "old1", status: "FAILED", dateStamp: "2026-12-14" }),
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(sent.some((k) => k === "booking-status:OLD1:SUCCESS"));
    assert.ok(sent.some((k) => k === "booking-status:OLD1:FAILED"));
    const invalidDate = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "old1", dateStamp: "2026-02-30" }),
    });
    assert.equal(invalidDate.status, 400);
    now.value = new Date(2026, 11, 15, 0, 0, 20).getTime();
    await bridgeB.close();

    fs.writeFileSync(path.join(logger.logsDir, "booking-status-2026-12-15.json"), "{not valid json", { mode: 0o600 });
    bridgeC = makeBridge(true);
    addr = await bridgeC.listen();
    base = `http://127.0.0.1:${addr.port}`;
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "corrupt-day-qr", paymentDetails: { ticketId: "Corrupt1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    const corruptLog = await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Corrupt1" }),
    });
    assert.equal(corruptLog.status, 200, "corrupt status history must never affect CSV settlement");
    const corruptManual = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "Corrupt1", status: "SUCCESS", dateStamp: "2026-12-15" }),
    });
    assert.equal(corruptManual.status, 503);
    snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.deepEqual(snap.bookingStatus.jobs, [], "corrupt archived data returns an empty public collection");
  } finally {
    await bridge.close().catch(() => {});
    if (bridgeB) await bridgeB.close().catch(() => {});
    if (bridgeC) await bridgeC.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("booking status route guards, offline handling, and shared FIFO shutdown remain safe", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-routes-"));
  const token = "status-routes-token-123456";
  const now = { value: new Date(2026, 11, 14, 12, 0, 0).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  const order = [];
  let connected = true;
  let releaseQr;
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected }),
    sendImageFn: async ({ dedupKey }) => {
      order.push(`qr:${dedupKey}`);
      if (dedupKey === "route-qr") {
        await new Promise((resolve) => { releaseQr = resolve; });
      }
      return { messageId: `wa-${dedupKey}` };
    },
    sendTextFn: async ({ dedupKey, onDispatchStart }) => {
      onDispatchStart();
      order.push(`status:${dedupKey}`);
      return { messageId: `wa-${dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const bridgeHeaders = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    const dashHtml = await (await fetch(`${base}/dashboard`)).text();
    const dashToken = dashHtml.match(/"token":"([0-9a-f]{48})"/)[1];
    const dashHeaders = { "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken };
    assert.equal((await fetch(`${base}/dashboard/status-control`, { method: "POST", body: "{}" })).status, 401);
    assert.equal((await fetch(`${base}/dashboard/status-control`, {
      method: "POST", headers: { ...dashHeaders, "Sec-Fetch-Site": "cross-site" }, body: JSON.stringify({ action: "enable" }),
    })).status, 403);
    assert.equal((await fetch(`${base}/dashboard/status-control`, { headers: dashHeaders })).status, 405);
    assert.equal((await fetch(`${base}/dashboard/status-control`, {
      method: "POST", headers: dashHeaders, body: JSON.stringify({ action: "invalid" }),
    })).status, 400);
    assert.equal((await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers: dashHeaders, body: JSON.stringify({}),
    })).status, 400);

    const qrReq = fetch(`${base}/send-qr`, {
      method: "POST", headers: bridgeHeaders,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "route-qr", paymentDetails: { ticketId: "Route1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    for (let i = 0; i < 100 && !releaseQr; i += 1) await new Promise((r) => setTimeout(r, 2));
    await fetch(`${base}/log-booking`, {
      method: "POST", headers: bridgeHeaders, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Route1" }),
    });
    const statusReq = fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers: dashHeaders, body: JSON.stringify({ ticketId: "Route1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    releaseQr();
    assert.equal((await qrReq).status, 200);
    assert.equal((await statusReq).status, 202);
    assert.deepEqual(order, ["qr:route-qr", "status:booking-status:ROUTE1:SUCCESS"]);

    await fetch(`${base}/send-qr`, {
      method: "POST", headers: bridgeHeaders,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "offline-qr", paymentDetails: { ticketId: "Offline1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers: bridgeHeaders, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Offline1" }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers: bridgeHeaders, body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "Route1" }),
    });
    await fetch(`${base}/send-qr`, {
      method: "POST", headers: bridgeHeaders,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "paused-new-qr", paymentDetails: { ticketId: "Paused1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers: bridgeHeaders, body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "Paused1" }),
    });
    await fetch(`${base}/dashboard/queue-control`, {
      method: "POST", headers: dashHeaders, body: JSON.stringify({ action: "pause" }),
    });
    const pausedReq = fetch(`${base}/send-qr`, {
      method: "POST", headers: bridgeHeaders,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "paused-qr", paymentDetails: { ticketId: "Route1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    const pausedStatus = fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers: dashHeaders, body: JSON.stringify({ ticketId: "Paused1", status: "FAILED", dateStamp: "2026-12-14" }),
    });
    const drain = await bridge.beginShutdownDrain({ timeoutMs: 20 });
    assert.equal(drain.drained, true);
    assert.ok((await pausedReq).status >= 500);
    assert.equal((await pausedStatus).status, 503);
    assert.equal(order.length, 4, "paused shutdown must not dispatch queued QR or status jobs");

    connected = false;
    const offline = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers: dashHeaders, body: JSON.stringify({ ticketId: "Offline1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    assert.equal(offline.status, 503);
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("booking status suppresses contradictory failures and resolves recipients across midnight", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-midnight-"));
  const token = "status-midnight-token-123456";
  const now = { value: new Date(2026, 11, 14, 23, 59, 50).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  const sent = [];
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    autoSendBookingStatus: true,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendImageFn: async () => ({ messageId: "midnight-qr" }),
    sendTextFn: async ({ onDispatchStart, text }) => {
      onDispatchStart();
      sent.push(text);
      return { messageId: `midnight-${sent.length}` };
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "midnight-qr", paymentDetails: { ticketId: "TERM1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    now.value = new Date(2026, 11, 15, 0, 0, 10).getTime();
    const success = await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "TERM1" }),
    });
    assert.equal(success.status, 200);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sent.length, 1, "cross-midnight recipient must resolve from the previous day's live map");

    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "TERM1" }),
    });
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sent.length, 1, "stale FAILED after SUCCESS must not notify the customer");
    const conflict = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "TERM1", status: "FAILED", dateStamp: "2026-12-15" }),
    });
    assert.equal(conflict.status, 409);
    const snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.ok(snap.bookingStatus.recipients.includes("TERM1"));
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("booking status ACKs merge early and survive restart without downgrades", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-acks-"));
  const token = "status-acks-token-123456";
  const now = { value: new Date(2026, 11, 14, 12, 0, 0).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  let nextMessageId = "st1";
  let releaseSecond;
  const makeBridge = () => createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    autoSendBookingStatus: true,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendImageFn: async () => ({ messageId: "ack-qr" }),
    sendTextFn: async ({ onDispatchStart }) => {
      onDispatchStart();
      if (nextMessageId === "st2") {
        return new Promise((resolve) => { releaseSecond = () => resolve({ messageId: "st2" }); });
      }
      return { messageId: nextMessageId };
    },
    logger: { log() {}, warn() {} },
  });
  let bridge = makeBridge();
  let bridgeB;
  try {
    let addr = await bridge.listen();
    let base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "ack-qr", paymentDetails: { ticketId: "Ack1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Ack1" }),
    });
    await new Promise((r) => setTimeout(r, 25));
    bridge.recordMessageDeliveryStatus({ messageId: "st1", statusCode: 4 });
    bridge.recordMessageDeliveryStatus({ messageId: "st1", statusCode: 3 });
    await bridge.close();

    bridgeB = makeBridge();
    addr = await bridgeB.listen();
    base = `http://127.0.0.1:${addr.port}`;
    let snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(snap.bookingStatus.jobs[0].deliveryAck, 4);
    bridgeB.recordMessageDeliveryStatus({ messageId: "st1", statusCode: 3 });
    snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(snap.bookingStatus.jobs[0].deliveryAck, 4);

    nextMessageId = "st2";
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "ack-qr-2", paymentDetails: { ticketId: "Ack2", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Ack2" }),
    });
    for (let i = 0; i < 100 && !releaseSecond; i += 1) await new Promise((r) => setTimeout(r, 2));
    bridgeB.recordMessageDeliveryStatus({ messageId: "st2", statusCode: 4 });
    releaseSecond();
    await new Promise((r) => setTimeout(r, 25));
    snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(snap.bookingStatus.jobs.find((j) => j.messageId === "st2").deliveryAck, 4);
  } finally {
    await bridge.close().catch(() => {});
    if (bridgeB) await bridgeB.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pre-dispatch stalls never send late and dispatch-marker persistence failures roll back", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-stall-"));
  const token = "status-stall-token-123456";
  const now = { value: new Date(2026, 11, 14, 12, 0, 0).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  let mode = "pre-stall";
  let release;
  let sendCalls = 0;
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendExecutionTimeoutMs: 30,
    sendImageFn: async () => ({ messageId: "stall-qr" }),
    sendTextFn: async ({ onDispatchStart }) => {
      if (mode === "pre-stall") {
        return new Promise((resolve) => {
          release = () => {
            onDispatchStart();
            sendCalls += 1;
            resolve({ messageId: "must-not-send" });
          };
        });
      }
      onDispatchStart();
      sendCalls += 1;
      return { messageId: "safe-retry" };
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "stall-qr", paymentDetails: { ticketId: "PreStall1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "PreStall1" }),
    });
    await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "PreStall1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    await new Promise((r) => setTimeout(r, 55));
    assert.throws(() => release(), (err) => err?.code === "ESENDSTALLED");
    await new Promise((r) => setTimeout(r, 25));
    let snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(sendCalls, 0, "a pre-dispatch timeout must not sendMessage late");
    assert.equal(snap.bookingStatus.jobs[0].retryable, true);
    assert.equal(snap.bookingStatus.jobs[0].dispatchStarted, false);
    assert.equal(snap.bookingStatus.jobs[0].stalled, false);

    mode = "success";
    const retry = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "PreStall1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    assert.equal(retry.status, 202);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sendCalls, 1);
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("dispatch marker persistence failure restores a retryable pre-dispatch state", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-persist-"));
  const token = "status-persist-token-123456";
  const now = { value: new Date(2026, 11, 14, 12, 0, 0).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  const originalRename = fs.renameSync;
  let failMarkerWrite = false;
  let armMarkerFailure = true;
  let sendCalls = 0;
  fs.renameSync = (...args) => {
    if (failMarkerWrite) {
      failMarkerWrite = false;
      throw new Error("simulated marker persistence failure");
    }
    return originalRename(...args);
  };
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendImageFn: async () => ({ messageId: "persist-qr" }),
    sendTextFn: async ({ onDispatchStart }) => {
      if (armMarkerFailure) {
        armMarkerFailure = false;
        failMarkerWrite = true;
      }
      onDispatchStart();
      sendCalls += 1;
      return { messageId: "persist-success" };
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({ whatsappNumber: "9876543210", dedupKey: "persist-qr", paymentDetails: { ticketId: "Persist1", serviceLabel: "Special Entry Darshan" }, qrDataUrl: makeSamplePngDataUrl() }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers, body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Persist1" }),
    });
    await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "Persist1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sendCalls, 0, "sendMessage must not run when dispatch marker persistence fails");
    const snap = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(snap.bookingStatus.jobs[0].dispatchStarted, false);
    assert.equal(snap.bookingStatus.jobs[0].retryable, true);
    const retry = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers, body: JSON.stringify({ ticketId: "Persist1", status: "SUCCESS", dateStamp: "2026-12-14" }),
    });
    assert.equal(retry.status, 202);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sendCalls, 1);
  } finally {
    fs.renameSync = originalRename;
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("cross-midnight same-outcome dedup suppresses duplicate auto and manual sends after 15m TTL", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-crossday-dedup-"));
  const token = "status-crossday-token-123456";
  const now = { value: new Date(2026, 11, 14, 23, 55, 0).getTime() };
  const logger = createBookingCsvLogger({ baseDir: tmpDir, nowFn: () => now.value, logger: { log() {}, warn() {} } });
  const sentTexts = [];
  let allowSecondCsvInsert = false;
  const makeBridge = () => createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    autoSendBookingStatus: true,
    nowFn: () => now.value,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(
      allowSecondCsvInsert ? { ...entry, bookingRefNo: "IDJ_DAY2" } : entry,
    ),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true }),
    sendImageFn: async () => ({ messageId: "crossday-qr" }),
    sendTextFn: async ({ onDispatchStart, dedupKey }) => {
      onDispatchStart();
      sentTexts.push(dedupKey);
      return { messageId: `crossday-${sentTexts.length}` };
    },
    logger: { log() {}, warn() {} },
  });
  let bridge = makeBridge();
  let bridgeB;
  try {
    let addr = await bridge.listen();
    let base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };

    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        dedupKey: "crossday-qr",
        paymentDetails: { ticketId: "Cross1", serviceLabel: "Special Entry Darshan" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    await fetch(`${base}/log-booking`, {
      method: "POST", headers,
      body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Cross1", bookingRefNo: "IDJ_DAY1" }),
    });
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sentTexts.length, 1);
    await bridge.close();

    // Advance past midnight and past QR's 15m dedup TTL.
    now.value = new Date(2026, 11, 15, 0, 20, 0).getTime();
    allowSecondCsvInsert = true;
    bridgeB = makeBridge();
    addr = await bridgeB.listen();
    base = `http://127.0.0.1:${addr.port}`;

    // Re-send QR today (new day) and log a fresh today CSV SUCCESS row for the same ticketId.
    await fetch(`${base}/send-qr`, {
      method: "POST", headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        dedupKey: "crossday-qr-day2",
        paymentDetails: { ticketId: "Cross1", serviceLabel: "Special Entry Darshan" },
        qrDataUrl: makeSamplePngDataUrl(),
      }),
    });
    const day2Log = await fetch(`${base}/log-booking`, {
      method: "POST", headers,
      body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "Cross1" }),
    });
    assert.equal(day2Log.status, 200);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sentTexts.length, 1, "auto-send today must dedup against yesterday's SENT status");

    const day2Manual = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST", headers,
      body: JSON.stringify({ ticketId: "Cross1", status: "SUCCESS", dateStamp: "2026-12-15" }),
    });
    const day2Body = await day2Manual.json();
    assert.equal(day2Manual.status, 200);
    assert.equal(day2Body.duplicate, true);
    assert.equal(sentTexts.length, 1, "manual send today must dedup against yesterday's SENT status");
  } finally {
    await bridge.close().catch(() => {});
    if (bridgeB) await bridgeB.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("direct Chrome navigation to root/localhost/favicon works without bridge token across any profile while API auth and CSRF guards hold", async () => {
  const token = "direct-browser-access-token-1234567890";
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sendImageFn: async () => ({ messageId: "msg-unused" }),
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;

    // 1. Direct browser root URLs redirect to /dashboard with no X-TTD-Bridge-Token required
    for (const entryPath of ["/", "/index.html", "/dashboard.html"]) {
      const redir = await fetch(`${base}${entryPath}`, { redirect: "manual" });
      assert.equal(redir.status, 302, `${entryPath} should redirect cleanly to /dashboard`);
      assert.equal(redir.headers.get("location"), "/dashboard");
    }

    const followedRoot = await fetch(`${base}/`);
    assert.equal(followedRoot.status, 200);
    const rootHtml = await followedRoot.text();
    assert.ok(rootHtml.includes("TTD WhatsApp &amp; Booking Monitor"));
    assert.equal(rootHtml.includes(token), false, "dashboard HTML must never leak bridge token");
    const autoHtml = renderDashboardHtml({
      dashboardToken: "auto-on-token-0123456789abcdef0123456789",
      initialDateStamp: "2026-12-14",
      host: "127.0.0.1",
      port: 3847,
      initialAutoSend: true,
    });
    assert.ok(autoHtml.includes("status auto: on"));
    assert.ok(autoHtml.includes("notify: auto ON"));
    const dashToken = rootHtml.match(/"token":"([0-9a-f]{48})"/)[1];

    const headRoot = await fetch(`${base}/`, { method: "HEAD", redirect: "manual" });
    assert.equal(headRoot.status, 302);
    const headDash = await fetch(`${base}/dashboard`, { method: "HEAD" });
    assert.equal(headDash.status, 200);
    assert.equal(await headDash.text(), "");
    const favicon = await fetch(`${base}/favicon.ico`);
    assert.equal(favicon.status, 204);

    // 2. localhost and [::1] Host/Origin work seamlessly for both GET and POST dashboard actions
    const localhostOrigin = `http://localhost:${addr.port}`;
    assert.equal(isAllowedOriginHeader(localhostOrigin), true);
    assert.equal(isAllowedOriginHeader("http://[::1]:3847"), true);
    assert.equal(isAllowedOriginHeader("http://localhost.evil.com:3847"), false);
    assert.equal(isAllowedOriginHeader("null"), false);

    const localhostPost = await fetch(`${base}/dashboard/status-control`, {
      method: "POST",
      headers: {
        Origin: localhostOrigin,
        "Content-Type": "application/json",
        "X-TTD-Dashboard-Token": dashToken,
      },
      body: JSON.stringify({ action: "enable" }),
    });
    assert.equal(localhostPost.status, 200);
    assert.equal(localhostPost.headers.get("access-control-allow-origin"), localhostOrigin);
    assert.equal((await localhostPost.json()).autoSendBookingStatus, true);

    const rawLocalhostDash = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: addr.port,
          path: "/dashboard",
          method: "GET",
          headers: { Host: `localhost:${addr.port}` },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => { body += chunk; });
          res.on("end", () => resolve({ status: res.statusCode, body }));
        },
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(rawLocalhostDash.status, 200);
    assert.ok(rawLocalhostDash.body.includes("TTD WhatsApp &amp; Booking Monitor"));

    // 3. Cross-site CSRF checks and bridge API token checks remain enforced
    assert.equal((await fetch(`${base}/`, { headers: { "Sec-Fetch-Site": "cross-site" }, redirect: "manual" })).status, 403);
    assert.equal((await fetch(`${base}/favicon.ico`, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
    assert.equal(
      (await fetch(`${base}/dashboard/status-control`, {
        method: "POST",
        headers: { Origin: "http://localhost.evil.com:3847", "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
        body: JSON.stringify({ action: "disable" }),
      })).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/dashboard/status-control`, {
        method: "POST",
        headers: { Origin: "https://evil.example.com", "Content-Type": "application/json", "X-TTD-Dashboard-Token": dashToken },
        body: JSON.stringify({ action: "disable" }),
      })).status,
      403,
    );
    const unauthHealth = await fetch(`${base}/health`);
    assert.equal(unauthHealth.status, 401);
    assert.deepEqual(await unauthHealth.json(), {
      ok: false,
      error: "Unauthorized: invalid X-TTD-Bridge-Token",
    });

    // 4. Stale open dashboard tab auto-reloads once (cooldown-guarded) on 401 after a bridge restart
    const rendered = renderDashboardHtml({
      dashboardToken: "stale-dash-token-0123456789abcdef0123456789abcdef",
      initialDateStamp: "2026-12-14",
      host: "127.0.0.1",
      port: addr.port,
    });
    const appScript = [...rendered.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
    const ids = new Set(Array.from(rendered.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
    const byId = new Map();
    const mkEl = () => {
      const ch = [];
      return {
        hidden: false, disabled: false, textContent: "", value: "", className: "", title: "", children: ch, options: ch,
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        setAttribute() {}, getAttribute: () => null, addEventListener() {}, appendChild(c) { ch.push(c); return c; }, querySelectorAll: () => [], querySelector: () => null,
      };
    };
    for (const id of ids) byId.set(id, mkEl());
    const docEl = { attrs: new Map(), setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) || null; } };
    const sessMap = new Map();
    const lsMap = new Map();
    const vmIntervals = [];
    const vmTimeouts = [];
    let reloadCount = 0;
    let streamInst = null;
    const vmCtx = vm.createContext({
      document: { documentElement: docEl, getElementById: (id) => byId.get(id) || null, querySelectorAll: () => [], querySelector: () => null, createElement: mkEl, createTextNode: (t) => ({ textContent: String(t) }) },
      window: { location: { href: "", reload() { reloadCount += 1; } } },
      localStorage: { getItem: (k) => lsMap.get(k) ?? null, setItem: (k, v) => lsMap.set(k, String(v)) },
      sessionStorage: { getItem: (k) => sessMap.get(k) ?? null, setItem: (k, v) => sessMap.set(k, String(v)) },
      performance: { now: () => 10 },
      URLSearchParams,
      EventSource: class { constructor() { this.readyState = 1; streamInst = this; } addEventListener() {} close() { this.readyState = 2; } },
      fetch: async () => ({ ok: false, status: 401, json: async () => ({ ok: false }) }),
      setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); id.unref?.(); vmTimeouts.push(id); return id; },
      clearTimeout,
      setInterval: (fn, ms) => { const id = setInterval(fn, ms); id.unref?.(); vmIntervals.push(id); return id; },
      clearInterval,
      Date, Math, Number, String, Array, Map, Set,
    });
    try {
      vm.runInContext(appScript, vmCtx);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(reloadCount, 1, "first 401 on stale open tab must trigger one reload");
      streamInst.readyState = 2;
      streamInst.onerror();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(reloadCount, 1, "cooldown must prevent infinite reload loops on repeated 401s");
      assert.equal(byId.get("streamText").textContent, "session reset — refresh page");
    } finally {
      vmIntervals.forEach((id) => clearInterval(id));
      vmTimeouts.forEach((id) => clearTimeout(id));
    }
  } finally {
    await bridge.close().catch(() => {});
  }
});

test("QR batch label prepends plain white name strip above untouched QR pixels, preserves UPI scan, and handles errors safely", () => {
  const { PNG } = require("pngjs");
  const jsQR = require("jsqr");
  const { stampQrBatchBanner, createRecipientBatchSequencer } = require("../lib/qr-batch-banner");

  const payUrl = "upi://pay?pa=ttd@jio&pn=TTD&tr=TTDREF90811&am=1000.00&cu=INR";
  const srcPngBuf = makeQrPngBuffer(payUrl, { scale: 6, margin: 4 });
  const srcPng = PNG.sync.read(srcPngBuf);

  const shortRes = stampQrBatchBanner(srcPngBuf, {
    batchNumber: 1,
    pilgrimNames: ["Ravi Kumar", "Sita Devi"],
    contactPerson: "Tarun Shetty",
  });
  assert.equal(shortRes.stamped, true);
  assert.ok(shortRes.bannerHeight > 30);

  const shortOut = PNG.sync.read(shortRes.pngBuffer);
  assert.equal(shortOut.width, srcPng.width);
  assert.equal(shortOut.height, srcPng.height + shortRes.bannerHeight);
  // Original QR region must be 100% byte-for-byte identical.
  assert.equal(
    shortOut.data.subarray(shortRes.bannerHeight * shortOut.width * 4).compare(srcPng.data),
    0,
  );
  // Top strip background is plain white (255,255,255,255).
  assert.deepEqual(Array.from(shortOut.data.subarray(0, 4)), [255, 255, 255, 255]);
  // Decoded UPI payload stays identical.
  const decoded = jsQR(new Uint8ClampedArray(shortOut.data), shortOut.width, shortOut.height)?.data;
  assert.equal(decoded, payUrl);

  // Long two-pilgrim names wrap cleanly without modifying QR pixels.
  const longRes = stampQrBatchBanner(srcPngBuf, {
    batchNumber: 7,
    pilgrimNames: ["Venkata Subramanian", "Padmavathi Devi"],
  });
  assert.equal(longRes.stamped, true);
  const longOut = PNG.sync.read(longRes.pngBuffer);
  assert.equal(
    longOut.data.subarray(longRes.bannerHeight * longOut.width * 4).compare(srcPng.data),
    0,
  );

  // Corrupt input falls back safely to original buffer.
  const badBuf = Buffer.from("not-a-png-buffer-at-all-1234567890");
  const badRes = stampQrBatchBanner(badBuf, { batchNumber: 1, pilgrimNames: "Ravi" });
  assert.equal(badRes.stamped, false);
  assert.equal(badRes.pngBuffer, badBuf);

  // Per-recipient sequencer increments sequentially and resets after TTL idle.
  let now = 1_000_000;
  const seq = createRecipientBatchSequencer({ resetAfterMs: 60_000, nowFn: () => now });
  assert.equal(seq.next("919999999999"), 1);
  assert.equal(seq.next("919999999999"), 2);
  assert.equal(seq.next("918888888888"), 1);
  now += 61_000;
  assert.equal(seq.next("919999999999"), 1);
});

test("bridge numbers queued QRs sequentially per recipient without burning numbers on duplicate clicks", async () => {
  const { PNG } = require("pngjs");
  const masterToken = "b".repeat(48);
  const sent = [];
  const payUrl = "upi://pay?pa=ttd@jio&pn=TTD&tr=TTDREF90812&am=1000.00&cu=INR";
  const qrPngBuf = makeQrPngBuffer(payUrl, { scale: 6, margin: 4 });
  const qrDataUrl = `data:image/png;base64,${qrPngBuf.toString("base64")}`;

  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: masterToken,
    minSendIntervalMs: 10,
    enableQrBatchBanner: true,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••4406" }),
    sendImageFn: async (args) => {
      sent.push({
        number: args.whatsappNumber,
        batchNumber: args.batchNumber,
        payCode: args.payCode,
        caption: args.caption,
        size: args.pngBuffer.length,
        height: PNG.sync.read(args.pngBuffer).height,
      });
      return { messageId: `wamid.batch.${args.dedupKey}` };
    },
    logger: { log() {}, warn() {} },
  });

  try {
    const addr = await bridge.listen();
    const url = `http://127.0.0.1:${addr.port}`;
    const post = (body) => fetch(`${url}/send-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TTD-Bridge-Token": masterToken },
      body: JSON.stringify(body),
    }).then((r) => r.json());

    await post({
      whatsappNumber: "9876543210",
      contactPerson: "Buyer A",
      amountText: "₹1,000.00",
      dedupKey: "batch-k1",
      paymentDetails: { pilgrimNames: "Ravi Kumar, Sita Devi" },
      qrDataUrl,
    });
    // Duplicate dedupKey must NOT burn #2.
    await post({
      whatsappNumber: "9876543210",
      contactPerson: "Buyer A",
      amountText: "₹1,000.00",
      dedupKey: "batch-k1",
      paymentDetails: { pilgrimNames: "Ravi Kumar, Sita Devi" },
      qrDataUrl,
    });
    await post({
      whatsappNumber: "9876543210",
      contactPerson: "Buyer A",
      amountText: "₹1,000.00",
      dedupKey: "batch-k2",
      paymentDetails: { pilgrimNames: "Arjun Rao, Lakshmi Priya" },
      qrDataUrl,
    });
    await post({
      whatsappNumber: "9111223344",
      contactPerson: "Buyer B",
      amountText: "₹1,000.00",
      dedupKey: "batch-b1",
      paymentDetails: { pilgrimNames: "Kiran Babu, Ananya Reddy" },
      qrDataUrl,
    });

    assert.equal(sent.length, 3);
    assert.equal(sent[0].batchNumber, 1);
    assert.equal(sent[1].batchNumber, 2);
    assert.equal(sent[2].batchNumber, 1);
    assert.ok(sent[0].caption.includes("⚡ *PAY NOW — QR #1*"));
    assert.ok(sent[0].caption.includes(`\`ID: ${sent[0].payCode}\``));
    assert.ok(sent[0].caption.includes(payUrl));
    assert.ok(sent[1].caption.includes("⚡ *PAY NOW — QR #2*"));
    assert.ok(sent[1].caption.includes(`\`ID: ${sent[1].payCode}\``));
    assert.notEqual(sent[0].payCode, sent[1].payCode);
    assert.ok(sent[0].height > PNG.sync.read(qrPngBuf).height);
  } finally {
    await bridge.close().catch(() => {});
  }
});

test("auto-confirmed booking status waits configured delay without blocking QR sends, deduplicates manual sends, and cancels on close", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-status-delay-"));
  const token = "status-delay-token-123456";
  const sentImages = [];
  const sentTexts = [];
  const logger = createBookingCsvLogger({ baseDir: tmpDir, logger: { log() {}, warn() {} } });
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    autoSendBookingStatus: true,
    autoStatusSuccessDelayMs: 180,
    qrHistoryDir: logger.logsDir,
    sentDedupFilePath: path.join(tmpDir, ".sent-qr-dedup.json"),
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (day) => logger.readBookings(day),
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••3210" }),
    sendImageFn: async (args) => {
      sentImages.push(args.dedupKey);
      return { messageId: `img-${sentImages.length}` };
    },
    sendTextFn: async ({ text, onDispatchStart, dedupKey }) => {
      onDispatchStart();
      sentTexts.push({ text, dedupKey, at: Date.now() });
      return { messageId: `txt-${sentTexts.length}` };
    },
    logger: { log() {}, warn() {} },
  });
  try {
    const addr = await bridge.listen();
    const base = `http://127.0.0.1:${addr.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
    const qrDataUrl = makeSamplePngDataUrl();

    // Seed QR recipient for delayed SUCCESS and immediate FAILED tickets
    for (const tid of ["DLY001", "DLY002", "DLY003"]) {
      const r = await fetch(`${base}/send-qr`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          whatsappNumber: "9876543210",
          contactPerson: "Buyer",
          amountText: "₹600",
          dedupKey: `qr-${tid}`,
          paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: tid },
          qrDataUrl,
        }),
      });
      assert.equal(r.status, 200);
    }

    // 1. SUCCESS is delayed and does NOT block concurrent QR sends
    const t0 = Date.now();
    const logOk = await fetch(`${base}/log-booking`, {
      method: "POST",
      headers,
      body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "DLY001", bookingRefNo: "AS10001", amountText: "₹600" }),
    });
    assert.equal(logOk.status, 200);

    // QR send during delay window succeeds immediately
    const qrDuringWait = await fetch(`${base}/send-qr`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Buyer",
        amountText: "₹600",
        dedupKey: "qr-during-delay",
        paymentDetails: { serviceLabel: "Special Entry Darshan", ticketId: "DLY099" },
        qrDataUrl,
      }),
    });
    assert.equal(qrDuringWait.status, 200);
    assert.equal(sentTexts.length, 0, "SUCCESS must not send before delay elapses");

    // 2. Manual send during delay window sends once and timer later deduplicates cleanly
    const logManual = await fetch(`${base}/log-booking`, {
      method: "POST",
      headers,
      body: JSON.stringify({ status: "SUCCESS", service: "Special Entry Darshan", ticketId: "DLY002", bookingRefNo: "AS10002", amountText: "₹600" }),
    });
    assert.equal(logManual.status, 200);
    const manualRes = await fetch(`${base}/dashboard/send-booking-status`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ticketId: "DLY002", status: "SUCCESS" }),
    });
    assert.equal(manualRes.status, 202);

    // 3. FAILED remains immediate
    const logFail = await fetch(`${base}/log-booking`, {
      method: "POST",
      headers,
      body: JSON.stringify({ status: "FAILED", service: "Special Entry Darshan", ticketId: "DLY003", bookingRefNo: "AS10003", amountText: "₹600" }),
    });
    assert.equal(logFail.status, 200);

    await new Promise((r) => setTimeout(r, 40));
    assert.ok(sentTexts.some((m) => m.dedupKey === "booking-status:DLY003:FAILED"), "FAILED must stay immediate");
    assert.ok(sentTexts.some((m) => m.dedupKey === "booking-status:DLY002:SUCCESS"), "manual send must work during wait");
    assert.ok(!sentTexts.some((m) => m.dedupKey === "booking-status:DLY001:SUCCESS"), "DLY001 must still be waiting");

    // Wait past the 180ms delay
    await new Promise((r) => setTimeout(r, 220));
    const dly1 = sentTexts.filter((m) => m.dedupKey === "booking-status:DLY001:SUCCESS");
    const dly2 = sentTexts.filter((m) => m.dedupKey === "booking-status:DLY002:SUCCESS");
    assert.equal(dly1.length, 1, "DLY001 should auto-send once after delay");
    assert.ok(dly1[0].at - t0 >= 165, "DLY001 must respect configured delay");
    assert.equal(dly2.length, 1, "DLY002 timer must not duplicate earlier manual send");
  } finally {
    await bridge.close().catch(() => {});
  }
});

test("H1: isAllowedOriginHeader rejects malformed chrome-extension:// origins with 403", async () => {
  assert.equal(isAllowedOriginHeader("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), true);
  assert.equal(isAllowedOriginHeader("chrome-extension://x"), false);
  assert.equal(isAllowedOriginHeader("chrome-extension://not-a-valid-id"), false);
  assert.equal(isAllowedOriginHeader("chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"), false);

  const token = "o".repeat(48);
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async () => ({ messageId: "m-origin" }),
  });
  const addr = await bridge.listen();
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    for (const badOrigin of ["chrome-extension://x", "chrome-extension://not-a-valid-id"]) {
      const res = await fetch(`${base}/health`, {
        headers: { "X-TTD-Bridge-Token": token, Origin: badOrigin },
      });
      assert.equal(res.status, 403, `expected 403 for ${badOrigin}`);
    }
    const okRes = await fetch(`${base}/health`, {
      headers: {
        "X-TTD-Bridge-Token": token,
        Origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    });
    assert.equal(okRes.status, 200);
  } finally {
    await bridge.close().catch(() => {});
  }
});

test("H3: booking log dedup survives truncated file and writes atomically under concurrency", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-dedup-atomic-"));
  try {
    const dedupFile = path.join(tmpDir, ".booking-log-dedup.json");
    fs.writeFileSync(dedupFile, '{"truncated": ', "utf8");
    const logger = createBookingCsvLogger({
      baseDir: tmpDir,
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });
    const jobs = [];
    for (let i = 0; i < 12; i += 1) {
      const id = `AT${String(i % 6).padStart(3, "0")}`;
      jobs.push(
        logger.logBooking({
          status: "SUCCESS",
          service: "Special Entry Darshan",
          ticketId: id,
          bookingRefNo: `REF${id}`,
          amountText: "₹600",
        }),
      );
    }
    const results = await Promise.all(jobs);
    const written = results.filter((r) => !r.duplicate);
    assert.equal(written.length, 6, "expected exactly 6 unique CSV rows across 12 concurrent calls");

    const parsed = JSON.parse(fs.readFileSync(dedupFile, "utf8"));
    assert.equal(Object.keys(parsed).length, 6);
    const leftovers = fs.readdirSync(tmpDir).filter((f) => f.endsWith(".tmp"));
    assert.deepEqual(leftovers, [], "no leftover atomic temp files");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("H4: SSE /dashboard/stream enforces MAX_SSE_CLIENTS cap and frees slots on close", async () => {
  const token = "s".repeat(48);
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async () => ({ messageId: "m-sse" }),
  });
  const addr = await bridge.listen();
  const base = `http://127.0.0.1:${addr.port}`;
  const controllers = [];
  const openStream = async () => {
    const controller = new AbortController();
    controllers.push(controller);
    const res = await fetch(`${base}/dashboard/stream`, {
      headers: { "X-TTD-Bridge-Token": token },
      signal: controller.signal,
    });
    return { res, controller };
  };
  try {
    const maxClients = MAX_SSE_CLIENTS;
    const opened = [];
    for (let i = 0; i < maxClients; i += 1) {
      opened.push(await openStream());
    }
    for (const s of opened) {
      assert.equal(s.res.status, 200);
    }
    const overflow = await fetch(`${base}/dashboard/stream`, {
      headers: { "X-TTD-Bridge-Token": token },
    });
    assert.equal(overflow.status, 429, "expected 429 once MAX_SSE_CLIENTS reached");

    for (const c of controllers) c.abort();
    await new Promise((r) => setTimeout(r, 80));

    const fresh = await openStream();
    assert.equal(fresh.res.status, 200, "slot should be freed after disconnects");
    fresh.controller.abort();
  } finally {
    for (const c of controllers) {
      try {
        c.abort();
      } catch (_) {}
    }
    await bridge.close().catch(() => {});
  }
});

test("customer payCode is random, never leaks backend ticketId/bookingRefNo, and links multi-QR status + quoted replies + restart recovery", async () => {
  assert.equal(normalizePayCode("  ab-12  "), "AB12");
  assert.equal(normalizePayCode("12"), "");
  const used = new Set(["1234", "5678"]);
  const generated = generateCustomerPayCode(used);
  assert.match(generated, /^\d{4}$/);
  assert.ok(!used.has(generated));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-paycode-multi-"));
  const token = "paycode-multi-token-123456";
  const sentImages = [];
  const sentTexts = [];
  const logger = createBookingCsvLogger({ baseDir: tmpDir, logger: { log() {}, warn() {} } });
  const payUrl1 = "upi://pay?pa=ttd@sbi&pn=TTD&tr=TR1111&am=1600.00&cu=INR";
  const payUrl2 = "upi://pay?pa=ttd@sbi&pn=TTD&tr=TR2222&am=1600.00&cu=INR";
  const qr1 = `data:image/png;base64,${makeQrPngBuffer(payUrl1).toString("base64")}`;
  const qr2 = `data:image/png;base64,${makeQrPngBuffer(payUrl2).toString("base64")}`;

  const makeBridge = () => createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    minSendIntervalMs: 0,
    enableQrBatchBanner: true,
    autoSendBookingStatus: true,
    autoStatusSuccessDelayMs: 0,
    qrHistoryDir: tmpDir,
    sentDedupFilePath: path.join(tmpDir, "sent-dedup.json"),
    getSocketState: () => ({ connected: true, selfPhoneMasked: "+91••••0000" }),
    sendImageFn: async (args) => {
      const id = `QR-MSG-${sentImages.length + 1}`;
      sentImages.push({ ...args, messageId: id });
      return { messageId: id };
    },
    sendTextFn: async (args) => {
      const id = `ST-MSG-${sentTexts.length + 1}`;
      sentTexts.push({ ...args, messageId: id });
      return { messageId: id };
    },
    logBookingFn: (entry) => logger.logBooking(entry),
    getDashboardBookingsFn: (dateStamp) => logger.readBookings(dateStamp),
    logger: { log() {}, warn() {}, error() {} },
  });

  let bridgeA = makeBridge();
  let bridgeB = null;
  try {
    const addrA = await bridgeA.listen();
    const baseA = `http://127.0.0.1:${addrA.port}`;
    const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };

    // Send 2 QRs to the SAME WhatsApp number
    const r1 = await (await fetch(`${baseA}/send-qr`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Shivashankar 1",
        amountText: "₹1,600.00",
        timerText: "Approve payment within 09:59 mins",
        dedupKey: "multi-qr-1",
        paymentDetails: {
          serviceLabel: "Sri Srinivasa Divyaanugraha Homam (Sapthagiri Gau Pradakshina Shala)",
          ticketId: "6765367",
          pilgrimCount: 2,
          pilgrimNames: "K Ranjitha, A Bharata",
        },
        qrDataUrl: qr1,
      }),
    })).json();
    const r2 = await (await fetch(`${baseA}/send-qr`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Shivashankar 2",
        amountText: "₹1,600.00",
        timerText: "Approve payment within 09:59 mins",
        dedupKey: "multi-qr-2",
        paymentDetails: {
          serviceLabel: "Sri Srinivasa Divyaanugraha Homam (Sapthagiri Gau Pradakshina Shala)",
          ticketId: "6765368",
          pilgrimCount: 2,
          pilgrimNames: "Ramesh Kumar, Sita Devi",
        },
        qrDataUrl: qr2,
      }),
    })).json();

    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.match(String(r1.payCode), /^\d{4}$/);
    assert.match(String(r2.payCode), /^\d{4}$/);
    assert.notEqual(r1.payCode, r2.payCode, "two QRs for the same customer must get distinct payCodes");
    assert.equal(sentImages.length, 2);
    assert.ok(sentImages[0].caption.includes(`⚡ *PAY NOW — QR #1* • \`ID: ${r1.payCode}\``));
    assert.ok(sentImages[1].caption.includes(`⚡ *PAY NOW — QR #2* • \`ID: ${r2.payCode}\``));
    assert.ok(!sentImages[0].caption.includes("6765367"), "QR #1 caption must not expose backend ticketId");
    assert.ok(!sentImages[1].caption.includes("6765368"), "QR #2 caption must not expose backend ticketId");
    assert.ok(!sentImages[0].caption.includes("Sapthagiri Gau Pradakshina Shala"), "verbose hall parenthetical should be stripped");
    assert.ok(!sentImages[0].caption.includes("👥 K Ranjitha, A Bharata"), "pilgrim names line is commented out in QR caption");

    // Confirm QR #1 on bridgeA -> must match QR #1, ID: r1.payCode, and quote QR-MSG-1
    await fetch(`${baseA}/log-booking`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        status: "SUCCESS",
        service: "Sri Srinivasa Divyaanugraha Homam (Sapthagiri Gau Pradakshina Shala)",
        ticketId: "6765367",
        bookingRefNo: "IS26122500999",
        amountText: "₹1,600",
      }),
    });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(sentTexts.length, 1);
    assert.ok(sentTexts[0].text.includes(`✅ *CONFIRMED — QR #1* • \`ID: ${r1.payCode}\``));
    assert.ok(sentTexts[0].text.includes("_Paid & confirmed — you can pay the next QR now._"));
    assert.ok(!sentTexts[0].text.includes("6765367"), "status message must not expose backend ticketId");
    assert.ok(!sentTexts[0].text.includes("IS26122500999"), "status message must not expose backend bookingRefNo");
    assert.equal(sentTexts[0].quotedMessageId, "QR-MSG-1", "status message must quote original QR message");

    // Restart bridge and confirm QR #2 -> must recover payCode, batchNumber, and qrMessageId from persisted QR history
    await bridgeA.close();
    bridgeA = null;
    bridgeB = makeBridge();
    const addrB = await bridgeB.listen();
    const baseB = `http://127.0.0.1:${addrB.port}`;
    await fetch(`${baseB}/log-booking`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        status: "FAILED",
        service: "Sri Srinivasa Divyaanugraha Homam",
        ticketId: "6765368",
        bookingRefNo: "IS26122501000",
        amountText: "₹1,600",
      }),
    });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(sentTexts.length, 2);
    assert.ok(sentTexts[1].text.includes(`❌ *PAYMENT FAILED — QR #2* • \`ID: ${r2.payCode}\``));
    assert.ok(!sentTexts[1].text.includes("6765368"));
    assert.ok(!sentTexts[1].text.includes("IS26122501000"));
    assert.equal(sentTexts[1].quotedMessageId, "QR-MSG-2", "restart recovery must preserve qrMessageId for quoted reply");
  } finally {
    if (bridgeA) await bridgeA.close().catch(() => {});
    if (bridgeB) await bridgeB.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("stampQrBatchBanner renders payCode in header strip while preserving original QR pixels byte-for-byte", () => {
  const { stampQrBatchBanner } = require("../lib/qr-batch-banner");
  const payUrl = "upi://pay?pa=ttd@sbi&pn=TTD&tr=TR9999&am=1600.00&cu=INR";
  const srcPngBuf = makeQrPngBuffer(payUrl);
  const srcPng = PNG.sync.read(srcPngBuf);

  const stamped = stampQrBatchBanner(srcPngBuf, {
    batchNumber: 2,
    payCode: "4821",
    pilgrimNames: "K Ranjitha, A Bharata",
  });
  assert.equal(stamped.stamped, true);
  assert.ok(stamped.bannerHeight > 0);
  const outPng = PNG.sync.read(stamped.pngBuffer);
  assert.equal(outPng.width, srcPng.width);
  assert.equal(outPng.height, srcPng.height + stamped.bannerHeight);
  const rowBytes = srcPng.width * 4;
  const origBody = outPng.data.subarray(stamped.bannerHeight * rowBytes);
  assert.equal(Buffer.compare(origBody, srcPng.data), 0, "original QR pixels must remain untouched byte-for-byte");
  assert.equal(extractVerifiedUpiPayUrlFromPng(stamped.pngBuffer, "₹1,600.00"), payUrl);
});

test("extractReceiptDeliveryUpdates parses single and batched WhatsApp CB:receipt stanzas safely", () => {
  // Single delivery receipt (no type attr)
  assert.deepEqual(
    extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_A", from: "12345@lid", recipient: "919876543210@s.whatsapp.net" } }),
    [{ messageId: "3EB0_A", statusCode: 3 }],
  );
  // Batched read receipt with <list><item id=.../></list>
  assert.deepEqual(
    extractReceiptDeliveryUpdates({
      tag: "receipt",
      attrs: { id: "3EB0_1", type: "read", from: "12345@lid" },
      content: [{ tag: "list", content: [{ tag: "item", attrs: { id: "3EB0_2" } }, { tag: "item", attrs: { id: "3EB0_3" } }] }],
    }),
    [
      { messageId: "3EB0_1", statusCode: 4 },
      { messageId: "3EB0_2", statusCode: 4 },
      { messageId: "3EB0_3", statusCode: 4 },
    ],
  );
  // Played receipt -> statusCode 4; sender receipt -> statusCode 2
  assert.deepEqual(extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_P", type: "played" } }), [{ messageId: "3EB0_P", statusCode: 4 }]);
  assert.deepEqual(extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_S", type: "sender" } }), [{ messageId: "3EB0_S", statusCode: 2 }]);
  // Ignored receipt types & errors
  assert.deepEqual(extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_X", type: "read-self" } }), []);
  assert.deepEqual(extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_X", type: "retry" } }), []);
  assert.deepEqual(extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_X", type: "inactive" } }), []);
  assert.deepEqual(extractReceiptDeliveryUpdates({ tag: "receipt", attrs: { id: "3EB0_X", error: "479" } }), []);
});
