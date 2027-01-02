const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const mongoose = require('mongoose');
const fs = require('fs');
const zlib = require('zlib');
require('dotenv').config();
const { calculateVidangeStatus } = require('./config.js');

// Process Error Boundaries (F32)
process.on('uncaughtException', (err) => {
  console.error('💥 [Server Protection] Uncaught Exception:', err.stack || err.message);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 [Server Protection] Unhandled Rejection at:', promise, 'reason:', reason);
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use((req, res, next) => {
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE' || req.method === 'PATCH') {
    _availCacheAt = 0;
  }
  next();
});

// Zero-dependency Gzip Compression Middleware (cuts 2.5MB payloads down to ~380KB!)
app.use((req, res, next) => {
  const ae = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(ae) || req.method === 'HEAD') return next();
  const origJson = res.json.bind(res);
  const origSend = res.send.bind(res);
  const sendGzip = (buf, contentType) => {
    if (res.headersSent) return;
    if (buf.length < 1024) {
      if (contentType && !res.getHeader('Content-Type')) res.setHeader('Content-Type', contentType);
      return origSend(buf);
    }
    zlib.gzip(buf, { level: 6 }, (err, compressed) => {
      if (res.headersSent) return;
      if (err) {
        if (contentType && !res.getHeader('Content-Type')) res.setHeader('Content-Type', contentType);
        return origSend(buf);
      }
      if (contentType && !res.getHeader('Content-Type')) res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', compressed.length);
      origSend(compressed);
    });
  };
  res.json = (body) => sendGzip(Buffer.from(JSON.stringify(body)), 'application/json; charset=utf-8');
  res.send = (body) => {
    if (res.getHeader('Content-Encoding')) return origSend(body);
    if (typeof body === 'string') return sendGzip(Buffer.from(body, 'utf8'));
    return origSend(body);
  };
  next();
});

// Fast Gzipped Static Assets (caches versioned ?v= assets in browser + gzips JS/CSS/HTML on the fly)
const staticGzipCache = new Map();
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const cleanPath = String(req.path || '');
  if (!/\.(?:js|css|html|svg|json)$/i.test(cleanPath) || cleanPath.includes('..') || cleanPath.startsWith('/api/')) return next();
  if (!/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) return next();
  const fullPath = require('path').join(__dirname, cleanPath.replace(/^\/+/, ''));
  fs.stat(fullPath, (err, st) => {
    if (err || !st.isFile() || st.size < 1024) return next();
    const cacheKey = `${fullPath}:${st.mtimeMs}`;
    const mime = cleanPath.endsWith('.js') ? 'application/javascript; charset=utf-8'
      : (cleanPath.endsWith('.css') ? 'text/css; charset=utf-8'
      : (cleanPath.endsWith('.html') ? 'text/html; charset=utf-8'
      : (cleanPath.endsWith('.svg') ? 'image/svg+xml' : 'application/json; charset=utf-8')));
    const isVersioned = Boolean(req.query && req.query.v && !cleanPath.endsWith('.html'));
    const serveBuf = (gz) => {
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', isVersioned ? 'public, max-age=86400' : 'no-cache');
      res.setHeader('Content-Length', gz.length);
      if (req.method === 'HEAD') return res.end();
      res.end(gz);
    };
    const cached = staticGzipCache.get(cacheKey);
    if (cached) return serveBuf(cached);
    fs.readFile(fullPath, (rErr, raw) => {
      if (rErr) return next();
      zlib.gzip(raw, { level: 6 }, (zErr, gz) => {
        if (zErr) return next();
        if (staticGzipCache.size > 40) staticGzipCache.clear();
        staticGzipCache.set(cacheKey, gz);
        serveBuf(gz);
      });
    });
  });
});

app.use(express.static(__dirname, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// --- 1. CONFIGURATION & DUAL-API ROTATION ---
const PORT = process.env.PORT || 3000;

// Dual GPS API Keys for quota balancing & automatic failover
const GPS_API_KEYS = [
  '5145BB5EC45361FAF9E61DE3CAED29DF',
  'CD6EC70F237AF5D32248A4FB20ADEFED'
];
let currentGpsKeyIdx = 0;

// Smart Round-Robin Key Selector
function getNextGpsKey() {
  const key = GPS_API_KEYS[currentGpsKeyIdx];
  currentGpsKeyIdx = (currentGpsKeyIdx + 1) % GPS_API_KEYS.length;
  return key;
}

// Generate full API URL with rotated key
function getGpsUrl(cmd = 'USER_GET_OBJECTS,*', specificKey = null) {
  const key = specificKey || getNextGpsKey();
  return `https://alg.webgps.dz/api/api.php?api=user&ver=1.0&key=${key}&cmd=${cmd}`;
}

// Backward-compatible dynamic object that rotates on every string access
const GPS_API_URL = {
  toString() { return getGpsUrl('USER_GET_OBJECTS,*'); },
  valueOf() { return getGpsUrl('USER_GET_OBJECTS,*'); },
  [Symbol.toPrimitive]() { return getGpsUrl('USER_GET_OBJECTS,*'); }
};

const DB_URI = process.env.MONGO_URI || "mongodb+srv://MrNoBoDy:123Chikh1994@cluster0.cljee0n.mongodb.net/fleet_db?retryWrites=true&w=majority&appName=Cluster0";

// --- 2. DATA MODELS ---
const AccessCodeSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, index: true },
  note: String
});
const AccessCode = mongoose.model('AccessCode', AccessCodeSchema);

const TruckSchema = new mongoose.Schema({
  deviceId: { type: String, unique: true },
  truckName: String,
  // ✅ NEW: Per-truck identification fields
  chassisNumber: String,       // Numéro de châssis
  immatriculation: String,     // Plaque d'immatriculation
  carteNaftal: String,         // Carte Naftal (fuel card number)
  trailer: String,             // Remorque attelée (immatriculation ou code)
  trailerType: String,         // Type de remorque (Citerne, Plateau, Benne, etc.)
  driverId: String,            // ID chauffeur assigné
  driverName: String,          // Nom chauffeur assigné
  driverPhone: String,         // Téléphone chauffeur assigné
  situation: String,           // Situation opérationnelle (disponible, mission, repos, etc.)
  lastUpdate: Number,
  lastFuelLiters: Number,
  lastFuelPercent: Number,
  lat: Number, lng: Number, speed: Number,
  lastMovementTime: Number,
  lastHistoryScanTime: Number,
  needsHistoryScan: { type: Boolean, default: false },
  zone: String, entryTime: Number,
  hasLogged: Boolean, logId: String,
  params: Object,
  // 🔧 FIX: engineState replaces refuelSession for cleaner engine-off monitoring
  engineState: Object,
  pendingExitZone: String,
  pendingExitTime: Number
}, { strict: false });

// Full history retention — NO TTL expiration (previously 90d TTL silently purged old refuels, maintenance & decouchages)
const RefuelSchema = new mongoose.Schema({
  deviceId: String, truckName: String,
  addedLiters: Number, oldLevel: Number, newLevel: Number,
  timestamp: { type: Date, required: true, index: true },
  locationRaw: String, isInternal: Boolean,
  lat: Number, lng: Number,
  source: { type: String, default: 'live-bot' },
  meta: Object
});

const MaintenanceSchema = new mongoose.Schema({
  truckName: String, deviceId: String, type: String,
  location: String, odometer: Number,
  date: { type: Date, required: true, index: true },
  exitDate: Date, note: String, isAuto: Boolean,
  // ✅ NEW: Enhanced maintenance tracking fields
  status: { type: String, default: 'en_cours' },   // en_cours, termine, annule
  priority: { type: String, default: 'normal' },    // urgent, normal, bas
  description: String,                               // Description détaillée du travail
  cost: Number,                                      // Coût total de la réparation
  technician: String,                                // Technicien responsable
  parts: mongoose.Schema.Types.Mixed,                                // Pièces utilisées
  scheme: String,                                    // Type de véhicule (ex: 4x2, 6x4, remorque)
  tires: mongoose.Schema.Types.Mixed,                                     // Pneus cochés
  forfaitName: String,                               // Nom du pack/forfait choisi
  chassisNumber: String,                             // Châssis du camion au moment de l'ordre
  immatriculation: String,                           // Immatriculation au moment de l'ordre
  // ✅ V4.0: GPS Geofence Confirmation
  gpsConfirmed: { type: Boolean, default: false },   // Confirmed via GPS proximity
  gpsConfirmedAt: Date,                              // When GPS confirmation happened
  gpsRejected: { type: Boolean, default: false },     // User rejected the confirmation
  gpsRejectedReason: String,                         // Why they rejected
  geofenceTriggered: { type: Boolean, default: false }, // Truck entered 500m zone
  geofenceTriggeredAt: Date,                         // When geofence was triggered
  geofenceExitAt: Date,                              // When truck left the zone
  maintenanceLocationLat: Number,                    // Maintenance site latitude
  maintenanceLocationLng: Number,                    // Maintenance site longitude
  geofenceRadiusMeters: { type: Number, default: 500 }, // Configurable geofence radius
  // V4.0: Verification
  verified: { type: Boolean, default: false },
  verifiedBy: String,
  verifiedAt: Date
});

// Added locationName field; removed mandatory status (simplified)
const DecouchageSchema = new mongoose.Schema({
  date: String,
  snapshotTime: { type: Date, required: true, index: true },
  deviceId: String, truckName: String,
  locationAtMidnight: { lat: Number, lng: Number },
  locationName: String,
  distanceFromSite: Number,
  isClosed: Boolean
});

const SettingsSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  customLocations: Array,
  clients: [{
    id: String,
    name: String,
    color: { type: String, default: '#3b82f6' },
    icon: { type: String, default: 'fa-user-tie' },
    iconEmoji: { type: String, default: '' },
    logoText: { type: String, default: '' },
    industry: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    address: { type: String, default: '' },
    wilaya: { type: String, default: '' },
    lat: Number,
    lng: Number,
    radius: { type: Number, default: 500 },
    notes: { type: String, default: '' },
    finalClients: [{
      id: String,
      name: String,
      color: { type: String, default: '' },
      icon: { type: String, default: '' },
      iconEmoji: { type: String, default: '' },
      phone: { type: String, default: '' },
      address: { type: String, default: '' },
      wilaya: { type: String, default: '' },
      lat: Number,
      lng: Number,
      radius: { type: Number, default: 500 },
      role: { type: String, default: 'delivery' },
      notes: { type: String, default: '' }
    }]
  }],
  maintenanceRules: Object,
  defaultConfig: Object,
  fleetRules: Array,
  lastDecouchageCheck: String
}, { strict: false });

const SpeedViolationSchema = new mongoose.Schema({
  deviceId: { type: String, required: true, index: true },
  truckName: String,
  timestamp: { type: Date, required: true },
  speed: Number, limit: Number, lat: Number, lng: Number,
  locationName: String,
  durationMinutes: { type: Number, default: 0 },
  isRescanned: { type: Boolean, default: false }
});
const SpeedViolation = mongoose.model('SpeedViolation', SpeedViolationSchema);

const Truck = mongoose.model('Truck', TruckSchema);
const Refuel = mongoose.model('Refuel', RefuelSchema);
const Maintenance = mongoose.model('Maintenance', MaintenanceSchema);
const Decouchage = mongoose.model('Decouchage', DecouchageSchema);
const Settings = mongoose.model('Settings', SettingsSchema);

const MaintenanceArticleSchema = new mongoose.Schema({
  code: { type: String, unique: true, required: true },
  name: { type: String, required: true },
  category: { type: String, default: 'general' },
  description: String,
  defaultPrice: { type: Number, default: 0 },
  components: [{ name: String, quantity: { type: Number, default: 1 }, unitCost: { type: Number, default: 0 } }],
  laborCost: { type: Number, default: 0 },
  estimatedDuration: String,
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
const MaintenanceArticle = mongoose.model('MaintenanceArticle', MaintenanceArticleSchema);

const RepairOrderSchema = new mongoose.Schema({
  reference: { type: String, unique: true, required: true },
  truckName: String,
  deviceId: String,
  immatriculation: String,
  chassisNumber: String,
  odometer: Number,
  interventionType: String,
  garage: String,
  technician: String,
  estimatedCostDzd: Number,
  status: { type: String, default: 'en_cours' },
  parts: Array,
  services: Array,
  data: mongoose.Schema.Types.Mixed,
  note: String,
  date: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
RepairOrderSchema.index({ reference: 1 });
RepairOrderSchema.index({ truckName: 1 });
const RepairOrder = mongoose.model('RepairOrder', RepairOrderSchema);

const VehicleReferenceSchema = new mongoose.Schema({
  deviceId: { type: String, required: true, index: true },
  truckName: String,
  refName: { type: String, required: true },
  refNumber: String,
  issueDate: { type: Date, default: Date.now },
  expiryDate: { type: Date, required: true },
  reminderDays: { type: Number, default: 30 },
  notes: String,
  createdAt: { type: Date, default: Date.now }
});
const VehicleReference = mongoose.model('VehicleReference', VehicleReferenceSchema);

// ✅ DRIVER, TRAILER & FLEET ASSIGNMENT HISTORY SCHEMAS (Suivi Disponibilité, Missions & Gestion Flotte)
const DriverSchema = new mongoose.Schema({
  driverId: { type: String, unique: true, index: true },
  name: { type: String, required: true, index: true },
  phone: String,
  licenseNumber: String,
  licenseCategory: { type: String, default: 'EC' },
  licenseExpiry: String,
  situation: { 
    type: String, 
    enum: ['disponible', 'mission', 'repos', 'recup', 'conge', 'maladie', 'formation', 'sans_camion', 'suspendu'],
    default: 'disponible' 
  },
  assignedTruckDeviceId: String,
  assignedTruckName: String,
  assignedTrailer: String,
  currentOrigin: String,
  currentDestination: String,
  currentCargo: String,
  currentMissionId: String,
  notes: String,
  statusUpdatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
const Driver = mongoose.model('Driver', DriverSchema);

const TrailerSchema = new mongoose.Schema({
  trailerId: { type: String, unique: true, index: true },
  immatriculation: { type: String, required: true, index: true },
  type: { type: String, default: 'Plateau' },
  brand: String,
  capacity: String,
  status: { 
    type: String, 
    enum: ['attele', 'disponible', 'mission', 'chargement', 'maintenance', 'hors_service', 'panne', 'reserve'],
    default: 'disponible' 
  },
  attachedTruckDeviceId: String,
  attachedTruckName: String,
  currentLocation: String,
  lastAttachedDriverName: String,
  notes: String,
  payloadTon: Number,
  nbAxles: { type: Number, default: 2 },
  yearOfManufacture: Number,
  chassisNumber: String,
  dimensions: { length: Number, width: Number, height: Number },
  lastInspectionDate: Date,
  nextInspectionDate: Date,
  insuranceExpiry: Date,
  tireCount: { type: Number, default: 4 },
  lastTireChangeDate: Date,
  totalKm: { type: Number, default: 0 },
  purchaseDate: Date,
  purchasePrice: Number,
  dailyRentalCost: Number,
  isRented: { type: Boolean, default: false },
  ownerCompany: String,
  documents: [{ name: String, type: { type: String, enum: ['carte_grise', 'assurance', 'visite_technique', 'autre'] }, expiryDate: Date, notes: String }]
}, { timestamps: true });
const Trailer = mongoose.model('Trailer', TrailerSchema);

const FleetAssignmentHistorySchema = new mongoose.Schema({
  historyId: { type: String, unique: true, index: true },
  timestamp: { type: Date, default: Date.now, index: true },
  startDate: { type: Date, default: Date.now },
  endDate: { type: Date, default: null },
  eventType: { 
    type: String, 
    enum: ['assignment', 'assign_driver', 'swap_driver', 'swap_truck', 'swap_trailer', 'unassign', 'driver_removed', 'mission_start', 'mission_complete', 'status_change'],
    default: 'assignment',
    index: true
  },
  entityType: {
    type: String,
    enum: ['driver', 'truck', 'trailer', 'mission'],
    default: 'driver'
  },
  // Truck
  truckDeviceId: { type: String, index: true },
  truckName: String,
  truckPlate: String,
  // Transition tracking (Truck A -> Truck B & Situation A -> Situation B)
  fromTruckDeviceId: String,
  fromTruckName: String,
  toTruckDeviceId: String,
  toTruckName: String,
  previousSituation: String,
  newSituation: String,
  // Driver
  driverId: { type: String, index: true },
  driverName: String,
  driverPhone: String,
  // Trailer
  trailerId: { type: String, index: true },
  trailerPlate: String,
  trailerType: String,
  // Route / Mission
  origin: String,
  originCoords: { lat: Number, lng: Number },
  destination: String,
  destCoords: { lat: Number, lng: Number },
  cargo: String,
  orderRef: String,
  startOdometer: Number,
  endOdometer: Number,
  distanceKm: Number,
  // Client / Final Client linkage
  clientId: String,
  clientName: String,
  finalClientId: String,
  finalClientName: String,
  // Route estimates & geometry
  estimatedDistanceKm: Number,
  estimatedFuelL: Number,
  estimatedCostDA: Number,
  routeGeometry: Object, // GeoJSON LineString for map rendering
  isAutoDetected: { type: Boolean, default: false },
  currentPhase: { type: String, default: '' },
  legs: [{
    seq: Number,
    type: { type: String, default: 'stop' }, // loading | delivery | vidange | maintenance | fuel | stop | base
    zoneName: String,
    clientId: String,
    clientName: String,
    finalClientId: String,
    finalClientName: String,
    lat: Number,
    lng: Number,
    enteredAt: Date,
    exitedAt: Date,
    dwellMinutes: Number,
    odometer: Number,
    note: String
  }],
  status: { 
    type: String, 
    enum: ['active', 'completed', 'swapped', 'cancelled'],
    default: 'active',
    index: true
  },
  notes: String,
  performedBy: { type: String, default: 'Admin' }
}, { timestamps: true });
FleetAssignmentHistorySchema.index({ driverId: 1, timestamp: -1 });
FleetAssignmentHistorySchema.index({ truckDeviceId: 1, timestamp: -1 });
FleetAssignmentHistorySchema.index({ trailerPlate: 1, timestamp: -1 });
const FleetAssignmentHistory = mongoose.model('FleetAssignmentHistory', FleetAssignmentHistorySchema);

const TransportReportEntrySchema = new mongoose.Schema({
  truckName: String, inputTruckName: String, deviceId: String,
  startAt: Date, endAt: Date, requestedStartAt: Date, requestedEndAt: Date,
  actualStartAt: Date, actualEndAt: Date,
  kmStart: Number, kmEnd: Number, kmTotal: Number,
  gpsDistanceKm: Number, distanceSource: String,
  fuelStart: Number, fuelEnd: Number, fuelAddedDuringTrip: Number,
  fuelConsumedRaw: Number, fuelConsumedTotal: Number,
  refillCount: Number, historyPoints: Number,
  startLocation: String, endLocation: String,
  note: String, warnings: [String], refills: Array,
  status: { type: String, default: 'ok' },
  issueReason: String, issueCategory: String, issueDetails: Object,
  sourceType: { type: String, default: 'manual' },
  sourceFileName: String, sourceRow: Number,
  importFingerprint: String, importIssueKey: String,
  lastRetryAt: Date, lastRetriedBy: String,
  resolvedAt: Date, editedAt: Date,
  createdAt: { type: Date, default: Date.now }
});
const TransportReportEntry = mongoose.model('TransportReportEntry', TransportReportEntrySchema);

const MissedWindowSchema = new mongoose.Schema({
  startMs: { type: Number, required: true, index: true },
  endMs:   { type: Number, required: true },
  reason:  { type: String, default: 'bot-failure' },
  recoveredAt: { type: Date, default: null },
  truckCount: Number,
  createdAt: { type: Date, default: Date.now }
});
const MissedWindow = mongoose.model('MissedWindow', MissedWindowSchema);

const ZoneEventSchema = new mongoose.Schema({
  deviceId:        { type: String, required: true, index: true },
  truckName:       { type: String, required: true },
  zoneName:        { type: String, required: true, index: true },
  zoneType:        { type: String, default: 'unknown' },
  entryTime:       { type: Number, required: true, index: true },
  exitTime:        { type: Number, default: null },
  durationMinutes: { type: Number, default: null },
  entryLat: Number, entryLng: Number, exitLat: Number, exitLng: Number,
  source:          { type: String, default: 'live-bot' },
  createdAt:       { type: Date, default: Date.now },
  operationId:     { type: String, default: null },
  operationName:   { type: String, default: null },
  operationSource: { type: String, default: null },
  plannedArrival:  { type: Number, default: null },
  plannedDeparture:{ type: Number, default: null },
  engagementMinutes: { type: Number, default: null },
  // Client context (stamped at entry time from zone config)
  clientId:         { type: String, default: null },
  clientName:       { type: String, default: null },
  finalClientId:    { type: String, default: null },
  finalClientName:  { type: String, default: null },
  zoneRadius:       { type: Number, default: null },
  // ════ V5: VERIFIED SYSTEM ════
  entryConfirmed:     { type: Boolean, default: false }, // true = backtrack found the real entry day
  exitConfirmed:      { type: Boolean, default: false },  // true = forward search confirmed real exit
  lastVerifiedAt:     { type: Number, default: null },    // timestamp of last 30-min live check
  // ════ V5.1: VERIFICATION LAYER TRACKING ════
  // Tracks WHICH verification layer confirmed this event:
  //   'fixer-30m'  = confirmed by 30-minute live fixer
  //   'correctif'  = confirmed by manual Correctif V5 run
  //   'midnight'   = confirmed by 23:59 midnight nuclear sweep
  //   'gps-radar'  = confirmed by on-demand GPS Radar ultra scan (most trusted)
  verificationLayer:  { type: String, default: null }
});
ZoneEventSchema.index({ deviceId: 1, exitTime: 1 });
ZoneEventSchema.index({ zoneName: 1, entryTime: -1 });
const ZoneEvent = mongoose.model('ZoneEvent', ZoneEventSchema);

const ApiKeySchema = new mongoose.Schema({
  name: { type: String, required: true },
  token: { type: String, required: true, unique: true },
  description: { type: String, default: '' },
  feedType: { type: String, default: 'zone-live-realtime' }, // zone-live-realtime | zone-events | missions | mission-legs | zone-operations | clients | fleet | drivers | maintenance | refuels | speeding | kpi-summary
  zones: { type: [String], default: [] },
  clients: { type: [String], default: [] },
  trucks: { type: [String], default: [] },
  period: { type: String, default: '7d' },
  format: { type: String, default: 'json' },
  extraOpt: { type: String, default: '' },
  fields: { type: [String], default: [] },
  refreshSec: { type: Number, default: 2 },
  lastUsedAt: { type: Date, default: null },
  hitCount: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});
const ApiKey = mongoose.model('ApiKey', ApiKeySchema);

const ZoneOperationSchema = new mongoose.Schema({
  operationName:  { type: String, required: true },
  truckName:      { type: String, required: true },
  deviceId:       { type: String, required: true, index: true },
  route: [{
    zoneName: { type: String, required: true },
    expectedArrival: { type: Number, default: null },
    expectedDeparture: { type: Number, default: null },
    errorMarginMinutes: { type: Number, default: 30 },
    actualArrival: { type: Number, default: null },
    actualDeparture: { type: Number, default: null },
    waitingTimeMinutes: { type: Number, default: null },
    skipReason: { type: String, default: null },
    status: { type: String, default: 'pending', enum: ['pending','arrived','departed','late','skipped'] }
  }],
  planStart: { type: Number, default: null },
  planEnd: { type: Number, default: null },
  status: { type: String, default: 'pending', enum: ['pending','active','completed','cancelled'] },
  source: { type: String, default: 'manual', enum: ['manual','auto'] },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
ZoneOperationSchema.index({ status: 1, deviceId: 1 });
const ZoneOperation = mongoose.model('ZoneOperation', ZoneOperationSchema);

// ═══════════════════════════════════════════════════════════════
//  NAFTAL FUEL CARD MANAGEMENT SYSTEM — Schemas
// ═══════════════════════════════════════════════════════════════
const NaftalDeclarationSchema = new mongoose.Schema({
    declarationId: { type: String, unique: true },
    createdAt: { type: Date, default: Date.now },
    createdBy: { type: String, default: 'transport' },
    status: { 
        type: String, 
        enum: ['draft', 'transport_validated', 'gestionnaire_validated', 'in_progress', 'completed', 'cancelled'], 
        default: 'draft' 
    },
    isLocked: { type: Boolean, default: false },
    trucks: [{
        deviceId: String,
        truckName: String,
        carteNaftal: String,
        immatriculation: String,
        currentLocation: String,
        currentLat: Number,
        currentLng: Number,
        currentFuelLiters: Number,
        currentFuelPercent: Number,
        destination: String,
        destinationLat: Number,
        destinationLng: Number,
        estimatedDistanceKm: Number,
        estimatedFuelNeeded: Number,
        estimatedCostDA: Number,
        approvedAmountDA: Number,
        approvedLiters: Number,
        refillStatus: { type: String, enum: ['waiting', 'in_progress', 'completed', 'flagged'], default: 'waiting' },
        actualRefillLiters: Number,
        actualRefillCostDA: Number,
        refillDetectedAt: Date,
        refillStationLat: Number,
        refillStationLng: Number,
        refillStationName: String,
        isRefillInternal: { type: Boolean, default: false },
        deviationPercent: Number,
        isFlagged: { type: Boolean, default: false },
        flagReason: String,
        fuelBeforeRefill: Number,
        fuelAfterRefill: Number,
        notes: String,
        extraStops: [{ name: String, lat: Number, lng: Number }],
        isRemoved: { type: Boolean, default: false },
        removedAt: { type: Date },
        removeReason: { type: String },
        isRoundTrip: { type: Boolean, default: false }
    }],
    validatedByTransport: { type: Date },
    validatedByGestionnaire: { type: Date },
    completedAt: { type: Date },
    cancelledAt: { type: Date },
    cancelReason: { type: String },
    totalDistanceKm: { type: Number },
    isSignaled: { type: Boolean, default: false },
    observations: [{ text: String, by: String, at: { type: Date, default: Date.now } }],
    modificationLog: [{ logType: String, by: String, at: { type: Date, default: Date.now }, detail: String }],
    modificationRequest: {
        reqType: { type: String, enum: ['delete','modify_route','increase_amount','other'] },
        detail: { type: String },
        requestedAt: { type: Date },
        status: { type: String, enum: ['pending','accepted','rejected'], default: 'pending' }
    }
});
NaftalDeclarationSchema.index({ status: 1, createdAt: -1 });
NaftalDeclarationSchema.index({ 'trucks.deviceId': 1, 'trucks.refillStatus': 1 });
const NaftalDeclaration = mongoose.model('NaftalDeclaration', NaftalDeclarationSchema);

const FlaggedRefillSchema = new mongoose.Schema({
    declarationId: String,
    deviceId: String,
    truckName: String,
    carteNaftal: String,
    approvedAmountDA: Number,
    approvedLiters: Number,
    actualLiters: Number,
    actualCostDA: Number,
    deviationPercent: Number,
    deviationDA: Number,
    stationName: String,
    stationLat: Number,
    stationLng: Number,
    flaggedAt: { type: Date, default: Date.now },
    resolvedAt: Date,
    resolution: { type: String, enum: ['pending', 'confirmed_theft', 'sensor_error', 'dismissed'], default: 'pending' },
    resolvedBy: String,
    notes: String
});
FlaggedRefillSchema.index({ resolution: 1, flaggedAt: -1 });
const FlaggedRefill = mongoose.model('FlaggedRefill', FlaggedRefillSchema);

const POWERBI_TOKEN = process.env.POWERBI_TOKEN || 'fleet_powerbi_2025';
const POWERBI_PUSH_URL = process.env.POWERBI_PUSH_URL || null;

async function pushToPowerBI(row) {
  if (!POWERBI_PUSH_URL) return;
  try { await fetch(POWERBI_PUSH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([row]) }); }
  catch(e) { console.warn('PowerBI push failed:', e.message); }
}

function getZoneClientMeta(zoneName) {
  const meta = { Client_Name: '', Sous_Client_Name: '', Secteur: '', Client_Color: '', Zone_Color: '' };
  if (!SYSTEM_SETTINGS || !SYSTEM_SETTINGS.customLocations) return meta;
  const loc = SYSTEM_SETTINGS.customLocations.find(l => l.name.toLowerCase() === zoneName.toLowerCase());
  if (!loc) return meta;
  meta.Zone_Color = loc.color || '';
  if (loc.clientId && SYSTEM_SETTINGS.clients) {
    const cl = SYSTEM_SETTINGS.clients.find(c => c.id === loc.clientId);
    if (cl) {
      meta.Client_Name = cl.name || '';
      meta.Client_Color = cl.color || '';
      meta.Secteur = cl.industry || '';
      if (loc.finalClientId && cl.finalClients) {
        const fc = cl.finalClients.find(f => f.id === loc.finalClientId);
        if (fc) {
          meta.Sous_Client_Name = fc.name || '';
          if (fc.color) meta.Client_Color = fc.color;
        }
      }
    }
  }
  return meta;
}

function formatZoneEventForPowerBI(e, nowMs) {
  const now = nowMs || Date.now();
  const entryMs = new Date(e.entryTime).getTime();
  const exitMs = e.exitTime ? new Date(e.exitTime).getTime() : null;
  const rawDur = exitMs != null
    ? (e.durationMinutes != null && Number.isFinite(e.durationMinutes) ? e.durationMinutes : Math.round((exitMs - entryMs) / 60000))
    : (Number.isFinite(entryMs) ? Math.round((now - entryMs) / 60000) : 0);
  const durMins = Number.isFinite(rawDur) ? Math.max(0, rawDur) : 0;
  const h = Math.floor(durMins / 60); const m = durMins % 60;
  const entryDt = Number.isFinite(entryMs) ? new Date(entryMs) : new Date();
  const exitDt = exitMs != null && Number.isFinite(exitMs) ? new Date(exitMs) : null;
  const meta = getZoneClientMeta(e.zoneName);

  let recapMins = durMins;
  if (e.plannedArrival && e.operationSource !== 'auto') {
    const plannedMs = new Date(e.plannedArrival).getTime();
    if (Number.isFinite(plannedMs)) {
      if (e.engagementMinutes != null && Number.isFinite(e.engagementMinutes)) {
        recapMins = Math.max(0, e.engagementMinutes);
      } else {
        const refEnd = exitMs != null ? exitMs : now;
        recapMins = Math.max(0, Math.round((refEnd - plannedMs) / 60000));
      }
    }
  }

  return {
    ...meta,
    Camion: e.truckName, Zone: e.zoneName, Type_Zone: e.zoneType || 'unknown',
    Date: entryDt.toISOString().slice(0,10),
    Heure_Entree: entryDt.toTimeString().slice(0,8),
    Heure_Sortie: exitDt ? exitDt.toTimeString().slice(0,8) : 'En cours',
    Date_Sortie: exitDt ? exitDt.toISOString().slice(0,10) : null,
    Duree_Minutes: durMins,
    Duree_Heures: Math.round(durMins / 60 * 100) / 100,
    Duree_Formatee: h > 0 ? `${h}h ${m}min` : `${m}min`,
    Statut: e.exitTime ? 'Terminé' : 'En cours',
    Timestamp_Entree: entryDt.toISOString(),
    Timestamp_Sortie: exitDt ? exitDt.toISOString() : null,
    Source: e.source || 'live-bot',
    _lastUpdated: new Date().toISOString(),
    _Exported_From: 'Website dedsite.online — dev by Chikhaoui Abderrahime',
    _Dev: 'Chikhaoui Abderrahime', _Version: 'Fleet Analytics v2.0',
    _Export_Timestamp: new Date().toISOString(),
    _Server_Time: new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' }),
    Date_Page: entryDt.toISOString().slice(0,10),
    Arrivee_Planifiee: e.plannedArrival ? new Date(e.plannedArrival).toISOString() : null,
    Depart_Planifie: e.plannedDeparture ? new Date(e.plannedDeparture).toISOString() : null,
    Arrivee_Reelle: entryDt.toISOString(),
    Depart_Reel: exitDt ? exitDt.toISOString() : null,
    Diff_Arrivee_Min: (e.plannedArrival && e.entryTime) ? Math.round((e.entryTime - e.plannedArrival) / 60000) : null,
    Recap_Immobilisation_Min: Number.isFinite(recapMins) ? Math.max(0, recapMins) : 0,
    Detection: e.source === 'auto' || !e.source ? 'Automatique (GPS)' : 'Manuel (utilisateur)',
    Operation_ID: e.operationId || '',
    Operation_Nom: e.operationName || 'Aucune',
    // ── CLIENT CONTEXT ──────────────────────────────────────────────
    Client_ID:           e.clientId       || '',
    Client_Nom:          e.clientName     || 'Non assigné',
    Client_Final_ID:     e.finalClientId  || '',
    Client_Final_Nom:    e.finalClientName|| 'Non assigné',
    Zone_Rayon_m:        e.zoneRadius     || null,
    // Runtime enrichment: fallback lookup if not stamped at entry time
    ...(() => {
      if (e.clientName) return {};
      const ctx = resolveZoneClientContext(e.zoneName);
      return {
        Client_ID:       ctx.clientId       || '',
        Client_Nom:      ctx.clientName     || 'Non assigné',
        Client_Final_ID: ctx.finalClientId  || '',
        Client_Final_Nom:ctx.finalClientName|| 'Non assigné',
        Zone_Rayon_m:    ctx.zoneRadius     || null
      };
    })(),
    _DO_NOT_DELETE: 'Colonnes protegees — dedsite.online',
    Is_En_Cours: !e.exitTime,
    _Data_Quality: (!e.entryTime || !e.truckName) ? 'Incomplet' : (e.exitTime ? 'Vérifié' : 'Estimé')
  };
}

// --- 3. SMART CACHE ---
const ENABLE_AUTO_ZONE_TRACKING = true;
let SYSTEM_SETTINGS = {
  customLocations: [],
  clients: [],
  maintenanceRules: { minDurationMinutes: 60, vidangeKmTolerance: 3000 },
  defaultConfig: { fuelTankCapacity: 600, fuelConsumption: 35, fuelSensorKeys: ['io87'], fuelSensorCapacityMap: {} },
  fleetRules: [],
  vidangeOverrides: {},
  lastDecouchageCheck: null,
  naftalManagement: {
    transportPassword: '123Transport1212',
    gestionnairePassword: '123Gestionnaire@',
    masterUnlockPassword: 'NaftalMaster2025!',
    refillTolerancePercent: 5,
    defaultNaftalPrice: 31
  }
};

// ════════════════════════════════════════════════════════════════
// INITIALIZATION STATE
// Controls whether the live-bot is allowed to create zone events.
// The system MUST be initialized (via /api/admin/initialize) before
// the live-bot starts tracking. This prevents the "15 min" bug.
// ════════════════════════════════════════════════════════════════
let INIT_STATE = {
  status: 'idle',      // 'idle' | 'running' | 'done' | 'error'
  initialized: false,  // Live-bot gate
  progress: { done: 0, total: 0, currentTruck: '', errors: [] },
  startedAt: null,
  completedAt: null
};

// Load init state from DB on startup (persists across restarts)
async function loadInitState() {
  // GUARD: Never overwrite 'running' mid-scan
  if (INIT_STATE.status === 'running') return;

  try {
    const doc = await Settings.findOne({ id: 'global' }).lean();
    if (doc && doc._initDone === true) {
      INIT_STATE.initialized = true;
      INIT_STATE.status = 'done';
      console.log('[Init] System already initialized. Live-bot ENABLED.');
    } else {
      console.log('[Init] ⚠️ System NOT initialized. Live-bot GATED. Click "Initialize System" in the report.');
    }
  } catch (e) { console.error('[Init] loadInitState error:', e.message); }
}

let REFUEL_RECONCILE_STATE = { running: false, lastRunYmd: null, lastSummary: null };
// Per-truck GPS provider failure tracker — trucks with >=5 consecutive
// provider errors are auto-skipped to prevent log spam and wasted API quota.
// Resets on server restart or when a truck returns valid data.
const _GPS_FAIL_COUNTS = {};  // { deviceId: count }
const _GPS_FAIL_THRESHOLD = 5;
// ============================================================
// CLIENT CONTEXT RESOLVER
// Looks up a zone by name in SYSTEM_SETTINGS.customLocations
// Returns { clientId, clientName, finalClientId, finalClientName }
// ============================================================
function resolveZoneClientContext(zoneName) {
  const zone = (SYSTEM_SETTINGS.customLocations || []).find(z => z.name === zoneName);
  if (!zone) return { clientId: null, clientName: null, finalClientId: null, finalClientName: null, zoneRadius: null };
  const clients = SYSTEM_SETTINGS.clients || [];
  let clientName = null, finalClientName = null, finalClientId = null;
  if (zone.clientId) {
    const client = clients.find(c => c.id === zone.clientId);
    if (client) {
      clientName = client.name;
      // Resolve final client if specified on zone
      if (zone.finalClientId) {
        const fc = (client.finalClients || []).find(f => f.id === zone.finalClientId);
        if (fc) { finalClientId = fc.id; finalClientName = fc.name; }
      }
    }
  }
  return {
    clientId: zone.clientId || null,
    clientName,
    finalClientId: zone.finalClientId || null,
    finalClientName,
    zoneRadius: zone.radius || 500
  };
}

// Per-truck delivery context: tracks which client a truck is currently serving
// Updated as truck moves between zones
const TRUCK_DELIVERY_CONTEXT = {}; // deviceId → { clientId, clientName, finalClientId, finalClientName, startedAt }

function updateTruckDeliveryContext(deviceId, truckName, zoneCtx, zoneName) {
  const prev = TRUCK_DELIVERY_CONTEXT[deviceId] || {};
  if (zoneCtx.clientId) {
    // Truck entered a client zone → update context
    TRUCK_DELIVERY_CONTEXT[deviceId] = {
      clientId: zoneCtx.clientId,
      clientName: zoneCtx.clientName,
      // finalClient: inherit previous if same client, or use zone's finalClient
      finalClientId: zoneCtx.finalClientId || (prev.clientId === zoneCtx.clientId ? prev.finalClientId : null),
      finalClientName: zoneCtx.finalClientName || (prev.clientId === zoneCtx.clientId ? prev.finalClientName : null),
      lastZone: zoneName,
      startedAt: prev.clientId === zoneCtx.clientId ? (prev.startedAt || Date.now()) : Date.now()
    };
  }
  // If no client on this zone, keep previous context (truck is passing through)
  return TRUCK_DELIVERY_CONTEXT[deviceId] || {};
}

// ════════════════════════════════════════════════════════════════
// AUTO-MISSION DETECTION ENGINE
// Tracks per-truck mission lifecycle based on zone proximity:
// 1. Truck enters client zone → auto-start mission (detect closest sub-client)
// 2. Truck exits destination zone → auto-complete mission
// 3. Truck at maintenance zone → auto-set situation='maintenance'
// 4. Truck at DED/home zone → auto-set situation='disponible'
// ════════════════════════════════════════════════════════════════
const AUTO_MISSION_STATE = {}; // deviceId → { phase, clientId, clientName, finalClientId, finalClientName, zoneName, missionId, startedAt }

/**
 * Find the closest sub-client zone to given coordinates.
 * If a client has multiple sub-client zones, picks the one within radius 
 * with the shortest distance. Returns null if none found.
 */
function findClosestSubClient(lat, lng, clientId) {
  const allZones = SYSTEM_SETTINGS.customLocations || [];
  const client = (SYSTEM_SETTINGS.clients || []).find(c => c.id === clientId);
  if (!client || !client.finalClients || client.finalClients.length === 0) return null;

  // Find all zones belonging to this client's sub-clients
  const subClientZones = [];
  for (const zone of allZones) {
    if (zone.clientId === clientId && zone.finalClientId) {
      const fc = client.finalClients.find(f => f.id === zone.finalClientId);
      if (fc) {
        const dist = calculateDistance(lat, lng, parseFloat(zone.lat), parseFloat(zone.lng));
        subClientZones.push({
          zone,
          finalClient: fc,
          distance: dist,
          inRadius: dist <= (zone.radius || 500)
        });
      }
    }
  }

  if (subClientZones.length === 0) return null;

  // First try: zones truck is actually inside
  const inRange = subClientZones.filter(z => z.inRadius).sort((a, b) => a.distance - b.distance);
  if (inRange.length > 0) return inRange[0];

  // Second try: closest zone even if outside radius (for "approaching" detection)
  subClientZones.sort((a, b) => a.distance - b.distance);
  const closest = subClientZones[0];
  // Only return if reasonably close (within 2x radius)
  if (closest.distance <= (closest.zone.radius || 500) * 2) return closest;
  return null;
}

// ════════════════════════════════════════════════════════════════
// MULTI-LEG AUTO-MISSION & CLIENT-ZONE CORRELATION HELPERS
// ════════════════════════════════════════════════════════════════
async function appendMissionLeg(missionId, legData, extraSet = {}) {
  if (!missionId) return null;
  try {
    const doc = await FleetAssignmentHistory.findOne({ historyId: missionId, status: 'active' });
    if (!doc) return null;
    if (!Array.isArray(doc.legs)) doc.legs = [];
    const last = doc.legs[doc.legs.length - 1];
    if (last && !last.exitedAt && last.zoneName === legData.zoneName && last.type === legData.type) return doc;
    if (last && !last.exitedAt) {
      last.exitedAt = new Date();
      last.dwellMinutes = Math.max(0, Math.round((last.exitedAt.getTime() - new Date(last.enteredAt || Date.now()).getTime()) / 60000));
    }
    doc.legs.push({
      seq: doc.legs.length + 1,
      type: legData.type || 'stop',
      zoneName: legData.zoneName || '',
      clientId: legData.clientId || '',
      clientName: legData.clientName || '',
      finalClientId: legData.finalClientId || '',
      finalClientName: legData.finalClientName || '',
      lat: Number.isFinite(legData.lat) ? legData.lat : undefined,
      lng: Number.isFinite(legData.lng) ? legData.lng : undefined,
      enteredAt: legData.enteredAt || new Date(),
      odometer: Number(legData.odometer) || 0,
      note: legData.note || ''
    });
    Object.assign(doc, extraSet);
    await doc.save();
    return doc;
  } catch (e) { console.error('[AutoMission] appendMissionLeg error:', e.message); return null; }
}

async function closeOpenMissionLeg(missionId, phase, extraSet = {}) {
  if (!missionId) return null;
  try {
    const doc = await FleetAssignmentHistory.findOne({ historyId: missionId, status: 'active' });
    if (!doc) return null;
    if (Array.isArray(doc.legs) && doc.legs.length) {
      const last = doc.legs[doc.legs.length - 1];
      if (!last.exitedAt) {
        last.exitedAt = new Date();
        last.dwellMinutes = Math.max(0, Math.round((last.exitedAt.getTime() - new Date(last.enteredAt || Date.now()).getTime()) / 60000));
      }
    }
    if (phase) doc.currentPhase = phase;
    Object.assign(doc, extraSet);
    await doc.save();
    return doc;
  } catch (e) { return null; }
}

async function completeAutoMissionDoc(deviceId, missionId, odo, reasonNote) {
  try {
    const doc = await FleetAssignmentHistory.findOne({ historyId: missionId, status: 'active' });
    if (!doc) return null;
    if (Array.isArray(doc.legs) && doc.legs.length) {
      const last = doc.legs[doc.legs.length - 1];
      if (!last.exitedAt) {
        last.exitedAt = new Date();
        last.dwellMinutes = Math.max(0, Math.round((last.exitedAt.getTime() - new Date(last.enteredAt || Date.now()).getTime()) / 60000));
      }
    }
    const legSummary = (doc.legs || []).map((l) => l.finalClientName || l.zoneName || l.clientName).filter(Boolean).join(' → ');
    doc.status = 'completed';
    doc.currentPhase = 'completed';
    doc.endDate = new Date();
    if (Number(odo) > 0) {
      doc.endOdometer = Math.round(Number(odo));
      if (doc.startOdometer > 0 && doc.endOdometer >= doc.startOdometer) doc.distanceKm = doc.endOdometer - doc.startOdometer;
    }
    doc.notes = [reasonNote, legSummary ? `Parcours: ${legSummary}` : ''].filter(Boolean).join(' | ');
    await doc.save();
    await Truck.findOneAndUpdate({ deviceId }, {
      $set: { situation: 'disponible' },
      $unset: { currentOrigin: 1, currentDestination: 1, currentCargo: 1, currentMissionId: 1 }
    });
    if (doc.driverId || doc.driverName) {
      await Driver.findOneAndUpdate(
        { $or: [...(doc.driverId ? [{ driverId: doc.driverId }] : []), ...(doc.driverName ? [{ name: doc.driverName }] : [])] },
        { $set: { situation: 'disponible', statusUpdatedAt: new Date() }, $unset: { currentOrigin: 1, currentDestination: 1, currentCargo: 1, currentMissionId: 1 } }
      ).catch(() => {});
    }
    return doc;
  } catch (e) { console.error('[AutoMission] completeAutoMissionDoc error:', e.message); return null; }
}

/**
 * Auto-mission detection — called each poll cycle per truck.
 * Supports multi-leg journeys: Client Loading (e.g. Guedila) -> Vidange/Maintenance -> Road Stop -> Final Client A -> Final Client B -> Base.
 */
async function runAutoMissionDetection(truck, dbTruck) {
  try {
    const deviceId = String(truck.id || truck.imei);
    const truckName = truck.name || deviceId;
    const lat = parseFloat(truck.lat);
    const lng = parseFloat(truck.lng);
    const speed = parseFloat(truck.speed) || 0;
    const odo = Number(truck.odometer || (dbTruck && dbTruck.odometer)) || 0;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const allZones = SYSTEM_SETTINGS.customLocations || [];
    const now = Date.now();
    let state = AUTO_MISSION_STATE[deviceId];
    if (!state) {
      const existing = await FleetAssignmentHistory.findOne({ truckDeviceId: deviceId, status: 'active', eventType: 'mission_start' }).sort({ timestamp: -1 }).lean();
      state = existing ? {
        phase: existing.currentPhase || 'en_route', missionId: existing.historyId,
        clientId: existing.clientId || null, clientName: existing.clientName || null,
        finalClientId: existing.finalClientId || null, finalClientName: existing.finalClientName || null,
        deliveriesDone: (existing.legs || []).filter((l) => l.type === 'delivery' && l.exitedAt).length,
        startedAt: new Date(existing.startDate).getTime(), isAuto: !!existing.isAutoDetected
      } : { phase: 'idle' };
      AUTO_MISSION_STATE[deviceId] = state;
    }

    let currentZone = null, currentDist = Infinity;
    for (const loc of allZones) {
      const dist = calculateDistance(lat, lng, parseFloat(loc.lat), parseFloat(loc.lng));
      if (dist <= (loc.radius || 500) && dist < currentDist) { currentZone = loc; currentDist = dist; }
    }

    // ── CASE A: MAINTENANCE / VIDANGE ZONE (Mid-mission safe: pauses & logs leg without losing mission!) ──
    if (currentZone && currentZone.type === 'maintenance') {
      if (!state._maintEntryTime) {
        state._maintEntryTime = now;
        if (state.missionId) {
          await appendMissionLeg(state.missionId, { type: 'vidange', zoneName: currentZone.name, lat, lng, odometer: odo, note: 'Passage Atelier / Vidange en cours de trajet' }, { currentPhase: 'at_maintenance' });
        }
        AUTO_MISSION_STATE[deviceId] = state;
        return;
      }
      if ((now - state._maintEntryTime) >= 10 * 60000 && speed < 5 && dbTruck && dbTruck.situation !== 'maintenance' && dbTruck.situation !== 'panne') {
        await Truck.findOneAndUpdate({ deviceId }, { $set: { situation: 'maintenance' } });
        console.log(`🔧 [AutoMission] ${truckName} at maintenance zone "${currentZone.name}" → situation=maintenance`);
      }
      return;
    }
    if (state._maintEntryTime && (!currentZone || currentZone.type !== 'maintenance')) {
      delete state._maintEntryTime;
      if (state.missionId) await closeOpenMissionLeg(state.missionId, state.deliveriesDone ? 'post_delivery' : 'en_route');
      AUTO_MISSION_STATE[deviceId] = state;
      if (dbTruck && dbTruck.situation === 'maintenance') {
        let openBon = 0;
        try { const AB = mongoose.models.AtelierBon; if (AB) openBon = await AB.countDocuments({ 'vehicle.deviceId': String(deviceId), status: { $ne: 'termine' } }); } catch (_) {}
        if (openBon === 0) await Truck.findOneAndUpdate({ deviceId }, { $set: { situation: state.missionId ? 'mission' : 'disponible' } });
      }
    }

    // ── CASE A2: FUEL STATION STOP MID-MISSION ──
    if (currentZone && (currentZone.type === 'fuel' || currentZone.type === 'station')) {
      if (state.missionId && state._fuelZone !== currentZone.name) {
        state._fuelZone = currentZone.name;
        await appendMissionLeg(state.missionId, { type: 'fuel', zoneName: currentZone.name, lat, lng, odometer: odo, note: 'Arrêt ravitaillement' });
        AUTO_MISSION_STATE[deviceId] = state;
      }
      return;
    }
    if (state._fuelZone && (!currentZone || currentZone.name !== state._fuelZone)) {
      delete state._fuelZone;
      if (state.missionId) await closeOpenMissionLeg(state.missionId, state.deliveriesDone ? 'post_delivery' : 'en_route');
      AUTO_MISSION_STATE[deviceId] = state;
    }

    // ── CASE B: BASE DED (type='douroub') — completes active mission on return ──
    if (currentZone && currentZone.type === 'douroub') {
      if (state.missionId && (state.deliveriesDone > 0 || (now - (state.startedAt || now)) >= 15 * 60000)) {
        await completeAutoMissionDoc(deviceId, state.missionId, odo, `Auto-complété : retour base ${currentZone.name}`);
      }
      AUTO_MISSION_STATE[deviceId] = { phase: 'at_base', zoneName: currentZone.name, _lastLat: lat, _lastLng: lng };
      return;
    }

    // ── CASE C: CLIENT (Loading e.g. Guedila) & FINAL CLIENT (Delivery / Multi-Drop) ──
    if (currentZone && currentZone.clientId) {
      const zoneCtx = resolveZoneClientContext(currentZone.name);
      if (!zoneCtx.clientId) return;
      const subClientMatch = findClosestSubClient(lat, lng, zoneCtx.clientId);
      const finalClientId = zoneCtx.finalClientId || subClientMatch?.finalClient?.id || null;
      const finalClientName = zoneCtx.finalClientName || subClientMatch?.finalClient?.name || null;
      const isFinalDelivery = Boolean(zoneCtx.finalClientId) || currentZone.role === 'delivery';
      delete state._stopSince;

      if (!isFinalDelivery) {
        // Truck entered a PARENT CLIENT / LOADING ZONE (e.g. Guedila)
        if (state.phase === 'at_loading' && state.loadingZone === currentZone.name) return;
        if (state.missionId && state.deliveriesDone > 0) {
          await completeAutoMissionDoc(deviceId, state.missionId, odo, `Tournée terminée avant nouveau chargement à ${currentZone.name}`);
          state = { phase: 'idle' };
        }
        if (!state.missionId) {
          const missionId = `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
          const truckDoc = await Truck.findOne({ deviceId }).lean();
          const driver = truckDoc?.driverName ? await Driver.findOne({ name: truckDoc.driverName }).lean() : null;
          await FleetAssignmentHistory.create({
            historyId: missionId, timestamp: new Date(), startDate: new Date(), eventType: 'mission_start',
            entityType: 'mission', isAutoDetected: true, currentPhase: 'at_loading',
            truckDeviceId: deviceId, truckName, truckPlate: truckDoc?.immatriculation || '',
            driverId: driver?.driverId || truckDoc?.driverId || '', driverName: driver?.name || truckDoc?.driverName || '', driverPhone: driver?.phone || truckDoc?.driverPhone || '',
            trailerPlate: truckDoc?.trailer || '', trailerType: truckDoc?.trailerType || 'Plateau',
            origin: `${zoneCtx.clientName} (${currentZone.name})`, originCoords: { lat: parseFloat(currentZone.lat), lng: parseFloat(currentZone.lng) },
            destination: `En cours (Client ${zoneCtx.clientName})`, destCoords: { lat: parseFloat(currentZone.lat), lng: parseFloat(currentZone.lng) },
            clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, cargo: 'Chargement Auto-GPS',
            orderRef: `AUTO-${Date.now().toString().slice(-6)}`, startOdometer: odo, status: 'active',
            legs: [{ seq: 1, type: 'loading', zoneName: currentZone.name, clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, lat, lng, enteredAt: new Date(), odometer: odo, note: 'Chargement client' }],
            notes: `Mission auto ouverte à ${currentZone.name} (${zoneCtx.clientName})`, performedBy: 'Système Auto-Détection'
          });
          await Truck.findOneAndUpdate({ deviceId }, { $set: { situation: 'mission', currentOrigin: currentZone.name, currentDestination: `Client ${zoneCtx.clientName}`, currentMissionId: missionId } });
          AUTO_MISSION_STATE[deviceId] = { phase: 'at_loading', missionId, clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, loadingZone: currentZone.name, arrivalTime: now, startedAt: now, deliveriesDone: 0, isAuto: true };
          console.log(`🚀 [AutoMission] ${truckName} entered loading client "${currentZone.name}" (${zoneCtx.clientName}) → mission ${missionId}`);
        } else {
          await appendMissionLeg(state.missionId, { type: 'loading', zoneName: currentZone.name, clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, lat, lng, odometer: odo, note: 'Rechargement / Escale client' }, { currentPhase: 'at_loading' });
          AUTO_MISSION_STATE[deviceId] = { ...state, phase: 'at_loading', loadingZone: currentZone.name, arrivalTime: now };
        }
        return;
      }

      // Truck entered a CORRELATED / FINAL CLIENT DELIVERY ZONE
      if (state.phase === 'at_final_client' && state.arrivalZone === currentZone.name) return;
      const destLabel = `${finalClientName || currentZone.name} (${zoneCtx.clientName})`;
      if (!state.missionId) {
        const missionId = `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
        const truckDoc = await Truck.findOne({ deviceId }).lean();
        const driver = truckDoc?.driverName ? await Driver.findOne({ name: truckDoc.driverName }).lean() : null;
        await FleetAssignmentHistory.create({
          historyId: missionId, timestamp: new Date(), startDate: new Date(), eventType: 'mission_start',
          entityType: 'mission', isAutoDetected: true, currentPhase: 'at_final_client',
          truckDeviceId: deviceId, truckName, truckPlate: truckDoc?.immatriculation || '',
          driverId: driver?.driverId || truckDoc?.driverId || '', driverName: driver?.name || truckDoc?.driverName || '', driverPhone: driver?.phone || truckDoc?.driverPhone || '',
          trailerPlate: truckDoc?.trailer || '', trailerType: truckDoc?.trailerType || 'Plateau',
          origin: state.zoneName || 'Base DED', originCoords: { lat: state._lastLat || lat, lng: state._lastLng || lng },
          destination: destLabel, destCoords: { lat: parseFloat(currentZone.lat), lng: parseFloat(currentZone.lng) },
          clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, finalClientId: finalClientId || '', finalClientName: finalClientName || '',
          cargo: 'Livraison Auto-GPS', orderRef: `AUTO-${Date.now().toString().slice(-6)}`, startOdometer: odo, status: 'active',
          legs: [{ seq: 1, type: 'delivery', zoneName: currentZone.name, clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, finalClientId: finalClientId || '', finalClientName: finalClientName || '', lat, lng, enteredAt: new Date(), odometer: odo, note: 'Livraison client final' }],
          notes: `Mission auto : ${truckName} → ${destLabel}`, performedBy: 'Système Auto-Détection'
        });
        await Truck.findOneAndUpdate({ deviceId }, { $set: { situation: 'mission', currentDestination: destLabel, currentMissionId: missionId } });
        AUTO_MISSION_STATE[deviceId] = { phase: 'at_final_client', missionId, clientId: zoneCtx.clientId, clientName: zoneCtx.clientName, finalClientId, finalClientName, arrivalZone: currentZone.name, arrivalTime: now, startedAt: now, deliveriesDone: 0, isAuto: true };
      } else {
        const curDoc = await FleetAssignmentHistory.findOne({ historyId: state.missionId, status: 'active' }).lean();
        const prevDest = curDoc && curDoc.destination && !/^En cours/i.test(curDoc.destination) ? curDoc.destination : '';
        const newDest = prevDest && !prevDest.includes(finalClientName || currentZone.name) ? `${prevDest} → ${finalClientName || currentZone.name}` : destLabel;
        await appendMissionLeg(state.missionId, {
          type: 'delivery', zoneName: currentZone.name, clientId: zoneCtx.clientId, clientName: zoneCtx.clientName,
          finalClientId: finalClientId || '', finalClientName: finalClientName || '', lat, lng, odometer: odo,
          note: (state.clientId && state.clientId === zoneCtx.clientId) ? 'Livraison client final corrélé' : 'Livraison client supplémentaire'
        }, { currentPhase: 'at_final_client', destination: newDest, finalClientId: finalClientId || state.finalClientId || '', finalClientName: finalClientName || state.finalClientName || '', destCoords: { lat: parseFloat(currentZone.lat), lng: parseFloat(currentZone.lng) } });
        await Truck.findOneAndUpdate({ deviceId }, { $set: { situation: 'mission', currentDestination: newDest, currentMissionId: state.missionId } });
        AUTO_MISSION_STATE[deviceId] = { ...state, phase: 'at_final_client', finalClientId, finalClientName, arrivalZone: currentZone.name, arrivalTime: now };
        console.log(`📦 [AutoMission] ${truckName} arrived at final client "${destLabel}" on mission ${state.missionId}`);
      }
      return;
    }

    // ── CASE D: OUTSIDE ALL ZONES (Transit / Road Stop / Post-Delivery Multi-Drop Window) ──
    if (state.phase === 'at_loading' && state.missionId) {
      await closeOpenMissionLeg(state.missionId, 'en_route');
      AUTO_MISSION_STATE[deviceId] = { ...state, phase: 'en_route', _lastLat: lat, _lastLng: lng };
      return;
    }
    if (state.phase === 'at_final_client' && state.missionId) {
      const dwellMin = state.arrivalTime ? Math.round((now - state.arrivalTime) / 60000) : 0;
      if (dwellMin >= 2) {
        const deliveriesDone = (state.deliveriesDone || 0) + 1;
        await closeOpenMissionLeg(state.missionId, 'post_delivery');
        AUTO_MISSION_STATE[deviceId] = { ...state, phase: 'post_delivery', deliveriesDone, lastDeliveryExitAt: now, _lastLat: lat, _lastLng: lng };
        console.log(`✅ [AutoMission] ${truckName} finished delivery #${deliveriesDone} at "${state.arrivalZone}" (${dwellMin}m) — keeping tour open for multi-drop/return`);
      } else {
        AUTO_MISSION_STATE[deviceId] = { ...state, phase: 'en_route', _lastLat: lat, _lastLng: lng };
      }
      return;
    }
    if (state.phase === 'post_delivery' && state.missionId && state.lastDeliveryExitAt && (now - state.lastDeliveryExitAt) >= 6 * 3600000) {
      await completeAutoMissionDoc(deviceId, state.missionId, odo, 'Auto-complété après livraison');
      AUTO_MISSION_STATE[deviceId] = { phase: 'idle', _lastLat: lat, _lastLng: lng };
      return;
    }
    if ((state.phase === 'en_route' || state.phase === 'post_delivery') && state.missionId) {
      if (speed < 3) {
        if (!state._stopSince) state._stopSince = now;
        else if (!state._stopLogged && (now - state._stopSince) >= 15 * 60000) {
          state._stopLogged = true;
          const place = typeof resolveLocationName === 'function' ? (await resolveLocationName(lat, lng).catch(() => '')) : '';
          await appendMissionLeg(state.missionId, { type: 'stop', zoneName: place || `Arrêt (${lat.toFixed(3)}, ${lng.toFixed(3)})`, lat, lng, odometer: odo, note: 'Arrêt prolongé sur trajet (≥15 min)' });
        }
      } else if (speed >= 8 && state._stopLogged) {
        delete state._stopSince; delete state._stopLogged;
        await closeOpenMissionLeg(state.missionId, state.phase);
      } else if (speed >= 8) { delete state._stopSince; }
      AUTO_MISSION_STATE[deviceId] = { ...state, _lastLat: lat, _lastLng: lng };
      return;
    }
    AUTO_MISSION_STATE[deviceId] = { ...state, phase: (state.phase === 'at_base' && speed >= 5) ? 'departed_base' : (state.phase || 'idle'), _lastLat: lat, _lastLng: lng };
  } catch (e) { console.error('[AutoMission] Detection error:', e.message); }
}

// ════════════════════════════════════════════════════════════════
// GET /api/fleet/auto-missions/state: Exposes auto-mission state for UI
// ════════════════════════════════════════════════════════════════

let BOT_LAST_SUCCESS_MS = 0; // tracks last successful GPS fetch for missed-window detection

function getResolvedRefuelRules(overrides = {}) {
  return {
    minRefuelLiters: 50,
    stopSpeedThreshold: 4,
    minStopMinutes: 2,
    minOffMinutes: 2,
    dedupeMinutes: 20,
    dedupeLitersTolerance: 12,
    stableAfterIncreaseMinutes: 4,
    settleToleranceLiters: 6,
    sensorSmoothingWindow: 5,
    baselineDropToleranceLiters: 25,
    baselineWindowMinutes: 20,
    plateauWindowMinutes: 15,
    maxRiseMinutes: 180,
    maxStationarySpreadMeters: 650,
    maxRealisticRefillLiters: 700,
    requireIgnOff: false,
    requireEngineOff: false,
    ...((SYSTEM_SETTINGS && SYSTEM_SETTINGS.refuelRules) || {}),
    ...overrides
  };
}

// --- 4. HELPERS ---
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const phi1 = lat1 * Math.PI / 180, phi2 = lat2 * Math.PI / 180;
  const dPhi = (lat2 - lat1) * Math.PI / 180, dLambda = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getTruckConfig(deviceId) {
  const globalDefault = SYSTEM_SETTINGS.defaultConfig || {};
  let specificConfig = {};
  if (SYSTEM_SETTINGS.fleetRules && Array.isArray(SYSTEM_SETTINGS.fleetRules)) {
    const matchedRule = SYSTEM_SETTINGS.fleetRules.find(rule =>
      rule.truckIds && rule.truckIds.includes(deviceId.toString())
    );
    if (matchedRule && matchedRule.config) specificConfig = matchedRule.config;
  }
  return { ...globalDefault, ...specificConfig };
}


function normalizeFuelSensorKeys(rawValue) {
  let tokens = [];
  if (Array.isArray(rawValue)) {
    tokens = rawValue;
  } else if (typeof rawValue === 'string') {
    tokens = rawValue.split(/[\n,+;|/\\]+|\s+/g);
  } else if (rawValue !== undefined && rawValue !== null) {
    tokens = [rawValue];
  }
  const cleaned = Array.from(new Set(tokens.map(v => String(v || '').trim().toLowerCase()).filter(Boolean)));
  return cleaned.length ? cleaned : ['io87'];
}

function getConfiguredFuelSensorKeys(config) {
  if (config && Array.isArray(config.fuelSensorKeys) && config.fuelSensorKeys.length > 0) {
    return normalizeFuelSensorKeys(config.fuelSensorKeys);
  }
  if (config && typeof config.fuelSensorInput === 'string' && config.fuelSensorInput.trim()) {
    return normalizeFuelSensorKeys(config.fuelSensorInput);
  }
  if (config && typeof config.fuelSensorKey === 'string' && config.fuelSensorKey.trim()) {
    return normalizeFuelSensorKeys(config.fuelSensorKey);
  }
  if (config && typeof config.fuelSensorIo === 'string' && config.fuelSensorIo.trim()) {
    return normalizeFuelSensorKeys(config.fuelSensorIo);
  }
  if (config && ((typeof config.fuelSensors === 'string' && config.fuelSensors.trim()) || (Array.isArray(config.fuelSensors) && config.fuelSensors.length > 0))) {
    return normalizeFuelSensorKeys(config.fuelSensors);
  }
  if (config && typeof config.sensorType === 'string' && config.sensorType.trim()) {
    return normalizeFuelSensorKeys(config.sensorType);
  }
  const capacityMap = getConfiguredFuelSensorCapacityMap(config);
  const capacityKeys = Object.keys(capacityMap || {});
  if (capacityKeys.length > 0) {
    return normalizeFuelSensorKeys(capacityKeys);
  }
  const sensorType = typeof SYSTEM_SETTINGS !== 'undefined' && SYSTEM_SETTINGS && SYSTEM_SETTINGS.refuelRules && SYSTEM_SETTINGS.refuelRules.sensorType;
  if (sensorType) return normalizeFuelSensorKeys(sensorType);
  return ['io87'];
}

function getConfiguredFuelSensorLabel(config) {
  return getConfiguredFuelSensorKeys(config).join(' + ');
}

function parseFuelSensorCapacityMap(rawValue) {
  const out = {};
  const assign = (key, value) => {
    const normalizedKey = String(key || '').trim().toLowerCase();
    const liters = parseFloat(value);
    if (!normalizedKey || !Number.isFinite(liters) || liters <= 0) return;
    out[normalizedKey] = liters;
  };

  const parseStringChunk = (textValue) => {
    String(textValue || '').split(/[\n,;+|]+/).forEach((chunk) => {
      const trimmed = chunk.trim();
      if (!trimmed) return;
      let match = trimmed.match(/^([a-z0-9_]+)\s*(?:=|:)\s*([0-9]+(?:\.[0-9]+)?)$/i);
      if (!match) match = trimmed.match(/^([a-z0-9_]+)\s+([0-9]+(?:\.[0-9]+)?)$/i);
      if (match) assign(match[1], match[2]);
    });
  };

  if (!rawValue) return out;

  if (Array.isArray(rawValue)) {
    rawValue.forEach((item) => {
      if (!item) return;
      if (typeof item === 'string') {
        parseStringChunk(item);
        return;
      }
      if (typeof item === 'object') {
        assign(item.key || item.io || item.sensor, item.capacity || item.cap || item.value || item.liters);
      }
    });
    return out;
  }

  if (typeof rawValue === 'object') {
    Object.entries(rawValue).forEach(([key, value]) => assign(key, value));
    return out;
  }

  if (typeof rawValue === 'string') {
    parseStringChunk(rawValue);
  }

  return out;
}

function getConfiguredFuelSensorCapacityMap(config) {
  if (!config) return {};

  const candidates = [
    config.fuelSensorCapacityMap,
    config.fuelSensorCapacities,
    config.fuelSensorCapacitiesInput,
    config.fuelSensorCapacityInput,
    config.fuelSensorTankCapacities
  ];

  for (const candidate of candidates) {
    const parsed = parseFuelSensorCapacityMap(candidate);
    if (Object.keys(parsed).length > 0) return parsed;
  }

  return {};
}

function buildFuelSensorCapacityPlan(config, sensorKeys = null) {
  const keys = normalizeFuelSensorKeys(sensorKeys && sensorKeys.length ? sensorKeys : getConfiguredFuelSensorKeys(config));
  const explicitMap = getConfiguredFuelSensorCapacityMap(config);
  const configuredTotal = parseFloat(config && config.fuelTankCapacity) || 0;

  let explicitTotal = 0;
  let explicitCount = 0;
  const missingKeys = [];

  keys.forEach((key) => {
    const explicit = parseFloat(explicitMap[key]);
    if (Number.isFinite(explicit) && explicit > 0) {
      explicitTotal += explicit;
      explicitCount += 1;
    } else {
      missingKeys.push(key);
    }
  });

  let fallbackEach = 0;
  if (missingKeys.length > 0) {
    if (configuredTotal > explicitTotal) {
      fallbackEach = (configuredTotal - explicitTotal) / missingKeys.length;
    } else if (explicitCount > 0) {
      fallbackEach = explicitTotal / explicitCount;
    } else if (configuredTotal > 0 && keys.length > 0) {
      fallbackEach = configuredTotal / keys.length;
    }
  }

  const list = keys.map((key) => {
    const explicit = parseFloat(explicitMap[key]);
    const capacity = (Number.isFinite(explicit) && explicit > 0) ? explicit : fallbackEach;
    return { key, capacity: capacity > 0 ? capacity : 0 };
  });

  let totalCapacity = list.reduce((sum, item) => sum + (item.capacity || 0), 0);
  if (totalCapacity <= 0 && configuredTotal > 0) totalCapacity = configuredTotal;

  const resolvedMap = {};
  list.forEach((item) => {
    if (item.capacity > 0) resolvedMap[item.key] = item.capacity;
  });

  return { keys, list, totalCapacity, explicitMap, resolvedMap, explicitTotal, configuredTotal };
}

function getConfiguredFuelSensorCapacitiesLabel(config) {
  const keys = getConfiguredFuelSensorKeys(config);
  const map = getConfiguredFuelSensorCapacityMap(config);
  const parts = keys.map((key) => {
    const liters = parseFloat(map[key]);
    if (!Number.isFinite(liters) || liters <= 0) return null;
    const rounded = Math.round(liters * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${key}=${text}L`;
  }).filter(Boolean);
  return parts.join(' + ');
}

function getConfiguredFuelEffectiveCapacity(config) {
  const plan = buildFuelSensorCapacityPlan(config);
  return Math.max(plan.totalCapacity || 0, parseFloat(config && config.fuelTankCapacity) || 0);
}

function interpolateFuelCalibration(sensorValue, calibrationTable) {
  if (!Array.isArray(calibrationTable) || calibrationTable.length < 2) return 0;
  const valid = calibrationTable
    .map(p => ({ x: parseFloat(p && p.x), y: parseFloat(p && p.y) }))
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  if (valid.length < 2) return valid.length === 1 ? Math.round(valid[0].y) : 0;

  const val = parseFloat(sensorValue);
  if (!Number.isFinite(val)) return 0;

  if (val <= valid[0].x) return Math.round(valid[0].y);
  if (val >= valid[valid.length - 1].x) return Math.round(valid[valid.length - 1].y);

  for (let i = 0; i < valid.length - 1; i++) {
    const p1 = valid[i];
    const p2 = valid[i + 1];
    if (val >= p1.x && val <= p2.x) {
      const dx = p2.x - p1.x;
      if (dx === 0) return Math.round(p1.y);
      const slope = (p2.y - p1.y) / dx;
      const res = p1.y + slope * (val - p1.x);
      return Number.isFinite(res) ? Math.round(res) : Math.round(p1.y);
    }
  }
  return Math.round(valid[valid.length - 1].y);
}

function readConfiguredFuelSensorValues(params, config) {
  const keys = getConfiguredFuelSensorKeys(config);
  const values = [];
  if (params && typeof params === 'object') {
    keys.forEach((key) => {
      const candidates = [key, key.toLowerCase(), key.toUpperCase()];
      for (const candidate of candidates) {
        if (params[candidate] === undefined || params[candidate] === null || params[candidate] === '') continue;
        const raw = parseFloat(params[candidate]);
        if (!isNaN(raw)) {
          values.push({ key, raw });
          break;
        }
      }
    });

    if (values.length === 0) {
      for (const key of ['io87', 'fuel', 'io84']) {
        if (params[key] === undefined || params[key] === null || params[key] === '') continue;
        const raw = parseFloat(params[key]);
        if (!isNaN(raw)) {
          values.push({ key, raw });
          break;
        }
      }
    }
  }
  return { keys, values };
}

function calculateFuelMetricsFromParams(params, config) {
    const defaultTotalCapacity = parseFloat(config && config.fuelTankCapacity) || 0;
    const calibration = Array.isArray(config && config.calibration) ? config.calibration : [];
    const configuredKeys = getConfiguredFuelSensorKeys(config);
    const { keys, values } = readConfiguredFuelSensorValues(params, config);
    const rawEntries = values
        .map(v => ({ key: String(v.key || '').trim().toLowerCase(), raw: parseFloat(v.raw) }))
        .filter(v => Number.isFinite(v.raw));
    const capacityPlan = buildFuelSensorCapacityPlan(config, configuredKeys);
    let effectiveCapacity = capacityPlan.totalCapacity || defaultTotalCapacity || 0;
    const avgConsumption = parseFloat(config && (config.fuelConsumption || config.defaultConsumption || config.avgConsumption)) || 32;

    if (rawEntries.length === 0) {
        return {
            liters: 0,
            percent: 0,
            rangeKm: 0,
            usedCalibration: false,
            keys,
            rawValues: [],
            mode: 'missing',
            effectiveCapacity,
            tankCapacities: capacityPlan.list,
            capacityMap: capacityPlan.resolvedMap,
            sensorBreakdown: []
        };
    }

    const explicitUnitRaw = (config && (config.fuelSensorUnit || config.sensorUnit || config.fuelUnit || config.unit || ''));
    const explicitUnit = typeof explicitUnitRaw === 'string' ? explicitUnitRaw.trim().toLowerCase() : '';
    const isExplicitPercent = explicitUnit === 'percent' || explicitUnit === 'percentage' || explicitUnit === '%';

    let liters = 0;
    let percent = 0;
    let usedCalibration = false;
    let mode = 'missing';

    const capByKey = {};
    capacityPlan.list.forEach((item) => { capByKey[item.key] = item.capacity; });
    const fallbackEach = effectiveCapacity > 0 ? (effectiveCapacity / Math.max(configuredKeys.length, 1)) : 0;

    if (calibration.length > 1 && rawEntries.length === 1) {
        liters = Math.max(0, interpolateFuelCalibration(rawEntries[0].raw, calibration));
        usedCalibration = true;
        mode = 'calibrated';
    } else {
        liters = rawEntries.reduce((sum, entry) => {
            const raw = entry.raw;
            if (!Number.isFinite(raw)) return sum;
            const tankCapacity = capByKey[entry.key] > 0 ? capByKey[entry.key] : fallbackEach;
            if (isExplicitPercent) {
                const safePercent = Math.max(0, Math.min(100, raw));
                return sum + ((safePercent / 100) * tankCapacity);
            } else {
                return sum + Math.max(0, raw);
            }
        }, 0);

        if (isExplicitPercent) {
            mode = rawEntries.length > 1 ? 'multi-percent' : 'single-percent';
        } else {
            mode = rawEntries.length > 1 ? 'multi-liters' : 'single-liters';
        }
    }

    liters = Math.round(liters);

    if (!effectiveCapacity) {
        if (capacityPlan.totalCapacity > 0) effectiveCapacity = capacityPlan.totalCapacity;
        else if (defaultTotalCapacity > 0) effectiveCapacity = defaultTotalCapacity;
        else if (liters > 0) effectiveCapacity = liters;
    }

    if (usedCalibration) {
        percent = effectiveCapacity > 0
            ? Math.round((liters / effectiveCapacity) * 100)
            : Math.round(Math.max(0, rawEntries[0].raw));
    } else if (effectiveCapacity > 0) {
        percent = Math.round((liters / effectiveCapacity) * 100);
    } else if (isExplicitPercent && rawEntries.length === 1) {
        percent = Math.round(Math.max(0, Math.min(100, rawEntries[0].raw)));
    } else {
        percent = 0;
    }

    if (!Number.isFinite(liters) || liters < 0) liters = 0;
    if (!Number.isFinite(percent) || percent < 0) percent = 0;
    if (effectiveCapacity > 0 && percent > 100) percent = 100;
    const rangeKm = avgConsumption > 0 ? Math.round((liters / avgConsumption) * 100) : 0;

    const sensorBreakdown = rawEntries.map((entry) => {
        const cap = capByKey[entry.key] > 0 ? capByKey[entry.key] : fallbackEach;
        return {
            key: entry.key,
            raw: entry.raw,
            capacity: cap,
            unit: isExplicitPercent ? 'percent' : 'liters'
        };
    });

    return {
        liters,
        percent,
        rangeKm,
        usedCalibration,
        keys,
        rawValues: rawEntries.map(v => v.raw),
        mode,
        effectiveCapacity,
        tankCapacities: capacityPlan.list,
        capacityMap: capacityPlan.resolvedMap,
        sensorBreakdown
    };
}


function medianForNumbers(values) {
    const safe = (Array.isArray(values) ? values : [])
        .map(v => parseFloat(v))
        .filter(v => Number.isFinite(v))
        .sort((a, b) => a - b);
    if (!safe.length) return 0;
    const mid = Math.floor(safe.length / 2);
    return safe.length % 2 ? safe[mid] : (safe[mid - 1] + safe[mid]) / 2;
}

function smoothFuelSeriesPoints(points, windowSize = 3, maxFuelLevel = null) {
    const safe = (Array.isArray(points) ? points : [])
        .map((point, index) => {
            const litersRaw = parseFloat(point && (point.liters !== undefined ? point.liters : (point.fuel !== undefined ? point.fuel : (point.fuelLiters !== undefined ? point.fuelLiters : point.level))));
            const timeRaw = point && point.time;
            const time = Number.isFinite(timeRaw) ? timeRaw : parseFloat(timeRaw);
            if (!Number.isFinite(time) || !Number.isFinite(litersRaw)) return null;
            const liters = Math.max(0, litersRaw);
            if (Number.isFinite(maxFuelLevel) && maxFuelLevel > 0 && liters > (maxFuelLevel * 1.35)) return null;
            const speed = parseFloat((point && point.speed) || 0) || 0;
            const ign = parseInt(point && (point.ign ?? 0), 10) || 0;
            const lat = Number.isFinite(parseFloat(point && point.lat)) ? parseFloat(point.lat) : null;
            const lng = Number.isFinite(parseFloat(point && point.lng)) ? parseFloat(point.lng) : null;
            return { index, time, liters, speed, ign, lat, lng };
        })
        .filter(Boolean)
        .sort((a, b) => a.time - b.time);

    if (!safe.length) return [];

    const size = Math.max(1, parseInt(windowSize, 10) || 1);
    const radius = Math.max(0, Math.floor(size / 2));
    const MAX_SMOOTH_GAP_MS = 3 * 60 * 1000;

    return safe.map((point, idx) => {
        const neighbors = [point.liters];
        for (let b = 1; b <= radius; b += 1) {
            const prev = safe[idx - b];
            if (!prev || Math.abs(point.time - prev.time) > (b * MAX_SMOOTH_GAP_MS)) break;
            neighbors.push(prev.liters);
        }
        for (let f = 1; f <= radius; f += 1) {
            const nxt = safe[idx + f];
            if (!nxt || Math.abs(nxt.time - point.time) > (f * MAX_SMOOTH_GAP_MS)) break;
            neighbors.push(nxt.liters);
        }
        return { ...point, litersSmooth: Math.round(medianForNumbers(neighbors) * 10) / 10 };
    });
}

function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
    if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) return 0;
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function mergeRefillEvents(events, dedupeMs = 35 * 60 * 1000, dedupeDistanceMeters = 400) {
    const sorted = (Array.isArray(events) ? events : [])
        .filter(Boolean)
        .sort((a, b) => (a.time || 0) - (b.time || 0));

    if (!sorted.length) return [];

    const effectiveDedupeMs = Math.max(10 * 60 * 1000, (parseFloat(dedupeMs) || 35 * 60 * 1000));
    const effectiveDedupeDist = (typeof dedupeDistanceMeters === 'number' && dedupeDistanceMeters > 0) ? dedupeDistanceMeters : 400;

    const merged = [sorted[0]];
    for (let i = 1; i < sorted.length; i += 1) {
        const prev = merged[merged.length - 1];
        const cur = sorted[i];

        const prevStart = prev.startTimeMs || prev.time || 0;
        const prevEnd = prev.endTimeMs || prev.time || 0;
        const curStart = cur.startTimeMs || cur.time || 0;
        const curEnd = cur.endTimeMs || cur.time || 0;

        const timeDiff = Math.abs((cur.time || 0) - (prev.time || 0));
        const windowsOverlapOrClose = effectiveDedupeMs > 0 && (
            timeDiff <= effectiveDedupeMs ||
            curStart <= (prevEnd + effectiveDedupeMs) ||
            Math.abs(curStart - prevStart) <= effectiveDedupeMs
        );

        let closeInDistance = false;
        if (Number.isFinite(prev.lat) && Number.isFinite(prev.lng) && Number.isFinite(cur.lat) && Number.isFinite(cur.lng)) {
            const dist = haversineDistanceMeters(prev.lat, prev.lng, cur.lat, cur.lng);
            if (dist <= effectiveDedupeDist) {
                closeInDistance = true;
            }
        }

        if (windowsOverlapOrClose || (closeInDistance && timeDiff <= (effectiveDedupeMs * 2))) {
            const oldLevel = Math.min(prev.oldLevel ?? prev.litersSmooth ?? 0, cur.oldLevel ?? cur.litersSmooth ?? 0);
            const newLevel = Math.max(prev.newLevel ?? prev.litersSmooth ?? 0, cur.newLevel ?? cur.litersSmooth ?? 0);
            const addedLiters = Math.round(newLevel - oldLevel);
            const prevConf = parseFloat(prev.confidence) || 0.85;
            const curConf = parseFloat(cur.confidence) || 0.85;

            merged[merged.length - 1] = {
                ...prev,
                ...cur,
                startTimeMs: Math.min(prevStart, curStart),
                endTimeMs: Math.max(prevEnd, curEnd),
                time: Math.min(prev.time || 0, cur.time || 0),
                lat: Number.isFinite(cur.lat) ? cur.lat : prev.lat,
                lng: Number.isFinite(cur.lng) ? cur.lng : prev.lng,
                oldLevel: Math.round(oldLevel),
                newLevel: Math.round(newLevel),
                addedLiters: addedLiters,
                confidence: Math.round(Math.max(prevConf, curConf) * 100) / 100,
                durationMin: Math.max(1, Math.round((Math.max(prevEnd, curEnd) - Math.min(prevStart, curStart)) / 60000)),
                detectionMode: prev.detectionMode === cur.detectionMode ? prev.detectionMode : 'consolidated'
            };
        } else {
            merged.push(cur);
        }
    }
    return merged;
}

function calculateClusterSpreadMeters(points) {
    const safe = (Array.isArray(points) ? points : []).filter((point) => Number.isFinite(point && point.lat) && Number.isFinite(point && point.lng));
    if (safe.length < 2) return 0;
    let maxMeters = 0;
    for (let i = 0; i < safe.length; i += 1) {
        for (let j = i + 1; j < safe.length; j += 1) {
            const meters = haversineDistanceMeters(safe[i].lat, safe[i].lng, safe[j].lat, safe[j].lng);
            if (Number.isFinite(meters) && meters > maxMeters) maxMeters = meters;
        }
    }
    return maxMeters;
}

function detectRefillEventsLegacy(points, options = {}) {
    const minRefuelLiters = parseFloat(options.minRefuelLiters ?? 50) || 50;
    const maxParsed = parseFloat(options.maxRealisticRefillLiters);
    const maxRealisticRefillLiters = Number.isFinite(maxParsed) && maxParsed > 0 ? maxParsed : Number.POSITIVE_INFINITY;
    const stopSpeedThreshold = parseFloat(options.stopSpeedThreshold ?? 4) || 4;
    const dedupeMinutes = parseFloat(options.dedupeMinutes ?? 35) || 35;
    const dedupeMs = Math.max(10 * 60 * 1000, dedupeMinutes * 60 * 1000);
    const dedupeDistanceMeters = parseFloat(options.dedupeDistanceMeters ?? 400) || 400;
    const maxStationarySpreadMeters = Math.max(150, parseFloat(options.maxStationarySpreadMeters ?? 500) || 500);
    const sensorSmoothingWindow = Math.max(1, parseInt(options.sensorSmoothingWindow ?? 5, 10) || 5);
    const requireIgnOff = options.requireIgnOff === true || options.requireEngineOff === true;

    const prepared = smoothFuelSeriesPoints(points, sensorSmoothingWindow, maxRealisticRefillLiters);
    if (prepared.length < 2) return [];

    prepared.forEach((point) => {
        point.isStopLike = (point.speed <= stopSpeedThreshold) && (!requireIgnOff || point.ign !== 1);
    });

    const candidateEvents = [];

    const getSpatialDispersion = (pts) => {
        const valid = pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        if (valid.length < 2) return 0;
        let maxDist = 0;
        for (let a = 0; a < valid.length; a += 1) {
            for (let b = a + 1; b < valid.length; b += 1) {
                const d = haversineDistanceMeters(valid[a].lat, valid[a].lng, valid[b].lat, valid[b].lng);
                if (d > maxDist) maxDist = d;
            }
        }
        return maxDist;
    };

    const checkPersistence = (fromIdx, eventTime, minLevel) => {
        const horizonMs = 20 * 60 * 1000;
        const windowPoints = [];
        for (let k = fromIdx; k < prepared.length; k += 1) {
            if (prepared[k].time > (eventTime + horizonMs)) break;
            if (prepared[k].time > eventTime) {
                windowPoints.push(prepared[k]);
            }
        }
        if (windowPoints.length === 0) return false;
        const valid = windowPoints.map((p) => p.litersSmooth);
        const med = medianForNumbers(valid);
        return med >= (minLevel - 15);
    };

    // 1. Stationary / Stop Analysis (vehicle halted at station)
    let s = 0;
    while (s < prepared.length) {
        if (!prepared[s].isStopLike) {
            s += 1;
            continue;
        }

        let e = s;
        while (e + 1 < prepared.length && prepared[e + 1].isStopLike) {
            e += 1;
        }

        const segment = prepared.slice(s, e + 1);
        if (segment.length >= 2) {
            const earlyPoints = segment.slice(0, Math.min(4, Math.max(1, Math.floor(segment.length / 3))));
            const earlyLiters = earlyPoints.map((p) => p.litersSmooth);
            const baseline = Math.min(...earlyLiters);
            const baseIdx = earlyPoints.reduce((best, p, idx) => (p.litersSmooth <= earlyLiters[best] ? idx : best), 0);

            let maxLiters = -1;
            let peakIdxInSeg = -1;
            for (let k = baseIdx; k < segment.length; k += 1) {
                if (segment[k].litersSmooth > maxLiters) {
                    maxLiters = segment[k].litersSmooth;
                    peakIdxInSeg = k;
                }
            }

            if (peakIdxInSeg >= 0) {
                const latePoints = segment.slice(peakIdxInSeg, Math.min(segment.length, peakIdxInSeg + 5));
                const plateau = medianForNumbers(latePoints.map((p) => p.litersSmooth));
                const netRise = plateau - baseline;

                if (netRise >= minRefuelLiters && netRise <= maxRealisticRefillLiters) {
                    const startPt = segment[baseIdx];
                    const endPt = segment[peakIdxInSeg];
                    const dispersion = getSpatialDispersion(segment.slice(baseIdx, peakIdxInSeg + 1));
                    const globalEndIdx = s + peakIdxInSeg;
                    const isPersistent = checkPersistence(globalEndIdx + 1, endPt.time, plateau - (netRise * 0.25));

                    if (dispersion <= maxStationarySpreadMeters && isPersistent) {
                        candidateEvents.push({
                            index: endPt.index,
                            time: endPt.time,
                            startTimeMs: startPt.time,
                            endTimeMs: endPt.time,
                            lat: endPt.lat,
                            lng: endPt.lng,
                            addedLiters: Math.round(netRise),
                            oldLevel: Math.round(baseline),
                            newLevel: Math.round(plateau),
                            speed: endPt.speed,
                            ign: endPt.ign,
                            confidence: 0.96,
                            durationMin: Math.max(1, Math.round((endPt.time - startPt.time) / 60000)),
                            detectionMode: 'stationary-stop'
                        });
                    }
                }
            }
        }
        s = e + 1;
    }

    // 2. Sleep Gap / Ignition-Off Step Refill (tracker wakes up after station stop)
    const minSleepGapMs = Math.max(60000, (parseFloat(options.minOffMinutes ?? 2) || 2) * 60000);
    for (let i = 0; i < prepared.length - 1; i += 1) {
        const ptA = prepared[i];
        const ptB = prepared[i + 1];
        const deltaMs = ptB.time - ptA.time;
        if (deltaMs < minSleepGapMs) continue;
        const rise = ptB.litersSmooth - ptA.litersSmooth;

        if (rise >= minRefuelLiters && rise <= maxRealisticRefillLiters) {
            const cruisingLimit = Math.max(15, stopSpeedThreshold + 5);
            if (ptA.speed > cruisingLimit || ptB.speed > cruisingLimit) {
                continue;
            }
            const isStoppedA = ptA.speed <= (stopSpeedThreshold + 2) || ptA.ign === 0;
            const isStoppedB = ptB.speed <= (stopSpeedThreshold + 2);
            if (!isStoppedA && !isStoppedB) {
                continue;
            }
            const dist = (Number.isFinite(ptA.lat) && Number.isFinite(ptB.lat))
                ? haversineDistanceMeters(ptA.lat, ptA.lng, ptB.lat, ptB.lng)
                : 0;
            const isPersistent = checkPersistence(i + 1, ptB.time, ptB.litersSmooth - (rise * 0.25));

            if (dist <= maxStationarySpreadMeters && isPersistent) {
                candidateEvents.push({
                    index: ptB.index,
                    time: ptB.time,
                    startTimeMs: ptA.time,
                    endTimeMs: ptB.time,
                    lat: ptB.lat || ptA.lat,
                    lng: ptB.lng || ptA.lng,
                    addedLiters: Math.round(rise),
                    oldLevel: Math.round(ptA.litersSmooth),
                    newLevel: Math.round(ptB.litersSmooth),
                    speed: ptB.speed,
                    ign: ptB.ign,
                    confidence: 0.92,
                    durationMin: Math.max(1, Math.round(deltaMs / 60000)),
                    detectionMode: 'ignition-gap'
                });
            }
        }
    }

    // 3. Master Consolidation & Deduplication (35 min / 400m window)
    const consolidated = mergeRefillEvents(candidateEvents, dedupeMs, dedupeDistanceMeters);

    return consolidated.filter((evt) => {
        const added = parseFloat(evt.addedLiters);
        return Number.isFinite(added) && added >= minRefuelLiters && added <= maxRealisticRefillLiters;
    });
}


// ============================================================
// ⛽ Refuel engine selector
//   v4     = episode tracker (refuel-detector.js)
//   legacy = historical stop-segment detector
//   hybrid = union of both (DEFAULT) — v4 adds recall, legacy keeps proven hits
// Switch with SYSTEM_SETTINGS.refuelRules.engine = 'v4' | 'legacy' | 'hybrid'
// ============================================================
const { detectRefillsV4 } = require('./backend-fuel');

function detectRefillEventsFromSeries(points, options = {}) {
    const cfgEngine = SYSTEM_SETTINGS && SYSTEM_SETTINGS.refuelRules && SYSTEM_SETTINGS.refuelRules.engine;
    const engine = String(options.engine || cfgEngine || 'hybrid').toLowerCase();
    const minL = Math.max(50, parseFloat(options.minRefuelLiters ?? 50) || 50);
    const maxParsed = parseFloat(options.maxRealisticRefillLiters);
    const maxL = Number.isFinite(maxParsed) && maxParsed > 0 ? maxParsed : Number.POSITIVE_INFINITY;
    const opts = { ...options, minRefuelLiters: minL };
    opts.isStation = (lat, lng) => (Array.isArray(SYSTEM_SETTINGS && SYSTEM_SETTINGS.customLocations) ? SYSTEM_SETTINGS.customLocations : []).some((loc) => {
        const llat = parseFloat(loc.lat), llng = parseFloat(loc.lng);
        if (!Number.isFinite(llat) || !Number.isFinite(llng)) return false;
        return calculateDistance(lat, lng, llat, llng) <= (parseFloat(loc.radius) || 100);
    });

    let v4Events = [];
    let legacyEvents = [];
    if (engine !== 'legacy') {
        try { v4Events = detectRefillsV4(points, opts); } catch (e) { console.error('[Refuel v4] detector error:', e.message); }
    }
    if (engine === 'legacy' || engine === 'hybrid') {
        legacyEvents = detectRefillEventsLegacy(points, opts);
    }
    if (!legacyEvents.length) return v4Events;
    if (!v4Events.length) return legacyEvents;

    const dedupeMs = Math.max(10 * 60 * 1000, (parseFloat(opts.dedupeMinutes) || 35) * 60 * 1000);
    return mergeRefillEvents([...v4Events, ...legacyEvents], dedupeMs, parseFloat(opts.dedupeDistanceMeters) || 400)
        .filter((evt) => Number.isFinite(evt.addedLiters) && evt.addedLiters >= minL && evt.addedLiters <= maxL);
}

// ============================================================
// 🔧 Vidange helpers (server-side)
// ============================================================
function parseVidangeMilestones(milestonesRaw) {
  if (!milestonesRaw) return [];
  if (typeof milestonesRaw === 'string') {
    return milestonesRaw
      .split(',')
      .map(s => parseInt(String(s).trim(), 10))
      .filter(n => !isNaN(n))
      .sort((a, b) => a - b);
  }
  if (Array.isArray(milestonesRaw)) {
    return milestonesRaw
      .map(n => parseInt(n, 10))
      .filter(n => !isNaN(n))
      .sort((a, b) => a - b);
  }
  return [];
}

// 🔧 calculateVidangeStatus is canonically imported from ./config.js.
// Strictly holds overdue milestones (M_passed = S + k * R) without auto-advancing to subsequent rotations.

async function acknowledgeVidange(deviceId, truckName, odometerKm, date = null, note = '') {
    try {
        const id = String(deviceId);
        const odo = Math.round(Number(odometerKm) || 0);
        if (!id || odo <= 0) {
            console.warn(`[Vidange] acknowledgeVidange invalid params: deviceId=${deviceId}, odo=${odometerKm}`);
            return null;
        }

        if (!SYSTEM_SETTINGS.vidangeOverrides) SYSTEM_SETTINGS.vidangeOverrides = {};
        const confirmedAt = date ? new Date(date).toISOString() : new Date().toISOString();
        const resolvedTruckName = truckName || SYSTEM_SETTINGS.vidangeOverrides[id]?.truckName || id;

        SYSTEM_SETTINGS.vidangeOverrides[id] = {
            lastVidangeKm: odo,               // actual km at time of vidange (canonical rotation anchor)
            odometerAtConfirm: odo,           // kept for backward compat
            confirmedAt,
            truckName: resolvedTruckName,
            note: note || ''
        };
        // Keep uppercase compatibility alias synchronized
        SYSTEM_SETTINGS.VIDANGE_OVERRIDES = SYSTEM_SETTINGS.vidangeOverrides;

        await saveSettings();
        console.log(`[Vidange] Acknowledged ${resolvedTruckName} (${id}) @ ${odo} km`);

        // Recompute current vidangeStatus for this truck
        let liveOdo = odo;
        try {
            const dbTruck = await Truck.findOne({ deviceId: id }).lean();
            if (dbTruck) {
                const modelName = dbTruck.model ? dbTruck.model.toUpperCase() : "";
                if ((modelName.includes('HOWO') || !dbTruck.params?.io192) && dbTruck.odometer) {
                    liveOdo = parseFloat(dbTruck.odometer) || 0;
                } else if (dbTruck.params?.io192) {
                    liveOdo = (parseInt(dbTruck.params.io192, 10) || 0) / 1000;
                } else if (dbTruck.odometer) {
                    liveOdo = parseFloat(dbTruck.odometer) || 0;
                }
            }
        } catch (findErr) {
            console.warn(`[Vidange] Error retrieving truck ${id} live odo:`, findErr.message);
        }
        liveOdo = Math.round(liveOdo > 0 ? liveOdo : odo);

        const ruleCfg = getTruckConfig(id);
        const truckCfg = (SYSTEM_SETTINGS.truckConfigs && SYSTEM_SETTINGS.truckConfigs[id]) || {};
        const cfg = {
            vidangeStartKm: truckCfg.vidangeStartKm ?? ruleCfg.vidangeStartKm ?? SYSTEM_SETTINGS.vidangeStartKm ?? 5000,
            vidangeRotationKm: truckCfg.vidangeRotationKm ?? ruleCfg.vidangeRotationKm ?? SYSTEM_SETTINGS.vidangeRotationKm ?? 25000,
            vidangeAlertKm: truckCfg.vidangeAlertKm ?? ruleCfg.vidangeAlertKm ?? SYSTEM_SETTINGS.vidangeAlertKm ?? 500,
            vidangeMilestones: truckCfg.vidangeMilestones ?? ruleCfg.vidangeMilestones ?? SYSTEM_SETTINGS.vidangeMilestones
        };

        const vidangeStatus = calculateVidangeStatus(liveOdo, cfg, odo);

        return {
            success: true,
            deviceId: id,
            truckName: resolvedTruckName,
            acknowledgedOdometer: odo,
            lastVidangeKm: odo,
            confirmedAt,
            vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
            vidangeStatus
        };
    } catch(e) {
        console.error('acknowledgeVidange error:', e.message);
        return null;
    }
}

// Canonical reconciliation: keeps Settings.vidangeOverrides[deviceId] 100% locked to
// the truck's highest non-cancelled Maintenance record matching /vidange/i with odometer > 0.
// Never leaves stale or orphan "Réf. Vidange" entries behind.
async function reconcileVidangeOverrideForDevice(deviceId, save = true) {
  try {
    const id = String(deviceId || '');
    if (!id) return null;
    if (!SYSTEM_SETTINGS.vidangeOverrides) SYSTEM_SETTINGS.vidangeOverrides = {};
    const best = await Maintenance.findOne({
      deviceId: id,
      type: /vidange/i,
      status: { $nin: ['annule', 'annulé', 'cancelled'] },
      odometer: { $gt: 0 }
    }).sort({ odometer: -1, date: -1 }).lean();

    if (best) {
      const odo = Math.round(Number(best.odometer));
      const dt = best.exitDate || best.date || new Date();
      SYSTEM_SETTINGS.vidangeOverrides[id] = {
        lastVidangeKm: odo,
        odometerAtConfirm: odo,
        confirmedAt: new Date(dt).toISOString(),
        truckName: best.truckName || SYSTEM_SETTINGS.vidangeOverrides[id]?.truckName || id,
        note: best.note || ''
      };
    } else {
      delete SYSTEM_SETTINGS.vidangeOverrides[id];
    }
    SYSTEM_SETTINGS.VIDANGE_OVERRIDES = SYSTEM_SETTINGS.vidangeOverrides;
    if (save) await saveSettings();
    return SYSTEM_SETTINGS.vidangeOverrides[id] || null;
  } catch (e) {
    console.warn('reconcileVidangeOverrideForDevice failed:', e.message);
    return null;
  }
}

async function reconcileAllVidangeOverrides(save = true) {
  try {
    await loadSettings();
    if (!SYSTEM_SETTINGS.vidangeOverrides) SYSTEM_SETTINGS.vidangeOverrides = {};
    const entries = await Maintenance.find({
      type: /vidange/i,
      status: { $nin: ['annule', 'annulé', 'cancelled'] },
      odometer: { $gt: 0 }
    }).sort({ odometer: -1, date: -1 }).lean();

    const bestByDevice = {};
    for (const v of entries) {
      if (!v.deviceId) continue;
      const key = String(v.deviceId);
      const odo = Math.round(Number(v.odometer) || 0);
      if (odo <= 0) continue;
      if (!bestByDevice[key] || odo > Math.round(Number(bestByDevice[key].odometer) || 0)) {
        bestByDevice[key] = v;
      }
    }

    const oldOv = SYSTEM_SETTINGS.vidangeOverrides || {};
    const nextOv = {};
    let removedOrphans = 0, updated = 0;

    for (const [id, v] of Object.entries(bestByDevice)) {
      const odo = Math.round(Number(v.odometer));
      const dt = v.exitDate || v.date || new Date();
      const prevKm = oldOv[id] ? Math.round(Number(oldOv[id].lastVidangeKm || oldOv[id].odometerAtConfirm || 0)) : 0;
      if (prevKm !== odo) updated++;
      nextOv[id] = {
        lastVidangeKm: odo,
        odometerAtConfirm: odo,
        confirmedAt: new Date(dt).toISOString(),
        truckName: v.truckName || oldOv[id]?.truckName || id,
        note: v.note || ''
      };
    }
    for (const id of Object.keys(oldOv)) {
      if (!nextOv[id]) removedOrphans++;
    }

    SYSTEM_SETTINGS.vidangeOverrides = nextOv;
    SYSTEM_SETTINGS.VIDANGE_OVERRIDES = nextOv;
    if (save && (removedOrphans > 0 || updated > 0 || Object.keys(oldOv).length !== Object.keys(nextOv).length)) {
      await saveSettings();
    }
    return { total: Object.keys(nextOv).length, updated, removedOrphans };
  } catch (e) {
    console.warn('reconcileAllVidangeOverrides failed:', e.message);
    return { total: 0, updated: 0, removedOrphans: 0 };
  }
}

async function revertVidangeAnchorIfSource(deviceId) {
  return reconcileVidangeOverrideForDevice(deviceId, true);
}

const fmt = (list) => {
  if (!list) return list;
  const isSingle = !Array.isArray(list);
  const arr = isSingle ? [list] : list;
  const formatted = arr.map(d => {
    if (!d) return d;
    const o = d.toObject ? d.toObject() : (typeof d === 'object' ? { ...d } : d);
    if (typeof o === 'object') {
      o.id = (o._id || o.id || '').toString();
      o._id = o.id; // Preserve _id so both .id and ._id are accessible everywhere
      if (o.lat !== undefined && o.lat !== null) o.lat = parseFloat(o.lat);
      if (o.lng !== undefined && o.lng !== null) o.lng = parseFloat(o.lng);
      if (o.locationAtMidnight) {
        if (o.locationAtMidnight.lat !== undefined && o.locationAtMidnight.lat !== null) o.locationAtMidnight.lat = parseFloat(o.locationAtMidnight.lat);
        if (o.locationAtMidnight.lng !== undefined && o.locationAtMidnight.lng !== null) o.locationAtMidnight.lng = parseFloat(o.locationAtMidnight.lng);
      }
    }
    return o;
  });
  return isSingle ? formatted[0] : formatted;
};

function toDateOrNull(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildTransportFingerprint({ truckName = '', start = null, end = null } = {}) {
  const normalizeTruck = String(truckName || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
  const minuteKey = (value) => {
    const ms = parseGpsDateTimeFlexible(value);
    if (!Number.isFinite(ms)) return '';
    return new Date(Math.round(ms / 60000) * 60000).toISOString().slice(0, 16);
  };
  return `${normalizeTruck}|${minuteKey(start)}|${minuteKey(end)}`;
}

function buildTransportIssueKey({ sourceFileName = '', sourceRow = '', truckName = '', start = '', end = '' } = {}) {
  return [sourceFileName, sourceRow, truckName, start, end].map((item) => String(item || '').trim()).join('|');
}

async function createOrUpdateTransportIssue(payload = {}) {
  const importIssueKey = buildTransportIssueKey(payload);
  const importFingerprint = payload.importFingerprint || buildTransportFingerprint({
    truckName: payload.truckName || payload.inputTruckName || '',
    start: payload.requestedStartAt || payload.startAt,
    end: payload.requestedEndAt || payload.endAt
  });

  const requestedStartAt = toDateOrNull(payload.requestedStartAt || payload.startAt);
  const requestedEndAt = toDateOrNull(payload.requestedEndAt || payload.endAt);
  const baseDoc = {
    truckName: payload.truckName || payload.inputTruckName || '',
    inputTruckName: payload.inputTruckName || payload.truckName || '',
    deviceId: payload.deviceId || '',
    startAt: requestedStartAt,
    endAt: requestedEndAt,
    requestedStartAt,
    requestedEndAt,
    startLocation: payload.startLocation || '',
    endLocation: payload.endLocation || '',
    note: payload.note || '',
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
    status: payload.status || 'issue',
    issueReason: payload.issueReason || 'Ligne non calculée',
    issueCategory: payload.issueCategory || 'import-error',
    issueDetails: payload.issueDetails || {},
    sourceType: payload.sourceType || 'import-exception',
    sourceFileName: payload.sourceFileName || '',
    sourceRow: Number(payload.sourceRow) || null,
    importFingerprint,
    importIssueKey,
    editedAt: new Date()
  };

  const selector = importIssueKey
    ? { importIssueKey }
    : (importFingerprint ? { importFingerprint, status: { $ne: 'ok' } } : null);

  if (!selector) return TransportReportEntry.create(baseDoc);
  return TransportReportEntry.findOneAndUpdate(
    selector,
    { $set: baseDoc, $setOnInsert: { createdAt: new Date() } },
    { upsert: true, new: true }
  );
}

// --- 5. SETTINGS LOAD/SAVE ---
async function loadSettings() {
  try {
    let doc = await Settings.findOne({ id: 'global' });
    if (!doc) doc = await Settings.create({ id: 'global', ...SYSTEM_SETTINGS });
    SYSTEM_SETTINGS = { ...SYSTEM_SETTINGS, ...doc.toObject() };
    await loadInitState(); // Check if system was previously initialized
  } catch (e) { console.error("Settings Load Error:", e.message); }
}


async function saveSettings() {
  try {
    await Settings.findOneAndUpdate({ id: 'global' }, SYSTEM_SETTINGS, { upsert: true });
  } catch (e) { console.error("Settings Save Error:", e.message); }
}


function parseGpsDateTimeFlexible(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value < 1e12 ? value * 1000 : value;
  let text = String(value || '').trim();
  if (!text) return NaN;
  try {
    while (text.includes('%')) {
      const decoded = decodeURIComponent(text);
      if (decoded === text) break;
      text = decoded;
    }
  } catch (_) {}
  text = text.replace(/\+/g, ' ').trim();
  if (!text) return NaN;
  if (/^\d{13}$/.test(text)) return parseInt(text, 10);
  if (/^\d{10}$/.test(text)) return parseInt(text, 10) * 1000;

  // YYYY-MM-DD or YYYY-MM-DD HH:mm(:ss)
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (match) {
    // The GPS API strings are in Algeria Local Time (UTC+1).
    // We treat the string parts as UTC, then subtract 1 hour (3,600,000 ms) 
    // to get the correct absolute UTC timestamp.
    const algMs = Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4] || 0),
      Number(match[5] || 0),
      Number(match[6] || 0)
    );
    return algMs - 3600000; // Convert Algeria time (UTC+1) back to pure UTC ms
  }

  // DD/MM/YYYY or DD/MM/YYYY HH:mm(:ss)
  match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (match) {
    const algMs = Date.UTC(
      Number(match[3]),
      Number(match[2]) - 1,
      Number(match[1]),
      Number(match[4] || 0),
      Number(match[5] || 0),
      Number(match[6] || 0)
    );
    return algMs - 3600000; // Convert Algeria time (UTC+1) back to pure UTC ms
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function formatGpsApiDateTime(value) {
  const ms = parseGpsDateTimeFlexible(value);
  if (!Number.isFinite(ms)) return '';
  // To send to GPS API, we must provide an Algeria Local Time (UTC+1) string.
  // Add 1 hour to the UTC timestamp, then extract the UTC parts.
  const d = new Date(ms + 3600000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function encodeGpsHistoryBoundary(value) {
  return formatGpsApiDateTime(value).replace(/ /g, '%20');
}

function extractHistoryParams(message) {
  if (Array.isArray(message)) {
    if (message[6] && typeof message[6] === 'object') return message[6];
    if (message[7] && typeof message[7] === 'object') return message[7];
    if (message[8] && typeof message[8] === 'object') return message[8];
    return {};
  }
  return (message && message.params && typeof message.params === 'object') ? message.params : {};
}

function extractOdometerKmFromParams(params = {}) {
  if (params.io192 !== undefined && params.io192 !== null && params.io192 !== '') {
    const meters = parseFloat(params.io192);
    if (Number.isFinite(meters)) return Math.round((meters / 1000) * 100) / 100;
  }

  const keys = ['odometer_km', 'mileage_km', 'odometer', 'mileage', 'distance', 'io210'];
  for (const key of keys) {
    if (params[key] === undefined || params[key] === null || params[key] === '') continue;
    const raw = parseFloat(params[key]);
    if (!Number.isFinite(raw)) continue;
    return raw > 1000000 ? Math.round((raw / 1000) * 100) / 100 : Math.round(raw * 100) / 100;
  }

  return null;
}

function normalizeGpsHistoryMessages(rawMessages, deviceId, truckConfig) {
  const rawList = Array.isArray(rawMessages)
    ? rawMessages
    : ((rawMessages && Array.isArray(rawMessages.messages)) ? rawMessages.messages : []);

  return rawList.map((message) => {
    const params = extractHistoryParams(message);
    const timeRaw = Array.isArray(message)
      ? (message[0] ?? message.timestamp ?? message.time)
      : (message.timestamp ?? message.time ?? message.t ?? message.dt ?? message.servertime);
    const time = parseGpsDateTimeFlexible(timeRaw);
    const lat = Array.isArray(message) ? parseFloat(message[1]) : parseFloat(message && message.lat);
    const lng = Array.isArray(message) ? parseFloat(message[2]) : parseFloat(message && message.lng);
    const speed = Array.isArray(message)
      ? (parseFloat((message[5] !== undefined ? message[5] : message[3] ?? params.io24 ?? params.io80) || params.io24 || params.io80 || 0) || 0)
      : (parseFloat((message && message.speed) ?? params.io24 ?? params.io80 ?? 0) || 0);
    const ign = Array.isArray(message)
      ? (parseInt(params.io1 ?? params.acc ?? params.io22 ?? params.io239 ?? params.io240 ?? message[4] ?? 0, 10) || 0)
      : (parseInt(params.io1 ?? params.acc ?? params.io22 ?? params.io239 ?? params.io240 ?? (message && message.ign) ?? 0, 10) || 0);
    const fuelData = calculateFuelMetricsFromParams(params || {}, truckConfig || getTruckConfig(deviceId));
    const odometerKm = extractOdometerKmFromParams(params);
    return {
      time,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      speed,
      ign,
      params,
      fuelLiters: Number.isFinite(fuelData.liters) ? fuelData.liters : 0,
      fuelPercent: Number.isFinite(fuelData.percent) ? fuelData.percent : 0,
      odometerKm,
      raw: message
    };
  }).filter((point) => Number.isFinite(point.time)).sort((a, b) => a.time - b.time);
}

async function fetchGpsHistoryWindow(deviceId, start, end, retries = 5) {
  const safeStart = encodeGpsHistoryBoundary(start);
  const safeEnd = encodeGpsHistoryBoundary(end);
  if (!safeStart || !safeEnd) throw new Error('Période invalide pour l\'historique GPS');

  const https = require('https');
  const agent = new https.Agent({ rejectUnauthorized: false });
  
  for (let attempt = 1; attempt <= retries; attempt++) {
    const key = getNextGpsKey();
    const url = getGpsUrl(`OBJECT_GET_MESSAGES,${deviceId},${safeStart},${safeEnd}`, key);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000); // 2 min timeout — Wialon API (alg.webgps.dz) is slow
    try {
      const response = await fetch(url, { agent, signal: controller.signal });
      clearTimeout(timeout);
      const text = await response.text();
      try {
        const json = JSON.parse(text);
        const pts = json.messages || json.data || json; 
        return pts;
      } catch (error) {
        if (attempt === retries) throw new Error(`Provider Error: ${text.substring(0, 100)}...`);
      }
    } catch (error) {
      clearTimeout(timeout);
      if (attempt === retries) throw error;
      await new Promise(r => setTimeout(r, 1000 * attempt)); // exponential backoff
    }
  }
}

function calculatePolylineDistanceKm(points = []) {
  const safe = (Array.isArray(points) ? points : []).filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  let totalKm = 0;
  for (let i = 1; i < safe.length; i += 1) {
    totalKm += calculateDistance(safe[i - 1].lat, safe[i - 1].lng, safe[i].lat, safe[i].lng) / 1000;
  }
  return Math.round(totalKm * 100) / 100;
}

function pickBoundaryHistoryPoint(points, targetMs, boundary = 'start') {
  const safe = Array.isArray(points) ? points : [];
  if (!safe.length || !Number.isFinite(targetMs)) return null;
  const before = safe.filter(point => point.time <= targetMs);
  const after = safe.filter(point => point.time >= targetMs);
  const beforePoint = before.length ? before[before.length - 1] : null;
  const afterPoint = after.length ? after[0] : null;

  let point = null;
  if (!beforePoint) point = afterPoint;
  else if (!afterPoint) point = beforePoint;
  else {
    const beforeGap = Math.abs(targetMs - beforePoint.time);
    const afterGap = Math.abs(afterPoint.time - targetMs);
    point = boundary === 'end'
      ? (beforeGap <= (afterGap + (5 * 60 * 1000)) ? beforePoint : afterPoint)
      : (afterGap <= (beforeGap + (5 * 60 * 1000)) ? afterPoint : beforePoint);
  }

  if (!point) return null;
  return {
    ...point,
    gapMinutes: Math.round((Math.abs((point.time || 0) - targetMs) / 60000) * 10) / 10
  };
}

function resolveLocationName(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'Position inconnue';
  const locations = Array.isArray(SYSTEM_SETTINGS.customLocations) ? SYSTEM_SETTINGS.customLocations : [];
  for (const loc of locations) {
    if (!Number.isFinite(parseFloat(loc.lat)) || !Number.isFinite(parseFloat(loc.lng))) continue;
    const dist = calculateDistance(lat, lng, parseFloat(loc.lat), parseFloat(loc.lng));
    if (dist <= (parseFloat(loc.radius) || 100)) return loc.name;
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}


function getRefuelSourcePriority(source = '') {
  const normalized = String(source || '').trim().toLowerCase();
  const priorities = {
    'manual': 100,
    'manual-entry': 100,
    'gps-history-nightly': 80,
    'gps-history-reconciled': 80,
    'gps-history-recovery': 75,
    'gps-history-rebuild': 70,
    'gps-history-verified': 65,
    'live-verified': 40,
    'live-replay': 30,
    'live-bot': 20,
    'legacy': 10
  };
  return priorities[normalized] || 10;
}

function isAutoRefuelSource(source = '') {
  const normalized = String(source || '').trim().toLowerCase();
  return !normalized || normalized === 'legacy' || normalized.startsWith('live-') || normalized.startsWith('gps-history-');
}

function getRefuelConfidenceValue(value) {
  const num = parseFloat(value);
  return Number.isFinite(num) ? num : 0;
}

function roundLevel(value) {
  const num = parseFloat(value);
  return Number.isFinite(num) ? Math.round(num) : null;
}

function areRefuelRecordsEquivalent(a, b, options = {}) {
  const timeA = parseGpsDateTimeFlexible(a && (a.time || a.timestamp));
  const timeB = parseGpsDateTimeFlexible(b && (b.time || b.timestamp));
  const timeToleranceMs = Math.max(5 * 60 * 1000, parseFloat(options.timeToleranceMs) || 0);
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && Math.abs(timeA - timeB) > timeToleranceMs) return false;

  const levelTolerance = Math.max(6, parseFloat(options.levelTolerance) || 10);
  const addedTolerance = Math.max(10, parseFloat(options.addedTolerance) || 20);

  const oldA = roundLevel(a && a.oldLevel);
  const newA = roundLevel(a && a.newLevel);
  const oldB = roundLevel(b && b.oldLevel);
  const newB = roundLevel(b && b.newLevel);
  const addedA = roundLevel(a && a.addedLiters);
  const addedB = roundLevel(b && b.addedLiters);

  let signals = 0;
  if (oldA !== null && oldB !== null && Math.abs(oldA - oldB) <= levelTolerance) signals += 1;
  if (newA !== null && newB !== null && Math.abs(newA - newB) <= levelTolerance) signals += 1;
  if (addedA !== null && addedB !== null && Math.abs(addedA - addedB) <= addedTolerance) signals += 1;
  if (newA !== null && oldB !== null && Math.abs(newA - oldB) <= levelTolerance) signals += 0.5;
  if (newB !== null && oldA !== null && Math.abs(newB - oldA) <= levelTolerance) signals += 0.5;
  return signals >= 2;
}

function choosePreferredRefuelRecord(records = []) {
  return (Array.isArray(records) ? records : []).filter(Boolean).sort((a, b) => {
    const priorityDiff = getRefuelSourcePriority(b.source) - getRefuelSourcePriority(a.source);
    if (priorityDiff !== 0) return priorityDiff;
    const confidenceDiff = getRefuelConfidenceValue(b && b.meta && b.meta.confidence) - getRefuelConfidenceValue(a && a.meta && a.meta.confidence);
    if (confidenceDiff !== 0) return confidenceDiff;
    const addedDiff = (parseFloat(b && b.addedLiters) || 0) - (parseFloat(a && a.addedLiters) || 0);
    if (addedDiff !== 0) return addedDiff;
    const timeA = parseGpsDateTimeFlexible(a && (a.timestamp || a.time)) || 0;
    const timeB = parseGpsDateTimeFlexible(b && (b.timestamp || b.time)) || 0;
    return timeB - timeA;
  })[0] || null;
}

async function dedupeRefuelsForWindow({ deviceId, startMs, endMs, dryRun = false } = {}) {
  if (!deviceId || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { scanned: 0, duplicateGroups: 0, deletedCount: 0, keptCount: 0, keptIds: [], deletedIds: [] };
  }

  const rules = getResolvedRefuelRules();
  const timeToleranceMs = Math.max((parseFloat(rules.dedupeMinutes) || 12) * 60 * 1000, 20 * 60 * 1000);
  const levelTolerance = Math.max(8, parseFloat(rules.dedupeLitersTolerance) || 12);
  const rows = await Refuel.find({
    deviceId: String(deviceId),
    timestamp: { $gte: new Date(startMs - timeToleranceMs), $lte: new Date(endMs + timeToleranceMs) }
  }).sort({ timestamp: 1 });

  const groups = [];
  for (const row of rows) {
    const current = row.toObject ? row.toObject() : row;
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && areRefuelRecordsEquivalent(lastGroup[lastGroup.length - 1], current, { timeToleranceMs, levelTolerance })) {
      lastGroup.push(current);
    } else {
      groups.push([current]);
    }
  }

  let duplicateGroups = 0;
  const deleteIds = [];
  const keepIds = [];
  for (const group of groups) {
    if (group.length <= 1) {
      if (group[0] && group[0]._id) keepIds.push(String(group[0]._id));
      continue;
    }
    duplicateGroups += 1;
    const winner = choosePreferredRefuelRecord(group);
    if (winner && winner._id) keepIds.push(String(winner._id));
    for (const item of group) {
      if (!winner || String(item._id) !== String(winner._id)) deleteIds.push(String(item._id));
    }
  }

  if (!dryRun && deleteIds.length) {
    await Refuel.deleteMany({ _id: { $in: deleteIds } });
  }

  return {
    scanned: rows.length,
    duplicateGroups,
    deletedCount: deleteIds.length,
    keptCount: keepIds.length,
    keptIds: keepIds,
    deletedIds: deleteIds
  };
}

async function deleteAutoRefuelsForWindow({ deviceId, startMs, endMs } = {}) {
  if (!deviceId || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  const cleanup = await Refuel.deleteMany({
    deviceId: String(deviceId),
    timestamp: { $gte: new Date(startMs), $lte: new Date(endMs) },
    source: { $in: ['live-bot', 'live-replay', 'live-verified', 'gps-history-rebuild', 'gps-history-verified', 'gps-history-reconciled', 'gps-history-nightly', 'gps-history-recovery'] }
  });
  return cleanup.deletedCount || 0;
}

async function deleteLowVolumeAutoRefuelsForWindow({ deviceId, startMs, endMs, minLiters } = {}) {
  if (!deviceId || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  const cleanup = await Refuel.deleteMany({
    deviceId: String(deviceId),
    timestamp: { $gte: new Date(startMs), $lte: new Date(endMs) },
    addedLiters: { $lt: Math.max(50, parseFloat(minLiters) || 50) },
    source: { $in: ['live-bot', 'live-replay', 'live-verified', 'gps-history-rebuild', 'gps-history-verified', 'gps-history-reconciled', 'gps-history-nightly', 'gps-history-recovery'] }
  });
  return cleanup.deletedCount || 0;
}

async function reconcileRefuelsForWindow({ deviceId, truckName, startMs, endMs, persist = true, purgeExistingAuto = true, source = 'gps-history-reconciled' } = {}) {
  if (!deviceId || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new Error('Période invalide pour la réconciliation carburant');

  const rules = getResolvedRefuelRules();
  let deletedCount = 0;
  if (purgeExistingAuto) {
    deletedCount += await deleteAutoRefuelsForWindow({ deviceId, startMs, endMs });
  }
  deletedCount += await deleteLowVolumeAutoRefuelsForWindow({ deviceId, startMs, endMs, minLiters: rules.minRefuelLiters });

  const scan = await scanRefillsFromHistoryWindow({
    deviceId: String(deviceId),
    truckName: truckName || String(deviceId),
    start: startMs,
    end: endMs,
    persist,
    source
  });
  const dedupe = await dedupeRefuelsForWindow({ deviceId: String(deviceId), startMs, endMs, dryRun: !persist });
  return {
    ...scan,
    deletedCount,
    dedupe
  };
}

async function runNightlyRefuelReconciliation(force = false) {
  if (REFUEL_RECONCILE_STATE.running) return REFUEL_RECONCILE_STATE.lastSummary || { skipped: true, reason: 'running' };

  const localNow = new Date(Date.now() + 60 * 60 * 1000);
  const localHour = localNow.getUTCHours();
  // ⚡ BANDWIDTH FIX: Only reconcile yesterday + today (was 13 days!)
  // 13 days × all trucks × 36h of GPS history = massive bandwidth consumption
  const targetDates = [];
  for (let daysAgo = 0; daysAgo <= 1; daysAgo += 1) {
    const d = new Date(localNow);
    d.setUTCDate(d.getUTCDate() - daysAgo);
    targetDates.push(d.toISOString().slice(0, 10));
  }
  const dailyKey = targetDates.join(',');

  if (!force && localHour < 23) {
    return { skipped: true, reason: 'too-early', hour: localHour, targetDates };
  }
  if (!force && REFUEL_RECONCILE_STATE.lastRunYmd === dailyKey) {
    return REFUEL_RECONCILE_STATE.lastSummary || { skipped: true, reason: 'already-ran', targetDates };
  }

  REFUEL_RECONCILE_STATE.running = true;
  try {
    const trucks = await Truck.find({}, 'deviceId truckName').sort({ truckName: 1 });
    const summary = { targetDates, truckCount: trucks.length, windows: [], totalDeleted: 0, totalCreated: 0, totalDuplicatesDeleted: 0, totalErrors: 0 };

    for (const ymd of targetDates) {
      const windowStartMs = parseGpsDateTimeFlexible(`${ymd} 00:00:00`);
      const windowEndMs = parseGpsDateTimeFlexible(`${ymd} 23:59:59`);
      const windowSummary = { ymd, trucks: 0, deleted: 0, created: 0, duplicatesDeleted: 0, errors: [] };

      for (const truck of trucks) {
        if (!truck || !truck.deviceId) continue;
        try {
          const result = await reconcileRefuelsForWindow({
            deviceId: String(truck.deviceId),
            truckName: truck.truckName || String(truck.deviceId),
            startMs: windowStartMs,
            endMs: windowEndMs,
            persist: true,
            purgeExistingAuto: true,
            source: 'gps-history-nightly'
          });
          windowSummary.trucks += 1;
          windowSummary.deleted += result.deletedCount || 0;
          windowSummary.created += result.createdCount || 0;
          windowSummary.duplicatesDeleted += (result.dedupe && result.dedupe.deletedCount) || 0;
        } catch (error) {
          windowSummary.errors.push({ deviceId: String(truck.deviceId), truckName: truck.truckName || String(truck.deviceId), error: error.message });
        }
      }

      summary.totalDeleted += windowSummary.deleted;
      summary.totalCreated += windowSummary.created;
      summary.totalDuplicatesDeleted += windowSummary.duplicatesDeleted;
      summary.totalErrors += windowSummary.errors.length;
      summary.windows.push(windowSummary);
    }

    REFUEL_RECONCILE_STATE.lastRunYmd = dailyKey;
    REFUEL_RECONCILE_STATE.lastSummary = { success: true, ...summary, finishedAt: new Date().toISOString() };
    console.log(`⛽ Nightly refuel reconcile done: +${summary.totalCreated} created, ${summary.totalDeleted} auto-rows reset, ${summary.totalDuplicatesDeleted} duplicates removed.`);
    return REFUEL_RECONCILE_STATE.lastSummary;
  } finally {
    REFUEL_RECONCILE_STATE.running = false;
  }
}


// ============================================================
// 🛡️ SELF-HEALING ENGINE — Auto-recovery from GPS data gaps
// ============================================================
let RECOVERY_STATE = { running: false, lastRecoveryAt: null, lastError: null, recoveredCount: 0 };

async function recordMissedWindow(startMs, endMs, reason = 'bot-failure') {
  try {
    if ((endMs - startMs) < 3 * 60 * 1000) return;
    const overlap = await MissedWindow.findOne({ startMs: { $lte: endMs }, endMs: { $gte: startMs }, recoveredAt: null });
    if (!overlap) {
      await MissedWindow.create({ startMs, endMs, reason });
      console.log(`\uD83D\uDD73\uFE0F Missed window recorded: ${new Date(startMs).toISOString()} \u2192 ${new Date(endMs).toISOString()} [${reason}]`);
    }
  } catch (e) { console.error('recordMissedWindow error:', e.message); }
}

async function recoverMissedWindows({ maxWindows = 3, delayBetweenMs = 8000 } = {}) {
  if (RECOVERY_STATE.running) return { skipped: true, reason: 'already-running' };
  RECOVERY_STATE.running = true;
  const results = [];
  try {
    const pending = await MissedWindow.find({ recoveredAt: null }).sort({ startMs: 1 }).limit(maxWindows).lean();
    if (!pending.length) return { recovered: 0, message: 'No missed windows pending' };

    console.log(`\uD83D\uDD04 Self-Healing: processing ${pending.length} missed window(s)...`);
    const trucks = await Truck.find({}, 'deviceId truckName').sort({ truckName: 1 }).lean();
    if (!trucks.length) return { recovered: 0, message: 'No trucks in DB' };

    for (const win of pending) {
      const winResult = { id: win._id, start: new Date(win.startMs).toISOString(), end: new Date(win.endMs).toISOString(), reason: win.reason, totalCreated: 0, totalSkipped: 0, errors: [] };
      for (const truck of trucks) {
        try {
          // \u2705 SAFE: purgeExistingAuto only removes GPS-auto-detected refuels.
          // source='manual' / source='manual-entry' refuels are NEVER touched.
          // Maintenance entries with isAuto=false are NEVER touched (different collection).
          const result = await reconcileRefuelsForWindow({
            deviceId: String(truck.deviceId),
            truckName: truck.truckName || String(truck.deviceId),
            startMs: win.startMs, endMs: win.endMs,
            persist: true, purgeExistingAuto: true, source: 'gps-history-recovery'
          });
          winResult.totalCreated += result.createdCount || 0;
          winResult.totalSkipped += result.skippedCount || 0;
        } catch (e) {
          winResult.errors.push({ truck: truck.truckName, error: e.message });
          console.error(`  \u26A0\uFE0F Recovery error ${truck.truckName}:`, e.message);
        }
      }
      await MissedWindow.findByIdAndUpdate(win._id, { recoveredAt: new Date(), truckCount: trucks.length });
      RECOVERY_STATE.recoveredCount++;
      RECOVERY_STATE.lastRecoveryAt = new Date().toISOString();
      console.log(`\u2705 Recovered window ${new Date(win.startMs).toISOString().slice(0,10)}: +${winResult.totalCreated} refuels`);
      results.push(winResult);
      if (pending.length > 1 && delayBetweenMs > 0) await new Promise(r => setTimeout(r, delayBetweenMs));
    }
    return { recovered: results.length, results };
  } catch (e) {
    RECOVERY_STATE.lastError = e.message;
    console.error('recoverMissedWindows fatal:', e.message);
    return { error: e.message };
  } finally {
    RECOVERY_STATE.running = false;
  }
}

async function runStartupBackfill(daysBack = 3) {
  try {
    console.log(`\uD83D\uDE80 Startup Backfill: scanning last ${daysBack} days for missing data...`);
    const now = Date.now();
    const startMs = now - (daysBack * 24 * 60 * 60 * 1000);
    const existing = await MissedWindow.findOne({ startMs: { $gte: startMs - 60 * 60 * 1000 }, reason: 'startup-gap', recoveredAt: null });
    if (!existing) {
      await MissedWindow.create({ startMs, endMs: now, reason: 'startup-gap' });
      console.log(`\uD83D\uDCCB Startup backfill window queued (last ${daysBack} days)`);
    }
    // Process with 15s delay between trucks to be bandwidth-friendly
    const result = await recoverMissedWindows({ maxWindows: 2, delayBetweenMs: 15000 });
    console.log(`\u2705 Startup Backfill done:`, JSON.stringify({ recovered: result.recovered, error: result.error }));
    return result;
  } catch (e) {
    console.error('runStartupBackfill error:', e.message);
    return { error: e.message };
  }
}

async function persistDetectedRefills(deviceId, truckName, refillEvents = [], persist = true, options = {}) {
  const created = [];
  const skipped = [];
  const updated = [];
  const rules = getResolvedRefuelRules();
  const dedupeMs = Math.max(0, (parseFloat(rules.dedupeMinutes) || 8) * 60 * 1000);
  const levelTolerance = parseFloat(rules.dedupeLitersTolerance ?? 10) || 10;
  const source = options.source || 'gps-history-verified';

  for (const event of (Array.isArray(refillEvents) ? refillEvents : [])) {
    const timeMs = parseGpsDateTimeFlexible(event.time);
    if (!Number.isFinite(timeMs)) continue;

    const lat = Number.isFinite(parseFloat(event.lat)) ? parseFloat(event.lat) : null;
    const lng = Number.isFinite(parseFloat(event.lng)) ? parseFloat(event.lng) : null;
    const locationRaw = resolveLocationName(lat, lng);
    const isInternal = (Array.isArray(SYSTEM_SETTINGS.customLocations) ? SYSTEM_SETTINGS.customLocations : []).some((loc) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
      if (!Number.isFinite(parseFloat(loc.lat)) || !Number.isFinite(parseFloat(loc.lng))) return false;
      return calculateDistance(lat, lng, parseFloat(loc.lat), parseFloat(loc.lng)) <= (parseFloat(loc.radius) || 100);
    });

    if (Math.round(event.addedLiters || 0) < Math.max(50, parseFloat(rules.minRefuelLiters) || 50)) {
      continue;
    }

    const candidate = {
      deviceId,
      truckName,
      addedLiters: Math.round(event.addedLiters || 0),
      oldLevel: Math.round(event.oldLevel || 0),
      newLevel: Math.round(event.newLevel || 0),
      timestamp: new Date(timeMs),
      locationRaw,
      isInternal,
      lat,
      lng,
      source,
      meta: {
        detectionMode: event.detectionMode || 'history',
        confidence: parseFloat(event.confidence) || null,
        version: 3,
        reconciledAt: new Date().toISOString()
      }
    };

    const consolidateMs = Math.max(dedupeMs, 45 * 60 * 1000);
    const nearby = await Refuel.find({
      deviceId,
      timestamp: {
        $gte: new Date(timeMs - consolidateMs),
        $lte: new Date(timeMs + consolidateMs)
      }
    }).sort({ timestamp: -1 });

    // 1. Exact/near equivalent duplicate OR same-session auto refill within 45 min & 600m
    const duplicate = nearby.find((row) => {
      if (row.source === 'manual' || row.isAuto === false) return false;
      if (areRefuelRecordsEquivalent(row, candidate, {
        timeToleranceMs: consolidateMs,
        levelTolerance,
        addedTolerance: Math.max(15, levelTolerance * 1.5)
      })) return true;
      // Same pump session growing over multiple bot ticks -> ALWAYS merge instead of creating duplicates!
      const rowTs = row.timestamp ? row.timestamp.getTime() : 0;
      const dt = Math.abs(rowTs - timeMs);
      const sameSpot = !Number.isFinite(lat) || !Number.isFinite(row.lat) ||
        calculateDistance(lat, lng, parseFloat(row.lat), parseFloat(row.lng)) <= 600;
      return dt <= consolidateMs && sameSpot;
    });

    if (duplicate) {
      if (!persist) {
        skipped.push(duplicate.toObject ? duplicate.toObject() : duplicate);
        continue;
      }
      const prevOld = Number.isFinite(parseFloat(duplicate.oldLevel)) && parseFloat(duplicate.oldLevel) > 0
        ? parseFloat(duplicate.oldLevel) : candidate.oldLevel;
      const prevNew = Number.isFinite(parseFloat(duplicate.newLevel)) ? parseFloat(duplicate.newLevel) : candidate.newLevel;
      const mergedOld = Math.round(Math.min(prevOld, candidate.oldLevel || prevOld));
      const mergedNew = Math.round(Math.max(prevNew, candidate.newLevel || prevNew));
      const mergedAdded = Math.round(Math.max(
        parseFloat(duplicate.addedLiters) || 0,
        candidate.addedLiters || 0,
        mergedNew - mergedOld
      ));
      const existingPriority = getRefuelSourcePriority(duplicate.source);
      const incomingPriority = getRefuelSourcePriority(candidate.source);
      const existingConfidence = getRefuelConfidenceValue(duplicate.meta && duplicate.meta.confidence);
      const incomingConfidence = getRefuelConfidenceValue(candidate.meta && candidate.meta.confidence);
      const grewSession = mergedAdded > (parseFloat(duplicate.addedLiters) || 0) + 4 || mergedNew > prevNew + 4;
      const shouldUpgrade = grewSession || incomingPriority > existingPriority || (incomingPriority === existingPriority && incomingConfidence > existingConfidence);

      if (shouldUpgrade) {
        const mergedDoc = {
          ...candidate,
          oldLevel: mergedOld,
          newLevel: mergedNew,
          addedLiters: mergedAdded,
          source: incomingPriority >= existingPriority ? candidate.source : duplicate.source,
          meta: {
            ...(duplicate.meta || {}),
            ...(candidate.meta || {}),
            confidence: Math.max(existingConfidence || 0, incomingConfidence || 0) || candidate.meta.confidence,
            consolidated: true
          }
        };
        await Refuel.findByIdAndUpdate(duplicate._id, { $set: mergedDoc });
        updated.push({ ...(duplicate.toObject ? duplicate.toObject() : duplicate), ...mergedDoc, _id: duplicate._id });
      } else {
        skipped.push(duplicate.toObject ? duplicate.toObject() : duplicate);
      }
      continue;
    }

    if (!persist) {
      created.push(candidate);
      continue;
    }

    const doc = await Refuel.create(candidate);
    created.push(doc.toObject ? doc.toObject() : doc);
  }

  return { created, skipped, updated };
}

async function scanRefillsFromHistoryWindow({ deviceId, truckName, start, end, persist = true, source = 'gps-history-verified' }) {
  const config = getTruckConfig(deviceId);
  const requestedStartMs = parseGpsDateTimeFlexible(start);
  const requestedEndMs = parseGpsDateTimeFlexible(end);
  // ⚡ BANDWIDTH FIX: Reduced buffer from ±6h to ±1h
  // Old: 6h buffer on each side = 36h of data fetched per day-window per truck
  // New: 1h buffer = 26h fetched — covers overlap without wasting 10h extra per truck
  const scanBufferMs = 1 * 60 * 60 * 1000;
  const rawMessages = await fetchGpsHistoryWindow(deviceId, requestedStartMs - scanBufferMs, requestedEndMs + scanBufferMs);
  const points = normalizeGpsHistoryMessages(rawMessages, deviceId, config);
  const effectiveCapacity = getConfiguredFuelEffectiveCapacity(config) || config.fuelTankCapacity || 600;
  const baseRules = getResolvedRefuelRules();
  const rules = getResolvedRefuelRules({
    minRefuelLiters: Math.max(50, parseFloat(baseRules.minRefuelLiters) || 50),
    maxRealisticRefillLiters: Math.max(Math.round((effectiveCapacity || 600) + 50), parseFloat(baseRules.maxRealisticRefillLiters) || 0)
  });
  const refillEvents = detectRefillEventsFromSeries(points.map((point) => ({
    time: point.time,
    liters: point.fuelLiters,
    speed: point.speed,
    ign: point.ign,
    lat: point.lat,
    lng: point.lng
  })), rules).filter((event) => event.time >= requestedStartMs && event.time <= requestedEndMs);

  const persisted = await persistDetectedRefills(deviceId, truckName, refillEvents, persist, { source });

  return {
    points,
    refills: refillEvents,
    createdCount: persisted.created.length,
    skippedCount: persisted.skipped.length,
    updatedCount: persisted.updated.length,
    created: persisted.created
  };
}

async function calculateTransportWindowStats({ deviceId, truckName, start, end, persist = false, note = '' }) {
  const requestedStartMs = parseGpsDateTimeFlexible(start);
  const requestedEndMs = parseGpsDateTimeFlexible(end);
  if (!Number.isFinite(requestedStartMs) || !Number.isFinite(requestedEndMs) || requestedEndMs <= requestedStartMs) {
    throw new Error('Période invalide');
  }

  const bufferMs = 60 * 60 * 1000;
  const config = getTruckConfig(deviceId);
  const rawMessages = await fetchGpsHistoryWindow(deviceId, requestedStartMs - bufferMs, requestedEndMs + bufferMs);
  const points = normalizeGpsHistoryMessages(rawMessages, deviceId, config);
  if (points.length < 2) throw new Error('Historique insuffisant pour cette période');

  const startPoint = pickBoundaryHistoryPoint(points, requestedStartMs, 'start');
  const endPoint = pickBoundaryHistoryPoint(points, requestedEndMs, 'end');
  if (!startPoint || !endPoint) throw new Error('Impossible de déterminer les points A et B');
  if ((endPoint.time || 0) <= (startPoint.time || 0)) throw new Error('Les points GPS trouvés sont incohérents');

  const windowPoints = points.filter(point => point.time >= (startPoint.time || requestedStartMs) && point.time <= (endPoint.time || requestedEndMs));
  const effectiveCapacity = getConfiguredFuelEffectiveCapacity(config) || config.fuelTankCapacity || 600;
  const baseRules = getResolvedRefuelRules();
  const rules = getResolvedRefuelRules({
    minRefuelLiters: Math.max(50, parseFloat(baseRules.minRefuelLiters) || 50),
    maxRealisticRefillLiters: Math.max(Math.round((effectiveCapacity || 600) + 50), parseFloat(baseRules.maxRealisticRefillLiters) || 0)
  });
  const refillEventsAll = detectRefillEventsFromSeries(windowPoints.map((point) => ({
    time: point.time,
    liters: point.fuelLiters,
    speed: point.speed,
    ign: point.ign,
    lat: point.lat,
    lng: point.lng
  })), rules);
  const refillEvents = refillEventsAll.filter((event) => event.time >= requestedStartMs && event.time <= requestedEndMs);

  const smoothedWindow = smoothFuelSeriesPoints(windowPoints.map((point) => ({
    time: point.time,
    liters: point.fuelLiters,
    speed: point.speed,
    ign: point.ign,
    lat: point.lat,
    lng: point.lng
  })), 5, (effectiveCapacity || 600) + 50);

  const fuelStart = smoothedWindow.length > 0
    ? (smoothedWindow[0].litersSmooth ?? smoothedWindow[0].liters)
    : Math.round((parseFloat(startPoint.fuelLiters) || 0) * 100) / 100;
  const fuelEnd = smoothedWindow.length > 0
    ? (smoothedWindow[smoothedWindow.length - 1].litersSmooth ?? smoothedWindow[smoothedWindow.length - 1].liters)
    : Math.round((parseFloat(endPoint.fuelLiters) || 0) * 100) / 100;
  const fuelAddedDuringTrip = Math.round(refillEvents.reduce((sum, event) => sum + (parseFloat(event.addedLiters) || 0), 0) * 100) / 100;
  const fuelConsumedRaw = Math.max(0, Math.round((fuelStart - fuelEnd) * 100) / 100);
  const fuelConsumedTotal = Math.max(0, Math.round((fuelStart + fuelAddedDuringTrip - fuelEnd) * 100) / 100);

  const gpsDistanceKm = calculatePolylineDistanceKm(windowPoints);
  const startOdo = Number.isFinite(parseFloat(startPoint.odometerKm)) ? parseFloat(startPoint.odometerKm) : null;
  const endOdo = Number.isFinite(parseFloat(endPoint.odometerKm)) ? parseFloat(endPoint.odometerKm) : null;
  let kmTotal = gpsDistanceKm;
  let distanceSource = 'gps-distance';
  if (Number.isFinite(startOdo) && Number.isFinite(endOdo) && endOdo >= startOdo && (endOdo - startOdo) <= 5000) {
    kmTotal = Math.round((endOdo - startOdo) * 100) / 100;
    distanceSource = 'odometer';
  }

  const warnings = [];
  if ((startPoint.gapMinutes || 0) > 20) warnings.push(`Point A éloigné de ${startPoint.gapMinutes} min`);
  if ((endPoint.gapMinutes || 0) > 20) warnings.push(`Point B éloigné de ${endPoint.gapMinutes} min`);
  if (distanceSource !== 'odometer') warnings.push('Kilométrage calculé par trace GPS (odomètre indisponible)');
  if (!fuelStart && !fuelEnd) warnings.push('Capteur carburant absent ou non lu sur cette période');
  const lowConfidenceRefills = refillEvents.filter((event) => Number.isFinite(parseFloat(event.confidence)) && parseFloat(event.confidence) < 0.8);
  if (lowConfidenceRefills.length) warnings.push(`${lowConfidenceRefills.length} plein(s) détecté(s) sur signal bruité: vérifiez la carte`);
  if (refillEvents.some((event) => (event.detectionMode || '').includes('sparse'))) warnings.push("Historique GPS clairsemé autour d'au moins un plein");

  const summary = {
    truckName,
    deviceId,
    startAt: new Date(startPoint.time),
    endAt: new Date(endPoint.time),
    requestedStartAt: new Date(requestedStartMs),
    requestedEndAt: new Date(requestedEndMs),
    actualStartAt: new Date(startPoint.time),
    actualEndAt: new Date(endPoint.time),
    kmStart: startOdo,
    kmEnd: endOdo,
    kmTotal,
    gpsDistanceKm,
    distanceSource,
    fuelStart,
    fuelEnd,
    fuelAddedDuringTrip,
    fuelConsumedRaw,
    fuelConsumedTotal,
    refillCount: refillEvents.length,
    historyPoints: windowPoints.length,
    startLocation: resolveLocationName(startPoint.lat, startPoint.lng),
    endLocation: resolveLocationName(endPoint.lat, endPoint.lng),
    note,
    warnings,
    refills: refillEvents.map((event) => ({
      time: new Date(event.time),
      addedLiters: Math.round(event.addedLiters || 0),
      oldLevel: Math.round(event.oldLevel || 0),
      newLevel: Math.round(event.newLevel || 0),
      lat: event.lat,
      lng: event.lng,
      detectionMode: event.detectionMode || 'history',
      confidence: Number.isFinite(parseFloat(event.confidence)) ? Math.round(parseFloat(event.confidence) * 100) / 100 : null,
      locationRaw: resolveLocationName(event.lat, event.lng)
    }))
  };

  if (persist && refillEvents.length) {
    await persistDetectedRefills(deviceId, truckName, refillEvents, true);
  }

  return summary;
}

// ============================================================
// 🔧 FIX #1: VIDANGE AUTO-DETECTION AT MAINTENANCE LOCATIONS
// ============================================================
// Called each bot cycle per truck. Checks if truck is inside a
// maintenance-type zone ('maintenance' only) and has been there long enough to log.
// NOTE: 'douroub' zones are home base — they do NOT trigger maintenance logging.
async function runVidangeDetection(truck, dbTruck, config) {
  const deviceId = String(truck.id || truck.imei);
  const truckName = truck.name;
  const now = Date.now();

  // CORRECT: Only 'maintenance' zones trigger vidange/maintenance auto-detection
  // 'douroub' = your own home base = safe zone for découchage ONLY, unrelated to maintenance
  const maintLocations = (SYSTEM_SETTINGS.customLocations || []).filter(
    l => l.type === 'maintenance'
  );
  if (maintLocations.length === 0) return;

  let odometerKm = 0;
  const modelName = `${truck.model || ''} ${truckName || ''}`.toUpperCase();
  if ((modelName.includes('HOWO') || !truck.params?.io192) && truck.odometer) {
    odometerKm = parseFloat(truck.odometer) || 0;
  } else if (truck.params?.io192) {
    odometerKm = (parseInt(truck.params.io192, 10) || 0) / 1000;
  } else if (truck.odometer) {
    odometerKm = parseFloat(truck.odometer) || 0;
  }
  odometerKm = Math.round(odometerKm);
  // ✅ Apply vidange override (if user/auto already confirmed a vidange for the upcoming milestone)
  const _ovr = SYSTEM_SETTINGS.vidangeOverrides?.[String(deviceId)]; const skipUntilKm = _ovr?.lastVidangeKm || _ovr?.odometerAtConfirm || _ovr?.skipUntilKm || null;
  const vidangeStatus = calculateVidangeStatus(odometerKm, config, skipUntilKm);
  const minDurationMs = (SYSTEM_SETTINGS.maintenanceRules?.minDurationMinutes || 60) * 60000;

  // ✅ FIX: If we created an auto maintenance log, we MUST close it when the truck leaves the zone.
  // Otherwise it will stay "EN COURS" forever in the history.
  const closeOpenSessionIfAny = async (zoneName) => {
    if (!zoneName) return;
    try {
      let logId = dbTruck.logId;
      if (!logId) {
        // Backward-compatible: old DB rows may not have logId saved
        const openLog = await Maintenance.findOne({
          deviceId,
          location: zoneName,
          isAuto: true,
          $or: [{ exitDate: { $exists: false } }, { exitDate: null }]
        }).sort({ date: -1 });
        if (openLog) logId = openLog._id.toString();
      }

      if (logId) {
        await closeMaintenanceSession(logId, truckName, now);
      }
    } catch (e) {
      console.warn('closeOpenSessionIfAny failed:', e.message);
    }
  };

  // Check if truck is inside any zone
  let currentZone = null;
  for (const loc of maintLocations) {
    const dist = calculateDistance(parseFloat(truck.lat), parseFloat(truck.lng), loc.lat, loc.lng);
    if (dist <= (loc.radius || 500)) {
      currentZone = loc;
      break;
    }
  }

  if (currentZone) {
    // Truck is inside a maintenance zone
    if (!dbTruck.zone || dbTruck.zone !== currentZone.name) {
      // ENTRY: Just arrived - start timer
	      // If we were previously inside another maintenance zone, close that session first.
	      if (dbTruck.zone && dbTruck.zone !== currentZone.name) {
	        await closeOpenSessionIfAny(dbTruck.zone);
	      }
      await Truck.findOneAndUpdate({ deviceId }, {
        zone: currentZone.name,
        entryTime: now,
	        hasLogged: false,
	        logId: null
      });
      console.log(`📍 ${truckName} entered zone: ${currentZone.name}`);
    } else if (!dbTruck.hasLogged && dbTruck.entryTime && (now - dbTruck.entryTime) >= minDurationMs) {
      // DURATION MET: Stayed long enough → in vidange period = Vidange, otherwise 95% = Plaquettes de Frein
      let maintenanceType = 'Plaquettes de Frein';
      if (vidangeStatus.alert) {
        maintenanceType = 'Vidange';
      }

      // Anti-duplicate: don't log same type twice in 24h
      const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000);
      const recentLog = await Maintenance.findOne({
        deviceId,
        type: maintenanceType,
        date: { $gte: oneDayAgo }
      });

      if (!recentLog) {
        const durationMins = Math.round((now - dbTruck.entryTime) / 60000);
	        const createdLog = await Maintenance.create({
          truckName, deviceId,
          type: maintenanceType,
          location: currentZone.name,
          odometer: odometerKm,
          date: new Date(dbTruck.entryTime),
          isAuto: true,
          note: `Auto-détecté: ${durationMins} min sur place (${currentZone.name})`
        });

        // ✅ Synchronize canonical vidange anchor from Maintenance DB
        if (/vidange/i.test(maintenanceType)) {
          await reconcileVidangeOverrideForDevice(deviceId);
        }

        // Save logId so we can close the session when the truck leaves
        await Truck.findOneAndUpdate({ deviceId }, { hasLogged: true, logId: createdLog._id.toString() });
        console.log(`🔧 AUTO ${maintenanceType}: ${truckName} at ${currentZone.name} (${durationMins}min, ${odometerKm}km)`);
        if (typeof emailAlerts !== 'undefined' && emailAlerts.notifyMaintAutoLogged) {
          emailAlerts.notifyMaintAutoLogged({
            deviceId, truckName, truck, dbTruck,
            zoneName: currentZone.name, maintType: maintenanceType,
            lat: parseFloat(truck.lat), lng: parseFloat(truck.lng), speed: parseFloat(truck.speed) || 0
          });
        }
      } else {
        // Mark as logged to stop repeat checks
	        await Truck.findOneAndUpdate({ deviceId }, { hasLogged: true, logId: null });
      }
    }
  } else {
    // Truck is OUTSIDE all zones - reset zone tracking
	  // Backward-compatible cleanup: if a previous bug left an auto session open, close it now.
	  try {
	    const strayOpen = await Maintenance.findOne({
	      deviceId,
	      isAuto: true,
	      $or: [{ exitDate: { $exists: false } }, { exitDate: null }]
	    }).sort({ date: -1 });
	    if (strayOpen && !strayOpen.exitDate) {
	      await closeMaintenanceSession(strayOpen._id.toString(), truckName, now);
	    }
	  } catch (e) {
	    console.warn('Stray maintenance cleanup failed:', e.message);
	  }

    if (dbTruck.zone) {
	    // Close any open auto session for the zone we just left
	    await closeOpenSessionIfAny(dbTruck.zone);
	    await Truck.findOneAndUpdate({ deviceId }, { zone: null, entryTime: null, hasLogged: false, logId: null });
	  } else if (dbTruck.logId) {
	    // No zone tracked anymore, but logId is still set (cleanup)
	    await Truck.findOneAndUpdate({ deviceId }, { zone: null, entryTime: null, hasLogged: false, logId: null });
    }
  }
}

// ============================================================
// 🔧 FIX #2: DÉCOUCHAGE LOGIC - Simplified + Correct Date Rule
// ============================================================
// Rules:
// - Runs during 00:00–06:30 Algeria time (window to catch all overnight stops)
// - Date assigned = PREVIOUS DAY (e.g., detection at 00:05 Jan 18 → logged as Jan 17)
// - A truck is découchage if: outside all Douroub zones AND engine is off/stopped
// - No more confirmée/non-confirmée — just simple recording
async function runDecouchageLogic(trucks) {
  const nowUTC = new Date();
  // Algeria = UTC+1
  const dzTime = new Date(nowUTC.getTime() + 3600000);
  const dzHour = dzTime.getUTCHours();

  // Only run between 00:00 and 06:30 Algeria time
  if (dzHour < 0 || dzHour >= 7) return;

  // The "logic date" = yesterday (the night we are reporting for)
  const logicDate = new Date(dzTime);
  logicDate.setDate(logicDate.getDate() - 1);
  const logicDateStr = logicDate.toISOString().split('T')[0];

  // Safe zones = all "douroub" type locations
  const safeZones = (SYSTEM_SETTINGS.customLocations || []).filter(l => l.type === 'douroub');

  for (const t of trucks) {
    if (!t.params || !t.lat || !t.lng) continue;
    const deviceId = String(t.id || t.imei);

    // Check if truck is at a safe zone
    let isSafe = false;
    let closestDist = Infinity;

    for (const zone of safeZones) {
      const dist = calculateDistance(parseFloat(t.lat), parseFloat(t.lng), zone.lat, zone.lng);
      if (dist <= (zone.radius || 500)) {
        isSafe = true;
        break;
      }
      if (dist < closestDist) closestDist = dist;
    }

    if (isSafe) continue; // Safe at site → not découchage

    // 🔧 FIX: Only record if engine is OFF (truly stopped overnight)
    const ign = parseInt(t.params?.io1 ?? t.params?.acc ?? 0);
    const spd = parseInt(t.speed) || 0;
    const isStopped = (ign === 0 && spd === 0);
    if (!isStopped) continue;

    // Avoid duplicate: one record per truck per date
    const existing = await Decouchage.findOne({ date: logicDateStr, deviceId });
    if (existing) continue;

    // Find location name (if near any known zone)
    let locationName = null;
    for (const loc of (SYSTEM_SETTINGS.customLocations || [])) {
      const dist = calculateDistance(parseFloat(t.lat), parseFloat(t.lng), loc.lat, loc.lng);
      if (dist <= (loc.radius || 500)) {
        locationName = loc.name;
        break;
      }
    }

    const finalDist = safeZones.length > 0 ? Math.round(closestDist) : 0;

    await Decouchage.create({
      date: logicDateStr,
      snapshotTime: nowUTC,
      deviceId,
      truckName: t.name,
      locationAtMidnight: { lat: parseFloat(t.lat), lng: parseFloat(t.lng) },
      locationName: locationName || `Hors Site (${parseFloat(t.lat).toFixed(4)}, ${parseFloat(t.lng).toFixed(4)})`,
      distanceFromSite: finalDist,
      isClosed: true
    });

    console.log(`🌙 Découchage [${logicDateStr}]: ${t.name} → ${locationName || 'position inconnue'}`);
  }
}

// ============================================================
// 🔧 FIX #3: MAIN BOT — Corrected Refuel Detection Engine
// ============================================================
async function runFleetBot() {
  await loadSettings();

  let rawData = {};
  const botStartMs = Date.now();
  try {
    const gpsUrl = getGpsUrl('USER_GET_OBJECTS,*');
    const response = await fetch(gpsUrl);
    const json = await response.json();
    rawData = json.data || json;
    BOT_LAST_SUCCESS_MS = botStartMs; // ✅ Track successful fetch time
    if (rawData && (Array.isArray(rawData) ? rawData.length > 0 : Object.keys(rawData).length > 0)) {
      lastValidTrucksData = rawData;
    }
  } catch (e) {
    console.error("⚠️ Bot Fetch Error:", e.message);
    // 🛡️ Record missed window so self-healing can recover later
    if (BOT_LAST_SUCCESS_MS > 0) {
      recordMissedWindow(BOT_LAST_SUCCESS_MS, botStartMs, 'bot-fetch-failure').catch(() => {});
    }
    setTimeout(runFleetBot, 30000);
    return;
  }

  const now = Date.now();
  const truckArray = Array.isArray(rawData)
    ? rawData
    : Object.entries(rawData).map(([id, val]) => ({ ...val, id }));

  // Run night découchage logic
  await runDecouchageLogic(truckArray);

  for (const truck of truckArray) {
    const deviceId = String(truck.id || truck.imei);
    if (!truck.params || deviceId === "undefined") continue;

    const truckName = truck.name;
    const config = getTruckConfig(deviceId);

    // --- FUEL CALCULATION ---
    const fuelData = calculateFuelMetricsFromParams(truck.params || {}, config);
    const currentLiters = fuelData.liters || 0;
    const effectiveFuelCapacity = fuelData.effectiveCapacity || getConfiguredFuelEffectiveCapacity(config) || config.fuelTankCapacity || 600;

    // --- ENGINE + MOVEMENT STATE ---
    // io1 = ignition key, acc = accessory power
    const ignRaw = truck.params?.io1 ?? truck.params?.acc;
    const ignVal = parseInt(ignRaw, 10);
    const hasIgn = !isNaN(ignVal);
    const ignOn = hasIgn ? ignVal === 1 : false;
    const speed = parseInt(truck.speed, 10) || 0;
    const isMoving = speed > 1;

    // ★★★ CRITICAL FIX ★★★
    // When no ignition sensor (io1/acc) exists, fall back to SPEED-BASED detection.
    // Old code: engineIsOff = hasIgn ? (!ignOn && speed === 0) : false  ← ALWAYS false without io1!
    // New code: if no ignition sensor, treat speed === 0 as "engine off"
    const refuelRulesLocal = getResolvedRefuelRules({
      maxRealisticRefillLiters: Math.max(
        parseFloat((SYSTEM_SETTINGS.refuelRules || {}).maxRealisticRefillLiters) || 0,
        Math.round((effectiveFuelCapacity || 600) + 50)
      )
    });
    const STOP_SPEED = parseInt(refuelRulesLocal.stopSpeedThreshold, 10) || 4;
    const engineIsOff = hasIgn ? (!ignOn && speed === 0) : (speed < STOP_SPEED);
    const engineIsOn = !engineIsOff;

    const truckLat = parseFloat(truck.lat);
    const truckLng = parseFloat(truck.lng);

    let dbTruck = await Truck.findOne({ deviceId });

    if (!dbTruck) {
      const initialEngineState = {
        refuelAnchorLiters: currentLiters,
        lastAcceptedRefuelTime: 0,
        lastAcceptedRefuelLevel: currentLiters,
        fuelSamples: [{ time: now, liters: currentLiters, speed, ign: hasIgn ? ignVal : (speed < STOP_SPEED ? 0 : 1), lat: truckLat, lng: truckLng }]
      };

      await Truck.findOneAndUpdate({ deviceId }, {
        truckName, lastUpdate: now, lastFuelLiters: currentLiters,
        lastFuelPercent: fuelData.percent || 0,
        lat: truckLat, lng: truckLng, speed, params: truck.params,
        engineState: initialEngineState
      }, { upsert: true });
      continue;
    }

    const MIN_REFUEL_L = Math.max(50, parseFloat(refuelRulesLocal.minRefuelLiters) || 50);
    const DEDUPE_MS = (parseFloat(refuelRulesLocal.dedupeMinutes) || 8) * 60 * 1000;
    const DEDUPE_LEVEL_TOL = parseFloat(refuelRulesLocal.dedupeLitersTolerance ?? 10) || 10;
    const BASELINE_DROP_TOL = parseFloat(refuelRulesLocal.baselineDropToleranceLiters ?? 15) || 15;

    const engineStatePrev = (dbTruck.engineState && typeof dbTruck.engineState === 'object') ? dbTruck.engineState : {};
    let refuelAnchorLiters = Number.isFinite(parseFloat(engineStatePrev.refuelAnchorLiters))
      ? parseFloat(engineStatePrev.refuelAnchorLiters)
      : (Number.isFinite(parseFloat(dbTruck.lastFuelLiters)) ? parseFloat(dbTruck.lastFuelLiters) : currentLiters);
    let lastAcceptedRefuelTime = Number.isFinite(parseFloat(engineStatePrev.lastAcceptedRefuelTime))
      ? parseFloat(engineStatePrev.lastAcceptedRefuelTime)
      : 0;
    let lastAcceptedRefuelLevel = Number.isFinite(parseFloat(engineStatePrev.lastAcceptedRefuelLevel))
      ? parseFloat(engineStatePrev.lastAcceptedRefuelLevel)
      : refuelAnchorLiters;
    let fuelSamples = Array.isArray(engineStatePrev.fuelSamples) ? engineStatePrev.fuelSamples : [];

    if (!Number.isFinite(refuelAnchorLiters) || refuelAnchorLiters <= 0) refuelAnchorLiters = currentLiters;
    if (!Number.isFinite(lastAcceptedRefuelLevel) || lastAcceptedRefuelLevel <= 0) lastAcceptedRefuelLevel = refuelAnchorLiters;

    const normalizedSamples = fuelSamples
      .map((sample) => {
        const sampleTime = parseGpsDateTimeFlexible(sample && sample.time);
        const liters = parseFloat(sample && sample.liters);
        if (!Number.isFinite(sampleTime) || !Number.isFinite(liters)) return null;
        return {
          time: sampleTime,
          liters,
          speed: parseFloat(sample && sample.speed) || 0,
          ign: parseInt(sample && (sample.ign ?? 0), 10) || 0,
          lat: Number.isFinite(parseFloat(sample && sample.lat)) ? parseFloat(sample.lat) : truckLat,
          lng: Number.isFinite(parseFloat(sample && sample.lng)) ? parseFloat(sample.lng) : truckLng
        };
      })
      .filter(Boolean)
      .filter((sample) => (now - sample.time) <= (6 * 60 * 60 * 1000))
      .slice(-240);

    const liveIgnValue = hasIgn ? ignVal : (engineIsOff ? 0 : 1);
    const currentSample = { time: now, liters: currentLiters, speed, ign: liveIgnValue, lat: truckLat, lng: truckLng };
    const lastSample = normalizedSamples[normalizedSamples.length - 1];
    if (
      !lastSample ||
      (now - lastSample.time) >= 15000 ||
      Math.abs((lastSample.liters || 0) - currentLiters) >= 4 ||
      Math.abs((lastSample.speed || 0) - speed) >= 2
    ) {
      normalizedSamples.push(currentSample);
    } else {
      normalizedSamples[normalizedSamples.length - 1] = currentSample;
    }

    fuelSamples = normalizedSamples.slice(-120);

    const liveRefillEvents = detectRefillEventsFromSeries(fuelSamples, {
      ...refuelRulesLocal,
      minRefuelLiters: MIN_REFUEL_L,
      requireStopped: true,
      requireIgnOff: refuelRulesLocal.requireIgnOff === true || refuelRulesLocal.requireEngineOff === true,
      maxRealisticRefillLiters: Math.max(
        parseFloat(refuelRulesLocal.maxRealisticRefillLiters) || 0,
        Math.round((effectiveFuelCapacity || 600) + 50),
        MIN_REFUEL_L
      )
    });

    const latestLiveRefill = liveRefillEvents.length ? liveRefillEvents[liveRefillEvents.length - 1] : null;
    // Wait for pump completion / stabilization (3 min plateau OR truck driving >= 8 km/h) so we NEVER log partial mid-fill duplicates!
    const refillEndMs = latestLiveRefill ? (latestLiveRefill.endTimeMs || latestLiveRefill.time || 0) : 0;
    const isStabilized = !!(latestLiveRefill && !latestLiveRefill.tentative && ((now - refillEndMs) >= 3 * 60 * 1000 || speed >= 8));
    if (latestLiveRefill && isStabilized && latestLiveRefill.time > (lastAcceptedRefuelTime + 60000)) {
      const sessionWindowMs = Math.max(DEDUPE_MS, 45 * 60 * 1000);
      const recentRefill = await Refuel.findOne({
        deviceId,
        isAuto: { $ne: false },
        source: { $ne: 'manual' },
        timestamp: { $gte: new Date(latestLiveRefill.time - sessionWindowMs) }
      }).sort({ timestamp: -1 });
      const sameLevelDuplicate = !!(
        recentRefill &&
        Number.isFinite(parseFloat(recentRefill.newLevel)) &&
        Math.abs((parseFloat(recentRefill.newLevel) || 0) - (parseFloat(latestLiveRefill.newLevel) || 0)) <= Math.max(DEDUPE_LEVEL_TOL, 15) &&
        Math.abs((parseFloat(recentRefill.addedLiters) || 0) - (parseFloat(latestLiveRefill.addedLiters) || 0)) <= 15
      );

      if (!sameLevelDuplicate) {
        const refillLat = Number.isFinite(parseFloat(latestLiveRefill.lat)) ? parseFloat(latestLiveRefill.lat) : truckLat;
        const refillLng = Number.isFinite(parseFloat(latestLiveRefill.lng)) ? parseFloat(latestLiveRefill.lng) : truckLng;
        let locName = 'Station Externe';
        let isInternal = false;
        for (const loc of SYSTEM_SETTINGS.customLocations) {
          const d = calculateDistance(refillLat, refillLng, loc.lat, loc.lng);
          if (d <= (loc.radius || 500)) {
            locName = loc.name;
            isInternal = true;
            break;
          }
        }

        const addedLiters = Math.round(latestLiveRefill.addedLiters || 0);
        const oldLevel = Math.round(latestLiveRefill.oldLevel || refuelAnchorLiters || currentLiters);
        const newLevel = Math.round(latestLiveRefill.newLevel || currentLiters);

        const persistedLive = await persistDetectedRefills(deviceId, truckName, [{
          ...latestLiveRefill,
          time: latestLiveRefill.time,
          lat: refillLat,
          lng: refillLng,
          addedLiters,
          oldLevel,
          newLevel,
          detectionMode: latestLiveRefill.detectionMode || 'rolling-buffer',
          confidence: parseFloat(latestLiveRefill.confidence) || null
        }], true, { source: 'live-verified' });

        refuelAnchorLiters = newLevel;
        lastAcceptedRefuelTime = latestLiveRefill.time;
        lastAcceptedRefuelLevel = newLevel;

        const verb = persistedLive.created.length ? 'REFILL' : (persistedLive.updated.length ? 'REFILL-UPGRADE' : 'REFILL-SKIP');
        console.log(`✅ ${verb} ${truckName} +${addedLiters}L (${oldLevel}→${newLevel}L) @ ${locName} [${latestLiveRefill.detectionMode || 'rolling-buffer'}]`);

        // ═══ NAFTAL MATCHING: Cross-reference with active declarations ═══
        try {
            if (persistedLive.created.length > 0 || persistedLive.updated.length > 0) {
                const activeDecls = await NaftalDeclaration.find({
                    status: { $in: ['gestionnaire_validated', 'in_progress'] },
                    'trucks.deviceId': deviceId,
                    'trucks.refillStatus': { $in: ['waiting', 'in_progress'] }
                });
                
                for (const decl of activeDecls) {
                    const truckEntry = decl.trucks.find(t => t.deviceId === deviceId && ['waiting', 'in_progress'].includes(t.refillStatus));
                    if (!truckEntry) continue;
                    
                    const naftalConfig = SYSTEM_SETTINGS.naftalManagement || {};
                    const tolerance = naftalConfig.refillTolerancePercent || 5;
                    const naftalPrice = naftalConfig.defaultNaftalPrice || 31;
                    
                    // Update truck entry with actual refill data
                    truckEntry.actualRefillLiters = addedLiters;
                    truckEntry.actualRefillCostDA = Math.round(addedLiters * naftalPrice);
                    truckEntry.refillDetectedAt = new Date();
                    truckEntry.refillStationLat = refillLat;
                    truckEntry.refillStationLng = refillLng;
                    truckEntry.refillStationName = locName;
                    truckEntry.fuelAfterRefill = currentLiters;
                    
                    // Calculate deviation
                    if (truckEntry.approvedLiters && truckEntry.approvedLiters > 0) {
                        const deviation = Math.abs(truckEntry.approvedLiters - addedLiters) / truckEntry.approvedLiters * 100;
                        truckEntry.deviationPercent = Math.round(deviation * 10) / 10;
                        
                        if (deviation > tolerance) {
                            truckEntry.isFlagged = true;
                            truckEntry.refillStatus = 'flagged';
                            truckEntry.flagReason = addedLiters < truckEntry.approvedLiters 
                                ? `Sous-remplissage: ${Math.round(truckEntry.approvedLiters - addedLiters)}L manquants (${truckEntry.deviationPercent}%)`
                                : `Sur-remplissage: ${Math.round(addedLiters - truckEntry.approvedLiters)}L excédentaires (${truckEntry.deviationPercent}%)`;
                            
                            // Create flagged refill record
                            await FlaggedRefill.create({
                                declarationId: decl.declarationId,
                                deviceId: deviceId,
                                truckName: truckEntry.truckName,
                                carteNaftal: truckEntry.carteNaftal,
                                approvedAmountDA: truckEntry.approvedAmountDA,
                                approvedLiters: truckEntry.approvedLiters,
                                actualLiters: addedLiters,
                                actualCostDA: truckEntry.actualRefillCostDA,
                                deviationPercent: truckEntry.deviationPercent,
                                deviationDA: Math.round(Math.abs((truckEntry.approvedLiters - addedLiters) * naftalPrice)),
                                stationName: locName,
                                stationLat: refillLat,
                                stationLng: refillLng
                            });
                            
                            console.log(`[NAFTAL] 🚩 FLAGGED REFILL: ${truckEntry.truckName} — approved ${truckEntry.approvedLiters}L, actual ${addedLiters}L (${truckEntry.deviationPercent}% deviation)`);
                        } else {
                            truckEntry.refillStatus = 'completed';
                            console.log(`[NAFTAL] ✅ Refill OK: ${truckEntry.truckName} — ${addedLiters}L (${truckEntry.deviationPercent}% deviation, within ${tolerance}% tolerance)`);
                        }
                    } else {
                        truckEntry.refillStatus = 'completed';
                    }
                    
                    // Check if all trucks in declaration are completed/flagged
                    const allDone = decl.trucks.every(t => ['completed', 'flagged'].includes(t.refillStatus));
                    if (allDone) {
                        decl.status = 'completed';
                        decl.completedAt = new Date();
                    } else {
                        decl.status = 'in_progress';
                    }
                    
                    await decl.save();
                    console.log(`[NAFTAL] ✅ Matched refill for ${truckEntry.truckName} in declaration ${decl.declarationId}`);
                    // NOTE: No break — allow checking other declarations in case the same truck appears in multiple
                }
            }
        } catch (naftalErr) {
            console.error('[NAFTAL] Error matching refill to declaration:', naftalErr.message);
        }
      } else {
        console.log(`⏭️ ${truckName} Dedupe: skipped near-duplicate live refill @ ${Math.round(latestLiveRefill.newLevel || currentLiters)}L`);
      }
    }

    if (currentLiters < refuelAnchorLiters) {
      const drop = refuelAnchorLiters - currentLiters;
      if (isMoving || drop > BASELINE_DROP_TOL) {
        refuelAnchorLiters = currentLiters;
      }
    }

    
    // ✅ BACKGROUND SPEED TRACKING LOGIC
    const speedLimit = parseFloat(SYSTEM_SETTINGS.speedLimit) || parseFloat(config.speedLimit) || 80;
    if (speed > speedLimit) {
      // Check if we are already tracking an active speed violation
      const activeViolation = (dbTruck.engineState && dbTruck.engineState.activeSpeedViolation) ? dbTruck.engineState.activeSpeedViolation : null;
      if (!activeViolation) {
         // Start a new violation
         dbTruck.engineState = dbTruck.engineState || {};
         dbTruck.engineState.activeSpeedViolation = {
            startMs: now,
            maxSpeed: speed,
            limit: speedLimit,
            lat: truckLat,
            lng: truckLng
         };
      } else {
         // Update max speed
         if (speed > activeViolation.maxSpeed) activeViolation.maxSpeed = speed;
         const durMins = Math.round((now - activeViolation.startMs) / 60000);
         if (durMins >= 5) {
            SpeedViolation.create({
              deviceId,
              truckName,
              timestamp: new Date(activeViolation.startMs),
              speed: activeViolation.maxSpeed,
              limit: activeViolation.limit,
              lat: activeViolation.lat,
              lng: activeViolation.lng,
              locationName: 'Inconnue',
              durationMinutes: durMins
            }).catch(e => console.error("Error saving SpeedViolation:", e.message));
            activeViolation.startMs = now;
            activeViolation.maxSpeed = speed;

         }
         dbTruck.engineState.activeSpeedViolation = null; // reset
      }
    }

    const nextEngineState = {
      ...(dbTruck.engineState || {}),
      refuelAnchorLiters,
      lastAcceptedRefuelTime,
      lastAcceptedRefuelLevel,
      fuelSamples
    };

    let finalLat = truckLat;
    let finalLng = truckLng;

    // 🗺️ MAP DRIFT PROTECTION (Position Pinning)
    // Speed < 5 km/h = physically parked. GPS satellites can show up to 3 km/h on stationary trucks.
    if (dbTruck && dbTruck._zoneEventZone && speed < 5) {
      // Truck is legally parked inside a zone. Freeze coordinates to prevent map jumping!
      if (dbTruck.lat && dbTruck.lng) {
        finalLat = dbTruck.lat;
        finalLng = dbTruck.lng;
      }
    }

    const _mUp = `${truck.model || dbTruck.model || ''} ${truckName || ''}`.toUpperCase();
    const liveOdoKm = Math.round(
      ((_mUp.includes('HOWO') || !truck.params?.io192) && truck.odometer)
        ? (parseFloat(truck.odometer) || 0)
        : (truck.params?.io192 ? ((parseInt(truck.params.io192, 10) || 0) / 1000) : (parseFloat(truck.odometer) || parseFloat(dbTruck.odometer) || 0))
    );

    let payload = {
      truckName, lastUpdate: now, lastFuelLiters: currentLiters,
      lastFuelPercent: fuelData.percent || 0,
      lat: finalLat, lng: finalLng, speed, params: truck.params,
      engineState: nextEngineState
    };
    if (liveOdoKm > 0) payload.odometer = liveOdoKm;
    if (truck.model) payload.model = truck.model;

    // Run vidange/maintenance zone detection + non-blocking email alerts
    const freshDbTruck = { ...dbTruck.toObject(), ...payload };
    try {
      emailAlerts.onTick({
        deviceId, truckName, truck, dbTruck: freshDbTruck, config, speed, speedLimit,
        lat: finalLat, lng: finalLng, fuelPercent: fuelData.percent, fuelLiters: currentLiters
      });
    } catch (mailErr) { console.warn('[EmailAlerts] hook failed:', mailErr.message); }

    await runVidangeDetection(truck, freshDbTruck, config);

    // ZONE ENTRY/EXIT tracking — ONLY if system is initialized
    if (INIT_STATE.initialized) {
      await runZoneEntryExitTracking(truck, freshDbTruck).catch(e => console.error('ZoneTracking error:', e.message));
      // AUTO-MISSION DETECTION: auto-create/complete missions based on zone context
      await runAutoMissionDetection(truck, freshDbTruck).catch(e => console.error('AutoMission error:', e.message));
    }

    // V6: Always save
    try {
      await Truck.findOneAndUpdate({ deviceId }, payload, { upsert: true });
      DB_STATS.lastWriteAt = new Date().toISOString();
      DB_STATS.totalWrites++;
    } catch (saveErr) {
      DB_STATS.lastWriteError = saveErr.message;
      DB_STATS.totalErrors++;
      console.error(`Bot save error for ${truckName}:`, saveErr.message);
    }
  }
  try {
    await runNightlyRefuelReconciliation(false);
  } catch (nightlyError) {
    console.error('Nightly refuel reconcile error:', nightlyError.message);
  }

  // 🛡️ Self-healing: process one pending missed window per bot cycle (bandwidth-safe)
  try {
    const pendingCount = await MissedWindow.countDocuments({ recoveredAt: null });
    if (pendingCount > 0) {
      console.log(`🔄 ${pendingCount} missed window(s) pending — running recovery (1 window)...`);
      await recoverMissedWindows({ maxWindows: 1, delayBetweenMs: 0 });
    }
  } catch (healErr) {
    console.error('Self-healing error:', healErr.message);
  }

  // ⚡ BANDWIDTH FIX: 2 minute interval
  setTimeout(runFleetBot, 180000);
}

async function closeMaintenanceSession(logId, truckName, exitTimeMs) {
  try {
    const doc = await Maintenance.findById(logId);
    if (doc && !doc.exitDate) {
      const dur = ((exitTimeMs - new Date(doc.date).getTime()) / 3600000).toFixed(1);
      await Maintenance.findByIdAndUpdate(logId, {
        exitDate: new Date(exitTimeMs),
        note: `Terminé (Durée: ${dur}h)`,
        status: 'termine'
      });
      console.log(`🏁 Closed Maintenance session for ${truckName}`);
    }
  } catch (e) { console.error("Close Session Error:", e.message); }
}

// --- MIDDLEWARE: THE GATEKEEPER ---
async function checkAccess(req, res, next) {
  const userCode = req.headers['x-access-code'] || req.query.secret || req.query.code || (req.body && req.body.accessCode);
  if (!userCode) return res.status(401).json({ error: "Access Denied: No Code" });
  const configuredPass = SYSTEM_SETTINGS && SYSTEM_SETTINGS.appAccessPassword ? String(SYSTEM_SETTINGS.appAccessPassword).trim() : '';
  if (configuredPass) {
    if (userCode === configuredPass) return next();
  } else if (userCode === 'Douroub_2025_Admin_Secure' || userCode === 'Douroub2025AdminSecure') {
    return next();
  }
  try {
    const isValid = await AccessCode.findOne({ code: userCode });
    if (isValid) next();
    else return res.status(403).json({ error: "Access Denied: Invalid/Expired Code" });
  } catch (e) { res.status(500).json({ error: "Auth Error" }); }
}

// --- AUDIT REPORTS MODEL ---
const AuditSchema = new mongoose.Schema({
  date: { type: Date, default: Date.now },
  truckName: String, truckId: String,
  periodStart: String, periodEnd: String,
  stats: { uptime: String, downtime: String, sleep: String, score: String },
  incidents: Array,
  parkings: Array
});
const AuditReport = mongoose.model('AuditReport', AuditSchema);

// --- ATELIER BISKRA (Bon de réparation suivi) — see backend-maintenance.js ---
const backendMaintenance = require('./backend-maintenance');
const backendSecurity = require('./backend-security');
const backendFuel = require('./backend-fuel');
const backendAi = require('./backend-ai');

backendMaintenance.registerAtelierRoutes(app, {
  mongoose, checkAccess, Truck, Trailer, Maintenance, ApiKey, acknowledgeVidange, POWERBI_TOKEN
});

// --- E-MAIL ALERTS (zone entry/exit, speeding, vidange due) — see backend-security.js ---
const emailAlerts = backendSecurity.createEmailAlerts({
  Truck, Trailer, Driver,
  getSettings: () => SYSTEM_SETTINGS,
  saveSettings,
  calculateDistance, calculateVidangeStatus, resolveZoneClientContext, resolveLocationName,
  httpFetch: fetch
});

// --- SUPERUSER EMAIL GATE (chikhaoui.abderrahime07@gmail.com) — see backend-security.js ---
const superuserAuth = backendSecurity.createSuperuserAuth({
  getSettings: () => SYSTEM_SETTINGS,
  saveSettings,
  emailAlerts
});
superuserAuth.registerRoutes(app, checkAccess);
emailAlerts.registerRoutes(app, checkAccess, superuserAuth.requireSuperuser);

// --- 30-DAY SAFETY BACKUPS & SETTINGS-ONLY AUDIT SYSTEM — see backend-security.js ---
const auditSafety = backendSecurity.createAuditSafety({
  modelsMap: {
    Truck, Maintenance, VehicleReference, Driver, Trailer, Refuel, Settings, RepairOrder,
    MaintenanceArticle, FleetAssignmentHistory, TransportReportEntry, ZoneEvent,
    AtelierBon: mongoose.models.AtelierBon,
    RecurringRule: backendMaintenance.RecurringRule,
    RecurringRuleLog: backendMaintenance.RecurringRuleLog
  },
  reloadSettingsInMemory: loadSettings,
  emailAlerts
});
auditSafety.registerRoutes(app, checkAccess, superuserAuth.requireSuperuser);
app.use(auditSafety.auditMutationMiddleware);

// Live trucks helper shared by Vidange Deep Scan & Gemini AI Chatbot
async function getLiveTrucksSnapshot() {
  if (typeof lastValidTrucksData !== 'undefined' && lastValidTrucksData) {
    if (Array.isArray(lastValidTrucksData)) return lastValidTrucksData;
    if (typeof lastValidTrucksData === 'object') {
      return Object.entries(lastValidTrucksData).map(([id, t]) => ({ ...(t || {}), id: (t && (t.id || t.imei)) || id }));
    }
  }
  try {
    const https = require('https');
    const agent = new https.Agent({ rejectUnauthorized: false });
    const r = await fetch(GPS_API_URL, { agent, signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    if (Array.isArray(j)) return j;
    if (j && typeof j === 'object') return Object.entries(j).map(([id, t]) => ({ ...(t || {}), id: (t && (t.id || t.imei)) || id }));
  } catch (_) {}
  return [];
}

// --- ENHANCED GASOIL REPORTS & DRAIN SCANNER — see backend-fuel.js ---
backendFuel.registerRoutes(app, {
  checkAccess, Refuel, Truck,
  getSettings: () => SYSTEM_SETTINGS,
  getTruckConfig, resolveLocationName, calculateDistance,
  fetchGpsHistoryWindow, parseGpsDateTimeFlexible
});

// --- SMART 3-LAYER VIDANGE SCANNER & BATCH MANUAL — see backend-maintenance.js ---
backendMaintenance.registerVidangeSmartRoutes(app, {
  checkAccess, Truck, Maintenance, ZoneEvent,
  getSettings: () => SYSTEM_SETTINGS,
  getTruckConfig, calculateVidangeStatus, calculateDistance,
  reconcileVidangeOverrideForDevice, fetchGpsHistoryWindow,
  normalizeGpsHistoryMessages, parseGpsDateTimeFlexible, getLiveTrucksSnapshot
});

// --- RECURRING RULES (PNEUS/FREINS/GRAISSAGE/PAPIERS/CARBURANT) & SEPARATED DRIVER/TRUCK KPIs ---
backendMaintenance.registerRecurringAndKpiRoutes(app, {
  checkAccess, auditSafety, Truck, Driver, Trailer, Maintenance, Refuel,
  SpeedViolation, ZoneEvent, FleetAssignmentHistory, getSettings: () => SYSTEM_SETTINGS
});

// --- GEMINI AI FLEET CHATBOT + ON-DEMAND EXCEL — see backend-ai.js ---
backendAi.registerRoutes(app, {
  checkAccess, requireSuperuser: superuserAuth.requireSuperuser, auditSafety,
  Truck, Refuel, Maintenance, ZoneEvent, SpeedViolation, Driver, Trailer,
  RepairOrder, Decouchage, AtelierBon: mongoose.models.AtelierBon, Settings,
  VehicleReference, TransportReportEntry, FleetAssignmentHistory, emailAlerts,
  reconcileVidangeOverrideForDevice,
  recurringEngine: backendMaintenance,
  getSettings: () => SYSTEM_SETTINGS,
  reloadSettingsInMemory: loadSettings,
  getTruckConfig, calculateVidangeStatus, resolveLocationName, calculateDistance,
  getLiveTrucksSnapshot, fetchGpsHistoryWindow, normalizeGpsHistoryMessages,
  parseGpsDateTimeFlexible, httpFetch: fetch,
  getDefaultGeminiKeys: superuserAuth.getDefaultGeminiKeys
});

// --- DEMANDE DE SERVICE (.docx generator — exact 1-page template) ---
backendMaintenance.registerDemandeServiceRoutes(app, {
  checkAccess, Maintenance, Truck, getTruckConfig, calculateVidangeStatus,
  getSettings: () => SYSTEM_SETTINGS
});

// --- 6. API ROUTES ---

// ✅ ENHANCED HEALTH / DIAGNOSTIC ENDPOINT
let DB_STATS = { connected: false, lastWriteAt: null, lastWriteError: null, totalWrites: 0, totalErrors: 0 };

app.get('/health', (req, res) => res.send('System Operational'));

app.get('/api/health', async (req, res) => {
  const dbState = mongoose.connection.readyState;
  const dbStateMap = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  let dbPing = false;
  let dbPingMs = null;
  let dbCounts = {};
  let dbError = null;
  try {
    const pingStart = Date.now();
    await mongoose.connection.db.admin().ping();
    dbPing = true;
    dbPingMs = Date.now() - pingStart;
    dbCounts.trucks = await Truck.countDocuments();
    dbCounts.maintenance = await Maintenance.countDocuments();
    dbCounts.refuels = await Refuel.countDocuments();
    dbCounts.decouchage = await Decouchage.countDocuments();
    dbCounts.speedViolations = await SpeedViolation.countDocuments();
  } catch(e) {
    dbError = e.message;
  }
  res.json({
    status: dbPing ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime_seconds: Math.round(process.uptime()),
    db: {
      state: dbStateMap[dbState] || 'unknown',
      ping: dbPing,
      pingMs: dbPingMs,
      error: dbError,
      counts: dbCounts,
      lastWriteAt: DB_STATS.lastWriteAt,
      lastWriteError: DB_STATS.lastWriteError,
      totalWritesSession: DB_STATS.totalWrites,
      totalErrorsSession: DB_STATS.totalErrors
    },
    env: {
      NODE_ENV: process.env.NODE_ENV || 'development',
      port: PORT,
      mongoConfigured: !!process.env.MONGO_URI
    },
    bot: {
      lastReconcileRun: REFUEL_RECONCILE_STATE.lastRunYmd || 'not yet',
      reconcileRunning: REFUEL_RECONCILE_STATE.running,
      intervalSeconds: 120,
      reconcileDaysWindow: 2,
      scanBufferHours: 1,
      note: 'Bandwidth optimized: 30s->120s interval, 13->2 days reconcile, 6h->1h scan buffer'
    }
  });
});



app.get('/api/admin/add-code/:code', async (req, res) => {
  const MASTER_SECRET = "Douroub_2025_Admin_Secure";
  if (req.query.secret !== MASTER_SECRET) return res.status(403).send("⛔ Accès Interdit.");
  try {
    await AccessCode.create({ code: req.params.code, note: "Admin" });
    res.send(`✅ Code ${req.params.code} added!`);
  } catch (e) { res.send("❌ Error: Duplicate or DB Error."); }
});

let lastValidTrucksData = null;
let lastValidTrucksAt = 0;
let trucksFetchInFlight = null;
const TRUCKS_FRESH_TTL_MS = 15000;   // <15s: serve instant from memory
const TRUCKS_STALE_TTL_MS = 180000;  // 15s-3min: serve instant + refresh in background (SWR)

function refreshTrucksFromGps() {
  if (trucksFetchInFlight) return trucksFetchInFlight;
  trucksFetchInFlight = (async () => {
    const MAX_RETRIES = 3;
    const RETRY_DELAY_MS = 1200;
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const activeKey = getNextGpsKey();
        const gpsUrl = getGpsUrl('USER_GET_OBJECTS,*', activeKey);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        const r = await fetch(gpsUrl, { signal: controller.signal });
        clearTimeout(timeout);
        if (!r.ok) throw new Error('GPS API HTTP ' + r.status);
        const text = await r.text();
        let j;
        try {
          j = JSON.parse(text);
        } catch (parseErr) {
          console.error(`GPS API Invalid JSON attempt ${attempt}. Length:`, text.length);
          throw new Error('GPS API a renvoyé des données corrompues.');
        }
        if (j && (Array.isArray(j) ? j.length > 0 : Object.keys(j).length > 0)) {
          lastValidTrucksData = j;
          lastValidTrucksAt = Date.now();
        }
        return j;
      } catch (e) {
        lastError = e;
        console.warn(`GPS API attempt ${attempt}/${MAX_RETRIES} failed: ${e.message}`);
        if (attempt < MAX_RETRIES) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      }
    }
    throw lastError || new Error('GPS API indisponible après plusieurs tentatives.');
  })().finally(() => {
    trucksFetchInFlight = null;
  });
  return trucksFetchInFlight;
}

app.get('/api/trucks', checkAccess, async (req, res) => {
  const forceFresh = String(req.query.fresh || '') === '1';
  const age = lastValidTrucksData ? (Date.now() - lastValidTrucksAt) : Infinity;

  // 1. Fresh memory cache (<15s): instant <5ms response
  if (!forceFresh && lastValidTrucksData && age < TRUCKS_FRESH_TTL_MS) {
    res.setHeader('X-Trucks-Cache', 'hit');
    return res.json(lastValidTrucksData);
  }

  // 2. Stale-While-Revalidate (15s-3min): serve instantly in <5ms & refresh GPS in background!
  if (!forceFresh && lastValidTrucksData && age < TRUCKS_STALE_TTL_MS) {
    res.setHeader('X-Trucks-Cache', 'stale');
    refreshTrucksFromGps().catch(() => {});
    return res.json(lastValidTrucksData);
  }

  // 3. Cold cache or explicit ?fresh=1: wait for single-flight GPS fetch, fallback to lastValidTrucksData
  try {
    const j = await refreshTrucksFromGps();
    res.setHeader('X-Trucks-Cache', 'miss');
    return res.json(j);
  } catch (lastError) {
    if (lastValidTrucksData) {
      console.warn(`[GPS Fallback] Serving cached truck data due to GPS API failure: ${lastError?.message}`);
      res.setHeader('X-Trucks-Cache', 'fallback');
      return res.json(lastValidTrucksData);
    }
    return res.status(500).json({ error: lastError?.message || 'GPS API indisponible après plusieurs tentatives.' });
  }
});


// ✅ GET Timeline Alerts
app.delete('/api/alerts/timeline', checkAccess, async (req, res) => {
    try {
      await SpeedViolation.deleteMany({});
      res.json({ success: true, message: 'Timeline effacée' });
    } catch (e) {
      res.status(500).json({ success: false, error: e.message });
    }
});


// ✅ GET Active Zone Events (Used for accurate Dwell Time/Immobilisation tracking)
app.get('/api/zone-events/active', checkAccess, async (req, res) => {
  try {
    const openEvents = await ZoneEvent.find({ exitTime: null }).lean();
    res.json({ success: true, activeEvents: openEvents });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/alerts/timeline', checkAccess, async (req, res) => {
  try {
    const filter = {};
    if (req.query.deviceId) filter.deviceId = String(req.query.deviceId);
    if (req.query.start || req.query.end) {
      filter.timestamp = {};
      if (req.query.start) filter.timestamp.$gte = new Date(req.query.start);
      if (req.query.end) filter.timestamp.$lte = new Date(req.query.end);
    }
    const maxLimit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 1000, 10000));
    const violations = await SpeedViolation.find(filter).sort({ timestamp: -1 }).limit(maxLimit);
    // You could also fetch Refuels, Maintenances here and merge them
    res.json({ success: true, timeline: violations.map(v => ({
      id: v._id,
      type: 'speeding',
      title: '🚨 Excès de Vitesse',
      message: `${v.truckName} a roulé à ${v.speed} km/h (Limite: ${v.limit}) pendant ${v.durationMinutes} min.`,
      timestamp: v.timestamp,
      severity: (v.speed >= v.limit + 20) ? 'critical' : 'warning',
      data: v
    }))});
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ✅ POST Rescan Speeding — fetches GPS history and finds all speed violations in a period
app.post('/api/speeding/rescan', checkAccess, async (req, res) => {
  try {
    const { deviceIds, truckNames, start, end } = req.body;
    if (!start || !end) return res.status(400).json({ error: 'start and end dates required' });
    
    const startMs = parseGpsDateTimeFlexible(start);
    const endMs = parseGpsDateTimeFlexible(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return res.status(400).json({ error: 'Invalid date format' });
    }

    // If specific deviceIds provided, use those; otherwise scan all trucks
    let trucksToScan = [];
    if (deviceIds && deviceIds.length > 0) {
      for (let i = 0; i < deviceIds.length; i++) {
        const dbTruck = await Truck.findOne({ deviceId: String(deviceIds[i]) });
        if (dbTruck) trucksToScan.push({ deviceId: String(deviceIds[i]), truckName: dbTruck.truckName || truckNames?.[i] || deviceIds[i] });
      }
    } else {
      const allTrucks = await Truck.find({}, 'deviceId truckName');
      trucksToScan = allTrucks.map(t => ({ deviceId: t.deviceId, truckName: t.truckName }));
    }

    let totalViolations = 0;
    const results = [];

    for (const t of trucksToScan) {
      try {
        const config = getTruckConfig(t.deviceId);
        const speedLimit = parseFloat(SYSTEM_SETTINGS.speedLimit) || parseFloat(config.speedLimit) || 80;
        const rawMessages = await fetchGpsHistoryWindow(t.deviceId, startMs, endMs);
        const points = normalizeGpsHistoryMessages(rawMessages, t.deviceId, config);
        
        // Find consecutive speeding segments
        let inViolation = false;
        let violationStart = null;
        let maxSpeed = 0;
        let violationLat = 0, violationLng = 0;

        for (let i = 0; i < points.length; i++) {
          const p = points[i];
          const speed = parseFloat(p.speed) || 0;
          
          if (speed > speedLimit) {
            if (!inViolation) {
              inViolation = true;
              violationStart = p.time;
              maxSpeed = speed;
              violationLat = p.lat;
              violationLng = p.lng;
            } else {
              if (speed > maxSpeed) maxSpeed = speed;
            }
          } else {
            if (inViolation) {
              // Close the violation
              const durMins = Math.round((p.time - violationStart) / 60000);
              if (durMins >= 1 || maxSpeed >= speedLimit + 10) {
                // Check for duplicate
                const existing = await SpeedViolation.findOne({
                  deviceId: t.deviceId,
                  timestamp: { $gte: new Date(violationStart - 60000), $lte: new Date(violationStart + 60000) }
                });
                if (!existing) {
                  await SpeedViolation.create({
                    deviceId: t.deviceId,
                    truckName: t.truckName,
                    timestamp: new Date(violationStart),
                    speed: maxSpeed,
                    limit: speedLimit,
                    lat: violationLat,
                    lng: violationLng,
                    locationName: resolveLocationName(violationLat, violationLng) || 'Inconnue',
                    durationMinutes: durMins,
                    isRescanned: true
                  });
                  totalViolations++;
                }
              }
              inViolation = false;
              maxSpeed = 0;
            }
          }
        }

        // Close any trailing violation
        if (inViolation && points.length > 0) {
          const lastP = points[points.length - 1];
          const durMins = Math.round((lastP.time - violationStart) / 60000);
          if (durMins >= 1 || maxSpeed >= speedLimit + 10) {
            const existing = await SpeedViolation.findOne({
              deviceId: t.deviceId,
              timestamp: { $gte: new Date(violationStart - 60000), $lte: new Date(violationStart + 60000) }
            });
            if (!existing) {
              await SpeedViolation.create({
                deviceId: t.deviceId,
                truckName: t.truckName,
                timestamp: new Date(violationStart),
                speed: maxSpeed,
                limit: speedLimit,
                lat: violationLat,
                lng: violationLng,
                locationName: resolveLocationName(violationLat, violationLng) || 'Inconnue',
                durationMinutes: durMins,
                isRescanned: true
              });
              totalViolations++;
            }
          }
        }

        results.push({ truckName: t.truckName, pointsScanned: points.length, status: 'ok' });
      } catch (truckErr) {
        results.push({ truckName: t.truckName, pointsScanned: 0, status: 'error', error: truckErr.message });
      }
    }

    res.json({ 
      success: true, 
      message: 'Rescan terminé: ' + totalViolations + ' infractions trouvées sur ' + trucksToScan.length + ' camions.',
      totalViolations,
      trucksScanned: trucksToScan.length,
      results
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ✅ GET Speeding History for a specific truck
app.get('/api/speeding/history', checkAccess, async (req, res) => {
  try {
    const filter = {};
    if (req.query.deviceId) filter.deviceId = req.query.deviceId;
    if (req.query.start || req.query.end) {
      filter.timestamp = {};
      if (req.query.start) filter.timestamp.$gte = new Date(req.query.start);
      if (req.query.end) filter.timestamp.$lte = new Date(req.query.end);
    }
    const maxLimit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 2000, 20000));
    const violations = await SpeedViolation.find(filter).sort({ timestamp: -1 }).limit(maxLimit);
    res.json({ success: true, violations });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/settings', checkAccess, (req, res) => {
  if (!SYSTEM_SETTINGS.vidangeOverrides) SYSTEM_SETTINGS.vidangeOverrides = {};
  SYSTEM_SETTINGS.VIDANGE_OVERRIDES = SYSTEM_SETTINGS.vidangeOverrides;
  const safeCopy = { ...SYSTEM_SETTINGS };
  delete safeCopy.appAccessPassword;
  delete safeCopy.geminiApiKey;
  delete safeCopy.geminiApiKeys;
  delete safeCopy.mistralApiKeys;
  delete safeCopy.nvidiaApiKeys;
  delete safeCopy.openRouterApiKey;
  delete safeCopy.superuserSessions;
  if (safeCopy.emailAlerts) safeCopy.emailAlerts = emailAlerts.sanitizeForClient(safeCopy.emailAlerts);
  res.json(safeCopy);
});
app.post('/api/settings', checkAccess, superuserAuth.requireSuperuser, async (req, res) => {
  if (req.body.VIDANGE_OVERRIDES && !req.body.vidangeOverrides) {
    req.body.vidangeOverrides = req.body.VIDANGE_OVERRIDES;
  }
  const prevEmailAlerts = SYSTEM_SETTINGS.emailAlerts;
  const prevAppPass = SYSTEM_SETTINGS.appAccessPassword;
  const prevAppPassAt = SYSTEM_SETTINGS.appPasswordUpdatedAt;
  const prevGeminiKey = SYSTEM_SETTINGS.geminiApiKey;
  const prevGeminiKeys = SYSTEM_SETTINGS.geminiApiKeys;
  const prevOpenRouterKey = SYSTEM_SETTINGS.openRouterApiKey;
  const prevGeminiModel = SYSTEM_SETTINGS.geminiModel;
  const prevGeminiFallback = SYSTEM_SETTINGS.geminiAutoFallback;
  const prevSuSessions = SYSTEM_SETTINGS.superuserSessions;
  const bodyCopy = { ...req.body };
  delete bodyCopy.emailAlerts;
  delete bodyCopy.appAccessPassword;
  delete bodyCopy.geminiApiKey;
  delete bodyCopy.geminiApiKeys;
  delete bodyCopy.mistralApiKeys;
  delete bodyCopy.nvidiaApiKeys;
  delete bodyCopy.openRouterApiKey;
  delete bodyCopy.superuserSessions;
  SYSTEM_SETTINGS = { ...SYSTEM_SETTINGS, ...bodyCopy };
  if (prevEmailAlerts) SYSTEM_SETTINGS.emailAlerts = prevEmailAlerts;
  if (prevAppPass) SYSTEM_SETTINGS.appAccessPassword = prevAppPass;
  if (prevAppPassAt) SYSTEM_SETTINGS.appPasswordUpdatedAt = prevAppPassAt;
  if (prevGeminiKey) SYSTEM_SETTINGS.geminiApiKey = prevGeminiKey;
  if (prevGeminiKeys) SYSTEM_SETTINGS.geminiApiKeys = prevGeminiKeys;
  if (prevOpenRouterKey) SYSTEM_SETTINGS.openRouterApiKey = prevOpenRouterKey;
  if (prevGeminiModel && !SYSTEM_SETTINGS.geminiModel) SYSTEM_SETTINGS.geminiModel = prevGeminiModel;
  if (prevGeminiFallback !== undefined && SYSTEM_SETTINGS.geminiAutoFallback === undefined) SYSTEM_SETTINGS.geminiAutoFallback = prevGeminiFallback;
  if (prevSuSessions) SYSTEM_SETTINGS.superuserSessions = prevSuSessions;
  if (SYSTEM_SETTINGS.vidangeOverrides) {
    SYSTEM_SETTINGS.VIDANGE_OVERRIDES = SYSTEM_SETTINGS.vidangeOverrides;
  }
  await saveSettings();
  res.json({ success: true, vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
});

// ════════════════════════════════════════════════════════════════
// POST /api/vidange/acknowledge (Feature F12)
// Dedicated endpoint to acknowledge/declare a vidange for a truck.
// Accepts: { deviceId, truckName, odometer, date, note, technician, createMaintenanceRecord }
// Returns: { success, deviceId, acknowledgedOdometer, confirmedAt, vidangeOverrides, vidangeStatus, maintenanceId }
// ════════════════════════════════════════════════════════════════
app.post('/api/vidange/acknowledge', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, odometer, date, note, technician, createMaintenanceRecord } = req.body || {};
    if (!deviceId) {
      return res.status(400).json({ error: 'deviceId est requis' });
    }
    const odo = Math.round(Number(odometer));
    if (isNaN(odo) || odo <= 0) {
      return res.status(400).json({ error: 'Un kilométrage valide (odometer > 0) est requis' });
    }

    const id = String(deviceId);
    let resolvedTruckName = truckName;
    if (!resolvedTruckName) {
      const dbTruck = await Truck.findOne({ deviceId: id }).lean();
      resolvedTruckName = dbTruck?.truckName || dbTruck?.name || SYSTEM_SETTINGS.vidangeOverrides?.[id]?.truckName || id;
    }

    const confirmedDate = date ? new Date(date) : new Date();
    const confirmedAt = confirmedDate.toISOString();

    // Ensure a real Maintenance Vidange record exists so NO orphan "Réf. Vidange" override is ever created
    let maintenanceId = null;
    const existingNearby = createMaintenanceRecord === false
      ? await Maintenance.findOne({
          deviceId: id,
          type: /vidange/i,
          status: { $nin: ['annule', 'annulé', 'cancelled'] },
          odometer: { $gte: Math.max(1, odo - 100), $lte: odo + 100 }
        }).lean()
      : null;

    if (existingNearby) {
      maintenanceId = existingNearby._id.toString();
    } else {
      const maintDoc = await Maintenance.create({
        deviceId: id,
        truckName: resolvedTruckName,
        type: 'Vidange',
        odometer: odo,
        date: confirmedDate,
        note: note || 'Vidange déclarée via /api/vidange/acknowledge',
        technician: technician || '',
        status: 'termine',
        verified: true,
        exitDate: confirmedDate
      });
      maintenanceId = maintDoc._id.toString();
      DB_STATS.lastWriteAt = new Date().toISOString();
      DB_STATS.totalWrites++;
    }

    const ackResult = await acknowledgeVidange(id, resolvedTruckName, odo, confirmedAt, note);
    // Lock override to the highest recorded Maintenance Vidange (avoids lowering a newer anchor)
    await reconcileVidangeOverrideForDevice(id, true);
    if (!ackResult) {
      return res.status(500).json({ error: "Échec de l'enregistrement de l'acquittement de vidange" });
    }

    res.json({
      success: true,
      deviceId: id,
      acknowledgedOdometer: odo,
      confirmedAt,
      vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
      vidangeStatus: ackResult.vidangeStatus,
      maintenanceId
    });
  } catch (e) {
    console.error('❌ /api/vidange/acknowledge error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/maintenance', checkAccess, async (req, res) => {
  try {
    const filter = {};
    if (req.query.deviceId) filter.deviceId = String(req.query.deviceId);
    if (req.query.start || req.query.end) {
      filter.date = {};
      if (req.query.start) filter.date.$gte = new Date(req.query.start);
      if (req.query.end) filter.date.$lte = new Date(req.query.end);
    }
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 10000, 50000));
    const data = await Maintenance.find(filter).sort({ date: -1 }).limit(limit);
    res.json(fmt(data));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.post('/api/maintenance/add', checkAccess, async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.tires && typeof payload.tires === 'string') { try { const p = JSON.parse(payload.tires); if (Array.isArray(p)) payload.tires = p; } catch(_) {} }
    const newDoc = await Maintenance.create(payload);
    DB_STATS.lastWriteAt = new Date().toISOString();
    DB_STATS.totalWrites++;

    // ✅ Reconcile vidange anchor strictly from Maintenance DB
    let ackResult = null;
    try {
      const isVidange = /vidange/i.test(String(req.body?.type || '')) && !/^annul|cancel/i.test(String(req.body?.status || ''));
      if (isVidange && req.body.deviceId) {
        const reconciled = await reconcileVidangeOverrideForDevice(req.body.deviceId, true);
        if (reconciled) ackResult = { vidangeStatus: null };
      }
    } catch (e) {
      console.warn('Vidange reconcile (add) failed:', e.message);
    }

    res.json({
      success: true,
      id: newDoc._id,
      vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
      vidangeStatus: ackResult?.vidangeStatus || null
    });
  } catch (e) {
    DB_STATS.lastWriteError = e.message;
    DB_STATS.totalErrors++;
    console.error('❌ /api/maintenance/add error:', e.message);
    res.status(500).json({ error: e.message, detail: 'La base de données est peut-être inaccessible. Vérifiez /api/health.' });
  }
});

app.post('/api/maintenance/update', checkAccess, async (req, res) => {
  try {
    const { id, type, note, odometer, isAuto, location, priority, description, technician, cost, parts, scheme, tires, forfaitName, chassisNumber, immatriculation } = req.body;
    const doc = await Maintenance.findById(id);
    if (!doc) return res.status(404).json({ error: "Introuvable" });

    const prevType = doc.type;
    const incomingType = type !== undefined ? type : req.body.newType;
    doc.type = (incomingType && String(incomingType).trim()) || doc.type;
    doc.note = note !== undefined ? note : doc.note;
    doc.odometer = (odometer !== undefined && odometer !== null && odometer !== '') ? odometer : doc.odometer;
    if (req.body.date) { const dt = new Date(req.body.date); if (!isNaN(dt)) doc.date = dt; }
    if (isAuto !== undefined) doc.isAuto = isAuto;
    
    // ✅ FIX: Save all enhanced fields
    if (location !== undefined) doc.location = location;
    if (priority !== undefined) doc.priority = priority;
    if (description !== undefined) doc.description = description;
    if (technician !== undefined) doc.technician = technician;
    if (cost !== undefined) doc.cost = cost;
    if (Array.isArray(parts)) doc.parts = parts;
    if (scheme !== undefined) doc.scheme = scheme;
    if (tires !== undefined) {
      if (typeof tires === 'string') { try { const p = JSON.parse(tires); doc.tires = Array.isArray(p) ? p : tires; } catch(_) { doc.tires = tires; } } else { doc.tires = tires; }
    }
    if (forfaitName !== undefined) doc.forfaitName = forfaitName;
    if (chassisNumber !== undefined) doc.chassisNumber = chassisNumber;
    if (immatriculation !== undefined) doc.immatriculation = immatriculation;
    await doc.save();

    // ✅ Synchronize vidangeOverrides strictly from Maintenance DB (supports Vidange / Complète / Moteur / Légère)
    let ackResult = null;
    try {
      if (doc.deviceId) {
        const reconciled = await reconcileVidangeOverrideForDevice(doc.deviceId, true);
        if (reconciled && /vidange/i.test(String(doc.type || ''))) {
          ackResult = { vidangeStatus: null };
        }
      }
    } catch (e) {
      console.warn('Vidange reconcile (update) failed:', e.message);
    }

    res.json({
      success: true,
      entry: fmt([doc])[0],
      vidangeAcknowledged: !!ackResult,
      vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
      vidangeStatus: ackResult?.vidangeStatus || null
    });

  } catch (e) { res.status(500).json({ error: e.message }); }
});
// Remove any "Réf. Vidange" baseline (vidangeOverrides entry) for one truck & reconcile strictly with Maintenance DB
app.post('/api/vidange/override/delete', checkAccess, async (req, res) => {
  try {
    const id = String((req.body && req.body.deviceId) || '');
    if (!id) return res.status(400).json({ error: 'deviceId requis' });
    const had = !!(SYSTEM_SETTINGS.vidangeOverrides && SYSTEM_SETTINGS.vidangeOverrides[id]);
    await reconcileVidangeOverrideForDevice(id, true);
    res.json({ success: true, removed: had, vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/maintenance/delete', checkAccess, async (req, res) => {
  try {
    const doc = await Maintenance.findById(req.body.id);
    if (doc) {
      const devId = doc.deviceId;
      await Maintenance.findByIdAndDelete(req.body.id);
      if (devId) await reconcileVidangeOverrideForDevice(devId, true);
    }
    DB_STATS.lastWriteAt = new Date().toISOString();
    DB_STATS.totalWrites++;
    res.json({ success: true, vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
  } catch (e) {
    DB_STATS.lastWriteError = e.message;
    DB_STATS.totalErrors++;
    console.error('❌ /api/maintenance/delete error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ✅ NEW: Get all trucks from DB with their metadata (chassis, imm, carte naftal, trailer, driver, situation)
app.get('/api/trucks/all', checkAccess, async (req, res) => {
  try {
    const trucks = await Truck.find({}, 'deviceId truckName chassisNumber immatriculation carteNaftal trailer trailerType driverId driverName driverPhone situation lastFuelLiters lastFuelPercent lat lng speed lastUpdate odometer manualOdometer manualOdometerAt').sort({ truckName: 1 }).lean();
    res.json(fmt(trucks));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/trucks/db', checkAccess, async (req, res) => {
  try {
    const [trucks, allDrivers] = await Promise.all([
      Truck.find({}, 'deviceId truckName chassisNumber immatriculation carteNaftal trailer trailerType driverId driverName driverPhone situation lastFuelLiters lastFuelPercent lat lng speed lastUpdate odometer manualOdometer manualOdometerAt').sort({ truckName: 1 }).lean(),
      Driver.find({}, 'driverId name phone assignedTruckDeviceId licenseExpiry licenseCategory').lean()
    ]);
    const driverByTruck = new Map();
    allDrivers.forEach(d => {
      if (d.assignedTruckDeviceId) driverByTruck.set(d.assignedTruckDeviceId, d);
    });
    const enriched = trucks.map(t => {
      const obj = { ...t };
      const driver = driverByTruck.get(t.deviceId);
      if (driver) {
        if (!obj.driverPhone && driver.phone) obj.driverPhone = driver.phone;
        if (!obj.driverName && driver.name) obj.driverName = driver.name;
        obj.driverLicenseExpiry = driver.licenseExpiry || '';
        obj.driverLicenseCategory = driver.licenseCategory || '';
      }
      return obj;
    });
    res.json(fmt(enriched));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ FIX: Update truck metadata — now uses upsert so it works even if truck isn't in DB yet
app.post('/api/trucks/update-info', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, chassisNumber, immatriculation, carteNaftal, trailer, trailerType, driverId, driverName, driverPhone, situation } = req.body;
    if (!deviceId && !truckName) return res.status(400).json({ error: 'deviceId ou truckName requis' });
    const filter = deviceId ? { deviceId: String(deviceId) } : { truckName: String(truckName) };
    const update = {};
    if (chassisNumber !== undefined) update.chassisNumber = chassisNumber;
    if (immatriculation !== undefined) update.immatriculation = immatriculation;
    if (carteNaftal !== undefined) update.carteNaftal = carteNaftal;
    if (trailer !== undefined) update.trailer = trailer;
    if (trailerType !== undefined) update.trailerType = trailerType;
    if (driverId !== undefined) update.driverId = driverId;
    if (driverName !== undefined) update.driverName = driverName;
    if (driverPhone !== undefined) update.driverPhone = driverPhone;
    if (situation !== undefined) update.situation = situation;
    if (truckName) update.truckName = truckName;
    if (deviceId) update.deviceId = String(deviceId);
    const prevTruck = await Truck.findOne(filter).lean();
    let drvFilter = null;
    let prevDriverDoc = null;
    if (driverId || driverName) {
      const orClauses = [];
      if (driverId) {
        orClauses.push({ driverId: String(driverId) });
        if (mongoose.isValidObjectId(driverId)) orClauses.push({ _id: driverId });
      }
      if (driverName) {
        const rxName = new RegExp('^' + String(driverName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
        orClauses.push({ name: rxName });
      }
      drvFilter = orClauses.length === 1 ? orClauses[0] : { $or: orClauses };
      prevDriverDoc = await Driver.findOne(drvFilter).lean();
      update.driverId = (prevDriverDoc && prevDriverDoc.driverId) || driverId || '';
      update.driverName = (prevDriverDoc && prevDriverDoc.name) || driverName || '';
      if (driverPhone === undefined && prevDriverDoc && prevDriverDoc.phone) {
        update.driverPhone = prevDriverDoc.phone;
      }
    }
    const truck = await Truck.findOneAndUpdate(filter, { $set: update }, { new: true, upsert: true });
    const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';

    // Record truck situation change in FleetAssignmentHistory
    if (situation !== undefined && (!prevTruck || prevTruck.situation !== situation)) {
      const prevSit = prevTruck ? (prevTruck.situation || 'disponible') : '';
      await FleetAssignmentHistory.create({
        historyId: `STAT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
        timestamp: new Date(), startDate: new Date(), eventType: 'status_change',
        entityType: 'truck',
        truckDeviceId: truck.deviceId, truckName: truck.truckName, truckPlate: truck.immatriculation || '',
        driverId: truck.driverId || '', driverName: truck.driverName || '',
        previousSituation: prevSit,
        newSituation: situation,
        notes: `Statut camion ${truck.truckName} : ${prevSit || 'disponible'} → ${situation}`,
        status: 'completed', performedBy: actor
      }).catch(() => {});
    }

    // Sync back with Driver + record full truck-transfer history (Moved from Truck A -> Truck B & Replaced prev driver)
    if (driverId || driverName) {
      const oldTruckOfDriver = prevDriverDoc && prevDriverDoc.assignedTruckDeviceId && String(prevDriverDoc.assignedTruckDeviceId) !== String(truck.deviceId)
        ? { deviceId: prevDriverDoc.assignedTruckDeviceId, name: prevDriverDoc.assignedTruckName || prevDriverDoc.assignedTruckDeviceId }
        : null;
      const incomingName = (prevDriverDoc && prevDriverDoc.name) || driverName || '';
      const incomingId = (prevDriverDoc && prevDriverDoc.driverId) || driverId || '';
      const replacedDriverName = prevTruck && prevTruck.driverName && prevTruck.driverName !== incomingName
        ? prevTruck.driverName : '';
      const replacedDriverId = prevTruck && prevTruck.driverId && String(prevTruck.driverId) !== String(incomingId)
        ? String(prevTruck.driverId) : '';

      const updatedDriver = await Driver.findOneAndUpdate(
        drvFilter,
        {
          $set: {
            assignedTruckDeviceId: truck.deviceId,
            assignedTruckName: truck.truckName,
            assignedTrailer: truck.trailer || '',
            ...(driverPhone ? { phone: driverPhone } : {})
          }
        },
        { new: true }
      ).catch(() => null);

      const finalDrvId = (updatedDriver && updatedDriver.driverId) || driverId || '';
      const finalDrvName = (updatedDriver && updatedDriver.name) || incomingName;

      if (oldTruckOfDriver) {
        await Truck.updateOne({ deviceId: oldTruckOfDriver.deviceId }, { $set: { driverId: '', driverName: '', driverPhone: '' } }).catch(() => {});
        await FleetAssignmentHistory.create({
          historyId: `MOV-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
          timestamp: new Date(), startDate: new Date(), eventType: 'swap_truck',
          entityType: 'driver',
          truckDeviceId: truck.deviceId, truckName: truck.truckName, truckPlate: truck.immatriculation || '',
          fromTruckDeviceId: oldTruckOfDriver.deviceId,
          fromTruckName: oldTruckOfDriver.name,
          toTruckDeviceId: truck.deviceId,
          toTruckName: truck.truckName,
          driverId: finalDrvId,
          driverName: finalDrvName,
          notes: `${finalDrvName || 'Chauffeur'} moved from ${oldTruckOfDriver.name} to ${truck.truckName} (Déplacé de ${oldTruckOfDriver.name} vers ${truck.truckName})`,
          status: 'completed', performedBy: actor
        }).catch(() => {});
        await FleetAssignmentHistory.create({
          historyId: `OUT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
          timestamp: new Date(), startDate: new Date(), eventType: 'unassign',
          entityType: 'driver',
          truckDeviceId: oldTruckOfDriver.deviceId, truckName: oldTruckOfDriver.name,
          fromTruckDeviceId: oldTruckOfDriver.deviceId,
          fromTruckName: oldTruckOfDriver.name,
          toTruckDeviceId: truck.deviceId,
          toTruckName: truck.truckName,
          driverId: finalDrvId,
          driverName: finalDrvName,
          notes: `moved from ${oldTruckOfDriver.name} to ${truck.truckName} (Déplacé de ${oldTruckOfDriver.name} vers ${truck.truckName})`,
          status: 'swapped', performedBy: actor
        }).catch(() => {});
      }
      if (replacedDriverId || replacedDriverName) {
        const displacedFilter = replacedDriverId
          ? { driverId: replacedDriverId }
          : { name: replacedDriverName, assignedTruckDeviceId: truck.deviceId };
        await Driver.updateOne(displacedFilter, { $set: { assignedTruckDeviceId: '', assignedTruckName: '' } }).catch(() => {});
        await FleetAssignmentHistory.create({
          historyId: `SWP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
          timestamp: new Date(), startDate: new Date(), eventType: 'swap_driver',
          entityType: 'truck',
          truckDeviceId: truck.deviceId, truckName: truck.truckName, truckPlate: truck.immatriculation || '',
          fromTruckDeviceId: truck.deviceId,
          fromTruckName: truck.truckName,
          toTruckDeviceId: truck.deviceId,
          toTruckName: truck.truckName,
          driverId: replacedDriverId || finalDrvId,
          driverName: replacedDriverName || finalDrvName,
          notes: `Remplacement chauffeur sur ${truck.truckName} : ${replacedDriverName || replacedDriverId} → ${finalDrvName || incomingId}`,
          status: 'swapped', performedBy: actor
        }).catch(() => {});
      } else if (!oldTruckOfDriver && (!prevTruck || prevTruck.driverName !== incomingName)) {
        await FleetAssignmentHistory.create({
          historyId: `ASN-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
          timestamp: new Date(), startDate: new Date(), eventType: 'assignment',
          entityType: 'truck',
          truckDeviceId: truck.deviceId, truckName: truck.truckName, truckPlate: truck.immatriculation || '',
          toTruckDeviceId: truck.deviceId,
          toTruckName: truck.truckName,
          driverId: finalDrvId,
          driverName: finalDrvName,
          notes: `Affectation chauffeur ${finalDrvName} sur ${truck.truckName}`,
          status: 'active', performedBy: actor
        }).catch(() => {});
      }
    }

    // Sync back with Trailer if trailer is present
    if (trailer) {
      await Trailer.findOneAndUpdate(
        { $or: [{ trailerId: trailer }, { immatriculation: trailer }] },
        { 
          $set: { 
            attachedTruckDeviceId: truck.deviceId, 
            attachedTruckName: truck.truckName,
            status: 'attele',
            ...(trailerType ? { type: trailerType } : {})
          } 
        }
      ).catch(() => {});
    }

    res.json({ success: true, truck: fmt([truck])[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ NEW: Add a manual (non-GPS) truck that persists for future maintenance orders
app.post('/api/trucks/manual', checkAccess, async (req, res) => {
  try {
    const { truckName, chassisNumber, immatriculation, carteNaftal } = req.body;
    if (!truckName) return res.status(400).json({ error: 'truckName requis' });
    const deviceId = 'manual_' + truckName.replace(/\s+/g, '_').toLowerCase();
    const truck = await Truck.findOneAndUpdate(
      { $or: [{ deviceId }, { truckName }] },
      { $set: { deviceId, truckName, chassisNumber, immatriculation, carteNaftal } },
      { new: true, upsert: true }
    );
    res.json({ success: true, truck: fmt([truck])[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ NEW: Get active (in-progress) maintenance orders only
app.get('/api/maintenance/active', checkAccess, async (req, res) => {
  try {
    const data = await Maintenance.find({
      status: { $nin: ['termine', 'annule'] },
      $or: [
        { exitDate: { $exists: false } },
        { exitDate: null }
      ]
    }).sort({ date: -1 });
    res.json(fmt(data));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ NEW: Close/complete a maintenance order
app.post('/api/maintenance/close', checkAccess, async (req, res) => {
  try {
    const targetId = req.body.id || req.body._id;
    if (!targetId || targetId === 'undefined' || targetId === 'null') {
      return res.status(400).json({ error: 'id requis' });
    }
    const { note, cost, technician, parts } = req.body;
    let doc = null;
    try {
      doc = await Maintenance.findById(targetId);
    } catch (castErr) {
      return res.status(400).json({ error: 'Identifiant invalide' });
    }
    if (!doc) {
      doc = await Maintenance.findOne({
        $or: [
          { _id: targetId },
          { id: targetId },
          { deviceId: targetId }
        ]
      }).sort({ date: -1 });
    }
    if (!doc) return res.status(404).json({ error: 'Ordre introuvable' });
    doc.exitDate = new Date();
    doc.status = 'termine';
    doc.verified = true;
    if (note !== undefined) doc.note = note;
    if (cost !== undefined) doc.cost = cost;
    if (technician !== undefined) doc.technician = technician;
    if (Array.isArray(parts)) doc.parts = parts;
    // Hub: allow the closing dialog to correct km / end date
    if (req.body.odometer !== undefined && Number(req.body.odometer) > 0) doc.odometer = Number(req.body.odometer);
    if (req.body.exitDate) { const ed = new Date(req.body.exitDate); if (!isNaN(ed)) doc.exitDate = ed; }
    await doc.save();

    // ✅ Reconcile canonical vidange anchor strictly from Maintenance DB
    let ackResult = null;
    try {
      if (/vidange/i.test(String(doc.type || '')) && doc.deviceId) {
        const reconciled = await reconcileVidangeOverrideForDevice(doc.deviceId, true);
        if (reconciled) ackResult = { vidangeStatus: null };
      }
    } catch (e) {
      console.warn('Vidange reconcile (close) failed:', e.message);
    }

    res.json({
      success: true,
      entry: fmt([doc])[0],
      vidangeAcknowledged: !!ackResult,
      vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
      vidangeStatus: ackResult?.vidangeStatus || null
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ V4.0: GPS Geofence Confirmation — Confirm or reject a maintenance via GPS proximity
app.post('/api/maintenance/gps-confirm', checkAccess, async (req, res) => {
  try {
    const { id, confirmed, rejectedReason } = req.body;
    if (!id) return res.status(400).json({ error: 'id requis' });
    const doc = await Maintenance.findById(id);
    if (!doc) return res.status(404).json({ error: 'Ordre introuvable' });
    
    let ackResult = null;
    if (confirmed) {
      doc.gpsConfirmed = true;
      doc.gpsConfirmedAt = new Date();
      doc.status = 'termine';
      doc.exitDate = new Date();

      // Reconcile after doc.save() so status & odometer are persisted in Maintenance first
    } else {
      doc.gpsRejected = true;
      doc.gpsRejectedReason = rejectedReason || 'Non confirmé par utilisateur';
    }
    await doc.save();
    if (confirmed && /vidange/i.test(String(doc.type || '')) && doc.deviceId) {
      try {
        const reconciled = await reconcileVidangeOverrideForDevice(doc.deviceId, true);
        if (reconciled) ackResult = { vidangeStatus: null };
      } catch (e) {
        console.warn('Vidange reconcile (gps-confirm) failed:', e.message);
      }
    }
    res.json({
      success: true,
      order: doc,
      vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
      vidangeStatus: ackResult?.vidangeStatus || null
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ V4.0: Get maintenance orders pending GPS confirmation
app.get('/api/maintenance/pending-gps', checkAccess, async (req, res) => {
  try {
    const orders = await Maintenance.find({
      status: 'en_cours',
      gpsConfirmed: { $ne: true },
      gpsRejected: { $ne: true }
    }).sort({ date: -1 });
    res.json(orders);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ V4.0: Get ALL maintenance history entries (for predictive engine)
app.get('/api/maintenance-entries', checkAccess, async (req, res) => {
  try {
    const entries = await Maintenance.find({}).sort({ date: -1 }).limit(10000);
    res.json(entries);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ V4.0: Geofence check — check if any truck with active maintenance is near a maintenance site
app.post('/api/maintenance/geofence-check', checkAccess, async (req, res) => {
  try {
    // Get active maintenance orders
    const activeOrders = await Maintenance.find({ 
      status: 'en_cours', 
      gpsConfirmed: { $ne: true },
      maintenanceLocationLat: { $exists: true, $ne: null },
      maintenanceLocationLng: { $exists: true, $ne: null }
    });
    
    if (activeOrders.length === 0) return res.json({ triggered: [] });
    
    // Get current truck positions from cache
    const trucks = await Truck.find({});
    const triggered = [];
    
    for (const order of activeOrders) {
      const truck = trucks.find(t => t.truckName === order.truckName || t.deviceId === order.deviceId);
      if (!truck || !truck.lat || !truck.lng) continue;
      
      const distance = calculateDistance(
        truck.lat, truck.lng,
        order.maintenanceLocationLat, order.maintenanceLocationLng
      );
      
      const radius = order.geofenceRadiusMeters || 100;
      
      // Check if truck was in zone and now left (>500m)
      if (distance > radius && order.geofenceTriggered && !order.geofenceExitAt) {
        order.geofenceExitAt = new Date();
        await order.save();
        triggered.push({
          orderId: order._id,
          truckName: order.truckName,
          type: order.type,
          distance: Math.round(distance),
          status: 'exited_zone',
          message: `${order.truckName} a quitté la zone de maintenance (${Math.round(distance)}m)`
        });
      }
      // Check if truck entered zone (<500m)
      else if (distance <= radius && !order.geofenceTriggered) {
        order.geofenceTriggered = true;
        order.geofenceTriggeredAt = new Date();
        await order.save();
        triggered.push({
          orderId: order._id,
          truckName: order.truckName,
          type: order.type,
          distance: Math.round(distance),
          status: 'entered_zone',
          message: `${order.truckName} est dans la zone de maintenance (${Math.round(distance)}m)`
        });
      }
    }
    
    res.json({ triggered });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/refuels', checkAccess, async (req, res) => {
  try {
    const { start, end, deviceId, truckName, limit } = req.query || {};
    const query = {};
    const startMs = start ? parseGpsDateTimeFlexible(String(start)) : NaN;
    const endMs = end ? parseGpsDateTimeFlexible(String(end)) : NaN;
    if (Number.isFinite(startMs) || Number.isFinite(endMs)) {
      query.timestamp = {};
      if (Number.isFinite(startMs)) query.timestamp.$gte = new Date(startMs);
      if (Number.isFinite(endMs)) query.timestamp.$lte = new Date(endMs);
    }
    if (deviceId) query.deviceId = String(deviceId);
    if (truckName) query.truckName = new RegExp(String(truckName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || (query.timestamp ? 50000 : 20000), 100000));
    const data = await Refuel.find(query).sort({ timestamp: -1 }).limit(parsedLimit);

    // ✅ DEDUP V2 — Multi-rule deduplication
    // Rule 1: ignore impossible amounts (<70L or >700L)
    // Rule 2: never skip manual entries (isAuto === false)
    // Rule 3: same truck + same day + within 5L → reject later
    // Rule 4: same truck + within 2h + within 10L → reject later
    const deduped = [];
    const TWO_HOURS_MS = 2 * 3600000;
    const rules = getResolvedRefuelRules();
    const minRefuelLimit = parseFloat(rules.minRefuelLiters || 50) || 50;
    for (const refuel of data) {
      const liters = parseFloat(refuel.addedLiters) || 0;
      const isManual = refuel.source === 'manual' || refuel.isAuto === false;
      if (isManual) {
        if (liters > 0) deduped.push(refuel);
        continue;
      }
      const truckConf = refuel.deviceId ? getTruckConfig(refuel.deviceId) : null;
      const effectiveCap = truckConf ? Math.max(getConfiguredFuelEffectiveCapacity(truckConf) || 0, parseFloat(truckConf.fuelTankCapacity) || 0, 600) : 600;
      const maxRefuelLimit = Math.max(effectiveCap + 100, parseFloat(rules.maxRealisticRefillLiters || 1000) || 1000);
      if (liters < minRefuelLimit || liters > maxRefuelLimit) continue;
      const ts = refuel.timestamp ? refuel.timestamp.getTime() : 0;
      const day = refuel.timestamp ? refuel.timestamp.toISOString().slice(0, 10) : '';
      const isDupe = deduped.some(prev => {
        if (prev.deviceId !== refuel.deviceId) return false;
        if (prev.source === 'manual' || prev.isAuto === false) return false;
        const prevTs = prev.timestamp ? prev.timestamp.getTime() : 0;
        const prevLiters = parseFloat(prev.addedLiters) || 0;
        const prevDay = prev.timestamp ? prev.timestamp.toISOString().slice(0, 10) : '';
        if (prevDay === day && Math.abs(prevLiters - liters) < 5) return true;
        if (Math.abs(prevTs - ts) < TWO_HOURS_MS && Math.abs(prevLiters - liters) < 10) return true;
        return false;
      });
      if (!isDupe) deduped.push(refuel);
    }
    res.json(fmt(deduped));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// 🔧 REPAIR ORDERS (ORDRES DE RÉPARATION) API (F31)
// ============================================================
app.get('/api/repair-orders', checkAccess, async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(50000, parseInt(req.query.limit, 10) || 5000));
    const filter = {};
    if (req.query.truck) {
      filter.$or = [
        { truckName: new RegExp(req.query.truck, 'i') },
        { deviceId: String(req.query.truck) },
        { immatriculation: new RegExp(req.query.truck, 'i') }
      ];
    }
    if (req.query.status && req.query.status !== 'all') {
      filter.status = req.query.status;
    }
    if (req.query.reference) {
      filter.reference = req.query.reference;
    }
    const orders = await RepairOrder.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    res.json(fmt(orders));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/repair-orders/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    const order = await RepairOrder.findOne({
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { reference: id }
      ]
    }).lean();
    if (!order) return res.status(404).json({ error: 'Ordre introuvable' });
    res.json(fmt(order));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/repair-orders', checkAccess, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.reference) {
      body.reference = `OR-${Date.now()}`;
    }
    body.updatedAt = new Date();
    const existing = await RepairOrder.findOne({ reference: body.reference });
    let doc;
    if (existing) {
      doc = await RepairOrder.findByIdAndUpdate(existing._id, { $set: body }, { new: true });
    } else {
      doc = await RepairOrder.create(body);
    }
    res.json({ success: true, order: fmt(doc.toObject ? doc.toObject() : doc) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/repair-orders/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    await RepairOrder.findOneAndDelete({
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { reference: id }
      ]
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// =============================================================
// 🚖 SUIVI DISPONIBILITÉ & GESTION CHAUFFEURS / REMORQUES API
// =============================================================

// Algerian Logistics & Industrial Hubs Dictionary (58 wilayas & major industrial hubs)
const ALGERIA_LOGISTICS_HUBS = [
  { name: 'Rouiba (Dépôt / Base Centrale)', wilaya: 'Alger', wilayaCode: '16', lat: 36.7333, lng: 3.2844, type: 'depot' },
  { name: 'Alger (Port / Centre)', wilaya: 'Alger', wilayaCode: '16', lat: 36.7538, lng: 3.0588, type: 'port' },
  { name: 'Baraki (Plateforme Logistique)', wilaya: 'Alger', wilayaCode: '16', lat: 36.6644, lng: 3.0944, type: 'depot' },
  { name: 'Arzew (Raffinerie / Pétrochimie)', wilaya: 'Oran', wilayaCode: '31', lat: 35.8569, lng: -0.3153, type: 'industrial' },
  { name: 'Oran (Port / El Kerma)', wilaya: 'Oran', wilayaCode: '31', lat: 35.6987, lng: -0.6349, type: 'port' },
  { name: 'Hassi Messaoud (Base Sonatrach)', wilaya: 'Ouargla', wilayaCode: '30', lat: 31.6804, lng: 6.0728, type: 'oil_hub' },
  { name: 'Ouargla (Centre / Haoud El Hamra)', wilaya: 'Ouargla', wilayaCode: '30', lat: 31.9530, lng: 5.3300, type: 'oil_hub' },
  { name: 'Skikda (Port Pétrolier / GNL)', wilaya: 'Skikda', wilayaCode: '21', lat: 36.8787, lng: 6.9063, type: 'port' },
  { name: 'Annaba (Port / Complexe El Hadjar)', wilaya: 'Annaba', wilayaCode: '23', lat: 36.9000, lng: 7.7667, type: 'port' },
  { name: 'Bejaia (Port Commercial / Agro)', wilaya: 'Bejaia', wilayaCode: '06', lat: 36.7558, lng: 5.0843, type: 'port' },
  { name: 'Constantine (Zone Didouche / Oued Hamimime)', wilaya: 'Constantine', wilayaCode: '25', lat: 36.3650, lng: 6.6147, type: 'industrial' },
  { name: 'Sétif (Zone Industrielle Ain Arnat)', wilaya: 'Sétif', wilayaCode: '19', lat: 36.1911, lng: 5.4137, type: 'industrial' },
  { name: 'Bordj Bou Arreridj (Pôle Électronique)', wilaya: 'Bordj Bou Arreridj', wilayaCode: '34', lat: 36.0732, lng: 4.7611, type: 'industrial' },
  { name: 'Blida (Zone Agroalimentaire Benboulaid)', wilaya: 'Blida', wilayaCode: '09', lat: 36.4700, lng: 2.8300, type: 'industrial' },
  { name: 'Djelfa (Carrefour Nord-Sud)', wilaya: 'Djelfa', wilayaCode: '17', lat: 34.6728, lng: 3.2630, type: 'hub' },
  { name: 'Ghardaia (Zone Metlili / Bounoura)', wilaya: 'Ghardaia', wilayaCode: '47', lat: 32.4909, lng: 3.6735, type: 'hub' },
  { name: 'Biskra (Zone Agro-datte / Ciment)', wilaya: 'Biskra', wilayaCode: '07', lat: 34.8504, lng: 5.7280, type: 'industrial' },
  { name: 'Laghouat (Pôle Énergie)', wilaya: 'Laghouat', wilayaCode: '03', lat: 33.8000, lng: 2.8651, type: 'hub' },
  { name: 'In Salah (Base Sonatrach)', wilaya: 'In Salah', wilayaCode: '53', lat: 27.1935, lng: 2.4607, type: 'oil_hub' },
  { name: 'Tamanrasset (Hub Grand Sud)', wilaya: 'Tamanrasset', wilayaCode: '11', lat: 22.7850, lng: 5.5228, type: 'hub' },
  { name: 'Adrar (Pôle Cimentier & Énergie)', wilaya: 'Adrar', wilayaCode: '01', lat: 27.8743, lng: -0.2939, type: 'hub' },
  { name: 'Tindouf (Gara Djebilet)', wilaya: 'Tindouf', wilayaCode: '37', lat: 27.6711, lng: -8.1474, type: 'mining' },
  { name: 'Bechar (Zone Minerve)', wilaya: 'Bechar', wilayaCode: '08', lat: 31.6167, lng: -2.2167, type: 'hub' },
  { name: 'Tlemcen (Maghnia / Frontière)', wilaya: 'Tlemcen', wilayaCode: '13', lat: 34.8783, lng: -1.3150, type: 'hub' },
  { name: 'Mostaganem (Port)', wilaya: 'Mostaganem', wilayaCode: '27', lat: 35.9312, lng: 0.0892, type: 'port' },
  { name: 'Chlef (Zone Industrielle Oued Sly)', wilaya: 'Chlef', wilayaCode: '02', lat: 36.1652, lng: 1.3345, type: 'industrial' },
  { name: 'Batna (Zone Ain Yagout)', wilaya: 'Batna', wilayaCode: '05', lat: 35.5559, lng: 6.1741, type: 'industrial' },
  { name: 'Tebessa (Mines Phosphate)', wilaya: 'Tebessa', wilayaCode: '12', lat: 35.4042, lng: 8.1242, type: 'mining' },
  { name: 'El Oued (Guemar)', wilaya: 'El Oued', wilayaCode: '39', lat: 33.3683, lng: 6.8674, type: 'hub' },
  { name: 'Touggourt (Plateforme Logistique)', wilaya: 'Touggourt', wilayaCode: '55', lat: 33.1064, lng: 6.0636, type: 'hub' },
  { name: 'Tiaret (Zone SNVI / Usine)', wilaya: 'Tiaret', wilayaCode: '14', lat: 35.3710, lng: 1.3169, type: 'industrial' },
  { name: 'Mascara (Sig)', wilaya: 'Mascara', wilayaCode: '29', lat: 35.3967, lng: 0.1403, type: 'hub' },
  { name: 'Sidi Bel Abbes', wilaya: 'Sidi Bel Abbes', wilayaCode: '22', lat: 35.1899, lng: -0.6308, type: 'hub' },
  { name: 'Jijel (Port Djen Djen)', wilaya: 'Jijel', wilayaCode: '18', lat: 36.8206, lng: 5.7667, type: 'port' },
  { name: 'Boumerdes (Zone Zemmouri)', wilaya: 'Boumerdes', wilayaCode: '35', lat: 36.7664, lng: 3.4772, type: 'industrial' },
  { name: 'Bouira (Oued El Berdi)', wilaya: 'Bouira', wilayaCode: '10', lat: 36.3749, lng: 3.9020, type: 'industrial' },
  { name: 'Relizane (Sidi Khettab)', wilaya: 'Relizane', wilayaCode: '48', lat: 35.7400, lng: 0.5500, type: 'industrial' },
  { name: 'Ain Defla (Khemis Miliana)', wilaya: 'Ain Defla', wilayaCode: '44', lat: 36.2619, lng: 1.9681, type: 'hub' },
  { name: 'Medea (Berrouaghia)', wilaya: 'Medea', wilayaCode: '26', lat: 36.2642, lng: 2.7539, type: 'hub' },
  { name: 'Saida', wilaya: 'Saida', wilayaCode: '20', lat: 34.8303, lng: 0.1517, type: 'hub' },
  { name: 'Guelma', wilaya: 'Guelma', wilayaCode: '24', lat: 36.4621, lng: 7.4261, type: 'hub' },
  { name: 'Souk Ahras', wilaya: 'Souk Ahras', wilayaCode: '41', lat: 35.2833, lng: 7.9500, type: 'hub' },
  { name: 'El Tarf', wilaya: 'El Tarf', wilayaCode: '36', lat: 36.7672, lng: 8.3138, type: 'hub' },
  { name: 'Mila', wilaya: 'Mila', wilayaCode: '43', lat: 36.4503, lng: 6.2644, type: 'hub' },
  { name: 'Khenchela', wilaya: 'Khenchela', wilayaCode: '40', lat: 35.4358, lng: 7.1433, type: 'hub' },
  { name: 'Naama (Mecheria)', wilaya: 'Naama', wilayaCode: '45', lat: 33.2667, lng: -0.3167, type: 'hub' },
  { name: 'El Bayadh', wilaya: 'El Bayadh', wilayaCode: '32', lat: 33.6833, lng: 1.0167, type: 'hub' },
  { name: 'Illizi', wilaya: 'Illizi', wilayaCode: '33', lat: 26.4833, lng: 8.4667, type: 'hub' },
  { name: 'Djanet', wilaya: 'Djanet', wilayaCode: '56', lat: 24.5550, lng: 9.4850, type: 'hub' },
  { name: 'El Meniaa', wilaya: 'El Meniaa', wilayaCode: '58', lat: 30.5833, lng: 2.8833, type: 'hub' }
];

// Helper: Compute real-time fleet & driver availability with complete logistics possibilities
let _availCacheData = null;
let _availCacheAt = 0;
let _availInFlight = null;

async function computeFleetAvailability(forceFresh = false) {
  if (!forceFresh && _availCacheData && (Date.now() - _availCacheAt) < 8000) return _availCacheData;
  if (!forceFresh && _availInFlight) return _availInFlight;
  _availInFlight = _computeFleetAvailabilityImpl().then((data) => {
    _availCacheData = data;
    _availCacheAt = Date.now();
    return data;
  }).finally(() => { _availInFlight = null; });
  return _availInFlight;
}

async function _computeFleetAvailabilityImpl() {
  const [trucks, drivers, trailers, activeZoneOps, activeRepairOrders, activeDecouchages, activeMissions] = await Promise.all([
    Truck.find({}).lean(),
    Driver.find({}).lean(),
    Trailer.find({}).lean(),
    ZoneOperation.find({ status: { $in: ['in_progress', 'active', 'en_cours'] } }).lean().catch(() => []),
    RepairOrder.find({ status: { $in: ['en_cours', 'En cours', 'Diagnostic', 'En attente pièces', 'attente_pieces'] } }).lean().catch(() => []),
    Decouchage.find({}).sort({ date: -1 }).limit(100).lean().catch(() => []),
    FleetAssignmentHistory.find({ status: 'active', eventType: 'mission_start' }).lean().catch(() => [])
  ]);

  const missionByTruck = new Map();
  const missionByDriver = new Map();
  for (const m of activeMissions) {
    if (m.truckDeviceId) missionByTruck.set(String(m.truckDeviceId), m);
    if (m.driverId) missionByDriver.set(String(m.driverId), m);
  }

  const driverByTruck = new Map();
  const driverById = new Map();
  for (const d of drivers) {
    if (d.driverId) driverById.set(String(d.driverId), d);
    if (d._id) driverById.set(String(d._id), d);
    if (d.assignedTruckDeviceId) driverByTruck.set(String(d.assignedTruckDeviceId), d);
  }

  const trailerByTruck = new Map();
  for (const tr of trailers) {
    if (tr.attachedTruckDeviceId) trailerByTruck.set(String(tr.attachedTruckDeviceId), tr);
  }

  const items = [];
  const counts = {
    total: 0,
    mission: 0,
    disponible: 0,
    sans_chauffeur: 0,
    maintenance: 0,
    panne: 0,
    repos: 0,
    recup: 0,
    conge: 0,
    chargement: 0,
    attente_ordre: 0,
    reserve: 0
  };

  const now = Date.now();
  for (const t of trucks) {
    const did = String(t.deviceId || '');
    if (!did) continue;
    counts.total++;

    const assignedDriver = driverByTruck.get(did) || (t.driverName ? { name: t.driverName, phone: t.driverPhone, situation: t.situation } : null);
    const assignedTrailer = trailerByTruck.get(did) || (t.trailer ? { immatriculation: t.trailer, type: t.trailerType || 'Plateau' } : null);
    const activeMission = missionByTruck.get(did) || (assignedDriver?.id ? missionByDriver.get(String(assignedDriver.id)) : null);

    const speed = Number(t.speed) || 0;
    const isMoving = speed >= 1;
    const hasActiveZone = activeZoneOps.some(o => String(o.deviceId) === did || (o.truckName && o.truckName === t.truckName));
    const hasActiveRepair = activeRepairOrders.some(r => String(r.deviceId) === did || (r.truckName && r.truckName === t.truckName));
    
    const recentDecouchage = activeDecouchages.find(d => {
      const matchTruck = String(d.deviceId) === did || (d.truckName && d.truckName === t.truckName);
      if (!matchTruck) return false;
      const dDate = new Date(d.date).getTime();
      return (now - dDate) < 18 * 3600 * 1000;
    });

    const isAtBase = t.zone && (t.zone.toLowerCase().includes('base') || t.zone.toLowerCase().includes('parc') || t.zone.toLowerCase().includes('depot'));

    let situation = 'disponible';
    let situationLabel = 'Disponible au Parc';
    let situationBadge = 'badge-disponible';
    let situationColor = '#0284c7';

    // ── 1. Panne / Hors Service (Haute priorité) ──
    if (t.situation === 'panne' || t.situation === 'hors_service') {
      situation = 'panne';
      situationLabel = 'En Panne / Immobilisé';
      situationBadge = 'badge-panne';
      situationColor = '#ef4444';
      counts.panne++;
    }
    // ── 2. Maintenance / Révision Atelier ──
    else if (hasActiveRepair || t.situation === 'maintenance') {
      situation = 'maintenance';
      situationLabel = 'En Maintenance';
      situationBadge = 'badge-maintenance';
      situationColor = '#f59e0b';
      counts.maintenance++;
    }
    // ── 3. Véhicule de Réserve ──
    else if (t.situation === 'reserve') {
      situation = 'reserve';
      situationLabel = 'Véhicule de Réserve';
      situationBadge = 'badge-reserve';
      situationColor = '#71717a';
      counts.reserve++;
    }
    // ── 4. Chargement / Déchargement à Quai ──
    else if (t.situation === 'chargement') {
      situation = 'chargement';
      situationLabel = 'En Chargement / Quai';
      situationBadge = 'badge-chargement';
      situationColor = '#eab308';
      counts.chargement++;
    }
    // ── 5. Statut Administratif Chauffeur (Recup, Congé, Maladie, Formation, Suspendu) ──
    else if (assignedDriver && ['recup', 'conge', 'maladie', 'formation', 'suspendu'].includes(assignedDriver.situation)) {
      if (assignedDriver.situation === 'recup') {
        situation = 'recup';
        situationLabel = 'En Récupération';
        situationBadge = 'badge-recup';
        situationColor = '#06b6d4';
        counts.recup++;
      } else if (assignedDriver.situation === 'conge') {
        situation = 'conge';
        situationLabel = 'En Congé';
        situationBadge = 'badge-conge';
        situationColor = '#64748b';
        counts.conge++;
      } else if (assignedDriver.situation === 'maladie') {
        situation = 'maladie';
        situationLabel = 'Arrêt Maladie';
        situationBadge = 'badge-maladie';
        situationColor = '#e11d48';
        counts.conge++;
      } else if (assignedDriver.situation === 'formation') {
        situation = 'formation';
        situationLabel = 'En Formation';
        situationBadge = 'badge-formation';
        situationColor = '#6366f1';
        counts.conge++;
      } else if (assignedDriver.situation === 'suspendu') {
        situation = 'suspendu';
        situationLabel = 'Suspendu';
        situationBadge = 'badge-suspendu';
        situationColor = '#475569';
        counts.conge++;
      }
    }
    // ── 6. Sans Chauffeur Assigné (camion stationné) ──
    else if (!assignedDriver || (!assignedDriver.name && !assignedDriver.id)) {
      situation = 'sans_chauffeur';
      situationLabel = 'Sans Chauffeur';
      situationBadge = 'badge-sans-chauffeur';
      situationColor = '#f97316';
      counts.sans_chauffeur++;
    }
    // ── 7. En Route / En Mission (vitesse >= 1 ou zone en cours ou mission active) ──
    else if (isMoving || hasActiveZone || activeMission) {
      situation = 'mission';
      const destText = activeMission?.destination ? ` → ${activeMission.destination}` : '';
      situationLabel = isMoving ? `En Route (${speed} km/h)${destText}` : `En Mission${destText}`;
      situationBadge = 'badge-mission';
      situationColor = '#10b981';
      counts.mission++;
    }
    // ── 8. En Découchage / Repos Chauffeur ──
    else if (recentDecouchage || assignedDriver.situation === 'repos') {
      situation = 'repos';
      situationLabel = 'En Découchage / Repos';
      situationBadge = 'badge-repos';
      situationColor = '#8b5cf6';
      counts.repos++;
    }
    // ── 9. En Attente d'Ordre / Fret ──
    else if (t.situation === 'attente_ordre') {
      situation = 'attente_ordre';
      situationLabel = 'En Attente d\'Ordre';
      situationBadge = 'badge-attente';
      situationColor = '#d97706';
      counts.attente_ordre++;
    }
    // ── 10. Disponible au Parc (stationné avec chauffeur prêt) ──
    else if (isAtBase || (!isMoving && speed === 0)) {
      situation = 'disponible';
      situationLabel = 'Disponible au Parc';
      situationBadge = 'badge-disponible';
      situationColor = '#0284c7';
      counts.disponible++;
    } else {
      situation = 'disponible';
      situationLabel = 'Stationné';
      situationBadge = 'badge-disponible';
      situationColor = '#0284c7';
      counts.disponible++;
    }

    items.push({
      deviceId: did,
      truckName: t.truckName || did,
      immatriculation: t.immatriculation || '',
      chassisNumber: t.chassisNumber || '',
      carteNaftal: t.carteNaftal || '',
      driver: assignedDriver ? {
        id: assignedDriver.driverId || assignedDriver._id,
        name: assignedDriver.name,
        phone: assignedDriver.phone || '',
        licenseNumber: assignedDriver.licenseNumber || '',
        licenseExpiry: assignedDriver.licenseExpiry || '',
        licenseCategory: assignedDriver.licenseCategory || 'EC',
        situation: assignedDriver.situation || situation
      } : null,
      trailer: assignedTrailer ? {
        id: assignedTrailer.trailerId || assignedTrailer._id,
        immatriculation: assignedTrailer.immatriculation || t.trailer || '',
        type: assignedTrailer.type || t.trailerType || 'Plateau',
        capacity: assignedTrailer.capacity || '',
        status: assignedTrailer.status || 'attele'
      } : (t.trailer ? { immatriculation: t.trailer, type: t.trailerType || 'Plateau', status: 'attele' } : null),
      activeMission: activeMission ? {
        missionId: activeMission.historyId,
        origin: activeMission.origin,
        originCoords: activeMission.originCoords,
        destination: activeMission.destination,
        destCoords: activeMission.destCoords,
        cargo: activeMission.cargo,
        orderRef: activeMission.orderRef,
        startDate: activeMission.startDate,
        status: activeMission.status
      } : null,
      situation,
      situationLabel,
      situationBadge,
      situationColor,
      speed,
      lat: t.lat || 0,
      lng: t.lng || 0,
      locationCity: t.zone || 'En route',
      lastUpdate: t.lastUpdate || 0,
      odometer: t.odometer || 0,
      fuelLiters: t.lastFuelLiters || 0,
      fuelPercent: t.lastFuelPercent || 0,
      hasActiveMission: !!(hasActiveZone || activeMission),
      hasActiveRepair,
      isMoving
    });
  }

  const assignedDriverIds = new Set(items.filter(i => i.driver?.id).map(i => String(i.driver.id)));
  const unassignedDrivers = drivers.filter(d => !assignedDriverIds.has(String(d.driverId)) && !assignedDriverIds.has(String(d._id)));

  return {
    success: true,
    timestamp: new Date().toISOString(),
    counts,
    items,
    driversCount: drivers.length,
    trailersCount: trailers.length,
    unassignedDriversCount: unassignedDrivers.length
  };
}

// ── GET /api/fleet/availability: Full real-time availability report ──
app.get('/api/fleet/availability', checkAccess, async (req, res) => {
  try {
    const data = await computeFleetAvailability();
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── DRIVERS REST API ───────────────────────────────────────────
app.get('/api/drivers', checkAccess, async (req, res) => {
  try {
    const filter = {};
    if (req.query.situation) filter.situation = req.query.situation;
    if (req.query.search) {
      filter.$or = [
        { name: new RegExp(req.query.search, 'i') },
        { phone: new RegExp(req.query.search, 'i') },
        { licenseNumber: new RegExp(req.query.search, 'i') }
      ];
    }
    const drivers = await Driver.find(filter).sort({ name: 1 }).lean();
    res.json(fmt(drivers));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/drivers/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    const driver = await Driver.findOne({
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { driverId: id }
      ]
    }).lean();
    if (!driver) return res.status(404).json({ error: 'Chauffeur non trouvé' });
    res.json(fmt(driver));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/drivers', checkAccess, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.name) return res.status(400).json({ error: 'Le nom du chauffeur est requis' });
    if (!body.driverId) {
      body.driverId = `DRV-${Date.now().toString().slice(-6)}`;
    }
    body.statusUpdatedAt = new Date();
    const existing = await Driver.findOne({
      $or: [
        { driverId: body.driverId },
        { name: body.name }
      ]
    });
    let doc;
    if (existing) {
      doc = await Driver.findByIdAndUpdate(existing._id, { $set: body }, { new: true });
    } else {
      doc = await Driver.create(body);
    }
    res.json({ success: true, driver: fmt(doc.toObject ? doc.toObject() : doc) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/drivers/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    const filter = { $or: [...(isObjectId ? [{ _id: id }] : []), { driverId: id }] };
    const prev = await Driver.findOne(filter).lean();
    if (!prev) return res.status(404).json({ error: 'Chauffeur non trouvé' });
    const update = Object.assign({}, req.body || {});
    update.statusUpdatedAt = new Date();
    const truckChanged = update.assignedTruckDeviceId !== undefined && String(update.assignedTruckDeviceId || '') !== String(prev.assignedTruckDeviceId || '');
    let targetTruckDoc = null;
    if (truckChanged && update.assignedTruckDeviceId) {
      targetTruckDoc = await Truck.findOne({ deviceId: String(update.assignedTruckDeviceId) }).lean().catch(() => null);
      if (!update.assignedTruckName && targetTruckDoc && targetTruckDoc.truckName) {
        update.assignedTruckName = targetTruckDoc.truckName;
      }
    } else if (truckChanged && !update.assignedTruckDeviceId && update.assignedTruckName === undefined) {
      update.assignedTruckName = '';
    }
    const doc = await Driver.findOneAndUpdate(filter, { $set: update }, { new: true });
    const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
    if (update.situation && update.situation !== prev.situation) {
      const prevSit = prev.situation || 'disponible';
      await FleetAssignmentHistory.create({
        historyId: `DSTAT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
        timestamp: new Date(), startDate: new Date(), eventType: 'status_change',
        entityType: 'driver',
        truckDeviceId: doc.assignedTruckDeviceId || '', truckName: doc.assignedTruckName || '',
        driverId: doc.driverId, driverName: doc.name, driverPhone: doc.phone || '',
        previousSituation: prevSit,
        newSituation: update.situation,
        notes: `Situation chauffeur ${doc.name} : ${prevSit} → ${update.situation}${update.notes ? ' (' + update.notes + ')' : ''}`,
        status: 'completed', performedBy: actor
      }).catch(() => {});
    }
    if (truckChanged) {
      if (prev.assignedTruckDeviceId) {
        await Truck.updateOne({ deviceId: prev.assignedTruckDeviceId }, { $set: { driverId: '', driverName: '', driverPhone: '' } }).catch(() => {});
      }
      if (update.assignedTruckDeviceId) {
        await Truck.updateOne({ deviceId: String(update.assignedTruckDeviceId) }, { $set: { driverId: doc.driverId, driverName: doc.name, driverPhone: doc.phone || '' } }).catch(() => {});
      }
      const fromId = prev.assignedTruckDeviceId || '';
      const fromName = prev.assignedTruckName || fromId;
      const toId = doc.assignedTruckDeviceId || '';
      const toName = doc.assignedTruckName || (targetTruckDoc && targetTruckDoc.truckName) || toId;

      if (toId && targetTruckDoc) {
        const displacedId = targetTruckDoc.driverId ? String(targetTruckDoc.driverId) : '';
        const displacedName = targetTruckDoc.driverName ? String(targetTruckDoc.driverName) : '';
        const hasDisplaced = (displacedId && displacedId !== String(doc.driverId || '')) ||
          (!displacedId && displacedName && displacedName !== String(doc.name || ''));
        if (hasDisplaced) {
          const displacedFilter = displacedId
            ? { driverId: displacedId }
            : { name: displacedName, assignedTruckDeviceId: toId };
          await Driver.updateOne(displacedFilter, { $set: { assignedTruckDeviceId: '', assignedTruckName: '' } }).catch(() => {});
          await FleetAssignmentHistory.create({
            historyId: `SWAP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
            timestamp: new Date(),
            startDate: new Date(),
            eventType: 'swap_driver',
            entityType: 'driver',
            truckDeviceId: toId,
            truckName: toName,
            truckPlate: targetTruckDoc.immatriculation || '',
            fromTruckDeviceId: toId,
            fromTruckName: toName,
            driverId: displacedId,
            driverName: displacedName,
            notes: `Remplacement chauffeur sur ${toName} : ${displacedName || displacedId} → ${doc.name || doc.driverId}`,
            status: 'swapped',
            performedBy: actor
          }).catch(() => {});
        }
      }

      await FleetAssignmentHistory.create({
        historyId: `DMOV-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
        timestamp: new Date(), startDate: new Date(),
        eventType: fromId ? (toId ? 'swap_truck' : 'unassign') : 'assign_driver',
        entityType: 'driver',
        truckDeviceId: toId || fromId,
        truckName: toName || fromName,
        fromTruckDeviceId: fromId,
        fromTruckName: fromName,
        toTruckDeviceId: toId,
        toTruckName: toName,
        driverId: doc.driverId, driverName: doc.name, driverPhone: doc.phone || '',
        notes: fromId && toId
          ? `${doc.name} moved from ${fromName} to ${toName} (Déplacé de ${fromName} vers ${toName})`
          : (toId ? `Affecté au camion ${toName}` : `Désaffecté du camion ${fromName}`),
        status: 'completed', performedBy: actor
      }).catch(() => {});
    }
    res.json({ success: true, driver: fmt(doc.toObject ? doc.toObject() : doc) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/drivers/:id/situation', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const { situation, notes } = req.body || {};
    if (!situation) return res.status(400).json({ error: 'Situation requise' });
    const isObjectId = mongoose.isValidObjectId(id);
    const filter = { $or: [...(isObjectId ? [{ _id: id }] : []), { driverId: id }] };
    const prev = await Driver.findOne(filter).lean();
    if (!prev) return res.status(404).json({ error: 'Chauffeur non trouvé' });
    const doc = await Driver.findOneAndUpdate(
      filter,
      { $set: { situation, statusUpdatedAt: new Date(), ...(notes ? { notes } : {}) } },
      { new: true }
    );
    const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
    const prevSit = prev.situation || 'disponible';
    await FleetAssignmentHistory.create({
      historyId: `DSTAT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
      timestamp: new Date(), startDate: new Date(), eventType: 'status_change',
      entityType: 'driver',
      truckDeviceId: doc.assignedTruckDeviceId || '', truckName: doc.assignedTruckName || '',
      driverId: doc.driverId, driverName: doc.name, driverPhone: doc.phone || '',
      previousSituation: prevSit,
      newSituation: situation,
      notes: `Situation chauffeur ${doc.name} : ${prevSit} → ${situation}${notes ? ' (' + notes + ')' : ''}`,
      status: 'completed', performedBy: actor
    }).catch(() => {});
    res.json({ success: true, driver: fmt(doc.toObject ? doc.toObject() : doc) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/drivers/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    const filter = { $or: [...(isObjectId ? [{ _id: id }] : []), { driverId: id }] };
    const doc = await Driver.findOne(filter).lean();
    if (doc) {
      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
      if (doc.assignedTruckDeviceId) {
        await Truck.findOneAndUpdate(
          { deviceId: doc.assignedTruckDeviceId },
          { $set: { driverId: '', driverName: '', driverPhone: '' } }
        ).catch(() => {});
      }
      await FleetAssignmentHistory.create({
        historyId: `DREM-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
        timestamp: new Date(),
        startDate: new Date(),
        endDate: new Date(),
        eventType: 'driver_removed',
        entityType: 'driver',
        truckDeviceId: doc.assignedTruckDeviceId || '',
        truckName: doc.assignedTruckName || '',
        fromTruckDeviceId: doc.assignedTruckDeviceId || '',
        fromTruckName: doc.assignedTruckName || '',
        driverId: doc.driverId || String(doc._id || ''),
        driverName: doc.name || '',
        driverPhone: doc.phone || '',
        previousSituation: doc.situation || '',
        newSituation: 'removed',
        notes: `Chauffeur supprimé : ${doc.name || doc.driverId}${doc.assignedTruckName ? ` (désaffecté de ${doc.assignedTruckName})` : ''}`,
        status: 'completed',
        performedBy: actor
      }).catch(() => {});
      await Driver.findOneAndDelete({ _id: doc._id });
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── TRAILERS REST API ──────────────────────────────────────────
app.get('/api/trailers/stats', checkAccess, async (req, res) => {
  try {
    const [statusAgg, typeAgg, rentalAgg, inspectionAgg] = await Promise.all([
      Trailer.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Trailer.aggregate([
        { $group: { _id: '$type', count: { $sum: 1 } } }
      ]),
      Trailer.aggregate([
        { $group: {
          _id: null,
          total: { $sum: 1 },
          rented: { $sum: { $cond: ['$isRented', 1, 0] } },
          owned: { $sum: { $cond: ['$isRented', 0, 1] } },
          avgPayload: { $avg: '$payloadTon' },
          totalKm: { $sum: '$totalKm' },
          avgAge: { $avg: '$yearOfManufacture' }
        }}
      ]),
      Trailer.countDocuments({
        nextInspectionDate: { $lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) }
      })
    ]);
    const byStatus = {};
    statusAgg.forEach(s => { byStatus[s._id || 'unknown'] = s.count; });
    const byType = {};
    typeAgg.forEach(t => { byType[t._id || 'unknown'] = t.count; });
    const summary = rentalAgg[0] || { total: 0, rented: 0, owned: 0, avgPayload: 0, totalKm: 0, avgAge: 0 };
    const expiredInsurance = await Trailer.countDocuments({
      insuranceExpiry: { $lte: new Date() }
    });
    res.json({
      total: summary.total,
      byStatus,
      byType,
      rented: summary.rented,
      owned: summary.owned,
      avgPayloadTon: Math.round((summary.avgPayload || 0) * 100) / 100,
      totalKmAllTrailers: summary.totalKm,
      inspectionDueSoon: inspectionAgg,
      expiredInsurance
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/trailers/bulk', checkAccess, async (req, res) => {
  try {
    const items = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Un tableau de remorques est requis' });
    }
    const results = { created: 0, updated: 0, errors: [] };
    for (const item of items) {
      try {
        if (!item.immatriculation) {
          results.errors.push({ item, error: 'Immatriculation requise' });
          continue;
        }
        if (!item.trailerId) {
          item.trailerId = item.immatriculation.replace(/\s+/g, '-').toUpperCase();
        }
        const existing = await Trailer.findOne({ immatriculation: item.immatriculation });
        if (existing) {
          await Trailer.findByIdAndUpdate(existing._id, { $set: item });
          results.updated++;
        } else {
          await Trailer.create(item);
          results.created++;
        }
      } catch (err) {
        results.errors.push({ immatriculation: item.immatriculation, error: err.message });
      }
    }
    res.json({ success: true, ...results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/trailers', checkAccess, async (req, res) => {
  try {
    const trailers = await Trailer.find({}).sort({ immatriculation: 1 }).lean();
    res.json(fmt(trailers));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/trailers/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    const trailer = await Trailer.findOne({
      $or: [...(isObjectId ? [{ _id: id }] : []), { trailerId: id }, { immatriculation: id }]
    }).lean();
    if (!trailer) return res.status(404).json({ error: 'Remorque non trouvée' });
    const attachmentHistory = await FleetAssignmentHistory.find({
      trailerPlate: trailer.immatriculation
    }).sort({ timestamp: -1 }).limit(20).lean();
    res.json(fmt({ ...trailer, attachmentHistory: fmt(attachmentHistory) }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/trailers', checkAccess, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.immatriculation) return res.status(400).json({ error: 'Immatriculation requise' });
    if (!body.trailerId) {
      body.trailerId = body.immatriculation.replace(/\s+/g, '-').toUpperCase();
    }
    const existing = await Trailer.findOne({
      $or: [{ trailerId: body.trailerId }, { immatriculation: body.immatriculation }]
    });
    let doc;
    if (existing) {
      doc = await Trailer.findByIdAndUpdate(existing._id, { $set: body }, { new: true });
    } else {
      doc = await Trailer.create(body);
    }
    res.json({ success: true, trailer: fmt(doc.toObject ? doc.toObject() : doc) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/trailers/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const isObjectId = mongoose.isValidObjectId(id);
    const doc = await Trailer.findOneAndDelete({
      $or: [...(isObjectId ? [{ _id: id }] : []), { trailerId: id }]
    });
    if (doc && doc.attachedTruckDeviceId) {
      await Truck.findOneAndUpdate(
        { deviceId: doc.attachedTruckDeviceId },
        { $unset: { trailer: 1, trailerType: 1 } }
      ).catch(() => {});
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/trailers/:id', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body || {};
    const isObjectId = mongoose.isValidObjectId(id);
    const trailer = await Trailer.findOne({
      $or: [...(isObjectId ? [{ _id: id }] : []), { trailerId: id }, { immatriculation: id }]
    });
    if (!trailer) return res.status(404).json({ error: 'Remorque non trouvée' });
    const prevStatus = trailer.status || '';
    const prevTruckId = trailer.attachedTruckDeviceId || '';
    const prevTruckName = trailer.attachedTruckName || '';
    Object.keys(body).forEach(key => {
      if (key !== '_id') trailer[key] = body[key];
    });
    await trailer.save();

    const newStatus = trailer.status || '';
    const newTruckId = trailer.attachedTruckDeviceId || '';
    const newTruckName = trailer.attachedTruckName || '';
    const statusChanged = body.status !== undefined && newStatus !== prevStatus;
    const truckChanged = (body.attachedTruckDeviceId !== undefined && String(newTruckId) !== String(prevTruckId))
      || (body.attachedTruckName !== undefined && String(newTruckName) !== String(prevTruckName));

    if (statusChanged || truckChanged) {
      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
      const moveNote = truckChanged
        ? (prevTruckName && newTruckName
          ? `Remorque ${trailer.immatriculation} moved from ${prevTruckName} to ${newTruckName} (Déplacée de ${prevTruckName} vers ${newTruckName})`
          : (newTruckName ? `Remorque ${trailer.immatriculation} attelée à ${newTruckName}` : `Remorque ${trailer.immatriculation} dételée de ${prevTruckName}`))
        : '';
      const statusNote = statusChanged
        ? `Statut remorque ${trailer.immatriculation} : ${prevStatus || 'inconnu'} → ${newStatus}`
        : '';
      await FleetAssignmentHistory.create({
        historyId: `TRL-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
        timestamp: new Date(),
        startDate: new Date(),
        eventType: truckChanged && !statusChanged ? 'swap_trailer' : 'status_change',
        entityType: 'trailer',
        trailerId: trailer.trailerId || '',
        trailerPlate: trailer.immatriculation || '',
        trailerType: trailer.type || '',
        truckDeviceId: newTruckId || prevTruckId || '',
        truckName: newTruckName || prevTruckName || '',
        fromTruckDeviceId: prevTruckId,
        fromTruckName: prevTruckName,
        toTruckDeviceId: newTruckId,
        toTruckName: newTruckName,
        previousSituation: prevStatus,
        newSituation: newStatus,
        notes: [statusNote, moveNote].filter(Boolean).join(' · '),
        status: 'completed',
        performedBy: actor
      }).catch(() => {});
    }

    res.json({ success: true, trailer: fmt(trailer.toObject()) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── ATOMIC FLEET ASSIGNMENT API ────────────────────────────────
app.post('/api/fleet/assign', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, driverId, driverName, driverPhone, trailerId, trailerImmatriculation, trailerType } = req.body || {};
    if (!deviceId && !truckName) return res.status(400).json({ error: 'deviceId ou truckName requis' });

    const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
    const truckFilter = deviceId ? { deviceId: String(deviceId) } : { truckName: String(truckName) };
    const prevTruck = await Truck.findOne(truckFilter).lean();

    let drvFilter = null;
    let prevDriverDoc = null;
    if (driverId || driverName) {
      const orClauses = [];
      if (driverId) {
        orClauses.push({ driverId: String(driverId) });
        if (mongoose.isValidObjectId(driverId)) orClauses.push({ _id: driverId });
      }
      if (driverName) {
        const rxName = new RegExp('^' + String(driverName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
        orClauses.push({ name: rxName });
      }
      drvFilter = orClauses.length === 1 ? orClauses[0] : { $or: orClauses };
      prevDriverDoc = await Driver.findOne(drvFilter).lean();
    }
    const oldTruckDeviceId = prevDriverDoc && prevDriverDoc.assignedTruckDeviceId ? String(prevDriverDoc.assignedTruckDeviceId) : '';
    const oldTruckName = (prevDriverDoc && prevDriverDoc.assignedTruckName) || oldTruckDeviceId || '';
    const effectiveDriverId = (prevDriverDoc && prevDriverDoc.driverId) || driverId || '';
    const effectiveDriverName = (prevDriverDoc && prevDriverDoc.name) || driverName || '';
    const effectiveDriverPhone = driverPhone !== undefined ? driverPhone : (prevDriverDoc && prevDriverDoc.phone);

    const truckUpdate = {};
    if (driverId !== undefined || driverName !== undefined) {
      truckUpdate.driverId = effectiveDriverId;
      truckUpdate.driverName = effectiveDriverName;
      if (effectiveDriverPhone !== undefined) truckUpdate.driverPhone = effectiveDriverPhone;
    }
    if (trailerImmatriculation !== undefined) truckUpdate.trailer = trailerImmatriculation;
    else if (trailerId !== undefined) truckUpdate.trailer = trailerId;
    if (trailerType !== undefined) truckUpdate.trailerType = trailerType;

    const truck = await Truck.findOneAndUpdate(truckFilter, { $set: truckUpdate }, { new: true, upsert: true });

    const isDriverMove = !!(oldTruckDeviceId && oldTruckDeviceId !== String(truck.deviceId));
    if (isDriverMove) {
      await Truck.updateOne({ deviceId: oldTruckDeviceId }, { $set: { driverId: '', driverName: '', driverPhone: '' } }).catch(() => {});
    }

    const incomingDrvId = effectiveDriverId;
    const incomingDrvName = effectiveDriverName;
    const hasDisplacedDriver = !!(
      (driverId || driverName) &&
      prevTruck &&
      ((prevTruck.driverId && String(prevTruck.driverId) !== String(incomingDrvId)) ||
       (prevTruck.driverName && prevTruck.driverName !== incomingDrvName))
    );
    if (hasDisplacedDriver) {
      const displacedFilter = prevTruck.driverId
        ? { driverId: prevTruck.driverId }
        : { name: prevTruck.driverName, assignedTruckDeviceId: truck.deviceId };
      await Driver.updateOne(displacedFilter, { $set: { assignedTruckDeviceId: '', assignedTruckName: '' } }).catch(() => {});
      await FleetAssignmentHistory.create({
        historyId: `SWAP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: new Date(),
        startDate: new Date(),
        eventType: 'swap_driver',
        entityType: 'driver',
        truckDeviceId: truck.deviceId,
        truckName: truck.truckName,
        truckPlate: truck.immatriculation || '',
        fromTruckDeviceId: truck.deviceId,
        fromTruckName: truck.truckName,
        driverId: prevTruck.driverId || '',
        driverName: prevTruck.driverName || '',
        notes: `Remplacement chauffeur sur ${truck.truckName} : ${prevTruck.driverName || prevTruck.driverId} → ${incomingDrvName || incomingDrvId}`,
        status: 'swapped',
        performedBy: actor
      }).catch(() => {});
    }

    // Link Driver
    let driverDoc = null;
    if (drvFilter) {
      driverDoc = await Driver.findOneAndUpdate(
        drvFilter,
        {
          $set: {
            assignedTruckDeviceId: truck.deviceId,
            assignedTruckName: truck.truckName,
            assignedTrailer: truck.trailer || '',
            ...(driverPhone ? { phone: driverPhone } : {})
          }
        },
        { new: true }
      );
    }

    // Link Trailer
    let trailerDoc = null;
    const trailerKey = trailerImmatriculation || trailerId;
    if (trailerKey) {
      trailerDoc = await Trailer.findOneAndUpdate(
        { $or: [{ trailerId: trailerKey }, { immatriculation: trailerKey }] },
        {
          $set: {
            attachedTruckDeviceId: truck.deviceId,
            attachedTruckName: truck.truckName,
            status: 'attele',
            lastAttachedDriverName: driverDoc?.name || driverName || '',
            ...(trailerType ? { type: trailerType } : {})
          }
        },
        { new: true }
      );
    }

    // 📜 Log assignment / truck-move event to immutable history ledger
    const finalDrvName = driverDoc?.name || incomingDrvName || 'Chauffeur';
    const histEntry = {
      historyId: `HIST-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date(),
      startDate: new Date(),
      eventType: isDriverMove ? 'swap_truck' : ((driverId || driverName) ? 'assign_driver' : 'assignment'),
      entityType: (driverId || driverName) ? 'driver' : 'trailer',
      truckDeviceId: truck.deviceId,
      truckName: truck.truckName,
      truckPlate: truck.immatriculation || '',
      ...(isDriverMove ? { fromTruckDeviceId: oldTruckDeviceId, fromTruckName: oldTruckName } : {}),
      toTruckDeviceId: truck.deviceId,
      toTruckName: truck.truckName,
      driverId: driverDoc?.driverId || driverId || '',
      driverName: driverDoc?.name || driverName || '',
      driverPhone: driverDoc?.phone || driverPhone || '',
      trailerId: trailerDoc?.trailerId || trailerId || '',
      trailerPlate: trailerDoc?.immatriculation || trailerImmatriculation || '',
      trailerType: trailerDoc?.type || trailerType || '',
      notes: req.body?.notes || (isDriverMove
        ? `${finalDrvName} moved from ${oldTruckName} to ${truck.truckName} (Déplacé de ${oldTruckName} vers ${truck.truckName})`
        : `Affectation: ${finalDrvName} ↔ ${truck.truckName || truck.deviceId}`),
      status: isDriverMove ? 'completed' : 'active',
      performedBy: actor
    };
    await FleetAssignmentHistory.create(histEntry).catch(() => {});

    res.json({
      success: true,
      truck: fmt([truck])[0],
      driver: driverDoc ? fmt(driverDoc.toObject ? driverDoc.toObject() : driverDoc) : null,
      trailer: trailerDoc ? fmt(trailerDoc.toObject ? trailerDoc.toObject() : trailerDoc) : null,
      historyId: histEntry.historyId
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/fleet/unassign', checkAccess, async (req, res) => {
  try {
    const { deviceId, unassignDriver, unassignTrailer } = req.body || {};
    if (!deviceId) return res.status(400).json({ error: 'deviceId requis' });
    
    const unset = {};
    if (unassignDriver) {
      unset.driverId = 1; unset.driverName = 1; unset.driverPhone = 1;
      await Driver.updateMany({ assignedTruckDeviceId: String(deviceId) }, { $unset: { assignedTruckDeviceId: 1, assignedTruckName: 1, assignedTrailer: 1 } });
    }
    if (unassignTrailer) {
      unset.trailer = 1; unset.trailerType = 1;
      await Trailer.updateMany({ attachedTruckDeviceId: String(deviceId) }, { $unset: { attachedTruckDeviceId: 1, attachedTruckName: 1 }, $set: { status: 'disponible' } });
    }

    const truck = await Truck.findOneAndUpdate({ deviceId: String(deviceId) }, { $unset: unset }, { new: true });

    // 📜 Log unassign event to history ledger
    await FleetAssignmentHistory.create({
      historyId: `HIST-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random()*1000)}`,
      timestamp: new Date(),
      startDate: new Date(),
      endDate: new Date(),
      eventType: 'unassign',
      truckDeviceId: String(deviceId),
      truckName: truck?.truckName || '',
      notes: `Détachement ${unassignDriver ? 'Chauffeur' : ''} ${unassignTrailer ? 'Remorque' : ''}`.trim(),
      status: 'completed'
    }).catch(() => {});

    res.json({ success: true, truck: truck ? fmt([truck])[0] : null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── GET /api/fleet/hubs: Algerian Logistics Hubs Directory ────
app.get('/api/fleet/hubs', checkAccess, (req, res) => {
  res.json({ success: true, hubs: ALGERIA_LOGISTICS_HUBS });
});

// ── POST /api/fleet/missions: Dispatch / Plan Mission with Destination & Route ────
app.post('/api/fleet/missions', checkAccess, async (req, res) => {
  try {
    const {
      driverId, driverName, truckDeviceId, truckName, trailerId, trailerPlate, trailerType,
      origin, destination, cargo, orderRef, notes, departureDate, originCoords, destCoords,
      clientId, clientName, finalClientId, finalClientName, legs, waypoints,
      estimatedDistanceKm, estimatedFuelL, estimatedCostDA, routeGeometry
    } = req.body || {};

    if (!driverId && !driverName && !truckDeviceId && !truckName) {
      return res.status(400).json({ error: 'Chauffeur ou Camion requis pour la mission' });
    }
    if (!origin || !destination) {
      return res.status(400).json({ error: 'Origine et Destination requises' });
    }

    const resolveCoords = (placeName, explicit) => {
      if (explicit && typeof explicit.lat === 'number' && typeof explicit.lng === 'number') return explicit;
      if (!placeName) return { lat: 36.75, lng: 3.05 };
      const q = String(placeName).toLowerCase().trim();
      const match = ALGERIA_LOGISTICS_HUBS.find(h => 
        q.includes(h.name.toLowerCase()) || q.includes(h.wilaya.toLowerCase()) || h.name.toLowerCase().includes(q)
      );
      if (match) return { lat: match.lat, lng: match.lng };
      return { lat: 36.75, lng: 3.05 };
    };

    const finalOriginCoords = resolveCoords(origin, originCoords);
    const finalDestCoords = resolveCoords(destination, destCoords);

    let truckDoc = null;
    if (truckDeviceId || truckName) {
      truckDoc = await Truck.findOne({ $or: [{ deviceId: truckDeviceId }, { truckName }] });
    }

    let driverDoc = null;
    if (driverId || driverName) {
      driverDoc = await Driver.findOne({
        $or: [
          ...(driverId ? [{ driverId }, ...(mongoose.isValidObjectId(driverId) ? [{ _id: driverId }] : [])] : []),
          ...(driverName ? [{ name: driverName }] : [])
        ]
      });
    }

    const tDeviceId = truckDoc?.deviceId || truckDeviceId || driverDoc?.assignedTruckDeviceId || '';
    const tName = truckDoc?.truckName || truckName || driverDoc?.assignedTruckName || '';
    const dId = driverDoc?.driverId || driverId || '';
    const dName = driverDoc?.name || driverName || '';
    const dPhone = driverDoc?.phone || '';
    const trPlate = trailerPlate || truckDoc?.trailer || driverDoc?.assignedTrailer || '';

    // Close any previous active mission for this driver or truck
    await FleetAssignmentHistory.updateMany(
      {
        status: 'active',
        eventType: 'mission_start',
        $or: [
          ...(dId ? [{ driverId: dId }] : []),
          ...(tDeviceId ? [{ truckDeviceId: tDeviceId }] : [])
        ]
      },
      { $set: { status: 'completed', endDate: new Date() } }
    );

    const missionId = `MISS-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random()*1000)}`;
    const historyDoc = await FleetAssignmentHistory.create({
      historyId: missionId,
      timestamp: new Date(),
      startDate: departureDate ? new Date(departureDate) : new Date(),
      eventType: 'mission_start',
      truckDeviceId: tDeviceId,
      truckName: tName,
      truckPlate: truckDoc?.immatriculation || '',
      driverId: dId,
      driverName: dName,
      driverPhone: dPhone,
      trailerId: trailerId || '',
      trailerPlate: trPlate,
      trailerType: trailerType || truckDoc?.trailerType || 'Plateau',
      origin,
      originCoords: finalOriginCoords,
      destination,
      destCoords: finalDestCoords,
      cargo: cargo || 'Marchandise générale',
      orderRef: orderRef || `OM-${Date.now().toString().slice(-6)}`,
      startOdometer: truckDoc?.odometer || 0,
      clientId: clientId || '',
      clientName: clientName || '',
      finalClientId: finalClientId || '',
      finalClientName: finalClientName || '',
      estimatedDistanceKm: Number(estimatedDistanceKm) || null,
      estimatedFuelL: Number(estimatedFuelL) || null,
      estimatedCostDA: Number(estimatedCostDA) || null,
      routeGeometry: routeGeometry || null,
      isAutoDetected: false,
      currentPhase: 'en_route',
      legs: Array.isArray(legs || waypoints) && (legs || waypoints).length
        ? (legs || waypoints).map((l, i) => ({
            seq: i + 1, type: l.type || 'stop', zoneName: l.zoneName || l.name || l.location || '',
            clientId: l.clientId || '', clientName: l.clientName || '',
            finalClientId: l.finalClientId || '', finalClientName: l.finalClientName || '',
            lat: Number.isFinite(Number(l.lat)) ? Number(l.lat) : undefined,
            lng: Number.isFinite(Number(l.lng)) ? Number(l.lng) : undefined,
            enteredAt: i === 0 ? new Date() : undefined, note: l.note || ''
          }))
        : [
            { seq: 1, type: 'loading', zoneName: origin, clientId: clientId || '', clientName: clientName || '', lat: finalOriginCoords.lat, lng: finalOriginCoords.lng, enteredAt: new Date(), note: 'Départ planifié' },
            { seq: 2, type: 'delivery', zoneName: destination, clientId: clientId || '', clientName: clientName || '', finalClientId: finalClientId || '', finalClientName: finalClientName || '', lat: finalDestCoords.lat, lng: finalDestCoords.lng, note: 'Destination planifiée' }
          ],
      status: 'active',
      notes: notes || '',
      performedBy: req.user?.username || 'Dispatch'
    });

    if (tDeviceId) {
      await Truck.findOneAndUpdate(
        { deviceId: tDeviceId },
        { 
          $set: { 
            situation: 'mission',
            currentOrigin: origin,
            currentDestination: destination,
            currentCargo: cargo || 'Marchandise générale',
            currentMissionId: missionId
          } 
        }
      );
    }

    if (dId || dName) {
      await Driver.findOneAndUpdate(
        { $or: [{ driverId: dId }, { name: dName }] },
        { 
          $set: { 
            situation: 'mission',
            currentOrigin: origin,
            currentDestination: destination,
            currentCargo: cargo || 'Marchandise générale',
            currentMissionId: missionId,
            statusUpdatedAt: new Date()
          } 
        }
      );
    }

    res.json({ success: true, mission: fmt(historyDoc.toObject ? historyDoc.toObject() : historyDoc) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── GET /api/fleet/missions/live: Active & Recent Multi-Leg Missions ────
app.get('/api/fleet/missions/live', checkAccess, async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));
    const statusFilter = req.query.status ? { status: String(req.query.status) } : {};
    const list = await FleetAssignmentHistory.find({ eventType: 'mission_start', ...statusFilter }).sort({ timestamp: -1 }).limit(limit).lean();
    res.json({ success: true, missions: fmt(list), autoState: AUTO_MISSION_STATE });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── POST /api/fleet/missions/:id/legs: Add intermediate leg (Vidange / Stop / Extra Client) ────
app.post('/api/fleet/missions/:id/legs', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const { type, zoneName, clientId, clientName, finalClientId, finalClientName, lat, lng, note } = req.body || {};
    if (!zoneName) return res.status(400).json({ error: 'Nom de l\'étape (zoneName) requis' });
    const doc = await FleetAssignmentHistory.findOne({ $or: [{ historyId: id }, ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] });
    if (!doc) return res.status(404).json({ error: 'Mission introuvable' });
    if (!Array.isArray(doc.legs)) doc.legs = [];
    doc.legs.push({
      seq: doc.legs.length + 1, type: type || 'stop', zoneName: String(zoneName).trim(),
      clientId: clientId || '', clientName: clientName || '',
      finalClientId: finalClientId || '', finalClientName: finalClientName || '',
      lat: Number.isFinite(Number(lat)) ? Number(lat) : undefined,
      lng: Number.isFinite(Number(lng)) ? Number(lng) : undefined,
      enteredAt: new Date(), note: String(note || '').trim()
    });
    if (type === 'delivery' && zoneName && doc.destination && !doc.destination.includes(zoneName)) {
      doc.destination = `${doc.destination} → ${finalClientName || zoneName}`;
    }
    await doc.save();
    res.json({ success: true, mission: fmt(doc.toObject()) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── POST /api/fleet/missions/:id/complete: Complete Mission ────
app.post('/api/fleet/missions/:id/complete', checkAccess, async (req, res) => {
  try {
    const id = req.params.id;
    const { endOdometer, nextDriverSituation, notes } = req.body || {};
    const hist = await FleetAssignmentHistory.findOneAndUpdate(
      { $or: [{ historyId: id }, ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] },
      { 
        $set: { 
          status: 'completed', 
          endDate: new Date(),
          ...(endOdometer ? { endOdometer: Number(endOdometer) } : {}),
          ...(notes ? { notes } : {})
        } 
      },
      { new: true }
    );

    if (!hist) return res.status(404).json({ error: 'Mission non trouvée' });

    if (hist.truckDeviceId) {
      await Truck.findOneAndUpdate(
        { deviceId: hist.truckDeviceId },
        { 
          $set: { situation: 'disponible' },
          $unset: { currentOrigin: 1, currentDestination: 1, currentCargo: 1, currentMissionId: 1 }
        }
      );
    }

    if (hist.driverId || hist.driverName) {
      const newDriverSit = nextDriverSituation || 'disponible';
      await Driver.findOneAndUpdate(
        { $or: [{ driverId: hist.driverId }, { name: hist.driverName }] },
        { 
          $set: { situation: newDriverSit, statusUpdatedAt: new Date() },
          $unset: { currentOrigin: 1, currentDestination: 1, currentCargo: 1, currentMissionId: 1 }
        }
      );
    }

    res.json({ success: true, mission: fmt(hist.toObject ? hist.toObject() : hist) });
  } catch (e) {
   res.status(500).json({ error: e.message });
  }
});

// ── GET /api/fleet/auto-missions/state: Current auto-mission state per truck ────
app.get('/api/fleet/auto-missions/state', checkAccess, (req, res) => {
  const result = {};
  for (const [deviceId, state] of Object.entries(AUTO_MISSION_STATE)) {
    result[deviceId] = { ...state };
  }
  res.json({ success: true, states: result });
});

// ── POST /api/fleet/auto-missions/confirm: Confirm or reject an auto-mission ────
app.post('/api/fleet/auto-missions/confirm', checkAccess, async (req, res) => {
  try {
    const { deviceId, missionId, confirmed, destination, origin } = req.body;
    if (!deviceId || !missionId) return res.status(400).json({ error: 'deviceId and missionId required' });
    
    if (!confirmed) {
      // User rejected the auto-mission → cancel it
      await FleetAssignmentHistory.findOneAndUpdate(
        { historyId: missionId },
        { $set: { status: 'cancelled', endDate: new Date(), notes: 'Rejetée par utilisateur' } }
      );
      await Truck.findOneAndUpdate({ deviceId }, {
        $set: { situation: 'disponible' },
        $unset: { currentOrigin: 1, currentDestination: 1, currentCargo: 1, currentMissionId: 1 }
      });
      AUTO_MISSION_STATE[deviceId] = { phase: 'idle' };
      return res.json({ success: true, action: 'cancelled' });
    }

    // User confirmed — optionally update destination/origin
    const update = {};
    if (destination) update.destination = destination;
    if (origin) update.origin = origin;
    if (Object.keys(update).length > 0) {
      await FleetAssignmentHistory.findOneAndUpdate({ historyId: missionId }, { $set: update });
    }

    // Save this route as a "saved target" for future autocomplete
    const mission = await FleetAssignmentHistory.findOne({ historyId: missionId }).lean();
    if (mission && mission.origin && mission.destination) {
      const routeKey = `${mission.origin}→${mission.destination}`.toLowerCase();
      if (!SYSTEM_SETTINGS.savedRoutes) SYSTEM_SETTINGS.savedRoutes = [];
      const exists = SYSTEM_SETTINGS.savedRoutes.find(r => r.key === routeKey);
      if (!exists) {
        const newRoute = {
          key: routeKey,
          origin: mission.origin,
          destination: mission.destination,
          originCoords: mission.originCoords,
          destCoords: mission.destCoords,
          usageCount: 1,
          lastUsed: new Date().toISOString()
        };
        SYSTEM_SETTINGS.savedRoutes.push(newRoute);
        await Settings.updateOne({ id: 'global' }, { $push: { savedRoutes: newRoute } }).catch(() => {});
      } else {
        exists.usageCount = (exists.usageCount || 0) + 1;
        exists.lastUsed = new Date().toISOString();
        await Settings.updateOne(
          { id: 'global', 'savedRoutes.key': routeKey },
          { $set: { 'savedRoutes.$.usageCount': exists.usageCount, 'savedRoutes.$.lastUsed': exists.lastUsed } }
        ).catch(() => {});
      }
    }

    res.json({ success: true, action: 'confirmed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── GET /api/fleet/saved-routes: Get saved route targets for autocomplete ────
app.get('/api/fleet/saved-routes', checkAccess, async (req, res) => {
  try {
    const routes = SYSTEM_SETTINGS.savedRoutes || [];
    // Also include client zones as potential destinations
    const clientDestinations = [];
    for (const zone of (SYSTEM_SETTINGS.customLocations || [])) {
      if (zone.clientId) {
        const ctx = resolveZoneClientContext(zone.name);
        if (ctx.clientName) {
          clientDestinations.push({
            name: `${ctx.clientName}${ctx.finalClientName ? ' - ' + ctx.finalClientName : ''} (${zone.name})`,
            zoneName: zone.name,
            clientId: ctx.clientId,
            clientName: ctx.clientName,
            finalClientId: ctx.finalClientId,
            finalClientName: ctx.finalClientName,
            lat: zone.lat,
            lng: zone.lng,
            type: 'client_zone'
          });
        }
      }
    }
    // Include logistics hubs
    const hubDestinations = ALGERIA_LOGISTICS_HUBS.map(h => ({
      name: `${h.name} (${h.wilaya})`,
      lat: h.lat, lng: h.lng,
      type: 'logistics_hub'
    }));
    res.json({
      success: true,
      savedRoutes: routes.sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0)),
      clientDestinations,
      hubDestinations
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── GET /api/fleet/history: Smart Timeline & History Ledger ────
app.get('/api/fleet/history', checkAccess, async (req, res) => {
  try {
    const { driverId, driverName, truckDeviceId, truckName, trailerId, trailerPlate, eventType, status, limit } = req.query;
    const filter = {};
    if (driverId) filter.driverId = driverId;
    if (driverName) filter.driverName = new RegExp(driverName, 'i');
    if (truckDeviceId) filter.truckDeviceId = truckDeviceId;
    if (truckName) filter.truckName = new RegExp(truckName, 'i');
    if (trailerId) filter.trailerId = trailerId;
    if (trailerPlate) filter.trailerPlate = new RegExp(trailerPlate, 'i');
    if (eventType) filter.eventType = eventType;
    if (status) filter.status = status;

    const maxItems = Math.max(1, Math.min(20000, parseInt(limit, 10) || 2000));
    const history = await FleetAssignmentHistory.find(filter)
      .sort({ timestamp: -1 })
      .limit(maxItems)
      .lean();

    res.json({ success: true, count: history.length, items: fmt(history) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── POST /api/fleet/status/truck: Update Truck Operational Situation ────
app.post('/api/fleet/status/truck', checkAccess, async (req, res) => {
  try {
    const { deviceId, situation, notes } = req.body || {};
    if (!deviceId) return res.status(400).json({ error: 'deviceId requis' });
    if (!situation) return res.status(400).json({ error: 'situation requise' });

    const prevTruck = await Truck.findOne({ deviceId: String(deviceId) }).lean();
    if (!prevTruck) return res.status(404).json({ error: 'Camion non trouvé' });

    const truck = await Truck.findOneAndUpdate(
      { deviceId: String(deviceId) },
      { $set: { situation } },
      { new: true }
    );
    if (!truck) return res.status(404).json({ error: 'Camion non trouvé' });

    const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
    const prevSit = prevTruck.situation || 'disponible';
    await FleetAssignmentHistory.create({
      historyId: `STAT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
      timestamp: new Date(),
      startDate: new Date(),
      eventType: 'status_change',
      entityType: 'truck',
      truckDeviceId: truck.deviceId,
      truckName: truck.truckName,
      truckPlate: truck.immatriculation || '',
      driverId: truck.driverId || '',
      driverName: truck.driverName || '',
      previousSituation: prevSit,
      newSituation: situation,
      notes: notes || `Statut camion ${truck.truckName} : ${prevSit} → ${situation}`,
      status: 'completed',
      performedBy: actor
    }).catch(() => {});

    res.json({ success: true, truck: fmt([truck])[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── POST /api/fleet/status/trailer: Update Trailer Operational Status ────
app.post('/api/fleet/status/trailer', checkAccess, async (req, res) => {
  try {
    const { trailerId, status, notes } = req.body || {};
    if (!trailerId) return res.status(400).json({ error: 'trailerId requis' });
    if (!status) return res.status(400).json({ error: 'status requis' });

    const isObjectId = mongoose.isValidObjectId(trailerId);
    const filter = { $or: [...(isObjectId ? [{ _id: trailerId }] : []), { trailerId }, { immatriculation: trailerId }] };
    const prevTrailer = await Trailer.findOne(filter).lean();
    if (!prevTrailer) return res.status(404).json({ error: 'Remorque non trouvée' });

    const trailer = await Trailer.findOneAndUpdate(
      filter,
      { $set: { status, ...(notes ? { notes } : {}) } },
      { new: true }
    );
    if (!trailer) return res.status(404).json({ error: 'Remorque non trouvée' });

    const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Admin';
    const prevSit = prevTrailer.status || '';
    await FleetAssignmentHistory.create({
      historyId: `TSTAT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 999)}`,
      timestamp: new Date(),
      startDate: new Date(),
      eventType: 'status_change',
      entityType: 'trailer',
      trailerId: trailer.trailerId || '',
      trailerPlate: trailer.immatriculation || '',
      trailerType: trailer.type || '',
      truckDeviceId: trailer.attachedTruckDeviceId || '',
      truckName: trailer.attachedTruckName || '',
      fromTruckDeviceId: prevTrailer.attachedTruckDeviceId || '',
      fromTruckName: prevTrailer.attachedTruckName || '',
      toTruckDeviceId: trailer.attachedTruckDeviceId || '',
      toTruckName: trailer.attachedTruckName || '',
      previousSituation: prevSit,
      newSituation: status,
      notes: notes || `Statut remorque ${trailer.immatriculation || trailer.trailerId} : ${prevSit || 'inconnu'} → ${status}`,
      status: 'completed',
      performedBy: actor
    }).catch(() => {});

    res.json({ success: true, trailer: fmt(trailer.toObject ? trailer.toObject() : trailer) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 🔧 FIX: Découchage route with pagination, truck and date filters (F28)
app.get('/api/decouchages', checkAccess, async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(50000, parseInt(req.query.limit, 10) || 5000));
    const filter = {};
    if (req.query.truck) {
      filter.$or = [
        { truckName: new RegExp(req.query.truck, 'i') },
        { deviceId: String(req.query.truck) }
      ];
    }
    if (req.query.startDate || req.query.endDate) {
      filter.date = {};
      if (req.query.startDate) filter.date.$gte = req.query.startDate;
      if (req.query.endDate) filter.date.$lte = req.query.endDate;
    }
    const data = await Decouchage.find(filter).sort({ date: -1 }).limit(limit).lean();
    res.json(fmt(data));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/history', checkAccess, async (req, res) => {
  try {
    const { imei, start, end } = req.query;
    if (!imei) return res.status(400).json({ error: 'imei requis' });
    const safeStart = encodeGpsHistoryBoundary(start);
    const safeEnd = encodeGpsHistoryBoundary(end);
    if (!safeStart || !safeEnd) return res.status(400).json({ error: 'Dates début/fin invalides' });
    const key = getNextGpsKey();
    const url = getGpsUrl(`OBJECT_GET_MESSAGES,${imei},${safeStart},${safeEnd}`, key);
    console.log(`📡 FETCHING HISTORY (Key ...${key.slice(-6)}):`, url);
    const https = require('https');
    const agent = new https.Agent({ rejectUnauthorized: false });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);
    const r = await fetch(url, { agent, signal: controller.signal });
    clearTimeout(timeout);
    const text = await r.text();
    try {
      const json = JSON.parse(text);
      res.json(json);
    } catch (parseError) {
      res.status(502).json({ error: "Provider Error", details: text });
    }
  } catch (e) {
    res.status(500).json({ error: "Server Error", details: e.message });
  }
});

app.get('/api/backup/download', checkAccess, async (req, res) => {
  try {
    const dbData = {
      version: "2.2",
      date: new Date(),
      truck_states: await Truck.find(),
      settings: await Settings.find(),
      refuels: await Refuel.find(),
      maintenance: await Maintenance.find(),
      decouchages: await Decouchage.find(),
      transportReports: await TransportReportEntry.find(),
      zoneEvents: await ZoneEvent.find(),
      zoneOperations: await ZoneOperation.find(),
      maintenanceArticles: await MaintenanceArticle.find(),
      vehicleReferences: await VehicleReference.find(),
      speedViolations: await SpeedViolation.find(),
      auditReports: await AuditReport.find(),
      itinerarySegments: await ItinerarySegment.find(),
      missedWindows: await MissedWindow.find(),
      repairOrders: await RepairOrder.find(),
      drivers: await Driver.find(),
      trailers: await Trailer.find(),
      fleetHistory: await FleetAssignmentHistory.find()
    };
    res.json(dbData);
  } catch (e) { res.status(500).send(e.message); }
});

app.post('/api/backup/restore', checkAccess, async (req, res) => {
  try {
    const { version, truck_states, settings, refuels, maintenance, decouchages, transportReports } = req.body || {};
    if (!version) return res.status(400).json({ error: 'Fichier de sauvegarde invalide (version manquante).' });

    const stats = { trucks: 0, refuels: 0, maintenance: 0, decouchages: 0, transportReports: 0, settings: 0, drivers: 0, trailers: 0 };

    if (Array.isArray(truck_states) && truck_states.length > 0) {
      for (const t of truck_states) {
        await Truck.findOneAndUpdate({ deviceId: t.deviceId }, t, { upsert: true, new: true });
        stats.trucks++;
      }
    }
    if (Array.isArray(settings) && settings.length > 0) {
      for (const s of settings) {
        await Settings.findOneAndUpdate({ _id: s._id }, s, { upsert: true, new: true });
        stats.settings++;
      }
    }
    if (Array.isArray(refuels) && refuels.length > 0) {
      for (const r of refuels) {
        await Refuel.findOneAndUpdate({ _id: r._id }, r, { upsert: true, new: true });
        stats.refuels++;
      }
    }
    if (Array.isArray(maintenance) && maintenance.length > 0) {
      for (const m of maintenance) {
        await Maintenance.findOneAndUpdate({ _id: m._id }, m, { upsert: true, new: true });
        stats.maintenance++;
      }
    }
    if (Array.isArray(decouchages) && decouchages.length > 0) {
      for (const d of decouchages) {
        await Decouchage.findOneAndUpdate({ _id: d._id }, d, { upsert: true, new: true });
        stats.decouchages++;
      }
    }
    if (Array.isArray(transportReports) && transportReports.length > 0) {
      for (const r of transportReports) {
        await TransportReportEntry.findOneAndUpdate({ _id: r._id }, r, { upsert: true, new: true });
        stats.transportReports++;
      }
    }

    if (Array.isArray(req.body.zoneEvents) && req.body.zoneEvents.length > 0) {
      for (const z of req.body.zoneEvents) {
        await ZoneEvent.findOneAndUpdate({ _id: z._id }, z, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.zoneOperations) && req.body.zoneOperations.length > 0) {
      for (const o of req.body.zoneOperations) {
        await ZoneOperation.findOneAndUpdate({ _id: o._id }, o, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.maintenanceArticles) && req.body.maintenanceArticles.length > 0) {
      for (const a of req.body.maintenanceArticles) {
        await MaintenanceArticle.findOneAndUpdate({ _id: a._id }, a, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.vehicleReferences) && req.body.vehicleReferences.length > 0) {
      for (const v of req.body.vehicleReferences) {
        await VehicleReference.findOneAndUpdate({ _id: v._id }, v, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.speedViolations) && req.body.speedViolations.length > 0) {
      for (const s of req.body.speedViolations) {
        await SpeedViolation.findOneAndUpdate({ _id: s._id }, s, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.auditReports) && req.body.auditReports.length > 0) {
      for (const a of req.body.auditReports) {
        await AuditReport.findOneAndUpdate({ _id: a._id }, a, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.itinerarySegments) && req.body.itinerarySegments.length > 0) {
      for (const i of req.body.itinerarySegments) {
        await ItinerarySegment.findOneAndUpdate({ _id: i._id }, i, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.missedWindows) && req.body.missedWindows.length > 0) {
      for (const m of req.body.missedWindows) {
        await MissedWindow.findOneAndUpdate({ _id: m._id }, m, { upsert: true, new: true });
      }
    }
    if (Array.isArray(req.body.repairOrders) && req.body.repairOrders.length > 0) {
      for (const ro of req.body.repairOrders) {
        if (ro.reference) {
          await RepairOrder.findOneAndUpdate({ reference: ro.reference }, ro, { upsert: true, new: true });
          stats.repairOrders = (stats.repairOrders || 0) + 1;
        }
      }
    }
    if (Array.isArray(req.body.drivers) && req.body.drivers.length > 0) {
      for (const drv of req.body.drivers) {
        if (drv.driverId || drv.name) {
          await Driver.findOneAndUpdate({ $or: [{ driverId: drv.driverId }, { name: drv.name }] }, drv, { upsert: true, new: true });
          stats.drivers++;
        }
      }
    }
    if (Array.isArray(req.body.trailers) && req.body.trailers.length > 0) {
      for (const tr of req.body.trailers) {
        if (tr.trailerId || tr.immatriculation) {
          await Trailer.findOneAndUpdate({ $or: [{ trailerId: tr.trailerId }, { immatriculation: tr.immatriculation }] }, tr, { upsert: true, new: true });
          stats.trailers++;
        }
      }
    }
    if (Array.isArray(req.body.fleetHistory) && req.body.fleetHistory.length > 0) {
      for (const fh of req.body.fleetHistory) {
        if (fh.historyId) {
          await FleetAssignmentHistory.findOneAndUpdate({ historyId: fh.historyId }, fh, { upsert: true, new: true });
          stats.fleetHistory = (stats.fleetHistory || 0) + 1;
        }
      }
    }
    await reconcileAllVidangeOverrides(true);
    DB_STATS.lastWriteAt = new Date().toISOString();
    console.log('✅ Backup restored:', stats);
    res.json({ success: true, restored: stats });
  } catch (e) {
    console.error('❌ /api/backup/restore error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Non-destructive history merge (inserts ONLY missing _id docs into history collections; never overwrites live state)
async function mergeHistoryDocumentsNonDestructive(payload) {
  const inserted = { maintenance: 0, refuels: 0, decouchages: 0, zoneEvents: 0, speedViolations: 0 };
  const mergeCollection = async (Model, docs, key) => {
    if (!Array.isArray(docs) || docs.length === 0) return;
    const ops = [];
    for (const raw of docs) {
      if (!raw || !raw._id) continue;
      const doc = { ...raw };
      delete doc.__v;
      let idVal = doc._id;
      if (typeof idVal === 'string' && mongoose.isValidObjectId(idVal)) {
        idVal = new mongoose.Types.ObjectId(idVal);
        doc._id = idVal;
      }
      if (key === 'maintenance') {
        for (const df of ['date', 'exitDate', 'gpsConfirmedAt', 'geofenceTriggeredAt', 'geofenceExitAt', 'verifiedAt']) {
          if (doc[df]) doc[df] = new Date(doc[df]);
        }
      }
      if (doc.timestamp && (key === 'refuels' || key === 'speedViolations')) doc.timestamp = new Date(doc.timestamp);
      if (doc.snapshotTime && key === 'decouchages') doc.snapshotTime = new Date(doc.snapshotTime);
      if (doc.createdAt && key === 'zoneEvents') doc.createdAt = new Date(doc.createdAt);
      ops.push({
        updateOne: {
          filter: { _id: idVal },
          update: { $setOnInsert: doc },
          upsert: true
        }
      });
    }
    const BATCH = 500;
    for (let i = 0; i < ops.length; i += BATCH) {
      const r = await Model.bulkWrite(ops.slice(i, i + BATCH), { ordered: false }).catch(() => null);
      if (r && r.upsertedCount) inserted[key] += r.upsertedCount;
    }
  };
  await mergeCollection(Maintenance, payload.maintenance, 'maintenance');
  await mergeCollection(Refuel, payload.refuels, 'refuels');
  await mergeCollection(Decouchage, payload.decouchages, 'decouchages');
  await mergeCollection(ZoneEvent, payload.zoneEvents, 'zoneEvents');
  await mergeCollection(SpeedViolation, payload.speedViolations, 'speedViolations');
  return inserted;
}

app.post('/api/backup/merge-history', checkAccess, async (req, res) => {
  try {
    const inserted = await mergeHistoryDocumentsNonDestructive(req.body || {});
    DB_STATS.lastWriteAt = new Date().toISOString();
    res.json({ success: true, inserted });
  } catch (e) {
    console.error('❌ /api/backup/merge-history error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/backups/list', checkAccess, async (req, res) => {
  try {
    const fs = require('fs');
    const path = require('path');
    const backupsDir = path.join(__dirname, 'backups');
    if (!fs.existsSync(backupsDir)) return res.json([]);
    const files = fs.readdirSync(backupsDir).filter(f => f.endsWith('.json')).sort().reverse();
    res.json(files);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/backups/restore-selective', checkAccess, async (req, res) => {
  try {
    const { filename, modules } = req.body;
    if (!filename || !modules || !Array.isArray(modules)) {
      return res.status(400).json({ error: 'Filename and modules array are required.' });
    }
    const fs = require('fs');
    const path = require('path');
    const filePath = path.join(__dirname, 'backups', filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Backup file not found.' });
    }
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const stats = {};
    
    if (modules.includes('truck_states') && data.truck_states) {
      stats.trucks = 0;
      for (const t of data.truck_states) {
        await Truck.findOneAndUpdate({ deviceId: t.deviceId }, t, { upsert: true, new: true });
        stats.trucks++;
      }
    }
    if (modules.includes('settings') && data.settings) {
      stats.settings = 0;
      for (const s of data.settings) {
        await Settings.findOneAndUpdate({ _id: s._id }, s, { upsert: true, new: true });
        stats.settings++;
      }
    }
    if (modules.includes('refuels') && data.refuels) {
      stats.refuels = 0;
      for (const r of data.refuels) {
        await Refuel.findOneAndUpdate({ _id: r._id }, r, { upsert: true, new: true });
        stats.refuels++;
      }
    }
    if (modules.includes('maintenance') && data.maintenance) {
      stats.maintenance = 0;
      for (const m of data.maintenance) {
        await Maintenance.findOneAndUpdate({ _id: m._id }, m, { upsert: true, new: true });
        stats.maintenance++;
      }
    }
    if (modules.includes('decouchages') && data.decouchages) {
      stats.decouchages = 0;
      for (const d of data.decouchages) {
        await Decouchage.findOneAndUpdate({ _id: d._id }, d, { upsert: true, new: true });
        stats.decouchages++;
      }
    }
    if (modules.includes('history') && data.zoneEvents) {
      stats.zoneEvents = 0;
      for (const z of data.zoneEvents) {
        await ZoneEvent.findOneAndUpdate({ _id: z._id }, z, { upsert: true, new: true });
        stats.zoneEvents++;
      }
    }
    if (modules.includes('transportReports') && data.transportReports) {
      stats.transportReports = 0;
      for (const tr of data.transportReports) {
        await TransportReportEntry.findOneAndUpdate({ _id: tr._id }, tr, { upsert: true, new: true });
        stats.transportReports++;
      }
    }
    
    DB_STATS.lastWriteAt = new Date().toISOString();
    console.log(`✅ Selective backup restored from ${filename}:`, stats);
    res.json({ success: true, restored: stats });
  } catch (e) {
    console.error('❌ Selective restore error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

async function resolveTruckForTransportRow({ deviceId, truckName } = {}) {
  if (deviceId) {
    const direct = await Truck.findOne({ deviceId: String(deviceId) }).lean();
    if (direct) return { id: String(direct.deviceId), name: direct.truckName || String(direct.deviceId) };
  }
  const wanted = String(truckName || '').trim();
  if (!wanted) return null;
  const rows = await Truck.find({}, 'deviceId truckName').lean();
  const normalize = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
  const target = normalize(wanted);
  const match = rows.find((row) => normalize(row.truckName) === target)
    || rows.find((row) => normalize(row.truckName).startsWith(target))
    || rows.find((row) => normalize(row.truckName).includes(target));
  return match ? { id: String(match.deviceId), name: match.truckName || String(match.deviceId) } : null;
}

// AUDIT ROUTES
app.post('/api/audit/save', checkAccess, async (req, res) => {
  try {
    const report = new AuditReport(req.body);
    await report.save();
    res.json({ success: true, id: report._id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/audit/list', checkAccess, async (req, res) => {
  try {
    const list = await AuditReport.find({}, 'date truckName periodStart periodEnd stats.score').sort({ date: -1 }).limit(50);
    res.json(list);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/audit/:id', checkAccess, async (req, res) => {
  try {
    const report = await AuditReport.findById(req.params.id);
    res.json(report);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/audit/:id', checkAccess, async (req, res) => {
  try {
    await AuditReport.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// 🔬 Engine comparison (read-only): runs legacy vs v4 vs hybrid on a real GPS window, persists nothing.
// GET /api/refuels/engine-compare?deviceId=...&start=ISO&end=ISO
app.get('/api/refuels/engine-compare', checkAccess, async (req, res) => {
  try {
    const { deviceId, start, end } = req.query || {};
    if (!deviceId) return res.status(400).json({ error: 'deviceId requis' });
    const startMs = parseGpsDateTimeFlexible(String(start || ''));
    const endMs = parseGpsDateTimeFlexible(String(end || ''));
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return res.status(400).json({ error: 'Période invalide' });
    const config = getTruckConfig(String(deviceId));
    const raw = await fetchGpsHistoryWindow(String(deviceId), startMs - 3600000, endMs + 3600000);
    const points = normalizeGpsHistoryMessages(raw, String(deviceId), config).map((p) => ({
      time: p.time, liters: p.fuelLiters, speed: p.speed, ign: p.ign, lat: p.lat, lng: p.lng
    }));
    const capacity = getConfiguredFuelEffectiveCapacity(config) || config.fuelTankCapacity || 600;
    const rules = getResolvedRefuelRules({ maxRealisticRefillLiters: Math.round(capacity + 50) });
    const inWin = (e) => e.time >= startMs && e.time <= endMs;
    const brief = (e) => ({ at: new Date(e.time).toISOString(), added: e.addedLiters, from: e.oldLevel, to: e.newLevel, mode: e.detectionMode, confidence: e.confidence, tentative: !!e.tentative });
    const out = {};
    for (const engine of ['legacy', 'v4', 'hybrid']) {
      out[engine] = detectRefillEventsFromSeries(points, { ...rules, engine }).filter(inWin).map(brief);
    }
    res.json({ deviceId: String(deviceId), points: points.length, minRefuelLiters: rules.minRefuelLiters, ...out });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ✅ Manual Refuel Log (used by Douroub AI & Manual UI)
app.post('/api/refuels/manual', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, addedLiters, locationName, note, timestamp, isInternal } = req.body || {};
    const liters = Math.round(Number(addedLiters) || 0);
    if (!deviceId || liters <= 0) return res.status(400).json({ error: 'deviceId et addedLiters (>0) requis' });
    const doc = await Refuel.create({
      deviceId: String(deviceId),
      truckName: String(truckName || deviceId),
      addedLiters: liters,
      timestamp: timestamp ? new Date(timestamp) : new Date(),
      locationRaw: String(locationName || 'Station Externe'),
      isInternal: !!isInternal,
      source: 'manual',
      meta: { note: String(note || 'Ajouté manuellement'), addedBy: auditSafety ? auditSafety.getReqUsername(req) : 'Admin', verified: true }
    });
    res.json({ success: true, refuel: doc });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ✅ V4.0: Refuel Verification — Confirm or reject a detected refuel
app.post('/api/refuels/verify', checkAccess, async (req, res) => {
  try {
    const { id, verified, rejectedReason } = req.body;
    if (!id) return res.status(400).json({ error: 'id requis' });
    const doc = await Refuel.findById(id);
    if (!doc) return res.status(404).json({ error: 'Remplissage introuvable' });
    
    doc.set('verified', !!verified);
    doc.set('verifiedAt', new Date());
    if (!verified && rejectedReason) doc.set('rejectedReason', rejectedReason);
    
    await doc.save();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/refuels/rebuild', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, start, end, persist, purgeExistingAuto } = req.body || {};
    if (!deviceId || !start || !end) return res.status(400).json({ error: 'deviceId, start et end sont requis' });

    const startMs = parseGpsDateTimeFlexible(start);
    const endMs = parseGpsDateTimeFlexible(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return res.status(400).json({ error: 'Période invalide' });

    const result = await reconcileRefuelsForWindow({
      deviceId: String(deviceId),
      truckName: truckName || String(deviceId),
      startMs,
      endMs,
      persist: persist !== false,
      purgeExistingAuto: purgeExistingAuto === true,
      source: 'gps-history-reconciled'
    });
    res.json({
      success: true,
      deletedCount: result.deletedCount || 0,
      duplicateDeletedCount: (result.dedupe && result.dedupe.deletedCount) || 0,
      duplicateGroups: (result.dedupe && result.dedupe.duplicateGroups) || 0,
      detected: result.refills.length,
      createdCount: result.createdCount,
      skippedCount: result.skippedCount,
      updatedCount: result.updatedCount || 0,
      refills: result.refills.map((event) => ({
        ...event,
        confidence: Number.isFinite(parseFloat(event.confidence)) ? Math.round(parseFloat(event.confidence) * 100) / 100 : null,
        locationRaw: resolveLocationName(event.lat, event.lng),
        timestamp: new Date(event.time)
      }))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/refuels/rebuild-bulk', checkAccess, async (req, res) => {
  try {
    const { start, end, deviceIds, purgeExistingAuto, persist } = req.body || {};
    if (!start || !end) return res.status(400).json({ error: 'start et end sont requis' });
    const startMs = parseGpsDateTimeFlexible(start);
    const endMs = parseGpsDateTimeFlexible(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return res.status(400).json({ error: 'Période invalide' });

    let trucks = [];
    if (Array.isArray(deviceIds) && deviceIds.length) {
      const stringIds = deviceIds.map((id) => String(id)).filter(Boolean);
      let dbTrucks = [];
      try {
        dbTrucks = await Truck.find({ deviceId: { $in: stringIds } }, 'deviceId truckName').sort({ truckName: 1 }).lean();
      } catch (err) {
        console.warn('Truck.find error in rebuild-bulk:', err.message);
      }
      const foundMap = new Map((dbTrucks || []).map(t => [String(t.deviceId), t]));

      trucks = stringIds.map(id => {
        if (foundMap.has(id)) return foundMap.get(id);
        let tName = id;
        if (typeof lastValidTrucksData !== 'undefined' && lastValidTrucksData) {
          if (Array.isArray(lastValidTrucksData)) {
            const found = lastValidTrucksData.find(x => String(x.id || x.deviceId) === id);
            if (found && (found.name || found.truckName)) tName = found.name || found.truckName;
          } else if (typeof lastValidTrucksData === 'object' && lastValidTrucksData[id]) {
            tName = lastValidTrucksData[id].name || lastValidTrucksData[id].truckName || id;
          }
        }
        return { deviceId: id, truckName: tName };
      });
    } else {
      try {
        trucks = await Truck.find({}, 'deviceId truckName').sort({ truckName: 1 }).lean();
      } catch (err) {
        console.warn('Truck.find all error in rebuild-bulk:', err.message);
      }
      if (!trucks.length && typeof lastValidTrucksData !== 'undefined' && lastValidTrucksData) {
        if (Array.isArray(lastValidTrucksData)) {
          trucks = lastValidTrucksData.map(t => ({ deviceId: String(t.id || t.deviceId), truckName: t.name || String(t.id || t.deviceId) }));
        } else if (typeof lastValidTrucksData === 'object') {
          trucks = Object.entries(lastValidTrucksData).map(([id, t]) => ({ deviceId: String(t?.id || id), truckName: (t && (t.name || t.truckName)) || String(id) }));
        }
      }
    }
    if (!trucks.length) return res.status(404).json({ error: 'Aucun camion trouvé pour ce re-scan' });

    const summary = {
      targetCount: trucks.length,
      successCount: 0,
      deletedCount: 0,
      duplicateDeletedCount: 0,
      detected: 0,
      createdCount: 0,
      skippedCount: 0,
      updatedCount: 0,
      failed: []
    };

    for (const truck of trucks) {
      try {
        const result = await reconcileRefuelsForWindow({
          deviceId: String(truck.deviceId),
          truckName: truck.truckName || String(truck.deviceId),
          startMs,
          endMs,
          persist: persist !== false,
          purgeExistingAuto: purgeExistingAuto === true,
          source: 'gps-history-reconciled'
        });
        summary.successCount += 1;
        summary.deletedCount += result.deletedCount || 0;
        summary.duplicateDeletedCount += (result.dedupe && result.dedupe.deletedCount) || 0;
        summary.detected += Array.isArray(result.refills) ? result.refills.length : 0;
        summary.createdCount += result.createdCount || 0;
        summary.skippedCount += result.skippedCount || 0;
        summary.updatedCount += result.updatedCount || 0;
      } catch (error) {
        summary.failed.push({ deviceId: String(truck.deviceId), truckName: truck.truckName || String(truck.deviceId), error: error.message });
      }
    }

    res.json({ success: true, summary });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});


// ============================================================
// ZONE ENTRY/EXIT REPORT API ENDPOINTS
// ============================================================

app.get('/api/zone-events', checkAccess, async (req, res) => {
  try {
    const {
      zone, truck, deviceId, start, end, status,
      limit: limitRaw, page: pageRaw, sort: sortParam,
      // V5 new filters
      entryStart, entryEnd, exitStart, exitEnd,
      verified, minDuration, maxDuration
    } = req.query;
    const filter = {};
    if (zone) filter.zoneName = { $regex: zone, $options: 'i' };
    if (truck) filter.truckName = { $regex: truck, $options: 'i' };
    if (deviceId) filter.deviceId = String(deviceId);
    if (status === 'open') filter.exitTime = null;
    if (status === 'closed') filter.exitTime = { $ne: null };

    // Entry time filter (legacy 'start'/'end' params kept for backward compat)
    if (start || end || entryStart || entryEnd) {
      filter.entryTime = {};
      const eS = entryStart || start;
      const eE = entryEnd   || end;
      if (eS) filter.entryTime.$gte = new Date(eS).getTime();
      if (eE) filter.entryTime.$lte = new Date(eE).getTime();
      if (!filter.entryTime.$gte && !filter.entryTime.$lte) delete filter.entryTime;
    }

    // Exit time filter
    if (exitStart || exitEnd) {
      filter.exitTime = filter.exitTime || {};
      if (exitStart) filter.exitTime.$gte = new Date(exitStart).getTime();
      if (exitEnd)   filter.exitTime.$lte = new Date(exitEnd).getTime();
    }

    // Verified filter
    if (verified === 'true')  filter.source = 'vérifié';
    if (verified === 'false') filter.source = { $ne: 'vérifié' };

    // Duration filters
    if (minDuration || maxDuration) {
      filter.durationMinutes = {};
      if (minDuration) filter.durationMinutes.$gte = parseInt(minDuration, 10);
      if (maxDuration) filter.durationMinutes.$lte = parseInt(maxDuration, 10);
    }

    const limit = Math.max(1, Math.min(50000, parseInt(limitRaw, 10) || 50));
    const page = Math.max(1, parseInt(pageRaw, 10) || 1);
    const skip = (page - 1) * limit;
    const sortDir = sortParam === 'asc' ? 1 : -1;  // default: newest first
    // sortField: which field to sort by
    const SORTABLE = ['entryTime','exitTime','durationMinutes','truckName','zoneName','engagementMinutes','recapImmobilisationMin','operationSource','source','operationName','status'];
    const sortField = SORTABLE.includes(req.query.sortField) ? req.query.sortField : 'entryTime';
    const total = await ZoneEvent.countDocuments(filter);
    const events = await ZoneEvent.find(filter).sort({ [sortField]: sortDir }).skip(skip).limit(limit).lean();
    const now = Date.now();
    const rows = events.map(e => {
      const entryMs = new Date(e.entryTime).getTime();
      const exitMs = e.exitTime ? new Date(e.exitTime).getTime() : null;
      const rawDur = exitMs != null
        ? (e.durationMinutes != null && Number.isFinite(e.durationMinutes) ? e.durationMinutes : Math.round((exitMs - entryMs) / 60000))
        : (Number.isFinite(entryMs) ? Math.round((now - entryMs) / 60000) : 0);
      const durMin = Number.isFinite(rawDur) ? Math.max(0, rawDur) : 0;

      let recapMin = durMin;
      if (e.plannedArrival && e.operationSource !== 'auto') {
        const plannedMs = new Date(e.plannedArrival).getTime();
        if (Number.isFinite(plannedMs)) {
          if (e.engagementMinutes != null && Number.isFinite(e.engagementMinutes)) {
            recapMin = Math.max(0, e.engagementMinutes);
          } else {
            const refEnd = exitMs != null ? exitMs : now;
            recapMin = Math.max(0, Math.round((refEnd - plannedMs) / 60000));
          }
        }
      }

      const engagementMin = (e.engagementMinutes != null && Number.isFinite(e.engagementMinutes))
        ? Math.max(0, e.engagementMinutes)
        : null;

      return {
        id: e._id, deviceId: e.deviceId, truckName: e.truckName,
        zoneName: e.zoneName, zoneType: e.zoneType,
        entryTime: Number.isFinite(entryMs) ? new Date(entryMs).toISOString() : null,
        exitTime: (exitMs != null && Number.isFinite(exitMs)) ? new Date(exitMs).toISOString() : null,
        durationMinutes: durMin,
        durationHours: Math.round(durMin / 60 * 100) / 100,
        status: e.exitTime ? 'closed' : 'open',
        entryLat: e.entryLat, entryLng: e.entryLng,
        exitLat: e.exitLat, exitLng: e.exitLng,
        source: e.source,
        operationId: e.operationId || null,
        operationName: e.operationName || null,
        operationSource: e.operationSource || null,
        plannedArrival: e.plannedArrival ? new Date(e.plannedArrival).toISOString() : null,
        plannedDeparture: e.plannedDeparture ? new Date(e.plannedDeparture).toISOString() : null,
        diffArrivalMin: (e.plannedArrival && e.entryTime) ? Math.round((e.entryTime - e.plannedArrival) / 60000) : null,
        engagementMinutes: engagementMin,
        recapImmobilisationMin: Number.isFinite(recapMin) ? Math.max(0, recapMin) : 0,
        clientId:        e.clientId        || null,
        clientName:      e.clientName      || null,
        finalClientId:   e.finalClientId   || null,
        finalClientName: e.finalClientName || null,
        zoneRadius:      e.zoneRadius      || null,
        ...( !e.clientId && e.zoneName ? (() => { const ctx = resolveZoneClientContext(e.zoneName); return { clientId: ctx.clientId, clientName: ctx.clientName, finalClientId: ctx.finalClientId, finalClientName: ctx.finalClientName }; })() : {} )
      };
    });
    res.json({ data: rows, pagination: { page, perPage: limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// PUT /api/zone-events/:id — manual edit from zone-report
app.put('/api/zone-events/:id', checkAccess, async (req, res) => {
  try {
    const { entryTime, exitTime, plannedArrival, operationSource, operationName } = req.body;
    const update = { updatedAt: new Date() };
    if (entryTime) update.entryTime = new Date(entryTime);
    if (exitTime !== undefined) update.exitTime = exitTime ? new Date(exitTime) : null;
    if (plannedArrival !== undefined) update.plannedArrival = plannedArrival ? new Date(plannedArrival) : null;
    if (operationSource) update.operationSource = operationSource;
    if (operationName !== undefined) update.operationName = operationName;
    if (update.entryTime && update.exitTime) {
      update.durationMinutes = Math.max(0, Math.round((update.exitTime - update.entryTime) / 60000));
    }
    const updated = await ZoneEvent.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!updated) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true, data: updated });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ════════════════════════════════════════════════════════════════
// GET /api/zone-events/live — trucks currently inside a zone (with elapsed time)
// F26: Strictly read-only & idempotent — zero database mutations or side-effects
// ════════════════════════════════════════════════════════════════
app.get('/api/zone-events/live', checkAccess, async (req, res) => {
  try {
    const openEvents = await ZoneEvent.find({
      $or: [{ exitTime: null }, { status: 'en cours' }]
    }).sort({ entryTime: -1 }).lean();
    const now = Date.now();

    res.json(openEvents.map(e => {
      const entryMs = new Date(e.entryTime).getTime();
      const elapsedMs = Number.isFinite(entryMs) ? Math.max(0, now - entryMs) : 0;
      const h = Math.floor(elapsedMs / 3600000);
      const m = Math.floor((elapsedMs % 3600000) / 60000);
      const s = Math.floor((elapsedMs % 60000) / 1000);
      const elapsedMinutes = Math.max(0, Math.round(elapsedMs / 60000));

      return {
        id: e._id ? String(e._id) : null,
        _id: e._id ? String(e._id) : null,
        deviceId: e.deviceId,
        truckName: e.truckName,
        zoneName: e.zoneName,
        zoneType: e.zoneType,
        entryTime: Number.isFinite(entryMs) ? new Date(entryMs).toISOString() : new Date().toISOString(),
        elapsedMs,
        elapsedFormatted: `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`,
        elapsedMinutes,
        entryLat: e.entryLat,
        entryLng: e.entryLng,
        operationId: e.operationId || null,
        operationName: e.operationName || null,
        source: e.source || 'auto',
        clientId: e.clientId || null,
        clientName: e.clientName || null,
        finalClientId: e.finalClientId || null,
        finalClientName: e.finalClientName || null,
        zoneRadius: e.zoneRadius || null,
        ...(!e.clientId && e.zoneName ? (() => {
          const ctx = resolveZoneClientContext(e.zoneName);
          return {
            clientId: ctx.clientId,
            clientName: ctx.clientName,
            finalClientId: ctx.finalClientId,
            finalClientName: ctx.finalClientName
          };
        })() : {})
      };
    }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
// ── SMART MERGE ENDPOINT (FUSIONNER) ──
app.post('/api/zone-events/merge', checkAccess, async (req, res) => {
  try {
    const { eventId } = req.body;
    if (!eventId) return res.status(400).json({ error: 'eventId requis' });

    const currentEvent = await ZoneEvent.findById(eventId);
    if (!currentEvent) return res.status(404).json({ error: 'Evénement non trouvé' });

    // Find the immediately preceding event for the same truck
    const prevEvent = await ZoneEvent.findOne({
      deviceId: currentEvent.deviceId,
      entryTime: { $lt: currentEvent.entryTime }
    }).sort({ entryTime: -1 });

    if (!prevEvent) {
      return res.status(400).json({ error: 'Aucun événement précédent trouvé pour ce camion.' });
    }
    if (prevEvent.zoneName !== currentEvent.zoneName) {
      return res.status(400).json({ error: `Impossible de fusionner : l'événement précédent concerne une zone différente (${prevEvent.zoneName}).` });
    }

    // Merge logic: Extend prevEvent to cover currentEvent
    prevEvent.exitTime = currentEvent.exitTime; // Can be null if En cours
    // For safety, let's also preserve the earliest entryTime
    await prevEvent.save();

    // Delete the current fragmented event
    await ZoneEvent.findByIdAndDelete(eventId);

    res.json({ success: true, message: 'Événements fusionnés avec succès !' });
  } catch (err) {
    console.error('Merge Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ════════════════════════════════════════════════════════════════
// runScanForWindow — THE SINGLE SOURCE OF TRUTH FOR ZONE DETECTION
// Called by: scan-history HTTP route, force-sync, midnight-validator, 30-min fixer
// NO HTTP dependency — runs directly in process, always works on Render.
// ════════════════════════════════════════════════════════════════
async function runScanForWindow(startMs, endMs, forceAll = false, deviceIds = null) {
  if (!ENABLE_AUTO_ZONE_TRACKING) return { summary: { disabled: true } };
  let trucks = [];
  if (Array.isArray(deviceIds) && deviceIds.length) {
    trucks = await Truck.find({ deviceId: { $in: deviceIds.map(String) } }, 'deviceId truckName needsHistoryScan lastMovementTime lastHistoryScanTime').lean();
  } else {
    trucks = await Truck.find({}, 'deviceId truckName needsHistoryScan lastMovementTime lastHistoryScanTime').lean();
  }

  const isManualScan = Array.isArray(deviceIds) && deviceIds.length > 0;
  const filteredTrucks = trucks.filter(t => {
    if (forceAll || isManualScan) return true;
    if (t.needsHistoryScan) return true;
    if (t.lastMovementTime && (!t.lastHistoryScanTime || t.lastMovementTime > t.lastHistoryScanTime)) return true;
    return false;
  });
  const skippedCount = trucks.length - filteredTrucks.length;

  const allZones = SYSTEM_SETTINGS.customLocations || [];
  const summary  = { trucks: filteredTrucks.length, skipped: skippedCount, zones: allZones.length, created: 0, updated: 0, errors: [] };

  const CHUNK_MS = 2 * 24 * 60 * 60 * 1000;
  const GAP_TOLERANCE_MS = 45 * 60 * 1000;
  const TRUCK_TIMEOUT_MS = 300000;

  async function processTruck(truck) {
    const truckTimeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Truck scan timeout (5m)')), TRUCK_TIMEOUT_MS)
    );

    const truckWork = async () => {
      // ── STEP 1: Collect GPS points ───────────────────────────────────────────────────
      let allPoints = [];
      for (let chunkStart = startMs; chunkStart < endMs; chunkStart += CHUNK_MS) {
        const chunkEnd = Math.min(chunkStart + CHUNK_MS, endMs);
        try {
          const raw = await fetchGpsHistoryWindow(String(truck.deviceId), chunkStart, chunkEnd);
          if (!Array.isArray(raw) || raw.length === 0) continue;
          const pts = normalizeGpsHistoryMessages(raw, String(truck.deviceId), getTruckConfig(String(truck.deviceId)));
          const valid = pts.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time));
          allPoints = allPoints.concat(valid);
        } catch (chunkErr) {
          const _cMsg = chunkErr.message || '';
          if (_cMsg.includes('Provider Error') || _cMsg.includes('ETIMEDOUT')) {
            _GPS_FAIL_COUNTS[truck.deviceId] = (_GPS_FAIL_COUNTS[truck.deviceId] || 0) + 1;
            if (_GPS_FAIL_COUNTS[truck.deviceId] === 1 || _GPS_FAIL_COUNTS[truck.deviceId] % 20 === 0)
              console.warn(`[SCAN] ${truck.truckName} provider errors: ${_GPS_FAIL_COUNTS[truck.deviceId]} consecutive`);
          } else {
            console.warn(`[SCAN] ${truck.truckName} chunk error: ${chunkErr.message}`);
          }
        }
      }

      if (allPoints.length < 1) {
        // No GPS data — SKIP this truck entirely. Do NOT close events.
        // GPS API failures (timeouts, rate limits) are common on Render.
        // Only the live bot (real-time GPS) should close events.
        console.log(`[Scan] ⚠️ No GPS data for ${truck.truckName} — skipping (events left untouched)`);
        await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { lastHistoryScanTime: Date.now(), needsHistoryScan: false });
        return;
      }

      allPoints.sort((a, b) => a.time - b.time);

      // ── STEP 2: PROTECT open events ────────────────────────────────────────────────
      const protectedOpenEvents = await ZoneEvent.find({ deviceId: String(truck.deviceId), exitTime: null });
      const openEventByZone = {};
      for (const ev of protectedOpenEvents) openEventByZone[ev.zoneName] = ev;

      // ── STEP 3: Delete ONLY closed gps-history-scan events in window ──────────────
      await ZoneEvent.deleteMany({
        deviceId: String(truck.deviceId),
        exitTime: { $ne: null },
        entryTime: { $gte: startMs, $lte: endMs },
        source: 'gps-history-scan'
      });

      // ── STEP 4: Build segments with gap tolerance ────────────────────────────────
      const segments = [];
      let currentSeg = null;

      for (const pt of allPoints) {
        let inZone = null;
        for (const loc of allZones) {
          const dist = calculateDistance(pt.lat, pt.lng, parseFloat(loc.lat), parseFloat(loc.lng));
          let radius = loc.radius || 500;
          // STICKY GEOFENCE: If truck is already in this zone, give it a 400m anti-drift buffer
          if (currentSeg && currentSeg.zone.name === loc.name) radius += 400;
          if (dist <= radius) { inZone = loc; break; }
        }

        if (inZone) {
          if (!currentSeg) {
            currentSeg = { zone: inZone, firstPoint: pt, lastPoint: pt, entryTime: pt.time };
          } else if (currentSeg.zone.name === inZone.name) {
            currentSeg.lastPoint = pt;
          } else {
            segments.push(currentSeg);
            currentSeg = { zone: inZone, firstPoint: pt, lastPoint: pt, entryTime: pt.time };
          }
        } else {
          if (currentSeg) {
            const gap = pt.time - currentSeg.lastPoint.time;
            if (gap < GAP_TOLERANCE_MS) continue;
            segments.push(currentSeg);
            currentSeg = null;
          }
        }
      }
      if (currentSeg) segments.push(currentSeg);

      // ── STEP 5: Merge same-zone re-entries within 30 min ─────────────────────────
      const RE_ENTRY_MS = 30 * 60 * 1000;
      const mergedSegments = [];
      for (const seg of segments) {
        const last = mergedSegments[mergedSegments.length - 1];
        if (last && last.zone.name === seg.zone.name && (seg.firstPoint.time - last.lastPoint.time) <= RE_ENTRY_MS) {
          last.lastPoint = seg.lastPoint;
        } else {
          mergedSegments.push({ ...seg });
        }
      }

      // ── STEP 6: Upsert events ────────────────────────────────────────────────────────
      const now = Date.now();
      const minDwell = 3;

      for (const seg of mergedSegments) {
        const ptsAfterLastZone = allPoints.filter(p => p.time > seg.lastPoint.time);
        const hasMovedAfterZone = ptsAfterLastZone.length >= 2;
        // STRICT: "still inside" only if:
        //   a) no GPS data after zone visit AND
        //   b) last zone ping < 2h ago (reduced from 4h — trucks don't park 4h unconfirmed)
        const isStillInside = !hasMovedAfterZone && (now - seg.lastPoint.time) < (2 * 3600000);
        const resolvedEntryTime = seg.entryTime;
        const resolvedExitTime  = isStillInside ? null : seg.lastPoint.time;
        const durMins = resolvedExitTime ? Math.round((resolvedExitTime - resolvedEntryTime) / 60000) : null;

        let existingOpen = openEventByZone[seg.zone.name] || null;
        if (!existingOpen) {
          existingOpen = await ZoneEvent.findOne({ deviceId: String(truck.deviceId), exitTime: null, zoneName: seg.zone.name }).sort({ entryTime: 1 });
        }

        if (!isStillInside && durMins !== null && durMins < minDwell) {
          if (existingOpen && Math.abs(existingOpen.entryTime - resolvedEntryTime) < 12 * 3600000) {
            await ZoneEvent.findByIdAndDelete(existingOpen._id);
            delete openEventByZone[seg.zone.name];
            console.log(`🗑️ [Scan] Drive-by deleted: ${truck.truckName} @ ${seg.zone.name}`);
          }
          continue;
        }

        if (existingOpen) {
          const betterEntryTime = Math.min(existingOpen.entryTime, resolvedEntryTime);
          const updateFields = {
            entryTime: betterEntryTime,
            exitTime: resolvedExitTime,
            durationMinutes: resolvedExitTime ? Math.round((resolvedExitTime - betterEntryTime) / 60000) : null,
            status: isStillInside ? 'en cours' : 'terminé',
            source: 'gps-history-scan'
          };
          if (betterEntryTime < existingOpen.entryTime) { updateFields.entryLat = seg.firstPoint.lat; updateFields.entryLng = seg.firstPoint.lng; }
          if (!isStillInside) { updateFields.exitLat = seg.lastPoint.lat; updateFields.exitLng = seg.lastPoint.lng; }
          await ZoneEvent.findByIdAndUpdate(existingOpen._id, { $set: updateFields });
          summary.updated++;
          delete openEventByZone[seg.zone.name];
          if (isStillInside) await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: seg.zone.name });
        } else {
          const zoneCtx = resolveZoneClientContext(seg.zone.name);
          await ZoneEvent.create({
            deviceId: String(truck.deviceId), truckName: truck.truckName,
            zoneName: seg.zone.name, zoneType: seg.zone.type || 'unknown',
            entryTime: resolvedEntryTime, exitTime: resolvedExitTime, durationMinutes: durMins,
            entryLat: seg.firstPoint.lat, entryLng: seg.firstPoint.lng,
            exitLat: isStillInside ? null : seg.lastPoint.lat,
            exitLng: isStillInside ? null : seg.lastPoint.lng,
            status: isStillInside ? 'en cours' : 'terminé',
            source: 'gps-history-scan',
            clientId: zoneCtx.clientId || null, clientName: zoneCtx.clientName || null,
            finalClientId: zoneCtx.finalClientId || null, finalClientName: zoneCtx.finalClientName || null
          });
          summary.created++;
          if (isStillInside) await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: seg.zone.name });
        }
      }

      // ── STEP 7: Close orphaned open events (SAFE VERSION) ─────────────────────────────
      // Only close if we have strong evidence the truck truly left:
      //   - At least 5 GPS points after entry, ALL >radius+300m away
      //   - Event is older than 2 hours (fresh events are left alone)
      //   - Event was NOT recently verified by the 30-min fixer
      const nowOrphan = Date.now();
      for (const [orphanZone, openEv] of Object.entries(openEventByZone)) {
        // Never close events younger than 2 hours
        if (nowOrphan - openEv.entryTime < 2 * 3600000) continue;
        // Never close recently verified events
        if (openEv.lastVerifiedAt && (nowOrphan - openEv.lastVerifiedAt) < 2 * 3600000) continue;
        const zoneConf = allZones.find(z => z.name === orphanZone);
        if (!zoneConf) continue;
        const zR = zoneConf.radius || 500;
        const ptsAfterEntry = allPoints.filter(p => p.time > openEv.entryTime);
        if (ptsAfterEntry.length < 5) continue;
        // Require last 5 points ALL to be >radius+300m away (strong exit evidence)
        const recent5 = ptsAfterEntry.slice(-5);
        const allFarOut = recent5.every(p => calculateDistance(p.lat, p.lng, parseFloat(zoneConf.lat), parseFloat(zoneConf.lng)) > zR + 300);
        if (!allFarOut) continue;
        let exitPt = null;
        for (const p of ptsAfterEntry) {
          if (calculateDistance(p.lat, p.lng, parseFloat(zoneConf.lat), parseFloat(zoneConf.lng)) > zR + 300) { exitPt = p; break; }
        }
        const exitTs  = exitPt ? exitPt.time : ptsAfterEntry[0].time;
        const durMins = Math.round((exitTs - openEv.entryTime) / 60000);
        if (durMins < 15) {
          await ZoneEvent.findByIdAndDelete(openEv._id);
          console.log(`🗑️ [Orphan] Drive-by deleted: ${truck.truckName} @ ${orphanZone} (${durMins}m)`);
        } else {
          await ZoneEvent.findByIdAndUpdate(openEv._id, { $set: { exitTime: exitTs, durationMinutes: durMins, status: 'terminé', exitLat: exitPt ? exitPt.lat : null, exitLng: exitPt ? exitPt.lng : null } });
          console.log(`✅ [Orphan] Closed: ${truck.truckName} @ ${orphanZone} — ${durMins}m`);
          summary.updated++;
        }
        await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId), _zoneEventZone: orphanZone }, { _zoneEventZone: null });
      }

      await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { lastHistoryScanTime: Date.now(), needsHistoryScan: false });
    };

    return Promise.race([truckWork(), truckTimeout]);
  }

  async function mapConcurrent(array, maxConcurrency, asyncFn) {
    let index = 0;
    async function worker() {
      while (index < array.length) {
        const i = index++;
        try { await asyncFn(array[i]); }
        catch (e) { summary.errors.push({ truck: array[i].truckName, error: e.message }); }
      }
    }
    await Promise.all(Array.from({ length: Math.min(maxConcurrency, array.length) }, () => worker()));
  }

  await mapConcurrent(filteredTrucks, 3, processTruck);
  return summary;
}

// HTTP wrapper — kept for backward-compat with any external callers
app.post('/api/zone-events/scan-history', checkAccess, async (req, res) => {
  if (!ENABLE_AUTO_ZONE_TRACKING) return res.json({ summary: { disabled: true } });
  try {
    const { start, end, deviceIds, forceAll } = req.body || {};
    if (!start || !end) return res.status(400).json({ error: 'start et end requis' });
    const startMs = new Date(start).getTime();
    const endMs   = new Date(end).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return res.status(400).json({ error: 'Dates invalides' });
    const summary = await runScanForWindow(startMs, endMs, !!forceAll, deviceIds || null);
    res.json({ success: true, summary });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ══ EMERGENCY CLOSE: POST /api/admin/emergency-close ═════════════════════════════
// Immediately closes ALL open events older than N hours (default 2h).
// Use this when you know today's data is wrong and need instant cleanup.
app.post('/api/admin/emergency-close', checkAccess, async (req, res) => {
  try {
    const maxAgeHours = Math.max(1, parseInt(req.body?.maxAgeHours) || 2);
    const cutoff = Date.now() - maxAgeHours * 3600000;
    const stale = await ZoneEvent.find({ exitTime: null, entryTime: { $lt: cutoff } }).lean();
    let closed = 0;
    for (const ev of stale) {
      const exitT = Math.min(ev.entryTime + maxAgeHours * 3600000, Date.now());
      await ZoneEvent.findByIdAndUpdate(ev._id, { $set: {
        exitTime: exitT, status: 'terminé',
        durationMinutes: Math.round((exitT - ev.entryTime) / 60000)
      }});
      await Truck.findOneAndUpdate({ deviceId: ev.deviceId, _zoneEventZone: ev.zoneName }, { _zoneEventZone: null });
      closed++;
    }
    console.log(`[EmergencyClose] Closed ${closed} stale open events (older than ${maxAgeHours}h)`);
    res.json({ success: true, closed, message: `${closed} events closed (older than ${maxAgeHours}h)` });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
// BULLETPROOF V4 LOGIC:
//   1. NEVER delete open events (exitTime: null) — they are protected
//   2. Only delete CLOSED gps-history-scan events in the window
//   3. Gap tolerance: up to 45 min gap between zone points = same visit
//   4. Per-truck timeout: 30s max, prevents stuck scan
//   5. Upsert-first: update existing open event before creating new one
// Redundant duplicate scan-history route removed (handled by runScanForWindow at L4836)
if (false) {
app.post('/api/zone-events/scan-history-legacy', checkAccess, async (req, res) => {
  if (!ENABLE_AUTO_ZONE_TRACKING) return res.json({ summary: { disabled: true } });
  try {
    const { start, end, deviceIds, forceAll } = req.body || {};
    if (!start || !end) return res.status(400).json({ error: 'start et end requis' });
    const startMs = new Date(start).getTime();
    const endMs   = new Date(end).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return res.status(400).json({ error: 'Dates invalides' });

    let trucks = [];
    if (Array.isArray(deviceIds) && deviceIds.length) {
      trucks = await Truck.find({ deviceId: { $in: deviceIds.map(String) } }, 'deviceId truckName needsHistoryScan lastMovementTime lastHistoryScanTime').lean();
    } else {
      trucks = await Truck.find({}, 'deviceId truckName needsHistoryScan lastMovementTime lastHistoryScanTime').lean();
    }

    // forceAll=true → scan every truck regardless of needsHistoryScan flag
    // Used by midnight deep scan to catch persistent parked trucks that are never flagged
    const isManualScan = Array.isArray(deviceIds) && deviceIds.length > 0;
    const filteredTrucks = trucks.filter(t => {
      if (forceAll || isManualScan) return true;
      if (t.needsHistoryScan) return true;
      if (t.lastMovementTime && (!t.lastHistoryScanTime || t.lastMovementTime > t.lastHistoryScanTime)) return true;
      return false;
    });
    const skippedCount = trucks.length - filteredTrucks.length;

    const allZones = SYSTEM_SETTINGS.customLocations || [];
    const summary  = { trucks: filteredTrucks.length, skipped: skippedCount, zones: allZones.length, created: 0, updated: 0, errors: [] };

    const CHUNK_MS = 2 * 24 * 60 * 60 * 1000; // 2 days to prevent API timeout
    const GAP_TOLERANCE_MS = 45 * 60 * 1000; // 45 minutes gap = still same visit
    const TRUCK_TIMEOUT_MS = 300000; // 5 minutes per truck max

    async function processTruck(truck) {
      // Per-truck timeout wrapper
      const truckTimeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Truck scan timeout (5m)')), TRUCK_TIMEOUT_MS)
      );

      const truckWork = async () => {
        // ── STEP 1: Collect GPS points ──────────────────────────────────────
        let allPoints = [];
        for (let chunkStart = startMs; chunkStart < endMs; chunkStart += CHUNK_MS) {
          const chunkEnd = Math.min(chunkStart + CHUNK_MS, endMs);
          try {
            const raw = await fetchGpsHistoryWindow(String(truck.deviceId), chunkStart, chunkEnd);
            if (!Array.isArray(raw) || raw.length === 0) continue;
            const pts = normalizeGpsHistoryMessages(raw, String(truck.deviceId), getTruckConfig(String(truck.deviceId)));
            const valid = pts.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time));
            allPoints = allPoints.concat(valid);
          } catch (chunkErr) {
            const _cMsg = chunkErr.message || '';
            if (_cMsg.includes('Provider Error') || _cMsg.includes('ETIMEDOUT')) {
              _GPS_FAIL_COUNTS[truck.deviceId] = (_GPS_FAIL_COUNTS[truck.deviceId] || 0) + 1;
              if (_GPS_FAIL_COUNTS[truck.deviceId] === 1 || _GPS_FAIL_COUNTS[truck.deviceId] % 20 === 0) {
                console.warn(`[SCAN] ${truck.truckName} provider errors: ${_GPS_FAIL_COUNTS[truck.deviceId]} consecutive`);
              }
            } else {
              console.warn(`[SCAN] ${truck.truckName} chunk error: ${chunkErr.message}`);
            }
          }
        }

        if (allPoints.length < 1) {
          // No GPS data — truck was OFF or not transmitting. Preserve all existing events!
          await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { lastHistoryScanTime: Date.now(), needsHistoryScan: false });
          return;
        }

        allPoints.sort((a, b) => a.time - b.time);

        // ── STEP 2: PROTECT open events — load them and NEVER delete them ──
        const protectedOpenEvents = await ZoneEvent.find({
          deviceId: String(truck.deviceId),
          exitTime: null
        });
        // Map: zoneName -> open event doc (Mongoose object, so we can .save())
        const openEventByZone = {};
        for (const ev of protectedOpenEvents) {
          openEventByZone[ev.zoneName] = ev;
        }

        // ── STEP 3: Delete ONLY closed gps-history-scan events in window ───
        await ZoneEvent.deleteMany({
          deviceId: String(truck.deviceId),
          exitTime: { $ne: null }, // NEVER delete open events
          entryTime: { $gte: startMs, $lte: endMs },
          source: 'gps-history-scan'
        });

        // ── STEP 4: Run zone detection with gap tolerance ───────────────────
        // Segments: { zone, firstPoint, lastPoint, entryTime, lastSeenTime }
        const segments = [];
        let currentSeg = null;

        for (const pt of allPoints) {
          // Speed filter: < 5 km/h and was in a zone = GPS drift, not a real exit
          let inZone = null;
          for (const loc of allZones) {
            const dist = calculateDistance(pt.lat, pt.lng, parseFloat(loc.lat), parseFloat(loc.lng));
            if (dist <= (loc.radius || 500)) { inZone = loc; break; }
          }

          if (inZone) {
            if (!currentSeg) {
              // Start a new segment
              currentSeg = { zone: inZone, firstPoint: pt, lastPoint: pt, entryTime: pt.time };
            } else if (currentSeg.zone.name === inZone.name) {
              // Extend the current segment
              currentSeg.lastPoint = pt;
            } else {
              // Different zone — close old, start new
              segments.push(currentSeg);
              currentSeg = { zone: inZone, firstPoint: pt, lastPoint: pt, entryTime: pt.time };
            }
          } else {
            // Outside all zones
            if (currentSeg) {
              const gap = pt.time - currentSeg.lastPoint.time;
              // We removed the buggy ptSpeed < 5 check. If the truck is outside the zone, it's outside.
              if (gap < GAP_TOLERANCE_MS) {
                // Within tolerance gap → don't close the segment yet
                // Just don't update lastPoint
                continue;
              } else {
                // Real exit: gap > 45 min
                segments.push(currentSeg);
                currentSeg = null;
              }
            }
          }
        }
        // Close any final segment
        if (currentSeg) segments.push(currentSeg);

        // ── STEP 5: Smart merge — same-zone segments within 30-min re-entry gap ──
        // Rule: if truck leaves Zone A and re-enters within 30 min → treat as ONE continuous visit
        // (separate from the 45-min GPS drift tolerance in step 4 which handles within-zone gaps)
        const RE_ENTRY_MS = 30 * 60 * 1000; // 30 min re-entry = never really left
        const mergedSegments = [];
        for (const seg of segments) {
          const last = mergedSegments[mergedSegments.length - 1];
          if (last && last.zone.name === seg.zone.name &&
              (seg.firstPoint.time - last.lastPoint.time) <= RE_ENTRY_MS) {
            // Same zone, returned within 30 min → extend last segment, ignore the brief exit
            last.lastPoint = seg.lastPoint;
          } else {
            mergedSegments.push({ ...seg });
          }
        }

        // ── STEP 6: Upsert events from merged segments ─────────────────────
        const now = Date.now();
        const minDwell = 3; // minutes

        for (const seg of mergedSegments) {
          // FIX: Smart isStillInside — if we have GPS points AFTER the last zone point
          // AND they are outside the zone, the truck has clearly left. Don't keep it "en cours".
          const ptsAfterLastZone = allPoints.filter(p => p.time > seg.lastPoint.time);
          const hasMovedAfterZone = ptsAfterLastZone.length >= 2;
          const isStillInside = !hasMovedAfterZone && (now - seg.lastPoint.time) < (4 * 3600000);
          const resolvedEntryTime = seg.entryTime;
          const resolvedExitTime = isStillInside ? null : seg.lastPoint.time;
          const durMins = resolvedExitTime ? Math.round((resolvedExitTime - resolvedEntryTime) / 60000) : null;

          // ── BULLETPROOF: Check openEventByZone first (fast), then DB (safe) ──
          let existingOpen = openEventByZone[seg.zone.name] || null;
          if (!existingOpen) {
            existingOpen = await ZoneEvent.findOne({
              deviceId: String(truck.deviceId),
              exitTime: null,
              zoneName: seg.zone.name
            }).sort({ entryTime: 1 });
          }

          if (!isStillInside && durMins !== null && durMins < minDwell) {
             // It's a drive-by (< 3 min). If there is an open event for this drive-by, DELETE IT to prevent ghosts!
             if (existingOpen && Math.abs(existingOpen.entryTime - resolvedEntryTime) < 12 * 3600000) {
                 await ZoneEvent.findByIdAndDelete(existingOpen._id);
                 delete openEventByZone[seg.zone.name];
                 console.log(`🗑️ [Scan-History] Deleted ghost drive-by for ${truck.truckName} in ${seg.zone.name}`);
             }
             continue; 
          }

          if (existingOpen) {
            // ✅ UPSERT: Update the protected open event with better data
            // Only push the entryTime EARLIER (never later) — never overwrite 2-month timestamps
            const betterEntryTime = Math.min(existingOpen.entryTime, resolvedEntryTime);
            const updateFields = {
              entryTime:       betterEntryTime,
              exitTime:        resolvedExitTime,
              durationMinutes: resolvedExitTime ? Math.round((resolvedExitTime - betterEntryTime) / 60000) : null,
              status:          isStillInside ? 'en cours' : 'terminé',
              source:          'gps-history-scan'
            };
            // Only set entryLat/Lng if we're pushing entryTime earlier
            if (betterEntryTime < existingOpen.entryTime) {
              updateFields.entryLat = seg.firstPoint.lat;
              updateFields.entryLng = seg.firstPoint.lng;
            }
            if (!isStillInside) {
              updateFields.exitLat = seg.lastPoint.lat;
              updateFields.exitLng = seg.lastPoint.lng;
            }
            await ZoneEvent.findByIdAndUpdate(existingOpen._id, { $set: updateFields });
            summary.updated++;
            delete openEventByZone[seg.zone.name]; // Mark as used
            if (isStillInside) {
              await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: seg.zone.name });
            }
          } else {
            // No open event at all — safe to create a fresh one
            const zoneCtx = resolveZoneClientContext(seg.zone.name);
            await ZoneEvent.create({
              deviceId:    String(truck.deviceId),
              truckName:   truck.truckName,
              zoneName:    seg.zone.name,
              zoneType:    seg.zone.type || 'unknown',
              entryTime:   resolvedEntryTime,
              exitTime:    resolvedExitTime,
              durationMinutes: durMins,
              entryLat:    seg.firstPoint.lat, entryLng: seg.firstPoint.lng,
              exitLat:     isStillInside ? null : seg.lastPoint.lat,
              exitLng:     isStillInside ? null : seg.lastPoint.lng,
              status:      isStillInside ? 'en cours' : 'terminé',
              source:      'gps-history-scan',
              clientId:    zoneCtx.clientId        || null,
              clientName:  zoneCtx.clientName      || null,
              finalClientId:   zoneCtx.finalClientId   || null,
              finalClientName: zoneCtx.finalClientName || null
            });
            summary.created++;
            if (isStillInside) {
              await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: seg.zone.name });
            }
          }
        }


        // ── STEP 7: Close orphaned open events ────────────────────────────
        // Any zone still in openEventByZone was NOT matched by any GPS segment.
        // That means the truck has GPS data but none of it was inside this zone
        // → the truck has left → close the orphaned open event.
        for (const [orphanZone, openEv] of Object.entries(openEventByZone)) {
          const zoneConf = allZones.find(z => z.name === orphanZone);
          if (!zoneConf) continue;

          // Only act if we have enough GPS points AFTER the entry to be confident
          const ptsAfterEntry = allPoints.filter(p => p.time > openEv.entryTime);
          if (ptsAfterEntry.length < 3) continue; // Not enough data — leave it open

          // Are the last 3 GPS points all outside the zone?
          const recent3 = ptsAfterEntry.slice(-3);
          const allOut = recent3.every(p => {
            const d = calculateDistance(p.lat, p.lng, parseFloat(zoneConf.lat), parseFloat(zoneConf.lng));
            return d > (zoneConf.radius || 500);
          });
          if (!allOut) continue; // Truck might still be there (GPS drift or parked inside)

          // Find the first GPS point outside the zone after entry = actual exit point
          let exitPt = null;
          for (const p of ptsAfterEntry) {
            const d = calculateDistance(p.lat, p.lng, parseFloat(zoneConf.lat), parseFloat(zoneConf.lng));
            if (d > (zoneConf.radius || 500)) { exitPt = p; break; }
          }
          const exitTs = exitPt ? exitPt.time : ptsAfterEntry[0].time;
          const durMins = Math.round((exitTs - openEv.entryTime) / 60000);

          if (durMins < 3) {
            // Drive-by — delete the ghost event entirely
            await ZoneEvent.findByIdAndDelete(openEv._id);
            console.log(`🗑️ [Orphan] Drive-by supprimé: ${truck.truckName} @ ${orphanZone} (${durMins}m)`);
          } else {
            // Real visit that ended — close it properly
            await ZoneEvent.findByIdAndUpdate(openEv._id, { $set: {
              exitTime: exitTs,
              durationMinutes: durMins,
              status: 'terminé',
              exitLat: exitPt ? exitPt.lat : null,
              exitLng: exitPt ? exitPt.lng : null
            }});
            console.log(`✅ [Orphan] Fermé: ${truck.truckName} @ ${orphanZone} — ${durMins}m`);
            summary.updated++;
          }

          // Sync truck _zoneEventZone field
          await Truck.findOneAndUpdate(
            { deviceId: String(truck.deviceId), _zoneEventZone: orphanZone },
            { _zoneEventZone: null }
          );
        }

        // Mark truck as scanned
        await Truck.findOneAndUpdate(
          { deviceId: String(truck.deviceId) },
          { lastHistoryScanTime: Date.now(), needsHistoryScan: false }
        );
      };

      return Promise.race([truckWork(), truckTimeout]);
    }

    // Process trucks with concurrency of 3 (Render free tier friendly)
    async function mapConcurrent(array, maxConcurrency, asyncFn) {
      let index = 0;
      async function worker() {
        while (index < array.length) {
          const i = index++;
          try { await asyncFn(array[i]); }
          catch (e) { summary.errors.push({ truck: array[i].truckName, error: e.message }); }
        }
      }
      await Promise.all(Array.from({ length: Math.min(maxConcurrency, array.length) }, () => worker()));
    }

    await mapConcurrent(filteredTrucks, 3, processTruck);

    res.json({ success: true, summary });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
}
// ============================================================
// 📍 ZONE ENTRY/EXIT EVENT TRACKER — ALL ZONES, ALL TRUCKS
// Records every entry/exit to MongoDB for the report & Power BI
// ============================================================


// ════════════════════════════════════════════════════════════════
// logZoneEntry — BULLETPROOF V4
// Rules:
//  1. If an open event already exists for this truck+zone → touch nothing (idempotent)
//  2. If the last closed event was in the SAME zone → reopen it (resurrection)
//  3. Close any other open events cleanly before creating a new one
// ════════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════════
// detectStaleGPS — Returns true if a truck is sending frozen/repeated
// coordinates (parked for months, GPS heartbeat only).
// Logic: If all recent pings within last 4h are within 50m of each other
//        AND the most recent ping is older than 4 hours → stale.
// ════════════════════════════════════════════════════════════════
function detectStaleGPS(liveEntry) {
  if (!liveEntry) return false;
  // If the GPS timestamp is older than 4 hours, consider stale
  const posTime = liveEntry.posTime || liveEntry.gpsTime || liveEntry.time || liveEntry.dt;
  if (!posTime) return false;
  const ageMs = Date.now() - new Date(posTime).getTime();
  if (ageMs > 4 * 3600000) return true; // ping older than 4h = stale
  return false;
}

// ════════════════════════════════════════════════════════════════
// V5: runEntryBacktrack — STRICT ENTRY DATE FINDER (Multi-Layer)
// Algorithm:
//   1. Walk BACKWARDS day by day via GPS history.
//   2. STRICT CHECK: requires ≥2 consecutive in-zone GPS points
//      AND at least 10 minutes of dwell time
//      AND truck speed < 20 km/h while inside (not just driving through).
//   3. If entry CANNOT be strictly confirmed → DELETE the fake event.
//      This is the killer: no more drive-by false positives.
//   4. If confirmed → stamp entryTime and set entryConfirmed=true, source='vérifié'.
// Max backtrack: 60 days.
// ════════════════════════════════════════════════════════════════
const MIN_DWELL_FOR_ENTRY_MIN = 10;   // Minimum 10 minutes inside zone to confirm entry
const MIN_IN_ZONE_POINTS      = 2;    // At least 2 GPS points must be inside zone
const MAX_ENTRY_SPEED_KMH     = 20;   // Truck must be slow (not passing through)

async function runEntryBacktrack(eventId, deviceId, zone, knownEntryMs) {
  const MAX_BACKTRACK_DAYS = 60;
  const GLITCH_GAP_MS = 6 * 3600000; // 6h gap between GPS points = truck left the zone
  const zoneLat = parseFloat(zone.lat);
  const zoneLng = parseFloat(zone.lng);
  const zoneRadius = zone.radius || 500;
  const truckConfig = getTruckConfig(deviceId);

  try {
    let earliestEntryMs = knownEntryMs;
    let confirmedAtLeastOnce = false;

    // Walk back day by day
    for (let dayOffset = 0; dayOffset < MAX_BACKTRACK_DAYS; dayOffset++) {
      const dayEndMs   = knownEntryMs - (dayOffset * 86400000);
      const dayStartMs = dayEndMs - 86400000;

      if (dayStartMs < Date.now() - MAX_BACKTRACK_DAYS * 86400000) break;

      let raw;
      try {
        raw = await fetchGpsHistoryWindow(deviceId, dayStartMs, dayEndMs);
      } catch (e) {
        console.warn(`[Backtrack] GPS fetch failed for day -${dayOffset}: ${e.message}`);
        break;
      }

      if (!Array.isArray(raw) || raw.length === 0) break;

      const pts = normalizeGpsHistoryMessages(raw, deviceId, truckConfig)
        .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time))
        .sort((a, b) => a.time - b.time);

      if (pts.length === 0) break;

      // ── STRICT LAYER: Check for actual dwell inside zone ──────────────────
      // Find all consecutive in-zone points
      const inZonePts = pts.filter(p => calculateDistance(p.lat, p.lng, zoneLat, zoneLng) <= zoneRadius);

      if (inZonePts.length === 0) break; // No points in zone this day → stop

      // Check minimum count
      if (inZonePts.length < MIN_IN_ZONE_POINTS) {
        // Only 1 lonely point → could be GPS noise / drive-by — do NOT confirm this day
        // But don't break — the truck might have been there earlier days
        break;
      }

      // Check dwell time: difference between first and last in-zone point
      const dwellMs = inZonePts[inZonePts.length - 1].time - inZonePts[0].time;
      const dwellMin = dwellMs / 60000;
      if (dwellMin < MIN_DWELL_FOR_ENTRY_MIN) {
        // Less than 10 minutes inside zone — drive-by, not a real stop
        break;
      }

      // Check speed: at least one in-zone point must show low speed
      // (GPS speed is in km/h, 0 if not available — treat missing speed as OK)
      const hasSlowPoint = inZonePts.some(p => (p.speed == null || p.speed <= MAX_ENTRY_SPEED_KMH));
      if (!hasSlowPoint) {
        // All in-zone points were at high speed → truck drove through, not stopped
        break;
      }

      // ── All checks pass: genuine presence on this day ──────────────────────
      const firstPointInZone = inZonePts[0];
      const lastPointInZone  = inZonePts[inZonePts.length - 1];

      if (dayOffset > 0) {
        const gapMs = earliestEntryMs - lastPointInZone.time;
        if (gapMs > GLITCH_GAP_MS) break; // Real gap between days → stop here
      }

      earliestEntryMs = firstPointInZone.time;
      confirmedAtLeastOnce = true;
    }

    // ── Decision: Confirmed or Delete? (F25 Fix) ───────────────────────────
    const event = await ZoneEvent.findById(eventId);
    if (!event) return;

    if (!confirmedAtLeastOnce) {
      const isLiveActive = (event.exitTime === null || event.status === 'en cours');
      const isRecentlyCreated = (Date.now() - new Date(event.entryTime).getTime()) < 30 * 60000;

      // ── F25 FIX: NEVER delete fresh active events during early dwell ──
      if (isLiveActive || isRecentlyCreated || event.verificationLayer === 'live-sync' || event.verificationLayer === 'fixer-30m-sync') {
        await ZoneEvent.findByIdAndUpdate(eventId, {
          entryConfirmed: false,
          source: 'vérifié',
          lastVerifiedAt: Date.now()
        });
        console.log(`ℹ️ [Backtrack] Fresh active event retained: ${deviceId} in "${zone.name}" (early dwell, live entry at ${new Date(event.entryTime).toISOString()})`);
        return;
      }

      // If event is already closed AND total dwell was under 2 minutes, prune it
      const closedDurationMs = event.exitTime ? (new Date(event.exitTime).getTime() - new Date(event.entryTime).getTime()) : null;
      if (closedDurationMs !== null && closedDurationMs < 2 * 60000) {
        const closedDuration = Math.max(0, Math.round(closedDurationMs / 60000));
        await ZoneEvent.findByIdAndDelete(eventId);
        await Truck.findOneAndUpdate(
          { deviceId: String(deviceId), _zoneEventZone: zone.name },
          { _zoneEventZone: null }
        );
        console.log(`🗑️ [Backtrack] DELETED zero-minute glitch event — ${deviceId} in "${zone.name}" (${closedDuration} min, ${closedDurationMs}ms)`);
        return;
      }

      // Keep historical event with unconfirmed entry rather than silently destroying
      await ZoneEvent.findByIdAndUpdate(eventId, { entryConfirmed: false, lastVerifiedAt: Date.now() });
      return;
    }

    // Confirmed — update with the earliest real entry time
    const finalEntryMs = Math.min(earliestEntryMs, event.entryTime);
    await ZoneEvent.findByIdAndUpdate(eventId, {
      entryTime: finalEntryMs,
      entryConfirmed: true,
      source: 'vérifié'
    });

    const dur = event.exitTime ? Math.max(0, Math.round((new Date(event.exitTime).getTime() - finalEntryMs) / 60000)) : null;
    if (dur !== null) await ZoneEvent.findByIdAndUpdate(eventId, { durationMinutes: dur });

    console.log(`✅ [Backtrack] ${deviceId} in "${zone.name}": Entry confirmed at ${new Date(finalEntryMs).toISOString()}`);
  } catch (e) {
    console.error('[Backtrack] Error:', e.message);
  }
}




// ════════════════════════════════════════════════════════════════
// V5: runExitForwardSearch — SMART EXIT DATE FINDER
// Algorithm:
//   Given an open ZoneEvent with a known (confirmed) entryTime,
//   scans GPS from entryTime forward to find the first point where
//   the truck was clearly OUTSIDE the zone.
//   If duration < 15 minutes → deletes the event (glitch/drive-by).
//   Otherwise closes the event with exitConfirmed=true.
// ════════════════════════════════════════════════════════════════
const MIN_DWELL_MINUTES = 2; // Glitch threshold: < 2 min is pruned

async function runExitForwardSearch(eventId, deviceId, zone, entryTimeMs) {
  const zoneLat = parseFloat(zone.lat);
  const zoneLng = parseFloat(zone.lng);
  const zoneRadius = zone.radius || 500;
  const truckConfig = getTruckConfig(deviceId);
  const nowMs = Date.now();

  try {
    // Scan GPS from just before entry to now (max 90 days window)
    const windowStart = entryTimeMs - 60000; // 1 min before entry for safety
    const windowEnd   = nowMs;

    // For long stays, scan in daily chunks to not overload the API
    const CHUNK_MS = 24 * 3600000;
    let trueExitMs = null, exitLat = null, exitLng = null;

    for (let chunkStart = windowStart; chunkStart < windowEnd; chunkStart += CHUNK_MS) {
      const chunkEnd = Math.min(chunkStart + CHUNK_MS, windowEnd);
      let raw;
      try {
        raw = await fetchGpsHistoryWindow(deviceId, chunkStart, chunkEnd);
      } catch (e) {
        console.warn(`[ExitSearch] GPS fetch failed: ${e.message}`);
        continue;
      }
      if (!Array.isArray(raw) || raw.length === 0) continue;

      const pts = normalizeGpsHistoryMessages(raw, deviceId, truckConfig)
        .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time) && p.time >= entryTimeMs)
        .sort((a, b) => a.time - b.time);

      // Find the first point clearly outside zone (speed > 0 or clearly moved)
      for (const pt of pts) {
        const dist = calculateDistance(pt.lat, pt.lng, zoneLat, zoneLng);
        if (dist > zoneRadius + 50) { // 50m extra buffer to avoid GPS wobble at border
          trueExitMs = pt.time;
          exitLat = pt.lat;
          exitLng = pt.lng;
          break;
        }
      }

      if (trueExitMs) break; // Found exit, no need to scan further chunks
    }

    const event = await ZoneEvent.findById(eventId);
    if (!event) return;

    // ── F23 SAFE EXIT GUARD ──
    // If forward search did not find an earlier point (API lag or no GPS fix),
    // PRESERVE the synchronous exitTime! Never leave it open or revert to null.
    if (!trueExitMs) {
      await ZoneEvent.findByIdAndUpdate(eventId, {
        lastVerifiedAt: nowMs,
        source: 'vérifié'
      });
      return;
    }

    const refinedExitMs = event.exitTime ? Math.min(trueExitMs, new Date(event.exitTime).getTime()) : trueExitMs;
    const durationMs = refinedExitMs - new Date(event.entryTime).getTime();
    const durationMinutes = Math.max(0, Math.round(durationMs / 60000));

    if (durationMs < MIN_DWELL_MINUTES * 60000) {
      await ZoneEvent.findByIdAndDelete(eventId);
      console.log(`🗑️ [ExitSearch] Deleted glitch event for ${deviceId} in "${zone.name}" (${durationMinutes} min, ${durationMs}ms)`);
      return;
    }

    // Close the event with the confirmed exit time (strictly non-negative)
    const engagementMinutes = event.plannedArrival
      ? Math.max(0, Math.round((refinedExitMs - new Date(event.plannedArrival).getTime()) / 60000))
      : null;

    const updated = await ZoneEvent.findByIdAndUpdate(eventId, {
      exitTime: refinedExitMs,
      durationMinutes,
      engagementMinutes,
      exitLat: exitLat || event.exitLat,
      exitLng: exitLng || event.exitLng,
      status: 'terminé',
      source: 'vérifié',
      exitConfirmed: true,
      lastVerifiedAt: nowMs,
      verificationLayer: event.verificationLayer || 'fixer-30m'
    }, { new: true });

    console.log(`✅ [ExitSearch] ${deviceId} exit confirmed in "${zone.name}" at ${new Date(refinedExitMs).toISOString()} (${durationMinutes} min)`);
    if (updated) pushToPowerBI(formatZoneEventForPowerBI(updated.toObject(), nowMs)).catch(() => {});

  } catch (e) {
    console.error('[ExitSearch] Error:', e.message);
  }
}


// ════════════════════════════════════════════════════════════════
// V5.2: logZoneEntry — SEQUENTIAL STOP PROGRESSION & SAFE 2H RE-ENTRY (F22 & F24)
// ════════════════════════════════════════════════════════════════
async function logZoneEntry(deviceId, truckName, zone, lat, lng) {
  if (!ENABLE_AUTO_ZONE_TRACKING) return;
  try {
    const now = Date.now();
    const zoneCtx = resolveZoneClientContext(zone.name);
    const deliveryCtx = updateTruckDeliveryContext(deviceId, truckName, zoneCtx, zone.name);

    // Atomic upsert: only creates if no open event exists for this truck+zone
    const result = await ZoneEvent.findOneAndUpdate(
      { deviceId, exitTime: null, zoneName: zone.name },
      {
        $setOnInsert: {
          deviceId, truckName,
          zoneName: zone.name,
          zoneType: zone.type || 'unknown',
          entryTime: now,
          entryLat: lat, entryLng: lng,
          source: 'vérifié',
          status: 'en cours',
          entryConfirmed: false,
          exitConfirmed: false,
          lastVerifiedAt: now,
          clientId:        zoneCtx.clientId        || deliveryCtx.clientId        || null,
          clientName:      zoneCtx.clientName      || deliveryCtx.clientName      || null,
          finalClientId:   zoneCtx.finalClientId   || deliveryCtx.finalClientId   || null,
          finalClientName: zoneCtx.finalClientName || deliveryCtx.finalClientName || null,
          zoneRadius: zoneCtx.zoneRadius || zone.radius || 500
        }
      },
      { upsert: true, new: false }
    );

    if (result !== null) return; // Already exists, do nothing

    let doc = await ZoneEvent.findOne({ deviceId, exitTime: null, zoneName: zone.name, source: 'vérifié', entryTime: { $gte: now - 5000 } });
    const oldClosed = await ZoneEvent.findOne({ deviceId, zoneName: zone.name, exitTime: { $ne: null } }).sort({ exitTime: -1 });

    // ── F22 SEQUENTIAL PROGRESSION EVALUATION ──
    let activeOp = await ZoneOperation.findOne({ deviceId, status: { $in: ['pending','active'] } });
    let eligibleStopIndex = -1;
    if (activeOp && Array.isArray(activeOp.route)) {
      const idx = activeOp.route.findIndex(s => s.zoneName === zone.name && s.status === 'pending');
      if (idx !== -1) {
        // Stop idx can only advance to 'arrived' if ALL previous stops (0 .. idx-1) are 'departed' or 'skipped'
        const prevCleared = activeOp.route.slice(0, idx).every(s => s.status === 'departed' || s.status === 'skipped');
        if (prevCleared) {
          eligibleStopIndex = idx;
        } else {
          console.warn(`[OpLink] Out-of-order entry: ${truckName} entered "${zone.name}" (stop ${idx}), but preceding stop(s) not cleared. Stop remains pending.`);
        }
      }
    }

    // ── F24 SAFE 2-HOUR RE-ENTRY HANDLING ──
    // Only resurrect oldClosed if this entry is NOT an eligible next stop of an active mission.
    // If it IS an eligible next stop, treat as a genuine distinct route stop (do NOT merge).
    let isResurrected = false;
    if (doc && oldClosed && eligibleStopIndex === -1) {
      const timeSinceExit = now - oldClosed.exitTime;
      if (timeSinceExit < 2 * 3600000) {
        await ZoneEvent.findByIdAndDelete(doc._id);
        oldClosed.exitTime = null;
        oldClosed.durationMinutes = null;
        oldClosed.status = 'en cours';
        oldClosed.lastVerifiedAt = now;
        await oldClosed.save();
        console.log(`[Resurrection] ${truckName} back in "${zone.name}" within 2h. Restored original entry (stop alignment preserved).`);
        doc = oldClosed;
        isResurrected = true;
        // CRITICAL FIX: DO NOT return early! Proceed to stale cleanup, Power BI push & op alignment.
      }
    }

    if (!doc) return;

    // Close any stale open events from OTHER zones with minimum dwell check (F25)
    const staleEvs = await ZoneEvent.find({ deviceId, exitTime: null, zoneName: { $ne: zone.name } });
    for (const stale of staleEvs) {
      const durMs = now - new Date(stale.entryTime).getTime();
      const durMin = Math.max(0, Math.round(durMs / 60000));
      if (durMs < 2 * 60000) {
        await ZoneEvent.findByIdAndDelete(stale._id);
        console.log(`🗑️ [Stale-Exit] Deleted zero-minute glitch event for ${truckName} in "${stale.zoneName}" (${durMin} min, ${durMs}ms)`);
      } else {
        await ZoneEvent.findByIdAndUpdate(stale._id, {
          $set: {
            exitTime: now,
            durationMinutes: durMin,
            status: 'terminé',
            exitConfirmed: false,
            lastVerifiedAt: now
          }
        });
      }
    }

    console.log(`📍 [ZoneEvent] ${truckName} → ENTRÉ dans "${zone.name}" (vérifié en cours...)`);
    if (!isResurrected && typeof emailAlerts !== 'undefined' && emailAlerts.notifyZoneEntry) {
      emailAlerts.notifyZoneEntry({ deviceId, truckName, zone, entryTime: doc.entryTime || now, lat, lng });
    }
    pushToPowerBI(formatZoneEventForPowerBI(doc.toObject(), now)).catch(() => {});

    // Trigger backtrack ASYNCHRONOUSLY — don't block the bot cycle
    setTimeout(() => runEntryBacktrack(doc._id, deviceId, zone, doc.entryTime || now).catch(() => {}), 3000);

    // ── F22 LINK ELIGIBLE STOP TO OPERATION ──
    try {
      if (activeOp && eligibleStopIndex !== -1 && activeOp.route[eligibleStopIndex]) {
        const nextStop = activeOp.route[eligibleStopIndex];
        nextStop.actualArrival = now;
        nextStop.status = 'arrived';
        activeOp.status = 'active';
        activeOp.updatedAt = new Date();
        await activeOp.save();

        await ZoneEvent.findByIdAndUpdate(doc._id, {
          operationId: activeOp._id.toString(),
          operationName: activeOp.operationName,
          operationSource: activeOp.source || 'manual',
          plannedArrival: nextStop.expectedArrival || null,
          plannedDeparture: nextStop.expectedDeparture || null
        });
        console.log(`[OpLink] Stop ${eligibleStopIndex} ("${zone.name}") of op "${activeOp.operationName}" transitioned to 'arrived' for ${truckName}`);
      }
    } catch (opErr) { console.error('OpLink entry:', opErr.message); }

  } catch (e) {
    if (e.code === 11000) return;
    console.error('logZoneEntry error:', e.message);
  }
}


// ════════════════════════════════════════════════════════════════
// V5.2: logZoneExit — SYNCHRONOUS EXIT RECORDING & ROUTE COMPLETION (F22, F23, F25)
// ════════════════════════════════════════════════════════════════
async function logZoneExit(deviceId, truckName, zoneName, lat, lng) {
  try {
    const openEvent = await ZoneEvent.findOne({ deviceId, exitTime: null, zoneName }).sort({ entryTime: -1 });
    if (!openEvent) return;

    const now = Date.now();
    const entryTimeMs = new Date(openEvent.entryTime).getTime();
    const durationMs = now - entryTimeMs;
    const durationMinutes = Math.max(0, Math.round(durationMs / 60000));

    // ── F25 DRIVE-BY & ZERO-MINUTE GLITCH GUARD ──
    // Reject and prune transient border crossings under 2 minutes (120,000 ms)
    if (durationMs < 2 * 60000) {
      await ZoneEvent.findByIdAndDelete(openEvent._id);
      console.log(`🗑️ [ZoneExit] Pruned zero-minute glitch event for ${truckName} in "${zoneName}" (${durationMinutes} min, ${durationMs}ms)`);
      return;
    }

    const allZones = SYSTEM_SETTINGS.customLocations || [];
    const zone = allZones.find(z => z.name === zoneName);

    console.log(`🏁 [ZoneEvent] ${truckName} → SORTI de "${zoneName}" (${durationMinutes} min, synchronous close)`);

    // ── F23 SYNCHRONOUS CLOSURE: Always close immediately ──
    const engagementMinutes = openEvent.plannedArrival
      ? Math.max(0, Math.round((now - new Date(openEvent.plannedArrival).getTime()) / 60000))
      : null;

    await ZoneEvent.findByIdAndUpdate(openEvent._id, {
      exitTime: now,
      exitLat: lat,
      exitLng: lng,
      durationMinutes,
      engagementMinutes,
      status: 'terminé',
      source: 'vérifié',
      exitConfirmed: false,
      lastVerifiedAt: now
    });
    if (typeof emailAlerts !== 'undefined' && emailAlerts.notifyZoneExit) {
      emailAlerts.notifyZoneExit({ deviceId, truckName, zone: zone || { name: zoneName }, zoneName, entryTime: entryTimeMs, exitTime: now, durationMs, lat, lng });
    }

    // ── F22 ROUTE PROGRESSION LIFECYCLE ──
    try {
      const activeOp = await ZoneOperation.findOne({
        deviceId, status: { $in: ['active','pending'] },
        'route.zoneName': zoneName, 'route.status': 'arrived'
      });
      if (activeOp && Array.isArray(activeOp.route)) {
        const stop = activeOp.route.find(s => s.zoneName === zoneName && s.status === 'arrived');
        if (stop) {
          stop.actualDeparture = now;
          stop.waitingTimeMinutes = stop.actualArrival
            ? Math.max(0, Math.round((now - new Date(stop.actualArrival).getTime()) / 60000))
            : durationMinutes;
          stop.status = 'departed';
          const allDone = activeOp.route.length > 0 && activeOp.route.every(s => ['departed','skipped'].includes(s.status));
          if (allDone) {
            activeOp.status = 'completed';
            console.log(`🎯 [OpLink] Operation "${activeOp.operationName}" (${activeOp._id}) completed — all stops departed/skipped.`);
          }
          activeOp.updatedAt = new Date();
          await activeOp.save();
        }
      }
    } catch (opErr) { console.error('OpLink exit:', opErr.message); }

    // Schedule forward search ONLY to refine/backdate exit time if historical points exist
    if (zone) {
      setTimeout(() => runExitForwardSearch(openEvent._id, deviceId, zone, openEvent.entryTime).catch(() => {}), 3000);
    }

  } catch (e) { console.error('logZoneExit error:', e.message); }
}




// ════════════════════════════════════════════════════════════════
// runZoneEntryExitTracking — BULLETPROOF V4
// Called every bot cycle for every truck
// Rules:
//  1. Speed < 5 km/h = parked. Never trigger exit.
//  2. Outside zone + speed >= 5 → start 10-min countdown before exit
//  3. Returns to zone before countdown → cancel exit, touch nothing
//  4. Self-Heal only triggers if no scan happened in the last 5 minutes
// ════════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════════
// runZoneEntryExitTracking — BULLETPROOF V4.1
// New: "_zoneEventZone state repair" — if the truck is in a zone
// and has an open event (from a scan) but _zoneEventZone is wrong/null,
// fix the truck state WITHOUT creating a duplicate event.
// ════════════════════════════════════════════════════════════════
async function runZoneEntryExitTracking(truck, dbTruck) {
  const deviceId = String(truck.id || truck.imei);
  const truckName = truck.name || deviceId;
  const lat = parseFloat(truck.lat);
  const lng = parseFloat(truck.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  const allZones = SYSTEM_SETTINGS.customLocations || [];
  let currentZone = null;
  for (const loc of allZones) {
    const dist = calculateDistance(lat, lng, parseFloat(loc.lat), parseFloat(loc.lng));
    if (dist <= (loc.radius || 500)) { currentZone = loc; break; }
  }

  const prevZoneName = dbTruck._zoneEventZone || null;
  const speed = parseFloat(truck.speed) || 0;

  // ── INSIDE A ZONE ───────────────────────────────────────────
  if (currentZone) {
    // Always cancel any pending exit when truck is back in any zone
    if (dbTruck.pendingExitTime) {
      await Truck.findOneAndUpdate({ deviceId }, { $unset: { pendingExitTime: 1, pendingExitZone: 1 } });
    }

    // ── STATE REPAIR: Check if scan already created an open event we don't know about ──
    // This is the fix for the "15 min" bug:
    // If _zoneEventZone is wrong/null but there IS an open event for this zone,
    // just fix the truck state. Do NOT call logZoneEntry (that would create a duplicate).
    if (prevZoneName !== currentZone.name) {
      const existingOpenInCurrentZone = await ZoneEvent.findOne({ deviceId, exitTime: null, zoneName: currentZone.name });
      if (existingOpenInCurrentZone) {
        // Scan already tracked this — just sync the truck state silently
        console.log(`[State-Sync] ${truckName}: _zoneEventZone was "${prevZoneName}", open event exists for "${currentZone.name}". Syncing state.`);
        if (prevZoneName && prevZoneName !== currentZone.name) {
          // ── F25 FIX: Calculate actual duration instead of hardcoding durationMinutes: 0 ──
          const conflictingEvents = await ZoneEvent.find({ deviceId, exitTime: null, zoneName: prevZoneName });
          const nowMs = Date.now();
          for (const confEv of conflictingEvents) {
            const durMs = nowMs - new Date(confEv.entryTime).getTime();
            const durMin = Math.max(0, Math.round(durMs / 60000));
            if (durMs < 2 * 60000) {
              // Zero-minute glitch / transient crossing — delete to avoid database pollution
              await ZoneEvent.findByIdAndDelete(confEv._id);
              console.log(`🗑️ [Conflict-Exit] Deleted zero-minute glitch event for ${truckName} in "${prevZoneName}" (${durMin} min, ${durMs}ms)`);
            } else {
              await ZoneEvent.findByIdAndUpdate(confEv._id, {
                $set: {
                  exitTime: nowMs,
                  durationMinutes: durMin,
                  status: 'terminé',
                  exitConfirmed: false,
                  lastVerifiedAt: nowMs
                }
              });
              console.log(`✅ [Conflict-Exit] Closed previous zone event for ${truckName} in "${prevZoneName}" (${durMin} min)`);
            }
          }
        }
        await Truck.findOneAndUpdate({ deviceId }, { _zoneEventZone: currentZone.name });
        return; // Done — state is now correct, no duplicate created
      }

      // No existing open event — this is a genuine new entry
      // ── ANTI DRIVE-BY: Wait 4 minutes of confirmed presence before creating an event ──
      // The bot runs every 2 min. A truck passing through creates a 2-min event.
      // We buffer: first cycle sets pendingEntry, second+ cycle (≥4 min) creates the real event.
      const pendingEntryZone = dbTruck.pendingEntryZone || null;
      const pendingEntryTime = dbTruck.pendingEntryTime || 0;

      if (pendingEntryZone !== currentZone.name) {
        // First time we see this zone — start the countdown, don't log yet
        await Truck.findOneAndUpdate({ deviceId }, {
          pendingEntryZone: currentZone.name,
          pendingEntryTime: Date.now()
        });
        console.log(`⏳ [Entry-Pending] ${truckName} near "${currentZone.name}" — waiting 4 min to confirm...`);
        return;
      }

      const minsInsidePending = (Date.now() - pendingEntryTime) / 60000;
      if (minsInsidePending < 4) {
        return; // Still under 4 minutes — not confirmed yet
      }

      // ≥4 minutes confirmed inside → real entry, proceed
      await Truck.findOneAndUpdate({ deviceId }, { $unset: { pendingEntryZone: 1, pendingEntryTime: 1 } });
      if (prevZoneName && prevZoneName !== currentZone.name) {
        await logZoneExit(deviceId, truckName, prevZoneName, lat, lng);
      }
      await logZoneEntry(deviceId, truckName, currentZone, lat, lng);
      await Truck.findOneAndUpdate({ deviceId }, { _zoneEventZone: currentZone.name, needsHistoryScan: true });

    } else {
      // Same zone — check if open event is missing (Self-Heal)
      // Only act if no history scan has run in the last 5 minutes
      const recentScanMs = dbTruck.lastHistoryScanTime || 0;
      const scanIsRecent = (Date.now() - recentScanMs) < 5 * 60000;
      if (!scanIsRecent) {
        const hasOpen = await ZoneEvent.exists({ deviceId, exitTime: null, zoneName: currentZone.name });
        if (!hasOpen) {
          console.warn(`[Self-Heal] ${truckName} in "${currentZone.name}" has no open event. Recreating...`);
          await logZoneEntry(deviceId, truckName, currentZone, lat, lng);
          await Truck.findOneAndUpdate({ deviceId }, { needsHistoryScan: true });
        }
      }
    }

  // ── OUTSIDE ALL ZONES ────────────────────────────────────────
  } else {
    // Cancel any pending entry if truck left before 4-min confirmation
    if (dbTruck.pendingEntryZone) {
      await Truck.findOneAndUpdate({ deviceId }, { $unset: { pendingEntryZone: 1, pendingEntryTime: 1 } });
      console.log(`🚫 [Entry-Cancelled] ${truckName} left "${dbTruck.pendingEntryZone}" before confirmation.`);
    }
  }

  if (!currentZone && prevZoneName) {

    // Dual-threshold exit logic (No speed guard)
    let prevZoneRadius = 500;
    let prevZoneDist = 999999;
    const pz = allZones.find(z => z.name === prevZoneName);
    if (pz) {
      prevZoneRadius = pz.radius || 500;
      prevZoneDist = calculateDistance(lat, lng, parseFloat(pz.lat), parseFloat(pz.lng));
    }

    const hardExitDist = prevZoneRadius + 200; 
    const isHardExit = (prevZoneDist >= hardExitDist);

    if (isHardExit) {
      // INSTANT EXIT
      console.log(`✅ [Exit-Hard] ${truckName} is ${prevZoneDist.toFixed(0)}m away (limit: ${hardExitDist}m). Immediate exit from "${prevZoneName}".`);
      await logZoneExit(deviceId, truckName, prevZoneName, lat, lng);
      await Truck.findOneAndUpdate({ deviceId }, {
        _zoneEventZone: null, needsHistoryScan: true,
        $unset: { pendingExitTime: 1, pendingExitZone: 1 }
      });
    } else {
      // FUZZ ZONE (between radius and radius+200) -> Wait 3 minutes
      if (!dbTruck.pendingExitTime) {
        console.log(`⏳ [Exit-Pending] ${truckName} left "${prevZoneName}" but is only ${prevZoneDist.toFixed(0)}m away. 3-min countdown started...`);
        await Truck.findOneAndUpdate({ deviceId }, { pendingExitTime: Date.now(), pendingExitZone: prevZoneName });
      } else {
        const minutesOutside = (Date.now() - dbTruck.pendingExitTime) / 60000;
        if (minutesOutside >= 3) {
          console.log(`✅ [Exit-Confirmed] ${truckName} confirmed out of "${prevZoneName}" for ${minutesOutside.toFixed(1)} min.`);
          await logZoneExit(deviceId, truckName, prevZoneName, lat, lng);
          await Truck.findOneAndUpdate({ deviceId }, {
            _zoneEventZone: null, needsHistoryScan: true,
            $unset: { pendingExitTime: 1, pendingExitZone: 1 }
          });
        }
      }
    }
  }
}

// ════════════════════════════════════════════════════════════════
// GET /api/admin/init-status
// Returns current initialization state (polled by UI every 2s)
// ════════════════════════════════════════════════════════════════
app.get('/api/admin/init-status', checkAccess, (req, res) => {
  res.json({
    status: INIT_STATE.status,
    initialized: INIT_STATE.initialized,
    progress: INIT_STATE.progress,
    startedAt: INIT_STATE.startedAt,
    completedAt: INIT_STATE.completedAt
  });
});

// ════════════════════════════════════════════════════════════════
// POST /api/admin/initialize
// THE ONE-TIME SYSTEM BOOTSTRAP:
//   1. Scans full GPS history (default 90 days, configurable)
//   2. Builds complete zone event history for every truck
//   3. For trucks currently in a zone → open event with TRUE first-arrival date
//   4. For trucks that visited and left → closed events with accurate times
//   5. Sets _zoneEventZone on each truck from DB truth
//   6. Marks system as initialized → Live-bot is now ENABLED
//
// Run this ONCE after wiping the DB. Never needed again.
// The system is fully autonomous after this.
// ════════════════════════════════════════════════════════════════
app.post('/api/admin/initialize', checkAccess, async (req, res) => {
  if (INIT_STATE.status === 'running') {
    return res.status(409).json({ error: 'Initialization already running. Poll /api/admin/init-status for progress.' });
  }

  const days = parseInt(req.body.days) || 90;
  const startMs = Date.now() - days * 24 * 3600000;
  const endMs   = Date.now();
  const allZones = SYSTEM_SETTINGS.customLocations || [];

  if (allZones.length === 0) {
    return res.status(400).json({ error: 'No zones configured. Add zones first in settings.' });
  }

  // Reset and start
  INIT_STATE.status = 'running';
  INIT_STATE.initialized = false;
  INIT_STATE.startedAt = new Date().toISOString();
  INIT_STATE.completedAt = null;
  INIT_STATE.progress = { done: 0, total: 0, currentTruck: 'Chargement...', errors: [] };

  // Respond immediately — init runs in background
  res.json({ success: true, message: `Initialization started for last ${days} days. Poll /api/admin/init-status for progress.` });

  // ── Run initialization in background ──────────────────────────
  (async () => {
    try {
      const trucks = await Truck.find({}, 'deviceId truckName').lean();
      INIT_STATE.progress.total = trucks.length;

      const CHUNK_MS       = 2 * 24 * 3600000; // 2-day GPS chunks to prevent timeout
      const GAP_MS         = 45 * 60000;        // 45-min gap tolerance
      const TRUCK_TIMEOUT  = 300000;            // 5m per truck
      const MIN_DWELL_MINS = 3;                 // ignore drive-bys < 3 min
      const now            = Date.now();

      // Process trucks ONE BY ONE (Render free tier — no parallel)
      for (const truck of trucks) {
        INIT_STATE.progress.currentTruck = truck.truckName;

        const truckJob = async () => {
          // ── Collect GPS history ─────────────────────────────────
          let allPoints = [];
          for (let cs = startMs; cs < endMs; cs += CHUNK_MS) {
            const ce = Math.min(cs + CHUNK_MS, endMs);
            try {
              const raw = await fetchGpsHistoryWindow(String(truck.deviceId), cs, ce);
              if (!Array.isArray(raw) || raw.length === 0) continue;
              const pts = normalizeGpsHistoryMessages(raw, String(truck.deviceId), getTruckConfig(String(truck.deviceId)));
              const valid = pts.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time));
              allPoints = allPoints.concat(valid);
            } catch (e) {
              const _iMsg = e.message || '';
              if (_iMsg.includes('Provider Error') || _iMsg.includes('ETIMEDOUT')) {
                _GPS_FAIL_COUNTS[truck.deviceId] = (_GPS_FAIL_COUNTS[truck.deviceId] || 0) + 1;
                if (_GPS_FAIL_COUNTS[truck.deviceId] === 1 || _GPS_FAIL_COUNTS[truck.deviceId] % 20 === 0) {
                  console.warn(`[Init] ${truck.truckName} provider errors: ${_GPS_FAIL_COUNTS[truck.deviceId]} consecutive (suppressing repeats)`);
                }
              } else {
                console.warn(`[Init] ${truck.truckName} chunk error: ${e.message}`);
              }
            }
          }

          if (allPoints.length < 1) {
            // No GPS data at all — truck was off entire window. Skip.
            console.log(`[Init] ${truck.truckName}: No GPS data in last ${days} days. Skipped.`);
            return;
          }

          allPoints.sort((a, b) => a.time - b.time);

          // ── Build segments with gap tolerance ───────────────────
          const segments = [];
          let currentSeg = null;

          for (const pt of allPoints) {
            let inZone = null;
            for (const loc of allZones) {
              const dist = calculateDistance(pt.lat, pt.lng, parseFloat(loc.lat), parseFloat(loc.lng));
              if (dist <= (loc.radius || 500)) { inZone = loc; break; }
            }

            if (inZone) {
              if (!currentSeg) {
                currentSeg = { zone: inZone, firstPoint: pt, lastPoint: pt };
              } else if (currentSeg.zone.name === inZone.name) {
                currentSeg.lastPoint = pt;
              } else {
                segments.push(currentSeg);
                currentSeg = { zone: inZone, firstPoint: pt, lastPoint: pt };
              }
            } else {
              if (currentSeg) {
                const gap = pt.time - currentSeg.lastPoint.time;
                const speed = pt.s || 0;
                if (gap < GAP_MS || speed < 5) continue; // still same visit
                segments.push(currentSeg);
                currentSeg = null;
              }
            }
          }
          if (currentSeg) segments.push(currentSeg);

          // ── Merge same-zone segments within 30-min re-entry gap ─────────
          // Rule: truck left and came back within 30 min → one continuous visit
          const RE_ENTRY_MS = 30 * 60 * 1000;
          const merged = [];
          for (const seg of segments) {
            const last = merged[merged.length - 1];
            if (last && last.zone.name === seg.zone.name &&
                (seg.firstPoint.time - last.lastPoint.time) <= RE_ENTRY_MS) {
              last.lastPoint = seg.lastPoint;
            } else {
              merged.push({ ...seg });
            }
          }

          // ── Save events (BULLETPROOF UPSERT — never create duplicates) ─
          for (const seg of merged) {
            // FIX: same 90-min rule as scan-history. 12h was creating ghost "en cours" events.
            const ptsAfterSeg = allPoints.filter(p => p.time > seg.lastPoint.time);
            const hasMovedOut  = ptsAfterSeg.length >= 2;
            const isStillInside = !hasMovedOut && (now - seg.lastPoint.time) < 90 * 60 * 1000;
            const entryTime     = seg.firstPoint.time;
            const exitTime      = isStillInside ? null : seg.lastPoint.time;
            const durMins       = exitTime ? Math.round((exitTime - entryTime) / 60000) : null;

            if (!isStillInside && durMins !== null && durMins < MIN_DWELL_MINS) continue;

            const zoneCtx = resolveZoneClientContext(seg.zone.name);

            // ── BULLETPROOF UPSERT ──────────────────────────────────────
            // Step 1: Find ANY open event for this truck+zone (ANY source).
            //   This catches both: (a) a pre-existing live-bot 15-min event
            //   and (b) a prior scan event. We keep the OLDEST entry time.
            const anyExistingOpen = await ZoneEvent.findOne({
              deviceId: String(truck.deviceId),
              exitTime: null,
              zoneName: seg.zone.name
            }).sort({ entryTime: 1 }); // oldest first

            if (anyExistingOpen) {
              // MERGE: only push entryTime EARLIER (never later), never overwrite a 2-month timestamp
              const betterEntryTime = Math.min(anyExistingOpen.entryTime, entryTime);
              const updateFields = {};

              if (betterEntryTime < anyExistingOpen.entryTime) {
                updateFields.entryTime   = betterEntryTime;
                updateFields.entryLat    = seg.firstPoint.lat;
                updateFields.entryLng    = seg.firstPoint.lng;
              }

              // If GPS history says the truck has LEFT, close this event with accurate data
              if (!isStillInside) {
                updateFields.exitTime        = exitTime;
                updateFields.durationMinutes = Math.round((exitTime - betterEntryTime) / 60000);
                updateFields.exitLat         = seg.lastPoint.lat;
                updateFields.exitLng         = seg.lastPoint.lng;
                updateFields.status          = 'terminé';
              }

              // Always stamp source and client context if missing
              updateFields.source = 'gps-history-scan';
              if (!anyExistingOpen.clientId && zoneCtx.clientId) {
                updateFields.clientId        = zoneCtx.clientId;
                updateFields.clientName      = zoneCtx.clientName;
                updateFields.finalClientId   = zoneCtx.finalClientId;
                updateFields.finalClientName = zoneCtx.finalClientName;
              }

              if (Object.keys(updateFields).length > 0) {
                await ZoneEvent.findByIdAndUpdate(anyExistingOpen._id, { $set: updateFields });
              }

              if (isStillInside) {
                await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: seg.zone.name });
              }

            } else {
              // Step 2: No open event exists → safe to create a brand new one
              await ZoneEvent.create({
                deviceId:    String(truck.deviceId),
                truckName:   truck.truckName,
                zoneName:    seg.zone.name,
                zoneType:    seg.zone.type || 'unknown',
                entryTime,   exitTime,
                durationMinutes: durMins,
                entryLat: seg.firstPoint.lat, entryLng: seg.firstPoint.lng,
                exitLat:  isStillInside ? null : seg.lastPoint.lat,
                exitLng:  isStillInside ? null : seg.lastPoint.lng,
                status:   isStillInside ? 'en cours' : 'terminé',
                source:   'gps-history-scan',
                clientId:        zoneCtx.clientId        || null,
                clientName:      zoneCtx.clientName      || null,
                finalClientId:   zoneCtx.finalClientId   || null,
                finalClientName: zoneCtx.finalClientName || null
              });
              if (isStillInside) {
                await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: seg.zone.name });
              }
            }
          }


          // If truck has no open event, clear _zoneEventZone
          const hasOpen = await ZoneEvent.exists({ deviceId: String(truck.deviceId), exitTime: null });
          if (!hasOpen) {
            await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: null });
          }

          await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { lastHistoryScanTime: now, needsHistoryScan: false });
        };

        // Per-truck timeout
        try {
          await Promise.race([
            truckJob(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout 5m')), TRUCK_TIMEOUT))
          ]);
        } catch (e) {
          INIT_STATE.progress.errors.push({ truck: truck.truckName, error: e.message });
          console.error(`[Init] ${truck.truckName} failed: ${e.message}`);
        }

        INIT_STATE.progress.done++;
        console.log(`[Init] ${INIT_STATE.progress.done}/${INIT_STATE.progress.total} — ${truck.truckName} done.`);
      }

      // ── Mark system as initialized ─────────────────────────────
      INIT_STATE.initialized = true;
      INIT_STATE.status = 'done';
      INIT_STATE.completedAt = new Date().toISOString();
      INIT_STATE.progress.currentTruck = 'Terminé ✅';

      // Persist across restarts
      await Settings.findOneAndUpdate({ id: 'global' }, { _initDone: true }, { upsert: true });

      console.log(`[Init] ✅ SYSTEM INITIALIZED. Live-bot is now ENABLED. ${INIT_STATE.progress.errors.length} errors.`);

    } catch (e) {
      INIT_STATE.status = 'error';
      INIT_STATE.progress.currentTruck = `Erreur: ${e.message}`;
      console.error('[Init] Fatal error:', e.message);
    }
  })();
});

// ════════════════════════════════════════════════════════════════
// POST /api/admin/force-sync
// Nuclear today sweep: delegates to the PROVEN scan-history endpoint.
// 1. Computes today's Algeria window (00:00 Algeria → now)
// 2. Deletes ALL today's zone events for each truck (clean slate per truck)
// 3. Calls scan-history (the battle-tested code) with forceAll=true
// 4. Also runs dedup pass on last 24h
// Fire-and-forget — returns immediately, scan runs in background.
// ════════════════════════════════════════════════════════════════
app.post('/api/admin/force-sync', checkAccess, async (req, res) => {
  try {
    const now = Date.now();
    const allTrucks = await Truck.find({}, 'deviceId truckName').lean();
    const allZones  = SYSTEM_SETTINGS.customLocations || [];
    if (!allZones.length) return res.status(400).json({ error: 'No zones configured' });

    // Algeria is UTC+1 — nuke last 2 days (yesterday 00:00 Algeria → now)
    // This covers both July 27 AND July 28 bad data in one sweep.
    const ALGERIA_OFFSET_MS = 60 * 60 * 1000;
    const twoDaysAgoAlgeria = new Date(now + ALGERIA_OFFSET_MS);
    twoDaysAgoAlgeria.setDate(twoDaysAgoAlgeria.getDate() - 1); // go to yesterday
    twoDaysAgoAlgeria.setHours(0, 0, 0, 0); // midnight
    const rangeStartUTC = twoDaysAgoAlgeria.getTime() - ALGERIA_OFFSET_MS;
    const rangeStartISO = new Date(rangeStartUTC).toISOString();
    const nowISO        = new Date(now).toISOString();

    // Respond immediately — scan runs in background
    res.json({
      success: true, trucksTotal: allTrucks.length,
      message: `Force sync (nuclear 2-day sweep) started — ${allTrucks.length} trucks. Window: ${rangeStartISO} → ${nowISO}. Refresh in 2–4 min.`
    });

    // ── Background: Step 1 — Nuclear delete today's events (clean slate) ───
    (async () => {
      try {
        const delResult = await ZoneEvent.deleteMany({ entryTime: { $gte: rangeStartUTC }, exitTime: { $ne: null } });
        console.log(`[ForceSync] 🗑️  Deleted ${delResult.deletedCount} CLOSED events (last 2 days) — open events preserved`);

        // Step 2 — Reset all truck zone states
        await Truck.updateMany({}, { $set: { _zoneEventZone: null } });
        console.log('[ForceSync] 🔄 Truck states reset → null');

        // Step 3 — Call runScanForWindow DIRECTLY (no HTTP, works on Render)
        console.log(`[ForceSync] 🔍 Starting GPS scan: ${rangeStartISO} → ${nowISO}`);
        const scanResult = await runScanForWindow(rangeStartUTC, now, true, null);
        console.log(`[ForceSync] ✅ NUCLEAR 2-DAY SWEEP COMPLETE — created=${scanResult.created} updated=${scanResult.updated} errors=${scanResult.errors?.length || 0} — ${new Date().toISOString()}`);
        // Hard cap REMOVED: Was force-closing open events >2h with 4h cap.
        // Trucks genuinely parked for days should stay open. Live bot handles real exits.
      } catch(e) { console.error('[ForceSync] Fatal:', e.message); }
    })();

  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/admin/repair-zones
// Deduplicates open events: for each truck+zone with multiple
// open events, keeps the OLDEST (preserves 2-month dates) and
// closes all newer duplicates. Also repairs _zoneEventZone state.
// Call this once after deploying V4.1, or anytime data looks off.
// ════════════════════════════════════════════════════════════════
app.post('/api/admin/repair-zones', checkAccess, async (req, res) => {
  try {
    const now = Date.now();
    let closedDuplicates = 0;
    let stateSynced = 0;

    // Step 1: Find all trucks that have multiple open events (exitTime: null)
    const openEvents = await ZoneEvent.find({ exitTime: null }).sort({ entryTime: 1 }); // oldest first

    // Group by deviceId+zoneName
    const grouped = {};
    for (const ev of openEvents) {
      const key = `${ev.deviceId}::${ev.zoneName}`;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(ev);
    }

    // For each group with > 1 open event: keep oldest, close the rest
    for (const key of Object.keys(grouped)) {
      const group = grouped[key]; // already sorted oldest first
      if (group.length <= 1) continue;

      const toKeep = group[0]; // oldest = the real 2-month event
      const toClose = group.slice(1); // all newer duplicates

      for (const dup of toClose) {
        await ZoneEvent.findByIdAndUpdate(dup._id, {
          exitTime: now,
          durationMinutes: Math.round((now - dup.entryTime) / 60000),
          status: 'terminé'
        });
        closedDuplicates++;
        console.log(`[Repair] Closed duplicate for ${dup.truckName} in ${dup.zoneName}: was ${new Date(dup.entryTime).toISOString()}, kept ${new Date(toKeep.entryTime).toISOString()}`);
      }
    }

    // Step 2: Sync _zoneEventZone on every truck
    const allTrucks = await Truck.find({}, 'deviceId truckName _zoneEventZone').lean();
    for (const truck of allTrucks) {
      const openEv = await ZoneEvent.findOne({ deviceId: String(truck.deviceId), exitTime: null }).sort({ entryTime: 1 });
      const correctZone = openEv ? openEv.zoneName : null;
      if (truck._zoneEventZone !== correctZone) {
        await Truck.findOneAndUpdate({ deviceId: String(truck.deviceId) }, { _zoneEventZone: correctZone });
        stateSynced++;
        console.log(`[Repair] State-sync ${truck.truckName}: ${truck._zoneEventZone} → ${correctZone}`);
      }
    }

    res.json({ success: true, closedDuplicates, stateSynced });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
// ════════════════════════════════════════════════════════════════
// POST /api/admin/fix-zone-events
// PURE DB CORRECTIVE — Zero GPS API calls.
// Uses each truck's current lat/lng (already in DB from last live poll)
// to determine if it is still inside its zone. Closes events where
// the truck is confirmed OUTSIDE without touching the GPS provider.
app.post('/api/admin/fix-zone-events', checkAccess, async (req, res) => {
  try {
    const MAX_STALE_DAYS = parseInt((req.body && req.body.maxOpenDays)) || 7;
    const now = Date.now();
    let closedOutside = 0, closedStale = 0, closedDuplicates = 0, stateSynced = 0, keptOpen = 0;

    const allZones = SYSTEM_SETTINGS.customLocations || [];

    // Helper: straight-line distance in metres
    function distM(lat1, lng1, lat2, lng2) {
      const R = 6371000;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLng = (lng2 - lng1) * Math.PI / 180;
      const a = Math.sin(dLat/2)*Math.sin(dLat/2) +
                Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*
                Math.sin(dLng/2)*Math.sin(dLng/2);
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    }

    // Get all open events
    const openEvents = await ZoneEvent.find({ exitTime: null }).sort({ entryTime: 1 }).lean();
    console.log('[Fix] Found ' + openEvents.length + ' open events to check');

    for (const ev of openEvents) {
      // Find zone config for this event
      const zoneConf = allZones.find(z => z.name === ev.zoneName);
      // Get current truck position from DB (no GPS API call)
      const truck = await Truck.findOne({ deviceId: String(ev.deviceId) }).lean();

      const truckLat = truck && Number.isFinite(parseFloat(truck.lat)) ? parseFloat(truck.lat) : null;
      const truckLng = truck && Number.isFinite(parseFloat(truck.lng)) ? parseFloat(truck.lng) : null;
      const lastUpdate = (truck && truck.lastUpdate) ? truck.lastUpdate : null;
      const ageDays = (now - ev.entryTime) / 86400000;

      // --- CASE 1: We have a current GPS position for this truck ---
      if (zoneConf && truckLat && truckLng) {
        const dist = distM(truckLat, truckLng, parseFloat(zoneConf.lat), parseFloat(zoneConf.lng));
        const radius = parseFloat(zoneConf.radius) || 100;
        
        // Anti-Drift Math: Allow a 400-meter buffer for parked trucks experiencing satellite bounce
        const DRIFT_BUFFER = 400; 
        const isDefinitelyOutside = dist > (radius + DRIFT_BUFFER);

        if (isDefinitelyOutside) {
          // Truck is confirmed OUTSIDE zone right now → close event
          // Use lastUpdate as exit time (that's when we last saw it outside)
          const exitAt = (lastUpdate && lastUpdate > ev.entryTime) ? lastUpdate : now;
          const dur = Math.round((exitAt - ev.entryTime) / 60000);
          await ZoneEvent.findByIdAndUpdate(ev._id, {
            exitTime: exitAt,
            durationMinutes: Math.max(0, dur),
            status: 'terminé'
          });
          closedOutside++;
          console.log('[Fix] CLOSED (truck outside): ' + ev.truckName + ' | ' + ev.zoneName +
            ' | was ' + Math.round(ageDays) + 'd open | dist=' + Math.round(dist) + 'm > ' + radius + 'm');
        } else {
          // Truck is still inside — keep open, just note it
          keptOpen++;
        }
      }
      // --- CASE 2: No position OR position too old → use age threshold ---
      else {
        const posAge = lastUpdate ? (now - lastUpdate) / 86400000 : 999;
        if (ageDays > MAX_STALE_DAYS || posAge > MAX_STALE_DAYS) {
          // No GPS signal for >7 days AND event has been open >7 days
          // Close at a reasonable time: entryTime + 16h (a workday) if very old,
          // or at lastUpdate if we have it
          let exitAt;
          if (lastUpdate && lastUpdate > ev.entryTime && posAge <= 30) {
            exitAt = lastUpdate;
          } else {
            exitAt = Math.min(ev.entryTime + 16 * 3600000, now); // 16h max if no data
          }
          const dur = Math.round((exitAt - ev.entryTime) / 60000);
          await ZoneEvent.findByIdAndUpdate(ev._id, {
            exitTime: exitAt,
            durationMinutes: Math.max(0, dur),
            status: 'terminé'
          });
          closedStale++;
          console.log('[Fix] CLOSED (stale/no GPS): ' + ev.truckName + ' | ' + ev.zoneName +
            ' | ' + Math.round(ageDays) + 'd open | posAge=' + Math.round(posAge) + 'd');
        } else {
          keptOpen++;
        }
      }
    }

    // --- Deduplicate ---
    // Pass 1: same truck + same zone → keep oldest, close rest
    // Pass 2: same truck in MULTIPLE zones → keep most recent open event, close rest
    // (a truck can only physically be in ONE zone at a time)
    const stillOpen = await ZoneEvent.find({ exitTime: null }).sort({ entryTime: 1 }).lean();

    // Group by truck+zone
    const byTruckZone = {};
    for (const ev of stillOpen) {
      const key = ev.deviceId + '::' + ev.zoneName;
      if (!byTruckZone[key]) byTruckZone[key] = [];
      byTruckZone[key].push(ev);
    }
    for (const key of Object.keys(byTruckZone)) {
      const grp = byTruckZone[key];
      if (grp.length <= 1) continue;
      // Keep oldest (first entry), close newer ones
      for (let i = 1; i < grp.length; i++) {
        await ZoneEvent.findByIdAndUpdate(grp[i]._id, {
          exitTime: now, durationMinutes: Math.round((now - grp[i].entryTime) / 60000), status: 'terminé'
        });
        closedDuplicates++;
        console.log('[Fix] CLOSED (same zone dup): ' + grp[i].truckName + ' | ' + grp[i].zoneName);
      }
    }

    // Group by truck only — a truck can only be in ONE zone
    const byTruck = {};
    const stillOpen2 = await ZoneEvent.find({ exitTime: null }).sort({ entryTime: -1 }).lean(); // newest first
    for (const ev of stillOpen2) {
      if (!byTruck[ev.deviceId]) byTruck[ev.deviceId] = [];
      byTruck[ev.deviceId].push(ev);
    }
    for (const devId of Object.keys(byTruck)) {
      const grp = byTruck[devId];
      if (grp.length <= 1) continue;
      // Keep most recent (index 0 = newest since sorted desc), close older conflicting zones
      const keep = grp[0];
      for (let i = 1; i < grp.length; i++) {
        const dup = grp[i];
        if (dup.zoneName === keep.zoneName) continue; // already handled above
        await ZoneEvent.findByIdAndUpdate(dup._id, {
          exitTime: now,
          durationMinutes: Math.round((now - new Date(dup.entryTime).getTime()) / 60000), status: 'terminé'
        });
        closedDuplicates++;
        console.log('[Fix] CLOSED (multi-zone conflict): ' + (dup.truckName||devId) + ' was in ' + dup.zoneName + ' AND ' + keep.zoneName + ' simultaneously');
      }
    }

    // --- Sync _zoneEventZone on ALL trucks from DB truth ---
    const allTrucks = await Truck.find({}).lean();
    for (const t of allTrucks) {
      const openEv = await ZoneEvent.findOne({ deviceId: String(t.deviceId), exitTime: null }).sort({ entryTime: 1 });
      const correctZone = openEv ? openEv.zoneName : null;
      if (t._zoneEventZone !== correctZone) {
        await Truck.findOneAndUpdate({ deviceId: String(t.deviceId) }, { _zoneEventZone: correctZone });
        stateSynced++;
        console.log('[Fix] SYNC: ' + (t.truckName||t.deviceId) + ' | ' + t._zoneEventZone + ' → ' + correctZone);
      }
    }

    const msg = closedOutside + ' fermes (hors-zone) + ' + closedStale + ' fermes (inactifs) + ' +
                closedDuplicates + ' doublons + ' + stateSynced + ' etats syncs | ' + keptOpen + ' gardes ouverts';
    console.log('[Fix] Done: ' + msg);
    res.json({ success: true, closedOutside, closedStale, closedDuplicates, stateSynced, keptOpen, summary: msg });
  } catch (e) {
    console.error('[Fix] fix-zone-events error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ════════════════════════════════════════════════════════════════
// POST /api/zone-events/correctif-v5
// V5 CORRECTIF MULTI-LAYER — Nettoie, vérifie, et supprime les faux événements
// Layer 1: Supprime les "auto/live-bot"
// Layer 2: Supprime les glitchs (<15 min) sans opération
// Layer 3: Normalise les événements fermés restants
// Layer 4: Re-vérifie tous les événements 'vérifié' des 7 derniers jours via GPS history
app.post('/api/zone-events/correctif-v5', checkAccess, async (req, res) => {
  try {
    const now = Date.now();
    // 1. Supprimer les événements auto et live-bot
    const delAuto = await ZoneEvent.deleteMany({ $or: [{ source: 'auto' }, { source: 'live-bot' }] });
    const deletedAutoCount = delAuto.deletedCount || 0;

    // 2. Supprimer les glitchs (< 15 minutes) fermés SANS opération liée
    const delGlitch = await ZoneEvent.deleteMany({
      exitTime: { $ne: null }, durationMinutes: { $lt: 15 },
      $or: [{ operationId: null }, { operationId: '' }]
    });
    const deletedGlitchesCount = delGlitch.deletedCount || 0;

    // 3. Normaliser tous les événements fermés restants vers la norme V5
    const closedRes = await ZoneEvent.updateMany(
      { exitTime: { $ne: null }, source: { $ne: 'vérifié' } },
      { $set: { source: 'vérifié', entryConfirmed: true, exitConfirmed: true, lastVerifiedAt: now, verificationLayer: 'correctif' } }
    );
    const updatedCount = closedRes.modifiedCount || 0;

    // 4. Backtrack STRICT sur TOUS les événements en cours (va supprimer les faux!)
    const openEvents = await ZoneEvent.find({ exitTime: null }).lean();
    let backtracksQueued = 0;
    for (const ev of openEvents) {
      const zConf = (SYSTEM_SETTINGS.customLocations || []).find(z => z.name === ev.zoneName);
      if (zConf) {
        setTimeout(() => runEntryBacktrack(ev._id, ev.deviceId, zConf, ev.entryTime).catch(() => {}), 200 * backtracksQueued);
        backtracksQueued++;
      }
    }

    // 5. LAYER 4: Re-vérifier GPS history sur tous les événements 'vérifié' des 7 derniers jours
    const sevenDAgo = now - 7 * 24 * 3600000;
    const oldVerified = await ZoneEvent.find({
      source: 'v\u00e9rifi\u00e9', entryTime: { $gte: sevenDAgo },
      $or: [{ operationId: null }, { operationId: '' }]
    }).lean();
    const cZones = SYSTEM_SETTINGS.customLocations || [];
    let deepDeleted = 0, deepReverified = 0;

    for (const ev of oldVerified) {
      const z4 = cZones.find(z => z.name === ev.zoneName);
      if (!z4) continue;
      const lat4 = parseFloat(z4.lat), lng4 = parseFloat(z4.lng), rad4 = z4.radius || 500;
      try {
        const raw4 = await fetchGpsHistoryWindow(ev.deviceId, ev.entryTime - 300000, (ev.exitTime || ev.entryTime + 86400000) + 300000);
        if (!Array.isArray(raw4) || raw4.length === 0) continue;
        const pts4 = normalizeGpsHistoryMessages(raw4, ev.deviceId, getTruckConfig(ev.deviceId))
          .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        const inside4 = pts4.filter(p => calculateDistance(p.lat, p.lng, lat4, lng4) <= rad4);
        if (inside4.length < MIN_IN_ZONE_POINTS) {
          if (!ev.exitTime || (ev.durationMinutes && ev.durationMinutes < MIN_DWELL_MINUTES)) {
            await ZoneEvent.findByIdAndDelete(ev._id);
          } else {
            await ZoneEvent.findByIdAndUpdate(ev._id, { source: 'auto', entryConfirmed: false, exitConfirmed: false });
          }
          deepDeleted++;
        } else { deepReverified++; }
      } catch (_) {}
    }

    console.log(`[Correctif V5] ✅ Done: ${updatedCount} vérifiés, ${deletedAutoCount} autos, ${deletedGlitchesCount} glitchs, ${backtracksQueued} backtracks, ${deepDeleted} faux supprimés, ${deepReverified} re-confirmés`);
    res.json({
      success: true, verifiedCount: updatedCount, deletedAuto: deletedAutoCount,
      deletedGlitches: deletedGlitchesCount, backtracksQueued, deepDeleted, deepReverified,
      message: `V5 Correctif: ${updatedCount} vérifiés, ${deletedAutoCount} autos, ${deletedGlitchesCount} glitchs, ${deepDeleted} faux événements GPS supprimés.`
    });
  } catch (e) {
    console.error('[Correctif V5] Erreur:', e.message);
    res.status(500).json({ error: e.message });
  }
});


// ════════════════════════════════════════════════════════════════
// ⚡ GPS RADAR — LAYER 5: ULTIMATE ON-DEMAND VERIFICATION
// POST /api/zone-events/gps-radar
// The most thorough verification possible. Fetches raw GPS history
// for every event in the given date range, applies all dwell checks,
// and stamps confirmed events as verificationLayer='gps-radar'.
// Events that FAIL are deleted (drive-by / ghost).
// Body: { startMs, endMs, deviceIds? }
// ════════════════════════════════════════════════════════════════

const radarState = {
  isRunning: false, startedAt: null,
  total: 0, processed: 0, confirmed: 0, deleted: 0, errors: 0,
  lastFinishedAt: null, lastResult: null
};

app.get('/api/gps-radar/status', checkAccess, (req, res) => {
  res.json({ ...radarState });
});

app.post('/api/zone-events/gps-radar', checkAccess, async (req, res) => {
  if (radarState.isRunning) {
    return res.status(409).json({ error: 'GPS Radar is already running.', progress: radarState });
  }
  const { startMs, endMs, deviceIds } = req.body;
  if (!startMs || !endMs) return res.status(400).json({ error: 'startMs and endMs are required' });

  const radarStart = Date.now();
  Object.assign(radarState, {
    isRunning: true, startedAt: radarStart,
    total: 0, processed: 0, confirmed: 0, deleted: 0, errors: 0, lastResult: null
  });

  res.json({ ok: true, message: 'GPS Radar started. Poll /api/gps-radar/status for live progress.' });

  (async () => {
    try {
      const allZones = SYSTEM_SETTINGS.customLocations || [];
      const query = { entryTime: { $gte: Number(startMs), $lte: Number(endMs) } };
      if (Array.isArray(deviceIds) && deviceIds.length > 0)
        query.deviceId = { $in: deviceIds.map(String) };

      const events = await ZoneEvent.find(query).lean();
      radarState.total = events.length;
      console.log(`[GPS-Radar] Started: ${events.length} events | ${new Date(startMs).toISOString()} => ${new Date(endMs).toISOString()}`);

      for (const ev of events) {
        radarState.processed++;
        const zone = allZones.find(z => z.name === ev.zoneName);
        if (!zone) { radarState.errors++; continue; }

        const zoneLat = parseFloat(zone.lat), zoneLng = parseFloat(zone.lng), zoneRadius = zone.radius || 500;
        const cfg = getTruckConfig(ev.deviceId);

        try {
          const wStart = ev.entryTime - 300000;
          const wEnd   = ev.exitTime ? ev.exitTime + 300000 : ev.entryTime + 24 * 3600000;
          const raw    = await fetchGpsHistoryWindow(ev.deviceId, wStart, wEnd);

          if (!Array.isArray(raw) || raw.length === 0) { radarState.errors++; continue; }

          const pts = normalizeGpsHistoryMessages(raw, ev.deviceId, cfg)
            .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time))
            .sort((a, b) => a.time - b.time);

          const inZone   = pts.filter(p => calculateDistance(p.lat, p.lng, zoneLat, zoneLng) <= zoneRadius);
          const dwellMin = inZone.length >= 2 ? (inZone[inZone.length-1].time - inZone[0].time) / 60000 : 0;
          const hasSlow  = inZone.some(p => p.speed == null || p.speed <= MAX_ENTRY_SPEED_KMH);
          const passes   = inZone.length >= MIN_IN_ZONE_POINTS && dwellMin >= MIN_DWELL_FOR_ENTRY_MIN && hasSlow;

          if (!passes) {
            await ZoneEvent.findByIdAndDelete(ev._id);
            await Truck.findOneAndUpdate({ deviceId: String(ev.deviceId), _zoneEventZone: ev.zoneName }, { _zoneEventZone: null });
            radarState.deleted++;
            console.log(`[GPS-Radar] DELETED: ${ev.truckName} in "${ev.zoneName}" — ${inZone.length}pts / ${Math.round(dwellMin)}min`);
          } else {
            const realEntry = inZone[0].time;
            const realExit  = ev.exitTime ? Math.max(ev.exitTime, inZone[inZone.length-1].time) : null;
            const dur = realExit ? Math.round((realExit - realEntry) / 60000) : null;
            await ZoneEvent.findByIdAndUpdate(ev._id, {
              entryTime: realEntry, exitTime: realExit, durationMinutes: dur,
              entryConfirmed: true, exitConfirmed: !!realExit,
              source: 'v\u00e9rifi\u00e9', verificationLayer: 'gps-radar', lastVerifiedAt: Date.now()
            });
            radarState.confirmed++;
          }
        } catch (evErr) {
          radarState.errors++;
          console.warn(`[GPS-Radar] Err ${ev.truckName}/${ev.zoneName}: ${evErr.message}`);
        }
      }

      radarState.lastResult = { confirmed: radarState.confirmed, deleted: radarState.deleted, errors: radarState.errors, total: radarState.total, durationMs: Date.now() - radarStart };
      radarState.lastFinishedAt = Date.now();
      console.log(`[GPS-Radar] DONE: confirmed=${radarState.confirmed} | deleted=${radarState.deleted} | errors=${radarState.errors}`);
    } catch (fatalErr) {
      console.error('[GPS-Radar] FATAL:', fatalErr.message);
    } finally {
      radarState.isRunning = false;
    }
  })();
});

app.get('/api/clients', checkAccess, async (req, res) => {
  try {
    let clients = SYSTEM_SETTINGS.clients;
    if (!clients || !clients.length) {
      const doc = await Settings.findOne({ id: 'global' }).lean();
      if (doc && doc.clients) clients = doc.clients;
    }
    res.json(clients || []);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/clients', checkAccess, async (req, res) => {
  try {
    const { name, color } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });
    const newClient = { id: Date.now().toString(36) + Math.random().toString(36).slice(2,6), name, color: color || '#22c55e', finalClients: [] };
    await Settings.findOneAndUpdate({ id: 'global' }, { $setOnInsert: { clients: [] } }, { upsert: true });
    await Settings.updateOne({ id: 'global' }, { $push: { clients: newClient } });
    if (!SYSTEM_SETTINGS.clients) SYSTEM_SETTINGS.clients = [];
    SYSTEM_SETTINGS.clients.push(newClient);
    res.json(newClient);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/clients/:id', checkAccess, async (req, res) => {
  try {
    const { name, color } = req.body;
    const update = {};
    if (name) update['clients.$.name'] = name;
    if (color) update['clients.$.color'] = color;
    await Settings.updateOne({ id: 'global', 'clients.id': req.params.id }, { $set: update });
    const c = (SYSTEM_SETTINGS.clients || []).find(x => x.id === req.params.id);
    if (c) { if (name) c.name = name; if (color) c.color = color; }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/clients/:id', checkAccess, async (req, res) => {
  try {
    await Settings.updateOne({ id: 'global' }, { $pull: { clients: { id: req.params.id } } });
    SYSTEM_SETTINGS.clients = (SYSTEM_SETTINGS.clients || []).filter(x => x.id !== req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/clients/:id/final-clients', checkAccess, async (req, res) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });
    const fc = { id: Date.now().toString(36) + Math.random().toString(36).slice(2,6), name };
    await Settings.updateOne({ id: 'global', 'clients.id': req.params.id }, { $push: { 'clients.$.finalClients': fc } });
    const c = (SYSTEM_SETTINGS.clients || []).find(x => x.id === req.params.id);
    if (c) { if (!c.finalClients) c.finalClients = []; c.finalClients.push(fc); }
    res.json(fc);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/clients/:clientId/final-clients/:fcId', checkAccess, async (req, res) => {
  try {
    await Settings.updateOne({ id: 'global', 'clients.id': req.params.clientId },
      { $pull: { 'clients.$.finalClients': { id: req.params.fcId } } });
    const c = (SYSTEM_SETTINGS.clients || []).find(x => x.id === req.params.clientId);
    if (c) c.finalClients = (c.finalClients || []).filter(x => x.id !== req.params.fcId);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

async function geocodeAlgeriaPlace(query) {
  const q = String(query || '').trim();
  if (!q) return null;
  const low = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hub = (typeof ALGERIA_LOGISTICS_HUBS !== 'undefined' ? ALGERIA_LOGISTICS_HUBS : []).find((h) => {
    const hn = String(h.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const hw = String(h.wilaya || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return low.includes(hn) || hn.includes(low) || (hw && low.includes(hw));
  });
  if (hub) return { lat: hub.lat, lng: hub.lng, source: 'hub' };
  try {
    const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(q + ', Algeria')}&limit=1&apiKey=832c356155ea435abedef3b97ea6ac7f`;
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const j = await r.json();
      const f = j && j.features && j.features[0];
      if (f && f.geometry && Array.isArray(f.geometry.coordinates)) {
        return { lat: Number(f.geometry.coordinates[1]), lng: Number(f.geometry.coordinates[0]), source: 'geoapify' };
      }
    }
  } catch (_) {}
  return null;
}

app.post('/api/clients/import-bulk', checkAccess, async (req, res) => {
  try {
    const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : [];
    const autoGeocode = req.body && req.body.autoGeocode !== false;
    if (!rows.length) return res.status(400).json({ error: 'Aucune ligne client fournie' });
    const doc = await Settings.findOneAndUpdate({ id: 'global' }, { $setOnInsert: { clients: [], customLocations: [] } }, { upsert: true, new: true });
    const clients = Array.isArray(doc.clients) ? doc.clients.map((c) => (c.toObject ? c.toObject() : Object.assign({}, c))) : [];
    const zones = Array.isArray(doc.customLocations) ? doc.customLocations.slice() : [];
    const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let createdClients = 0, createdFC = 0, zonesSynced = 0, geocoded = 0;

    for (const r of rows.slice(0, 500)) {
      const cName = String(r.clientName || r.client || '').trim();
      if (!cName) continue;
      let cl = clients.find((x) => norm(x.name) === norm(cName));
      if (!cl) {
        cl = { id: 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: cName, color: r.color || '#3b82f6', icon: r.icon || 'fa-building', address: r.address || '', wilaya: r.wilaya || '', phone: r.phone || '', finalClients: [] };
        clients.push(cl); createdClients++;
      }
      if (!Array.isArray(cl.finalClients)) cl.finalClients = [];
      let lat = Number(r.lat), lng = Number(r.lng);
      if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && r.coords) {
        const m = String(r.coords).match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
        if (m) { lat = Number(m[1]); lng = Number(m[2]); }
      }
      const fcName = String(r.finalClientName || r.finalClient || r.subClient || '').trim();
      const siteName = String(r.siteName || r.zoneName || fcName || cName).trim();
      const radius = Math.max(100, Math.min(5000, Number(r.radius) || 500));
      const role = String(r.role || (fcName ? 'delivery' : 'loading')).toLowerCase();
      if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && autoGeocode) {
        const g = await geocodeAlgeriaPlace([fcName || cName, r.address, r.wilaya].filter(Boolean).join(', '));
        if (g) { lat = g.lat; lng = g.lng; geocoded++; }
      }
      let fcObj = null;
      if (fcName) {
        fcObj = cl.finalClients.find((f) => norm(f.name) === norm(fcName));
        if (!fcObj) {
          fcObj = { id: 'fc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: fcName, color: r.color || cl.color, phone: r.phone || '', address: r.address || '', wilaya: r.wilaya || '', radius, role: 'delivery', notes: r.notes || '' };
          cl.finalClients.push(fcObj); createdFC++;
        }
        if (Number.isFinite(lat) && Number.isFinite(lng)) { fcObj.lat = lat; fcObj.lng = lng; }
      } else if (Number.isFinite(lat) && Number.isFinite(lng)) {
        cl.lat = lat; cl.lng = lng; cl.radius = radius;
      }
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const zIdx = zones.findIndex((z) => norm(z.name) === norm(siteName));
        const zObj = { name: siteName, lat, lng, radius, type: 'client', color: cl.color || '#3b82f6', clientId: cl.id, finalClientId: fcObj ? fcObj.id : undefined, role };
        if (zIdx >= 0) zones[zIdx] = Object.assign({}, zones[zIdx], zObj); else zones.push(zObj);
        zonesSynced++;
      }
    }
    await Settings.updateOne({ id: 'global' }, { $set: { clients, customLocations: zones } });
    SYSTEM_SETTINGS.clients = clients;
    SYSTEM_SETTINGS.customLocations = zones;
    res.json({ success: true, createdClients, createdFC, zonesSynced, geocoded, totalClients: clients.length, totalZones: zones.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/clients/geocode-gaps', checkAccess, async (req, res) => {
  try {
    const doc = await Settings.findOne({ id: 'global' });
    if (!doc) return res.json({ success: true, filled: 0 });
    const clients = Array.isArray(doc.clients) ? doc.clients.map((c) => (c.toObject ? c.toObject() : Object.assign({}, c))) : [];
    const zones = Array.isArray(doc.customLocations) ? doc.customLocations.slice() : [];
    const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let filled = 0;
    for (const cl of clients) {
      if (!Number.isFinite(Number(cl.lat)) || !Number.isFinite(Number(cl.lng))) {
        const g = await geocodeAlgeriaPlace([cl.name, cl.address, cl.wilaya].filter(Boolean).join(', '));
        if (g) {
          cl.lat = g.lat; cl.lng = g.lng; filled++;
          if (!zones.some((z) => z.clientId === cl.id && !z.finalClientId)) {
            zones.push({ name: cl.name, lat: g.lat, lng: g.lng, radius: cl.radius || 500, type: 'client', color: cl.color || '#3b82f6', clientId: cl.id, role: 'loading' });
          }
        }
      }
      for (const fc of (cl.finalClients || [])) {
        if (!Number.isFinite(Number(fc.lat)) || !Number.isFinite(Number(fc.lng))) {
          const g = await geocodeAlgeriaPlace([fc.name, fc.address, fc.wilaya, cl.wilaya].filter(Boolean).join(', '));
          if (g) {
            fc.lat = g.lat; fc.lng = g.lng; filled++;
            if (!zones.some((z) => z.finalClientId === fc.id || norm(z.name) === norm(fc.name))) {
              zones.push({ name: fc.name, lat: g.lat, lng: g.lng, radius: fc.radius || 500, type: 'client', color: fc.color || cl.color || '#22c55e', clientId: cl.id, finalClientId: fc.id, role: 'delivery' });
            }
          }
        }
      }
    }
    await Settings.updateOne({ id: 'global' }, { $set: { clients, customLocations: zones } });
    SYSTEM_SETTINGS.clients = clients;
    SYSTEM_SETTINGS.customLocations = zones;
    res.json({ success: true, filled, totalClients: clients.length, totalZones: zones.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/zone-operations/check-conflict', checkAccess, async (req, res) => {
  try {
    const { deviceId, excludeId } = req.query;
    if (!deviceId) return res.json([]);
    const filter = { deviceId, status: { $in: ['pending', 'active'] } };
    if (excludeId) filter._id = { $ne: excludeId };
    const conflicts = await ZoneOperation.find(filter).lean();
    res.json(conflicts);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ============================================================
// 🚛 ZONE OPERATIONS — CRUD ENDPOINTS
// ============================================================

// GET /api/zone-operations/active — only pending/active
app.get('/api/zone-operations/active', checkAccess, async (req, res) => {
  try {
    const ops = await ZoneOperation.find({ status: { $in: ['pending', 'active'] } }).sort({ updatedAt: -1 }).lean();
    res.json(ops);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// GET /api/zone-operations — list all, filterable
app.get('/api/zone-operations', checkAccess, async (req, res) => {
  try {
    const filter = {};
    const { status, truck, zone, start, end, source } = req.query;
    if (status) filter.status = status;
    if (truck) filter.truckName = { $regex: truck, $options: 'i' };
    if (zone) filter['route.zoneName'] = zone;
    if (source) filter.source = source;
    if (start || end) {
      filter.createdAt = {};
      if (start) filter.createdAt.$gte = new Date(start);
      if (end)   filter.createdAt.$lte = new Date(end);
    }
    const ops = await ZoneOperation.find(filter).sort({ updatedAt: -1 }).limit(1000).lean();
    res.json(ops);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// POST /api/zone-operations — create new (manual or auto)
app.post('/api/zone-operations', checkAccess, async (req, res) => {
  try {
    const { operationName, truckName, deviceId, route, planStart, planEnd, notes, source } = req.body;
    if (!operationName || !truckName || !deviceId) return res.status(400).json({ error: 'operationName, truckName, deviceId required' });
    if (!route || !Array.isArray(route) || route.length === 0) return res.status(400).json({ error: 'At least one route stop required' });
    const op = await ZoneOperation.create({
      operationName, truckName, deviceId, route, planStart, planEnd,
      notes: notes || '', source: source || 'manual'
    });
    res.json(op);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// POST /api/zone-operations/:id/stops/:stopIndex/skip — explicitly skip/bypass a stop (F22)
app.post('/api/zone-operations/:id/stops/:stopIndex/skip', checkAccess, async (req, res) => {
  try {
    const op = await ZoneOperation.findById(req.params.id);
    if (!op) return res.status(404).json({ error: 'Opération introuvable' });
    const idx = parseInt(req.params.stopIndex, 10);
    if (isNaN(idx) || idx < 0 || !Array.isArray(op.route) || !op.route[idx]) {
      return res.status(400).json({ error: 'Index d\'arrêt invalide' });
    }
    const stop = op.route[idx];
    if (stop.status !== 'pending') {
      return res.status(400).json({ error: `Impossible d'ignorer un arrêt avec le statut '${stop.status}' (seuls les arrêts 'pending' peuvent être ignorés)` });
    }
    stop.status = 'skipped';
    stop.skipReason = (req.body && req.body.reason) ? String(req.body.reason).trim() : 'Ignoré manuellement';
    stop.actualDeparture = Date.now();

    // Check if all stops are now departed or skipped -> auto-complete
    const allDone = op.route.length > 0 && op.route.every(s => ['departed', 'skipped'].includes(s.status));
    if (allDone) {
      op.status = 'completed';
    } else if (op.status === 'pending') {
      op.status = 'active';
    }
    op.updatedAt = new Date();
    await op.save();
    console.log(`[OpLink] Stop ${idx} ("${stop.zoneName}") of op "${op.operationName}" skipped. Status: ${op.status}`);
    res.json(op);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/zone-operations/:id — update with auto-completion guard
app.put('/api/zone-operations/:id', checkAccess, async (req, res) => {
  try {
    const { routeTimings, ...rest } = req.body;
    const update = { ...rest, updatedAt: new Date() };
    const existing = await ZoneOperation.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    // If routeTimings is provided, merge timing edits into existing route stops
    if (routeTimings && Array.isArray(routeTimings)) {
      if (existing.route) {
        routeTimings.forEach((t, i) => {
          if (existing.route[i]) {
            if (t.expectedArrival !== undefined) existing.route[i].expectedArrival = t.expectedArrival;
            if (t.expectedDeparture !== undefined) existing.route[i].expectedDeparture = t.expectedDeparture;
            if (t.errorMarginMinutes !== undefined) existing.route[i].errorMarginMinutes = t.errorMarginMinutes;
            if (t.status !== undefined && ['pending','arrived','departed','late','skipped'].includes(t.status)) {
              existing.route[i].status = t.status;
            }
            if (t.skipReason !== undefined) existing.route[i].skipReason = t.skipReason;
          }
        });
        update.route = existing.route;
      }
    }

    const currentRoute = update.route || existing.route || [];
    const allDone = currentRoute.length > 0 && currentRoute.every(s => ['departed','skipped'].includes(s.status));
    if (allDone && (!update.status || update.status === 'active' || update.status === 'pending')) {
      update.status = 'completed';
    }

    const op = await ZoneOperation.findByIdAndUpdate(req.params.id, update, { new: true }).lean();
    res.json(op);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// DELETE /api/zone-operations/:id
app.delete('/api/zone-operations/:id', checkAccess, async (req, res) => {
  try {
    const op = await ZoneOperation.findByIdAndDelete(req.params.id);
    if (!op) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true, deleted: op._id });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// ============================================================
// 📊 ZONE OPERATIONS — POWER BI FLAT TABLE
// GET /api/zone-operations/powerbi?token=...&truck=&status=
// Returns one row per route stop with signature metadata on top
// ============================================================
app.get('/api/zone-operations/powerbi', async (req, res) => {
  const tok = req.query.token || req.headers['x-access-code'];
  const isValidKey = (tok === POWERBI_TOKEN || tok === process.env.ACCESS_CODE) ? true : !!(await ApiKey.findOne({ token: tok }));
  if (!isValidKey) return res.status(401).json({ error: 'Unauthorized' });
  try {
    let { truck, status, start, end, period } = req.query;
      
      if (period === 'today') {
        const now = new Date();
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
      }
    const filter = {};
    if (truck) filter.truckName = { $regex: truck, $options: 'i' };
    if (status) filter.status = status;
    if (start || end) {
      filter.createdAt = {};
      if (start) filter.createdAt.$gte = new Date(start);
      if (end)   filter.createdAt.$lte = new Date(end);
    }
    const ops = await ZoneOperation.find(filter).sort({ createdAt: -1 }).limit(5000).lean();
    const SIG = { _Exported_From: 'Website dedsite.online — dev by Chikhaoui Abderrahime', _Dev: 'Chikhaoui Abderrahime', _Version: 'Fleet Analytics v2.0', _Export_Timestamp: new Date().toISOString(), _Server_Time: new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' }) };
    const rows = [];
    for (const op of ops) {
      for (const stop of (op.route || [])) {
        const expArr = stop.expectedArrival ? new Date(stop.expectedArrival) : null;
        const actArr = stop.actualArrival   ? new Date(stop.actualArrival)   : null;
        const expDep = stop.expectedDeparture ? new Date(stop.expectedDeparture) : null;
        const actDep = stop.actualDeparture   ? new Date(stop.actualDeparture)   : null;
        const delayMins = (expArr && actArr) ? Math.round((actArr - expArr) / 60000) : null;
        const meta = getZoneClientMeta(stop.zoneName);
        rows.push({
          ...meta,
          Operation:          op.operationName,
          Type:               op.source === 'auto' ? 'Auto (bot)' : 'Manuel (utilisateur)',
          Camion:             op.truckName,
          Zone:               stop.zoneName,
          Statut_Stop:        stop.status,
          Statut_Operation:   op.status,
          Arrivee_Prevue:     expArr ? expArr.toISOString() : null,
          Arrivee_Reelle:     actArr ? actArr.toISOString() : null,
          Depart_Prevu:       expDep ? expDep.toISOString() : null,
          Depart_Reel:        actDep ? actDep.toISOString() : null,
          Retard_Minutes:     delayMins,
          Temps_Attente_Min:  stop.waitingTimeMinutes || null,
          Marge_Erreur_Min:   stop.errorMarginMinutes || 30,
          Date_Page:          new Date().toISOString().slice(0, 10),
          Heure_Algerie:      new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' }),
          Notes:              op.notes || '',
          ...SIG
        });
      }
    }
    return sendPowerBIResponse(req, res, rows, 'zone_operations');
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ============================================================
// 📊 POWER BI — REAL-TIME + HISTORICAL ENDPOINTS
// ============================================================
//
// HISTORICAL (use in Power BI Desktop "Get Data → Web"):
//   All zones:   https://dedgps.site/api/zone-events/powerbi?token=fleet_powerbi_2025
//   One zone:    https://dedgps.site/api/zone-events/powerbi/SITE_DED_BISKRA?token=fleet_powerbi_2025
//   With dates:  https://dedgps.site/api/zone-events/powerbi/SITE_DED_BISKRA?token=fleet_powerbi_2025&start=2026-01-01&end=2026-12-31
//
// LIVE (trucks currently in zone, elapsed chargement time):
//   All zones:   https://dedgps.site/api/zone-events/powerbi-live?token=fleet_powerbi_2025
//   One zone:    https://dedgps.site/api/zone-events/powerbi-live/SITE_DED_BISKRA?token=fleet_powerbi_2025
//
// REAL-TIME STREAMING → Set POWERBI_PUSH_URL in Render env vars.
//   Every entry/exit is pushed automatically — Power BI updates in seconds.
// ============================================================

// ============================================================
// 🔑 API KEYS & SMART REAL-TIME SYNC FEEDS (Accessible to App Users — no Superuser OTP needed)
// ============================================================
function sanitizeApiFeedPayload(body) {
  const b = body || {};
  const arr = (v) => Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean) : [];
  return {
    ...(b.name !== undefined ? { name: String(b.name || '').trim() } : {}),
    ...(b.description !== undefined ? { description: String(b.description || '').trim() } : {}),
    ...(b.feedType !== undefined ? { feedType: String(b.feedType || 'zone-live-realtime').trim() } : {}),
    ...(b.zones !== undefined ? { zones: arr(b.zones) } : {}),
    ...(b.clients !== undefined ? { clients: arr(b.clients) } : {}),
    ...(b.trucks !== undefined ? { trucks: arr(b.trucks) } : {}),
    ...(b.period !== undefined ? { period: String(b.period || '7d').trim() } : {}),
    ...(b.format !== undefined ? { format: String(b.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json' } : {}),
    ...(b.extraOpt !== undefined ? { extraOpt: String(b.extraOpt || '').trim() } : {}),
    ...(b.fields !== undefined ? { fields: arr(b.fields) } : {}),
    ...(b.refreshSec !== undefined ? { refreshSec: Math.max(1, Math.min(300, Number(b.refreshSec) || 2)) } : {}),
    updatedAt: new Date()
  };
}

app.get('/api/keys', checkAccess, async (req, res) => {
  try {
    const keys = await ApiKey.find().sort({ createdAt: -1 }).lean();
    res.json(keys);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/keys', checkAccess, async (req, res) => {
  try {
    const clean = sanitizeApiFeedPayload(req.body);
    if (!clean.name) return res.status(400).json({ error: 'Le nom du flux API est requis' });
    const uuid = require('crypto').randomUUID().replace(/-/g, '') + Math.random().toString(36).substring(2, 8);
    const newKey = new ApiKey({ ...clean, token: 'pb_' + uuid });
    await newKey.save();
    res.json(newKey);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/keys/:id', checkAccess, async (req, res) => {
  try {
    const clean = sanitizeApiFeedPayload(req.body);
    if (clean.name === '') return res.status(400).json({ error: 'Le nom du flux API ne peut pas être vide' });
    const updated = await ApiKey.findByIdAndUpdate(req.params.id, { $set: clean }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Flux API introuvable' });
    res.json(updated);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/keys/:id', checkAccess, async (req, res) => {
  try {
    await ApiKey.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// Shared auth + query builder for PowerBI routes
async function powerbiAuth(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const authHdr = String(req.headers.authorization || '');
  const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : '';
  const token = req.query.token || req.headers['x-api-token'] || bearer;
  if (!token) {
    res.status(403).json({ error: "Token manquant. Ajoutez ?token=... à l'URL." });
    return false;
  }
  if (token === POWERBI_TOKEN) return true; // Legacy token support
  const keyDoc = await ApiKey.findOne({ token });
  if (!keyDoc) {
    res.status(403).json({ error: "Token invalide ou révoqué." });
    return false;
  }
  return true;
}

function flattenPowerBIRow(r) {
  if (!r || typeof r !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (v === null || v === undefined) out[k] = '';
    else if (v instanceof Date) out[k] = v.toISOString();
    else if (Array.isArray(v)) out[k] = v.map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ');
    else if (typeof v === 'object') out[k] = JSON.stringify(v);
    else out[k] = v;
  }
  return out;
}

async function sendPowerBIResponse(req, res, rows, filenameBase, defaultCols = []) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const fmt = String((req.query && req.query.format) || 'json').toLowerCase();
  const rawArr = Array.isArray(rows) ? rows : (rows && typeof rows === 'object' ? [rows] : []);
  const arr = rawArr.map(flattenPowerBIRow);
  if (fmt === 'json') return res.json(arr);

  const cols = [];
  const seen = new Set();
  arr.forEach((r) => Object.keys(r).forEach((k) => { if (!seen.has(k)) { seen.add(k); cols.push(k); } }));
  if (!cols.length && Array.isArray(defaultCols) && defaultCols.length) defaultCols.forEach((k) => cols.push(k));
  if (!cols.length) cols.push('Statut');
  const safeBase = String(filenameBase || 'douroub_api').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fname = `${safeBase}_${new Date().toISOString().slice(0, 10)}`;

  if (fmt === 'html') {
    const escH = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const thead = '<thead><tr>' + cols.map((c) => `<th>${escH(c)}</th>`).join('') + '</tr></thead>';
    const tbody = '<tbody>' + arr.map((r) => '<tr>' + cols.map((c) => `<td>${escH(r[c])}</td>`).join('') + '</tr>').join('') + '</tbody>';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${escH(safeBase)}</title><style>body{font-family:Segoe UI,Arial,sans-serif;font-size:12px;margin:12px}table{border-collapse:collapse;width:100%}th{background:#1e3a8a;color:#fff;padding:6px 8px;text-align:left;border:1px solid #cbd5e1}td{padding:5px 8px;border:1px solid #cbd5e1}</style></head><body><table id="douroub_data" border="1">${thead}${tbody}</table></body></html>`);
  }

  if (fmt === 'xlsx') {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Douroub FleetOS';
    const ws = wb.addWorksheet(safeBase.slice(0, 31) || 'Donnees');
    ws.columns = cols.map((c) => ({ header: c, key: c, width: Math.max(14, Math.min(34, c.length + 5)) }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    arr.forEach((r) => ws.addRow(r));
    const buf = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${fname}.xlsx"`);
    return res.send(Buffer.from(buf));
  }

  // CSV: standard comma delimiter by default (Power BI & Excel Web auto-detect cleanly), ';' if ?sep=;
  const sep = req.query.sep === ';' ? ';' : ',';
  const escCsv = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return (s.includes(sep) || /[",\n\r]/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [cols.map(escCsv).join(sep)];
  arr.forEach((r) => lines.push(cols.map((c) => escCsv(r[c])).join(sep)));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${fname}.csv"`);
  return res.send('\uFEFF' + lines.join('\r\n'));
}

function resolvePeriodBounds(query) {
  let { start, end, period } = query || {};
  const now = new Date();
  if (period === 'today') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
  } else if (/^\d+d$/i.test(String(period || ''))) {
    const days = parseInt(period, 10);
    start = new Date(now.getTime() - (days - 1) * 86400000).toISOString();
    end = now.toISOString();
  }
  return { start, end };
}

async function buildZoneFilter(req, zoneParam) {
  const { truck, client, finalClient } = req.query;
  const { start, end } = resolvePeriodBounds(req.query);
  const filter = {};

  const zoneName = zoneParam || req.query.zone;
  if (zoneName) filter.zoneName = { $regex: decodeURIComponent(zoneName).trim(), $options: 'i' };
  if (truck) filter.truckName = { $regex: truck, $options: 'i' };
  if (client) {
    const cZones = (SYSTEM_SETTINGS.customLocations || []).filter((z) => z.clientId === client || String(z.name || '').toLowerCase().includes(String(client).toLowerCase())).map((z) => z.name);
    filter.$or = [{ clientId: client }, { clientName: { $regex: client, $options: 'i' } }, ...(cZones.length ? [{ zoneName: { $in: cZones } }] : [])];
  }
  if (finalClient) {
    filter.$and = [...(filter.$and || []), { $or: [{ finalClientId: finalClient }, { finalClientName: { $regex: finalClient, $options: 'i' } }] }];
  }
  if (start || end) {
    filter.entryTime = {};
    if (start) filter.entryTime.$gte = new Date(start).getTime();
    if (end)   filter.entryTime.$lte = new Date(end).getTime();
  }
  return filter;
}

const ZONE_PBI_COLS = ['Camion', 'Zone', 'Type_Zone', 'Client', 'Client_Final', 'Date_Entree', 'Date_Sortie', 'Duree_Minutes', 'Statut', 'Operation'];
// HISTORICAL — all zones
app.get('/api/zone-events/powerbi', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const filter = await buildZoneFilter(req, null);
    const events = await ZoneEvent.find(filter).sort({ entryTime: -1 }).limit(10000).lean();
    const now = Date.now();
    sendPowerBIResponse(req, res, events.map(e => formatZoneEventForPowerBI(e, now)), 'zone_events', ZONE_PBI_COLS);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// HISTORICAL — specific zone in URL path
app.get('/api/zone-events/powerbi/:zone', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const filter = await buildZoneFilter(req, req.params.zone);
    const events = await ZoneEvent.find(filter).sort({ entryTime: -1 }).limit(10000).lean();
    const now = Date.now();
    sendPowerBIResponse(req, res, events.map(e => formatZoneEventForPowerBI(e, now)), 'zone_events_' + req.params.zone, ZONE_PBI_COLS);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// LIVE — trucks currently inside
app.get('/api/zone-events/powerbi-live', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const filter = { exitTime: null };
    if (req.query.zone) filter.zoneName = { $regex: req.query.zone, $options: 'i' };
    if (req.query.truck) filter.truckName = { $regex: req.query.truck, $options: 'i' };
    const events = await ZoneEvent.find(filter).sort({ entryTime: -1 }).lean();
    const now = Date.now();
    sendPowerBIResponse(req, res, events.map(e => formatZoneEventForPowerBI(e, now)), 'zone_live', ZONE_PBI_COLS);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// LIVE — specific zone in URL path
app.get('/api/zone-events/powerbi-live/:zone', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const filter = { exitTime: null, zoneName: { $regex: decodeURIComponent(req.params.zone).trim(), $options: 'i' } };
    const events = await ZoneEvent.find(filter).sort({ entryTime: -1 }).lean();
    const now = Date.now();
    sendPowerBIResponse(req, res, events.map(e => formatZoneEventForPowerBI(e, now)), 'zone_live_' + req.params.zone, ZONE_PBI_COLS);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// INFO — list all available zones + clients + 12 API endpoints
app.get('/api/zone-events/powerbi-zones', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const zones = await ZoneEvent.distinct('zoneName');
    const customLocs = Array.isArray(SYSTEM_SETTINGS.customLocations) ? SYSTEM_SETTINGS.customLocations : [];
    const clients = Array.isArray(SYSTEM_SETTINGS.clients) ? SYSTEM_SETTINGS.clients : [];
    const base = process.env.RENDER_EXTERNAL_URL || 'https://dedgps.site';
    if (['csv', 'html', 'xlsx'].includes(String(req.query.format || '').toLowerCase()) || req.query.flat === '1') {
      const rows = customLocs.map((z) => {
        const ctx = resolveZoneClientContext(z.name);
        return { Zone: z.name, Type: z.type || 'client', Role: z.role || (z.finalClientId ? 'delivery' : 'loading'), Client: ctx.clientName || '', Client_Final: ctx.finalClientName || '', Latitude: z.lat, Longitude: z.lng, Rayon_m: z.radius || 500 };
      });
      return sendPowerBIResponse(req, res, rows, 'zones_referentiel', ['Zone', 'Type', 'Role', 'Client', 'Client_Final', 'Latitude', 'Longitude', 'Rayon_m']);
    }
    res.json({
      base, availableZones: zones.sort(),
      configuredZonesCount: customLocs.length, clientsCount: clients.length,
      zones: customLocs.map((z) => ({ name: z.name, type: z.type || 'client', role: z.role || (z.finalClientId ? 'delivery' : 'loading'), lat: z.lat, lng: z.lng, radius: z.radius || 500, ...resolveZoneClientContext(z.name) })),
      endpoints: {
        zoneEvents: `${base}/api/zone-events/powerbi?token=...`,
        zoneLive: `${base}/api/zone-events/powerbi-live?token=...`,
        zoneOperations: `${base}/api/zone-operations/powerbi?token=...`,
        missions: `${base}/api/powerbi/missions?token=...`,
        missionLegs: `${base}/api/powerbi/missions?mode=legs&token=...`,
        clients: `${base}/api/powerbi/clients?token=...`,
        fleet: `${base}/api/powerbi/fleet?token=...`,
        drivers: `${base}/api/powerbi/drivers?token=...`,
        maintenance: `${base}/api/powerbi/maintenance?token=...`,
        refuels: `${base}/api/powerbi/refuels?token=...`,
        speeding: `${base}/api/powerbi/speeding?token=...`,
        kpiSummary: `${base}/api/powerbi/kpi-summary?token=...`
      },
      streaming: POWERBI_PUSH_URL ? '✅ Real-time push configured' : '⚠️ Not configured'
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ════════════════════════════════════════════════════════════════
// 📊 POWER BI ENTERPRISE API SUITE — 8 ADDITIONAL FEEDS (JSON + CSV)
// ════════════════════════════════════════════════════════════════
app.get('/api/powerbi/missions', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const { truck, client, finalClient, status, mode } = req.query;
    const { start, end } = resolvePeriodBounds(req.query);
    const filter = { eventType: 'mission_start' };
    if (truck) filter.truckName = { $regex: truck, $options: 'i' };
    if (status) filter.status = status;
    if (client) filter.$or = [{ clientId: client }, { clientName: { $regex: client, $options: 'i' } }];
    if (finalClient) filter.$and = [{ $or: [{ finalClientId: finalClient }, { finalClientName: { $regex: finalClient, $options: 'i' } }] }];
    if (start || end) { filter.timestamp = {}; if (start) filter.timestamp.$gte = new Date(start); if (end) filter.timestamp.$lte = new Date(end); }
    const list = await FleetAssignmentHistory.find(filter).sort({ timestamp: -1 }).limit(5000).lean();
    if (String(mode || '').toLowerCase() === 'legs') {
      const legRows = [];
      list.forEach((m) => {
        const legs = Array.isArray(m.legs) && m.legs.length ? m.legs : [{ seq: 1, type: 'loading', zoneName: m.origin }, { seq: 2, type: 'delivery', zoneName: m.destination }];
        legs.forEach((l, idx) => legRows.push({
          Mission_ID: m.historyId, Ordre: m.orderRef || '', Source: m.isAutoDetected ? 'Auto-GPS' : 'Planifiée',
          Statut_Mission: m.status, Camion: m.truckName || '', Chauffeur: m.driverName || '', Remorque: m.trailerPlate || '',
          Etape_Num: l.seq || (idx + 1), Type_Etape: l.type || 'stop', Zone_Etape: l.zoneName || '',
          Client: l.clientName || m.clientName || '', Client_Final: l.finalClientName || m.finalClientName || '',
          Entree: l.enteredAt ? new Date(l.enteredAt).toISOString() : '', Sortie: l.exitedAt ? new Date(l.exitedAt).toISOString() : '',
          Duree_Min: l.dwellMinutes || 0, Odometre: l.odometer || 0, Note: l.note || ''
        }));
      });
      return sendPowerBIResponse(req, res, legRows, 'missions_etapes');
    }
    const rows = list.map((m) => ({
      Mission_ID: m.historyId, Ordre: m.orderRef || '', Source: m.isAutoDetected ? 'Auto-GPS' : 'Planifiée',
      Statut: m.status, Phase: m.currentPhase || '', Camion: m.truckName || '', Plaque: m.truckPlate || '',
      Chauffeur: m.driverName || '', Remorque: m.trailerPlate || '', Client: m.clientName || '', Client_Final: m.finalClientName || '',
      Origine: m.origin || '', Destination: m.destination || '', Fret: m.cargo || '',
      Nb_Etapes: Array.isArray(m.legs) ? m.legs.length : 2,
      Parcours_Complet: (Array.isArray(m.legs) && m.legs.length ? m.legs.map((l) => l.finalClientName || l.zoneName).filter(Boolean).join(' -> ') : `${m.origin || ''} -> ${m.destination || ''}`),
      Date_Debut: m.startDate ? new Date(m.startDate).toISOString() : '', Date_Fin: m.endDate ? new Date(m.endDate).toISOString() : '',
      Km_Depart: m.startOdometer || 0, Km_Fin: m.endOdometer || 0, Distance_Km: m.distanceKm || m.estimatedDistanceKm || 0,
      Notes: m.notes || '', Par: m.performedBy || ''
    }));
    sendPowerBIResponse(req, res, rows, 'missions');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/clients', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const clients = Array.isArray(SYSTEM_SETTINGS.clients) ? SYSTEM_SETTINGS.clients : [];
    const zones = Array.isArray(SYSTEM_SETTINGS.customLocations) ? SYSTEM_SETTINGS.customLocations : [];
    const since30 = Date.now() - 30 * 86400000;
    const [zEvs, mEvs] = await Promise.all([
      ZoneEvent.find({ entryTime: { $gte: since30 } }).select('zoneName clientId finalClientId').lean(),
      FleetAssignmentHistory.find({ eventType: 'mission_start', timestamp: { $gte: new Date(since30) } }).select('clientId finalClientId').lean()
    ]);
    const rows = [];
    clients.forEach((c) => {
      const cZone = zones.find((z) => z.clientId === c.id && !z.finalClientId);
      rows.push({
        Client_ID: c.id, Client_Parent: c.name, Client_Final: '', Niveau: 'Parent', Role: (cZone && cZone.role) || 'loading',
        Wilaya: c.wilaya || '', Adresse: c.address || '', Telephone: c.phone || '',
        Zone_GPS: (cZone && cZone.name) || c.name, Latitude: c.lat || (cZone && cZone.lat) || null, Longitude: c.lng || (cZone && cZone.lng) || null,
        Rayon_m: c.radius || (cZone && cZone.radius) || 500, Has_GPS: Boolean((c.lat && c.lng) || cZone),
        Visites_30j: zEvs.filter((e) => e.clientId === c.id || (cZone && e.zoneName === cZone.name)).length,
        Missions_30j: mEvs.filter((m) => m.clientId === c.id).length
      });
      (c.finalClients || []).forEach((fc) => {
        const fZone = zones.find((z) => z.finalClientId === fc.id);
        rows.push({
          Client_ID: fc.id, Client_Parent: c.name, Client_Final: fc.name, Niveau: 'Client Final', Role: fc.role || (fZone && fZone.role) || 'delivery',
          Wilaya: fc.wilaya || c.wilaya || '', Adresse: fc.address || '', Telephone: fc.phone || '',
          Zone_GPS: (fZone && fZone.name) || fc.name, Latitude: fc.lat || (fZone && fZone.lat) || null, Longitude: fc.lng || (fZone && fZone.lng) || null,
          Rayon_m: fc.radius || (fZone && fZone.radius) || 500, Has_GPS: Boolean((fc.lat && fc.lng) || fZone),
          Visites_30j: zEvs.filter((e) => e.finalClientId === fc.id || (fZone && e.zoneName === fZone.name)).length,
          Missions_30j: mEvs.filter((m) => m.finalClientId === fc.id).length
        });
      });
    });
    sendPowerBIResponse(req, res, rows, 'clients_correlations');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/fleet', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const [trucks, drivers, trailers] = await Promise.all([Truck.find({}).lean(), Driver.find({}).lean(), Trailer.find({}).lean()]);
    const drvByDev = new Map(); drivers.forEach((d) => { if (d.assignedTruckDeviceId) drvByDev.set(String(d.assignedTruckDeviceId), d); });
    const trlByDev = new Map(); trailers.forEach((t) => { if (t.attachedTruckDeviceId) trlByDev.set(String(t.attachedTruckDeviceId), t); });
    const qTruck = String(req.query.truck || '').trim().toLowerCase();
    const rows = trucks.filter((t) => !qTruck || String(t.truckName || '').toLowerCase().includes(qTruck)).map((t) => {
      const d = drvByDev.get(String(t.deviceId));
      const tr = trlByDev.get(String(t.deviceId));
      return {
        Device_ID: t.deviceId, Camion: t.truckName || t.deviceId, Immatriculation: t.immatriculation || '', Chassis: t.chassisNumber || '',
        Situation: t.situation || 'disponible', Chauffeur: (d && d.name) || t.driverName || '', Tel_Chauffeur: (d && d.phone) || t.driverPhone || '',
        Statut_Chauffeur: (d && d.situation) || '', Remorque: (tr && tr.immatriculation) || t.trailer || '', Type_Remorque: (tr && tr.type) || t.trailerType || '',
        Vitesse_kmh: Number(t.speed) || 0, Carburant_L: Math.round(Number(t.lastFuelLiters) || 0), Carburant_Pct: Math.round(Number(t.lastFuelPercent) || 0),
        Odometre_Km: Math.round(Number(t.odometer || t.manualOdometer) || 0), Zone_Actuelle: t.zone || '',
        Mission_Active: t.currentMissionId || '', Origine: t.currentOrigin || '', Destination: t.currentDestination || '',
        Latitude: t.lat || null, Longitude: t.lng || null, Derniere_MAJ: t.lastUpdate ? new Date(t.lastUpdate).toISOString() : ''
      };
    });
    sendPowerBIResponse(req, res, rows, 'flotte_dispo');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/drivers', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    if (String(req.query.includeHistory || '').toLowerCase() === 'true') {
      const { start, end } = resolvePeriodBounds(req.query);
      const filter = {};
      if (req.query.truck) filter.truckName = { $regex: req.query.truck, $options: 'i' };
      if (start || end) { filter.timestamp = {}; if (start) filter.timestamp.$gte = new Date(start); if (end) filter.timestamp.$lte = new Date(end); }
      const hist = await FleetAssignmentHistory.find(filter).sort({ timestamp: -1 }).limit(5000).lean();
      return sendPowerBIResponse(req, res, hist.map((h) => ({
        Date: h.timestamp ? new Date(h.timestamp).toISOString() : '', Type_Evenement: h.eventType, Entite: h.entityType || '',
        Chauffeur: h.driverName || '', Camion: h.truckName || '', De_Camion: h.fromTruckName || '', Vers_Camion: h.toTruckName || '',
        Situation_Avant: h.previousSituation || '', Situation_Apres: h.newSituation || '', Remorque: h.trailerPlate || '',
        Statut: h.status || '', Notes: h.notes || '', Par: h.performedBy || ''
      })), 'historique_chauffeurs');
    }
    const filter = req.query.situation ? { situation: req.query.situation } : {};
    const list = await Driver.find(filter).sort({ name: 1 }).lean();
    sendPowerBIResponse(req, res, list.map((d) => ({
      Driver_ID: d.driverId, Nom: d.name, Telephone: d.phone || '', Situation: d.situation || 'disponible',
      Camion_Affecte: d.assignedTruckName || '', Remorque: d.assignedTrailer || '', Permis: d.licenseNumber || '',
      Categorie: d.licenseCategory || '', Expiration_Permis: d.licenseExpiry ? new Date(d.licenseExpiry).toISOString().slice(0, 10) : '',
      Notes: d.notes || ''
    })), 'chauffeurs');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/maintenance', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const { start, end } = resolvePeriodBounds(req.query);
    const filter = {};
    if (req.query.truck) filter.truckName = { $regex: req.query.truck, $options: 'i' };
    if (req.query.type) filter.type = { $regex: req.query.type, $options: 'i' };
    if (start || end) { filter.date = {}; if (start) filter.date.$gte = new Date(start); if (end) filter.date.$lte = new Date(end); }
    const list = await Maintenance.find(filter).sort({ date: -1 }).limit(5000).lean();
    sendPowerBIResponse(req, res, list.map((m) => ({
      Date: m.date ? new Date(m.date).toISOString() : '', Camion: m.truckName || '', Type: m.type || '',
      Statut: m.status || '', Odometre: m.odometer || 0, Atelier_Lieu: m.location || '', Cout_DA: m.cost || 0,
      Technicien: m.technician || '', Auto: m.isAuto ? 'Oui' : 'Non', Verifie: m.verified ? 'Oui' : 'Non', Note: m.note || ''
    })), 'maintenance_vidanges');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/refuels', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const { start, end } = resolvePeriodBounds(req.query);
    const filter = {};
    if (req.query.truck) filter.truckName = { $regex: req.query.truck, $options: 'i' };
    if (req.query.isInternal === 'true' || req.query.isInternal === 'false') filter.isInternal = req.query.isInternal === 'true';
    if (start || end) { filter.timestamp = {}; if (start) filter.timestamp.$gte = new Date(start); if (end) filter.timestamp.$lte = new Date(end); }
    const list = await Refuel.find(filter).sort({ timestamp: -1 }).limit(5000).lean();
    sendPowerBIResponse(req, res, list.map((r) => ({
      Date: r.timestamp ? new Date(r.timestamp).toISOString() : '', Camion: r.truckName || '',
      Litres_Ajoutes: Math.round(Number(r.addedLiters) || 0), Avant_L: Math.round(Number(r.oldLevel) || 0),
      Apres_L: Math.round(Number(r.newLevel) || 0), Lieu: r.locationRaw || '',
      Type_Station: r.isInternal ? 'Site Interne' : 'Externe', Source: r.source || ''
    })), 'gasoil_pleins');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/speeding', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const { start, end } = resolvePeriodBounds(req.query);
    const filter = {};
    if (req.query.truck) filter.truckName = { $regex: req.query.truck, $options: 'i' };
    if (start || end) { filter.timestamp = {}; if (start) filter.timestamp.$gte = new Date(start); if (end) filter.timestamp.$lte = new Date(end); }
    const list = await SpeedViolation.find(filter).sort({ timestamp: -1 }).limit(5000).lean();
    sendPowerBIResponse(req, res, list.map((v) => ({
      Date: v.timestamp ? new Date(v.timestamp).toISOString() : '', Camion: v.truckName || '',
      Vitesse_kmh: v.speed || 0, Limite_kmh: v.limit || 90, Duree_Min: v.durationMinutes || 0,
      Lieu: v.locationName || '', Latitude: v.lat || null, Longitude: v.lng || null
    })), 'exces_vitesse');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/kpi-summary', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const since30 = new Date(Date.now() - 30 * 86400000);
    const [trucks, drivers, trailers, inZone, activeMissions, refuels30, maint30, speed30] = await Promise.all([
      Truck.countDocuments({}), Driver.countDocuments({}), Trailer.countDocuments({}),
      ZoneEvent.countDocuments({ exitTime: null }),
      FleetAssignmentHistory.countDocuments({ eventType: 'mission_start', status: 'active' }),
      Refuel.aggregate([{ $match: { timestamp: { $gte: since30 } } }, { $group: { _id: null, totalL: { $sum: '$addedLiters' }, count: { $sum: 1 } } }]),
      Maintenance.countDocuments({ date: { $gte: since30 } }),
      SpeedViolation.countDocuments({ timestamp: { $gte: since30 } })
    ]);
    const clients = Array.isArray(SYSTEM_SETTINGS.clients) ? SYSTEM_SETTINGS.clients : [];
    const totalFC = clients.reduce((s, c) => s + ((c.finalClients && c.finalClients.length) || 0), 0);
    const kpi = {
      Timestamp: new Date().toISOString(), Total_Camions: trucks, Total_Chauffeurs: drivers, Total_Remorques: trailers,
      Camions_En_Zone_Live: inZone, Missions_Actives: activeMissions,
      Clients_Parents: clients.length, Clients_Finaux: totalFC, Zones_GPS: (SYSTEM_SETTINGS.customLocations || []).length,
      Gasoil_30j_Litres: Math.round((refuels30[0] && refuels30[0].totalL) || 0), Pleins_30j: (refuels30[0] && refuels30[0].count) || 0,
      Interventions_30j: maint30, Exces_Vitesse_30j: speed30
    };
    return sendPowerBIResponse(req, res, [kpi], 'kpi_summary');
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/kpi-drivers', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const kpi = await backendMaintenance.computeDriverAndTruckKPIs({ Driver, Truck, FleetAssignmentHistory, Refuel, Maintenance, SpeedViolation, ZoneEvent }, { days: req.query.days || '90', driverName: req.query.driver || '' });
    const rows = (kpi.drivers || []).map((d) => ({
      Chauffeur: d.name, Statut: d.currentSituation, Camion_Actuel: d.assignedTruckName || '', Dispo_Pct: d.availabilityPct,
      Missions_Fois: d.situations.mission.count, Missions_Jours: d.situations.mission.days,
      Repos_Fois: d.situations.repos.count, Repos_Jours: d.situations.repos.days,
      Maladie_Fois: d.situations.maladie.count, Maladie_Jours: d.situations.maladie.days,
      Conge_Fois: d.situations.conge.count, Conge_Jours: d.situations.conge.days,
      Recup_Fois: d.situations.recup.count, Recup_Jours: d.situations.recup.days,
      Camions_Conduits: (d.trucksDriven || []).join(', '), Rotations: d.truckSwapsCount, Exces_Vitesse: d.speedViolations
    }));
    return sendPowerBIResponse(req, res, rows, 'kpi_chauffeurs', ['Chauffeur', 'Statut', 'Camion_Actuel', 'Dispo_Pct', 'Missions_Fois', 'Repos_Jours', 'Maladie_Jours']);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/kpi-trucks', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const kpi = await backendMaintenance.computeDriverAndTruckKPIs({ Driver, Truck, FleetAssignmentHistory, Refuel, Maintenance, SpeedViolation, ZoneEvent }, { days: req.query.days || '90', truckName: req.query.truck || '' });
    const rows = (kpi.trucks || []).map((t) => ({
      Camion: t.truckName, Chassis: t.chassisNumber || '', Immatriculation: t.immatriculation || '',
      Chauffeur_Actuel: t.currentDriver || '', Uptime_Pct: t.uptimePct,
      Missions_Fois: t.situations.mission.count, Missions_Jours: t.situations.mission.days,
      Maint_Fois: t.situations.maintenance.count, Maint_Jours: t.situations.maintenance.days,
      Panne_Fois: t.situations.panne.count, Panne_Jours: t.situations.panne.days,
      Chauffeurs_Rotations: (t.driversRotated || []).join(', '), Visites_Zones: t.totalZoneVisits || 0,
      Top_Zone: t.topZone || '', Gasoil_L: t.fuelLiters, Cout_Maint_DA: t.maintenanceCostDA, Anomalies_Recurrentes: t.recurringAnomaliesCount
    }));
    return sendPowerBIResponse(req, res, rows, 'kpi_camions', ['Camion', 'Chassis', 'Uptime_Pct', 'Missions_Fois', 'Maint_Jours', 'Panne_Jours', 'Visites_Zones', 'Gasoil_L']);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/powerbi/recurring', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const st = await backendMaintenance.evaluateRecurringRules({ Truck, Refuel, FleetAssignmentHistory, ZoneEvent, SpeedViolation, Maintenance, getSettings: () => SYSTEM_SETTINGS }, { category: req.query.category || 'all' });
    const rows = (st.alerts || []).map((a) => ({
      Camion: a.truckName, Chauffeur: a.driverName || '', Regle: a.ruleName, Categorie: a.category,
      Variable: a.triggerType, Zone_Cible: a.targetZoneName || '', Utilise: a.usage, Norme: a.intervalValue,
      Restant: a.remaining, Unite: a.unit, Progression_Pct: a.progressPct, Statut: a.status,
      Dernier_Changement: a.lastDate ? new Date(a.lastDate).toISOString() : '', Derniere_Anomalie: a.lastAnomaly
    }));
    return sendPowerBIResponse(req, res, rows, 'regles_recurrentes', ['Camion', 'Regle', 'Categorie', 'Utilise', 'Norme', 'Restant', 'Statut']);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 1-Click Microsoft Excel Live Web Query (.iqy) — double-click in Windows to sync live in Excel!
app.get('/api/powerbi/excel-connect', async (req, res) => {
  if (!(await powerbiAuth(req, res))) return;
  try {
    const rawTarget = String(req.query.target || '/api/zone-events/powerbi-live');
    if (!rawTarget.startsWith('/api/')) return res.status(400).json({ error: 'target invalide' });
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const targetUrl = new URL(`${proto}://${host}${rawTarget}`);
    if (!targetUrl.searchParams.get('token')) targetUrl.searchParams.set('token', String(req.query.token || ''));
    targetUrl.searchParams.set('format', 'html');
    const safeName = String(req.query.name || 'Douroub_Live').replace(/[^a-zA-Z0-9_-]/g, '_');
    const iqy = `WEB\r\n1\r\n${targetUrl.toString()}\r\n\r\nSelection=1\r\nFormatting=None\r\nPreFormattedTextToColumns=True\r\nConsecutiveDelimitersAsOne=True\r\nSingleBlockTextImport=False\r\n`;
    res.setHeader('Content-Type', 'text/x-ms-iqy; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.iqy"`);
    return res.send(iqy);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ════════════════════════════════════════════════════════════════
// ⚡ SMART SAVED API FEEDS & REAL-TIME SECOND-BY-SECOND SSE STREAM
// ════════════════════════════════════════════════════════════════
function formatHHMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function projectFeedFields(rows, fields) {
  if (!Array.isArray(fields) || !fields.length) return rows;
  if (!Array.isArray(rows)) {
    const out = {}; fields.forEach((f) => { if (f in rows) out[f] = rows[f]; }); return Object.keys(out).length ? out : rows;
  }
  return rows.map((r) => {
    const out = {}; fields.forEach((f) => { if (r && f in r) out[f] = r[f]; });
    return Object.keys(out).length ? out : r;
  });
}

async function buildCustomFeedData(keyDoc, qOverrides = {}) {
  const feedType = String(qOverrides.feedType || keyDoc.feedType || 'zone-live-realtime');
  const zones = Array.isArray(keyDoc.zones) && keyDoc.zones.length ? keyDoc.zones : (qOverrides.zones ? String(qOverrides.zones).split(',').map((s) => s.trim()).filter(Boolean) : []);
  const clients = Array.isArray(keyDoc.clients) && keyDoc.clients.length ? keyDoc.clients : [];
  const trucks = Array.isArray(keyDoc.trucks) && keyDoc.trucks.length ? keyDoc.trucks : [];
  const period = qOverrides.period || keyDoc.period || '7d';
  const { start, end } = resolvePeriodBounds({ start: qOverrides.start, end: qOverrides.end, period });
  const now = Date.now();
  const zLow = zones.map((z) => z.toLowerCase());
  const cLow = clients.map((c) => c.toLowerCase());
  const tLow = trucks.map((t) => t.toLowerCase());
  const matchZ = (n) => !zLow.length || zLow.includes(String(n || '').toLowerCase());
  const matchT = (n, id) => !tLow.length || tLow.includes(String(n || '').toLowerCase()) || tLow.includes(String(id || '').toLowerCase());
  const matchC = (cid, cname, fcid) => !cLow.length || cLow.includes(String(cid || '').toLowerCase()) || cLow.includes(String(cname || '').toLowerCase()) || cLow.includes(String(fcid || '').toLowerCase());

  if (feedType === 'zone-live-realtime') {
    const [evs, dbTrucks] = await Promise.all([ZoneEvent.find({ exitTime: null }).sort({ entryTime: -1 }).lean(), Truck.find({}).lean()]);
    const tMap = new Map(); dbTrucks.forEach((t) => { tMap.set(String(t.deviceId), t); if (t.truckName) tMap.set(t.truckName, t); });
    const rows = evs.filter((e) => {
      const ctx = resolveZoneClientContext(e.zoneName);
      return matchZ(e.zoneName) && matchT(e.truckName, e.deviceId) && matchC(e.clientId || ctx.clientId, e.clientName || ctx.clientName, e.finalClientId || ctx.finalClientId);
    }).map((e) => {
      const sec = Math.max(0, Math.floor((now - new Date(e.entryTime).getTime()) / 1000));
      const tk = tMap.get(String(e.deviceId)) || tMap.get(e.truckName) || {};
      const zMeta = (SYSTEM_SETTINGS.customLocations || []).find((z) => z.name === e.zoneName) || {};
      const ctx = resolveZoneClientContext(e.zoneName);
      return {
        Camion: e.truckName || e.deviceId, Chauffeur: tk.driverName || '', Remorque: tk.trailer || '',
        Zone: e.zoneName, Role_Zone: zMeta.type === 'maintenance' ? 'Atelier/Vidange' : (zMeta.type === 'douroub' ? 'Base DED' : ((zMeta.finalClientId || zMeta.role === 'delivery') ? 'Livraison' : 'Chargement')),
        Client_Parent: ctx.clientName || e.clientName || '', Client_Final: ctx.finalClientName || e.finalClientName || '',
        Entree: new Date(e.entryTime).toISOString(), Duree_Secondes: sec, Duree_Minutes: Math.round(sec / 60), Duree_HHMMSS: formatHHMMSS(sec),
        Statut_Temps: sec > 4 * 3600 ? 'Retard >4h' : (sec > 2 * 3600 ? 'Attention >2h' : 'Normal'),
        Operation: e.operationName || '', Mission_Active: tk.currentMissionId || '', Destination: tk.currentDestination || '',
        Vitesse_kmh: Number(tk.speed) || 0, Carburant_L: Math.round(Number(tk.lastFuelLiters) || 0),
        Odometre_Km: Math.round(Number(tk.odometer || tk.manualOdometer) || 0), Server_Timestamp: new Date(now).toISOString()
      };
    });
    return projectFeedFields(rows, keyDoc.fields);
  }
  if (feedType === 'zone-events') {
    const filter = {};
    if (start || end) { filter.entryTime = {}; if (start) filter.entryTime.$gte = new Date(start).getTime(); if (end) filter.entryTime.$lte = new Date(end).getTime(); }
    const evs = await ZoneEvent.find(filter).sort({ entryTime: -1 }).limit(5000).lean();
    const rows = evs.filter((e) => matchZ(e.zoneName) && matchT(e.truckName, e.deviceId) && matchC(e.clientId, e.clientName, e.finalClientId)).map((e) => formatZoneEventForPowerBI(e, now));
    return projectFeedFields(rows, keyDoc.fields);
  }
  if (feedType === 'missions' || feedType === 'mission-legs') {
    const filter = { eventType: 'mission_start' };
    if (start || end) { filter.timestamp = {}; if (start) filter.timestamp.$gte = new Date(start); if (end) filter.timestamp.$lte = new Date(end); }
    const list = (await FleetAssignmentHistory.find(filter).sort({ timestamp: -1 }).limit(3000).lean()).filter((m) => matchT(m.truckName, m.truckDeviceId) && matchC(m.clientId, m.clientName, m.finalClientId) && (!zLow.length || matchZ(m.origin) || matchZ(m.destination) || (m.legs || []).some((l) => matchZ(l.zoneName))));
    if (feedType === 'mission-legs') {
      const legs = [];
      list.forEach((m) => (m.legs && m.legs.length ? m.legs : [{ seq: 1, type: 'loading', zoneName: m.origin }, { seq: 2, type: 'delivery', zoneName: m.destination }]).forEach((l, i) => legs.push({ Mission_ID: m.historyId, Source: m.isAutoDetected ? 'Auto-GPS' : 'Planifiée', Statut: m.status, Camion: m.truckName || '', Chauffeur: m.driverName || '', Etape: l.seq || i + 1, Type: l.type || 'stop', Zone: l.zoneName || '', Client: l.clientName || m.clientName || '', Client_Final: l.finalClientName || m.finalClientName || '', Entree: l.enteredAt ? new Date(l.enteredAt).toISOString() : '', Sortie: l.exitedAt ? new Date(l.exitedAt).toISOString() : '', Duree_Min: l.dwellMinutes || 0 })));
      return projectFeedFields(legs, keyDoc.fields);
    }
    return projectFeedFields(list.map((m) => ({ Mission_ID: m.historyId, Source: m.isAutoDetected ? 'Auto-GPS' : 'Planifiée', Statut: m.status, Camion: m.truckName || '', Chauffeur: m.driverName || '', Remorque: m.trailerPlate || '', Client: m.clientName || '', Client_Final: m.finalClientName || '', Origine: m.origin || '', Destination: m.destination || '', Nb_Etapes: (m.legs || []).length, Parcours: (m.legs || []).map((l) => l.finalClientName || l.zoneName).filter(Boolean).join(' -> '), Distance_Km: m.distanceKm || m.estimatedDistanceKm || 0, Debut: m.startDate ? new Date(m.startDate).toISOString() : '', Fin: m.endDate ? new Date(m.endDate).toISOString() : '' })), keyDoc.fields);
  }
  if (feedType === 'clients') {
    const clList = Array.isArray(SYSTEM_SETTINGS.clients) ? SYSTEM_SETTINGS.clients : [];
    const zList = Array.isArray(SYSTEM_SETTINGS.customLocations) ? SYSTEM_SETTINGS.customLocations : [];
    const rows = [];
    clList.forEach((c) => {
      const cz = zList.find((z) => z.clientId === c.id && !z.finalClientId);
      rows.push({ Client_Parent: c.name, Client_Final: '', Niveau: 'Parent', Role: (cz && cz.role) || 'loading', Wilaya: c.wilaya || '', Zone_GPS: (cz && cz.name) || c.name, Latitude: c.lat || (cz && cz.lat) || null, Longitude: c.lng || (cz && cz.lng) || null, Rayon_m: c.radius || (cz && cz.radius) || 500 });
      (c.finalClients || []).forEach((f) => { const fz = zList.find((z) => z.finalClientId === f.id); rows.push({ Client_Parent: c.name, Client_Final: f.name, Niveau: 'Client Final', Role: f.role || 'delivery', Wilaya: f.wilaya || c.wilaya || '', Zone_GPS: (fz && fz.name) || f.name, Latitude: f.lat || (fz && fz.lat) || null, Longitude: f.lng || (fz && fz.lng) || null, Rayon_m: f.radius || (fz && fz.radius) || 500 }); });
    });
    return projectFeedFields(rows, keyDoc.fields);
  }
  if (feedType === 'fleet') {
    const dbTrucks = (await Truck.find({}).lean()).filter((t) => matchT(t.truckName, t.deviceId) && matchZ(t.zone));
    return projectFeedFields(dbTrucks.map((t) => ({ Camion: t.truckName || t.deviceId, Situation: t.situation || 'disponible', Chauffeur: t.driverName || '', Remorque: t.trailer || '', Zone: t.zone || '', Vitesse_kmh: Number(t.speed) || 0, Carburant_L: Math.round(Number(t.lastFuelLiters) || 0), Odometre_Km: Math.round(Number(t.odometer || t.manualOdometer) || 0), Mission: t.currentMissionId || '', Destination: t.currentDestination || '' })), keyDoc.fields);
  }
  if (feedType === 'maintenance') {
    const list = (await Maintenance.find(start || end ? { date: { ...(start ? { $gte: new Date(start) } : {}), ...(end ? { $lte: new Date(end) } : {}) } } : {}).sort({ date: -1 }).limit(3000).lean()).filter((m) => matchT(m.truckName, m.deviceId));
    return projectFeedFields(list.map((m) => ({ Date: m.date ? new Date(m.date).toISOString() : '', Camion: m.truckName || '', Type: m.type || '', Statut: m.status || '', Odometre: m.odometer || 0, Atelier: m.location || '', Cout_DA: m.cost || 0, Note: m.note || '' })), keyDoc.fields);
  }
  if (feedType === 'refuels') {
    const list = (await Refuel.find(start || end ? { timestamp: { ...(start ? { $gte: new Date(start) } : {}), ...(end ? { $lte: new Date(end) } : {}) } } : {}).sort({ timestamp: -1 }).limit(3000).lean()).filter((r) => matchT(r.truckName, r.deviceId));
    return projectFeedFields(list.map((r) => ({ Date: r.timestamp ? new Date(r.timestamp).toISOString() : '', Camion: r.truckName || '', Litres: Math.round(Number(r.addedLiters) || 0), Avant_L: Math.round(Number(r.oldLevel) || 0), Apres_L: Math.round(Number(r.newLevel) || 0), Lieu: r.locationRaw || '', Type: r.isInternal ? 'Interne' : 'Externe' })), keyDoc.fields);
  }
  const [trucksCnt, inZoneCnt, actMissCnt] = await Promise.all([Truck.countDocuments({}), ZoneEvent.countDocuments({ exitTime: null }), FleetAssignmentHistory.countDocuments({ eventType: 'mission_start', status: 'active' })]);
  return { Timestamp: new Date(now).toISOString(), Total_Camions: trucksCnt, Camions_En_Zone: inZoneCnt, Missions_Actives: actMissCnt };
}

// Permanent Smart Sync Feed URL — honors saved feed config (zones/clients/trucks/columns/format)
app.get('/api/powerbi/feed/:token', async (req, res) => {
  try {
    const keyDoc = await ApiKey.findOne({ token: req.params.token }).lean();
    if (!keyDoc) return res.status(403).json({ error: 'Flux API invalide ou supprimé.' });
    ApiKey.updateOne({ _id: keyDoc._id }, { $set: { lastUsedAt: new Date() }, $inc: { hitCount: 1 } }).catch(() => {});
    const data = await buildCustomFeedData(keyDoc, req.query || {});
    const reqFmt = req.query.format || keyDoc.format || 'csv';
    req.query.format = reqFmt;
    const defCols = Array.isArray(keyDoc.fields) && keyDoc.fields.length ? keyDoc.fields : ['Camion', 'Zone', 'Statut'];
    return sendPowerBIResponse(req, res, data, String(keyDoc.name || 'feed').replace(/[^a-zA-Z0-9_-]/g, '_'), defCols);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Real-Time Second-by-Second SSE Stream for a Saved Feed
app.get('/api/powerbi/stream/:token', async (req, res) => {
  try {
    const keyDoc = await ApiKey.findOne({ token: req.params.token }).lean();
    if (!keyDoc) return res.status(403).json({ error: 'Flux API invalide ou supprimé.' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    const intervalMs = Math.max(1000, Math.min(60000, (Number(req.query.intervalSec || keyDoc.refreshSec) || 2) * 1000));
    let closed = false;
    const pushTick = async () => {
      if (closed) return;
      try {
        const freshKey = (await ApiKey.findById(keyDoc._id).lean()) || keyDoc;
        const rows = await buildCustomFeedData(freshKey, req.query || {});
        const payload = { feedName: freshKey.name, feedType: freshKey.feedType, zones: freshKey.zones, ts: Date.now(), iso: new Date().toISOString(), count: Array.isArray(rows) ? rows.length : 1, rows };
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch (err) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: err.message })}\n\n`);
      }
    };
    await pushTick();
    const timer = setInterval(pushTick, intervalMs);
    req.on('close', () => { closed = true; clearInterval(timer); });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/refuels/nightly-reconcile', checkAccess, async (req, res) => {
  try {
    const summary = await runNightlyRefuelReconciliation(true);
    res.json({ success: true, summary });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});


// ✅ SELF-HEALING: Manually backfill the last N days of refuel data
// SAFE: Only rebuilds GPS-auto-detected refuels. Manual maintenance & manual refuels are NEVER touched.
// GET version: open in browser → https://dedgps.site/api/refuels/backfill-recovery?days=100&code=YOUR_CODE&force=true
app.get('/api/refuels/backfill-recovery', async (req, res) => {
  const code = req.query.code || req.headers['x-access-code'];
  if (!code) return res.status(401).send('❌ Missing code. Add ?code=YOUR_ACCESS_CODE to the URL.');
  const isValid = await AccessCode.findOne({ code }).catch(() => null);
  if (!isValid) return res.status(403).send('❌ Invalid access code.');
  req.body = { daysBack: parseInt(req.query.days || req.query.daysBack || 3, 10), force: req.query.force === 'true' };
  // Fall through to POST handler logic (same code below)
  return handleBackfillRecovery(req, res);
});

app.post('/api/refuels/backfill-recovery', checkAccess, (req, res) => handleBackfillRecovery(req, res));

async function handleBackfillRecovery(req, res) {
  try {
    const { daysBack = 3, force = false } = req.body || {};
    // ✅ No arbitrary cap — supports 1 to 365 days
    const days = Math.max(1, Math.min(365, parseInt(daysBack, 10) || 3));
    const now = Date.now();

    // For large periods: split into individual day windows so they are processed
    // gradually (1 per bot cycle = 1 per 2 min) — avoids bandwidth spikes
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    let windowsQueued = 0;

    for (let d = 0; d < days; d++) {
      const windowEnd = now - (d * MS_PER_DAY);
      const windowStart = windowEnd - MS_PER_DAY;

      if (force) {
        await MissedWindow.deleteMany({
          startMs: { $gte: windowStart - 3600000, $lte: windowStart + 3600000 },
          reason: { $in: ['startup-gap', 'manual-backfill'] }
        });
      }

      const existing = await MissedWindow.findOne({
        startMs: { $gte: windowStart - 3600000 },
        endMs:   { $lte: windowEnd + 3600000 },
        recoveredAt: null
      });

      if (!existing) {
        await MissedWindow.create({ startMs: windowStart, endMs: windowEnd, reason: 'manual-backfill' });
        windowsQueued++;
      }
    }

    // Process the first 3 windows immediately — rest will be handled by bot cycles
    const immediateResult = await recoverMissedWindows({ maxWindows: 3, delayBetweenMs: 5000 });

    const stillPending = await MissedWindow.countDocuments({ recoveredAt: null });

    res.json({
      success: true,
      daysBack: days,
      windowsQueued,
      immediatelyProcessed: immediateResult.recovered || 0,
      stillPending,
      message: `${days} day(s) queued. ${immediateResult.recovered || 0} processed now, ${stillPending} remain and will auto-process every 2 minutes.`,
      result: immediateResult
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}


// ✅ SELF-HEALING: Get recovery status and pending missed windows
app.get('/api/recovery/status', checkAccess, async (req, res) => {
  try {
    const pending = await MissedWindow.find({ recoveredAt: null }).sort({ startMs: 1 }).lean();
    const recovered = await MissedWindow.find({ recoveredAt: { $ne: null } }).sort({ recoveredAt: -1 }).limit(10).lean();
    res.json({
      success: true,
      recovery: { running: RECOVERY_STATE.running, lastRecoveryAt: RECOVERY_STATE.lastRecoveryAt, lastError: RECOVERY_STATE.lastError, totalRecoveredThisSession: RECOVERY_STATE.recoveredCount },
      pending: pending.map(w => ({ id: w._id, start: new Date(w.startMs).toISOString(), end: new Date(w.endMs).toISOString(), reason: w.reason, ageHours: Math.round((Date.now() - w.startMs) / 3600000) })),
      recentlyRecovered: recovered.map(w => ({ id: w._id, start: new Date(w.startMs).toISOString(), end: new Date(w.endMs).toISOString(), reason: w.reason, recoveredAt: w.recoveredAt, truckCount: w.truckCount }))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ✅ SELF-HEALING: Trigger immediate recovery run
app.post('/api/recovery/run', checkAccess, async (req, res) => {
  try {
    const { maxWindows = 2 } = req.body || {};
    const result = await recoverMissedWindows({ maxWindows: Math.min(5, parseInt(maxWindows, 10) || 2), delayBetweenMs: 5000 });
    res.json({ success: true, result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/transport-report/rows', checkAccess, async (req, res) => {
  try {
    const limitRaw = Number(req.query && req.query.limit);
    const limit = Number.isFinite(limitRaw) ? Math.min(20000, Math.max(100, Math.round(limitRaw))) : 20000;
    const rows = await TransportReportEntry.find().sort({ requestedStartAt: -1, startAt: -1, createdAt: -1 }).limit(limit);
    res.json(fmt(rows));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/transport-report/calculate', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, start, end, persist, note, existingRowId, sourceFileName, sourceRow, sourceType } = req.body || {};
    if (!deviceId || !start || !end) return res.status(400).json({ error: 'deviceId, start et end sont requis' });

    const resolvedTruckName = truckName || String(deviceId);
    const summary = await calculateTransportWindowStats({
      deviceId: String(deviceId),
      truckName: resolvedTruckName,
      start,
      end,
      persist: persist === true,
      note: note || ''
    });

    let savedRow = null;
    if (persist) {
      const importFingerprint = buildTransportFingerprint({ truckName: resolvedTruckName, start, end });
      const selector = existingRowId
        ? { _id: existingRowId }
        : { importFingerprint, status: { $ne: 'deleted' } };
      const payload = {
        ...summary,
        status: 'ok',
        issueReason: '',
        issueCategory: '',
        issueDetails: {},
        sourceType: sourceType || 'import',
        sourceFileName: sourceFileName || '',
        sourceRow: Number(sourceRow) || null,
        importFingerprint,
        resolvedAt: new Date(),
        editedAt: new Date()
      };
      savedRow = await TransportReportEntry.findOneAndUpdate(
        selector,
        { $set: payload, $setOnInsert: { createdAt: new Date() } },
        { upsert: true, new: true }
      );
    }

    res.json({
      success: true,
      summary,
      savedRow: savedRow ? (savedRow.toObject ? savedRow.toObject() : savedRow) : null
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});


app.post('/api/transport-report/import-issue', checkAccess, async (req, res) => {
  try {
    const row = await createOrUpdateTransportIssue(req.body || {});
    res.json({ success: true, row: fmt([row])[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/transport-report/retry-issues', checkAccess, async (req, res) => {
  try {
    const { ids, onlyStatus } = req.body || {};
    const query = {};
    if (Array.isArray(ids) && ids.length) query._id = { $in: ids };
    if (onlyStatus) query.status = onlyStatus;
    else query.status = { $ne: 'ok' };
    const rows = await TransportReportEntry.find(query).sort({ sourceRow: 1, createdAt: 1 }).limit(10000);
    const summary = { targetCount: rows.length, successCount: 0, failedCount: 0, failed: [] };
    for (const row of rows) {
      try {
        const resolvedTruck = await resolveTruckForTransportRow({ deviceId: row.deviceId, truckName: row.inputTruckName || row.truckName });
        if (!resolvedTruck) throw new Error('Camion introuvable');
        const start = row.requestedStartAt || row.startAt;
        const end = row.requestedEndAt || row.endAt;
        if (!start || !end) throw new Error('Dates manquantes');
        const summaryRow = await calculateTransportWindowStats({
          deviceId: resolvedTruck.id,
          truckName: resolvedTruck.name,
          start,
          end,
          persist: true,
          note: row.note || ''
        });
        await TransportReportEntry.findByIdAndUpdate(row._id, {
          $set: {
            ...summaryRow,
            inputTruckName: row.inputTruckName || row.truckName,
            status: 'ok',
            issueReason: '',
            issueCategory: '',
            issueDetails: {},
            deviceId: resolvedTruck.id,
            truckName: resolvedTruck.name,
            resolvedAt: new Date(),
            lastRetryAt: new Date(),
            editedAt: new Date()
          }
        });
        summary.successCount += 1;
      } catch (error) {
        summary.failedCount += 1;
        summary.failed.push({ id: String(row._id), truckName: row.inputTruckName || row.truckName || '', error: error.message });
        await TransportReportEntry.findByIdAndUpdate(row._id, {
          $set: {
            status: 'issue',
            issueReason: error.message,
            lastRetryAt: new Date(),
            editedAt: new Date()
          }
        });
      }
    }
    res.json({ success: true, summary });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/transport-report/update', checkAccess, async (req, res) => {
  try {
    const { id, action } = req.body || {};
    if (!id) return res.status(400).json({ error: 'id requis' });
    const row = await TransportReportEntry.findById(id);
    if (!row) return res.status(404).json({ error: 'Ligne introuvable' });

    if (action === 'recalculate') {
      const resolvedTruck = await resolveTruckForTransportRow({ deviceId: req.body.deviceId || row.deviceId, truckName: req.body.truckName || row.inputTruckName || row.truckName });
      if (!resolvedTruck) return res.status(400).json({ error: 'Camion introuvable' });
      const start = req.body.start || row.requestedStartAt || row.startAt;
      const end = req.body.end || row.requestedEndAt || row.endAt;
      const summary = await calculateTransportWindowStats({
        deviceId: resolvedTruck.id,
        truckName: resolvedTruck.name,
        start,
        end,
        persist: true,
        note: req.body.note ?? row.note ?? ''
      });
      const updated = await TransportReportEntry.findByIdAndUpdate(id, {
        $set: {
          ...summary,
          inputTruckName: req.body.inputTruckName || row.inputTruckName || row.truckName,
          deviceId: resolvedTruck.id,
          truckName: resolvedTruck.name,
          status: 'ok',
          issueReason: '',
          issueCategory: '',
          issueDetails: {},
          resolvedAt: new Date(),
          editedAt: new Date()
        }
      }, { new: true });
      return res.json({ success: true, row: fmt([updated])[0] });
    }

    const allowed = ['truckName','inputTruckName','deviceId','startLocation','endLocation','note','distanceSource','status','issueReason'];
    const numericFields = ['kmTotal','gpsDistanceKm','fuelStart','fuelEnd','fuelAddedDuringTrip','fuelConsumedRaw','fuelConsumedTotal','refillCount','historyPoints','kmStart','kmEnd'];
    const dateFields = ['startAt','endAt','requestedStartAt','requestedEndAt','actualStartAt','actualEndAt'];
    const update = { editedAt: new Date() };
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) update[key] = req.body[key];
    }
    for (const key of numericFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) update[key] = Number(req.body[key]) || 0;
    }
    for (const key of dateFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) update[key] = toDateOrNull(req.body[key]);
    }
    if (Array.isArray(req.body.warnings)) update.warnings = req.body.warnings;
    if (Array.isArray(req.body.refills)) update.refills = req.body.refills;
    const updated = await TransportReportEntry.findByIdAndUpdate(id, { $set: update }, { new: true });
    res.json({ success: true, row: fmt([updated])[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/transport-report/delete', checkAccess, async (req, res) => {
  try {
    const { id, ids } = req.body || {};
    const targetIds = Array.isArray(ids) && ids.length ? ids.filter(Boolean).map(String) : (id ? [String(id)] : []);
    if (!targetIds.length) return res.status(400).json({ error: 'id ou ids requis' });
    const result = await TransportReportEntry.deleteMany({ _id: { $in: targetIds } });
    res.json({ success: true, deletedCount: Number(result.deletedCount || 0) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ADMIN TOOLS
app.get('/api/admin/repair', checkAccess, async (req, res) => {
  try {
    const refuels = await Refuel.find({ $or: [{ deviceId: "undefined" }, { lat: null }] });
    let count = 0;
    for (const log of refuels) {
      const truck = await Truck.findOne({ truckName: log.truckName });
      if (truck) {
        log.deviceId = truck.deviceId;
        if (!log.lat && log.locationRaw && log.locationRaw.includes("GPS:")) {
          const coords = log.locationRaw.match(/-?\d+\.\d+/g);
          if (coords && coords.length >= 2) {
            log.lat = parseFloat(coords[0]);
            log.lng = parseFloat(coords[1]);
          }
        }
        await log.save();
        count++;
      }
    }
    res.json({ success: true, message: `Repaired ${count} refuel records.` });
  } catch (e) { res.status(500).send(e.message); }
});

app.get('/api/admin/flush-all-history', checkAccess, async (req, res) => {
  // Disabled permanently to prevent accidental loss of fleet history
  res.status(403).json({ success: false, error: 'Historique protégé : la suppression globale est désactivée.' });
});

// 🔧 NEW: Admin tool to reset engine states (use if refill detection seems stuck)
// 🔧 FIXED: reset-engine-states now accepts URL ?secret= param (no header needed)
app.get('/api/admin/reset-engine-states', async (req, res) => {
  // Accepts header x-access-code OR URL ?secret=Douroub2025AdminSecure
  const MASTERSECRET = 'Douroub2025AdminSecure';
  const userCode = req.headers['x-access-code'] || req.query.secret;
  if (userCode !== MASTERSECRET) {
    const isValid = userCode ? await AccessCode.findOne({ code: userCode }) : null;
    if (!isValid) return res.status(403).json({ error: 'Access Denied. Use ?secret=Douroub2025AdminSecure in URL' });
  }
  await Truck.updateMany({}, { $set: { engineState: null } });
  res.json({ success: true, message: '✅ All engine states reset! Bot restarts detection in ~30 seconds.' });
});


// =============================================================
// ADMIN: Bulk-acknowledge all overdue vidanges (>10,000 km past)
// =============================================================
// USE CASE: You just installed the system but trucks already have
// 50,000+ km on the odometer. Old milestones (30k, 60k...) show as
// "EN RETARD" even though the vidanges were done long ago.
// This endpoint scans ALL trucks and acknowledges any milestone
// that is more than 10,000 km overdue, so the system starts fresh
// tracking the NEXT upcoming milestone.
//
// HOW TO USE: Just open this URL once in your browser:
//   https://YOUR-SERVER/api/admin/reset-overdue-vidanges?secret=Douroub2025AdminSecure
//
// It will return a list of what was reset for each truck.
// =============================================================
// Disabled legacy bulk reset endpoint: it created synthetic "Réf. Vidange" entries without real Maintenance records.
// Reconciles existing overrides against Maintenance DB safely instead.
app.get('/api/admin/reset-overdue-vidanges', async (req, res) => {
  const MASTER_SECRET = 'Douroub2025AdminSecure';
  const userCode = req.headers['x-access-code'] || req.query.secret;
  if (userCode !== MASTER_SECRET) {
    const isValid = userCode ? await AccessCode.findOne({ code: userCode }) : null;
    if (!isValid) return res.status(403).json({ error: 'Access Denied. Add ?secret=Douroub2025AdminSecure to the URL' });
  }
  const summary = await reconcileAllVidangeOverrides(true);
  res.status(410).json({
    success: false,
    disabled: true,
    error: 'Outil obsolète désactivé pour éviter les références fantômes (Réf. Vidange). Utilisez le module Vidanges.',
    reconciled: summary
  });
});

// POST /api/admin/sync-vidange-overrides — full bidirectional reconciliation with Maintenance DB (removes orphans & upgrades all /vidange/i types)
app.post('/api/admin/sync-vidange-overrides', checkAccess, async (req, res) => {
  try {
    const summary = await reconcileAllVidangeOverrides(true);
    console.log('[VidangeSync] Bidirectional reconcile:', summary);
    res.json({ success: true, ...summary, vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
  } catch (e) {
    console.error('[VidangeSync] Error:', e.message);
    res.status(500).json({ error: e.message });
  }
});


// --- 8. ITINERARY TRACKING API ---

// Schema: one document per unique route key, accumulates truck observations per month
const ItinerarySegmentSchema = new mongoose.Schema({
  key: { type: String, unique: true, index: true },   // e.g. "36.74,3.05|34.85,5.72"
  waypoints: [{ lat: Number, lng: Number, count: Number }],
  nameStart: String,    // resolved place name for first waypoint
  nameEnd: String,      // resolved place name for last waypoint
  // monthly: { "2026-05": { trucks: ["id:name", ...], count: N } }
  monthly: { type: Map, of: { trucks: [String], count: Number } },
  totalObservations: { type: Number, default: 0 },
  allTrucks: [String],  // all unique "id:name" ever seen
  firstSeen: Date,
  lastSeen: Date
}, { strict: false });

const ItinerarySegment = mongoose.model('ItinerarySegment', ItinerarySegmentSchema);

// POST /api/itinerary/upsert-batch — called by UI after analyzing GPS history
// Body: { segments: [ { key, waypoints, truckId, truckName, monthKey } ] }
const itinRoute = require('express').Router();

itinRoute.post('/upsert-batch', async (req, res) => {
  try {
    const { segments } = req.body;
    if (!Array.isArray(segments) || segments.length === 0) return res.json({ ok: true, updated: 0 });

    let updated = 0;
    for (const seg of segments) {
      const { key, waypoints, truckId, truckName, monthKey } = seg;
      if (!key || !monthKey) continue;
      const truckTag = `${truckId}:${truckName}`;
      const monthPath = `monthly.${monthKey}`;

      const existing = await ItinerarySegment.findOne({ key });
      if (!existing) {
        const monthMap = new Map();
        monthMap.set(monthKey, { trucks: [truckTag], count: 1 });
        await ItinerarySegment.create({
          key, waypoints: waypoints || [],
          monthly: monthMap,
          totalObservations: 1,
          allTrucks: [truckTag],
          firstSeen: new Date(),
          lastSeen: new Date()
        });
      } else {
        // Update monthly entry
        const monthData = existing.monthly.get(monthKey) || { trucks: [], count: 0 };
        if (!monthData.trucks.includes(truckTag)) {
          monthData.trucks.push(truckTag);
          monthData.count = monthData.trucks.length;
        }
        existing.monthly.set(monthKey, monthData);
        if (!existing.allTrucks.includes(truckTag)) existing.allTrucks.push(truckTag);
        existing.totalObservations = (existing.totalObservations || 0) + 1;
        existing.lastSeen = new Date();
        if (!existing.firstSeen) existing.firstSeen = new Date();
        await existing.save();
      }
      updated++;
    }
    res.json({ ok: true, updated });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
itinRoute.get('/all', async (req, res) => {
  try {
    const docs = await ItinerarySegment.find({}).lean();
    res.json(docs);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// DELETE /api/itinerary/delete-one — remove a single route
itinRoute.delete('/delete-one', async (req, res) => {
  try {
    const { key } = req.body;
    if (!key) return res.status(400).json({ error: 'key required' });
    await ItinerarySegment.deleteOne({ key });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// PATCH /api/itinerary/set-names — update human-readable route names
itinRoute.patch('/set-names', async (req, res) => {
  try {
    const { key, nameStart, nameEnd } = req.body;
    if (!key) return res.status(400).json({ error: 'key required' });
    const update = {};
    if (nameStart !== undefined) update.nameStart = nameStart;
    if (nameEnd !== undefined) update.nameEnd = nameEnd;
    const doc = await ItinerarySegment.findOneAndUpdate({ key }, { $set: update }, { new: true });
    if (!doc) return res.status(404).json({ error: 'Segment not found' });
    res.json({ ok: true, segment: doc });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// DELETE /api/itinerary/clear — wipe all (admin)
itinRoute.delete('/clear', async (req, res) => {
  try {
    await ItinerarySegment.deleteMany({});
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.use('/api/itinerary', itinRoute);

// ============================================================
// ✅ MAINTENANCE ARTICLES CATALOG API

// GET /api/zone-stats — Zone activity statistics (entries/exits per zone, last 24h)
app.get('/api/zone-stats', checkAccess, async (req, res) => {
  try {
    const since = new Date(Date.now() - 24 * 3600000);
    const events = await ZoneEvent.find({ entryTime: { $gte: since } }).lean();
    const stats = {};
    events.forEach(ev => {
      const z = ev.zoneName || 'Unknown';
      if (!stats[z]) stats[z] = { zone: z, entries: 0, exits: 0, trucks: new Set(), lastEntry: null, lastExit: null, events: [] };
      stats[z].entries++;
      stats[z].trucks.add(ev.truckName);
      if (!stats[z].lastEntry || ev.entryTime > stats[z].lastEntry) stats[z].lastEntry = ev.entryTime;
      if (ev.exitTime) { stats[z].exits++; if (!stats[z].lastExit || ev.exitTime > stats[z].lastExit) stats[z].lastExit = ev.exitTime; }
      stats[z].events.push({ truck: ev.truckName, entryTime: ev.entryTime, exitTime: ev.exitTime, duration: ev.durationMinutes });
    });
    const result = Object.values(stats).map(s => ({ ...s, trucks: [...s.trucks], truckCount: s.trucks.size }));
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ============================================================

// GET all articles
app.get('/api/maintenance-articles', checkAccess, async (req, res) => {
  try {
    const articles = await MaintenanceArticle.find({ isActive: true }).sort({ category: 1, name: 1 });
    res.json(fmt(articles));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// POST create/update article
app.post('/api/maintenance-articles', checkAccess, async (req, res) => {
  try {
    const { code, name, category, description, defaultPrice, components, laborCost, estimatedDuration } = req.body;
    if (!code || !name) return res.status(400).json({ error: 'code et name requis' });
    const article = await MaintenanceArticle.findOneAndUpdate(
      { code },
      { $set: { code, name, category: category || 'general', description, defaultPrice: defaultPrice || 0, components: components || [], laborCost: laborCost || 0, estimatedDuration, updatedAt: new Date() } },
      { new: true, upsert: true }
    );
    res.json({ success: true, article: fmt([article])[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// DELETE article (soft delete)
app.delete('/api/maintenance-articles/:id', checkAccess, async (req, res) => {
  try {
    await MaintenanceArticle.findByIdAndUpdate(req.params.id, { $set: { isActive: false } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// PATCH cancel maintenance order
app.patch('/api/maintenance/:id/cancel', checkAccess, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (!targetId || targetId === 'undefined' || targetId === 'null') {
      return res.status(400).json({ error: 'id requis' });
    }
    let doc = null;
    try {
      doc = await Maintenance.findById(targetId);
    } catch(castErr) {
      return res.status(400).json({ error: 'Identifiant invalide' });
    }
    if (!doc) return res.status(404).json({ error: 'Ordre introuvable' });
    doc.status = 'annule';
    doc.note = (doc.note || '') + '\n[ANNULÉ le ' + new Date().toLocaleString('fr-FR') + ']';
    doc.exitDate = new Date();
    doc.verified = true; // handled by a human → leaves the "À valider" queue
    await doc.save();
    if (doc.deviceId) await reconcileVidangeOverrideForDevice(doc.deviceId, true);
    res.json({ success: true, vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// PATCH classify / validate an (auto-detected) maintenance entry — Maintenance Hub
app.patch('/api/maintenance/:id/classify', checkAccess, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (!targetId || targetId === 'undefined' || targetId === 'null') return res.status(400).json({ error: 'id requis' });
    let doc = null;
    try { doc = await Maintenance.findById(targetId); }
    catch (castErr) { return res.status(400).json({ error: 'Identifiant invalide' }); }
    if (!doc) return res.status(404).json({ error: 'Ordre introuvable' });
    const b = req.body || {};
    const prevType = doc.type || '';
    const prevOdo = Number(doc.odometer) || 0;
    const requestedType = b.type !== undefined ? b.type : b.newType;
    const newType = (requestedType && String(requestedType).trim()) || prevType || 'Maintenance Générale';
    const nowVid = /vidange/i.test(newType);
    const km = Math.round(Number(b.odometer) || 0);
    if (nowVid && km <= 0 && !(prevOdo > 0)) return res.status(400).json({ error: 'Kilométrage requis pour une vidange' });
    doc.type = newType;
    if (km > 0) doc.odometer = km;
    if (b.date) { const dt = new Date(b.date); if (!isNaN(dt)) doc.date = dt; }
    if (b.immatriculation !== undefined) doc.immatriculation = String(b.immatriculation).trim();
    if (b.chassisNumber !== undefined) doc.chassisNumber = String(b.chassisNumber).trim();
    if (b.cost !== undefined && b.cost !== '') doc.cost = Number(b.cost) || 0;
    if (b.technician !== undefined) doc.technician = String(b.technician);
    if (b.note !== undefined && String(b.note).trim()) doc.note = String(b.note).trim();
    if (b.status && ['en_cours', 'termine'].includes(b.status)) {
      doc.status = b.status;
      if (b.status === 'termine' && !doc.exitDate) doc.exitDate = new Date();
    }
    doc.verified = true;
    doc.verifiedBy = String(b.by || '');
    doc.verifiedAt = new Date();
    await doc.save();

    let ack = null;
    if (doc.deviceId) {
      const reconciled = await reconcileVidangeOverrideForDevice(doc.deviceId, true);
      if (reconciled && nowVid && stOk(doc.status)) ack = reconciled;
    }
    res.json({ success: true, entry: fmt([doc])[0], vidangeAcknowledged: !!ack, vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
function stOk(s) { return !/^annul/i.test(String(s || '')); }
// PATCH reopen a closed/cancelled maintenance order (Maintenance Hub)
app.patch('/api/maintenance/:id/reopen', checkAccess, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (!targetId || targetId === 'undefined' || targetId === 'null') {
      return res.status(400).json({ error: 'id requis' });
    }
    let doc = null;
    try { doc = await Maintenance.findById(targetId); }
    catch (castErr) { return res.status(400).json({ error: 'Identifiant invalide' }); }
    if (!doc) return res.status(404).json({ error: 'Ordre introuvable' });
    doc.status = 'en_cours';
    doc.exitDate = undefined;
    doc.note = (doc.note || '') + '\n[RÉOUVERT le ' + new Date().toLocaleString('fr-FR') + ']';
    await doc.save();
    if (doc.deviceId && /vidange/i.test(String(doc.type || ''))) {
      await reconcileVidangeOverrideForDevice(doc.deviceId, true);
    }
    res.json({ success: true, entry: fmt([doc])[0], vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// PATCH complete maintenance order
app.patch('/api/maintenance/:id/complete', checkAccess, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (!targetId || targetId === 'undefined' || targetId === 'null') {
      return res.status(400).json({ error: 'id requis' });
    }
    let doc = null;
    try {
      doc = await Maintenance.findById(targetId);
    } catch(castErr) {
      return res.status(400).json({ error: 'Identifiant invalide' });
    }
    if (!doc) return res.status(404).json({ error: 'Ordre introuvable' });
    const { cost, technician, note, parts } = req.body;
    doc.status = 'termine';
    doc.exitDate = new Date();
    if (cost !== undefined) doc.cost = cost;
    if (technician !== undefined) doc.technician = technician;
    if (note !== undefined) doc.note = note;
    if (Array.isArray(parts)) doc.parts = parts;
    await doc.save();

    // ✅ Reconcile vidangeOverrides strictly from Maintenance DB
    let ackResult = null;
    try {
      if (doc.type && /vidange/i.test(doc.type) && doc.deviceId) {
        const reconciled = await reconcileVidangeOverrideForDevice(doc.deviceId, true);
        if (reconciled) ackResult = { vidangeStatus: null };
      }
    } catch (e) {
      console.warn('Vidange reconcile (complete) failed:', e.message);
    }

    res.json({
      success: true,
      entry: fmt([doc])[0],
      vidangeAcknowledged: !!ackResult,
      vidangeOverrides: SYSTEM_SETTINGS.vidangeOverrides,
      vidangeStatus: ackResult?.vidangeStatus || null
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/maintenance/rescan-vidange — scan all trucks and check vidange status
app.post('/api/maintenance/rescan-vidange', checkAccess, async (req, res) => {
  try {
    const { from, to, filter, autoCreate } = req.body || {};

    // 1. Date window
    const now = Date.now();
    const startMs = from ? new Date(from + 'T00:00:00.000Z').getTime() : (now - 30 * 24 * 3600 * 1000);
    const endMs   = to   ? new Date(to + 'T23:59:59.999Z').getTime()   : now;

    // 2. Identify maintenance zones
    const settings = SYSTEM_SETTINGS || {};
    const allCustomLocs = settings.customLocations || [];
    const maintLocations = allCustomLocs.filter(l => l.type === 'maintenance');
    const maintZoneNames = maintLocations.map(l => l.name);

    // 3. Query ZoneEvent for maintenance zone visits in this period
    // Matches by zoneType === 'maintenance' OR by known maintenance zone names
    const query = {
      $or: [
        { zoneType: 'maintenance' },
        { zoneName: { $in: maintZoneNames } }
      ],
      entryTime: { $gte: startMs, $lte: endMs }
    };
    const zoneVisits = await ZoneEvent.find(query).sort({ entryTime: -1 }).lean();

    // 4. Fetch all trucks & existing maintenance records for cross-referencing
    const trucks = await Truck.find({}, 'deviceId truckName').lean();
    const truckMap = {};
    trucks.forEach(t => { if (t.deviceId) truckMap[String(t.deviceId)] = t.truckName || String(t.deviceId); });

    const existingMaintenances = await Maintenance.find({
      date: { $gte: new Date(startMs - 48 * 3600 * 1000), $lte: new Date(endMs + 48 * 3600 * 1000) }
    }).sort({ date: -1 }).lean();

    // Fetch live GPS data for odometer baseline
    let gpsData = {};
    try {
      const https = require('https');
      const agent = new https.Agent({ rejectUnauthorized: false });
      const gpsResp = await fetch(GPS_API_URL, { 
        agent,
        dispatcher: undefined,
        signal: AbortSignal.timeout(15000)
      });
      const gpsItems = await gpsResp.json();
      if (Array.isArray(gpsItems)) {
        gpsItems.forEach(t => { const key = t.imei || t.id || ''; if (key) gpsData[String(key)] = t; });
      }
    } catch(gpsErr) { console.warn('[VidangeScan] Live GPS fetch fallback:', gpsErr.message); }

    const results = [];
    let autoCreatedCount = 0;

    for (const visit of zoneVisits) {
      const tid = String(visit.deviceId);
      const tName = visit.truckName || truckMap[tid] || tid;

      // Filter check (exact truck ID; 'alert' handled after vidangeStatus calculation)
      if (filter && filter !== 'all' && filter !== 'alert' && filter !== tid) continue;

      // Odometer estimation at visit time
      const gps = gpsData[tid] || {};
      let liveOdo = Math.round(parseFloat(gps.odometer || 0));
      if (!liveOdo && gps.params?.io192) liveOdo = Math.round(parseInt(gps.params.io192) / 1000);

      // Truck vidange configuration (General Rule + Fleet Rules)
      const ruleCfg = getTruckConfig(tid);
      const truckCfg = (settings.truckConfigs && settings.truckConfigs[tid]) || {};
      const cfg = {
        vidangeStartKm: truckCfg.vidangeStartKm ?? ruleCfg.vidangeStartKm ?? settings.vidangeStartKm ?? 5000,
        vidangeRotationKm: truckCfg.vidangeRotationKm ?? ruleCfg.vidangeRotationKm ?? settings.vidangeRotationKm ?? 25000,
        vidangeAlertKm: truckCfg.vidangeAlertKm ?? ruleCfg.vidangeAlertKm ?? settings.vidangeAlertKm ?? 500,
        vidangeMilestones: truckCfg.vidangeMilestones ?? ruleCfg.vidangeMilestones ?? settings.vidangeMilestones
      };

      // Last recorded vidange (any /vidange/i type)
      const lastVidange = await Maintenance.findOne(
        { deviceId: tid, type: /vidange/i, status: { $nin: ['annule', 'annulé', 'cancelled'] }, odometer: { $gt: 0 } },
        'odometer date type',
        { sort: { odometer: -1 } }
      ).lean();
      const lastVidangeKm = lastVidange ? (lastVidange.odometer || 0) : null;

      // Calculate vidange status
      const _ovr = settings.vidangeOverrides?.[tid];
      const skipUntilKm = _ovr?.lastVidangeKm || _ovr?.odometerAtConfirm || _ovr?.skipUntilKm || null;
      const vidangeStatus = calculateVidangeStatus(liveOdo, cfg, skipUntilKm);

      if (filter === 'alert' && !vidangeStatus.alert && !vidangeStatus.isOverdue) continue;

      // Duration in minutes
      const durMins = visit.durationMinutes || (visit.exitTime ? Math.round((visit.exitTime - visit.entryTime) / 60000) : 0);

      // Cross-reference with existing Maintenance records (within +/- 48h for same truck)
      const matchedMaint = existingMaintenances.find(m => {
        if (m.deviceId !== tid && m.truckName !== tName) return false;
        const diffHours = Math.abs(new Date(m.date).getTime() - visit.entryTime) / 3600000;
        return diffHours <= 48;
      });

      // Logic: Preserve historical recorded type when matched; otherwise Vidange period -> Vidange, else Plaquettes de Frein
      let detectedType = matchedMaint && matchedMaint.type
        ? matchedMaint.type
        : ((vidangeStatus.alert || vidangeStatus.isOverdue) ? 'Vidange' : 'Plaquettes de Frein');
      const displayOdo = (matchedMaint && Number(matchedMaint.odometer) > 0) ? Math.round(Number(matchedMaint.odometer)) : liveOdo;

      let isRecorded = !!matchedMaint;
      let existingRecord = matchedMaint ? {
        id: matchedMaint._id,
        type: matchedMaint.type,
        status: matchedMaint.status,
        date: matchedMaint.date,
        odometer: matchedMaint.odometer
      } : null;

      // Auto-create if requested and not yet recorded (min 15 mins stay)
      if (autoCreate && !isRecorded && durMins >= 15) {
        try {
          const newDoc = await Maintenance.create({
            truckName: tName,
            deviceId: tid,
            type: detectedType,
            location: visit.zoneName,
            odometer: liveOdo || 0,
            date: new Date(visit.entryTime),
            exitDate: visit.exitTime ? new Date(visit.exitTime) : null,
            status: visit.exitTime ? 'termine' : 'en_cours',
            isAuto: true,
            note: `Auto-détecté par Scan GPS: ${durMins} min en zone (${visit.zoneName})`
          });
          if (/vidange/i.test(detectedType)) {
            await reconcileVidangeOverrideForDevice(tid, true);
          }
          isRecorded = true;
          existingRecord = {
            id: newDoc._id,
            type: detectedType,
            status: visit.exitTime ? 'termine' : 'en_cours',
            date: newDoc.date,
            odometer: liveOdo
          };
          autoCreatedCount++;
        } catch(creErr) {
          console.warn('[VidangeScan] Auto-create failed:', creErr.message);
        }
      }

      results.push({
        deviceId: tid,
        truckName: tName,
        zoneName: visit.zoneName,
        entryTime: visit.entryTime,
        exitTime: visit.exitTime,
        durationMinutes: durMins,
        odometerKm: displayOdo,
        lastVidangeKm,
        detectedType,
        isRecorded,
        existingRecord,
        vidangeStatus: {
          isAlert: vidangeStatus.alert,
          isOverdue: vidangeStatus.isOverdue,
          kmUntilNext: vidangeStatus.kmUntilNext,
          nextDueKm: vidangeStatus.nextDueKm
        }
      });
    }

    // Sort: unrecorded first, then newest first
    results.sort((a, b) => {
      if (a.isRecorded !== b.isRecorded) return a.isRecorded ? 1 : -1;
      return b.entryTime - a.entryTime;
    });

    res.json({
      success: true,
      count: results.length,
      period: { from, to },
      maintenanceZones: maintZoneNames,
      autoCreatedCount,
      stats: {
        totalVisits: results.length,
        vidanges: results.filter(r => r.detectedType === 'Vidange').length,
        maintenanceGenerale: results.filter(r => r.detectedType === 'Maintenance Générale').length,
        recorded: results.filter(r => r.isRecorded).length,
        unrecorded: results.filter(r => !r.isRecorded).length
      },
      results
    });
  } catch (e) {
    console.error('❌ /api/maintenance/rescan-vidange error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST seed default maintenance articles (one-time setup)
app.post('/api/maintenance-articles/seed-defaults', checkAccess, async (req, res) => {
  try {
    for (const art of defaults) {
      await MaintenanceArticle.findOneAndUpdate({ code: art.code }, { $set: { ...art, updatedAt: new Date() } }, { upsert: true });
    }
    res.json({ success: true, count: defaults.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// --- VEHICLE REFERENCES API ---

// GET all references
app.get('/api/vehicle-references', checkAccess, async (req, res) => {
  try {
    const refs = await VehicleReference.find().sort({ expiryDate: 1 });
    res.json(refs);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// GET references for a specific truck
app.get('/api/vehicle-references/:deviceId', checkAccess, async (req, res) => {
  try {
    const refs = await VehicleReference.find({ deviceId: req.params.deviceId }).sort({ expiryDate: 1 });
    res.json(refs);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// GET references expiring within N days (default 30)
app.get('/api/vehicle-references-expiring', checkAccess, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + days);
    const refs = await VehicleReference.find({ expiryDate: { $lte: cutoff } }).sort({ expiryDate: 1 });
    res.json(refs);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// POST add a reference
app.post('/api/vehicle-references', checkAccess, async (req, res) => {
  try {
    const { deviceId, truckName, refName, refNumber, issueDate, expiryDate, reminderDays, notes } = req.body;
    if (!deviceId || !refName || !expiryDate) return res.status(400).json({ error: 'deviceId, refName et expiryDate sont requis' });
    const ref = new VehicleReference({ deviceId, truckName, refName, refNumber, issueDate: issueDate || new Date(), expiryDate, reminderDays: reminderDays || 30, notes });
    await ref.save();
    res.json({ success: true, ref });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// --- VEHICLE REFERENCES: UPDATE & DELETE HANDLERS ---
const handleUpdateReference = async (req, res) => {
  try {
    const rawId = req.params.id || req.body?.id || req.body?._id;
    if (!rawId) return res.status(400).json({ error: 'ID de référence requis' });
    const cleanId = String(rawId).trim();
    const updates = { ...req.body };
    delete updates.id;
    delete updates._id;

    let ref = null;
    if (mongoose.Types.ObjectId.isValid(cleanId)) {
      ref = await VehicleReference.findByIdAndUpdate(cleanId, { $set: updates }, { new: true });
    }
    if (!ref) {
      ref = await VehicleReference.findOneAndUpdate({ _id: cleanId }, { $set: updates }, { new: true }).catch(() => null);
    }
    if (!ref) return res.status(404).json({ error: 'Référence introuvable' });
    res.json({ success: true, ref });
  } catch (e) {
    console.error('Update reference error:', e.message);
    res.status(500).json({ error: e.message });
  }
};

const handleDeleteReference = async (req, res) => {
  try {
    const rawId = req.params.id || req.body?.id || req.body?._id || req.query?.id;
    const deviceId = req.body?.deviceId || req.query?.deviceId;
    const refName = req.body?.refName || req.query?.refName;

    if (!rawId && !(deviceId && refName)) {
      return res.status(400).json({ error: 'ID ou (deviceId + refName) de référence requis' });
    }

    let deleted = null;

    if (rawId) {
      const cleanId = String(rawId).trim();
      if (mongoose.Types.ObjectId.isValid(cleanId)) {
        deleted = await VehicleReference.findByIdAndDelete(cleanId);
      }
      if (!deleted) {
        deleted = await VehicleReference.findOneAndDelete({ _id: cleanId }).catch(() => null);
      }
    }

    if (!deleted && deviceId && refName) {
      deleted = await VehicleReference.findOneAndDelete({ deviceId, refName }).catch(() => null);
    }

    res.json({ success: true, deleted: !!deleted });
  } catch (e) {
    console.error('Delete reference error:', e.message);
    res.status(500).json({ error: e.message });
  }
};

// 1. Static endpoints MUST come FIRST before parameterized routes
app.post('/api/vehicle-references/delete', checkAccess, handleDeleteReference);
app.post('/api/vehicle-references/update', checkAccess, handleUpdateReference);

// 2. Parameterized routes
app.delete('/api/vehicle-references/:id', checkAccess, handleDeleteReference);
app.post('/api/vehicle-references/:id/delete', checkAccess, handleDeleteReference);
app.put('/api/vehicle-references/:id', checkAccess, handleUpdateReference);
app.post('/api/vehicle-references/:id/update', checkAccess, handleUpdateReference);
// --- 9. INITIALIZATION ---

// ✅ Mongoose reconnection handlers for resilience
mongoose.connection.on('connected', () => {
  DB_STATS.connected = true;
  console.log('✅ MongoDB connection established');
});
mongoose.connection.on('disconnected', () => {
  DB_STATS.connected = false;
  DB_STATS.lastWriteError = 'MongoDB disconnected at ' + new Date().toISOString();
  console.warn('⚠️ MongoDB disconnected. Will auto-reconnect...');
});
mongoose.connection.on('error', (err) => {
  DB_STATS.lastWriteError = err.message;
  DB_STATS.totalErrors++;
  console.error('❌ MongoDB error:', err.message);
});

  // Full history retention enabled — disabled automatic 180-day ZoneEvent deletion so no historical records are purged
async function cleanupOldZoneEvents() {
  // Intentionally disabled to preserve complete truck history
}

// ════════════════════════════════════════════════════════════════
// AUTO HISTORY SCANNERS
//   - Every 30 minutes: light scan of last 2 hours (quick fixes)
//   - Every 6 hours: medium scan of last 24 hours
//   - At midnight every day: deep scan of last 48 hours
// All fire-and-forget via internal HTTP (Render free tier safe)
// ════════════════════════════════════════════════════════════════
function triggerBackgroundScan(hours, forceAll = false) {
    const http = require('http');
    const data = JSON.stringify({
        start: new Date(Date.now() - hours * 3600000).toISOString(),
        end: new Date().toISOString(),
        forceAll: forceAll  // true for midnight scan: re-scan ALL trucks, not just flagged ones
    });
    const targetPort = process.env.PORT || 3000;
    const req = http.request({
        hostname: '127.0.0.1',
        port: targetPort,
        path: '/api/zone-events/scan-history',
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(data),
            'x-access-code': SYSTEM_SETTINGS.adminCode || '12345'
        }
    });
    req.on('error', e => console.error(`[AutoScan] Request failed: ${e.message}`));
    req.write(data);
    req.end();
}

// ── Every 15 minutes: STRICT PHYSICAL BARRIER & RECONCILIATION ──
// Prevents trucks from staying "En cours" if the live bot missed the exit.
function startFailsafeBarrierJob() {
return setInterval(async () => {
  try {
    const trucks = await Truck.find({}).lean();
    for (const t of trucks) {
      // 1. Reconcile _zoneEventZone if event is closed
      if (t._zoneEventZone) {
        const hasOpen = await ZoneEvent.exists({ deviceId: t.deviceId, exitTime: null, zoneName: t._zoneEventZone });
        if (!hasOpen) {
          await Truck.findByIdAndUpdate(t._id, { _zoneEventZone: null });
          console.log(`[Reconcile] ${t.truckName}: _zoneEventZone effacé (pas d'event ouvert)`);
        }
      }

      // 2. Strict Barrier: if truck has an open event but is physically outside the zone
      const openEvents = await ZoneEvent.find({ deviceId: t.deviceId, exitTime: null }).lean();
      if (!openEvents.length || !t.coordinates || !t.coordinates.lat || !t.coordinates.lng) continue;

      for (const ev of openEvents) {
        const z = SYSTEM_SETTINGS.customLocations?.find(loc => loc.name === ev.zoneName);
        if (!z) continue;

        // GUARD: Only act on FRESH coordinates (updated within last 30 min)
        const coordAge = t.lastUpdate ? (Date.now() - new Date(t.lastUpdate).getTime()) : Infinity;
        if (coordAge > 30 * 60 * 1000) continue; // Stale coordinates — skip

        // Calculate exact distance
        const R = 6371000, r = Math.PI/180;
        const dLat = (t.coordinates.lat - z.lat) * r;
        const dLng = (t.coordinates.lng - z.lng) * r;
        const a = Math.sin(dLat/2)**2 + Math.cos(z.lat*r)*Math.cos(t.coordinates.lat*r)*Math.sin(dLng/2)**2;
        const dist = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        
        const radius = z.radius || 500;
        
        // Only force close if truck is VERY far away (>radius+500m) with FRESH data
        if (dist > radius + 500) {
           const exitMs = (t.lastUpdate && new Date(t.lastUpdate).getTime() > ev.entryTime) 
                          ? new Date(t.lastUpdate).getTime() : Date.now();
           const realDur = Math.max(0, Math.round((exitMs - ev.entryTime) / 60000));
           
           await ZoneEvent.findByIdAndUpdate(ev._id, {
             $set: { exitTime: exitMs, durationMinutes: realDur, exitLat: t.coordinates.lat, exitLng: t.coordinates.lng }
           });
           
           if (t._zoneEventZone === ev.zoneName) {
             await Truck.findByIdAndUpdate(t._id, { _zoneEventZone: null });
           }
           console.log(`🚨 [FAILSAFE BARRIER] Force-closed event for ${t.truckName} at "${ev.zoneName}". Dist=${Math.round(dist)}m (Radius=${radius})`);
        }
      }
    }
  } catch(e) { console.error('[Failsafe] Error:', e.message); }
}, 15 * 60 * 1000);
}

// ════════════════════════════════════════════════════════════════
// AGGRESSIVE 30-MINUTE FIXER — Not just a scanner, a full deduplicator.
// Runs every 30 min. Does 3 jobs:
//   1. Triggers the GPS history scan for the last 2 hours (catches missed exits)
//   2. Hunts and destroys ALL duplicate/overlapping events in the last 24h
//   3. Force-closes ghost "en cours" events with no GPS confirmation
// ════════════════════════════════════════════════════════════════
const FIXER_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const fixerState = {
  lastRunAt:   null,     // timestamp of last completed run
  nextRunAt:   null,     // timestamp of next scheduled run
  lastResult:  { deletedDups: 0, closedGhosts: 0 },
  isRunning:   false
};

// Expose fixer status to UI for countdown widget
app.get('/api/fixer-status', checkAccess, (req, res) => {
  res.json({
    lastRunAt:  fixerState.lastRunAt,
    nextRunAt:  fixerState.nextRunAt,
    isRunning:  fixerState.isRunning,
    lastResult: fixerState.lastResult,
    intervalMs: FIXER_INTERVAL_MS
  });
});

function startFixerJob() {
fixerState.nextRunAt = Date.now() + FIXER_INTERVAL_MS;

return setInterval(async () => {
  const now = Date.now();
  fixerState.isRunning = true;
  fixerState.nextRunAt = now + FIXER_INTERVAL_MS;
  console.log('[Fixer-30m V5] 🔧 Running verification cycle...');

  try {
    let deletedDups = 0, closedGhosts = 0, verifiedCount = 0, exitTriggered = 0, glitchDeleted = 0;

    // ── JOB 1: Verify all open events against live GPS + stale detection ──────
    // Fetch the latest GPS snapshot
    let liveSnapshot = [];
    try {
      const r = await fetch(GPS_API_URL);
      const json = await r.json();
      liveSnapshot = json.data || json || [];
    } catch (e) {
      console.warn('[Fixer-30m V5] Could not fetch live GPS:', e.message);
    }

    // Build a quick lookup: deviceId → full live entry (for stale detection)
    const liveLookup = {};
    for (const t of liveSnapshot) {
      const did = String(t.id || t.imei || '');
      if (!did) continue;
      const lat = parseFloat(t.lat);
      const lng = parseFloat(t.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) liveLookup[did] = { lat, lng, raw: t };
    }

    const allZones = SYSTEM_SETTINGS.customLocations || [];
    const openEvents = await ZoneEvent.find({ exitTime: null }).lean();
    let staleSkipped = 0, demotedFake = 0;

    for (const ev of openEvents) {
      const liveEntry = liveLookup[String(ev.deviceId)];
      const zone = allZones.find(z => z.name === ev.zoneName);
      if (!zone) continue;

      const zoneLat = parseFloat(zone.lat);
      const zoneLng = parseFloat(zone.lng);
      const zoneRadius = zone.radius || 500;

      // ── STALE GPS CHECK ────────────────────────────────────────────────────
      // If the truck's GPS is frozen (last ping > 4h old) → skip verification
      const isStale = detectStaleGPS(liveEntry && liveEntry.raw ? liveEntry.raw : null);
      if (isStale) {
        await ZoneEvent.findByIdAndUpdate(ev._id, { lastVerifiedAt: now });
        staleSkipped++;
        console.log(`[Fixer-30m V5] ⏸️  ${ev.truckName} in "${ev.zoneName}": GPS stale — skipping`);
        continue;
      }

      if (liveEntry) {
        const dist = calculateDistance(liveEntry.lat, liveEntry.lng, zoneLat, zoneLng);
        if (dist <= zoneRadius) {
          // Truck confirmed still in zone → stamp verification time
          await ZoneEvent.findByIdAndUpdate(ev._id, {
            lastVerifiedAt: now,
            source: 'vérifié',
            entryConfirmed: ev.entryConfirmed || false,
            verificationLayer: ev.verificationLayer || 'fixer-30m'
          });
          verifiedCount++;

          // If entry not yet backtracked, trigger backtrack now
          if (!ev.entryConfirmed) {
            setTimeout(() => runEntryBacktrack(ev._id, ev.deviceId, zone, ev.entryTime).catch(() => {}), 1000);
          }
        } else {
          // Truck live GPS shows outside zone — DON'T aggressively trigger exit search.
          // The live bot already has dual-threshold exit logic (radius+200m + 3-min pending).
          // A single live snapshot outside radius is NOT enough to close an event.
          // Just log it — the live bot will handle the real exit.
          console.log(`[Fixer-30m V5] 📍 ${ev.truckName} live GPS outside "${ev.zoneName}" (dist=${Math.round(dist)}m) — live bot will handle exit`);
          // Still stamp verification time so we know the fixer checked
          await ZoneEvent.findByIdAndUpdate(ev._id, { lastVerifiedAt: now });
        }
      } else {
        // No live data available — just stamp verification time and skip.
        // Do NOT trigger exit search. GPS API can be down temporarily.
        await ZoneEvent.findByIdAndUpdate(ev._id, { lastVerifiedAt: now });
      }
    }

    // ── JOB 1b: GPS History cross-check for recently closed 'vérifié' events ─
    // If a vérifié event was closed in the last 6h and GPS history shows the truck
    // was NOT actually inside the zone → demote it so correctif can clean it up.
    const sixHAgo = now - 6 * 3600000;
    const recentVerifiedEvs = await ZoneEvent.find({
      source: 'vérifié', exitTime: { $gte: sixHAgo }, entryConfirmed: true
    }).lean();

    for (const ev of recentVerifiedEvs) {
      const zone = allZones.find(z => z.name === ev.zoneName);
      if (!zone) continue;
      const zoneLat2 = parseFloat(zone.lat);
      const zoneLng2 = parseFloat(zone.lng);
      const zoneRadius2 = zone.radius || 500;
      const truckConfig2 = getTruckConfig(ev.deviceId);
      try {
        const raw2 = await fetchGpsHistoryWindow(ev.deviceId, ev.entryTime - 300000, ev.exitTime + 300000);
        if (!Array.isArray(raw2) || raw2.length === 0) continue;
        const pts2 = normalizeGpsHistoryMessages(raw2, ev.deviceId, truckConfig2)
          .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        const inZone2 = pts2.filter(p => calculateDistance(p.lat, p.lng, zoneLat2, zoneLng2) <= zoneRadius2);
        if (inZone2.length < MIN_IN_ZONE_POINTS) {
          await ZoneEvent.findByIdAndUpdate(ev._id, { source: 'auto', entryConfirmed: false, exitConfirmed: false });
          demotedFake++;
          console.log(`[Fixer-30m V5] ⚠️  DEMOTED fake vérifié: ${ev.truckName} in "${ev.zoneName}" (only ${inZone2.length} GPS pts inside zone)`);
        }
      } catch (_) { /* GPS fetch failed — skip silently */ }
    }

    console.log(`[Fixer-30m V5] JOB1 done: verified=${verifiedCount} | exits=${exitTriggered} | stale=${staleSkipped} | demoted=${demotedFake}`);

    // ── JOB 2: Deduplication pass on last 48h events ──────────────────────────
    const since48h = now - 48 * 3600000;
    const recentEvents = await ZoneEvent.find({ entryTime: { $gte: since48h } }).sort({ entryTime: 1 }).lean();
    const groups = {};
    for (const ev of recentEvents) {
      if (!ev.deviceId || !ev.zoneName) continue;
      const key = `${ev.deviceId}__${ev.zoneName}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(ev);
    }

    for (const key in groups) {
      const list = groups[key];
      if (list.length <= 1) continue;
      list.sort((a, b) => a.entryTime - b.entryTime);
      const toDelete = new Set();

      for (let i = 0; i < list.length; i++) {
        if (toDelete.has(String(list[i]._id))) continue;
        const evA = list[i];
        const endA = evA.exitTime || now;
        for (let j = i + 1; j < list.length; j++) {
          if (toDelete.has(String(list[j]._id))) continue;
          const evB = list[j];
          const endB = evB.exitTime || now;
          const overlaps = evA.entryTime <= endB && evB.entryTime <= endA;
          const closeEntries = Math.abs(evA.entryTime - evB.entryTime) < 8 * 3600000;
          const sameDay = new Date(evA.entryTime).toDateString() === new Date(evB.entryTime).toDateString();
          if (overlaps || (sameDay && closeEntries)) {
            let keep, discard;
            if (evA.exitTime && !evB.exitTime) { keep = evA; discard = evB; }
            else if (!evA.exitTime && evB.exitTime) { keep = evB; discard = evA; }
            else { keep = evA.entryTime <= evB.entryTime ? evA : evB; discard = keep === evA ? evB : evA; }
            const betterEntry = Math.min(keep.entryTime, discard.entryTime);
            const betterExit = (keep.exitTime === null || discard.exitTime === null)
              ? null : Math.max(keep.exitTime, discard.exitTime);
            const dur = betterExit ? Math.round((betterExit - betterEntry) / 60000) : null;
            await ZoneEvent.findByIdAndUpdate(keep._id, { $set: {
              entryTime: betterEntry, exitTime: betterExit,
              durationMinutes: dur, status: betterExit ? 'terminé' : 'en cours',
              source: 'vérifié'
            }});
            toDelete.add(String(discard._id));
            deletedDups++;
          }
        }
      }
      if (toDelete.size > 0) await ZoneEvent.deleteMany({ _id: { $in: Array.from(toDelete) } });
    }

    // ── JOB 3: Delete glitch events (closed, <15 min, no operation) ───────────
    const glitchResult = await ZoneEvent.deleteMany({
      exitTime: { $ne: null },
      durationMinutes: { $lt: 15 },
      $or: [{ operationId: null }, { operationId: '' }]
    });
    glitchDeleted = glitchResult.deletedCount || 0;

    // JOB 4 REMOVED: Was deleting ALL auto/live-bot/gps-history-scan events without operations.
    // This was the single most destructive operation — wiping hundreds of valid events every 30 min.
    // Cleanup is now handled exclusively by Correctif V5 and GPS Radar (Layer 5).

    // ── JOB 5: Sync truck _zoneEventZone states ───────────────────────────────
    const allTrucksWithZone = await Truck.find({ _zoneEventZone: { $ne: null } }).lean();
    for (const t of allTrucksWithZone) {
      const hasOpen = await ZoneEvent.exists({ deviceId: t.deviceId, exitTime: null, zoneName: t._zoneEventZone });
      if (!hasOpen) {
        await Truck.findByIdAndUpdate(t._id, { _zoneEventZone: null });
        console.log(`[Fixer-30m V5] 🔄 ${t.truckName}: _zoneEventZone cleared`);
      }
    }

    // ── JOB 6: Create missing zone events for trucks inside zones ────────────
    // This bridges the gap: index.html counts trucks via GPS proximity,
    // but zone-report.html only shows trucks with ZoneEvent records.
    // Every 30 min, check all live GPS positions against all zones.
    // If a truck is inside a zone but has NO open event → create one.
    let createdMissing = 0;
    if (liveSnapshot.length > 0 && allZones.length > 0) {
      const allOpenEventsSync = await ZoneEvent.find({ exitTime: null }).lean();
      const openEventKeys = new Set(allOpenEventsSync.map(e => `${e.deviceId}__${e.zoneName}`));

      for (const liveT of liveSnapshot) {
        const did = String(liveT.id || liveT.imei || '');
        if (!did) continue;
        const lat = parseFloat(liveT.lat);
        const lng = parseFloat(liveT.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        for (const zone of allZones) {
          const zLat = parseFloat(zone.lat);
          const zLng = parseFloat(zone.lng);
          const zRadius = zone.radius || 500;
          if (!Number.isFinite(zLat) || !Number.isFinite(zLng)) continue;

          const dist = calculateDistance(lat, lng, zLat, zLng);
          if (dist <= zRadius) {
            const key = `${did}__${zone.name}`;
            if (!openEventKeys.has(key)) {
              const truckDoc = await Truck.findOne({ deviceId: did }).lean();
              const tName = truckDoc ? truckDoc.truckName : (liveT.name || did);
              const nowMs = Date.now();
              await ZoneEvent.create({
                deviceId: did,
                truckName: tName,
                zoneName: zone.name,
                entryTime: nowMs,
                exitTime: null,
                status: 'en cours',
                source: 'vérifié',
                entryLat: lat,
                entryLng: lng,
                entryConfirmed: false,
                verificationLayer: 'fixer-30m-sync'
              });
              await Truck.findOneAndUpdate({ deviceId: did }, { _zoneEventZone: zone.name });
              openEventKeys.add(key);
              createdMissing++;
              console.log(`[Fixer-30m V5] ➕ Created missing event: ${tName} @ ${zone.name} (dist=${Math.round(dist)}m)`);
              const newEv = await ZoneEvent.findOne({ deviceId: did, zoneName: zone.name, exitTime: null }).lean();
              if (newEv) {
                setTimeout(() => runEntryBacktrack(newEv._id, did, zone, nowMs).catch(() => {}), 2000);
              }
            }
          }
        }
      }
      if (createdMissing) console.log(`[Fixer-30m V5] ➕ Created ${createdMissing} missing zone events`);
    }


    console.log(`[Fixer-30m V5] ✅ Done: verified=${verifiedCount} | exitTriggered=${exitTriggered} | dups=${deletedDups} | glitches=${glitchDeleted}`);
    fixerState.lastRunAt  = Date.now();
    fixerState.lastResult = { deletedDups, closedGhosts, verifiedCount, exitTriggered, glitchDeleted };
    fixerState.isRunning  = false;
  } catch (fixErr) {
    console.error('[Fixer-30m V5] Error:', fixErr.message);
    fixerState.isRunning = false;
  }
}, FIXER_INTERVAL_MS);
}



// 6-hour auto-scan DISABLED: Was too aggressive — calling runScanForWindow which
// could close events on GPS failure. The midnight validator handles full rescans.
// The live bot + 30-min fixer handle real-time tracking.
// setInterval(() => { triggerBackgroundScan(24, false); }, 6 * 3600000);

// ════════════════════════════════════════════════════════════════════
// ⚡ NUCLEAR MIDNIGHT VALIDATOR — 23:59 Algeria Time (UTC+1)
// The ABSOLUTE source-of-truth sweep for the entire fleet.
// Runs every night at 23:59. Does:
//   1. Fetches full-day GPS history for ALL trucks (00:00 → now)
//   2. DELETES all today's zone events (clean slate)
//   3. Rebuilds from GPS truth — segments → dedup → merge
//   4. Syncs _zoneEventZone on all trucks
//   5. Closes any ghost "en cours" that GPS can't confirm
// No data is skipped. No data is wrong after this runs.
// ════════════════════════════════════════════════════════════════════

const midnightState = {
  lastRunAt:   null,
  nextRunAt:   null,
  isRunning:   false,
  lastResult:  { processed: 0, created: 0, deleted: 0, errors: 0, closedGhosts: 0 }
};

app.get('/api/midnight-status', checkAccess, (req, res) => {
  res.json({
    lastRunAt:   midnightState.lastRunAt,
    nextRunAt:   midnightState.nextRunAt,
    isRunning:   midnightState.isRunning,
    lastResult:  midnightState.lastResult
  });
});

function msToNext2359Algeria() {
  // Algeria = UTC+1 (no DST)
  const ALGERIA_OFFSET_MS = 60 * 60 * 1000;
  const nowUTC = Date.now();
  const nowAlgeria = new Date(nowUTC + ALGERIA_OFFSET_MS);

  // Build 23:59:00 Algeria today
  const target = new Date(nowAlgeria);
  target.setHours(23, 59, 0, 0);

  // If 23:59 already passed today in Algeria, push to tomorrow
  if (nowAlgeria >= target) target.setDate(target.getDate() + 1);

  // Convert back to UTC
  const targetUTC = target.getTime() - ALGERIA_OFFSET_MS;
  return Math.max(0, targetUTC - nowUTC);
}

async function runDailyBackup() {
  console.log('[AutoBackup] 📦 Starting daily optimized backup (minimal data footprint)...');
  try {
    const fs = require('fs');
    const path = require('path');
    const backupsDir = path.join(__dirname, 'backups');
    if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

    const now = new Date();
    const dateStr = now.toISOString().split('T')[0]; // YYYY-MM-DD
    const backupPath = path.join(backupsDir, `backup_${dateStr}.json`);

    // Only backup essential data for restore (omit raw polyline/sensor bloat like itinerarySegments & speedViolations)
    // For zoneEvents, keep the last 14 days of events to keep file size ultra-compact
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 3600000);

    const dbData = {
      version: "2.4",
      date: now.toISOString(),
      truck_states: await Truck.find(),
      settings: await Settings.find(),
      refuels: await Refuel.find(),
      maintenance: await Maintenance.find(),
      decouchages: await Decouchage.find(),
      transportReports: await TransportReportEntry.find(),
      zoneEvents: await ZoneEvent.find({ entryTime: { $gte: fourteenDaysAgo.getTime() } }),
      zoneOperations: await ZoneOperation.find(),
      maintenanceArticles: await MaintenanceArticle.find(),
      vehicleReferences: await VehicleReference.find(),
      repairOrders: await RepairOrder.find(),
      drivers: await Driver.find(),
      trailers: await Trailer.find()
    };

    // Save minified JSON (reduces file size by ~40%)
    fs.writeFileSync(backupPath, JSON.stringify(dbData), 'utf8');
    const savedStat = fs.statSync(backupPath);
    console.log(`[AutoBackup] ✅ Backup saved: ${backupPath} (${(savedStat.size / 1024).toFixed(1)} KB)`);

    // Clean up daily backups older than 7 days (NEVER touch recovery_*.json archives)
    const sevenDaysAgo = now.getTime() - 7 * 24 * 3600000;
    const isDailyBackup = (f) => /^backup_\d{4}-\d{2}-\d{2}\.json$/.test(f);
    const allJsonFiles = fs.readdirSync(backupsDir).filter(isDailyBackup);
    for (const file of allJsonFiles) {
      const filePath = path.join(backupsDir, file);
      try {
        const stat = fs.statSync(filePath);
        if (stat.mtimeMs < sevenDaysAgo) {
          fs.unlinkSync(filePath);
          console.log(`[AutoBackup] 🗑️ Deleted old daily backup (>7d): ${file}`);
        }
      } catch(e) {}
    }

    // Safety quota enforcer: prune only daily backups (NEVER recovery archives)
    let remainingFiles = fs.readdirSync(backupsDir)
      .filter(isDailyBackup)
      .map(f => ({ name: f, path: path.join(backupsDir, f), stat: fs.statSync(path.join(backupsDir, f)) }))
      .sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs);

    let totalBytes = remainingFiles.reduce((acc, f) => acc + f.stat.size, 0);
    while (totalBytes > 35 * 1024 * 1024 && remainingFiles.length > 1) {
      const oldest = remainingFiles.shift();
      try {
        fs.unlinkSync(oldest.path);
        totalBytes -= oldest.stat.size;
        console.log(`[AutoBackup] 🗑️ Space quota safety prune: removed ${oldest.name}`);
      } catch(e) {}
    }
  } catch (err) {
    console.error('[AutoBackup] ❌ Backup failed:', err.message);
  }
}

async function runMidnightValidator() {
  if (midnightState.isRunning) {
    console.log('[MidnightValidator] Already running — skipping.');
    return;
  }
  midnightState.isRunning = true;
  const now = Date.now();
  console.log('\n[MidnightValidator] ⚡ STARTING NUCLEAR SWEEP — ' + new Date().toISOString());

  // ── NUCLEAR MIDNIGHT VALIDATOR ────────────────────────────────────────────
  // Step 1: Delete ALL today's zone events (full clean slate for today ONLY)
  // Step 2: Reset truck zone states
  // Step 3: Call the PROVEN scan-history logic (same code that correctly worked
  //         for 2 months) — forceAll=true means every truck gets scanned.
  //         We do NOT reimplement detection here — we use the battle-tested code.
  // ─────────────────────────────────────────────────────────────────────────

  try {
    // Algeria is UTC+1 — nuke last 2 days (yesterday 00:00 → now)
    const ALGERIA_OFFSET_MS = 60 * 60 * 1000;
    const twoDaysAgoMN = new Date(now + ALGERIA_OFFSET_MS);
    twoDaysAgoMN.setDate(twoDaysAgoMN.getDate() - 1);
    twoDaysAgoMN.setHours(0, 0, 0, 0);
    const rangeStartUTC = twoDaysAgoMN.getTime() - ALGERIA_OFFSET_MS;
    const rangeStartISO = new Date(rangeStartUTC).toISOString();
    const nowISO        = new Date(now).toISOString();

    const truckCount = await Truck.countDocuments({});
    console.log(`[MidnightValidator] Window: ${rangeStartISO} → ${nowISO} | ${truckCount} trucks`);

    // ── STEP 1: Nuclear delete — wipe last 2 days events (clean slate) ─────────
    const delResult = await ZoneEvent.deleteMany({ entryTime: { $gte: rangeStartUTC }, exitTime: { $ne: null } });
    console.log(`[MidnightValidator] 🗑️  Deleted ${delResult.deletedCount} CLOSED events (last 2 days) — open events preserved`);

    // ── STEP 2: Reset truck zone states ONLY for trucks without open events ──
    const trucksWithOpenEvents = await ZoneEvent.distinct('deviceId', { exitTime: null });
    const openDeviceSet = new Set(trucksWithOpenEvents.map(String));
    const allTrucksMN = await Truck.find({}, 'deviceId _zoneEventZone').lean();
    for (const t of allTrucksMN) {
      if (!openDeviceSet.has(String(t.deviceId)) && t._zoneEventZone) {
        await Truck.findByIdAndUpdate(t._id, { _zoneEventZone: null });
      }
    }
    console.log('[MidnightValidator] 🔄 Truck states reset (trucks with open events preserved)');

    // ── STEP 3: Call runScanForWindow DIRECTLY (no HTTP, guaranteed on Render) ─
    const scanResult = await runScanForWindow(rangeStartUTC, now, true, null);
    midnightState.lastResult = {
      deleted: delResult.deletedCount,
      created: scanResult.created || 0,
      updated: scanResult.updated || 0,
      errors:  scanResult.errors?.length || 0,
      trucks:  scanResult.trucks || truckCount
    };
    console.log(`[MidnightValidator] ✅ Scan complete: created=${midnightState.lastResult.created} updated=${midnightState.lastResult.updated} errors=${midnightState.lastResult.errors}`);

    // STEP 4 REMOVED: Was force-closing ALL open events >2h old with a 4h cap.
    // This was the #1 cause of the '4h8m' bug. Trucks genuinely parked for
    // days should stay open. The live bot handles real exits.

    // ── STEP 5: Deep GPS history re-verification of last 7 days 'vérifié' events ─
    // This is the "killer bullet": at midnight, we re-verify every single confirmed
    // event from the last 7 days against raw GPS history. If GPS doesn't confirm
    // the dwell (≥2 points, ≥10 min) → demote to 'auto' or delete if < 15 min.
    console.log('[MidnightValidator] 🔍 STEP 5: Deep GPS re-verification of last 7 days...');
    const sevenDaysAgo = now - 7 * 24 * 3600000;
    const allVerifiedRecent = await ZoneEvent.find({
      source: 'vérifié',
      entryTime: { $gte: sevenDaysAgo }
    }).lean();

    const midnightZones = SYSTEM_SETTINGS.customLocations || [];
    let deepDemoted = 0, deepConfirmed = 0;

    for (const ev of allVerifiedRecent) {
      const zone5 = midnightZones.find(z => z.name === ev.zoneName);
      if (!zone5) continue;
      const zoneLat5 = parseFloat(zone5.lat);
      const zoneLng5 = parseFloat(zone5.lng);
      const zoneRadius5 = zone5.radius || 500;
      const cfg5 = getTruckConfig(ev.deviceId);

      try {
        const windowStart5 = ev.entryTime - 300000; // 5min before entry
        const windowEnd5   = ev.exitTime ? ev.exitTime + 300000 : ev.entryTime + 24 * 3600000;
        const raw5 = await fetchGpsHistoryWindow(ev.deviceId, windowStart5, windowEnd5);
        if (!Array.isArray(raw5) || raw5.length === 0) continue;

        const pts5 = normalizeGpsHistoryMessages(raw5, ev.deviceId, cfg5)
          .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.time));

        const inZone5 = pts5.filter(p => calculateDistance(p.lat, p.lng, zoneLat5, zoneLng5) <= zoneRadius5);

        if (inZone5.length < MIN_IN_ZONE_POINTS) {
          // GPS history confirms this was a fake entry
          if (ev.durationMinutes && ev.durationMinutes < MIN_DWELL_MINUTES) {
            await ZoneEvent.findByIdAndDelete(ev._id);
          } else {
            await ZoneEvent.findByIdAndUpdate(ev._id, { source: 'auto', entryConfirmed: false, exitConfirmed: false });
          }
          deepDemoted++;
        } else {
          // Confirmed good — stamp midnight verification
          await ZoneEvent.findByIdAndUpdate(ev._id, { lastVerifiedAt: now, verificationLayer: 'midnight' });
          deepConfirmed++;
        }
      } catch (_) { /* GPS fetch failed — skip this event */ }
    }
    console.log(`[MidnightValidator] STEP 5 done: confirmed=${deepConfirmed} | demoted=${deepDemoted}`);

    midnightState.lastRunAt = Date.now();
    midnightState.isRunning = false;
    console.log(`\n[MidnightValidator] ✅ NUCLEAR 2-DAY SWEEP + DEEP RE-VERIFY COMPLETE — ${new Date().toISOString()}\n`);

    // Run the incremental backup immediately after the sweep finishes and DB is clean
    await runDailyBackup();

    // ⛽ Force nightly refuel full rescan after midnight sweep
    try {
      console.log('[MidnightValidator] ⛽ STEP 6: Nightly refuel reconciliation (forced)...');
      const refuelSummary = await runNightlyRefuelReconciliation(true);
      console.log(`[MidnightValidator] ⛽ Refuel reconcile: +${refuelSummary.totalCreated || 0} created, ${refuelSummary.totalDeleted || 0} purged, ${refuelSummary.totalDuplicatesDeleted || 0} dupes removed`);
    } catch (refuelErr) {
      console.error('[MidnightValidator] ⛽ Refuel reconcile error:', refuelErr.message);
    }

  } catch(fatalErr) {
    midnightState.isRunning = false;
    console.error('[MidnightValidator] FATAL:', fatalErr.message);
  }

  // Re-schedule for next night
  scheduleMidnightValidator();
}

// ── SCHEDULE MIDNIGHT VALIDATOR + BACKUP ──────────────────────────
function scheduleMidnightValidator() {
  const msToMidnight = msToNext2359Algeria();
  const hoursLeft = (msToMidnight / 3600000).toFixed(1);
  const nextRun = new Date(Date.now() + msToMidnight);
  midnightState.nextRunAt = nextRun.toISOString();
  console.log(`[MidnightScheduler] ⏰ Next run in ${hoursLeft}h at ${nextRun.toISOString()} (Algeria 23:59)`);
  console.log(`[MidnightScheduler] DEBUG nextRunAt = ${midnightState.nextRunAt}`);
  setTimeout(async () => {
    await runMidnightValidator();
  }, msToMidnight);
}


// ── LOCALHOST BURST SCAN ─────────────────────────────────────────
// On localhost (non-production): fire an immediate full scan of last 7 days
// for ALL trucks 5 seconds after startup. Perfect for after wiping DB.
function startLocalBurstScan() {
  if (process.env.NODE_ENV !== 'production' && !process.env.RENDER) {
    setTimeout(() => {
      console.log('[LocalBurst] 🚀 Localhost detected — triggering 7-day burst scan for ALL trucks...');
      triggerBackgroundScan(7 * 24, true); // 7 days, forceAll=true
    }, 5000);
  }
}




// ═══════════════════════════════════════════════════════════════
//  NAFTAL FUEL CARD MANAGEMENT — API ENDPOINTS
// ═══════════════════════════════════════════════════════════════

// --- Auth: Verify section password ---
app.post('/api/naftal/auth', async (req, res) => {
    try {
        const { section, password } = req.body;
        if (!section) return res.status(400).json({ error: 'Section required' });
        
        const settings = SYSTEM_SETTINGS || {};
        const naftalConfig = settings.naftalManagement || {};
        
        let valid = false;
        if (section === 'transport') {
            // If no password configured → open access
            if (!naftalConfig.transportPassword) valid = true;
            else valid = password === naftalConfig.transportPassword;
        } else if (section === 'gestionnaire') {
            if (!naftalConfig.gestionnairePassword) valid = true;
            else valid = password === naftalConfig.gestionnairePassword;
        } else if (section === 'master') {
            if (!naftalConfig.masterUnlockPassword) valid = true;
            else valid = password === naftalConfig.masterUnlockPassword;
        }
        
        if (valid) {
            res.json({ success: true, section });
        } else {
            res.status(403).json({ error: 'Mot de passe incorrect' });
        }
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- List declarations ---
app.get('/api/naftal/declarations', async (req, res) => {
    try {
        const { status, from, to, limit } = req.query;
        const filter = {};
        
        if (req.query.deviceId) {
            filter['trucks.deviceId'] = req.query.deviceId;
        }
        if (req.query.status) {
            const statuses = req.query.status.split(',').map(s => s.trim()).filter(Boolean);
            filter.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
        }
        if (req.query.isSignaled === 'true') {
            // Show manually signaled OR declarations with any flagged truck
            filter.$or = [{ isSignaled: true }, { 'trucks.refillStatus': 'flagged' }];
        }
        if (req.query.isSignaled === 'false') filter.isSignaled = { $ne: true };
        if (req.query.refillStatus) filter['trucks.refillStatus'] = req.query.refillStatus;
        if (req.query.modReqStatus) filter['modificationRequest.status'] = req.query.modReqStatus;
        if (req.query.truckName) filter['trucks.truckName'] = { $regex: req.query.truckName, $options: 'i' };
        if (req.query.carteNaftal) filter['trucks.carteNaftal'] = { $regex: req.query.carteNaftal, $options: 'i' };
        if (from || to) {
            filter.createdAt = {};
            if (from) filter.createdAt.$gte = new Date(from);
            if (to) {
                const toDate = new Date(to);
                toDate.setHours(23, 59, 59, 999); // include full day
                filter.createdAt.$lte = toDate;
            }
        }
        const docs = await NaftalDeclaration.find(filter)
            .sort({ createdAt: -1 })
            .limit(parseInt(limit) || 100)
            .lean();
        res.json(docs);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Create declaration ---
app.post('/api/naftal/declarations', async (req, res) => {
    try {
        const { trucks } = req.body;
        if (!trucks || !Array.isArray(trucks) || trucks.length === 0) {
            return res.status(400).json({ error: 'At least one truck required' });
        }
        
        // Generate unique declaration ID
        const today = new Date();
        const dateStr = today.toISOString().slice(0,10).replace(/-/g, '');
        const count = await NaftalDeclaration.countDocuments({ 
            createdAt: { $gte: new Date(today.toISOString().slice(0,10)) } 
        });
        const declarationId = `DECL-${dateStr}-${String(count + 1).padStart(4, '0')}`;
        
        const declaration = await NaftalDeclaration.create({
            declarationId,
            trucks: trucks.map(t => ({
                deviceId: t.deviceId,
                truckName: t.truckName,
                carteNaftal: t.carteNaftal || '',
                immatriculation: t.immatriculation || '',
                currentLocation: t.currentLocation || '',
                currentLat: t.currentLat,
                currentLng: t.currentLng,
                currentFuelLiters: t.currentFuelLiters,
                currentFuelPercent: t.currentFuelPercent,
                destination: t.destination,
                destinationLat: t.destinationLat,
                destinationLng: t.destinationLng,
                estimatedDistanceKm: t.estimatedDistanceKm,
                estimatedFuelNeeded: t.estimatedFuelNeeded,
                estimatedCostDA: t.estimatedCostDA,
                extraStops: t.extraStops || [],
                notes: t.notes || ''
            })),
            totalDistanceKm: req.body.totalDistanceKm,
            status: 'transport_validated',
            isLocked: true,
            validatedByTransport: new Date()
        });
        
        res.json(declaration);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Update draft declaration ---
app.put('/api/naftal/declarations/:id', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        if (decl.isLocked) return res.status(403).json({ error: 'Declaration is locked' });
        
        const { trucks, status } = req.body;
        if (trucks) decl.trucks = trucks;
        if (status && ['draft', 'cancelled'].includes(status)) decl.status = status;
        await decl.save();
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Validate from transport side ---
app.post('/api/naftal/declarations/:id/validate-transport', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        if (decl.status !== 'draft') return res.status(400).json({ error: 'Can only validate draft declarations' });
        
        decl.status = 'transport_validated';
        decl.isLocked = true;
        decl.validatedByTransport = new Date();
        await decl.save();
        
        console.log(`[NAFTAL] Declaration ${decl.declarationId} validated by transport (${decl.trucks.length} trucks)`);
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Validate from gestionnaire side (approve amounts) ---
app.post('/api/naftal/declarations/:id/validate-gestionnaire', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        // Allow re-approval from transport_validated OR gestionnaire_validated (before any actual refill)
        const hasAnyRefill = decl.trucks.some(t => t.refillStatus === 'completed' || t.refillStatus === 'in_progress');
        if (!['transport_validated', 'gestionnaire_validated'].includes(decl.status)) {
            return res.status(400).json({ error: 'Declaration must be transport_validated or gestionnaire_validated' });
        }
        if (hasAnyRefill) {
            return res.status(400).json({ error: 'Cannot modify — refill already in progress or completed' });
        }
        
        const { amounts } = req.body; // Array of { deviceId, approvedAmountDA, approvedLiters }
        if (!amounts || !Array.isArray(amounts)) return res.status(400).json({ error: 'Amounts array required' });
        
        for (const amt of amounts) {
            const truck = decl.trucks.find(t => t.deviceId === amt.deviceId);
            if (truck) {
                truck.approvedAmountDA = amt.approvedAmountDA;
                truck.approvedLiters = amt.approvedLiters;
                truck.refillStatus = 'waiting';
            }
        }
        
        decl.status = 'gestionnaire_validated';
        decl.validatedByGestionnaire = new Date();
        await decl.save();
        
        console.log(`[NAFTAL] Declaration ${decl.declarationId} approved by gestionnaire — total: ${amounts.reduce((s,a) => s + (a.approvedAmountDA||0), 0)} DA`);
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});


// --- Update amounts on already-approved declaration (before any actual refill) ---
app.patch('/api/naftal/declarations/:id/update-amounts', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        if (decl.status !== 'gestionnaire_validated') return res.status(400).json({ error: 'Only gestionnaire_validated declarations can be updated' });
        
        const hasAnyRefill = decl.trucks.some(t => t.refillStatus === 'completed' || t.refillStatus === 'in_progress');
        if (hasAnyRefill) return res.status(400).json({ error: 'Cannot modify — a refill is already in progress or completed for this declaration' });
        
        const { amounts } = req.body;
        if (!amounts || !Array.isArray(amounts)) return res.status(400).json({ error: 'Amounts array required' });
        
        const naftalPrice = (SYSTEM_SETTINGS?.naftalManagement?.defaultNaftalPrice) || 31;
        for (const amt of amounts) {
            const truck = decl.trucks.find(t => t.deviceId === amt.deviceId);
            if (truck) {
                truck.approvedAmountDA = amt.approvedAmountDA;
                truck.approvedLiters   = amt.approvedLiters != null ? amt.approvedLiters : Math.round((amt.approvedAmountDA / naftalPrice) * 10) / 10;
            }
        }
        decl.lastModifiedAt = new Date();
        await decl.save();
        
        console.log(`[NAFTAL] Amounts updated on ${decl.declarationId} — new total: ${amounts.reduce((s,a) => s+(a.approvedAmountDA||0),0)} DA`);
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});


// --- Soft-delete a declaration ---
app.delete('/api/naftal/declarations/:id', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });

        const hasActiveRefill = decl.trucks.some(t => t.refillStatus === 'in_progress');
        if (hasActiveRefill && req.query.force !== 'true') {
            return res.status(400).json({ error: 'A refill is in progress. Use ?force=true to delete anyway.' });
        }

        decl.status = 'cancelled';
        decl.cancelledAt = new Date();
        decl.cancelReason = req.body?.reason || 'Supprimé par gestionnaire';
        await decl.save();

        console.log(`[NAFTAL] Declaration ${decl.declarationId} soft-deleted (cancelled)`);
        res.json({ ok: true, declarationId: decl.declarationId });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Force-complete a truck refill (manual GPS miss recovery) ---
app.patch('/api/naftal/declarations/:id/force-complete', async (req, res) => {
    try {
        const { deviceId, actualLiters, stationName } = req.body;
        if (!deviceId) return res.status(400).json({ error: 'deviceId required' });

        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });

        const truckEntry = decl.trucks.find(t => t.deviceId === deviceId);
        if (!truckEntry) return res.status(404).json({ error: 'Truck not found in declaration' });

        const naftalPrice = (SYSTEM_SETTINGS?.naftalManagement?.defaultNaftalPrice) || 31;
        const liters = parseFloat(actualLiters) || truckEntry.approvedLiters || 0;

        truckEntry.actualRefillLiters = liters;
        truckEntry.actualRefillCostDA = Math.round(liters * naftalPrice);
        truckEntry.refillDetectedAt = new Date();
        truckEntry.refillStationName = stationName || 'Manuel (gestionnaire)';
        truckEntry.forcedComplete = true;

        // Deviation check
        if (truckEntry.approvedLiters > 0) {
            const tolerance = (SYSTEM_SETTINGS?.naftalManagement?.refillTolerancePercent) || 5;
            const deviation = Math.abs(truckEntry.approvedLiters - liters) / truckEntry.approvedLiters * 100;
            truckEntry.deviationPercent = Math.round(deviation * 10) / 10;
            truckEntry.refillStatus = deviation > tolerance ? 'flagged' : 'completed';
        } else {
            truckEntry.refillStatus = 'completed';
        }

        const allDone = decl.trucks.every(t => ['completed', 'flagged'].includes(t.refillStatus));
        decl.status = allDone ? 'completed' : 'in_progress';
        if (allDone) decl.completedAt = new Date();
        await decl.save();

        console.log(`[NAFTAL] Force-complete: ${truckEntry.truckName} — ${liters}L (manual entry)`);
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Reopen cancelled declaration (undo delete) ---
app.patch('/api/naftal/declarations/:id/reopen', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        decl.status = 'gestionnaire_validated';
        decl.cancelledAt = undefined;
        decl.cancelReason = undefined;
        await decl.save();
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Unlock a locked declaration (requires master password) ---
app.post('/api/naftal/declarations/:id/unlock', async (req, res) => {
    try {
        const { password } = req.body;
        const naftalConfig = (SYSTEM_SETTINGS || {}).naftalManagement || {};
        
        if (!naftalConfig.masterUnlockPassword || password !== naftalConfig.masterUnlockPassword) {
            return res.status(403).json({ error: 'Invalid master password' });
        }
        
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        
        decl.isLocked = false;
        decl.status = 'draft';
        await decl.save();
        
        console.log(`[NAFTAL] Declaration ${decl.declarationId} UNLOCKED by master override`);
        res.json(decl);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Get tracking data (all in-progress refills) ---
app.get('/api/naftal/tracking', async (req, res) => {
    try {
        const activeDecls = await NaftalDeclaration.find({
            status: { $in: ['gestionnaire_validated', 'in_progress', 'completed'] }
        }).sort({ createdAt: -1 }).limit(50).lean();
        
        // Flatten all trucks from all active declarations
        const trackingItems = [];
        for (const decl of activeDecls) {
            for (const truck of decl.trucks) {
                trackingItems.push({
                    declarationId: decl.declarationId,
                    declStatus: decl.status,
                    declCreatedAt: decl.createdAt,
                    stationLat: truck.refillStationLat || null,
                    stationLng: truck.refillStationLng || null,
                    stationName: truck.refillStationName || null,
                    ...truck
                });
            }
        }
        
        res.json(trackingItems);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Get flagged refills ---
app.get('/api/naftal/flagged', async (req, res) => {
    try {
        const { status, from, to } = req.query;
        const filter = {};
        if (status && status !== 'all') filter.resolution = status;
        if (from || to) {
            filter.flaggedAt = {};
            if (from) filter.flaggedAt.$gte = new Date(from);
            if (to) filter.flaggedAt.$lte = new Date(to);
        }
        const flags = await FlaggedRefill.find(filter).sort({ flaggedAt: -1 }).limit(200).lean();
        res.json(flags);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Resolve a flagged refill ---
app.post('/api/naftal/flagged/:id/resolve', async (req, res) => {
    try {
        const { password, resolution, notes } = req.body;
        const naftalConfig = (SYSTEM_SETTINGS || {}).naftalManagement || {};
        
        if (!naftalConfig.masterUnlockPassword || password !== naftalConfig.masterUnlockPassword) {
            return res.status(403).json({ error: 'Invalid master password' });
        }
        
        const flag = await FlaggedRefill.findById(req.params.id);
        if (!flag) return res.status(404).json({ error: 'Flagged refill not found' });
        
        flag.resolution = resolution || 'dismissed';
        flag.resolvedAt = new Date();
        flag.resolvedBy = 'admin';
        if (notes) flag.notes = notes;
        await flag.save();
        
        console.log(`[NAFTAL] Flagged refill ${flag._id} resolved as: ${flag.resolution}`);
        res.json(flag);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Statistics ---
app.get('/api/naftal/statistics', async (req, res) => {
    try {
        const { from, to } = req.query;
        const dateFilter = {};
        if (from) dateFilter.$gte = new Date(from);
        if (to) dateFilter.$lte = new Date(to);
        const declFilter = Object.keys(dateFilter).length ? { createdAt: dateFilter } : {};
        
        const allDecls = await NaftalDeclaration.find(declFilter).lean();
        const allFlags = await FlaggedRefill.find(
            Object.keys(dateFilter).length ? { flaggedAt: dateFilter } : {}
        ).lean();
        
        // Aggregate statistics
        let totalDeclarations = allDecls.length;
        let totalTruckEntries = 0;
        let totalApprovedDA = 0;
        let totalActualDA = 0;
        let totalApprovedLiters = 0;
        let totalActualLiters = 0;
        let completedRefills = 0;
        let flaggedRefills = allFlags.length;
        let pendingRefills = 0;
        const perTruck = {};
        const perCard = {};
        
        for (const decl of allDecls) {
            for (const t of decl.trucks) {
                totalTruckEntries++;
                totalApprovedDA += t.approvedAmountDA || 0;
                totalActualDA += t.actualRefillCostDA || 0;
                totalApprovedLiters += t.approvedLiters || 0;
                totalActualLiters += t.actualRefillLiters || 0;
                
                if (t.refillStatus === 'completed') completedRefills++;
                if (t.refillStatus === 'waiting') pendingRefills++;
                
                // Per truck aggregation
                if (!perTruck[t.truckName]) perTruck[t.truckName] = { approvedDA: 0, actualDA: 0, approvedL: 0, actualL: 0, count: 0, flagCount: 0 };
                perTruck[t.truckName].approvedDA += t.approvedAmountDA || 0;
                perTruck[t.truckName].actualDA += t.actualRefillCostDA || 0;
                perTruck[t.truckName].approvedL += t.approvedLiters || 0;
                perTruck[t.truckName].actualL += t.actualRefillLiters || 0;
                perTruck[t.truckName].count++;
                if (t.isFlagged) perTruck[t.truckName].flagCount++;
                
                // Per card aggregation
                const card = t.carteNaftal || 'N/A';
                if (!perCard[card]) perCard[card] = { approvedDA: 0, actualDA: 0, count: 0, flagCount: 0 };
                perCard[card].approvedDA += t.approvedAmountDA || 0;
                perCard[card].actualDA += t.actualRefillCostDA || 0;
                perCard[card].count++;
                if (t.isFlagged) perCard[card].flagCount++;
            }
        }
        
        res.json({
            totalDeclarations,
            totalTruckEntries,
            totalApprovedDA,
            totalActualDA,
            totalSavedDA: totalApprovedDA - totalActualDA,
            totalApprovedLiters,
            totalActualLiters,
            completedRefills,
            flaggedRefills,
            pendingRefills,
            perTruck,
            perCard,
            unresolvedFlags: allFlags.filter(f => f.resolution === 'pending').length
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Change NAFTAL password (requires old password) ---
app.post('/api/naftal/change-password', async (req, res) => {
    try {
        const { section, oldPassword, newPassword } = req.body;
        if (!section || !oldPassword || !newPassword) {
            return res.status(400).json({ error: 'section, oldPassword, and newPassword required' });
        }
        if (!['transport', 'gestionnaire', 'master'].includes(section)) {
            return res.status(400).json({ error: 'Invalid section' });
        }
        if (newPassword.length < 6) {
            return res.status(400).json({ error: 'New password must be at least 6 characters' });
        }
        
        if (!SYSTEM_SETTINGS.naftalManagement) SYSTEM_SETTINGS.naftalManagement = {};
        const nm = SYSTEM_SETTINGS.naftalManagement;
        
        const keyMap = { transport: 'transportPassword', gestionnaire: 'gestionnairePassword', master: 'masterUnlockPassword' };
        const key = keyMap[section];
        
        // Verify old password
        if (nm[key] && oldPassword !== nm[key]) {
            return res.status(403).json({ error: 'Ancien mot de passe incorrect' });
        }
        
        nm[key] = newPassword;
        await saveSettings();
        
        console.log(`[NAFTAL] Password changed for section: ${section}`);
        res.json({ success: true, message: `Mot de passe ${section} mis à jour` });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Full Refill History (all completed/flagged refills from all declarations) ---
app.get('/api/naftal/history', async (req, res) => {
    try {
        const { truck, card, status, station, from, to, limit, skip } = req.query;
        const declFilter = {};
        
        // Only completed or in_progress declarations have refill data
        declFilter.status = { $in: ['transport_validated', 'gestionnaire_validated', 'in_progress', 'completed', 'cancelled'] };
        
        if (from || to) {
            declFilter.createdAt = {};
            if (from) declFilter.createdAt.$gte = new Date(from);
            if (to) declFilter.createdAt.$lte = new Date(to);
        }
        
        const decls = await NaftalDeclaration.find(declFilter)
            .sort({ createdAt: -1 })
            .limit(parseInt(limit) || 500)
            .lean();
        
        // Flatten and filter truck entries
        const history = [];
        for (const decl of decls) {
            for (const t of decl.trucks) {
                // Only include trucks that have refill data
                // Show all trucks (even waiting) so gestionnaire can see+delete them
                
                // Apply filters
                if (truck && !(t.truckName || '').toLowerCase().includes(truck.toLowerCase())) continue;
                if (card && !(t.carteNaftal || '').toLowerCase().includes(card.toLowerCase())) continue;
                if (status && status !== 'all' && t.refillStatus !== status) continue;
                if (station && !(t.refillStationName || '').toLowerCase().includes(station.toLowerCase())) continue;
                
                history.push({
                    declarationId: decl.declarationId,
                    declCreatedAt: decl.createdAt,
                    declStatus: decl.status,
                    truckName: t.truckName,
                    deviceId: t.deviceId,
                    carteNaftal: t.carteNaftal,
                    immatriculation: t.immatriculation,
                    destination: t.destination,
                    currentLocation: t.currentLocation,
                    estimatedDistanceKm: t.estimatedDistanceKm,
                    estimatedFuelNeeded: t.estimatedFuelNeeded,
                    estimatedCostDA: t.estimatedCostDA,
                    approvedAmountDA: t.approvedAmountDA,
                    approvedLiters: t.approvedLiters,
                    actualRefillLiters: t.actualRefillLiters,
                    actualRefillCostDA: t.actualRefillCostDA,
                    fuelBeforeRefill: t.fuelBeforeRefill,
                    fuelAfterRefill: t.fuelAfterRefill,
                    refillDetectedAt: t.refillDetectedAt,
                    refillStationName: t.refillStationName,
                    refillStationLat: t.refillStationLat,
                    refillStationLng: t.refillStationLng,
                    refillStatus: t.refillStatus,
                    deviationPercent: t.deviationPercent,
                    isFlagged: t.isFlagged,
                    flagReason: t.flagReason,
                    notes: t.notes
                });
            }
        }
        
        // Apply skip for pagination
        const skipN = parseInt(skip) || 0;
        const limitN = parseInt(limit) || 100;
        const paged = history.slice(skipN, skipN + limitN);
        
        res.json({ total: history.length, items: paged });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- CSV Export ---
app.get('/api/naftal/export', async (req, res) => {
    try {
        const { from, to, type } = req.query;
        const filter = {};
        
        if (type === 'today') {
            const today = new Date();
            today.setHours(0,0,0,0);
            filter.createdAt = { $gte: today };
        } else if (type === 'week') {
            const week = new Date();
            week.setDate(week.getDate() - 7);
            filter.createdAt = { $gte: week };
        } else {
            filter.status = { $in: ['in_progress', 'completed', 'gestionnaire_validated', 'transport_validated', 'cancelled'] };
            if (from) { filter.createdAt = filter.createdAt || {}; filter.createdAt.$gte = new Date(from); }
            if (to) { filter.createdAt = filter.createdAt || {}; filter.createdAt.$lte = new Date(to); }
        }
        
        const decls = await NaftalDeclaration.find(filter).sort({ createdAt: -1 }).limit(2000).lean();
        
        const rows = [];
        const headers = ['Date','Déclaration ID','Statut Décl.','Camion','Carte Naftal','Immatriculation','Localisation Départ','Destination','Distance (km)','Besoin Estimé (L)','Montant Approuvé (DA)','Litres Réels','Coût Réel (DA)','Écart (%)','Statut Ravitaillement','Station','Heure Ravitaillement'];
        rows.push(headers.join(';'));
        
        for (const decl of decls) {
            for (const t of decl.trucks) {
                rows.push([
                    new Date(decl.createdAt).toLocaleString('fr-DZ'),
                    decl.declarationId,
                    decl.status,
                    (t.truckName || '').replace(/;/g, ','),
                    t.carteNaftal || '',
                    t.immatriculation || '',
                    (t.currentLocation || '').replace(/;/g, ','),
                    (t.destination || '').replace(/;/g, ','),
                    t.estimatedDistanceKm || '',
                    t.estimatedFuelNeeded || '',
                    t.approvedAmountDA || '',
                    t.actualRefillLiters || '',
                    t.actualRefillCostDA || '',
                    t.deviationPercent || '',
                    t.refillStatus || '',
                    (t.refillStationName || '').replace(/;/g, ','),
                    t.refillDetectedAt ? new Date(t.refillDetectedAt).toLocaleString('fr-DZ') : ''
                ].join(';'));
            }
        }
        
        const bom = '\uFEFF'; // UTF-8 BOM for Excel
        const csv = bom + rows.join('\n');
        const filename = `NAFTAL_Export_${new Date().toISOString().slice(0,10)}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(csv);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- Today's Stats ---
app.get('/api/naftal/today-stats', async (req, res) => {
    try {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        const todayDecls = await NaftalDeclaration.find({ createdAt: { $gte: today } }).lean();
        
        let totalPending = 0, totalApproved = 0, totalInProgress = 0, totalCompleted = 0;
        let totalApprovedDA = 0, totalActualDA = 0, totalTrucks = 0;
        
        for (const d of todayDecls) {
            if (d.status === 'transport_validated') totalPending++;
            if (d.status === 'gestionnaire_validated') totalApproved++;
            if (d.status === 'in_progress') totalInProgress++;
            if (d.status === 'completed') totalCompleted++;
            totalTrucks += (d.trucks || []).length;
            totalApprovedDA += (d.trucks || []).reduce((s, t) => s + (t.approvedAmountDA || 0), 0);
            totalActualDA += (d.trucks || []).reduce((s, t) => s + (t.actualRefillCostDA || 0), 0);
        }
        
        res.json({ totalPending, totalApproved, totalInProgress, totalCompleted, totalApprovedDA, totalActualDA, totalTrucks, totalDeclarations: todayDecls.length });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ═══════════════════════════════════════════════════════════════
// ⛽ NAFTAL AUTONOMOUS SERVER-SIDE MONITOR (no browser needed)
// ═══════════════════════════════════════════════════════════════
async function runNaftalMonitor() {
    try {
        const now = new Date();
        const staleThresholdMs = 24 * 60 * 60 * 1000; // 24 hours

        // 1. Check for stale approved declarations (approved but no refill in 24h)
        const activeDecls = await NaftalDeclaration.find({
            status: { $in: ['gestionnaire_validated', 'in_progress'] },
            updatedAt: { $lt: new Date(now - staleThresholdMs) }
        }).lean();

        for (const decl of activeDecls) {
            const waitingTrucks = decl.trucks.filter(t => t.refillStatus === 'waiting');
            if (waitingTrucks.length > 0) {
                console.warn(`[NAFTAL MONITOR] ⚠️ Déclaration ${decl.declarationId} has ${waitingTrucks.length} truck(s) with no refill after 24h`);
                // Mark as potentially expired (could send notification here)
                for (const truck of waitingTrucks) {
                    console.warn(`  → Camion: ${truck.truckName}, Destination: ${truck.destination}, Carte: ${truck.carteNaftal}`);
                }
            }
        }

        // 2. Stats summary log every hour
        const minuteOfHour = now.getMinutes();
        if (minuteOfHour < 10) {
            const totalActive = await NaftalDeclaration.countDocuments({ status: { $in: ['gestionnaire_validated', 'in_progress'] } });
            const totalPending = await NaftalDeclaration.countDocuments({ status: 'transport_validated' });
            const unresolvedFlags = await FlaggedRefill.countDocuments({ resolution: 'pending' });
            console.log(`[NAFTAL MONITOR] 📊 Active: ${totalActive} | Pending approval: ${totalPending} | Unresolved flags: ${unresolvedFlags}`);
        }

    } catch (e) {
        console.error('[NAFTAL MONITOR] Error:', e.message);
    }
    
    // Schedule next run in 10 minutes
    setTimeout(runNaftalMonitor, 10 * 60 * 1000);
}


// --- Signal / Unsignal a declaration (gestionnaire) ---
app.patch('/api/naftal/declarations/:id/signal', async (req, res) => {
    try {
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        decl.isSignaled = !decl.isSignaled;
        if (!decl.modificationLog) decl.modificationLog = [];
        decl.modificationLog.push({ logType: 'signal_toggle', by: 'gestionnaire', detail: decl.isSignaled ? 'Signalé par gestionnaire' : 'Signal retiré' });
        await decl.save();
        res.json({ ok: true, isSignaled: decl.isSignaled });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// --- Transport submits modification request ---
app.post('/api/naftal/declarations/:id/modification-request', async (req, res) => {
    try {
        const { reqType, detail, deviceId, truckName } = req.body;
        if (!reqType || !detail) return res.status(400).json({ error: 'reqType and detail required' });
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        if (!['gestionnaire_validated','in_progress','completed'].includes(decl.status) &&
            !(reqType === 'restore_truck' && decl.status === 'cancelled')) {
            return res.status(400).json({ error: 'Can only request modification on approved/active declarations' });
        }
        decl.modificationRequest = { reqType, detail, requestedAt: new Date(), status: 'pending', deviceId: deviceId || null, truckName: truckName || null };
        if (!decl.modificationLog) decl.modificationLog = [];
        decl.modificationLog.push({ logType: 'mod_request', by: 'transport', detail: '[' + reqType + '] ' + (truckName ? truckName + ': ' : '') + detail });
        await decl.save();
        console.log('[NAFTAL] Modification request on ' + decl.declarationId + ': ' + reqType + (truckName ? ' (' + truckName + ')' : ''));
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// --- Gestionnaire responds to modification request ---
app.post('/api/naftal/declarations/:id/modification-response', async (req, res) => {
    try {
        const { action, note } = req.body;
        if (!['accepted','rejected'].includes(action)) return res.status(400).json({ error: 'action must be accepted or rejected' });
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        if (!decl.modificationRequest || decl.modificationRequest.status !== 'pending') {
            return res.status(400).json({ error: 'No pending modification request' });
        }
        const reqType = decl.modificationRequest.reqType;
        decl.modificationRequest.status = action;
        if (!decl.observations) decl.observations = [];
        if (!decl.modificationLog) decl.modificationLog = [];
        if (note) decl.observations.push({ text: note, by: 'gestionnaire' });
        decl.modificationLog.push({ logType: 'mod_response', by: 'gestionnaire', detail: action.toUpperCase() + ' [' + reqType + ']: ' + (note||'') });
        if (action === 'accepted') {
            if (reqType === 'remove_truck') {
                // Remove only the specific truck from the declaration
                const targetDeviceId = decl.modificationRequest.deviceId;
                const targetTruckName = decl.modificationRequest.truckName;
                const truckEntry = decl.trucks.find(t =>
                    (targetDeviceId && String(t.deviceId) === String(targetDeviceId)) ||
                    (targetTruckName && t.truckName === targetTruckName)
                );
                if (truckEntry) {
                    truckEntry.isRemoved = true;
                    truckEntry.removedAt = new Date();
                    truckEntry.removeReason = decl.modificationRequest.detail || 'Retrait demandé par transport';
                    truckEntry.refillStatus = 'waiting'; // neutral
                }
                // Check if ALL trucks are now removed → cancel declaration
                const remaining = decl.trucks.filter(t => !t.isRemoved);
                if (remaining.length === 0) {
                    decl.status = 'cancelled';
                    decl.cancelledAt = new Date();
                    decl.cancelReason = 'Tous les camions retirés sur demande transport';
                } else {
                    // Re-check if remaining trucks are all done
                    const allDone = remaining.every(t => ['completed','flagged'].includes(t.refillStatus));
                    if (allDone) { decl.status = 'completed'; decl.completedAt = new Date(); }
                    // else keep current status
                }
                console.log('[NAFTAL] Truck removed from ' + decl.declarationId + ': ' + (targetTruckName||targetDeviceId) + ', ' + remaining.length + ' remaining');
            } else if (reqType === 'restore_truck') {
                // Re-activate the specific removed truck
                const targetDeviceId = decl.modificationRequest.deviceId;
                const targetTruckName = decl.modificationRequest.truckName;
                const truckEntry = decl.trucks.find(t =>
                    (targetDeviceId && String(t.deviceId) === String(targetDeviceId)) ||
                    (targetTruckName && t.truckName === targetTruckName)
                );
                if (truckEntry) {
                    truckEntry.isRemoved = false;
                    truckEntry.removedAt = undefined;
                    truckEntry.removeReason = undefined;
                    truckEntry.refillStatus = 'waiting'; // back to waiting
                }
                // If declaration was somehow cancelled due to full removal, reopen it
                if (decl.status === 'cancelled' && decl.cancelReason && decl.cancelReason.includes('retirés')) {
                    decl.status = 'in_progress';
                    decl.cancelledAt = undefined;
                    decl.cancelReason = undefined;
                }
                console.log('[NAFTAL] Truck restored in ' + decl.declarationId + ': ' + (targetTruckName||targetDeviceId));
            } else if (reqType === 'delete') {
                decl.status = 'cancelled';
                decl.cancelledAt = new Date();
                decl.cancelReason = 'Annulé sur demande transport (accepté par gestionnaire)';
            } else if (reqType === 'modify_route') {
                decl.status = 'transport_validated';
                decl.validatedByGestionnaire = undefined;
                decl.trucks.forEach(t => { t.approvedAmountDA = 0; t.approvedLiters = 0; t.refillStatus = 'waiting'; });
            }
        }
        await decl.save();
        console.log('[NAFTAL] Modification ' + action + ' on ' + decl.declarationId + ' (' + reqType + ')');
        res.json({ ok: true, status: decl.status });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// --- Analytics ---
app.get('/api/naftal/analytics', async (req, res) => {
    try {
        const { period } = req.query;
        const days = period === '7d' ? 7 : period === '3m' ? 90 : period === '12m' ? 365 : 30;
        const from = new Date(Date.now() - days * 24 * 3600 * 1000);
        const decls = await NaftalDeclaration.find({ createdAt: { $gte: from } }).lean();
        const byStatus = {}, byTruck = {}, byDest = {}, byDay = {};
        let totalDAApproved = 0, totalDAActual = 0, flaggedCount = 0;
        for (const d of decls) {
            byStatus[d.status] = (byStatus[d.status] || 0) + 1;
            const day = new Date(d.createdAt).toISOString().slice(0,10);
            if (!byDay[day]) byDay[day] = { count: 0, DAapproved: 0, DAactual: 0 };
            byDay[day].count++;
            for (const t of (d.trucks || [])) {
                const da = t.approvedAmountDA || 0;
                totalDAApproved += da;
                totalDAActual += t.actualRefillCostDA || 0;
                byDay[day].DAapproved += da;
                byDay[day].DAactual += t.actualRefillCostDA || 0;
                if (t.isFlagged || t.refillStatus === 'flagged') flaggedCount++;
                if (t.truckName) {
                    if (!byTruck[t.truckName]) byTruck[t.truckName] = { totalDA: 0, count: 0 };
                    byTruck[t.truckName].totalDA += da; byTruck[t.truckName].count++;
                }
                if (t.destination) byDest[t.destination] = (byDest[t.destination] || 0) + 1;
            }
        }
        const topTrucks = Object.entries(byTruck).sort((a,b)=>b[1].totalDA-a[1].totalDA).slice(0,10).map(([name,v])=>({name,...v}));
        const topDest = Object.entries(byDest).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([name,count])=>({name,count}));
        const byDayArr = Object.entries(byDay).sort((a,b)=>a[0].localeCompare(b[0])).map(([date,v])=>({date,...v}));
        const signaled = await NaftalDeclaration.countDocuments({ isSignaled: true, createdAt: { $gte: from } });
        res.json({ byStatus, totalDAApproved, totalDAActual, flaggedCount, signaled, byDay: byDayArr, topTrucks, topDest, totalDecls: decls.length });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// --- Add observation ---
app.post('/api/naftal/declarations/:id/observation', async (req, res) => {
    try {
        const { text, by } = req.body;
        if (!text) return res.status(400).json({ error: 'text required' });
        const decl = await NaftalDeclaration.findOne({ declarationId: req.params.id });
        if (!decl) return res.status(404).json({ error: 'Declaration not found' });
        if (!decl.observations) decl.observations = [];
        decl.observations.push({ text, by: by || 'gestionnaire' });
        await decl.save();
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── STARTUP BANNER ──
console.log('\n╔════════════════════════════════════════════════╗');
console.log('║  🚛  Fleet Analytics Engine v2.0               ║');
console.log('║  📍  dedsite.online                             ║');
console.log('║  👨‍💻  Dev: Chikhaoui Abderrahime                 ║');
console.log('║  📊  Zone Mission Control + Power BI API        ║');
console.log('╚════════════════════════════════════════════════╝\n');
// Drop ALL MongoDB TTL indexes across the ENTIRE database so Atlas NEVER auto-deletes any history again
async function dropLegacyTtlIndexes() {
  try {
    const db = mongoose.connection.db;
    if (db) {
      const cols = await db.listCollections().toArray();
      for (const c of cols) {
        try {
          const col = db.collection(c.name);
          const indexes = await col.indexes();
          for (const idx of indexes) {
            if (idx && idx.expireAfterSeconds !== undefined) {
              await col.dropIndex(idx.name);
              console.log(`🛡️ [Retention] Dropped TTL index ${c.name}.${idx.name} (was ${idx.expireAfterSeconds}s)`);
            }
          }
        } catch (ce) {
          console.warn(`⚠️ [Retention] Index scan warning on ${c.name}:`, ce.message);
        }
      }
    }
  } catch (e) {
    console.warn('⚠️ [Retention] DB-wide TTL scan warning:', e.message);
  }
  // Ensure normal (non-TTL) descending date indexes exist for fast queries
  for (const t of [
    { model: Refuel, field: 'timestamp' },
    { model: Maintenance, field: 'date' },
    { model: Decouchage, field: 'snapshotTime' }
  ]) {
    try { await t.model.collection.createIndex({ [t.field]: -1 }); } catch (_) {}
  }
}

async function recoverMissingHistoryFromLocalBackup() {
  try {
    const fs = require('fs');
    const path = require('path');
    const candidates = [
      path.join(__dirname, 'backups', 'recovery_history_2026-05_to_2026-10.json'),
      path.join(__dirname, 'backups', 'backup_2026-10-17.json')
    ];
    for (const seedPath of candidates) {
      if (!fs.existsSync(seedPath)) continue;
      const raw = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
      const inserted = await mergeHistoryDocumentsNonDestructive(raw);
      const total = Object.values(inserted).reduce((a, b) => a + b, 0);
      if (total > 0) {
        console.log(`📦 [Retention] Auto-recovered missing history from ${path.basename(seedPath)}:`, inserted);
      } else {
        console.log(`📦 [Retention] Archive ${path.basename(seedPath)} already synced (0 missing docs).`);
      }
    }
  } catch (e) {
    console.warn('⚠️ [Retention] Backup merge skipped:', e.message);
  }
}

// ═══ AUTO-SYNC VIDANGE OVERRIDES — runs after startup recovery + every 24h ═══
// Bidirectional: updates from all real /vidange/i docs AND removes any stale/orphan "Réf. Vidange" entries
async function autoSyncVidangeOverrides() {
  try {
    const summary = await reconcileAllVidangeOverrides(true);
    if (summary.updated > 0 || summary.removedOrphans > 0) {
      console.log(`[AutoSync] Vidange overrides reconciled: ${summary.total} actifs, ${summary.updated} mis à jour, ${summary.removedOrphans} orphelins supprimés`);
    } else {
      console.log(`[AutoSync] Vidange overrides: all ${summary.total} up to date`);
    }
  } catch(e) { console.error('[AutoSync] Error:', e.message); }
}

function startBackgroundJobs() {
  if (global.__fleetBackgroundJobsStarted) return;
  global.__fleetBackgroundJobsStarted = true;
  startFailsafeBarrierJob();
  startFixerJob();
  startLocalBurstScan();
  setInterval(autoSyncVidangeOverrides, 24 * 60 * 60 * 1000);
}

function startServer() {
  if (!DB_URI) {
    console.error("❌ FATAL: Missing DB_URI");
    app.listen(PORT, () => console.log(`🚀 Server running (No DB Mode) on port ${PORT}`));
    return;
  }

  startBackgroundJobs();

  mongoose.connect(DB_URI, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    maxPoolSize: 5
  })
    .then(async () => {
      DB_STATS.connected = true;
      console.log("✅ MongoDB Connected! Starting App...");

      // Immediately strip legacy 90d TTL indexes BEFORE restoring or writing history
      await dropLegacyTtlIndexes();

      // ── CRITICAL: Restore init state from DB before bot starts ──
      // Without this, live-bot is gated (INIT_STATE.initialized = false)
      // even after a successful previous initialization, on every restart.
      await loadInitState();
      await loadSettings();

      app.listen(PORT, () => console.log(`🚀 Fleet Analytics Engine running on port ${PORT}`));
      // Pre-warm live GPS trucks cache immediately so first visitor gets <50ms load!
      refreshTrucksFromGps().catch(() => {});
      // Run non-destructive recovery first, THEN strictly reconcile vidangeOverrides (zero race & zero orphans)
      setTimeout(async () => {
        await recoverMissingHistoryFromLocalBackup();
        await autoSyncVidangeOverrides();
      }, 2000);
      runFleetBot();
      // 🔄 Keep Render Free container awake 24/7 so runFleetBot & emailAlerts never sleep
      const selfPingUrl = process.env.RENDER_EXTERNAL_URL || (process.env.RENDER ? 'https://dedgps.site' : '');
      if (selfPingUrl) {
        setInterval(() => {
          fetch(`${selfPingUrl.replace(/\/$/, '')}/health`).catch(() => {});
        }, 10 * 60 * 1000);
      }
      // 🛡️ Self-healing: on every server start, scan last 3 days and recover any missed refuel data
      setTimeout(() => runStartupBackfill(3).catch(e => console.error('Startup backfill error:', e.message)), 30000);
      // ⛽ NAFTAL autonomous monitoring (runs every 10 min, no browser needed)
      setTimeout(runNaftalMonitor, 60000); // first run 1min after boot
      // ⏰ Midnight validator + auto-backup scheduler
      setTimeout(() => {
        try {
          scheduleMidnightValidator();
          console.log('[MidnightScheduler] ✅ Midnight validator + auto-backup scheduled');
        } catch(e) {
          console.error('[MidnightScheduler] ❌ FAILED:', e.message, e.stack);
        }
      }, 15000);
      // 📦 Run immediate backup on startup (in case midnight was missed)
      setTimeout(async () => {
        try { await runDailyBackup(); } catch(e) { console.error('[StartupBackup]', e.message); }
      }, 20000);
    })
    .catch(err => {
      console.error("❌ Mongo Connection Failed:", err.message);
      // Still start the server so health endpoint is reachable
      app.listen(PORT, () => console.log(`🚀 Server running (DB FAILED) on port ${PORT}`));
    });
}





// ============================================================
// 🗺️ ZONE SUMMARY — enriched zones with client data + live truck counts
// ============================================================
app.get('/api/zone-summary', checkAccess, async (req, res) => {
  try {
    const settings = SYSTEM_SETTINGS;
    const locs     = settings.customLocations || [];
    const clients  = settings.clients || [];
    // Get latest GPS positions
    const trucks = await DeviceState.find({}).lean();

    const summary = locs.map(loc => {
      // Resolve client + finalClient
      let clientName = '', finalClientName = '', clientColor = '';
      if (loc.clientId && clients.length) {
        const cl = clients.find(c => c.id === loc.clientId);
        if (cl) {
          clientName = cl.name;
          clientColor = cl.color || '';
          if (loc.finalClientId && cl.finalClients) {
            const fc = cl.finalClients.find(f => f.id === loc.finalClientId);
            if (fc) { finalClientName = fc.name; if (fc.color) clientColor = fc.color; }
          }
        }
      }
      // Count trucks currently inside zone
      const R = 6371000;
      const liveTrucks = trucks.filter(t => {
        if (!t.lat || !t.lng) return false;
        const dLat = (t.lat - loc.lat) * Math.PI / 180;
        const dLng = (t.lng - loc.lng) * Math.PI / 180;
        const a = Math.sin(dLat/2)**2 + Math.cos(loc.lat*Math.PI/180) * Math.cos(t.lat*Math.PI/180) * Math.sin(dLng/2)**2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)) <= (loc.radius || 500);
      }).map(t => t.truckName || t.deviceId);

      return {
        id:               loc.id || '',
        name:             loc.name,
        wilaya:           loc.wilaya || '',
        type:             loc.type || 'other',
        lat:              loc.lat,
        lng:              loc.lng,
        radius:           loc.radius || 500,
        color:            loc.color || '',
        icon:             loc.icon || '',
        iconEmoji:        loc.iconEmoji || '',
        opacity:          loc.opacity || 0.15,
        tags:             (loc.tags || []).join(', '),
        description:      loc.description || '',
        speedLimitKmh:    loc.speedLimitKmh || 0,
        minDwellMinutes:  loc.minDwellMinutes || 0,
        alertOnEntry:     loc.alertOnEntry || false,
        alertOnExit:      loc.alertOnExit || false,
        clientId:         loc.clientId || '',
        clientName,
        finalClientId:    loc.finalClientId || '',
        finalClientName,
        resolvedColor:    loc.color || clientColor || '',
        liveTruckCount:   liveTrucks.length,
        liveTrucks:       liveTrucks.join(', '),
        _source: 'dedsite.online', _dev: 'Chikhaoui'
      };
    });
    res.json(summary);
  } catch(e) { res.status(500).json({ error: e.message });

} 
});

if (require.main === module) {
  startServer();
}

module.exports = {
  app,
  models: {
    Truck,
    Driver,
    Trailer,
    Maintenance,
    FleetAssignmentHistory,
    VehicleReference,
    Refuel,
    RepairOrder,
    Decouchage,
    Settings,
    AccessCode,
    TransportReportEntry,
    ZoneEvent,
    AtelierBon: mongoose.models.AtelierBon
  },
  SYSTEM_SETTINGS,
  reconcileVidangeOverrideForDevice,
  startServer
};
