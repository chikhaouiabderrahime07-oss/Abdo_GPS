'use strict';
/**
 * ai-voice-companion-routes.js — Live Darija Voice Turn + Gemini Studio TTS + Proactive Companion & Road Hazards
 * - Pure-JS PCM L16 -> RIFF WAV encoder (zero external binaries, works on Render Free, Android & iOS Safari)
 * - 6 Pickable Gemini Studio Voices (Kore, Aoede, Zephyr, Puck, Charon, Fenrir) with instant browser-voice fallback
 * - Real audio input to Gemini (native Algerian Darija / AR / FR / EN understanding + full fleet tools)
 * - RoadHazard MongoDB collection (team/AI reported cut roads & checkpoints with auto-TTL)
 * - Zero-Gemini-quota Proactive Fleet Companion (site entries, heading/destination ETA, approaching cut roads, Open-Meteo weather)
 */
const mongoose = require('mongoose');

const MAPBOX_TOKEN = process.env.MAPBOX_TOKEN || 'pk.eyJ1IjoiZGVzdGVuaXoiLCJhIjoiY21qYWNsZ2RsMDJ1NjNmc2IwdW4xeXdlbCJ9.toA-GeOlzBEuEJHrXsZp-w';
const STUDIO_VOICES = [
  { id: 'Kore', label: 'Kore — Féminine Claire', gender: 'F' },
  { id: 'Aoede', label: 'Aoede — Féminine Chaleureuse', gender: 'F' },
  { id: 'Zephyr', label: 'Zephyr — Féminine Douce', gender: 'F' },
  { id: 'Puck', label: 'Puck — Dynamique', gender: 'M' },
  { id: 'Charon', label: 'Charon — Masculine Grave', gender: 'M' },
  { id: 'Fenrir', label: 'Fenrir — Masculine Pro', gender: 'M' }
];
const VALID_VOICE_IDS = new Set(STUDIO_VOICES.map((v) => v.id));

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

// Convert signed 16-bit little-endian PCM into a valid standard RIFF/WAVE Buffer
function pcmToWavBuffer(pcmBuf, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuf.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuf.length, 40);
  return Buffer.concat([header, pcmBuf]);
}

function cleanTextForSpeech(text) {
  return String(text || '')
    .replace(/\[\[(?:FOLLOWUPS|MEMORY_SAVE|TRANSCRIPT):[\s\S]*?\]\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\|.*\|$/gm, ' ')
    .replace(/[#*_`~>]+/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 620);
}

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

function createVoiceCompanion(deps) {
  const {
    checkAccess, doFetch, getActiveKeyPool, recordApiHit,
    buildFleetDataset, haversineKm, resolvePlaceToCoords, ALGERIA_CITIES,
    normStr, auditSafety, runAiTurn
  } = deps;

  const weatherCache = new Map(); // "lat1,lng1" -> { at, alert }
  const trafficCache = new Map(); // "lat2,lng2->city" -> { at, jam }
  const prevTruckState = new Map(); // deviceId -> { lat, lng, siteName, status, at }

  async function checkMapboxTrafficAhead(truck, heading) {
    if (!MAPBOX_TOKEN || !truck || !truck.lat || !truck.lng || !heading || !heading.lat || !heading.lng) return null;
    const key = `${truck.lat.toFixed(2)},${truck.lng.toFixed(2)}->${heading.city}`;
    const cached = trafficCache.get(key);
    if (cached && (Date.now() - cached.at) < 15 * 60000) return cached.jam;
    try {
      // Sample up to ~20km ahead along truck -> heading city vector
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

  async function synthesizeGeminiTts(text, voiceName) {
    const clean = cleanTextForSpeech(text);
    if (!clean) return { ttsFallback: true };
    const voice = VALID_VOICE_IDS.has(voiceName) ? voiceName : 'Kore';
    const pool = (typeof getActiveKeyPool === 'function' ? getActiveKeyPool() : []).slice(0, 4);
    if (!pool.length) return { ttsFallback: true, reason: 'no_keys' };

    for (const entry of pool) {
      try {
        const t0 = Date.now();
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(entry.key)}`;
        const r = await doFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(9000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: clean }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }
              }
            }
          })
        });
        if (!r.ok) continue;
        const j = await r.json().catch(() => ({}));
        const part = j && j.candidates && j.candidates[0] && j.candidates[0].content &&
          (j.candidates[0].content.parts || []).find((p) => p && p.inlineData && p.inlineData.data);
        if (!part) continue;
        if (typeof recordApiHit === 'function') recordApiHit(Date.now() - t0);
        const mime = String(part.inlineData.mimeType || 'audio/L16;rate=24000');
        const rawBuf = Buffer.from(part.inlineData.data, 'base64');
        if (/audio\/(?:L16|pcm)/i.test(mime)) {
          const rateMatch = mime.match(/rate=(\d+)/i);
          const rate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
          const wav = pcmToWavBuffer(rawBuf, rate, 1, 16);
          return { ttsFallback: false, voiceUsed: voice, audioMimeType: 'audio/wav', audioBase64: wav.toString('base64') };
        }
        return { ttsFallback: false, voiceUsed: voice, audioMimeType: mime, audioBase64: part.inlineData.data };
      } catch (_) {}
    }
    return { ttsFallback: true, voiceUsed: voice };
  }

  async function checkOpenMeteoHazard(lat, lng) {
    const key = `${Math.round(lat * 2) / 2},${Math.round(lng * 2) / 2}`; // ~55km weather cell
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

  function registerRoutes(app) {
    app.get('/api/ai/voices', checkAccess, (req, res) => {
      res.json({ success: true, voices: STUDIO_VOICES });
    });

    app.post('/api/ai/tts', checkAccess, async (req, res) => {
      try {
        const { text, voiceName } = req.body || {};
        if (!text || !String(text).trim()) return res.status(400).json({ error: 'Texte vide.' });
        const out = await synthesizeGeminiTts(text, voiceName);
        res.json(Object.assign({ success: true }, out));
      } catch (e) {
        res.json({ success: true, ttsFallback: true, reason: e.message });
      }
    });

    app.post('/api/ai/voice-turn', checkAccess, async (req, res) => {
      try {
        const reqStart = Date.now();
        const {
          audioBase64, audioMimeType, textFallback = '',
          history = [], persona = 'expert', language = 'auto',
          voiceName = 'Kore', useBrowserVoice = false, userMemory = null, context = {}
        } = req.body || {};
        if (!audioBase64 && !String(textFallback).trim()) {
          return res.status(400).json({ error: 'Audio ou texte requis.' });
        }

        const voiceDirective =
          `MODE VOCAL LIVE ACTIF : L'utilisateur te parle directement à la voix (peut parler en Darija algérienne, Arabe, Français ou Anglais).\n` +
          `- Réponds comme un vrai assistant vocal humain naturel (court, fluide, chaleureux, 2 à 4 phrases max, SANS grands tableaux Markdown ni symboles techniques).\n` +
          `- Si l'utilisateur parle en Darija algérienne, réponds naturellement en Darija algérienne claire.\n` +
          `- Ajoute sur une ligne technique à la fin ce que l'utilisateur a dit exactement : [[TRANSCRIPT:transcription courte de la question vocale]].`;

        const out = await runAiTurn({
          req,
          message: String(textFallback || '').trim() || 'Écoute attentivement le message vocal ci-joint, comprends la langue/Darija de l\'utilisateur, exécute les outils nécessaires si besoin, et réponds oralement de façon naturelle et concise.',
          audioInline: audioBase64 ? {
            mimeType: String(audioMimeType || 'audio/webm').split(';')[0],
            data: String(audioBase64).replace(/^data:[^;]+;base64,/, '')
          } : null,
          extraSystemDirective: voiceDirective,
          history, persona, language, userMemory, context
        });

        let transcript = String(textFallback || '').trim();
        let cleanReply = String(out.reply || '');
        cleanReply = cleanReply.replace(/\[\[TRANSCRIPT:\s*([\s\S]*?)\s*\]\]/gi, (_, tr) => {
          if (tr && tr.trim()) transcript = tr.trim();
          return '';
        }).trim();

        const spokenText = cleanTextForSpeech(cleanReply);
        const tts = useBrowserVoice
          ? { ttsFallback: true, voiceUsed: 'browser' }
          : await synthesizeGeminiTts(spokenText, voiceName);

        res.json(Object.assign({}, out, {
          transcript: transcript || '🎙️ Message vocal',
          reply: cleanReply,
          spokenText,
          latencyMs: Date.now() - reqStart
        }, tts));
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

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

    // Zero-Gemini-Quota Proactive Fleet Companion Tick (Speeding + Mapbox Traffic + Hazards + Weather + Site Entries)
    app.post('/api/ai/companion/tick', checkAccess, async (req, res) => {
      try {
        const {
          userMemory = {}, language = 'auto', seenIds = [],
          notifPrefs = {}, requestAudio = false, voiceName = 'Kore'
        } = req.body || {};
        const prefs = Object.assign({
          companionEnabled: true,
          speedAlert: true,
          speedLimitKmh: 85,
          trafficAlert: true,
          parkEntryAlert: true,
          roadHazardAlert: true,
          weatherAlert: true,
          fuelAlert: true,
          gpsDeadAlert: true,
          headingAlert: true
        }, notifPrefs || {});
        if (prefs.companionEnabled === false) return res.json({ success: true, event: null, activeHazardsCount: 0 });

        const seen = new Set(Array.isArray(seenIds) ? seenIds : []);
        const actor = (auditSafety && auditSafety.getReqUsername(req)) || (userMemory && userMemory.userName) || '';
        const firstName = actor && actor !== 'Utilisateur non identifié' ? actor.split(/\s+/)[0] : '';
        const prefLang = language !== 'auto' ? language : (userMemory.preferredLang || 'fr');
        const isAr = prefLang === 'ar';
        const watchersTxt = normStr((Array.isArray(userMemory.watchers) ? userMemory.watchers : []).join(' '));
        const spdLimit = Math.max(40, Math.min(150, Number(prefs.speedLimitKmh) || 85));

        const fleet = await buildFleetDataset();
        const events = [];
        const hazards = (mongoose.connection && mongoose.connection.readyState === 1)
          ? await RoadHazard.find({ active: true, expiresAt: { $gt: new Date() } }).lean()
          : [];
        const headingCandidates = [];

        // 1. Live Speeding, Zone Entries, Road Hazards & Moving Trajectories
        const now = Date.now();
        fleet.forEach((t) => {
          const prev = prevTruckState.get(t.deviceId);

          // A. LIVE SPEEDING ALERT (Urgent + Can Prompt Incoming Voice Call!)
          if (prefs.speedAlert !== false && t.gpsHealth !== 'dead' && Number(t.speed || 0) >= spdLimit) {
            const evId = `spd_${t.deviceId}_${Math.floor(now / 300000)}`; // 5-min dedup per truck
            if (!seen.has(evId)) {
              const msg = isAr
                ? `🚨 اسمع${firstName ? ' يا ' + firstName : ''} ! راه كاين كاميو **${t.name}** يفوت السرعة بـ **${t.speed} كم/سا** (الحد ${spdLimit}) قرب **${t.placeLabel}** !`
                : `🚨 Alerte Excès de Vitesse${firstName ? ' ' + firstName : ''} ! **${t.name}** roule à **${t.speed} km/h** (seuil ${spdLimit} km/h) près de **${t.placeLabel}** !`;
              events.push({ id: evId, kind: 'speeding', urgent: true, priority: 99, truck: t.name, text: msg, prompt: isAr ? `وريني موقع ${t.name} وتفاصيل السرعة ضك` : `Montre ${t.name} sur la carte et vérifie son historique de vitesse.` });
            }
          }

          // B. Just entered Main Site or Workshop
          if (prefs.parkEntryAlert !== false && prev && prev.siteName !== t.siteName && t.siteName && t.gpsHealth !== 'dead') {
            const evId = `enter_${t.deviceId}_${normStr(t.siteName)}_${Math.floor(now / 600000)}`;
            if (!seen.has(evId)) {
              const isPark = t.inMainSite;
              const watchHit = isPark && /بارك|parc|site|مقر|douroub/i.test(watchersTxt);
              const msg = isAr
                ? `اسمع${firstName ? ' يا ' + firstName : ''}، راه كاين كاميو **${t.name}** دخل لـ **${isPark ? 'البارك (' + t.siteName + ')' : t.siteName}** ضك، علابالك؟`
                : `Hey${firstName ? ' ' + firstName : ''} ! Le camion **${t.name}** vient d'entrer à **${t.siteName}** à l'instant.`;
              events.push({ id: evId, kind: 'zone_entry', urgent: watchHit, priority: watchHit ? 95 : 80, truck: t.name, text: msg, prompt: isAr ? `اعطيني حالة ${t.name} ضك` : `Donne-moi l'état complet de ${t.name} maintenant.` });
            }
          }

          // C. Moving truck approaching an active Road Hazard (HIGHEST PRIORITY!)
          if (prefs.roadHazardAlert !== false && t.status === 'moving' && t.lat && t.lng && hazards.length) {
            hazards.forEach((h) => {
              const d = haversineKm(t.lat, t.lng, h.lat, h.lng);
              if (d <= (h.radiusKm || 15) + 25) {
                const evId = `haz_${t.deviceId}_${h._id}_${Math.floor(now / 900000)}`;
                if (!seen.has(evId)) {
                  const msg = isAr
                    ? `⚠️ اسمع${firstName ? ' يا ' + firstName : ''} ! الكاميو **${t.name}** راه ماشي بـ ${t.speed} كم/سا وقريب على طريق مقطوعة : **${h.title}** (على بُعد ${Math.round(d)} كم) !`
                    : `⚠️ Attention${firstName ? ' ' + firstName : ''} ! **${t.name}** (${t.speed} km/h) approche d'une route coupée/danger : **${h.title}** (à ~${Math.round(d)} km) !`;
                  events.push({ id: evId, kind: 'road_hazard', urgent: true, priority: 100, truck: t.name, text: msg, prompt: isAr ? `وريني مسار ${t.name} وتفاصيل الطريق المقطوعة` : `Montre ${t.name} sur la carte et vérifie un itinéraire alternatif autour de ${h.wilaya || h.title}.` });
                }
              }
            });
          }

          // D. Moving truck heading towards an Algerian city (+ queue for Mapbox traffic check)
          if (t.status === 'moving' && prev) {
            const heading = guessHeadingCity(t, prev);
            if (heading) {
              headingCandidates.push({ truck: t, heading });
              if (prefs.headingAlert !== false) {
                const evId = `head_${t.deviceId}_${normStr(heading.city)}_${Math.floor(now / 1800000)}`;
                if (!seen.has(evId)) {
                  const fuelWarn = (prefs.fuelAlert !== false && t.isLowFuel) ? (isAr ? ` بصح المازوت راه هابط (${t.fuelPercent}%) !` : ` — attention son réservoir est à ${t.fuelPercent}% !`) : '';
                  const watchHit = watchersTxt.includes(normStr(heading.city)) || watchersTxt.includes(normStr(t.name));
                  const msg = isAr
                    ? `اسمع${firstName ? ' يا ' + firstName : ''}، شفت بلي الكاميو **${t.name}** راه ماشي لـ **${heading.city}** (${t.speed} كم/سا · باقي ~${heading.distanceKm} كم)${fuelWarn}`
                    : `Hey${firstName ? ' ' + firstName : ''}, tu as vu que **${t.name}** file vers **${heading.city}** (${t.speed} km/h, ~${heading.distanceKm} km, ETA ~${heading.etaMin} min)${fuelWarn}`;
                  events.push({ id: evId, kind: 'heading', urgent: watchHit, priority: watchHit ? 92 : (t.isLowFuel ? 84 : 65), truck: t.name, text: msg, prompt: isAr ? `احسبلي شحال يحتاج ${t.name} مازوت باش يوصل لـ ${heading.city}` : `Vérifie le carburant et le trajet de ${t.name} vers ${heading.city} sur la carte.` });
                }
              }
            }
          }

          // E. Critical fuel alert while moving
          if (prefs.fuelAlert !== false && t.status === 'moving' && t.isCriticalFuel) {
            const evId = `fuel_${t.deviceId}_${Math.floor(now / 1800000)}`;
            if (!seen.has(evId)) {
              const msg = isAr
                ? `⛽ تنبيه مازوت : الكاميو **${t.name}** راه في الطريق وبقالو غير **${t.fuelLiters} لتر (${t.fuelPercent}%)** قرب **${t.placeLabel}** !`
                : `⛽ Carburant critique : **${t.name}** en route n'a plus que **${t.fuelLiters} L (${t.fuelPercent}%)** près de **${t.placeLabel}** !`;
              events.push({ id: evId, kind: 'fuel', urgent: true, priority: 90, truck: t.name, text: msg, prompt: isAr ? `شحال يقدر يمشي ${t.name} بالمازوت لي بقالو؟` : `Vérifie l'autonomie restante de ${t.name} et la station la plus proche.` });
            }
          }

          if (!prev || (now - prev.at) > 45000) {
            prevTruckState.set(t.deviceId, { lat: t.lat, lng: t.lng, siteName: t.siteName, status: t.status, at: now });
          }
        });

        // 2. Mapbox Live Traffic Congestion Check (max 2 moving trucks/tick, cached 15m -> <2% of 100k free quota)
        if (prefs.trafficAlert !== false && headingCandidates.length) {
          for (const hc of headingCandidates.slice(0, 2)) {
            const jam = await checkMapboxTrafficAhead(hc.truck, hc.heading);
            if (jam) {
              const evId = `trf_${hc.truck.deviceId}_${normStr(jam.city)}_${Math.floor(now / 1200000)}`;
              if (!seen.has(evId)) {
                const msg = isAr
                  ? `🚦 اسمع${firstName ? ' يا ' + firstName : ''} ! كاين **زحمة طريق (${jam.level === 'severe' ? 'شديدة' : 'كبيرة'})** قدام الكاميو **${hc.truck.name}** في طريق **${jam.city}** (تأخير +${jam.delayMin} دقيقة) !`
                  : `🚦 Trafic Live Mapbox : **${hc.truck.name}** approche d'un **bouchon ${jam.level === 'severe' ? 'sévère' : 'dense'}** vers **${jam.city}** (+${jam.delayMin} min de retard) !`;
                events.push({ id: evId, kind: 'traffic', urgent: jam.level === 'severe', priority: jam.level === 'severe' ? 96 : 89, truck: hc.truck.name, text: msg, prompt: isAr ? `وريني ${hc.truck.name} على الخريطة مع حالة الترافيك` : `Montre ${hc.truck.name} sur la carte avec le trafic live vers ${jam.city}.` });
              }
            }
          }
        }

        // 3. Open-Meteo Weather Hazard Check
        if (prefs.weatherAlert !== false) {
          const movingSample = fleet.filter((t) => t.status === 'moving' && t.lat && t.lng).slice(0, 3);
          for (const mt of movingSample) {
            const w = await checkOpenMeteoHazard(mt.lat, mt.lng);
            if (w) {
              const evId = `wx_${mt.deviceId}_${w.kind}_${Math.floor(now / 3600000)}`;
              if (!seen.has(evId)) {
                const msg = isAr
                  ? `🌦️ تنبيه طقس : الكاميو **${mt.name}** قرب **${mt.placeLabel}** فيه ${w.labelAr} !`
                  : `🌦️ Alerte météo route : **${mt.name}** près de **${mt.placeLabel}** traverse : **${w.labelFr}**.`;
                events.push({ id: evId, kind: 'weather', urgent: w.kind === 'storm' || w.kind === 'wind', priority: 88, truck: mt.name, text: msg, prompt: `Montre ${mt.name} sur la carte et vérifie son état.` });
              }
            }
          }
        }

        // 4. Fallback GPS Dead Alert
        if (!events.length && prefs.gpsDeadAlert !== false) {
          const dead = fleet.find((t) => t.gpsHealth === 'dead' && (t.silentDays || 0) >= 2);
          if (dead) {
            const evId = `dead_${dead.deviceId}_${Math.floor(now / 3600000)}`;
            if (!seen.has(evId)) {
              const msg = isAr
                ? `📡 علابالك بلي الكاميو **${dead.name}** راه GPS تاعو مقطوع من **${dead.silentDays} يوم** (آخر بلاصة: ${dead.placeLabel})؟`
                : `📡 Info Flotte : le GPS de **${dead.name}** est figé depuis **${dead.silentDays} jour(s)** (dernière position : ${dead.placeLabel}).`;
              events.push({ id: evId, kind: 'gps_dead', urgent: false, priority: 60, truck: dead.name, text: msg, prompt: isAr ? `اعطيني قائمة كل الشاحنات لي GPS مقطوع` : `Liste tous les camions en panne GPS ou figés >24h.` });
            }
          }
        }

        events.sort((a, b) => b.priority - a.priority);
        const topEvent = events[0] || null;
        let audioPayload = {};
        if (topEvent && requestAudio && voiceName && voiceName !== 'browser') {
          const tts = await synthesizeGeminiTts(topEvent.text, voiceName);
          if (!tts.ttsFallback && tts.audioBase64) {
            audioPayload = { audioBase64: tts.audioBase64, audioMimeType: tts.audioMimeType, voiceUsed: tts.voiceUsed };
          }
        }
        res.json(Object.assign({ success: true, event: topEvent, activeHazardsCount: hazards.length }, audioPayload));
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });
  }

  return {
    RoadHazard,
    STUDIO_VOICES,
    pcmToWavBuffer,
    synthesizeGeminiTts,
    reportRoadHazard,
    getRoadHazardsAndWeather,
    registerRoutes
  };
}

module.exports = { createVoiceCompanion, pcmToWavBuffer, STUDIO_VOICES, RoadHazard };
