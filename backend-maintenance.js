'use strict';
/**
 * backend-maintenance.js — Consolidated Atelier Biskra, Smart Vidange & Demande de Service DOCX
 * Merged from: atelier-routes.js, vidange-smart-routes.js, demande-service-docx.js
 */

// ─── SUBMODULE: atelier-routes.js ───────────────────────────────────────────────────
const _atelierRoutesMod = (() => {
/**
 * Atelier Biskra — Bon de réparation suivi (backend)
 * Mounted from server.js:  require('./atelier-routes')(app, deps)
 * deps = { mongoose, checkAccess, Truck, Trailer, Maintenance, ApiKey, acknowledgeVidange, POWERBI_TOKEN }
 */

const crypto = require('crypto');

const STATUSES = ['ouvert', 'en_cours', 'en_attente_piece', 'termine'];
const CATALOG_KINDS = ['panne', 'intervention', 'piece', 'intervenant'];
const DAY_MS = 86400000;

function norm(s) {
  return String(s == null ? '' : s)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function clean(s) {
  return String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
}

function isOid(s) {
  return /^[a-fA-F0-9]{24}$/.test(String(s));
}

function escRx(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

return function mountAtelier(app, deps) {
  const { mongoose, checkAccess, Truck, Trailer, Maintenance, ApiKey, acknowledgeVidange, POWERBI_TOKEN } = deps;
  const Schema = mongoose.Schema;

  // ───────────────────────── MODELS ─────────────────────────
  const CatalogSchema = new Schema({
    kind: { type: String, enum: CATALOG_KINDS.concat(['setting']), required: true, index: true },
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    parent: { type: String, default: '' },      // intervention → panne name
    parentKey: { type: String, default: '' },
    family: { type: String, default: '' },      // piece → famille
    phone: { type: String, default: '' },       // intervenant
    specialty: { type: String, default: '' },   // intervenant
    interne: { type: Boolean, default: false }, // intervenant interne (le méthodiste lui-même)
    isVidange: { type: Boolean, default: false },// intervention qui remet la vidange à zéro
    value: Schema.Types.Mixed,                  // setting value
    usageCount: { type: Number, default: 0 },
    lastUsedAt: Date,
    active: { type: Boolean, default: true }
  }, { timestamps: true });
  CatalogSchema.index({ kind: 1, parentKey: 1, nameKey: 1 }, { unique: true });
  const AtelierCatalog = mongoose.models.AtelierCatalog || mongoose.model('AtelierCatalog', CatalogSchema);

  const LightVehicleSchema = new Schema({
    plate: { type: String, required: true, trim: true },
    plateKey: { type: String, required: true, unique: true },
    name: { type: String, default: '' },
    brand: { type: String, default: '' },
    type: { type: String, default: 'Véhicule léger' },
    assignedTo: { type: String, default: '' },
    chassis: { type: String, default: '' },
    active: { type: Boolean, default: true }
  }, { timestamps: true });
  const LightVehicle = mongoose.models.LightVehicle || mongoose.model('LightVehicle', LightVehicleSchema);

  const CounterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });
  const AtelierCounter = mongoose.models.AtelierCounter || mongoose.model('AtelierCounter', CounterSchema);

  const LineSchema = new Schema({
    intervention: { type: String, default: '' },
    isVidange: { type: Boolean, default: false },
    intervenant: {
      id: String, name: { type: String, default: '' }, type: { type: String, default: 'externe' }
    },
    piece: {
      catalogId: String,
      designation: { type: String, default: '' },
      family: { type: String, default: '' },
      ref: { type: String, default: '' },
      sn: { type: String, default: '' },
      qty: { type: Number, default: 1 },
      source: { type: String, default: 'externe' }, // externe | erp
      erpArticleId: String
    },
    note: { type: String, default: '' },
    done: { type: Boolean, default: false }
  }, { _id: true });

  const BonSchema = new Schema({
    ref: { type: String, required: true, unique: true },
    year: Number,
    vehicle: {
      kind: { type: String, enum: ['camion', 'remorque', 'vehicule'], default: 'camion' },
      refId: String,
      deviceId: String,
      plate: { type: String, default: '', index: true },
      name: { type: String, default: '' },
      chassis: { type: String, default: '' },
      kmAtEntry: { type: Number, default: 0 },
      attachedTrailer: { type: String, default: '' }
    },
    panneType: { type: String, default: '' },
    description: { type: String, default: '' },
    status: { type: String, enum: STATUSES, default: 'ouvert', index: true },
    statusHistory: [{ status: String, at: Date, by: String, _id: false }],
    openedAt: { type: Date, default: Date.now, index: true },
    closedAt: Date,
    lines: [LineSchema],
    erpSync: {
      status: { type: String, default: 'pending' }, // pending | synced | failed
      lastAt: Date,
      erpBtRef: { type: String, default: '' },
      error: { type: String, default: '' }
    },
    vidangeReset: { type: Boolean, default: false },
    createdBy: { type: String, default: '' }
  }, { timestamps: true });
  const AtelierBon = mongoose.models.AtelierBon || mongoose.model('AtelierBon', BonSchema);

  // ───────────────────────── HELPERS ─────────────────────────
  async function nextRef(year) {
    const c = await AtelierCounter.findOneAndUpdate(
      { _id: 'bon-' + year }, { $inc: { seq: 1 } }, { upsert: true, new: true }
    );
    return 'BR-' + year + '-' + String(c.seq).padStart(4, '0');
  }

  async function learn(kind, data) {
    const name = clean(data.name);
    if (!name) return null;
    const parent = clean(data.parent);
    const q = { kind, nameKey: norm(name), parentKey: kind === 'intervention' ? norm(parent) : '' };
    const set = { name, lastUsedAt: new Date(), active: true };
    if (kind === 'intervention') set.parent = parent;
    if (kind === 'piece' && data.family) set.family = clean(data.family);
    if (kind === 'intervenant') {
      if (data.phone) set.phone = clean(data.phone);
      if (data.specialty) set.specialty = clean(data.specialty);
      if (typeof data.interne === 'boolean') set.interne = data.interne;
    }
    if (kind === 'intervention' && typeof data.isVidange === 'boolean') set.isVidange = data.isVidange;
    try {
      return await AtelierCatalog.findOneAndUpdate(
        q, { $set: set, $inc: { usageCount: 1 }, $setOnInsert: q }, { upsert: true, new: true }
      );
    } catch (e) {
      if (e && e.code === 11000) return AtelierCatalog.findOne(q);
      throw e;
    }
  }

  async function learnFromBon(bon) {
    if (bon.panneType) await learn('panne', { name: bon.panneType });
    for (const ln of bon.lines || []) {
      if (ln.intervention) {
        await learn('intervention', { name: ln.intervention, parent: bon.panneType });
      }
      if (ln.piece && ln.piece.designation) {
        const c = await learn('piece', { name: ln.piece.designation, family: ln.piece.family });
        if (c) ln.piece.catalogId = String(c._id);
        if (c && !ln.piece.family && c.family) ln.piece.family = c.family;
      }
      if (ln.intervenant && ln.intervenant.name) {
        const c = await learn('intervenant', {
          name: ln.intervenant.name, interne: ln.intervenant.type === 'interne'
        });
        if (c) ln.intervenant.id = String(c._id);
      }
      if (ln.intervention) {
        const ic = await AtelierCatalog.findOne({
          kind: 'intervention', nameKey: norm(ln.intervention), parentKey: norm(bon.panneType)
        }).lean();
        if (ic && ic.isVidange) ln.isVidange = true;
      }
    }
  }

  function sanitizeLines(lines) {
    return (Array.isArray(lines) ? lines : []).map(l => ({
      _id: l && l._id && isOid(l._id) ? l._id : undefined,
      intervention: clean(l && l.intervention),
      isVidange: !!(l && l.isVidange),
      intervenant: {
        id: l && l.intervenant && l.intervenant.id ? String(l.intervenant.id) : undefined,
        name: clean(l && l.intervenant && l.intervenant.name),
        type: l && l.intervenant && l.intervenant.type === 'interne' ? 'interne' : 'externe'
      },
      piece: {
        catalogId: l && l.piece && l.piece.catalogId ? String(l.piece.catalogId) : undefined,
        designation: clean(l && l.piece && l.piece.designation),
        family: clean(l && l.piece && l.piece.family),
        ref: clean(l && l.piece && l.piece.ref),
        sn: clean(l && l.piece && l.piece.sn),
        qty: Math.max(1, Number(l && l.piece && l.piece.qty) || 1),
        source: l && l.piece && l.piece.source === 'erp' ? 'erp' : 'externe',
        erpArticleId: l && l.piece && l.piece.erpArticleId ? String(l.piece.erpArticleId) : undefined
      },
      note: clean(l && l.note),
      done: !!(l && l.done)
    })).filter(l => l.intervention || l.piece.designation || l.intervenant.name);
  }

  // Availability sync: bon open → vehicle "en maintenance"; last open bon closed → "disponible"
  async function setAvailability(vehicle, open) {
    try {
      if (!vehicle) return;
      if (vehicle.kind === 'camion' && vehicle.deviceId) {
        if (open) {
          await Truck.updateOne({ deviceId: String(vehicle.deviceId) }, { $set: { situation: 'maintenance' } });
        } else {
          const still = await AtelierBon.countDocuments({
            'vehicle.deviceId': String(vehicle.deviceId), status: { $ne: 'termine' }
          });
          if (still === 0) {
            await Truck.updateOne(
              { deviceId: String(vehicle.deviceId), situation: { $in: ['maintenance', 'panne'] } },
              { $set: { situation: 'disponible' } }
            );
          }
        }
      } else if (vehicle.kind === 'remorque' && vehicle.refId && isOid(vehicle.refId)) {
        if (open) {
          await Trailer.updateOne({ _id: vehicle.refId }, { $set: { status: 'maintenance' } });
        } else {
          const still = await AtelierBon.countDocuments({ 'vehicle.refId': vehicle.refId, status: { $ne: 'termine' } });
          if (still === 0) {
            const t = await Trailer.findById(vehicle.refId).lean();
            if (t && ['maintenance', 'panne'].includes(t.status)) {
              await Trailer.updateOne({ _id: vehicle.refId }, {
                $set: { status: t.attachedTruckDeviceId ? 'attele' : 'disponible' }
              });
            }
          }
        }
      }
    } catch (e) {
      console.error('[Atelier] setAvailability error:', e.message);
    }
  }

  // Vidange reset: a closed bon containing a Vidange-flagged line acknowledges the vidange
  async function applyVidangeReset(bon, kmAtClose, who) {
    const v = bon.vehicle || {};
    const hasVidange = (bon.lines || []).some(l => l.isVidange);
    if (!hasVidange) return { applied: false, reason: 'no_vidange_line' };
    if (v.kind !== 'camion' || !v.deviceId) return { applied: false, reason: 'not_a_gps_truck' };
    const km = Math.round(Number(kmAtClose) || Number(v.kmAtEntry) || 0);
    if (km <= 0) return { applied: false, reason: 'km_missing' };
    const when = new Date();
    const techn = (bon.lines.find(l => l.isVidange && l.intervenant && l.intervenant.name) || { intervenant: {} })
      .intervenant.name || who || '';
    const note = 'Vidange — Atelier Biskra (' + bon.ref + ')';
    await Maintenance.create({
      deviceId: String(v.deviceId), truckName: v.name, type: 'Vidange', odometer: km,
      date: when, exitDate: when, note, technician: techn, status: 'termine',
      location: 'Atelier Biskra', immatriculation: v.plate, chassisNumber: v.chassis
    });
    const ack = await acknowledgeVidange(String(v.deviceId), v.name, km, when.toISOString(), note);
    return { applied: !!ack, km };
  }

  const wrap = fn => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      console.error('[Atelier] ' + req.method + ' ' + req.path + ':', e.message);
      res.status(500).json({ error: e.message });
    }
  };

  // ───────────────────────── CATALOG ─────────────────────────
  app.get('/api/atelier/catalog', checkAccess, wrap(async (req, res) => {
    const { kind, q, parent } = req.query;
    if (!CATALOG_KINDS.includes(kind)) return res.status(400).json({ error: 'kind invalide' });
    const f = { kind, active: true };
    if (q) f.nameKey = new RegExp(escRx(norm(q)));
    if (kind === 'intervention' && parent) f.parentKey = norm(parent);
    const items = await AtelierCatalog.find(f)
      .sort({ usageCount: -1, name: 1 }).limit(Number(req.query.limit) || 200).lean();
    res.json(items);
  }));

  app.post('/api/atelier/catalog', checkAccess, wrap(async (req, res) => {
    const b = req.body || {};
    if (!CATALOG_KINDS.includes(b.kind)) return res.status(400).json({ error: 'kind invalide' });
    if (!clean(b.name)) return res.status(400).json({ error: 'name requis' });
    if (b.kind === 'intervention' && !clean(b.parent)) {
      return res.status(400).json({ error: 'Une intervention doit être liée à un type de panne' });
    }
    const item = await learn(b.kind, b);
    res.json({ success: true, item });
  }));

  app.patch('/api/atelier/catalog/:id', checkAccess, wrap(async (req, res) => {
    if (!isOid(req.params.id)) return res.status(400).json({ error: 'id invalide' });
    const b = req.body || {};
    const set = {};
    if (b.name !== undefined && clean(b.name)) { set.name = clean(b.name); set.nameKey = norm(b.name); }
    ['family', 'phone', 'specialty'].forEach(k => { if (b[k] !== undefined) set[k] = clean(b[k]); });
    ['interne', 'isVidange', 'active'].forEach(k => { if (typeof b[k] === 'boolean') set[k] = b[k]; });
    const before = set.nameKey ? await AtelierCatalog.findById(req.params.id).lean() : null;
    if (before && set.nameKey !== before.nameKey) {
      const dup = await AtelierCatalog.findOne({
        _id: { $ne: before._id }, kind: before.kind, nameKey: set.nameKey, parentKey: before.parentKey || ''
      }).lean();
      if (dup) return res.status(409).json({ error: 'Ce nom existe déjà dans le catalogue' });
    }
    const item = await AtelierCatalog.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!item) return res.status(404).json({ error: 'Introuvable' });
    // Renaming a panne type keeps its interventions attached
    if (before && before.kind === 'panne' && set.nameKey !== before.nameKey) {
      await AtelierCatalog.updateMany(
        { kind: 'intervention', parentKey: before.nameKey },
        { $set: { parent: set.name, parentKey: set.nameKey } }
      );
    }
    res.json({ success: true, item });
  }));

  app.delete('/api/atelier/catalog/:id', checkAccess, wrap(async (req, res) => {
    if (!isOid(req.params.id)) return res.status(400).json({ error: 'id invalide' });
    const item = await AtelierCatalog.findByIdAndDelete(req.params.id);
    if (item && item.kind === 'panne') {
      await AtelierCatalog.deleteMany({ kind: 'intervention', parentKey: item.nameKey });
    }
    res.json({ success: true });
  }));

  app.get('/api/atelier/settings', checkAccess, wrap(async (req, res) => {
    const s = await AtelierCatalog.findOne({ kind: 'setting', nameKey: 'latedays' }).lean();
    res.json({ lateDays: s && Number(s.value) > 0 ? Number(s.value) : 3 });
  }));

  app.put('/api/atelier/settings', checkAccess, wrap(async (req, res) => {
    const n = Math.max(1, Math.min(60, parseInt((req.body || {}).lateDays, 10) || 3));
    const q = { kind: 'setting', nameKey: 'latedays', parentKey: '' };
    await AtelierCatalog.findOneAndUpdate(
      q, { $set: { name: 'lateDays', value: n }, $setOnInsert: q }, { upsert: true }
    );
    res.json({ success: true, lateDays: n });
  }));

  // ───────────────────────── VEHICLES (unified picker) ─────────────────────────
  app.get('/api/atelier/vehicles', checkAccess, wrap(async (req, res) => {
    const q = clean(req.query.q);
    const rx = q ? new RegExp(escRx(q), 'i') : null;
    const out = [];
    const trucks = await Truck.find(rx ? {
      $or: [{ truckName: rx }, { immatriculation: rx }, { chassisNumber: rx }, { trailer: rx }]
    } : {}).limit(300).lean();
    trucks.forEach(t => out.push({
      kind: 'camion', refId: String(t._id), deviceId: String(t.deviceId || ''),
      plate: t.immatriculation || t.truckName || '', name: t.truckName || '',
      chassis: t.chassisNumber || '', attachedTrailer: t.trailer || '', trailerType: t.trailerType || '',
      driver: t.driverName || '', situation: t.situation || ''
    }));
    const trailers = await Trailer.find(rx ? {
      $or: [{ immatriculation: rx }, { trailerId: rx }, { attachedTruckName: rx }, { type: rx }]
    } : {}).limit(300).lean();
    trailers.forEach(t => out.push({
      kind: 'remorque', refId: String(t._id), deviceId: '',
      plate: t.immatriculation || t.trailerId || '', name: (t.type || 'Remorque') + (t.brand ? ' ' + t.brand : ''),
      chassis: '', attachedTrailer: '', attachedTruck: t.attachedTruckName || '', situation: t.status || ''
    }));
    const lights = await LightVehicle.find(Object.assign({ active: true }, rx ? {
      $or: [{ plate: rx }, { name: rx }, { brand: rx }, { assignedTo: rx }]
    } : {})).limit(200).lean();
    lights.forEach(v => out.push({
      kind: 'vehicule', refId: String(v._id), deviceId: '', plate: v.plate,
      name: v.name || [v.brand, v.type].filter(Boolean).join(' '), chassis: v.chassis || '',
      attachedTrailer: '', assignedTo: v.assignedTo || '', situation: ''
    }));
    res.json(out);
  }));

  app.post('/api/atelier/vehicles', checkAccess, wrap(async (req, res) => {
    const b = req.body || {};
    const plate = clean(b.plate);
    if (!plate) return res.status(400).json({ error: 'Immatriculation requise' });
    const doc = await LightVehicle.findOneAndUpdate(
      { plateKey: norm(plate) },
      {
        $set: {
          plate, name: clean(b.name), brand: clean(b.brand), type: clean(b.type) || 'Véhicule léger',
          assignedTo: clean(b.assignedTo), chassis: clean(b.chassis), active: true
        },
        $setOnInsert: { plateKey: norm(plate) }
      },
      { upsert: true, new: true }
    );
    res.json({ success: true, vehicle: doc });
  }));

  // ───────────────────────── BONS ─────────────────────────
  function buildVehicle(v) {
    v = v || {};
    return {
      kind: ['camion', 'remorque', 'vehicule'].includes(v.kind) ? v.kind : 'camion',
      refId: v.refId ? String(v.refId) : undefined,
      deviceId: v.deviceId ? String(v.deviceId) : undefined,
      plate: clean(v.plate), name: clean(v.name), chassis: clean(v.chassis),
      kmAtEntry: Math.max(0, Math.round(Number(v.kmAtEntry) || 0)),
      attachedTrailer: clean(v.attachedTrailer)
    };
  }

  app.get('/api/atelier/bons', checkAccess, wrap(async (req, res) => {
    const f = {};
    const { status, kind, q, from, to, intervenant } = req.query;
    if (status && status !== 'all') {
      f.status = status === 'actifs' ? { $ne: 'termine' } : status;
    }
    if (kind && kind !== 'all') f['vehicle.kind'] = kind;
    if (intervenant) f['lines.intervenant.name'] = new RegExp('^' + escRx(intervenant) + '$', 'i');
    if (from || to) {
      f.openedAt = {};
      if (from) f.openedAt.$gte = new Date(from);
      if (to) f.openedAt.$lte = new Date(to);
    }
    if (q) {
      const rx = new RegExp(escRx(clean(q)), 'i');
      f.$or = [
        { ref: rx }, { 'vehicle.plate': rx }, { 'vehicle.name': rx }, { panneType: rx },
        { 'lines.intervention': rx }, { 'lines.piece.designation': rx }, { 'lines.piece.sn': rx },
        { 'lines.piece.ref': rx }, { 'lines.intervenant.name': rx }
      ];
    }
    const bons = await AtelierBon.find(f).sort({ openedAt: -1 }).limit(Math.min(5000, Number(req.query.limit) || 1000)).lean();
    res.json(bons);
  }));

  app.get('/api/atelier/bons/:id', checkAccess, wrap(async (req, res) => {
    const id = req.params.id;
    const bon = await AtelierBon.findOne(isOid(id) ? { $or: [{ _id: id }, { ref: id }] } : { ref: id }).lean();
    if (!bon) return res.status(404).json({ error: 'Bon introuvable' });
    res.json(bon);
  }));

  app.post('/api/atelier/bons', checkAccess, wrap(async (req, res) => {
    const b = req.body || {};
    const vehicle = buildVehicle(b.vehicle);
    if (!vehicle.plate && !vehicle.name) return res.status(400).json({ error: 'Véhicule requis' });
    if (!clean(b.panneType)) return res.status(400).json({ error: 'Type de panne requis' });
    const openedAt = b.openedAt ? new Date(b.openedAt) : new Date();
    const year = openedAt.getFullYear();
    const bon = new AtelierBon({
      ref: await nextRef(year), year, vehicle, panneType: clean(b.panneType),
      description: clean(b.description), status: 'ouvert', openedAt,
      statusHistory: [{ status: 'ouvert', at: openedAt, by: clean(b.by) }],
      lines: sanitizeLines(b.lines), createdBy: clean(b.by)
    });
    await learnFromBon(bon);
    await bon.save();
    await setAvailability(vehicle, true);
    res.json({ success: true, bon: bon.toObject() });
  }));

  app.put('/api/atelier/bons/:id', checkAccess, wrap(async (req, res) => {
    const bon = await AtelierBon.findById(req.params.id);
    if (!bon) return res.status(404).json({ error: 'Bon introuvable' });
    const b = req.body || {};
    if (b.panneType !== undefined && clean(b.panneType)) bon.panneType = clean(b.panneType);
    if (b.description !== undefined) bon.description = clean(b.description);
    if (b.lines !== undefined) bon.lines = sanitizeLines(b.lines);
    if (b.openedAt) bon.openedAt = new Date(b.openedAt);
    if (b.vehicle && b.vehicle.kmAtEntry !== undefined) {
      bon.vehicle.kmAtEntry = Math.max(0, Math.round(Number(b.vehicle.kmAtEntry) || 0));
    }
    if (b.vehicle && b.vehicle.attachedTrailer !== undefined) bon.vehicle.attachedTrailer = clean(b.vehicle.attachedTrailer);
    await learnFromBon(bon);
    await bon.save();
    res.json({ success: true, bon: bon.toObject() });
  }));

  app.patch('/api/atelier/bons/:id/status', checkAccess, wrap(async (req, res) => {
    const bon = await AtelierBon.findById(req.params.id);
    if (!bon) return res.status(404).json({ error: 'Bon introuvable' });
    const b = req.body || {};
    if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'Statut invalide' });
    if (b.status === bon.status) return res.json({ success: true, bon: bon.toObject(), vidange: null });
    const wasClosed = bon.status === 'termine';
    const now = b.at ? new Date(b.at) : new Date();
    bon.status = b.status;
    bon.statusHistory.push({ status: b.status, at: now, by: clean(b.by) });
    let vidange = null;
    if (b.status === 'termine') {
      bon.closedAt = now;
      bon.lines.forEach(l => { l.done = true; });
      bon.erpSync = { status: 'pending', lastAt: bon.erpSync && bon.erpSync.lastAt, erpBtRef: bon.erpSync && bon.erpSync.erpBtRef, error: '' };
      if (!bon.vidangeReset) {
        if (b.skipVidange === true) {
          vidange = { applied: false, reason: 'skipped' };
        } else {
          try {
            vidange = await applyVidangeReset(bon, b.kmAtClose, clean(b.by));
            if (vidange.applied) bon.vidangeReset = true;
          } catch (e) {
            console.error('[Atelier] applyVidangeReset error:', e.message);
            vidange = { applied: false, reason: 'error' };
          }
        }
      }
    } else {
      bon.closedAt = undefined;
    }
    await bon.save();
    if (b.status === 'termine') await setAvailability(bon.vehicle, false);
    else if (wasClosed) await setAvailability(bon.vehicle, true);
    res.json({ success: true, bon: bon.toObject(), vidange });
  }));

  app.delete('/api/atelier/bons/:id', checkAccess, wrap(async (req, res) => {
    const bon = await AtelierBon.findByIdAndDelete(req.params.id);
    if (bon && bon.status !== 'termine') await setAvailability(bon.vehicle, false);
    res.json({ success: true });
  }));

  // Vehicle history (all past bons of one vehicle, by plate or refId)
  app.get('/api/atelier/vehicle-history', checkAccess, wrap(async (req, res) => {
    const { plate, refId } = req.query;
    if (!plate && !refId) return res.status(400).json({ error: 'plate ou refId requis' });
    const or = [];
    if (plate) or.push({ 'vehicle.plate': new RegExp('^' + escRx(clean(plate)) + '$', 'i') });
    if (refId) or.push({ 'vehicle.refId': String(refId) });
    const bons = await AtelierBon.find({ $or: or }).sort({ openedAt: -1 }).lean();
    const snMap = [];
    bons.forEach(bn => (bn.lines || []).forEach(l => {
      if (l.piece && (l.piece.sn || l.piece.designation)) {
        snMap.push({
          bonRef: bn.ref, date: bn.closedAt || bn.openedAt, designation: l.piece.designation,
          family: l.piece.family, ref: l.piece.ref, sn: l.piece.sn, qty: l.piece.qty
        });
      }
    }));
    let repeat = false;
    for (let i = 0; i < bons.length - 1; i++) {
      if (new Date(bons[i].openedAt) - new Date(bons[i + 1].openedAt) <= 30 * DAY_MS) { repeat = true; break; }
    }
    res.json({ bons, pieces: snMap, repeatBreakdown: repeat, total: bons.length });
  }));

  // ───────────────────────── KPIs ─────────────────────────
  function waitPartMs(bon, nowMs) {
    const h = bon.statusHistory || [];
    const end = bon.closedAt ? new Date(bon.closedAt).getTime() : nowMs;
    let total = 0;
    for (let i = 0; i < h.length; i++) {
      if (h[i].status !== 'en_attente_piece') continue;
      const s = new Date(h[i].at).getTime();
      const e = i + 1 < h.length ? new Date(h[i + 1].at).getTime() : end;
      if (e > s) total += e - s;
    }
    return total;
  }

  function topN(map, n, keyName) {
    return Object.keys(map).map(k => Object.assign({ [keyName]: k }, map[k]))
      .sort((a, b) => b.count - a.count).slice(0, n);
  }

  async function computeKpis() {
    const s = await AtelierCatalog.findOne({ kind: 'setting', nameKey: 'latedays' }).lean();
    const lateDays = s && Number(s.value) > 0 ? Number(s.value) : 3;
    const bons = await AtelierBon.find({}).lean();
    const nowMs = Date.now();
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();

    const counts = { ouvert: 0, en_cours: 0, en_attente_piece: 0, termine: 0 };
    const month = { ouvert: 0, en_cours: 0, en_attente_piece: 0, termine: 0, total: 0 };
    const down = [], late = [];
    let closedCount = 0, closedMs = 0, waitCount = 0, waitMs = 0;
    const perVehicle = {}, pannes = {}, intervenants = {}, pieces = {}, byPlate = {};

    bons.forEach(b => {
      const opened = new Date(b.openedAt).getTime();
      const end = b.closedAt ? new Date(b.closedAt).getTime() : nowMs;
      const dur = Math.max(0, end - opened);
      counts[b.status] = (counts[b.status] || 0) + 1;
      if (opened >= monthStart) { month[b.status]++; month.total++; }

      const plate = (b.vehicle && (b.vehicle.plate || b.vehicle.name)) || '—';
      const pv = perVehicle[plate] || (perVehicle[plate] = { count: 0, ms: 0, kind: b.vehicle && b.vehicle.kind });
      pv.count++; pv.ms += dur;
      (byPlate[plate] || (byPlate[plate] = [])).push(opened);

      const pn = b.panneType || '—';
      (pannes[pn] || (pannes[pn] = { count: 0 })).count++;

      if (b.status !== 'termine') {
        const ageDays = (nowMs - opened) / DAY_MS;
        const row = {
          ref: b.ref, id: String(b._id), plate, name: b.vehicle && b.vehicle.name, kind: b.vehicle && b.vehicle.kind,
          panneType: b.panneType, status: b.status, openedAt: b.openedAt, ageDays: Math.round(ageDays * 10) / 10
        };
        down.push(row);
        if (ageDays > lateDays) late.push(row);
      } else {
        closedCount++; closedMs += dur;
      }
      const w = waitPartMs(b, nowMs);
      if (w > 0) { waitCount++; waitMs += w; }

      const seen = {};
      (b.lines || []).forEach(l => {
        const nm = l.intervenant && l.intervenant.name;
        if (nm) {
          const it = intervenants[nm] || (intervenants[nm] = { count: 0, lines: 0, closed: 0, closedMs: 0, type: l.intervenant.type });
          it.lines++;
          if (!seen[nm]) { seen[nm] = true; it.count++; if (b.status === 'termine') { it.closed++; it.closedMs += dur; } }
        }
        const pd = l.piece && l.piece.designation;
        if (pd) {
          const pc = pieces[pd] || (pieces[pd] = { count: 0, family: l.piece.family || '' });
          pc.count += l.piece.qty || 1;
        }
      });
    });

    const repeat = [];
    Object.keys(byPlate).forEach(p => {
      const t = byPlate[p].sort((a, b) => a - b);
      let n = 0;
      for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] <= 30 * DAY_MS) n++;
      if (n > 0) repeat.push({ plate: p, bons: t.length, repeats: n });
    });
    repeat.sort((a, b) => b.repeats - a.repeats);

    return {
      lateDays, counts, month, downNow: down.sort((a, b) => b.ageDays - a.ageDays), late,
      vehiclesDown: new Set(down.map(d => d.plate)).size,
      mttrDays: closedCount ? Math.round(closedMs / closedCount / DAY_MS * 10) / 10 : 0,
      waitPartAvgDays: waitCount ? Math.round(waitMs / waitCount / DAY_MS * 10) / 10 : 0,
      daysDownPerVehicle: Object.keys(perVehicle).map(p => ({
        plate: p, kind: perVehicle[p].kind, bons: perVehicle[p].count, days: Math.round(perVehicle[p].ms / DAY_MS * 10) / 10
      })).sort((a, b) => b.days - a.days).slice(0, 15),
      topPannes: topN(pannes, 10, 'panne'),
      repeatBreakdowns: repeat.slice(0, 15),
      intervenants: Object.keys(intervenants).map(n => ({
        name: n, type: intervenants[n].type, bons: intervenants[n].count, interventions: intervenants[n].lines,
        avgResolutionDays: intervenants[n].closed ? Math.round(intervenants[n].closedMs / intervenants[n].closed / DAY_MS * 10) / 10 : null
      })).sort((a, b) => b.bons - a.bons),
      topPieces: topN(pieces, 10, 'designation'),
      totalBons: bons.length
    };
  }

  app.get('/api/atelier/kpis', checkAccess, wrap(async (req, res) => {
    res.json(await computeKpis());
  }));

  // Overdue alerts: open bons older than the late threshold (lightweight, polled by the UI)
  app.get('/api/atelier/alerts', checkAccess, wrap(async (req, res) => {
    const s = await AtelierCatalog.findOne({ kind: 'setting', nameKey: 'latedays' }).lean();
    const lateDays = s && Number(s.value) > 0 ? Number(s.value) : 3;
    const bons = await AtelierBon.find({ status: { $ne: 'termine' } })
      .select('ref vehicle.plate vehicle.name vehicle.kind panneType status openedAt').lean();
    const nowMs = Date.now();
    const late = bons.map(b => ({
      ref: b.ref, id: String(b._id),
      plate: (b.vehicle && (b.vehicle.plate || b.vehicle.name)) || '—',
      kind: b.vehicle && b.vehicle.kind, panneType: b.panneType, status: b.status,
      openedAt: b.openedAt, ageDays: Math.round((nowMs - new Date(b.openedAt).getTime()) / DAY_MS * 10) / 10
    })).filter(r => r.ageDays > lateDays).sort((a, b) => b.ageDays - a.ageDays);
    res.json({ lateDays, openCount: bons.length, count: late.length, late });
  }));

  // ───────────────────────── ERP INTEGRATION (API key) ─────────────────────────
  function safeEq(a, b) {
    const A = Buffer.from(String(a)), B = Buffer.from(String(b));
    return A.length === B.length && crypto.timingSafeEqual(A, B);
  }

  // Accepts: header x-api-key  |  Authorization: Bearer <key>  |  ?token=<key>
  async function integrationAuth(req, res, next) {
    const authz = String(req.headers['authorization'] || '');
    const bearer = /^Bearer\s+(.+)$/i.test(authz) ? authz.replace(/^Bearer\s+/i, '').trim() : '';
    const tok = req.headers['x-api-key'] || bearer || req.query.token;
    if (!tok) return res.status(401).json({ error: 'Clé API manquante (header x-api-key)' });
    try {
      const envTok = process.env.ERP_INTEGRATION_TOKEN;
      if (envTok && safeEq(tok, envTok)) return next();
      const doc = await ApiKey.findOne({ token: String(tok) }).lean();
      if (!doc) return res.status(403).json({ error: 'Clé API invalide ou révoquée' });
      next();
    } catch (e) {
      res.status(500).json({ error: 'Auth Error' });
    }
  }

  function shapeBon(b) {
    return {
      ref: b.ref, vehicle: b.vehicle, panneType: b.panneType, description: b.description,
      status: b.status, openedAt: b.openedAt, closedAt: b.closedAt, statusHistory: b.statusHistory,
      lines: (b.lines || []).map(l => ({
        intervention: l.intervention, intervenant: l.intervenant && l.intervenant.name,
        intervenantType: l.intervenant && l.intervenant.type, isVidange: l.isVidange,
        piece: l.piece
      })),
      erpSync: b.erpSync
    };
  }

  // Connectivity / key check for the ERP
  app.get('/api/integration/ping', integrationAuth, (req, res) => {
    res.json({ ok: true, service: 'fleet-atelier', time: new Date().toISOString() });
  });

  // Closed bons with pieces/SN, for the ERP to pull
  // ?since=ISO (closedAt >=)  &pending=1 (not yet acked)  &limit=1..1000  &skip=N
  app.get('/api/integration/bons', integrationAuth, wrap(async (req, res) => {
    const f = { status: 'termine' };
    if (req.query.since) {
      const d = new Date(req.query.since);
      if (isNaN(d.getTime())) return res.status(400).json({ error: 'Paramètre since invalide (ISO 8601 attendu)' });
      f.closedAt = { $gte: d };
    }
    if (req.query.pending === '1') f['erpSync.status'] = { $ne: 'synced' };
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 1000));
    const skip = Math.max(0, parseInt(req.query.skip, 10) || 0);
    const total = await AtelierBon.countDocuments(f);
    const bons = await AtelierBon.find(f).sort({ closedAt: 1, _id: 1 }).skip(skip).limit(limit).lean();
    res.json({ total, count: bons.length, skip, limit, bons: bons.map(shapeBon) });
  }));

  // One bon by reference (BR-YYYY-####)
  app.get('/api/integration/bons/:ref', integrationAuth, wrap(async (req, res) => {
    const bon = await AtelierBon.findOne({ ref: String(req.params.ref) }).lean();
    if (!bon) return res.status(404).json({ error: 'Bon introuvable' });
    res.json(shapeBon(bon));
  }));

  // Fleet master list (camions + remorques + véhicules légers) for ERP Fleet sync
  app.get('/api/integration/vehicles', integrationAuth, wrap(async (req, res) => {
    const out = [];
    (await Truck.find({}).lean()).forEach(t => out.push({
      kind: 'camion', externalId: String(t.deviceId || t._id), plate: t.immatriculation || '', name: t.truckName || '',
      chassis: t.chassisNumber || '', trailer: t.trailer || '', driver: t.driverName || ''
    }));
    (await Trailer.find({}).lean()).forEach(t => out.push({
      kind: 'remorque', externalId: String(t.trailerId || t._id), plate: t.immatriculation || '',
      name: t.type || 'Remorque', chassis: '', trailer: '', driver: ''
    }));
    (await LightVehicle.find({ active: true }).lean()).forEach(v => out.push({
      kind: 'vehicule', externalId: String(v._id), plate: v.plate, name: v.name || v.brand || '',
      chassis: v.chassis || '', trailer: '', driver: v.assignedTo || ''
    }));
    const kind = String(req.query.kind || '').toLowerCase();
    const list = ['camion', 'remorque', 'vehicule'].includes(kind) ? out.filter(v => v.kind === kind) : out;
    res.json({ count: list.length, vehicles: list });
  }));

  // ERP acknowledges it has processed the bon (stock deduction / bon de travail created).
  // Body: { erpBtRef?: string, status?: 'synced'|'failed', error?: string }
  // Only closed bons can be acknowledged. Idempotent.
  app.post('/api/integration/bons/:ref/ack', integrationAuth, wrap(async (req, res) => {
    const b = req.body || {};
    const st = b.status == null ? 'synced' : String(b.status);
    if (st !== 'synced' && st !== 'failed') return res.status(400).json({ error: "status doit être 'synced' ou 'failed'" });
    const bon = await AtelierBon.findOne({ ref: String(req.params.ref) });
    if (!bon) return res.status(404).json({ error: 'Bon introuvable' });
    if (bon.status !== 'termine') return res.status(409).json({ error: 'Bon non terminé — ack impossible', status: bon.status });
    bon.erpSync = {
      status: st,
      lastAt: new Date(),
      erpBtRef: clean(b.erpBtRef) || (bon.erpSync && bon.erpSync.erpBtRef) || '',
      error: st === 'failed' ? clean(b.error).slice(0, 500) : ''
    };
    await bon.save();
    res.json({ success: true, ref: bon.ref, erpSync: bon.erpSync });
  }));

  console.log('✅ Atelier Biskra routes mounted (/api/atelier/*, /api/integration/*)');
};
})();

// ─── SUBMODULE: vidange-smart-routes.js ───────────────────────────────────────────────────
const _vidangeSmartMod = (() => {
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

return { registerRoutes };
})();

// ─── SUBMODULE: demande-service-docx.js ───────────────────────────────────────────────────
const _demandeServiceMod = (() => {
/**
 * demande-service-docx.js — Exact 1-page .docx generator for "DEMANDE DE SERVICE"
 *
 * Strictly preserves templates/demande_service_template.docx (header, logos, borders, signature box)
 * while applying:
 *   - Clean Times New Roman (majorBidi) 12pt bold font + Left-to-Right alignment in DESIGNATION
 *   - Closest scheduled Vidange pack km computed from the truck's General/Fleet Rule (getTruckConfig)
 *   - Fleet business rule: in vidange period -> Vidange; outside vidange period -> Plaquettes de Frein
 *     (unless manually set to Maintenance Générale or another specific single prestation)
 *   - Strictly ONE single prestation per DA and strictly ONE single A4 page.
 */
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

const TEMPLATE_PATH = path.join(__dirname, 'templates', 'demande_service_template.docx');

function xmlEsc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatKmSpaces(km) {
  const n = Math.round(Number(km) || 0);
  if (n <= 0) return '……';
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function closestVidangePackKm(odometerKm, cfg) {
  const odo = Math.round(Number(odometerKm) || 0);
  const startRaw = cfg && cfg.vidangeStartKm !== undefined && cfg.vidangeStartKm !== null ? parseInt(cfg.vidangeStartKm, 10) : 5000;
  const rotRaw = cfg && cfg.vidangeRotationKm !== undefined && cfg.vidangeRotationKm !== null ? parseInt(cfg.vidangeRotationKm, 10) : 25000;
  const startKm = Number.isFinite(startRaw) && startRaw >= 0 ? startRaw : 5000;
  const rotKm = Number.isFinite(rotRaw) && rotRaw >= 0 ? rotRaw : 25000;

  if (rotKm > 0) {
    if (odo <= 0) return startKm > 0 ? startKm : rotKm;
    if (odo <= startKm) return startKm > 0 ? startKm : rotKm;
    const k = Math.max(0, Math.round((odo - startKm) / rotKm));
    const pack = startKm + k * rotKm;
    return pack > 0 ? pack : rotKm;
  }

  if (cfg && cfg.vidangeMilestones) {
    const list = (Array.isArray(cfg.vidangeMilestones) ? cfg.vidangeMilestones : String(cfg.vidangeMilestones).split(','))
      .map((x) => parseInt(String(x).trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (list.length && odo > 0) {
      return list.reduce((best, m) => Math.abs(m - odo) < Math.abs(best - odo) ? m : best, list[0]);
    }
    if (list.length) return list[0];
  }
  return odo > 0 ? Math.round(odo / 5000) * 5000 : 25000;
}

function formatDateDDMMYYYY(d) {
  const dt = d ? new Date(d) : new Date();
  const valid = !isNaN(dt.getTime()) ? dt : new Date();
  const dd = String(valid.getDate()).padStart(2, '0');
  const mm = String(valid.getMonth() + 1).padStart(2, '0');
  const yyyy = String(valid.getFullYear());
  return { formatted: `${dd}/${mm}/${yyyy}`, fileTag: `${dd}-${mm}-${yyyy}`, year: yyyy };
}

function formatTractorLabel(truckName, chassisNumber) {
  const raw = String(truckName || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!raw) return 'TRACTEUR MAN';
  if (/^TRACTEUR\b/.test(raw)) return raw;
  if (/\b(HOWO|MAN|RENAULT|VOLVO|SCANIA|MERCEDES|ACTROS|IVECO|SHACMAN|DAF|SINOTRUK)\b/.test(raw)) {
    return `TRACTEUR ${raw}`;
  }
  const ch = String(chassisNumber || '').trim().toUpperCase();
  if (ch.startsWith('LZZ')) return `TRACTEUR HOWO ${raw}`;
  return `TRACTEUR MAN ${raw}`;
}

function resolveEffectiveType(src, truckCfg, calculateVidangeStatus, skipUntilKm) {
  const raw = String(src.type || '').trim();
  if (/vidange/i.test(raw)) return 'Vidange';
  if (/plaquette|frein/i.test(raw)) return 'Plaquettes de Frein';
  // Apply fleet rule to unverified legacy auto-detected "Maintenance Générale":
  // if in vidange period -> Vidange; otherwise (95% of visits) -> Plaquettes de Frein
  if (src.isAuto && !src.verified && (!raw || /^maintenance(\s*g[eé]n[eé]rale)?$/i.test(raw))) {
    if (calculateVidangeStatus && Number(src.odometer) > 0) {
      try {
        const vs = calculateVidangeStatus(Number(src.odometer), truckCfg, skipUntilKm || null);
        if (vs && vs.alert) return 'Vidange';
      } catch (_) { /* ignore */ }
    }
    return 'Plaquettes de Frein';
  }
  return raw || 'Plaquettes de Frein';
}

function buildDesignationTitle(effectiveType, odometerKm, truckName, chassisNumber, truckCfg, customDesignation) {
  if (customDesignation && String(customDesignation).trim()) {
    return String(customDesignation).trim().toUpperCase();
  }
  const tractor = formatTractorLabel(truckName, chassisNumber);
  const t = String(effectiveType || 'Vidange').trim();
  if (/vidange/i.test(t)) {
    const packKm = closestVidangePackKm(odometerKm, truckCfg);
    return `VIDANGE PERIODIQUE ${formatKmSpaces(packKm)} KM POUR ${tractor}`;
  }
  if (/plaquette|frein/i.test(t)) {
    return `F/P PLAQUETTE DU FREIN POUR ${tractor}`;
  }
  if (/^maintenance(\s*g[eé]n[eé]rale)?$/i.test(t)) {
    return `MAINTENANCE GENERALE POUR ${tractor}`;
  }
  if (/pneu/i.test(t)) return `F/P PNEUMATIQUES POUR ${tractor}`;
  if (/filtre/i.test(t)) return `F/P FILTRES POUR ${tractor}`;
  if (/batterie/i.test(t)) return `F/P BATTERIE POUR ${tractor}`;
  const cleanUpper = t.replace(/^remplacement\s+(de\s+|des\s+|du\s+)?/i, '').trim().toUpperCase();
  if (/^F\/P\b/.test(cleanUpper)) return `${cleanUpper} POUR ${tractor}`;
  return `F/P ${cleanUpper} POUR ${tractor}`;
}

function estimateVisualLines(text) {
  const len = String(text || '').length;
  return len <= 0 ? 1 : Math.max(1, Math.ceil(len / 44));
}

function safeFilePart(s) {
  return String(s || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'CAMION';
}

function buildFileName(effectiveType, truckName, deviceId, dateObj) {
  const t = String(effectiveType || 'Vidange');
  const kind = /vidange/i.test(t) ? 'VIDANGE' : (/plaquette|frein/i.test(t) ? 'PLAQUETTE' : safeFilePart(t.toUpperCase()).slice(0, 14));
  const truck = safeFilePart(truckName || deviceId || 'TRACTEUR');
  return `DA_${kind}_${truck}_${dateObj.fileTag}.docx`;
}

async function generateDocxBuffer(data) {
  if (!fs.existsSync(TEMPLATE_PATH)) {
    throw new Error('Modèle introuvable : templates/demande_service_template.docx');
  }
  const templateBuf = fs.readFileSync(TEMPLATE_PATH);
  const zip = await JSZip.loadAsync(templateBuf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('word/document.xml manquant dans le modèle');

  let xml = await docFile.async('string');

  const dInfo = formatDateDDMMYYYY(data.date);
  const refPrefix = (data.refNum && String(data.refNum).trim()) ? String(data.refNum).trim() : '……';
  const immVal = (data.immatriculation && String(data.immatriculation).trim()) ? String(data.immatriculation).trim().toUpperCase() : '…………………';
  const chasVal = (data.chassisNumber && String(data.chassisNumber).trim()) ? String(data.chassisNumber).trim().toUpperCase() : '…………………';
  const effectiveType = data.effectiveType || data.type || 'Vidange';
  const desigTitle = buildDesignationTitle(effectiveType, data.odometer, data.truckName, chasVal, data.truckConfig, data.customDesignation);

  const immLine = `IMMATRICLUE\u00A0: ${immVal}`;
  const chasLine = `NUMERO DE CHASIS\u00A0: ${chasVal}`;

  // 1) Replace Réf + Date paragraph (paraId="0CB93506")
  const refSpaces = '                                                                                                                 ';
  const refParaXml =
    `<w:p w14:paraId="0CB93506" w14:textId="77777777" w:rsidR="0082395F" w:rsidRDefault="00674800" w:rsidP="009A4BD4">` +
    `<w:pPr><w:jc w:val="center"/><w:rPr><w:rFonts w:asciiTheme="majorBidi" w:hAnsiTheme="majorBidi" w:cstheme="majorBidi"/><w:b/><w:bCs/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>` +
    `<w:r><w:rPr><w:rFonts w:asciiTheme="majorBidi" w:hAnsiTheme="majorBidi" w:cstheme="majorBidi"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">Réf\u00A0:  ${xmlEsc(refPrefix)}/DG/${xmlEsc(dInfo.year)}${refSpaces}</w:t></w:r>` +
    `<w:r w:rsidR="00DE2EE0" w:rsidRPr="00EB0F05"><w:rPr><w:rFonts w:asciiTheme="majorBidi" w:hAnsiTheme="majorBidi" w:cstheme="majorBidi"/><w:b/><w:bCs/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">Le : ${xmlEsc(dInfo.formatted)}</w:t></w:r>` +
    `</w:p>`;
  xml = xml.replace(/<w:p [^>]*w14:paraId="0CB93506"[\s\S]*?<\/w:p>/, () => refParaXml);

  // 2) Set DESIGNATION body cell vertical alignment to top (left-to-right reading, not centered in middle)
  xml = xml.replace(
    /<w:tc><w:tcPr><w:tcW w:w="6379" w:type="dxa"\s*\/><w:vAlign w:val="center"\s*\/><\/w:tcPr>/,
    '<w:tc><w:tcPr><w:tcW w:w="6379" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>'
  );

  // 3) Replace Designation paragraphs: crisp Times New Roman 12pt Bold, Left-to-Right (jc="left", bidi="0", left indent 140 dxa)
  const rPrXml =
    `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:asciiTheme="majorBidi" w:hAnsiTheme="majorBidi" w:cstheme="majorBidi"/>` +
    `<w:b/><w:bCs/><w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/>`;
  const makeDesigPara = (paraId, text, spaceBefore) =>
    `<w:p w14:paraId="${paraId}" w14:textId="77777777">` +
    `<w:pPr><w:bidi w:val="0"/><w:spacing w:before="${spaceBefore || 20}" w:after="20"/><w:ind w:left="140"/><w:jc w:val="left"/><w:rPr>${rPrXml}</w:rPr></w:pPr>` +
    `<w:r><w:rPr>${rPrXml}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;

  xml = xml.replace(/<w:p [^>]*w14:paraId="63C0384E"[\s\S]*?<\/w:p>/, () => makeDesigPara('63C0384E', desigTitle, 140));
  xml = xml.replace(/<w:p [^>]*w14:paraId="21219AF0"[\s\S]*?<\/w:p>/, () =>
    `<w:p w14:paraId="21219AF0" w14:textId="2141A62E"><w:pPr><w:spacing w:before="20" w:after="20"/><w:jc w:val="left"/><w:rPr><w:sz w:val="20"/></w:rPr></w:pPr></w:p>`
  );
  xml = xml.replace(/<w:p [^>]*w14:paraId="6E910701"[\s\S]*?<\/w:p>/, () => makeDesigPara('6E910701', immLine, 20));
  xml = xml.replace(/<w:p [^>]*w14:paraId="5359DD64"[\s\S]*?<\/w:p>/, () => makeDesigPara('5359DD64', chasLine, 20));

  // 4) Strict 1-page guarantee: keep exact spacer budget so the whole form + signatures fit on 1 page
  const usedVisualLines = estimateVisualLines(desigTitle) + estimateVisualLines(immLine) + estimateVisualLines(chasLine);
  const spacersToDrop = Math.min(10, Math.max(2, (usedVisualLines - 3) + 2));
  const emptySpacerIds = ['14EE0C2D', '57EB955E', '29C8DBC9', '3BD36DF2', '0065876C', '090DD0FD', '07CE68E3', '26223997', '5094B34A', '15F0BABE'];
  for (let i = 0; i < spacersToDrop && i < emptySpacerIds.length; i++) {
    xml = xml.replace(new RegExp(`<w:p [^>]*w14:paraId="${emptySpacerIds[i]}"[\\s\\S]*?<\\/w:p>`), '');
  }

  // Shrink trailing body paragraph after signature table so it never pushes onto Page 2
  xml = xml.replace(
    /<w:p [^>]*w14:paraId="68BDDE16"[\s\S]*?<\/w:p>/,
    '<w:p w14:paraId="68BDDE16" w14:textId="77777777"><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr></w:p>'
  );

  zip.file('word/document.xml', xml);
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return {
    buffer,
    filename: buildFileName(effectiveType, data.truckName, data.deviceId, dInfo),
    designation: desigTitle,
    effectiveType,
    dateFormatted: dInfo.formatted
  };
}

async function resolveEntryData(item, deps) {
  const { Maintenance, Truck, getTruckConfig, calculateVidangeStatus, getSettings } = deps;
  let doc = null;
  if (item && (item.id || item._id) && Maintenance) {
    try { doc = await Maintenance.findById(item.id || item._id).lean(); } catch (_) { /* ignore */ }
  }
  const src = Object.assign({}, doc || {}, item || {});
  if (doc) {
    const rawSt = String(doc.status || 'en_cours').toLowerCase();
    const isCancel = rawSt === 'annule' || rawSt === 'annulé' || rawSt === 'cancelled';
    const isOpen = !(rawSt === 'termine' || rawSt === 'terminé' || rawSt === 'done' || rawSt === 'completed') && !isCancel;
    const ageDays = (Date.now() - new Date(doc.date || doc.createdAt || 0).getTime()) / 86400000;
    if (isCancel) throw new Error('Intervention annulée — téléchargement DA (.docx) désactivé.');
    if (isOpen || (doc.isAuto && !doc.verified && ageDays <= 30)) {
      throw new Error('Veuillez valider cette intervention dans "À valider" avant de télécharger la DA (.docx) depuis le Journal.');
    }
    if (item.type === undefined) src.type = doc.type;
    if (item.odometer === undefined) src.odometer = doc.odometer;
    if (item.date === undefined) src.date = doc.date;
    if (item.truckName === undefined) src.truckName = doc.truckName;
    if (item.deviceId === undefined) src.deviceId = doc.deviceId;
    if (item.isAuto === undefined) src.isAuto = doc.isAuto;
    if (item.verified === undefined) src.verified = doc.verified;
  }

  let dbTruck = null;
  if (Truck && (src.deviceId || src.truckName)) {
    try {
      dbTruck = await Truck.findOne({
        $or: [
          ...(src.deviceId ? [{ deviceId: String(src.deviceId) }] : []),
          ...(src.truckName ? [{ truckName: String(src.truckName), immatriculation: { $nin: [null, ''] } }] : [])
        ]
      }).lean();
      if (!dbTruck && src.truckName) dbTruck = await Truck.findOne({ truckName: String(src.truckName) }).lean();
    } catch (_) { /* optional */ }
  }

  const deviceId = String(src.deviceId || (dbTruck && dbTruck.deviceId) || '');
  const truckConfig = getTruckConfig ? getTruckConfig(deviceId) : {};
  const settings = getSettings ? (getSettings() || {}) : {};
  const ovr = (settings.vidangeOverrides || {})[deviceId];

  // Live / fallback odometer if entry had 0
  let odo = Number(src.odometer) || 0;
  if (odo <= 0 && dbTruck) {
    odo = Number(dbTruck.odometer) || (dbTruck.params && dbTruck.params.io192 ? Math.round(parseInt(dbTruck.params.io192, 10) / 1000) : 0) || 0;
  }
  if (odo <= 0 && ovr && Number(ovr.lastVidangeKm) > 0) odo = Number(ovr.lastVidangeKm);

  const effectiveType = resolveEffectiveType(
    Object.assign({}, src, { odometer: odo }),
    truckConfig,
    calculateVidangeStatus,
    null
  );

  return {
    deviceId,
    truckName: src.truckName || (dbTruck && dbTruck.truckName) || '',
    type: src.type || effectiveType,
    effectiveType,
    odometer: odo,
    date: src.date || new Date(),
    immatriculation: src.immatriculation || (dbTruck && dbTruck.immatriculation) || '',
    chassisNumber: src.chassisNumber || (dbTruck && dbTruck.chassisNumber) || '',
    truckConfig,
    refNum: src.refNum || '',
    customDesignation: src.customDesignation || ''
  };
}

function registerRoutes(app, deps) {
  const { checkAccess } = deps;

  app.get('/api/maintenance/:id/demande-service.docx', checkAccess, async (req, res) => {
    try {
      const data = await resolveEntryData({ id: req.params.id, refNum: req.query.ref || '' }, deps);
      if (!data.truckName && !data.deviceId) return res.status(404).json({ error: 'Intervention introuvable' });
      const { buffer, filename } = await generateDocxBuffer(data);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/maintenance/demande-service.docx', checkAccess, async (req, res) => {
    try {
      const data = await resolveEntryData(req.body || {}, deps);
      const { buffer, filename } = await generateDocxBuffer(data);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/maintenance/demande-service-bulk', checkAccess, async (req, res) => {
    try {
      const body = req.body || {};
      const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
      const items = Array.isArray(body.items) && body.items.length ? body.items : ids.map((id) => ({ id }));
      if (!items.length) return res.status(400).json({ error: 'Aucune intervention sélectionnée' });

      const usedNames = {};
      const files = [];
      for (const it of items) {
        const data = await resolveEntryData(it, deps);
        const gen = await generateDocxBuffer(data);
        let fname = gen.filename;
        if (usedNames[fname]) {
          usedNames[fname]++;
          fname = fname.replace(/\.docx$/i, `_${usedNames[fname]}.docx`);
        } else {
          usedNames[fname] = 1;
        }
        files.push({ filename: fname, buffer: gen.buffer });
      }

      if (body.format === 'files') {
        return res.json({
          success: true,
          files: files.map((f) => ({ filename: f.filename, base64: f.buffer.toString('base64') }))
        });
      }

      const bundle = new JSZip();
      files.forEach((f) => bundle.file(f.filename, f.buffer));
      const zipBuf = await bundle.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      const zipName = `Demandes_Service_${new Date().toISOString().slice(0, 10)}.zip`;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
      res.send(zipBuf);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}

return { generateDocxBuffer, closestVidangePackKm, buildDesignationTitle, formatTractorLabel, registerRoutes };
})();

// ─── SUBMODULE: recurring-rules-and-kpi.js ────────────────────────────────────────────
const _recurringAndKpiMod = (() => {
  const mongoose = require('mongoose');
  const crypto = require('crypto');

  const RecurringRuleSchema = new mongoose.Schema({
    ruleId: { type: String, unique: true, index: true },
    name: { type: String, required: true },
    category: { type: String, enum: ['maintenance', 'transport', 'papers', 'fuel', 'zones'], default: 'maintenance' },
    icon: { type: String, default: '🔁' },
    color: { type: String, default: '#3b82f6' },
    triggerType: { type: String, enum: ['km', 'days', 'fuel_liters', 'refill_count', 'missions', 'zone_visits', 'speed_violations', 'idle_hours', 'maint_count'], required: true },
    targetZoneName: { type: String, default: '' },
    intervalValue: { type: Number, required: true },
    warnBefore: { type: Number, default: 0 },
    scope: { type: String, enum: ['all', 'specific'], default: 'all' },
    truckDeviceIds: { type: [String], default: [] },
    truckNames: { type: [String], default: [] },
    earlyTolerancePct: { type: Number, default: 20 },
    lateTolerancePct: { type: Number, default: 10 },
    enabled: { type: Boolean, default: true },
    notifyUsers: { type: Boolean, default: true },
    notificationChannels: { type: [String], default: ['app', 'ai', 'anomaly'] },
    startOdometerMap: { type: Object, default: {} },
    notes: { type: String, default: '' },
    createdBy: { type: String, default: 'System' }
  }, { timestamps: true });

  const RecurringRuleLogSchema = new mongoose.Schema({
    logId: { type: String, unique: true, index: true },
    ruleId: { type: String, required: true, index: true },
    ruleName: { type: String, required: true },
    category: { type: String, default: 'maintenance' },
    triggerType: { type: String, required: true },
    targetZoneName: { type: String, default: '' },
    intervalValue: { type: Number, required: true },
    deviceId: { type: String, required: true, index: true },
    truckName: { type: String, default: '' },
    driverName: { type: String, default: '' },
    date: { type: Date, default: Date.now, index: true },
    previousMetricValue: { type: Number, default: null },
    actualMetricValue: { type: Number, default: 0 },
    actualDelta: { type: Number, default: null },
    theoreticalTarget: { type: Number, default: null },
    variance: { type: Number, default: null },
    variancePct: { type: Number, default: null },
    anomalyStatus: { type: String, enum: ['baseline', 'normal', 'early_anomaly', 'late_anomaly'], default: 'baseline', index: true },
    anomalyReason: { type: String, default: '' },
    cost: { type: Number, default: 0 },
    technician: { type: String, default: '' },
    location: { type: String, default: '' },
    note: { type: String, default: '' },
    recordedBy: { type: String, default: 'Admin' }
  }, { timestamps: true });

  const RecurringRule = mongoose.models.RecurringRule || mongoose.model('RecurringRule', RecurringRuleSchema);
  const RecurringRuleLog = mongoose.models.RecurringRuleLog || mongoose.model('RecurringRuleLog', RecurringRuleLogSchema);

  const DEFAULT_RULES = [
    { ruleId: 'RULE_PNEUS_70K', name: 'Changement Pneus', category: 'maintenance', icon: '🛞', color: '#f59e0b', triggerType: 'km', intervalValue: 70000, warnBefore: 3500, earlyTolerancePct: 20, lateTolerancePct: 10, notes: 'Contrôle usure pneus & parallélisme tous les 70 000 km' },
    { ruleId: 'RULE_PLAQUETTES_45K', name: 'Plaquettes de Frein', category: 'maintenance', icon: '🛑', color: '#ef4444', triggerType: 'km', intervalValue: 45000, warnBefore: 2500, earlyTolerancePct: 20, lateTolerancePct: 10, notes: 'Remplacement plaquettes de frein tous les 45 000 km' },
    { ruleId: 'RULE_GRAISSAGE_15J', name: 'Graissage Châssis', category: 'maintenance', icon: '🧴', color: '#10b981', triggerType: 'days', intervalValue: 15, warnBefore: 3, earlyTolerancePct: 25, lateTolerancePct: 15, notes: 'Graissage complet sellette et pivots tous les 15 jours' },
    { ruleId: 'RULE_FILTRE_10KL', name: 'Filtre Gasoil / Décanteur', category: 'fuel', icon: '⛽', color: '#8b5cf6', triggerType: 'fuel_liters', intervalValue: 10000, warnBefore: 800, earlyTolerancePct: 20, lateTolerancePct: 15, notes: 'Changement filtre gasoil tous les 10 000 L consommés' },
    { ruleId: 'RULE_CT_180J', name: 'Contrôle Technique', category: 'papers', icon: '📄', color: '#0ea5e9', triggerType: 'days', intervalValue: 180, warnBefore: 15, earlyTolerancePct: 15, lateTolerancePct: 5, notes: 'Renouvellement Contrôle Technique semestriel' },
    { ruleId: 'RULE_ASSUR_365J', name: 'Assurance Véhicule', category: 'transport', icon: '🛡️', color: '#6366f1', triggerType: 'days', intervalValue: 365, warnBefore: 20, earlyTolerancePct: 10, lateTolerancePct: 3, notes: 'Renouvellement annuel assurance flotte' }
  ];

  async function ensureDefaultRecurringRules() {
    // Do NOT auto-inject unsolicited fake/default rules into the user's database.
    // Users create only the exact rules they want (or click an optional preset in the UI).
  }

  function unitLabel(t) {
    return ({
      km: 'km', days: 'j', fuel_liters: 'L', refill_count: 'pleins',
      missions: 'missions', zone_visits: 'visites', speed_violations: 'excès',
      idle_hours: 'h arrêt', maint_count: 'interventions'
    })[t] || t;
  }

  async function evaluateRecurringRules(deps, opts = {}) {
    const RuleM = deps.RecurringRule || RecurringRule;
    const LogM = deps.RecurringRuleLog || RecurringRuleLog;
    const { Truck, Refuel, FleetAssignmentHistory, ZoneEvent, SpeedViolation, Maintenance, getSettings } = deps;
    await ensureDefaultRecurringRules(RuleM);

    const ruleFilter = {};
    if (opts.category === 'maintenance_hub') ruleFilter.category = { $in: ['maintenance', 'fuel'] };
    else if (opts.category === 'transport_hub') ruleFilter.category = { $in: ['transport', 'zones', 'papers'] };
    else if (opts.category && opts.category !== 'all') ruleFilter.category = opts.category;
    if (opts.ruleId) ruleFilter.ruleId = opts.ruleId;
    const [rules, logs, trucks, refuels, missions, zoneEvs, speeds, maints] = await Promise.all([
      RuleM.find(ruleFilter).sort({ createdAt: 1 }).lean(),
      LogM.find({}).sort({ date: -1 }).limit(2000).lean(),
      Truck ? Truck.find({}).lean() : [],
      Refuel ? Refuel.find({}).select('deviceId truckName addedLiters timestamp').lean() : [],
      FleetAssignmentHistory ? FleetAssignmentHistory.find({ eventType: 'mission_start' }).select('truckDeviceId truckName timestamp legs').lean() : [],
      ZoneEvent ? ZoneEvent.find({}).select('deviceId truckName zoneName entryTime durationMinutes').lean() : [],
      SpeedViolation ? SpeedViolation.find({}).select('deviceId timestamp').lean() : [],
      Maintenance ? Maintenance.find({}).select('deviceId date status').lean() : []
    ]);

    const zoneSet = new Set();
    const cfg = typeof getSettings === 'function' ? (getSettings() || {}) : {};
    (cfg.customLocations || []).forEach((z) => { if (z && z.name) zoneSet.add(String(z.name).trim()); });
    (cfg.clients || []).forEach((c) => {
      if (c && c.name) zoneSet.add(String(c.name).trim());
      ((c && c.finalClients) || []).forEach((f) => { if (f && f.name) zoneSet.add(String(f.name).trim()); });
    });
    zoneEvs.forEach((z) => { if (z && z.zoneName) zoneSet.add(String(z.zoneName).trim()); });
    const availableZones = Array.from(zoneSet).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));

    const latestLogMap = new Map();
    logs.forEach((l) => {
      const k = `${l.ruleId}::${String(l.deviceId)}`;
      if (!latestLogMap.has(k)) latestLogMap.set(k, l);
    });
    const now = Date.now();
    const alerts = [];

    for (const rule of rules) {
      if (rule.enabled === false) continue;
      const targetTrucks = trucks.filter((t) => {
        if (opts.deviceId && String(t.deviceId) !== String(opts.deviceId)) return false;
        if (rule.scope !== 'specific') return true;
        const devSet = new Set((rule.truckDeviceIds || []).map(String));
        const nameSet = new Set((rule.truckNames || []).map((n) => String(n).toLowerCase()));
        return devSet.has(String(t.deviceId)) || nameSet.has(String(t.truckName || '').toLowerCase());
      });
      const warnThr = Number(rule.warnBefore) > 0 ? Number(rule.warnBefore) : Math.round(rule.intervalValue * 0.1);
      for (const t of targetTrucks) {
        const last = latestLogMap.get(`${rule.ruleId}::${String(t.deviceId)}`);
        const curOdo = Math.round(Number(t.odometer || t.manualOdometer) || 0);
        const sinceMs = last
          ? new Date(last.date).getTime()
          : (rule.createdAt ? new Date(rule.createdAt).getTime() : (t.createdAt ? new Date(t.createdAt).getTime() : now));
        let usage = 0, currentMetric = curOdo;
        if (rule.triggerType === 'km') {
          if (last) {
            usage = Math.max(0, curOdo - Number(last.actualMetricValue || 0));
          } else if (rule.startOdometerMap && rule.startOdometerMap[String(t.deviceId)] !== undefined) {
            usage = Math.max(0, curOdo - Number(rule.startOdometerMap[String(t.deviceId)] || curOdo));
          } else {
            usage = 0;
          }
          currentMetric = curOdo;
        } else if (rule.triggerType === 'days') {
          usage = Math.max(0, Math.round((now - sinceMs) / 86400000));
          currentMetric = usage;
        } else if (rule.triggerType === 'fuel_liters') {
          usage = Math.round(refuels.filter((r) => String(r.deviceId) === String(t.deviceId) && new Date(r.timestamp).getTime() >= sinceMs).reduce((s, r) => s + (Number(r.addedLiters) || 0), 0));
          currentMetric = usage;
        } else if (rule.triggerType === 'refill_count') {
          usage = refuels.filter((r) => String(r.deviceId) === String(t.deviceId) && new Date(r.timestamp).getTime() >= sinceMs).length;
          currentMetric = usage;
        } else if (rule.triggerType === 'missions') {
          usage = missions.filter((m) => String(m.truckDeviceId) === String(t.deviceId) && new Date(m.timestamp).getTime() >= sinceMs).length;
          currentMetric = usage;
        } else if (rule.triggerType === 'zone_visits') {
          const zq = String(rule.targetZoneName || '').toLowerCase().trim();
          const zMatch = (nm) => !zq || String(nm || '').toLowerCase().includes(zq);
          const zeCnt = zoneEvs.filter((z) => String(z.deviceId) === String(t.deviceId) && Number(z.entryTime || 0) >= sinceMs && zMatch(z.zoneName)).length;
          const legCnt = missions.reduce((s, m) => {
            if (String(m.truckDeviceId) !== String(t.deviceId)) return s;
            return s + (m.legs || []).filter((lg) => lg.enteredAt && new Date(lg.enteredAt).getTime() >= sinceMs && zMatch(lg.zoneName || lg.clientName || lg.finalClientName)).length;
          }, 0);
          usage = zeCnt || legCnt;
          currentMetric = usage;
        } else if (rule.triggerType === 'speed_violations') {
          usage = speeds.filter((sp) => String(sp.deviceId) === String(t.deviceId) && new Date(sp.timestamp).getTime() >= sinceMs).length;
          currentMetric = usage;
        } else if (rule.triggerType === 'idle_hours') {
          const mins = zoneEvs.filter((z) => String(z.deviceId) === String(t.deviceId) && Number(z.entryTime || 0) >= sinceMs).reduce((s, z) => s + (Number(z.durationMinutes) || 0), 0);
          usage = Math.round((mins / 60) * 10) / 10;
          currentMetric = usage;
        } else if (rule.triggerType === 'maint_count') {
          usage = maints.filter((m) => String(m.deviceId) === String(t.deviceId) && m.status !== 'annule' && new Date(m.date).getTime() >= sinceMs).length;
          currentMetric = usage;
        }
        const remaining = Math.round((rule.intervalValue - usage) * 10) / 10;
        const pct = Math.min(200, Math.round((usage / Math.max(1, rule.intervalValue)) * 100));
        const status = remaining <= 0 ? 'overdue' : (remaining <= warnThr ? 'warning' : 'ok');
        alerts.push({
          ruleId: rule.ruleId, ruleName: rule.name, icon: rule.icon || '🔁', color: rule.color || '#3b82f6',
          category: rule.category, triggerType: rule.triggerType, targetZoneName: rule.targetZoneName || '',
          unit: unitLabel(rule.triggerType),
          intervalValue: rule.intervalValue, warnBefore: warnThr,
          deviceId: String(t.deviceId), truckName: t.truckName || String(t.deviceId), driverName: t.driverName || '',
          lastDate: last ? last.date : null, lastMetricValue: last ? last.actualMetricValue : null,
          currentMetric, usage, remaining, progressPct: pct, status,
          lastAnomaly: last ? last.anomalyStatus : 'none',
          message: status === 'overdue'
            ? `🔴 ${t.truckName || t.deviceId} — ${rule.name} dépassé de ${Math.abs(remaining).toLocaleString('fr-FR')} ${unitLabel(rule.triggerType)} (${usage.toLocaleString('fr-FR')} / ${rule.intervalValue.toLocaleString('fr-FR')} ${unitLabel(rule.triggerType)})`
            : (status === 'warning' ? `🟠 ${t.truckName || t.deviceId} — ${rule.name} bientôt dû (reste ${remaining.toLocaleString('fr-FR')} ${unitLabel(rule.triggerType)})` : `🟢 Conforme (reste ${remaining.toLocaleString('fr-FR')} ${unitLabel(rule.triggerType)})`)
        });
      }
    }
    const order = { overdue: 0, warning: 1, ok: 2 };
    alerts.sort((a, b) => (order[a.status] - order[b.status]) || (a.remaining - b.remaining));
    const anomalies = logs.filter((l) => l.anomalyStatus === 'early_anomaly' || l.anomalyStatus === 'late_anomaly');
    return {
      rules, alerts, availableZones,
      dueAlerts: alerts.filter((a) => a.status !== 'ok'),
      logs: logs.slice(0, 200),
      anomalies: anomalies.slice(0, 100),
      kpi: {
        totalRules: rules.length, activeRules: rules.filter((r) => r.enabled !== false).length,
        overdueCount: alerts.filter((a) => a.status === 'overdue').length,
        warningCount: alerts.filter((a) => a.status === 'warning').length,
        okCount: alerts.filter((a) => a.status === 'ok').length,
        totalLogs: logs.length,
        earlyAnomalies: logs.filter((l) => l.anomalyStatus === 'early_anomaly').length,
        lateAnomalies: logs.filter((l) => l.anomalyStatus === 'late_anomaly').length,
        normalLogs: logs.filter((l) => l.anomalyStatus === 'normal').length
      }
    };
  }

  async function logRecurringAction(deps, body = {}, actor = 'Admin') {
    const RuleM = deps.RecurringRule || RecurringRule;
    const LogM = deps.RecurringRuleLog || RecurringRuleLog;
    const { Truck, Refuel, FleetAssignmentHistory, ZoneEvent, SpeedViolation, Maintenance } = deps;
    await ensureDefaultRecurringRules(RuleM);

    let rule = body.ruleId ? await RuleM.findOne({ ruleId: String(body.ruleId) }).lean() : null;
    if (!rule && body.ruleName) {
      const rx = new RegExp(String(body.ruleName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      rule = await RuleM.findOne({ name: rx }).lean();
    }
    if (!rule) throw new Error('Règle récurrente introuvable');

    let truck = null;
    if (Truck) {
      if (body.deviceId) truck = await Truck.findOne({ deviceId: String(body.deviceId) }).lean();
      if (!truck && body.truckName) {
        const rx = new RegExp(`^${String(body.truckName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
        truck = await Truck.findOne({ truckName: rx }).lean();
        if (!truck) {
          const rx2 = new RegExp(String(body.truckName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
          truck = await Truck.findOne({ truckName: rx2 }).lean();
        }
      }
    }
    const deviceId = String(body.deviceId || (truck && truck.deviceId) || '');
    const truckName = String((truck && truck.truckName) || body.truckName || deviceId);
    if (!deviceId) throw new Error('Camion introuvable (deviceId ou truckName requis)');

    const eventDate = body.date ? new Date(body.date) : new Date();
    const prev = await LogM.findOne({ ruleId: rule.ruleId, deviceId, date: { $lte: eventDate } }).sort({ date: -1 }).lean();

    let actualMetricValue = Number(body.actualMetricValue ?? body.odometer);
    let actualDelta = (body.actualDelta !== undefined && body.actualDelta !== null && body.actualDelta !== '') ? Number(body.actualDelta) : null;
    if (rule.triggerType === 'km') {
      if (Number.isNaN(actualMetricValue)) actualMetricValue = Math.round(Number((truck && (truck.odometer || truck.manualOdometer)) || 0));
      if (actualDelta === null && prev) actualDelta = Math.max(0, Math.round(actualMetricValue - Number(prev.actualMetricValue || 0)));
    } else if (rule.triggerType === 'days') {
      if (actualDelta === null && prev) actualDelta = Math.max(0, Math.round((eventDate.getTime() - new Date(prev.date).getTime()) / 86400000));
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'fuel_liters') {
      if (actualDelta === null && prev && Refuel) {
        const refs = await Refuel.find({ deviceId, timestamp: { $gte: prev.date, $lte: eventDate } }).select('addedLiters').lean();
        actualDelta = Math.round(refs.reduce((s, r) => s + (Number(r.addedLiters) || 0), 0));
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'refill_count') {
      if (actualDelta === null && prev && Refuel) {
        actualDelta = await Refuel.countDocuments({ deviceId, timestamp: { $gte: prev.date, $lte: eventDate } });
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'missions') {
      if (actualDelta === null && prev && FleetAssignmentHistory) {
        actualDelta = await FleetAssignmentHistory.countDocuments({ truckDeviceId: deviceId, eventType: 'mission_start', timestamp: { $gte: prev.date, $lte: eventDate } });
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'zone_visits') {
      if (actualDelta === null && prev && ZoneEvent) {
        const zq = String(rule.targetZoneName || '').trim();
        const q = { deviceId, entryTime: { $gte: new Date(prev.date).getTime(), $lte: eventDate.getTime() } };
        if (zq) q.zoneName = new RegExp(zq.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        actualDelta = await ZoneEvent.countDocuments(q);
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'speed_violations') {
      if (actualDelta === null && prev && SpeedViolation) {
        actualDelta = await SpeedViolation.countDocuments({ deviceId, timestamp: { $gte: prev.date, $lte: eventDate } });
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'idle_hours') {
      if (actualDelta === null && prev && ZoneEvent) {
        const zRows = await ZoneEvent.find({ deviceId, entryTime: { $gte: new Date(prev.date).getTime(), $lte: eventDate.getTime() } }).select('durationMinutes').lean();
        actualDelta = Math.round((zRows.reduce((s, z) => s + (Number(z.durationMinutes) || 0), 0) / 60) * 10) / 10;
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    } else if (rule.triggerType === 'maint_count') {
      if (actualDelta === null && prev && Maintenance) {
        actualDelta = await Maintenance.countDocuments({ deviceId, date: { $gte: prev.date, $lte: eventDate } });
      }
      if (Number.isNaN(actualMetricValue)) actualMetricValue = actualDelta !== null ? actualDelta : 0;
    }

    const theoreticalTarget = Number(rule.intervalValue);
    let variance = null, variancePct = null, anomalyStatus = 'baseline';
    let anomalyReason = 'Point de référence initial enregistré — les prochains changements seront comparés à la norme théorique.';
    if (actualDelta !== null && !Number.isNaN(actualDelta)) {
      variance = Math.round((actualDelta - theoreticalTarget) * 10) / 10;
      variancePct = Math.round(((actualDelta - theoreticalTarget) / Math.max(1, theoreticalTarget)) * 1000) / 10;
      const earlyTol = Number(rule.earlyTolerancePct ?? 20);
      const lateTol = Number(rule.lateTolerancePct ?? 10);
      const u = unitLabel(rule.triggerType);
      if (variancePct < -earlyTol) {
        anomalyStatus = 'early_anomaly';
        anomalyReason = `🔴 Usure prématurée : effectué après ${actualDelta} ${u} au lieu de ${theoreticalTarget} ${u} (${variancePct}% — ${Math.abs(variance)} ${u} trop tôt)`;
      } else if (variancePct > lateTol) {
        anomalyStatus = 'late_anomaly';
        anomalyReason = `🟠 Dépassement de norme : effectué après ${actualDelta} ${u} au lieu de ${theoreticalTarget} ${u} (+${variancePct}% — +${variance} ${u} de retard)`;
      } else {
        anomalyStatus = 'normal';
        anomalyReason = `🟢 Conforme : ${actualDelta} ${u} / ${theoreticalTarget} ${u} (${variancePct >= 0 ? '+' : ''}${variancePct}%)`;
      }
    }

    const doc = await LogM.create({
      logId: `RLOG-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      ruleId: rule.ruleId, ruleName: rule.name, category: rule.category,
      triggerType: rule.triggerType, targetZoneName: rule.targetZoneName || '', intervalValue: theoreticalTarget,
      deviceId, truckName, driverName: String(body.driverName || (truck && truck.driverName) || ''),
      date: eventDate, previousMetricValue: prev ? prev.actualMetricValue : null,
      actualMetricValue: Number.isNaN(actualMetricValue) ? 0 : actualMetricValue,
      actualDelta, theoreticalTarget, variance, variancePct, anomalyStatus, anomalyReason,
      cost: Number(body.cost) || 0, technician: String(body.technician || ''),
      location: String(body.location || ''), note: String(body.note || ''),
      recordedBy: actor
    });
    return { success: true, log: doc.toObject ? doc.toObject() : doc, rule };
  }

  function normSit(raw) {
    const s = String(raw || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (!s) return '';
    if (s.includes('malad')) return 'maladie';
    if (s.includes('cong')) return 'conge';
    if (s.includes('recup')) return 'recup';
    if (s.includes('repos')) return 'repos';
    if (s.includes('form')) return 'formation';
    if (s.includes('suspen')) return 'suspendu';
    if (s.includes('sans')) return 'sans_camion';
    if (s.includes('pann')) return 'panne';
    if (s.includes('maint') || s.includes('atel') || s.includes('vidang')) return 'maintenance';
    if (s.includes('charg') || s.includes('decharg')) return 'chargement';
    if (s.includes('miss')) return 'mission';
    if (s.includes('disp')) return 'disponible';
    return s;
  }

  function buildSituationStats(events, currentSit, fallbackStartMs, windowStartMs, nowMs, keys) {
    const stats = {};
    keys.forEach((k) => { stats[k] = { count: 0, days: 0 }; });
    const ensure = (k) => { if (!stats[k]) stats[k] = { count: 0, days: 0 }; return stats[k]; };
    const sitEvents = events.map((e) => {
      const ts = new Date(e.timestamp || e.startDate || e.createdAt || nowMs).getTime();
      let ns = normSit(e.newSituation);
      if (!ns && e.eventType === 'mission_start') ns = 'mission';
      if (!ns && e.eventType === 'mission_complete') ns = 'disponible';
      return ns ? { ts, sit: ns, prev: normSit(e.previousSituation) } : null;
    }).filter(Boolean).sort((a, b) => a.ts - b.ts);

    const before = sitEvents.filter((e) => e.ts < windowStartMs);
    const inWin = sitEvents.filter((e) => e.ts >= windowStartMs && e.ts <= nowMs);
    let cursorMs = Math.max(windowStartMs, Math.min(nowMs, fallbackStartMs || windowStartMs));
    let activeSit = before.length ? before[before.length - 1].sit : (inWin.length && inWin[0].prev ? inWin[0].prev : normSit(currentSit || 'disponible'));

    if (inWin.length === 0) {
      const s = activeSit || 'disponible';
      const d = Math.max(0, (nowMs - cursorMs) / 86400000);
      ensure(s).count += 1;
      ensure(s).days += d;
    } else {
      if (inWin[0].ts > cursorMs && activeSit) {
        ensure(activeSit).count += 1;
        ensure(activeSit).days += (inWin[0].ts - cursorMs) / 86400000;
      }
      for (let i = 0; i < inWin.length; i++) {
        const cur = inWin[i];
        const nextTs = i + 1 < inWin.length ? inWin[i + 1].ts : nowMs;
        ensure(cur.sit).count += 1;
        ensure(cur.sit).days += Math.max(0, (nextTs - cur.ts) / 86400000);
      }
    }
    let totalDays = 0;
    Object.keys(stats).forEach((k) => {
      stats[k].days = Math.round(stats[k].days * 10) / 10;
      totalDays += stats[k].days;
    });
    return { stats, totalDays: Math.round(totalDays * 10) / 10 };
  }

  async function computeDriverAndTruckKPIs(deps, opts = {}) {
    const LogM = deps.RecurringRuleLog || RecurringRuleLog;
    const { Driver, Truck, FleetAssignmentHistory, Refuel, Maintenance, SpeedViolation, ZoneEvent } = deps;
    const nowMs = Date.now();
    const isAll = String(opts.days || '90').toLowerCase() === 'all';
    const daysNum = isAll ? 3650 : Math.max(1, Math.min(3650, Number(opts.days) || 90));
    const windowStartMs = isAll ? (nowMs - 365 * 86400000) : (nowMs - daysNum * 86400000);
    const dateFilter = isAll ? {} : { $gte: new Date(windowStartMs) };

    const [drivers, trucks, allHist, refuels, maints, speeds, rLogs, zoneEvs] = await Promise.all([
      Driver ? Driver.find({}).lean() : [],
      Truck ? Truck.find({}).lean() : [],
      FleetAssignmentHistory ? FleetAssignmentHistory.find({}).sort({ timestamp: 1 }).lean() : [],
      Refuel ? Refuel.find(isAll ? {} : { timestamp: dateFilter }).select('deviceId truckName addedLiters cost timestamp').lean() : [],
      Maintenance ? Maintenance.find(isAll ? {} : { date: dateFilter }).select('deviceId truckName type status date exitDate odometer cost totalCost location note').lean() : [],
      SpeedViolation ? SpeedViolation.find(isAll ? {} : { timestamp: dateFilter }).select('deviceId truckName driverName speed timestamp').lean() : [],
      LogM.find(isAll ? {} : { date: dateFilter }).select('deviceId truckName ruleName actualDelta theoreticalTarget variancePct anomalyStatus anomalyReason cost date').lean(),
      ZoneEvent ? ZoneEvent.find(isAll ? {} : { entryTime: { $gte: windowStartMs } }).select('deviceId truckName zoneName zoneType entryTime durationMinutes').lean() : []
    ]);

    const earliestHistMs = isAll && allHist.length ? new Date(allHist[0].timestamp || windowStartMs).getTime() : windowStartMs;
    const effStartMs = isAll ? Math.min(windowStartMs, earliestHistMs) : windowStartMs;
    const driverKeys = ['disponible', 'mission', 'repos', 'maladie', 'conge', 'recup', 'formation', 'sans_camion', 'suspendu'];
    const truckKeys = ['disponible', 'mission', 'maintenance', 'panne', 'chargement', 'repos'];

    const driverReports = drivers.filter((d) => !opts.driverName || String(d.name || '').toLowerCase().includes(String(opts.driverName).toLowerCase())).map((d) => {
      const dNameLc = String(d.name || '').toLowerCase().trim();
      const evs = allHist.filter((h) => (d.driverId && h.driverId === d.driverId) || (dNameLc && String(h.driverName || '').toLowerCase().trim() === dNameLc));
      const winEvs = evs.filter((h) => new Date(h.timestamp || h.createdAt || 0).getTime() >= effStartMs);
      const fallbackMs = d.statusUpdatedAt ? new Date(d.statusUpdatedAt).getTime() : (d.createdAt ? new Date(d.createdAt).getTime() : effStartMs);
      const { stats, totalDays } = buildSituationStats(evs, d.situation || 'disponible', fallbackMs, effStartMs, nowMs, driverKeys);
      const truckSet = new Set();
      if (d.assignedTruckName) truckSet.add(d.assignedTruckName);
      winEvs.forEach((h) => { [h.truckName, h.fromTruckName, h.toTruckName].filter(Boolean).forEach((n) => truckSet.add(n)); });
      const swapEvents = winEvs.filter((h) => ['assignment', 'assign_driver', 'swap_driver', 'swap_truck'].includes(h.eventType));
      const missionEvs = winEvs.filter((h) => h.eventType === 'mission_start' || h.eventType === 'mission_complete');
      const totalKm = Math.round(missionEvs.reduce((s, h) => s + (Number(h.distanceKm || h.estimatedDistanceKm) || 0), 0));
      const speedCount = speeds.filter((sp) => (dNameLc && String(sp.driverName || '').toLowerCase().trim() === dNameLc) || (d.assignedTruckDeviceId && String(sp.deviceId) === String(d.assignedTruckDeviceId))).length;
      const absenceDays = Math.round(((stats.repos.days + stats.maladie.days + stats.conge.days + stats.recup.days + stats.suspendu.days)) * 10) / 10;
      const activeDays = stats.mission.days + stats.disponible.days;
      const availPct = totalDays > 0 ? Math.min(100, Math.round((activeDays / totalDays) * 100)) : 100;
      const scoreVal = Math.max(0, Math.min(100, availPct - speedCount * 5));
      const scoreGrade = scoreVal >= 85 ? 'A' : (scoreVal >= 70 ? 'B' : (scoreVal >= 50 ? 'C' : 'D'));
      const timeline = winEvs.slice(-25).reverse().map((h) => ({
        date: h.timestamp || h.startDate || h.createdAt,
        eventType: h.eventType || 'status_change',
        truckName: h.truckName || h.toTruckName || '',
        fromTruckName: h.fromTruckName || '',
        toTruckName: h.toTruckName || '',
        previousSituation: h.previousSituation || '',
        newSituation: h.newSituation || '',
        destination: h.destination || h.finalClientName || '',
        notes: h.notes || ''
      }));
      return {
        driverId: d.driverId, name: d.name, phone: d.phone || '', currentSituation: normSit(d.situation || 'disponible'),
        assignedTruckName: d.assignedTruckName || '', assignedTrailer: d.assignedTrailer || '',
        situations: stats, totalTrackedDays: totalDays, absenceDays,
        availabilityPct: availPct, scoreVal, scoreGrade,
        trucksDriven: Array.from(truckSet), trucksDrivenCount: truckSet.size,
        truckSwapsCount: swapEvents.length, missionsCount: winEvs.filter((h) => h.eventType === 'mission_start').length,
        totalKm, speedViolations: speedCount, timeline
      };
    });

    const truckReports = trucks.filter((t) => !opts.truckName || String(t.truckName || t.deviceId || '').toLowerCase().includes(String(opts.truckName).toLowerCase())).map((t) => {
      const devId = String(t.deviceId || '');
      const tNameLc = String(t.truckName || '').toLowerCase().trim();
      const evs = allHist.filter((h) => (devId && (String(h.truckDeviceId) === devId || String(h.toTruckDeviceId) === devId)) || (tNameLc && String(h.truckName || '').toLowerCase().trim() === tNameLc));
      const winEvs = evs.filter((h) => new Date(h.timestamp || h.createdAt || 0).getTime() >= effStartMs);
      const fallbackMs = t.updatedAt ? new Date(t.updatedAt).getTime() : (t.createdAt ? new Date(t.createdAt).getTime() : effStartMs);
      const { stats, totalDays } = buildSituationStats(evs, t.situation || 'disponible', fallbackMs, effStartMs, nowMs, truckKeys);
      const tMaints = maints.filter((m) => String(m.deviceId) === devId || (tNameLc && String(m.truckName || '').toLowerCase().trim() === tNameLc));
      const maintCostDA = Math.round(tMaints.reduce((s, m) => s + (Number(m.cost || m.totalCost) || 0), 0));
      if (stats.maintenance.count === 0 && tMaints.length > 0) {
        stats.maintenance.count = tMaints.length;
        const mDays = tMaints.reduce((s, m) => {
          const st = m.date ? new Date(m.date).getTime() : nowMs;
          const en = m.exitDate ? new Date(m.exitDate).getTime() : (st + 86400000);
          return s + Math.max(0.2, (en - st) / 86400000);
        }, 0);
        stats.maintenance.days = Math.round(mDays * 10) / 10;
      }
      const driverSet = new Set();
      if (t.driverName) driverSet.add(t.driverName);
      winEvs.forEach((h) => { if (h.driverName) driverSet.add(h.driverName); });
      const tRefs = refuels.filter((r) => String(r.deviceId) === devId);
      const fuelLiters = Math.round(tRefs.reduce((s, r) => s + (Number(r.addedLiters) || 0), 0));
      const fuelCostDA = Math.round(tRefs.reduce((s, r) => s + (Number(r.cost) || (Number(r.addedLiters) || 0) * 29.01), 0));
      const tRLogs = rLogs.filter((l) => String(l.deviceId) === devId);
      const earlyAnom = tRLogs.filter((l) => l.anomalyStatus === 'early_anomaly').length;
      const lateAnom = tRLogs.filter((l) => l.anomalyStatus === 'late_anomaly').length;
      const tZones = zoneEvs.filter((z) => String(z.deviceId) === devId || (tNameLc && String(z.truckName || '').toLowerCase().trim() === tNameLc));
      const zMap = new Map();
      tZones.forEach((z) => {
        const zn = String(z.zoneName || 'Zone inconnue').trim();
        const cur = zMap.get(zn) || { zoneName: zn, count: 0, dwellHours: 0 };
        cur.count += 1;
        cur.dwellHours = Math.round((cur.dwellHours + (Number(z.durationMinutes) || 0) / 60) * 10) / 10;
        zMap.set(zn, cur);
      });
      const zoneVisits = Array.from(zMap.values()).sort((a, b) => b.count - a.count);
      const totalZoneDwellHours = Math.round(zoneVisits.reduce((s, z) => s + z.dwellHours, 0) * 10) / 10;
      const tSpeeds = speeds.filter((sp) => String(sp.deviceId) === devId).length;
      const vidLogs = tMaints.filter((m) => /vidange/i.test(String(m.type || '')) && m.status !== 'annule').sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
      const lastVid = vidLogs[0] || null;
      const curOdo = Math.round(Number(t.odometer || t.manualOdometer) || 0);
      const rotKm = 10000;
      const lastVidKm = lastVid && Number(lastVid.odometer) > 0 ? Math.round(Number(lastVid.odometer)) : null;
      const nextVidKm = lastVidKm ? (lastVidKm + rotKm) : null;
      const vidRemKm = (nextVidKm !== null && curOdo > 0) ? (nextVidKm - curOdo) : null;
      const vidStatus = vidRemKm === null ? 'unknown' : (vidRemKm <= 0 ? 'overdue' : (vidRemKm <= 1500 ? 'warning' : 'ok'));
      const downtimeDays = Math.round((stats.maintenance.days + stats.panne.days) * 10) / 10;
      const denom = Math.max(0.1, totalDays);
      return {
        deviceId: devId, truckName: t.truckName || devId, chassisNumber: t.chassisNumber || '',
        immatriculation: t.immatriculation || '', currentDriver: t.driverName || '',
        currentSituation: normSit(t.situation || 'disponible'), odometer: curOdo,
        situations: stats, totalTrackedDays: totalDays, downtimeDays,
        uptimePct: Math.max(0, Math.min(100, Math.round(((denom - downtimeDays) / denom) * 100))),
        driversRotated: Array.from(driverSet), driversRotatedCount: driverSet.size,
        missionsCount: winEvs.filter((h) => h.eventType === 'mission_start').length,
        totalKm: Math.round(winEvs.reduce((s, h) => s + (Number(h.distanceKm || h.estimatedDistanceKm) || 0), 0)),
        fuelLiters, refillCount: tRefs.length, fuelCostDA,
        maintenanceCount: tMaints.length, maintenanceCostDA: maintCostDA + Math.round(tRLogs.reduce((s, l) => s + (Number(l.cost) || 0), 0)),
        vidangeCount: vidLogs.length, lastVidangeDate: lastVid ? lastVid.date : null, lastVidangeKm: lastVidKm,
        nextVidangeKm: nextVidKm, vidangeRemainingKm: vidRemKm, vidangeStatus: vidStatus,
        recurringAnomaliesCount: earlyAnom + lateAnom, earlyAnomalies: earlyAnom, lateAnomalies: lateAnom,
        speedViolations: tSpeeds, totalZoneVisits: tZones.length, totalZoneDwellHours,
        topZone: zoneVisits[0] ? `${zoneVisits[0].zoneName} (${zoneVisits[0].count}x)` : '—',
        zoneVisits: zoneVisits.slice(0, 15),
        driverTimeline: winEvs.slice(-20).reverse().map((h) => ({ date: h.timestamp || h.createdAt, eventType: h.eventType, driverName: h.driverName || '', previousSituation: h.previousSituation || '', newSituation: h.newSituation || '', destination: h.destination || '', notes: h.notes || '' })),
        recentMaintLogs: tMaints.slice().sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 12).map((m) => ({ date: m.date, type: m.type, status: m.status, odometer: m.odometer || 0, cost: Number(m.cost || m.totalCost) || 0, location: m.location || '', note: m.note || '' })),
        recentRecurringLogs: tRLogs.slice().sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 10)
      };
    });

    const avg = (arr, fn) => arr.length ? Math.round(arr.reduce((s, x) => s + fn(x), 0) / arr.length) : 0;
    const sum = (arr, fn) => Math.round(arr.reduce((s, x) => s + fn(x), 0) * 10) / 10;
    const summary = {
      periodDays: isAll ? 'all' : daysNum,
      transport: {
        totalDrivers: driverReports.length, totalTrucks: truckReports.length,
        totalMissions: sum(driverReports, (d) => d.missionsCount),
        totalKm: Math.round(sum(truckReports, (t) => t.totalKm)),
        avgDriverAvailabilityPct: avg(driverReports, (d) => d.availabilityPct),
        avgTruckUptimePct: avg(truckReports, (t) => t.uptimePct),
        totalDriverReposDays: sum(driverReports, (d) => d.situations.repos.days),
        totalDriverMaladieDays: sum(driverReports, (d) => d.situations.maladie.days),
        totalDriverCongeDays: sum(driverReports, (d) => d.situations.conge.days),
        totalDriverSwaps: sum(driverReports, (d) => d.truckSwapsCount),
        topActiveDriver: [...driverReports].sort((a, b) => (b.missionsCount - a.missionsCount) || (b.availabilityPct - a.availabilityPct))[0]?.name || '—',
        mostAbsentDriver: [...driverReports].sort((a, b) => b.absenceDays - a.absenceDays)[0]?.name || '—'
      },
      maintenance: {
        totalMaintenanceEvents: sum(truckReports, (t) => t.maintenanceCount),
        totalMaintenanceCostDA: Math.round(sum(truckReports, (t) => t.maintenanceCostDA)),
        totalFuelLiters: Math.round(sum(truckReports, (t) => t.fuelLiters)),
        totalPanneDays: sum(truckReports, (t) => t.situations.panne.days),
        totalMaintDays: sum(truckReports, (t) => t.situations.maintenance.days),
        totalRecurringAnomalies: sum(truckReports, (t) => t.recurringAnomaliesCount),
        earlyAnomalies: sum(truckReports, (t) => t.earlyAnomalies),
        lateAnomalies: sum(truckReports, (t) => t.lateAnomalies),
        mostCostlyTruck: [...truckReports].sort((a, b) => b.maintenanceCostDA - a.maintenanceCostDA)[0]?.truckName || '—',
        mostBrokenTruck: [...truckReports].sort((a, b) => b.downtimeDays - a.downtimeDays)[0]?.truckName || '—'
      }
    };
    const globalZonesMap = new Map();
    zoneEvs.forEach((z) => {
      const zn = String(z.zoneName || 'Zone inconnue').trim();
      const cur = globalZonesMap.get(zn) || { zoneName: zn, zoneType: z.zoneType || 'unknown', totalVisits: 0, totalDwellHours: 0, byTruck: {} };
      cur.totalVisits += 1;
      cur.totalDwellHours = Math.round((cur.totalDwellHours + (Number(z.durationMinutes) || 0) / 60) * 10) / 10;
      const tn = String(z.truckName || z.deviceId || '');
      if (tn) cur.byTruck[tn] = (cur.byTruck[tn] || 0) + 1;
      globalZonesMap.set(zn, cur);
    });
    const zoneVisitsSummary = Array.from(globalZonesMap.values()).map((z) => {
      const entries = Object.entries(z.byTruck).sort((a, b) => b[1] - a[1]);
      return {
        zoneName: z.zoneName, zoneType: z.zoneType, totalVisits: z.totalVisits,
        uniqueTrucks: entries.length, totalDwellHours: z.totalDwellHours,
        topTruck: entries[0] ? `${entries[0][0]} (${entries[0][1]}x)` : '—',
        trucksBreakdown: entries.slice(0, 10).map(([truckName, count]) => ({ truckName, count }))
      };
    }).sort((a, b) => b.totalVisits - a.totalVisits);

    return { summary, drivers: driverReports, trucks: truckReports, zoneVisitsSummary };
  }

  function registerRecurringAndKpiRoutes(app, deps) {
    const { checkAccess, auditSafety } = deps;
    const RuleM = deps.RecurringRule || RecurringRule;
    const LogM = deps.RecurringRuleLog || RecurringRuleLog;

    app.get('/api/recurring/status', checkAccess, async (req, res) => {
      try {
        const data = await evaluateRecurringRules(deps, {
          category: req.query.category || 'all',
          ruleId: req.query.ruleId || '',
          deviceId: req.query.deviceId || ''
        });
        res.json(data);
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.get('/api/recurring/rules', checkAccess, async (req, res) => {
      try {
        await ensureDefaultRecurringRules(RuleM);
        res.json(await RuleM.find({}).sort({ createdAt: 1 }).lean());
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.post('/api/recurring/rules', checkAccess, async (req, res) => {
      try {
        const b = req.body || {};
        if (!b.name || !b.triggerType || !Number(b.intervalValue)) {
          return res.status(400).json({ error: 'name, triggerType et intervalValue (>0) sont requis.' });
        }
        const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
        const ruleId = b.ruleId || `RULE_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const startOdometerMap = {};
        if (deps.Truck) {
          const allT = await deps.Truck.find({}).select('deviceId odometer manualOdometer').lean().catch(() => []);
          allT.forEach((tk) => { startOdometerMap[String(tk.deviceId)] = Math.round(Number(tk.odometer || tk.manualOdometer) || 0); });
        }
        const doc = await RuleM.create({
          ruleId, name: String(b.name).trim(), category: b.category || 'maintenance',
          icon: b.icon || '🔁', color: b.color || '#3b82f6', triggerType: b.triggerType,
          targetZoneName: String(b.targetZoneName || '').trim(),
          intervalValue: Number(b.intervalValue),
          warnBefore: Number(b.warnBefore) || Math.round(Number(b.intervalValue) * 0.1),
          scope: b.scope === 'specific' ? 'specific' : 'all',
          truckDeviceIds: Array.isArray(b.truckDeviceIds) ? b.truckDeviceIds.map(String) : [],
          truckNames: Array.isArray(b.truckNames) ? b.truckNames.map(String) : [],
          earlyTolerancePct: Number(b.earlyTolerancePct ?? 20),
          lateTolerancePct: Number(b.lateTolerancePct ?? 10),
          enabled: b.enabled !== false, notifyUsers: b.notifyUsers !== false,
          notificationChannels: Array.isArray(b.notificationChannels) ? b.notificationChannels.map(String) : ['app', 'ai', 'anomaly'],
          startOdometerMap,
          notes: String(b.notes || ''), createdBy: actor
        });
        res.json({ success: true, rule: doc });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.put('/api/recurring/rules/:ruleId', checkAccess, async (req, res) => {
      try {
        const b = req.body || {};
        const upd = {};
        ['name', 'category', 'icon', 'color', 'triggerType', 'targetZoneName', 'scope', 'notes'].forEach((k) => { if (b[k] !== undefined) upd[k] = b[k]; });
        ['intervalValue', 'warnBefore', 'earlyTolerancePct', 'lateTolerancePct'].forEach((k) => { if (b[k] !== undefined) upd[k] = Number(b[k]); });
        if (b.enabled !== undefined) upd.enabled = !!b.enabled;
        if (b.notifyUsers !== undefined) upd.notifyUsers = !!b.notifyUsers;
        if (Array.isArray(b.notificationChannels)) upd.notificationChannels = b.notificationChannels.map(String);
        if (Array.isArray(b.truckDeviceIds)) upd.truckDeviceIds = b.truckDeviceIds.map(String);
        if (Array.isArray(b.truckNames)) upd.truckNames = b.truckNames.map(String);
        const rule = await RuleM.findOneAndUpdate({ ruleId: req.params.ruleId }, { $set: upd }, { new: true });
        if (!rule) return res.status(404).json({ error: 'Règle introuvable' });
        res.json({ success: true, rule });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.delete('/api/recurring/rules/:ruleId', checkAccess, async (req, res) => {
      try {
        const existing = await RuleM.findOne({ ruleId: req.params.ruleId }).lean();
        if (!existing) return res.status(404).json({ error: 'Règle introuvable' });
        if (auditSafety) {
          await auditSafety.recordSafetyBackup({
            modelName: 'RecurringRule', docId: existing._id, action: 'delete',
            previousDoc: existing, summary: `Suppression règle récurrente ${existing.name}`,
            performedBy: auditSafety.getReqUsername(req)
          });
        }
        await RuleM.deleteOne({ ruleId: req.params.ruleId });
        res.json({ success: true, deletedRuleId: req.params.ruleId });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.post('/api/recurring/log', checkAccess, async (req, res) => {
      try {
        const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
        const result = await logRecurringAction(deps, req.body || {}, actor);
        res.json(result);
      } catch (e) { res.status(400).json({ error: e.message }); }
    });

    app.delete('/api/recurring/logs/:logId', checkAccess, async (req, res) => {
      try {
        const existing = await LogM.findOne({ logId: req.params.logId }).lean();
        if (!existing) return res.status(404).json({ error: 'Entrée introuvable' });
        if (auditSafety) {
          await auditSafety.recordSafetyBackup({
            modelName: 'RecurringRuleLog', docId: existing._id, action: 'delete',
            previousDoc: existing, summary: `Suppression log récurrent ${existing.ruleName} (${existing.truckName})`,
            performedBy: auditSafety.getReqUsername(req)
          });
        }
        await LogM.deleteOne({ logId: req.params.logId });
        res.json({ success: true, deletedLogId: req.params.logId });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.post('/api/recurring/purge-defaults', checkAccess, async (req, res) => {
      try {
        const defaultIds = DEFAULT_RULES.map((r) => r.ruleId);
        const del = await RuleM.deleteMany({ ruleId: { $in: defaultIds }, createdBy: 'System' });
        res.json({ success: true, deletedCount: del.deletedCount || 0 });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.get('/api/kpi/drivers-trucks', checkAccess, async (req, res) => {
      try {
        const data = await computeDriverAndTruckKPIs(deps, {
          days: req.query.days || '90',
          driverName: req.query.driverName || '',
          truckName: req.query.truckName || ''
        });
        res.json(data);
      } catch (e) { res.status(500).json({ error: e.message }); }
    });
  }

  return {
    RecurringRule, RecurringRuleLog, ensureDefaultRecurringRules,
    evaluateRecurringRules, logRecurringAction, computeDriverAndTruckKPIs,
    registerRecurringAndKpiRoutes, unitLabel
  };
})();

module.exports = {
  registerAtelierRoutes: _atelierRoutesMod,
  registerVidangeSmartRoutes: _vidangeSmartMod.registerRoutes,
  registerDemandeServiceRoutes: _demandeServiceMod.registerRoutes,
  registerRecurringAndKpiRoutes: _recurringAndKpiMod.registerRecurringAndKpiRoutes,
  evaluateRecurringRules: _recurringAndKpiMod.evaluateRecurringRules,
  logRecurringAction: _recurringAndKpiMod.logRecurringAction,
  computeDriverAndTruckKPIs: _recurringAndKpiMod.computeDriverAndTruckKPIs,
  RecurringRule: _recurringAndKpiMod.RecurringRule,
  RecurringRuleLog: _recurringAndKpiMod.RecurringRuleLog,
  generateDocxBuffer: _demandeServiceMod.generateDocxBuffer,
  closestVidangePackKm: _demandeServiceMod.closestVidangePackKm,
  buildDesignationTitle: _demandeServiceMod.buildDesignationTitle,
  formatTractorLabel: _demandeServiceMod.formatTractorLabel
};
