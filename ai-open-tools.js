'use strict';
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

module.exports = { createOpenTools };
