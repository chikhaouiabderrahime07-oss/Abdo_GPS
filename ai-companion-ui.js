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
          language: localStorage.getItem('douroub_ai_lang') || 'auto',
          seenIds: C.seenIds.slice(-40)
        })
      });
      if (!r.ok) return;
      var j = await r.json();
      if (!j || !j.event) return;
      if (!j.event.urgent && (Date.now() - C.lastCardAt) < cdMs) return;
      C.seenIds.push(j.event.id);
      if (C.seenIds.length > 60) C.seenIds.shift();
      showCard(j.event);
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
