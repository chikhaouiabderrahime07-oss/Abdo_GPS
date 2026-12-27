'use strict';
/**
 * vidange-smart-routes.js — Reworked 3-Layer Vidange GPS Deep Scanner,
 * Missed/Offline GPS Truck Auditor, Batch Manual Declaration, Manual Odometer
 * Correction & Multi-Sheet ExcelJS Vidange Export.
 */
const ExcelJS = require('exceljs');

function registerRoutes(app, deps) {
  const {
    checkAccess, Truck, Maintenance, ZoneEvent,
    getSettings, getTruckConfig, calculateVidangeStatus, calculateDistance,
    reconcileVidangeOverrideForDevice, fetchGpsHistoryWindow,
    parseGpsDateTimeFlexible, getLiveTrucksSnapshot
  } = deps;

  function resolveOdo(live, dbDoc) {
    const manualOdo = Number(dbDoc && dbDoc.manualOdometer) || 0;
    const manualAt = dbDoc && dbDoc.manualOdometerAt ? new Date(dbDoc.manualOdometerAt).getTime() : 0;
    let gpsOdo = 0;
    if (live) {
      const m = `${live.model || ''} ${live.name || ''}`.toUpperCase();
      if ((m.includes('HOWO') || !(live.params && live.params.io192)) && live.odometer) {
        gpsOdo = Math.round(parseFloat(live.odometer) || 0);
      } else if (live.params && live.params.io192) {
        gpsOdo = Math.round((parseInt(live.params.io192, 10) || 0) / 1000);
      } else if (live.odometer) {
        gpsOdo = Math.round(parseFloat(live.odometer) || 0);
      }
    }
    if (!gpsOdo && dbDoc) {
      gpsOdo = Math.round(parseFloat(dbDoc.odometer) || 0);
    }
    // Prefer manual odometer if GPS odo is 0 or manual entry is newer and higher
    if (manualOdo > 0 && (gpsOdo === 0 || (manualAt > 0 && manualOdo > gpsOdo))) {
      return { odo: Math.round(manualOdo), source: 'manual', gpsOdo };
    }
    return { odo: gpsOdo, source: gpsOdo > 0 ? 'gps' : 'none', gpsOdo };
  }

  function buildRuleCfg(tid) {
    const s = (getSettings && getSettings()) || {};
    const ruleCfg = (getTruckConfig && getTruckConfig(tid)) || {};
    const truckCfg = (s.truckConfigs && s.truckConfigs[tid]) || {};
    return {
      vidangeStartKm: truckCfg.vidangeStartKm ?? ruleCfg.vidangeStartKm ?? s.vidangeStartKm ?? 5000,
      vidangeRotationKm: truckCfg.vidangeRotationKm ?? ruleCfg.vidangeRotationKm ?? s.vidangeRotationKm ?? 25000,
      vidangeAlertKm: truckCfg.vidangeAlertKm ?? ruleCfg.vidangeAlertKm ?? s.vidangeAlertKm ?? 500,
      vidangeMilestones: truckCfg.vidangeMilestones ?? ruleCfg.vidangeMilestones ?? s.vidangeMilestones
    };
  }

  // Scan raw GPS track for stationary stops inside or near maintenance zones (expanded grace radius)
  function detectStopsNearMaintZones(rawMessages, maintZones, graceMeters, minStayMin) {
    if (!Array.isArray(rawMessages) || !rawMessages.length || !maintZones.length) return [];
    const pts = rawMessages.map((m) => ({
      time: parseGpsDateTimeFlexible(m.dt_tracker || m.dt_server || m.time || m.timestamp),
      lat: parseFloat(m.lat),
      lng: parseFloat(m.lng),
      speed: parseFloat(m.speed) || 0,
      odo: Math.round(parseFloat(m.odometer) || ((m.params && m.params.io192) ? parseInt(m.params.io192, 10) / 1000 : 0) || 0)
    })).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .sort((a, b) => a.time - b.time);

    const visits = [];
    let active = null;
    const minMs = Math.max(10, minStayMin) * 60000;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let matchedZone = null;
      let matchedDist = Infinity;
      for (const z of maintZones) {
        const d = calculateDistance(p.lat, p.lng, z.lat, z.lng);
        const effRad = (z.radius || 500) + graceMeters;
        if (d <= effRad && d < matchedDist) {
          matchedDist = d;
          matchedZone = z;
        }
      }

      if (matchedZone) {
        if (!active || active.zoneName !== matchedZone.name) {
          if (active && (active.exitTime - active.entryTime) >= minMs) visits.push(active);
          active = {
            zoneName: matchedZone.name,
            entryTime: p.time,
            exitTime: p.time,
            minDistM: Math.round(matchedDist),
            withinStrictRadius: matchedDist <= (matchedZone.radius || 500),
            odo: p.odo || 0,
            source: matchedDist <= (matchedZone.radius || 500) ? 'gps-deep-track' : 'gps-grace-radius'
          };
        } else {
          active.exitTime = p.time;
          if (matchedDist < active.minDistM) active.minDistM = Math.round(matchedDist);
          if (p.odo > active.odo) active.odo = p.odo;
        }
      } else if (active) {
        // Tolerate brief 8-minute GPS drift outside radius
        if (p.time - active.exitTime > 8 * 60000) {
          if ((active.exitTime - active.entryTime) >= minMs) visits.push(active);
          active = null;
        }
      }
    }
    if (active && (active.exitTime - active.entryTime) >= minMs) visits.push(active);
    return visits.map((v) => ({
      ...v,
      durationMinutes: Math.max(1, Math.round((v.exitTime - v.entryTime) / 60000))
    }));
  }

  // POST /api/vidange/deep-scan — 3-Layer Intelligent GPS Vidange & Missed-Truck Audit
  app.post('/api/vidange/deep-scan', checkAccess, async (req, res) => {
    try {
      const {
        from, to, filter = 'all',
        deepGpsScan = true,
        graceRadiusMeters = 350,
        minStayMinutes = 25,
        autoCreate = false,
        maxDeepTrucks = 25
      } = req.body || {};

      const now = Date.now();
      const startMs = from ? new Date(from + 'T00:00:00.000Z').getTime() : (now - 30 * 86400000);
      const endMs = to ? new Date(to + 'T23:59:59.999Z').getTime() : now;
      const graceM = Math.max(0, Math.min(2000, Number(graceRadiusMeters) || 0));
      const minStay = Math.max(10, Math.min(240, Number(minStayMinutes) || 25));

      const s = (getSettings && getSettings()) || {};
      const maintZones = (s.customLocations || []).filter((l) => l.type === 'maintenance');
      const maintNames = maintZones.map((z) => z.name);

      // Build unified fleet list from BOTH live GPS + MongoDB Trucks (so missed GPS trucks are NEVER invisible!)
      const dbTrucks = await Truck.find({ deviceId: { $nin: [null, '', 'undefined', 'null'] } }).lean();
      const liveArr = (typeof getLiveTrucksSnapshot === 'function') ? (await getLiveTrucksSnapshot()) : [];
      const liveMap = new Map();
      (Array.isArray(liveArr) ? liveArr : []).forEach((t) => {
        const id = String(t.imei || t.id || t.deviceId || '');
        if (id) liveMap.set(id, t);
      });
      const dbMap = new Map();
      dbTrucks.forEach((d) => { if (d.deviceId) dbMap.set(String(d.deviceId), d); });

      const allIds = Array.from(new Set([...liveMap.keys(), ...dbMap.keys()]));

      // Existing Maintenance + ZoneEvent records
      const [zoneVisits, existingMaint, allVidanges] = await Promise.all([
        ZoneEvent.find({
          $or: [{ zoneType: 'maintenance' }, { zoneName: { $in: maintNames } }],
          entryTime: { $gte: startMs, $lte: endMs }
        }).sort({ entryTime: -1 }).lean(),
        Maintenance.find({
          date: { $gte: new Date(startMs - 48 * 3600000), $lte: new Date(endMs + 48 * 3600000) },
          status: { $nin: ['annule', 'annulé', 'cancelled'] }
        }).sort({ date: -1 }).lean(),
        Maintenance.find({
          type: /vidange/i,
          status: { $nin: ['annule', 'annulé', 'cancelled'] },
          odometer: { $gt: 0 }
        }, 'deviceId truckName odometer date location').sort({ odometer: -1 }).lean()
      ]);

      const lastVidByDev = new Map();
      allVidanges.forEach((v) => {
        const id = String(v.deviceId || '');
        if (id && !lastVidByDev.has(id)) lastVidByDev.set(id, v);
      });

      const visitsByDev = new Map();
      const allVisits = [];

      // Layer 1: ZoneEvent visits
      zoneVisits.forEach((v) => {
        const tid = String(v.deviceId || '');
        if (!tid) return;
        const dur = v.durationMinutes || (v.exitTime ? Math.round((v.exitTime - v.entryTime) / 60000) : 0);
        if (dur < minStay && v.exitTime) return;
        const row = {
          deviceId: tid,
          truckName: v.truckName || (liveMap.get(tid) && liveMap.get(tid).name) || (dbMap.get(tid) && dbMap.get(tid).truckName) || tid,
          zoneName: v.zoneName,
          entryTime: v.entryTime,
          exitTime: v.exitTime || null,
          durationMinutes: dur,
          source: 'zone-event',
          minDistM: 0
        };
        allVisits.push(row);
        if (!visitsByDev.has(tid)) visitsByDev.set(tid, []);
        visitsByDev.get(tid).push(row);
      });

      // Layer 3 prep: audit every truck
      const fleetAudit = [];
      const missedTrucks = [];
      const deepCandidates = [];

      for (const tid of allIds) {
        const live = liveMap.get(tid) || null;
        const db = dbMap.get(tid) || null;
        const tName = (live && live.name) || (db && db.truckName) || tid;
        const odoInfo = resolveOdo(live, db);
        const cfg = buildRuleCfg(tid);
        const lv = lastVidByDev.get(tid) || null;
        const ovr = s.vidangeOverrides && s.vidangeOverrides[tid];
        const anchorKm = (lv && lv.odometer) || (ovr && (ovr.lastVidangeKm || ovr.odometerAtConfirm)) || null;
        const vStat = calculateVidangeStatus(odoInfo.odo, cfg, anchorKm);

        const lastSigMs = live
          ? parseGpsDateTimeFlexible(live.dt_tracker || live.dt_server || live.lastUpdate)
          : (db && db.lastUpdate ? new Date(db.lastUpdate).getTime() : 0);
        const hoursSinceSignal = Number.isFinite(lastSigMs) && lastSigMs > 0 ? Math.round((now - lastSigMs) / 3600000) : 999;
        const isGpsAbsent = !live;
        const isGpsCut = Boolean((live && live.isGpsCut) || hoursSinceSignal >= 12);
        const isOdoMissing = odoInfo.odo <= 0;
        const hasVisit = visitsByDev.has(tid);
        const isOverdueOrAlert = Boolean(vStat && (vStat.alert || vStat.isOverdue || (Number(vStat.kmUntilNext) <= cfg.vidangeAlertKm)));

        const issues = [];
        if (isGpsAbsent) issues.push('Absent du flux GPS');
        else if (isGpsCut) issues.push(`Coupure GPS (${hoursSinceSignal}h)`);
        if (isOdoMissing) issues.push('Odomètre GPS = 0');
        if (isOverdueOrAlert && !hasVisit) issues.push('Échéance dépassée/alerte sans passage atelier détecté');

        const auditRow = {
          deviceId: tid,
          truckName: tName,
          immatriculation: (db && db.immatriculation) || '',
          driverName: (db && db.driverName) || '',
          odometerKm: odoInfo.odo,
          odoSource: odoInfo.source,
          lastVidangeKm: lv ? Math.round(lv.odometer) : 0,
          lastVidangeDate: lv ? lv.date : null,
          nextDueKm: vStat ? vStat.nextKm : 0,
          kmUntilNext: vStat ? vStat.kmUntilNext : 0,
          isAlert: Boolean(vStat && vStat.alert),
          isOverdue: Boolean(vStat && (vStat.isOverdue || vStat.kmUntilNext < 0)),
          gpsStatus: isGpsAbsent ? 'absent' : (isGpsCut ? 'cut' : 'online'),
          hoursSinceSignal: hoursSinceSignal < 900 ? hoursSinceSignal : null,
          visitCount: (visitsByDev.get(tid) || []).length,
          issues
        };
        fleetAudit.push(auditRow);

        if (issues.length > 0) missedTrucks.push(auditRow);

        // Candidate for Layer 2 raw GPS deep scan if overdue/alert OR no ZoneEvent found yet
        if (deepGpsScan && maintZones.length && typeof fetchGpsHistoryWindow === 'function') {
          if (filter === tid || (filter === 'alert' && isOverdueOrAlert) || (filter === 'all' && (isOverdueOrAlert || !hasVisit))) {
            deepCandidates.push(auditRow);
          }
        }
      }

      // Layer 2: Deep raw GPS history scan (prioritize overdue/alert trucks first!)
      let deepScannedCount = 0;
      let deepRecoveredVisits = 0;
      if (deepGpsScan && deepCandidates.length && maintZones.length) {
        deepCandidates.sort((a, b) => (a.kmUntilNext || 999999) - (b.kmUntilNext || 999999));
        const limited = deepCandidates.slice(0, Math.min(40, Math.max(5, Number(maxDeepTrucks) || 25)));
        // Scan up to last 14 days max per raw track to stay fast
        const deepStart = Math.max(startMs, endMs - 14 * 86400000);
        for (const cand of limited) {
          try {
            const raw = await fetchGpsHistoryWindow(cand.deviceId, deepStart, endMs, 2);
            deepScannedCount += 1;
            const found = detectStopsNearMaintZones(raw, maintZones, graceM, minStay);
            found.forEach((fv) => {
              // Avoid duplicating an existing ZoneEvent within +/- 2h
              const existingList = visitsByDev.get(cand.deviceId) || [];
              const dupe = existingList.some((ev) => Math.abs(ev.entryTime - fv.entryTime) < 2 * 3600000);
              if (!dupe) {
                const row = {
                  deviceId: cand.deviceId,
                  truckName: cand.truckName,
                  zoneName: fv.zoneName,
                  entryTime: fv.entryTime,
                  exitTime: fv.exitTime,
                  durationMinutes: fv.durationMinutes,
                  odometerFromTrack: fv.odo || 0,
                  source: fv.source,
                  minDistM: fv.minDistM
                };
                allVisits.push(row);
                existingList.push(row);
                visitsByDev.set(cand.deviceId, existingList);
                deepRecoveredVisits += 1;
              }
            });
          } catch (_) {}
        }
      }

      // Enrich visits & match with Maintenance DB
      const auditMap = new Map(fleetAudit.map((a) => [a.deviceId, a]));
      const results = [];
      let autoCreatedCount = 0;

      for (const v of allVisits) {
        const audit = auditMap.get(v.deviceId) || {};
        if (filter && filter !== 'all' && filter !== 'alert' && filter !== v.deviceId) continue;
        if (filter === 'alert' && !audit.isAlert && !audit.isOverdue) continue;

        const matched = existingMaint.find((m) => {
          if (String(m.deviceId) !== v.deviceId && m.truckName !== v.truckName) return false;
          return Math.abs(new Date(m.date).getTime() - v.entryTime) <= 48 * 3600000;
        });

        const detectedType = (matched && matched.type)
          ? matched.type
          : ((audit.isAlert || audit.isOverdue) ? 'Vidange' : 'Plaquettes de Frein');
        const displayOdo = (matched && Number(matched.odometer) > 0)
          ? Math.round(Number(matched.odometer))
          : (v.odometerFromTrack || audit.odometerKm || 0);

        let isRecorded = !!matched;
        if (autoCreate && !isRecorded && v.durationMinutes >= minStay) {
          try {
            await Maintenance.create({
              truckName: v.truckName,
              deviceId: v.deviceId,
              type: detectedType,
              location: v.zoneName,
              odometer: displayOdo,
              date: new Date(v.entryTime),
              exitDate: v.exitTime ? new Date(v.exitTime) : null,
              status: v.exitTime ? 'termine' : 'en_cours',
              isAuto: true,
              note: `Auto-détecté (${v.source}): ${v.durationMinutes} min à ${v.zoneName}`
            });
            if (/vidange/i.test(detectedType) && reconcileVidangeOverrideForDevice) {
              await reconcileVidangeOverrideForDevice(v.deviceId, true);
            }
            isRecorded = true;
            autoCreatedCount += 1;
          } catch (_) {}
        }

        results.push({
          ...v,
          odometerKm: displayOdo,
          lastVidangeKm: audit.lastVidangeKm || 0,
          detectedType,
          isRecorded,
          vidangeStatus: {
            isAlert: !!audit.isAlert,
            isOverdue: !!audit.isOverdue,
            kmUntilNext: audit.kmUntilNext,
            nextDueKm: audit.nextDueKm
          }
        });
      }

      results.sort((a, b) => (a.isRecorded !== b.isRecorded ? (a.isRecorded ? 1 : -1) : b.entryTime - a.entryTime));
      missedTrucks.sort((a, b) => (a.kmUntilNext || 0) - (b.kmUntilNext || 0));

      res.json({
        success: true,
        period: { from, to },
        deepScannedCount,
        deepRecoveredVisits,
        autoCreatedCount,
        stats: {
          totalTrucksAudited: fleetAudit.length,
          totalVisits: results.length,
          unrecordedVisits: results.filter((r) => !r.isRecorded).length,
          recoveredByDeepScan: deepRecoveredVisits,
          missedTrucksCount: missedTrucks.length,
          gpsOfflineCount: fleetAudit.filter((a) => a.gpsStatus !== 'online').length,
          odoMissingCount: fleetAudit.filter((a) => a.odometerKm <= 0).length
        },
        results,
        missedTrucks,
        fleetAudit
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/vidange/batch-declare — Fast Bulk Manual Vidange Declaration
  app.post('/api/vidange/batch-declare', checkAccess, async (req, res) => {
    try {
      const items = Array.isArray(req.body && req.body.items) ? req.body.items : [];
      if (!items.length) return res.status(400).json({ error: 'Aucune vidange à enregistrer.' });

      const created = [];
      const failed = [];

      for (const it of items) {
        try {
          const devId = String(it.deviceId || '').trim();
          const km = Math.round(Number(it.odometer) || 0);
          if (!devId || km <= 0) {
            failed.push({ deviceId: devId, truckName: it.truckName, error: 'deviceId ou kilométrage invalide' });
            continue;
          }
          const dbT = await Truck.findOne({ deviceId: devId }).lean();
          const tName = it.truckName || (dbT && dbT.truckName) || devId;
          const dtStr = it.date || new Date().toISOString().slice(0, 10);
          const entryDate = new Date(dtStr.length === 10 ? (dtStr + 'T12:00:00') : dtStr);

          const doc = await Maintenance.create({
            deviceId: devId,
            truckName: tName,
            type: 'Vidange',
            odometer: km,
            date: isNaN(entryDate.getTime()) ? new Date() : entryDate,
            exitDate: new Date((isNaN(entryDate.getTime()) ? Date.now() : entryDate.getTime()) + 3600000),
            location: String(it.location || 'Atelier').trim(),
            cost: Math.max(0, Number(it.cost) || 0),
            technician: String(it.technician || '').trim(),
            note: String(it.note || 'Déclaration groupée (Lot Manuel)').trim(),
            immatriculation: (dbT && dbT.immatriculation) || '',
            chassisNumber: (dbT && dbT.chassisNumber) || '',
            status: 'termine',
            isAuto: false,
            verified: true
          });

          if (reconcileVidangeOverrideForDevice) {
            await reconcileVidangeOverrideForDevice(devId, true);
          }
          created.push({ id: doc._id, deviceId: devId, truckName: tName, odometer: km });
        } catch (err) {
          failed.push({ deviceId: it.deviceId, truckName: it.truckName, error: err.message });
        }
      }

      res.json({
        success: true,
        createdCount: created.length,
        failedCount: failed.length,
        created,
        failed
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/vidange/quick-odo-override — Manual Odometer Fix for GPS-missed/broken trucks
  app.post('/api/vidange/quick-odo-override', checkAccess, async (req, res) => {
    try {
      const { deviceId, truckName, odometer } = req.body || {};
      const km = Math.round(Number(odometer) || 0);
      if (!deviceId || km <= 0) return res.status(400).json({ error: 'Camion et compteur km (> 0) requis.' });

      await Truck.findOneAndUpdate(
        { deviceId: String(deviceId) },
        {
          $set: {
            deviceId: String(deviceId),
            ...(truckName ? { truckName: String(truckName) } : {}),
            odometer: km,
            manualOdometer: km,
            manualOdometerAt: new Date()
          }
        },
        { upsert: true, new: true }
      );
      res.json({ success: true, deviceId: String(deviceId), odometer: km });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // GET /api/vidange/export-excel — Multi-sheet ExcelJS Vidange Master Report
  app.get('/api/vidange/export-excel', checkAccess, async (req, res) => {
    try {
      const dbTrucks = await Truck.find({ deviceId: { $nin: [null, '', 'undefined', 'null'] } }).lean();
      const liveArr = (typeof getLiveTrucksSnapshot === 'function') ? (await getLiveTrucksSnapshot()) : [];
      const liveMap = new Map();
      (Array.isArray(liveArr) ? liveArr : []).forEach((t) => {
        const id = String(t.imei || t.id || t.deviceId || '');
        if (id) liveMap.set(id, t);
      });
      const dbMap = new Map(dbTrucks.map((d) => [String(d.deviceId), d]));
      const allIds = Array.from(new Set([...liveMap.keys(), ...dbMap.keys()]));

      const allVid = await Maintenance.find({
        type: /vidange/i,
        status: { $nin: ['annule', 'annulé', 'cancelled'] }
      }).sort({ date: -1 }).lean();

      const lastByDev = new Map();
      allVid.forEach((v) => {
        const id = String(v.deviceId || '');
        if (id && Number(v.odometer) > 0) {
          const prev = lastByDev.get(id);
          if (!prev || Number(v.odometer) > Number(prev.odometer)) lastByDev.set(id, v);
        }
      });

      const wb = new ExcelJS.Workbook();
      wb.creator = 'Douroub FleetOS';
      const styleHdr = (row, color) => {
        row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
        row.alignment = { vertical: 'middle', horizontal: 'center' };
        row.height = 24;
      };

      const wsPlan = wb.addWorksheet('Planification Vidanges');
      wsPlan.columns = [
        { header: 'Camion', key: 'name', width: 16 },
        { header: 'Immatriculation', key: 'imm', width: 18 },
        { header: 'Chauffeur', key: 'drv', width: 20 },
        { header: 'Statut GPS', key: 'gps', width: 14 },
        { header: 'Compteur Actuel (km)', key: 'odo', width: 20 },
        { header: 'Dernière Vidange (km)', key: 'lastKm', width: 20 },
        { header: 'Date Dernière Vidange', key: 'lastDate', width: 18 },
        { header: 'Prochaine Échéance (km)', key: 'nextKm', width: 22 },
        { header: 'Reste / Retard (km)', key: 'rem', width: 18 },
        { header: 'Statut Vidange', key: 'status', width: 16 }
      ];
      styleHdr(wsPlan.getRow(1), 'FFD97706');

      const wsUrg = wb.addWorksheet('Urgences & Retards');
      wsUrg.columns = wsPlan.columns;
      styleHdr(wsUrg.getRow(1), 'FFDC2626');

      const rows = allIds.map((id) => {
        const live = liveMap.get(id), db = dbMap.get(id);
        const name = (live && live.name) || (db && db.truckName) || id;
        const odoInfo = resolveOdo(live, db);
        const cfg = buildRuleCfg(id);
        const lv = lastByDev.get(id);
        const st = calculateVidangeStatus(odoInfo.odo, cfg, lv ? lv.odometer : null);
        const rem = st ? st.kmUntilNext : 0;
        const status = rem < 0 ? 'EN RETARD' : (st && st.alert ? 'ALERTE' : (rem <= 2500 ? 'PROCHAINE' : 'CONFORME'));
        return {
          name,
          imm: (db && db.immatriculation) || '',
          drv: (db && db.driverName) || '',
          gps: live ? (live.isGpsCut ? 'Coupure GPS' : 'En ligne') : 'Absent GPS',
          odo: odoInfo.odo,
          lastKm: lv ? Math.round(lv.odometer) : 0,
          lastDate: lv && lv.date ? new Date(lv.date).toLocaleDateString('fr-FR') : '—',
          nextKm: st ? st.nextKm : 0,
          rem,
          status
        };
      }).sort((a, b) => a.rem - b.rem);

      rows.forEach((r) => {
        wsPlan.addRow(r);
        if (r.status === 'EN RETARD' || r.status === 'ALERTE') wsUrg.addRow(r);
      });

      const wsHist = wb.addWorksheet('Historique Complet');
      wsHist.columns = [
        { header: 'Date', key: 'date', width: 16 },
        { header: 'Camion', key: 'truck', width: 16 },
        { header: 'Kilométrage (km)', key: 'km', width: 18 },
        { header: 'Atelier / Lieu', key: 'loc', width: 28 },
        { header: 'Coût (DA)', key: 'cost', width: 14 },
        { header: 'Note', key: 'note', width: 34 }
      ];
      styleHdr(wsHist.getRow(1), 'FF0F172A');
      allVid.slice(0, 5000).forEach((v) => {
        wsHist.addRow({
          date: v.date ? new Date(v.date).toLocaleDateString('fr-FR') : '',
          truck: v.truckName || v.deviceId,
          km: Math.round(v.odometer || 0),
          loc: v.location || '',
          cost: Number(v.cost) || 0,
          note: v.note || ''
        });
      });

      const buf = await wb.xlsx.writeBuffer();
      const fname = `Rapport_Vidanges_Flotte_${new Date().toISOString().slice(0, 10)}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.send(Buffer.from(buf));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

module.exports = { registerRoutes };
