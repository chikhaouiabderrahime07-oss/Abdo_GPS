/* ═══════════════════════════════════════════════════════════════════════
 * frontend-ai.js — Douroub AI Chat & Fleet Companion UI
 * Merged from: ai-chatbot-ui.js, ai-companion-ui.js
 * ═══════════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════════════
 * ai-chatbot-ui.js v5 — Unlimited Companion Fleet Copilot
 * - 6 Switchable Themes (Auto / Midnight / Daylight / Emerald / Sunset / Ocean)
 * - Live Quota & API Pool Limits HUD (Daily cap, RPM, latency, per-key health)
 * - Speed Mode Toggle (⚡ Rapide vs 🧠 Profond) & Language Switcher (Auto/FR/AR/EN)
 * - @ Truck Live Autocomplete + / Slash Commands + ⭐ Favorite Pinned Prompts
 * - 1-Click Markdown Table → Excel (.xlsx) + 💬 WhatsApp Share + Vision
 * - 26 Autonomous Tools: Morning Briefing, Best Truck, Comparator, Costs, 360°...
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STORAGE_KEY = 'douroub_ai_sessions_v4';
  var HIDDEN_KEY = 'douroub_ai_fab_hidden';
  var THEME_KEY = 'douroub_ai_theme';
  var SPEED_KEY = 'douroub_ai_speed';
  var LANG_KEY = 'douroub_ai_lang';
  var FAVS_KEY = 'douroub_ai_favs_v1';
  var SOUND_KEY = 'douroub_ai_sound';
  var MEMORY_KEY = 'douroub_ai_memory_v1';

  var QUICK_PROMPTS_AR = [
    { ic: '☀️', lbl: 'ملخص اليوم', q: 'اعطيني ملخص كامل للأسطول اليوم : الشاحنات في البارك، الورشة، المازوت، والـ GPS المقطوع.' },
    { ic: '🏭', lbl: 'شاحنات البارك والورشة', q: 'شحال كاين من شاحنة ضك في المقر الرئيسي والورشات؟ اعطيني القائمة.' },
    { ic: '📡', lbl: 'مشاكل GPS', q: 'شكون الشاحنات لي عندهم GPS مقطوع ولا متوقفين أكثر من 3 أيام برا؟' },
    { ic: '🎯', lbl: 'أحسن شاحنة لبسكرة', q: 'واش هي أحسن شاحنة واجدة تروح لمهمة لبسكرة ضك؟ رتبهم حسب المازوت والفيدونج.' },
    { ic: '💰', lbl: 'تكاليف آخر 30 يوم', q: 'اعطيني تقرير تكاليف المازوت والصيانة في آخر 30 يوم في جدول.' },
    { ic: '🎨', lbl: 'صنع صورة', q: 'اصنعلي صورة احترافية لشاحنة MAN حديثة في طريق جزائري عند الغروب.' }
  ];

  var THEMES = [
    { id: 'auto', label: '🔄 Auto (App)', swatch: 'linear-gradient(135deg,#0f172a 50%,#f8fafc 50%)' },
    { id: 'midnight', label: '🌌 Midnight', swatch: 'linear-gradient(135deg,#1e1b4b,#7c3aed)' },
    { id: 'daylight', label: '☀️ Daylight', swatch: 'linear-gradient(135deg,#ffffff,#3b82f6)' },
    { id: 'emerald', label: '🌿 Emerald', swatch: 'linear-gradient(135deg,#064e3b,#10b981)' },
    { id: 'sunset', label: '🌅 Sunset', swatch: 'linear-gradient(135deg,#431407,#f59e0b)' },
    { id: 'ocean', label: '🌊 Ocean', swatch: 'linear-gradient(135deg,#0c4a6e,#06b6d4)' }
  ];

  var PERSONAS = [
    { id: 'expert', label: '🧠 Expert' },
    { id: 'dispatcher', label: '🛣️ Trajets' },
    { id: 'analyst', label: '📊 Excel' },
    { id: 'atelier', label: '🔧 Atelier' },
    { id: 'concise', label: '⚡ Concis' }
  ];

  var LANGS = [
    { id: 'auto', label: '🌐 Auto' },
    { id: 'fr', label: '🇫🇷 FR' },
    { id: 'ar', label: '🇩🇿 AR' },
    { id: 'en', label: '🇬🇧 EN' }
  ];

  var QUICK_PROMPTS = [
    { ic: '☀️', lbl: 'Briefing du Jour', q: 'Fais-moi le briefing complet du matin sur toute la flotte : disponibilité, site principal, ateliers, carburant critique et vidanges urgentes.' },
    { ic: '🏭', lbl: 'Camions au Site Principal', q: 'Combien de camions sont actuellement sur notre site principal et dans nos ateliers ? Liste-les.' },
    { ic: '🎨', lbl: 'Générer une Image', q: 'Génère une image professionnelle et réaliste d\'un camion poids lourd MAN moderne sur une route en Algérie au coucher du soleil.' },
    { ic: '🎯', lbl: 'Meilleur Camion → Biskra', q: 'Quel est le meilleur camion disponible à envoyer en mission vers Biskra maintenant ? Classe le top 5 avec carburant, distance et état vidange.' },
    { ic: '⚖️', lbl: 'Comparer T001 vs T002', q: 'Compare côte à côte T001 et T002 (kilométrage, gasoil, pleins 30j, maintenance, vidange et recommandation).' },
    { ic: '💰', lbl: 'Bilan Coûts 30j', q: 'Donne-moi le bilan complet des coûts flotte sur les 30 derniers jours (gasoil, atelier/maintenance, top consommateurs) + tableau.' },
    { ic: '📁', lbl: 'Dossier 360° T001', q: 'Donne-moi le dossier complet du camion T001 : tout l\'historique vidanges, sa consommation totale gasoil par station et génère l\'Excel complet.' },
    { ic: '🗺️', lbl: 'Historique T001 sur Carte', q: 'Trace l\'historique GPS complet de T001 des 2 derniers jours sur la carte avec arrêts et pleins.' }
  ];

  var SLASH_CMDS = [
    { cmd: '/image', desc: 'Générer une image IA haute qualité dans le chat', tpl: 'Génère une image de : ' },
    { cmd: '/web', desc: 'Recherche web / question ouverte sur n\'importe quel sujet', tpl: 'Recherche sur le web : ' },
    { cmd: '/sites', desc: 'Camions présents sur notre site principal & ateliers', tpl: 'Combien de camions sont sur notre site principal et dans les ateliers en ce moment ?' },
    { cmd: '/briefing', desc: 'Briefing matinal complet de toute la flotte', tpl: 'Fais-moi le briefing complet du matin sur toute la flotte avec les priorités du jour.' },
    { cmd: '/meilleur', desc: 'Recommander le meilleur camion pour une mission', tpl: 'Quel est le meilleur camion disponible pour une mission vers Biskra maintenant ?' },
    { cmd: '/comparer', desc: 'Comparer 2 à 5 camions côte à côte', tpl: 'Compare côte à côte T001 et T002 (carburant, pleins 30j, vidange, maintenance).' },
    { cmd: '/couts', desc: 'Bilan financier Gasoil + Atelier (30j / 90j)', tpl: 'Donne-moi le bilan des coûts gasoil + maintenance de la flotte sur les 30 derniers jours.' },
    { cmd: '/dossier', desc: 'Dossier 360° complet (vidanges + gasoil + docs + Excel)', tpl: 'Donne-moi le dossier 360° complet de T001 (tout l\'historique vidanges, consommation gasoil totale, documents) + Excel.' },
    { cmd: '/region', desc: 'Compter les accès à une région/wilaya (ex: Biskra)', tpl: 'Combien de fois T001 a accédé à la région de Biskra ces 30 derniers jours ? Donne un rapport détaillé + Excel.' },
    { cmd: '/station', desc: 'Compter les pleins faits dans une station/ville', tpl: 'Combien de fois T001 a fait le plein à la station Batna sur les 90 derniers jours ?' },
    { cmd: '/historique', desc: 'Tracer le parcours GPS complet sur la carte', tpl: 'Trace l\'historique GPS complet de T001 des 2 derniers jours sur la carte.' },
    { cmd: '/gasoil', desc: 'Calcul distance route & gasoil vers une wilaya + Excel', tpl: 'Combien de gasoil faut-il pour T001 et T002 vers Biskra ? Trace sur la carte + Excel.' },
    { cmd: '/vidanges', desc: 'Retards & alertes vidanges + Excel', tpl: 'Liste tous les camions en retard ou en alerte de vidange avec un planning Excel.' },
    { cmd: '/docs', desc: 'Documents véhicules expirés ou à renouveler', tpl: 'Quels documents véhicules sont expirés ou expirent bientôt ? Génère un Excel.' },
    { cmd: '/vol', desc: 'Scan anti-vol / chutes anormales de gasoil', tpl: 'Scanne les traces GPS pour détecter les vols ou chutes anormales de gasoil sur les 5 derniers jours.' }
  ];

  var DEFAULT_FAVS = [
    { lbl: '☀️ Briefing Matin', q: 'Fais-moi le briefing complet du matin sur toute la flotte.' },
    { lbl: '🛢️ Retards Vidanges + Excel', q: 'Liste tous les camions en retard ou alerte vidange avec un fichier Excel.' },
    { lbl: '💰 Coûts Flotte 30j', q: 'Donne-moi le bilan complet des coûts gasoil et atelier des 30 derniers jours.' }
  ];

  var S = {
    open: false,
    wide: false,
    fabHidden: localStorage.getItem(HIDDEN_KEY) === '1',
    theme: localStorage.getItem(THEME_KEY) || 'auto',
    speedMode: localStorage.getItem(SPEED_KEY) || 'fast',
    language: localStorage.getItem(LANG_KEY) || 'auto',
    themeMenuOpen: false,
    quotaOpen: false,
    favsOpen: false,
    historyOpen: false,
    memoryOpen: false,
    chatSearchOpen: false,
    chatSearchQuery: '',
    historySearch: '',
    memory: { preferredLang: '', facts: [], watchers: [], recentTopics: [] },
    editingMsgIdx: null,
    autoExec: true,
    replySound: localStorage.getItem(SOUND_KEY) !== '0',
    unreadCount: 0,
    loading: false,
    _elapsedSec: 0,
    _elapsedTimer: null,
    _skipDraftRestore: false,
    persona: 'expert',
    pendingFiles: [],    // [{ name, mimeType, dataBase64, isImage, previewUrl }]
    replyTo: null,       // { idx, role, text }
    dragOver: false,
    status: { ready: false, mode: 'local-fallback', model: 'gemini-3-flash-preview', toolCount: 31, pool: {} },
    sessions: [],
    favs: [],
    activeSessionId: ''
  };
  var pulseDismissed = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m, t) {
    if (window.showToast) window.showToast(m, t || 'info');
    else if (window.ZMC && typeof window.ZMC.toast === 'function') window.ZMC.toast(m, t || 'info');
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || localStorage.getItem('fleetServerUrl') || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || (window.ZMC && window.ZMC.getCode && window.ZMC.getCode()) || ''; }

  function resolveEffectiveTheme() {
    if (S.theme && S.theme !== 'auto') return S.theme;
    var appTheme = document.documentElement.getAttribute('data-theme') || (document.body && document.body.getAttribute('data-theme')) || '';
    if (appTheme === 'light' || document.body.classList.contains('light-mode') || document.documentElement.classList.contains('light-mode')) {
      return 'daylight';
    }
    return 'midnight';
  }

  function isQuotaDegraded() {
    var p = (S.status && S.status.pool) || {};
    return !!(S.status.quotaDegraded || p.quotaDegraded || p.activeTier === 'basic' || p.activeTier === 'exhausted');
  }

  function applyThemeAttrs() {
    var eff = resolveEffectiveTheme();
    var deg = isQuotaDegraded();
    ['faiDrawer', 'faiDockPill', 'faiPulse', 'faiReplyToast'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.setAttribute('data-ai-theme', eff);
      if (deg) el.setAttribute('data-ai-degraded', '1');
      else el.removeAttribute('data-ai-degraded');
    });
    var dot = $('faiBadgeDot');
    if (dot) dot.style.background = deg ? '#f59e0b' : (S.status.ready ? '#34d399' : '#fbbf24');
  }

  function welcomeMsg() {
    return {
      role: 'model',
      isWelcome: true,
      text: '👋 Salut ! Je suis **Douroub AI** *(version **Beta** — développé par **CHIKHAOUI Abderrahime**)*.\n\nPosez-moi n\'importe quelle question flotte, carte, gasoil, vidanges, Excel ou autre !\nSi je ne peux pas faire une tâche, demandez à mon développeur **CHIKHAOUI Abderrahime**.',
      downloads: [], actions: [], uiCommands: [], steps: [], followUps: [], ts: Date.now()
    };
  }

  function loadFavs() {
    try {
      var raw = localStorage.getItem(FAVS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) { S.favs = parsed; return; }
      }
    } catch (_) {}
    S.favs = DEFAULT_FAVS.slice();
  }
  function saveFavs() {
    try { localStorage.setItem(FAVS_KEY, JSON.stringify(S.favs.slice(0, 20))); } catch (_) {}
  }

  function loadMemory() {
    try {
      var raw = localStorage.getItem(MEMORY_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          S.memory = {
            preferredLang: String(p.preferredLang || ''),
            facts: Array.isArray(p.facts) ? p.facts.slice(0, 30) : [],
            watchers: Array.isArray(p.watchers) ? p.watchers.slice(0, 20) : [],
            recentTopics: Array.isArray(p.recentTopics) ? p.recentTopics.slice(0, 12) : []
          };
          return;
        }
      }
    } catch (_) {}
    S.memory = { preferredLang: '', facts: [], watchers: [], recentTopics: [] };
  }

  function saveMemory() {
    try { localStorage.setItem(MEMORY_KEY, JSON.stringify(S.memory)); } catch (_) {}
  }

  function applyMemoryUpdates(updates) {
    if (!Array.isArray(updates) || !updates.length) return;
    var added = [];
    updates.forEach(function (u) {
      if (!u || !u.text) return;
      var txt = String(u.text).trim().slice(0, 180);
      if (!txt) return;
      var arr = u.type === 'watcher' ? S.memory.watchers : S.memory.facts;
      if (!arr.some(function (x) { return String(x).toLowerCase() === txt.toLowerCase(); })) {
        arr.unshift(txt);
        if (arr.length > 25) arr.length = 25;
        added.push(txt);
      }
    });
    if (added.length) {
      saveMemory();
      toast('🧠 Mémorisé : ' + added[0].slice(0, 50), 'success');
    }
  }

  function rememberTopicFromMessage(txt) {
    var clean = String(txt || '').trim();
    if (clean.length < 6) return;
    if (/[\u0600-\u06FF]/.test(clean)) S.memory.preferredLang = 'ar';
    else if (/\b(where|what|how|show|list|trucks?|fuel)\b/i.test(clean) && !/\b(où|combien|camion|gasoil)\b/i.test(clean)) S.memory.preferredLang = 'en';
    else S.memory.preferredLang = 'fr';
    var short = clean.slice(0, 75);
    S.memory.recentTopics = [short].concat((S.memory.recentTopics || []).filter(function (x) { return x !== short; })).slice(0, 10);
    saveMemory();
  }

  function buildUserMemoryPayload() {
    var fc = window.FleetCompanion;
    var bp = (window.FleetBehaviorEngine && typeof window.FleetBehaviorEngine.getProfile === 'function')
      ? window.FleetBehaviorEngine.getProfile()
      : null;
    return {
      userName: (localStorage.getItem('fleetUsername') || '').trim(),
      preferredLang: (bp && bp.language) || localStorage.getItem('fleet_preferred_lang') || S.memory.preferredLang || (S.language !== 'auto' ? S.language : ''),
      facts: (S.memory.facts || []).slice(0, 15),
      watchers: (S.memory.watchers || []).slice(0, 10),
      recentTopics: (S.memory.recentTopics || []).slice(0, 8),
      notifPrefs: (fc && fc.getNotifPrefs) ? fc.getNotifPrefs() : null,
      interestProfile: (fc && fc.getInterestProfile) ? fc.getInterestProfile() : null
    };
  }

  function createSession(title) {
    var id = 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    var sess = { id: id, title: title || 'Discussion', messages: [welcomeMsg()], updatedAt: Date.now() };
    S.sessions.unshift(sess);
    if (S.sessions.length > 20) S.sessions.length = 20;
    S.activeSessionId = id;
    saveSessions();
    return sess;
  }

  function currentSession() {
    return S.sessions.find(function (s) { return s.id === S.activeSessionId; }) || S.sessions[0] || createSession('Copilote Flotte');
  }

  function isWelcomeLike(m, idx) {
    return !!(m && (m.isWelcome || (idx === 0 && m.role === 'model' && /^(👋\s*)?Salut\s*!.*Douroub AI/i.test(String(m.text || '')))));
  }

  function loadSessions() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          S.sessions = parsed.map(function (s) {
            var msgs = Array.isArray(s.messages) && s.messages.length ? s.messages : [welcomeMsg()];
            msgs.forEach(function (m, idx) { if (isWelcomeLike(m, idx)) m.isWelcome = true; });
            return { id: s.id || ('s_' + Date.now()), title: s.title || 'Discussion', updatedAt: s.updatedAt || Date.now(), messages: msgs };
          });
          S.activeSessionId = S.sessions[0].id;
          return;
        }
      }
    } catch (_) {}
    createSession('Copilote Flotte');
  }

  function saveSessions() {
    try {
      var light = S.sessions.slice(0, 20).map(function (s) {
        return {
          id: s.id, title: s.title, updatedAt: s.updatedAt,
          messages: (s.messages || []).slice(-40).map(function (m) {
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

  function extractMarkdownTable(md) {
    var lines = String(md || '').split('\n');
    var tbl = [];
    for (var i = 0; i < lines.length; i++) {
      var tr = lines[i].trim();
      if (/^\|.*\|$/.test(tr)) {
        tbl.push(tr.slice(1, -1).split('|').map(function (c) { return c.replace(/\*\*/g, '').replace(/`/g, '').trim(); }));
      } else if (tbl.length >= 3) {
        break;
      } else {
        tbl = [];
      }
    }
    if (tbl.length < 3) return null;
    var sepIsDash = tbl[1].every(function (c) { return /^:?-{2,}:?$/.test(c.replace(/\s+/g, '')); });
    var columns = tbl[0];
    var rows = (sepIsDash ? tbl.slice(2) : tbl.slice(1)).filter(function (r) { return r.some(Boolean); });
    if (!columns.length || !rows.length) return null;
    return { columns: columns, rows: rows };
  }

  function stripMarkdownForShare(md) {
    return String(md || '')
      .replace(/^###?\s+/gm, '▸ ')
      .replace(/\*\*([^*]+)\*\*/g, '*$1*')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function isRtlText(s) {
    var str = String(s || '');
    var ar = str.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g);
    if (!ar || !ar.length) return false;
    if (ar.length >= 8) return true;
    var lat = str.match(/[A-Za-z]/g);
    return ar.length >= 2 && (!lat || ar.length >= lat.length * 0.25);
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
      if (/^###\s+/.test(tr)) out.push('<div class="fai-h3" dir="auto">' + inlineMd(tr.replace(/^###\s+/, '')) + '</div>');
      else if (/^##\s+/.test(tr)) out.push('<div class="fai-h2" dir="auto">' + inlineMd(tr.replace(/^##\s+/, '')) + '</div>');
      else if (/^>\s+/.test(tr)) out.push('<div class="fai-quote" dir="auto">' + inlineMd(tr.replace(/^>\s+/, '')) + '</div>');
      else if (/^[-•*]\s+/.test(tr)) out.push('<div class="fai-li" dir="auto">• ' + inlineMd(tr.replace(/^[-•*]\s+/, '')) + '</div>');
      else if (tr === '') out.push('<div style="height:5px"></div>');
      else out.push('<div dir="auto">' + inlineMd(tr) + '</div>');
    });
    flushTbl();
    return out.join('');
  }

  function openAppTab(tabKey) {
    if (window.ZMC && !window.ui) {
      var zTabs = ['live', 'missions', 'operations', 'clients', 'history', 'fleet', 'analytics', 'powerbi', 'gps'];
      if (zTabs.indexOf(tabKey) >= 0 && typeof window.ZMC.switchTab === 'function') { window.ZMC.switchTab(tabKey); return; }
      window.open('/?tab=' + encodeURIComponent(tabKey || 'dashboard'), '_blank', 'noopener');
      return;
    }
    var map = { map: 'byWilaya', dashboard: 'dashboard', vidange: 'vidangePageSection', reports_gasoil: 'reports', maintenance: 'maintenanceSection', disponibilite: 'disponibiliteSection', settings: 'settings' };
    var target = map[tabKey] || tabKey || 'dashboard';
    if (typeof switchTab === 'function') switchTab(target);
    else if (window.ui && ui.switchTab) ui.switchTab(target);
  }

  function waitForMapReady(cb) {
    var tries = 0;
    var check = function () {
      tries++;
      var am = window.AlgeriaMap;
      var mapOk = am && am.map && (!am.map.isStyleLoaded || am.map.isStyleLoaded());
      if (mapOk && window.MapPlus) { cb(); return; }
      if (tries < 30) setTimeout(check, 300);
      else if (window.MapPlus) cb();
    };
    setTimeout(check, 350);
  }

  function executeUiCommand(cmd) {
    if (!cmd) return;
    if (cmd.type === 'open_db_guard_modal') {
      var pid = cmd.payload && cmd.payload.proposalId;
      if (pid) setTimeout(function () { openDbGuardModal(pid); }, 120);
      return;
    }
    if (cmd.type === 'draw_truck_history') {
      if (!cmd.payload || !cmd.payload.coords || cmd.payload.coords.length < 2) { toast('Relancez la demande pour recharger la trace GPS.', 'info'); return; }
      openAppTab('map');
      S.wide = false;
      renderAll();
      var p = cmd.payload;
      waitForMapReady(function () {
        if (window.AlgeriaMap && typeof window.AlgeriaMap.drawRoute === 'function') {
          window.AlgeriaMap.drawRoute(p.points || [], p.coords || []);
          if (p.refills && p.refills.length && window.AlgeriaMap.addRefillMarkers) window.AlgeriaMap.addRefillMarkers(p.refills);
          if (p.stops && p.stops.length && window.AlgeriaMap.addStopMarkers) window.AlgeriaMap.addStopMarkers(p.stops);
          if (window.AlgeriaMap.updateStats) window.AlgeriaMap.updateStats({ distance: p.distanceKm || 0, fuel: p.fuelLiters || 0 });
          if (window.AlgeriaMap.hideAllLiveTrucks) window.AlgeriaMap.hideAllLiveTrucks();
          toast('🗺️ Parcours isolé de ' + p.truckName + ' (' + p.distanceKm + ' km) !', 'success');
        }
      });
      return;
    }
    if (cmd.type === 'draw_trip_routes' && cmd.payload) {
      openAppTab('map');
      S.wide = false;
      renderAll();
      var tp = cmd.payload;
      waitForMapReady(function () {
        if (window.MapPlus && typeof window.MapPlus.drawTripForTrucks === 'function') {
          window.MapPlus.drawTripForTrucks(tp.trucks || [], tp.destination, !!tp.roundTrip);
        }
      });
      return;
    }
    if (cmd.type === 'update_notification_prefs' && cmd.payload) {
      var patch = cmd.payload;
      if (patch.language && /^(ar|fr|en)$/i.test(patch.language)) {
        var lg = String(patch.language).toLowerCase();
        S.language = lg;
        S.memory.preferredLang = lg;
        localStorage.setItem(LANG_KEY, lg);
        localStorage.setItem('fleet_preferred_lang', lg);
        saveMemory();
        if (window.FleetNotifications && typeof window.FleetNotifications.setLanguage === 'function') {
          window.FleetNotifications.setLanguage(lg, true);
        }
      }
      if (patch.tone && window.FleetNotifications && typeof window.FleetNotifications.setTone === 'function') {
        window.FleetNotifications.setTone(patch.tone);
      }
      if (patch.muteTopic && window.FleetNotifications && typeof window.FleetNotifications.recordDislike === 'function') {
        window.FleetNotifications.recordDislike(patch.muteTopic);
      }
      if (patch.focusTopic && window.FleetNotifications && typeof window.FleetNotifications.recordLike === 'function') {
        window.FleetNotifications.recordLike(patch.focusTopic);
      }
      if (patch.resetBehavior && window.FleetNotifications && typeof window.FleetNotifications.resetBehaviorProfile === 'function') {
        window.FleetNotifications.resetBehaviorProfile();
      }
      if (typeof patch.replySound === 'boolean') { S.replySound = patch.replySound; localStorage.setItem(SOUND_KEY, S.replySound ? '1' : '0'); }
      if (patch.addWatcher) applyMemoryUpdates([{ type: 'watcher', text: patch.addWatcher }]);
      if (patch.removeWatcher) {
        var rm = String(patch.removeWatcher).toLowerCase();
        S.memory.watchers = (S.memory.watchers || []).filter(function (w) { return String(w).toLowerCase().indexOf(rm) < 0; });
        saveMemory();
      }
      if (window.FleetCompanion && typeof window.FleetCompanion.applyNotifPrefs === 'function') {
        window.FleetCompanion.applyNotifPrefs(patch);
      }
      renderAll();
      toast(patch.language ? ('🌍 Langue des notifications & IA → ' + String(patch.language).toUpperCase()) : '🔔 Préférences & comportement mis à jour par Douroub AI !', 'success');
      return;
    }
    if (cmd.type === 'open_dynamic_maintenance' && cmd.payload && cmd.payload.componentName) {
      if (window.DynamicMaintenanceUI && DynamicMaintenanceUI.open) {
        DynamicMaintenanceUI.open(cmd.payload.componentName, cmd.payload.truckName || '');
      } else {
        toast('Ouvrez Maintenance → Pièces & Modales IA.', 'info');
      }
      return;
    }
    if (cmd.type === 'navigate' && cmd.payload) {
      openAppTab(cmd.payload.target);
      if (cmd.payload.target === 'map' && cmd.payload.trucks && cmd.payload.trucks.length) {
        S.wide = false;
        renderAll();
        var navTrucks = cmd.payload.trucks;
        waitForMapReady(function () {
          if (window.MapPlus) {
            var n = window.MapPlus.selectByNames(navTrucks, { isolate: true });
            if (n) toast('🎯 ' + n + ' camion(s) isolé(s) sur la carte !', 'success');
          }
        });
      }
    }
  }

  function injectCss() {
    if ($('faiCss')) return;
    var st = document.createElement('style');
    st.id = 'faiCss';
    st.textContent = [
      /* Default / Midnight Theme */
      '#faiDrawer,#faiDockPill,#faiPulse,#faiReplyToast{--fai-bg:#0b1120;--fai-surf:#0f172a;--fai-surf2:#111827;--fai-msg:#151f33;--fai-ai-bg:linear-gradient(145deg,#192341 0%,#1f1d45 100%);--fai-ai-brd:#8b5cf6;--fai-ai-tag:#c4b5fd;--fai-txt:#f8fafc;--fai-txt2:#cbd5e1;--fai-muted:#94a3b8;--fai-brd:rgba(139,92,246,.42);--fai-brd2:rgba(255,255,255,.1);--fai-head:linear-gradient(135deg,#1e1b4b,#312e81 55%,#4c1d95);--fai-accent:linear-gradient(135deg,#6366f1,#a855f7);--fai-accent-solid:#a855f7;--fai-user-bg:linear-gradient(135deg,#0284c7,#4f46e5);--fai-h:#38bdf8;--fai-tbl-th:#1e293b;--fai-tbl-th-txt:#93c5fd;--fai-inp-bg:#0b1120;--fai-chip-bg:rgba(255,255,255,.06);--fai-pill-bg:rgba(15,23,42,.92);--fai-head-sub:#c4b5fd;--fai-pop-bg:#151f33}',
      /* Daylight Clean */
      '#faiDrawer[data-ai-theme="daylight"],#faiDockPill[data-ai-theme="daylight"],#faiPulse[data-ai-theme="daylight"],#faiReplyToast[data-ai-theme="daylight"]{--fai-bg:#f8fafc;--fai-surf:#ffffff;--fai-surf2:#f1f5f9;--fai-msg:#eef4ff;--fai-ai-bg:linear-gradient(145deg,#eef2ff 0%,#e0f2fe 100%);--fai-ai-brd:#2563eb;--fai-ai-tag:#1d4ed8;--fai-txt:#0f172a;--fai-txt2:#334155;--fai-muted:#64748b;--fai-brd:rgba(59,130,246,.35);--fai-brd2:rgba(15,23,42,.12);--fai-head:linear-gradient(135deg,#1d4ed8,#2563eb 55%,#4f46e5);--fai-accent:linear-gradient(135deg,#2563eb,#4f46e5);--fai-accent-solid:#2563eb;--fai-user-bg:linear-gradient(135deg,#0f172a,#334155);--fai-h:#1d4ed8;--fai-tbl-th:#dbeafe;--fai-tbl-th-txt:#1e3a8a;--fai-inp-bg:#ffffff;--fai-chip-bg:rgba(15,23,42,.06);--fai-pill-bg:rgba(255,255,255,.96);--fai-head-sub:#dbeafe;--fai-pop-bg:#ffffff}',
      /* Emerald Fleet */
      '#faiDrawer[data-ai-theme="emerald"],#faiDockPill[data-ai-theme="emerald"],#faiPulse[data-ai-theme="emerald"],#faiReplyToast[data-ai-theme="emerald"]{--fai-bg:#041512;--fai-surf:#06201b;--fai-surf2:#072a23;--fai-msg:#0a322a;--fai-ai-bg:linear-gradient(145deg,#073b31 0%,#0b4a42 100%);--fai-ai-brd:#10b981;--fai-ai-tag:#6ee7b7;--fai-txt:#ecfdf5;--fai-txt2:#a7f3d0;--fai-muted:#6ee7b7;--fai-brd:rgba(16,185,129,.45);--fai-brd2:rgba(167,243,208,.12);--fai-head:linear-gradient(135deg,#064e3b,#047857 55%,#0d9488);--fai-accent:linear-gradient(135deg,#059669,#14b8a6);--fai-accent-solid:#10b981;--fai-user-bg:linear-gradient(135deg,#0f766e,#0d9488);--fai-h:#34d399;--fai-tbl-th:#064e3b;--fai-tbl-th-txt:#a7f3d0;--fai-inp-bg:#041512;--fai-chip-bg:rgba(16,185,129,.12);--fai-pill-bg:rgba(6,32,27,.94);--fai-head-sub:#a7f3d0;--fai-pop-bg:#0a322a}',
      /* Sunset Amber */
      '#faiDrawer[data-ai-theme="sunset"],#faiDockPill[data-ai-theme="sunset"],#faiPulse[data-ai-theme="sunset"],#faiReplyToast[data-ai-theme="sunset"]{--fai-bg:#140e0a;--fai-surf:#1c1410;--fai-surf2:#241913;--fai-msg:#2a1d16;--fai-ai-bg:linear-gradient(145deg,#3a2010 0%,#2f1d14 100%);--fai-ai-brd:#f59e0b;--fai-ai-tag:#fcd34d;--fai-txt:#fffbeb;--fai-txt2:#fde68a;--fai-muted:#d6b48a;--fai-brd:rgba(245,158,11,.45);--fai-brd2:rgba(253,230,138,.12);--fai-head:linear-gradient(135deg,#7c2d12,#b45309 55%,#d97706);--fai-accent:linear-gradient(135deg,#ea580c,#f59e0b);--fai-accent-solid:#f59e0b;--fai-user-bg:linear-gradient(135deg,#9a3412,#c2410c);--fai-h:#fbbf24;--fai-tbl-th:#431407;--fai-tbl-th-txt:#fde68a;--fai-inp-bg:#140e0a;--fai-chip-bg:rgba(245,158,11,.12);--fai-pill-bg:rgba(28,20,16,.95);--fai-head-sub:#fef3c7;--fai-pop-bg:#2a1d16}',
      /* Ocean Pro */
      '#faiDrawer[data-ai-theme="ocean"],#faiDockPill[data-ai-theme="ocean"],#faiPulse[data-ai-theme="ocean"],#faiReplyToast[data-ai-theme="ocean"]{--fai-bg:#06131f;--fai-surf:#0a1d2e;--fai-surf2:#0d253b;--fai-msg:#112e47;--fai-ai-bg:linear-gradient(145deg,#0d3659 0%,#0f2942 100%);--fai-ai-brd:#06b6d4;--fai-ai-tag:#67e8f9;--fai-txt:#f0f9ff;--fai-txt2:#bae6fd;--fai-muted:#7dd3fc;--fai-brd:rgba(6,182,212,.45);--fai-brd2:rgba(186,230,253,.12);--fai-head:linear-gradient(135deg,#0c4a6e,#0369a1 55%,#0891b2);--fai-accent:linear-gradient(135deg,#0284c7,#06b6d4);--fai-accent-solid:#06b6d4;--fai-user-bg:linear-gradient(135deg,#0369a1,#0284c7);--fai-h:#38bdf8;--fai-tbl-th:#0c4a6e;--fai-tbl-th-txt:#bae6fd;--fai-inp-bg:#06131f;--fai-chip-bg:rgba(6,182,212,.12);--fai-pill-bg:rgba(10,29,46,.95);--fai-head-sub:#bae6fd;--fai-pop-bg:#112e47}',

      /* Quota Degraded (Basic Model Fallback) Distinct Warning Color Override */
      '#faiDrawer[data-ai-degraded="1"],#faiDockPill[data-ai-degraded="1"],#faiPulse[data-ai-degraded="1"],#faiReplyToast[data-ai-degraded="1"]{--fai-head:linear-gradient(135deg,#9a3412,#c2410c 55%,#d97706)!important;--fai-brd:rgba(245,158,11,.85)!important;--fai-ai-bg:linear-gradient(145deg,rgba(217,119,6,.22),rgba(180,83,9,.12))!important;--fai-ai-brd:#f59e0b!important;--fai-ai-tag:#fbbf24!important;--fai-accent:linear-gradient(135deg,#d97706,#ea580c)!important;--fai-accent-solid:#f59e0b!important;--fai-head-sub:#fef3c7!important}',
      '.fai-deg-banner{padding:8px 11px;background:linear-gradient(90deg,rgba(217,119,6,.22),rgba(234,88,12,.18));border-bottom:1px solid rgba(245,158,11,.55);color:var(--fai-txt);font-size:11px;display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '#faiDockPill{position:fixed;right:16px;bottom:14px;z-index:99800;display:flex;align-items:center;gap:4px;background:var(--fai-pill-bg);backdrop-filter:blur(10px);border:1px solid var(--fai-brd);border-radius:999px;padding:4px 6px 4px 12px;box-shadow:0 8px 26px rgba(0,0,0,.35)}',
      '#faiFabBtn{background:none;border:none;color:var(--fai-txt);font-weight:800;font-size:12px;display:inline-flex;align-items:center;gap:7px;cursor:pointer;padding:4px 4px;font-family:inherit}',
      '#faiHideFabBtn{width:24px;height:24px;border-radius:50%;border:none;background:var(--fai-chip-bg);color:var(--fai-muted);font-size:11px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}',
      '#faiHideFabBtn:hover{background:rgba(239,68,68,.25);color:#ef4444}',
      '#faiDrawer{position:fixed;right:16px;bottom:62px;z-index:99810;width:430px;max-width:calc(100vw - 24px);height:600px;max-height:calc(100vh - 84px);background:var(--fai-surf);color:var(--fai-txt);border:1px solid var(--fai-brd);border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.55);display:none;flex-direction:column;overflow:hidden;transition:width .2s,height .2s;box-sizing:border-box}',
      '#faiDrawer *,#faiDrawer *::before,#faiDrawer *::after{box-sizing:border-box}',
      '#faiDrawer.wide{width:920px;height:85vh;bottom:20px;right:20px}',
      '.fai-head{padding:10px 12px;background:var(--fai-head);color:#fff;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid rgba(255,255,255,.14);flex-shrink:0}',
      '.fai-hbtn{width:27px;height:27px;border-radius:8px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.12);color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:11.5px;flex-shrink:0}',
      '.fai-hbtn:hover,.fai-hbtn.on{background:rgba(255,255,255,.28)}',
      '.fai-popover{background:var(--fai-pop-bg);border-bottom:1px solid var(--fai-brd);padding:10px 12px;font-size:11px;color:var(--fai-txt);box-shadow:0 8px 24px rgba(0,0,0,.22);max-height:265px;overflow-y:auto;flex-shrink:0}',
      '.fai-deg-banner{padding:8px 11px;background:linear-gradient(90deg,rgba(217,119,6,.22),rgba(234,88,12,.18));border-bottom:1px solid rgba(245,158,11,.55);color:var(--fai-txt);font-size:11px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}',
      '.fai-theme-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px}',
      '.fai-tchip{display:flex;align-items:center;gap:6px;padding:5px 7px;border-radius:9px;border:1px solid var(--fai-brd2);background:var(--fai-chip-bg);color:var(--fai-txt);font-size:10.5px;font-weight:700;cursor:pointer}',
      '.fai-tchip.on{border-color:var(--fai-accent-solid);box-shadow:0 0 0 1px var(--fai-accent-solid)}',
      '.fai-swatch{width:14px;height:14px;border-radius:50%;flex-shrink:0;border:1px solid rgba(255,255,255,.35)}',
      '.fai-qbar{height:7px;border-radius:999px;background:var(--fai-brd2);overflow:hidden;margin:5px 0}',
      '.fai-qfill{height:100%;background:var(--fai-accent);transition:width .3s}',
      '.fai-subbar{display:flex;gap:5px;padding:6px 10px;align-items:center;background:var(--fai-surf2);border-bottom:1px solid var(--fai-brd2);flex-wrap:wrap;flex-shrink:0}',
      '.fai-sub-sel{flex:1 1 135px;min-width:120px;height:27px;padding:0 8px;border-radius:8px;border:1px solid var(--fai-brd2);background:var(--fai-inp-bg);color:var(--fai-txt);font-size:11px;outline:none}',
      '.fai-sub-lang{height:27px;padding:0 6px;border-radius:8px;border:1px solid var(--fai-brd2);background:var(--fai-inp-bg);color:var(--fai-txt);font-size:10.5px;outline:none;flex-shrink:0}',
      '.fai-ctrlbar{display:flex;gap:5px;padding:6px 10px;align-items:center;overflow-x:auto;background:var(--fai-surf);border-bottom:1px solid var(--fai-brd2);scrollbar-width:none;flex-shrink:0}',
      '.fai-pbtn{height:26px;padding:0 8px;border-radius:8px;border:1px solid var(--fai-brd2);background:var(--fai-chip-bg);color:var(--fai-txt2);font-size:10.5px;font-weight:700;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:3px;flex-shrink:0}',
      '.fai-pbtn.on{background:var(--fai-accent);border-color:transparent;color:#fff}',
      '.fai-favbar{display:flex;gap:5px;padding:6px 10px;flex-wrap:wrap;background:var(--fai-surf2);border-bottom:1px solid var(--fai-brd2);flex-shrink:0}',
      '.fai-favchip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;border:1px solid rgba(245,158,11,.4);background:rgba(245,158,11,.12);color:var(--fai-txt);font-size:10px;font-weight:700}',
      '#faiMsgs{flex:1 1 auto;min-height:140px;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--fai-bg)}',
      '.fai-msg{max-width:92%;padding:10px 12px;border-radius:14px;font-size:12.5px;line-height:1.55;word-break:break-word;animation:faiBubbleIn .22s ease-out}',
      '.fai-msg.user{align-self:flex-end;background:var(--fai-user-bg);color:#fff;border-bottom-right-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.18)}',
      '.fai-msg.model{align-self:flex-start;background:var(--fai-ai-bg);border:1px solid var(--fai-brd2);border-left:3.5px solid var(--fai-ai-brd);color:var(--fai-txt);border-bottom-left-radius:4px;box-shadow:0 4px 16px rgba(0,0,0,.14)}',
      '.fai-msg.rtl.model{border-left:1px solid var(--fai-brd2);border-right:3.5px solid var(--fai-ai-brd)}',
      '.fai-ai-tag{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:10.5px;font-weight:800;color:var(--fai-ai-tag);margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid var(--fai-brd2);letter-spacing:.2px}',
      '.fai-u-bar{display:flex;align-items:center;justify-content:flex-end;gap:4px;margin-top:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,.16);direction:ltr}',
      '.fai-u-star{background:rgba(255,255,255,.12);border:none;color:rgba(255,255,255,.88);cursor:pointer;font-size:10.5px;padding:2px 6px;border-radius:6px;line-height:1.2;display:inline-flex;align-items:center;justify-content:center}',
      '.fai-u-star:hover{background:rgba(255,255,255,.26);color:#fde047}',
      '.fai-meta-pill{display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border-radius:6px;background:var(--fai-chip-bg);font-size:9.5px;font-weight:700;white-space:nowrap}',
      '.fai-mem-chip{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:8px;background:var(--fai-chip-bg);border:1px solid var(--fai-brd2);font-size:10.5px;margin-top:4px}',
      '.fai-edit-bar{padding:6px 10px;background:rgba(245,158,11,.15);border-top:1px solid rgba(245,158,11,.45);display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:var(--fai-txt)}',
      '.fai-hist-search{width:100%;padding:6px 9px;border-radius:8px;border:1px solid var(--fai-brd2);background:var(--fai-inp-bg);color:var(--fai-txt);font-size:11px;outline:none;margin-top:6px;box-sizing:border-box}',
      '.fai-hist-search:focus{border-color:var(--fai-accent-solid)}',
      '.fai-hist-list{max-height:190px;overflow-y:auto;margin-top:6px;display:flex;flex-direction:column;gap:4px}',
      '.fai-hist-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:9px;border:1px solid var(--fai-brd2);background:var(--fai-chip-bg);cursor:pointer}',
      '.fai-hist-item.active{border-color:var(--fai-accent-solid);box-shadow:inset 3px 0 0 var(--fai-accent-solid)}',
      '.fai-hist-item:hover{border-color:var(--fai-brd)}',
      '@keyframes faiBubbleIn{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}',
      '@keyframes faiPulseGlow{0%,100%{box-shadow:0 0 0 0 rgba(16,185,129,.78),0 8px 26px rgba(0,0,0,.35);transform:scale(1)}50%{box-shadow:0 0 0 9px rgba(16,185,129,0),0 10px 30px rgba(16,185,129,.45);transform:scale(1.06)}}',
      '#headerAiBtn{position:relative}',
      '.fai-blink{animation:faiPulseGlow 1.15s ease-in-out infinite!important;border-color:#10b981!important}',
      '.fai-unread-badge{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#ef4444;color:#fff;font-size:10px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 8px rgba(239,68,68,.55);line-height:1}',
      '#faiReplyToast{position:fixed;right:16px;bottom:64px;z-index:99825;width:300px;max-width:calc(100vw - 24px);background:var(--fai-pop-bg);color:var(--fai-txt);border:1.5px solid var(--fai-ai-brd);border-radius:14px;padding:10px 12px;box-shadow:0 14px 38px rgba(0,0,0,.42);cursor:pointer;display:none;animation:faiBubbleIn .25s ease-out}',
      '.fai-steps{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:7px;padding-bottom:6px;border-bottom:1px dashed var(--fai-brd2)}',
      '.fai-step{font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);color:#10b981}',
      '.fai-h2,.fai-h3{font-weight:900;color:var(--fai-h);margin:4px 0 5px;font-size:13px}',
      '.fai-quote{margin-top:6px;padding:6px 9px;border-left:3px solid var(--fai-accent-solid);background:var(--fai-chip-bg);border-radius:6px;font-size:11px;color:var(--fai-txt2)}',
      '.fai-li{padding-left:5px;margin:2px 0}',
      '.fai-tbl-w{overflow-x:auto;margin:7px 0;border:1px solid var(--fai-brd2);border-radius:9px}',
      '.fai-tbl{width:100%;border-collapse:collapse;font-size:10.5px}',
      '.fai-tbl th{background:var(--fai-tbl-th);color:var(--fai-tbl-th-txt);padding:5px 7px;text-align:left;white-space:nowrap}',
      '.fai-tbl td{padding:5px 7px;border-top:1px solid var(--fai-brd2);white-space:nowrap;color:var(--fai-txt)}',
      '.fai-dl{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.45);text-decoration:none;color:var(--fai-txt)}',
      '.fai-act-row{display:flex;gap:5px;flex-wrap:wrap;margin-top:7px}',
      '.fai-act-chip{padding:4.5px 9px;border-radius:8px;border:1px solid rgba(56,189,248,.45);background:rgba(56,189,248,.14);color:var(--fai-h);font-size:10.5px;font-weight:700;cursor:pointer}',
      '.fai-act-chip.ok{border-color:rgba(16,185,129,.5);background:rgba(16,185,129,.16);color:#10b981}',
      '.fai-prompts{display:flex;gap:5px;padding:6px 10px;overflow-x:auto;background:var(--fai-surf);border-top:1px solid var(--fai-brd2);scrollbar-width:none;flex-shrink:0}',
      '.fai-qchip{padding:4px 9px;border-radius:999px;border:1px solid var(--fai-brd2);background:var(--fai-chip-bg);color:var(--fai-txt2);font-size:10.5px;font-weight:700;cursor:pointer;white-space:nowrap;flex-shrink:0}',
      '.fai-qchip:hover{border-color:var(--fai-accent-solid);color:var(--fai-txt)}',
      '.fai-foot{padding:8px 10px;background:var(--fai-surf2);border-top:1px solid var(--fai-brd2);display:flex;gap:6px;align-items:center;flex-shrink:0}',
      '#faiInput{flex:1;padding:8px 11px;border-radius:10px;border:1px solid var(--fai-brd2);background:var(--fai-inp-bg);color:var(--fai-txt);font-size:12px;outline:none;font-family:inherit;min-width:0}',
      '#faiInput:focus{border-color:var(--fai-accent-solid)}',
      '.fai-icon-btn{width:32px;height:32px;border-radius:9px;border:1px solid var(--fai-brd2);background:var(--fai-chip-bg);color:var(--fai-txt);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:12px}',
      '.fai-send{background:var(--fai-accent);border:none;color:#fff}',
      '#faiPulse{position:fixed;right:16px;bottom:62px;z-index:99795;max-width:275px;background:var(--fai-pill-bg);backdrop-filter:blur(12px);border:1px solid var(--fai-brd);border-radius:14px;padding:9px 11px;color:var(--fai-txt);box-shadow:0 12px 34px rgba(0,0,0,.45);display:none}',
      '#faiSlashMenu{position:absolute;left:10px;right:10px;bottom:52px;z-index:30;max-height:220px;overflow-y:auto;background:var(--fai-pop-bg);border:1px solid var(--fai-brd);border-radius:11px;padding:5px;display:none;flex-direction:column;gap:2px;box-shadow:0 12px 32px rgba(0,0,0,.45)}',
      '.fai-slash-item{padding:6px 9px;border-radius:7px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--fai-txt)}',
      '.fai-slash-item:hover{background:var(--fai-chip-bg)}',
      '.fai-follow-row{display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;padding-top:7px;border-top:1px dashed var(--fai-brd2)}',
      '.fai-fchip{padding:4px 9px;border-radius:10px;border:1px solid var(--fai-brd);background:var(--fai-chip-bg);color:var(--fai-txt);font-size:10.5px;font-weight:700;cursor:pointer;text-align:start;line-height:1.35}',
      '.fai-fchip:hover{background:var(--fai-accent);color:#fff;border-color:transparent}',
      '.fai-mtools{display:flex;gap:5px;align-items:center;justify-content:flex-end;flex-wrap:wrap;margin-top:7px;padding-top:5px;border-top:1px dashed var(--fai-brd2);font-size:9.5px;color:var(--fai-muted)}',
      '.fai-mtbtn{background:var(--fai-chip-bg);border:1px solid var(--fai-brd2);color:var(--fai-txt2);cursor:pointer;font-size:10px;padding:3px 7px;border-radius:6px;display:inline-flex;align-items:center;gap:3px}',
      '.fai-mtbtn:hover{border-color:var(--fai-accent-solid);color:var(--fai-txt)}',
      '.fai-msg.rtl{direction:rtl;text-align:right;line-height:1.68;font-family:"Segoe UI",Tahoma,Arial,sans-serif}',
      '.fai-msg.rtl .fai-li{padding-left:0;padding-right:6px}',
      '.fai-msg.rtl .fai-quote{border-left:none;border-right:3px solid var(--fai-accent-solid)}',
      '.fai-msg.rtl .fai-tbl th,.fai-msg.rtl .fai-tbl td{text-align:right}',
      '.fai-msg.rtl .fai-u-star{margin-left:0;margin-right:6px}',
      '.fai-msg.rtl .fai-steps,.fai-msg.rtl .fai-act-row,.fai-msg.rtl .fai-follow-row{direction:rtl}',
      '.fai-msg.rtl .fai-mtools{direction:ltr;justify-content:flex-start}',
      '.fai-msg.rtl code{direction:ltr;unicode-bidi:isolate;display:inline-block}',
      '#faiInput.rtl{direction:rtl;text-align:right}',
      '#faiDrawer.drag-over{box-shadow:0 0 0 3px #38bdf8,0 24px 70px rgba(0,0,0,.6)!important}',
      '.fai-drop-ov{position:absolute;inset:0;z-index:60;background:rgba(15,23,42,.86);backdrop-filter:blur(6px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#38bdf8;font-weight:900;font-size:14px;border:2.5px dashed #38bdf8;border-radius:16px;pointer-events:none}',
      '.fai-reply-bar{padding:6px 10px;background:var(--fai-surf2);border-top:1px solid var(--fai-brd);display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:var(--fai-txt2)}',
      '.fai-reply-quote{padding:4px 8px;margin-bottom:6px;border-left:3px solid rgba(255,255,255,.55);background:rgba(0,0,0,.18);border-radius:6px;font-size:10.5px;opacity:.92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fai-files-bar{padding:6px 10px;background:var(--fai-surf2);border-top:1px solid var(--fai-brd);display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.fai-fchip-att{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border-radius:8px;background:var(--fai-chip-bg);border:1px solid var(--fai-brd2);font-size:10.5px;color:var(--fai-txt);max-width:190px}',
      '.fai-gen-img-w{margin-top:8px;border-radius:12px;overflow:hidden;border:1px solid var(--fai-brd);background:#000}',
      '.fai-gen-img-w img{width:100%;max-height:290px;object-fit:cover;display:block;cursor:pointer}',
      '.fai-prop-card{margin-top:9px;border-radius:12px;border:1.5px solid var(--fai-ai-brd);background:var(--fai-surf);padding:10px;display:flex;flex-direction:column;gap:7px;font-size:11px;color:var(--fai-txt)}',
      '.fai-prop-stats{display:flex;gap:5px;flex-wrap:wrap}',
      '.fai-prop-stat{padding:2px 7px;border-radius:999px;font-size:10px;font-weight:800;background:var(--fai-chip-bg)}',
      '.fai-prop-unmatched{padding:6px 8px;border-radius:8px;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.38);color:#ef4444;font-size:10.5px;max-height:100px;overflow-y:auto}',
      '.fai-prop-btns{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:2px}'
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
          '<i class="fa-solid fa-wand-magic-sparkles" style="color:var(--fai-accent-solid)"></i>' +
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
      var d = document.createElement('div');
      d.id = 'faiDrawer';
      d.ondragover = function (e) { e.preventDefault(); if (!S.dragOver) { S.dragOver = true; d.classList.add('drag-over'); var ov = $('faiDropOv'); if (ov) ov.style.display = 'flex'; } };
      d.ondragleave = function (e) { if (e.target === d) { S.dragOver = false; d.classList.remove('drag-over'); var ov = $('faiDropOv'); if (ov) ov.style.display = 'none'; } };
      d.ondrop = function (e) {
        e.preventDefault();
        S.dragOver = false; d.classList.remove('drag-over');
        var ov = $('faiDropOv'); if (ov) ov.style.display = 'none';
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
      };
      d.onpaste = function (e) {
        var items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        var files = [];
        for (var i = 0; i < items.length; i++) {
          if (items[i].kind === 'file') { var f = items[i].getAsFile(); if (f) files.push(f); }
        }
        if (files.length) { e.preventDefault(); addFiles(files); }
      };
      document.body.appendChild(d);
    }
    if (!$('faiImgInput')) {
      var fi = document.createElement('input');
      fi.id = 'faiImgInput'; fi.type = 'file'; fi.multiple = true;
      fi.accept = 'image/*,.pdf,.xlsx,.xls,.csv,.zip,.docx,.txt,.md,.json,.xml,.log';
      fi.style.display = 'none';
      fi.onchange = function (ev) { if (ev.target && ev.target.files) addFiles(ev.target.files); ev.target.value = ''; };
      document.body.appendChild(fi);
    }
    if (!$('faiFolderInput')) {
      var fo = document.createElement('input');
      fo.id = 'faiFolderInput'; fo.type = 'file'; fo.multiple = true;
      fo.setAttribute('webkitdirectory', '');
      fo.setAttribute('directory', '');
      fo.style.display = 'none';
      fo.onchange = function (ev) { if (ev.target && ev.target.files) addFiles(ev.target.files, true); ev.target.value = ''; };
      document.body.appendChild(fo);
    }
    applyThemeAttrs();
  }

  function renderQuotaPopover(pool) {
    var totalK = pool.totalKeys || 0;
    var reqToday = pool.requestsToday || 0;
    var dailyCap = pool.dailyCapEst || (totalK * 1500);
    var rem = pool.remainingEst != null ? pool.remainingEst : Math.max(0, dailyCap - reqToday);
    var pct = pool.usagePct || 0;
    var rpm = pool.rpmLast60s || 0;
    var rpmCap = pool.rpmCapEst || (totalK * 15);
    var lat = pool.lastLatencyMs ? (pool.lastLatencyMs / 1000).toFixed(1) + 's' : '—';
    var keys = Array.isArray(pool.keysDetail) ? pool.keysDetail : [];
    var keysHtml = keys.length
      ? '<div style="font-size:10px;font-weight:800;color:#7c3aed;margin-top:6px">⚡ Rotation Multi-Comptes × Multi-Modèles Gemini 3/4 (~1 100 req/j par clé)</div>' +
        keys.map(function (k) {
          var rm = k.readyModels != null ? (' · ' + k.readyModels + '/' + (pool.activeModelMatrixCount || 7) + ' mod.') : '';
          var badge = k.status === 'ready' ? '<span style="color:#10b981;font-weight:800">🟢 Prêt' + rm + '</span>'
            : (k.status === 'basic_only' ? '<span style="color:#f59e0b;font-weight:800">Gemma 4</span>'
            : (k.status === 'cooldown' ? '<span style="color:#f59e0b;font-weight:800">⏳ Pause ' + (k.cooldownSec || 60) + 's</span>' : '<span style="color:#ef4444;font-weight:800">🔴 Invalide</span>'));
          return '<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-top:1px dashed var(--fai-brd2)">' +
            '<span>🔑 ' + esc(k.label) + '</span>' +
            '<span style="display:flex;gap:8px;align-items:center"><span style="color:var(--fai-muted)">' + (k.calls || 0) + ' appels</span>' + badge + '</span></div>';
        }).join('')
      : '<div style="color:var(--fai-muted);padding:4px 0">Aucune clé Gemini active (Mode Local).</div>';

    return '<div class="fai-popover">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;font-weight:800">' +
        '<span>📊 Quotas &amp; Limites API en Direct</span>' +
        '<div style="display:flex;gap:5px">' +
          '<button type="button" class="fai-mtbtn" onclick="FleetAIChat.refreshStatus()"><i class="fa-solid fa-rotate"></i></button>' +
          '<button type="button" class="fai-mtbtn" onclick="FleetAIChat.openSettings()"><i class="fa-solid fa-key"></i> Gérer</button>' +
        '</div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:7px">' +
        '<div style="padding:5px 7px;border-radius:8px;background:var(--fai-chip-bg)">' +
          '<div style="font-size:9.5px;color:var(--fai-muted)">Aujourd\'hui</div>' +
          '<div style="font-weight:900;font-size:12px">' + reqToday + ' / ' + dailyCap.toLocaleString('fr-FR') + '</div>' +
        '</div>' +
        '<div style="padding:5px 7px;border-radius:8px;background:var(--fai-chip-bg)">' +
          '<div style="font-size:9.5px;color:var(--fai-muted)">Vitesse (RPM)</div>' +
          '<div style="font-weight:900;font-size:12px">' + rpm + ' / ' + rpmCap + '/min</div>' +
        '</div>' +
        '<div style="padding:5px 7px;border-radius:8px;background:var(--fai-chip-bg)">' +
          '<div style="font-size:9.5px;color:var(--fai-muted)">Dernière rép.</div>' +
          '<div style="font-weight:900;font-size:12px">⚡ ' + lat + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="fai-qbar"><div class="fai-qfill" style="width:' + Math.min(100, Math.max(2, pct)) + '%"></div></div>' +
      '<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--fai-muted);margin-bottom:5px">' +
        '<span>Restant estimé : <b style="color:var(--fai-txt)">' + rem.toLocaleString('fr-FR') + ' req/jour</b></span>' +
        '<span>' + pct + '% utilisé</span>' +
      '</div>' +
      '<div style="max-height:110px;overflow-y:auto">' + keysHtml + '</div>' +
    '</div>';
  }

  function renderThemePopover() {
    return '<div class="fai-popover">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;font-weight:800">' +
        '<span>🎨 Thème de Douroub AI</span>' +
        '<span style="font-size:10px;color:var(--fai-muted)">Sauvegardé automatiquement</span>' +
      '</div>' +
      '<div class="fai-theme-grid">' +
        THEMES.map(function (t) {
          return '<button type="button" class="fai-tchip' + (S.theme === t.id ? ' on' : '') + '" onclick="FleetAIChat.setTheme(\'' + t.id + '\')">' +
            '<span class="fai-swatch" style="background:' + t.swatch + '"></span><span>' + esc(t.label) + '</span></button>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function formatRelTime(ts) {
    if (!ts) return '';
    var d = new Date(ts), now = new Date();
    var hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return "Aujourd'hui " + hh + ':' + mm;
    var y = new Date(now.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return 'Hier ' + hh + ':' + mm;
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + hh + ':' + mm;
  }

  function playReplySound() {
    if (!S.replySound) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!S._audioCtx) S._audioCtx = new AC();
      var ctx = S._audioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      var now = ctx.currentTime;
      [[587.33, 0, 0.14], [880, 0.12, 0.22]].forEach(function (n) {
        var osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = 'sine'; osc.frequency.setValueAtTime(n[0], now + n[1]);
        gain.gain.setValueAtTime(0.001, now + n[1]);
        gain.gain.exponentialRampToValueAtTime(0.11, now + n[1] + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + n[1] + n[2]);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + n[1]); osc.stop(now + n[1] + n[2] + 0.02);
      });
    } catch (_) {}
  }

  function updateUnreadIndicators() {
    var cnt = S.unreadCount || 0;
    ['faiDockPill', 'headerAiBtn'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.classList.toggle('fai-blink', cnt > 0);
      var b = el.querySelector('.fai-unread-badge');
      if (cnt > 0) {
        if (!b) { b = document.createElement('span'); b.className = 'fai-unread-badge'; el.appendChild(b); }
        b.textContent = cnt > 9 ? '9+' : String(cnt);
      } else if (b) { b.remove(); }
    });
  }

  function dismissReplyToast() {
    var t = $('faiReplyToast'); if (t) t.style.display = 'none';
  }

  function showReplyToast(previewText) {
    ensureDom();
    var t = $('faiReplyToast');
    if (!t) { t = document.createElement('div'); t.id = 'faiReplyToast'; document.body.appendChild(t); }
    t.style.bottom = S.fabHidden ? '18px' : '64px';
    var clean = String(previewText || '').replace(/[#*`|>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 125);
    t.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">' +
        '<b style="font-size:11.5px;color:var(--fai-ai-tag)">🤖 Douroub AI a répondu !</b>' +
        '<button type="button" onclick="event.stopPropagation();FleetAIChat.dismissReplyToast()" style="background:none;border:none;color:var(--fai-muted);cursor:pointer;font-size:12px">✕</button>' +
      '</div>' +
      '<div dir="auto" style="font-size:11px;color:var(--fai-txt);line-height:1.4">' + esc(clean) + (clean.length >= 125 ? '…' : '') + '</div>' +
      '<div style="margin-top:5px;font-size:10px;font-weight:800;color:var(--fai-h)">Cliquer pour ouvrir la réponse →</div>';
    t.onclick = function () { if (window.FleetAIChat && FleetAIChat.openFromToast) FleetAIChat.openFromToast(); };
    t.style.display = 'block';
    applyThemeAttrs();
  }

  function clearUnread() {
    S.unreadCount = 0; updateUnreadIndicators(); dismissReplyToast();
  }

  function buildStatusText() {
    var pool = (S.status && S.status.pool) || {};
    var degraded = isQuotaDegraded();
    var latStr = pool.lastLatencyMs ? (' · ⚡' + (pool.lastLatencyMs / 1000).toFixed(1) + 's') : '';
    if (!S.status.ready) return '🟡 Mode Local';
    var remStr = pool.remainingEst != null ? (' · ' + pool.remainingEst.toLocaleString('fr-FR') + ' rest.') : '';
    var smartN = pool.smartHealthyKeys != null ? pool.smartHealthyKeys : (pool.healthyKeys || 0);
    return degraded ? ('⚠️ Mode Secours Gemma 4' + latStr) : ('🧠 Gemini 3/4 · 🔑 ' + smartN + '/' + (pool.totalKeys || 0) + remStr + latStr);
  }

  function updateStatusUi() {
    applyThemeAttrs();
    var st = $('faiStatusTxt');
    if (st) st.textContent = buildStatusText();
    var qm = $('faiQuotaMount');
    if (qm && S.quotaOpen) qm.innerHTML = renderQuotaPopover((S.status && S.status.pool) || {});
  }

  function renderHistoryListHtml() {
    var q = String(S.historySearch || '').trim().toLowerCase();
    var items = S.sessions.filter(function (s) {
      if (!q) return true;
      if (String(s.title || '').toLowerCase().indexOf(q) >= 0) return true;
      return (s.messages || []).some(function (m) { return !m.isWelcome && String(m.text || '').toLowerCase().indexOf(q) >= 0; });
    });
    if (!items.length) return '<div style="padding:10px;text-align:center;color:var(--fai-muted);font-size:11px">Aucune conversation trouvée.</div>';
    return items.map(function (s) {
      var active = s.id === S.activeSessionId;
      var cnt = (s.messages || []).filter(function (m) { return !m.isWelcome; }).length;
      return '<div class="fai-hist-item' + (active ? ' active' : '') + '" onclick="FleetAIChat.switchSession(\'' + esc(s.id) + '\')">' +
        '<div style="min-width:0;flex:1">' +
          '<div style="font-weight:800;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + (active ? '🟢 ' : '💬 ') + esc(s.title || 'Discussion') + '</div>' +
          '<div style="font-size:9.5px;color:var(--fai-muted)">' + cnt + ' msg · ' + esc(formatRelTime(s.updatedAt)) + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:3px;flex-shrink:0">' +
          '<button type="button" class="fai-mtbtn" title="Renommer" onclick="event.stopPropagation();FleetAIChat.renameSession(\'' + esc(s.id) + '\')"><i class="fa-solid fa-pen"></i></button>' +
          '<button type="button" class="fai-mtbtn" style="color:#ef4444" title="Supprimer cette discussion" onclick="event.stopPropagation();FleetAIChat.deleteSession(\'' + esc(s.id) + '\')"><i class="fa-solid fa-trash"></i></button>' +
        '</div></div>';
    }).join('');
  }

  function renderHistoryPopover() {
    return '<div class="fai-popover">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:800">' +
        '<span>🕘 Historique (' + S.sessions.length + ')</span>' +
        '<div style="display:flex;gap:4px">' +
          '<button type="button" class="fai-mtbtn" onclick="FleetAIChat.newSession()"><i class="fa-solid fa-plus"></i> Nouveau</button>' +
          '<button type="button" class="fai-mtbtn" style="color:#ef4444" onclick="FleetAIChat.clearAllSessions()"><i class="fa-solid fa-broom"></i> Tout effacer</button>' +
        '</div>' +
      '</div>' +
      '<input id="faiHistSearch" class="fai-hist-search" type="text" value="' + esc(S.historySearch) + '" placeholder="Rechercher dans l\'historique (titre ou message)…" oninput="FleetAIChat.setHistorySearch(this.value)">' +
      '<div id="faiHistList" class="fai-hist-list">' + renderHistoryListHtml() + '</div>' +
    '</div>';
  }

  function getAdaptiveQuickPrompts() {
    var isAr = S.language === 'ar' || (S.language === 'auto' && S.memory.preferredLang === 'ar');
    var baseList = (isAr ? QUICK_PROMPTS_AR : QUICK_PROMPTS).slice();
    var fc = window.FleetCompanion;
    if (!fc || !fc.getInterestProfile) return baseList;
    var prof = fc.getInterestProfile();
    var custom = [];
    var topTrucks = Object.keys(prof.trackedTrucks || {}).sort(function (a, b) { return prof.trackedTrucks[b] - prof.trackedTrucks[a]; });
    if (topTrucks.length && prof.trackedTrucks[topTrucks[0]] >= 20) {
      var tk = topTrucks[0].toUpperCase();
      custom.push({
        ic: '🎯',
        lbl: isAr ? ('حالة ' + tk) : ('État ' + tk),
        q: isAr ? ('اعطيني الحالة الكاملة تاع ' + tk + ' ضك (البلاصة، المازوت، الفيدونج).') : ('Donne-moi le bilan complet en direct de ' + tk + ' (position, GPS, carburant, vidange).')
      });
    }
    var topPlaces = Object.keys(prof.trackedPlaces || {}).sort(function (a, b) { return prof.trackedPlaces[b] - prof.trackedPlaces[a]; });
    if (topPlaces.length && prof.trackedPlaces[topPlaces[0]] >= 20) {
      var pl = topPlaces[0].charAt(0).toUpperCase() + topPlaces[0].slice(1);
      custom.push({
        ic: '📍',
        lbl: isAr ? ('شاحنات ' + pl) : ('Camions ' + pl),
        q: isAr ? ('شكون الشاحنات لي راهم في ولا قرب ' + pl + ' ضك؟') : ('Quels camions sont actuellement à ou près de ' + pl + ' ?')
      });
    }
    return custom.concat(baseList).slice(0, 8);
  }

  function exportChatTranscript() {
    var sess = currentSession();
    var lines = ['# Douroub AI — ' + (sess.title || 'Discussion'), 'Date : ' + new Date().toLocaleString('fr-FR'), ''];
    (sess.messages || []).forEach(function (m) {
      if (m.isWelcome) return;
      lines.push('### ' + (m.role === 'user' ? '👤 Utilisateur' : '🤖 Douroub AI') + (m.ts ? (' (' + formatRelTime(m.ts) + ')') : ''));
      lines.push(String(m.text || ''));
      lines.push('');
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'Douroub_AI_' + String(sess.title || 'Chat').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) + '.md';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('💾 Conversation exportée en Markdown !', 'success');
  }

  function renderMemoryPopover() {
    var uname = (localStorage.getItem('fleetUsername') || '').trim() || 'Non défini';
    var facts = S.memory.facts || [];
    var watchers = S.memory.watchers || [];
    var fc = window.FleetCompanion;
    var prof = (fc && fc.getInterestProfile) ? fc.getInterestProfile() : { topicScores: {}, mutedTopics: [], trackedTrucks: {} };
    var prefs = (fc && fc.getNotifPrefs) ? fc.getNotifPrefs() : {};
    var meta = (fc && fc.TOPIC_META) || {};
    var topicsHtml = Object.keys(meta).map(function (tk) {
      var m = meta[tk];
      var exp = prefs[m.prefKey];
      var sc = Math.round(prof.topicScores[tk] || 0);
      var isMuted = exp === false || (prof.mutedTopics || []).indexOf(tk) >= 0;
      var badge = exp === true ? '<span style="color:#10b981;font-weight:800">ON</span>'
        : (isMuted ? '<span style="color:#ef4444;font-weight:800">OFF</span>'
        : ('<span style="color:#38bdf8;font-weight:700">Auto (' + sc + '%)</span>'));
      return '<button type="button" class="fai-mtbtn" style="justify-content:space-between;padding:4px 7px;width:100%" title="Cliquer pour basculer Auto IA / Toujours ON / Coupé" onclick="FleetAIChat.toggleTopicPref(\'' + tk + '\')">' +
        '<span>' + esc(m.label) + '</span>' + badge + '</button>';
    }).join('');
    var topTrk = Object.keys(prof.trackedTrucks || {}).sort(function (a, b) { return prof.trackedTrucks[b] - prof.trackedTrucks[a]; }).slice(0, 6);

    return '<div class="fai-popover">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:800">' +
        '<span>🧠 Mémoire &amp; Intérêts IA (' + esc(uname) + ')</span>' +
        '<div style="display:flex;gap:4px">' +
          '<button type="button" class="fai-mtbtn" onclick="FleetAIChat.addMemoryFact()">+ Règle</button>' +
          '<button type="button" class="fai-mtbtn" style="color:#ef4444" title="Réinitialiser mémoire & intérêts" onclick="FleetAIChat.clearMemory()"><i class="fa-solid fa-broom"></i></button>' +
        '</div>' +
      '</div>' +
      '<div style="font-size:10px;color:var(--fai-muted);margin-top:3px">L\'IA apprend automatiquement de vos chats : en mode <b>Auto</b>, elle ne notifie QUE ce qui vous intéresse (cliquez pour forcer ON/OFF, ou dites-le dans le chat).</div>' +
      '<div style="margin-top:7px;font-weight:800;font-size:10.5px;color:var(--fai-h)">🎯 Alertes &amp; Apprentissage (cliquer = Auto / ON / OFF)</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px">' + topicsHtml + '</div>' +
      (topTrk.length ? ('<div style="margin-top:6px;font-size:10px;color:var(--fai-txt2)"><b>🚛 Camions suivis :</b> ' + topTrk.map(function (t) { return esc(t.toUpperCase()); }).join(', ') + '</div>') : '') +
      '<div style="margin-top:7px;font-weight:800;font-size:10.5px;color:var(--fai-h)">🔔 Règles personnalisées (' + watchers.length + ')</div>' +
      (watchers.length
        ? watchers.map(function (w, i) { return '<div class="fai-mem-chip"><span dir="auto">🔔 ' + esc(w) + '</span><button type="button" style="background:none;border:none;color:#ef4444;cursor:pointer" onclick="FleetAIChat.delMemoryWatcher(' + i + ')">×</button></div>'; }).join('')
        : '<div style="font-size:10px;color:var(--fai-muted);margin-top:2px">Ex: dites « قولي غير كي يدخل كاميو للبارك » ou « Coupe les alertes GPS »</div>') +
      '<div style="margin-top:7px;font-weight:800;font-size:10.5px;color:var(--fai-ai-tag)">💡 Préférences retenues (' + facts.length + ')</div>' +
      (facts.length
        ? facts.map(function (f, i) { return '<div class="fai-mem-chip"><span dir="auto">• ' + esc(f) + '</span><button type="button" style="background:none;border:none;color:#ef4444;cursor:pointer" onclick="FleetAIChat.delMemoryFact(' + i + ')">×</button></div>'; }).join('')
        : '<div style="font-size:10px;color:var(--fai-muted);margin-top:2px">Aucune préférence enregistrée.</div>') +
    '</div>';
  }

  function renderExecutiveDispoCard(a, msgIdx, actIdx) {
    var k = a.kpis || {};
    var pill = function (lbl, val, col) {
      return '<div style="padding:7px 9px;border-radius:10px;background:' + col + '16;border:1px solid ' + col + '40;text-align:center">' +
        '<div style="font-size:15px;font-weight:900;color:' + col + '">' + (val || 0) + '</div>' +
        '<div style="font-size:9.5px;font-weight:700;color:var(--fai-txt);opacity:.85">' + lbl + '</div></div>';
    };
    var det = function (title, items, fmt) {
      if (!items || !items.length) return '';
      return '<details style="margin-top:6px;border:1px solid var(--fai-brd2);border-radius:9px;padding:5px 9px;background:rgba(15,23,42,.04)">' +
        '<summary style="cursor:pointer;font-weight:800;font-size:11px;color:var(--fai-h)">' + title + ' (' + items.length + ')</summary>' +
        '<div style="margin-top:5px;max-height:130px;overflow-y:auto;font-size:10.5px;display:flex;flex-direction:column;gap:3px">' +
          items.map(fmt).join('') +
        '</div></details>';
    };
    var pList = det('🔴 Camions En Panne', a.panneTrucks, function (x) { return '<div><b>' + esc(x.truck) + '</b> — <span style="color:#ef4444">' + esc(x.comment) + '</span></div>'; });
    var vList = det('🛢️ Vidanges Signalées', a.vidangeTrucks, function (x) { return '<div><b>' + esc(x.truck) + '</b> — <span style="color:#d97706">' + esc(x.comment) + '</span></div>'; });
    var dList = det('👤 Chauffeurs Indisponibles', a.unavailDrivers, function (x) { return '<div><b>' + esc(x.driver) + '</b> (' + esc(x.truck) + ') · <span style="color:#7c3aed;font-weight:700">' + esc(x.status) + '</span>' + (x.note ? ' — ' + esc(x.note) : '') + '</div>'; });
    var tList = det('🚛 Remorques En Panne', a.panneTrailers, function (x) { return '<div><b>' + esc(x.trailer) + '</b> (' + esc(x.truck) + ') — <span style="color:#dc2626">' + esc(x.comment) + '</span></div>'; });
    return '<div class="fai-prop-card" style="border-color:rgba(16,185,129,.45);background:linear-gradient(135deg,rgba(15,23,42,.04),rgba(16,185,129,.06))">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:7px">' +
        '<div style="font-weight:900;font-size:12.5px;color:var(--fai-h)">📊 ' + esc(a.title || 'Audit Exécutif Dispo') + '</div>' +
        '<span style="font-size:10px;padding:2px 8px;border-radius:999px;background:rgba(16,185,129,.15);color:#059669;font-weight:800">' + esc(a.date || '') + ' · 0 Quota</span>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(74px,1fr));gap:6px">' +
        pill('🟢 Dispo', k.dispo, '#10b981') +
        pill('🔴 En Panne', k.panne, '#ef4444') +
        pill('🛢️ Vidange', k.vidange, '#f59e0b') +
        pill('🟠 Sans Chauf.', k.sansChauffeur, '#ea580c') +
        pill('🟡 Récup', k.recup, '#eab308') +
        pill('🟣 Congé/Mal.', (k.conge || 0) + (k.maladie || 0), '#7c3aed') +
        pill('🚫 ANA/Repos', (k.ana || 0) + (k.repos || 0), '#64748b') +
        pill('🚛 Rem. Panne', k.panneTrailers, '#dc2626') +
      '</div>' + pList + vList + dList + tList +
      '<div class="fai-prop-btns" style="margin-top:8px">' +
        ((a.panneTrucks && a.panneTrucks.length) ? '<button type="button" class="fai-act-chip" style="border-color:#ef4444;color:#ef4444" onclick="FleetAIChat.isolateExecPanne(' + msgIdx + ',' + actIdx + ')">🗺️ Isoler En Panne (' + a.panneTrucks.length + ')</button>' : '') +
        (((a.panneTrucks && a.panneTrucks.length) || (a.vidangeTrucks && a.vidangeTrucks.length)) ? '<button type="button" class="fai-act-chip" style="border-color:#f59e0b;color:#d97706" onclick="FleetAIChat.openExecMaintFollowup(' + msgIdx + ',' + actIdx + ')">🔧 Suivi Maint. &amp; Vidanges</button>' : '') +
        (a.synthExcelUrl ? '<a class="fai-act-chip ok" style="text-decoration:none" href="' + baseUrl() + esc(a.synthExcelUrl) + '" download="Synthese_Dispo_Direction.xlsx">📥 Excel Direction</a>' : '') +
        '<button type="button" class="fai-act-chip" style="border-color:#2563eb;color:#2563eb" onclick="FleetAIChat.exportMsgPdf(' + msgIdx + ')">📄 Rapport PDF</button>' +
      '</div></div>';
  }

  function renderProposalCard(a, msgIdx, actIdx) {
    var c = a.counts || {};
    var prevRows = Array.isArray(a.previewRows) ? a.previewRows : [];
    var unmRows = Array.isArray(a.unmatchedRows) ? a.unmatchedRows : [];
    var tblHtml = prevRows.length
      ? '<div class="fai-tbl-w" style="max-height:155px;overflow-y:auto"><table class="fai-tbl"><thead><tr><th>Camion</th><th>Champ</th><th>Avant</th><th>Après</th></tr></thead><tbody>' +
        prevRows.slice(0, 15).map(function (r) {
          return '<tr><td><b>' + esc(r.truck) + '</b></td><td>' + esc(r.field) + '</td><td style="color:var(--fai-muted)">' + esc(r.before) + '</td><td style="color:#10b981;font-weight:700">' + esc(r.after) + '</td></tr>';
        }).join('') +
        (a.totalPreviewCount > 15 ? '<tr><td colspan="4" style="text-align:center;color:var(--fai-muted)">… +' + (a.totalPreviewCount - 15) + ' autre(s) ligne(s)</td></tr>' : '') +
        '</tbody></table></div>'
      : '';
    var unmHtml = unmRows.length
      ? '<div class="fai-prop-unmatched"><b>🔴 ' + (a.totalUnmatchedCount || unmRows.length) + ' ligne(s) non trouvée(s) (ignorées, aucun faux camion créé) :</b>' +
        unmRows.slice(0, 8).map(function (u) { return '<div>• Ligne ' + (u.rowNum || '?') + ' : <b>' + esc(u.ref) + '</b></div>'; }).join('') +
        (a.totalUnmatchedCount > 8 ? '<div>… +' + (a.totalUnmatchedCount - 8) + ' autre(s)</div>' : '') + '</div>'
      : '';

    var footHtml = '';
    if (a.undone) {
      footHtml = '<div style="color:#f59e0b;font-weight:800">↩️ Annulé — état précédent restauré avec succès.</div>';
    } else if (a.applied) {
      footHtml = '<div class="fai-prop-btns">' +
        '<span style="color:#10b981;font-weight:800">✅ Appliqué (' + (a.appliedCount || 1) + ') · 💾 Safety backup (30j)</span>' +
        (a.backupId ? '<button type="button" class="fai-act-chip" style="border-color:#f59e0b;color:#f59e0b" onclick="FleetAIChat.undoProposal(' + msgIdx + ',' + actIdx + ')">↩️ Annuler (1-Clic Undo)</button>' : '') +
      '</div>';
    } else {
      footHtml = '<div class="fai-prop-btns">' +
        '<button type="button" class="fai-act-chip ok" style="background:linear-gradient(135deg,#0f172a,#1d4ed8);color:#fff;border:none;padding:6px 12px" onclick="FleetAIChat.openDbGuardModal(\'' + esc(a.proposalId) + '\')"' + (a.busy ? ' disabled' : '') + '>' +
          (a.busy ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Injection…' : '🛡️ Vérifier tout &amp; Valider (Double Confirmation)') +
        '</button>' +
        '<span style="font-size:9.5px;color:#ef4444;font-weight:700">🔒 0 écriture MongoDB sans double validation</span>' +
      '</div>';
    }

    return '<div class="fai-prop-card">' +
      '<div style="font-weight:900;font-size:12px;color:var(--fai-h)">⚡ ' + esc(a.title || 'Prévisualisation Modification') + '</div>' +
      '<div class="fai-prop-stats">' +
        '<span class="fai-prop-stat" style="color:#10b981">✅ ' + (c.matched || 0) + ' camion(s)</span>' +
        (c.updates ? '<span class="fai-prop-stat" style="color:#38bdf8">✏️ ' + c.updates + ' MAJ</span>' : '') +
        (c.creates ? '<span class="fai-prop-stat" style="color:#a855f7">➕ ' + c.creates + ' créat.</span>' : '') +
        (c.unmatched ? '<span class="fai-prop-stat" style="color:#ef4444">🔴 ' + c.unmatched + ' non trouvé(s)</span>' : '') +
      '</div>' +
      tblHtml + unmHtml + footHtml +
    '</div>';
  }

  function renderAll() {
    ensureDom();
    applyThemeAttrs();
    var prevInp = $('faiInput');
    var savedDraft = (!S._skipDraftRestore && prevInp) ? prevInp.value : '';
    var savedFocus = (!S._skipDraftRestore && prevInp && document.activeElement === prevInp);
    S._skipDraftRestore = false;
    var pill = $('faiDockPill');
    if (pill) pill.style.display = S.fabHidden ? 'none' : 'flex';
    var d = $('faiDrawer');
    d.style.display = S.open ? 'flex' : 'none';
    d.className = S.wide ? 'wide' : '';
    d.style.bottom = S.fabHidden ? '16px' : '62px';
    if (!S.open) return;

    var sess = currentSession();
    var pool = (S.status && S.status.pool) || {};
    var degraded = isQuotaDegraded();
    var statusTxt = buildStatusText();

    var degradedBanner = degraded
      ? '<div class="fai-deg-banner">' +
          '<div><b>⚠️ Quota limité — Modèle Basique actif</b><div style="font-size:10px;opacity:.9">' + esc(S.status.tierReason || pool.tierReason || 'Le quota du modèle intelligent est à 0 sur tous vos comptes. Ajoutez un compte API ou patientez.') + '</div></div>' +
          '<button type="button" class="fai-mtbtn" style="background:#d97706;color:#fff;border-color:#f59e0b;white-space:nowrap" onclick="FleetAIChat.openSettings()"><i class="fa-solid fa-plus"></i> Compte</button>' +
        '</div>'
      : '';

    d.innerHTML =
      '<div class="fai-head">' +
        '<div style="display:flex;align-items:center;gap:8px;min-width:0;cursor:pointer" title="Voir quotas &amp; limites API" onclick="FleetAIChat.toggleQuota()">' +
          '<span style="width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,.16);display:inline-flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0"><i class="fa-solid fa-robot"></i></span>' +
          '<div style="min-width:0"><div style="font-size:13px;font-weight:900;white-space:nowrap">Douroub AI</div>' +
          '<div id="faiStatusTxt" style="font-size:10px;color:var(--fai-head-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + statusTxt + '</div></div>' +
        '</div>' +
        '<div style="display:flex;gap:4px">' +
          '<button class="fai-hbtn' + (S.chatSearchOpen ? ' on' : '') + '" title="Rechercher dans ce chat" onclick="FleetAIChat.toggleChatSearch()"><i class="fa-solid fa-magnifying-glass"></i></button>' +
          '<button class="fai-hbtn' + (S.memoryOpen ? ' on' : '') + '" title="Mémoire &amp; Intérêts appris par l\'IA" onclick="FleetAIChat.toggleMemory()"><i class="fa-solid fa-brain"></i></button>' +
          '<button class="fai-hbtn' + (S.quotaOpen ? ' on' : '') + '" title="Quotas &amp; Limites API" onclick="FleetAIChat.toggleQuota()"><i class="fa-solid fa-gauge-high"></i></button>' +
          '<button class="fai-hbtn' + (S.themeMenuOpen ? ' on' : '') + '" title="Changer le thème du chat" onclick="FleetAIChat.toggleThemeMenu()"><i class="fa-solid fa-palette"></i></button>' +
          '<button class="fai-hbtn" title="Clés API (Paramètres)" onclick="FleetAIChat.openSettings()"><i class="fa-solid fa-key"></i></button>' +
          '<button class="fai-hbtn" title="' + (S.fabHidden ? 'Réafficher bouton en bas' : 'Masquer bouton en bas') + '" onclick="FleetAIChat.toggleFabHidden()"><i class="fa-solid ' + (S.fabHidden ? 'fa-eye' : 'fa-eye-slash') + '"></i></button>' +
          '<button class="fai-hbtn" title="Agrandir / Réduire" onclick="FleetAIChat.toggleWide()"><i class="fa-solid ' + (S.wide ? 'fa-compress' : 'fa-expand') + '"></i></button>' +
          '<button class="fai-hbtn" title="Fermer" onclick="FleetAIChat.close()"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
      '</div>' +
      degradedBanner +
      '<div id="faiQuotaMount">' + (S.quotaOpen ? renderQuotaPopover(pool) : '') + '</div>' +
      (S.themeMenuOpen ? renderThemePopover() : '') +
      (S.historyOpen ? renderHistoryPopover() : '') +
      (S.memoryOpen ? renderMemoryPopover() : '') +
      (S.chatSearchOpen ? '<div class="fai-popover" style="padding:7px 10px"><input id="faiChatSearchInp" class="fai-hist-search" style="margin-top:0" type="text" value="' + esc(S.chatSearchQuery) + '" placeholder="🔍 Filtrer les messages de cette discussion…" oninput="FleetAIChat.setChatSearch(this.value)"></div>' : '') +
      '<div class="fai-subbar">' +
        '<button type="button" class="fai-pbtn' + (S.historyOpen ? ' on' : '') + '" onclick="FleetAIChat.toggleHistory()" title="Historique complet &amp; gestion des discussions">🕘</button>' +
        '<select class="fai-sub-sel" onchange="FleetAIChat.switchSession(this.value)">' +
          S.sessions.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === sess.id ? ' selected' : '') + '>💬 ' + esc(s.title) + '</option>'; }).join('') +
        '</select>' +
        '<button type="button" class="fai-pbtn" onclick="FleetAIChat.newSession()" title="Nouveau chat">+</button>' +
        '<button type="button" class="fai-pbtn" onclick="FleetAIChat.renameSession(\'' + esc(sess.id) + '\')" title="Renommer cette discussion">✏️</button>' +
        '<button type="button" class="fai-pbtn" style="color:#ef4444" onclick="FleetAIChat.deleteSession(\'' + esc(sess.id) + '\')" title="Supprimer cette discussion">🗑️</button>' +
        '<button type="button" class="fai-pbtn" onclick="FleetAIChat.exportChat()" title="Exporter toute la discussion (.md)">💾</button>' +
        '<button type="button" class="fai-pbtn' + (S.replySound ? ' on' : '') + '" onclick="FleetAIChat.toggleReplySound()" title="Bip sonore quand l\'IA répond">' + (S.replySound ? '🔔' : '🔕') + '</button>' +
        '<button type="button" class="fai-pbtn' + (S.favsOpen ? ' on' : '') + '" onclick="FleetAIChat.toggleFavs()" title="Prompts favoris épinglés">⭐' + S.favs.length + '</button>' +
        '<select class="fai-sub-lang" onchange="FleetAIChat.setLanguage(this.value)" title="Langue des réponses">' +
          LANGS.map(function (l) { return '<option value="' + l.id + '"' + (S.language === l.id ? ' selected' : '') + '>' + l.label + '</option>'; }).join('') +
        '</select>' +
      '</div>' +
      '<div class="fai-ctrlbar">' +
        PERSONAS.map(function (p) { return '<button type="button" class="fai-pbtn' + (S.persona === p.id ? ' on' : '') + '" onclick="FleetAIChat.setPersona(\'' + p.id + '\')">' + p.label + '</button>'; }).join('') +
        '<span style="flex:1"></span>' +
        '<button type="button" class="fai-pbtn' + (S.forcePro ? ' on' : '') + '" title="Forcer Gemini 2.5 Pro sur le prochain message (Auto par défaut sur fichiers & tâches complexes)" onclick="FleetAIChat.toggleForcePro()" style="' + (S.forcePro ? 'background:linear-gradient(135deg,#7c3aed,#4f46e5);color:#fff;border-color:#7c3aed' : '') + '">🧠 ' + (S.forcePro ? 'Pro ON' : 'Auto Pro') + '</button>' +
        '<label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;font-weight:700;color:' + (S.autoExec ? '#10b981' : 'var(--fai-muted)') + ';cursor:pointer;white-space:nowrap" title="Tracer automatiquement sur carte"><input type="checkbox" ' + (S.autoExec ? 'checked' : '') + ' onchange="FleetAIChat.toggleAutoExec(this.checked)" style="accent-color:#10b981">🗺️</label>' +
        '<button type="button" class="fai-pbtn" title="Signaler une route coupée / danger" onclick="if(window.FleetCompanion)FleetCompanion.openHazardModal()">🚧</button>' +
      '</div>' +
      (S.favsOpen ? (
        '<div class="fai-favbar">' +
          (S.favs.length
            ? S.favs.map(function (f, fi) {
                return '<span class="fai-favchip"><button type="button" style="background:none;border:none;color:inherit;cursor:pointer;font-weight:700;font-size:10px;padding:0" onclick="FleetAIChat.runFav(' + fi + ')">' + esc(f.lbl) + '</button>' +
                  '<button type="button" style="background:none;border:none;color:#ef4444;cursor:pointer;font-size:10px;padding:0 0 0 3px" title="Retirer" onclick="FleetAIChat.delFav(' + fi + ')">×</button></span>';
              }).join('')
            : '<span style="font-size:10.5px;color:var(--fai-muted)">Cliquez ☆ sur un de vos messages pour l\'épingler ici.</span>') +
          '<button type="button" class="fai-pbtn" onclick="FleetAIChat.addCustomFav()">+ Épingler</button>' +
        '</div>'
      ) : '') +
      '<div id="faiMsgs">' +
        sess.messages.map(function (m, idx) {
          if (S.chatSearchOpen && S.chatSearchQuery) {
            var qLow = String(S.chatSearchQuery).toLowerCase();
            if (String(m.text || '').toLowerCase().indexOf(qLow) < 0) return '';
          }
          var stepsHtml = (m.steps && m.steps.length) ? '<div class="fai-steps">' + m.steps.map(function (st) { return '<span class="fai-step">✓ ' + esc(st) + '</span>'; }).join('') + '</div>' : '';
          var imgHtml = m.imgPreview ? '<img src="' + m.imgPreview + '" style="max-width:160px;max-height:110px;border-radius:8px;margin-bottom:6px;display:block;border:1px solid rgba(255,255,255,.2)">' : '';
          var dlHtml = (m.downloads || []).map(function (dl) {
            return '<a class="fai-dl" href="' + baseUrl() + esc(dl.downloadUrl) + '" download="' + esc(dl.filename) + '">' +
              '<div style="display:flex;align-items:center;gap:8px"><i class="fa-solid fa-file-excel" style="font-size:18px;color:#10b981"></i>' +
              '<div><div style="font-weight:800;font-size:11.5px">' + esc(dl.filename) + '</div><div style="font-size:9.5px;color:#10b981">' + (dl.rowCount || 0) + ' ligne(s) · Télécharger</div></div></div>' +
              '<i class="fa-solid fa-download" style="color:#10b981"></i></a>';
          }).join('');
          var cmdBtns = (m.uiCommands || []).filter(function (c) { return !c.expired; }).map(function (c, ci) {
            return '<button type="button" class="fai-act-chip ok" onclick="FleetAIChat.replayCmd(' + idx + ',' + ci + ')">' + esc(c.label || 'Carte') + '</button>';
          }).join('');
          var propCardsHtml = (m.actions || []).map(function (a, ai) {
            if (!a) return '';
            if (a.type === 'executive_dispo_card') return renderExecutiveDispoCard(a, idx, ai);
            if (a.type === 'ai_proposal') return renderProposalCard(a, idx, ai);
            return '';
          }).join('');
          var actBtns = (m.actions || []).map(function (a, ai) {
            if (!a || a.type === 'ai_proposal' || a.type === 'executive_dispo_card') return '';
            var cls = (a.type === 'declare_vidange' || a.type === 'log_refuel' || a.type === 'download_pdf') ? 'fai-act-chip ok' : 'fai-act-chip';
            return '<button type="button" class="' + cls + '" onclick="FleetAIChat.runAction(' + idx + ',' + ai + ')">' + esc(a.label) + '</button>';
          }).join('');
          var rowHtml = propCardsHtml + ((cmdBtns || actBtns) ? '<div class="fai-act-row">' + cmdBtns + actBtns + '</div>' : '');
          var isLast = idx === sess.messages.length - 1;
          var followHtml = (isLast && m.role === 'model' && m.followUps && m.followUps.length)
            ? '<div class="fai-follow-row">' + m.followUps.map(function (f, fi) { return '<button type="button" class="fai-fchip" dir="auto" onclick="FleetAIChat.runFollowUp(' + idx + ',' + fi + ')">' + esc(f.lbl) + '</button>'; }).join('') + '</div>' : '';

          var genImgsHtml = (m.images || []).map(function (im) {
            var fullSrc = baseUrl() + esc(im.imageUrl || im.downloadUrl);
            var dlSrc = baseUrl() + esc(im.downloadUrl || im.imageUrl);
            return '<div class="fai-gen-img-w">' +
              '<img src="' + fullSrc + '" alt="' + esc(im.prompt || 'Image IA') + '" onclick="window.open(\'' + fullSrc + '\',\'_blank\')">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 9px;background:rgba(15,23,42,.92);color:#e2e8f0;font-size:10.5px">' +
                '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">🎨 ' + esc(im.filename || 'Image_AI.jpg') + '</span>' +
                '<a href="' + dlSrc + '" download="' + esc(im.filename || 'Image_AI.jpg') + '" style="color:#38bdf8;font-weight:800;text-decoration:none;white-space:nowrap;margin-left:8px"><i class="fa-solid fa-download"></i> Télécharger</a>' +
              '</div></div>';
          }).join('');
          var attChipsHtml = (m.attLabels && m.attLabels.length)
            ? '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:5px">' + m.attLabels.map(function (l) { return '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.16)">📎 ' + esc(l) + '</span>'; }).join('') + '</div>' : '';
          var quoteHtml = (m.replyQuote && m.replyQuote.text)
            ? '<div class="fai-reply-quote">↩️ ' + esc(m.replyQuote.text.slice(0, 95)) + '</div>' : '';

          var rtl = isRtlText(m.text);
          var dirAttr = rtl ? ' dir="rtl"' : ' dir="auto"';
          var rtlCls = rtl ? ' rtl' : '';

          if (m.role === 'user') {
            var isFav = S.favs.some(function (f) { return f.q === m.text; });
            return '<div class="fai-msg user' + rtlCls + '"' + dirAttr + '>' + quoteHtml + imgHtml + attChipsHtml + '<div dir="auto">' + esc(m.text) + '</div>' +
              '<div class="fai-u-bar">' +
                '<button type="button" class="fai-u-star" title="Modifier et relancer" onclick="FleetAIChat.editMsg(' + idx + ')">✏️</button>' +
                '<button type="button" class="fai-u-star" title="Répondre à ce message" onclick="FleetAIChat.setReplyTo(' + idx + ')">↩</button>' +
                '<button type="button" class="fai-u-star" title="' + (isFav ? 'Déjà dans vos favoris' : 'Épingler dans les favoris') + '" onclick="FleetAIChat.pinMsg(' + idx + ')">' + (isFav ? '★' : '☆') + '</button>' +
                '<button type="button" class="fai-u-star" title="Supprimer ce message" onclick="FleetAIChat.deleteMsg(' + idx + ')">×</button>' +
              '</div></div>';
          }

          var hasTable = !!extractMarkdownTable(m.text);
          var aiTagHtml = '<div class="fai-ai-tag"><span>🤖 Douroub AI' + (m.isWelcome ? ' · Beta' : '') + '</span>' +
            (m.ts ? '<span style="font-weight:600;opacity:.75;white-space:nowrap">' + esc(formatRelTime(m.ts)) + '</span>' : '') + '</div>';
          var mdlName = String(m.modelUsed || '');
          var gmShort = /gemini-4-helium/i.test(mdlName) ? '🧠 Gemini 4 Helium'
            : (/gemini-4-hydrogen/i.test(mdlName) ? '🧠 Gemini 4 Hydrogen'
            : (/gemini-3\.8/i.test(mdlName) ? '🧠 Gemini 3.8 Flash'
            : (/gemini-3\.5-flash-lite/i.test(mdlName) ? '⚡ Gemini 3.5 Lite'
            : (/gemini-3\.5-flash/i.test(mdlName) ? '🧠 Gemini 3.5 Flash'
            : (/gemini-3\.1-flash-lite/i.test(mdlName) ? '⚡ Gemini 3.1 Lite'
            : (/gemini-3-flash/i.test(mdlName) ? '⚡ Gemini 3 Flash'
            : (/gemma-4/i.test(mdlName) ? '⚠️ Gemma 4' : '')))))));
          var tierBadge = gmShort ? '<span class="fai-meta-pill" style="color:' + (/gemma/i.test(mdlName) ? '#f59e0b' : (/4-|3\.8|3\.5-flash$/i.test(mdlName) ? '#7c3aed' : '#10b981')) + ';font-weight:800">' + gmShort + '</span>'
            : (m.tier === 'openrouter' ? '<span class="fai-meta-pill" style="color:#0284c7">🌐 OpenRouter</span>'
            : (m.orchestratorMode === 'local_deterministic' ? '<span class="fai-meta-pill" style="color:#059669">⚡ 0-Quota</span>'
            : (m.tier === 'basic' ? '<span class="fai-meta-pill" style="color:#f59e0b">⚠️ Basique</span>'
            : (m.modelUsed ? '<span class="fai-meta-pill" style="color:#10b981">⚡ Gemini</span>' : ''))));
          var toolsBar = '<div class="fai-mtools">' + tierBadge +
            (m.latencyMs ? '<span class="fai-meta-pill">⚡ ' + (m.latencyMs / 1000).toFixed(1) + 's</span>' : '') +
            (m.keyLabel ? '<span class="fai-meta-pill">🔑 ' + esc(m.keyLabel) + '</span>' : '') +
            '<button type="button" class="fai-mtbtn" title="Répondre / Suivi ciblé sur ce message" onclick="FleetAIChat.setReplyTo(' + idx + ')"><i class="fa-solid fa-reply"></i> Répondre</button>' +
            (isLast && idx > 0 && !m.isWelcome ? '<button type="button" class="fai-mtbtn" title="Régénérer la réponse" onclick="FleetAIChat.regenerateLast()"><i class="fa-solid fa-arrows-rotate"></i></button>' : '') +
            (hasTable ? '<button type="button" class="fai-mtbtn" title="Exporter le tableau en Excel (.xlsx)" onclick="FleetAIChat.exportTableExcel(' + idx + ')"><i class="fa-solid fa-file-excel" style="color:#10b981"></i> Excel</button>' : '') +
            (!m.isWelcome ? '<button type="button" class="fai-mtbtn" title="Exporter en Rapport Direction PDF" onclick="FleetAIChat.exportMsgPdf(' + idx + ')"><i class="fa-solid fa-file-pdf" style="color:#ef4444"></i> PDF</button>' : '') +
            '<button type="button" class="fai-mtbtn" title="Partager sur WhatsApp" onclick="FleetAIChat.shareWhatsApp(' + idx + ')"><i class="fa-brands fa-whatsapp" style="color:#22c55e"></i></button>' +
            '<button type="button" class="fai-mtbtn" title="Copier" onclick="FleetAIChat.copyMsg(' + idx + ')"><i class="fa-regular fa-copy"></i></button>' +
            (!m.isWelcome ? '<button type="button" class="fai-mtbtn" style="color:#ef4444" title="Supprimer cette réponse" onclick="FleetAIChat.deleteMsg(' + idx + ')"><i class="fa-regular fa-trash-can"></i></button>' : '') +
          '</div>';
          return '<div class="fai-msg model' + rtlCls + '"' + dirAttr + '>' + aiTagHtml + stepsHtml + imgHtml + renderMarkdown(m.text) + genImgsHtml + dlHtml + rowHtml + followHtml + toolsBar + '</div>';
        }).join('') +
        (S.loading ? '<div class="fai-msg model" style="display:flex;flex-direction:column;gap:5px;color:var(--fai-ai-tag)"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span><i class="fa-solid fa-sparkles fa-spin"></i> <b>Pipeline Gemini 3/4</b> · <b id="faiElapsed">' + (S._elapsedSec || 0) + 's</b></span><button type="button" class="fai-mtbtn" style="color:#ef4444" onclick="FleetAIChat.cancelSend()">✕ Stop</button></div><div class="fai-steps"><span class="fai-step">📊 Contexte Flotte</span><span class="fai-step">🧠 Gemini 3/4 Multi-Comptes</span><span class="fai-step">🔧 Outils &amp; Audit…</span></div></div>' : '') +
      '</div>' +
      '<div id="faiDropOv" class="fai-drop-ov" style="display:none"><i class="fa-solid fa-cloud-arrow-up" style="font-size:34px"></i><span>Déposez vos fichiers ici (Image, PDF, Excel, Word, CSV…)</span></div>' +
      '<div id="faiSlashMenu"></div>' +
      (S.editingMsgIdx !== null ? '<div class="fai-edit-bar"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>✏️ Modification du message</b> — modifiez puis envoyez pour relancer</span><button type="button" onclick="FleetAIChat.cancelEdit()" style="background:none;border:none;color:#ef4444;cursor:pointer;font-weight:900">✕</button></div>' : '') +
      (S.replyTo ? '<div class="fai-reply-bar"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>↩️ En réponse à ' + (S.replyTo.role === 'model' ? 'Douroub AI' : 'vous') + ' :</b> ' + esc(S.replyTo.text.slice(0, 80)) + '</span><button type="button" onclick="FleetAIChat.clearReplyTo()" style="background:none;border:none;color:#ef4444;cursor:pointer;font-weight:900">✕</button></div>' : '') +
      (S.pendingFiles.length ? '<div class="fai-files-bar">' + S.pendingFiles.map(function (pf, fi) {
        return '<span class="fai-fchip-att">' + (pf.isImage ? '<img src="' + pf.previewUrl + '" style="width:20px;height:20px;object-fit:cover;border-radius:4px">' : '<span>📎</span>') +
          '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(pf.name) + '</span>' +
          '<button type="button" onclick="FleetAIChat.removeFile(' + fi + ')" style="background:none;border:none;color:#ef4444;cursor:pointer;padding:0">✕</button></span>';
      }).join('') + '</div>' : '') +
      '<div class="fai-prompts">' +
        getAdaptiveQuickPrompts().map(function (qp, i) { return '<button type="button" class="fai-qchip" dir="auto" onclick="FleetAIChat.sendQuick(' + i + ')">' + qp.ic + ' ' + esc(qp.lbl) + '</button>'; }).join('') +
      '</div>' +
      '<div class="fai-foot">' +
        '<button type="button" class="fai-icon-btn" title="Joindre fichiers (Excel, ZIP, CSV, PDF, Image, Word… max 15)" onclick="document.getElementById(\'faiImgInput\').click()"><i class="fa-solid fa-paperclip"></i></button>' +
        '<button type="button" class="fai-icon-btn" title="Importer un dossier entier de fichiers Excel/CSV" onclick="document.getElementById(\'faiFolderInput\').click()"><i class="fa-solid fa-folder-open"></i></button>' +
        '<input id="faiInput" type="text" dir="' + (S.language === 'ar' ? 'rtl' : 'auto') + '" class="' + (S.language === 'ar' ? 'rtl' : '') + '" placeholder="' + (S.language === 'ar' ? 'اسأل أي شيء، أرفق ملف أو صورة، @شاحنة أو /image…' : 'Demandez tout, déposez fichier/image, @camion ou /image…') + '" oninput="FleetAIChat.onInput(this.value)" onkeydown="if(event.key===\'Enter\')FleetAIChat.send()">' +
        '<button type="button" class="fai-icon-btn fai-send" onclick="FleetAIChat.send()"' + (S.loading ? ' disabled' : '') + '><i class="fa-solid fa-paper-plane"></i></button>' +
      '</div>' +
      '<div style="padding:3px 10px 6px;font-size:9.5px;text-align:center;color:var(--fai-muted);background:var(--fai-foot);border-top:1px dashed var(--fai-brd2)">🚧 <b>En cours de développement</b> · <span dir="rtl">قيد التطوير حالياً</span> — 🛡️ Loi 18-07 / 25-11 : identités anonymisées avant IA</div>';

    var box = $('faiMsgs');
    if (box) box.scrollTop = box.scrollHeight;
    var nextInp = $('faiInput');
    if (nextInp && savedDraft) { nextInp.value = savedDraft; if (savedFocus) nextInp.focus(); }
    else if (nextInp && savedFocus) nextInp.focus();
  }

  function addFiles(fileList, isFolder) {
    var allArr = Array.prototype.slice.call(fileList || []);
    if (isFolder) {
      allArr = allArr.filter(function (f) { return /\.(xlsx|xls|csv|tsv|zip|pdf|docx|txt|json|png|jpe?g|webp)$/i.test(f.name || ''); });
      if (!allArr.length) { toast('Aucun fichier Excel/CSV/PDF/Image trouvé dans ce dossier.', 'warning'); return; }
    }
    var arr = allArr.slice(0, 15 - S.pendingFiles.length);
    if (!arr.length) { toast('Maximum 15 fichiers par envoi (ou compressez en .zip).', 'warning'); return; }
    var curBytes = S.pendingFiles.reduce(function (s, p) { return s + (p.sizeBytes || 0); }, 0);
    arr.forEach(function (f) {
      if (f.size > 10 * 1024 * 1024 || curBytes + f.size > 10 * 1024 * 1024) {
        toast('Limite totale 10 Mo dépassée pour : ' + f.name, 'warning');
        return;
      }
      curBytes += f.size;
      var rd = new FileReader();
      rd.onload = function () {
        var isImg = (f.type || '').indexOf('image/') === 0 || /\.(png|jpe?g|webp|gif)$/i.test(f.name);
        S.pendingFiles.push({
          name: (isFolder && f.webkitRelativePath) ? f.webkitRelativePath : f.name,
          mimeType: f.type || 'application/octet-stream',
          dataBase64: rd.result,
          isImage: isImg,
          previewUrl: isImg ? rd.result : '',
          sizeBytes: f.size || 0
        });
        renderAll();
      };
      rd.readAsDataURL(f);
    });
  }

  function refreshAllAppViews() {
    try { if (typeof window.loadDriverDb === 'function') window.loadDriverDb(); } catch (_) {}
    try { if (typeof window.loadTrailerDb === 'function') window.loadTrailerDb(); } catch (_) {}
    try { if (typeof window.loadHistoryDb === 'function') window.loadHistoryDb(); } catch (_) {}
    try { if (window.ui && typeof window.ui.loadTruckDbCache === 'function') window.ui.loadTruckDbCache(); } catch (_) {}
    try { if (window.ui && typeof window.ui.fetchAndUpdateTrucks === 'function') window.ui.fetchAndUpdateTrucks(); } catch (_) {}
    try { if (window.ui && typeof window.ui.loadLiveMissionsBoard === 'function') window.ui.loadLiveMissionsBoard(); } catch (_) {}
    try { if (window.ui && typeof window.ui.fetchDisponibiliteData === 'function') window.ui.fetchDisponibiliteData(false); } catch (_) {}
    try {
      if (window.ui && typeof window.ui.loadSettingsFromCloud === 'function') {
        Promise.resolve(window.ui.loadSettingsFromCloud()).then(function () {
          try { if (window.ui.renderSettingsSC) window.ui.renderSettingsSC(); } catch (_) {}
          try { if (window.AlgeriaMap && window.AlgeriaMap.renderCustomLocations) window.AlgeriaMap.renderCustomLocations(); } catch (_) {}
        }).catch(function () {});
      }
    } catch (_) {}
    try { if (window.VidangeCenter && typeof window.VidangeCenter.syncAll === 'function') window.VidangeCenter.syncAll(); } catch (_) {}
    try { if (window.MaintenanceHub && typeof window.MaintenanceHub.refresh === 'function') window.MaintenanceHub.refresh(); } catch (_) {}
    try { if (typeof window.loadDriverScoring === 'function') window.loadDriverScoring(); } catch (_) {}
    try { if (window.ZMC && typeof window.ZMC.refreshAll === 'function') window.ZMC.refreshAll(); } catch (_) {}
    try { if (window.ZMC && typeof window.ZMC.loadMissionsLive === 'function') window.ZMC.loadMissionsLive(); } catch (_) {}
    try { if (window.ZMC && typeof window.ZMC.loadClientsHub === 'function') window.ZMC.loadClientsHub(); } catch (_) {}
    try { if (window.RecurringRulesUI && typeof window.RecurringRulesUI.refresh === 'function') window.RecurringRulesUI.refresh(); } catch (_) {}
    try { if (window.FleetLifecycleUI && typeof window.FleetLifecycleUI.mountKpi === 'function' && document.getElementById('dispoKpiLifecyclePanel')) window.FleetLifecycleUI.mountKpi('dispoKpiLifecyclePanel'); } catch (_) {}
  }

  function findProposalRef(proposalId) {
    var sess = currentSession();
    for (var mi = sess.messages.length - 1; mi >= 0; mi--) {
      var acts = (sess.messages[mi] && sess.messages[mi].actions) || [];
      for (var ai = 0; ai < acts.length; ai++) {
        if (acts[ai] && acts[ai].type === 'ai_proposal' && acts[ai].proposalId === proposalId) {
          return { msgIdx: mi, actIdx: ai, act: acts[ai] };
        }
      }
    }
    return null;
  }

  function closeDbGuardModal() {
    var old = document.getElementById('faiDbGuardModal');
    if (old) old.remove();
  }

  function openDbGuardModal(proposalId) {
    var ref = findProposalRef(proposalId);
    if (!ref || !ref.act) return toast('Proposition expirée ou introuvable.', 'warning');
    var a = ref.act;
    if (a.applied) return toast('Cette proposition a déjà été appliquée.', 'info');
    closeDbGuardModal();
    var allRows = Array.isArray(a.allPreviewRows) && a.allPreviewRows.length ? a.allPreviewRows : (a.previewRows || []);
    var cols = Array.isArray(a.collections) && a.collections.length ? a.collections.join(', ') : 'MongoDB';
    var c = a.counts || {};
    var ov = document.createElement('div');
    ov.id = 'faiDbGuardModal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(2,6,23,.78);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px';
    ov.onclick = function (e) { if (e.target === ov) closeDbGuardModal(); };
    var renderRowsHtml = function (q) {
      var low = String(q || '').trim().toLowerCase();
      var list = !low ? allRows : allRows.filter(function (r) { return (String(r.truck || '') + ' ' + String(r.field || '') + ' ' + String(r.before || '') + ' ' + String(r.after || '')).toLowerCase().indexOf(low) >= 0; });
      if (!list.length) return '<tr><td colspan="4" style="padding:18px;text-align:center;color:#94a3b8">Aucune ligne correspondante.</td></tr>';
      return list.map(function (r) {
        return '<tr style="border-top:1px solid rgba(148,163,184,.18)">' +
          '<td style="padding:8px 10px;font-weight:800;white-space:nowrap">' + esc(r.truck) + '</td>' +
          '<td style="padding:8px 10px;color:#38bdf8;font-weight:700">' + esc(r.field) + '</td>' +
          '<td style="padding:8px 10px"><span style="display:inline-block;padding:2px 8px;border-radius:6px;background:rgba(239,68,68,.12);color:#f87171;font-weight:700;text-decoration:line-through;text-decoration-color:rgba(248,113,113,.45)">' + esc(r.before || '—') + '</span></td>' +
          '<td style="padding:8px 10px"><span style="display:inline-block;padding:2px 8px;border-radius:6px;background:rgba(16,185,129,.15);color:#10b981;font-weight:800">' + esc(r.after || '—') + '</span></td>' +
        '</tr>';
      }).join('');
    };
    ov.innerHTML = '<div style="background:var(--bg-surface,#0f172a);color:var(--text-primary,#f8fafc);width:96vw;max-width:1180px;max-height:92vh;border-radius:18px;display:flex;flex-direction:column;overflow:hidden;border:2px solid #dc2626;box-shadow:0 28px 80px rgba(0,0,0,.55)">' +
      '<div style="padding:15px 20px;background:linear-gradient(135deg,#7f1d1d,#1e3a8a);color:#fff;display:flex;justify-content:space-between;align-items:center;gap:12px">' +
        '<div><div style="font-size:16px;font-weight:900">🛡️ Contrôle d\'Injection MongoDB — Ancien (Avant) → Nouveau (Après)</div>' +
        '<div style="font-size:12px;opacity:.92;margin-top:2px">' + esc(a.title || 'Modification Base de Données') + ' · Collections : <b>' + esc(cols) + '</b> · <b>' + (a.operationsCount || allRows.length) + ' opération(s)</b> · <span>راجع القديم مقابل الجديد قبل التأكيد</span></div></div>' +
        '<button type="button" id="faiDbGuardCloseX" style="border:none;background:rgba(255,255,255,.18);color:#fff;padding:7px 12px;border-radius:9px;cursor:pointer;font-weight:800">✕ Fermer</button>' +
      '</div>' +
      '<div style="padding:11px 20px;background:var(--bg-elevated);border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;font-weight:800">' +
          '<span style="padding:4px 10px;border-radius:999px;background:rgba(16,185,129,.15);color:#059669">✅ ' + (c.matched || 0) + ' reconnu(s)</span>' +
          '<span style="padding:4px 10px;border-radius:999px;background:rgba(37,99,235,.15);color:#2563eb">✏️ ' + (c.updates || 0) + ' MAJ</span>' +
          '<span style="padding:4px 10px;border-radius:999px;background:rgba(124,58,237,.15);color:#7c3aed">➕ ' + (c.creates || 0) + ' création(s)</span>' +
          ((c.unmatched || 0) ? '<span style="padding:4px 10px;border-radius:999px;background:rgba(220,38,38,.15);color:#dc2626">🔴 ' + c.unmatched + ' ignoré(s)</span>' : '') +
        '</div>' +
        '<input id="faiDbGuardSearch" type="text" placeholder="🔍 Filtrer camion, chauffeur, champ, valeur…" style="padding:7px 12px;border-radius:9px;border:1px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-size:12.5px;min-width:260px">' +
      '</div>' +
      '<div style="flex:1;overflow:auto;padding:0 20px 14px">' +
        '<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-top:10px"><thead><tr style="background:rgba(30,58,138,.12);text-align:left;position:sticky;top:0"><th style="padding:9px 10px">Cible</th><th style="padding:9px 10px">Champ modifié</th><th style="padding:9px 10px">Avant (Actuel)</th><th style="padding:9px 10px">Après (Nouveau)</th></tr></thead><tbody id="faiDbGuardTbody">' + renderRowsHtml('') + '</tbody></table>' +
      '</div>' +
      '<div id="faiDbGuardFooter" style="padding:14px 20px;border-top:1px solid var(--border);background:var(--bg-elevated);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">' +
        '<div style="font-size:12px;color:var(--text-muted);font-weight:700">🔒 Aucune modification n\'est appliquée tant que vous n\'avez pas validé les 2 étapes.</div>' +
        '<div style="display:flex;gap:9px;flex-wrap:wrap">' +
          '<button type="button" id="faiDbGuardCancel1" style="padding:9px 16px;border-radius:9px;border:1px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-weight:800;font-size:12.5px;cursor:pointer">✕ Annuler (Ne rien modifier)</button>' +
          '<button type="button" id="faiDbGuardStep1" style="padding:9px 18px;border-radius:9px;border:none;background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;font-weight:800;font-size:12.5px;cursor:pointer">🔍 J\'ai vérifié — Continuer →</button>' +
        '</div>' +
      '</div>' +
    '</div>';
    document.body.appendChild(ov);
    document.getElementById('faiDbGuardCloseX').onclick = closeDbGuardModal;
    document.getElementById('faiDbGuardCancel1').onclick = closeDbGuardModal;
    document.getElementById('faiDbGuardSearch').oninput = function () {
      var tb = document.getElementById('faiDbGuardTbody');
      if (tb) tb.innerHTML = renderRowsHtml(this.value);
    };
    document.getElementById('faiDbGuardStep1').onclick = function () {
      var foot = document.getElementById('faiDbGuardFooter');
      if (!foot) return;
      foot.style.background = 'rgba(220,38,38,.12)';
      foot.innerHTML =
        '<div style="font-size:13px;font-weight:900;color:#dc2626">⚠️ ÊTES-VOUS ABSOLUMENT SÛR(E) de vouloir injecter ces ' + (a.operationsCount || allRows.length) + ' modification(s) dans MongoDB ? <span style="font-size:11px;font-weight:600;color:var(--text-muted)">(Safety backup 30j automatique)</span></div>' +
        '<div style="display:flex;gap:9px;flex-wrap:wrap">' +
          '<button type="button" id="faiDbGuardBack" style="padding:9px 16px;border-radius:9px;border:1px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-weight:800;font-size:12.5px;cursor:pointer">← Non, Annuler</button>' +
          '<button type="button" id="faiDbGuardConfirm2" style="padding:9px 20px;border-radius:9px;border:none;background:linear-gradient(135deg,#059669,#10b981);color:#fff;font-weight:900;font-size:13px;cursor:pointer">✅ OUI, JE SUIS SÛR — INJECTER</button>' +
        '</div>';
      document.getElementById('faiDbGuardBack').onclick = closeDbGuardModal;
      document.getElementById('faiDbGuardConfirm2').onclick = function () {
        this.disabled = true;
        this.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Injection en cours…';
        execProposal(ref.msgIdx, ref.actIdx, true).then(function () { closeDbGuardModal(); });
      };
    };
  }

  async function execProposal(msgIdx, actIdx, confirmedDouble) {
    var msg = currentSession().messages[msgIdx];
    var act = msg && msg.actions && msg.actions[actIdx];
    if (!act || !act.proposalId || act.applied || act.busy) return;
    if (confirmedDouble !== true) { openDbGuardModal(act.proposalId); return; }
    if (act.requiresSuperuser && !sessionStorage.getItem('fleetSuperuserToken')) {
      toast('🔐 Validation Superuser requise pour une modification en masse : déverrouillez Paramètres (OTP Email) puis recliquez Confirmer.', 'warning');
      openAppTab('settings');
      return;
    }
    act.busy = true;
    renderAll();
    try {
      var headers = { 'Content-Type': 'application/json', 'x-access-code': accessCode() };
      var su = sessionStorage.getItem('fleetSuperuserToken') || '';
      if (su) headers['x-superuser-token'] = su;
      var r = await fetch(baseUrl() + '/api/ai/actions/execute/' + encodeURIComponent(act.proposalId), {
        method: 'POST', headers: headers, body: JSON.stringify({ confirmedDouble: true })
      });
      var j = await r.json().catch(function () { return {}; });
      if (r.status === 403 && j.code === 'SUPERUSER_REQUIRED') {
        act.busy = false; renderAll();
        toast('🔐 Code Superuser requis dans Paramètres pour valider cette mise à jour en masse.', 'warning');
        openAppTab('settings');
        return;
      }
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      act.busy = false;
      act.applied = true;
      act.appliedCount = j.appliedCount || 1;
      act.backupId = j.backupId || '';
      saveSessions();
      renderAll();
      toast('✅ ' + (j.appliedCount || 1) + ' modification(s) appliquée(s)' + (j.historyRecorded ? ' · ' + j.historyRecorded + ' historique(s) enregistré(s)' : '') + ' · Safety backup 30j !', 'success');
      refreshAllAppViews();
    } catch (e) {
      act.busy = false;
      renderAll();
      toast('❌ ' + e.message, 'error');
    }
  }

  async function undoProposal(msgIdx, actIdx) {
    var msg = currentSession().messages[msgIdx];
    var act = msg && msg.actions && msg.actions[actIdx];
    if (!act || !act.backupId || act.undone) return;
    if (!window.confirm('Annuler cette modification et restaurer le Safety backup before change ?')) return;
    try {
      var headers = { 'Content-Type': 'application/json', 'x-access-code': accessCode() };
      var su = sessionStorage.getItem('fleetSuperuserToken') || '';
      if (su) headers['x-superuser-token'] = su;
      var r = await fetch(baseUrl() + '/api/ai/actions/undo/' + encodeURIComponent(act.backupId), { method: 'POST', headers: headers });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      act.undone = true;
      saveSessions();
      renderAll();
      toast('↩️ Rollback réussi (' + (j.restoredCount || 0) + ' restauré(s), ' + (j.deletedCreatedCount || 0) + ' création(s) annulée(s)) !', 'success');
      refreshAllAppViews();
    } catch (e) {
      toast('❌ ' + e.message, 'error');
    }
  }

  async function refreshStatus() {
    try {
      var r = await fetch(baseUrl() + '/api/ai/status', { headers: { 'x-access-code': accessCode() } });
      if (r.ok) S.status = await r.json();
    } catch (_) {}
    updateStatusUi();
  }

  async function send(customText) {
    if (S.loading) return;
    var inp = $('faiInput');
    var txt = (customText !== undefined ? customText : (inp ? inp.value : '')).trim();
    var files = S.pendingFiles.slice();
    var rep = S.replyTo ? { role: S.replyTo.role, text: S.replyTo.text } : null;
    if (!txt && !files.length) return;
    if (inp) inp.value = '';
    S._skipDraftRestore = true;
    S.pendingFiles = [];
    S.replyTo = null;
    S.themeMenuOpen = false;
    S.quotaOpen = false;
    S.historyOpen = false;
    S.memoryOpen = false;
    if (txt) {
      rememberTopicFromMessage(txt);
      if (window.FleetCompanion && typeof window.FleetCompanion.learnFromChatMessage === 'function') {
        window.FleetCompanion.learnFromChatMessage(txt);
      }
      if (window.FleetNotifications && typeof window.FleetNotifications.analyzeUserChat === 'function') {
        window.FleetNotifications.analyzeUserChat(txt);
      }
    }

    var sess = currentSession();
    if (S.editingMsgIdx !== null && S.editingMsgIdx >= 0 && S.editingMsgIdx < sess.messages.length) {
      sess.messages.splice(S.editingMsgIdx);
    }
    S.editingMsgIdx = null;
    var hasUserBefore = sess.messages.some(function (m) { return m.role === 'user'; });
    if (!hasUserBefore && txt) sess.title = txt.slice(0, 30) + (txt.length > 30 ? '…' : '');
    var hist = sess.messages.filter(function (m, idx) {
      return !isWelcomeLike(m, idx) && !/^❌\s*\*\*Erreur IA/i.test(String(m.text || ''));
    }).slice(-12).map(function (m) { return { role: m.role, text: m.text }; });
    var pendingPropId = '';
    for (var pmi = sess.messages.length - 1; pmi >= 0 && !pendingPropId; pmi--) {
      var pActs = (sess.messages[pmi] && sess.messages[pmi].actions) || [];
      for (var pai = pActs.length - 1; pai >= 0; pai--) {
        var pa = pActs[pai];
        if (pa && pa.type === 'ai_proposal' && pa.proposalId && !pa.applied && !pa.undone) {
          pendingPropId = pa.proposalId;
          break;
        }
      }
    }
    var firstImg = files.find(function (f) { return f.isImage; });
    var attLabels = files.filter(function (f) { return !f.isImage; }).map(function (f) { return f.name; });
    sess.messages.push({
      role: 'user',
      text: txt || ('📎 ' + files.map(function (f) { return f.name; }).join(', ')),
      imgPreview: firstImg ? firstImg.previewUrl : undefined,
      attLabels: attLabels,
      replyQuote: rep,
      ts: Date.now()
    });
    sess.updatedAt = Date.now();
    S.loading = true;
    S._elapsedSec = 0;
    if (S._elapsedTimer) clearInterval(S._elapsedTimer);
    S._elapsedTimer = setInterval(function () {
      S._elapsedSec = (S._elapsedSec || 0) + 1;
      var el = $('faiElapsed'); if (el) el.textContent = S._elapsedSec + 's';
    }, 1000);
    saveSessions();
    renderAll();

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    S._abortCtrl = ctrl;
    var reqTimer = ctrl ? setTimeout(function () { ctrl.abort(); }, 45000) : null;
    var succeeded = false;
    var replyMsg = null;
    var anyApplied = false;
    try {
      if (/هه+|lol|mdr|xd|😂|🤣/i.test(txt) && window.FleetNotifications && FleetNotifications.recordLaugh) {
        FleetNotifications.recordLaugh();
      }
      var activeTabEl = document.querySelector('.tab-content.active');
      var r = await fetch(baseUrl() + '/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        signal: ctrl ? ctrl.signal : undefined,
        body: JSON.stringify({
          message: txt, history: hist, persona: S.persona,
          language: S.language, replyTo: rep, forcePro: !!S.forcePro,
          pendingProposalId: pendingPropId || undefined,
          userMemory: buildUserMemoryPayload(),
          attachments: files.map(function (f) { return { name: f.name, mimeType: f.mimeType, dataBase64: f.dataBase64 }; }),
          context: {
            activeTab: activeTabEl ? activeTabEl.id : 'dashboard',
            selectedMapTrucks: (window.MapPlus && window.MapPlus.getSelectedNames) ? window.MapPlus.getSelectedNames() : []
          }
        })
      });
      if (reqTimer) clearTimeout(reqTimer);
      S._abortCtrl = null;
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      if (j.pool) S.status.pool = j.pool;
      if (j.tier) S.status.activeTier = j.tier;
      S.status.quotaDegraded = !!j.quotaDegraded;
      S.status.tierReason = j.tierReason || '';
      if (j.memoryUpdates && j.memoryUpdates.length) applyMemoryUpdates(j.memoryUpdates);
      if (j.confirmedProposalId) {
        anyApplied = true;
        sess.messages.forEach(function (m) {
          (m.actions || []).forEach(function (a) {
            if (a && a.type === 'ai_proposal' && a.proposalId === j.confirmedProposalId) {
              a.busy = false;
              a.applied = true;
              a.appliedCount = j.appliedCount || 1;
              a.backupId = j.backupId || '';
            }
          });
        });
      }
      if (Array.isArray(j.actions) && j.actions.some(function (a) { return a && a.applied; })) {
        anyApplied = true;
      }
      replyMsg = {
        role: 'model', text: j.reply || 'Tâches exécutées.',
        downloads: j.downloads || [], images: j.images || [], actions: j.actions || [],
        uiCommands: j.uiCommands || [], steps: j.steps || [],
        followUps: j.followUps || [], keyLabel: j.keyLabel || '',
        modelUsed: j.model || '', tier: j.tier || 'smart', orchestratorMode: j.orchestratorMode || '',
        latencyMs: j.latencyMs || 0, ts: Date.now()
      };
      sess.messages.push(replyMsg);
      sess.updatedAt = Date.now();
      succeeded = true;
    } catch (e) {
      var errTxt = (e && e.name === 'AbortError') ? 'Requête annulée ou délai dépassé (45s). Réessayez.' : e.message;
      sess.messages.push({ role: 'model', text: '❌ **Erreur IA :** ' + errTxt, downloads: [], actions: [], uiCommands: [], steps: [], followUps: [], ts: Date.now() });
    } finally {
      if (reqTimer) clearTimeout(reqTimer);
      if (S._elapsedTimer) { clearInterval(S._elapsedTimer); S._elapsedTimer = null; }
      S._abortCtrl = null;
      S.loading = false;
      saveSessions();
      renderAll();
    }
    if (succeeded && replyMsg) {
      if (anyApplied) refreshAllAppViews();
      playReplySound();
      if (!S.open || document.hidden) {
        S.unreadCount = (S.unreadCount || 0) + 1;
        updateUnreadIndicators();
        showReplyToast(replyMsg.text);
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          try {
            var n = new Notification('🤖 Douroub AI a répondu', {
              body: String(replyMsg.text || '').replace(/[#*`|>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
            });
            n.onclick = function () { window.focus(); if (window.FleetAIChat) FleetAIChat.openFromToast(); n.close(); };
          } catch (_) {}
        }
      }
      // ALWAYS auto-popup MongoDB Avant→Après Security Guard Modal & Notification/Language prefs (regardless of S.autoExec!)
      var guardOpenedPid = '';
      if (Array.isArray(replyMsg.uiCommands) && replyMsg.uiCommands.length) {
        replyMsg.uiCommands.forEach(function (cmd) {
          if (!cmd || !cmd.autoRun) return;
          if (cmd.type === 'open_db_guard_modal') {
            guardOpenedPid = (cmd.payload && cmd.payload.proposalId) || '';
            executeUiCommand(cmd);
          } else if (cmd.type === 'update_notification_prefs') {
            executeUiCommand(cmd);
          } else if (S.autoExec) {
            executeUiCommand(cmd);
          }
        });
      }
      if (!guardOpenedPid && Array.isArray(replyMsg.actions)) {
        for (var pi = replyMsg.actions.length - 1; pi >= 0; pi--) {
          var pa = replyMsg.actions[pi];
          if (pa && pa.type === 'ai_proposal' && pa.proposalId && !pa.applied) {
            (function (pid) { setTimeout(function () { openDbGuardModal(pid); }, 150); })(pa.proposalId);
            break;
          }
        }
      }
    }
  }

  async function exportTableExcel(msgIdx) {
    var m = currentSession().messages[msgIdx];
    var tbl = m && extractMarkdownTable(m.text);
    if (!tbl) { toast('Aucun tableau détecté dans ce message.', 'warning'); return; }
    try {
      var r = await fetch(baseUrl() + '/api/ai/export-table-excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({ title: 'Tableau_Douroub_AI', columns: tbl.columns, rows: tbl.rows })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok || !j.downloadUrl) throw new Error(j.error || 'Échec export Excel');
      var a = document.createElement('a');
      a.href = baseUrl() + j.downloadUrl;
      a.download = j.filename || 'Tableau_Douroub_AI.xlsx';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast('📥 Tableau exporté en Excel (' + (j.rowCount || tbl.rows.length) + ' lignes) !', 'success');
    } catch (e) {
      toast('❌ ' + e.message, 'error');
    }
  }

  function shareWhatsApp(msgIdx) {
    var m = currentSession().messages[msgIdx];
    if (!m || !m.text) return;
    var clean = '*Douroub FleetOS — Rapport AI*\n' + stripMarkdownForShare(m.text).slice(0, 1800);
    window.open('https://wa.me/?text=' + encodeURIComponent(clean), '_blank', 'noopener');
  }

  async function runAction(msgIdx, actIdx) {
    var msg = currentSession().messages[msgIdx];
    var act = msg && msg.actions && msg.actions[actIdx];
    if (!act) return;
    if (act.type === 'select_on_map' && Array.isArray(act.trucks)) {
      openAppTab('map');
      S.wide = false;
      renderAll();
      waitForMapReady(function () {
        if (window.MapPlus) {
          var n = window.MapPlus.selectByNames(act.trucks, { isolate: true });
          if (n) toast('🎯 ' + n + ' camion(s) isolé(s) sur la carte !', 'success');
        }
      });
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
        var rv = await fetch(baseUrl() + '/api/maintenance/add', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ deviceId: act.deviceId, truckName: act.truckName, type: 'Vidange', odometer: act.odometer, location: act.location || 'Atelier', date: new Date().toISOString(), status: 'termine', isAuto: false, verified: true, note: 'Déclaré via Douroub AI' }) });
        if (!rv.ok) { var ev = await rv.json().catch(function () { return {}; }); throw new Error(ev.error || ('HTTP ' + rv.status)); }
        toast('✅ Vidange déclarée pour ' + act.truckName + ' !', 'success');
        refreshAllAppViews();
      } else if (act.type === 'log_refuel') {
        if (!window.confirm('Enregistrer +' + act.addedLiters + 'L pour ' + act.truckName + ' (' + act.locationName + ') ?')) return;
        var rf = await fetch(baseUrl() + '/api/refuels/manual', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ deviceId: act.deviceId, truckName: act.truckName, addedLiters: act.addedLiters, locationName: act.locationName, note: act.note || 'Enregistré via Douroub AI' }) });
        if (!rf.ok) { var ef = await rf.json().catch(function () { return {}; }); throw new Error(ef.error || ('HTTP ' + rf.status)); }
        toast('✅ Remplissage +' + act.addedLiters + 'L enregistré !', 'success');
        refreshAllAppViews();
      } else if (act.type === 'set_status') {
        if (!window.confirm('Changer le statut de ' + act.truckName + ' en "' + act.situation + '" ?')) return;
        var rs = await fetch(baseUrl() + '/api/fleet/status/truck', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ deviceId: act.deviceId, situation: act.situation, notes: act.notes }) });
        if (!rs.ok) { var es = await rs.json().catch(function () { return {}; }); throw new Error(es.error || ('HTTP ' + rs.status)); }
        toast('✅ Statut de ' + act.truckName + ' mis à jour !', 'success');
        refreshAllAppViews();
      } else if (act.type === 'send_email') {
        if (!window.confirm('Envoyer cet email à ' + act.to + ' ?')) return;
        var res = await fetch(baseUrl() + '/api/ai/send-report-email', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() }, body: JSON.stringify({ to: act.to, subject: act.subject, bodySummary: act.bodySummary }) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        toast('📧 Email envoyé à ' + act.to + ' !', 'success');
      }
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function getLiveTruckList() {
    if (window.app && typeof window.app.getAllTrucks === 'function') {
      var arr = window.app.getAllTrucks();
      if (Array.isArray(arr) && arr.length) return arr;
    }
    if (Array.isArray(window.allTrucks) && window.allTrucks.length) return window.allTrucks;
    if (window.ui && Array.isArray(window.ui.trucks)) return window.ui.trucks;
    return [];
  }

  function onInput(val) {
    var inp = $('faiInput');
    if (inp) {
      var rtlIn = S.language === 'ar' || /[\u0600-\u06FF]/.test(String(val || ''));
      inp.dir = rtlIn ? 'rtl' : 'auto';
      inp.classList.toggle('rtl', rtlIn);
    }
    var menu = $('faiSlashMenu'); if (!menu) return;
    var raw = String(val || '');
    var v = raw.trim();

    // 1. @ Truck live autocomplete
    var atMatch = raw.match(/(^|\s)@([^\s@]*)$/);
    if (atMatch) {
      var q = String(atMatch[2] || '').toLowerCase();
      var trucks = getLiveTruckList();
      var found = trucks.filter(function (t) {
        var nm = String(t.name || t.truckName || '').toLowerCase();
        return !q || nm.indexOf(q) >= 0;
      }).slice(0, 10);
      if (!found.length) { menu.style.display = 'none'; return; }
      menu.style.display = 'flex';
      menu.innerHTML = found.map(function (t) {
        var nm = String(t.name || t.truckName || t.id || '');
        var fuel = t.fuelLiters != null ? (Math.round(t.fuelLiters) + 'L') : '';
        var spd = Number(t.speed || 0) >= 1 ? ('🟢 ' + Math.round(t.speed) + ' km/h') : '🅿️ Arrêt';
        return '<div class="fai-slash-item" onclick="FleetAIChat.pickTruck(\'' + esc(nm).replace(/'/g, '\\\'') + '\')">' +
          '<b>🚛 ' + esc(nm) + '</b><span style="color:var(--fai-muted);font-size:10px">' + spd + (fuel ? ' · ⛽ ' + fuel : '') + '</span></div>';
      }).join('');
      return;
    }

    // 2. / Slash command autocomplete
    if (!v.startsWith('/')) { menu.style.display = 'none'; return; }
    var low = v.toLowerCase();
    var matches = SLASH_CMDS.filter(function (c) { return c.cmd.indexOf(low) === 0 || low === '/'; });
    if (!matches.length) { menu.style.display = 'none'; return; }
    menu.style.display = 'flex';
    menu.innerHTML = matches.map(function (c) {
      return '<div class="fai-slash-item" onclick="FleetAIChat.pickSlash(' + SLASH_CMDS.indexOf(c) + ')"><b>' + c.cmd + '</b><span style="color:var(--fai-muted)">' + esc(c.desc) + '</span></div>';
    }).join('');
  }

  function pickTruck(truckName) {
    var inp = $('faiInput');
    if ($('faiSlashMenu')) $('faiSlashMenu').style.display = 'none';
    if (!inp) return;
    inp.value = String(inp.value || '').replace(/(^|\s)@([^\s@]*)$/, '$1' + truckName + ' ');
    inp.focus();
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
      if (p.overdueVidange > 0) alerts.push('<span style="color:#ef4444">🛢️ ' + p.overdueVidange + ' vidange(s) en retard</span>');
      if (p.criticalFuel > 0) alerts.push('<span style="color:#f59e0b">⛽ ' + p.criticalFuel + ' fuel critique</span>');
      if (p.gpsCut > 0) alerts.push('<span style="color:var(--fai-muted)">📡 ' + p.gpsCut + ' hors-GPS</span>');
      if (!alerts.length) { el.style.display = 'none'; return; }
      applyThemeAttrs();
      el.style.display = 'block';
      el.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
          '<b style="font-size:11px;color:var(--fai-accent-solid)"><i class="fa-solid fa-sparkles"></i> Alerte Flotte</b>' +
          '<button type="button" onclick="FleetAIChat.dismissPulse()" style="background:none;border:none;color:var(--fai-muted);cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="font-size:10.5px;display:flex;flex-direction:column;gap:2px">' + alerts.join('') + '</div>' +
        '<button type="button" onclick="FleetAIChat.openPulseAudit()" style="margin-top:6px;width:100%;padding:5px 8px;border-radius:8px;border:none;background:var(--fai-accent);color:#fff;font-size:10.5px;font-weight:800;cursor:pointer">⚡ Analyser + Excel</button>';
    } catch (_) {}
  }

  function toggle() { S.open = !S.open; if (S.open) { clearUnread(); if ($('faiPulse')) $('faiPulse').style.display = 'none'; } renderAll(); if (S.open) { refreshStatus(); setTimeout(function () { var i = $('faiInput'); if (i) i.focus(); }, 60); } }
  function openFromHeader() { S.open = !S.open; if (S.open) { clearUnread(); if ($('faiPulse')) $('faiPulse').style.display = 'none'; } renderAll(); if (S.open) { refreshStatus(); setTimeout(function () { var i = $('faiInput'); if (i) i.focus(); }, 60); } }
  function openFromToast() { S.open = true; clearUnread(); if ($('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); refreshStatus(); setTimeout(function () { var i = $('faiInput'); if (i) i.focus(); }, 60); }
  function hideBottomWidget() { S.fabHidden = true; localStorage.setItem(HIDDEN_KEY, '1'); if ($('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); toast('AI masqué en bas — cliquez sur "Douroub AI" en haut à tout moment.', 'info'); }
  function toggleFabHidden() { S.fabHidden = !S.fabHidden; localStorage.setItem(HIDDEN_KEY, S.fabHidden ? '1' : '0'); renderAll(); }

  window.FleetAIChat = {
    toggle: toggle, close: function () { S.open = false; S.themeMenuOpen = false; S.quotaOpen = false; S.historyOpen = false; S.memoryOpen = false; renderAll(); },
    openFromHeader: openFromHeader, openFromToast: openFromToast, dismissReplyToast: dismissReplyToast,
    hideBottomWidget: hideBottomWidget, toggleFabHidden: toggleFabHidden,
    toggleWide: function () { S.wide = !S.wide; renderAll(); },
    toggleThemeMenu: function () { S.themeMenuOpen = !S.themeMenuOpen; if (S.themeMenuOpen) { S.quotaOpen = false; S.historyOpen = false; S.memoryOpen = false; } renderAll(); },
    setTheme: function (th) { S.theme = th || 'auto'; localStorage.setItem(THEME_KEY, S.theme); S.themeMenuOpen = false; renderAll(); toast('🎨 Thème AI : ' + th, 'info'); },
    toggleQuota: function () { S.quotaOpen = !S.quotaOpen; if (S.quotaOpen) { S.themeMenuOpen = false; S.historyOpen = false; S.memoryOpen = false; refreshStatus(); } renderAll(); },
    toggleHistory: function () { S.historyOpen = !S.historyOpen; if (S.historyOpen) { S.themeMenuOpen = false; S.quotaOpen = false; S.memoryOpen = false; } renderAll(); if (S.historyOpen) setTimeout(function () { var h = $('faiHistSearch'); if (h) h.focus(); }, 40); },
    toggleMemory: function () { S.memoryOpen = !S.memoryOpen; if (S.memoryOpen) { S.themeMenuOpen = false; S.quotaOpen = false; S.historyOpen = false; S.chatSearchOpen = false; } renderAll(); },
    toggleChatSearch: function () { S.chatSearchOpen = !S.chatSearchOpen; if (S.chatSearchOpen) { S.themeMenuOpen = false; S.quotaOpen = false; S.historyOpen = false; S.memoryOpen = false; } else { S.chatSearchQuery = ''; } renderAll(); if (S.chatSearchOpen) setTimeout(function () { var el = $('faiChatSearchInp'); if (el) el.focus(); }, 40); },
    setChatSearch: function (q) { S.chatSearchQuery = String(q || ''); renderAll(); setTimeout(function () { var el = $('faiChatSearchInp'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 0); },
    exportChat: exportChatTranscript,
    toggleTopicPref: function (topic) { if (window.FleetCompanion && FleetCompanion.toggleTopicPref) FleetCompanion.toggleTopicPref(topic); renderAll(); },
    addMemoryFact: function () {
      var v = window.prompt('Préférence ou règle à retenir dans tous vos chats (ex: « Je gère les camions de Biskra » ou « Préviens-moi quand un camion entre au parc ») :');
      if (!v || !v.trim()) return;
      var isW = /préviens|notifi|alerte|قولي|خبرني|علمني|warn|notify/i.test(v);
      applyMemoryUpdates([{ type: isW ? 'watcher' : 'fact', text: v.trim() }]);
      renderAll();
    },
    delMemoryFact: function (i) { S.memory.facts.splice(i, 1); saveMemory(); renderAll(); },
    delMemoryWatcher: function (i) { S.memory.watchers.splice(i, 1); saveMemory(); renderAll(); },
    clearMemory: function () {
      if (!window.confirm('Effacer toute votre mémoire & centres d\'intérêt IA sur ce navigateur ?')) return;
      S.memory = { preferredLang: '', facts: [], watchers: [], recentTopics: [] }; saveMemory();
      if (window.FleetCompanion && FleetCompanion.resetInterests) FleetCompanion.resetInterests();
      renderAll(); toast('🧹 Mémoire & intérêts IA réinitialisés.', 'info');
    },
    setHistorySearch: function (q) { S.historySearch = String(q || ''); var list = $('faiHistList'); if (list) list.innerHTML = renderHistoryListHtml(); },
    toggleReplySound: function () { S.replySound = !S.replySound; localStorage.setItem(SOUND_KEY, S.replySound ? '1' : '0'); renderAll(); if (S.replySound) playReplySound(); toast(S.replySound ? '🔔 Son de réponse activé' : '🔕 Son de réponse désactivé', 'info'); },
    cancelSend: function () { if (S._abortCtrl) { try { S._abortCtrl.abort(); } catch (_) {} S._abortCtrl = null; } if (S._elapsedTimer) { clearInterval(S._elapsedTimer); S._elapsedTimer = null; } S.loading = false; renderAll(); },
    setLanguage: function (lg, skipNotifSync) {
      S.language = lg || 'auto';
      localStorage.setItem(LANG_KEY, S.language);
      if (S.language === 'fr' || S.language === 'ar' || S.language === 'en') {
        localStorage.setItem('fleet_preferred_lang', S.language);
        if (!skipNotifSync && window.FleetNotifications && typeof window.FleetNotifications.setLanguage === 'function') {
          try { window.FleetNotifications.setLanguage(S.language, true); } catch (_) {}
        }
      }
      renderAll();
    },
    toggleFavs: function () { S.favsOpen = !S.favsOpen; renderAll(); },
    runFav: function (i) { if (S.favs[i]) { S.favsOpen = false; send(S.favs[i].q); } },
    delFav: function (i) { S.favs.splice(i, 1); saveFavs(); renderAll(); },
    pinMsg: function (idx) {
      var m = currentSession().messages[idx];
      if (!m || !m.text) return;
      var exist = S.favs.findIndex(function (f) { return f.q === m.text; });
      if (exist >= 0) { S.favs.splice(exist, 1); saveFavs(); renderAll(); toast('Retiré des favoris.', 'info'); return; }
      S.favs.unshift({ lbl: '⭐ ' + m.text.slice(0, 22) + (m.text.length > 22 ? '…' : ''), q: m.text });
      saveFavs(); renderAll(); toast('⭐ Prompt ajouté aux favoris !', 'success');
    },
    addCustomFav: function () {
      var q = window.prompt('Question à épingler dans vos favoris quotidiens :');
      if (!q || !q.trim()) return;
      var lbl = window.prompt('Nom court du bouton (ex: Rapport Matin) :', q.trim().slice(0, 20)) || q.trim().slice(0, 20);
      S.favs.unshift({ lbl: '⭐ ' + lbl.trim(), q: q.trim() });
      saveFavs(); renderAll();
    },
    toggleAutoExec: function (v) { S.autoExec = !!v; renderAll(); },
    setPersona: function (p) { S.persona = p; renderAll(); },
    toggleForcePro: function () { S.forcePro = !S.forcePro; renderAll(); toast(S.forcePro ? '🧠 Mode Pro forcé activé (Gemini 2.5 Pro)' : '🔀 Auto-Orchestrator actif (Pro sur tâches lourdes + Flash rapide)', 'info'); },
    newSession: function () { S.editingMsgIdx = null; S.historyOpen = false; createSession('Discussion ' + (S.sessions.length + 1)); renderAll(); },
    switchSession: function (id) { S.activeSessionId = id; S.editingMsgIdx = null; S.historyOpen = false; renderAll(); },
    renameSession: function (id) {
      var target = S.sessions.find(function (s) { return s.id === id; });
      if (!target) return;
      var nm = window.prompt('Nouveau titre de la discussion :', target.title || 'Discussion');
      if (!nm || !nm.trim()) return;
      target.title = nm.trim().slice(0, 60); target.updatedAt = Date.now();
      saveSessions(); renderAll(); toast('✏️ Discussion renommée.', 'success');
    },
    deleteSession: function (id) {
      var target = S.sessions.find(function (s) { return s.id === id; });
      if (!target) return;
      if (!window.confirm('Supprimer définitivement la discussion « ' + (target.title || 'Discussion') + ' » ?')) return;
      S.sessions = S.sessions.filter(function (s) { return s.id !== id; });
      S.editingMsgIdx = null;
      if (!S.sessions.length) createSession('Copilote Flotte');
      else if (S.activeSessionId === id) S.activeSessionId = S.sessions[0].id;
      saveSessions(); renderAll(); toast('🗑️ Discussion supprimée.', 'info');
    },
    clearAllSessions: function () {
      if (!window.confirm('Supprimer TOUT l\'historique de vos discussions IA sur ce navigateur ?')) return;
      S.sessions = []; S.editingMsgIdx = null; S.historySearch = '';
      createSession('Copilote Flotte'); renderAll(); toast('🧹 Historique effacé.', 'info');
    },
    editMsg: function (idx) {
      var m = currentSession().messages[idx];
      if (!m || m.role !== 'user' || S.loading) return;
      S.editingMsgIdx = idx; S.replyTo = null; S._skipDraftRestore = true;
      renderAll();
      var inp = $('faiInput');
      if (inp) { inp.value = m.text || ''; inp.focus(); }
    },
    cancelEdit: function () { S.editingMsgIdx = null; S._skipDraftRestore = true; renderAll(); },
    deleteMsg: function (idx) {
      var sess = currentSession();
      var m = sess.messages[idx];
      if (!m || m.isWelcome || S.loading) return;
      if (!window.confirm('Supprimer ce message ?')) return;
      sess.messages.splice(idx, 1);
      if (S.editingMsgIdx === idx) S.editingMsgIdx = null;
      else if (S.editingMsgIdx !== null && idx < S.editingMsgIdx) S.editingMsgIdx--;
      sess.updatedAt = Date.now();
      saveSessions(); renderAll();
    },
    onInput: onInput,
    pickTruck: pickTruck,
    pickSlash: function (idx) { var c = SLASH_CMDS[idx]; if ($('faiSlashMenu')) $('faiSlashMenu').style.display = 'none'; if (c && $('faiInput')) { $('faiInput').value = c.tpl; $('faiInput').focus(); } },
    clearImg: function () { S.pendingFiles = []; renderAll(); },
    removeFile: function (i) { S.pendingFiles.splice(i, 1); renderAll(); },
    setReplyTo: function (idx) {
      var m = currentSession().messages[idx];
      if (!m || !m.text) return;
      S.replyTo = { idx: idx, role: m.role, text: m.text };
      renderAll();
      setTimeout(function () { var inp = $('faiInput'); if (inp) inp.focus(); }, 40);
    },
    clearReplyTo: function () { S.replyTo = null; renderAll(); },
    regenerateLast: function () {
      var sess = currentSession();
      if (S.loading || sess.messages.length < 2) return;
      if (sess.messages[sess.messages.length - 1].role === 'model') sess.messages.pop();
      var lastUser = sess.messages[sess.messages.length - 1];
      if (!lastUser || lastUser.role !== 'user') return;
      var q = lastUser.text;
      sess.messages.pop();
      send(q);
    },
    runFollowUp: function (mi, fi) { var m = currentSession().messages[mi]; var f = m && m.followUps && m.followUps[fi]; if (f && f.q) send(f.q); },
    copyMsg: function (idx) { var m = currentSession().messages[idx]; if (m && m.text && navigator.clipboard) navigator.clipboard.writeText(m.text).then(function () { toast('📋 Copié !', 'info'); }); },
    exportTableExcel: exportTableExcel,
    exportMsgPdf: function (idx) {
      var m = currentSession().messages[idx];
      if (!m) return;
      var jsPDF = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
      if (!jsPDF) return toast('Module PDF (jsPDF) non chargé.', 'warning');
      try {
        var doc = new jsPDF({ unit: 'pt', format: 'a4' });
        doc.setFillColor(15, 23, 42); doc.rect(0, 0, 595, 62, 'F');
        doc.setTextColor(255, 255, 255); doc.setFontSize(15); doc.text('SPA Douroub El Djazair — Rapport Direction (Douroub AI)', 36, 30);
        doc.setFontSize(9.5); doc.setTextColor(148, 163, 184); doc.text('Genere le ' + new Date().toLocaleString('fr-FR') + ' · Plateforme FleetOS (Dev: CHIKHAOUI Abderrahime)', 36, 48);
        var y = 84;
        var exec = (m.actions || []).find(function (a) { return a && a.type === 'executive_dispo_card'; });
        if (exec && exec.kpis) {
          var k = exec.kpis;
          doc.setTextColor(15, 23, 42); doc.setFontSize(12); doc.text('Synthese Executive Dispo (' + k.total + ' camions)', 36, y); y += 18;
          doc.setFontSize(10); doc.text('Disponibles: ' + k.dispo + ' | En panne: ' + k.panne + ' | Vidange: ' + k.vidange + ' | Sans Chauffeur: ' + k.sansChauffeur + ' | Remorques Panne: ' + k.panneTrailers, 36, y); y += 16;
          doc.text('Chauffeurs indispo: Recup ' + k.recup + ' | Conge ' + k.conge + ' | Maladie ' + k.maladie + ' | ANA ' + k.ana + ' | Repos ' + k.repos, 36, y); y += 22;
          if (doc.autoTable && exec.panneTrucks && exec.panneTrucks.length) {
            doc.autoTable({ startY: y, head: [['Camion En Panne', 'Motif / Defaut']], body: exec.panneTrucks.map(function (x) { return [x.truck, x.comment]; }), styles: { fontSize: 9 }, headStyles: { fillColor: [220, 38, 38] } });
            y = (doc.lastAutoTable && doc.lastAutoTable.finalY ? doc.lastAutoTable.finalY + 16 : y + 80);
          }
          if (doc.autoTable && exec.unavailDrivers && exec.unavailDrivers.length) {
            doc.autoTable({ startY: y, head: [['Chauffeur', 'Camion', 'Statut', 'Note']], body: exec.unavailDrivers.map(function (x) { return [x.driver, x.truck, x.status, x.note || '']; }), styles: { fontSize: 9 }, headStyles: { fillColor: [30, 58, 138] } });
            y = (doc.lastAutoTable && doc.lastAutoTable.finalY ? doc.lastAutoTable.finalY + 16 : y + 80);
          }
        } else {
          doc.setTextColor(15, 23, 42); doc.setFontSize(10);
          var plain = String(m.text || '').replace(/[*#`]/g, '').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
          var lines = doc.splitTextToSize(plain, 520);
          lines.slice(0, 65).forEach(function (ln) { if (y > 790) { doc.addPage(); y = 40; } doc.text(ln, 36, y); y += 14; });
        }
        doc.save('Rapport_Direction_Douroub_AI_' + new Date().toISOString().slice(0, 10) + '.pdf');
        toast('📄 Rapport Direction PDF téléchargé !', 'success');
      } catch (e) { toast('❌ Erreur PDF : ' + e.message, 'error'); }
    },
    isolateExecPanne: function (msgIdx, actIdx) {
      var m = currentSession().messages[msgIdx], a = m && m.actions && m.actions[actIdx];
      var names = (a && a.panneTrucks || []).map(function (x) { return x.truck; });
      if (!names.length) return;
      executeUiCommand({ type: 'select_trucks_on_map', payload: { trucks: names, isolate: true } });
    },
    openExecMaintFollowup: function (msgIdx, actIdx) {
      var m = currentSession().messages[msgIdx], a = m && m.actions && m.actions[actIdx];
      if (!a) return;
      var pN = (a.panneTrucks || []).map(function (x) { return x.truck + ' (' + x.comment + ')'; }).join(', ');
      var vN = (a.vidangeTrucks || []).map(function (x) { return x.truck; }).join(', ');
      send('Crée un plan de suivi Maintenance & Vidanges prioritaire pour les camions signalés dans la Dispo : En panne [' + pN + '] et Vidanges [' + vN + '], et vérifie quels ordres de réparation ou vidanges manquent encore.');
    },
    shareWhatsApp: shareWhatsApp,
    dismissPulse: function () { pulseDismissed = true; if ($('faiPulse')) $('faiPulse').style.display = 'none'; },
    openPulseAudit: function () { pulseDismissed = true; S.open = true; renderAll(); send('Fais un audit urgent de tous les camions en retard de vidange, en carburant critique ou hors-GPS, et génère un Excel prioritaire.'); },
    send: send, sendQuick: function (i) {
      var list = getAdaptiveQuickPrompts();
      if (list[i]) send(list[i].q);
    },
    runAction: runAction, execProposal: execProposal, undoProposal: undoProposal,
    openDbGuardModal: openDbGuardModal, closeDbGuardModal: closeDbGuardModal,
    replayCmd: function (mi, ci) { var m = currentSession().messages[mi]; if (m && m.uiCommands && m.uiCommands[ci]) executeUiCommand(m.uiCommands[ci]); },
    openWithPrompt: function (prompt) { S.open = true; clearUnread(); if ($('faiPulse')) $('faiPulse').style.display = 'none'; renderAll(); refreshStatus(); if (prompt) send(prompt); },
    openSettings: function () { S.open = false; S.quotaOpen = false; S.historyOpen = false; renderAll(); openAppTab('settings'); },
    refreshStatus: refreshStatus
  };
  window.DouroubAI = window.FleetAIChat;

  function init() {
    loadFavs(); loadMemory(); loadSessions(); ensureDom(); renderAll(); refreshStatus();
    setTimeout(fetchPulse, 5000);
    setInterval(fetchPulse, 90000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && S.open && S.unreadCount > 0) clearUnread();
    });
    // Auto-sync when app switches Dark/Light theme
    if (window.MutationObserver) {
      var obs = new MutationObserver(function () { if (S.theme === 'auto') applyThemeAttrs(); });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
      if (document.body) obs.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    }
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey && e.shiftKey && String(e.key || '').toLowerCase() === 'a') { e.preventDefault(); openFromHeader(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 500); });
  else setTimeout(init, 500);
})();

/* ═══════════════════════════════════════════════════════════════════════
 * ai-companion-ui.js — Pure-Text Adaptive Interest-Learning AI Companion
 * - ZERO Voice / ZERO TTS / ZERO Gemini Quota Waste
 * - Learns automatically from every user chat message (topics, trucks, wilayas/sites)
 * - Strict Relevance Gate: only notifies what the user cares about or configured
 * - 1-Click "👎 Pas intéressé" & passive dismiss decay (learns what NOT to send!)
 * - Quick "🚧 Signaler Route Coupée" modal
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var PREFS_KEY = 'douroub_ai_notif_prefs_v1';
  var INTEREST_KEY = 'douroub_ai_interest_v1';

  var TOPIC_META = {
    speeding: { label: '🚨 Excès de vitesse', prefKey: 'speedAlert', rx: /vitesse|exc[eè]s|speed|radar|سرعة|يسرع|يفوت/i },
    traffic: { label: '🚦 Trafic Mapbox', prefKey: 'trafficAlert', rx: /trafic|bouchon|embouteillage|traffic|زحمة|ازدحام|ترافيك/i },
    road_hazard: { label: '🚧 Routes coupées', prefKey: 'roadHazardAlert', rx: /route\s*coup|barrage|travaux|accident|طريق\s*مقطوع|حاجز|حادث/i },
    zone_entry: { label: '🏭 Entrées Parc/Atelier', prefKey: 'parkEntryAlert', rx: /parc|site\s*principal|si[eè]ge|atelier|garage|douroub|بارك|مقر|ورشة|دخل/i },
    fuel: { label: '⛽ Carburant / Gasoil', prefKey: 'fuelAlert', rx: /gasoil|carburant|plein|station|fuel|litre|naftal|مازوت|بنزين|محطة/i },
    vidange: { label: '🛢️ Vidanges / Entretien', prefKey: 'vidangeAlert', rx: /vidange|huile|entretien|filtre|pneu|maintenance|فيدونج|زيت|صيانة|بنو/i },
    gps_dead: { label: '📡 Signal GPS coupé', prefKey: 'gpsDeadAlert', rx: /gps|coup[eé]|fig[eé]|signal|hors.?gps|مقطوع|متجمد|إشارة/i },
    heading: { label: '🛣️ Trajets & Directions', prefKey: 'headingAlert', rx: /trajet|direction|destination|vers\s+|route|itin[eé]raire|متجه|مسار|رايح|طريق/i },
    weather: { label: '🌦️ Météo Route', prefKey: 'weatherAlert', rx: /m[eé]t[eé]o|pluie|vent|orage|temp[eê]te|sable|brouillard|طقس|مطر|ريح|عاصفة|زوبعة/i }
  };

  var PLACE_PATTERNS = [
    ['biskra', /biskra|بسكرة/i], ['msila', /m'?sila|مسيلة|المسيلة/i], ['batna', /batna|باتنة/i],
    ['oran', /oran|وهران/i], ['alger', /alger|الجزائر|العاصمة/i], ['constantine', /constantine|قسنطينة/i],
    ['setif', /s[eé]tif|سطيف/i], ['guedila', /guedila|قديلة/i], ['ouargla', /ouargla|ورقلة/i],
    ['bejaia', /b[eé]ja[iï]a|بجاية/i], ['annaba', /annaba|عنابة/i], ['djelfa', /djelfa|الجلفة/i],
    ['el oued', /el\s*oued|الوادي/i], ['skikda', /skikda|سكيكدة/i], ['bordj', /bordj|برج\s*بوعريريج/i],
    ['ghardaia', /gharda[iï]a|غرداية/i], ['laghouat', /laghouat|الأغواط/i], ['tebessa', /t[eé]bessa|تبسة/i]
  ];

  // Note: category keys default to undefined ('auto' = AI decides from learned chat interests!)
  var DEFAULT_PREFS = {
    companionEnabled: true,
    speedLimitKmh: 85,
    cooldownMinutes: 6
  };

  var C = {
    seenIds: [],
    lastCardAt: 0,
    activeEvent: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && ui.currentCode) || ''; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }

  function getNotifPrefs() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      var p = raw ? JSON.parse(raw) : {};
      return Object.assign({}, DEFAULT_PREFS, p || {});
    } catch (_) {
      return Object.assign({}, DEFAULT_PREFS);
    }
  }
  function saveNotifPrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (_) {}
  }

  function getInterestProfile() {
    try {
      var raw = localStorage.getItem(INTEREST_KEY);
      var p = raw ? JSON.parse(raw) : {};
      return {
        totalChats: Number(p.totalChats || 0),
        topicScores: (p.topicScores && typeof p.topicScores === 'object') ? p.topicScores : {},
        mutedTopics: Array.isArray(p.mutedTopics) ? p.mutedTopics : [],
        dismissCounts: (p.dismissCounts && typeof p.dismissCounts === 'object') ? p.dismissCounts : {},
        trackedTrucks: (p.trackedTrucks && typeof p.trackedTrucks === 'object') ? p.trackedTrucks : {},
        trackedPlaces: (p.trackedPlaces && typeof p.trackedPlaces === 'object') ? p.trackedPlaces : {}
      };
    } catch (_) {
      return { totalChats: 0, topicScores: {}, mutedTopics: [], dismissCounts: {}, trackedTrucks: {}, trackedPlaces: {} };
    }
  }
  function saveInterestProfile(p) {
    try { localStorage.setItem(INTEREST_KEY, JSON.stringify(p)); } catch (_) {}
  }

  function trimTopMap(obj, maxKeys) {
    var keys = Object.keys(obj || {});
    if (keys.length <= maxKeys) return obj;
    keys.sort(function (a, b) { return (obj[b] || 0) - (obj[a] || 0); });
    var out = {};
    keys.slice(0, maxKeys).forEach(function (k) { out[k] = obj[k]; });
    return out;
  }

  // Called automatically on EVERY message the user sends in Douroub AI chat!
  function learnFromChatMessage(text) {
    var s = String(text || '').trim();
    if (s.length < 3) return;
    var prof = getInterestProfile();
    prof.totalChats = (prof.totalChats || 0) + 1;

    // Gentle decay so old abandoned interests fade over time
    Object.keys(prof.topicScores).forEach(function (k) {
      prof.topicScores[k] = Math.max(0, Math.round((prof.topicScores[k] || 0) * 0.96));
    });

    // 1. Learn topic interests from message keywords
    Object.keys(TOPIC_META).forEach(function (topic) {
      if (TOPIC_META[topic].rx.test(s)) {
        prof.topicScores[topic] = Math.min(100, (prof.topicScores[topic] || 0) + 25);
        // If user actively asks about a previously muted topic, unmute it gently
        var mi = prof.mutedTopics.indexOf(topic);
        if (mi >= 0) prof.mutedTopics.splice(mi, 1);
      }
    });

    // 2. Learn specific trucks the user tracks (e.g. T001, T014)
    var trucks = s.match(/\bT\s*0*(\d{1,4})\b/gi) || [];
    trucks.forEach(function (tm) {
      var code = tm.toLowerCase().replace(/\s+/g, '');
      prof.trackedTrucks[code] = Math.min(100, (prof.trackedTrucks[code] || 0) + 22);
    });
    prof.trackedTrucks = trimTopMap(prof.trackedTrucks, 15);

    // 3. Learn specific Algerian cities/sites the user tracks
    PLACE_PATTERNS.forEach(function (pp) {
      if (pp[1].test(s)) {
        prof.trackedPlaces[pp[0]] = Math.min(100, (prof.trackedPlaces[pp[0]] || 0) + 20);
      }
    });
    prof.trackedPlaces = trimTopMap(prof.trackedPlaces, 12);

    saveInterestProfile(prof);
  }

  function applyNotifPrefs(patch) {
    if (!patch || typeof patch !== 'object') return getNotifPrefs();
    var prefs = getNotifPrefs();
    var prof = getInterestProfile();
    ['companionEnabled', 'speedAlert', 'trafficAlert', 'parkEntryAlert', 'roadHazardAlert',
      'weatherAlert', 'fuelAlert', 'vidangeAlert', 'gpsDeadAlert', 'headingAlert'].forEach(function (k) {
      if (typeof patch[k] === 'boolean') prefs[k] = patch[k];
    });
    if (Number(patch.speedLimitKmh) >= 40 && Number(patch.speedLimitKmh) <= 150) prefs.speedLimitKmh = Math.round(Number(patch.speedLimitKmh));
    if (Number(patch.cooldownMinutes) >= 1 && Number(patch.cooldownMinutes) <= 60) prefs.cooldownMinutes = Math.round(Number(patch.cooldownMinutes));

    if (patch.muteTopic && TOPIC_META[patch.muteTopic]) {
      if (prof.mutedTopics.indexOf(patch.muteTopic) < 0) prof.mutedTopics.push(patch.muteTopic);
      prof.topicScores[patch.muteTopic] = 0;
      prefs[TOPIC_META[patch.muteTopic].prefKey] = false;
    }
    if (patch.focusTopic && TOPIC_META[patch.focusTopic]) {
      prof.mutedTopics = prof.mutedTopics.filter(function (x) { return x !== patch.focusTopic; });
      prof.topicScores[patch.focusTopic] = Math.max(70, prof.topicScores[patch.focusTopic] || 0);
      prefs[TOPIC_META[patch.focusTopic].prefKey] = true;
    }

    saveNotifPrefs(prefs);
    saveInterestProfile(prof);
    return prefs;
  }

  function readUserMemory() {
    try {
      var raw = localStorage.getItem('douroub_ai_memory_v1');
      var m = raw ? JSON.parse(raw) : {};
      return {
        userName: (localStorage.getItem('fleetUsername') || '').trim(),
        preferredLang: m.preferredLang || '',
        facts: Array.isArray(m.facts) ? m.facts.slice(0, 15) : [],
        watchers: Array.isArray(m.watchers) ? m.watchers.slice(0, 10) : []
      };
    } catch (_) {
      return { userName: (localStorage.getItem('fleetUsername') || '').trim(), preferredLang: '', facts: [], watchers: [] };
    }
  }

  function injectCss() {
    if ($('faiCompCss')) return;
    var st = document.createElement('style');
    st.id = 'faiCompCss';
    st.textContent = [
      '#faiCompCard{position:fixed;left:16px;bottom:16px;z-index:99790;width:330px;max-width:calc(100vw - 32px);background:rgba(15,23,42,.95);backdrop-filter:blur(12px);color:#f8fafc;border:1.5px solid rgba(56,189,248,.5);border-radius:16px;padding:12px 13px;box-shadow:0 16px 42px rgba(0,0,0,.42);display:none;animation:faiBubbleIn .25s ease-out}',
      '#faiCompCard.urgent{border-color:#f59e0b;background:linear-gradient(145deg,rgba(69,26,3,.96),rgba(15,23,42,.96))}',
      '.fcc-reason{display:inline-flex;align-items:center;gap:4px;font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:rgba(56,189,248,.16);color:#7dd3fc;margin-bottom:6px}',
      '.fcc-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}',
      '.fcc-btn{padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.1);color:#fff;font-size:10.5px;font-weight:800;cursor:pointer}',
      '.fcc-btn.pri{background:linear-gradient(135deg,#0284c7,#4f46e5);border:none}',
      '.fcc-btn.mute{color:#fca5a5;border-color:rgba(239,68,68,.38)}',
      '#faiHazardModal{position:fixed;inset:0;z-index:99950;background:rgba(15,23,42,.7);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:14px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureDom() {
    injectCss();
    if (!$('faiCompCard')) {
      var c = document.createElement('div');
      c.id = 'faiCompCard';
      document.body.appendChild(c);
    }
    if (!$('faiHazardModal')) {
      var hm = document.createElement('div');
      hm.id = 'faiHazardModal';
      hm.onclick = function (e) { if (e.target === hm) hm.style.display = 'none'; };
      document.body.appendChild(hm);
    }
  }

  function showCard(ev) {
    ensureDom();
    var c = $('faiCompCard');
    if (!c || !ev) return;
    C.activeEvent = ev;
    C.lastCardAt = Date.now();
    c.className = ev.urgent ? 'urgent' : '';
    var rtl = /[\u0600-\u06FF]/.test(ev.text || '');
    c.style.display = 'block';
    c.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">' +
        '<b style="font-size:11.5px;color:' + (ev.urgent ? '#fbbf24' : '#38bdf8') + '"><i class="fa-solid fa-sparkles"></i> Douroub AI · Radar Ciblé</b>' +
        '<button type="button" onclick="FleetCompanion.dismiss()" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:13px" title="Ignorer">✕</button>' +
      '</div>' +
      (ev.reason ? '<div class="fcc-reason">🎯 ' + esc(ev.reason) + '</div>' : '') +
      '<div dir="' + (rtl ? 'rtl' : 'auto') + '" style="font-size:12px;line-height:1.5;text-align:' + (rtl ? 'right' : 'left') + '">' +
        esc(ev.text).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>') +
      '</div>' +
      '<div class="fcc-btns">' +
        '<button type="button" class="fcc-btn pri" onclick="FleetCompanion.engage()">💬 Ouvrir dans le Chat</button>' +
        '<button type="button" class="fcc-btn mute" onclick="FleetCompanion.notInterested()">👎 Pas intéressé</button>' +
        '<button type="button" class="fcc-btn" onclick="FleetCompanion.openHazardModal()">🚧 Route</button>' +
      '</div>';
  }

  async function pollCompanion() {
    var prefs = getNotifPrefs();
    if (document.hidden || prefs.companionEnabled === false || !accessCode()) return;
    var cdMs = Math.max(1, Number(prefs.cooldownMinutes) || 6) * 60000;
    try {
      var r = await fetch(baseUrl() + '/api/ai/companion/tick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          userMemory: readUserMemory(),
          notifPrefs: prefs,
          interestProfile: getInterestProfile(),
          behaviorProfile: (window.FleetBehaviorEngine && window.FleetBehaviorEngine.getProfile) ? window.FleetBehaviorEngine.getProfile() : null,
          language: localStorage.getItem('fleet_preferred_lang') || localStorage.getItem('douroub_ai_lang') || 'fr',
          seenIds: C.seenIds.slice(-40)
        })
      });
      if (!r.ok) return;
      var j = await r.json();
      if (!j || !j.event) return;
      if (!j.event.urgent && (Date.now() - C.lastCardAt) < cdMs) return;
      C.seenIds.push(j.event.id);
      if (C.seenIds.length > 60) C.seenIds.shift();
      if (window.FleetNotifications && typeof FleetNotifications.ingestAiAlert === 'function') {
        FleetNotifications.ingestAiAlert(j.event);
      } else {
        showCard(j.event);
      }
    } catch (_) {}
  }

  function openHazardModal() {
    ensureDom();
    var hm = $('faiHazardModal');
    if (!hm) return;
    hm.style.display = 'flex';
    hm.innerHTML =
      '<div style="width:440px;max-width:100%;background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:16px;padding:18px;box-shadow:0 24px 60px rgba(0,0,0,.45);border:1.5px solid #f59e0b">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
          '<b style="font-size:15px">🚧 Signaler une Route Coupée / Danger</b>' +
          '<button type="button" onclick="document.getElementById(\'faiHazardModal\').style.display=\'none\'" style="border:none;background:none;font-size:16px;cursor:pointer;color:var(--text-muted)">✕</button>' +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--text-muted);margin-bottom:12px">Douroub AI préviendra les utilisateurs concernés dès qu\'un camion approche de cette zone.</div>' +
        '<div style="display:flex;flex-direction:column;gap:9px">' +
          '<input id="hzWilaya" type="text" placeholder="Wilaya / Ville (ex: M\'Sila, Biskra, Batna) *" style="padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:13px">' +
          '<input id="hzRoad" type="text" placeholder="Route (ex: RN40, Autoroute Est-Ouest)" style="padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:13px">' +
          '<input id="hzTitle" type="text" placeholder="Titre (ex: Route RN40 coupée pour travaux)" style="padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:13px">' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
            '<select id="hzSev" style="padding:9px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:12.5px">' +
              '<option value="cut">🔴 Route coupée</option><option value="works">🟠 Travaux</option><option value="accident">⚠️ Accident</option><option value="weather">🌦️ Intempéries</option><option value="checkpoint">🚓 Barrage</option>' +
            '</select>' +
            '<input id="hzDur" type="number" value="36" min="2" max="168" placeholder="Durée (heures)" style="padding:9px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:12.5px">' +
          '</div>' +
          '<button type="button" onclick="FleetCompanion.submitHazard()" style="padding:10px;border-radius:10px;border:none;background:linear-gradient(135deg,#d97706,#ea580c);color:#fff;font-weight:800;font-size:13px;cursor:pointer;margin-top:4px">🚧 Activer l\'Alerte Flotte</button>' +
        '</div>' +
      '</div>';
  }

  async function submitHazard() {
    var wilaya = ($('hzWilaya') && $('hzWilaya').value || '').trim();
    var road = ($('hzRoad') && $('hzRoad').value || '').trim();
    var title = ($('hzTitle') && $('hzTitle').value || '').trim() || ('Route coupée — ' + wilaya + (road ? ' (' + road + ')' : ''));
    if (!wilaya) { toast('Indiquez la wilaya/ville concernée.', 'warning'); return; }
    try {
      var r = await fetch(baseUrl() + '/api/ai/hazards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          wilaya: wilaya, roadName: road, title: title,
          severity: ($('hzSev') && $('hzSev').value) || 'cut',
          durationHours: Number(($('hzDur') && $('hzDur').value) || 36)
        })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      $('faiHazardModal').style.display = 'none';
      toast('🚧 Alerte route activée : ' + j.title, 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  window.FleetCompanion = {
    TOPIC_META: TOPIC_META,
    getNotifPrefs: getNotifPrefs,
    applyNotifPrefs: applyNotifPrefs,
    getInterestProfile: getInterestProfile,
    learnFromChatMessage: learnFromChatMessage,
    toggleTopicPref: function (topic) {
      var meta = TOPIC_META[topic];
      if (!meta) return;
      var prefs = getNotifPrefs();
      var prof = getInterestProfile();
      var cur = prefs[meta.prefKey];
      // Cycle: auto(undefined) -> ON(true) -> OFF(false) -> auto(undefined)
      if (cur === undefined) {
        prefs[meta.prefKey] = true;
        prof.mutedTopics = prof.mutedTopics.filter(function (x) { return x !== topic; });
      } else if (cur === true) {
        prefs[meta.prefKey] = false;
        if (prof.mutedTopics.indexOf(topic) < 0) prof.mutedTopics.push(topic);
      } else {
        delete prefs[meta.prefKey];
        prof.mutedTopics = prof.mutedTopics.filter(function (x) { return x !== topic; });
      }
      saveNotifPrefs(prefs);
      saveInterestProfile(prof);
    },
    resetInterests: function () {
      localStorage.removeItem(INTEREST_KEY);
      localStorage.removeItem(PREFS_KEY);
    },
    engage: function () {
      var ev = C.activeEvent;
      if ($('faiCompCard')) $('faiCompCard').style.display = 'none';
      if (!ev) return;
      var prof = getInterestProfile();
      prof.topicScores[ev.kind] = Math.min(100, (prof.topicScores[ev.kind] || 0) + 18);
      saveInterestProfile(prof);
      if (window.FleetAIChat && FleetAIChat.openWithPrompt) FleetAIChat.openWithPrompt(ev.prompt || ev.text);
    },
    dismiss: function () {
      var ev = C.activeEvent;
      if ($('faiCompCard')) $('faiCompCard').style.display = 'none';
      if (!ev) return;
      // Passive learning: ignoring the same category twice fades & mutes it automatically!
      var prof = getInterestProfile();
      prof.dismissCounts[ev.kind] = (prof.dismissCounts[ev.kind] || 0) + 1;
      prof.topicScores[ev.kind] = Math.max(0, (prof.topicScores[ev.kind] || 0) - 20);
      if (prof.dismissCounts[ev.kind] >= 2 && prof.topicScores[ev.kind] < 15) {
        if (prof.mutedTopics.indexOf(ev.kind) < 0) prof.mutedTopics.push(ev.kind);
      }
      saveInterestProfile(prof);
    },
    notInterested: function () {
      var ev = C.activeEvent;
      if ($('faiCompCard')) $('faiCompCard').style.display = 'none';
      if (!ev) return;
      applyNotifPrefs({ muteTopic: ev.kind });
      toast('🧠 Compris ! Je ne vous enverrai plus d\'alertes de ce type.', 'info');
    },
    openHazardModal: openHazardModal,
    submitHazard: submitHazard
  };

  setTimeout(pollCompanion, 25000);
  setInterval(pollCompanion, 60000);
})();
