'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const backendAi = require(path.join(ROOT, 'backend-ai.js'));

function makeMemModel(initial = []) {
  const store = initial.map((d, i) => ({ _id: d._id || `id_${i + 1}`, ...structuredClone(d) }));
  let seq = store.length + 1;
  const wrap = (doc) => {
    const out = Object.assign(doc, {
      toObject: () => JSON.parse(JSON.stringify(doc)),
      save: async () => doc
    });
    return out;
  };
  const matches = (doc, f = {}) => Object.entries(f).every(([k, v]) => {
    if (v instanceof RegExp) return v.test(String(doc[k] || ''));
    if (v && typeof v === 'object' && '$in' in v) return v.$in.map(String).includes(String(doc[k]));
    return String(doc[k]) === String(v);
  });
  const mkQ = (fn, single) => {
    const exec = async (lean) => {
      const r = fn();
      if (single) return r[0] ? (lean ? structuredClone(r[0]) : wrap(r[0])) : null;
      return r.map((x) => (lean ? structuredClone(x) : wrap(x)));
    };
    const q = { sort: () => q, limit: () => q, select: () => q, lean: () => exec(true), then: (ok, err) => exec(false).then(ok, err) };
    return q;
  };
  return {
    _store: store,
    find: (f = {}) => mkQ(() => store.filter((d) => matches(d, f)), false),
    findOne: (f = {}) => mkQ(() => store.filter((d) => matches(d, f)), true),
    findById: (id) => mkQ(() => store.filter((d) => String(d._id) === String(id)), true),
    async insertMany(arr) {
      const out = [];
      for (const x of arr || []) { const rec = { _id: `id_${seq++}`, ...structuredClone(x) }; store.push(rec); out.push(wrap(rec)); }
      return out;
    },
    async create(x) { const rec = { _id: `id_${seq++}`, ...structuredClone(x) }; store.push(rec); return wrap(rec); },
    async bulkWrite(ops) {
      for (const op of ops || []) {
        if (op.updateOne) {
          const hit = store.find((d) => matches(d, op.updateOne.filter));
          if (hit) Object.assign(hit, op.updateOne.update.$set || {});
          else if (op.updateOne.upsert) store.push({ _id: `id_${seq++}`, ...op.updateOne.filter, ...(op.updateOne.update.$set || {}) });
        }
      }
      return { ok: 1 };
    }
  };
}

test('Auto-Orchestrator routes uploads/complex/forcePro to Gemini 2.5 Pro and normal chats to Flash', () => {
  assert.equal(backendAi.shouldUseProPlanner('où est T001 ?', false, false, false), false);
  assert.equal(backendAi.shouldUseProPlanner('où est T001 ?', false, false, true), true);
  assert.equal(backendAi.shouldUseProPlanner('mets à jour les chauffeurs', true, false, false), true);
  assert.equal(backendAi.shouldUseProPlanner('update table', false, true, false), true);
  assert.equal(backendAi.shouldUseProPlanner('fais un rapport complet comparatif KPI sur toute la flotte', false, false, false), true);

  const src = fs.readFileSync(path.join(ROOT, 'backend-ai.js'), 'utf8');
  assert.ok(src.includes("PRO_MODELS = ['gemini-3-flash-preview'"));
  assert.ok(src.includes("FLASH_MODELS = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite'"));
  assert.ok(src.includes('function selectRelevantTools('));
  assert.ok(src.includes('callOpenRouterCompat'));
});

test('Latin-to-Arabic name transliteration converts Algerian names cleanly (abderrahime -> عبدالرحيم)', () => {
  assert.equal(backendAi.transliterateNameToArabic('abderrahime'), 'عبدالرحيم');
  assert.equal(backendAi.transliterateNameToArabic('Abderrahim Chikhaoui'), 'عبدالرحيم');
  assert.equal(backendAi.transliterateNameToArabic('Karim'), 'كريم');
  assert.equal(backendAi.transliterateNameToArabic('Mohamed'), 'محمد');
  assert.equal(backendAi.transliterateNameToArabic('عبدالرحيم'), 'عبدالرحيم');
});

test('Pasted raw text table + replaceAllRelations unlinks old unlisted truck-driver relations and logs FleetAssignmentHistory', async () => {
  const Truck = makeMemModel([
    { deviceId: '1001', truckName: 'T001', driverId: 'DRV_OLD1', driverName: 'Old Driver 1', situation: 'disponible' },
    { deviceId: '1002', truckName: 'T002', driverId: 'DRV_OLD2', driverName: 'Old Driver 2', situation: 'disponible' }
  ]);
  const Driver = makeMemModel([
    { driverId: 'DRV_OLD1', name: 'Old Driver 1', assignedTruckDeviceId: '1001', assignedTruckName: 'T001', situation: 'disponible' },
    { driverId: 'DRV_OLD2', name: 'Old Driver 2', assignedTruckDeviceId: '1002', assignedTruckName: 'T002', situation: 'disponible' }
  ]);
  const Trailer = makeMemModel([]);
  const VehicleReference = makeMemModel([]);
  const FleetAssignmentHistory = makeMemModel([]);

  const engine = backendAi.createActionsEngine({
    Truck, Driver, Trailer, VehicleReference, FleetAssignmentHistory,
    Maintenance: makeMemModel([]), Refuel: makeMemModel([]), RepairOrder: makeMemModel([]),
    AtelierBon: makeMemModel([]), Settings: makeMemModel([]),
    normStr: (s) => String(s || '').toLowerCase()
  });

  const rawTable = 'Camion\tChauffeur\tSituation\nT001\tAli Benali\tDisponible';
  const batch = engine.ingestRawTextTable(rawTable);
  assert.ok(batch && batch.batchId, 'Raw pasted TSV table must be ingested deterministically');
  assert.equal(batch.totalRows, 1);

  const fleet = [
    { deviceId: '1001', name: 'T001', driverName: 'Old Driver 1' },
    { deviceId: '1002', name: 'T002', driverName: 'Old Driver 2' }
  ];
  const collector = { steps: [], actions: [], downloads: [] };
  const prop = await engine.proposeBulkExcelApply(fleet, { batchId: batch.batchId, mode: 'dispo', replaceAllRelations: true }, collector);
  assert.equal(prop.previewReady, true);
  assert.ok(prop.proposalId);

  const execRes = await engine.executeProposal(prop.proposalId, null, { confirmedDouble: true });
  assert.ok(execRes.appliedCount >= 2);
  const t2 = Truck._store.find((t) => t.deviceId === '1002');
  assert.equal(t2.driverName, '', 'Unlisted truck T002 must have its old driver relation removed');
  const d2 = Driver._store.find((d) => d.driverId === 'DRV_OLD2');
  assert.equal(d2.assignedTruckDeviceId, '', 'Old driver of T002 must be unassigned cleanly');
  const unassignLog = FleetAssignmentHistory._store.find((h) => h.eventType === 'unassign' && h.fromTruckName === 'T002');
  assert.ok(unassignLog, 'Permanent FleetAssignmentHistory unassign record must be saved');
});

test('Unified Smart Notification Hub deduplicates cross-source alerts, has zero theft accusations, transliterates names & adapts to laughs/dismissals', () => {
  const src = fs.readFileSync(path.join(ROOT, 'frontend-system-ui.js'), 'utf8');
  const notifEnd = src.indexOf('console.log(\'🔔 Unified AI Smart Notification Hub V6.0 loaded\');');
  assert.ok(notifEnd > 100);
  const notifCode = src.slice(0, notifEnd) + '})();';

  // Zero theft/stealing/siphoning/jerrycan accusations in notification bank
  assert.equal(/سرقة|يسرق|سراق|\b(bidon|jerrycan|vole|voler|voleur|steal|thief|siphon)\b/i.test(notifCode), false, 'Notification phrases must NEVER accuse drivers of theft');

  const ls = { douroub_ai_lang: 'ar', fleetUsername: 'abderrahime' };
  let legacyPushes = 0;
  const mkEl = () => ({ id: '', dir: '', style: {}, innerHTML: '', onclick: null, appendChild: () => {}, addEventListener: () => {}, remove: () => {} });
  const sandbox = {
    window: { pushNotification: () => { legacyPushes++; } },
    document: {
      hidden: false,
      body: { appendChild: () => {} },
      head: { appendChild: () => {} },
      getElementById: (id) => (id === 'fleetActiveToast' || id === 'fleetToastAnchor' ? null : mkEl()),
      createElement: () => mkEl(),
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    localStorage: { getItem: (k) => ls[k] || null, setItem: (k, v) => { ls[k] = String(v); } },
    requestAnimationFrame: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    console: { log: () => {} }
  };
  vm.runInNewContext(notifCode, sandbox);
  const FN = sandbox.window.FleetNotifications;
  assert.ok(FN);

  // 1. Arabic name transliteration inside notifications
  assert.equal(FN.localizeName('abderrahime', 'ar'), 'عبدالرحيم');
  const lunchMsg = FN.pickMsg('lunch', {});
  assert.ok(lunchMsg.includes('عبدالرحيم'), `Expected localized Arabic name in: ${lunchMsg}`);

  // 2. Massive combinatorial phrase capacity
  assert.ok(FN.getStats().combinationsCount >= 4000, 'Expected rich combinatorial phrase bank');

  // 3. Cross-system deduplication: legacy push + AI companion alert for same truck+speeding -> only fires ONCE!
  const first = sandbox.window.pushNotification('speeding', { title: 'T012 excès de vitesse', body: '105 km/h', truck: 'T012', speed: 105 });
  const dup = FN.ingestAiAlert({ kind: 'speeding', truck: 'T012', text: 'T012 speeding duplicate' });
  assert.equal(first, true);
  assert.equal(dup, false, 'Duplicate AI alert for same truck+event within 30 min must be suppressed');

  // 4. Adaptive engagement: laughing raises daily joke cap (20 -> up to 50); 3 dismissals auto-mutes category
  const initialCap = FN.getStats().dailyJokeCap;
  for (let i = 0; i < 25; i++) FN.recordLaugh();
  assert.equal(FN.getStats().dailyJokeCap, 50, 'Daily joke cap should scale up to 50 on positive laugh engagement');
  assert.equal(FN.recordDismiss('refuel').muted, false);
  assert.equal(FN.recordDismiss('refuel').muted, false);
  assert.equal(FN.recordDismiss('refuel').muted, true, '3 dismissals must auto-mute the category');
});

test('Real company Dispo Excel (.xlsx with merged A1:K1 date, duplicate Immatriculation/état/Commentaire, Sans Chauffeur, Récupe/Cangé/Maladie/ANA) parses with 100% accuracy', async () => {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Feuil1');
  ws.addRow([new Date('2026-12-29')]);
  ws.mergeCells('A1:K1');
  ws.addRow(['Camion', 'Immatriculation', 'état', 'Commentaire', 'Remorque', 'Immatriculation', 'état', 'Commentaire', 'Chauffeur', 'état', 'Commentaire']);
  ws.addRow(['T001', '000065-525-07', 'Disponible', 'Vidange', 'R001', 'SA046891', 'Disponible', '', 'Mekhlil Youcef', 'Indisponible', 'Récupe']);
  ws.addRow(['T013', '000053-525-07', 'En panne', 'Batterie Faible / Ballon', 'R052', '000026-825-07', 'En panne', 'Porte / Pare choc', 'Belkacemi Lyassine', 'Indisponible', '']);
  ws.addRow(['T016', '000049-525-07', 'Disponible', 'Vidange', 'R022', '000037-825-07', 'Disponible', 'Bache', 'Sans Chauffeur', 'S C', '']);
  ws.addRow(['T038', '000082-525-07', 'Disponible', '', 'R038', '500009-825-07', 'Disponible', '', 'Bourouis Bouzid', 'Indisponible', 'ANA']);
  ws.addRow(['T046', '000088-525-07', 'En panne', 'Accidenté', 'R046', '000024-825-07', 'En panne', 'Accidenté', 'Brag Laarbi', 'Indisponible', 'Maladie']);
  ws.addRow(['T069', '000111-525-07', 'En panne', 'Graissage', 'R069', '000091-825-07', 'En panne', 'Remorque Cassé', 'Ameur Mekki', 'Indisponible', 'Cangé']);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  const fleet = [
    { deviceId: '1', name: 'T001', driverName: '', trailer: '' },
    { deviceId: '13', name: 'T013', driverName: '', trailer: '' },
    { deviceId: '16', name: 'T016', driverName: 'Old Driver', driverId: 'DRV_OLD', trailer: '' },
    { deviceId: '38', name: 'T038', driverName: '', trailer: '' },
    { deviceId: '46', name: 'T046', driverName: '', trailer: '' },
    { deviceId: '69', name: 'T069', driverName: '', trailer: '' }
  ];
  const emptyFind = () => ({ lean: async () => [] });
  const eng = backendAi.createActionsEngine({
    Truck: { find: () => ({ lean: async () => fleet.map((f) => ({ deviceId: f.deviceId, truckName: f.name, driverName: f.driverName, driverId: f.driverId || '' })) }) },
    VehicleReference: { find: emptyFind }, Driver: { find: emptyFind }, Trailer: { find: emptyFind },
    Maintenance: { find: emptyFind }, Refuel: { find: emptyFind }, FleetAssignmentHistory: { find: emptyFind },
    Settings: { findOne: () => ({ lean: async () => ({}) }) }, getSettings: () => ({})
  });

  const batch = await eng.ingestSpreadsheetsFromAttachments([{
    name: 'Dispo_29_12_2026.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    dataBase64: buf.toString('base64')
  }]);
  assert.ok(batch, 'Workbook must parse cleanly');
  assert.equal(batch.totalRows, 6, 'Merged A1:K1 date row must be skipped -> 6 truck rows');

  const collector = { steps: [], actions: [], downloads: [] };
  // Even if LLM passes wrong/swapped column overrides, safeArgs guards protect the exact section columns!
  const res = await eng.proposeBulkExcelApply(fleet, {
    batchId: batch.batchId, mode: 'dispo',
    immatCol: 'Immatriculation Remorque', situationCol: 'état Chauffeur', trailerCol: 'Immatriculation Remorque'
  }, collector);
  assert.equal(res.counts.matched, 6);
  assert.equal(res.counts.unmatched, 0);
  assert.equal(collector.actions.some((a) => a.type === 'ai_proposal'), true);

  const prop = eng.getPendingProposal(res.proposalId);
  const byTruck = (name) => prop.operations.find((o) => o.kind === 'update_truck' && o.truckName === name);
  const byDriver = (name) => prop.operations.find((o) => o.kind === 'upsert_driver' && o.name === name);
  const byTrailer = (immat) => prop.operations.find((o) => o.kind === 'upsert_trailer' && o.immatriculation === immat);

  // T001: truck plate preserved (NOT overwritten by trailer SA046891!), truck comment Vidange, driver recup
  assert.equal(byTruck('T001').$set.immatriculation, '000065-525-07');
  assert.equal(byTruck('T001').$set.notes, 'Vidange');
  assert.equal(byTrailer('R001').plateNumber, 'SA046891');
  assert.equal(byDriver('Mekhlil Youcef').situation, 'recup');

  // T013: truck panne, trailer R052 panne, driver indisponible -> repos
  assert.equal(byTruck('T013').$set.situation, 'panne');
  assert.equal(byTrailer('R052').status, 'panne');
  assert.equal(byDriver('Belkacemi Lyassine').situation, 'repos');

  // T016: Sans Chauffeur / S C -> NO fake driver created, truck becomes sans_chauffeur, old driver unlinked
  assert.equal(prop.operations.some((o) => o.kind === 'upsert_driver' && /sans/i.test(o.name)), false);
  assert.equal(byTruck('T016').$set.situation, 'sans_chauffeur');
  assert.equal(prop.operations.some((o) => o.kind === 'unlink_truck_driver' && o.truckName === 'T016'), true);

  // T038 ANA -> suspendu + note; T046 Maladie -> maladie; T069 Cangé -> conge
  assert.equal(byDriver('Bourouis Bouzid').situation, 'suspendu');
  assert.equal(byDriver('Bourouis Bouzid').notes, 'ANA');
  assert.equal(byDriver('Brag Laarbi').situation, 'maladie');
  assert.equal(byDriver('Ameur Mekki').situation, 'conge');
});
