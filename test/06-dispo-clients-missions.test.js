'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { createActionsEngine } = require('../backend-ai.js');

function makeCol(name, initial) {
  let seq = 1;
  const store = (initial || []).map((d) => Object.assign({ _id: d._id || `${name}_${seq++}` }, d));
  function match(doc, f) {
    if (!f || !Object.keys(f).length) return true;
    return Object.entries(f).every(([k, v]) => {
      if (v && typeof v === 'object' && !(v instanceof RegExp)) {
        if ('$in' in v) return v.$in.map(String).includes(String(doc[k]));
        if ('$ne' in v) return String(doc[k]) !== String(v.$ne);
      }
      if (v instanceof RegExp) return v.test(String(doc[k] || ''));
      return String(doc[k]) === String(v);
    });
  }
  function wrap(raw) {
    if (!raw) return null;
    const p = Object.assign({}, raw);
    p.toObject = () => Object.assign({}, raw);
    p.markModified = () => {};
    p.save = async () => {
      const clean = Object.assign({}, p);
      delete clean.save; delete clean.toObject; delete clean.markModified;
      const idx = store.findIndex((x) => String(x._id) === String(clean._id));
      if (idx >= 0) store[idx] = clean; else store.push(clean);
      Object.assign(raw, clean);
      return p;
    };
    return p;
  }
  return {
    _store: store,
    find(f) {
      const res = store.filter((d) => match(d, f));
      const arr = res.map(wrap);
      arr.lean = async () => res.map((d) => Object.assign({}, d));
      arr.sort = () => arr;
      arr.limit = () => arr;
      return arr;
    },
    findOne(f) {
      const found = wrap(store.find((d) => match(d, f)) || null);
      const q = Promise.resolve(found);
      q.lean = async () => (found ? found.toObject() : null);
      q.sort = () => q;
      return q;
    },
    async findById(id) { return wrap(store.find((d) => String(d._id) === String(id)) || null); },
    async create(d) { const c = Object.assign({ _id: `${name}_${seq++}` }, d); store.push(c); return wrap(c); },
    async insertMany(ds) { return ds.map((d) => { const c = Object.assign({ _id: `${name}_${seq++}` }, d); store.push(c); return wrap(c); }); },
    async updateMany(f, upd) { store.filter((d) => match(d, f)).forEach((d) => Object.assign(d, upd.$set || {})); return { ok: 1 }; },
    async bulkWrite(ops) {
      for (const op of ops) {
        if (op.updateOne) {
          const hit = store.find((d) => match(d, op.updateOne.filter));
          if (hit) Object.assign(hit, op.updateOne.update.$set || {});
          else if (op.updateOne.upsert) store.push(Object.assign({ _id: `${name}_${seq++}` }, op.updateOne.filter, op.updateOne.update.$set || {}));
        }
      }
      return { ok: 1 };
    }
  };
}

function makeHarness() {
  const Truck = makeCol('Truck', [
    { _id: 't5', deviceId: 'dev5', truckName: 'T005', immatriculation: '00500-520-07', driverId: 'DRV-1', driverName: 'Karim', trailer: 'REM-OLD-07', situation: 'disponible' },
    { _id: 't14', deviceId: 'dev14', truckName: 'T014', immatriculation: '01400-520-07', driverId: '', driverName: '', trailer: '', situation: 'disponible' }
  ]);
  const Driver = makeCol('Driver', [
    { _id: 'd1', driverId: 'DRV-1', name: 'Karim', phone: '0550111222', assignedTruckDeviceId: 'dev5', assignedTruckName: 'T005', situation: 'maladie' }
  ]);
  const Trailer = makeCol('Trailer', [
    { _id: 'tr1', trailerId: 'TRL-OLD', immatriculation: 'REM-OLD-07', type: 'Plateau', status: 'attele', attachedTruckDeviceId: 'dev5', attachedTruckName: 'T005' }
  ]);
  const VehicleReference = makeCol('VehicleReference', []);
  const Maintenance = makeCol('Maintenance', []);
  const Refuel = makeCol('Refuel', []);
  const FleetAssignmentHistory = makeCol('FleetAssignmentHistory', []);
  const Settings = makeCol('Settings', [{ _id: 'set_global', id: 'global', clients: [], customLocations: [] }]);
  let reloaded = 0;
  const liveSettings = { clients: [], customLocations: [] };
  const backups = [];
  const engine = createActionsEngine({
    Truck, VehicleReference, Driver, Trailer, Maintenance, Refuel, FleetAssignmentHistory, Settings,
    getSettings: () => liveSettings,
    reloadSettingsInMemory: async () => { reloaded++; },
    resolveDestination: async (q) => (/setif|sétif/i.test(q) ? { lat: 36.1911, lng: 5.4137 } : (/batna/i.test(q) ? { lat: 35.5559, lng: 6.1741 } : null)),
    auditSafety: {
      getReqUsername: () => 'Abderrahime',
      async recordSafetyBackupAndAudit(o) { backups.push(o); return { backupId: `BKP_${backups.length}`, label: 'Safety backup before change' }; }
    },
    invalidateFleetCache: () => {}, storeDownload: null
  });
  const fleet = Truck._store.map((t) => ({ deviceId: t.deviceId, name: t.truckName, odometer: 150000 }));
  return { engine, fleet, Truck, Driver, Trailer, FleetAssignmentHistory, Settings, liveSettings, backups, getReloaded: () => reloaded };
}

test('Dispo Excel reconstruction creates/moves Drivers + Trailers + Situations & records history', async () => {
  const h = makeHarness();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Dispo');
  ws.addRow(['Camion', 'Chauffeur', 'Téléphone', 'Statut Chauffeur', 'Remorque', 'Type Remorque', 'Situation']);
  ws.addRow(['T014', 'Karim', '0550111222', 'Disponible', 'REM-OLD-07', 'Citerne', 'En mission']);
  ws.addRow(['T005', 'Nabil Nouveau', '0550999888', 'Disponible', 'REM-NEW-07', 'Plateau', 'Disponible']);
  const buf = await wb.xlsx.writeBuffer();
  const ing = await h.engine.ingestSpreadsheetsFromAttachments([{ name: 'dispo.xlsx', dataBase64: Buffer.from(buf).toString('base64') }]);
  const col = { steps: [], actions: [], downloads: [] };
  const prop = await h.engine.proposeBulkExcelApply(h.fleet, { batchId: ing.batchId, mode: 'dispo' }, col);
  assert.equal(prop.previewReady, true);
  assert.equal(h.Trailer._store.length, 1, 'Preview must NOT persist before confirmation');

  const exec = await h.engine.executeProposal(prop.proposalId, {}, { confirmedDouble: true });
  assert.equal(exec.success, true);
  assert.equal(h.Truck._store.find((t) => t.deviceId === 'dev14').situation, 'mission');
  assert.equal(h.Truck._store.find((t) => t.deviceId === 'dev14').driverName, 'Karim');
  assert.equal(h.Truck._store.find((t) => t.deviceId === 'dev14').trailer, 'REM-OLD-07');
  assert.equal(h.Trailer._store.length, 2, 'Missing REM-NEW-07 created in Trailer collection');
  assert.equal(h.Trailer._store.find((x) => x.immatriculation === 'REM-OLD-07').attachedTruckName, 'T014');
  assert.equal(h.Trailer._store.find((x) => x.immatriculation === 'REM-NEW-07').attachedTruckName, 'T005');
  assert.equal(h.Driver._store.find((d) => d.name === 'Nabil Nouveau').assignedTrailer, 'REM-NEW-07');
  assert.ok(h.FleetAssignmentHistory._store.some((e) => e.eventType === 'swap_trailer' && e.trailerPlate === 'REM-OLD-07'));
  assert.ok(h.FleetAssignmentHistory._store.some((e) => e.eventType === 'swap_truck' && e.driverName === 'Karim'));
});

test('Clients & Correlated Final Clients Excel import + AI auto-geocoding fills GPS gaps', async () => {
  const h = makeHarness();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Clients');
  ws.addRow(['Client', 'Client Final', 'Site', 'Coordonnées', 'Rayon', 'Wilaya', 'Rôle']);
  ws.addRow(['Guedila', '', 'Usine Guedila', '34.8512, 5.7245', '600', 'Biskra', 'loading']);
  ws.addRow(['Guedila', 'Depot Batna', 'Depot Guedila Batna', '35.5559, 6.1741', '500', 'Batna', 'delivery']);
  ws.addRow(['Guedila', 'Depot Setif', 'Depot Guedila Setif', '', '500', 'Setif', 'delivery']);
  const buf = await wb.xlsx.writeBuffer();
  const ing = await h.engine.ingestSpreadsheetsFromAttachments([{ name: 'clients.xlsx', dataBase64: Buffer.from(buf).toString('base64') }]);
  const col = { steps: [], actions: [], downloads: [] };
  const prop = await h.engine.proposeBulkExcelApply(h.fleet, { batchId: ing.batchId, mode: 'clients', autoGeocode: true }, col);
  assert.equal(prop.previewReady, true);
  assert.equal(h.Settings._store[0].clients.length, 0, 'Must preview before applying bulk clients');

  const exec = await h.engine.executeProposal(prop.proposalId, {}, { confirmedDouble: true });
  assert.equal(exec.success, true);
  assert.equal(h.Settings._store[0].clients.length, 1);
  const guedila = h.Settings._store[0].clients[0];
  assert.equal(guedila.name, 'Guedila');
  assert.equal(guedila.finalClients.length, 2);
  const setif = guedila.finalClients.find((f) => f.name === 'Depot Setif');
  assert.equal(setif.lat, 36.1911, 'Missing Setif coords auto-geocoded');
  assert.equal(h.Settings._store[0].customLocations.length, 3, '3 geofence zones auto-created');
  assert.equal(h.Settings._store[0].customLocations.find((z) => z.name === 'Usine Guedila').role, 'loading');
  assert.equal(h.Settings._store[0].customLocations.find((z) => z.name === 'Depot Guedila Setif').finalClientId, setif.id);
  assert.ok(h.getReloaded() >= 1);

  // Also test direct single-client upsert via proposeManageClientsAndZones
  const col2 = { steps: [], actions: [], downloads: [] };
  const singleRes = await h.engine.proposeManageClientsAndZones(h.fleet, {
    action: 'upsert_final_client', clientName: 'Guedila', finalClientName: 'Client Final Biskra',
    coords: '34.8400, 5.7300', radius: 450, role: 'delivery'
  }, col2);
  assert.equal(singleRes.applied, false);
  await h.engine.executeProposal(singleRes.proposalId, {}, { confirmedDouble: true });
  assert.equal(h.Settings._store[0].clients[0].finalClients.length, 3);
});

test('Multi-leg mission start + intermediate Vidange leg + 2nd Final Client delivery leg', async () => {
  const h = makeHarness();
  const col = { steps: [], actions: [], downloads: [] };
  const m1 = await h.engine.proposeManageFleetMission(h.fleet, {
    action: 'start', truckName: 'T005', origin: 'Usine Guedila', destination: 'Depot Batna',
    clientName: 'Guedila', finalClientName: 'Depot Batna',
    legs: [{ type: 'loading', zoneName: 'Usine Guedila' }, { type: 'delivery', zoneName: 'Depot Batna' }]
  }, col);
  assert.equal(m1.applied, false);
  await h.engine.executeProposal(m1.proposalId, {}, { confirmedDouble: true });
  const leg1 = await h.engine.proposeManageFleetMission(h.fleet, {
    action: 'add_leg', truckName: 'T005', legType: 'vidange', legZoneName: 'Atelier Biskra', notes: 'Vidange 15000km en cours'
  }, col);
  assert.equal(leg1.applied, false);
  await h.engine.executeProposal(leg1.proposalId, {}, { confirmedDouble: true });
  const leg2 = await h.engine.proposeManageFleetMission(h.fleet, {
    action: 'add_leg', truckName: 'T005', legType: 'delivery', legZoneName: 'Depot Setif', finalClientName: 'Depot Setif'
  }, col);
  assert.equal(leg2.applied, false);
  await h.engine.executeProposal(leg2.proposalId, {}, { confirmedDouble: true });
  const activeM = h.FleetAssignmentHistory._store.find((x) => x.eventType === 'mission_start' && x.status === 'active');
  assert.ok(activeM);
  assert.equal(activeM.legs.length, 4);
  assert.equal(activeM.legs[2].type, 'vidange');
  assert.ok(activeM.destination.includes('Depot Setif'));
});

test('Server multi-leg Auto-Mission APIs & reworked Client/Mission UI handlers are wired', () => {
  const root = path.resolve(__dirname, '..');
  const srv = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'frontend-app.js'), 'utf8');
  for (const sym of ['appendMissionLeg', 'completeAutoMissionDoc', '/api/fleet/missions/live', '/api/fleet/missions/:id/legs', '/api/clients/import-bulk', '/api/clients/geocode-gaps']) {
    assert.ok(srv.includes(sym), `server.js missing ${sym}`);
  }
  for (const uiSym of ['openFinalClientModal', '_scImportClientsExcel', '_scDownloadClientsTemplate', '_scGeocodeGaps', '_dispatchAddLegRow', 'loadLiveMissionsBoard', 'quickAddMissionLeg']) {
    assert.ok(appJs.includes(uiSym), `frontend-app.js missing ${uiSym}`);
    assert.ok(html.includes(uiSym) || appJs.includes(`this.${uiSym}`) || appJs.includes(`ui.${uiSym}`), `UI binding missing for ${uiSym}`);
  }
});
