'use strict';
/**
 * audit-safety.js — 30-Day "Safety backup before change" + Settings-Only Audit System
 * - Auto-snapshots before EVERY major or minor modification (AI + manual App UI edits)
 * - MongoDB TTL index = 30 days (2,592,000s) on SafetyBackup ONLY (normal fleet data is NEVER expired)
 * - Records actor username (x-fleet-user), source ('AI'|'APP'), before/after summaries
 * - 1-Click Restore in Settings (behind Superuser OTP lock) + Gmail alert on major/bulk changes
 */
const mongoose = require('mongoose');

const THIRTY_DAYS_SEC = 30 * 24 * 60 * 60; // 2,592,000s = 1 month exact
const ALERT_EMAIL = 'chikhaoui.abderrahime07@gmail.com';

const SafetyBackupSchema = new mongoose.Schema({
  label: { type: String, required: true },
  action: { type: String, required: true },
  source: { type: String, enum: ['AI', 'APP'], default: 'APP' },
  username: { type: String, default: 'Inconnu', index: true },
  collectionName: { type: String, default: 'General' },
  targetSummary: { type: String, default: '' },
  itemCount: { type: Number, default: 1 },
  beforeSnapshots: [{
    collectionName: String,
    docs: [mongoose.Schema.Types.Mixed],
    createdIds: [mongoose.Schema.Types.Mixed]
  }],
  afterSummary: { type: String, default: '' },
  restoredAt: { type: Date, default: null },
  restoredBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now, expires: THIRTY_DAYS_SEC }
});
SafetyBackupSchema.index({ createdAt: -1 });

const ChangeAuditLogSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now, index: true },
  username: { type: String, default: 'Inconnu', index: true },
  source: { type: String, enum: ['AI', 'APP'], default: 'APP', index: true },
  action: { type: String, required: true },
  method: { type: String, default: 'POST' },
  path: { type: String, default: '' },
  collectionName: { type: String, default: 'General', index: true },
  targetSummary: { type: String, default: '' },
  beforeSummary: { type: String, default: '' },
  afterSummary: { type: String, default: '' },
  itemCount: { type: Number, default: 1 },
  isMajor: { type: Boolean, default: false },
  backupId: { type: String, default: '' },
  status: { type: String, enum: ['applied', 'restored'], default: 'applied' }
});

const SafetyBackup = mongoose.models.SafetyBackup || mongoose.model('SafetyBackup', SafetyBackupSchema);
const ChangeAuditLog = mongoose.models.ChangeAuditLog || mongoose.model('ChangeAuditLog', ChangeAuditLogSchema);

function getReqUsername(req) {
  try {
    const raw = (req && req.headers && (req.headers['x-fleet-user'] || req.headers['x-username'])) || (req && req.body && req.body._username) || '';
    const dec = decodeURIComponent(String(raw)).trim();
    return dec ? dec.slice(0, 80) : 'Utilisateur non identifié';
  } catch (_) {
    return 'Utilisateur non identifié';
  }
}

function summarizeDoc(doc) {
  if (!doc || typeof doc !== 'object') return '';
  const keys = ['truckName', 'name', 'refName', 'type', 'immatriculation', 'chassisNumber', 'driverName', 'situation', 'status', 'odometer', 'expiryDate', 'addedLiters', 'location'];
  const parts = [];
  keys.forEach((k) => {
    if (doc[k] !== undefined && doc[k] !== null && doc[k] !== '') {
      const v = doc[k] instanceof Date ? doc[k].toLocaleDateString('fr-FR') : String(doc[k]).slice(0, 42);
      parts.push(`${k}: ${v}`);
    }
  });
  return parts.slice(0, 5).join(' · ');
}

function createAuditSafety(deps) {
  const {
    modelsMap, // { Truck, Maintenance, VehicleReference, Driver, Trailer, Refuel, Settings, RepairOrder, ... }
    reloadSettingsInMemory,
    emailAlerts
  } = deps;

  function resolveModel(name) {
    if (!name) return null;
    if (modelsMap && modelsMap[name]) return modelsMap[name];
    return mongoose.models[name] || null;
  }

  async function notifyMajorChangeEmail(entry) {
    if (!emailAlerts || typeof emailAlerts.deliver !== 'function') return;
    try {
      const html =
        `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">` +
        `<div style="background:linear-gradient(135deg,#0f172a,#1d4ed8);padding:16px 20px;color:#fff">` +
        `<div style="font-size:11px;font-weight:800;color:#93c5fd">DOUROUB FLEETOS · AUDIT & SAFETY BACKUP</div>` +
        `<div style="font-size:17px;font-weight:900;margin-top:4px">${entry.source === 'AI' ? '🤖 Modification IA Majeure' : '🛡️ Modification Majeure'}</div></div>` +
        `<div style="padding:18px 20px;color:#0f172a;font-size:13px;line-height:1.6">` +
        `<p><b>Utilisateur :</b> ${String(entry.username || '').replace(/</g, '&lt;')}<br>` +
        `<b>Source :</b> ${entry.source} · <b>Action :</b> ${String(entry.action || '').replace(/</g, '&lt;')}<br>` +
        `<b>Cible :</b> ${String(entry.targetSummary || '').replace(/</g, '&lt;')} (${entry.itemCount || 1} élément(s))<br>` +
        `<b>Avant :</b> ${String(entry.beforeSummary || '—').replace(/</g, '&lt;')}<br>` +
        `<b>Après :</b> ${String(entry.afterSummary || '—').replace(/</g, '&lt;')}</p>` +
        `<div style="padding:10px 12px;border-radius:8px;background:#f0fdf4;border:1px solid #86efac;color:#166534;font-size:12px">` +
        `✅ <b>Safety backup before change</b> sauvegardé en base MongoDB (conservation 30 jours, restauration 1-clic dans Paramètres → Audit).</div></div></div>`;
      await emailAlerts.deliver([ALERT_EMAIL], `[Douroub Audit] ${entry.source} — ${entry.targetSummary || entry.action} par ${entry.username}`, html, `${entry.username} (${entry.source}): ${entry.action} — ${entry.targetSummary}`);
    } catch (_) {}
  }

  async function recordSafetyBackupAndAudit(opts) {
    const {
      req = null,
      username = getReqUsername(req),
      source = 'APP',
      action = 'UPDATE',
      method = (req && req.method) || 'POST',
      path = (req && (req.originalUrl || req.path)) || '',
      collectionName = 'General',
      targetSummary = '',
      beforeSummary = '',
      afterSummary = '',
      itemCount = 1,
      isMajor = false,
      beforeSnapshots = []
    } = opts || {};

    const cleanTarget = String(targetSummary || action).slice(0, 140);
    const label = `Safety backup before change — ${cleanTarget}`;

    const backupDoc = await SafetyBackup.create({
      label,
      action,
      source: source === 'AI' ? 'AI' : 'APP',
      username,
      collectionName,
      targetSummary: cleanTarget,
      itemCount: Math.max(1, Number(itemCount) || 1),
      beforeSnapshots: Array.isArray(beforeSnapshots) ? beforeSnapshots : [],
      afterSummary: String(afterSummary || '').slice(0, 500)
    });

    const auditDoc = await ChangeAuditLog.create({
      username,
      source: source === 'AI' ? 'AI' : 'APP',
      action,
      method,
      path: String(path).slice(0, 200),
      collectionName,
      targetSummary: cleanTarget,
      beforeSummary: String(beforeSummary || '').slice(0, 400),
      afterSummary: String(afterSummary || '').slice(0, 400),
      itemCount: Math.max(1, Number(itemCount) || 1),
      isMajor: !!isMajor,
      backupId: String(backupDoc._id)
    });

    if (isMajor) {
      setImmediate(() => notifyMajorChangeEmail(auditDoc).catch(() => {}));
    }

    return { backupId: String(backupDoc._id), auditId: String(auditDoc._id), label };
  }

  async function restoreBackupById(backupId, actorName) {
    const backup = await SafetyBackup.findById(backupId).lean();
    if (!backup) throw new Error('Safety backup introuvable ou expiré (> 30 jours).');
    if (!Array.isArray(backup.beforeSnapshots) || !backup.beforeSnapshots.length) {
      throw new Error('Aucun instantané restaurable dans ce backup.');
    }

    // Take a safety backup of CURRENT live state before restoring (so restore itself is reversible!)
    const preRestoreSnaps = [];
    for (const snap of backup.beforeSnapshots) {
      const M = resolveModel(snap.collectionName);
      if (!M) continue;
      const ids = [];
      (snap.docs || []).forEach((d) => { if (d && d._id) ids.push(d._id); });
      (snap.createdIds || []).forEach((id) => { if (id) ids.push(id); });
      if (ids.length) {
        const curDocs = await M.find({ _id: { $in: ids } }).lean();
        preRestoreSnaps.push({ collectionName: snap.collectionName, docs: curDocs, createdIds: [] });
      }
    }
    if (preRestoreSnaps.length) {
      await SafetyBackup.create({
        label: `Safety backup before change — Avant restauration (${backup.targetSummary || backup.action})`,
        action: 'PRE_RESTORE_SNAPSHOT',
        source: 'APP',
        username: actorName || 'Superuser',
        collectionName: backup.collectionName,
        targetSummary: `Avant restauration de ${backup.targetSummary || backup.action}`,
        itemCount: backup.itemCount || 1,
        beforeSnapshots: preRestoreSnaps,
        afterSummary: 'État live sauvegardé avant rollback'
      });
    }

    let restoredCount = 0;
    let deletedCreatedCount = 0;
    let touchedSettings = false;

    for (const snap of backup.beforeSnapshots) {
      const M = resolveModel(snap.collectionName);
      if (!M) continue;
      if (snap.collectionName === 'Settings') touchedSettings = true;

      if (Array.isArray(snap.createdIds) && snap.createdIds.length) {
        const delRes = await M.deleteMany({ _id: { $in: snap.createdIds } });
        deletedCreatedCount += (delRes && delRes.deletedCount) || 0;
      }
      if (Array.isArray(snap.docs) && snap.docs.length) {
        for (const doc of snap.docs) {
          if (!doc || !doc._id) continue;
          const clone = Object.assign({}, doc);
          delete clone.__v;
          await M.replaceOne({ _id: doc._id }, clone, { upsert: true });
          restoredCount++;
        }
      }
    }

    if (touchedSettings && typeof reloadSettingsInMemory === 'function') {
      try { await reloadSettingsInMemory(); } catch (_) {}
    }

    await SafetyBackup.updateOne({ _id: backup._id }, { $set: { restoredAt: new Date(), restoredBy: actorName || 'Superuser' } });
    await ChangeAuditLog.updateMany({ backupId: String(backup._id) }, { $set: { status: 'restored' } });
    await ChangeAuditLog.create({
      username: actorName || 'Superuser',
      source: 'APP',
      action: 'RESTORE_SAFETY_BACKUP',
      method: 'POST',
      path: `/api/audit/restore/${backupId}`,
      collectionName: backup.collectionName,
      targetSummary: `Restauration : ${backup.targetSummary || backup.action}`,
      beforeSummary: `Backup du ${new Date(backup.createdAt).toLocaleString('fr-FR')}`,
      afterSummary: `${restoredCount} doc(s) restauré(s), ${deletedCreatedCount} création(s) annulée(s)`,
      itemCount: restoredCount + deletedCreatedCount,
      isMajor: true,
      backupId: String(backup._id)
    });

    return { restoredCount, deletedCreatedCount, backupLabel: backup.label };
  }

  // Classify a route path to its Mongoose collection + pre-mutation lookup filter
  function inferRouteTarget(req) {
    const p = String(req.path || '');
    const b = req.body || {};
    if (/^\/api\/settings\b/i.test(p)) return { col: 'Settings', filter: {}, isMajor: true, label: 'Paramètres Système' };
    if (/^\/api\/maintenance/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'Maintenance', filter: id ? { _id: id } : null, isMajor: /batch|bulk|delete/i.test(p), label: `Maintenance / Vidange ${b.truckName || b.type || ''}`.trim() };
    }
    if (/^\/api\/vehicle-references/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'VehicleReference', filter: id ? { _id: id } : (b.deviceId && b.refName ? { deviceId: b.deviceId, refName: b.refName } : null), isMajor: /bulk|batch|delete/i.test(p), label: `Document ${b.refName || ''} ${b.truckName || ''}`.trim() };
    }
    if (/^\/api\/drivers/i.test(p)) {
      const id = b.driverId || b.id || b._id || (p.match(/\/api\/drivers\/([^/]+)/i) || [])[1];
      return { col: 'Driver', filter: id ? { $or: [{ driverId: id }, ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] } : null, isMajor: req.method === 'DELETE', label: `Chauffeur ${b.name || id || ''}`.trim() };
    }
    if (/^\/api\/trailers/i.test(p)) {
      const id = b.trailerId || b.id || b._id || (p.match(/\/api\/trailers\/([^/]+)/i) || [])[1];
      return { col: 'Trailer', filter: id ? { $or: [{ trailerId: id }, ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] } : null, isMajor: req.method === 'DELETE', label: `Remorque ${b.immatriculation || id || ''}`.trim() };
    }
    if (/^\/api\/(trucks|fleet\/status)/i.test(p)) {
      const devId = b.deviceId || (p.match(/\/api\/trucks\/([^/]+)/i) || [])[1];
      return { col: 'Truck', filter: devId ? { deviceId: String(devId) } : null, isMajor: /bulk|delete/i.test(p), label: `Camion ${b.truckName || devId || ''}`.trim() };
    }
    if (/^\/api\/refuels/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'Refuel', filter: id ? { _id: id } : null, isMajor: /delete|rebuild/i.test(p), label: `Plein Gasoil ${b.truckName || ''}`.trim() };
    }
    if (/^\/api\/repair-orders/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'RepairOrder', filter: id ? { _id: id } : null, isMajor: req.method === 'DELETE', label: `Ordre Réparation ${b.truckName || b.reference || ''}`.trim() };
    }
    return null;
  }

  // Non-invasive Express middleware capturing ALL manual UI mutations across the app
  function auditMutationMiddleware(req, res, next) {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const p = String(req.path || '');
    if (!p.startsWith('/api/')) return next();
    // Skip non-mutation / read / auth / AI-chat / scan endpoints
    if (/^\/api\/(ai\/chat|ai\/status|ai\/pulse|ai\/export-table|ai\/send-report|ai\/upload|ai\/actions|superuser|audit|vidange\/deep-scan|vidange\/smart-scan|gasoil\/|email-alerts\/test|email-alerts\/send-now|geocode|history)/i.test(p)) {
      return next();
    }
    const target = inferRouteTarget(req);
    if (!target) return next();

    const M = resolveModel(target.col);
    const captureBefore = async () => {
      if (!M || !target.filter) return [];
      try { return await M.find(target.filter).limit(50).lean(); } catch (_) { return []; }
    };

    captureBefore().then((beforeDocs) => {
      const origJson = res.json.bind(res);
      res.json = function (payload) {
        const statusCode = res.statusCode || 200;
        if (!req._auditRecorded && statusCode >= 200 && statusCode < 400 && (!payload || payload.error === undefined)) {
          req._auditRecorded = true;
          const createdIds = [];
          const pickId = (obj) => {
            if (!obj || typeof obj !== 'object') return;
            if (obj._id && !beforeDocs.some((d) => String(d._id) === String(obj._id))) createdIds.push(obj._id);
          };
          pickId(payload);
          if (payload && payload.data) pickId(payload.data);
          if (payload && payload.record) pickId(payload.record);
          if (payload && payload.maintenance) pickId(payload.maintenance);
          if (payload && payload.reference) pickId(payload.reference);
          if (payload && payload.driver) pickId(payload.driver);
          if (payload && payload.trailer) pickId(payload.trailer);

          const beforeSummary = beforeDocs.length
            ? beforeDocs.slice(0, 2).map(summarizeDoc).filter(Boolean).join(' | ')
            : 'Nouvelle entrée';
          const afterSummary = summarizeDoc(req.body) || `${req.method} ${p}`;

          setImmediate(() => {
            recordSafetyBackupAndAudit({
              req,
              source: 'APP',
              action: `${req.method} ${p}`,
              collectionName: target.col,
              targetSummary: target.label || `${target.col}`,
              beforeSummary,
              afterSummary,
              itemCount: Math.max(1, beforeDocs.length || createdIds.length || 1),
              isMajor: !!target.isMajor,
              beforeSnapshots: (beforeDocs.length || createdIds.length)
                ? [{ collectionName: target.col, docs: beforeDocs, createdIds }]
                : []
            }).catch((e) => console.warn('[AuditSafety] Auto-log warning:', e.message));
          });
        }
        return origJson(payload);
      };
      next();
    }).catch(() => next());
  }

  function registerRoutes(app, checkAccess, requireSuperuser) {
    // All Audit & Safety Backup endpoints live STRICTLY behind Superuser (Settings only!)
    app.get('/api/audit/logs', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const q = String(req.query.q || '').trim();
        const source = String(req.query.source || '').trim().toUpperCase();
        const user = String(req.query.user || '').trim();
        const col = String(req.query.collection || '').trim();
        const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));
        const filter = {};
        if (source === 'AI' || source === 'APP') filter.source = source;
        if (user) filter.username = new RegExp(user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        if (col) filter.collectionName = col;
        if (q) {
          const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
          filter.$or = [{ username: rx }, { targetSummary: rx }, { action: rx }, { beforeSummary: rx }, { afterSummary: rx }];
        }
        const [logs, backupCount, totalLogs] = await Promise.all([
          ChangeAuditLog.find(filter).sort({ timestamp: -1 }).limit(limit).lean(),
          SafetyBackup.countDocuments({}),
          ChangeAuditLog.countDocuments({})
        ]);
        // Attach whether the 30-day backup still exists for 1-click restore
        const bIds = logs.map((l) => l.backupId).filter((id) => id && mongoose.isValidObjectId(id));
        const existingBackups = bIds.length
          ? await SafetyBackup.find({ _id: { $in: bIds } }, '_id label createdAt restoredAt restoredBy beforeSnapshots').lean()
          : [];
        const bMap = new Map(existingBackups.map((b) => [String(b._id), b]));
        const now = Date.now();
        const enriched = logs.map((l) => {
          const b = bMap.get(String(l.backupId || ''));
          const ageMs = b ? (now - new Date(b.createdAt).getTime()) : null;
          const daysLeft = b ? Math.max(0, Math.ceil((THIRTY_DAYS_SEC * 1000 - ageMs) / 86400000)) : 0;
          const canRestore = !!(b && Array.isArray(b.beforeSnapshots) && b.beforeSnapshots.length > 0);
          return Object.assign({}, l, {
            backupAvailable: canRestore,
            backupLabel: b ? b.label : '',
            backupDaysLeft: daysLeft,
            restoredAt: b ? b.restoredAt : null,
            restoredBy: b ? b.restoredBy : ''
          });
        });
        res.json({ success: true, totalLogs, activeBackups: backupCount, ttlDays: 30, logs: enriched });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.get('/api/audit/backups', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const list = await SafetyBackup.find({}, 'label action source username collectionName targetSummary itemCount afterSummary restoredAt restoredBy createdAt')
          .sort({ createdAt: -1 }).limit(100).lean();
        const now = Date.now();
        const items = list.map((b) => ({
          ...b,
          daysLeft: Math.max(0, Math.ceil((THIRTY_DAYS_SEC * 1000 - (now - new Date(b.createdAt).getTime())) / 86400000))
        }));
        res.json({ success: true, ttlDays: 30, count: items.length, backups: items });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.post('/api/audit/restore/:backupId', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const actor = getReqUsername(req);
        const out = await restoreBackupById(req.params.backupId, actor);
        res.json({ success: true, ...out });
      } catch (e) {
        res.status(400).json({ error: e.message });
      }
    });
  }

  return {
    SafetyBackup,
    ChangeAuditLog,
    getReqUsername,
    recordSafetyBackupAndAudit,
    restoreBackupById,
    auditMutationMiddleware,
    registerRoutes
  };
}

module.exports = { createAuditSafety, SafetyBackup, ChangeAuditLog, getReqUsername };
