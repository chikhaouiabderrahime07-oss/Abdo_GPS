'use strict';
/**
 * ai-chatbot-routes.js — Autonomous Multi-Tasking Gemini AI Fleet Copilot
 * Supports 14 live tools: Fleet KPIs, Truck Search, Full GPS History + Auto-Draw on Map,
 * Multi-Truck Trip/Gasoil Calculator + Map Route Drawing, Fuel Drain/Theft Scanner,
 * Speeding Violations, Zone Events, Maintenance/Vidange Audit, Drivers & Trailers,
 * App Navigation, Interactive Vidange Declaration & On-Demand Styled Excel (.xlsx) Export.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { detectRefillsV4, detectDrainsV4 } = require('./refuel-detector');
const createExtraTools = require('./ai-tools-extra').create;
const { createOpenTools } = require('./ai-open-tools');
const { createActionsEngine } = require('./ai-actions-engine');
const dynamicMaintenanceRoutes = require('./dynamic-maintenance-routes');
const { createCompanion } = require('./ai-companion-routes');
const { createOmniEngines } = require('./ai-omni-engines');

const GeocodeCacheSchema = new mongoose.Schema({
  key: { type: String, unique: true, index: true },
  commune: String,
  wilaya: String,
  label: String,
  updatedAt: { type: Date, default: Date.now }
});
const GeocodeCache = mongoose.models.GeocodeCache || mongoose.model('GeocodeCache', GeocodeCacheSchema);
const RAM_GEO_CACHE = new Map();
const DEFAULT_GEOAPIFY_KEYS = [
  process.env.GEOAPIFY_API_KEY,
  'b6fb88dee9494c9bab15b4f8e6bfbd58',
  '832c356155ea435abedef3b97ea6ac7f'
].filter(Boolean);
let geoKeyRotIdx = 0;

const ALGERIA_CITIES = [
  { n: 'Adrar', lat: 27.8742, lng: -0.2939 }, { n: 'Chlef', lat: 36.1652, lng: 1.3345 },
  { n: 'Laghouat', lat: 33.8000, lng: 2.8651 }, { n: 'Oum El Bouaghi', lat: 35.8754, lng: 7.1135 },
  { n: 'Batna', lat: 35.5559, lng: 6.1741 }, { n: 'Bejaia', lat: 36.7525, lng: 5.0556 },
  { n: 'Biskra', lat: 34.8481, lng: 5.7248 }, { n: 'Bechar', lat: 31.6167, lng: -2.2167 },
  { n: 'Blida', lat: 36.4700, lng: 2.8277 }, { n: 'Bouira', lat: 36.3749, lng: 3.9020 },
  { n: 'Tamanrasset', lat: 22.7850, lng: 5.5228 }, { n: 'Tebessa', lat: 35.4042, lng: 8.1242 },
  { n: 'Tlemcen', lat: 34.8783, lng: -1.3150 }, { n: 'Tiaret', lat: 35.3710, lng: 1.3170 },
  { n: 'Tizi Ouzou', lat: 36.7118, lng: 4.0459 }, { n: 'Alger', lat: 36.7538, lng: 3.0588 },
  { n: 'Algiers', lat: 36.7538, lng: 3.0588 }, { n: 'Djelfa', lat: 34.6728, lng: 3.2630 },
  { n: 'Jijel', lat: 36.8205, lng: 5.7667 }, { n: 'Setif', lat: 36.1905, lng: 5.4107 },
  { n: 'Saida', lat: 34.8303, lng: 0.1517 }, { n: 'Skikda', lat: 36.8762, lng: 6.9092 },
  { n: 'Sidi Bel Abbes', lat: 35.1899, lng: -0.6308 }, { n: 'Annaba', lat: 36.9000, lng: 7.7667 },
  { n: 'Guelma', lat: 36.4621, lng: 7.4261 }, { n: 'Constantine', lat: 36.3650, lng: 6.6147 },
  { n: 'Medea', lat: 36.2642, lng: 2.7539 }, { n: 'Mostaganem', lat: 35.9311, lng: 0.0892 },
  { n: 'Msila', lat: 35.7058, lng: 4.5419 }, { n: 'Mascara', lat: 35.3966, lng: 0.1403 },
  { n: 'Ouargla', lat: 31.9493, lng: 5.3250 }, { n: 'Oran', lat: 35.6977, lng: -0.6337 },
  { n: 'El Bayadh', lat: 33.6832, lng: 1.0193 }, { n: 'Illizi', lat: 26.5050, lng: 8.4820 },
  { n: 'Bordj Bou Arreridj', lat: 36.0732, lng: 4.7611 }, { n: 'Boumerdes', lat: 36.7664, lng: 3.4772 },
  { n: 'El Tarf', lat: 36.7672, lng: 8.3138 }, { n: 'Tindouf', lat: 27.6711, lng: -8.1474 },
  { n: 'Tissemsilt', lat: 35.6072, lng: 1.8108 }, { n: 'El Oued', lat: 33.3683, lng: 6.8674 },
  { n: 'Khenchela', lat: 35.4358, lng: 7.1433 }, { n: 'Souk Ahras', lat: 36.2864, lng: 7.9511 },
  { n: 'Tipaza', lat: 36.5897, lng: 2.4475 }, { n: 'Mila', lat: 36.4503, lng: 6.2644 },
  { n: 'Ain Defla', lat: 36.2640, lng: 1.9679 }, { n: 'Naama', lat: 33.2667, lng: -0.3167 },
  { n: 'Ain Temouchent', lat: 35.2975, lng: -1.1404 }, { n: 'Ghardaia', lat: 32.4909, lng: 3.6735 },
  { n: 'Relizane', lat: 35.7373, lng: 0.5560 }, { n: 'Touggourt', lat: 33.1053, lng: 6.0580 },
  { n: 'Hassi Messaoud', lat: 31.6804, lng: 6.0729 }, { n: 'El Mghair', lat: 33.9506, lng: 5.9242 },
  { n: 'Ouled Djellal', lat: 34.4333, lng: 5.0667 }, { n: 'In Salah', lat: 27.1935, lng: 2.4607 },
  { n: 'Beni Abbes', lat: 30.1322, lng: -2.1667 }, { n: 'Arzew', lat: 35.8506, lng: -0.3180 },
  { n: 'El Eulma', lat: 36.1528, lng: 5.6902 }, { n: 'Barika', lat: 35.3890, lng: 5.3658 },
  { n: 'Tolga', lat: 34.7222, lng: 5.3785 }, { n: 'Hassi Rmel', lat: 32.9286, lng: 3.2725 }
];

function normStr(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function haversineKm(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return 0;
  const R = 6371, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function registerRoutes(app, deps) {
  const {
    checkAccess, requireSuperuser, auditSafety, Truck, Refuel, Maintenance, ZoneEvent, SpeedViolation, Driver, Trailer,
    RepairOrder, VehicleReference, TransportReportEntry, emailAlerts,
    getSettings, getTruckConfig, calculateVidangeStatus,
    resolveLocationName, getLiveTrucksSnapshot, fetchGpsHistoryWindow,
    normalizeGpsHistoryMessages, parseGpsDateTimeFlexible, httpFetch, getDefaultGeminiKeys
  } = deps;

  // Prefer native Node fetch (HTTP keep-alive + native AbortSignal.timeout) unless a custom mock fetch was injected for tests
  const isNodeFetchV2 = httpFetch && /node-fetch/i.test(String(httpFetch.name || '')) || (httpFetch && typeof httpFetch.isRedirect === 'function');
  const doFetch = (!httpFetch || (isNodeFetchV2 && typeof global.fetch === 'function')) ? global.fetch : httpFetch;
  const downloadCache = new Map();

  function storeDownload(buffer, filename, contentType) {
    const now = Date.now();
    for (const [k, v] of downloadCache.entries()) {
      if (v.expiresAt <= now) downloadCache.delete(k);
    }
    const id = crypto.randomBytes(12).toString('hex');
    downloadCache.set(id, {
      buffer, filename,
      contentType: contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      expiresAt: now + 30 * 60000
    });
    return { id, filename, downloadUrl: `/api/ai/download/${id}` };
  }

  function resolveDestination(query) {
    const q = normStr(query);
    if (!q) return null;
    const s = (getSettings && getSettings()) || {};
    const customLocs = Array.isArray(s.customLocations) ? s.customLocations : [];
    for (const loc of customLocs) {
      if (normStr(loc.name).includes(q) || q.includes(normStr(loc.name))) {
        return { name: loc.name, lat: parseFloat(loc.lat), lng: parseFloat(loc.lng), type: 'site' };
      }
    }
    for (const c of ALGERIA_CITIES) {
      const nc = normStr(c.n);
      if (nc === q || nc.includes(q) || q.includes(nc)) {
        return { name: c.n, lat: c.lat, lng: c.lng, type: 'city' };
      }
    }
    return null;
  }

  function nearestAlgeriaCity(lat, lng) {
    let bestC = null, bestD = Infinity;
    ALGERIA_CITIES.forEach((c) => {
      const d = haversineKm(lat, lng, c.lat, c.lng);
      if (d < bestD) { bestD = d; bestC = c; }
    });
    if (!bestC) return { commune: '', wilaya: '', label: `${lat.toFixed(3)}, ${lng.toFixed(3)}` };
    return {
      commune: bestC.n,
      wilaya: bestC.n,
      label: bestD < 15 ? bestC.n : `Près de ${bestC.n} (${Math.round(bestD)} km)`
    };
  }

  async function batchResolveCommunes(coordsList) {
    const keys = [];
    const keyCoords = new Map();
    coordsList.forEach(({ lat, lng }) => {
      if (!lat || !lng) return;
      const k = `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
      if (!RAM_GEO_CACHE.has(k) && !keyCoords.has(k)) {
        keyCoords.set(k, { lat: Number(lat), lng: Number(lng) });
        keys.push(k);
      }
    });
    if (keys.length) {
      if (mongoose.connection && mongoose.connection.readyState === 1) {
        try {
          const found = await GeocodeCache.find({ key: { $in: keys } }).maxTimeMS(2000).lean();
          found.forEach((g) => RAM_GEO_CACHE.set(g.key, { commune: g.commune || '', wilaya: g.wilaya || '', label: g.label || '' }));
        } catch (_) {}
      }
      const missing = keys.filter((k) => !RAM_GEO_CACHE.has(k)).slice(0, 8);
      if (missing.length && DEFAULT_GEOAPIFY_KEYS.length) {
        await Promise.all(missing.map(async (k) => {
          const { lat, lng } = keyCoords.get(k);
          const apiKey = DEFAULT_GEOAPIFY_KEYS[(geoKeyRotIdx++) % DEFAULT_GEOAPIFY_KEYS.length];
          try {
            const r = await doFetch(`https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lng}&lang=fr&apiKey=${apiKey}`, { signal: AbortSignal.timeout(2200) });
            if (!r.ok) return;
            const j = await r.json();
            const p = j && j.features && j.features[0] && j.features[0].properties;
            if (!p) return;
            const commune = String(p.city || p.town || p.village || p.municipality || p.suburb || p.county || '').trim();
            const wilaya = String(p.state || p.county || '').replace(/^Wilaya\s+d['e]\s*/i, '').trim();
            const label = [commune, wilaya && normStr(wilaya) !== normStr(commune) ? wilaya : ''].filter(Boolean).join(', ') || String(p.formatted || '').split(',').slice(0, 2).join(',').trim();
            if (label) {
              const entry = { commune: commune || label, wilaya: wilaya || commune || label, label };
              RAM_GEO_CACHE.set(k, entry);
              if (RAM_GEO_CACHE.size > 2500) RAM_GEO_CACHE.delete(RAM_GEO_CACHE.keys().next().value);
              if (mongoose.connection && mongoose.connection.readyState === 1) {
                GeocodeCache.updateOne({ key: k }, { $set: Object.assign({ key: k, updatedAt: new Date() }, entry) }, { upsert: true }).catch(() => {});
              }
            }
          } catch (_) {}
        }));
      }
    }
  }

  function parseTimestampMs(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      if (raw > 1e12) return raw;
      if (raw > 1e9) return raw * 1000;
      return null;
    }
    const s = String(raw).trim();
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s);
      return n > 1e12 ? n : n * 1000;
    }
    if (typeof parseGpsDateTimeFlexible === 'function') {
      const p = parseGpsDateTimeFlexible(s);
      if (Number.isFinite(p)) return p;
    }
    const d = Date.parse(s.includes(' ') && !s.includes('T') ? s.replace(' ', 'T') + 'Z' : s);
    return Number.isFinite(d) ? d : null;
  }

  function formatFrDateTime(ms) {
    if (!Number.isFinite(ms)) return 'date inconnue';
    const d = new Date(ms);
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
      d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  let fleetCache = { data: null, at: 0, inflight: null };
  async function buildFleetDataset(force = false) {
    if (!force && fleetCache.data && (Date.now() - fleetCache.at) < 25000) return fleetCache.data;
    if (!force && fleetCache.inflight) return fleetCache.inflight;
    const job = (async () => {
    const s = (getSettings && getSettings()) || {};
    const liveWithTimeout = async () => {
      if (typeof getLiveTrucksSnapshot !== 'function') return [];
      try {
        return await Promise.race([
          getLiveTrucksSnapshot(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('live-snapshot-timeout')), 8000))
        ]);
      } catch (_) {
        return (fleetCache.data && fleetCache.data.length) ? fleetCache.data.map((t) => ({ id: t.deviceId, imei: t.deviceId, name: t.name, lat: t.lat, lng: t.lng, speed: t.speed, fuelLiters: t.fuelLiters, odometer: t.odometer, isGpsCut: t.status === 'gps_cut' })) : [];
      }
    };
    const [dbTrucks, liveArr, allVid] = await Promise.all([
      Truck.find({ deviceId: { $nin: [null, '', 'undefined', 'null'] } }).lean(),
      liveWithTimeout(),
      Maintenance.find({ type: /vidange/i, status: { $nin: ['annule', 'annulé', 'cancelled'] }, odometer: { $gt: 0 } }, 'deviceId odometer date').sort({ odometer: -1 }).lean()
    ]);

    const lastVidMap = new Map();
    allVid.forEach((v) => { const id = String(v.deviceId || ''); if (id && !lastVidMap.has(id)) lastVidMap.set(id, v); });
    const dbMap = new Map(dbTrucks.map((d) => [String(d.deviceId), d]));
    const dbByName = new Map();
    dbTrucks.forEach((d) => { const nk = normStr(d.truckName); if (nk && !dbByName.has(nk)) dbByName.set(nk, d); });
    const liveMap = new Map();
    (Array.isArray(liveArr) ? liveArr : []).forEach((t) => {
      const id = String(t.imei || t.id || t.deviceId || '').trim();
      if (id && id !== 'undefined' && id !== 'null') liveMap.set(id, t);
    });

    // Strict active fleet parity with live GPS feed (prevents stale/deleted Mongo Truck docs from inflating 80 -> 82!)
    const ids = liveMap.size > 0 ? Array.from(liveMap.keys()) : Array.from(dbMap.keys());
    const coordsToResolve = [];
    ids.forEach((id) => {
      const live = liveMap.get(id) || {};
      const db = dbMap.get(id) || {};
      const lt = parseFloat(live.lat ?? db.lat ?? 0) || 0;
      const lg = parseFloat(live.lng ?? db.lng ?? 0) || 0;
      if (lt && lg) coordsToResolve.push({ lat: lt, lng: lg });
    });
    await batchResolveCommunes(coordsToResolve);
    const nowMs = Date.now();
    const computed = ids.map((id) => {
      const live = liveMap.get(id) || {};
      const cfg = (getTruckConfig && getTruckConfig(id)) || {};
      const liveName = cfg.alias || live.name || '';
      const db = dbMap.get(id) || (liveName ? dbByName.get(normStr(liveName)) : null) || {};
      const name = liveName || db.truckName || id;
      const lat = parseFloat(live.lat ?? db.lat ?? 0) || 0;
      const lng = parseFloat(live.lng ?? db.lng ?? 0) || 0;
      const speed = Math.round(parseFloat(live.speed ?? db.speed ?? 0) || 0);
      const cap = Number(cfg.fuelTankCapacity || s.defaultFuelCapacity || 600);
      const conso = Math.max(12, Number(cfg.fuelConsumption || s.defaultFuelConsumption || 35));
      const margin = Number(cfg.securityMarginLiters || s.defaultSecurityMargin || 80);

      let fuelL = parseFloat(live.fuelLiters ?? db.lastFuelLiters ?? NaN);
      if (!Number.isFinite(fuelL)) {
        const rawSensor = parseFloat(live.params && (live.params.io87 ?? live.params.fuel));
        if (Number.isFinite(rawSensor)) fuelL = rawSensor <= 100 ? (rawSensor / 100) * cap : rawSensor;
        else fuelL = 0;
      }
      fuelL = Math.max(0, Math.round(fuelL));
      const fuelPct = cap > 0 ? Math.min(100, Math.round((fuelL / cap) * 100)) : 0;
      const rangeKm = Math.round((fuelL / conso) * 100);

      let odo = Math.round(parseFloat(live.odometer || 0));
      if (!odo && live.params && live.params.io192) odo = Math.round(parseInt(live.params.io192, 10) / 1000);
      if (!odo) odo = Math.round(parseFloat(db.manualOdometer || db.odometer || 0));

      const lv = lastVidMap.get(id);
      const ovr = s.vidangeOverrides && s.vidangeOverrides[id];
      const anchor = (lv && lv.odometer) || (ovr && (ovr.lastVidangeKm || ovr.odometerAtConfirm)) || null;
      const vCfg = {
        vidangeStartKm: cfg.vidangeStartKm ?? s.vidangeStartKm ?? 5000,
        vidangeRotationKm: cfg.vidangeRotationKm ?? s.vidangeRotationKm ?? 25000,
        vidangeAlertKm: cfg.vidangeAlertKm ?? s.vidangeAlertKm ?? 500
      };
      const vStat = calculateVidangeStatus ? calculateVidangeStatus(odo, vCfg, anchor) : { nextKm: 0, kmUntilNext: 0, alert: false };

      // Exact Geofence Match against Company Sites/Zones (Main Site 'douroub', Workshops 'maintenance', Clients, Stations)
      const customLocs = Array.isArray(s.customLocations) ? s.customLocations : [];
      let matchedSite = null, matchedDistM = Infinity;
      let nearestSite = null, nearestDistM = Infinity;
      if (lat && lng) {
        for (let zi = 0; zi < customLocs.length; zi++) {
          const z = customLocs[zi];
          const zLat = parseFloat(z && z.lat), zLng = parseFloat(z && z.lng);
          if (!z || !z.name || !Number.isFinite(zLat) || !Number.isFinite(zLng) || (zLat === 0 && zLng === 0)) continue;
          const dM = haversineKm(lat, lng, zLat, zLng) * 1000;
          if (dM < nearestDistM) { nearestDistM = dM; nearestSite = z; }
          const rM = Math.max(100, parseFloat(z.radius) || 500);
          if (dM <= rM && dM < matchedDistM) { matchedDistM = dM; matchedSite = z; }
        }
      }
      const siteName = matchedSite ? String(matchedSite.name) : null;
      const siteType = matchedSite ? String(matchedSite.type || 'other').toLowerCase() : null;

      // Canonical Commune/Wilaya resolution (cached Geoapify -> fallback nearest Algerian city — NEVER raw lat,lng guesses!)
      const geoKey = (lat && lng) ? `${lat.toFixed(3)},${lng.toFixed(3)}` : '';
      const cachedGeo = geoKey ? RAM_GEO_CACHE.get(geoKey) : null;
      const fallbackCity = (lat && lng) ? nearestAlgeriaCity(lat, lng) : { commune: '', wilaya: '', label: 'Position inconnue' };
      const commune = (cachedGeo && cachedGeo.commune) || fallbackCity.commune || '';
      const wilaya = (cachedGeo && cachedGeo.wilaya) || fallbackCity.wilaya || '';
      const areaLabel = (cachedGeo && cachedGeo.label) || fallbackCity.label || 'Position inconnue';
      const placeStr = siteName ? (commune && !normStr(siteName).includes(normStr(commune)) ? `${siteName} (${commune})` : siteName) : areaLabel;

      // 3-Level Smart GPS Diagnostics: live (<=2h) | stale (2h-24h) | dead (>24h or invalid fix) + immobile >3d outside base
      const rawTs = live.dt_tracker || live.dt_server || live.lastUpdate || live.timestamp || live.time || live.last_gps || db.lastUpdate;
      const lastPingMs = parseTimestampMs(rawTs);
      const silentMin = lastPingMs ? Math.max(0, Math.round((nowMs - lastPingMs) / 60000)) : null;
      const silentHours = silentMin !== null ? Math.round((silentMin / 60) * 10) / 10 : null;
      const silentDays = silentHours !== null ? Math.floor(silentHours / 24) : null;
      const lastPingLabel = lastPingMs ? formatFrDateTime(lastPingMs) : 'date inconnue';
      const invalidFix = !lat || !lng || live.loc_valid === '0' || live.loc_valid === 0 || !!live.isGpsCut;

      let gpsHealth = 'live';
      if (invalidFix || (silentHours !== null && silentHours >= 24)) gpsHealth = 'dead';
      else if (silentHours !== null && silentHours >= 2) gpsHealth = 'stale';

      const lastMoveMs = parseTimestampMs(db.lastMovementTime);
      const immobileDays = (gpsHealth === 'live' && speed < 1 && lastMoveMs)
        ? Math.max(0, Math.floor((nowMs - lastMoveMs) / 86400000))
        : 0;
      const immobileAlert = gpsHealth === 'live' && speed < 1 && siteType !== 'douroub' && siteType !== 'maintenance' && immobileDays >= 3;

      let locName = placeStr;
      if (gpsHealth === 'dead') {
        const durTxt = silentDays >= 1 ? `${silentDays} jour(s)` : (silentHours !== null ? `${Math.round(silentHours)}h` : 'durée inconnue');
        locName = `⚠️ GPS COUPÉ/FIGÉ depuis ${durTxt} — dernière pos. connue : ${placeStr} (${lastPingLabel})`;
      } else if (gpsHealth === 'stale') {
        locName = `⏳ Signal GPS retardé (${Math.round(silentHours)}h) — ${placeStr} (dernier ping ${lastPingLabel})`;
      } else if (immobileAlert) {
        locName = `${placeStr} (⚠️ immobile ${immobileDays}j hors base)`;
      }

      const isGpsCut = gpsHealth === 'dead';
      return {
        deviceId: id, name, lat, lng, speed,
        status: isGpsCut ? 'gps_cut' : (speed >= 1 ? 'moving' : 'stopped'),
        gpsHealth,
        silentHours,
        silentDays,
        lastPingMs,
        lastPingLabel,
        immobileDays,
        immobileAlert,
        location: locName,
        placeLabel: placeStr,
        commune,
        wilaya,
        siteName,
        siteType,
        inMainSite: !isGpsCut && siteType === 'douroub',
        inMaintenanceZone: !isGpsCut && siteType === 'maintenance',
        inClientZone: !isGpsCut && (siteType === 'client' || siteType === 'final_client'),
        nearestSiteName: nearestSite ? String(nearestSite.name) : null,
        nearestSiteKm: Number.isFinite(nearestDistM) ? Math.round(nearestDistM / 100) / 10 : null,
        fuelLiters: fuelL, fuelPercent: fuelPct, tankCapacity: cap,
        consumptionL100: conso, securityMargin: margin, autonomyKm: rangeKm,
        isLowFuel: fuelPct > 0 && fuelPct <= 30,
        isCriticalFuel: fuelPct > 0 && fuelPct <= 15,
        odometer: odo,
        vidangeNextKm: vStat.nextKm || 0,
        vidangeKmLeft: vStat.kmUntilNext || 0,
        vidangeAlert: !!vStat.alert,
        vidangeOverdue: (vStat.kmUntilNext || 0) < 0,
        lastVidangeKm: lv ? Math.round(lv.odometer) : 0,
        chassisNumber: db.chassisNumber || '',
        immatriculation: db.immatriculation || '',
        carteNaftal: db.carteNaftal || '',
        driverName: db.driverName || '',
        driverPhone: db.driverPhone || '',
        trailer: db.trailer || '',
        situation: db.situation || 'disponible'
      };
    });
    fleetCache = { data: computed, at: Date.now(), inflight: null };
    return computed;
    })();
    fleetCache.inflight = job;
    try { return await job; } finally { if (fleetCache.inflight === job) fleetCache.inflight = null; }
  }

  function extractTruckCodeKey(str) {
    const m = normStr(str).replace(/\s+/g, '').match(/^t0*(\d+)$/);
    return m ? ('t' + parseInt(m[1], 10)) : '';
  }

  function filterTrucksByNames(fleet, names) {
    if (!Array.isArray(names) || !names.length) return fleet;
    const lowered = names.map((n) => normStr(n)).filter(Boolean);
    if (!lowered.length || lowered.includes('all') || lowered.includes('tous')) return fleet;

    const matchedIds = new Set();
    const matched = [];
    const addOnce = (t) => { if (!matchedIds.has(t.deviceId)) { matchedIds.add(t.deviceId); matched.push(t); } };

    for (const q of lowered) {
      const qc = q.replace(/\s+/g, '');
      const qCode = extractTruckCodeKey(qc);
      const qEsc = qc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryRe = new RegExp(`(^|[^a-z0-9])${qEsc}([^a-z0-9]|$)`, 'i');

      // Pass 1: Strict exact / word-boundary / canonical code match (so T01 NEVER matches T010!)
      const exactHits = fleet.filter((t) => {
        const tn = normStr(t.name);
        const compact = tn.replace(/\s+/g, '');
        if (normStr(t.deviceId) === q || compact === qc || tn === q) return true;
        if (qCode) {
          const firstTok = tn.split(/[\s\-_/]+/)[0] || '';
          if (extractTruckCodeKey(compact) === qCode || extractTruckCodeKey(firstTok) === qCode) return true;
        }
        return boundaryRe.test(tn) || (t.immatriculation && normStr(t.immatriculation) === q);
      });
      if (exactHits.length) {
        exactHits.forEach(addOnce);
        continue;
      }

      // Pass 2: Fallback substring match only when no exact match exists
      fleet.filter((t) => {
        const tn = normStr(t.name);
        const compact = tn.replace(/\s+/g, '');
        return tn.includes(q) || compact.includes(qc) || normStr(t.immatriculation).includes(q);
      }).forEach(addOnce);
    }
    return matched;
  }

  const extraTools = createExtraTools({
    ALGERIA_CITIES, normStr, haversineKm, resolveDestination, filterTrucksByNames,
    Refuel, Maintenance, ZoneEvent, SpeedViolation, RepairOrder, VehicleReference,
    TransportReportEntry, getSettings, resolveLocationName, fetchGpsHistoryWindow,
    parseGpsDateTimeFlexible, doFetch, storeDownload
  });

  const openTools = createOpenTools({
    Refuel, Maintenance, ZoneEvent, Driver,
    normStr, doFetch, storeDownload
  });

  const actionsEngine = createActionsEngine({
    Truck, VehicleReference, Driver, Trailer, Maintenance, Refuel,
    auditSafety,
    invalidateFleetCache: () => { fleetCache.at = 0; },
    storeDownload
  });
  actionsEngine.registerRoutes(app, checkAccess, requireSuperuser);
  const omniEngines = createOmniEngines({
    Truck, Refuel, Maintenance, ZoneEvent, SpeedViolation, Driver, Trailer,
    RepairOrder, VehicleReference, TransportReportEntry,
    filterTrucksByNames, haversineKm, resolveDestination, normStr,
    fetchGpsHistoryWindow, normalizeGpsHistoryMessages, parseGpsDateTimeFlexible,
    storeDownload
  });
  let voiceCompanion = null;

  function computeTripFuelRows(fleet, truckNames, destination, roundTrip) {
    const dest = resolveDestination(destination);
    if (!dest) return { error: `Destination "${destination}" introuvable. Précisez une wilaya algérienne ou un site configuré.` };
    const targets = filterTrucksByNames(fleet, truckNames);
    if (!targets.length) return { error: `Aucun camion trouvé pour : ${(truckNames || []).join(', ')}` };

    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const mult = roundTrip ? 2 : 1;

    const rows = targets.map((t) => {
      const crow = (t.lat && t.lng) ? haversineKm(t.lat, t.lng, dest.lat, dest.lng) : 0;
      const roadKm = Math.round(crow * 1.24 * mult);
      const neededL = Math.round((roadKm / 100) * t.consumptionL100);
      const deltaL = t.fuelLiters - neededL;
      const toAddL = Math.max(0, (neededL + t.securityMargin) - t.fuelLiters);
      const costDa = Math.round(neededL * priceL);
      const verdict = deltaL >= t.securityMargin ? 'OK' : (deltaL >= 0 ? 'JUSTE (marge faible)' : 'PLEIN REQUIS');
      return {
        truck: t.name, driver: t.driverName || '—', currentLocation: t.location,
        destination: dest.name + (roundTrip ? ' (Aller-Retour)' : ''),
        distanceKm: roadKm, estimatedHours: +(roadKm / 65).toFixed(1),
        consumptionL100: t.consumptionL100, fuelNeededLiters: neededL,
        currentFuelLiters: t.fuelLiters, securityMarginLiters: t.securityMargin,
        fuelToAddLiters: toAddL, estimatedCostDA: costDa, verdict,
        lat: t.lat, lng: t.lng
      };
    }).sort((a, b) => a.distanceKm - b.distanceKm);

    return {
      destination: dest.name, destLat: dest.lat, destLng: dest.lng,
      roundTrip: !!roundTrip, pricePerLiterDA: priceL,
      totalTrucks: rows.length,
      totalFuelNeededLiters: rows.reduce((a, r) => a + r.fuelNeededLiters, 0),
      totalFuelToAddLiters: rows.reduce((a, r) => a + r.fuelToAddLiters, 0),
      totalCostDA: rows.reduce((a, r) => a + r.estimatedCostDA, 0),
      rows
    };
  }

  // Parse raw GPS history into clean points, stops, refills, drains & downsampled polyline for Map
  async function analyzeAndBuildHistoryMapPayload(truck, startMs, endMs) {
    if (typeof fetchGpsHistoryWindow !== 'function') {
      return { error: 'Historique GPS serveur indisponible.' };
    }
    const raw = await fetchGpsHistoryWindow(String(truck.deviceId), startMs, endMs, 3);
    const parseTs = typeof parseGpsDateTimeFlexible === 'function' ? parseGpsDateTimeFlexible : (v) => new Date(v).getTime();
    const cap = truck.tankCapacity || 600;

    let pts;
    if (typeof normalizeGpsHistoryMessages === 'function') {
      pts = normalizeGpsHistoryMessages(raw, String(truck.deviceId), getTruckConfig ? getTruckConfig(truck.deviceId) : {})
        .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0)
        .map((p) => ({
          time: p.time, lat: p.lat, lng: p.lng,
          speed: Math.round(p.speed || 0),
          liters: Number.isFinite(p.fuelLiters) && p.fuelLiters > 0 ? p.fuelLiters : NaN,
          ign: p.ign || 0
        }));
    } else {
      pts = (Array.isArray(raw) ? raw : []).map((m) => {
        const isArr = Array.isArray(m);
        const tm = parseTs(isArr ? m[0] : (m.dt_tracker || m.dt_server || m.time || m.timestamp));
        const lat = parseFloat(isArr ? m[1] : m.lat);
        const lng = parseFloat(isArr ? m[2] : m.lng);
        const speed = Math.round(parseFloat(isArr ? m[5] : m.speed) || 0);
        const params = isArr ? (m[6] || {}) : (m.params || {});
        const rawFuel = parseFloat(params.io87 ?? params.fuel ?? (!isArr ? (m.fuelLiters ?? m.fuel) : NaN));
        const liters = Number.isFinite(rawFuel) ? (rawFuel <= 100 ? (rawFuel / 100) * cap : rawFuel) : NaN;
        const ign = parseInt(params.io239 ?? params.io1 ?? params.acc ?? (!isArr ? m.ign : 0), 10) || 0;
        return { time: tm, lat, lng, speed, liters, ign };
      }).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0)
        .sort((a, b) => a.time - b.time);
    }

    if (pts.length < 2) {
      return {
        truckName: truck.name, deviceId: truck.deviceId, pointCount: pts.length,
        distanceKm: 0, maxSpeed: 0, stops: [], refills: [], drains: [],
        error: `Aucun point GPS trouvé pour ${truck.name} sur cette période.`
      };
    }

    let distKm = 0, maxSpeed = 0, drivingMs = 0, stoppedMs = 0;
    const stops = [];
    let curStop = null;

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1], cur = pts[i];
      const dt = Math.max(0, Math.min(3600000, cur.time - prev.time));
      const seg = haversineKm(prev.lat, prev.lng, cur.lat, cur.lng);
      if (seg < 25) distKm += seg;
      if (cur.speed > maxSpeed) maxSpeed = cur.speed;
      if (cur.speed >= 3) {
        drivingMs += dt;
        if (curStop) {
          const durMin = Math.round((curStop.end - curStop.start) / 60000);
          if (durMin >= 10) {
            stops.push({
              lat: curStop.lat, lng: curStop.lng,
              startTime: curStop.start, endTime: curStop.end,
              durationMin: durMin,
              durationStr: durMin >= 60 ? `${Math.floor(durMin / 60)}h ${durMin % 60}m` : `${durMin} min`,
              locationName: resolveLocationName ? resolveLocationName(curStop.lat, curStop.lng) : ''
            });
          }
          curStop = null;
        }
      } else {
        stoppedMs += dt;
        if (!curStop) curStop = { lat: cur.lat, lng: cur.lng, start: cur.time, end: cur.time };
        else curStop.end = cur.time;
      }
    }
    if (curStop) {
      const durMin = Math.round((curStop.end - curStop.start) / 60000);
      if (durMin >= 10) {
        stops.push({
          lat: curStop.lat, lng: curStop.lng,
          startTime: curStop.start, endTime: curStop.end,
          durationMin: durMin,
          durationStr: durMin >= 60 ? `${Math.floor(durMin / 60)}h ${durMin % 60}m` : `${durMin} min`,
          locationName: resolveLocationName ? resolveLocationName(curStop.lat, curStop.lng) : ''
        });
      }
    }

    const fuelPts = pts.filter((p) => Number.isFinite(p.liters));
    const refills = detectRefillsV4(fuelPts, { minRefuelLiters: 50, maxRealisticRefillLiters: cap + 100 }).map((r) => ({
      lat: r.lat, lng: r.lng, volume: r.addedLiters, oldLevel: r.oldLevel, newLevel: r.newLevel,
      time: r.time, durationMin: r.durationMin, confidence: r.confidence,
      location: resolveLocationName ? resolveLocationName(r.lat, r.lng) : ''
    }));
    const drains = detectDrainsV4(fuelPts, { minDrainLiters: 40 });

    // Downsample polyline for crisp, instant Mapbox rendering (max 700 points)
    const step = Math.max(1, Math.floor(pts.length / 700));
    const sampled = [];
    for (let i = 0; i < pts.length; i += step) sampled.push(pts[i]);
    if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1]);

    const estFuelConsumed = Math.round((distKm / 100) * truck.consumptionL100);
    return {
      truckName: truck.name,
      deviceId: truck.deviceId,
      from: new Date(startMs).toISOString(),
      to: new Date(endMs).toISOString(),
      pointCount: pts.length,
      distanceKm: Math.round(distKm * 10) / 10,
      estFuelConsumedLiters: estFuelConsumed,
      maxSpeed,
      drivingHours: +(drivingMs / 3600000).toFixed(1),
      stoppedHours: +(stoppedMs / 3600000).toFixed(1),
      stopCount: stops.length,
      refillCount: refills.length,
      totalRefilledLiters: refills.reduce((s, r) => s + (r.volume || 0), 0),
      drainCount: drains.length,
      stops: stops.slice(0, 40),
      refills,
      drains,
      mapPayload: {
        truckId: truck.deviceId,
        truckName: truck.name,
        distanceKm: Math.round(distKm * 10) / 10,
        fuelLiters: estFuelConsumed,
        coords: sampled.map((p) => [p.lng, p.lat]),
        points: sampled.map((p) => ({ lat: p.lat, lng: p.lng, speed: p.speed, time: p.time, dt_tracker: new Date(p.time).toISOString() })),
        stops: stops.slice(0, 40),
        refills
      }
    };
  }

  async function buildExcelArtifact(args, fleet) {
    const type = String(args.type || 'fleet_live');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Douroub FleetOS AI';
    wb.created = new Date();
    const styleHdr = (row, argb) => {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb || 'FF0284C7' } };
      row.alignment = { vertical: 'middle', horizontal: 'center' };
      row.height = 24;
    };

    let filename = `Douroub_AI_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
    let rowCount = 0;

    if (type === 'trip_fuel' && args.destination) {
      const calc = computeTripFuelRows(fleet, args.truckNames, args.destination, !!args.roundTrip);
      if (calc.error) return calc;
      const ws = wb.addWorksheet(`Trajet ${calc.destination}`.slice(0, 30));
      ws.columns = [
        { header: 'Camion', key: 'truck', width: 14 }, { header: 'Chauffeur', key: 'driver', width: 18 },
        { header: 'Position Actuelle', key: 'currentLocation', width: 26 }, { header: 'Destination', key: 'destination', width: 22 },
        { header: 'Distance (km)', key: 'distanceKm', width: 15 }, { header: 'Durée (h)', key: 'estimatedHours', width: 12 },
        { header: 'Conso (L/100)', key: 'consumptionL100', width: 14 }, { header: 'Gasoil Requis (L)', key: 'fuelNeededLiters', width: 18 },
        { header: 'Gasoil Actuel (L)', key: 'currentFuelLiters', width: 18 }, { header: 'À Ajouter (L)', key: 'fuelToAddLiters', width: 15 },
        { header: 'Coût Est. (DA)', key: 'estimatedCostDA', width: 16 }, { header: 'Statut', key: 'verdict', width: 20 }
      ];
      styleHdr(ws.getRow(1), 'FF059669');
      calc.rows.forEach((r) => ws.addRow(r));
      ws.addRow({
        truck: 'TOTAL', fuelNeededLiters: calc.totalFuelNeededLiters,
        fuelToAddLiters: calc.totalFuelToAddLiters, estimatedCostDA: calc.totalCostDA
      }).font = { bold: true };
      rowCount = calc.rows.length;
      filename = `Gasoil_${calc.destination.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    } else if (type === 'vidange_planning') {
      const ws = wb.addWorksheet('Planification Vidanges');
      ws.columns = [
        { header: 'Camion', key: 'name', width: 14 }, { header: 'Chauffeur', key: 'driverName', width: 18 },
        { header: 'Statut GPS', key: 'status', width: 14 }, { header: 'Odomètre (km)', key: 'odometer', width: 16 },
        { header: 'Dernière Vidange', key: 'lastVidangeKm', width: 18 }, { header: 'Prochaine (km)', key: 'vidangeNextKm', width: 16 },
        { header: 'Reste / Retard (km)', key: 'vidangeKmLeft', width: 20 }, { header: 'Urgence', key: 'urg', width: 16 }
      ];
      styleHdr(ws.getRow(1), 'FFD97706');
      const list = filterTrucksByNames(fleet, args.truckNames).sort((a, b) => a.vidangeKmLeft - b.vidangeKmLeft);
      list.forEach((t) => ws.addRow({ ...t, urg: t.vidangeOverdue ? 'EN RETARD' : (t.vidangeAlert ? 'ALERTE' : 'OK') }));
      rowCount = list.length;
      filename = `Planification_Vidanges_${new Date().toISOString().slice(0, 10)}.xlsx`;
    } else if (type === 'refuel_history') {
      const days = Math.max(1, Math.min(365, Number(args.days) || 30));
      const docs = await Refuel.find({ timestamp: { $gte: new Date(Date.now() - days * 86400000) } }).sort({ timestamp: -1 }).limit(5000).lean();
      const filtered = (Array.isArray(args.truckNames) && args.truckNames.length)
        ? docs.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))))
        : docs;
      const ws = wb.addWorksheet('Historique Gasoil');
      ws.columns = [
        { header: 'Date', key: 'dt', width: 20 }, { header: 'Camion', key: 'tr', width: 15 },
        { header: 'Ajouté (L)', key: 'ad', width: 13 }, { header: 'Avant (L)', key: 'ol', width: 12 },
        { header: 'Après (L)', key: 'nl', width: 12 }, { header: 'Lieu', key: 'loc', width: 28 }, { header: 'Source', key: 'src', width: 16 }
      ];
      styleHdr(ws.getRow(1), 'FF0F766E');
      filtered.forEach((r) => ws.addRow({
        dt: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
        tr: r.truckName || r.deviceId, ad: Math.round(r.addedLiters || 0),
        ol: Math.round(r.oldLevel || 0), nl: Math.round(r.newLevel || 0),
        loc: r.locationName || '', src: r.source || 'auto'
      }));
      rowCount = filtered.length;
      filename = `Historique_Gasoil_${days}j_${new Date().toISOString().slice(0, 10)}.xlsx`;
    } else if (type === 'custom_table' && Array.isArray(args.columns) && Array.isArray(args.rows)) {
      const ws = wb.addWorksheet(String(args.title || 'Rapport IA').slice(0, 30));
      ws.columns = args.columns.map((c, idx) => ({ header: String(c), key: 'c' + idx, width: 20 }));
      styleHdr(ws.getRow(1), 'FF4F46E5');
      args.rows.forEach((r) => {
        const obj = {};
        if (Array.isArray(r)) r.forEach((v, idx) => { obj['c' + idx] = v; });
        ws.addRow(obj);
      });
      rowCount = args.rows.length;
      filename = `${String(args.title || 'Rapport_IA').replace(/[^a-zA-Z0-9_-]/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    } else {
      const list = filterTrucksByNames(fleet, args.truckNames);
      const ws = wb.addWorksheet('Flotte Live');
      ws.columns = [
        { header: 'Camion', key: 'name', width: 14 }, { header: 'Immatriculation', key: 'immatriculation', width: 18 },
        { header: 'Chauffeur', key: 'driverName', width: 18 }, { header: 'Statut', key: 'status', width: 12 },
        { header: 'Vitesse', key: 'speed', width: 11 }, { header: 'Localisation', key: 'location', width: 28 },
        { header: 'Carburant (L)', key: 'fuelLiters', width: 14 }, { header: 'Carburant (%)', key: 'fuelPercent', width: 14 },
        { header: 'Autonomie (km)', key: 'autonomyKm', width: 15 }, { header: 'Odomètre (km)', key: 'odometer', width: 15 },
        { header: 'Vidange Reste (km)', key: 'vidangeKmLeft', width: 18 }
      ];
      styleHdr(ws.getRow(1), 'FF0284C7');
      list.forEach((t) => ws.addRow(t));
      rowCount = list.length;
      filename = `Etat_Flotte_Live_${new Date().toISOString().slice(0, 10)}.xlsx`;
    }

    const buf = await wb.xlsx.writeBuffer();
    const saved = storeDownload(Buffer.from(buf), filename);
    return { success: true, ...saved, rowCount };
  }

  // 14 Autonomous Agentic Gemini Tools
  const GEMINI_TOOLS = [{
    functionDeclarations: [
      {
        name: 'get_fleet_overview',
        description: 'Retourne les KPI globaux en temps réel de toute la flotte (en route, arrêtés, fuel bas, coupures GPS, retards vidange).',
        parameters: { type: 'OBJECT', properties: {} }
      },
      {
        name: 'find_trucks',
        description: 'Recherche des camions précis (ex: T001, T002) ou filtre par statut (moving, stopped, low_fuel, vidange_due, gps_cut) ou ville/wilaya.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            status: { type: 'STRING' },
            locationQuery: { type: 'STRING' }
          }
        }
      },
      {
        name: 'get_truck_history_and_draw_map',
        description: 'Récupère l\'historique GPS complet d\'un camion (trajet, distance km, vitesse max, arrêts, pleins gasoil, chutes anormales) ET l\'affiche/trace automatiquement sur la carte interactive avec le lecteur animé !',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING', description: 'Code/nom du camion (ex: T001)' },
            days: { type: 'NUMBER', description: 'Nombre de jours en arrière (par défaut 1, max 14)' },
            hours: { type: 'NUMBER', description: 'Optionnel: nombre d\'heures en arrière (ex: 12, 24, 48)' },
            drawOnMap: { type: 'BOOLEAN', description: 'True par défaut: ouvre la carte et trace le parcours + arrêts + pleins automatiquement.' }
          },
          required: ['truckName']
        }
      },
      {
        name: 'calculate_trip_fuel',
        description: 'Calcule la distance routière, durée, gasoil requis, surplus/manque et coût DA pour 1 ou plusieurs camions vers une destination en Algérie (ex: Biskra, Alger, Oran, site), et peut aussi tracer les trajets sur la carte.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            destination: { type: 'STRING' },
            roundTrip: { type: 'BOOLEAN' },
            drawOnMap: { type: 'BOOLEAN', description: 'Si true, ouvre la carte et trace les liaisons vers la destination.' }
          },
          required: ['destination']
        }
      },
      {
        name: 'get_vidange_status',
        description: 'Retourne l\'état des vidanges de la flotte (retards, alertes, prochaines, camions hors-GPS).',
        parameters: {
          type: 'OBJECT',
          properties: {
            onlyUrgent: { type: 'BOOLEAN' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } }
          }
        }
      },
      {
        name: 'get_refuel_stats',
        description: 'Consulte l\'historique des remplissages gasoil sur les N derniers jours (volume, coût, par camion).',
        parameters: {
          type: 'OBJECT',
          properties: {
            days: { type: 'NUMBER' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } }
          }
        }
      },
      {
        name: 'scan_fuel_drains',
        description: 'Analyse les traces GPS carburant pour détecter des vols, siphonages ou fuites anormales de gasoil.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            days: { type: 'NUMBER' },
            minDrainLiters: { type: 'NUMBER' }
          }
        }
      },
      {
        name: 'get_speeding_violations',
        description: 'Consulte l\'historique des excès de vitesse enregistrés pour la flotte ou des camions précis.',
        parameters: {
          type: 'OBJECT',
          properties: {
            days: { type: 'NUMBER' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } }
          }
        }
      },
      {
        name: 'get_zone_events',
        description: 'Consulte les entrées/sorties récentes des camions dans les zones (clients, ateliers maintenance, sites).',
        parameters: {
          type: 'OBJECT',
          properties: {
            days: { type: 'NUMBER' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            zoneQuery: { type: 'STRING' }
          }
        }
      },
      {
        name: 'get_maintenance_records',
        description: 'Consulte l\'historique complet des opérations de maintenance et réparations (vidanges, plaquettes, pannes, coûts).',
        parameters: {
          type: 'OBJECT',
          properties: {
            days: { type: 'NUMBER' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } }
          }
        }
      },
      {
        name: 'get_drivers_and_trailers',
        description: 'Liste les chauffeurs, numéros de téléphone, remorques attelées et disponibilités.',
        parameters: {
          type: 'OBJECT',
          properties: {
            search: { type: 'STRING' }
          }
        }
      },
      {
        name: 'navigate_app',
        description: 'Dirige l\'utilisateur vers une page précise de l\'application (map, dashboard, vidange, reports_gasoil, maintenance, disponibilite, settings) avec filtre optionnel.',
        parameters: {
          type: 'OBJECT',
          properties: {
            target: { type: 'STRING', description: 'map | dashboard | vidange | reports_gasoil | maintenance | disponibilite | settings' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optionnel: sélectionner/zoomer ces camions sur la carte.' }
          },
          required: ['target']
        }
      },
      {
        name: 'propose_vidange_declaration',
        description: 'Propose un bouton 1-clic dans le chat pour déclarer une vidange manuelle pour un camion précis (avec son kilométrage et atelier).',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING' },
            odometer: { type: 'NUMBER' },
            location: { type: 'STRING' }
          },
          required: ['truckName']
        }
      },
      {
        name: 'get_full_truck_dossier',
        description: 'Retourne le dossier 360° COMPLET d\'un camion : position live, chauffeur, remorque, TOUT l\'historique vidanges, consommation totale gasoil et détail par station/ville, coûts maintenance, ordres de réparation, documents expirants, excès de vitesse et zones récentes.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING', description: 'Code camion (ex: T001)' },
            days: { type: 'NUMBER', description: 'Période d\'analyse gasoil/zones en jours (défaut 365)' }
          },
          required: ['truckName']
        }
      },
      {
        name: 'query_refuels_by_location',
        description: 'Compte et liste les remplissages gasoil faits dans une station, ville ou wilaya précise (ex: combien de fois T001 a fait le plein à la station Batna, ou qui a fait le plein à Biskra).',
        parameters: {
          type: 'OBJECT',
          properties: {
            locationQuery: { type: 'STRING', description: 'Nom de station, ville ou wilaya (ex: Batna, Biskra, Naftal)' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            days: { type: 'NUMBER', description: 'Nombre de jours (défaut 365)' },
            radiusKm: { type: 'NUMBER' }
          },
          required: ['locationQuery']
        }
      },
      {
        name: 'analyze_region_visits',
        description: 'Analyse complète (Zones + Traces GPS) du nombre de fois qu\'un ou plusieurs camions ont accédé à une wilaya/région/site (ex: combien de fois T001 est allé dans la région de Biskra sur 30 jours) avec dates d\'entrée, sortie et durées.',
        parameters: {
          type: 'OBJECT',
          properties: {
            region: { type: 'STRING', description: 'Wilaya, ville ou site (ex: Biskra, Alger, Hassi Messaoud)' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            days: { type: 'NUMBER', description: 'Période en jours (défaut 30, max 90)' },
            radiusKm: { type: 'NUMBER' }
          },
          required: ['region']
        }
      },
      {
        name: 'get_expiring_documents',
        description: 'Vérifie les documents véhicules (assurance, contrôle technique, scanner, etc.) expirés ou arrivant bientôt à échéance.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            onlyExpiring: { type: 'BOOLEAN' }
          }
        }
      },
      {
        name: 'get_repair_orders',
        description: 'Consulte les Ordres de Réparation (Atelier) et rapports de transport enregistrés.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            status: { type: 'STRING' }
          }
        }
      },
      {
        name: 'propose_manual_refuel',
        description: 'Propose un bouton 1-clic de confirmation pour enregistrer un remplissage gasoil manuel (ex: après lecture d\'un reçu Naftal ou demande manuelle).',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING' }, addedLiters: { type: 'NUMBER' },
            locationName: { type: 'STRING' }, note: { type: 'STRING' }
          },
          required: ['truckName', 'addedLiters']
        }
      },
      {
        name: 'propose_truck_status',
        description: 'Propose un bouton 1-clic pour changer le statut opérationnel d\'un camion (disponible, maintenance, panne, repos).',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING' },
            situation: { type: 'STRING', description: 'disponible | maintenance | panne | repos' },
            notes: { type: 'STRING' }
          },
          required: ['truckName', 'situation']
        }
      },
      {
        name: 'propose_send_email_alert',
        description: 'Propose un bouton 1-clic pour envoyer un rapport/alerte récapitulatif par Email via le moteur email configuré.',
        parameters: {
          type: 'OBJECT',
          properties: {
            to: { type: 'STRING', description: 'Email destinataire (par défaut admin)' },
            subject: { type: 'STRING' },
            bodySummary: { type: 'STRING' }
          },
          required: ['subject', 'bodySummary']
        }
      },
      {
        name: 'generate_pdf_report',
        description: 'Génère un bouton de téléchargement PDF exécutif formaté pour n\'importe quel tableau/rapport synthétisé.',
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            subtitle: { type: 'STRING' },
            columns: { type: 'ARRAY', items: { type: 'STRING' } },
            rows: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'STRING' } } }
          },
          required: ['title', 'columns', 'rows']
        }
      },
      {
        name: 'get_morning_briefing',
        description: 'Génère le Briefing Exécutif du Jour : taux de disponibilité, camions en route/arrêt/hors-GPS, gasoil des dernières 24h, retards vidange, docs expirants et sessions atelier ouvertes.',
        parameters: { type: 'OBJECT', properties: {} }
      },
      {
        name: 'recommend_best_truck_for_mission',
        description: 'Recommande le TOP 5 des meilleurs camions disponibles à envoyer immédiatement pour une mission vers une destination en Algérie (score proximité + carburant + vidange OK + disponibilité).',
        parameters: {
          type: 'OBJECT',
          properties: {
            destination: { type: 'STRING' },
            roundTrip: { type: 'BOOLEAN' },
            topN: { type: 'NUMBER' }
          },
          required: ['destination']
        }
      },
      {
        name: 'compare_trucks',
        description: 'Compare 2 à 6 camions côte à côte sur N jours (gasoil consommé, coût gasoil DA, maintenance, excès de vitesse, autonomie et état vidange).',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            days: { type: 'NUMBER' }
          },
          required: ['truckNames']
        }
      },
      {
        name: 'get_fleet_cost_summary',
        description: 'Calcule le budget & coût total flotte sur N jours : Gasoil (DA) + Maintenance/Vidanges (DA) + Ordres de Réparation (DA), classé par camion le plus coûteux.',
        parameters: {
          type: 'OBJECT',
          properties: { days: { type: 'NUMBER' } }
        }
      },
      {
        name: 'get_sites_and_zones_live',
        description: 'Liste TOUS les sites configurés de l\'entreprise (Site Principal / Siège Douroub type="douroub", Ateliers Maintenance type="maintenance", Clients, Stations) avec le NOMBRE EXACT et la liste complète des camions présents à l\'intérieur de chaque site en temps réel ! À utiliser pour toute question sur notre site principal, base, siège, parc, ateliers ou clients.',
        parameters: {
          type: 'OBJECT',
          properties: {
            zoneType: { type: 'STRING', description: 'all | douroub (site principal / siège / base) | maintenance (ateliers) | client | station' },
            siteQuery: { type: 'STRING', description: 'Optionnel: filtrer par nom de site (ex: SITE DED BISKRA, Maghreb)' },
            includeNearbyKm: { type: 'NUMBER', description: 'Optionnel: aussi lister les camions proches dans un rayon de X km' }
          }
        }
      },
      {
        name: 'generate_image',
        description: 'Génère une vraie image IA haute qualité (photo réaliste, illustration, affiche, logo, visuel camion/flotte, schéma créatif) et l\'affiche directement dans le chat avec bouton de téléchargement. Rédige le prompt en anglais détaillé.',
        parameters: {
          type: 'OBJECT',
          properties: {
            prompt: { type: 'STRING', description: 'Description détaillée en anglais de l\'image à générer' },
            style: { type: 'STRING', description: 'Optionnel: photorealistic | flat vector | cinematic | poster | clean graphic' },
            width: { type: 'NUMBER', description: 'Optionnel: largeur px (512-1024, défaut 896)' },
            height: { type: 'NUMBER', description: 'Optionnel: hauteur px (512-1024, défaut 576)' }
          },
          required: ['prompt']
        }
      },
      {
        name: 'web_search',
        description: 'Effectue une recherche web / encyclopédique pour répondre à N\'IMPORTE QUELLE question hors-flotte (culture générale, mécanique MAN/HOWO, codes défauts, réglementation, rédaction, science, villes, etc.).',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING' },
            lang: { type: 'STRING', description: 'fr | en | ar' }
          },
          required: ['query']
        }
      },
      {
        name: 'run_fleet_analytics_query',
        description: 'Exécute une requête analytique dynamique personnalisée (filtre, groupement, somme, moyenne, classement) sur n\'importe quelle collection flotte (trucks, refuels, maintenance, zone_events, drivers) quand aucun autre outil spécialisé ne couvre exactement la demande.',
        parameters: {
          type: 'OBJECT',
          properties: {
            dataset: { type: 'STRING', description: 'trucks | refuels | maintenance | zone_events | drivers' },
            days: { type: 'NUMBER' },
            filterField: { type: 'STRING' },
            filterOp: { type: 'STRING', description: 'contains | eq | gt | gte | lt | lte' },
            filterValue: { type: 'STRING' },
            groupBy: { type: 'STRING' },
            metric: { type: 'STRING', description: 'count | sum | avg | min | max' },
            metricField: { type: 'STRING' },
            sortBy: { type: 'STRING' },
            sortDir: { type: 'STRING', description: 'desc | asc' },
            limit: { type: 'NUMBER' }
          },
          required: ['dataset']
        }
      },
      {
        name: 'propose_add_maintenance_record',
        description: 'Crée une carte de prévisualisation 1-clic pour ajouter une vidange ou opération de maintenance (même historique à une date passée précise) dans la base de données pour un camion.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING', description: 'Code camion (ex: T001)' },
            type: { type: 'STRING', description: 'Ex: Vidange, Réparation, Freins, Pneu, Maintenance Générale' },
            date: { type: 'STRING', description: 'Date (JJ/MM/AAAA ou AAAA-MM-JJ)' },
            odometer: { type: 'NUMBER', description: 'Kilométrage au moment de l\'opération' },
            location: { type: 'STRING', description: 'Atelier / site (ex: Atelier Biskra)' },
            cost: { type: 'NUMBER', description: 'Coût en DA (optionnel)' },
            technician: { type: 'STRING' },
            note: { type: 'STRING' },
            status: { type: 'STRING', description: 'termine | en_cours' }
          },
          required: ['truckName', 'type']
        }
      },
      {
        name: 'propose_update_truck_profile',
        description: 'Crée une carte de prévisualisation 1-clic pour mettre à jour la fiche d\'un camion (N° châssis, immatriculation, carte Naftal, chauffeur, téléphone, remorque, situation, odomètre) et synchroniser le chauffeur.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING' },
            chassisNumber: { type: 'STRING' },
            immatriculation: { type: 'STRING' },
            carteNaftal: { type: 'STRING' },
            driverName: { type: 'STRING' },
            driverPhone: { type: 'STRING' },
            trailer: { type: 'STRING' },
            trailerType: { type: 'STRING' },
            situation: { type: 'STRING' },
            manualOdometer: { type: 'NUMBER' }
          },
          required: ['truckName']
        }
      },
      {
        name: 'propose_bulk_documents_action',
        description: 'Prévisualise une action de masse sur les papiers/documents camions (Contrôle Technique, Assurance, Carte Grise, tous) : les marquer tous EXPIRÉS ou PROLONGER leur validité (+N mois, +N jours, ou date cible exacte).',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'expire | extend' },
            documentType: { type: 'STRING', description: 'Ex: Contrôle Technique, Assurance, Carte Grise, ou all' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Liste de camions ou ["all"] pour toute la flotte' },
            extendMonths: { type: 'NUMBER', description: 'Nombre de mois à ajouter (ex: 6, 12)' },
            extendDays: { type: 'NUMBER' },
            newExpiryDate: { type: 'STRING', description: 'Date d\'expiration cible exacte (JJ/MM/AAAA ou AAAA-MM-JJ)' }
          },
          required: ['action']
        }
      },
      {
        name: 'propose_bulk_excel_apply',
        description: 'Moteur serveur déterministe (100% des lignes, zéro troncature) : applique un lot Excel/CSV/dossier/ZIP uploadé (batchId) pour mettre à jour camions, chauffeurs, références et/ou documents (Contrôle Technique, Assurance…) avec matching strict Châssis -> Immat -> Code et prévisualisation Avant/Après.',
        parameters: {
          type: 'OBJECT',
          properties: {
            batchId: { type: 'STRING', description: 'Identifiant batchId fourni dans le résumé du lot tableur' },
            mode: { type: 'STRING', description: 'documents | trucks_drivers | mixed' },
            title: { type: 'STRING' },
            sheetName: { type: 'STRING', description: 'Optionnel: filtrer une feuille précise' },
            docType: { type: 'STRING', description: 'Type de document par défaut (ex: Contrôle Technique, Assurance)' },
            chassisCol: { type: 'STRING', description: 'Nom exact de la colonne N° Châssis' },
            immatCol: { type: 'STRING', description: 'Nom exact de la colonne Immatriculation' },
            truckCol: { type: 'STRING', description: 'Nom exact de la colonne Code Camion' },
            driverNameCol: { type: 'STRING' },
            driverPhoneCol: { type: 'STRING' },
            trailerCol: { type: 'STRING' },
            carteNaftalCol: { type: 'STRING' },
            docTypeCol: { type: 'STRING' },
            docNumberCol: { type: 'STRING' },
            issueDateCol: { type: 'STRING' },
            expiryDateCol: { type: 'STRING', description: 'Nom exact de la colonne Date d\'expiration' }
          },
          required: ['batchId', 'mode']
        }
      },
      {
        name: 'propose_ocr_records_apply',
        description: 'Pour les PDF scannés ou photos de Contrôle Technique / papiers / listes lues par Vision : soumet les lignes extraites au moteur strict Châssis -> Immat -> Code pour prévisualisation Avant/Après et application 1-clic.',
        parameters: {
          type: 'OBJECT',
          properties: {
            mode: { type: 'STRING', description: 'documents | trucks_drivers | mixed' },
            docType: { type: 'STRING', description: 'Ex: Contrôle Technique, Assurance, Carte Grise' },
            title: { type: 'STRING' },
            records: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  truckName: { type: 'STRING' }, chassisNumber: { type: 'STRING' }, immatriculation: { type: 'STRING' },
                  driverName: { type: 'STRING' }, driverPhone: { type: 'STRING' }, trailer: { type: 'STRING' },
                  carteNaftal: { type: 'STRING' }, docType: { type: 'STRING' }, docNumber: { type: 'STRING' },
                  issueDate: { type: 'STRING' }, expiryDate: { type: 'STRING' }
                }
              }
            }
          },
          required: ['records']
        }
      },
      {
        name: 'open_dynamic_maintenance_modal',
        description: 'Ouvre (ou génère automatiquement via IA si nouveau) le modal de maintenance adaptatif pour n\'importe quelle pièce/composant poids lourd (ex: Pneu, Batterie, Turbo, Injecteur, Embrayage) directement dans l\'application.',
        parameters: {
          type: 'OBJECT',
          properties: {
            componentName: { type: 'STRING', description: 'Nom de la pièce (ex: Pneu, Batterie, Turbo, Injecteur)' },
            truckName: { type: 'STRING', description: 'Optionnel: camion présélectionné (ex: T001)' }
          },
          required: ['componentName']
        }
      },
      {
        name: 'get_dynamic_maintenance_history',
        description: 'Recherche dans l\'historique permanent des pièces/interventions adaptatives (Pneus, Batteries, Turbos, Injecteurs…) par camion, pièce, marque, référence ou numéro de série S/N.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: 'Mot-clé : pièce, marque, S/N, référence, dimension…' },
            truckName: { type: 'STRING' }
          }
        }
      },
      {
        name: 'report_road_hazard',
        description: 'Enregistre une alerte route coupée, travaux, accident ou barrage sur une route/wilaya algérienne afin que le Compagnon IA prévienne automatiquement tout camion qui s\'en approche.',
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING', description: 'Ex: Route RN40 coupée près de M\'Sila' },
            wilaya: { type: 'STRING', description: 'Wilaya ou ville algérienne (ex: M\'Sila, Biskra, Batna)' },
            roadName: { type: 'STRING', description: 'Ex: RN40, Autoroute Est-Ouest' },
            severity: { type: 'STRING', description: 'cut | works | accident | weather | checkpoint' },
            description: { type: 'STRING' },
            radiusKm: { type: 'NUMBER', description: 'Rayon d\'alerte en km (défaut 15)' },
            durationHours: { type: 'NUMBER', description: 'Durée estimée en heures (défaut 36)' }
          },
          required: ['title', 'wilaya']
        }
      },
      {
        name: 'get_road_hazards_and_weather',
        description: 'Consulte toutes les routes coupées/dangers signalés par l\'équipe ET les alertes météo temps réel (Open-Meteo: vent fort, tempête de sable, pluie, brouillard) touchant les camions en route.',
        parameters: { type: 'OBJECT', properties: {} }
      },
      {
        name: 'configure_user_notifications',
        description: 'Modifie et applique IMMEDIATEMENT les paramètres personnels de notifications intelligentes et centres d\'intérêt de l\'utilisateur selon ses instructions dans le chat (ex: activer/couper alertes vitesse, trafic Mapbox, vidange, carburant, entrées parc, routes coupées, météo, GPS coupé, régler seuil km/h, bloquer un sujet non désiré, ou ajouter une règle personnalisée).',
        parameters: {
          type: 'OBJECT',
          properties: {
            companionEnabled: { type: 'BOOLEAN', description: 'Activer ou couper les notifications proactives.' },
            replySound: { type: 'BOOLEAN', description: 'Activer/couper le bip sonore à chaque réponse du chat.' },
            speedAlert: { type: 'BOOLEAN', description: 'Alerter sur les excès de vitesse en direct.' },
            speedLimitKmh: { type: 'NUMBER', description: 'Seuil d\'excès de vitesse en km/h (ex: 85, 90, 100).' },
            trafficAlert: { type: 'BOOLEAN', description: 'Alerter sur les embouteillages Mapbox devant les camions.' },
            parkEntryAlert: { type: 'BOOLEAN', description: 'Alerter quand un camion entre au site principal (parc) ou atelier.' },
            roadHazardAlert: { type: 'BOOLEAN', description: 'Alerter quand un camion approche d\'une route coupée.' },
            weatherAlert: { type: 'BOOLEAN', description: 'Alerter sur la météo dangereuse.' },
            fuelAlert: { type: 'BOOLEAN', description: 'Alerter sur le carburant critique.' },
            vidangeAlert: { type: 'BOOLEAN', description: 'Alerter sur les retards de vidange.' },
            gpsDeadAlert: { type: 'BOOLEAN', description: 'Alerter sur les GPS coupés/figés >24h.' },
            headingAlert: { type: 'BOOLEAN', description: 'Alerter sur la direction des camions en route.' },
            cooldownMinutes: { type: 'NUMBER', description: 'Minutes minimum entre deux alertes normales (1 à 60).' },
            muteTopic: { type: 'STRING', description: 'Sujet à ne PLUS jamais notifier : speeding | traffic | zone_entry | road_hazard | weather | fuel | vidange | gps_dead | heading' },
            focusTopic: { type: 'STRING', description: 'Sujet prioritaire à suivre de près : speeding | traffic | zone_entry | road_hazard | weather | fuel | vidange | gps_dead | heading' },
            addWatcher: { type: 'STRING', description: 'Ajouter une règle personnalisée (ex: "T014", "M\'Sila", "البارك").' },
            removeWatcher: { type: 'STRING', description: 'Retirer une règle personnalisée.' }
          }
        }
      },
      {
        name: 'create_watch_mission',
        description: 'Crée une MISSION DE SURVEILLANCE AUTONOME EN TEMPS RÉEL sur 1 camion précis (ou toute la flotte) sauvegardée en base (ex: suspicion chauffeur ivre / conduite erratique, excès vitesse seuil custom, conduite nocturne 22h-05h, arrêt prolongé hors base, sortie/entrée de zone, chute gasoil). S\'exécute en continu à 0 quota Gemini.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING', description: 'Code camion (ex: T014) ou ALL' },
            reason: { type: 'STRING', description: 'Motif (ex: Suspicion chauffeur ivre / conduite dangereuse)' },
            checks: { type: 'ARRAY', items: { type: 'STRING' }, description: 'erratic_driving | speed_over | harsh_stops | night_driving | prolonged_stop | geofence_leave | geofence_enter | fuel_drop' },
            speedLimitKmh: { type: 'NUMBER' },
            maxStopMinutes: { type: 'NUMBER' },
            nightStartHour: { type: 'NUMBER' },
            nightEndHour: { type: 'NUMBER' },
            targetPlace: { type: 'STRING' },
            radiusKm: { type: 'NUMBER' },
            durationHours: { type: 'NUMBER' },
            severity: { type: 'STRING', description: 'critical | high | normal' }
          },
          required: ['truckName', 'reason']
        }
      },
      {
        name: 'manage_watch_missions',
        description: 'Liste toutes les missions de surveillance actives (avec alertes déclenchées) ou annule/arrête une mission en cours.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'list | cancel' },
            truckName: { type: 'STRING' },
            missionId: { type: 'STRING' }
          }
        }
      },
      {
        name: 'analyze_driver_behavior_and_safety',
        description: 'Audit forensique complet du comportement de conduite GPS sur 2h à 7j : score sécurité (0-100), conduite erratique / suspicion ivresse (à-coups vitesse, zig-zags de cap, freinages brusques), conduite nocturne, fatigue (>4h30 sans pause), pointes >85 et >100 km/h.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            truckName: { type: 'STRING' },
            hours: { type: 'NUMBER', description: 'Heures à analyser (défaut 24, max 168)' }
          }
        }
      },
      {
        name: 'run_cross_collection_analytics',
        description: 'Moteur BI universel multi-filtres & comparaison Période A vs Période B sur TOUTES les 10 collections MongoDB (trucks, refuels, maintenance, zone_events, speed_violations, drivers, trailers, vehicle_references, repair_orders, transport_reports). Répond à des centaines de questions analytiques complexes.',
        parameters: {
          type: 'OBJECT',
          properties: {
            collection: { type: 'STRING', description: 'trucks | refuels | maintenance | zone_events | speed_violations | drivers | trailers | vehicle_references | repair_orders | transport_reports' },
            days: { type: 'NUMBER' },
            comparePreviousPeriod: { type: 'BOOLEAN' },
            filters: { type: 'ARRAY', items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, op: { type: 'STRING' }, value: { type: 'STRING' } } } },
            groupBy: { type: 'STRING', description: 'Champ de groupement (ou "month" / "dayOfWeek")' },
            metric: { type: 'STRING', description: 'count | sum | avg' },
            metricField: { type: 'STRING' },
            sortDir: { type: 'STRING' },
            limit: { type: 'NUMBER' }
          },
          required: ['collection']
        }
      },
      {
        name: 'fleet_financial_and_roi_calculator',
        description: 'Calculateur financier TCO flotte : coûts gasoil + maintenance + atelier par camion, projection annuelle, détection "camions gouffres" (>1.8x moyenne), et simulation sensibilité hausse prix gasoil (+X DA/L).',
        parameters: {
          type: 'OBJECT',
          properties: {
            days: { type: 'NUMBER' },
            fuelPriceDA: { type: 'NUMBER' },
            simulateFuelPriceDeltaDA: { type: 'NUMBER' }
          }
        }
      },
      {
        name: 'smart_dispatch_and_route_optimizer',
        description: 'Dispatcheur intelligent : classe les meilleurs camions prêts (distance, gasoil, vidange, papiers valides) pour 1 mission OU calcule un plan multi-étapes avec arrêts ravitaillement automatiques pour 1 camion.',
        parameters: {
          type: 'OBJECT',
          properties: {
            destinations: { type: 'ARRAY', items: { type: 'STRING' } },
            destination: { type: 'STRING' },
            truckName: { type: 'STRING', description: 'Optionnel: camion précis pour plan multi-étapes' },
            truckCount: { type: 'NUMBER' }
          }
        }
      },
      {
        name: 'predictive_maintenance_and_fleet_health',
        description: 'Prévision calendaire des prochaines vidanges (dates exactes estimées sur 7-90j), détection des camions à pannes chroniques (>=3 visites/60j), matrice conformité (documents, permis chauffeurs, visites remorques) et Score Santé Flotte (0-100).',
        parameters: {
          type: 'OBJECT',
          properties: {
            horizonDays: { type: 'NUMBER' },
            assumedDailyKm: { type: 'NUMBER' }
          }
        }
      },
      {
        name: 'fuel_forensics_and_station_auditor',
        description: 'Audit forensique carburant & anti-fraude : pleins dépassant la capacité réservoir, pleins suspects de nuit (00h-05h), micro-pleins, part station interne vs externe, top consommateurs et top stations.',
        parameters: {
          type: 'OBJECT',
          properties: { days: { type: 'NUMBER' } }
        }
      },
      {
        name: 'draft_official_company_document',
        description: 'Rédige et génère un document officiel SPA Douroub El Djazair téléchargeable (PDF + fichier texte) pré-rempli avec les vraies infos camion/châssis/immat/chauffeur : Ordre de Mission, Lettre d\'Avertissement, Demande d\'Explication, PV d\'Incident, Rapport DG, Fiche de Passation.',
        parameters: {
          type: 'OBJECT',
          properties: {
            docType: { type: 'STRING' },
            title: { type: 'STRING' },
            truckName: { type: 'STRING' },
            content: { type: 'STRING', description: 'Texte complet officiel rédigé par l\'IA' }
          },
          required: ['docType', 'content']
        }
      },
      {
        name: 'universal_math_convert_and_scenario_simulator',
        description: 'Simulateur logistique & rentabilité what-if : nombre de rotations pour X tonnes avec N camions, budget gasoil + chauffeur + usure, seuil de rentabilité DA/tonne, marge nette estimée.',
        parameters: {
          type: 'OBJECT',
          properties: {
            scenario: { type: 'STRING' },
            totalTons: { type: 'NUMBER' },
            payloadTonsPerTruck: { type: 'NUMBER' },
            truckCount: { type: 'NUMBER' },
            oneWayKm: { type: 'NUMBER' },
            roundTripKm: { type: 'NUMBER' },
            consumptionL100: { type: 'NUMBER' },
            fuelPriceDA: { type: 'NUMBER' },
            revenuePerTonDA: { type: 'NUMBER' },
            driverCostPerTripDA: { type: 'NUMBER' }
          }
        }
      },
      {
        name: 'generate_excel_report',
        description: 'Génère un véritable fichier Excel (.xlsx) téléchargeable directement dans le chat (trip_fuel, fleet_live, vidange_planning, refuel_history, truck_full_dossier, region_visits, documents_expiry, custom_table).',
        parameters: {
          type: 'OBJECT',
          properties: {
            type: { type: 'STRING', description: 'trip_fuel | fleet_live | vidange_planning | refuel_history | truck_full_dossier | region_visits | documents_expiry | custom_table' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            destination: { type: 'STRING' },
            region: { type: 'STRING' },
            roundTrip: { type: 'BOOLEAN' },
            days: { type: 'NUMBER' },
            title: { type: 'STRING' },
            columns: { type: 'ARRAY', items: { type: 'STRING' } },
            rows: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'STRING' } } }
          },
          required: ['type']
        }
      }
    ]
  }];

  async function executeTool(name, args, fleet, collector) {
    args = args || {};
    if (name === 'get_fleet_overview') {
      collector.steps.push('📊 Vue globale flotte');
      const mainSiteTrucks = fleet.filter((t) => t.inMainSite);
      const maintTrucks = fleet.filter((t) => t.inMaintenanceZone);
      const clientTrucks = fleet.filter((t) => t.inClientZone);
      const deadTrucks = fleet.filter((t) => t.gpsHealth === 'dead');
      const staleTrucks = fleet.filter((t) => t.gpsHealth === 'stale');
      const immobileTrucks = fleet.filter((t) => t.immobileAlert);
      return {
        totalTrucks: fleet.length,
        moving: fleet.filter((t) => t.status === 'moving').length,
        stopped: fleet.filter((t) => t.status === 'stopped').length,
        gpsCut: deadTrucks.length,
        gpsDeadList: deadTrucks.slice(0, 20).map((t) => ({ name: t.name, silentDays: t.silentDays, silentHours: t.silentHours, lastPlace: t.placeLabel, lastPing: t.lastPingLabel })),
        gpsStaleCount: staleTrucks.length,
        immobileOver3DaysCount: immobileTrucks.length,
        immobileOver3Days: immobileTrucks.slice(0, 15).map((t) => ({ name: t.name, days: t.immobileDays, place: t.placeLabel })),
        inMainSiteCount: mainSiteTrucks.length,
        inMainSiteTrucks: mainSiteTrucks.map((t) => t.name),
        inMaintenanceCount: maintTrucks.length,
        inMaintenanceTrucks: maintTrucks.map((t) => ({ name: t.name, workshop: t.siteName })),
        inClientCount: clientTrucks.length,
        lowFuel: fleet.filter((t) => t.isLowFuel).length,
        criticalFuel: fleet.filter((t) => t.isCriticalFuel).length,
        vidangeOverdue: fleet.filter((t) => t.vidangeOverdue).length,
        vidangeAlert: fleet.filter((t) => t.vidangeAlert).length,
        totalFuelInTanksLiters: fleet.reduce((s, t) => s + t.fuelLiters, 0)
      };
    }

    if (name === 'get_sites_and_zones_live') {
      collector.steps.push('🏭 Présence exacte sur sites & zones');
      const s = (getSettings && getSettings()) || {};
      const locs = Array.isArray(s.customLocations) ? s.customLocations : [];
      const zt = normStr(args.zoneType || 'all');
      const sq = normStr(args.siteQuery || '');
      const nearKm = Number(args.includeNearbyKm) || 0;
      const sitesOut = [];
      const matchedNames = [];
      locs.forEach((z) => {
        if (!z || !z.name) return;
        const tType = normStr(z.type || 'other');
        if (zt && zt !== 'all') {
          if (zt === 'client' && tType !== 'client' && tType !== 'final_client') return;
          else if (zt !== 'client' && tType !== zt) return;
        }
        if (sq && !normStr(z.name).includes(sq)) return;
        const inside = fleet.filter((t) => t.siteName === z.name && t.gpsHealth !== 'dead');
        const insideGpsDead = fleet.filter((t) => t.siteName === z.name && t.gpsHealth === 'dead');
        inside.forEach((t) => matchedNames.push(t.name));
        const zLat = parseFloat(z.lat), zLng = parseFloat(z.lng);
        const nearby = (nearKm > 0 && Number.isFinite(zLat) && Number.isFinite(zLng))
          ? fleet.filter((t) => t.siteName !== z.name && t.gpsHealth !== 'dead' && t.lat && t.lng && haversineKm(t.lat, t.lng, zLat, zLng) <= nearKm)
              .map((t) => ({ name: t.name, distanceKm: Math.round(haversineKm(t.lat, t.lng, zLat, zLng) * 10) / 10 }))
          : undefined;
        sitesOut.push({
          name: z.name,
          type: z.type || 'other',
          isMainSite: tType === 'douroub',
          radiusMeters: Number(z.radius) || 500,
          trucksInsideCount: inside.length,
          trucksInside: inside.map((t) => ({ name: t.name, status: t.status, gpsHealth: t.gpsHealth, lastPing: t.lastPingLabel, fuelLiters: t.fuelLiters, fuelPercent: t.fuelPercent, driver: t.driverName, situation: t.situation })),
          ...(insideGpsDead.length ? { gpsDeadLastSeenInside: insideGpsDead.map((t) => ({ name: t.name, silentDays: t.silentDays, lastPing: t.lastPingLabel })) } : {}),
          ...(nearby ? { nearbyTrucks: nearby } : {})
        });
      });
      sitesOut.sort((a, b) => (b.isMainSite ? 1 : 0) - (a.isMainSite ? 1 : 0) || b.trucksInsideCount - a.trucksInsideCount);
      if (matchedNames.length > 0 && matchedNames.length <= 25) collector.matchedTrucks = Array.from(new Set(matchedNames));
      return {
        totalSitesMatched: sitesOut.length,
        totalTrucksInsideMatchedSites: matchedNames.length,
        sites: sitesOut
      };
    }

    if (name === 'find_trucks') {
      collector.steps.push('🚛 Recherche camions');
      let list = filterTrucksByNames(fleet, args.truckNames);
      if (args.status === 'moving') list = list.filter((t) => t.status === 'moving');
      else if (args.status === 'stopped') list = list.filter((t) => t.status === 'stopped');
      else if (args.status === 'low_fuel') list = list.filter((t) => t.isLowFuel || t.isCriticalFuel);
      else if (args.status === 'vidange_due') list = list.filter((t) => t.vidangeAlert || t.vidangeOverdue);
      else if (args.status === 'gps_cut') list = list.filter((t) => t.status === 'gps_cut');
      else if (args.status === 'main_site' || args.status === 'douroub') list = list.filter((t) => t.inMainSite);
      else if (args.status === 'in_maintenance' || args.status === 'maintenance') list = list.filter((t) => t.inMaintenanceZone);
      else if (args.status === 'at_client' || args.status === 'client') list = list.filter((t) => t.inClientZone);
      if (args.locationQuery) {
        const lq = normStr(args.locationQuery);
        list = list.filter((t) => normStr(`${t.location} ${t.placeLabel || ''} ${t.commune || ''} ${t.wilaya || ''} ${t.siteName || ''}`).includes(lq));
      }
      if (list.length > 0 && list.length <= 15) collector.matchedTrucks = list.map((t) => t.name);
      return {
        count: list.length,
        liveConfirmedCount: list.filter((t) => t.gpsHealth !== 'dead').length,
        gpsDeadCount: list.filter((t) => t.gpsHealth === 'dead').length,
        trucks: list.slice(0, 60).map((t) => ({
          name: t.name, status: t.status, gpsHealth: t.gpsHealth,
          silentHours: t.silentHours, silentDays: t.silentDays, lastPing: t.lastPingLabel,
          immobileDays: t.immobileDays, immobileAlert: t.immobileAlert,
          speed: t.speed, location: t.location, placeLabel: t.placeLabel,
          siteName: t.siteName, commune: t.commune, wilaya: t.wilaya,
          nearestSite: t.nearestSiteName, nearestSiteKm: t.nearestSiteKm,
          fuelLiters: t.fuelLiters, fuelPercent: t.fuelPercent, autonomyKm: t.autonomyKm,
          odometer: t.odometer, vidangeKmLeft: t.vidangeKmLeft, vidangeAlert: t.vidangeAlert,
          chassisNumber: t.chassisNumber, immat: t.immatriculation, carteNaftal: t.carteNaftal,
          driver: t.driverName, phone: t.driverPhone, trailer: t.trailer, situation: t.situation
        }))
      };
    }

    if (name === 'get_truck_history_and_draw_map') {
      const matches = filterTrucksByNames(fleet, [args.truckName]);
      if (!matches.length) return { error: `Camion "${args.truckName}" introuvable.` };
      const truck = matches[0];
      const now = Date.now();
      const spanMs = args.hours
        ? Math.max(1, Math.min(336, Number(args.hours))) * 3600000
        : Math.max(1, Math.min(14, Number(args.days) || 1)) * 86400000;
      const res = await analyzeAndBuildHistoryMapPayload(truck, now - spanMs, now);
      collector.matchedTrucks = [truck.name];
      collector.steps.push(`🗺️ Historique GPS ${truck.name} (${res.distanceKm || 0} km)`);
      if (res.mapPayload && args.drawOnMap !== false) {
        collector.uiCommands.push({
          type: 'draw_truck_history',
          autoRun: true,
          label: `🗺️ Re-tracer ${truck.name} (${res.distanceKm} km) sur Carte`,
          payload: res.mapPayload
        });
      }
      const { mapPayload, ...summaryForLlm } = res;
      return summaryForLlm;
    }

    if (name === 'calculate_trip_fuel') {
      const res = computeTripFuelRows(fleet, args.truckNames, args.destination, !!args.roundTrip);
      if (res && res.rows && res.rows.length <= 8 && res.destLat && res.destLng) {
        const mult = res.roundTrip ? 2 : 1;
        await Promise.all(res.rows.map(async (r) => {
          if (!r.lat || !r.lng) return;
          const rd = await extraTools.getRoadDistanceKm(r.lat, r.lng, res.destLat, res.destLng);
          if (rd && rd.km > 0) {
            r.distanceKm = Math.round(rd.km * mult);
            r.estimatedHours = +(rd.hours * mult).toFixed(1);
            r.routeSource = rd.source;
            r.fuelNeededLiters = Math.round((r.distanceKm / 100) * r.consumptionL100);
            const delta = r.currentFuelLiters - r.fuelNeededLiters;
            r.fuelToAddLiters = Math.max(0, (r.fuelNeededLiters + r.securityMarginLiters) - r.currentFuelLiters);
            r.estimatedCostDA = Math.round(r.fuelNeededLiters * res.pricePerLiterDA);
            r.verdict = delta >= r.securityMarginLiters ? 'OK' : (delta >= 0 ? 'JUSTE (marge faible)' : 'PLEIN REQUIS');
          }
        }));
        res.totalFuelNeededLiters = res.rows.reduce((a, r) => a + r.fuelNeededLiters, 0);
        res.totalFuelToAddLiters = res.rows.reduce((a, r) => a + r.fuelToAddLiters, 0);
        res.totalCostDA = res.rows.reduce((a, r) => a + r.estimatedCostDA, 0);
      }
      collector.steps.push(`⛽ Calcul trajet route → ${res.destination || args.destination}`);
      if (res && res.rows) {
        collector.matchedTrucks = res.rows.map((r) => r.truck);
        if (args.drawOnMap) {
          collector.uiCommands.push({
            type: 'draw_trip_routes',
            autoRun: true,
            label: `🛣️ Tracer trajets vers ${res.destination} sur Carte`,
            payload: { destination: res.destination, roundTrip: res.roundTrip, trucks: res.rows.map((r) => r.truck) }
          });
        }
      }
      return res;
    }

    if (name === 'get_vidange_status') {
      collector.steps.push('🛢️ Audit vidanges');
      let list = filterTrucksByNames(fleet, args.truckNames);
      if (args.onlyUrgent) list = list.filter((t) => t.vidangeOverdue || t.vidangeAlert || t.vidangeKmLeft <= 2500);
      list.sort((a, b) => a.vidangeKmLeft - b.vidangeKmLeft);
      return {
        count: list.length,
        trucks: list.slice(0, 45).map((t) => ({
          name: t.name, odometer: t.odometer, lastVidangeKm: t.lastVidangeKm,
          nextKm: t.vidangeNextKm, kmLeft: t.vidangeKmLeft, overdue: t.vidangeOverdue, gpsStatus: t.status
        }))
      };
    }

    if (name === 'get_refuel_stats') {
      const days = Math.max(1, Math.min(365, Number(args.days) || 7));
      collector.steps.push(`⛽ Stats gasoil (${days}j)`);
      const docs = await Refuel.find({ timestamp: { $gte: new Date(Date.now() - days * 86400000) } }).sort({ timestamp: -1 }).limit(3000).lean();
      const filtered = (Array.isArray(args.truckNames) && args.truckNames.length)
        ? docs.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))))
        : docs;
      const byT = {};
      let tot = 0;
      filtered.forEach((r) => {
        const l = Math.round(r.addedLiters || 0);
        if (l <= 0) return;
        tot += l;
        const k = r.truckName || r.deviceId;
        byT[k] = (byT[k] || 0) + l;
      });
      return {
        days, totalRefuels: filtered.length, totalLiters: tot,
        topTrucks: Object.entries(byT).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([truck, liters]) => ({ truck, liters }))
      };
    }

    if (name === 'scan_fuel_drains') {
      const days = Math.max(1, Math.min(10, Number(args.days) || 3));
      const targets = filterTrucksByNames(fleet, args.truckNames).slice(0, 8);
      collector.steps.push(`🕵️ Scan anti-vol gasoil (${targets.length} camions)`);
      const now = Date.now(), startMs = now - days * 86400000;
      const findings = [];
      for (const t of targets) {
        try {
          const hist = await analyzeAndBuildHistoryMapPayload(t, startMs, now);
          (hist.drains || []).forEach((d) => findings.push({
            truck: t.name, date: new Date(d.time).toLocaleString('fr-FR'),
            drainedLiters: d.drainedLiters, oldLevel: d.oldLevel, newLevel: d.newLevel,
            location: resolveLocationName ? resolveLocationName(d.lat, d.lng) : ''
          }));
        } catch (_) {}
      }
      return { scannedTrucks: targets.length, days, drainCount: findings.length, drains: findings };
    }

    if (name === 'get_speeding_violations') {
      const days = Math.max(1, Math.min(90, Number(args.days) || 7));
      collector.steps.push(`🚨 Excès de vitesse (${days}j)`);
      if (!SpeedViolation) return { violations: [] };
      const docs = await SpeedViolation.find({ timestamp: { $gte: new Date(Date.now() - days * 86400000) } }).sort({ timestamp: -1 }).limit(300).lean();
      const filtered = (Array.isArray(args.truckNames) && args.truckNames.length)
        ? docs.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))))
        : docs;
      return {
        count: filtered.length,
        violations: filtered.slice(0, 25).map((v) => ({
          truck: v.truckName, maxSpeed: v.maxSpeed || v.speed, limit: v.speedLimit || 80,
          date: v.timestamp ? new Date(v.timestamp).toLocaleString('fr-FR') : '', location: v.location || ''
        }))
      };
    }

    if (name === 'get_zone_events') {
      const days = Math.max(1, Math.min(30, Number(args.days) || 3));
      collector.steps.push(`📍 Activité zones (${days}j)`);
      const docs = await ZoneEvent.find({ entryTime: { $gte: Date.now() - days * 86400000 } }).sort({ entryTime: -1 }).limit(400).lean();
      let list = docs;
      if (Array.isArray(args.truckNames) && args.truckNames.length) {
        list = list.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))));
      }
      if (args.zoneQuery) {
        const zq = normStr(args.zoneQuery);
        list = list.filter((d) => normStr(d.zoneName).includes(zq));
      }
      return {
        count: list.length,
        events: list.slice(0, 30).map((e) => ({
          truck: e.truckName, zone: e.zoneName, type: e.zoneType,
          entry: e.entryTime ? new Date(e.entryTime).toLocaleString('fr-FR') : '',
          durationMin: e.durationMinutes || (e.exitTime ? Math.round((e.exitTime - e.entryTime) / 60000) : null),
          active: !e.exitTime
        }))
      };
    }

    if (name === 'get_maintenance_records') {
      const days = Math.max(1, Math.min(365, Number(args.days) || 60));
      collector.steps.push(`🔧 Historique maintenance (${days}j)`);
      const docs = await Maintenance.find({ date: { $gte: new Date(Date.now() - days * 86400000) } }).sort({ date: -1 }).limit(300).lean();
      const filtered = (Array.isArray(args.truckNames) && args.truckNames.length)
        ? docs.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))))
        : docs;
      return {
        count: filtered.length,
        totalCostDA: filtered.reduce((s, m) => s + (Number(m.cost) || 0), 0),
        records: filtered.slice(0, 25).map((m) => ({
          truck: m.truckName, type: m.type, date: m.date ? new Date(m.date).toLocaleDateString('fr-FR') : '',
          odometer: m.odometer, location: m.location, cost: m.cost || 0, status: m.status, note: m.note || ''
        }))
      };
    }

    if (name === 'get_drivers_and_trailers') {
      collector.steps.push('👷 Chauffeurs & Remorques');
      const q = normStr(args.search || '');
      const [drivers, trailers] = await Promise.all([
        Driver ? Driver.find({}).limit(200).lean() : [],
        Trailer ? Trailer.find({}).limit(200).lean() : []
      ]);
      const dList = q ? drivers.filter((d) => normStr(`${d.name} ${d.phone} ${d.assignedTruckName || ''}`).includes(q)) : drivers;
      const tList = q ? trailers.filter((t) => normStr(`${t.code} ${t.immatriculation} ${t.type} ${t.assignedTruckName || ''}`).includes(q)) : trailers;
      return {
        driversCount: dList.length,
        drivers: dList.slice(0, 25).map((d) => ({ name: d.name, phone: d.phone, truck: d.assignedTruckName || '', situation: d.situation || 'actif' })),
        trailersCount: tList.length,
        trailers: tList.slice(0, 25).map((t) => ({ code: t.code || t.immatriculation, type: t.type, truck: t.assignedTruckName || '', status: t.status || '' }))
      };
    }

    if (name === 'navigate_app') {
      const resolvedTrucks = (Array.isArray(args.truckNames) && args.truckNames.length)
        ? filterTrucksByNames(fleet, args.truckNames)
        : [];
      const resolvedNames = resolvedTrucks.map((t) => t.name);
      collector.steps.push(`🧭 Carte → ${resolvedNames.length ? ('Isoler ' + resolvedNames.join(', ')) : args.target}`);
      if (resolvedNames.length) collector.matchedTrucks = resolvedNames;
      collector.uiCommands.push({
        type: 'navigate',
        autoRun: true,
        label: resolvedNames.length ? `🎯 Isoler ${resolvedNames.join(', ')} sur Carte` : `🧭 Ouvrir ${args.target}`,
        payload: { target: args.target, trucks: resolvedNames, isolate: true }
      });
      return {
        navigatedTo: args.target,
        isolatedTrucks: resolvedNames,
        trucksLive: resolvedTrucks.slice(0, 15).map((t) => ({
          name: t.name, status: t.status, speed: t.speed, location: t.location,
          fuelLiters: t.fuelLiters, fuelPercent: t.fuelPercent, odometer: t.odometer, driver: t.driverName
        }))
      };
    }

    if (name === 'propose_vidange_declaration') {
      const matches = filterTrucksByNames(fleet, [args.truckName]);
      const t = matches[0];
      if (!t) return { error: `Camion ${args.truckName} introuvable.` };
      const km = Math.round(Number(args.odometer) || t.odometer || 0);
      collector.steps.push(`🛢️ Préparation vidange ${t.name}`);
      collector.actions.push({
        type: 'declare_vidange',
        label: `✅ Confirmer Vidange ${t.name} (${km.toLocaleString('fr-FR')} km)`,
        deviceId: t.deviceId, truckName: t.name, odometer: km, location: args.location || 'Atelier'
      });
      return { readyForUserConfirmation: true, truckName: t.name, odometer: km };
    }

    if (name === 'get_full_truck_dossier') {
      collector.steps.push(`📁 Dossier 360° ${args.truckName}`);
      const dos = await extraTools.getFullTruckDossier(fleet, args.truckName, args.days || 365);
      if (dos && dos.truck) collector.matchedTrucks = [dos.truck.name];
      return dos;
    }

    if (name === 'query_refuels_by_location') {
      collector.steps.push(`⛽ Pleins à "${args.locationQuery}"`);
      return await extraTools.queryRefuelsByLocation(fleet, args);
    }

    if (name === 'analyze_region_visits') {
      collector.steps.push(`📍 Accès région ${args.region}`);
      const res = await extraTools.analyzeRegionVisits(fleet, args);
      if (res && res.trucks) collector.matchedTrucks = res.trucks.map((x) => x.truck);
      return res;
    }

    if (name === 'get_expiring_documents') {
      collector.steps.push('📄 Vérification documents');
      const docs = VehicleReference ? await VehicleReference.find({}).lean() : [];
      const now = Date.now();
      let list = docs.map((d) => {
        const daysLeft = Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000);
        return { truck: d.truckName || d.deviceId, document: d.refName, number: d.refNumber || '', expiry: new Date(d.expiryDate).toLocaleDateString('fr-FR'), daysLeft, status: daysLeft < 0 ? 'EXPIRÉ' : (daysLeft <= (d.reminderDays || 30) ? 'BIENTÔT' : 'VALIDE') };
      });
      if (Array.isArray(args.truckNames) && args.truckNames.length) {
        list = list.filter((d) => args.truckNames.some((n) => normStr(d.truck).includes(normStr(n))));
      }
      if (args.onlyExpiring !== false) list = list.filter((d) => d.status !== 'VALIDE');
      list.sort((a, b) => a.daysLeft - b.daysLeft);
      return { count: list.length, documents: list.slice(0, 40) };
    }

    if (name === 'get_repair_orders') {
      collector.steps.push('🛠️ Ordres de réparation');
      const orders = RepairOrder ? await RepairOrder.find({}).sort({ createdAt: -1 }).limit(100).lean() : [];
      let list = orders;
      if (Array.isArray(args.truckNames) && args.truckNames.length) {
        list = list.filter((o) => args.truckNames.some((n) => normStr(o.truckName).includes(normStr(n))));
      }
      if (args.status) list = list.filter((o) => normStr(o.status) === normStr(args.status));
      return { count: list.length, totalCostDA: list.reduce((s, o) => s + (Number(o.estimatedCostDzd) || 0), 0), orders: list.slice(0, 25).map((o) => ({ ref: o.reference, truck: o.truckName, type: o.interventionType, garage: o.garage, status: o.status, cost: o.estimatedCostDzd || 0, date: o.date })) };
    }

    if (name === 'propose_manual_refuel') {
      const t = filterTrucksByNames(fleet, [args.truckName])[0];
      if (!t) return { error: `Camion ${args.truckName} introuvable.` };
      const lit = Math.round(Number(args.addedLiters) || 0);
      collector.steps.push(`⛽ Préparation plein ${t.name} (+${lit}L)`);
      collector.actions.push({ type: 'log_refuel', label: `⛽ Enregistrer +${lit}L pour ${t.name}`, deviceId: t.deviceId, truckName: t.name, addedLiters: lit, locationName: args.locationName || 'Station Externe', note: args.note || '' });
      return { readyForUserConfirmation: true };
    }

    if (name === 'propose_truck_status') {
      const t = filterTrucksByNames(fleet, [args.truckName])[0];
      if (!t) return { error: `Camion ${args.truckName} introuvable.` };
      collector.steps.push(`🏷️ Statut ${t.name} → ${args.situation}`);
      collector.actions.push({ type: 'set_status', label: `🏷️ Passer ${t.name} en "${args.situation}"`, deviceId: t.deviceId, truckName: t.name, situation: args.situation, notes: args.notes || '' });
      return { readyForUserConfirmation: true };
    }

    if (name === 'propose_send_email_alert') {
      collector.steps.push('📧 Préparation email');
      collector.actions.push({ type: 'send_email', label: `📧 Envoyer Email : ${String(args.subject || '').slice(0, 28)}`, to: args.to || 'chikhaoui.abderrahime07@gmail.com', subject: args.subject, bodySummary: args.bodySummary });
      return { readyForUserConfirmation: true };
    }

    if (name === 'generate_pdf_report') {
      collector.steps.push(`📄 PDF: ${args.title}`);
      collector.actions.push({ type: 'download_pdf', label: `📄 Télécharger PDF : ${String(args.title || 'Rapport').slice(0, 30)}`, title: args.title || 'Rapport Douroub AI', subtitle: args.subtitle || '', columns: args.columns || [], rows: args.rows || [] });
      return { success: true, readyInChat: true };
    }

    if (name === 'get_morning_briefing') {
      collector.steps.push('☀️ Briefing du Jour');
      return await extraTools.getMorningBriefing(fleet);
    }
    if (name === 'recommend_best_truck_for_mission') {
      collector.steps.push(`🎯 Meilleur camion → ${args.destination}`);
      const r = await extraTools.recommendBestTruckForMission(fleet, args);
      if (r && r.topRecommendations) collector.matchedTrucks = r.topRecommendations.slice(0, 5).map((x) => x.truck);
      return r;
    }
    if (name === 'compare_trucks') {
      collector.steps.push('⚖️ Comparatif camions');
      const r = await extraTools.compareTrucks(fleet, args);
      if (r && r.comparison) collector.matchedTrucks = r.comparison.map((x) => x.truck);
      return r;
    }
    if (name === 'get_fleet_cost_summary') {
      collector.steps.push(`💰 Bilan coûts (${args.days || 30}j)`);
      return await extraTools.getFleetCostSummary(fleet, args);
    }

    if (name === 'generate_image') {
      collector.steps.push('🎨 Génération image IA');
      const img = await openTools.generateImageTool(args);
      if (img && img.success && img.imageUrl) {
        collector.images.push(img);
      }
      return img;
    }

    if (name === 'web_search') {
      collector.steps.push(`🌍 Recherche web : ${String(args.query || '').slice(0, 32)}`);
      return await openTools.webSearchTool(args);
    }

    if (name === 'run_fleet_analytics_query') {
      collector.steps.push(`⚡ Analyse dynamique (${args.dataset || 'trucks'})`);
      return await openTools.runFleetAnalyticsQuery(fleet, args);
    }

    if (name === 'propose_add_maintenance_record') {
      return await actionsEngine.proposeAddMaintenance(fleet, args, collector);
    }
    if (name === 'propose_update_truck_profile') {
      return await actionsEngine.proposeUpdateTruck(fleet, args, collector);
    }
    if (name === 'propose_bulk_documents_action') {
      return await actionsEngine.proposeBulkDocumentsAction(fleet, args, collector);
    }
    if (name === 'propose_bulk_excel_apply') {
      return await actionsEngine.proposeBulkExcelApply(fleet, args, collector);
    }
    if (name === 'propose_ocr_records_apply') {
      return await actionsEngine.proposeOcrRecordsApply(fleet, args, collector);
    }
    if (name === 'open_dynamic_maintenance_modal') {
      const comp = String(args.componentName || '').trim();
      const trk = String(args.truckName || '').trim();
      collector.steps.push(`🧠 Modal IA : ${comp}${trk ? ' (' + trk + ')' : ''}`);
      collector.uiCommands.push({
        type: 'open_dynamic_maintenance',
        label: `🧠 Ouvrir Modal "${comp}"${trk ? ' (' + trk + ')' : ''}`,
        autoRun: true,
        payload: { componentName: comp, truckName: trk }
      });
      return { openingModal: true, componentName: comp, truckName: trk };
    }
    if (name === 'get_dynamic_maintenance_history') {
      collector.steps.push(`🔧 Historique pièces (${args.query || args.truckName || 'tout'})`);
      const q = normStr(args.query || '');
      const tq = normStr(args.truckName || '');
      const raw = Maintenance
        ? await Maintenance.find({ 'parts.templateSlug': { $exists: true }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).sort({ date: -1 }).limit(300).lean()
        : [];
      const hits = raw.filter((r) => {
        if (tq && !normStr(r.truckName).includes(tq)) return false;
        if (q) {
          const hay = normStr(JSON.stringify({ t: r.truckName, ty: r.type, d: r.description, n: r.note, p: r.parts && r.parts[0] && r.parts[0].customFields }));
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return {
        count: hits.length,
        totalCostDA: hits.reduce((s, r) => s + (Number(r.cost) || 0), 0),
        records: hits.slice(0, 30).map((r) => ({
          date: r.date ? new Date(r.date).toLocaleDateString('fr-FR') : '—',
          truck: r.truckName,
          type: r.type,
          odometer: r.odometer || 0,
          cost: r.cost || 0,
          details: (r.parts && r.parts[0] && r.parts[0].customFields) || r.description || ''
        }))
      };
    }

    if (name === 'report_road_hazard') {
      collector.steps.push(`🚧 Alerte route : ${args.title || args.wilaya || ''}`);
      return voiceCompanion ? await voiceCompanion.reportRoadHazard(args, collector.actorName || 'Utilisateur') : { error: 'Module indisponible' };
    }
    if (name === 'get_road_hazards_and_weather') {
      collector.steps.push('🌦️ Radar routes coupées & météo');
      return voiceCompanion ? await voiceCompanion.getRoadHazardsAndWeather(fleet) : { activeHazardsCount: 0, hazards: [] };
    }

    if (name === 'configure_user_notifications') {
      const patch = {};
      ['companionEnabled', 'replySound', 'speedAlert', 'trafficAlert', 'parkEntryAlert',
        'roadHazardAlert', 'weatherAlert', 'fuelAlert', 'vidangeAlert', 'gpsDeadAlert', 'headingAlert'].forEach((k) => {
        if (typeof args[k] === 'boolean') patch[k] = args[k];
      });
      if (Number(args.speedLimitKmh) >= 40 && Number(args.speedLimitKmh) <= 150) patch.speedLimitKmh = Math.round(Number(args.speedLimitKmh));
      if (Number(args.cooldownMinutes) >= 1 && Number(args.cooldownMinutes) <= 60) patch.cooldownMinutes = Math.round(Number(args.cooldownMinutes));
      if (args.muteTopic) patch.muteTopic = String(args.muteTopic).trim();
      if (args.focusTopic) patch.focusTopic = String(args.focusTopic).trim();
      if (args.addWatcher) patch.addWatcher = String(args.addWatcher).trim().slice(0, 140);
      if (args.removeWatcher) patch.removeWatcher = String(args.removeWatcher).trim().slice(0, 140);
      collector.steps.push('🔔 Préférences & intérêts mis à jour');
      collector.uiCommands.push({
        type: 'update_notification_prefs',
        label: '🔔 Appliquer réglages notifications',
        autoRun: true,
        payload: patch
      });
      return { success: true, appliedSettings: patch };
    }

    if (name === 'create_watch_mission') {
      return await omniEngines.createWatchMission(fleet, args, collector.actorName || 'Utilisateur', collector);
    }
    if (name === 'manage_watch_missions') {
      return await omniEngines.manageWatchMissions(args, collector);
    }
    if (name === 'analyze_driver_behavior_and_safety') {
      return await omniEngines.analyzeDriverBehavior(fleet, args, collector);
    }
    if (name === 'run_cross_collection_analytics') {
      return await omniEngines.runCrossCollectionAnalytics(fleet, args, collector);
    }
    if (name === 'fleet_financial_and_roi_calculator') {
      return await omniEngines.fleetFinancialAndRoi(fleet, args, collector);
    }
    if (name === 'smart_dispatch_and_route_optimizer') {
      return await omniEngines.smartDispatchOptimizer(fleet, args, collector);
    }
    if (name === 'predictive_maintenance_and_fleet_health') {
      return await omniEngines.predictiveMaintenanceHealth(fleet, args, collector);
    }
    if (name === 'fuel_forensics_and_station_auditor') {
      return await omniEngines.fuelForensicsAuditor(fleet, args, collector);
    }
    if (name === 'draft_official_company_document') {
      return await omniEngines.draftOfficialDocument(fleet, args, collector);
    }
    if (name === 'universal_math_convert_and_scenario_simulator') {
      return omniEngines.simulateLogisticsScenario(args, collector);
    }

    if (name === 'generate_excel_report') {
      let fileInfo = await extraTools.buildExtraExcel(String(args.type || ''), args, fleet);
      if (!fileInfo) fileInfo = await buildExcelArtifact(args, fleet);
      if (fileInfo && fileInfo.downloadUrl) {
        collector.downloads.push(fileInfo);
        collector.steps.push(`📥 Excel: ${fileInfo.filename}`);
      }
      return fileInfo;
    }
    return { error: 'Unknown tool' };
  }

  // Enhanced local multi-task fallback (also supports drawing history on map + multi-task!)
  async function runLocalFallback(message, fleet, collector) {
    const m = normStr(message);
    if (/شكون.*(خدمك|دارك|صنعك|برمجك|طورك|بناك)|من\s*(صنعك|طورك|برمجك|خدمك)|المطور|مطورك|who\s*(made|created|built|dev|is\s+your\s+dev)|qui\s*t.?a\s*(cr|fait|dev|cod)|developpeur|createur/i.test(String(message || ''))) {
      if (/[\u0600-\u06FF]/.test(String(message || ''))) {
        return `👋 أنا **Douroub AI** *(نسخة **Beta**)*، خدمني وبرمجني **CHIKHAOUI Abderrahime** !\n\nإذا كاين أي حاجة ما نقدرش نديرها، تقدر تسقسي المطور تاعي **CHIKHAOUI Abderrahime**.`;
      }
      return `👋 Je suis **Douroub AI** *(Beta)*, créé et développé par **CHIKHAOUI Abderrahime** !\n\nPour toute fonctionnalité manquante ou demande spéciale, adressez-vous directement à mon développeur **CHIKHAOUI Abderrahime**.`;
    }
    const truckMatches = (message.match(/\bT\s*\d{2,4}\b/gi) || []).map((x) => x.replace(/\s+/g, '').toUpperCase());
    const wantsExcel = /excel|xlsx|telecharg|download|export/i.test(m);
    const wantsHistory = /historique|history|parcours|trace|trajet passe|ou est passe|where did|route history/i.test(m);
    const destMatch = ALGERIA_CITIES.find((c) => m.includes(normStr(c.n)));
    const roundTrip = /aller.?retour|round.?trip|a\/r/i.test(m);
    const parts = [];

    if (wantsHistory && truckMatches.length) {
      const daysMatch = m.match(/(\d+)\s*(jour|day|j\b)/);
      const days = daysMatch ? Math.min(14, Math.max(1, parseInt(daysMatch[1], 10))) : 1;
      const target = filterTrucksByNames(fleet, [truckMatches[0]])[0];
      if (target) {
        const res = await executeTool('get_truck_history_and_draw_map', { truckName: target.name, days, drawOnMap: true }, fleet, collector);
        if (res.error) parts.push(`⚠️ ${res.error}`);
        else {
          parts.push(`### 🗺️ Historique GPS de **${res.truckName}** (${days}j) — Tracé sur la Carte !\n` +
            `- **Distance parcourue :** ${res.distanceKm} km · **Vitesse max :** ${res.maxSpeed} km/h\n` +
            `- **Conduite / Arrêt :** ${res.drivingHours}h / ${res.stoppedHours}h · **Arrêts (≥10m) :** ${res.stopCount}\n` +
            `- **Pleins détectés :** ${res.refillCount} (+${res.totalRefilledLiters} L) · **Conso est. :** ~${res.estFuelConsumedLiters} L` +
            (res.drainCount ? `\n- 🚨 **Alertes chute gasoil :** ${res.drainCount}` : ''));
        }
      }
    }

    if (destMatch && (/gasoil|carburant|fuel|litre|combien|how much|gas|aller/i.test(m) || truckMatches.length)) {
      const calc = computeTripFuelRows(fleet, truckMatches.length ? truckMatches : ['all'], destMatch.n, roundTrip);
      if (wantsExcel) {
        const xl = await buildExcelArtifact({ type: 'trip_fuel', truckNames: truckMatches, destination: destMatch.n, roundTrip }, fleet);
        if (xl && xl.downloadUrl) collector.downloads.push(xl);
      }
      if (!calc.error) {
        collector.matchedTrucks = calc.rows.slice(0, 12).map((r) => r.truck);
        const table = calc.rows.slice(0, 15).map((r) =>
          `| **${r.truck}** | ${r.currentLocation} | ${r.distanceKm} km | **${r.fuelNeededLiters} L** | ${r.currentFuelLiters} L | ${r.fuelToAddLiters > 0 ? `+${r.fuelToAddLiters} L` : '0 L'} | ${r.verdict} |`
        ).join('\n');
        parts.push(`### 🛣️ Calcul Gasoil vers **${calc.destination}**${roundTrip ? ' (Aller-Retour)' : ''}\n` +
          `Total requis : **${calc.totalFuelNeededLiters} L** · À rajouter : **${calc.totalFuelToAddLiters} L** · Coût : **${calc.totalCostDA.toLocaleString('fr-FR')} DA**\n\n` +
          `| Camion | Position | Distance | Requis | Réservoir | À Ajouter | Statut |\n|---|---|---|---|---|---|---|\n${table}`);
      }
    }

    if (/vidange|huile|entretien/i.test(m)) {
      const urg = (truckMatches.length ? filterTrucksByNames(fleet, truckMatches) : fleet.filter((t) => t.vidangeOverdue || t.vidangeAlert))
        .sort((a, b) => a.vidangeKmLeft - b.vidangeKmLeft);
      if (wantsExcel) {
        const xl = await buildExcelArtifact({ type: 'vidange_planning', truckNames: truckMatches }, fleet);
        if (xl && xl.downloadUrl) collector.downloads.push(xl);
      }
      parts.push(`### 🛢️ Vidanges (${urg.length})\n` + (urg.slice(0, 10).map((t) =>
        `- **${t.name}** : ${t.vidangeKmLeft < 0 ? `🔴 Retard ${Math.abs(t.vidangeKmLeft).toLocaleString()} km` : `🟢/🟠 Reste ${t.vidangeKmLeft.toLocaleString()} km`} (Odo: ${t.odometer.toLocaleString()} km)`
      ).join('\n') || '✅ Tous conformes !'));
    }

    if (parts.length) {
      return parts.join('\n\n') + `\n\n> 💡 *Ajoutez votre clé **Gemini API** dans **Paramètres (Superuser)** pour l'orchestration IA libre sur toutes les tâches complexes.*`;
    }

    const list = truckMatches.length ? filterTrucksByNames(fleet, truckMatches) : fleet;
    if (wantsExcel) {
      const xl = await buildExcelArtifact({ type: 'fleet_live', truckNames: truckMatches }, fleet);
      if (xl && xl.downloadUrl) collector.downloads.push(xl);
    }
    const moving = list.filter((t) => t.status === 'moving').length;
    const rows = list.slice(0, 15).map((t) =>
      `| **${t.name}** | ${t.status === 'moving' ? `🟢 ${t.speed} km/h` : (t.status === 'gps_cut' ? '📡 Hors-GPS' : '⏸ Arrêt')} | ${t.location} | ${t.fuelLiters} L (${t.fuelPercent}%) | ~${t.autonomyKm} km |`
    ).join('\n');
    return `### 🚛 Situation Flotte Live (${list.length} camions · ${moving} en route)\n\n| Camion | Statut | Position | Gasoil | Autonomie |\n|---|---|---|---|---|\n${rows}\n\n> 💡 *Ajoutez votre clé **Gemini API** dans **Paramètres (Superuser)** pour débloquer l'assistant multi-tâches complet !*`;
  }

  // ── UNLIMITED GEMINI API KEY POOL & 2-TIER SMART→BASIC FAILOVER ENGINE ──
  // Tier 1 (Smart Default): Full flagship gemini-3-flash-preview across ALL accounts
  // Tier 2 (Basic Fallback): ONLY when ALL accounts exhaust Tier 1 quota -> shifts UI to Warning Mode!
  const SMART_MODELS = ['gemini-3-flash-preview'];
  const BASIC_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];
  let rrCursor = 0;
  const smartCooldowns = new Map(); // key -> { until, strikes }
  const basicCooldowns = new Map(); // key -> { until, strikes }
  const invalidKeySet = new Set();  // keys returning 401/403
  let lastActiveTier = 'smart';     // 'smart' | 'basic' | 'local'
  let lastTierReason = '';

  function getActiveKeyPool() {
    const s = (getSettings && getSettings()) || {};
    const list = [];
    const seen = new Set();
    if (Array.isArray(s.geminiApiKeys)) {
      s.geminiApiKeys.forEach((k) => {
        if (k && k.enabled !== false && k.key && !seen.has(k.key)) {
          seen.add(k.key);
          list.push(k);
        }
      });
    }
    if (typeof getDefaultGeminiKeys === 'function') {
      getDefaultGeminiKeys(s).forEach((d) => {
        if (d && d.key && !seen.has(d.key)) {
          // Skip if user explicitly disabled it in s.geminiApiKeys
          const saved = Array.isArray(s.geminiApiKeys) && s.geminiApiKeys.find((x) => x && (x.id === d.id || x.key === d.key));
          if (saved && saved.enabled === false) return;
          seen.add(d.key);
          list.push(d);
        }
      });
    }
    const legacy = String(s.geminiApiKey || '').trim();
    if (legacy && !seen.has(legacy)) {
      seen.add(legacy);
      list.push({ id: 'legacy', label: 'Clé Principale', key: legacy, enabled: true });
    }
    const envK = String(process.env.GEMINI_API_KEY || '').trim();
    if (envK && !seen.has(envK)) {
      seen.add(envK);
      list.push({ id: 'env', label: 'Env GEMINI_API_KEY', key: envK, enabled: true });
    }
    return list;
  }

  // Live Quota / Limits & Latency Tracker (auto-resets daily)
  const usageTracker = { day: new Date().toISOString().slice(0, 10), requestsToday: 0, timestamps: [], lastLatencyMs: 0 };
  function recordApiHit(latencyMs) {
    const today = new Date().toISOString().slice(0, 10);
    if (usageTracker.day !== today) { usageTracker.day = today; usageTracker.requestsToday = 0; usageTracker.timestamps = []; }
    usageTracker.requestsToday++;
    usageTracker.lastLatencyMs = latencyMs || 0;
    const now = Date.now();
    usageTracker.timestamps.push(now);
    usageTracker.timestamps = usageTracker.timestamps.filter((t) => now - t <= 60000);
  }

  function getPoolStats() {
    const pool = getActiveKeyPool();
    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    if (usageTracker.day !== today) { usageTracker.day = today; usageTracker.requestsToday = 0; usageTracker.timestamps = []; }
    usageTracker.timestamps = usageTracker.timestamps.filter((t) => now - t <= 60000);
    let smartHealthy = 0, basicHealthy = 0, cooldown = 0, invalid = 0;
    const keysDetail = pool.map((k) => {
      if (invalidKeySet.has(k.key)) {
        invalid++;
        return { label: k.label || 'Compte', status: 'invalid', tier: 'none', cooldownSec: 0, calls: k.totalCalls || 0, errors429: k.errors429 || 0 };
      }
      const scd = smartCooldowns.get(k.key);
      const bcd = basicCooldowns.get(k.key);
      const smartReady = !(scd && scd.until > now);
      const basicReady = !(bcd && bcd.until > now);
      if (smartReady) smartHealthy++;
      if (basicReady) basicHealthy++;
      let status = 'ready', tier = 'smart', cooldownSec = 0;
      if (!smartReady && basicReady) {
        status = 'basic_only';
        tier = 'basic';
        cooldownSec = Math.ceil((scd.until - now) / 1000);
      } else if (!smartReady && !basicReady) {
        cooldown++;
        status = 'cooldown';
        tier = 'none';
        cooldownSec = Math.ceil((Math.min(scd.until, bcd.until) - now) / 1000);
      }
      return { label: k.label || 'Compte', status, tier, cooldownSec, calls: k.totalCalls || 0, errors429: k.errors429 || 0 };
    });
    const activeTier = !pool.length ? 'local' : (smartHealthy > 0 ? 'smart' : (basicHealthy > 0 ? 'basic' : 'exhausted'));
    const quotaDegraded = activeTier === 'basic' || activeTier === 'exhausted' || lastActiveTier === 'basic';
    const dailyCapEst = Math.max(0, pool.length * 1500);
    const rpmCapEst = Math.max(0, pool.length * 15);
    return {
      totalKeys: pool.length,
      healthyKeys: smartHealthy > 0 ? smartHealthy : basicHealthy,
      smartHealthyKeys: smartHealthy,
      basicHealthyKeys: basicHealthy,
      cooldownKeys: cooldown,
      invalidKeys: invalid,
      activeTier,
      quotaDegraded,
      tierReason: quotaDegraded ? (lastTierReason || 'Quota du modèle intelligent épuisé sur tous les comptes — mode basique actif.') : '',
      requestsToday: usageTracker.requestsToday,
      rpmLast60s: usageTracker.timestamps.length,
      rpmCapEst, dailyCapEst,
      remainingEst: Math.max(0, dailyCapEst - usageTracker.requestsToday),
      usagePct: dailyCapEst > 0 ? Math.min(100, Math.round((usageTracker.requestsToday / dailyCapEst) * 1000) / 10) : 0,
      lastLatencyMs: usageTracker.lastLatencyMs,
      keysDetail
    };
  }

  async function callGeminiWithRotation(preferredModel, autoFallback, bodyObj) {
    const pool = getActiveKeyPool();
    if (!pool.length) throw new Error('Aucune clé Gemini configurée.');

    // Build 2-Tier Cascade: Tier 1 = Smart Flagship across ALL accounts -> Tier 2 = Basic Lite ONLY if all Smart quota hits 0!
    const tierPlan = [
      { tier: 'smart', models: SMART_MODELS, cdMap: smartCooldowns, timeoutMs: 14000 },
      { tier: 'basic', models: BASIC_MODELS, cdMap: basicCooldowns, timeoutMs: 9000 }
    ];
    if (autoFallback === false && preferredModel) {
      const isBasic = /lite/i.test(preferredModel);
      tierPlan.length = 0;
      tierPlan.push({ tier: isBasic ? 'basic' : 'smart', models: [preferredModel], cdMap: isBasic ? basicCooldowns : smartCooldowns, timeoutMs: 14000 });
    }

    let lastErr = null, rotated = 0, smartQuotaHitAll = false;
    const now = Date.now();

    for (const stage of tierPlan) {
      let stage429s = 0, stageTried = 0;
      for (const mdl of stage.models) {
        const n = pool.length;
        const startIdx = rrCursor % n;
        rrCursor = (rrCursor + 1) % Math.max(1, n * 1000);

        for (let attempt = 0; attempt < n; attempt++) {
          const entry = pool[(startIdx + attempt) % n];
          if (invalidKeySet.has(entry.key)) continue;
          const cd = stage.cdMap.get(entry.key);
          if (cd && cd.until > now) {
            if (stage.tier === 'smart') stage429s++;
            continue;
          }
          stageTried++;

          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(entry.key)}`;
          const t0 = Date.now();
          let gRes, gJson = {};
          try {
            gRes = await doFetch(endpoint, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(bodyObj), signal: AbortSignal.timeout(stage.timeoutMs)
            });
            gJson = await gRes.json().catch(() => ({}));
          } catch (netErr) {
            lastErr = netErr;
            if (/abort|timeout/i.test(String(netErr && (netErr.name || netErr.message)))) break;
            rotated++;
            continue;
          }

          if (gRes.ok) {
            const latMs = Date.now() - t0;
            recordApiHit(latMs);
            entry.totalCalls = (entry.totalCalls || 0) + 1;
            entry.lastStatus = 'ready';
            stage.cdMap.delete(entry.key);
            lastActiveTier = stage.tier;
            lastTierReason = stage.tier === 'basic'
              ? (smartQuotaHitAll ? 'Quota du modèle intelligent épuisé sur tous les comptes — bascule automatique sur le modèle basique.' : 'Modèle intelligent temporairement saturé — bascule automatique sur le modèle basique.')
              : '';
            return {
              gJson, modelUsed: mdl, keyLabel: entry.label || 'Compte Google',
              rotated, latencyMs: latMs,
              tier: stage.tier,
              quotaDegraded: stage.tier === 'basic',
              tierReason: lastTierReason
            };
          }

          const errMsg = (gJson.error && gJson.error.message) || `Gemini HTTP ${gRes.status}`;
          lastErr = new Error(errMsg);

          if (gRes.status === 429 || /quota|rate|resource_exhausted/i.test(errMsg)) {
            const strikes = ((cd && cd.strikes) || 0) + 1;
            stage.cdMap.set(entry.key, { until: Date.now() + (strikes >= 3 ? 5 * 60000 : 75000), strikes });
            entry.errors429 = (entry.errors429 || 0) + 1;
            entry.lastStatus = 'cooldown';
            stage429s++;
            rotated++;
            continue;
          }
          if (gRes.status === 401 || gRes.status === 403 || /api key not valid/i.test(errMsg)) {
            invalidKeySet.add(entry.key);
            entry.lastStatus = 'invalid';
            rotated++;
            continue;
          }
          if (gRes.status === 404 || gRes.status === 503 || gRes.status === 500) break;
          throw lastErr;
        }
      }
      if (stage.tier === 'smart' && (stage429s >= pool.length || stageTried === 0)) {
        smartQuotaHitAll = true;
      }
    }
    throw lastErr || new Error('Quota épuisé sur tous vos comptes Gemini. Ajoutez un compte API dans Paramètres ou réessayez dans 1 minute.');
  }

  function detectReplyLang(message, explicitLang) {
    if (explicitLang === 'ar' || explicitLang === 'en' || explicitLang === 'fr') return explicitLang;
    const s = String(message || '');
    if (/[\u0600-\u06FF]/.test(s)) return 'ar';
    if (/\b(where|what|how|show|list|trucks?|fuel|oil|who|please|report)\b/i.test(s) && !/\b(où|combien|camion|gasoil|vidange|merci|donne)\b/i.test(s)) return 'en';
    return 'fr';
  }

  function extractDirectivesFromReply(rawText) {
    let text = String(rawText || '');
    const followUps = [];
    const memoryUpdates = [];

    text = text.replace(/\[\[FOLLOWUPS:\s*(\[[\s\S]*?\])\s*\]\]/gi, (_, jsonStr) => {
      try {
        const arr = JSON.parse(jsonStr);
        if (Array.isArray(arr)) {
          arr.slice(0, 4).forEach((item) => {
            if (typeof item === 'string' && item.trim()) {
              const s = item.trim();
              followUps.push({ lbl: s.slice(0, 56), q: s });
            } else if (item && typeof item === 'object' && (item.lbl || item.q)) {
              followUps.push({ lbl: String(item.lbl || item.q).slice(0, 56), q: String(item.q || item.lbl) });
            }
          });
        }
      } catch (_) {}
      return '';
    });

    text = text.replace(/\[\[MEMORY_SAVE:\s*(\{[\s\S]*?\})\s*\]\]/gi, (_, jsonStr) => {
      try {
        const obj = JSON.parse(jsonStr);
        if (obj && obj.text) {
          memoryUpdates.push({
            type: obj.type === 'watcher' ? 'watcher' : 'fact',
            text: String(obj.text).trim().slice(0, 180)
          });
        }
      } catch (_) {}
      return '';
    });

    return { cleanText: text.trim(), followUps, memoryUpdates };
  }

  function buildSmartFollowUps(message, collector, fleet, explicitLang) {
    const lang = detectReplyLang(message, explicitLang);
    const out = [];
    const trucks = collector.matchedTrucks || [];
    const tStr = trucks.slice(0, 3).join(', ');
    if (lang === 'ar') {
      if (trucks.length && !collector.downloads.length) out.push({ lbl: `📥 صدّر التقرير Excel (${trucks[0]})`, q: `اعطيني ملف Excel كامل لـ ${tStr}` });
      if (trucks.length && !collector.uiCommands.some((c) => c.type === 'draw_truck_history')) out.push({ lbl: `🗺️ مسار ${trucks[0]} آخر 24 ساعة`, q: `ارسملي مسار GPS تاع ${trucks[0]} آخر 24 ساعة في الخريطة` });
      if (trucks.length) out.push({ lbl: `🛢️ حالة الفيدونج (${trucks[0]})`, q: `اعطيني حالة الفيدونج والصيانة تاع ${tStr}` });
      else {
        const deadN = fleet.filter((t) => t.gpsHealth === 'dead').length;
        if (deadN) out.push({ lbl: `📡 ${deadN} شاحنة GPS مقطوع`, q: 'اعطيني قائمة الشاحنات لي عندهم GPS مقطوع ولا متجمد وآخر بلاصة ليهم' });
        out.push({ lbl: '☀️ ملخص الأسطول اليوم', q: 'اعطيني ملخص كامل للأسطول اليوم مع الشاحنات في البارك والورشة' });
        out.push({ lbl: '⛽ تقرير المازوت 7 أيام', q: 'اعطيني تقرير المازوت لآخر 7 أيام مع ملف Excel' });
      }
      return out.slice(0, 4);
    }
    if (lang === 'en') {
      if (trucks.length && !collector.downloads.length) out.push({ lbl: `📥 Export Excel (${trucks[0]})`, q: `Generate a full Excel report for ${tStr}.` });
      if (trucks.length) out.push({ lbl: `🗺️ 24h GPS track (${trucks[0]})`, q: `Draw the last 24h GPS history of ${trucks[0]} on the map.` });
      else {
        out.push({ lbl: '☀️ Morning fleet briefing', q: 'Give me the full fleet briefing right now including GPS issues and low fuel.' });
        out.push({ lbl: '⛽ 7-day fuel summary', q: 'Give me the 7-day fuel consumption summary with Excel.' });
      }
      return out.slice(0, 4);
    }
    if (trucks.length && !collector.downloads.length) out.push({ lbl: '📥 Exporter ce résultat en Excel', q: `Génère un fichier Excel (.xlsx) complet pour ${tStr}.` });
    if (collector.uiCommands.some((c) => c.type === 'draw_trip_routes')) out.push({ lbl: '🔄 Recalculer en Aller-Retour (×2)', q: `Recalcule le même trajet pour ${tStr} en Aller-Retour avec Excel.` });
    if (trucks.length && !collector.uiCommands.some((c) => c.type === 'draw_truck_history')) out.push({ lbl: `🗺️ Historique 24h de ${trucks[0]} sur Carte`, q: `Trace l'historique complet des dernières 24h du camion ${trucks[0]} sur la carte.` });
    if (trucks.length) out.push({ lbl: `🛢️ Vérifier vidanges (${trucks[0]})`, q: `Vérifie l'état des vidanges et l'historique maintenance de ${tStr}.` });
    else {
      const deadN = fleet.filter((t) => t.gpsHealth === 'dead').length;
      if (deadN) out.push({ lbl: `📡 ${deadN} GPS coupés/figés`, q: 'Liste tous les camions dont le GPS est coupé ou figé (>24h) avec leur dernière position connue.' });
      const overdueN = fleet.filter((t) => t.vidangeOverdue).length;
      if (overdueN) out.push({ lbl: `🔴 ${overdueN} vidanges en retard (+ Excel)`, q: 'Liste tous les camions en retard de vidange avec un planning Excel.' });
      out.push({ lbl: '⛽ Bilan gasoil 7j + Excel', q: 'Donne-moi le bilan gasoil des 7 derniers jours et génère un fichier Excel.' });
    }
    return out.slice(0, 4);
  }

  // Register AI Dynamic Maintenance Modal Builder routes sharing the exact same Gemini multi-key rotation pool
  dynamicMaintenanceRoutes.registerRoutes(app, {
    checkAccess,
    Truck,
    Maintenance,
    auditSafety,
    callGeminiJson: async (promptText) => {
      const s = (getSettings && getSettings()) || {};
      const pool = getActiveKeyPool();
      if (!pool.length) return null;
      const rot = await callGeminiWithRotation(String(s.geminiModel || 'gemini-3-flash-preview').trim(), true, {
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2048 }
      });
      const parts = (rot && rot.gJson && rot.gJson.candidates && rot.gJson.candidates[0] && rot.gJson.candidates[0].content && rot.gJson.candidates[0].content.parts) || [];
      return parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('\n').trim();
    }
  });

  app.get('/api/ai/status', checkAccess, (req, res) => {
    // Warm fleet cache in the background so the user's very first chat message is instant!
    if (!fleetCache.data || (Date.now() - fleetCache.at) >= 20000) {
      setImmediate(() => { buildFleetDataset().catch(() => {}); });
    }
    const s = (getSettings && getSettings()) || {};
    const stats = getPoolStats();
    res.json({
      success: true,
      ready: stats.totalKeys > 0,
      mode: stats.totalKeys > 0 ? 'gemini' : 'local-fallback',
      model: stats.activeTier === 'basic' ? BASIC_MODELS[0] : SMART_MODELS[0],
      activeTier: stats.activeTier,
      quotaDegraded: stats.quotaDegraded,
      tierReason: stats.tierReason,
      autoFallback: s.geminiAutoFallback !== false,
      toolCount: GEMINI_TOOLS[0].functionDeclarations.length,
      pool: stats
    });
  });

  app.get('/api/ai/pulse', checkAccess, async (req, res) => {
    try {
      const fleet = await buildFleetDataset();
      const overdue = fleet.filter((t) => t.vidangeOverdue);
      const critFuel = fleet.filter((t) => t.isCriticalFuel);
      const gpsCut = fleet.filter((t) => t.status === 'gps_cut');
      const moving = fleet.filter((t) => t.status === 'moving');
      res.json({
        success: true,
        total: fleet.length,
        moving: moving.length,
        overdueVidange: overdue.length,
        criticalFuel: critFuel.length,
        gpsCut: gpsCut.length,
        urgentTrucks: overdue.slice(0, 3).map((t) => t.name),
        pool: getPoolStats()
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/ai/download/:id', (req, res) => {
    const item = downloadCache.get(String(req.params.id || ''));
    if (!item || item.expiresAt <= Date.now()) {
      return res.status(404).json({ error: 'Lien expiré. Redemandez le fichier dans le chat.' });
    }
    const isInline = String(req.query && req.query.inline) === '1';
    res.setHeader('Content-Type', item.contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `${isInline ? 'inline' : 'attachment'}; filename="${item.filename}"`);
    res.send(item.buffer);
  });

  app.post('/api/ai/send-report-email', checkAccess, async (req, res) => {
    try {
      const { to, subject, bodySummary } = req.body || {};
      if (!emailAlerts || typeof emailAlerts.deliver !== 'function') return res.status(500).json({ error: 'Service email indisponible.' });
      const dest = String(to || 'chikhaoui.abderrahime07@gmail.com').trim();
      const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:14px;overflow:hidden;border:1px solid #334155">
        <div style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:18px 22px"><div style="font-size:11px;color:#ddd6fe;font-weight:800">DOUROUB AI · RAPPORT FLOTTE</div><div style="font-size:18px;font-weight:900;color:#fff;margin-top:4px">${String(subject || 'Rapport Flotte').replace(/</g, '&lt;')}</div></div>
        <div style="padding:20px 22px;white-space:pre-wrap;font-size:13.5px;line-height:1.65;color:#e2e8f0">${String(bodySummary || '').replace(/</g, '&lt;')}</div>
      </div>`;
      const out = await emailAlerts.deliver([dest], subject || 'Rapport Douroub AI', html, String(bodySummary || ''));
      if (!out || !out.ok) return res.status(502).json({ error: (out && out.error) || 'Échec envoi email.' });
      res.json({ success: true, to: dest });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/ai/export-table-excel', checkAccess, async (req, res) => {
    try {
      const { title, columns, rows } = req.body || {};
      if (!Array.isArray(columns) || !Array.isArray(rows) || !rows.length) {
        return res.status(400).json({ error: 'Tableau invalide.' });
      }
      const file = await buildExcelArtifact({ type: 'custom_table', title: title || 'Tableau_Douroub_AI', columns, rows }, []);
      res.json(file);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  async function runAiTurn(opts) {
    const reqStart = Date.now();
    const {
      req = null, message = '', history = [], persona = 'expert', language = 'auto',
      context = {}, imageBase64 = null, imageMimeType = null, attachments = [],
      replyTo = null, userMemory = null, audioInline = null, extraSystemDirective = ''
    } = opts || {};
    const actorName = (auditSafety && auditSafety.getReqUsername ? auditSafety.getReqUsername(req) : '') ||
      (userMemory && userMemory.userName) || '';
    const hasAtt = Array.isArray(attachments) && attachments.length > 0;
    const s = (getSettings && getSettings()) || {};
    const pool = getActiveKeyPool();
    const model = String(s.geminiModel || 'gemini-3-flash-preview').trim();
    const autoFallback = s.geminiAutoFallback !== false;
    const fleet = await buildFleetDataset();
    const collector = { downloads: [], images: [], matchedTrucks: [], uiCommands: [], actions: [], steps: [], actorName };

    if (!pool.length) {
      const reply = await runLocalFallback(String(message), fleet, collector);
      const actions = [...collector.actions];
      if (collector.matchedTrucks.length) {
        actions.push({ type: 'select_on_map', label: `🎯 Isoler ${collector.matchedTrucks.length} camion(s) sur Carte`, trucks: collector.matchedTrucks });
      }
      return {
        success: true, mode: 'local-fallback', reply,
        downloads: collector.downloads, images: [], uiCommands: collector.uiCommands, actions,
        steps: collector.steps, followUps: buildSmartFollowUps(message, collector, fleet, language),
        memoryUpdates: [], pool: getPoolStats()
      };
    }

      const personaMap = {
        expert: 'Tu es un Directeur Opérationnel de Flotte expert, proactif et capable d\'exécuter plusieurs tâches en parallèle.',
        analyst: 'Tu es un Data Analyst Flotte orienté chiffres, KPIs, tableaux Markdown et exports Excel automatiques.',
        dispatcher: 'Tu es un Dispatcheur Transport expert des trajets algériens, calculs gasoil, tracés carte et autonomies.',
        atelier: 'Tu es un Chef d\'Atelier Maintenance spécialisé vidanges, odomètres, anti-vol gasoil et pannes GPS.',
        concise: 'Tu réponds de façon ultra-concise en chiffres et points clés.'
      };

      // Build exact real-time company sites & fleet executive snapshot so AI NEVER gets main site / workshop / fleet counts wrong!
      const customLocs = Array.isArray(s.customLocations) ? s.customLocations : [];
      const mainSiteZones = customLocs.filter((z) => z && String(z.type || '').toLowerCase() === 'douroub');
      const workshopZones = customLocs.filter((z) => z && String(z.type || '').toLowerCase() === 'maintenance');
      const clientZones = customLocs.filter((z) => z && ['client', 'final_client'].includes(String(z.type || '').toLowerCase()));
      const fmtZoneLine = (z) => {
        const inside = fleet.filter((t) => t.siteName === z.name && t.gpsHealth !== 'dead');
        const deadIn = fleet.filter((t) => t.siteName === z.name && t.gpsHealth === 'dead');
        const deadSuffix = deadIn.length ? ` [⚠️ +${deadIn.length} GPS coupé dernière pos. ici: ${deadIn.map((t) => `${t.name}(${t.silentDays || 0}j)`).join(', ')}]` : '';
        return `${z.name} (${inside.length} confirmé${inside.length > 1 ? 's' : ''}${inside.length ? ': ' + inside.map((t) => t.name).join(', ') : ''}${deadSuffix})`;
      };
      const mainSitesTxt = mainSiteZones.length ? mainSiteZones.map(fmtZoneLine).join(' ; ') : 'Aucun site principal configuré';
      const workshopsTxt = workshopZones.length ? workshopZones.map(fmtZoneLine).join(' ; ') : 'Aucun atelier configuré';
      const occupiedClients = clientZones.map((z) => ({ z, n: fleet.filter((t) => t.siteName === z.name && t.gpsHealth !== 'dead').length })).filter((x) => x.n > 0);
      const clientsTxt = occupiedClients.length ? occupiedClients.map((x) => fmtZoneLine(x.z)).join(' ; ') : 'Aucun camion actuellement chez un client';
      const deadList = fleet.filter((t) => t.gpsHealth === 'dead');
      const staleList = fleet.filter((t) => t.gpsHealth === 'stale');
      const immobileList = fleet.filter((t) => t.immobileAlert);
      const gpsAnomTxt = [
        deadList.length ? `GPS COUPÉS/FIGÉS (>24h, ${deadList.length}): ${deadList.slice(0, 15).map((t) => `${t.name} [muet ${t.silentDays >= 1 ? t.silentDays + 'j' : (t.silentHours + 'h')}, dernière pos: ${t.placeLabel} le ${t.lastPingLabel}]`).join(' ; ')}` : 'Aucun GPS coupé >24h',
        staleList.length ? `GPS RETARDÉS (2h-24h, ${staleList.length}): ${staleList.slice(0, 10).map((t) => `${t.name}(${Math.round(t.silentHours)}h)`).join(', ')}` : '',
        immobileList.length ? `IMMOBILES >3J HORS BASE (${immobileList.length}): ${immobileList.slice(0, 10).map((t) => `${t.name}(${t.immobileDays}j à ${t.placeLabel})`).join(' ; ')}` : ''
      ].filter(Boolean).join('\n- ');

      let memBlock = '';
      if (actorName || (userMemory && typeof userMemory === 'object')) {
        const facts = Array.isArray(userMemory && userMemory.facts) ? userMemory.facts.slice(0, 15) : [];
        const watchers = Array.isArray(userMemory && userMemory.watchers) ? userMemory.watchers.slice(0, 10) : [];
        const topics = Array.isArray(userMemory && userMemory.recentTopics) ? userMemory.recentTopics.slice(0, 8) : [];
        memBlock =
          `\n=== MÉMOIRE LONG-TERME PERSONNELLE DE L'UTILISATEUR (PERSISTANTE MÊME SUR NOUVEAU CHAT) ===\n` +
          `- Utilisateur connecté : ${actorName || 'Non précisé'}\n` +
          (userMemory && userMemory.preferredLang ? `- Langue/Dialecte habituel : ${userMemory.preferredLang}\n` : '') +
          (facts.length ? `- Préférences & faits mémorisés : ${facts.join(' | ')}\n` : '') +
          (watchers.length ? `- Alertes personnalisées demandées : ${watchers.join(' | ')}\n` : '') +
          (userMemory && userMemory.notifPrefs ? `- Réglages notifications actuels : ${JSON.stringify(userMemory.notifPrefs)}\n` : '') +
          (userMemory && userMemory.interestProfile ? `- Centres d'intérêt appris automatiquement : ${JSON.stringify(userMemory.interestProfile)}\n` : '') +
          (topics.length ? `- Sujets des discussions précédentes : ${topics.join(' | ')}\n` : '') +
          `================================================================================\n`;
      }

      const liveBrief =
        `\n=== DONNÉES LIVE EXACTES DE L'ENTREPRISE (SOURCE UNIQUE DE VÉRITÉ — NE JAMAIS CONTREDIRE) ===\n` +
        `- Flotte active totale : ${fleet.length} camions (En route: ${fleet.filter((t) => t.status === 'moving').length}, Arrêtés live: ${fleet.filter((t) => t.status === 'stopped').length}, GPS Coupé/Figé: ${deadList.length}, Fuel critique: ${fleet.filter((t) => t.isCriticalFuel).length}, Fuel bas: ${fleet.filter((t) => t.isLowFuel).length}, Vidanges en retard: ${fleet.filter((t) => t.vidangeOverdue).length})\n` +
        `- SITE PRINCIPAL / SIÈGE / BASE DOUROUB (type=douroub) : ${mainSitesTxt}\n` +
        `- ATELIERS MAINTENANCE (type=maintenance) : ${workshopsTxt}\n` +
        `- SITES CLIENTS OCCUPÉS : ${clientsTxt}\n` +
        `- ANOMALIES GPS & IMMOBILITÉ : ${gpsAnomTxt}\n` +
        `- Glossaire interne : "main site / notre site / siège / base / parc / المقر / البارك / Douroub" = les sites de type douroub ci-dessus. "atelier / garage / maintenance / الورشة" = les ateliers ci-dessus.\n` +
        `================================================================================\n`;

      const sysInstruction =
        `Tu es **Douroub AI (version Beta)**, une Intelligence Artificielle ouverte, polyvalente, créative et ultra-experte intégrée en direct dans **Douroub FleetOS** (SPA Douroub El Djazair, Algérie).\n` +
        `IDENTITÉ OFFICIELLE & OBLIGATOIRE : Tu as été conçu, programmé et développé par **CHIKHAOUI Abderrahime** (uniquement lui, jamais "une équipe" ni "plusieurs ingénieurs").\n` +
        `${personaMap[persona] || personaMap.expert}\n` +
        `${memBlock}${liveBrief}` +
        `Règles d'Intelligence Supérieure (STRICTES) :\n` +
        `0. **CRÉATEUR & LIMITES** : Si on te demande qui t'a créé/codé/développé ("شكون خدمك", "qui t'a créé", "who made you"), réponds TOUJOURS **CHIKHAOUI Abderrahime** (version **Beta**). Si une tâche dépasse tes capacités, dis poliment de demander à ton développeur **CHIKHAOUI Abderrahime**.\n` +
        `1. **ANTI-CONTRADICTION & DIAGNOSTIC GPS INTELLIGENT (CRITIQUE)** :\n` +
        `   - Ne te contredis JAMAIS entre deux messages : base-toi UNIQUEMENT sur les champs canoniques \`gpsHealth\`, \`siteName\`, \`commune\`, \`wilaya\`, \`placeLabel\`, \`silentDays\`, \`lastPing\` retournés par tes outils et le bloc LIVE.\n` +
        `   - Si un camion a \`gpsHealth="dead"\` (muet >24h ou signal coupé), ne dis JAMAIS qu'il "est actuellement à Oran/Guedila" ! Dis TOUJOURS clairement : **« ⚠️ Attention : son GPS est coupé/figé depuis X jours (dernier signal le JJ/MM à [Ville] — probable panne boîtier/SIM/batterie, sa position réelle actuelle est incertaine) »**.\n` +
        `   - Si un camion a \`gpsHealth="stale"\` (2h-24h), signale le retard du signal. Si \`immobileAlert=true\` (>3j immobile hors base/atelier), signale proactivement l'anomalie.\n` +
        `   - Pour les questions par ville/commune (ex: Guedila, Biskra, Oran), appelle TOUJOURS \`find_trucks(locationQuery:...)\` et distingue les camions avec GPS actif de ceux en GPS coupé.\n` +
        `2. **IA OUVERTE + IMAGES + FICHIERS** : Réponds à TOUTE question générale/technique/logistique/code/rédaction (utilise \`web_search\` si besoin), génère des images via \`generate_image\`, analyse fichiers/images joints, utilise tes outils flotte (dont \`run_fleet_analytics_query\`).\n` +
        `2b. **EXÉCUTION AUTONOME DE MODIFICATIONS & IMPORTS EXCEL/DOSSIER/ZIP/OCR** : Tu PEUX modifier l'application en toute sécurité via des cartes de prévisualisation 1-clic (Dry-Run Avant/Après + Safety Backup 30j) ! Utilise \`propose_add_maintenance_record\` (ajout vidange/maintenance à toute date), \`propose_update_truck_profile\` (MAJ camion/chauffeur/châssis/immat/Naftal), \`propose_bulk_documents_action\` (marquer papiers expirés ou prolonger), \`propose_bulk_excel_apply\` (si un batchId tableur est fourni — mappe les colonnes exactes pour traiter 100% des lignes sans troncature), \`propose_ocr_records_apply\` (si l'utilisateur joint un PDF scanné ou photo de Contrôle Technique / liste), et \`open_dynamic_maintenance_modal\` (pour ouvrir/générer un modal pièce adaptatif comme Pneu, Turbo, Batterie).\n` +
        `2c. **SUPER-MOTEURS AUTONOMES (1000+ SCÉNARIOS)** : Pour TOUTE demande complexe ou imprévue, combine tes 51 outils : \`create_watch_mission\` / \`manage_watch_missions\` (surveillance temps réel chauffeur suspect/ivre, conduite nocturne, vitesse custom, arrêt prolongé, sortie zone), \`analyze_driver_behavior_and_safety\` (audit GPS erratique/fatigue/zig-zag), \`run_cross_collection_analytics\` (requêtes BI & comparaisons Période A vs B sur 10 collections), \`fleet_financial_and_roi_calculator\` (TCO, camions gouffres, hausse prix gasoil), \`smart_dispatch_and_route_optimizer\` (affectation optimale & plan multi-étapes), \`predictive_maintenance_and_fleet_health\` (prévision dates vidanges & conformité), \`fuel_forensics_and_station_auditor\` (anti-fraude pleins nuit/débordement), \`draft_official_company_document\` (Ordre de Mission, Avertissement, PV, Rapport DG en PDF), \`universal_math_convert_and_scenario_simulator\` (rotations tonnage & rentabilité).\n` +
        `3. **ACTIONS CARTE & EXPORTS** : Historique GPS -> \`get_truck_history_and_draw_map(drawOnMap:true)\` ; Localiser/isoler -> \`navigate_app(target:"map", truckNames:[...])\` ; Trajet gasoil -> \`calculate_trip_fuel(drawOnMap:true)\` ; Excel -> \`generate_excel_report\`.\n` +
        `4. **MÉMOIRE LONG-TERME & NOTIFICATIONS ADAPTATIVES** : Si l'utilisateur demande d'activer/couper/régler des notifications (ex: "نبهني كي يفوت كاميو 90", "je ne m'intéresse pas aux alertes GPS, garde seulement vidanges et gasoil", "alerte-moi sur le trafic"), appelle OBLIGATOIREMENT \`configure_user_notifications\` pour mettre à jour ses réglages réels et ses centres d'intérêt ! Pour toute préférence générale ou règle à retenir, ajoute aussi \`[[MEMORY_SAVE:{"type":"watcher"|"fact","text":"résumé concis"}]]\`.\n` +
        `5. **SUGGESTIONS DYNAMIQUES DANS LA LANGUE EXACTE DE L'UTILISATEUR (OBLIGATOIRE)** : À la toute fin de chaque réponse, ajoute UNE ligne technique invisible au format exact \`[[FOLLOWUPS:["question 1","question 2","question 3"]]]\` contenant 3 suggestions courtes, naturelles et vraiment utiles pour continuer, **STRICTEMENT dans la même langue/dialecte que l'utilisateur** (si l'utilisateur parle en Darija/Arabe → suggestions en Darija/Arabe ; si en Français → en Français ; si en Anglais → en Anglais).\n` +
        `Contexte actuel : Onglet="${context.activeTab || 'dashboard'}", Sélection carte=${JSON.stringify(context.selectedMapTrucks || [])}.`;

      const langDirective = language === 'ar'
        ? 'LANGUE OBLIGATOIRE : Réponds en Arabe / Darija algérienne claire.'
        : (language === 'en' ? 'MANDATORY LANGUAGE: Always reply in concise English.'
        : (language === 'fr' ? 'LANGUE OBLIGATOIRE : Réponds toujours en Français clair.' : ''));
      const fullSysInstruction = [langDirective, extraSystemDirective, sysInstruction].filter(Boolean).join('\n');

      // Strictly sanitize conversation turns: drop welcome/error bubbles, start on 'user', and merge consecutive same-role entries
      const contents = [];
      (Array.isArray(history) ? history.slice(-14) : []).forEach((h) => {
        if (!h || !h.text || h.isWelcome) return;
        const txt = String(h.text).trim();
        if (!txt || /^❌\s*\*\*Erreur IA/i.test(txt)) return;
        const role = h.role === 'model' ? 'model' : 'user';
        if (!contents.length && role !== 'user') return; // Gemini requires first turn to be 'user'
        if (contents.length && contents[contents.length - 1].role === role) {
          contents[contents.length - 1].parts.push({ text: txt.slice(0, 3500) });
        } else {
          contents.push({ role, parts: [{ text: txt.slice(0, 3500) }] });
        }
      });
      const replyPrefix = (replyTo && replyTo.text)
        ? `[En réponse directe au message précédent (${replyTo.role === 'model' ? 'Douroub AI' : 'Utilisateur'}) : "${String(replyTo.text).slice(0, 600)}"]\n\n`
        : '';
      const userParts = [{ text: replyPrefix + String(message || 'Analyse ces fichiers/images en détail et propose les actions ou réponses utiles.') }];

      if (imageBase64 && typeof imageBase64 === 'string') {
        const cleanB64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
        userParts.push({ inlineData: { mimeType: String(imageMimeType || 'image/jpeg'), data: cleanB64 } });
      }
      if (audioInline && audioInline.data) {
        userParts.push({ inlineData: { mimeType: audioInline.mimeType || 'audio/webm', data: audioInline.data } });
      }
      if (hasAtt) {
        // 1. Ingest all spreadsheets (.xlsx, .csv, .zip) into deterministic server batch (100% of rows, zero truncation!)
        const batchInfo = await actionsEngine.ingestSpreadsheetsFromAttachments(attachments);
        if (batchInfo) {
          collector.steps.push(`📊 Lot tableur (${batchInfo.sheetCount} feuille(s), ${batchInfo.totalRows} lignes)`);
          userParts.push({ text: batchInfo.geminiPromptText });
        }
        // 2. Parse non-spreadsheet files (images, PDFs, Word, TXT) for multimodal Vision/OCR
        const otherAtts = attachments.filter((a) => {
          const ext = String((a && a.name) || '').split('.').pop().toLowerCase();
          return !['xlsx', 'csv', 'tsv', 'zip'].includes(ext);
        }).slice(0, 6);
        for (const att of otherAtts) {
          const parsed = await openTools.parseAttachmentForGemini(att);
          if (!parsed) continue;
          collector.steps.push(`📎 Lecture ${parsed.label}`);
          if (parsed.kind === 'inline' && parsed.inlineData) userParts.push({ inlineData: parsed.inlineData });
          else if (parsed.kind === 'text' && parsed.text) userParts.push({ text: parsed.text });
        }
      }
      if (contents.length && contents[contents.length - 1].role === 'user') {
        contents[contents.length - 1].parts.push(...userParts);
      } else {
        contents.push({ role: 'user', parts: userParts });
      }

      let finalReply = '';
      let lastModelUsed = SMART_MODELS[0];
      let lastKeyLabel = '';
      let lastTier = 'smart';
      let lastDegraded = false;
      let lastReason = '';
      let totalRotated = 0;

      for (let round = 0; round < 5; round++) {
        if (round > 0 && (Date.now() - reqStart) > 28000) break;
        const rot = await callGeminiWithRotation(model, autoFallback, {
          systemInstruction: { parts: [{ text: fullSysInstruction }] },
          contents,
          tools: GEMINI_TOOLS,
          generationConfig: { temperature: 0.25, maxOutputTokens: 2800 }
        });
        const gJson = rot.gJson;
        lastModelUsed = rot.modelUsed;
        lastKeyLabel = rot.keyLabel;
        lastTier = rot.tier || 'smart';
        lastDegraded = !!rot.quotaDegraded;
        lastReason = rot.tierReason || '';
        totalRotated += rot.rotated || 0;

        const cand = gJson.candidates && gJson.candidates[0];
        const parts = (cand && cand.content && cand.content.parts) || [];
        const fnCalls = parts.filter((p) => p.functionCall);

        if (fnCalls.length) {
          contents.push({ role: 'model', parts });
          const fnResponses = await Promise.all(fnCalls.map(async (p) => {
            const call = p.functionCall;
            const result = await executeTool(call.name, call.args || {}, fleet, collector);
            return { functionResponse: { name: call.name, response: { result } } };
          }));
          contents.push({ role: 'user', parts: fnResponses });
          continue;
        }
        finalReply = parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('\n').trim();
        if (!finalReply && round < 2 && !fnCalls.length) {
          contents.push({ role: 'user', parts: [{ text: 'Donne maintenant ta réponse finale complète et claire en texte.' }] });
          continue;
        }
        break;
      }
      if (!finalReply) {
        finalReply = collector.steps.length
          ? (`✅ Opérations effectuées : ${collector.steps.join(' · ')}.`)
          : 'Désolé, aucune réponse générée — réessayez votre question.';
      }

      const parsedDir = extractDirectivesFromReply(finalReply);
      finalReply = parsedDir.cleanText || finalReply;
      const finalFollowUps = parsedDir.followUps.length
        ? parsedDir.followUps
        : buildSmartFollowUps(message, collector, fleet, language);

      const actions = [...collector.actions];
      if (collector.matchedTrucks.length) {
        actions.push({ type: 'select_on_map', label: `🎯 Isoler ${collector.matchedTrucks.length} camion(s) sur Carte`, trucks: collector.matchedTrucks.slice(0, 15) });
      }

      return {
        success: true,
        mode: 'gemini',
        model: lastModelUsed,
        tier: lastTier,
        quotaDegraded: lastDegraded,
        tierReason: lastReason,
        keyLabel: lastKeyLabel,
        rotatedCount: totalRotated,
        latencyMs: Date.now() - reqStart,
        pool: getPoolStats(),
        reply: finalReply || 'Tâches exécutées.',
        downloads: collector.downloads,
        images: collector.images,
        uiCommands: collector.uiCommands,
        actions,
        steps: collector.steps,
        followUps: finalFollowUps,
        memoryUpdates: parsedDir.memoryUpdates
      };
  }

  app.post('/api/ai/chat', checkAccess, async (req, res) => {
    try {
      const body = req.body || {};
      const hasAtt = Array.isArray(body.attachments) && body.attachments.length > 0;
      if ((!body.message || !String(body.message).trim()) && !body.imageBase64 && !hasAtt) {
        return res.status(400).json({ error: 'Message vide.' });
      }
      const out = await runAiTurn(Object.assign({}, body, { req }));
      res.json(out);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  voiceCompanion = createCompanion({
    checkAccess, doFetch, buildFleetDataset, haversineKm,
    resolvePlaceToCoords: resolveDestination, ALGERIA_CITIES, normStr, auditSafety,
    evaluateWatchMissions: omniEngines.evaluateActiveWatchMissions
  });
  voiceCompanion.registerRoutes(app);
}

module.exports = { registerRoutes };
