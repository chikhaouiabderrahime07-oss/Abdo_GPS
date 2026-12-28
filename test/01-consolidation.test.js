'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

const EXPECTED_ROOT_JS = [
  'server.js',
  'config.js',
  'sw.js',
  'backend-security.js',
  'backend-fuel.js',
  'backend-maintenance.js',
  'backend-ai.js',
  'frontend-core.js',
  'frontend-app.js',
  'frontend-fuel-transport.js',
  'frontend-maintenance.js',
  'frontend-system-ui.js',
  'frontend-ai.js'
].sort();

const LEGACY_DELETED_JS = [
  'ai-actions-engine.js',
  'ai-chatbot-routes.js',
  'ai-chatbot-ui.js',
  'ai-companion-routes.js',
  'ai-companion-ui.js',
  'ai-omni-engines.js',
  'ai-open-tools.js',
  'ai-tools-extra.js',
  'algeria-map.js',
  'algeria-map-plus.js',
  'app.js',
  'atelier-export.js',
  'atelier-routes.js',
  'audit-safety.js',
  'audit-safety-ui.js',
  'demande-service-docx.js',
  'driver-scoring.js',
  'dynamic-maintenance-routes.js',
  'dynamic-maintenance-ui.js',
  'email-alerts.js',
  'email-alerts-ui.js',
  'excel-export-engine.js',
  'fuel-center.js',
  'gasoil-reports-plus.js',
  'gasoil-reports-routes.js',
  'geocode.js',
  'maintenance-atelier.js',
  'maintenance-atelier-plus.js',
  'maintenance-hub.js',
  'mobile-nav-ui.js',
  'notifications.js',
  'notif-onboard-ui.js',
  'pdf-generator.js',
  'refuel-detector.js',
  'superuser-auth.js',
  'superuser-gate-ui.js',
  'transport-report.js',
  'ui.js',
  'vidange-center.js',
  'vidange-smart-routes.js',
  'vidange-smart-ui.js'
];

test('Root .js file count is exactly 13 and zero legacy deleted .js files remain', () => {
  const rootJsFiles = fs.readdirSync(ROOT, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.js'))
    .map((d) => d.name)
    .sort();

  assert.equal(rootJsFiles.length, 13, `Expected 13 root .js files, found ${rootJsFiles.length}: ${rootJsFiles.join(', ')}`);
  assert.deepEqual(rootJsFiles, EXPECTED_ROOT_JS);

  for (const legacy of LEGACY_DELETED_JS) {
    assert.equal(fs.existsSync(path.join(ROOT, legacy)), false, `Legacy file should be deleted: ${legacy}`);
  }
});

test('node --check passes on all 13 root .js files', () => {
  for (const file of EXPECTED_ROOT_JS) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
  }
});

test('Backend modules and server.js require cleanly with all required exports', () => {
  const cfg = require('../config');
  assert.ok(cfg.FLEET_CONFIG || cfg.FLEETCONFIG);
  assert.equal(typeof cfg.calculateVidangeStatus, 'function');
  assert.equal(typeof cfg.calculateDistance, 'function');
  assert.equal(typeof cfg.calculateFuelNeeded, 'function');

  const sec = require('../backend-security');
  for (const fn of ['createEmailAlerts', 'sanitizeEmailForClient', 'createSuperuserAuth', 'createAuditSafety', 'getReqUsername']) {
    assert.equal(typeof sec[fn], 'function', `backend-security missing export: ${fn}`);
  }
  assert.equal(sec.SUPERUSER_EMAIL, 'chikhaoui.abderrahime07@gmail.com');

  const fuel = require('../backend-fuel');
  for (const fn of ['detectRefillsV4', 'detectDrainsV4', 'analyzeFuelSeriesV4', 'resolveOptions', 'registerRoutes']) {
    assert.equal(typeof fuel[fn], 'function', `backend-fuel missing export: ${fn}`);
  }

  const maint = require('../backend-maintenance');
  for (const fn of ['registerAtelierRoutes', 'registerVidangeSmartRoutes', 'registerDemandeServiceRoutes', 'generateDocxBuffer', 'closestVidangePackKm', 'buildDesignationTitle', 'formatTractorLabel']) {
    assert.equal(typeof maint[fn], 'function', `backend-maintenance missing export: ${fn}`);
  }

  const ai = require('../backend-ai');
  assert.equal(typeof ai.registerRoutes, 'function');
  assert.equal(typeof ai.evaluateProtectedBoundary, 'function');
  assert.equal(typeof ai.parseSmartDate, 'function');
  assert.ok(Array.isArray(ai.POSSIBILITY_TREE));

  const srv = require('../server');
  assert.equal(typeof srv.app, 'function');
  assert.ok(srv.models && srv.models.Truck && srv.models.Driver && srv.models.Maintenance && srv.models.FleetAssignmentHistory && srv.models.VehicleReference);
  assert.ok(srv.SYSTEM_SETTINGS && typeof srv.SYSTEM_SETTINGS === 'object');
  assert.equal(typeof srv.reconcileVidangeOverrideForDevice, 'function');
});

test('HTML entrypoints reference only existing local scripts, zero legacy scripts, and defer frontend-system-ui.js', () => {
  const htmlFiles = ['index.html', 'gps-checker.html', 'ordre_reparation_v21.html', 'zone-report.html'];
  const scriptSrcRegex = /<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;

  for (const htmlFile of htmlFiles) {
    const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');
    let match;
    const localScripts = [];
    while ((match = scriptSrcRegex.exec(html)) !== null) {
      const attrs = match[1] || '';
      const rawSrc = match[2] || '';
      if (/^https?:\/\//i.test(rawSrc) || rawSrc.startsWith('//')) continue;
      const cleanPath = rawSrc.split('?')[0].split('#')[0].replace(/^\/+/, '');
      localScripts.push({ attrs, rawSrc, cleanPath });
      assert.equal(
        fs.existsSync(path.join(ROOT, cleanPath)),
        true,
        `${htmlFile} references missing local script: ${rawSrc}`
      );
      assert.equal(
        LEGACY_DELETED_JS.includes(cleanPath),
        false,
        `${htmlFile} still references deleted legacy script: ${cleanPath}`
      );
    }
    assert.ok(localScripts.length > 0, `${htmlFile} should reference local scripts`);

    if (htmlFile === 'index.html') {
      const sysTag = html.match(/<script\b[^>]*src\s*=\s*["']frontend-system-ui\.js[^"']*["'][^>]*>/i);
      assert.ok(sysTag, 'index.html must load frontend-system-ui.js');
      assert.match(sysTag[0], /\bdefer\b/i, 'frontend-system-ui.js must have defer attribute in index.html');
    }
  }
});

test('frontend-core.js executes cleanly in a vm sandbox WITH and WITHOUT FLEET_CONFIG defined', () => {
  const coreCode = fs.readFileSync(path.join(ROOT, 'frontend-core.js'), 'utf8');

  function runCoreSandbox(withFleetConfig) {
    const win = {};
    const store = new Map();
    const ctx = {
      window: win,
      self: win,
      console,
      Map,
      Set,
      Date,
      Math,
      JSON,
      Promise,
      Error,
      Array,
      Object,
      String,
      Number,
      Boolean,
      RegExp,
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v))
      }
    };
    win.window = win;
    if (withFleetConfig) {
      ctx.FLEET_CONFIG = { GEOAPIFY_API_KEY: 'test-key-1', GEOAPIFY_API_KEYS: ['test-key-2'] };
    }
    vm.createContext(ctx);
    vm.runInContext(coreCode, ctx, { filename: 'frontend-core.js' });
    return { ctx, win };
  }

  const withoutCfg = runCoreSandbox(false);
  assert.equal(typeof withoutCfg.win.GeocodeService, 'function');
  assert.equal(withoutCfg.win.geocodeService, null);
  assert.ok(withoutCfg.win.ExcelExportEngine);
  assert.ok(withoutCfg.win.FleetPDF);

  const withCfg = runCoreSandbox(true);
  assert.equal(typeof withCfg.win.GeocodeService, 'function');
  assert.ok(withCfg.win.geocodeService instanceof withCfg.win.GeocodeService);
  assert.ok(withCfg.win.ExcelExportEngine);
  assert.ok(withCfg.win.FleetPDF);
});
