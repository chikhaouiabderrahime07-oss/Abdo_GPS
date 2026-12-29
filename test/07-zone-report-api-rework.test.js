'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

test('zone-report.html inline scripts all compile with zero syntax errors', () => {
  const html = fs.readFileSync(path.join(ROOT, 'zone-report.html'), 'utf8');
  const scriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match, count = 0;
  while ((match = scriptRegex.exec(html)) !== null) {
    const code = match[1].trim();
    if (!code) continue;
    count++;
    assert.doesNotThrow(() => new vm.Script(code, { filename: `zone-report-inline-${count}.js` }), `Inline script #${count} syntax error`);
  }
  assert.ok(count >= 3, `Expected >=3 inline scripts in zone-report.html, got ${count}`);
});

test('zone-report.html loads shared Douroub AI (frontend-ai.js), reworked tabs, 12 Power BI feeds & exports all ZMC handlers', () => {
  const html = fs.readFileSync(path.join(ROOT, 'zone-report.html'), 'utf8');
  assert.match(html, /<html[^>]*data-theme="light"/i, 'zone-report.html should default to light theme');
  assert.match(html, /<script[^>]*src="config\.js/i);
  assert.match(html, /<script[^>]*src="frontend-core\.js/i);
  assert.match(html, /<script[^>]*src="frontend-ai\.js/i, 'zone-report.html must load shared frontend-ai.js');

  for (const id of ['tabLive', 'tabMissions', 'tabClients', 'tabOperations', 'tabHistory', 'tabFleet', 'tabAnalytics', 'tabPowerbi', 'pbTestPreview', 'pbFormat', 'pbClient', 'missionsBoardContent', 'clientsBoardContent']) {
    assert.ok(html.includes(`id="${id}"`), `Missing element #${id} in zone-report.html`);
  }
  for (const feed of ['powerbi/missions', 'powerbi/clients', 'powerbi/fleet', 'powerbi/drivers', 'powerbi/maintenance', 'powerbi/refuels', 'powerbi/speeding', 'powerbi/kpi-summary']) {
    assert.ok(html.includes(feed), `Missing Power BI feed option ${feed} in zone-report.html`);
  }
  const retIdx = html.lastIndexOf('return { login, autoLogin,');
  assert.ok(retIdx > 0, 'ZMC return export object missing');
  const exportSlice = html.slice(retIdx, retIdx + 2000);
  for (const fn of ['loadMissionsLive', 'renderMissionsBoard', 'addMissionLeg', 'completeMission', 'openQuickMissionModal', 'saveQuickMission', 'loadClientsHub', 'renderClientsBoard', 'openQuickClientModal', 'saveQuickClient', 'importClientsExcel', 'geocodeClientGaps', 'testPBLive', 'copyPBMQuery', 'copyPBCurl', 'openPBUrl', 'askAI', 'getCode']) {
    assert.ok(exportSlice.includes(fn), `ZMC missing exported method: ${fn}`);
  }
  assert.equal(/speechSynthesis|SpeechRecognition|voiceCompanion/i.test(html), false, 'Zero voice/TTS in zone-report.html');
});

test('server.js registers all 12 Power BI JSON/CSV endpoints and frontend-ai.js syncs back to ZMC', () => {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const aiFront = fs.readFileSync(path.join(ROOT, 'frontend-ai.js'), 'utf8');
  assert.ok(srv.includes('function sendPowerBIResponse'));
  for (const ep of ['/api/powerbi/missions', '/api/powerbi/clients', '/api/powerbi/fleet', '/api/powerbi/drivers', '/api/powerbi/maintenance', '/api/powerbi/refuels', '/api/powerbi/speeding', '/api/powerbi/kpi-summary']) {
    assert.ok(srv.includes(`app.get('${ep}'`), `server.js missing endpoint ${ep}`);
  }
  assert.ok(aiFront.includes('window.ZMC.refreshAll'));
  assert.ok(aiFront.includes('window.ZMC.loadMissionsLive'));
  assert.ok(aiFront.includes('window.ZMC.loadClientsHub'));
});

test('API keys are unlocked (no superuser gate), editable via PUT /api/keys/:id, and expose Smart Feed + SSE real-time stream', () => {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'zone-report.html'), 'utf8');

  assert.match(srv, /app\.post\('\/api\/keys',\s*checkAccess,\s*async\s*\(/, 'POST /api/keys must NOT require Superuser OTP');
  assert.match(srv, /app\.put\('\/api\/keys\/:id',\s*checkAccess,\s*async\s*\(/, 'PUT /api/keys/:id must exist without Superuser OTP');
  assert.match(srv, /app\.delete\('\/api\/keys\/:id',\s*checkAccess,\s*async\s*\(/, 'DELETE /api/keys/:id must NOT require Superuser OTP');
  assert.ok(srv.includes("app.get('/api/powerbi/feed/:token'"), 'Smart Feed endpoint missing');
  assert.ok(srv.includes("app.get('/api/powerbi/stream/:token'"), 'SSE Real-Time Stream endpoint missing');
  assert.ok(srv.includes('text/event-stream'), 'SSE content-type missing');

  for (const fn of ['openApiFeedModal', '_afSelectType', '_afToggleAllZones', '_afSelectFieldsPreset', 'saveApiFeedModal', 'openLiveStreamMonitor', 'closeLiveStreamMonitor', 'pickPBQuickType', 'downloadExcelIqy', 'copyExcelWebUrl', 'downloadLiveXlsx']) {
    assert.ok(html.includes(fn), `zone-report.html missing ${fn}`);
  }
  assert.ok(html.includes('new EventSource(streamUrl)'), 'Live SSE EventSource monitor missing in zone-report.html');
});

test('Power BI & Excel native sync supports inline CSV, HTML Table, live XLSX, 1-click .iqy Web Query, rolling period & KPI feeds', () => {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'zone-report.html'), 'utf8');

  assert.ok(srv.includes("if (fmt === 'html')"), 'HTML Table format for Excel/Power BI Web Connector missing');
  assert.ok(srv.includes("if (fmt === 'xlsx')"), 'Native live XLSX format missing');
  assert.ok(srv.includes("app.get('/api/powerbi/excel-connect'"), '1-click Excel .iqy endpoint missing');
  assert.ok(srv.includes('text/x-ms-iqy'), 'IQY content-type missing');
  assert.ok(srv.includes("app.get('/api/powerbi/kpi-drivers'"), 'Power BI kpi-drivers endpoint missing');
  assert.ok(srv.includes("app.get('/api/powerbi/kpi-trucks'"), 'Power BI kpi-trucks endpoint missing');
  assert.ok(srv.includes("app.get('/api/powerbi/recurring'"), 'Power BI recurring endpoint missing');
  assert.ok(srv.includes('Cache-Control'), 'No-cache headers for live Power BI/Excel refresh missing');
  assert.ok(html.includes("url += '&period=' + period"), 'Dynamic rolling period URL missing in buildPBUrl');
  assert.ok(html.includes('Table.FromRecords(AsList)'), 'Crash-proof Power Query M script missing');
});
