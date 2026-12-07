/* ═══════════════════════════════════════════════════════════════════════
 * FAREWELL & SHUTDOWN GATE — dedgps.site (Final Shutdown: 2026-12-19)
 * Front-of-site mandatory reading overlay; pops up once per session,
 * with permanent "Never show this again" deletion in localStorage.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var FOREVER_KEY = 'dedgps_farewell_20261219_never_v1';
  var SESSION_KEY = 'dedgps_farewell_20261219_once_v1';
  var SHUTDOWN_ISO = '2026-12-19T23:59:59+01:00';

  function shouldShow() {
    try {
      if (localStorage.getItem(FOREVER_KEY) === '1') return false;
      if (sessionStorage.getItem(SESSION_KEY) === '1') return false;
    } catch (_) {}
    return true;
  }

  function daysRemainingLabel() {
    var diff = new Date(SHUTDOWN_ISO).getTime() - Date.now();
    if (diff <= 0) return 'DERNIER JOUR DE SERVICE';
    var d = Math.ceil(diff / 86400000);
    return 'J - ' + d + ' avant la fin';
  }

  function injectCss() {
    if (document.getElementById('fwGateCss')) return;
    var st = document.createElement('style');
    st.id = 'fwGateCss';
    st.textContent = [
      '@keyframes fwFadeIn{from{opacity:0}to{opacity:1}}',
      '@keyframes fwCardUp{from{opacity:0;transform:translateY(22px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}',
      '@keyframes fwPulse{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,.45)}50%{box-shadow:0 0 0 8px rgba(245,158,11,0)}}',
      '.fw-ov{position:fixed;inset:0;z-index:250000;background:radial-gradient(circle at 50% 15%,rgba(30,41,59,.92),rgba(3,7,18,.97));backdrop-filter:blur(16px);display:flex;align-items:center;justify-content:center;padding:18px;animation:fwFadeIn .35s ease both;overflow-y:auto}',
      '.fw-card{position:relative;width:100%;max-width:650px;background:linear-gradient(165deg,#0f172a 0%,#090d16 100%);border:1px solid rgba(245,158,11,.38);border-radius:22px;padding:30px 32px;color:#f8fafc;box-shadow:0 30px 90px rgba(0,0,0,.8),0 0 60px rgba(245,158,11,.12);animation:fwCardUp .45s cubic-bezier(.16,1,.3,1) both;font-family:"Segoe UI",system-ui,sans-serif}',
      '.fw-card:before{content:"";position:absolute;top:0;left:28px;right:28px;height:3px;border-radius:0 0 6px 6px;background:linear-gradient(90deg,transparent,#f59e0b,#ef4444,#f59e0b,transparent)}',
      '.fw-top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px}',
      '.fw-badge{display:inline-flex;align-items:center;gap:7px;padding:5px 13px;border-radius:999px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.45);color:#fbbf24;font-size:11px;font-weight:800;letter-spacing:.9px;text-transform:uppercase;animation:fwPulse 2.4s infinite}',
      '.fw-date{font-size:11.5px;font-weight:800;color:#fca5a5;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.38);padding:5px 12px;border-radius:999px;letter-spacing:.6px}',
      '.fw-title{margin:0 0 14px;font-size:24px;font-weight:900;line-height:1.25;background:linear-gradient(90deg,#ffffff,#fde68a);-webkit-background-clip:text;-webkit-text-fill-color:transparent}',
      '.fw-prose{font-size:14px;line-height:1.7;color:#cbd5e1;margin:0 0 12px}',
      '.fw-prose b{color:#ffffff}',
      '.fw-warn{margin:18px 0;padding:16px 18px;border-radius:14px;background:rgba(239,68,68,.09);border:1px solid rgba(239,68,68,.38);border-left:4px solid #ef4444}',
      '.fw-warn h4{margin:0 0 8px;font-size:12.5px;font-weight:900;letter-spacing:.6px;text-transform:uppercase;color:#fca5a5;display:flex;align-items:center;gap:8px}',
      '.fw-list{margin:8px 0 0;padding-left:18px;font-size:13px;line-height:1.65;color:#e2e8f0}',
      '.fw-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:22px;padding-top:16px;border-top:1px solid rgba(255,255,255,.1)}',
      '.fw-btn{padding:11px 20px;border-radius:11px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;transition:.18s;display:inline-flex;align-items:center;gap:8px;border:none}',
      '.fw-btn.enter{background:linear-gradient(135deg,#f59e0b,#ea580c);color:#fff;box-shadow:0 6px 20px rgba(234,88,12,.38)}',
      '.fw-btn.enter:hover:not([disabled]){transform:translateY(-1px);filter:brightness(1.06)}',
      '.fw-btn.enter[disabled]{opacity:.55;cursor:not-allowed;filter:grayscale(.3)}',
      '.fw-btn.never{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.18);color:#94a3b8;font-size:12px;font-weight:700;padding:10px 15px}',
      '.fw-btn.never:hover:not([disabled]){background:rgba(239,68,68,.15);border-color:rgba(239,68,68,.45);color:#fca5a5}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function closeGate(forever) {
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
      if (forever) localStorage.setItem(FOREVER_KEY, '1');
    } catch (_) {}
    var el = document.getElementById('fwGateOv');
    if (el) {
      el.style.transition = 'opacity .25s ease';
      el.style.opacity = '0';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }
  }

  function showGate() {
    if (!shouldShow() || document.getElementById('fwGateOv')) return;
    injectCss();

    var ov = document.createElement('div');
    ov.id = 'fwGateOv';
    ov.className = 'fw-ov';
    ov.innerHTML =
      '<div class="fw-card" role="dialog" aria-modal="true">' +
        '<div class="fw-top">' +
          '<span class="fw-badge"><i class="fa-solid fa-satellite-dish"></i> Avis Officiel · dedgps.site</span>' +
          '<span class="fw-date"><i class="fa-solid fa-clock"></i> ' + daysRemainingLabel() + '</span>' +
        '</div>' +
        '<h2 class="fw-title">Fin de la solution dedgps.site</h2>' +
        '<p class="fw-prose">' +
          'Nous vous informons que la solution <b>dedgps.site</b> prendra fin le <b>19 décembre 2026</b>. Merci à toute l\'équipe <b>Douroub El Djazair</b> pour cette année de collaboration.' +
        '</p>' +
        '<div class="fw-warn">' +
          '<h4><i class="fa-solid fa-triangle-exclamation"></i> Pensez à télécharger vos données</h4>' +
          '<div style="font-size:13px;color:#fecaca;line-height:1.55">Après le <b>19/12/2026</b>, les données ne seront plus accessibles. Merci d\'exporter vos historiques, rapports et documents avant cette date.</div>' +
        '</div>' +
        '<div class="fw-foot">' +
          '<button type="button" id="fwBtnNever" class="fw-btn never" disabled><i class="fa-solid fa-eye-slash"></i> Ne plus jamais afficher ce message</button>' +
          '<button type="button" id="fwBtnEnter" class="fw-btn enter" disabled><i class="fa-solid fa-hourglass-half"></i> Lecture en cours (3s)…</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(ov);

    var left = 3;
    var btnEnter = document.getElementById('fwBtnEnter');
    var btnNever = document.getElementById('fwBtnNever');
    if (btnEnter) btnEnter.disabled = true;
    if (btnNever) btnNever.disabled = true;
    var timer = setInterval(function () {
      left--;
      if (left > 0) {
        if (btnEnter) btnEnter.innerHTML = '<i class="fa-solid fa-hourglass-half"></i> Lecture en cours (' + left + 's)…';
      } else {
        clearInterval(timer);
        if (btnEnter) {
          btnEnter.disabled = false;
          btnEnter.innerHTML = 'J\'ai lu et compris — Accéder au site <i class="fa-solid fa-arrow-right"></i>';
          btnEnter.onclick = function () { closeGate(false); };
        }
        if (btnNever) {
          btnNever.disabled = false;
          btnNever.onclick = function () { closeGate(true); };
        }
      }
    }, 1000);
  }

  window.FarewellNotice = { show: showGate, reset: function () { try { localStorage.removeItem(FOREVER_KEY); sessionStorage.removeItem(SESSION_KEY); } catch (_) {} showGate(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showGate);
  else setTimeout(showGate, 120);
})();
