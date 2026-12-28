/* ═══════════════════════════════════════════════════════════════════════
 * superuser-gate-ui.js — Settings Superuser Email Lock (OTP Only)
 * + App Access Password Manager + Gemini AI Configuration Panel
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STORAGE_KEY = 'fleetSuperuserToken';
  var SUPERUSER_EMAIL = 'chikhaoui.abderrahime07@gmail.com';
  var S = {
    unlocked: false,
    expiresAt: 0,
    otpSent: false,
    otpExpiresAt: 0,
    sending: false,
    verifying: false,
    meta: {}
  };

  function $(id) { return document.getElementById(id); }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function getAccessCode() { return localStorage.getItem('fleetAccessCode') || ''; }
  function getSuToken() { return sessionStorage.getItem(STORAGE_KEY) || ''; }
  function setSuToken(tok) {
    if (tok) sessionStorage.setItem(STORAGE_KEY, tok);
    else sessionStorage.removeItem(STORAGE_KEY);
  }
  function baseUrl() {
    return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || '';
  }

  // Transparently attach x-superuser-token to protected API routes
  var _origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var isProtected = /\/api\/(settings|superuser|email-alerts|keys|audit|ai\/actions)/i.test(url);
      if (isProtected) {
        var tok = getSuToken();
        if (tok) {
          init = init ? Object.assign({}, init) : {};
          if (init.headers instanceof Headers) {
            if (!init.headers.has('x-superuser-token')) init.headers.set('x-superuser-token', tok);
          } else {
            init.headers = Object.assign({}, init.headers || {}, { 'x-superuser-token': tok });
          }
        }
      }
    } catch (_) {}
    return _origFetch(input, init).then(function (resp) {
      if (resp && resp.status === 403) {
        var urlStr = typeof input === 'string' ? input : (input && input.url) || '';
        if (/\/api\/(settings|superuser|email-alerts|keys|audit)/i.test(urlStr) && !/verify-code/i.test(urlStr)) {
          resp.clone().json().then(function (j) {
            if (j && j.code === 'SUPERUSER_REQUIRED') {
              S.unlocked = false;
              setSuToken('');
              renderLockState();
              toast('🔒 Paramètres verrouillés : validation email Superuser requise.', 'warning');
            }
          }).catch(function () {});
        }
      }
      return resp;
    });
  };

  async function api(path, method, body) {
    var headers = { 'Content-Type': 'application/json' };
    var ac = getAccessCode(); if (ac) headers['x-access-code'] = ac;
    var su = getSuToken(); if (su) headers['x-superuser-token'] = su;
    var res = await _origFetch(baseUrl() + path, {
      method: method || 'GET',
      headers: headers,
      body: body ? JSON.stringify(body) : undefined
    });
    var j = {};
    try { j = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
    return j;
  }

  function injectCss() {
    if ($('suGateCss')) return;
    var st = document.createElement('style');
    st.id = 'suGateCss';
    st.textContent = [
      '#suLockOverlay{max-width:520px;margin:34px auto;background:var(--bg-surface,#131c2e);border:1px solid rgba(56,189,248,.35);border-radius:20px;padding:30px 26px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.35)}',
      '.su-shield{width:68px;height:68px;margin:0 auto 16px;border-radius:18px;background:linear-gradient(135deg,#0284c7,#4f46e5);display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff;box-shadow:0 12px 28px rgba(2,132,199,.38)}',
      '.su-email-pill{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);color:#38bdf8;font-size:12.5px;font-weight:700;margin:10px 0 18px}',
      '.su-otp-input{width:230px;max-width:100%;font-size:26px;font-weight:900;letter-spacing:8px;text-align:center;padding:12px 14px;border-radius:12px;border:2px solid rgba(56,189,248,.45);background:var(--bg-deep,#0a101d);color:var(--text-primary,#f8fafc);font-family:monospace;outline:none;margin:10px auto 14px;display:block}',
      '.su-otp-input:focus{border-color:#38bdf8;box-shadow:0 0 0 4px rgba(56,189,248,.16)}',
      '.su-btn{padding:11px 20px;border-radius:11px;border:none;font-weight:800;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:.16s;font-family:inherit}',
      '.su-btn-pri{background:linear-gradient(135deg,#0284c7,#4f46e5);color:#fff;box-shadow:0 6px 18px rgba(2,132,199,.32)}',
      '.su-btn-pri:hover{transform:translateY(-1px);filter:brightness(1.08)}',
      '.su-btn-ok{background:linear-gradient(135deg,#10b981,#059669);color:#fff;box-shadow:0 6px 18px rgba(16,185,129,.3)}',
      '.su-btn-ghost{background:var(--bg-elevated,rgba(255,255,255,.06));color:var(--text-primary,#e2e8f0);border:1px solid var(--border,rgba(255,255,255,.12))}',
      '.su-btn:disabled{opacity:.55;cursor:not-allowed;transform:none}',
      '.su-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;border-radius:14px;background:linear-gradient(90deg,rgba(16,185,129,.14),rgba(56,189,248,.1));border:1px solid rgba(16,185,129,.35);margin-bottom:14px}',
      '.su-sec-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:14px;margin-bottom:16px}',
      '.su-sec-card{background:var(--bg-surface,#131c2e);border:1px solid var(--border,rgba(255,255,255,.12));border-radius:14px;padding:16px 18px}',
      '.su-sec-card h4{margin:0 0 6px;font-size:14px;font-weight:800;display:flex;align-items:center;gap:8px;color:var(--text-primary)}',
      '.su-field-row{display:flex;gap:8px;align-items:center;margin-top:10px}',
      '.su-input{flex:1;padding:9px 12px;border-radius:9px;border:1px solid var(--border,rgba(255,255,255,.15));background:var(--bg-deep,#0b1220);color:var(--text-primary);font-size:13px;outline:none;font-family:inherit}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureWrappers() {
    var tab = $('settings');
    if (!tab) return null;
    var inner = tab.querySelector('.controls-section');
    if (!inner) return null;
    if (!$('suSettingsContentWrap')) {
      var wrap = document.createElement('div');
      wrap.id = 'suSettingsContentWrap';
      while (tab.firstChild) wrap.appendChild(tab.firstChild);
      var lockHost = document.createElement('div');
      lockHost.id = 'suLockHost';
      tab.appendChild(lockHost);
      tab.appendChild(wrap);
    }
    return { tab: tab, lockHost: $('suLockHost'), contentWrap: $('suSettingsContentWrap') };
  }

  function fmtRemaining(ms) {
    var sec = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    return h > 0 ? (h + 'h ' + String(m).padStart(2, '0') + 'm') : (m + ' min');
  }

  function renderLockState() {
    injectCss();
    var w = ensureWrappers();
    if (!w) return;

    if (!S.unlocked) {
      w.contentWrap.style.display = 'none';
      w.lockHost.style.display = 'block';
      w.lockHost.innerHTML =
        '<div id="suLockOverlay">' +
          '<div class="su-shield"><i class="fa-solid fa-user-shield"></i></div>' +
          '<h2 style="margin:0 0 6px;font-size:20px;font-weight:900;color:var(--text-primary)">Paramètres Verrouillés (Superuser)</h2>' +
          '<p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.55">' +
            'L\'accès et la modification des paramètres système nécessitent une validation par code unique envoyé exclusivement à l\'adresse administrateur :' +
          '</p>' +
          '<div class="su-email-pill"><i class="fa-solid fa-envelope-circle-check"></i> ' + SUPERUSER_EMAIL + '</div>' +
          '<div id="suStepRequest">' +
            '<button id="suBtnSendOtp" class="su-btn su-btn-pri" style="width:100%" onclick="SuperuserGate.requestCode()"' + (S.sending ? ' disabled' : '') + '>' +
              '<i class="fa-solid ' + (S.sending ? 'fa-spinner fa-spin' : 'fa-paper-plane') + '"></i> ' +
              (S.otpSent ? 'Renvoyer un nouveau code par Email' : 'Envoyer le code de validation par Email') +
            '</button>' +
          '</div>' +
          (S.otpSent
            ? '<div id="suStepVerify" style="margin-top:18px;padding-top:18px;border-top:1px solid var(--border,rgba(255,255,255,.1))">' +
                '<div style="font-size:12.5px;color:#34d399;font-weight:700;margin-bottom:6px"><i class="fa-solid fa-circle-check"></i> Code à 6 chiffres envoyé à ' + SUPERUSER_EMAIL + '</div>' +
                '<input id="suOtpInput" class="su-otp-input" type="text" inputmode="numeric" maxlength="6" placeholder="••••••" onkeydown="if(event.key===\'Enter\')SuperuserGate.verifyCode()">' +
                '<button id="suBtnVerify" class="su-btn su-btn-ok" style="width:100%" onclick="SuperuserGate.verifyCode()"' + (S.verifying ? ' disabled' : '') + '>' +
                  '<i class="fa-solid ' + (S.verifying ? 'fa-spinner fa-spin' : 'fa-unlock-keyhole') + '"></i> Déverrouiller les Paramètres' +
                '</button>' +
              '</div>'
            : '') +
          '<div id="suLockErr" style="display:none;margin-top:14px;padding:10px 12px;border-radius:10px;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.4);color:#f87171;font-size:12.5px;font-weight:700"></div>' +
        '</div>';
      if (S.otpSent) {
        setTimeout(function () { var inp = $('suOtpInput'); if (inp) inp.focus(); }, 60);
      }
      return;
    }

    w.lockHost.style.display = 'none';
    w.contentWrap.style.display = 'block';
    mountAdminSecurityPanels();
  }

  function mountAdminSecurityPanels() {
    var ctrl = document.querySelector('#suSettingsContentWrap .controls-section');
    if (!ctrl) return;
    var host = $('suUnlockedAdminPanel');
    if (!host) {
      host = document.createElement('div');
      host.id = 'suUnlockedAdminPanel';
      var heading = ctrl.querySelector('h2');
      if (heading && heading.nextSibling) ctrl.insertBefore(host, heading.nextSibling);
      else ctrl.prepend(host);
    }

    var remText = S.expiresAt ? fmtRemaining(S.expiresAt - Date.now()) : '4h';
    host.innerHTML =
      '<div class="su-banner">' +
        '<div style="display:flex;align-items:center;gap:10px">' +
          '<span style="width:34px;height:34px;border-radius:10px;background:#10b981;color:#fff;display:inline-flex;align-items:center;justify-content:center"><i class="fa-solid fa-shield-check"></i></span>' +
          '<div>' +
            '<div style="font-size:13px;font-weight:800;color:#34d399">Session Superuser Active — Paramètres Déverrouillés</div>' +
            '<div style="font-size:11px;color:var(--text-muted)">Validé par ' + SUPERUSER_EMAIL + ' · Expire dans <b id="suRemTime">' + remText + '</b></div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="su-btn su-btn-ghost" style="padding:7px 14px;font-size:12px" onclick="SuperuserGate.lockNow()"><i class="fa-solid fa-lock"></i> Verrouiller Maintenant</button>' +
      '</div>' +
      '<div class="su-sec-grid">' +
        '<div class="su-sec-card" style="border-color:rgba(56,189,248,.35)">' +
          '<h4><i class="fa-solid fa-key" style="color:#38bdf8"></i> Mot de Passe Accès Application</h4>' +
          '<div style="font-size:11.5px;color:var(--text-muted);line-height:1.45">Définit le mot de passe demandé sur l\'écran de connexion (Login Gate). Modifiable à tout moment.</div>' +
          '<div id="suAppPassStatus" style="font-size:11px;margin-top:6px;color:#94a3b8">Chargement…</div>' +
          '<div class="su-field-row">' +
            '<input id="suNewAppPass" class="su-input" type="password" placeholder="Nouveau mot de passe accès app…">' +
            '<button type="button" class="su-btn su-btn-ghost" style="padding:9px 11px" onclick="SuperuserGate.toggleVis(\'suNewAppPass\',this)" title="Afficher/Masquer"><i class="fa-solid fa-eye"></i></button>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;margin-top:10px">' +
            '<button type="button" class="su-btn su-btn-pri" style="padding:8px 16px;font-size:12px" onclick="SuperuserGate.saveAppPassword()"><i class="fa-solid fa-floppy-disk"></i> Mettre à jour le Mot de Passe</button>' +
          '</div>' +
        '</div>' +
        '<div class="su-sec-card" style="border-color:rgba(168,85,247,.35)">' +
          '<h4><i class="fa-solid fa-robot" style="color:#a855f7"></i> Pool Illimité Clés API Gemini (Auto-Rotation)</h4>' +
          '<div style="font-size:11.5px;color:var(--text-muted);line-height:1.45">Ajoutez autant de comptes Google Gemini gratuits/Pro que vous voulez (1 clé par ligne, format optionnel <code>Compte 1: AIzaSy…</code>). Rotation automatique + bascule anti-429.</div>' +
          '<div id="suAiStatus" style="font-size:11px;margin-top:6px;color:#94a3b8">Chargement…</div>' +
          '<textarea id="suGeminiBulk" class="su-input" rows="3" style="width:100%;box-sizing:border-box;margin-top:8px;font-family:monospace;font-size:11.5px;resize:vertical" placeholder="Compte 4: AQ.Ab8...\nCompte 5: AIzaSy...\n(1 clé par ligne — supporte Vertex AQ. &amp; AI Studio AIza)"></textarea>' +
          '<div class="su-field-row" style="flex-wrap:wrap">' +
            '<select id="suGeminiModel" class="su-input" style="min-width:190px">' +
              '<option value="gemini-3.5-flash">⚡ Gemini 3.5 Flash (Recommandé — Gratuit &amp; Puissant)</option>' +
              '<option value="gemini-3.5-flash-lite">💨 Gemini 3.5 Flash-Lite (Quota Max Gratuit)</option>' +
              '<option value="gemini-flash-latest">🔄 Gemini Flash Latest (Auto-MAJ)</option>' +
              '<option value="gemini-3-flash-preview">🚀 Gemini 3 Flash Preview</option>' +
              '<option value="gemini-3.1-flash-lite">💎 Gemini 3.1 Flash-Lite</option>' +
              '<option value="gemini-3.1-pro-preview">🧠 Gemini 3.1 Pro (Billing / Quota limité)</option>' +
            '</select>' +
            '<button type="button" class="su-btn su-btn-ok" style="padding:9px 13px;font-size:11.5px;white-space:nowrap" onclick="SuperuserGate.saveAiConfig()"><i class="fa-solid fa-plus"></i> Ajouter / Sauver</button>' +
            '<button type="button" id="suTestPoolBtn" class="su-btn su-btn-ghost" style="padding:9px 12px;font-size:11.5px;white-space:nowrap" onclick="SuperuserGate.testAiPool()"><i class="fa-solid fa-bolt" style="color:#f59e0b"></i> Tester Pool</button>' +
          '</div>' +
          '<label style="display:flex;align-items:center;gap:7px;margin-top:8px;font-size:11.5px;color:var(--text-secondary);cursor:pointer">' +
            '<input id="suAiFallback" type="checkbox" checked style="accent-color:#a855f7"> Auto-fallback vers Flash si le modèle principal est saturé' +
          '</label>' +
          '<div id="suAiKeyList" style="margin-top:10px;display:flex;flex-direction:column;gap:5px;max-height:175px;overflow-y:auto"></div>' +
        '</div>' +
      '</div>';

    loadProtectedConfigs();
  }

  async function loadProtectedConfigs() {
    try {
      var p = await api('/api/superuser/access-password');
      var el = $('suAppPassStatus');
      if (el) {
        el.innerHTML = p.hasCustomAppPassword
          ? '<span style="color:#34d399;font-weight:700"><i class="fa-solid fa-circle-check"></i> Mot de passe personnalisé actif</span>' + (p.updatedAt ? ' · MAJ ' + new Date(p.updatedAt).toLocaleString('fr-FR') : '')
          : '<span style="color:#f59e0b;font-weight:700"><i class="fa-solid fa-triangle-exclamation"></i> Mot de passe par défaut actif — définissez le vôtre ci-dessous</span>';
      }
      if (p.currentPassword && $('suNewAppPass')) $('suNewAppPass').value = p.currentPassword;
    } catch (_) {}

    try {
      var ai = await api('/api/superuser/ai-config');
      var ael = $('suAiStatus');
      var listEl = $('suAiKeyList');
      if (ael) {
        ael.innerHTML = ai.hasKey
          ? '<span style="color:#34d399;font-weight:800"><i class="fa-solid fa-circle-check"></i> Pool Actif : ' + (ai.enabledKeys || 0) + ' / ' + (ai.totalKeys || 0) + ' clé(s)</span> · Modèle : <b>' + ai.model + '</b>'
          : '<span style="color:#f59e0b;font-weight:700"><i class="fa-solid fa-circle-info"></i> Aucune clé enregistrée — collez vos clés AIzaSy… ci-dessous (illimité)</span>';
      }
      if (ai.model && $('suGeminiModel')) $('suGeminiModel').value = ai.model;
      if ($('suAiFallback')) $('suAiFallback').checked = ai.autoFallback !== false;
      if (listEl) {
        var keys = Array.isArray(ai.keys) ? ai.keys : [];
        listEl.innerHTML = keys.map(function (k) {
          var dot = k.lastStatus === 'invalid' ? '🔴' : (k.lastStatus === 'cooldown' ? '⏳' : (k.enabled ? '🟢' : '⏸'));
          return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid var(--border);font-size:11px">' +
            '<div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + dot + ' <b>' + k.label + '</b> <code style="color:#94a3b8">' + k.maskedKey + '</code>' +
              (k.totalCalls ? ' <span style="color:#38bdf8">(' + k.totalCalls + ' req)</span>' : '') + '</div>' +
            '<div style="display:flex;gap:4px;flex-shrink:0">' +
              '<button type="button" class="su-btn su-btn-ghost" style="padding:3px 7px;font-size:10px" onclick="SuperuserGate.toggleAiKey(\'' + k.id + '\')">' + (k.enabled ? 'Pause' : 'Activer') + '</button>' +
              '<button type="button" class="su-btn su-btn-ghost" style="padding:3px 7px;font-size:10px;color:#f87171" onclick="SuperuserGate.deleteAiKey(\'' + k.id + '\')"><i class="fa-solid fa-trash"></i></button>' +
            '</div></div>';
        }).join('');
      }
    } catch (_) {}
  }

  function showLockErr(msg) {
    var e = $('suLockErr');
    if (e) { e.style.display = 'block'; e.textContent = msg; }
    toast(msg, 'error');
  }

  async function requestCode() {
    if (S.sending) return;
    S.sending = true;
    renderLockState();
    try {
      await api('/api/superuser/request-code', 'POST', {});
      S.otpSent = true;
      S.otpExpiresAt = Date.now() + 600000;
      toast('📧 Code de validation envoyé à ' + SUPERUSER_EMAIL, 'success');
    } catch (e) {
      S.sending = false;
      renderLockState();
      showLockErr(e.message);
      return;
    }
    S.sending = false;
    renderLockState();
  }

  async function verifyCode() {
    var inp = $('suOtpInput');
    var code = inp ? inp.value.trim() : '';
    if (!/^\d{6}$/.test(code)) { showLockErr('Veuillez saisir les 6 chiffres reçus par email.'); return; }
    S.verifying = true;
    renderLockState();
    try {
      var res = await api('/api/superuser/verify-code', 'POST', { code: code });
      setSuToken(res.token);
      S.unlocked = true;
      S.expiresAt = res.expiresAt || (Date.now() + 4 * 3600000);
      S.otpSent = false;
      toast('🔓 Paramètres déverrouillés (session 4h).', 'success');
    } catch (e) {
      S.verifying = false;
      renderLockState();
      showLockErr(e.message);
      return;
    }
    S.verifying = false;
    renderLockState();
  }

  async function lockNow() {
    try { await api('/api/superuser/logout', 'POST', {}); } catch (_) {}
    setSuToken('');
    S.unlocked = false;
    S.otpSent = false;
    renderLockState();
    toast('🔒 Paramètres verrouillés.', 'info');
  }

  async function saveAppPassword() {
    var inp = $('suNewAppPass');
    var pw = inp ? inp.value.trim() : '';
    if (pw.length < 4) { toast('Le mot de passe doit contenir au moins 4 caractères.', 'warning'); return; }
    try {
      await api('/api/superuser/access-password', 'POST', { password: pw });
      localStorage.setItem('fleetAccessCode', pw);
      if (window.ui) window.ui.currentCode = pw;
      toast('✅ Mot de passe accès application mis à jour !', 'success');
      loadProtectedConfigs();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function saveAiConfig() {
    var bulk = $('suGeminiBulk') ? $('suGeminiBulk').value.trim() : '';
    var model = $('suGeminiModel') ? $('suGeminiModel').value : 'gemini-3.5-flash';
    var autoFallback = $('suAiFallback') ? $('suAiFallback').checked : true;
    try {
      var res = await api('/api/superuser/ai-config', 'POST', { bulkKeys: bulk || undefined, model: model, autoFallback: autoFallback });
      if ($('suGeminiBulk')) $('suGeminiBulk').value = '';
      toast('✅ Pool Gemini enregistré (' + (res.enabledKeys || 0) + ' clé(s) active(s)) !', 'success');
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function toggleAiKey(id) {
    try {
      await api('/api/superuser/ai-config', 'POST', { toggleId: id });
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function deleteAiKey(id) {
    if (!window.confirm('Supprimer cette clé API du pool ?')) return;
    try {
      await api('/api/superuser/ai-config', 'POST', { deleteId: id });
      toast('🗑️ Clé retirée du pool.', 'info');
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function testAiPool() {
    var btn = $('suTestPoolBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Test…'; }
    try {
      var r = await api('/api/superuser/ai-test', 'POST', {});
      toast('⚡ Test Pool : ' + r.okCount + '/' + r.tested + ' clé(s) opérationnelle(s) !', r.okCount > 0 ? 'success' : 'warning');
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-bolt" style="color:#f59e0b"></i> Tester Pool'; }
  }

  function toggleVis(inputId, btn) {
    var el = $(inputId);
    if (!el) return;
    var show = el.type === 'password';
    el.type = show ? 'text' : 'password';
    if (btn) btn.innerHTML = show ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
  }

  async function checkStatus() {
    try {
      var res = await api('/api/superuser/status');
      S.unlocked = !!res.unlocked;
      S.expiresAt = res.expiresAt || 0;
      S.meta = res;
      if (!S.unlocked) setSuToken('');
    } catch (_) {
      S.unlocked = false;
    }
    renderLockState();
  }

  function enhanceLoginGate() {
    var inp = $('accessCodeInput');
    if (!inp || $('loginPassToggleBtn')) return;
    inp.placeholder = 'Mot de passe accès application…';
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;margin-bottom:15px;';
    inp.parentNode.insertBefore(wrap, inp);
    inp.style.marginBottom = '0';
    inp.style.paddingRight = '42px';
    wrap.appendChild(inp);
    var eye = document.createElement('button');
    eye.id = 'loginPassToggleBtn';
    eye.type = 'button';
    eye.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;color:#94a3b8;cursor:pointer;padding:6px;font-size:15px;';
    eye.innerHTML = '<i class="fa-solid fa-eye"></i>';
    eye.onclick = function () { toggleVis('accessCodeInput', eye); };
    wrap.appendChild(eye);
  }

  function init() {
    enhanceLoginGate();
    renderLockState();
    checkStatus();
    setInterval(function () {
      if (S.unlocked && S.expiresAt) {
        if (Date.now() >= S.expiresAt) {
          S.unlocked = false;
          setSuToken('');
          renderLockState();
        } else {
          var el = $('suRemTime');
          if (el) el.textContent = fmtRemaining(S.expiresAt - Date.now());
        }
      }
    }, 30000);
  }

  window.SuperuserGate = {
    requestCode: requestCode,
    verifyCode: verifyCode,
    lockNow: lockNow,
    saveAppPassword: saveAppPassword,
    saveAiConfig: saveAiConfig,
    toggleAiKey: toggleAiKey,
    deleteAiKey: deleteAiKey,
    testAiPool: testAiPool,
    toggleVis: toggleVis,
    checkStatus: checkStatus,
    isUnlocked: function () { return S.unlocked; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else setTimeout(init, 150);
})();
