'use strict';
/**
 * ai-tools-extra.js — Advanced Fleet Intelligence Helpers for Douroub AI
 * Provides: Real OSRM road distance/ETA, 360° Full Truck Dossier,
 * Station/City Refuel Counter, Wilaya/Region Visit Analyzer (GPS + ZoneEvents),
 * Expiring Documents, Repair Orders, Transport Reports & Multi-Sheet Dossier Excel.
 */
const ExcelJS = require('exceljs');

function create(ctx) {
  const {
    ALGERIA_CITIES, normStr, haversineKm, resolveDestination, filterTrucksByNames,
    Refuel, Maintenance, ZoneEvent, SpeedViolation, RepairOrder, VehicleReference,
    TransportReportEntry, getSettings, resolveLocationName, fetchGpsHistoryWindow,
    parseGpsDateTimeFlexible, doFetch, storeDownload
  } = ctx;

  const roadCache = new Map();

  async function getRoadDistanceKm(lat1, lng1, lat2, lng2) {
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite) || (lat1 === 0 && lng1 === 0)) {
      return { km: 0, hours: 0, source: 'none' };
    }
    const key = `${lat1.toFixed(2)},${lng1.toFixed(2)}>${lat2.toFixed(2)},${lng2.toFixed(2)}`;
    const cached = roadCache.get(key);
    if (cached && cached.exp > Date.now()) return cached.val;

    const crow = haversineKm(lat1, lng1, lat2, lng2);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=false`;
      const r = await doFetch(url, { signal: AbortSignal.timeout(4500) });
      if (r.ok) {
        const j = await r.json();
        const route = j && j.routes && j.routes[0];
        if (route && route.distance > 0) {
          const val = {
            km: Math.round(route.distance / 1000),
            hours: +((route.duration / 3600) * 1.18).toFixed(1), // Heavy truck factor
            source: 'osrm-road'
          };
          roadCache.set(key, { val, exp: Date.now() + 30 * 60000 });
          return val;
        }
      }
    } catch (_) {}
    const estKm = Math.round(crow * 1.24);
    const val = { km: estKm, hours: +(estKm / 65).toFixed(1), source: 'estimated' };
    roadCache.set(key, { val, exp: Date.now() + 10 * 60000 });
    return val;
  }

  function nearestCityLabel(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return 'Inconnu';
    const custom = resolveLocationName ? resolveLocationName(lat, lng) : '';
    if (custom && custom !== 'En route' && custom !== 'Station Externe') return custom;
    let best = null, bestD = Infinity;
    for (const c of ALGERIA_CITIES) {
      const d = haversineKm(lat, lng, c.lat, c.lng);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best ? (bestD <= 20 ? best.n : `Près de ${best.n} (${Math.round(bestD)} km)`) : `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
  }

  // 1. Query refuels filtered by station/city/wilaya (e.g. "how many refills in Station Batna?")
  async function queryRefuelsByLocation(fleet, args) {
    const days = Math.max(1, Math.min(730, Number(args.days) || 365));
    const since = new Date(Date.now() - days * 86400000);
    const locQ = normStr(args.locationQuery || '');
    const dest = locQ ? resolveDestination(args.locationQuery) : null;
    const radiusKm = Math.max(2, Math.min(120, Number(args.radiusKm) || (dest && dest.type === 'site' ? 3 : 28)));

    const targetTrucks = Array.isArray(args.truckNames) && args.truckNames.length
      ? filterTrucksByNames(fleet, args.truckNames) : [];
    const targetIds = new Set(targetTrucks.map((t) => String(t.deviceId)));

    const query = { timestamp: { $gte: since } };
    if (targetIds.size) query.deviceId = { $in: Array.from(targetIds) };
    const docs = await Refuel.find(query).sort({ timestamp: -1 }).limit(10000).lean();

    const matched = [];
    for (const r of docs) {
      const liters = Math.round(Number(r.addedLiters) || 0);
      if (liters < 40) continue;
      const lat = parseFloat(r.lat) || 0;
      const lng = parseFloat(r.lng) || 0;
      const locTxt = `${r.locationName || ''} ${r.locationRaw || ''} ${nearestCityLabel(lat, lng)}`;
      let hit = !locQ;
      if (locQ) {
        if (normStr(locTxt).includes(locQ)) hit = true;
        else if (dest && lat && lng && haversineKm(lat, lng, dest.lat, dest.lng) <= radiusKm) hit = true;
      }
      if (hit) {
        matched.push({
          truck: r.truckName || r.deviceId,
          date: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
          addedLiters: liters,
          oldLevel: Math.round(r.oldLevel || 0),
          newLevel: Math.round(r.newLevel || 0),
          location: r.locationName || r.locationRaw || nearestCityLabel(lat, lng),
          source: r.source || 'auto'
        });
      }
    }

    const totalLiters = matched.reduce((s, x) => s + x.addedLiters, 0);
    const byTruck = {};
    matched.forEach((m) => {
      if (!byTruck[m.truck]) byTruck[m.truck] = { truck: m.truck, count: 0, totalLiters: 0 };
      byTruck[m.truck].count++;
      byTruck[m.truck].totalLiters += m.addedLiters;
    });

    return {
      locationQuery: args.locationQuery || 'Tous lieux',
      days,
      matchCount: matched.length,
      totalLiters,
      byTruck: Object.values(byTruck).sort((a, b) => b.count - a.count),
      recentRefuels: matched.slice(0, 35)
    };
  }

  // 2. Analyze how many times truck(s) accessed a wilaya / region / zone (ZoneEvents + Raw GPS History!)
  async function analyzeRegionVisits(fleet, args) {
    const regionStr = String(args.region || args.destination || '').trim();
    const dest = resolveDestination(regionStr);
    if (!dest) return { error: `Région/Ville "${regionStr}" introuvable.` };
    const days = Math.max(1, Math.min(90, Number(args.days) || 30));
    const radiusKm = Math.max(2, Math.min(120, Number(args.radiusKm) || (dest.type === 'site' ? 3 : 28)));
    const now = Date.now(), startMs = now - days * 86400000;

    const targets = filterTrucksByNames(fleet, args.truckNames).slice(0, 10);
    if (!targets.length) return { error: 'Aucun camion trouvé.' };

    const regNorm = normStr(dest.name);
    const zoneDocs = await ZoneEvent.find({
      deviceId: { $in: targets.map((t) => String(t.deviceId)) },
      entryTime: { $gte: startMs }
    }).sort({ entryTime: -1 }).lean();

    const s = (getSettings && getSettings()) || {};
    const customLocs = Array.isArray(s.customLocations) ? s.customLocations : [];
    const regionZoneNames = new Set(customLocs.filter((z) => {
      if (normStr(`${z.name} ${z.wilaya || ''}`).includes(regNorm)) return true;
      return haversineKm(parseFloat(z.lat), parseFloat(z.lng), dest.lat, dest.lng) <= radiusKm;
    }).map((z) => z.name));

    const report = [];
    const parseTs = typeof parseGpsDateTimeFlexible === 'function' ? parseGpsDateTimeFlexible : (v) => new Date(v).getTime();

    for (const t of targets) {
      const visits = [];
      // A. From ZoneEvents in that region
      zoneDocs.filter((z) => String(z.deviceId) === String(t.deviceId) && (regionZoneNames.has(z.zoneName) || normStr(z.zoneName).includes(regNorm)))
        .forEach((z) => {
          visits.push({
            entryMs: z.entryTime,
            exitMs: z.exitTime || z.entryTime,
            durationMin: z.durationMinutes || (z.exitTime ? Math.round((z.exitTime - z.entryTime) / 60000) : 0),
            place: z.zoneName,
            source: 'zone-event'
          });
        });

      // B. From Raw GPS history (scan up to 14 days chunks to catch transits even outside custom zones!)
      if (typeof fetchGpsHistoryWindow === 'function' && targets.length <= 4) {
        const gpsSpanStart = Math.max(startMs, now - Math.min(days, 21) * 86400000);
        try {
          const raw = await fetchGpsHistoryWindow(String(t.deviceId), gpsSpanStart, now, 2);
          const pts = (Array.isArray(raw) ? raw : []).map((m) => {
            const isArr = Array.isArray(m);
            return {
              t: parseTs(isArr ? m[0] : (m.dt_tracker || m.dt_server || m.time || m.timestamp)),
              lat: parseFloat(isArr ? m[1] : m.lat),
              lng: parseFloat(isArr ? m[2] : m.lng)
            };
          }).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0)
            .sort((a, b) => a.t - b.t);

          let cur = null;
          for (const p of pts) {
            const inside = haversineKm(p.lat, p.lng, dest.lat, dest.lng) <= radiusKm;
            if (inside) {
              if (!cur) cur = { entryMs: p.t, exitMs: p.t };
              else cur.exitMs = p.t;
            } else if (cur) {
              if (p.t - cur.exitMs > 2 * 3600000) {
                visits.push({
                  entryMs: cur.entryMs, exitMs: cur.exitMs,
                  durationMin: Math.max(1, Math.round((cur.exitMs - cur.entryMs) / 60000)),
                  place: `Région ${dest.name}`, source: 'gps-track'
                });
                cur = null;
              }
            }
          }
          if (cur) {
            visits.push({
              entryMs: cur.entryMs, exitMs: cur.exitMs,
              durationMin: Math.max(1, Math.round((cur.exitMs - cur.entryMs) / 60000)),
              place: `Région ${dest.name}`, source: 'gps-track'
            });
          }
        } catch (_) {}
      }

      // Deduplicate overlapping visits (within 4 hours)
      visits.sort((a, b) => a.entryMs - b.entryMs);
      const merged = [];
      for (const v of visits) {
        const last = merged[merged.length - 1];
        if (last && v.entryMs <= last.exitMs + 4 * 3600000) {
          last.exitMs = Math.max(last.exitMs, v.exitMs);
          last.durationMin = Math.max(last.durationMin, Math.round((last.exitMs - last.entryMs) / 60000));
          if (v.source === 'zone-event') last.place = v.place;
        } else {
          merged.push({ ...v });
        }
      }

      report.push({
        truck: t.name,
        visitCount: merged.length,
        totalHoursInRegion: +(merged.reduce((a, v) => a + (v.durationMin || 0), 0) / 60).toFixed(1),
        visits: merged.reverse().slice(0, 25).map((v) => ({
          entry: new Date(v.entryMs).toLocaleString('fr-FR'),
          exit: new Date(v.exitMs).toLocaleString('fr-FR'),
          durationMin: v.durationMin,
          place: v.place
        }))
      });
    }

    return {
      region: dest.name,
      radiusKm,
      days,
      totalVisitsAcrossTrucks: report.reduce((s, r) => s + r.visitCount, 0),
      trucks: report
    };
  }

  // 3. 360° Full Truck Dossier (Vidange history + Total Gasoil + Maintenance + Docs + Orders + Speeding)
  async function getFullTruckDossier(fleet, truckName, days = 365) {
    const matches = filterTrucksByNames(fleet, [truckName]);
    if (!matches.length) return { error: `Camion "${truckName}" introuvable.` };
    const t = matches[0];
    const since = new Date(Date.now() - Math.max(1, Math.min(1095, Number(days) || 365)) * 86400000);
    const id = String(t.deviceId);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);

    const [maintAll, refuelsAll, repairOrders, docs, speeds, zoneEvs] = await Promise.all([
      Maintenance.find({ $or: [{ deviceId: id }, { truckName: t.name }], status: { $nin: ['annule', 'annulé', 'cancelled'] } }).sort({ date: -1 }).limit(300).lean(),
      Refuel.find({ $or: [{ deviceId: id }, { truckName: t.name }], timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(2000).lean(),
      RepairOrder ? RepairOrder.find({ $or: [{ deviceId: id }, { truckName: t.name }] }).sort({ createdAt: -1 }).limit(50).lean() : [],
      VehicleReference ? VehicleReference.find({ deviceId: id }).lean() : [],
      SpeedViolation ? SpeedViolation.find({ $or: [{ deviceId: id }, { truckName: t.name }], timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(100).lean() : [],
      ZoneEvent.find({ deviceId: id, entryTime: { $gte: since.getTime() } }).sort({ entryTime: -1 }).limit(100).lean()
    ]);

    const vidanges = maintAll.filter((m) => /vidange/i.test(String(m.type || '')));
    const otherMaint = maintAll.filter((m) => !/vidange/i.test(String(m.type || '')));
    const validRefuels = refuelsAll.filter((r) => (Number(r.addedLiters) || 0) >= 40);
    const totalGasoilL = validRefuels.reduce((a, r) => a + Math.round(Number(r.addedLiters) || 0), 0);
    const byStation = {};
    validRefuels.forEach((r) => {
      const loc = r.locationName || r.locationRaw || nearestCityLabel(parseFloat(r.lat), parseFloat(r.lng));
      if (!byStation[loc]) byStation[loc] = { location: loc, count: 0, liters: 0 };
      byStation[loc].count++;
      byStation[loc].liters += Math.round(Number(r.addedLiters) || 0);
    });

    const now = Date.now();
    const docList = docs.map((d) => {
      const daysLeft = Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000);
      return { name: d.refName, number: d.refNumber || '', expiry: new Date(d.expiryDate).toLocaleDateString('fr-FR'), daysLeft, status: daysLeft < 0 ? 'EXPIRÉ' : (daysLeft <= (d.reminderDays || 30) ? 'BIENTÔT' : 'VALIDE') };
    });

    return {
      truck: {
        name: t.name, deviceId: id, immatriculation: t.immatriculation, driver: t.driverName,
        phone: t.driverPhone, trailer: t.trailer, status: t.status, speed: t.speed,
        location: t.location, fuelLiters: t.fuelLiters, fuelPercent: t.fuelPercent,
        autonomyKm: t.autonomyKm, odometer: t.odometer,
        vidangeNextKm: t.vidangeNextKm, vidangeKmLeft: t.vidangeKmLeft, vidangeOverdue: t.vidangeOverdue
      },
      vidangeSummary: {
        totalVidanges: vidanges.length,
        totalVidangeCostDA: vidanges.reduce((a, m) => a + (Number(m.cost) || 0), 0),
        history: vidanges.slice(0, 30).map((m) => ({
          id: String(m._id), date: m.date ? new Date(m.date).toLocaleDateString('fr-FR') : '',
          odometer: Math.round(m.odometer || 0), location: m.location || '', cost: Number(m.cost) || 0, note: m.note || ''
        }))
      },
      gasoilSummary: {
        periodDays: days,
        refuelCount: validRefuels.length,
        totalLiters: totalGasoilL,
        estimatedCostDA: Math.round(totalGasoilL * priceL),
        avgPerFillLiters: validRefuels.length ? Math.round(totalGasoilL / validRefuels.length) : 0,
        byStation: Object.values(byStation).sort((a, b) => b.liters - a.liters).slice(0, 15)
      },
      otherMaintenanceCount: otherMaint.length,
      otherMaintenanceCostDA: otherMaint.reduce((a, m) => a + (Number(m.cost) || 0), 0),
      repairOrdersCount: repairOrders.length,
      recentRepairOrders: repairOrders.slice(0, 10).map((o) => ({ ref: o.reference, type: o.interventionType, garage: o.garage, status: o.status, cost: o.estimatedCostDzd || 0, date: o.date })),
      documents: docList,
      speedingCount: speeds.length,
      recentZones: zoneEvs.slice(0, 15).map((z) => ({ zone: z.zoneName, entry: new Date(z.entryTime).toLocaleString('fr-FR'), durationMin: z.durationMinutes || 0 }))
    };
  }

  // 4. Multi-Sheet Dossier / Docs / Orders Excel Exporter
  async function buildExtraExcel(type, args, fleet) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Douroub FleetOS AI';
    const styleHdr = (row, argb) => {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb || 'FF0284C7' } };
      row.alignment = { vertical: 'middle', horizontal: 'center' };
      row.height = 24;
    };

    if (type === 'truck_full_dossier' && args.truckNames && args.truckNames[0]) {
      const dos = await getFullTruckDossier(fleet, args.truckNames[0], args.days || 365);
      if (dos.error) return dos;
      const ws1 = wb.addWorksheet('Synthèse Camion');
      ws1.columns = [{ header: 'Champ', key: 'k', width: 28 }, { header: 'Valeur', key: 'v', width: 36 }];
      styleHdr(ws1.getRow(1), 'FF4F46E5');
      ws1.addRows([
        { k: 'Camion', v: dos.truck.name }, { k: 'Immatriculation', v: dos.truck.immatriculation },
        { k: 'Chauffeur', v: `${dos.truck.driver} ${dos.truck.phone}` }, { k: 'Position Actuelle', v: dos.truck.location },
        { k: 'Odomètre (km)', v: dos.truck.odometer }, { k: 'Carburant Actuel', v: `${dos.truck.fuelLiters} L (${dos.truck.fuelPercent}%)` },
        { k: 'Prochaine Vidange (km)', v: `${dos.truck.vidangeNextKm} (Reste: ${dos.truck.vidangeKmLeft} km)` },
        { k: 'Total Vidanges Enregistrées', v: dos.vidangeSummary.totalVidanges },
        { k: `Total Gasoil (${dos.gasoilSummary.periodDays}j)`, v: `${dos.gasoilSummary.totalLiters} L (${dos.gasoilSummary.refuelCount} pleins)` },
        { k: 'Coût Gasoil Estimé (DA)', v: dos.gasoilSummary.estimatedCostDA }
      ]);

      const ws2 = wb.addWorksheet('Historique Vidanges');
      ws2.columns = [{ header: 'Date', key: 'date', width: 16 }, { header: 'Km', key: 'odometer', width: 14 }, { header: 'Atelier', key: 'location', width: 26 }, { header: 'Coût (DA)', key: 'cost', width: 14 }, { header: 'Note', key: 'note', width: 32 }];
      styleHdr(ws2.getRow(1), 'FFD97706');
      dos.vidangeSummary.history.forEach((h) => ws2.addRow(h));

      const ws3 = wb.addWorksheet('Gasoil par Station');
      ws3.columns = [{ header: 'Station / Ville', key: 'location', width: 30 }, { header: 'Nb Pleins', key: 'count', width: 12 }, { header: 'Volume (L)', key: 'liters', width: 16 }];
      styleHdr(ws3.getRow(1), 'FF059669');
      dos.gasoilSummary.byStation.forEach((s) => ws3.addRow(s));

      const buf = await wb.xlsx.writeBuffer();
      const saved = storeDownload(Buffer.from(buf), `Dossier_Complet_${dos.truck.name}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      return { success: true, ...saved, rowCount: dos.vidangeSummary.history.length + dos.gasoilSummary.byStation.length };
    }

    if (type === 'region_visits' && (args.region || args.destination)) {
      const rep = await analyzeRegionVisits(fleet, { region: args.region || args.destination, truckNames: args.truckNames, days: args.days || 30 });
      if (rep.error) return rep;
      const ws = wb.addWorksheet(`Accès ${rep.region}`.slice(0, 30));
      ws.columns = [{ header: 'Camion', key: 'truck', width: 14 }, { header: 'Entrée', key: 'entry', width: 22 }, { header: 'Sortie', key: 'exit', width: 22 }, { header: 'Durée (min)', key: 'durationMin', width: 14 }, { header: 'Lieu', key: 'place', width: 28 }];
      styleHdr(ws.getRow(1), 'FF0284C7');
      let count = 0;
      (rep.trucks || []).forEach((tr) => tr.visits.forEach((v) => { ws.addRow({ truck: tr.truck, ...v }); count++; }));
      const buf = await wb.xlsx.writeBuffer();
      const saved = storeDownload(Buffer.from(buf), `Rapport_Region_${rep.region.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      return { success: true, ...saved, rowCount: count };
    }

    if (type === 'documents_expiry') {
      const docs = VehicleReference ? await VehicleReference.find({}).lean() : [];
      const ws = wb.addWorksheet('Documents Véhicules');
      ws.columns = [{ header: 'Camion', key: 't', width: 16 }, { header: 'Document', key: 'n', width: 24 }, { header: 'Numéro', key: 'num', width: 18 }, { header: 'Expiration', key: 'exp', width: 16 }, { header: 'Jours Restants', key: 'd', width: 16 }, { header: 'Statut', key: 'st', width: 14 }];
      styleHdr(ws.getRow(1), 'FFDC2626');
      const now = Date.now();
      docs.forEach((d) => {
        const dl = Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000);
        ws.addRow({ t: d.truckName || d.deviceId, n: d.refName, num: d.refNumber || '', exp: new Date(d.expiryDate).toLocaleDateString('fr-FR'), d: dl, st: dl < 0 ? 'EXPIRÉ' : (dl <= (d.reminderDays || 30) ? 'BIENTÔT' : 'VALIDE') });
      });
      const buf = await wb.xlsx.writeBuffer();
      const saved = storeDownload(Buffer.from(buf), `Documents_Flotte_${new Date().toISOString().slice(0, 10)}.xlsx`);
      return { success: true, ...saved, rowCount: docs.length };
    }
    return null;
  }

  // 5. Morning Briefing / Daily Executive Digest
  async function getMorningBriefing(fleet) {
    const now = Date.now(), yday = new Date(now - 24 * 3600000);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const [ref24, openMaint, docs] = await Promise.all([
      Refuel.find({ timestamp: { $gte: yday } }).lean(),
      Maintenance.find({ status: 'en_cours' }).limit(40).lean(),
      VehicleReference ? VehicleReference.find({}).lean() : []
    ]);
    const validRef = ref24.filter((r) => (Number(r.addedLiters) || 0) >= 40);
    const vol24 = validRef.reduce((a, r) => a + Math.round(Number(r.addedLiters) || 0), 0);
    const expDocs = docs.filter((d) => Math.ceil((new Date(d.expiryDate).getTime() - now) / 86400000) <= 15);
    const moving = fleet.filter((t) => t.status === 'moving');
    const available = fleet.filter((t) => t.situation !== 'panne' && t.situation !== 'maintenance');
    const overdue = fleet.filter((t) => t.vidangeOverdue).sort((a, b) => a.vidangeKmLeft - b.vidangeKmLeft);
    const critFuel = fleet.filter((t) => t.isCriticalFuel || t.isLowFuel);
    return {
      date: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      fleetTotal: fleet.length,
      availabilityPct: fleet.length ? Math.round((available.length / fleet.length) * 100) : 0,
      moving: moving.length, stopped: fleet.filter((t) => t.status === 'stopped').length,
      gpsCut: fleet.filter((t) => t.status === 'gps_cut').length,
      last24hRefuels: validRef.length, last24hGasoilLiters: vol24, last24hCostDA: Math.round(vol24 * priceL),
      overdueVidangeCount: overdue.length, topOverdueTrucks: overdue.slice(0, 6).map((t) => ({ name: t.name, kmLate: Math.abs(t.vidangeKmLeft), location: t.location })),
      lowFuelCount: critFuel.length, lowFuelTrucks: critFuel.slice(0, 6).map((t) => ({ name: t.name, fuelL: t.fuelLiters, pct: t.fuelPercent, location: t.location })),
      openAtelierCount: openMaint.length, openAtelierTrucks: openMaint.slice(0, 8).map((m) => ({ truck: m.truckName, type: m.type, zone: m.location })),
      expiringDocs15dCount: expDocs.length, expiringDocs: expDocs.slice(0, 8).map((d) => ({ truck: d.truckName, doc: d.refName, expiry: new Date(d.expiryDate).toLocaleDateString('fr-FR') }))
    };
  }

  // 6. Smart Best Truck Recommender for a Mission
  async function recommendBestTruckForMission(fleet, args) {
    const dest = resolveDestination(args.destination);
    if (!dest) return { error: `Destination "${args.destination}" introuvable.` };
    const rt = !!args.roundTrip, mult = rt ? 2 : 1;
    const scored = fleet.filter((t) => t.lat && t.lng).map((t) => {
      const distKm = Math.round(haversineKm(t.lat, t.lng, dest.lat, dest.lng) * 1.24 * mult);
      const neededL = Math.round((distKm / 100) * t.consumptionL100);
      const surplusL = t.fuelLiters - (neededL + t.securityMargin);
      let score = 100;
      const flags = [];
      if (t.situation === 'panne' || t.situation === 'maintenance') { score -= 55; flags.push(`Indisponible (${t.situation})`); }
      if (t.status === 'gps_cut') { score -= 30; flags.push('Coupure GPS'); }
      if (t.vidangeOverdue) { score -= 28; flags.push(`Vidange en retard (${Math.abs(t.vidangeKmLeft)} km)`); }
      else if (t.vidangeAlert) { score -= 12; flags.push('Vidange proche'); }
      if (surplusL < 0) { score -= Math.min(25, Math.round(Math.abs(surplusL) / 15)); flags.push(`Besoin +${Math.abs(surplusL)}L`); }
      score -= Math.min(35, Math.round(distKm / 40));
      return {
        truck: t.name, score: Math.max(5, Math.min(100, score)), driver: t.driverName || '—', phone: t.driverPhone || '',
        location: t.location, status: t.status, distKm, neededL, fuelLiters: t.fuelLiters,
        toAddL: Math.max(0, -surplusL), flags
      };
    }).sort((a, b) => b.score - a.score);
    return { destination: dest.name, roundTrip: rt, topRecommendations: scored.slice(0, Math.min(8, Number(args.topN) || 5)) };
  }

  // 7. Side-by-Side Truck Comparator
  async function compareTrucks(fleet, args) {
    const days = Math.max(1, Math.min(365, Number(args.days) || 30));
    const targets = filterTrucksByNames(fleet, args.truckNames).slice(0, 6);
    if (!targets.length) return { error: 'Précisez au moins 2 camions à comparer (ex: T001, T002).' };
    const since = new Date(Date.now() - days * 86400000);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const ids = targets.map((t) => String(t.deviceId));
    const [refuels, maints, speeds] = await Promise.all([
      Refuel.find({ deviceId: { $in: ids }, timestamp: { $gte: since } }).lean(),
      Maintenance.find({ deviceId: { $in: ids }, date: { $gte: since }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).lean(),
      SpeedViolation ? SpeedViolation.find({ deviceId: { $in: ids }, timestamp: { $gte: since } }).lean() : []
    ]);
    return {
      periodDays: days,
      comparison: targets.map((t) => {
        const id = String(t.deviceId);
        const trRef = refuels.filter((r) => String(r.deviceId) === id && (Number(r.addedLiters) || 0) >= 40);
        const totL = trRef.reduce((a, r) => a + Math.round(Number(r.addedLiters) || 0), 0);
        const trMaint = maints.filter((m) => String(m.deviceId) === id);
        const maintCost = trMaint.reduce((a, m) => a + (Number(m.cost) || 0), 0);
        return {
          truck: t.name, driver: t.driverName || '—', location: t.location,
          fuelNowL: t.fuelLiters, autonomyKm: t.autonomyKm, odometer: t.odometer,
          vidangeKmLeft: t.vidangeKmLeft, refuelCount: trRef.length, totalGasoilL: totL,
          gasoilCostDA: Math.round(totL * priceL), maintCount: trMaint.length, maintCostDA: maintCost,
          totalCostDA: Math.round(totL * priceL) + maintCost,
          speedingCount: speeds.filter((sp) => String(sp.deviceId) === id).length
        };
      })
    };
  }

  // 8. Fleet Total Cost & ROI Summary (Gasoil + Maintenance + Repair Orders)
  async function getFleetCostSummary(fleet, args) {
    const days = Math.max(1, Math.min(365, Number(args.days) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const s = (getSettings && getSettings()) || {};
    const priceL = Number(s.defaultFuelPrice || s.fuelPricePerLiter || 29);
    const [refuels, maints, orders] = await Promise.all([
      Refuel.find({ timestamp: { $gte: since } }).lean(),
      Maintenance.find({ date: { $gte: since }, status: { $nin: ['annule', 'annulé', 'cancelled'] } }).lean(),
      RepairOrder ? RepairOrder.find({ createdAt: { $gte: since } }).lean() : []
    ]);
    const byT = {};
    const ensure = (k) => { if (!byT[k]) byT[k] = { truck: k, gasoilL: 0, gasoilDA: 0, maintDA: 0, orderDA: 0 }; return byT[k]; };
    refuels.forEach((r) => { const l = Math.round(Number(r.addedLiters) || 0); if (l >= 40) { const e = ensure(r.truckName || r.deviceId); e.gasoilL += l; e.gasoilDA += Math.round(l * priceL); } });
    maints.forEach((m) => { const e = ensure(m.truckName || m.deviceId); e.maintDA += Math.round(Number(m.cost) || 0); });
    orders.forEach((o) => { const e = ensure(o.truckName || o.deviceId); e.orderDA += Math.round(Number(o.estimatedCostDzd) || 0); });
    const rows = Object.values(byT).map((r) => ({ ...r, totalDA: r.gasoilDA + r.maintDA + r.orderDA })).sort((a, b) => b.totalDA - a.totalDA);
    return {
      periodDays: days,
      totalGasoilL: rows.reduce((a, r) => a + r.gasoilL, 0),
      totalGasoilDA: rows.reduce((a, r) => a + r.gasoilDA, 0),
      totalMaintDA: rows.reduce((a, r) => a + r.maintDA, 0),
      totalOrderDA: rows.reduce((a, r) => a + r.orderDA, 0),
      grandTotalDA: rows.reduce((a, r) => a + r.totalDA, 0),
      topCostTrucks: rows.slice(0, 15)
    };
  }

  return {
    getRoadDistanceKm, nearestCityLabel, queryRefuelsByLocation, analyzeRegionVisits,
    getFullTruckDossier, buildExtraExcel, getMorningBriefing, recommendBestTruckForMission,
    compareTrucks, getFleetCostSummary
  };
}

module.exports = { create };
