/* ═══════════════════════════════════════════════════════════════════════
 * mobile-nav-ui.js — Phone Bottom Navigation, Slide-Up Drawer & PWA Installer
 * - Bottom 5-item app bar on phones (Flotte, Carte, Vidange, AI/Vocal, Menu)
 * - Slide-up sheet giving 1-tap access to ALL sections + Live Voice + Road Alert
 * - Registers sw.js & handles "Installer sur le Téléphone" (PWA Home Screen icon)
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var deferredInstallPrompt = null;
  var activeTabId = 'dashboard';

  function $(id) { return document.getElementById(id); }

  function goTab(tabId) {
    activeTabId = tabId;
    closeMore();
    if (typeof window.switchTab === 'function') window.switchTab(tabId);
    else if (window.ui && typeof window.ui.switchTab === 'function') window.ui.switchTab(tabId);
    updateActiveHighlight();
  }

  function updateActiveHighlight() {
    var cur = document.querySelector('.tab-content.active');
    var curId = (cur && cur.id) || activeTabId;
    document.querySelectorAll('#mobileBottomNav .mbn-btn[data-mbn]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-mbn') === curId);
    });
  }

  function openMore() {
    var sh = $('mobileMoreSheet');
    if (sh) { renderMoreSheet(); sh.classList.add('open'); }
  }
  function closeMore() {
    var sh = $('mobileMoreSheet');
    if (sh) sh.classList.remove('open');
  }

  function renderMoreSheet() {
    var sh = $('mobileMoreSheet');
    if (!sh) return;
    var items = [
      { id: 'dashboard', ic: 'fa-truck', lbl: 'Flotte Live', col: '#1d4ed8' },
      { id: 'byWilaya', ic: 'fa-map-location-dot', lbl: 'Carte GPS', col: '#0284c7' },
      { id: 'vidangePageSection', ic: 'fa-oil-can', lbl: 'Vidanges', col: '#dc2626' },
      { id: 'vidangeSection', ic: 'fa-screwdriver-wrench', lbl: 'Maintenance', col: '#1e3a8a' },
      { id: 'maintenanceHistory', ic: 'fa-clock-rotate-left', lbl: 'Historique', col: '#881337' },
      { id: 'reports', ic: 'fa-gas-pump', lbl: 'Carburants', col: '#059669' },
      { id: 'disponibiliteSection', ic: 'fa-clipboard-list', lbl: 'Disponibilité', col: '#7c3aed' },
      { id: 'settings', ic: 'fa-gear', lbl: 'Paramètres', col: '#475569' }
    ];
    var pwaBanner = deferredInstallPrompt
      ? '<button type="button" onclick="MobileNavUI.installPwa()" style="width:100%;margin-top:10px;padding:11px;border-radius:12px;border:none;background:linear-gradient(135deg,#059669,#0284c7);color:#fff;font-weight:900;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px"><i class="fa-solid fa-mobile-screen-button"></i> 📲 Installer Douroub FleetOS sur l\'écran d\'accueil</button>'
      : '';

    sh.innerHTML =
      '<div class="mms-card" onclick="event.stopPropagation()">' +
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<b style="font-size:15px">📱 Navigation Douroub FleetOS</b>' +
          '<button type="button" onclick="MobileNavUI.closeMore()" style="border:none;background:rgba(15,23,42,.08);width:32px;height:32px;border-radius:10px;font-weight:900;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">' +
          '<button type="button" onclick="MobileNavUI.openVoice()" style="padding:11px;border-radius:12px;border:none;background:linear-gradient(135deg,#059669,#0284c7);color:#fff;font-weight:900;font-size:12.5px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px"><i class="fa-solid fa-headset"></i> Vocal Live (Darija)</button>' +
          '<button type="button" onclick="MobileNavUI.openHazard()" style="padding:11px;border-radius:12px;border:none;background:linear-gradient(135deg,#d97706,#ea580c);color:#fff;font-weight:900;font-size:12.5px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px"><i class="fa-solid fa-triangle-exclamation"></i> Route Coupée</button>' +
        '</div>' +
        pwaBanner +
        '<div class="mms-grid">' +
          items.map(function (it) {
            return '<button type="button" class="mms-tile" onclick="MobileNavUI.go(\'' + it.id + '\')">' +
              '<i class="fa-solid ' + it.ic + '" style="color:' + it.col + '"></i><span>' + it.lbl + '</span></button>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  function mountDom() {
    if (!$('mobileBottomNav')) {
      var nav = document.createElement('nav');
      nav.id = 'mobileBottomNav';
      nav.innerHTML =
        '<button type="button" class="mbn-btn active" data-mbn="dashboard" onclick="MobileNavUI.go(\'dashboard\')"><i class="fa-solid fa-truck"></i><span>Flotte</span></button>' +
        '<button type="button" class="mbn-btn" data-mbn="byWilaya" onclick="MobileNavUI.go(\'byWilaya\')"><i class="fa-solid fa-map-location-dot"></i><span>Carte</span></button>' +
        '<button type="button" class="mbn-btn" onclick="MobileNavUI.openAi()"><span class="mbn-ai-pill"><i class="fa-solid fa-wand-magic-sparkles"></i></span><span style="color:#4f46e5">Douroub AI</span></button>' +
        '<button type="button" class="mbn-btn" onclick="MobileNavUI.openVoice()"><i class="fa-solid fa-headset" style="color:#059669"></i><span>Vocal Live</span></button>' +
        '<button type="button" class="mbn-btn" onclick="MobileNavUI.openMore()"><i class="fa-solid fa-bars"></i><span>Menu</span></button>';
      document.body.appendChild(nav);
    }
    if (!$('mobileMoreSheet')) {
      var sh = document.createElement('div');
      sh.id = 'mobileMoreSheet';
      sh.onclick = closeMore;
      document.body.appendChild(sh);
    }
  }

  window.MobileNavUI = {
    go: goTab,
    openMore: openMore,
    closeMore: closeMore,
    openAi: function () { closeMore(); if (window.FleetAIChat && FleetAIChat.openFromHeader) FleetAIChat.openFromHeader(); },
    openVoice: function () { closeMore(); if (window.FleetVoiceOrb && FleetVoiceOrb.open) FleetVoiceOrb.open(); },
    openHazard: function () { closeMore(); if (window.FleetVoiceOrb && FleetVoiceOrb.openHazardModal) FleetVoiceOrb.openHazardModal(); },
    installPwa: async function () {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try { await deferredInstallPrompt.userChoice; } catch (_) {}
      deferredInstallPrompt = null;
      closeMore();
    }
  };

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  function init() {
    mountDom();
    setInterval(updateActiveHighlight, 1200);
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
