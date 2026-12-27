/* ═══════════════════════════════════════════════════════════════════════
 * notif-onboard-ui.js — Elegant First-Startup Notification & Email Wizard
 * - Clear grouped toggle cards explaining Screen (Popup) vs Email (24h/24)
 * - Direct email subscription wired to POST /api/email-alerts/subscribe
 * - Quick presets (Essentiel / Tout / Aucun), Sound Tester & Browser Push
 * - Works seamlessly on Light (default) & Dark themes
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var ONBOARD_KEY = 'fleet_notif_onboarded_v2';
  var PREFS_KEY = 'fleet_notif_prefs';
  var SOUND_KEY = 'fleet_notif_sound';
  var EMAIL_KEY = 'fleet_user_email';
  var LABEL_KEY = 'fleet_user_label';
  var EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var GROUPS = [
    {
      title: '🚨 Sécurité & Conduite',
      color: '#dc2626',
      items: [
        { key: 'speeding', emailEv: ['speed'], label: 'Excès de vitesse', desc: 'Alerte immédiate lorsqu\'un camion dépasse la limite autorisée.', both: true, rec: true },
        { key: 'route_deviation', emailEv: [], label: 'Déviation d\'itinéraire', desc: 'Prévient si un camion sort de son trajet prévu.', both: false, rec: true },
        { key: 'immobilisation', emailEv: [], label: 'Arrêt / Immobilisation prolongée', desc: 'Signale un camion arrêté trop longtemps hors zone prévue.', both: false, rec: false }
      ]
    },
    {
      title: '⛽ Carburant & Anti-Vol',
      color: '#d97706',
      items: [
        { key: 'fuel_low', emailEv: [], label: 'Carburant bas ou critique', desc: 'Avertit quand le réservoir descend sous le seuil d\'alerte.', both: false, rec: true },
        { key: 'fuel_refill', emailEv: [], label: 'Remplissage détecté', desc: 'Informe à chaque plein gasoil détecté automatiquement.', both: false, rec: true },
        { key: 'fuel_suspect', emailEv: [], label: 'Anomalie / Chute suspecte', desc: 'Alerte en cas de baisse rapide anormale ou vol potentiel.', both: false, rec: true }
      ]
    },
    {
      title: '🛢️ Vidanges & Ateliers',
      color: '#1e3a8a',
      items: [
        { key: 'vidange_due', emailEv: ['vidange_due'], label: 'Vidange due ou en retard', desc: 'Rappelle les camions proches ou au-delà de l\'échéance km.', both: true, rec: true },
        { key: 'maintenance_gps', emailEv: ['zone_maint_enter', 'zone_maint_exit', 'maint_auto_logged'], label: 'Entrée / Sortie Atelier GPS', desc: 'Prévient dès qu\'un camion entre ou sort d\'un garage/atelier.', both: true, rec: true },
        { key: 'atelier_late', emailEv: [], label: 'Atelier Biskra (bons en retard)', desc: 'Signale les bons de réparation ouverts depuis trop longtemps.', both: false, rec: true },
        { key: 'maintenance_due', emailEv: [], label: 'Maintenance planifiée', desc: 'Rappel des entretiens programmés à venir.', both: false, rec: false }
      ]
    },
    {
      title: '📋 Zones, Documents & Système',
      color: '#059669',
      items: [
        { key: 'doc_expiring', emailEv: [], label: 'Documents à renouveler', desc: 'Alerte avant l\'expiration (assurance, visite technique, etc.).', both: false, rec: true },
        { key: 'geofence', emailEv: ['zone_other_enter', 'zone_other_exit'], label: 'Entrée / Sortie Zones (Clients / Base)', desc: 'Suit l\'arrivée et le départ sur vos sites clients et base principale.', both: true, rec: false },
        { key: 'info', emailEv: [], label: 'Messages système', desc: 'Informations générales et confirmations d\'opérations.', both: false, rec: true }
      ]
    }
  ];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }

  function injectCss() {
    if ($('nobCss')) return;
    var st = document.createElement('style');
    st.id = 'nobCss';
    st.textContent = [
      '#notifOnboardModal{--nob-bg:#ffffff;--nob-surf:#f8fafc;--nob-bd:#e2e8f0;--nob-tx:#0f172a;--nob-mu:#64748b;--nob-card:#ffffff;--nob-hov:#f1f5f9}',
      ':root:not([data-theme="light"]) #notifOnboardModal{--nob-bg:#0f172a;--nob-surf:#131c2e;--nob-bd:rgba(255,255,255,.12);--nob-tx:#f8fafc;--nob-mu:#94a3b8;--nob-card:#1a2438;--nob-hov:#222f47}',
      '#notifOnboardModal{position:fixed;inset:0;z-index:999999;background:rgba(15,23,42,.52);backdrop-filter:blur(8px);display:none;align-items:center;justify-content:center;padding:16px;font-family:inherit}',
      '.nob-box{background:var(--nob-bg);color:var(--nob-tx);border:1px solid var(--nob-bd);border-radius:22px;width:100%;max-width:720px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 28px 80px rgba(15,23,42,.32);animation:nobIn .25s ease}',
      '@keyframes nobIn{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}',
      '.nob-head{padding:20px 24px;background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 58%,#0284c7 100%);color:#fff;display:flex;align-items:flex-start;justify-content:space-between;gap:14px}',
      '.nob-head h2{margin:0;font-size:19px;font-weight:900;color:#fff;letter-spacing:-.2px}',
      '.nob-head p{margin:4px 0 0;font-size:12.5px;color:rgba(255,255,255,.86);line-height:1.45}',
      '.nob-x{width:32px;height:32px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.12);color:#fff;font-size:16px;cursor:pointer;flex-shrink:0}',
      '.nob-body{padding:18px 22px;overflow-y:auto;display:flex;flex-direction:column;gap:15px;background:var(--nob-surf)}',
      '.nob-channels{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '@media(max-width:560px){.nob-channels,.nob-grid{grid-template-columns:1fr!important}}',
      '.nob-ch{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:var(--nob-card);border:1px solid var(--nob-bd);font-size:11.5px}',
      '.nob-ch-ic{width:34px;height:34px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-size:15px;flex-shrink:0}',
      '.nob-mail-card{background:var(--nob-card);border:1.5px solid rgba(2,132,199,.38);border-radius:15px;padding:14px 16px;box-shadow:0 4px 14px rgba(2,132,199,.07)}',
      '.nob-mail-grid{display:grid;grid-template-columns:1.5fr 1fr;gap:9px;margin-top:9px}',
      '@media(max-width:560px){.nob-mail-grid{grid-template-columns:1fr}}',
      '.nob-inp{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1.5px solid var(--nob-bd);background:var(--nob-surf);color:var(--nob-tx);font-size:13px;outline:none;font-family:inherit;transition:border-color .15s}',
      '.nob-inp:focus{border-color:#0284c7;background:var(--nob-card)}',
      '.nob-presets{display:flex;gap:7px;flex-wrap:wrap;align-items:center;justify-content:space-between}',
      '.nob-pbtn{padding:6px 12px;border-radius:999px;border:1px solid var(--nob-bd);background:var(--nob-card);color:var(--nob-tx);font-size:11.5px;font-weight:700;cursor:pointer;transition:.14s}',
      '.nob-pbtn:hover{border-color:#0284c7;color:#0284c7}',
      '.nob-pbtn.rec{border-color:rgba(2,132,199,.45);background:rgba(2,132,199,.08);color:#0284c7}',
      '.nob-grp-t{font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.45px;margin:2px 0 7px;display:flex;align-items:center;gap:6px}',
      '.nob-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
      '.nob-item{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:11px 12px;border-radius:12px;background:var(--nob-card);border:1.5px solid var(--nob-bd);cursor:pointer;transition:.15s;user-select:none}',
      '.nob-item:hover{background:var(--nob-hov);border-color:rgba(2,132,199,.4)}',
      '.nob-item.on{border-color:rgba(2,132,199,.5);background:rgba(2,132,199,.045)}',
      '.nob-tag{display:inline-flex;align-items:center;gap:3px;font-size:9.5px;font-weight:800;padding:1.5px 6px;border-radius:999px;margin-top:5px}',
      '.nob-tag.scr{background:rgba(100,116,139,.12);color:var(--nob-mu)}',
      '.nob-tag.both{background:rgba(2,132,199,.12);color:#0284c7}',
      '.nob-sw{position:relative;width:38px;height:21px;flex-shrink:0;margin-top:2px}',
      '.nob-sw input{opacity:0;width:0;height:0;position:absolute}',
      '.nob-sl{position:absolute;inset:0;border-radius:999px;background:#cbd5e1;transition:.2s}',
      '.nob-sl:before{content:"";position:absolute;width:15px;height:15px;left:3px;top:3px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:.2s}',
      '.nob-sw input:checked+.nob-sl{background:linear-gradient(135deg,#0284c7,#1d4ed8)}',
      '.nob-sw input:checked+.nob-sl:before{transform:translateX(17px)}',
      '.nob-util{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;padding:11px 14px;border-radius:12px;background:var(--nob-card);border:1px solid var(--nob-bd)}',
      '.nob-foot{padding:14px 22px;background:var(--nob-bg);border-top:1px solid var(--nob-bd);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}',
      '.nob-btn-pri{padding:10px 22px;border:none;border-radius:11px;background:linear-gradient(135deg,#0284c7,#1e3a8a);color:#fff;font-size:13.5px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(2,132,199,.32);display:inline-flex;align-items:center;gap:7px}',
      '.nob-btn-pri:hover{filter:brightness(1.06);transform:translateY(-1px)}',
      '.nob-btn-pri[disabled]{opacity:.65;cursor:wait}',
      '.nob-btn-sec{padding:10px 16px;border:1px solid var(--nob-bd);border-radius:11px;background:var(--nob-card);color:var(--nob-mu);font-size:12.5px;font-weight:700;cursor:pointer}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function permBadgeHtml() {
    if (!('Notification' in window)) return '<span style="font-size:11px;color:var(--nob-mu)">Non supporté</span>';
    if (Notification.permission === 'granted') return '<span style="font-size:11px;font-weight:800;color:#059669">✅ Notifications navigateur autorisées</span>';
    if (Notification.permission === 'denied') return '<span style="font-size:11px;font-weight:700;color:#dc2626">⛔ Bloquées dans le navigateur</span>';
    return '<button type="button" class="nob-pbtn rec" onclick="NotifOnboard.askBrowserPerm()">🔔 Autoriser les popups navigateur</button>';
  }

  function render() {
    injectCss();
    var modal = $('notifOnboardModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'notifOnboardModal';
      document.body.appendChild(modal);
    }
    var prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch (_) {}
    var sound = localStorage.getItem(SOUND_KEY) || 'beep';
    var savedEmail = localStorage.getItem(EMAIL_KEY) || '';
    var savedLabel = localStorage.getItem(LABEL_KEY) || '';

    var groupsHtml = GROUPS.map(function (g) {
      var cards = g.items.map(function (it) {
        var val = prefs[it.key];
        var checked = val === undefined ? it.rec : (val !== false && val !== 'disabled');
        return '<label class="nob-item' + (checked ? ' on' : '') + '" data-nob-card="' + it.key + '">' +
          '<div style="min-width:0;flex:1">' +
            '<div style="font-size:12.5px;font-weight:800;color:var(--nob-tx)">' + esc(it.label) + '</div>' +
            '<div style="font-size:11px;color:var(--nob-mu);line-height:1.35;margin-top:2px">' + esc(it.desc) + '</div>' +
            '<span class="nob-tag ' + (it.both ? 'both' : 'scr') + '">' + (it.both ? '🔔 Écran + 📧 Email' : '🔔 Écran uniquement') + '</span>' +
          '</div>' +
          '<span class="nob-sw"><input type="checkbox" data-notif-key="' + it.key + '"' + (checked ? ' checked' : '') + ' onchange="NotifOnboard.onToggle(this)"><span class="nob-sl"></span></span>' +
        '</label>';
      }).join('');
      return '<div><div class="nob-grp-t" style="color:' + g.color + '">' + g.title + '</div><div class="nob-grid">' + cards + '</div></div>';
    }).join('');

    modal.innerHTML =
      '<div class="nob-box">' +
        '<div class="nob-head">' +
          '<div style="display:flex;gap:13px;align-items:flex-start">' +
            '<span style="width:46px;height:46px;border-radius:14px;background:rgba(255,255,255,.16);display:inline-flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">🔔</span>' +
            '<div><h2>Bienvenue — Configurez vos Alertes Flotte</h2>' +
            '<p>Choisissez simplement les alertes utiles pour votre poste. Modifiable à tout moment via l\'icône cloche en haut.</p></div>' +
          '</div>' +
          '<button type="button" class="nob-x" title="Fermer" onclick="skipOnboardPrefs()">✕</button>' +
        '</div>' +
        '<div class="nob-body">' +
          '<div class="nob-channels">' +
            '<div class="nob-ch"><span class="nob-ch-ic" style="background:rgba(14,165,233,.14);color:#0284c7"><i class="fa-solid fa-bell"></i></span><div><b style="display:block">Alertes à l\'écran</b><span style="color:var(--nob-mu)">Popups rapides pendant que l\'application est ouverte.</span></div></div>' +
            '<div class="nob-ch"><span class="nob-ch-ic" style="background:rgba(16,185,129,.14);color:#059669"><i class="fa-solid fa-envelope"></i></span><div><b style="display:block">Alertes par Email (24h/24)</b><span style="color:var(--nob-mu)">Reçues même si l\'application est fermée (badges bleus).</span></div></div>' +
          '</div>' +
          '<div class="nob-mail-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:13px;color:var(--nob-tx)"><i class="fa-solid fa-envelope-circle-check" style="color:#0284c7"></i> Recevoir vos alertes par Email (recommandé)</b>' +
              '<span style="font-size:10.5px;font-weight:700;color:#059669;background:rgba(16,185,129,.12);padding:2px 8px;border-radius:999px">Optionnel</span>' +
            '</div>' +
            '<div class="nob-mail-grid">' +
              '<input id="nobEmail" type="email" class="nob-inp" placeholder="exemple@entreprise.dz" value="' + esc(savedEmail) + '">' +
              '<input id="nobLabel" type="text" class="nob-inp" placeholder="Votre nom ou poste (ex: Chef de parc)" value="' + esc(savedLabel) + '">' +
            '</div>' +
            '<label style="display:flex;align-items:center;gap:7px;margin-top:9px;font-size:11.5px;color:var(--nob-mu);cursor:pointer">' +
              '<input id="nobSendWelcome" type="checkbox" checked style="width:15px;height:15px;accent-color:#0284c7"> M\'envoyer un email de confirmation immédiat pour vérifier la réception' +
            '</label>' +
            '<div id="nobMailMsg" style="font-size:11.5px;margin-top:6px;display:none"></div>' +
          '</div>' +
          '<div class="nob-presets">' +
            '<span style="font-size:11.5px;font-weight:800;color:var(--nob-mu)">SÉLECTION RAPIDE :</span>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="nob-pbtn rec" onclick="NotifOnboard.applyPreset(\'recommended\')">⭐ Essentiel (Recommandé)</button>' +
              '<button type="button" class="nob-pbtn" onclick="NotifOnboard.applyPreset(\'all\')">✅ Tout activer</button>' +
              '<button type="button" class="nob-pbtn" onclick="NotifOnboard.applyPreset(\'none\')">🚫 Aucune</button>' +
            '</div>' +
          '</div>' +
          groupsHtml +
          '<div class="nob-util">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<span style="font-size:12px;font-weight:700"><i class="fa-solid fa-volume-high" style="color:#0284c7"></i> Son :</span>' +
              '<select id="nobSound" class="nob-inp" style="width:auto;padding:5px 10px;font-size:12px" onchange="NotifOnboard.setSound(this.value)">' +
                '<option value="beep"' + (sound === 'beep' ? ' selected' : '') + '>Bip standard</option>' +
                '<option value="chime"' + (sound === 'chime' ? ' selected' : '') + '>Carillon doux</option>' +
                '<option value="pulse"' + (sound === 'pulse' ? ' selected' : '') + '>Impulsion alerte</option>' +
                '<option value="none"' + (sound === 'none' ? ' selected' : '') + '>Muet (silencieux)</option>' +
              '</select>' +
              '<button type="button" class="nob-pbtn" onclick="NotifOnboard.testSound()">🔊 Tester</button>' +
            '</div>' +
            '<div id="nobPermWrap">' + permBadgeHtml() + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="nob-foot">' +
          '<label style="display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:var(--nob-mu);cursor:pointer">' +
            '<input type="checkbox" id="dontShowNotifOnboardAgain" checked style="width:16px;height:16px;accent-color:#0284c7"> Ne plus afficher au démarrage' +
          '</label>' +
          '<div style="display:flex;gap:9px;align-items:center">' +
            '<button type="button" class="nob-btn-sec" onclick="skipOnboardPrefs()">Plus tard</button>' +
            '<button type="button" id="nobSaveBtn" class="nob-btn-pri" onclick="saveOnboardPrefs()"><i class="fa-solid fa-check"></i> Enregistrer &amp; Activer</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    modal.style.display = 'flex';
  }

  function onToggle(cb) {
    var card = cb.closest('[data-nob-card]');
    if (card) card.classList.toggle('on', !!cb.checked);
  }

  function applyPreset(mode) {
    var recMap = {};
    GROUPS.forEach(function (g) { g.items.forEach(function (it) { recMap[it.key] = it.rec; }); });
    document.querySelectorAll('#notifOnboardModal input[data-notif-key]').forEach(function (cb) {
      var k = cb.getAttribute('data-notif-key');
      cb.checked = mode === 'all' ? true : (mode === 'none' ? false : !!recMap[k]);
      onToggle(cb);
    });
  }

  function setSound(v) { localStorage.setItem(SOUND_KEY, v || 'beep'); }
  function testSound() {
    var v = ($('nobSound') && $('nobSound').value) || 'beep';
    localStorage.setItem(SOUND_KEY, v);
    if (v !== 'none' && window.FleetNotifications && typeof window.FleetNotifications.playSound === 'function') {
      window.FleetNotifications.playSound('info');
    }
  }
  async function askBrowserPerm() {
    if (window.FleetNotifications && typeof window.FleetNotifications.requestPermission === 'function') {
      await window.FleetNotifications.requestPermission();
    } else if ('Notification' in window) {
      try { await Notification.requestPermission(); } catch (_) {}
    }
    var w = $('nobPermWrap'); if (w) w.innerHTML = permBadgeHtml();
  }

  async function save() {
    var email = ($('nobEmail') && $('nobEmail').value || '').trim().toLowerCase();
    var label = ($('nobLabel') && $('nobLabel').value || '').trim();
    var sendWelcome = !!($('nobSendWelcome') && $('nobSendWelcome').checked);
    var msgEl = $('nobMailMsg');
    if (msgEl) { msgEl.style.display = 'none'; msgEl.textContent = ''; }

    if (email && !EMAIL_RX.test(email)) {
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.style.color = '#dc2626';
        msgEl.textContent = '⚠️ Veuillez saisir une adresse email valide (ex: nom@entreprise.dz) ou laisser le champ vide.';
      }
      if ($('nobEmail')) $('nobEmail').focus();
      return;
    }

    var prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch (_) {}
    var emailEvents = {
      zone_maint_enter: false, zone_maint_exit: false, maint_auto_logged: false,
      speed: false, vidange_due: false, zone_other_enter: false, zone_other_exit: false
    };
    document.querySelectorAll('#notifOnboardModal input[data-notif-key]').forEach(function (cb) {
      var k = cb.getAttribute('data-notif-key');
      prefs[k] = cb.checked ? 'popup' : false;
    });
    GROUPS.forEach(function (g) {
      g.items.forEach(function (it) {
        if (prefs[it.key] !== false) {
          it.emailEv.forEach(function (evKey) { emailEvents[evKey] = true; });
        }
      });
    });

    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    if ($('nobSound')) localStorage.setItem(SOUND_KEY, $('nobSound').value);
    var dontShow = !($('dontShowNotifOnboardAgain')) || $('dontShowNotifOnboardAgain').checked;
    if (dontShow) localStorage.setItem(ONBOARD_KEY, 'true');

    var btn = $('nobSaveBtn');
    if (email) {
      localStorage.setItem(EMAIL_KEY, email);
      localStorage.setItem(LABEL_KEY, label);
      if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Activation…'; }
      try {
        var r = await fetch(baseUrl() + '/api/email-alerts/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
          body: JSON.stringify({ email: email, label: label, events: emailEvents, sendWelcome: sendWelcome })
        });
        var j = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        toast(j.testSent ? ('✅ Alertes activées + email de confirmation envoyé à ' + email) : ('✅ Alertes activées pour ' + email), 'success');
      } catch (e) {
        toast('Préférences écran sauvegardées (email en attente : ' + e.message + ')', 'warning');
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> Enregistrer &amp; Activer'; }
      }
    } else {
      toast('✅ Préférences de notifications sauvegardées !', 'success');
    }

    var modal = $('notifOnboardModal');
    if (modal) modal.style.display = 'none';
  }

  function skip() {
    var dontShow = $('dontShowNotifOnboardAgain') && $('dontShowNotifOnboardAgain').checked;
    if (dontShow) localStorage.setItem(ONBOARD_KEY, 'true');
    var modal = $('notifOnboardModal');
    if (modal) modal.style.display = 'none';
  }

  window.NotifOnboard = { render: render, onToggle: onToggle, applyPreset: applyPreset, setSound: setSound, testSound: testSound, askBrowserPerm: askBrowserPerm, save: save, skip: skip };
  window.showNotifOnboard = render;
  window.saveOnboardPrefs = save;
  window.skipOnboardPrefs = skip;

  // Auto-open on first visit AFTER login overlay is dismissed so it's never hidden behind login
  function tryAutoShow() {
    if (localStorage.getItem(ONBOARD_KEY)) return;
    var ov = $('loginOverlay');
    if (ov && ov.style.display !== 'none' && window.getComputedStyle(ov).display !== 'none') {
      setTimeout(tryAutoShow, 1200);
      return;
    }
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(tryAutoShow, 1600); });
  else setTimeout(tryAutoShow, 1600);
})();
