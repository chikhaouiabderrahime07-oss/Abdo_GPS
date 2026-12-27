'use strict';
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
      geminiModel: s.geminiModel || 'gemini-3.5-flash',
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

    function maskApiKey(k) {
      const str = String(k || '').trim();
      return str.length > 10 ? `${str.slice(0, 6)}••••••${str.slice(-4)}` : '••••••••';
    }

    function serializeAiConfig(s) {
      const pool = normalizeKeyPool(s);
      const envKey = String(process.env.GEMINI_API_KEY || '').trim();
      const enabledCount = pool.filter((k) => k && k.enabled !== false && k.key).length + (envKey && !pool.some((k) => k.key === envKey) ? 1 : 0);
      return {
        success: true,
        hasKey: enabledCount > 0,
        totalKeys: pool.length + (envKey && !pool.some((k) => k.key === envKey) ? 1 : 0),
        enabledKeys: enabledCount,
        model: s.geminiModel || 'gemini-3.5-flash',
        autoFallback: s.geminiAutoFallback !== false,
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
        const { apiKey, bulkKeys, model, autoFallback, toggleId, deleteId, clearAll } = req.body || {};
        const s = getSettings();
        const pool = normalizeKeyPool(s);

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

        const allowedModels = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.1-pro-preview', 'gemini-pro-latest'];
        if (model && allowedModels.includes(String(model))) s.geminiModel = String(model);
        if (autoFallback !== undefined) s.geminiAutoFallback = !!autoFallback;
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
        const pool = normalizeKeyPool(s).filter((k) => k && k.enabled !== false && k.key);
        if (!pool.length) return res.status(400).json({ error: 'Aucune clé Gemini active dans le pool.' });
        const model = String(s.geminiModel || 'gemini-3.5-flash');
        const results = [];
        for (const item of pool) {
          try {
            const r = await fetch(buildGeminiEndpoint(item.key, model), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'OK' }] }], generationConfig: { maxOutputTokens: 4 } })
            });
            if (r.ok) { item.lastStatus = 'ready'; results.push({ id: item.id, label: item.label, ok: true, status: 200 }); }
            else {
              const j = await r.json().catch(() => ({}));
              item.lastStatus = r.status === 429 ? 'cooldown' : 'invalid';
              results.push({ id: item.id, label: item.label, ok: false, status: r.status, error: (j.error && j.error.message) || ('HTTP ' + r.status) });
            }
          } catch (err) {
            item.lastStatus = 'error';
            results.push({ id: item.id, label: item.label, ok: false, error: err.message });
          }
        }
        if (saveSettings) await saveSettings().catch(() => {});
        res.json({ success: true, tested: results.length, okCount: results.filter((x) => x.ok).length, results });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
    });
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
    getDefaultGeminiKeys,
    buildGeminiEndpoint,
    registerRoutes
  };
}

module.exports = { create, SUPERUSER_EMAIL };
