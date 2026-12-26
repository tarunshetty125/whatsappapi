const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { PNG } = require("pngjs");
const { createBridgeServer } = require("../lib/bridge-core");
const { renderDashboardHtml } = require("../lib/dashboard");

function makeTinyPngDataUrl() {
  const png = new PNG({ width: 40, height: 40 });
  png.data.fill(255);
  return `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
}

test("POST /send-booking-card sends PNG once, quotes QR, suppresses 30s auto-text, tracks read ticks, and populates separate dashboard Booking Cards table", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-cards-test-"));
  const sentImages = [];
  const sentTexts = [];
  const token = "c".repeat(48);
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    qrHistoryDir: tmpDir,
    autoSendBookingStatus: true,
    autoStatusSuccessDelayMs: 120,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async (args) => {
      sentImages.push(args);
      return { messageId: `img-${sentImages.length}`, statusCode: 2 };
    },
    sendTextFn: async (args) => {
      sentTexts.push(args);
      return { messageId: `txt-${sentTexts.length}`, statusCode: 2 };
    },
    logBookingFn: async (entry) => ({
      ok: true,
      duplicate: false,
      fileName: `bookings-${new Date().toISOString().slice(0, 10)}.csv`,
      entry,
    }),
  });

  const addr = await bridge.listen();
  const base = `http://127.0.0.1:${addr.port}`;
  const headers = {
    "Content-Type": "application/json",
    "X-TTD-Bridge-Token": token,
  };
  const pngDataUrl = makeTinyPngDataUrl();

  try {
    // 1. Auth required
    const unauth = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(unauth.status, 401);

    // 2. Reject invalid PNG
    const badPng = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        outcome: "SUCCESS",
        cardDataUrl: "data:image/png;base64,notapng",
      }),
    });
    assert.equal(badPng.status, 400);

    // 3. Seed QR so recipient payCode & quotedMessageId exist
    const qrRes = await fetch(`${base}/send-qr`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Test Pilgrim",
        amountText: "₹1,600",
        qrDataUrl: pngDataUrl,
        dedupKey: "qr-card-test-1",
        paymentDetails: { ticketId: "777001", serviceLabel: "Arjitha Seva" },
      }),
    });
    assert.equal(qrRes.status, 200);
    const qrJson = await qrRes.json();
    assert.ok(qrJson.payCode);

    // 4. Trigger /log-booking SUCCESS (starts 120ms auto-text timer)
    const logRes = await fetch(`${base}/log-booking`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        status: "SUCCESS",
        service: "Arjitha Seva",
        ticketId: "777001",
        bookingRefNo: "AS26122600001",
        amountText: "₹1,600",
      }),
    });
    assert.equal(logRes.status, 200);

    // 5. Immediately send booking card PNG -> must cancel 120ms auto-text timer & quote QR
    const cardRes = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Test Pilgrim",
        outcome: "SUCCESS",
        service: "Arjitha Seva",
        ticketId: "777001",
        bookingRefNo: "AS26122600001",
        cardDataUrl: pngDataUrl,
        dedupKey: "booking-card:777001:SUCCESS",
      }),
    });
    assert.equal(cardRes.status, 200);
    const cardJson = await cardRes.json();
    assert.equal(cardJson.ok, true);
    assert.equal(cardJson.duplicate, false);
    assert.equal(sentImages.length, 2);
    assert.equal(sentImages[1].quotedMessageId, "img-1");
    assert.equal(sentImages[1].caption, "Confirmed");
    assert.ok(!sentImages[1].caption.includes("777001"), "caption must not leak ticketId");
    assert.ok(!sentImages[1].caption.includes("AS26122600001"), "caption must not leak bookingRefNo");

    // 6. Duplicate click suppressed
    const dupRes = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        outcome: "SUCCESS",
        ticketId: "777001",
        cardDataUrl: pngDataUrl,
        dedupKey: "booking-card:777001:SUCCESS",
      }),
    });
    const dupJson = await dupRes.json();
    assert.equal(dupJson.duplicate, true);
    assert.equal(sentImages.length, 2);

    // 7. Wait past 120ms auto-text delay -> ZERO duplicate text sent
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(sentTexts.length, 0, "auto-text timer must be cancelled after sending card");

    // 8. Delivery & read ticks advance cleanly on booking card
    const ackRes = bridge.recordMessageDeliveryStatus({ messageId: "img-2", statusCode: 4 });
    assert.equal(ackRes.updated, true);
    assert.equal(ackRes.deliveryAck, 4);

    // 9. Dashboard snapshot exposes separate bookingCards array with no raw phone numbers + saved 0600 PNG
    const dashRes = await fetch(`${base}/dashboard/data`, { headers });
    const dash = await dashRes.json();
    assert.equal(dash.bookingCards.length, 1);
    assert.equal(dash.bookingCards[0].deliveryAck, 4);
    assert.equal(dash.bookingCards[0].recipientMasked, "••••3210");
    assert.equal(dash.bookingCards[0].hasPng, true);
    assert.ok(!JSON.stringify(dash.bookingCards).includes("9876543210"));

    const savedDay = dash.bookingCards[0].dayStamp;
    const savedSeq = dash.bookingCards[0].seq;
    const savedPngPath = path.join(tmpDir, `booking-cards-${savedDay}`, `card-${savedSeq}.png`);
    assert.ok(fs.existsSync(savedPngPath));
    assert.equal(fs.statSync(savedPngPath).mode & 0o777, 0o600);

    // 9b. Preview endpoint enforces auth, blocks traversal/bad params, and serves exact PNG bytes
    const unauthPreview = await fetch(`${base}/dashboard/booking-card-preview?dayStamp=${savedDay}&seq=${savedSeq}`);
    assert.equal(unauthPreview.status, 401);
    const badSeq = await fetch(`${base}/dashboard/booking-card-preview?dayStamp=${savedDay}&seq=../1`, { headers });
    assert.equal(badSeq.status, 400);
    const badDate = await fetch(`${base}/dashboard/booking-card-preview?dayStamp=2026-12-XX&seq=${savedSeq}`, { headers });
    assert.equal(badDate.status, 400);
    const okPreview = await fetch(`${base}/dashboard/booking-card-preview?dayStamp=${savedDay}&seq=${savedSeq}`, { headers });
    assert.equal(okPreview.status, 200);
    assert.equal(okPreview.headers.get("content-type"), "image/png");
    const previewBytes = Buffer.from(await okPreview.arrayBuffer());
    assert.deepEqual(previewBytes, fs.readFileSync(savedPngPath));

    // 10. Dashboard CSP allows blob: preview images and HTML compiles cleanly
    const dashHtmlRes = await fetch(`${base}/dashboard`);
    assert.ok(dashHtmlRes.headers.get("content-security-policy").includes("img-src 'self' blob:"));
    const html = renderDashboardHtml({ initialDate: "2026-12-26" });
    assert.ok(html.includes('id="navCardsBtn"'));
    assert.ok(html.includes('id="bookingCardsSection"'));
    assert.ok(html.includes('id="cardPreviewModal"'));
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, "expected inline dashboard script");
    new vm.Script(scriptMatch[1]);
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("POST /send-booking-card enforces dispatchStarted 409 lock, execution timeout, and cross-customer dedupKey separation when IDs are empty", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-cards-guard-"));
  const token = "d".repeat(48);
  let callCount = 0;
  let mode = "stall-post";
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    qrHistoryDir: tmpDir,
    sendExecutionTimeoutMs: 60,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async (args) => {
      callCount += 1;
      if (mode === "stall-post") {
        if (args.onDispatchStart) args.onDispatchStart();
        await new Promise((r) => setTimeout(r, 200));
        throw new Error("socket stalled");
      }
      if (args.onDispatchStart) args.onDispatchStart();
      return { messageId: `ok-${callCount}`, statusCode: 2 };
    },
  });
  const addr = await bridge.listen();
  const base = `http://127.0.0.1:${addr.port}`;
  const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
  const pngDataUrl = makeTinyPngDataUrl();
  try {
    // 1. Hung post-dispatch send times out via sendExecutionTimeoutMs and locks retry (409)
    const stallRes = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        outcome: "SUCCESS",
        service: "Accommodation",
        ticketId: "ACC501",
        cardDataUrl: pngDataUrl,
        dedupKey: "booking-card:ACC501:SUCCESS",
      }),
    });
    assert.equal(stallRes.status, 502);

    const retryBlocked = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        outcome: "SUCCESS",
        service: "Accommodation",
        ticketId: "ACC501",
        cardDataUrl: pngDataUrl,
        dedupKey: "booking-card:ACC501:SUCCESS",
      }),
    });
    assert.equal(retryBlocked.status, 409);

    // 2. Two different customers with missing ticketId/bookingRefNo do NOT collide on dedupKey
    mode = "ok";
    const c1 = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        outcome: "FAILED",
        service: "Accommodation",
        cardDataUrl: pngDataUrl,
        dedupKey: "booking-card:Accommodation:FAILED",
      }),
    });
    const c2 = await fetch(`${base}/send-booking-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9123456789",
        outcome: "FAILED",
        service: "Accommodation",
        cardDataUrl: pngDataUrl,
        dedupKey: "booking-card:Accommodation:FAILED",
      }),
    });
    assert.equal((await c1.json()).duplicate, false);
    assert.equal((await c2.json()).duplicate, false);
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
