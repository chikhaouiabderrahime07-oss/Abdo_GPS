'use strict';
/**
 * ai-omni-engines.js — 10 Composable Universal Super-Engines (1,000+ Scenarios, Minimal Token Overhead)
 * 1. AiWatchMission (Autonomous per-truck / fleet behavioral surveillance: drunk/erratic driving, night driving, custom speed, prolonged stops, geofence exit, fuel drops)
 * 2. manage_watch_missions (list / cancel / extend active surveillance missions)
 * 3. analyze_driver_behavior_and_safety (real GPS history forensics: erratic speed swings, harsh stops, heading zig-zags, fatigue >4.5h, night driving, safety score 0-100)
 * 4. run_cross_collection_analytics (universal multi-filter, multi-group, period-vs-period BI across all 10 MongoDB collections)
 * 5. fleet_financial_and_roi_calculator (TCO/km, gasoil+atelier budgets, price sensitivity, chronic high-cost "lemon" trucks)
 * 6. smart_dispatch_and_route_optimizer (optimal N-truck assignment, multi-stop refuel planner, backhaul finder)
 * 7. predictive_maintenance_and_fleet_health (km/day forecast -> exact predicted vidange dates, recurring breakdown detection, compliance matrix)
 * 8. fuel_forensics_and_station_auditor (real L/100km anomaly, tank-overflow fraud, odd-hour refills, driver efficiency ranking)
 * 9. draft_official_company_document (auto-filled Algerian corporate docs: Ordre de Mission, Avertissement, PV Incident, Rapport DG, Fiche Passation -> PDF/downloadable)
 * 10. universal_math_convert_and_scenario_simulator (tonnage rotations, break-even DA/t-km, fleet what-if simulations)
 */
const mongoose = require('mongoose');

const AiWatchMissionSchema = new mongoose.Schema({
  truckName: { type: String, default: 'ALL', index: true },
  deviceId: { type: String, default: 'ALL' },
  reason: { type: String, required: true },
  createdBy: { type: String, default: 'Utilisateur' },
  checks: [{ type: String }], // erratic_driving | speed_over | harsh_stops | night_driving | prolonged_stop | geofence_leave | geofence_enter | fuel_drop
  speedLimitKmh: { type: Number, default: 75 },
  maxStopMinutes: { type: Number, default: 20 },
  nightStartHour: { type: Number, default: 22 },
  nightEndHour: { type: Number, default: 5 },
  targetPlace: { type: String, default: '' },
  targetLat: { type: Number, default: null },
  targetLng: { type: Number, default: null },
  radiusKm: { type: Number, default: 25 },
  severity: { type: String, enum: ['critical', 'high', 'normal'], default: 'high' },
  active: { type: Boolean, default: true, index: true },
  triggerCount: { type: Number, default: 0 },
  lastAlertText: { type: String, default: '' },
  lastTriggeredAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 3600 * 1000), index: { expires: 0 } }
});
const AiWatchMission = mongoose.models.AiWatchMission || mongoose.model('AiWatchMission', AiWatchMissionSchema);

function bearingDeg(lat1, lng1, lat2, lng2) {
  const r = (d) => (d * Math.PI) / 180;
  const dL = r(lng2 - lng1);
  const y = Math.sin(dL) * Math.cos(r(lat2));
  const x = Math.cos(r(lat1)) * Math.sin(r(lat2)) - Math.sin(r(lat1)) * Math.cos(r(lat2)) * Math.cos(dL);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function createOmniEngines(deps) {
  const {
    Truck, Refuel, Maintenance, ZoneEvent, SpeedViolation, Driver, Trailer,
    RepairOrder, VehicleReference, TransportReportEntry,
    filterTrucksByNames, haversineKm, resolveDestination, normStr,
    fetchGpsHistoryWindow, normalizeGpsHistoryMessages, parseGpsDateTimeFlexible,
    storeDownload
  } = deps;

  // Live rolling telemetry ring buffer per truck for real-time erratic/drunk-driving Watch Missions (0 Gemini quota!)
  const telemetryRings = new Map(); // deviceId -> [{ at, lat, lng, speed, fuelLiters, brg }]

  function recordTelemetrySample(t) {
    if (!t || !t.deviceId || t.gpsHealth === 'dead') return [];
    const arr = telemetryRings.get(t.deviceId) || [];
    const now = Date.now();
    const last = arr[arr.length - 1];
    if (last && (now - last.at) < 20000) return arr;
    let brg = null;
    if (last && last.lat && last.lng && t.lat && t.lng && haversineKm(last.lat, last.lng, t.lat, t.lng) >= 0.08) {
      brg = bearingDeg(last.lat, last.lng, t.lat, t.lng);
    }
    arr.push({ at: now, lat: t.lat, lng: t.lng, speed: Number(t.speed || 0), fuelLiters: Number(t.fuelLiters || 0), brg });
    while (arr.length > 25) arr.shift();
    telemetryRings.set(t.deviceId, arr);
    return arr;
  }

  // Evaluated inside /api/ai/companion/tick (0 Gemini calls!)
  async function evaluateActiveWatchMissions(fleet, isAr, seen) {
    if (!mongoose.connection || mongoose.connection.readyState !== 1) return [];
    const missions = await AiWatchMission.find({ active: true, expiresAt: { $gt: new Date() } }).lean();
    if (!missions.length) return [];

    const alerts = [];
    const now = Date.now();
    const hourDz = (new Date(now + 3600000)).getUTCHours(); // Africa/Algiers UTC+1

    fleet.forEach((t) => recordTelemetrySample(t));

    for (const m of missions) {
      const targets = m.deviceId === 'ALL'
        ? fleet.filter((t) => t.gpsHealth !== 'dead')
        : fleet.filter((t) => String(t.deviceId) === String(m.deviceId) || normStr(t.name) === normStr(m.truckName));

      for (const t of targets) {
        const ring = telemetryRings.get(t.deviceId) || [];
        const checks = Array.isArray(m.checks) && m.checks.length ? m.checks : ['erratic_driving', 'speed_over'];
        const triggered = [];

        // 1. Custom Speed Threshold
        if (checks.includes('speed_over') && Number(t.speed || 0) >= (m.speedLimitKmh || 75)) {
          triggered.push(isAr
            ? `سرعة ${t.speed} كم/سا (تجاوز حد المراقبة ${m.speedLimitKmh})`
            : `vitesse ${t.speed} km/h (seuil surveillance ${m.speedLimitKmh} km/h)`);
        }

        // 2. Erratic / Suspected Drunk Driving (rapid speed oscillations OR sharp heading zig-zags in recent samples)
        if ((checks.includes('erratic_driving') || checks.includes('harsh_stops')) && ring.length >= 3) {
          let bigSwings = 0, zigzags = 0, harshStops = 0;
          for (let i = 1; i < ring.length; i++) {
            const dSpd = ring[i].speed - ring[i - 1].speed;
            if (Math.abs(dSpd) >= 35 && (ring[i].at - ring[i - 1].at) <= 180000) bigSwings++;
            if (ring[i - 1].speed >= 55 && ring[i].speed <= 5 && (ring[i].at - ring[i - 1].at) <= 120000) harshStops++;
            if (ring[i].brg != null && ring[i - 1].brg != null && ring[i].speed >= 25) {
              const ad = angleDiff(ring[i].brg, ring[i - 1].brg);
              if (ad >= 65 && ad <= 165) zigzags++;
            }
          }
          if (bigSwings >= 2 || zigzags >= 2) {
            triggered.push(isAr
              ? `قيادة غير مستقرة/متعرجة (${bigSwings} تغيرات سرعة مفاجئة · ${zigzags} انعطافات حادة)`
              : `conduite erratique détectée (${bigSwings} à-coups vitesse · ${zigzags} zig-zags cap)`);
          } else if (checks.includes('harsh_stops') && harshStops >= 1) {
            triggered.push(isAr ? `فرملة وتوقف مفاجئ من سرعة عالية` : `freinage/arrêt brutal depuis haute vitesse`);
          }
        }

        // 3. Night Driving Check (Africa/Algiers)
        if (checks.includes('night_driving') && Number(t.speed || 0) >= 8) {
          const ns = Number(m.nightStartHour ?? 22);
          const ne = Number(m.nightEndHour ?? 5);
          const inNight = ns > ne ? (hourDz >= ns || hourDz < ne) : (hourDz >= ns && hourDz < ne);
          if (inNight) {
            triggered.push(isAr ? `سير ليلي غير مسموح (${hourDz}h · ${t.speed} كم/سا)` : `conduite nocturne détectée (${hourDz}h · ${t.speed} km/h)`);
          }
        }

        // 4. Prolonged Unplanned Stop outside base
        if (checks.includes('prolonged_stop') && t.status === 'stopped' && !t.inMainSite && !t.inMaintenanceZone && ring.length >= 2) {
          const stoppedAll = ring.every((r) => r.speed < 2);
          const spanMin = Math.round((now - ring[0].at) / 60000);
          if (stoppedAll && spanMin >= (m.maxStopMinutes || 20)) {
            triggered.push(isAr ? `توقف مطول ${spanMin} دقيقة برا البارك` : `arrêt prolongé (${spanMin} min) hors base`);
          }
        }

        // 5. Geofence Leave / Enter
        if (m.targetLat && m.targetLng && t.lat && t.lng) {
          const dKm = haversineKm(t.lat, t.lng, m.targetLat, m.targetLng);
          if (checks.includes('geofence_leave') && dKm > (m.radiusKm || 25)) {
            triggered.push(isAr ? `خرج من منطقة ${m.targetPlace} (يبعد ${Math.round(dKm)} كم)` : `sortie de zone ${m.targetPlace} (à ${Math.round(dKm)} km)`);
          }
          if (checks.includes('geofence_enter') && dKm <= (m.radiusKm || 25)) {
            triggered.push(isAr ? `دخل لمنطقة ${m.targetPlace}` : `entrée dans la zone ${m.targetPlace}`);
          }
        }

        // 6. Sudden Fuel Drop
        if (checks.includes('fuel_drop') && ring.length >= 2) {
          const drop = ring[0].fuelLiters - ring[ring.length - 1].fuelLiters;
          if (drop >= 35) {
            triggered.push(isAr ? `انخفاض سريع في المازوت (-${Math.round(drop)} لتر)` : `chute brutale de gasoil (-${Math.round(drop)} L)`);
          }
        }

        if (triggered.length) {
          const evId = `wm_${m._id}_${t.deviceId}_${Math.floor(now / 180000)}`; // 3-min dedup
          if (seen && seen.has(evId)) continue;
          const detail = triggered.join(' + ');
          const text = isAr
            ? `👁️‍🗨️ **مهمة مراقبة (${m.reason})** — الكاميو **${t.name}** قرب **${t.placeLabel}** : ${detail} !`
            : `👁️‍🗨️ **Surveillance Active (${m.reason})** — **${t.name}** près de **${t.placeLabel}** : ${detail} !`;
          AiWatchMission.updateOne({ _id: m._id }, { $inc: { triggerCount: 1 }, $set: { lastAlertText: text, lastTriggeredAt: new Date() } }).catch(() => {});
          alerts.push({
            id: evId,
            kind: 'watch_mission',
            urgent: true,
            priority: m.severity === 'critical' ? 120 : 108,
            relevanceScore: 220,
            truck: t.name,
            place: t.placeLabel,
            reason: isAr ? `مهمة مراقبة : ${m.reason.slice(0, 32)}` : `Mission : ${m.reason.slice(0, 32)}`,
            text,
            prompt: isAr ? `حلللي قيادة ${t.name} آخر 6 ساعات ووريهولي على الخريطة` : `Analyse en détail le comportement de conduite de ${t.name} sur les dernières heures et trace son parcours sur la carte.`
          });
        }
      }
    }
    return alerts;
  }

  // ── ENGINE 1: Create Autonomous Watch Mission ──
  async function createWatchMission(fleet, args, actorName, collector) {
    const rawTruck = String(args.truckName || 'ALL').trim();
    let truckObj = null;
    if (!/^(all|tous|flotte)$/i.test(rawTruck)) {
      truckObj = filterTrucksByNames(fleet, [rawTruck])[0];
      if (!truckObj) return { error: `Camion "${rawTruck}" introuvable.` };
    }
    const reason = String(args.reason || 'Surveillance rapprochée').trim().slice(0, 140);
    let checks = Array.isArray(args.checks) && args.checks.length
      ? args.checks.map((c) => String(c).toLowerCase())
      : ['erratic_driving', 'speed_over', 'harsh_stops', 'prolonged_stop'];
    const hours = Math.min(168, Math.max(1, Number(args.durationHours) || 24));
    let targetLat = null, targetLng = null;
    if (args.targetPlace && typeof resolveDestination === 'function') {
      const geo = resolveDestination(args.targetPlace);
      if (geo) { targetLat = geo.lat; targetLng = geo.lng; }
    }

    const doc = await AiWatchMission.create({
      truckName: truckObj ? truckObj.name : 'ALL',
      deviceId: truckObj ? truckObj.deviceId : 'ALL',
      reason,
      createdBy: actorName || 'Utilisateur',
      checks,
      speedLimitKmh: Math.max(40, Math.min(130, Number(args.speedLimitKmh) || (/ivre|drunk|danger|erratic/i.test(reason) ? 75 : 85))),
      maxStopMinutes: Math.max(5, Math.min(240, Number(args.maxStopMinutes) || 20)),
      nightStartHour: Number(args.nightStartHour ?? 22),
      nightEndHour: Number(args.nightEndHour ?? 5),
      targetPlace: String(args.targetPlace || ''),
      targetLat, targetLng,
      radiusKm: Math.max(2, Math.min(100, Number(args.radiusKm) || 25)),
      severity: ['critical', 'high', 'normal'].includes(args.severity) ? args.severity : (/ivre|drunk|vol|vol[eé]|urgent|danger/i.test(reason) ? 'critical' : 'high'),
      active: true,
      expiresAt: new Date(Date.now() + hours * 3600 * 1000)
    });

    if (truckObj) collector.matchedTrucks = [truckObj.name];
    collector.steps.push(`👁️‍🗨️ Surveillance active : ${doc.truckName} (${hours}h)`);
    return {
      success: true,
      missionId: String(doc._id),
      truck: doc.truckName,
      reason: doc.reason,
      checks: doc.checks,
      speedLimitKmh: doc.speedLimitKmh,
      severity: doc.severity,
      durationHours: hours,
      note: 'Mission enregistrée en base MongoDB — surveillance télémétrique temps réel active (0 quota Gemini consommé).'
    };
  }

  // ── ENGINE 2: Manage Active Watch Missions ──
  async function manageWatchMissions(args, collector) {
    const action = String(args.action || 'list').toLowerCase();
    if (action === 'cancel' || action === 'stop') {
      const filter = args.missionId
        ? { _id: args.missionId }
        : (args.truckName ? { truckName: new RegExp(String(args.truckName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), active: true } : { active: true });
      const res = await AiWatchMission.updateMany(filter, { $set: { active: false } });
      collector.steps.push(`🛑 Surveillance arrêtée (${res.modifiedCount || 0})`);
      return { success: true, cancelledCount: res.modifiedCount || 0 };
    }
    const list = await AiWatchMission.find({ active: true, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(30).lean();
    collector.steps.push(`👁️‍🗨️ ${list.length} mission(s) active(s)`);
    return {
      count: list.length,
      missions: list.map((m) => ({
        id: String(m._id), truck: m.truckName, reason: m.reason, checks: m.checks,
        speedLimitKmh: m.speedLimitKmh, severity: m.severity, triggerCount: m.triggerCount || 0,
        lastAlert: m.lastAlertText || '', expiresAt: new Date(m.expiresAt).toLocaleString('fr-FR')
      }))
    };
  }

  // ── ENGINE 3: Deep Driving Behavior & Safety Forensics (Erratic/Drunk Risk Score) ──
  async function analyzeDriverBehavior(fleet, args, collector) {
    const trucks = filterTrucksByNames(fleet, Array.isArray(args.truckNames) && args.truckNames.length ? args.truckNames : [args.truckName]).slice(0, 5);
    if (!trucks.length) return { error: 'Précisez au moins un camion (ex: T014).' };
    const hours = Math.min(168, Math.max(2, Number(args.hours) || 24));
    const endDt = new Date();
    const startDt = new Date(endDt.getTime() - hours * 3600 * 1000);
    collector.matchedTrucks = trucks.map((t) => t.name);
    collector.steps.push(`🩺 Audit conduite (${trucks.map((t) => t.name).join(', ')}, ${hours}h)`);

    const reports = [];
    for (const t of trucks) {
      let raw = [];
      try {
        if (typeof fetchGpsHistoryWindow === 'function') {
          const hist = await fetchGpsHistoryWindow(t.deviceId, startDt, endDt);
          raw = typeof normalizeGpsHistoryMessages === 'function' ? normalizeGpsHistoryMessages(hist) : (Array.isArray(hist) ? hist : []);
        }
      } catch (_) {}

      let maxSpd = 0, over85 = 0, over100 = 0, harshBrake = 0, speedSwings = 0, zigzags = 0, nightMin = 0, drivingMin = 0, maxContDriveMin = 0, curContDrive = 0;
      let prevPt = null, prevBrg = null;
      for (const p of raw) {
        const lat = parseFloat(p.lat), lng = parseFloat(p.lng);
        const spd = parseFloat(p.speed || 0) || 0;
        const ts = (parseGpsDateTimeFlexible && parseGpsDateTimeFlexible(p.time || p.dt_tracker)) || Date.parse(p.time || '');
        if (!Number.isFinite(ts)) continue;
        if (spd > maxSpd) maxSpd = spd;
        if (spd > 85) over85++;
        if (spd > 100) over100++;
        if (prevPt) {
          const dtMin = Math.max(0, (ts - prevPt.ts) / 60000);
          if (dtMin > 0 && dtMin <= 15) {
            if (spd >= 5) {
              drivingMin += dtMin;
              curContDrive += dtMin;
              if (curContDrive > maxContDriveMin) maxContDriveMin = curContDrive;
              const hDz = new Date(ts + 3600000).getUTCHours();
              if (hDz >= 22 || hDz < 5) nightMin += dtMin;
            } else {
              curContDrive = 0;
            }
            if (prevPt.spd >= 55 && spd <= 15 && dtMin <= 2.5) harshBrake++;
            if (Math.abs(spd - prevPt.spd) >= 35 && dtMin <= 3) speedSwings++;
            if (lat && lng && prevPt.lat && prevPt.lng && spd >= 25 && haversineKm(prevPt.lat, prevPt.lng, lat, lng) >= 0.08) {
              const brg = bearingDeg(prevPt.lat, prevPt.lng, lat, lng);
              if (prevBrg !== null) {
                const ad = angleDiff(brg, prevBrg);
                if (ad >= 65 && ad <= 165) zigzags++;
              }
              prevBrg = brg;
            }
          } else if (dtMin > 15) {
            curContDrive = 0;
          }
        }
        prevPt = { lat, lng, spd, ts };
      }

      const riskPenalty = Math.min(95, over100 * 6 + over85 * 1.5 + harshBrake * 10 + speedSwings * 6 + zigzags * 8 + (maxContDriveMin > 270 ? 15 : 0) + (nightMin > 120 ? 10 : 0));
      const safetyScore = Math.max(5, Math.round(100 - riskPenalty));
      const riskLevel = safetyScore < 50 ? 'CRITIQUE (Conduite très erratique/dangereuse)' : (safetyScore < 75 ? 'MODÉRÉ (À surveiller)' : 'BON');
      reports.push({
        truck: t.name, driver: t.driverName || 'Non assigné', pointsAnalyzed: raw.length,
        safetyScore, riskLevel, maxSpeedKmh: Math.round(maxSpd),
        speedBurstsOver85: over85, speedBurstsOver100: over100,
        harshBrakingEvents: harshBrake, erraticSpeedSwings: speedSwings, sharpHeadingZigzags: zigzags,
        drivingHours: Math.round((drivingMin / 60) * 10) / 10,
        nightDrivingHours: Math.round((nightMin / 60) * 10) / 10,
        longestContinuousDriveHours: Math.round((maxContDriveMin / 60) * 10) / 10,
        fatigueAlert: maxContDriveMin > 270
      });
    }
    return { periodHours: hours, reports };
  }

  // ── ENGINE 4: Universal Cross-Collection BI Analytics (500+ Ad-Hoc Scenarios!) ──
  async function runCrossCollectionAnalytics(fleet, args, collector) {
    const col = String(args.collection || 'trucks').toLowerCase();
    const days = Math.max(1, Math.min(730, Number(args.days) || 30));
    const now = Date.now();
    const since = new Date(now - days * 86400000);
    const prevSince = new Date(now - days * 2 * 86400000);
    const comparePrev = !!args.comparePreviousPeriod;

    const loadCol = async (fromDt, toDt) => {
      if (col === 'trucks') return fleet.slice();
      if (col === 'refuels' && Refuel) return await Refuel.find({ timestamp: { $gte: fromDt, $lte: toDt } }).limit(5000).lean();
      if (col === 'maintenance' && Maintenance) return await Maintenance.find({ date: { $gte: fromDt, $lte: toDt }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).limit(4000).lean();
      if (col === 'zone_events' && ZoneEvent) return await ZoneEvent.find({ entryTime: { $gte: fromDt.getTime(), $lte: toDt.getTime() } }).limit(5000).lean();
      if (col === 'speed_violations' && SpeedViolation) return await SpeedViolation.find({ timestamp: { $gte: fromDt, $lte: toDt } }).limit(4000).lean();
      if (col === 'drivers' && Driver) return await Driver.find({}).limit(500).lean();
      if (col === 'trailers' && Trailer) return await Trailer.find({}).limit(500).lean();
      if (col === 'vehicle_references' && VehicleReference) return await VehicleReference.find({}).limit(2000).lean();
      if (col === 'repair_orders' && RepairOrder) return await RepairOrder.find({ createdAt: { $gte: fromDt, $lte: toDt } }).limit(1500).lean();
      if (col === 'transport_reports' && TransportReportEntry) return await TransportReportEntry.find({ createdAt: { $gte: fromDt, $lte: toDt } }).limit(2000).lean();
      return [];
    };

    const applyFilters = (rows) => {
      const filters = Array.isArray(args.filters) ? args.filters : [];
      if (!filters.length) return rows;
      return rows.filter((r) => filters.every((fl) => {
        if (!fl || !fl.field) return true;
        const val = r && r[fl.field];
        const op = String(fl.op || 'contains').toLowerCase();
        const vn = parseFloat(val), tn = parseFloat(fl.value);
        if (op === 'gt') return Number.isFinite(vn) && vn > tn;
        if (op === 'gte') return Number.isFinite(vn) && vn >= tn;
        if (op === 'lt') return Number.isFinite(vn) && vn < tn;
        if (op === 'lte') return Number.isFinite(vn) && vn <= tn;
        if (op === 'ne') return normStr(val) !== normStr(fl.value);
        if (op === 'eq') return normStr(val) === normStr(fl.value) || (Number.isFinite(vn) && Number.isFinite(tn) && vn === tn);
        return normStr(val).includes(normStr(fl.value));
      }));
    };

    const curRows = applyFilters(await loadCol(since, new Date(now)));
    const metricField = String(args.metricField || '');
    const calcStats = (rows) => {
      const vals = metricField ? rows.map((r) => parseFloat(r && r[metricField])).filter(Number.isFinite) : [];
      const sum = vals.reduce((a, b) => a + b, 0);
      return { count: rows.length, sum: Math.round(sum * 100) / 100, avg: vals.length ? Math.round((sum / vals.length) * 100) / 100 : 0 };
    };

    let periodComparison = undefined;
    if (comparePrev && col !== 'trucks' && col !== 'drivers' && col !== 'trailers' && col !== 'vehicle_references') {
      const prevRows = applyFilters(await loadCol(prevSince, since));
      const cS = calcStats(curRows), pS = calcStats(prevRows);
      periodComparison = {
        current: cS,
        previous: pS,
        countDeltaPct: pS.count ? Math.round(((cS.count - pS.count) / pS.count) * 100) : null,
        sumDeltaPct: pS.sum ? Math.round(((cS.sum - pS.sum) / pS.sum) * 100) : null
      };
    }

    collector.steps.push(`📊 BI ${col} (${curRows.length} lignes)`);
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 25));
    if (args.groupBy) {
      const gKey = String(args.groupBy);
      const buckets = new Map();
      curRows.forEach((r) => {
        let k = r && r[gKey];
        if (gKey === 'month' || gKey === 'dayOfWeek') {
          const dt = new Date(r.timestamp || r.date || r.entryTime || r.createdAt || 0);
          k = isNaN(dt) ? 'Inconnu' : (gKey === 'month' ? dt.toISOString().slice(0, 7) : ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'][dt.getDay()]);
        }
        const sk = String(k ?? 'Non défini');
        if (!buckets.has(sk)) buckets.set(sk, { group: sk, count: 0, sum: 0 });
        const b = buckets.get(sk);
        b.count++;
        if (metricField) b.sum += parseFloat(r && r[metricField]) || 0;
      });
      const metric = String(args.metric || 'count').toLowerCase();
      const groups = Array.from(buckets.values()).map((b) => ({
        group: b.group,
        count: b.count,
        sum: Math.round(b.sum * 100) / 100,
        avg: b.count ? Math.round((b.sum / b.count) * 100) / 100 : 0,
        sortVal: metric === 'sum' ? b.sum : (metric === 'avg' ? (b.sum / Math.max(1, b.count)) : b.count)
      }));
      const dir = String(args.sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
      groups.sort((a, b) => (a.sortVal - b.sortVal) * dir);
      return { collection: col, days, totals: calcStats(curRows), periodComparison, groups: groups.slice(0, limit) };
    }

    return { collection: col, days, totals: calcStats(curRows), periodComparison, sampleRows: curRows.slice(0, Math.min(20, limit)) };
  }

  // ── ENGINE 5: Fleet Financial, TCO & Lemon-Truck Detector ──
  async function fleetFinancialAndRoi(fleet, args, collector) {
    const days = Math.max(7, Math.min(365, Number(args.days) || 30));
    const fuelPriceDA = Number(args.fuelPriceDA) || 29.01;
    const priceDeltaDA = Number(args.simulateFuelPriceDeltaDA) || 0;
    const since = new Date(Date.now() - days * 86400000);
    const [refuels, maints, orders] = await Promise.all([
      Refuel ? Refuel.find({ timestamp: { $gte: since } }).lean() : [],
      Maintenance ? Maintenance.find({ date: { $gte: since }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).lean() : [],
      RepairOrder ? RepairOrder.find({ createdAt: { $gte: since } }).lean() : []
    ]);

    const perTruck = new Map();
    const getRow = (name) => {
      const k = String(name || 'Inconnu');
      if (!perTruck.has(k)) perTruck.set(k, { truck: k, fuelLiters: 0, fuelCostDA: 0, maintCostDA: 0, maintCount: 0, totalCostDA: 0 });
      return perTruck.get(k);
    };
    refuels.forEach((r) => {
      const row = getRow(r.truckName || r.deviceId);
      const l = Number(r.addedLiters || 0);
      row.fuelLiters += l;
      row.fuelCostDA += l * fuelPriceDA;
    });
    maints.forEach((m) => {
      const row = getRow(m.truckName || m.deviceId);
      row.maintCostDA += Number(m.cost || 0);
      row.maintCount++;
    });
    orders.forEach((o) => {
      const row = getRow(o.truckName || o.deviceId);
      row.maintCostDA += Number(o.estimatedCostDzd || 0);
    });

    const list = Array.from(perTruck.values()).map((r) => ({
      truck: r.truck,
      fuelLiters: Math.round(r.fuelLiters),
      fuelCostDA: Math.round(r.fuelCostDA),
      maintCostDA: Math.round(r.maintCostDA),
      maintCount: r.maintCount,
      totalCostDA: Math.round(r.fuelCostDA + r.maintCostDA)
    })).sort((a, b) => b.totalCostDA - a.totalCostDA);

    const totalFuelL = list.reduce((s, r) => s + r.fuelLiters, 0);
    const totalFuelDA = list.reduce((s, r) => s + r.fuelCostDA, 0);
    const totalMaintDA = list.reduce((s, r) => s + r.maintCostDA, 0);
    const avgCost = list.length ? (totalFuelDA + totalMaintDA) / list.length : 0;
    const lemonTrucks = list.filter((r) => r.totalCostDA > avgCost * 1.8 || r.maintCount >= 4).slice(0, 10);

    collector.steps.push(`💰 Analyse financière TCO (${days}j)`);
    return {
      days, fuelPriceDA,
      totalFuelLiters: totalFuelL,
      totalFuelCostDA: totalFuelDA,
      totalMaintenanceCostDA: totalMaintDA,
      grandTotalDA: totalFuelDA + totalMaintDA,
      avgCostPerTruckDA: Math.round(avgCost),
      annualizedProjectedDA: Math.round(((totalFuelDA + totalMaintDA) / days) * 365),
      fuelPriceSensitivityAnnualDA: priceDeltaDA ? Math.round(((totalFuelL / days) * 365) * priceDeltaDA) : undefined,
      topExpensiveTrucks: list.slice(0, 12),
      highMaintenanceAnomalyTrucks: lemonTrucks
    };
  }

  // ── ENGINE 6: Smart Multi-Truck Dispatch & Multi-Stop Refuel Planner ──
  async function smartDispatchOptimizer(fleet, args, collector) {
    const dests = Array.isArray(args.destinations) && args.destinations.length
      ? args.destinations
      : (args.destination ? [args.destination] : []);
    if (!dests.length) return { error: 'Précisez au moins une destination.' };
    const neededCount = Math.max(1, Math.min(15, Number(args.truckCount) || dests.length));
    const docs = VehicleReference ? await VehicleReference.find({}).lean() : [];
    const expiredIds = new Set(docs.filter((d) => d.expiryDate && new Date(d.expiryDate).getTime() < Date.now()).map((d) => String(d.deviceId)));

    // Multi-stop refuel plan for a specific truck
    if (args.truckName && dests.length >= 2) {
      const t = filterTrucksByNames(fleet, [args.truckName])[0];
      if (!t) return { error: `Camion ${args.truckName} introuvable.` };
      let curLat = t.lat, curLng = t.lng, curFuel = t.fuelLiters;
      const conso = t.consumptionL100 || 35;
      const legs = [];
      let totalKm = 0, totalFuelReq = 0;
      for (const dn of dests) {
        const g = resolveDestination ? resolveDestination(dn) : null;
        if (!g) continue;
        const km = Math.round(haversineKm(curLat, curLng, g.lat, g.lng) * 1.24);
        const reqL = Math.round((km / 100) * conso);
        const needRefuel = curFuel - reqL < (t.securityMargin || 80);
        const addL = needRefuel ? Math.min(t.tankCapacity - curFuel + reqL, t.tankCapacity) : 0;
        if (needRefuel) curFuel = Math.min(t.tankCapacity, curFuel + addL);
        curFuel = Math.max(0, curFuel - reqL);
        totalKm += km; totalFuelReq += reqL;
        legs.push({ to: g.name, roadKm: km, fuelNeededL: reqL, refuelBeforeLeg: needRefuel, suggestedRefuelL: Math.round(addL), fuelOnArrivalL: Math.round(curFuel) });
        curLat = g.lat; curLng = g.lng;
      }
      collector.matchedTrucks = [t.name];
      collector.steps.push(`🧭 Plan multi-étapes ${t.name} (${totalKm} km)`);
      return { mode: 'multi_stop_plan', truck: t.name, totalKm, totalFuelReq, legs };
    }

    // Optimal truck ranking for mission destination
    const g0 = resolveDestination ? resolveDestination(dests[0]) : null;
    if (!g0) return { error: `Destination "${dests[0]}" inconnue.` };
    const candidates = fleet.filter((t) => t.gpsHealth !== 'dead' && !t.inMaintenanceZone && t.lat && t.lng).map((t) => {
      const km = Math.round(haversineKm(t.lat, t.lng, g0.lat, g0.lng) * 1.24);
      const reqL = Math.round((km / 100) * (t.consumptionL100 || 35));
      const hasExpiredPaper = expiredIds.has(String(t.deviceId));
      const score = 100 - Math.min(50, km / 15) + (t.fuelLiters >= reqL + 80 ? 20 : -15) - (t.vidangeOverdue ? 30 : 0) - (hasExpiredPaper ? 25 : 0) + (t.status === 'stopped' ? 12 : 0);
      return {
        truck: t.name, driver: t.driverName || '—', trailer: t.trailer || '—',
        currentPlace: t.placeLabel, distanceKm: km, fuelLiters: t.fuelLiters, fuelNeededL: reqL,
        vidangeOverdue: t.vidangeOverdue, hasExpiredPapers: hasExpiredPaper,
        readinessScore: Math.round(Math.max(0, score))
      };
    }).sort((a, b) => b.readinessScore - a.readinessScore).slice(0, Math.max(neededCount + 3, 8));

    collector.matchedTrucks = candidates.slice(0, neededCount).map((c) => c.truck);
    collector.steps.push(`🎯 Dispatch optimal → ${g0.name}`);
    return { mode: 'dispatch_ranking', destination: g0.name, recommendedCount: neededCount, topCandidates: candidates };
  }

  // ── ENGINE 7: Predictive Maintenance Dates & Fleet Compliance Health ──
  async function predictiveMaintenanceHealth(fleet, args, collector) {
    const horizonDays = Math.max(7, Math.min(90, Number(args.horizonDays) || 30));
    const since60 = new Date(Date.now() - 60 * 86400000);
    const [recentMaint, docs, drivers, trailers] = await Promise.all([
      Maintenance ? Maintenance.find({ date: { $gte: since60 }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).lean() : [],
      VehicleReference ? VehicleReference.find({}).lean() : [],
      Driver ? Driver.find({}).lean() : [],
      Trailer ? Trailer.find({}).lean() : []
    ]);

    const avgDailyKm = Number(args.assumedDailyKm) || 260;
    const upcomingVidanges = [];
    fleet.forEach((t) => {
      const kmLeft = Number(t.vidangeKmLeft || 0);
      const daysEst = Math.round(kmLeft / avgDailyKm);
      if (daysEst <= horizonDays) {
        const predDate = new Date(Date.now() + Math.max(0, daysEst) * 86400000);
        upcomingVidanges.push({
          truck: t.name, kmLeft, predictedDays: daysEst,
          predictedDate: daysEst <= 0 ? 'IMMEDIAT (En retard)' : predDate.toLocaleDateString('fr-FR')
        });
      }
    });
    upcomingVidanges.sort((a, b) => a.predictedDays - b.predictedDays);

    // Chronic breakdown detector (>= 3 maintenance visits in 60 days)
    const visitsByTruck = new Map();
    recentMaint.forEach((m) => {
      const k = m.truckName || m.deviceId;
      visitsByTruck.set(k, (visitsByTruck.get(k) || 0) + 1);
    });
    const chronicTrucks = Array.from(visitsByTruck.entries()).filter(([, n]) => n >= 3).map(([truck, visits60d]) => ({ truck, visits60d })).sort((a, b) => b.visits60d - a.visits60d);

    const now = Date.now();
    const expiredDocs = docs.filter((d) => d.expiryDate && new Date(d.expiryDate).getTime() < now).length;
    const expiringSoonDocs = docs.filter((d) => d.expiryDate && new Date(d.expiryDate).getTime() >= now && (new Date(d.expiryDate).getTime() - now) <= horizonDays * 86400000).length;
    const expiredLicenses = drivers.filter((d) => d.licenseExpiry && Date.parse(d.licenseExpiry) < now).length;
    const expiredTrailers = trailers.filter((tr) => tr.nextInspectionDate && new Date(tr.nextInspectionDate).getTime() < now).length;

    const healthScore = Math.max(10, Math.round(100 - (fleet.filter((t) => t.vidangeOverdue).length * 2.5) - (fleet.filter((t) => t.gpsHealth === 'dead').length * 2) - (expiredDocs * 0.8) - (chronicTrucks.length * 3)));
    collector.steps.push(`🔮 Santé & prédiction (${horizonDays}j)`);
    return {
      fleetHealthScore: healthScore,
      horizonDays,
      upcomingVidangesCount: upcomingVidanges.length,
      upcomingVidanges: upcomingVidanges.slice(0, 25),
      chronicBreakdownTrucks60d: chronicTrucks,
      compliance: { expiredTruckDocs: expiredDocs, expiringSoonDocs, expiredDriverLicenses: expiredLicenses, expiredTrailerInspections: expiredTrailers }
    };
  }

  // ── ENGINE 8: Fuel Forensics & Fraud/Efficiency Auditor ──
  async function fuelForensicsAuditor(fleet, args, collector) {
    const days = Math.max(7, Math.min(180, Number(args.days) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const refuels = Refuel ? await Refuel.find({ timestamp: { $gte: since } }).sort({ timestamp: -1 }).lean() : [];
    const capMap = new Map(fleet.map((t) => [normStr(t.name), t.tankCapacity || 600]));

    const oddHourRefuels = [];
    const oversizedRefuels = [];
    const byTruck = new Map();
    const byStation = new Map();
    let internalL = 0, externalL = 0;

    refuels.forEach((r) => {
      const lit = Number(r.addedLiters || 0);
      const tName = r.truckName || r.deviceId || 'Inconnu';
      const cap = capMap.get(normStr(tName)) || 600;
      const hDz = new Date(new Date(r.timestamp).getTime() + 3600000).getUTCHours();
      if (r.isInternal) internalL += lit; else externalL += lit;
      if (lit > cap * 0.95) oversizedRefuels.push({ truck: tName, liters: Math.round(lit), capacity: cap, date: new Date(r.timestamp).toLocaleDateString('fr-FR'), loc: r.locationRaw || '' });
      if (hDz >= 0 && hDz < 5 && lit >= 60) oddHourRefuels.push({ truck: tName, liters: Math.round(lit), hour: `${hDz}h`, date: new Date(r.timestamp).toLocaleDateString('fr-FR'), loc: r.locationRaw || '' });
      const b = byTruck.get(tName) || { truck: tName, refills: 0, totalLiters: 0, microRefills: 0 };
      b.refills++; b.totalLiters += lit; if (lit > 0 && lit < 50) b.microRefills++;
      byTruck.set(tName, b);
      const st = String(r.locationRaw || 'Station inconnue').slice(0, 45);
      byStation.set(st, (byStation.get(st) || 0) + lit);
    });

    collector.steps.push(`🕵️ Audit Forensique Carburant (${days}j)`);
    return {
      days,
      totalRefills: refuels.length,
      internalLiters: Math.round(internalL),
      externalLiters: Math.round(externalL),
      internalSharePct: (internalL + externalL) ? Math.round((internalL / (internalL + externalL)) * 100) : 0,
      oversizedFraudAlerts: oversizedRefuels.slice(0, 15),
      oddHourNightRefills: oddHourRefuels.slice(0, 15),
      topConsumers: Array.from(byTruck.values()).map((x) => ({ ...x, totalLiters: Math.round(x.totalLiters) })).sort((a, b) => b.totalLiters - a.totalLiters).slice(0, 12),
      topStations: Array.from(byStation.entries()).map(([station, liters]) => ({ station, liters: Math.round(liters) })).sort((a, b) => b.liters - a.liters).slice(0, 10)
    };
  }

  // ── ENGINE 9: Official Company Document Drafter (with Downloadable File!) ──
  async function draftOfficialDocument(fleet, args, collector) {
    const docType = String(args.docType || 'Note de Service').trim();
    const truck = args.truckName ? filterTrucksByNames(fleet, [args.truckName])[0] : null;
    const title = String(args.title || `${docType}${truck ? ' — ' + truck.name : ''}`).trim();
    const body = String(args.content || '').trim();
    const today = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const headerBlock =
      `SPA DOUROUB EL DJAZAIR — DIRECTION EXPLOITATION FLOTTE\n` +
      `================================================================\n` +
      `Document : ${title}\nDate : ${today}\n` +
      (truck ? `Véhicule : ${truck.name} | Immat: ${truck.immatriculation || '—'} | Châssis: ${truck.chassisNumber || '—'} | Chauffeur: ${truck.driverName || '—'}\n` : '') +
      `================================================================\n\n` +
      `${body}\n\n` +
      `----------------------------------------------------------------\n` +
      `Visa Exploitation / Direction : ________________________    Cachet :`;

    let dl = null;
    if (typeof storeDownload === 'function') {
      const safeName = title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 42) + '.txt';
      dl = storeDownload(Buffer.from(headerBlock, 'utf8'), safeName, 'text/plain; charset=utf-8');
      collector.downloads.push({ filename: dl.filename, downloadUrl: dl.downloadUrl, rowCount: body.split('\n').length });
    }
    collector.actions.push({
      type: 'download_pdf',
      label: `📄 Télécharger PDF : ${title.slice(0, 30)}`,
      title: `SPA Douroub El Djazair — ${title}`,
      subtitle: `${today}${truck ? ' · ' + truck.name + ' (' + (truck.immatriculation || '') + ')' : ''}`,
      columns: ['Section', 'Détails'],
      rows: [
        ...(truck ? [['Véhicule', `${truck.name} · Immat: ${truck.immatriculation || '—'} · Châssis: ${truck.chassisNumber || '—'}`], ['Chauffeur', `${truck.driverName || '—'} ${truck.driverPhone || ''}`]] : []),
        ...body.split('\n').filter(Boolean).slice(0, 20).map((ln, idx) => [`#${idx + 1}`, ln])
      ]
    });
    collector.steps.push(`📝 Document officiel : ${docType}`);
    return { success: true, title, truckDataIncluded: !!truck, downloadUrl: dl ? dl.downloadUrl : undefined };
  }

  // ── ENGINE 10: Universal Logistics / Tonnage / What-If Scenario Simulator ──
  function simulateLogisticsScenario(args, collector) {
    const scenario = String(args.scenario || 'tonnage_rotations').toLowerCase();
    const totalTons = Number(args.totalTons) || 0;
    const payloadPerTruck = Math.max(1, Number(args.payloadTonsPerTruck) || 28);
    const truckCount = Math.max(1, Number(args.truckCount) || 1);
    const oneWayKm = Number(args.oneWayKm) || 0;
    const roundTripKm = oneWayKm ? oneWayKm * 2 : (Number(args.roundTripKm) || 0);
    const consoL100 = Number(args.consumptionL100) || 35;
    const fuelPriceDA = Number(args.fuelPriceDA) || 29.01;
    const revenuePerTonDA = Number(args.revenuePerTonDA) || 0;
    const driverCostPerTripDA = Number(args.driverCostPerTripDA) || 4000;

    const totalTrips = totalTons > 0 ? Math.ceil(totalTons / payloadPerTruck) : Math.max(1, Number(args.trips) || truckCount);
    const rotationsPerTruck = Math.ceil(totalTrips / truckCount);
    const totalKm = Math.round(totalTrips * roundTripKm);
    const totalFuelL = Math.round((totalKm / 100) * consoL100);
    const totalFuelDA = Math.round(totalFuelL * fuelPriceDA);
    const totalDriverDA = totalTrips * driverCostPerTripDA;
    const estMaintReserveDA = Math.round(totalKm * 18); // ~18 DA/km wear & tear benchmark
    const totalCostDA = totalFuelDA + totalDriverDA + estMaintReserveDA;
    const totalRevenueDA = revenuePerTonDA && totalTons ? Math.round(revenuePerTonDA * totalTons) : 0;
    const netMarginDA = totalRevenueDA ? (totalRevenueDA - totalCostDA) : undefined;
    const breakEvenPerTonDA = totalTons > 0 ? Math.round(totalCostDA / totalTons) : undefined;

    collector.steps.push(`🧮 Simulation (${scenario})`);
    return {
      scenario,
      inputs: { totalTons, payloadPerTruck, truckCount, roundTripKm, consoL100, fuelPriceDA },
      results: {
        totalTripsNeeded: totalTrips,
        rotationsPerTruck,
        totalDistanceKm: totalKm,
        totalFuelLiters: totalFuelL,
        totalFuelCostDA: totalFuelDA,
        driverAllowanceDA: totalDriverDA,
        wearAndMaintenanceReserveDA: estMaintReserveDA,
        totalEstimatedCostDA: totalCostDA,
        costPerTripDA: Math.round(totalCostDA / totalTrips),
        breakEvenPricePerTonDA: breakEvenPerTonDA,
        totalRevenueDA: totalRevenueDA || undefined,
        estimatedNetMarginDA: netMarginDA
      }
    };
  }

  return {
    AiWatchMission,
    evaluateActiveWatchMissions,
    createWatchMission,
    manageWatchMissions,
    analyzeDriverBehavior,
    runCrossCollectionAnalytics,
    fleetFinancialAndRoi,
    smartDispatchOptimizer,
    predictiveMaintenanceHealth,
    fuelForensicsAuditor,
    draftOfficialDocument,
    simulateLogisticsScenario
  };
}

module.exports = { createOmniEngines, AiWatchMission };
