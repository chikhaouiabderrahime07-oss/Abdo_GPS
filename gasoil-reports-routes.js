'use strict';
/**
 * gasoil-reports-routes.js — Enhanced Gasoil Detection, Manual CRUD,
 * Fuel Drain/Theft GPS Scanner, Analytics & Multi-Sheet ExcelJS Report.
 */
const ExcelJS = require('exceljs');
const { detectDrainsV4, analyzeFuelSeriesV4 } = require('./refuel-detector');

function registerRoutes(app, deps) {
  const {
    checkAccess, Refuel, Truck, getSettings, getTruckConfig,
    resolveLocationName, calculateDistance, fetchGpsHistoryWindow,
    parseGpsDateTimeFlexible, normalizeFuelLitersFromRaw
  } = deps;

  function isInternalLocation(lat, lng) {
    const locs = (getSettings && getSettings().customLocations) || [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return { internal: false, name: '' };
    for (const loc of locs) {
      const d = calculateDistance(lat, lng, loc.lat, loc.lng);
      if (d <= (loc.radius || 500)) {
        return { internal: true, name: loc.name || 'Site Interne', type: loc.type || 'other' };
      }
    }
    return { internal: false, name: '' };
  }

  // POST /api/refuels/manual — Add manual refuel record
  app.post('/api/refuels/manual', checkAccess, async (req, res) => {
    try {
      const { deviceId, truckName, addedLiters, oldLevel, newLevel, timestamp, locationName, lat, lng, note, pricePerLiter } = req.body || {};
      const liters = Math.round(parseFloat(addedLiters) || 0);
      if (!deviceId && !truckName) return res.status(400).json({ error: 'Camion requis.' });
      if (liters <= 0) return res.status(400).json({ error: 'Quantité (litres) invalide.' });

      let resolvedName = truckName || String(deviceId);
      if (deviceId && (!truckName || truckName === String(deviceId))) {
        const dbT = await Truck.findOne({ deviceId: String(deviceId) }).lean();
        if (dbT && dbT.truckName) resolvedName = dbT.truckName;
      }

      const oldL = Math.max(0, Math.round(parseFloat(oldLevel) || 0));
      const newL = Math.round(parseFloat(newLevel) || (oldL + liters));
      const ts = timestamp ? new Date(timestamp) : new Date();
      const doc = await Refuel.create({
        deviceId: String(deviceId || resolvedName),
        truckName: resolvedName,
        addedLiters: liters,
        oldLevel: oldL,
        newLevel: newL,
        lat: Number.isFinite(parseFloat(lat)) ? parseFloat(lat) : 0,
        lng: Number.isFinite(parseFloat(lng)) ? parseFloat(lng) : 0,
        locationName: String(locationName || 'Saisie Manuelle').trim(),
        timestamp: isNaN(ts.getTime()) ? new Date() : ts,
        source: 'manual',
        isAuto: false,
        verified: true,
        verifiedAt: new Date(),
        meta: {
          confidence: 1,
          qualityGrade: 'high',
          note: String(note || '').trim(),
          pricePerLiter: Number.isFinite(parseFloat(pricePerLiter)) ? parseFloat(pricePerLiter) : undefined
        }
      });
      res.json({ success: true, id: doc._id, refuel: doc });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // PUT /api/refuels/:id — Edit an existing refuel record
  app.put('/api/refuels/:id', checkAccess, async (req, res) => {
    try {
      const doc = await Refuel.findById(req.params.id);
      if (!doc) return res.status(404).json({ error: 'Remplissage introuvable.' });
      const { addedLiters, oldLevel, newLevel, timestamp, locationName, verified, note } = req.body || {};
      if (addedLiters !== undefined) doc.addedLiters = Math.max(1, Math.round(parseFloat(addedLiters) || doc.addedLiters));
      if (oldLevel !== undefined) doc.oldLevel = Math.max(0, Math.round(parseFloat(oldLevel) || 0));
      if (newLevel !== undefined) doc.newLevel = Math.max(0, Math.round(parseFloat(newLevel) || 0));
      if (timestamp) {
        const dt = new Date(timestamp);
        if (!isNaN(dt.getTime())) doc.timestamp = dt;
      }
      if (locationName !== undefined) doc.set('locationName', String(locationName));
      if (verified !== undefined) {
        doc.set('verified', !!verified);
        doc.set('verifiedAt', new Date());
      }
      if (note !== undefined) {
        const prevMeta = (doc.meta && typeof doc.meta === 'object') ? doc.meta : {};
        doc.set('meta', { ...prevMeta, note: String(note) });
      }
      await doc.save();
      res.json({ success: true, refuel: doc });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // DELETE /api/refuels/:id — Delete a refuel entry
  app.delete('/api/refuels/:id', checkAccess, async (req, res) => {
    try {
      const del = await Refuel.findByIdAndDelete(req.params.id);
      if (!del) return res.status(404).json({ error: 'Remplissage introuvable.' });
      res.json({ success: true, deletedId: req.params.id });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // GET /api/refuels/analytics — Aggregated gasoil intelligence
  app.get('/api/refuels/analytics', checkAccess, async (req, res) => {
    try {
      const { start, end, deviceId } = req.query || {};
      const query = {};
      const startMs = start ? parseGpsDateTimeFlexible(String(start)) : (Date.now() - 30 * 86400000);
      const endMs = end ? parseGpsDateTimeFlexible(String(end)) : Date.now();
      query.timestamp = { $gte: new Date(startMs), $lte: new Date(endMs) };
      if (deviceId) query.deviceId = String(deviceId);

      const docs = await Refuel.find(query).sort({ timestamp: -1 }).limit(30000).lean();
      const s = getSettings ? (getSettings() || {}) : {};
      const intPrice = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
      const extPrice = Number(s.naftalPricePerLiter || s.defaultNaftalPrice || 31);

      const byTruckMap = new Map();
      const dailyMap = new Map();
      const byLocationMap = new Map();
      const anomalies = [];

      let totalVolume = 0, totalCost = 0, internalVol = 0, externalVol = 0;
      let internalCount = 0, externalCount = 0, verifiedCount = 0, confSum = 0, confN = 0;

      for (const r of docs) {
        const liters = Math.round(parseFloat(r.addedLiters) || 0);
        if (liters <= 0) continue;
        const lat = parseFloat(r.lat) || 0;
        const lng = parseFloat(r.lng) || 0;
        const locCheck = isInternalLocation(lat, lng);
        const isInt = locCheck.internal;
        const locName = locCheck.name || r.locationName || (lat ? resolveLocationName(lat, lng) : 'Inconnu');
        const cost = Math.round(liters * (isInt ? intPrice : extPrice));
        const conf = Number.isFinite(parseFloat(r.meta && r.meta.confidence)) ? parseFloat(r.meta.confidence) : 0.85;
        const isManual = r.source === 'manual' || r.isAuto === false;

        totalVolume += liters;
        totalCost += cost;
        if (isInt) { internalVol += liters; internalCount += 1; } else { externalVol += liters; externalCount += 1; }
        if (r.verified || isManual) verifiedCount += 1;
        confSum += conf; confN += 1;

        const tKey = String(r.deviceId || r.truckName || 'unknown');
        if (!byTruckMap.has(tKey)) {
          byTruckMap.set(tKey, {
            deviceId: tKey, truckName: r.truckName || tKey,
            count: 0, totalLiters: 0, totalCost: 0, internalLiters: 0, externalLiters: 0,
            maxFill: 0, lowConfCount: 0, lastRefuelAt: r.timestamp
          });
        }
        const tb = byTruckMap.get(tKey);
        tb.count += 1;
        tb.totalLiters += liters;
        tb.totalCost += cost;
        if (isInt) tb.internalLiters += liters; else tb.externalLiters += liters;
        if (liters > tb.maxFill) tb.maxFill = liters;
        if (conf < 0.72 && !r.verified && !isManual) tb.lowConfCount += 1;

        const dayKey = r.timestamp ? new Date(r.timestamp).toISOString().slice(0, 10) : 'unknown';
        if (!dailyMap.has(dayKey)) dailyMap.set(dayKey, { date: dayKey, liters: 0, cost: 0, count: 0, internalLiters: 0, externalLiters: 0 });
        const db = dailyMap.get(dayKey);
        db.liters += liters; db.cost += cost; db.count += 1;
        if (isInt) db.internalLiters += liters; else db.externalLiters += liters;

        if (!byLocationMap.has(locName)) byLocationMap.set(locName, { location: locName, isInternal: isInt, count: 0, liters: 0, cost: 0 });
        const lb = byLocationMap.get(locName);
        lb.count += 1; lb.liters += liters; lb.cost += cost;

        const truckCfg = getTruckConfig ? getTruckConfig(tKey) : {};
        const cap = Number(truckCfg.fuelTankCapacity || 600);
        if ((conf < 0.72 && !r.verified && !isManual) || liters > cap * 1.08) {
          anomalies.push({
            id: r._id,
            truckName: r.truckName,
            deviceId: tKey,
            timestamp: r.timestamp,
            addedLiters: liters,
            confidence: Math.round(conf * 100),
            location: locName,
            reason: liters > cap * 1.08 ? `Dépasse capacité réservoir (${cap}L)` : 'Confiance capteur < 72%'
          });
        }
      }

      const byTruck = Array.from(byTruckMap.values())
        .map((t) => ({ ...t, avgFill: t.count ? Math.round(t.totalLiters / t.count) : 0 }))
        .sort((a, b) => b.totalLiters - a.totalLiters);
      const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      const byLocation = Array.from(byLocationMap.values()).sort((a, b) => b.liters - a.liters).slice(0, 20);

      res.json({
        success: true,
        summary: {
          totalRefuels: docs.length,
          totalVolume,
          totalCost,
          internalVolume: internalVol,
          externalVolume: externalVol,
          internalCount,
          externalCount,
          avgPerRefuel: docs.length ? Math.round(totalVolume / docs.length) : 0,
          avgConfidence: confN ? Math.round((confSum / confN) * 100) : 100,
          verifiedCount,
          unverifiedCount: Math.max(0, docs.length - verifiedCount),
          anomalyCount: anomalies.length,
          intPrice,
          extPrice
        },
        byTruck,
        daily,
        byLocation,
        anomalies: anomalies.slice(0, 100)
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/refuels/drains-scan — GPS Fuel Drain / Theft Scanner
  app.post('/api/refuels/drains-scan', checkAccess, async (req, res) => {
    try {
      const { deviceIds, start, end, minDrainLiters } = req.body || {};
      const startMs = start ? parseGpsDateTimeFlexible(String(start)) : (Date.now() - 7 * 86400000);
      const endMs = end ? parseGpsDateTimeFlexible(String(end)) : Date.now();
      const minDrain = Math.max(20, parseFloat(minDrainLiters) || 40);

      let targetTrucks = [];
      if (Array.isArray(deviceIds) && deviceIds.length) {
        const dbList = await Truck.find({ deviceId: { $in: deviceIds.map(String) } }, 'deviceId truckName').lean();
        const map = new Map(dbList.map((t) => [String(t.deviceId), t.truckName || String(t.deviceId)]));
        targetTrucks = deviceIds.slice(0, 30).map((id) => ({ deviceId: String(id), truckName: map.get(String(id)) || String(id) }));
      } else {
        targetTrucks = await Truck.find({ deviceId: { $nin: [null, '', 'undefined'] } }, 'deviceId truckName').limit(25).lean();
      }

      const findings = [];
      let scanned = 0;
      for (const t of targetTrucks) {
        try {
          const raw = await fetchGpsHistoryWindow(String(t.deviceId), startMs, endMs, 2);
          scanned += 1;
          const cfg = getTruckConfig ? getTruckConfig(String(t.deviceId)) : {};
          const pts = (Array.isArray(raw) ? raw : []).map((m) => {
            const tm = parseGpsDateTimeFlexible(m.dt_tracker || m.dt_server || m.time || m.timestamp);
            const fuel = typeof normalizeFuelLitersFromRaw === 'function'
              ? normalizeFuelLitersFromRaw(m, cfg)
              : parseFloat(m.fuel || m.fuelLiters || (m.params && m.params.io87) || NaN);
            return {
              time: tm,
              liters: fuel,
              speed: parseFloat(m.speed) || 0,
              ign: parseInt((m.params && (m.params.io239 ?? m.params.ignition)) || m.ign || 0, 10) || 0,
              lat: parseFloat(m.lat),
              lng: parseFloat(m.lng)
            };
          }).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.liters));

          const analysis = analyzeFuelSeriesV4(pts, { minDrainLiters: minDrain, maxRealisticRefillLiters: (cfg.fuelTankCapacity || 600) + 120 });
          analysis.drains.forEach((d) => {
            findings.push({
              deviceId: String(t.deviceId),
              truckName: t.truckName || String(t.deviceId),
              ...d,
              location: resolveLocationName ? resolveLocationName(d.lat, d.lng) : ''
            });
          });
        } catch (_) {}
      }

      findings.sort((a, b) => b.drainedLiters - a.drainedLiters);
      res.json({ success: true, scannedTrucks: scanned, drainCount: findings.length, drains: findings });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/refuels/export-excel — Multi-sheet professional ExcelJS report
  app.post('/api/refuels/export-excel', checkAccess, async (req, res) => {
    try {
      const { start, end, deviceId, truckSearch } = req.body || {};
      const query = {};
      if (start || end) {
        query.timestamp = {};
        if (start) query.timestamp.$gte = new Date(parseGpsDateTimeFlexible(String(start)));
        if (end) query.timestamp.$lte = new Date(parseGpsDateTimeFlexible(String(end)));
      }
      if (deviceId) query.deviceId = String(deviceId);
      if (truckSearch) query.truckName = new RegExp(String(truckSearch).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

      const docs = await Refuel.find(query).sort({ timestamp: -1 }).limit(25000).lean();
      const s = getSettings ? (getSettings() || {}) : {};
      const intPrice = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
      const extPrice = Number(s.naftalPricePerLiter || s.defaultNaftalPrice || 31);

      const wb = new ExcelJS.Workbook();
      wb.creator = 'Douroub FleetOS';
      wb.created = new Date();

      const styleHeader = (row, color = 'FF0F172A') => {
        row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
        row.alignment = { vertical: 'middle', horizontal: 'center' };
        row.height = 24;
      };

      // Sheet 1: Détail Remplissages
      const wsDet = wb.addWorksheet('Remplissages Détaillés');
      wsDet.columns = [
        { header: 'Date & Heure', key: 'date', width: 20 },
        { header: 'Camion', key: 'truck', width: 16 },
        { header: 'Ajouté (L)', key: 'added', width: 13 },
        { header: 'Avant (L)', key: 'oldL', width: 12 },
        { header: 'Après (L)', key: 'newL', width: 12 },
        { header: 'Type Lieu', key: 'type', width: 15 },
        { header: 'Lieu / Station', key: 'loc', width: 32 },
        { header: 'Coût Est. (DA)', key: 'cost', width: 15 },
        { header: 'Source', key: 'source', width: 18 },
        { header: 'Confiance (%)', key: 'conf', width: 14 },
        { header: 'Vérifié', key: 'ver', width: 12 }
      ];
      styleHeader(wsDet.getRow(1), 'FF0284C7');

      const truckAgg = new Map();
      const anomRows = [];
      let totVol = 0, totCost = 0, intVol = 0, extVol = 0;

      docs.forEach((r) => {
        const liters = Math.round(parseFloat(r.addedLiters) || 0);
        if (liters <= 0) return;
        const lat = parseFloat(r.lat) || 0;
        const lng = parseFloat(r.lng) || 0;
        const locCheck = isInternalLocation(lat, lng);
        const isInt = locCheck.internal;
        const locName = locCheck.name || r.locationName || (lat ? resolveLocationName(lat, lng) : 'Inconnu');
        const cost = Math.round(liters * (isInt ? intPrice : extPrice));
        const confPct = Math.round((Number.isFinite(parseFloat(r.meta && r.meta.confidence)) ? parseFloat(r.meta.confidence) : 0.85) * 100);
        totVol += liters; totCost += cost;
        if (isInt) intVol += liters; else extVol += liters;

        const row = {
          date: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
          truck: r.truckName || r.deviceId,
          added: liters,
          oldL: Math.round(r.oldLevel || 0),
          newL: Math.round(r.newLevel || 0),
          type: isInt ? 'Site Interne' : 'Station Externe',
          loc: locName,
          cost,
          source: r.source || (r.isAuto === false ? 'manual' : 'auto'),
          conf: confPct,
          ver: (r.verified || r.source === 'manual') ? 'OUI' : 'À vérifier'
        };
        wsDet.addRow(row);

        const k = row.truck;
        if (!truckAgg.has(k)) truckAgg.set(k, { truck: k, count: 0, vol: 0, intVol: 0, extVol: 0, cost: 0 });
        const a = truckAgg.get(k);
        a.count += 1; a.vol += liters; a.cost += cost;
        if (isInt) a.intVol += liters; else a.extVol += liters;

        if (confPct < 72 && !r.verified && r.source !== 'manual') anomRows.push(row);
      });

      // Sheet 2: Synthèse par Camion
      const wsTr = wb.addWorksheet('Bilan par Camion');
      wsTr.columns = [
        { header: 'Camion', key: 'truck', width: 18 },
        { header: 'Nb Pleins', key: 'count', width: 12 },
        { header: 'Volume Total (L)', key: 'vol', width: 18 },
        { header: 'Moy / Plein (L)', key: 'avg', width: 16 },
        { header: 'Site Interne (L)', key: 'intVol', width: 16 },
        { header: 'Station Externe (L)', key: 'extVol', width: 18 },
        { header: 'Coût Estimé (DA)', key: 'cost', width: 18 }
      ];
      styleHeader(wsTr.getRow(1), 'FF0F766E');
      Array.from(truckAgg.values()).sort((a, b) => b.vol - a.vol).forEach((t) => {
        wsTr.addRow({ ...t, avg: t.count ? Math.round(t.vol / t.count) : 0 });
      });

      // Sheet 3: Synthèse Exécutive
      const wsSum = wb.addWorksheet('Synthèse Globale');
      wsSum.columns = [{ header: 'Indicateur', key: 'k', width: 32 }, { header: 'Valeur', key: 'v', width: 24 }];
      styleHeader(wsSum.getRow(1), 'FF1E293B');
      wsSum.addRows([
        { k: 'Période analysée', v: `${start || 'Début'} → ${end || 'Aujourd\'hui'}` },
        { k: 'Nombre total de remplissages', v: docs.length },
        { k: 'Volume Total Gasoil (L)', v: totVol },
        { k: 'Volume Site Interne (L)', v: intVol },
        { k: 'Volume Station Externe / Naftal (L)', v: extVol },
        { k: 'Coût Total Estimé (DA)', v: totCost },
        { k: 'Anomalies / Confiance < 72%', v: anomRows.length }
      ]);

      // Sheet 4: Anomalies
      if (anomRows.length) {
        const wsAn = wb.addWorksheet('À Vérifier (Anomalies)');
        wsAn.columns = wsDet.columns;
        styleHeader(wsAn.getRow(1), 'FFD97706');
        anomRows.forEach((r) => wsAn.addRow(r));
      }

      const buf = await wb.xlsx.writeBuffer();
      const fname = `Rapport_Gasoil_Pro_${new Date().toISOString().slice(0, 10)}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.send(Buffer.from(buf));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

module.exports = { registerRoutes };
