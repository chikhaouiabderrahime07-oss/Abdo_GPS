'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const backendSecurity = require(path.join(ROOT, 'backend-security.js'));
const backendAi = require(path.join(ROOT, 'backend-ai.js'));

test('Pure Gemini 3/4 pool: 3 default keys decode cleanly, zero raw secrets, zero Mistral/NVIDIA remnants', () => {
  const secSrc = fs.readFileSync(path.join(ROOT, 'backend-security.js'), 'utf8');
  const aiSrc = fs.readFileSync(path.join(ROOT, 'backend-ai.js'), 'utf8');
  const faiSrc = fs.readFileSync(path.join(ROOT, 'frontend-ai.js'), 'utf8');
  const fsuSrc = fs.readFileSync(path.join(ROOT, 'frontend-system-ui.js'), 'utf8');

  assert.equal(/mstrl_[A-Za-z0-9_-]{20,}|nvapi-[A-Za-z0-9_-]{20,}|AQ\.Ab8RN6[A-Za-z0-9_-]{20,}/.test(secSrc), false, 'No raw API keys in source');
  assert.equal(/api\.mistral\.ai|callMistralWithRotation|saveMistralConfig|integrate\.api\.nvidia\.com|callNvidiaWithRotation|saveNvidiaConfig/i.test(aiSrc + faiSrc + fsuSrc), false, 'Mistral and NVIDIA engines must be completely removed');

  const settings = {};
  const su = backendSecurity.createSuperuserAuth({ getSettings: () => settings, saveSettings: async () => {}, emailAlerts: null });
  const keys = su.getDefaultGeminiKeys(settings);
  assert.equal(keys.length, 3);
  assert.ok(keys.every((k) => k.key.startsWith('AQ.') && k.key.length > 35));

  settings.deletedDefaultGeminiIds = [keys[0].id];
  const remaining = su.getDefaultGeminiKeys(settings);
  assert.equal(remaining.length, 2);
});

test('Gemini 3/4 Multi-Account × Multi-Model Matrix rotates per-(key, model) on 429, keeps Account #1 ready on Flash-Lite (500 RPD), injects thinkingConfig & keeps quotaDegraded=false', async () => {
  const settings = {};
  const su = backendSecurity.createSuperuserAuth({ getSettings: () => settings, saveSettings: async () => {}, emailAlerts: null });
  const routes = {};
  const mockApp = {
    get: (p, ...fns) => { routes['GET ' + p] = fns[fns.length - 1]; },
    post: (p, ...fns) => { routes['POST ' + p] = fns[fns.length - 1]; },
    put: (p, ...fns) => { routes['PUT ' + p] = fns[fns.length - 1]; },
    delete: (p, ...fns) => { routes['DELETE ' + p] = fns[fns.length - 1]; }
  };

  const calls = [];
  const mockFetch = async (url, opts) => {
    const u = String(url || '');
    const mdlMatch = u.match(/models\/([^:]+):generateContent/);
    const keyMatch = u.match(/key=([^&]+)/);
    const mdl = mdlMatch ? decodeURIComponent(mdlMatch[1]) : '';
    const key = keyMatch ? decodeURIComponent(keyMatch[1]) : '';
    const body = JSON.parse(opts.body || '{}');
    calls.push({ mdl, key, thinkingConfig: body.generationConfig && body.generationConfig.thinkingConfig });

    // Simulate ALL 3 accounts hitting 429 on gemini-3-flash-preview -> must rotate across all 3 accounts, then succeed on gemini-4-helium with Account #1 still READY!
    if (mdl === 'gemini-3-flash-preview') {
      return { ok: false, status: 429, json: async () => ({ error: { message: 'Resource has been exhausted (429)' } }) };
    }
    return {
      ok: true, status: 200,
      json: async () => ({
        candidates: [{
          content: {
            role: 'model',
            parts: [
              { thought: true, text: 'internal hidden thought' },
              { text: 'T001 راهو متاح في بسكرة.' }
            ]
          }
        }]
      })
    };
  };

  const emptyFind = () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }), lean: async () => [] }), lean: async () => [] });
  backendAi.registerRoutes(mockApp, {
    checkAccess: (_req, _res, next) => next(),
    requireSuperuser: (_req, _res, next) => next(),
    auditSafety: { getReqUsername: () => 'Abderrahime' },
    Truck: { find: () => ({ lean: async () => [{ deviceId: '1', truckName: 'T001', lat: 34.85, lng: 5.72, speed: 0 }, { deviceId: '2', truckName: 'T002', lat: 34.86, lng: 5.73, speed: 0 }] }) },
    Refuel: { find: emptyFind }, Maintenance: { find: emptyFind }, ZoneEvent: { find: emptyFind },
    SpeedViolation: { find: emptyFind }, Driver: { find: emptyFind }, Trailer: { find: emptyFind },
    RepairOrder: { find: emptyFind }, Decouchage: { find: emptyFind }, Settings: { findOne: () => ({ lean: async () => ({}) }) },
    VehicleReference: { find: emptyFind }, TransportReportEntry: { find: emptyFind }, FleetAssignmentHistory: { find: emptyFind },
    getSettings: () => settings, getTruckConfig: () => ({}), calculateVidangeStatus: () => ({}),
    resolveLocationName: async () => 'Biskra', calculateDistance: () => 0,
    getLiveTrucksSnapshot: async () => [{ deviceId: '1', name: 'T001', lat: 34.85, lng: 5.72, speed: 0 }, { deviceId: '2', name: 'T002', lat: 34.86, lng: 5.73, speed: 0 }],
    fetchGpsHistoryWindow: async () => [], normalizeGpsHistoryMessages: () => [], parseGpsDateTimeFlexible: () => Date.now(),
    httpFetch: mockFetch,
    getDefaultGeminiKeys: su.getDefaultGeminiKeys
  });

  // 1. /api/ai/status reports Gemini 3/4 matrix with 3 keys and ~3,300 RPD capacity
  let statusJson = null;
  routes['GET /api/ai/status']({}, { json: (j) => { statusJson = j; } });
  assert.equal(statusJson.mode, 'gemini');
  assert.equal(statusJson.quotaDegraded, false);
  assert.equal(statusJson.pool.totalKeys, 3);
  assert.equal(statusJson.pool.dailyCapEst, 3300);

  // 2. /api/ai/chat tries all 3 accounts on gemini-3-flash-preview (429), then succeeds on gemini-4-helium with thinkingLevel=high, strips thought parts, and keeps quotaDegraded=false
  let chatJson = null;
  await routes['POST /api/ai/chat'](
    { body: { message: 'وين راه T001؟' }, headers: {} },
    { json: (j) => { chatJson = j; }, status: () => ({ json: (j) => { chatJson = j; } }) }
  );
  assert.equal(chatJson.success, true);
  assert.equal(chatJson.provider, 'gemini');
  assert.equal(chatJson.model, 'gemini-4-helium');
  assert.equal(chatJson.quotaDegraded, false);
  assert.equal(chatJson.reply, 'T001 راهو متاح في بسكرة.');
  assert.equal(calls.filter((c) => c.mdl === 'gemini-3-flash-preview').length, 3, 'Must try all 3 accounts on gemini-3-flash-preview before stepping to next model');
  assert.deepEqual(calls.find((c) => c.mdl === 'gemini-3-flash-preview').thinkingConfig, { thinkingLevel: 'high' });
  assert.deepEqual(calls.find((c) => c.mdl === 'gemini-4-helium').thinkingConfig, { thinkingLevel: 'xhigh' });

  // 3. Anti-hallucination guard: typing "كونفيرمي" when no pending proposal exists NEVER calls LLM and clearly says nothing was written to MongoDB
  let guardJson = null;
  const callsBeforeGuard = calls.length;
  await routes['POST /api/ai/chat'](
    { body: { message: 'كونفيرمي' }, headers: {} },
    { json: (j) => { guardJson = j; }, status: () => ({ json: (j) => { guardJson = j; } }) }
  );
  assert.equal(guardJson.mode, 'action-guard');
  assert.equal(calls.length, callsBeforeGuard, 'Must NOT pass orphan confirmation to LLM');

  // 4. Darija Excel Dispo upload GUARANTEES deterministic ai_proposal + executive_dispo_card + auto-popup open_db_guard_modal BEFORE LLM!
  const ExcelJS = require('exceljs');
  const wb2 = new ExcelJS.Workbook();
  const ws2 = wb2.addWorksheet('Feuil1');
  ws2.addRow([new Date('2026-12-29')]); ws2.mergeCells('A1:K1');
  ws2.addRow(['Camion', 'Immatriculation', 'état', 'Commentaire', 'Remorque', 'Immatriculation', 'état', 'Commentaire', 'Chauffeur', 'état', 'Commentaire']);
  ws2.addRow(['T001', '000065-525-07', 'Disponible', 'Vidange', 'R001', 'SA046891', 'Disponible', '', 'Mekhlil Youcef', 'Indisponible', 'Récupe']);
  ws2.addRow(['T002', '000073-525-07', 'En panne', 'Batterie', 'R002', 'SA046892', 'Disponible', '', 'Ali Benali', 'Disponible', '']);
  const buf2 = Buffer.from(await wb2.xlsx.writeBuffer());
  let excelJson = null;
  await routes['POST /api/ai/chat'](
    {
      body: {
        message: 'تقدر دير ميزاجور للشوافرة مع الكوامن والروموركات كيما الطابلو؟',
        attachments: [{ name: 'Disponibilite.xlsx', dataBase64: buf2.toString('base64') }]
      },
      headers: {}
    },
    { json: (j) => { excelJson = j; }, status: () => ({ json: (j) => { excelJson = j; } }) }
  );
  assert.equal(excelJson.success, true);
  assert.ok(excelJson.actions.some((a) => a && a.type === 'ai_proposal' && !a.applied), 'Excel upload MUST ALWAYS create unapplied ai_proposal');
  assert.ok(excelJson.actions.some((a) => a && a.type === 'executive_dispo_card'), 'Excel upload MUST ALWAYS create executive_dispo_card');
  assert.ok(excelJson.uiCommands.some((u) => u && u.type === 'open_db_guard_modal' && u.autoRun), 'Excel upload MUST ALWAYS auto-open Avant->Après modal');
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

  assert.equal(FN.getBehaviorProfile().styleLabel, 'Exécutif Pro');
  FN.analyzeUserChat('Donne-moi un rapport KPI direction urgent sur T013 et T022');
  FN.analyzeUserChat('Audit maintenance châssis urgent T013');
  assert.ok(FN.getBehaviorProfile().humorAffinity <= 0.12);
  assert.equal(FN.getBehaviorProfile().topTrucks[0].truck, 'T013');
  FN.analyzeUserChat('haha lol 😂 T013 مازالو راقد هههه');
  FN.analyzeUserChat('mdr xd 🤣');
  FN.analyzeUserChat('haha 😂');
  assert.ok(FN.getBehaviorProfile().humorAffinity >= 0.28);
  assert.equal(FN.getBehaviorProfile().styleLabel, 'Dynamique & Expressif');
  ctx.document.activeElement = { tagName: 'INPUT' };
  assert.equal(ctx.window.pushNotification('ambiance', { body: 'test' }), false);

  // Verify zero "خليها على الله" + Sahara hints + Truck/Trailer tips + Weekly Feedback + FR/AR/EN Language Picker
  assert.equal(src.includes('خليها على الله'), false, 'Should remove repetitive خليها على الله closer');
  assert.ok(FN.pickMsg('sahara_hint', {}).length > 20);
  assert.ok(FN.pickMsg('truck_trailer_tip', {}).length > 20);
  assert.equal(typeof FN.triggerWeeklyFeedback, 'function');
  assert.equal(typeof FN.pushSaharaTip, 'function');
  FN.setLanguage('fr');
  assert.equal(FN.getLanguage(), 'fr');
  assert.equal(/[\u0600-\u06FF]/.test(FN.pickMsg('speeding', { truck: 'T001', speed: 95, place: 'Biskra' })), false, 'French mode must NEVER output Darija/Arabic');
  FN.setLanguage('en');
  assert.equal(FN.getLanguage(), 'en');
  assert.equal(/[\u0600-\u06FF]/.test(FN.pickMsg('sahara_hint', {})), false, 'English mode must output English');
  FN.setLanguage('ar');
  assert.equal(FN.getLanguage(), 'ar');
  assert.ok(/[\u0600-\u06FF]/.test(FN.pickMsg('sahara_hint', {})), 'Arabic mode must output Arabic/Darija');
});
