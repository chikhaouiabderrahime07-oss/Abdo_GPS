'use strict';
/**
 * ai-companion-routes.js — Zero-Gemini-Quota Interest-Learning Fleet Companion & Road/Traffic Radar
 * - ZERO Gemini API calls, ZERO TTS calls (0% Gemini quota usage!)
 * - Learns from each user's chat interestProfile (topicScores, trackedTrucks, trackedPlaces, mutedTopics) + explicit notifPrefs
 * - Strict Relevance Gate: NEVER spams notifications for topics/trucks the user has no interest in!
 * - Detects: Live Speeding, Mapbox Driving-Traffic Congestion, Road Hazards (team/AI reported), Site/Park Entries, Critical Fuel, Weather (Open-Meteo), Dead GPS
 */
const mongoose = require('mongoose');

const MAPBOX_TOKEN = process.env.MAPBOX_TOKEN || 'pk.eyJ1IjoiZGVzdGVuaXoiLCJhIjoiY21qYWNsZ2RsMDJ1NjNmc2IwdW4xeXdlbCJ9.toA-GeOlzBEuEJHrXsZp-w';

const RoadHazardSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  severity: { type: String, enum: ['cut', 'works', 'accident', 'weather', 'checkpoint'], default: 'cut' },
  roadName: { type: String, default: '' },
  wilaya: { type: String, default: '' },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  radiusKm: { type: Number, default: 15 },
  reportedBy: { type: String, default: 'Équipe Douroub' },
  active: { type: Boolean, default: true, index: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 48 * 3600 * 1000), index: { expires: 0 } }
});
const RoadHazard = mongoose.models.RoadHazard || mongoose.model('RoadHazard', RoadHazardSchema);

function bearingDeg(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLon = toRad(lng2 - lng1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angleDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function createCompanion(deps) {
  const {
    checkAccess, doFetch, buildFleetDataset, haversineKm,
    resolvePlaceToCoords, ALGERIA_CITIES, normStr, auditSafety,
    evaluateWatchMissions
  } = deps;

  const weatherCache = new Map();
  const trafficCache = new Map();
  const prevTruckState = new Map();

  async function checkMapboxTrafficAhead(truck, heading) {
    if (!MAPBOX_TOKEN || !truck || !truck.lat || !truck.lng || !heading || !heading.lat || !heading.lng) return null;
    const key = `${truck.lat.toFixed(2)},${truck.lng.toFixed(2)}->${heading.city}`;
    const cached = trafficCache.get(key);
    if (cached && (Date.now() - cached.at) < 15 * 60000) return cached.jam;
    try {
      const frac = Math.min(1, 20 / Math.max(1, heading.distanceKm || 20));
      const tLat = truck.lat + (heading.lat - truck.lat) * frac;
      const tLng = truck.lng + (heading.lng - truck.lng) * frac;
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${truck.lng.toFixed(5)},${truck.lat.toFixed(5)};${tLng.toFixed(5)},${tLat.toFixed(5)}?annotations=congestion&overview=false&access_token=${encodeURIComponent(MAPBOX_TOKEN)}`;
      const r = await doFetch(url, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return null;
      const j = await r.json();
      const route = j && j.routes && j.routes[0];
      if (!route) return null;
      const dur = Number(route.duration || 0);
      const typ = Number(route.duration_typical || dur);
      const delayMin = Math.max(0, Math.round((dur - typ) / 60));
      const cong = (route.legs && route.legs[0] && route.legs[0].annotation && route.legs[0].annotation.congestion) || [];
      const severeN = cong.filter((c) => c === 'severe').length;
      const heavyN = cong.filter((c) => c === 'heavy').length;
      let jam = null;
      if (severeN >= 2 || delayMin >= 10) jam = { level: 'severe', delayMin: Math.max(delayMin, 10), city: heading.city };
      else if (heavyN >= 4 || delayMin >= 6) jam = { level: 'heavy', delayMin: Math.max(delayMin, 6), city: heading.city };
      trafficCache.set(key, { at: Date.now(), jam });
      if (trafficCache.size > 100) trafficCache.delete(trafficCache.keys().next().value);
      return jam;
    } catch (_) {
      return null;
    }
  }

  async function checkOpenMeteoHazard(lat, lng) {
    const key = `${Math.round(lat * 2) / 2},${Math.round(lng * 2) / 2}`;
    const cached = weatherCache.get(key);
    if (cached && (Date.now() - cached.at) < 30 * 60000) return cached.alert;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}&current=temperature_2m,weather_code,wind_speed_10m&timezone=Africa%2FAlgiers`;
      const r = await doFetch(url, { signal: AbortSignal.timeout(2500) });
      if (!r.ok) return null;
      const j = await r.json();
      const cur = j && j.current;
      if (!cur) return null;
      let alert = null;
      const code = Number(cur.weather_code || 0);
      const wind = Number(cur.wind_speed_10m || 0);
      const temp = Number(cur.temperature_2m || 0);
      if (code >= 95) alert = { kind: 'storm', labelFr: 'Orage violent', labelAr: 'عاصفة رعدية قوية', wind, temp };
      else if (wind >= 50) alert = { kind: 'wind', labelFr: `Vent fort / tempête de sable (${Math.round(wind)} km/h)`, labelAr: `رياح قوية / زوبعة رملية (${Math.round(wind)} كلم/سا)`, wind, temp };
      else if (code >= 63 && code <= 82) alert = { kind: 'rain', labelFr: 'Pluie forte / chaussée glissante', labelAr: 'أمطار غزيرة وطريق زلق', wind, temp };
      else if (code === 45 || code === 48) alert = { kind: 'fog', labelFr: 'Brouillard dense', labelAr: 'ضباب كثيف', wind, temp };
      else if (temp >= 45) alert = { kind: 'heat', labelFr: `Canicule extrême (${Math.round(temp)}°C)`, labelAr: `حرارة شديدة (${Math.round(temp)}°)`, wind, temp };
      weatherCache.set(key, { at: Date.now(), alert });
      if (weatherCache.size > 60) weatherCache.delete(weatherCache.keys().next().value);
      return alert;
    } catch (_) {
      return null;
    }
  }

  function guessHeadingCity(truck, prev) {
    if (!prev || !truck.lat || !truck.lng || !prev.lat || !prev.lng) return null;
    const movedKm = haversineKm(prev.lat, prev.lng, truck.lat, truck.lng);
    if (movedKm < 0.25) return null;
    const brg = bearingDeg(prev.lat, prev.lng, truck.lat, truck.lng);
    let best = null, bestScore = Infinity;
    (ALGERIA_CITIES || []).forEach((c) => {
      const dist = haversineKm(truck.lat, truck.lng, c.lat, c.lng);
      if (dist < 12 || dist > 260) return;
      const cBrg = bearingDeg(truck.lat, truck.lng, c.lat, c.lng);
      const diff = angleDiff(brg, cBrg);
      if (diff <= 28) {
        const score = dist + diff * 3;
        if (score < bestScore) {
          bestScore = score;
          best = { city: c.n, lat: c.lat, lng: c.lng, distanceKm: Math.round(dist), etaMin: Math.round((dist / Math.max(45, truck.speed || 65)) * 60) };
        }
      }
    });
    return best;
  }

  async function reportRoadHazard(args, actorName) {
    const placeName = String(args.wilaya || args.location || args.roadName || '').trim();
    let lat = parseFloat(args.lat);
    let lng = parseFloat(args.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const resolved = resolvePlaceToCoords ? resolvePlaceToCoords(placeName) : null;
      if (resolved) { lat = resolved.lat; lng = resolved.lng; }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { error: `Impossible de localiser "${placeName}". Indiquez une wilaya algérienne (ex: M'Sila, Biskra, Batna) ou des coordonnées.` };
    }
    const hours = Math.min(168, Math.max(2, Number(args.durationHours) || 36));
    const doc = await RoadHazard.create({
      title: String(args.title || `Route coupée — ${placeName || 'Alerte'}`).trim().slice(0, 110),
      description: String(args.description || '').trim().slice(0, 260),
      severity: ['cut', 'works', 'accident', 'weather', 'checkpoint'].includes(args.severity) ? args.severity : 'cut',
      roadName: String(args.roadName || '').trim().slice(0, 60),
      wilaya: placeName.slice(0, 50),
      lat, lng,
      radiusKm: Math.min(60, Math.max(3, Number(args.radiusKm) || 15)),
      reportedBy: actorName || 'Utilisateur',
      active: true,
      expiresAt: new Date(Date.now() + hours * 3600 * 1000)
    });
    return {
      success: true,
      id: String(doc._id),
      title: doc.title,
      wilaya: doc.wilaya,
      roadName: doc.roadName,
      radiusKm: doc.radiusKm,
      expiresInHours: hours
    };
  }

  async function getRoadHazardsAndWeather(fleet) {
    const hazards = (mongoose.connection && mongoose.connection.readyState === 1)
      ? await RoadHazard.find({ active: true, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(30).lean()
      : [];
    const moving = (fleet || []).filter((t) => t.status === 'moving' && t.lat && t.lng);
    const impacted = [];
    hazards.forEach((h) => {
      moving.forEach((t) => {
        const d = haversineKm(t.lat, t.lng, h.lat, h.lng);
        if (d <= (h.radiusKm || 15) + 25) {
          impacted.push({ truck: t.name, hazard: h.title, road: h.roadName, wilaya: h.wilaya, distanceKm: Math.round(d), speed: t.speed });
        }
      });
    });
    const weatherAlerts = [];
    for (const t of moving.slice(0, 5)) {
      const w = await checkOpenMeteoHazard(t.lat, t.lng);
      if (w) weatherAlerts.push({ truck: t.name, place: t.placeLabel, alert: w.labelFr, alertAr: w.labelAr });
    }
    return { activeHazardsCount: hazards.length, hazards, trucksApproachingHazards: impacted, weatherAlerts };
  }

  // Adaptive Relevance Gate: evaluates whether this specific user actually cares about an event!
  function evaluateEventRelevance(ev, prefs, profile, watchersTxt, isAr) {
    const topicMap = {
      speeding: 'speedAlert',
      traffic: 'trafficAlert',
      zone_entry: 'parkEntryAlert',
      road_hazard: 'roadHazardAlert',
      weather: 'weatherAlert',
      fuel: 'fuelAlert',
      gps_dead: 'gpsDeadAlert',
      heading: 'headingAlert',
      vidange: 'vidangeAlert'
    };
    const prefKey = topicMap[ev.kind];
    const explicitPref = prefKey && prefs ? prefs[prefKey] : undefined;
    const muted = Array.isArray(profile.mutedTopics) ? profile.mutedTopics : [];

    // 1. Hard block if explicitly disabled by user OR muted via negative feedback
    if (explicitPref === false || muted.includes(ev.kind)) return null;

    const topicScores = (profile && profile.topicScores) || {};
    const trackedTrucks = (profile && profile.trackedTrucks) || {};
    const trackedPlaces = (profile && profile.trackedPlaces) || {};
    const totalChats = Number((profile && profile.totalChats) || 0);

    const tScore = Number(topicScores[ev.kind] || 0);
    const truckKey = normStr(ev.truck || '').replace(/\s+/g, '');
    const truckAffinity = truckKey ? Number(trackedTrucks[truckKey] || 0) : 0;
    const placeNorm = normStr(ev.place || '');
    let placeAffinity = 0;
    Object.keys(trackedPlaces).forEach((pk) => {
      if (pk && placeNorm.includes(pk)) placeAffinity = Math.max(placeAffinity, Number(trackedPlaces[pk] || 0));
    });
    const watcherMatch = !!(watchersTxt && (
      (truckKey && watchersTxt.includes(truckKey)) ||
      (placeNorm && placeNorm.split(/\s+/).some((w) => w.length >= 4 && watchersTxt.includes(w))) ||
      (ev.kind === 'zone_entry' && /بارك|parc|site|مقر|douroub|ورشة|atelier/i.test(watchersTxt)) ||
      (ev.kind === 'speeding' && /سرعة|vitesse|speed/i.test(watchersTxt)) ||
      (ev.kind === 'fuel' && /مازوت|gasoil|fuel|carburant/i.test(watchersTxt)) ||
      (ev.kind === 'traffic' && /زحمة|trafic|bouchon|traffic/i.test(watchersTxt)) ||
      (ev.kind === 'vidange' && /فيدونج|vidange|huile/i.test(watchersTxt))
    ));

    // 2. Strict AI Interest Gate:
    //    - If explicitPref === true -> always allowed (user explicitly enabled this category)
    //    - If watcherMatch -> always allowed
    //    - If road_hazard -> always allowed unless muted (safety critical)
    //    - Otherwise (default 'auto' mode): user MUST have demonstrated interest via chat (topicScore >= 15 OR truckAffinity >= 15 OR placeAffinity >= 15)!
    const explicitlyEnabled = explicitPref === true;
    const learnedInterest = tScore >= 15 || truckAffinity >= 15 || placeAffinity >= 15;
    const safetyDefault = ev.kind === 'road_hazard' && totalChats < 2;

    if (!explicitlyEnabled && !watcherMatch && !learnedInterest && !safetyDefault) {
      return null; // User has no interest in this category/truck/place -> DO NOT SPAM!
    }

    const reasons = [];
    if (watcherMatch) reasons.push(isAr ? 'حسب طلبك في الشات' : 'Règle demandée');
    else if (explicitlyEnabled) reasons.push(isAr ? 'مفعّل في إعداداتك' : 'Activé dans vos réglages');
    if (truckAffinity >= 15) reasons.push(ev.truck);
    if (placeAffinity >= 15 && ev.place) reasons.push(ev.place);
    if (tScore >= 15 && !reasons.length) reasons.push(isAr ? 'حسب اهتماماتك في الشات' : 'Appris de vos chats');

    const finalScore = (ev.priority || 50) + (watcherMatch ? 35 : 0) + (explicitlyEnabled ? 20 : 0) + Math.min(30, tScore) + Math.min(25, truckAffinity) + Math.min(20, placeAffinity);
    return Object.assign({}, ev, {
      relevanceScore: finalScore,
      reason: reasons.slice(0, 2).join(' · ') || (isAr ? 'تنبيه ذكي' : 'Alerte ciblée')
    });
  }

  function registerRoutes(app) {
    app.get('/api/ai/hazards', checkAccess, async (req, res) => {
      try {
        const list = await RoadHazard.find({ active: true, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(50).lean();
        res.json({ success: true, count: list.length, hazards: list });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.post('/api/ai/hazards', checkAccess, async (req, res) => {
      try {
        const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
        const r = await reportRoadHazard(req.body || {}, actor);
        if (r.error) return res.status(400).json(r);
        res.json(r);
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.delete('/api/ai/hazards/:id', checkAccess, async (req, res) => {
      try {
        await RoadHazard.updateOne({ _id: req.params.id }, { $set: { active: false } });
        res.json({ success: true });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // Zero-Gemini-Quota Interest-Aware Companion Tick (NO TTS, NO Gemini calls!)
    app.post('/api/ai/companion/tick', checkAccess, async (req, res) => {
      try {
        const {
          userMemory = {}, language = 'auto', seenIds = [],
          notifPrefs = {}, interestProfile = {}
        } = req.body || {};

        if (notifPrefs && notifPrefs.companionEnabled === false) {
          return res.json({ success: true, event: null, activeHazardsCount: 0 });
        }

        const seen = new Set(Array.isArray(seenIds) ? seenIds : []);
        const actor = (auditSafety && auditSafety.getReqUsername(req)) || (userMemory && userMemory.userName) || '';
        const firstName = actor && actor !== 'Utilisateur non identifié' ? actor.split(/\s+/)[0] : '';
        const prefLang = language !== 'auto' ? language : (userMemory.preferredLang || 'fr');
        const isAr = prefLang === 'ar';
        const watchersTxt = normStr((Array.isArray(userMemory.watchers) ? userMemory.watchers : []).join(' '));
        const spdLimit = Math.max(40, Math.min(150, Number(notifPrefs && notifPrefs.speedLimitKmh) || 85));

        const fleet = await buildFleetDataset();
        const rawCandidates = [];
        const hazards = (mongoose.connection && mongoose.connection.readyState === 1)
          ? await RoadHazard.find({ active: true, expiresAt: { $gt: new Date() } }).lean()
          : [];
        const headingCandidates = [];
        const now = Date.now();

        fleet.forEach((t) => {
          const prev = prevTruckState.get(t.deviceId);

          // 1. Live Speeding
          if (t.gpsHealth !== 'dead' && Number(t.speed || 0) >= spdLimit) {
            const evId = `spd_${t.deviceId}_${Math.floor(now / 300000)}`;
            if (!seen.has(evId)) {
              rawCandidates.push({
                id: evId, kind: 'speeding', urgent: true, priority: 95,
                truck: t.name, place: t.placeLabel,
                text: isAr
                  ? `🚨 يا ${firstName || 'المدير'}، الكاميو **${t.name}** راه يفوت السرعة بـ **${t.speed} كم/سا** (الحد ${spdLimit}) قرب **${t.placeLabel}** !`
                  : `🚨 Excès de vitesse : **${t.name}** roule à **${t.speed} km/h** (limite ${spdLimit}) près de **${t.placeLabel}**.`,
                prompt: isAr ? `وريني موقع ${t.name} وتفاصيل السرعة ضك` : `Montre ${t.name} sur la carte et vérifie son historique de vitesse.`
              });
            }
          }

          // 2. Site / Park / Workshop Entry
          if (prev && prev.siteName !== t.siteName && t.siteName && t.gpsHealth !== 'dead') {
            const evId = `enter_${t.deviceId}_${normStr(t.siteName)}_${Math.floor(now / 600000)}`;
            if (!seen.has(evId)) {
              const isPark = t.inMainSite;
              rawCandidates.push({
                id: evId, kind: 'zone_entry', urgent: false, priority: 82,
                truck: t.name, place: t.siteName,
                text: isAr
                  ? `🏭 راه كاين كاميو **${t.name}** دخل لـ **${isPark ? 'البارك (' + t.siteName + ')' : t.siteName}** ضك.`
                  : `🏭 **${t.name}** vient d'entrer à **${t.siteName}**.`,
                prompt: isAr ? `اعطيني حالة ${t.name} ضك` : `Donne-moi l'état complet de ${t.name} maintenant.`
              });
            }
          }

          // 3. Approaching Road Hazard
          if (t.status === 'moving' && t.lat && t.lng && hazards.length) {
            hazards.forEach((h) => {
              const d = haversineKm(t.lat, t.lng, h.lat, h.lng);
              if (d <= (h.radiusKm || 15) + 25) {
                const evId = `haz_${t.deviceId}_${h._id}_${Math.floor(now / 900000)}`;
                if (!seen.has(evId)) {
                  rawCandidates.push({
                    id: evId, kind: 'road_hazard', urgent: true, priority: 100,
                    truck: t.name, place: h.wilaya || h.title,
                    text: isAr
                      ? `⚠️ **${t.name}** (${t.speed} كم/سا) قريب على طريق مقطوعة : **${h.title}** (على بُعد ${Math.round(d)} كم) !`
                      : `⚠️ **${t.name}** (${t.speed} km/h) approche d'une route coupée : **${h.title}** (à ~${Math.round(d)} km) !`,
                    prompt: isAr ? `وريني مسار ${t.name} وتفاصيل الطريق المقطوعة` : `Montre ${t.name} sur la carte autour de ${h.wilaya || h.title}.`
                  });
                }
              }
            });
          }

          // 4. Moving Heading / City
          if (t.status === 'moving' && prev) {
            const heading = guessHeadingCity(t, prev);
            if (heading) {
              headingCandidates.push({ truck: t, heading });
              const evId = `head_${t.deviceId}_${normStr(heading.city)}_${Math.floor(now / 1800000)}`;
              if (!seen.has(evId)) {
                rawCandidates.push({
                  id: evId, kind: 'heading', urgent: false, priority: 68,
                  truck: t.name, place: heading.city,
                  text: isAr
                    ? `🛣️ الكاميو **${t.name}** راه متجه لـ **${heading.city}** (${t.speed} كم/سا · باقي ~${heading.distanceKm} كم).`
                    : `🛣️ **${t.name}** fait route vers **${heading.city}** (${t.speed} km/h, ~${heading.distanceKm} km, ETA ~${heading.etaMin} min).`,
                  prompt: isAr ? `احسبلي شحال يحتاج ${t.name} مازوت باش يوصل لـ ${heading.city}` : `Calcule le gasoil et trace le trajet de ${t.name} vers ${heading.city}.`
                });
              }
            }
          }

          // 5. Critical Fuel
          if (t.status === 'moving' && t.isCriticalFuel) {
            const evId = `fuel_${t.deviceId}_${Math.floor(now / 1800000)}`;
            if (!seen.has(evId)) {
              rawCandidates.push({
                id: evId, kind: 'fuel', urgent: true, priority: 90,
                truck: t.name, place: t.placeLabel,
                text: isAr
                  ? `⛽ تنبيه مازوت : **${t.name}** بقالو غير **${t.fuelLiters} لتر (${t.fuelPercent}%)** قرب **${t.placeLabel}** !`
                  : `⛽ Carburant critique : **${t.name}** n'a plus que **${t.fuelLiters} L (${t.fuelPercent}%)** près de **${t.placeLabel}**.`,
                prompt: isAr ? `شحال يقدر يمشي ${t.name} بالمازوت لي بقالو؟` : `Vérifie l'autonomie restante de ${t.name}.`
              });
            }
          }

          // 6. Overdue Vidange
          if (t.vidangeOverdue) {
            const evId = `vid_${t.deviceId}_${Math.floor(now / 7200000)}`;
            if (!seen.has(evId)) {
              rawCandidates.push({
                id: evId, kind: 'vidange', urgent: false, priority: 74,
                truck: t.name, place: t.placeLabel,
                text: isAr
                  ? `🛢️ تذكير فيدونج : **${t.name}** راه متأخر بـ **${Math.abs(t.vidangeKmLeft).toLocaleString('fr-FR')} كم**.`
                  : `🛢️ Vidange en retard : **${t.name}** dépasse de **${Math.abs(t.vidangeKmLeft).toLocaleString('fr-FR')} km**.`,
                prompt: isAr ? `اعطيني حالة الفيدونج تاع ${t.name}` : `Vérifie tout l'historique vidange de ${t.name}.`
              });
            }
          }

          // 7. Dead GPS (>2 days silent)
          if (t.gpsHealth === 'dead' && (t.silentDays || 0) >= 2) {
            const evId = `dead_${t.deviceId}_${Math.floor(now / 7200000)}`;
            if (!seen.has(evId)) {
              rawCandidates.push({
                id: evId, kind: 'gps_dead', urgent: false, priority: 65,
                truck: t.name, place: t.placeLabel,
                text: isAr
                  ? `📡 تنبيه GPS : الكاميو **${t.name}** راه GPS تاعو مقطوع من **${t.silentDays} يوم** (آخر بلاصة: ${t.placeLabel}).`
                  : `📡 Signal GPS coupé : **${t.name}** muet depuis **${t.silentDays} jour(s)** (dernière pos. : ${t.placeLabel}).`,
                prompt: isAr ? `اعطيني كل الشاحنات لي GPS مقطوع` : `Liste tous les camions en panne GPS >24h.`
              });
            }
          }

          if (!prev || (now - prev.at) > 45000) {
            prevTruckState.set(t.deviceId, { lat: t.lat, lng: t.lng, siteName: t.siteName, status: t.status, at: now });
          }
        });

        // 8. Mapbox Traffic Congestion (ONLY check if user cares about traffic — saves Mapbox quota too!)
        const trafficRelevant = (notifPrefs && notifPrefs.trafficAlert === true) ||
          Number((interestProfile && interestProfile.topicScores && interestProfile.topicScores.traffic) || 0) >= 15 ||
          /زحمة|trafic|bouchon|traffic/i.test(watchersTxt);
        if (trafficRelevant && (!notifPrefs || notifPrefs.trafficAlert !== false) && headingCandidates.length) {
          for (const hc of headingCandidates.slice(0, 2)) {
            const jam = await checkMapboxTrafficAhead(hc.truck, hc.heading);
            if (jam) {
              const evId = `trf_${hc.truck.deviceId}_${normStr(jam.city)}_${Math.floor(now / 1200000)}`;
              if (!seen.has(evId)) {
                rawCandidates.push({
                  id: evId, kind: 'traffic', urgent: jam.level === 'severe', priority: 92,
                  truck: hc.truck.name, place: jam.city,
                  text: isAr
                    ? `🚦 زحمة طريق Mapbox قدام **${hc.truck.name}** في طريق **${jam.city}** (تأخير +${jam.delayMin} دقيقة).`
                    : `🚦 Trafic Mapbox : bouchon **${jam.level === 'severe' ? 'sévère' : 'dense'}** devant **${hc.truck.name}** vers **${jam.city}** (+${jam.delayMin} min).`,
                  prompt: isAr ? `وريني ${hc.truck.name} على الخريطة` : `Montre ${hc.truck.name} sur la carte.`
                });
              }
            }
          }
        }

        // 9. Weather (ONLY check if user cares about weather)
        const weatherRelevant = (notifPrefs && notifPrefs.weatherAlert === true) ||
          Number((interestProfile && interestProfile.topicScores && interestProfile.topicScores.weather) || 0) >= 15;
        if (weatherRelevant && (!notifPrefs || notifPrefs.weatherAlert !== false)) {
          for (const mt of fleet.filter((t) => t.status === 'moving' && t.lat && t.lng).slice(0, 2)) {
            const w = await checkOpenMeteoHazard(mt.lat, mt.lng);
            if (w) {
              const evId = `wx_${mt.deviceId}_${w.kind}_${Math.floor(now / 3600000)}`;
              if (!seen.has(evId)) {
                rawCandidates.push({
                  id: evId, kind: 'weather', urgent: w.kind === 'storm' || w.kind === 'wind', priority: 86,
                  truck: mt.name, place: mt.placeLabel,
                  text: isAr
                    ? `🌦️ تنبيه طقس : **${mt.name}** قرب **${mt.placeLabel}** فيه ${w.labelAr}.`
                    : `🌦️ Météo route : **${mt.name}** près de **${mt.placeLabel}** — **${w.labelFr}**.`,
                  prompt: `Montre ${mt.name} sur la carte et vérifie son état.`
                });
              }
            }
          }
        }

        // 0. HIGHEST PRIORITY: Active Autonomous AI Watch Missions (drunk/erratic driver, night drive, custom speed/stop/geofence!)
        const watchAlerts = (typeof evaluateWatchMissions === 'function')
          ? await evaluateWatchMissions(fleet, isAr, seen)
          : [];
        if (watchAlerts.length) {
          watchAlerts.sort((a, b) => (b.priority || 100) - (a.priority || 100));
          return res.json({ success: true, event: watchAlerts[0], activeHazardsCount: hazards.length });
        }

        // Apply Strict Adaptive Interest-Learning Gate!
        const scored = rawCandidates
          .map((ev) => evaluateEventRelevance(ev, notifPrefs, interestProfile, watchersTxt, isAr))
          .filter(Boolean)
          .sort((a, b) => b.relevanceScore - a.relevanceScore);

        res.json({ success: true, event: scored[0] || null, activeHazardsCount: hazards.length });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });
  }

  return {
    RoadHazard,
    reportRoadHazard,
    getRoadHazardsAndWeather,
    evaluateEventRelevance,
    registerRoutes
  };
}

module.exports = { createCompanion, RoadHazard };
