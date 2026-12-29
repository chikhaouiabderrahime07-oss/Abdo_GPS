'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const backendMaintenance = require(path.join(ROOT, 'backend-maintenance.js'));
const backendAi = require(path.join(ROOT, 'backend-ai.js'));

function makeMemModel(initial = []) {
  const store = initial.map((d, i) => ({ _id: d._id || `id_${i + 1}`, ...structuredClone(d) }));
  let seq = store.length + 1;
  const matchVal = (docVal, cond) => {
    if (cond instanceof RegExp) return cond.test(String(docVal || ''));
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ('$in' in cond && !cond.$in.map(String).includes(String(docVal))) return false;
      if ('$gte' in cond && new Date(docVal).getTime() < new Date(cond.$gte).getTime()) return false;
      if ('$lte' in cond && new Date(docVal).getTime() > new Date(cond.$lte).getTime()) return false;
      return true;
    }
    return String(docVal) === String(cond);
  };
  const matches = (doc, filter = {}) => Object.entries(filter).every(([k, v]) => matchVal(doc[k], v));
  const mkQuery = (rowsFn, single) => {
    let sortSpec = null; let lim = null;
    const exec = async () => {
      let r = rowsFn().map((x) => structuredClone(x));
      if (sortSpec) {
        const [[k, dir]] = Object.entries(sortSpec);
        r.sort((a, b) => (new Date(a[k] || 0).getTime() - new Date(b[k] || 0).getTime()) * dir);
      }
      if (lim) r = r.slice(0, lim);
      return single ? (r[0] || null) : r;
    };
    const q = {
      sort(s) { sortSpec = s; return q; },
      limit(n) { lim = n; return q; },
      select() { return q; },
      lean() { return exec(); },
      then(res, rej) { return exec().then(res, rej); }
    };
    return q;
  };
  return {
    _store: store,
    find(f = {}) { return mkQuery(() => store.filter((d) => matches(d, f)), false); },
    findOne(f = {}) { return mkQuery(() => store.filter((d) => matches(d, f)), true); },
    async countDocuments(f = {}) { return store.filter((d) => matches(d, f)).length; },
    async insertMany(arr) { arr.forEach((x) => store.push({ _id: `id_${seq++}`, createdAt: new Date(), ...structuredClone(x) })); return arr; },
    async create(x) {
      const rec = { _id: `id_${seq++}`, createdAt: new Date(), ...structuredClone(x) };
      store.push(rec);
      return { ...rec, toObject: () => structuredClone(rec) };
    }
  };
}

test('Recurring Rules Engine evaluates km, days, fuel_liters, refill_count & missions accurately', async () => {
  const now = Date.now();
  const RuleM = makeMemModel([
    { ruleId: 'R_KM', name: 'Pneus 70k', category: 'maintenance', triggerType: 'km', intervalValue: 70000, warnBefore: 5000, scope: 'all', enabled: true },
    { ruleId: 'R_DAYS', name: 'Graissage 15j', category: 'maintenance', triggerType: 'days', intervalValue: 15, warnBefore: 3, scope: 'specific', truckNames: ['T001'], enabled: true },
    { ruleId: 'R_FUEL', name: 'Filtre 10k L', category: 'fuel', triggerType: 'fuel_liters', intervalValue: 10000, warnBefore: 1000, scope: 'all', enabled: true },
    { ruleId: 'R_REFILL', name: 'Check 5 Pleins', category: 'fuel', triggerType: 'refill_count', intervalValue: 5, warnBefore: 1, scope: 'all', enabled: true },
    { ruleId: 'R_MISS', name: 'Check 3 Missions', category: 'transport', triggerType: 'missions', intervalValue: 3, warnBefore: 1, scope: 'all', enabled: true }
  ]);
  const LogM = makeMemModel([
    { logId: 'L1', ruleId: 'R_KM', deviceId: '1001', actualMetricValue: 100000, date: new Date(now - 60 * 86400000), anomalyStatus: 'baseline' },
    { logId: 'L2', ruleId: 'R_DAYS', deviceId: '1001', actualMetricValue: 0, date: new Date(now - 18 * 86400000), anomalyStatus: 'baseline' },
    { logId: 'L3', ruleId: 'R_FUEL', deviceId: '1001', actualMetricValue: 0, date: new Date(now - 20 * 86400000), anomalyStatus: 'baseline' },
    { logId: 'L4', ruleId: 'R_REFILL', deviceId: '1001', actualMetricValue: 0, date: new Date(now - 20 * 86400000), anomalyStatus: 'baseline' },
    { logId: 'L5', ruleId: 'R_MISS', deviceId: '1001', actualMetricValue: 0, date: new Date(now - 20 * 86400000), anomalyStatus: 'baseline' }
  ]);
  const Truck = makeMemModel([
    { deviceId: '1001', truckName: 'T001', odometer: 168000, driverName: 'Ali', createdAt: new Date(now - 90 * 86400000) },
    { deviceId: '1002', truckName: 'T002', odometer: 10000, driverName: 'Karim', createdAt: new Date(now - 90 * 86400000) }
  ]);
  const Refuel = makeMemModel([
    { deviceId: '1001', addedLiters: 4200, timestamp: new Date(now - 15 * 86400000) },
    { deviceId: '1001', addedLiters: 3500, timestamp: new Date(now - 10 * 86400000) },
    { deviceId: '1001', addedLiters: 3100, timestamp: new Date(now - 5 * 86400000) },
    { deviceId: '1001', addedLiters: 400, timestamp: new Date(now - 2 * 86400000) }
  ]);
  const FleetAssignmentHistory = makeMemModel([
    { truckDeviceId: '1001', eventType: 'mission_start', timestamp: new Date(now - 12 * 86400000) },
    { truckDeviceId: '1001', eventType: 'mission_start', timestamp: new Date(now - 6 * 86400000) },
    { truckDeviceId: '1001', eventType: 'mission_start', timestamp: new Date(now - 1 * 86400000) }
  ]);

  const res = await backendMaintenance.evaluateRecurringRules({ RecurringRule: RuleM, RecurringRuleLog: LogM, Truck, Refuel, FleetAssignmentHistory });
  const findA = (rid, dev) => res.alerts.find((a) => a.ruleId === rid && a.deviceId === dev);

  assert.equal(findA('R_KM', '1001').status, 'warning'); // 68k / 70k km -> remaining 2k <= 5k
  assert.equal(findA('R_DAYS', '1001').status, 'overdue'); // 18j / 15j -> overdue
  assert.equal(findA('R_DAYS', '1002'), undefined); // specific scope T001 only!
  assert.equal(findA('R_FUEL', '1001').status, 'overdue'); // 11200 L / 10000 L -> overdue
  assert.equal(findA('R_REFILL', '1001').status, 'warning'); // 4 / 5 pleins -> remaining 1 <= warn 1
  assert.equal(findA('R_MISS', '1001').status, 'overdue'); // 3 / 3 missions -> remaining 0 -> overdue
});

test('logRecurringAction computes Theoretical vs Actual variance & classifies baseline / early_anomaly / normal / late_anomaly', async () => {
  const RuleM = makeMemModel([
    { ruleId: 'RULE_PNEUS_70K', name: 'Changement Pneus', category: 'maintenance', triggerType: 'km', intervalValue: 70000, earlyTolerancePct: 20, lateTolerancePct: 10 }
  ]);
  const LogM = makeMemModel([]);
  const Truck = makeMemModel([{ deviceId: '1001', truckName: 'T001', odometer: 100000, driverName: 'Ali' }]);
  const deps = { RecurringRule: RuleM, RecurringRuleLog: LogM, Truck };

  // 1. Baseline
  const r1 = await backendMaintenance.logRecurringAction(deps, { ruleId: 'RULE_PNEUS_70K', truckName: 'T001', actualMetricValue: 100000, date: '2026-01-01' });
  assert.equal(r1.log.anomalyStatus, 'baseline');

  // 2. Early premature wear: changed at 142,000 km (+42,000 vs 70,000 = -40%)
  const r2 = await backendMaintenance.logRecurringAction(deps, { ruleId: 'RULE_PNEUS_70K', truckName: 'T001', actualMetricValue: 142000, date: '2026-04-01' });
  assert.equal(r2.log.actualDelta, 42000);
  assert.equal(r2.log.variance, -28000);
  assert.equal(r2.log.variancePct, -40);
  assert.equal(r2.log.anomalyStatus, 'early_anomaly');

  // 3. Normal change: +68,000 km (at 210,000 km -> -2.9%)
  const r3 = await backendMaintenance.logRecurringAction(deps, { ruleId: 'RULE_PNEUS_70K', truckName: 'T001', actualMetricValue: 210000, date: '2026-08-01' });
  assert.equal(r3.log.actualDelta, 68000);
  assert.equal(r3.log.anomalyStatus, 'normal');

  // 4. Late overdue change: +85,000 km (at 295,000 km -> +21.4%)
  const r4 = await backendMaintenance.logRecurringAction(deps, { ruleId: 'RULE_PNEUS_70K', truckName: 'T001', actualMetricValue: 295000, date: '2026-12-01' });
  assert.equal(r4.log.actualDelta, 85000);
  assert.equal(r4.log.anomalyStatus, 'late_anomaly');
});

test('computeDriverAndTruckKPIs calculates separated per-driver situation occurrences/days AND independent per-truck KPIs across driver rotations', async () => {
  const now = Date.now();
  const D = 86400000;
  const Driver = makeMemModel([
    { driverId: 'D1', name: 'Ali Benali', situation: 'disponible', assignedTruckDeviceId: '1001', assignedTruckName: 'T001', statusUpdatedAt: new Date(now - 2 * D) },
    { driverId: 'D2', name: 'Karim Zidi', situation: 'mission', assignedTruckDeviceId: '1001', assignedTruckName: 'T001', statusUpdatedAt: new Date(now - 5 * D) }
  ]);
  const Truck = makeMemModel([
    { deviceId: '1001', truckName: 'T001', chassisNumber: 'VIN-T001', driverName: 'Karim Zidi', situation: 'mission', odometer: 250000 }
  ]);
  const FleetAssignmentHistory = makeMemModel([
    { driverId: 'D1', driverName: 'Ali Benali', truckDeviceId: '1001', truckName: 'T001', eventType: 'status_change', newSituation: 'repos', timestamp: new Date(now - 20 * D) },
    { driverId: 'D1', driverName: 'Ali Benali', truckDeviceId: '1001', truckName: 'T001', eventType: 'mission_start', newSituation: 'mission', distanceKm: 600, timestamp: new Date(now - 16 * D) },
    { driverId: 'D1', driverName: 'Ali Benali', truckDeviceId: '1001', truckName: 'T001', eventType: 'status_change', newSituation: 'repos', timestamp: new Date(now - 10 * D) },
    { driverId: 'D1', driverName: 'Ali Benali', truckDeviceId: '1001', truckName: 'T001', eventType: 'status_change', newSituation: 'maladie', timestamp: new Date(now - 7 * D) },
    { driverId: 'D1', driverName: 'Ali Benali', truckDeviceId: '1001', truckName: 'T001', eventType: 'status_change', newSituation: 'disponible', timestamp: new Date(now - 2 * D) },
    { driverId: 'D2', driverName: 'Karim Zidi', truckDeviceId: '1001', truckName: 'T001', eventType: 'swap_driver', newSituation: 'mission', fromTruckName: 'T002', toTruckName: 'T001', distanceKm: 900, timestamp: new Date(now - 5 * D) }
  ]);
  const Refuel = makeMemModel([{ deviceId: '1001', addedLiters: 500, cost: 14505, timestamp: new Date(now - 4 * D) }]);
  const Maintenance = makeMemModel([{ deviceId: '1001', truckName: 'T001', type: 'Freins', cost: 42000, date: new Date(now - 8 * D), exitDate: new Date(now - 6 * D) }]);
  const SpeedViolation = makeMemModel([{ deviceId: '1001', driverName: 'Ali Benali', speed: 105, timestamp: new Date(now - 14 * D) }]);
  const RecurringRuleLog = makeMemModel([{ deviceId: '1001', anomalyStatus: 'early_anomaly', cost: 18000, date: new Date(now - 3 * D) }]);

  const kpi = await backendMaintenance.computeDriverAndTruckKPIs({ Driver, Truck, FleetAssignmentHistory, Refuel, Maintenance, SpeedViolation, RecurringRuleLog }, { days: '30' });

  const ali = kpi.drivers.find((d) => d.name === 'Ali Benali');
  assert.ok(ali);
  assert.equal(ali.situations.repos.count, 2);
  assert.equal(Math.round(ali.situations.repos.days), 7); // 4j + 3j
  assert.equal(ali.situations.maladie.count, 1);
  assert.equal(Math.round(ali.situations.maladie.days), 5);
  assert.equal(ali.situations.mission.count, 1);
  assert.equal(ali.speedViolations, 1);

  const t1 = kpi.trucks.find((t) => t.truckName === 'T001');
  assert.ok(t1);
  assert.equal(t1.driversRotatedCount, 2); // Both Ali Benali & Karim Zidi drove T001!
  assert.equal(t1.fuelLiters, 500);
  assert.equal(t1.maintenanceCostDA, 60000); // 42,000 + 18,000 recurring log cost
  assert.equal(t1.earlyAnomalies, 1);
  assert.equal(kpi.summary.maintenance.earlyAnomalies, 1);
});

test('frontend-app.js fetch 403 interceptor does NOT disconnect on business 403, only on 401 or Access Denied', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'frontend-app.js'), 'utf8');
  const m = src.match(/\(\s*function\s*\(\)\s*\{\s*const originalFetch = window\.fetch;[\s\S]*?return response;\s*\}\s*catch \(e\) \{\s*throw e;\s*\}\s*\};\s*\}\)\(\);/);
  assert.ok(m, 'fetch interceptor IIFE must be present in frontend-app.js');

  let reloaded = 0;
  const store = { fleetAccessCode: 'VALID_CODE' };
  const makeResp = (status, body) => ({ status, ok: status < 400, clone: () => ({ json: async () => body }) });
  let nextResp = makeResp(403, { error: 'Clé Superuser requise' });

  const sandbox = {
    window: {
      location: { origin: 'https://abdo-gps.onrender.com', reload: () => { reloaded++; } },
      fetch: async () => nextResp
    },
    document: { getElementById: () => ({ style: { display: 'none' } }) },
    localStorage: {
      getItem: (k) => store[k] || null,
      removeItem: (k) => { delete store[k]; }
    },
    location: { reload: () => { reloaded++; } },
    CONFIG: { BACKEND_URL: 'https://abdo-gps.onrender.com' },
    Headers
  };
  vm.runInNewContext(m[0], sandbox);

  // Business 403 must NOT log out or reload
  await sandbox.window.fetch('/api/maintenance/delete', { method: 'POST' });
  assert.equal(store.fleetAccessCode, 'VALID_CODE');
  assert.equal(reloaded, 0);

  // Actual Access Denied 403 MUST log out & reload
  nextResp = makeResp(403, { error: 'Access Denied: Invalid Security Code' });
  await sandbox.window.fetch('/api/trucks', { method: 'GET' });
  assert.equal(store.fleetAccessCode, undefined);
  assert.equal(reloaded, 1);
});

test('New triggers (zone_visits, speed_violations, idle_hours, maint_count), Maintenance vs Transport separation & Zone Visits KPI', async () => {
  const now = Date.now();
  const RuleM = makeMemModel([
    { ruleId: 'R_ZONE', name: 'Visites Guedila', category: 'zones', triggerType: 'zone_visits', targetZoneName: 'Guedila', intervalValue: 3, warnBefore: 1, scope: 'all', enabled: true },
    { ruleId: 'R_SPD', name: 'Excès Vitesse', category: 'transport', triggerType: 'speed_violations', intervalValue: 2, warnBefore: 1, scope: 'all', enabled: true },
    { ruleId: 'R_IDLE', name: 'Heures Arrêt', category: 'transport', triggerType: 'idle_hours', intervalValue: 5, warnBefore: 1, scope: 'all', enabled: true },
    { ruleId: 'R_MNT', name: 'Audit Pannes', category: 'maintenance', triggerType: 'maint_count', intervalValue: 2, warnBefore: 1, scope: 'all', enabled: true }
  ]);
  const LogM = makeMemModel([]);
  const Truck = makeMemModel([{ deviceId: '1001', truckName: 'T001', odometer: 120000, createdAt: new Date(now - 30 * 86400000) }]);
  const ZoneEvent = makeMemModel([
    { deviceId: '1001', truckName: 'T001', zoneName: 'Site Guedila Est', entryTime: now - 5 * 86400000, durationMinutes: 180 },
    { deviceId: '1001', truckName: 'T001', zoneName: 'Site Guedila Est', entryTime: now - 3 * 86400000, durationMinutes: 180 },
    { deviceId: '1001', truckName: 'T001', zoneName: 'Site Guedila Est', entryTime: now - 1 * 86400000, durationMinutes: 60 },
    { deviceId: '1001', truckName: 'T001', zoneName: 'Oran Port', entryTime: now - 2 * 86400000, durationMinutes: 60 }
  ]);
  const SpeedViolation = makeMemModel([
    { deviceId: '1001', speed: 102, timestamp: new Date(now - 4 * 86400000) },
    { deviceId: '1001', speed: 110, timestamp: new Date(now - 1 * 86400000) }
  ]);
  const Maintenance = makeMemModel([
    { deviceId: '1001', truckName: 'T001', type: 'Freins', status: 'termine', date: new Date(now - 6 * 86400000) },
    { deviceId: '1001', truckName: 'T001', type: 'Pneu', status: 'termine', date: new Date(now - 2 * 86400000) }
  ]);

  // Verify transport_hub evaluates zone_visits / speed_violations / idle_hours
  const trRes = await backendMaintenance.evaluateRecurringRules({ RecurringRule: RuleM, RecurringRuleLog: LogM, Truck, ZoneEvent, SpeedViolation, Maintenance }, { category: 'transport_hub' });
  const zAlert = trRes.alerts.find((a) => a.ruleId === 'R_ZONE');
  assert.ok(zAlert);
  assert.equal(zAlert.usage, 3); // 3 Guedila visits (Oran excluded!)
  assert.equal(zAlert.status, 'overdue');
  assert.equal(trRes.alerts.find((a) => a.ruleId === 'R_SPD').status, 'overdue'); // 2/2 speed violations
  assert.equal(trRes.alerts.find((a) => a.ruleId === 'R_IDLE').usage, 8); // 480 min = 8h >= 5h -> overdue
  assert.equal(trRes.alerts.find((a) => a.ruleId === 'R_MNT'), undefined); // maintenance excluded from transport_hub

  // Verify maintenance_hub excludes zone_visits!
  const mnRes = await backendMaintenance.evaluateRecurringRules({ RecurringRule: RuleM, RecurringRuleLog: LogM, Truck, ZoneEvent, SpeedViolation, Maintenance }, { category: 'maintenance_hub' });
  assert.equal(mnRes.alerts.find((a) => a.ruleId === 'R_ZONE'), undefined);
  assert.equal(mnRes.alerts.find((a) => a.ruleId === 'R_MNT').status, 'overdue');

  // Verify KPI zoneVisitsSummary
  const kpi = await backendMaintenance.computeDriverAndTruckKPIs({ Driver: makeMemModel([]), Truck, FleetAssignmentHistory: makeMemModel([]), Refuel: makeMemModel([]), Maintenance, SpeedViolation, ZoneEvent, RecurringRuleLog: LogM }, { days: '30' });
  assert.equal(kpi.zoneVisitsSummary[0].zoneName, 'Site Guedila Est');
  assert.equal(kpi.zoneVisitsSummary[0].totalVisits, 3);
  assert.equal(kpi.trucks[0].totalZoneVisits, 4);
});

test('New AI tools manage_recurring_rules & get_driver_and_truck_kpi_report exist in POSSIBILITY_TREE and backend-ai.js', () => {
  const aiSrc = fs.readFileSync(path.join(ROOT, 'backend-ai.js'), 'utf8');
  assert.ok(aiSrc.includes("name: 'manage_recurring_rules'"));
  assert.ok(aiSrc.includes("name: 'get_driver_and_truck_kpi_report'"));
  const treeTools = new Set();
  backendAi.POSSIBILITY_TREE.forEach((d) => d.nodes.forEach((n) => n.tools.forEach((t) => treeTools.add(t))));
  assert.equal(treeTools.has('manage_recurring_rules'), true);
  assert.equal(treeTools.has('get_driver_and_truck_kpi_report'), true);
});

test('Brand-new recurring rules start cleanly at 0 (NO false 30-day retard) & ensureDefaultRecurringRules does not seed fake rules', async () => {
  const now = Date.now();
  const EmptyRules = makeMemModel([]);
  await backendMaintenance.evaluateRecurringRules({ RecurringRule: EmptyRules, RecurringRuleLog: makeMemModel([]), Truck: makeMemModel([]) });
  assert.equal(EmptyRules._store.length, 0, 'Must NOT auto-seed fake rules like Pneus into empty DB');

  const RuleM = makeMemModel([
    { ruleId: 'R_NEW_DAYS', name: 'Contrôle 15j', category: 'maintenance', triggerType: 'days', intervalValue: 15, warnBefore: 3, scope: 'all', enabled: true, createdAt: new Date(now) },
    { ruleId: 'R_NEW_KM', name: 'Pneus 70k', category: 'maintenance', triggerType: 'km', intervalValue: 70000, warnBefore: 5000, scope: 'all', enabled: true, createdAt: new Date(now), startOdometerMap: { '1001': 245000 } },
    { ruleId: 'R_NEW_ZONE', name: 'Visites Guedila', category: 'zones', triggerType: 'zone_visits', targetZoneName: 'Guedila', intervalValue: 3, warnBefore: 1, scope: 'all', enabled: true, createdAt: new Date(now) }
  ]);
  const Truck = makeMemModel([
    { deviceId: '1001', truckName: 'T001', odometer: 245000, createdAt: new Date(now - 180 * 86400000) }
  ]);
  const ZoneEvent = makeMemModel([
    { deviceId: '1001', truckName: 'T001', zoneName: 'Site Guedila', entryTime: now - 5 * 86400000, durationMinutes: 60 }
  ]);

  const res = await backendMaintenance.evaluateRecurringRules({
    RecurringRule: RuleM, RecurringRuleLog: makeMemModel([]), Truck, ZoneEvent
  });
  for (const rid of ['R_NEW_DAYS', 'R_NEW_KM', 'R_NEW_ZONE']) {
    const a = res.alerts.find((x) => x.ruleId === rid && x.deviceId === '1001');
    assert.ok(a, `Alert entry expected for ${rid}`);
    assert.equal(a.usage, 0, `${rid} brand-new rule must start at 0 usage`);
    assert.equal(a.status, 'ok', `${rid} brand-new rule must NEVER show overdue/retard`);
  }
});

test('360° Driver & Truck KPI enrichment, Rapport Transport DOM fix, Search focus stability & Maintenance deduplication', async () => {
  const now = Date.now(), D = 86400000;
  const Driver = makeMemModel([{ driverId: 'D9', name: 'Mourad', situation: 'mission', assignedTruckDeviceId: '2001', assignedTruckName: 'T010' }]);
  const Truck = makeMemModel([{ deviceId: '2001', truckName: 'T010', chassisNumber: 'VIN10', odometer: 121000, driverName: 'Mourad', situation: 'mission' }]);
  const Hist = makeMemModel([{ driverId: 'D9', driverName: 'Mourad', truckDeviceId: '2001', truckName: 'T010', eventType: 'mission_start', newSituation: 'mission', timestamp: new Date(now - 2 * D) }]);
  const Maint = makeMemModel([{ deviceId: '2001', truckName: 'T010', type: 'Vidange', status: 'termine', odometer: 100000, cost: 35000, date: new Date(now - 10 * D) }]);

  const kpi = await backendMaintenance.computeDriverAndTruckKPIs({
    Driver, Truck, FleetAssignmentHistory: Hist, Refuel: makeMemModel([]),
    Maintenance: Maint, SpeedViolation: makeMemModel([]), RecurringRuleLog: makeMemModel([])
  }, { days: '30' });

  const d = kpi.drivers[0], t = kpi.trucks[0];
  assert.ok(['A', 'B', 'C', 'D'].includes(d.scoreGrade));
  assert.equal(d.timeline.length, 1);
  assert.equal(t.vidangeStatus, 'overdue'); // 121k - 100k = 21k > 20k default interval
  assert.equal(t.recentMaintLogs.length, 1);
  assert.equal(t.driverTimeline.length, 1);

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'frontend-app.js'), 'utf8');
  const fuelJs = fs.readFileSync(path.join(ROOT, 'frontend-fuel-transport.js'), 'utf8');
  const maintJs = fs.readFileSync(path.join(ROOT, 'frontend-maintenance.js'), 'utf8');

  // Rapport Transport non-empty fix
  assert.ok(html.includes('<div id="transportReportAppInDispo"><div id="transportReportApp"></div></div>'));
  assert.ok(fuelJs.includes("document.getElementById('transportReportApp') || document.getElementById('transportReportAppInDispo')"));
  assert.ok(appJs.includes('destContainer.appendChild(srcContainer)'));
  assert.ok(appJs.includes('window.transportReportSection.onTabOpen()'));

  // Search focus stability (never rebuilding active input)
  assert.ok(appJs.includes('setQ: function (q) { K.q = q; renderKpiBodyOnly(); }'));
  assert.ok(appJs.includes('openDriverDossier: openDriverDossier'));
  assert.ok(appJs.includes('openTruckDossier: openTruckDossier'));
  assert.ok(maintJs.includes('setSearch: function (q) { R.search = q; updateBodyOnly(); }'));
  assert.ok(html.includes("setTimeout(function(){var d=document.getElementById('headerSearchDropdown');if(d)d.style.display='none';},180)"));

  // Maintenance deduplication & Suivi Transport AI integration
  assert.ok(!maintJs.includes('Historique & DA (.docx)'));
  assert.ok(html.includes('IA Transport'));
  assert.ok(html.includes('Rapports &amp; KPIs 360°'));
});
