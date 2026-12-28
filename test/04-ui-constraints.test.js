'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

test('Pure text chat with zero voice/TTS symbols across backend-ai.js, frontend-ai.js, frontend-system-ui.js, and index.html', () => {
  const files = ['backend-ai.js', 'frontend-ai.js', 'frontend-system-ui.js', 'index.html'];
  const forbiddenPatterns = [
    /speechSynthesis/i,
    /SpeechRecognition/i,
    /webkitSpeechRecognition/i,
    /MediaRecorder/i,
    /getUserMedia/i,
    /audioInline/,
    /voiceCompanion/,
    /\+\s*Voice\b/i,
    /Live\s*Voice/i
  ];

  for (const f of files) {
    const content = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const pat of forbiddenPatterns) {
      assert.equal(pat.test(content), false, `Forbidden voice/TTS pattern ${pat} found in ${f}`);
    }
  }
});

test('Simple Beta welcome mentioning Douroub AI, Beta, and Abderrahime exists in frontend-ai.js', () => {
  const content = fs.readFileSync(path.join(ROOT, 'frontend-ai.js'), 'utf8');
  const welcomeMatch = content.match(/function\s+welcomeMsg\s*\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(welcomeMatch, 'welcomeMsg() must exist in frontend-ai.js');
  const fnText = welcomeMatch[0];
  assert.match(fnText, /Douroub AI/i);
  assert.match(fnText, /Beta/i);
  assert.match(fnText, /Abderrahime/i);
});

test('Naftal UI elements remain hidden (display:none) in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  const routingBtn = html.match(/<button[^>]*data-tab="routing"[^>]*>/i);
  assert.ok(routingBtn, 'button[data-tab="routing"] must exist in index.html');
  assert.match(routingBtn[0], /display\s*:\s*none/i, 'button[data-tab="routing"] must have display:none');

  const naftalBtn = html.match(/<button[^>]*id="btnReportNaftal"[^>]*>/i);
  assert.ok(naftalBtn, '#btnReportNaftal must exist in index.html');
  assert.match(naftalBtn[0], /display\s*:\s*none/i, '#btnReportNaftal must have display:none');

  const naftalSec = html.match(/<div[^>]*id="reportNaftalSection"[^>]*>/i);
  assert.ok(naftalSec, '#reportNaftalSection must exist in index.html');
  assert.match(naftalSec[0], /display\s*:\s*none/i, '#reportNaftalSection must have display:none');
});

test('Script load order, bare globals, and window.fetch chain order (x-fleet-user -> x-access-code -> x-superuser-token) are preserved', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'frontend-core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'frontend-app.js'), 'utf8');
  const sysJs = fs.readFileSync(path.join(ROOT, 'frontend-system-ui.js'), 'utf8');

  // 1. Verify exact script order in index.html
  const idxUserPatch = html.indexOf('__fleetUserFetchPatched');
  const idxCore = html.indexOf('src="frontend-core.js');
  const idxApp = html.indexOf('src="frontend-app.js');
  const idxSys = html.indexOf('src="frontend-system-ui.js');
  assert.ok(idxUserPatch > 0 && idxCore > idxUserPatch && idxApp > idxCore && idxSys > idxApp, 'Script order must preserve fetch wrapper chain');
  assert.match(html.match(/<script[^>]*frontend-system-ui\.js[^>]*>/i)[0], /\bdefer\b/i);

  // 2. Verify bare globals declared at top-level across frontend-core.js & frontend-app.js
  assert.match(coreJs, /^class\s+GeocodeService\b/m);
  assert.match(coreJs, /^const\s+geocodeService\b/m);
  assert.match(appJs, /^const\s+AlgeriaMap\b/m);
  assert.match(appJs, /^const\s+app\s*=\s*new\s+FleetTrackerApp\b/m);
  assert.match(appJs, /^let\s+ui\s*;/m);
  assert.match(appJs, /^function\s+ui_showConfirm\b/m);
  assert.match(appJs, /^function\s+ui_showPrompt\b/m);
  assert.match(appJs, /window\.ui_showConfirm\s*=/);
  assert.match(appJs, /window\.ui_showPrompt\s*=/);

  // 3. Execute the 3 window.fetch wrappers sequentially in a vm sandbox to verify header chaining
  const indexFetchBlock = html.match(/if \(typeof window\.fetch === 'function' && !window\.__fleetUserFetchPatched\) \{[\s\S]*?return origFetch\(input, init\);\s*\};\s*\}/);
  assert.ok(indexFetchBlock, 'index.html __fleetUserFetchPatched block must exist');

  const appFetchBlock = appJs.match(/\(\s*function\s*\(\)\s*\{\s*const originalFetch = window\.fetch;[\s\S]*?return response;\s*\}\s*catch \(e\) \{\s*throw e;\s*\}\s*\};\s*\}\)\(\);/);
  assert.ok(appFetchBlock, 'frontend-app.js fetch interceptor block must exist');

  const sysFetchBlock = sysJs.match(/\/\/ Transparently attach x-superuser-token[\s\S]*?return _origFetch\(input, init\)\.then\([\s\S]*?\}\);\s*\};/);
  assert.ok(sysFetchBlock, 'frontend-system-ui.js fetch interceptor block must exist');

  let capturedHeaders = null;
  const baseFetch = async (url, init = {}) => {
    capturedHeaders = init.headers || {};
    return { status: 200, ok: true, clone: () => ({ json: async () => ({}) }) };
  };

  const win = {
    fetch: baseFetch,
    location: { protocol: 'http:', origin: 'http://localhost:3000' }
  };
  const ctx = {
    window: win,
    console,
    Object,
    String,
    Array,
    RegExp,
    Headers: class Headers {},
    FLEET_CONFIG: { API: { baseUrl: 'http://localhost:3000' } },
    document: { getElementById: () => null },
    localStorage: {
      getItem: (k) => (k === 'fleetUsername' ? 'Abdou' : (k === 'fleetAccessCode' ? 'CODE_123' : '')),
      removeItem: () => {}
    },
    sessionStorage: {
      getItem: (k) => (k === 'fleetSuperuserToken' ? 'SU_TOK_999' : ''),
      setItem: () => {},
      removeItem: () => {}
    },
    getSuToken: () => 'SU_TOK_999',
    S: { unlocked: true },
    renderLockState: () => {},
    toast: () => {}
  };
  win.window = win;
  vm.createContext(ctx);

  // Chain order: index.html -> frontend-app.js -> frontend-system-ui.js
  vm.runInContext(indexFetchBlock[0], ctx);
  vm.runInContext(appFetchBlock[0], ctx);
  vm.runInContext(sysFetchBlock[0], ctx);

  return win.fetch('/api/settings', { headers: {} }).then(() => {
    assert.equal(capturedHeaders['x-fleet-user'], 'Abdou');
    assert.equal(capturedHeaders['x-access-code'], 'CODE_123');
    assert.equal(capturedHeaders['x-superuser-token'], 'SU_TOK_999');
  });
});
