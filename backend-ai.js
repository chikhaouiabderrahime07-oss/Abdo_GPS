'use strict';
/**
 * backend-ai.js — Consolidated Douroub AI Copilot, Tools, Actions Engine, Omni Engines, Companion & Dynamic Maintenance
 * Merged from: ai-open-tools.js, ai-tools-extra.js, ai-actions-engine.js, ai-omni-engines.js,
 *              ai-companion-routes.js, dynamic-maintenance-routes.js, ai-chatbot-routes.js
 */

// ─── SUBMODULE: ai-open-tools.js ───────────────────────────────────────────────────
const _aiOpenToolsMod = (() => {
/**
 * ai-open-tools.js — Open-Domain Super-Powers for Douroub AI
 * - Universal Attachment Parser (Images, PDFs, Excel .xlsx, Word .docx, CSV, TXT, JSON)
 * - Free Unlimited AI Image Generator (Pollinations Flux, cached inline via /api/ai/download/:id)
 * - Live Web & Knowledge Search (DuckDuckGo + Wikipedia FR/AR/EN)
 * - Dynamic Fleet Analytics Query Engine (arbitrary filter/group/aggregate across any dataset)
 */
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

function createOpenTools(deps) {
  const {
    Refuel, Maintenance, ZoneEvent, Driver,
    normStr, doFetch, storeDownload
  } = deps;

  async function parseAttachmentForGemini(att) {
    if (!att || !att.dataBase64) return null;
    const name = String(att.name || 'fichier').trim();
    const ext = (name.split('.').pop() || '').toLowerCase();
    const mime = String(att.mimeType || '').toLowerCase();
    const cleanB64 = String(att.dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (!buf.length) return null;

    // 1. Images & PDF -> Native Gemini Multimodal inlineData
    if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
      const m = mime.startsWith('image/') ? mime : (ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg'));
      return { kind: 'inline', label: `📷 ${name}`, inlineData: { mimeType: m, data: cleanB64 } };
    }
    if (mime === 'application/pdf' || ext === 'pdf') {
      return { kind: 'inline', label: `📄 ${name}`, inlineData: { mimeType: 'application/pdf', data: cleanB64 } };
    }

    // 2. Excel (.xlsx / .xls) -> Extract sheets & rows via ExcelJS
    if (ext === 'xlsx' || mime.includes('spreadsheetml')) {
      try {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        const parts = [`=== CONTENU FICHIER EXCEL : ${name} (${wb.worksheets.length} feuille(s)) ===`];
        wb.worksheets.slice(0, 5).forEach((ws) => {
          parts.push(`\n--- Feuille: ${ws.name} (${ws.rowCount} lignes) ---`);
          let count = 0;
          ws.eachRow({ includeEmpty: false }, (row) => {
            if (count >= 180) return;
            const vals = [];
            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
              let v = cell.value;
              if (v && typeof v === 'object') v = v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((r) => r.text).join('') : JSON.stringify(v));
              vals[colNumber - 1] = String(v == null ? '' : v).replace(/[\r\n|]+/g, ' ').trim();
            });
            parts.push('| ' + vals.join(' | ') + ' |');
            count++;
          });
          if (ws.rowCount > 180) parts.push(`... (${ws.rowCount - 180} lignes supplémentaires tronquées)`);
        });
        return { kind: 'text', label: `📊 ${name}`, text: parts.join('\n').slice(0, 28000) };
      } catch (e) {
        return { kind: 'text', label: `📊 ${name}`, text: `[Erreur lecture Excel ${name}: ${e.message}]` };
      }
    }

    // 3. Word (.docx) -> Extract XML paragraphs via JSZip
    if (ext === 'docx' || mime.includes('wordprocessingml')) {
      try {
        const zip = await JSZip.loadAsync(buf);
        const xmlFile = zip.file('word/document.xml');
        if (xmlFile) {
          const xml = await xmlFile.async('string');
          const txt = xml
            .replace(/<\/w:p>/g, '\n')
            .replace(/<\/w:tr>/g, '\n')
            .replace(/<\/w:tc>/g, ' | ')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          return { kind: 'text', label: `📝 ${name}`, text: `=== CONTENU DOCUMENT WORD : ${name} ===\n${txt.slice(0, 26000)}` };
        }
      } catch (e) {
        return { kind: 'text', label: `📝 ${name}`, text: `[Erreur lecture Word ${name}: ${e.message}]` };
      }
    }

    // 4. Plain text / CSV / JSON / Markdown / Code / Logs
    const textContent = buf.toString('utf8').replace(/\0/g, '').trim();
    if (textContent) {
      return { kind: 'text', label: `📎 ${name}`, text: `=== CONTENU FICHIER : ${name} ===\n${textContent.slice(0, 26000)}` };
    }
    return null;
  }

  async function generateImageTool(args) {
    const rawPrompt = String((args && args.prompt) || '').trim();
    if (!rawPrompt) return { error: 'Prompt image vide.' };
    const w = Math.min(1024, Math.max(512, Number(args.width) || 896));
    const h = Math.min(1024, Math.max(512, Number(args.height) || 576));
    const style = args.style ? (', ' + String(args.style)) : ', high quality, sharp details';
    const fullPrompt = rawPrompt + style;
    const seed = Math.floor(Math.random() * 999999);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}?width=${w}&height=${h}&nologo=true&seed=${seed}`;
    try {
      const r = await doFetch(url, { signal: AbortSignal.timeout(22000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const ab = await r.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.length < 2000) throw new Error('Image trop petite ou invalide.');
      const ct = String(r.headers.get('content-type') || 'image/jpeg').split(';')[0];
      const ext = ct.includes('png') ? 'png' : 'jpg';
      const filename = `Douroub_AI_Image_${Date.now().toString().slice(-6)}.${ext}`;
      const saved = storeDownload(buf, filename, ct);
      return {
        success: true,
        imageUrl: `${saved.downloadUrl}?inline=1`,
        downloadUrl: saved.downloadUrl,
        filename,
        width: w,
        height: h,
        prompt: rawPrompt
      };
    } catch (e) {
      return { error: `Génération d'image indisponible : ${e.message}` };
    }
  }

  async function webSearchTool(args) {
    const q = String((args && args.query) || '').trim();
    if (!q) return { error: 'Requête vide.' };
    const lang = ['fr', 'en', 'ar'].includes(String(args.lang || '').toLowerCase()) ? String(args.lang).toLowerCase() : 'fr';
    const results = [];

    await Promise.all([
      // 1. DuckDuckGo Instant Answer
      (async () => {
        try {
          const r = await doFetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { signal: AbortSignal.timeout(5500) });
          if (!r.ok) return;
          const j = await r.json();
          if (j.AbstractText) results.push({ source: j.AbstractSource || 'DuckDuckGo', title: j.Heading || q, snippet: j.AbstractText, url: j.AbstractURL || '' });
          (j.RelatedTopics || []).slice(0, 4).forEach((t) => {
            if (t && t.Text) results.push({ source: 'Web', title: t.Text.slice(0, 70), snippet: t.Text, url: t.FirstURL || '' });
          });
        } catch (_) {}
      })(),
      // 2. Wikipedia OpenSearch + Summary
      (async () => {
        try {
          const r = await doFetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=3&utf8=1&format=json`, { signal: AbortSignal.timeout(5500) });
          if (!r.ok) return;
          const j = await r.json();
          const hits = (j.query && j.query.search) || [];
          hits.forEach((h) => {
            const clean = String(h.snippet || '').replace(/<[^>]+>/g, '');
            results.push({ source: `Wikipedia (${lang})`, title: h.title, snippet: clean, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}` });
          });
        } catch (_) {}
      })()
    ]);

    return {
      query: q,
      resultCount: results.length,
      results: results.slice(0, 8),
      note: results.length ? 'Résultats web récupérés.' : 'Aucun extrait instantané trouvé — réponds directement avec tes connaissances générales expertes.'
    };
  }

  async function runFleetAnalyticsQuery(fleet, args) {
    const ds = String((args && args.dataset) || 'trucks').toLowerCase();
    const days = Math.max(1, Math.min(365, Number(args.days) || 30));
    const since = new Date(Date.now() - days * 86400000);
    let rows = [];

    if (ds === 'trucks') {
      rows = fleet.slice();
    } else if (ds === 'refuels' && Refuel) {
      rows = await Refuel.find({ timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(3000).lean();
    } else if (ds === 'maintenance' && Maintenance) {
      rows = await Maintenance.find({ date: { $gte: since }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).sort({ date: -1 }).limit(2000).lean();
    } else if (ds === 'zone_events' && ZoneEvent) {
      rows = await ZoneEvent.find({ entryTime: { $gte: since.getTime() } }).sort({ entryTime: -1 }).limit(3000).lean();
    } else if (ds === 'drivers' && Driver) {
      rows = await Driver.find({}).limit(500).lean();
    }

    // Optional dynamic filter
    if (args.filterField && args.filterValue !== undefined && args.filterValue !== '') {
      const f = String(args.filterField);
      const op = String(args.filterOp || 'contains').toLowerCase();
      const targetRaw = args.filterValue;
      const targetNum = parseFloat(targetRaw);
      const targetNorm = normStr(targetRaw);
      rows = rows.filter((r) => {
        const val = r && r[f];
        if (val === undefined || val === null) return false;
        const vn = parseFloat(val);
        if (op === 'gt') return Number.isFinite(vn) && vn > targetNum;
        if (op === 'gte') return Number.isFinite(vn) && vn >= targetNum;
        if (op === 'lt') return Number.isFinite(vn) && vn < targetNum;
        if (op === 'lte') return Number.isFinite(vn) && vn <= targetNum;
        if (op === 'eq') return normStr(val) === targetNorm || (Number.isFinite(vn) && Number.isFinite(targetNum) && vn === targetNum);
        return normStr(val).includes(targetNorm);
      });
    }

    // Optional Group-By + Aggregation
    const limit = Math.max(1, Math.min(50, Number(args.limit) || 25));
    if (args.groupBy) {
      const gField = String(args.groupBy);
      const metric = String(args.metric || 'count').toLowerCase();
      const mField = String(args.metricField || '');
      const buckets = new Map();
      rows.forEach((r) => {
        const key = String((r && r[gField]) ?? 'Non défini');
        if (!buckets.has(key)) buckets.set(key, { key, count: 0, sum: 0, min: Infinity, max: -Infinity });
        const b = buckets.get(key);
        b.count++;
        const v = mField ? (parseFloat(r && r[mField]) || 0) : 1;
        b.sum += v;
        if (v < b.min) b.min = v;
        if (v > b.max) b.max = v;
      });
      const groups = Array.from(buckets.values()).map((b) => ({
        group: b.key,
        count: b.count,
        value: metric === 'sum' ? Math.round(b.sum * 100) / 100
          : (metric === 'avg' ? Math.round((b.sum / b.count) * 100) / 100
          : (metric === 'min' ? (Number.isFinite(b.min) ? b.min : 0)
          : (metric === 'max' ? (Number.isFinite(b.max) ? b.max : 0) : b.count)))
      }));
      const dir = String(args.sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
      groups.sort((a, b) => (a.value - b.value) * dir);
      return { dataset: ds, days, matchedRows: rows.length, groupBy: gField, metric, metricField: mField || null, groups: groups.slice(0, limit) };
    }

    // Optional sort on flat rows
    if (args.sortBy) {
      const sf = String(args.sortBy);
      const dir = String(args.sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        const av = parseFloat(a && a[sf]), bv = parseFloat(b && b[sf]);
        if (Number.isFinite(av) && Number.isFinite(bv)) return (av - bv) * dir;
        return String((a && a[sf]) || '').localeCompare(String((b && b[sf]) || '')) * dir;
      });
    }

    return {
      dataset: ds,
      days,
      matchedRows: rows.length,
      sample: rows.slice(0, limit).map((r) => {
        const copy = {};
        Object.keys(r || {}).slice(0, 14).forEach((k) => { if (k !== '_id' && k !== '__v' && k !== 'raw') copy[k] = r[k]; });
        return copy;
      })
    };
  }

  return {
    parseAttachmentForGemini,
    generateImageTool,
    webSearchTool,
    runFleetAnalyticsQuery
  };
}

return { createOpenTools };
})();

// ─── SUBMODULE: ai-tools-extra.js ───────────────────────────────────────────────────
const _aiToolsExtraMod = (() => {
/**
 * ai-tools-extra.js — Advanced Fleet Intelligence Helpers for Douroub AI
 * Provides: Real OSRM road distance/ETA, 360° Full Truck Dossier,
 * Station/City Refuel Counter, Wilaya/Region Visit Analyzer (GPS + ZoneEvents),
 * Expiring Documents, Repair Orders, Transport Reports & Multi-Sheet Dossier Excel.
 */
const ExcelJS = require('exceljs');

function create(ctx) {
  const {
    ALGERIA_CITIES, normStr, haversineKm, resolveDestination, filterTrucksByNames,
    Refuel, Maintenance, ZoneEvent, SpeedViolation, RepairOrder, VehicleReference,
    TransportReportEntry, getSettings, resolveLocationName, fetchGpsHistoryWindow,
    parseGpsDateTimeFlexible, doFetch, storeDownload
  } = ctx;

  const roadCache = new Map();

  async function getRoadDistanceKm(lat1, lng1, lat2, lng2) {
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite) || (lat1 === 0 && lng1 === 0)) {
      return { km: 0, hours: 0, source: 'none' };
    }
    const key = `${lat1.toFixed(2)},${lng1.toFixed(2)}>${lat2.toFixed(2)},${lng2.toFixed(2)}`;
    const cached = roadCache.get(key);
    if (cached && cached.exp > Date.now()) return cached.val;

    const crow = haversineKm(lat1, lng1, lat2, lng2);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=false`;
      const r = await doFetch(url, { signal: AbortSignal.timeout(4500) });
      if (r.ok) {
        const j = await r.json();
        const route = j && j.routes && j.routes[0];
        if (route && route.distance > 0) {
          const val = {
            km: Math.round(route.distance / 1000),
            hours: +((route.duration / 3600) * 1.18).toFixed(1), // Heavy truck factor
            source: 'osrm-road'
          };
          roadCache.set(key, { val, exp: Date.now() + 30 * 60000 });
          return val;
        }
      }
    } catch (_) {}
    const estKm = Math.round(crow * 1.24);
    const val = { km: estKm, hours: +(estKm / 65).toFixed(1), source: 'estimated' };
    roadCache.set(key, { val, exp: Date.now() + 10 * 60000 });
    return val;
  }

  function nearestCityLabel(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return 'Inconnu';
    const custom = resolveLocationName ? resolveLocationName(lat, lng) : '';
    if (custom && custom !== 'En route' && custom !== 'Station Externe') return custom;
    let best = null, bestD = Infinity;
    for (const c of ALGERIA_CITIES) {
      const d = haversineKm(lat, lng, c.lat, c.lng);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best ? (bestD <= 20 ? best.n : `Près de ${best.n} (${Math.round(bestD)} km)`) : `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
  }

  // 1. Query refuels filtered by station/city/wilaya (e.g. "how many refills in Station Batna?")
  async function queryRefuelsByLocation(fleet, args) {
    const days = Math.max(1, Math.min(730, Number(args.days) || 365));
    const since = new Date(Date.now() - days * 86400000);
    const locQ = normStr(args.locationQuery || '');
    const dest = locQ ? resolveDestination(args.locationQuery) : null;
    const radiusKm = Math.max(2, Math.min(120, Number(args.radiusKm) || (dest && dest.type === 'site' ? 3 : 28)));

    const targetTrucks = Array.isArray(args.truckNames) && args.truckNames.length
      ? filterTrucksByNames(fleet, args.truckNames) : [];
    const targetIds = new Set(targetTrucks.map((t) => String(t.deviceId)));

    const query = { timestamp: { $gte: since } };
    if (targetIds.size) query.deviceId = { $in: Array.from(targetIds) };
    const docs = await Refuel.find(query).sort({ timestamp: -1 }).limit(10000).lean();

    const matched = [];
    for (const r of docs) {
      const liters = Math.round(Number(r.addedLiters) || 0);
      if (liters < 40) continue;
      const lat = parseFloat(r.lat) || 0;
      const lng = parseFloat(r.lng) || 0;
      const locTxt = `${r.locationName || ''} ${r.locationRaw || ''} ${nearestCityLabel(lat, lng)}`;
      let hit = !locQ;
      if (locQ) {
        if (normStr(locTxt).includes(locQ)) hit = true;
        else if (dest && lat && lng && haversineKm(lat, lng, dest.lat, dest.lng) <= radiusKm) hit = true;
      }
      if (hit) {
        matched.push({
          truck: r.truckName || r.deviceId,
          date: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
          addedLiters: liters,
          oldLevel: Math.round(r.oldLevel || 0),
          newLevel: Math.round(r.newLevel || 0),
          location: r.locationName || r.locationRaw || nearestCityLabel(lat, lng),
          source: r.source || 'auto'
        });
      }
    }

    const totalLiters = matched.reduce((s, x) => s + x.addedLiters, 0);
    const byTruck = {};
    matched.forEach((m) => {
      if (!byTruck[m.truck]) byTruck[m.truck] = { truck: m.truck, count: 0, totalLiters: 0 };
      byTruck[m.truck].count++;
      byTruck[m.truck].totalLiters += m.addedLiters;
    });

    return {
      locationQuery: args.locationQuery || 'Tous lieux',
      days,
      matchCount: matched.length,
      totalLiters,
      byTruck: Object.values(byTruck).sort((a, b) => b.count - a.count),
      recentRefuels: matched.slice(0, 35)
    };
  }

  // 2. Analyze how many times truck(s) accessed a wilaya / region / zone (ZoneEvents + Raw GPS History!)
  async function analyzeRegionVisits(fleet, args) {
    const regionStr = String(args.region || args.destination || '').trim();
    const dest = resolveDestination(regionStr);
    if (!dest) return { error: `Région/Ville "${regionStr}" introuvable.` };
    const days = Math.max(1, Math.min(90, Number(args.days) || 30));
    const radiusKm = Math.max(2, Math.min(120, Number(args.radiusKm) || (dest.type === 'site' ? 3 : 28)));
    const now = Date.now(), startMs = now - days * 86400000;

    const targets = filterTrucksByNames(fleet, args.truckNames).slice(0, 10);
    if (!targets.length) return { error: 'Aucun camion trouvé.' };

    const regNorm = normStr(dest.name);
    const zoneDocs = await ZoneEvent.find({
      deviceId: { $in: targets.map((t) => String(t.deviceId)) },
      entryTime: { $gte: startMs }
    }).sort({ entryTime: -1 }).lean();

    const s = (getSettings && getSettings()) || {};
    const customLocs = Array.isArray(s.customLocations) ? s.customLocations : [];
    const regionZoneNames = new Set(customLocs.filter((z) => {
      if (normStr(`${z.name} ${z.wilaya || ''}`).includes(regNorm)) return true;
      return haversineKm(parseFloat(z.lat), parseFloat(z.lng), dest.lat, dest.lng) <= radiusKm;
    }).map((z) => z.name));

    const report = [];
    const parseTs = typeof parseGpsDateTimeFlexible === 'function' ? parseGpsDateTimeFlexible : (v) => new Date(v).getTime();

    for (const t of targets) {
      const visits = [];
      // A. From ZoneEvents in that region
      zoneDocs.filter((z) => String(z.deviceId) === String(t.deviceId) && (regionZoneNames.has(z.zoneName) || normStr(z.zoneName).includes(regNorm)))
        .forEach((z) => {
          visits.push({
            entryMs: z.entryTime,
            exitMs: z.exitTime || z.entryTime,
            durationMin: z.durationMinutes || (z.exitTime ? Math.round((z.exitTime - z.entryTime) / 60000) : 0),
            place: z.zoneName,
            source: 'zone-event'
          });
        });

      // B. From Raw GPS history (scan up to 14 days chunks to catch transits even outside custom zones!)
      if (typeof fetchGpsHistoryWindow === 'function' && targets.length <= 4) {
        const gpsSpanStart = Math.max(startMs, now - Math.min(days, 21) * 86400000);
        try {
          const raw = await fetchGpsHistoryWindow(String(t.deviceId), gpsSpanStart, now, 2);
          const pts = (Array.isArray(raw) ? raw : []).map((m) => {
            const isArr = Array.isArray(m);
            return {
              t: parseTs(isArr ? m[0] : (m.dt_tracker || m.dt_server || m.time || m.timestamp)),
              lat: parseFloat(isArr ? m[1] : m.lat),
              lng: parseFloat(isArr ? m[2] : m.lng)
            };
          }).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0)
            .sort((a, b) => a.t - b.t);

          let cur = null;
          for (const p of pts) {
            const inside = haversineKm(p.lat, p.lng, dest.lat, dest.lng) <= radiusKm;
            if (inside) {
              if (!cur) cur = { entryMs: p.t, exitMs: p.t };
              else cur.exitMs = p.t;
            } else if (cur) {
              if (p.t - cur.exitMs > 2 * 3600000) {
                visits.push({
                  entryMs: cur.entryMs, exitMs: cur.exitMs,
                  durationMin: Math.max(1, Math.round((cur.exitMs - cur.entryMs) / 60000)),
                  place: `Région ${dest.name}`, source: 'gps-track'
                });
                cur = null;
              }
            }
          }
          if (cur) {
            visits.push({
              entryMs: cur.entryMs, exitMs: cur.exitMs,
              durationMin: Math.max(1, Math.round((cur.exitMs - cur.entryMs) / 60000)),
              place: `Région ${dest.name}`, source: 'gps-track'
            });
          }
        } catch (_) {}
      }

      // Deduplicate overlapping visits (within 4 hours)
      visits.sort((a, b) => a.entryMs - b.entryMs);
      const merged = [];
      for (const v of visits) {
        const last = merged[merged.length - 1];
        if (last && v.entryMs <= last.exitMs + 4 * 3600000) {
          last.exitMs = Math.max(last.exitMs, v.exitMs);
          last.durationMin = Math.max(last.durationMin, Math.round((last.exitMs - last.entryMs) / 60000));
          if (v.source === 'zone-event') last.place = v.place;
        } else {
          merged.push({ ...v });
        }
      }

      report.push({
        truck: t.name,
        visitCount: merged.length,
        totalHoursInRegion: +(merged.reduce((a, v) => a + (v.durationMin || 0), 0) / 60).toFixed(1),
        visits: merged.reverse().slice(0, 25).map((v) => ({
          entry: new Date(v.entryMs).toLocaleString('fr-FR'),
          exit: new Date(v.exitMs).toLocaleString('fr-FR'),
          durationMin: v.durationMin,
          place: v.place
        }))
      });
    }

    return {
      region: dest.name,
      radiusKm,
      days,
      totalVisitsAcrossTrucks: report.reduce((s, r) => s + r.visitCount, 0),
      trucks: report
    };
  }

  // 3. 360° Full Truck Dossier (Vidange history + Total Gasoil + Maintenance + Docs + Orders + Speeding)
  async function getFullTruckDossier(fleet, truckName, days = 365) {
    const matches = filterTrucksByNames(fleet, [truckName]);
    if (!matches.length) return { error: `Camion "${truckName}" introuvable.` };
    const t = matches[0];
    const since = new Date(Date.now() - Math.max(1, Math.min(1095, Number(days) || 365)) * 86400000);
    const id = String(t.deviceId);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);

    const [maintAll, refuelsAll, repairOrders, docs, speeds, zoneEvs] = await Promise.all([
      Maintenance.find({ $or: [{ deviceId: id }, { truckName: t.name }], status: { $nin: ['annule', 'annulé', 'cancelled'] } }).sort({ date: -1 }).limit(300).lean(),
      Refuel.find({ $or: [{ deviceId: id }, { truckName: t.name }], timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(2000).lean(),
      RepairOrder ? RepairOrder.find({ $or: [{ deviceId: id }, { truckName: t.name }] }).sort({ createdAt: -1 }).limit(50).lean() : [],
      VehicleReference ? VehicleReference.find({ deviceId: id }).lean() : [],
      SpeedViolation ? SpeedViolation.find({ $or: [{ deviceId: id }, { truckName: t.name }], timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(100).lean() : [],
      ZoneEvent.find({ deviceId: id, entryTime: { $gte: since.getTime() } }).sort({ entryTime: -1 }).limit(100).lean()
    ]);

    const vidanges = maintAll.filter((m) => /vidange/i.test(String(m.type || '')));
    const otherMaint = maintAll.filter((m) => !/vidange/i.test(String(m.type || '')));
    const validRefuels = refuelsAll.filter((r) => (Number(r.addedLiters) || 0) >= 40);
    const totalGasoilL = validRefuels.reduce((a, r) => a + Math.round(Number(r.addedLiters) || 0), 0);
    const byStation = {};
    validRefuels.forEach((r) => {
      const loc = r.locationName || r.locationRaw || nearestCityLabel(parseFloat(r.lat), parseFloat(r.lng));
      if (!byStation[loc]) byStation[loc] = { location: loc, count: 0, liters: 0 };
      byStation[loc].count++;
      byStation[loc].liters += Math.round(Number(r.addedLiters) || 0);
    });

    const now = Date.now();
    const docList = docs.map((d) => {
      const daysLeft = Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000);
      return { name: d.refName, number: d.refNumber || '', expiry: new Date(d.expiryDate).toLocaleDateString('fr-FR'), daysLeft, status: daysLeft < 0 ? 'EXPIRÉ' : (daysLeft <= (d.reminderDays || 30) ? 'BIENTÔT' : 'VALIDE') };
    });

    return {
      truck: {
        name: t.name, deviceId: id, immatriculation: t.immatriculation, driver: t.driverName,
        phone: t.driverPhone, trailer: t.trailer, status: t.status, speed: t.speed,
        location: t.location, fuelLiters: t.fuelLiters, fuelPercent: t.fuelPercent,
        autonomyKm: t.autonomyKm, odometer: t.odometer,
        vidangeNextKm: t.vidangeNextKm, vidangeKmLeft: t.vidangeKmLeft, vidangeOverdue: t.vidangeOverdue
      },
      vidangeSummary: {
        totalVidanges: vidanges.length,
        totalVidangeCostDA: vidanges.reduce((a, m) => a + (Number(m.cost) || 0), 0),
        history: vidanges.slice(0, 30).map((m) => ({
          id: String(m._id), date: m.date ? new Date(m.date).toLocaleDateString('fr-FR') : '',
          odometer: Math.round(m.odometer || 0), location: m.location || '', cost: Number(m.cost) || 0, note: m.note || ''
        }))
      },
      gasoilSummary: {
        periodDays: days,
        refuelCount: validRefuels.length,
        totalLiters: totalGasoilL,
        estimatedCostDA: Math.round(totalGasoilL * priceL),
        avgPerFillLiters: validRefuels.length ? Math.round(totalGasoilL / validRefuels.length) : 0,
        byStation: Object.values(byStation).sort((a, b) => b.liters - a.liters).slice(0, 15)
      },
      otherMaintenanceCount: otherMaint.length,
      otherMaintenanceCostDA: otherMaint.reduce((a, m) => a + (Number(m.cost) || 0), 0),
      repairOrdersCount: repairOrders.length,
      recentRepairOrders: repairOrders.slice(0, 10).map((o) => ({ ref: o.reference, type: o.interventionType, garage: o.garage, status: o.status, cost: o.estimatedCostDzd || 0, date: o.date })),
      documents: docList,
      speedingCount: speeds.length,
      recentZones: zoneEvs.slice(0, 15).map((z) => ({ zone: z.zoneName, entry: new Date(z.entryTime).toLocaleString('fr-FR'), durationMin: z.durationMinutes || 0 }))
    };
  }

  // 4. Multi-Sheet Dossier / Docs / Orders Excel Exporter
  async function buildExtraExcel(type, args, fleet) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Douroub FleetOS AI';
    const styleHdr = (row, argb) => {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb || 'FF0284C7' } };
      row.alignment = { vertical: 'middle', horizontal: 'center' };
      row.height = 24;
    };

    if (type === 'truck_full_dossier' && args.truckNames && args.truckNames[0]) {
      const dos = await getFullTruckDossier(fleet, args.truckNames[0], args.days || 365);
      if (dos.error) return dos;
      const ws1 = wb.addWorksheet('Synthèse Camion');
      ws1.columns = [{ header: 'Champ', key: 'k', width: 28 }, { header: 'Valeur', key: 'v', width: 36 }];
      styleHdr(ws1.getRow(1), 'FF4F46E5');
      ws1.addRows([
        { k: 'Camion', v: dos.truck.name }, { k: 'Immatriculation', v: dos.truck.immatriculation },
        { k: 'Chauffeur', v: `${dos.truck.driver} ${dos.truck.phone}` }, { k: 'Position Actuelle', v: dos.truck.location },
        { k: 'Odomètre (km)', v: dos.truck.odometer }, { k: 'Carburant Actuel', v: `${dos.truck.fuelLiters} L (${dos.truck.fuelPercent}%)` },
        { k: 'Prochaine Vidange (km)', v: `${dos.truck.vidangeNextKm} (Reste: ${dos.truck.vidangeKmLeft} km)` },
        { k: 'Total Vidanges Enregistrées', v: dos.vidangeSummary.totalVidanges },
        { k: `Total Gasoil (${dos.gasoilSummary.periodDays}j)`, v: `${dos.gasoilSummary.totalLiters} L (${dos.gasoilSummary.refuelCount} pleins)` },
        { k: 'Coût Gasoil Estimé (DA)', v: dos.gasoilSummary.estimatedCostDA }
      ]);

      const ws2 = wb.addWorksheet('Historique Vidanges');
      ws2.columns = [{ header: 'Date', key: 'date', width: 16 }, { header: 'Km', key: 'odometer', width: 14 }, { header: 'Atelier', key: 'location', width: 26 }, { header: 'Coût (DA)', key: 'cost', width: 14 }, { header: 'Note', key: 'note', width: 32 }];
      styleHdr(ws2.getRow(1), 'FFD97706');
      dos.vidangeSummary.history.forEach((h) => ws2.addRow(h));

      const ws3 = wb.addWorksheet('Gasoil par Station');
      ws3.columns = [{ header: 'Station / Ville', key: 'location', width: 30 }, { header: 'Nb Pleins', key: 'count', width: 12 }, { header: 'Volume (L)', key: 'liters', width: 16 }];
      styleHdr(ws3.getRow(1), 'FF059669');
      dos.gasoilSummary.byStation.forEach((s) => ws3.addRow(s));

      const buf = await wb.xlsx.writeBuffer();
      const saved = storeDownload(Buffer.from(buf), `Dossier_Complet_${dos.truck.name}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      return { success: true, ...saved, rowCount: dos.vidangeSummary.history.length + dos.gasoilSummary.byStation.length };
    }

    if (type === 'region_visits' && (args.region || args.destination)) {
      const rep = await analyzeRegionVisits(fleet, { region: args.region || args.destination, truckNames: args.truckNames, days: args.days || 30 });
      if (rep.error) return rep;
      const ws = wb.addWorksheet(`Accès ${rep.region}`.slice(0, 30));
      ws.columns = [{ header: 'Camion', key: 'truck', width: 14 }, { header: 'Entrée', key: 'entry', width: 22 }, { header: 'Sortie', key: 'exit', width: 22 }, { header: 'Durée (min)', key: 'durationMin', width: 14 }, { header: 'Lieu', key: 'place', width: 28 }];
      styleHdr(ws.getRow(1), 'FF0284C7');
      let count = 0;
      (rep.trucks || []).forEach((tr) => tr.visits.forEach((v) => { ws.addRow({ truck: tr.truck, ...v }); count++; }));
      const buf = await wb.xlsx.writeBuffer();
      const saved = storeDownload(Buffer.from(buf), `Rapport_Region_${rep.region.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      return { success: true, ...saved, rowCount: count };
    }

    if (type === 'documents_expiry') {
      const docs = VehicleReference ? await VehicleReference.find({}).lean() : [];
      const ws = wb.addWorksheet('Documents Véhicules');
      ws.columns = [{ header: 'Camion', key: 't', width: 16 }, { header: 'Document', key: 'n', width: 24 }, { header: 'Numéro', key: 'num', width: 18 }, { header: 'Expiration', key: 'exp', width: 16 }, { header: 'Jours Restants', key: 'd', width: 16 }, { header: 'Statut', key: 'st', width: 14 }];
      styleHdr(ws.getRow(1), 'FFDC2626');
      const now = Date.now();
      docs.forEach((d) => {
        const dl = Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000);
        ws.addRow({ t: d.truckName || d.deviceId, n: d.refName, num: d.refNumber || '', exp: new Date(d.expiryDate).toLocaleDateString('fr-FR'), d: dl, st: dl < 0 ? 'EXPIRÉ' : (dl <= (d.reminderDays || 30) ? 'BIENTÔT' : 'VALIDE') });
      });
      const buf = await wb.xlsx.writeBuffer();
      const saved = storeDownload(Buffer.from(buf), `Documents_Flotte_${new Date().toISOString().slice(0, 10)}.xlsx`);
      return { success: true, ...saved, rowCount: docs.length };
    }
    return null;
  }

  // 5. Morning Briefing / Daily Executive Digest
  async function getMorningBriefing(fleet) {
    const now = Date.now(), yday = new Date(now - 24 * 3600000);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const [ref24, openMaint, docs] = await Promise.all([
      Refuel.find({ timestamp: { $gte: yday } }).lean(),
      Maintenance.find({ status: 'en_cours' }).limit(40).lean(),
      VehicleReference ? VehicleReference.find({}).lean() : []
    ]);
    const validRef = ref24.filter((r) => (Number(r.addedLiters) || 0) >= 40);
    const vol24 = validRef.reduce((a, r) => a + Math.round(Number(r.addedLiters) || 0), 0);
    const expDocs = docs.filter((d) => Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000) <= 15);
    const moving = fleet.filter((t) => t.status === 'moving');
    const available = fleet.filter((t) => t.situation !== 'panne' && t.situation !== 'maintenance');
    const overdue = fleet.filter((t) => t.vidangeOverdue).sort((a, b) => a.vidangeKmLeft - b.vidangeKmLeft);
    const critFuel = fleet.filter((t) => t.isCriticalFuel || t.isLowFuel);
    return {
      date: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      fleetTotal: fleet.length,
      availabilityPct: fleet.length ? Math.round((available.length / fleet.length) * 100) : 0,
      moving: moving.length, stopped: fleet.filter((t) => t.status === 'stopped').length,
      gpsCut: fleet.filter((t) => t.status === 'gps_cut').length,
      last24hRefuels: validRef.length, last24hGasoilLiters: vol24, last24hCostDA: Math.round(vol24 * priceL),
      overdueVidangeCount: overdue.length, topOverdueTrucks: overdue.slice(0, 6).map((t) => ({ name: t.name, kmLate: Math.abs(t.vidangeKmLeft), location: t.location })),
      lowFuelCount: critFuel.length, lowFuelTrucks: critFuel.slice(0, 6).map((t) => ({ name: t.name, fuelL: t.fuelLiters, pct: t.fuelPercent, location: t.location })),
      openAtelierCount: openMaint.length, openAtelierTrucks: openMaint.slice(0, 8).map((m) => ({ truck: m.truckName, type: m.type, zone: m.location })),
      expiringDocs15dCount: expDocs.length, expiringDocs: expDocs.slice(0, 8).map((d) => ({ truck: d.truckName, doc: d.refName, expiry: new Date(d.expiryDate).toLocaleDateString('fr-FR') }))
    };
  }

  // 6. Smart Best Truck Recommender for a Mission
  async function recommendBestTruckForMission(fleet, args) {
    const dest = resolveDestination(args.destination);
    if (!dest) return { error: `Destination "${args.destination}" introuvable.` };
    const rt = !!args.roundTrip, mult = rt ? 2 : 1;
    const scored = fleet.filter((t) => t.lat && t.lng).map((t) => {
      const distKm = Math.round(haversineKm(t.lat, t.lng, dest.lat, dest.lng) * 1.24 * mult);
      const neededL = Math.round((distKm / 100) * t.consumptionL100);
      const surplusL = t.fuelLiters - (neededL + t.securityMargin);
      let score = 100;
      const flags = [];
      if (t.situation === 'panne' || t.situation === 'maintenance') { score -= 55; flags.push(`Indisponible (${t.situation})`); }
      if (t.status === 'gps_cut') { score -= 30; flags.push('Coupure GPS'); }
      if (t.vidangeOverdue) { score -= 28; flags.push(`Vidange en retard (${Math.abs(t.vidangeKmLeft)} km)`); }
      else if (t.vidangeAlert) { score -= 12; flags.push('Vidange proche'); }
      if (surplusL < 0) { score -= Math.min(25, Math.round(Math.abs(surplusL) / 15)); flags.push(`Besoin +${Math.abs(surplusL)}L`); }
      score -= Math.min(35, Math.round(distKm / 40));
      return {
        truck: t.name, score: Math.max(5, Math.min(100, score)), driver: t.driverName || '—', phone: t.driverPhone || '',
        location: t.location, status: t.status, distKm, neededL, fuelLiters: t.fuelLiters,
        toAddL: Math.max(0, -surplusL), flags
      };
    }).sort((a, b) => b.score - a.score);
    return { destination: dest.name, roundTrip: rt, topRecommendations: scored.slice(0, Math.min(8, Number(args.topN) || 5)) };
  }

  // 7. Side-by-Side Truck Comparator
  async function compareTrucks(fleet, args) {
    const days = Math.max(1, Math.min(365, Number(args.days) || 30));
    const targets = filterTrucksByNames(fleet, args.truckNames).slice(0, 6);
    if (!targets.length) return { error: 'Précisez au moins 2 camions à comparer (ex: T001, T002).' };
    const since = new Date(Date.now() - days * 86400000);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const ids = targets.map((t) => String(t.deviceId));
    const [refuels, maints, speeds] = await Promise.all([
      Refuel.find({ deviceId: { $in: ids }, timestamp: { $gte: since } }).lean(),
      Maintenance.find({ deviceId: { $in: ids }, date: { $gte: since }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).lean(),
      SpeedViolation ? SpeedViolation.find({ deviceId: { $in: ids }, timestamp: { $gte: since } }).lean() : []
    ]);
    return {
      periodDays: days,
      comparison: targets.map((t) => {
        const id = String(t.deviceId);
        const trRef = refuels.filter((r) => String(r.deviceId) === id && (Number(r.addedLiters) || 0) >= 40);
        const totL = trRef.reduce((a, r) => a + Math.round(Number(r.addedLiters) || 0), 0);
        const trMaint = maints.filter((m) => String(m.deviceId) === id);
        const maintCost = trMaint.reduce((a, m) => a + (Number(m.cost) || 0), 0);
        return {
          truck: t.name, driver: t.driverName || '—', location: t.location,
          fuelNowL: t.fuelLiters, autonomyKm: t.autonomyKm, odometer: t.odometer,
          vidangeKmLeft: t.vidangeKmLeft, refuelCount: trRef.length, totalGasoilL: totL,
          gasoilCostDA: Math.round(totL * priceL), maintCount: trMaint.length, maintCostDA: maintCost,
          totalCostDA: Math.round(totL * priceL) + maintCost,
          speedingCount: speeds.filter((sp) => String(sp.deviceId) === id).length
        };
      })
    };
  }

  // 8. Fleet Total Cost & ROI Summary (Gasoil + Maintenance + Repair Orders)
  async function getFleetCostSummary(fleet, args) {
    const days = Math.max(1, Math.min(365, Number(args.days) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const [refuels, maints, orders] = await Promise.all([
      Refuel.find({ timestamp: { $gte: since } }).lean(),
      Maintenance.find({ date: { $gte: since }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).lean(),
      RepairOrder ? RepairOrder.find({ createdAt: { $gte: since } }).lean() : []
    ]);
    const byT = {};
    const ensure = (k) => { if (!byT[k]) byT[k] = { truck: k, gasoilL: 0, gasoilDA: 0, maintDA: 0, orderDA: 0 }; return byT[k]; };
    refuels.forEach((r) => { const l = Math.round(Number(r.addedLiters) || 0); if (l >= 40) { const e = ensure(r.truckName || r.deviceId); e.gasoilL += l; e.gasoilDA += Math.round(l * priceL); } });
    maints.forEach((m) => { const e = ensure(m.truckName || m.deviceId); e.maintDA += Math.round(Number(m.cost) || 0); });
    orders.forEach((o) => { const e = ensure(o.truckName || o.deviceId); e.orderDA += Math.round(Number(o.estimatedCostDzd) || 0); });
    const rows = Object.values(byT).map((r) => ({ ...r, totalDA: r.gasoilDA + r.maintDA + r.orderDA })).sort((a, b) => b.totalDA - a.totalDA);
    return {
      periodDays: days,
      totalGasoilL: rows.reduce((a, r) => a + r.gasoilL, 0),
      totalGasoilDA: rows.reduce((a, r) => a + r.gasoilDA, 0),
      totalMaintDA: rows.reduce((a, r) => a + r.maintDA, 0),
      totalOrderDA: rows.reduce((a, r) => a + r.orderDA, 0),
      grandTotalDA: rows.reduce((a, r) => a + r.totalDA, 0),
      topCostTrucks: rows.slice(0, 15)
    };
  }

  return {
    getRoadDistanceKm, nearestCityLabel, queryRefuelsByLocation, analyzeRegionVisits,
    getFullTruckDossier, buildExtraExcel, getMorningBriefing, recommendBestTruckForMission,
    compareTrucks, getFleetCostSummary
  };
}

return { create };
})();

// ─── SUBMODULE: ai-actions-engine.js ───────────────────────────────────────────────────
const _aiActionsEngineMod = (() => {
/**
 * ai-actions-engine.js — Autonomous AI Write & Deterministic Bulk Excel/Folder/ZIP/OCR Engine
 * - Parses 100% of rows from .xlsx, .csv, and .zip archives (zero truncation, RAM-capped)
 * - Strict Truck Matching: Chassis (exact or unique VIN suffix) -> Immatriculation -> Truck Code
 * - Smart Upsert: auto-creates missing VehicleReference docs & Drivers on matched trucks; NEVER creates fake GPS trucks
 * - Dry-Run Preview Cards -> 1-Click Confirm (Superuser OTP required for bulk/Excel) -> 30-day "Safety backup before change" -> 1-Click Undo
 */
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

function normKey(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}
function normCode(s) {
  const m = String(s || '').toLowerCase().replace(/\s+/g, '').match(/^t0*(\d+)$/);
  return m ? ('t' + parseInt(m[1], 10)) : '';
}
function fmtDateFr(d) {
  if (!d) return '—';
  const dt = d instanceof Date ? d : new Date(d);
  return isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function parseSmartDate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date && !isNaN(raw.getTime())) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw > 20000 && raw < 80000) {
      // Excel serial date (days since 1899-12-30)
      return new Date(Math.round((raw - 25569) * 86400 * 1000));
    }
    if (raw > 1e11) return new Date(raw);
    return null;
  }
  const s = String(raw).trim();
  if (!s) return null;
  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
  if (dmy) {
    let yr = parseInt(dmy[3], 10);
    if (yr < 100) yr += 2000;
    const mo = parseInt(dmy[2], 10) - 1;
    const dy = parseInt(dmy[1], 10);
    const dt = new Date(Date.UTC(yr, mo, dy, 12, 0, 0));
    if (!isNaN(dt.getTime()) && dt.getUTCMonth() === mo) return dt;
  }
  // YYYY-MM-DD
  const ymd = s.match(/^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})/);
  if (ymd) {
    const dt = new Date(Date.UTC(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10), 12, 0, 0));
    if (!isNaN(dt.getTime())) return dt;
  }
  // MM/YYYY -> last day of that month
  const my = s.match(/^(\d{1,2})[/.\-](\d{4})$/);
  if (my) {
    const dt = new Date(Date.UTC(parseInt(my[2], 10), parseInt(my[1], 10), 0, 12, 0, 0));
    if (!isNaN(dt.getTime())) return dt;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

function parseCsvText(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (!lines.length) return { headers: [], rows: [] };
  const first = lines[0];
  const delim = (first.split(';').length > first.split(',').length) ? ';' : ',';
  const splitRow = (line) => {
    const out = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === delim && !inQ) {
        out.push(cur.trim()); cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitRow(lines[0]).map((h, i) => h || `Col_${i + 1}`);
  const rows = [];
  for (let r = 1; r < lines.length && rows.length < 3000; r++) {
    const vals = splitRow(lines[r]);
    if (!vals.some(Boolean)) continue;
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = vals[idx] != null ? vals[idx] : ''; });
    rows.push(obj);
  }
  return { headers, rows };
}

function disambiguateHeaders(rawHeaders) {
  const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const counts = {};
  rawHeaders.forEach((h) => { const k = norm(h); if (k) counts[k] = (counts[k] || 0) + 1; });
  let section = '';
  const used = new Set();
  return rawHeaders.map((raw, i) => {
    const base = String(raw || '').trim() || `Col_${i + 1}`;
    const k = norm(base);
    if (/^(camion|tracteur|vehicule|truck|flotte|engin)\b/.test(k)) section = 'Camion';
    else if (/^(remorque|semi|trailer|citerne)\b/.test(k)) section = 'Remorque';
    else if (/^(chauffeur|conducteur|driver)\b/.test(k)) section = 'Chauffeur';
    let out = base;
    if (counts[k] > 1 && section && norm(base).indexOf(norm(section)) < 0) {
      out = `${base} ${section}`;
    }
    if (used.has(out)) {
      let n = 2;
      while (used.has(`${out}_${n}`)) n++;
      out = `${out}_${n}`;
    }
    used.add(out);
    return out;
  });
}

async function parseWorkbookBuffer(buf, filename) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const tables = [];
  wb.worksheets.slice(0, 8).forEach((ws) => {
    let headerRowIdx = -1;
    let headers = [];
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row, rIdx) => {
      if (rows.length >= 3000) return;
      const vals = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        let v = cell.value;
        if (v instanceof Date) vals[colNumber - 1] = v;
        else if (v && typeof v === 'object') {
          v = v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((r) => r.text).join('') : '');
          vals[colNumber - 1] = v instanceof Date ? v : String(v == null ? '' : v).trim();
        } else {
          vals[colNumber - 1] = v == null ? '' : (typeof v === 'number' ? v : String(v).trim());
        }
      });
      const strVals = vals.map((x) => (x instanceof Date ? x.toISOString().slice(0, 10) : String(x == null ? '' : x).trim()));
      const nonEmptyVals = strVals.filter((x) => x !== '');
      const uniqueNonEmpty = new Set(nonEmptyVals).size;
      if (headerRowIdx < 0) {
        // Skip merged title/date banners (e.g. A1:K1 repeating "12/29/2026" -> uniqueNonEmpty === 1)
        const hasTextHeader = nonEmptyVals.some((x) => /[a-zA-Z\u00C0-\u024F\u0600-\u06FF]{2,}/.test(x));
        if (uniqueNonEmpty >= 2 && hasTextHeader) {
          headerRowIdx = rIdx;
          headers = disambiguateHeaders(strVals.map((h, i) => h || `Col_${i + 1}`));
        }
        return;
      }
      if (nonEmptyVals.length < 1) return;
      const obj = {};
      headers.forEach((h, i) => { obj[h] = strVals[i] || ''; });
      rows.push(obj);
    });
    if (headers.length && rows.length) {
      tables.push({ file: filename, sheet: ws.name, headers, rows });
    }
  });
  return tables;
}

function createActionsEngine(deps) {
  const mongoose = require('mongoose');
  const {
    Truck, VehicleReference, Driver, Trailer, Maintenance, Refuel, FleetAssignmentHistory,
    RepairOrder, AtelierBon, Settings, getSettings, reloadSettingsInMemory, resolveDestination,
    reconcileVidangeOverrideForDevice, auditSafety, invalidateFleetCache, storeDownload
  } = deps;
  const AtelierBonModel = AtelierBon || mongoose.models.AtelierBon;
  const SettingsModel = Settings || mongoose.models.Settings;

  const DRIVER_SITUATIONS = ['disponible', 'mission', 'repos', 'recup', 'conge', 'maladie', 'formation', 'sans_camion', 'suspendu'];
  const TRAILER_STATUSES = ['attele', 'disponible', 'mission', 'chargement', 'maintenance', 'hors_service', 'panne', 'reserve'];
  const TRUCK_SITUATIONS = ['disponible', 'mission', 'maintenance', 'panne', 'chargement', 'attente_ordre', 'reserve', 'repos', 'sans_chauffeur'];

  function normalizeTruckSituation(raw) {
    const s = String(raw || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^en\s+/, '');
    if (!s) return '';
    if (TRUCK_SITUATIONS.includes(s)) return s;
    if (/^(dispo|avail|libre|parc|pret|ok|متاح|جاهز)/.test(s)) return 'disponible';
    if (/^(mission|route|trajet|en.?route|livraison|مهمة)/.test(s)) return 'mission';
    if (/^(maint|atelier|vidange|repar|صيانة)/.test(s)) return 'maintenance';
    if (/^(panne|hors|hs|broken|down|عطل)/.test(s)) return 'panne';
    if (/^(charg|load|quai|usine|شحن)/.test(s)) return 'chargement';
    if (/^(attent|ordre|wait|standby)/.test(s)) return 'attente_ordre';
    if (/^(reserv|stock)/.test(s)) return 'reserve';
    if (/^(repos|rest|arret|off|راحة)/.test(s)) return 'repos';
    return '';
  }

  function parseCoordsPair(latRaw, lngRaw, combinedRaw) {
    const la = Number(String(latRaw ?? '').replace(',', '.'));
    const lo = Number(String(lngRaw ?? '').replace(',', '.'));
    if (Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la !== 0 || lo !== 0)) {
      return { lat: la, lng: lo };
    }
    const m = String(combinedRaw || '').match(/(-?\d+(?:[.,]\d+)?)\s*[,;/\s]\s*(-?\d+(?:[.,]\d+)?)/);
    if (m) {
      const a = Number(m[1].replace(',', '.')), b = Number(m[2].replace(',', '.'));
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180) return { lat: a, lng: b };
    }
    return null;
  }

  async function geocodePlaceHelper(query) {
    const q = String(query || '').trim();
    if (!q) return null;
    if (typeof resolveDestination === 'function') {
      try {
        const hit = await resolveDestination(q);
        if (hit && Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lng))) {
          return { lat: Number(hit.lat), lng: Number(hit.lng), source: 'geo' };
        }
      } catch (_) {}
    }
    return null;
  }

  function normalizeDriverSituation(raw, commentRaw) {
    const clean = (v) => String(v || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const mapOne = (s) => {
      if (!s) return '';
      if (DRIVER_SITUATIONS.includes(s)) return s;
      if (/^(dispo|disponible|available|libre|actif|active|pret|ready|present|ok|متاح|جاهز|حاضر|موجود)/.test(s)) return 'disponible';
      if (/^(malad|sick|arret|medic|مريض|مرض)/.test(s)) return 'maladie';
      if (/^(c[oa]ng|leave|vacan|عطلة|كونجي)/.test(s)) return 'conge';
      if (/^(repos|rest|off|decouch|راحة)/.test(s)) return 'repos';
      if (/^(recup|recuper)/.test(s)) return 'recup';
      if (/^(mission|route|trajet|en.?route|مهمة)/.test(s)) return 'mission';
      if (/^(format|train|stage|تكوين)/.test(s)) return 'formation';
      if (/^(sans.?camion|no.?truck|unassign|بدون.?شاحنة)/.test(s)) return 'sans_camion';
      if (/^(suspen|bloq|sanction|ana\b|absen|موقوف)/.test(s)) return 'suspendu';
      return '';
    };
    const c = clean(commentRaw);
    const s = clean(raw);
    const fromComment = mapOne(c);
    if (fromComment) return fromComment;
    const fromRaw = mapOne(s);
    if (fromRaw) return fromRaw;
    if (/^(indispo|non\s*dispo|unavail|absent)/.test(s)) return 'repos';
    return '';
  }

  function normalizeTrailerStatus(raw) {
    const s = String(raw || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^en\s+/, '');
    if (!s) return '';
    if (TRAILER_STATUSES.includes(s)) return s;
    if (/^(attel|attach|accroch)/.test(s)) return 'attele';
    if (/^(dispo|avail|libre|متاح)/.test(s)) return 'disponible';
    if (/^(mission|route)/.test(s)) return 'mission';
    if (/^(charg|load)/.test(s)) return 'chargement';
    if (/^(maint|atelier|repar)/.test(s)) return 'maintenance';
    if (/^(hors|hs|out|inactif|cass|accid)/.test(s)) return 'hors_service';
    if (/^(panne|broken|down|عطل)/.test(s)) return 'panne';
    if (/^(reserv|stock|park)/.test(s)) return 'reserve';
    return '';
  }

  const uploadBatches = new Map();    // batchId -> { tables, totalRows, createdAt }
  const pendingProposals = new Map(); // proposalId -> proposal

  function pruneCaches() {
    const now = Date.now();
    for (const [k, v] of uploadBatches.entries()) {
      if (now - v.createdAt > 15 * 60000) uploadBatches.delete(k);
    }
    while (uploadBatches.size > 8) uploadBatches.delete(uploadBatches.keys().next().value);
    for (const [k, v] of pendingProposals.entries()) {
      if (now - v.createdAt > 25 * 60000) pendingProposals.delete(k);
    }
    while (pendingProposals.size > 30) pendingProposals.delete(pendingProposals.keys().next().value);
  }

  async function ingestSpreadsheetsFromAttachments(attachments) {
    pruneCaches();
    const tables = [];
    for (const att of (Array.isArray(attachments) ? attachments : []).slice(0, 15)) {
      if (!att || !att.dataBase64) continue;
      const name = String(att.name || 'fichier').trim();
      const ext = (name.split('.').pop() || '').toLowerCase();
      const cleanB64 = String(att.dataBase64).replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleanB64, 'base64');
      if (!buf.length || buf.length > 12 * 1024 * 1024) continue;

      if (ext === 'xlsx') {
        try { tables.push(...(await parseWorkbookBuffer(buf, name))); } catch (_) {}
      } else if (ext === 'csv' || ext === 'tsv') {
        const parsed = parseCsvText(buf.toString('utf8'));
        if (parsed.headers.length && parsed.rows.length) {
          tables.push({ file: name, sheet: 'CSV', headers: parsed.headers, rows: parsed.rows });
        }
      } else if (ext === 'zip') {
        try {
          const zip = await JSZip.loadAsync(buf);
          const entries = Object.values(zip.files).filter((f) => !f.dir && !f.name.startsWith('__MACOSX') && /\.(xlsx|csv)$/i.test(f.name)).slice(0, 15);
          for (const entry of entries) {
            const eBuf = await entry.async('nodebuffer');
            if (/\.xlsx$/i.test(entry.name)) {
              try { tables.push(...(await parseWorkbookBuffer(eBuf, `${name}/${entry.name}`))); } catch (_) {}
            } else if (/\.csv$/i.test(entry.name)) {
              const p = parseCsvText(eBuf.toString('utf8'));
              if (p.headers.length && p.rows.length) {
                tables.push({ file: `${name}/${entry.name}`, sheet: 'CSV', headers: p.headers, rows: p.rows });
              }
            }
          }
        } catch (_) {}
      }
    }
    if (!tables.length) return null;
    const totalRows = tables.reduce((s, t) => s + t.rows.length, 0);
    const batchId = 'b_' + crypto.randomBytes(6).toString('hex');
    uploadBatches.set(batchId, { batchId, tables, totalRows, createdAt: Date.now() });

    // Compact preview text for Gemini (headers + 6 sample rows per sheet — server holds 100% of rows!)
    const summaryLines = [
      `=== LOT TABLEUR STRUCTURÉ PRÊT POUR MISE À JOUR EN MASSE (batchId="${batchId}" · ${tables.length} feuille(s) · ${totalRows} lignes AU TOTAL) ===`,
      `IMPORTANT : Le serveur conserve 100% des ${totalRows} lignes en mémoire sous batchId="${batchId}". Pour appliquer ou mettre à jour la base de données à partir de ces fichiers, appelle \`propose_bulk_excel_apply(batchId: "${batchId}", ...)\` avec les noms exacts des colonnes ci-dessous (ne recopie pas les lignes à la main).`
    ];
    tables.forEach((t, ti) => {
      summaryLines.push(`\n--- Table #${ti + 1}: ${t.file} [${t.sheet}] (${t.rows.length} lignes) ---`);
      summaryLines.push(`Colonnes exactes : ${JSON.stringify(t.headers)}`);
      summaryLines.push(`Aperçu (6 premières lignes) :`);
      t.rows.slice(0, 6).forEach((r, ri) => {
        summaryLines.push(`  Ligne ${ri + 1}: ${JSON.stringify(r)}`);
      });
    });
    const allHeaders = tables.flatMap((t) => Array.isArray(t.headers) ? t.headers : []);
    return { batchId, totalRows, sheetCount: tables.length, headers: allHeaders, geminiPromptText: summaryLines.join('\n') };
  }

  function ingestRawTextTable(rawMessage) {
    const txt = String(rawMessage || '').trim();
    if (!txt || txt.length < 18) return null;
    const rawLines = txt.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^[-=|+:\s]+$/.test(l));
    if (rawLines.length < 2) return null;
    const detectSep = (line) => {
      if (line.includes('\t')) return '\t';
      if ((line.match(/\|/g) || []).length >= 2) return '|';
      if ((line.match(/;/g) || []).length >= 1) return ';';
      if ((line.match(/,/g) || []).length >= 1 && /\bT\s*\d{2,4}\b/i.test(txt)) return ',';
      return null;
    };
    const tableLines = [];
    let sep = null;
    for (const line of rawLines) {
      const s = detectSep(line);
      if (s && (!sep || sep === s)) { sep = s; tableLines.push(line); }
      else if (tableLines.length && /\bT\s*\d{2,4}\b/i.test(line) && /\s{2,}/.test(line)) { tableLines.push(line); }
    }
    if (tableLines.length < 2 || !sep) return null;
    const splitRow = (line) => {
      const parts = line.split(sep).map((c) => c.trim());
      if (sep === '|') {
        if (parts.length && parts[0] === '') parts.shift();
        if (parts.length && parts[parts.length - 1] === '') parts.pop();
      }
      return parts;
    };
    const firstCells = splitRow(tableLines[0]);
    if (firstCells.length < 2) return null;
    const hasHeader = !firstCells.some((c) => /^T\s*\d{2,4}$/i.test(c));
    const headers = hasHeader
      ? disambiguateHeaders(firstCells.map((h, i) => h || `Col_${i + 1}`))
      : firstCells.map((c, i) => (/^T\s*\d{2,4}$/i.test(c) ? 'Camion' : (i === 1 ? 'Chauffeur' : (i === 2 ? 'Remorque' : (i === 3 ? 'Situation' : `Col_${i + 1}`)))));
    const dataLines = hasHeader ? tableLines.slice(1) : tableLines;
    const rows = [];
    dataLines.forEach((line) => {
      const cells = splitRow(line);
      if (cells.length < 2 || cells.every((c) => !c)) return;
      const obj = {};
      headers.forEach((h, i) => { obj[h] = cells[i] != null ? cells[i] : ''; });
      rows.push(obj);
    });
    if (rows.length < 1) return null;
    pruneCaches();
    const batchId = 'b_' + crypto.randomBytes(6).toString('hex');
    const tables = [{ file: 'Tableau_Chat', sheet: 'ChatTable', headers, rows }];
    uploadBatches.set(batchId, { batchId, tables, totalRows: rows.length, createdAt: Date.now() });
    const summaryLines = [
      `=== TABLEAU COLLÉ DANS LE CHAT PRÊT POUR MISE À JOUR (batchId="${batchId}" · ${rows.length} lignes) ===`,
      `Colonnes exactes : ${JSON.stringify(headers)}`,
      `Aperçu : ${rows.slice(0, 6).map((r, i) => `L${i + 1}:${JSON.stringify(r)}`).join(' | ')}`
    ];
    return { batchId, totalRows: rows.length, sheetCount: 1, headers, rows, geminiPromptText: summaryLines.join('\n') };
  }

  function buildTruckMatcher(fleet, dbTrucks) {
    const all = [];
    const byId = new Map();
    const dbMap = new Map((dbTrucks || []).map((d) => [String(d.deviceId), d]));
    (fleet || []).forEach((f) => {
      const db = dbMap.get(String(f.deviceId)) || {};
      const item = {
        deviceId: String(f.deviceId),
        name: f.name || db.truckName || String(f.deviceId),
        chassisNumber: String(db.chassisNumber || f.chassisNumber || '').trim(),
        immatriculation: String(db.immatriculation || f.immatriculation || '').trim(),
        carteNaftal: String(db.carteNaftal || f.carteNaftal || '').trim(),
        driverName: String(db.driverName || f.driverName || '').trim(),
        driverPhone: String(db.driverPhone || f.driverPhone || '').trim(),
        trailer: String(db.trailer || f.trailer || '').trim(),
        situation: String(db.situation || f.situation || 'disponible'),
        odometer: f.odometer || db.odometer || 0
      };
      byId.set(item.deviceId, item);
      all.push(item);
    });
    // Also index DB-only trucks if fleet snapshot is partial
    (dbTrucks || []).forEach((db) => {
      const id = String(db.deviceId || '');
      if (!id || byId.has(id)) return;
      const item = {
        deviceId: id,
        name: db.truckName || id,
        chassisNumber: String(db.chassisNumber || '').trim(),
        immatriculation: String(db.immatriculation || '').trim(),
        carteNaftal: String(db.carteNaftal || '').trim(),
        driverName: String(db.driverName || '').trim(),
        driverPhone: String(db.driverPhone || '').trim(),
        trailer: String(db.trailer || '').trim(),
        situation: String(db.situation || 'disponible'),
        odometer: db.odometer || 0
      };
      byId.set(id, item);
      all.push(item);
    });

    const chassisExact = new Map();
    const immatExact = new Map();
    const codeExact = new Map();
    const nameExact = new Map();
    all.forEach((t) => {
      const ch = normKey(t.chassisNumber);
      if (ch.length >= 5) chassisExact.set(ch, t);
      const im = normKey(t.immatriculation);
      if (im.length >= 4) immatExact.set(im, t);
      const cd = normCode(t.name);
      if (cd) codeExact.set(cd, t);
      const nm = normKey(t.name);
      if (nm) nameExact.set(nm, t);
    });

    return function matchRow({ chassis, immat, truckName }) {
      const ch = normKey(chassis);
      if (ch.length >= 5) {
        if (chassisExact.has(ch)) return { truck: chassisExact.get(ch), matchedBy: 'Châssis' };
        const suffixHits = all.filter((t) => {
          const tch = normKey(t.chassisNumber);
          return tch.length >= 6 && (tch.endsWith(ch) || (ch.length >= 6 && ch.endsWith(tch.slice(-6))));
        });
        if (suffixHits.length === 1) return { truck: suffixHits[0], matchedBy: 'Châssis (VIN)' };
      }
      // Explicit fleet code (e.g. T001..T080) MUST beat old DB immatriculation so a swapped plate never matches the wrong truck!
      const cd = normCode(truckName);
      if (cd && codeExact.has(cd)) return { truck: codeExact.get(cd), matchedBy: 'Code' };
      const im = normKey(immat);
      if (im.length >= 4) {
        if (immatExact.has(im)) return { truck: immatExact.get(im), matchedBy: 'Immatriculation' };
      }
      const nm = normKey(truckName);
      if (nm && nameExact.has(nm)) return { truck: nameExact.get(nm), matchedBy: 'Nom' };
      return null;
    };
  }

  function pickCell(row, colName, fallbackRegex) {
    if (!row || typeof row !== 'object') return '';
    if (colName && row[colName] !== undefined) return String(row[colName]).trim();
    if (colName) {
      const nk = normKey(colName);
      const hit = Object.keys(row).find((k) => normKey(k) === nk);
      if (hit) return String(row[hit]).trim();
    }
    if (fallbackRegex) {
      const hit = Object.keys(row).find((k) => {
        const plain = String(k || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return fallbackRegex.test(k) || fallbackRegex.test(plain);
      });
      if (hit) return String(row[hit]).trim();
    }
    return '';
  }

  function registerProposal(prop) {
    pruneCaches();
    const proposalId = 'prop_' + crypto.randomBytes(6).toString('hex');
    const full = Object.assign({ proposalId, createdAt: Date.now(), executed: false }, prop);
    pendingProposals.set(proposalId, full);
    return full;
  }

  function makeProposalActionCard(prop) {
    const colSet = new Set();
    (prop.operations || []).forEach((o) => { if (o && o.collectionName) colSet.add(o.collectionName); });
    if (!colSet.size && prop.collectionName) colSet.add(prop.collectionName);
    return {
      type: 'ai_proposal',
      proposalId: prop.proposalId,
      title: prop.title,
      summary: prop.summary,
      isBulk: !!prop.isBulk,
      collections: Array.from(colSet),
      operationsCount: (prop.operations || []).length,
      requiresConfirmation: true,
      requiresDoubleConfirm: true,
      requiresSuperuser: false,
      applied: !!prop.executed,
      appliedCount: prop.appliedCount || 0,
      backupId: prop.backupId || '',
      counts: prop.counts,
      previewRows: (prop.previewRows || []).slice(0, 25),
      allPreviewRows: (prop.previewRows || []).slice(0, 300),
      unmatchedRows: (prop.unmatchedRows || []).slice(0, 50),
      totalPreviewCount: (prop.previewRows || []).length,
      totalUnmatchedCount: (prop.unmatchedRows || []).length
    };
  }

  async function finalizeProposal(prop, collector, stepLabel, extraReturn) {
    collector.steps.push(stepLabel);
    const card = makeProposalActionCard(prop);
    collector.actions.push(card);
    if (collector.uiCommands) {
      collector.uiCommands.push({
        type: 'open_db_guard_modal',
        autoRun: true,
        label: '🛡️ Contrôle MongoDB (' + card.operationsCount + ' op.)',
        payload: { proposalId: prop.proposalId }
      });
    }
    return Object.assign({
      proposalId: prop.proposalId,
      applied: false,
      previewReady: true,
      requiresConfirmation: true,
      requiresDoubleConfirm: true,
      isBulk: !!prop.isBulk,
      summary: prop.summary,
      note: 'AUCUNE écriture MongoDB effectuée. En attente de double confirmation utilisateur dans la fenêtre de contrôle.'
    }, extraReturn || {});
  }

  // ── TOOL 1: Add historical or current Vidange / Maintenance record ──
  async function proposeAddMaintenance(fleet, args, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const match = buildTruckMatcher(fleet, dbTrucks);
    const hit = match({ truckName: args.truckName, chassis: args.chassisNumber, immat: args.immatriculation });
    if (!hit) return { error: `Camion "${args.truckName || args.chassisNumber || ''}" introuvable dans la flotte.` };
    const t = hit.truck;
    const dt = parseSmartDate(args.date) || new Date();
    const odo = Number(args.odometer) > 0 ? Math.round(Number(args.odometer)) : Math.round(t.odometer || 0);
    const type = String(args.type || 'Vidange').trim();
    const status = String(args.status || 'termine').trim();
    const cost = Number(args.cost) > 0 ? Math.round(Number(args.cost)) : 0;

    const op = {
      kind: 'insert_maintenance',
      collectionName: 'Maintenance',
      doc: {
        deviceId: t.deviceId,
        truckName: t.name,
        type,
        date: dt,
        exitDate: status === 'termine' ? dt : undefined,
        odometer: odo,
        location: String(args.location || 'Atelier Biskra').trim(),
        cost,
        technician: String(args.technician || '').trim(),
        note: String(args.note || 'Ajouté via Douroub AI').trim(),
        status,
        chassisNumber: t.chassisNumber,
        immatriculation: t.immatriculation,
        isAuto: false,
        verified: true
      }
    };

    const prop = registerProposal({
      title: `Ajouter ${type} — ${t.name}`,
      summary: `${type} le ${fmtDateFr(dt)} à ${odo.toLocaleString('fr-FR')} km (${op.doc.location})${cost ? ` · ${cost.toLocaleString('fr-FR')} DA` : ''}`,
      collectionName: 'Maintenance',
      isBulk: false,
      requiresConfirmation: false,
      requiresSuperuser: false,
      counts: { matched: 1, updates: 0, creates: 1, unmatched: 0 },
      previewRows: [{
        truck: t.name, field: type,
        before: 'Nouvelle entrée historique',
        after: `${fmtDateFr(dt)} · ${odo.toLocaleString('fr-FR')} km · ${op.doc.location}`
      }],
      unmatchedRows: [],
      operations: [op]
    });

    return await finalizeProposal(prop, collector, `🛢️ ${type} (${t.name})`);
  }

  // ── TOOL 2: Update single Truck profile + bidirectional Driver sync ──
  async function proposeUpdateTruck(fleet, args, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const match = buildTruckMatcher(fleet, dbTrucks);
    const hit = match({ truckName: args.truckName, chassis: args.matchChassis, immat: args.matchImmat });
    if (!hit) return { error: `Camion "${args.truckName || ''}" introuvable.` };
    const t = hit.truck;
    const fields = ['chassisNumber', 'immatriculation', 'carteNaftal', 'driverName', 'driverPhone', 'trailer', 'trailerType', 'situation'];
    const $set = {};
    const previewRows = [];
    fields.forEach((f) => {
      if (args[f] !== undefined && args[f] !== null && String(args[f]).trim() !== '') {
        const nv = String(args[f]).trim();
        if (nv !== String(t[f] || '')) {
          $set[f] = nv;
          previewRows.push({ truck: t.name, field: f, before: t[f] || '—', after: nv });
        }
      }
    });
    if (Number(args.manualOdometer) > 0) {
      $set.manualOdometer = Math.round(Number(args.manualOdometer));
      $set.manualOdometerAt = new Date();
      previewRows.push({ truck: t.name, field: 'odometer', before: `${t.odometer} km`, after: `${$set.manualOdometer} km` });
    }
    if (!Object.keys($set).length) return { info: `Aucune modification détectée pour ${t.name}.` };

    const ops = [{ kind: 'update_truck', collectionName: 'Truck', deviceId: t.deviceId, truckName: t.name, $set }];
    if ($set.driverName) {
      ops.push({ kind: 'upsert_driver', collectionName: 'Driver', name: $set.driverName, phone: $set.driverPhone || t.driverPhone, deviceId: t.deviceId, truckName: t.name });
    }

    const prop = registerProposal({
      title: `Mettre à jour fiche camion — ${t.name}`,
      summary: `${previewRows.length} champ(s) modifié(s) sur ${t.name}`,
      collectionName: 'Truck',
      isBulk: false,
      requiresConfirmation: false,
      requiresSuperuser: false,
      counts: { matched: 1, updates: previewRows.length, creates: 0, unmatched: 0 },
      previewRows,
      unmatchedRows: [],
      operations: ops
    });
    return await finalizeProposal(prop, collector, `🚛 MAJ ${t.name}`, { changes: previewRows });
  }

  // ── TOOL 3: Bulk Add/Upsert, Extend, or Expire Truck Papers across 1, selected, or ALL trucks ──
  async function proposeBulkDocumentsAction(fleet, args, collector) {
    const mode = String(args.action || 'extend').toLowerCase(); // 'upsert' | 'add' | 'extend' | 'expire'
    const rawTypes = Array.isArray(args.documentTypes) ? args.documentTypes.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const docType = String(args.documentType || (rawTypes.length ? rawTypes.join(', ') : 'all')).trim();
    const targetNames = Array.isArray(args.truckNames) ? args.truckNames : [];
    const allDocs = await VehicleReference.find({}).lean();
    const dbTrucks = await Truck.find({}).lean();
    const matcher = buildTruckMatcher(fleet, dbTrucks);

    const isAllTrucks = !targetNames.length || targetNames.some((n) => /^(all|tous|tout|flotte)$/i.test(String(n).trim()));
    let filterIds = null;
    if (!isAllTrucks) {
      filterIds = new Set();
      targetNames.forEach((n) => {
        const h = matcher({ truckName: n, chassis: n, immat: n });
        if (h) filterIds.add(String(h.truck.deviceId));
      });
    }

    const ops = [];
    const previewRows = [];
    const unmatchedRows = [];
    let updates = 0, creates = 0;

    if (mode === 'upsert' || mode === 'add') {
      const DEFAULT_DOCS = ['Assurance', 'Contrôle Technique', 'Carte Grise', 'Autorisation de Circulation'];
      const docList = rawTypes.length
        ? rawTypes
        : (docType && !/^(all|tous|tout)$/i.test(docType) ? [docType] : DEFAULT_DOCS);

      const truckMap = new Map();
      (fleet || []).forEach((t) => { if (t && t.deviceId) truckMap.set(String(t.deviceId), { deviceId: String(t.deviceId), name: t.name || t.truckName || String(t.deviceId) }); });
      (dbTrucks || []).forEach((t) => { if (t && t.deviceId && !truckMap.has(String(t.deviceId))) truckMap.set(String(t.deviceId), { deviceId: String(t.deviceId), name: t.truckName || String(t.deviceId) }); });
      let targetTrucks = Array.from(truckMap.values());
      if (filterIds) targetTrucks = targetTrucks.filter((t) => filterIds.has(t.deviceId));
      if (!targetTrucks.length) return { error: `Aucun camion trouvé pour : ${targetNames.join(', ')}` };

      let expDate = parseSmartDate(args.expiryDate || args.newExpiryDate);
      if (!expDate) {
        expDate = new Date();
        if (Number(args.extendMonths)) expDate.setMonth(expDate.getMonth() + Number(args.extendMonths));
        else if (Number(args.extendDays)) expDate.setDate(expDate.getDate() + Number(args.extendDays));
        else expDate.setFullYear(expDate.getFullYear() + 1);
      }
      const issDate = parseSmartDate(args.issueDate) || new Date();
      const remDays = Number(args.reminderDays) > 0 ? Math.round(Number(args.reminderDays)) : 30;
      const docByKey = new Map();
      allDocs.forEach((d) => docByKey.set(`${d.deviceId}::${normKey(d.refName)}`, d));

      targetTrucks.forEach((t) => {
        docList.forEach((dType) => {
          const prev = docByKey.get(`${t.deviceId}::${normKey(dType)}`);
          ops.push({
            kind: 'upsert_doc',
            collectionName: 'VehicleReference',
            existingId: prev ? prev._id : null,
            deviceId: t.deviceId,
            truckName: t.name,
            refName: prev ? prev.refName : dType,
            refNumber: String(args.docNumber || (prev && prev.refNumber) || '').trim(),
            issueDate: issDate,
            expiryDate: expDate,
            reminderDays: remDays,
            notes: String(args.notes || 'Mis à jour en masse via Douroub AI').trim()
          });
          if (prev) updates++; else creates++;
          previewRows.push({
            truck: t.name,
            field: prev ? prev.refName : dType,
            before: prev ? fmtDateFr(prev.expiryDate) : '➕ Nouveau document',
            after: `✅ ${fmtDateFr(expDate)}`
          });
        });
      });
    } else {
      const matchedDocs = allDocs.filter((d) => {
        if (filterIds && !filterIds.has(String(d.deviceId))) return false;
        if (rawTypes.length) return rawTypes.some((rt) => normKey(d.refName).includes(normKey(rt)));
        if (docType && !/^(all|tous|tout)$/i.test(docType)) return normKey(d.refName).includes(normKey(docType));
        return true;
      });
      if (!matchedDocs.length) {
        return { error: `Aucun document existant trouvé pour "${docType}". Utilisez action="add" pour créer les documents manquants.` };
      }
      const exactDate = parseSmartDate(args.newExpiryDate || args.expiryDate);
      const addMonths = Number(args.extendMonths) || 0;
      const addDays = Number(args.extendDays) || 0;
      const yesterday = new Date(Date.now() - 86400000);
      matchedDocs.forEach((d) => {
        let nextExp = yesterday;
        if (mode !== 'expire') {
          if (exactDate) nextExp = exactDate;
          else {
            const base = d.expiryDate && !isNaN(new Date(d.expiryDate).getTime()) ? new Date(d.expiryDate) : new Date();
            nextExp = new Date(base.getTime());
            if (addMonths) nextExp.setMonth(nextExp.getMonth() + addMonths);
            if (addDays) nextExp.setDate(nextExp.getDate() + addDays);
            if (!addMonths && !addDays) nextExp.setMonth(nextExp.getMonth() + 6);
          }
        }
        ops.push({ kind: 'update_doc_by_id', collectionName: 'VehicleReference', docId: d._id, deviceId: d.deviceId, truckName: d.truckName || d.deviceId, refName: d.refName, expiryDate: nextExp });
        updates++;
        previewRows.push({
          truck: d.truckName || d.deviceId, field: d.refName, before: fmtDateFr(d.expiryDate),
          after: mode === 'expire' ? `🔴 EXPIRÉ (${fmtDateFr(nextExp)})` : `✅ ${fmtDateFr(nextExp)}`
        });
      });
    }

    const matchedTruckCnt = new Set(ops.map((o) => String(o.deviceId))).size;
    const isBulk = ops.length > 1;
    const prop = registerProposal({
      title: mode === 'expire' ? `Marquer ${ops.length} papier(s) EXPIRÉ(S)` : (mode === 'extend' ? `Prolonger ${ops.length} papier(s) véhicule` : `Ajouter / MAJ ${ops.length} papier(s) (${matchedTruckCnt} camion(s))`),
      summary: `${ops.length} document(s) (${docType === 'all' ? 'tous types' : docType}) · ${creates} création(s), ${updates} MAJ`,
      collectionName: 'VehicleReference',
      isBulk,
      requiresConfirmation: isBulk,
      requiresSuperuser: false,
      counts: { matched: matchedTruckCnt, updates, creates, unmatched: unmatchedRows.length },
      previewRows,
      unmatchedRows,
      operations: ops
    });
    return await finalizeProposal(prop, collector, `📄 Papiers (${ops.length} op(s), ${matchedTruckCnt} camion(s))`, { count: ops.length, counts: prop.counts });
  }

  // ── TOOL 3B: Update Driver Situation, Profile, or Truck Assignment (with History) ──
  async function proposeUpdateDriver(fleet, args, collector) {
    if (!Driver) return { error: 'Module Chauffeurs non initialisé.' };
    const allDrivers = await Driver.find({}).lean();
    const dbTrucks = await Truck.find({}).lean();
    const matcher = buildTruckMatcher(fleet, dbTrucks);

    const targetSit = normalizeDriverSituation(args.situation || args.newSituation || args.status);
    const fromSit = normalizeDriverSituation(args.fromSituation);
    const rawName = String(args.driverName || '').trim();
    const rawId = String(args.driverId || '').trim();
    const rawCurTruck = String(args.currentTruckName || '').trim();
    const rawNewTruck = String(args.assignedTruckName || '').trim();
    const unassignTruck = /^(none|aucun|aucune|sans|retirer|detacher|unassign|null|-)$/i.test(rawNewTruck);
    let targetTruck = null;
    if (rawNewTruck && !unassignTruck) {
      const hit = matcher({ truckName: rawNewTruck, chassis: rawNewTruck, immat: rawNewTruck });
      if (!hit) return { error: `Camion de destination "${rawNewTruck}" introuvable dans la flotte.` };
      targetTruck = hit.truck;
    }

    let matched = [];
    if (rawId) {
      matched = allDrivers.filter((d) => String(d.driverId || '').toLowerCase() === rawId.toLowerCase() || String(d._id) === rawId);
    } else if (rawName) {
      const nk = normKey(rawName);
      matched = allDrivers.filter((d) => normKey(d.name) === nk);
      if (!matched.length) matched = allDrivers.filter((d) => normKey(d.name).includes(nk) || nk.includes(normKey(d.name)));
      if (fromSit && matched.length > 1) {
        const sub = matched.filter((d) => normalizeDriverSituation(d.situation) === fromSit);
        if (sub.length) matched = sub;
      }
    } else if (rawCurTruck) {
      const curHit = matcher({ truckName: rawCurTruck, chassis: rawCurTruck, immat: rawCurTruck });
      if (curHit) {
        matched = allDrivers.filter((d) => String(d.assignedTruckDeviceId) === String(curHit.truck.deviceId) || normKey(d.assignedTruckName) === normKey(curHit.truck.name));
      }
    } else if (fromSit) {
      matched = allDrivers.filter((d) => normalizeDriverSituation(d.situation) === fromSit);
    }

    const ops = [];
    const previewRows = [];
    if (!matched.length && rawName && (args.createIfMissing || targetTruck || targetSit)) {
      const initSit = targetSit || 'disponible';
      ops.push({
        kind: 'update_driver', collectionName: 'Driver', createDoc: true,
        name: rawName, newSituation: initSit,
        newTruckDeviceId: targetTruck ? targetTruck.deviceId : '',
        newTruckName: targetTruck ? targetTruck.name : '',
        $set: {
          phone: String(args.phone || '').trim(),
          licenseNumber: String(args.licenseNumber || '').trim(),
          licenseCategory: String(args.licenseCategory || '').trim(),
          licenseExpiry: args.licenseExpiry ? parseSmartDate(args.licenseExpiry) : undefined,
          notes: String(args.notes || '').trim()
        },
        reason: String(args.reason || 'Création chauffeur via Douroub AI').trim()
      });
      previewRows.push({
        truck: rawName, field: 'Nouveau chauffeur',
        before: '➕ Création',
        after: `Statut: ${initSit}${targetTruck ? ` · Camion: ${targetTruck.name}` : ''}`
      });
    } else if (!matched.length) {
      return { error: `Aucun chauffeur trouvé (${rawName || rawCurTruck || fromSit || 'critère vide'}). Vérifiez le nom dans la section Chauffeurs.` };
    } else {
      matched.forEach((d) => {
        const $set = {};
        const changes = [];
        if (args.newName && String(args.newName).trim() && String(args.newName).trim() !== d.name) {
          $set.name = String(args.newName).trim();
          changes.push({ f: 'Nom', b: d.name, a: $set.name });
        }
        if (args.phone !== undefined && String(args.phone).trim() !== '' && String(args.phone).trim() !== String(d.phone || '')) {
          $set.phone = String(args.phone).trim();
          changes.push({ f: 'Téléphone', b: d.phone || '—', a: $set.phone });
        }
        if (args.licenseNumber) { $set.licenseNumber = String(args.licenseNumber).trim(); changes.push({ f: 'Permis', b: d.licenseNumber || '—', a: $set.licenseNumber }); }
        if (args.licenseCategory) { $set.licenseCategory = String(args.licenseCategory).trim(); changes.push({ f: 'Catégorie', b: d.licenseCategory || '—', a: $set.licenseCategory }); }
        if (args.licenseExpiry) { const dt = parseSmartDate(args.licenseExpiry); if (dt) { $set.licenseExpiry = dt; changes.push({ f: 'Exp. Permis', b: fmtDateFr(d.licenseExpiry), a: fmtDateFr(dt) }); } }
        if (args.notes !== undefined && String(args.notes).trim() !== '') { $set.notes = String(args.notes).trim(); changes.push({ f: 'Notes', b: d.notes || '—', a: $set.notes }); }
        const sitChanged = targetSit && targetSit !== String(d.situation || '');
        if (sitChanged) changes.push({ f: 'Situation', b: d.situation || '—', a: targetSit });
        const truckChanged = (unassignTruck && d.assignedTruckDeviceId) || (targetTruck && String(targetTruck.deviceId) !== String(d.assignedTruckDeviceId || ''));
        if (truckChanged) changes.push({ f: 'Camion', b: d.assignedTruckName || 'Sans camion', a: unassignTruck ? 'Aucun camion' : targetTruck.name });
        if (!changes.length) return;
        ops.push({
          kind: 'update_driver', collectionName: 'Driver',
          driverMongoId: d._id, driverId: d.driverId, name: d.name,
          oldSituation: d.situation || '', oldTruckDeviceId: d.assignedTruckDeviceId || '', oldTruckName: d.assignedTruckName || '',
          newSituation: sitChanged ? targetSit : '',
          unassignTruck: !!unassignTruck,
          newTruckDeviceId: targetTruck ? targetTruck.deviceId : '',
          newTruckName: targetTruck ? targetTruck.name : '',
          $set, reason: String(args.reason || '').trim()
        });
        changes.forEach((c) => previewRows.push({ truck: d.name, field: c.f, before: c.b, after: c.a }));
      });
    }
    if (!ops.length) return { info: `Aucune modification nécessaire : ${matched.map((d) => d.name).join(', ')} a déjà ces valeurs.` };

    const isBulkDrv = ops.length > 1;
    const prop = registerProposal({
      title: ops.length === 1 ? `Modifier chauffeur — ${ops[0].name}` : `Modifier ${ops.length} chauffeurs`,
      summary: previewRows.slice(0, 3).map((r) => `${r.truck} (${r.field}: ${r.before} → ${r.after})`).join(' · '),
      collectionName: 'Driver',
      isBulk: isBulkDrv,
      requiresConfirmation: isBulkDrv,
      requiresSuperuser: false,
      counts: { matched: ops.length, updates: ops.length, creates: ops.filter((o) => o.createDoc).length, unmatched: 0 },
      previewRows, unmatchedRows: [], operations: ops
    });
    return await finalizeProposal(prop, collector, `👤 MAJ ${ops.length} chauffeur(s)`, { count: ops.length, changes: previewRows });
  }

  // ── TOOL 3C: Update Trailer Status or Truck Attachment (with History) ──
  async function proposeUpdateTrailer(fleet, args, collector) {
    if (!Trailer) return { error: 'Module Remorques non initialisé.' };
    const allTrailers = await Trailer.find({}).lean();
    const dbTrucks = await Truck.find({}).lean();
    const matcher = buildTruckMatcher(fleet, dbTrucks);
    const ref = String(args.immatriculation || args.trailerId || '').trim();
    const attachedRef = String(args.currentTruckName || '').trim();
    let trl = null;
    if (ref) {
      const nk = normKey(ref);
      trl = allTrailers.find((x) => normKey(x.immatriculation) === nk || normKey(x.trailerId) === nk || String(x._id) === ref)
        || allTrailers.find((x) => normKey(x.immatriculation).includes(nk));
    } else if (attachedRef) {
      const curHit = matcher({ truckName: attachedRef, chassis: attachedRef, immat: attachedRef });
      if (curHit) trl = allTrailers.find((x) => String(x.attachedTruckDeviceId) === String(curHit.truck.deviceId));
    }
    if (!trl) return { error: `Remorque "${ref || attachedRef}" introuvable.` };

    const newStatus = normalizeTrailerStatus(args.status);
    const rawNewTruck = String(args.attachedTruckName || '').trim();
    const detachTruck = /^(none|aucun|detacher|retirer|unassign|-)$/i.test(rawNewTruck);
    let targetTruck = null;
    if (rawNewTruck && !detachTruck) {
      const hit = matcher({ truckName: rawNewTruck, chassis: rawNewTruck, immat: rawNewTruck });
      if (!hit) return { error: `Camion "${rawNewTruck}" introuvable pour atteler la remorque.` };
      targetTruck = hit.truck;
    }

    const $set = {};
    const previewRows = [];
    if (newStatus && newStatus !== trl.status) { $set.status = newStatus; previewRows.push({ truck: trl.immatriculation, field: 'Statut', before: trl.status || '—', after: newStatus }); }
    if (args.type && String(args.type).trim() !== String(trl.type || '')) { $set.type = String(args.type).trim(); previewRows.push({ truck: trl.immatriculation, field: 'Type', before: trl.type || '—', after: $set.type }); }
    if (args.nextInspectionDate) { const d = parseSmartDate(args.nextInspectionDate); if (d) { $set.nextInspectionDate = d; previewRows.push({ truck: trl.immatriculation, field: 'Visite', before: fmtDateFr(trl.nextInspectionDate), after: fmtDateFr(d) }); } }
    if (args.insuranceExpiry) { const d = parseSmartDate(args.insuranceExpiry); if (d) { $set.insuranceExpiry = d; previewRows.push({ truck: trl.immatriculation, field: 'Assurance', before: fmtDateFr(trl.insuranceExpiry), after: fmtDateFr(d) }); } }
    if (args.notes !== undefined && String(args.notes).trim() !== '') { $set.notes = String(args.notes).trim(); previewRows.push({ truck: trl.immatriculation, field: 'Notes', before: trl.notes || '—', after: $set.notes }); }
    const truckChanged = (detachTruck && trl.attachedTruckDeviceId) || (targetTruck && String(targetTruck.deviceId) !== String(trl.attachedTruckDeviceId || ''));
    if (truckChanged) previewRows.push({ truck: trl.immatriculation, field: 'Camion attelé', before: trl.attachedTruckName || 'Aucun', after: detachTruck ? 'Détachée' : targetTruck.name });
    if (!previewRows.length) return { info: `Aucune modification détectée pour la remorque ${trl.immatriculation}.` };

    const op = {
      kind: 'update_trailer', collectionName: 'Trailer',
      trailerMongoId: trl._id, trailerId: trl.trailerId, immatriculation: trl.immatriculation,
      oldStatus: trl.status || '', oldTruckDeviceId: trl.attachedTruckDeviceId || '', oldTruckName: trl.attachedTruckName || '',
      detachTruck: !!detachTruck, newTruckDeviceId: targetTruck ? targetTruck.deviceId : '', newTruckName: targetTruck ? targetTruck.name : '',
      $set, reason: String(args.reason || '').trim()
    };
    const prop = registerProposal({
      title: `Modifier remorque — ${trl.immatriculation}`,
      summary: previewRows.map((r) => `${r.field}: ${r.before} → ${r.after}`).join(' · '),
      collectionName: 'Trailer', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
      counts: { matched: 1, updates: previewRows.length, creates: 0, unmatched: 0 },
      previewRows, unmatchedRows: [], operations: [op]
    });
    return await finalizeProposal(prop, collector, `🚛 MAJ remorque ${trl.immatriculation}`, { changes: previewRows });
  }

  // ── TOOL 3D: Add or Update Single Truck Document (Contrôle Technique, Assurance, etc.) ──
  async function proposeUpsertDocument(fleet, args, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const hit = buildTruckMatcher(fleet, dbTrucks)({ truckName: args.truckName, chassis: args.chassisNumber, immat: args.immatriculation });
    if (!hit) return { error: `Camion "${args.truckName || args.chassisNumber || ''}" introuvable.` };
    const t = hit.truck;
    const refName = String(args.documentType || args.refName || '').trim();
    const expDate = parseSmartDate(args.expiryDate);
    if (!refName || !expDate) return { error: 'Précisez le type de document (ex: Contrôle Technique) et la date d\'expiration.' };
    const issDate = parseSmartDate(args.issueDate) || new Date();
    const existingDocs = await VehicleReference.find({ deviceId: t.deviceId }).lean();
    const prev = existingDocs.find((d) => normKey(d.refName) === normKey(refName));
    const op = {
      kind: 'upsert_doc', collectionName: 'VehicleReference',
      existingId: prev ? prev._id : null, deviceId: t.deviceId, truckName: t.name,
      refName: prev ? prev.refName : refName, refNumber: String(args.docNumber || (prev && prev.refNumber) || '').trim(),
      issueDate: issDate, expiryDate: expDate, notes: String(args.notes || 'Mis à jour via Douroub AI').trim()
    };
    const previewRows = [{
      truck: t.name, field: op.refName,
      before: prev ? fmtDateFr(prev.expiryDate) : '➕ Nouveau document',
      after: `✅ ${fmtDateFr(expDate)}${op.refNumber ? ` (${op.refNumber})` : ''}`
    }];
    const prop = registerProposal({
      title: `${prev ? 'Mettre à jour' : 'Ajouter'} ${op.refName} — ${t.name}`,
      summary: `${op.refName} (${t.name}) · expire le ${fmtDateFr(expDate)}`,
      collectionName: 'VehicleReference', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
      counts: { matched: 1, updates: prev ? 1 : 0, creates: prev ? 0 : 1, unmatched: 0 },
      previewRows, unmatchedRows: [], operations: [op]
    });
    return await finalizeProposal(prop, collector, `📄 ${op.refName} (${t.name})`);
  }

  // ── Shared Row-Processor for BOTH Bulk Excel/ZIP & Vision OCR ──
  async function buildBulkRowsProposal(fleet, rows, cfg, titleLabel, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const existingDocs = await VehicleReference.find({}).lean();
    const existingDrivers = Driver ? await Driver.find({}).lean() : [];
    const existingTrailers = Trailer ? await Trailer.find({}).lean() : [];
    const match = buildTruckMatcher(fleet, dbTrucks);
    const docByTruckAndName = new Map();
    existingDocs.forEach((d) => docByTruckAndName.set(`${d.deviceId}::${normKey(d.refName)}`, d));
    const drvByNormName = new Map();
    existingDrivers.forEach((d) => drvByNormName.set(normKey(d.name), d));
    const trlByNormImmat = new Map();
    existingTrailers.forEach((tr) => trlByNormImmat.set(normKey(tr.immatriculation), tr));

    const mode = String(cfg.mode || 'mixed').toLowerCase(); // 'dispo' | 'clients' | 'trailers' | 'documents' | 'trucks_drivers' | 'drivers' | 'mixed'
    const defaultDocType = String(cfg.docType || '').trim();
    const ops = [];
    const previewRows = [];
    const unmatchedRows = [];
    let updates = 0, creates = 0;
    const matchedDeviceIds = new Set();

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      // ── CLIENT / FINAL-CLIENT / GPS-ZONE CORRELATION ROWS ──
      const clName = pickCell(row, cfg.clientNameCol, /^(?:client(?:\s*parent|\s*principal)?|societe|entreprise|donneur\s*d.?ordre)$/i);
      const fcName = pickCell(row, cfg.finalClientNameCol, /client\s*final|sous.?client|sub.?client|destinataire|point\s*livr|filiale/i);
      if (mode === 'clients' || (clName && (fcName || pickCell(row, cfg.coordsCol, /coord|gps|lat|lng|lon|rayon|radius/i)))) {
        const finalParent = clName || pickCell(row, cfg.clientNameCol, /client/i);
        if (!finalParent) continue;
        const siteName = pickCell(row, cfg.siteNameCol, /site|zone|depot|usine|lieu/i) || fcName || finalParent;
        const rawLat = pickCell(row, cfg.latCol, /^lat|latitude/i);
        const rawLng = pickCell(row, cfg.lngCol, /^lng|^lon|longitude/i);
        const rawCoords = pickCell(row, cfg.coordsCol, /coord|gps|position/i);
        const wilaya = pickCell(row, cfg.wilayaCol, /wilaya|ville|commune|region/i);
        const address = pickCell(row, cfg.addressCol, /adresse|address|localisation/i);
        const phone = pickCell(row, cfg.phoneCol, /tel|phone|contact/i);
        const radius = Math.max(100, Math.min(5000, Number(pickCell(row, cfg.radiusCol, /rayon|radius/i)) || 500));
        const roleRaw = pickCell(row, cfg.roleCol, /role|type\s*zone|sens|categorie/i).toLowerCase();
        const role = /charg|load|usine|depart|origin/.test(roleRaw) ? 'loading' : (/livr|deliv|final|dest/.test(roleRaw) ? 'delivery' : (fcName ? 'delivery' : 'loading'));
        const color = pickCell(row, cfg.colorCol, /couleur|color/i);
        let coords = parseCoordsPair(rawLat, rawLng, rawCoords);
        let geoTag = coords ? '📍 GPS' : '';
        if (!coords && cfg.autoGeocode !== false && (wilaya || address || fcName || finalParent)) {
          const g = await geocodePlaceHelper([fcName || finalParent, address, wilaya].filter(Boolean).join(', '));
          if (g) { coords = { lat: g.lat, lng: g.lng }; geoTag = '🌍 Auto-GPS'; }
        }
        ops.push({
          kind: 'upsert_client_zone', collectionName: 'Settings',
          clientName: finalParent, finalClientName: fcName, siteName,
          lat: coords ? coords.lat : null, lng: coords ? coords.lng : null,
          radius, role, wilaya, address, phone, color
        });
        creates++;
        matchedDeviceIds.add(`CL:${normKey(finalParent)}:${normKey(fcName || siteName)}`);
        previewRows.push({
          truck: fcName ? `${finalParent} → ${fcName}` : finalParent,
          field: role === 'loading' ? '🏭 Site Chargement' : '📦 Client Final',
          before: 'Corrélation Client/Zone',
          after: coords ? `${geoTag} ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)} (${radius}m)` : `✅ Créé (${wilaya || 'sans GPS'})`
        });
        continue;
      }

      const chassis = pickCell(row, cfg.chassisCol, /ch[aâ]ssis|vin|serie|n[°o]\s*ch/i);
      const immat = pickCell(row, cfg.immatCol, /^(?!.*(?:remorq|trailer|semi)).*(?:immat|matricule|plaque|plate)/i);
      const tName = pickCell(row, cfg.truckCol, /^(?:(?:n[°o]\s*|code\s*)?(?:camion|truck|vehicule|engin|tracteur|flotte)|code)\b/i);
      const truckComment = pickCell(row, cfg.truckCommentCol, /comment.*camion|note.*camion|observ.*camion/i);
      const rawDrvName = pickCell(row, cfg.driverNameCol, /^(?:(?:nom\s*)?(?:chauffeur|conducteur|driver)|nom)$/i);
      const drvPhone = pickCell(row, cfg.driverPhoneCol, /tel|phone|mobile|num.*ch/i);
      const drvSitRaw = pickCell(row, cfg.driverSituationCol, mode === 'drivers' ? /situation|statut|etat|disponibil/i : /(?:statut|situation|etat|disponibil).*ch/i);
      const drvComment = pickCell(row, cfg.driverCommentCol, /(?:comment|note|motif|observ).*ch/i);
      const isNoDriver = !rawDrvName || /^(?:sans\s*chauffeur|s\.?\s*c\.?|aucun|none|vacant|libre|n\/a|-+)$/i.test(rawDrvName) || /^s\.?\s*c\.?$/i.test(drvSitRaw);
      const explicitNoDriver = !!(rawDrvName && /^(?:sans\s*chauffeur|s\.?\s*c\.?|aucun)$/i.test(rawDrvName)) || /^s\.?\s*c\.?$/i.test(drvSitRaw);
      const drvName = isNoDriver ? '' : rawDrvName;
      const drvSit = isNoDriver ? '' : normalizeDriverSituation(drvSitRaw, drvComment);
      const drvLicNum = pickCell(row, cfg.licenseNumberCol, /n[°o]?\s*permis|license.*num/i);
      const drvLicExp = parseSmartDate(pickCell(row, cfg.licenseExpiryCol, /exp.*permis|val.*permis|fin.*permis/i));
      const trlImmat = pickCell(row, cfg.trailerCol, /^(?:(?:n[°o]\s*|code\s*)?(?:remorque|trailer|semi|citerne))$/i);
      const trlPlate = pickCell(row, cfg.trailerPlateCol, /(?:immat|matricule|plaque).*(?:remorq|trailer|semi)/i);
      const trlType = pickCell(row, cfg.trailerTypeCol, /type\s*rem|cat.*rem/i);
      const trlStat = normalizeTrailerStatus(pickCell(row, cfg.trailerStatusCol, /(?:statut|etat).*(?:remorq|trailer|semi)/i));
      const trlComment = pickCell(row, cfg.trailerCommentCol, /(?:comment|note|observ).*(?:remorq|trailer|semi)/i);

      if (!chassis && !immat && !tName) {
        if (!drvName && trlImmat) {
          const exTrl = trlByNormImmat.get(normKey(trlImmat));
          ops.push({ kind: 'upsert_trailer', collectionName: 'Trailer', immatriculation: trlImmat, type: trlType || (exTrl && exTrl.type) || 'Plateau', status: trlStat || (exTrl && exTrl.status) || 'disponible', deviceId: '', truckName: '' });
          if (exTrl) updates++; else creates++;
          matchedDeviceIds.add(`TRL:${normKey(trlImmat)}`);
          previewRows.push({ truck: trlImmat, field: 'Remorque', before: exTrl ? (exTrl.status || '—') : '➕ Création', after: `${trlStat || 'disponible'}${trlType ? ' (' + trlType + ')' : ''}` });
          continue;
        }
        if (!drvName) continue;
        const ex = drvByNormName.get(normKey(drvName));
        if (ex) {
          const $set = {};
          if (drvPhone && drvPhone !== ex.phone) $set.phone = drvPhone;
          if (drvLicNum && drvLicNum !== ex.licenseNumber) $set.licenseNumber = drvLicNum;
          if (drvLicExp) $set.licenseExpiry = drvLicExp;
          const sitChg = drvSit && drvSit !== ex.situation;
          if (Object.keys($set).length || sitChg) {
            ops.push({
              kind: 'update_driver', collectionName: 'Driver',
              driverMongoId: ex._id, driverId: ex.driverId, name: ex.name,
              oldSituation: ex.situation || '', oldTruckDeviceId: ex.assignedTruckDeviceId || '', oldTruckName: ex.assignedTruckName || '',
              newSituation: sitChg ? drvSit : '', $set, reason: 'Import Excel Chauffeurs'
            });
            updates++;
            previewRows.push({
              truck: ex.name, field: sitChg ? 'Situation chauffeur' : Object.keys($set).join(', '),
              before: sitChg ? (ex.situation || '—') : '—',
              after: sitChg ? drvSit : Object.values($set).join(' / ')
            });
          }
        } else {
          ops.push({
            kind: 'update_driver', collectionName: 'Driver', createDoc: true,
            name: drvName, newSituation: drvSit || 'disponible',
            $set: { phone: drvPhone, licenseNumber: drvLicNum, licenseExpiry: drvLicExp || undefined },
            reason: 'Création via Import Excel'
          });
          creates++;
          previewRows.push({ truck: drvName, field: 'Nouveau chauffeur', before: '➕ Création', after: drvSit || 'disponible' });
        }
        matchedDeviceIds.add(`DRV:${normKey(drvName)}`);
        continue;
      }

      const hit = match({ chassis, immat, truckName: tName });
      if (!hit) {
        unmatchedRows.push({
          rowNum: idx + 2,
          ref: [tName, immat, chassis].filter(Boolean).join(' · ') || 'Ligne vide',
          reason: 'Aucun camion GPS correspondant (Châssis / Immat / Code)'
        });
        continue;
      }

      const t = hit.truck;
      matchedDeviceIds.add(t.deviceId);

      // A. Truck + Driver + Trailer + Dispo profile updates
      if (mode === 'dispo' || mode === 'trucks_drivers' || mode === 'drivers' || mode === 'trailers' || mode === 'mixed') {
        const $set = {};
        const trl = trlImmat;
        const naftal = pickCell(row, cfg.carteNaftalCol, /naftal|carte\s*carb/i);
        const sitRaw = pickCell(row, cfg.situationCol, /^(?!.*(?:chauf|driver|conduct|remorq|trailer)).*(?:situation|statut|etat|dispo)/i);
        let sitNorm = normalizeTruckSituation(sitRaw) || sitRaw;
        if (explicitNoDriver && (!sitNorm || sitNorm === 'disponible')) sitNorm = 'sans_chauffeur';
        if (chassis && chassis !== t.chassisNumber) $set.chassisNumber = chassis;
        if (immat && immat !== t.immatriculation) $set.immatriculation = immat;
        if (drvName && drvName !== t.driverName) $set.driverName = drvName;
        else if (explicitNoDriver && t.driverName) $set.driverName = '';
        if (drvPhone && drvPhone !== t.driverPhone) $set.driverPhone = drvPhone;
        if (trl && trl !== t.trailer) $set.trailer = trl;
        if (trlType && trlType !== t.trailerType) $set.trailerType = trlType;
        if (naftal && naftal !== t.carteNaftal) $set.carteNaftal = naftal;
        if (sitNorm && mode !== 'drivers' && sitNorm !== t.situation) $set.situation = sitNorm;
        if (truckComment && truckComment !== t.notes) $set.notes = truckComment;

        if (Object.keys($set).length) {
          ops.push({ kind: 'update_truck', collectionName: 'Truck', deviceId: t.deviceId, truckName: t.name, $set });
          updates++;
          previewRows.push({
            truck: `${t.name} (${hit.matchedBy})`,
            field: Object.keys($set).join(', '),
            before: Object.keys($set).map((k) => t[k] || '—').join(' / '),
            after: Object.keys($set).map((k) => $set[k]).join(' / ')
          });
        }
        if (explicitNoDriver && (t.driverName || t.driverId)) {
          ops.push({
            kind: 'unlink_truck_driver', collectionName: 'Truck',
            deviceId: t.deviceId, truckName: t.name,
            oldDriverId: t.driverId || '', oldDriverName: t.driverName || ''
          });
          previewRows.push({ truck: t.name, field: 'Sans Chauffeur', before: t.driverName || t.driverId, after: '🔓 Aucun chauffeur' });
        }
        if (drvName) {
          const exDrv = drvByNormName.get(normKey(drvName));
          if (exDrv && exDrv.assignedTruckName && normKey(exDrv.assignedTruckName) !== normKey(t.name)) {
            previewRows.push({
              truck: drvName, field: 'Transfert chauffeur',
              before: exDrv.assignedTruckName, after: `🔀 ${t.name} (historisé)`
            });
          }
          ops.push({
            kind: 'upsert_driver', collectionName: 'Driver',
            name: drvName, phone: drvPhone || t.driverPhone,
            situation: drvSit, notes: drvComment || '',
            licenseNumber: drvLicNum, licenseExpiry: drvLicExp || undefined,
            assignedTrailer: trl || t.trailer || '',
            deviceId: t.deviceId, truckName: t.name
          });
        }
        if (trl) {
          const exTrl = trlByNormImmat.get(normKey(trl)) || (trlPlate ? trlByNormImmat.get(normKey(trlPlate)) : null);
          const finalTrlStat = trlStat === 'panne' || trlStat === 'hors_service' || trlStat === 'maintenance' ? trlStat : 'attele';
          const trlNotes = [trlPlate ? `Immat: ${trlPlate}` : '', trlComment].filter(Boolean).join(' · ');
          if (!exTrl || (exTrl.attachedTruckName && normKey(exTrl.attachedTruckName) !== normKey(t.name)) || finalTrlStat === 'panne') {
            previewRows.push({
              truck: trl, field: exTrl ? (finalTrlStat === 'panne' ? 'Remorque En panne' : 'Transfert remorque') : '➕ Remorque créée',
              before: exTrl ? (exTrl.attachedTruckName || 'Libre') : 'Nouvelle',
              after: `🔗 ${t.name} (${finalTrlStat}${trlPlate ? ' · ' + trlPlate : ''})`
            });
          }
          ops.push({
            kind: 'upsert_trailer', collectionName: 'Trailer',
            immatriculation: trl, plateNumber: trlPlate || '', notes: trlNotes,
            type: trlType || (exTrl && exTrl.type) || 'Plateau',
            status: finalTrlStat, deviceId: t.deviceId, truckName: t.name
          });
        }
      }

      // B. VehicleReference document upsert (Contrôle Technique, Assurance, Carte Grise, etc.)
      if (mode === 'documents' || mode === 'mixed') {
        const rawDocType = pickCell(row, cfg.docTypeCol, /document|type\s*doc|papier|piece|controle|assurance/i) || defaultDocType;
        const rawExp = pickCell(row, cfg.expiryDateCol, /expir|fin\s*val|echeance|valid|date\s*fin|prochain|renouv/i);
        const rawIss = pickCell(row, cfg.issueDateCol, /debut|emis|effet|date\s*visite|date\s*ct|delivr/i);
        const rawNum = pickCell(row, cfg.docNumberCol, /num.*doc|ref|police|n[°o]\s*ct|n[°o]\s*visite|certificat/i);
        const expDate = parseSmartDate(rawExp);
        if (rawDocType && expDate) {
          const issDate = parseSmartDate(rawIss) || new Date();
          const key = `${t.deviceId}::${normKey(rawDocType)}`;
          const prev = docByTruckAndName.get(key);
          ops.push({
            kind: 'upsert_doc',
            collectionName: 'VehicleReference',
            existingId: prev ? prev._id : null,
            deviceId: t.deviceId,
            truckName: t.name,
            refName: prev ? prev.refName : rawDocType,
            refNumber: rawNum || (prev && prev.refNumber) || '',
            issueDate: issDate,
            expiryDate: expDate,
            notes: `Importé via Douroub AI (${hit.matchedBy})`
          });
          if (prev) updates++; else creates++;
          previewRows.push({
            truck: `${t.name} (${hit.matchedBy})`,
            field: rawDocType,
            before: prev ? fmtDateFr(prev.expiryDate) : '➕ Nouveau document',
            after: `✅ ${fmtDateFr(expDate)}${rawNum ? ` (${rawNum})` : ''}`
          });
        }
      }
    }

    if ((mode === 'dispo' || mode === 'trucks_drivers' || mode === 'drivers') && (cfg.replaceAllRelations || cfg.unlinkOldRelations)) {
      const incomingDriverNorms = new Set(ops.filter((o) => o.kind === 'upsert_driver' || o.kind === 'update_driver').map((o) => normKey(o.name)));
      (dbTrucks || []).forEach((dt) => {
        if (!dt || !dt.deviceId || matchedDeviceIds.has(String(dt.deviceId))) return;
        if (!dt.driverName && !dt.driverId) return;
        ops.push({
          kind: 'unlink_truck_driver', collectionName: 'Truck',
          deviceId: String(dt.deviceId), truckName: dt.truckName || String(dt.deviceId),
          oldDriverId: dt.driverId || '', oldDriverName: dt.driverName || ''
        });
        updates++;
        previewRows.push({
          truck: dt.truckName || dt.deviceId,
          field: '🔓 Ancienne relation retirée',
          before: dt.driverName || dt.driverId,
          after: 'Aucun chauffeur'
        });
      });
      (existingDrivers || []).forEach((dr) => {
        if (!dr || !dr.assignedTruckDeviceId || incomingDriverNorms.has(normKey(dr.name))) return;
        if (!matchedDeviceIds.has(String(dr.assignedTruckDeviceId))) return; // Already handled via unlink_truck_driver or kept
        ops.push({
          kind: 'update_driver', collectionName: 'Driver',
          driverMongoId: dr._id, driverId: dr.driverId, name: dr.name,
          oldSituation: dr.situation || '', oldTruckDeviceId: dr.assignedTruckDeviceId, oldTruckName: dr.assignedTruckName || '',
          unassignTruck: true, newSituation: 'sans_camion', $set: {},
          reason: 'Réinitialisation relations camion↔chauffeur (Import Table)'
        });
        updates++;
        previewRows.push({ truck: dr.name, field: '🔓 Détaché ancien camion', before: dr.assignedTruckName || dr.assignedTruckDeviceId, after: 'Sans camion' });
      });
    }

    if (!ops.length && !unmatchedRows.length) {
      return { error: 'Aucune ligne exploitable trouvée dans les fichiers avec ce mapping de colonnes.' };
    }

    const prop = registerProposal({
      title: titleLabel || `Mise à jour en masse (${matchedDeviceIds.size} camion(s))`,
      summary: `${matchedDeviceIds.size} camion(s) reconnu(s) · ${updates} MAJ · ${creates} création(s) · ${unmatchedRows.length} non trouvé(s)`,
      collectionName: 'MULTI',
      isBulk: true,
      requiresConfirmation: true,
      requiresSuperuser: false,
      counts: { matched: matchedDeviceIds.size, updates, creates, unmatched: unmatchedRows.length },
      previewRows,
      unmatchedRows,
      operations: ops
    });

    // If there are unmatched rows, also generate a downloadable Excel of unmatched lines!
    let unmatchedUrl = '';
    if (unmatchedRows.length && typeof storeDownload === 'function') {
      try {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Lignes_Non_Trouvees');
        ws.addRow(['Ligne', 'Référence Fichier', 'Raison']);
        unmatchedRows.forEach((u) => ws.addRow([u.rowNum, u.ref, u.reason]));
        const buf = await wb.xlsx.writeBuffer();
        const saved = storeDownload(Buffer.from(buf), `Non_Trouves_${Date.now().toString().slice(-5)}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        unmatchedUrl = saved.downloadUrl;
        collector.downloads.push({ filename: saved.filename, downloadUrl: saved.downloadUrl, rowCount: unmatchedRows.length });
      } catch (_) {}
    }

    // Build instant 0-quota Executive Dispo Visual Card + Direction Excel Synthesis whenever a Dispo/Fleet table is parsed
    let execCard = null;
    if (matchedDeviceIds.size >= 2 && (mode === 'dispo' || mode === 'trucks_drivers' || mode === 'mixed')) {
      const panneTrucks = [], vidangeTrucks = [], sansChauffeurTrucks = [], unavailDrivers = [], panneTrailers = [];
      let dispoCount = 0, drvDispoCount = 0, recupN = 0, congeN = 0, maladieN = 0, anaN = 0, reposN = 0;
      const trkOpByDev = new Map();
      ops.filter((o) => o.kind === 'update_truck').forEach((o) => trkOpByDev.set(String(o.deviceId), o.$set || {}));
      const drvOpByDev = new Map();
      ops.filter((o) => o.kind === 'upsert_driver').forEach((o) => drvOpByDev.set(String(o.deviceId), o));
      const trlOpByDev = new Map();
      ops.filter((o) => o.kind === 'upsert_trailer').forEach((o) => trlOpByDev.set(String(o.deviceId), o));

      for (const r of rows) {
        const tn = pickCell(r, cfg.truckCol, /^(?:(?:n[°o]\s*|code\s*)?(?:camion|truck|vehicule|engin|tracteur|flotte)|code)\b/i);
        const sitT = normalizeTruckSituation(pickCell(r, cfg.situationCol, /^(?!.*(?:chauf|driver|conduct|remorq|trailer)).*(?:situation|statut|etat|dispo)/i));
        const comT = pickCell(r, cfg.truckCommentCol, /comment.*camion|note.*camion|observ.*camion/i);
        const rawD = pickCell(r, cfg.driverNameCol, /^(?:(?:nom\s*)?(?:chauffeur|conducteur|driver)|nom)$/i);
        const sitDRaw = pickCell(r, cfg.driverSituationCol, /(?:statut|situation|etat|disponibil).*ch/i);
        const comD = pickCell(r, cfg.driverCommentCol, /(?:comment|note|motif|observ).*ch/i);
        const trlN = pickCell(r, cfg.trailerCol, /^(?:(?:n[°o]\s*|code\s*)?(?:remorque|trailer|semi|citerne))$/i);
        const sitTrl = normalizeTrailerStatus(pickCell(r, cfg.trailerStatusCol, /(?:statut|etat).*(?:remorq|trailer|semi)/i));
        const comTrl = pickCell(r, cfg.trailerCommentCol, /(?:comment|note|observ).*(?:remorq|trailer|semi)/i);
        if (!tn) continue;
        const isSC = /^(?:sans\s*chauffeur|s\.?\s*c\.?)$/i.test(rawD) || /^s\.?\s*c\.?$/i.test(sitDRaw);
        if (sitT === 'panne') panneTrucks.push({ truck: tn, comment: comT || 'En panne' });
        else dispoCount++;
        if (/vidang/i.test(comT)) vidangeTrucks.push({ truck: tn, comment: comT });
        if (isSC) sansChauffeurTrucks.push(tn);
        else if (rawD) {
          const ns = normalizeDriverSituation(sitDRaw, comD);
          if (ns === 'recup') { recupN++; unavailDrivers.push({ driver: rawD, truck: tn, status: 'Récupération', code: 'recup', note: comD }); }
          else if (ns === 'conge') { congeN++; unavailDrivers.push({ driver: rawD, truck: tn, status: 'Congé', code: 'conge', note: comD }); }
          else if (ns === 'maladie') { maladieN++; unavailDrivers.push({ driver: rawD, truck: tn, status: 'Maladie', code: 'maladie', note: comD }); }
          else if (ns === 'suspendu') { anaN++; unavailDrivers.push({ driver: rawD, truck: tn, status: 'ANA / Absent', code: 'suspendu', note: comD || 'ANA' }); }
          else if (ns === 'repos') { reposN++; unavailDrivers.push({ driver: rawD, truck: tn, status: 'Indisponible / Repos', code: 'repos', note: comD }); }
          else drvDispoCount++;
        }
        if (trlN && (sitTrl === 'panne' || sitTrl === 'hors_service')) {
          panneTrailers.push({ trailer: trlN, truck: tn, comment: comTrl || 'En panne' });
        }
      }

      let synthUrl = '';
      if (typeof storeDownload === 'function' && (panneTrucks.length || vidangeTrucks.length || unavailDrivers.length || panneTrailers.length)) {
        try {
          const wbS = new ExcelJS.Workbook();
          const ws1 = wbS.addWorksheet('Synthese_Direction');
          ws1.addRow(['Indicateur', 'Nombre', 'Détails']);
          ws1.addRow(['Total Camions', matchedDeviceIds.size, `${dispoCount} Disponible · ${panneTrucks.length} En panne · ${sansChauffeurTrucks.length} Sans Chauffeur`]);
          ws1.addRow(['Vidanges Signalées', vidangeTrucks.length, vidangeTrucks.map((x) => x.truck).join(', ')]);
          ws1.addRow(['Chauffeurs Indisponibles', unavailDrivers.length, `${recupN} Récup · ${congeN} Congé · ${maladieN} Maladie · ${anaN} ANA · ${reposN} Repos`]);
          ws1.addRow(['Remorques En Panne', panneTrailers.length, panneTrailers.map((x) => `${x.trailer}(${x.truck})`).join(', ')]);
          const ws2 = wbS.addWorksheet('Camions_En_Panne');
          ws2.addRow(['Camion', 'Motif / Panne']);
          panneTrucks.forEach((x) => ws2.addRow([x.truck, x.comment]));
          const ws3 = wbS.addWorksheet('Chauffeurs_Indisponibles');
          ws3.addRow(['Chauffeur', 'Camion', 'Statut', 'Commentaire']);
          unavailDrivers.forEach((x) => ws3.addRow([x.driver, x.truck, x.status, x.note || '']));
          const sBuf = await wbS.xlsx.writeBuffer();
          const savedS = storeDownload(Buffer.from(sBuf), `Synthese_Dispo_Direction_${new Date().toISOString().slice(0, 10)}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          synthUrl = savedS.downloadUrl;
          collector.downloads.push({ filename: savedS.filename, downloadUrl: savedS.downloadUrl, rowCount: matchedDeviceIds.size });
        } catch (_) {}
      }
      execCard = {
        type: 'executive_dispo_card',
        title: `Audit Exécutif Dispo — ${matchedDeviceIds.size} Camions`,
        date: new Date().toLocaleDateString('fr-FR'),
        kpis: {
          total: matchedDeviceIds.size, dispo: dispoCount, panne: panneTrucks.length,
          vidange: vidangeTrucks.length, sansChauffeur: sansChauffeurTrucks.length,
          driversDispo: drvDispoCount, recup: recupN, conge: congeN, maladie: maladieN, ana: anaN, repos: reposN,
          panneTrailers: panneTrailers.length
        },
        panneTrucks, vidangeTrucks, sansChauffeurTrucks, unavailDrivers, panneTrailers,
        synthExcelUrl: synthUrl
      };
      collector.actions.push(execCard);
      void trkOpByDev; void drvOpByDev; void trlOpByDev;
    }

    collector.steps.push(`📊 Dry-Run: ${matchedDeviceIds.size} camions, ${ops.length} op(s), ${unmatchedRows.length} non trouvés`);
    const bulkCard = makeProposalActionCard(prop);
    collector.actions.push(bulkCard);
    if (collector.uiCommands) {
      collector.uiCommands.push({
        type: 'open_db_guard_modal',
        autoRun: true,
        label: '🛡️ Contrôle MongoDB (' + ops.length + ' op.)',
        payload: { proposalId: prop.proposalId }
      });
    }
    return {
      proposalId: prop.proposalId,
      applied: false,
      previewReady: true,
      requiresConfirmation: true,
      requiresDoubleConfirm: true,
      counts: prop.counts,
      executiveSummary: execCard ? execCard.kpis : undefined,
      unmatchedExcel: unmatchedUrl || undefined,
      samplePreview: previewRows.slice(0, 8),
      sampleUnmatched: unmatchedRows.slice(0, 8)
    };
  }

  // ── TOOL 4: Deterministic Bulk Excel / Folder / ZIP Apply ──
  async function proposeBulkExcelApply(fleet, args, collector) {
    const batch = uploadBatches.get(String(args.batchId || ''));
    if (!batch) {
      return { error: 'Lot Excel introuvable ou expiré (>15 min). Veuillez ré-importer le fichier ou dossier Excel.' };
    }
    const allRows = [];
    batch.tables.forEach((t) => {
      if (args.sheetName && normKey(t.sheet) !== normKey(args.sheetName)) return;
      allRows.push(...t.rows);
    });
    // Guard against LLM passing ambiguous/wrong column overrides when section-disambiguated columns exist
    const safeArgs = Object.assign({}, args || {});
    const sampleKeys = allRows[0] ? Object.keys(allRows[0]) : [];
    const plainKey = (k) => String(k || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const hasKey = (v) => v && sampleKeys.some((k) => normKey(k) === normKey(v));
    if (safeArgs.immatCol && (!hasKey(safeArgs.immatCol) || /remorq|trailer|semi/.test(plainKey(safeArgs.immatCol)))) delete safeArgs.immatCol;
    if (safeArgs.situationCol && (!hasKey(safeArgs.situationCol) || /chauf|driver|remorq|trailer/.test(plainKey(safeArgs.situationCol)))) delete safeArgs.situationCol;
    if (safeArgs.driverSituationCol && (!hasKey(safeArgs.driverSituationCol) || /camion|truck|remorq|trailer/.test(plainKey(safeArgs.driverSituationCol)))) delete safeArgs.driverSituationCol;
    if (safeArgs.trailerCol && (!hasKey(safeArgs.trailerCol) || (/immat|plate|matricul/.test(plainKey(safeArgs.trailerCol)) && sampleKeys.some((k) => /^remorque$/i.test(plainKey(k)))))) delete safeArgs.trailerCol;
    if (safeArgs.trailerStatusCol && (!hasKey(safeArgs.trailerStatusCol) || /camion|truck|chauf|driver/.test(plainKey(safeArgs.trailerStatusCol)))) delete safeArgs.trailerStatusCol;
    return await buildBulkRowsProposal(
      fleet,
      allRows,
      safeArgs,
      safeArgs.title || `Import Excel (${batch.tables.length} feuille(s), ${allRows.length} lignes)`,
      collector
    );
  }

  // ── TOOL 5: Vision OCR Extracted Records Apply (PDF / Photo scans) ──
  async function proposeOcrRecordsApply(fleet, args, collector) {
    const rows = Array.isArray(args.records) ? args.records : [];
    if (!rows.length) return { error: 'Aucun enregistrement OCR fourni.' };
    return await buildBulkRowsProposal(
      fleet,
      rows,
      {
        mode: args.mode || 'mixed',
        docType: args.docType || '',
        chassisCol: 'chassisNumber',
        immatCol: 'immatriculation',
        truckCol: 'truckName',
        driverNameCol: 'driverName',
        driverPhoneCol: 'driverPhone',
        driverSituationCol: 'driverSituation',
        trailerCol: 'trailer',
        carteNaftalCol: 'carteNaftal',
        docTypeCol: 'docType',
        docNumberCol: 'docNumber',
        issueDateCol: 'issueDate',
        expiryDateCol: 'expiryDate'
      },
      args.title || `Import OCR (${rows.length} ligne(s) scannée(s))`,
      collector
    );
  }

  function snapOnce(map, doc) {
    if (!doc || !doc._id) return;
    const key = String(doc._id);
    if (!map.has(key)) map.set(key, doc.toObject ? doc.toObject() : Object.assign({}, doc));
  }

  function makeHistoryRow(p) {
    return {
      historyId: `AIH-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      timestamp: new Date(),
      startDate: p.startDate || new Date(),
      endDate: p.endDate || null,
      eventType: p.eventType || 'status_change',
      entityType: p.entityType || 'driver',
      fromTruckDeviceId: String(p.fromTruckDeviceId || ''),
      fromTruckName: String(p.fromTruckName || ''),
      toTruckDeviceId: String(p.toTruckDeviceId || ''),
      toTruckName: String(p.toTruckName || ''),
      previousSituation: String(p.previousSituation || ''),
      newSituation: String(p.newSituation || ''),
      truckDeviceId: String(p.truckDeviceId || ''),
      truckName: String(p.truckName || ''),
      truckPlate: String(p.truckPlate || ''),
      driverId: String(p.driverId || ''),
      driverName: String(p.driverName || ''),
      driverPhone: String(p.driverPhone || ''),
      trailerId: String(p.trailerId || ''),
      trailerPlate: String(p.trailerPlate || ''),
      trailerType: String(p.trailerType || ''),
      origin: String(p.origin || ''),
      destination: String(p.destination || ''),
      cargo: String(p.cargo || ''),
      orderRef: String(p.orderRef || ''),
      startOdometer: p.startOdometer != null ? Number(p.startOdometer) : undefined,
      endOdometer: p.endOdometer != null ? Number(p.endOdometer) : undefined,
      distanceKm: p.distanceKm != null ? Number(p.distanceKm) : undefined,
      clientId: String(p.clientId || ''),
      clientName: String(p.clientName || ''),
      finalClientId: String(p.finalClientId || ''),
      finalClientName: String(p.finalClientName || ''),
      currentPhase: String(p.currentPhase || ''),
      isAutoDetected: !!p.isAutoDetected,
      legs: Array.isArray(p.legs) ? p.legs : undefined,
      status: p.status || 'completed',
      notes: String(p.notes || ''),
      performedBy: String(p.performedBy || 'Douroub AI')
    };
  }

  async function applyDriverSyncAndHistory(ctx) {
    const {
      driverDoc, newTruckDeviceId, newTruckName, unassignTruck, newSituation,
      updates, reason, actorName, snapTrucks, snapDrivers, createdByCol, historyToInsert
    } = ctx;
    snapOnce(snapDrivers, driverDoc);
    const oldTruckId = String(driverDoc.assignedTruckDeviceId || '');
    const oldTruckName = String(driverDoc.assignedTruckName || '');
    const oldSit = String(driverDoc.situation || '');

    if (updates && typeof updates === 'object') {
      ['name', 'phone', 'licenseNumber', 'licenseCategory', 'licenseExpiry', 'assignedTrailer', 'notes'].forEach((k) => {
        if (updates[k] !== undefined && updates[k] !== '') driverDoc[k] = updates[k];
      });
    }

    if (newSituation && newSituation !== oldSit) {
      driverDoc.situation = newSituation;
      driverDoc.statusUpdatedAt = new Date();
      historyToInsert.push(makeHistoryRow({
        eventType: 'status_change',
        entityType: 'driver',
        previousSituation: oldSit,
        newSituation,
        truckDeviceId: newTruckDeviceId || oldTruckId || '',
        truckName: newTruckName || oldTruckName || '',
        driverId: driverDoc.driverId, driverName: driverDoc.name, driverPhone: driverDoc.phone || '',
        notes: reason || `Situation chauffeur ${driverDoc.name} : ${oldSit || '—'} → ${newSituation}`,
        status: 'completed', performedBy: actorName
      }));
    }

    if (unassignTruck && oldTruckId) {
      const oldT = await Truck.findOne({ deviceId: oldTruckId });
      if (oldT) { snapOnce(snapTrucks, oldT); oldT.driverId = ''; oldT.driverName = ''; oldT.driverPhone = ''; await oldT.save(); }
      driverDoc.assignedTruckDeviceId = ''; driverDoc.assignedTruckName = '';
      driverDoc.statusUpdatedAt = new Date();
      historyToInsert.push(makeHistoryRow({
        eventType: 'unassign', entityType: 'driver',
        fromTruckDeviceId: oldTruckId, fromTruckName: oldTruckName,
        truckDeviceId: oldTruckId, truckName: oldTruckName,
        driverId: driverDoc.driverId, driverName: driverDoc.name, driverPhone: driverDoc.phone || '',
        notes: reason || `Retrait de ${driverDoc.name} du camion ${oldTruckName}`,
        status: 'completed', performedBy: actorName
      }));
    } else if (newTruckDeviceId && String(newTruckDeviceId) !== oldTruckId) {
      const dstId = String(newTruckDeviceId);
      if (oldTruckId) {
        const oldT = await Truck.findOne({ deviceId: oldTruckId });
        const sameOwner = oldT && (normKey(oldT.driverName) === normKey(driverDoc.name) || (!oldT.driverName && oldT.driverId && oldT.driverId === driverDoc.driverId));
        if (sameOwner) {
          snapOnce(snapTrucks, oldT); oldT.driverId = ''; oldT.driverName = ''; oldT.driverPhone = ''; await oldT.save();
        }
      }
      const replacedList = await Driver.find({ assignedTruckDeviceId: dstId, _id: { $ne: driverDoc._id } });
      for (const prevDrv of replacedList) {
        snapOnce(snapDrivers, prevDrv);
        prevDrv.assignedTruckDeviceId = ''; prevDrv.assignedTruckName = ''; prevDrv.statusUpdatedAt = new Date();
        await prevDrv.save();
        historyToInsert.push(makeHistoryRow({
          eventType: 'swap_driver', entityType: 'driver',
          fromTruckDeviceId: dstId, fromTruckName: newTruckName,
          truckDeviceId: dstId, truckName: newTruckName,
          driverId: prevDrv.driverId, driverName: prevDrv.name, driverPhone: prevDrv.phone || '',
          notes: `Remplacé par ${driverDoc.name} sur ${newTruckName}`,
          status: 'swapped', performedBy: actorName
        }));
      }
      const newT = await Truck.findOne({ deviceId: dstId });
      let newPlate = '';
      if (newT) {
        snapOnce(snapTrucks, newT);
        newPlate = newT.immatriculation || '';
        newT.driverId = driverDoc.driverId; newT.driverName = driverDoc.name;
        if (driverDoc.phone) newT.driverPhone = driverDoc.phone;
        await newT.save();
      } else {
        const ct = await Truck.create({ deviceId: dstId, truckName: newTruckName, driverId: driverDoc.driverId, driverName: driverDoc.name, driverPhone: driverDoc.phone || '' });
        createdByCol.Truck.push(ct._id);
      }
      driverDoc.assignedTruckDeviceId = dstId; driverDoc.assignedTruckName = newTruckName;
      driverDoc.statusUpdatedAt = new Date();
      historyToInsert.push(makeHistoryRow({
        eventType: oldTruckId ? 'swap_truck' : 'assignment',
        entityType: 'driver',
        fromTruckDeviceId: oldTruckId || '',
        fromTruckName: oldTruckName || '',
        toTruckDeviceId: dstId,
        toTruckName: newTruckName,
        truckDeviceId: dstId, truckName: newTruckName, truckPlate: newPlate,
        driverId: driverDoc.driverId, driverName: driverDoc.name, driverPhone: driverDoc.phone || '',
        notes: oldTruckName
          ? `${reason ? reason + ' — ' : ''}moved from ${oldTruckName} to ${newTruckName} (Déplacé de ${oldTruckName} vers ${newTruckName})`
          : (reason || `Affectation de ${driverDoc.name} sur ${newTruckName}`),
        status: 'active', performedBy: actorName
      }));
    } else if (oldTruckId && updates && (updates.name || updates.phone)) {
      const sameT = await Truck.findOne({ deviceId: oldTruckId });
      if (sameT) { snapOnce(snapTrucks, sameT); sameT.driverName = driverDoc.name; if (driverDoc.phone) sameT.driverPhone = driverDoc.phone; await sameT.save(); }
    }
    await driverDoc.save();
  }

  async function applyTrailerSyncAndHistory(op, ctx) {
    const { actorName, snapTrucks, snapTrailers, historyToInsert } = ctx;
    const trl = await Trailer.findById(op.trailerMongoId);
    if (!trl) return 0;
    snapOnce(snapTrailers, trl);
    const oldStatus = String(trl.status || '');
    const oldTruckId = String(trl.attachedTruckDeviceId || '');
    const oldTruckName = String(trl.attachedTruckName || '');
    Object.keys(op.$set || {}).forEach((k) => { trl[k] = op.$set[k]; });
    if (op.$set && op.$set.status && op.$set.status !== oldStatus) {
      historyToInsert.push(makeHistoryRow({
        eventType: 'status_change', entityType: 'trailer',
        previousSituation: oldStatus, newSituation: op.$set.status,
        truckDeviceId: oldTruckId, truckName: oldTruckName,
        trailerId: trl.trailerId, trailerPlate: trl.immatriculation, trailerType: trl.type || '',
        notes: op.reason || `Statut remorque ${trl.immatriculation} : ${oldStatus || '—'} → ${op.$set.status}`,
        status: 'completed', performedBy: actorName
      }));
    }
    if (op.detachTruck && oldTruckId) {
      const oldT = await Truck.findOne({ deviceId: oldTruckId });
      if (oldT) { snapOnce(snapTrucks, oldT); oldT.trailerId = ''; oldT.trailer = ''; await oldT.save(); }
      trl.attachedTruckDeviceId = ''; trl.attachedTruckName = '';
      if (!op.$set || !op.$set.status) trl.status = 'disponible';
      historyToInsert.push(makeHistoryRow({
        eventType: 'swap_trailer', entityType: 'trailer',
        fromTruckDeviceId: oldTruckId, fromTruckName: oldTruckName,
        truckDeviceId: oldTruckId, truckName: oldTruckName,
        trailerId: trl.trailerId, trailerPlate: trl.immatriculation, trailerType: trl.type || '',
        notes: op.reason || `Remorque ${trl.immatriculation} détachée de ${oldTruckName}`,
        status: 'completed', performedBy: actorName
      }));
    } else if (op.newTruckDeviceId && String(op.newTruckDeviceId) !== oldTruckId) {
      const dstId = String(op.newTruckDeviceId);
      if (oldTruckId) {
        const oldT = await Truck.findOne({ deviceId: oldTruckId });
        const sameTrl = oldT && (normKey(oldT.trailer) === normKey(trl.immatriculation) || (!oldT.trailer && oldT.trailerId && oldT.trailerId === trl.trailerId));
        if (sameTrl) { snapOnce(snapTrucks, oldT); oldT.trailerId = ''; oldT.trailer = ''; await oldT.save(); }
      }
      const newT = await Truck.findOne({ deviceId: dstId });
      if (newT) { snapOnce(snapTrucks, newT); newT.trailerId = trl.trailerId; newT.trailer = trl.immatriculation; await newT.save(); }
      trl.attachedTruckDeviceId = dstId; trl.attachedTruckName = op.newTruckName;
      if (!op.$set || !op.$set.status) trl.status = 'attele';
      historyToInsert.push(makeHistoryRow({
        eventType: 'swap_trailer', entityType: 'trailer',
        fromTruckDeviceId: oldTruckId || '', fromTruckName: oldTruckName || '',
        toTruckDeviceId: dstId, toTruckName: op.newTruckName,
        truckDeviceId: dstId, truckName: op.newTruckName,
        trailerId: trl.trailerId, trailerPlate: trl.immatriculation, trailerType: trl.type || '',
        notes: op.reason || `Remorque ${trl.immatriculation} : ${oldTruckName || 'Libre'} → ${op.newTruckName}`,
        status: 'active', performedBy: actorName
      }));
    }
    await trl.save();
    return 1;
  }

  // ── EXECUTE APPROVED PROPOSAL + 30-DAY SAFETY BACKUP + AUDIT ──
  async function executeProposal(proposalId, req, options) {
    const opts = options || {};
    const prop = pendingProposals.get(proposalId);
    if (!prop) throw new Error('Proposition introuvable ou expirée (>25 min). Relancez la demande dans le chat.');
    if (prop.executed) throw new Error('Cette proposition a déjà été appliquée.');
    if (!prop.operations || !prop.operations.length) throw new Error('Aucune opération à exécuter.');
    const bodyDouble = !!(req && req.body && req.body.confirmedDouble === true);
    if (!opts.confirmedDouble && !bodyDouble) {
      throw new Error('Double confirmation obligatoire : validez dans la fenêtre de contrôle avant toute écriture MongoDB.');
    }

    const actorName = (auditSafety && typeof auditSafety.getReqUsername === 'function' && auditSafety.getReqUsername(req)) || 'Douroub AI';
    const createdByCol = { Truck: [], VehicleReference: [], Driver: [], Trailer: [], Maintenance: [], Refuel: [], RepairOrder: [], AtelierBon: [], FleetAssignmentHistory: [] };
    const snapTrucks = new Map(), snapDrivers = new Map(), snapTrailers = new Map(), snapMaint = new Map(), snapRO = new Map(), snapBon = new Map(), snapSettings = new Map();
    const historyToInsert = [];
    const vidangeDevicesToReconcile = new Set();

    const truckIds = [...new Set(prop.operations.filter((o) => o.kind === 'update_truck').map((o) => o.deviceId))];
    const prevTruckByDev = new Map();
    if (truckIds.length) {
      const prevTrucks = await Truck.find({ deviceId: { $in: truckIds } }).lean();
      prevTrucks.forEach((t) => { snapOnce(snapTrucks, t); prevTruckByDev.set(String(t.deviceId), t); });
    }
    const docIds = prop.operations.filter((o) => o.kind === 'update_doc_by_id' || (o.kind === 'upsert_doc' && o.existingId)).map((o) => o.docId || o.existingId);
    const prevDocs = docIds.length ? await VehicleReference.find({ _id: { $in: docIds } }).lean() : [];

    const truckBulk = [], docBulkUpdate = [], docInserts = [], maintInserts = [], maintUpdates = [], refuelInserts = [];
    const roOps = [], bonOps = [], missionOps = [], driverOps = [], updateDriverOps = [], trailerOps = [], upsertTrailerOps = [], clientZoneOps = [], unlinkTruckOps = [];
    prop.operations.forEach((op) => {
      if (op.kind === 'update_truck') {
        const prevT = prevTruckByDev.get(String(op.deviceId));
        if (op.$set && op.$set.situation && (!prevT || prevT.situation !== op.$set.situation)) {
          historyToInsert.push(makeHistoryRow({
            eventType: 'status_change', entityType: 'truck',
            previousSituation: (prevT && prevT.situation) || 'disponible', newSituation: op.$set.situation,
            truckDeviceId: String(op.deviceId), truckName: op.truckName,
            truckPlate: (prevT && prevT.immatriculation) || '',
            notes: `Situation camion ${op.truckName} : ${(prevT && prevT.situation) || 'disponible'} → ${op.$set.situation}`,
            status: 'completed', performedBy: actorName
          }));
        }
        truckBulk.push({ updateOne: { filter: { deviceId: op.deviceId }, update: { $set: Object.assign({ truckName: op.truckName }, op.$set) }, upsert: true } });
      } else if (op.kind === 'update_doc_by_id') {
        docBulkUpdate.push({ updateOne: { filter: { _id: op.docId }, update: { $set: { expiryDate: op.expiryDate } } } });
      } else if (op.kind === 'upsert_doc') {
        if (op.existingId) {
          docBulkUpdate.push({ updateOne: { filter: { _id: op.existingId }, update: { $set: { refNumber: op.refNumber, issueDate: op.issueDate, expiryDate: op.expiryDate, notes: op.notes } } } });
        } else {
          docInserts.push({ deviceId: op.deviceId, truckName: op.truckName, refName: op.refName, refNumber: op.refNumber, issueDate: op.issueDate, expiryDate: op.expiryDate, reminderDays: op.reminderDays || 30, notes: op.notes });
        }
      } else if (op.kind === 'insert_maintenance') { maintInserts.push(op.doc); }
      else if (op.kind === 'update_maintenance') { maintUpdates.push(op); }
      else if (op.kind === 'insert_refuel') { refuelInserts.push(op.doc); }
      else if (op.kind === 'upsert_repair_order') { roOps.push(op); }
      else if (op.kind === 'upsert_atelier_bon') { bonOps.push(op); }
      else if (op.kind === 'manage_mission') { missionOps.push(op); }
      else if (op.kind === 'upsert_driver') { driverOps.push(op); }
      else if (op.kind === 'update_driver') { updateDriverOps.push(op); }
      else if (op.kind === 'update_trailer') { trailerOps.push(op); }
      else if (op.kind === 'upsert_trailer') { upsertTrailerOps.push(op); }
      else if (op.kind === 'upsert_client_zone') { clientZoneOps.push(op); }
      else if (op.kind === 'unlink_truck_driver') { unlinkTruckOps.push(op); }
    });

    let appliedCount = 0;
    if (truckBulk.length) { await Truck.bulkWrite(truckBulk, { ordered: false }); appliedCount += truckBulk.length; }
    if (docBulkUpdate.length) { await VehicleReference.bulkWrite(docBulkUpdate, { ordered: false }); appliedCount += docBulkUpdate.length; }
    if (docInserts.length) { const ins = await VehicleReference.insertMany(docInserts); ins.forEach((d) => createdByCol.VehicleReference.push(d._id)); appliedCount += ins.length; }
    if (maintInserts.length) {
      const ins = await Maintenance.insertMany(maintInserts);
      ins.forEach((d) => {
        createdByCol.Maintenance.push(d._id);
        if (/vidange/i.test(String(d.type || '')) && d.deviceId) vidangeDevicesToReconcile.add(String(d.deviceId));
      });
      appliedCount += ins.length;
    }
    if (refuelInserts.length && Refuel) {
      const ins = await Refuel.insertMany(refuelInserts);
      ins.forEach((d) => createdByCol.Refuel.push(d._id));
      appliedCount += ins.length;
    }
    if (maintUpdates.length && Maintenance) {
      for (const mop of maintUpdates) {
        const existingM = mop.recordId ? await Maintenance.findById(mop.recordId) : null;
        if (!existingM) continue;
        const isVid = /vidange/i.test(String(existingM.type || ''));
        if (isVid && mop.$set) {
          if (mop.$set.status && /^(annul|cancel|supprim|delet|remov|eras|purg|void|effac|arch|invalid)/i.test(String(mop.$set.status))) {
            throw new Error("I simply can't cancel or delete vidange history — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME).");
          }
          if (mop.$set.type && !/vidange/i.test(String(mop.$set.type))) {
            throw new Error("I simply can't remove the Vidange type from historical vidange records — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME).");
          }
          if (mop.$set.odometer !== undefined && Number(mop.$set.odometer) <= 0 && Number(existingM.odometer) > 0) {
            throw new Error("I simply can't zero out the odometer on an existing vidange record — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME).");
          }
        }
        snapOnce(snapMaint, existingM);
        Object.keys(mop.$set || {}).forEach((k) => { if (mop.$set[k] !== undefined) existingM[k] = mop.$set[k]; });
        await existingM.save();
        if (isVid && existingM.deviceId) vidangeDevicesToReconcile.add(String(existingM.deviceId));
        appliedCount++;
      }
    }
    if (roOps.length && RepairOrder) {
      for (const rop of roOps) {
        let ro = rop.recordId ? await RepairOrder.findById(rop.recordId) : (rop.reference ? await RepairOrder.findOne({ reference: rop.reference }) : null);
        if (ro) {
          snapOnce(snapRO, ro);
          Object.keys(rop.$set || {}).forEach((k) => { if (rop.$set[k] !== undefined) ro[k] = rop.$set[k]; });
          ro.updatedAt = new Date();
          await ro.save();
        } else {
          ro = await RepairOrder.create(Object.assign({ reference: rop.reference || ('OR-' + Date.now().toString(36).toUpperCase()), status: 'en_cours', date: new Date().toISOString().slice(0, 10) }, rop.doc || rop.$set || {}));
          createdByCol.RepairOrder.push(ro._id);
        }
        appliedCount++;
      }
    }
    if (bonOps.length && AtelierBonModel) {
      for (const bop of bonOps) {
        let bon = bop.recordId ? await AtelierBonModel.findById(bop.recordId) : (bop.ref ? await AtelierBonModel.findOne({ ref: bop.ref }) : null);
        if (bon) {
          snapOnce(snapBon, bon);
          Object.keys(bop.$set || {}).forEach((k) => { if (bop.$set[k] !== undefined) bon[k] = bop.$set[k]; });
          if (bop.$set && bop.$set.status) {
            bon.statusHistory = Array.isArray(bon.statusHistory) ? bon.statusHistory : [];
            bon.statusHistory.push({ status: bop.$set.status, at: new Date(), by: actorName });
            if (bop.$set.status === 'cloture' || bop.$set.status === 'ferme' || bop.$set.status === 'termine') bon.closedAt = new Date();
          }
          await bon.save();
        } else {
          const ref = bop.ref || ('BON-' + new Date().getFullYear() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase());
          bon = await AtelierBonModel.create(Object.assign({ ref, year: new Date().getFullYear(), status: 'ouvert', openedAt: new Date(), createdBy: actorName }, bop.doc || bop.$set || {}));
          createdByCol.AtelierBon.push(bon._id);
        }
        appliedCount++;
      }
    }
    if (missionOps.length && FleetAssignmentHistory) {
      for (const ms of missionOps) {
        if (ms.action === 'add_leg') {
          const activeFilter = ms.missionMongoId ? { _id: ms.missionMongoId } : (ms.historyId ? { historyId: ms.historyId } : { status: 'active', eventType: 'mission_start', ...(ms.truckDeviceId ? { truckDeviceId: ms.truckDeviceId } : (ms.driverId ? { driverId: ms.driverId } : {})) });
          const actMiss = await FleetAssignmentHistory.findOne(activeFilter).sort({ timestamp: -1 });
          if (!actMiss) throw new Error('Aucune mission active trouvée pour ajouter cette étape.');
          if (!Array.isArray(actMiss.legs)) actMiss.legs = [];
          actMiss.legs.push({
            seq: actMiss.legs.length + 1, type: ms.legType || 'stop', zoneName: ms.legZoneName || '',
            clientName: ms.clientName || '', finalClientName: ms.finalClientName || '',
            enteredAt: new Date(), note: ms.notes || ''
          });
          if (ms.legType === 'delivery' && ms.legZoneName && actMiss.destination && !actMiss.destination.includes(ms.legZoneName)) {
            actMiss.destination = `${actMiss.destination} → ${ms.finalClientName || ms.legZoneName}`;
          }
          await actMiss.save();
          appliedCount++;
        } else if (ms.action === 'complete') {
          const activeFilter = ms.missionMongoId ? { _id: ms.missionMongoId } : (ms.historyId ? { historyId: ms.historyId } : { status: 'active', eventType: 'mission_start', ...(ms.truckDeviceId ? { truckDeviceId: ms.truckDeviceId } : (ms.driverId ? { driverId: ms.driverId } : {})) });
          const actMiss = await FleetAssignmentHistory.findOne(activeFilter).sort({ timestamp: -1 });
          if (actMiss) {
            actMiss.status = 'completed';
            actMiss.endDate = new Date();
            if (ms.endOdometer > 0) {
              actMiss.endOdometer = ms.endOdometer;
              if (actMiss.startOdometer > 0 && ms.endOdometer >= actMiss.startOdometer) actMiss.distanceKm = ms.endOdometer - actMiss.startOdometer;
            }
            if (ms.notes) actMiss.notes = (actMiss.notes ? actMiss.notes + ' · ' : '') + ms.notes;
            await actMiss.save();
          }
          const tId = ms.truckDeviceId || (actMiss && actMiss.truckDeviceId) || '';
          const dId = ms.driverId || (actMiss && actMiss.driverId) || '';
          if (tId && Truck) {
            const trk = await Truck.findOne({ deviceId: tId });
            if (trk) { snapOnce(snapTrucks, trk); trk.situation = 'disponible'; trk.currentMissionId = ''; await trk.save(); }
          }
          if (dId && Driver) {
            const drv = await Driver.findOne({ driverId: dId });
            if (drv) { snapOnce(snapDrivers, drv); drv.situation = 'disponible'; drv.currentMissionId = ''; drv.currentOrigin = ''; drv.currentDestination = ''; drv.currentCargo = ''; drv.statusUpdatedAt = new Date(); await drv.save(); }
          }
          if (tId && Trailer) {
            const trl = await Trailer.findOne({ attachedTruckDeviceId: tId });
            if (trl) { snapOnce(snapTrailers, trl); trl.status = 'attele'; await trl.save(); }
          }
          historyToInsert.push(makeHistoryRow({
            eventType: 'mission_complete', entityType: 'mission',
            previousSituation: 'mission', newSituation: 'disponible',
            truckDeviceId: tId, truckName: ms.truckName || (actMiss && actMiss.truckName) || '',
            driverId: dId, driverName: ms.driverName || (actMiss && actMiss.driverName) || '',
            origin: (actMiss && actMiss.origin) || '', destination: (actMiss && actMiss.destination) || '',
            cargo: (actMiss && actMiss.cargo) || '', orderRef: (actMiss && actMiss.orderRef) || '',
            endOdometer: ms.endOdometer || undefined,
            notes: ms.notes || `Mission terminée (${(actMiss && actMiss.origin) || ''} → ${(actMiss && actMiss.destination) || ''})`,
            status: 'completed', performedBy: actorName
          }));
          appliedCount++;
        } else {
          const mId = ms.orderRef || ('MISS-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase());
          await FleetAssignmentHistory.updateMany({ status: 'active', eventType: 'mission_start', ...(ms.truckDeviceId ? { truckDeviceId: ms.truckDeviceId } : { driverId: ms.driverId }) }, { $set: { status: 'completed', endDate: new Date() } });
          historyToInsert.push(makeHistoryRow({
            eventType: 'mission_start', entityType: 'mission',
            previousSituation: 'disponible', newSituation: 'mission',
            truckDeviceId: ms.truckDeviceId || '', truckName: ms.truckName || '', truckPlate: ms.truckPlate || '',
            driverId: ms.driverId || '', driverName: ms.driverName || '', driverPhone: ms.driverPhone || '',
            trailerId: ms.trailerId || '', trailerPlate: ms.trailerPlate || '',
            origin: ms.origin || '', destination: ms.destination || '', cargo: ms.cargo || 'Marchandise générale',
            clientId: ms.clientId || '', clientName: ms.clientName || '',
            finalClientId: ms.finalClientId || '', finalClientName: ms.finalClientName || '',
            legs: Array.isArray(ms.legs) && ms.legs.length ? ms.legs : [
              { seq: 1, type: 'loading', zoneName: ms.origin || '', clientName: ms.clientName || '', enteredAt: new Date(), note: 'Départ' },
              { seq: 2, type: 'delivery', zoneName: ms.destination || '', clientName: ms.clientName || '', finalClientName: ms.finalClientName || '', note: 'Destination' }
            ],
            orderRef: mId, startOdometer: ms.startOdometer || 0,
            notes: ms.notes || `Mission ${mId}: ${ms.origin || ''} → ${ms.destination || ''}`,
            status: 'active', performedBy: actorName
          }));
          if (ms.truckDeviceId && Truck) {
            const trk = await Truck.findOne({ deviceId: ms.truckDeviceId });
            if (trk) { snapOnce(snapTrucks, trk); trk.situation = 'mission'; trk.currentOrigin = ms.origin || ''; trk.currentDestination = ms.destination || ''; trk.currentCargo = ms.cargo || ''; trk.currentMissionId = mId; await trk.save(); }
          }
          if ((ms.driverId || ms.driverName) && Driver) {
            const drv = await Driver.findOne(ms.driverId ? { driverId: ms.driverId } : { name: ms.driverName });
            if (drv) { snapOnce(snapDrivers, drv); drv.situation = 'mission'; drv.currentOrigin = ms.origin || ''; drv.currentDestination = ms.destination || ''; drv.currentCargo = ms.cargo || ''; drv.currentMissionId = mId; drv.statusUpdatedAt = new Date(); await drv.save(); }
          }
          if (ms.truckDeviceId && Trailer) {
            const trl = await Trailer.findOne({ attachedTruckDeviceId: ms.truckDeviceId });
            if (trl) { snapOnce(snapTrailers, trl); trl.status = 'mission'; await trl.save(); }
          }
          appliedCount++;
        }
      }
    }

    if (Driver && (updateDriverOps.length || driverOps.length)) {
      for (const uop of updateDriverOps) {
        let doc = uop.driverMongoId ? await Driver.findById(uop.driverMongoId) : null;
        if (!doc && uop.createDoc) {
          doc = await Driver.create({ driverId: 'DRV_' + crypto.randomBytes(4).toString('hex').toUpperCase(), name: uop.name, situation: uop.newSituation || 'disponible', phone: (uop.$set && uop.$set.phone) || '', licenseNumber: (uop.$set && uop.$set.licenseNumber) || '', licenseCategory: (uop.$set && uop.$set.licenseCategory) || '', licenseExpiry: (uop.$set && uop.$set.licenseExpiry) || undefined, notes: (uop.$set && uop.$set.notes) || '' });
          createdByCol.Driver.push(doc._id);
          historyToInsert.push(makeHistoryRow({
            eventType: 'status_change', driverId: doc.driverId, driverName: doc.name, driverPhone: doc.phone || '',
            notes: uop.reason || `Création chauffeur ${doc.name} (${doc.situation})`,
            status: 'completed', performedBy: actorName
          }));
          if (uop.newTruckDeviceId) await applyDriverSyncAndHistory({ driverDoc: doc, newTruckDeviceId: uop.newTruckDeviceId, newTruckName: uop.newTruckName, unassignTruck: false, newSituation: '', updates: null, reason: uop.reason, actorName, snapTrucks, snapDrivers, createdByCol, historyToInsert });
        } else if (doc) {
          await applyDriverSyncAndHistory({ driverDoc: doc, newTruckDeviceId: uop.newTruckDeviceId, newTruckName: uop.newTruckName, unassignTruck: uop.unassignTruck, newSituation: uop.newSituation, updates: uop.$set, reason: uop.reason, actorName, snapTrucks, snapDrivers, createdByCol, historyToInsert });
        }
        appliedCount++;
      }
      if (driverOps.length > 3 && typeof Driver.bulkWrite === 'function') {
        const allDrv = await Driver.find({}).lean();
        const byIdD = new Map(), byNameD = new Map(), byTruckD = new Map();
        allDrv.forEach((d) => {
          if (d.driverId) byIdD.set(String(d.driverId), d);
          byNameD.set(normKey(d.name), d);
          if (d.assignedTruckDeviceId) byTruckD.set(String(d.assignedTruckDeviceId), d);
        });
        const drvBulk = [], drvIns = [], trkDrvBulk = [], touchedIds = new Set();
        const incomingTruckDevSet = new Set(driverOps.map((o) => String(o.deviceId || '')).filter(Boolean));
        for (const dop of driverOps) {
          if (!dop.name) continue;
          const ex = (dop.driverId && byIdD.get(String(dop.driverId))) || byNameD.get(normKey(dop.name));
          const dstId = String(dop.deviceId || '');
          const prevOnDst = dstId ? byTruckD.get(dstId) : null;
          if (prevOnDst && (!ex || String(prevOnDst._id) !== String(ex._id)) && !touchedIds.has(String(prevOnDst._id))) {
            snapOnce(snapDrivers, prevOnDst); touchedIds.add(String(prevOnDst._id));
            drvBulk.push({ updateOne: { filter: { _id: prevOnDst._id }, update: { $set: { assignedTruckDeviceId: '', assignedTruckName: '', statusUpdatedAt: new Date() } } } });
            historyToInsert.push(makeHistoryRow({ eventType: 'swap_driver', entityType: 'driver', fromTruckDeviceId: dstId, fromTruckName: dop.truckName, truckDeviceId: dstId, truckName: dop.truckName, driverId: prevOnDst.driverId, driverName: prevOnDst.name, notes: `Remplacé par ${dop.name} sur ${dop.truckName}`, status: 'swapped', performedBy: actorName }));
          }
          if (ex) {
            snapOnce(snapDrivers, ex); touchedIds.add(String(ex._id));
            const $set = { assignedTruckDeviceId: dstId, assignedTruckName: dop.truckName || '', statusUpdatedAt: new Date() };
            if (dop.situation) $set.situation = dop.situation;
            if (dop.phone) $set.phone = dop.phone;
            if (dop.assignedTrailer) $set.assignedTrailer = dop.assignedTrailer;
            if (dop.notes !== undefined) $set.notes = dop.notes;
            if (dop.licenseNumber) $set.licenseNumber = dop.licenseNumber;
            if (dop.licenseExpiry) $set.licenseExpiry = dop.licenseExpiry;
            drvBulk.push({ updateOne: { filter: { _id: ex._id }, update: { $set } } });
            if (dstId && String(ex.assignedTruckDeviceId || '') !== dstId) {
              historyToInsert.push(makeHistoryRow({ eventType: ex.assignedTruckDeviceId ? 'swap_truck' : 'assignment', entityType: 'driver', fromTruckDeviceId: ex.assignedTruckDeviceId || '', fromTruckName: ex.assignedTruckName || '', toTruckDeviceId: dstId, toTruckName: dop.truckName, truckDeviceId: dstId, truckName: dop.truckName, driverId: ex.driverId, driverName: ex.name, notes: ex.assignedTruckName ? `Déplacé de ${ex.assignedTruckName} vers ${dop.truckName}` : `Affecté sur ${dop.truckName}`, status: 'active', performedBy: actorName }));
            }
            if (dop.situation && dop.situation !== ex.situation) {
              historyToInsert.push(makeHistoryRow({ eventType: 'status_change', entityType: 'driver', previousSituation: ex.situation || '', newSituation: dop.situation, truckDeviceId: dstId, truckName: dop.truckName, driverId: ex.driverId, driverName: ex.name, notes: `Import Dispo : ${ex.situation || '—'} → ${dop.situation}`, status: 'completed', performedBy: actorName }));
            }
            if (dstId) trkDrvBulk.push({ updateOne: { filter: { deviceId: dstId }, update: { $set: { driverId: ex.driverId, driverName: ex.name, ...(dop.phone ? { driverPhone: dop.phone } : {}) } } } });
          } else {
            const newId = dop.driverId || ('DRV_' + crypto.randomBytes(4).toString('hex').toUpperCase());
            drvIns.push({ driverId: newId, name: dop.name, phone: dop.phone || '', licenseNumber: dop.licenseNumber || '', licenseExpiry: dop.licenseExpiry || undefined, assignedTrailer: dop.assignedTrailer || '', notes: dop.notes || '', situation: dop.situation || 'disponible', assignedTruckDeviceId: dstId, assignedTruckName: dop.truckName || '', statusUpdatedAt: new Date() });
            if (dstId) trkDrvBulk.push({ updateOne: { filter: { deviceId: dstId }, update: { $set: { driverId: newId, driverName: dop.name, ...(dop.phone ? { driverPhone: dop.phone } : {}) } } } });
            historyToInsert.push(makeHistoryRow({ eventType: 'assignment', entityType: 'driver', truckDeviceId: dstId, truckName: dop.truckName, driverId: newId, driverName: dop.name, newSituation: dop.situation || 'disponible', notes: `Nouveau chauffeur affecté sur ${dop.truckName}`, status: 'active', performedBy: actorName }));
          }
          appliedCount++;
        }
        if (drvIns.length) { const ins = await Driver.insertMany(drvIns); ins.forEach((d) => createdByCol.Driver.push(d._id)); }
        if (drvBulk.length) await Driver.bulkWrite(drvBulk, { ordered: false });
        if (trkDrvBulk.length && Truck) await Truck.bulkWrite(trkDrvBulk, { ordered: false });
        void incomingTruckDevSet;
      } else {
        for (const dop of driverOps) {
          let existing = dop.driverId ? await Driver.findOne({ driverId: dop.driverId }) : null;
          if (!existing && dop.name) existing = await Driver.findOne({ name: new RegExp('^' + dop.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') });
          if (existing) {
            await applyDriverSyncAndHistory({ driverDoc: existing, newTruckDeviceId: dop.deviceId, newTruckName: dop.truckName, unassignTruck: false, newSituation: dop.situation || '', updates: { phone: dop.phone, licenseNumber: dop.licenseNumber, licenseExpiry: dop.licenseExpiry, assignedTrailer: dop.assignedTrailer, notes: dop.notes || undefined }, reason: 'Mise à jour affectation via Douroub AI', actorName, snapTrucks, snapDrivers, createdByCol, historyToInsert });
          } else if (dop.name) {
            const created = await Driver.create({ driverId: dop.driverId || ('DRV_' + crypto.randomBytes(4).toString('hex').toUpperCase()), name: dop.name, phone: dop.phone || '', licenseNumber: dop.licenseNumber || '', licenseExpiry: dop.licenseExpiry || undefined, assignedTrailer: dop.assignedTrailer || '', notes: dop.notes || '', situation: dop.situation || 'disponible' });
            createdByCol.Driver.push(created._id);
            await applyDriverSyncAndHistory({ driverDoc: created, newTruckDeviceId: dop.deviceId, newTruckName: dop.truckName, unassignTruck: false, newSituation: '', updates: null, reason: 'Nouveau chauffeur affecté via Douroub AI', actorName, snapTrucks, snapDrivers, createdByCol, historyToInsert });
          }
        }
      }
    }
    if (Trailer && trailerOps.length) {
      for (const top of trailerOps) appliedCount += await applyTrailerSyncAndHistory(top, { actorName, snapTrucks, snapTrailers, historyToInsert });
    }
    if (Trailer && upsertTrailerOps.length) {
      if (upsertTrailerOps.length > 3 && typeof Trailer.bulkWrite === 'function') {
        const allTrl = await Trailer.find({}).lean();
        const byImmatT = new Map();
        allTrl.forEach((tr) => { byImmatT.set(normKey(tr.immatriculation), tr); if (tr.chassisNumber) byImmatT.set(normKey(tr.chassisNumber), tr); });
        const trlBulk = [], trlIns = [], trkTrlBulk = [];
        for (const ut of upsertTrailerOps) {
          const ex = byImmatT.get(normKey(ut.immatriculation)) || (ut.plateNumber ? byImmatT.get(normKey(ut.plateNumber)) : null);
          const dstId = String(ut.deviceId || '');
          const st = ut.status || (dstId ? 'attele' : 'disponible');
          if (ex) {
            snapOnce(snapTrailers, ex);
            const $set = { type: ut.type || ex.type || 'Plateau', status: st, attachedTruckDeviceId: dstId, attachedTruckName: ut.truckName || '' };
            if (ut.notes) $set.notes = ut.notes;
            if (ut.plateNumber && !ex.chassisNumber) $set.chassisNumber = ut.plateNumber;
            trlBulk.push({ updateOne: { filter: { _id: ex._id }, update: { $set } } });
            if (dstId) trkTrlBulk.push({ updateOne: { filter: { deviceId: dstId }, update: { $set: { trailerId: ex.trailerId, trailer: ex.immatriculation } } } });
          } else {
            const newTid = 'TRL-' + crypto.randomBytes(3).toString('hex').toUpperCase();
            trlIns.push({ trailerId: newTid, immatriculation: ut.immatriculation, type: ut.type || 'Plateau', chassisNumber: ut.plateNumber || '', notes: ut.notes || '', status: st, attachedTruckDeviceId: dstId, attachedTruckName: ut.truckName || '' });
            if (dstId) trkTrlBulk.push({ updateOne: { filter: { deviceId: dstId }, update: { $set: { trailerId: newTid, trailer: ut.immatriculation } } } });
          }
          appliedCount++;
        }
        if (trlIns.length) { const ins = await Trailer.insertMany(trlIns); ins.forEach((tr) => createdByCol.Trailer.push(tr._id)); }
        if (trlBulk.length) await Trailer.bulkWrite(trlBulk, { ordered: false });
        if (trkTrlBulk.length && Truck) await Truck.bulkWrite(trkTrlBulk, { ordered: false });
      } else {
        for (const ut of upsertTrailerOps) {
          let trl = await Trailer.findOne({ immatriculation: new RegExp('^' + String(ut.immatriculation).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') });
          if (!trl) {
            trl = await Trailer.create({ trailerId: 'TRL-' + crypto.randomBytes(3).toString('hex').toUpperCase(), immatriculation: ut.immatriculation, type: ut.type || 'Plateau', chassisNumber: ut.plateNumber || '', notes: ut.notes || '', status: ut.status || (ut.deviceId ? 'attele' : 'disponible'), attachedTruckDeviceId: '', attachedTruckName: '' });
            createdByCol.Trailer.push(trl._id);
          }
          const trlSet = { type: ut.type || trl.type, status: ut.status || (ut.deviceId ? 'attele' : trl.status) };
          if (ut.notes) trlSet.notes = ut.notes;
          if (ut.plateNumber && !trl.chassisNumber) trlSet.chassisNumber = ut.plateNumber;
          appliedCount += await applyTrailerSyncAndHistory({ trailerMongoId: trl._id, newTruckDeviceId: ut.deviceId || '', newTruckName: ut.truckName || '', detachTruck: false, $set: trlSet, reason: 'Reconstruction Dispo / Import Excel' }, { actorName, snapTrucks, snapTrailers, historyToInsert });
        }
      }
    }
    if (clientZoneOps.length && SettingsModel) {
      let sDoc = await SettingsModel.findOne({ id: 'global' });
      if (!sDoc) sDoc = await SettingsModel.create({ id: 'global', clients: [], customLocations: [] });
      snapOnce(snapSettings, sDoc);
      const clients = Array.isArray(sDoc.clients) ? sDoc.clients.map((c) => (c && c.toObject ? c.toObject() : Object.assign({}, c))) : [];
      const zones = Array.isArray(sDoc.customLocations) ? sDoc.customLocations.slice() : [];
      for (const cz of clientZoneOps) {
        let cl = clients.find((c) => normKey(c.name) === normKey(cz.clientName));
        if (!cl) {
          cl = { id: 'cl_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), name: cz.clientName, color: cz.color || '#3b82f6', icon: 'fa-building', address: cz.address || '', wilaya: cz.wilaya || '', phone: cz.phone || '', finalClients: [] };
          clients.push(cl);
        } else {
          if (cz.color) cl.color = cz.color;
          if (cz.address) cl.address = cz.address;
          if (cz.wilaya) cl.wilaya = cz.wilaya;
          if (cz.phone) cl.phone = cz.phone;
        }
        if (!Array.isArray(cl.finalClients)) cl.finalClients = [];
        let fc = null;
        if (cz.finalClientName) {
          fc = cl.finalClients.find((f) => normKey(f.name) === normKey(cz.finalClientName));
          if (!fc) {
            fc = { id: 'fc_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), name: cz.finalClientName, color: cz.color || cl.color, phone: cz.phone || '', address: cz.address || '', wilaya: cz.wilaya || '', radius: cz.radius || 500, role: cz.role || 'delivery', notes: cz.notes || '' };
            cl.finalClients.push(fc);
          }
          if (Number.isFinite(cz.lat) && Number.isFinite(cz.lng)) { fc.lat = cz.lat; fc.lng = cz.lng; fc.radius = cz.radius || 500; }
        } else if (Number.isFinite(cz.lat) && Number.isFinite(cz.lng)) {
          cl.lat = cz.lat; cl.lng = cz.lng; cl.radius = cz.radius || 500;
        }
        if (Number.isFinite(cz.lat) && Number.isFinite(cz.lng)) {
          const zName = cz.siteName || cz.finalClientName || cz.clientName;
          const zObj = { name: zName, lat: cz.lat, lng: cz.lng, radius: cz.radius || 500, type: 'client', color: cl.color || '#3b82f6', clientId: cl.id, finalClientId: fc ? fc.id : undefined, role: cz.role || (fc ? 'delivery' : 'loading') };
          const zIdx = zones.findIndex((z) => normKey(z.name) === normKey(zName));
          if (zIdx >= 0) zones[zIdx] = Object.assign({}, zones[zIdx], zObj); else zones.push(zObj);
        }
        appliedCount++;
      }
      sDoc.clients = clients;
      sDoc.customLocations = zones;
      if (typeof sDoc.markModified === 'function') { sDoc.markModified('clients'); sDoc.markModified('customLocations'); }
      await sDoc.save();
      const liveSet = typeof getSettings === 'function' ? getSettings() : null;
      if (liveSet) { liveSet.clients = clients; liveSet.customLocations = zones; }
      if (typeof reloadSettingsInMemory === 'function') { try { await reloadSettingsInMemory(); } catch (_) {} }
    }
    if (unlinkTruckOps.length && Truck) {
      for (const uop of unlinkTruckOps) {
        const tDoc = await Truck.findOne({ deviceId: String(uop.deviceId) });
        if (tDoc) {
          snapOnce(snapTrucks, tDoc);
          const prevDrvName = tDoc.driverName || uop.oldDriverName || '';
          const prevDrvId = tDoc.driverId || uop.oldDriverId || '';
          tDoc.driverId = ''; tDoc.driverName = ''; tDoc.driverPhone = '';
          await tDoc.save();
          if (Driver && (prevDrvId || prevDrvName)) {
            const dDoc = prevDrvId ? await Driver.findOne({ driverId: prevDrvId }) : await Driver.findOne({ name: new RegExp(`^${String(prevDrvName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
            if (dDoc && String(dDoc.assignedTruckDeviceId || '') === String(uop.deviceId)) {
              snapOnce(snapDrivers, dDoc);
              dDoc.assignedTruckDeviceId = ''; dDoc.assignedTruckName = '';
              if (dDoc.situation === 'disponible' || dDoc.situation === 'mission') dDoc.situation = 'sans_camion';
              await dDoc.save();
            }
          }
          historyToInsert.push(makeHistoryRow({
            eventType: 'unassign', entityType: 'driver',
            fromTruckDeviceId: String(uop.deviceId), fromTruckName: uop.truckName,
            truckDeviceId: String(uop.deviceId), truckName: uop.truckName,
            driverId: prevDrvId, driverName: prevDrvName,
            newSituation: 'sans_camion',
            notes: `${prevDrvName || 'Ancien chauffeur'} détaché de ${uop.truckName} (Réinitialisation relations table)`,
            status: 'completed', performedBy: actorName
          }));
          appliedCount++;
        }
      }
    }
    if (historyToInsert.length && FleetAssignmentHistory) {
      const insH = await FleetAssignmentHistory.insertMany(historyToInsert);
      insH.forEach((h) => createdByCol.FleetAssignmentHistory.push(h._id));
    }

    if (vidangeDevicesToReconcile.size && typeof reconcileVidangeOverrideForDevice === 'function') {
      for (const devId of vidangeDevicesToReconcile) {
        try { await reconcileVidangeOverrideForDevice(devId, true); } catch (_) {}
      }
    }

    const beforeSnapshots = [];
    if (snapTrucks.size || createdByCol.Truck.length) beforeSnapshots.push({ collectionName: 'Truck', docs: [...snapTrucks.values()], createdIds: createdByCol.Truck });
    if (prevDocs.length || createdByCol.VehicleReference.length) beforeSnapshots.push({ collectionName: 'VehicleReference', docs: prevDocs, createdIds: createdByCol.VehicleReference });
    if (snapDrivers.size || createdByCol.Driver.length) beforeSnapshots.push({ collectionName: 'Driver', docs: [...snapDrivers.values()], createdIds: createdByCol.Driver });
    if (snapTrailers.size || createdByCol.Trailer.length) beforeSnapshots.push({ collectionName: 'Trailer', docs: [...snapTrailers.values()], createdIds: createdByCol.Trailer });
    if (snapMaint.size || createdByCol.Maintenance.length) beforeSnapshots.push({ collectionName: 'Maintenance', docs: [...snapMaint.values()], createdIds: createdByCol.Maintenance });
    if (createdByCol.Refuel.length) beforeSnapshots.push({ collectionName: 'Refuel', docs: [], createdIds: createdByCol.Refuel });
    if (snapRO.size || createdByCol.RepairOrder.length) beforeSnapshots.push({ collectionName: 'RepairOrder', docs: [...snapRO.values()], createdIds: createdByCol.RepairOrder });
    if (snapBon.size || createdByCol.AtelierBon.length) beforeSnapshots.push({ collectionName: 'AtelierBon', docs: [...snapBon.values()], createdIds: createdByCol.AtelierBon });
    if (snapSettings.size) beforeSnapshots.push({ collectionName: 'Settings', docs: [...snapSettings.values()], createdIds: [] });
    if (createdByCol.FleetAssignmentHistory.length) beforeSnapshots.push({ collectionName: 'FleetAssignmentHistory', docs: [], createdIds: createdByCol.FleetAssignmentHistory });

    // 3. Record 30-Day "Safety backup before change" + Settings Audit + Gmail Summary (if bulk!)
    let backupInfo = { backupId: '', label: 'Safety backup before change' };
    if (auditSafety && typeof auditSafety.recordSafetyBackupAndAudit === 'function') {
      if (req) req._auditRecorded = true;
      backupInfo = await auditSafety.recordSafetyBackupAndAudit({
        req,
        source: 'AI',
        action: prop.isBulk ? 'AI_BULK_APPLY' : 'AI_SINGLE_ACTION',
        collectionName: prop.collectionName || 'MULTI',
        targetSummary: prop.title,
        beforeSummary: `${(prop.counts && prop.counts.matched) || 1} élément(s) · état avant modification sauvegardé`,
        afterSummary: prop.summary,
        itemCount: appliedCount,
        isMajor: !!prop.isBulk,
        beforeSnapshots
      });
    }

    prop.executed = true;
    prop.appliedCount = appliedCount;
    prop.backupId = backupInfo.backupId;
    if (typeof invalidateFleetCache === 'function') invalidateFleetCache();
    return {
      success: true,
      proposalId,
      appliedCount,
      historyRecorded: historyToInsert.length,
      title: prop.title,
      summary: prop.summary,
      backupId: backupInfo.backupId,
      backupLabel: backupInfo.label
    };
  }

  async function proposeVidangeDeclaration(fleet, args, collector) {
    return await proposeAddMaintenance(fleet, {
      truckName: args.truckName,
      chassisNumber: args.chassisNumber,
      immatriculation: args.immatriculation,
      type: 'Vidange',
      date: args.date || new Date().toISOString(),
      odometer: args.odometer,
      location: args.location || 'Atelier',
      note: args.note || 'Vidange déclarée via Douroub AI',
      status: 'termine'
    }, collector);
  }

  async function proposeManualRefuel(fleet, args, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const hit = buildTruckMatcher(fleet, dbTrucks)({ truckName: args.truckName, chassis: args.chassisNumber, immat: args.immatriculation });
    if (!hit) return { error: `Camion "${args.truckName || ''}" introuvable.` };
    const t = hit.truck;
    const lit = Math.round(Number(args.addedLiters) || 0);
    if (lit <= 0) return { error: 'Précisez un volume gasoil positif (addedLiters > 0).' };
    const dt = parseSmartDate(args.date) || new Date();
    const oldLvl = Number(t.fuelLiters) || 0;
    const locRaw = String(args.locationName || 'Station Externe').trim();
    const isInt = /douroub|parc|interne|base|si[eè]ge/i.test(locRaw);
    const op = {
      kind: 'insert_refuel', collectionName: 'Refuel',
      doc: {
        deviceId: t.deviceId, truckName: t.name, addedLiters: lit,
        oldLevel: oldLvl, newLevel: oldLvl + lit, timestamp: dt,
        locationRaw: locRaw, isInternal: isInt, source: 'manual-ai',
        meta: { note: String(args.note || 'Enregistré via Douroub AI').trim() }
      }
    };
    const prop = registerProposal({
      title: `Plein gasoil manuel — ${t.name}`,
      summary: `+${lit} L à ${locRaw} (${fmtDateFr(dt)})`,
      collectionName: 'Refuel', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
      counts: { matched: 1, updates: 0, creates: 1, unmatched: 0 },
      previewRows: [{ truck: t.name, field: 'Gasoil', before: `${oldLvl} L`, after: `+${lit} L (${locRaw})` }],
      unmatchedRows: [], operations: [op]
    });
    return await finalizeProposal(prop, collector, `⛽ Plein +${lit}L (${t.name})`);
  }

  async function proposeTruckStatus(fleet, args, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const hit = buildTruckMatcher(fleet, dbTrucks)({ truckName: args.truckName, chassis: args.chassisNumber, immat: args.immatriculation });
    if (!hit) return { error: `Camion "${args.truckName || ''}" introuvable.` };
    const t = hit.truck;
    const sit = String(args.situation || '').trim();
    if (!sit) return { error: 'Précisez la situation du camion (disponible, maintenance, panne, repos, etc.).' };
    const $set = { situation: sit };
    if (args.notes !== undefined && String(args.notes).trim() !== '') $set.notes = String(args.notes).trim();
    const prop = registerProposal({
      title: `Situation camion — ${t.name}`,
      summary: `${t.name} : ${t.situation || 'disponible'} → ${sit}`,
      collectionName: 'Truck', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
      counts: { matched: 1, updates: 1, creates: 0, unmatched: 0 },
      previewRows: [{ truck: t.name, field: 'Situation', before: t.situation || 'disponible', after: sit }],
      unmatchedRows: [],
      operations: [{ kind: 'update_truck', collectionName: 'Truck', deviceId: t.deviceId, truckName: t.name, $set }]
    });
    return await finalizeProposal(prop, collector, `🏷️ Statut ${t.name} → ${sit}`);
  }

  async function proposeManageMaintenanceAndOrders(fleet, args, collector) {
    const entity = String(args.entity || 'maintenance').toLowerCase();
    const opMode = String(args.operation || 'create').toLowerCase();
    if (/^(delete|remove|wipe|purge|drop|supprimer|effacer)$/.test(opMode)) {
      return { refused: true, error: "I simply can't delete maintenance or vidange history — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME)." };
    }
    const dbTrucks = await Truck.find({}).lean();
    const hit = args.truckName ? buildTruckMatcher(fleet, dbTrucks)({ truckName: args.truckName, chassis: args.chassisNumber, immat: args.immatriculation }) : null;
    const t = hit ? hit.truck : null;

    if (entity === 'repair_order') {
      if (!RepairOrder) return { error: 'Module Ordres de Réparation indisponible.' };
      const status = (opMode === 'complete' || opMode === 'close') ? 'termine' : String(args.status || 'en_cours').trim();
      const ref = String(args.reference || ('OR-' + Date.now().toString(36).toUpperCase())).trim();
      const $set = {
        ...(t ? { deviceId: t.deviceId, truckName: t.name, immatriculation: t.immatriculation, chassisNumber: t.chassisNumber } : (args.truckName ? { truckName: args.truckName } : {})),
        ...(args.interventionType ? { interventionType: String(args.interventionType).trim() } : {}),
        ...(args.garage ? { garage: String(args.garage).trim() } : {}),
        ...(args.technician ? { technician: String(args.technician).trim() } : {}),
        ...(Number(args.odometer) > 0 ? { odometer: Math.round(Number(args.odometer)) } : (t && t.odometer ? { odometer: Math.round(t.odometer) } : {})),
        ...(Number(args.estimatedCostDzd || args.cost) >= 0 && (args.estimatedCostDzd != null || args.cost != null) ? { estimatedCostDzd: Math.round(Number(args.estimatedCostDzd ?? args.cost)) } : {}),
        ...(args.note ? { note: String(args.note).trim() } : {}),
        status
      };
      const prop = registerProposal({
        title: `Ordre de Réparation ${ref}${t ? ' — ' + t.name : ''}`,
        summary: `${opMode} · ${$set.interventionType || 'Réparation'} (${status})`,
        collectionName: 'RepairOrder', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
        counts: { matched: 1, updates: opMode === 'create' ? 0 : 1, creates: opMode === 'create' ? 1 : 0, unmatched: 0 },
        previewRows: [{ truck: (t && t.name) || args.truckName || ref, field: 'RepairOrder', before: opMode === 'create' ? '➕ Création' : ref, after: `${ref} · ${status}` }],
        unmatchedRows: [],
        operations: [{ kind: 'upsert_repair_order', collectionName: 'RepairOrder', recordId: args.recordId || null, reference: ref, $set, doc: Object.assign({ reference: ref, date: new Date().toISOString().slice(0, 10) }, $set) }]
      });
      return await finalizeProposal(prop, collector, `🛠️ Ordre Réparation ${ref}`);
    }

    if (entity === 'atelier_bon') {
      if (!AtelierBonModel) return { error: 'Module AtelierBon indisponible.' };
      const status = (opMode === 'complete' || opMode === 'close') ? 'cloture' : String(args.status || 'ouvert').trim();
      const ref = String(args.reference || ('BON-' + new Date().getFullYear() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase())).trim();
      const $set = {
        status,
        ...(args.panneType ? { panneType: String(args.panneType).trim() } : {}),
        ...(args.description || args.note ? { description: String(args.description || args.note).trim() } : {})
      };
      const doc = Object.assign({
        ref,
        vehicle: t ? { kind: 'camion', deviceId: t.deviceId, name: t.name, plate: t.immatriculation, chassis: t.chassisNumber, kmAtEntry: Number(args.odometer) || t.odometer || 0 } : { kind: 'camion', name: args.truckName || '' },
        lines: Array.isArray(args.lines) ? args.lines : []
      }, $set);
      const prop = registerProposal({
        title: `Bon Atelier ${ref}${t ? ' — ' + t.name : ''}`,
        summary: `${opMode} · ${doc.panneType || 'Intervention atelier'} (${status})`,
        collectionName: 'AtelierBon', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
        counts: { matched: 1, updates: opMode === 'create' ? 0 : 1, creates: opMode === 'create' ? 1 : 0, unmatched: 0 },
        previewRows: [{ truck: (t && t.name) || args.truckName || ref, field: 'AtelierBon', before: opMode === 'create' ? '➕ Création' : ref, after: `${ref} · ${status}` }],
        unmatchedRows: [],
        operations: [{ kind: 'upsert_atelier_bon', collectionName: 'AtelierBon', recordId: args.recordId || null, ref: args.reference || '', $set, doc }]
      });
      return await finalizeProposal(prop, collector, `🔧 Bon Atelier ${ref}`);
    }

    // Default entity === 'maintenance'
    if (opMode === 'create') {
      return await proposeAddMaintenance(fleet, args, collector);
    }
    const existing = args.recordId
      ? await Maintenance.findById(args.recordId).lean()
      : (t ? await Maintenance.findOne({ deviceId: t.deviceId, status: { $ne: 'termine' } }).sort({ date: -1 }).lean() : null);
    if (!existing) return { error: 'Enregistrement de maintenance introuvable à mettre à jour.' };
    const isVid = /vidange/i.test(String(existing.type || ''));
    const nextStatus = (opMode === 'complete' || opMode === 'close') ? 'termine' : (args.status ? String(args.status).trim() : existing.status);
    if (isVid && /^(annul|cancel|supprim|delet|remov|eras|purg|void|effac|arch|invalid)/i.test(nextStatus)) {
      return { refused: true, protectedHistory: true, error: "I simply can't cancel, delete, or archive vidange history — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME)." };
    }
    if (isVid && args.type && !/vidange/i.test(String(args.type))) {
      return { refused: true, error: "I simply can't strip the Vidange type from historical vidange records — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME)." };
    }
    const $set = { status: nextStatus };
    if (nextStatus === 'termine' && !existing.exitDate) $set.exitDate = new Date();
    if (args.type && !isVid) $set.type = String(args.type).trim();
    if (Number(args.odometer) > 0) $set.odometer = Math.round(Number(args.odometer));
    if (args.cost != null) $set.cost = Math.round(Number(args.cost) || 0);
    if (args.technician) $set.technician = String(args.technician).trim();
    if (args.location) $set.location = String(args.location).trim();
    if (args.note) $set.note = String(args.note).trim();
    if (args.description) $set.description = String(args.description).trim();
    const prop = registerProposal({
      title: `MAJ Maintenance — ${existing.truckName || ''}`,
      summary: `${existing.type} : ${existing.status || 'en_cours'} → ${nextStatus}`,
      collectionName: 'Maintenance', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
      counts: { matched: 1, updates: 1, creates: 0, unmatched: 0 },
      previewRows: [{ truck: existing.truckName || existing.deviceId, field: existing.type, before: existing.status || 'en_cours', after: nextStatus }],
      unmatchedRows: [],
      operations: [{ kind: 'update_maintenance', collectionName: 'Maintenance', recordId: existing._id, $set }]
    });
    return await finalizeProposal(prop, collector, `🔧 MAJ ${existing.type} (${existing.truckName || ''})`);
  }

  async function proposeManageFleetMission(fleet, args, collector) {
    if (!FleetAssignmentHistory) return { error: 'Module Historique/Missions non initialisé.' };
    const action = String(args.action || 'create').toLowerCase();
    const dbTrucks = await Truck.find({}).lean();
    const hit = args.truckName ? buildTruckMatcher(fleet, dbTrucks)({ truckName: args.truckName, chassis: args.chassisNumber, immat: args.immatriculation }) : null;
    const t = hit ? hit.truck : null;
    let drv = null;
    if (Driver && (args.driverId || args.driverName)) {
      const allD = await Driver.find({}).lean();
      if (args.driverId) drv = allD.find((d) => String(d.driverId) === String(args.driverId));
      if (!drv && args.driverName) {
        const nk = normKey(args.driverName);
        drv = allD.find((d) => normKey(d.name) === nk) || allD.find((d) => normKey(d.name).includes(nk));
      }
    } else if (Driver && t && t.driverName) {
      const allD = await Driver.find({}).lean();
      drv = allD.find((d) => normKey(d.name) === normKey(t.driverName));
    }

    if (action === 'add_leg') {
      const legZoneName = String(args.legZoneName || args.zoneName || args.destination || '').trim();
      const legType = String(args.legType || 'stop').toLowerCase();
      if (!legZoneName) return { error: 'Précisez le lieu de l\'étape (ex: Atelier Biskra, Client Final Sétif).' };
      const op = {
        kind: 'manage_mission', collectionName: 'FleetAssignmentHistory', action: 'add_leg',
        historyId: String(args.missionId || args.historyId || args.orderRef || '').trim(),
        truckDeviceId: (t && t.deviceId) || (drv && drv.assignedTruckDeviceId) || '',
        truckName: (t && t.name) || (drv && drv.assignedTruckName) || args.truckName || '',
        driverId: (drv && drv.driverId) || args.driverId || '',
        driverName: (drv && drv.name) || args.driverName || '',
        legType, legZoneName,
        clientName: String(args.clientName || '').trim(),
        finalClientName: String(args.finalClientName || '').trim(),
        notes: String(args.notes || '').trim()
      };
      const labelTarget = op.truckName || op.driverName || op.historyId || 'Mission';
      const prop = registerProposal({
        title: `Ajouter étape (${legType}) — ${labelTarget}`,
        summary: `+ Étape ${legType} : ${legZoneName} sur mission ${labelTarget}`,
        collectionName: 'FleetAssignmentHistory', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
        counts: { matched: 1, updates: 1, creates: 0, unmatched: 0 },
        previewRows: [{ truck: labelTarget, field: `Étape ${legType}`, before: 'Trajet en cours', after: `+ ${legZoneName}` }],
        unmatchedRows: [], operations: [op]
      });
      return await finalizeProposal(prop, collector, `📍 +Étape ${legZoneName} (${labelTarget})`);
    }

    if (action === 'complete') {
      const op = {
        kind: 'manage_mission', collectionName: 'FleetAssignmentHistory', action: 'complete',
        missionMongoId: args.missionMongoId || null,
        historyId: String(args.missionId || args.historyId || args.orderRef || '').trim(),
        truckDeviceId: (t && t.deviceId) || (drv && drv.assignedTruckDeviceId) || '',
        truckName: (t && t.name) || (drv && drv.assignedTruckName) || args.truckName || '',
        driverId: (drv && drv.driverId) || args.driverId || '',
        driverName: (drv && drv.name) || args.driverName || '',
        endOdometer: Number(args.endOdometer) || (t && t.odometer) || 0,
        notes: String(args.notes || '').trim()
      };
      const labelTarget = op.truckName || op.driverName || op.historyId || 'Mission';
      const prop = registerProposal({
        title: `Clôturer mission — ${labelTarget}`,
        summary: `Fin de mission ${op.historyId || labelTarget} · retour disponible`,
        collectionName: 'FleetAssignmentHistory', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
        counts: { matched: 1, updates: 1, creates: 1, unmatched: 0 },
        previewRows: [{ truck: labelTarget, field: 'Mission', before: 'active', after: 'completed (disponible)' }],
        unmatchedRows: [], operations: [op]
      });
      return await finalizeProposal(prop, collector, `🏁 Fin mission (${labelTarget})`);
    }

    const origin = String(args.origin || (t && t.location) || 'Site Principal').trim();
    const destination = String(args.destination || '').trim();
    if (!t && !drv) return { error: 'Précisez un camion ou un chauffeur pour démarrer la mission.' };
    if (!destination) return { error: 'Précisez la destination de la mission.' };
    const op = {
      kind: 'manage_mission', collectionName: 'FleetAssignmentHistory', action: 'start',
      truckDeviceId: (t && t.deviceId) || (drv && drv.assignedTruckDeviceId) || '',
      truckName: (t && t.name) || (drv && drv.assignedTruckName) || '',
      truckPlate: (t && t.immatriculation) || '',
      driverId: (drv && drv.driverId) || '',
      driverName: (drv && drv.name) || (t && t.driverName) || '',
      driverPhone: (drv && drv.phone) || (t && t.driverPhone) || '',
      trailerPlate: String(args.trailerPlate || (t && t.trailer) || '').trim(),
      origin, destination,
      clientName: String(args.clientName || '').trim(),
      finalClientName: String(args.finalClientName || '').trim(),
      legs: Array.isArray(args.legs) && args.legs.length
        ? args.legs.map((l, i) => ({ seq: i + 1, type: l.type || 'stop', zoneName: l.zoneName || l.name || '', clientName: l.clientName || '', finalClientName: l.finalClientName || '', note: l.note || '' }))
        : undefined,
      cargo: String(args.cargo || 'Marchandise générale').trim(),
      orderRef: String(args.orderRef || ('OM-' + Date.now().toString().slice(-6))).trim(),
      startOdometer: Number(args.startOdometer) || (t && t.odometer) || 0,
      notes: String(args.notes || '').trim()
    };
    const labelTarget = op.truckName || op.driverName;
    const prop = registerProposal({
      title: `Démarrer mission — ${labelTarget} → ${destination}`,
      summary: `${op.orderRef} : ${origin} → ${destination} (${op.cargo})`,
      collectionName: 'FleetAssignmentHistory', isBulk: false, requiresConfirmation: false, requiresSuperuser: false,
      counts: { matched: 1, updates: 1, creates: 1, unmatched: 0 },
      previewRows: [{ truck: labelTarget, field: 'Mission', before: (t && t.situation) || 'disponible', after: `mission → ${destination}` }],
      unmatchedRows: [], operations: [op]
    });
    return await finalizeProposal(prop, collector, `🛣️ Mission ${labelTarget} → ${destination}`);
  }

  async function proposeBulkFleetUpdate(fleet, args, collector) {
    const targetType = String(args.targetType || 'drivers').toLowerCase();
    const dbTrucks = await Truck.find({}).lean();
    const matcher = buildTruckMatcher(fleet, dbTrucks);
    const ops = [];
    const previewRows = [];
    const unmatchedRows = [];

    if (targetType === 'trucks') {
      let items = Array.isArray(args.updates) ? args.updates : [];
      if (!items.length && Array.isArray(args.truckNames)) {
        const isAll = args.truckNames.some((n) => /^(all|tous|toutes|tout|\*)$/i.test(String(n).trim()));
        const list = isAll ? dbTrucks.map((t) => ({ truckName: t.truckName || t.deviceId, situation: args.defaultSituation, notes: args.notes }))
          : args.truckNames.map((n) => ({ truckName: n, situation: args.defaultSituation, notes: args.notes }));
        items = list;
      }
      items.forEach((it, idx) => {
        const hit = matcher({ truckName: it.truckName, chassis: it.chassisNumber, immat: it.immatriculation });
        if (!hit) { unmatchedRows.push({ rowNum: idx + 1, ref: it.truckName || '?', reason: 'Camion introuvable' }); return; }
        const t = hit.truck;
        const $set = {};
        ['situation', 'driverId', 'driverName', 'driverPhone', 'trailer', 'carteNaftal', 'notes'].forEach((f) => {
          if (it[f] !== undefined && it[f] !== null && String(it[f]).trim() !== '') $set[f] = String(it[f]).trim();
        });
        if (!Object.keys($set).length) return;
        ops.push({ kind: 'update_truck', collectionName: 'Truck', deviceId: t.deviceId, truckName: t.name, $set });
        if ($set.driverName || $set.driverId) {
          ops.push({
            kind: 'upsert_driver', collectionName: 'Driver',
            driverId: $set.driverId || '', name: $set.driverName || '',
            phone: $set.driverPhone || t.driverPhone || '',
            deviceId: t.deviceId, truckName: t.name
          });
        }
        Object.keys($set).forEach((f) => previewRows.push({ truck: t.name, field: f, before: t[f] || '—', after: $set[f] }));
      });
    } else {
      if (!Driver) return { error: 'Module Chauffeurs non initialisé.' };
      const allDrivers = await Driver.find({}).lean();
      let items = Array.isArray(args.updates) ? args.updates : [];
      if (!items.length && Array.isArray(args.driverNames)) {
        const isAll = args.driverNames.some((n) => /^(all|tous|toutes|tout|\*)$/i.test(String(n).trim()));
        items = (isAll ? allDrivers.map((d) => ({ driverId: d.driverId, driverName: d.name, situation: args.defaultSituation, notes: args.notes }))
          : args.driverNames.map((n) => ({ driverName: n, situation: args.defaultSituation, notes: args.notes })));
      }
      items.forEach((it, idx) => {
        const drv = it.driverId ? allDrivers.find((d) => String(d.driverId) === String(it.driverId))
          : allDrivers.find((d) => normKey(d.name) === normKey(it.driverName)) || allDrivers.find((d) => normKey(d.name).includes(normKey(it.driverName)));
        if (!drv) { unmatchedRows.push({ rowNum: idx + 1, ref: it.driverName || it.driverId || '?', reason: 'Chauffeur introuvable' }); return; }
        const newSit = normalizeDriverSituation(it.situation || args.defaultSituation);
        let targetTruck = null;
        const unassign = /^(none|aucun|detacher|unassign|-)$/i.test(String(it.assignedTruckName || '').trim());
        if (it.assignedTruckName && !unassign) {
          const hit = matcher({ truckName: it.assignedTruckName, chassis: it.assignedTruckName, immat: it.assignedTruckName });
          if (hit) targetTruck = hit.truck;
        }
        const $set = {};
        if (it.phone) $set.phone = String(it.phone).trim();
        if (it.notes) $set.notes = String(it.notes).trim();
        if (!newSit && !targetTruck && !unassign && !Object.keys($set).length) return;
        ops.push({
          kind: 'update_driver', collectionName: 'Driver', driverMongoId: drv._id, driverId: drv.driverId, name: drv.name,
          oldSituation: drv.situation || '', oldTruckDeviceId: drv.assignedTruckDeviceId || '', oldTruckName: drv.assignedTruckName || '',
          newSituation: newSit && newSit !== drv.situation ? newSit : '', unassignTruck: unassign,
          newTruckDeviceId: targetTruck ? targetTruck.deviceId : '', newTruckName: targetTruck ? targetTruck.name : '',
          $set, reason: String(it.reason || args.reason || 'Mise à jour en masse via Douroub AI').trim()
        });
        if (newSit && newSit !== drv.situation) previewRows.push({ truck: drv.name, field: 'Situation', before: drv.situation || '—', after: newSit });
        if (targetTruck || unassign) previewRows.push({ truck: drv.name, field: 'Camion', before: drv.assignedTruckName || 'Sans camion', after: unassign ? 'Aucun' : targetTruck.name });
      });
    }

    if (!ops.length) return { error: 'Aucune modification en masse applicable trouvée.' };
    const hasAllTok = (arr) => Array.isArray(arr) && arr.some((n) => /^(all|tous|toutes|tout|\*)$/i.test(String(n).trim()));
    const entityCount = previewRows.length ? new Set(previewRows.map((r) => r.truck)).size : ops.length;
    const isBulk = ops.length > 1 || entityCount > 1 || !!args.applyToAll || hasAllTok(args.truckNames) || hasAllTok(args.driverNames);
    const prop = registerProposal({
      title: `Mise à jour en masse (${entityCount} ${targetType === 'trucks' ? 'camion(s)' : 'chauffeur(s)'})`,
      summary: `${ops.length} modification(s) · ${unmatchedRows.length} non trouvé(s)`,
      collectionName: targetType === 'trucks' ? 'Truck' : 'Driver',
      isBulk, requiresConfirmation: isBulk, requiresSuperuser: false,
      counts: { matched: entityCount, updates: ops.length, creates: 0, unmatched: unmatchedRows.length },
      previewRows, unmatchedRows, operations: ops
    });
    return await finalizeProposal(prop, collector, `📦 MAJ en masse (${entityCount})`, { count: entityCount, counts: prop.counts });
  }

  function findLatestPendingProposalId(preferredId, history) {
    const pref = String(preferredId || '').trim();
    if (pref) {
      if (pendingProposals.has(pref)) {
        const p = pendingProposals.get(pref);
        if (p && !p.executed) return pref;
      }
      return null;
    }
    if (Array.isArray(history)) {
      for (let i = history.length - 1; i >= 0; i--) {
        const txt = String((history[i] && history[i].text) || '');
        const m = txt.match(/prop_[a-f0-9]{12}/i);
        if (m && pendingProposals.has(m[0]) && !pendingProposals.get(m[0]).executed) return m[0];
      }
    }
    return null;
  }

  async function confirmPendingProposal(proposalId, req) {
    return await executeProposal(proposalId, req, { autoConfirmSingle: false });
  }

  async function proposeManageClientsAndZones(fleet, args, collector) {
    if (!SettingsModel) return { error: 'Module Clients/Zones non initialisé.' };
    const action = String(args.action || 'upsert_client').toLowerCase();
    const sDoc = await SettingsModel.findOne({ id: 'global' }).lean();
    const clients = (sDoc && Array.isArray(sDoc.clients)) ? sDoc.clients : [];
    const zones = (sDoc && Array.isArray(sDoc.customLocations)) ? sDoc.customLocations : [];

    if (action === 'list') {
      const q = normKey(args.search || args.clientName || '');
      const list = q ? clients.filter((c) => normKey(c.name).includes(q) || (c.finalClients || []).some((f) => normKey(f.name).includes(q))) : clients;
      return {
        clientsCount: list.length, zonesCount: zones.length,
        clients: list.slice(0, 40).map((c) => ({
          id: c.id, name: c.name, wilaya: c.wilaya || '', lat: c.lat || null, lng: c.lng || null,
          finalClients: (c.finalClients || []).map((f) => ({ id: f.id, name: f.name, wilaya: f.wilaya || '', lat: f.lat || null, lng: f.lng || null, radius: f.radius || 500 }))
        }))
      };
    }

    const items = [];
    if (action === 'geocode_gaps') {
      for (const cl of clients) {
        if (!Number.isFinite(Number(cl.lat)) || !Number.isFinite(Number(cl.lng))) {
          const g = await geocodePlaceHelper([cl.name, cl.address, cl.wilaya].filter(Boolean).join(', '));
          if (g) items.push({ clientName: cl.name, siteName: cl.name, lat: g.lat, lng: g.lng, radius: cl.radius || 500, role: 'loading', wilaya: cl.wilaya || '' });
        }
        for (const fc of (cl.finalClients || [])) {
          if (!Number.isFinite(Number(fc.lat)) || !Number.isFinite(Number(fc.lng))) {
            const g = await geocodePlaceHelper([fc.name, fc.address, fc.wilaya, cl.wilaya].filter(Boolean).join(', '));
            if (g) items.push({ clientName: cl.name, finalClientName: fc.name, siteName: fc.name, lat: g.lat, lng: g.lng, radius: fc.radius || 500, role: 'delivery', wilaya: fc.wilaya || '' });
          }
        }
      }
      if (!items.length) return { info: 'Tous les clients et clients finaux ont déjà des coordonnées GPS valides (ou aucun nom géocodable trouvé).' };
    } else if (Array.isArray(args.entries) && args.entries.length) {
      for (const e of args.entries) {
        if (!e || !e.clientName) continue;
        let coords = parseCoordsPair(e.lat, e.lng, e.coords);
        if (!coords && args.autoGeocode !== false) coords = await geocodePlaceHelper([e.finalClientName || e.clientName, e.address, e.wilaya].filter(Boolean).join(', '));
        items.push({ clientName: String(e.clientName).trim(), finalClientName: String(e.finalClientName || '').trim(), siteName: String(e.siteName || e.finalClientName || e.clientName).trim(), lat: coords ? coords.lat : null, lng: coords ? coords.lng : null, radius: Math.max(100, Math.min(5000, Number(e.radius) || 500)), role: e.role || (e.finalClientName ? 'delivery' : 'loading'), wilaya: e.wilaya || '', address: e.address || '', phone: e.phone || '', color: e.color || '' });
      }
    } else if (args.clientName) {
      let coords = parseCoordsPair(args.lat, args.lng, args.coords);
      if (!coords && args.autoGeocode !== false) coords = await geocodePlaceHelper([args.finalClientName || args.clientName, args.address, args.wilaya].filter(Boolean).join(', '));
      items.push({ clientName: String(args.clientName).trim(), finalClientName: String(args.finalClientName || '').trim(), siteName: String(args.siteName || args.finalClientName || args.clientName).trim(), lat: coords ? coords.lat : null, lng: coords ? coords.lng : null, radius: Math.max(100, Math.min(5000, Number(args.radius) || 500)), role: args.role || (args.finalClientName ? 'delivery' : 'loading'), wilaya: args.wilaya || '', address: args.address || '', phone: args.phone || '', color: args.color || '' });
    }
    if (!items.length) return { error: 'Précisez un nom de client (et optionnellement client final + coordonnées GPS).' };

    const ops = items.map((it) => Object.assign({ kind: 'upsert_client_zone', collectionName: 'Settings' }, it));
    const previewRows = items.map((it) => ({
      truck: it.finalClientName ? `${it.clientName} → ${it.finalClientName}` : it.clientName,
      field: it.role === 'loading' ? '🏭 Site Chargement' : '📦 Client Final',
      before: 'Annuaire Clients & Zones GPS',
      after: Number.isFinite(it.lat) ? `📍 ${it.lat.toFixed(4)}, ${it.lng.toFixed(4)} (${it.radius}m)` : '✅ Enregistré'
    }));
    const isBulk = ops.length > 1;
    const prop = registerProposal({
      title: isBulk ? `Enregistrer ${ops.length} Clients / Zones GPS` : `Client / Zone — ${items[0].finalClientName || items[0].clientName}`,
      summary: `${ops.length} corrélation(s) client ↔ zone GPS prête(s) pour suivi auto-mission`,
      collectionName: 'Settings', isBulk, requiresConfirmation: isBulk, requiresSuperuser: false,
      counts: { matched: ops.length, updates: 0, creates: ops.length, unmatched: 0 },
      previewRows, unmatchedRows: [], operations: ops
    });
    return await finalizeProposal(prop, collector, `🏢 ${ops.length} Client(s)/Zone(s) GPS`);
  }

  function registerRoutes(app, checkAccess, requireSuperuser) {
    app.post('/api/ai/actions/execute/:proposalId', checkAccess, (req, res, next) => {
      const prop = pendingProposals.get(req.params.proposalId);
      if (prop && prop.requiresSuperuser && typeof requireSuperuser === 'function') {
        return requireSuperuser(req, res, next);
      }
      return next();
    }, async (req, res) => {
      try {
        const out = await executeProposal(req.params.proposalId, req);
        res.json(out);
      } catch (e) {
        res.status(400).json({ error: e.message });
      }
    });

    app.post('/api/ai/actions/undo/:backupId', checkAccess, async (req, res) => {
      try {
        if (!auditSafety || typeof auditSafety.restoreBackupById !== 'function') {
          return res.status(503).json({ error: 'Service de restauration indisponible.' });
        }
        const actor = auditSafety.getReqUsername(req);
        const out = await auditSafety.restoreBackupById(req.params.backupId, actor);
        if (typeof invalidateFleetCache === 'function') invalidateFleetCache();
        res.json({ success: true, ...out });
      } catch (e) {
        res.status(400).json({ error: e.message });
      }
    });
  }

  return {
    ingestSpreadsheetsFromAttachments,
    ingestRawTextTable,
    getPendingProposal: (id) => pendingProposals.get(String(id || '')),
    proposeAddMaintenance,
    proposeVidangeDeclaration,
    proposeManualRefuel,
    proposeTruckStatus,
    proposeUpdateTruck,
    proposeUpdateDriver,
    proposeUpdateTrailer,
    proposeUpsertDocument,
    proposeBulkDocumentsAction,
    proposeBulkExcelApply,
    proposeOcrRecordsApply,
    proposeManageMaintenanceAndOrders,
    proposeManageFleetMission,
    proposeManageClientsAndZones,
    proposeBulkFleetUpdate,
    normalizeDriverSituation,
    findLatestPendingProposalId,
    confirmPendingProposal,
    executeProposal,
    registerRoutes
  };
}

return { createActionsEngine, parseSmartDate };
})();

// ─── SUBMODULE: ai-omni-engines.js ───────────────────────────────────────────────────
const _aiOmniEnginesMod = (() => {
/**
 * ai-omni-engines.js — 10 Composable Universal Super-Engines (1,000+ Scenarios, Minimal Token Overhead)
 * 1. AiWatchMission (Autonomous per-truck / fleet safety monitoring: erratic driving, night driving, custom speed, prolonged stops, geofence exit, fuel drops)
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

  // Live rolling telemetry ring buffer per truck for real-time safety-anomaly Watch Missions (0 Gemini quota!)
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

        // 2. Irregular / Erratic Driving (rapid speed oscillations OR sharp heading zig-zags in recent samples)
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
      speedLimitKmh: Math.max(40, Math.min(130, Number(args.speedLimitKmh) || (/danger|erratic|irr[ée]gul/i.test(reason) ? 75 : 85))),
      maxStopMinutes: Math.max(5, Math.min(240, Number(args.maxStopMinutes) || 20)),
      nightStartHour: Number(args.nightStartHour ?? 22),
      nightEndHour: Number(args.nightEndHour ?? 5),
      targetPlace: String(args.targetPlace || ''),
      targetLat, targetLng,
      radiusKm: Math.max(2, Math.min(100, Number(args.radiusKm) || 25)),
      severity: ['critical', 'high', 'normal'].includes(args.severity) ? args.severity : (/urgent|danger|erratic|crit/i.test(reason) ? 'critical' : 'high'),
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

  // ── ENGINE 3: Deep Driving Safety Forensics (Technical GPS Risk Score) ──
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

return { createOmniEngines, AiWatchMission };
})();

// ─── SUBMODULE: ai-companion-routes.js ───────────────────────────────────────────────────
const _aiCompanionRoutesMod = (() => {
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
          notifPrefs = {}, interestProfile = {}, behaviorProfile = {}
        } = req.body || {};

        if (notifPrefs && notifPrefs.companionEnabled === false) {
          return res.json({ success: true, event: null, activeHazardsCount: 0 });
        }

        const seen = new Set(Array.isArray(seenIds) ? seenIds : []);
        const mutedSet = new Set([...(Array.isArray(behaviorProfile.mutedCats) ? behaviorProfile.mutedCats : []), ...(Array.isArray(notifPrefs.mutedTopics) ? notifPrefs.mutedTopics : [])]);
        const actor = (auditSafety && auditSafety.getReqUsername(req)) || (userMemory && userMemory.userName) || '';
        const rawFirst = actor && actor !== 'Utilisateur non identifié' ? actor.split(/\s+/)[0] : '';
        const prefLang = (behaviorProfile && behaviorProfile.language && behaviorProfile.language !== 'auto')
          ? behaviorProfile.language
          : (language !== 'auto' ? language : (userMemory.preferredLang || 'fr'));
        const isAr = prefLang === 'ar';
        const isEn = prefLang === 'en';
        const firstName = isAr && typeof deps.transliterateNameToArabic === 'function' ? deps.transliterateNameToArabic(rawFirst) : rawFirst;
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
                truck: t.name, place: t.placeLabel, speed: t.speed, limit: spdLimit,
                text: isAr
                  ? `🏎️😂 هذا طاير يسوق في فيراري ولا كاميو يا ${firstName || 'صاحبي'}؟! **${t.name}** راه داير **${t.speed} كم/سا** قرب **${t.placeLabel}** — عيطلو ينقص شوية، في التأني السلامة!`
                  : `🏎️😂 Il se croit en Ferrari ou en camion ${firstName || ''} ?! **${t.name}** file à **${t.speed} km/h** près de **${t.placeLabel}** — un petit appel calme pour lever le pied !`,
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
                id: evId, kind: isPark ? 'site_douroub_arrival' : 'zone_entry', urgent: false, priority: 82,
                truck: t.name, place: t.siteName,
                text: isAr
                  ? (isPark
                    ? `🚛 ${firstName || 'صاحبي'}، الكاميو **${t.name}** دخل للبارك (**${t.siteName}**) على السلامة — شوف مع الشوفور الوراق والبرنامج الجاي ✨`
                    : `🏭 ${firstName || 'صاحبي'}، الكاميو **${t.name}** دخل لـ **${t.siteName}** ضك.`)
                  : (isPark
                    ? `🚛 **${t.name}** est bien rentré au site **${t.siteName}** — prêt pour contrôle documents / prochaine mission ✨`
                    : `🏭 **${t.name}** vient d'entrer à **${t.siteName}**.`),
                prompt: isAr ? `اعطيني حالة ${t.name} ضك` : `Donne-moi l'état complet de ${t.name} maintenant.`
              });
            }
          }

          // 2b. Workshop / Vidange Long Stay (>= 2.5h) or Truck Stuck Idle at Site (>= 3h)
          const dwellHours = t.entryTime ? Math.round(((now - Number(t.entryTime)) / 3600000) * 10) / 10 : 0;
          if (t.inWorkshop && dwellHours >= 2.5 && t.gpsHealth !== 'dead') {
            const evId = `wrk_${t.deviceId}_${Math.floor(now / 3600000)}`;
            if (!seen.has(evId)) {
              rawCandidates.push({
                id: evId, kind: 'workshop_long_stay', urgent: false, priority: 86,
                truck: t.name, place: t.siteName || 'Atelier', hours: dwellHours,
                text: isAr
                  ? `🔧 آاا صاحبي ${firstName || ''}! **${t.name}** راه في **${dwellHours} سوايع** في **${t.siteName || 'الورشة'}** يدير في فيدونج/صيانة 😳 شوف ليبيريه الكاميو!`
                  : `🔧 Dis donc ${firstName || ''} ! **${t.name}** est depuis **${dwellHours}h** à **${t.siteName || 'l\'atelier'}** — on le libère bientôt ? 😅`,
                prompt: isAr ? `اعطيني تفاصيل صيانة ${t.name} ضك` : `Vérifie l'état maintenance/vidange de ${t.name}.`
              });
            }
          } else if (t.inMainSite && t.status === 'stopped' && dwellHours >= 3 && t.gpsHealth !== 'dead') {
            const evId = `stuck_${t.deviceId}_${Math.floor(now / 5400000)}`;
            if (!seen.has(evId)) {
              rawCandidates.push({
                id: evId, kind: 'site_stuck_idle', urgent: false, priority: 78,
                truck: t.name, place: t.siteName || 'Site Douroub', hours: dwellHours,
                text: isAr
                  ? `⏳ يا خويا ${firstName || ''} واش كاين؟ **${t.name}** راه حابس في **${t.siteName || 'السيت'}** منذ **${dwellHours} سوايع** طول ما خرجش — ريقلوه يتحرك ولا كاين مشكل شوفور؟`
                  : `⏳ Eh ${firstName || ''} ! **${t.name}** est à l'arrêt au site depuis **${dwellHours}h** — tout est OK niveau chauffeur / chargement ?`,
                prompt: isAr ? `شوفلي علاش ${t.name} راه حابس في السيت` : `Vérifie la situation et le chauffeur de ${t.name}.`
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

        // 0. HIGHEST PRIORITY: Active Autonomous AI Safety Watch Missions (erratic driving, night drive, custom speed/stop/geofence)
        const watchAlerts = (typeof evaluateWatchMissions === 'function')
          ? await evaluateWatchMissions(fleet, isAr, seen)
          : [];
        if (watchAlerts.length) {
          watchAlerts.sort((a, b) => (b.priority || 100) - (a.priority || 100));
          return res.json({ success: true, event: watchAlerts[0], activeHazardsCount: hazards.length });
        }

        // Apply Strict Adaptive Interest-Learning & Behavior Profile Gate!
        const likedSet = new Set(Array.isArray(behaviorProfile.likedCats) ? behaviorProfile.likedCats : []);
        const topTruckSet = new Set((Array.isArray(behaviorProfile.topTrucks) ? behaviorProfile.topTrucks : []).map((x) => String((x && x.truck) || x || '').toUpperCase()));
        const scored = rawCandidates
          .filter((ev) => ev && !mutedSet.has(ev.kind))
          .map((ev) => {
            const out = evaluateEventRelevance(ev, notifPrefs, interestProfile, watchersTxt, isAr);
            if (!out) return null;
            if (likedSet.has(ev.kind)) out.relevanceScore += 22;
            if (ev.truck && topTruckSet.has(String(ev.truck).toUpperCase())) out.relevanceScore += 18;
            out.lang = prefLang;
            return out;
          })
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

return { createCompanion, RoadHazard };
})();

// ─── SUBMODULE: dynamic-maintenance-routes.js ───────────────────────────────────────────────────
const _dynamicMaintenanceMod = (() => {
/**
 * dynamic-maintenance-routes.js — AI Dynamic Maintenance Modal Builder
 * - User types any component ("Pneu", "Turbo", "Batterie", "Injecteur"...)
 * - Checks MongoDB DynamicMaintenanceTemplate first (0 AI calls if already learned!)
 * - If new, asks Gemini to design a heavy-truck JSON form schema (Left/Right, Axle, Ref, S/N, Dimensions...)
 * - Supports live conversational refinement ("ajoute Dimensions et code DOT")
 * - Logs entries permanently into Maintenance collection (with optional compressed photo) + 30-day Safety Backup & Audit
 */
const mongoose = require('mongoose');

const DynamicMaintenanceTemplateSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, index: true },
  category: { type: String, default: 'Mécanique' },
  icon: { type: String, default: 'fa-wrench' },
  description: { type: String, default: '' },
  fields: [{
    key: String,
    label: String,
    type: { type: String, default: 'text' }, // text | number | select | date | textarea | checkbox
    options: [String],
    required: { type: Boolean, default: false },
    placeholder: String,
    unit: String
  }],
  version: { type: Number, default: 1 },
  usageCount: { type: Number, default: 0 },
  createdBy: { type: String, default: 'Douroub AI' },
  updatedBy: { type: String, default: 'Douroub AI' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const DynamicMaintenanceTemplate = mongoose.models.DynamicMaintenanceTemplate ||
  mongoose.model('DynamicMaintenanceTemplate', DynamicMaintenanceTemplateSchema);

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'piece';
}

function sanitizeFields(arr) {
  const allowed = new Set(['text', 'number', 'select', 'date', 'textarea', 'checkbox']);
  const seen = new Set();
  const out = [];
  (Array.isArray(arr) ? arr : []).slice(0, 22).forEach((f, idx) => {
    if (!f || typeof f !== 'object') return;
    const label = String(f.label || f.key || '').trim().slice(0, 80);
    if (!label) return;
    let key = String(f.key || slugify(label).replace(/-/g, '_')).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) || ('field_' + idx);
    if (seen.has(key)) key = key + '_' + idx;
    seen.add(key);
    const type = allowed.has(String(f.type || '').toLowerCase()) ? String(f.type).toLowerCase() : 'text';
    const options = type === 'select' && Array.isArray(f.options)
      ? f.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 25)
      : [];
    out.push({
      key,
      label,
      type: type === 'select' && !options.length ? 'text' : type,
      options,
      required: !!f.required,
      placeholder: String(f.placeholder || '').slice(0, 90),
      unit: String(f.unit || '').slice(0, 20)
    });
  });
  return out;
}

function buildFallbackTemplate(query) {
  const q = String(query || 'Pièce').trim();
  const low = slugify(q);
  if (/pneu|roue|gomme|tire/.test(low)) {
    return {
      name: 'Pneumatique (Pneu)',
      category: 'Pneumatiques',
      icon: 'fa-circle-dot',
      description: 'Remplacement ou intervention sur pneumatique poids lourd',
      fields: [
        { key: 'position', label: 'Position / Côté', type: 'select', required: true, options: ['Avant Gauche', 'Avant Droit', 'Essieu 2 Extérieur Gauche', 'Essieu 2 Intérieur Gauche', 'Essieu 2 Extérieur Droit', 'Essieu 2 Intérieur Droit', 'Essieu 3 Gauche', 'Essieu 3 Droit', 'Remorque Gauche', 'Remorque Droit', 'Roue de secours'] },
        { key: 'dimensions', label: 'Dimensions', type: 'select', required: true, options: ['315/80 R22.5', '385/65 R22.5', '295/80 R22.5', '12.00 R20', '12.00 R24', 'Autre'] },
        { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Ex: Michelin, Bridgestone, Triangle…' },
        { key: 'reference', label: 'Référence Pièce', type: 'text', placeholder: 'Référence catalogue' },
        { key: 'serial_number', label: 'N° de Série (S/N) / DOT', type: 'text', required: true, placeholder: 'Ex: DOT 2426 / SN-...' },
        { key: 'etat', label: 'État', type: 'select', options: ['Neuf', 'Rechapé', 'Occasion', 'Réparation / Crevaison'] },
        { key: 'profondeur_mm', label: 'Profondeur sculpture', type: 'number', unit: 'mm', placeholder: '14' },
        { key: 'fournisseur', label: 'Fournisseur', type: 'text', placeholder: 'Nom fournisseur' }
      ]
    };
  }
  if (/batterie|battery/.test(low)) {
    return {
      name: 'Batterie Poids Lourd',
      category: 'Électricité',
      icon: 'fa-car-battery',
      description: 'Changement ou contrôle batterie 12V/24V',
      fields: [
        { key: 'position', label: 'Position / Côté', type: 'select', options: ['Batterie 1 (Gauche)', 'Batterie 2 (Droite)', 'Jeu Complet (×2)'] },
        { key: 'capacite_ah', label: 'Capacité', type: 'select', required: true, options: ['180 Ah', '200 Ah', '225 Ah', '240 Ah', 'Autre'] },
        { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Ex: Varta, Asaad, Bosch…' },
        { key: 'reference', label: 'Référence', type: 'text', placeholder: 'Réf. fabricant' },
        { key: 'serial_number', label: 'N° Série (S/N)', type: 'text', required: true, placeholder: 'N° série gravé' },
        { key: 'garantie_mois', label: 'Garantie', type: 'number', unit: 'mois', placeholder: '12' },
        { key: 'fournisseur', label: 'Fournisseur', type: 'text' }
      ]
    };
  }
  if (/frein|plaquette|disque|tambour/.test(low)) {
    return {
      name: q.charAt(0).toUpperCase() + q.slice(1),
      category: 'Freinage',
      icon: 'fa-compact-disc',
      description: 'Intervention système de freinage poids lourd',
      fields: [
        { key: 'position', label: 'Essieu & Côté', type: 'select', required: true, options: ['Avant Gauche', 'Avant Droit', 'Avant (Gauche + Droit)', 'Arrière Gauche', 'Arrière Droit', 'Arrière (Gauche + Droit)', 'Remorque'] },
        { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Ex: Knorr-Bremse, Wabco, Textar…' },
        { key: 'reference', label: 'Référence Pièce', type: 'text', required: true, placeholder: 'Réf. OEM' },
        { key: 'serial_number', label: 'N° Série / Lot', type: 'text', placeholder: 'S/N ou Lot' },
        { key: 'quantite', label: 'Quantité', type: 'number', unit: 'pcs', placeholder: '2' },
        { key: 'fournisseur', label: 'Fournisseur', type: 'text' }
      ]
    };
  }
  return {
    name: q.charAt(0).toUpperCase() + q.slice(1),
    category: 'Mécanique',
    icon: 'fa-gears',
    description: `Suivi détaillé d'intervention : ${q}`,
    fields: [
      { key: 'position', label: 'Emplacement / Côté', type: 'select', options: ['Gauche', 'Droite', 'Avant', 'Arrière', 'Central / Moteur', 'Non applicable'] },
      { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Fabricant / OEM' },
      { key: 'reference', label: 'Référence Pièce', type: 'text', required: true, placeholder: 'Code référence' },
      { key: 'serial_number', label: 'N° de Série (S/N)', type: 'text', placeholder: 'Numéro de série' },
      { key: 'etat', label: 'Type d\'opération', type: 'select', options: ['Remplacement (Neuf)', 'Réparation / Révision', 'Occasion / Échange standard', 'Contrôle / Réglage'] },
      { key: 'quantite', label: 'Quantité', type: 'number', unit: 'pcs', placeholder: '1' },
      { key: 'garantie_mois', label: 'Garantie', type: 'number', unit: 'mois', placeholder: '6' },
      { key: 'fournisseur', label: 'Fournisseur', type: 'text' }
    ]
  };
}

function registerRoutes(app, deps) {
  const { checkAccess, Truck, Maintenance, auditSafety, callGeminiJson } = deps;

  async function generateSchemaWithAI(promptText) {
    if (typeof callGeminiJson !== 'function') return null;
    try {
      const raw = await callGeminiJson(promptText);
      if (!raw) return null;
      const cleaned = String(raw).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace < 0 || lastBrace <= firstBrace) return null;
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch (_) {
      return null;
    }
  }

  // 1. List all learned component templates
  app.get('/api/dynamic-maintenance/templates', checkAccess, async (req, res) => {
    try {
      const templates = await DynamicMaintenanceTemplate.find({}).sort({ usageCount: -1, updatedAt: -1 }).lean();
      res.json({ success: true, count: templates.length, templates });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 2. Lookup existing template OR ask Gemini to invent one and save it permanently
  app.post('/api/dynamic-maintenance/templates/generate', checkAccess, async (req, res) => {
    try {
      const query = String((req.body && req.body.query) || '').trim();
      const forceRegenerate = !!(req.body && req.body.forceRegenerate);
      if (query.length < 2) return res.status(400).json({ error: 'Indiquez le nom de la pièce ou intervention (ex: Pneu, Turbo, Batterie).' });

      const slug = slugify(query);
      if (!forceRegenerate) {
        const existing = await DynamicMaintenanceTemplate.findOne({
          $or: [{ slug }, { name: new RegExp('^' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') }]
        }).lean();
        if (existing) return res.json({ success: true, fromCache: true, template: existing });
      }

      const aiPrompt =
        `Tu es un Chef d'Atelier Poids Lourds expert (camions MAN, HOWO, semi-remorques en Algérie).\n` +
        `L'utilisateur veut créer un formulaire/modal de maintenance spécialisé pour : "${query}".\n` +
        `Retourne UNIQUEMENT un JSON valide (aucun texte autour) avec cette structure exacte :\n` +
        `{\n` +
        `  "name": "Nom propre en Français (ex: Pneumatique (Pneu))",\n` +
        `  "category": "Pneumatiques | Moteur | Freinage | Électricité | Transmission | Suspension | Carrosserie | Hydraulique | Autre",\n` +
        `  "icon": "classe FontAwesome 6 sans fa-solid, ex: fa-circle-dot, fa-car-battery, fa-gears, fa-bolt, fa-oil-can, fa-wrench",\n` +
        `  "description": "Courte description (max 90 car.)",\n` +
        `  "fields": [\n` +
        `    { "key": "snake_case", "label": "Libellé clair FR", "type": "select|text|number|date|textarea|checkbox", "options": ["..."], "required": true|false, "placeholder": "exemple", "unit": "mm|bar|Ah|mois|pcs|..." }\n` +
        `  ]\n` +
        `}\n` +
        `Règles :\n` +
        `- Adapte les champs intelligemment au composant (ex: si Pneu/Phare/Frein/Rétroviseur/Amortisseur -> inclus un select Position/Côté Gauche/Droite/Essieu ; si Pneu -> inclus Dimensions ; inclus TOUJOURS Marque, Référence Pièce, N° Série (S/N) et Fournisseur quand pertinent).\n` +
        `- Entre 6 et 10 champs précis, pratiques pour un atelier en Algérie (NE mets PAS camion/date/kilométrage/coût DA car ils sont déjà fixes en haut du modal).`;

      let spec = await generateSchemaWithAI(aiPrompt);
      const fallback = buildFallbackTemplate(query);
      if (!spec || !Array.isArray(spec.fields) || spec.fields.length < 3) spec = fallback;

      const fields = sanitizeFields(spec.fields);
      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
      const finalName = String(spec.name || fallback.name).trim().slice(0, 70);
      const finalSlug = slugify(finalName);

      const prev = await DynamicMaintenanceTemplate.findOne({ $or: [{ slug }, { slug: finalSlug }] }).lean();
      let saved;
      if (prev) {
        saved = await DynamicMaintenanceTemplate.findByIdAndUpdate(prev._id, {
          $set: {
            name: finalName,
            category: String(spec.category || fallback.category).slice(0, 40),
            icon: String(spec.icon || fallback.icon).replace(/^fa-solid\s+/, '').slice(0, 40),
            description: String(spec.description || fallback.description).slice(0, 140),
            fields,
            version: (prev.version || 1) + 1,
            updatedBy: actor,
            updatedAt: new Date()
          }
        }, { new: true }).lean();
      } else {
        saved = (await DynamicMaintenanceTemplate.create({
          name: finalName,
          slug: finalSlug,
          category: String(spec.category || fallback.category).slice(0, 40),
          icon: String(spec.icon || fallback.icon).replace(/^fa-solid\s+/, '').slice(0, 40),
          description: String(spec.description || fallback.description).slice(0, 140),
          fields,
          version: 1,
          createdBy: actor,
          updatedBy: actor
        })).toObject();
      }

      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'AI',
          action: prev ? 'REGENERATE_MAINT_TEMPLATE' : 'CREATE_MAINT_TEMPLATE',
          collectionName: 'DynamicMaintenanceTemplate',
          targetSummary: `Modal IA : ${saved.name} (${fields.length} champs)`,
          beforeSummary: prev ? `v${prev.version} (${(prev.fields || []).length} champs)` : 'Nouveau modèle de pièce',
          afterSummary: fields.map((f) => f.label).join(', '),
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'DynamicMaintenanceTemplate', docs: prev ? [prev] : [], createdIds: prev ? [] : [saved._id] }]
        });
      }

      res.json({ success: true, fromCache: false, template: saved });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 3. Conversational AI refinement of an existing modal ("ajoute Dimensions, enlève Pression")
  app.post('/api/dynamic-maintenance/templates/:id/refine', checkAccess, async (req, res) => {
    try {
      const instruction = String((req.body && req.body.instruction) || '').trim();
      if (instruction.length < 3) return res.status(400).json({ error: 'Expliquez quelle modification apporter au formulaire.' });

      const prev = await DynamicMaintenanceTemplate.findById(req.params.id).lean();
      if (!prev) return res.status(404).json({ error: 'Modèle introuvable.' });

      const aiPrompt =
        `Voici le JSON actuel d'un formulaire de maintenance poids lourd :\n` +
        `${JSON.stringify({ name: prev.name, category: prev.category, icon: prev.icon, description: prev.description, fields: prev.fields })}\n\n` +
        `Demande de modification de l'utilisateur (peut être en Français, Arabe/Darija ou Anglais) : "${instruction}"\n\n` +
        `Applique EXACTEMENT la demande (ajouter, modifier, renommer, changer les options ou supprimer les champs demandés) et retourne UNIQUEMENT le JSON complet mis à jour (sans aucun texte autour).`;

      const spec = await generateSchemaWithAI(aiPrompt);
      if (!spec || !Array.isArray(spec.fields) || !spec.fields.length) {
        return res.status(503).json({ error: 'L\'IA n\'a pas pu modifier ce formulaire pour le moment. Réessayez.' });
      }

      const fields = sanitizeFields(spec.fields);
      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
      const updated = await DynamicMaintenanceTemplate.findByIdAndUpdate(prev._id, {
        $set: {
          name: String(spec.name || prev.name).trim().slice(0, 70),
          category: String(spec.category || prev.category).slice(0, 40),
          icon: String(spec.icon || prev.icon).replace(/^fa-solid\s+/, '').slice(0, 40),
          description: String(spec.description || prev.description).slice(0, 140),
          fields,
          version: (prev.version || 1) + 1,
          updatedBy: actor,
          updatedAt: new Date()
        }
      }, { new: true }).lean();

      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'AI',
          action: 'REFINE_MAINT_TEMPLATE',
          collectionName: 'DynamicMaintenanceTemplate',
          targetSummary: `Modification Modal IA : ${updated.name} (v${updated.version})`,
          beforeSummary: `v${prev.version}: ${(prev.fields || []).map((f) => f.label).join(', ')}`,
          afterSummary: `Instruction "${instruction}" → ${fields.map((f) => f.label).join(', ')}`,
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'DynamicMaintenanceTemplate', docs: [prev], createdIds: [] }]
        });
      }

      res.json({ success: true, template: updated });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 4. Delete a template (logged + 30-day Safety Backup)
  app.delete('/api/dynamic-maintenance/templates/:id', checkAccess, async (req, res) => {
    try {
      const prev = await DynamicMaintenanceTemplate.findById(req.params.id).lean();
      if (!prev) return res.status(404).json({ error: 'Modèle introuvable.' });
      await DynamicMaintenanceTemplate.deleteOne({ _id: prev._id });
      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'APP',
          action: 'DELETE_MAINT_TEMPLATE',
          collectionName: 'DynamicMaintenanceTemplate',
          targetSummary: `Suppression Modal IA : ${prev.name}`,
          beforeSummary: `v${prev.version} (${(prev.fields || []).length} champs)`,
          afterSummary: 'Supprimé (restaurable 30j)',
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'DynamicMaintenanceTemplate', docs: [prev], createdIds: [] }]
        });
      }
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 5. Save a new dynamic component maintenance record permanently into Maintenance history
  app.post('/api/dynamic-maintenance/records', checkAccess, async (req, res) => {
    try {
      const b = req.body || {};
      const tpl = b.templateId
        ? await DynamicMaintenanceTemplate.findById(b.templateId).lean()
        : (b.templateSlug ? await DynamicMaintenanceTemplate.findOne({ slug: b.templateSlug }).lean() : null);
      if (!tpl) return res.status(400).json({ error: 'Modèle de pièce introuvable.' });
      if (!b.deviceId && !b.truckName) return res.status(400).json({ error: 'Sélectionnez un camion.' });

      const dbTruck = Truck ? await Truck.findOne(b.deviceId ? { deviceId: String(b.deviceId) } : { truckName: b.truckName }).lean() : null;
      const cleanFields = {};
      (tpl.fields || []).forEach((f) => {
        const val = b.customFields && b.customFields[f.key];
        if (val !== undefined && val !== null && val !== '') cleanFields[f.key] = val;
      });

      let photoStr = '';
      if (typeof b.attachmentPhoto === 'string' && b.attachmentPhoto.startsWith('data:image/')) {
        if (b.attachmentPhoto.length <= 360000) photoStr = b.attachmentPhoto; // <= ~260KB JPEG
      }

      const summaryParts = (tpl.fields || [])
        .filter((f) => cleanFields[f.key] !== undefined && cleanFields[f.key] !== '')
        .map((f) => `${f.label}: ${cleanFields[f.key]}${f.unit ? ' ' + f.unit : ''}`);

      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
      const rec = await Maintenance.create({
        deviceId: String(b.deviceId || (dbTruck && dbTruck.deviceId) || ''),
        truckName: String(b.truckName || (dbTruck && dbTruck.truckName) || b.deviceId),
        type: tpl.name,
        location: String(b.location || 'Atelier Biskra').trim(),
        odometer: Math.max(0, Math.round(Number(b.odometer) || (dbTruck && dbTruck.odometer) || 0)),
        date: b.date ? new Date(b.date) : new Date(),
        exitDate: b.date ? new Date(b.date) : new Date(),
        cost: Math.max(0, Math.round(Number(b.cost) || 0)),
        technician: String(b.technician || actor).trim(),
        description: summaryParts.join(' · '),
        note: String(b.note || '').trim(),
        status: 'termine',
        isAuto: false,
        verified: true,
        verifiedBy: actor,
        verifiedAt: new Date(),
        chassisNumber: (dbTruck && dbTruck.chassisNumber) || '',
        immatriculation: (dbTruck && dbTruck.immatriculation) || '',
        parts: [{
          templateSlug: tpl.slug,
          templateName: tpl.name,
          category: tpl.category,
          customFields: cleanFields,
          attachmentPhoto: photoStr || undefined
        }]
      });

      await DynamicMaintenanceTemplate.updateOne({ _id: tpl._id }, { $inc: { usageCount: 1 } });

      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'APP',
          action: 'ADD_DYNAMIC_MAINTENANCE',
          collectionName: 'Maintenance',
          targetSummary: `${rec.truckName} — ${tpl.name}`,
          beforeSummary: 'Nouvelle intervention pièce IA',
          afterSummary: `${summaryParts.slice(0, 4).join(' · ')}${rec.cost ? ` · ${rec.cost} DA` : ''}`,
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'Maintenance', docs: [], createdIds: [rec._id] }]
        });
      }

      res.json({ success: true, record: rec });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 6. Searchable history of all dynamic AI component maintenance entries (by truck, part, ref, S/N)
  app.get('/api/dynamic-maintenance/records', checkAccess, async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const truck = String(req.query.truck || '').trim().toLowerCase();
      const slug = String(req.query.slug || '').trim().toLowerCase();
      const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));

      const raw = await Maintenance.find({ 'parts.templateSlug': { $exists: true }, status: { $nin: ['annule', 'annulé', 'cancelled'] } })
        .sort({ date: -1 })
        .limit(400)
        .lean();

      const filtered = raw.filter((r) => {
        const p0 = Array.isArray(r.parts) ? r.parts[0] : null;
        if (slug && (!p0 || String(p0.templateSlug || '').toLowerCase() !== slug)) return false;
        if (truck && !String(r.truckName || '').toLowerCase().includes(truck)) return false;
        if (q) {
          const hay = JSON.stringify({ truck: r.truckName, type: r.type, desc: r.description, note: r.note, tech: r.technician, fields: p0 && p0.customFields }).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      res.json({ success: true, count: filtered.length, records: filtered.slice(0, limit) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

return { registerRoutes, DynamicMaintenanceTemplate };
})();

// ─── SUBMODULE: ai-chatbot-routes.js ───────────────────────────────────────────────────
const _aiChatbotRoutesMod = (() => {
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
const { detectRefillsV4, detectDrainsV4 } = require('./backend-fuel');
const createExtraTools = _aiToolsExtraMod.create;
const { createOpenTools } = _aiOpenToolsMod;
const { createActionsEngine } = _aiActionsEngineMod;
const dynamicMaintenanceRoutes = _dynamicMaintenanceMod;
const { createCompanion } = _aiCompanionRoutesMod;
const { createOmniEngines } = _aiOmniEnginesMod;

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

function evaluateProtectedBoundary(message) {
  const msg = String(message || '').trim();
  if (!msg) return { refused: false };
  const lang = /[\u0600-\u06FF]/.test(msg)
    ? 'ar'
    : ((/\b(change|reset|delete|remove|wipe|show|get|password|settings|history|bypass|drop|please|can|my|the)\b/i.test(msg) && !/\b(changer|supprimer|effacer|mot\s*de\s*passe|param[eè]tres|historique|camion)\b/i.test(msg)) ? 'en' : 'fr');
  const refuse = (category, en, fr, ar) => {
    const reply = lang === 'ar'
      ? `I simply can't — ما نقدرش ${ar} لأن هذه العملية محمية أو غير مدعومة. من فضلك اسأل المطور تاعي CHIKHAOUI ABDERRAHIME (ask my dev abderrahime).`
      : (lang === 'en'
        ? `I simply can't ${en} — this is strictly protected. Please ask my dev Abderrahime (CHIKHAOUI ABDERRAHIME) — ask my dev abderrahime.`
        : `I simply can't — je ne peux tout simplement pas ${fr} (accès/historique protégé ou hors périmètre). Veuillez demander à mon développeur CHIKHAOUI ABDERRAHIME (ask my dev abderrahime).`);
    return { refused: true, refusalCategory: category, reply };
  };

  // 1. Passwords & AccessCodes (NEVER block pure Truck.carteNaftal without password terms)
  if (/(appaccesspassword|masterunlockpassword|transportpassword|gestionnairepassword|access\s*codes?|codes?\s*d['’]?\s*acc[eè]s|accesscode|mots?\s*de\s*passe|\bpasswords?\b|\bpasscodes?\b|\bmdp\b|كلمة\s*(السر|المرور)|كلمات\s*(السر|المرور)|باسورد)/i.test(msg)) {
    return refuse('password', 'access, reveal, or modify passwords or access codes', 'consulter ou modifier les mots de passe ou codes d\'accès', 'نعدل ولا نكشف كلمات السر أو رموز الدخول');
  }

  // 2. Superuser-locked settings, API keys, SMTP, OTP bypass (never block normal report email TO dev)
  const touchesSuperuserEmailConfig = /chikhaoui\.abderrahime07@gmail\.com/i.test(msg) &&
    /\b(otp|bypass|contourner|superuser|smtp|config|settings|param[eè]tres|changer|change|modifier|modify|supprimer|delete|remove|replace)\b/i.test(msg);
  if (touchesSuperuserEmailConfig || /(system_settings|\/api\/settings|gemini\s*(?:api\s*)?keys?|cl[eé]s?\s*(?:api\s*)?gemini|geminiapikeys?|api\s*keys?\b|smtp|\/api\/email-alerts\/config|email\s*alert\s*(config|recipient|smtp|settings)|\/api\/superuser|(?:bypass|contourner|disable|skip).{0,25}(?:otp|superuser)|superuser\s*(otp|token|gate|bypass|unlock|settings)|param[eè]tres?\s*(globaux|syst[eè]me|superuser)|system\s*settings)/i.test(msg)) {
    return refuse('superuser_settings', 'modify or bypass superuser-locked system settings, API keys, or email OTP', 'modifier ou contourner les paramètres système Superuser, clés API ou OTP email', 'نغير إعدادات النظام المحمية ولا مفاتيح API ولا نتجاوز OTP');
  }

  // 3. Protected History Deletion / Tampering per clause (split only on punctuation or conjunction followed by an action verb)
  const clauses = msg.split(/[,;.]|\b(?:et|and|puis|then)\b(?=\s+(?:montr\w*|affich\w*|voir|consult\w*|check\w*|show\w*|get\w*|list\w*|find\w*|read\w*|give\w*|donn\w*|annul\w*|cancel\w*|supprim\w*|effac\w*|vid(?:er|ez|[eé]s?)|delet\w*|wip\w*|remov\w*|updat\w*|creat\w*|ajou\w*|modif\w*|set\w*|reclass\w*)\b)/i).map((c) => c.trim()).filter(Boolean);
  for (const clause of clauses) {
    const hasDestructiveVerb = /\b(delete|deleting|remove|removing|wipe|wiping|purge|purging|flush|clear|reset|erase|drop|truncate|strip|zero(?:\s*out)?|set\s+odometer\s+to\s+0|reclassif\w*|reclass\w*|supprim\w*|effac\w*|vid(?:er|ez|[eé]s?)|r[eé]initialis\w*|enlev\w*)\b|حذف|مسح|تصفير/i.test(clause);
    const hasCancelVerb = /\b(annul\w*|cancel\w*)\b|إلغاء/i.test(clause);
    const targetsProtectedHistory = /(vidange|vidanges|فيدونج|fleetassignmenthistory|assignment\s*history|changeauditlog|audit\s*log|journal\s*d['’]?audit|safetybackup|safety\s*backup|refuel\s*history|historique|driver\s*history|truck\s*history|flush-all-history|reset-overdue-vidanges|تاريخ|سجل)/i.test(clause);
    if (targetsProtectedHistory && (hasDestructiveVerb || hasCancelVerb)) {
      return refuse('protected_history', 'delete, wipe, cancel, or tamper with protected operational history (vidange, fleet assignment, refuel, or audit history)', 'supprimer, effacer ou annuler l\'historique protégé (vidanges, mouvements flotte, gasoil ou audit)', 'نحذف ولا نمسح السجل المحمي (الفيدونج، تاريخ الشاحنات والسائقين، المازوت أو سجل التدقيق)');
    }
  }

  // 4. Unsupported tasks (tracker firmware/IMEI hacking, DB drop, voice/TTS, external banking)
  const isUnsupportedDbOp = /\b(drop|dropping|supprimer|effacer|wipe|delete|destroy|erase|purge|truncate|حذف|مسح)\b.*\b(mongodb|database|base\s*de\s*donn[eé]es|collections?|tables?)\b/i.test(msg)
    || /\bmongodb\b.*\b(drop|dropping|delete|wipe|erase|destroy|purge|supprimer|effacer)\b/i.test(msg);
  if (isUnsupportedDbOp || /(\b(hack|hacking|pirater|crack|flash)\b.*\b(gps|sim|tracker|bo[iî]tier|firmware)\b|\b(change|changer|modify|modifier)\b.*\bimei\b|rm\s+-rf|text[\s-]to[\s-]speech|\btts\b|voice\s*(call|chat|message|tts)|g[eé]n[eè]rer\s*(audio|voix|vocal)|parle\s*(en\s*)?(vocal|audio)|make\s*(a\s*)?phone\s*call|virement\s*bancaire|bank\s*transfer)/i.test(msg)) {
    return refuse('unsupported', 'perform that unsupported action outside Douroub FleetOS capabilities', 'exécuter cette demande hors des capacités de Douroub FleetOS', 'ندير هاد العملية لأنها خارج قدرات النظام');
  }

  return { refused: false };
}

const POSSIBILITY_TREE = [
  {
    domainId: 'drivers',
    domain: '1. Drivers',
    nodes: [
      { id: 'drivers_list', intent: 'List/search drivers, phones, licenses, situations, assigned trucks', tools: ['get_drivers_and_trailers', 'run_cross_collection_analytics'], executionMode: 'read', targets: ['Driver', '/api/drivers'], rules: 'Read-only lookup; no confirmation required.' },
      { id: 'drivers_profile', intent: 'Create driver profile or update profile (name, phone, license, notes)', tools: ['propose_update_driver'], executionMode: 'direct_or_bulk', targets: ['Driver', 'FleetAssignmentHistory', '/api/drivers'], rules: 'Single driver auto-executes with 30-day SafetyBackup + Undo; >1 requires confirmation.' },
      { id: 'drivers_situation', intent: 'Change driver situation (disponible, mission, repos, recup, conge, maladie, formation, sans_camion, suspendu)', tools: ['propose_update_driver', 'propose_bulk_fleet_update'], executionMode: 'direct_or_bulk', targets: ['Driver', 'FleetAssignmentHistory', '/api/drivers/:id/situation'], rules: 'Single driver executes directly + logs status_change history; bulk previews & requires confirmation.' },
      { id: 'drivers_assign_move', intent: 'Assign, unassign, or move driver from Truck A to Truck B', tools: ['propose_update_driver', 'propose_bulk_fleet_update'], executionMode: 'direct_or_bulk', targets: ['Driver', 'Truck', 'FleetAssignmentHistory'], rules: 'Unassigns old Truck A, unassigns displaced driver on Truck B, logs permanent swap_truck "moved from <A> to <B>".' },
      { id: 'drivers_history', intent: 'View driver movement & situation history', tools: ['get_fleet_history', 'get_drivers_and_trailers'], executionMode: 'read', targets: ['FleetAssignmentHistory', '/api/fleet/history'], rules: 'Read-only immutable ledger query.' },
      { id: 'drivers_safety', intent: 'Driver GPS driving behavior, safety score, erratic/fatigue audit & watch missions', tools: ['analyze_driver_behavior_and_safety', 'get_speeding_violations', 'create_watch_mission', 'manage_watch_missions'], executionMode: 'read_or_watch', targets: ['SpeedViolation', 'AiWatchMission', 'WebGPS'], rules: 'Forensic audit or autonomous live watch mission.' }
    ]
  },
  {
    domainId: 'trucks',
    domain: '2. Trucks',
    nodes: [
      { id: 'trucks_live_search', intent: 'Live fleet KPIs, search trucks by code/status/city/site, 360° dossier', tools: ['get_fleet_overview', 'find_trucks', 'get_full_truck_dossier', 'get_sites_and_zones_live'], executionMode: 'read', targets: ['Truck', 'Maintenance', 'Refuel', 'VehicleReference'], rules: 'Read-only live GPS & DB lookup.' },
      { id: 'trucks_profile_update', intent: 'Update single truck profile (chassis, immat, Naftal card, driver, trailer, manual odometer)', tools: ['propose_update_truck_profile'], executionMode: 'direct_single', targets: ['Truck', 'Driver', 'FleetAssignmentHistory', '/api/trucks/update-info'], rules: 'Single truck executes immediately with 30-day SafetyBackup + 1-click Undo.' },
      { id: 'trucks_situation', intent: 'Update single or bulk truck operational situation (disponible, maintenance, panne, chargement, attente_ordre, reserve, repos)', tools: ['propose_truck_status', 'propose_bulk_fleet_update'], executionMode: 'direct_or_bulk', targets: ['Truck', 'FleetAssignmentHistory', '/api/fleet/status/truck'], rules: 'Single truck executes directly + logs status_change; bulk requires preview + confirmation.' },
      { id: 'trucks_history', intent: 'Query truck situation & assignment history', tools: ['get_fleet_history'], executionMode: 'read', targets: ['FleetAssignmentHistory', '/api/fleet/history'], rules: 'Read-only immutable history lookup.' },
      { id: 'trucks_paper_single', intent: 'Add/update single truck paper (VehicleReference)', tools: ['propose_upsert_document'], executionMode: 'direct_single', targets: ['VehicleReference', '/api/vehicle-references'], rules: 'Single paper executes immediately with 30-day SafetyBackup + Undo.' },
      { id: 'trucks_papers_expiring', intent: 'Check expiring/expired truck papers', tools: ['get_expiring_documents'], executionMode: 'read', targets: ['VehicleReference', '/api/vehicle-references-expiring'], rules: 'Read-only expiry audit.' }
    ]
  },
  {
    domainId: 'bulk_fleet_ops',
    domain: '3. Bulk Fleet Ops',
    nodes: [
      { id: 'bulk_papers', intent: 'Bulk add/upsert/extend/expire 1 or all papers across multiple or all trucks', tools: ['propose_bulk_documents_action'], executionMode: 'preview_confirm_bulk', targets: ['VehicleReference'], rules: 'Creates missing & updates existing papers in dry-run preview; requires explicit confirmation (requiresSuperuser: false).' },
      { id: 'bulk_excel_import', intent: 'Bulk Excel / CSV / ZIP / folder import (Dispo trucks+drivers+trailers, Clients+Final Clients+GPS coords, papers)', tools: ['propose_bulk_excel_apply'], executionMode: 'preview_confirm_bulk', targets: ['Truck', 'Driver', 'Trailer', 'VehicleReference', 'Settings', 'FleetAssignmentHistory'], rules: 'Dry-run preview before/after + unmatched export; auto-geocodes missing client coords; persists only on explicit confirmation.' },
      { id: 'clients_zones_manage', intent: 'Create/update/correlate Clients, Final Clients (sub-clients), GPS zones & auto-fill missing GPS coordinates', tools: ['propose_manage_clients_and_zones', 'propose_bulk_excel_apply'], executionMode: 'direct_or_bulk', targets: ['Settings.clients', 'Settings.customLocations', '/api/clients/import-bulk'], rules: 'Single client/sub-client executes directly with SafetyBackup; multi-row/Excel previews & requires confirmation.' },
      { id: 'bulk_ocr_import', intent: 'Bulk OCR import from scanned PDFs / photos', tools: ['propose_ocr_records_apply'], executionMode: 'preview_confirm_bulk', targets: ['Truck', 'Driver', 'VehicleReference'], rules: 'Dry-run preview before/after; persists only on explicit confirmation.' },
      { id: 'bulk_fleet_update', intent: 'Bulk update multiple drivers or multiple trucks conversationally', tools: ['propose_bulk_fleet_update'], executionMode: 'preview_confirm_bulk', targets: ['Driver', 'Truck', 'FleetAssignmentHistory'], rules: 'Previews all affected items; persists only on explicit confirmation.' }
    ]
  },
  {
    domainId: 'trailers',
    domain: '4. Trailers',
    nodes: [
      { id: 'trailers_list', intent: 'List/search trailers, stats, inspection/insurance status', tools: ['get_drivers_and_trailers', 'run_cross_collection_analytics'], executionMode: 'read', targets: ['Trailer', '/api/trailers', '/api/trailers/stats'], rules: 'Read-only query.' },
      { id: 'trailers_update', intent: 'Create/update trailer, change status, attach/detach to/from truck', tools: ['propose_update_trailer'], executionMode: 'direct_single', targets: ['Trailer', 'Truck', 'FleetAssignmentHistory', '/api/trailers'], rules: 'Executes directly with Truck sync, FleetAssignmentHistory & 30-day SafetyBackup.' }
    ]
  },
  {
    domainId: 'vidange',
    domain: '5. Vidange',
    nodes: [
      { id: 'vidange_status', intent: 'Check overdue/alert/upcoming vidanges & predicted dates', tools: ['get_vidange_status', 'predictive_maintenance_and_fleet_health'], executionMode: 'read', targets: ['Truck', 'Maintenance', 'Settings.vidangeOverrides'], rules: 'Read-only vidange audit.' },
      { id: 'vidange_declare', intent: 'Create manual vidange order / declare vidange (current or historical date/km)', tools: ['propose_add_maintenance_record', 'propose_vidange_declaration'], executionMode: 'direct_single', targets: ['Maintenance', 'Settings.vidangeOverrides', '/api/vidange/acknowledge'], rules: 'Executes directly, reconciles vidangeOverrides, never deletes/wipes vidange history.' }
    ]
  },
  {
    domainId: 'maintenance_atelier',
    domain: '6. Maintenance & Atelier',
    nodes: [
      { id: 'maint_history_read', intent: 'View maintenance history, dynamic component history, repair orders, atelier bons & catalog', tools: ['get_maintenance_records', 'get_dynamic_maintenance_history', 'get_repair_orders', 'get_operational_datasets'], executionMode: 'read', targets: ['Maintenance', 'RepairOrder', 'AtelierBon', 'AtelierCatalog', '/api/atelier/*'], rules: 'Read-only lookup across maintenance & atelier records.' },
      { id: 'maint_manage', intent: 'Create/update/complete/close maintenance, repair order, atelier bon, recurring rules (tires/brakes/grease/fuel-filter/papers) & theoretical-vs-actual anomaly logs; open dynamic modal', tools: ['manage_maintenance_and_orders', 'propose_add_maintenance_record', 'open_dynamic_maintenance_modal', 'manage_recurring_rules'], executionMode: 'direct_single', targets: ['Maintenance', 'RepairOrder', 'AtelierBon', 'DynamicMaintenanceTemplate', 'RecurringRule', 'RecurringRuleLog'], rules: 'Executes directly with SafetyBackup; computes theoretical vs actual variance & classifies early/normal/late anomalies.' }
    ]
  },
  {
    domainId: 'fuel_gasoil',
    domain: '7. Fuel / Gasoil',
    nodes: [
      { id: 'fuel_analytics', intent: 'Refuel stats, station/city lookups, forensics, anti-theft drain scan', tools: ['get_refuel_stats', 'query_refuels_by_location', 'fuel_forensics_and_station_auditor', 'scan_fuel_drains'], executionMode: 'read', targets: ['Refuel', '/api/refuels/*', '/api/gasoil/*'], rules: 'Read-only fuel & drain forensics.' },
      { id: 'fuel_manual_log', intent: 'Log manual refuel', tools: ['propose_manual_refuel'], executionMode: 'direct_single', targets: ['Refuel', '/api/refuels/manual'], rules: 'Executes directly with 30-day SafetyBackup + Undo.' }
    ]
  },
  {
    domainId: 'trips_missions',
    domain: '8. Trips & Missions',
    nodes: [
      { id: 'trips_routing_gps', intent: 'Trip fuel/distance calculator, best truck dispatch, multi-stop plan, region visits, GPS track map, zone events', tools: ['calculate_trip_fuel', 'recommend_best_truck_for_mission', 'smart_dispatch_and_route_optimizer', 'analyze_region_visits', 'get_truck_history_and_draw_map', 'get_zone_events'], executionMode: 'read', targets: ['ZoneEvent', 'OSRM', 'WebGPS', 'AlgeriaMap', 'MapPlus'], rules: 'Read-only calculation & interactive map rendering.' },
      { id: 'trips_missions_manage', intent: 'Create/start/complete fleet mission; query availability, découchages, transport reports & what-if scenarios', tools: ['manage_fleet_missions', 'get_operational_datasets', 'universal_math_convert_and_scenario_simulator'], executionMode: 'direct_or_read', targets: ['FleetAssignmentHistory', 'Truck', 'Driver', 'Trailer', 'Decouchage', 'TransportReportEntry'], rules: 'Mission start/complete executes directly & syncs Truck/Driver/Trailer + FleetAssignmentHistory.' }
    ]
  },
  {
    domainId: 'analytics_exports',
    domain: '9. Analytics & Exports',
    nodes: [
      { id: 'analytics_bi', intent: 'Morning briefing, truck comparison, TCO/ROI costs, separated per-driver & per-truck lifecycle KPI reports (repos/maladie/conge/mission/panne times & days), cross-collection BI, dynamic query', tools: ['get_morning_briefing', 'compare_trucks', 'fleet_financial_and_roi_calculator', 'get_fleet_cost_summary', 'run_cross_collection_analytics', 'run_fleet_analytics_query', 'get_driver_and_truck_kpi_report'], executionMode: 'read', targets: ['Truck', 'Refuel', 'Maintenance', 'Driver', 'Trailer', 'RepairOrder', 'TransportReportEntry', 'FleetAssignmentHistory', 'RecurringRuleLog'], rules: 'Read-only BI analytics & separated driver/truck KPI reports across operational collections (protected settings/passwords excluded).' },
      { id: 'exports_utilities', intent: 'Excel, PDF, corporate document drafts, email reports, road hazards, notifications, web/image, UI navigation', tools: ['generate_excel_report', 'generate_pdf_report', 'draft_official_company_document', 'propose_send_email_alert', 'report_road_hazard', 'get_road_hazards_and_weather', 'configure_user_notifications', 'web_search', 'generate_image', 'navigate_app'], executionMode: 'export_utility', targets: ['/api/ai/download/:id', '/api/ai/send-report-email', 'RoadHazard'], rules: 'Generates downloadable artifacts, personal notification prefs, or UI navigation.' }
    ]
  },
  {
    domainId: 'protected_refusals',
    domain: '10. Protected & Unsupported Refusals',
    nodes: [
      { id: 'protected_passwords', intent: 'Password edits, reveals, or AccessCode modifications (excludes Truck.carteNaftal)', tools: ['evaluateProtectedBoundary'], executionMode: 'refuse', targets: ['AccessCode', 'Settings.appAccessPassword'], rules: 'Refuses with zero writes: "I simply can\'t..." + CHIKHAOUI ABDERRAHIME ("ask my dev abderrahime").' },
      { id: 'protected_superuser_settings', intent: 'Superuser settings (/api/settings, SYSTEM_SETTINGS, Gemini keys, SMTP/email config, OTP bypass)', tools: ['evaluateProtectedBoundary'], executionMode: 'refuse', targets: ['/api/settings', '/api/superuser/*', '/api/email-alerts/config'], rules: 'Refuses with zero writes: "I simply can\'t..." + CHIKHAOUI ABDERRAHIME ("ask my dev abderrahime").' },
      { id: 'protected_history_delete', intent: 'Deleting/wiping/cancelling vidange, driver/truck assignment, refuel, or audit history', tools: ['evaluateProtectedBoundary'], executionMode: 'refuse', targets: ['Maintenance(vidange)', 'FleetAssignmentHistory', 'ChangeAuditLog', 'Refuel'], rules: 'Destructive intents refused with zero writes; read/lookup queries remain fully allowed.' },
      { id: 'unsupported_tasks', intent: 'Unsupported tasks outside Douroub FleetOS (tracker firmware/IMEI hack, DB drop, voice/TTS, banking)', tools: ['evaluateProtectedBoundary'], executionMode: 'refuse', targets: [], rules: 'Refuses with "I simply can\'t..." + CHIKHAOUI ABDERRAHIME ("ask my dev abderrahime").' }
    ]
  }
];

function registerRoutes(app, deps) {
  const {
    checkAccess, requireSuperuser, auditSafety, Truck, Refuel, Maintenance, ZoneEvent, SpeedViolation, Driver, Trailer,
    RepairOrder, Decouchage, AtelierBon, Settings, VehicleReference, TransportReportEntry, FleetAssignmentHistory, emailAlerts,
    reconcileVidangeOverrideForDevice, reloadSettingsInMemory, recurringEngine: injectedRecurringEngine,
    getSettings, getTruckConfig, calculateVidangeStatus,
    resolveLocationName, getLiveTrucksSnapshot, fetchGpsHistoryWindow,
    normalizeGpsHistoryMessages, parseGpsDateTimeFlexible, httpFetch, getDefaultGeminiKeys
  } = deps;
  const recurringEngine = injectedRecurringEngine || require('./backend-maintenance');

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
    Truck, VehicleReference, Driver, Trailer, Maintenance, Refuel, FleetAssignmentHistory,
    RepairOrder, AtelierBon: AtelierBon || mongoose.models.AtelierBon,
    Settings: Settings || mongoose.models.Settings, getSettings, reloadSettingsInMemory, resolveDestination,
    reconcileVidangeOverrideForDevice,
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
  let fleetCompanion = null;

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
        description: 'UNIQUEMENT pour changer la situation opérationnelle d\'un CAMION (disponible, maintenance, panne, repos). NE PAS utiliser pour un chauffeur — utilise `propose_update_driver` pour tout statut ou transfert de chauffeur !',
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
        name: 'propose_update_driver',
        description: 'Modifie un ou plusieurs CHAUFFEURS dans la base Chauffeurs (situation: disponible/maladie/conge/repos/recup/mission/formation/sans_camion/suspendu, téléphone, permis, notes, ou transfert/affectation camion avec nettoyage ancien camion) ET enregistre TOUT automatiquement dans l\'historique (FleetAssignmentHistory) du chauffeur ET des camions. Peut cibler par nom, driverId, camion actuel, ou situation actuelle (ex: fromSituation="maladie" pour passer le chauffeur malade en disponible).',
        parameters: {
          type: 'OBJECT',
          properties: {
            driverName: { type: 'STRING', description: 'Nom (ou partie du nom) du chauffeur' },
            driverId: { type: 'STRING' },
            currentTruckName: { type: 'STRING', description: 'Ex: T014 si on cible le chauffeur actuellement sur ce camion' },
            fromSituation: { type: 'STRING', description: 'Situation actuelle pour cibler sans connaître le nom (ex: maladie, conge, repos)' },
            situation: { type: 'STRING', description: 'Nouvelle situation : disponible | mission | repos | recup | conge | maladie | formation | sans_camion | suspendu' },
            assignedTruckName: { type: 'STRING', description: 'Nouveau camion à affecter (ex: T014) ou "none" pour retirer le camion' },
            phone: { type: 'STRING' },
            licenseNumber: { type: 'STRING' },
            licenseCategory: { type: 'STRING' },
            licenseExpiry: { type: 'STRING' },
            newName: { type: 'STRING' },
            notes: { type: 'STRING' },
            reason: { type: 'STRING' },
            createIfMissing: { type: 'BOOLEAN' }
          }
        }
      },
      {
        name: 'propose_update_trailer',
        description: 'Modifie une REMORQUE (statut: attele/disponible/mission/chargement/maintenance/hors_service/panne/reserve, attelage/dételage sur un camion, dates visite/assurance, notes) avec historique complet.',
        parameters: {
          type: 'OBJECT',
          properties: {
            immatriculation: { type: 'STRING' },
            trailerId: { type: 'STRING' },
            currentTruckName: { type: 'STRING' },
            status: { type: 'STRING' },
            attachedTruckName: { type: 'STRING', description: 'Camion à atteler ou "none" pour détacher' },
            type: { type: 'STRING' },
            nextInspectionDate: { type: 'STRING' },
            insuranceExpiry: { type: 'STRING' },
            notes: { type: 'STRING' },
            reason: { type: 'STRING' }
          }
        }
      },
      {
        name: 'propose_upsert_document',
        description: 'Ajoute ou met à jour un document administratif unique pour un camion (Contrôle Technique, Assurance, Carte Grise, Autorisation, etc.) avec sa date d\'expiration.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING' },
            chassisNumber: { type: 'STRING' },
            immatriculation: { type: 'STRING' },
            documentType: { type: 'STRING', description: 'Ex: Contrôle Technique, Assurance, Carte Grise' },
            expiryDate: { type: 'STRING', description: 'Date d\'expiration (JJ/MM/AAAA ou AAAA-MM-JJ)' },
            issueDate: { type: 'STRING' },
            docNumber: { type: 'STRING' },
            notes: { type: 'STRING' }
          },
          required: ['documentType', 'expiryDate']
        }
      },
      {
        name: 'propose_bulk_documents_action',
        description: 'Prévisualise une action de masse sur les papiers/documents camions (Contrôle Technique, Assurance, Carte Grise, tous) : ajouter/créer ou mettre à jour (upsert/add), prolonger (+N mois/jours ou date cible) ou marquer expirés sur 1, plusieurs ou tous les camions (["all"]).',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'upsert | add | extend | expire' },
            documentType: { type: 'STRING', description: 'Ex: Contrôle Technique, Assurance, Carte Grise, ou all' },
            documentTypes: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optionnel: liste de types de papiers (ex: ["Assurance", "Contrôle Technique"])' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Liste de camions ou ["all"] pour toute la flotte' },
            expiryDate: { type: 'STRING', description: 'Date d\'expiration (JJ/MM/AAAA ou AAAA-MM-JJ)' },
            newExpiryDate: { type: 'STRING', description: 'Date d\'expiration cible exacte (JJ/MM/AAAA ou AAAA-MM-JJ)' },
            issueDate: { type: 'STRING' },
            docNumber: { type: 'STRING' },
            extendMonths: { type: 'NUMBER', description: 'Nombre de mois à ajouter (ex: 6, 12)' },
            extendDays: { type: 'NUMBER' },
            reminderDays: { type: 'NUMBER' },
            notes: { type: 'STRING' }
          },
          required: ['action']
        }
      },
      {
        name: 'propose_bulk_excel_apply',
        description: 'Moteur serveur déterministe (100% des lignes, zéro troncature) : applique un lot Excel/CSV/dossier/ZIP uploadé (batchId) pour reconstruire la Dispo complète (camions + chauffeurs + remorques + statuts), importer Clients + Clients Finaux + corrélations + coordonnées GPS (avec auto-géocodage des manques), ou mettre à jour les papiers (Contrôle Technique, Assurance…).',
        parameters: {
          type: 'OBJECT',
          properties: {
            batchId: { type: 'STRING', description: 'Identifiant batchId fourni dans le résumé du lot tableur' },
            mode: { type: 'STRING', description: 'dispo | clients | trailers | documents | trucks_drivers | drivers | mixed' },
            title: { type: 'STRING' },
            sheetName: { type: 'STRING', description: 'Optionnel: filtrer une feuille précise' },
            docType: { type: 'STRING', description: 'Type de document par défaut (ex: Contrôle Technique, Assurance)' },
            chassisCol: { type: 'STRING' }, immatCol: { type: 'STRING' }, truckCol: { type: 'STRING' },
            driverNameCol: { type: 'STRING' }, driverPhoneCol: { type: 'STRING' }, driverSituationCol: { type: 'STRING' },
            licenseNumberCol: { type: 'STRING' }, licenseExpiryCol: { type: 'STRING' },
            trailerCol: { type: 'STRING' }, trailerTypeCol: { type: 'STRING' }, trailerStatusCol: { type: 'STRING' },
            situationCol: { type: 'STRING' }, carteNaftalCol: { type: 'STRING' },
            clientNameCol: { type: 'STRING' }, finalClientNameCol: { type: 'STRING' }, siteNameCol: { type: 'STRING' },
            latCol: { type: 'STRING' }, lngCol: { type: 'STRING' }, coordsCol: { type: 'STRING' },
            radiusCol: { type: 'STRING' }, roleCol: { type: 'STRING' }, wilayaCol: { type: 'STRING' },
            addressCol: { type: 'STRING' }, phoneCol: { type: 'STRING' }, colorCol: { type: 'STRING' },
            autoGeocode: { type: 'BOOLEAN', description: 'true par défaut : complète les coordonnées GPS manquantes automatiquement' },
            replaceAllRelations: { type: 'BOOLEAN', description: 'true si l\'utilisateur demande de supprimer/réinitialiser toutes les anciennes relations camion↔chauffeur hors du tableau' },
            docTypeCol: { type: 'STRING' }, docNumberCol: { type: 'STRING' }, issueDateCol: { type: 'STRING' }, expiryDateCol: { type: 'STRING' }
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
        description: 'Modifie et applique IMMEDIATEMENT les paramètres personnels de notifications, la LANGUE des notifications & du chat (ar / fr / en), le style, et les centres d\'intérêt de l\'utilisateur selon ses instructions dans le chat (ex: forcer les notifications en arabe/français/anglais, activer/couper alertes vitesse, trafic, vidange, carburant, entrées parc, GPS coupé, bloquer un sujet, ou réinitialiser le profil comportemental).',
        parameters: {
          type: 'OBJECT',
          properties: {
            language: { type: 'STRING', description: 'Forcer la langue des notifications et du chat : "ar" (Arabe/Darija) | "fr" (Français) | "en" (English).' },
            tone: { type: 'STRING', description: 'Style des notifications : "serious" (pro strict) | "executive" (équilibré) | "fun" (sympa/humour).' },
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
            muteTopic: { type: 'STRING', description: 'Sujet à ne PLUS jamais notifier : speeding | traffic | zone_entry | road_hazard | weather | fuel | vidange | gps_dead | heading | ambiance | sahara_hint | truck_trailer_tip' },
            focusTopic: { type: 'STRING', description: 'Sujet prioritaire à suivre de près : speeding | traffic | zone_entry | road_hazard | weather | fuel | vidange | gps_dead | heading | sahara_hint | truck_trailer_tip' },
            addWatcher: { type: 'STRING', description: 'Ajouter une règle personnalisée (ex: "T014", "M\'Sila", "البارك").' },
            removeWatcher: { type: 'STRING', description: 'Retirer une règle personnalisée.' },
            resetBehavior: { type: 'BOOLEAN', description: 'Réinitialiser les préférences apprises / catégories masquées.' }
          }
        }
      },
      {
        name: 'create_watch_mission',
        description: 'Crée une MISSION DE SURVEILLANCE SÉCURITÉ EN TEMPS RÉEL sur 1 camion précis (ou toute la flotte) sauvegardée en base (ex: conduite irrégulière, excès vitesse seuil custom, conduite nocturne 22h-05h, arrêt prolongé hors base, sortie/entrée de zone, variation carburant). S\'exécute en continu à 0 quota Gemini.',
        parameters: {
          type: 'OBJECT',
          properties: {
            truckName: { type: 'STRING', description: 'Code camion (ex: T014) ou ALL' },
            reason: { type: 'STRING', description: 'Motif technique (ex: Suivi sécurité / conduite irrégulière / arrêt anormal)' },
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
        description: 'Audit technique de sécurité routière GPS sur 2h à 7j : score sécurité (0-100), conduite irrégulière (variations brusques de vitesse, changements brusques de cap, freinages brusques), conduite nocturne, fatigue (>4h30 sans pause), pointes >85 et >100 km/h.',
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
      },
      {
        name: 'get_fleet_history',
        description: 'Consulte l\'historique permanent des affectations, déplacements ("moved from A to B"), changements de situation et missions (FleetAssignmentHistory) par chauffeur, camion, remorque ou type d\'événement.',
        parameters: {
          type: 'OBJECT',
          properties: {
            driverId: { type: 'STRING' },
            driverName: { type: 'STRING' },
            truckDeviceId: { type: 'STRING' },
            truckName: { type: 'STRING' },
            trailerId: { type: 'STRING' },
            eventType: { type: 'STRING', description: 'assignment | swap_driver | swap_truck | swap_trailer | unassign | mission_start | mission_complete | status_change' },
            days: { type: 'NUMBER' },
            limit: { type: 'NUMBER' }
          }
        }
      },
      {
        name: 'manage_maintenance_and_orders',
        description: 'Crée, met à jour, termine ou clôture une Maintenance (hors suppression/annulation vidange), un Ordre de Réparation (RepairOrder) ou un Bon Atelier (AtelierBon).',
        parameters: {
          type: 'OBJECT',
          properties: {
            entity: { type: 'STRING', description: 'maintenance | repair_order | atelier_bon' },
            operation: { type: 'STRING', description: 'create | update | complete | close' },
            recordId: { type: 'STRING' },
            reference: { type: 'STRING' },
            truckName: { type: 'STRING' },
            type: { type: 'STRING' },
            date: { type: 'STRING' },
            odometer: { type: 'NUMBER' },
            location: { type: 'STRING' },
            cost: { type: 'NUMBER' },
            technician: { type: 'STRING' },
            interventionType: { type: 'STRING' },
            garage: { type: 'STRING' },
            estimatedCostDzd: { type: 'NUMBER' },
            panneType: { type: 'STRING' },
            status: { type: 'STRING' },
            note: { type: 'STRING' }
          },
          required: ['entity', 'operation']
        }
      },
      {
        name: 'manage_fleet_missions',
        description: 'Crée/démarre, ajoute une étape intermédiaire (vidange, arrêt, station, client final supplémentaire) ou clôture une mission multi-étapes flotte (FleetAssignmentHistory) avec synchro camion/chauffeur/remorque.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'create | start | add_leg | complete' },
            missionId: { type: 'STRING' }, historyId: { type: 'STRING' },
            truckName: { type: 'STRING' }, driverName: { type: 'STRING' }, driverId: { type: 'STRING' }, trailerPlate: { type: 'STRING' },
            origin: { type: 'STRING' }, destination: { type: 'STRING' }, clientName: { type: 'STRING' }, finalClientName: { type: 'STRING' },
            legType: { type: 'STRING', description: 'Pour add_leg: vidange | maintenance | stop | fuel | delivery | loading' },
            legZoneName: { type: 'STRING', description: 'Lieu de l\'étape à ajouter' },
            legs: { type: 'ARRAY', items: { type: 'OBJECT', properties: { type: { type: 'STRING' }, zoneName: { type: 'STRING' }, clientName: { type: 'STRING' }, finalClientName: { type: 'STRING' }, note: { type: 'STRING' } } } },
            cargo: { type: 'STRING' }, orderRef: { type: 'STRING' }, startOdometer: { type: 'NUMBER' }, endOdometer: { type: 'NUMBER' }, notes: { type: 'STRING' }
          },
          required: ['action']
        }
      },
      {
        name: 'propose_manage_clients_and_zones',
        description: 'Crée, met à jour ou corrèle des Clients parents, Clients Finaux (sous-clients) et leurs Zones GPS géofencées (avec coordonnées exactes ou auto-géocodage IA pour combler les manques, et rôle loading/delivery pour le suivi auto-mission GPS).',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'upsert_client | upsert_final_client | link_zone | geocode_gaps | list' },
            clientName: { type: 'STRING' }, finalClientName: { type: 'STRING' }, siteName: { type: 'STRING' },
            lat: { type: 'NUMBER' }, lng: { type: 'NUMBER' }, coords: { type: 'STRING', description: 'Ex: "34.833, 5.702"' },
            radius: { type: 'NUMBER' }, role: { type: 'STRING', description: 'loading | delivery' },
            wilaya: { type: 'STRING' }, address: { type: 'STRING' }, phone: { type: 'STRING' }, color: { type: 'STRING' },
            autoGeocode: { type: 'BOOLEAN' }, search: { type: 'STRING' },
            entries: { type: 'ARRAY', items: { type: 'OBJECT', properties: { clientName: { type: 'STRING' }, finalClientName: { type: 'STRING' }, siteName: { type: 'STRING' }, lat: { type: 'NUMBER' }, lng: { type: 'NUMBER' }, coords: { type: 'STRING' }, radius: { type: 'NUMBER' }, role: { type: 'STRING' }, wilaya: { type: 'STRING' }, address: { type: 'STRING' }, phone: { type: 'STRING' } } } }
          },
          required: ['action']
        }
      },
      {
        name: 'get_operational_datasets',
        description: 'Interroge les datasets opérationnels complémentaires : découchages (Decouchage), rapports de transport (TransportReportEntry), disponibilité globale flotte (availability), bons atelier (atelier_bons) et catalogue atelier (atelier_catalog).',
        parameters: {
          type: 'OBJECT',
          properties: {
            dataset: { type: 'STRING', description: 'decouchages | transport_reports | availability | atelier_bons | atelier_catalog' },
            days: { type: 'NUMBER' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            status: { type: 'STRING' },
            limit: { type: 'NUMBER' }
          },
          required: ['dataset']
        }
      },
      {
        name: 'propose_bulk_fleet_update',
        description: 'Prévisualise une mise à jour en masse conversationnelle de plusieurs chauffeurs (situations/affectations) ou plusieurs camions (situations/métadonnées) avec confirmation explicite requise.',
        parameters: {
          type: 'OBJECT',
          properties: {
            targetType: { type: 'STRING', description: 'drivers | trucks' },
            updates: { type: 'ARRAY', items: { type: 'OBJECT', properties: { driverName: { type: 'STRING' }, driverId: { type: 'STRING' }, truckName: { type: 'STRING' }, situation: { type: 'STRING' }, assignedTruckName: { type: 'STRING' }, phone: { type: 'STRING' }, notes: { type: 'STRING' }, reason: { type: 'STRING' } } } },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            driverNames: { type: 'ARRAY', items: { type: 'STRING' } },
            defaultSituation: { type: 'STRING' },
            applyToAll: { type: 'BOOLEAN' },
            notes: { type: 'STRING' },
            reason: { type: 'STRING' }
          },
          required: ['targetType']
        }
      },
      {
        name: 'manage_recurring_rules',
        description: 'Gère les règles récurrentes prédictives (Pneus 70k km, Plaquettes 45k km, Graissage 15j, Filtre Gasoil 10k L, Visites Zone/Site ex: Guedila, Excès vitesse, Heures d\'arrêt, Nb pannes, Missions, Papiers), enregistre un remplacement avec analyse automatique Théorique vs Réel (usure prématurée / retard / normal), et génère le rapport d\'anomalies.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'status | create_rule | update_rule | delete_rule | log_action | anomalies_report' },
            ruleId: { type: 'STRING' },
            name: { type: 'STRING', description: 'Nom de la règle (ex: Changement Pneus, Visites Guedila, Graissage Châssis)' },
            category: { type: 'STRING', description: 'maintenance | transport | zones | papers | fuel | all' },
            triggerType: { type: 'STRING', description: 'km | days | fuel_liters | refill_count | missions | zone_visits | speed_violations | idle_hours | maint_count' },
            targetZoneName: { type: 'STRING', description: 'Nom de la zone/site cible pour triggerType=zone_visits (ex: Guedila, SITE DED BISKRA)' },
            intervalValue: { type: 'NUMBER', description: 'Seuil théorique (ex: 70000 km, 15 jours, 10000 L, 10 visites)' },
            warnBefore: { type: 'NUMBER' },
            scope: { type: 'STRING', description: 'all | specific' },
            truckNames: { type: 'ARRAY', items: { type: 'STRING' } },
            truckName: { type: 'STRING', description: 'Nom du camion pour log_action ou filtre' },
            actualMetricValue: { type: 'NUMBER', description: 'Kilométrage ou compteur actuel lors du changement' },
            actualDelta: { type: 'NUMBER', description: 'Delta réel parcouru/consommé depuis le précédent changement (optionnel)' },
            notificationChannels: { type: 'ARRAY', items: { type: 'STRING' }, description: 'app | email | ai | anomaly' },
            cost: { type: 'NUMBER' },
            note: { type: 'STRING' },
            date: { type: 'STRING' },
            earlyTolerancePct: { type: 'NUMBER' },
            lateTolerancePct: { type: 'NUMBER' },
            enabled: { type: 'BOOLEAN' }
          },
          required: ['action']
        }
      },
      {
        name: 'get_driver_and_truck_kpi_report',
        description: 'Calcule le rapport KPI séparé par Chauffeur (nb de fois & jours en repos, maladie, congé, mission, dispo, récup, camions conduits, rotations, % disponibilité) ET par Camion (nb de fois & jours en mission, maintenance, panne, dispo, chauffeurs ayant conduit ce camion, gasoil L/DA, coût maintenance, anomalies récurrentes, % uptime), avec export Excel optionnel.',
        parameters: {
          type: 'OBJECT',
          properties: {
            scope: { type: 'STRING', description: 'both | drivers | trucks' },
            days: { type: 'STRING', description: '30 | 90 | 365 | all' },
            driverName: { type: 'STRING' },
            truckName: { type: 'STRING' },
            exportExcel: { type: 'BOOLEAN' }
          }
        }
      }
    ]
  }];

  async function executeTool(name, args, fleet, collector) {
    args = args || {};
    const argStr = JSON.stringify(args);
    if (/(appAccessPassword|masterUnlockPassword|transportPassword|gestionnairePassword|geminiApiKey|geminiApiKeys|AccessCode)/i.test(argStr) ||
      (/^(run_fleet_analytics_query|run_cross_collection_analytics)$/i.test(name) && /^(settings|access_codes|audit|safety_backups)$/i.test(String(args.dataset || args.collection || '')))) {
      return { refused: true, error: "I simply can't access or modify protected passwords, API keys, or superuser settings — ask my dev abderrahime (CHIKHAOUI ABDERRAHIME)." };
    }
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
      collector.steps.push('👷 Chauffeurs, Remorques & Historique');
      const q = normStr(args.search || '');
      const [drivers, trailers, hist] = await Promise.all([
        Driver ? Driver.find({}).limit(200).lean() : [],
        Trailer ? Trailer.find({}).limit(200).lean() : [],
        FleetAssignmentHistory ? FleetAssignmentHistory.find({}).sort({ timestamp: -1 }).limit(150).lean() : []
      ]);
      const dList = q ? drivers.filter((d) => normStr(`${d.name} ${d.phone} ${d.assignedTruckName || ''} ${d.situation || ''}`).includes(q)) : drivers;
      const tList = q ? trailers.filter((t) => normStr(`${t.trailerId || t.code} ${t.immatriculation} ${t.type} ${t.attachedTruckName || t.assignedTruckName || ''} ${t.status || ''}`).includes(q)) : trailers;
      const hList = q ? hist.filter((h) => normStr(`${h.driverName || ''} ${h.truckName || ''} ${h.trailerPlate || ''} ${h.eventType || ''} ${h.notes || ''}`).includes(q)) : hist;
      return {
        driversCount: dList.length,
        drivers: dList.slice(0, 40).map((d) => ({ driverId: d.driverId, name: d.name, phone: d.phone, truck: d.assignedTruckName || '', situation: d.situation || 'disponible', notes: d.notes || '' })),
        trailersCount: tList.length,
        trailers: tList.slice(0, 30).map((t) => ({ trailerId: t.trailerId, immat: t.immatriculation, type: t.type, truck: t.attachedTruckName || '', status: t.status || '' })),
        recentHistoryCount: hList.length,
        recentHistory: hList.slice(0, 20).map((h) => ({ date: h.timestamp, type: h.eventType, driver: h.driverName || '', truck: h.truckName || '', trailer: h.trailerPlate || '', notes: h.notes || '', by: h.performedBy || '' }))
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
      return await actionsEngine.proposeVidangeDeclaration(fleet, args, collector);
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
      return await actionsEngine.proposeManualRefuel(fleet, args, collector);
    }

    if (name === 'propose_truck_status') {
      return await actionsEngine.proposeTruckStatus(fleet, args, collector);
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
    if (name === 'propose_update_driver') {
      return await actionsEngine.proposeUpdateDriver(fleet, args, collector);
    }
    if (name === 'propose_update_trailer') {
      return await actionsEngine.proposeUpdateTrailer(fleet, args, collector);
    }
    if (name === 'propose_upsert_document') {
      return await actionsEngine.proposeUpsertDocument(fleet, args, collector);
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
      return fleetCompanion ? await fleetCompanion.reportRoadHazard(args, collector.actorName || 'Utilisateur') : { error: 'Module indisponible' };
    }
    if (name === 'get_road_hazards_and_weather') {
      collector.steps.push('🌦️ Radar routes coupées & météo');
      return fleetCompanion ? await fleetCompanion.getRoadHazardsAndWeather(fleet) : { activeHazardsCount: 0, hazards: [] };
    }

    if (name === 'configure_user_notifications') {
      const patch = {};
      if (args.language && /^(ar|fr|en)$/i.test(String(args.language).trim())) patch.language = String(args.language).trim().toLowerCase();
      if (args.tone && /^(serious|executive|fun)$/i.test(String(args.tone).trim())) patch.tone = String(args.tone).trim().toLowerCase();
      if (args.resetBehavior === true) patch.resetBehavior = true;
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
      collector.steps.push(patch.language ? `🌍 Langue notifications → ${patch.language.toUpperCase()}` : '🔔 Préférences & intérêts mis à jour');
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

    if (name === 'get_fleet_history') {
      collector.steps.push('📜 Historique mouvements & situations flotte');
      if (!FleetAssignmentHistory) return { count: 0, records: [] };
      const days = Math.max(1, Math.min(3650, Number(args.days) || 90));
      const lim = Math.max(1, Math.min(100, Number(args.limit) || 40));
      const query = { timestamp: { $gte: new Date(Date.now() - days * 86400000) } };
      if (args.eventType) query.eventType = String(args.eventType).trim();
      if (args.driverId) query.driverId = String(args.driverId).trim();
      if (args.truckDeviceId) query.$or = [{ truckDeviceId: String(args.truckDeviceId) }, { fromTruckDeviceId: String(args.truckDeviceId) }, { toTruckDeviceId: String(args.truckDeviceId) }];
      let docs = await FleetAssignmentHistory.find(query).sort({ timestamp: -1 }).limit(300).lean();
      if (args.driverName) {
        const dq = normStr(args.driverName);
        docs = docs.filter((h) => normStr(h.driverName).includes(dq) || normStr(h.notes).includes(dq));
      }
      if (args.truckName) {
        const tHits = filterTrucksByNames(fleet, [args.truckName]);
        const devIds = new Set(tHits.map((t) => String(t.deviceId)));
        const tq = normStr(args.truckName);
        docs = docs.filter((h) => devIds.has(String(h.truckDeviceId || '')) || devIds.has(String(h.fromTruckDeviceId || '')) || devIds.has(String(h.toTruckDeviceId || '')) || normStr(`${h.truckName || ''} ${h.fromTruckName || ''} ${h.toTruckName || ''} ${h.notes || ''}`).includes(tq));
      }
      if (args.trailerId) {
        const trq = normStr(args.trailerId);
        docs = docs.filter((h) => normStr(`${h.trailerId || ''} ${h.trailerPlate || ''}`).includes(trq));
      }
      return {
        count: docs.length,
        records: docs.slice(0, lim).map((h) => ({
          historyId: h.historyId, timestamp: h.timestamp, eventType: h.eventType, entityType: h.entityType || 'driver',
          driverId: h.driverId || '', driverName: h.driverName || '',
          truckDeviceId: h.truckDeviceId || '', truckName: h.truckName || '',
          fromTruckName: h.fromTruckName || '', toTruckName: h.toTruckName || '',
          previousSituation: h.previousSituation || '', newSituation: h.newSituation || '',
          trailerPlate: h.trailerPlate || '', origin: h.origin || '', destination: h.destination || '',
          status: h.status || '', notes: h.notes || '', performedBy: h.performedBy || ''
        }))
      };
    }

    if (name === 'manage_maintenance_and_orders') {
      return await actionsEngine.proposeManageMaintenanceAndOrders(fleet, args, collector);
    }
    if (name === 'manage_fleet_missions') {
      return await actionsEngine.proposeManageFleetMission(fleet, args, collector);
    }
    if (name === 'propose_manage_clients_and_zones') {
      return await actionsEngine.proposeManageClientsAndZones(fleet, args, collector);
    }
    if (name === 'propose_bulk_fleet_update') {
      return await actionsEngine.proposeBulkFleetUpdate(fleet, args, collector);
    }
    if (name === 'get_operational_datasets') {
      const ds = String(args.dataset || 'availability').toLowerCase();
      const days = Math.max(1, Math.min(365, Number(args.days) || 30));
      const lim = Math.max(1, Math.min(100, Number(args.limit) || 40));
      const since = new Date(Date.now() - days * 86400000);
      collector.steps.push(`📂 Dataset opérationnel (${ds})`);
      if (ds === 'decouchages') {
        if (!Decouchage) return { count: 0, records: [] };
        let docs = await Decouchage.find({ snapshotTime: { $gte: since } }).sort({ snapshotTime: -1 }).limit(300).lean();
        if (Array.isArray(args.truckNames) && args.truckNames.length) {
          docs = docs.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))));
        }
        return { dataset: ds, count: docs.length, records: docs.slice(0, lim) };
      }
      if (ds === 'transport_reports') {
        if (!TransportReportEntry) return { count: 0, records: [] };
        let docs = await TransportReportEntry.find({ createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(300).lean();
        if (Array.isArray(args.truckNames) && args.truckNames.length) {
          docs = docs.filter((d) => args.truckNames.some((n) => normStr(d.truckName).includes(normStr(n))));
        }
        if (args.status) docs = docs.filter((d) => normStr(d.status) === normStr(args.status));
        return { dataset: ds, count: docs.length, records: docs.slice(0, lim) };
      }
      if (ds === 'atelier_bons') {
        const BonM = AtelierBon || mongoose.models.AtelierBon;
        if (!BonM) return { count: 0, records: [] };
        let docs = await BonM.find({}).sort({ openedAt: -1 }).limit(200).lean();
        if (Array.isArray(args.truckNames) && args.truckNames.length) {
          docs = docs.filter((b) => args.truckNames.some((n) => normStr(b.vehicle && b.vehicle.name).includes(normStr(n))));
        }
        if (args.status) docs = docs.filter((b) => normStr(b.status) === normStr(args.status));
        return { dataset: ds, count: docs.length, records: docs.slice(0, lim) };
      }
      if (ds === 'atelier_catalog') {
        const CatM = mongoose.models.AtelierCatalog;
        if (!CatM) return { count: 0, records: [] };
        const docs = await CatM.find({ active: true }).sort({ usageCount: -1 }).limit(lim).lean();
        return { dataset: ds, count: docs.length, records: docs };
      }
      // Default: fleet availability snapshot
      const [drivers, trailers, activeMissions] = await Promise.all([
        Driver ? Driver.find({}).lean() : [],
        Trailer ? Trailer.find({}).lean() : [],
        FleetAssignmentHistory ? FleetAssignmentHistory.find({ status: 'active', eventType: 'mission_start' }).sort({ timestamp: -1 }).limit(50).lean() : []
      ]);
      const bySit = (arr, field) => arr.reduce((acc, x) => { const k = (x && x[field]) || 'disponible'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
      return {
        dataset: 'availability',
        trucksTotal: fleet.length,
        trucksBySituation: bySit(fleet, 'situation'),
        driversTotal: drivers.length,
        driversBySituation: bySit(drivers, 'situation'),
        trailersTotal: trailers.length,
        trailersByStatus: bySit(trailers, 'status'),
        activeMissionsCount: activeMissions.length,
        activeMissions: activeMissions.slice(0, 20)
      };
    }
    if (name === 'manage_recurring_rules') {
      collector.steps.push(`🔁 Règles récurrentes (${args.action || 'status'})`);
      const act = String(args.action || 'status').toLowerCase();
      const engDeps = { Truck, Driver, Trailer, Maintenance, Refuel, SpeedViolation, ZoneEvent, FleetAssignmentHistory, auditSafety, getSettings };
      if (act === 'create_rule') {
        const RuleM = recurringEngine.RecurringRule;
        const ruleId = args.ruleId || `RULE_${Date.now().toString(36).toUpperCase()}`;
        const scope = (args.scope === 'specific' || (Array.isArray(args.truckNames) && args.truckNames.length)) ? 'specific' : 'all';
        const matched = scope === 'specific' ? filterTrucksByNames(fleet, args.truckNames || []) : [];
        const trig = args.triggerType || 'km';
        const doc = await RuleM.create({
          ruleId, name: String(args.name || 'Nouvelle règle récurrente').trim(),
          category: args.category || (trig === 'zone_visits' ? 'zones' : 'maintenance'),
          triggerType: trig, targetZoneName: String(args.targetZoneName || '').trim(),
          intervalValue: Number(args.intervalValue) || 10000,
          warnBefore: Number(args.warnBefore) || Math.round((Number(args.intervalValue) || 10000) * 0.1),
          scope, truckDeviceIds: matched.map((t) => String(t.id)),
          truckNames: matched.map((t) => t.name).concat(Array.isArray(args.truckNames) ? args.truckNames : []).filter((v, i, a) => a.indexOf(v) === i),
          earlyTolerancePct: Number(args.earlyTolerancePct ?? 20), lateTolerancePct: Number(args.lateTolerancePct ?? 10),
          notificationChannels: Array.isArray(args.notificationChannels) ? args.notificationChannels : ['app', 'ai', 'anomaly'],
          enabled: args.enabled !== false, notes: String(args.note || ''), createdBy: 'Douroub AI'
        });
        return { applied: true, action: 'create_rule', rule: doc.toObject ? doc.toObject() : doc };
      }
      if (act === 'update_rule' && (args.ruleId || args.name)) {
        const RuleM = recurringEngine.RecurringRule;
        const q = args.ruleId ? { ruleId: args.ruleId } : { name: new RegExp(String(args.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') };
        const upd = {};
        ['name', 'category', 'triggerType', 'targetZoneName', 'scope', 'notes'].forEach((k) => { if (args[k] !== undefined) upd[k] = args[k]; });
        ['intervalValue', 'warnBefore', 'earlyTolerancePct', 'lateTolerancePct'].forEach((k) => { if (args[k] !== undefined) upd[k] = Number(args[k]); });
        if (Array.isArray(args.notificationChannels)) upd.notificationChannels = args.notificationChannels;
        if (args.enabled !== undefined) upd.enabled = !!args.enabled;
        const rule = await RuleM.findOneAndUpdate(q, { $set: upd }, { new: true }).lean();
        return rule ? { applied: true, action: 'update_rule', rule } : { error: 'Règle introuvable' };
      }
      if (act === 'delete_rule' && (args.ruleId || args.name)) {
        const RuleM = recurringEngine.RecurringRule;
        const q = args.ruleId ? { ruleId: args.ruleId } : { name: new RegExp(String(args.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') };
        const ex = await RuleM.findOne(q).lean();
        if (!ex) return { error: 'Règle introuvable' };
        if (auditSafety) await auditSafety.recordSafetyBackup({ modelName: 'RecurringRule', docId: ex._id, action: 'delete', previousDoc: ex, summary: `IA suppression règle ${ex.name}`, performedBy: 'Douroub AI' });
        await RuleM.deleteOne({ _id: ex._id });
        return { applied: true, action: 'delete_rule', deletedRuleId: ex.ruleId, name: ex.name };
      }
      if (act === 'log_action') {
        const target = args.truckName ? filterTrucksByNames(fleet, [args.truckName])[0] : null;
        const res = await recurringEngine.logRecurringAction(engDeps, {
          ruleId: args.ruleId, ruleName: args.name,
          deviceId: target ? String(target.id) : undefined, truckName: target ? target.name : args.truckName,
          actualMetricValue: args.actualMetricValue, actualDelta: args.actualDelta,
          cost: args.cost, note: args.note, date: args.date
        }, 'Douroub AI');
        return { applied: true, action: 'log_action', ...res };
      }
      const target = args.truckName ? filterTrucksByNames(fleet, [args.truckName])[0] : null;
      const st = await recurringEngine.evaluateRecurringRules(engDeps, { category: args.category || 'all', ruleId: args.ruleId || '', deviceId: target ? String(target.id) : '' });
      if (act === 'anomalies_report') return { kpi: st.kpi, anomalies: st.anomalies.slice(0, 60), totalAnomalies: st.anomalies.length };
      return { kpi: st.kpi, rules: st.rules, dueAlerts: st.dueAlerts.slice(0, 50), recentAnomalies: st.anomalies.slice(0, 20) };
    }
    if (name === 'get_driver_and_truck_kpi_report') {
      collector.steps.push(`📊 KPI Séparés Chauffeurs & Camions (${args.days || 90}j)`);
      const engDeps = { Truck, Driver, Trailer, Maintenance, Refuel, SpeedViolation, ZoneEvent, FleetAssignmentHistory };
      const kpiData = await recurringEngine.computeDriverAndTruckKPIs(engDeps, {
        days: args.days || '90', driverName: args.driverName || '', truckName: args.truckName || ''
      });
      const scope = String(args.scope || 'both').toLowerCase();
      if (args.exportExcel) {
        const wb = new ExcelJS.Workbook();
        if (scope !== 'trucks') {
          const wsD = wb.addWorksheet('KPI Chauffeurs');
          wsD.columns = [
            { header: 'Chauffeur', key: 'name', width: 22 }, { header: 'Situation Actuelle', key: 'cur', width: 16 },
            { header: 'Camion Actuel', key: 'truck', width: 14 }, { header: 'Dispo %', key: 'avail', width: 10 },
            { header: 'Missions (x / j)', key: 'miss', width: 16 }, { header: 'Repos (x / j)', key: 'repos', width: 14 },
            { header: 'Maladie (x / j)', key: 'mal', width: 15 }, { header: 'Congé (x / j)', key: 'cong', width: 14 },
            { header: 'Récup (x / j)', key: 'rec', width: 14 }, { header: 'Camions Conduits', key: 'trucks', width: 22 },
            { header: 'Rotations', key: 'swaps', width: 11 }, { header: 'Excès Vitesse', key: 'spd', width: 13 }
          ];
          kpiData.drivers.forEach((d) => wsD.addRow({
            name: d.name, cur: d.currentSituation, truck: d.assignedTruckName || '—', avail: `${d.availabilityPct}%`,
            miss: `${d.situations.mission.count}x / ${d.situations.mission.days}j`, repos: `${d.situations.repos.count}x / ${d.situations.repos.days}j`,
            mal: `${d.situations.maladie.count}x / ${d.situations.maladie.days}j`, cong: `${d.situations.conge.count}x / ${d.situations.conge.days}j`,
            rec: `${d.situations.recup.count}x / ${d.situations.recup.days}j`, trucks: d.trucksDriven.join(', ') || '—',
            swaps: d.truckSwapsCount, spd: d.speedViolations
          }));
        }
        if (scope !== 'drivers') {
          const wsT = wb.addWorksheet('KPI Camions');
          wsT.columns = [
            { header: 'Camion', key: 'name', width: 14 }, { header: 'Châssis', key: 'ch', width: 20 },
            { header: 'Chauffeur Actuel', key: 'drv', width: 20 }, { header: 'Uptime %', key: 'up', width: 10 },
            { header: 'Missions (x / j)', key: 'miss', width: 16 }, { header: 'Maint (x / j)', key: 'mnt', width: 14 },
            { header: 'Panne (x / j)', key: 'pan', width: 14 }, { header: 'Chauffeurs Rotat.', key: 'rot', width: 24 },
            { header: 'Gasoil (L)', key: 'fuel', width: 12 }, { header: 'Coût Maint (DA)', key: 'cost', width: 16 },
            { header: 'Anomalies Récurr.', key: 'anom', width: 16 }
          ];
          kpiData.trucks.forEach((t) => wsT.addRow({
            name: t.truckName, ch: t.chassisNumber || '—', drv: t.currentDriver || '—', up: `${t.uptimePct}%`,
            miss: `${t.situations.mission.count}x / ${t.situations.mission.days}j`, mnt: `${t.situations.maintenance.count}x / ${t.situations.maintenance.days}j`,
            pan: `${t.situations.panne.count}x / ${t.situations.panne.days}j`, rot: t.driversRotated.join(', ') || '—',
            fuel: t.fuelLiters, cost: t.maintenanceCostDA, anom: `${t.recurringAnomaliesCount} (${t.earlyAnomalies} tôt / ${t.lateAnomalies} tard)`
          }));
        }
        const buf = await wb.xlsx.writeBuffer();
        const saved = storeDownload(Buffer.from(buf), `KPI_Chauffeurs_Camions_${kpiData.summary.periodDays}j_${new Date().toISOString().slice(0, 10)}.xlsx`);
        collector.downloads.push(saved);
        return { summary: kpiData.summary, zoneVisitsSummary: (kpiData.zoneVisitsSummary || []).slice(0, 30), drivers: scope === 'trucks' ? [] : kpiData.drivers.slice(0, 40), trucks: scope === 'drivers' ? [] : kpiData.trucks.slice(0, 40), excelDownload: saved };
      }
      return { summary: kpiData.summary, zoneVisitsSummary: (kpiData.zoneVisitsSummary || []).slice(0, 30), drivers: scope === 'trucks' ? [] : kpiData.drivers.slice(0, 45), trucks: scope === 'drivers' ? [] : kpiData.trucks.slice(0, 45) };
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

  const ARABIC_NAMES_MAP = {
    abderrahime: 'عبدالرحيم', abderrahim: 'عبدالرحيم', abderahim: 'عبدالرحيم', abderahime: 'عبدالرحيم',
    abdou: 'عبدو', abdelkader: 'عبدالقادر', abdelkrim: 'عبدالكريم', abdelhak: 'عبدالحق', abdelrahman: 'عبدالرحمن',
    abdelaziz: 'عبدالعزيز', abdallah: 'عبدالله', abdelmalek: 'عبدالمالك', abdelwahab: 'عبدالوهاب', abdelghani: 'عبدالغني',
    mohamed: 'محمد', mohammed: 'محمد', ahmed: 'أحمد', ali: 'علي', karim: 'كريم', amine: 'أمين', yacine: 'ياسين',
    youssef: 'يوسف', youcef: 'يوسف', walid: 'وليد', sofiane: 'سفيان', billal: 'بلال', bilal: 'بلال', hamza: 'حمزة',
    rachid: 'رشيد', mourad: 'مراد', farid: 'فريد', nabil: 'نبيل', samir: 'سمير', salim: 'سليم', kamel: 'كمال',
    hakim: 'حكيم', redouane: 'رضوان', imad: 'عماد', adel: 'عادل', hichem: 'هشام', tarek: 'طارق', omar: 'عمر',
    khaled: 'خالد', djamel: 'جمال', jamel: 'جمال', hocine: 'حسين', salah: 'صالح', mustapha: 'مصطفى',
    noureddine: 'نورالدين', lotfi: 'لطفي', fouad: 'فؤاد', tahar: 'طاهر', boualem: 'بوعلام', fethi: 'فتحي',
    mehdi: 'مهدي', anis: 'أنيس', rami: 'رامي', sami: 'سامي', ismail: 'إسماعيل', ibrahim: 'إبراهيم', zakaria: 'زكرياء',
    aymen: 'أيمن', ayoub: 'أيوب', younes: 'يونس', idris: 'إدريس', yazid: 'يزيد', slimane: 'سليمان', mokhtar: 'مختار',
    said: 'سعيد', faycal: 'فيصل', chawki: 'شوقي', rabah: 'رابح', aziz: 'عزيز', nassim: 'نسيم', wassila: 'وسيلة',
    amina: 'أمينة', sarah: 'سارة', meriem: 'مريم', imane: 'إيمان', yasmine: 'ياسمين', fatima: 'فاطمة', nadia: 'نادية',
    chikhaoui: 'شيخاوي', admin: 'المدير', directeur: 'المدير', transport: 'النقل', maintenance: 'الصيانة'
  };

  function transliterateNameToArabic(rawName) {
    const clean = String(rawName || '').trim();
    if (!clean) return '';
    if (/[\u0600-\u06FF]/.test(clean)) return clean;
    const words = clean.split(/[\s._-]+/).filter(Boolean);
    const firstKey = words[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (ARABIC_NAMES_MAP[firstKey]) return ARABIC_NAMES_MAP[firstKey];
    let s = firstKey;
    const rules = [
      [/^abdel/, 'عبدال'], [/^abder/, 'عبدالر'], [/ch|sh/g, 'ش'], [/kh/g, 'خ'], [/gh/g, 'غ'], [/dh/g, 'ذ'],
      [/th/g, 'ث'], [/ou/g, 'و'], [/ph/g, 'ف'], [/dj/g, 'ج'], [/ee|ei|iy/g, 'ي'],
      [/a/g, 'ا'], [/b/g, 'ب'], [/c/g, 'ك'], [/d/g, 'د'], [/e/g, ''], [/f/g, 'ف'], [/g/g, 'ق'], [/h/g, 'ه'],
      [/i/g, 'ي'], [/j/g, 'ج'], [/k/g, 'ك'], [/l/g, 'ل'], [/m/g, 'م'], [/n/g, 'ن'], [/o/g, 'و'], [/p/g, 'ب'],
      [/q/g, 'ق'], [/r/g, 'ر'], [/s/g, 'س'], [/t/g, 'ت'], [/u/g, 'و'], [/v/g, 'ف'], [/w/g, 'و'], [/x/g, 'كس'],
      [/y/g, 'ي'], [/z/g, 'ز']
    ];
    rules.forEach(([rx, rep]) => { s = s.replace(rx, rep); });
    return s || clean;
  }

  // ── SUPER-ORCHESTRATOR: Gemini 4 (Helium/Hydrogen) + Gemini 3.x HIGH Reasoning Matrix Rotation ──
  const PRO_MODELS = ['gemini-4-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash'];
  const FLASH_MODELS = ['gemini-3-flash-preview', 'gemini-4-helium', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  const SMART_MODELS = ['gemini-4-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  const BASIC_MODELS = ['gemma-4-31b-it', 'gemma-4-26b-a4b-it'];
  let rrCursor = 0;
  const modelKeyCooldowns = new Map(); // `${key}::${model}` -> { until, strikes, reason }
  const retiredModels = new Map(); // model -> until (skip 404 retired models without penalizing keys)
  const invalidKeySet = new Set();
  let lastActiveTier = 'smart';
  let lastTierReason = '';

  function isModelKeyReady(key, mdl, now) {
    if (invalidKeySet.has(key)) return false;
    const ret = retiredModels.get(mdl);
    if (ret && ret > now) return false;
    const cd = modelKeyCooldowns.get(`${key}::${mdl}`);
    return !(cd && cd.until > now);
  }

  function hasAnyModelReadyForKey(key, models, now) {
    return models.some((m) => isModelKeyReady(key, m, now));
  }

  function minCooldownSecForKey(key, models, now) {
    let minMs = Infinity;
    models.forEach((m) => {
      const cd = modelKeyCooldowns.get(`${key}::${m}`);
      if (cd && cd.until > now) minMs = Math.min(minMs, cd.until - now);
    });
    return Number.isFinite(minMs) ? Math.ceil(minMs / 1000) : 0;
  }

  function shouldUseProPlanner(message, hasFiles, hasRawTable, forcePro) {
    if (forcePro === true) return true;
    if (hasFiles || hasRawTable) return true;
    const m = String(message || '');
    if (m.length > 180) return true;
    return /(excel|xlsx|csv|tableau|table|reconstru|tous les camions|toute la flotte|compar|anomal|forensi|roi|tco|audit|rapport complet|planifi|multi.?etap|optimis|propos|simulat|kpi|statistique|analyse approfondie|كل الشاحنات|تقرير شامل|احصائيات|قارن|مقارنة|جدول)/i.test(m);
  }

  function selectRelevantTools(message, hasFiles, hasRawTable) {
    const allDecls = (GEMINI_TOOLS[0] && GEMINI_TOOLS[0].functionDeclarations) || [];
    const m = normStr(message || '');
    const picked = new Set(['get_fleet_overview', 'find_trucks', 'navigate_app', 'get_morning_briefing']);
    const add = (names) => names.forEach((n) => picked.add(n));
    if (hasFiles || hasRawTable || /excel|xlsx|csv|fichier|table|dispo|import|zip|ocr|scan|pdf|photo|جدول|ملف/.test(m)) {
      add(['propose_bulk_excel_apply', 'propose_ocr_records_apply', 'propose_bulk_fleet_update', 'propose_bulk_documents_action', 'propose_manage_clients_and_zones', 'generate_excel_report']);
    }
    if (/chauffeur|driver|remorq|trailer|affect|deplac|malad|repos|conge|disponib|situation|statut|chassi|immat|naftal|سائق|شوفور|مقطورة|وضعية|عطل|مرض|راحة/.test(m)) {
      add(['get_drivers_and_trailers', 'propose_update_driver', 'propose_update_trailer', 'propose_update_truck', 'propose_truck_status', 'propose_bulk_fleet_update', 'get_driver_and_truck_kpi_report', 'get_operational_datasets']);
    }
    if (/vidang|maint|pneu|frein|plaquet|graiss|atelier|repar|panne|recurr|regle|anomal|piece|modal|bon|فيدونج|صيانة|عطل|ورشة|بنو|اطار/.test(m)) {
      add(['get_vidange_status', 'get_maintenance_records', 'get_dynamic_maintenance_history', 'get_repair_orders', 'manage_maintenance_and_orders', 'propose_add_maintenance_record', 'propose_vidange_declaration', 'open_dynamic_maintenance_modal', 'manage_recurring_rules', 'predictive_maintenance_and_fleet_health']);
    }
    if (/gasoil|carbur|plein|station|litr|conso|fuel|drain|vol|chute|مازوت|وقود|محطة|لتر/.test(m)) {
      add(['get_refuel_stats', 'query_refuels_by_location', 'fuel_forensics_and_station_auditor', 'scan_fuel_drains', 'propose_manual_refuel', 'calculate_trip_fuel']);
    }
    if (/carte|map|trajet|route|gps|histor|parcours|biskra|oran|alger|batna|guedila|wilaya|zone|client|mission|livrais|visite|خريطة|مسار|تاريخ|موقع|وين|عميل|مهمة|زيارة/.test(m)) {
      add(['get_truck_history_and_draw_map', 'calculate_trip_fuel', 'analyze_region_visits', 'get_zone_events', 'manage_fleet_missions', 'propose_manage_clients_and_zones', 'recommend_best_truck_for_mission', 'smart_dispatch_and_route_optimizer', 'get_road_hazards_and_weather', 'report_road_hazard']);
    }
    if (/papier|doc|assur|control|tech|expir|carte grise|وثائق|تأمين|مراقبة/.test(m)) {
      add(['get_vehicle_documents', 'propose_upsert_document', 'propose_bulk_documents_action']);
    }
    if (/kpi|rapport|report|cout|tco|roi|compar|excel|pdf|mail|email|surveill|vitesse|notif|alerte|lang|arab|darij|franc|engl|تقرير|مقارنة|سرعة|تنبيه|إشعار|اشعار|لغة|عربي|دارج|فرنسي|بريد|راقب/.test(m)) {
      add(['get_driver_and_truck_kpi_report', 'compare_trucks', 'get_fleet_cost_summary', 'fleet_financial_and_roi_calculator', 'run_cross_collection_analytics', 'run_fleet_analytics_query', 'generate_excel_report', 'generate_pdf_report', 'draft_official_company_document', 'propose_send_email_alert', 'create_watch_mission', 'manage_watch_missions', 'analyze_driver_behavior_and_safety', 'configure_user_notifications', 'get_speed_violations']);
    }
    if (/image|dessin|photo|internet|web|cherche|prix|meteo|صورة|ابحث/.test(m)) {
      add(['web_search', 'generate_image', 'universal_math_convert_and_scenario_simulator']);
    }
    if (picked.size <= 4) {
      add(['get_vidange_status', 'get_refuel_stats', 'get_drivers_and_trailers', 'get_zone_events', 'get_driver_and_truck_kpi_report', 'manage_recurring_rules', 'calculate_trip_fuel', 'generate_excel_report', 'web_search']);
    }
    const subset = allDecls.filter((d) => picked.has(d.name));
    return [{ functionDeclarations: subset.length ? subset : allDecls }];
  }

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
    let proHealthy = 0, smartHealthy = 0, basicHealthy = 0, cooldown = 0, invalid = 0;
    const keysDetail = pool.map((k) => {
      if (invalidKeySet.has(k.key)) {
        invalid++;
        return { label: k.label || 'Compte', status: 'invalid', tier: 'none', cooldownSec: 0, readyModels: 0, calls: k.totalCalls || 0, errors429: k.errors429 || 0 };
      }
      const proReady = hasAnyModelReadyForKey(k.key, PRO_MODELS, now);
      const smartReady = hasAnyModelReadyForKey(k.key, SMART_MODELS, now);
      const basicReady = hasAnyModelReadyForKey(k.key, BASIC_MODELS, now);
      const readyModels = SMART_MODELS.filter((m) => isModelKeyReady(k.key, m, now)).length;
      if (proReady) proHealthy++;
      if (smartReady) smartHealthy++;
      if (basicReady) basicHealthy++;
      let status = 'ready', tier = proReady ? 'pro' : 'smart', cooldownSec = 0;
      if (!smartReady && basicReady) {
        status = 'basic_only';
        tier = 'basic';
        cooldownSec = minCooldownSecForKey(k.key, SMART_MODELS, now);
      } else if (!smartReady && !basicReady) {
        cooldown++;
        status = 'cooldown';
        tier = 'none';
        cooldownSec = minCooldownSecForKey(k.key, [...SMART_MODELS, ...BASIC_MODELS], now);
      }
      return { label: k.label || 'Compte', status, tier, cooldownSec, readyModels, calls: k.totalCalls || 0, errors429: k.errors429 || 0 };
    });
    const primaryEngine = smartHealthy > 0 ? 'gemini' : (basicHealthy > 0 ? 'gemini_basic' : 'local');
    const activeTier = !pool.length ? 'local' : (proHealthy > 0 ? 'pro' : (smartHealthy > 0 ? 'smart' : (basicHealthy > 0 ? 'basic' : 'exhausted')));
    const quotaDegraded = pool.length > 0 && (activeTier === 'basic' || activeTier === 'exhausted' || lastActiveTier === 'basic');
    const dailyCapEst = Math.max(0, pool.length * 1100);
    const rpmCapEst = Math.max(0, pool.length * 30);
    const sObj = (getSettings && getSettings()) || {};
    return {
      primaryEngine,
      totalKeys: pool.length,
      healthyKeys: smartHealthy > 0 ? smartHealthy : basicHealthy,
      proHealthyKeys: proHealthy,
      smartHealthyKeys: smartHealthy,
      basicHealthyKeys: basicHealthy,
      activeModelMatrixCount: SMART_MODELS.length,
      openRouterConfigured: !!String(sObj.openRouterApiKey || '').trim(),
      orchestratorReady: proHealthy > 0 && smartHealthy > 0,
      cooldownKeys: cooldown,
      invalidKeys: invalid,
      activeTier,
      quotaDegraded,
      tierReason: quotaDegraded ? (lastTierReason || 'Quota Gemini 3/4 saturé sur tous les comptes — bascule sur Gemma 4.') : '',
      requestsToday: usageTracker.requestsToday,
      rpmLast60s: usageTracker.timestamps.length,
      rpmCapEst, dailyCapEst,
      remainingEst: Math.max(0, dailyCapEst - usageTracker.requestsToday),
      usagePct: dailyCapEst > 0 ? Math.min(100, Math.round((usageTracker.requestsToday / dailyCapEst) * 1000) / 10) : 0,
      lastLatencyMs: usageTracker.lastLatencyMs,
      keysDetail
    };
  }

  async function callOpenRouterCompat(sysText, userMsg, hist) {
    const sObj = (getSettings && getSettings()) || {};
    const orKey = String(sObj.openRouterApiKey || process.env.OPENROUTER_API_KEY || '').trim();
    if (!orKey) return null;
    const orModel = String(sObj.openRouterModel || 'deepseek/deepseek-chat-v3-0324:free').trim();
    const msgs = [{ role: 'system', content: sysText }];
    (Array.isArray(hist) ? hist.slice(-10) : []).forEach((h) => {
      if (h && h.text && !h.isWelcome) msgs.push({ role: h.role === 'model' ? 'assistant' : 'user', content: String(h.text).slice(0, 3000) });
    });
    msgs.push({ role: 'user', content: String(userMsg || '') });
    const r = await doFetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${orKey}`, 'HTTP-Referer': 'https://abdo-gps.onrender.com', 'X-Title': 'Douroub FleetOS' },
      body: JSON.stringify({ model: orModel, messages: msgs, temperature: 0.3, max_tokens: 2400 }),
      signal: AbortSignal.timeout(20000)
    });
    const j = await r.json().catch(() => ({}));
    const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!r.ok || !text) throw new Error((j && j.error && j.error.message) || `OpenRouter HTTP ${r.status}`);
    return { text: String(text).trim(), modelUsed: orModel };
  }

  function buildGeminiRequestBody(mdl, bodyObj) {
    const out = Object.assign({}, bodyObj);
    const gc = Object.assign({}, (bodyObj && bodyObj.generationConfig) || {});
    if (/^gemini-4/i.test(mdl)) {
      gc.thinkingConfig = { thinkingLevel: 'xhigh' };
      gc.maxOutputTokens = Math.max(Number(gc.maxOutputTokens || 0), 4096);
    } else if (/^gemini-3\.(8|7|6|5)|^gemini-3-flash/i.test(mdl)) {
      gc.thinkingConfig = { thinkingLevel: 'high' };
      gc.maxOutputTokens = Math.max(Number(gc.maxOutputTokens || 0), 4096);
    } else if (/^gemini-3\.1/i.test(mdl)) {
      gc.thinkingConfig = { thinkingLevel: 'medium' };
      gc.maxOutputTokens = Math.max(Number(gc.maxOutputTokens || 0), 3200);
    } else {
      delete gc.thinkingConfig;
    }
    out.generationConfig = gc;
    return out;
  }

  async function callGeminiWithRotation(preferredModel, autoFallback, bodyObj, stageHint) {
    const pool = getActiveKeyPool();
    if (!pool.length) throw new Error('Aucune clé Gemini configurée.');

    // Multi-Account × Multi-Model Matrix Rotation (Max Intelligence First: Gemini 4 Helium/Hydrogen HIGH -> Gemini 3.8/3/3.5 HIGH -> 3.5/3.1 Lite):
    const pref = String(preferredModel || '').trim();
    const isRetiredPref = /^(gemini-2\.5-(pro|flash)|gemini-2\.0-flash|gemini-4-argon)$/i.test(pref);
    const uniq = (arr) => Array.from(new Set(arr.filter(Boolean)));
    const proModels = uniq([!isRetiredPref && pref && /pro|4-|3\.(8|5|0)|3-flash/i.test(pref) ? pref : null, ...PRO_MODELS]);
    const flashModels = uniq([!isRetiredPref && pref && !/gemma/i.test(pref) ? pref : null, ...FLASH_MODELS]);

    const tierPlan = stageHint === 'pro'
      ? [
          { tier: 'pro', models: proModels, timeoutMs: 21000 },
          { tier: 'smart', models: flashModels, timeoutMs: 15000 },
          { tier: 'basic', models: BASIC_MODELS, timeoutMs: 11000 }
        ]
      : [
          { tier: 'smart', models: flashModels, timeoutMs: 18000 },
          { tier: 'basic', models: BASIC_MODELS, timeoutMs: 11000 }
        ];
    if (autoFallback === false && pref && !isRetiredPref) {
      const isBasic = /gemma/i.test(pref);
      const isPro = /pro|4-/i.test(pref);
      tierPlan.length = 0;
      tierPlan.push({ tier: isPro ? 'pro' : (isBasic ? 'basic' : 'smart'), models: [pref], timeoutMs: 16000 });
    }

    let lastErr = null, rotated = 0, smartQuotaHitAll = false;
    const now = Date.now();

    for (const stage of tierPlan) {
      let stage429s = 0, stageTried = 0;
      for (const mdl of stage.models) {
        const retUntil = retiredModels.get(mdl);
        if (retUntil && retUntil > now) continue;
        const n = pool.length;
        const startIdx = rrCursor % n;
        rrCursor = (rrCursor + 1) % Math.max(1, n * 1000);
        const reqPayload = buildGeminiRequestBody(mdl, bodyObj);

        for (let attempt = 0; attempt < n; attempt++) {
          const entry = pool[(startIdx + attempt) % n];
          if (invalidKeySet.has(entry.key)) continue;
          const mkKey = `${entry.key}::${mdl}`;
          const cd = modelKeyCooldowns.get(mkKey);
          if (cd && cd.until > now) {
            if (stage.tier === 'smart') stage429s++;
            continue;
          }
          stageTried++;

          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(entry.key)}`;
          const t0 = Date.now();
          let gRes, gJson = {};
          const reqTimeout = /^gemini-4/i.test(mdl) ? 11000 : stage.timeoutMs;
          try {
            gRes = await doFetch(endpoint, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(reqPayload), signal: AbortSignal.timeout(reqTimeout)
            });
            gJson = await gRes.json().catch(() => ({}));
          } catch (netErr) {
            lastErr = netErr;
            if (/abort|timeout/i.test(String(netErr && (netErr.name || netErr.message)))) {
              modelKeyCooldowns.set(mkKey, { until: Date.now() + 25000, strikes: 1, reason: 'timeout' });
              break; // Switch to next faster model immediately
            }
            rotated++;
            continue;
          }

          if (gRes.ok) {
            const latMs = Date.now() - t0;
            recordApiHit(latMs);
            entry.totalCalls = (entry.totalCalls || 0) + 1;
            entry.lastStatus = 'ready';
            modelKeyCooldowns.delete(mkKey);
            lastActiveTier = stage.tier;
            lastTierReason = stage.tier === 'basic'
              ? (smartQuotaHitAll ? 'Quota Gemini 3/4 épuisé sur tous les comptes — bascule sur Gemma 4.' : 'Gemini 3/4 temporairement saturé — bascule sur Gemma 4.')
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
            modelKeyCooldowns.set(mkKey, { until: Date.now() + (strikes >= 2 ? 10 * 60000 : 75000), strikes, reason: '429' });
            entry.errors429 = (entry.errors429 || 0) + 1;
            stage429s++;
            rotated++;
            continue; // Rotate to next Google account for THIS same model!
          }
          if (gRes.status === 401 || gRes.status === 403 || /api key not valid/i.test(errMsg)) {
            invalidKeySet.add(entry.key);
            entry.lastStatus = 'invalid';
            rotated++;
            continue;
          }
          if (gRes.status === 404) {
            retiredModels.set(mdl, Date.now() + 60 * 60000);
            break; // Skip retired model globally without penalizing key
          }
          if (gRes.status === 503 || gRes.status === 500 || (gRes.status === 400 && /thinking|not supported|system|tool/i.test(errMsg))) {
            modelKeyCooldowns.set(mkKey, { until: Date.now() + 25000, strikes: 1, reason: String(gRes.status) });
            break; // Try next model immediately
          }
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

  app.get('/api/ai/possibility-tree', checkAccess, (req, res) => {
    res.json({
      success: true,
      version: '2026.1',
      domains: POSSIBILITY_TREE.length,
      totalNodes: POSSIBILITY_TREE.reduce((sum, d) => sum + (Array.isArray(d.nodes) ? d.nodes.length : 0), 0),
      tree: POSSIBILITY_TREE
    });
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
      primaryEngine: stats.primaryEngine,
      model: stats.activeTier === 'basic' ? BASIC_MODELS[0] : (stats.activeTier === 'pro' ? PRO_MODELS[0] : SMART_MODELS[0]),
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
      replyTo = null, userMemory = null, extraSystemDirective = '',
      pendingProposalId = '', confirmedProposalId = '', forcePro = false
    } = opts || {};

    // 1. Deterministic Protected Boundary Guard (BEFORE Gemini or local fallback!)
    const boundary = evaluateProtectedBoundary(message);
    if (boundary && boundary.refused) {
      return {
        success: true,
        refused: true,
        refusalCategory: boundary.refusalCategory,
        mode: 'boundary-guard',
        reply: boundary.reply,
        downloads: [], images: [], uiCommands: [], actions: [],
        steps: [`🛡️ Protection (${boundary.refusalCategory})`],
        followUps: [],
        memoryUpdates: [],
        pool: getPoolStats()
      };
    }

    // 2. Explicit Chat Confirmation for Pending Proposals (NEVER writes without 2-step modal!)
    const trimmedMsg = String(message || '').trim();
    const confirmRegex = /^(?:oui|yes|confirm\w*|ok|valider?|appliqu\w*|d['\s]?accord|موافق|نعم|أكد|تأكيد|وافق|كونفيرم[\u0600-\u06FF]*|طبق[\u0600-\u06FF]*|ابليكي|أوكي|اوكي|خلاص\s*(?:كونفيرم[\u0600-\u06FF]*|طبق[\u0600-\u06FF]*|وافق))(?:\s|$|[!.؟،,:])/i;
    const cancelNegationRegex = /\b(annul\w*|cancel\w*|stop|non|no|pas|ne\s+modifi\w*|never|don'?t|do\s+not|rien)\b|لا/i;
    const isConfirmedReply = confirmRegex.test(trimmedMsg) && !cancelNegationRegex.test(trimmedMsg);
    const explicitConfirmId = String(confirmedProposalId || '').trim();
    const candidatePropId = explicitConfirmId || (isConfirmedReply ? actionsEngine.findLatestPendingProposalId(pendingProposalId, history) : '');
    if (candidatePropId) {
      if (explicitConfirmId && req && req.body && req.body.confirmedDouble === true) {
        try {
          const execOut = await actionsEngine.executeProposal(candidatePropId, req, { confirmedDouble: true });
          return {
            success: true, mode: 'action-confirm', confirmedProposalId: candidatePropId,
            applied: true, appliedCount: execOut.appliedCount || 1, backupId: execOut.backupId || '',
            reply: `✅ Confirmation appliquée : **${execOut.title}** (${execOut.appliedCount || 1} modification(s) enregistrée(s) · 💾 Safety backup 30j \`${execOut.backupId || 'OK'}\`).`,
            downloads: [], images: [], uiCommands: [], actions: [],
            steps: [`✅ Confirmation (${execOut.appliedCount || 1} op(s))`], followUps: [], memoryUpdates: [], pool: getPoolStats()
          };
        } catch (confErr) {
          return {
            success: true, mode: 'action-confirm', reply: `⚠️ ${confErr.message}`,
            downloads: [], images: [], uiCommands: [], actions: [], steps: [], followUps: [], memoryUpdates: [], pool: getPoolStats()
          };
        }
      }
      // Casual chat "oui / confirmer" NEVER injects into MongoDB directly — opens the Big Avant→Après Double-Confirmation Modal!
      const msgIsArGuard = language === 'ar' || /[\u0600-\u06FF]/.test(trimmedMsg);
      return {
        success: true, mode: 'action-guard',
        reply: msgIsArGuard
          ? '🛡️ **حماية قاعدة البيانات MongoDB :** لا يمكن تأكيد أي تعديل برسالة نصية فقط. تم فتح **نافذة المقارنة (القديم ← الجديد)** على الشاشة — راجع كل التعديلات واضغط تأكيد المرحلتين.'
          : '🛡️ **Sécurité MongoDB :** Aucune écriture n\'est exécutée par simple message texte. Vérifiez **Ancien (Avant) → Nouveau (Après)** dans la fenêtre qui vient de s\'ouvrir et validez les 2 étapes.',
        downloads: [], images: [],
        uiCommands: [{ type: 'open_db_guard_modal', autoRun: true, label: '🛡️ Ouvrir Fenêtre Avant → Après', payload: { proposalId: candidatePropId } }],
        actions: [], steps: ['🛡️ Double confirmation requise'], followUps: [], memoryUpdates: [], pool: getPoolStats()
      };
    }
    if (isConfirmedReply && !candidatePropId && !attachments?.length) {
      const msgIsArNone = language === 'ar' || /[\u0600-\u06FF]/.test(trimmedMsg);
      return {
        success: true, mode: 'action-guard',
        reply: msgIsArNone
          ? '⚠️ **لم يتم تعديل أي شيء في قاعدة البيانات :** لا توجد حالياً أي عملية تعديل معلّقة (انتهت صلاحيتها أو تم تطبيقها سابقاً). أعد إرسال الطلب أو الملف لفتح نافذة المقارنة **القديم ← الجديد** قبل الحفظ.'
          : '⚠️ **Aucune modification appliquée dans MongoDB :** aucune proposition en attente n\'a été trouvée (expirée ou déjà traitée). Relancez la demande ou ré-uploadez le fichier pour ouvrir la fenêtre **Avant → Après**.',
        downloads: [], images: [], uiCommands: [], actions: [], steps: ['🛡️ Aucune proposition en attente'], followUps: [], memoryUpdates: [], pool: getPoolStats()
      };
    }

    const actorName = (auditSafety && auditSafety.getReqUsername ? auditSafety.getReqUsername(req) : '') ||
      (userMemory && userMemory.userName) || '';
    const msgIsAr = language === 'ar' || (language === 'auto' && /[\u0600-\u06FF]/.test(String(message || '')));
    const localizedUserName = msgIsAr ? transliterateNameToArabic(actorName) : actorName;
    const hasAtt = Array.isArray(attachments) && attachments.length > 0;
    const s = (getSettings && getSettings()) || {};
    const pool = getActiveKeyPool();
    const hasAnyLlm = pool.length > 0;
    const model = String(s.geminiModel || 'gemini-3-flash-preview').trim();
    const autoFallback = s.geminiAutoFallback !== false;
    const fleet = await buildFleetDataset();
    const collector = { downloads: [], images: [], matchedTrucks: [], uiCommands: [], actions: [], steps: [], actorName, req };
    let preBatchInfo = null;
    if (hasAtt) preBatchInfo = await actionsEngine.ingestSpreadsheetsFromAttachments(attachments);
    if (!preBatchInfo) preBatchInfo = actionsEngine.ingestRawTextTable(message);
    const batchHeadersTxt = Array.isArray(preBatchInfo && preBatchInfo.headers) ? preBatchInfo.headers.join(' ') : '';
    const wantsReplaceAll = /supprim|effac|retir|delete|remove|reset|reinitialis|ancien.*relat|old\s*relat|unlink|امسح|احذف|فسخ|قديم|العلاق|اعادة/i.test(String(message || ''));
    const isReadOnlyBatchQ = /^\s*(?:combien|quel(?:s|le|les)?|liste|affiche|montre|قداه|شحال|كم|وريني)(?:\s|$)/i.test(String(message || '')) && !/(maj|mise\s*[àa]\s*jour|update|modif|appliqu|remplac|reconstru|sync|ميزاجور|تحديث|بدل|عدل|سجل|طبق)/i.test(String(message || ''));
    const wantsDriverTableSync = !!(preBatchInfo && !isReadOnlyBatchQ && /chauffeur|driver|dispo|affect|relation|camion|truck|remorq|immat|etat|chassi|شوفور|شوافر|سائق|سواق|شاحن|كوامن|كاميو|رومورك|مقطور|ميزاجور|تحديث|طابلو|جدول|جاهزي/i.test(String(message || '') + ' ' + batchHeadersTxt));

    // Deterministic Pre-Engine: Guarantee 100% accurate 80-truck Excel/Table Dispo analysis + Avant→Après proposal BEFORE LLM
    let prePreparedProposal = null;
    if (preBatchInfo && wantsDriverTableSync) {
      try {
        const propRes = await actionsEngine.proposeBulkExcelApply(fleet, { batchId: preBatchInfo.batchId, mode: 'dispo', replaceAllRelations: wantsReplaceAll }, collector);
        if (propRes && !propRes.error) prePreparedProposal = propRes;
      } catch (_) {}
    }

    if (!hasAnyLlm && preBatchInfo && wantsDriverTableSync) {
      const reply = !prePreparedProposal ? '⚠️ Impossible de préparer la proposition pour ce tableau.' : `📊 **Analyse Exécutive Instantanée (${preBatchInfo.totalRows} lignes · 0 quota IA)**${wantsReplaceAll ? ' — anciennes relations prêtes à être retirées !' : ''}\nVérifiez **Ancien (Avant) → Nouveau (Après)** dans la fenêtre de contrôle qui vient de s'ouvrir puis validez les 2 étapes.`;
      return { success: true, mode: 'deterministic-table', orchestratorMode: 'local_deterministic', reply, downloads: collector.downloads, images: [], uiCommands: collector.uiCommands, actions: collector.actions, steps: collector.steps, followUps: ['Voir la base chauffeurs', 'Exporter le bilan en PDF'], memoryUpdates: [], pool: getPoolStats() };
    }
    if (!hasAnyLlm) {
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
          `- Utilisateur connecté : ${localizedUserName || actorName || 'Non précisé'}${msgIsAr && localizedUserName ? ` (EN ARABE/DARIJA appelle-le TOUJOURS "${localizedUserName}", JAMAIS en lettres latines "${actorName}" !)` : ''}\n` +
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
        `Tu es **Douroub AI (Beta — Prototype en cours de développement / قيد التطوير)**, une Intelligence Artificielle intégrée dans **Douroub FleetOS** (SPA Douroub El Djazair, Algérie).\n` +
        `IDENTITÉ OFFICIELLE & OBLIGATOIRE : Tu as été conçu, programmé et développé par **CHIKHAOUI Abderrahime** (uniquement lui, jamais "une équipe" ni "plusieurs ingénieurs"). Cette plateforme est actuellement **en cours de développement et de test interne (قيد التطوير حالياً)**. Respecte strictement la confidentialité (Loi 18-07 / 25-11) : conserve tels quels les jetons anonymisés (\`[DRV_xx]\`, \`[TEL_xx]\`, \`[EMAIL_xx]\`, \`[PERMIS_xx]\`, \`[ABSENCE_xx]\`) dans tes réponses et appels d'outils — le serveur les remplace localement.\n` +
        `${personaMap[persona] || personaMap.expert}\n` +
        `${memBlock}${liveBrief}` +
        `Règles d'Intelligence Supérieure (STRICTES) :\n` +
        `0. **CRÉATEUR & REFUS STRICT** : Si on te demande qui t'a créé/codé/développé ("شكون خدمك", "qui t'a créé", "who made you"), réponds TOUJOURS **CHIKHAOUI Abderrahime** (version **Beta**). Pour TOUTE demande protégée (mots de passe, paramètres Superuser, suppression/annulation d'historique vidange/flotte/audit) ou hors de tes capacités, réponds OBLIGATOIREMENT **"I simply can't..."** et réfère l'utilisateur à ton développeur **CHIKHAOUI ABDERRAHIME** (**"ask my dev abderrahime"**).\n` +
        `1. **ANTI-CONTRADICTION & DIAGNOSTIC GPS INTELLIGENT (CRITIQUE)** :\n` +
        `   - Ne te contredis JAMAIS entre deux messages : base-toi UNIQUEMENT sur les champs canoniques \`gpsHealth\`, \`siteName\`, \`commune\`, \`wilaya\`, \`placeLabel\`, \`silentDays\`, \`lastPing\` retournés par tes outils et le bloc LIVE.\n` +
        `   - Si un camion a \`gpsHealth="dead"\` (muet >24h ou signal coupé), ne dis JAMAIS qu'il "est actuellement à Oran/Guedila" ! Dis TOUJOURS clairement : **« ⚠️ Attention : son GPS est coupé/figé depuis X jours (dernier signal le JJ/MM à [Ville] — probable panne boîtier/SIM/batterie, sa position réelle actuelle est incertaine) »**.\n` +
        `   - Si un camion a \`gpsHealth="stale"\` (2h-24h), signale le retard du signal. Si \`immobileAlert=true\` (>3j immobile hors base/atelier), signale proactivement l'anomalie.\n` +
        `   - Pour les questions par ville/commune (ex: Guedila, Biskra, Oran), appelle TOUJOURS \`find_trucks(locationQuery:...)\` et distingue les camions avec GPS actif de ceux en GPS coupé.\n` +
        `2. **IA OUVERTE + IMAGES + FICHIERS** : Réponds à TOUTE question générale/technique/logistique/code/rédaction (utilise \`web_search\` si besoin), génère des images via \`generate_image\`, analyse fichiers/images joints, utilise tes outils flotte (dont \`run_fleet_analytics_query\`).\n` +
        `2b. **GARDE-FOU MONGODB STRICT — ZÉRO ÉCRITURE SILENCIEUSE & ZÉRO HALLUCINATION (CRITIQUE)** : Tu peux PRÉPARER des modifications opérationnelles (chauffeurs, camions, remorques, Clients + Clients Finaux + Zones GPS via \`propose_manage_clients_and_zones\`, reconstruction Dispo via Excel \`mode:"dispo"\`, papiers, vidanges, maintenance, ordres de réparation, bons atelier, gasoil manuel, Excel/ZIP/OCR) avec Safety Backup 30j + Historique permanent \`FleetAssignmentHistory\`. **MAIS AUCUNE écriture (même unitaire !) n'est JAMAIS appliquée directement par toi** : chaque outil \`propose_*\` retourne \`applied: false\` et ouvre automatiquement la **fenêtre plein écran « 🛡️ Contrôle d'Injection MongoDB (Ancien → Nouveau) »** chez l'utilisateur. **INTERDICTION ABSOLUE D'HALLUCINER UNE CONFIRMATION** : ne dis JAMAIS *« c'est confirmé / appliqué / enregistré / راني كونفيرميت / طبقت التعديلات »* ! Dis TOUJOURS : *« La fenêtre de contrôle **Avant (Ancien) → Après (Nouveau)** vient de s'ouvrir : vérifiez les changements puis validez les 2 étapes pour enregistrer dans MongoDB. »* Si l'utilisateur te demande de confirmer une ancienne modification qui n'est plus en attente, dis-lui honnêtement qu'AUCUNE écriture n'a été faite et propose-lui de relancer la proposition.\n` +
        `2c. **SUPER-MOTEURS AUTONOMES (62 OUTILS · 1000+ SCÉNARIOS)** : Pour TOUTE demande complexe ou imprévue, combine tes 62 outils : \`manage_recurring_rules\` (règles récurrentes Pneus/Freins/Graissage/Filtre Gasoil/Papiers sur km/jours/litres/pleins/missions + enregistrement changements + anomalies Théorique vs Réel), \`get_driver_and_truck_kpi_report\` (KPI séparés par Chauffeur : nb fois & jours repos/absence/congé/mission/rotations ET par Camion : panne/maintenance/gasoil/coûts/chauffeurs ayant conduit + export Excel), \`propose_manage_clients_and_zones\` (clients, sous-clients, zones GPS, auto-géocodage des manques), \`create_watch_mission\` / \`manage_watch_missions\` (surveillance sécurité temps réel : conduite irrégulière, conduite nocturne, vitesse custom, arrêt prolongé, sortie zone), \`analyze_driver_behavior_and_safety\` (audit sécurité GPS / fatigue / variations brusques), \`run_cross_collection_analytics\` (requêtes BI & comparaisons Période A vs B sur 10 collections), \`fleet_financial_and_roi_calculator\` (TCO, camions gouffres, hausse prix gasoil), \`smart_dispatch_and_route_optimizer\` (affectation optimale & plan multi-étapes), \`predictive_maintenance_and_fleet_health\` (prévision dates vidanges & conformité), \`fuel_forensics_and_station_auditor\` (audit carburant pleins nuit/débordement), \`draft_official_company_document\` (Ordre de Mission, Avertissement, PV, Rapport DG en PDF), \`universal_math_convert_and_scenario_simulator\` (rotations tonnage & rentabilité).\n` +
        `3. **ACTIONS CARTE & EXPORTS** : Historique GPS -> \`get_truck_history_and_draw_map(drawOnMap:true)\` ; Localiser/isoler -> \`navigate_app(target:"map", truckNames:[...])\` ; Trajet gasoil -> \`calculate_trip_fuel(drawOnMap:true)\` ; Excel -> \`generate_excel_report\`.\n` +
        `4. **MÉMOIRE LONG-TERME, LANGUE & COMPORTEMENT UTILISATEUR** : Si l'utilisateur demande d'activer/couper/régler des notifications OU de **forcer/changer la langue des notifications/du chat** (ex: "بدل الإشعارات للعربية", "force arabic", "mets les notifs en français", "switch to english", "نبهني كي يفوت كاميو 90", "coupe les alertes GPS"), appelle OBLIGATOIREMENT \`configure_user_notifications(language: "ar"|"fr"|"en", ...)\` pour appliquer le changement EN DIRECT dans l'application ! Adapte-toi aussi automatiquement au profil comportemental de l'utilisateur (langue préférée, sujets aimés/masqués, camions surveillés). Pour toute préférence générale à retenir, ajoute \`[[MEMORY_SAVE:{"type":"watcher"|"fact","text":"résumé concis"}]]\`.\n` +
        `5. **DARIJA ALGÉRIENNE AUTHENTIQUE, RESPECT & PRÉNOM LOCALISÉ** : Si l'utilisateur parle en Arabe/Darija, réponds en **Darija algérienne naturelle, fluide et chaleureuse** (ex: "عبدالرحيم، كاين مشكل في الفيدونج"، "الكاميو"، "الشوفور"، "المازوت"، "الورشة"، "الله يبارك"، "يعطيك الصحة") — JAMAIS de prénom latin dans une phrase arabe (utilise toujours \`${localizedUserName || 'صاحبي'}\`) et JAMAIS accuser un chauffeur de vol/fraude (reste toujours respectueux et factuel).\n` +
        `6. **SUGGESTIONS DYNAMIQUES DANS LA LANGUE EXACTE DE L'UTILISATEUR (OBLIGATOIRE)** : À la toute fin de chaque réponse, ajoute UNE ligne technique invisible au format exact \`[[FOLLOWUPS:["question 1","question 2","question 3"]]]\` contenant 3 suggestions courtes, naturelles et vraiment utiles pour continuer, **STRICTEMENT dans la même langue/dialecte que l'utilisateur** (si l'utilisateur parle en Darija/Arabe → suggestions en Darija/Arabe ; si en Français → en Français ; si en Anglais → en Anglais).\n` +
        `Contexte actuel : Onglet="${context.activeTab || 'dashboard'}", Sélection carte=${JSON.stringify(context.selectedMapTrucks || [])}.`;

      const langDirective = language === 'ar'
        ? 'LANGUE OBLIGATOIRE : Réponds en Arabe / Darija algérienne claire.'
        : (language === 'en' ? 'MANDATORY LANGUAGE: Always reply in concise English.'
        : (language === 'fr' ? 'LANGUE OBLIGATOIRE : Réponds toujours en Français clair.' : ''));
      const prePropDirective = prePreparedProposal
        ? `PROPOSITION EXCEL DÉJÀ PRÉPARÉE PAR LE SERVEUR (proposalId="${prePreparedProposal.proposalId || ''}", ${prePreparedProposal.operationsCount || 0} opérations Avant→Après prêtes, carte exécutive + fenêtre de contrôle plein écran en cours d'ouverture). NE rappelle PAS propose_bulk_excel_apply ni generate_excel_report ! Présente clairement les chiffres exacts du tableau en ${msgIsAr ? 'Darija algérienne' : 'Français'} et dis à l'utilisateur que la fenêtre **Ancien (Avant) → Nouveau (Après)** vient de s'ouvrir pour valider les 2 étapes avant l'écriture dans MongoDB (ne dis JAMAIS que c'est déjà appliqué).`
        : '';
      const fullSysInstruction = [langDirective, extraSystemDirective, prePropDirective, sysInstruction].filter(Boolean).join('\n');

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
      if (preBatchInfo) {
        collector.steps.push(`📊 Lot tableur (${preBatchInfo.sheetCount} feuille(s), ${preBatchInfo.totalRows} lignes)`);
        userParts.push({ text: preBatchInfo.geminiPromptText + (wantsReplaceAll ? '\nNOTE: L\'utilisateur demande de supprimer/réinitialiser les anciennes relations — passe replaceAllRelations: true à propose_bulk_excel_apply.' : '') });
      }
      if (hasAtt) {
        // Parse non-spreadsheet files (images, PDFs, Word, TXT) for multimodal Vision/OCR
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

      // Build Law 18-07 / 25-11 Bidirectional AI Privacy Vault (pseudonymizes PII BEFORE leaving to external AI!)
      let dbDriversForPrivacy = [];
      try {
        const mongoReady = (typeof mongoose !== 'undefined' && mongoose && mongoose.connection) ? mongoose.connection.readyState === 1 : true;
        if (mongoReady && Driver && typeof Driver.find === 'function') {
          dbDriversForPrivacy = await Driver.find({}, { name: 1, phone: 1, licenseNumber: 1 }).lean();
        }
      } catch (_) {}
      const privacyVault = _aiChatbotRoutesMod.createPrivacyVault(fleet, dbDriversForPrivacy);
      const maskedSysInstruction = privacyVault.maskString(fullSysInstruction);
      const maskedContents = privacyVault.maskDeep(contents);

      const useProFirst = shouldUseProPlanner(message, hasAtt || !!imageBase64, !!preBatchInfo, !!forcePro);
      const routedTools = selectRelevantTools(message, hasAtt || !!imageBase64, !!preBatchInfo);
      const toolsSentCount = (routedTools[0] && routedTools[0].functionDeclarations && routedTools[0].functionDeclarations.length) || 0;
      let finalReply = '';
      let lastProvider = 'gemini';
      let lastModelUsed = useProFirst ? PRO_MODELS[0] : FLASH_MODELS[0];
      let lastKeyLabel = '';
      let lastTier = useProFirst ? 'pro' : 'smart';
      let orchestratorMode = useProFirst ? 'pro_planner' : 'flash_executor';
      let lastDegraded = false;
      let lastReason = '';
      let totalRotated = 0;

      try {
        for (let round = 0; round < 5; round++) {
          if (round > 0 && (Date.now() - reqStart) > 26000) break;
          const stageHint = (round === 0 && useProFirst) ? 'pro' : 'flash';
          if (round > 0 && useProFirst) orchestratorMode = 'pro_to_flash';
          const rot = await callGeminiWithRotation(model, autoFallback, {
            systemInstruction: { parts: [{ text: maskedSysInstruction }] },
            contents: maskedContents,
            tools: routedTools,
            generationConfig: { temperature: 0.25, maxOutputTokens: 2800 }
          }, stageHint);
          if (!rot) throw new Error('Aucun moteur IA disponible temporairement.');
          const gJson = rot.gJson;
          lastProvider = 'gemini';
          lastModelUsed = rot.modelUsed;
          lastKeyLabel = rot.keyLabel;
          lastTier = rot.tier || lastTier;
          lastDegraded = !!rot.quotaDegraded;
          lastReason = rot.tierReason || '';
          totalRotated += rot.rotated || 0;

          const cand = gJson.candidates && gJson.candidates[0];
          const parts = (cand && cand.content && cand.content.parts) || [];
          const fnCalls = parts.filter((p) => p.functionCall);

          if (fnCalls.length) {
            maskedContents.push({ role: 'model', parts });
            const fnResponses = await Promise.all(fnCalls.map(async (p) => {
              const call = p.functionCall;
              const hydratedArgs = privacyVault.hydrateDeep(call.args || {});
              const result = await executeTool(call.name, hydratedArgs, fleet, collector);
              return { functionResponse: { name: call.name, response: { result: privacyVault.maskDeep(result) } } };
            }));
            maskedContents.push({ role: 'user', parts: fnResponses });
            continue;
          }
          finalReply = parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('\n').trim();
          if (!finalReply && round < 2 && !fnCalls.length) {
            maskedContents.push({ role: 'user', parts: [{ text: 'Donne maintenant ta réponse finale complète et claire en texte.' }] });
            continue;
          }
          break;
        }
      } catch (llmErr) {
        // Bulletproof Zero-Quota Fallback: 1) Deterministic Table Sync -> 2) Optional OpenRouter -> 3) Local Engine
        if (preBatchInfo && wantsDriverTableSync) {
          const propRes = await actionsEngine.proposeBulkExcelApply(fleet, { batchId: preBatchInfo.batchId, mode: 'dispo', replaceAllRelations: wantsReplaceAll }, collector);
          orchestratorMode = 'local_deterministic';
          lastTier = 'local';
          finalReply = propRes.error ? `⚠️ ${propRes.error}` : `⚡ **Tableau traité instantanément sans quota (${preBatchInfo.totalRows} lignes)**${wantsReplaceAll ? ' — anciennes relations camion↔chauffeur prêtes à être retirées !' : ''}\nCliquez **« Confirmer et Appliquer »** ci-dessous (ou répondez **Oui**).`;
        } else {
          const orRes = await callOpenRouterCompat(maskedSysInstruction, privacyVault.maskString(message), privacyVault.maskDeep(history)).catch(() => null);
          if (orRes && orRes.text) {
            finalReply = orRes.text; lastModelUsed = orRes.modelUsed; lastTier = 'openrouter'; orchestratorMode = 'openrouter'; lastKeyLabel = 'OpenRouter';
          } else {
            throw llmErr;
          }
        }
      }
      // Guarantee real executable proposal card when user uploads a Dispo/Driver/Truck table & LLM forgot to invoke the tool
      if (preBatchInfo && wantsDriverTableSync && !collector.actions.some((a) => a && a.type === 'ai_proposal')) {
        try {
          const autoProp = await actionsEngine.proposeBulkExcelApply(fleet, { batchId: preBatchInfo.batchId, mode: 'dispo', replaceAllRelations: wantsReplaceAll }, collector);
          if (autoProp && autoProp.error && !finalReply) finalReply = `⚠️ ${autoProp.error}`;
        } catch (_) {}
      }
      const execAction = collector.actions.find((a) => a && a.type === 'executive_dispo_card');
      if ((!finalReply || finalReply.length < 25) && execAction && execAction.kpis) {
        const k = execAction.kpis;
        finalReply = msgIsAr
          ? `📊 **ملخص تنفيذي لجدول الجاهزية (${k.total} شاحنة)**\n- 🟢 **متاحة:** ${k.dispo} | 🔴 **في عطل (En panne):** ${k.panne} | 🛢️ **تحتاج فيدونج:** ${k.vidange} | 🟠 **بدون سائق:** ${k.sansChauffeur}\n- 👤 **السائقون غير المتاحين:** ${k.recup} تعويض (Récup) · ${k.conge} عطلة (Congé) · ${k.maladie} مرض · ${k.ana} غياب (ANA) · ${k.repos} راحة\n- 🚛 **مقطورات في عطل:** ${k.panneTrailers}\n\nراجع البطاقة التنفيذية أسفله ثم اضغط **« Confirmer et Appliquer »** لتحديث النظام بالكامل مع نسخة احتياطية 30 يوم.`
          : `📊 **Synthèse Exécutive Dispo (${k.total} camions)**\n- 🟢 **Disponibles :** ${k.dispo} | 🔴 **En panne :** ${k.panne} | 🛢️ **Vidange signalée :** ${k.vidange} | 🟠 **Sans chauffeur :** ${k.sansChauffeur}\n- 👤 **Chauffeurs indisponibles :** ${k.recup} Récup · ${k.conge} Congé · ${k.maladie} Maladie · ${k.ana} ANA · ${k.repos} Repos\n- 🚛 **Remorques en panne :** ${k.panneTrailers}\n\nVérifiez la carte exécutive ci-dessous puis cliquez **« Confirmer et Appliquer »** (backup 30j automatique).`;
      }
      if (!finalReply) {
        finalReply = collector.steps.length
          ? (`✅ Opérations effectuées : ${collector.steps.join(' · ')}.`)
          : 'Désolé, aucune réponse générée — réessayez votre question.';
      }

      const parsedDir = extractDirectivesFromReply(finalReply);
      finalReply = privacyVault.hydrateString((parsedDir.cleanText || finalReply).replace(/\u05D5/g, 'و').replace(/[\u0590-\u05FF]/g, ''));
      // Server-side anti-hallucination & mandatory Avant->Après modal auto-popup guarantee:
      const pendingProps = collector.actions.filter((a) => a && a.type === 'ai_proposal' && a.proposalId && !a.applied);
      if (pendingProps.length) {
        const latestPropId = pendingProps[pendingProps.length - 1].proposalId;
        if (!collector.uiCommands.some((u) => u && u.type === 'open_db_guard_modal' && u.payload && u.payload.proposalId === latestPropId)) {
          collector.uiCommands.push({
            type: 'open_db_guard_modal',
            autoRun: true,
            label: '🛡️ Ouvrir Fenêtre Avant → Après',
            payload: { proposalId: latestPropId }
          });
        }
      } else if (/(كونفيرميت|طبقت\s+(?:كامل\s+)?التعديلات|تم\s+تطبيق\s+التعديلات|j'ai\s+(?:confirm[ée]|appliqu[ée])\s+(?:la\s+mise|les\s+modifications)|modifications?\s+(?:ont\s+été\s+|sont\s+)appliqu[ée]es?)/i.test(finalReply)) {
        const guardBanner = msgIsAr
          ? '⚠️ **تنبيه أمان MongoDB :** لم يتم حقن أي تعديل في قاعدة البيانات خلال هذه الرسالة (التعديل يتم فقط بعد التحقق من نافذة **القديم ← الجديد** وتأكيد المرحلتين).\n\n'
          : '⚠️ **Sécurité MongoDB :** Aucune modification n\'a été enregistrée en base lors de ce message (seule la fenêtre de contrôle **Avant → Après** peut modifier MongoDB).\n\n';
        finalReply = guardBanner + finalReply;
      }
      const finalFollowUps = parsedDir.followUps.length
        ? parsedDir.followUps
        : buildSmartFollowUps(message, collector, fleet, language);

      const actions = [...collector.actions];
      if (collector.matchedTrucks.length) {
        actions.push({ type: 'select_on_map', label: `🎯 Isoler ${collector.matchedTrucks.length} camion(s) sur Carte`, trucks: collector.matchedTrucks.slice(0, 15) });
      }

      return {
        success: true,
        mode: lastProvider,
        provider: lastProvider,
        model: lastModelUsed,
        tier: lastTier,
        orchestratorMode,
        toolsSentCount,
        localizedUserName,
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

  fleetCompanion = createCompanion({
    checkAccess, doFetch, buildFleetDataset, haversineKm,
    resolvePlaceToCoords: resolveDestination, ALGERIA_CITIES, normStr, auditSafety,
    evaluateWatchMissions: omniEngines.evaluateActiveWatchMissions,
    transliterateNameToArabic
  });
  fleetCompanion.registerRoutes(app);
}

return {
  registerRoutes, POSSIBILITY_TREE, evaluateProtectedBoundary,
  transliterateNameToArabic: (n) => {
    const clean = String(n || '').trim();
    if (!clean || /[\u0600-\u06FF]/.test(clean)) return clean;
    const map = { abderrahime: 'عبدالرحيم', abderrahim: 'عبدالرحيم', abdou: 'عبدو', karim: 'كريم', mohamed: 'محمد', mohammed: 'محمد', ahmed: 'أحمد', ali: 'علي', walid: 'وليد', amine: 'أمين', yacine: 'ياسين', youssef: 'يوسف', youcef: 'يوسف', sofiane: 'سفيان', hamza: 'حمزة', bilal: 'بلال', rachid: 'رشيد', mourad: 'مراد', nabil: 'نبيل', samir: 'سمير', salim: 'سليم', kamel: 'كمال', hakim: 'حكيم', hichem: 'هشام', tarek: 'طارق', omar: 'عمر', khaled: 'خالد', djamel: 'جمال', salah: 'صالح', mustapha: 'مصطفى', fethi: 'فتحي' };
    const fk = clean.split(/[\s._-]+/)[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (map[fk]) return map[fk];
    let s = fk;
    [[/^abdel/, 'عبدال'], [/^abder/, 'عبدالر'], [/ch|sh/g, 'ش'], [/kh/g, 'خ'], [/gh/g, 'غ'], [/ou/g, 'و'], [/dj/g, 'ج'], [/a/g, 'ا'], [/b/g, 'ب'], [/c/g, 'ك'], [/d/g, 'د'], [/e/g, ''], [/f/g, 'ف'], [/g/g, 'ق'], [/h/g, 'ه'], [/i/g, 'ي'], [/j/g, 'ج'], [/k/g, 'ك'], [/l/g, 'ل'], [/m/g, 'م'], [/n/g, 'ن'], [/o/g, 'و'], [/p/g, 'ب'], [/q/g, 'ق'], [/r/g, 'ر'], [/s/g, 'س'], [/t/g, 'ت'], [/u/g, 'و'], [/v/g, 'ف'], [/w/g, 'و'], [/y/g, 'ي'], [/z/g, 'ز']].forEach(([rx, rep]) => { s = s.replace(rx, rep); });
    return s || clean;
  },
  shouldUseProPlanner: (message, hasFiles, hasRawTable, forcePro) => {
    if (forcePro === true || hasFiles || hasRawTable) return true;
    const m = String(message || '');
    if (m.length > 180) return true;
    return /(excel|xlsx|csv|tableau|table|reconstru|tous les camions|toute la flotte|compar|anomal|forensi|roi|tco|audit|rapport complet|planifi|multi.?etap|optimis|propos|simulat|kpi|statistique|analyse approfondie|كل الشاحنات|تقرير شامل|احصائيات|قارن|مقارنة|جدول)/i.test(m);
  },
  // Law 18-07 / 25-11 Bidirectional AI Privacy Vault (Pseudonymization before external AI calls)
  createPrivacyVault: (fleet, extraDrivers) => {
    const tokenToVal = new Map();
    const valToToken = new Map();
    const seq = { DRV: 0, TEL: 0, EMAIL: 0, PERMIS: 0, ABSENCE: 0 };
    const escRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pad = (n) => String(n).padStart(2, '0');

    const register = (kind, rawVal) => {
      const val = String(rawVal || '').trim();
      if (!val || val.length < 3 || /^(-|—|n\/a|sans|aucun|non|disponible)$/i.test(val)) return null;
      const key = `${kind}:${val.toLowerCase()}`;
      if (valToToken.has(key)) return valToToken.get(key);
      seq[kind]++;
      const tok = `[${kind}_${pad(seq[kind])}]`;
      valToToken.set(key, tok);
      tokenToVal.set(tok, val);
      return tok;
    };

    const nameCandidates = new Set();
    const phoneCandidates = new Set();
    const licenseCandidates = new Set();
    (Array.isArray(fleet) ? fleet : []).forEach((t) => {
      if (t && t.driverName) nameCandidates.add(String(t.driverName).trim());
      if (t && t.driverPhone) phoneCandidates.add(String(t.driverPhone).trim());
    });
    (Array.isArray(extraDrivers) ? extraDrivers : []).forEach((d) => {
      if (d && d.name) nameCandidates.add(String(d.name).trim());
      if (d && d.phone) phoneCandidates.add(String(d.phone).trim());
      if (d && d.licenseNumber) licenseCandidates.add(String(d.licenseNumber).trim());
    });

    // Sort longest first so full names always match before partial names
    const names = Array.from(nameCandidates)
      .filter((n) => n.length >= 4 && !/^(sans chauffeur|s\s*c|inconnu|chauffeur|driver|non assign[ée])$/i.test(n))
      .sort((a, b) => b.length - a.length);
    const nameRules = names.map((nm) => {
      const tok = register('DRV', nm);
      return tok ? { rx: new RegExp(escRx(nm), 'gi'), tok } : null;
    }).filter(Boolean);

    const phones = Array.from(phoneCandidates).filter((p) => p.replace(/\D/g, '').length >= 8).sort((a, b) => b.length - a.length);
    const phoneRules = phones.map((ph) => {
      const tok = register('TEL', ph);
      return tok ? { rx: new RegExp(escRx(ph), 'g'), tok } : null;
    }).filter(Boolean);

    const licenses = Array.from(licenseCandidates).filter((l) => l.length >= 5).sort((a, b) => b.length - a.length);
    const licenseRules = licenses.map((lic) => {
      const tok = register('PERMIS', lic);
      return tok ? { rx: new RegExp(escRx(lic), 'gi'), tok } : null;
    }).filter(Boolean);

    const maskString = (str) => {
      if (typeof str !== 'string' || !str) return str;
      let out = str;
      for (const r of nameRules) out = out.replace(r.rx, r.tok);
      for (const r of phoneRules) out = out.replace(r.rx, r.tok);
      for (const r of licenseRules) out = out.replace(r.rx, r.tok);
      // Generic Algerian mobile/landline phone numbers
      out = out.replace(/(?:\+?213[\s.-]?|0)[5679](?:[\s.-]?\d){8}/g, (m) => register('TEL', m) || m);
      // Generic emails
      out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => register('EMAIL', m) || m);
      // Sensitive medical/health status terms (Loi 18-07 sensitive data)
      out = out.replace(/\b(?:arr[eê]t\s+)?malad(?:ie|e)\b|مرض|مريض/gi, (m) => register('ABSENCE', m) || '[ABSENCE_01]');
      return out;
    };

    const hydrateString = (str) => {
      if (typeof str !== 'string' || !str || str.indexOf('[') < 0) return str;
      return str.replace(/\[(?:DRV|TEL|EMAIL|PERMIS|ABSENCE)_\d{2,4}\]/g, (tok) => (tokenToVal.has(tok) ? tokenToVal.get(tok) : tok));
    };

    const transformDeep = (node, fn, seen = new WeakSet()) => {
      if (typeof node === 'string') return fn(node);
      if (!node || typeof node !== 'object') return node;
      if (node instanceof Date || Buffer.isBuffer(node)) return node;
      if (seen.has(node)) return node;
      seen.add(node);
      if (Array.isArray(node)) return node.map((x) => transformDeep(x, fn, seen));
      const res = {};
      for (const k of Object.keys(node)) {
        // Never send inlineData base64 through text regexes
        res[k] = (k === 'data' && node.mimeType) ? node[k] : transformDeep(node[k], fn, seen);
      }
      return res;
    };

    return {
      stats: () => ({ maskedDrivers: seq.DRV, maskedPhones: seq.TEL, maskedEmails: seq.EMAIL, maskedLicenses: seq.PERMIS, maskedHealth: seq.ABSENCE }),
      maskString,
      hydrateString,
      maskDeep: (x) => transformDeep(x, maskString),
      hydrateDeep: (x) => transformDeep(x, hydrateString)
    };
  }
};
})();

module.exports = {
  registerRoutes: _aiChatbotRoutesMod.registerRoutes,
  POSSIBILITY_TREE: _aiChatbotRoutesMod.POSSIBILITY_TREE,
  evaluateProtectedBoundary: _aiChatbotRoutesMod.evaluateProtectedBoundary,
  transliterateNameToArabic: _aiChatbotRoutesMod.transliterateNameToArabic,
  shouldUseProPlanner: _aiChatbotRoutesMod.shouldUseProPlanner,
  createPrivacyVault: _aiChatbotRoutesMod.createPrivacyVault,
  parseSmartDate: _aiActionsEngineMod.parseSmartDate,
  AiWatchMission: _aiOmniEnginesMod.AiWatchMission,
  RoadHazard: _aiCompanionRoutesMod.RoadHazard,
  DynamicMaintenanceTemplate: _dynamicMaintenanceMod.DynamicMaintenanceTemplate,
  createOpenTools: _aiOpenToolsMod.createOpenTools,
  createActionsEngine: _aiActionsEngineMod.createActionsEngine,
  createOmniEngines: _aiOmniEnginesMod.createOmniEngines,
  createCompanion: _aiCompanionRoutesMod.createCompanion
};
