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
    .kpis { display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-top:24px; }
    .kpi { padding:16px 18px 14px; }
    .kl { font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);display:flex;justify-content:space-between;gap:8px; }
    .kl span:last-child { color:var(--tick); }
    .kv { font:500 40px/1.15 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:-.04em;margin:10px 0 4px;font-variant-numeric:tabular-nums; }
    .kc { font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .kc::before { content:"-- ";opacity:.7; }
    .panel { margin-top:28px; }
    .ph { display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 20px;border-bottom:1px dashed var(--line); }
    .ph h2 { margin:0;font:600 15px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;display:flex;align-items:center;gap:10px;flex-wrap:wrap; }
    .tag { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border:1px dashed var(--line);border-radius:3px;padding:1px 7px; }
    .tools { display:flex;gap:8px;flex-wrap:wrap;align-items:center; }
    .seg { display:inline-flex;border:1px dashed var(--line);border-radius:4px;overflow:hidden; }
    .seg button { all:unset;box-sizing:border-box;cursor:pointer;height:30px;padding:0 12px;display:inline-flex;align-items:center;gap:6px;font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border-right:1px dashed var(--line);white-space:nowrap; }
    .seg button:last-child { border-right:0; }
    .seg button:hover { color:var(--tx); }
    .seg button:focus-visible { outline:2px solid var(--acc);outline-offset:-2px; }
    .seg button[aria-pressed="true"] { background:var(--ed);color:var(--acc);box-shadow:inset 0 -2px 0 var(--acc); }
    .seg i { font-style:normal;color:var(--tick); }
    input.in, select.in { height:30px;border:1px dashed var(--line);border-radius:4px;background:var(--ed);color:var(--tx);padding:0 10px;font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    input.in { min-width:230px; }
    select.in { cursor:pointer; }
    input.in::placeholder { color:var(--mut); }
    .ed { display:flex;background:var(--ed);border-bottom:1px dashed var(--line);font:400 13px/1.7 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;padding:10px 0; }
    .gut { padding:0 14px 0 20px;text-align:right;color:var(--tick);user-select:none; }
    .code { flex:1;min-width:0;overflow-x:auto;white-space:pre;padding-right:16px; }
    .k { color:var(--k); } .s { color:var(--s); } .f { color:var(--f); } .n { color:var(--n); } .cm { color:var(--mut); }
    .tw { overflow-x:auto;max-height:430px;overflow-y:auto; }
    table { width:100%;min-width:1000px;border-collapse:collapse; }
    th { position:sticky;top:0;z-index:2;background:var(--panel);text-align:left;padding:10px 20px 8px;border-bottom:1px dashed var(--line);white-space:nowrap;font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx); }
    th small { display:block;font-weight:400;font-size:10px;color:var(--mut); }
    td { padding:0 20px;height:46px;border-bottom:1px dashed var(--line2);white-space:nowrap;font:400 12.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;vertical-align:middle; }
    tbody tr:hover td { background:var(--hov); }
    tbody tr:last-child td { border-bottom:0; }
    tbody tr.is-flash td { animation:rowFlash 900ms ease-out; }
    @keyframes rowFlash { 0% { background:var(--flash); } 100% { background:transparent; } }
    .r { text-align:right; }
    .mu { color:var(--mut); }
    .wrap-cell { max-width:260px;overflow:hidden;text-overflow:ellipsis; }
    .pill { display:inline-flex;align-items:center;gap:7px;font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    .pill::before { content:"";width:7px;height:7px;border-radius:2px;background:currentColor;flex-shrink:0; }
    .pill.is-live::before { animation:pulse 1.4s infinite; }
    .ok { color:var(--ok); } .bad { color:var(--bad); } .wait { color:var(--wait); } .runc { color:var(--run); }
    .empty { text-align:center;color:var(--mut);height:96px; }
    .pf { display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 20px;border-top:1px dashed var(--line);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    @media (prefers-reduced-motion:reduce) { .dot, .pill.is-live::before { animation:none; } }
    @media (max-width:640px) { .wrap { padding:16px 14px 32px; } input.in { min-width:0;width:100%; } .kv { font-size:32px; } }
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
        <div class="seg" role="group" aria-label="Dashboard theme">
          <button type="button" data-theme-choice="console" aria-pressed="true">console</button>
          <button type="button" data-theme-choice="dark" aria-pressed="false">dark</button>
          <button type="button" data-theme-choice="white" aria-pressed="false">white</button>
        </div>
      </div>
    </header>

    <section class="kpis" id="kpis" aria-label="Summary metrics">
      <div class="box kpi">
        <div class="kl"><span>active_queue</span><span>01</span></div>
        <div id="kpiQueue" class="kv">0</div>
        <div id="kpiQueueSub" class="kc">idle · max 20</div>
      </div>
      <div class="box kpi">
        <div class="kl"><span>qr_sent</span><span>02</span></div>
        <div id="kpiSent" class="kv ok">0</div>
        <div id="kpiSentSub" class="kc">delivered this session</div>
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

    <section class="box panel" aria-labelledby="qh">
      <div class="ph">
        <h2 id="qh">Live QR dispatch queue <span class="tag" id="qrCountLabel">0 entries</span></h2>
        <div class="tools">
          <div class="seg" role="group" aria-label="Filter queue by status">
            <button type="button" data-qr-filter="ALL" aria-pressed="true">all <i data-qr-count="ALL">0</i></button>
            <button type="button" data-qr-filter="INFLIGHT" aria-pressed="false">queued <i data-qr-count="INFLIGHT">0</i></button>
            <button type="button" data-qr-filter="SENT" aria-pressed="false">sent <i data-qr-count="SENT">0</i></button>
            <button type="button" data-qr-filter="FAILED" aria-pressed="false">failed <i data-qr-count="FAILED">0</i></button>
          </div>
          <input class="in" id="qrSearchInput" type="search" placeholder="search customer, service, ticket" aria-label="Search queue" />
        </div>
      </div>
      <div class="ed">
        <div class="gut" id="qrSqlGut" aria-hidden="true">1<br>2</div>
        <div class="code" id="qrSqlCode"></div>
      </div>
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>#<small>int</small></th>
              <th>status<small>enum</small></th>
              <th>customer_recipient<small>text</small></th>
              <th>service<small>text</small></th>
              <th>date_slot<small>datetime</small></th>
              <th>ticket_id<small>varchar</small></th>
              <th class="r">amount<small>inr</small></th>
              <th class="r">timing_result<small>ms</small></th>
            </tr>
          </thead>
          <tbody id="qrTableBody">
            <tr><td class="empty" colspan="8">0 rows — no QR sends yet in this session</td></tr>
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
          <button class="btn pri" id="downloadCsvBtn" type="button">↓ Export CSV</button>
        </div>
      </div>
      <div class="ed">
        <div class="gut" id="csvSqlGut" aria-hidden="true">1<br>2</div>
        <div class="code" id="csvSqlCode"></div>
      </div>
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
        qrQuery: '',
        csvFilter: 'ALL',
        csvQuery: '',
        stream: null,
        lastSyncAt: 0,
        lastFetchMs: 0,
        seenQrStates: new Map(),
        seenCsvKeys: new Set(),
        hasRenderedOnce: false,
      };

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

      function appendSqlToken(parent, cls, text) {
        if (!cls) {
          parent.appendChild(document.createTextNode(text));
          return;
        }
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        parent.appendChild(span);
      }

      function renderSqlLines(gutId, codeId, lineBuilders) {
        const gut = $(gutId);
        const code = $(codeId);
        gut.textContent = '';
        code.textContent = '';
        lineBuilders.forEach((buildLine, idx) => {
          if (idx > 0) {
            gut.appendChild(document.createElement('br'));
            code.appendChild(document.createTextNode('\\n'));
          }
          gut.appendChild(document.createTextNode(String(idx + 1)));
          buildLine(code);
        });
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
        if (!state.lastSyncAt) return;
        const secs = Math.max(0, Math.floor((Date.now() - state.lastSyncAt) / 1000));
        const age = secs === 0 ? 'just now' : secs + 's ago';
        const modeText = state.stream && state.stream.readyState === 1 ? 'live' : 'polling';
        $('lastSyncLabel').textContent = 'synced ' + age + ' · ' + modeText;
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

        const stats = snap?.stats || {};
        const queueDepth = Number(stats.queuedCount || 0);
        const activeCount = (snap?.queueJobs || []).filter((j) => j.state === 'active').length;

        $('kpiQueue').textContent = String(queueDepth);
        $('kpiQueueSub').textContent = queueDepth > 0
          ? (activeCount + ' sending · ' + Math.max(0, queueDepth - activeCount) + ' waiting')
          : ('idle · max ' + (stats.maxQueueDepth || 20));
        $('kpiSent').textContent = String(stats.sentTotal || 0);
        $('kpiFailed').textContent = String(stats.failedTotal || 0);
        $('kpiDedup').textContent = String(stats.dedupTotal || 0);

        const bookings = snap?.bookings || {};
        const rows = Array.isArray(bookings.rows) ? bookings.rows : [];
        let okCount = 0;
        let failCount = 0;
        let pendCount = 0;
        for (const r of rows) {
          const st = String(r.status || '').toUpperCase();
          if (st === 'SUCCESS') okCount += 1;
          else if (st === 'FAILED') failCount += 1;
          else if (st === 'PENDING') pendCount += 1;
        }
        $('kpiCsvOk').textContent = String(okCount);
        $('kpiCsvOkSub').textContent = rows.length + ' rows logged';
        $('kpiCsvFail').textContent = String(failCount);
        $('kpiCsvPend').textContent = String(pendCount);
        $('qrFootRight').textContent =
          'send_gap=' + (stats.minSendIntervalMs ?? 0) + 'ms · dedup_cache=' + (stats.sentDedupCount || 0) + ' · stream: SSE';

        state.lastSyncAt = Number(snap?.generatedAt || Date.now());
        updateLastSyncTicker();
      }

      function updateQrSqlEditor() {
        const lineBuilders = [
          (el) => {
            appendSqlToken(el, 'k', 'SELECT ');
            appendSqlToken(el, '', '* ');
            appendSqlToken(el, 'k', 'FROM ');
            appendSqlToken(el, 'f', 'qr_queue');
          },
        ];
        const hasStatus = state.qrFilter !== 'ALL';
        const qTrim = state.qrQuery.trim();
        if (hasStatus || qTrim) {
          lineBuilders.push((el) => {
            appendSqlToken(el, '', '  ');
            appendSqlToken(el, 'k', 'WHERE ');
            if (hasStatus) {
              if (state.qrFilter === 'INFLIGHT') {
                appendSqlToken(el, '', 'status ');
                appendSqlToken(el, 'k', 'IN ');
                appendSqlToken(el, '', '(');
                appendSqlToken(el, 's', "'queued'");
                appendSqlToken(el, '', ', ');
                appendSqlToken(el, 's', "'sending'");
                appendSqlToken(el, '', ')');
              } else {
                appendSqlToken(el, '', 'status = ');
                appendSqlToken(el, 's', "'" + state.qrFilter.toLowerCase() + "'");
              }
            }
            if (hasStatus && qTrim) {
              appendSqlToken(el, 'k', ' AND ');
            }
            if (qTrim) {
              appendSqlToken(el, '', 'customer || service || ticket_id ');
              appendSqlToken(el, 'k', 'ILIKE ');
              appendSqlToken(el, 's', "'%" + qTrim + "%'");
            }
          });
        }
        lineBuilders.push((el) => {
          appendSqlToken(el, '', '  ');
          appendSqlToken(el, 'k', 'ORDER BY ');
          appendSqlToken(el, '', 'queued_at ');
          appendSqlToken(el, 'k', 'DESC LIMIT ');
          appendSqlToken(el, 'n', '200');
          appendSqlToken(el, '', ';');
        });
        renderSqlLines('qrSqlGut', 'qrSqlCode', lineBuilders);
      }

      function updateCsvSqlEditor(dateStamp) {
        const activeDate = dateStamp || state.selectedDate || BOOT.initialDate || 'today';
        const hasStatus = state.csvFilter !== 'ALL';
        const qTrim = state.csvQuery.trim();
        const lineBuilders = [
          (el) => {
            appendSqlToken(el, 'k', 'SELECT ');
            appendSqlToken(el, '', 'recorded_at, status, service, booking_ref, ticket_id, amount ');
            appendSqlToken(el, 'k', 'FROM ');
            appendSqlToken(el, 'f', 'bookings');
            appendSqlToken(el, 'cm', ' -- ' + activeDate);
          },
        ];
        if (hasStatus || qTrim) {
          lineBuilders.push((el) => {
            appendSqlToken(el, '', '  ');
            appendSqlToken(el, 'k', 'WHERE ');
            if (hasStatus) {
              appendSqlToken(el, '', 'status = ');
              appendSqlToken(el, 's', "'" + state.csvFilter.toLowerCase() + "'");
            }
            if (hasStatus && qTrim) {
              appendSqlToken(el, 'k', ' AND ');
            }
            if (qTrim) {
              appendSqlToken(el, '', 'booking_ref || service || route ');
              appendSqlToken(el, 'k', 'ILIKE ');
              appendSqlToken(el, 's', "'%" + qTrim + "%'");
            }
          });
        }
        lineBuilders.push((el) => {
          appendSqlToken(el, '', '  ');
          appendSqlToken(el, 'k', 'ORDER BY ');
          appendSqlToken(el, '', 'recorded_at ');
          appendSqlToken(el, 'k', 'DESC');
          appendSqlToken(el, '', ';');
        });
        renderSqlLines('csvSqlGut', 'csvSqlCode', lineBuilders);
      }

      function renderQrTable(snap) {
        updateQrSqlEditor();
        const list = Array.isArray(snap?.recentQr) ? snap.recentQr : [];
        let inflightCount = 0;
        let sentCount = 0;
        let failedCount = 0;
        for (const item of list) {
          const st = String(item.status || '').toUpperCase();
          if (st === 'ACTIVE' || st === 'QUEUED') inflightCount += 1;
          else if (st === 'SENT') sentCount += 1;
          else if (st === 'FAILED') failedCount += 1;
        }
        const setQrCount = (key, val) => {
          const el = document.querySelector('[data-qr-count="' + key + '"]');
          if (el) el.textContent = String(val);
        };
        setQrCount('ALL', list.length);
        setQrCount('INFLIGHT', inflightCount);
        setQrCount('SENT', sentCount);
        setQrCount('FAILED', failedCount);

        const q = state.qrQuery.trim().toLowerCase();
        const filtered = list.filter((item) => {
          const st = String(item.status || '').toUpperCase();
          if (state.qrFilter === 'INFLIGHT' && st !== 'ACTIVE' && st !== 'QUEUED') return false;
          if (state.qrFilter === 'SENT' && st !== 'SENT') return false;
          if (state.qrFilter === 'FAILED' && st !== 'FAILED') return false;
          if (!q) return true;
          const hay = [
            item.recipientLabel,
            item.serviceLabel,
            item.ticketId,
            item.dateLabel,
            item.slotLabel,
            item.messageId,
            item.error,
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });

        $('qrCountLabel').textContent = filtered.length === list.length
          ? (list.length + (list.length === 1 ? ' entry' : ' entries'))
          : (filtered.length + ' / ' + list.length + ' entries');
        $('qrFootLeft').textContent =
          '(' + filtered.length + ' row' + (filtered.length === 1 ? '' : 's') + ') · ' + state.lastFetchMs + 'ms';

        const body = $('qrTableBody');
        body.textContent = '';

        if (filtered.length === 0) {
          const tr = document.createElement('tr');
          const emptyTd = document.createElement('td');
          emptyTd.className = 'empty';
          emptyTd.colSpan = 8;
          emptyTd.textContent = list.length === 0
            ? '0 rows — no QR sends yet in this session'
            : '0 rows — no QR sends match this query';
          tr.appendChild(emptyTd);
          body.appendChild(tr);
          return;
        }

        for (const item of filtered) {
          const tr = document.createElement('tr');
          const st = String(item.status || '').toUpperCase();
          const prevSt = state.seenQrStates.get(item.seq);
          if (state.hasRenderedOnce && prevSt !== st) {
            tr.classList.add('is-flash');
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

          const when = item.settledAt
            ? new Date(item.settledAt).toLocaleTimeString()
            : (item.enqueuedAt ? new Date(item.enqueuedAt).toLocaleTimeString() : '');
          const detailParts = [];
          if (when) detailParts.push(when);
          if (Number.isFinite(item.durationMs) && item.durationMs >= 0) detailParts.push(String(item.durationMs));
          if (item.error) detailParts.push(item.error);
          else if (item.messageId) detailParts.push('msg ' + item.messageId.slice(-8));

          tr.appendChild(td(posLabel, 'mu'));
          tr.appendChild(statusCell(statusLabel, cls, st === 'ACTIVE'));
          tr.appendChild(td(item.recipientLabel, 'wrap-cell'));
          tr.appendChild(td(item.serviceLabel, 'wrap-cell'));
          tr.appendChild(td([item.dateLabel, item.slotLabel].filter(Boolean).join(' · ')));
          tr.appendChild(td(item.ticketId ? '#' + item.ticketId : ''));
          tr.appendChild(td(item.amountText, 'r'));
          tr.appendChild(td(detailParts.join(' · '), st === 'FAILED' ? 'r bad wrap-cell' : 'r mu wrap-cell'));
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
      }

      function renderCsvTable(snap) {
        const bookings = snap?.bookings || {};
        renderDateSelect(bookings);
        const dateStamp = bookings.dateStamp || state.selectedDate || BOOT.initialDate || 'today';
        updateCsvSqlEditor(dateStamp);
        $('csvFileTitle').textContent = bookings.fileName || ('bookings-' + dateStamp + '.csv');

        const rows = Array.isArray(bookings.rows) ? bookings.rows : [];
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

        const q = state.csvQuery.trim().toLowerCase();
        const filtered = rows.filter((r) => {
          const st = String(r.status || '').toUpperCase();
          if (state.csvFilter !== 'ALL' && st !== state.csvFilter) return false;
          if (!q) return true;
          const hay = [r.recordedAt, r.status, r.service, r.bookingRefNo, r.ticketId, r.amountText, r.slotDate, r.routePath].join(' ').toLowerCase();
          return hay.includes(q);
        });

        $('csvCountLabel').textContent = filtered.length === rows.length
          ? (rows.length + (rows.length === 1 ? ' row' : ' rows'))
          : (filtered.length + ' / ' + rows.length + ' rows');
        $('csvFootLeft').textContent =
          '(' + filtered.length + ' row' + (filtered.length === 1 ? '' : 's') + ') · ' + state.lastFetchMs + 'ms · zero names or phone numbers stored';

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

        for (const r of filtered) {
          const tr = document.createElement('tr');
          const rowKey = [r.recordedAt, r.status, r.bookingRefNo, r.ticketId].join('|');
          if (state.hasRenderedOnce && !state.seenCsvKeys.has(rowKey)) {
            tr.classList.add('is-flash');
          }
          state.seenCsvKeys.add(rowKey);

          const st = String(r.status || '').toUpperCase();
          const cls = st === 'SUCCESS' ? 'ok' : st === 'FAILED' ? 'bad' : 'wait';
          const label = st === 'SUCCESS' ? 'success' : st === 'FAILED' ? 'failed' : 'pending';

          tr.appendChild(td(r.recordedAt));
          tr.appendChild(statusCell(label, cls));
          tr.appendChild(td(r.service, 'wrap-cell'));
          tr.appendChild(td(r.bookingRefNo));
          tr.appendChild(td(r.ticketId));
          tr.appendChild(td(r.amountText, 'r'));
          tr.appendChild(td(r.txnDateTime));
          tr.appendChild(td(r.slotDate));
          tr.appendChild(td(r.slotTime));
          tr.appendChild(td(r.routePath, 'mu wrap-cell'));
          body.appendChild(tr);
        }
      }

      function applySnapshot(snap) {
        if (!snap || typeof snap !== 'object') return;
        state.snapshot = snap;
        renderTopStatus(snap);
        renderQrTable(snap);
        renderCsvTable(snap);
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
          else updateQrSqlEditor();
        });
      });

      document.querySelectorAll('[data-csv-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-csv-filter]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
          btn.setAttribute('aria-pressed', 'true');
          state.csvFilter = btn.getAttribute('data-csv-filter') || 'ALL';
          if (state.snapshot) renderCsvTable(state.snapshot);
          else updateCsvSqlEditor();
        });
      });

      $('qrSearchInput').addEventListener('input', (e) => {
        state.qrQuery = e.target.value || '';
        if (state.snapshot) renderQrTable(state.snapshot);
        else updateQrSqlEditor();
      });
      $('csvSearchInput').addEventListener('input', (e) => {
        state.csvQuery = e.target.value || '';
        if (state.snapshot) renderCsvTable(state.snapshot);
        else updateCsvSqlEditor();
      });
      $('dateSelect').addEventListener('change', () => {
        state.selectedDate = $('dateSelect').value || '';
        state.seenCsvKeys.clear();
        fetchSnapshot().catch(() => {});
        connectStream();
      });
      $('downloadCsvBtn').addEventListener('click', () => {
        const params = new URLSearchParams();
        if (state.selectedDate) params.set('date', state.selectedDate);
        if (BOOT.token) params.set('dashToken', BOOT.token);
        window.location.href = '/dashboard/csv?' + params.toString();
      });

      initTheme();
      updateQrSqlEditor();
      updateCsvSqlEditor();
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
