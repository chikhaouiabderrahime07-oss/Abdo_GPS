/* ═══════════════════════════════════════════════════════════════════════
 * gasoil-reports-plus.js — Enhanced Gasoil Detection & Multi-View Reports
 * Adds: Pro Table, Per-Truck Summary, Chart.js Analytics, Verify/Edit/Delete,
 * Manual Refuel Entry, GPS Fuel Drain/Theft Scanner & Multi-Sheet Excel Pro.
 * Preserves 100% of existing refuel filters, cards, CSV/Excel & PDF exports.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    view: 'cards',      // cards | table | trucks | charts
    confFilter: 'all',  // all | verified | unverified | low
    charts: {}
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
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

  function injectCss() {
    if ($('gpCss')) return;
    var st = document.createElement('style');
    st.id = 'gpCss';
    st.textContent = [
      '.gp-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 12px;margin-bottom:12px;border-radius:12px;background:var(--bg-surface,#131c2e);border:1px solid var(--border,rgba(255,255,255,.1))}',
      '.gp-tab{padding:6px 12px;border-radius:9px;border:1px solid var(--border,rgba(255,255,255,.12));background:transparent;color:var(--text-secondary,#94a3b8);font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:.14s}',
      '.gp-tab.on{background:linear-gradient(135deg,#10b981,#059669);border-color:#10b981;color:#fff;box-shadow:0 3px 10px rgba(16,185,129,.28)}',
      '.gp-pill{padding:5px 10px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.12));background:transparent;color:var(--text-muted,#94a3b8);font-size:11px;font-weight:700;cursor:pointer}',
      '.gp-pill.on{background:rgba(56,189,248,.16);border-color:#38bdf8;color:#38bdf8}',
      '.gp-tbl-wrap{border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;overflow-x:auto;background:var(--bg-surface,#131c2e)}',
      '.gp-tbl{width:100%;border-collapse:collapse;font-size:12px}',
      '.gp-tbl th{background:var(--bg-elevated,rgba(255,255,255,.04));color:var(--text-muted);font-size:10px;text-transform:uppercase;padding:10px 11px;text-align:left;border-bottom:1px solid var(--border)}',
      '.gp-tbl td{padding:9px 11px;border-bottom:1px solid var(--border);vertical-align:middle}',
      '.gp-tbl tr:hover{background:rgba(56,189,248,.05)}',
      '.gp-act{padding:4px 8px;border-radius:7px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:11px;cursor:pointer;font-weight:700}',
      '.gp-charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-top:8px}',
      '.gp-chart-box{background:var(--bg-surface,#131c2e);border:1px solid var(--border);border-radius:14px;padding:14px 16px}',
      '.gp-ov{position:fixed;inset:0;z-index:100080;background:rgba(15,23,42,.74);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.gp-dlg{background:var(--bg-surface,#131c2e);color:var(--text-primary,#f8fafc);border:1px solid var(--border);border-radius:16px;width:100%;max-width:600px;max-height:88vh;overflow:auto;padding:20px 22px;box-shadow:0 24px 60px rgba(0,0,0,.45)}',
      '.gp-dlg label{display:block;font-size:11px;font-weight:700;color:var(--text-muted);margin:10px 0 4px}',
      '.gp-dlg input,.gp-dlg select{width:100%;box-sizing:border-box;padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep,#0a101d);color:var(--text-primary);font-size:12.5px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureToolbar() {
    var sec = $('reportFuelSection');
    var container = $('refuelHistoryContainer');
    if (!sec || !container) return;
    injectCss();

    var bar = $('gasoilPlusToolbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'gasoilPlusToolbar';
      bar.className = 'gp-bar';
      sec.insertBefore(bar, container);
    }

    var vBtn = function (id, icon, lbl) {
      return '<button type="button" class="gp-tab' + (S.view === id ? ' on' : '') + '" onclick="GasoilPlus.setView(\'' + id + '\')"><i class="fa-solid ' + icon + '"></i> ' + lbl + '</button>';
    };
    var cBtn = function (id, lbl) {
      return '<button type="button" class="gp-pill' + (S.confFilter === id ? ' on' : '') + '" onclick="GasoilPlus.setConf(\'' + id + '\')">' + lbl + '</button>';
    };

    bar.innerHTML =
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
        vBtn('cards', 'fa-grip', 'Cartes') +
        vBtn('table', 'fa-table-list', 'Tableau Pro') +
        vBtn('trucks', 'fa-truck-droplet', 'Par Camion') +
        vBtn('charts', 'fa-chart-column', 'Analytics') +
      '</div>' +
      '<div style="height:20px;width:1px;background:var(--border,rgba(255,255,255,.12))"></div>' +
      '<div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">' +
        cBtn('all', 'Tous') +
        cBtn('verified', '✅ Vérifiés') +
        cBtn('unverified', '⏳ À vérifier') +
        cBtn('low', '⚠️ Confiance < 75%') +
      '</div>' +
      '<span style="flex:1"></span>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="gp-tab" style="background:rgba(16,185,129,.12);border-color:rgba(16,185,129,.4);color:#34d399" onclick="GasoilPlus.openManualModal()"><i class="fa-solid fa-plus"></i> Saisie Manuelle</button>' +
        '<button type="button" class="gp-tab" style="background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.4);color:#f87171" onclick="GasoilPlus.openDrainScanModal()"><i class="fa-solid fa-shield-halved"></i> Scan Fuites/Vols</button>' +
        '<button type="button" class="gp-tab" style="background:rgba(56,189,248,.12);border-color:rgba(56,189,248,.4);color:#38bdf8" onclick="GasoilPlus.downloadExcelPro()"><i class="fa-solid fa-file-excel"></i> Excel Pro (4 onglets)</button>' +
      '</div>';
  }

  function getFilteredLogs() {
    var u = window.ui;
    var raw = (u && Array.isArray(u.allRefuelLogs)) ? u.allRefuelLogs : [];
    var startDate = u && u.refuelDateStart && u.refuelDateStart.value ? new Date(u.refuelDateStart.value) : null;
    var endDate = u && u.refuelDateEnd && u.refuelDateEnd.value ? new Date(u.refuelDateEnd.value) : null;
    if (endDate) endDate.setHours(23, 59, 59, 999);
    var tSearch = (u && u.refuelTruckSearch && u.refuelTruckSearch.value || '').toLowerCase().trim();
    var lSearch = (u && u.refuelLocationSearch && u.refuelLocationSearch.value || '').toLowerCase().trim();
    var lType = (u && u.refuelLocationTypeFilter && u.refuelLocationTypeFilter.value) || 'all';
    var srcF = ($('refuelSourceFilter') && $('refuelSourceFilter').value) || 'all';
    var autoSources = ['live-bot', 'live-replay', 'live-verified', 'gps-history-rebuild', 'gps-history-verified', 'gps-history-nightly', 'gps-history-reconciled'];
    var rescanSources = ['gps-history-rebuild', 'gps-history-reconciled', 'gps-history-nightly'];

    var intPrice = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG.fuelPricePerLiter) || 29;
    var extPrice = (u && u.naftalPricePerLiter) || 31;

    return raw.map(function (log) {
      var lat = parseFloat(log.lat || (log.params && log.params.lat) || 0) || 0;
      var lng = parseFloat(log.lng || (log.params && log.params.lng) || 0) || 0;
      var isInt = false, locName = log.locationName || '';
      if (lat && lng && typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.CUSTOM_LOCATIONS && typeof geocodeService !== 'undefined') {
        for (var i = 0; i < FLEET_CONFIG.CUSTOM_LOCATIONS.length; i++) {
          var loc = FLEET_CONFIG.CUSTOM_LOCATIONS[i];
          if (geocodeService.getDistanceMeters(lat, lng, loc.lat, loc.lng) <= (loc.radius || 500)) {
            isInt = true; locName = loc.name; break;
          }
        }
      }
      if (!isInt && !locName && lat && typeof geocodeService !== 'undefined') {
        var c = geocodeService.checkCacheInstant(lat, lng);
        locName = c ? (c.city + ', ' + c.wilaya) : (lat.toFixed(3) + ', ' + lng.toFixed(3));
      }
      var added = Math.round(Number(log.addedLiters) || 0);
      var conf = (log.meta && Number.isFinite(parseFloat(log.meta.confidence))) ? Math.round(parseFloat(log.meta.confidence) * 100) : (log.source === 'manual' ? 100 : 85);
      var verified = Boolean(log.verified || log.source === 'manual' || log.isAuto === false);
      return {
        _id: log._id || log.id,
        deviceId: String(log.deviceId || ''),
        truckName: log.truckName || String(log.deviceId || ''),
        timestamp: log.timestamp,
        added: added,
        oldL: Math.round(log.oldLevel || 0),
        newL: Math.round(log.newLevel || 0),
        lat: lat, lng: lng,
        isInternal: isInt,
        location: locName || 'Position inconnue',
        source: log.source || (log.isAuto === false ? 'manual' : 'auto'),
        conf: conf,
        verified: verified,
        flowLpm: (log.meta && log.meta.avgFlowLpm) || null,
        cost: Math.round(added * (isInt ? intPrice : extPrice))
      };
    }).filter(function (l) {
      if (l.added < 10) return false;
      var d = new Date(l.timestamp);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      if (tSearch && l.truckName.toLowerCase().indexOf(tSearch) < 0) return false;
      if (lType === 'internal' && !l.isInternal) return false;
      if (lType === 'external' && l.isInternal) return false;
      if (lSearch && l.location.toLowerCase().indexOf(lSearch) < 0) return false;
      if (srcF === 'auto' && autoSources.indexOf(l.source) < 0) return false;
      if (srcF === 'manual' && l.source !== 'manual') return false;
      if (srcF === 'naftal' && l.source !== 'naftal-declaration') return false;
      if (srcF === 'rescan' && rescanSources.indexOf(l.source) < 0) return false;
      if (S.confFilter === 'verified' && !l.verified) return false;
      if (S.confFilter === 'unverified' && l.verified) return false;
      if (S.confFilter === 'low' && l.conf >= 75) return false;
      return true;
    });
  }

  function renderProTable(logs) {
    var c = $('refuelHistoryContainer');
    if (!c) return;
    if (!logs.length) {
      c.innerHTML = '<div style="padding:36px;text-align:center;color:var(--text-muted)">Aucun remplissage ne correspond aux filtres sélectionnés.</div>';
      return;
    }
    var totL = logs.reduce(function (s, x) { return s + x.added; }, 0);
    var totC = logs.reduce(function (s, x) { return s + x.cost; }, 0);
    var rows = logs.slice(0, 400).map(function (l) {
      var dt = l.timestamp ? new Date(l.timestamp).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
      var confCol = l.conf >= 85 ? '#10b981' : l.conf >= 70 ? '#f59e0b' : '#ef4444';
      var idStr = esc(l._id || '');
      return '<tr>' +
        '<td style="white-space:nowrap;font-weight:600">' + dt + '</td>' +
        '<td><b>' + esc(l.truckName) + '</b></td>' +
        '<td style="font-weight:900;color:#10b981;font-family:monospace">+' + l.added + ' L</td>' +
        '<td style="font-family:monospace;color:var(--text-muted)">' + l.oldL + ' → <b style="color:var(--text-primary)">' + l.newL + ' L</b></td>' +
        '<td>' + (l.isInternal ? '<span style="color:#4ade80;font-weight:700">🏭 Site</span>' : '<span style="color:#fb923c;font-weight:700">⛽ Station</span>') + ' <span style="color:var(--text-secondary)">' + esc(l.location) + '</span></td>' +
        '<td style="font-weight:700">' + l.cost.toLocaleString('fr-FR') + ' DA</td>' +
        '<td><span style="color:' + confCol + ';font-weight:800">' + l.conf + '%</span>' + (l.flowLpm ? ' <small style="color:var(--text-muted)">(' + l.flowLpm + ' L/m)</small>' : '') + '</td>' +
        '<td>' + (l.verified ? '<span style="color:#10b981;font-weight:800">✅ Vérifié</span>' : '<span style="color:#f59e0b;font-weight:700">⏳ Auto</span>') + '</td>' +
        '<td style="white-space:nowrap;text-align:right">' +
          (!l.verified && idStr ? '<button class="gp-act" style="color:#10b981" title="Confirmer" onclick="GasoilPlus.verify(\'' + idStr + '\',true)"><i class="fa-solid fa-check"></i></button> ' : '') +
          (idStr ? '<button class="gp-act" style="color:#38bdf8" title="Modifier" onclick="GasoilPlus.openEditModal(\'' + idStr + '\')"><i class="fa-solid fa-pen"></i></button> ' +
            '<button class="gp-act" style="color:#ef4444" title="Supprimer" onclick="GasoilPlus.remove(\'' + idStr + '\')"><i class="fa-solid fa-trash"></i></button> ' : '') +
          (l.lat ? '<button class="gp-act" title="Voir carte" onclick="ui.viewOnMap(' + l.lat + ',' + l.lng + ')"><i class="fa-solid fa-crosshairs"></i></button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    c.innerHTML =
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;font-size:12px;color:var(--text-secondary)">' +
        '<span><b>' + logs.length + '</b> remplissages</span> · ' +
        '<span>Volume : <b style="color:#10b981">' + totL.toLocaleString('fr-FR') + ' L</b></span> · ' +
        '<span>Coût estimé : <b style="color:#f59e0b">' + totC.toLocaleString('fr-FR') + ' DA</b></span>' +
      '</div>' +
      '<div class="gp-tbl-wrap"><table class="gp-tbl"><thead><tr>' +
        '<th>Date</th><th>Camion</th><th>Ajouté</th><th>Niveau</th><th>Lieu</th><th>Coût</th><th>Confiance</th><th>Statut</th><th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderTruckSummary(logs) {
    var c = $('refuelHistoryContainer');
    if (!c) return;
    var map = {};
    logs.forEach(function (l) {
      var k = l.truckName || l.deviceId;
      if (!map[k]) map[k] = { truck: k, count: 0, vol: 0, intVol: 0, extVol: 0, cost: 0, low: 0, max: 0 };
      var m = map[k];
      m.count++; m.vol += l.added; m.cost += l.cost;
      if (l.isInternal) m.intVol += l.added; else m.extVol += l.added;
      if (l.conf < 75 && !l.verified) m.low++;
      if (l.added > m.max) m.max = l.added;
    });
    var list = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.vol - a.vol; });
    if (!list.length) {
      c.innerHTML = '<div style="padding:36px;text-align:center;color:var(--text-muted)">Aucune donnée camion sur cette période.</div>';
      return;
    }
    c.innerHTML = '<div class="gp-tbl-wrap"><table class="gp-tbl"><thead><tr>' +
      '<th>Camion</th><th>Pleins</th><th>Volume Total</th><th>Moy / Plein</th><th>Max Plein</th><th>Site vs Station</th><th>Coût Estimé</th><th>Qualité</th>' +
    '</tr></thead><tbody>' + list.map(function (t) {
      var intPct = t.vol ? Math.round((t.intVol / t.vol) * 100) : 0;
      return '<tr>' +
        '<td><b>' + esc(t.truck) + '</b></td>' +
        '<td>' + t.count + '</td>' +
        '<td style="font-weight:900;color:#38bdf8;font-family:monospace">' + t.vol.toLocaleString('fr-FR') + ' L</td>' +
        '<td>' + Math.round(t.vol / t.count) + ' L</td>' +
        '<td>' + t.max + ' L</td>' +
        '<td style="min-width:150px">' +
          '<div style="display:flex;justify-content:space-between;font-size:10px;margin-bottom:3px"><span style="color:#4ade80">Site ' + intPct + '%</span><span style="color:#fb923c">Station ' + (100 - intPct) + '%</span></div>' +
          '<div style="height:6px;border-radius:99px;background:#fb923c;overflow:hidden"><div style="width:' + intPct + '%;height:100%;background:#22c55e"></div></div>' +
        '</td>' +
        '<td style="font-weight:800;color:#f59e0b">' + t.cost.toLocaleString('fr-FR') + ' DA</td>' +
        '<td>' + (t.low ? '<span style="color:#f59e0b;font-weight:700">⚠️ ' + t.low + ' à vérif.</span>' : '<span style="color:#10b981;font-weight:700">✅ Sain</span>') + '</td>' +
      '</tr>';
    }).join('') + '</tbody></table></div>';
  }

  function renderCharts(logs) {
    var c = $('refuelHistoryContainer');
    if (!c) return;
    Object.keys(S.charts).forEach(function (k) { try { S.charts[k].destroy(); } catch (_) {} });
    S.charts = {};
    if (!logs.length) {
      c.innerHTML = '<div style="padding:36px;text-align:center;color:var(--text-muted)">Aucune donnée graphique pour cette période.</div>';
      return;
    }
    c.innerHTML =
      '<div class="gp-charts">' +
        '<div class="gp-chart-box"><h4 style="margin:0 0 10px;font-size:13px"><i class="fa-solid fa-chart-line" style="color:#38bdf8"></i> Évolution Quotidienne du Volume (L)</h4><canvas id="gpChartDaily" height="190"></canvas></div>' +
        '<div class="gp-chart-box"><h4 style="margin:0 0 10px;font-size:13px"><i class="fa-solid fa-chart-pie" style="color:#10b981"></i> Répartition Site Interne vs Station</h4><canvas id="gpChartSplit" height="190"></canvas></div>' +
        '<div class="gp-chart-box" style="grid-column:1/-1"><h4 style="margin:0 0 10px;font-size:13px"><i class="fa-solid fa-ranking-star" style="color:#f59e0b"></i> Top 12 Camions Consommateurs (Litres)</h4><canvas id="gpChartTop" height="120"></canvas></div>' +
      '</div>';

    if (typeof Chart === 'undefined') return;
    var daily = {}, byTruck = {}, intVol = 0, extVol = 0;
    logs.forEach(function (l) {
      var d = l.timestamp ? new Date(l.timestamp).toISOString().slice(0, 10) : 'N/A';
      daily[d] = (daily[d] || 0) + l.added;
      byTruck[l.truckName] = (byTruck[l.truckName] || 0) + l.added;
      if (l.isInternal) intVol += l.added; else extVol += l.added;
    });
    var dKeys = Object.keys(daily).sort();
    S.charts.daily = new Chart($('gpChartDaily'), {
      type: 'bar',
      data: { labels: dKeys, datasets: [{ label: 'Litres ajoutés', data: dKeys.map(function (k) { return daily[k]; }), backgroundColor: 'rgba(56,189,248,0.65)', borderColor: '#38bdf8', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
    S.charts.split = new Chart($('gpChartSplit'), {
      type: 'doughnut',
      data: { labels: ['Site Interne (L)', 'Station Externe / Naftal (L)'], datasets: [{ data: [intVol, extVol], backgroundColor: ['#10b981', '#f59e0b'], borderWidth: 0 }] },
      options: { plugins: { legend: { position: 'bottom' } } }
    });
    var top = Object.keys(byTruck).map(function (k) { return { k: k, v: byTruck[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 12);
    S.charts.top = new Chart($('gpChartTop'), {
      type: 'bar',
      data: { labels: top.map(function (x) { return x.k; }), datasets: [{ label: 'Volume (L)', data: top.map(function (x) { return x.v; }), backgroundColor: 'rgba(245,158,11,0.75)', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
  }

  function closeDlg() { var e = $('gpOv'); if (e) e.remove(); }
  function openDlg(html) {
    closeDlg();
    var ov = document.createElement('div');
    ov.id = 'gpOv'; ov.className = 'gp-ov';
    ov.onclick = function (e) { if (e.target === ov) closeDlg(); };
    ov.innerHTML = '<div class="gp-dlg">' + html + '</div>';
    document.body.appendChild(ov);
  }

  function openManualModal() {
    var trucks = (window.app && window.app.getAllTrucks ? window.app.getAllTrucks() : []).slice().sort(function (a, b) {
      return String(a.name).localeCompare(String(b.name), 'fr', { numeric: true });
    });
    var nowIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    openDlg(
      '<h3 style="margin:0 0 6px"><i class="fa-solid fa-gas-pump" style="color:#10b981"></i> Ajouter un Remplissage Gasoil (Manuel)</h3>' +
      '<label>Camion</label><select id="gpManTruck">' +
        trucks.map(function (t) { return '<option value="' + esc(t.id) + '" data-name="' + esc(t.name) + '">' + esc(t.name) + ' (' + Math.round(t.fuelLiters || 0) + ' L)</option>'; }).join('') +
      '</select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Quantité Ajoutée (Litres)</label><input id="gpManLit" type="number" min="1" placeholder="Ex: 350"></div>' +
        '<div><label>Date &amp; Heure</label><input id="gpManDate" type="datetime-local" value="' + nowIso + '"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Niveau Avant (L, opt.)</label><input id="gpManOld" type="number" min="0" value="0"></div>' +
        '<div><label>Lieu / Station</label><input id="gpManLoc" type="text" placeholder="Ex: Station Naftal Biskra"></div>' +
      '</div>' +
      '<label>Note / N° Bon (optionnel)</label><input id="gpManNote" type="text" placeholder="Ex: Bon Naftal #4821">' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">' +
        '<button class="gp-tab" onclick="GasoilPlus.closeDlg()">Annuler</button>' +
        '<button class="gp-tab on" onclick="GasoilPlus.submitManual()"><i class="fa-solid fa-check"></i> Enregistrer</button>' +
      '</div>'
    );
  }

  async function submitManual() {
    var sel = $('gpManTruck');
    var opt = sel && sel.options[sel.selectedIndex];
    var added = Number($('gpManLit') && $('gpManLit').value) || 0;
    if (!sel || !sel.value || added <= 0) { toast('Camion et quantité > 0 requis.', 'warning'); return; }
    try {
      await api('/api/refuels/manual', 'POST', {
        deviceId: sel.value,
        truckName: opt ? opt.getAttribute('data-name') : sel.value,
        addedLiters: added,
        oldLevel: Number($('gpManOld') && $('gpManOld').value) || 0,
        timestamp: $('gpManDate') && $('gpManDate').value ? new Date($('gpManDate').value).toISOString() : new Date().toISOString(),
        locationName: ($('gpManLoc') && $('gpManLoc').value) || 'Saisie Manuelle',
        note: ($('gpManNote') && $('gpManNote').value) || ''
      });
      closeDlg();
      toast('✅ Remplissage manuel enregistré.', 'success');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function openEditModal(id) {
    var rec = (window.ui && ui.allRefuelLogs || []).find(function (x) { return String(x._id || x.id) === String(id); });
    if (!rec) return;
    openDlg(
      '<h3 style="margin:0 0 8px"><i class="fa-solid fa-pen" style="color:#38bdf8"></i> Modifier Remplissage — ' + esc(rec.truckName) + '</h3>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Quantité Ajoutée (L)</label><input id="gpEdLit" type="number" value="' + Math.round(rec.addedLiters || 0) + '"></div>' +
        '<div><label>Lieu</label><input id="gpEdLoc" type="text" value="' + esc(rec.locationName || '') + '"></div>' +
      '</div>' +
      '<label>Note</label><input id="gpEdNote" type="text" value="' + esc((rec.meta && rec.meta.note) || '') + '">' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">' +
        '<button class="gp-tab" onclick="GasoilPlus.closeDlg()">Annuler</button>' +
        '<button class="gp-tab on" onclick="GasoilPlus.submitEdit(\'' + esc(id) + '\')"><i class="fa-solid fa-floppy-disk"></i> Sauvegarder</button>' +
      '</div>'
    );
  }

  async function submitEdit(id) {
    try {
      await api('/api/refuels/' + encodeURIComponent(id), 'PUT', {
        addedLiters: Number($('gpEdLit') && $('gpEdLit').value) || 0,
        locationName: ($('gpEdLoc') && $('gpEdLoc').value) || '',
        note: ($('gpEdNote') && $('gpEdNote').value) || '',
        verified: true
      });
      closeDlg();
      toast('✅ Remplissage modifié.', 'success');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function verify(id, val) {
    try {
      await api('/api/refuels/verify', 'POST', { id: id, verified: !!val });
      toast('✅ Remplissage confirmé.', 'success');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function remove(id) {
    if (!window.confirm('Supprimer définitivement ce remplissage ?')) return;
    try {
      await api('/api/refuels/' + encodeURIComponent(id), 'DELETE');
      toast('🗑️ Remplissage supprimé.', 'info');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function openDrainScanModal() {
    var today = new Date().toISOString().slice(0, 10);
    var d7 = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    openDlg(
      '<h3 style="margin:0 0 6px"><i class="fa-solid fa-shield-halved" style="color:#ef4444"></i> Scanner GPS — Chutes Anormales / Fuites / Vols Gasoil</h3>' +
      '<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px">Analyse les courbes carburant GPS pour repérer toute chute brutale à l\'arrêt ou vidange anormale du réservoir.</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">' +
        '<div><label>Du</label><input id="gpDrFrom" type="date" value="' + d7 + '"></div>' +
        '<div><label>Au</label><input id="gpDrTo" type="date" value="' + today + '"></div>' +
        '<div><label>Seuil Chute (L)</label><input id="gpDrMin" type="number" value="40" min="20"></div>' +
      '</div>' +
      '<button id="gpDrRunBtn" class="gp-tab on" style="width:100%;justify-content:center;margin-top:14px;background:linear-gradient(135deg,#ef4444,#dc2626)" onclick="GasoilPlus.runDrainScan()"><i class="fa-solid fa-radar"></i> Lancer le Scan Anti-Vol / Fuite</button>' +
      '<div id="gpDrRes" style="margin-top:14px"></div>'
    );
  }

  async function runDrainScan() {
    var btn = $('gpDrRunBtn'), resEl = $('gpDrRes');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Analyse GPS en cours…'; }
    try {
      var data = await api('/api/refuels/drains-scan', 'POST', {
        start: ($('gpDrFrom') && $('gpDrFrom').value) + ' 00:00:00',
        end: ($('gpDrTo') && $('gpDrTo').value) + ' 23:59:59',
        minDrainLiters: Number($('gpDrMin') && $('gpDrMin').value) || 40
      });
      var list = data.drains || [];
      if (!list.length) {
        resEl.innerHTML = '<div style="padding:18px;text-align:center;color:#34d399;font-weight:700;border:1px solid rgba(16,185,129,.35);border-radius:10px">✅ Aucune chute anormale détectée sur ' + (data.scannedTrucks || 0) + ' camion(s) analysé(s).</div>';
      } else {
        resEl.innerHTML = '<div style="font-size:12px;font-weight:800;color:#f87171;margin-bottom:8px">⚠️ ' + list.length + ' alerte(s) détectée(s) :</div>' +
          '<div class="gp-tbl-wrap"><table class="gp-tbl"><thead><tr><th>Camion</th><th>Date</th><th>Perte</th><th>Avant→Après</th><th>Lieu</th></tr></thead><tbody>' +
          list.map(function (d) {
            return '<tr><td><b>' + esc(d.truckName) + '</b></td><td style="font-size:11px">' + new Date(d.time).toLocaleString('fr-FR') + '</td>' +
              '<td style="color:#ef4444;font-weight:900">-' + d.drainedLiters + ' L</td>' +
              '<td>' + d.oldLevel + '→' + d.newLevel + ' L</td>' +
              '<td style="font-size:11px">' + esc(d.location || '—') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
    } catch (e) {
      resEl.innerHTML = '<div style="color:#ef4444;font-weight:700">❌ ' + esc(e.message) + '</div>';
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
    }
  }

  async function downloadExcelPro() {
    toast('📊 Génération du classeur Excel Pro (4 onglets)…', 'info');
    try {
      var u = window.ui;
      var r = await fetch(baseUrl() + '/api/refuels/export-excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          start: (u && u.refuelDateStart && u.refuelDateStart.value) ? (u.refuelDateStart.value + ' 00:00:00') : '',
          end: (u && u.refuelDateEnd && u.refuelDateEnd.value) ? (u.refuelDateEnd.value + ' 23:59:59') : '',
          truckSearch: (u && u.refuelTruckSearch && u.refuelTruckSearch.value) || ''
        })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var blob = await r.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'Rapport_Gasoil_Pro_' + new Date().toISOString().slice(0, 10) + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('✅ Rapport Excel Gasoil Pro téléchargé !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function refresh() {
    ensureToolbar();
    if (S.view === 'cards' && S.confFilter === 'all') {
      if (window.ui && window.ui._origRenderFilteredRefuels) {
        window.ui._origRenderFilteredRefuels();
      }
      return;
    }
    var logs = getFilteredLogs();
    if (S.view === 'table') renderProTable(logs);
    else if (S.view === 'trucks') renderTruckSummary(logs);
    else if (S.view === 'charts') renderCharts(logs);
    else {
      // cards with confFilter active -> use table or filtered render
      renderProTable(logs);
    }
  }

  function hookUi() {
    if (!window.ui || window.ui._gasoilPlusHooked) return;
    window.ui._gasoilPlusHooked = true;
    window.ui._origRenderFilteredRefuels = window.ui.renderFilteredRefuels.bind(window.ui);
    window.ui.renderFilteredRefuels = function () {
      ensureToolbar();
      if (S.view === 'cards' && S.confFilter === 'all') {
        return window.ui._origRenderFilteredRefuels();
      }
      return refresh();
    };
    ensureToolbar();
  }

  window.GasoilPlus = {
    setView: function (v) { S.view = v; ensureToolbar(); refresh(); },
    setConf: function (c) { S.confFilter = c; ensureToolbar(); refresh(); },
    openManualModal: openManualModal,
    submitManual: submitManual,
    openEditModal: openEditModal,
    submitEdit: submitEdit,
    verify: verify,
    remove: remove,
    openDrainScanModal: openDrainScanModal,
    runDrainScan: runDrainScan,
    downloadExcelPro: downloadExcelPro,
    closeDlg: closeDlg
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(hookUi, 500); });
  else setTimeout(hookUi, 500);
})();
