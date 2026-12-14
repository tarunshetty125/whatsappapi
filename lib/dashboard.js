function escapeHtmlText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeInlineScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/**
 * Render the standalone local monitor matching the reference SQL Console UI (zero Chrome extension coupling).
 */
function renderDashboardHtml({
  dashboardToken = "",
  initialDateStamp = "",
  host = "127.0.0.1",
  port = 3847,
} = {}) {
  const safeHost = escapeHtmlText(host);
  const safePort = escapeHtmlText(String(port));
  const safeInitialDate = escapeHtmlText(initialDateStamp || "today");
  const bootConfigJson = escapeInlineScriptJson({
    token: String(dashboardToken || ""),
    initialDate: String(initialDateStamp || ""),
  });

  return `<!doctype html>
<html lang="en" data-theme="console">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>TTD Booking Monitor — SQL Console</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <script>
    (function () {
      try {
        var saved = localStorage.getItem('ttd_dash_theme');
        if (saved === 'console' || saved === 'dark' || saved === 'white') {
          document.documentElement.setAttribute('data-theme', saved);
        } else {
          document.documentElement.setAttribute('data-theme', 'console');
        }
      } catch (_) {
        document.documentElement.setAttribute('data-theme', 'console');
      }
    })();
  </script>
  <style>
    :root, html[data-theme="console"] {
      --bg:#07090C;--dot:#151C27;--panel:#0C1015;--ed:#090C11;--line:#2A3547;--line2:#1B2331;--tx:#D8DEE9;--mut:#8593A8;--hov:#111823;--acc:#5EEAD4;--acc-ink:#04120F;--ok:#4ADE80;--bad:#F87171;--wait:#FBBF24;--run:#60A5FA;--k:#C4A7FF;--s:#86EFAC;--f:#7DD3FC;--n:#FCD34D;--tick:#3F516B;--flash:rgba(94,234,212,.12);
      color-scheme:dark;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);
    }
    html[data-theme="dark"] {
      --bg:#060608;--dot:#18181D;--panel:#0D0D10;--ed:#08080A;--line:#2C2C36;--line2:#1D1D24;--tx:#F4F4F5;--mut:#A1A1AA;--hov:#141418;--acc:#5EEAD4;--acc-ink:#04120F;--ok:#4ADE80;--bad:#F87171;--wait:#FBBF24;--run:#60A5FA;--k:#C4A7FF;--s:#86EFAC;--f:#7DD3FC;--n:#FCD34D;--tick:#52525E;--flash:rgba(94,234,212,.12);
      color-scheme:dark;
    }
    html[data-theme="white"] {
      --bg:#F4F6F9;--dot:#DDE2EA;--panel:#FFFFFF;--ed:#F1F4F8;--line:#AEB8C7;--line2:#DCE1EA;--tx:#141A24;--mut:#566073;--hov:#EEF2F7;--acc:#0F766E;--acc-ink:#FFFFFF;--ok:#15803D;--bad:#B91C1C;--wait:#92400E;--run:#1D4ED8;--k:#6D28D9;--s:#15803D;--f:#0369A1;--n:#92400E;--tick:#8D9AAE;--flash:rgba(15,118,110,.09);
      color-scheme:light;
    }
    html { scroll-padding-top:env(safe-area-inset-top,0px); }
    * { box-sizing:border-box; }
    body { margin:0;background:var(--bg);background-image:radial-gradient(var(--dot) 1px,transparent 1px);background-size:22px 22px;color:var(--tx);font:14px/1.5 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .mono, .m { font-family:'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    .wrap { max-width:1400px;margin:0 auto;padding:24px 24px 40px; }
    .box { position:relative;border:1px dashed var(--line);border-radius:6px;background:var(--panel); }
    .box::before, .box::after { content:"+";position:absolute;font:500 14px/1 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tick);background:var(--bg);padding:0 2px;pointer-events:none; }
    .box::before { top:-8px;left:-6px; }
    .box::after { bottom:-8px;right:-6px; }
    .hd { display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;padding:16px 20px; }
    .prompt { font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .prompt b { color:var(--acc);font-weight:500; }
    h1 { margin:4px 0 0;font-size:22px;font-weight:600;letter-spacing:-.02em; }
    .sub { color:var(--mut);font-size:13px; }
    .chips { display:flex;gap:8px;flex-wrap:wrap;align-items:center; }
    .chip { display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 12px;border:1px dashed var(--line);border-radius:4px;font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx);background:var(--ed);white-space:nowrap; }
    .dot { width:7px;height:7px;border-radius:50%;background:var(--ok);animation:pulse 2s infinite;flex-shrink:0; }
    .dot.warn { background:var(--wait); }
    .dot.err { background:var(--bad);animation:none; }
    .dot.info { background:var(--run); }
    @keyframes pulse { 50% { opacity:.35; } }
    button { font:inherit;color:inherit; }
    .btn { cursor:pointer;display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 12px;border:1px dashed var(--line);border-radius:4px;background:var(--ed);font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;white-space:nowrap; }
    .btn:hover { border-style:solid;color:var(--acc); }
    .btn.pri { background:var(--acc);border:1px solid var(--acc);color:var(--acc-ink); }
    .btn.pri:hover { color:var(--acc-ink);filter:brightness(1.1); }
    :focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .kpis { display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-top:22px; }
    .kpi { padding:14px 16px 12px; }
    .kl { font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);display:flex;justify-content:space-between;gap:8px; }
    .kl span:last-child { color:var(--tick); }
    .kv { font:500 38px/1.15 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:-.04em;margin:8px 0 4px;font-variant-numeric:tabular-nums; }
    .kc { font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .kc::before { content:"-- ";opacity:.7; }
    .panel { margin-top:24px; }
    .ph { display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px dashed var(--line); }
    .ph h2 { margin:0;font:600 15px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;display:flex;align-items:center;gap:10px;flex-wrap:wrap; }
    .tag { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border:1px dashed var(--line);border-radius:3px;padding:1px 7px; }
    .tools { display:flex;gap:8px;flex-wrap:wrap;align-items:center; }
    .seg { display:inline-flex;border:1px dashed var(--line);border-radius:4px;overflow-x:auto;max-width:100%; }
    .seg button { all:unset;box-sizing:border-box;cursor:pointer;height:30px;padding:0 11px;display:inline-flex;align-items:center;gap:6px;font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border-right:1px dashed var(--line);white-space:nowrap;flex-shrink:0; }
    .seg button:last-child { border-right:0; }
    .seg button:hover { color:var(--tx); }
    .seg button:focus-visible { outline:2px solid var(--acc);outline-offset:-2px; }
    .seg button[aria-pressed="true"] { background:var(--ed);color:var(--acc);box-shadow:inset 0 -2px 0 var(--acc); }
    .seg i { font-style:normal;color:var(--tick); }
    .seg.is-sm button { height:26px;padding:0 9px;font-size:11px; }
    .fbar { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;padding:9px 18px;border-bottom:1px dashed var(--line);background:var(--panel); }
    .fbar-group { display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;max-width:100%; }
    .fbar-lbl { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap; }
    input.in, select.in { height:30px;border:1px dashed var(--line);border-radius:4px;background:var(--ed);color:var(--tx);padding:0 10px;font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    input.in { min-width:210px; }
    select.in { cursor:pointer; }
    input.in::placeholder { color:var(--mut); }
    .ed { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:var(--ed);border-bottom:1px dashed var(--line);font:400 12px/1.5 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;padding:9px 18px;color:var(--mut); }
    .ed-group { display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0; }
    .ed-sep { opacity:.55; }
    .ed-key { color:var(--mut); }
    .ed-val { color:var(--tx);font-weight:500; }
    .ed-acc { color:var(--acc);font-weight:500; }
    .ed-search { color:var(--s);font-weight:500; }
    .tw { margin:14px 16px;border:1px dashed var(--line);border-radius:4px;overflow-x:auto;max-height:430px;overflow-y:auto;background:var(--panel); }
    table { width:100%;border-collapse:collapse;table-layout:auto; }
    th { position:sticky;top:0;z-index:2;background:var(--ed);text-align:left;padding:9px 12px 8px;border-bottom:1px dashed var(--line);border-right:1px dashed var(--line2);white-space:nowrap;font:500 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx); }
    th:last-child { border-right:0; }
    th small { display:block;font-weight:400;font-size:10px;color:var(--mut); }
    td { padding:9px 12px;min-height:42px;border-bottom:1px dashed var(--line2);border-right:1px dashed var(--line2);font:400 12px/1.4 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;vertical-align:middle;white-space:nowrap; }
    td:last-child { border-right:0; }
    tbody tr:hover td { background:var(--hov); }
    tbody tr:last-child td { border-bottom:0; }
    tbody tr.is-flash td { animation:rowFlash 900ms ease-out; }
    tbody tr.row-linked td { background:var(--flash); }
    @keyframes rowFlash { 0% { background:var(--flash); } 100% { background:transparent; } }
    .r { text-align:right; }
    .mu { color:var(--mut); }
    .wrap-cell { max-width:220px;white-space:normal;word-break:normal;overflow-wrap:break-word; }
    .svc-cell { min-width:140px;max-width:240px;white-space:normal;word-break:normal;overflow-wrap:break-word; }
    .svc-top { display:flex;align-items:center;gap:6px;flex-wrap:wrap;line-height:1.35; }
    .svc-code { display:inline-block;padding:0 5px;border:1px solid var(--acc);border-radius:3px;font-size:10px;font-weight:600;letter-spacing:.03em;color:var(--acc);line-height:1.45;white-space:nowrap;flex-shrink:0; }
    .svc-sub { margin-top:2px;font-size:11px;color:var(--mut);line-height:1.3; }
    section[hidden] { display:none !important; }
    .qr-link-wrap { display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:14px 18px; }
    .qr-svg-box { background:#fff;padding:8px;border:1px dashed var(--line);border-radius:4px;display:inline-flex;flex-shrink:0;line-height:0; }
    .qr-link-meta { display:flex;flex-direction:column;gap:5px;min-width:220px; }
    .qr-link-title { font:600 13.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .qr-link-sub { font:400 12px/1.5 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .qr-link-sub.bad { color:var(--bad);font-weight:500; }
    .pill { display:inline-flex;align-items:center;gap:7px;font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    .pill::before { content:"";width:7px;height:7px;border-radius:2px;background:currentColor;flex-shrink:0; }
    .pill.is-live::before { animation:pulse 1.4s infinite; }
    .cell-btn { all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:5px;border-bottom:1px dashed var(--line);color:inherit;font:inherit;line-height:inherit;padding:0 1px;border-radius:2px; }
    .cell-btn:hover { color:var(--acc);border-bottom-color:var(--acc);border-bottom-style:solid; }
    .cell-btn:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .cell-btn.is-pinned { color:var(--acc);border-bottom:1px solid var(--acc);font-weight:600; }
    .mini-tag { display:inline-block;margin-left:6px;padding:0 5px;border:1px dashed var(--line);border-radius:3px;font-size:10.5px;line-height:1.45;vertical-align:middle; }
    .mini-tag.ok { color:var(--ok);border-color:var(--ok); }
    .mini-tag.bad { color:var(--bad);border-color:var(--bad); }
    .mini-tag.wait { color:var(--wait);border-color:var(--wait); }
    .mini-tag.runc { color:var(--run);border-color:var(--run); }
    .mini-tag.mu { color:var(--mut); }
    .btn.is-active { border-style:solid;border-color:var(--acc);color:var(--acc); }
    .tag.bad { color:var(--bad);border-color:var(--bad); }
    .tag.ok { color:var(--ok);border-color:var(--ok); }
    .urgent-panel { border-color:var(--bad); }
    .urgent-panel .ph { background:var(--ed);border-bottom-color:var(--line); }
    .urgent-list { display:flex;flex-wrap:wrap;gap:9px;padding:12px 18px; }
    .urgent-item { all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 11px;border:1px dashed var(--wait);border-radius:4px;background:var(--ed);font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx); }
    .urgent-item.is-bad { border-color:var(--bad); }
    .urgent-item:hover { border-style:solid;background:var(--hov); }
    .urgent-item:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .focus-banner { display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:9px 18px;border-bottom:1px dashed var(--line);background:var(--hov);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx); }
    .focus-banner-meta { display:flex;align-items:center;flex-wrap:wrap;gap:8px; }
    .wa-tags { display:inline-flex;flex-wrap:wrap;align-items:center;gap:5px; }
    .wa-tags .mini-tag { margin-left:0; }
    tr.is-jump { cursor:pointer; }
    .ok { color:var(--ok); } .bad { color:var(--bad); } .wait { color:var(--wait); } .runc { color:var(--run); }
    .empty { text-align:center;color:var(--mut);height:88px; }
    .pf { display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:11px 18px;border-top:1px dashed var(--line);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    @media (prefers-reduced-motion:reduce) { .dot, .pill.is-live::before { animation:none; } }
    @media (max-width:1100px) {
      .wrap { padding:14px 12px 28px; }
      .hd { padding:14px 16px; }
      .ph { padding:12px 14px; }
      .urgent-list { padding:10px 14px; }
      .focus-banner { padding:8px 14px; }
      .fbar { padding:8px 14px; }
      .tools { flex:1 1 100%; }
      input.in { flex:1 1 180px;min-width:150px; }
      .ed { padding:8px 14px;font-size:11.5px; }
      .tw { margin:10px 12px; }
      th { padding:7px 7px 6px;font-size:10.5px; }
      td { padding:7px 7px;font-size:11px; }
      .wrap-cell { max-width:170px; }
      .svc-cell { min-width:125px;max-width:185px; }
      .pf { padding:10px 14px;font-size:11px; }
    }
    @media (max-width:640px) { .wrap { padding:12px 10px 28px; } input.in { min-width:0;width:100%; } .kv { font-size:32px; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="box hd">
      <div>
        <div class="prompt"><b>ttd@bridge</b>:~$ monitor --port ${safePort}</div>
        <h1>TTD WhatsApp &amp; Booking Monitor</h1>
        <div class="sub">Standalone local dashboard · auto-authenticated · never touches Chrome booking tabs</div>
      </div>
      <div class="chips">
        <span class="chip">${safeHost}:${safePort}</span>
        <span class="chip" id="waConnChip"><span id="waDot" class="dot warn"></span><span id="waConnText">whatsapp: checking...</span></span>
        <span class="chip"><span id="streamDot" class="dot info"></span><span id="streamText">auto-sync: connecting</span></span>
        <div class="seg" id="logDateSeg" role="group" aria-label="Switch log date"></div>
        <button class="btn" id="rollupToggleBtn" type="button" aria-pressed="false">summary: multi-day</button>
        <button class="btn" id="sevaToggleBtn" type="button" aria-pressed="false">seva breakdown</button>
        <button class="btn" id="copyEodBtn" type="button" title="Copy daily EOD WhatsApp-safe summary">copy EOD</button>
        <div class="seg" role="group" aria-label="Dashboard theme">
          <button type="button" data-theme-choice="console" aria-pressed="true">console</button>
          <button type="button" data-theme-choice="dark" aria-pressed="false">dark</button>
          <button type="button" data-theme-choice="white" aria-pressed="false">white</button>
        </div>
      </div>
    </header>

    <section class="box panel" id="linkingPanel" hidden aria-labelledby="lh">
      <div class="ph">
        <h2 id="lh">WhatsApp connection <span class="tag" id="linkingStateTag">action needed</span></h2>
      </div>
      <div class="qr-link-wrap">
        <div id="linkingQrBox" class="qr-svg-box" hidden></div>
        <div class="qr-link-meta">
          <div id="linkingTitle" class="qr-link-title">Scan WhatsApp Linked Devices QR</div>
          <div id="linkingSub" class="qr-link-sub">Open WhatsApp on phone -> Linked Devices -> Link a Device and scan this QR code.</div>
        </div>
      </div>
    </section>

    <section class="box panel urgent-panel" id="urgentPanel" hidden aria-labelledby="uh">
      <div class="ph">
        <h2 id="uh">Needs attention <span class="tag bad" id="urgentCountTag">0 urgent</span></h2>
        <div class="tools">
          <span class="ed-key" id="urgentHintLabel">expiring &lt;02:00 · unread &lt;02:00 · failed sends</span>
          <button class="btn" id="urgentFilterFailedBtn" type="button" hidden>show failed</button>
        </div>
      </div>
      <div class="urgent-list" id="urgentList"></div>
    </section>

    <section class="kpis" id="kpis" aria-label="Summary metrics">
      <div class="box kpi">
        <div class="kl"><span>active_queue</span><span>01</span></div>
        <div id="kpiQueue" class="kv">0</div>
        <div id="kpiQueueSub" class="kc">idle · max 20</div>
      </div>
      <div class="box kpi">
        <div class="kl"><span>qr_sent</span><span>02</span></div>
        <div id="kpiSent" class="kv ok">0</div>
        <div id="kpiSentSub" class="kc">delivered today</div>
      </div>
      <div class="box kpi">
        <div class="kl"><span>failed_sends</span><span>03</span></div>
        <div id="kpiFailed" class="kv bad">0</div>
        <div id="kpiFailedSub" class="kc">needs attention</div>
      </div>
      <div class="box kpi">
        <div class="kl"><span>duplicates_blocked</span><span>04</span></div>
        <div id="kpiDedup" class="kv runc">0</div>
        <div id="kpiDedupSub" class="kc">repeat sends prevented</div>
      </div>
      <div class="box kpi">
        <div class="kl"><span>bookings_confirmed</span><span>05</span></div>
        <div id="kpiCsvOk" class="kv">0</div>
        <div id="kpiCsvOkSub" class="kc">0 rows logged</div>
      </div>
      <div class="box kpi">
        <div class="kl"><span>csv_failed / pending</span><span>06</span></div>
        <div class="kv"><span id="kpiCsvFail" class="bad">0</span> <span class="mu">/</span> <span id="kpiCsvPend" class="wait">0</span></div>
        <div id="kpiCsvOtherSub" class="kc">failed / pending rows</div>
      </div>
    </section>

    <section class="box panel" id="rollupPanel" hidden aria-labelledby="rh">
      <div class="ph">
        <h2 id="rh">Multi-day summary rollup <span class="tag" id="rollupDaysTag">0 days</span> <span class="tag" id="rollupTotalInrTag">₹0 confirmed</span></h2>
        <div class="tools">
          <button class="btn" id="rollupRefreshBtn" type="button">refresh rollup</button>
          <button class="btn" id="rollupCloseBtn" type="button">close</button>
        </div>
      </div>
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>log_date<small>date</small></th>
              <th class="r">qr_sent<small>int</small></th>
              <th class="r">qr_failed<small>int</small></th>
              <th class="r">dedup<small>int</small></th>
              <th class="r">confirmed<small>int</small></th>
              <th class="r">failed<small>int</small></th>
              <th class="r">pending<small>int</small></th>
              <th class="r">collected<small>inr</small></th>
            </tr>
          </thead>
          <tbody id="rollupTableBody">
            <tr><td class="empty" colspan="8">Loading multi-day summary...</td></tr>
          </tbody>
        </table>
      </div>
      <div class="pf">
        <span id="rollupFootLeft">Click any date row to jump to that day's logs</span>
        <span id="rollupFootRight">totals across saved days</span>
      </div>
    </section>

    <section class="box panel" id="sevaPanel" hidden aria-labelledby="sh">
      <div class="ph">
        <h2 id="sh">Per-Seva &amp; Temple conversion <span class="tag" id="sevaDateTag">${safeInitialDate}</span> <span class="tag ok" id="sevaConvTag">0% conv</span> <span class="tag" id="sevaRevenueTag">₹0 confirmed</span></h2>
        <div class="tools">
          <button class="btn" id="sevaCopyEodBtn" type="button">copy EOD</button>
          <button class="btn" id="sevaCloseBtn" type="button">close</button>
        </div>
      </div>
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>code<small>seva</small></th>
              <th>seva_temple<small>text</small></th>
              <th class="r">qr_sent<small>int</small></th>
              <th class="r">confirmed<small>int</small></th>
              <th class="r">failed<small>int</small></th>
              <th class="r">pending<small>int</small></th>
              <th class="r">conversion<small>rate</small></th>
              <th class="r">collected<small>inr</small></th>
            </tr>
          </thead>
          <tbody id="sevaTableBody">
            <tr><td class="empty" colspan="8">No Seva activity recorded yet for ${safeInitialDate}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="pf">
        <span id="sevaFootLeft">Combines WhatsApp QR dispatch counts with reconciled CSV booking results</span>
        <span id="sevaFootRight">0 Seva groups</span>
      </div>
    </section>

    <section class="box panel" aria-labelledby="qh">
      <div class="ph">
        <h2 id="qh">Live QR dispatch queue <span class="tag" id="qrCountLabel">0 entries</span></h2>
        <div class="tools">
          <div class="seg" role="group" aria-label="Filter queue by status">
            <button type="button" data-qr-filter="ALL" aria-pressed="true">all <i data-qr-count="ALL">0</i></button>
            <button type="button" data-qr-filter="INFLIGHT" aria-pressed="false">queued <i data-qr-count="INFLIGHT">0</i></button>
            <button type="button" data-qr-filter="SENT" aria-pressed="false">sent <i data-qr-count="SENT">0</i></button>
            <button type="button" data-qr-filter="AWAITING" aria-pressed="false">awaiting <i data-qr-count="AWAITING">0</i></button>
            <button type="button" data-qr-filter="PENDING" aria-pressed="false">pending <i data-qr-count="PENDING">0</i></button>
            <button type="button" data-qr-filter="EXPIRED" aria-pressed="false">expired <i data-qr-count="EXPIRED">0</i></button>
            <button type="button" data-qr-filter="FAILED" aria-pressed="false">failed <i data-qr-count="FAILED">0</i></button>
            <button type="button" data-qr-filter="DEDUP" aria-pressed="false" title="Queue rows (last 200) with >=1 duplicate blocked">dedup <i data-qr-count="DEDUP">0</i></button>
          </div>
          <input class="in" id="qrSearchInput" type="search" placeholder="search customer, service, ticket" aria-label="Search queue" />
        </div>
      </div>
      <div class="fbar">
        <div class="fbar-group">
          <span class="fbar-lbl">seva:</span>
          <div class="seg is-sm" id="qrServiceSeg" role="group" aria-label="Filter queue by service or seva"></div>
        </div>
        <div class="fbar-group">
          <span class="fbar-lbl">date:</span>
          <div class="seg is-sm" id="qrDateSeg" role="group" aria-label="Filter queue by darshan date"></div>
        </div>
      </div>
      <div class="focus-banner" id="customerFocusBar" hidden>
        <div class="focus-banner-meta" id="customerFocusMeta"></div>
        <button class="btn" id="clearCustomerFocusBtn" type="button">clear customer filter</button>
      </div>
      <div class="ed" id="qrSummaryBar"></div>
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>#<small>int</small></th>
              <th>status<small>enum</small></th>
              <th>whatsapp_status<small>receipt</small></th>
              <th>customer_recipient<small>text</small></th>
              <th>service<small>text</small></th>
              <th>date_slot<small>datetime</small></th>
              <th>ticket_id<small>varchar</small></th>
              <th class="r">amount<small>inr</small></th>
              <th class="r">timing_result<small>ms</small></th>
            </tr>
          </thead>
          <tbody id="qrTableBody">
            <tr><td class="empty" colspan="9">0 rows — no QR sends logged yet for ${safeInitialDate}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="pf">
        <span id="qrFootLeft">(0 rows) · 0ms</span>
        <span id="qrFootRight">send_gap=-- · dedup_cache=0 · stream: SSE</span>
      </div>
    </section>

    <section class="box panel" aria-labelledby="bh">
      <div class="ph">
        <h2 id="bh">Daily bookings CSV <span class="tag" id="csvFileTitle">bookings-${safeInitialDate}.csv</span> <span class="tag" id="csvCountLabel">0 rows</span></h2>
        <div class="tools">
          <div class="seg" role="group" aria-label="Filter bookings by status">
            <button type="button" data-csv-filter="ALL" aria-pressed="true">all <i data-csv-count="ALL">0</i></button>
            <button type="button" data-csv-filter="SUCCESS" aria-pressed="false">success <i data-csv-count="SUCCESS">0</i></button>
            <button type="button" data-csv-filter="FAILED" aria-pressed="false">failed <i data-csv-count="FAILED">0</i></button>
            <button type="button" data-csv-filter="PENDING" aria-pressed="false">pending <i data-csv-count="PENDING">0</i></button>
          </div>
          <select class="in" id="dateSelect" aria-label="Booking log date"></select>
          <input class="in" id="csvSearchInput" type="search" placeholder="search booking ref, service, route" aria-label="Search bookings" />
          <button class="btn" id="downloadFilteredCsvBtn" type="button">↓ Export Filtered</button>
          <button class="btn pri" id="downloadCsvBtn" type="button">↓ Export CSV</button>
        </div>
      </div>
      <div class="fbar">
        <div class="fbar-group">
          <span class="fbar-lbl">seva:</span>
          <div class="seg is-sm" id="csvServiceSeg" role="group" aria-label="Filter bookings by service or seva"></div>
        </div>
        <div class="fbar-group">
          <span class="fbar-lbl">date:</span>
          <div class="seg is-sm" id="csvDateSeg" role="group" aria-label="Filter bookings by darshan date"></div>
        </div>
      </div>
      <div class="ed" id="csvSummaryBar"></div>
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>recorded_at<small>time</small></th>
              <th>status<small>enum</small></th>
              <th>service<small>text</small></th>
              <th>booking_ref<small>varchar</small></th>
              <th>ticket_id<small>varchar</small></th>
              <th class="r">amount<small>inr</small></th>
              <th>txn_time<small>time</small></th>
              <th>darshan_date<small>date</small></th>
              <th>slot<small>time</small></th>
              <th>route<small>text</small></th>
            </tr>
          </thead>
          <tbody id="csvTableBody">
            <tr><td class="empty" colspan="10">No booking rows logged yet for ${safeInitialDate}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="pf">
        <span id="csvFootLeft">(0 rows) · 0ms · zero names or phone numbers stored</span>
        <span id="lastSyncLabel">synced: connecting...</span>
      </div>
    </section>
  </div>

  <script>
    (function () {
      const BOOT = ${bootConfigJson};
      const state = {
        snapshot: null,
        selectedDate: BOOT.initialDate || '',
        qrFilter: 'ALL',
        qrServiceFilter: 'ALL',
        qrDateFilter: 'ALL',
        qrQuery: '',
        csvFilter: 'ALL',
        csvServiceFilter: 'ALL',
        csvDateFilter: 'ALL',
        csvQuery: '',
        focusTicketId: '',
        focusCustomerKey: '',
        filteredCsvRows: [],
        annotatedQr: [],
        urgentSignature: '',
        baseTitle: document.title || 'TTD Booking Monitor — SQL Console',
        rollupOpen: false,
        sevaOpen: false,
        rollupData: null,
        stream: null,
        lastSyncAt: 0,
        lastFetchMs: 0,
        seenQrStates: new Map(),
        seenCsvKeys: new Set(),
        hasRenderedOnce: false,
      };

      const CORE_SERVICES = [
        { key: 'SED', label: 'SED' },
        { key: 'SPAT', label: 'SPAT' },
        { key: 'APD', label: 'APD' },
        { key: 'ARJITHA', label: 'Arjitha' },
        { key: 'ACCOM', label: 'Accom' },
      ];

      const ACRONYM_PARENS_RE = /^(?:apd|agp|pld|sed|ssd|spat|sri\\s*pat|virtual|edip|ttd)$/i;

      function classifyServiceFamily(rawService, refNo, routePath) {
        const ref = String(refNo || '').trim().toUpperCase();
        const route = String(routePath || '').trim().toLowerCase();
        if (ref.startsWith('IDJP') || route.includes('/spat/') || route.includes('/ssdpat/')) return 'SPAT';
        if (ref.startsWith('IDJ')) return 'SED';
        if (ref.startsWith('IAJV') || route.includes('/accommodation/')) return 'ACCOM';
        if (ref.startsWith('AS') || route.includes('/arjitha-seva/')) return 'ARJITHA';
        if (ref.startsWith('APD') || route.includes('/apd/') || route.includes('/agp/')) return 'APD';
        if (route.includes('/virtual-seva/')) return 'VIRTUAL';
        if (route.includes('/pld/')) return 'PLD';
        if (route.includes('/infant-darshan/')) return 'INFANT';
        if (route.includes('/hundi/')) return 'HUNDI';

        const svc = String(rawService || '').trim().toLowerCase();
        if (!svc) return '';
        if (svc.includes('virtual seva') || svc === 'virtual') return 'VIRTUAL';
        if (svc.includes('privilege darshan') || svc === 'pld') return 'PLD';
        if (svc.includes('infant darshan')) return 'INFANT';
        if (svc.includes('hundi')) return 'HUNDI';
        if (svc.includes('padmavathi') || svc.includes('sri pat') || svc.includes('sripat') || svc.includes('slotted sarva darshan') || svc.includes('spat')) return 'SPAT';
        if (svc.includes('sarva darshanam') || svc.includes('sarva darshan')) return 'SSD';
        if (svc.includes('accommodation') || svc.includes('accom')) return 'ACCOM';
        if (svc.includes('angapradakshinam') || svc.includes('(apd)') || svc === 'apd' || svc === 'agp') return 'APD';
        if (svc.includes('special entry') || svc === 'sed') return 'SED';
        if (
          svc.includes('arjitha') ||
          svc.includes('seva') ||
          svc.includes('suprabhat') ||
          svc.includes('thomala') ||
          svc.includes('archana') ||
          svc.includes('kalyano') ||
          svc.includes('unjal') ||
          svc.includes('brahmotsav') ||
          svc.includes('sahasra') ||
          svc.includes('vasanthotsav') ||
          svc.includes('pavitrotsav') ||
          svc.includes('astadala') ||
          svc.includes('nijapada')
        ) return 'ARJITHA';
        return 'OTHER';
      }

      function parseSevaDisplayInfo(rawService, refNo, routePath, explicitCode, explicitTemple) {
        const raw = String(rawService || '').trim();
        let sevaTitle = raw;
        let templeLabel = String(explicitTemple || '').trim();
        const pm = raw.match(/^(.+?)\\s*\\(([^()]{2,80})\\)\\s*$/);
        if (pm) {
          const outer = pm[1].trim();
          const inner = pm[2].trim();
          if (!ACRONYM_PARENS_RE.test(inner)) {
            sevaTitle = outer;
            if (!templeLabel) templeLabel = inner;
          }
        }
        sevaTitle = sevaTitle.replace(/^Arjitha\\s*Seva\\s*[—:-]+\\s*/i, '').trim() || sevaTitle || raw;
        const family = String(explicitCode || '').trim().toUpperCase() || classifyServiceFamily(raw, refNo, routePath) || '';
        const shortCode = family && family !== 'OTHER' ? family : (raw ? 'TTD' : '');
        return {
          rawService: raw,
          family: family || 'OTHER',
          shortCode,
          sevaTitle,
          templeLabel,
        };
      }

      function formatShortCodeSummary(entries, maxItems = 6) {
        const counts = new Map();
        for (const e of entries) {
          const code = String(e?.sevaInfo?.shortCode || e?.family || '').trim().toUpperCase();
          if (!code || code === 'OTHER') continue;
          counts.set(code, (counts.get(code) || 0) + 1);
        }
        if (counts.size === 0) return '';
        const ordered = [];
        for (const c of ['SED', 'SPAT', 'APD', 'ARJITHA', 'ACCOM', 'VIRTUAL', 'PLD', 'INFANT', 'HUNDI', 'SSD', 'TTD']) {
          if (counts.has(c)) {
            ordered.push(c + ' ' + counts.get(c));
            counts.delete(c);
          }
        }
        for (const [k, v] of counts.entries()) {
          ordered.push(k + ' ' + v);
        }
        return ordered.slice(0, maxItems).join(' · ');
      }

      function serviceCell(sevaInfo) {
        const tdEl = document.createElement('td');
        tdEl.className = 'svc-cell';
        const info = sevaInfo || {};
        if (!info.sevaTitle && !info.shortCode && !info.templeLabel) {
          tdEl.textContent = '—';
          return tdEl;
        }
        const top = document.createElement('div');
        top.className = 'svc-top';
        if (info.shortCode) {
          const badge = document.createElement('span');
          badge.className = 'svc-code';
          badge.textContent = info.shortCode;
          top.appendChild(badge);
        }
        const nameSpan = document.createElement('span');
        nameSpan.textContent = info.sevaTitle || info.rawService || '—';
        top.appendChild(nameSpan);
        tdEl.appendChild(top);
        if (info.templeLabel) {
          const sub = document.createElement('div');
          sub.className = 'svc-sub';
          sub.textContent = info.templeLabel;
          tdEl.appendChild(sub);
        }
        return tdEl;
      }

      function classifyQrLifecycle(entry, nowMs) {
        const item = entry.item || {};
        const st = String(item.status || '').toUpperCase();
        const outStatus = String(entry.outcome?.status || '').toUpperCase();
        const expiresAt = Number(item.paymentExpiresAt || 0);
        const isSettledOutcome = outStatus === 'SUCCESS' || outStatus === 'FAILED';
        const isPendingOutcome = st === 'SENT' && outStatus === 'PENDING';
        const isOpenSent = st === 'SENT' && !isSettledOutcome && !isPendingOutcome;
        const isExpired = isOpenSent && expiresAt > 0 && nowMs >= expiresAt;
        const isAwaiting = isOpenSent && (Boolean(entry.cleanTid) || expiresAt > 0) && !isExpired;
        const hasDedup = Number(item.dedupHits || 0) > 0;
        return {
          st,
          outStatus,
          expiresAt,
          isInflight: st === 'ACTIVE' || st === 'QUEUED',
          isSent: st === 'SENT',
          isFailed: st === 'FAILED',
          isPendingOutcome,
          isExpired,
          isAwaiting,
          hasDedup,
        };
      }

      function extractCustomerGroupKey(recipientLabel) {
        const clean = String(recipientLabel || '').trim();
        if (!clean) return '';
        const pm = clean.match(/^(\\+[\\d\\s()-]{8,24})/);
        if (pm) {
          const digits = pm[1].replace(/\\D/g, '');
          if (digits.length >= 10) return 'PH:' + digits;
        }
        return 'LBL:' + clean.toLowerCase();
      }

      function buildCustomerGroupStats(annotated) {
        const groups = new Map();
        for (const entry of Array.isArray(annotated) ? annotated : []) {
          const key = entry.customerKey;
          if (!key) continue;
          let g = groups.get(key);
          if (!g) {
            g = {
              key,
              label: entry.item?.recipientLabel || '',
              count: 0,
              confirmedCount: 0,
              confirmedInr: 0,
              awaitingCount: 0,
              failedCount: 0,
              countedConfirmedTickets: new Set(),
            };
            groups.set(key, g);
          }
          g.count += 1;
          if (!g.label && entry.item?.recipientLabel) g.label = entry.item.recipientLabel;
          if (entry.life?.isAwaiting) g.awaitingCount += 1;
          if (entry.life?.isFailed || entry.outcome?.status === 'FAILED') g.failedCount += 1;
          if (entry.outcome?.status === 'SUCCESS') {
            const dedupKey = entry.cleanTid ? ('T:' + entry.cleanTid) : ('Q:' + entry.item?.seq);
            if (!g.countedConfirmedTickets.has(dedupKey)) {
              g.countedConfirmedTickets.add(dedupKey);
              g.confirmedCount += 1;
              g.confirmedInr += parseInrAmount(entry.item?.amountText);
            }
          }
        }
        return groups;
      }

      function formatDeliveryAckMeta(deliveryAck) {
        const ack = Math.floor(Number(deliveryAck) || 0);
        if (ack === 4) return { cls: 'ok', text: '👁 read', title: 'Read on recipient WhatsApp', kw: 'read' };
        if (ack === 3) return { cls: 'ok', text: '✓✓ delivered', title: 'Delivered to recipient device', kw: 'delivered unread' };
        if (ack === 2) return { cls: 'mu', text: '✓ server', title: 'Accepted by WhatsApp server', kw: 'server unread' };
        return null;
      }

      function buildWhatsappStatusCell(item, st) {
        const cell = document.createElement('td');
        const wrap = document.createElement('div');
        wrap.className = 'wa-tags';
        if (st === 'FAILED') {
          const t = document.createElement('span');
          t.className = 'mini-tag bad';
          t.textContent = 'not sent';
          wrap.appendChild(t);
          cell.appendChild(wrap);
          return cell;
        }
        if (st !== 'SENT') {
          const t = document.createElement('span');
          t.className = 'mini-tag mu';
          t.textContent = 'pending send';
          wrap.appendChild(t);
        } else {
          const ackMeta = formatDeliveryAckMeta(item.deliveryAck);
          const ackTag = document.createElement('span');
          if (ackMeta) {
            ackTag.className = 'mini-tag ' + ackMeta.cls;
            ackTag.textContent = ackMeta.text;
            ackTag.title = ackMeta.title;
          } else {
            ackTag.className = 'mini-tag mu';
            ackTag.textContent = 'awaiting ack';
            ackTag.title = 'Sent — awaiting WhatsApp delivery/read ack';
          }
          wrap.appendChild(ackTag);
        }
        if (Number(item.repliedAt) > 0) {
          const repTag = document.createElement('span');
          repTag.className = 'mini-tag ok';
          repTag.textContent = '💬 replied';
          repTag.title = 'Customer replied at ' + new Date(item.repliedAt).toLocaleTimeString();
          wrap.appendChild(repTag);
        }
        cell.appendChild(wrap);
        return cell;
      }

      function buildQrSevaByTicketMap(snap) {
        const qrSevaByTicket = new Map();
        for (const item of Array.isArray(snap?.recentQr) ? snap.recentQr : []) {
          const tid = normalizeTicketId(item?.ticketId);
          if (!tid) continue;
          const info = parseSevaDisplayInfo(item.serviceLabel, '', '', item.serviceCode, item.templeLabel);
          if (!qrSevaByTicket.has(tid) || (!qrSevaByTicket.get(tid).templeLabel && info.templeLabel)) {
            qrSevaByTicket.set(tid, info);
          }
        }
        return qrSevaByTicket;
      }

      function annotateQrSnapshotEntries(snap, nowMs = Date.now()) {
        const list = Array.isArray(snap?.recentQr) ? snap.recentQr : [];
        const outcomeMap = buildOutcomeByTicketMap(snap?.bookings?.rows);
        return list.map((item) => {
          const cleanTid = normalizeTicketId(item.ticketId);
          const outcome = cleanTid ? (outcomeMap.get(cleanTid) || null) : null;
          const sevaInfo = parseSevaDisplayInfo(
            item.serviceLabel,
            outcome?.bookingRefNo || '',
            outcome?.routePath || '',
            item.serviceCode,
            item.templeLabel,
          );
          const entry = {
            item,
            cleanTid,
            customerKey: extractCustomerGroupKey(item.recipientLabel),
            outcome,
            sevaInfo,
            rawService: item.serviceLabel || '',
            family: sevaInfo.family,
            slotDate: normalizeDarshanDate(item.dateLabel),
          };
          entry.life = classifyQrLifecycle(entry, nowMs);
          return entry;
        });
      }

      const URGENT_THRESHOLD_MS = 120000;

      function collectUrgentEntries(annotated, nowMs = Date.now()) {
        const expiring = [];
        const failed = [];
        for (const entry of Array.isArray(annotated) ? annotated : []) {
          const item = entry.item || {};
          const life = entry.life || {};
          if (life.isAwaiting && life.expiresAt > nowMs && (life.expiresAt - nowMs) <= URGENT_THRESHOLD_MS) {
            expiring.push({
              kind: 'EXPIRING',
              entry,
              remMs: life.expiresAt - nowMs,
              unread: Math.floor(Number(item.deliveryAck) || 0) < 4,
            });
          } else if (life.isFailed) {
            failed.push({ kind: 'FAILED', entry, remMs: 0, unread: false });
          }
        }
        expiring.sort((a, b) => a.remMs - b.remMs);
        failed.sort((a, b) => Number(b.entry.item?.seq || 0) - Number(a.entry.item?.seq || 0));
        return [...expiring, ...failed];
      }

      function jumpToUrgentEntry(uItem) {
        const entry = uItem?.entry;
        if (!entry) return;
        const targetFilter = uItem.kind === 'FAILED' ? 'FAILED' : 'ALL';
        if (uItem.kind === 'FAILED' || (state.qrFilter !== 'ALL' && state.qrFilter !== 'SENT' && state.qrFilter !== 'AWAITING')) {
          state.qrFilter = targetFilter;
          document.querySelectorAll('[data-qr-filter]').forEach((b) => {
            b.setAttribute('aria-pressed', b.getAttribute('data-qr-filter') === targetFilter ? 'true' : 'false');
          });
        }
        state.qrServiceFilter = 'ALL';
        state.qrDateFilter = 'ALL';
        state.qrQuery = '';
        const qrSearch = $('qrSearchInput');
        if (qrSearch) qrSearch.value = '';
        if (entry.cleanTid) {
          state.focusTicketId = entry.cleanTid;
          state.focusCustomerKey = '';
        } else if (entry.customerKey) {
          state.focusCustomerKey = entry.customerKey;
        }
        if (state.snapshot) {
          renderQrTable(state.snapshot);
          renderCsvTable(state.snapshot);
        }
        const qh = document.getElementById('qh');
        if (qh && typeof qh.scrollIntoView === 'function') {
          qh.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }

      function renderUrgentAndTitle(snap, nowMs = Date.now()) {
        const annotated = state.annotatedQr || [];
        const urgentAll = collectUrgentEntries(annotated, nowMs);
        const queuedCount = Number(snap?.stats?.queuedCount || 0);

        const titleParts = [];
        if (urgentAll.length > 0) titleParts.push(urgentAll.length + ' urgent');
        if (queuedCount > 0) titleParts.push(queuedCount + ' queued');
        document.title = titleParts.length > 0
          ? ('(' + titleParts.join(' · ') + ') TTD Booking Monitor')
          : state.baseTitle;

        const panel = $('urgentPanel');
        const listEl = $('urgentList');
        const countTag = $('urgentCountTag');
        const failedBtn = $('urgentFilterFailedBtn');
        if (!panel || !listEl || !countTag) return;

        if (urgentAll.length === 0) {
          panel.hidden = true;
          if (state.urgentSignature !== '') {
            state.urgentSignature = '';
            listEl.textContent = '';
          }
          return;
        }

        panel.hidden = false;
        const failedCount = urgentAll.filter((u) => u.kind === 'FAILED').length;
        const expCount = urgentAll.length - failedCount;
        const tagParts = [];
        if (expCount > 0) tagParts.push(expCount + ' expiring');
        if (failedCount > 0) tagParts.push(failedCount + ' failed');
        countTag.textContent = tagParts.join(' · ') || (urgentAll.length + ' urgent');
        if (failedBtn) failedBtn.hidden = failedCount === 0;

        const shown = urgentAll.slice(0, 8);
        const sig = shown.map((u) => [
          u.kind,
          u.entry.item?.seq || 0,
          u.unread ? 1 : 0,
          u.entry.life?.expiresAt || 0,
        ].join(':')).join('|');

        if (sig !== state.urgentSignature) {
          state.urgentSignature = sig;
          listEl.textContent = '';
          for (const u of shown) {
            const item = u.entry.item || {};
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'urgent-item' + (u.kind === 'FAILED' || u.remMs <= 45000 ? ' is-bad' : '');
            btn.title = 'Click to focus row in queue';
            btn.addEventListener('click', () => jumpToUrgentEntry(u));

            const seqSpan = document.createElement('span');
            seqSpan.className = 'mu';
            seqSpan.textContent = '#' + String(item.seq || 0).padStart(2, '0');
            btn.appendChild(seqSpan);

            const code = u.entry.sevaInfo?.shortCode || '';
            if (code) {
              const codeSpan = document.createElement('span');
              codeSpan.className = 'svc-code';
              codeSpan.textContent = code;
              btn.appendChild(codeSpan);
            }

            const whoSpan = document.createElement('span');
            whoSpan.textContent = item.recipientLabel || (u.entry.cleanTid ? ('#' + u.entry.cleanTid) : (u.entry.sevaInfo?.sevaTitle || 'TTD'));
            btn.appendChild(whoSpan);

            if (u.entry.cleanTid) {
              const tidSpan = document.createElement('span');
              tidSpan.className = 'mu';
              tidSpan.textContent = '#' + u.entry.cleanTid;
              btn.appendChild(tidSpan);
            }

            const stateTag = document.createElement('span');
            if (u.kind === 'EXPIRING') {
              stateTag.setAttribute('data-urgent-expires', String(u.entry.life.expiresAt));
              applyPayTimerTag(stateTag, u.entry.life.expiresAt, nowMs);
            } else {
              stateTag.className = 'mini-tag bad';
              stateTag.textContent = item.error ? item.error.slice(0, 32) : 'WA failed';
            }
            btn.appendChild(stateTag);

            if (u.kind === 'EXPIRING' && u.unread) {
              const unreadTag = document.createElement('span');
              unreadTag.className = 'mini-tag wait';
              unreadTag.textContent = 'unread';
              btn.appendChild(unreadTag);
            }
            listEl.appendChild(btn);
          }
        }
      }

      function applyPayTimerTag(tagEl, expiresAt, nowMs) {
        const remMs = expiresAt - nowMs;
        if (remMs <= 0) {
          tagEl.dataset.expiredDone = '1';
          tagEl.className = 'mini-tag bad';
          tagEl.textContent = 'timer ended';
          return true;
        }
        const secs = Math.ceil(remMs / 1000);
        tagEl.className = secs <= 45 ? 'mini-tag bad' : (secs <= 120 ? 'mini-tag wait' : 'mini-tag mu');
        tagEl.textContent = 'pay ' + formatCountdownMmSs(remMs);
        return false;
      }

      function formatCountdownMmSs(remainingMs) {
        const totalSecs = Math.max(0, Math.ceil(remainingMs / 1000));
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
      }

      function renderLinkingQrSvg(qrObj) {
        const size = Number(qrObj?.size || 0);
        const rows = Array.isArray(qrObj?.rows) ? qrObj.rows : [];
        if (!size || rows.length !== size) return null;
        const pad = 2;
        const total = size + pad * 2;
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 ' + total + ' ' + total);
        svg.setAttribute('width', '144');
        svg.setAttribute('height', '144');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'WhatsApp Linked Devices QR Code');
        svg.setAttribute('shape-rendering', 'crispEdges');

        const bg = document.createElementNS(ns, 'rect');
        bg.setAttribute('width', String(total));
        bg.setAttribute('height', String(total));
        bg.setAttribute('fill', '#ffffff');
        svg.appendChild(bg);

        let d = '';
        for (let r = 0; r < size; r += 1) {
          const line = String(rows[r] || '');
          for (let c = 0; c < size; c += 1) {
            if (line.charAt(c) === '1') {
              d += 'M' + (c + pad) + ' ' + (r + pad) + 'h1v1h-1z';
            }
          }
        }
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('fill', '#000000');
        path.setAttribute('d', d);
        svg.appendChild(path);
        return svg;
      }

      function normalizeTicketId(raw) {
        return String(raw || '').trim().replace(/^#+/, '');
      }

      function formatLocalDateStamp(ms = Date.now()) {
        const d = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      }

      function parseInrAmount(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed || trimmed.startsWith('-')) return 0;
        const m = trimmed.match(/^(?:(?:₹|INR|Rs\\.?)\\s*)?(\\d{1,3}(?:,\\d{3})+|\\d{1,2}(?:,\\d{2})*,\\d{3}|\\d+)(?:\\.(\\d{1,2}))?$/i);
        if (!m) return 0;
        const n = Number(m[1].replace(/,/g, '') + (m[2] ? ('.' + m[2]) : ''));
        return Number.isFinite(n) && n >= 0 ? n : 0;
      }

      function formatInr(value) {
        const num = Number(value || 0);
        if (!Number.isFinite(num) || num <= 0) return '₹0';
        const rounded = Math.round(num * 100) / 100;
        const hasPaise = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
        try {
          return '₹' + rounded.toLocaleString('en-IN', {
            minimumFractionDigits: hasPaise ? 2 : 0,
            maximumFractionDigits: hasPaise ? 2 : 0,
          });
        } catch (_) {
          return '₹' + (hasPaise ? rounded.toFixed(2) : String(Math.round(rounded)));
        }
      }

      function formatDurationCompact(ms) {
        const n = Number(ms || 0);
        if (!Number.isFinite(n) || n <= 0) return '0.0s';
        return (n / 1000).toFixed(1) + 's';
      }

      function buildOutcomeByTicketMap(rows) {
        const rank = { PENDING: 1, FAILED: 2, SUCCESS: 3 };
        const map = new Map();
        for (const r of Array.isArray(rows) ? rows : []) {
          const tid = normalizeTicketId(r?.ticketId);
          if (!tid) continue;
          const st = String(r?.status || '').toUpperCase();
          if (!rank[st]) continue;
          const prev = map.get(tid);
          if (!prev || rank[st] > rank[prev.status]) {
            map.set(tid, {
              status: st,
              bookingRefNo: r?.bookingRefNo || '',
              service: r?.service || '',
              routePath: r?.routePath || '',
            });
          }
        }
        return map;
      }

      async function copyTextWithFeedback(btn, value, baseLabel) {
        const text = String(value || '');
        if (!text) return;
        let ok = false;
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            ok = true;
          }
        } catch (_) {}
        if (!ok) {
          try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', 'true');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            document.body.removeChild(ta);
          } catch (_) {}
        }
        if (btn && ok) {
          btn.textContent = 'copied ✓';
          clearTimeout(btn._copyTimer);
          btn._copyTimer = setTimeout(() => {
            btn.textContent = baseLabel;
          }, 1200);
        }
      }

      function toggleFocusTicket(rawTicketId) {
        const clean = normalizeTicketId(rawTicketId);
        if (!clean) return;
        state.focusTicketId = state.focusTicketId === clean ? '' : clean;
        if (state.snapshot) {
          renderQrTable(state.snapshot);
          renderCsvTable(state.snapshot);
        }
      }

      function escapeCsvCellBrowser(rawValue) {
        let clean = String(rawValue ?? '').replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]/g, ' ').trim();
        if (!clean) return '';
        if (/^[=+\\-@\\t\\r]/.test(clean)) clean = "'" + clean;
        if (/[",\\n\\r]/.test(clean)) return '"' + clean.replace(/"/g, '""') + '"';
        return clean;
      }

      function normalizeDarshanDate(rawDate) {
        const clean = String(rawDate || '').trim();
        if (!clean || /^any$/i.test(clean) || clean === '—' || clean === '-') return '';
        return clean;
      }

      function formatExactSevaChipLabel(rawService, family) {
        const clean = String(rawService || '').trim();
        if (!clean) return '';
        if (family === 'SED' || family === 'SPAT' || family === 'APD') return '';
        if (family === 'ARJITHA' && /^arjitha\\s*seva$/i.test(clean)) return '';
        if (family === 'ACCOM' && /^accommodation$/i.test(clean)) return '';
        const parsed = parseSevaDisplayInfo(clean, '', '', family, '');
        if (parsed.sevaTitle && parsed.templeLabel) {
          return parsed.sevaTitle + ' (' + parsed.templeLabel + ')';
        }
        return parsed.sevaTitle || clean;
      }

      function parseDisplayDateOrder(dateStr) {
        const t = Date.parse(String(dateStr || '').trim());
        return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
      }

      function matchesServiceFilter(rowInfo, filterKey) {
        if (!filterKey || filterKey === 'ALL') return true;
        if (filterKey.startsWith('EXACT:')) {
          const target = filterKey.slice(6).toLowerCase();
          return String(rowInfo.rawService || '').trim().toLowerCase() === target;
        }
        return rowInfo.family === filterKey;
      }

      function renderDynamicSegButtons(containerId, buttons, activeValue, onSelect) {
        const wrap = $(containerId);
        if (!wrap) return;
        wrap.textContent = '';
        for (const btnSpec of buttons) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('aria-pressed', btnSpec.key === activeValue ? 'true' : 'false');
          btn.appendChild(document.createTextNode(btnSpec.label + ' '));
          const countEl = document.createElement('i');
          countEl.textContent = String(btnSpec.count);
          btn.appendChild(countEl);
          btn.addEventListener('click', () => onSelect(btnSpec.key));
          wrap.appendChild(btn);
        }
      }

      function renderServiceAndDateBars({ rows, serviceSegId, dateSegId, activeService, activeDate, onServiceChange, onDateChange }) {
        const infos = rows.map((r) => ({
          rawService: r.rawService,
          family: r.family,
          exactLabel: formatExactSevaChipLabel(r.rawService, r.family),
          slotDate: r.slotDate,
        }));

        const familyCounts = { SED: 0, SPAT: 0, APD: 0, ARJITHA: 0, ACCOM: 0 };
        const exactMap = new Map();
        const dateCounts = new Map();
        for (const info of infos) {
          if (info.family && Object.prototype.hasOwnProperty.call(familyCounts, info.family)) {
            familyCounts[info.family] += 1;
          }
          if (info.exactLabel && info.rawService) {
            const k = 'EXACT:' + info.rawService.toLowerCase();
            const prev = exactMap.get(k) || { key: k, label: info.exactLabel, count: 0 };
            prev.count += 1;
            exactMap.set(k, prev);
          }
          if (info.slotDate) {
            dateCounts.set(info.slotDate, (dateCounts.get(info.slotDate) || 0) + 1);
          }
        }

        const serviceButtons = [{ key: 'ALL', label: 'all', count: infos.length }];
        for (const core of CORE_SERVICES) {
          serviceButtons.push({ key: core.key, label: core.label, count: familyCounts[core.key] });
        }
        for (const extra of exactMap.values()) {
          if (extra.count > 0) serviceButtons.push(extra);
        }
        if (activeService && activeService !== 'ALL' && !serviceButtons.some((b) => b.key === activeService)) {
          serviceButtons.push({ key: activeService, label: formatFilterLabel(activeService), count: 0 });
        }
        renderDynamicSegButtons(serviceSegId, serviceButtons, activeService, onServiceChange);

        const dateButtons = [{ key: 'ALL', label: 'all', count: infos.length }];
        Array.from(dateCounts.entries())
          .sort((a, b) => (parseDisplayDateOrder(a[0]) - parseDisplayDateOrder(b[0])) || a[0].localeCompare(b[0]))
          .forEach(([d, c]) => {
            dateButtons.push({ key: d, label: d, count: c });
          });
        if (activeDate && activeDate !== 'ALL' && !dateButtons.some((b) => b.key === activeDate)) {
          dateButtons.push({ key: activeDate, label: activeDate, count: 0 });
        }
        renderDynamicSegButtons(dateSegId, dateButtons, activeDate, onDateChange);
      }

      function formatFilterLabel(filterKey) {
        if (!filterKey || filterKey === 'ALL') return '';
        if (filterKey.startsWith('EXACT:')) return filterKey.slice(6);
        const core = CORE_SERVICES.find((c) => c.key === filterKey);
        return core ? core.label : filterKey;
      }

      function toggleFocusCustomer(customerKey) {
        const clean = String(customerKey || '').trim();
        if (!clean) return;
        state.focusCustomerKey = state.focusCustomerKey === clean ? '' : clean;
        if (state.snapshot) {
          renderQrTable(state.snapshot);
        }
      }

      function selectLogDate(nextDate) {
        const clean = String(nextDate || '').trim();
        if (!clean || clean === state.selectedDate) return;
        state.selectedDate = clean;
        state.qrServiceFilter = 'ALL';
        state.qrDateFilter = 'ALL';
        state.csvServiceFilter = 'ALL';
        state.csvDateFilter = 'ALL';
        state.focusTicketId = '';
        state.focusCustomerKey = '';
        state.seenQrStates.clear();
        state.seenCsvKeys.clear();
        const sel = $('dateSelect');
        if (sel) sel.value = clean;
        fetchSnapshot().catch(() => {});
        connectStream();
      }

      const $ = (id) => document.getElementById(id);

      const td = (text, cls) => {
        const el = document.createElement('td');
        if (cls) el.className = cls;
        el.textContent = text === undefined || text === null || text === '' ? '—' : String(text);
        return el;
      };

      function statusCell(label, cls, live = false) {
        const cell = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = live ? ('pill is-live ' + cls) : ('pill ' + cls);
        pill.textContent = label;
        cell.appendChild(pill);
        return cell;
      }

      function appendBarPart(group, cls, text) {
        const span = document.createElement('span');
        if (cls) span.className = cls;
        span.textContent = text;
        group.appendChild(span);
      }

      function renderSummaryBar(barId, leftItems, rightNote) {
        const bar = $(barId);
        bar.textContent = '';
        const leftGroup = document.createElement('div');
        leftGroup.className = 'ed-group';
        leftItems.forEach((item, idx) => {
          if (idx > 0) appendBarPart(leftGroup, 'ed-sep', '·');
          if (item.label) appendBarPart(leftGroup, 'ed-key', item.label + ' ');
          appendBarPart(leftGroup, item.cls || 'ed-val', item.value);
        });
        bar.appendChild(leftGroup);
        if (rightNote) {
          const rightEl = document.createElement('span');
          rightEl.className = 'ed-key';
          rightEl.textContent = rightNote;
          bar.appendChild(rightEl);
        }
      }

      function applyTheme(themeName, { persist = true } = {}) {
        const nextTheme = (themeName === 'dark' || themeName === 'white' || themeName === 'console')
          ? themeName
          : 'console';
        document.documentElement.setAttribute('data-theme', nextTheme);
        document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
          btn.setAttribute('aria-pressed', btn.getAttribute('data-theme-choice') === nextTheme ? 'true' : 'false');
        });
        if (persist) {
          try { localStorage.setItem('ttd_dash_theme', nextTheme); } catch (_) {}
        }
      }

      function initTheme() {
        let initial = document.documentElement.getAttribute('data-theme') || 'console';
        try {
          const saved = localStorage.getItem('ttd_dash_theme');
          if (saved === 'console' || saved === 'dark' || saved === 'white') initial = saved;
        } catch (_) {}
        applyTheme(initial, { persist: false });
        document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
          btn.addEventListener('click', () => {
            applyTheme(btn.getAttribute('data-theme-choice'));
          });
        });
      }

      function updateLastSyncTicker() {
        const nowMs = Date.now();
        document.querySelectorAll('[data-active-since]').forEach((el) => {
          const since = Number(el.getAttribute('data-active-since') || 0);
          if (since > 0) {
            el.textContent = 'sending · ' + formatDurationCompact(Math.max(0, nowMs - since));
          }
        });
        let newlyExpired = false;
        let urgentExpired = false;
        let urgentEntered = false;
        document.querySelectorAll('[data-pay-expires]').forEach((el) => {
          const exp = Number(el.getAttribute('data-pay-expires') || 0);
          if (!(exp > 0)) return;
          if (el.dataset.expiredDone === '1') return;
          if (applyPayTimerTag(el, exp, nowMs)) {
            newlyExpired = true;
          }
        });
        document.querySelectorAll('[data-urgent-expires]').forEach((el) => {
          const exp = Number(el.getAttribute('data-urgent-expires') || 0);
          if (!(exp > 0)) return;
          if (applyPayTimerTag(el, exp, nowMs)) {
            urgentExpired = true;
          }
        });
        if (!urgentExpired && Array.isArray(state.annotatedQr)) {
          const sigTokens = state.urgentSignature ? state.urgentSignature.split('|') : [];
          for (const entry of state.annotatedQr) {
            if (entry.life?.isAwaiting && entry.life.expiresAt > nowMs && (entry.life.expiresAt - nowMs) <= URGENT_THRESHOLD_MS) {
              const prefix = 'EXPIRING:' + (entry.item?.seq || 0) + ':';
              if (!sigTokens.some((tok) => tok.startsWith(prefix))) {
                urgentEntered = true;
                break;
              }
            }
          }
        }
        if ((newlyExpired || urgentExpired) && state.snapshot) {
          renderQrTable(state.snapshot);
        } else if (urgentEntered && state.snapshot) {
          state.annotatedQr = annotateQrSnapshotEntries(state.snapshot, nowMs);
          renderUrgentAndTitle(state.snapshot, nowMs);
        }
        if (!state.lastSyncAt) return;
        const secs = Math.max(0, Math.floor((nowMs - state.lastSyncAt) / 1000));
        const age = secs === 0 ? 'just now' : secs + 's ago';
        const modeText = state.stream && state.stream.readyState === 1 ? 'live' : 'polling';
        $('lastSyncLabel').textContent = 'synced ' + age + ' · ' + modeText;
      }

      function renderLinkingPanel(sock) {
        const panel = $('linkingPanel');
        const qrBox = $('linkingQrBox');
        const stateTag = $('linkingStateTag');
        const title = $('linkingTitle');
        const sub = $('linkingSub');
        if (!panel || !qrBox || !stateTag || !title || !sub) return;

        if (sock.connected) {
          panel.hidden = true;
          qrBox.hidden = true;
          qrBox.textContent = '';
          return;
        }
        if (sock.terminalError) {
          panel.hidden = false;
          qrBox.hidden = true;
          qrBox.textContent = '';
          stateTag.textContent = 'disconnected';
          title.textContent = 'WhatsApp session stopped';
          sub.className = 'qr-link-sub bad';
          sub.textContent = sock.terminalError;
          return;
        }
        const svg = renderLinkingQrSvg(sock.linkingQr);
        if (svg) {
          panel.hidden = false;
          qrBox.hidden = false;
          qrBox.textContent = '';
          qrBox.appendChild(svg);
          stateTag.textContent = 'scan to link';
          title.textContent = 'Scan WhatsApp Linked Devices QR';
          sub.className = 'qr-link-sub';
          sub.textContent = 'Open WhatsApp -> Linked Devices -> Link a Device and point your camera here. This disappears automatically once connected.';
          return;
        }
        panel.hidden = true;
        qrBox.hidden = true;
        qrBox.textContent = '';
      }

      function renderTopStatus(snap) {
        const sock = snap?.socket || {};
        const waDot = $('waDot');
        const waText = $('waConnText');
        const waChip = $('waConnChip');
        if (sock.connected) {
          waDot.className = 'dot';
          waText.textContent = 'whatsapp: connected ' + (sock.selfPhoneMasked || 'linked');
          waChip.title = '';
        } else if (sock.terminalError) {
          waDot.className = 'dot err';
          waText.textContent = 'whatsapp: stopped';
          waChip.title = String(sock.terminalError);
        } else {
          waDot.className = 'dot warn';
          waText.textContent = 'whatsapp: linking / scan qr';
          waChip.title = '';
        }
        renderLinkingPanel(sock);

        const stats = snap?.stats || {};
        const queueDepth = Number(stats.queuedCount || 0);
        const activeCount = (snap?.queueJobs || []).filter((j) => j.state === 'active').length;
        const avgMs = Number(stats.avgSendDurationMs || 0) || 1500;
        const gapMs = Number(stats.minSendIntervalMs ?? 350);
        const estDrainMs = queueDepth > 0
          ? (queueDepth * avgMs + Math.max(0, queueDepth - 1) * gapMs)
          : 0;

        const qrParsed = annotateQrSnapshotEntries(snap, Date.now());

        const inflightBySeva = formatShortCodeSummary(qrParsed.filter((e) => e.item.status === 'ACTIVE' || e.item.status === 'QUEUED'), 4);
        const sentBySeva = formatShortCodeSummary(qrParsed.filter((e) => e.item.status === 'SENT'), 4);
        const failedBySeva = formatShortCodeSummary(qrParsed.filter((e) => e.item.status === 'FAILED'), 4);
        const dedupBySeva = formatShortCodeSummary(qrParsed.filter((e) => Number(e.item.dedupHits || 0) > 0), 4);

        const activeDate = snap?.bookings?.dateStamp || state.selectedDate || '';
        const liveToday = formatLocalDateStamp(snap?.generatedAt || Date.now());
        const isToday = !activeDate || activeDate === liveToday;
        const defaultSentSub = isToday ? 'delivered today' : ('delivered · ' + activeDate);

        $('kpiQueue').textContent = String(queueDepth);
        $('kpiQueueSub').textContent = queueDepth > 0
          ? (activeCount + ' sending · ' + Math.max(0, queueDepth - activeCount) + ' waiting · ~' + Math.max(1, Math.round(estDrainMs / 1000)) + 's' + (inflightBySeva ? (' · ' + inflightBySeva) : ''))
          : ('idle · max ' + (stats.maxQueueDepth || 20));
        $('kpiSent').textContent = String(stats.sentTotal || 0);
        $('kpiSentSub').textContent = sentBySeva || defaultSentSub;
        $('kpiFailed').textContent = String(stats.failedTotal || 0);
        $('kpiFailedSub').textContent = failedBySeva || 'needs attention';
        $('kpiDedup').textContent = String(stats.dedupTotal || 0);
        $('kpiDedupSub').textContent = dedupBySeva || 'repeat sends prevented';

        const bookings = snap?.bookings || {};
        const rows = Array.isArray(bookings.rows) ? bookings.rows : [];
        let okCount = 0;
        let failCount = 0;
        let pendCount = 0;
        let okInr = 0;
        let otherInr = 0;
        for (const r of rows) {
          const st = String(r.status || '').toUpperCase();
          if (st === 'SUCCESS') {
            okCount += 1;
            okInr += parseInrAmount(r.amountText);
          } else if (st === 'FAILED') {
            failCount += 1;
            otherInr += parseInrAmount(r.amountText);
          } else if (st === 'PENDING') {
            pendCount += 1;
            otherInr += parseInrAmount(r.amountText);
          }
        }
        $('kpiCsvOk').textContent = String(okCount);
        $('kpiCsvOkSub').textContent = okInr > 0
          ? (rows.length + ' rows · ' + formatInr(okInr) + ' confirmed')
          : (rows.length + ' rows logged');
        $('kpiCsvFail').textContent = String(failCount);
        $('kpiCsvPend').textContent = String(pendCount);
        $('kpiCsvOtherSub').textContent = otherInr > 0
          ? ('failed / pending · ' + formatInr(otherInr))
          : 'failed / pending rows';
        $('qrFootRight').textContent =
          'send_gap=' + (stats.minSendIntervalMs ?? 0) + 'ms · dedup_cache=' + (stats.sentDedupCount || 0) + ' · stream: SSE';

        state.lastSyncAt = Number(snap?.generatedAt || Date.now());
        updateLastSyncTicker();
      }

      function updateQrSummaryBar(snap, activeSevaSummary = '') {
        const activeDate = snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || 'today';
        const filterLabel =
          state.qrFilter === 'INFLIGHT' ? 'Queued & sending' :
          state.qrFilter === 'SENT' ? 'Sent' :
          state.qrFilter === 'AWAITING' ? 'Awaiting payment outcome' :
          state.qrFilter === 'PENDING' ? 'Payment pending' :
          state.qrFilter === 'EXPIRED' ? 'Payment timer ended' :
          state.qrFilter === 'FAILED' ? 'Failed' :
          state.qrFilter === 'DEDUP' ? 'Duplicate sends blocked' : 'All dispatches';
        const items = [
          { label: 'Date:', value: activeDate, cls: 'ed-acc' },
          { label: 'View:', value: filterLabel, cls: 'ed-val' },
        ];
        const sevaLbl = formatFilterLabel(state.qrServiceFilter);
        if (sevaLbl) items.push({ label: 'Seva:', value: sevaLbl, cls: 'ed-acc' });
        if (activeSevaSummary) items.push({ label: 'By Seva:', value: activeSevaSummary, cls: 'ed-acc' });
        if (state.qrDateFilter !== 'ALL') items.push({ label: 'Slot:', value: state.qrDateFilter, cls: 'ed-acc' });
        if (state.focusTicketId) items.push({ label: 'Pinned:', value: '#' + state.focusTicketId, cls: 'ed-acc' });
        if (state.focusCustomerKey) items.push({ label: 'Customer:', value: state.focusCustomerKey.replace(/^(?:PH|LBL):/, ''), cls: 'ed-acc' });
        items.push({ label: 'Order:', value: 'Latest first (up to 200)', cls: 'ed-val' });
        const qTrim = state.qrQuery.trim();
        if (qTrim) {
          items.push({ label: 'Search:', value: '"' + qTrim + '"', cls: 'ed-search' });
        }
        const maxQueue = snap?.stats?.maxQueueDepth || 20;
        const intervalMs = snap?.stats?.minSendIntervalMs ?? 350;
        renderSummaryBar('qrSummaryBar', items, '1-by-1 WhatsApp dispatch (' + intervalMs + 'ms gap · max ' + maxQueue + ' queued)');
      }

      function updateCsvSummaryBar(dateStamp, filteredInr = 0) {
        const activeDate = dateStamp || state.selectedDate || BOOT.initialDate || 'today';
        const filterLabel =
          state.csvFilter === 'SUCCESS' ? 'Confirmed only' :
          state.csvFilter === 'FAILED' ? 'Failed only' :
          state.csvFilter === 'PENDING' ? 'Pending only' : 'All settled bookings';
        const items = [
          { label: 'Date:', value: activeDate, cls: 'ed-acc' },
          { label: 'View:', value: filterLabel, cls: 'ed-val' },
        ];
        const sevaLbl = formatFilterLabel(state.csvServiceFilter);
        if (sevaLbl) items.push({ label: 'Seva:', value: sevaLbl, cls: 'ed-acc' });
        if (state.csvDateFilter !== 'ALL') items.push({ label: 'Slot:', value: state.csvDateFilter, cls: 'ed-acc' });
        if (state.focusTicketId) items.push({ label: 'Pinned:', value: '#' + state.focusTicketId, cls: 'ed-acc' });
        if (filteredInr > 0) items.push({ label: 'Confirmed:', value: formatInr(filteredInr), cls: 'ed-acc' });
        items.push({ label: 'Order:', value: 'Newest first', cls: 'ed-val' });
        const qTrim = state.csvQuery.trim();
        if (qTrim) {
          items.push({ label: 'Search:', value: '"' + qTrim + '"', cls: 'ed-search' });
        }
        renderSummaryBar('csvSummaryBar', items, 'All TTD Sevas · Zero pilgrim PII saved in CSV');
      }

      function renderCustomerFocusBar(customerGroups) {
        const bar = $('customerFocusBar');
        const metaEl = $('customerFocusMeta');
        if (!bar || !metaEl) return;
        if (!state.focusCustomerKey) {
          bar.hidden = true;
          metaEl.textContent = '';
          return;
        }
        const g = customerGroups.get(state.focusCustomerKey);
        if (!g) {
          state.focusCustomerKey = '';
          bar.hidden = true;
          metaEl.textContent = '';
          return;
        }
        bar.hidden = false;
        metaEl.textContent = '';
        const pushPart = (label, cls) => {
          const s = document.createElement('span');
          if (cls) s.className = cls;
          s.textContent = label;
          metaEl.appendChild(s);
        };
        pushPart('Customer:', 'ed-key');
        pushPart(g.label || state.focusCustomerKey, 'ed-acc');
        pushPart('·', 'ed-sep');
        pushPart(g.count + (g.count === 1 ? ' QR' : ' QRs'), 'ed-val');
        if (g.confirmedCount > 0) {
          pushPart('·', 'ed-sep');
          pushPart(g.confirmedCount + ' confirmed' + (g.confirmedInr > 0 ? (' ' + formatInr(g.confirmedInr)) : ''), 'ok');
        }
        if (g.awaitingCount > 0) {
          pushPart('·', 'ed-sep');
          pushPart(g.awaitingCount + ' awaiting', 'wait');
        }
        if (g.failedCount > 0) {
          pushPart('·', 'ed-sep');
          pushPart(g.failedCount + ' failed', 'bad');
        }
      }

      function renderQrTable(snap) {
        const list = Array.isArray(snap?.recentQr) ? snap.recentQr : [];
        const nowMs = Date.now();
        const annotated = annotateQrSnapshotEntries(snap, nowMs);
        state.annotatedQr = annotated;
        const customerGroups = buildCustomerGroupStats(annotated);
        renderCustomerFocusBar(customerGroups);
        renderUrgentAndTitle(snap, nowMs);
        renderServiceAndDateBars({
          rows: annotated,
          serviceSegId: 'qrServiceSeg',
          dateSegId: 'qrDateSeg',
          activeService: state.qrServiceFilter,
          activeDate: state.qrDateFilter,
          onServiceChange: (k) => { state.qrServiceFilter = k; renderQrTable(state.snapshot || snap); },
          onDateChange: (k) => { state.qrDateFilter = k; renderQrTable(state.snapshot || snap); },
        });

        let inflightCount = 0;
        let sentCount = 0;
        let awaitingCount = 0;
        let pendingCount = 0;
        let expiredCount = 0;
        let failedCount = 0;
        let dedupCount = 0;
        const statusBucket = [];
        for (const entry of annotated) {
          const life = entry.life;
          if (life.isInflight) inflightCount += 1;
          if (life.isSent) sentCount += 1;
          if (life.isAwaiting) awaitingCount += 1;
          if (life.isPendingOutcome) pendingCount += 1;
          if (life.isExpired) expiredCount += 1;
          if (life.isFailed) failedCount += 1;
          if (life.hasDedup) dedupCount += 1;
          if (
            state.qrFilter === 'ALL' ||
            (state.qrFilter === 'INFLIGHT' && life.isInflight) ||
            (state.qrFilter === 'SENT' && life.isSent) ||
            (state.qrFilter === 'AWAITING' && life.isAwaiting) ||
            (state.qrFilter === 'PENDING' && life.isPendingOutcome) ||
            (state.qrFilter === 'EXPIRED' && life.isExpired) ||
            (state.qrFilter === 'FAILED' && life.isFailed) ||
            (state.qrFilter === 'DEDUP' && life.hasDedup)
          ) {
            statusBucket.push(entry);
          }
        }
        const setQrCount = (key, val) => {
          const el = document.querySelector('[data-qr-count="' + key + '"]');
          if (el) el.textContent = String(val);
        };
        setQrCount('ALL', list.length);
        setQrCount('INFLIGHT', inflightCount);
        setQrCount('SENT', sentCount);
        setQrCount('AWAITING', awaitingCount);
        setQrCount('PENDING', pendingCount);
        setQrCount('EXPIRED', expiredCount);
        setQrCount('FAILED', failedCount);
        setQrCount('DEDUP', dedupCount);

        const q = state.qrQuery.trim().toLowerCase();
        const filtered = annotated.filter((entry) => {
          const item = entry.item;
          const life = entry.life;
          if (state.qrFilter === 'INFLIGHT' && !life.isInflight) return false;
          if (state.qrFilter === 'SENT' && !life.isSent) return false;
          if (state.qrFilter === 'AWAITING' && !life.isAwaiting) return false;
          if (state.qrFilter === 'PENDING' && !life.isPendingOutcome) return false;
          if (state.qrFilter === 'EXPIRED' && !life.isExpired) return false;
          if (state.qrFilter === 'FAILED' && !life.isFailed) return false;
          if (state.qrFilter === 'DEDUP' && !life.hasDedup) return false;
          if (!matchesServiceFilter(entry, state.qrServiceFilter)) return false;
          if (state.qrDateFilter !== 'ALL' && entry.slotDate !== state.qrDateFilter) return false;
          if (state.focusCustomerKey && entry.customerKey !== state.focusCustomerKey) return false;
          if (!q) return true;
          const ackMeta = formatDeliveryAckMeta(item.deliveryAck);
          const ackSearchText = ackMeta ? ackMeta.kw : (life.isSent ? 'unread awaiting ack' : '');
          const hay = [
            item.recipientLabel,
            String(item.recipientLabel || '').split(' ').join(''),
            item.serviceLabel,
            entry.sevaInfo.shortCode,
            entry.sevaInfo.sevaTitle,
            entry.sevaInfo.templeLabel,
            item.ticketId,
            entry.outcome?.bookingRefNo || '',
            entry.outcome?.status || '',
            life.isExpired ? 'expired timer ended' : '',
            ackSearchText,
            Number(item.repliedAt) > 0 ? 'replied reply' : '',
            item.dateLabel,
            item.slotLabel,
            item.messageId,
            item.error,
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });
        updateQrSummaryBar(snap, formatShortCodeSummary(filtered.length ? filtered : statusBucket));

        $('qrCountLabel').textContent = filtered.length === list.length
          ? (list.length + (list.length === 1 ? ' entry' : ' entries'))
          : (filtered.length + ' / ' + list.length + ' entries');
        $('qrFootLeft').textContent =
          '(' + filtered.length + ' row' + (filtered.length === 1 ? '' : 's') + ') · ' + state.lastFetchMs + 'ms';

        const body = $('qrTableBody');
        body.textContent = '';

        if (filtered.length === 0) {
          const activeDate = snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || 'today';
          const tr = document.createElement('tr');
          const emptyTd = document.createElement('td');
          emptyTd.className = 'empty';
          emptyTd.colSpan = 9;
          emptyTd.textContent = list.length === 0
            ? ('0 rows — no QR sends logged yet for ' + activeDate)
            : '0 rows — no QR sends match this query';
          tr.appendChild(emptyTd);
          body.appendChild(tr);
          return;
        }

        for (const entry of filtered) {
          const item = entry.item;
          const tr = document.createElement('tr');
          const st = String(item.status || '').toUpperCase();
          const prevSt = state.seenQrStates.get(item.seq);
          if (state.hasRenderedOnce && prevSt !== st) {
            tr.classList.add('is-flash');
          }
          if (state.focusTicketId && entry.cleanTid && entry.cleanTid === state.focusTicketId) {
            tr.classList.add('row-linked');
          }
          state.seenQrStates.set(item.seq, st);

          const posLabel = item.queuePosition > 0
            ? (String(item.seq).padStart(2, '0') + ' (Q' + item.queuePosition + ')')
            : String(item.seq).padStart(2, '0');
          const cls =
            st === 'SENT' ? 'ok' :
            st === 'ACTIVE' ? 'runc' :
            st === 'FAILED' ? 'bad' : 'runc';
          const statusLabel =
            st === 'ACTIVE' ? 'sending' :
            st === 'QUEUED' ? 'queued' :
            st === 'SENT' ? 'sent' : 'failed';

          const statusTd = statusCell(statusLabel, cls, st === 'ACTIVE');
          if (st === 'ACTIVE') {
            const activeSince = Number(item.startedAt || item.enqueuedAt || 0);
            if (activeSince > 0) {
              const pill = statusTd.querySelector('.pill');
              if (pill) {
                pill.setAttribute('data-active-since', String(activeSince));
                pill.textContent = 'sending · ' + formatDurationCompact(Math.max(0, Date.now() - activeSince));
              }
            }
          }

          const ticketTd = document.createElement('td');
          if (entry.cleanTid) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cell-btn' + (state.focusTicketId === entry.cleanTid ? ' is-pinned' : '');
            const baseLbl = '#' + entry.cleanTid;
            btn.textContent = baseLbl;
            btn.title = 'Click to highlight matching booking rows & copy #' + entry.cleanTid;
            btn.addEventListener('click', () => {
              copyTextWithFeedback(btn, '#' + entry.cleanTid, baseLbl);
              toggleFocusTicket(entry.cleanTid);
            });
            ticketTd.appendChild(btn);
          } else {
            ticketTd.textContent = '—';
          }

          const when = item.settledAt
            ? new Date(item.settledAt).toLocaleTimeString()
            : (item.enqueuedAt ? new Date(item.enqueuedAt).toLocaleTimeString() : '');
          const detailParts = [];
          if (when) detailParts.push(when);
          if (Number.isFinite(item.durationMs) && item.durationMs >= 0) detailParts.push(item.durationMs + 'ms');
          if (item.error) detailParts.push(item.error);
          else if (item.messageId) detailParts.push('msg ' + item.messageId.slice(-8));

          const timingTd = document.createElement('td');
          timingTd.className = st === 'FAILED' ? 'r bad wrap-cell' : 'r mu wrap-cell';
          timingTd.appendChild(document.createTextNode(detailParts.join(' · ') || '—'));

          if (Number(item.durationMs) > 4000) {
            const slowTag = document.createElement('span');
            slowTag.className = 'mini-tag wait';
            slowTag.textContent = 'slow';
            timingTd.appendChild(slowTag);
          }
          if (Number(item.dedupHits) > 0) {
            const dupTag = document.createElement('span');
            dupTag.className = 'mini-tag runc';
            dupTag.textContent = item.dedupHits + 'x dedup';
            timingTd.appendChild(dupTag);
          }
          if (st === 'SENT' && entry.cleanTid) {
            const outTag = document.createElement('span');
            if (entry.outcome?.status === 'SUCCESS') {
              outTag.className = 'mini-tag ok';
              outTag.textContent = entry.outcome.bookingRefNo ? ('→ ' + entry.outcome.bookingRefNo) : '→ confirmed';
            } else if (entry.outcome?.status === 'FAILED') {
              outTag.className = 'mini-tag bad';
              outTag.textContent = '→ failed';
            } else if (entry.outcome?.status === 'PENDING') {
              outTag.className = 'mini-tag wait';
              outTag.textContent = '→ pending';
            } else if (entry.life?.expiresAt > 0) {
              outTag.setAttribute('data-pay-expires', String(entry.life.expiresAt));
              applyPayTimerTag(outTag, entry.life.expiresAt, nowMs);
            } else {
              outTag.className = 'mini-tag mu';
              outTag.textContent = 'awaiting';
            }
            timingTd.appendChild(outTag);
          } else if (st !== 'FAILED' && entry.life?.expiresAt > 0) {
            const timerTag = document.createElement('span');
            timerTag.setAttribute('data-pay-expires', String(entry.life.expiresAt));
            applyPayTimerTag(timerTag, entry.life.expiresAt, nowMs);
            timingTd.appendChild(timerTag);
          }

          const recipTd = document.createElement('td');
          recipTd.className = 'wrap-cell';
          if (item.recipientLabel) {
            const recipBtn = document.createElement('button');
            recipBtn.type = 'button';
            recipBtn.className = 'cell-btn' + (state.focusCustomerKey && state.focusCustomerKey === entry.customerKey ? ' is-pinned' : '');
            recipBtn.textContent = item.recipientLabel;
            const grp = customerGroups.get(entry.customerKey);
            recipBtn.title = grp && grp.count > 1
              ? ('Filter all ' + grp.count + ' QRs for this customer')
              : 'Filter QRs for this customer';
            recipBtn.addEventListener('click', () => toggleFocusCustomer(entry.customerKey));
            recipTd.appendChild(recipBtn);
            if (grp && grp.count > 1) {
              const cntTag = document.createElement('span');
              cntTag.className = 'mini-tag runc';
              cntTag.textContent = grp.count + 'x';
              cntTag.title = grp.count + ' QRs to this recipient';
              recipTd.appendChild(cntTag);
            }
          } else {
            recipTd.textContent = '—';
          }

          const waStatusTd = buildWhatsappStatusCell(item, st);

          tr.appendChild(td(posLabel, 'mu'));
          tr.appendChild(statusTd);
          tr.appendChild(waStatusTd);
          tr.appendChild(recipTd);
          tr.appendChild(serviceCell(entry.sevaInfo));
          tr.appendChild(td([item.dateLabel, item.slotLabel].filter(Boolean).join(' · ')));
          tr.appendChild(ticketTd);
          tr.appendChild(td(item.amountText, 'r'));
          tr.appendChild(timingTd);
          body.appendChild(tr);
        }
      }

      function renderDateSelect(bookings) {
        const sel = $('dateSelect');
        const currentDate = bookings?.dateStamp || state.selectedDate || BOOT.initialDate;
        const dates = new Set(Array.isArray(bookings?.availableDates) ? bookings.availableDates : []);
        if (currentDate) dates.add(currentDate);
        const sorted = Array.from(dates).sort((a, b) => b.localeCompare(a));

        const existingKey = Array.from(sel.options).map((o) => o.value).join(',');
        const nextKey = sorted.join(',');
        if (existingKey !== nextKey) {
          sel.textContent = '';
          for (const d of sorted) {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            sel.appendChild(opt);
          }
        }
        if (currentDate) sel.value = currentDate;

        const logSeg = $('logDateSeg');
        if (logSeg) {
          logSeg.textContent = '';
          sorted.slice(0, 4).forEach((d) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.setAttribute('aria-pressed', d === currentDate ? 'true' : 'false');
            btn.textContent = d;
            btn.addEventListener('click', () => selectLogDate(d));
            logSeg.appendChild(btn);
          });
        }
      }

      function renderCsvTable(snap) {
        const bookings = snap?.bookings || {};
        renderDateSelect(bookings);
        const dateStamp = bookings.dateStamp || state.selectedDate || BOOT.initialDate || 'today';
        const rows = Array.isArray(bookings.rows) ? bookings.rows : [];
        const qrSevaByTicket = buildQrSevaByTicketMap(snap);
        const annotated = rows.map((r) => {
          const cleanTid = normalizeTicketId(r.ticketId);
          const matchedQr = cleanTid ? (qrSevaByTicket.get(cleanTid) || null) : null;
          const sevaInfo = parseSevaDisplayInfo(
            r.service,
            r.bookingRefNo,
            r.routePath,
            '',
            matchedQr?.templeLabel || '',
          );
          const enrichedRawService =
            !matchedQr || sevaInfo.rawService.includes('(') || !matchedQr.templeLabel
              ? (r.service || '')
              : (sevaInfo.sevaTitle + ' (' + matchedQr.templeLabel + ')');
          return {
            r,
            sevaInfo,
            rawService: enrichedRawService,
            family: sevaInfo.family,
            slotDate: normalizeDarshanDate(r.slotDate),
          };
        });
        renderServiceAndDateBars({
          rows: annotated,
          serviceSegId: 'csvServiceSeg',
          dateSegId: 'csvDateSeg',
          activeService: state.csvServiceFilter,
          activeDate: state.csvDateFilter,
          onServiceChange: (k) => { state.csvServiceFilter = k; renderCsvTable(state.snapshot || snap); },
          onDateChange: (k) => { state.csvDateFilter = k; renderCsvTable(state.snapshot || snap); },
        });
        const q = state.csvQuery.trim().toLowerCase();
        const filteredEntries = annotated.filter((entry) => {
          const r = entry.r;
          const st = String(r.status || '').toUpperCase();
          if (state.csvFilter !== 'ALL' && st !== state.csvFilter) return false;
          if (!matchesServiceFilter(entry, state.csvServiceFilter)) return false;
          if (state.csvDateFilter !== 'ALL' && entry.slotDate !== state.csvDateFilter) return false;
          if (!q) return true;
          const hay = [
            r.recordedAt,
            r.status,
            r.service,
            entry.sevaInfo.shortCode,
            entry.sevaInfo.sevaTitle,
            entry.sevaInfo.templeLabel,
            r.bookingRefNo,
            r.ticketId,
            r.amountText,
            r.slotDate,
            r.routePath,
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });
        const filtered = filteredEntries.map((entry) => entry.r);
        state.filteredCsvRows = filtered;

        let filteredConfirmedInr = 0;
        for (const r of filtered) {
          if (String(r.status || '').toUpperCase() === 'SUCCESS') {
            filteredConfirmedInr += parseInrAmount(r.amountText);
          }
        }
        updateCsvSummaryBar(dateStamp, filteredConfirmedInr);
        $('csvFileTitle').textContent = bookings.fileName || ('bookings-' + dateStamp + '.csv');

        let okCount = 0;
        let failCount = 0;
        let pendCount = 0;
        for (const r of rows) {
          const st = String(r.status || '').toUpperCase();
          if (st === 'SUCCESS') okCount += 1;
          else if (st === 'FAILED') failCount += 1;
          else if (st === 'PENDING') pendCount += 1;
        }
        const setCsvCount = (key, val) => {
          const el = document.querySelector('[data-csv-count="' + key + '"]');
          if (el) el.textContent = String(val);
        };
        setCsvCount('ALL', rows.length);
        setCsvCount('SUCCESS', okCount);
        setCsvCount('FAILED', failCount);
        setCsvCount('PENDING', pendCount);

        $('csvCountLabel').textContent = filtered.length === rows.length
          ? (rows.length + (rows.length === 1 ? ' row' : ' rows'))
          : (filtered.length + ' / ' + rows.length + ' rows');
        $('csvFootLeft').textContent =
          '(' + filtered.length + ' row' + (filtered.length === 1 ? '' : 's') + (filteredConfirmedInr > 0 ? (' · ' + formatInr(filteredConfirmedInr) + ' confirmed') : '') + ') · ' + state.lastFetchMs + 'ms · zero names or phone numbers stored';

        const body = $('csvTableBody');
        body.textContent = '';

        if (filtered.length === 0) {
          const tr = document.createElement('tr');
          const emptyTd = document.createElement('td');
          emptyTd.className = 'empty';
          emptyTd.colSpan = 10;
          emptyTd.textContent = rows.length === 0
            ? ('No booking rows logged yet for ' + dateStamp)
            : '0 rows — no booking rows match this query';
          tr.appendChild(emptyTd);
          body.appendChild(tr);
          return;
        }

        for (const entry of filteredEntries) {
          const r = entry.r;
          const tr = document.createElement('tr');
          const rowKey = [r.recordedAt, r.status, r.bookingRefNo, r.ticketId].join('|');
          if (state.hasRenderedOnce && !state.seenCsvKeys.has(rowKey)) {
            tr.classList.add('is-flash');
          }
          const cleanTid = normalizeTicketId(r.ticketId);
          if (state.focusTicketId && cleanTid && cleanTid === state.focusTicketId) {
            tr.classList.add('row-linked');
          }
          state.seenCsvKeys.add(rowKey);

          const st = String(r.status || '').toUpperCase();
          const cls = st === 'SUCCESS' ? 'ok' : st === 'FAILED' ? 'bad' : 'wait';
          const label = st === 'SUCCESS' ? 'success' : st === 'FAILED' ? 'failed' : 'pending';

          const refTd = document.createElement('td');
          if (r.bookingRefNo) {
            const refBtn = document.createElement('button');
            refBtn.type = 'button';
            refBtn.className = 'cell-btn';
            refBtn.textContent = r.bookingRefNo;
            refBtn.title = 'Click to copy booking_ref';
            refBtn.addEventListener('click', () => copyTextWithFeedback(refBtn, r.bookingRefNo, r.bookingRefNo));
            refTd.appendChild(refBtn);
          } else {
            refTd.textContent = '—';
          }

          const tidTd = document.createElement('td');
          if (cleanTid) {
            const tidBtn = document.createElement('button');
            tidBtn.type = 'button';
            tidBtn.className = 'cell-btn' + (state.focusTicketId === cleanTid ? ' is-pinned' : '');
            tidBtn.textContent = cleanTid;
            tidBtn.title = 'Click to highlight matching QR dispatch & copy ticket_id';
            tidBtn.addEventListener('click', () => {
              copyTextWithFeedback(tidBtn, cleanTid, cleanTid);
              toggleFocusTicket(cleanTid);
            });
            tidTd.appendChild(tidBtn);
          } else {
            tidTd.textContent = '—';
          }

          tr.appendChild(td(r.recordedAt));
          tr.appendChild(statusCell(label, cls));
          tr.appendChild(serviceCell(entry.sevaInfo));
          tr.appendChild(refTd);
          tr.appendChild(tidTd);
          tr.appendChild(td(r.amountText, 'r'));
          tr.appendChild(td(r.txnDateTime));
          tr.appendChild(td(r.slotDate));
          tr.appendChild(td(r.slotTime));
          tr.appendChild(td(r.routePath, 'mu wrap-cell'));
          body.appendChild(tr);
        }
      }

      function renderRollupTable(rollup) {
        const days = Array.isArray(rollup?.days) ? rollup.days : [];
        const totals = rollup?.totals || {};
        $('rollupDaysTag').textContent = (totals.daysCount || days.length) + ((days.length === 1) ? ' day' : ' days');
        $('rollupTotalInrTag').textContent = formatInr(totals.confirmedInr || 0) + ' confirmed';
        $('rollupFootRight').textContent =
          'total qr_sent=' + (totals.qrSent || 0) + ' · confirmed=' + (totals.csvSuccess || 0) + ' · failed=' + (totals.csvFailed || 0);

        const body = $('rollupTableBody');
        body.textContent = '';
        if (days.length === 0) {
          const tr = document.createElement('tr');
          const emptyTd = document.createElement('td');
          emptyTd.className = 'empty';
          emptyTd.colSpan = 8;
          emptyTd.textContent = 'No historical days recorded yet';
          tr.appendChild(emptyTd);
          body.appendChild(tr);
          return;
        }
        for (const d of days) {
          const tr = document.createElement('tr');
          tr.className = 'is-jump' + (d.dateStamp === state.selectedDate ? ' row-linked' : '');
          tr.title = 'Click to open logs for ' + d.dateStamp;
          tr.addEventListener('click', () => selectLogDate(d.dateStamp));
          tr.appendChild(td(d.dateStamp, d.dateStamp === state.selectedDate ? 'ed-acc' : ''));
          tr.appendChild(td(String(d.qrSent || 0), 'r ok'));
          tr.appendChild(td(String(d.qrFailed || 0), d.qrFailed > 0 ? 'r bad' : 'r mu'));
          tr.appendChild(td(String(d.qrDedup || 0), d.qrDedup > 0 ? 'r runc' : 'r mu'));
          tr.appendChild(td(String(d.csvSuccess || 0), 'r ok'));
          tr.appendChild(td(String(d.csvFailed || 0), d.csvFailed > 0 ? 'r bad' : 'r mu'));
          tr.appendChild(td(String(d.csvPending || 0), d.csvPending > 0 ? 'r wait' : 'r mu'));
          tr.appendChild(td(formatInr(d.confirmedInr || 0), 'r'));
          body.appendChild(tr);
        }
      }

      async function fetchRollup() {
        const res = await fetch('/dashboard/rollup', {
          headers: { 'X-TTD-Dashboard-Token': BOOT.token },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.ok) {
          state.rollupData = data;
          if (state.rollupOpen) renderRollupTable(data);
        }
      }

      function buildSevaAnalytics(snap) {
        const recentQr = Array.isArray(snap?.recentQr) ? snap.recentQr : [];
        const bookingRows = Array.isArray(snap?.bookings?.rows) ? snap.bookings.rows : [];
        const qrSevaByTicket = buildQrSevaByTicketMap(snap);
        const groups = new Map();

        const getGroup = (sevaInfo) => {
          const code = String(sevaInfo?.shortCode || 'TTD').trim().toUpperCase() || 'TTD';
          const title = String(sevaInfo?.sevaTitle || sevaInfo?.rawService || 'TTD Booking').trim() || 'TTD Booking';
          const temple = String(sevaInfo?.templeLabel || '').trim();
          const key = code + '|' + title.toLowerCase() + '|' + temple.toLowerCase();
          let grp = groups.get(key);
          if (!grp) {
            grp = {
              key,
              shortCode: code,
              sevaTitle: title,
              templeLabel: temple,
              qrSent: 0,
              qrFailed: 0,
              confirmed: 0,
              csvFailed: 0,
              csvPending: 0,
              confirmedInr: 0,
            };
            groups.set(key, grp);
          }
          return grp;
        };

        for (const item of recentQr) {
          const st = String(item?.status || '').toUpperCase();
          const info = parseSevaDisplayInfo(item?.serviceLabel, '', '', item?.serviceCode, item?.templeLabel);
          const grp = getGroup(info);
          if (st === 'SENT') grp.qrSent += 1;
          else if (st === 'FAILED') grp.qrFailed += 1;
        }

        for (const r of bookingRows) {
          const cleanTid = normalizeTicketId(r?.ticketId);
          const matchedQr = cleanTid ? (qrSevaByTicket.get(cleanTid) || null) : null;
          const info = parseSevaDisplayInfo(
            r?.service,
            r?.bookingRefNo,
            r?.routePath,
            '',
            matchedQr?.templeLabel || '',
          );
          const grp = getGroup(info);
          const st = String(r?.status || '').toUpperCase();
          if (st === 'SUCCESS') {
            grp.confirmed += 1;
            grp.confirmedInr += parseInrAmount(r?.amountText);
          } else if (st === 'FAILED') {
            grp.csvFailed += 1;
          } else if (st === 'PENDING') {
            grp.csvPending += 1;
          }
        }

        const list = Array.from(groups.values()).map((g) => {
          const totalCsv = g.confirmed + g.csvFailed + g.csvPending;
          const denom = Math.max(g.qrSent, totalCsv);
          const pct = denom > 0 ? Math.min(100, Math.round((g.confirmed / denom) * 100)) : 0;
          return {
            ...g,
            denom,
            convPct: denom > 0 ? pct : null,
            convLabel: denom > 0 ? (pct + '% (' + g.confirmed + '/' + denom + ')') : '—',
          };
        });
        list.sort((a, b) =>
          (b.confirmedInr - a.confirmedInr) ||
          (b.confirmed - a.confirmed) ||
          (b.qrSent - a.qrSent) ||
          a.sevaTitle.localeCompare(b.sevaTitle),
        );
        return list;
      }

      function renderSevaAnalyticsPanel(snap) {
        const body = $('sevaTableBody');
        const dateTag = $('sevaDateTag');
        const convTag = $('sevaConvTag');
        const revTag = $('sevaRevenueTag');
        const footRight = $('sevaFootRight');
        if (!body) return;

        const dateStamp = snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || 'today';
        const groups = buildSevaAnalytics(snap);
        let totalQrSent = 0;
        let totalConfirmed = 0;
        let totalCsvAttempts = 0;
        let totalInr = 0;
        for (const g of groups) {
          totalQrSent += g.qrSent;
          totalConfirmed += g.confirmed;
          totalCsvAttempts += g.confirmed + g.csvFailed + g.csvPending;
          totalInr += g.confirmedInr;
        }
        const totalDenom = Math.max(totalQrSent, totalCsvAttempts);
        const totalPct = totalDenom > 0 ? Math.min(100, Math.round((totalConfirmed / totalDenom) * 100)) : 0;

        if (dateTag) dateTag.textContent = dateStamp;
        if (convTag) convTag.textContent = totalDenom > 0 ? (totalPct + '% (' + totalConfirmed + '/' + totalDenom + ')') : '0% conv';
        if (revTag) revTag.textContent = formatInr(totalInr) + ' confirmed';
        if (footRight) footRight.textContent = groups.length + (groups.length === 1 ? ' Seva group' : ' Seva groups');

        body.textContent = '';
        if (groups.length === 0) {
          const tr = document.createElement('tr');
          const emptyTd = document.createElement('td');
          emptyTd.className = 'empty';
          emptyTd.colSpan = 8;
          emptyTd.textContent = 'No Seva activity recorded yet for ' + dateStamp;
          tr.appendChild(emptyTd);
          body.appendChild(tr);
          return;
        }
        for (const g of groups) {
          const tr = document.createElement('tr');
          const codeTd = document.createElement('td');
          const codeBadge = document.createElement('span');
          codeBadge.className = 'svc-code';
          codeBadge.textContent = g.shortCode;
          codeTd.appendChild(codeBadge);
          tr.appendChild(codeTd);

          const nameTd = document.createElement('td');
          nameTd.className = 'svc-cell';
          nameTd.appendChild(document.createTextNode(g.sevaTitle));
          if (g.templeLabel) {
            const sub = document.createElement('div');
            sub.className = 'svc-sub';
            sub.textContent = g.templeLabel;
            nameTd.appendChild(sub);
          }
          tr.appendChild(nameTd);
          tr.appendChild(td(String(g.qrSent), 'r ok'));
          tr.appendChild(td(String(g.confirmed), 'r ok'));
          tr.appendChild(td(String(g.csvFailed), g.csvFailed > 0 ? 'r bad' : 'r mu'));
          tr.appendChild(td(String(g.csvPending), g.csvPending > 0 ? 'r wait' : 'r mu'));
          tr.appendChild(td(g.convLabel, g.convPct !== null && g.convPct >= 50 ? 'r ok' : 'r mu'));
          tr.appendChild(td(formatInr(g.confirmedInr), 'r'));
          body.appendChild(tr);
        }
      }

      function buildEodSummaryText(snap) {
        const stats = snap?.stats || {};
        const rows = Array.isArray(snap?.bookings?.rows) ? snap.bookings.rows : [];
        const dateStamp = snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || formatLocalDateStamp();
        let confirmed = 0;
        let failed = 0;
        let pending = 0;
        let totalInr = 0;
        for (const r of rows) {
          const st = String(r?.status || '').toUpperCase();
          if (st === 'SUCCESS') {
            confirmed += 1;
            totalInr += parseInrAmount(r?.amountText);
          } else if (st === 'FAILED') {
            failed += 1;
          } else if (st === 'PENDING') {
            pending += 1;
          }
        }
        const groups = buildSevaAnalytics(snap);
        const lines = [
          '*TTD Booking EOD Summary — ' + dateStamp + '*',
          'QR Sent: ' + (stats.sentTotal || 0) + ' | QR Failed: ' + (stats.failedTotal || 0) + ' | Dedup Blocked: ' + (stats.dedupTotal || 0),
          'Bookings: ' + confirmed + ' Confirmed | ' + failed + ' Failed | ' + pending + ' Pending',
          'Total Collected: ' + formatInr(totalInr),
        ];
        if (groups.length > 0) {
          lines.push('', '*By Seva / Temple:*');
          for (const g of groups.slice(0, 12)) {
            const title = g.templeLabel ? (g.sevaTitle + ' (' + g.templeLabel + ')') : g.sevaTitle;
            const ratio = g.denom > 0 ? (g.confirmed + '/' + g.denom) : String(g.confirmed);
            const amt = g.confirmedInr > 0 ? (' · ' + formatInr(g.confirmedInr)) : '';
            lines.push('• ' + g.shortCode + ' · ' + title + ': ' + ratio + ' confirmed' + amt);
          }
        }
        return lines.join('\\n');
      }

      function applySnapshot(snap) {
        if (!snap || typeof snap !== 'object') return;
        state.snapshot = snap;
        renderTopStatus(snap);
        renderQrTable(snap);
        renderCsvTable(snap);
        if (state.sevaOpen) {
          renderSevaAnalyticsPanel(snap);
        }
        if (state.rollupOpen) {
          fetchRollup().catch(() => {});
        }
        state.hasRenderedOnce = true;
      }

      async function fetchSnapshot() {
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const params = new URLSearchParams();
        if (state.selectedDate) params.set('date', state.selectedDate);
        const res = await fetch('/dashboard/data?' + params.toString(), {
          headers: { 'X-TTD-Dashboard-Token': BOOT.token },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        state.lastFetchMs = Math.max(1, Math.round(t1 - t0));
        if (data?.ok) applySnapshot(data);
      }

      function connectStream() {
        if (state.stream) {
          state.stream.close();
          state.stream = null;
        }
        const params = new URLSearchParams();
        if (state.selectedDate) params.set('date', state.selectedDate);
        if (BOOT.token) params.set('dashToken', BOOT.token);
        const es = new EventSource('/dashboard/stream?' + params.toString());
        state.stream = es;

        es.onopen = () => {
          $('streamDot').className = 'dot';
          $('streamText').textContent = 'auto-sync: live';
          updateLastSyncTicker();
        };
        es.addEventListener('snapshot', (evt) => {
          try {
            const snap = JSON.parse(evt.data);
            applySnapshot(snap);
          } catch (_) {}
        });
        es.onerror = () => {
          $('streamDot').className = 'dot warn';
          $('streamText').textContent = 'auto-sync: reconnecting';
          updateLastSyncTicker();
        };
      }

      document.querySelectorAll('[data-qr-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-qr-filter]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
          btn.setAttribute('aria-pressed', 'true');
          state.qrFilter = btn.getAttribute('data-qr-filter') || 'ALL';
          if (state.snapshot) renderQrTable(state.snapshot);
          else updateQrSummaryBar(null);
        });
      });

      document.querySelectorAll('[data-csv-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-csv-filter]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
          btn.setAttribute('aria-pressed', 'true');
          state.csvFilter = btn.getAttribute('data-csv-filter') || 'ALL';
          if (state.snapshot) renderCsvTable(state.snapshot);
          else updateCsvSummaryBar();
        });
      });

      $('qrSearchInput').addEventListener('input', (e) => {
        state.qrQuery = e.target.value || '';
        if (state.snapshot) renderQrTable(state.snapshot);
        else updateQrSummaryBar(null);
      });
      $('csvSearchInput').addEventListener('input', (e) => {
        state.csvQuery = e.target.value || '';
        if (state.snapshot) renderCsvTable(state.snapshot);
        else updateCsvSummaryBar();
      });
      $('dateSelect').addEventListener('change', () => {
        selectLogDate($('dateSelect').value || '');
      });
      $('downloadCsvBtn').addEventListener('click', () => {
        const params = new URLSearchParams();
        if (state.selectedDate) params.set('date', state.selectedDate);
        if (BOOT.token) params.set('dashToken', BOOT.token);
        window.location.href = '/dashboard/csv?' + params.toString();
      });
      $('downloadFilteredCsvBtn').addEventListener('click', () => {
        const rows = Array.isArray(state.filteredCsvRows) ? state.filteredCsvRows : [];
        const headers = ['Recorded At', 'Status', 'Service', 'Booking Ref', 'Ticket ID', 'Amount', 'Txn DateTime', 'Slot Date', 'Slot Time', 'Route Path'];
        const lines = [headers.join(',')];
        for (const r of rows) {
          lines.push([
            r.recordedAt || '',
            r.status || '',
            r.service || '',
            r.bookingRefNo || '',
            r.ticketId || '',
            r.amountText || '',
            r.txnDateTime || '',
            r.slotDate || '',
            r.slotTime || '',
            r.routePath || '',
          ].map(escapeCsvCellBrowser).join(','));
        }
        const blob = new Blob(['\\uFEFF' + lines.join('\\n') + '\\n'], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const stamp = (state.selectedDate || BOOT.initialDate || 'filtered').replace(/[^A-Za-z0-9._-]/g, '');
        a.download = 'bookings-' + stamp + '-filtered.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      function setTogglePanel(panelId, btnId, stateKey, open, onOpen) {
        state[stateKey] = Boolean(open);
        const panel = $(panelId);
        const btn = $(btnId);
        if (panel) panel.hidden = !state[stateKey];
        if (btn) {
          btn.setAttribute('aria-pressed', state[stateKey] ? 'true' : 'false');
          btn.classList.toggle('is-active', state[stateKey]);
        }
        if (state[stateKey] && typeof onOpen === 'function') {
          onOpen();
        }
      }

      $('rollupToggleBtn').addEventListener('click', () => {
        setTogglePanel('rollupPanel', 'rollupToggleBtn', 'rollupOpen', !state.rollupOpen, () => {
          fetchRollup().catch(() => {});
        });
      });
      $('rollupRefreshBtn').addEventListener('click', () => {
        fetchRollup().catch(() => {});
      });
      $('rollupCloseBtn').addEventListener('click', () => {
        setTogglePanel('rollupPanel', 'rollupToggleBtn', 'rollupOpen', false);
      });
      $('sevaToggleBtn').addEventListener('click', () => {
        setTogglePanel('sevaPanel', 'sevaToggleBtn', 'sevaOpen', !state.sevaOpen, () => {
          if (state.snapshot) renderSevaAnalyticsPanel(state.snapshot);
        });
      });
      $('sevaCloseBtn').addEventListener('click', () => {
        setTogglePanel('sevaPanel', 'sevaToggleBtn', 'sevaOpen', false);
      });
      const triggerCopyEod = (btnEl) => {
        if (!state.snapshot) return;
        copyTextWithFeedback(btnEl, buildEodSummaryText(state.snapshot), 'copy EOD');
      };
      $('copyEodBtn').addEventListener('click', () => triggerCopyEod($('copyEodBtn')));
      $('sevaCopyEodBtn').addEventListener('click', () => triggerCopyEod($('sevaCopyEodBtn')));
      $('clearCustomerFocusBtn').addEventListener('click', () => {
        state.focusCustomerKey = '';
        if (state.snapshot) renderQrTable(state.snapshot);
      });
      $('urgentFilterFailedBtn').addEventListener('click', () => {
        state.qrFilter = 'FAILED';
        document.querySelectorAll('[data-qr-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-qr-filter') === 'FAILED' ? 'true' : 'false');
        });
        if (state.snapshot) renderQrTable(state.snapshot);
      });

      initTheme();
      renderDateSelect({ dateStamp: BOOT.initialDate || '', availableDates: BOOT.initialDate ? [BOOT.initialDate] : [] });
      renderServiceAndDateBars({
        rows: [],
        serviceSegId: 'qrServiceSeg',
        dateSegId: 'qrDateSeg',
        activeService: state.qrServiceFilter,
        activeDate: state.qrDateFilter,
        onServiceChange: (k) => { state.qrServiceFilter = k; if (state.snapshot) renderQrTable(state.snapshot); else updateQrSummaryBar(null); },
        onDateChange: (k) => { state.qrDateFilter = k; if (state.snapshot) renderQrTable(state.snapshot); else updateQrSummaryBar(null); },
      });
      renderServiceAndDateBars({
        rows: [],
        serviceSegId: 'csvServiceSeg',
        dateSegId: 'csvDateSeg',
        activeService: state.csvServiceFilter,
        activeDate: state.csvDateFilter,
        onServiceChange: (k) => { state.csvServiceFilter = k; if (state.snapshot) renderCsvTable(state.snapshot); else updateCsvSummaryBar(); },
        onDateChange: (k) => { state.csvDateFilter = k; if (state.snapshot) renderCsvTable(state.snapshot); else updateCsvSummaryBar(); },
      });
      updateQrSummaryBar(null);
      updateCsvSummaryBar();
      fetchSnapshot().catch(() => {});
      connectStream();
      setInterval(updateLastSyncTicker, 1000);
      setInterval(() => {
        if (!state.stream || state.stream.readyState !== 1) {
          fetchSnapshot().catch(() => {});
        }
      }, 3000);
    })();
  </script>
</body>
</html>
`;
}

module.exports = {
  renderDashboardHtml,
};
