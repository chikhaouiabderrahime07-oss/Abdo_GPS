/* ═══════════════════════════════════════════════════════════════════════
 * fuel-center.js — Espace Carburants Pro & Planificateur Multi-Destinations
 * - Complete modern rework of #fuelSection (Glassmorphic KPIs, Cards & Table)
 * - Smart Multi-Destination & Multi-Truck Engine:
 *   • Unified Search (Custom Sites + 58 Wilayas/Hubs + Live Algeria Geocoding)
 *   • Ordered Unlimited Waypoints + ↑/↓ Reorder + TSP Shortest-Order Optimizer
 *   • Real OSRM Multi-Leg Road Routing + Step-by-Step Fuel Tank Simulation
 *   • Isolated Map Polyline Drawing + Multi-Sheet Excel + PDF + WhatsApp
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var PLACES = [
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
    { n: 'Timimoun', lat: 29.2631, lng: 0.2309 }, { n: 'Bordj Badji Mokhtar', lat: 21.3278, lng: 0.9553 },
    { n: 'Ouled Djellal', lat: 34.4333, lng: 5.0667 }, { n: 'Béni Abbès', lat: 30.1322, lng: -2.1667 },
    { n: 'In Salah', lat: 27.1935, lng: 2.4607 }, { n: 'In Guezzam', lat: 19.5686, lng: 5.7722 },
    { n: 'Touggourt', lat: 33.1053, lng: 6.0580 }, { n: 'Djanet', lat: 24.5542, lng: 9.4847 },
    { n: 'El M\'Ghair', lat: 33.9506, lng: 5.9242 }, { n: 'El Meniaa', lat: 30.5833, lng: 2.8833 },
    { n: 'Hassi Messaoud', lat: 31.6804, lng: 6.0729 }, { n: 'Hassi R\'Mel', lat: 32.9278, lng: 3.2719 },
    { n: 'El Eulma', lat: 36.1528, lng: 5.6902 }, { n: 'Barika', lat: 35.3890, lng: 5.3658 },
    { n: 'Tolga', lat: 34.7222, lng: 5.3785 }, { n: 'Boussaâda', lat: 35.2092, lng: 4.1794 },
    { n: 'Aïn Oussera', lat: 35.4514, lng: 2.9058 }, { n: 'Arzew', lat: 35.8505, lng: -0.3180 }
  ];

  var ROUTE_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#22d3ee', '#84cc16', '#f97316'];

  var S = {
    subTab: 'live',          // 'live' | 'planner'
    viewMode: 'cards',       // 'cards' | 'table'
    filter: 'all',           // 'all' | 'critical' | 'warning' | 'normal' | 'gps_cut'
    sortBy: 'pct_asc',       // 'pct_asc' | 'pct_desc' | 'range_asc' | 'liters_asc' | 'name_asc'
    search: '',
    selectedIds: new Set(),
    // Multi-Destination Planner State
    plannerTruckIds: new Set(),
    plannerTruckSearch: '',
    customOrigin: null,      // null = Truck Live GPS | { name, lat, lng, kind }
    stops: [],               // [{ id, name, lat, lng, kind }]
    roundTrip: false,
    pricePerLiter: 29,
    marginOverride: null,    // null = per-truck config margin
    stopSearch: '',
    originSearch: '',
    remoteResults: [],
    calculating: false,
    calcResults: null,       // { computedAt, stops, roundTrip, pricePerLiter, rows: [...] }
    lastOptSavedKm: 0
  };
  var geoTimer = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }

  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371, r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function getDefaultPrice() {
    var s = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG) || {};
    return Number(s.fuelPricePerLiter || 29);
  }

  function getAllTrucks() {
    var live = (window.app && typeof window.app.getAllTrucks === 'function') ? window.app.getAllTrucks() : [];
    var dbCache = (window.ui && Array.isArray(window.ui.truckDbCache)) ? window.ui.truckDbCache : [];
    var dbById = {};
    dbCache.forEach(function (d) { if (d && d.deviceId) dbById[String(d.deviceId)] = d; });

    return (Array.isArray(live) ? live : []).map(function (t) {
      var id = String(t.id || t.deviceId || '');
      var cfg = typeof getTruckConfig === 'function' ? getTruckConfig(id) : {};
      var db = dbById[id] || {};
      var cap = Math.max(100, Number(t.fuelTankCapacity || cfg.fuelTankCapacity || 600));
      var liters = Math.max(0, Math.round(Number(t.fuelLiters) || 0));
      var pct = Math.max(0, Math.min(100, Math.round(Number(t.fuelPercentage != null ? t.fuelPercentage : (liters / cap) * 100))));
      var conso = Math.max(12, Number(cfg.fuelConsumption || cfg.consumption || 35));
      var margin = Number(cfg.securityMarginLiters != null ? cfg.securityMarginLiters : 80);
      var rangeKm = Number(t.rangeKm || Math.round((liters / conso) * 100));
      var toFull = Math.max(0, cap - liters);
      var lat = t.coordinates ? parseFloat(t.coordinates.lat) : parseFloat(t.lat);
      var lng = t.coordinates ? parseFloat(t.coordinates.lng) : parseFloat(t.lng);
      var city = (t.location && t.location.city) || 'En route';
      var wilaya = (t.location && t.location.wilaya) || '';
      return {
        id: id,
        name: t.name || id,
        liters: liters,
        pct: pct,
        cap: cap,
        conso: conso,
        margin: margin,
        rangeKm: rangeKm,
        toFull: toFull,
        speed: Math.round(Number(t.speed) || 0),
        odometer: Math.round(Number(t.odometer) || 0),
        isCritical: !!t.isCriticalFuel || (pct > 0 && pct <= 15),
        isLow: (!!t.isLowFuel || (pct > 15 && pct <= 30)) && !(!!t.isCriticalFuel || (pct > 0 && pct <= 15)),
        isGpsCut: !!t.isGpsCut,
        lat: Number.isFinite(lat) ? lat : 0,
        lng: Number.isFinite(lng) ? lng : 0,
        city: city,
        wilaya: wilaya,
        locLabel: wilaya && wilaya !== city ? (city + ', ' + wilaya) : city,
        driver: db.driverName || '',
        immat: db.immatriculation || '',
        trailer: db.trailer || ''
      };
    });
  }

  function getCatalogPlaces() {
    var out = [];
    var seen = new Set();
    var sites = (typeof FLEET_CONFIG !== 'undefined' && Array.isArray(FLEET_CONFIG.CUSTOM_LOCATIONS)) ? FLEET_CONFIG.CUSTOM_LOCATIONS : [];
    sites.forEach(function (s) {
      var la = parseFloat(s.lat), ln = parseFloat(s.lng);
      if (!s.name || !Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0)) return;
      var k = 's:' + norm(s.name);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ name: s.name, lat: la, lng: ln, kind: s.type || 'site' });
    });
    PLACES.forEach(function (p) {
      var k = 'w:' + norm(p.n);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ name: p.n, lat: p.lat, lng: p.lng, kind: 'wilaya' });
    });
    return out;
  }

  function searchLocalPlaces(query) {
    var q = norm(query);
    var cat = getCatalogPlaces();
    if (!q) return cat.slice(0, 12);
    var starts = [], contains = [];
    cat.forEach(function (p) {
      var pn = norm(p.name);
      if (pn.indexOf(q) === 0) starts.push(p);
      else if (pn.indexOf(q) >= 0) contains.push(p);
    });
    return starts.concat(contains).slice(0, 10);
  }

  function triggerRemoteGeocode(query, listId, mode) {
    clearTimeout(geoTimer);
    var q = String(query || '').trim();
    if (q.length < 3) return;
    geoTimer = setTimeout(async function () {
      try {
        var url = 'https://nominatim.openstreetmap.org/search?countrycodes=dz&format=json&limit=5&q=' + encodeURIComponent(q);
        var r = await fetch(url, { headers: { 'Accept-Language': 'fr' } });
        if (!r.ok) return;
        var arr = await r.json();
        S.remoteResults = (Array.isArray(arr) ? arr : []).map(function (it) {
          var shortName = String(it.display_name || '').split(',').slice(0, 2).join(', ').trim();
          return { name: shortName || q, lat: parseFloat(it.lat), lng: parseFloat(it.lon), kind: 'osm' };
        }).filter(function (x) { return Number.isFinite(x.lat) && Number.isFinite(x.lng); });
        renderPlaceSuggestions(q, listId, mode);
      } catch (_) {}
    }, 380);
  }

  // ── TSP SHORTEST-ORDER ROUTE OPTIMIZER (Nearest-Neighbor + 2-Opt) ──
  function routeAirDistance(origin, stops, roundTrip) {
    if (!stops.length) return 0;
    var tot = 0;
    var cur = origin;
    for (var i = 0; i < stops.length; i++) {
      if (cur && Number.isFinite(cur.lat) && cur.lat !== 0) {
        tot += haversineKm(cur.lat, cur.lng, stops[i].lat, stops[i].lng);
      }
      cur = stops[i];
    }
    if (roundTrip && origin && cur && origin.lat !== 0) {
      tot += haversineKm(cur.lat, cur.lng, origin.lat, origin.lng);
    }
    return tot;
  }

  function optimizeStopOrder(origin, stops, roundTrip) {
    if (!Array.isArray(stops) || stops.length < 2) return { ordered: (stops || []).slice(), savedKm: 0 };
    var startPt = (origin && origin.lat) ? origin : stops[0];
    var beforeKm = routeAirDistance(startPt, stops, roundTrip) * 1.24;

    // Nearest-neighbor seed
    var pool = stops.slice();
    var ordered = [];
    var cur = startPt;
    while (pool.length) {
      var bestIdx = 0, bestD = Infinity;
      for (var i = 0; i < pool.length; i++) {
        var d = haversineKm(cur.lat, cur.lng, pool[i].lat, pool[i].lng);
        if (d < bestD) { bestD = d; bestIdx = i; }
      }
      var next = pool.splice(bestIdx, 1)[0];
      ordered.push(next);
      cur = next;
    }

    // 2-opt local improvement
    var improved = true, guard = 0;
    while (improved && guard < 40) {
      improved = false; guard++;
      var baseD = routeAirDistance(startPt, ordered, roundTrip);
      for (var a = 0; a < ordered.length - 1; a++) {
        for (var b = a + 1; b < ordered.length; b++) {
          var cand = ordered.slice(0, a).concat(ordered.slice(a, b + 1).reverse(), ordered.slice(b + 1));
          var candD = routeAirDistance(startPt, cand, roundTrip);
          if (candD + 0.2 < baseD) {
            ordered = cand;
            baseD = candD;
            improved = true;
          }
        }
      }
    }

    var afterKm = routeAirDistance(startPt, ordered, roundTrip) * 1.24;
    return { ordered: ordered, savedKm: Math.max(0, Math.round(beforeKm - afterKm)) };
  }

  // ── REAL OSRM MULTI-LEG ROAD ROUTER + TANK SIMULATOR ──
  async function fetchOsrmMultiLeg(waypoints) {
    if (!waypoints || waypoints.length < 2) return null;
    try {
      var coordStr = waypoints.map(function (w) { return w.lng.toFixed(5) + ',' + w.lat.toFixed(5); }).join(';');
      var url = 'https://router.project-osrm.org/route/v1/driving/' + coordStr + '?overview=simplified&geometries=geojson&steps=false';
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tId = ctrl ? setTimeout(function () { ctrl.abort(); }, 7000) : null;
      var r = await fetch(url, ctrl ? { signal: ctrl.signal } : {});
      if (tId) clearTimeout(tId);
      if (!r.ok) return null;
      var j = await r.json();
      if (!j || j.code !== 'Ok' || !j.routes || !j.routes[0]) return null;
      var rt = j.routes[0];
      return {
        source: 'osrm',
        totalKm: Math.round((rt.distance || 0) / 100) / 10,
        totalMin: Math.round((rt.duration || 0) / 60),
        legs: (rt.legs || []).map(function (lg) {
          return { km: Math.round((lg.distance || 0) / 100) / 10, min: Math.round((lg.duration || 0) / 60) };
        }),
        coords: (rt.geometry && rt.geometry.coordinates) || []
      };
    } catch (_) {
      return null;
    }
  }

  function simulateTruckFuelLegs(truck, waypoints, legMetrics, priceL, marginOverride) {
    var margin = marginOverride != null ? Number(marginOverride) : truck.margin;
    var tank = truck.liters;
    var totKm = 0, totMin = 0, totNeed = 0;
    var legsOut = [];
    var firstAlertStop = null;

    for (var i = 0; i < waypoints.length - 1; i++) {
      var fromW = waypoints[i], toW = waypoints[i + 1];
      var m = legMetrics && legMetrics[i];
      var km = m ? m.km : Math.round(haversineKm(fromW.lat, fromW.lng, toW.lat, toW.lng) * 1.24 * 10) / 10;
      var min = m ? m.min : Math.round((km / 65) * 60);
      var burnL = Math.round((km / 100) * truck.conso * 10) / 10;
      var arrivalL = Math.round((tank - burnL) * 10) / 10;
      var lowHere = arrivalL < margin;
      var emptyHere = arrivalL < 0;
      if ((lowHere || emptyHere) && !firstAlertStop) {
        firstAlertStop = { beforeStop: toW.name, fromStop: fromW.name, arrivalL: Math.round(arrivalL) };
      }
      legsOut.push({
        idx: i + 1,
        from: fromW.name,
        to: toW.name,
        km: Math.round(km),
        min: min,
        burnL: Math.round(burnL),
        tankStart: Math.round(tank),
        tankEnd: Math.round(arrivalL),
        status: emptyHere ? 'empty' : (lowHere ? 'low' : 'ok')
      });
      tank = arrivalL;
      totKm += km;
      totMin += min;
      totNeed += burnL;
    }

    var totalKmR = Math.round(totKm);
    var totalNeedR = Math.round(totNeed);
    var delta = truck.liters - totalNeedR;
    var toAddL = Math.max(0, Math.ceil((totalNeedR + margin) - truck.liters));
    var costDa = Math.round(totalNeedR * priceL);
    var addCostDa = Math.round(toAddL * priceL);
    var verdict = delta >= margin ? 'OK' : (delta >= 0 ? 'MARGE FAIBLE' : 'PLEIN REQUIS');

    return {
      truckId: truck.id,
      truckName: truck.name,
      driver: truck.driver,
      conso: truck.conso,
      cap: truck.cap,
      margin: margin,
      currentL: truck.liters,
      currentPct: truck.pct,
      originName: waypoints[0].name,
      totalKm: totalKmR,
      totalMin: Math.round(totMin),
      totalNeedL: totalNeedR,
      endTankL: Math.round(tank),
      toAddL: toAddL,
      costDa: costDa,
      addCostDa: addCostDa,
      verdict: verdict,
      firstAlertStop: firstAlertStop,
      legs: legsOut
    };
  }

  function fmtDur(min) {
    var m = Math.max(0, Math.round(min || 0));
    var h = Math.floor(m / 60), rm = m % 60;
    return h ? (h + 'h ' + String(rm).padStart(2, '0') + 'm') : (rm + ' min');
  }

  // ── STYLES (Modern Glassmorphic, Dark + Light Theme Compatible) ──
  function injectCss() {
    if ($('fcCss')) return;
    var st = document.createElement('style');
    st.id = 'fcCss';
    st.textContent = [
      '.fc-wrap{display:flex;flex-direction:column;gap:16px;padding:4px 2px 28px}',
      '.fc-hero{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding:18px 22px;border-radius:18px;background:linear-gradient(135deg,rgba(14,165,233,.14),rgba(16,185,129,.1) 55%,rgba(245,158,11,.12));border:1px solid var(--border,rgba(255,255,255,.12))}',
      '.fc-tabs{display:inline-flex;gap:6px;padding:4px;border-radius:12px;background:var(--bg-elevated,rgba(15,23,42,.5));border:1px solid var(--border,rgba(255,255,255,.1))}',
      '.fc-tab{padding:8px 15px;border-radius:9px;border:none;background:transparent;color:var(--text-secondary,#94a3b8);font-weight:800;font-size:12.5px;cursor:pointer;display:inline-flex;align-items:center;gap:7px;transition:.16s}',
      '.fc-tab.on{background:linear-gradient(135deg,#0284c7,#0d9488);color:#fff;box-shadow:0 4px 14px rgba(2,132,199,.35)}',
      '.fc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:12px}',
      '.fc-kpi{padding:15px 16px;border-radius:15px;background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1));position:relative;overflow:hidden;transition:.16s}',
      '.fc-kpi.click{cursor:pointer}.fc-kpi.click:hover{transform:translateY(-2px);border-color:#38bdf8}',
      '.fc-kpi-lbl{font-size:11px;font-weight:700;color:var(--text-muted,#94a3b8);text-transform:uppercase;letter-spacing:.4px}',
      '.fc-kpi-val{font-size:22px;font-weight:900;color:var(--text-primary,#f8fafc);margin-top:4px;line-height:1.15}',
      '.fc-kpi-sub{font-size:11px;color:var(--text-muted,#94a3b8);margin-top:5px}',
      '.fc-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 14px;border-radius:14px;background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1))}',
      '.fc-pills{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.fc-pill{padding:6px 12px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.12));background:var(--bg-elevated,rgba(255,255,255,.04));color:var(--text-secondary,#cbd5e1);font-size:11.5px;font-weight:800;cursor:pointer;transition:.14s}',
      '.fc-pill:hover,.fc-pill.on{border-color:#38bdf8;background:rgba(14,165,233,.18);color:var(--text-primary,#fff)}',
      '.fc-pill.crit.on{border-color:#ef4444;background:rgba(239,68,68,.2);color:#ef4444}',
      '.fc-pill.warn.on{border-color:#f59e0b;background:rgba(245,158,11,.2);color:#f59e0b}',
      '.fc-pill.ok.on{border-color:#10b981;background:rgba(16,185,129,.2);color:#10b981}',
      '.fc-inp{padding:8px 12px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg-elevated,#0b1220);color:var(--text-primary,#f8fafc);font-size:12.5px;outline:none;font-family:inherit}',
      '.fc-inp:focus{border-color:#38bdf8}',
      '.fc-btn{padding:7px 12px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg-elevated,rgba(255,255,255,.05));color:var(--text-primary,#f1f5f9);font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:.14s}',
      '.fc-btn:hover{border-color:#38bdf8;transform:translateY(-1px)}',
      '.fc-btn.pri{background:linear-gradient(135deg,#0284c7,#4f46e5);border:none;color:#fff}',
      '.fc-btn.ok{background:linear-gradient(135deg,#059669,#10b981);border:none;color:#fff}',
      '.fc-btn.ai{background:linear-gradient(135deg,#7c3aed,#ec4899);border:none;color:#fff}',
      '.fc-btn.warn{background:linear-gradient(135deg,#d97706,#f59e0b);border:none;color:#fff}',
      '.fc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}',
      '.fc-card{background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;padding:15px;display:flex;flex-direction:column;gap:11px;transition:.16s;position:relative}',
      '.fc-card:hover{transform:translateY(-2px);border-color:rgba(56,189,248,.45);box-shadow:0 12px 28px rgba(0,0,0,.22)}',
      '.fc-card.sel{border-color:#38bdf8;box-shadow:0 0 0 2px rgba(56,189,248,.3)}',
      '.fc-card.crit{border-left:4px solid #ef4444}',
      '.fc-card.warn{border-left:4px solid #f59e0b}',
      '.fc-card.ok{border-left:4px solid #10b981}',
      '.fc-tank{height:12px;border-radius:999px;background:var(--bg-elevated,rgba(148,163,184,.16));overflow:hidden;position:relative}',
      '.fc-tank-fill{height:100%;border-radius:999px;transition:width .5s ease}',
      '.fc-meta-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}',
      '.fc-meta-box{padding:6px 8px;border-radius:9px;background:var(--bg-elevated,rgba(255,255,255,.04));border:1px solid var(--border-light,rgba(255,255,255,.06));text-align:center}',
      '.fc-batch{position:sticky;bottom:14px;z-index:25;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;border-radius:15px;background:rgba(15,23,42,.95);backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,.5);color:#f8fafc;box-shadow:0 16px 40px rgba(0,0,0,.5)}',
      '.fc-tbl-wrap{overflow-x:auto;border-radius:14px;border:1px solid var(--border,rgba(255,255,255,.1));background:var(--bg-surface,#111827)}',
      '.fc-tbl{width:100%;border-collapse:collapse;font-size:12px}',
      '.fc-tbl th{padding:10px 12px;text-align:left;background:var(--bg-elevated,rgba(255,255,255,.05));color:var(--text-muted,#94a3b8);font-size:11px;text-transform:uppercase;white-space:nowrap}',
      '.fc-tbl td{padding:9px 12px;border-top:1px solid var(--border-light,rgba(255,255,255,.06));white-space:nowrap;color:var(--text-primary,#f8fafc)}',
      /* Planner Layout */
      '.fc-plan-grid{display:grid;grid-template-columns:minmax(310px,420px) 1fr;gap:16px;align-items:start}',
      '@media(max-width:960px){.fc-plan-grid{grid-template-columns:1fr}}',
      '.fc-panel{background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px}',
      '.fc-stop-list{display:flex;flex-direction:column;gap:8px}',
      '.fc-stop-item{display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:11px;background:var(--bg-elevated,rgba(255,255,255,.04));border:1px solid var(--border-light,rgba(255,255,255,.08))}',
      '.fc-stop-num{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#0284c7,#6366f1);color:#fff;font-size:11px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}',
      '.fc-ac-wrap{position:relative}',
      '.fc-ac-list{position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:40;max-height:220px;overflow-y:auto;background:var(--bg-surface,#0f172a);border:1px solid #38bdf8;border-radius:11px;box-shadow:0 14px 32px rgba(0,0,0,.45);display:none;flex-direction:column;padding:4px}',
      '.fc-ac-item{padding:7px 10px;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:var(--text-primary,#f8fafc)}',
      '.fc-ac-item:hover{background:rgba(56,189,248,.16)}',
      '.fc-trk-chips{display:flex;flex-wrap:wrap;gap:6px;max-height:145px;overflow-y:auto;padding:6px;border-radius:11px;background:var(--bg-elevated,rgba(255,255,255,.03));border:1px solid var(--border-light,rgba(255,255,255,.07))}',
      '.fc-tchip{padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg-surface,#111827);color:var(--text-secondary,#cbd5e1)}',
      '.fc-tchip.on{background:linear-gradient(135deg,#0284c7,#4f46e5);border-color:transparent;color:#fff}',
      '.fc-leg-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:10px;background:var(--bg-elevated,rgba(255,255,255,.04));font-size:11.5px;border-left:3px solid #38bdf8}',
      '.fc-leg-row.low{border-left-color:#f59e0b;background:rgba(245,158,11,.09)}',
      '.fc-leg-row.empty{border-left-color:#ef4444;background:rgba(239,68,68,.12)}',
      '.fc-ov{position:fixed;inset:0;z-index:100120;background:rgba(15,23,42,.74);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.fc-dlg{background:var(--bg-surface,#131c2e);color:var(--text-primary,#f8fafc);border:1px solid var(--border,rgba(255,255,255,.16));border-radius:18px;width:100%;max-width:460px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.55)}'
    ].join('\n');
    document.head.appendChild(st);
  }

  // ── RENDER ENGINE ──
  function render() {
    var root = $('fuelSectionContainer');
    if (!root) return;
    var activeEl = document.activeElement;
    var focusId = (activeEl && root.contains(activeEl) && activeEl.id) ? activeEl.id : '';
    var caretPos = (focusId && typeof activeEl.selectionStart === 'number') ? activeEl.selectionStart : null;
    injectCss();
    if (!S.pricePerLiter) S.pricePerLiter = getDefaultPrice();

    var all = getAllTrucks();
    var totL = 0, totCap = 0, critN = 0, lowN = 0, cutN = 0, sumRange = 0, refillNeededL = 0;
    all.forEach(function (t) {
      totL += t.liters;
      totCap += t.cap;
      sumRange += t.rangeKm;
      if (t.isCritical) { critN++; refillNeededL += t.toFull; }
      else if (t.isLow) { lowN++; refillNeededL += t.toFull; }
      if (t.isGpsCut) cutN++;
    });
    var avgPct = totCap > 0 ? Math.round((totL / totCap) * 100) : 0;
    var avgRange = all.length ? Math.round(sumRange / all.length) : 0;
    var priceL = getDefaultPrice();
    var reserveValueDa = Math.round(totL * priceL);
    var refillCostDa = Math.round(refillNeededL * priceL);

    var html = '<div class="fc-wrap">' +
      /* HERO HEADER */
      '<div class="fc-hero">' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:10px">' +
            '<span style="width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#f59e0b,#ea580c);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 6px 18px rgba(245,158,11,.35)"><i class="fa-solid fa-gas-pump"></i></span>' +
            '<div><h2 style="margin:0;font-size:20px;font-weight:900;color:var(--text-primary)">Espace Carburants Pro</h2>' +
            '<div style="font-size:12px;color:var(--text-muted)">Supervision temps réel · Planificateur Multi-Destinations OSRM · ' + all.length + ' camions actifs</div></div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<div class="fc-tabs">' +
            '<button type="button" class="fc-tab' + (S.subTab === 'live' ? ' on' : '') + '" onclick="FuelCenter.setSubTab(\'live\')"><i class="fa-solid fa-gauge-high"></i> Flotte Live (' + all.length + ')</button>' +
            '<button type="button" class="fc-tab' + (S.subTab === 'planner' ? ' on' : '') + '" onclick="FuelCenter.setSubTab(\'planner\')"><i class="fa-solid fa-route"></i> Multi-Destinations' + (S.stops.length ? ' (' + S.stops.length + ')' : '') + '</button>' +
          '</div>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.exportFleetExcel()"><i class="fa-solid fa-file-excel"></i> Excel</button>' +
          '<button type="button" class="fc-btn ai" onclick="FuelCenter.askAiFuelAudit()"><i class="fa-solid fa-wand-magic-sparkles"></i> Audit IA</button>' +
        '</div>' +
      '</div>' +

      /* KPI STRIP */
      '<div class="fc-kpis">' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-lbl">Réserve Totale Flotte</div>' +
          '<div class="fc-kpi-val" style="color:#38bdf8">' + totL.toLocaleString('fr-FR') + ' <span style="font-size:13px">L</span></div>' +
          '<div class="fc-tank" style="height:6px;margin-top:6px"><div class="fc-tank-fill" style="width:' + avgPct + '%;background:linear-gradient(90deg,#0284c7,#38bdf8)"></div></div>' +
          '<div class="fc-kpi-sub">' + avgPct + '% sur ' + totCap.toLocaleString('fr-FR') + ' L · ~' + reserveValueDa.toLocaleString('fr-FR') + ' DA</div>' +
        '</div>' +
        '<div class="fc-kpi click" onclick="FuelCenter.quickFilter(\'critical\')">' +
          '<div class="fc-kpi-lbl">🔴 Critique (&le;15%)</div>' +
          '<div class="fc-kpi-val" style="color:#ef4444">' + critN + '</div>' +
          '<div class="fc-kpi-sub">Plein urgent requis</div>' +
        '</div>' +
        '<div class="fc-kpi click" onclick="FuelCenter.quickFilter(\'warning\')">' +
          '<div class="fc-kpi-lbl">🟠 Niveau Bas (16-30%)</div>' +
          '<div class="fc-kpi-val" style="color:#f59e0b">' + lowN + '</div>' +
          '<div class="fc-kpi-sub">À planifier prochainement</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-lbl">Autonomie Moyenne</div>' +
          '<div class="fc-kpi-val" style="color:#10b981">~' + avgRange.toLocaleString('fr-FR') + ' <span style="font-size:13px">km</span></div>' +
          '<div class="fc-kpi-sub">' + (cutN ? ('📡 ' + cutN + ' hors-GPS') : '🟢 Signal GPS nominal') + '</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-lbl">Appoint Urgents (100%)</div>' +
          '<div class="fc-kpi-val" style="color:#a855f7">+' + refillNeededL.toLocaleString('fr-FR') + ' <span style="font-size:13px">L</span></div>' +
          '<div class="fc-kpi-sub">Est. ' + refillCostDa.toLocaleString('fr-FR') + ' DA (' + priceL + ' DA/L)</div>' +
        '</div>' +
      '</div>' +

      (S.subTab === 'live' ? renderLiveTab(all) : renderPlannerTab(all)) +
    '</div>';

    root.innerHTML = html;
    if (focusId) {
      var refoc = $(focusId);
      if (refoc) {
        refoc.focus();
        if (caretPos != null && typeof refoc.setSelectionRange === 'function') {
          try { refoc.setSelectionRange(caretPos, caretPos); } catch (_) {}
        }
      }
    }
  }

  function filterAndSortTrucks(all) {
    var list = all.slice();
    if (S.filter === 'critical') list = list.filter(function (t) { return t.isCritical; });
    else if (S.filter === 'warning') list = list.filter(function (t) { return t.isLow; });
    else if (S.filter === 'normal') list = list.filter(function (t) { return !t.isCritical && !t.isLow && !t.isGpsCut; });
    else if (S.filter === 'gps_cut') list = list.filter(function (t) { return t.isGpsCut; });

    var q = norm(S.search);
    if (q) {
      list = list.filter(function (t) {
        return norm(t.name + ' ' + t.locLabel + ' ' + t.driver + ' ' + t.immat).indexOf(q) >= 0;
      });
    }

    list.sort(function (a, b) {
      if (S.sortBy === 'pct_desc') return b.pct - a.pct;
      if (S.sortBy === 'range_asc') return a.rangeKm - b.rangeKm;
      if (S.sortBy === 'liters_asc') return a.liters - b.liters;
      if (S.sortBy === 'name_asc') return a.name.localeCompare(b.name, 'fr');
      return a.pct - b.pct;
    });
    return list;
  }

  function renderLiveTab(all) {
    var list = filterAndSortTrucks(all);
    var priceL = getDefaultPrice();
    var critN = all.filter(function (t) { return t.isCritical; }).length;
    var lowN = all.filter(function (t) { return t.isLow; }).length;
    var okN = all.filter(function (t) { return !t.isCritical && !t.isLow && !t.isGpsCut; }).length;
    var cutN = all.filter(function (t) { return t.isGpsCut; }).length;

    var bar = '<div class="fc-bar">' +
      '<div class="fc-pills">' +
        '<button type="button" class="fc-pill' + (S.filter === 'all' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'all\')">Tous (' + all.length + ')</button>' +
        '<button type="button" class="fc-pill crit' + (S.filter === 'critical' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'critical\')">🔴 Critique (' + critN + ')</button>' +
        '<button type="button" class="fc-pill warn' + (S.filter === 'warning' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'warning\')">🟠 Bas (' + lowN + ')</button>' +
        '<button type="button" class="fc-pill ok' + (S.filter === 'normal' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'normal\')">🟢 Normal (' + okN + ')</button>' +
        (cutN ? '<button type="button" class="fc-pill' + (S.filter === 'gps_cut' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'gps_cut\')">📡 Hors-GPS (' + cutN + ')</button>' : '') +
      '</div>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
        '<input id="fcLiveSearch" type="text" class="fc-inp" style="width:210px" placeholder="🔍 Camion, wilaya, chauffeur…" value="' + esc(S.search) + '" oninput="FuelCenter.setSearch(this.value)">' +
        '<select class="fc-inp" onchange="FuelCenter.setSort(this.value)">' +
          '<option value="pct_asc"' + (S.sortBy === 'pct_asc' ? ' selected' : '') + '>Tri : Plus bas % ↑</option>' +
          '<option value="pct_desc"' + (S.sortBy === 'pct_desc' ? ' selected' : '') + '>Tri : Plus plein % ↓</option>' +
          '<option value="range_asc"' + (S.sortBy === 'range_asc' ? ' selected' : '') + '>Tri : Autonomie ↑</option>' +
          '<option value="liters_asc"' + (S.sortBy === 'liters_asc' ? ' selected' : '') + '>Tri : Litres ↑</option>' +
          '<option value="name_asc"' + (S.sortBy === 'name_asc' ? ' selected' : '') + '>Tri : Nom A→Z</option>' +
        '</select>' +
        '<button type="button" class="fc-btn" title="Basculer Cartes / Tableau" onclick="FuelCenter.toggleViewMode()"><i class="fa-solid ' + (S.viewMode === 'cards' ? 'fa-table-list' : 'fa-grip') + '"></i> ' + (S.viewMode === 'cards' ? 'Tableau' : 'Cartes') + '</button>' +
      '</div>' +
    '</div>';

    var body = '';
    if (!list.length) {
      body = '<div style="text-align:center;padding:42px 16px;color:var(--text-muted);background:var(--bg-surface);border-radius:16px;border:1px dashed var(--border)">Aucun camion ne correspond à ce filtre.</div>';
    } else if (S.viewMode === 'cards') {
      body = '<div class="fc-grid">' + list.map(function (t) {
        var cls = t.isCritical ? 'crit' : (t.isLow ? 'warn' : 'ok');
        var col = t.isCritical ? '#ef4444' : (t.isLow ? '#f59e0b' : '#10b981');
        var grad = t.isCritical ? 'linear-gradient(90deg,#dc2626,#f87171)' : (t.isLow ? 'linear-gradient(90deg,#d97706,#fbbf24)' : 'linear-gradient(90deg,#059669,#34d399)');
        var sel = S.selectedIds.has(t.id);
        var stBadge = t.isGpsCut
          ? '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.16);color:#94a3b8;font-weight:800">📡 Hors-GPS</span>'
          : (t.speed >= 1
            ? '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,.16);color:#10b981;font-weight:800">🟢 ' + t.speed + ' km/h</span>'
            : '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.14);color:var(--text-muted);font-weight:800">🅿️ Arrêt</span>');

        return '<div class="fc-card ' + cls + (sel ? ' sel' : '') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
            '<div style="display:flex;align-items:flex-start;gap:9px;min-width:0">' +
              '<input type="checkbox" ' + (sel ? 'checked' : '') + ' onchange="FuelCenter.toggleSelect(\'' + esc(t.id) + '\',this.checked)" style="width:16px;height:16px;accent-color:#38bdf8;margin-top:3px;cursor:pointer">' +
              '<div style="min-width:0">' +
                '<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap"><strong style="font-size:15px;color:var(--text-primary)">' + esc(t.name) + '</strong>' + stBadge + '</div>' +
                '<div style="font-size:11px;color:var(--text-muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
                  (t.driver ? ('👤 ' + esc(t.driver)) : '') + (t.driver && t.immat ? ' · ' : '') + (t.immat ? esc(t.immat) : (!t.driver ? 'Compteur ' + t.odometer.toLocaleString('fr-FR') + ' km' : '')) +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div style="text-align:right;flex-shrink:0">' +
              '<div style="font-size:21px;font-weight:900;color:' + col + ';line-height:1">' + t.liters + ' <span style="font-size:12px">L</span></div>' +
              '<div style="font-size:11px;font-weight:800;color:var(--text-muted);margin-top:2px">' + t.pct + '%</div>' +
            '</div>' +
          '</div>' +
          '<div class="fc-tank"><div class="fc-tank-fill" style="width:' + t.pct + '%;background:' + grad + '"></div></div>' +
          '<div class="fc-meta-grid">' +
            '<div class="fc-meta-box"><div style="font-size:9.5px;color:var(--text-muted)">AUTONOMIE</div><div style="font-size:12.5px;font-weight:900;color:var(--text-primary)">~' + t.rangeKm + ' km</div></div>' +
            '<div class="fc-meta-box"><div style="font-size:9.5px;color:var(--text-muted)">CONSO / CAP</div><div style="font-size:12px;font-weight:800;color:var(--text-primary)">' + t.conso + 'L · ' + t.cap + 'L</div></div>' +
            '<div class="fc-meta-box"><div style="font-size:9.5px;color:var(--text-muted)">POUR 100%</div><div style="font-size:12px;font-weight:800;color:#38bdf8">+' + t.toFull + ' L</div></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text-muted);padding-top:6px;border-top:1px solid var(--border-light,rgba(255,255,255,.07))">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><i class="fa-solid fa-location-dot" style="color:' + col + '"></i> ' + esc(t.locLabel) + '</span>' +
            '<span style="font-size:10.5px;white-space:nowrap">' + Math.round(t.toFull * priceL).toLocaleString('fr-FR') + ' DA</span>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1.4fr .8fr .8fr;gap:6px">' +
            '<button type="button" class="fc-btn pri" style="justify-content:center" onclick="FuelCenter.openPlannerFor([\'' + esc(t.id) + '\'])"><i class="fa-solid fa-route"></i> Trajet</button>' +
            '<button type="button" class="fc-btn" style="justify-content:center" onclick="FuelCenter.isolateOnMap([\'' + esc(t.name).replace(/'/g, '\\\'') + '\'])"><i class="fa-solid fa-crosshairs"></i> Carte</button>' +
            '<button type="button" class="fc-btn ok" style="justify-content:center" onclick="FuelCenter.openManualRefuelModal(\'' + esc(t.id) + '\')"><i class="fa-solid fa-plus"></i> Plein</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    } else {
      body = '<div class="fc-tbl-wrap"><table class="fc-tbl"><thead><tr>' +
        '<th><input type="checkbox" onchange="FuelCenter.toggleSelectAllVisible(this.checked)"></th>' +
        '<th>Camion</th><th>Niveau</th><th>Litres / Cap</th><th>Autonomie</th><th>Conso</th><th>Pour 100%</th><th>Localisation</th><th>Actions</th>' +
      '</tr></thead><tbody>' + list.map(function (t) {
        var col = t.isCritical ? '#ef4444' : (t.isLow ? '#f59e0b' : '#10b981');
        return '<tr>' +
          '<td><input type="checkbox" ' + (S.selectedIds.has(t.id) ? 'checked' : '') + ' onchange="FuelCenter.toggleSelect(\'' + esc(t.id) + '\',this.checked)"></td>' +
          '<td><b>' + esc(t.name) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(t.driver || t.immat) + '</div></td>' +
          '<td><div style="display:flex;align-items:center;gap:8px;min-width:110px"><div class="fc-tank" style="flex:1;height:8px"><div class="fc-tank-fill" style="width:' + t.pct + '%;background:' + col + '"></div></div><b style="color:' + col + '">' + t.pct + '%</b></div></td>' +
          '<td><b>' + t.liters + ' L</b> <span style="color:var(--text-muted)">/ ' + t.cap + ' L</span></td>' +
          '<td>~' + t.rangeKm + ' km</td>' +
          '<td>' + t.conso + ' L/100</td>' +
          '<td style="color:#38bdf8;font-weight:700">+' + t.toFull + ' L</td>' +
          '<td>' + esc(t.locLabel) + '</td>' +
          '<td><div style="display:flex;gap:5px">' +
            '<button type="button" class="fc-btn pri" style="padding:4px 8px;font-size:11px" onclick="FuelCenter.openPlannerFor([\'' + esc(t.id) + '\'])"><i class="fa-solid fa-route"></i></button>' +
            '<button type="button" class="fc-btn" style="padding:4px 8px;font-size:11px" onclick="FuelCenter.isolateOnMap([\'' + esc(t.name).replace(/'/g, '\\\'') + '\'])"><i class="fa-solid fa-crosshairs"></i></button>' +
            '<button type="button" class="fc-btn ok" style="padding:4px 8px;font-size:11px" onclick="FuelCenter.openManualRefuelModal(\'' + esc(t.id) + '\')"><i class="fa-solid fa-plus"></i></button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>';
    }

    var batchBar = S.selectedIds.size ? (
      '<div class="fc-batch">' +
        '<div><b>' + S.selectedIds.size + ' camion(s) sélectionné(s)</b></div>' +
        '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
          '<button type="button" class="fc-btn pri" onclick="FuelCenter.openPlannerForSelected()"><i class="fa-solid fa-route"></i> Planifier Multi-Destinations</button>' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.isolateSelectedOnMap()"><i class="fa-solid fa-crosshairs"></i> Isoler sur Carte</button>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.exportFleetExcel(true)"><i class="fa-solid fa-file-excel"></i> Excel Sélection</button>' +
          '<button type="button" class="fc-btn" style="color:#f87171" onclick="FuelCenter.clearSelection()">✕ Effacer</button>' +
        '</div>' +
      '</div>'
    ) : '';

    return bar + body + batchBar;
  }

  function renderPlannerTab(all) {
    var tq = norm(S.plannerTruckSearch);
    var filteredTrucks = all.filter(function (t) { return !tq || norm(t.name + ' ' + t.locLabel).indexOf(tq) >= 0; });
    var quickHubs = ['Biskra', 'Batna', 'Sétif', 'Constantine', 'Alger', 'Oran', 'Ouargla', 'Hassi Messaoud'];
    var customSites = getCatalogPlaces().filter(function (p) { return p.kind !== 'wilaya'; }).slice(0, 5);

    var leftCol =
      '<div class="fc-panel">' +
        /* STEP 1: TRUCKS */
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<b style="font-size:13.5px"><span style="color:#38bdf8">1.</span> Camion(s) (' + S.plannerTruckIds.size + ')</b>' +
          '<div style="display:flex;gap:4px">' +
            '<button type="button" class="fc-btn" style="padding:3px 7px;font-size:10.5px" onclick="FuelCenter.plannerSelectPreset(\'critical\')">🔴 Critiques</button>' +
            '<button type="button" class="fc-btn" style="padding:3px 7px;font-size:10.5px" onclick="FuelCenter.plannerSelectPreset(\'moving\')">🟢 Route</button>' +
            '<button type="button" class="fc-btn" style="padding:3px 7px;font-size:10.5px;color:#f87171" onclick="FuelCenter.plannerSelectPreset(\'none\')">✕</button>' +
          '</div>' +
        '</div>' +
        '<input id="fcPlanTruckSearch" type="text" class="fc-inp" placeholder="🔍 Filtrer camions (ex: T001)…" value="' + esc(S.plannerTruckSearch) + '" oninput="FuelCenter.setPlannerTruckSearch(this.value)">' +
        '<div class="fc-trk-chips">' +
          filteredTrucks.map(function (t) {
            var on = S.plannerTruckIds.has(t.id);
            return '<button type="button" class="fc-tchip' + (on ? ' on' : '') + '" onclick="FuelCenter.togglePlannerTruck(\'' + esc(t.id) + '\')">' + esc(t.name) + ' · ' + t.liters + 'L</button>';
          }).join('') +
        '</div>' +

        /* STEP 2: ORIGIN */
        '<div style="border-top:1px solid var(--border-light,rgba(255,255,255,.08));padding-top:10px">' +
          '<b style="font-size:13.5px"><span style="color:#10b981">2.</span> Point de Départ</b>' +
          '<div style="margin-top:6px;display:flex;align-items:center;gap:6px">' +
            (S.customOrigin
              ? '<span style="flex:1;padding:7px 10px;border-radius:9px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.4);font-size:12px;font-weight:700">📍 ' + esc(S.customOrigin.name) + '</span>' +
                '<button type="button" class="fc-btn" style="padding:6px 9px" onclick="FuelCenter.clearOrigin()">GPS Live</button>'
              : '<div class="fc-ac-wrap" style="flex:1">' +
                  '<input id="fcOriginInp" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="🛰️ Position GPS Live du camion (ou saisir ville départ…)" value="' + esc(S.originSearch) + '" oninput="FuelCenter.onPlaceInput(this.value,\'fcOriginAc\',\'origin\')" onfocus="FuelCenter.onPlaceInput(this.value,\'fcOriginAc\',\'origin\')">' +
                  '<div id="fcOriginAc" class="fc-ac-list"></div>' +
                '</div>') +
          '</div>' +
        '</div>' +

        /* STEP 3: ORDERED MULTI-STOPS */
        '<div style="border-top:1px solid var(--border-light,rgba(255,255,255,.08));padding-top:10px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
            '<b style="font-size:13.5px"><span style="color:#f59e0b">3.</span> Étapes &amp; Destinations (' + S.stops.length + ')</b>' +
            (S.stops.length >= 2 ? '<button type="button" class="fc-btn warn" style="padding:4px 9px;font-size:11px" onclick="FuelCenter.optimizeStops()"><i class="fa-solid fa-wand-sparkles"></i> Optimiser l\'ordre</button>' : '') +
          '</div>' +
          '<div class="fc-ac-wrap" style="margin-top:7px">' +
            '<input id="fcStopInp" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="➕ Ajouter une ville, wilaya, site client ou zone industrielle…" value="' + esc(S.stopSearch) + '" oninput="FuelCenter.onPlaceInput(this.value,\'fcStopAc\',\'stop\')" onfocus="FuelCenter.onPlaceInput(this.value,\'fcStopAc\',\'stop\')">' +
            '<div id="fcStopAc" class="fc-ac-list"></div>' +
          '</div>' +
          '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:7px">' +
            customSites.map(function (s) {
              return '<button type="button" class="fc-pill" style="padding:3px 8px;font-size:10px" onclick="FuelCenter.quickAddPlace(\'' + esc(s.name).replace(/'/g, '\\\'') + '\')">🏭 ' + esc(s.name) + '</button>';
            }).join('') +
            quickHubs.map(function (h) {
              return '<button type="button" class="fc-pill" style="padding:3px 8px;font-size:10px" onclick="FuelCenter.quickAddPlace(\'' + esc(h) + '\')">+ ' + esc(h) + '</button>';
            }).join('') +
          '</div>' +
          (S.lastOptSavedKm > 0 ? '<div style="margin-top:6px;padding:6px 10px;border-radius:9px;background:rgba(16,185,129,.14);color:#10b981;font-size:11px;font-weight:800">✨ Ordre optimisé : ~' + S.lastOptSavedKm + ' km économisés !</div>' : '') +
          '<div class="fc-stop-list" style="margin-top:8px">' +
            (S.stops.length
              ? S.stops.map(function (st, idx) {
                  return '<div class="fc-stop-item">' +
                    '<span class="fc-stop-num">' + (idx + 1) + '</span>' +
                    '<div style="flex:1;min-width:0"><div style="font-weight:800;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(st.name) + '</div>' +
                    '<div style="font-size:10px;color:var(--text-muted)">' + (st.kind === 'wilaya' ? 'Wilaya / Ville' : (st.kind === 'osm' ? 'Adresse GPS' : 'Site Douroub')) + ' · ' + st.lat.toFixed(3) + ', ' + st.lng.toFixed(3) + '</div></div>' +
                    '<button type="button" class="fc-btn" style="padding:3px 6px;font-size:10px" title="Monter" ' + (idx === 0 ? 'disabled' : '') + ' onclick="FuelCenter.moveStop(' + idx + ',-1)">↑</button>' +
                    '<button type="button" class="fc-btn" style="padding:3px 6px;font-size:10px" title="Descendre" ' + (idx === S.stops.length - 1 ? 'disabled' : '') + ' onclick="FuelCenter.moveStop(' + idx + ',1)">↓</button>' +
                    '<button type="button" class="fc-btn" style="padding:3px 6px;font-size:10px;color:#f87171" title="Supprimer" onclick="FuelCenter.removeStop(' + idx + ')">✕</button>' +
                  '</div>';
                }).join('')
              : '<div style="text-align:center;padding:16px;font-size:12px;color:var(--text-muted);border:1px dashed var(--border);border-radius:11px">Ajoutez 1 ou plusieurs étapes ci-dessus (ex: Biskra → Batna → Sétif).</div>') +
          '</div>' +
        '</div>' +

        /* STEP 4: OPTIONS & RUN */
        '<div style="border-top:1px solid var(--border-light,rgba(255,255,255,.08));padding-top:10px;display:flex;flex-direction:column;gap:9px">' +
          '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px;font-weight:700"><input type="checkbox" ' + (S.roundTrip ? 'checked' : '') + ' onchange="FuelCenter.setRoundTrip(this.checked)" style="width:16px;height:16px;accent-color:#10b981"> 🔄 Retour au point de départ (Boucle / Aller-Retour)</label>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
            '<div><label style="font-size:10.5px;color:var(--text-muted);display:block;margin-bottom:3px">Prix Gasoil (DA/L)</label><input type="number" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + S.pricePerLiter + '" onchange="FuelCenter.setPrice(this.value)"></div>' +
            '<div><label style="font-size:10.5px;color:var(--text-muted);display:block;margin-bottom:3px">Marge Sécu (L, vide=auto)</label><input type="number" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="Auto (config)" value="' + (S.marginOverride != null ? S.marginOverride : '') + '" onchange="FuelCenter.setMargin(this.value)"></div>' +
          '</div>' +
          '<button type="button" class="fc-btn ok" style="justify-content:center;padding:11px;font-size:13.5px" ' + (S.calculating ? 'disabled' : '') + ' onclick="FuelCenter.runMultiDestCalc()">' +
            (S.calculating ? '<i class="fa-solid fa-spinner fa-spin"></i> Calcul des routes OSRM en cours…' : '<i class="fa-solid fa-calculator"></i> Calculer Trajet Multi-Destinations &amp; Gasoil') +
          '</button>' +
        '</div>' +
      '</div>';

    var rightCol = renderPlannerResults();
    return '<div class="fc-plan-grid">' + leftCol + rightCol + '</div>';
  }

  function renderPlannerResults() {
    if (!S.calcResults) {
      return '<div class="fc-panel" style="min-height:360px;align-items:center;justify-content:center;text-align:center;color:var(--text-muted)">' +
        '<i class="fa-solid fa-route" style="font-size:44px;color:#38bdf8;opacity:.6"></i>' +
        '<div style="font-size:16px;font-weight:900;color:var(--text-primary)">Simulateur Multi-Destinations Intelligent</div>' +
        '<div style="max-width:440px;font-size:12.5px;line-height:1.6">Sélectionnez 1 ou plusieurs camions à gauche, ajoutez vos étapes dans l\'ordre (ou cliquez <b>Optimiser l\'ordre</b>), puis lancez le calcul pour obtenir les distances routières exactes OSRM, le niveau du réservoir à chaque étape et le tracé isolé sur la carte.</div>' +
      '</div>';
    }

    var res = S.calcResults;
    var rows = res.rows || [];
    var totKm = rows.reduce(function (s, r) { return s + r.totalKm; }, 0);
    var totNeed = rows.reduce(function (s, r) { return s + r.totalNeedL; }, 0);
    var totAdd = rows.reduce(function (s, r) { return s + r.toAddL; }, 0);
    var totCost = rows.reduce(function (s, r) { return s + r.costDa; }, 0);

    return '<div class="fc-panel">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
        '<div>' +
          '<h3 style="margin:0;font-size:16px;color:var(--text-primary)">📋 Résultats Mission (' + rows.length + ' camion' + (rows.length > 1 ? 's' : '') + ' · ' + res.stops.length + ' étape' + (res.stops.length > 1 ? 's' : '') + (res.roundTrip ? ' + Retour' : '') + ')</h3>' +
          '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">' + res.stops.map(function (s) { return s.name; }).join(' → ') + (res.roundTrip ? ' → Départ' : '') + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="fc-btn pri" onclick="FuelCenter.drawResultsOnMap()"><i class="fa-solid fa-map-location-dot"></i> Tracer sur Carte</button>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.exportMissionExcel()"><i class="fa-solid fa-file-excel"></i> Excel</button>' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.exportMissionPdf()"><i class="fa-solid fa-file-pdf" style="color:#ef4444"></i> PDF</button>' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.shareMissionWhatsApp()"><i class="fa-brands fa-whatsapp" style="color:#22c55e"></i> WhatsApp</button>' +
        '</div>' +
      '</div>' +

      '<div class="fc-kpis" style="grid-template-columns:repeat(auto-fit,minmax(135px,1fr))">' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">Distance Cumulée</div><div class="fc-kpi-val" style="font-size:18px;color:#38bdf8">' + totKm.toLocaleString('fr-FR') + ' km</div></div>' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">Gasoil Requis</div><div class="fc-kpi-val" style="font-size:18px">' + totNeed.toLocaleString('fr-FR') + ' L</div></div>' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">À Ravitailler</div><div class="fc-kpi-val" style="font-size:18px;color:' + (totAdd > 0 ? '#f59e0b' : '#10b981') + '">+' + totAdd.toLocaleString('fr-FR') + ' L</div></div>' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">Coût Carburant</div><div class="fc-kpi-val" style="font-size:18px;color:#a855f7">' + totCost.toLocaleString('fr-FR') + ' DA</div></div>' +
      '</div>' +

      '<div style="display:flex;flex-direction:column;gap:12px">' +
        rows.map(function (r, idx) {
          var vCol = r.verdict === 'OK' ? '#10b981' : (r.verdict === 'MARGE FAIBLE' ? '#f59e0b' : '#ef4444');
          var lineCol = ROUTE_COLORS[idx % ROUTE_COLORS.length];
          return '<div style="padding:14px;border-radius:14px;background:var(--bg-elevated,rgba(255,255,255,.03));border:1px solid var(--border,rgba(255,255,255,.1));border-left:4px solid ' + lineCol + '">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:9px">' +
              '<div>' +
                '<strong style="font-size:15px">🚛 ' + esc(r.truckName) + '</strong> ' +
                '<span style="font-size:11px;color:var(--text-muted)">(' + r.conso + ' L/100km · Réservoir ' + r.currentL + ' L · ' + (r.routeSource === 'osrm' ? '🛣️ Route OSRM' : '📐 Est. Route') + ')</span>' +
              '</div>' +
              '<span style="padding:4px 10px;border-radius:999px;background:' + vCol + '22;color:' + vCol + ';border:1px solid ' + vCol + '66;font-size:11px;font-weight:900">' +
                (r.verdict === 'OK' ? '✅ AUTONOME' : (r.verdict === 'MARGE FAIBLE' ? '⚠️ MARGE FAIBLE (+' + r.toAddL + ' L)' : '🔴 PLEIN REQUIS (+' + r.toAddL + ' L)')) +
              '</span>' +
            '</div>' +
            '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin-bottom:10px">' +
              '<span>🛣️ <b>' + r.totalKm + ' km</b> (' + fmtDur(r.totalMin) + ')</span>' +
              '<span>⛽ Requis : <b style="color:#38bdf8">' + r.totalNeedL + ' L</b></span>' +
              '<span>🛢️ Arrivée : <b style="color:' + (r.endTankL < r.margin ? '#ef4444' : '#10b981') + '">' + r.endTankL + ' L</b></span>' +
              '<span>💰 Coût : <b>' + r.costDa.toLocaleString('fr-FR') + ' DA</b></span>' +
            '</div>' +
            (r.firstAlertStop ? '<div style="margin-bottom:8px;padding:6px 10px;border-radius:8px;background:rgba(245,158,11,.14);color:#f59e0b;font-size:11.5px;font-weight:700">⚠️ Ravitaillement recommandé avant <b>' + esc(r.firstAlertStop.beforeStop) + '</b> (prévoir +' + r.toAddL + ' L ≈ ' + r.addCostDa.toLocaleString('fr-FR') + ' DA).</div>' : '') +
            '<div style="display:flex;flex-direction:column;gap:5px">' +
              r.legs.map(function (lg) {
                return '<div class="fc-leg-row ' + lg.status + '">' +
                  '<span style="font-weight:900;color:#38bdf8">#' + lg.idx + '</span>' +
                  '<span style="flex:1;min-width:160px"><b>' + esc(lg.from) + '</b> → <b>' + esc(lg.to) + '</b></span>' +
                  '<span>' + lg.km + ' km · ' + fmtDur(lg.min) + '</span>' +
                  '<span style="color:#f59e0b">-' + lg.burnL + ' L</span>' +
                  '<span style="font-weight:800;color:' + (lg.status === 'empty' ? '#ef4444' : (lg.status === 'low' ? '#f59e0b' : '#10b981')) + '">Reste: ' + lg.tankEnd + ' L</span>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function renderPlaceSuggestions(query, listId, mode) {
    var box = $(listId);
    if (!box) return;
    var local = searchLocalPlaces(query);
    var combined = local.concat(S.remoteResults || []);
    var seen = new Set();
    combined = combined.filter(function (p) {
      var k = norm(p.name) + ':' + p.lat.toFixed(2);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 10);

    if (!combined.length) { box.style.display = 'none'; return; }
    box.style.display = 'flex';
    box.innerHTML = combined.map(function (p, i) {
      var badge = p.kind === 'wilaya' ? '📍 Wilaya' : (p.kind === 'osm' ? '🌍 Adresse GPS' : '🏭 Site');
      return '<div class="fc-ac-item" data-idx="' + i + '">' +
        '<span><b>' + esc(p.name) + '</b></span>' +
        '<span style="font-size:10px;color:var(--text-muted)">' + badge + '</span></div>';
    }).join('');
    box.querySelectorAll('.fc-ac-item').forEach(function (el) {
      el.onmousedown = function (e) {
        e.preventDefault();
        var item = combined[parseInt(el.getAttribute('data-idx'), 10)];
        if (!item) return;
        if (mode === 'origin') {
          S.customOrigin = item;
          S.originSearch = '';
        } else {
          S.stops.push({ id: 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: item.name, lat: item.lat, lng: item.lng, kind: item.kind });
          S.stopSearch = '';
          S.lastOptSavedKm = 0;
        }
        S.remoteResults = [];
        box.style.display = 'none';
        render();
      };
    });
  }

  // ── MULTI-DESTINATION EXECUTION ──
  async function runMultiDestCalc() {
    var all = getAllTrucks();
    var trucks = all.filter(function (t) { return S.plannerTruckIds.has(t.id); });
    if (!trucks.length) { toast('Sélectionnez au moins 1 camion.', 'warning'); return; }
    if (!S.stops.length) { toast('Ajoutez au moins 1 destination/étape.', 'warning'); return; }

    S.calculating = true;
    render();

    var rows = [];
    for (var i = 0; i < trucks.length; i++) {
      var t = trucks[i];
      var orig = S.customOrigin
        ? { name: S.customOrigin.name, lat: S.customOrigin.lat, lng: S.customOrigin.lng }
        : { name: t.locLabel + ' (GPS)', lat: t.lat, lng: t.lng };
      if (!orig.lat || !orig.lng) {
        toast('Position GPS absente pour ' + t.name + ' — choisissez un point de départ fixe.', 'warning');
        continue;
      }
      var waypoints = [orig].concat(S.stops.map(function (s) { return { name: s.name, lat: s.lat, lng: s.lng }; }));
      if (S.roundTrip) waypoints.push({ name: orig.name + ' (Retour)', lat: orig.lat, lng: orig.lng });

      var osrm = await fetchOsrmMultiLeg(waypoints);
      var sim = simulateTruckFuelLegs(t, waypoints, osrm ? osrm.legs : null, S.pricePerLiter, S.marginOverride);
      sim.routeSource = osrm ? 'osrm' : 'estimate';
      sim.coords = (osrm && osrm.coords && osrm.coords.length >= 2)
        ? osrm.coords
        : waypoints.map(function (w) { return [w.lng, w.lat]; });
      sim.waypoints = waypoints;
      rows.push(sim);
    }

    S.calculating = false;
    S.calcResults = {
      computedAt: Date.now(),
      stops: S.stops.slice(),
      roundTrip: S.roundTrip,
      pricePerLiter: S.pricePerLiter,
      rows: rows
    };
    render();
    toast('✅ Calcul Multi-Destinations terminé pour ' + rows.length + ' camion(s) !', 'success');
  }

  function drawResultsOnMap() {
    if (!S.calcResults || !S.calcResults.rows.length) return;
    if (typeof switchTab === 'function') switchTab('byWilaya');
    else if (window.ui && ui.switchTab) ui.switchTab('byWilaya');

    var payload = {
      truckNames: S.calcResults.rows.map(function (r) { return r.truckName; }),
      stops: S.calcResults.stops,
      routes: S.calcResults.rows.map(function (r, idx) {
        return { truckName: r.truckName, color: ROUTE_COLORS[idx % ROUTE_COLORS.length], coords: r.coords, totalKm: r.totalKm, totalNeedL: r.totalNeedL };
      })
    };
    var tries = 0;
    var go = function () {
      tries++;
      if (window.MapPlus && typeof window.MapPlus.drawMultiStopRoute === 'function' && window.AlgeriaMap && window.AlgeriaMap.map && (!window.AlgeriaMap.map.isStyleLoaded || window.AlgeriaMap.map.isStyleLoaded())) {
        window.MapPlus.drawMultiStopRoute(payload);
      } else if (tries < 25) {
        setTimeout(go, 320);
      }
    };
    setTimeout(go, 350);
  }

  // ── EXPORTS (EXCEL, PDF, WHATSAPP) ──
  async function saveWorkbook(wb, filename) {
    var buf = await wb.xlsx.writeBuffer();
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('📥 ' + filename + ' téléchargé !', 'success');
  }

  async function exportFleetExcel(onlySelected) {
    if (typeof ExcelJS === 'undefined') { toast('ExcelJS indisponible.', 'error'); return; }
    var all = getAllTrucks();
    var list = (onlySelected && S.selectedIds.size) ? all.filter(function (t) { return S.selectedIds.has(t.id); }) : filterAndSortTrucks(all);
    var priceL = getDefaultPrice();
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('État Carburants');
    ws.columns = [
      { header: 'Camion', key: 'name', width: 15 }, { header: 'Chauffeur', key: 'drv', width: 20 },
      { header: 'Immatriculation', key: 'imm', width: 18 }, { header: 'Carburant (L)', key: 'l', width: 15 },
      { header: 'Niveau (%)', key: 'p', width: 12 }, { header: 'Capacité (L)', key: 'cap', width: 14 },
      { header: 'Conso (L/100)', key: 'c', width: 14 }, { header: 'Autonomie (km)', key: 'r', width: 16 },
      { header: 'Pour 100% (L)', key: 'tf', width: 15 }, { header: 'Coût Plein (DA)', key: 'da', width: 16 },
      { header: 'Localisation', key: 'loc', width: 28 }, { header: 'Statut', key: 'st', width: 14 }
    ];
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
    list.forEach(function (t) {
      ws.addRow({
        name: t.name, drv: t.driver, imm: t.immat, l: t.liters, p: t.pct, cap: t.cap,
        c: t.conso, r: t.rangeKm, tf: t.toFull, da: Math.round(t.toFull * priceL),
        loc: t.locLabel, st: t.isCritical ? 'CRITIQUE' : (t.isLow ? 'BAS' : (t.isGpsCut ? 'HORS-GPS' : 'OK'))
      });
    });
    await saveWorkbook(wb, 'Espace_Carburants_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  }

  async function exportMissionExcel() {
    if (!S.calcResults || typeof ExcelJS === 'undefined') return;
    var wb = new ExcelJS.Workbook();
    var s1 = wb.addWorksheet('Synthèse Mission');
    s1.columns = [
      { header: 'Camion', key: 'n', width: 15 }, { header: 'Départ', key: 'o', width: 22 },
      { header: 'Distance (km)', key: 'km', width: 15 }, { header: 'Durée', key: 'dur', width: 13 },
      { header: 'Réservoir Actuel (L)', key: 'cur', width: 19 }, { header: 'Gasoil Requis (L)', key: 'need', width: 18 },
      { header: 'Reste Arrivée (L)', key: 'end', width: 17 }, { header: 'À Ajouter (L)', key: 'add', width: 15 },
      { header: 'Coût Est. (DA)', key: 'da', width: 16 }, { header: 'Verdict', key: 'v', width: 16 }
    ];
    s1.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    s1.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };
    S.calcResults.rows.forEach(function (r) {
      s1.addRow({ n: r.truckName, o: r.originName, km: r.totalKm, dur: fmtDur(r.totalMin), cur: r.currentL, need: r.totalNeedL, end: r.endTankL, add: r.toAddL, da: r.costDa, v: r.verdict });
    });

    var s2 = wb.addWorksheet('Détail par Étape');
    s2.columns = [
      { header: 'Camion', key: 'n', width: 14 }, { header: 'Étape #', key: 'i', width: 10 },
      { header: 'De', key: 'f', width: 24 }, { header: 'Vers', key: 't', width: 24 },
      { header: 'Distance (km)', key: 'km', width: 15 }, { header: 'Durée', key: 'd', width: 12 },
      { header: 'Conso Étape (L)', key: 'b', width: 16 }, { header: 'Réservoir Départ (L)', key: 'ts', width: 20 },
      { header: 'Réservoir Arrivée (L)', key: 'te', width: 20 }
    ];
    s2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    s2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
    S.calcResults.rows.forEach(function (r) {
      r.legs.forEach(function (lg) {
        s2.addRow({ n: r.truckName, i: lg.idx, f: lg.from, t: lg.to, km: lg.km, d: fmtDur(lg.min), b: lg.burnL, ts: lg.tankStart, te: lg.tankEnd });
      });
    });
    await saveWorkbook(wb, 'Mission_Multi_Destinations_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  }

  function exportMissionPdf() {
    if (!S.calcResults || !window.jspdf || !window.jspdf.jsPDF) { toast('jsPDF indisponible.', 'error'); return; }
    var doc = new window.jspdf.jsPDF('l', 'mm', 'a4');
    doc.setFontSize(14);
    doc.text('Douroub FleetOS — Feuille de Route Carburant Multi-Destinations', 14, 15);
    doc.setFontSize(9.5);
    doc.text('Étapes : ' + S.calcResults.stops.map(function (s) { return s.name; }).join(' -> ') + (S.calcResults.roundTrip ? ' -> Retour' : '') + ' · ' + new Date().toLocaleString('fr-FR'), 14, 22);
    doc.autoTable({
      startY: 27,
      head: [['Camion', 'Départ', 'Distance', 'Durée', 'Actuel', 'Requis', 'Arrivée', 'À Ajouter', 'Coût DA', 'Verdict']],
      body: S.calcResults.rows.map(function (r) {
        return [r.truckName, r.originName, r.totalKm + ' km', fmtDur(r.totalMin), r.currentL + ' L', r.totalNeedL + ' L', r.endTankL + ' L', '+' + r.toAddL + ' L', r.costDa.toLocaleString('fr-FR'), r.verdict];
      }),
      styles: { fontSize: 8.5 }
    });
    doc.save('Feuille_Route_Carburant_' + new Date().toISOString().slice(0, 10) + '.pdf');
    toast('📄 PDF téléchargé !', 'success');
  }

  function shareMissionWhatsApp() {
    if (!S.calcResults) return;
    var lines = ['*Douroub FleetOS — Plan Carburant Multi-Destinations*',
      '🗺️ Étapes: ' + S.calcResults.stops.map(function (s) { return s.name; }).join(' → ') + (S.calcResults.roundTrip ? ' → Retour' : ''), ''];
    S.calcResults.rows.forEach(function (r) {
      lines.push('🚛 *' + r.truckName + '* : ' + r.totalKm + ' km (' + fmtDur(r.totalMin) + ') · Requis ' + r.totalNeedL + 'L · Actuel ' + r.currentL + 'L · ' + (r.toAddL > 0 ? ('⚠️ +' + r.toAddL + 'L à faire') : '✅ OK'));
    });
    window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank', 'noopener');
  }

  // ── QUICK MANUAL REFUEL MODAL ──
  function openManualRefuelModal(truckId) {
    var t = getAllTrucks().find(function (x) { return x.id === String(truckId); });
    if (!t) return;
    closeModal();
    var ov = document.createElement('div');
    ov.id = 'fcOv'; ov.className = 'fc-ov';
    ov.onclick = function (e) { if (e.target === ov) closeModal(); };
    ov.innerHTML = '<div class="fc-dlg">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">' +
        '<h3 style="margin:0"><i class="fa-solid fa-gas-pump" style="color:#10b981"></i> Enregistrer Plein — ' + esc(t.name) + '</h3>' +
        '<button type="button" class="fc-btn" onclick="FuelCenter.closeModal()">✕</button>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:10px">' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
          '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Niveau Avant (L)</label><input id="fcRefOld" type="number" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + t.liters + '"></div>' +
          '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Quantité Ajoutée (L)</label><input id="fcRefAdd" type="number" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + (t.toFull || 200) + '"></div>' +
        '</div>' +
        '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Station / Lieu</label><input id="fcRefLoc" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + esc(t.locLabel) + '"></div>' +
        '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Note (optionnel)</label><input id="fcRefNote" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="N° bon, station Naftal, etc."></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.closeModal()">Annuler</button>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.submitManualRefuel(\'' + esc(t.id) + '\')"><i class="fa-solid fa-check"></i> Enregistrer</button>' +
        '</div>' +
      '</div></div>';
    document.body.appendChild(ov);
  }

  function closeModal() { var e = $('fcOv'); if (e) e.remove(); }

  async function submitManualRefuel(truckId) {
    var t = getAllTrucks().find(function (x) { return x.id === String(truckId); });
    if (!t) return;
    var oldL = parseFloat(($('fcRefOld') && $('fcRefOld').value) || 0);
    var addL = parseFloat(($('fcRefAdd') && $('fcRefAdd').value) || 0);
    var loc = ($('fcRefLoc') && $('fcRefLoc').value) || t.locLabel;
    var note = ($('fcRefNote') && $('fcRefNote').value) || '';
    if (!addL || addL <= 0) { toast('Quantité invalide.', 'warning'); return; }
    try {
      var r = await fetch(baseUrl() + '/api/refuels/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          deviceId: t.id, truckName: t.name, addedLiters: addL,
          oldLevel: oldL, newLevel: oldL + addL,
          lat: t.lat, lng: t.lng, locationName: loc, note: note
        })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      closeModal();
      toast('✅ Remplissage +' + Math.round(addL) + ' L enregistré pour ' + t.name + ' !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function isolateOnMap(names) {
    if (!names || !names.length) return;
    if (typeof switchTab === 'function') switchTab('byWilaya');
    else if (window.ui && ui.switchTab) ui.switchTab('byWilaya');
    var tries = 0;
    var go = function () {
      tries++;
      if (window.MapPlus && window.AlgeriaMap && window.AlgeriaMap.map) {
        window.MapPlus.selectByNames(names, { isolate: true });
      } else if (tries < 20) setTimeout(go, 300);
    };
    setTimeout(go, 350);
  }

  // ── PUBLIC API ──
  window.FuelCenter = {
    render: render,
    setSubTab: function (t) { S.subTab = t; render(); },
    setFilter: function (f) { S.filter = f; render(); },
    quickFilter: function (f) { S.subTab = 'live'; S.filter = (S.filter === f ? 'all' : f); render(); },
    setSort: function (s) { S.sortBy = s; render(); },
    setSearch: function (v) { S.search = v; render(); },
    toggleViewMode: function () { S.viewMode = S.viewMode === 'cards' ? 'table' : 'cards'; render(); },
    toggleSelect: function (id, on) { if (on) S.selectedIds.add(String(id)); else S.selectedIds.delete(String(id)); render(); },
    toggleSelectAllVisible: function (on) {
      filterAndSortTrucks(getAllTrucks()).forEach(function (t) { if (on) S.selectedIds.add(t.id); else S.selectedIds.delete(t.id); });
      render();
    },
    clearSelection: function () { S.selectedIds.clear(); render(); },
    openPlannerFor: function (ids) {
      S.subTab = 'planner';
      if (Array.isArray(ids) && ids.length) {
        S.plannerTruckIds.clear();
        ids.forEach(function (id) { S.plannerTruckIds.add(String(id)); });
      }
      if (typeof switchTab === 'function') switchTab('fuelSection');
      render();
    },
    openPlannerForSelected: function () {
      S.plannerTruckIds = new Set(S.selectedIds);
      S.subTab = 'planner';
      render();
    },
    setPlannerTruckSearch: function (v) { S.plannerTruckSearch = v; render(); },
    togglePlannerTruck: function (id) {
      var k = String(id);
      if (S.plannerTruckIds.has(k)) S.plannerTruckIds.delete(k); else S.plannerTruckIds.add(k);
      render();
    },
    plannerSelectPreset: function (mode) {
      S.plannerTruckIds.clear();
      var all = getAllTrucks();
      if (mode === 'critical') all.filter(function (t) { return t.isCritical; }).forEach(function (t) { S.plannerTruckIds.add(t.id); });
      else if (mode === 'moving') all.filter(function (t) { return t.speed >= 1 && !t.isGpsCut; }).forEach(function (t) { S.plannerTruckIds.add(t.id); });
      render();
    },
    onPlaceInput: function (val, listId, mode) {
      if (mode === 'origin') S.originSearch = val; else S.stopSearch = val;
      renderPlaceSuggestions(val, listId, mode);
      triggerRemoteGeocode(val, listId, mode);
    },
    clearOrigin: function () { S.customOrigin = null; S.originSearch = ''; render(); },
    quickAddPlace: function (name) {
      var found = getCatalogPlaces().find(function (p) { return norm(p.name) === norm(name); });
      if (!found) return;
      S.stops.push({ id: 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: found.name, lat: found.lat, lng: found.lng, kind: found.kind });
      S.lastOptSavedKm = 0;
      render();
    },
    moveStop: function (idx, dir) {
      var ni = idx + dir;
      if (ni < 0 || ni >= S.stops.length) return;
      var tmp = S.stops[idx]; S.stops[idx] = S.stops[ni]; S.stops[ni] = tmp;
      S.lastOptSavedKm = 0;
      render();
    },
    removeStop: function (idx) { S.stops.splice(idx, 1); S.lastOptSavedKm = 0; render(); },
    optimizeStops: function () {
      if (S.stops.length < 2) return;
      var orig = S.customOrigin;
      if (!orig) {
        var firstT = getAllTrucks().find(function (t) { return S.plannerTruckIds.has(t.id) && t.lat && t.lng; });
        if (firstT) orig = { name: firstT.locLabel, lat: firstT.lat, lng: firstT.lng };
      }
      var res = optimizeStopOrder(orig, S.stops, S.roundTrip);
      S.stops = res.ordered;
      S.lastOptSavedKm = res.savedKm;
      render();
      toast(res.savedKm > 0 ? ('✨ Ordre optimisé : ~' + res.savedKm + ' km économisés !') : '✅ L\'ordre des étapes est déjà optimal !', 'success');
    },
    setRoundTrip: function (v) { S.roundTrip = !!v; render(); },
    setPrice: function (v) { var n = parseFloat(v); if (Number.isFinite(n) && n > 0) S.pricePerLiter = n; },
    setMargin: function (v) { S.marginOverride = (v === '' || v == null) ? null : Math.max(0, parseFloat(v) || 0); },
    runMultiDestCalc: runMultiDestCalc,
    drawResultsOnMap: drawResultsOnMap,
    exportFleetExcel: exportFleetExcel,
    exportMissionExcel: exportMissionExcel,
    exportMissionPdf: exportMissionPdf,
    shareMissionWhatsApp: shareMissionWhatsApp,
    openManualRefuelModal: openManualRefuelModal,
    submitManualRefuel: submitManualRefuel,
    closeModal: closeModal,
    isolateOnMap: isolateOnMap,
    isolateSelectedOnMap: function () {
      var names = getAllTrucks().filter(function (t) { return S.selectedIds.has(t.id); }).map(function (t) { return t.name; });
      isolateOnMap(names);
    },
    askAiFuelAudit: function () {
      if (window.FleetAIChat) {
        window.FleetAIChat.openWithPrompt('Fais un audit carburant complet de la flotte : quels camions sont en carburant critique ou bas, combien de litres faut-il pour les ravitailler et génère un Excel.');
      }
    },
    // Exposed for automated unit verification
    _optimizeStopOrder: optimizeStopOrder,
    _simulateTruckFuelLegs: simulateTruckFuelLegs
  };

  function hookUi() {
    if (window.ui && !window.ui._fuelCenterHooked) {
      window.ui._fuelCenterHooked = true;
      window.ui.renderFuelSection = function () { FuelCenter.render(); };
      window.ui.goToPlanning = function (truckId) { FuelCenter.openPlannerFor([String(truckId)]); };
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(hookUi, 250); });
  else setTimeout(hookUi, 250);
  setTimeout(hookUi, 1200);
})();
