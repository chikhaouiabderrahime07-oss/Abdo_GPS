'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

// Stub node-fetch BEFORE requiring server.js so getLiveTrucksSnapshot is deterministic & offline
const nodeFetchPath = require.resolve('node-fetch');
const origNodeFetchModule = require.cache[nodeFetchPath];
const MOCK_LIVE_TRUCKS = [
  { id: '1001', imei: '1001', name: 'T001', lat: 34.85, lng: 5.72, speed: 0, odometer: 120000, fuelLiters: 420, dt_tracker: new Date().toISOString() },
  { id: '1002', imei: '1002', name: 'T002', lat: 36.75, lng: 3.05, speed: 60, odometer: 95000, fuelLiters: 310, dt_tracker: new Date().toISOString() },
  { id: '1003', imei: '1003', name: 'T003', lat: 35.69, lng: -0.63, speed: 0, odometer: 80000, fuelLiters: 500, dt_tracker: new Date().toISOString() }
];

const origGlobalFetch = global.fetch;
let globalFetchHandler = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}' });
global.fetch = (...args) => globalFetchHandler(...args);

const nodeFetchStub = async (url, opts) => {
  if (String(url || '').includes('webgps.dz')) {
    return {
      ok: true,
      status: 200,
      json: async () => MOCK_LIVE_TRUCKS,
      text: async () => JSON.stringify(MOCK_LIVE_TRUCKS)
    };
  }
  return global.fetch(url, opts);
};
nodeFetchStub.isRedirect = () => false;

require.cache[nodeFetchPath] = {
  id: nodeFetchPath,
  filename: nodeFetchPath,
  loaded: true,
  exports: nodeFetchStub
};

const { app, models, SYSTEM_SETTINGS, reconcileVidangeOverrideForDevice } = require('../server');
const backendSecurity = require('../backend-security');

function newId() {
  return new mongoose.Types.ObjectId().toString();
}

function getPath(obj, dotPath) {
  const parts = String(dotPath).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function valuesEqual(a, b) {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function matchesCondition(val, cond) {
  if (cond instanceof RegExp) {
    return cond.test(String(val == null ? '' : val));
  }
  if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId)) {
    const ops = Object.keys(cond);
    if (ops.some((k) => k.startsWith('$'))) {
      for (const op of ops) {
        const arg = cond[op];
        if (op === '$in') {
          const list = Array.isArray(arg) ? arg : [];
          if (!list.some((x) => (x instanceof RegExp ? x.test(String(val ?? '')) : valuesEqual(val, x)))) return false;
        } else if (op === '$nin') {
          const list = Array.isArray(arg) ? arg : [];
          if (list.some((x) => (x instanceof RegExp ? x.test(String(val ?? '')) : valuesEqual(val, x)))) return false;
        } else if (op === '$ne') {
          if (valuesEqual(val, arg)) return false;
        } else if (op === '$gt') {
          const v = val instanceof Date ? val.getTime() : Number(val);
          const a = arg instanceof Date ? arg.getTime() : Number(arg);
          if (!(v > a)) return false;
        } else if (op === '$gte') {
          const v = val instanceof Date ? val.getTime() : Number(val);
          const a = arg instanceof Date ? arg.getTime() : Number(arg);
          if (!(v >= a)) return false;
        } else if (op === '$lt') {
          const v = val instanceof Date ? val.getTime() : Number(val);
          const a = arg instanceof Date ? arg.getTime() : Number(arg);
          if (!(v < a)) return false;
        } else if (op === '$lte') {
          const v = val instanceof Date ? val.getTime() : Number(val);
          const a = arg instanceof Date ? arg.getTime() : Number(arg);
          if (!(v <= a)) return false;
        } else if (op === '$exists') {
          const exists = val !== undefined;
          if (Boolean(arg) !== exists) return false;
        } else if (op === '$regex') {
          const rx = arg instanceof RegExp ? arg : new RegExp(String(arg), cond.$options || '');
          if (!rx.test(String(val == null ? '' : val))) return false;
        }
      }
      return true;
    }
  }
  return valuesEqual(val, cond);
}

function matchesFilter(doc, filter = {}) {
  if (!filter || typeof filter !== 'object') return true;
  for (const [k, cond] of Object.entries(filter)) {
    if (k === '$or') {
      if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false;
    } else if (k === '$and') {
      if (!Array.isArray(cond) || !cond.every((sub) => matchesFilter(doc, sub))) return false;
    } else {
      const val = getPath(doc, k);
      if (!matchesCondition(val, cond)) return false;
    }
  }
  return true;
}

function applyUpdate(doc, update) {
  if (!update || typeof update !== 'object') return;
  const hasDollar = Object.keys(update).some((k) => k.startsWith('$'));
  if (!hasDollar) {
    Object.keys(update).forEach((k) => {
      if (k !== '_id') doc[k] = update[k];
    });
    return;
  }
  if (update.$set && typeof update.$set === 'object') {
    Object.entries(update.$set).forEach(([k, v]) => {
      doc[k] = v;
    });
  }
  if (update.$unset && typeof update.$unset === 'object') {
    Object.keys(update.$unset).forEach((k) => {
      delete doc[k];
    });
  }
}

function createMemoryModel(initialDocs = []) {
  const store = initialDocs.map((d) => ({ _id: d._id ? String(d._id) : newId(), ...structuredClone(d) }));

  function wrapDoc(raw) {
    if (!raw) return null;
    const doc = Object.assign({}, raw);
    Object.defineProperty(doc, 'save', {
      enumerable: false,
      value: async function save() {
        const plain = {};
        for (const k of Object.keys(this)) plain[k] = this[k];
        if (!plain._id) plain._id = newId();
        const idx = store.findIndex((x) => String(x._id) === String(plain._id));
        if (idx >= 0) store[idx] = Object.assign({}, store[idx], plain);
        else store.push(plain);
        this._id = plain._id;
        return this;
      }
    });
    Object.defineProperty(doc, 'toObject', {
      enumerable: false,
      value: function toObject() {
        const out = {};
        for (const k of Object.keys(this)) out[k] = this[k];
        return out;
      }
    });
    return doc;
  }

  function makeQuery(computeFn, single = false) {
    let sortSpec = null;
    let limitN = null;
    const exec = async (leanMode = false) => {
      let rows = computeFn();
      if (sortSpec) {
        const entries = Object.entries(sortSpec);
        rows = [...rows].sort((a, b) => {
          for (const [field, dir] of entries) {
            const av = a[field] instanceof Date ? a[field].getTime() : (a[field] ?? 0);
            const bv = b[field] instanceof Date ? b[field].getTime() : (b[field] ?? 0);
            if (av < bv) return dir < 0 ? 1 : -1;
            if (av > bv) return dir < 0 ? -1 : 1;
          }
          return 0;
        });
      }
      if (limitN !== null && limitN > 0) rows = rows.slice(0, limitN);
      if (single) {
        const hit = rows[0] || null;
        return hit ? (leanMode ? structuredClone(hit) : wrapDoc(hit)) : null;
      }
      return rows.map((r) => (leanMode ? structuredClone(r) : wrapDoc(r)));
    };
    const q = {
      sort(s) { sortSpec = s; return q; },
      limit(n) { limitN = n; return q; },
      select() { return q; },
      lean() { return exec(true); },
      then(res, rej) { return exec(false).then(res, rej); }
    };
    return q;
  }

  const model = {
    _store: store,
    reset(docs = []) {
      store.length = 0;
      for (const d of docs) store.push({ _id: d._id ? String(d._id) : newId(), ...structuredClone(d) });
    },
    find(filter = {}) {
      return makeQuery(() => store.filter((d) => matchesFilter(d, filter)), false);
    },
    findOne(filter = {}) {
      return makeQuery(() => store.filter((d) => matchesFilter(d, filter)), true);
    },
    findById(id) {
      return makeQuery(() => store.filter((d) => String(d._id) === String(id)), true);
    },
    async create(input) {
      if (Array.isArray(input)) return model.insertMany(input);
      const rec = { _id: input && input._id ? String(input._id) : newId(), createdAt: new Date(), timestamp: input?.timestamp || new Date(), ...structuredClone(input || {}) };
      store.push(rec);
      return wrapDoc(rec);
    },
    async insertMany(arr) {
      const inserted = [];
      for (const item of arr || []) {
        const rec = { _id: item && item._id ? String(item._id) : newId(), createdAt: new Date(), ...structuredClone(item || {}) };
        store.push(rec);
        inserted.push(wrapDoc(rec));
      }
      return inserted;
    },
    async findOneAndUpdate(filter, update, opts = {}) {
      let idx = store.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) {
        if (!opts.upsert) return null;
        const base = {};
        if (filter && typeof filter === 'object') {
          for (const [k, v] of Object.entries(filter)) {
            if (!k.startsWith('$') && (typeof v !== 'object' || v === null)) base[k] = v;
          }
        }
        const rec = { _id: newId(), ...base };
        applyUpdate(rec, update);
        store.push(rec);
        return wrapDoc(rec);
      }
      const before = structuredClone(store[idx]);
      applyUpdate(store[idx], update);
      return wrapDoc(opts.new ? store[idx] : before);
    },
    async findByIdAndUpdate(id, update, opts = {}) {
      return model.findOneAndUpdate({ _id: String(id) }, update, opts);
    },
    async findOneAndDelete(filter) {
      const idx = store.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) return null;
      const [removed] = store.splice(idx, 1);
      return wrapDoc(removed);
    },
    async findByIdAndDelete(id) {
      return model.findOneAndDelete({ _id: String(id) });
    },
    async updateOne(filter, update, opts = {}) {
      const idx = store.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) {
        if (opts.upsert) {
          await model.findOneAndUpdate(filter, update, opts);
          return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
        }
        return { matchedCount: 0, modifiedCount: 0 };
      }
      applyUpdate(store[idx], update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async updateMany(filter, update) {
      let count = 0;
      for (const d of store) {
        if (matchesFilter(d, filter)) {
          applyUpdate(d, update);
          count++;
        }
      }
      return { matchedCount: count, modifiedCount: count };
    },
    async deleteOne(filter) {
      const idx = store.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) return { deletedCount: 0 };
      store.splice(idx, 1);
      return { deletedCount: 1 };
    },
    async deleteMany(filter = {}) {
      let deletedCount = 0;
      for (let i = store.length - 1; i >= 0; i--) {
        if (matchesFilter(store[i], filter)) {
          store.splice(i, 1);
          deletedCount++;
        }
      }
      return { deletedCount };
    },
    async replaceOne(filter, replacement, opts = {}) {
      const idx = store.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) {
        if (opts.upsert) {
          const rec = { _id: replacement._id ? String(replacement._id) : newId(), ...structuredClone(replacement) };
          store.push(rec);
          return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
        }
        return { matchedCount: 0, modifiedCount: 0 };
      }
      store[idx] = { _id: store[idx]._id, ...structuredClone(replacement) };
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async bulkWrite(ops = []) {
      for (const op of ops) {
        if (op.updateOne) {
          await model.updateOne(op.updateOne.filter, op.updateOne.update, { upsert: !!op.updateOne.upsert });
        }
      }
      return { ok: 1 };
    },
    async countDocuments(filter = {}) {
      return store.filter((d) => matchesFilter(d, filter)).length;
    },
    async aggregate() {
      return [];
    }
  };

  return model;
}

function requestJson(baseUrl, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'x-access-code': 'TEST_ACCESS_CODE',
        'x-fleet-user': 'TestOperator',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data || '{}') });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test.describe('AI Operational Writes, Bulk Confirmation & Immutable History', () => {
  let server;
  let baseUrl;
  let nextGeminiToolCall = null;
  let lastToolResult = null;
  const savedStubs = [];

  const stores = {
    AccessCode: createMemoryModel([{ code: 'TEST_ACCESS_CODE' }]),
    Truck: createMemoryModel([]),
    Driver: createMemoryModel([]),
    Trailer: createMemoryModel([]),
    Maintenance: createMemoryModel([]),
    FleetAssignmentHistory: createMemoryModel([]),
    VehicleReference: createMemoryModel([]),
    Refuel: createMemoryModel([]),
    RepairOrder: createMemoryModel([]),
    Settings: createMemoryModel([]),
    SafetyBackup: createMemoryModel([]),
    ChangeAuditLog: createMemoryModel([]),
    AtelierBon: createMemoryModel([]),
    Decouchage: createMemoryModel([]),
    TransportReportEntry: createMemoryModel([]),
    ZoneEvent: createMemoryModel([])
  };

  function wireMockModel(targetModel, memModel) {
    if (!targetModel || !memModel) return;
    const methods = [
      'find', 'findOne', 'findById', 'create', 'insertMany',
      'findOneAndUpdate', 'findByIdAndUpdate', 'findOneAndDelete', 'findByIdAndDelete',
      'updateOne', 'updateMany', 'deleteOne', 'deleteMany',
      'replaceOne', 'bulkWrite', 'countDocuments', 'aggregate'
    ];
    for (const m of methods) {
      const hadOwn = Object.prototype.hasOwnProperty.call(targetModel, m);
      const orig = targetModel[m];
      targetModel[m] = (...args) => memModel[m](...args);
      savedStubs.push(() => {
        if (hadOwn) targetModel[m] = orig;
        else delete targetModel[m];
      });
    }
  }

  test.before(async () => {
    globalFetchHandler = async (url, init) => {
      const u = String(url || '');
      if (u.includes('generativelanguage.googleapis.com')) {
        const body = init && init.body ? JSON.parse(init.body) : {};
        const contents = body.contents || [];
        const last = contents[contents.length - 1];
        const fnRespPart = last && Array.isArray(last.parts) && last.parts.find((p) => p.functionResponse);
        if (!fnRespPart && nextGeminiToolCall) {
          const call = nextGeminiToolCall;
          nextGeminiToolCall = null;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ content: { parts: [{ functionCall: call }] } }]
            })
          };
        }
        if (fnRespPart) {
          lastToolResult = fnRespPart.functionResponse.response.result;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: { parts: [{ text: `Action traitée : ${JSON.stringify(lastToolResult || {})}` }] }
            }]
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
    };

    wireMockModel(models.AccessCode, stores.AccessCode);
    wireMockModel(models.Truck, stores.Truck);
    wireMockModel(models.Driver, stores.Driver);
    wireMockModel(models.Trailer, stores.Trailer);
    wireMockModel(models.Maintenance, stores.Maintenance);
    wireMockModel(models.FleetAssignmentHistory, stores.FleetAssignmentHistory);
    wireMockModel(models.VehicleReference, stores.VehicleReference);
    wireMockModel(models.Refuel, stores.Refuel);
    wireMockModel(models.RepairOrder, stores.RepairOrder);
    // Keep Settings stubbed for any deferred emailAlerts saveSettings timer
    models.Settings.findOne = (...args) => stores.Settings.findOne(...args);
    models.Settings.findOneAndUpdate = (...args) => stores.Settings.findOneAndUpdate(...args);
    wireMockModel(models.Decouchage, stores.Decouchage);
    wireMockModel(models.TransportReportEntry, stores.TransportReportEntry);
    wireMockModel(models.ZoneEvent, stores.ZoneEvent);
    wireMockModel(models.AtelierBon || mongoose.models.AtelierBon, stores.AtelierBon);
    wireMockModel(mongoose.models.SafetyBackup, stores.SafetyBackup);
    wireMockModel(mongoose.models.ChangeAuditLog, stores.ChangeAuditLog);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  test.after(async () => {
    while (savedStubs.length) savedStubs.pop()();
    global.fetch = origGlobalFetch;
    if (origNodeFetchModule) require.cache[nodeFetchPath] = origNodeFetchModule;
    else delete require.cache[nodeFetchPath];
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test.beforeEach(() => {
    nextGeminiToolCall = null;
    lastToolResult = null;
    SYSTEM_SETTINGS.vidangeOverrides = {};
    SYSTEM_SETTINGS.VIDANGE_OVERRIDES = SYSTEM_SETTINGS.vidangeOverrides;

    stores.Truck.reset([
      { deviceId: '1001', truckName: 'T001', immatriculation: '00101-116-07', odometer: 120000, driverId: 'DRV_1', driverName: 'Ali Benali', driverPhone: '0550112233', situation: 'disponible' },
      { deviceId: '1002', truckName: 'T002', immatriculation: '00102-116-07', odometer: 95000, driverId: '', driverName: '', driverPhone: '', situation: 'disponible' },
      { deviceId: '1003', truckName: 'T003', immatriculation: '00103-116-07', odometer: 80000, driverId: '', driverName: '', driverPhone: '', situation: 'disponible' }
    ]);
    stores.Driver.reset([
      { driverId: 'DRV_1', name: 'Ali Benali', phone: '0550112233', situation: 'disponible', assignedTruckDeviceId: '1001', assignedTruckName: 'T001' }
    ]);
    stores.Trailer.reset([]);
    stores.Maintenance.reset([]);
    stores.FleetAssignmentHistory.reset([]);
    stores.VehicleReference.reset([]);
    stores.Refuel.reset([]);
    stores.RepairOrder.reset([]);
    stores.SafetyBackup.reset([]);
    stores.ChangeAuditLog.reset([]);
  });

  test('Single-item normal writes: driver profile/situation update via AI executes directly with SafetyBackup + Audit + History', async () => {
    nextGeminiToolCall = {
      name: 'propose_update_driver',
      args: { driverName: 'Ali Benali', phone: '0661998877', situation: 'repos', notes: 'Repos hebdomadaire' }
    };

    const res = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Mets le chauffeur Ali Benali en repos et change son numéro vers 0661998877'
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(lastToolResult);
    assert.equal(lastToolResult.applied, false, 'NO auto-write allowed before double confirmation');
    assert.equal(lastToolResult.requiresDoubleConfirm, true);

    const card = (res.body.actions || []).find((a) => a.type === 'ai_proposal');
    assert.ok(card, 'Expected ai_proposal action card');
    assert.equal(card.applied, false);
    assert.equal(stores.Driver._store.find((d) => d.driverId === 'DRV_1').situation, 'disponible', 'ZERO DB mutation before double confirm');

    // Unconfirmed execute must be rejected
    const badExec = await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${card.proposalId}`, {});
    assert.equal(badExec.status, 400);

    // Explicit double confirmation succeeds cleanly
    const execRes = await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${card.proposalId}`, { confirmedDouble: true });
    assert.equal(execRes.status, 200);
    assert.ok(execRes.body.backupId, 'Write must return backupId');

    const drv = stores.Driver._store.find((d) => d.driverId === 'DRV_1');
    assert.equal(drv.phone, '0661998877');
    assert.equal(drv.situation, 'repos');

    const hist = stores.FleetAssignmentHistory._store.find((h) => h.driverId === 'DRV_1' && h.eventType === 'status_change');
    assert.ok(hist, 'FleetAssignmentHistory must record situation change');
    assert.equal(hist.previousSituation, 'disponible');
    assert.equal(hist.newSituation, 'repos');

    assert.equal(stores.SafetyBackup._store.length, 1);
    assert.equal(stores.SafetyBackup._store[0].action, 'AI_SINGLE_ACTION');
    assert.equal(stores.ChangeAuditLog._store.length, 1);
  });

  test('Driver movement from Truck A to Truck B via POST /api/fleet/assign AND AI propose_update_driver', async () => {
    // 1. Move Ali Benali from T001 -> T002 via REST POST /api/fleet/assign
    const assignRes = await requestJson(baseUrl, 'POST', '/api/fleet/assign', {
      deviceId: '1002',
      truckName: 'T002',
      driverId: 'DRV_1',
      driverName: 'Ali Benali',
      driverPhone: '0550112233'
    });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.success, true);

    let t1 = stores.Truck._store.find((t) => t.deviceId === '1001');
    let t2 = stores.Truck._store.find((t) => t.deviceId === '1002');
    assert.equal(t1.driverId, '');
    assert.equal(t1.driverName, '');
    assert.equal(t2.driverId, 'DRV_1');
    assert.equal(t2.driverName, 'Ali Benali');

    const restHist = stores.FleetAssignmentHistory._store.find((h) => h.eventType === 'swap_truck');
    assert.ok(restHist, 'POST /api/fleet/assign must insert swap_truck history');
    assert.equal(restHist.fromTruckName, 'T001');
    assert.equal(restHist.toTruckName, 'T002');
    assert.match(restHist.notes, /moved from T001 to T002/i);

    // 2. Now move Ali Benali from T002 -> T003 via AI propose_update_driver
    nextGeminiToolCall = {
      name: 'propose_update_driver',
      args: { driverName: 'Ali Benali', assignedTruckName: 'T003', reason: 'Affectation mission Ouest' }
    };
    const aiRes = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Déplace Ali Benali vers le camion T003'
    });
    assert.equal(aiRes.status, 200);
    assert.equal(lastToolResult.applied, false);
    const moveExec = await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${lastToolResult.proposalId}`, { confirmedDouble: true });
    assert.equal(moveExec.status, 200);

    t2 = stores.Truck._store.find((t) => t.deviceId === '1002');
    const t3 = stores.Truck._store.find((t) => t.deviceId === '1003');
    assert.equal(t2.driverId, '');
    assert.equal(t2.driverName, '');
    assert.equal(t3.driverId, 'DRV_1');
    assert.equal(t3.driverName, 'Ali Benali');

    const aiHist = stores.FleetAssignmentHistory._store.find((h) => h.eventType === 'swap_truck' && h.toTruckName === 'T003');
    assert.ok(aiHist, 'AI propose_update_driver must insert swap_truck history');
    assert.equal(aiHist.fromTruckName, 'T002');
    assert.equal(aiHist.toTruckName, 'T003');
    assert.match(aiHist.notes, /moved from T002 to T003/i);
  });

  test('Manual vidange order creation inserts Maintenance and reconciles vidangeOverrides', async () => {
    nextGeminiToolCall = {
      name: 'propose_vidange_declaration',
      args: { truckName: 'T001', odometer: 120500, location: 'Atelier Biskra', note: 'Vidange complète 120500' }
    };

    const res1 = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Déclare une vidange manuelle pour T001 à 120500 km'
    });
    assert.equal(res1.status, 200);
    assert.equal(lastToolResult.applied, false);
    assert.equal(stores.Maintenance._store.length, 0);
    assert.equal((await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${lastToolResult.proposalId}`, { confirmedDouble: true })).status, 200);
    assert.equal(stores.Maintenance._store.length, 1);
    assert.equal(stores.Maintenance._store[0].type, 'Vidange');
    assert.equal(stores.Maintenance._store[0].odometer, 120500);
    assert.ok(SYSTEM_SETTINGS.vidangeOverrides['1001'], 'vidangeOverrides must be reconciled for device 1001');
    assert.equal(SYSTEM_SETTINGS.vidangeOverrides['1001'].lastVidangeKm, 120500);

    // Also verify propose_add_maintenance_record with higher odometer updates vidangeOverrides cleanly
    nextGeminiToolCall = {
      name: 'propose_add_maintenance_record',
      args: { truckName: 'T001', type: 'Vidange Moteur', odometer: 121000, location: 'Atelier Biskra', cost: 45000 }
    };
    const res2 = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Ajoute une Vidange Moteur sur T001 à 121000 km'
    });
    assert.equal(res2.status, 200);
    assert.equal(lastToolResult.applied, false);
    assert.equal((await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${lastToolResult.proposalId}`, { confirmedDouble: true })).status, 200);
    assert.equal(stores.Maintenance._store.length, 2);
    assert.equal(SYSTEM_SETTINGS.vidangeOverrides['1001'].lastVidangeKm, 121000);
  });

  test('Single truck paper upsert (propose_upsert_document) creates/updates VehicleReference directly', async () => {
    nextGeminiToolCall = {
      name: 'propose_upsert_document',
      args: { truckName: 'T001', documentType: 'Assurance', expiryDate: '2027-06-30', docNumber: 'ASS-1001' }
    };

    const res = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Ajoute Assurance pour T001 expire le 2027-06-30'
    });
    assert.equal(res.status, 200);
    assert.equal(lastToolResult.applied, false);
    assert.equal(stores.VehicleReference._store.length, 0);
    assert.equal((await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${lastToolResult.proposalId}`, { confirmedDouble: true })).status, 200);
    assert.equal(stores.VehicleReference._store.length, 1);
    assert.equal(stores.VehicleReference._store[0].deviceId, '1001');
    assert.equal(stores.VehicleReference._store[0].refName, 'Assurance');
    assert.equal(stores.VehicleReference._store[0].refNumber, 'ASS-1001');
  });

  test('Bulk multi-truck papers return preview with ZERO DB writes until POST /api/ai/actions/execute/:proposalId', async () => {
    nextGeminiToolCall = {
      name: 'propose_bulk_documents_action',
      args: {
        action: 'upsert',
        truckNames: ['all'],
        documentTypes: ['Assurance', 'Contrôle Technique'],
        expiryDate: '2027-12-31'
      }
    };

    const propRes = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Ajoute Assurance et Contrôle Technique pour tous les camions jusqu au 2027-12-31'
    });
    assert.equal(propRes.status, 200);
    assert.equal(lastToolResult.previewReady, true);
    assert.equal(lastToolResult.requiresConfirmation, true);
    assert.equal(lastToolResult.isBulk, true);
    assert.equal(stores.VehicleReference._store.length, 0, 'ZERO VehicleReference writes allowed before confirmation');

    const card = (propRes.body.actions || []).find((a) => a.type === 'ai_proposal');
    assert.ok(card);
    assert.equal(card.isBulk, true);
    assert.equal(card.requiresConfirmation, true);
    assert.equal(card.requiresSuperuser, false);
    assert.equal(card.applied, false);
    assert.ok(card.previewRows.length >= 6, 'Preview must list affected truck/document rows (3 trucks x 2 docs)');

    const execRes = await requestJson(baseUrl, 'POST', `/api/ai/actions/execute/${card.proposalId}`, { confirmedDouble: true });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.body.success, true);
    assert.equal(execRes.body.appliedCount, 6);
    assert.equal(stores.VehicleReference._store.length, 6);
  });

  test('Bulk multi-truck papers persist ONLY after chat confirmation "oui" with pendingProposalId', async () => {
    nextGeminiToolCall = {
      name: 'propose_bulk_documents_action',
      args: {
        action: 'add',
        truckNames: ['all'],
        documentTypes: ['Assurance', 'Contrôle Technique'],
        expiryDate: '2028-01-15'
      }
    };

    const propRes = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'Ajoute Assurance et Contrôle Technique pour tous les camions'
    });
    assert.equal(propRes.status, 200);
    assert.equal(stores.VehicleReference._store.length, 0, 'ZERO writes before chat confirmation');

    const card = (propRes.body.actions || []).find((a) => a.type === 'ai_proposal');
    assert.ok(card && card.proposalId);

    // Casual chat "oui" must NOT write to MongoDB — opens DB Guard Modal instead!
    const guardRes = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'oui',
      pendingProposalId: card.proposalId
    });
    assert.equal(guardRes.status, 200);
    assert.equal(guardRes.body.mode, 'action-guard');
    assert.equal(stores.VehicleReference._store.length, 0, 'Casual "oui" must NOT bypass double-confirm modal');

    // Explicit double-confirmed execution succeeds
    const confirmRes = await requestJson(baseUrl, 'POST', '/api/ai/chat', {
      message: 'oui',
      confirmedProposalId: card.proposalId,
      confirmedDouble: true
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.body.success, true);
    assert.equal(confirmRes.body.confirmedProposalId, card.proposalId);
    assert.equal(confirmRes.body.applied, true);
    assert.equal(confirmRes.body.appliedCount, 6);
    assert.equal(stores.VehicleReference._store.length, 6);
  });

  test('Erroneous vidange single-entry fix/delete succeeds without 403 disconnect while restoreBackupById & driver history stay protected', async () => {
    const vidDoc = await stores.Maintenance.create({
      deviceId: '1001',
      truckName: 'T001',
      type: 'Vidange Complète',
      odometer: 120000,
      date: new Date(),
      status: 'termine'
    });

    // 1. POST /api/maintenance/update allows fixing a wrong vidange entry
    const updTypeRes = await requestJson(baseUrl, 'POST', '/api/maintenance/update', { id: vidDoc._id, type: 'Vidange + Filtre', odometer: 120500 });
    assert.equal(updTypeRes.status, 200);
    assert.equal(stores.Maintenance._store[0].odometer, 120500);

    // 2. PATCH /api/maintenance/:id/classify succeeds cleanly without 403
    const clsRes = await requestJson(baseUrl, 'PATCH', `/api/maintenance/${vidDoc._id}/classify`, { type: 'Pneus' });
    assert.equal(clsRes.status, 200);
    assert.equal(stores.Maintenance._store[0].type, 'Pneus');

    // 3. PATCH /api/maintenance/:id/cancel succeeds cleanly without 403
    const cancelRes = await requestJson(baseUrl, 'PATCH', `/api/maintenance/${vidDoc._id}/cancel`, {});
    assert.equal(cancelRes.status, 200);
    assert.equal(stores.Maintenance._store[0].status, 'annule');

    // 4. POST /api/maintenance/delete succeeds cleanly on single wrong entry (no 403 disconnect)
    const delRes = await requestJson(baseUrl, 'POST', '/api/maintenance/delete', { id: vidDoc._id });
    assert.equal(delRes.status, 200);
    assert.equal(stores.Maintenance._store.length, 0);

    // 5. restoreBackupById NEVER deletes FleetAssignmentHistory or vidange Maintenance in createdIds
    const vidKeep = await stores.Maintenance.create({
      deviceId: '1001',
      truckName: 'T001',
      type: 'Vidange Complète',
      odometer: 125000,
      date: new Date(),
      status: 'termine'
    });
    const histDoc = await stores.FleetAssignmentHistory.create({
      historyId: 'HIST-IMMUT-1',
      eventType: 'swap_truck',
      driverId: 'DRV_1',
      driverName: 'Ali Benali',
      fromTruckName: 'T001',
      toTruckName: 'T002',
      notes: 'Ali Benali moved from T001 to T002'
    });
    const truckSnap = stores.Truck._store.find((t) => t.deviceId === '1001');
    const backup = await stores.SafetyBackup.create({
      label: 'Safety backup before change — Test',
      action: 'AI_SINGLE_ACTION',
      source: 'AI',
      username: 'Tester',
      collectionName: 'MULTI',
      targetSummary: 'Test protected rollback',
      beforeSnapshots: [
        { collectionName: 'Truck', docs: [structuredClone(truckSnap)], createdIds: [] },
        { collectionName: 'Maintenance', docs: [], createdIds: [vidKeep._id] },
        { collectionName: 'FleetAssignmentHistory', docs: [], createdIds: [histDoc._id] }
      ]
    });

    const auditInstance = backendSecurity.createAuditSafety({
      modelsMap: {
        Truck: models.Truck,
        Maintenance: models.Maintenance,
        FleetAssignmentHistory: models.FleetAssignmentHistory
      }
    });
    const restoreOut = await auditInstance.restoreBackupById(backup._id, 'Tester');
    assert.ok(restoreOut.skippedProtectedCount >= 2);
    assert.equal(stores.Maintenance._store.length, 1, 'Vidange Maintenance record must survive rollback');
    assert.equal(stores.FleetAssignmentHistory._store.length, 1, 'FleetAssignmentHistory record must survive rollback');

    // 6. DELETE /api/drivers/:id records permanent FleetAssignmentHistory (driver_removed) before removing driver
    const drvDelRes = await requestJson(baseUrl, 'DELETE', '/api/drivers/DRV_1');
    assert.equal(drvDelRes.status, 200);
    assert.equal(drvDelRes.body.success, true);
    assert.equal(stores.Driver._store.length, 0);
    const removedHist = stores.FleetAssignmentHistory._store.find((h) => h.eventType === 'driver_removed' && h.driverId === 'DRV_1');
    assert.ok(removedHist, 'DELETE /api/drivers/:id must log permanent driver_removed history');
    assert.equal(removedHist.fromTruckName, 'T001');
    assert.equal(removedHist.newSituation, 'removed');
  });
});
