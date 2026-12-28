/* ═══════════════════════════════════════════════════════════════════════
 * ai-voice-orb-ui.js — Hybrid Live Darija Voice Orb + Proactive AI Companion
 * - Optional Live Voice Chat overlay (Gemini-Live style reactive audio orb)
 * - Real microphone audio sent to Gemini (understands Algerian Darija, AR, FR, EN)
 * - 6 Pickable Gemini Studio Voices (Kore, Aoede, Zephyr, Puck, Charon, Fenrir) + Free Browser Voice fallback
 * - Proactive AI Companion (site entries, heading/ETA, cut roads, Open-Meteo weather)
 * - Direct spoken interjection when Voice Mode is active + Quick Road Hazard Reporter
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var VOICE_KEY = 'douroub_ai_voice_name';
  var PREFS_KEY = 'douroub_ai_notif_prefs_v1';
  var DEFAULT_NOTIF_PREFS = {
    companionEnabled: true,
    autoSpeakAlerts: false,
    callPromptOnAlert: true,
    speedAlert: true,
    speedLimitKmh: 85,
    trafficAlert: true,
    parkEntryAlert: true,
    roadHazardAlert: true,
    weatherAlert: true,
    fuelAlert: true,
    gpsDeadAlert: true,
    headingAlert: true,
    cooldownMinutes: 5
  };

  function getNotifPrefs() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return Object.assign({}, DEFAULT_NOTIF_PREFS, parsed || {});
    } catch (_) {
      return Object.assign({}, DEFAULT_NOTIF_PREFS);
    }
  }

  function saveNotifPrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (_) {}
  }

  function playCallChime(urgent) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      var now = ctx.currentTime;
      var notes = urgent ? [[880, 0, 0.14], [1174.66, 0.16, 0.14], [880, 0.34, 0.14], [1174.66, 0.50, 0.22]] : [[659.25, 0, 0.14], [880, 0.15, 0.2]];
      notes.forEach(function (n) {
        var osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = 'sine'; osc.frequency.setValueAtTime(n[0], now + n[1]);
        g.gain.setValueAtTime(0.001, now + n[1]);
        g.gain.exponentialRampToValueAtTime(0.12, now + n[1] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + n[1] + n[2]);
        osc.connect(g); g.connect(ctx.destination);
        osc.start(now + n[1]); osc.stop(now + n[1] + n[2] + 0.03);
      });
      setTimeout(function () { try { ctx.close(); } catch (_) {} }, 1200);
    } catch (_) {}
  }
  var VOICES = [
    { id: 'Kore', label: '🎙️ Kore (Féminine Claire · IA)' },
    { id: 'Aoede', label: '🎙️ Aoede (Chaleureuse · IA)' },
    { id: 'Zephyr', label: '🎙️ Zephyr (Douce · IA)' },
    { id: 'Puck', label: '🎙️ Puck (Dynamique · IA)' },
    { id: 'Charon', label: '🎙️ Charon (Masculine Grave · IA)' },
    { id: 'Fenrir', label: '🎙️ Fenrir (Masculine Pro · IA)' },
    { id: 'browser', label: '🔊 Voix Navigateur (Gratuit / 0 quota)' }
  ];

  var V = {
    open: false,
    state: 'idle',        // idle | listening | thinking | speaking
    handsFree: true,
    voiceName: localStorage.getItem(VOICE_KEY) || 'Kore',
    prefs: getNotifPrefs(),
    subtitleUser: '',
    subtitleAi: '',
    statusNote: 'Touchez l\'orbe ou parlez en Darija, Arabe ou Français…',
    seenEventIds: [],
    lastCardAt: 0,
    activeEvent: null,
    mediaStream: null,
    recorder: null,
    chunks: [],
    audioCtx: null,
    analyser: null,
    rafId: null,
    audioEl: null,
    hadSpeech: false,
    silenceSince: 0,
    recStartedAt: 0,
    aborted: false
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

  function readUserMemory() {
    try {
      var raw = localStorage.getItem('douroub_ai_memory_v1');
      var m = raw ? JSON.parse(raw) : {};
      return {
        userName: (localStorage.getItem('fleetUsername') || '').trim(),
        preferredLang: m.preferredLang || '',
        facts: Array.isArray(m.facts) ? m.facts.slice(0, 15) : [],
        watchers: Array.isArray(m.watchers) ? m.watchers.slice(0, 10) : [],
        recentTopics: Array.isArray(m.recentTopics) ? m.recentTopics.slice(0, 8) : []
      };
    } catch (_) {
      return { userName: (localStorage.getItem('fleetUsername') || '').trim(), preferredLang: '', facts: [], watchers: [], recentTopics: [] };
    }
  }

  function injectCss() {
    if ($('faiVoiceOrbCss')) return;
    var st = document.createElement('style');
    st.id = 'faiVoiceOrbCss';
    st.textContent = [
      '#faiVoiceOverlay{position:fixed;inset:0;z-index:99940;background:radial-gradient(circle at 50% 35%,rgba(30,27,75,.97),rgba(6,10,22,.99));backdrop-filter:blur(16px);color:#f8fafc;display:none;flex-direction:column;align-items:center;justify-content:space-between;padding:20px 18px calc(22px + env(safe-area-inset-bottom,0px));box-sizing:border-box;font-family:Inter,system-ui,sans-serif}',
      '.fvo-top{width:100%;max-width:560px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.fvo-sel{padding:7px 11px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);color:#fff;font-size:12px;font-weight:700;outline:none;max-width:240px}',
      '.fvo-sel option{background:#0f172a;color:#fff}',
      '.fvo-close{width:38px;height:38px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);color:#fff;font-size:16px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}',
      '.fvo-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;flex:1;width:100%;max-width:540px;text-align:center}',
      '#fvoOrbBtn{width:154px;height:154px;border-radius:50%;border:none;cursor:pointer;position:relative;display:flex;align-items:center;justify-content:center;color:#fff;font-size:44px;transition:transform .14s ease,box-shadow .25s ease;background:radial-gradient(circle at 30% 30%,#38bdf8,#4f46e5 62%,#7c3aed);box-shadow:0 0 55px rgba(99,102,241,.6),inset 0 0 28px rgba(255,255,255,.25)}',
      '#fvoOrbBtn.listening{background:radial-gradient(circle at 30% 30%,#34d399,#059669 60%,#0284c7);box-shadow:0 0 70px rgba(16,185,129,.75),0 0 0 14px rgba(16,185,129,.16)}',
      '#fvoOrbBtn.thinking{background:radial-gradient(circle at 30% 30%,#c084fc,#7c3aed 60%,#4f46e5);animation:fvoSpinGlow 1.6s ease-in-out infinite}',
      '#fvoOrbBtn.speaking{background:radial-gradient(circle at 30% 30%,#38bdf8,#2563eb 60%,#06b6d4);animation:fvoSpeakWave 1.1s ease-in-out infinite}',
      '@keyframes fvoSpinGlow{0%,100%{transform:scale(1);box-shadow:0 0 55px rgba(168,85,247,.75)}50%{transform:scale(1.07);box-shadow:0 0 90px rgba(192,132,252,.95)}}',
      '@keyframes fvoSpeakWave{0%,100%{transform:scale(1);box-shadow:0 0 55px rgba(56,189,248,.75)}50%{transform:scale(1.08);box-shadow:0 0 85px rgba(6,182,212,.95),0 0 0 18px rgba(56,189,248,.14)}}',
      '.fvo-sub-user{font-size:13.5px;color:#cbd5e1;min-height:20px;max-width:480px;line-height:1.5}',
      '.fvo-sub-ai{font-size:16px;font-weight:700;color:#fff;min-height:46px;max-width:500px;line-height:1.55;max-height:28vh;overflow-y:auto;padding:0 6px}',
      '.fvo-foot{width:100%;max-width:560px;display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}',
      '.fvo-pill{padding:9px 15px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);color:#fff;font-size:12px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:7px}',
      '.fvo-pill.on{background:rgba(16,185,129,.26);border-color:#34d399;color:#a7f3d0}',
      '.fvo-pill.danger{background:rgba(239,68,68,.24);border-color:#f87171;color:#fecaca}',
      '#faiCompCard{position:fixed;left:16px;bottom:16px;z-index:99790;width:320px;max-width:calc(100vw - 32px);background:rgba(15,23,42,.95);backdrop-filter:blur(12px);color:#f8fafc;border:1.5px solid rgba(56,189,248,.5);border-radius:16px;padding:12px 13px;box-shadow:0 16px 42px rgba(0,0,0,.42);display:none;animation:faiBubbleIn .25s ease-out}',
      '#faiCompCard.hazard{border-color:#f59e0b;background:linear-gradient(145deg,rgba(69,26,3,.96),rgba(15,23,42,.96))}',
      '#faiCompCard.call-alert{border-color:#ef4444;background:linear-gradient(145deg,rgba(69,10,10,.96),rgba(15,23,42,.97));box-shadow:0 0 0 4px rgba(239,68,68,.28),0 18px 46px rgba(0,0,0,.5)}',
      '.fcc-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}',
      '.fcc-btn{padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.1);color:#fff;font-size:11px;font-weight:800;cursor:pointer}',
      '.fcc-btn.pri{background:linear-gradient(135deg,#0284c7,#4f46e5);border:none}',
      '.fcc-btn.call{background:linear-gradient(135deg,#059669,#10b981);border:none;box-shadow:0 4px 14px rgba(16,185,129,.45)}',
      '#faiHazardModal{position:fixed;inset:0;z-index:99950;background:rgba(15,23,42,.7);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:14px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureDom() {
    injectCss();
    if (!$('faiVoiceOverlay')) {
      var ov = document.createElement('div');
      ov.id = 'faiVoiceOverlay';
      document.body.appendChild(ov);
    }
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

  function stopCurrentAudio() {
    if (V.audioEl) {
      try { V.audioEl.pause(); V.audioEl.src = ''; } catch (_) {}
      V.audioEl = null;
    }
    if (window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  function stopMicCapture(discard) {
    if (V.rafId) { cancelAnimationFrame(V.rafId); V.rafId = null; }
    if (V.recorder && V.recorder.state !== 'inactive') {
      V.aborted = !!discard;
      try { V.recorder.stop(); } catch (_) {}
    }
    if (V.mediaStream) {
      try { V.mediaStream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
      V.mediaStream = null;
    }
    if (V.audioCtx) {
      try { V.audioCtx.close(); } catch (_) {}
      V.audioCtx = null;
      V.analyser = null;
    }
  }

  function speakBrowserFallback(text, onEnd) {
    if (!window.speechSynthesis || !text) { if (onEnd) onEnd(); return; }
    window.speechSynthesis.cancel();
    var clean = String(text).replace(/[#*`|>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 620);
    var u = new SpeechSynthesisUtterance(clean);
    u.lang = /[\u0600-\u06FF]/.test(clean) ? 'ar-DZ' : 'fr-FR';
    u.rate = 1.02;
    u.onend = function () { if (onEnd) onEnd(); };
    u.onerror = function () { if (onEnd) onEnd(); };
    window.speechSynthesis.speak(u);
  }

  function playReplyAudio(audioBase64, audioMimeType, fallbackText, onDone) {
    stopCurrentAudio();
    if (audioBase64) {
      try {
        var el = new Audio('data:' + (audioMimeType || 'audio/wav') + ';base64,' + audioBase64);
        V.audioEl = el;
        el.onended = function () { V.audioEl = null; if (onDone) onDone(); };
        el.onerror = function () { V.audioEl = null; speakBrowserFallback(fallbackText, onDone); };
        var pr = el.play();
        if (pr && pr.catch) pr.catch(function () { V.audioEl = null; speakBrowserFallback(fallbackText, onDone); });
        return;
      } catch (_) {}
    }
    speakBrowserFallback(fallbackText, onDone);
  }

  function renderOrb() {
    ensureDom();
    var ov = $('faiVoiceOverlay');
    if (!ov) return;
    if (!V.open) { ov.style.display = 'none'; return; }
    ov.style.display = 'flex';

    var orbIcon = V.state === 'listening' ? 'fa-microphone'
      : (V.state === 'thinking' ? 'fa-sparkles fa-spin'
      : (V.state === 'speaking' ? 'fa-volume-high' : 'fa-microphone-lines'));
    var stateLbl = V.state === 'listening' ? '🟢 J\'écoute… (parlez en Darija, Arabe ou Français)'
      : (V.state === 'thinking' ? '🧠 Douroub AI réfléchit & vérifie la flotte…'
      : (V.state === 'speaking' ? '🔊 Douroub AI répond… (touchez l\'orbe pour interrompre)'
      : 'Touchez l\'orbe pour parler'));

    ov.innerHTML =
      '<div class="fvo-top">' +
        '<div style="display:flex;align-items:center;gap:8px"><span style="font-size:15px;font-weight:900">🎙️ Douroub AI Live</span><span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,.2);color:#6ee7b7;font-weight:800">Beta · Darija/FR/EN</span></div>' +
        '<div style="display:flex;align-items:center;gap:8px">' +
          '<select class="fvo-sel" title="Choisir la voix de l\'IA" onchange="FleetVoiceOrb.setVoice(this.value)">' +
            VOICES.map(function (vc) { return '<option value="' + vc.id + '"' + (V.voiceName === vc.id ? ' selected' : '') + '>' + esc(vc.label) + '</option>'; }).join('') +
          '</select>' +
          '<button type="button" class="fvo-close" title="Fermer le mode vocal" onclick="FleetVoiceOrb.close()"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="fvo-stage">' +
        '<div style="font-size:12.5px;color:#93c5fd;font-weight:700">' + stateLbl + '</div>' +
        '<button id="fvoOrbBtn" type="button" class="' + V.state + '" onclick="FleetVoiceOrb.tapOrb()">' +
          '<i class="fa-solid ' + orbIcon + '"></i>' +
        '</button>' +
        '<div class="fvo-sub-user" dir="auto">' + (V.subtitleUser ? ('« ' + esc(V.subtitleUser) + ' »') : '') + '</div>' +
        '<div class="fvo-sub-ai" dir="auto">' + esc(V.subtitleAi || V.statusNote) + '</div>' +
      '</div>' +
      '<div class="fvo-foot">' +
        '<button type="button" class="fvo-pill' + (V.handsFree ? ' on' : '') + '" onclick="FleetVoiceOrb.toggleHandsFree()">' +
          '<i class="fa-solid fa-infinity"></i> ' + (V.handsFree ? 'Mains libres : ON' : 'Mains libres : OFF') +
        '</button>' +
        (V.state === 'listening' ? '<button type="button" class="fvo-pill on" onclick="FleetVoiceOrb.finishListening()"><i class="fa-solid fa-paper-plane"></i> Envoyer maintenant</button>' : '') +
        (V.state === 'speaking' ? '<button type="button" class="fvo-pill danger" onclick="FleetVoiceOrb.interrupt()"><i class="fa-solid fa-stop"></i> Interrompre</button>' : '') +
        '<button type="button" class="fvo-pill" onclick="FleetVoiceOrb.openHazardModal()"><i class="fa-solid fa-triangle-exclamation" style="color:#fbbf24"></i> Signaler Route</button>' +
        '<button type="button" class="fvo-pill" onclick="FleetVoiceOrb.switchToText()"><i class="fa-solid fa-keyboard"></i> Mode Texte</button>' +
      '</div>';
  }

  async function startListening() {
    if (!V.open) return;
    stopCurrentAudio();
    stopMicCapture(true);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      V.state = 'idle';
      V.statusNote = 'Micro MediaRecorder indisponible — basculez en Mode Texte ou utilisez Chrome/Safari HTTPS.';
      renderOrb();
      return;
    }

    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      V.mediaStream = stream;
      var mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      var chosenMime = '';
      for (var i = 0; i < mimeCandidates.length; i++) {
        if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mimeCandidates[i])) { chosenMime = mimeCandidates[i]; break; }
      }
      var rec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      V.recorder = rec;
      V.chunks = [];
      V.aborted = false;
      V.hadSpeech = false;
      V.silenceSince = 0;
      V.recStartedAt = Date.now();

      rec.ondataavailable = function (ev) { if (ev.data && ev.data.size > 0) V.chunks.push(ev.data); };
      rec.onstop = function () {
        var aborted = V.aborted;
        var chunks = V.chunks.slice();
        var finalMime = rec.mimeType || chosenMime || 'audio/webm';
        if (aborted || !chunks.length || !V.open) return;
        var blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 800) { if (V.open) { V.state = 'idle'; renderOrb(); } return; }
        sendVoiceBlob(blob, finalMime);
      };

      // Live volume orb animation + simple automatic silence stop (VAD)
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        V.audioCtx = new AC();
        var src = V.audioCtx.createMediaStreamSource(stream);
        V.analyser = V.audioCtx.createAnalyser();
        V.analyser.fftSize = 512;
        src.connect(V.analyser);
        var buf = new Uint8Array(V.analyser.fftSize);
        var tickMeter = function () {
          if (!V.analyser || V.state !== 'listening') return;
          V.analyser.getByteTimeDomainData(buf);
          var sum = 0;
          for (var j = 0; j < buf.length; j++) { var n = (buf[j] - 128) / 128; sum += n * n; }
          var rms = Math.sqrt(sum / buf.length);
          var orb = $('fvoOrbBtn');
          if (orb) orb.style.transform = 'scale(' + (1 + Math.min(0.24, rms * 1.9)).toFixed(3) + ')';
          var elapsed = Date.now() - V.recStartedAt;
          if (rms > 0.032) { V.hadSpeech = true; V.silenceSince = 0; }
          else if (V.handsFree && V.hadSpeech && elapsed > 1200) {
            if (!V.silenceSince) V.silenceSince = Date.now();
            else if (Date.now() - V.silenceSince > 1550) { finishListening(); return; }
          }
          if (elapsed > 22000) { finishListening(); return; }
          V.rafId = requestAnimationFrame(tickMeter);
        };
        V.rafId = requestAnimationFrame(tickMeter);
      }

      rec.start(250);
      V.state = 'listening';
      V.statusNote = 'Parlez maintenant…';
      renderOrb();
    } catch (e) {
      V.state = 'idle';
      V.statusNote = 'Autorisez le microphone pour parler en direct (' + e.message + ').';
      renderOrb();
    }
  }

  function finishListening() {
    if (V.state !== 'listening') return;
    if (V.rafId) { cancelAnimationFrame(V.rafId); V.rafId = null; }
    V.aborted = false;
    if (V.recorder && V.recorder.state !== 'inactive') {
      try { V.recorder.stop(); } catch (_) {}
    }
    if (V.mediaStream) {
      try { V.mediaStream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
      V.mediaStream = null;
    }
    if (V.audioCtx) {
      try { V.audioCtx.close(); } catch (_) {}
      V.audioCtx = null; V.analyser = null;
    }
  }

  function sendVoiceBlob(blob, mimeType) {
    V.state = 'thinking';
    V.subtitleUser = '🎙️ Analyse vocale en cours…';
    renderOrb();
    var rd = new FileReader();
    rd.onload = async function () {
      try {
        var activeTabEl = document.querySelector('.tab-content.active');
        var res = await fetch(baseUrl() + '/api/ai/voice-turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
          body: JSON.stringify({
            audioBase64: rd.result,
            audioMimeType: mimeType,
            voiceName: V.voiceName === 'browser' ? 'Kore' : V.voiceName,
            useBrowserVoice: V.voiceName === 'browser',
            language: localStorage.getItem('douroub_ai_lang') || 'auto',
            userMemory: readUserMemory(),
            context: {
              activeTab: activeTabEl ? activeTabEl.id : 'dashboard',
              selectedMapTrucks: (window.MapPlus && window.MapPlus.getSelectedNames) ? window.MapPlus.getSelectedNames() : []
            }
          })
        });
        var j = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
        if (!V.open) return;

        V.subtitleUser = j.transcript || '🎙️ Message vocal';
        V.subtitleAi = j.reply || '';
        V.state = 'speaking';
        renderOrb();

        // Save voice exchange directly into FleetAIChat history + run memory/map commands!
        if (window.FleetAIChat && typeof window.FleetAIChat.appendVoiceExchange === 'function') {
          window.FleetAIChat.appendVoiceExchange(V.subtitleUser, j);
        }

        playReplyAudio(j.audioBase64, j.audioMimeType, j.spokenText || j.reply, function () {
          if (!V.open) return;
          V.state = 'idle';
          renderOrb();
          if (V.handsFree) setTimeout(function () { if (V.open && V.state === 'idle') startListening(); }, 450);
        });
      } catch (e) {
        V.state = 'idle';
        V.subtitleAi = '⚠️ ' + e.message;
        renderOrb();
      }
    };
    rd.readAsDataURL(blob);
  }

  async function speakCompanionInVoiceMode(ev) {
    if (!V.open || V.state === 'thinking' || V.state === 'speaking') return;
    stopMicCapture(true);
    V.subtitleUser = '📡 Alerte Compagnon Live';
    V.subtitleAi = ev.text.replace(/\*\*/g, '');
    V.state = 'speaking';
    renderOrb();
    var cleanSpeak = ev.text.replace(/\*\*/g, '');
    var tts = { ttsFallback: true };
    if (V.voiceName !== 'browser') {
      try {
        var r = await fetch(baseUrl() + '/api/ai/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
          body: JSON.stringify({ text: cleanSpeak, voiceName: V.voiceName })
        });
        if (r.ok) tts = await r.json();
      } catch (_) {}
    }
    playReplyAudio(tts.audioBase64, tts.audioMimeType, cleanSpeak, function () {
      if (!V.open) return;
      V.state = 'idle';
      renderOrb();
      if (V.handsFree) setTimeout(function () { if (V.open && V.state === 'idle') startListening(); }, 500);
    });
  }

  function showCompanionCard(ev, audioBase64, audioMimeType) {
    ensureDom();
    var c = $('faiCompCard');
    if (!c || !ev) return;
    V.prefs = getNotifPrefs();
    V.activeEvent = ev;
    V.lastCardAt = Date.now();
    var isCall = !!(ev.urgent || ev.kind === 'speeding' || ev.kind === 'road_hazard' || (V.prefs.callPromptOnAlert && V.prefs.autoSpeakAlerts));
    c.className = (ev.kind === 'speeding' || isCall) ? 'call-alert' : (ev.kind === 'road_hazard' || ev.kind === 'traffic' ? 'hazard' : '');
    var rtl = /[\u0600-\u06FF]/.test(ev.text || '');
    var badgeTitle = isCall ? '📞 Appel Douroub AI — Alerte Live' : '✨ Compagnon Douroub AI';
    c.style.display = 'block';
    c.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px">' +
        '<b style="font-size:11.5px;color:' + (isCall ? '#fca5a5' : (ev.kind === 'road_hazard' || ev.kind === 'traffic' ? '#fbbf24' : '#38bdf8')) + '">' + badgeTitle + '</b>' +
        '<div style="display:flex;gap:5px;align-items:center">' +
          '<button type="button" title="Voix auto proactive ON/OFF" onclick="FleetVoiceOrb.toggleCompVoice()" style="background:none;border:none;color:' + (V.prefs.autoSpeakAlerts ? '#34d399' : '#94a3b8') + ';cursor:pointer;font-size:12px">' + (V.prefs.autoSpeakAlerts ? '🔊' : '🔇') + '</button>' +
          '<button type="button" onclick="FleetVoiceOrb.dismissCard()" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:13px">✕</button>' +
        '</div>' +
      '</div>' +
      '<div dir="' + (rtl ? 'rtl' : 'auto') + '" style="font-size:12px;line-height:1.5;text-align:' + (rtl ? 'right' : 'left') + '">' +
        esc(ev.text).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>') +
      '</div>' +
      '<div class="fcc-btns">' +
        '<button type="button" class="fcc-btn call" onclick="FleetVoiceOrb.answerCall()">📞 Répondre (Vocal)</button>' +
        '<button type="button" class="fcc-btn pri" onclick="FleetVoiceOrb.askAboutEvent()">💬 Chat</button>' +
        '<button type="button" class="fcc-btn" onclick="FleetVoiceOrb.speakEvent()">🔊</button>' +
        '<button type="button" class="fcc-btn" onclick="FleetVoiceOrb.openHazardModal()">🚧 Route</button>' +
      '</div>';

    if (V.prefs.autoSpeakAlerts) {
      playCallChime(!!ev.urgent);
      var cleanTxt = ev.text.replace(/\*\*/g, '');
      setTimeout(function () { playReplyAudio(audioBase64, audioMimeType, cleanTxt); }, ev.urgent ? 650 : 280);
    } else if (ev.urgent) {
      playCallChime(true);
    }
  }

  async function pollCompanion() {
    V.prefs = getNotifPrefs();
    if (document.hidden || V.prefs.companionEnabled === false || !accessCode()) return;
    var cdMs = Math.max(1, Number(V.prefs.cooldownMinutes) || 5) * 60000;
    try {
      var r = await fetch(baseUrl() + '/api/ai/companion/tick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          userMemory: readUserMemory(),
          notifPrefs: V.prefs,
          requestAudio: !!V.prefs.autoSpeakAlerts && V.voiceName !== 'browser',
          voiceName: V.voiceName,
          language: localStorage.getItem('douroub_ai_lang') || 'auto',
          seenIds: V.seenEventIds.slice(-40)
        })
      });
      if (!r.ok) return;
      var j = await r.json();
      if (!j || !j.event) return;
      if (!V.open && !j.event.urgent && (Date.now() - V.lastCardAt) < cdMs) return;
      V.seenEventIds.push(j.event.id);
      if (V.seenEventIds.length > 60) V.seenEventIds.shift();
      if (V.open) {
        speakCompanionInVoiceMode(j.event);
      } else {
        showCompanionCard(j.event, j.audioBase64, j.audioMimeType);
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
        '<div style="font-size:11.5px;color:var(--text-muted);margin-bottom:12px">Douroub AI préviendra automatiquement tout camion de la flotte qui s\'approche de cette zone.</div>' +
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
          '<button type="button" onclick="FleetVoiceOrb.submitHazard()" style="padding:10px;border-radius:10px;border:none;background:linear-gradient(135deg,#d97706,#ea580c);color:#fff;font-weight:800;font-size:13px;cursor:pointer;margin-top:4px">🚧 Activer l\'Alerte Flotte</button>' +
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
          wilaya: wilaya,
          roadName: road,
          title: title,
          severity: ($('hzSev') && $('hzSev').value) || 'cut',
          durationHours: Number(($('hzDur') && $('hzDur').value) || 36)
        })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      $('faiHazardModal').style.display = 'none';
      toast('🚧 Alerte route activée : ' + j.title + ' !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  window.FleetVoiceOrb = {
    open: function () {
      V.open = true;
      V.state = 'idle';
      if ($('faiCompCard')) $('faiCompCard').style.display = 'none';
      renderOrb();
      startListening();
    },
    close: function () {
      V.open = false;
      V.state = 'idle';
      stopMicCapture(true);
      stopCurrentAudio();
      renderOrb();
    },
    tapOrb: function () {
      if (V.state === 'listening') finishListening();
      else if (V.state === 'speaking') { stopCurrentAudio(); V.state = 'idle'; startListening(); }
      else if (V.state === 'idle') startListening();
    },
    finishListening: finishListening,
    interrupt: function () { stopCurrentAudio(); V.state = 'idle'; startListening(); },
    setVoice: function (id) { V.voiceName = id || 'Kore'; localStorage.setItem(VOICE_KEY, V.voiceName); toast('🎙️ Voix sélectionnée : ' + V.voiceName, 'info'); },
    toggleHandsFree: function () { V.handsFree = !V.handsFree; renderOrb(); },
    switchToText: function () { window.FleetVoiceOrb.close(); if (window.FleetAIChat && FleetAIChat.openFromToast) FleetAIChat.openFromToast(); },
    dismissCard: function () { stopCurrentAudio(); if ($('faiCompCard')) $('faiCompCard').style.display = 'none'; },
    getNotifPrefs: getNotifPrefs,
    applyNotifPrefs: function (patch) {
      var cur = getNotifPrefs();
      var next = Object.assign({}, cur);
      Object.keys(DEFAULT_NOTIF_PREFS).forEach(function (k) {
        if (patch && patch[k] !== undefined) next[k] = patch[k];
      });
      if (patch && patch.voiceName) {
        V.voiceName = String(patch.voiceName);
        localStorage.setItem(VOICE_KEY, V.voiceName);
      }
      V.prefs = next;
      saveNotifPrefs(next);
      if (next.autoSpeakAlerts && !cur.autoSpeakAlerts) {
        playCallChime(false);
      }
      return next;
    },
    toggleCompVoice: function () {
      var cur = getNotifPrefs();
      cur.autoSpeakAlerts = !cur.autoSpeakAlerts;
      V.prefs = cur;
      saveNotifPrefs(cur);
      if (V.activeEvent) showCompanionCard(V.activeEvent);
      toast(cur.autoSpeakAlerts ? '🔊 Voix proactive ON : l\'IA vous parlera directement sur les alertes !' : '🔇 Voix proactive coupée (cartes visuelles uniquement)', 'info');
    },
    answerCall: function () {
      var ev = V.activeEvent;
      stopCurrentAudio();
      if ($('faiCompCard')) $('faiCompCard').style.display = 'none';
      V.open = true;
      V.state = 'idle';
      V.subtitleUser = '📞 Appel alerte';
      V.subtitleAi = ev ? ev.text.replace(/\*\*/g, '') : 'Je vous écoute !';
      renderOrb();
      startListening();
    },
    speakEvent: function () { if (V.activeEvent) speakBrowserFallback(V.activeEvent.text.replace(/\*\*/g, '')); },
    askAboutEvent: function () {
      var ev = V.activeEvent;
      stopCurrentAudio();
      if ($('faiCompCard')) $('faiCompCard').style.display = 'none';
      if (ev && window.FleetAIChat && FleetAIChat.openWithPrompt) FleetAIChat.openWithPrompt(ev.prompt || ev.text);
    },
    openHazardModal: openHazardModal,
    submitHazard: submitHazard
  };

  setTimeout(pollCompanion, 18000);
  setInterval(pollCompanion, 45000);
})();
