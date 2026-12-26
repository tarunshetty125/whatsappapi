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
  initialAutoSend = false,
} = {}) {
  const safeHost = escapeHtmlText(host);
  const safePort = escapeHtmlText(String(port));
  const safeInitialDate = escapeHtmlText(initialDateStamp || "today");
  const autoOn = Boolean(initialAutoSend);
  const bootConfigJson = escapeInlineScriptJson({
    token: String(dashboardToken || ""),
    initialDate: String(initialDateStamp || ""),
  });

  return `<!doctype html>
<html lang="en" data-theme="dark">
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
        if (saved === 'dark' || saved === 'white') {
          document.documentElement.setAttribute('data-theme', saved);
        } else {
          document.documentElement.setAttribute('data-theme', 'dark');
        }
        if (localStorage.getItem('ttd_dash_sidebar') === 'collapsed') {
          document.documentElement.setAttribute('data-sidebar', 'collapsed');
        }
      } catch (_) {
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    })();
  </script>
  <style>
    :root, html[data-theme="dark"] {
      --bg:#050507;--sidebar:rgba(10,10,12,.58);--panel:rgba(15,15,19,.68);--ed:rgba(28,28,33,.74);--line:rgba(255,255,255,.11);--line2:rgba(255,255,255,.065);--tx:#FAFAFA;--mut:#A1A1AA;--hov:rgba(255,255,255,.055);--acc:#F4F4F5;--acc-soft:rgba(255,255,255,.09);--acc-ink:#09090B;--ok:#34D399;--ok-soft:rgba(52,211,153,.13);--bad:#F87171;--bad-soft:rgba(248,113,113,.13);--wait:#FBBF24;--wait-soft:rgba(251,191,36,.13);--run:#60A5FA;--run-soft:rgba(96,165,250,.13);--k:#C4A7FF;--s:#86EFAC;--f:#7DD3FC;--n:#FCD34D;--tick:#71717A;--flash:rgba(255,255,255,.08);--radius:10px;--shadow:0 1px 2px rgba(0,0,0,.50),0 10px 28px -14px rgba(0,0,0,.75),inset 0 1px 0 rgba(255,255,255,.07);--hdr-bg:rgba(8,8,10,.60);
      color-scheme:dark;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);
    }
    html[data-theme="white"] {
      --bg:#FFFFFF;--sidebar:rgba(255,255,255,.64);--panel:rgba(255,255,255,.78);--ed:rgba(244,245,249,.82);--line:rgba(15,23,42,.09);--line2:rgba(15,23,42,.055);--tx:#0F172A;--mut:#64748B;--hov:rgba(124,58,237,.05);--acc:#5B21B6;--acc-soft:rgba(124,58,237,.09);--acc-ink:#FFFFFF;--ok:#15803D;--ok-soft:rgba(21,128,61,.10);--bad:#DC2626;--bad-soft:rgba(220,38,38,.09);--wait:#B45309;--wait-soft:rgba(217,119,6,.10);--run:#1D4ED8;--run-soft:rgba(29,78,216,.09);--k:#6D28D9;--s:#15803D;--f:#0369A1;--n:#92400E;--tick:#94A3B8;--flash:rgba(124,58,237,.09);--shadow:0 1px 2px rgba(15,23,42,.04),0 8px 24px -12px rgba(79,70,229,.10),inset 0 1px 0 rgba(255,255,255,.92);--hdr-bg:rgba(255,255,255,.66);
      color-scheme:light;
    }
    html { scroll-padding-top:84px; }
    * { box-sizing:border-box; }
    body { margin:0;position:relative;background:var(--bg);color:var(--tx);font:14px/1.5 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-font-smoothing:antialiased; }
    .bg-glow { display:none; }
    html[data-theme="white"] .bg-glow { display:block;position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;background-color:#FFFFFF;background-image:radial-gradient(ellipse 68% 58% at 50% 42%, rgba(139,92,246,0.24) 0%, rgba(139,92,246,0.09) 42%, transparent 74%), radial-gradient(circle at 88% 12%, rgba(56,189,248,0.14) 0%, transparent 46%), radial-gradient(circle at 12% 86%, rgba(167,139,250,0.14) 0%, transparent 50%); }
    html[data-theme="white"] .bg-glow::before { content:"";position:absolute;inset:0;background-image:linear-gradient(to right, rgba(71,85,105,0.19) 1px, transparent 1px), linear-gradient(to bottom, rgba(71,85,105,0.19) 1px, transparent 1px);background-size:32px 32px;-webkit-mask-image:radial-gradient(ellipse 95% 90% at 50% 42%, #000 55%, transparent 100%);mask-image:radial-gradient(ellipse 95% 90% at 50% 42%, #000 55%, transparent 100%); }
    html[data-theme="white"] .sidebar { backdrop-filter:blur(18px) saturate(140%); }
    html[data-theme="white"] .hd { backdrop-filter:blur(16px) saturate(140%); }
    html[data-theme="white"] .box { backdrop-filter:blur(10px); }
    html[data-theme="white"] .kpi { transition:border-color .16s ease,box-shadow .16s ease,transform .16s ease; }
    html[data-theme="white"] .kpi:hover { border-color:rgba(124,58,237,.28);box-shadow:0 2px 6px rgba(15,23,42,.05),0 14px 28px -16px rgba(91,33,182,.18),inset 0 1px 0 rgba(255,255,255,.95);transform:translateY(-1px); }
    html[data-theme="white"] .sb-logo { background:linear-gradient(135deg,#4C1D95 0%,#6D28D9 55%,#7C3AED 100%);color:#FFFFFF;box-shadow:0 4px 12px -4px rgba(109,40,217,.45); }
    html[data-theme="white"] th { background:rgba(248,250,252,.84); }
    html[data-theme="white"] .tw { background:transparent; }
    html[data-theme="white"] #csvTable th:last-child { background:rgba(248,250,252,.96); }
    html[data-theme="white"] #csvTable td:last-child { background:rgba(255,255,255,.96); }
    html[data-theme="dark"] .bg-glow { display:block;position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;background-color:#050507;background-image:radial-gradient(ellipse 72% 52% at 50% 0%, rgba(255,255,255,0.14) 0%, rgba(148,163,184,0.05) 45%, transparent 78%), radial-gradient(circle at 50% 44%, rgba(129,140,248,0.17) 0%, transparent 58%), radial-gradient(circle at 90% 90%, rgba(56,189,248,0.09) 0%, transparent 48%); }
    html[data-theme="dark"] .bg-glow::before { content:"";position:absolute;inset:0;background-image:linear-gradient(to right, rgba(255,255,255,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.16) 1px, transparent 1px);background-size:32px 32px;-webkit-mask-image:radial-gradient(ellipse 96% 92% at 50% 42%, #000 58%, transparent 100%);mask-image:radial-gradient(ellipse 96% 92% at 50% 42%, #000 58%, transparent 100%); }
    html[data-theme="dark"] .sidebar { backdrop-filter:blur(18px) saturate(130%); }
    html[data-theme="dark"] .hd { backdrop-filter:blur(16px) saturate(130%); }
    html[data-theme="dark"] .box { backdrop-filter:blur(12px); }
    html[data-theme="dark"] .kpi { transition:border-color .16s ease,box-shadow .16s ease,transform .16s ease; }
    html[data-theme="dark"] .kpi:hover { border-color:rgba(255,255,255,.22);box-shadow:0 2px 8px rgba(0,0,0,.55),0 14px 30px -16px rgba(129,140,248,.18),inset 0 1px 0 rgba(255,255,255,.12);transform:translateY(-1px); }
    html[data-theme="dark"] .sb-logo { background:linear-gradient(135deg,#FFFFFF 0%,#D4D4D8 60%,#A1A1AA 100%);color:#09090B;box-shadow:0 4px 14px -4px rgba(255,255,255,.20); }
    html[data-theme="dark"] th { background:rgba(20,20,24,.86); }
    html[data-theme="dark"] .tw { background:transparent; }
    html[data-theme="dark"] #csvTable th:last-child { background:rgba(20,20,24,.96); }
    html[data-theme="dark"] #csvTable td:last-child { background:rgba(17,17,20,.96); }
    .mono, .m { font-family:'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    .app-shell { position:relative;z-index:1;display:flex;min-height:100vh;width:100%;min-width:0; }
    .sidebar { width:242px;flex-shrink:0;background:var(--sidebar);border-right:1px solid var(--line);display:flex;flex-direction:column;position:sticky;top:0;height:100vh;overflow-y:auto;overflow-x:hidden;transition:width .18s ease;z-index:45; }
    html[data-sidebar="collapsed"] .sidebar { width:64px; }
    html[data-sidebar="collapsed"] .sb-hide { display:none !important; }
    html[data-sidebar="collapsed"] .sb-brand { justify-content:center;padding:14px 8px; }
    html[data-sidebar="collapsed"] .sb-conn { padding:8px;justify-content:center; }
    html[data-sidebar="collapsed"] .sb-conn-head { justify-content:center; }
    html[data-sidebar="collapsed"] .sb-item { justify-content:center;padding:8px; }
    html[data-sidebar="collapsed"] .sb-foot-btn, html[data-sidebar="collapsed"] .sb-ctrl { justify-content:center;padding:7px 8px; }
    .sb-brand { display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line2);min-height:57px; }
    .sb-brand-left { display:flex;align-items:center;gap:10px;min-width:0; }
    .sb-logo { width:28px;height:28px;border-radius:7px;background:var(--acc);color:var(--acc-ink);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:var(--shadow); }
    .sb-brand-name { font-size:14px;font-weight:600;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .sb-brand-ver { font:500 10.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);background:var(--ed);border:1px solid var(--line);border-radius:999px;padding:1px 7px; }
    .sb-conn-wrap { padding:12px 12px 4px; }
    .sb-conn { display:flex;flex-direction:column;gap:7px;padding:10px 11px;border:1px solid var(--line);border-radius:8px;background:var(--panel);box-shadow:var(--shadow); }
    .sb-conn-head { display:flex;align-items:center;gap:8px;min-width:0; }
    .sb-conn-title { font-size:12.5px;font-weight:600;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1; }
    .sb-conn-meta { display:flex;flex-direction:column;gap:5px;padding-top:6px;border-top:1px solid var(--line2);min-width:0; }
    .sb-conn-metrics { display:flex;align-items:center;justify-content:space-between;gap:6px;font:400 10px/1.25 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap; }
    .sb-conn-metrics > span { white-space:nowrap;flex-shrink:0; }
    .sb-conn-sync { display:flex;align-items:center;gap:6px;font:400 10.5px/1.25 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .sb-conn-sync .dot { width:6px;height:6px;flex-shrink:0; }
    .sb-nav { padding:8px 10px;flex:1;display:flex;flex-direction:column;gap:14px; }
    .sb-group-lbl { font:500 11px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut);padding:4px 8px 2px;letter-spacing:.01em; }
    .sb-menu { display:flex;flex-direction:column;gap:2px; }
    .sb-item { all:unset;box-sizing:border-box;cursor:pointer;width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:7px;font-size:13px;font-weight:500;color:var(--mut);transition:background-color .14s,color .14s;white-space:nowrap; }
    .sb-item:hover { background:var(--ed);color:var(--tx); }
    .sb-item.is-active { background:var(--acc-soft);color:var(--tx);font-weight:600; }
    html[data-theme="white"] .sb-item.is-active { background:var(--acc-soft);color:var(--acc);font-weight:600; }
    .sb-item-left { display:flex;align-items:center;gap:9px;min-width:0; }
    .sb-item-left svg { width:16px;height:16px;flex-shrink:0;opacity:.85; }
    .sb-item.is-active .sb-item-left svg { opacity:1; }
    .sb-badge { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;padding:1px 6px;border-radius:999px;background:var(--ed);border:1px solid var(--line);color:var(--mut); }
    .sb-item.is-active .sb-badge { background:var(--panel);color:var(--tx); }
    .sb-foot { padding:10px;border-top:1px solid var(--line2);display:flex;flex-direction:column;gap:3px; }
    .sb-foot-btn { all:unset;box-sizing:border-box;cursor:pointer;width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:7px;font-size:12.5px;font-weight:500;color:var(--mut);transition:background-color .14s,color .14s; }
    .sb-foot-btn:hover { background:var(--ed);color:var(--tx); }
    .sb-foot-btn.is-active { color:var(--tx);background:var(--acc-soft); }
    .sb-foot-left { display:flex;align-items:center;gap:9px; }
    .sb-foot-left svg, .sb-ctrl svg { width:15px;height:15px;flex-shrink:0;opacity:.85; }
    .sb-ctrl { cursor:pointer;width:100%;display:flex;align-items:center;gap:9px;padding:6px 10px;border-radius:7px;color:var(--mut);transition:background-color .14s,color .14s; }
    .sb-ctrl:hover { background:var(--ed);color:var(--tx); }
    .sb-ctrl:has(> .is-active) { background:var(--acc-soft);color:var(--tx);font-weight:600; }
    html[data-theme="white"] .sb-ctrl:has(> .is-active) { background:var(--acc-soft);color:var(--acc);font-weight:600; }
    .sb-ctrl:has(> .is-active) svg { opacity:1;color:var(--acc); }
    .sb-ctrl-btn { all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-width:0;text-align:left;font-size:12.5px;font-weight:500;color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .sidebar-inset { flex:1;min-width:0;display:flex;flex-direction:column; }
    .hd { position:sticky;top:0;z-index:40;background:var(--hdr-bg);backdrop-filter:blur(12px);border-bottom:1px solid var(--line); }
    .hd-inner { width:100%;max-width:1440px;margin:0 auto;display:flex;flex-direction:column;gap:8px;padding:10px 24px; }
    .hd-top { display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;width:100%; }
    .hd-left { display:flex;align-items:center;gap:10px;min-width:0; }
    .hd-bc { display:flex;align-items:center;gap:6px;font-size:12px;color:var(--mut);margin-bottom:2px; }
    .hd-bc b { color:var(--tx);font-weight:500; }
    .hd-top-right { display:flex;align-items:center;justify-content:flex-end;gap:6px;flex:0 1 auto;min-width:0; }
    .hd-telemetry { display:flex;gap:5px;flex-wrap:wrap;align-items:center;justify-content:flex-end;min-width:0; }
    .hd-bar { display:flex;justify-content:space-between;align-items:center;gap:8px 12px;flex-wrap:wrap;width:100%;padding-top:8px;border-top:1px solid var(--line2); }
    .hd-group { display:flex;gap:6px;flex-wrap:wrap;align-items:center; }
    .hd-sep { width:1px;height:16px;background:var(--line);margin:0 2px; }
    .icon-btn { cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:1px solid var(--line);border-radius:7px;background:var(--panel);color:var(--mut);transition:background-color .14s,color .14s;flex-shrink:0; }
    .icon-btn:hover { background:var(--ed);color:var(--tx); }
    .icon-btn svg { width:16px;height:16px; }
    h1 { margin:0;font-size:17px;font-weight:600;letter-spacing:-.02em;line-height:1.25; }
    .sub { color:var(--mut);font-size:12px; }
    .wrap { width:100%;max-width:1440px;margin:0 auto;padding:20px 24px 44px;display:flex;flex-direction:column;gap:20px; }
    .box { position:relative;border:1px solid var(--line);border-radius:var(--radius);background:var(--panel);box-shadow:var(--shadow); }
    .chips { display:flex;gap:8px;flex-wrap:wrap;align-items:center; }
    .chip { display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px;border:1px solid var(--line);border-radius:999px;font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx);background:var(--panel);white-space:nowrap; }
    .dot { width:7px;height:7px;border-radius:50%;background:var(--ok);animation:pulse 2s infinite;flex-shrink:0; }
    .dot.warn { background:var(--wait); }
    .dot.err { background:var(--bad);animation:none; }
    .dot.info { background:var(--run); }
    @keyframes pulse { 50% { opacity:.35; } }
    button { font:inherit;color:inherit; }
    .btn { cursor:pointer;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border:1px solid var(--line);border-radius:7px;background:var(--panel);font:500 12px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;white-space:nowrap;box-shadow:0 1px 1px rgba(0,0,0,.04);transition:background-color .14s,border-color .14s,color .14s; }
    .btn:hover { background:var(--ed);border-color:var(--tick); }
    .btn.pri { background:var(--acc);border:1px solid var(--acc);color:var(--acc-ink);font-weight:600; }
    .btn.pri:hover { color:var(--acc-ink);filter:brightness(1.06); }
    .btn.is-sm { height:26px;padding:0 9px;font-size:11.5px;border-radius:6px; }
    .btn.is-active { border-color:var(--acc);background:var(--acc-soft);color:var(--tx); }
    .btn.theme-btn { gap:8px;flex-shrink:0;height:30px;padding:3px 11px 3px 4px;border-radius:999px;background:var(--panel);border:1px solid var(--line);font:500 11.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.06);transition:background-color .15s,border-color .15s,transform .1s; }
    .btn.theme-btn:hover { background:var(--ed);border-color:var(--tick); }
    .btn.theme-btn:active { transform:scale(.97); }
    .theme-orb { position:relative;width:22px;height:22px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;background:var(--ed);border:1px solid var(--line);transition:background-color .2s,border-color .2s,color .2s; }
    .theme-ico { position:absolute;width:13px;height:13px;opacity:0;transform:scale(.6) rotate(-25deg);transition:opacity .18s ease,transform .18s ease; }
    html[data-theme="dark"] .theme-orb { background:#27272A;border-color:rgba(255,255,255,.22);color:#FAFAFA; }
    html[data-theme="dark"] .theme-ico.is-dark { opacity:1;transform:scale(1) rotate(0deg); }
    html[data-theme="white"] .theme-orb { background:rgba(124,58,237,.10);border-color:rgba(124,58,237,.35);color:#6D28D9; }
    html[data-theme="white"] .theme-ico.is-white { opacity:1;transform:scale(1) rotate(0deg); }
    .theme-pips { display:inline-flex;align-items:center;gap:3px;margin-left:1px; }
    .theme-pips i { display:block;width:4px;height:4px;border-radius:999px;background:var(--line);transition:background-color .15s,transform .15s; }
    html[data-theme="dark"] .theme-pips i.is-dark { background:#FAFAFA;transform:scale(1.25); }
    html[data-theme="white"] .theme-pips i.is-white { background:#6D28D9;transform:scale(1.25); }
    :focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .kpis { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:0; }
    @media (min-width:1620px) { .kpis { grid-template-columns:repeat(6,minmax(0,1fr));gap:12px; } }
    @media (max-width:960px) { .kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media (max-width:600px) { .kpis { grid-template-columns:1fr; } }
    .kpi { padding:14px 15px 12px;display:flex;flex-direction:column;gap:7px;transition:border-color .15s,transform .15s;min-width:0; }
    .kpi:hover { border-color:var(--tick); }
    .kpi-top { display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0; }
    .kpi-stat { display:flex;align-items:center;gap:9px;min-width:0; }
    .kpi-ico { width:30px;height:30px;border-radius:7px;background:var(--acc-soft);color:var(--acc);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0; }
    .kpi-ico.is-ok { background:var(--ok-soft);color:var(--ok); }
    .kpi-ico.is-bad { background:var(--bad-soft);color:var(--bad); }
    .kpi-ico.is-wait { background:var(--wait-soft);color:var(--wait); }
    .kpi-ico.is-run { background:var(--run-soft);color:var(--run); }
    .kpi-ico svg { width:15px;height:15px; }
    .kl { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);display:flex;align-items:center;gap:6px; }
    .kpi-title { font-size:13px;font-weight:600;color:var(--tx);line-height:1.25; }
    .kv { font:600 24px/1.1 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;letter-spacing:-.03em;font-variant-numeric:tabular-nums;white-space:nowrap; }
    .kc { font:400 11.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .kpi-bar { height:5px;border-radius:999px;background:var(--ed);overflow:hidden;margin-top:2px; }
    .kpi-bar > i { display:block;height:100%;width:0%;border-radius:999px;background:var(--acc);transition:width .25s ease; }
    .kpi-bar.is-ok > i { background:var(--ok); }
    .kpi-bar.is-bad > i { background:var(--bad); }
    .kpi-bar.is-wait > i { background:var(--wait); }
    .kpi-bar.is-run > i { background:var(--run); }
    .panel { margin-top:0;overflow:hidden; }
    .ph { display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--line2); }
    .ph h2 { margin:0;font:600 15px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;letter-spacing:-.01em;display:flex;align-items:center;gap:8px;flex-wrap:wrap; }
    .tag { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut);border:1px solid var(--line);background:var(--ed);border-radius:6px;padding:2px 7px;white-space:nowrap;flex-shrink:0; }
    .tools { display:flex;gap:7px;flex-wrap:wrap;align-items:center;max-width:100%; }
    .seg { display:inline-flex;background:var(--ed);border:1px solid var(--line);border-radius:7px;padding:2px;gap:2px;overflow-x:auto;max-width:100%;scrollbar-width:none; }
    .seg::-webkit-scrollbar { display:none; }
    .seg button { all:unset;box-sizing:border-box;cursor:pointer;height:25px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;font:500 11.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut);border-radius:5px;white-space:nowrap;flex-shrink:0;transition:background-color .12s,color .12s; }
    .seg button:hover { color:var(--tx); }
    .seg button:focus-visible { outline:2px solid var(--acc);outline-offset:-1px; }
    .seg button[aria-pressed="true"] { background:var(--panel);color:var(--tx);box-shadow:0 1px 2px rgba(0,0,0,.14); }
    .seg i { font-style:normal;font:500 10.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .seg.is-sm button { height:22px;padding:0 8px;font-size:11px; }
    .fbar { display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:8px 18px;border-bottom:1px solid var(--line2);background:var(--panel); }
    .fbar[hidden] { display:none !important; }
    .fbar-group { display:inline-flex;flex-wrap:nowrap;align-items:center;gap:6px;flex:0 1 auto;min-width:0;max-width:100%; }
    .fbar-lbl { font:500 11.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut);white-space:nowrap;flex-shrink:0; }
    input.in, select.in { height:30px;border:1px solid var(--line);border-radius:7px;background:var(--panel);color:var(--tx);padding:0 10px;font:400 12px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    input.in { min-width:170px;width:230px; }
    select.in { cursor:pointer; }
    input.in::placeholder { color:var(--mut); }
    .ed { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:var(--ed);border-bottom:1px solid var(--line2);font:400 12px/1.5 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;padding:8px 18px;color:var(--mut); }
    .ed-group { display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0; }
    .ed-sep { opacity:.55; }
    .ed-key { color:var(--mut); }
    .ed-val { color:var(--tx);font-weight:500; }
    .ed-acc { color:var(--acc);font-weight:600; }
    .ed-search { color:var(--s);font-weight:500; }
    .tw { margin:0;border:0;overflow-x:auto;max-height:460px;overflow-y:auto;background:var(--panel);transition:max-height .18s ease; }
    .tw.is-tall { max-height:82vh; }
    table { width:100%;border-collapse:collapse;table-layout:auto; }
    th { position:sticky;top:0;z-index:2;background:var(--ed);text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);border-right:1px solid var(--line2);white-space:nowrap;font:500 11.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut);user-select:none; }
    th.is-sortable { cursor:pointer; }
    th.is-sortable:hover { color:var(--tx); }
    th.is-sortable::after { content:" ↕";opacity:.3;font-size:10px; }
    th.is-sortable[data-sort-dir="desc"]::after { content:" ▼";opacity:1;color:var(--acc);font-size:10px; }
    th.is-sortable[data-sort-dir="asc"]::after { content:" ▲";opacity:1;color:var(--acc);font-size:10px; }
    th small { display:inline-block;margin-left:4px;font-weight:400;font-size:10px;opacity:.65;font-family:'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace; }
    td { padding:9px 10px;min-height:42px;border-bottom:1px solid var(--line2);border-right:1px solid var(--line2);font:400 11.5px/1.4 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;vertical-align:middle;white-space:nowrap; }
    th:last-child, td:last-child { border-right:0; }
    #csvTable th { padding:9px 10px; }
    #csvTable td { padding:9px 10px;font-size:11.5px; }
    #csvTable th:last-child, #csvTable td:last-child { position:sticky;right:0;z-index:1;background:var(--panel);box-shadow:-1px 0 0 var(--line2); }
    #csvTable th:last-child { z-index:3;background:var(--ed); }
    #csvTable tbody tr:hover td:last-child { background:var(--hov); }
    #csvTable tbody tr.row-linked td:last-child { background:var(--ed); }
    tbody tr:hover td { background:var(--hov); }
    tbody tr:last-child td { border-bottom:0; }
    tbody tr.is-row-ok td:first-child { box-shadow:inset 3px 0 0 var(--ok); }
    tbody tr.is-row-bad td:first-child { box-shadow:inset 3px 0 0 var(--bad); }
    tbody tr.is-row-warn td:first-child { box-shadow:inset 3px 0 0 var(--wait); }
    tbody tr.is-row-run td:first-child { box-shadow:inset 3px 0 0 var(--run); }
    tbody tr.is-flash td { animation:rowFlash 900ms ease-out; }
    tbody tr.row-linked td { background:var(--flash); }
    @keyframes rowFlash { 0% { background:var(--flash); } 100% { background:transparent; } }
    .r { text-align:right; }
    .mu { color:var(--mut); }
    .wrap-cell { max-width:165px;white-space:normal;word-break:normal;overflow-wrap:break-word; }
    .svc-cell { min-width:145px;max-width:240px;white-space:normal;word-break:normal;overflow-wrap:break-word;font-family:'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .svc-top { display:flex;align-items:center;gap:6px;flex-wrap:wrap;line-height:1.35;font-weight:500; }
    .svc-code { display:inline-block;padding:1px 6px;border-radius:5px;background:var(--acc-soft);font:600 10px/1.45 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:.03em;color:var(--acc);white-space:nowrap;flex-shrink:0; }
    .svc-sub { margin-top:2px;font-size:11.5px;color:var(--mut);line-height:1.3; }
    [hidden] { display:none !important; }
    section[hidden] { display:none !important; }
    .qr-link-wrap { display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:16px 18px; }
    .qr-svg-box { background:#fff;padding:10px;border:1px dashed var(--line);border-radius:8px;display:inline-flex;flex-shrink:0;line-height:0; }
    .qr-link-meta { display:flex;flex-direction:column;gap:5px;min-width:220px; }
    .qr-link-title { font:600 14px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .qr-link-sub { font:400 12.5px/1.5 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut); }
    .qr-link-sub.bad { color:var(--bad);font-weight:500; }
    .pill { display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border-radius:6px;background:var(--ed);font:500 11.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .pill.ok { background:var(--ok-soft); }
    .pill.bad { background:var(--bad-soft); }
    .pill.wait { background:var(--wait-soft); }
    .pill.runc { background:var(--run-soft); }
    .pill::before { content:"";width:6px;height:6px;border-radius:50%;background:currentColor;flex-shrink:0; }
    .pill.is-live::before { animation:pulse 1.4s infinite; }
    .cell-btn { all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:5px;border-bottom:1px solid transparent;color:inherit;font:inherit;line-height:inherit;padding:1px 3px;border-radius:4px;transition:background-color .12s,color .12s; }
    .cell-btn:hover { color:var(--acc);background:var(--acc-soft); }
    .cell-btn:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .cell-btn.is-pinned { color:var(--acc);background:var(--acc-soft);font-weight:600; }
    .mini-tag { display:inline-block;margin-left:5px;padding:1px 6px;border-radius:5px;background:var(--ed);font-size:10.5px;line-height:1.45;vertical-align:middle;font-weight:500; }
    .mini-tag.ok { color:var(--ok);background:var(--ok-soft); }
    .mini-tag.bad { color:var(--bad);background:var(--bad-soft); }
    .mini-tag.wait { color:var(--wait);background:var(--wait-soft); }
    .mini-tag.runc { color:var(--run);background:var(--run-soft); }
    .mini-tag.mu { color:var(--mut); }
    .mini-btn { all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border:1px solid var(--acc);border-radius:6px;background:var(--acc-soft);color:var(--acc);font:500 11px/1.35 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;white-space:nowrap;transition:filter .15s,background .15s; }
    .mini-btn:hover:not(:disabled) { filter:brightness(1.08); }
    .mini-btn:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .mini-btn:disabled { opacity:.55;cursor:wait; }
    .mini-btn.is-retry { border-color:var(--wait);color:var(--wait);background:var(--wait-soft); }
    .mini-tag + .cell-btn, .mini-tag + .mini-btn, .mini-btn + .mini-tag { margin-left:6px; }
    .tr-stack { display:flex;flex-direction:column;align-items:flex-end;gap:4px; }
    .tr-meta, .tr-outcome { display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px; }
    .tr-meta:empty, .tr-outcome:empty { display:none; }
    .tag.bad { color:var(--bad);background:var(--bad-soft);border-color:transparent; }
    .tag.ok { color:var(--ok);background:var(--ok-soft);border-color:transparent; }
    .tag.wait { color:var(--wait);background:var(--wait-soft);border-color:transparent; }
    .urgent-panel { border-color:rgba(248,113,113,.45); }
    .urgent-panel .ph { background:var(--bad-soft);border-bottom-color:rgba(248,113,113,.22); }
    .urgent-list { display:flex;flex-wrap:wrap;gap:8px;padding:12px 18px; }
    .urgent-item { all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 11px;border:1px solid rgba(251,191,36,.45);border-radius:8px;background:var(--panel);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx);box-shadow:var(--shadow);transition:border-color .14s,background .14s; }
    .urgent-item.is-bad { border-color:rgba(248,113,113,.55); }
    .urgent-item:hover { border-color:var(--acc);background:var(--hov); }
    .urgent-item:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .focus-banner { display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:9px 18px;border-bottom:1px solid var(--line2);background:var(--hov);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--tx); }
    .focus-banner-meta { display:flex;align-items:center;flex-wrap:wrap;gap:8px; }
    .wa-tags { display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px; }
    .wa-chip { display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border:1px solid transparent;border-radius:6px;font:500 11px/1.35 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;white-space:nowrap; }
    button.wa-chip { cursor:pointer; }
    button.wa-chip:hover { filter:brightness(1.08); }
    button.wa-chip:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    .wa-chip.is-active { box-shadow:0 0 0 2px var(--bg),0 0 0 3px var(--acc) !important;font-weight:600; }
    .wa-chip.is-read { color:var(--ok);background:var(--ok-soft); }
    .wa-chip.is-delivered { color:var(--run);background:var(--run-soft); }
    .wa-chip.is-server { color:var(--wait);background:var(--wait-soft); }
    .wa-chip.is-replied { color:var(--ok);background:var(--ok-soft); }
    .wa-chip.is-failed { color:var(--bad);background:var(--bad-soft); }
    .wa-chip.is-pending { color:var(--k);background:rgba(196,167,255,.12); }
    .wa-chip.is-awaiting { color:var(--mut);border:1px solid var(--line);background:var(--ed); }
    .btn.is-warn { border-color:var(--wait);color:var(--wait);background:var(--wait-soft); }
    #telemetryChip { font-size:10px; }
    .seq-btn { background:none;border:1px solid transparent;border-radius:6px;color:inherit;font:inherit;padding:2px 6px;cursor:pointer;display:inline-flex;align-items:center;gap:4px; }
    .seq-btn:hover, .seq-btn.is-open { border-color:var(--line);color:var(--tx);background:var(--ed); }
    .seq-btn:focus-visible { outline:2px solid var(--acc);outline-offset:2px; }
    tr.timeline-row td { padding:12px 18px;background:var(--ed);border-bottom:1px solid var(--line); }
    .tl-wrap { display:flex;flex-direction:column;gap:8px; }
    .tl-meta { display:flex;flex-wrap:wrap;gap:10px;align-items:center;font:400 11.5px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    .tl-steps { display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px; }
    .tl-step { padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);font:400 11.5px/1.35 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .tl-step.is-done { border-color:rgba(52,211,153,.45); }
    .tl-step.is-bad { border-color:rgba(248,113,113,.50); }
    .tl-step.is-wait { border-color:rgba(251,191,36,.45); }
    .tl-k { font:500 10px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;text-transform:uppercase;letter-spacing:.04em;color:var(--mut);margin-bottom:3px; }
    .tl-v { font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .chart-box { position:relative;padding:14px 18px 10px;border-bottom:1px solid var(--line2);background:var(--panel); }
    .chart-head { display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;font:500 12px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut); }
    .chart-legend { display:inline-flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:11.5px; }
    .legend-dot { display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:middle; }
    .chart-svg { width:100%;height:185px;display:block;overflow:visible; }
    .chart-bar-hit { cursor:pointer; }
    .chart-bar-hit:hover rect { opacity:.86; }
    .chart-tooltip { position:absolute;top:40px;right:20px;z-index:5;padding:9px 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel);box-shadow:0 8px 24px rgba(0,0,0,.22);font:400 11.5px/1.45 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;pointer-events:none;min-width:190px; }
    .chart-tooltip[hidden] { display:none !important; }
    .funnel-box { padding:14px 18px;border-bottom:1px solid var(--line2);background:var(--panel); }
    .funnel-head { display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;font:500 12px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut); }
    .funnel-grid { display:grid;grid-template-columns:repeat(5,minmax(125px,1fr));gap:10px; }
    .funnel-step { padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--ed);font:400 12px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .funnel-lbl { font-size:11px;font-weight:500;color:var(--mut); }
    .funnel-num { font:600 20px/1.2 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;margin-top:3px;font-variant-numeric:tabular-nums; }
    .funnel-sub { font-size:11px;color:var(--mut);margin-top:2px; }
    .funnel-bar { height:5px;border-radius:999px;background:var(--line);margin-top:8px;overflow:hidden; }
    .funnel-bar > i { display:block;height:100%;background:var(--acc);border-radius:999px; }
    .rev-track { display:inline-block;width:82px;height:6px;border-radius:999px;background:var(--ed);vertical-align:middle;margin-right:8px;overflow:hidden; }
    .rev-track > i { display:block;height:100%;background:var(--ok);border-radius:999px; }
    .search-split { display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:14px 18px; }
    .search-col { min-width:0; }
    .search-col h3 { margin:0 0 8px;font:600 12px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--mut);display:flex;align-items:center;gap:6px; }
    .search-list { display:flex;flex-direction:column;gap:6px;max-height:320px;overflow:auto; }
    .search-hit { width:100%;text-align:left;padding:9px 11px;border:1px solid var(--line);border-radius:8px;background:var(--ed);color:inherit;font:400 12px/1.4 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;cursor:pointer;display:flex;flex-direction:column;gap:3px; }
    .search-hit:hover { border-color:var(--acc);background:var(--hov); }
    .search-hit-top { display:flex;justify-content:space-between;gap:8px;font-weight:600; }
    .search-hit-sub { color:var(--mut);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .toast-host { position:fixed;bottom:18px;right:18px;z-index:80;display:flex;flex-direction:column;gap:8px;max-width:340px;pointer-events:none; }
    .toast { pointer-events:auto;display:flex;align-items:center;gap:9px;padding:10px 14px;border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--tx);box-shadow:0 10px 28px rgba(0,0,0,.28);font:500 12.5px 'Geist',-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
    .toast.ok { border-color:rgba(52,211,153,.45); }
    .toast.bad { border-color:rgba(248,113,113,.50); }
    .toast.wait { border-color:rgba(251,191,36,.45); }
    .modal-backdrop { position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px; }
    .modal-backdrop[hidden] { display:none !important; }
    .modal-card { width:100%;max-width:480px;background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:0 20px 50px rgba(0,0,0,.45);overflow:hidden; }
    .sc-grid { display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:14px 18px; }
    .sc-item { display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:7px;background:var(--ed);font-size:12.5px; }
    .sc-kbd { font:500 11px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;padding:2px 7px;border:1px solid var(--line);border-radius:5px;background:var(--panel);color:var(--tx); }
    html[data-density="compact"] .wrap { padding:12px 16px 28px;gap:12px; }
    html[data-density="compact"] .hd { padding:0; }
    html[data-density="compact"] .hd-inner { padding:8px 16px;gap:6px; }
    html[data-density="compact"] .hd-bar { padding-top:6px; }
    html[data-density="compact"] .kpi { padding:11px 14px;gap:5px; }
    html[data-density="compact"] .kv { font-size:22px; }
    html[data-density="compact"] .ph { padding:10px 14px; }
    html[data-density="compact"] .fbar, html[data-density="compact"] .ed { padding:6px 14px; }
    html[data-density="compact"] th { padding:7px 9px;font-size:11px; }
    html[data-density="compact"] td { padding:6px 9px;font-size:11.5px; }
    html[data-density="compact"] .pf { padding:8px 14px;font-size:11px; }
    tr.is-jump { cursor:pointer; }
    .ok { color:var(--ok); } .bad { color:var(--bad); } .wait { color:var(--wait); } .runc { color:var(--run); }
    .empty { text-align:center;color:var(--mut);height:92px; }
    .pf { display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 18px;border-top:1px solid var(--line2);font:400 12px 'Geist Mono',ui-monospace,'SF Mono',Menlo,monospace;color:var(--mut); }
    @media (prefers-reduced-motion:reduce) { .dot, .pill.is-live::before { animation:none; } }
    @media (max-width:1100px) {
      .sidebar { width:64px; }
      .sb-hide { display:none !important; }
      .sb-brand { justify-content:center;padding:12px 8px; }
      .sb-conn { padding:8px;justify-content:center; }
      .sb-item, .sb-foot-btn, .sb-ctrl { justify-content:center;padding:8px; }
      .wrap { padding:14px 14px 28px;gap:14px; }
      .hd { padding:0; }
      .hd-inner { padding:10px 14px; }
      .hd-top-right { flex:1 1 100%;justify-content:space-between; }
      .hd-telemetry { justify-content:flex-start;flex:1 1 auto; }
      .hd-sep { display:none; }
      .ph { padding:11px 14px; }
      .urgent-list { padding:10px 14px; }
      .focus-banner { padding:8px 14px; }
      .fbar { padding:8px 14px; }
      .tools { flex:1 1 100%; }
      input.in { flex:1 1 180px;min-width:150px; }
      .ed { padding:8px 14px;font-size:11.5px; }
      th { padding:8px 9px;font-size:11px; }
      td { padding:8px 9px;font-size:11.5px; }
      .wrap-cell { max-width:170px; }
      .svc-cell { min-width:125px;max-width:185px; }
      .funnel-grid { grid-template-columns:repeat(2,minmax(120px,1fr)); }
      .search-split, .sc-grid { grid-template-columns:1fr; }
      .chart-box, .funnel-box, .search-split { padding:12px 14px; }
      .pf { padding:10px 14px;font-size:11px; }
    }
    @media (max-width:680px) {
      .sidebar { display:none; }
      .wrap { padding:12px 10px 28px; }
      input.in { min-width:0;width:100%; }
      .kv { font-size:24px; }
    }
  </style>
</head>
<body>
  <div class="bg-glow" aria-hidden="true"></div>
  <div class="app-shell">
    <aside class="sidebar" id="appSidebar" aria-label="Dashboard navigation">
      <div class="sb-brand">
        <div class="sb-brand-left">
          <span class="sb-logo" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
          </span>
          <span class="sb-brand-name sb-hide">TTD Bridge</span>
        </div>
        <span class="sb-brand-ver sb-hide">Admin</span>
      </div>
      <div class="sb-conn-wrap">
        <div class="sb-conn" id="sbConnCard" title="WhatsApp bridge socket status">
          <div class="sb-conn-head">
            <span id="sbWaDot" class="dot warn"></span>
            <div id="sbWaTitle" class="sb-conn-title sb-hide">WhatsApp: Checking</div>
          </div>
          <div class="sb-conn-meta sb-hide">
            <div id="telemetryChip" class="sb-conn-metrics" title="Bridge uptime, media connection warmth, reconnects &amp; dispatch jitter"><span>up 0m</span><span>media:cold</span><span>recon:0</span></div>
            <div class="sb-conn-sync"><span id="streamDot" class="dot info"></span><span id="streamText">auto-sync: connecting</span></div>
          </div>
        </div>
      </div>
      <nav class="sb-nav">
        <div>
          <div class="sb-group-lbl sb-hide">Monitoring</div>
          <div class="sb-menu">
            <button type="button" class="sb-item is-active" id="navOverviewBtn" title="Show Queue + Daily Bookings overview">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg><span class="sb-hide">Overview</span></span>
            </button>
            <button type="button" class="sb-item" id="navQueueBtn" title="Focus Live QR Dispatch Queue">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg><span class="sb-hide">QR Queue</span></span>
              <span class="sb-badge sb-hide" id="sbQueueBadge">0</span>
            </button>
            <button type="button" class="sb-item" id="navCsvBtn" title="Focus Daily Bookings CSV">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/></svg><span class="sb-hide">Bookings CSV</span></span>
              <span class="sb-badge sb-hide" id="sbCsvBadge">0</span>
            </button>
            <button type="button" class="sb-item" id="navCardsBtn" title="Focus Sent Booking Cards">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="14" x="3" y="5" rx="2"/><path d="m9 12 2 2 4-4"/></svg><span class="sb-hide">Booking Cards</span></span>
              <span class="sb-badge sb-hide" id="sbCardsBadge">0</span>
            </button>
            <button type="button" class="sb-item" id="navFreeBtn" title="Focus Isolated Free Sevas Cards">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4"/><path d="M12 18v4"/><path d="m4.93 4.93 2.83 2.83"/><path d="m16.24 16.24 2.83 2.83"/><path d="M2 12h4"/><path d="M18 12h4"/><path d="m4.93 19.07 2.83-2.83"/><path d="m16.24 7.76 2.83-2.83"/></svg><span class="sb-hide">Free Sevas</span></span>
              <span class="sb-badge sb-hide" id="sbFreeBadge">0</span>
            </button>
          </div>
        </div>
        <div>
          <div class="sb-group-lbl sb-hide">Analytics &amp; Tools</div>
          <div class="sb-menu">
            <button type="button" class="sb-item" id="sevaToggleBtn" aria-pressed="false" title="Toggle Per-Seva &amp; Funnel breakdown (shortcut: V)">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg><span class="sb-hide">seva breakdown</span></span>
              <span class="sb-badge sb-hide">V</span>
            </button>
            <button type="button" class="sb-item" id="rollupToggleBtn" aria-pressed="false" title="Toggle Multi-day 14-day Summary Rollup (shortcut: M)">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg><span class="sb-hide">summary: multi-day</span></span>
              <span class="sb-badge sb-hide">M</span>
            </button>
            <button type="button" class="sb-item" id="searchToggleBtn" aria-pressed="false" title="Search across all saved days (Cmd/Ctrl+K)">
              <span class="sb-item-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg><span class="sb-hide">search</span></span>
              <span class="sb-badge sb-hide">⌘K</span>
            </button>
            <div class="sb-ctrl" title="Copy daily EOD WhatsApp-safe summary">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>
              <button class="sb-ctrl-btn sb-hide" id="copyEodBtn" type="button" title="Copy daily EOD WhatsApp-safe summary">copy EOD</button>
            </div>
          </div>
        </div>
      </nav>
      <div class="sb-foot">
        <div class="sb-group-lbl sb-hide">Controls</div>
        <div class="sb-ctrl" title="Automatically send settled booking outcomes over WhatsApp">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
          <button class="sb-ctrl-btn sb-hide${autoOn ? " is-active" : ""}" id="statusAutoBtn" type="button" aria-pressed="${autoOn ? "true" : "false"}" title="Automatically send settled booking outcomes over WhatsApp">status auto: ${autoOn ? "on" : "off"}</button>
        </div>
        <div class="sb-ctrl" title="Silent desktop alerts when dashboard tab is in background">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
          <button class="sb-ctrl-btn sb-hide" id="alertsToggleBtn" type="button" aria-pressed="false" title="Silent desktop alerts when dashboard tab is in background">alerts: off</button>
        </div>
        <div class="sb-ctrl" title="Toggle compact row spacing (shortcut: D)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" x2="21" y1="6" y2="6"/><line x1="3" x2="21" y1="12" y2="12"/><line x1="3" x2="21" y1="18" y2="18"/></svg>
          <button class="sb-ctrl-btn sb-hide" id="densityToggleBtn" type="button" aria-pressed="false" title="Toggle compact row spacing (shortcut: D)">compact</button>
        </div>
        <button type="button" class="sb-foot-btn" id="sbSoundBtn" aria-pressed="false" title="Play audio chime on critical expiring/failed alerts">
          <span class="sb-foot-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg><span class="sb-hide" id="sbSoundLabel">sound: off</span></span>
        </button>
        <button type="button" class="sb-foot-btn" id="shortcutsBtn" title="Keyboard shortcuts reference (?)">
          <span class="sb-foot-left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.001"/><path d="M10 8h.001"/><path d="M14 8h.001"/><path d="M18 8h.001"/><path d="M8 12h.001"/><path d="M12 12h.001"/><path d="M16 12h.001"/><path d="M7 16h10"/></svg><span class="sb-hide">Shortcuts</span></span>
          <span class="sb-badge sb-hide">?</span>
        </button>
      </div>
    </aside>

    <div class="sidebar-inset">
      <header class="hd">
        <div class="hd-inner">
        <div class="hd-top">
          <div class="hd-left">
            <button type="button" class="icon-btn" id="sidebarToggleBtn" aria-label="Toggle sidebar navigation" title="Collapse / expand sidebar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/></svg>
            </button>
            <span class="hd-sep" aria-hidden="true"></span>
            <div>
              <div class="hd-bc"><span>Dashboard</span><span>›</span><span>TTD Monitor</span><span>›</span><b id="breadcrumbView">Overview</b></div>
              <h1>TTD WhatsApp &amp; Booking Monitor</h1>
            </div>
          </div>
          <div class="hd-top-right">
            <button class="btn theme-btn" id="themeToggleBtn" type="button" data-theme-current="dark" aria-label="Switch dashboard theme (current: dark, next: white)" title="Theme: dark — click for white (dark · white, shortcut: T)"><span class="theme-orb" aria-hidden="true"><svg class="theme-ico is-dark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9"/><path d="M20 3v4"/><path d="M22 5h-4"/></svg><svg class="theme-ico is-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg></span><span id="themeToggleLabel">theme: dark</span><span class="theme-pips" aria-hidden="true"><i class="is-dark"></i><i class="is-white"></i></span></button>
          </div>
        </div>
        <div class="hd-bar">
          <div class="hd-group">
            <div class="seg" id="logDateSeg" role="group" aria-label="Switch log date"></div>
          </div>
          <div class="hd-group">
            <div class="seg" id="viewModeSeg" role="group" aria-label="Workspace view mode">
              <button type="button" data-view-mode="all" aria-pressed="true">all</button>
              <button type="button" data-view-mode="queue" aria-pressed="false">queue</button>
              <button type="button" data-view-mode="bookings" aria-pressed="false">bookings</button>
            </div>
            <button class="btn is-warn is-sm" id="resetAllFiltersBtn" type="button" hidden title="Clear all active table, date, service, WA, and focus filters">reset filters</button>
          </div>
        </div>
        </div>
      </header>

      <main class="wrap">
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
              <button class="btn is-sm" id="urgentFilterFailedBtn" type="button" hidden>show failed</button>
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
          <div class="box kpi">
            <div class="kpi-top">
              <div class="kpi-stat">
                <span class="kpi-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg></span>
                <div id="kpiQueue" class="kv">0</div>
              </div>
              <span class="tag">QR · 01</span>
            </div>
            <div>
              <div class="kpi-title">Active Queue</div>
              <div id="kpiQueueSub" class="kc">idle · max 20</div>
            </div>
            <div class="kpi-bar"><i id="kpiQueueBar"></i></div>
          </div>
          <div class="box kpi">
            <div class="kpi-top">
              <div class="kpi-stat">
                <span class="kpi-ico is-ok" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg></span>
                <div id="kpiSent" class="kv ok">0</div>
              </div>
              <span class="tag">QR · 02</span>
            </div>
            <div>
              <div class="kpi-title">QRs Sent</div>
              <div id="kpiSentSub" class="kc">delivered today</div>
            </div>
            <div class="kpi-bar is-ok"><i id="kpiSentBar"></i></div>
          </div>
          <div class="box kpi">
            <div class="kpi-top">
              <div class="kpi-stat">
                <span class="kpi-ico is-bad" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg></span>
                <div id="kpiFailed" class="kv bad">0</div>
              </div>
              <span class="tag">QR · 03</span>
            </div>
            <div>
              <div class="kpi-title">Failed Sends</div>
              <div id="kpiFailedSub" class="kc">needs attention</div>
            </div>
            <div class="kpi-bar is-bad"><i id="kpiFailedBar"></i></div>
          </div>
          <div class="box kpi">
            <div class="kpi-top">
              <div class="kpi-stat">
                <span class="kpi-ico is-run" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg></span>
                <div id="kpiDedup" class="kv runc">0</div>
              </div>
              <span class="tag">QR · 04</span>
            </div>
            <div>
              <div class="kpi-title">Duplicates Blocked</div>
              <div id="kpiDedupSub" class="kc">repeat sends prevented</div>
            </div>
            <div class="kpi-bar is-run"><i id="kpiDedupBar"></i></div>
          </div>
          <div class="box kpi">
            <div class="kpi-top">
              <div class="kpi-stat">
                <span class="kpi-ico is-ok" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="m9 12 2 2 4-4"/></svg></span>
                <div id="kpiCsvOk" class="kv">0</div>
              </div>
              <span class="tag">TTD · 05</span>
            </div>
            <div>
              <div class="kpi-title">Bookings Confirmed</div>
              <div id="kpiCsvOkSub" class="kc">0 rows logged</div>
            </div>
            <div class="kpi-bar is-ok"><i id="kpiCsvOkBar"></i></div>
          </div>
          <div class="box kpi">
            <div class="kpi-top">
              <div class="kpi-stat">
                <span class="kpi-ico is-wait" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span>
                <div class="kv"><span id="kpiCsvFail" class="bad">0</span> <span class="mu">/</span> <span id="kpiCsvPend" class="wait">0</span></div>
              </div>
              <span class="tag">TTD · 06</span>
            </div>
            <div>
              <div class="kpi-title">Failed / Pending</div>
              <div id="kpiCsvOtherSub" class="kc">failed / pending rows</div>
            </div>
            <div class="kpi-bar is-wait"><i id="kpiCsvOtherBar"></i></div>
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
              <span>14-day outcomes &amp; revenue trend (hover for breakdown · click bar to load day)</span>
              <span class="chart-legend">
                <span><i class="legend-dot" style="background:var(--ok)"></i>confirmed</span>
                <span><i class="legend-dot" style="background:var(--bad)"></i>failed</span>
                <span><i class="legend-dot" style="background:var(--wait)"></i>pending</span>
                <span><i class="legend-dot" style="background:var(--acc)"></i>INR curve</span>
              </span>
            </div>
            <div class="chart-tooltip" id="rollupChartTooltip" hidden></div>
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

        <section class="box panel" id="qrSection" aria-labelledby="qh">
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
              <input class="in" id="qrSearchInput" type="search" placeholder="search customer, ticket..." aria-label="Search queue" />
              <button class="btn is-sm" id="qrFilterToggleBtn" type="button" aria-pressed="true" title="Show/hide secondary Seva, WA receipt, and Darshan date filters">filters</button>
              <button class="btn is-sm" id="qrExpandBtn" type="button" aria-pressed="false" title="Expand/collapse table height">tall</button>
              <button class="btn" id="queuePauseBtn" type="button" aria-pressed="false" title="Pause/resume 1-by-1 QR sending while keeping new QRs queued">pause queue</button>
            </div>
          </div>
          <div class="fbar" id="qrFilterBar">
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
            <button class="btn is-sm" id="clearCustomerFocusBtn" type="button">clear customer filter</button>
          </div>
          <div class="ed" id="qrSummaryBar"></div>
          <div class="tw" id="qrTableWrap">
            <table id="qrTable">
              <thead>
                <tr>
                  <th class="is-sortable" data-qr-sort="seq">#<small>int</small></th>
                  <th class="is-sortable" data-qr-sort="service">service<small>text</small></th>
                  <th class="is-sortable" data-qr-sort="ticket">ticket_id<small>varchar</small></th>
                  <th>customer_recipient<small>text</small></th>
                  <th>status<small>enum</small></th>
                  <th>whatsapp_status<small>receipt</small></th>
                  <th>date_slot<small>datetime</small></th>
                  <th class="r is-sortable" data-qr-sort="amount">amount<small>inr</small></th>
                  <th class="r is-sortable" data-qr-sort="timing">timing_result<small>ms</small></th>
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

        <section class="box panel" id="csvSection" aria-labelledby="bh">
          <div class="ph">
            <h2 id="bh">Daily bookings CSV <span class="tag" id="csvFileTitle">bookings-${safeInitialDate}.csv</span> <span class="tag" id="csvCountLabel">0 rows</span> <span class="tag${autoOn ? " ok" : ""}" id="csvAutoModeTag" title="Whether new settled CSV rows auto-send WhatsApp status notifications">${autoOn ? "notify: auto ON" : "notify: manual"}</span></h2>
            <div class="tools">
              <div class="seg" role="group" aria-label="Filter bookings by status">
                <button type="button" data-csv-filter="ALL" aria-pressed="true">all <i data-csv-count="ALL">0</i></button>
                <button type="button" data-csv-filter="SUCCESS" aria-pressed="false">success <i data-csv-count="SUCCESS">0</i></button>
                <button type="button" data-csv-filter="FAILED" aria-pressed="false">failed <i data-csv-count="FAILED">0</i></button>
                <button type="button" data-csv-filter="PENDING" aria-pressed="false">pending <i data-csv-count="PENDING">0</i></button>
              </div>
              <select class="in" id="dateSelect" aria-label="Booking log date"></select>
              <input class="in" id="csvSearchInput" type="search" placeholder="search ref, service, route..." aria-label="Search bookings" />
              <button class="btn is-sm" id="csvFilterToggleBtn" type="button" aria-pressed="true" title="Show/hide secondary Seva, notify, and Darshan date filters">filters</button>
              <button class="btn is-sm" id="csvExpandBtn" type="button" aria-pressed="false" title="Expand/collapse table height">tall</button>
              <button class="btn" id="downloadFilteredCsvBtn" type="button">↓ Export Filtered</button>
              <button class="btn" id="exportReconciledBtn" type="button" title="Export joined QR + WhatsApp status + TTD CSV outcome report">↓ Reconciled CSV</button>
              <button class="btn pri" id="downloadCsvBtn" type="button">↓ Export CSV</button>
            </div>
          </div>
          <div class="fbar" id="csvFilterBar">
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
          <div class="tw" id="csvTableWrap">
            <table id="csvTable">
              <thead>
                <tr>
                  <th class="is-sortable" data-csv-sort="recorded">recorded_at<small>time</small></th>
                  <th class="is-sortable" data-csv-sort="service">service<small>text</small></th>
                  <th>booking_ref<small>varchar</small></th>
                  <th class="is-sortable" data-csv-sort="ticket">ticket_id<small>varchar</small></th>
                  <th>payment_status<small>enum</small></th>
                  <th class="r is-sortable" data-csv-sort="amount">amount<small>inr</small></th>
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

        <section class="box panel" id="bookingCardsSection" aria-labelledby="bch">
          <div class="ph">
            <div class="ph-title">
              <h2 id="bch">Booking Cards (Sent Screenshots)</h2>
              <span class="badge" id="bookingCardsMeta">0 cards</span>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>time<small>local</small></th>
                  <th>outcome<small>status</small></th>
                  <th>service<small>text</small></th>
                  <th>recipient<small>masked</small></th>
                  <th>size<small>png</small></th>
                  <th>wa_status<small>ack</small></th>
                  <th>preview<small>image</small></th>
                </tr>
              </thead>
              <tbody id="bookingCardsTableBody">
                <tr><td class="empty" colspan="7">No booking cards sent yet for ${safeInitialDate}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="box panel" id="freeSevasSection" aria-labelledby="fsh">
          <div class="ph">
            <div class="ph-title">
              <h2 id="fsh">Free Sevas (Isolated Cards)</h2>
              <span class="badge" id="freeSevasMeta">0 cards</span>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>time<small>local</small></th>
                  <th>service<small>free seva</small></th>
                  <th>outcome<small>status</small></th>
                  <th>recipient<small>masked</small></th>
                  <th>size<small>png</small></th>
                  <th>wa_status<small>ack</small></th>
                  <th>action<small>manual</small></th>
                </tr>
              </thead>
              <tbody id="freeSevasTableBody">
                <tr><td class="empty" colspan="7">No free seva cards saved yet for ${safeInitialDate}</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  </div>

  <div class="toast-host" id="toastHost" aria-live="polite"></div>

  <div class="modal-backdrop" id="cardPreviewModal" hidden role="dialog" aria-modal="true" aria-labelledby="cardPreviewTitle">
    <div class="modal-card" style="max-width:720px;">
      <div class="ph">
        <div class="ph-title">
          <h2 id="cardPreviewTitle">Booking Card Preview</h2>
          <span class="badge" id="cardPreviewMeta"></span>
        </div>
        <button type="button" class="btn is-sm" id="cardPreviewCloseBtn">close</button>
      </div>
      <div style="padding:14px;display:flex;flex-direction:column;align-items:center;gap:10px;max-height:78vh;overflow:auto;background:var(--bg-soft, var(--bg));">
        <div id="cardPreviewStatus" style="font-size:12px;color:var(--muted);"></div>
        <img id="cardPreviewImg" alt="Sent TTD booking card screenshot" hidden style="max-width:100%;height:auto;border-radius:8px;border:1px solid var(--line);" />
      </div>
    </div>
  </div>

  <div class="modal-backdrop" id="shortcutsModal" hidden role="dialog" aria-modal="true" aria-labelledby="shortcutsTitle">
    <div class="modal-card">
      <div class="ph">
        <h2 id="shortcutsTitle">Keyboard shortcuts</h2>
        <button type="button" class="btn is-sm" id="shortcutsCloseBtn">close</button>
      </div>
      <div class="sc-grid">
        <div class="sc-item"><span>Global cross-day search</span><span class="sc-kbd">⌘ / Ctrl + K</span></div>
        <div class="sc-item"><span>Focus QR search box</span><span class="sc-kbd">/</span></div>
        <div class="sc-item"><span>Toggle Dark / White</span><span class="sc-kbd">T</span></div>
        <div class="sc-item"><span>Toggle compact rows</span><span class="sc-kbd">D</span></div>
        <div class="sc-item"><span>Multi-day rollup summary</span><span class="sc-kbd">M</span></div>
        <div class="sc-item"><span>Per-Seva &amp; funnel</span><span class="sc-kbd">V</span></div>
        <div class="sc-item"><span>Filter WhatsApp replied</span><span class="sc-kbd">R</span></div>
        <div class="sc-item"><span>Filter WhatsApp unread</span><span class="sc-kbd">U</span></div>
        <div class="sc-item"><span>Open/close shortcuts help</span><span class="sc-kbd">?</span></div>
        <div class="sc-item"><span>Close modal or clear focus</span><span class="sc-kbd">Esc</span></div>
      </div>
    </div>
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
        bridgeStartedAt: 0,
        mediaWarmAt: 0,
        viewMode: 'all',
        qrSort: { key: '', dir: 'desc' },
        csvSort: { key: '', dir: 'desc' },
        soundEnabled: false,
        qrFiltersOpen: true,
        csvFiltersOpen: true,
        qrTall: false,
        csvTall: false,
        lastRollupFetchAt: 0,
        shortcutsOpen: false,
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
          svc.includes('nijapada') ||
          svc.includes('float festival') ||
          svc.includes('teppotsav') ||
          svc.includes('theppotsav')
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
        if (ack === 4) return { cls: 'is-read', filterKey: 'READ', text: '✓✓ read', csvLabel: 'read', title: 'Read on recipient WhatsApp — click to filter read', kw: 'read' };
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
            const msg = data.error || ('HTTP ' + res.status + ' — retry later');
            setStatusActionFeedback(msg, 'bad');
            showToast(msg, 'bad');
          } else if (data?.skipped) {
            const msg = 'Skipped #' + ticketId + ' (' + (data.reason || 'not ready') + ')';
            setStatusActionFeedback(msg, 'wait');
            showToast(msg, 'wait');
          } else if (data?.duplicate) {
            const msg = 'Already queued/sent for #' + ticketId;
            setStatusActionFeedback(msg, 'ed-acc');
            showToast(msg, 'ok');
          } else {
            const msg = 'Queued status msg for #' + ticketId;
            setStatusActionFeedback(msg, 'ok', 2800);
            showToast(msg, 'ok');
          }
          await fetchSnapshot().catch(() => {});
        }).catch(() => {
          const msg = 'Network error sending status for #' + ticketId;
          setStatusActionFeedback(msg, 'bad');
          showToast(msg, 'bad');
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
        if (state.viewMode === 'bookings') {
          setViewMode('all');
        }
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

      function showToast(message, cls = 'ok', durationMs = 3000) {
        const host = $('toastHost');
        const clean = String(message || '').trim().slice(0, 120);
        if (!host || !clean) return;
        const toast = document.createElement('div');
        toast.className = 'toast' + (cls ? (' ' + cls) : '');
        const dot = document.createElement('span');
        dot.className = cls === 'bad' ? 'dot err' : (cls === 'wait' ? 'dot warn' : 'dot');
        const txt = document.createElement('span');
        txt.textContent = clean;
        toast.appendChild(dot);
        toast.appendChild(txt);
        host.appendChild(toast);
        while (host.children.length > 3) {
          if (typeof host.removeChild === 'function' && host.children[0]) {
            host.removeChild(host.children[0]);
          } else {
            break;
          }
        }
        setTimeout(() => {
          if (typeof host.removeChild === 'function' && Array.from(host.children || []).includes(toast)) {
            try { host.removeChild(toast); } catch (_) {}
          }
        }, durationMs);
      }

      function playAlertChime(kind = 'urgent') {
        if (!state.soundEnabled || typeof window === 'undefined') return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (typeof AudioCtx !== 'function') return;
        try {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(kind === 'bad' ? 520 : 780, ctx.currentTime);
          gain.gain.setValueAtTime(0.06, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.23);
          setTimeout(() => { try { ctx.close?.(); } catch (_) {} }, 350);
        } catch (_) {}
      }

      function syncSoundButton() {
        const btn = $('sbSoundBtn');
        const lbl = $('sbSoundLabel');
        if (btn) {
          btn.setAttribute('aria-pressed', state.soundEnabled ? 'true' : 'false');
          btn.classList.toggle('is-active', state.soundEnabled);
        }
        if (lbl) lbl.textContent = state.soundEnabled ? 'sound: on' : 'sound: off';
      }

      function toggleSoundAlerts() {
        state.soundEnabled = !state.soundEnabled;
        try { localStorage.setItem('ttd_dash_sound', state.soundEnabled ? '1' : '0'); } catch (_) {}
        syncSoundButton();
        if (state.soundEnabled) playAlertChime('urgent');
        showToast(state.soundEnabled ? 'Audio chimes enabled for urgent alerts' : 'Audio chimes muted', 'ok');
      }

      function toggleSidebarCollapsed() {
        const cur = document.documentElement.getAttribute('data-sidebar') === 'collapsed';
        const next = cur ? 'expanded' : 'collapsed';
        document.documentElement.setAttribute('data-sidebar', next);
        try { localStorage.setItem('ttd_dash_sidebar', next); } catch (_) {}
      }

      function setViewMode(mode) {
        const clean = ['all', 'queue', 'bookings', 'cards', 'free'].includes(mode) ? mode : 'all';
        state.viewMode = clean;
        const qrSec = $('qrSection');
        const csvSec = $('csvSection');
        const cardsSec = $('bookingCardsSection');
        const freeSec = $('freeSevasSection');
        if (qrSec) qrSec.hidden = clean === 'bookings' || clean === 'cards' || clean === 'free';
        if (csvSec) csvSec.hidden = clean === 'queue' || clean === 'cards' || clean === 'free';
        if (cardsSec) cardsSec.hidden = clean === 'queue' || clean === 'bookings' || clean === 'free';
        if (freeSec) freeSec.hidden = clean === 'queue' || clean === 'bookings' || clean === 'cards';
        document.querySelectorAll('[data-view-mode]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-view-mode') === clean ? 'true' : 'false');
        });
        const navOverview = $('navOverviewBtn');
        const navQueue = $('navQueueBtn');
        const navCsv = $('navCsvBtn');
        const navCards = $('navCardsBtn');
        const navFree = $('navFreeBtn');
        if (navOverview) navOverview.classList.toggle('is-active', clean === 'all');
        if (navQueue) navQueue.classList.toggle('is-active', clean === 'queue');
        if (navCsv) navCsv.classList.toggle('is-active', clean === 'bookings');
        if (navCards) navCards.classList.toggle('is-active', clean === 'cards');
        if (navFree) navFree.classList.toggle('is-active', clean === 'free');
        const bc = $('breadcrumbView');
        if (bc) {
          bc.textContent = clean === 'queue'
            ? 'QR Dispatch Queue'
            : (clean === 'bookings'
              ? 'Daily Bookings CSV'
              : (clean === 'cards'
                ? 'Booking Cards'
                : (clean === 'free' ? 'Free Sevas' : 'Overview')));
        }
      }

      function setShortcutsModal(open) {
        state.shortcutsOpen = Boolean(open);
        const modal = $('shortcutsModal');
        if (modal) modal.hidden = !state.shortcutsOpen;
      }

      function countActiveFilters() {
        let count = 0;
        if (state.qrFilter && state.qrFilter !== 'ALL') count += 1;
        if (state.qrWaFilter && state.qrWaFilter !== 'ALL') count += 1;
        if (state.qrServiceFilter && state.qrServiceFilter !== 'ALL') count += 1;
        if (state.qrDateFilter && state.qrDateFilter !== 'ALL') count += 1;
        if (String(state.qrQuery || '').trim()) count += 1;
        if (state.csvFilter && state.csvFilter !== 'ALL') count += 1;
        if (state.csvNotifyFilter && state.csvNotifyFilter !== 'ALL') count += 1;
        if (state.csvServiceFilter && state.csvServiceFilter !== 'ALL') count += 1;
        if (state.csvDateFilter && state.csvDateFilter !== 'ALL') count += 1;
        if (String(state.csvQuery || '').trim()) count += 1;
        if (state.focusTicketId) count += 1;
        if (state.focusCustomerKey) count += 1;
        return count;
      }

      function syncResetFiltersButton() {
        const btn = $('resetAllFiltersBtn');
        if (!btn) return;
        const count = countActiveFilters();
        btn.hidden = count === 0;
        btn.textContent = count > 0 ? ('reset filters (' + count + ')') : 'reset filters';
      }

      function resetAllDashboardFilters() {
        resetSearchTargetFilters();
        state.csvNotifyFilter = 'ALL';
        document.querySelectorAll('[data-csv-notify]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-csv-notify') === 'ALL' ? 'true' : 'false');
        });
        state.focusTicketId = '';
        state.focusCustomerKey = '';
        state.qrSort = { key: '', dir: 'desc' };
        state.csvSort = { key: '', dir: 'desc' };
        syncSortHeaders('data-qr-sort', state.qrSort);
        syncSortHeaders('data-csv-sort', state.csvSort);
        syncResetFiltersButton();
        if (state.snapshot) {
          renderQrTable(state.snapshot);
          renderCsvTable(state.snapshot);
        } else {
          updateQrSummaryBar(null);
          updateCsvSummaryBar();
        }
        showToast('All table filters reset', 'ok');
      }

      function syncSortHeaders(attrName, sortState) {
        document.querySelectorAll('[' + attrName + ']').forEach((th) => {
          const k = th.getAttribute(attrName);
          if (!sortState || sortState.key !== k) {
            th.setAttribute('data-sort-dir', 'none');
          } else {
            th.setAttribute('data-sort-dir', sortState.dir);
          }
        });
      }

      function toggleSortColumn(tableKind, key) {
        const sortObj = tableKind === 'qr' ? state.qrSort : state.csvSort;
        if (sortObj.key !== key) {
          sortObj.key = key;
          sortObj.dir = 'desc';
        } else if (sortObj.dir === 'desc') {
          sortObj.dir = 'asc';
        } else {
          sortObj.key = '';
          sortObj.dir = 'desc';
        }
        syncSortHeaders(tableKind === 'qr' ? 'data-qr-sort' : 'data-csv-sort', sortObj);
        if (state.snapshot) {
          if (tableKind === 'qr') renderQrTable(state.snapshot);
          else renderCsvTable(state.snapshot);
        }
      }

      function sortEntriesCopy(list, sortState, valueGetter) {
        if (!sortState || !sortState.key) return list;
        const mult = sortState.dir === 'asc' ? 1 : -1;
        return list.slice().sort((a, b) => {
          const va = valueGetter(a, sortState.key);
          const vb = valueGetter(b, sortState.key);
          if (typeof va === 'number' && typeof vb === 'number') {
            return (va - vb) * mult;
          }
          return String(va || '').localeCompare(String(vb || '')) * mult;
        });
      }

      const THEME_ORDER = ['dark', 'white'];

      function nextThemeInOrder(themeName) {
        const idx = THEME_ORDER.indexOf(themeName);
        return THEME_ORDER[(idx >= 0 ? idx + 1 : 0) % THEME_ORDER.length];
      }

      function cycleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        applyTheme(nextThemeInOrder(current));
      }

      function applyTheme(themeName, { persist = true } = {}) {
        const nextTheme = THEME_ORDER.includes(themeName) ? themeName : 'dark';
        document.documentElement.setAttribute('data-theme', nextTheme);
        const toggleBtn = $('themeToggleBtn');
        const toggleLabel = $('themeToggleLabel');
        if (toggleLabel) toggleLabel.textContent = 'theme: ' + nextTheme;
        if (toggleBtn) {
          const upcoming = nextThemeInOrder(nextTheme);
          toggleBtn.setAttribute('data-theme-current', nextTheme);
          toggleBtn.setAttribute('aria-label', 'Switch dashboard theme (current: ' + nextTheme + ', next: ' + upcoming + ')');
          toggleBtn.title = 'Theme: ' + nextTheme + ' — click for ' + upcoming + ' (dark · white, shortcut: T)';
        }
        if (persist) {
          try { localStorage.setItem('ttd_dash_theme', nextTheme); } catch (_) {}
        }
      }

      function initTheme() {
        let initial = document.documentElement.getAttribute('data-theme') || 'dark';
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
        updateTelemetryClock(nowMs);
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
        const sbBtn = $('sbCompactBtn');
        if (sbBtn) sbBtn.classList.toggle('is-active', next === 'compact');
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

      function updateTelemetryClock(nowMs = Date.now()) {
        if (!state.snapshot) return;
        const teleChip = $('telemetryChip');
        if (!teleChip || !teleChip.children || teleChip.children.length < 2) return;
        const nextUp = state.bridgeStartedAt > 0
          ? ('up ' + formatUptimeCompact(Math.max(0, nowMs - state.bridgeStartedAt)))
          : 'up 0m';
        if (teleChip.children[0].textContent !== nextUp) {
          teleChip.children[0].textContent = nextUp;
        }
        const nextMedia = state.mediaWarmAt > 0 && (nowMs - state.mediaWarmAt) < 900000
          ? 'media:warm'
          : 'media:cold';
        if (teleChip.children[1].textContent !== nextMedia) {
          teleChip.children[1].textContent = nextMedia;
        }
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
              showToast(data.paused ? 'Queue sending paused (new QRs stay queued)' : 'Queue sending resumed', data.paused ? 'wait' : 'ok');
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
            showToast(data.autoSendBookingStatus ? 'Booking status auto-send ON' : 'Booking status auto-send OFF', 'ok');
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
        const allowSound = state.soundEnabled && state.hasRenderedOnce;
        const allowNotif = state.alertsEnabled && state.hasRenderedOnce &&
          typeof Notification !== 'undefined' && Notification.permission === 'granted';
        if (!allowSound && !allowNotif) return;
        const urgentAll = collectUrgentEntries(annotateQrSnapshotEntries(snap, nowMs), nowMs);
        let chimeKind = '';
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
          if (!chimeKind) chimeKind = u.kind === 'FAILED' ? 'bad' : 'urgent';
          if (!allowNotif || document.hidden === false) continue;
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
        if (allowSound && chimeKind) {
          playAlertChime(chimeKind);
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
          if (waDot) waDot.className = 'dot';
          if (waText) waText.textContent = 'whatsapp: connected ' + (sock.selfPhoneMasked || 'linked');
          if (waChip) waChip.title = '';
        } else if (sock.terminalError) {
          if (waDot) waDot.className = 'dot err';
          if (waText) waText.textContent = 'whatsapp: stopped';
          if (waChip) waChip.title = String(sock.terminalError);
        } else {
          if (waDot) waDot.className = 'dot warn';
          if (waText) waText.textContent = 'whatsapp: linking / scan qr';
          if (waChip) waChip.title = '';
        }
        renderLinkingPanel(sock);

        const stats = snap?.stats || {};
        syncQueuePauseButton(Boolean(stats.queuePaused));
        syncBookingStatusAutoButton(snap?.bookingStatus?.autoSend);
        const startedAt = Number(sock.startedAt || stats.startedAt || 0);
        const mediaWarmAt = Number(sock.mediaWarmAt || 0);
        state.bridgeStartedAt = startedAt;
        state.mediaWarmAt = mediaWarmAt;
        const upLabel = startedAt > 0 ? ('up ' + formatUptimeCompact(Math.max(0, Date.now() - startedAt))) : 'up 0m';
        const mediaLabel = mediaWarmAt > 0 && (Date.now() - mediaWarmAt) < 900000 ? 'media:warm' : 'media:cold';
        const reconCount = Number(sock.reconnectCount || 0);
        const sbDot = $('sbWaDot');
        const sbTitle = $('sbWaTitle');
        const sbCard = $('sbConnCard');
        if (sbDot) sbDot.className = sock.connected ? 'dot' : (sock.terminalError ? 'dot err' : 'dot warn');
        if (sbTitle) sbTitle.textContent = sock.connected ? ('Connected ' + (sock.selfPhoneMasked || 'linked')) : (sock.terminalError ? 'Stopped' : 'Scan Link QR');
        if (sbCard) sbCard.title = sock.terminalError ? String(sock.terminalError) : 'WhatsApp bridge socket status';

        const teleChip = $('telemetryChip');
        if (teleChip) {
          const jitterMs = Number(stats.maxSendJitterMs || 0);
          teleChip.textContent = '';
          const upEl = document.createElement('span');
          upEl.textContent = upLabel;
          const mediaEl = document.createElement('span');
          mediaEl.textContent = mediaLabel;
          const reconEl = document.createElement('span');
          reconEl.textContent = 'recon:' + reconCount;
          teleChip.appendChild(upEl);
          teleChip.appendChild(mediaEl);
          teleChip.appendChild(reconEl);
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

        const maxQ = Math.max(1, Number(stats.maxQueueDepth || 20));
        const sentN = Number(stats.sentTotal || 0);
        const failN = Number(stats.failedTotal || 0);
        const dedupN = Number(stats.dedupTotal || 0);
        let readCount = 0;
        for (const e of qrParsed) {
          const item = e.item || {};
          if (item.status === 'SENT' && (Math.floor(Number(item.deliveryAck) || 0) >= 4 || Number(item.readAt || 0) > 0 || Number(item.repliedAt || 0) > 0)) {
            readCount += 1;
          }
        }
        const setBarPct = (id, pct) => {
          const el = $(id);
          if (el) el.style.width = Math.max(0, Math.min(100, Math.round(pct))) + '%';
        };
        setBarPct('kpiQueueBar', (queueDepth / maxQ) * 100);
        setBarPct('kpiSentBar', sentN > 0 ? (readCount / Math.max(1, qrParsed.filter((e) => e.item.status === 'SENT').length)) * 100 : 0);
        setBarPct('kpiFailedBar', (sentN + failN) > 0 ? (failN / (sentN + failN)) * 100 : 0);
        setBarPct('kpiDedupBar', (sentN + dedupN) > 0 ? (dedupN / (sentN + dedupN)) * 100 : 0);
        setBarPct('kpiCsvOkBar', rows.length > 0 ? (okCount / rows.length) * 100 : 0);
        setBarPct('kpiCsvOtherBar', rows.length > 0 ? ((failCount + pendCount) / rows.length) * 100 : 0);

        const sbQ = $('sbQueueBadge');
        if (sbQ) sbQ.textContent = queueDepth > 0 ? String(queueDepth) : String((snap?.recentQr || []).length);
        const sbC = $('sbCsvBadge');
        if (sbC) sbC.textContent = String(rows.length);
        renderBookingCardsTable(snap);
        renderFreeSevasTable(snap);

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
        syncResetFiltersButton();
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

        const displayQr = sortEntriesCopy(filtered, state.qrSort, (e, k) => {
          const it = e.item || {};
          if (k === 'seq') return Number(it.seq || 0);
          if (k === 'service') return e.sevaInfo?.sevaTitle || it.serviceLabel || '';
          if (k === 'ticket') return Number(e.cleanTid || 0) || String(e.cleanTid || '');
          if (k === 'amount') return parseInrAmount(it.amountText);
          if (k === 'timing') return Number(it.durationMs || 0);
          return Number(it.seq || 0);
        });

        for (const entry of displayQr) {
          const item = entry.item;
          const tr = document.createElement('tr');
          const st = String(item.status || '').toUpperCase();
          const prevSt = state.seenQrStates.get(item.seq);
          if (state.hasRenderedOnce && prevSt !== st) {
            tr.classList.add('is-flash');
          }
          if (entry.life?.isFailed || entry.outcome?.status === 'FAILED') {
            tr.classList.add('is-row-bad');
          } else if (entry.outcome?.status === 'SUCCESS') {
            tr.classList.add('is-row-ok');
          } else if (isGhostUnconfirmed(entry, nowMs) || (entry.life?.isAwaiting && entry.life.expiresAt > nowMs && (entry.life.expiresAt - nowMs) <= URGENT_THRESHOLD_MS)) {
            tr.classList.add('is-row-warn');
          } else if (entry.life?.isInflight) {
            tr.classList.add('is-row-run');
          } else if (entry.life?.isSent) {
            tr.classList.add('is-row-ok');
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
        syncResetFiltersButton();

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

        const displayCsv = sortEntriesCopy(filteredEntries, state.csvSort, (e, k) => {
          const r = e.r || {};
          if (k === 'recorded') return String(r.recordedAt || '');
          if (k === 'service') return e.sevaInfo?.sevaTitle || r.service || '';
          if (k === 'ticket') return Number(normalizeTicketId(r.ticketId) || 0) || String(r.ticketId || '');
          if (k === 'amount') return parseInrAmount(r.amountText);
          return String(r.recordedAt || '');
        });

        for (const entry of displayCsv) {
          const r = entry.r;
          const tr = document.createElement('tr');
          const rowKey = [r.recordedAt, r.status, r.bookingRefNo, r.ticketId].join('|');
          if (state.hasRenderedOnce && !state.seenCsvKeys.has(rowKey)) {
            tr.classList.add('is-flash');
          }
          const cleanTid = normalizeTicketId(r.ticketId);
          const rowSt = String(r.status || '').toUpperCase();
          tr.classList.add(rowSt === 'SUCCESS' ? 'is-row-ok' : (rowSt === 'FAILED' ? 'is-row-bad' : 'is-row-warn'));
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
        const tipCard = $('rollupChartTooltip');
        if (tipCard) tipCard.hidden = true;
        const crossLine = svgEl('line', {
          x1: 0,
          y1: padT,
          x2: 0,
          y2: baseY,
          stroke: 'var(--tick)',
          'stroke-width': 1,
          'stroke-dasharray': '3 3',
          visibility: 'hidden',
        });
        svg.appendChild(crossLine);

        series.forEach((d, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const bx = Math.round((cx - barW / 2) * 10) / 10;

          const g = svgEl('g', { class: 'chart-bar-hit' });
          const tip = svgEl('title');
          tip.textContent = d.dateStamp + ': qr_sent=' + (d.qrSent || 0) + ', confirmed=' + (d.csvSuccess || 0) + ', failed=' + (d.csvFailed || 0) + ', pending=' + (d.csvPending || 0) + ', INR=' + formatInr(d.confirmedInr || 0);
          g.appendChild(tip);
          if (typeof g.addEventListener === 'function') {
            g.addEventListener('click', () => selectLogDate(d.dateStamp));
            g.addEventListener('mouseenter', () => {
              const xPos = Math.round(cx * 10) / 10;
              crossLine.setAttribute('x1', xPos);
              crossLine.setAttribute('x2', xPos);
              crossLine.setAttribute('visibility', 'visible');
              if (tipCard) {
                const totDay = Number(d.csvSuccess || 0) + Number(d.csvFailed || 0) + Number(d.csvPending || 0);
                const conv = Math.max(Number(d.qrSent || 0), totDay) > 0
                  ? Math.min(100, Math.round((Number(d.csvSuccess || 0) / Math.max(Number(d.qrSent || 0), totDay)) * 100))
                  : 0;
                tipCard.hidden = false;
                tipCard.textContent = d.dateStamp + ' · ' + (d.csvSuccess || 0) + ' confirmed · ' + (d.csvFailed || 0) + ' failed · ' + formatInr(d.confirmedInr || 0) + ' (' + conv + '%)';
              }
            });
            g.addEventListener('mouseleave', () => {
              crossLine.setAttribute('visibility', 'hidden');
              if (tipCard) tipCard.hidden = true;
            });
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
        state.lastRollupFetchAt = Date.now();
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
        if (state.rollupOpen && (Date.now() - state.lastRollupFetchAt) >= 10000) {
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
          if ($('streamDot')) $('streamDot').className = 'dot';
          if ($('streamText')) $('streamText').textContent = 'auto-sync: live';
          updateLastSyncTicker();
        };
        es.addEventListener('snapshot', (evt) => {
          try {
            const snap = JSON.parse(evt.data);
            applySnapshot(snap);
          } catch (_) {}
        });
        es.onerror = () => {
          if ($('streamDot')) $('streamDot').className = 'dot warn';
          if ($('streamText')) $('streamText').textContent = 'auto-sync: reconnecting';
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
          scrollSectionIntoView('rollupPanel');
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
          scrollSectionIntoView('sevaPanel');
        });
      });
      $('sevaCloseBtn').addEventListener('click', () => {
        setTogglePanel('sevaPanel', 'sevaToggleBtn', 'sevaOpen', false);
      });
      const triggerCopyEod = (btnEl) => {
        if (!state.snapshot) return;
        copyTextWithFeedback(btnEl, buildEodSummaryText(state.snapshot), 'copy EOD');
        showToast('Copied WhatsApp-safe EOD summary', 'ok');
      };
      $('copyEodBtn').addEventListener('click', () => triggerCopyEod($('copyEodBtn')));
      $('sevaCopyEodBtn').addEventListener('click', () => triggerCopyEod($('sevaCopyEodBtn')));
      $('clearCustomerFocusBtn').addEventListener('click', () => {
        state.focusCustomerKey = '';
        if (state.snapshot) renderQrTable(state.snapshot);
      });
      $('urgentFilterFailedBtn').addEventListener('click', () => {
        if (state.viewMode === 'bookings') setViewMode('all');
        state.qrFilter = 'FAILED';
        document.querySelectorAll('[data-qr-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', b.getAttribute('data-qr-filter') === 'FAILED' ? 'true' : 'false');
        });
        if (state.snapshot) renderQrTable(state.snapshot);
      });

      const scrollSectionIntoView = (id) => {
        const el = $(id);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };

      const sbToggleBtn = $('sidebarToggleBtn');
      if (sbToggleBtn) sbToggleBtn.addEventListener('click', toggleSidebarCollapsed);

      const navOverviewBtn = $('navOverviewBtn');
      if (navOverviewBtn) {
        navOverviewBtn.addEventListener('click', () => {
          setViewMode('all');
          scrollSectionIntoView('kpis');
        });
      }
      const navQueueBtn = $('navQueueBtn');
      if (navQueueBtn) {
        navQueueBtn.addEventListener('click', () => {
          setViewMode('queue');
          scrollSectionIntoView('qrSection');
        });
      }
      let activeCardPreviewUrl = '';
      let cardPreviewReqSeq = 0;

      function closeCardPreviewModal() {
        cardPreviewReqSeq += 1;
        state.cardPreviewOpen = false;
        const modal = $('cardPreviewModal');
        const img = $('cardPreviewImg');
        const statusEl = $('cardPreviewStatus');
        if (modal) modal.hidden = true;
        if (img) {
          img.hidden = true;
          img.removeAttribute('src');
        }
        if (statusEl) statusEl.textContent = '';
        if (activeCardPreviewUrl) {
          try { URL.revokeObjectURL(activeCardPreviewUrl); } catch (_) {}
          activeCardPreviewUrl = '';
        }
      }

      function openCardPreviewModal(card, kind = 'booking') {
        const safeKind = kind === 'free' ? 'free' : 'booking';
        const dayStamp = card?.dayStamp || state.selectedDate || BOOT.initialDate || '';
        const seq = Math.floor(Number(card?.seq) || 0);
        if (!dayStamp || seq < 1) return;
        closeCardPreviewModal();
        const reqId = ++cardPreviewReqSeq;
        state.cardPreviewOpen = true;
        const modal = $('cardPreviewModal');
        const titleEl = $('cardPreviewTitle');
        const metaEl = $('cardPreviewMeta');
        const statusEl = $('cardPreviewStatus');
        const img = $('cardPreviewImg');
        if (titleEl) titleEl.textContent = (card.service || (safeKind === 'free' ? 'Free Seva Card' : 'Booking Card')) + ' · ' + (card.outcome || '');
        if (metaEl) metaEl.textContent = [card.recipientMasked, card.sizeBytes > 0 ? Math.max(1, Math.round(card.sizeBytes / 1024)) + ' KB' : ''].filter(Boolean).join(' · ');
        if (statusEl) statusEl.textContent = 'Loading preview...';
        if (img) img.hidden = true;
        if (modal) modal.hidden = false;

        fetch('/dashboard/booking-card-preview?kind=' + encodeURIComponent(safeKind) + '&dayStamp=' + encodeURIComponent(dayStamp) + '&seq=' + encodeURIComponent(String(seq)), {
          headers: { 'X-TTD-Dashboard-Token': BOOT.token },
        })
          .then(async (res) => {
            if (reqId !== cardPreviewReqSeq) return;
            if (res.status === 401) {
              closeCardPreviewModal();
              handleDashboardSessionExpired();
              return;
            }
            if (!res.ok) {
              throw new Error('Preview unavailable (HTTP ' + res.status + ')');
            }
            const blob = await res.blob();
            if (reqId !== cardPreviewReqSeq) return;
            activeCardPreviewUrl = URL.createObjectURL(blob);
            if (img) {
              img.src = activeCardPreviewUrl;
              img.hidden = false;
            }
            if (statusEl) statusEl.textContent = '';
          })
          .catch((err) => {
            if (reqId !== cardPreviewReqSeq) return;
            if (statusEl) statusEl.textContent = err?.message || 'Could not load preview';
          });
      }

      function renderBookingCardsTable(snap) {
        const cards = Array.isArray(snap?.bookingCards) ? snap.bookingCards : [];
        const badge = $('sbCardsBadge');
        if (badge) badge.textContent = String(cards.length);
        const meta = $('bookingCardsMeta');
        if (meta) meta.textContent = cards.length + (cards.length === 1 ? ' card' : ' cards');
        const tbody = $('bookingCardsTableBody');
        if (!tbody) return;
        tbody.textContent = '';
        if (cards.length === 0) {
          const tr = document.createElement('tr');
          const td = document.createElement('td');
          td.className = 'empty';
          td.colSpan = 7;
          td.textContent = 'No booking cards sent yet for ' + (snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || 'today');
          tr.appendChild(td);
          tbody.appendChild(tr);
          return;
        }
        cards.forEach((c) => {
          const tr = document.createElement('tr');
          const ts = Number(c.enqueuedAt || 0);
          const timeStr = ts > 0 ? new Date(ts).toLocaleTimeString([], { hour12: false }) : '—';
          const recipientLabel = [c.contactPerson, c.recipientMasked].filter(Boolean).join(' · ') || '—';
          const sizeStr = c.sizeBytes > 0 ? (Math.max(1, Math.round(c.sizeBytes / 1024)) + ' KB') : '—';
          let statusLabel = c.status || 'QUEUED';
          if (c.status === 'SENT') {
            const ack = formatDeliveryAckMeta(c.deliveryAck);
            statusLabel = ack ? ack.text : '✓ sent';
          } else if (c.status === 'FAILED' && c.error) {
            statusLabel = 'failed: ' + c.error;
          }
          [timeStr, c.outcome || '—', c.service || '—', recipientLabel, sizeStr, statusLabel].forEach((val, idx) => {
            const td = document.createElement('td');
            if (idx === 1) {
              const tag = document.createElement('span');
              tag.className = 'mini-tag ' + (val === 'SUCCESS' ? 'ok' : 'bad');
              tag.textContent = val;
              td.appendChild(tag);
            } else if (idx === 5 && c.status === 'SENT') {
              const ack = formatDeliveryAckMeta(c.deliveryAck);
              const chip = document.createElement('span');
              chip.className = 'wa-chip ' + (ack ? ack.cls : 'is-server');
              chip.textContent = statusLabel;
              td.appendChild(chip);
            } else {
              td.textContent = String(val);
            }
            tr.appendChild(td);
          });
          const previewTd = document.createElement('td');
          if (c.hasPng) {
            const previewBtn = document.createElement('button');
            previewBtn.type = 'button';
            previewBtn.className = 'btn is-sm';
            previewBtn.textContent = 'Preview';
            previewBtn.addEventListener('click', () => openCardPreviewModal(c));
            previewTd.appendChild(previewBtn);
          } else {
            previewTd.textContent = '—';
          }
          tr.appendChild(previewTd);
          tbody.appendChild(tr);
        });
      }

      const navCsvBtn = $('navCsvBtn');
      if (navCsvBtn) {
        navCsvBtn.addEventListener('click', () => {
          setViewMode('bookings');
          scrollSectionIntoView('csvSection');
        });
      }
      function sendFreeCardRequest(dayStamp, seq, btn) {
        if (!dayStamp || !seq) return Promise.resolve();
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'Sending...';
        }
        return fetch('/dashboard/send-free-card', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-TTD-Dashboard-Token': BOOT.token },
          body: JSON.stringify({ dayStamp, seq }),
        })
          .then(async (res) => {
            if (res.status === 401) {
              handleDashboardSessionExpired();
              return;
            }
            const payload = await res.json().catch(() => ({}));
            if (!res.ok || !payload?.ok) {
              throw new Error(payload?.error || ('HTTP ' + res.status));
            }
            if (typeof showToast === 'function') {
              showToast(payload.duplicate ? 'Already sent' : 'Free seva card sent', 'ok');
            }
          })
          .catch((err) => {
            if (typeof showToast === 'function') {
              showToast(err?.message || 'Send failed', 'bad');
            }
            if (btn) {
              btn.disabled = false;
              btn.textContent = 'Retry';
            }
          });
      }

      function renderFreeSevasTable(snap) {
        const cards = Array.isArray(snap?.freeCards) ? snap.freeCards : [];
        const readyCount = cards.filter((c) => c.status === 'READY' && c.canSend).length;
        const badge = $('sbFreeBadge');
        if (badge) badge.textContent = String(readyCount > 0 ? readyCount : cards.length);
        const meta = $('freeSevasMeta');
        if (meta) {
          meta.textContent = readyCount > 0
            ? (cards.length + ' cards · ' + readyCount + ' ready')
            : (cards.length + (cards.length === 1 ? ' card' : ' cards'));
        }
        const tbody = $('freeSevasTableBody');
        if (!tbody) return;
        tbody.textContent = '';
        if (cards.length === 0) {
          const tr = document.createElement('tr');
          const td = document.createElement('td');
          td.className = 'empty';
          td.colSpan = 7;
          td.textContent = 'No free seva cards saved yet for ' + (snap?.bookings?.dateStamp || state.selectedDate || BOOT.initialDate || 'today');
          tr.appendChild(td);
          tbody.appendChild(tr);
          return;
        }
        cards.forEach((c) => {
          const tr = document.createElement('tr');
          const ts = Number(c.enqueuedAt || c.createdAt || 0);
          const timeStr = ts > 0 ? new Date(ts).toLocaleTimeString([], { hour12: false }) : '—';
          const recipientLabel = [c.contactPerson, c.recipientMasked].filter(Boolean).join(' · ') || '—';
          const sizeStr = c.sizeBytes > 0 ? (Math.max(1, Math.round(c.sizeBytes / 1024)) + ' KB') : '—';
          let statusLabel = c.status || 'READY';
          if (c.status === 'SENT') {
            const ack = formatDeliveryAckMeta(c.deliveryAck);
            statusLabel = ack ? ack.text : '✓ sent';
          } else if (c.status === 'FAILED' && c.error) {
            statusLabel = 'failed: ' + c.error;
          } else if (c.status === 'READY' && !c.recipientAvailable) {
            statusLabel = 're-save (restarted)';
          } else if (c.status === 'READY') {
            statusLabel = 'ready to send';
          }

          const values = [timeStr, c.service || 'Free Seva', c.outcome || '—', recipientLabel, sizeStr, statusLabel];
          values.forEach((val, idx) => {
            const td = document.createElement('td');
            if (idx === 2) {
              const tag = document.createElement('span');
              tag.className = 'mini-tag ' + (val === 'SUCCESS' ? 'ok' : 'bad');
              tag.textContent = val;
              td.appendChild(tag);
            } else if (idx === 5 && c.status === 'SENT') {
              const ack = formatDeliveryAckMeta(c.deliveryAck);
              const chip = document.createElement('span');
              chip.className = 'wa-chip ' + (ack ? ack.cls : 'is-server');
              chip.textContent = statusLabel;
              td.appendChild(chip);
            } else {
              td.textContent = String(val);
            }
            tr.appendChild(td);
          });

          const actionTd = document.createElement('td');
          actionTd.style.whiteSpace = 'nowrap';
          if (c.hasPng) {
            const previewBtn = document.createElement('button');
            previewBtn.type = 'button';
            previewBtn.className = 'btn is-sm';
            previewBtn.textContent = 'Preview';
            if (c.canSend) previewBtn.style.marginRight = '6px';
            previewBtn.addEventListener('click', () => openCardPreviewModal(c, 'free'));
            actionTd.appendChild(previewBtn);
          }
          if (c.canSend) {
            const sendBtn = document.createElement('button');
            sendBtn.type = 'button';
            sendBtn.className = 'btn is-sm pri';
            sendBtn.textContent = c.status === 'FAILED' ? 'Retry' : 'Send';
            sendBtn.addEventListener('click', () => {
              void sendFreeCardRequest(c.dayStamp || state.selectedDate || BOOT.initialDate, c.seq, sendBtn);
            });
            actionTd.appendChild(sendBtn);
          } else if (c.status === 'FAILED' && c.dispatchStarted) {
            const note = document.createElement('span');
            note.textContent = 'check WA';
            if (c.hasPng) note.style.marginLeft = '6px';
            actionTd.appendChild(note);
          } else if ((c.status === 'READY' || c.status === 'FAILED') && !c.recipientAvailable) {
            const note = document.createElement('span');
            note.textContent = 're-save';
            if (c.hasPng) note.style.marginLeft = '6px';
            actionTd.appendChild(note);
          } else if (!c.hasPng) {
            actionTd.textContent = '—';
          }
          tr.appendChild(actionTd);
          tbody.appendChild(tr);
        });
      }

      const navCardsBtn = $('navCardsBtn');
      if (navCardsBtn) {
        navCardsBtn.addEventListener('click', () => {
          setViewMode('cards');
          scrollSectionIntoView('bookingCardsSection');
        });
      }
      const navFreeBtn = $('navFreeBtn');
      if (navFreeBtn) {
        navFreeBtn.addEventListener('click', () => {
          setViewMode('free');
          scrollSectionIntoView('freeSevasSection');
        });
      }
      document.querySelectorAll('.sb-ctrl').forEach((row) => {
        if (typeof row.addEventListener !== 'function') return;
        row.addEventListener('click', (e) => {
          const innerBtn = typeof row.querySelector === 'function' ? row.querySelector('button') : null;
          if (innerBtn && e?.target !== innerBtn) {
            innerBtn.click();
          }
        });
      });

      document.querySelectorAll('[data-view-mode]').forEach((btn) => {
        btn.addEventListener('click', () => setViewMode(btn.getAttribute('data-view-mode') || 'all'));
      });

      const resetAllBtn = $('resetAllFiltersBtn');
      if (resetAllBtn) resetAllBtn.addEventListener('click', resetAllDashboardFilters);

      const qrFltBtn = $('qrFilterToggleBtn');
      if (qrFltBtn) {
        qrFltBtn.addEventListener('click', () => {
          state.qrFiltersOpen = !state.qrFiltersOpen;
          const bar = $('qrFilterBar');
          if (bar) bar.hidden = !state.qrFiltersOpen;
          qrFltBtn.setAttribute('aria-pressed', state.qrFiltersOpen ? 'true' : 'false');
          qrFltBtn.classList.toggle('is-active', state.qrFiltersOpen);
        });
      }
      const csvFltBtn = $('csvFilterToggleBtn');
      if (csvFltBtn) {
        csvFltBtn.addEventListener('click', () => {
          state.csvFiltersOpen = !state.csvFiltersOpen;
          const bar = $('csvFilterBar');
          if (bar) bar.hidden = !state.csvFiltersOpen;
          csvFltBtn.setAttribute('aria-pressed', state.csvFiltersOpen ? 'true' : 'false');
          csvFltBtn.classList.toggle('is-active', state.csvFiltersOpen);
        });
      }

      const qrExpBtn = $('qrExpandBtn');
      if (qrExpBtn) {
        qrExpBtn.addEventListener('click', () => {
          state.qrTall = !state.qrTall;
          const wrap = $('qrTableWrap');
          if (wrap) wrap.classList.toggle('is-tall', state.qrTall);
          qrExpBtn.setAttribute('aria-pressed', state.qrTall ? 'true' : 'false');
          qrExpBtn.classList.toggle('is-active', state.qrTall);
          qrExpBtn.textContent = state.qrTall ? 'compact height' : 'tall';
        });
      }
      const csvExpBtn = $('csvExpandBtn');
      if (csvExpBtn) {
        csvExpBtn.addEventListener('click', () => {
          state.csvTall = !state.csvTall;
          const wrap = $('csvTableWrap');
          if (wrap) wrap.classList.toggle('is-tall', state.csvTall);
          csvExpBtn.setAttribute('aria-pressed', state.csvTall ? 'true' : 'false');
          csvExpBtn.classList.toggle('is-active', state.csvTall);
          csvExpBtn.textContent = state.csvTall ? 'compact height' : 'tall';
        });
      }

      document.querySelectorAll('[data-qr-sort]').forEach((th) => {
        th.addEventListener('click', () => toggleSortColumn('qr', th.getAttribute('data-qr-sort') || ''));
      });
      document.querySelectorAll('[data-csv-sort]').forEach((th) => {
        th.addEventListener('click', () => toggleSortColumn('csv', th.getAttribute('data-csv-sort') || ''));
      });

      const sbSoundBtn = $('sbSoundBtn');
      if (sbSoundBtn) sbSoundBtn.addEventListener('click', toggleSoundAlerts);
      const shortcutsBtn = $('shortcutsBtn');
      if (shortcutsBtn) shortcutsBtn.addEventListener('click', () => setShortcutsModal(!state.shortcutsOpen));
      const cardPreviewCloseBtn = $('cardPreviewCloseBtn');
      if (cardPreviewCloseBtn) cardPreviewCloseBtn.addEventListener('click', closeCardPreviewModal);
      const cardPreviewModal = $('cardPreviewModal');
      if (cardPreviewModal) {
        cardPreviewModal.addEventListener('click', (e) => {
          if (e?.target === cardPreviewModal) closeCardPreviewModal();
        });
      }
      const shortcutsCloseBtn = $('shortcutsCloseBtn');
      if (shortcutsCloseBtn) shortcutsCloseBtn.addEventListener('click', () => setShortcutsModal(false));
      const shortcutsModal = $('shortcutsModal');
      if (shortcutsModal) {
        shortcutsModal.addEventListener('click', (e) => {
          if (e?.target === shortcutsModal) setShortcutsModal(false);
        });
      }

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
            if (state.cardPreviewOpen) { closeCardPreviewModal(); return; }
            if (state.shortcutsOpen) { setShortcutsModal(false); return; }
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
          if (key === '?') {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            setShortcutsModal(!state.shortcutsOpen);
          } else if (key === '/') {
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
        state.soundEnabled = localStorage.getItem('ttd_dash_sound') === '1';
      } catch (_) {}
      syncAlertsButton();
      syncSoundButton();
      syncSortHeaders('data-qr-sort', state.qrSort);
      syncSortHeaders('data-csv-sort', state.csvSort);
      syncResetFiltersButton();
      setViewMode('all');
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
