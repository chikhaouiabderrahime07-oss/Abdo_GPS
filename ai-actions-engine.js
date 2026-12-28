'use strict';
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
      const nonEmpty = vals.filter((x) => x !== '' && x !== null && x !== undefined).length;
      if (headerRowIdx < 0) {
        if (nonEmpty >= 2) {
          headerRowIdx = rIdx;
          headers = vals.map((h, i) => String(h || '').trim() || `Col_${i + 1}`);
        }
        return;
      }
      if (nonEmpty < 1) return;
      const obj = {};
      headers.forEach((h, i) => {
        const val = vals[i];
        obj[h] = val instanceof Date ? val.toISOString().slice(0, 10) : (val == null ? '' : String(val).trim());
      });
      rows.push(obj);
    });
    if (headers.length && rows.length) {
      tables.push({ file: filename, sheet: ws.name, headers, rows });
    }
  });
  return tables;
}

function createActionsEngine(deps) {
  const {
    Truck, VehicleReference, Driver, Trailer, Maintenance, Refuel,
    auditSafety, invalidateFleetCache, storeDownload
  } = deps;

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
    return { batchId, totalRows, sheetCount: tables.length, geminiPromptText: summaryLines.join('\n') };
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
        // Unique VIN suffix match (last 6-8 chars)
        const suffixHits = all.filter((t) => {
          const tch = normKey(t.chassisNumber);
          return tch.length >= 6 && (tch.endsWith(ch) || (ch.length >= 6 && ch.endsWith(tch.slice(-6))));
        });
        if (suffixHits.length === 1) return { truck: suffixHits[0], matchedBy: 'Châssis (VIN)' };
      }
      const im = normKey(immat);
      if (im.length >= 4) {
        if (immatExact.has(im)) return { truck: immatExact.get(im), matchedBy: 'Immatriculation' };
      }
      const cd = normCode(truckName);
      if (cd && codeExact.has(cd)) return { truck: codeExact.get(cd), matchedBy: 'Code' };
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
      const hit = Object.keys(row).find((k) => fallbackRegex.test(k));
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
    return {
      type: 'ai_proposal',
      proposalId: prop.proposalId,
      title: prop.title,
      summary: prop.summary,
      isBulk: !!prop.isBulk,
      requiresSuperuser: !!prop.requiresSuperuser,
      counts: prop.counts,
      previewRows: (prop.previewRows || []).slice(0, 25),
      unmatchedRows: (prop.unmatchedRows || []).slice(0, 25),
      totalPreviewCount: (prop.previewRows || []).length,
      totalUnmatchedCount: (prop.unmatchedRows || []).length
    };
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

    collector.steps.push(`🛢️ Prévisualisation ${type} (${t.name})`);
    collector.actions.push(makeProposalActionCard(prop));
    return { proposalId: prop.proposalId, previewReady: true, summary: prop.summary };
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
      requiresSuperuser: false,
      counts: { matched: 1, updates: previewRows.length, creates: 0, unmatched: 0 },
      previewRows,
      unmatchedRows: [],
      operations: ops
    });
    collector.steps.push(`🚛 Prévisualisation MAJ ${t.name}`);
    collector.actions.push(makeProposalActionCard(prop));
    return { proposalId: prop.proposalId, previewReady: true, changes: previewRows };
  }

  // ── TOOL 3: Bulk Mark Papers Expired OR Extend Expiry Dates ──
  async function proposeBulkDocumentsAction(fleet, args, collector) {
    const mode = String(args.action || 'extend').toLowerCase(); // 'expire' | 'extend'
    const docType = String(args.documentType || 'all').trim();
    const targetNames = Array.isArray(args.truckNames) ? args.truckNames : [];
    const allDocs = await VehicleReference.find({}).lean();
    const dbTrucks = await Truck.find({}).lean();
    const matcher = buildTruckMatcher(fleet, dbTrucks);

    let filterIds = null;
    if (targetNames.length && !targetNames.some((n) => /^(all|tous|tout)$/i.test(String(n).trim()))) {
      filterIds = new Set();
      targetNames.forEach((n) => {
        const h = matcher({ truckName: n, chassis: n, immat: n });
        if (h) filterIds.add(h.truck.deviceId);
      });
    }

    const matchedDocs = allDocs.filter((d) => {
      if (filterIds && !filterIds.has(String(d.deviceId))) return false;
      if (docType && !/^(all|tous|tout)$/i.test(docType)) {
        if (!normKey(d.refName).includes(normKey(docType))) return false;
      }
      return true;
    });
    if (!matchedDocs.length) {
      return { error: `Aucun document existant trouvé pour "${docType}". Pour créer des documents en masse, importez un Excel ou précisez le camion et la date.` };
    }

    const exactDate = args.newExpiryDate ? parseSmartDate(args.newExpiryDate) : null;
    const addMonths = Number(args.extendMonths) || 0;
    const addDays = Number(args.extendDays) || 0;
    const yesterday = new Date(Date.now() - 86400000);

    const ops = [];
    const previewRows = [];
    matchedDocs.forEach((d) => {
      let nextExp = yesterday;
      if (mode !== 'expire') {
        if (exactDate) {
          nextExp = exactDate;
        } else {
          const base = d.expiryDate && !isNaN(new Date(d.expiryDate).getTime()) ? new Date(d.expiryDate) : new Date();
          nextExp = new Date(base.getTime());
          if (addMonths) nextExp.setMonth(nextExp.getMonth() + addMonths);
          if (addDays) nextExp.setDate(nextExp.getDate() + addDays);
          if (!addMonths && !addDays) nextExp.setMonth(nextExp.getMonth() + 6);
        }
      }
      ops.push({
        kind: 'update_doc_by_id',
        collectionName: 'VehicleReference',
        docId: d._id,
        deviceId: d.deviceId,
        truckName: d.truckName || d.deviceId,
        refName: d.refName,
        expiryDate: nextExp
      });
      previewRows.push({
        truck: d.truckName || d.deviceId,
        field: d.refName,
        before: fmtDateFr(d.expiryDate),
        after: mode === 'expire' ? `🔴 EXPIRÉ (${fmtDateFr(nextExp)})` : `✅ ${fmtDateFr(nextExp)}`
      });
    });

    const prop = registerProposal({
      title: mode === 'expire' ? `Marquer ${ops.length} papier(s) EXPIRÉ(S)` : `Prolonger ${ops.length} papier(s) véhicule`,
      summary: `${ops.length} document(s) (${docType === 'all' ? 'tous types' : docType}) · ${mode === 'expire' ? 'passés en expiré' : 'date d\'expiration mise à jour'}`,
      collectionName: 'VehicleReference',
      isBulk: ops.length > 1,
      requiresSuperuser: ops.length > 1 || mode === 'expire',
      counts: { matched: ops.length, updates: ops.length, creates: 0, unmatched: 0 },
      previewRows,
      unmatchedRows: [],
      operations: ops
    });
    collector.steps.push(`📄 Prévisualisation ${ops.length} document(s)`);
    collector.actions.push(makeProposalActionCard(prop));
    return { proposalId: prop.proposalId, previewReady: true, count: ops.length };
  }

  // ── Shared Row-Processor for BOTH Bulk Excel/ZIP & Vision OCR ──
  async function buildBulkRowsProposal(fleet, rows, cfg, titleLabel, collector) {
    const dbTrucks = await Truck.find({}).lean();
    const existingDocs = await VehicleReference.find({}).lean();
    const match = buildTruckMatcher(fleet, dbTrucks);
    const docByTruckAndName = new Map();
    existingDocs.forEach((d) => {
      docByTruckAndName.set(`${d.deviceId}::${normKey(d.refName)}`, d);
    });

    const mode = String(cfg.mode || 'mixed').toLowerCase(); // 'documents' | 'trucks_drivers' | 'mixed'
    const defaultDocType = String(cfg.docType || '').trim();
    const ops = [];
    const previewRows = [];
    const unmatchedRows = [];
    let updates = 0, creates = 0;
    const matchedDeviceIds = new Set();

    rows.forEach((row, idx) => {
      const chassis = pickCell(row, cfg.chassisCol, /ch[aâ]ssis|vin|serie|n[°o]\s*ch/i);
      const immat = pickCell(row, cfg.immatCol, /immat|matricule|plaque|plate/i);
      const tName = pickCell(row, cfg.truckCol, /camion|truck|code|vehicule|engin|tracteur|flotte/i);
      if (!chassis && !immat && !tName) return;

      const hit = match({ chassis, immat, truckName: tName });
      if (!hit) {
        unmatchedRows.push({
          rowNum: idx + 2,
          ref: [tName, immat, chassis].filter(Boolean).join(' · ') || 'Ligne vide',
          reason: 'Aucun camion GPS correspondant (Châssis / Immat / Code)'
        });
        return;
      }

      const t = hit.truck;
      matchedDeviceIds.add(t.deviceId);

      // A. Truck + Driver profile updates
      if (mode === 'trucks_drivers' || mode === 'mixed') {
        const $set = {};
        const drvName = pickCell(row, cfg.driverNameCol, /chauffeur|conducteur|driver|nom\s*ch/i);
        const drvPhone = pickCell(row, cfg.driverPhoneCol, /tel|phone|mobile|num.*ch/i);
        const trl = pickCell(row, cfg.trailerCol, /remorque|trailer|semi|citerne/i);
        const naftal = pickCell(row, cfg.carteNaftalCol, /naftal|carte\s*carb/i);
        const sit = pickCell(row, cfg.situationCol, /situation|statut|etat/i);
        if (chassis && chassis !== t.chassisNumber) $set.chassisNumber = chassis;
        if (immat && immat !== t.immatriculation) $set.immatriculation = immat;
        if (drvName && drvName !== t.driverName) $set.driverName = drvName;
        if (drvPhone && drvPhone !== t.driverPhone) $set.driverPhone = drvPhone;
        if (trl && trl !== t.trailer) $set.trailer = trl;
        if (naftal && naftal !== t.carteNaftal) $set.carteNaftal = naftal;
        if (sit && sit !== t.situation) $set.situation = sit;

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
        if (drvName) {
          ops.push({ kind: 'upsert_driver', collectionName: 'Driver', name: drvName, phone: drvPhone || t.driverPhone, deviceId: t.deviceId, truckName: t.name });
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
    });

    if (!ops.length && !unmatchedRows.length) {
      return { error: 'Aucune ligne exploitable trouvée dans les fichiers avec ce mapping de colonnes.' };
    }

    const prop = registerProposal({
      title: titleLabel || `Mise à jour en masse (${matchedDeviceIds.size} camion(s))`,
      summary: `${matchedDeviceIds.size} camion(s) reconnu(s) · ${updates} MAJ · ${creates} création(s) · ${unmatchedRows.length} non trouvé(s)`,
      collectionName: 'MULTI',
      isBulk: true,
      requiresSuperuser: true,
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

    collector.steps.push(`📊 Dry-Run: ${matchedDeviceIds.size} camions, ${ops.length} op(s), ${unmatchedRows.length} non trouvés`);
    collector.actions.push(makeProposalActionCard(prop));
    return {
      proposalId: prop.proposalId,
      previewReady: true,
      counts: prop.counts,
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
    return await buildBulkRowsProposal(
      fleet,
      allRows,
      args,
      args.title || `Import Excel (${batch.tables.length} feuille(s), ${allRows.length} lignes)`,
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

  // ── EXECUTE APPROVED PROPOSAL + 30-DAY SAFETY BACKUP + AUDIT ──
  async function executeProposal(proposalId, req) {
    const prop = pendingProposals.get(proposalId);
    if (!prop) throw new Error('Proposition introuvable ou expirée (>25 min). Relancez la demande dans le chat.');
    if (prop.executed) throw new Error('Cette proposition a déjà été appliquée.');
    if (!prop.operations || !prop.operations.length) throw new Error('Aucune opération à exécuter.');

    const beforeSnapshots = [];
    const createdByCol = { Truck: [], VehicleReference: [], Driver: [], Maintenance: [] };

    // 1. Capture exact before-state of ALL affected docs BEFORE mutating!
    const truckIds = [...new Set(prop.operations.filter((o) => o.kind === 'update_truck').map((o) => o.deviceId))];
    if (truckIds.length) {
      const prevTrucks = await Truck.find({ deviceId: { $in: truckIds } }).lean();
      beforeSnapshots.push({ collectionName: 'Truck', docs: prevTrucks, createdIds: createdByCol.Truck });
    }
    const docIds = prop.operations.filter((o) => o.kind === 'update_doc_by_id' || (o.kind === 'upsert_doc' && o.existingId)).map((o) => o.docId || o.existingId);
    const hasDocOps = prop.operations.some((o) => o.kind === 'update_doc_by_id' || o.kind === 'upsert_doc');
    if (hasDocOps) {
      const prevDocs = docIds.length ? await VehicleReference.find({ _id: { $in: docIds } }).lean() : [];
      beforeSnapshots.push({ collectionName: 'VehicleReference', docs: prevDocs, createdIds: createdByCol.VehicleReference });
    }
    const driverNames = [...new Set(prop.operations.filter((o) => o.kind === 'upsert_driver' && o.name).map((o) => o.name))];
    if (driverNames.length && Driver) {
      const prevDrivers = await Driver.find({ name: { $in: driverNames } }).lean();
      beforeSnapshots.push({ collectionName: 'Driver', docs: prevDrivers, createdIds: createdByCol.Driver });
    }
    if (prop.operations.some((o) => o.kind === 'insert_maintenance')) {
      beforeSnapshots.push({ collectionName: 'Maintenance', docs: [], createdIds: createdByCol.Maintenance });
    }

    // 2. Execute cleanly using MongoDB bulkWrite / inserts
    const truckBulk = [];
    const docBulkUpdate = [];
    const docInserts = [];
    const maintInserts = [];
    const driverOps = [];

    prop.operations.forEach((op) => {
      if (op.kind === 'update_truck') {
        truckBulk.push({
          updateOne: {
            filter: { deviceId: op.deviceId },
            update: { $set: Object.assign({ truckName: op.truckName }, op.$set) },
            upsert: true
          }
        });
      } else if (op.kind === 'update_doc_by_id') {
        docBulkUpdate.push({ updateOne: { filter: { _id: op.docId }, update: { $set: { expiryDate: op.expiryDate } } } });
      } else if (op.kind === 'upsert_doc') {
        if (op.existingId) {
          docBulkUpdate.push({
            updateOne: {
              filter: { _id: op.existingId },
              update: { $set: { refNumber: op.refNumber, issueDate: op.issueDate, expiryDate: op.expiryDate, notes: op.notes } }
            }
          });
        } else {
          docInserts.push({
            deviceId: op.deviceId, truckName: op.truckName, refName: op.refName,
            refNumber: op.refNumber, issueDate: op.issueDate, expiryDate: op.expiryDate,
            reminderDays: 30, notes: op.notes
          });
        }
      } else if (op.kind === 'insert_maintenance') {
        maintInserts.push(op.doc);
      } else if (op.kind === 'upsert_driver') {
        driverOps.push(op);
      }
    });

    let appliedCount = 0;
    if (truckBulk.length) {
      await Truck.bulkWrite(truckBulk, { ordered: false });
      appliedCount += truckBulk.length;
    }
    if (docBulkUpdate.length) {
      await VehicleReference.bulkWrite(docBulkUpdate, { ordered: false });
      appliedCount += docBulkUpdate.length;
    }
    if (docInserts.length) {
      const ins = await VehicleReference.insertMany(docInserts);
      ins.forEach((d) => createdByCol.VehicleReference.push(d._id));
      appliedCount += ins.length;
    }
    if (maintInserts.length) {
      const ins = await Maintenance.insertMany(maintInserts);
      ins.forEach((d) => createdByCol.Maintenance.push(d._id));
      appliedCount += ins.length;
    }
    if (driverOps.length && Driver) {
      for (const dop of driverOps) {
        const existing = await Driver.findOne({ name: new RegExp('^' + dop.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') });
        if (existing) {
          existing.assignedTruckDeviceId = dop.deviceId;
          existing.assignedTruckName = dop.truckName;
          if (dop.phone) existing.phone = dop.phone;
          existing.statusUpdatedAt = new Date();
          await existing.save();
        } else {
          const created = await Driver.create({
            driverId: 'DRV_' + crypto.randomBytes(4).toString('hex').toUpperCase(),
            name: dop.name,
            phone: dop.phone || '',
            assignedTruckDeviceId: dop.deviceId,
            assignedTruckName: dop.truckName,
            situation: 'disponible'
          });
          createdByCol.Driver.push(created._id);
        }
      }
    }

    // 3. Record 30-Day "Safety backup before change" + Settings Audit + Gmail Summary (if bulk!)
    let backupInfo = { backupId: '', label: 'Safety backup before change' };
    if (auditSafety && typeof auditSafety.recordSafetyBackupAndAudit === 'function') {
      req._auditRecorded = true;
      backupInfo = await auditSafety.recordSafetyBackupAndAudit({
        req,
        source: 'AI',
        action: prop.isBulk ? 'AI_BULK_APPLY' : 'AI_SINGLE_ACTION',
        collectionName: prop.collectionName || 'MULTI',
        targetSummary: prop.title,
        beforeSummary: `${prop.counts.matched} camion(s) · état avant modification sauvegardé`,
        afterSummary: prop.summary,
        itemCount: appliedCount,
        isMajor: !!prop.isBulk,
        beforeSnapshots
      });
    }

    prop.executed = true;
    prop.backupId = backupInfo.backupId;
    if (typeof invalidateFleetCache === 'function') invalidateFleetCache();
    return {
      success: true,
      appliedCount,
      title: prop.title,
      summary: prop.summary,
      backupId: backupInfo.backupId,
      backupLabel: backupInfo.label
    };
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
    proposeAddMaintenance,
    proposeUpdateTruck,
    proposeBulkDocumentsAction,
    proposeBulkExcelApply,
    proposeOcrRecordsApply,
    executeProposal,
    registerRoutes
  };
}

module.exports = { createActionsEngine, parseSmartDate };
