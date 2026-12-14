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
  decodePngDataUrl,
  createBridgeServer,
  createMemoryCacheStore,
  createSentMessageStore,
  createJidResolver,
  classifyDisconnectReason,
  computeReconnectDelayMs,
  parseSevaMetadata,
  parsePaymentTimerSeconds,
  formatBufferedTimerText,
  buildCaption,
  parseInrMinorUnits,
  validateVerifiedUpiPayUrl,
  extractVerifiedUpiPayUrlFromPng,
  parseAndValidateBookingLogRequest,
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

function makeQrPngBuffer(text) {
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
      const value = dark ? 0 : 255;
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
    assert.equal(sentCalls.length, 1);
    assert.equal(sentCalls[0].jid, "919876543210@s.whatsapp.net");
    assert.ok(sentCalls[0].caption.includes("🧾 *TTD PAYMENT RECEIPT*"));
    assert.ok(sentCalls[0].caption.includes("_Tirumala Tirupati Devasthanams_"));
    assert.ok(sentCalls[0].caption.includes("🎫 *Ticket:* `#5677381`"));
    assert.ok(sentCalls[0].caption.includes("📅 *Slot:* 15 Dec 2026 • 09:00 AM"));
    assert.ok(sentCalls[0].caption.includes("👤 *Customer:* Tarun Shetty"));
    assert.ok(sentCalls[0].caption.includes("🛕 *Service:* Special Entry Darshan (×2)"));
    assert.ok(sentCalls[0].caption.includes("👥 *Pilgrims (2):* Ravi Kumar, Sita Devi"));
    assert.ok(sentCalls[0].caption.includes("💰 *TOTAL: ₹250.00*"));
    assert.ok(sentCalls[0].caption.includes("⏳ *Pay within: 06:27 mins*"));
    assert.ok(!sentCalls[0].caption.includes("08:57"), "WhatsApp caption timer must subtract 2.5 mins buffer");
    assert.ok(sentCalls[0].caption.includes("> _Pay via Official UPI — Tap link below or scan QR:_"));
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
  assert.ok(caption.includes("Tap link below or scan QR"));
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
  assert.ok(caption.includes("Pay within: 07:26 mins"));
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
      html.includes('html[data-theme="console"]') &&
      html.includes('html[data-theme="dark"]') &&
      html.includes('html[data-theme="white"]'),
      "dashboard UI must define Console, Dark, and White themes"
    );
    assert.ok(
      html.includes('data-theme-choice="console"') &&
      html.includes('data-theme-choice="dark"') &&
      html.includes('data-theme-choice="white"'),
      "dashboard UI must render theme switcher buttons for Console, Dark, and White"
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
  const attrMatches = [...html.matchAll(/data-(qr-filter|qr-count|csv-filter|csv-count|theme-choice)="([^"]+)"/g)];
  for (const m of attrMatches) {
    const el = makeEl("button");
    el.setAttribute(`data-${m[1]}`, m[2]);
  }

  let streamInstance = null;
  let copiedText = "";
  const createdIntervals = [];
  const baseNow = Date.now();
  const sampleSnap = {
    ok: true,
    generatedAt: baseNow,
    socket: { connected: true, selfPhoneMasked: "••••4406", terminalError: "", linkingQr: null },
    stats: { queuedCount: 1, maxQueueDepth: 20, minSendIntervalMs: 350, avgSendDurationMs: 900, sentDedupCount: 1, sentTotal: 2, failedTotal: 1, dedupTotal: 0 },
    queueJobs: [{ jobId: 3, state: "active", queuePosition: 1 }],
    recentQr: [
      {
        seq: 3, status: "SENT", queuePosition: 0,
        recipientLabel: "+91 98765 43210 (Tarun Shetty)",
        serviceLabel: "Kalyanotsavam (Srivari Temple)", serviceCode: "ARJITHA", sevaName: "Kalyanotsavam", templeLabel: "Srivari Temple",
        dateLabel: "24 Dec 2026", slotLabel: "09:00 AM", ticketId: "90810", amountText: "₹1,000",
        timerText: "Approve payment within 01:30", paymentExpiresAt: baseNow + 90_000,
        enqueuedAt: baseNow - 20_000, startedAt: baseNow - 19_000, settledAt: baseNow - 18_100, durationMs: 900,
        dedupHits: 0, deliveryAck: 3, repliedAt: baseNow - 5_000, messageId: "wamid.1", error: "",
      },
      {
        seq: 2, status: "SENT", queuePosition: 0,
        recipientLabel: "+91 98765 43210 (Tarun Shetty)",
        serviceLabel: "Special Entry Darshan", serviceCode: "SED", sevaName: "Special Entry Darshan", templeLabel: "",
        dateLabel: "24 Dec 2026", slotLabel: "10:00 AM", ticketId: "90809", amountText: "₹600",
        timerText: "Approve payment within 05:00", paymentExpiresAt: baseNow + 240_000,
        enqueuedAt: baseNow - 90_000, startedAt: baseNow - 89_000, settledAt: baseNow - 88_000, durationMs: 1000,
        dedupHits: 0, deliveryAck: 4, repliedAt: 0, messageId: "wamid.2", error: "",
      },
      {
        seq: 1, status: "FAILED", queuePosition: 0,
        recipientLabel: "+91 94480 66778 (Raghav)",
        serviceLabel: "Sri Padmavathi Darshan", serviceCode: "SPAT", sevaName: "Sri Padmavathi Darshan", templeLabel: "",
        dateLabel: "25 Dec 2026", slotLabel: "11:00 AM", ticketId: "90808", amountText: "₹300",
        timerText: "", paymentExpiresAt: 0,
        enqueuedAt: baseNow - 120_000, startedAt: baseNow - 119_000, settledAt: baseNow - 118_000, durationMs: 1000,
        dedupHits: 0, deliveryAck: 0, repliedAt: 0, messageId: null, error: "Recipient not registered",
      },
    ],
    bookings: {
      dateStamp: "2026-12-14",
      fileName: "bookings-2026-12-14.csv",
      exists: true,
      availableDates: ["2026-12-14"],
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
    getElementById(id) { return elementsById.get(id) || null; },
    createElement(tag) { return makeEl(tag); },
    createElementNS(_ns, tag) { return makeEl(tag); },
    createTextNode(t) { return { textContent: String(t ?? ""), children: [] }; },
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

  const ctx = vm.createContext({
    document: mockDoc,
    window: { location: { href: "" } },
    navigator: { clipboard: { writeText: async (txt) => { copiedText = txt; } } },
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => 100 },
    URLSearchParams,
    URL: { createObjectURL: () => "blob:1", revokeObjectURL() {} },
    Blob: class { constructor(parts) { this.parts = parts; } },
    EventSource: class {
      constructor() { this.readyState = 1; this._l = {}; streamInstance = this; }
      addEventListener(k, fn) { (this._l[k] = this._l[k] || []).push(fn); }
      close() { this.readyState = 2; }
    },
    fetch: async () => ({ ok: true, json: async () => sampleSnap }),
    setTimeout,
    clearTimeout,
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      id.unref?.();
      createdIntervals.push(id);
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

    // 2. Dedicated whatsapp_status column + customer grouping button + focus banner
    const qrRows = elementsById.get("qrTableBody").children;
    assert.equal(qrRows.length, 3);
    assert.equal(qrRows[0].children.length, 9, "QR table must render 9 columns including whatsapp_status");
    const waStatusCell = qrRows[0].children[2];
    const timingCell = qrRows[0].children[8];
    assert.equal(waStatusCell.textContent.includes("✓✓ delivered"), true);
    assert.equal(waStatusCell.textContent.includes("💬 replied"), true);
    assert.equal(timingCell.textContent.includes("✓✓ delivered"), false, "delivery tick must live in dedicated whatsapp_status column");
    assert.equal(qrRows[2].children[2].textContent.includes("not sent"), true);
    assert.equal(qrRows[0].textContent.includes("2x"), true);

    // Click customer button in first row to filter both rows for Tarun (col index 3 after whatsapp_status)
    const recipCellBtn = qrRows[0].children[3].children[0];
    recipCellBtn.click();
    assert.equal(elementsById.get("customerFocusBar").hidden, false);
    assert.equal(elementsById.get("qrTableBody").children.length, 2);
    elementsById.get("clearCustomerFocusBtn").click();
    assert.equal(elementsById.get("customerFocusBar").hidden, true);
    assert.equal(elementsById.get("qrTableBody").children.length, 3);

    // 4. Clicking an urgent expiring card while FAILED filter is active clears incompatible filter & pins row
    elementsById.get("urgentFilterFailedBtn").click();
    assert.equal(elementsById.get("qrTableBody").children.length, 1);
    elementsById.get("urgentList").children[0].click();
    assert.equal(elementsById.get("qrTableBody").children.length, 3);
    assert.equal(elementsById.get("qrTableBody").children[0].classList.contains("row-linked"), true);

    // 3. Seva & Temple breakdown panel + Copy EOD Summary (zero PII)
    elementsById.get("sevaToggleBtn").click();
    assert.equal(elementsById.get("sevaPanel").hidden, false);
    assert.equal(elementsById.get("sevaTableBody").children.length, 3);

    elementsById.get("copyEodBtn").click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(copiedText.includes("*TTD Booking EOD Summary — 2026-12-14*"), true);
    assert.equal(copiedText.includes("Total Collected: ₹600"), true);
    assert.equal(copiedText.includes("Kalyanotsavam (Srivari Temple)"), true);
    assert.equal(copiedText.includes("98765"), false, "EOD summary must contain zero phone numbers");
    assert.equal(copiedText.includes("Tarun"), false, "EOD summary must contain zero customer names");
  } finally {
    for (const id of createdIntervals) clearInterval(id);
  }
});
