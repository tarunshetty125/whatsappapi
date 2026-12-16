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
    .hd { display:flex;flex-direction:column;gap:14px;padding:16px 20px; }
    .hd-top { display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;width:100%; }
    .hd-top-right { display:flex;align-items:flex-start;justify-content:flex-end;gap:8px;flex:1 1 380px;min-width:0; }
    .hd-telemetry { display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:flex-end;min-width:0; }
    .hd-bar { display:flex;justify-content:space-between;align-items:center;gap:10px 14px;flex-wrap:wrap;width:100%;padding-top:12px;border-top:1px dashed var(--line2); }
    .hd-group { display:flex;gap:8px;flex-wrap:wrap;align-items:center; }
    .hd-sep { width:1px;height:18px;border-left:1px dashed var(--line);margin:0 2px; }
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
    .btn.theme-btn { gap:7px;flex-shrink:0; }
    .theme-swatch { width:9px;height:9px;border-radius:2px;flex-shrink:0;border:1.5px solid var(--acc);background:var(--bg);transition:background-color .15s,border-color .15s; }
    html[data-theme="console"] .theme-swatch { background:#07090C;border-color:#5EEAD4; }
    html[data-theme="dark"] .theme-swatch { background:#060608;border-color:#A1A1AA; }
    html[data-theme="white"] .theme-swatch { background:#F4F6F9;border-color:#0F766E; }
    :focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .kpis { display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-top:22px; }
    .kpi { padding:14px 16px 12px; }
    .kpi.is-wa { border-top:2px solid rgba(94,234,212,.45); }
    .kpi.is-ttd { border-top:2px solid rgba(74,222,128,.45); }
    html[data-theme="white"] .kpi.is-wa { border-top-color:rgba(15,118,110,.45); }
    html[data-theme="white"] .kpi.is-ttd { border-top-color:rgba(21,128,61,.45); }
    .kl { font:500 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);display:flex;justify-content:space-between;gap:8px; }
    .kl span:last-child { color:var(--tick); }
    .kv { font:500 38px/1.15 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:-.04em;margin:8px 0 4px;font-variant-numeric:tabular-nums; }
    .kc { font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .kc::before { content:"-- ";opacity:.7; }
    .panel { margin-top:24px; }
    .ph { display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px dashed var(--line); }
    .ph h2 { margin:0;font:600 15px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;display:flex;align-items:center;gap:10px;flex-wrap:wrap; }
    .tag { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border:1px dashed var(--line);border-radius:3px;padding:1px 7px; }
    .tools { display:flex;gap:6px;flex-wrap:wrap;align-items:center;max-width:100%; }
    .seg { display:inline-flex;border:1px dashed var(--line);border-radius:4px;overflow-x:auto;max-width:100%;scrollbar-width:none; }
    .seg::-webkit-scrollbar { display:none; }
    .seg button { all:unset;box-sizing:border-box;cursor:pointer;height:28px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border-right:1px dashed var(--line);white-space:nowrap;flex-shrink:0; }
    .seg button:last-child { border-right:0; }
    .seg button:hover { color:var(--tx); }
    .seg button:focus-visible { outline:2px solid var(--acc);outline-offset:-2px; }
    .seg button[aria-pressed="true"] { background:var(--ed);color:var(--acc);box-shadow:inset 0 -2px 0 var(--acc); }
    .seg i { font-style:normal;color:var(--tick); }
    .seg.is-sm button { height:24px;padding:0 8px;font-size:11px; }
    .fbar { display:flex;flex-wrap:wrap;align-items:center;gap:7px 14px;padding:7px 18px;border-bottom:1px dashed var(--line);background:var(--panel); }
    .fbar-group { display:inline-flex;flex-wrap:nowrap;align-items:center;gap:6px;flex:0 1 auto;min-width:0;max-width:100%; }
    .fbar-lbl { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap;flex-shrink:0; }
    input.in, select.in { height:28px;border:1px dashed var(--line);border-radius:4px;background:var(--ed);color:var(--tx);padding:0 9px;font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    input.in { min-width:160px;width:185px; }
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
    .mini-btn { all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border:1px solid var(--acc);border-radius:999px;background:rgba(94,234,212,.11);color:var(--acc);font:500 10.5px/1.35 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;white-space:nowrap;transition:filter .15s,background .15s; }
    .mini-btn:hover:not(:disabled) { filter:brightness(1.14);background:rgba(94,234,212,.20); }
    .mini-btn:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .mini-btn:disabled { opacity:.55;cursor:wait; }
    .mini-btn.is-retry { border-color:var(--wait);color:var(--wait);background:rgba(251,191,36,.12); }
    html[data-theme="white"] .mini-btn { background:rgba(15,118,110,.08); }
    html[data-theme="white"] .mini-btn.is-retry { background:rgba(217,119,6,.10); }
    .mini-tag + .cell-btn, .mini-tag + .mini-btn, .mini-btn + .mini-tag { margin-left:6px; }
    .tr-stack { display:flex;flex-direction:column;align-items:flex-end;gap:4px; }
    .tr-meta, .tr-outcome { display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px; }
    .tr-meta:empty, .tr-outcome:empty { display:none; }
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
    .wa-tags { display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px; }
    .wa-chip { display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border:1px solid var(--line);border-radius:999px;font:500 10.5px/1.35 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:.01em;white-space:nowrap; }
    button.wa-chip { cursor:pointer; }
    button.wa-chip:hover { filter:brightness(1.15);transform:translateY(-0.5px); }
    button.wa-chip:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .wa-chip.is-active { box-shadow:0 0 0 2px var(--bg),0 0 0 3px var(--acc) !important;font-weight:600; }
    .wa-chip.is-read { color:var(--acc);border-color:rgba(94,234,212,.75);background:rgba(94,234,212,.14);box-shadow:0 0 11px rgba(94,234,212,.34),inset 0 0 6px rgba(94,234,212,.14); }
    .wa-chip.is-delivered { color:var(--run);border-color:rgba(96,165,250,.75);background:rgba(96,165,250,.14);box-shadow:0 0 10px rgba(96,165,250,.32),inset 0 0 6px rgba(96,165,250,.12); }
    .wa-chip.is-server { color:var(--wait);border-color:rgba(251,191,36,.72);background:rgba(251,191,36,.12);box-shadow:0 0 9px rgba(251,191,36,.28),inset 0 0 5px rgba(251,191,36,.10); }
    .wa-chip.is-replied { color:var(--ok);border-color:rgba(74,222,128,.85);background:rgba(74,222,128,.16);box-shadow:0 0 12px rgba(74,222,128,.40),inset 0 0 7px rgba(74,222,128,.16);animation:waChipGlow 2.4s ease-in-out infinite; }
    .wa-chip.is-failed { color:var(--bad);border-color:rgba(248,113,113,.78);background:rgba(248,113,113,.13);box-shadow:0 0 10px rgba(248,113,113,.32),inset 0 0 6px rgba(248,113,113,.12); }
    .wa-chip.is-pending { color:var(--k);border-color:rgba(196,167,255,.65);background:rgba(196,167,255,.11);box-shadow:0 0 8px rgba(196,167,255,.22); }
    .wa-chip.is-awaiting { color:var(--mut);border-style:dashed;border-color:var(--line);background:var(--ed); }
    html[data-theme="white"] .wa-chip.is-read { border-color:rgba(15,118,110,.55);background:rgba(15,118,110,.10);box-shadow:0 0 8px rgba(15,118,110,.22); }
    html[data-theme="white"] .wa-chip.is-delivered { border-color:rgba(29,78,216,.52);background:rgba(29,78,216,.09);box-shadow:0 0 8px rgba(29,78,216,.20); }
    html[data-theme="white"] .wa-chip.is-server { border-color:rgba(146,64,14,.50);background:rgba(217,119,6,.11);box-shadow:0 0 8px rgba(217,119,6,.20); }
    html[data-theme="white"] .wa-chip.is-replied { border-color:rgba(21,128,61,.62);background:rgba(21,128,61,.11);box-shadow:0 0 10px rgba(21,128,61,.26); }
    html[data-theme="white"] .wa-chip.is-failed { border-color:rgba(185,28,28,.55);background:rgba(185,28,28,.09);box-shadow:0 0 8px rgba(185,28,28,.20); }
    html[data-theme="white"] .wa-chip.is-pending { border-color:rgba(109,40,217,.45);background:rgba(109,40,217,.08);box-shadow:0 0 7px rgba(109,40,217,.16); }
    @keyframes waChipGlow { 0%, 100% { filter:brightness(1); } 50% { filter:brightness(1.18); } }
    .btn.is-warn { border-style:solid;border-color:var(--wait);color:var(--wait);background:rgba(251,191,36,.10); }
    html[data-theme="white"] .btn.is-warn { background:rgba(217,119,6,.10); }
    #telemetryChip { font-size:11px;letter-spacing:.01em; }
    .seq-btn { background:none;border:1px solid transparent;border-radius:4px;color:inherit;font:inherit;padding:1px 4px;cursor:pointer;display:inline-flex;align-items:center;gap:4px; }
    .seq-btn:hover, .seq-btn.is-open { border-color:var(--acc);color:var(--acc);background:rgba(94,234,212,.08); }
    .seq-btn:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    html[data-theme="white"] .seq-btn:hover, html[data-theme="white"] .seq-btn.is-open { background:rgba(15,118,110,.08); }
    tr.timeline-row td { padding:10px 16px;background:var(--ed);border-bottom:1px solid var(--line); }
    .tl-wrap { display:flex;flex-direction:column;gap:8px; }
    .tl-meta { display:flex;flex-wrap:wrap;gap:10px;align-items:center;font:400 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .tl-steps { display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:6px; }
    .tl-step { padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);font:400 11px/1.3 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    .tl-step.is-done { border-color:rgba(74,222,128,.45); }
    .tl-step.is-bad { border-color:rgba(248,113,113,.55); }
    .tl-step.is-wait { border-color:rgba(251,191,36,.45); }
    .tl-k { font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut);margin-bottom:2px; }
    .tl-v { font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .chart-box { padding:12px 18px 8px;border-bottom:1px solid var(--line);background:var(--ed); }
    .chart-head { display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;font:500 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .chart-legend { display:inline-flex;flex-wrap:wrap;gap:10px;align-items:center; }
    .legend-dot { display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px;vertical-align:middle; }
    .chart-svg { width:100%;height:175px;display:block;overflow:visible; }
    .chart-bar-hit { cursor:pointer; }
    .chart-bar-hit:hover rect { opacity:.84; }
    .funnel-box { padding:12px 18px;border-bottom:1px solid var(--line);background:var(--ed); }
    .funnel-head { display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;font:500 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .funnel-grid { display:grid;grid-template-columns:repeat(5,minmax(120px,1fr));gap:8px; }
    .funnel-step { padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--bg);font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    .funnel-lbl { font-size:10.5px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em; }
    .funnel-num { font-size:18px;font-weight:700;margin-top:2px; }
    .funnel-sub { font-size:10.5px;color:var(--mut);margin-top:2px; }
    .funnel-bar { height:4px;border-radius:2px;background:var(--line);margin-top:6px;overflow:hidden; }
    .funnel-bar > i { display:block;height:100%;background:var(--acc);border-radius:2px; }
    .rev-track { display:inline-block;width:72px;height:6px;border-radius:3px;background:var(--line);vertical-align:middle;margin-right:8px;overflow:hidden; }
    .rev-track > i { display:block;height:100%;background:var(--ok);border-radius:3px; }
    .search-split { display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px 18px; }
    .search-col { min-width:0; }
    .search-col h3 { margin:0 0 8px;font:600 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);text-transform:uppercase;letter-spacing:.05em; }
    .search-list { display:flex;flex-direction:column;gap:6px;max-height:320px;overflow:auto; }
    .search-hit { width:100%;text-align:left;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--ed);color:inherit;font:400 11.5px/1.4 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;cursor:pointer;display:flex;flex-direction:column;gap:3px; }
    .search-hit:hover { border-color:var(--acc); }
    .search-hit-top { display:flex;justify-content:space-between;gap:8px;font-weight:600; }
    .search-hit-sub { color:var(--mut);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    html[data-density="compact"] .wrap { padding:12px 14px 24px;gap:10px; }
    html[data-density="compact"] .hd { padding:10px 14px;gap:10px; }
    html[data-density="compact"] .hd-bar { padding-top:8px; }
    html[data-density="compact"] .kpi { padding:10px 12px; }
    html[data-density="compact"] .kv { font-size:26px; }
    html[data-density="compact"] .ph { padding:9px 14px; }
    html[data-density="compact"] .fbar, html[data-density="compact"] .ed { padding:6px 14px; }
    html[data-density="compact"] th { padding:6px 7px;font-size:10px; }
    html[data-density="compact"] td { padding:5px 7px;font-size:11.5px; }
    html[data-density="compact"] .pf { padding:8px 14px;font-size:11px; }
    tr.is-jump { cursor:pointer; }
    .ok { color:var(--ok); } .bad { color:var(--bad); } .wait { color:var(--wait); } .runc { color:var(--run); }
    .empty { text-align:center;color:var(--mut);height:88px; }
    .pf { display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:11px 18px;border-top:1px dashed var(--line);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    @media (prefers-reduced-motion:reduce) { .dot, .pill.is-live::before, .wa-chip.is-replied { animation:none; } }
    @media (max-width:1100px) {
      .wrap { padding:14px 12px 28px; }
      .hd { padding:14px 16px; }
      .hd-top-right { flex:1 1 100%;justify-content:space-between; }
      .hd-telemetry { justify-content:flex-start;flex:1 1 auto; }
      .hd-sep { display:none; }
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
      .funnel-grid { grid-template-columns:repeat(2,minmax(120px,1fr)); }
      .search-split { grid-template-columns:1fr; }
      .chart-box, .funnel-box, .search-split { padding:10px 12px; }
      .pf { padding:10px 14px;font-size:11px; }
    }
    @media (max-width:640px) { .wrap { padding:12px 10px 28px; } input.in { min-width:0;width:100%; } .kv { font-size:32px; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="box hd">
      <div class="hd-top">
        <div>
          <div class="prompt"><b>ttd@bridge</b>:~$ monitor --port ${safePort}</div>
          <h1>TTD WhatsApp &amp; Booking Monitor</h1>
          <div class="sub">Standalone local dashboard · auto-authenticated · never touches Chrome booking tabs</div>
        </div>
        <div class="hd-top-right">
          <div class="hd-telemetry">
            <span class="chip">${safeHost}:${safePort}</span>
            <span class="chip" id="waConnChip"><span id="waDot" class="dot warn"></span><span id="waConnText">whatsapp: checking...</span></span>
            <span class="chip"><span id="streamDot" class="dot info"></span><span id="streamText">auto-sync: connecting</span></span>
            <span class="chip" id="telemetryChip" title="Bridge uptime, media connection warmth, reconnects &amp; dispatch jitter">up 0m · media:cold · recon:0</span>
          </div>
          <button class="btn theme-btn" id="themeToggleBtn" type="button" data-theme-current="console" aria-label="Switch dashboard theme (current: console, next: dark)" title="Theme: console — click for dark (console · dark · white, shortcut: T)"><span class="theme-swatch" aria-hidden="true"></span><span id="themeToggleLabel">theme: console</span></button>
        </div>
      </div>
      <div class="hd-bar">
        <div class="hd-group">
          <div class="seg" id="logDateSeg" role="group" aria-label="Switch log date"></div>
          <span class="hd-sep" aria-hidden="true"></span>
          <button class="btn" id="searchToggleBtn" type="button" aria-pressed="false" title="Search across all saved days (Cmd/Ctrl+K)">search</button>
          <button class="btn" id="rollupToggleBtn" type="button" aria-pressed="false">summary: multi-day</button>
          <button class="btn" id="sevaToggleBtn" type="button" aria-pressed="false">seva breakdown</button>
          <button class="btn" id="copyEodBtn" type="button" title="Copy daily EOD WhatsApp-safe summary">copy EOD</button>
        </div>
        <div class="hd-group">
          <button class="btn" id="statusAutoBtn" type="button" aria-pressed="false" title="Automatically send settled booking outcomes over WhatsApp">status auto: off</button>
          <button class="btn" id="alertsToggleBtn" type="button" aria-pressed="false" title="Silent desktop alerts when dashboard tab is in background">alerts: off</button>
          <button class="btn" id="densityToggleBtn" type="button" aria-pressed="false" title="Toggle compact row spacing (shortcut: D)">compact</button>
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
          <span class="ed-key" id="urgentHintLabel">expiring &lt;02:00 · unread &lt;02:00 · unconfirmed · failed sends</span>
          <button class="btn" id="urgentFilterFailedBtn" type="button" hidden>show failed</button>
        </div>
      </div>
      <div class="urgent-list" id="urgentList"></div>
    </section>

    <section class="box panel" id="searchPanel" hidden aria-labelledby="gsh">
      <div class="ph">
        <h2 id="gsh">Cross-day global search <span class="tag" id="searchDaysTag">0 days</span></h2>
        <div class="tools">
          <input class="in" id="globalSearchInput" type="search" placeholder="search ticket #, booking ref, phone, seva, msg id (min 2 chars)" aria-label="Global cross-day search" />
          <button class="btn pri" id="globalSearchBtn" type="button">find</button>
          <button class="btn" id="searchCloseBtn" type="button">close</button>
        </div>
      </div>
      <div class="search-split">
        <div class="search-col">
          <h3>QR dispatches <span class="tag" id="searchQrCount">0</span></h3>
          <div class="search-list" id="searchQrList"></div>
        </div>
        <div class="search-col">
          <h3>Booking CSV results <span class="tag" id="searchBookingCount">0</span></h3>
          <div class="search-list" id="searchBookingList"></div>
        </div>
      </div>
      <div class="pf">
        <span id="searchFootLeft">Type at least 2 characters to scan across all saved history</span>
        <span id="searchFootRight">Click any match to switch to that date and pin the row</span>
      </div>
    </section>

    <section class="kpis" id="kpis" aria-label="Summary metrics">
      <div class="box kpi is-wa">
        <div class="kl"><span>active_queue</span><span>QR · 01</span></div>
        <div id="kpiQueue" class="kv">0</div>
        <div id="kpiQueueSub" class="kc">idle · max 20</div>
      </div>
      <div class="box kpi is-wa">
        <div class="kl"><span>qr_sent</span><span>QR · 02</span></div>
        <div id="kpiSent" class="kv ok">0</div>
        <div id="kpiSentSub" class="kc">delivered today</div>
      </div>
      <div class="box kpi is-wa">
        <div class="kl"><span>failed_sends</span><span>QR · 03</span></div>
        <div id="kpiFailed" class="kv bad">0</div>
        <div id="kpiFailedSub" class="kc">needs attention</div>
      </div>
      <div class="box kpi is-wa">
        <div class="kl"><span>duplicates_blocked</span><span>QR · 04</span></div>
        <div id="kpiDedup" class="kv runc">0</div>
        <div id="kpiDedupSub" class="kc">repeat sends prevented</div>
      </div>
      <div class="box kpi is-ttd">
        <div class="kl"><span>bookings_confirmed</span><span>TTD · 05</span></div>
        <div id="kpiCsvOk" class="kv">0</div>
        <div id="kpiCsvOkSub" class="kc">0 rows logged</div>
      </div>
      <div class="box kpi is-ttd">
        <div class="kl"><span>csv_failed / pending</span><span>TTD · 06</span></div>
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
      <div class="chart-box" id="rollupChartBox" hidden>
        <div class="chart-head">
          <span>14-day outcomes &amp; revenue trend (click any bar to load that day)</span>
          <span class="chart-legend">
            <span><i class="legend-dot" style="background:var(--ok)"></i>confirmed</span>
            <span><i class="legend-dot" style="background:var(--bad)"></i>failed</span>
            <span><i class="legend-dot" style="background:var(--wait)"></i>pending</span>
            <span><i class="legend-dot" style="background:var(--acc)"></i>INR curve</span>
          </span>
        </div>
        <div id="rollupChartHost"></div>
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
      <div class="funnel-box" id="sevaFunnelBox">
        <div class="funnel-head">
          <span>Dispatch -&gt; WhatsApp -&gt; TTD Booking Conversion Funnel</span>
          <span class="tag" id="funnelSummaryTag">0 QRs tracked</span>
        </div>
        <div class="funnel-grid" id="funnelStagesHost"></div>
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
          <button class="btn" id="queuePauseBtn" type="button" aria-pressed="false" title="Pause/resume 1-by-1 QR sending while keeping new QRs queued">pause queue</button>
        </div>
      </div>
      <div class="fbar">
        <div class="fbar-group">
          <span class="fbar-lbl">seva:</span>
          <div class="seg is-sm" id="qrServiceSeg" role="group" aria-label="Filter queue by service or seva"></div>
        </div>
        <div class="fbar-group">
          <span class="fbar-lbl">wa:</span>
          <div class="seg is-sm" role="group" aria-label="Filter queue by WhatsApp receipt status">
            <button type="button" data-wa-filter="ALL" aria-pressed="true">all <i data-wa-count="ALL">0</i></button>
            <button type="button" data-wa-filter="REPLIED" aria-pressed="false">replied <i data-wa-count="REPLIED">0</i></button>
            <button type="button" data-wa-filter="UNREAD" aria-pressed="false" title="Sent QRs not yet read by recipient">unread <i data-wa-count="UNREAD">0</i></button>
            <button type="button" data-wa-filter="READ" aria-pressed="false">read <i data-wa-count="READ">0</i></button>
            <button type="button" data-wa-filter="DELIVERED" aria-pressed="false" title="Delivered to recipient device">dlvd <i data-wa-count="DELIVERED">0</i></button>
            <button type="button" data-wa-filter="SERVER" aria-pressed="false" title="Accepted by WhatsApp server">srv <i data-wa-count="SERVER">0</i></button>
          </div>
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
              <th>service<small>text</small></th>
              <th>ticket_id<small>varchar</small></th>
              <th>customer_recipient<small>text</small></th>
              <th>status<small>enum</small></th>
              <th>whatsapp_status<small>receipt</small></th>
              <th>date_slot<small>datetime</small></th>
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
        <h2 id="bh">Daily bookings CSV <span class="tag" id="csvFileTitle">bookings-${safeInitialDate}.csv</span> <span class="tag" id="csvCountLabel">0 rows</span> <span class="tag" id="csvAutoModeTag" title="Whether new settled CSV rows auto-send WhatsApp status notifications">notify: manual</span></h2>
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
          <button class="btn" id="exportReconciledBtn" type="button" title="Export joined QR + WhatsApp status + TTD CSV outcome report">↓ Reconciled CSV</button>
          <button class="btn pri" id="downloadCsvBtn" type="button">↓ Export CSV</button>
        </div>
      </div>
      <div class="fbar">
        <div class="fbar-group">
          <span class="fbar-lbl">seva:</span>
          <div class="seg is-sm" id="csvServiceSeg" role="group" aria-label="Filter bookings by service or seva"></div>
        </div>
        <div class="fbar-group">
          <span class="fbar-lbl">notify:</span>
          <div class="seg is-sm" role="group" aria-label="Filter bookings by WhatsApp notification state">
            <button type="button" data-csv-notify="ALL" aria-pressed="true">all <i data-csv-notify-count="ALL">0</i></button>
            <button type="button" data-csv-notify="ACTION" aria-pressed="false" title="Settled QR-backed rows waiting for send or retry">action <i data-csv-notify-count="ACTION">0</i></button>
            <button type="button" data-csv-notify="SENT" aria-pressed="false">sent <i data-csv-notify-count="SENT">0</i></button>
            <button type="button" data-csv-notify="SKIP" aria-pressed="false">skip <i data-csv-notify-count="SKIP">0</i></button>
          </div>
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
              <th>service<small>text</small></th>
              <th>booking_ref<small>varchar</small></th>
              <th>ticket_id<small>varchar</small></th>
              <th>payment_status<small>enum</small></th>
              <th class="r">amount<small>inr</small></th>
              <th>txn_time<small>time</small></th>
              <th>darshan_date<small>date</small></th>
              <th>slot<small>time</small></th>
              <th>route<small>text</small></th>
              <th>wa_notify<small>status</small></th>
            </tr>
          </thead>
          <tbody id="csvTableBody">
            <tr><td class="empty" colspan="11">No booking rows logged yet for ${safeInitialDate}</td></tr>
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
        qrWaFilter: 'ALL',
        qrServiceFilter: 'ALL',
        qrDateFilter: 'ALL',
        qrQuery: '',
        csvFilter: 'ALL',
        csvNotifyFilter: 'ALL',
        csvServiceFilter: 'ALL',
        csvDateFilter: 'ALL',
        csvQuery: '',
        statusActionFeedback: null,
        statusActionFeedbackTimer: null,
        focusTicketId: '',
        focusCustomerKey: '',
        expandedSeq: 0,
        queuePaused: false,
        filteredCsvRows: [],
        annotatedQr: [],
        urgentSignature: '',
        baseTitle: document.title || 'TTD Booking Monitor — SQL Console',
        rollupOpen: false,
        sevaOpen: false,
        searchOpen: false,
        searchQuery: '',
        searchLoading: false,
        searchRequestSeq: 0,
        searchAbortCtrl: null,
        searchData: null,
        density: 'comfortable',
        alertsEnabled: false,
        notifiedAlertKeys: new Set(),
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
        { key: 'VIRTUAL', label: 'Virtual' },
        { key: 'PLD', label: 'PLD' },
        { key: 'INFANT', label: 'Infant' },
        { key: 'HUNDI', label: 'Hundi' },
        { key: 'SSD', label: 'SSD' },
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

      const GHOST_UNCONFIRMED_GRACE_MS = 60000;

      function isGhostUnconfirmed(entry, nowMs = Date.now()) {
        const life = entry?.life || {};
        if (!life.isExpired) return false;
        const expiresAt = Number(life.expiresAt || 0);
        if (!(expiresAt > 0) || (nowMs - expiresAt) < GHOST_UNCONFIRMED_GRACE_MS) return false;
        const item = entry?.item || {};
        const ack = Math.floor(Number(item.deliveryAck) || 0);
        return ack >= 4 || Number(item.readAt || 0) > 0 || Number(item.repliedAt || 0) > 0;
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
        if (ack === 4) return { cls: 'is-read', filterKey: 'READ', text: '👁 read', csvLabel: 'read', title: 'Read on recipient WhatsApp — click to filter read', kw: 'read' };
        if (ack === 3) return { cls: 'is-delivered', filterKey: 'DELIVERED', text: '✓✓ delivered', csvLabel: 'delivered', title: 'Delivered to recipient device — click to filter delivered', kw: 'delivered unread' };
        if (ack === 2) return { cls: 'is-server', filterKey: 'SERVER', text: '✓ server', csvLabel: 'server ack', title: 'Accepted by WhatsApp server — click to filter server ack', kw: 'server unread' };
        return null;
      }

      function matchesWaFilter(entry, filterKey) {
        if (!filterKey || filterKey === 'ALL') return true;
        const item = entry?.item || {};
        const st = String(item.status || '').toUpperCase();
        const ack = Math.floor(Number(item.deliveryAck) || 0);
        if (filterKey === 'REPLIED') return st !== 'FAILED' && Number(item.repliedAt) > 0;
        if (filterKey === 'READ') return st === 'SENT' && ack >= 4;
        if (filterKey === 'DELIVERED') return st === 'SENT' && ack === 3;
        if (filterKey === 'SERVER') return st === 'SENT' && ack === 2;
        if (filterKey === 'UNREAD') return st === 'SENT' && ack < 4;
        return true;
      }

      function setQrWaFilter(nextFilter) {
        const clean = String(nextFilter || 'ALL').trim().toUpperCase() || 'ALL';
        state.qrWaFilter = clean;
        document.querySelectorAll('[data-wa-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-wa-filter') === clean ? 'true' : 'false');
        });
        if (state.snapshot) renderQrTable(state.snapshot);
        else updateQrSummaryBar(null);
      }

      function toggleQrWaFilter(filterKey) {
        const clean = String(filterKey || 'ALL').trim().toUpperCase() || 'ALL';
        setQrWaFilter(state.qrWaFilter === clean ? 'ALL' : clean);
      }

      function makeWaChipEl({ cls, text, title, filterKey = '' }) {
        if (!filterKey) {
          const el = document.createElement('span');
          el.className = 'wa-chip ' + cls;
          el.textContent = text;
          if (title) el.title = title;
          return el;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wa-chip ' + cls + (state.qrWaFilter === filterKey ? ' is-active' : '');
        btn.textContent = text;
        if (title) btn.title = title;
        btn.setAttribute('aria-pressed', state.qrWaFilter === filterKey ? 'true' : 'false');
        btn.addEventListener('click', () => toggleQrWaFilter(filterKey));
        return btn;
      }

      function buildWhatsappStatusCell(item, st) {
        const cell = document.createElement('td');
        const wrap = document.createElement('div');
        wrap.className = 'wa-tags';
        if (st === 'FAILED') {
          wrap.appendChild(makeWaChipEl({ cls: 'is-failed', text: '✕ not sent', title: 'WhatsApp send failed' }));
          cell.appendChild(wrap);
          return cell;
        }
        if (st !== 'SENT') {
          wrap.appendChild(makeWaChipEl({
            cls: 'is-pending',
            text: st === 'ACTIVE' ? '◔ sending' : '◔ queued',
            title: 'Waiting for WhatsApp dispatch to complete',
          }));
        } else {
          const ackMeta = formatDeliveryAckMeta(item.deliveryAck);
          if (ackMeta) {
            wrap.appendChild(makeWaChipEl({
              cls: ackMeta.cls,
              text: ackMeta.text,
              title: ackMeta.title,
              filterKey: ackMeta.filterKey,
            }));
          } else {
            wrap.appendChild(makeWaChipEl({
              cls: 'is-awaiting',
              text: '… awaiting ack',
              title: 'Sent — awaiting ack (click to filter unread QRs)',
              filterKey: 'UNREAD',
            }));
          }
        }
        if (Number(item.repliedAt) > 0) {
          wrap.appendChild(makeWaChipEl({
            cls: 'is-replied',
            text: '💬 replied',
            title: 'Customer replied at ' + new Date(item.repliedAt).toLocaleTimeString() + ' — click to filter replied',
            filterKey: 'REPLIED',
          }));
        }
        cell.appendChild(wrap);
        return cell;
      }

      function bookingStatusJobFor(ticketId, outcome) {
        const key = normalizeTicketId(ticketId);
        const st = String(outcome || '').toUpperCase();
        const jobs = Array.isArray(state.snapshot?.bookingStatus?.jobs) ? state.snapshot.bookingStatus.jobs : [];
        return jobs.find((job) => normalizeTicketId(job?.ticketId) === key && String(job?.outcome || '').toUpperCase() === st) || null;
      }

      function setStatusActionFeedback(text, cls = 'wait', durationMs = 4500) {
        if (state.statusActionFeedbackTimer) {
          clearTimeout(state.statusActionFeedbackTimer);
          state.statusActionFeedbackTimer = null;
        }
        const clean = String(text || '').trim().slice(0, 96);
        if (!clean) {
          state.statusActionFeedback = null;
          updateCsvSummaryBar();
          return;
        }
        state.statusActionFeedback = { text: clean, cls, expiresAt: Date.now() + durationMs };
        updateCsvSummaryBar();
        state.statusActionFeedbackTimer = setTimeout(() => {
          state.statusActionFeedbackTimer = null;
          if (state.statusActionFeedback && Date.now() >= state.statusActionFeedback.expiresAt) {
            state.statusActionFeedback = null;
            updateCsvSummaryBar();
          }
        }, durationMs + 50);
      }

      function classifyCsvNotifyBucket(ticketId, outcome, snap = state.snapshot) {
        const cleanTid = normalizeTicketId(ticketId);
        const st = String(outcome || '').toUpperCase();
        if (!['SUCCESS', 'FAILED'].includes(st)) return 'SKIP';
        const recipients = Array.isArray(snap?.bookingStatus?.recipients) ? snap.bookingStatus.recipients : [];
        if (!cleanTid || !recipients.includes(cleanTid)) return 'SKIP';
        const job = bookingStatusJobFor(cleanTid, st);
        if (job) {
          if (job.state === 'SENT' || job.state === 'QUEUED' || job.state === 'ACTIVE') return 'SENT';
          if (job.state === 'FAILED' && (job.stalled || job.dispatchStarted)) return 'SKIP';
        }
        return 'ACTION';
      }

      function sendBookingStatusRequest(ticketId, outcome, bookingRefNo, btn) {
        const body = {
          ticketId,
          status: outcome,
          ...(bookingRefNo ? { bookingRefNo } : {}),
          ...(state.snapshot?.bookings?.dateStamp || state.selectedDate
            ? { dateStamp: state.snapshot?.bookings?.dateStamp || state.selectedDate }
            : {}),
        };
        if (btn) btn.disabled = true;
        return fetch('/dashboard/send-booking-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-TTD-Dashboard-Token': BOOT.token },
          body: JSON.stringify(body),
          cache: 'no-store',
        }).then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (res.status === 401) {
            handleDashboardSessionExpired();
            return;
          }
          if (!res.ok) {
            setStatusActionFeedback(data.error || ('HTTP ' + res.status + ' — retry later'), 'bad');
          } else if (data?.skipped) {
            setStatusActionFeedback('Skipped #' + ticketId + ' (' + (data.reason || 'not ready') + ')', 'wait');
          } else if (data?.duplicate) {
            setStatusActionFeedback('Already queued/sent for #' + ticketId, 'ed-acc');
          } else {
            setStatusActionFeedback('Queued status msg for #' + ticketId, 'ok', 2800);
          }
          await fetchSnapshot().catch(() => {});
        }).catch(() => {
          setStatusActionFeedback('Network error sending status for #' + ticketId, 'bad');
        }).finally(() => {
          if (btn) btn.disabled = false;
        });
      }

      function buildBookingStatusChip(entry, outcome) {
        const st = String(outcome || '').toUpperCase();
        const ticketId = entry.cleanTid || normalizeTicketId(entry.r?.ticketId);
        const bookingRefNo = entry.outcome?.bookingRefNo || entry.r?.bookingRefNo || '';
        const chip = document.createElement('span');
        chip.className = 'mini-tag mu';
        if (!['SUCCESS', 'FAILED'].includes(st)) {
          chip.textContent = 'skip';
          return chip;
        }
        const eligible = ticketId && (state.snapshot?.bookingStatus?.recipients || []).includes(ticketId);
        if (!eligible) {
          chip.textContent = 'no QR';
          return chip;
        }
        const job = bookingStatusJobFor(ticketId, st);
        if (job) {
          if (job.state === 'SENT') {
            const ackMeta = formatDeliveryAckMeta(job.deliveryAck);
            chip.className = 'mini-tag ' + (ackMeta ? ackMeta.cls : 'ok');
            chip.textContent = ackMeta ? ackMeta.text : 'status sent';
            chip.title = 'Booking status notification sent';
            return chip;
          }
          if (job.state === 'ACTIVE') {
            chip.className = 'mini-tag runc';
            chip.textContent = 'sending';
            return chip;
          }
          if (job.state === 'QUEUED') {
            chip.textContent = state.queuePaused ? 'queued (paused)' : 'queued';
            return chip;
          }
          if (job.state === 'FAILED' && (job.stalled || job.dispatchStarted)) {
            chip.className = 'mini-tag bad';
            chip.textContent = 'stalled — check WhatsApp';
            chip.title = 'Dispatch already started; manual retry is blocked to prevent duplicates';
            return chip;
          }
        }
        if (!state.snapshot?.socket?.connected && !job) {
          chip.textContent = 'offline';
          return chip;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-btn' + (job?.retryable ? ' is-retry' : '');
        btn.textContent = job?.retryable ? 'retry status' : 'send status';
        btn.title = state.queuePaused ? 'Queue is paused; the status notification will wait in FIFO order' : 'Send booking status notification';
        btn.addEventListener('click', () => {
          void sendBookingStatusRequest(ticketId, st, bookingRefNo, btn);
        });
        return btn;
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
        const unconfirmed = [];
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
          } else if (isGhostUnconfirmed(entry, nowMs)) {
            unconfirmed.push({
              kind: 'UNCONFIRMED',
              entry,
              remMs: 0,
              unread: false,
            });
          } else if (life.isFailed) {
            failed.push({ kind: 'FAILED', entry, remMs: 0, unread: false });
          }
        }
        expiring.sort((a, b) => a.remMs - b.remMs);
        unconfirmed.sort((a, b) => Number(b.entry.item?.seq || 0) - Number(a.entry.item?.seq || 0));
        failed.sort((a, b) => Number(b.entry.item?.seq || 0) - Number(a.entry.item?.seq || 0));
        return [...expiring, ...unconfirmed, ...failed];
      }

      function jumpToUrgentEntry(uItem) {
        const entry = uItem?.entry;
        if (!entry) return;
        const targetFilter =
          uItem.kind === 'FAILED' ? 'FAILED' :
          uItem.kind === 'UNCONFIRMED' ? 'EXPIRED' : 'ALL';
        const needsFilterSwitch =
          uItem.kind === 'FAILED' ||
          (uItem.kind === 'UNCONFIRMED' && state.qrFilter !== 'ALL' && state.qrFilter !== 'SENT' && state.qrFilter !== 'EXPIRED') ||
          (uItem.kind === 'EXPIRING' && state.qrFilter !== 'ALL' && state.qrFilter !== 'SENT' && state.qrFilter !== 'AWAITING');
        if (needsFilterSwitch) {
          state.qrFilter = targetFilter;
          document.querySelectorAll('[data-qr-filter]').forEach((b) => {
            b.setAttribute('aria-pressed', b.getAttribute('data-qr-filter') === targetFilter ? 'true' : 'false');
          });
        }
        state.qrServiceFilter = 'ALL';
        state.qrWaFilter = 'ALL';
        state.qrDateFilter = 'ALL';
        document.querySelectorAll('[data-wa-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-wa-filter') === 'ALL' ? 'true' : 'false');
        });
        state.qrQuery = '';
        const qrSearch = $('qrSearchInput');
        if (qrSearch) qrSearch.value = '';
        if (entry.cleanTid) {
          state.focusTicketId = entry.cleanTid;
          state.focusCustomerKey = '';
        } else if (entry.customerKey) {
          state.focusCustomerKey = entry.customerKey;
        }
        if (entry.item?.seq) {
          state.expandedSeq = Number(entry.item.seq);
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
        const unconfCount = urgentAll.filter((u) => u.kind === 'UNCONFIRMED').length;
        const expCount = urgentAll.length - failedCount - unconfCount;
        const tagParts = [];
        if (expCount > 0) tagParts.push(expCount + ' expiring');
        if (unconfCount > 0) tagParts.push(unconfCount + ' unconfirmed');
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
            btn.className = 'urgent-item' + (u.kind === 'FAILED' || (u.kind === 'EXPIRING' && u.remMs <= 45000) ? ' is-bad' : '');
            btn.title = 'Click to focus row and open timeline';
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
            } else if (u.kind === 'UNCONFIRMED') {
              stateTag.className = 'mini-tag wait';
              stateTag.textContent = '? unconfirmed';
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
        return String(raw || '').trim().replace(/^#+/, '').toUpperCase();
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

      function formatCompactFilterDateLabel(dateStr) {
        return String(dateStr || '').trim().replace(/\\s+20\\d{2}$/, '');
      }

      function renderServiceAndDateBars({ rows, serviceSegId, dateSegId, activeService, activeDate, onServiceChange, onDateChange }) {
        const infos = rows.map((r) => ({
          family: r.family,
          slotDate: r.slotDate,
        }));

        const familyCounts = Object.create(null);
        const dateCounts = new Map();
        for (const info of infos) {
          if (info.family) {
            familyCounts[info.family] = (familyCounts[info.family] || 0) + 1;
          }
          if (info.slotDate) {
            dateCounts.set(info.slotDate, (dateCounts.get(info.slotDate) || 0) + 1);
          }
        }

        const serviceButtons = [{ key: 'ALL', label: 'all', count: infos.length }];
        for (const core of CORE_SERVICES) {
          const cnt = familyCounts[core.key] || 0;
          if (cnt > 0 || activeService === core.key) {
            serviceButtons.push({ key: core.key, label: core.label, count: cnt });
          }
        }
        if ((familyCounts.OTHER || 0) > 0 || activeService === 'OTHER') {
          serviceButtons.push({ key: 'OTHER', label: 'Other', count: familyCounts.OTHER || 0 });
        }
        if (activeService && activeService !== 'ALL' && !serviceButtons.some((b) => b.key === activeService)) {
          serviceButtons.push({ key: activeService, label: formatFilterLabel(activeService), count: 0 });
        }
        renderDynamicSegButtons(serviceSegId, serviceButtons, activeService, onServiceChange);

        const dateButtons = [{ key: 'ALL', label: 'all', count: infos.length }];
        Array.from(dateCounts.entries())
          .sort((a, b) => (parseDisplayDateOrder(a[0]) - parseDisplayDateOrder(b[0])) || a[0].localeCompare(b[0]))
          .slice(0, 6)
          .forEach(([d, c]) => {
            dateButtons.push({ key: d, label: formatCompactFilterDateLabel(d), count: c });
          });
        if (activeDate && activeDate !== 'ALL' && !dateButtons.some((b) => b.key === activeDate)) {
          dateButtons.push({ key: activeDate, label: formatCompactFilterDateLabel(activeDate), count: 0 });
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

      function resetSearchTargetFilters() {
        state.qrFilter = 'ALL';
        document.querySelectorAll('[data-qr-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-qr-filter') === 'ALL' ? 'true' : 'false');
        });
        state.qrServiceFilter = 'ALL';
        state.qrWaFilter = 'ALL';
        document.querySelectorAll('[data-wa-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-wa-filter') === 'ALL' ? 'true' : 'false');
        });
        state.qrDateFilter = 'ALL';
        state.qrQuery = '';
        const qrSearch = $('qrSearchInput');
        if (qrSearch) qrSearch.value = '';
        state.csvFilter = 'ALL';
        document.querySelectorAll('[data-csv-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-csv-filter') === 'ALL' ? 'true' : 'false');
        });
        state.csvServiceFilter = 'ALL';
        state.csvDateFilter = 'ALL';
        state.csvQuery = '';
        const csvSearch = $('csvSearchInput');
        if (csvSearch) csvSearch.value = '';
      }

      function selectLogDate(nextDate, { focusTicketId = '', expandedSeq = 0 } = {}) {
        const clean = String(nextDate || '').trim();
        if (!clean) return;
        const nextFocus = normalizeTicketId(focusTicketId);
        const nextExpanded = Number(expandedSeq || 0) > 0 ? Number(expandedSeq) : 0;
        const hasJumpTarget = Boolean(nextFocus || nextExpanded);

        if (clean === state.selectedDate) {
          if (!hasJumpTarget) return;
          resetSearchTargetFilters();
          state.focusTicketId = nextFocus;
          state.focusCustomerKey = '';
          state.expandedSeq = nextExpanded;
          if (state.snapshot) {
            renderQrTable(state.snapshot);
            renderCsvTable(state.snapshot);
          }
          const qh = document.getElementById('qh');
          if (qh && typeof qh.scrollIntoView === 'function') {
            qh.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }

        state.selectedDate = clean;
        if (hasJumpTarget) {
          resetSearchTargetFilters();
        } else {
          state.qrServiceFilter = 'ALL';
          state.qrWaFilter = 'ALL';
          document.querySelectorAll('[data-wa-filter]').forEach((b) => {
            b.setAttribute('aria-pressed', b.getAttribute('data-wa-filter') === 'ALL' ? 'true' : 'false');
          });
          state.qrDateFilter = 'ALL';
          state.csvServiceFilter = 'ALL';
          state.csvDateFilter = 'ALL';
        }
        state.focusTicketId = nextFocus;
        state.focusCustomerKey = '';
        state.expandedSeq = nextExpanded;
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

      const THEME_ORDER = ['console', 'dark', 'white'];

      function nextThemeInOrder(themeName) {
        const idx = THEME_ORDER.indexOf(themeName);
        return THEME_ORDER[(idx >= 0 ? idx + 1 : 0) % THEME_ORDER.length];
      }

      function cycleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'console';
        applyTheme(nextThemeInOrder(current));
      }

      function applyTheme(themeName, { persist = true } = {}) {
        const nextTheme = THEME_ORDER.includes(themeName) ? themeName : 'console';
        document.documentElement.setAttribute('data-theme', nextTheme);
        const toggleBtn = $('themeToggleBtn');
        const toggleLabel = $('themeToggleLabel');
        if (toggleLabel) toggleLabel.textContent = 'theme: ' + nextTheme;
        if (toggleBtn) {
          const upcoming = nextThemeInOrder(nextTheme);
          toggleBtn.setAttribute('data-theme-current', nextTheme);
          toggleBtn.setAttribute('aria-label', 'Switch dashboard theme (current: ' + nextTheme + ', next: ' + upcoming + ')');
          toggleBtn.title = 'Theme: ' + nextTheme + ' — click for ' + upcoming + ' (console · dark · white, shortcut: T)';
        }
        if (persist) {
          try { localStorage.setItem('ttd_dash_theme', nextTheme); } catch (_) {}
        }
      }

      function initTheme() {
        let initial = document.documentElement.getAttribute('data-theme') || 'console';
        try {
          const saved = localStorage.getItem('ttd_dash_theme');
          if (THEME_ORDER.includes(saved)) initial = saved;
        } catch (_) {}
        applyTheme(initial, { persist: false });
        const toggleBtn = $('themeToggleBtn');
        if (toggleBtn) {
          toggleBtn.addEventListener('click', cycleTheme);
        }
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
        let urgentChanged = false;
        if (!newlyExpired && !urgentExpired && state.snapshot) {
          const liveUrgent = collectUrgentEntries(annotateQrSnapshotEntries(state.snapshot, nowMs), nowMs).slice(0, 8);
          const nextSig = liveUrgent.map((u) => [
            u.kind,
            u.entry.item?.seq || 0,
            u.unread ? 1 : 0,
            u.entry.life?.expiresAt || 0,
          ].join(':')).join('|');
          if (nextSig !== state.urgentSignature) {
            urgentChanged = true;
          }
        }
        if ((newlyExpired || urgentExpired || urgentChanged) && state.snapshot) {
          renderQrTable(state.snapshot);
        }
        if (!state.lastSyncAt) return;
        const secs = Math.max(0, Math.floor((nowMs - state.lastSyncAt) / 1000));
        const age = secs === 0 ? 'just now' : secs + 's ago';
        const modeText = state.stream && state.stream.readyState === 1 ? 'live' : 'polling';
        $('lastSyncLabel').textContent = 'synced ' + age + ' · ' + modeText;
      }

      function applyDensityMode(mode, { persist = true } = {}) {
        const next = mode === 'compact' ? 'compact' : 'comfortable';
        state.density = next;
        document.documentElement.setAttribute('data-density', next);
        const btn = $('densityToggleBtn');
        if (btn) {
          const on = next === 'compact';
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          btn.classList.toggle('is-active', on);
          btn.textContent = on ? 'compact: on' : 'compact';
        }
        if (persist) {
          try { localStorage.setItem('ttd_dash_density', next); } catch (_) {}
        }
      }

      function initDensityMode() {
        let initial = 'comfortable';
        try {
          if (localStorage.getItem('ttd_dash_density') === 'compact') initial = 'compact';
        } catch (_) {}
        applyDensityMode(initial, { persist: false });
      }

      function formatUptimeCompact(ms) {
        const secs = Math.max(0, Math.floor(Number(ms || 0) / 1000));
        const days = Math.floor(secs / 86400);
        const hrs = Math.floor((secs % 86400) / 3600);
        const mins = Math.floor((secs % 3600) / 60);
        if (days > 0) return days + 'd ' + hrs + 'h';
        if (hrs > 0) return hrs + 'h ' + String(mins).padStart(2, '0') + 'm';
        return mins + 'm';
      }

      function syncQueuePauseButton(paused) {
        state.queuePaused = Boolean(paused);
        const btn = $('queuePauseBtn');
        if (!btn) return;
        btn.setAttribute('aria-pressed', state.queuePaused ? 'true' : 'false');
        btn.classList.toggle('is-warn', state.queuePaused);
        btn.textContent = state.queuePaused ? 'resume queue' : 'pause queue';
      }

      async function toggleQueuePause() {
        const btn = $('queuePauseBtn');
        if (btn) btn.disabled = true;
        try {
          const res = await fetch('/dashboard/queue-control', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-TTD-Dashboard-Token': BOOT.token,
            },
            body: JSON.stringify({ action: 'toggle' }),
            cache: 'no-store',
          });
          if (res.status === 401) {
            handleDashboardSessionExpired();
            return;
          }
          if (res.ok) {
            const data = await res.json();
            if (data?.ok) {
              syncQueuePauseButton(Boolean(data.paused));
              fetchSnapshot().catch(() => {});
            }
          }
        } catch (_) {
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      function syncBookingStatusAutoButton(enabled) {
        const on = Boolean(enabled);
        const btn = $('statusAutoBtn');
        if (btn) {
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          btn.classList.toggle('is-active', on);
          btn.textContent = on ? 'status auto: on' : 'status auto: off';
        }
        const modeTag = $('csvAutoModeTag');
        if (modeTag) {
          modeTag.className = on ? 'tag ok' : 'tag';
          modeTag.textContent = on ? 'notify: auto ON' : 'notify: manual';
        }
      }

      async function toggleBookingStatusAuto() {
        const btn = $('statusAutoBtn');
        if (btn) btn.disabled = true;
        try {
          const res = await fetch('/dashboard/status-control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-TTD-Dashboard-Token': BOOT.token },
            body: JSON.stringify({ action: 'toggle' }),
            cache: 'no-store',
          });
          if (res.status === 401) {
            handleDashboardSessionExpired();
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok) {
            syncBookingStatusAutoButton(data.autoSendBookingStatus);
            await fetchSnapshot().catch(() => {});
          }
        } catch (_) {
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      function syncAlertsButton() {
        const btn = $('alertsToggleBtn');
        if (!btn) return;
        btn.setAttribute('aria-pressed', state.alertsEnabled ? 'true' : 'false');
        btn.classList.toggle('is-active', state.alertsEnabled);
        btn.textContent = state.alertsEnabled ? 'alerts: on' : 'alerts: off';
      }

      async function toggleSilentAlerts() {
        if (!state.alertsEnabled) {
          if (typeof Notification !== 'undefined' && Notification.permission === 'default' && typeof Notification.requestPermission === 'function') {
            try { await Notification.requestPermission(); } catch (_) {}
          }
          if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
            state.alertsEnabled = false;
          } else {
            state.alertsEnabled = true;
          }
        } else {
          state.alertsEnabled = false;
        }
        try { localStorage.setItem('ttd_dash_alerts', state.alertsEnabled ? '1' : '0'); } catch (_) {}
        syncAlertsButton();
      }

      function maybeDispatchSilentAlerts(snap, nowMs = Date.now()) {
        if (!state.alertsEnabled || !state.hasRenderedOnce) return;
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        const urgentAll = collectUrgentEntries(annotateQrSnapshotEntries(snap, nowMs), nowMs);
        for (const u of urgentAll) {
          const seq = Number(u.entry?.item?.seq || 0);
          if (!(seq > 0)) continue;
          if (u.kind === 'EXPIRING' && u.remMs > 45000) continue;
          const alertKey = u.kind + ':' + seq;
          if (state.notifiedAlertKeys.has(alertKey)) continue;
          state.notifiedAlertKeys.add(alertKey);
          if (state.notifiedAlertKeys.size > 250) {
            const first = state.notifiedAlertKeys.values().next().value;
            state.notifiedAlertKeys.delete(first);
          }
          if (document.hidden === false) continue;
          const item = u.entry.item || {};
          const who = item.recipientLabel || (u.entry.cleanTid ? ('#' + u.entry.cleanTid) : 'TTD Pilgrim');
          const title =
            u.kind === 'FAILED' ? ('WA Failed — #' + String(seq).padStart(2, '0')) :
            u.kind === 'UNCONFIRMED' ? ('Ghost Outcome — #' + String(seq).padStart(2, '0')) :
            ('Payment <45s — #' + String(seq).padStart(2, '0'));
          try {
            new Notification(title, { body: who, tag: alertKey, silent: true });
          } catch (_) {}
        }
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
        syncQueuePauseButton(Boolean(stats.queuePaused));
        syncBookingStatusAutoButton(snap?.bookingStatus?.autoSend);
        const teleChip = $('telemetryChip');
        if (teleChip) {
          const startedAt = Number(sock.startedAt || stats.startedAt || 0);
          const upLabel = startedAt > 0 ? ('up ' + formatUptimeCompact(Math.max(0, Date.now() - startedAt))) : 'up 0m';
          const mediaWarmAt = Number(sock.mediaWarmAt || 0);
          const mediaLabel = mediaWarmAt > 0 && (Date.now() - mediaWarmAt) < 900000 ? 'media:warm' : 'media:cold';
          const reconCount = Number(sock.reconnectCount || 0);
          const jitterMs = Number(stats.maxSendJitterMs || 0);
          teleChip.textContent = upLabel + ' · ' + mediaLabel + ' · recon:' + reconCount;
          teleChip.title = 'Queue pacing: ' + (stats.minSendIntervalMs ?? 350) + 'ms' + (jitterMs > 0 ? (' + 0..' + jitterMs + 'ms jitter') : '');
        }
        const queueDepth = Number(stats.queuedCount || 0);
        const activeCount = (snap?.queueJobs || []).filter((j) => j.state === 'active').length;
        const avgMs = Number(stats.avgSendDurationMs || 0) || 1500;
        const gapMs = Number(stats.minSendIntervalMs ?? 350);
        const jitterAvgMs = Math.round(Number(stats.maxSendJitterMs || 0) / 2);
        const estDrainMs = queueDepth > 0
          ? (queueDepth * avgMs + Math.max(0, queueDepth - 1) * (gapMs + jitterAvgMs))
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
        const queuePrefix = state.queuePaused ? 'PAUSED · ' : '';
        $('kpiQueueSub').textContent = queueDepth > 0
          ? (queuePrefix + activeCount + ' sending · ' + Math.max(0, queueDepth - activeCount) + ' waiting · ~' + Math.max(1, Math.round(estDrainMs / 1000)) + 's' + (inflightBySeva ? (' · ' + inflightBySeva) : ''))
          : (state.queuePaused ? ('PAUSED · max ' + (stats.maxQueueDepth || 20)) : ('idle · max ' + (stats.maxQueueDepth || 20)));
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
        if (state.queuePaused) items.push({ label: 'Queue:', value: 'PAUSED', cls: 'wait' });
        const sevaLbl = formatFilterLabel(state.qrServiceFilter);
        if (sevaLbl) items.push({ label: 'Seva:', value: sevaLbl, cls: 'ed-acc' });
        if (state.qrWaFilter && state.qrWaFilter !== 'ALL') {
          items.push({ label: 'WA:', value: state.qrWaFilter.toLowerCase(), cls: 'ed-acc' });
        }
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
        if (state.csvNotifyFilter && state.csvNotifyFilter !== 'ALL') {
          const notifyLbl =
            state.csvNotifyFilter === 'ACTION' ? 'action needed' :
            state.csvNotifyFilter === 'SENT' ? 'sent / queued' : 'skipped / no QR';
          items.push({ label: 'Notify:', value: notifyLbl, cls: 'ed-acc' });
        }
        if (state.csvDateFilter !== 'ALL') items.push({ label: 'Slot:', value: state.csvDateFilter, cls: 'ed-acc' });
        if (state.focusTicketId) items.push({ label: 'Pinned:', value: '#' + state.focusTicketId, cls: 'ed-acc' });
        if (filteredInr > 0) items.push({ label: 'Confirmed:', value: formatInr(filteredInr), cls: 'ed-acc' });
        items.push({ label: 'Order:', value: 'Newest first', cls: 'ed-val' });
        const qTrim = state.csvQuery.trim();
        if (qTrim) {
          items.push({ label: 'Search:', value: '"' + qTrim + '"', cls: 'ed-search' });
        }
        if (state.statusActionFeedback && Date.now() < state.statusActionFeedback.expiresAt) {
          items.push({ label: 'Status:', value: state.statusActionFeedback.text, cls: state.statusActionFeedback.cls || 'ed-acc' });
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

        const waKeys = ['ALL', 'REPLIED', 'UNREAD', 'READ', 'DELIVERED', 'SERVER'];
        for (const wk of waKeys) {
          const el = document.querySelector('[data-wa-count="' + wk + '"]');
          if (el) {
            const cnt = wk === 'ALL' ? list.length : annotated.filter((entry) => matchesWaFilter(entry, wk)).length;
            el.textContent = String(cnt);
          }
        }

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
          if (!matchesWaFilter(entry, state.qrWaFilter)) return false;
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

          const seqNum = Number(item.seq || 0);
          const isExpanded = state.expandedSeq > 0 && state.expandedSeq === seqNum;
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
          const timingStack = document.createElement('div');
          timingStack.className = 'tr-stack';
          const metaLine = document.createElement('div');
          metaLine.className = 'tr-meta';
          metaLine.appendChild(document.createTextNode(detailParts.join(' · ') || '—'));

          if (Number(item.durationMs) > 4000) {
            const slowTag = document.createElement('span');
            slowTag.className = 'mini-tag wait';
            slowTag.textContent = 'slow';
            metaLine.appendChild(slowTag);
          }
          if (Number(item.dedupHits) > 0) {
            const dupTag = document.createElement('span');
            dupTag.className = 'mini-tag runc';
            dupTag.textContent = item.dedupHits + 'x dedup';
            metaLine.appendChild(dupTag);
          }
          timingStack.appendChild(metaLine);

          const outcomeLine = document.createElement('div');
          outcomeLine.className = 'tr-outcome';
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
            outcomeLine.appendChild(outTag);
            if (entry.outcome?.status) {
              outcomeLine.appendChild(buildBookingStatusChip(entry, entry.outcome.status));
            }
            if (isGhostUnconfirmed(entry, nowMs)) {
              const ghostTag = document.createElement('span');
              ghostTag.className = 'mini-tag wait';
              ghostTag.textContent = '? unconfirmed';
              ghostTag.title = 'Customer opened/replied and payment timer ended >=60s ago without a logged outcome';
              outcomeLine.appendChild(ghostTag);
            }
          } else if (st !== 'FAILED' && entry.life?.expiresAt > 0) {
            const timerTag = document.createElement('span');
            timerTag.setAttribute('data-pay-expires', String(entry.life.expiresAt));
            applyPayTimerTag(timerTag, entry.life.expiresAt, nowMs);
            outcomeLine.appendChild(timerTag);
          }
          if (outcomeLine.children.length > 0) {
            timingStack.appendChild(outcomeLine);
          }
          timingTd.appendChild(timingStack);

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

          const seqTd = document.createElement('td');
          seqTd.className = 'mu';
          const seqBtn = document.createElement('button');
          seqBtn.type = 'button';
          seqBtn.className = 'seq-btn' + (isExpanded ? ' is-open' : '');
          seqBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
          seqBtn.title = 'Toggle full dispatch & receipt timeline for #' + String(seqNum).padStart(2, '0');
          seqBtn.textContent = posLabel + (isExpanded ? ' ▾' : ' ▸');
          seqBtn.addEventListener('click', () => toggleExpandedSeq(seqNum));
          seqTd.appendChild(seqBtn);

          tr.appendChild(seqTd);
          tr.appendChild(serviceCell(entry.sevaInfo));
          tr.appendChild(ticketTd);
          tr.appendChild(recipTd);
          tr.appendChild(statusTd);
          tr.appendChild(waStatusTd);
          tr.appendChild(td([item.dateLabel, item.slotLabel].filter(Boolean).join(' · ')));
          tr.appendChild(td(item.amountText, 'r'));
          tr.appendChild(timingTd);
          body.appendChild(tr);
          if (isExpanded) {
            body.appendChild(buildTimelineRow(entry, nowMs));
          }
        }
      }

      function formatClockMs(ts) {
        const n = Number(ts || 0);
        return n > 0 ? new Date(n).toLocaleTimeString() : '—';
      }

      function formatStepDelta(ts, baseTs) {
        const t = Number(ts || 0);
        const b = Number(baseTs || 0);
        if (!(t > 0) || !(b > 0) || t < b) return '';
        return ' (+' + formatDurationCompact(t - b) + ')';
      }

      function toggleExpandedSeq(seqNum) {
        const clean = Number(seqNum || 0);
        if (!(clean > 0)) return;
        state.expandedSeq = state.expandedSeq === clean ? 0 : clean;
        if (state.snapshot) renderQrTable(state.snapshot);
      }

      function buildTimelineRow(entry, nowMs) {
        const item = entry.item || {};
        const st = String(item.status || '').toUpperCase();
        const ack = Math.floor(Number(item.deliveryAck) || 0);
        const expAt = Number(entry.life?.expiresAt || 0);

        const tr = document.createElement('tr');
        tr.className = 'timeline-row';
        const tdCell = document.createElement('td');
        tdCell.colSpan = 9;

        const wrap = document.createElement('div');
        wrap.className = 'tl-wrap';

        const meta = document.createElement('div');
        meta.className = 'tl-meta';
        const metaParts = [
          'ticket=' + (entry.cleanTid ? ('#' + entry.cleanTid) : 'none'),
          'seva=' + (entry.sevaInfo?.shortCode || 'TTD') + (entry.sevaInfo?.templeLabel ? (' · ' + entry.sevaInfo.templeLabel) : ''),
          'dedup_hits=' + Number(item.dedupHits || 0),
        ];
        if (item.messageId) metaParts.push('msg=' + item.messageId.slice(-12));
        if (item.error) metaParts.push('err=' + item.error);
        meta.textContent = metaParts.join('  |  ');
        wrap.appendChild(meta);

        const stepsGrid = document.createElement('div');
        stepsGrid.className = 'tl-steps';
        const makeStep = (label, value, stateCls) => {
          const box = document.createElement('div');
          box.className = 'tl-step' + (stateCls ? (' ' + stateCls) : '');
          const k = document.createElement('div');
          k.className = 'tl-k';
          k.textContent = label;
          const v = document.createElement('div');
          v.className = 'tl-v';
          v.textContent = value;
          box.appendChild(k);
          box.appendChild(v);
          return box;
        };

        const qVal = formatClockMs(item.enqueuedAt);
        const sVal = item.startedAt ? (formatClockMs(item.startedAt) + formatStepDelta(item.startedAt, item.enqueuedAt)) : (st === 'QUEUED' ? 'waiting in queue' : '—');
        const sentVal = st === 'FAILED'
          ? ('failed ' + formatClockMs(item.settledAt))
          : (item.settledAt ? (formatClockMs(item.settledAt) + (Number.isFinite(item.durationMs) ? (' (' + item.durationMs + 'ms)') : '')) : '—');
        const srvVal = item.serverAckAt
          ? (formatClockMs(item.serverAckAt) + formatStepDelta(item.serverAckAt, item.settledAt))
          : (st === 'SENT' && ack >= 2 ? 'ack received' : '—');
        const delVal = item.deliveredAt
          ? (formatClockMs(item.deliveredAt) + formatStepDelta(item.deliveredAt, item.settledAt))
          : (st === 'SENT' && ack >= 3 ? 'delivered' : '—');
        const rdVal = item.readAt
          ? (formatClockMs(item.readAt) + formatStepDelta(item.readAt, item.deliveredAt || item.settledAt))
          : (st === 'SENT' && ack >= 4 ? 'read' : '—');
        const repVal = item.repliedAt
          ? (formatClockMs(item.repliedAt) + formatStepDelta(item.repliedAt, item.readAt || item.settledAt))
          : '—';
        const timerVal = entry.outcome?.status
          ? ('closed · ' + entry.outcome.status.toLowerCase())
          : (expAt > 0 ? (expAt > nowMs ? ('pay ' + formatCountdownMmSs(expAt - nowMs)) : 'timer ended') : '—');
        const outVal = entry.outcome
          ? (entry.outcome.status + (entry.outcome.bookingRefNo ? (' · ' + entry.outcome.bookingRefNo) : ''))
          : (isGhostUnconfirmed(entry, nowMs) ? '? unconfirmed' : 'awaiting csv');

        stepsGrid.appendChild(makeStep('1. Queued', qVal, item.enqueuedAt ? 'is-done' : ''));
        stepsGrid.appendChild(makeStep('2. Started', sVal, item.startedAt ? 'is-done' : (st === 'QUEUED' ? 'is-wait' : '')));
        stepsGrid.appendChild(makeStep('3. WA Sent', sentVal, st === 'FAILED' ? 'is-bad' : (st === 'SENT' ? 'is-done' : '')));
        stepsGrid.appendChild(makeStep('4. Server ACK', srvVal, (item.serverAckAt || ack >= 2) ? 'is-done' : ''));
        stepsGrid.appendChild(makeStep('5. Delivered', delVal, (item.deliveredAt || ack >= 3) ? 'is-done' : ''));
        stepsGrid.appendChild(makeStep('6. Read', rdVal, (item.readAt || ack >= 4) ? 'is-done' : ''));
        stepsGrid.appendChild(makeStep('7. Replied', repVal, item.repliedAt ? 'is-done' : ''));
        stepsGrid.appendChild(makeStep('8. Pay Timer', timerVal, (expAt > 0 && expAt <= nowMs && !entry.outcome) ? 'is-wait' : (entry.outcome ? 'is-done' : '')));
        stepsGrid.appendChild(makeStep(
          '9. TTD Outcome',
          outVal,
          entry.outcome?.status === 'SUCCESS' ? 'is-done' :
          entry.outcome?.status === 'FAILED' ? 'is-bad' :
          (isGhostUnconfirmed(entry, nowMs) || entry.outcome?.status === 'PENDING' ? 'is-wait' : ''),
        ));

        wrap.appendChild(stepsGrid);
        tdCell.appendChild(wrap);
        tr.appendChild(tdCell);
        return tr;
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
            notifyBucket: classifyCsvNotifyBucket(cleanTid, r.status, snap),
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
          if (state.csvNotifyFilter !== 'ALL' && entry.notifyBucket !== state.csvNotifyFilter) return false;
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
        const notifyCounts = { ALL: annotated.length, ACTION: 0, SENT: 0, SKIP: 0 };
        for (const entry of annotated) {
          const st = String(entry.r?.status || '').toUpperCase();
          if (st === 'SUCCESS') okCount += 1;
          else if (st === 'FAILED') failCount += 1;
          else if (st === 'PENDING') pendCount += 1;
          if (notifyCounts[entry.notifyBucket] !== undefined) {
            notifyCounts[entry.notifyBucket] += 1;
          }
        }
        const setCsvCount = (key, val) => {
          const el = document.querySelector('[data-csv-count="' + key + '"]');
          if (el) el.textContent = String(val);
        };
        setCsvCount('ALL', rows.length);
        setCsvCount('SUCCESS', okCount);
        setCsvCount('FAILED', failCount);
        setCsvCount('PENDING', pendCount);
        const setCsvNotifyCount = (key, val) => {
          const el = document.querySelector('[data-csv-notify-count="' + key + '"]');
          if (el) el.textContent = String(val);
        };
        setCsvNotifyCount('ALL', notifyCounts.ALL);
        setCsvNotifyCount('ACTION', notifyCounts.ACTION);
        setCsvNotifyCount('SENT', notifyCounts.SENT);
        setCsvNotifyCount('SKIP', notifyCounts.SKIP);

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
          emptyTd.colSpan = 11;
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
          tr.appendChild(serviceCell(entry.sevaInfo));
          tr.appendChild(refTd);
          tr.appendChild(tidTd);
          tr.appendChild(statusCell(label, cls));
          tr.appendChild(td(r.amountText, 'r'));
          tr.appendChild(td(r.txnDateTime));
          tr.appendChild(td(r.slotDate));
          tr.appendChild(td(r.slotTime));
          tr.appendChild(td(r.routePath, 'mu wrap-cell'));
          const notifyTd = document.createElement('td');
          notifyTd.appendChild(buildBookingStatusChip({ ...entry, cleanTid }, st));
          tr.appendChild(notifyTd);
          body.appendChild(tr);
        }
      }

      function renderMultiDaySvgChart(days) {
        const box = $('rollupChartBox');
        const host = $('rollupChartHost');
        if (!box || !host) return;
        const series = (Array.isArray(days) ? days : []).slice(0, 14).slice().reverse();
        host.textContent = '';
        if (series.length === 0) {
          box.hidden = true;
          return;
        }
        box.hidden = false;

        const svgNs = 'http://www.w3.org/2000/svg';
        const svgEl = (tag, attrs) => {
          const el = document.createElementNS(svgNs, tag);
          if (attrs) {
            for (const [k, v] of Object.entries(attrs)) {
              el.setAttribute(k, String(v));
            }
          }
          return el;
        };

        const W = 760;
        const H = 175;
        const padL = 28;
        const padR = 28;
        const padT = 14;
        const padB = 24;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        const baseY = padT + plotH;

        const maxCount = Math.max(1, ...series.map((d) => {
          const csvTot = Number(d.csvSuccess || 0) + Number(d.csvFailed || 0) + Number(d.csvPending || 0);
          return Math.max(csvTot, Number(d.qrSent || 0));
        }));
        const maxInr = Math.max(1, ...series.map((d) => Number(d.confirmedInr || 0)));

        const svg = svgEl('svg', {
          class: 'chart-svg',
          viewBox: '0 0 ' + W + ' ' + H,
          role: 'img',
          'aria-label': 'Multi-day booking counts and INR revenue chart',
        });

        [0.25, 0.5, 0.75, 1].forEach((ratio) => {
          const gy = Math.round((baseY - ratio * plotH) * 10) / 10;
          svg.appendChild(svgEl('line', {
            x1: padL,
            y1: gy,
            x2: W - padR,
            y2: gy,
            stroke: 'var(--line)',
            'stroke-width': 1,
            'stroke-dasharray': ratio === 1 ? 'none' : '3 3',
          }));
        });
        svg.appendChild(svgEl('line', {
          x1: padL,
          y1: baseY,
          x2: W - padR,
          y2: baseY,
          stroke: 'var(--line)',
          'stroke-width': 1.2,
        }));

        const slotW = plotW / series.length;
        const barW = Math.min(34, Math.max(10, Math.floor(slotW * 0.56)));
        const inrPts = [];

        series.forEach((d, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const bx = Math.round((cx - barW / 2) * 10) / 10;

          const g = svgEl('g', { class: 'chart-bar-hit' });
          const tip = svgEl('title');
          tip.textContent = d.dateStamp + ': qr_sent=' + (d.qrSent || 0) + ', confirmed=' + (d.csvSuccess || 0) + ', failed=' + (d.csvFailed || 0) + ', pending=' + (d.csvPending || 0) + ', INR=' + formatInr(d.confirmedInr || 0);
          g.appendChild(tip);
          if (typeof g.addEventListener === 'function') {
            g.addEventListener('click', () => selectLogDate(d.dateStamp));
          }

          let curY = baseY;
          const okN = Number(d.csvSuccess || 0);
          const failN = Number(d.csvFailed || 0);
          const pendN = Number(d.csvPending || 0);
          const csvTot = okN + failN + pendN;
          const segs = csvTot > 0
            ? [
                { n: okN, fill: 'var(--ok)' },
                { n: failN, fill: 'var(--bad)' },
                { n: pendN, fill: 'var(--wait)' },
              ]
            : [{ n: Number(d.qrSent || 0), fill: 'var(--acc)' }];

          for (const seg of segs) {
            if (!(seg.n > 0)) continue;
            const sh = Math.max(2, (seg.n / maxCount) * plotH);
            curY -= sh;
            g.appendChild(svgEl('rect', {
              x: bx,
              y: Math.round(curY * 10) / 10,
              width: barW,
              height: Math.round(sh * 10) / 10,
              rx: 2,
              fill: seg.fill,
              opacity: d.dateStamp === state.selectedDate ? 1 : 0.78,
            }));
          }

          const lbl = svgEl('text', {
            x: Math.round(cx * 10) / 10,
            y: H - 6,
            'text-anchor': 'middle',
            'font-size': 10,
            fill: d.dateStamp === state.selectedDate ? 'var(--acc)' : 'var(--mut)',
          });
          lbl.textContent = String(d.dateStamp || '').slice(5);
          g.appendChild(lbl);
          svg.appendChild(g);

          const inrY = Math.round((baseY - (Number(d.confirmedInr || 0) / maxInr) * plotH) * 10) / 10;
          inrPts.push([Math.round(cx * 10) / 10, inrY, d]);
        });

        if (inrPts.some((p) => Number(p[2].confirmedInr || 0) > 0)) {
          svg.appendChild(svgEl('polyline', {
            fill: 'none',
            stroke: 'var(--acc)',
            'stroke-width': 2,
            points: inrPts.map((p) => p[0] + ',' + p[1]).join(' '),
          }));
          for (const [px, py, d] of inrPts) {
            const dot = svgEl('circle', {
              cx: px,
              cy: py,
              r: d.dateStamp === state.selectedDate ? 4.2 : 3,
              fill: 'var(--acc)',
            });
            const tip = svgEl('title');
            tip.textContent = d.dateStamp + ' revenue: ' + formatInr(d.confirmedInr || 0);
            dot.appendChild(tip);
            svg.appendChild(dot);
          }
        }
        host.appendChild(svg);
      }

      function renderRollupTable(rollup) {
        const days = Array.isArray(rollup?.days) ? rollup.days : [];
        const totals = rollup?.totals || {};
        $('rollupDaysTag').textContent = (totals.daysCount || days.length) + ((days.length === 1) ? ' day' : ' days');
        $('rollupTotalInrTag').textContent = formatInr(totals.confirmedInr || 0) + ' confirmed';
        $('rollupFootRight').textContent =
          'total qr_sent=' + (totals.qrSent || 0) + ' · confirmed=' + (totals.csvSuccess || 0) + ' · failed=' + (totals.csvFailed || 0);

        renderMultiDaySvgChart(days);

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
        if (res.status === 401) {
          handleDashboardSessionExpired();
          return;
        }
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

      function buildDeliveryFunnelMetrics(snap) {
        const nowMs = Date.now();
        const annotated = annotateQrSnapshotEntries(snap, nowMs);
        let qrSent = 0;
        let delivered = 0;
        let read = 0;
        let replied = 0;
        let unconfirmed = 0;

        for (const entry of annotated) {
          const item = entry.item || {};
          const st = String(item.status || '').toUpperCase();
          const ack = Math.floor(Number(item.deliveryAck) || 0);
          const hasRead = ack >= 4 || Number(item.readAt || 0) > 0;
          const hasReplied = Number(item.repliedAt || 0) > 0;
          const hasDelivered = hasRead || hasReplied || ack >= 3 || Number(item.deliveredAt || 0) > 0;
          if (st === 'SENT') {
            qrSent += 1;
            if (hasDelivered) delivered += 1;
            if (hasRead || hasReplied) read += 1;
          }
          if (st !== 'FAILED' && hasReplied) replied += 1;
          if (isGhostUnconfirmed(entry, nowMs)) unconfirmed += 1;
        }

        const rows = Array.isArray(snap?.bookings?.rows) ? snap.bookings.rows : [];
        let confirmed = 0;
        let confirmedInr = 0;
        for (const r of rows) {
          if (String(r?.status || '').toUpperCase() === 'SUCCESS') {
            confirmed += 1;
            confirmedInr += parseInrAmount(r?.amountText);
          }
        }
        return { qrSent, delivered, read, replied, confirmed, confirmedInr, unconfirmed };
      }

      function renderDeliveryFunnel(snap) {
        const host = $('funnelStagesHost');
        const tag = $('funnelSummaryTag');
        if (!host) return;
        const m = buildDeliveryFunnelMetrics(snap);
        const base = Math.max(1, m.qrSent);
        if (tag) {
          tag.className = m.unconfirmed > 0 ? 'tag wait' : 'tag';
          tag.textContent = m.unconfirmed > 0
            ? (m.qrSent + ' sent · ' + m.unconfirmed + ' unconfirmed')
            : (m.qrSent + ' QRs tracked');
        }
        host.textContent = '';
        const stages = [
          { label: '1. QR Sent', count: m.qrSent, pct: m.qrSent > 0 ? 100 : 0, sub: 'dispatched', cls: '' },
          { label: '2. Delivered', count: m.delivered, pct: Math.min(100, Math.round((m.delivered / base) * 100)), sub: 'device ACK', cls: 'runc' },
          { label: '3. Opened / Read', count: m.read, pct: Math.min(100, Math.round((m.read / base) * 100)), sub: 'seen by user', cls: 'ed-acc' },
          { label: '4. Replied', count: m.replied, pct: Math.min(100, Math.round((m.replied / base) * 100)), sub: 'chat reply', cls: 'ok' },
          { label: '5. TTD Confirmed', count: m.confirmed, pct: Math.min(100, Math.round((m.confirmed / Math.max(base, m.confirmed)) * 100)), sub: formatInr(m.confirmedInr), cls: 'ok' },
        ];
        for (const st of stages) {
          const box = document.createElement('div');
          box.className = 'funnel-step';
          const lbl = document.createElement('div');
          lbl.className = 'funnel-lbl';
          lbl.textContent = st.label;
          const num = document.createElement('div');
          num.className = 'funnel-num' + (st.cls ? (' ' + st.cls) : '');
          num.textContent = String(st.count);
          const sub = document.createElement('div');
          sub.className = 'funnel-sub';
          sub.textContent = st.pct + '% · ' + st.sub;
          const bar = document.createElement('div');
          bar.className = 'funnel-bar';
          const fill = document.createElement('i');
          fill.style.width = st.pct + '%';
          bar.appendChild(fill);
          box.appendChild(lbl);
          box.appendChild(num);
          box.appendChild(sub);
          box.appendChild(bar);
          host.appendChild(box);
        }
      }

      function renderSevaAnalyticsPanel(snap) {
        renderDeliveryFunnel(snap);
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
        let maxGroupInr = 0;
        for (const g of groups) {
          totalQrSent += g.qrSent;
          totalConfirmed += g.confirmed;
          totalCsvAttempts += g.confirmed + g.csvFailed + g.csvPending;
          totalInr += g.confirmedInr;
          if (g.confirmedInr > maxGroupInr) maxGroupInr = g.confirmedInr;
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

          const revTd = document.createElement('td');
          revTd.className = 'r';
          if (g.confirmedInr > 0 && maxGroupInr > 0) {
            const sharePct = Math.max(4, Math.min(100, Math.round((g.confirmedInr / maxGroupInr) * 100)));
            const track = document.createElement('span');
            track.className = 'rev-track';
            track.title = sharePct + '% of top Seva revenue';
            const fill = document.createElement('i');
            fill.style.width = sharePct + '%';
            track.appendChild(fill);
            revTd.appendChild(track);
          }
          revTd.appendChild(document.createTextNode(formatInr(g.confirmedInr)));
          tr.appendChild(revTd);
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
        const snapDate = String(snap?.bookings?.dateStamp || '');
        if (snapDate && state.selectedDate && snapDate !== state.selectedDate) return;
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
        maybeDispatchSilentAlerts(snap, Date.now());
        state.hasRenderedOnce = true;
      }

      function handleDashboardSessionExpired() {
        try {
          if (typeof sessionStorage !== 'undefined') {
            const lastReloadAt = Number(sessionStorage.getItem('ttd_dash_reauth_at') || 0);
            if (!lastReloadAt || (Date.now() - lastReloadAt) > 5000) {
              sessionStorage.setItem('ttd_dash_reauth_at', String(Date.now()));
              if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
                window.location.reload();
                return;
              }
            }
          }
        } catch (_) {}
        if ($('streamDot')) $('streamDot').className = 'dot err';
        if ($('streamText')) $('streamText').textContent = 'session reset — refresh page';
      }

      async function fetchSnapshot() {
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const params = new URLSearchParams();
        if (state.selectedDate) params.set('date', state.selectedDate);
        const res = await fetch('/dashboard/data?' + params.toString(), {
          headers: { 'X-TTD-Dashboard-Token': BOOT.token },
          cache: 'no-store',
        });
        if (res.status === 401) {
          handleDashboardSessionExpired();
          return;
        }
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
          if (es.readyState === 2) {
            fetchSnapshot().catch(() => {});
          }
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

      document.querySelectorAll('[data-wa-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          setQrWaFilter(btn.getAttribute('data-wa-filter') || 'ALL');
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

      document.querySelectorAll('[data-csv-notify]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-csv-notify]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
          btn.setAttribute('aria-pressed', 'true');
          state.csvNotifyFilter = btn.getAttribute('data-csv-notify') || 'ALL';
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
      $('exportReconciledBtn').addEventListener('click', () => {
        if (!state.snapshot) return;
        const snap = state.snapshot;
        const stamp = (snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || 'today').replace(/[^A-Za-z0-9._-]/g, '');
        const annotated = Array.isArray(state.annotatedQr) && state.annotatedQr.length
          ? state.annotatedQr
          : annotateQrSnapshotEntries(snap, Date.now());
        const bookingRows = Array.isArray(snap?.bookings?.rows) ? snap.bookings.rows : [];
        const headers = [
          'Log Date', 'QR Seq', 'QR Status', 'Customer Recipient', 'WA Delivery Status',
          'Replied At', 'Service Code', 'Seva / Temple', 'Ticket ID', 'TTD Outcome',
          'Booking Ref', 'Amount', 'Darshan Date', 'Slot', 'QR Sent At', 'Send Duration (ms)', 'Route Path',
        ];
        const lines = [headers.map(escapeCsvCellBrowser).join(',')];
        const matchedTickets = new Set();

        for (const entry of annotated) {
          const item = entry.item || {};
          const st = String(item.status || '').toUpperCase();
          const ackMeta = formatDeliveryAckMeta(item.deliveryAck);
          const waLabel = st === 'FAILED' ? 'not sent' : (ackMeta ? ackMeta.csvLabel : (st === 'SENT' ? 'awaiting ack' : st.toLowerCase()));
          const replyAt = Number(item.repliedAt) > 0 ? new Date(item.repliedAt).toISOString() : '';
          const sentAt = item.settledAt ? new Date(item.settledAt).toISOString() : (item.enqueuedAt ? new Date(item.enqueuedAt).toISOString() : '');
          if (entry.cleanTid) matchedTickets.add(entry.cleanTid);
          const sevaName = entry.sevaInfo?.templeLabel
            ? (entry.sevaInfo.sevaTitle + ' (' + entry.sevaInfo.templeLabel + ')')
            : (entry.sevaInfo?.sevaTitle || item.serviceLabel || '');
          const outcomeStatus = entry.outcome?.status || (isGhostUnconfirmed(entry, Date.now()) ? 'UNCONFIRMED' : (entry.life?.isExpired ? 'TIMER_ENDED' : ''));
          lines.push([
            stamp,
            item.seq || '',
            st,
            item.recipientLabel || '',
            waLabel,
            replyAt,
            entry.sevaInfo?.shortCode || '',
            sevaName,
            entry.cleanTid || '',
            outcomeStatus,
            entry.outcome?.bookingRefNo || '',
            item.amountText || '',
            item.dateLabel || '',
            item.slotLabel || '',
            sentAt,
            Number.isFinite(item.durationMs) ? item.durationMs : '',
            entry.outcome?.routePath || '',
          ].map(escapeCsvCellBrowser).join(','));
        }

        for (const r of bookingRows) {
          const cleanTid = normalizeTicketId(r?.ticketId);
          if (cleanTid && matchedTickets.has(cleanTid)) continue;
          const sevaInfo = parseSevaDisplayInfo(r?.service, r?.bookingRefNo, r?.routePath, '', '');
          lines.push([
            stamp,
            '',
            '',
            '',
            '',
            '',
            sevaInfo.shortCode,
            sevaInfo.templeLabel ? (sevaInfo.sevaTitle + ' (' + sevaInfo.templeLabel + ')') : (sevaInfo.sevaTitle || r?.service || ''),
            cleanTid,
            r?.status || '',
            r?.bookingRefNo || '',
            r?.amountText || '',
            r?.slotDate || '',
            r?.slotTime || '',
            r?.recordedAt || '',
            '',
            r?.routePath || '',
          ].map(escapeCsvCellBrowser).join(','));
        }

        const csvBody = '\\uFEFF' + lines.join('\\n') + '\\n';
        const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ttd-reconciled-' + stamp + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });

      function renderGlobalSearchResults(data) {
        const qrListEl = $('searchQrList');
        const bkListEl = $('searchBookingList');
        const qrCntEl = $('searchQrCount');
        const bkCntEl = $('searchBookingCount');
        const daysTag = $('searchDaysTag');
        const footLeft = $('searchFootLeft');
        if (!qrListEl || !bkListEl) return;

        const daysScanned = Number(data?.daysScanned || 0);
        if (daysTag) daysTag.textContent = daysScanned + (daysScanned === 1 ? ' day' : ' days');
        const qMatches = Array.isArray(data?.qrMatches) ? data.qrMatches : [];
        const bMatches = Array.isArray(data?.bookingMatches) ? data.bookingMatches : [];
        if (qrCntEl) qrCntEl.textContent = String(qMatches.length);
        if (bkCntEl) bkCntEl.textContent = String(bMatches.length);

        const qText = String(state.searchQuery || '').trim();
        qrListEl.textContent = '';
        bkListEl.textContent = '';

        if (qText.length < 2) {
          if (footLeft) footLeft.textContent = 'Type at least 2 characters to scan across all saved history';
          return;
        }
        if (footLeft) footLeft.textContent = 'Scanned ' + daysScanned + ' saved day(s) for "' + qText + '"';

        const makeEmpty = (txt) => {
          const d = document.createElement('div');
          d.className = 'mu';
          d.textContent = txt;
          return d;
        };

        if (qMatches.length === 0) {
          qrListEl.appendChild(makeEmpty('0 QR dispatch matches'));
        } else {
          for (const rec of qMatches) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'search-hit';
            const top = document.createElement('div');
            top.className = 'search-hit-top';
            top.textContent = '[' + (rec.dayStamp || '') + '] #' + String(rec.seq || 0).padStart(2, '0') + ' · ' + (rec.status || '') + (rec.ticketId ? (' · #' + rec.ticketId) : '');
            const sub = document.createElement('div');
            sub.className = 'search-hit-sub';
            sub.textContent = [rec.recipientLabel, rec.serviceLabel || rec.serviceCode, rec.dateLabel, rec.amountText].filter(Boolean).join(' · ');
            btn.appendChild(top);
            btn.appendChild(sub);
            btn.addEventListener('click', () => {
              const targetDate = rec.dayStamp || state.selectedDate || BOOT.initialDate;
              setTogglePanel('searchPanel', 'searchToggleBtn', 'searchOpen', false);
              selectLogDate(targetDate, {
                focusTicketId: normalizeTicketId(rec.ticketId),
                expandedSeq: Number(rec.seq) || 0,
              });
            });
            qrListEl.appendChild(btn);
          }
        }

        if (bMatches.length === 0) {
          bkListEl.appendChild(makeEmpty('0 CSV booking matches'));
        } else {
          for (const row of bMatches) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'search-hit';
            const top = document.createElement('div');
            top.className = 'search-hit-top';
            top.textContent = '[' + (row.dayStamp || '') + '] ' + (row.status || '') + (row.bookingRefNo ? (' · ' + row.bookingRefNo) : '') + (row.ticketId ? (' · #' + row.ticketId) : '');
            const sub = document.createElement('div');
            sub.className = 'search-hit-sub';
            sub.textContent = [row.service, row.slotDate, row.slotTime, row.amountText, row.routePath].filter(Boolean).join(' · ');
            btn.appendChild(top);
            btn.appendChild(sub);
            btn.addEventListener('click', () => {
              const targetDate = row.dayStamp || state.selectedDate || BOOT.initialDate;
              setTogglePanel('searchPanel', 'searchToggleBtn', 'searchOpen', false);
              selectLogDate(targetDate, {
                focusTicketId: normalizeTicketId(row.ticketId),
                expandedSeq: 0,
              });
            });
            bkListEl.appendChild(btn);
          }
        }
      }

      async function runGlobalCrossDaySearch(rawQuery) {
        const clean = String(rawQuery || '').trim();
        state.searchQuery = clean;
        const reqSeq = ++state.searchRequestSeq;
        if (state.searchAbortCtrl && typeof state.searchAbortCtrl.abort === 'function') {
          try { state.searchAbortCtrl.abort(); } catch (_) {}
          state.searchAbortCtrl = null;
        }
        if (clean.length < 2) {
          state.searchLoading = false;
          state.searchData = { ok: true, daysScanned: 0, qrMatches: [], bookingMatches: [] };
          renderGlobalSearchResults(state.searchData);
          return;
        }
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        state.searchAbortCtrl = ctrl;
        state.searchLoading = true;
        try {
          const fetchOpts = {
            headers: { 'X-TTD-Dashboard-Token': BOOT.token },
            cache: 'no-store',
          };
          if (ctrl) fetchOpts.signal = ctrl.signal;
          const res = await fetch('/dashboard/search?q=' + encodeURIComponent(clean), fetchOpts);
          if (res.status === 401) {
            handleDashboardSessionExpired();
            return;
          }
          if (!res.ok || reqSeq !== state.searchRequestSeq) return;
          const data = await res.json();
          if (reqSeq !== state.searchRequestSeq) return;
          if (data?.ok) {
            state.searchData = data;
            renderGlobalSearchResults(data);
          }
        } catch (_) {
        } finally {
          if (reqSeq === state.searchRequestSeq) {
            state.searchLoading = false;
            if (state.searchAbortCtrl === ctrl) state.searchAbortCtrl = null;
          }
        }
      }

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

      $('searchToggleBtn').addEventListener('click', () => {
        setTogglePanel('searchPanel', 'searchToggleBtn', 'searchOpen', !state.searchOpen, () => {
          const inp = $('globalSearchInput');
          if (inp && typeof inp.focus === 'function') inp.focus();
          renderGlobalSearchResults(state.searchData || { daysScanned: 0, qrMatches: [], bookingMatches: [] });
        });
      });
      $('searchCloseBtn').addEventListener('click', () => {
        setTogglePanel('searchPanel', 'searchToggleBtn', 'searchOpen', false);
      });
      let globalSearchTimer = null;
      $('globalSearchInput').addEventListener('input', (e) => {
        const val = e.target.value || '';
        clearTimeout(globalSearchTimer);
        globalSearchTimer = setTimeout(() => {
          runGlobalCrossDaySearch(val).catch(() => {});
        }, 200);
      });
      $('globalSearchInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          clearTimeout(globalSearchTimer);
          runGlobalCrossDaySearch($('globalSearchInput').value || '').catch(() => {});
        }
      });
      $('globalSearchBtn').addEventListener('click', () => {
        clearTimeout(globalSearchTimer);
        runGlobalCrossDaySearch($('globalSearchInput').value || '').catch(() => {});
      });
      $('statusAutoBtn').addEventListener('click', () => {
        toggleBookingStatusAuto().catch(() => {});
      });
      $('queuePauseBtn').addEventListener('click', () => {
        toggleQueuePause().catch(() => {});
      });
      $('alertsToggleBtn').addEventListener('click', () => {
        toggleSilentAlerts().catch(() => {});
      });
      $('densityToggleBtn').addEventListener('click', () => {
        applyDensityMode(state.density === 'compact' ? 'comfortable' : 'compact');
      });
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

      if (typeof document.addEventListener === 'function') {
        document.addEventListener('keydown', (e) => {
          const key = String(e?.key || '');
          const lower = key.toLowerCase();
          if ((e.metaKey || e.ctrlKey) && lower === 'k') {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            setTogglePanel('searchPanel', 'searchToggleBtn', 'searchOpen', true, () => {
              const inp = $('globalSearchInput');
              if (inp && typeof inp.focus === 'function') inp.focus();
            });
            return;
          }
          const activeTag = String(document.activeElement?.tagName || '').toUpperCase();
          const inInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
          if (key === 'Escape') {
            if (inInput && typeof document.activeElement?.blur === 'function') document.activeElement.blur();
            if (state.searchOpen) { setTogglePanel('searchPanel', 'searchToggleBtn', 'searchOpen', false); return; }
            if (state.rollupOpen) { setTogglePanel('rollupPanel', 'rollupToggleBtn', 'rollupOpen', false); return; }
            if (state.sevaOpen) { setTogglePanel('sevaPanel', 'sevaToggleBtn', 'sevaOpen', false); return; }
            if (state.expandedSeq || state.focusTicketId || state.focusCustomerKey) {
              state.expandedSeq = 0;
              state.focusTicketId = '';
              state.focusCustomerKey = '';
              if (state.snapshot) {
                renderQrTable(state.snapshot);
                renderCsvTable(state.snapshot);
              }
            }
            return;
          }
          if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;
          if (key === '/') {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            const qInp = $('qrSearchInput');
            if (qInp && typeof qInp.focus === 'function') qInp.focus();
          } else if (lower === 'd') {
            applyDensityMode(state.density === 'compact' ? 'comfortable' : 'compact');
          } else if (lower === 't') {
            cycleTheme();
          } else if (lower === 'm') {
            setTogglePanel('rollupPanel', 'rollupToggleBtn', 'rollupOpen', !state.rollupOpen, () => {
              fetchRollup().catch(() => {});
            });
          } else if (lower === 'v') {
            setTogglePanel('sevaPanel', 'sevaToggleBtn', 'sevaOpen', !state.sevaOpen, () => {
              if (state.snapshot) renderSevaAnalyticsPanel(state.snapshot);
            });
          } else if (lower === 'r') {
            toggleQrWaFilter('REPLIED');
          } else if (lower === 'u') {
            toggleQrWaFilter('UNREAD');
          }
        });
      }

      initTheme();
      initDensityMode();
      try {
        state.alertsEnabled = localStorage.getItem('ttd_dash_alerts') === '1' &&
          (typeof Notification === 'undefined' || Notification.permission !== 'denied');
      } catch (_) {}
      syncAlertsButton();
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
