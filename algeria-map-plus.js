/* ═══════════════════════════════════════════════════════════════════════
 * algeria-map-plus.js — Super Interactive Multi-Truck Map Intelligence
 * Adds: Multi-Truck Selection, Isolate Mode, Live Telemetry HUD,
 * Multi-Truck Destination Distance & Gasoil Calculator (with map lines),
 * Multi-Track History Overlay & Express Multi-Reports (Excel / PDF / AI).
 * Preserves 100% of existing window.AlgeriaMap features.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var WILAYAS = [
    { n: 'Adrar', lat: 27.8742, lng: -0.2939 }, { n: 'Chlef', lat: 36.1652, lng: 1.3345 },
    { n: 'Laghouat', lat: 33.8000, lng: 2.8651 }, { n: 'Oum El Bouaghi', lat: 35.8754, lng: 7.1135 },
    { n: 'Batna', lat: 35.5559, lng: 6.1741 }, { n: 'Béjaïa', lat: 36.7525, lng: 5.0556 },
    { n: 'Biskra', lat: 34.8481, lng: 5.7248 }, { n: 'Béchar', lat: 31.6167, lng: -2.2167 },
    { n: 'Blida', lat: 36.4700, lng: 2.8277 }, { n: 'Bouira', lat: 36.3749, lng: 3.9020 },
    { n: 'Tamanrasset', lat: 22.7850, lng: 5.5228 }, { n: 'Tébessa', lat: 35.4042, lng: 8.1242 },
    { n: 'Tlemcen', lat: 34.8783, lng: -1.3150 }, { n: 'Tiaret', lat: 35.3710, lng: 1.3170 },
    { n: 'Tizi Ouzou', lat: 36.7118, lng: 4.0459 }, { n: 'Alger', lat: 36.7538, lng: 3.0588 },
    { n: 'Djelfa', lat: 34.6728, lng: 3.2630 }, { n: 'Jijel', lat: 36.8205, lng: 5.7667 },
    { n: 'Sétif', lat: 36.1905, lng: 5.4107 }, { n: 'Saïda', lat: 34.8303, lng: 0.1517 },
    { n: 'Skikda', lat: 36.8762, lng: 6.9092 }, { n: 'Sidi Bel Abbès', lat: 35.1899, lng: -0.6308 },
    { n: 'Annaba', lat: 36.9000, lng: 7.7667 }, { n: 'Guelma', lat: 36.4621, lng: 7.4261 },
    { n: 'Constantine', lat: 36.3650, lng: 6.6147 }, { n: 'Médéa', lat: 36.2642, lng: 2.7539 },
    { n: 'Mostaganem', lat: 35.9311, lng: 0.0892 }, { n: 'M\'Sila', lat: 35.7058, lng: 4.5419 },
    { n: 'Mascara', lat: 35.3966, lng: 0.1403 }, { n: 'Ouargla', lat: 31.9493, lng: 5.3250 },
    { n: 'Oran', lat: 35.6977, lng: -0.6337 }, { n: 'El Bayadh', lat: 33.6832, lng: 1.0193 },
    { n: 'Illizi', lat: 26.5050, lng: 8.4820 }, { n: 'Bordj Bou Arréridj', lat: 36.0732, lng: 4.7611 },
    { n: 'Boumerdès', lat: 36.7664, lng: 3.4772 }, { n: 'El Tarf', lat: 36.7672, lng: 8.3138 },
    { n: 'Tindouf', lat: 27.6711, lng: -8.1474 }, { n: 'Tissemsilt', lat: 35.6072, lng: 1.8108 },
    { n: 'El Oued', lat: 33.3683, lng: 6.8674 }, { n: 'Khenchela', lat: 35.4358, lng: 7.1433 },
    { n: 'Souk Ahras', lat: 36.2864, lng: 7.9511 }, { n: 'Tipaza', lat: 36.5897, lng: 2.4475 },
    { n: 'Mila', lat: 36.4503, lng: 6.2644 }, { n: 'Aïn Defla', lat: 36.2640, lng: 1.9679 },
    { n: 'Naâma', lat: 33.2667, lng: -0.3167 }, { n: 'Aïn Témouchent', lat: 35.2975, lng: -1.1404 },
    { n: 'Ghardaïa', lat: 32.4909, lng: 3.6735 }, { n: 'Relizane', lat: 35.7373, lng: 0.5560 },
    { n: 'Touggourt', lat: 33.1053, lng: 6.0580 }, { n: 'Hassi Messaoud', lat: 31.6804, lng: 6.0729 },
    { n: 'El M\'Ghair', lat: 33.9506, lng: 5.9242 }, { n: 'Ouled Djellal', lat: 34.4333, lng: 5.0667 },
    { n: 'In Salah', lat: 27.1935, lng: 2.4607 }, { n: 'Béni Abbès', lat: 30.1322, lng: -2.1667 }
  ];

  var LINE_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#22d3ee', '#84cc16', '#f97316'];

  var S = {
    selected: new Set(),
    isolated: false,
    hudFilter: 'all',
    destCalc: null,       // { name, lat, lng, roundTrip, rows[] }
    multiTrackIds: [],
    stopMarkers: []
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371, r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function allTrucks() {
    var live = (window.app && typeof window.app.getAllTrucks === 'function') ? window.app.getAllTrucks() : [];
    return Array.isArray(live) ? live : [];
  }

  function getSelectedTrucks() {
    var all = allTrucks();
    if (!S.selected.size) return [];
    return all.filter(function (t) { return S.selected.has(String(t.id || t.deviceId)); });
  }

  function injectCss() {
    if ($('ampCss')) return;
    var st = document.createElement('style');
    st.id = 'ampCss';
    st.textContent = [
      '#ampHud{position:absolute;top:12px;left:12px;z-index:25;display:flex;gap:6px;flex-wrap:wrap;max-width:calc(100% - 280px);pointer-events:auto}',
      '.amp-pill{display:inline-flex;align-items:center;gap:5px;padding:6px 10px;border-radius:999px;background:rgba(15,23,42,.88);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.14);color:#e2e8f0;font-size:11px;font-weight:800;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);transition:.14s}',
      '.amp-pill:hover,.amp-pill.on{border-color:#38bdf8;background:rgba(2,132,199,.32);color:#fff}',
      '#ampSelectDock{position:absolute;bottom:48px;left:50%;transform:translateX(-50%);z-index:30;background:rgba(15,23,42,.94);backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,.45);border-radius:16px;padding:10px 14px;display:none;align-items:center;gap:10px;flex-wrap:wrap;max-width:94%;box-shadow:0 16px 40px rgba(0,0,0,.55);color:#f8fafc}',
      '.amp-btn{padding:6px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);color:#f1f5f9;font-size:11px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:.14s}',
      '.amp-btn:hover{border-color:#38bdf8;background:rgba(56,189,248,.18)}',
      '.amp-btn.pri{background:linear-gradient(135deg,#0284c7,#4f46e5);border:none;color:#fff}',
      '.amp-btn.ok{background:linear-gradient(135deg,#10b981,#059669);border:none;color:#fff}',
      '.amp-btn.ai{background:linear-gradient(135deg,#7c3aed,#ec4899);border:none;color:#fff}',
      '.amp-preset-bar{display:flex;gap:4px;flex-wrap:wrap;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.06);background:rgba(0,0,0,.15)}',
      '.amp-mini{padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:#cbd5e1;font-size:9.5px;font-weight:700;cursor:pointer}',
      '.amp-mini:hover{border-color:#38bdf8;color:#38bdf8}',
      '#ampDestDrawer{position:absolute;top:56px;right:12px;z-index:28;width:410px;max-width:calc(100% - 24px);max-height:66%;overflow:auto;background:rgba(15,23,42,.95);backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,.4);border-radius:16px;padding:14px;color:#f1f5f9;box-shadow:0 20px 50px rgba(0,0,0,.6);display:none}',
      '.amp-ov{position:fixed;inset:0;z-index:100090;background:rgba(15,23,42,.74);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.amp-dlg{background:var(--bg-surface,#131c2e);color:var(--text-primary,#f8fafc);border:1px solid var(--border,rgba(255,255,255,.15));border-radius:18px;width:100%;max-width:660px;max-height:88vh;overflow:auto;padding:22px;box-shadow:0 24px 60px rgba(0,0,0,.5)}',
      '.amp-rep-card{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:12px;border:1px solid var(--border,rgba(255,255,255,.12));background:var(--bg-elevated,rgba(255,255,255,.04));cursor:pointer;transition:.15s}',
      '.amp-rep-card:hover{border-color:#38bdf8;transform:translateY(-1px);background:rgba(56,189,248,.08)}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureOverlays() {
    injectCss();
    var wrap = $('map-wrapper');
    if (wrap && !$('ampHud')) {
      var hud = document.createElement('div');
      hud.id = 'ampHud';
      wrap.appendChild(hud);

      var dock = document.createElement('div');
      dock.id = 'ampSelectDock';
      wrap.appendChild(dock);

      var drawer = document.createElement('div');
      drawer.id = 'ampDestDrawer';
      wrap.appendChild(drawer);
    }

    var panelTrucks = $('panelTrucks');
    var truckList = $('mapTruckList');
    if (panelTrucks && truckList && !$('ampPresetBar')) {
      var bar = document.createElement('div');
      bar.id = 'ampPresetBar';
      bar.className = 'amp-preset-bar';
      bar.innerHTML =
        '<button class="amp-mini" onclick="MapPlus.selectPreset(\'all\')">☑ Tous</button>' +
        '<button class="amp-mini" onclick="MapPlus.selectPreset(\'moving\')">🟢 Route</button>' +
        '<button class="amp-mini" onclick="MapPlus.selectPreset(\'stopped\')">⏸ Arrêt</button>' +
        '<button class="amp-mini" onclick="MapPlus.selectPreset(\'low_fuel\')">⛽ Fuel Bas</button>' +
        '<button class="amp-mini" onclick="MapPlus.selectPreset(\'vidange\')">🛢️ Vidange</button>' +
        '<button class="amp-mini" onclick="MapPlus.clearSelection()" style="color:#f87171">✕ Effacer</button>' +
        '<button class="amp-mini" onclick="MapPlus.openReportsModal()" style="margin-left:auto;color:#38bdf8;border-color:rgba(56,189,248,.4)">📊 Rapports</button>';
      panelTrucks.insertBefore(bar, truckList);
    }
  }

  function updateHud() {
    ensureOverlays();
    var hud = $('ampHud');
    if (!hud) return;
    var list = allTrucks();
    var moving = list.filter(function (t) { return (t.speed || 0) >= 1 && !t.isGpsCut; });
    var lowF = list.filter(function (t) { return t.isCriticalFuel || t.isLowFuel || (Number(t.fuelPercentage) > 0 && Number(t.fuelPercentage) < 30); });
    var vid = list.filter(function (t) { return t.vidange && t.vidange.alert; });
    var cut = list.filter(function (t) { return t.isGpsCut; });
    var avgSpd = moving.length ? Math.round(moving.reduce(function (s, t) { return s + (Number(t.speed) || 0); }, 0) / moving.length) : 0;

    var pill = function (k, html) {
      return '<button type="button" class="amp-pill' + (S.hudFilter === k ? ' on' : '') + '" onclick="MapPlus.setHudFilter(\'' + k + '\')">' + html + '</button>';
    };
    hud.innerHTML =
      pill('all', '<i class="fa-solid fa-layer-group" style="color:#38bdf8"></i> ' + list.length + ' Flotte') +
      pill('moving', '<span style="color:#22c55e">●</span> ' + moving.length + ' Route' + (avgSpd ? ' (' + avgSpd + ' km/h)' : '')) +
      pill('low_fuel', '<i class="fa-solid fa-gas-pump" style="color:#f59e0b"></i> ' + lowF.length + ' Fuel Bas') +
      pill('vidange', '<i class="fa-solid fa-oil-can" style="color:#ef4444"></i> ' + vid.length + ' Vidange') +
      (cut.length ? pill('gps_cut', '<i class="fa-solid fa-wifi" style="color:#94a3b8"></i> ' + cut.length + ' Hors-GPS') : '') +
      '<button type="button" class="amp-pill' + (S.trafficOn ? ' on' : '') + '" style="border-color:rgba(245,158,11,.5);color:' + (S.trafficOn ? '#fff' : '#fbbf24') + '" onclick="MapPlus.toggleTraffic()" title="Afficher / masquer le trafic routier Mapbox en direct"><i class="fa-solid fa-traffic-light"></i> Trafic Live</button>' +
      '<button type="button" class="amp-pill" style="border-color:rgba(16,185,129,.45);color:#34d399" onclick="MapPlus.openReportsModal()"><i class="fa-solid fa-file-chart-column"></i> Multi-Rapports</button>';
  }

  function decorateSidebarCheckboxes() {
    var list = $('mapTruckList');
    if (!list) return;
    list.querySelectorAll('.panel-truck-item').forEach(function (el) {
      var id = el.getAttribute('data-id');
      if (!id) return;
      var chk = el.querySelector('.amp-trk-chk');
      if (!chk) {
        chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'amp-trk-chk';
        chk.style.cssText = 'width:15px;height:15px;accent-color:#38bdf8;cursor:pointer;flex-shrink:0;margin:0;';
        chk.onclick = function (e) {
          e.stopPropagation();
          toggleTruck(id, chk.checked);
        };
        el.insertBefore(chk, el.firstChild);
      }
      chk.checked = S.selected.has(String(id));
      el.style.borderColor = chk.checked ? 'rgba(56,189,248,0.6)' : 'rgba(255,255,255,0.04)';
      el.style.background = chk.checked ? 'rgba(56,189,248,0.12)' : '';
    });
  }

  function applyMarkerVisibility() {
    var am = window.AlgeriaMap;
    if (!am || !am.markers) return;
    // Never un-hide live fleet markers while a truck history route playback is active!
    if (am.historyPoints && am.historyPoints.length > 0) {
      Object.keys(am.markers).forEach(function (id) {
        var mk = am.markers[id];
        var el = mk && mk.getElement ? mk.getElement() : null;
        if (el) el.style.display = 'none';
      });
      return;
    }
    var all = allTrucks();
    var byId = {};
    all.forEach(function (t) { byId[String(t.id || t.deviceId)] = t; });

    Object.keys(am.markers).forEach(function (id) {
      var mk = am.markers[id];
      var el = mk && mk.getElement ? mk.getElement() : null;
      if (!el) return;
      var t = byId[String(id)];
      var passHud = true;
      if (S.hudFilter === 'moving') passHud = t && (t.speed || 0) >= 1 && !t.isGpsCut;
      else if (S.hudFilter === 'low_fuel') passHud = t && (t.isCriticalFuel || t.isLowFuel || (Number(t.fuelPercentage) > 0 && Number(t.fuelPercentage) < 30));
      else if (S.hudFilter === 'vidange') passHud = t && t.vidange && t.vidange.alert;
      else if (S.hudFilter === 'gps_cut') passHud = t && t.isGpsCut;

      var isSel = S.selected.has(String(id));
      var visible = S.isolated
        ? (S.selected.size ? isSel : passHud)
        : passHud;
      el.style.display = visible ? '' : 'none';
      el.style.filter = isSel ? 'drop-shadow(0 0 8px #38bdf8)' : '';
      el.style.zIndex = isSel ? '15' : '';
    });
  }

  function updateDock() {
    ensureOverlays();
    var dock = $('ampSelectDock');
    if (!dock) return;
    var sel = getSelectedTrucks();
    if (!sel.length) {
      dock.style.display = 'none';
      return;
    }
    var totFuel = Math.round(sel.reduce(function (s, t) { return s + (Number(t.fuelLiters) || 0); }, 0));
    var movingN = sel.filter(function (t) { return (t.speed || 0) >= 1 && !t.isGpsCut; }).length;
    dock.style.display = 'flex';
    dock.innerHTML =
      '<div style="display:flex;align-items:center;gap:8px">' +
        '<span style="background:linear-gradient(135deg,#0284c7,#4f46e5);color:#fff;padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:900">' + sel.length + ' sélectionné(s)</span>' +
        '<span style="font-size:11px;color:#cbd5e1">⛽ <b>' + totFuel.toLocaleString('fr-FR') + ' L</b> · 🟢 ' + movingN + ' / ⏸ ' + (sel.length - movingN) + '</span>' +
      '</div>' +
      '<button type="button" class="amp-btn pri" onclick="MapPlus.fitSelected()"><i class="fa-solid fa-crosshairs"></i> Cadrer</button>' +
      '<button type="button" class="amp-btn" onclick="MapPlus.toggleIsolate()"><i class="fa-solid ' + (S.isolated ? 'fa-eye' : 'fa-filter') + '"></i> ' + (S.isolated ? 'Tout voir' : 'Isoler') + '</button>' +
      '<button type="button" class="amp-btn ok" onclick="MapPlus.openDestFuelModal()"><i class="fa-solid fa-gas-pump"></i> Calcul Gasoil Vers…</button>' +
      '<button type="button" class="amp-btn" onclick="MapPlus.overlayMultiTracks()"><i class="fa-solid fa-route"></i> Trajets 24h</button>' +
      '<button type="button" class="amp-btn" onclick="MapPlus.openReportsModal()"><i class="fa-solid fa-file-excel" style="color:#10b981"></i> Rapports</button>' +
      '<button type="button" class="amp-btn ai" onclick="MapPlus.askAiSelected()"><i class="fa-solid fa-wand-magic-sparkles"></i> IA</button>' +
      '<button type="button" class="amp-btn" style="color:#f87171" onclick="MapPlus.clearSelection()" title="Effacer sélection"><i class="fa-solid fa-xmark"></i></button>';
  }

  function toggleTruck(id, forceVal) {
    var k = String(id);
    var add = forceVal !== undefined ? !!forceVal : !S.selected.has(k);
    if (add) S.selected.add(k); else S.selected.delete(k);
    if (!S.selected.size) S.isolated = false;
    decorateSidebarCheckboxes();
    updateDock();
    applyMarkerVisibility();
  }

  function selectPreset(mode) {
    var all = allTrucks();
    S.selected.clear();
    all.forEach(function (t) {
      var id = String(t.id || t.deviceId);
      if (mode === 'all') S.selected.add(id);
      else if (mode === 'moving' && (t.speed || 0) >= 1 && !t.isGpsCut) S.selected.add(id);
      else if (mode === 'stopped' && ((t.speed || 0) < 1 || t.isGpsCut)) S.selected.add(id);
      else if (mode === 'low_fuel' && (t.isCriticalFuel || t.isLowFuel || (Number(t.fuelPercentage) > 0 && Number(t.fuelPercentage) < 30))) S.selected.add(id);
      else if (mode === 'vidange' && t.vidange && t.vidange.alert) S.selected.add(id);
    });
    decorateSidebarCheckboxes();
    updateDock();
    applyMarkerVisibility();
    if (S.selected.size) fitSelected();
    toast('✅ ' + S.selected.size + ' camion(s) sélectionné(s) sur la carte.', 'info');
  }

  function clearSelection() {
    S.selected.clear();
    S.isolated = false;
    clearMapExtraLines();
    var dr = $('ampDestDrawer'); if (dr) dr.style.display = 'none';
    decorateSidebarCheckboxes();
    updateDock();
    applyMarkerVisibility();
  }

  function fitSelected() {
    var am = window.AlgeriaMap;
    if (!am || !am.map || typeof mapboxgl === 'undefined') return;
    var sel = getSelectedTrucks().filter(function (t) { return t.coordinates && t.coordinates.lat && t.coordinates.lng; });
    if (!sel.length) return;
    if (sel.length === 1) {
      am.map.flyTo({ center: [sel[0].coordinates.lng, sel[0].coordinates.lat], zoom: 13 });
      return;
    }
    var bounds = new mapboxgl.LngLatBounds();
    sel.forEach(function (t) { bounds.extend([t.coordinates.lng, t.coordinates.lat]); });
    am.map.fitBounds(bounds, { padding: 90, maxZoom: 14, duration: 900 });
  }

  function toggleIsolate() {
    S.isolated = !S.isolated;
    updateDock();
    applyMarkerVisibility();
  }

  function setHudFilter(k) {
    S.hudFilter = (S.hudFilter === k && k !== 'all') ? 'all' : k;
    updateHud();
    applyMarkerVisibility();
  }

  // ─────────────── MULTI-TRUCK DESTINATION DISTANCE & FUEL CALCULATOR ───────────────
  function clearMapExtraLines() {
    var am = window.AlgeriaMap;
    if (!am || !am.map) return;
    ['amp-dest-lines', 'amp-dest-point'].forEach(function (id) {
      if (am.map.getLayer(id)) am.map.removeLayer(id);
      if (am.map.getSource(id)) am.map.removeSource(id);
    });
    S.multiTrackIds.forEach(function (id) {
      if (am.map.getLayer(id)) am.map.removeLayer(id);
      if (am.map.getSource(id)) am.map.removeSource(id);
    });
    S.multiTrackIds = [];
    (S.stopMarkers || []).forEach(function (m) { try { m.remove(); } catch (_) {} });
    S.stopMarkers = [];
  }

  function closeModal() { var e = $('ampOv'); if (e) e.remove(); }
  function openModal(html) {
    closeModal();
    var ov = document.createElement('div');
    ov.id = 'ampOv'; ov.className = 'amp-ov';
    ov.onclick = function (e) { if (e.target === ov) closeModal(); };
    ov.innerHTML = '<div class="amp-dlg">' + html + '</div>';
    document.body.appendChild(ov);
  }

  function openDestFuelModal() {
    var sel = getSelectedTrucks();
    var targets = sel.length ? sel : allTrucks();
    var sites = (typeof FLEET_CONFIG !== 'undefined' && Array.isArray(FLEET_CONFIG.CUSTOM_LOCATIONS)) ? FLEET_CONFIG.CUSTOM_LOCATIONS : [];
    var opts = '<optgroup label="🏭 Sites Personnalisés">' +
      sites.map(function (s) { return '<option value="site:' + s.lat + ',' + s.lng + '|' + esc(s.name) + '">🏭 ' + esc(s.name) + '</option>'; }).join('') +
      '</optgroup><optgroup label="🇩🇿 Wilayas &amp; Villes d\'Algérie">' +
      WILAYAS.map(function (w) { return '<option value="wil:' + w.lat + ',' + w.lng + '|' + esc(w.n) + '"' + (w.n === 'Biskra' ? ' selected' : '') + '>📍 ' + esc(w.n) + '</option>'; }).join('') +
      '</optgroup>';

    openModal(
      '<h3 style="margin:0 0 6px"><i class="fa-solid fa-gas-pump" style="color:#10b981"></i> Calcul Trajet &amp; Gasoil Multi-Camions (' + targets.length + ' camions)</h3>' +
      '<div style="font-size:12px;color:var(--text-muted);margin-bottom:14px">Calcule la distance routière estimée, la consommation exacte (L/100km par camion), le gasoil à ajouter et trace les liaisons sur la carte.</div>' +
      '<label style="display:block;font-size:11px;font-weight:700;color:var(--text-muted);margin-bottom:4px">Destination (Wilaya ou Site)</label>' +
      '<select id="ampDestSel" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-deep,#0a101d);color:var(--text-primary);font-size:13px">' + opts + '</select>' +
      '<label style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer;font-size:12.5px"><input id="ampRoundTrip" type="checkbox" style="width:16px;height:16px;accent-color:#10b981"> <b>Aller-Retour (×2 distance &amp; gasoil)</b></label>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:16px;flex-wrap:wrap">' +
        '<button class="amp-btn pri" onclick="MapPlus.openProMultiDest()"><i class="fa-solid fa-route"></i> Mode Multi-Destinations Pro</button>' +
        '<div style="display:flex;gap:8px">' +
          '<button class="amp-btn" onclick="MapPlus.closeModal()">Annuler</button>' +
          '<button class="amp-btn ok" onclick="MapPlus.runDestFuelCalc()"><i class="fa-solid fa-calculator"></i> Calculer &amp; Afficher sur Carte</button>' +
        '</div>' +
      '</div>'
    );
  }

  function normText(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  function truckCodeKey(s) {
    var m = normText(s).replace(/\s+/g, '').match(/^t0*(\d+)$/);
    return m ? ('t' + parseInt(m[1], 10)) : '';
  }

  function matchTruckIdsByNames(names) {
    var list = allTrucks();
    var ids = [];
    var seen = new Set();
    var addId = function (t) {
      var id = String(t.id || t.deviceId || '');
      if (id && !seen.has(id)) { seen.add(id); ids.push(id); }
    };
    (names || []).forEach(function (raw) {
      var q = normText(raw);
      if (!q) return;
      var qc = q.replace(/\s+/g, '');
      var qCode = truckCodeKey(qc);
      var qEsc = qc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var boundaryRe = new RegExp('(^|[^a-z0-9])' + qEsc + '([^a-z0-9]|$)', 'i');

      // Pass 1: Strict exact / code-token match (T01 NEVER matches T010)
      var exact = list.filter(function (t) {
        var tn = normText(t.name);
        var tc = tn.replace(/\s+/g, '');
        if (String(t.id || t.deviceId) === String(raw).trim() || tc === qc || tn === q) return true;
        if (qCode) {
          var firstTok = tn.split(/[\s\-_/]+/)[0] || '';
          if (truckCodeKey(tc) === qCode || truckCodeKey(firstTok) === qCode) return true;
        }
        return boundaryRe.test(tn);
      });
      if (exact.length) { exact.forEach(addId); return; }

      // Pass 2: Fallback substring match
      list.filter(function (t) {
        var tn = normText(t.name);
        return tn.indexOf(q) >= 0 || tn.replace(/\s+/g, '').indexOf(qc) >= 0;
      }).forEach(addId);
    });
    return ids;
  }

  function computeAndRenderDest(dLat, dLng, dName, rt, explicitTargets) {
    var targets = (Array.isArray(explicitTargets) && explicitTargets.length) ? explicitTargets : getSelectedTrucks();
    if (!targets.length && !Array.isArray(explicitTargets)) targets = allTrucks();
    if (!targets.length) { toast('Aucun camion correspondant trouvé pour le calcul.', 'warning'); return; }

    var priceL = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG.fuelPricePerLiter) || 29;
    var rows = targets.filter(function (t) { return t.coordinates && t.coordinates.lat && t.coordinates.lng; }).map(function (t, idx) {
      var cfg = typeof getTruckConfig === 'function' ? getTruckConfig(t.id) : {};
      var conso = Math.max(12, Number(cfg.fuelConsumption || cfg.consumption || 35));
      var margin = Number(cfg.securityMarginLiters || 80);
      var crowKm = haversineKm(t.coordinates.lat, t.coordinates.lng, dLat, dLng);
      var roadKm = Math.round(crowKm * 1.24 * (rt ? 2 : 1));
      var neededL = Math.round((roadKm / 100) * conso);
      var currentL = Math.round(Number(t.fuelLiters) || 0);
      var deltaL = currentL - neededL;
      var toAddL = Math.max(0, (neededL + margin) - currentL);
      var status = deltaL >= margin ? 'OK' : (deltaL >= 0 ? 'JUSTE' : 'PLEIN REQUIS');
      return {
        id: String(t.id), name: t.name, lat: t.coordinates.lat, lng: t.coordinates.lng,
        from: (t.location && t.location.city) || '—',
        distKm: roadKm, hours: (roadKm / 65).toFixed(1),
        conso: conso, currentL: currentL, neededL: neededL,
        deltaL: deltaL, toAddL: toAddL, costDa: Math.round(neededL * priceL),
        status: status, color: LINE_COLORS[idx % LINE_COLORS.length]
      };
    }).sort(function (a, b) { return a.distKm - b.distKm; });

    S.destCalc = { name: dName, lat: dLat, lng: dLng, roundTrip: rt, rows: rows };

    // Draw lines on Mapbox map
    var am = window.AlgeriaMap;
    if (am && am.map && am.map.isStyleLoaded && am.map.isStyleLoaded()) {
      clearMapExtraLines();
      var features = rows.map(function (r) {
        return {
          type: 'Feature',
          properties: { color: r.color, name: r.name },
          geometry: { type: 'LineString', coordinates: [[r.lng, r.lat], [dLng, dLat]] }
        };
      });
      am.map.addSource('amp-dest-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: features } });
      am.map.addLayer({
        id: 'amp-dest-lines', type: 'line', source: 'amp-dest-lines',
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1.5], 'line-opacity': 0.9 }
      });
      am.map.addSource('amp-dest-point', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'Point', coordinates: [dLng, dLat] }, properties: { title: dName } }
      });
      am.map.addLayer({
        id: 'amp-dest-point', type: 'circle', source: 'amp-dest-point',
        paint: { 'circle-radius': 9, 'circle-color': '#ef4444', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' }
      });
      if (typeof mapboxgl !== 'undefined') {
        var b = new mapboxgl.LngLatBounds();
        b.extend([dLng, dLat]);
        rows.forEach(function (r) { b.extend([r.lng, r.lat]); });
        am.map.fitBounds(b, { padding: 80, duration: 900 });
      }
    }

    var dr = $('ampDestDrawer');
    if (dr) {
      var totNeed = rows.reduce(function (s, r) { return s + r.neededL; }, 0);
      var totAdd = rows.reduce(function (s, r) { return s + r.toAddL; }, 0);
      dr.style.display = 'block';
      dr.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">' +
          '<div><b style="font-size:14px;color:#38bdf8">🛣️ Vers ' + esc(dName) + (rt ? ' (Aller-Retour)' : '') + '</b>' +
          '<div style="font-size:11px;color:#94a3b8">' + rows.length + ' camions · Total requis: <b style="color:#f8fafc">' + totNeed + ' L</b> · À ajouter: <b style="color:#f59e0b">' + totAdd + ' L</b></div></div>' +
          '<button class="amp-mini" onclick="MapPlus.closeDestDrawer()">✕</button>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px">' +
          rows.map(function (r) {
            var stCol = r.status === 'OK' ? '#10b981' : (r.status === 'JUSTE' ? '#f59e0b' : '#ef4444');
            return '<div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-left:4px solid ' + r.color + ';border-radius:10px;padding:8px 10px;font-size:11.5px">' +
              '<div style="display:flex;justify-content:space-between;align-items:center"><b>' + esc(r.name) + '</b><span style="color:' + stCol + ';font-weight:900;font-size:10px">' + r.status + '</span></div>' +
              '<div style="color:#94a3b8;font-size:10.5px;margin:2px 0">Depuis ' + esc(r.from) + ' · <b>' + r.distKm + ' km</b> (~' + r.hours + 'h) · ' + r.conso + ' L/100</div>' +
              '<div style="display:flex;justify-content:space-between;margin-top:4px">' +
                '<span>Requis: <b style="color:#38bdf8">' + r.neededL + ' L</b></span>' +
                '<span>Réservoir: <b>' + r.currentL + ' L</b></span>' +
                '<span>' + (r.toAddL > 0 ? '<b style="color:#f59e0b">+' + r.toAddL + ' L à faire</b>' : '<b style="color:#10b981">Suffisant</b>') + '</span>' +
              '</div></div>';
          }).join('') +
        '</div>' +
        '<div style="display:flex;gap:6px;margin-top:10px">' +
          '<button class="amp-btn ok" style="flex:1;justify-content:center" onclick="MapPlus.exportDestExcel()"><i class="fa-solid fa-file-excel"></i> Exporter Excel (.xlsx)</button>' +
          '<button class="amp-btn ai" onclick="MapPlus.askAiDest()"><i class="fa-solid fa-robot"></i> IA</button>' +
        '</div>';
    }
  }

  function runDestFuelCalc() {
    var raw = $('ampDestSel') ? $('ampDestSel').value : '';
    var rt = $('ampRoundTrip') ? $('ampRoundTrip').checked : false;
    closeModal();
    var m = raw.match(/^(?:site|wil):([-\d.]+),([-\d.]+)\|(.*)$/);
    if (!m) return;
    computeAndRenderDest(parseFloat(m[1]), parseFloat(m[2]), m[3], rt, null);
  }

  function resolveDestinationCoords(destQuery) {
    var q = normText(destQuery);
    if (!q) return null;
    var sites = (typeof FLEET_CONFIG !== 'undefined' && Array.isArray(FLEET_CONFIG.CUSTOM_LOCATIONS)) ? FLEET_CONFIG.CUSTOM_LOCATIONS : [];
    for (var i = 0; i < sites.length; i++) {
      var sn = normText(sites[i].name);
      if (sn && (sn === q || sn.indexOf(q) >= 0 || q.indexOf(sn) >= 0)) {
        return { lat: parseFloat(sites[i].lat), lng: parseFloat(sites[i].lng), name: sites[i].name };
      }
    }
    for (var j = 0; j < WILAYAS.length; j++) {
      var wn = normText(WILAYAS[j].n);
      if (wn === q || wn.indexOf(q) >= 0 || q.indexOf(wn) >= 0) {
        return { lat: WILAYAS[j].lat, lng: WILAYAS[j].lng, name: WILAYAS[j].n };
      }
    }
    return null;
  }

  function drawTripForTrucks(names, destination, roundTrip) {
    var matchedCount = selectByNames(names, { isolate: true, fit: false });
    if (Array.isArray(names) && names.length && !matchedCount) {
      toast('Camion(s) introuvable(s) sur la carte : ' + names.join(', '), 'warning');
      return false;
    }
    var dest = resolveDestinationCoords(destination);
    if (!dest) {
      toast('Destination introuvable sur la carte : ' + destination, 'warning');
      return false;
    }
    var targets = getSelectedTrucks();
    computeAndRenderDest(dest.lat, dest.lng, dest.name, !!roundTrip, targets);
    applyMarkerVisibility();
    return true;
  }

  function openProMultiDest() {
    closeModal();
    var ids = Array.from(S.selected);
    if (window.FuelCenter && typeof window.FuelCenter.openPlannerFor === 'function') {
      window.FuelCenter.openPlannerFor(ids);
    }
  }

  function drawMultiStopRoute(payload) {
    if (!payload || !Array.isArray(payload.routes) || !payload.routes.length) return;
    if (payload.truckNames && payload.truckNames.length) {
      selectByNames(payload.truckNames, { isolate: true, fit: false });
    }
    var am = window.AlgeriaMap;
    if (!am || !am.map) return;
    clearMapExtraLines();

    var bounds = typeof mapboxgl !== 'undefined' ? new mapboxgl.LngLatBounds() : null;
    payload.routes.forEach(function (rt, idx) {
      if (!Array.isArray(rt.coords) || rt.coords.length < 2) return;
      var lid = 'amp-mstop-' + idx;
      am.map.addSource(lid, { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: rt.coords } } });
      am.map.addLayer({
        id: lid, type: 'line', source: lid,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': rt.color || LINE_COLORS[idx % LINE_COLORS.length], 'line-width': 4, 'line-opacity': 0.92 }
      });
      S.multiTrackIds.push(lid);
      if (bounds) rt.coords.forEach(function (c) { bounds.extend(c); });
    });

    if (typeof mapboxgl !== 'undefined' && Array.isArray(payload.stops)) {
      payload.stops.forEach(function (st, idx) {
        if (!Number.isFinite(st.lat) || !Number.isFinite(st.lng)) return;
        var el = document.createElement('div');
        el.style.cssText = 'width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,#ef4444,#f97316);color:#fff;font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.45);cursor:pointer';
        el.textContent = String(idx + 1);
        var mk = new mapboxgl.Marker(el)
          .setLngLat([st.lng, st.lat])
          .setPopup(new mapboxgl.Popup({ offset: 18 }).setHTML('<b>Étape ' + (idx + 1) + ' — ' + esc(st.name) + '</b>'))
          .addTo(am.map);
        S.stopMarkers.push(mk);
        if (bounds) bounds.extend([st.lng, st.lat]);
      });
    }
    if (bounds) am.map.fitBounds(bounds, { padding: 80, duration: 900 });
    applyMarkerVisibility();
    toast('🗺️ Itinéraire Multi-Destinations isolé affiché sur la carte !', 'success');
  }

  function closeDestDrawer() {
    clearMapExtraLines();
    var dr = $('ampDestDrawer'); if (dr) dr.style.display = 'none';
  }

  async function overlayMultiTracks() {
    var sel = getSelectedTrucks().slice(0, 6);
    if (!sel.length) { toast('Sélectionnez au moins 1 camion.', 'warning'); return; }
    var am = window.AlgeriaMap;
    if (!am || !am.map) return;
    clearMapExtraLines();
    toast('🛰️ Chargement des trajectoires 24h pour ' + sel.length + ' camion(s)…', 'info');

    var base = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || '';
    var code = localStorage.getItem('fleetAccessCode') || '';
    var toStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    var fromStr = new Date(Date.now() - 24 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
    var bounds = typeof mapboxgl !== 'undefined' ? new mapboxgl.LngLatBounds() : null;
    var loaded = 0;

    for (var i = 0; i < sel.length; i++) {
      var t = sel[i];
      try {
        var r = await fetch(base + '/api/history?id=' + encodeURIComponent(t.id) + '&from=' + encodeURIComponent(fromStr) + '&to=' + encodeURIComponent(toStr), {
          headers: { 'x-access-code': code }
        });
        if (!r.ok) continue;
        var pts = await r.json();
        var coords = (Array.isArray(pts) ? pts : []).map(function (p) { return [parseFloat(p.lng), parseFloat(p.lat)]; }).filter(function (c) { return Number.isFinite(c[0]) && Number.isFinite(c[1]) && c[0] !== 0; });
        if (coords.length < 2) continue;
        var lid = 'amp-track-' + t.id;
        am.map.addSource(lid, { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } } });
        am.map.addLayer({ id: lid, type: 'line', source: lid, paint: { 'line-color': LINE_COLORS[i % LINE_COLORS.length], 'line-width': 3.5, 'line-opacity': 0.88 } });
        S.multiTrackIds.push(lid);
        if (bounds) coords.forEach(function (c) { bounds.extend(c); });
        loaded++;
      } catch (_) {}
    }
    if (loaded && bounds) am.map.fitBounds(bounds, { padding: 70, duration: 900 });
    toast(loaded ? ('✅ ' + loaded + ' trajectoire(s) 24h affichée(s) sur la carte !') : 'Aucun historique 24h trouvé.', loaded ? 'success' : 'warning');
  }

  // ─────────────── MULTI-REPORTS EXPRESS (EXCELJS & PDF) ───────────────
  function openReportsModal() {
    var sel = getSelectedTrucks();
    var scopeLbl = sel.length ? (sel.length + ' camion(s) sélectionné(s)') : ('Toute la flotte (' + allTrucks().length + ' camions)');
    openModal(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">' +
        '<div><h3 style="margin:0"><i class="fa-solid fa-file-chart-column" style="color:#38bdf8"></i> Centre Multi-Rapports Carte</h3>' +
        '<div style="font-size:12px;color:var(--text-muted);margin-top:2px">Périmètre : <b style="color:#38bdf8">' + scopeLbl + '</b></div></div>' +
        '<button class="amp-btn" onclick="MapPlus.closeModal()">✕</button>' +
      '</div>' +
      '<div style="display:grid;gap:10px">' +
        '<div class="amp-rep-card" onclick="MapPlus.exportExcelReport(\'live\')">' +
          '<i class="fa-solid fa-location-crosshairs" style="font-size:22px;color:#38bdf8"></i>' +
          '<div><b>Rapport Position &amp; Télémétrie Live (.xlsx)</b><div style="font-size:11.5px;color:var(--text-muted)">Positions GPS, wilayas, vitesses, statuts, chauffeurs, remorques, immatriculations</div></div>' +
        '</div>' +
        '<div class="amp-rep-card" onclick="MapPlus.exportExcelReport(\'fuel\')">' +
          '<i class="fa-solid fa-gas-pump" style="font-size:22px;color:#10b981"></i>' +
          '<div><b>Rapport Carburant &amp; Autonomie Flotte (.xlsx)</b><div style="font-size:11.5px;color:var(--text-muted)">Litres actuels, %, capacité réservoir, conso L/100km, autonomie km restante, alertes</div></div>' +
        '</div>' +
        '<div class="amp-rep-card" onclick="MapPlus.exportExcelReport(\'vidange\')">' +
          '<i class="fa-solid fa-oil-can" style="font-size:22px;color:#f59e0b"></i>' +
          '<div><b>Rapport État Vidanges &amp; Échéances (.xlsx)</b><div style="font-size:11.5px;color:var(--text-muted)">Compteurs km, prochaines échéances, retards &amp; priorités d\'entretien</div></div>' +
        '</div>' +
        '<div class="amp-rep-card" onclick="MapPlus.exportPdfSummary()">' +
          '<i class="fa-solid fa-file-pdf" style="font-size:22px;color:#ef4444"></i>' +
          '<div><b>Synthèse Exécutive Multi-Camions (.pdf)</b><div style="font-size:11.5px;color:var(--text-muted)">Document PDF prêt à imprimer/partager avec tableau complet de la sélection</div></div>' +
        '</div>' +
        '<div class="amp-rep-card" onclick="MapPlus.closeModal();MapPlus.openDestFuelModal()">' +
          '<i class="fa-solid fa-route" style="font-size:22px;color:#a855f7"></i>' +
          '<div><b>Simulateur Distance &amp; Gasoil Multi-Camions vers Destination</b><div style="font-size:11.5px;color:var(--text-muted)">Calcule le gasoil nécessaire vers n\'importe quelle wilaya/site + Export Excel</div></div>' +
        '</div>' +
      '</div>'
    );
  }

  async function saveWorkbook(wb, filename) {
    var buf = await wb.xlsx.writeBuffer();
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('✅ ' + filename + ' téléchargé !', 'success');
  }

  async function exportExcelReport(kind) {
    if (typeof ExcelJS === 'undefined') { toast('ExcelJS non chargé.', 'error'); return; }
    closeModal();
    var targets = getSelectedTrucks();
    if (!targets.length) targets = allTrucks();
    var dbCache = (window.ui && window.ui.truckDbCache) || [];
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet(kind === 'fuel' ? 'Carburant & Autonomie' : (kind === 'vidange' ? 'Vidanges' : 'Position Live'));

    if (kind === 'fuel') {
      ws.columns = [
        { header: 'Camion', key: 'n', width: 16 }, { header: 'Carburant (L)', key: 'l', width: 15 },
        { header: 'Niveau (%)', key: 'p', width: 13 }, { header: 'Capacité (L)', key: 'cap', width: 14 },
        { header: 'Conso (L/100)', key: 'c', width: 14 }, { header: 'Autonomie Est. (km)', key: 'r', width: 20 },
        { header: 'Localisation', key: 'loc', width: 28 }, { header: 'Alerte', key: 'al', width: 16 }
      ];
      targets.forEach(function (t) {
        var cfg = typeof getTruckConfig === 'function' ? getTruckConfig(t.id) : {};
        var conso = Math.max(12, Number(cfg.fuelConsumption || 35));
        ws.addRow({
          n: t.name, l: Math.round(t.fuelLiters || 0), p: Math.round(t.fuelPercentage || 0),
          cap: cfg.fuelTankCapacity || 600, c: conso,
          r: Math.round(((t.fuelLiters || 0) / conso) * 100),
          loc: t.location ? (t.location.city + ', ' + t.location.wilaya) : '—',
          al: t.isCriticalFuel ? 'CRITIQUE' : (t.isLowFuel ? 'BAS' : 'OK')
        });
      });
    } else if (kind === 'vidange') {
      ws.columns = [
        { header: 'Camion', key: 'n', width: 16 }, { header: 'Compteur (km)', key: 'o', width: 16 },
        { header: 'Prochaine Vidange (km)', key: 'nx', width: 22 }, { header: 'Reste / Retard (km)', key: 'rem', width: 20 },
        { header: 'Statut', key: 'st', width: 16 }, { header: 'Localisation', key: 'loc', width: 28 }
      ];
      targets.forEach(function (t) {
        var v = t.vidange || {};
        ws.addRow({
          n: t.name, o: Math.round(t.odometer || 0), nx: v.nextKm || 0, rem: v.kmUntilNext || 0,
          st: (v.kmUntilNext < 0) ? 'EN RETARD' : (v.alert ? 'ALERTE' : 'OK'),
          loc: t.location ? (t.location.city + ', ' + t.location.wilaya) : '—'
        });
      });
    } else {
      ws.columns = [
        { header: 'Camion', key: 'n', width: 16 }, { header: 'Immatriculation', key: 'imm', width: 18 },
        { header: 'Chauffeur', key: 'drv', width: 20 }, { header: 'Remorque', key: 'tr', width: 16 },
        { header: 'Statut', key: 'st', width: 14 }, { header: 'Vitesse (km/h)', key: 'sp', width: 15 },
        { header: 'Carburant (L)', key: 'fl', width: 14 }, { header: 'Compteur (km)', key: 'od', width: 16 },
        { header: 'Ville / Zone', key: 'city', width: 26 }, { header: 'Wilaya', key: 'wil', width: 18 }
      ];
      targets.forEach(function (t) {
        var db = dbCache.find(function (d) { return String(d.deviceId) === String(t.id); }) || {};
        ws.addRow({
          n: t.name, imm: db.immatriculation || '', drv: db.driverName || '', tr: db.trailer || '',
          st: t.isGpsCut ? 'Coupure GPS' : ((t.speed || 0) >= 1 ? 'En Route' : 'Arrêté'),
          sp: Math.round(t.speed || 0), fl: Math.round(t.fuelLiters || 0), od: Math.round(t.odometer || 0),
          city: (t.location && t.location.city) || '—', wil: (t.location && t.location.wilaya) || '—'
        });
      });
    }
    var hdr = ws.getRow(1);
    hdr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
    await saveWorkbook(wb, 'Rapport_Carte_' + kind + '_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  }

  async function exportDestExcel() {
    if (!S.destCalc || typeof ExcelJS === 'undefined') return;
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('Trajet vers ' + S.destCalc.name.slice(0, 20));
    ws.columns = [
      { header: 'Camion', key: 'name', width: 15 }, { header: 'Position Actuelle', key: 'from', width: 24 },
      { header: 'Destination', key: 'dest', width: 20 }, { header: 'Distance (km)', key: 'distKm', width: 15 },
      { header: 'Durée Est. (h)', key: 'hours', width: 14 }, { header: 'Conso (L/100)', key: 'conso', width: 14 },
      { header: 'Gasoil Requis (L)', key: 'neededL', width: 18 }, { header: 'Gasoil Actuel (L)', key: 'currentL', width: 18 },
      { header: 'À Ajouter (L)', key: 'toAddL', width: 15 }, { header: 'Coût Est. (DA)', key: 'costDa', width: 16 },
      { header: 'Verdict', key: 'status', width: 16 }
    ];
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };
    S.destCalc.rows.forEach(function (r) { ws.addRow(Object.assign({ dest: S.destCalc.name + (S.destCalc.roundTrip ? ' (A/R)' : '') }, r)); });
    await saveWorkbook(wb, 'Calcul_Gasoil_vers_' + S.destCalc.name.replace(/\s+/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  }

  function exportPdfSummary() {
    closeModal();
    if (!window.jspdf || !window.jspdf.jsPDF) { toast('jsPDF indisponible.', 'error'); return; }
    var targets = getSelectedTrucks();
    if (!targets.length) targets = allTrucks();
    var doc = new window.jspdf.jsPDF('l', 'mm', 'a4');
    doc.setFontSize(15);
    doc.text('Douroub FleetOS — Rapport Multi-Camions Carte (' + targets.length + ' véhicules)', 14, 15);
    doc.setFontSize(9);
    doc.text('Généré le ' + new Date().toLocaleString('fr-FR'), 14, 21);
    doc.autoTable({
      startY: 26,
      head: [['Camion', 'Statut', 'Vitesse', 'Carburant', 'Compteur km', 'Localisation', 'Vidange']],
      body: targets.map(function (t) {
        return [
          t.name,
          t.isGpsCut ? 'Coupure GPS' : ((t.speed || 0) >= 1 ? 'En Route' : 'Arrêté'),
          Math.round(t.speed || 0) + ' km/h',
          Math.round(t.fuelLiters || 0) + ' L (' + Math.round(t.fuelPercentage || 0) + '%)',
          Math.round(t.odometer || 0).toLocaleString('fr-FR'),
          t.location ? (t.location.city + ', ' + t.location.wilaya) : '—',
          (t.vidange && t.vidange.alert) ? 'ALERTE (' + t.vidange.kmUntilNext + ' km)' : 'OK'
        ];
      }),
      styles: { fontSize: 8.5 }
    });
    doc.save('Rapport_Carte_Flotte_' + new Date().toISOString().slice(0, 10) + '.pdf');
    toast('✅ PDF téléchargé !', 'success');
  }

  function askAiSelected() {
    var sel = getSelectedTrucks();
    var names = sel.map(function (t) { return t.name; }).join(', ');
    if (window.FleetAIChat) {
      window.FleetAIChat.openWithPrompt('Analyse les camions suivants : ' + names + '. Où sont-ils actuellement, quel est leur niveau de carburant, autonomie et état vidange ?');
    }
  }

  function askAiDest() {
    if (!S.destCalc || !window.FleetAIChat) return;
    var names = S.destCalc.rows.map(function (r) { return r.name; }).join(', ');
    window.FleetAIChat.openWithPrompt('Combien de gasoil faut-il pour envoyer ' + names + ' vers ' + S.destCalc.name + (S.destCalc.roundTrip ? ' en aller-retour' : '') + ' et génère-moi un fichier Excel détaillé ?');
  }

  function selectByNames(names, opts) {
    opts = opts || {};
    var shouldIsolate = opts.isolate !== false;
    var am = window.AlgeriaMap;
    if (am && am.historyPoints && am.historyPoints.length && typeof am.clearHistory === 'function') {
      am.clearHistory();
    }
    var ids = matchTruckIdsByNames(names);
    S.selected.clear();
    ids.forEach(function (id) { S.selected.add(String(id)); });
    S.hudFilter = 'all';
    S.isolated = !!(shouldIsolate && S.selected.size > 0);
    if (am && S.isolated) am.selectedTruck = null;
    clearMapExtraLines();
    decorateSidebarCheckboxes();
    updateHud();
    updateDock();
    applyMarkerVisibility();
    if (opts.fit !== false && S.selected.size) fitSelected();
    // Re-apply shortly after in case Mapbox/markers finish rendering after tab switch
    setTimeout(function () {
      applyMarkerVisibility();
      if (opts.fit !== false && S.selected.size) fitSelected();
    }, 380);
    if (S.selected.size === 1 && am && am.markers) {
      var soleId = ids[0];
      var mk = am.markers[soleId];
      if (mk && mk.getPopup && mk.getPopup() && !mk.getPopup().isOpen()) {
        try { mk.togglePopup(); } catch (_) {}
      }
    }
    return S.selected.size;
  }

  function hookMap() {
    ensureOverlays();
    updateHud();
    if (window.AlgeriaMap && !window.AlgeriaMap._plusHooked) {
      window.AlgeriaMap._plusHooked = true;
      var origList = window.AlgeriaMap.updatePanelTruckList.bind(window.AlgeriaMap);
      window.AlgeriaMap.updatePanelTruckList = function (trucks) {
        var r = origList(trucks);
        decorateSidebarCheckboxes();
        updateHud();
        updateDock();
        applyMarkerVisibility();
        return r;
      };
      if (typeof window.AlgeriaMap.updateMarkers === 'function') {
        var origUpd = window.AlgeriaMap.updateMarkers.bind(window.AlgeriaMap);
        window.AlgeriaMap.updateMarkers = function (trucks) {
          var r = origUpd(trucks);
          decorateSidebarCheckboxes();
          updateHud();
          updateDock();
          applyMarkerVisibility();
          return r;
        };
      }
    }
    setInterval(function () {
      if ($('gpsMapLayout') && $('gpsMapLayout').style.display !== 'none') {
        updateHud();
        decorateSidebarCheckboxes();
        if (S.isolated && S.selected.size) applyMarkerVisibility();
      }
    }, 5000);
  }

  function applyTrafficLayer() {
    var am = window.AlgeriaMap;
    var map = am && am.map;
    if (!map) return;
    var SRC = 'mapbox-live-traffic-src';
    var LYR = 'mapbox-live-traffic-layer';
    try {
      if (!S.trafficOn) {
        if (map.getLayer(LYR)) map.setLayoutProperty(LYR, 'visibility', 'none');
        return;
      }
      if (!map.getSource(SRC)) {
        map.addSource(SRC, { type: 'vector', url: 'mapbox://mapbox.mapbox-traffic-v1' });
      }
      if (!map.getLayer(LYR)) {
        map.addLayer({
          id: LYR,
          type: 'line',
          source: SRC,
          'source-layer': 'traffic',
          layout: { 'line-join': 'round', 'line-cap': 'round', visibility: 'visible' },
          paint: {
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.6, 12, 3.6, 16, 6],
            'line-opacity': 0.85,
            'line-color': ['match', ['get', 'congestion'],
              'low', '#22c55e',
              'moderate', '#f59e0b',
              'heavy', '#ea580c',
              'severe', '#dc2626',
              '#38bdf8'
            ]
          }
        });
      } else {
        map.setLayoutProperty(LYR, 'visibility', 'visible');
      }
    } catch (_) {}
  }

  function toggleTraffic() {
    S.trafficOn = !S.trafficOn;
    var am = window.AlgeriaMap;
    var map = am && am.map;
    if (map && !map.__ampTrafficStyledHook) {
      map.__ampTrafficStyledHook = true;
      map.on('style.load', function () { if (S.trafficOn) setTimeout(applyTrafficLayer, 200); });
    }
    applyTrafficLayer();
    updateHud();
    toast(S.trafficOn ? '🚦 Trafic Live Mapbox activé (Vert = fluide · Orange/Rouge = bouchon)' : '🚦 Trafic Live masqué', 'info');
  }

  window.MapPlus = {
    toggleTruck: toggleTruck,
    toggleTraffic: toggleTraffic,
    selectPreset: selectPreset,
    clearSelection: clearSelection,
    fitSelected: fitSelected,
    toggleIsolate: toggleIsolate,
    setHudFilter: setHudFilter,
    openDestFuelModal: openDestFuelModal,
    runDestFuelCalc: runDestFuelCalc,
    drawTripForTrucks: drawTripForTrucks,
    openProMultiDest: openProMultiDest,
    drawMultiStopRoute: drawMultiStopRoute,
    closeDestDrawer: closeDestDrawer,
    overlayMultiTracks: overlayMultiTracks,
    openReportsModal: openReportsModal,
    exportExcelReport: exportExcelReport,
    exportDestExcel: exportDestExcel,
    exportPdfSummary: exportPdfSummary,
    askAiSelected: askAiSelected,
    askAiDest: askAiDest,
    closeModal: closeModal,
    getSelectedNames: function () { return getSelectedTrucks().map(function (t) { return t.name; }); },
    selectByNames: selectByNames,
    isolateByNames: function (names) { return selectByNames(names, { isolate: true }); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(hookMap, 600); });
  else setTimeout(hookMap, 600);
})();
