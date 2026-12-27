/* ═══════════════════════════════════════════════════════════════════════
 * vidange-smart-ui.js — Reworked 3-Layer Vidange GPS Deep Scanner,
 * Missed/Offline GPS Truck Audit, Batch Multi-Truck Manual Declaration,
 * Quick Manual Odometer Override & Excel Pro Export.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var DS = {
    lastScan: null,
    tab: 'visits',   // open | visits | missed | audit
    search: '',
    activeJobId: null,
    pollTimer: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString('fr-FR'); }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }

  async function api(path, method, body) {
    var r = await fetch(baseUrl() + path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
      body: body ? JSON.stringify(body) : undefined
    });
    var j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }

  function closeWide() { stopDeepScanPoll(); var e = $('vcWideOv'); if (e) e.remove(); }
  function openWide(html, maxW) {
    closeWide();
    var ov = document.createElement('div');
    ov.id = 'vcWideOv';
    ov.className = 'vc-ov';
    ov.onclick = function (e) { if (e.target === ov) closeWide(); };
    ov.innerHTML = '<div class="vc-dlg" style="max-width:' + (maxW || 980) + 'px;padding:22px 24px">' + html + '</div>';
    document.body.appendChild(ov);
  }

  // ─────────────── 1. QUICK MANUAL ODOMETER FIX ───────────────
  function openQuickOdo(devId) {
    var vc = window.VidangeCenter;
    var entries = vc && vc.allEntries ? vc.allEntries() : [];
    var e = entries.find(function (x) { return String(x.id) === String(devId); });
    if (!e) return;
    openWide(
      '<h3 style="margin:0 0 6px;font-size:17px"><i class="fa-solid fa-gauge-high" style="color:#38bdf8"></i> Corriger / Saisir Compteur Km Manuel — ' + esc(e.name) + '</h3>' +
      '<div style="font-size:12px;color:var(--mu);margin-bottom:12px">Utile si le GPS de ce camion est coupé, absent ou renvoie un odomètre à 0. Le calcul de vidange se mettra à jour immédiatement.</div>' +
      '<label>Nouveau Kilométrage Actuel (km)</label>' +
      '<input id="vcQOdoVal" type="number" min="1" value="' + (e.odo || e.lastKm || '') + '" placeholder="Ex: 148500">' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">' +
        '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">Annuler</button>' +
        '<button type="button" class="vc-btn pri" onclick="VidangeSmart.saveQuickOdo(\'' + esc(e.id) + '\',\'' + esc(e.name) + '\')"><i class="fa-solid fa-check"></i> Enregistrer Compteur</button>' +
      '</div>', 480
    );
  }

  async function saveQuickOdo(devId, name) {
    var km = Math.round(Number($('vcQOdoVal') && $('vcQOdoVal').value) || 0);
    if (km <= 0) { toast('Saisissez un kilométrage valide (> 0).', 'warning'); return; }
    try {
      await api('/api/vidange/quick-odo-override', 'POST', { deviceId: devId, truckName: name, odometer: km });
      closeWide();
      toast('✅ Compteur manuel mis à jour pour ' + name + ' (' + num(km) + ' km).', 'success');
      if (window.ui && ui.loadTruckDbCache) await ui.loadTruckDbCache();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  // ─────────────── 2. BATCH MULTI-TRUCK MANUAL DECLARATION ───────────────
  function openBatchModal() {
    var vc = window.VidangeCenter;
    var entries = (vc && vc.allEntries ? vc.allEntries() : []).slice().sort(function (a, b) { return a.kmRem - b.kmRem; });
    var today = new Date().toISOString().slice(0, 10);
    var locs = ((typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.CUSTOM_LOCATIONS) || []).filter(function (l) { return l.type === 'maintenance'; });
    var defLoc = (locs[0] && locs[0].name) || 'Atelier';

    var rowsHtml = entries.map(function (e) {
      var preChecked = (e.tier === 'overdue' || e.tier === 'alert') ? ' checked' : '';
      var badge = e.tier === 'overdue' ? '<span style="color:#ef4444;font-weight:800">RETARD ' + num(Math.abs(e.kmRem)) + ' km</span>'
        : (e.tier === 'alert' ? '<span style="color:#f97316;font-weight:800">ALERTE (' + num(e.kmRem) + ' km)</span>'
        : (e.gpsStatus !== 'online' ? '<span style="color:#f59e0b;font-weight:700">Hors-GPS</span>' : '<span style="color:#16a34a">OK</span>'));
      return '<tr class="vc-b-row" data-tier="' + e.tier + '" data-nohist="' + (!e.lastKm ? '1' : '0') + '" data-dev="' + esc(e.id) + '" data-name="' + esc(e.name) + '">' +
        '<td style="text-align:center"><input type="checkbox" class="vc-b-chk"' + preChecked + ' onchange="VidangeSmart.updateBatchCount()" style="width:16px!important;height:16px;accent-color:#f59e0b;cursor:pointer"></td>' +
        '<td><b>' + esc(e.name) + '</b><div style="font-size:10px;color:var(--mu)">' + badge + '</div></td>' +
        '<td><input type="number" class="vc-b-km" value="' + (e.odo || e.lastKm || '') + '" placeholder="Km…" style="width:115px!important;padding:6px 8px"></td>' +
        '<td><input type="date" class="vc-b-dt" value="' + today + '" style="width:135px!important;padding:6px 8px"></td>' +
        '<td><input type="text" class="vc-b-loc" value="' + esc(defLoc) + '" list="vcBatchLocs" style="width:165px!important;padding:6px 8px"></td>' +
        '<td><input type="text" class="vc-b-note" placeholder="15W40 + filtres…" style="width:160px!important;padding:6px 8px"></td>' +
      '</tr>';
    }).join('');

    openWide(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">' +
        '<div><h3 style="margin:0;font-size:18px"><i class="fa-solid fa-layer-group" style="color:#10b981"></i> Saisie Rapide en Lot — Vidanges Multi-Camions</h3>' +
        '<div style="font-size:12px;color:var(--mu);margin-top:2px">Déclarez plusieurs vidanges manuellement en 1 seul clic. Idéal pour rattraper les camions non détectés par GPS.</div></div>' +
        '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">✕</button>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:10px 12px;border-radius:11px;background:var(--surf);border:1px solid var(--bd);margin-bottom:10px">' +
        '<span style="font-size:11px;font-weight:800;color:var(--mu)">SÉLECTION RAPIDE :</span>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'overdue\')">🔴 Retards</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'urgent\')">🟠 Retards + Alertes</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'nohist\')">❔ Sans Historique</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'all\')">Tout cocher</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'none\')">Décocher</button>' +
        '<span style="flex:1"></span>' +
        '<input id="vcBatchSearch" type="text" placeholder="Filtrer camion…" oninput="VidangeSmart.filterBatch(this.value)" style="width:160px!important;padding:5px 9px">' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;font-size:11.5px">' +
        '<span style="font-weight:700;color:var(--mu)">Appliquer à tous cochés :</span>' +
        '<input id="vcBGlobDate" type="date" value="' + today + '" style="width:135px!important;padding:5px 8px">' +
        '<input id="vcBGlobLoc" type="text" value="' + esc(defLoc) + '" list="vcBatchLocs" placeholder="Atelier" style="width:165px!important;padding:5px 8px">' +
        '<input id="vcBGlobNote" type="text" placeholder="Note globale (ex: 15W40)" style="width:165px!important;padding:5px 8px">' +
        '<button type="button" class="vc-btn" style="padding:5px 10px" onclick="VidangeSmart.applyBatchGlobals()"><i class="fa-solid fa-wand-magic-sparkles"></i> Appliquer</button>' +
      '</div>' +
      '<datalist id="vcBatchLocs">' + locs.map(function (l) { return '<option value="' + esc(l.name) + '">'; }).join('') + '</datalist>' +
      '<div style="max-height:48vh;overflow:auto;border:1px solid var(--bd);border-radius:12px">' +
        '<table class="vc-tbl"><thead><tr><th style="width:36px">✓</th><th>Camion</th><th>Kilométrage (km)</th><th>Date</th><th>Atelier / Site</th><th>Huile / Note</th></tr></thead>' +
        '<tbody id="vcBatchTbody">' + rowsHtml + '</tbody></table>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:14px;flex-wrap:wrap">' +
        '<span id="vcBatchCountLbl" style="font-size:12.5px;font-weight:700;color:#f59e0b"></span>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">Annuler</button>' +
          '<button type="button" id="vcBatchSaveBtn" class="vc-btn ok" onclick="VidangeSmart.submitBatch()"><i class="fa-solid fa-check-double"></i> Enregistrer le Lot</button>' +
        '</div>' +
      '</div>', 1020
    );
    updateBatchCount();
  }

  function updateBatchCount() {
    var n = document.querySelectorAll('#vcBatchTbody .vc-b-chk:checked').length;
    var lbl = $('vcBatchCountLbl');
    if (lbl) lbl.textContent = n + ' camion(s) sélectionné(s) pour déclaration groupée';
  }

  function batchSelect(mode) {
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var chk = tr.querySelector('.vc-b-chk');
      if (!chk) return;
      var tier = tr.getAttribute('data-tier');
      var noh = tr.getAttribute('data-nohist') === '1';
      if (mode === 'all') chk.checked = true;
      else if (mode === 'none') chk.checked = false;
      else if (mode === 'overdue') chk.checked = (tier === 'overdue');
      else if (mode === 'urgent') chk.checked = (tier === 'overdue' || tier === 'alert');
      else if (mode === 'nohist') chk.checked = noh;
    });
    updateBatchCount();
  }

  function filterBatch(q) {
    q = (q || '').trim().toLowerCase();
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var name = (tr.getAttribute('data-name') || '').toLowerCase();
      tr.style.display = (!q || name.indexOf(q) >= 0) ? '' : 'none';
    });
  }

  function applyBatchGlobals() {
    var dt = $('vcBGlobDate') ? $('vcBGlobDate').value : '';
    var loc = $('vcBGlobLoc') ? $('vcBGlobLoc').value : '';
    var note = $('vcBGlobNote') ? $('vcBGlobNote').value : '';
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var chk = tr.querySelector('.vc-b-chk');
      if (!chk || !chk.checked) return;
      if (dt) tr.querySelector('.vc-b-dt').value = dt;
      if (loc) tr.querySelector('.vc-b-loc').value = loc;
      if (note) tr.querySelector('.vc-b-note').value = note;
    });
    toast('✅ Paramètres appliqués aux camions cochés.', 'info');
  }

  async function submitBatch() {
    var items = [];
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var chk = tr.querySelector('.vc-b-chk');
      if (!chk || !chk.checked) return;
      var km = Math.round(Number(tr.querySelector('.vc-b-km').value) || 0);
      if (km <= 0) return;
      items.push({
        deviceId: tr.getAttribute('data-dev'),
        truckName: tr.getAttribute('data-name'),
        odometer: km,
        date: tr.querySelector('.vc-b-dt').value,
        location: tr.querySelector('.vc-b-loc').value || 'Atelier',
        note: tr.querySelector('.vc-b-note').value || 'Déclaration groupée'
      });
    });
    if (!items.length) { toast('Cochez au moins un camion avec un kilométrage > 0.', 'warning'); return; }
    var btn = $('vcBatchSaveBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enregistrement…'; }
    try {
      var res = await api('/api/vidange/batch-declare', 'POST', { items: items });
      closeWide();
      toast('✅ ' + (res.createdCount || 0) + ' vidange(s) enregistrée(s) avec succès !', 'success');
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check-double"></i> Enregistrer le Lot'; }
      toast('❌ ' + e.message, 'error');
    }
  }

  // ─────────────── 3. FULL HISTORICAL RECOVERY GPS SCANNER & OPEN-SESSION CLOSER ───────────────
  function setScanPreset(days) {
    var d = new Date(Date.now() - days * 86400000);
    if ($('vcDsFrom')) $('vcDsFrom').value = d.toISOString().slice(0, 10);
    if ($('vcDsTo')) $('vcDsTo').value = new Date().toISOString().slice(0, 10);
  }

  function openDeepScanModal() {
    var today = new Date().toISOString().slice(0, 10);
    var d30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    openWide(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px">' +
        '<div style="display:flex;align-items:center;gap:12px">' +
          '<span style="width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#0284c7,#4f46e5);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:18px"><i class="fa-solid fa-satellite-dish"></i></span>' +
          '<div><h3 style="margin:0;font-size:18px">Deep Scan GPS — Rattrapage Historique &amp; Clôture Automatique</h3>' +
          '<div style="font-size:12px;color:var(--mu)">Scanne TOUTES les traces GPS passées, récupère le km exact du jour, détecte les sorties et clôture les sessions ouvertes.</div></div>' +
        '</div>' +
        '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">✕</button>' +
      '</div>' +
      '<div id="vcDsCfg" style="background:var(--surf);border:1px solid var(--bd);border-radius:14px;padding:14px;margin-bottom:12px">' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px">' +
          '<div><label style="margin-top:0">Du</label><input id="vcDsFrom" type="date" value="' + d30 + '"></div>' +
          '<div><label style="margin-top:0">Au</label><input id="vcDsTo" type="date" value="' + today + '"></div>' +
          '<div><label style="margin-top:0">Rayon Grâce Atelier (+m)</label><select id="vcDsGrace"><option value="0">+0 m (Strict)</option><option value="350" selected>+350 m (Recommandé)</option><option value="700">+700 m (Large)</option></select></div>' +
          '<div><label style="margin-top:0">Arrêt Min (min)</label><select id="vcDsStay"><option value="15">15 min</option><option value="20" selected>20 min</option><option value="45">45 min</option></select></div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center">' +
          '<span style="font-size:11px;font-weight:700;color:var(--mu)">Période rapide :</span>' +
          [7, 15, 30, 60, 90].map(function (d) { return '<button type="button" class="vc-btn" style="padding:3px 9px;font-size:10.5px" onclick="VidangeSmart.setScanPreset(' + d + ')">' + d + ' jours</button>'; }).join('') +
        '</div>' +
        '<div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:12px;align-items:center">' +
          '<label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input id="vcDsDeep" type="checkbox" checked style="width:16px!important;accent-color:#0284c7"> <b>Scan Complet Traces GPS</b> (rattrape les jours serveur arrêté)</label>' +
          '<label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input id="vcDsAuto" type="checkbox" style="width:16px!important;accent-color:#10b981"> Auto-enregistrer passages terminés</label>' +
          '<span style="flex:1"></span>' +
          '<button type="button" id="vcDsRunBtn" class="vc-btn da" onclick="VidangeSmart.runDeepScan()"><i class="fa-solid fa-radar"></i> Lancer le Scan Complet</button>' +
        '</div>' +
      '</div>' +
      '<div id="vcDsOut"><div style="padding:26px;text-align:center;color:var(--mu);font-size:12.5px">Sélectionnez la période (ex: 30j) et cliquez sur <b>Lancer le Scan Complet</b>.</div></div>', 1100
    );
  }

  function stopDeepScanPoll() {
    if (DS.pollTimer) { clearTimeout(DS.pollTimer); DS.pollTimer = null; }
  }

  async function cancelDeepScan() {
    stopDeepScanPoll();
    if (DS.activeJobId) {
      try { await api('/api/vidange/deep-scan/cancel/' + encodeURIComponent(DS.activeJobId), 'POST', {}); } catch (_) {}
      DS.activeJobId = null;
    }
    var btn = $('vcDsRunBtn');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
    toast('Scan arrêté — affichage des résultats partiels si disponibles.', 'info');
  }

  async function runDeepScan() {
    stopDeepScanPoll();
    var btn = $('vcDsRunBtn'), out = $('vcDsOut');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Scan en cours…'; }
    var renderProg = function (p, elapsed) {
      if (!out) return;
      var pct = (p && p.pct) || 0;
      out.innerHTML =
        '<div style="padding:24px;border-radius:14px;background:var(--surf);border:1px solid var(--bd)">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">' +
            '<div style="font-weight:800;color:#38bdf8;font-size:14px"><i class="fa-solid fa-satellite-dish fa-spin"></i> Scan GPS Historique en direct… ' + pct + '%</div>' +
            '<button type="button" class="vc-btn" style="color:#ef4444;border-color:rgba(239,68,68,.4)" onclick="VidangeSmart.cancelDeepScan()"><i class="fa-solid fa-stop"></i> Arrêter</button>' +
          '</div>' +
          '<div style="height:10px;border-radius:999px;background:rgba(148,163,184,.2);overflow:hidden;margin-bottom:10px">' +
            '<div style="height:100%;width:' + Math.max(3, pct) + '%;background:linear-gradient(90deg,#1e3a8a,#38bdf8,#10b981);transition:width .35s"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:12px;color:var(--mu)">' +
            '<span>🚛 Camions : <b style="color:var(--tx)">' + ((p && p.done) || 0) + ' / ' + ((p && p.total) || '…') + '</b>' + (p && p.currentTruck ? ' (' + esc(p.currentTruck) + ')' : '') + '</span>' +
            '<span>📡 Points GPS : <b style="color:var(--tx)">' + num((p && p.totalPointsAnalyzed) || 0) + '</b></span>' +
            '<span>🏭 Passages : <b style="color:#10b981">' + ((p && p.visitsFound) || 0) + '</b> · 🔓 Ouvertes : <b style="color:#f59e0b">' + ((p && p.openFound) || 0) + '</b></span>' +
            '<span>⏱ ' + (elapsed || 0) + 's</span>' +
          '</div>' +
        '</div>';
    };
    renderProg({ done: 0, total: 0, pct: 2, currentTruck: 'Initialisation…' }, 0);

    var payload = {
      from: $('vcDsFrom') ? $('vcDsFrom').value : '',
      to: $('vcDsTo') ? $('vcDsTo').value : '',
      graceRadiusMeters: Number($('vcDsGrace') && $('vcDsGrace').value) || 350,
      minStayMinutes: Number($('vcDsStay') && $('vcDsStay').value) || 20,
      deepGpsScan: $('vcDsDeep') ? $('vcDsDeep').checked : true,
      autoCreate: $('vcDsAuto') ? $('vcDsAuto').checked : false
    };

    try {
      var started = await api('/api/vidange/deep-scan/start', 'POST', payload);
      DS.activeJobId = started.jobId;
      var poll = async function () {
        if (!DS.activeJobId) return;
        try {
          var st = await api('/api/vidange/deep-scan/status/' + encodeURIComponent(DS.activeJobId), 'GET');
          if (st.status === 'running') {
            renderProg(st.progress, st.elapsedSec);
            DS.pollTimer = setTimeout(poll, 1100);
            return;
          }
          DS.activeJobId = null;
          if (st.status === 'error') throw new Error(st.error || 'Erreur Deep Scan');
          var data = st.data || {};
          DS.lastScan = data;
          if (data.openSessionsToValidate && data.openSessionsToValidate.length) DS.tab = 'open';
          else if (data.results && data.results.length) DS.tab = 'visits';
          else DS.tab = 'missed';
          renderDeepScanResults();
          if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
        } catch (err) {
          DS.activeJobId = null;
          if (out) out.innerHTML = '<div style="padding:18px;color:#ef4444;font-weight:700">❌ Erreur Deep Scan : ' + esc(err.message) + '</div>';
          if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
        }
      };
      DS.pollTimer = setTimeout(poll, 700);
    } catch (e) {
      if (out) out.innerHTML = '<div style="padding:18px;color:#ef4444;font-weight:700">❌ Erreur Deep Scan : ' + esc(e.message) + '</div>';
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
    }
  }

  function renderDeepScanResults() {
    var out = $('vcDsOut');
    var d = DS.lastScan;
    if (!out || !d) return;
    var st = d.stats || {};
    var kpi = function (v, l, c) {
      return '<div style="flex:1;min-width:120px;background:var(--surf);border:1px solid var(--bd);border-left:4px solid ' + c + ';border-radius:10px;padding:9px 12px"><div style="font-size:20px;font-weight:900;color:' + c + '">' + v + '</div><div style="font-size:10px;color:var(--mu);font-weight:700;text-transform:uppercase">' + l + '</div></div>';
    };
    var tabBtn = function (id, lbl) {
      return '<button type="button" class="vc-pill' + (DS.tab === id ? ' on' : '') + '" onclick="VidangeSmart.setDsTab(\'' + id + '\')">' + lbl + '</button>';
    };

    var bodyHtml = '';
    var openList = d.openSessionsToValidate || [];
    var unrecVisits = (d.results || []).filter(function (x) { return !x.isRecorded; });

    if (DS.tab === 'open') {
      var exitedN = openList.filter(function (x) { return x.hasExited; }).length;
      bodyHtml = openList.length ? (
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;padding:9px 12px;border-radius:10px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.35);flex-wrap:wrap">' +
          '<span style="font-size:12px;font-weight:700;color:#fbbf24"><i class="fa-solid fa-door-open"></i> Ces camions sont entrés en zone atelier et sont restés "En cours" — ont-ils terminé ?</span>' +
          (exitedN ? '<button type="button" class="vc-btn ok" style="padding:5px 11px;font-size:11px" onclick="VidangeSmart.closeAllExited()"><i class="fa-solid fa-check-double"></i> Clôturer toutes les sessions sorties (' + exitedN + ')</button>' : '') +
        '</div>' +
        '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion &amp; Zone</th><th>Entrée → Sortie GPS</th><th>Type</th><th>Km de ce jour</th><th>État GPS</th><th style="text-align:right">Validation</th>' +
        '</tr></thead><tbody>' + openList.map(function (o, idx) {
          var inStr = new Date(o.entryTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
          var outStr = o.detectedExitTime ? new Date(o.detectedExitTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'En zone';
          return '<tr>' +
            '<td><b>' + esc(o.truckName) + '</b><div style="font-size:10.5px;color:var(--mu)">' + esc(o.zoneName) + '</div></td>' +
            '<td style="font-size:11px">' + inStr + '<br>→ <b>' + outStr + '</b> (' + (o.durationMinutes || 0) + 'm)</td>' +
            '<td><select id="vcOpType_' + idx + '" style="padding:4px 7px;font-size:11px"><option value="Vidange"' + (/vidange/i.test(o.type) ? ' selected' : '') + '>Vidange</option><option value="Plaquettes de Frein"' + (/plaquette/i.test(o.type) ? ' selected' : '') + '>Plaquettes</option><option value="Maintenance Générale"' + (!/vidange|plaquette/i.test(o.type) ? ' selected' : '') + '>Maintenance</option></select></td>' +
            '<td><input id="vcOpKm_' + idx + '" type="number" value="' + (o.odometerOnDay || '') + '" style="width:95px!important;padding:4px 7px;font-size:11px"><div style="font-size:9.5px;color:#38bdf8">' + esc(o.odoSource) + '</div></td>' +
            '<td>' + (o.hasExited ? '<span style="color:#10b981;font-weight:800">✅ Sorti de zone</span>' : '<span style="color:#f59e0b;font-weight:800">⏳ Encore sur place</span>') + '</td>' +
            '<td style="text-align:right;white-space:nowrap"><button type="button" class="vc-btn ok" style="padding:4px 9px;font-size:10.5px" onclick="VidangeSmart.closeSingleOpen(' + idx + ')"><i class="fa-solid fa-check"></i> Terminé &amp; Clôturer</button></td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>'
      ) : '<div style="padding:26px;text-align:center;color:#10b981;font-weight:700">✅ Aucune session maintenance ouverte à clôturer !</div>';
    } else if (DS.tab === 'visits') {
      var list = (d.results || []).filter(function (x) {
        return !DS.search || (x.truckName + ' ' + x.zoneName).toLowerCase().indexOf(DS.search) >= 0;
      });
      bodyHtml = list.length ? (
        (unrecVisits.length ? '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
          '<span style="font-size:11.5px;color:var(--mu)"><b>' + unrecVisits.length + '</b> passage(s) atelier non enregistrés (km automatiquement adapté à la date du passage)</span>' +
          '<button type="button" id="vcRegAllBtn" class="vc-btn ok" style="padding:5px 12px;font-size:11px" onclick="VidangeSmart.registerAllVisits()"><i class="fa-solid fa-check-double"></i> Valider &amp; Enregistrer Tout (' + unrecVisits.length + ')</button>' +
        '</div>' : '') +
        '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion</th><th>Atelier &amp; Source</th><th>Entrée / Sortie</th><th>Km du Jour</th><th>Type</th><th>Statut</th><th style="text-align:right">Actions</th>' +
        '</tr></thead><tbody>' + list.map(function (x, idx) {
          var srcTag = x.source === 'gps-deep-track' ? '<span class="vc-chip" style="color:#38bdf8">🛰️ GPS Brut</span>'
            : (x.source === 'gps-grace-radius' ? '<span class="vc-chip" style="color:#a855f7">📍 Rayon +' + x.minDistM + 'm</span>' : '<span class="vc-chip">ZoneEvent</span>');
          var dt = x.entryTime ? new Date(x.entryTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
          var odoLbl = x.odoSource === 'gps-exact' ? '🎯 Exact GPS' : (x.odoSource === 'gps-same-day' ? '📅 Même jour' : '📡 Live');
          return '<tr>' +
            '<td><b>' + esc(x.truckName) + '</b></td>' +
            '<td>' + esc(x.zoneName) + '<div style="margin-top:2px">' + srcTag + '</div></td>' +
            '<td style="font-size:11px">' + dt + '<div style="color:var(--mu)">' + (x.durationMinutes || 0) + ' min ' + (x.stillInside ? '· ⏳ en zone' : '· ✅ sorti') + '</div></td>' +
            '<td>' + (x.isRecorded ? ('<b>' + num(x.odometerKm) + ' km</b>') : ('<input id="vcVisKm_' + idx + '" type="number" value="' + (x.odometerKm || '') + '" style="width:92px!important;padding:4px 6px;font-size:11px"><div style="font-size:9.5px;color:#38bdf8">' + odoLbl + '</div>')) + '</td>' +
            '<td><b>' + esc(x.detectedType) + '</b></td>' +
            '<td>' + (x.isRecorded ? '<span style="color:#10b981;font-weight:800">✅ Validé</span>' : '<span style="color:#f59e0b;font-weight:800">⏳ À valider</span>') + '</td>' +
            '<td style="text-align:right;white-space:nowrap">' +
              (x.isRecorded ? '—' :
                '<button class="vc-btn ok" style="padding:4px 8px;font-size:10.5px" onclick="VidangeSmart.quickLogVisitIdx(' + idx + ',\'Vidange\')">🛢️ Vidange</button> ' +
                '<button class="vc-btn" style="padding:4px 8px;font-size:10.5px" onclick="VidangeSmart.quickLogVisitIdx(' + idx + ',\'Plaquettes de Frein\')">🔧 Autre</button>') +
            '</td></tr>';
        }).join('') + '</tbody></table></div>'
      ) : '<div style="padding:26px;text-align:center;color:var(--mu)">Aucun passage atelier détecté sur cette période (' + num(d.totalPointsAnalyzed || 0) + ' points GPS analysés). Vérifiez vos zones de type <b>maintenance</b> dans Paramètres.</div>';
    } else if (DS.tab === 'missed') {
      var missed = (d.missedTrucks || []).filter(function (x) {
        return !DS.search || (x.truckName + ' ' + x.immatriculation + ' ' + (x.issues || []).join(' ')).toLowerCase().indexOf(DS.search) >= 0;
      });
      bodyHtml = missed.length ? (
        '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion</th><th>Statut GPS</th><th>Compteur</th><th>Dernière / Prochaine</th><th>Raisons Détectées</th><th style="text-align:right">Actions Manuelles</th>' +
        '</tr></thead><tbody>' + missed.map(function (m) {
          var gpsTag = m.gpsStatus === 'absent' ? '<span style="color:#ef4444;font-weight:800">🚫 Absent GPS</span>'
            : (m.gpsStatus === 'cut' ? '<span style="color:#f59e0b;font-weight:800">⚠️ Coupure (' + (m.hoursSinceSignal || '?') + 'h)</span>' : '<span style="color:#10b981;font-weight:700">🟢 En ligne</span>');
          return '<tr>' +
            '<td><b>' + esc(m.truckName) + '</b><div style="font-size:10px;color:var(--mu)">' + esc(m.immatriculation || m.driverName || '') + '</div></td>' +
            '<td>' + gpsTag + '</td>' +
            '<td style="font-family:monospace;font-weight:800">' + (m.odometerKm > 0 ? num(m.odometerKm) + ' km' : '<span style="color:#ef4444">0 km</span>') + '</td>' +
            '<td style="font-size:11px">Dern: ' + (m.lastVidangeKm ? num(m.lastVidangeKm) : '—') + '<br>Proch: <b>' + num(m.nextDueKm) + ' km</b></td>' +
            '<td>' + (m.issues || []).map(function (iss) { return '<div style="font-size:11px;color:#fbbf24">• ' + esc(iss) + '</div>'; }).join('') + '</td>' +
            '<td style="text-align:right;white-space:nowrap">' +
              '<button class="vc-btn pri" style="padding:4px 9px;font-size:10.5px" onclick="VidangeSmart.closeWide();VidangeCenter.openCreate(\'' + esc(m.deviceId) + '\')"><i class="fa-solid fa-oil-can"></i> Déclarer</button> ' +
              '<button class="vc-btn" style="padding:4px 9px;font-size:10.5px" onclick="VidangeSmart.openQuickOdo(\'' + esc(m.deviceId) + '\')"><i class="fa-solid fa-gauge-high"></i> Km</button>' +
            '</td></tr>';
        }).join('') + '</tbody></table></div>'
      ) : '<div style="padding:26px;text-align:center;color:#10b981;font-weight:700">✅ Aucun camion manqué par GPS ! Tous les camions sont suivis.</div>';
    } else {
      var aud = (d.fleetAudit || []).filter(function (x) {
        return !DS.search || (x.truckName + ' ' + x.immatriculation).toLowerCase().indexOf(DS.search) >= 0;
      });
      bodyHtml = '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion</th><th>GPS</th><th>Compteur</th><th>Dernière</th><th>Prochaine</th><th>Écart</th><th>Visites</th>' +
      '</tr></thead><tbody>' + aud.map(function (a) {
        return '<tr><td><b>' + esc(a.truckName) + '</b></td><td>' + esc(a.gpsStatus) + '</td><td>' + num(a.odometerKm) + ' km</td><td>' + (a.lastVidangeKm ? num(a.lastVidangeKm) + ' km' : '—') + '</td><td>' + num(a.nextDueKm) + ' km</td><td style="font-weight:800;color:' + (a.kmUntilNext < 0 ? '#ef4444' : '#10b981') + '">' + num(a.kmUntilNext) + ' km</td><td>' + a.visitCount + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    }

    out.innerHTML =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
        kpi(st.openSessionsCount || 0, 'Sessions Ouvertes', '#f59e0b') +
        kpi(st.totalVisits || 0, 'Passages Détectés', '#0284c7') +
        kpi(st.recoveredByDeepScan || 0, 'Rattrapés GPS Brut', '#a855f7') +
        kpi(st.missedTrucksCount || 0, 'Manqués / Alerte', '#ef4444') +
        kpi(num(d.totalPointsAnalyzed || 0), 'Points GPS Scannés', '#10b981') +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' +
        tabBtn('open', '🔓 Sessions Ouvertes (' + openList.length + ')') +
        tabBtn('visits', '🏭 Passages Atelier (' + (d.results || []).length + ')') +
        tabBtn('missed', '⚠️ Manqués / Hors-GPS (' + (d.missedTrucks || []).length + ')') +
        tabBtn('audit', '📋 Audit Complet (' + (d.fleetAudit || []).length + ')') +
        '<span style="flex:1"></span>' +
        '<input type="text" placeholder="Filtrer résultats…" value="' + esc(DS.search) + '" oninput="VidangeSmart.setDsSearch(this.value)" style="width:185px!important;padding:6px 10px">' +
      '</div>' +
      bodyHtml;
  }

  async function closeSingleOpen(idx) {
    var list = (DS.lastScan && DS.lastScan.openSessionsToValidate) || [];
    var o = list[idx];
    if (!o) return;
    var type = ($('vcOpType_' + idx) && $('vcOpType_' + idx).value) || o.type || 'Vidange';
    var km = Math.round(Number($('vcOpKm_' + idx) && $('vcOpKm_' + idx).value) || o.odometerOnDay || 0);
    try {
      await api('/api/vidange/close-and-validate', 'POST', {
        items: [{ maintenanceId: o.maintenanceId, type: type, odometer: km, exitTime: o.detectedExitTime || Date.now() }]
      });
      toast('✅ Session de ' + o.truckName + ' clôturée et validée (' + num(km) + ' km) !', 'success');
      list.splice(idx, 1);
      if (DS.lastScan && DS.lastScan.stats) DS.lastScan.stats.openSessionsCount = list.length;
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function closeAllExited() {
    var list = (DS.lastScan && DS.lastScan.openSessionsToValidate) || [];
    var items = list.map(function (o, idx) {
      if (!o.hasExited) return null;
      return {
        maintenanceId: o.maintenanceId,
        type: ($('vcOpType_' + idx) && $('vcOpType_' + idx).value) || o.type || 'Vidange',
        odometer: Math.round(Number($('vcOpKm_' + idx) && $('vcOpKm_' + idx).value) || o.odometerOnDay || 0),
        exitTime: o.detectedExitTime || Date.now()
      };
    }).filter(Boolean);
    if (!items.length) return;
    try {
      var r = await api('/api/vidange/close-and-validate', 'POST', { items: items });
      toast('✅ ' + (r.closedCount || 0) + ' session(s) clôturée(s) et validée(s) sans erreur !', 'success');
      DS.lastScan.openSessionsToValidate = list.filter(function (o) { return !o.hasExited; });
      if (DS.lastScan.stats) DS.lastScan.stats.openSessionsCount = DS.lastScan.openSessionsToValidate.length;
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function quickLogVisitIdx(idx, type) {
    var d = DS.lastScan;
    var filtered = ((d && d.results) || []).filter(function (x) {
      return !DS.search || (x.truckName + ' ' + x.zoneName).toLowerCase().indexOf(DS.search) >= 0;
    });
    var x = filtered[idx];
    if (!x) return;
    var km = Math.round(Number($('vcVisKm_' + idx) && $('vcVisKm_' + idx).value) || x.odometerKm || 0);
    try {
      await api('/api/vidange/batch-register-visits', 'POST', {
        items: [{ deviceId: x.deviceId, truckName: x.truckName, type: type, zoneName: x.zoneName, entryTime: x.entryTime, exitTime: x.exitTime, durationMinutes: x.durationMinutes, odometer: km, source: x.source }]
      });
      toast('✅ ' + type + ' enregistrée pour ' + x.truckName + ' (' + num(km) + ' km du jour) !', 'success');
      x.isRecorded = true; x.detectedType = type; x.odometerKm = km;
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function registerAllVisits() {
    var d = DS.lastScan;
    var filtered = ((d && d.results) || []).filter(function (x) {
      return !DS.search || (x.truckName + ' ' + x.zoneName).toLowerCase().indexOf(DS.search) >= 0;
    });
    var items = [];
    filtered.forEach(function (x, idx) {
      if (x.isRecorded) return;
      var km = Math.round(Number($('vcVisKm_' + idx) && $('vcVisKm_' + idx).value) || x.odometerKm || 0);
      items.push({ deviceId: x.deviceId, truckName: x.truckName, type: x.detectedType || 'Vidange', zoneName: x.zoneName, entryTime: x.entryTime, exitTime: x.exitTime, durationMinutes: x.durationMinutes, odometer: km, source: x.source });
    });
    if (!items.length) return;
    var btn = $('vcRegAllBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enregistrement…'; }
    try {
      var r = await api('/api/vidange/batch-register-visits', 'POST', { items: items });
      toast('✅ ' + (r.createdCount || 0) + ' passage(s) enregistrés avec le km exact du jour !', 'success');
      filtered.forEach(function (x) { if (!x.isRecorded) x.isRecorded = true; });
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) {
      toast('❌ ' + e.message, 'error');
      if (btn) btn.disabled = false;
    }
  }

  async function exportExcelPro() {
    toast('📊 Génération du rapport Excel Vidanges…', 'info');
    try {
      var r = await fetch(baseUrl() + '/api/vidange/export-excel', { headers: { 'x-access-code': accessCode() } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var blob = await r.blob();
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'Rapport_Vidanges_Flotte_' + new Date().toISOString().slice(0, 10) + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('✅ Excel Vidanges téléchargé !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  window.VidangeSmart = {
    setScanPreset: setScanPreset,
    openDeepScanModal: openDeepScanModal,
    runDeepScan: runDeepScan,
    setDsTab: function (t) { DS.tab = t; renderDeepScanResults(); },
    setDsSearch: function (q) { DS.search = (q || '').trim().toLowerCase(); renderDeepScanResults(); },
    closeSingleOpen: closeSingleOpen,
    closeAllExited: closeAllExited,
    quickLogVisitIdx: quickLogVisitIdx,
    registerAllVisits: registerAllVisits,
    openBatchModal: openBatchModal,
    updateBatchCount: updateBatchCount,
    batchSelect: batchSelect,
    filterBatch: filterBatch,
    applyBatchGlobals: applyBatchGlobals,
    submitBatch: submitBatch,
    openQuickOdo: openQuickOdo,
    saveQuickOdo: saveQuickOdo,
    exportExcelPro: exportExcelPro,
    cancelDeepScan: cancelDeepScan,
    closeWide: closeWide
  };

  function attach() {
    if (window.VidangeCenter) {
      window.VidangeCenter.openDeepScanModal = openDeepScanModal;
      window.VidangeCenter.openBatchModal = openBatchModal;
      window.VidangeCenter.openQuickOdo = openQuickOdo;
      window.VidangeCenter.exportExcelPro = exportExcelPro;
    }
    if (window.ui && !window.ui._vidangeSmartHooked) {
      window.ui._vidangeSmartHooked = true;
      window.ui.openVidangeScanModal = openDeepScanModal;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(attach, 300); });
  else setTimeout(attach, 300);
  setTimeout(attach, 1500);
})();
