'use strict';
/**
 * vidange-smart-routes.js v2 — Full Historical GPS Recovery & Vidange Scanner
 * - Uses canonical normalizeGpsHistoryMessages (fixes alg.webgps.dz array points!)
 * - Scans FULL date ranges in 7-day chunks (handles 1-4+ weeks server downtime!)
 * - Extracts EXACT historical odometer ON THAT DAY from GPS points (entry/exit/same-day)
 * - Detects & recovers OPEN/UNCLOSED Maintenance & ZoneEvent sessions -> asks user to validate/close!
 * - Parallel worker pool (4 trucks at once), Batch Register, Batch Close, Odo Override & Excel Export.
 */
const ExcelJS = require('exceljs');

function registerRoutes(app, deps) {
  const {
    checkAccess, Truck, Maintenance, ZoneEvent,
    getSettings, getTruckConfig, calculateVidangeStatus, calculateDistance,
    reconcileVidangeOverrideForDevice, fetchGpsHistoryWindow,
    normalizeGpsHistoryMessages, parseGpsDateTimeFlexible, getLiveTrucksSnapshot
  } = deps;

  function parsePointsSafe(raw, deviceId, truckCfg) {
    // Strip down to tiny { time, lat, lng, odometerKm } structs (15x less RAM -> zero Render OOM!)
    if (typeof normalizeGpsHistoryMessages === 'function') {
      const norm = normalizeGpsHistoryMessages(raw, deviceId, truckCfg);
      const out = [];
      for (let i = 0; i < norm.length; i++) {
        const p = norm[i];
        if (Number.isFinite(p.time) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0) {
          out.push({ time: p.time, lat: p.lat, lng: p.lng, odometerKm: p.odometerKm || 0 });
        }
      }
      return out;
    }
    const list = Array.isArray(raw) ? raw : ((raw && Array.isArray(raw.messages)) ? raw.messages : []);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const isArr = Array.isArray(m);
      const params = isArr ? (m[6] || {}) : (m.params || {});
      const time = parseGpsDateTimeFlexible(isArr ? m[0] : (m.dt_tracker || m.dt_server || m.time || m.timestamp));
      const lat = parseFloat(isArr ? m[1] : m.lat);
      const lng = parseFloat(isArr ? m[2] : m.lng);
      if (!Number.isFinite(time) || !Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0) continue;
      const rawOdo = parseFloat(params.io192 ?? params.odometer ?? (!isArr ? m.odometer : NaN));
      const odometerKm = Number.isFinite(rawOdo) ? (rawOdo > 1000000 ? Math.round(rawOdo / 1000) : Math.round(rawOdo)) : 0;
      out.push({ time, lat, lng, odometerKm });
    }
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  // Fetch multi-week GPS track cleanly in 7-day chunks with strict per-chunk timeout so Wialon never stalls
  async function fetchChunkedHistory(deviceId, startMs, endMs, truckCfg) {
    const CHUNK_MS = 7 * 86400000;
    const allPts = [];
    let cur = startMs;
    let chunks = 0;
    while (cur < endMs && chunks < 14) {
      const next = Math.min(endMs, cur + CHUNK_MS);
      try {
        const raw = await Promise.race([
          fetchGpsHistoryWindow(String(deviceId), cur, next, 1),
          new Promise((_, rej) => setTimeout(() => rej(new Error('chunk-timeout')), 25000))
        ]);
        const parsed = parsePointsSafe(raw, deviceId, truckCfg);
        for (let i = 0; i < parsed.length; i++) allPts.push(parsed[i]);
      } catch (_) {}
      cur = next + 1000;
      chunks++;
    }
    allPts.sort((a, b) => a.time - b.time);
    return allPts;
  }

  // Pick the most accurate odometer ON THAT EXACT DAY (nearest point with odometerKm > 0 within +/- 24h)
  function pickOdometerOnDay(pts, targetMs, fallbackOdo) {
    if (!Array.isArray(pts) || !pts.length) return { odo: Math.round(fallbackOdo || 0), source: fallbackOdo ? 'live-fallback' : 'none' };
    let best = null, bestDiff = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const o = Number(pts[i].odometerKm);
      if (!Number.isFinite(o) || o <= 0) continue;
      const diff = Math.abs(pts[i].time - targetMs);
      if (diff < bestDiff) { bestDiff = diff; best = o; }
    }
    if (best !== null && bestDiff <= 36 * 3600000) {
      return { odo: Math.round(best), source: bestDiff <= 2 * 3600000 ? 'gps-exact' : 'gps-same-day' };
    }
    return { odo: Math.round(fallbackOdo || 0), source: fallbackOdo ? 'live-fallback' : 'none' };
  }

  function resolveLiveOdo(live, dbDoc) {
    const manualOdo = Number(dbDoc && dbDoc.manualOdometer) || 0;
    const manualAt = dbDoc && dbDoc.manualOdometerAt ? new Date(dbDoc.manualOdometerAt).getTime() : 0;
    let gpsOdo = 0;
    if (live) {
      const m = `${live.model || ''} ${live.name || ''}`.toUpperCase();
      if ((m.includes('HOWO') || !(live.params && live.params.io192)) && live.odometer) gpsOdo = Math.round(parseFloat(live.odometer) || 0);
      else if (live.params && live.params.io192) gpsOdo = Math.round((parseInt(live.params.io192, 10) || 0) / 1000);
      else if (live.odometer) gpsOdo = Math.round(parseFloat(live.odometer) || 0);
    }
    if (!gpsOdo && dbDoc) gpsOdo = Math.round(parseFloat(dbDoc.odometer) || 0);
    if (manualOdo > 0 && (gpsOdo === 0 || (manualAt > 0 && manualOdo > gpsOdo))) return { odo: Math.round(manualOdo), source: 'manual' };
    return { odo: gpsOdo, source: gpsOdo > 0 ? 'gps' : 'none' };
  }

  function buildRuleCfg(tid) {
    const s = (getSettings && getSettings()) || {};
    const ruleCfg = (getTruckConfig && getTruckConfig(tid)) || {};
    const truckCfg = (s.truckConfigs && s.truckConfigs[tid]) || {};
    return {
      vidangeStartKm: truckCfg.vidangeStartKm ?? ruleCfg.vidangeStartKm ?? s.vidangeStartKm ?? 5000,
      vidangeRotationKm: truckCfg.vidangeRotationKm ?? ruleCfg.vidangeRotationKm ?? s.vidangeRotationKm ?? 25000,
      vidangeAlertKm: truckCfg.vidangeAlertKm ?? ruleCfg.vidangeAlertKm ?? s.vidangeAlertKm ?? 500,
      vidangeMilestones: truckCfg.vidangeMilestones ?? ruleCfg.vidangeMilestones ?? s.vidangeMilestones
    };
  }

  // Detect all workshop visits from normalized GPS points (handles entry, exit, still-inside & exact day km)
  function detectVisitsFromPoints(pts, maintZones, graceMeters, minStayMin, liveFallbackOdo, nowMs) {
    if (!pts.length || !maintZones.length) return [];
    const visits = [];
    let active = null;
    const minMs = Math.max(10, minStayMin) * 60000;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let matchedZone = null, matchedDist = Infinity;
      for (const z of maintZones) {
        const d = calculateDistance(p.lat, p.lng, parseFloat(z.lat), parseFloat(z.lng));
        if (d <= (parseFloat(z.radius) || 500) + graceMeters && d < matchedDist) {
          matchedDist = d; matchedZone = z;
        }
      }
      if (matchedZone) {
        if (!active || active.zoneName !== matchedZone.name) {
          if (active && (active.exitTime - active.entryTime) >= minMs) visits.push({ ...active, exited: true });
          active = {
            zoneName: matchedZone.name, entryTime: p.time, exitTime: p.time,
            minDistM: Math.round(matchedDist),
            strictRadius: matchedDist <= (parseFloat(matchedZone.radius) || 500),
            maxOdoInside: Number(p.odometerKm) > 0 ? Math.round(p.odometerKm) : 0
          };
        } else {
          active.exitTime = p.time;
          if (matchedDist < active.minDistM) active.minDistM = Math.round(matchedDist);
          if (Number(p.odometerKm) > active.maxOdoInside) active.maxOdoInside = Math.round(p.odometerKm);
        }
      } else if (active) {
        // 15-min GPS jitter/brief road test tolerance before confirming exit
        if (p.time - active.exitTime > 15 * 60000) {
          if ((active.exitTime - active.entryTime) >= minMs) visits.push({ ...active, exited: true });
          active = null;
        }
      }
    }
    if (active && (active.exitTime - active.entryTime) >= minMs) {
      const stillInside = (nowMs - active.exitTime) <= 3 * 3600000;
      visits.push({ ...active, exited: !stillInside, stillInside });
    }

    return visits.map((v) => {
      const odoInfo = v.maxOdoInside > 0
        ? { odo: v.maxOdoInside, source: 'gps-exact' }
        : pickOdometerOnDay(pts, v.entryTime, liveFallbackOdo);
      return {
        zoneName: v.zoneName,
        entryTime: v.entryTime,
        exitTime: v.exited ? v.exitTime : null,
        stillInside: !!v.stillInside,
        durationMinutes: Math.max(1, Math.round(((v.exitTime || nowMs) - v.entryTime) / 60000)),
        odometerOnDay: odoInfo.odo,
        odoSource: odoInfo.source,
        minDistM: v.minDistM,
        source: v.strictRadius ? 'gps-deep-track' : 'gps-grace-radius'
      };
    });
  }

  // Parallel helper with bounded concurrency & cancel support
  async function runPool(items, concurrency, fn, isCancelled) {
    let idx = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (idx < items.length) {
        if (isCancelled && isCancelled()) return;
        const cur = items[idx++];
        await fn(cur);
      }
    });
    await Promise.all(workers);
  }

  function evaluateOpenMaintWithPts(m, pts, audit, maintZones, graceM, now) {
    const tid = String(m.deviceId || '');
    const entryMs = m.date ? new Date(m.date).getTime() : 0;
    if (!tid || !entryMs) return null;
    const locLow = String(m.location || '').toLowerCase().trim();
    const zone = maintZones.find((z) => {
      const zn = String(z.name || '').toLowerCase().trim();
      return zn && locLow && (zn === locLow || zn.includes(locLow) || locLow.includes(zn));
    }) || maintZones[0] || null;

    let detectedExitMs = null;
    let stillInside = false;
    if (zone && pts && pts.length) {
      const effR = (parseFloat(zone.radius) || 500) + graceM;
      let lastInside = entryMs;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (p.time < entryMs) continue;
        const d = calculateDistance(p.lat, p.lng, parseFloat(zone.lat), parseFloat(zone.lng));
        if (d <= effR) lastInside = p.time;
        else if (p.time - lastInside > 15 * 60000) { detectedExitMs = lastInside; break; }
      }
      if (!detectedExitMs) {
        if (Number.isFinite(audit.lat) && Number.isFinite(audit.lng)) {
          const liveDist = calculateDistance(audit.lat, audit.lng, parseFloat(zone.lat), parseFloat(zone.lng));
          if (liveDist > effR + 300) detectedExitMs = lastInside > entryMs ? lastInside : (entryMs + 2 * 3600000);
          else stillInside = true;
        } else stillInside = true;
      }
    } else if (zone && Number.isFinite(audit.lat) && Number.isFinite(audit.lng)) {
      const liveDist = calculateDistance(audit.lat, audit.lng, parseFloat(zone.lat), parseFloat(zone.lng));
      stillInside = liveDist <= (parseFloat(zone.radius) || 500) + graceM;
      if (!stillInside) detectedExitMs = entryMs + 2 * 3600000;
    }

    const odoDay = Number(m.odometer) > 0
      ? { odo: Math.round(m.odometer), source: 'recorded' }
      : pickOdometerOnDay(pts, detectedExitMs || entryMs, audit.odometerKm);

    return {
      maintenanceId: String(m._id),
      deviceId: tid,
      truckName: m.truckName || audit.truckName || tid,
      type: m.type || 'Vidange',
      zoneName: m.location || (zone && zone.name) || 'Atelier',
      entryTime: entryMs,
      detectedExitTime: detectedExitMs,
      stillInside,
      hasExited: Boolean(detectedExitMs && !stillInside),
      durationMinutes: detectedExitMs ? Math.max(15, Math.round((detectedExitMs - entryMs) / 60000)) : Math.round((now - entryMs) / 60000),
      odometerOnDay: odoDay.odo,
      odoSource: odoDay.source
    };
  }

  const deepScanJobs = new Map();
  function pruneOldScanJobs() {
    const cutoff = Date.now() - 20 * 60000;
    for (const [k, v] of deepScanJobs.entries()) {
      if ((v.updatedAt || 0) < cutoff) deepScanJobs.delete(k);
    }
  }

  async function executeDeepScan(params, onProgress, isCancelled) {
      const {
        from, to, filter = 'all',
        deepGpsScan = true,
        graceRadiusMeters = 350,
        minStayMinutes = 20,
        autoCreate = false
      } = params || {};

      const now = Date.now();
      const startMs = from ? new Date(from + 'T00:00:00.000Z').getTime() : (now - 30 * 86400000);
      const endMs = to ? new Date(to + 'T23:59:59.999Z').getTime() : now;
      const graceM = Math.max(0, Math.min(2000, Number(graceRadiusMeters) || 0));
      const minStay = Math.max(10, Math.min(240, Number(minStayMinutes) || 20));

      const s = (getSettings && getSettings()) || {};
      const maintZones = (s.customLocations || []).filter((l) => l && (l.type === 'maintenance' || l.isMaintenance));
      const maintNames = maintZones.map((z) => z.name);

      const [dbTrucks, liveArr, zoneVisits, existingMaint, openMaintDocs, openZoneDocs, allVidanges] = await Promise.all([
        Truck.find({ deviceId: { $nin: [null, '', 'undefined', 'null'] } }).lean(),
        typeof getLiveTrucksSnapshot === 'function' ? getLiveTrucksSnapshot() : [],
        ZoneEvent.find({
          $or: [{ zoneType: 'maintenance' }, { zoneName: { $in: maintNames } }],
          entryTime: { $gte: startMs, $lte: endMs }
        }).sort({ entryTime: -1 }).lean(),
        Maintenance.find({
          date: { $gte: new Date(startMs - 48 * 3600000), $lte: new Date(endMs + 48 * 3600000) },
          status: { $nin: ['annule', 'annulé', 'cancelled'] }
        }).sort({ date: -1 }).lean(),
        Maintenance.find({
          status: { $nin: ['annule', 'annulé', 'cancelled'] },
          $or: [{ status: 'en_cours' }, { exitDate: null }, { exitDate: { $exists: false } }]
        }).sort({ date: -1 }).limit(150).lean(),
        ZoneEvent.find({
          $and: [
            { $or: [{ zoneType: 'maintenance' }, { zoneName: { $in: maintNames } }] },
            { $or: [{ exitTime: null }, { exitTime: { $exists: false } }] }
          ]
        }).sort({ entryTime: -1 }).limit(150).lean(),
        Maintenance.find({
          type: /vidange/i, status: { $nin: ['annule', 'annulé', 'cancelled'] }, odometer: { $gt: 0 }
        }, 'deviceId truckName odometer date location').sort({ odometer: -1 }).lean()
      ]);

      const liveMap = new Map();
      (Array.isArray(liveArr) ? liveArr : []).forEach((t) => {
        const id = String(t.imei || t.id || t.deviceId || '');
        if (id) liveMap.set(id, t);
      });
      const dbMap = new Map(dbTrucks.map((d) => [String(d.deviceId), d]));
      const allIds = Array.from(new Set([...liveMap.keys(), ...dbMap.keys()]));

      const lastVidByDev = new Map();
      allVidanges.forEach((v) => { const id = String(v.deviceId || ''); if (id && !lastVidByDev.has(id)) lastVidByDev.set(id, v); });

      const visitsByDev = new Map();
      const allVisits = [];

      // Layer 1: Existing ZoneEvent visits
      zoneVisits.forEach((v) => {
        const tid = String(v.deviceId || '');
        if (!tid) return;
        const dur = v.durationMinutes || (v.exitTime ? Math.round((v.exitTime - v.entryTime) / 60000) : Math.round((now - v.entryTime) / 60000));
        if (dur < minStay && v.exitTime) return;
        const row = {
          deviceId: tid,
          truckName: v.truckName || (liveMap.get(tid) && liveMap.get(tid).name) || (dbMap.get(tid) && dbMap.get(tid).truckName) || tid,
          zoneName: v.zoneName, entryTime: v.entryTime, exitTime: v.exitTime || null,
          durationMinutes: dur, source: 'zone-event', minDistM: 0, zoneEventId: String(v._id)
        };
        allVisits.push(row);
        if (!visitsByDev.has(tid)) visitsByDev.set(tid, []);
        visitsByDev.get(tid).push(row);
      });

      // Layer 2: Full Fleet Audit & OOM-Safe Streaming GPS Scan (discards pts per truck immediately!)
      const fleetAudit = [];
      const missedTrucks = [];
      const openMaintByDev = new Map();
      openMaintDocs.forEach((m) => {
        const tid = String(m.deviceId || '');
        if (!tid) return;
        if (!openMaintByDev.has(tid)) openMaintByDev.set(tid, []);
        openMaintByDev.get(tid).push(m);
      });

      for (const tid of allIds) {
        const live = liveMap.get(tid) || null;
        const db = dbMap.get(tid) || null;
        const tName = (live && live.name) || (db && db.truckName) || tid;
        const odoInfo = resolveLiveOdo(live, db);
        const cfg = buildRuleCfg(tid);
        const lv = lastVidByDev.get(tid) || null;
        const ovr = s.vidangeOverrides && s.vidangeOverrides[tid];
        const anchorKm = (lv && lv.odometer) || (ovr && (ovr.lastVidangeKm || ovr.odometerAtConfirm)) || null;
        const vStat = calculateVidangeStatus(odoInfo.odo, cfg, anchorKm);

        const lastSigMs = live
          ? parseGpsDateTimeFlexible(live.dt_tracker || live.dt_server || live.lastUpdate)
          : (db && db.lastUpdate ? new Date(db.lastUpdate).getTime() : 0);
        const hoursSinceSignal = Number.isFinite(lastSigMs) && lastSigMs > 0 ? Math.round((now - lastSigMs) / 3600000) : 999;
        const isGpsAbsent = !live;
        const isGpsCut = Boolean((live && live.isGpsCut) || hoursSinceSignal >= 12);

        fleetAudit.push({
          deviceId: tid, truckName: tName, immatriculation: (db && db.immatriculation) || '',
          driverName: (db && db.driverName) || '', odometerKm: odoInfo.odo, odoSource: odoInfo.source,
          lastVidangeKm: lv ? Math.round(lv.odometer) : 0, lastVidangeDate: lv ? lv.date : null,
          nextDueKm: vStat ? vStat.nextKm : 0, kmUntilNext: vStat ? vStat.kmUntilNext : 0,
          isAlert: Boolean(vStat && vStat.alert), isOverdue: Boolean(vStat && (vStat.isOverdue || vStat.kmUntilNext < 0)),
          gpsStatus: isGpsAbsent ? 'absent' : (isGpsCut ? 'cut' : 'online'),
          hoursSinceSignal: hoursSinceSignal < 900 ? hoursSinceSignal : null,
          lat: live ? parseFloat(live.lat) : (db ? parseFloat(db.lat) : NaN),
          lng: live ? parseFloat(live.lng) : (db ? parseFloat(db.lng) : NaN),
          cfg, anchorKm
        });
      }

      const auditMap = new Map(fleetAudit.map((a) => [a.deviceId, a]));
      const openSessionsToValidate = [];
      const processedOpenIds = new Set();
      let deepScannedCount = 0, deepRecoveredVisits = 0, totalPointsAnalyzed = 0;

      if (deepGpsScan && maintZones.length && typeof fetchGpsHistoryWindow === 'function') {
        const targets = fleetAudit.filter((a) => {
          if (filter && filter !== 'all' && filter !== 'alert') return a.deviceId === filter;
          if (filter === 'alert') return a.isAlert || a.isOverdue;
          return true;
        });

        if (onProgress) onProgress({ done: 0, total: targets.length, currentTruck: 'Démarrage…', totalPointsAnalyzed: 0, visitsFound: allVisits.length, openFound: 0 });

        await runPool(targets, 2, async (cand) => {
          if (isCancelled && isCancelled()) return;
          const openList = openMaintByDev.get(cand.deviceId) || [];
          let fetchStart = startMs;
          openList.forEach((m) => {
            const em = m.date ? new Date(m.date).getTime() : 0;
            if (em && em < fetchStart) fetchStart = Math.max(em - 3600000, now - 35 * 86400000);
          });

          const pts = await fetchChunkedHistory(cand.deviceId, fetchStart, endMs, cand.cfg);
          deepScannedCount++;
          totalPointsAnalyzed += pts.length;

          const found = detectVisitsFromPoints(pts, maintZones, graceM, minStay, cand.odometerKm, now);
          const existingList = visitsByDev.get(cand.deviceId) || [];

          // Enrich pre-existing ZoneEvents with exact day odometer while pts is in hand
          existingList.forEach((ev) => {
            if (!ev.odometerOnDay && pts.length) {
              const od = pickOdometerOnDay(pts, ev.entryTime, cand.odometerKm);
              ev.odometerOnDay = od.odo;
              ev.odoSource = od.source;
            }
          });

          found.forEach((fv) => {
            const matchExisting = existingList.find((ev) => Math.abs(ev.entryTime - fv.entryTime) <= 3 * 3600000);
            if (matchExisting) {
              if (!matchExisting.exitTime && fv.exitTime) matchExisting.exitTime = fv.exitTime;
              if (!matchExisting.odometerOnDay && fv.odometerOnDay) {
                matchExisting.odometerOnDay = fv.odometerOnDay;
                matchExisting.odoSource = fv.odoSource;
              }
              matchExisting.durationMinutes = Math.max(matchExisting.durationMinutes || 0, fv.durationMinutes);
            } else {
              const row = { deviceId: cand.deviceId, truckName: cand.truckName, ...fv };
              allVisits.push(row);
              existingList.push(row);
              visitsByDev.set(cand.deviceId, existingList);
              deepRecoveredVisits++;
            }
          });

          // Immediately evaluate any open Maintenance session for this truck, then let pts be GC'd!
          openList.forEach((m) => {
            const mid = String(m._id);
            if (processedOpenIds.has(mid)) return;
            processedOpenIds.add(mid);
            const ev = evaluateOpenMaintWithPts(m, pts, cand, maintZones, graceM, now);
            if (ev) openSessionsToValidate.push(ev);
          });

          if (onProgress) {
            onProgress({
              done: deepScannedCount,
              total: targets.length,
              currentTruck: cand.truckName,
              totalPointsAnalyzed,
              visitsFound: allVisits.length,
              openFound: openSessionsToValidate.length
            });
          }
        }, isCancelled);
      }

      // Layer 3: Evaluate any remaining open sessions not covered above (fetching 1 truck at a time, zero RAM hoarding)
      for (const m of openMaintDocs) {
        if (isCancelled && isCancelled()) break;
        const mid = String(m._id);
        if (processedOpenIds.has(mid)) continue;
        processedOpenIds.add(mid);
        const tid = String(m.deviceId || '');
        if (!tid) continue;
        const audit = auditMap.get(tid) || {};
        const entryMs = m.date ? new Date(m.date).getTime() : 0;
        let pts = [];
        if (entryMs && typeof fetchGpsHistoryWindow === 'function') {
          pts = await fetchChunkedHistory(tid, Math.max(entryMs - 3600000, now - 35 * 86400000), now, audit.cfg);
          totalPointsAnalyzed += pts.length;
        }
        const ev = evaluateOpenMaintWithPts(m, pts, audit, maintZones, graceM, now);
        if (ev) openSessionsToValidate.push(ev);
      }

      // Layer 4: Enrich all discovered workshop visits with exact day km & day-adapted vidange classification!
      const results = [];
      let autoCreatedCount = 0;

      for (const v of allVisits) {
        const audit = auditMap.get(v.deviceId) || {};
        if (filter && filter !== 'all' && filter !== 'alert' && filter !== v.deviceId) continue;
        if (filter === 'alert' && !audit.isAlert && !audit.isOverdue) continue;

        const dayOdoInfo = v.odometerOnDay > 0
          ? { odo: v.odometerOnDay, source: v.odoSource || 'gps-exact' }
          : { odo: Math.round(audit.odometerKm || 0), source: audit.odometerKm ? 'live-fallback' : 'none' };

        const matched = existingMaint.find((m) => {
          if (String(m.deviceId) !== v.deviceId && m.truckName !== v.truckName) return false;
          return Math.abs(new Date(m.date).getTime() - v.entryTime) <= 48 * 3600000;
        });

        // Evaluate vidange status AT THAT DAY'S ODOMETER (not today's inflated km!)
        const vStatAtDay = audit.cfg ? calculateVidangeStatus(dayOdoInfo.odo, audit.cfg, audit.anchorKm) : { alert: false };
        const detectedType = (matched && matched.type)
          ? matched.type
          : ((vStatAtDay.alert || vStatAtDay.isOverdue || audit.isAlert || audit.isOverdue) ? 'Vidange' : 'Plaquettes de Frein');
        const displayOdo = (matched && Number(matched.odometer) > 0) ? Math.round(Number(matched.odometer)) : dayOdoInfo.odo;

        let isRecorded = !!matched;
        if (autoCreate && !isRecorded && v.durationMinutes >= minStay && v.exitTime) {
          try {
            await Maintenance.create({
              truckName: v.truckName, deviceId: v.deviceId, type: detectedType,
              location: v.zoneName, odometer: displayOdo,
              date: new Date(v.entryTime), exitDate: new Date(v.exitTime),
              status: 'termine', isAuto: true, verified: true,
              note: `Récupéré par Deep Scan GPS (${v.source}, km du jour: ${displayOdo})`
            });
            if (/vidange/i.test(detectedType) && reconcileVidangeOverrideForDevice) {
              await reconcileVidangeOverrideForDevice(v.deviceId, true);
            }
            isRecorded = true;
            autoCreatedCount++;
          } catch (_) {}
        }

        results.push({
          ...v,
          odometerKm: displayOdo,
          odoSource: dayOdoInfo.source,
          lastVidangeKm: audit.lastVidangeKm || 0,
          detectedType,
          isRecorded,
          vidangeStatus: {
            isAlert: !!(vStatAtDay.alert || audit.isAlert),
            isOverdue: !!(vStatAtDay.isOverdue || audit.isOverdue),
            kmUntilNext: audit.kmUntilNext,
            nextDueKm: audit.nextDueKm
          }
        });
      }

      // Build missedTrucks audit
      for (const a of fleetAudit) {
        const visits = visitsByDev.get(a.deviceId) || [];
        a.visitCount = visits.length;
        const issues = [];
        if (a.gpsStatus === 'absent') issues.push('Absent du flux GPS');
        else if (a.gpsStatus === 'cut') issues.push(`Coupure GPS (${a.hoursSinceSignal}h)`);
        if (a.odometerKm <= 0) issues.push('Odomètre GPS = 0');
        if ((a.isAlert || a.isOverdue) && !visits.length) issues.push('Échéance dépassée/alerte sans passage atelier détecté');
        a.issues = issues;
        if (issues.length) missedTrucks.push(a);
      }

      results.sort((a, b) => (a.isRecorded !== b.isRecorded ? (a.isRecorded ? 1 : -1) : b.entryTime - a.entryTime));
      openSessionsToValidate.sort((a, b) => (a.hasExited !== b.hasExited ? (a.hasExited ? -1 : 1) : b.entryTime - a.entryTime));
      missedTrucks.sort((a, b) => (a.kmUntilNext || 0) - (b.kmUntilNext || 0));

      return {
        success: true,
        period: { from, to },
        deepScannedCount,
        totalPointsAnalyzed,
        deepRecoveredVisits,
        autoCreatedCount,
        cancelled: Boolean(isCancelled && isCancelled()),
        stats: {
          totalTrucksAudited: fleetAudit.length,
          totalVisits: results.length,
          unrecordedVisits: results.filter((r) => !r.isRecorded).length,
          openSessionsCount: openSessionsToValidate.length,
          exitedOpenSessions: openSessionsToValidate.filter((x) => x.hasExited).length,
          recoveredByDeepScan: deepRecoveredVisits,
          missedTrucksCount: missedTrucks.length,
          gpsOfflineCount: fleetAudit.filter((a) => a.gpsStatus !== 'online').length
        },
        openSessionsToValidate,
        results,
        missedTrucks,
        fleetAudit: fleetAudit.map(({ cfg, anchorKm, ...rest }) => rest)
      };
  }

  // POST /api/vidange/deep-scan/start — Non-blocking background scan (NEVER hits Render 502 timeout!)
  app.post('/api/vidange/deep-scan/start', checkAccess, (req, res) => {
    pruneOldScanJobs();
    const jobId = 'ds_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const job = {
      id: jobId,
      status: 'running',
      cancelled: false,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      progress: { done: 0, total: 0, currentTruck: 'Préparation…', totalPointsAnalyzed: 0, visitsFound: 0, openFound: 0 },
      data: null,
      error: null
    };
    deepScanJobs.set(jobId, job);

    executeDeepScan(
      req.body || {},
      (p) => { job.progress = p; job.updatedAt = Date.now(); },
      () => job.cancelled
    ).then((data) => {
      job.data = data;
      job.status = job.cancelled ? 'cancelled' : 'done';
      job.updatedAt = Date.now();
    }).catch((err) => {
      job.error = err.message || 'Erreur Deep Scan';
      job.status = 'error';
      job.updatedAt = Date.now();
    });

    res.json({ success: true, jobId });
  });

  app.get('/api/vidange/deep-scan/status/:jobId', checkAccess, (req, res) => {
    const job = deepScanJobs.get(String(req.params.jobId || ''));
    if (!job) return res.status(404).json({ error: 'Session de scan introuvable ou expirée.' });
    const p = job.progress || {};
    const pct = p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
    res.json({
      success: true,
      jobId: job.id,
      status: job.status,
      elapsedSec: Math.round((Date.now() - job.startedAt) / 1000),
      progress: { ...p, pct },
      data: (job.status === 'done' || job.status === 'cancelled') ? job.data : null,
      error: job.error
    });
  });

  app.post('/api/vidange/deep-scan/cancel/:jobId', checkAccess, (req, res) => {
    const job = deepScanJobs.get(String(req.params.jobId || ''));
    if (job) { job.cancelled = true; job.updatedAt = Date.now(); }
    res.json({ success: true });
  });

  // POST /api/vidange/deep-scan — Direct endpoint (kept for single-truck / API calls)
  app.post('/api/vidange/deep-scan', checkAccess, async (req, res) => {
    try {
      const data = await executeDeepScan(req.body || {}, null, null);
      res.json(data);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/vidange/close-and-validate — Close open Maintenance/ZoneEvent sessions with exact day km!
  app.post('/api/vidange/close-and-validate', checkAccess, async (req, res) => {
    try {
      const items = Array.isArray(req.body && req.body.items) ? req.body.items : [req.body];
      let closedCount = 0;
      const errors = [];

      for (const it of items) {
        if (!it || !it.maintenanceId) continue;
        try {
          const doc = await Maintenance.findById(it.maintenanceId);
          if (!doc) continue;
          const exitDate = it.exitTime ? new Date(it.exitTime) : new Date();
          const entryMs = doc.date ? new Date(doc.date).getTime() : exitDate.getTime();
          const durMin = Math.max(15, Math.round((exitDate.getTime() - entryMs) / 60000));
          const finalOdo = Math.round(Number(it.odometer) || Number(doc.odometer) || 0);

          doc.exitDate = exitDate;
          doc.status = 'termine';
          doc.verified = true;
          if (it.type) doc.type = String(it.type);
          if (finalOdo > 0) doc.odometer = finalOdo;
          doc.note = `${doc.note ? doc.note + ' | ' : ''}Clôturé via Scan GPS (${Math.floor(durMin / 60)}h${durMin % 60}m, ${finalOdo} km)`;
          await doc.save();

          // Close any matching open ZoneEvent and Truck zone state
          await ZoneEvent.updateMany(
            { deviceId: String(doc.deviceId), zoneName: doc.location, $or: [{ exitTime: null }, { exitTime: { $exists: false } }] },
            { $set: { exitTime: exitDate.getTime(), durationMinutes: durMin } }
          ).catch(() => {});
          await Truck.findOneAndUpdate(
            { deviceId: String(doc.deviceId), logId: String(doc._id) },
            { $set: { zone: null, entryTime: null, hasLogged: false, logId: null } }
          ).catch(() => {});

          if (/vidange/i.test(String(doc.type || '')) && reconcileVidangeOverrideForDevice) {
            await reconcileVidangeOverrideForDevice(String(doc.deviceId), true);
          }
          closedCount++;
        } catch (err) { errors.push({ id: it.maintenanceId, error: err.message }); }
      }
      res.json({ success: true, closedCount, errors });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // POST /api/vidange/batch-register-visits — Register multiple discovered GPS visits in 1 click (0 errors!)
  app.post('/api/vidange/batch-register-visits', checkAccess, async (req, res) => {
    try {
      const items = Array.isArray(req.body && req.body.items) ? req.body.items : [];
      let createdCount = 0;
      const errors = [];
      for (const it of items) {
        try {
          const devId = String(it.deviceId || '').trim();
          if (!devId) continue;
          const entryMs = Number(it.entryTime) || Date.now();
          const exitMs = it.exitTime ? Number(it.exitTime) : (entryMs + (Number(it.durationMinutes) || 60) * 60000);
          const type = String(it.type || it.detectedType || 'Vidange');
          const odo = Math.round(Number(it.odometer) || Number(it.odometerKm) || 0);
          const dbT = await Truck.findOne({ deviceId: devId }).lean();
          const tName = it.truckName || (dbT && dbT.truckName) || devId;

          // Prevent duplicates within +/- 24h for same truck & type
          const existing = await Maintenance.findOne({
            deviceId: devId, type,
            date: { $gte: new Date(entryMs - 24 * 3600000), $lte: new Date(entryMs + 24 * 3600000) },
            status: { $nin: ['annule', 'annulé', 'cancelled'] }
          });
          if (existing) continue;

          await Maintenance.create({
            deviceId: devId, truckName: tName, type,
            location: String(it.zoneName || 'Atelier'),
            odometer: odo, date: new Date(entryMs), exitDate: new Date(exitMs),
            immatriculation: (dbT && dbT.immatriculation) || '',
            chassisNumber: (dbT && dbT.chassisNumber) || '',
            status: 'termine', isAuto: true, verified: true,
            note: `Validé Scan GPS (${it.source || 'deep-track'}, km du jour: ${odo})`
          });

          // Also persist recovered ZoneEvent if missing so Zone history is complete!
          const existingZe = await ZoneEvent.findOne({
            deviceId: devId, zoneName: String(it.zoneName || 'Atelier'),
            entryTime: { $gte: entryMs - 3 * 3600000, $lte: entryMs + 3 * 3600000 }
          });
          if (!existingZe) {
            await ZoneEvent.create({
              deviceId: devId, truckName: tName, zoneName: String(it.zoneName || 'Atelier'),
              zoneType: 'maintenance', entryTime: entryMs, exitTime: exitMs,
              durationMinutes: Math.max(1, Math.round((exitMs - entryMs) / 60000))
            }).catch(() => {});
          }

          if (/vidange/i.test(type) && reconcileVidangeOverrideForDevice) {
            await reconcileVidangeOverrideForDevice(devId, true);
          }
          createdCount++;
        } catch (err) { errors.push({ truck: it.truckName, error: err.message }); }
      }
      res.json({ success: true, createdCount, errors });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // POST /api/vidange/batch-declare — Fast Bulk Manual Vidange Declaration
  app.post('/api/vidange/batch-declare', checkAccess, async (req, res) => {
    try {
      const items = Array.isArray(req.body && req.body.items) ? req.body.items : [];
      if (!items.length) return res.status(400).json({ error: 'Aucune vidange à enregistrer.' });
      const created = [], failed = [];
      for (const it of items) {
        try {
          const devId = String(it.deviceId || '').trim();
          const km = Math.round(Number(it.odometer) || 0);
          if (!devId || km <= 0) { failed.push({ deviceId: devId, error: 'km invalide' }); continue; }
          const dbT = await Truck.findOne({ deviceId: devId }).lean();
          const tName = it.truckName || (dbT && dbT.truckName) || devId;
          const dtStr = it.date || new Date().toISOString().slice(0, 10);
          const entryDate = new Date(dtStr.length === 10 ? (dtStr + 'T12:00:00') : dtStr);
          const doc = await Maintenance.create({
            deviceId: devId, truckName: tName, type: 'Vidange', odometer: km,
            date: isNaN(entryDate.getTime()) ? new Date() : entryDate,
            exitDate: new Date((isNaN(entryDate.getTime()) ? Date.now() : entryDate.getTime()) + 3600000),
            location: String(it.location || 'Atelier').trim(),
            cost: Math.max(0, Number(it.cost) || 0), technician: String(it.technician || '').trim(),
            note: String(it.note || 'Déclaration groupée (Lot Manuel)').trim(),
            immatriculation: (dbT && dbT.immatriculation) || '', chassisNumber: (dbT && dbT.chassisNumber) || '',
            status: 'termine', isAuto: false, verified: true
          });
          if (reconcileVidangeOverrideForDevice) await reconcileVidangeOverrideForDevice(devId, true);
          created.push({ id: doc._id, deviceId: devId, truckName: tName, odometer: km });
        } catch (err) { failed.push({ deviceId: it.deviceId, error: err.message }); }
      }
      res.json({ success: true, createdCount: created.length, failedCount: failed.length, created, failed });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // POST /api/vidange/quick-odo-override
  app.post('/api/vidange/quick-odo-override', checkAccess, async (req, res) => {
    try {
      const { deviceId, truckName, odometer } = req.body || {};
      const km = Math.round(Number(odometer) || 0);
      if (!deviceId || km <= 0) return res.status(400).json({ error: 'Camion et compteur km (> 0) requis.' });
      await Truck.findOneAndUpdate(
        { deviceId: String(deviceId) },
        { $set: { deviceId: String(deviceId), ...(truckName ? { truckName: String(truckName) } : {}), odometer: km, manualOdometer: km, manualOdometerAt: new Date() } },
        { upsert: true, new: true }
      );
      res.json({ success: true, deviceId: String(deviceId), odometer: km });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // GET /api/vidange/export-excel
  app.get('/api/vidange/export-excel', checkAccess, async (req, res) => {
    try {
      const dbTrucks = await Truck.find({ deviceId: { $nin: [null, '', 'undefined', 'null'] } }).lean();
      const liveArr = (typeof getLiveTrucksSnapshot === 'function') ? (await getLiveTrucksSnapshot()) : [];
      const liveMap = new Map();
      (Array.isArray(liveArr) ? liveArr : []).forEach((t) => { const id = String(t.imei || t.id || t.deviceId || ''); if (id) liveMap.set(id, t); });
      const dbMap = new Map(dbTrucks.map((d) => [String(d.deviceId), d]));
      const allIds = Array.from(new Set([...liveMap.keys(), ...dbMap.keys()]));
      const allVid = await Maintenance.find({ type: /vidange/i, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).sort({ date: -1 }).lean();
      const lastByDev = new Map();
      allVid.forEach((v) => { const id = String(v.deviceId || ''); if (id && Number(v.odometer) > 0 && (!lastByDev.has(id) || Number(v.odometer) > Number(lastByDev.get(id).odometer))) lastByDev.set(id, v); });

      const wb = new ExcelJS.Workbook(); wb.creator = 'Douroub FleetOS';
      const styleHdr = (row, color) => { row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }; row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } }; row.alignment = { vertical: 'middle', horizontal: 'center' }; row.height = 24; };
      const wsPlan = wb.addWorksheet('Planification Vidanges');
      wsPlan.columns = [
        { header: 'Camion', key: 'name', width: 16 }, { header: 'Immatriculation', key: 'imm', width: 18 },
        { header: 'Chauffeur', key: 'drv', width: 20 }, { header: 'Statut GPS', key: 'gps', width: 14 },
        { header: 'Compteur (km)', key: 'odo', width: 16 }, { header: 'Dernière (km)', key: 'lastKm', width: 16 },
        { header: 'Date Dernière', key: 'lastDate', width: 16 }, { header: 'Prochaine (km)', key: 'nextKm', width: 16 },
        { header: 'Écart (km)', key: 'rem', width: 14 }, { header: 'Statut', key: 'status', width: 14 }
      ];
      styleHdr(wsPlan.getRow(1), 'FFD97706');
      const wsUrg = wb.addWorksheet('Urgences & Retards'); wsUrg.columns = wsPlan.columns; styleHdr(wsUrg.getRow(1), 'FFDC2626');

      const rows = allIds.map((id) => {
        const live = liveMap.get(id), db = dbMap.get(id);
        const odoInfo = resolveLiveOdo(live, db), cfg = buildRuleCfg(id), lv = lastByDev.get(id);
        const st = calculateVidangeStatus(odoInfo.odo, cfg, lv ? lv.odometer : null);
        const rem = st ? st.kmUntilNext : 0;
        const status = rem < 0 ? 'EN RETARD' : (st && st.alert ? 'ALERTE' : (rem <= 2500 ? 'PROCHAINE' : 'CONFORME'));
        return { name: (live && live.name) || (db && db.truckName) || id, imm: (db && db.immatriculation) || '', drv: (db && db.driverName) || '', gps: live ? (live.isGpsCut ? 'Coupure' : 'En ligne') : 'Absent', odo: odoInfo.odo, lastKm: lv ? Math.round(lv.odometer) : 0, lastDate: lv && lv.date ? new Date(lv.date).toLocaleDateString('fr-FR') : '—', nextKm: st ? st.nextKm : 0, rem, status };
      }).sort((a, b) => a.rem - b.rem);
      rows.forEach((r) => { wsPlan.addRow(r); if (r.status === 'EN RETARD' || r.status === 'ALERTE') wsUrg.addRow(r); });

      const wsHist = wb.addWorksheet('Historique Complet');
      wsHist.columns = [{ header: 'Date', key: 'date', width: 16 }, { header: 'Camion', key: 'truck', width: 16 }, { header: 'Km', key: 'km', width: 14 }, { header: 'Atelier', key: 'loc', width: 26 }, { header: 'Coût (DA)', key: 'cost', width: 14 }, { header: 'Note', key: 'note', width: 34 }];
      styleHdr(wsHist.getRow(1), 'FF0F172A');
      allVid.slice(0, 10000).forEach((v) => wsHist.addRow({ date: v.date ? new Date(v.date).toLocaleDateString('fr-FR') : '', truck: v.truckName || v.deviceId, km: Math.round(v.odometer || 0), loc: v.location || '', cost: Number(v.cost) || 0, note: v.note || '' }));

      const buf = await wb.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="Rapport_Vidanges_Flotte_${new Date().toISOString().slice(0, 10)}.xlsx"`);
      res.send(Buffer.from(buf));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}

module.exports = { registerRoutes };
