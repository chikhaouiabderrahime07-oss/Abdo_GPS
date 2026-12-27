/* ═══════════════════════════════════════════════════════════════════════
 * ai-chatbot-ui.js v4 — Compact, Hideable, Voice & Vision Fleet Copilot
 * - Small bottom-right pill with Hide & Close + always-on Top Header button
 * - Voice conversation mode (Talk via Mic + Auto-Speak Reply in FR/AR/EN)
 * - Image / Receipt upload (Gemini Vision for Naftal tickets / odometers)
 * - 22+ Autonomous Tools: Full 360° Dossier, Station Refuels, Region Visits,
 *   Map History Auto-Draw, OSRM Gasoil Routes, Multi-Sheet Excel & PDF!
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STORAGE_KEY = 'douroub_ai_sessions_v4';
  var HIDDEN_KEY = 'douroub_ai_fab_hidden';
  var PERSONAS = [
    { id: 'expert', label: '🧠 Expert' },
    { id: 'dispatcher', label: '🛣️ Trajets' },
    { id: 'analyst', label: '📊 Excel' },
    { id: 'atelier', label: '🔧 Atelier' },
    { id: 'concise', label: '⚡ Concis' }
  ];
  var QUICK_PROMPTS = [
    { ic: '📁', lbl: 'Dossier 360° T001', q: 'Donne-moi le dossier complet du camion T001 : tout l\'historique vidanges, sa consommation totale gasoil par station et génère l\'Excel complet.' },
    { ic: '📍', lbl: 'Accès Région Biskra (30j)', q: 'Fais-moi un rapport complet : combien de fois le camion T001 a accédé à la région de Biskra sur les 30 derniers jours ? Avec Excel.' },
    { ic: '⛽', lbl: 'Pleins Station Batna', q: 'Combien de fois les camions ont fait le plein dans la région/station de Batna sur les 90 derniers jours ? Classe par camion.' },
    { ic: '🗺️', lbl: 'Historique T001 sur Carte', q: 'Trace l\'historique GPS complet de T001 des 2 derniers jours sur la carte avec arrêts et pleins.' },
    { ic: '⚡', lbl: 'T001 & T002 → Biskra + Excel', q: 'Calcule le gasoil nécessaire (distance route exacte) pour T001 et T002 vers Biskra, trace sur la carte et génère l\'Excel.' },
    { ic: '📄', lbl: 'Docs Expirés & Vidanges', q: 'Vérifie tous les documents véhicules expirés/bientôt expirés et les vidanges en retard, puis génère un PDF récapitulatif.' }
  ];
  var SLASH_CMDS = [
    { cmd: '/dossier', desc: 'Dossier 360° complet (vidanges + gasoil + docs + Excel)', tpl: 'Donne-moi le dossier 360° complet de T001 (tout l\'historique vidanges, consommation gasoil totale, documents) + Excel.' },
    { cmd: '/region', desc: 'Compter les accès à une région/wilaya (ex: Biskra)', tpl: 'Combien de fois T001 a accédé à la région de Biskra ces 30 derniers jours ? Donne un rapport détaillé + Excel.' },
    { cmd: '/station', desc: 'Compter les pleins faits dans une station/ville', tpl: 'Combien de fois T001 a fait le plein à la station Batna sur les 90 derniers jours ?' },
    { cmd: '/historique', desc: 'Tracer le parcours GPS complet sur la carte', tpl: 'Trace l\'historique GPS complet de T001 des 2 derniers jours sur la carte.' },
    { cmd: '/gasoil', desc: 'Calcul distance route & gasoil vers une wilaya + Excel', tpl: 'Combien de gasoil faut-il pour T001 et T002 vers Biskra ? Trace sur la carte + Excel.' },
    { cmd: '/vidanges', desc: 'Retards & alertes vidanges + Excel', tpl: 'Liste tous les camions en retard ou en alerte de vidange avec un planning Excel.' },
    { cmd: '/docs', desc: 'Documents véhicules expirés ou à renouveler', tpl: 'Quels documents véhicules sont expirés ou expirent bientôt ? Génère un Excel.' },
    { cmd: '/vol', desc: 'Scan anti-vol / chutes anormales de gasoil', tpl: 'Scanne les traces GPS pour détecter les vols ou chutes anormales de gasoil sur les 5 derniers jours.' }
  ];

  var S = {
    open: false,
    wide: false,
    fabHidden: localStorage.getItem(HIDDEN_KEY) === '1',
    autoExec: true,
    voiceReply: false,
    listening: false,
    loading: false,
    persona: 'expert',
    pendingImage: null, // { dataUrl, mimeType, name }
    status: { ready: false, mode: 'local-fallback', model: 'gemini-3.5-flash', toolCount: 22, pool: {} },
    sessions: [],
    activeSessionId: ''
  };
  var pulseDismissed = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }

  function welcomeMsg() {
    return {
      role: 'model',
      text: 'Salut ! 👋 Je suis **Douroub AI** (22 outils + Vision + Vocal).\n\nExemples complexes que je gère en direct :\n- 📁 *« Tout l\'historique vidanges + consommation totale gasoil de T001 + Excel »*\n- 📍 *« Combien de fois T001 est allé dans la région de Biskra ce mois ? »*\n- ⛽ *« Combien de pleins T001 a fait à la station Batna ? »*\n- 📷 *Envoie une photo d\'un reçu Naftal ou compteur km !*',
      downloads: [], actions: [], uiCommands: [], steps: [], followUps: [], ts: Date.now()
    };
  }

  function createSession(title) {
    var id = 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    var sess = { id: id, title: title || 'Discussion', messages: [welcomeMsg()], updatedAt: Date.now() };
    S.sessions.unshift(sess);
    if (S.sessions.length > 12) S.sessions.length = 12;
    S.activeSessionId = id;
    saveSessions();
    return sess;
  }

  function currentSession() {
    return S.sessions.find(function (s) { return s.id === S.activeSessionId; }) || S.sessions[0] || createSession('Copilote Flotte');
  }

  function loadSessions() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) { S.sessions = parsed; S.activeSessionId = parsed[0].id; return; }
      }
    } catch (_) {}
    createSession('Copilote Flotte');
  }

  function saveSessions() {
    try {
      var light = S.sessions.slice(0, 10).map(function (s) {
        return {
          id: s.id, title: s.title, updatedAt: s.updatedAt,
          messages: s.messages.slice(-22).map(function (m) {
            return Object.assign({}, m, {
              imgPreview: undefined,
              uiCommands: (m.uiCommands || []).map(function (c) {
                return c.type === 'draw_truck_history' ? Object.assign({}, c, { payload: null, expired: true }) : c;
              })
            });
          })
        };
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(light));
    } catch (_) {}
  }

  function renderMarkdown(md) {
    var lines = String(md || '').split('\n');
    var out = [], inTbl = false, tblRows = [];
    var inlineMd = function (s) {
      return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/`([^`]+)`/g, '<code>$1</code>');
    };
    var flushTbl = function () {
      if (!inTbl) return;
      inTbl = false;
      if (tblRows.length >= 2) {
        var hdr = tblRows[0].map(function (c) { return '<th>' + inlineMd(c) + '</th>'; }).join('');
        var body = tblRows.slice(2).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inlineMd(c) + '</td>'; }).join('') + '</tr>'; }).join('');
        out.push('<div class="fai-tbl-w"><table class="fai-tbl"><thead><tr>' + hdr + '</tr></thead><tbody>' + body + '</tbody></table></div>');
      }
      tblRows = [];
    };
    lines.forEach(function (line) {
      var tr = line.trim();
      if (/^\|.*\|$/.test(tr)) { inTbl = true; tblRows.push(tr.slice(1, -1).split('|').map(function (c) { return c.trim(); })); return; }
      flushTbl();
      if (/^###\s+/.test(tr)) out.push('<div class="fai-h3">' + inlineMd(tr.replace(/^###\s+/, '')) + '</div>');
      else if (/^##\s+/.test(tr)) out.push('<div class="fai-h2">' + inlineMd(tr.replace(/^##\s+/, '')) + '</div>');
      else if (/^>\s+/.test(tr)) out.push('<div class="fai-quote">' + inlineMd(tr.replace(/^>\s+/, '')) + '</div>');
      else if (/^[-•*]\s+/.test(tr)) out.push('<div class="fai-li">• ' + inlineMd(tr.replace(/^[-•*]\s+/, '')) + '</div>');
      else if (tr === '') out.push('<div style="height:5px"></div>');
      else out.push('<div>' + inlineMd(tr) + '</div>');
    });
    flushTbl();
    return out.join('');
  }

  function openAppTab(tabKey) {
    var map = { map: 'byWilaya', dashboard: 'dashboard', vidange: 'vidangePageSection', reports_gasoil: 'reports', maintenance: 'maintenanceSection', disponibilite: 'disponibiliteSection', settings: 'settings' };
    var target = map[tabKey] || tabKey || 'dashboard';
    if (typeof switchTab === 'function') switchTab(target);
    else if (window.ui && ui.switchTab) ui.switchTab(target);
  }

  function executeUiCommand(cmd) {
    if (!cmd) return;
    if (cmd.type === 'draw_truck_history') {
      if (!cmd.payload || !cmd.payload.coords || cmd.payload.coords.length < 2) { toast('Relancez la demande pour recharger la trace GPS.', 'info'); return; }
      openAppTab('map');
      S.wide = false;
      renderAll();
      var p = cmd.payload, tries = 0;
      var drawNow = function () {
        tries++;
        if (window.AlgeriaMap && window.AlgeriaMap.map && typeof window.AlgeriaMap.drawRoute === 'function') {
          window.AlgeriaMap.drawRoute(p.points || [], p.coords || []);
          if (p.refills && p.refills.length && window.AlgeriaMap.addRefillMarkers) window.AlgeriaMap.addRefillMarkers(p.refills);
          if (p.stops && p.stops.length && window.AlgeriaMap.addStopMarkers) window.AlgeriaMap.addStopMarkers(p.stops);
          if (window.AlgeriaMap.updateStats) window.AlgeriaMap.updateStats({ distance: p.distanceKm || 0, fuel: p.fuelLiters || 0 });
          toast('🗺️ Parcours ' + p.truckName + ' tracé (' + p.distanceKm + ' km) !', 'success');
        } else if (tries < 15) setTimeout(drawNow, 350);
      };
      setTimeout(drawNow, 450);
      return;
    }
    if (cmd.type === 'draw_trip_routes' && cmd.payload) {
      openAppTab('map');
      S.wide = false;
      renderAll();
      setTimeout(function () {
        if (window.MapPlus && cmd.payload.trucks && cmd.payload.trucks.length) {
          window.MapPlus.selectByNames(cmd.payload.trucks);
          window.MapPlus.openDestFuelModal();
          setTimeout(function () {
            var sel = $('ampDestSel');
            if (sel && cmd.payload.destination) {
              var low = String(cmd.payload.destination).toLowerCase();
              for (var i = 0; i < sel.options.length; i++) {
                if (sel.options[i].text.toLowerCase().indexOf(low) >= 0) { sel.selectedIndex = i; break; }
              }
            }
            if ($('ampRoundTrip')) $('ampRoundTrip').checked = !!cmd.payload.roundTrip;
            window.MapPlus.runDestFuelCalc();
          }, 120);
        }
      }, 450);
      return;
    }
    if (cmd.type === 'navigate' && cmd.payload) {
      openAppTab(cmd.payload.target);
      if (cmd.payload.target === 'map' && cmd.payload.trucks && cmd.payload.trucks.length) {
        setTimeout(function () { if (window.MapPlus) window.MapPlus.selectByNames(cmd.payload.trucks); }, 450);
      }
    }
  }

  function injectCss() {
    if ($('faiCss')) return;
    var st = document.createElement('style');
    st.id = 'faiCss';
    st.textContent = [
      '#faiDockPill{position:fixed;right:16px;bottom:14px;z-index:99800;display:flex;align-items:center;gap:4px;background:rgba(15,23,42,.92);backdrop-filter:blur(10px);border:1px solid rgba(168,85,247,.5);border-radius:999px;padding:4px 6px 4px 12px;box-shadow:0 8px 26px rgba(79,70,229,.42)}',
      '#faiFabBtn{background:none;border:none;color:#fff;font-weight:800;font-size:12px;display:inline-flex;align-items:center;gap:7px;cursor:pointer;padding:4px 4px;font-family:inherit}',
      '#faiHideFabBtn{width:24px;height:24px;border-radius:50%;border:none;background:rgba(255,255,255,.08);color:#94a3b8;font-size:11px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}',
      '#faiHideFabBtn:hover{background:rgba(239,68,68,.25);color:#fca5a5}',
      '#faiDrawer{position:fixed;right:16px;bottom:62px;z-index:99810;width:392px;max-width:calc(100vw - 24px);height:530px;max-height:calc(100vh - 96px);background:#0f172a;color:#f8fafc;border:1px solid rgba(139,92,246,.48);border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.68);display:none;flex-direction:column;overflow:hidden;transition:width .2s,height .2s}',
      '#faiDrawer.wide{width:880px;height:82vh;bottom:20px;right:20px}',
      '.fai-head{padding:10px 13px;background:linear-gradient(135deg,#1e1b4b,#312e81 55%,#4c1d95);display:flex;align-items:center;justify-content:space-between;gap:6px;border-bottom:1px solid rgba(255,255,255,.12)}',
      '.fai-subbar{display:flex;gap:5px;padding:6px 10px;align-items:center;background:#0d1323;border-bottom:1px solid rgba(255,255,255,.08)}',
      '.fai-personas{display:flex;gap:4px;padding:6px 10px;overflow-x:auto;background:#111827;border-bottom:1px solid rgba(255,255,255,.08);scrollbar-width:none}',
      '.fai-pbtn{padding:3.5px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#cbd5e1;font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.fai-pbtn.on{background:linear-gradient(135deg,#6366f1,#a855f7);border-color:transparent;color:#fff}',
      '#faiMsgs{flex:1;overflow-y:auto;padding:11px;display:flex;flex-direction:column;gap:10px;background:#0b1120}',
      '.fai-msg{max-width:94%;padding:10px 12px;border-radius:14px;font-size:12px;line-height:1.5;word-break:break-word}',
      '.fai-msg.user{align-self:flex-end;background:linear-gradient(135deg,#0284c7,#4f46e5);color:#fff;border-bottom-right-radius:4px}',
      '.fai-msg.model{align-self:flex-start;background:#151f33;border:1px solid rgba(255,255,255,.1);color:#e2e8f0;border-bottom-left-radius:4px}',
      '.fai-steps{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:7px;padding-bottom:6px;border-bottom:1px dashed rgba(255,255,255,.1)}',
      '.fai-step{font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);color:#6ee7b7}',
      '.fai-h2,.fai-h3{font-weight:900;color:#38bdf8;margin:4px 0 5px;font-size:13px}',
      '.fai-quote{margin-top:6px;padding:6px 9px;border-left:3px solid #a855f7;background:rgba(168,85,247,.1);border-radius:6px;font-size:11px;color:#cbd5e1}',
      '.fai-li{padding-left:5px;margin:2px 0}',
      '.fai-tbl-w{overflow-x:auto;margin:7px 0;border:1px solid rgba(255,255,255,.12);border-radius:9px}',
      '.fai-tbl{width:100%;border-collapse:collapse;font-size:10.5px}',
      '.fai-tbl th{background:#1e293b;color:#93c5fd;padding:5px 7px;text-align:left;white-space:nowrap}',
      '.fai-tbl td{padding:5px 7px;border-top:1px solid rgba(255,255,255,.07);white-space:nowrap}',
      '.fai-dl{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.45);text-decoration:none;color:#ecfdf5}',
      '.fai-act-row{display:flex;gap:5px;flex-wrap:wrap;margin-top:7px}',
      '.fai-act-chip{padding:4.5px 9px;border-radius:8px;border:1px solid rgba(56,189,248,.45);background:rgba(56,189,248,.14);color:#7dd3fc;font-size:10.5px;font-weight:700;cursor:pointer}',
      '.fai-act-chip.ok{border-color:rgba(16,185,129,.5);background:rgba(16,185,129,.16);color:#6ee7b7}',
      '.fai-prompts{display:flex;gap:5px;padding:6px 10px;overflow-x:auto;background:#0f172a;border-top:1px solid rgba(255,255,255,.08);scrollbar-width:none}',
      '.fai-qchip{padding:4px 9px;border-radius:999px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.04);color:#cbd5e1;font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.fai-qchip:hover{border-color:#a855f7;color:#fff;background:rgba(168,85,247,.16)}',
      '.fai-foot{padding:8px 10px;background:#111827;border-top:1px solid rgba(255,255,255,.1);display:flex;gap:6px;align-items:center}',
      '#faiInput{flex:1;padding:8px 11px;border-radius:10px;border:1px solid rgba(255,255,255,.15);background:#0b1120;color:#f8fafc;font-size:12px;outline:none;font-family:inherit;min-width:0}',
      '#faiInput:focus{border-color:#a855f7}',
      '.fai-icon-btn{width:31px;height:31px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#e2e8f0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:12px}',
      '.fai-send{background:linear-gradient(135deg,#6366f1,#a855f7);border:none;color:#fff}',
      '#faiPulse{position:fixed;right:16px;bottom:62px;z-index:99795;max-width:275px;background:rgba(15,23,42,.95);backdrop-filter:blur(12px);border:1px solid rgba(168,85,247,.5);border-radius:14px;padding:9px 11px;color:#f8fafc;box-shadow:0 12px 34px rgba(0,0,0,.55);display:none}',
      '#faiSlashMenu{position:absolute;left:10px;right:10px;bottom:52px;z-index:30;background:#151f33;border:1px solid rgba(168,85,247,.5);border-radius:11px;padding:5px;display:none;flex-direction:column;gap:2px;box-shadow:0 12px 32px rgba(0,0,0,.6)}',
      '.fai-slash-item{padding:6px 9px;border-radius:7px;cursor:pointer;display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#e2e8f0}',
      '.fai-slash-item:hover{background:rgba(168,85,247,.22);color:#fff}',
      '.fai-follow-row{display:flex;gap:4px;flex-wrap:wrap;margin-top:8px;padding-top:7px;border-top:1px dashed rgba(255,255,255,.1)}',
      '.fai-fchip{padding:3.5px 8px;border-radius:999px;border:1px solid rgba(168,85,247,.42);background:rgba(168,85,247,.12);color:#ddd6fe;font-size:10px;font-weight:700;cursor:pointer}',
      '.fai-mtools{display:flex;gap:5px;align-items:center;justify-content:flex-end;margin-top:5px;font-size:9.5px;color:#64748b}',
      '.fai-mtbtn{background:none;border:none;color:#94a3b8;cursor:pointer;font-size:10.5px;padding:2px 4px;border-radius:4px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureDom() {
    injectCss();
    if (!$('faiDockPill')) {
      var pill = document.createElement('div');
      pill.id = 'faiDockPill';
      pill.innerHTML =
        '<button id="faiFabBtn" type="button" onclick="FleetAIChat.toggle()">' +
          '<i class="fa-solid fa-wand-magic-sparkles" style="color:#c084fc"></i>' +
          '<span>AI</span>' +
          '<span id="faiBadgeDot" style="width:7px;height:7px;border-radius:50%;background:#34d399;display:inline-block"></span>' +
        '</button>' +
        '<button id="faiHideFabBtn" type="button" title="Masquer en bas (toujours accessible en haut)" onclick="FleetAIChat.hideBottomWidget()"><i class="fa-solid fa-eye-slash"></i></button>';
      document.body.appendChild(pill);
    }
    if (!$('faiPulse')) {
      var p = document.createElement('div'); p.id = 'faiPulse'; document.body.appendChild(p);
    }
    if (!$('faiDrawer')) {
      var d = document.createElement('div'); d.id = 'faiDrawer'; document.body.appendChild(d);
    }
    if (!$('faiImgInput')) {
      var fi = document.createElement('input');
      fi.id = 'faiImgInput'; fi.type = 'file'; fi.accept = 'image/*'; fi.style.display = 'none';
      fi.onchange = handleImagePick;
      document.body.appendChild(fi);
    }
  }

  function renderAll() {
    ensureDom();
    var pill = $('faiDockPill');
    if (pill) pill.style.display = S.fabHidden ? 'none' : 'flex';
    var d = $('faiDrawer');
    d.style.display = S.open ? 'flex' : 'none';
    d.className = S.wide ? 'wide' : '';
    d.style.bottom = S.fabHidden ? '16px' : '62px';
    if (!S.open) return;

    var sess = currentSession();
    var pool = (S.status && S.status.pool) || {};
    var poolTxt = pool.totalKeys ? ('🔑 ' + (pool.healthyKeys || 0) + '/' + pool.totalKeys) : 'Local';
    var statusTxt = S.status.ready ? ('🟢 ' + (S.status.model || 'Gemini') + ' · ' + poolTxt) : '🟡 Mode Local';

    d.innerHTML =
      '<div class="fai-head">' +
        '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
          '<span style="width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,.14);display:inline-flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0"><i class="fa-solid fa-robot"></i></span>' +
          '<div style="min-width:0"><div style="font-size:13px;font-weight:900;white-space:nowrap">Douroub AI</div>' +
          '<div style="font-size:10px;color:#c4b5fd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + statusTxt + '</div></div>' +
        '</div>' +
        '<div style="display:flex;gap:4px">' +
          '<button class="fai-icon-btn" style="width:27px;height:27px" title="Clés API (Paramètres)" onclick="FleetAIChat.openSettings()"><i class="fa-solid fa-key"></i></button>' +
          '<button class="fai-icon-btn" style="width:27px;height:27px" title="' + (S.fabHidden ? 'Réafficher bouton en bas' : 'Masquer bouton en bas') + '" onclick="FleetAIChat.toggleFabHidden()"><i class="fa-solid ' + (S.fabHidden ? 'fa-eye' : 'fa-eye-slash') + '"></i></button>' +
          '<button class="fai-icon-btn" style="width:27px;height:27px" title="Agrandir / Réduire" onclick="FleetAIChat.toggleWide()"><i class="fa-solid ' + (S.wide ? 'fa-compress' : 'fa-expand') + '"></i></button>' +
          '<button class="fai-icon-btn" style="width:27px;height:27px" title="Fermer" onclick="FleetAIChat.close()"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="fai-subbar">' +
        '<select onchange="FleetAIChat.switchSession(this.value)" style="flex:1;min-width:0;padding:4px 7px;border-radius:7px;border:1px solid rgba(255,255,255,.14);background:#151f33;color:#e2e8f0;font-size:10.5px;outline:none">' +
          S.sessions.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === sess.id ? ' selected' : '') + '>💬 ' + esc(s.title) + '</option>'; }).join('') +
        '</select>' +
        '<button type="button" class="fai-pbtn" onclick="FleetAIChat.newSession()" title="Nouveau chat">+</button>' +
        '<label style="display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:700;color:' + (S.autoExec ? '#34d399' : '#94a3b8') + ';cursor:pointer" title="Tracer automatiquement sur carte"><input type="checkbox" ' + (S.autoExec ? 'checked' : '') + ' onchange="FleetAIChat.toggleAutoExec(this.checked)" style="accent-color:#10b981">🗺️</label>' +
        '<label style="display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:700;color:' + (S.voiceReply ? '#38bdf8' : '#94a3b8') + ';cursor:pointer" title="Réponse vocale automatique"><input type="checkbox" ' + (S.voiceReply ? 'checked' : '') + ' onchange="FleetAIChat.toggleVoiceReply(this.checked)" style="accent-color:#38bdf8">🔊</label>' +
      '</div>' +
      '<div class="fai-personas">' +
        PERSONAS.map(function (p) { return '<button type="button" class="fai-pbtn' + (S.persona === p.id ? ' on' : '') + '" onclick="FleetAIChat.setPersona(\'' + p.id + '\')">' + p.label + '</button>'; }).join('') +
      '</div>' +
      '<div id="faiMsgs">' +
        sess.messages.map(function (m, idx) {
          var stepsHtml = (m.steps && m.steps.length) ? '<div class="fai-steps">' + m.steps.map(function (st) { return '<span class="fai-step">✓ ' + esc(st) + '</span>'; }).join('') + '</div>' : '';
          var imgHtml = m.imgPreview ? '<img src="' + m.imgPreview + '" style="max-width:160px;max-height:110px;border-radius:8px;margin-bottom:6px;display:block;border:1px solid rgba(255,255,255,.2)">' : '';
          var dlHtml = (m.downloads || []).map(function (dl) {
            return '<a class="fai-dl" href="' + baseUrl() + esc(dl.downloadUrl) + '" download="' + esc(dl.filename) + '">' +
              '<div style="display:flex;align-items:center;gap:8px"><i class="fa-solid fa-file-excel" style="font-size:18px;color:#34d399"></i>' +
              '<div><div style="font-weight:800;font-size:11.5px">' + esc(dl.filename) + '</div><div style="font-size:9.5px;color:#a7f3d0">' + (dl.rowCount || 0) + ' ligne(s) · Télécharger</div></div></div>' +
              '<i class="fa-solid fa-download" style="color:#34d399"></i></a>';
          }).join('');
          var cmdBtns = (m.uiCommands || []).filter(function (c) { return !c.expired; }).map(function (c, ci) {
            return '<button type="button" class="fai-act-chip ok" onclick="FleetAIChat.replayCmd(' + idx + ',' + ci + ')">' + esc(c.label || 'Carte') + '</button>';
          }).join('');
          var actBtns = (m.actions || []).map(function (a, ai) {
            var cls = (a.type === 'declare_vidange' || a.type === 'log_refuel' || a.type === 'download_pdf') ? 'fai-act-chip ok' : 'fai-act-chip';
            return '<button type="button" class="' + cls + '" onclick="FleetAIChat.runAction(' + idx + ',' + ai + ')">' + esc(a.label) + '</button>';
          }).join('');
          var rowHtml = (cmdBtns || actBtns) ? '<div class="fai-act-row">' + cmdBtns + actBtns + '</div>' : '';
          var isLast = idx === sess.messages.length - 1;
          var followHtml = (isLast && m.role === 'model' && m.followUps && m.followUps.length)
            ? '<div class="fai-follow-row">' + m.followUps.map(function (f, fi) { return '<button type="button" class="fai-fchip" onclick="FleetAIChat.runFollowUp(' + idx + ',' + fi + ')">' + esc(f.lbl) + '</button>'; }).join('') + '</div>' : '';
          var toolsBar = m.role === 'model'
            ? '<div class="fai-mtools">' +
                (m.keyLabel ? '<span>🔑 ' + esc(m.keyLabel) + '</span>' : '') +
                '<button type="button" class="fai-mtbtn" title="Copier" onclick="FleetAIChat.copyMsg(' + idx + ')"><i class="fa-regular fa-copy"></i></button>' +
                '<button type="button" class="fai-mtbtn" title="Écouter" onclick="FleetAIChat.speakMsg(' + idx + ')"><i class="fa-solid fa-volume-high"></i></button>' +
              '</div>' : '';
          return '<div class="fai-msg ' + m.role + '">' + stepsHtml + imgHtml + (m.role === 'user' ? esc(m.text) : renderMarkdown(m.text)) + dlHtml + rowHtml + followHtml + toolsBar + '</div>';
        }).join('') +
        (S.loading ? '<div class="fai-msg model" style="color:#c4b5fd"><i class="fa-solid fa-sparkles fa-spin"></i> Analyse GPS, base flotte &amp; calculs en cours…</div>' : '') +
      '</div>' +
      '<div id="faiSlashMenu"></div>' +
      (S.pendingImage ? '<div style="padding:5px 10px;background:#151f33;border-top:1px solid rgba(168,85,247,.35);display:flex;align-items:center;gap:8px;font-size:11px"><img src="' + S.pendingImage.dataUrl + '" style="width:28px;height:28px;object-fit:cover;border-radius:5px"><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📷 ' + esc(S.pendingImage.name) + '</span><button type="button" onclick="FleetAIChat.clearImg()" style="background:none;border:none;color:#f87171;cursor:pointer">✕</button></div>' : '') +
      '<div class="fai-prompts">' +
        QUICK_PROMPTS.map(function (qp, i) { return '<button type="button" class="fai-qchip" onclick="FleetAIChat.sendQuick(' + i + ')">' + qp.ic + ' ' + esc(qp.lbl) + '</button>'; }).join('') +
      '</div>' +
      '<div class="fai-foot">' +
        '<button type="button" class="fai-icon-btn" title="Joindre photo (reçu Naftal, compteur, doc)" onclick="document.getElementById(\'faiImgInput\').click()"><i class="fa-solid fa-camera"></i></button>' +
        '<button type="button" id="faiMicBtn" class="fai-icon-btn" style="' + (S.listening ? 'background:#ef4444;color:#fff;border-color:#ef4444' : '') + '" title="Parler à l\'IA (auto-envoi &amp; réponse vocale)" onclick="FleetAIChat.toggleVoice()"><i class="fa-solid fa-microphone"></i></button>' +
        '<input id="faiInput" type="text" placeholder="Tapez / ou parlez à Douroub AI…" oninput="FleetAIChat.onInput(this.value)" onkeydown="if(event.key===\'Enter\')FleetAIChat.send()">' +
        '<button type="button" class="fai-icon-btn fai-send" onclick="FleetAIChat.send()"' + (S.loading ? ' disabled' : '') + '><i class="fa-solid fa-paper-plane"></i></button>' +
      '</div>';

    var box = $('faiMsgs');
    if (box) box.scrollTop = box.scrollHeight;
  }

  function handleImagePick(ev) {
    var f = ev.target && ev.target.files && ev.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      S.pendingImage = { dataUrl: rd.result, mimeType: f.type || 'image/jpeg', name: f.name };
      renderAll();
    };
    rd.readAsDataURL(f);
    ev.target.value = '';
  }

  async function refreshStatus() {
    try {
      var r = await fetch(baseUrl() + '/api/ai/status', { headers: { 'x-access-code': accessCode() } });
      if (r.ok) S.status = await r.json();
    } catch (_) {}
    var dot = $('faiBadgeDot');
    if (dot) dot.style.background = S.status.ready ? '#34d399' : '#fbbf24';
    if (S.open) renderAll();
  }

  function speakText(text) {
    if (!text || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    var clean = String(text).replace(/[#*`|>_-]+/g, ' ').replace(/\s+/g, ' ').slice(0, 750);
    var u = new SpeechSynthesisUtterance(clean);
    u.lang = /[\u0600-\u06FF]/.test(clean) ? 'ar-DZ' : 'fr-FR';
    window.speechSynthesis.speak(u);
  }

  async function send(customText, fromVoice) {
    if (S.loading) return;
    var inp = $('faiInput');
    var txt = (customText !== undefined ? customText : (inp ? inp.value : '')).trim();
    var img = S.pendingImage;
    if (!txt && !img) return;
    if (inp) inp.value = '';
    S.pendingImage = null;

    var sess = currentSession();
    if (sess.messages.length <= 1 && txt) sess.title = txt.slice(0, 30) + (txt.length > 30 ? '…' : '');
    var hist = sess.messages.slice(-12).map(function (m) { return { role: m.role, text: m.text }; });
    sess.messages.push({ role: 'user', text: txt || '📷 Image envoyée', imgPreview: img ? img.dataUrl : undefined, ts: Date.now() });
    sess.updatedAt = Date.now();
    S.loading = true;
    saveSessions();
    renderAll();

    try {
      var activeTabEl = document.querySelector('.tab-content.active');
      var r = await fetch(baseUrl() + '/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          message: txt, history: hist, persona: S.persona,
          imageBase64: img ? img.dataUrl : undefined,
          imageMimeType: img ? img.mimeType : undefined,
          context: {
            activeTab: activeTabEl ? activeTabEl.id : 'dashboard',
            selectedMapTrucks: (window.MapPlus && window.MapPlus.getSelectedNames) ? window.MapPlus.getSelectedNames() : []
          }
        })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      if (j.pool) S.status.pool = j.pool;
      var replyMsg = {
        role: 'model', text: j.reply || 'Tâches exécutées.',
        downloads: j.downloads || [], actions: j.actions || [],
        uiCommands: j.uiCommands || [], steps: j.steps || [],
        followUps: j.followUps || [], keyLabel: j.keyLabel || '', modelUsed: j.model || '', ts: Date.now()
      };
      sess.messages.push(replyMsg);
      S.loading = false;
      saveSessions();
      renderAll();

      if (S.voiceReply || fromVoice) speakText(replyMsg.text);
      if (S.autoExec && replyMsg.uiCommands.length) {
        replyMsg.uiCommands.forEach(function (cmd) { if (cmd && cmd.autoRun) executeUiCommand(cmd); });
      }
      return;
    } catch (e) {
      sess.messages.push({ role: 'model', text: '❌ **Erreur IA :** ' + e.message, downloads: [], actions: [], uiCommands: [], steps: [], followUps: [], ts: Date.now() });
    }
    S.loading = false;
    saveSessions();
    renderAll();
  }

  async function runAction(msgIdx, actIdx) {
    var msg = currentSession().messages[msgIdx];
    var act = msg && msg.actions && msg.actions[actIdx];
    if (!act) return;
    if (act.type === 'select_on_map' && Array.isArray(act.trucks)) {
      openAppTab('map');
      setTimeout(function () { if (window.MapPlus) window.MapPlus.selectByNames(act.trucks); }, 450);
      return;
    }
    if (act.type === 'download_pdf') {
      if (!window.jspdf || !window.jspdf.jsPDF) { toast('jsPDF indisponible.', 'error'); return; }
      var doc = new window.jspdf.jsPDF('l', 'mm', 'a4');
      doc.setFontSize(14); doc.text(String(act.title || 'Rapport Douroub AI'), 14, 15);
      doc.setFontSize(9); doc.text((act.subtitle || '') + ' · ' + new Date().toLocaleString('fr-FR'), 14, 21);
      doc.autoTable({ startY: 26, head: [act.columns || []], body: act.rows || [], styles: { fontSize: 8.5 } });
      doc.save(String(act.title || 'Rapport_AI').replace(/[^a-zA-Z0-9_-]/g, '_') + '.pdf');
      toast('📄 PDF téléchargé !', 'success');
      return;
    }
    try {
      if (act.type === 'declare_vidange') {
        if (!window.confirm('Déclarer Vidange ' + act.truckName + ' à ' + Number(act.odometer).toLocaleString('fr-FR') + ' km ?')) return;
        await fetch(baseUrl() + '/api/maintenance/add', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ deviceId: act.deviceId, truckName: act.truckName, type: 'Vidange', odometer: act.odometer, location: act.location || 'Atelier', date: new Date().toISOString(), status: 'termine', isAuto: false, verified: true, note: 'Déclaré via Douroub AI' }) });
        toast('✅ Vidange déclarée pour ' + act.truckName + ' !', 'success');
        if (window.VidangeCenter && VidangeCenter.syncAll) VidangeCenter.syncAll();
      } else if (act.type === 'log_refuel') {
        if (!window.confirm('Enregistrer +' + act.addedLiters + 'L pour ' + act.truckName + ' (' + act.locationName + ') ?')) return;
        await fetch(baseUrl() + '/api/refuels/manual', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ deviceId: act.deviceId, truckName: act.truckName, addedLiters: act.addedLiters, locationName: act.locationName, note: act.note || 'Enregistré via Douroub AI' }) });
        toast('✅ Remplissage +' + act.addedLiters + 'L enregistré !', 'success');
      } else if (act.type === 'set_status') {
        if (!window.confirm('Changer le statut de ' + act.truckName + ' en "' + act.situation + '" ?')) return;
        await fetch(baseUrl() + '/api/fleet/status/truck', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ deviceId: act.deviceId, situation: act.situation, notes: act.notes }) });
        toast('✅ Statut de ' + act.truckName + ' mis à jour !', 'success');
      } else if (act.type === 'send_email') {
        if (!window.confirm('Envoyer cet email à ' + act.to + ' ?')) return;
        var res = await fetch(baseUrl() + '/api/ai/send-report-email', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ to: act.to, subject: act.subject, bodySummary: act.bodySummary }) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        toast('📧 Email envoyé à ' + act.to + ' !', 'success');
      }
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function toggleVoice() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('Micro vocal non supporté sur ce navigateur.', 'warning'); return; }
    var rec = new SR();
    rec.lang = 'fr-FR';
    S.listening = true;
    renderAll();
    rec.onresult = function (ev) {
      var tr = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
      S.listening = false;
      if (tr) send(tr, true);
      else renderAll();
    };
    rec.onerror = function () { S.listening = false; renderAll(); };
    rec.onend = function () { S.listening = false; renderAll(); };
    rec.start();
  }

  function onInput(val) {
    var menu = $('faiSlashMenu'); if (!menu) return;
    var v = String(val || '').trim();
    if (!v.startsWith('/')) { menu.style.display = 'none'; return; }
    var low = v.toLowerCase();
    var matches = SLASH_CMDS.filter(function (c) { return c.cmd.indexOf(low) === 0 || low === '/'; });
    if (!matches.length) { menu.style.display = 'none'; return; }
    menu.style.display = 'flex';
    menu.innerHTML = matches.map(function (c) {
      return '<div class="fai-slash-item" onclick="FleetAIChat.pickSlash(' + SLASH_CMDS.indexOf(c) + ')"><b>' + c.cmd + '</b><span style="color:#94a3b8">' + esc(c.desc) + '</span></div>';
    }).join('');
  }

  async function fetchPulse() {
    if (S.open || S.fabHidden || pulseDismissed) return;
    var el = $('faiPulse'); if (!el) return;
    try {
      var r = await fetch(baseUrl() + '/api/ai/pulse', { headers: { 'x-access-code': accessCode() } });
      if (!r.ok) return;
      var p = await r.json();
      if (p.pool) S.status.pool = p.pool;
      var alerts = [];
      if (p.overdueVidange > 0) alerts.push('<span style="color:#f87171">🛢️ ' + p.overdueVidange + ' vidange(s) en retard</span>');
      if (p.criticalFuel > 0) alerts.push('<span style="color:#fbbf24">⛽ ' + p.criticalFuel + ' fuel critique</span>');
      if (p.gpsCut > 0) alerts.push('<span style="color:#94a3b8">📡 ' + p.gpsCut + ' hors-GPS</span>');
      if (!alerts.length) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
          '<b style="font-size:11px;color:#c4b5fd"><i class="fa-solid fa-sparkles"></i> Alerte Flotte</b>' +
          '<button type="button" onclick="FleetAIChat.dismissPulse()" style="background:none;border:none;color:#94a3b8;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="font-size:10.5px;display:flex;flex-direction:column;gap:2px">' + alerts.join('') + '</div>' +
        '<button type="button" onclick="FleetAIChat.openPulseAudit()" style="margin-top:6px;width:100%;padding:5px 8px;border-radius:8px;border:none;background:linear-gradient(135deg,#6366f1,#a855f7);color:#fff;font-size:10.5px;font-weight:800;cursor:pointer">⚡ Analyser + Excel</button>';
    } catch (_) {}
  }

  function toggle() { S.open = !S.open; if (S.open && $('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); if (S.open) { refreshStatus(); setTimeout(function () { var i = $('faiInput'); if (i) i.focus(); }, 60); } }
  function openFromHeader() { S.open = !S.open; if (S.open && $('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); if (S.open) { refreshStatus(); setTimeout(function () { var i = $('faiInput'); if (i) i.focus(); }, 60); } }
  function hideBottomWidget() { S.fabHidden = true; localStorage.setItem(HIDDEN_KEY, '1'); if ($('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); toast('AI masqué en bas — cliquez sur "Douroub AI" en haut à tout moment.', 'info'); }
  function toggleFabHidden() { S.fabHidden = !S.fabHidden; localStorage.setItem(HIDDEN_KEY, S.fabHidden ? '1' : '0'); renderAll(); }

  window.FleetAIChat = {
    toggle: toggle, close: function () { S.open = false; renderAll(); },
    openFromHeader: openFromHeader, hideBottomWidget: hideBottomWidget, toggleFabHidden: toggleFabHidden,
    toggleWide: function () { S.wide = !S.wide; renderAll(); },
    toggleAutoExec: function (v) { S.autoExec = !!v; renderAll(); },
    toggleVoiceReply: function (v) { S.voiceReply = !!v; if (!v && window.speechSynthesis) window.speechSynthesis.cancel(); renderAll(); },
    setPersona: function (p) { S.persona = p; renderAll(); },
    newSession: function () { createSession('Discussion ' + (S.sessions.length + 1)); renderAll(); },
    switchSession: function (id) { S.activeSessionId = id; renderAll(); },
    onInput: onInput,
    pickSlash: function (idx) { var c = SLASH_CMDS[idx]; if ($('faiSlashMenu')) $('faiSlashMenu').style.display = 'none'; if (c && $('faiInput')) { $('faiInput').value = c.tpl; $('faiInput').focus(); } },
    clearImg: function () { S.pendingImage = null; renderAll(); },
    runFollowUp: function (mi, fi) { var m = currentSession().messages[mi]; var f = m && m.followUps && m.followUps[fi]; if (f && f.q) send(f.q); },
    copyMsg: function (idx) { var m = currentSession().messages[idx]; if (m && m.text && navigator.clipboard) navigator.clipboard.writeText(m.text).then(function () { toast('📋 Copié !', 'info'); }); },
    speakMsg: function (idx) { var m = currentSession().messages[idx]; if (m && m.text) speakText(m.text); },
    dismissPulse: function () { pulseDismissed = true; if ($('faiPulse')) $('faiPulse').style.display = 'none'; },
    openPulseAudit: function () { pulseDismissed = true; S.open = true; renderAll(); send('Fais un audit urgent de tous les camions en retard de vidange, en carburant critique ou hors-GPS, et génère un Excel prioritaire.'); },
    send: send, sendQuick: function (i) { if (QUICK_PROMPTS[i]) send(QUICK_PROMPTS[i].q); },
    runAction: runAction, replayCmd: function (mi, ci) { var m = currentSession().messages[mi]; if (m && m.uiCommands && m.uiCommands[ci]) executeUiCommand(m.uiCommands[ci]); },
    toggleVoice: toggleVoice,
    openWithPrompt: function (prompt) { S.open = true; if ($('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); refreshStatus(); if (prompt) send(prompt); },
    openSettings: function () { S.open = false; renderAll(); openAppTab('settings'); },
    refreshStatus: refreshStatus
  };

  function init() {
    loadSessions(); ensureDom(); renderAll(); refreshStatus();
    setTimeout(fetchPulse, 5000);
    setInterval(fetchPulse, 90000);
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey && e.shiftKey && String(e.key || '').toLowerCase() === 'a') { e.preventDefault(); openFromHeader(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 500); });
  else setTimeout(init, 500);
})();
