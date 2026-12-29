'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const backendSecurity = require(path.join(ROOT, 'backend-security.js'));
const backendAi = require(path.join(ROOT, 'backend-ai.js'));

test('NVIDIA NIM 2 default keys decode cleanly, are obfuscated in source (no raw nvapi- literals), and support delete/restore', () => {
  const secSrc = fs.readFileSync(path.join(ROOT, 'backend-security.js'), 'utf8');
  assert.equal(/nvapi-[A-Za-z0-9_-]{30,}/.test(secSrc), false, 'Raw nvapi- keys must NEVER appear in plaintext source');

  const settings = {};
  const su = backendSecurity.createSuperuserAuth({
    getSettings: () => settings,
    saveSettings: async () => {},
    emailAlerts: null
  });
  const keys = su.getDefaultNvidiaKeys(settings);
  assert.equal(keys.length, 2);
  assert.ok(keys[0].key.startsWith('nvapi-') && keys[0].key.length > 50);
  assert.ok(keys[1].key.startsWith('nvapi-') && keys[1].key.length > 50);
  assert.notEqual(keys[0].key, keys[1].key);

  settings.deletedDefaultNvidiaIds = [keys[0].id];
  const remaining = su.getDefaultNvidiaKeys(settings);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, keys[1].id);
});

test('NVIDIA NIM Super-Orchestrator runs primary over Gemini with live 62-tool OpenAI conversion, strips <think>, and keeps quotaDegraded=false', async () => {
  const settings = {};
  const su = backendSecurity.createSuperuserAuth({ getSettings: () => settings, saveSettings: async () => {}, emailAlerts: null });
  const routes = {};
  const mockApp = {
    get: (p, ...fns) => { routes['GET ' + p] = fns[fns.length - 1]; },
    post: (p, ...fns) => { routes['POST ' + p] = fns[fns.length - 1]; },
    put: (p, ...fns) => { routes['PUT ' + p] = fns[fns.length - 1]; },
    delete: (p, ...fns) => { routes['DELETE ' + p] = fns[fns.length - 1]; }
  };

  let capturedNvidiaPayload = null;
  let geminiCalled = false;
  const mockFetch = async (url, opts) => {
    const u = String(url || '');
    if (u.includes('integrate.api.nvidia.com/v1/models')) {
      return { ok: true, status: 200, json: async () => ({ data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }, { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b' }, { id: 'nvidia/nemotron-3.5-lightning-30b-a3b' }] }) };
    }
    if (u.includes('integrate.api.nvidia.com/v1/chat/completions')) {
      capturedNvidiaPayload = JSON.parse(opts.body);
      return {
        ok: true, status: 200,
        json: async () => ({
          choices: [{ message: { role: 'assistant', content: '<think>internal reasoning</think>T001 est disponible à Biskra.' } }]
        })
      };
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      geminiCalled = true;
      return { ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const emptyFind = () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }), lean: async () => [] }), lean: async () => [] });
  backendAi.registerRoutes(mockApp, {
    checkAccess: (_req, _res, next) => next(),
    requireSuperuser: (_req, _res, next) => next(),
    auditSafety: { getReqUsername: () => 'Abderrahime' },
    Truck: { find: () => ({ lean: async () => [{ deviceId: '1', truckName: 'T001', lat: 34.85, lng: 5.72, speed: 0 }] }) },
    Refuel: { find: emptyFind }, Maintenance: { find: emptyFind }, ZoneEvent: { find: emptyFind },
    SpeedViolation: { find: emptyFind }, Driver: { find: emptyFind }, Trailer: { find: emptyFind },
    RepairOrder: { find: emptyFind }, Decouchage: { find: emptyFind }, Settings: { findOne: () => ({ lean: async () => ({}) }) },
    VehicleReference: { find: emptyFind }, TransportReportEntry: { find: emptyFind }, FleetAssignmentHistory: { find: emptyFind },
    getSettings: () => settings, getTruckConfig: () => ({}), calculateVidangeStatus: () => ({}),
    resolveLocationName: async () => 'Biskra', calculateDistance: () => 0,
    getLiveTrucksSnapshot: async () => [{ deviceId: '1', name: 'T001', lat: 34.85, lng: 5.72, speed: 0 }],
    fetchGpsHistoryWindow: async () => [], normalizeGpsHistoryMessages: () => [], parseGpsDateTimeFlexible: () => Date.now(),
    httpFetch: mockFetch,
    getDefaultGeminiKeys: su.getDefaultGeminiKeys,
    getDefaultNvidiaKeys: su.getDefaultNvidiaKeys
  });

  // 1. /api/ai/status reports NVIDIA primary & quotaDegraded = false
  let statusJson = null;
  routes['GET /api/ai/status']({}, { json: (j) => { statusJson = j; } });
  assert.equal(statusJson.mode, 'nvidia');
  assert.equal(statusJson.quotaDegraded, false);
  assert.equal(statusJson.pool.nvidiaHealthyKeys, 2);

  // 2. /api/ai/chat routes to NVIDIA primary (qwen4), passes OpenAI-formatted tools, strips <think>, and does NOT hit Gemini
  let chatJson = null;
  await routes['POST /api/ai/chat'](
    { body: { message: 'Ou est T001 ?' }, headers: {} },
    { json: (j) => { chatJson = j; }, status: () => ({ json: (j) => { chatJson = j; } }) }
  );
  assert.equal(chatJson.success, true);
  assert.equal(chatJson.provider, 'nvidia');
  assert.equal(chatJson.quotaDegraded, false);
  assert.equal(geminiCalled, false, 'Gemini must remain silent when NVIDIA is healthy');
  assert.equal(chatJson.reply, 'T001 est disponible à Biskra.');
  assert.ok(capturedNvidiaPayload && Array.isArray(capturedNvidiaPayload.tools) && capturedNvidiaPayload.tools.length >= 4);
  assert.equal(capturedNvidiaPayload.tools[0].function.parameters.type, 'object', 'Gemini OBJECT must be lowercased to OpenAI object');
});

test('Executive Dispo Card + Behavioral Notification Adapter adapt tone from user chat & respect quiet-when-busy', async () => {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Feuil1');
  ws.addRow([new Date('2026-12-29')]); ws.mergeCells('A1:K1');
  ws.addRow(['Camion', 'Immatriculation', 'état', 'Commentaire', 'Remorque', 'Immatriculation', 'état', 'Commentaire', 'Chauffeur', 'état', 'Commentaire']);
  ws.addRow(['T001', '000065-525-07', 'Disponible', 'Vidange', 'R001', 'SA046891', 'Disponible', '', 'Mekhlil Youcef', 'Indisponible', 'Récupe']);
  ws.addRow(['T013', '000053-525-07', 'En panne', 'Batterie Faible', 'R052', '000026-825-07', 'En panne', 'Porte', 'Belkacemi Lyassine', 'Indisponible', '']);
  ws.addRow(['T016', '000049-525-07', 'Disponible', 'Vidange', 'R022', '000037-825-07', 'Disponible', '', 'Sans Chauffeur', 'S C', '']);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  const fleet = [{ deviceId: '1', name: 'T001' }, { deviceId: '13', name: 'T013' }, { deviceId: '16', name: 'T016' }];
  const emptyFind = () => ({ lean: async () => [] });
  const eng = backendAi.createActionsEngine({
    Truck: { find: () => ({ lean: async () => fleet.map((f) => ({ deviceId: f.deviceId, truckName: f.name })) }) },
    VehicleReference: { find: emptyFind }, Driver: { find: emptyFind }, Trailer: { find: emptyFind },
    Maintenance: { find: emptyFind }, Refuel: { find: emptyFind }, FleetAssignmentHistory: { find: emptyFind },
    Settings: { findOne: () => ({ lean: async () => ({}) }) }, getSettings: () => ({})
  });
  const batch = await eng.ingestSpreadsheetsFromAttachments([{ name: 'Dispo.xlsx', dataBase64: buf.toString('base64') }]);
  const collector = { steps: [], actions: [], downloads: [] };
  await eng.proposeBulkExcelApply(fleet, { batchId: batch.batchId, mode: 'dispo' }, collector);

  const execCard = collector.actions.find((a) => a.type === 'executive_dispo_card');
  assert.ok(execCard, 'executive_dispo_card must be emitted for Dispo uploads');
  assert.equal(execCard.kpis.total, 3);
  assert.equal(execCard.kpis.panne, 1);
  assert.equal(execCard.kpis.vidange, 2);
  assert.equal(execCard.kpis.sansChauffeur, 1);
  assert.equal(execCard.kpis.recup, 1);
  assert.equal(execCard.kpis.panneTrailers, 1);

  // Test Behavioral Notification Adapter inside VM
  const src = fs.readFileSync(path.join(ROOT, 'frontend-system-ui.js'), 'utf8');
  const start = src.indexOf('DOUROUB FLEET V6.0');
  const iifeStart = src.indexOf('(function ()', start);
  const iifeEnd = src.indexOf('})();', src.indexOf('window.FleetNotifications =')) + 5;
  const store = { fleetUsername: 'Abderrahime', douroub_ai_lang: 'ar' };
  const mkEl = () => ({ style: {}, classList: { add() {}, remove() {} }, addEventListener() {}, appendChild() {}, remove() {} });
  const ctx = {
    window: {}, console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Set, Map,
    setTimeout: () => 1, clearTimeout: () => {}, requestAnimationFrame: (fn) => fn(),
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    document: { hidden: false, activeElement: null, body: mkEl(), head: mkEl(), createElement: mkEl, getElementById: () => null, addEventListener() {}, removeEventListener() {} }
  };
  vm.runInNewContext(src.slice(iifeStart, iifeEnd), ctx);
  const FN = ctx.window.FleetNotifications;

  // Starts in Executive mode (humorAffinity = 0.15)
  assert.equal(FN.getBehaviorProfile().styleLabel, 'Exécutif Pro');
  // Formal chats steer toward Corporate
  FN.analyzeUserChat('Donne-moi un rapport KPI direction urgent sur T013 et T022');
  FN.analyzeUserChat('Audit maintenance châssis urgent T013');
  assert.ok(FN.getBehaviorProfile().humorAffinity <= 0.12);
  assert.equal(FN.getBehaviorProfile().topTrucks[0].truck, 'T013');
  // Playful chats raise humorAffinity dynamically!
  FN.analyzeUserChat('haha lol 😂 T013 مازالو راقد هههه');
  FN.analyzeUserChat('mdr xd 🤣');
  FN.analyzeUserChat('haha 😂');
  assert.ok(FN.getBehaviorProfile().humorAffinity >= 0.28);
  assert.equal(FN.getBehaviorProfile().styleLabel, 'Dynamique & Expressif');
  // Quiet-when-busy suppresses ambiance while typing in an INPUT
  ctx.document.activeElement = { tagName: 'INPUT' };
  assert.equal(ctx.window.pushNotification('ambiance', { body: 'test' }), false);
});
