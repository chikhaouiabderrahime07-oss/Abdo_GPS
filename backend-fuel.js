'use strict';
/**
 * backend-fuel.js — Consolidated Fuel Episode Detector & Gasoil Reports / Drain Routes
 * Merged from: refuel-detector.js, gasoil-reports-routes.js
 */

// ─── SUBMODULE: refuel-detector.js ───────────────────────────────────────────────────
const _refuelDetectorMod = (() => {
/**
 * Refuel Detector v4 — "episode tracker"
 * ---------------------------------------------------------------------------
 * Drop-in engine for server.js: detectRefillsV4(points, options) -> events[]
 *
 * points : [{ time(ms), liters, speed, ign, lat, lng }]
 * events : same shape as the legacy detector
 *          { index, time, startTimeMs, endTimeMs, lat, lng, addedLiters, oldLevel,
 *            newLevel, speed, ign, confidence, durationMin, detectionMode }
 *
 * Principles (why the legacy detector missed refills):
 *  1. A refill is a RISE EPISODE (ramp or single step), not a stop segment. We no
 *     longer require one uninterrupted "speed <= 4" segment: GPS speed noise used to
 *     cut the stop in pieces so the rise was never seen as a whole.
 *  2. Motion is judged by displacement + fraction of moving samples, not by a
 *     single noisy speed value.
 *  3. Sleep gaps (tracker off while the tank is being filled) are first-class.
 *  4. Persistence never discards an event just because the series ends right
 *     after it (live data); it only lowers confidence.
 *  5. Sensor glitches (dip then recovery) and fuel slosh while driving are
 *     rejected explicitly instead of being mistaken for refills.
 *  6. Minimum is applied to the NET rise, default 50 L (below = ignored).
 */

const MIN = 60000;

function num(v, d) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
}

function median(arr) {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function haversine(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return 0;
  const R = 6371000, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Clean + sort + despike. Returns points with .L (robust liters). */
function prepare(points, maxLevel) {
  const raw = (Array.isArray(points) ? points : []).map((p, index) => {
    if (!p) return null;
    const time = num(p.time, NaN);
    const liters = num(p.liters !== undefined ? p.liters : (p.fuel !== undefined ? p.fuel : (p.fuelLiters !== undefined ? p.fuelLiters : p.level)), NaN);
    if (!Number.isFinite(time) || !Number.isFinite(liters)) return null;
    if (Number.isFinite(maxLevel) && maxLevel > 0 && liters > maxLevel * 1.35) return null;
    return {
      index, time, liters: Math.max(0, liters),
      speed: num(p.speed, 0), ign: parseInt(p.ign, 10) || 0,
      lat: Number.isFinite(parseFloat(p.lat)) ? parseFloat(p.lat) : null,
      lng: Number.isFinite(parseFloat(p.lng)) ? parseFloat(p.lng) : null
    };
  }).filter(Boolean).sort((a, b) => a.time - b.time);

  // drop exact duplicate timestamps (keep last)
  const pts = [];
  raw.forEach((p) => {
    if (pts.length && pts[pts.length - 1].time === p.time) pts[pts.length - 1] = p; else pts.push(p);
  });

  // Hampel-style despike: median of 5 neighbours (time-bounded); a point is replaced only
  // if it deviates from the local median by more than 'spike' liters AND the neighbours agree.
  const spike = 12;
  for (let i = 0; i < pts.length; i += 1) {
    const nb = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(pts.length - 1, i + 2); k += 1) {
      if (Math.abs(pts[k].time - pts[i].time) <= 6 * MIN) nb.push(pts[k].liters);
    }
    const m = nb.length >= 3 ? median(nb) : pts[i].liters;
    pts[i].L = Math.abs(pts[i].liters - m) > spike ? m : pts[i].liters;
  }
  return pts;
}

/** Resolve engine options with safe defaults. */
function resolveOptions(options) {
  const o = options || {};
  const maxParsed = num(o.maxRealisticRefillLiters, NaN);
  return {
    minLiters: Math.max(1, num(o.minRefuelLiters, 50)),
    maxLiters: Number.isFinite(maxParsed) && maxParsed > 0 ? maxParsed : Number.POSITIVE_INFINITY,
    upStep: num(o.v4UpStep, 4),                       // first up-step that opens an episode (L)
    dipTol: num(o.v4DipTolerance, 6),                 // tolerated dip inside a ramp (L)
    maxGapMs: num(o.v4MaxGapMinutes, 12) * MIN,       // max hole between samples inside a ramp
    plateauMs: num(o.v4PlateauMinutes, 8) * MIN,      // no new peak for this long => ramp finished
    maxRiseMs: num(o.v4MaxRiseMinutes, 120) * MIN,    // a refill never lasts longer than this
    moveSpeed: num(o.v4MoveSpeed, 15),                // km/h above which a sample is "moving"
    maxMovingFrac: num(o.v4MaxMovingFraction, 0.5),
    spreadM: Math.max(150, num(o.maxStationarySpreadMeters, 650)),
    persistMs: num(o.v4PersistMinutes, 20) * MIN,
    persistRatio: num(o.v4PersistRatio, 0.6),
    sleepGapMaxMs: num(o.v4SleepGapMaxHours, 12) * 60 * MIN,
    dipLookbackMs: num(o.v4DipLookbackMinutes, 30) * MIN,
    dedupeMs: Math.max(10 * MIN, num(o.dedupeMinutes, 35) * MIN),
    dedupeDistM: num(o.dedupeDistanceMeters, 400),
    isStation: typeof o.isStation === 'function' ? o.isStation : null
  };
}

/** Max distance (m) of any sample of P[a..b] from the first geolocated sample. */
function spread(P, a, b) {
  let ref = null, max = 0;
  const step = Math.max(1, Math.floor((b - a + 1) / 40));
  for (let k = a; k <= b; k += step) {
    const p = P[k];
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    if (!ref) { ref = p; continue; }
    const d = haversine(ref.lat, ref.lng, p.lat, p.lng);
    if (d > max) max = d;
  }
  return max;
}

function movingFraction(P, a, b, moveSpeed) {
  let mv = 0, n = 0;
  for (let k = a; k <= b; k += 1) { n += 1; if (P[k].speed > moveSpeed) mv += 1; }
  return n ? mv / n : 0;
}

/**
 * What happens AFTER the rise?  Returns { state: 'held'|'tentative'|'lost', median }
 * 'tentative' = series ends before we can judge (live data) -> kept, lower confidence.
 */
function persistence(P, fromIdx, o, base, rise) {
  const t0 = P[fromIdx].time;
  const post = [];
  for (let k = fromIdx + 1; k < P.length; k += 1) {
    if (P[k].time > t0 + o.persistMs) break;
    post.push(P[k].L);
  }
  if (post.length < 2) return { state: 'tentative', median: NaN };
  const med = median(post);
  return { state: med >= base + rise * o.persistRatio ? 'held' : 'lost', median: med };
}

/** True if a fast drop of fuel just before 'base' shows we are only seeing a sensor glitch recovering. */
function isDipRecovery(P, baseIdx, o, base, plateau, rise) {
  const tBase = P[baseIdx].time;
  let prevMax = -Infinity;
  for (let k = baseIdx - 1; k >= 0; k -= 1) {
    if (tBase - P[k].time > o.dipLookbackMs) break;
    if (P[k].L > prevMax) prevMax = P[k].L;
  }
  return prevMax - base >= rise * 0.7 && prevMax >= plateau - rise * 0.25;
}

/** Scan the series for upward RUNS (ramp or single step). */
function findEpisodes(P, o) {
  const out = [];
  const n = P.length;
  let i = 0;
  while (i < n - 1) {
    const dt = P[i + 1].time - P[i].time;
    if (dt > o.maxGapMs || P[i + 1].L - P[i].L < o.upStep) { i += 1; continue; }

    // a slow start may precede the first big step: walk back at most 3 flat/rising samples
    let baseIdx = i;
    for (let b = 0; b < 3 && baseIdx > 0; b += 1) {
      const prev = P[baseIdx - 1];
      if (P[baseIdx].time - prev.time > 3 * MIN || prev.L > P[baseIdx].L || prev.speed > o.moveSpeed) break;
      baseIdx -= 1;
    }
    const baseLevel = P[baseIdx].L;

    let peakIdx = i + 1, peak = P[i + 1].L, j = i + 2;
    while (j < n) {
      if (P[j].time - P[j - 1].time > o.maxGapMs) break;
      if (P[j].time - P[baseIdx].time > o.maxRiseMs) break;
      if (P[j].speed > 25) break; // truck is driving away: the fill is over
      if (P[j].L > peak + 2) { peak = P[j].L; peakIdx = j; }
      else if (P[j].time - P[peakIdx].time > o.plateauMs) break;
      else if (peak - P[j].L > Math.max(o.dipTol, 0.3 * (peak - baseLevel))) break;
      j += 1;
    }
    out.push({ baseIdx, peakIdx });
    i = Math.max(peakIdx, i + 1);
  }
  return out;
}

/** Plateau level reached after the peak (robust to a single high outlier). */
function plateauLevel(P, peakIdx) {
  const vals = [];
  for (let k = Math.max(0, peakIdx - 1); k < P.length && k <= peakIdx + 3; k += 1) {
    if (P[k].time - P[peakIdx].time > 10 * MIN) break;
    vals.push(P[k].L);
  }
  return median(vals);
}

/** Confidence from evidence (0..1) + flow-rate plausibility check. */
function scoreEvent(ev, o) {
  let c = 0.62;
  if (ev.stationary) c += 0.14;
  if (ev.persist === 'held') c += 0.12; else if (ev.persist === 'tentative') c -= 0.1;
  if (ev.ign === 0) c += 0.04;
  if (ev.addedLiters >= 100) c += 0.04;
  if (ev.nearStation) c += 0.1;
  if (Number.isFinite(ev.avgFlowLpm) && ev.avgFlowLpm >= 15 && ev.avgFlowLpm <= 160) c += 0.04;
  else if (Number.isFinite(ev.avgFlowLpm) && ev.avgFlowLpm > 260 && ev.detectionMode !== 'sleep-gap') c -= 0.08;
  return Math.max(0.3, Math.min(0.99, Math.round(c * 100) / 100));
}

function buildEvent(P, baseIdx, endIdx, base, plateau, mode, o, persist) {
  const a = P[baseIdx], b = P[endIdx];
  const lat = Number.isFinite(b.lat) ? b.lat : a.lat;
  const lng = Number.isFinite(b.lng) ? b.lng : a.lng;
  const sp = spread(P, baseIdx, endIdx);
  const durMin = Math.max(1, Math.round((b.time - a.time) / MIN));
  const added = Math.round(plateau - base);
  const avgFlowLpm = Math.round((added / durMin) * 10) / 10;
  const nearStation = !!(o.isStation && Number.isFinite(lat) && Number.isFinite(lng) && o.isStation(lat, lng));
  const ev = {
    index: b.index, time: b.time, startTimeMs: a.time, endTimeMs: b.time,
    lat, lng,
    addedLiters: added, oldLevel: Math.round(base), newLevel: Math.round(plateau),
    speed: b.speed, ign: b.ign,
    durationMin: durMin,
    avgFlowLpm,
    detectionMode: mode, stationary: sp <= o.spreadM,
    persist: persist.state,
    nearStation
  };
  ev.confidence = scoreEvent(ev, o);
  ev.qualityGrade = ev.confidence >= 0.85 ? 'high' : (ev.confidence >= 0.7 ? 'medium' : 'low');
  if (ev.confidence < 0.72) {
    ev.suspectReason = persist.state === 'tentative' ? 'Série courte (en cours)' : (avgFlowLpm > 260 ? 'Débit capteur atypique' : 'Confiance modérée');
  }
  if (persist.state === 'tentative') ev.tentative = true;
  delete ev.stationary; delete ev.persist;
  return ev;
}

/** Validate one rise (indexes into P); returns event or null. */
function evaluateRise(P, baseIdx, endIdx, base, plateau, mode, o) {
  const rise = plateau - base;
  if (!(rise >= o.minLiters && rise <= o.maxLiters)) return null;
  if (spread(P, baseIdx, endIdx) > o.spreadM) return null;
  if (movingFraction(P, baseIdx, endIdx, o.moveSpeed) > o.maxMovingFrac) return null;
  if (P[endIdx].speed > 30) return null;
  const per = persistence(P, endIdx, o, base, rise);
  if (per.state === 'lost') return null;
  if (isDipRecovery(P, baseIdx, o, base, plateau, rise)) return null;
  return buildEvent(P, baseIdx, endIdx, base, plateau, mode, o, per);
}

/** Rises hidden inside a sampling hole (tracker asleep while the tank was filled). */
function findGapEvents(P, o) {
  const out = [];
  for (let i = 0; i < P.length - 1; i += 1) {
    const dt = P[i + 1].time - P[i].time;
    if (dt <= o.maxGapMs || dt > o.sleepGapMaxMs) continue;
    if (P[i].speed > 15 || P[i + 1].speed > 15) continue;
    const before = [], after = [];
    for (let k = i; k >= 0 && before.length < 3 && P[i].time - P[k].time <= 10 * MIN; k -= 1) before.push(P[k].L);
    for (let k = i + 1; k < P.length && after.length < 3 && P[k].time - P[i + 1].time <= 10 * MIN; k += 1) after.push(P[k].L);
    const base = median(before), plateau = median(after);
    const ev = evaluateRise(P, i, i + 1, base, plateau, 'sleep-gap', o);
    if (ev) out.push(ev);
  }
  return out;
}

/** Merge events whose windows touch (same pump session, split by noise). */
function mergeEvents(events, o) {
  const sorted = events.filter(Boolean).sort((a, b) => a.time - b.time);
  const merged = [];
  sorted.forEach((cur) => {
    const prev = merged[merged.length - 1];
    if (prev) {
      const close = cur.startTimeMs <= prev.endTimeMs + o.dedupeMs;
      const dist = haversine(prev.lat, prev.lng, cur.lat, cur.lng);
      const near = !(Number.isFinite(prev.lat) && Number.isFinite(cur.lat)) || dist <= o.dedupeDistM * 2;
      if (close && near) {
        const oldLevel = Math.min(prev.oldLevel, cur.oldLevel);
        const newLevel = Math.max(prev.newLevel, cur.newLevel);
        merged[merged.length - 1] = {
          ...prev, ...cur,
          startTimeMs: Math.min(prev.startTimeMs, cur.startTimeMs),
          endTimeMs: Math.max(prev.endTimeMs, cur.endTimeMs),
          time: Math.max(prev.time, cur.time),
          oldLevel, newLevel, addedLiters: Math.round(newLevel - oldLevel),
          confidence: Math.max(prev.confidence, cur.confidence),
          durationMin: Math.max(1, Math.round((Math.max(prev.endTimeMs, cur.endTimeMs) - Math.min(prev.startTimeMs, cur.startTimeMs)) / MIN)),
          detectionMode: prev.detectionMode === cur.detectionMode ? prev.detectionMode : 'consolidated',
          tentative: !!(prev.tentative && cur.tentative)
        };
        if (!merged[merged.length - 1].tentative) delete merged[merged.length - 1].tentative;
        return;
      }
    }
    merged.push(cur);
  });
  return merged;
}

/**
 * Detect abnormal rapid fuel drops (suspected theft / leak / siphoning).
 * Stationary drop >= minDrainLiters OR rapid drop rate > 140 L/h that persists.
 */
function detectDrainsV4(points, options) {
  const o = resolveOptions(options);
  const minDrain = Math.max(20, num((options && options.minDrainLiters), 35));
  const P = prepare(points, Number.isFinite(o.maxLiters) ? o.maxLiters : null);
  if (P.length < 3) return [];

  const drains = [];
  let i = 0;
  while (i < P.length - 1) {
    const start = P[i];
    let lowIdx = i;
    let j = i + 1;
    while (j < P.length && P[j].time - start.time <= 45 * MIN) {
      if (P[j].L < P[lowIdx].L) lowIdx = j;
      if (P[j].L - P[lowIdx].L > 12) break;
      j += 1;
    }
    const drop = start.L - P[lowIdx].L;
    if (lowIdx > i && drop >= minDrain) {
      const durMin = Math.max(1, Math.round((P[lowIdx].time - start.time) / MIN));
      const sp = spread(P, i, lowIdx);
      const isStationary = sp <= o.spreadM && movingFraction(P, i, lowIdx, o.moveSpeed) <= 0.35;
      const rateLph = (drop / durMin) * 60;

      // Verify drop holds (not a transient sensor dip)
      const post = [];
      for (let k = lowIdx + 1; k < P.length && P[k].time - P[lowIdx].time <= 20 * MIN; k += 1) post.push(P[k].L);
      const held = post.length < 2 || median(post) <= start.L - drop * 0.65;

      if (held && (isStationary || rateLph > 140)) {
        const end = P[lowIdx];
        drains.push({
          time: end.time,
          startTimeMs: start.time,
          endTimeMs: end.time,
          lat: Number.isFinite(end.lat) ? end.lat : start.lat,
          lng: Number.isFinite(end.lng) ? end.lng : start.lng,
          drainedLiters: Math.round(drop),
          oldLevel: Math.round(start.L),
          newLevel: Math.round(end.L),
          durationMin: durMin,
          rateLph: Math.round(rateLph),
          stationary: isStationary,
          severity: drop >= 80 ? 'critical' : (drop >= 50 ? 'high' : 'medium'),
          confidence: isStationary ? 0.88 : 0.72
        });
        i = lowIdx + 1;
        continue;
      }
    }
    i += 1;
  }
  return drains;
}

/**
 * Main entry. Same signature/return shape as the legacy detectRefillEventsFromSeries.
 */
function detectRefillsV4(points, options) {
  const o = resolveOptions(options);
  const P = prepare(points, Number.isFinite(o.maxLiters) ? o.maxLiters : null);
  if (P.length < 2) return [];

  const events = [];
  findEpisodes(P, o).forEach((ep) => {
    const base = P[ep.baseIdx].L;
    const plateau = plateauLevel(P, ep.peakIdx);
    const jump = ep.peakIdx - ep.baseIdx <= 2;
    const ev = evaluateRise(P, ep.baseIdx, ep.peakIdx, base, plateau, jump ? 'step-jump' : 'ramp-episode', o);
    if (ev) events.push(ev);
  });
  findGapEvents(P, o).forEach((ev) => events.push(ev));

  return mergeEvents(events, o).filter((ev) => ev.addedLiters >= o.minLiters && ev.addedLiters <= o.maxLiters);
}

/** Unified fuel integrity analysis: refills + suspected drains + sensor health summary. */
function analyzeFuelSeriesV4(points, options) {
  const refills = detectRefillsV4(points, options);
  const drains = detectDrainsV4(points, options);
  const totalAdded = refills.reduce((s, r) => s + (r.addedLiters || 0), 0);
  const totalDrained = drains.reduce((s, d) => s + (d.drainedLiters || 0), 0);
  const avgConfidence = refills.length
    ? Math.round((refills.reduce((s, r) => s + (r.confidence || 0.75), 0) / refills.length) * 100) / 100
    : 1;
  return {
    refills,
    drains,
    summary: {
      refillCount: refills.length,
      drainCount: drains.length,
      totalAdded,
      totalDrained,
      avgConfidence
    }
  };
}

return { detectRefillsV4, detectDrainsV4, analyzeFuelSeriesV4, resolveOptions };
})();

// ─── SUBMODULE: gasoil-reports-routes.js ───────────────────────────────────────────────────
const _gasoilReportsMod = (() => {
/**
 * gasoil-reports-routes.js — Enhanced Gasoil Detection, Manual CRUD,
 * Fuel Drain/Theft GPS Scanner, Analytics & Multi-Sheet ExcelJS Report.
 */
const ExcelJS = require('exceljs');
const { detectDrainsV4, analyzeFuelSeriesV4 } = _refuelDetectorMod;

function registerRoutes(app, deps) {
  const {
    checkAccess, Refuel, Truck, getSettings, getTruckConfig,
    resolveLocationName, calculateDistance, fetchGpsHistoryWindow,
    parseGpsDateTimeFlexible, normalizeFuelLitersFromRaw
  } = deps;

  function isInternalLocation(lat, lng) {
    const locs = (getSettings && getSettings().customLocations) || [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return { internal: false, name: '' };
    for (const loc of locs) {
      const d = calculateDistance(lat, lng, loc.lat, loc.lng);
      if (d <= (loc.radius || 500)) {
        return { internal: true, name: loc.name || 'Site Interne', type: loc.type || 'other' };
      }
    }
    return { internal: false, name: '' };
  }

  // POST /api/refuels/manual — Add manual refuel record
  app.post('/api/refuels/manual', checkAccess, async (req, res) => {
    try {
      const { deviceId, truckName, addedLiters, oldLevel, newLevel, timestamp, locationName, lat, lng, note, pricePerLiter } = req.body || {};
      const liters = Math.round(parseFloat(addedLiters) || 0);
      if (!deviceId && !truckName) return res.status(400).json({ error: 'Camion requis.' });
      if (liters <= 0) return res.status(400).json({ error: 'Quantité (litres) invalide.' });

      let resolvedName = truckName || String(deviceId);
      if (deviceId && (!truckName || truckName === String(deviceId))) {
        const dbT = await Truck.findOne({ deviceId: String(deviceId) }).lean();
        if (dbT && dbT.truckName) resolvedName = dbT.truckName;
      }

      const oldL = Math.max(0, Math.round(parseFloat(oldLevel) || 0));
      const newL = Math.round(parseFloat(newLevel) || (oldL + liters));
      const ts = timestamp ? new Date(timestamp) : new Date();
      const doc = await Refuel.create({
        deviceId: String(deviceId || resolvedName),
        truckName: resolvedName,
        addedLiters: liters,
        oldLevel: oldL,
        newLevel: newL,
        lat: Number.isFinite(parseFloat(lat)) ? parseFloat(lat) : 0,
        lng: Number.isFinite(parseFloat(lng)) ? parseFloat(lng) : 0,
        locationName: String(locationName || 'Saisie Manuelle').trim(),
        timestamp: isNaN(ts.getTime()) ? new Date() : ts,
        source: 'manual',
        isAuto: false,
        verified: true,
        verifiedAt: new Date(),
        meta: {
          confidence: 1,
          qualityGrade: 'high',
          note: String(note || '').trim(),
          pricePerLiter: Number.isFinite(parseFloat(pricePerLiter)) ? parseFloat(pricePerLiter) : undefined
        }
      });
      res.json({ success: true, id: doc._id, refuel: doc });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // PUT /api/refuels/:id — Edit an existing refuel record
  app.put('/api/refuels/:id', checkAccess, async (req, res) => {
    try {
      const doc = await Refuel.findById(req.params.id);
      if (!doc) return res.status(404).json({ error: 'Remplissage introuvable.' });
      const { addedLiters, oldLevel, newLevel, timestamp, locationName, verified, note } = req.body || {};
      if (addedLiters !== undefined) doc.addedLiters = Math.max(1, Math.round(parseFloat(addedLiters) || doc.addedLiters));
      if (oldLevel !== undefined) doc.oldLevel = Math.max(0, Math.round(parseFloat(oldLevel) || 0));
      if (newLevel !== undefined) doc.newLevel = Math.max(0, Math.round(parseFloat(newLevel) || 0));
      if (timestamp) {
        const dt = new Date(timestamp);
        if (!isNaN(dt.getTime())) doc.timestamp = dt;
      }
      if (locationName !== undefined) doc.set('locationName', String(locationName));
      if (verified !== undefined) {
        doc.set('verified', !!verified);
        doc.set('verifiedAt', new Date());
      }
      if (note !== undefined) {
        const prevMeta = (doc.meta && typeof doc.meta === 'object') ? doc.meta : {};
        doc.set('meta', { ...prevMeta, note: String(note) });
      }
      await doc.save();
      res.json({ success: true, refuel: doc });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // DELETE /api/refuels/:id — Delete a refuel entry
  app.delete('/api/refuels/:id', checkAccess, async (req, res) => {
    try {
      const del = await Refuel.findByIdAndDelete(req.params.id);
      if (!del) return res.status(404).json({ error: 'Remplissage introuvable.' });
      res.json({ success: true, deletedId: req.params.id });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // GET /api/refuels/analytics — Aggregated gasoil intelligence
  app.get('/api/refuels/analytics', checkAccess, async (req, res) => {
    try {
      const { start, end, deviceId } = req.query || {};
      const query = {};
      const startMs = start ? parseGpsDateTimeFlexible(String(start)) : (Date.now() - 30 * 86400000);
      const endMs = end ? parseGpsDateTimeFlexible(String(end)) : Date.now();
      query.timestamp = { $gte: new Date(startMs), $lte: new Date(endMs) };
      if (deviceId) query.deviceId = String(deviceId);

      const docs = await Refuel.find(query).sort({ timestamp: -1 }).limit(30000).lean();
      const s = getSettings ? (getSettings() || {}) : {};
      const intPrice = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
      const extPrice = Number(s.naftalPricePerLiter || s.defaultNaftalPrice || 31);

      const byTruckMap = new Map();
      const dailyMap = new Map();
      const byLocationMap = new Map();
      const anomalies = [];

      let totalVolume = 0, totalCost = 0, internalVol = 0, externalVol = 0;
      let internalCount = 0, externalCount = 0, verifiedCount = 0, confSum = 0, confN = 0;

      for (const r of docs) {
        const liters = Math.round(parseFloat(r.addedLiters) || 0);
        if (liters <= 0) continue;
        const lat = parseFloat(r.lat) || 0;
        const lng = parseFloat(r.lng) || 0;
        const locCheck = isInternalLocation(lat, lng);
        const isInt = locCheck.internal;
        const locName = locCheck.name || r.locationName || (lat ? resolveLocationName(lat, lng) : 'Inconnu');
        const cost = Math.round(liters * (isInt ? intPrice : extPrice));
        const conf = Number.isFinite(parseFloat(r.meta && r.meta.confidence)) ? parseFloat(r.meta.confidence) : 0.85;
        const isManual = r.source === 'manual' || r.isAuto === false;

        totalVolume += liters;
        totalCost += cost;
        if (isInt) { internalVol += liters; internalCount += 1; } else { externalVol += liters; externalCount += 1; }
        if (r.verified || isManual) verifiedCount += 1;
        confSum += conf; confN += 1;

        const tKey = String(r.deviceId || r.truckName || 'unknown');
        if (!byTruckMap.has(tKey)) {
          byTruckMap.set(tKey, {
            deviceId: tKey, truckName: r.truckName || tKey,
            count: 0, totalLiters: 0, totalCost: 0, internalLiters: 0, externalLiters: 0,
            maxFill: 0, lowConfCount: 0, lastRefuelAt: r.timestamp
          });
        }
        const tb = byTruckMap.get(tKey);
        tb.count += 1;
        tb.totalLiters += liters;
        tb.totalCost += cost;
        if (isInt) tb.internalLiters += liters; else tb.externalLiters += liters;
        if (liters > tb.maxFill) tb.maxFill = liters;
        if (conf < 0.72 && !r.verified && !isManual) tb.lowConfCount += 1;

        const dayKey = r.timestamp ? new Date(r.timestamp).toISOString().slice(0, 10) : 'unknown';
        if (!dailyMap.has(dayKey)) dailyMap.set(dayKey, { date: dayKey, liters: 0, cost: 0, count: 0, internalLiters: 0, externalLiters: 0 });
        const db = dailyMap.get(dayKey);
        db.liters += liters; db.cost += cost; db.count += 1;
        if (isInt) db.internalLiters += liters; else db.externalLiters += liters;

        if (!byLocationMap.has(locName)) byLocationMap.set(locName, { location: locName, isInternal: isInt, count: 0, liters: 0, cost: 0 });
        const lb = byLocationMap.get(locName);
        lb.count += 1; lb.liters += liters; lb.cost += cost;

        const truckCfg = getTruckConfig ? getTruckConfig(tKey) : {};
        const cap = Number(truckCfg.fuelTankCapacity || 600);
        if ((conf < 0.72 && !r.verified && !isManual) || liters > cap * 1.08) {
          anomalies.push({
            id: r._id,
            truckName: r.truckName,
            deviceId: tKey,
            timestamp: r.timestamp,
            addedLiters: liters,
            confidence: Math.round(conf * 100),
            location: locName,
            reason: liters > cap * 1.08 ? `Dépasse capacité réservoir (${cap}L)` : 'Confiance capteur < 72%'
          });
        }
      }

      const byTruck = Array.from(byTruckMap.values())
        .map((t) => ({ ...t, avgFill: t.count ? Math.round(t.totalLiters / t.count) : 0 }))
        .sort((a, b) => b.totalLiters - a.totalLiters);
      const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      const byLocation = Array.from(byLocationMap.values()).sort((a, b) => b.liters - a.liters).slice(0, 20);

      res.json({
        success: true,
        summary: {
          totalRefuels: docs.length,
          totalVolume,
          totalCost,
          internalVolume: internalVol,
          externalVolume: externalVol,
          internalCount,
          externalCount,
          avgPerRefuel: docs.length ? Math.round(totalVolume / docs.length) : 0,
          avgConfidence: confN ? Math.round((confSum / confN) * 100) : 100,
          verifiedCount,
          unverifiedCount: Math.max(0, docs.length - verifiedCount),
          anomalyCount: anomalies.length,
          intPrice,
          extPrice
        },
        byTruck,
        daily,
        byLocation,
        anomalies: anomalies.slice(0, 100)
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/refuels/drains-scan — GPS Fuel Drain / Theft Scanner
  app.post('/api/refuels/drains-scan', checkAccess, async (req, res) => {
    try {
      const { deviceIds, start, end, minDrainLiters } = req.body || {};
      const startMs = start ? parseGpsDateTimeFlexible(String(start)) : (Date.now() - 7 * 86400000);
      const endMs = end ? parseGpsDateTimeFlexible(String(end)) : Date.now();
      const minDrain = Math.max(20, parseFloat(minDrainLiters) || 40);

      let targetTrucks = [];
      if (Array.isArray(deviceIds) && deviceIds.length) {
        const dbList = await Truck.find({ deviceId: { $in: deviceIds.map(String) } }, 'deviceId truckName').lean();
        const map = new Map(dbList.map((t) => [String(t.deviceId), t.truckName || String(t.deviceId)]));
        targetTrucks = deviceIds.slice(0, 30).map((id) => ({ deviceId: String(id), truckName: map.get(String(id)) || String(id) }));
      } else {
        targetTrucks = await Truck.find({ deviceId: { $nin: [null, '', 'undefined'] } }, 'deviceId truckName').limit(25).lean();
      }

      const findings = [];
      let scanned = 0;
      for (const t of targetTrucks) {
        try {
          const raw = await fetchGpsHistoryWindow(String(t.deviceId), startMs, endMs, 2);
          scanned += 1;
          const cfg = getTruckConfig ? getTruckConfig(String(t.deviceId)) : {};
          const pts = (Array.isArray(raw) ? raw : []).map((m) => {
            const tm = parseGpsDateTimeFlexible(m.dt_tracker || m.dt_server || m.time || m.timestamp);
            const fuel = typeof normalizeFuelLitersFromRaw === 'function'
              ? normalizeFuelLitersFromRaw(m, cfg)
              : parseFloat(m.fuel || m.fuelLiters || (m.params && m.params.io87) || NaN);
            return {
              time: tm,
              liters: fuel,
              speed: parseFloat(m.speed) || 0,
              ign: parseInt((m.params && (m.params.io239 ?? m.params.ignition)) || m.ign || 0, 10) || 0,
              lat: parseFloat(m.lat),
              lng: parseFloat(m.lng)
            };
          }).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.liters));

          const analysis = analyzeFuelSeriesV4(pts, { minDrainLiters: minDrain, maxRealisticRefillLiters: (cfg.fuelTankCapacity || 600) + 120 });
          analysis.drains.forEach((d) => {
            findings.push({
              deviceId: String(t.deviceId),
              truckName: t.truckName || String(t.deviceId),
              ...d,
              location: resolveLocationName ? resolveLocationName(d.lat, d.lng) : ''
            });
          });
        } catch (_) {}
      }

      findings.sort((a, b) => b.drainedLiters - a.drainedLiters);
      res.json({ success: true, scannedTrucks: scanned, drainCount: findings.length, drains: findings });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/refuels/export-excel — Multi-sheet professional ExcelJS report
  app.post('/api/refuels/export-excel', checkAccess, async (req, res) => {
    try {
      const { start, end, deviceId, truckSearch } = req.body || {};
      const query = {};
      if (start || end) {
        query.timestamp = {};
        if (start) query.timestamp.$gte = new Date(parseGpsDateTimeFlexible(String(start)));
        if (end) query.timestamp.$lte = new Date(parseGpsDateTimeFlexible(String(end)));
      }
      if (deviceId) query.deviceId = String(deviceId);
      if (truckSearch) query.truckName = new RegExp(String(truckSearch).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

      const docs = await Refuel.find(query).sort({ timestamp: -1 }).limit(25000).lean();
      const s = getSettings ? (getSettings() || {}) : {};
      const intPrice = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
      const extPrice = Number(s.naftalPricePerLiter || s.defaultNaftalPrice || 31);

      const wb = new ExcelJS.Workbook();
      wb.creator = 'Douroub FleetOS';
      wb.created = new Date();

      const styleHeader = (row, color = 'FF0F172A') => {
        row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
        row.alignment = { vertical: 'middle', horizontal: 'center' };
        row.height = 24;
      };

      // Sheet 1: Détail Remplissages
      const wsDet = wb.addWorksheet('Remplissages Détaillés');
      wsDet.columns = [
        { header: 'Date & Heure', key: 'date', width: 20 },
        { header: 'Camion', key: 'truck', width: 16 },
        { header: 'Ajouté (L)', key: 'added', width: 13 },
        { header: 'Avant (L)', key: 'oldL', width: 12 },
        { header: 'Après (L)', key: 'newL', width: 12 },
        { header: 'Type Lieu', key: 'type', width: 15 },
        { header: 'Lieu / Station', key: 'loc', width: 32 },
        { header: 'Coût Est. (DA)', key: 'cost', width: 15 },
        { header: 'Source', key: 'source', width: 18 },
        { header: 'Confiance (%)', key: 'conf', width: 14 },
        { header: 'Vérifié', key: 'ver', width: 12 }
      ];
      styleHeader(wsDet.getRow(1), 'FF0284C7');

      const truckAgg = new Map();
      const anomRows = [];
      let totVol = 0, totCost = 0, intVol = 0, extVol = 0;

      docs.forEach((r) => {
        const liters = Math.round(parseFloat(r.addedLiters) || 0);
        if (liters <= 0) return;
        const lat = parseFloat(r.lat) || 0;
        const lng = parseFloat(r.lng) || 0;
        const locCheck = isInternalLocation(lat, lng);
        const isInt = locCheck.internal;
        const locName = locCheck.name || r.locationName || (lat ? resolveLocationName(lat, lng) : 'Inconnu');
        const cost = Math.round(liters * (isInt ? intPrice : extPrice));
        const confPct = Math.round((Number.isFinite(parseFloat(r.meta && r.meta.confidence)) ? parseFloat(r.meta.confidence) : 0.85) * 100);
        totVol += liters; totCost += cost;
        if (isInt) intVol += liters; else extVol += liters;

        const row = {
          date: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
          truck: r.truckName || r.deviceId,
          added: liters,
          oldL: Math.round(r.oldLevel || 0),
          newL: Math.round(r.newLevel || 0),
          type: isInt ? 'Site Interne' : 'Station Externe',
          loc: locName,
          cost,
          source: r.source || (r.isAuto === false ? 'manual' : 'auto'),
          conf: confPct,
          ver: (r.verified || r.source === 'manual') ? 'OUI' : 'À vérifier'
        };
        wsDet.addRow(row);

        const k = row.truck;
        if (!truckAgg.has(k)) truckAgg.set(k, { truck: k, count: 0, vol: 0, intVol: 0, extVol: 0, cost: 0 });
        const a = truckAgg.get(k);
        a.count += 1; a.vol += liters; a.cost += cost;
        if (isInt) a.intVol += liters; else a.extVol += liters;

        if (confPct < 72 && !r.verified && r.source !== 'manual') anomRows.push(row);
      });

      // Sheet 2: Synthèse par Camion
      const wsTr = wb.addWorksheet('Bilan par Camion');
      wsTr.columns = [
        { header: 'Camion', key: 'truck', width: 18 },
        { header: 'Nb Pleins', key: 'count', width: 12 },
        { header: 'Volume Total (L)', key: 'vol', width: 18 },
        { header: 'Moy / Plein (L)', key: 'avg', width: 16 },
        { header: 'Site Interne (L)', key: 'intVol', width: 16 },
        { header: 'Station Externe (L)', key: 'extVol', width: 18 },
        { header: 'Coût Estimé (DA)', key: 'cost', width: 18 }
      ];
      styleHeader(wsTr.getRow(1), 'FF0F766E');
      Array.from(truckAgg.values()).sort((a, b) => b.vol - a.vol).forEach((t) => {
        wsTr.addRow({ ...t, avg: t.count ? Math.round(t.vol / t.count) : 0 });
      });

      // Sheet 3: Synthèse Exécutive
      const wsSum = wb.addWorksheet('Synthèse Globale');
      wsSum.columns = [{ header: 'Indicateur', key: 'k', width: 32 }, { header: 'Valeur', key: 'v', width: 24 }];
      styleHeader(wsSum.getRow(1), 'FF1E293B');
      wsSum.addRows([
        { k: 'Période analysée', v: `${start || 'Début'} → ${end || 'Aujourd\'hui'}` },
        { k: 'Nombre total de remplissages', v: docs.length },
        { k: 'Volume Total Gasoil (L)', v: totVol },
        { k: 'Volume Site Interne (L)', v: intVol },
        { k: 'Volume Station Externe / Naftal (L)', v: extVol },
        { k: 'Coût Total Estimé (DA)', v: totCost },
        { k: 'Anomalies / Confiance < 72%', v: anomRows.length }
      ]);

      // Sheet 4: Anomalies
      if (anomRows.length) {
        const wsAn = wb.addWorksheet('À Vérifier (Anomalies)');
        wsAn.columns = wsDet.columns;
        styleHeader(wsAn.getRow(1), 'FFD97706');
        anomRows.forEach((r) => wsAn.addRow(r));
      }

      const buf = await wb.xlsx.writeBuffer();
      const fname = `Rapport_Gasoil_Pro_${new Date().toISOString().slice(0, 10)}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.send(Buffer.from(buf));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

return { registerRoutes };
})();

module.exports = {
  detectRefillsV4: _refuelDetectorMod.detectRefillsV4,
  detectDrainsV4: _refuelDetectorMod.detectDrainsV4,
  analyzeFuelSeriesV4: _refuelDetectorMod.analyzeFuelSeriesV4,
  resolveOptions: _refuelDetectorMod.resolveOptions,
  registerRoutes: _gasoilReportsMod.registerRoutes
};
