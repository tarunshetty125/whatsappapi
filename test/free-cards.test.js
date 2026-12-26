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

test("Free Sevas isolated store supports stage -> dashboard Send, direct send, dedup, read ticks, zero PII on disk, and zero collision with bookingCards", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-free-cards-test-"));
  const sentImages = [];
  const token = "f".repeat(48);
  const bridge = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    qrHistoryDir: tmpDir,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async (args) => {
      if (args.onDispatchStart) args.onDispatchStart();
      sentImages.push(args);
      return { messageId: `free-img-${sentImages.length}`, statusCode: 2 };
    },
  });

  const addr = await bridge.listen();
  const base = `http://127.0.0.1:${addr.port}`;
  const headers = {
    "Content-Type": "application/json",
    "X-TTD-Bridge-Token": token,
  };
  const pngDataUrl = makeTinyPngDataUrl();

  try {
    // 1. Auth required on /free-sevas/stage and /dashboard/send-free-card
    const unauthStage = await fetch(`${base}/free-sevas/stage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(unauthStage.status, 401);

    const unauthDashSend = await fetch(`${base}/dashboard/send-free-card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seq: 1 }),
    });
    assert.equal(unauthDashSend.status, 401);

    // 2. Stage a free Senior Citizen (PLD) card -> READY, nothing sent yet
    const stageRes = await fetch(`${base}/free-sevas/stage`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        contactPerson: "Test Free Pilgrim",
        outcome: "SUCCESS",
        service: "Senior Citizen (PLD)",
        ticketId: "PLD9001",
        bookingRefNo: "PLDREF01",
        slotDate: "20 Jan 2027",
        slotTime: "09:00 AM",
        cardDataUrl: pngDataUrl,
        dedupKey: "free-card:PLD9001:SUCCESS",
      }),
    });
    assert.equal(stageRes.status, 200);
    const stageJson = await stageRes.json();
    assert.equal(stageJson.ok, true);
    assert.equal(stageJson.staged, true);
    assert.equal(stageJson.card.status, "READY");
    assert.equal(stageJson.card.canSend, true);
    assert.equal(sentImages.length, 0);

    const dayStamp = stageJson.card.dayStamp;
    const jsonFile = path.join(tmpDir, `free-cards-${dayStamp}.json`);
    const pngFile = path.join(tmpDir, `free-cards-${dayStamp}`, `card-${stageJson.card.seq}.png`);
    assert.ok(fs.existsSync(jsonFile));
    assert.ok(fs.existsSync(pngFile));
    assert.ok(!fs.readFileSync(jsonFile, "utf8").includes("9876543210"), "raw phone must never touch disk");
    assert.equal(fs.statSync(jsonFile).mode & 0o777, 0o600);
    assert.equal(fs.statSync(pngFile).mode & 0o777, 0o600);

    // 2b. Preview endpoint supports kind=free with auth, kind allowlist, and strict store isolation
    const unauthPreview = await fetch(`${base}/dashboard/booking-card-preview?kind=free&dayStamp=${dayStamp}&seq=${stageJson.card.seq}`);
    assert.equal(unauthPreview.status, 401);
    const badKind = await fetch(`${base}/dashboard/booking-card-preview?kind=qr&dayStamp=${dayStamp}&seq=${stageJson.card.seq}`, { headers });
    assert.equal(badKind.status, 400);
    const wrongStore = await fetch(`${base}/dashboard/booking-card-preview?kind=booking&dayStamp=${dayStamp}&seq=${stageJson.card.seq}`, { headers });
    assert.equal(wrongStore.status, 404);
    const okPreview = await fetch(`${base}/dashboard/booking-card-preview?kind=free&dayStamp=${dayStamp}&seq=${stageJson.card.seq}`, { headers });
    assert.equal(okPreview.status, 200);
    assert.equal(okPreview.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await okPreview.arrayBuffer()), fs.readFileSync(pngFile));

    // 3. Dashboard snapshot keeps Free Sevas completely isolated from Booking Cards
    const dashBefore = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(dashBefore.bookingCards.length, 0);
    assert.equal(dashBefore.freeCards.length, 1);
    assert.equal(dashBefore.freeCards[0].canSend, true);
    assert.equal(dashBefore.freeCards[0].recipientMasked, "••••3210");
    assert.ok(!JSON.stringify(dashBefore.freeCards).includes("9876543210"));

    // 4. Send staged card via dashboard POST /dashboard/send-free-card
    const sendRes = await fetch(`${base}/dashboard/send-free-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dayStamp, seq: stageJson.card.seq }),
    });
    assert.equal(sendRes.status, 200);
    const sendJson = await sendRes.json();
    assert.equal(sendJson.ok, true);
    assert.equal(sendJson.duplicate, false);
    assert.equal(sentImages.length, 1);
    assert.equal(sentImages[0].quotedMessageId, null);
    assert.equal(sentImages[0].caption, "Confirmed");
    assert.ok(!sentImages[0].caption.includes("QR #"), "free caption must not include paid QR number");
    assert.ok(!sentImages[0].caption.includes("PLD9001"), "free caption must not leak ticketId");
    assert.ok(!sentImages[0].caption.includes("PLDREF01"), "free caption must not leak bookingRefNo");

    // 5. Double-click / duplicate send suppressed
    const dupRes = await fetch(`${base}/dashboard/send-free-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dayStamp, seq: stageJson.card.seq }),
    });
    const dupJson = await dupRes.json();
    assert.equal(dupJson.duplicate, true);
    assert.equal(sentImages.length, 1);

    // 6. Read ticks advance cleanly on free card without leaking into bookingCards
    const ackRes = bridge.recordMessageDeliveryStatus({ messageId: "free-img-1", statusCode: 4 });
    assert.equal(ackRes.updated, true);
    assert.equal(ackRes.deliveryAck, 4);

    const dashAfter = await (await fetch(`${base}/dashboard/data`, { headers })).json();
    assert.equal(dashAfter.freeCards[0].deliveryAck, 4);
    assert.equal(dashAfter.freeCards[0].canSend, false);
    assert.equal(dashAfter.bookingCards.length, 0);

    // 7. Direct /free-sevas/send works for Srivari Seva
    const directRes = await fetch(`${base}/free-sevas/send`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9123456789",
        contactPerson: "Test Srivari",
        outcome: "SUCCESS",
        service: "Srivari Seva",
        ticketId: "SRV555",
        cardDataUrl: pngDataUrl,
        dedupKey: "free-card:SRV555:SUCCESS",
      }),
    });
    assert.equal(directRes.status, 200);
    const directJson = await directRes.json();
    assert.equal(directJson.card.status, "SENT");
    assert.equal(sentImages.length, 2);

    // 8. Dashboard HTML compiles cleanly and contains isolated Free Sevas tab/table
    const html = renderDashboardHtml({ initialDate: dayStamp });
    assert.ok(html.includes('id="navFreeBtn"'));
    assert.ok(html.includes('id="freeSevasSection"'));
    assert.ok(html.includes('id="freeSevasTableBody"'));
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch);
    new vm.Script(scriptMatch[1]);
  } finally {
    await bridge.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Free Sevas blocks retry after dispatchStarted and returns 409 when restart clears in-memory recipient", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttd-free-cards-restart-"));
  const token = "e".repeat(48);
  let failMode = "pre";
  const bridge1 = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    qrHistoryDir: tmpDir,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async (args) => {
      if (failMode === "post") {
        if (args.onDispatchStart) args.onDispatchStart();
        throw new Error("Socket dropped mid-send");
      }
      throw new Error("Pre-dispatch offline");
    },
  });
  const addr1 = await bridge1.listen();
  const base1 = `http://127.0.0.1:${addr1.port}`;
  const headers = { "Content-Type": "application/json", "X-TTD-Bridge-Token": token };
  const pngDataUrl = makeTinyPngDataUrl();

  let dayStamp = "";
  let preSeq = 0;
  let postSeq = 0;
  try {
    // Stage one card that stays READY across restart
    const staged = await (
      await fetch(`${base1}/free-sevas/stage`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          whatsappNumber: "9876543210",
          outcome: "SUCCESS",
          service: "Angapradakshinam (APD)",
          ticketId: "APD101",
          cardDataUrl: pngDataUrl,
        }),
      })
    ).json();
    dayStamp = staged.card.dayStamp;
    preSeq = staged.card.seq;

    // Pre-dispatch failure remains retryable (canSend: true)
    const failPre = await fetch(`${base1}/dashboard/send-free-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dayStamp, seq: preSeq }),
    });
    assert.equal(failPre.status, 502);
    const afterPre = await (await fetch(`${base1}/dashboard/data`, { headers })).json();
    const recPre = afterPre.freeCards.find((c) => c.seq === preSeq);
    assert.equal(recPre.dispatchStarted, false);
    assert.equal(recPre.canSend, true);

    // Post-dispatch failure locks retry (canSend: false, 409 on retry)
    failMode = "post";
    const failPost = await fetch(`${base1}/free-sevas/send`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        whatsappNumber: "9876543210",
        outcome: "SUCCESS",
        service: "Srivari Seva",
        ticketId: "SRV202",
        cardDataUrl: pngDataUrl,
      }),
    });
    assert.equal(failPost.status, 502);
    const afterPost = await (await fetch(`${base1}/dashboard/data`, { headers })).json();
    const recPost = afterPost.freeCards.find((c) => c.ticketId === "SRV202");
    postSeq = recPost.seq;
    assert.equal(recPost.dispatchStarted, true);
    assert.equal(recPost.canSend, false);

    const retryBlocked = await fetch(`${base1}/dashboard/send-free-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dayStamp, seq: postSeq }),
    });
    assert.equal(retryBlocked.status, 409);
  } finally {
    await bridge1.close().catch(() => {});
  }

  // Restarted bridge has cleared in-memory recipient phones -> 409 re-save prompt
  const bridge2 = createBridgeServer({
    host: "127.0.0.1",
    port: 0,
    expectedToken: token,
    qrHistoryDir: tmpDir,
    getSocketState: () => ({ connected: true, selfPhoneMasked: "••••1234" }),
    sendImageFn: async () => ({ messageId: "should-not-send", statusCode: 2 }),
  });
  const addr2 = await bridge2.listen();
  const base2 = `http://127.0.0.1:${addr2.port}`;
  try {
    const afterRestart = await fetch(`${base2}/dashboard/send-free-card`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dayStamp, seq: preSeq }),
    });
    assert.equal(afterRestart.status, 409);
  } finally {
    await bridge2.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
