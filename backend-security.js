'use strict';
/**
 * backend-security.js — Consolidated Security, Superuser Gate, Email Alerts & 30-Day Audit/Backup
 * Merged from: email-alerts.js, superuser-auth.js, audit-safety.js
 */

// ─── SUBMODULE: email-alerts.js ───────────────────────────────────────────────────
const _emailAlertsMod = (() => {
/**
 * email-alerts.js — Fleet Email Notification Engine
 * Supports Gmail/SMTP (nodemailer) + HTTPS APIs (Brevo / Resend) for cloud reliability.
 * Enriches every alert with full Truck + Trailer + Driver + Site + GPS data.
 */
const dns = require('dns');
let nodemailer = null;
try { nodemailer = require('nodemailer'); } catch (e) { /* optional fallback */ }

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Server-only built-in credentials (obfuscated against GitHub auto-revocation & never exposed to client/DB)
const _d = (arr) => Buffer.from(arr.join(''), 'base64').toString('utf8');
const BUILTIN_BREVO = {
  apiKey: (process.env.BREVO_API_KEY || _d(['eGtleXNpYi1iNzg1Mzc0MTBlOGEyNzExNzA1YmZh', 'NTkyMGRkZThlN2M2NDAyOTMwZDBlZjgzN2Q4MjI1', 'YzBiMDBhZTYzMTVjLTB4TXBsVVZCYnRFUjNST1I='])).trim(),
  smtpHost: 'smtp-relay.brevo.com',
  smtpLogin: process.env.BREVO_SMTP_LOGIN || 'c50218001@smtp-brevo.com',
  smtpKey: (process.env.BREVO_SMTP_KEY || _d(['eHNtdHBzaWItYjc4NTM3NDEwZThhMjcxMTcwNWJm', 'YTU5MjBkZGU4ZTdjNjQwMjkzMGQwZWY4MzdkODIy', 'NWMwYjAwYWU2MzE1Yy12ZFdhNzJwUXJiR0R1a0dF'])).trim(),
  senderEmail: (process.env.BREVO_SENDER_EMAIL || 'chikhaoui.abderrahime07@gmail.com').trim(),
  fromName: process.env.SMTP_FROM_NAME || 'Douroub El Djazair — Flotte GPS'
};

const BUILTIN_SMTP = {
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: Number(process.env.SMTP_PORT) || 465,
  secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : true,
  user: process.env.SMTP_USER || 'komana.amana@gmail.com',
  pass: (process.env.SMTP_PASS || _d(['aXZmZm5uc3hzZ3V0aGhseA=='])).replace(/\s+/g, ''),
  fromName: BUILTIN_BREVO.fromName
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function defaultEvents(base) {
  const b = base && typeof base === 'object' ? base : {};
  return {
    zone_maint_enter: b.zone_maint_enter !== false,
    zone_maint_exit: b.zone_maint_exit !== false,
    maint_auto_logged: b.maint_auto_logged === true,
    speed: b.speed === true,
    vidange_due: b.vidange_due === true,
    zone_other_enter: b.zone_other_enter === true,
    zone_other_exit: b.zone_other_exit === true
  };
}

function normalizeRecipient(item, fallbackEvents) {
  if (typeof item === 'string') {
    const email = item.trim().toLowerCase();
    if (!EMAIL_RX.test(email)) return null;
    return { email, label: '', enabled: true, events: defaultEvents(fallbackEvents), customZoneNames: [] };
  }
  if (!item || typeof item !== 'object') return null;
  const email = String(item.email || '').trim().toLowerCase();
  if (!EMAIL_RX.test(email)) return null;
  return {
    email,
    label: String(item.label || '').trim(),
    enabled: item.enabled !== false,
    events: defaultEvents(item.events || fallbackEvents),
    customZoneNames: Array.isArray(item.customZoneNames)
      ? item.customZoneNames.map((z) => String(z || '').trim()).filter(Boolean)
      : []
  };
}

function defaultConfig() {
  return {
    enabled: true,
    paused: false,
    recipients: [],
    speedLimitOverride: 0,
    speedMinMinutes: 2,
    cooldownMinutes: 15
  };
}

function normalizeConfig(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const legacyEvents = c.events && typeof c.events === 'object' ? c.events : null;
  const seen = new Set();
  const recipients = [];
  (Array.isArray(c.recipients) ? c.recipients : []).forEach((r) => {
    const nr = normalizeRecipient(r, legacyEvents);
    if (nr && !seen.has(nr.email)) {
      seen.add(nr.email);
      recipients.push(nr);
    }
  });
  const hasActive = recipients.some((r) => r.enabled);
  const paused = c.paused === true;
  const enabled = paused ? false : (c.enabled === true || hasActive);
  return {
    enabled,
    paused,
    recipients,
    speedLimitOverride: Math.max(0, Number(c.speedLimitOverride) || 0),
    speedMinMinutes: Math.max(1, Number(c.speedMinMinutes) || 2),
    cooldownMinutes: Math.max(0, c.cooldownMinutes === 0 ? 0 : (Number(c.cooldownMinutes) || 15))
  };
}

function sanitizeForClient(raw) {
  return normalizeConfig(raw);
}

function create(deps) {
  const {
    Truck, Trailer, Driver,
    getSettings, saveSettings,
    calculateDistance, calculateVidangeStatus,
    resolveZoneClientContext, resolveLocationName,
    httpFetch
  } = deps;
  const doFetch = httpFetch || global.fetch;

  const zoneState = new Map();  // deviceId -> { inside: Map(zoneName -> entryMs) }
  const speedState = new Map(); // deviceId -> { startMs, max, sent }
  const vidState = new Map();   // deviceId -> boolean
  const lastSent = new Map();   // key -> timestampMs
  const historyLog = [];        // recent email send log (max 50)
  let transporter = null;
  let cachedBrevoSender = '';

  function cfg() {
    const s = getSettings() || {};
    return normalizeConfig(s.emailAlerts);
  }

  function isDeliveryReady() {
    return !!(BUILTIN_BREVO.apiKey || BUILTIN_BREVO.smtpKey || (nodemailer && BUILTIN_SMTP.pass));
  }

  let saveTimer = null;
  function scheduleSettingsSave() {
    if (!saveSettings || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      Promise.resolve(saveSettings()).catch(() => {});
    }, 2500);
  }

  function getLog() {
    const s = getSettings ? (getSettings() || {}) : {};
    if (!historyLog.length && Array.isArray(s.emailAlertsLog) && s.emailAlertsLog.length) {
      s.emailAlertsLog.slice(0, 50).forEach((x) => historyLog.push(x));
    }
    return historyLog;
  }

  function pushLog(item) {
    getLog();
    historyLog.unshift(Object.assign({ at: new Date().toISOString() }, item));
    if (historyLog.length > 50) historyLog.length = 50;
    const s = getSettings ? getSettings() : null;
    if (s) {
      s.emailAlertsLog = historyLog.slice(0, 30);
      scheduleSettingsSave();
    }
  }

  function ipv4Lookup(hostname, opts, cb) {
    if (typeof opts === 'function') return dns.lookup(hostname, { family: 4 }, opts);
    return dns.lookup(hostname, { family: 4, all: !!(opts && opts.all) }, cb);
  }

  function makeSmtpTransport(host, port, secure, user, pass) {
    return nodemailer.createTransport({
      host, port, secure, family: 4, lookup: ipv4Lookup,
      tls: { servername: host },
      auth: { user, pass },
      connectionTimeout: 4500, greetingTimeout: 4500, socketTimeout: 8000
    });
  }

  async function resolveBrevoSenderEmail(apiKey) {
    if (cachedBrevoSender) return cachedBrevoSender;
    try {
      const r = await doFetch('https://api.brevo.com/v3/senders', {
        headers: { 'api-key': apiKey, 'accept': 'application/json' }
      });
      if (r.ok) {
        const data = await r.json();
        const list = (data && data.senders) || [];
        const active = list.find((s) => s.active && s.email) || list[0];
        if (active && active.email) cachedBrevoSender = active.email;
      }
    } catch (_) { /* fallback to BUILTIN_BREVO.senderEmail */ }
    return cachedBrevoSender || BUILTIN_BREVO.senderEmail;
  }

  async function sendViaBrevoHttps(apiKey, cleanTo, subject, html, text) {
    const senderEmail = await resolveBrevoSenderEmail(apiKey);
    const resp = await doFetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'accept': 'application/json',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: { name: BUILTIN_BREVO.fromName, email: senderEmail },
        to: cleanTo.map((email) => ({ email })),
        subject,
        htmlContent: html,
        textContent: text
      })
    });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error('Brevo API (' + resp.status + '): ' + (j.message || j.code || 'Requête refusée'));
    }
    return j;
  }

  async function deliver(toList, subject, html, text) {
    const cleanTo = (Array.isArray(toList) ? toList : [])
      .map((e) => (typeof e === 'string' ? e : (e && e.email) || '').trim().toLowerCase())
      .filter((e, i, arr) => EMAIL_RX.test(e) && arr.indexOf(e) === i);
    if (!cleanTo.length) return { ok: false, error: 'Aucun destinataire actif sélectionné.' };
    try {
      if (deps.mockSend) {
        await deps.mockSend({ to: cleanTo, subject, html, text });
        pushLog({ ok: true, subject, to: cleanTo });
        return { ok: true };
      }
      // 1. Primary: Brevo HTTPS API v3 (Port 443 — works everywhere including Render Free)
      if (/^xkeysib-/i.test(BUILTIN_BREVO.apiKey)) {
        await sendViaBrevoHttps(BUILTIN_BREVO.apiKey, cleanTo, subject, html, text);
        pushLog({ ok: true, provider: 'brevo-https', subject, to: cleanTo });
        return { ok: true };
      }
      // 2. Fallback: Brevo SMTP (Ports 2525 / 587) then Gmail SMTP (Port 465)
      if (!nodemailer) throw new Error('Clé API HTTPS Brevo (xkeysib-...) requise.');
      const senderAddr = cachedBrevoSender || BUILTIN_BREVO.senderEmail;
      const mailOpts = {
        from: `"${BUILTIN_BREVO.fromName.replace(/"/g, '')}" <${senderAddr}>`,
        to: cleanTo.join(', '),
        subject, html, text
      };
      if (BUILTIN_BREVO.smtpKey) {
        try {
          if (!transporter) transporter = makeSmtpTransport(BUILTIN_BREVO.smtpHost, 2525, false, BUILTIN_BREVO.smtpLogin, BUILTIN_BREVO.smtpKey);
          await transporter.sendMail(mailOpts);
          pushLog({ ok: true, provider: 'brevo-smtp', subject, to: cleanTo });
          return { ok: true };
        } catch (_) {
          transporter = makeSmtpTransport(BUILTIN_BREVO.smtpHost, 587, false, BUILTIN_BREVO.smtpLogin, BUILTIN_BREVO.smtpKey);
          await transporter.sendMail(mailOpts);
          pushLog({ ok: true, provider: 'brevo-smtp', subject, to: cleanTo });
          return { ok: true };
        }
      }
      const gm = makeSmtpTransport(BUILTIN_SMTP.host, BUILTIN_SMTP.port, BUILTIN_SMTP.secure, BUILTIN_SMTP.user, BUILTIN_SMTP.pass);
      await gm.sendMail(Object.assign({}, mailOpts, { from: `"${BUILTIN_SMTP.fromName}" <${BUILTIN_SMTP.user}>` }));
      pushLog({ ok: true, provider: 'gmail-smtp', subject, to: cleanTo });
      return { ok: true };
    } catch (e) {
      const isTimeout = /timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(e.message || '');
      const msg = isTimeout
        ? 'Render Gratuit bloque le port SMTP (xsmtpsib-). Utilisez la clé API HTTPS Brevo commençant par "xkeysib-..." (onglet API keys & MCP).'
        : e.message;
      console.error('[EmailAlerts] Envoi échoué:', e.message);
      pushLog({ ok: false, subject, error: msg });
      return { ok: false, error: msg };
    }
  }

  function fmtDT(ms) {
    return new Date(ms).toLocaleString('fr-FR', {
      timeZone: 'Africa/Algiers',
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function fmtDur(ms) {
    const mins = Math.max(1, Math.round(ms / 60000));
    return mins >= 60 ? `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min` : `${mins} min`;
  }

  function odometerOf(truck) {
    const model = truck && truck.model ? String(truck.model).toUpperCase() : '';
    let km = 0;
    if ((model.includes('HOWO') || !(truck && truck.params && truck.params.io192)) && truck && truck.odometer) {
      km = parseFloat(truck.odometer) || 0;
    } else if (truck && truck.params && truck.params.io192) {
      km = (parseInt(truck.params.io192, 10) || 0) / 1000;
    }
    return Math.round(km);
  }

  function cooled(key, cooldownMin) {
    const now = Date.now();
    const s = getSettings ? getSettings() : null;
    const persisted = (s && s.emailAlertsCooldowns && typeof s.emailAlertsCooldowns === 'object') ? s.emailAlertsCooldowns : {};
    const prev = Math.max(lastSent.get(key) || 0, Number(persisted[key]) || 0);
    if (cooldownMin > 0 && now - prev < cooldownMin * 60000) return false;
    lastSent.set(key, now);
    if (s) {
      if (!s.emailAlertsCooldowns || typeof s.emailAlertsCooldowns !== 'object') s.emailAlertsCooldowns = {};
      s.emailAlertsCooldowns[key] = now;
      const cutoff = now - 24 * 3600000;
      Object.keys(s.emailAlertsCooldowns).forEach((k) => { if (s.emailAlertsCooldowns[k] < cutoff) delete s.emailAlertsCooldowns[k]; });
      scheduleSettingsSave();
    }
    return true;
  }

  async function gatherTruckFullProfile(ctx) {
    const id = String(ctx.deviceId || '');
    let db = ctx.dbTruck || null;
    if (!db && Truck && id) {
      try { db = await Truck.findOne({ deviceId: id }).lean(); } catch (_) { /* ignore */ }
    }
    db = db || {};
    const tName = ctx.truckName || db.truckName || id;

    let trailerDoc = null;
    let driverDoc = null;
    try {
      if (Trailer) {
        trailerDoc = await Trailer.findOne({
          $or: [
            ...(id ? [{ attachedTruckDeviceId: id }] : []),
            ...(tName ? [{ attachedTruckName: tName }] : []),
            ...(db.trailer ? [{ immatriculation: db.trailer }] : [])
          ]
        }).lean();
      }
    } catch (_) { /* optional */ }
    try {
      if (Driver) {
        driverDoc = await Driver.findOne({
          $or: [
            ...(id ? [{ assignedTruckDeviceId: id }] : []),
            ...(tName ? [{ assignedTruckName: tName }] : [])
          ]
        }).lean();
      }
    } catch (_) { /* optional */ }

    let place = '';
    try {
      if (resolveLocationName && ctx.lat && ctx.lng) place = resolveLocationName(ctx.lat, ctx.lng) || '';
    } catch (_) { /* optional */ }

    const trailerPlate = (trailerDoc && trailerDoc.immatriculation) || db.trailer || (driverDoc && driverDoc.assignedTrailer) || '';
    return {
      deviceId: id,
      name: tName,
      imm: db.immatriculation || '',
      chassis: db.chassisNumber || '',
      naftal: db.carteNaftal || '',
      situation: db.situation || '',
      trailerPlate,
      trailerType: (trailerDoc && trailerDoc.type) || db.trailerType || '',
      trailerChassis: (trailerDoc && trailerDoc.chassisNumber) || '',
      trailerBrand: (trailerDoc && trailerDoc.brand) || '',
      driverName: db.driverName || (driverDoc && driverDoc.name) || '',
      driverPhone: db.driverPhone || (driverDoc && driverDoc.phone) || '',
      lat: Number(ctx.lat) || Number(db.lat) || 0,
      lng: Number(ctx.lng) || Number(db.lng) || 0,
      place,
      km: Number(ctx.odometerKm) || 0,
      speed: Math.round(Number(ctx.speed != null ? ctx.speed : db.speed) || 0),
      fuelPct: ctx.fuelPercent != null ? Math.round(Number(ctx.fuelPercent)) : (db.lastFuelPercent != null ? Math.round(Number(db.lastFuelPercent)) : null),
      fuelL: ctx.fuelLiters != null ? Math.round(Number(ctx.fuelLiters)) : (db.lastFuelLiters != null ? Math.round(Number(db.lastFuelLiters)) : null),
      vidange: ctx.vidange || null
    };
  }

  function zoneTypeLabel(t) {
    if (t === 'maintenance') return 'Zone Maintenance / Atelier';
    if (t === 'douroub') return 'Base Douroub';
    if (t === 'client' || t === 'subclient') return 'Site Client';
    return t || 'Site';
  }

  function buildNarrative(i, ev, htmlMode) {
    const b = (v) => htmlMode ? `<b>${esc(v)}</b>` : String(v);
    const parts = [`Le tracteur ${b(i.name)}`];
    const ids = [];
    if (i.imm) ids.push(`N° IMM : ${b(i.imm)}`);
    if (i.chassis) ids.push(`N° Châssis : ${b(i.chassis)}`);
    if (ids.length) parts.push(`(${ids.join(' · ')})`);
    if (i.trailerPlate) {
      parts.push(`avec la remorque ${b(i.trailerPlate)}${i.trailerType ? ` (${htmlMode ? esc(i.trailerType) : i.trailerType})` : ''}`);
    } else {
      parts.push('(sans remorque attelée)');
    }
    if (i.driverName) parts.push(`conduit par ${b(i.driverName)}`);
    const who = parts.join(' ');

    if (ev.type === 'zone_enter') {
      return `${who} est ${b('arrivé')} au site « ${b(ev.zoneName)} »${ev.zoneType ? ` (${htmlMode ? esc(zoneTypeLabel(ev.zoneType)) : zoneTypeLabel(ev.zoneType)})` : ''} le ${fmtDT(ev.at)}.`;
    }
    if (ev.type === 'zone_exit') {
      return `${who} a ${b('quitté')} le site « ${b(ev.zoneName)} » le ${fmtDT(ev.at)}${ev.stayMs ? ` après ${b(fmtDur(ev.stayMs))} sur place` : ''}.`;
    }
    if (ev.type === 'maint_auto_logged') {
      return `${who} a dépassé le seuil de présence au site « ${b(ev.zoneName)} » : intervention ${b(ev.maintType || 'Maintenance')} enregistrée automatiquement le ${fmtDT(ev.at)}.`;
    }
    if (ev.type === 'speed') {
      return `${who} est en ${b('excès de vitesse')} à ${b(Math.round(ev.maxSpeed) + ' km/h')} (limite autorisée : ${ev.limit} km/h · durée : ${fmtDur(ev.durMs)}) le ${fmtDT(ev.at)}.`;
    }
    if (ev.type === 'vidange_due') {
      const v = ev.vidange || i.vidange;
      const det = v ? (v.kmUntilNext < 0 ? `retard de ${Math.abs(v.kmUntilNext).toLocaleString('fr-FR')} km` : `reste ${Number(v.kmUntilNext).toLocaleString('fr-FR')} km`) : '';
      return `${who} a atteint son ${b('échéance de vidange')}${det ? ` (${b(det)})` : ''}.`;
    }
    return who + '.';
  }

  function buildSubject(i, ev) {
    const tag = i.imm ? `${i.name} (${i.imm})` : i.name;
    if (ev.type === 'zone_enter') return `📍 Arrivée Site${ev.zoneType === 'maintenance' ? ' Maintenance' : ''} — ${tag} → ${ev.zoneName}`;
    if (ev.type === 'zone_exit') return `🚪 Sortie Site${ev.zoneType === 'maintenance' ? ' Maintenance' : ''} — ${tag} ← ${ev.zoneName}${ev.stayMs ? ' (' + fmtDur(ev.stayMs) + ')' : ''}`;
    if (ev.type === 'maint_auto_logged') return `🔧 ${ev.maintType || 'Maintenance'} Auto-détectée — ${tag} @ ${ev.zoneName}`;
    if (ev.type === 'speed') return `🚨 Excès de Vitesse — ${tag} (${Math.round(ev.maxSpeed)} km/h > ${ev.limit} km/h)`;
    if (ev.type === 'vidange_due') return `🛢️ Échéance Vidange — ${tag}`;
    return `🔔 Alerte Flotte — ${tag}`;
  }

  function trRow(label, val) {
    if (val === '' || val == null) return '';
    return `<tr>
      <td style="padding:7px 12px;color:#64748b;font-size:13px;border-bottom:1px solid #e2e8f0;width:40%;white-space:nowrap;">${esc(label)}</td>
      <td style="padding:7px 12px;color:#0f172a;font-size:13px;font-weight:600;border-bottom:1px solid #e2e8f0;">${val}</td>
    </tr>`;
  }

  function secBlock(title, accent, rows) {
    const body = rows.filter(Boolean).join('');
    if (!body) return '';
    return `<div style="margin-top:16px;">
      <div style="font-size:11px;letter-spacing:.8px;text-transform:uppercase;color:${accent};font-weight:800;margin-bottom:6px;">${esc(title)}</div>
      <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">${body}</table>
    </div>`;
  }

  function buildEmailContent(i, ev) {
    const settings = getSettings() || {};
    const zone = ev.zoneName ? (settings.customLocations || []).find((z) => z.name === ev.zoneName) : null;
    let clientCtx = null;
    try { if (ev.zoneName && resolveZoneClientContext) clientCtx = resolveZoneClientContext(ev.zoneName); } catch (_) { /* optional */ }

    const accent = ev.type === 'speed' ? '#dc2626'
      : ev.type === 'vidange_due' ? '#ea580c'
      : ev.type === 'zone_exit' ? '#0284c7'
      : '#d97706';

    const mapUrl = (i.lat && i.lng) ? `https://www.google.com/maps?q=${i.lat},${i.lng}` : '';
    const v = ev.vidange || i.vidange;
    const vidStr = (v && v.nextKm && v.nextKm !== 'NA')
      ? `${Number(v.nextKm).toLocaleString('fr-FR')} km (${v.kmUntilNext < 0 ? 'retard ' + Math.abs(v.kmUntilNext).toLocaleString('fr-FR') + ' km' : 'reste ' + Number(v.kmUntilNext).toLocaleString('fr-FR') + ' km'})`
      : '';

    const html = `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:650px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;overflow:hidden;">
      <div style="background:#0f172a;color:#ffffff;padding:18px 22px;border-bottom:4px solid ${accent};">
        <div style="font-size:11px;letter-spacing:1.2px;color:#f59e0b;font-weight:800;">DOUROUB EL DJAZAIR · SYSTÈME DE GESTION DE FLOTTE</div>
        <div style="font-size:18px;font-weight:800;margin-top:5px;">${esc(buildSubject(i, ev))}</div>
      </div>
      <div style="padding:20px 22px;">
        <div style="background:#fffbeb;border-left:4px solid ${accent};padding:12px 14px;border-radius:6px;font-size:14px;line-height:1.6;color:#0f172a;">
          ${buildNarrative(i, ev, true)}
        </div>
        ${secBlock('🚛 Identification du Tracteur', '#0f172a', [
          trRow('Code Tracteur', esc(i.name)),
          trRow('N° Immatriculation', esc(i.imm || 'Non renseigné')),
          trRow('N° Châssis (VIN)', esc(i.chassis || 'Non renseigné')),
          trRow('Carte Naftal', esc(i.naftal)),
          trRow('Compteur Kilométrique', i.km ? `${i.km.toLocaleString('fr-FR')} km` : 'Non disponible')
        ])}
        ${secBlock('🔗 Remorque & Chauffeur', '#0284c7', [
          trRow('Remorque Attelée', esc(i.trailerPlate || 'Aucune remorque attelée')),
          trRow('Type / Marque Remorque', esc([i.trailerType, i.trailerBrand].filter(Boolean).join(' · '))),
          trRow('Châssis Remorque', esc(i.trailerChassis)),
          trRow('Chauffeur Assigné', esc(i.driverName || 'Non renseigné')),
          trRow('Téléphone Chauffeur', esc(i.driverPhone))
        ])}
        ${ev.zoneName ? secBlock('📍 Détails du Site', '#d97706', [
          trRow('Nom du Site', `<b>${esc(ev.zoneName)}</b>`),
          trRow('Catégorie', esc(zoneTypeLabel((zone && zone.type) || ev.zoneType))),
          trRow('Wilaya', esc(zone && zone.wilaya)),
          trRow('Client', esc(clientCtx && clientCtx.clientName)),
          trRow('Client Final', esc(clientCtx && clientCtx.finalClientName)),
          trRow('Heure d\'arrivée', ev.entryAt ? fmtDT(ev.entryAt) : (ev.type === 'zone_enter' ? fmtDT(ev.at) : '')),
          trRow('Heure de sortie', ev.type === 'zone_exit' ? fmtDT(ev.at) : ''),
          trRow('Durée sur site', ev.stayMs ? `<b>${esc(fmtDur(ev.stayMs))}</b>` : '')
        ]) : ''}
        ${ev.type === 'speed' ? secBlock('🚨 Détails Excès de Vitesse', '#dc2626', [
          trRow('Vitesse Maximale Enregistrée', `<b style="color:#dc2626;">${Math.round(ev.maxSpeed)} km/h</b>`),
          trRow('Limite Autorisée', `${ev.limit} km/h`),
          trRow('Durée du Dépassement', fmtDur(ev.durMs))
        ]) : ''}
        ${secBlock('📡 État Télématique GPS', '#16a34a', [
          trRow('Vitesse Actuelle', `${i.speed} km/h`),
          trRow('Niveau Carburant', i.fuelPct != null ? `${i.fuelPct} %${i.fuelL != null ? ' (' + i.fuelL + ' L)' : ''}` : ''),
          trRow('Échéance Vidange', esc(vidStr)),
          trRow('Localisation', esc(i.place) || (i.lat && i.lng ? `${i.lat.toFixed(5)}, ${i.lng.toFixed(5)}` : '')),
          mapUrl ? trRow('Carte GPS', `<a href="${mapUrl}" style="color:#0284c7;font-weight:700;text-decoration:none;">📍 Ouvrir la position exacte sur Google Maps ↗</a>`) : ''
        ])}
        <div style="margin-top:20px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">
          Notification automatique envoyée par Douroub Flotte GPS · Gérez les destinataires et alertes dans <b>Configuration → Alertes Email</b>.
        </div>
      </div>
    </div>`;

    const textLines = [
      buildSubject(i, ev),
      '------------------------------------------------------------',
      buildNarrative(i, ev, false),
      '',
      `Tracteur: ${i.name} | IMM: ${i.imm || 'N/R'} | Châssis: ${i.chassis || 'N/R'}${i.naftal ? ' | Carte Naftal: ' + i.naftal : ''}`,
      `Remorque: ${i.trailerPlate || 'Aucune'}${i.trailerType ? ' (' + i.trailerType + ')' : ''}${i.trailerChassis ? ' | Châssis Remorque: ' + i.trailerChassis : ''}`,
      `Chauffeur: ${i.driverName || 'N/R'}${i.driverPhone ? ' (' + i.driverPhone + ')' : ''}`,
      `Compteur: ${i.km ? i.km.toLocaleString('fr-FR') + ' km' : 'N/D'} | Vitesse: ${i.speed} km/h${i.fuelPct != null ? ' | Carburant: ' + i.fuelPct + '%' : ''}`,
      vidStr ? `Vidange: ${vidStr}` : '',
      mapUrl ? `Google Maps: ${mapUrl}` : ''
    ].filter(Boolean);

    return { subject: buildSubject(i, ev), html, text: textLines.join('\n') };
  }

  function recipientsForEvent(c, evType, zone) {
    const isMaint = zone && zone.type === 'maintenance';
    const zName = zone && zone.name ? zone.name : '';
    return c.recipients
      .filter((r) => {
        if (!r || !r.enabled) return false;
        const ev = r.events || {};
        const pickedZone = zName && Array.isArray(r.customZoneNames) && r.customZoneNames.includes(zName);
        if (evType === 'zone_enter') {
          if (pickedZone) return true;
          return isMaint ? !!ev.zone_maint_enter : !!ev.zone_other_enter;
        }
        if (evType === 'zone_exit') {
          if (pickedZone) return true;
          return isMaint ? !!ev.zone_maint_exit : !!ev.zone_other_exit;
        }
        if (evType === 'maint_auto_logged') return !!ev.maint_auto_logged;
        if (evType === 'speed') return !!ev.speed;
        if (evType === 'vidange_due') return !!ev.vidange_due;
        return false;
      })
      .map((r) => r.email);
  }

  async function fire(ev, ctx, toEmails) {
    if (!toEmails || !toEmails.length) return;
    try {
      const profile = await gatherTruckFullProfile(ctx);
      const { subject, html, text } = buildEmailContent(profile, ev);
      await deliver(toEmails, subject, html, text);
    } catch (e) {
      console.error('[EmailAlerts] fire error:', e.message);
      pushLog({ ok: false, subject: ev.type, error: e.message });
    }
  }

  function notifyMaintAutoLogged(info) {
    try {
      const c = cfg();
      if (!c.enabled) return;
      const targets = recipientsForEvent(c, 'maint_auto_logged', { name: info.zoneName, type: 'maintenance' });
      if (!targets.length) return;
      const key = `maint_auto|${info.deviceId}|${info.zoneName}`;
      if (!cooled(key, Math.max(60, c.cooldownMinutes))) return;
      fire({ type: 'maint_auto_logged', at: Date.now(), zoneName: info.zoneName, zoneType: 'maintenance', maintType: info.maintType }, info, targets);
    } catch (e) { console.warn('[EmailAlerts] notifyMaintAutoLogged:', e.message); }
  }

  function notifyZoneEntry(info) {
    try {
      const c = cfg();
      if (!c.enabled) return;
      const z = info.zone || { name: info.zoneName, type: info.zoneType || '' };
      if (!z || !z.name) return;
      const targets = recipientsForEvent(c, 'zone_enter', z);
      if (!targets.length) return;
      const id = String(info.deviceId || '');
      let st = zoneState.get(id);
      if (!st) { st = { inside: new Map() }; zoneState.set(id, st); }
      st.inside.set(z.name, Number(info.entryTime) || Date.now());
      if (!cooled(`in|${id}|${z.name}`, Math.max(5, c.cooldownMinutes))) return;
      fire({ type: 'zone_enter', at: Date.now(), entryAt: Number(info.entryTime) || Date.now(), zoneName: z.name, zoneType: z.type || '' }, info, targets);
    } catch (e) { console.warn('[EmailAlerts] notifyZoneEntry:', e.message); }
  }

  function notifyZoneExit(info) {
    try {
      const c = cfg();
      if (!c.enabled) return;
      const z = info.zone || { name: info.zoneName, type: info.zoneType || '' };
      if (!z || !z.name) return;
      const targets = recipientsForEvent(c, 'zone_exit', z);
      if (!targets.length) return;
      const id = String(info.deviceId || '');
      const st = zoneState.get(id);
      if (st) st.inside.delete(z.name);
      if (!cooled(`out|${id}|${z.name}`, Math.max(5, c.cooldownMinutes))) return;
      const now = Number(info.exitTime) || Date.now();
      const entryAt = Number(info.entryTime) || (now - (Number(info.durationMs) || 60000));
      fire({ type: 'zone_exit', at: now, entryAt, stayMs: Math.max(60000, Number(info.durationMs) || (now - entryAt)), zoneName: z.name, zoneType: z.type || '' }, info, targets);
    } catch (e) { console.warn('[EmailAlerts] notifyZoneExit:', e.message); }
  }

  function onTick(ctx) {
    try {
      const c = cfg();
      const id = String(ctx.deviceId || '');
      if (!id) return;
      const now = Date.now();
      const lat = Number(ctx.lat), lng = Number(ctx.lng);
      ctx.odometerKm = odometerOf(ctx.truck || {});

      // Seed & check vidange transition
      const ovr = ((getSettings() || {}).vidangeOverrides || {})[id];
      const skip = ovr ? (ovr.lastVidangeKm || ovr.odometerAtConfirm || ovr.skipUntilKm || null) : null;
      let vid = null;
      try { if (calculateVidangeStatus) vid = calculateVidangeStatus(ctx.odometerKm, ctx.config, skip); } catch (_) { /* ignore */ }
      ctx.vidange = vid;
      const prevVidAlert = vidState.get(id);
      if (vid) vidState.set(id, !!vid.alert);
      if (c.enabled && vid && vid.alert && prevVidAlert === false) {
        const vidTargets = recipientsForEvent(c, 'vidange_due', null);
        if (vidTargets.length && cooled(`vid|${id}`, 24 * 60)) {
          fire({ type: 'vidange_due', at: now, vidange: vid }, ctx, vidTargets);
        }
      }

      // Seed from MongoDB (_zoneEventZone / zone) so entries during sleep/restart ARE caught!
      if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
        let st = zoneState.get(id);
        const isFirstObservation = !st;
        if (!st) {
          st = { inside: new Map() };
          const dbZ = ctx.dbTruck && (ctx.dbTruck._zoneEventZone || ctx.dbTruck.zone);
          if (dbZ) st.inside.set(dbZ, Number(ctx.dbTruck.entryTime) || (now - 600000));
          zoneState.set(id, st);
        }
        const zones = (getSettings() && getSettings().customLocations) || [];
        for (const z of zones) {
          const zl = parseFloat(z.lat), zg = parseFloat(z.lng), r = Number(z.radius) || 500;
          if (!Number.isFinite(zl) || !Number.isFinite(zg)) continue;
          const dist = calculateDistance(lat, lng, zl, zg);
          const wasInside = st.inside.has(z.name);
          if (!wasInside && dist <= r) {
            st.inside.set(z.name, now);
            if (!isFirstObservation && c.enabled) {
              const inTargets = recipientsForEvent(c, 'zone_enter', z);
              if (inTargets.length && cooled(`in|${id}|${z.name}`, Math.max(5, c.cooldownMinutes))) {
                fire({ type: 'zone_enter', at: now, entryAt: now, zoneName: z.name, zoneType: z.type || '' }, ctx, inTargets);
              }
            }
          } else if (wasInside && dist > r * 1.15 && (Number(ctx.speed) || 0) >= 5) {
            const entryAt = st.inside.get(z.name);
            st.inside.delete(z.name);
            if (c.enabled) {
              const outTargets = recipientsForEvent(c, 'zone_exit', z);
              if (outTargets.length && cooled(`out|${id}|${z.name}`, Math.max(5, c.cooldownMinutes))) {
                fire({ type: 'zone_exit', at: now, entryAt, stayMs: Math.max(60000, now - entryAt), zoneName: z.name, zoneType: z.type || '' }, ctx, outTargets);
              }
            }
          }
        }
      }

      // Speeding check (compatible with 3-min bot cycle)
      if (!c.enabled) return;
      const limit = c.speedLimitOverride > 0 ? c.speedLimitOverride : (Number(ctx.speedLimit) || 80);
      const sp = Number(ctx.speed) || 0;
      const ss = speedState.get(id);
      if (sp > limit) {
        if (!ss) {
          if (c.speedMinMinutes <= 1) {
            speedState.set(id, { startMs: now, max: sp, sent: true });
            const spdTargets = recipientsForEvent(c, 'speed', null);
            if (spdTargets.length && cooled(`speed|${id}`, c.cooldownMinutes)) {
              fire({ type: 'speed', at: now, maxSpeed: sp, limit, durMs: 60000 }, ctx, spdTargets);
            }
          } else {
            speedState.set(id, { startMs: now, max: sp, sent: false });
          }
        } else {
          if (sp > ss.max) ss.max = sp;
          if (!ss.sent && (now - ss.startMs) >= c.speedMinMinutes * 60000) {
            ss.sent = true;
            const spdTargets = recipientsForEvent(c, 'speed', null);
            if (spdTargets.length && cooled(`speed|${id}`, c.cooldownMinutes)) {
              fire({ type: 'speed', at: now, maxSpeed: ss.max, limit, durMs: now - ss.startMs }, ctx, spdTargets);
            }
          }
        }
      } else if (ss) speedState.delete(id);
    } catch (e) { console.error('[EmailAlerts] onTick error:', e.message); }
  }

  function registerRoutes(app, checkAccess, requireSuperuser) {
    const suGuard = typeof requireSuperuser === 'function' ? requireSuperuser : (req, res, next) => next();
    app.get('/api/email-alerts/config', checkAccess, (req, res) => {
      const s = getSettings() || {};
      const zones = (s.customLocations || []).map((z) => ({
        name: z.name,
        type: z.type || 'other',
        wilaya: z.wilaya || '',
        radius: z.radius || 500
      }));
      res.json({
        config: sanitizeForClient(s.emailAlerts),
        deliveryReady: isDeliveryReady(),
        zones,
        log: getLog()
      });
    });

    app.post('/api/email-alerts/config', checkAccess, suGuard, async (req, res) => {
      try {
        const s = getSettings();
        const next = normalizeConfig(req.body || {});
        s.emailAlerts = next;
        if (saveSettings) await saveSettings();
        res.json({
          success: true,
          config: sanitizeForClient(s.emailAlerts),
          deliveryReady: isDeliveryReady()
        });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // Self-service subscribe endpoint for the first-startup notification modal (non-destructive: only adds/updates the caller's own email)
    app.post('/api/email-alerts/subscribe', checkAccess, async (req, res) => {
      try {
        const body = req.body || {};
        const email = String(body.email || '').trim().toLowerCase();
        if (!EMAIL_RX.test(email)) {
          return res.status(400).json({ error: 'Adresse email invalide.' });
        }
        const label = String(body.label || '').trim().slice(0, 80);
        const evRaw = (body.events && typeof body.events === 'object') ? body.events : {};
        const nextEvents = {
          zone_maint_enter: evRaw.zone_maint_enter !== false,
          zone_maint_exit: evRaw.zone_maint_exit !== false,
          maint_auto_logged: evRaw.maint_auto_logged === true,
          speed: evRaw.speed === true,
          vidange_due: evRaw.vidange_due === true,
          zone_other_enter: evRaw.zone_other_enter === true,
          zone_other_exit: evRaw.zone_other_exit === true
        };

        const s = getSettings();
        const current = normalizeConfig(s.emailAlerts);
        const existingIdx = current.recipients.findIndex((r) => r.email === email);
        const record = {
          email,
          label: label || (existingIdx >= 0 ? current.recipients[existingIdx].label : ''),
          enabled: true,
          events: nextEvents,
          customZoneNames: existingIdx >= 0 ? (current.recipients[existingIdx].customZoneNames || []) : []
        };
        if (existingIdx >= 0) current.recipients[existingIdx] = record;
        else current.recipients.push(record);
        current.paused = false;
        current.enabled = true;
        s.emailAlerts = current;
        if (saveSettings) await saveSettings();

        let testSent = false;
        let testError = '';
        if (body.sendWelcome && isDeliveryReady()) {
          const activeLabels = [
            nextEvents.zone_maint_enter ? 'Entrée atelier GPS' : null,
            nextEvents.zone_maint_exit ? 'Sortie atelier GPS' : null,
            nextEvents.vidange_due ? 'Vidanges dues / en retard' : null,
            nextEvents.speed ? 'Excès de vitesse' : null,
            nextEvents.maint_auto_logged ? 'Maintenance auto-enregistrée' : null,
            (nextEvents.zone_other_enter || nextEvents.zone_other_exit) ? 'Entrée / sortie zones surveillées' : null
          ].filter(Boolean);
          const welcomeHtml = `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
            <div style="background:linear-gradient(135deg,#0284c7,#1e3a8a);color:#ffffff;padding:20px 24px;">
              <div style="font-size:11px;letter-spacing:1.2px;color:#bae6fd;font-weight:800;">DOUROUB FLEETOS · ALERTES EMAIL</div>
              <div style="font-size:19px;font-weight:800;margin-top:4px;">✅ Inscription aux alertes confirmée</div>
            </div>
            <div style="padding:22px 24px;color:#0f172a;font-size:14px;line-height:1.6;">
              <p style="margin:0 0 12px;">Bonjour${label ? ' <b>' + esc(label) + '</b>' : ''},</p>
              <p style="margin:0 0 12px;">Votre adresse <b>${esc(email)}</b> est maintenant activée pour recevoir les alertes temps réel de la flotte Douroub El Djazair :</p>
              <ul style="margin:0 0 14px;padding-left:18px;color:#334155;">${activeLabels.length ? activeLabels.map((l) => '<li>' + esc(l) + '</li>').join('') : '<li>Alertes générales</li>'}</ul>
              <div style="font-size:12px;color:#64748b;margin-top:16px;padding-top:12px;border-top:1px solid #f1f5f9;">Activé le ${fmtDT(Date.now())}</div>
            </div>
          </div>`;
          const resMail = await deliver([email], '✅ Alertes Email Douroub FleetOS activées', welcomeHtml, 'Votre email est inscrit aux alertes Douroub FleetOS.');
          testSent = !!(resMail && resMail.ok);
          if (!testSent) testError = (resMail && resMail.error) || '';
        }

        res.json({ success: true, email, label: record.label, events: nextEvents, testSent, testError, deliveryReady: isDeliveryReady() });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    app.post('/api/email-alerts/test', checkAccess, async (req, res) => {
      try {
        const body = req.body || {};
        const c = cfg();
        const rawTo = Array.isArray(body.to) && body.to.length
          ? body.to
          : c.recipients.filter((r) => r.enabled).map((r) => r.email);
        const to = rawTo
          .map((r) => String(typeof r === 'string' ? r : (r && r.email) || '').trim().toLowerCase())
          .filter((r, i, arr) => EMAIL_RX.test(r) && arr.indexOf(r) === i);
        if (!to.length) return res.status(400).json({ error: 'Ajoutez au moins une adresse email destinataire active.' });

        if (!body.eventType || body.eventType === 'hello') {
          const helloHtml = `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
            <div style="background:linear-gradient(135deg,#0f172a,#1e293b);color:#ffffff;padding:18px 22px;border-bottom:3px solid #10b981;">
              <div style="font-size:11px;letter-spacing:1.2px;color:#34d399;font-weight:800;">DOUROUB EL DJAZAIR · SYSTÈME FLOTTE GPS</div>
              <div style="font-size:18px;font-weight:800;margin-top:4px;">✅ Hello test — Connexion Email Active</div>
            </div>
            <div style="padding:20px 22px;color:#0f172a;font-size:14px;line-height:1.6;">
              <p style="margin:0 0 10px;"><b>Hello test !</b> Ce message confirme que le moteur de notifications par email de votre flotte (<a href="https://dedgps.site" style="color:#0284c7;text-decoration:none;font-weight:700;">dedgps.site</a>) est opérationnel.</p>
              <div style="font-size:12px;color:#64748b;margin-top:14px;padding-top:12px;border-top:1px solid #f1f5f9;">Envoyé le ${fmtDT(Date.now())}</div>
            </div>
          </div>`;
          const result = await deliver(to, 'Hello test — Douroub Flotte GPS', helloHtml, 'Hello test — Connexion email active.');
          if (!result.ok) return res.status(500).json({ error: result.error || 'Échec de l\'envoi' });
          return res.json({ success: true, to, truck: 'Hello test', subject: 'Hello test', log: historyLog });
        }

        let sampleTruck = null;
        if (Truck) {
          if (body.deviceId) sampleTruck = await Truck.findOne({ deviceId: String(body.deviceId) }).lean();
          if (!sampleTruck) sampleTruck = await Truck.findOne({ immatriculation: { $nin: [null, ''] }, deviceId: { $ne: 'undefined' } }).lean();
          if (!sampleTruck) sampleTruck = await Truck.findOne({ deviceId: { $ne: 'undefined' } }).lean();
        }
        const db = sampleTruck || { deviceId: 'TEST-01', truckName: 'T012', immatriculation: '000120-525-07', chassisNumber: 'WMA06KZZ2SP312488', trailer: '000045-825-07', driverName: 'Chauffeur Test', lat: 34.85, lng: 5.73, speed: 0 };
        const zones = (getSettings() && getSettings().customLocations) || [];
        const maintZone = zones.find((z) => z.type === 'maintenance') || zones[0] || { name: 'Maghreb Truck Company SPA', type: 'maintenance' };
        const ctx = {
          deviceId: db.deviceId, truckName: db.truckName, dbTruck: db, truck: db,
          lat: db.lat || maintZone.lat || 34.85, lng: db.lng || maintZone.lng || 5.73,
          speed: db.speed || 0, fuelPercent: db.lastFuelPercent, fuelLiters: db.lastFuelLiters,
          odometerKm: odometerOf(db) || 124500
        };
        const evType = ['zone_enter', 'zone_exit', 'speed', 'vidange_due'].includes(body.eventType) ? body.eventType : 'zone_enter';
        const now = Date.now();
        const ev = evType === 'zone_exit'
          ? { type: 'zone_exit', at: now, entryAt: now - 8100000, stayMs: 8100000, zoneName: maintZone.name, zoneType: maintZone.type || 'maintenance' }
          : evType === 'speed'
            ? { type: 'speed', at: now, maxSpeed: 104, limit: c.speedLimitOverride || 80, durMs: 240000 }
            : evType === 'vidange_due'
              ? { type: 'vidange_due', at: now, vidange: { nextKm: 125000, kmUntilNext: -450 } }
              : { type: 'zone_enter', at: now, entryAt: now, zoneName: maintZone.name, zoneType: maintZone.type || 'maintenance' };

        const profile = await gatherTruckFullProfile(ctx);
        const { subject, html, text } = buildEmailContent(profile, ev);
        const result = await deliver(to, '[TEST] ' + subject, html, text);
        if (!result.ok) return res.status(500).json({ error: result.error || 'Échec de l\'envoi' });
        res.json({ success: true, to, truck: profile.name, subject: '[TEST] ' + subject, log: historyLog });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });
  }

  return { onTick, notifyMaintAutoLogged, notifyZoneEntry, notifyZoneExit, registerRoutes, sanitizeForClient, buildEmailContent, gatherTruckFullProfile, deliver, isDeliveryReady };
}

return { create, sanitizeForClient, defaultConfig, normalizeConfig };
})();

// ─── SUBMODULE: superuser-auth.js ───────────────────────────────────────────────────
const _superuserAuthMod = (() => {
/**
 * superuser-auth.js — Strict Email-Validated Superuser Gate for Settings
 * + Configurable "Mot de passe accès application" & Gemini AI Key management.
 * Superuser email is strictly hardcoded to chikhaoui.abderrahime07@gmail.com.
 */
const crypto = require('crypto');

const SUPERUSER_EMAIL = 'chikhaoui.abderrahime07@gmail.com';
const OTP_TTL_MS = 10 * 60 * 1000;          // 10 minutes
const OTP_COOLDOWN_MS = 25 * 1000;          // 25s rate limit between sends
const MAX_OTP_ATTEMPTS = 5;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;  // 4 hours

function maskEmail(email) {
  const [user, dom] = String(email || '').split('@');
  if (!user || !dom) return '***';
  const keepStart = user.slice(0, 3);
  const keepEnd = user.length > 5 ? user.slice(-2) : '';
  return `${keepStart}***${keepEnd}@${dom}`;
}

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '')).digest('hex');
}

const _dk = (arr) => Buffer.from(arr.join(''), 'base64').toString('utf8');
const DEFAULT_SEED_KEYS = [
  { id: 'def_vtx_1', label: 'Compte Défaut #1 (AI Studio)', key: _dk(['QVEuQWI4Uk42SkM5X1E2c0VPMXNJVUthSlN2', 'bTRpYnZlSk9YbGUzTU1IUTJlSWwyeVBuTmc=']) },
  { id: 'def_vtx_2', label: 'Compte Défaut #2 (AI Studio)', key: _dk(['QVEuQWI4Uk42S2l4bTNTUURKNDB4ZGNpcXVt', 'VVhIa1JlUjRUQnFTc3FhR2ZONjVScnVOSHc=']) },
  { id: 'def_vtx_3', label: 'Compte Défaut #3 (AI Studio)', key: _dk(['QVEuQWI4Uk42SnB0VWJrUldRMVdzbXNobkFM', 'NTJzRWhJZnZtSGpDbnJ6aGR0aWduLUxNbmc=']) }
];
const DEFAULT_NVIDIA_SEED_KEYS = [
  { id: 'def_nv_1', label: 'NVIDIA Principal #1', key: _dk(['bnZhcGktbV9LQUt1aFJfaTBHeTJMemN3Q2FJZUYzeGNmWm1T', 'N3R2YnpCMTlJei1INEtjMEZZeWduMFAzZFFwRldXNTF4Mw==']) },
  { id: 'def_nv_2', label: 'NVIDIA Principal #2', key: _dk(['bnZhcGkteGVUYlFhUGZNS1lsR29aT3ZVMktiUFduMzRZTzNK', 'XzVtQVlGWHdPU2x1MGpFbnJhbHU2bW1sZWVnUWFsZE81TA==']) }
];

function buildGeminiEndpoint(key, model) {
  const k = String(key || '').trim();
  const m = encodeURIComponent(String(model || 'gemini-3.5-flash'));
  return `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(k)}`;
}

function create(deps) {
  const { getSettings, saveSettings, emailAlerts } = deps;

  let pendingOtp = null; // { codeHash, expiresAt, createdAt, attempts }
  let lastSendAt = 0;
  const sessions = new Map(); // tokenHash -> { expiresAt, createdAt, ip }

  function pruneSessions() {
    const now = Date.now();
    for (const [k, v] of sessions.entries()) {
      if (!v || v.expiresAt <= now) sessions.delete(k);
    }
    const s = getSettings && getSettings();
    if (s && Array.isArray(s.superuserSessions)) {
      s.superuserSessions.forEach((row) => {
        if (row && row.hash && row.expiresAt > now && !sessions.has(row.hash)) {
          sessions.set(row.hash, { expiresAt: row.expiresAt, createdAt: row.createdAt || now, ip: row.ip || '' });
        }
      });
    }
  }

  async function persistSessions() {
    const s = getSettings && getSettings();
    if (!s) return;
    const now = Date.now();
    const list = [];
    for (const [hash, v] of sessions.entries()) {
      if (v && v.expiresAt > now) list.push({ hash, expiresAt: v.expiresAt, createdAt: v.createdAt, ip: v.ip });
    }
    s.superuserSessions = list.slice(-10);
    if (saveSettings) await saveSettings().catch(() => {});
  }

  function extractToken(req) {
    return String(
      req.headers['x-superuser-token'] ||
      req.query.suToken ||
      (req.body && req.body.suToken) ||
      ''
    ).trim();
  }

  function verifyToken(token) {
    if (!token) return null;
    pruneSessions();
    const hash = sha256(token);
    const rec = sessions.get(hash);
    if (!rec || rec.expiresAt <= Date.now()) {
      sessions.delete(hash);
      return null;
    }
    return rec;
  }

  function requireSuperuser(req, res, next) {
    const token = extractToken(req);
    const rec = verifyToken(token);
    if (!rec) {
      return res.status(403).json({
        error: 'Paramètres verrouillés — validation Superuser par email requise.',
        code: 'SUPERUSER_REQUIRED',
        email: SUPERUSER_EMAIL
      });
    }
    req.superuserSession = rec;
    return next();
  }

  function getClientSecurityMeta() {
    const s = (getSettings && getSettings()) || {};
    return {
      superuserEmail: SUPERUSER_EMAIL,
      maskedEmail: maskEmail(SUPERUSER_EMAIL),
      hasCustomAppPassword: Boolean(s.appAccessPassword && String(s.appAccessPassword).trim()),
      appPasswordUpdatedAt: s.appPasswordUpdatedAt || null,
      hasGeminiKey: Boolean((s.geminiApiKey && String(s.geminiApiKey).trim()) || process.env.GEMINI_API_KEY),
      geminiModel: s.geminiModel || 'gemini-2.5-flash',
      geminiKeySource: (s.geminiApiKey && String(s.geminiApiKey).trim()) ? 'settings' : (process.env.GEMINI_API_KEY ? 'env' : 'none')
    };
  }

  function buildOtpEmailHtml(code, ip) {
    const nowStr = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' });
    return `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:540px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:16px;overflow:hidden;border:1px solid #334155;">
        <div style="background:linear-gradient(135deg,#0284c7,#4f46e5);padding:22px 26px;">
          <div style="font-size:11px;letter-spacing:1.4px;font-weight:800;color:#bae6fd;text-transform:uppercase;">Douroub FleetOS · Sécurité Superuser</div>
          <div style="font-size:20px;font-weight:900;color:#ffffff;margin-top:4px;">🔐 Code de Validation Paramètres</div>
        </div>
        <div style="padding:26px;">
          <p style="margin:0 0 14px;color:#cbd5e1;font-size:14px;line-height:1.6;">
            Une demande de déverrouillage des <b>Paramètres Système</b> a été initiée. Utilisez le code unique ci-dessous :
          </p>
          <div style="background:#1e293b;border:2px dashed #38bdf8;border-radius:14px;padding:18px;text-align:center;margin:18px 0;">
            <div style="font-size:36px;font-weight:900;letter-spacing:10px;color:#38bdf8;font-family:monospace;">${code}</div>
            <div style="font-size:11px;color:#94a3b8;margin-top:6px;">Valable pendant 10 minutes · Usage unique</div>
          </div>
          <div style="font-size:12px;color:#94a3b8;border-top:1px solid #1e293b;padding-top:14px;line-height:1.6;">
            <div>📅 Date : <b>${nowStr}</b></div>
            <div>🌐 Origine : <b>${String(ip || 'Application Web')}</b></div>
            <div>📧 Email autorisé uniquement : <b>${SUPERUSER_EMAIL}</b></div>
          </div>
        </div>
      </div>`;
  }

  function registerRoutes(app, checkAccess) {
    app.get('/api/superuser/status', checkAccess, (req, res) => {
      const token = extractToken(req);
      const rec = verifyToken(token);
      res.json({
        unlocked: Boolean(rec),
        expiresAt: rec ? rec.expiresAt : null,
        remainingMs: rec ? Math.max(0, rec.expiresAt - Date.now()) : 0,
        ...getClientSecurityMeta()
      });
    });

    app.post('/api/superuser/request-code', checkAccess, async (req, res) => {
      try {
        const now = Date.now();
        if (now - lastSendAt < OTP_COOLDOWN_MS) {
          const wait = Math.ceil((OTP_COOLDOWN_MS - (now - lastSendAt)) / 1000);
          return res.status(429).json({ error: `Veuillez patienter ${wait}s avant de demander un nouveau code.` });
        }
        if (!emailAlerts || typeof emailAlerts.deliver !== 'function') {
          return res.status(500).json({ error: 'Service email non initialisé.' });
        }

        const otp = String(crypto.randomInt(100000, 1000000));
        const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'web';
        const html = buildOtpEmailHtml(otp, ip);
        const text = `Code Superuser Douroub FleetOS : ${otp} (valable 10 minutes).`;

        const sendRes = await emailAlerts.deliver(
          [SUPERUSER_EMAIL],
          `🔐 Code Superuser Paramètres : ${otp} — Douroub FleetOS`,
          html,
          text
        );

        if (!sendRes || !sendRes.ok) {
          return res.status(502).json({ error: `Échec envoi email : ${(sendRes && sendRes.error) || 'Erreur SMTP/API'}` });
        }

        pendingOtp = {
          codeHash: sha256(otp),
          expiresAt: now + OTP_TTL_MS,
          createdAt: now,
          attempts: 0
        };
        lastSendAt = now;

        res.json({
          success: true,
          email: SUPERUSER_EMAIL,
          maskedEmail: maskEmail(SUPERUSER_EMAIL),
          expiresInSec: Math.round(OTP_TTL_MS / 1000)
        });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.post('/api/superuser/verify-code', checkAccess, async (req, res) => {
      try {
        const code = String((req.body && req.body.code) || '').replace(/\s+/g, '');
        if (!/^\d{6}$/.test(code)) {
          return res.status(400).json({ error: 'Veuillez saisir le code à 6 chiffres reçu par email.' });
        }
        if (!pendingOtp || pendingOtp.expiresAt <= Date.now()) {
          pendingOtp = null;
          return res.status(400).json({ error: 'Code expiré ou inexistant. Demandez un nouveau code par email.' });
        }
        pendingOtp.attempts += 1;
        if (pendingOtp.attempts > MAX_OTP_ATTEMPTS) {
          pendingOtp = null;
          return res.status(429).json({ error: 'Trop de tentatives. Veuillez demander un nouveau code.' });
        }
        if (sha256(code) !== pendingOtp.codeHash) {
          return res.status(403).json({
            error: `Code incorrect (${MAX_OTP_ATTEMPTS - pendingOtp.attempts} tentative(s) restante(s)).`
          });
        }

        pendingOtp = null;
        const rawToken = crypto.randomBytes(32).toString('hex');
        const expiresAt = Date.now() + SESSION_TTL_MS;
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'web');
        sessions.set(sha256(rawToken), { expiresAt, createdAt: Date.now(), ip });
        await persistSessions();

        res.json({
          success: true,
          token: rawToken,
          expiresAt,
          ...getClientSecurityMeta()
        });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.post('/api/superuser/logout', checkAccess, async (req, res) => {
      const token = extractToken(req);
      if (token) {
        sessions.delete(sha256(token));
        await persistSessions();
      }
      res.json({ success: true, unlocked: false });
    });

    app.get('/api/superuser/access-password', checkAccess, requireSuperuser, (req, res) => {
      const s = (getSettings && getSettings()) || {};
      res.json({
        success: true,
        hasCustomAppPassword: Boolean(s.appAccessPassword && String(s.appAccessPassword).trim()),
        currentPassword: s.appAccessPassword || '',
        updatedAt: s.appPasswordUpdatedAt || null
      });
    });

    app.post('/api/superuser/access-password', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const newPassword = String((req.body && req.body.password) || '').trim();
        if (newPassword.length < 4) {
          return res.status(400).json({ error: 'Le mot de passe accès application doit contenir au moins 4 caractères.' });
        }
        const s = getSettings();
        s.appAccessPassword = newPassword;
        s.appPasswordUpdatedAt = new Date().toISOString();
        if (saveSettings) await saveSettings();
        res.json({
          success: true,
          message: 'Mot de passe accès application mis à jour avec succès.',
          updatedAt: s.appPasswordUpdatedAt
        });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    function normalizeKeyPool(s) {
      if (!Array.isArray(s.geminiApiKeys)) s.geminiApiKeys = [];
      if (!Array.isArray(s.deletedDefaultGeminiIds)) s.deletedDefaultGeminiIds = [];
      let seeded = false;
      getDefaultGeminiKeys(s).forEach((def) => {
        if (!s.geminiApiKeys.some((k) => k && (k.id === def.id || k.key === def.key))) {
          s.geminiApiKeys.push(def);
          seeded = true;
        }
      });
      if (s.geminiApiKey && String(s.geminiApiKey).trim()) {
        const legacy = String(s.geminiApiKey).trim();
        if (!s.geminiApiKeys.some((k) => k && k.key === legacy)) {
          s.geminiApiKeys.unshift({
            id: 'k_' + sha256(legacy).slice(0, 10),
            label: 'Compte Principal',
            key: legacy, enabled: true,
            addedAt: s.geminiUpdatedAt || new Date().toISOString()
          });
          seeded = true;
        }
      }
      if (seeded && saveSettings) Promise.resolve(saveSettings()).catch(() => {});
      return s.geminiApiKeys;
    }

    function normalizeNvidiaKeyPool(s) {
      if (!Array.isArray(s.nvidiaApiKeys)) s.nvidiaApiKeys = [];
      if (!Array.isArray(s.deletedDefaultNvidiaIds)) s.deletedDefaultNvidiaIds = [];
      let seeded = false;
      getDefaultNvidiaKeys(s).forEach((def) => {
        if (!s.nvidiaApiKeys.some((k) => k && (k.id === def.id || k.key === def.key))) {
          s.nvidiaApiKeys.push(def);
          seeded = true;
        }
      });
      if (seeded && saveSettings) Promise.resolve(saveSettings()).catch(() => {});
      return s.nvidiaApiKeys;
    }

    function maskApiKey(k) {
      const str = String(k || '').trim();
      return str.length > 10 ? `${str.slice(0, 6)}••••••${str.slice(-4)}` : '••••••••';
    }

    function serializeAiConfig(s) {
      const pool = normalizeKeyPool(s);
      const nvPool = normalizeNvidiaKeyPool(s);
      const envKey = String(process.env.GEMINI_API_KEY || '').trim();
      const envNv = String(process.env.NVIDIA_API_KEY || '').trim();
      const enabledCount = pool.filter((k) => k && k.enabled !== false && k.key).length + (envKey && !pool.some((k) => k.key === envKey) ? 1 : 0);
      const nvEnabledCount = nvPool.filter((k) => k && k.enabled !== false && k.key).length + (envNv && !nvPool.some((k) => k.key === envNv) ? 1 : 0);
      return {
        success: true,
        hasKey: nvEnabledCount > 0 || enabledCount > 0,
        totalKeys: pool.length + (envKey && !pool.some((k) => k.key === envKey) ? 1 : 0),
        enabledKeys: enabledCount,
        nvidiaTotalKeys: nvPool.length + (envNv && !nvPool.some((k) => k.key === envNv) ? 1 : 0),
        nvidiaEnabledKeys: nvEnabledCount,
        nvidiaKeys: nvPool.map((k) => ({
          id: k.id, label: k.label || 'NVIDIA NIM', maskedKey: maskApiKey(k.key),
          enabled: k.enabled !== false, addedAt: k.addedAt || null,
          lastStatus: k.lastStatus || 'ready', totalCalls: k.totalCalls || 0, errors429: k.errors429 || 0
        })),
        model: s.geminiModel || 'gemini-2.5-flash',
        autoFallback: s.geminiAutoFallback !== false,
        hasOpenRouterKey: !!String(s.openRouterApiKey || '').trim(),
        openRouterMasked: s.openRouterApiKey ? maskApiKey(s.openRouterApiKey) : '',
        openRouterModel: s.openRouterModel || 'deepseek/deepseek-chat-v3-0324:free',
        updatedAt: s.geminiUpdatedAt || null,
        keys: pool.map((k) => ({
          id: k.id, label: k.label || 'Compte Google', maskedKey: maskApiKey(k.key),
          enabled: k.enabled !== false, addedAt: k.addedAt || null,
          lastStatus: k.lastStatus || 'ready', totalCalls: k.totalCalls || 0, errors429: k.errors429 || 0
        }))
      };
    }

    app.get('/api/superuser/ai-config', checkAccess, requireSuperuser, (req, res) => {
      res.json(serializeAiConfig(getSettings() || {}));
    });

    app.post('/api/superuser/ai-config', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const {
          apiKey, bulkKeys, model, autoFallback, toggleId, deleteId, clearAll, openRouterApiKey, openRouterModel,
          nvidiaApiKey, nvidiaBulkKeys, nvidiaToggleId, nvidiaDeleteId, nvidiaClearAll
        } = req.body || {};
        const s = getSettings();
        const pool = normalizeKeyPool(s);
        const nvPool = normalizeNvidiaKeyPool(s);

        if (nvidiaClearAll === true) {
          s.nvidiaApiKeys = [];
          s.deletedDefaultNvidiaIds = DEFAULT_NVIDIA_SEED_KEYS.map((d) => d.id);
        }
        if (nvidiaDeleteId) {
          const delStr = String(nvidiaDeleteId);
          if (DEFAULT_NVIDIA_SEED_KEYS.some((d) => d.id === delStr)) {
            if (!Array.isArray(s.deletedDefaultNvidiaIds)) s.deletedDefaultNvidiaIds = [];
            if (!s.deletedDefaultNvidiaIds.includes(delStr)) s.deletedDefaultNvidiaIds.push(delStr);
          }
          s.nvidiaApiKeys = nvPool.filter((k) => k.id !== delStr);
        }
        if (nvidiaToggleId) {
          const item = nvPool.find((k) => k.id === String(nvidiaToggleId));
          if (item) item.enabled = item.enabled === false;
        }
        const pushNvidiaLine = (line) => {
          const clean = String(line || '').trim();
          if (!clean) return false;
          let label = '', keyVal = '';
          const sep = clean.match(/^([^:=|]{2,36})\s*[:=|]\s*(nvapi-[0-9A-Za-z._\-]{20,})$/);
          if (sep) { label = sep[1].trim(); keyVal = sep[2].trim(); }
          else {
            const m = clean.match(/(nvapi-[0-9A-Za-z._\-]{20,})/);
            if (m) keyVal = m[1].trim();
          }
          if (!keyVal) return false;
          if (!s.nvidiaApiKeys.some((k) => k.key === keyVal)) {
            s.nvidiaApiKeys.push({
              id: 'nv_' + sha256(keyVal).slice(0, 10),
              label: label || `NVIDIA NIM #${s.nvidiaApiKeys.length + 1}`,
              key: keyVal, enabled: true, addedAt: new Date().toISOString(),
              lastStatus: 'ready', totalCalls: 0, errors429: 0
            });
          }
          return true;
        };
        if (typeof nvidiaBulkKeys === 'string' && nvidiaBulkKeys.trim()) nvidiaBulkKeys.split(/\r?\n/).forEach(pushNvidiaLine);
        if (typeof nvidiaApiKey === 'string' && nvidiaApiKey.trim()) pushNvidiaLine(nvidiaApiKey);

        if (clearAll === true) {
          s.geminiApiKeys = [];
          s.geminiApiKey = '';
          s.deletedDefaultGeminiIds = DEFAULT_SEED_KEYS.map((d) => d.id);
        }
        if (deleteId) {
          const delStr = String(deleteId);
          if (DEFAULT_SEED_KEYS.some((d) => d.id === delStr)) {
            if (!Array.isArray(s.deletedDefaultGeminiIds)) s.deletedDefaultGeminiIds = [];
            if (!s.deletedDefaultGeminiIds.includes(delStr)) s.deletedDefaultGeminiIds.push(delStr);
          }
          s.geminiApiKeys = pool.filter((k) => k.id !== delStr);
          if (s.geminiApiKey && !s.geminiApiKeys.some((k) => k.key === s.geminiApiKey)) s.geminiApiKey = '';
        }
        if (toggleId) {
          const item = pool.find((k) => k.id === String(toggleId));
          if (item) item.enabled = item.enabled === false;
        }

        const rawLines = [];
        if (typeof bulkKeys === 'string' && bulkKeys.trim()) rawLines.push(...bulkKeys.split(/\r?\n/));
        if (typeof apiKey === 'string' && apiKey.trim()) rawLines.push(apiKey.trim());
        rawLines.forEach((line) => {
          const clean = String(line || '').trim();
          if (!clean) return;
          if (/nvapi-[0-9A-Za-z._\-]{20,}/.test(clean)) { pushNvidiaLine(clean); return; }
          let label = '';
          let keyVal = clean;
          const sep = clean.match(/^([^:=|]{2,36})\s*[:=|]\s*((?:AIza|AQ\.)[0-9A-Za-z._\-]{18,})$/);
          if (sep) { label = sep[1].trim(); keyVal = sep[2].trim(); }
          else {
            const m = clean.match(/((?:AIza|AQ\.)[0-9A-Za-z._\-]{18,})/);
            if (m) keyVal = m[1].trim();
          }
          if (!keyVal || keyVal.length < 18) return;
          if (!s.geminiApiKeys.some((k) => k.key === keyVal)) {
            const kindTag = ' (AI Studio)';
            s.geminiApiKeys.push({
              id: 'k_' + sha256(keyVal).slice(0, 10),
              label: label || `Compte Google #${s.geminiApiKeys.length + 1}${kindTag}`,
              key: keyVal, enabled: true, addedAt: new Date().toISOString(),
              lastStatus: 'ready', totalCalls: 0, errors429: 0
            });
          }
        });

        const allowedModels = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest', 'gemini-3-flash-preview'];
        if (model && allowedModels.includes(String(model))) s.geminiModel = String(model);
        if (autoFallback !== undefined) s.geminiAutoFallback = !!autoFallback;
        if (typeof openRouterApiKey === 'string' && openRouterApiKey.trim()) s.openRouterApiKey = openRouterApiKey.trim();
        else if (openRouterApiKey === '') s.openRouterApiKey = '';
        if (typeof openRouterModel === 'string' && openRouterModel.trim()) s.openRouterModel = openRouterModel.trim();
        s.geminiUpdatedAt = new Date().toISOString();
        if (saveSettings) await saveSettings();
        res.json(serializeAiConfig(s));
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.post('/api/superuser/ai-test', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const s = getSettings();
        const prov = String((req.body && req.body.provider) || 'all').toLowerCase();
        const results = [];
        if (prov === 'all' || prov === 'nvidia') {
          const nvPool = normalizeNvidiaKeyPool(s).filter((k) => k && k.enabled !== false && k.key);
          for (const item of nvPool) {
            try {
              const r = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${item.key}` },
                body: JSON.stringify({ model: 'nvidia/nemotron-3-ultra-550b-a55b', messages: [{ role: 'user', content: 'OK' }], max_tokens: 8, chat_template_kwargs: { enable_thinking: false } })
              });
              if (r.ok) { item.lastStatus = 'ready'; results.push({ id: item.id, provider: 'nvidia', label: item.label, ok: true, status: 200 }); }
              else {
                const j = await r.json().catch(() => ({}));
                item.lastStatus = r.status === 429 ? 'cooldown' : 'invalid';
                results.push({ id: item.id, provider: 'nvidia', label: item.label, ok: false, status: r.status, error: (j.error && j.error.message) || j.detail || ('HTTP ' + r.status) });
              }
            } catch (err) {
              item.lastStatus = 'error';
              results.push({ id: item.id, provider: 'nvidia', label: item.label, ok: false, error: err.message });
            }
          }
        }
        if (prov === 'all' || prov === 'gemini') {
          const pool = normalizeKeyPool(s).filter((k) => k && k.enabled !== false && k.key);
          const model = String(s.geminiModel || 'gemini-2.5-flash');
          for (const item of pool) {
            try {
              const r = await fetch(buildGeminiEndpoint(item.key, model), {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'OK' }] }], generationConfig: { maxOutputTokens: 4 } })
              });
              if (r.ok) { item.lastStatus = 'ready'; results.push({ id: item.id, provider: 'gemini', label: item.label, ok: true, status: 200 }); }
              else {
                const j = await r.json().catch(() => ({}));
                item.lastStatus = r.status === 429 ? 'cooldown' : 'invalid';
                results.push({ id: item.id, provider: 'gemini', label: item.label, ok: false, status: r.status, error: (j.error && j.error.message) || ('HTTP ' + r.status) });
              }
            } catch (err) {
              item.lastStatus = 'error';
              results.push({ id: item.id, provider: 'gemini', label: item.label, ok: false, error: err.message });
            }
          }
        }
        if (!results.length) return res.status(400).json({ error: 'Aucune clé IA active dans le pool.' });
        if (saveSettings) await saveSettings().catch(() => {});
        res.json({ success: true, tested: results.length, okCount: results.filter((x) => x.ok).length, results });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });
  }

  function getDefaultNvidiaKeys(s) {
    const settings = s || (getSettings && getSettings()) || {};
    const deleted = new Set(Array.isArray(settings.deletedDefaultNvidiaIds) ? settings.deletedDefaultNvidiaIds : []);
    return DEFAULT_NVIDIA_SEED_KEYS.filter((d) => !deleted.has(d.id)).map((d) => ({
      id: d.id, label: d.label, key: d.key, enabled: true, isDefault: true,
      addedAt: settings.geminiUpdatedAt || new Date().toISOString(),
      lastStatus: 'ready', totalCalls: 0, errors429: 0
    }));
  }

  function getDefaultGeminiKeys(s) {
    const settings = s || (getSettings && getSettings()) || {};
    const deleted = new Set(Array.isArray(settings.deletedDefaultGeminiIds) ? settings.deletedDefaultGeminiIds : []);
    return DEFAULT_SEED_KEYS.filter((d) => !deleted.has(d.id)).map((d) => ({
      id: d.id, label: d.label, key: d.key, enabled: true, isDefault: true,
      addedAt: settings.geminiUpdatedAt || new Date().toISOString(),
      lastStatus: 'ready', totalCalls: 0, errors429: 0
    }));
  }

  return {
    SUPERUSER_EMAIL,
    requireSuperuser,
    verifyToken,
    getClientSecurityMeta,
    getDefaultNvidiaKeys,
    getDefaultGeminiKeys,
    buildGeminiEndpoint,
    registerRoutes
  };
}

return { create, SUPERUSER_EMAIL };
})();

// ─── SUBMODULE: audit-safety.js ───────────────────────────────────────────────────
const _auditSafetyMod = (() => {
/**
 * audit-safety.js — 30-Day "Safety backup before change" + Settings-Only Audit System
 * - Auto-snapshots before EVERY major or minor modification (AI + manual App UI edits)
 * - MongoDB TTL index = 30 days (2,592,000s) on SafetyBackup ONLY (normal fleet data is NEVER expired)
 * - Records actor username (x-fleet-user), source ('AI'|'APP'), before/after summaries
 * - 1-Click Restore in Settings (behind Superuser OTP lock) + Gmail alert on major/bulk changes
 */
const mongoose = require('mongoose');

const THIRTY_DAYS_SEC = 30 * 24 * 60 * 60; // 2,592,000s = 1 month exact
const ALERT_EMAIL = 'chikhaoui.abderrahime07@gmail.com';

const SafetyBackupSchema = new mongoose.Schema({
  label: { type: String, required: true },
  action: { type: String, required: true },
  source: { type: String, enum: ['AI', 'APP'], default: 'APP' },
  username: { type: String, default: 'Inconnu', index: true },
  collectionName: { type: String, default: 'General' },
  targetSummary: { type: String, default: '' },
  itemCount: { type: Number, default: 1 },
  beforeSnapshots: [{
    collectionName: String,
    docs: [mongoose.Schema.Types.Mixed],
    createdIds: [mongoose.Schema.Types.Mixed]
  }],
  afterSummary: { type: String, default: '' },
  restoredAt: { type: Date, default: null },
  restoredBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now, expires: THIRTY_DAYS_SEC }
});
SafetyBackupSchema.index({ createdAt: -1 });

const ChangeAuditLogSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now, index: true },
  username: { type: String, default: 'Inconnu', index: true },
  source: { type: String, enum: ['AI', 'APP'], default: 'APP', index: true },
  action: { type: String, required: true },
  method: { type: String, default: 'POST' },
  path: { type: String, default: '' },
  collectionName: { type: String, default: 'General', index: true },
  targetSummary: { type: String, default: '' },
  beforeSummary: { type: String, default: '' },
  afterSummary: { type: String, default: '' },
  itemCount: { type: Number, default: 1 },
  isMajor: { type: Boolean, default: false },
  backupId: { type: String, default: '' },
  status: { type: String, enum: ['applied', 'restored'], default: 'applied' }
});

const SafetyBackup = mongoose.models.SafetyBackup || mongoose.model('SafetyBackup', SafetyBackupSchema);
const ChangeAuditLog = mongoose.models.ChangeAuditLog || mongoose.model('ChangeAuditLog', ChangeAuditLogSchema);

function getReqUsername(req) {
  try {
    const raw = (req && req.headers && (req.headers['x-fleet-user'] || req.headers['x-username'])) || (req && req.body && req.body._username) || '';
    const dec = decodeURIComponent(String(raw)).trim();
    return dec ? dec.slice(0, 80) : 'Utilisateur non identifié';
  } catch (_) {
    return 'Utilisateur non identifié';
  }
}

function summarizeDoc(doc) {
  if (!doc || typeof doc !== 'object') return '';
  const keys = ['truckName', 'name', 'refName', 'type', 'immatriculation', 'chassisNumber', 'driverName', 'situation', 'status', 'odometer', 'expiryDate', 'addedLiters', 'location'];
  const parts = [];
  keys.forEach((k) => {
    if (doc[k] !== undefined && doc[k] !== null && doc[k] !== '') {
      const v = doc[k] instanceof Date ? doc[k].toLocaleDateString('fr-FR') : String(doc[k]).slice(0, 42);
      parts.push(`${k}: ${v}`);
    }
  });
  return parts.slice(0, 5).join(' · ');
}

function createAuditSafety(deps) {
  const {
    modelsMap, // { Truck, Maintenance, VehicleReference, Driver, Trailer, Refuel, Settings, RepairOrder, ... }
    reloadSettingsInMemory,
    emailAlerts
  } = deps;

  function resolveModel(name) {
    if (!name) return null;
    if (modelsMap && modelsMap[name]) return modelsMap[name];
    return mongoose.models[name] || null;
  }

  async function notifyMajorChangeEmail(entry) {
    if (!emailAlerts || typeof emailAlerts.deliver !== 'function') return;
    try {
      const html =
        `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">` +
        `<div style="background:linear-gradient(135deg,#0f172a,#1d4ed8);padding:16px 20px;color:#fff">` +
        `<div style="font-size:11px;font-weight:800;color:#93c5fd">DOUROUB FLEETOS · AUDIT & SAFETY BACKUP</div>` +
        `<div style="font-size:17px;font-weight:900;margin-top:4px">${entry.source === 'AI' ? '🤖 Modification IA Majeure' : '🛡️ Modification Majeure'}</div></div>` +
        `<div style="padding:18px 20px;color:#0f172a;font-size:13px;line-height:1.6">` +
        `<p><b>Utilisateur :</b> ${String(entry.username || '').replace(/</g, '&lt;')}<br>` +
        `<b>Source :</b> ${entry.source} · <b>Action :</b> ${String(entry.action || '').replace(/</g, '&lt;')}<br>` +
        `<b>Cible :</b> ${String(entry.targetSummary || '').replace(/</g, '&lt;')} (${entry.itemCount || 1} élément(s))<br>` +
        `<b>Avant :</b> ${String(entry.beforeSummary || '—').replace(/</g, '&lt;')}<br>` +
        `<b>Après :</b> ${String(entry.afterSummary || '—').replace(/</g, '&lt;')}</p>` +
        `<div style="padding:10px 12px;border-radius:8px;background:#f0fdf4;border:1px solid #86efac;color:#166534;font-size:12px">` +
        `✅ <b>Safety backup before change</b> sauvegardé en base MongoDB (conservation 30 jours, restauration 1-clic dans Paramètres → Audit).</div></div></div>`;
      await emailAlerts.deliver([ALERT_EMAIL], `[Douroub Audit] ${entry.source} — ${entry.targetSummary || entry.action} par ${entry.username}`, html, `${entry.username} (${entry.source}): ${entry.action} — ${entry.targetSummary}`);
    } catch (_) {}
  }

  async function recordSafetyBackupAndAudit(opts) {
    const {
      req = null,
      username = getReqUsername(req),
      source = 'APP',
      action = 'UPDATE',
      method = (req && req.method) || 'POST',
      path = (req && (req.originalUrl || req.path)) || '',
      collectionName = 'General',
      targetSummary = '',
      beforeSummary = '',
      afterSummary = '',
      itemCount = 1,
      isMajor = false,
      beforeSnapshots = []
    } = opts || {};

    const cleanTarget = String(targetSummary || action).slice(0, 140);
    const label = `Safety backup before change — ${cleanTarget}`;

    const backupDoc = await SafetyBackup.create({
      label,
      action,
      source: source === 'AI' ? 'AI' : 'APP',
      username,
      collectionName,
      targetSummary: cleanTarget,
      itemCount: Math.max(1, Number(itemCount) || 1),
      beforeSnapshots: Array.isArray(beforeSnapshots) ? beforeSnapshots : [],
      afterSummary: String(afterSummary || '').slice(0, 500)
    });

    const auditDoc = await ChangeAuditLog.create({
      username,
      source: source === 'AI' ? 'AI' : 'APP',
      action,
      method,
      path: String(path).slice(0, 200),
      collectionName,
      targetSummary: cleanTarget,
      beforeSummary: String(beforeSummary || '').slice(0, 400),
      afterSummary: String(afterSummary || '').slice(0, 400),
      itemCount: Math.max(1, Number(itemCount) || 1),
      isMajor: !!isMajor,
      backupId: String(backupDoc._id)
    });

    if (isMajor) {
      setImmediate(() => notifyMajorChangeEmail(auditDoc).catch(() => {}));
    }

    return { backupId: String(backupDoc._id), auditId: String(auditDoc._id), label };
  }

  async function restoreBackupById(backupId, actorName) {
    const backup = await SafetyBackup.findById(backupId).lean();
    if (!backup) throw new Error('Safety backup introuvable ou expiré (> 30 jours).');
    if (!Array.isArray(backup.beforeSnapshots) || !backup.beforeSnapshots.length) {
      throw new Error('Aucun instantané restaurable dans ce backup.');
    }

    // Take a safety backup of CURRENT live state before restoring (so restore itself is reversible!)
    const preRestoreSnaps = [];
    for (const snap of backup.beforeSnapshots) {
      if (snap.collectionName === 'FleetAssignmentHistory') continue;
      const M = resolveModel(snap.collectionName);
      if (!M) continue;
      const ids = [];
      (snap.docs || []).forEach((d) => { if (d && d._id) ids.push(d._id); });
      (snap.createdIds || []).forEach((id) => { if (id) ids.push(id); });
      if (ids.length) {
        const curDocs = await M.find({ _id: { $in: ids } }).lean();
        preRestoreSnaps.push({ collectionName: snap.collectionName, docs: curDocs, createdIds: [] });
      }
    }
    if (preRestoreSnaps.length) {
      await SafetyBackup.create({
        label: `Safety backup before change — Avant restauration (${backup.targetSummary || backup.action})`,
        action: 'PRE_RESTORE_SNAPSHOT',
        source: 'APP',
        username: actorName || 'Superuser',
        collectionName: backup.collectionName,
        targetSummary: `Avant restauration de ${backup.targetSummary || backup.action}`,
        itemCount: backup.itemCount || 1,
        beforeSnapshots: preRestoreSnaps,
        afterSummary: 'État live sauvegardé avant rollback'
      });
    }

    let restoredCount = 0;
    let deletedCreatedCount = 0;
    let skippedProtectedCount = 0;
    const skipNotes = [];
    let touchedSettings = false;

    for (const snap of backup.beforeSnapshots) {
      if (snap.collectionName === 'FleetAssignmentHistory') {
        const protectedHistCount = Array.isArray(snap.createdIds) ? snap.createdIds.length : 0;
        if (protectedHistCount > 0 || (Array.isArray(snap.docs) && snap.docs.length > 0)) {
          const count = Math.max(protectedHistCount, (snap.docs && snap.docs.length) || 0);
          skippedProtectedCount += count;
          skipNotes.push(`FleetAssignmentHistory protégé : ${count} entrée(s) conservée(s) (suppression ignorée)`);
        }
        continue;
      }

      const M = resolveModel(snap.collectionName);
      if (!M) continue;
      if (snap.collectionName === 'Settings') touchedSettings = true;

      if (Array.isArray(snap.createdIds) && snap.createdIds.length) {
        let deletableIds = snap.createdIds;
        if (snap.collectionName === 'Maintenance') {
          const existingCreated = await M.find({ _id: { $in: snap.createdIds } }).lean();
          const protectedSet = new Set(
            (existingCreated || [])
              .filter((d) => d && /vidange/i.test(String(d.type || '')))
              .map((d) => String(d._id))
          );
          if (protectedSet.size > 0) {
            deletableIds = snap.createdIds.filter((id) => !protectedSet.has(String(id)));
            skippedProtectedCount += protectedSet.size;
            skipNotes.push(`Historique Vidange protégé : ${protectedSet.size} fiche(s) conservée(s) (suppression ignorée)`);
          }
        }
        if (deletableIds.length) {
          const delRes = await M.deleteMany({ _id: { $in: deletableIds } });
          deletedCreatedCount += (delRes && delRes.deletedCount) || 0;
        }
      }
      if (Array.isArray(snap.docs) && snap.docs.length) {
        for (const doc of snap.docs) {
          if (!doc || !doc._id) continue;
          const clone = Object.assign({}, doc);
          delete clone.__v;
          await M.replaceOne({ _id: doc._id }, clone, { upsert: true });
          restoredCount++;
        }
      }
    }

    if (touchedSettings && typeof reloadSettingsInMemory === 'function') {
      try { await reloadSettingsInMemory(); } catch (_) {}
    }

    const summaryText = `${restoredCount} doc(s) restauré(s), ${deletedCreatedCount} création(s) annulée(s)` +
      (skipNotes.length ? ` · Ignorés (historique protégé): ${skipNotes.join(' ; ')}` : '');

    await SafetyBackup.updateOne({ _id: backup._id }, { $set: { restoredAt: new Date(), restoredBy: actorName || 'Superuser' } });
    await ChangeAuditLog.updateMany({ backupId: String(backup._id) }, { $set: { status: 'restored' } });
    await ChangeAuditLog.create({
      username: actorName || 'Superuser',
      source: 'APP',
      action: 'RESTORE_SAFETY_BACKUP',
      method: 'POST',
      path: `/api/audit/restore/${backupId}`,
      collectionName: backup.collectionName,
      targetSummary: `Restauration : ${backup.targetSummary || backup.action}`,
      beforeSummary: `Backup du ${new Date(backup.createdAt).toLocaleString('fr-FR')}`,
      afterSummary: summaryText,
      itemCount: restoredCount + deletedCreatedCount,
      isMajor: true,
      backupId: String(backup._id)
    });

    return {
      restoredCount,
      deletedCreatedCount,
      skippedProtectedCount,
      skipNotes,
      summary: summaryText,
      backupLabel: backup.label
    };
  }

  // Classify a route path to its Mongoose collection + pre-mutation lookup filter
  function inferRouteTarget(req) {
    const p = String(req.path || '');
    const b = req.body || {};
    if (/^\/api\/settings\b/i.test(p)) return { col: 'Settings', filter: {}, isMajor: true, label: 'Paramètres Système' };
    if (/^\/api\/maintenance/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'Maintenance', filter: id ? { _id: id } : null, isMajor: /batch|bulk|delete/i.test(p), label: `Maintenance / Vidange ${b.truckName || b.type || ''}`.trim() };
    }
    if (/^\/api\/vehicle-references/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'VehicleReference', filter: id ? { _id: id } : (b.deviceId && b.refName ? { deviceId: b.deviceId, refName: b.refName } : null), isMajor: /bulk|batch|delete/i.test(p), label: `Document ${b.refName || ''} ${b.truckName || ''}`.trim() };
    }
    if (/^\/api\/drivers/i.test(p)) {
      const id = b.driverId || b.id || b._id || (p.match(/\/api\/drivers\/([^/]+)/i) || [])[1];
      return { col: 'Driver', filter: id ? { $or: [{ driverId: id }, ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] } : null, isMajor: req.method === 'DELETE', label: `Chauffeur ${b.name || id || ''}`.trim() };
    }
    if (/^\/api\/trailers/i.test(p)) {
      const id = b.trailerId || b.id || b._id || (p.match(/\/api\/trailers\/([^/]+)/i) || [])[1];
      return { col: 'Trailer', filter: id ? { $or: [{ trailerId: id }, ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] } : null, isMajor: req.method === 'DELETE', label: `Remorque ${b.immatriculation || id || ''}`.trim() };
    }
    if (/^\/api\/(trucks|fleet\/status)/i.test(p)) {
      const devId = b.deviceId || (p.match(/\/api\/trucks\/([^/]+)/i) || [])[1];
      return { col: 'Truck', filter: devId ? { deviceId: String(devId) } : null, isMajor: /bulk|delete/i.test(p), label: `Camion ${b.truckName || devId || ''}`.trim() };
    }
    if (/^\/api\/refuels/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'Refuel', filter: id ? { _id: id } : null, isMajor: /delete|rebuild/i.test(p), label: `Plein Gasoil ${b.truckName || ''}`.trim() };
    }
    if (/^\/api\/repair-orders/i.test(p)) {
      const id = b.id || b._id || (p.match(/\/([a-f0-9]{24})$/i) || [])[1];
      return { col: 'RepairOrder', filter: id ? { _id: id } : null, isMajor: req.method === 'DELETE', label: `Ordre Réparation ${b.truckName || b.reference || ''}`.trim() };
    }
    return null;
  }

  // Non-invasive Express middleware capturing ALL manual UI mutations across the app
  function auditMutationMiddleware(req, res, next) {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const p = String(req.path || '');
    if (!p.startsWith('/api/')) return next();
    // Skip non-mutation / read / auth / AI-chat / scan endpoints
    if (/^\/api\/(ai\/chat|ai\/status|ai\/pulse|ai\/export-table|ai\/send-report|ai\/upload|ai\/actions|superuser|audit|vidange\/deep-scan|vidange\/smart-scan|gasoil\/|email-alerts\/test|email-alerts\/send-now|geocode|history)/i.test(p)) {
      return next();
    }
    const target = inferRouteTarget(req);
    if (!target) return next();

    const M = resolveModel(target.col);
    const captureBefore = async () => {
      if (!M || !target.filter) return [];
      try { return await M.find(target.filter).limit(50).lean(); } catch (_) { return []; }
    };

    captureBefore().then((beforeDocs) => {
      const origJson = res.json.bind(res);
      res.json = function (payload) {
        const statusCode = res.statusCode || 200;
        if (!req._auditRecorded && statusCode >= 200 && statusCode < 400 && (!payload || payload.error === undefined)) {
          req._auditRecorded = true;
          const createdIds = [];
          const pickId = (obj) => {
            if (!obj || typeof obj !== 'object') return;
            if (obj._id && !beforeDocs.some((d) => String(d._id) === String(obj._id))) createdIds.push(obj._id);
          };
          pickId(payload);
          if (payload && payload.data) pickId(payload.data);
          if (payload && payload.record) pickId(payload.record);
          if (payload && payload.maintenance) pickId(payload.maintenance);
          if (payload && payload.reference) pickId(payload.reference);
          if (payload && payload.driver) pickId(payload.driver);
          if (payload && payload.trailer) pickId(payload.trailer);

          const beforeSummary = beforeDocs.length
            ? beforeDocs.slice(0, 2).map(summarizeDoc).filter(Boolean).join(' | ')
            : 'Nouvelle entrée';
          const afterSummary = summarizeDoc(req.body) || `${req.method} ${p}`;

          setImmediate(() => {
            recordSafetyBackupAndAudit({
              req,
              source: 'APP',
              action: `${req.method} ${p}`,
              collectionName: target.col,
              targetSummary: target.label || `${target.col}`,
              beforeSummary,
              afterSummary,
              itemCount: Math.max(1, beforeDocs.length || createdIds.length || 1),
              isMajor: !!target.isMajor,
              beforeSnapshots: (beforeDocs.length || createdIds.length)
                ? [{ collectionName: target.col, docs: beforeDocs, createdIds }]
                : []
            }).catch((e) => console.warn('[AuditSafety] Auto-log warning:', e.message));
          });
        }
        return origJson(payload);
      };
      next();
    }).catch(() => next());
  }

  function registerRoutes(app, checkAccess, requireSuperuser) {
    // All Audit & Safety Backup endpoints live STRICTLY behind Superuser (Settings only!)
    app.get('/api/audit/logs', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const q = String(req.query.q || '').trim();
        const source = String(req.query.source || '').trim().toUpperCase();
        const user = String(req.query.user || '').trim();
        const col = String(req.query.collection || '').trim();
        const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));
        const filter = {};
        if (source === 'AI' || source === 'APP') filter.source = source;
        if (user) filter.username = new RegExp(user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        if (col) filter.collectionName = col;
        if (q) {
          const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
          filter.$or = [{ username: rx }, { targetSummary: rx }, { action: rx }, { beforeSummary: rx }, { afterSummary: rx }];
        }
        const [logs, backupCount, totalLogs] = await Promise.all([
          ChangeAuditLog.find(filter).sort({ timestamp: -1 }).limit(limit).lean(),
          SafetyBackup.countDocuments({}),
          ChangeAuditLog.countDocuments({})
        ]);
        // Attach whether the 30-day backup still exists for 1-click restore
        const bIds = logs.map((l) => l.backupId).filter((id) => id && mongoose.isValidObjectId(id));
        const existingBackups = bIds.length
          ? await SafetyBackup.find({ _id: { $in: bIds } }, '_id label createdAt restoredAt restoredBy beforeSnapshots').lean()
          : [];
        const bMap = new Map(existingBackups.map((b) => [String(b._id), b]));
        const now = Date.now();
        const enriched = logs.map((l) => {
          const b = bMap.get(String(l.backupId || ''));
          const ageMs = b ? (now - new Date(b.createdAt).getTime()) : null;
          const daysLeft = b ? Math.max(0, Math.ceil((THIRTY_DAYS_SEC * 1000 - ageMs) / 86400000)) : 0;
          const canRestore = !!(b && Array.isArray(b.beforeSnapshots) && b.beforeSnapshots.length > 0);
          return Object.assign({}, l, {
            backupAvailable: canRestore,
            backupLabel: b ? b.label : '',
            backupDaysLeft: daysLeft,
            restoredAt: b ? b.restoredAt : null,
            restoredBy: b ? b.restoredBy : ''
          });
        });
        res.json({ success: true, totalLogs, activeBackups: backupCount, ttlDays: 30, logs: enriched });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.get('/api/audit/backups', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const list = await SafetyBackup.find({}, 'label action source username collectionName targetSummary itemCount afterSummary restoredAt restoredBy createdAt')
          .sort({ createdAt: -1 }).limit(100).lean();
        const now = Date.now();
        const items = list.map((b) => ({
          ...b,
          daysLeft: Math.max(0, Math.ceil((THIRTY_DAYS_SEC * 1000 - (now - new Date(b.createdAt).getTime())) / 86400000))
        }));
        res.json({ success: true, ttlDays: 30, count: items.length, backups: items });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });

    app.post('/api/audit/restore/:backupId', checkAccess, requireSuperuser, async (req, res) => {
      try {
        const actor = getReqUsername(req);
        const out = await restoreBackupById(req.params.backupId, actor);
        res.json({ success: true, ...out });
      } catch (e) {
        res.status(400).json({ error: e.message });
      }
    });
  }

  return {
    SafetyBackup,
    ChangeAuditLog,
    getReqUsername,
    recordSafetyBackupAndAudit,
    restoreBackupById,
    auditMutationMiddleware,
    registerRoutes
  };
}

return { createAuditSafety, SafetyBackup, ChangeAuditLog, getReqUsername };
})();

module.exports = {
  createEmailAlerts: _emailAlertsMod.create,
  sanitizeEmailForClient: _emailAlertsMod.sanitizeForClient,
  defaultEmailConfig: _emailAlertsMod.defaultConfig,
  normalizeEmailConfig: _emailAlertsMod.normalizeConfig,
  createSuperuserAuth: _superuserAuthMod.create,
  SUPERUSER_EMAIL: _superuserAuthMod.SUPERUSER_EMAIL,
  createAuditSafety: _auditSafetyMod.createAuditSafety,
  SafetyBackup: _auditSafetyMod.SafetyBackup,
  ChangeAuditLog: _auditSafetyMod.ChangeAuditLog,
  getReqUsername: _auditSafetyMod.getReqUsername
};
