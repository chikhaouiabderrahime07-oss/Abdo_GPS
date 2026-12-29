/* ═══════════════════════════════════════════════════════════════════════
 * frontend-maintenance.js — Atelier, Vidange Center/Smart, Maintenance Hub, Dynamic Modal & Export
 * Merged from: maintenance-atelier.js, maintenance-atelier-plus.js, vidange-center.js, vidange-smart-ui.js, maintenance-hub.js, dynamic-maintenance-ui.js, atelier-export.js
 * ═══════════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════════
   Maintenance — Atelier Biskra (bons de réparation)
   UI: sub-tabs, table, "Nouveau bon" modal, status flow.
   Backend: atelier-routes.js (/api/atelier/*)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STATUS_META = {
    ouvert:           { label: 'Ouvert',            color: '#38bdf8', icon: 'fa-folder-open' },
    en_cours:         { label: 'En cours',          color: '#f59e0b', icon: 'fa-gears' },
    en_attente_piece: { label: 'En attente pièce',  color: '#a78bfa', icon: 'fa-hourglass-half' },
    termine:          { label: 'Terminé',           color: '#10b981', icon: 'fa-circle-check' }
  };
  var STATUS_ORDER = ['ouvert', 'en_cours', 'en_attente_piece', 'termine'];
  var KIND_META = {
    camion:   { label: 'Camion',        icon: 'fa-truck' },
    remorque: { label: 'Remorque',      icon: 'fa-trailer' },
    vehicule: { label: 'Véhicule léger', icon: 'fa-car-side' }
  };
  var DAY = 86400000;

  var S = {
    bons: [],
    filters: { status: 'actifs', kind: 'all', q: '' },
    lateDays: 3,
    cat: { panne: [], piece: [], intervenant: [], intervention: [] },
    vehicle: null,
    editing: null,
    lines: [],
    loaded: false,
    view: 'bons'
  };

  function baseUrl() {
    try { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
    catch (e) { return ''; }
  }

  async function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: {} };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    var res = await fetch(baseUrl() + path, init);
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || ('Erreur ' + res.status));
    return data;
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(id) { return document.getElementById(id); }
  function toast(msg, type) {
    if (typeof window.showToast === 'function') window.showToast(msg, type || 'info');
    else console.log('[Atelier] ' + msg);
  }
  function fmtDate(d) {
    if (!d) return '—';
    var x = new Date(d);
    if (isNaN(x)) return '—';
    return x.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
      x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  function toLocalInput(d) {
    var x = d ? new Date(d) : new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate()) + 'T' + p(x.getHours()) + ':' + p(x.getMinutes());
  }
  function daysOpen(b) {
    var end = b.closedAt ? new Date(b.closedAt) : new Date();
    return Math.max(0, (end - new Date(b.openedAt)) / DAY);
  }
  function fmtDays(n) { return n < 1 ? Math.round(n * 24) + ' h' : n.toFixed(1).replace('.0', '') + ' j'; }
  function who() { try { return localStorage.getItem('fleetUserName') || ''; } catch (e) { return ''; } }

  function debounce(fn, ms) {
    var t;
    return function () {
      var a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
  }

  function injectCss() {
    if ($('atelierCss')) return;
    var st = document.createElement('style');
    st.id = 'atelierCss';
    st.textContent = [
      '.mt-subtabs{display:flex;gap:6px;margin-bottom:16px;padding:5px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:13px;width:fit-content;max-width:100%;flex-wrap:wrap}',
      '.mt-subtab{border:none;background:transparent;color:var(--text-secondary);padding:9px 18px;border-radius:9px;font-weight:800;font-size:13px;cursor:pointer;display:flex;align-items:center;gap:8px;transition:.15s}',
      '.mt-subtab:hover{background:var(--bg-hover);color:var(--text-primary)}',
      '.mt-subtab.active{background:linear-gradient(135deg,#1e3a8a,#1d4ed8);color:#fff;box-shadow:0 4px 12px rgba(30,58,138,.35)}',
      '.mt-subtab.atelier-tab.active{background:linear-gradient(135deg,#881337,#be123c);color:#fff;box-shadow:0 4px 12px rgba(136,19,55,.35)}',
      '.at-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px}',
      '.at-chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}',
      '.at-chip{padding:6px 12px;border-radius:20px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-secondary);font-size:12px;font-weight:700;cursor:pointer}',
      '.at-chip.active{background:var(--warning-glow);border-color:var(--warning);color:var(--warning-light)}',
      '.at-chip b{margin-left:6px;color:var(--text-primary)}',
      '.at-toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}',
      '.at-toolbar input,.at-toolbar select{padding:9px 12px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:9px;color:var(--text-primary);font-size:13px}',
      '.at-toolbar input[type=search]{min-width:260px;flex:1}',
      '.at-table{width:100%;border-collapse:collapse;font-size:13px}',
      '.at-table th{text-align:left;padding:10px 12px;color:var(--text-muted);font-size:11px;text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid var(--border);white-space:nowrap}',
      '.at-table td{padding:11px 12px;border-bottom:1px solid var(--border);vertical-align:middle;color:var(--text-primary)}',
      '.at-table tr:hover td{background:var(--bg-hover)}',
      '.at-table tr.late td:first-child{box-shadow:inset 3px 0 0 var(--danger)}',
      '.at-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:20px;font-size:11px;font-weight:800;white-space:nowrap}',
      '.at-sub{color:var(--text-muted);font-size:11px;margin-top:2px}',
      '.at-late{color:var(--danger-light);font-weight:800}',
      '.at-btn{border:1px solid var(--border-strong,var(--border));background:var(--bg-elevated);color:var(--text-primary);padding:6px 10px;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.at-btn:hover{background:var(--bg-hover)}',
      '.at-btn.primary{background:var(--warning);border-color:var(--warning);color:#0f172a}',
      '.at-btn.danger{color:var(--danger-light);border-color:rgba(239,68,68,.35)}',
      '.at-empty{padding:40px;text-align:center;color:var(--text-muted)}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function injectModalCss() {
    if ($('atelierCss2')) return;
    var st = document.createElement('style');
    st.id = 'atelierCss2';
    st.textContent = [
      '.at-ov{position:fixed;inset:0;z-index:9998;background:rgba(0,0,0,.7);backdrop-filter:blur(10px);display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:30px 12px}',
      '.at-modal{background:var(--bg-surface);border:1px solid var(--border-light,var(--border));border-radius:18px;width:100%;max-width:1040px;padding:24px;box-shadow:0 25px 60px rgba(0,0,0,.5)}',
      '.at-mh{display:flex;justify-content:space-between;align-items:center;padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid var(--border)}',
      '.at-mh h3{margin:0;color:var(--warning);font-size:18px;display:flex;align-items:center;gap:10px}',
      '.at-x{width:34px;height:34px;border:none;border-radius:9px;background:var(--bg-elevated);color:var(--text-muted);font-size:17px;cursor:pointer}',
      '.at-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:14px}',
      '.at-f{display:flex;flex-direction:column;gap:5px;position:relative}',
      '.at-f label{font-size:11px;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.4px}',
      '.at-f input,.at-f select,.at-f textarea,.at-ln input,.at-ln select{padding:9px 11px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:9px;color:var(--text-primary);font-size:13px;width:100%;box-sizing:border-box}',
      '.at-f input:focus,.at-f textarea:focus,.at-ln input:focus{outline:none;border-color:var(--warning)}',
      '.at-f.full{grid-column:1/-1}',
      '.at-pick{position:absolute;top:100%;left:0;right:0;z-index:20;background:var(--bg-elevated);border:1px solid var(--border-strong,var(--border));border-radius:10px;max-height:260px;overflow-y:auto;margin-top:4px;box-shadow:0 12px 30px rgba(0,0,0,.45)}',
      '.at-pick div{padding:9px 12px;cursor:pointer;font-size:13px;border-bottom:1px solid var(--border)}',
      '.at-pick div:hover{background:var(--bg-hover)}',
      '.at-vsel{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--warning-subtle);border:1px solid rgba(245,158,11,.35);border-radius:10px;font-size:13px}',
      '.at-sec{font-size:12px;font-weight:800;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.5px;margin:18px 0 8px;display:flex;justify-content:space-between;align-items:center}',
      '.at-ln{display:grid;grid-template-columns:1.3fr 1.1fr 1.3fr .9fr 1fr .5fr auto auto;gap:6px;align-items:center;margin-bottom:6px;padding:8px;background:var(--bg-elevated);border-radius:10px}',
      '.at-ln label{font-size:11px;color:var(--text-secondary);display:flex;align-items:center;gap:4px;white-space:nowrap}',
      '.at-ln input[type=checkbox]{width:auto}',
      '.at-lh{display:grid;grid-template-columns:1.3fr 1.1fr 1.3fr .9fr 1fr .5fr auto auto;gap:6px;padding:0 8px;font-size:10px;color:var(--text-muted);text-transform:uppercase;font-weight:700;margin-bottom:4px}',
      '.at-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:20px;padding-top:14px;border-top:1px solid var(--border)}',
      '.at-hist{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--text-secondary);margin-top:6px}',
      '.at-hist span b{color:var(--text-primary)}',
      '@media(max-width:900px){.at-ln,.at-lh{grid-template-columns:1fr 1fr}.at-lh{display:none}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  // ───────────────────────── SUB-TABS ─────────────────────────
  function renderSubTabs() {
    var html = function (active) {
      return '<div class="mt-subtabs">' +
        '<button class="mt-subtab' + (active === 'vidange' ? ' active' : '') + '" onclick="switchTab(\'vidangeSection\')">' +
        '<i class="fa-solid fa-screwdriver-wrench"></i> Garage Externe &amp; Validations</button>' +
        '<button class="mt-subtab atelier-tab' + (active === 'atelier' ? ' active' : '') + '" onclick="switchTab(\'atelierSection\')">' +
        '<i class="fa-solid fa-warehouse"></i> Atelier Biskra (Bons)</button>' +
        '<button class="mt-subtab" onclick="switchTab(\'maintenanceHistory\')" style="border:1px solid rgba(136,19,55,.45);color:#fb7185">' +
        '<i class="fa-solid fa-clock-rotate-left"></i> Historique &amp; DA (.docx)</button></div>';
    };
    var a = $('maintSubTabsVidange'); if (a) a.innerHTML = html('vidange');
    var b = $('maintSubTabsAtelier'); if (b) b.innerHTML = html('atelier');
  }

  // ───────────────────────── DATA ─────────────────────────
  async function loadSettings() {
    try {
      var s = await api('/api/atelier/settings');
      if (s && Number(s.lateDays) > 0) S.lateDays = Number(s.lateDays);
    } catch (e) { /* keep default */ }
  }

  async function loadBons() {
    S.bons = await api('/api/atelier/bons?status=all&limit=2000');
    S.loaded = true;
  }

  async function loadCatalog() {
    try {
      var r = await Promise.all([
        api('/api/atelier/catalog?kind=panne&limit=300'),
        api('/api/atelier/catalog?kind=piece&limit=500'),
        api('/api/atelier/catalog?kind=intervenant&limit=300')
      ]);
      S.cat.panne = r[0]; S.cat.piece = r[1]; S.cat.intervenant = r[2];
    } catch (e) { console.warn('[Atelier] catalog load failed:', e.message); }
  }

  async function loadInterventions(panne) {
    try {
      S.cat.intervention = panne
        ? await api('/api/atelier/catalog?kind=intervention&limit=300&parent=' + encodeURIComponent(panne))
        : [];
    } catch (e) { S.cat.intervention = []; }
    var dl = $('atDlInterv');
    if (dl) dl.innerHTML = S.cat.intervention.map(function (i) { return '<option value="' + esc(i.name) + '">'; }).join('');
  }

  function isLate(b) {
    return b.status !== 'termine' && daysOpen(b) > S.lateDays;
  }

  function filtered() {
    var f = S.filters, q = f.q.trim().toLowerCase();
    return S.bons.filter(function (b) {
      if (f.status === 'actifs' && b.status === 'termine') return false;
      if (f.status !== 'actifs' && f.status !== 'all' && b.status !== f.status) return false;
      if (f.kind !== 'all' && (b.vehicle || {}).kind !== f.kind) return false;
      if (!q) return true;
      var hay = [b.ref, (b.vehicle || {}).plate, (b.vehicle || {}).name, b.panneType].concat(
        (b.lines || []).reduce(function (a, l) {
          return a.concat([l.intervention, (l.intervenant || {}).name, (l.piece || {}).designation, (l.piece || {}).sn, (l.piece || {}).ref]);
        }, [])
      ).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  // ───────────────────────── LIST RENDER ─────────────────────────
  function badge(status) {
    var m = STATUS_META[status] || { label: status, color: '#94a3b8', icon: 'fa-circle' };
    return '<span class="at-badge" style="background:' + m.color + '22;color:' + m.color + ';">' +
      '<i class="fa-solid ' + m.icon + '"></i> ' + esc(m.label) + '</span>';
  }

  // ERP sync indicator (closed bons only): pending / synced / failed
  function erpBadge(b) {
    if (!b || b.status !== 'termine') return '';
    var s = (b.erpSync && b.erpSync.status) || 'pending';
    var meta = {
      synced: { c: '#10b981', t: 'ERP ✓', tip: 'Pris en compte par l\'ERP' + (b.erpSync && b.erpSync.erpBtRef ? ' (' + b.erpSync.erpBtRef + ')' : '') },
      failed: { c: '#ef4444', t: 'ERP ✗', tip: 'Échec ERP : ' + ((b.erpSync && b.erpSync.error) || 'erreur') },
      pending: { c: '#94a3b8', t: 'ERP …', tip: 'En attente de prise en compte par l\'ERP' }
    }[s] || { c: '#94a3b8', t: 'ERP …', tip: '' };
    return '<div class="at-sub" style="color:' + meta.c + ';" title="' + esc(meta.tip) + '">' + meta.t + '</div>';
  }

  // ───────────────────────── VIEWS (Bons / KPIs / Paramètres) ─────────────────────────
  function renderViews() {
    var el = $('atViews'); if (!el) return;
    var defs = [['bons', 'Bons de réparation', 'fa-clipboard-list'], ['kpi', 'Tableau de bord', 'fa-chart-line'], ['settings', 'Paramètres', 'fa-sliders']];
    el.innerHTML = defs.map(function (d) {
      return '<button class="at-chip' + (S.view === d[0] ? ' active' : '') + '" onclick="AtelierUI.setView(\'' + d[0] + '\')">' +
        '<i class="fa-solid ' + d[2] + '"></i> ' + d[1] + '</button>';
    }).join('');
    var show = function (id, on) { var n = $(id); if (n) n.style.display = on ? '' : 'none'; };
    show('atViewBons', S.view === 'bons'); show('atViewKpi', S.view === 'kpi'); show('atViewSet', S.view === 'settings');
  }

  function setView(v) {
    S.view = v;
    renderViews();
    if (!window.AtelierPlus) { if (v !== 'bons') toast('Module KPIs non chargé', 'error'); return; }
    if (v === 'kpi') window.AtelierPlus.renderKpis($('atViewKpi'));
    else if (v === 'settings') window.AtelierPlus.renderSettings($('atViewSet'));
    else refresh();
  }

  function showHistory(bonId) {
    var b = S.bons.filter(function (x) { return x._id === bonId; })[0];
    if (!b || !window.AtelierPlus) return;
    var v = b.vehicle || {};
    window.AtelierPlus.openHistory({ plate: v.plate, refId: v.refId, name: v.name });
  }

  function renderShell() {
    var root = $('atelierRoot');
    if (!root) return;
    var f = S.filters;
    root.innerHTML =
      '<div class="at-chips" id="atViews" style="margin-bottom:14px;"></div>' +
      '<div id="atViewKpi" style="display:none;"></div>' +
      '<div id="atViewSet" style="display:none;"></div>' +
      '<div id="atViewBons"><div class="controls-section" style="border-left:3px solid var(--warning);">' +
      '<div class="at-head">' +
      '<h2 style="color:var(--warning);margin:0;"><i class="fa-solid fa-screwdriver-wrench"></i> Atelier Biskra — Bons de réparation</h2>' +
      '<div style="display:flex;gap:8px;">' +
      '<button class="btn-primary" style="background:var(--warning);border:none;" onclick="AtelierUI.openBon()"><i class="fa-solid fa-plus-circle"></i> Nouveau bon</button>' +
      '<button class="btn-secondary" onclick="AtelierUI.exportXlsx()" title="Exporter la liste filtrée en Excel"><i class="fa-solid fa-file-excel"></i> Excel</button>' +
      '<button class="btn-secondary" onclick="AtelierUI.refresh()" title="Actualiser"><i class="fa-solid fa-sync"></i></button>' +
      '</div></div>' +
      '<div class="at-chips" id="atChips"></div>' +
      '<div class="at-toolbar">' +
      '<input type="search" id="atSearch" placeholder="Rechercher : réf, immatriculation, panne, pièce, SN, intervenant…" value="' + esc(f.q) + '">' +
      '<select id="atKind"><option value="all">Tous véhicules</option>' +
      '<option value="camion">Camions</option><option value="remorque">Remorques</option>' +
      '<option value="vehicule">Véhicules légers</option></select>' +
      '</div>' +
      '<div id="atTableWrap"></div></div></div>';
    $('atKind').value = f.kind;
    renderViews();
    $('atSearch').addEventListener('input', debounce(function (e) { S.filters.q = e.target.value; renderList(); }, 200));
    $('atKind').addEventListener('change', function (e) { S.filters.kind = e.target.value; renderList(); });
  }

  function renderChips() {
    var counts = { actifs: 0, all: S.bons.length };
    STATUS_ORDER.forEach(function (s) { counts[s] = 0; });
    S.bons.forEach(function (b) { counts[b.status] = (counts[b.status] || 0) + 1; if (b.status !== 'termine') counts.actifs++; });
    var late = S.bons.filter(isLate).length;
    var defs = [['actifs', 'Actifs']].concat(STATUS_ORDER.map(function (s) { return [s, STATUS_META[s].label]; })).concat([['all', 'Tous']]);
    var h = defs.map(function (d) {
      return '<button class="at-chip' + (S.filters.status === d[0] ? ' active' : '') + '" onclick="AtelierUI.setStatus(\'' + d[0] + '\')">' +
        esc(d[1]) + '<b>' + (counts[d[0]] || 0) + '</b></button>';
    }).join('');
    if (late) h += '<span class="at-chip" style="border-color:rgba(239,68,68,.4);color:var(--danger-light);cursor:default;"><i class="fa-solid fa-triangle-exclamation"></i> ' +
      late + ' en retard (&gt; ' + S.lateDays + ' j)</span>';
    $('atChips').innerHTML = h;
  }

  function actionButtons(b) {
    var id = esc(b._id), btn = function (st, label, cls) {
      return '<button class="at-btn ' + (cls || '') + '" onclick="AtelierUI.changeStatus(\'' + id + '\',\'' + st + '\')">' + label + '</button>';
    };
    var out = '';
    if (b.status === 'ouvert') out += btn('en_cours', '▶ Démarrer', 'primary');
    else if (b.status === 'en_cours') out += btn('en_attente_piece', '⏳ Attente pièce') + ' ' + btn('termine', '✔ Terminer', 'primary');
    else if (b.status === 'en_attente_piece') out += btn('en_cours', '▶ Reprendre') + ' ' + btn('termine', '✔ Terminer', 'primary');
    else out += btn('en_cours', '↺ Rouvrir');
    out += ' <button class="at-btn" title="PDF du bon" onclick="AtelierUI.exportPdf(\'' + id + '\')"><i class="fa-solid fa-file-pdf"></i></button>';
    out += ' <button class="at-btn" title="Modifier" onclick="AtelierUI.openBon(\'' + id + '\')"><i class="fa-solid fa-pen"></i></button>';
    return out;
  }

  function renderList() {
    renderChips();
    var rows = filtered(), wrap = $('atTableWrap');
    if (!wrap) return;
    if (!rows.length) {
      wrap.innerHTML = '<div class="at-empty"><i class="fa-solid fa-clipboard-check" style="font-size:34px;margin-bottom:10px;"></i><br>' +
        (S.bons.length ? 'Aucun bon pour ce filtre.' : 'Aucun bon de réparation. Cliquez sur « Nouveau bon ».') + '</div>';
      return;
    }
    // Simple card board: one card per bon, sorted late first then oldest first
    rows = rows.slice().sort(function (a, b) {
      var la = isLate(a) ? 0 : 1, lb = isLate(b) ? 0 : 1;
      if (la !== lb) return la - lb;
      if ((a.status === 'termine') !== (b.status === 'termine')) return a.status === 'termine' ? 1 : -1;
      return new Date(a.openedAt) - new Date(b.openedAt);
    });
    var h = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px;">';
    rows.forEach(function (b) {
      var v = b.vehicle || {}, k = KIND_META[v.kind] || KIND_META.camion, lines = b.lines || [];
      var m = STATUS_META[b.status] || { color: '#94a3b8' };
      var interv = lines.map(function (l) { return l.intervention; }).filter(Boolean);
      var names = []; lines.forEach(function (l) {
        var n = l.intervenant && l.intervenant.name;
        if (n && names.indexOf(n) === -1) names.push(n);
      });
      var d = daysOpen(b), late = isLate(b);
      var done = lines.filter(function (l) { return l.done; }).length;
      h += '<div style="background:var(--bg-elevated);border:1px solid ' + (late ? 'rgba(239,68,68,.6)' : 'var(--border)') + ';border-left:4px solid ' + (late ? '#ef4444' : m.color) + ';border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
        '<div><div style="font-size:15px;font-weight:800;"><i class="fa-solid ' + k.icon + '" style="color:var(--warning);margin-right:6px;"></i>' +
        '<span style="cursor:pointer;text-decoration:underline dotted;" title="Historique du véhicule" onclick="AtelierUI.showHistory(\'' + esc(b._id) + '\')">' + esc(v.plate || v.name) + '</span></div>' +
        '<div class="at-sub">' + esc(b.ref) + ' · ' + esc(k.label) + (v.name && v.plate ? ' · ' + esc(v.name) : '') + '</div></div>' +
        '<div style="text-align:right;">' + badge(b.status) + erpBadge(b) + '</div></div>' +
        '<div style="font-size:13px;"><b>' + esc(b.panneType || 'Panne') + '</b>' +
        (b.description ? '<div class="at-sub" title="' + esc(b.description) + '">' + esc(b.description.slice(0, 90)) + (b.description.length > 90 ? '…' : '') + '</div>' : '') + '</div>' +
        (interv.length ? '<div class="at-sub"><i class="fa-solid fa-wrench"></i> ' + esc(interv.slice(0, 3).join(', ')) + (interv.length > 3 ? ' +' + (interv.length - 3) : '') + '</div>' : '') +
        (names.length ? '<div class="at-sub"><i class="fa-solid fa-user-gear"></i> ' + esc(names.join(', ')) + '</div>' : '') +
        '<div class="at-sub' + (late ? ' at-late' : '') + '"><i class="fa-solid fa-clock"></i> ' + (late ? '⚠ ' : '') + fmtDays(d) + ' · ouvert le ' + fmtDate(b.openedAt) +
        (lines.length ? ' · ' + done + '/' + lines.length + ' tâches' : '') + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">' + actionButtons(b) + '</div></div>';
    });
    wrap.innerHTML = h + '</div>';
  }

  // ───────────────────────── STATUS FLOW ─────────────────────────
  function askKm(defaultKm) {
    return new Promise(function (resolve) {
      var ov = document.createElement('div');
      ov.className = 'at-ov'; ov.style.zIndex = '10001'; ov.style.alignItems = 'center';
      ov.innerHTML = '<div class="at-modal" style="max-width:420px;">' +
        '<div class="at-mh"><h3><i class="fa-solid fa-oil-can"></i> Remise à zéro vidange</h3></div>' +
        '<p style="color:var(--text-secondary);font-size:13px;margin-top:0;">Ce bon contient une intervention <b>Vidange</b>. Indiquez le kilométrage du camion à la sortie pour remettre le compteur à zéro.</p>' +
        '<div class="at-f"><label>Km à la sortie</label><input type="number" id="atKmClose" min="0" value="' + (defaultKm || '') + '"></div>' +
        '<div class="at-foot"><button class="at-btn" id="atKmSkip">Terminer sans remise à zéro</button>' +
        '<button class="at-btn primary" id="atKmOk">Valider</button></div></div>';
      document.body.appendChild(ov);
      var done = function (v) { ov.remove(); resolve(v); };
      $('atKmOk').onclick = function () { done(Number($('atKmClose').value) || 0); };
      $('atKmSkip').onclick = function () { done(-1); };
      $('atKmClose').focus();
    });
  }

  async function changeStatus(id, status) {
    var b = S.bons.filter(function (x) { return x._id === id; })[0];
    if (!b) return;
    var body = { status: status, by: who() };
    if (status === 'termine') {
      var hasVid = (b.lines || []).some(function (l) { return l.isVidange; });
      if (hasVid && (b.vehicle || {}).kind === 'camion') {
        var km = await askKm((b.vehicle || {}).kmAtEntry);
        if (km > 0) body.kmAtClose = km;
        else if (km < 0) body.skipVidange = true;
      }
    }
    try {
      var r = await api('/api/atelier/bons/' + id + '/status', { method: 'PATCH', body: body });
      var i = S.bons.findIndex(function (x) { return x._id === id; });
      if (i >= 0) S.bons[i] = r.bon;
      renderList();
      toast('Bon ' + b.ref + ' → ' + STATUS_META[status].label, 'success');
      if (r.vidange) {
        if (r.vidange.applied) toast('✅ Vidange remise à zéro à ' + r.vidange.km + ' km', 'success');
        else if (r.vidange.reason === 'km_missing') toast('⚠️ Vidange non remise à zéro : kilométrage manquant', 'warning');
        else if (r.vidange.reason === 'not_a_gps_truck') toast('ℹ️ Vidange non remise à zéro : véhicule sans GPS', 'info');
        else if (r.vidange.reason === 'skipped') toast('ℹ️ Vidange non remise à zéro (choix utilisateur)', 'info');
        else if (r.vidange.reason === 'error') toast('⚠️ Vidange non remise à zéro : erreur serveur', 'warning');
      }
      checkLate();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  // ───────────────────────── MODAL: BON ─────────────────────────
  function emptyLine() {
    return {
      intervention: '', isVidange: false,
      intervenant: { name: '', type: 'externe' },
      piece: { designation: '', family: '', ref: '', sn: '', qty: 1, source: 'externe' },
      note: ''
    };
  }

  function dlOptions(list) {
    return list.map(function (i) { return '<option value="' + esc(i.name) + '">'; }).join('');
  }

  function lineHtml(l, i) {
    var p = l.piece || {}, it = l.intervenant || {};
    var ev = function (path) { return 'oninput="AtelierUI.setLine(' + i + ',\'' + path + '\',this.value)"'; };
    return '<div class="at-ln" data-i="' + i + '">' +
      '<input list="atDlInterv" placeholder="Intervention" value="' + esc(l.intervention) + '" ' + ev('intervention') +
      ' onchange="AtelierUI.lineChanged(' + i + ',\'intervention\')">' +
      '<div style="display:flex;gap:4px;"><input list="atDlIntervenant" placeholder="Intervenant" value="' + esc(it.name) + '" ' + ev('intervenant.name') +
      ' onchange="AtelierUI.lineChanged(' + i + ',\'intervenant\')">' +
      '<select id="atLTyp' + i + '" style="width:84px;flex:none;" onchange="AtelierUI.setLine(' + i + ',\'intervenant.type\',this.value)">' +
      '<option value="externe"' + (it.type !== 'interne' ? ' selected' : '') + '>Externe</option>' +
      '<option value="interne"' + (it.type === 'interne' ? ' selected' : '') + '>Interne</option></select></div>' +
      '<input list="atDlPiece" placeholder="Pièce (désignation)" value="' + esc(p.designation) + '" ' + ev('piece.designation') +
      ' onchange="AtelierUI.lineChanged(' + i + ',\'piece\')">' +
      '<input id="atLFam' + i + '" placeholder="Famille" value="' + esc(p.family) + '" ' + ev('piece.family') + '>' +
      '<input placeholder="N° série (SN)" value="' + esc(p.sn) + '" ' + ev('piece.sn') + '>' +
      '<input type="number" min="1" title="Quantité" value="' + esc(p.qty || 1) + '" ' + ev('piece.qty') + '>' +
      '<label title="Cette intervention remet la vidange à zéro à la clôture"><input type="checkbox" id="atLVid' + i + '"' + (l.isVidange ? ' checked' : '') +
      ' onchange="AtelierUI.setLine(' + i + ',\'isVidange\',this.checked)"> Vidange</label>' +
      '<button class="at-btn danger" title="Supprimer la ligne" onclick="AtelierUI.removeLine(' + i + ')"><i class="fa-solid fa-trash"></i></button></div>';
  }

  function renderLines() {
    var box = $('atLines');
    if (!box) return;
    box.innerHTML = (S.lines.length
      ? '<div class="at-lh"><span>Intervention</span><span>Intervenant</span><span>Pièce</span><span>Famille</span><span>N° série</span><span>Qté</span><span></span><span></span></div>'
      : '<div class="at-sub" style="padding:8px;">Aucune intervention. Ajoutez une ligne pour saisir intervention, intervenant et pièce.</div>') +
      S.lines.map(lineHtml).join('');
  }

  function setLine(i, path, val) {
    var o = S.lines[i];
    if (!o) return;
    var parts = path.split('.');
    for (var k = 0; k < parts.length - 1; k++) o = o[parts[k]];
    o[parts[parts.length - 1]] = (path === 'piece.qty') ? (Number(val) || 1) : val;
  }

  function lineChanged(i, what) {
    var l = S.lines[i];
    if (!l) return;
    var key = function (s) { return String(s || '').trim().toLowerCase(); };
    if (what === 'intervention') {
      var it = S.cat.intervention.filter(function (c) { return key(c.name) === key(l.intervention); })[0];
      if (it && it.isVidange) { l.isVidange = true; var cb = $('atLVid' + i); if (cb) cb.checked = true; }
    } else if (what === 'piece') {
      var pc = S.cat.piece.filter(function (c) { return key(c.name) === key(l.piece.designation); })[0];
      if (pc && pc.family && !l.piece.family) {
        l.piece.family = pc.family;
        var fi = $('atLFam' + i); if (fi) fi.value = pc.family;
      }
    } else if (what === 'intervenant') {
      var iv = S.cat.intervenant.filter(function (c) { return key(c.name) === key(l.intervenant.name); })[0];
      if (iv) {
        l.intervenant.type = iv.interne ? 'interne' : 'externe';
        var ty = $('atLTyp' + i); if (ty) ty.value = l.intervenant.type;
      }
    }
  }

  function addLine() { S.lines.push(emptyLine()); renderLines(); }
  function removeLine(i) { S.lines.splice(i, 1); renderLines(); }

  function historyHtml(b) {
    if (!b || !(b.statusHistory || []).length) return '';
    return '<div class="at-hist">' + b.statusHistory.map(function (h) {
      var m = STATUS_META[h.status] || { label: h.status };
      return '<span>' + esc(m.label) + ' : <b>' + fmtDate(h.at) + '</b>' + (h.by ? ' (' + esc(h.by) + ')' : '') + '</span>';
    }).join('') + '</div>';
  }

  function closeBon() {
    var ov = $('atBonModal');
    if (ov) ov.remove();
  }

  function openBon(id) {
    injectModalCss();
    closeBon();
    var b = id ? S.bons.filter(function (x) { return x._id === id; })[0] : null;
    S.editing = b || null;
    S.vehicle = b ? Object.assign({}, b.vehicle) : null;
    S.lines = b ? JSON.parse(JSON.stringify(b.lines || [])) : [emptyLine()];
    var v = S.vehicle || {};
    var ov = document.createElement('div');
    ov.id = 'atBonModal'; ov.className = 'at-ov';
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) closeBon(); });
    ov.innerHTML = '<div class="at-modal">' +
      '<div class="at-mh"><h3><i class="fa-solid fa-file-contract"></i> ' + (b ? 'Bon ' + esc(b.ref) : 'Nouveau bon de réparation') + '</h3>' +
      '<div>' + (b ? badge(b.status) + ' ' : '') + '<button class="at-x" onclick="AtelierUI.closeBon()">✕</button></div></div>' +
      '<div class="at-grid">' +
      '<div class="at-f full"><label>Véhicule *</label>' +
      '<div id="atVSel"></div>' +
      '<input id="atVSearch" autocomplete="off" placeholder="Rechercher camion, remorque ou véhicule léger (nom, immatriculation, châssis)…"' + (b ? ' style="display:none"' : '') + '>' +
      '<div class="at-pick" id="atVPick" style="display:none;"></div></div>' +
      '<div class="at-f"><label>Km à l\'entrée</label><input type="number" id="atKm" min="0" value="' + esc(v.kmAtEntry || '') + '" placeholder="Requis pour la remise à zéro vidange"></div>' +
      '<div class="at-f"><label>Remorque attelée</label><input id="atTrailer" value="' + esc(v.attachedTrailer || '') + '"></div>' +
      '<div class="at-f"><label>Date d\'ouverture</label><input type="datetime-local" id="atOpened" value="' + toLocalInput(b && b.openedAt) + '"></div>' +
      '<div class="at-f"><label>Type de panne *</label><input id="atPanne" list="atDlPanne" autocomplete="off" placeholder="Choisir ou saisir une nouvelle panne" value="' + esc(b ? b.panneType : '') + '"></div>' +
      '<div class="at-f full"><label>Description</label><textarea id="atDesc" rows="2" placeholder="Symptômes, remarques…">' + esc(b ? b.description : '') + '</textarea></div></div>' +
      '<div class="at-sec"><span>Interventions &amp; pièces</span><button class="at-btn" onclick="AtelierUI.addLine()"><i class="fa-solid fa-plus"></i> Ajouter une ligne</button></div>' +
      '<div id="atLines"></div>' +
      '<datalist id="atDlPanne">' + dlOptions(S.cat.panne) + '</datalist>' +
      '<datalist id="atDlInterv"></datalist>' +
      '<datalist id="atDlPiece">' + dlOptions(S.cat.piece) + '</datalist>' +
      '<datalist id="atDlIntervenant">' + dlOptions(S.cat.intervenant) + '</datalist>' +
      historyHtml(b) +
      '<div class="at-foot"><div>' + (b ? '<button class="at-btn danger" onclick="AtelierUI.deleteBon(\'' + esc(b._id) + '\')"><i class="fa-solid fa-trash"></i> Supprimer</button>' : '') + '</div>' +
      '<div style="display:flex;gap:8px;">' + (b ? '<button class="at-btn" title="Télécharger le bon en PDF" onclick="AtelierUI.exportPdf(\'' + esc(b._id) + '\')"><i class="fa-solid fa-file-pdf"></i> PDF</button>' : '') +
      '<button class="at-btn" onclick="AtelierUI.closeBon()">Annuler</button>' +
      '<button class="at-btn primary" id="atSaveBtn" onclick="AtelierUI.saveBon()"><i class="fa-solid fa-save"></i> Enregistrer</button></div></div></div>';
    document.body.appendChild(ov);
    renderVehicleSel();
    renderLines();
    loadInterventions(b ? b.panneType : '');
    $('atPanne').addEventListener('change', function (e) { loadInterventions(e.target.value.trim()); });
    var vs = $('atVSearch');
    vs.addEventListener('input', debounce(function () { searchVehicles(vs.value); }, 250));
    vs.addEventListener('focus', function () { searchVehicles(vs.value); });
    document.addEventListener('mousedown', outsidePick);
  }

  function outsidePick(e) {
    var pick = $('atVPick');
    if (!pick) { document.removeEventListener('mousedown', outsidePick); return; }
    if (e.target.id !== 'atVSearch' && !pick.contains(e.target)) pick.style.display = 'none';
  }

  // ───────────────────────── VEHICLE PICKER ─────────────────────────
  var vSeq = 0;
  S.vResults = [];

  function renderVehicleSel() {
    var box = $('atVSel'), search = $('atVSearch');
    if (!box) return;
    var v = S.vehicle;
    if (!v) { box.innerHTML = ''; if (search) search.style.display = ''; return; }
    var k = KIND_META[v.kind] || KIND_META.camion;
    box.innerHTML = '<div class="at-vsel"><i class="fa-solid ' + k.icon + '" style="color:var(--warning);font-size:18px;"></i>' +
      '<div style="flex:1;"><b>' + esc(v.plate || v.name) + '</b><div class="at-sub">' + esc(k.label) + (v.name && v.plate ? ' · ' + esc(v.name) : '') +
      (v.chassis ? ' · Châssis ' + esc(v.chassis) : '') + '</div></div>' +
      (S.editing ? '' : '<button class="at-btn" onclick="AtelierUI.clearVehicle()">Changer</button>') + '</div>';
    if (search) search.style.display = 'none';
  }

  async function searchVehicles(q) {
    var seq = ++vSeq, pick = $('atVPick');
    if (!pick) return;
    q = (q || '').trim();
    try {
      var list = await api('/api/atelier/vehicles?q=' + encodeURIComponent(q));
      if (seq !== vSeq) return;
      S.vResults = list.slice(0, 40);
      var h = S.vResults.map(function (v, i) {
        var k = KIND_META[v.kind] || KIND_META.camion;
        return '<div onclick="AtelierUI.pickVehicle(' + i + ')"><i class="fa-solid ' + k.icon + '" style="color:var(--warning);margin-right:8px;"></i><b>' +
          esc(v.plate || v.name) + '</b> <span class="at-sub">' + esc(k.label) + (v.name && v.plate ? ' · ' + esc(v.name) : '') + '</span></div>';
      }).join('');
      if (q) h += '<div onclick="AtelierUI.createLight()" style="color:var(--warning-light);"><i class="fa-solid fa-plus-circle"></i> Ajouter « ' + esc(q) + ' » comme véhicule léger</div>';
      if (!h) h = '<div class="at-sub">Aucun véhicule. Saisissez une immatriculation pour en créer un.</div>';
      pick.innerHTML = h;
      pick.style.display = 'block';
    } catch (e) { toast('Recherche véhicule : ' + e.message, 'error'); }
  }

  function pickVehicle(i) {
    var v = S.vResults[i];
    if (!v) return;
    S.vehicle = {
      kind: v.kind, refId: v.refId, deviceId: v.deviceId, plate: v.plate, name: v.name,
      chassis: v.chassis, attachedTrailer: v.attachedTrailer || v.attachedTruck || '', kmAtEntry: 0
    };
    var t = $('atTrailer'); if (t && v.kind === 'camion') t.value = v.attachedTrailer || '';
    $('atVPick').style.display = 'none';
    renderVehicleSel();
  }

  async function createLight() {
    var plate = ($('atVSearch').value || '').trim();
    if (!plate) return;
    try {
      var r = await api('/api/atelier/vehicles', { method: 'POST', body: { plate: plate } });
      var d = r.vehicle;
      S.vehicle = { kind: 'vehicule', refId: String(d._id), plate: d.plate, name: d.name || '', chassis: d.chassis || '', attachedTrailer: '', kmAtEntry: 0 };
      $('atVPick').style.display = 'none';
      renderVehicleSel();
      toast('Véhicule léger « ' + d.plate + ' » ajouté', 'success');
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  function clearVehicle() { S.vehicle = null; renderVehicleSel(); var s = $('atVSearch'); if (s) { s.value = ''; s.focus(); } }

  // ───────────────────────── SAVE / DELETE ─────────────────────────
  // Remember the Vidange flag of each intervention in the catalogue (per panne type)
  async function syncVidangeFlags(panne) {
    var seen = {};
    for (var i = 0; i < S.lines.length; i++) {
      var l = S.lines[i], name = (l.intervention || '').trim();
      if (!name || seen[name.toLowerCase()]) continue;
      seen[name.toLowerCase()] = true;
      var known = S.cat.intervention.filter(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })[0];
      if ((known && !!known.isVidange !== !!l.isVidange) || (!known && l.isVidange)) {
        await api('/api/atelier/catalog', { method: 'POST', body: { kind: 'intervention', name: name, parent: panne, isVidange: !!l.isVidange } });
      }
    }
  }

  async function saveBon() {
    var panne = ($('atPanne').value || '').trim();
    if (!S.vehicle) return toast('Choisissez un véhicule', 'warning');
    if (!panne) return toast('Le type de panne est requis', 'warning');
    var btn = $('atSaveBtn');
    btn.disabled = true;
    try {
      await syncVidangeFlags(panne);
      var vehicle = Object.assign({}, S.vehicle, {
        kmAtEntry: Number($('atKm').value) || 0,
        attachedTrailer: ($('atTrailer').value || '').trim()
      });
      var body = {
        vehicle: vehicle, panneType: panne, description: $('atDesc').value,
        openedAt: $('atOpened').value ? new Date($('atOpened').value).toISOString() : undefined,
        lines: S.lines, by: who()
      };
      var r = S.editing
        ? await api('/api/atelier/bons/' + S.editing._id, { method: 'PUT', body: body })
        : await api('/api/atelier/bons', { method: 'POST', body: body });
      toast('Bon ' + r.bon.ref + (S.editing ? ' mis à jour' : ' créé'), 'success');
      closeBon();
      await Promise.all([loadBons(), loadCatalog()]);
      renderList();
    } catch (e) {
      toast('Erreur : ' + e.message, 'error');
      btn.disabled = false;
    }
  }

  async function deleteBon(id) {
    var b = S.bons.filter(function (x) { return x._id === id; })[0];
    if (!b || !confirm('Supprimer définitivement le bon ' + b.ref + ' ?')) return;
    try {
      await api('/api/atelier/bons/' + id, { method: 'DELETE' });
      toast('Bon ' + b.ref + ' supprimé', 'success');
      closeBon();
      await loadBons();
      renderList();
      checkLate();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  // ───────────────────────── PUBLIC API ─────────────────────────
  // ───────────────────────── OVERDUE ALERTS ─────────────────────────
  // Polls /api/atelier/alerts: badge on the Maintenance menu button + notification-bell entry.
  var LATE_POLL_MS = 30 * 60 * 1000;
  var lateTimer = null;

  function setMenuBadge(n) {
    var btn = document.querySelector('.tab-button[data-tab="vidangeSection"]');
    if (!btn) return;
    var el = btn.querySelector('.at-menu-badge');
    if (!n) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('span');
      el.className = 'at-menu-badge';
      el.style.cssText = 'background:#ef4444;color:#fff;border-radius:10px;padding:1px 6px;font-size:10px;font-weight:800;margin-left:6px;';
      btn.appendChild(el);
    }
    el.textContent = n;
    el.title = n + ' bon(s) de réparation en retard (Atelier Biskra)';
  }

  async function checkLate() {
    try {
      var r = await api('/api/atelier/alerts');
      if (r && Number(r.lateDays) > 0) S.lateDays = Number(r.lateDays);
      var n = (r && r.count) || 0;
      setMenuBadge(n);
      if (n > 0 && typeof window.pushNotification === 'function') {
        var worst = r.late.slice(0, 3).map(function (x) {
          return x.plate + ' (' + x.ref + ', ' + fmtDays(x.ageDays) + ')';
        }).join(' · ');
        window.pushNotification('atelier_late', {
          title: '🛠️ Atelier Biskra : ' + n + ' bon' + (n > 1 ? 's' : '') + ' en retard',
          body: worst + (n > 3 ? ' …' : '') + ' — au-delà de ' + r.lateDays + ' j',
          severity: 'warning'
        });
      }
    } catch (e) { /* silent: alerts must never disturb the UI */ }
  }

  function startLatePolling() {
    if (lateTimer) return;
    // first check after the notification startup phase (30 s), then every 30 min
    setTimeout(checkLate, 35000);
    lateTimer = setInterval(checkLate, LATE_POLL_MS);
  }

  async function refresh() {
    try {
      await Promise.all([loadBons(), loadSettings(), loadCatalog()]);
      renderList();
      checkLate();
    } catch (e) {
      var w = $('atTableWrap');
      if (w) w.innerHTML = '<div class="at-empty" style="color:var(--danger-light);">Impossible de charger les bons : ' + esc(e.message) + '</div>';
    }
  }

  function init() {
    injectCss();
    renderSubTabs();
    renderShell();
    startLatePolling();
  }

  function onTabOpen() {
    if (!$('atelierRoot') || !$('atSearch')) init();
    renderSubTabs();
    renderViews();
    refresh().then(function () { if (S.view !== 'bons') setView(S.view); });
  }

  window.AtelierUI = {
    init: init, onTabOpen: onTabOpen, refresh: refresh,
    setStatus: function (s) { S.filters.status = s; renderList(); },
    setView: setView, showHistory: showHistory,
    setLateDays: function (n) { if (Number(n) > 0) { S.lateDays = Number(n); if (S.loaded) renderList(); } },
    reloadCatalog: loadCatalog, ensureModalCss: injectModalCss,
    changeStatus: changeStatus,
    openBon: openBon, closeBon: closeBon, saveBon: saveBon, deleteBon: deleteBon,
    addLine: addLine, removeLine: removeLine, setLine: setLine, lineChanged: lineChanged,
    pickVehicle: pickVehicle, createLight: createLight, clearVehicle: clearVehicle,
    renderSubTabs: renderSubTabs,
    getFiltered: filtered,
    getLateDays: function () { return S.lateDays; },
    exportPdf: function (id) { if (window.AtelierExport) window.AtelierExport.pdf(id); else toast('Module PDF non chargé', 'error'); },
    exportXlsx: function () { if (window.AtelierExport) window.AtelierExport.xlsx(); else toast('Module Excel non chargé', 'error'); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* ═══════════════════════════════════════════════════════════════════
   Maintenance — Atelier Biskra : Phase 3
   KPIs dashboard, settings screen (late threshold + catalogue),
   vehicle history modal. Extends window.AtelierUI (maintenance-atelier.js)
   Backend: /api/atelier/kpis, /settings, /catalog, /vehicle-history
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STATUS_META = {
    ouvert:           { label: 'Ouvert',           color: '#38bdf8' },
    en_cours:         { label: 'En cours',         color: '#f59e0b' },
    en_attente_piece: { label: 'En attente pièce', color: '#a78bfa' },
    termine:          { label: 'Terminé',          color: '#10b981' }
  };
  var KIND_ICON = { camion: 'fa-truck', remorque: 'fa-trailer', vehicule: 'fa-car-side' };
  var DAY = 86400000;

  var P = { kpi: null, cat: { panne: [], intervention: [], piece: [], intervenant: [] }, setTab: 'panne', openPanne: '' };

  function baseUrl() {
    try { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
    catch (e) { return ''; }
  }
  async function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: {} };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    var res = await fetch(baseUrl() + path, init);
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || ('Erreur ' + res.status));
    return data;
  }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(id) { return document.getElementById(id); }
  function toast(msg, type) {
    if (typeof window.showToast === 'function') window.showToast(msg, type || 'info');
    else console.log('[Atelier]', msg);
  }
  function fmtDate(d) {
    if (!d) return '—';
    var x = new Date(d);
    if (isNaN(x)) return '—';
    return x.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  function fmtDays(n) {
    n = Number(n) || 0;
    return n < 1 ? Math.round(n * 24) + ' h' : n.toFixed(1).replace('.0', '') + ' j';
  }
  // inline-handler safe string (for onclick="...('x')")
  function js(s) { return esc(String(s === undefined || s === null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")); }

  function badge(status) {
    var m = STATUS_META[status] || { label: status, color: '#94a3b8' };
    return '<span class="at-badge" style="background:' + m.color + '22;color:' + m.color + ';">' + esc(m.label) + '</span>';
  }

  function injectCss() {
    if ($('atelierCss3')) return;
    var st = document.createElement('style');
    st.id = 'atelierCss3';
    st.textContent = [
      '.ap-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:16px}',
      '.ap-card{background:var(--bg-elevated);border:1px solid var(--border);border-radius:14px;padding:14px 16px}',
      '.ap-card .v{font-size:28px;font-weight:800;color:var(--text-primary);line-height:1.1}',
      '.ap-card .l{font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.5px;font-weight:700;margin-top:4px}',
      '.ap-card.warn .v{color:var(--danger-light)}',
      '.ap-card.ok .v{color:var(--success,#10b981)}',
      '.ap-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;margin-bottom:14px}',
      '.ap-box{background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:14px 16px;min-width:0}',
      '.ap-box h4{margin:0 0 10px;font-size:13px;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.5px;display:flex;align-items:center;gap:8px}',
      '.ap-bar{height:8px;border-radius:6px;background:var(--bg-hover);overflow:hidden;min-width:60px}',
      '.ap-bar i{display:block;height:100%;background:var(--warning);border-radius:6px}',
      '.ap-link{cursor:pointer;color:var(--warning-light,#fbbf24);font-weight:800;text-decoration:underline dotted}',
      '.ap-views{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}',
      '.ap-note{font-size:12px;color:var(--text-muted);margin:6px 0 0}',
      '.ap-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}',
      '.ap-row input,.ap-row select{padding:8px 11px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:9px;color:var(--text-primary);font-size:13px}',
      '.ap-tag{display:inline-block;padding:2px 8px;border-radius:12px;font-size:10px;font-weight:800;background:var(--bg-hover);color:var(--text-secondary);margin-left:6px}',
      '.ap-tag.vid{background:rgba(245,158,11,.18);color:var(--warning-light,#fbbf24)}',
      '.ap-sublist{margin:6px 0 10px 18px;padding-left:12px;border-left:2px solid var(--border)}',
      '.ap-it{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);font-size:13px}',
      '.ap-it .acts{display:flex;gap:6px;flex-shrink:0}',
      '@media(max-width:560px){.ap-cols{grid-template-columns:1fr}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function table(head, rows, empty) {
    if (!rows.length) return '<div class="at-sub" style="padding:10px 0;">' + esc(empty || 'Aucune donnée.') + '</div>';
    return '<div style="overflow-x:auto;"><table class="at-table"><thead><tr>' +
      head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function plateLink(plate, kind) {
    if (!plate || plate === '—') return esc(plate || '—');
    return '<i class="fa-solid ' + (KIND_ICON[kind] || 'fa-truck') + '" style="color:var(--warning);margin-right:6px;"></i>' +
      '<span class="ap-link" onclick="AtelierPlus.openHistory({plate:\'' + js(plate) + '\'})">' + esc(plate) + '</span>';
  }

  function card(v, l, cls) {
    return '<div class="ap-card ' + (cls || '') + '"><div class="v">' + esc(v) + '</div><div class="l">' + esc(l) + '</div></div>';
  }

  function barRow(label, count, max, extra) {
    var pct = max ? Math.max(4, Math.round(count / max * 100)) : 0;
    return '<tr><td>' + label + '</td><td style="width:38%;"><div class="ap-bar"><i style="width:' + pct + '%"></i></div></td>' +
      '<td style="text-align:right;white-space:nowrap;"><b>' + esc(count) + '</b>' + (extra ? ' <span class="at-sub">' + esc(extra) + '</span>' : '') + '</td></tr>';
  }

  // ───────────────────────── KPI DASHBOARD ─────────────────────────
  async function renderKpis(box) {
    if (!box) return;
    injectCss();
    box.innerHTML = '<div class="at-empty"><i class="fa-solid fa-spinner fa-spin"></i> Calcul des indicateurs…</div>';
    var k;
    try { k = P.kpi = await api('/api/atelier/kpis'); }
    catch (e) {
      box.innerHTML = '<div class="at-empty" style="color:var(--danger-light);">Impossible de charger les KPIs : ' + esc(e.message) + '</div>';
      return;
    }
    var c = k.counts || {}, m = k.month || {};
    var h = '<div class="ap-cards">' +
      card(k.vehiclesDown, 'Véhicules immobilisés', k.vehiclesDown ? 'warn' : 'ok') +
      card((k.late || []).length, 'Bons en retard (> ' + k.lateDays + ' j)', (k.late || []).length ? 'warn' : 'ok') +
      card(fmtDays(k.mttrDays), 'Durée moy. de réparation') +
      card(fmtDays(k.waitPartAvgDays), 'Attente pièce moyenne') +
      card(m.total || 0, 'Bons ce mois-ci') +
      card(k.totalBons || 0, 'Bons au total') + '</div>';

    h += '<div class="ap-cols">';
    // status distribution
    var maxS = Math.max(1, c.ouvert || 0, c.en_cours || 0, c.en_attente_piece || 0, c.termine || 0);
    var stRows = Object.keys(STATUS_META).map(function (s) {
      return barRow(badge(s), c[s] || 0, maxS, 'ce mois : ' + (m[s] || 0));
    });
    h += '<div class="ap-box"><h4><i class="fa-solid fa-chart-simple"></i> Bons par statut</h4>' +
      '<table class="at-table"><tbody>' + stRows.join('') + '</tbody></table></div>';

    // down now
    var downRows = (k.downNow || []).map(function (d) {
      var late = d.ageDays > k.lateDays;
      return '<tr><td>' + plateLink(d.plate, d.kind) + '</td><td>' + esc(d.panneType || '—') + '</td><td>' + badge(d.status) + '</td>' +
        '<td class="' + (late ? 'at-late' : '') + '" style="white-space:nowrap;">' + (late ? '⚠ ' : '') + fmtDays(d.ageDays) + '</td></tr>';
    });
    h += '<div class="ap-box"><h4><i class="fa-solid fa-truck-ramp-box"></i> Immobilisés maintenant</h4>' +
      table(['Véhicule', 'Panne', 'Statut', 'Depuis'], downRows, 'Aucun véhicule immobilisé 🎉') + '</div>';

    // days down per vehicle
    var dd = k.daysDownPerVehicle || [], maxD = dd.length ? dd[0].days || 1 : 1;
    var ddRows = dd.map(function (v) {
      return '<tr><td>' + plateLink(v.plate, v.kind) + '</td><td style="width:34%;"><div class="ap-bar"><i style="width:' + Math.max(4, Math.round(v.days / maxD * 100)) + '%"></i></div></td>' +
        '<td style="text-align:right;white-space:nowrap;"><b>' + fmtDays(v.days) + '</b> <span class="at-sub">' + v.bons + ' bon(s)</span></td></tr>';
    });
    h += '<div class="ap-box"><h4><i class="fa-solid fa-calendar-xmark"></i> Jours d\'immobilisation par véhicule</h4>' +
      (ddRows.length ? '<table class="at-table"><tbody>' + ddRows.join('') + '</tbody></table>' : '<div class="at-sub">Aucune donnée.</div>') + '</div>';

    // top pannes
    var tp = k.topPannes || [], maxP = tp.length ? tp[0].count : 1;
    h += '<div class="ap-box"><h4><i class="fa-solid fa-triangle-exclamation"></i> Pannes les plus fréquentes</h4>' +
      (tp.length ? '<table class="at-table"><tbody>' + tp.map(function (p) { return barRow(esc(p.panne), p.count, maxP); }).join('') + '</tbody></table>'
        : '<div class="at-sub">Aucune donnée.</div>') + '</div>';

    // repeat breakdowns
    var rep = (k.repeatBreakdowns || []).map(function (r) {
      return '<tr><td>' + plateLink(r.plate) + '</td><td>' + r.bons + '</td><td class="at-late">' + r.repeats + '</td></tr>';
    });
    h += '<div class="ap-box"><h4><i class="fa-solid fa-rotate-left"></i> Pannes répétées (&lt; 30 j)</h4>' +
      table(['Véhicule', 'Bons', 'Répétitions'], rep, 'Aucune panne répétée.') + '</div>';

    // intervenants
    var iv = (k.intervenants || []).map(function (i) {
      return '<tr><td><b>' + esc(i.name) + '</b><span class="ap-tag">' + (i.type === 'interne' ? 'interne' : 'externe') + '</span></td>' +
        '<td>' + i.bons + '</td><td>' + i.interventions + '</td><td>' + (i.avgResolutionDays === null ? '—' : fmtDays(i.avgResolutionDays)) + '</td></tr>';
    });
    h += '<div class="ap-box"><h4><i class="fa-solid fa-user-gear"></i> Intervenants</h4>' +
      table(['Nom', 'Bons', 'Interv.', 'Résolution moy.'], iv, 'Aucun intervenant renseigné.') + '</div>';

    // top pieces
    var pcs = k.topPieces || [], maxPc = pcs.length ? pcs[0].count : 1;
    h += '<div class="ap-box"><h4><i class="fa-solid fa-gears"></i> Pièces les plus utilisées</h4>' +
      (pcs.length ? '<table class="at-table"><tbody>' + pcs.map(function (p) {
        return barRow(esc(p.designation) + (p.family ? ' <span class="at-sub">' + esc(p.family) + '</span>' : ''), p.count, maxPc);
      }).join('') + '</tbody></table>' : '<div class="at-sub">Aucune pièce enregistrée.</div>') + '</div>';

    h += '</div><p class="ap-note">Cliquez sur une immatriculation pour ouvrir l\'historique du véhicule (pièces et numéros de série inclus).</p>';
    box.innerHTML = h;
  }

  // ───────────────────────── VEHICLE HISTORY ─────────────────────────
  function closeHistory() {
    var o = $('atHistOv'); if (o) o.remove();
    document.removeEventListener('keydown', histKey);
  }
  function histKey(e) { if (e.key === 'Escape') closeHistory(); }

  async function openHistory(v) {
    v = v || {};
    if (!v.plate && !v.refId) return;
    if (window.AtelierUI && window.AtelierUI.ensureModalCss) window.AtelierUI.ensureModalCss();
    injectCss();
    closeHistory();
    var ov = document.createElement('div');
    ov.className = 'at-ov'; ov.id = 'atHistOv';
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) closeHistory(); });
    ov.innerHTML = '<div class="at-modal"><div class="at-mh"><h3><i class="fa-solid fa-clock-rotate-left"></i> Historique — ' +
      esc(v.plate || v.name || '') + '</h3><button class="at-x" onclick="AtelierPlus.closeHistory()">✕</button></div>' +
      '<div id="atHistBody"><div class="at-empty"><i class="fa-solid fa-spinner fa-spin"></i> Chargement…</div></div></div>';
    document.body.appendChild(ov);
    document.addEventListener('keydown', histKey);

    var r;
    try {
      var qs = [];
      if (v.plate) qs.push('plate=' + encodeURIComponent(v.plate));
      if (v.refId) qs.push('refId=' + encodeURIComponent(v.refId));
      r = await api('/api/atelier/vehicle-history?' + qs.join('&'));
    } catch (e) {
      $('atHistBody').innerHTML = '<div class="at-empty" style="color:var(--danger-light);">' + esc(e.message) + '</div>';
      return;
    }
    var bons = r.bons || [], now = Date.now();
    var totalMs = 0, closed = 0;
    bons.forEach(function (b) {
      var end = b.closedAt ? new Date(b.closedAt).getTime() : now;
      totalMs += Math.max(0, end - new Date(b.openedAt).getTime());
      if (b.status === 'termine') closed++;
    });
    var first = bons[0] && bons[0].vehicle ? bons[0].vehicle : {};
    var h = '<div class="at-vsel" style="margin-bottom:14px;"><i class="fa-solid ' + (KIND_ICON[first.kind] || 'fa-truck') + '"></i>' +
      '<div><b>' + esc(first.plate || v.plate || '') + '</b>' + (first.name ? ' · ' + esc(first.name) : '') +
      (first.chassis ? '<div class="at-sub">Châssis : ' + esc(first.chassis) + '</div>' : '') + '</div></div>';
    h += '<div class="ap-cards">' + card(r.total || 0, 'Bons au total') + card(closed, 'Terminés') +
      card(fmtDays(totalMs / DAY), 'Immobilisation cumulée') +
      card(r.repeatBreakdown ? 'Oui' : 'Non', 'Panne répétée (< 30 j)', r.repeatBreakdown ? 'warn' : 'ok') + '</div>';

    var rows = bons.map(function (b) {
      var end = b.closedAt ? new Date(b.closedAt) : new Date();
      var d = Math.max(0, (end - new Date(b.openedAt)) / DAY);
      var iv = (b.lines || []).map(function (l) {
        return esc(l.intervention || '—') + (l.intervenant && l.intervenant.name ? ' <span class="at-sub">(' + esc(l.intervenant.name) + ')</span>' : '');
      }).join('<br>');
      return '<tr><td><span class="ap-link" onclick="AtelierPlus.openBonFromHistory(\'' + js(b._id) + '\')">' + esc(b.ref) + '</span></td>' +
        '<td>' + esc(b.panneType || '—') + '</td><td>' + (iv || '<span class="at-sub">—</span>') + '</td><td>' + badge(b.status) + '</td>' +
        '<td style="white-space:nowrap;">' + fmtDate(b.openedAt) + '</td><td style="white-space:nowrap;">' + fmtDate(b.closedAt) + '</td>' +
        '<td style="white-space:nowrap;">' + fmtDays(d) + '</td></tr>';
    });
    h += '<div class="at-sec"><span>Bons de réparation</span></div>' +
      table(['Réf', 'Panne', 'Interventions', 'Statut', 'Ouvert le', 'Clôturé le', 'Durée'], rows, 'Aucun bon pour ce véhicule.');

    var prow = (r.pieces || []).map(function (p) {
      return '<tr><td>' + esc(p.bonRef) + '</td><td>' + fmtDate(p.date) + '</td><td>' + esc(p.designation || '—') + '</td>' +
        '<td>' + esc(p.family || '') + '</td><td>' + esc(p.ref || '') + '</td><td><b>' + esc(p.sn || '') + '</b></td><td>' + esc(p.qty || 1) + '</td></tr>';
    });
    h += '<div class="at-sec"><span>Pièces posées &amp; numéros de série</span></div>' +
      table(['Bon', 'Date', 'Désignation', 'Famille', 'Réf', 'N° série', 'Qté'], prow, 'Aucune pièce enregistrée.');
    $('atHistBody').innerHTML = h;
  }

  function openBonFromHistory(id) {
    closeHistory();
    if (window.AtelierUI) window.AtelierUI.openBon(id);
  }

  // ───────────────────────── SETTINGS ─────────────────────────
  var CAT_TABS = [
    ['panne', 'Pannes &amp; interventions', 'fa-triangle-exclamation'],
    ['piece', 'Pièces', 'fa-gears'],
    ['intervenant', 'Intervenants', 'fa-user-gear']
  ];
  var CAT_KINDS = ['panne', 'intervention', 'piece', 'intervenant'];

  async function loadCat() {
    var r = await Promise.all(CAT_KINDS.map(function (k) { return api('/api/atelier/catalog?kind=' + k + '&limit=1000'); }));
    CAT_KINDS.forEach(function (k, i) { P.cat[k] = r[i]; });
    if (window.AtelierUI && window.AtelierUI.reloadCatalog) window.AtelierUI.reloadCatalog();
  }

  function findItem(id) {
    for (var i = 0; i < CAT_KINDS.length; i++) {
      var f = P.cat[CAT_KINDS[i]].filter(function (x) { return x._id === id; })[0];
      if (f) return f;
    }
    return null;
  }

  async function renderSettings(box) {
    if (!box) return;
    injectCss();
    box.innerHTML = '<div class="at-empty"><i class="fa-solid fa-spinner fa-spin"></i> Chargement…</div>';
    var late = 3;
    try {
      var s = await api('/api/atelier/settings');
      if (s && Number(s.lateDays) > 0) late = Number(s.lateDays);
      await loadCat();
    } catch (e) {
      box.innerHTML = '<div class="at-empty" style="color:var(--danger-light);">Impossible de charger les paramètres : ' + esc(e.message) + '</div>';
      return;
    }
    var tabs = CAT_TABS.map(function (t) {
      return '<button class="at-chip' + (P.setTab === t[0] ? ' active' : '') + '" onclick="AtelierPlus.setCatTab(\'' + t[0] + '\')">' +
        '<i class="fa-solid ' + t[2] + '"></i> ' + t[1] + '<b>' + P.cat[t[0]].length + '</b></button>';
    }).join('');
    box.innerHTML =
      '<div class="ap-box" style="margin-bottom:14px;"><h4><i class="fa-solid fa-hourglass-end"></i> Alerte de retard</h4>' +
      '<div class="ap-row"><span>Un bon est « en retard » après</span>' +
      '<input type="number" id="apLate" min="1" max="60" step="1" value="' + late + '" style="width:80px;"> <span>jour(s) d\'ouverture</span>' +
      '<button class="at-btn primary" onclick="AtelierPlus.saveLate()"><i class="fa-solid fa-floppy-disk"></i> Enregistrer</button></div></div>' +
      '<div class="ap-box"><h4><i class="fa-solid fa-book"></i> Catalogue (auto-appris à la saisie des bons)</h4>' +
      '<div class="at-chips" id="apCatTabs">' + tabs + '</div>' +
      '<div class="ap-row"><input type="search" id="apCatQ" placeholder="Filtrer…" style="min-width:240px;" oninput="AtelierPlus.filterCat(this.value)">' +
      '<span id="apAddBox"></span></div>' +
      '<div id="apCatList"></div></div>';
    renderCatList();
  }

  async function saveLate() {
    var n = parseInt(($('apLate') || {}).value, 10);
    if (!(n >= 1 && n <= 60)) { toast('Entrez un nombre de jours entre 1 et 60', 'warning'); return; }
    try {
      var r = await api('/api/atelier/settings', { method: 'PUT', body: { lateDays: n } });
      if (window.AtelierUI && window.AtelierUI.setLateDays) window.AtelierUI.setLateDays(r.lateDays);
      toast('Seuil de retard enregistré : ' + r.lateDays + ' j', 'success');
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  function setCatTab(t) {
    P.setTab = t; P.q = '';
    renderSettings($('atViewSet'));
  }
  function filterCat(v) { P.q = String(v || '').toLowerCase(); renderCatList(); }

  async function mutate(fn, okMsg) {
    try {
      await fn();
      await loadCat();
      renderCatList(); refreshTabCounts();
      if (okMsg) toast(okMsg, 'success');
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }
  function refreshTabCounts() {
    var el = $('apCatTabs'); if (!el) return;
    el.innerHTML = CAT_TABS.map(function (t) {
      return '<button class="at-chip' + (P.setTab === t[0] ? ' active' : '') + '" onclick="AtelierPlus.setCatTab(\'' + t[0] + '\')">' +
        '<i class="fa-solid ' + t[2] + '"></i> ' + t[1] + '<b>' + P.cat[t[0]].length + '</b></button>';
    }).join('');
  }

  function actBtn(icon, title, fn, id, cls) {
    return '<button class="at-btn ' + (cls || '') + '" title="' + esc(title) + '" onclick="AtelierPlus.' + fn + '(\'' + js(id) + '\')"><i class="fa-solid ' + icon + '"></i></button>';
  }
  function matches(it) {
    if (!P.q) return true;
    return [it.name, it.family, it.phone, it.specialty, it.parent].join(' ').toLowerCase().indexOf(P.q) !== -1;
  }

  function renderAddBox() {
    var el = $('apAddBox'); if (!el) return;
    var inp = function (id, ph, w) { return '<input id="' + id + '" placeholder="' + ph + '" style="width:' + (w || 160) + 'px;">'; };
    var btn = '<button class="at-btn primary" onclick="AtelierPlus.addItem()"><i class="fa-solid fa-plus"></i> Ajouter</button>';
    if (P.setTab === 'panne') el.innerHTML = inp('apN1', 'Nouveau type de panne', 220) + ' ' + btn;
    else if (P.setTab === 'piece') el.innerHTML = inp('apN1', 'Désignation', 220) + ' ' + inp('apN2', 'Famille', 140) + ' ' + btn;
    else el.innerHTML = inp('apN1', 'Nom', 180) + ' ' + inp('apN2', 'Téléphone', 130) + ' ' + inp('apN3', 'Spécialité', 140) +
      ' <select id="apN4"><option value="externe">Externe</option><option value="interne">Interne</option></select> ' + btn;
  }

  function renderCatList() {
    var list = $('apCatList'); if (!list) return;
    renderAddBox();
    var t = P.setTab, h = '';
    if (t === 'panne') {
      var ps = P.cat.panne.filter(function (p) {
        return matches(p) || P.cat.intervention.some(function (i) { return i.parentKey === p.nameKey && matches(i); });
      });
      ps.forEach(function (p) {
        var subs = P.cat.intervention.filter(function (i) { return i.parentKey === p.nameKey; });
        var open = P.openPanne === p._id || !!P.q;
        h += '<div class="ap-it" style="font-weight:700;"><span style="cursor:pointer;" onclick="AtelierPlus.togglePanne(\'' + js(p._id) + '\')">' +
          '<i class="fa-solid fa-chevron-' + (open ? 'down' : 'right') + '" style="width:14px;"></i> ' + esc(p.name) +
          '<span class="ap-tag">' + subs.length + ' interv.</span><span class="ap-tag">' + (p.usageCount || 0) + '×</span></span>' +
          '<span class="acts">' + actBtn('fa-plus', 'Ajouter une intervention', 'addInterv', p._id) +
          actBtn('fa-pen', 'Renommer', 'renameItem', p._id) + actBtn('fa-trash', 'Supprimer', 'delItem', p._id, 'danger') + '</span></div>';
        if (open) {
          h += '<div class="ap-sublist">' + (subs.length ? subs.map(function (i) {
            return '<div class="ap-it"><span>' + esc(i.name) +
              '<span class="ap-tag' + (i.isVidange ? ' vid' : '') + '" style="cursor:pointer;" title="Cliquer pour basculer" onclick="AtelierPlus.toggleVid(\'' + js(i._id) + '\')">' +
              (i.isVidange ? '🛢 Vidange (reset compteur)' : 'normale') + '</span></span><span class="acts">' +
              actBtn('fa-pen', 'Renommer', 'renameItem', i._id) + actBtn('fa-trash', 'Supprimer', 'delItem', i._id, 'danger') + '</span></div>';
          }).join('') : '<div class="at-sub">Aucune intervention pour cette panne.</div>') + '</div>';
        }
      });
      if (!ps.length) h = '<div class="at-sub">Aucun type de panne.</div>';
    } else if (t === 'piece') {
      var pcs = P.cat.piece.filter(matches);
      h = pcs.map(function (p) {
        return '<div class="ap-it"><span><b>' + esc(p.name) + '</b>' + (p.family ? '<span class="ap-tag">' + esc(p.family) + '</span>' : '') +
          '<span class="ap-tag">' + (p.usageCount || 0) + '×</span></span><span class="acts">' +
          actBtn('fa-tag', 'Modifier la famille', 'editFamily', p._id) + actBtn('fa-pen', 'Renommer', 'renameItem', p._id) +
          actBtn('fa-trash', 'Supprimer', 'delItem', p._id, 'danger') + '</span></div>';
      }).join('') || '<div class="at-sub">Aucune pièce.</div>';
    } else {
      var ivs = P.cat.intervenant.filter(matches);
      h = ivs.map(function (p) {
        return '<div class="ap-it"><span><b>' + esc(p.name) + '</b>' +
          '<span class="ap-tag" style="cursor:pointer;" title="Cliquer pour basculer" onclick="AtelierPlus.toggleInterne(\'' + js(p._id) + '\')">' + (p.interne ? 'interne' : 'externe') + '</span>' +
          (p.phone ? '<span class="ap-tag"><i class="fa-solid fa-phone"></i> ' + esc(p.phone) + '</span>' : '') +
          (p.specialty ? '<span class="ap-tag">' + esc(p.specialty) + '</span>' : '') +
          '<span class="ap-tag">' + (p.usageCount || 0) + '×</span></span><span class="acts">' +
          actBtn('fa-address-card', 'Téléphone / spécialité', 'editContact', p._id) + actBtn('fa-pen', 'Renommer', 'renameItem', p._id) +
          actBtn('fa-trash', 'Supprimer', 'delItem', p._id, 'danger') + '</span></div>';
      }).join('') || '<div class="at-sub">Aucun intervenant.</div>';
    }
    list.innerHTML = h;
  }

  function togglePanne(id) { P.openPanne = P.openPanne === id ? '' : id; renderCatList(); }

  function val(id) { var e = $(id); return e ? String(e.value || '').trim() : ''; }

  function addItem() {
    var t = P.setTab, name = val('apN1');
    if (!name) { toast('Le nom est requis', 'warning'); return; }
    var body = { kind: t, name: name };
    if (t === 'piece') body.family = val('apN2');
    if (t === 'intervenant') { body.phone = val('apN2'); body.specialty = val('apN3'); body.interne = val('apN4') === 'interne'; }
    mutate(function () { return api('/api/atelier/catalog', { method: 'POST', body: body }); }, '« ' + name + ' » ajouté');
  }

  function addInterv(panneId) {
    var p = findItem(panneId); if (!p) return;
    var name = prompt('Nouvelle intervention pour « ' + p.name + ' » :');
    if (!name || !name.trim()) return;
    var vid = confirm('Cette intervention est-elle une VIDANGE (remet le compteur de vidange à zéro à la clôture) ?\n\nOK = oui, Annuler = non');
    P.openPanne = p._id;
    mutate(function () {
      return api('/api/atelier/catalog', { method: 'POST', body: { kind: 'intervention', name: name.trim(), parent: p.name, isVidange: vid } });
    }, 'Intervention ajoutée');
  }

  function renameItem(id) {
    var it = findItem(id); if (!it) return;
    var name = prompt('Nouveau nom :', it.name);
    if (!name || !name.trim() || name.trim() === it.name) return;
    mutate(function () { return api('/api/atelier/catalog/' + id, { method: 'PATCH', body: { name: name.trim() } }); }, 'Renommé');
  }

  function delItem(id) {
    var it = findItem(id); if (!it) return;
    var msg = 'Supprimer « ' + it.name + ' » du catalogue ?';
    if (it.kind === 'panne') msg += '\nSes interventions seront supprimées aussi.';
    msg += '\nLes bons existants ne sont pas modifiés.';
    if (!confirm(msg)) return;
    mutate(function () { return api('/api/atelier/catalog/' + id, { method: 'DELETE' }); }, 'Supprimé');
  }

  function toggleVid(id) {
    var it = findItem(id); if (!it) return;
    mutate(function () { return api('/api/atelier/catalog/' + id, { method: 'PATCH', body: { isVidange: !it.isVidange } }); });
  }

  function toggleInterne(id) {
    var it = findItem(id); if (!it) return;
    mutate(function () { return api('/api/atelier/catalog/' + id, { method: 'PATCH', body: { interne: !it.interne } }); });
  }

  function editFamily(id) {
    var it = findItem(id); if (!it) return;
    var f = prompt('Famille de « ' + it.name + ' » :', it.family || '');
    if (f === null) return;
    mutate(function () { return api('/api/atelier/catalog/' + id, { method: 'PATCH', body: { family: f.trim() } }); });
  }

  function editContact(id) {
    var it = findItem(id); if (!it) return;
    var ph = prompt('Téléphone de « ' + it.name + ' » :', it.phone || '');
    if (ph === null) return;
    var sp = prompt('Spécialité :', it.specialty || '');
    if (sp === null) return;
    mutate(function () { return api('/api/atelier/catalog/' + id, { method: 'PATCH', body: { phone: ph.trim(), specialty: sp.trim() } }); });
  }

  window.AtelierPlus = {
    renderKpis: renderKpis, renderSettings: renderSettings,
    openHistory: openHistory, closeHistory: closeHistory, openBonFromHistory: openBonFromHistory,
    saveLate: saveLate, setCatTab: setCatTab, filterCat: filterCat, togglePanne: togglePanne,
    addItem: addItem, addInterv: addInterv, renameItem: renameItem, delItem: delItem,
    toggleVid: toggleVid, toggleInterne: toggleInterne, editFamily: editFamily, editContact: editContact
  };
})();

/* ═══════════════════════════════════════════════════════════════════════
 * VIDANGE CENTER v1 — Dedicated Real-Time Fleet Vidange & Planning Hub
 * Strictly applies Calibration Globale + Règles de Flotte per truck,
 * anchored on each truck's individual last recorded vidange (km & date).
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    logs: [],
    dbTrucks: [],
    loadedAt: 0,
    loading: false,
    filter: 'all',      // all | overdue | alert | upcoming | ok | nohist
    ruleFilter: 'all',  // all | __global__ | <ruleName>
    sort: 'urgent',     // urgent | odo | recent | name
    viewMode: 'cards',  // cards | table
    search: '',
    showQueue: true
  };
  var TTL = 20000;

  function fc() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG) || window.FLEET_CONFIG || {}; }
  function appRef() { return (typeof app !== 'undefined' && app) || window.app || null; }
  function uiRef() { return (typeof ui !== 'undefined' && ui) || window.ui || null; }
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString('fr-FR'); }
  function fmtD(d) {
    if (!d) return '—';
    var x = new Date(d);
    return isNaN(x) ? '—' : x.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  function daysSince(d) {
    if (!d) return null;
    var x = new Date(d);
    if (isNaN(x)) return null;
    return Math.max(0, Math.floor((Date.now() - x.getTime()) / 86400000));
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function base() { var c = fc(); return (c.API && c.API.baseUrl) || ''; }
  function code() {
    var u = uiRef(), c = fc();
    return localStorage.getItem('fleetAccessCode') || (u && u.currentCode) || c.accessCode || 'Douroub_2025_Admin_Secure';
  }
  async function api(path, method, body) {
    var h = { 'Content-Type': 'application/json' };
    var c = code(); if (c) h['x-access-code'] = c;
    var r = await fetch(base() + path, { method: method || 'GET', headers: h, body: body ? JSON.stringify(body) : undefined });
    var j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
    return j;
  }

  function dbOdo(d) {
    var m = d && d.model ? String(d.model).toUpperCase() : '';
    if ((m.indexOf('HOWO') >= 0 || !(d && d.params && d.params.io192)) && d && d.odometer) return Math.round(parseFloat(d.odometer) || 0);
    if (d && d.params && d.params.io192) return Math.round((parseInt(d.params.io192, 10) || 0) / 1000);
    return Math.round(parseFloat(d && d.odometer) || 0);
  }

  function trucks() {
    var a = appRef();
    var live = (a && typeof a.getAllTrucks === 'function') ? a.getAllTrucks() : [];
    var u = uiRef();
    var cache = (u && Array.isArray(u.truckDbCache) && u.truckDbCache.length) ? u.truckDbCache : S.dbTrucks;
    var byId = {};
    (live || []).forEach(function (t) {
      var id = String((t && t.id) || '');
      if (!id || id === 'undefined' || id === 'null') return;
      byId[id] = Object.assign({}, t, { _gpsOnline: !t.isGpsCut, _gpsAbsent: false });
    });
    // Also merge DB trucks that are currently absent/missed from live GPS so they NEVER disappear!
    (cache || []).forEach(function (d) {
      var id = String((d && d.deviceId) || '');
      if (!id || id === 'undefined' || id === 'null') return;
      var manualOdo = Number(d.manualOdometer) || 0;
      if (byId[id]) {
        if ((!byId[id].odometer || byId[id].odometer <= 0) && (manualOdo > 0 || dbOdo(d) > 0)) {
          byId[id].odometer = manualOdo > 0 ? manualOdo : dbOdo(d);
          byId[id]._odoManual = manualOdo > 0;
        }
        return;
      }
      var rCfg = resolveTruckRule(id);
      var odo = manualOdo > 0 ? manualOdo : dbOdo(d);
      byId[id] = { id: id, name: rCfg.alias || d.truckName || id, odometer: odo, vidange: {}, isGpsCut: true, _gpsOnline: false, _gpsAbsent: true, _odoManual: manualOdo > 0 };
    });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }
  function truckById(id) { return trucks().find(function (t) { return String(t.id) === String(id); }); }
  function truckMeta(devId, name) {
    var u = uiRef();
    var cache = (u && Array.isArray(u.truckDbCache) && u.truckDbCache.length) ? u.truckDbCache : S.dbTrucks;
    return cache.find(function (d) { return devId && String(d.deviceId) === String(devId); }) ||
      cache.find(function (d) { return name && String(d.truckName) === String(name) && d.immatriculation; }) || {};
  }

  function resolveTruckRule(devId) {
    var root = fc(), g = root.DEFAULT_TRUCK_CONFIG || {};
    var fn = (typeof getTruckConfig === 'function' && getTruckConfig) || window.getTruckConfig;
    var cfg = (fn && devId) ? fn(String(devId)) : g;
    var pInt = function (v, def) { var n = parseInt(v, 10); return (Number.isFinite(n) && n >= 0) ? n : def; };
    return {
      startKm: pInt(cfg.vidangeStartKm !== undefined ? cfg.vidangeStartKm : g.vidangeStartKm, 5000),
      rotKm: Math.max(1000, pInt(cfg.vidangeRotationKm !== undefined ? cfg.vidangeRotationKm : g.vidangeRotationKm, 25000)),
      alertKm: pInt(cfg.vidangeAlertKm !== undefined ? cfg.vidangeAlertKm : g.vidangeAlertKm, 500),
      ruleName: cfg.ruleName || '',
      alias: cfg.alias || '',
      isCustom: !!cfg.ruleName
    };
  }

  function isCancelled(x) { return /^annul|cancel/i.test(String((x && x.status) || '')); }
  function isVidangeEntry(x) { return x && !isCancelled(x) && /vidange/i.test(String(x.type || '')); }

  function normCode(name) {
    var m = String(name || '').toUpperCase().match(/\b(T\s*\d{2,4})\b/);
    return m ? m[1].replace(/\s+/g, '') : String(name || '').trim().toUpperCase();
  }

  function resolveLastVidange(devId, tName) {
    var id = String(devId || ''), codeKey = normCode(tName);
    var hist = S.logs.filter(function (x) {
      if (!isVidangeEntry(x)) return false;
      var xDev = String(x.deviceId || '');
      if (xDev && xDev !== 'undefined') return xDev === id;
      return !!(codeKey && normCode(x.truckName) === codeKey);
    }).slice();

    // Strictly use real Maintenance database records (never fabricate phantom "Réf. confirmée" entries)
    hist.sort(function (a, b) {
      return (Number(b.odometer || 0) - Number(a.odometer || 0)) || (new Date(b.date || 0) - new Date(a.date || 0));
    });

    var top = hist.find(function (x) { return Number(x.odometer) > 0; }) || null;
    var bestKm = top ? Math.round(Number(top.odometer) || 0) : 0;
    return {
      lastKm: bestKm,
      lastDate: top ? (top.date || top.createdAt || null) : null,
      lastLoc: top ? (top.location || '') : '',
      count: hist.length,
      hist: hist
    };
  }

  function closestPackKm(km, rule) {
    var odo = Math.round(Number(km) || 0);
    if (odo <= 0 || odo <= rule.startKm) return rule.startKm > 0 ? rule.startKm : rule.rotKm;
    return rule.startKm + Math.max(0, Math.round((odo - rule.startKm) / rule.rotKm)) * rule.rotKm;
  }

  function computeTruckEntry(t) {
    var odo = Math.round(Number(t.odometer) || 0);
    var rule = resolveTruckRule(t.id);
    var lv = resolveLastVidange(t.id, t.name);
    var calcFn = (typeof calculateVidangeStatus === 'function' && calculateVidangeStatus) || window.calculateVidangeStatus;
    var calc = calcFn
      ? calcFn(odo, { vidangeStartKm: rule.startKm, vidangeRotationKm: rule.rotKm, vidangeAlertKm: rule.alertKm }, lv.lastKm || null)
      : null;

    var nextKm = (calc && Number.isFinite(Number(calc.nextKm)))
      ? Number(calc.nextKm)
      : (lv.lastKm > 0 ? lv.lastKm + rule.rotKm : (odo <= rule.startKm ? rule.startKm : rule.startKm + Math.floor((odo - rule.startKm) / rule.rotKm) * rule.rotKm));

    var kmRem = nextKm - odo;
    var baseKm = lv.lastKm > 0 ? lv.lastKm : Math.max(0, nextKm - rule.rotKm);
    var kmDriven = Math.max(0, odo - baseKm);
    var pct = Math.max(0, Math.min(100, Math.round((kmDriven / Math.max(1, rule.rotKm)) * 100)));
    var upcomingSpan = Math.max(rule.alertKm * 3, Math.round(rule.rotKm * 0.15), 2500);

    var tier = 'ok';
    if (kmRem < 0) tier = 'overdue';
    else if (kmRem <= rule.alertKm) tier = 'alert';
    else if (kmRem <= upcomingSpan) tier = 'upcoming';

    if (calc) t.vidange = calc;
    var meta = truckMeta(t.id, t.name);
    var gpsStatus = t._gpsAbsent ? 'absent' : (t.isGpsCut ? 'cut' : 'online');
    return {
      id: String(t.id), name: t.name || String(t.id), odo: odo,
      gpsStatus: gpsStatus, odoManual: !!t._odoManual,
      imm: meta.immatriculation || '', chassis: meta.chassisNumber || '', driver: meta.driverName || '',
      rule: rule, lastKm: lv.lastKm, lastDate: lv.lastDate, lastLoc: lv.lastLoc,
      vidCount: lv.count, hist: lv.hist,
      nextKm: nextKm, kmRem: kmRem, kmDriven: kmDriven, pct: pct, tier: tier
    };
  }

  function injectCss() {
    if ($('vcCss')) return;
    var st = document.createElement('style');
    st.id = 'vcCss';
    st.textContent = [
      '.vc,.vc-ov{--bg:#131c2e;--surf:#0c1322;--head:#19253b;--bd:rgba(255,255,255,.13);--tx:#f1f5f9;--mu:#94a3b8;color:var(--tx)}',
      '.vc{padding:4px 0 24px}',
      ':root[data-theme="light"] .vc,:root[data-theme="light"] .vc-ov{--bg:#ffffff;--surf:#f8fafc;--head:#f1f5f9;--bd:#cbd5e1;--tx:#0f172a;--mu:#475569}',
      '.vc-hero{background:var(--bg);border:1px solid var(--bd);border-radius:16px;padding:18px 20px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;box-shadow:0 2px 10px rgba(0,0,0,.05)}',
      '.vc-calbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px}',
      '.vc-chip{font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;background:var(--head);border:1px solid var(--bd);color:var(--mu);display:inline-flex;align-items:center;gap:5px}',
      '.vc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px;margin-bottom:14px}',
      '.vc-kpi{background:var(--bg);border:1px solid var(--bd);border-left:4px solid var(--kc,#64748b);border-radius:14px;padding:13px 16px;cursor:pointer;transition:.15s;box-shadow:0 1px 4px rgba(0,0,0,.05)}',
      '.vc-kpi:hover,.vc-kpi.on{transform:translateY(-2px);border-color:var(--kc,#64748b)}',
      '.vc-kpi b{display:block;font-size:24px;font-weight:800;color:var(--kc,#64748b);line-height:1.15}',
      '.vc-kpi span{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--mu)}',
      '.vc-qbox{background:var(--bg);border:1px solid rgba(245,158,11,.35);border-radius:15px;padding:14px 16px;margin-bottom:14px}',
      '.vc-qstrip{display:flex;gap:10px;overflow-x:auto;padding-bottom:4px}',
      '.vc-qitem{min-width:235px;max-width:265px;flex-shrink:0;background:var(--surf);border:1px solid var(--bd);border-left:4px solid var(--qc);border-radius:12px;padding:11px 13px;display:flex;flex-direction:column;gap:6px}',
      '.vc-fbar{background:var(--bg);border:1px solid var(--bd);border-radius:14px;padding:12px 14px;margin-bottom:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '.vc input,.vc select{width:auto!important;padding:8px 11px;border-radius:9px;border:1px solid var(--bd);background:var(--surf);color:var(--tx);font-size:12px;font-family:inherit;outline:none}',
      '.vc-pill{padding:6px 12px;border-radius:999px;border:1px solid var(--bd);background:var(--surf);color:var(--mu);font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:.12s}',
      '.vc-pill.on{background:#f59e0b;border-color:#f59e0b;color:#111}',
      '.vc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(325px,1fr));gap:14px}',
      '.vc-card{background:var(--bg);border:1px solid var(--bd);border-top:3px solid var(--cc,#16a34a);border-radius:15px;padding:15px;display:flex;flex-direction:column;gap:11px;box-shadow:0 2px 8px rgba(0,0,0,.05);transition:.15s}',
      '.vc-card:hover{transform:translateY(-2px);box-shadow:0 8px 22px rgba(0,0,0,.1)}',
      '.vc-prog{height:8px;border-radius:999px;background:rgba(148,163,184,.22);overflow:hidden;position:relative}',
      '.vc-prog>div{height:100%;background:var(--cc,#16a34a);border-radius:999px;transition:width .25s}',
      '.vc-cells{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
      '.vc-cell{background:var(--surf);border:1px solid var(--bd);border-radius:10px;padding:8px 10px}',
      '.vc-cell small{display:block;font-size:10px;font-weight:700;text-transform:uppercase;color:var(--mu);margin-bottom:2px}',
      '.vc-cell b{font-size:13px;font-weight:800}',
      '.vc-btn{padding:7px 12px;border-radius:9px;border:1px solid var(--bd);background:var(--surf);color:var(--tx);font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:.12s}',
      '.vc-btn:hover{border-color:#f59e0b}',
      '.vc-btn.pri{background:linear-gradient(135deg,#f59e0b,#ea580c);border:none;color:#fff;box-shadow:0 2px 8px rgba(245,158,11,.3)}',
      '.vc-btn.ok{background:#16a34a;border-color:#16a34a;color:#fff}',
      '.vc-btn.da{background:#0284c7;border-color:#0284c7;color:#fff}',
      '.vc-btn.grow{flex:1;justify-content:center}',
      '.vc-tbl{width:100%;border-collapse:collapse;font-size:12px;background:var(--bg)}',
      '.vc-tbl th{background:var(--head);color:var(--mu);font-size:10px;font-weight:800;text-transform:uppercase;padding:11px 12px;text-align:left;border-bottom:1px solid var(--bd)}',
      '.vc-tbl td{padding:11px 12px;border-bottom:1px solid var(--bd);vertical-align:middle}',
      '.vc-ov{position:fixed;inset:0;background:rgba(15,23,42,.72);backdrop-filter:blur(4px);z-index:100060;display:flex;align-items:center;justify-content:center;padding:16px}',
      '.vc-dlg{background:var(--bg);color:var(--tx);border:1px solid var(--bd);border-radius:16px;width:100%;max-width:560px;padding:22px;max-height:90vh;overflow:auto;box-shadow:0 24px 60px rgba(0,0,0,.45)}',
      '.vc-dlg label{display:block;font-size:11px;font-weight:700;color:var(--mu);margin:10px 0 4px}',
      '.vc-dlg input,.vc-dlg select{width:100%!important;box-sizing:border-box;padding:9px 11px;border-radius:9px;border:1px solid var(--bd);background:var(--surf);color:var(--tx);font-size:12.5px;font-family:inherit}'
    ].join('\n');
    document.head.appendChild(st);
  }

  async function load(force) {
    if (S.loading) return;
    if (!force && S.loadedAt && Date.now() - S.loadedAt < TTL) { render(); return; }
    S.loading = true;
    render();
    try {
      var u = uiRef();
      if (u && !u.lastSettingsSync && typeof u.loadSettingsFromCloud === 'function') {
        try { await u.loadSettingsFromCloud(); } catch (_) {}
      }
      if (u && (!u.truckDbCache || !u.truckDbCache.length) && typeof u.loadTruckDbCache === 'function') {
        await u.loadTruckDbCache();
      }
      if ((!u || !u.truckDbCache || !u.truckDbCache.length) && !S.dbTrucks.length) {
        try { var dbt = await api('/api/trucks/db'); if (Array.isArray(dbt)) S.dbTrucks = dbt; } catch (_) {}
      }
      var j = await api('/api/maintenance?limit=10000');
      S.logs = Array.isArray(j) ? j : (j.data || []);
      if (u) u.allMaintenanceLogs = S.logs;
      S.loadedAt = Date.now();
    } catch (e) { console.warn('[VidangeCenter] load error:', e.message); }
    S.loading = false;
    render();
  }

  async function syncAll() {
    var u = uiRef(), a = appRef();
    try { if (u && u.loadSettingsFromCloud) await u.loadSettingsFromCloud(); } catch (_) {}
    try { if (a && a.forceRecalculateVidanges) a.forceRecalculateVidanges(); } catch (_) {}
    try { if (window.MaintenanceHub && MaintenanceHub.refresh) MaintenanceHub.refresh(); } catch (_) {}
    try { if (u && u.renderStats) u.renderStats(); } catch (_) {}
    S.loadedAt = 0; S.loading = false;
    await load(true);
  }

  function allEntries() {
    return trucks().map(computeTruckEntry);
  }

  function filteredList(all) {
    var q = (S.search || '').trim().toLowerCase();
    var list = all.filter(function (e) {
      if (S.filter === 'overdue' && e.tier !== 'overdue') return false;
      if (S.filter === 'alert' && e.tier !== 'alert') return false;
      if (S.filter === 'upcoming' && e.tier !== 'upcoming') return false;
      if (S.filter === 'ok' && e.tier !== 'ok') return false;
      if (S.filter === 'nohist' && e.lastKm > 0) return false;
      if (S.filter === 'gps_missed' && e.gpsStatus === 'online' && e.odo > 0) return false;

      if (S.ruleFilter === '__global__' && e.rule.isCustom) return false;
      if (S.ruleFilter !== 'all' && S.ruleFilter !== '__global__' && e.rule.ruleName !== S.ruleFilter) return false;

      if (q) {
        var hay = [e.name, e.imm, e.chassis, e.driver, e.rule.ruleName || 'global'].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      if (S.sort === 'name') return String(a.name).localeCompare(String(b.name), 'fr', { numeric: true });
      if (S.sort === 'odo') return b.odo - a.odo;
      if (S.sort === 'recent') return (new Date(b.lastDate || 0) - new Date(a.lastDate || 0)) || (b.lastKm - a.lastKm);
      return a.kmRem - b.kmRem;
    });
    return list;
  }

  function tierMeta(tier) {
    if (tier === 'overdue') return { col: '#ef4444', bg: 'rgba(239,68,68,.15)', lbl: 'EN RETARD', ic: 'fa-triangle-exclamation' };
    if (tier === 'alert') return { col: '#f97316', bg: 'rgba(249,115,22,.16)', lbl: 'ALERTE CALIBRATION', ic: 'fa-bell' };
    if (tier === 'upcoming') return { col: '#eab308', bg: 'rgba(234,179,8,.16)', lbl: 'PROCHAINE', ic: 'fa-clock' };
    return { col: '#16a34a', bg: 'rgba(22,163,74,.14)', lbl: 'CONFORME', ic: 'fa-circle-check' };
  }

  function renderQueueHtml(all) {
    var due = all.filter(function (e) { return e.tier !== 'ok'; }).sort(function (a, b) { return a.kmRem - b.kmRem; });
    if (!due.length) return '';
    return '<div class="vc-qbox">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:' + (S.showQueue ? '10px' : '0') + '">' +
        '<span style="font-size:12.5px;font-weight:800;display:flex;align-items:center;gap:8px"><i class="fa-solid fa-bolt" style="color:#f59e0b"></i> File Prioritaire — Vidanges Urgentes &amp; Prochaines (' + due.length + ')</span>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeCenter.toggleQueue()">' + (S.showQueue ? 'Masquer' : 'Afficher') + '</button>' +
      '</div>' +
      (S.showQueue ? '<div class="vc-qstrip">' + due.slice(0, 14).map(function (e) {
        var tm = tierMeta(e.tier);
        var remTxt = e.kmRem < 0 ? ('Retard ' + num(Math.abs(e.kmRem)) + ' km') : ('Reste ' + num(e.kmRem) + ' km');
        return '<div class="vc-qitem" style="--qc:' + tm.col + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
            '<b style="font-size:13.5px">' + esc(e.name) + '</b>' +
            '<span style="font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:' + tm.bg + ';color:' + tm.col + '">' + tm.lbl + '</span>' +
          '</div>' +
          '<div style="font-size:12px;font-weight:800;color:' + tm.col + '">' + remTxt + ' <span style="font-weight:600;color:var(--mu)">→ ' + num(e.nextKm) + ' km</span></div>' +
          '<div style="font-size:10.5px;color:var(--mu)">Actuel : ' + num(e.odo) + ' km · ' + (e.lastKm ? 'Dernière : ' + num(e.lastKm) + ' km' : 'Sans historique') + '</div>' +
          '<button type="button" class="vc-btn pri" style="margin-top:2px;justify-content:center;padding:5px 10px" onclick="VidangeCenter.openCreate(\'' + esc(e.id) + '\')"><i class="fa-solid fa-oil-can"></i> Déclarer Vidange</button>' +
        '</div>';
      }).join('') + '</div>' : '') +
    '</div>';
  }

  function renderCards(list) {
    if (!list.length) {
      return '<div style="background:var(--bg);border:1px solid var(--bd);border-radius:15px;padding:42px 18px;text-align:center;color:var(--mu)"><i class="fa-solid fa-oil-can" style="font-size:32px;opacity:.35;display:block;margin-bottom:10px"></i>Aucun camion ne correspond aux filtres sélectionnés.</div>';
    }
    return '<div class="vc-grid">' + list.map(function (e) {
      var tm = tierMeta(e.tier);
      var ds = daysSince(e.lastDate);
      var remStr = e.kmRem < 0 ? ('Retard ' + num(Math.abs(e.kmRem)) + ' km') : ('Reste ' + num(e.kmRem) + ' km');
      var ruleTag = (e.rule.isCustom ? '⚙️ ' + esc(e.rule.ruleName) : '🌐 Global') + ' · Rot. ' + num(e.rule.rotKm) + ' / Alerte ' + num(e.rule.alertKm) + ' km';
      var lastSub = e.lastKm > 0
        ? (fmtD(e.lastDate) + (ds !== null ? ' · il y a ' + ds + ' j' : ''))
        : 'Basé sur 1ère vidange (' + num(e.rule.startKm) + ' km)';

      return '<div class="vc-card" style="--cc:' + tm.col + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
          '<div>' +
            '<div style="font-size:16px;font-weight:800;display:flex;align-items:center;gap:7px;flex-wrap:wrap">' +
              '<span>' + esc(e.name) + '</span>' +
              (e.imm ? '<span class="vc-chip" style="padding:2px 8px;font-size:10px">' + esc(e.imm) + '</span>' : '') +
              (e.gpsStatus === 'absent' ? '<span class="vc-chip" style="padding:2px 8px;font-size:10px;background:rgba(239,68,68,.16);color:#f87171;border-color:rgba(239,68,68,.4)"><i class="fa-solid fa-satellite-dish"></i> Hors-GPS</span>'
                : (e.gpsStatus === 'cut' ? '<span class="vc-chip" style="padding:2px 8px;font-size:10px;background:rgba(245,158,11,.16);color:#fbbf24;border-color:rgba(245,158,11,.4)"><i class="fa-solid fa-wifi"></i> Coupure GPS</span>' : '')) +
              (e.odo <= 0 ? '<span class="vc-chip" style="padding:2px 8px;font-size:10px;background:rgba(239,68,68,.16);color:#f87171">Odo=0</span>' : '') +
            '</div>' +
            '<div style="font-size:10.5px;color:var(--mu);margin-top:3px">' +
              (e.chassis ? '<span style="font-family:monospace">' + esc(e.chassis) + '</span> · ' : '') +
              '<span>' + ruleTag + '</span>' +
            '</div>' +
          '</div>' +
          '<span style="background:' + tm.bg + ';color:' + tm.col + ';font-size:10px;font-weight:800;padding:4px 9px;border-radius:999px;white-space:nowrap"><i class="fa-solid ' + tm.ic + '"></i> ' + tm.lbl + '</span>' +
        '</div>' +
        '<div>' +
          '<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--mu);margin-bottom:5px">' +
            '<span>Parcourus : <b style="color:var(--tx)">' + num(e.kmDriven) + ' km</b> / ' + num(e.rule.rotKm) + ' km</span>' +
            '<b style="color:' + tm.col + '">' + e.pct + '%</b>' +
          '</div>' +
          '<div class="vc-prog"><div style="width:' + e.pct + '%"></div></div>' +
        '</div>' +
        '<div class="vc-cells">' +
          '<div class="vc-cell"><small>Compteur Actuel</small><b>' + num(e.odo) + ' km</b></div>' +
          '<div class="vc-cell"><small>Prochaine Échéance</small><b style="color:' + tm.col + '">' + num(e.nextKm) + ' km</b></div>' +
          '<div class="vc-cell"><small>Dernière Vidange</small><b>' + (e.lastKm ? num(e.lastKm) + ' km' : '<span style="color:#ef4444;font-size:11.5px">Non enregistrée</span>') + '</b><div style="font-size:10px;color:var(--mu);margin-top:2px">' + esc(lastSub) + '</div></div>' +
          '<div class="vc-cell"><small>Écart (Seuil ' + num(e.rule.alertKm) + ' km)</small><b style="color:' + tm.col + '">' + remStr + '</b><div style="font-size:10px;color:var(--mu);margin-top:2px">Alerte dès ' + num(Math.max(0, e.nextKm - e.rule.alertKm)) + ' km</div></div>' +
        '</div>' +
        '<div style="display:flex;gap:7px;margin-top:2px;flex-wrap:wrap">' +
          '<button type="button" class="vc-btn ' + (e.tier === 'ok' ? '' : 'pri ') + 'grow" onclick="VidangeCenter.openCreate(\'' + esc(e.id) + '\')"><i class="fa-solid fa-oil-can"></i> Déclarer Vidange</button>' +
          '<button type="button" class="vc-btn" onclick="VidangeCenter.openQuickOdo && VidangeCenter.openQuickOdo(\'' + esc(e.id) + '\')" title="Corriger ou saisir manuellement le compteur km"><i class="fa-solid fa-gauge-high"></i> Km</button>' +
          '<button type="button" class="vc-btn" onclick="VidangeCenter.openHistory(\'' + esc(e.id) + '\')" title="Historique des vidanges de ce camion"><i class="fa-solid fa-clock-rotate-left"></i> (' + e.vidCount + ')</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderTable(list) {
    if (!list.length) return renderCards(list);
    return '<div style="border:1px solid var(--bd);border-radius:15px;overflow-x:auto"><table class="vc-tbl"><thead><tr>' +
      '<th>Tracteur (IMM &amp; Châssis)</th><th>Règle Calibration</th><th>Actuel</th><th>Dernière Vidange</th><th>Parcourus</th><th>Prochaine</th><th>Reste / Retard</th><th>Statut</th><th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + list.map(function (e) {
        var tm = tierMeta(e.tier);
        var remStr = e.kmRem < 0 ? ('Retard ' + num(Math.abs(e.kmRem)) + ' km') : ('Reste ' + num(e.kmRem) + ' km');
        return '<tr>' +
          '<td><b>' + esc(e.name) + '</b><div style="font-size:10.5px;color:var(--mu)">' + esc(e.imm || '—') + (e.chassis ? ' · ' + esc(e.chassis) : '') + '</div></td>' +
          '<td><span class="vc-chip">' + (e.rule.isCustom ? '⚙️ ' + esc(e.rule.ruleName) : '🌐 Global') + '</span><div style="font-size:10px;color:var(--mu);margin-top:2px">Rot. ' + num(e.rule.rotKm) + ' · Alerte ' + num(e.rule.alertKm) + ' km</div></td>' +
          '<td style="font-weight:700;font-family:monospace">' + num(e.odo) + ' km</td>' +
          '<td>' + (e.lastKm ? '<b>' + num(e.lastKm) + ' km</b><div style="font-size:10.5px;color:var(--mu)">' + fmtD(e.lastDate) + '</div>' : '<span style="color:#ef4444;font-size:11px">Non enregistrée</span>') + '</td>' +
          '<td>' + num(e.kmDriven) + ' km <span style="color:var(--mu)">(' + e.pct + '%)</span></td>' +
          '<td style="font-weight:800;color:' + tm.col + '">' + num(e.nextKm) + ' km</td>' +
          '<td style="font-weight:800;color:' + tm.col + '">' + remStr + '</td>' +
          '<td><span style="background:' + tm.bg + ';color:' + tm.col + ';padding:3px 9px;border-radius:999px;font-size:10px;font-weight:800">' + tm.lbl + '</span></td>' +
          '<td style="text-align:right;white-space:nowrap"><button type="button" class="vc-btn pri" style="padding:5px 10px" onclick="VidangeCenter.openCreate(\'' + esc(e.id) + '\')"><i class="fa-solid fa-plus"></i> Vidange</button> ' +
            '<button type="button" class="vc-btn" style="padding:5px 10px" onclick="VidangeCenter.openHistory(\'' + esc(e.id) + '\')"><i class="fa-solid fa-clock-rotate-left"></i> (' + e.vidCount + ')</button></td>' +
        '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function refreshBody() {
    var wrap = $('vcBodyWrap');
    if (!wrap) return;
    var list = filteredList(allEntries());
    wrap.innerHTML = S.viewMode === 'table' ? renderTable(list) : renderCards(list);
    var cnt = $('vcCountLbl');
    if (cnt) cnt.innerHTML = '<b>' + list.length + '</b> camion(s) affiché(s)';
  }

  function render() {
    var mount = $('vidangePageRoot');
    if (!mount) return;
    injectCss();
    var all = allEntries();
    var list = filteredList(all);
    var rootCfg = fc();
    var gCfg = rootCfg.DEFAULT_TRUCK_CONFIG || {};
    var gStart = Number(gCfg.vidangeStartKm ?? 5000), gRot = Number(gCfg.vidangeRotationKm ?? 25000), gAlert = Number(gCfg.vidangeAlertKm ?? 500);
    var rules = rootCfg.FLEET_RULES || [];

    var cOver = 0, cAlert = 0, cUp = 0, cOk = 0, cNoHist = 0;
    all.forEach(function (e) {
      if (e.tier === 'overdue') cOver++;
      else if (e.tier === 'alert') cAlert++;
      else if (e.tier === 'upcoming') cUp++;
      else cOk++;
      if (!e.lastKm) cNoHist++;
    });

    var kpi = function (val, lbl, col, fKey) {
      return '<div class="vc-kpi' + (S.filter === fKey ? ' on' : '') + '" style="--kc:' + col + '" onclick="VidangeCenter.setFilter(\'' + fKey + '\')"><b>' + val + '</b><span>' + lbl + '</span></div>';
    };
    var pill = function (fKey, lbl) {
      return '<button type="button" class="vc-pill' + (S.filter === fKey ? ' on' : '') + '" onclick="VidangeCenter.setFilter(\'' + fKey + '\')">' + lbl + '</button>';
    };

    mount.innerHTML = '<div class="vc">' +
        '<div class="vc-hero" style="background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 52%,#881337 100%);border:1px solid rgba(244,63,94,.35);color:#fff">' +
        '<div>' +
          '<div style="font-size:20px;font-weight:900;display:flex;align-items:center;gap:10px;color:#fff">' +
            '<span style="width:38px;height:38px;border-radius:11px;background:linear-gradient(135deg,#dc2626,#9f1239);color:#fff;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(220,38,38,.45)"><i class="fa-solid fa-oil-can"></i></span>' +
            'Vidanges — Planning &amp; Alertes Kilométrage' +
          '</div>' +
          '<div style="font-size:12px;color:rgba(255,255,255,.82);margin-top:3px">Suivez les échéances km en direct, lancez le Deep Scan GPS ou déclarez vos vidanges.</div>' +
          '<div class="vc-calbar">' +
            '<span class="vc-chip" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.22);color:#fff"><i class="fa-solid fa-sliders" style="color:#fbbf24"></i> Calibration Globale : 1ère <b>' + num(gStart) + ' km</b> · Rotation <b>' + num(gRot) + ' km</b> · Alerte <b>' + num(gAlert) + ' km</b> avant</span>' +
            rules.map(function (r) {
              var rc = r.config || {};
              return '<span class="vc-chip" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.22);color:#fff"><i class="fa-solid fa-layer-group" style="color:#38bdf8"></i> Règle <b>' + esc(r.name) + '</b> (' + ((r.truckIds || []).length) + ') : Rot. ' + num(rc.vidangeRotationKm || gRot) + ' / Alerte ' + num(rc.vidangeAlertKm ?? gAlert) + ' km</span>';
            }).join('') +
            '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px;background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.28)" onclick="switchTab(\'settings\')"><i class="fa-solid fa-gear"></i> Modifier Calibration</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
          '<button type="button" class="vc-btn" style="background:#dc2626;border-color:#ef4444;color:#fff" onclick="VidangeCenter.openCreate()"><i class="fa-solid fa-plus"></i> Nouvelle Vidange</button>' +
          '<button type="button" class="vc-btn ok" onclick="VidangeCenter.openBatchModal && VidangeCenter.openBatchModal()"><i class="fa-solid fa-layer-group"></i> Saisie en Lot</button>' +
          '<button type="button" class="vc-btn" style="background:#1e3a8a;border-color:#3b82f6;color:#fff" onclick="VidangeCenter.openDeepScanModal ? VidangeCenter.openDeepScanModal() : (window.ui&&ui.openVidangeScanModal&&ui.openVidangeScanModal())"><i class="fa-solid fa-satellite-dish"></i> Deep Scan GPS</button>' +
          '<button type="button" class="vc-btn" style="background:#881337;border-color:#be123c;color:#fff" onclick="switchTab(\'maintenanceHistory\')"><i class="fa-solid fa-clock-rotate-left"></i> Historique &amp; DA</button>' +
          '<button type="button" class="vc-btn" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.28)" onclick="VidangeCenter.exportExcelPro && VidangeCenter.exportExcelPro()"><i class="fa-solid fa-file-excel" style="color:#34d399"></i> Excel Pro</button>' +
          '<button type="button" class="vc-btn" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.28)" onclick="VidangeCenter.refresh()" title="Actualiser"><i class="fa-solid fa-rotate' + (S.loading ? ' fa-spin' : '') + '"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="vc-kpis">' +
        kpi(cOver, 'En Retard (Urgent)', '#ef4444', 'overdue') +
        kpi(cAlert, 'En Alerte (Seuil Calibration)', '#f97316', 'alert') +
        kpi(cUp, 'Prochaines à Prévoir', '#eab308', 'upcoming') +
        kpi(cOk, 'Conformes (OK)', '#16a34a', 'ok') +
        kpi(all.length, 'Total Flotte Suivie', '#0284c7', 'all') +
      '</div>' +
      renderQueueHtml(all) +
      '<div class="vc-fbar">' +
        pill('all', 'Tous (' + all.length + ')') +
        pill('overdue', '🔴 En Retard (' + cOver + ')') +
        pill('alert', '🟠 Alerte Seuil (' + cAlert + ')') +
        pill('upcoming', '🟡 Prochaines (' + cUp + ')') +
        pill('ok', '🟢 Conformes (' + cOk + ')') +
        pill('nohist', '❔ Sans historique (' + cNoHist + ')') +
        pill('gps_missed', '📡 Hors-GPS / Odo=0 (' + all.filter(function (x) { return x.gpsStatus !== 'online' || x.odo <= 0; }).length + ')') +
        '<span style="flex:1"></span>' +
        '<input id="vcSearch" type="text" placeholder="🔍 Camion, IMM, châssis, chauffeur…" value="' + esc(S.search) + '" oninput="VidangeCenter.setSearch(this.value)" style="min-width:210px">' +
        '<select onchange="VidangeCenter.setRuleFilter(this.value)">' +
          '<option value="all"' + (S.ruleFilter === 'all' ? ' selected' : '') + '>Toutes les règles</option>' +
          '<option value="__global__"' + (S.ruleFilter === '__global__' ? ' selected' : '') + '>🌐 Calibration Globale</option>' +
          rules.map(function (r) { return '<option value="' + esc(r.name) + '"' + (S.ruleFilter === r.name ? ' selected' : '') + '>⚙️ Règle : ' + esc(r.name) + '</option>'; }).join('') +
        '</select>' +
        '<select onchange="VidangeCenter.setSort(this.value)">' +
          '<option value="urgent"' + (S.sort === 'urgent' ? ' selected' : '') + '>Tri : Plus urgentes d\'abord</option>' +
          '<option value="odo"' + (S.sort === 'odo' ? ' selected' : '') + '>Tri : Compteur km ↓</option>' +
          '<option value="recent"' + (S.sort === 'recent' ? ' selected' : '') + '>Tri : Dernière vidange récente</option>' +
          '<option value="name"' + (S.sort === 'name' ? ' selected' : '') + '>Tri : Nom camion (A→Z)</option>' +
        '</select>' +
        '<button type="button" class="vc-btn" onclick="VidangeCenter.toggleView()"><i class="fa-solid ' + (S.viewMode === 'cards' ? 'fa-table-list' : 'fa-grip') + '"></i> ' + (S.viewMode === 'cards' ? 'Tableau' : 'Cartes') + '</button>' +
        '<span id="vcCountLbl" style="font-size:11.5px;color:var(--mu)"><b>' + list.length + '</b> camion(s) affiché(s)</span>' +
      '</div>' +
      '<div id="vcBodyWrap">' + (S.viewMode === 'table' ? renderTable(list) : renderCards(list)) + '</div>' +
    '</div>';
  }

  // ───────────────────────── MANUAL VIDANGE IN HISTORY & MODALS ─────────────────────────
  function closeDlg() { var ov = $('vcOv'); if (ov) ov.remove(); }
  function openModal(html) {
    injectCss();
    closeDlg();
    var ov = document.createElement('div');
    ov.id = 'vcOv'; ov.className = 'vc-ov';
    ov.onclick = function (e) { if (e.target === ov) closeDlg(); };
    ov.innerHTML = '<div class="vc-dlg">' + html + '</div>';
    document.body.appendChild(ov);
  }

  function buildCreatePreviewHtml(devId, kmVal) {
    var rule = resolveTruckRule(devId);
    var km = Math.round(Number(kmVal) || 0);
    var nextKm = km > 0 ? (km + rule.rotKm) : rule.startKm;
    var alertAt = Math.max(0, nextKm - rule.alertKm);
    var pack = closestPackKm(km, rule);
    return '<div style="margin-top:12px;padding:11px 13px;border-radius:10px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.35);font-size:12px;line-height:1.55">' +
      '<div><b>Règle appliquée :</b> ' + (rule.isCustom ? '⚙️ ' + esc(rule.ruleName) : '🌐 Calibration Globale') + ' (Rotation <b>' + num(rule.rotKm) + ' km</b> · Seuil alerte <b>' + num(rule.alertKm) + ' km</b>)</div>' +
      '<div><b>Pack DA associé :</b> Pack ' + num(pack) + ' km · <b>Prochaine vidange calculée :</b> <span style="color:#16a34a;font-weight:800">' + num(nextKm) + ' km</span> (alerte dès ' + num(alertAt) + ' km)</div>' +
    '</div>';
  }

  function openCreate(devId) {
    var list = trucks().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'fr', { numeric: true }); });
    var t = devId ? truckById(devId) : (list[0] || null);
    var lv = t ? resolveLastVidange(t.id, t.name) : { lastKm: 0 };
    var km = t ? (Math.round(Number(t.odometer) || 0) || lv.lastKm || 0) : 0;
    var today = new Date().toISOString().slice(0, 10);
    var locs = (fc().CUSTOM_LOCATIONS || []).filter(function (l) { return l.type === 'maintenance'; });

    openModal(
      '<h3 style="margin:0 0 4px;font-size:17px"><i class="fa-solid fa-oil-can" style="color:#f59e0b"></i> Déclarer une Vidange (Historique)</h3>' +
      '<div style="font-size:11.5px;color:var(--mu);margin-bottom:8px">Enregistre la vidange dans l\'historique et recalcule immédiatement la prochaine échéance.</div>' +
      '<label>Camion / Tracteur</label>' +
      '<select id="vcCrTruck" onchange="VidangeCenter.onPickCreateTruck(this.value)">' +
        list.map(function (k) {
          var m = truckMeta(k.id, k.name);
          var immStr = m.immatriculation ? ' [' + m.immatriculation + ']' : '';
          return '<option value="' + esc(k.id) + '"' + (t && String(k.id) === String(t.id) ? ' selected' : '') + '>' + esc(k.name + immStr) + ' — ' + num(k.odometer) + ' km</option>';
        }).join('') +
      '</select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Date de la vidange</label><input id="vcCrDate" type="date" value="' + today + '"></div>' +
        '<div><label>Compteur à la vidange (km)</label><input id="vcCrKm" type="number" min="1" value="' + (km || '') + '" placeholder="Saisir km…" oninput="VidangeCenter.updCreatePreview()"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Atelier / Site</label><input id="vcCrLoc" type="text" list="vcMaintSitesDl" placeholder="Ex: Maghreb Truck Company SPA">' +
          '<datalist id="vcMaintSitesDl">' + locs.map(function (l) { return '<option value="' + esc(l.name) + '">'; }).join('') + '</datalist></div>' +
        '<div><label>Coût (DA, optionnel)</label><input id="vcCrCost" type="number" min="0" placeholder="0"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Technicien / Intervenant</label><input id="vcCrTech" type="text" placeholder="Optionnel"></div>' +
        '<div><label>Huile / Filtres / Note</label><input id="vcCrNote" type="text" placeholder="Ex: 15W40 + filtres complets"></div>' +
      '</div>' +
      '<div id="vcCrPrev">' + (t ? buildCreatePreviewHtml(t.id, km) : '') + '</div>' +
      '<div id="vcCrErr" style="display:none;margin-top:10px;padding:9px 12px;border-radius:8px;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.4);color:#ef4444;font-size:12px;font-weight:700"></div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:16px">' +
        '<button type="button" class="vc-btn" onclick="VidangeCenter.closeDlg()">Annuler</button>' +
        '<button type="button" id="vcCrBtnOk" class="vc-btn ok" onclick="VidangeCenter.submitCreate(false)"><i class="fa-solid fa-check"></i> Déclarer &amp; Enregistrer</button>' +
        '<button type="button" id="vcCrBtnDa" class="vc-btn da" onclick="VidangeCenter.submitCreate(true)"><i class="fa-solid fa-file-word"></i> Enregistrer &amp; DA .docx</button>' +
      '</div>'
    );
  }

  function onPickCreateTruck(devId) {
    var t = truckById(devId);
    if (t && $('vcCrKm')) {
      var lv = resolveLastVidange(t.id, t.name);
      $('vcCrKm').value = Math.round(Number(t.odometer) || 0) || lv.lastKm || '';
    }
    updCreatePreview();
  }
  function updCreatePreview() {
    var devId = ($('vcCrTruck') && $('vcCrTruck').value) || '';
    var km = Number($('vcCrKm') && $('vcCrKm').value) || 0;
    var p = $('vcCrPrev');
    if (p && devId) p.innerHTML = buildCreatePreviewHtml(devId, km);
  }

  async function submitCreate(andDownloadDa) {
    var errEl = $('vcCrErr');
    var showErr = function (m) { if (errEl) { errEl.style.display = 'block'; errEl.textContent = m; } toast(m, 'warning'); };
    var devId = ($('vcCrTruck') && $('vcCrTruck').value) || '';
    var km = Math.round(Number($('vcCrKm') && $('vcCrKm').value) || 0);
    var dt = ($('vcCrDate') && $('vcCrDate').value) || new Date().toISOString().slice(0, 10);
    var loc = (($('vcCrLoc') && $('vcCrLoc').value) || '').trim() || 'Atelier';
    var cost = Number($('vcCrCost') && $('vcCrCost').value) || 0;
    var tech = (($('vcCrTech') && $('vcCrTech').value) || '').trim();
    var note = (($('vcCrNote') && $('vcCrNote').value) || '').trim();
    var t = truckById(devId);
    if (!t) { showErr('Veuillez sélectionner un camion.'); return; }
    if (km <= 0) { showErr('Veuillez saisir le compteur kilométrique (> 0 km).'); return; }
    if ($('vcCrBtnOk')) $('vcCrBtnOk').disabled = true;
    if ($('vcCrBtnDa')) $('vcCrBtnDa').disabled = true;
    var meta = truckMeta(t.id, t.name);
    try {
      var res = await api('/api/maintenance/add', 'POST', {
        deviceId: String(t.id), truckName: t.name, type: 'Vidange', odometer: km,
        date: new Date(dt + 'T12:00:00').toISOString(), exitDate: new Date(dt + 'T13:00:00').toISOString(),
        location: loc, cost: cost, technician: tech, note: note,
        immatriculation: meta.immatriculation || '', chassisNumber: meta.chassisNumber || '',
        status: 'termine', isAuto: false, verified: true
      });
      closeDlg();
      toast('✅ Vidange déclarée pour ' + t.name + ' (' + num(km) + ' km).', 'success');
      await syncAll();
      if (andDownloadDa && res && res.id && window.MaintenanceHub && MaintenanceHub.downloadDa) {
        await MaintenanceHub.downloadDa(String(res.id));
      }
    } catch (e) {
      if ($('vcCrBtnOk')) $('vcCrBtnOk').disabled = false;
      if ($('vcCrBtnDa')) $('vcCrBtnDa').disabled = false;
      showErr('Erreur serveur : ' + e.message);
    }
  }

  function openHistory(devId) {
    var t = truckById(devId);
    if (!t) return;
    var e = computeTruckEntry(t);
    var tm = tierMeta(e.tier);
    var asc = e.hist.slice().sort(function (a, b) { return Number(a.odometer) - Number(b.odometer); });
    var deltaMap = {};
    asc.forEach(function (x, i) {
      var k = String(x.id || x._id || '');
      if (k && i > 0) deltaMap[k] = Math.max(0, Number(x.odometer) - Number(asc[i - 1].odometer));
    });

    var rowsHtml = e.hist.length
      ? '<div style="border:1px solid var(--bd);border-radius:11px;overflow:hidden;margin-top:10px"><table class="vc-tbl"><thead><tr>' +
          '<th>Date</th><th>Compteur</th><th>Intervalle</th><th>Site / Source</th><th style="text-align:right">Actions</th>' +
        '</tr></thead><tbody>' + e.hist.map(function (x) {
          var xid = String(x.id || x._id || '');
          var dl = (xid && deltaMap[xid]) || 0;
          return '<tr>' +
            '<td style="white-space:nowrap;font-weight:700">' + fmtD(x.date) + '</td>' +
            '<td style="font-family:monospace;font-weight:800">' + (Number(x.odometer) > 0 ? num(x.odometer) + ' km' : '—') + '</td>' +
            '<td>' + (dl > 0 ? '<span class="vc-chip">+' + num(dl) + ' km</span>' : '—') + '</td>' +
            '<td style="font-size:11px">' + esc(x.location || '—') + (x.note ? '<div style="color:var(--mu)">' + esc(x.note) + '</div>' : '') + '</td>' +
            '<td style="text-align:right;white-space:nowrap">' +
              (xid ? '<button type="button" class="vc-btn da" style="padding:4px 8px;font-size:10.5px" onclick="if(window.MaintenanceHub)MaintenanceHub.downloadDa(\'' + esc(xid) + '\')" title="Télécharger DA .docx"><i class="fa-solid fa-file-word"></i> DA</button> ' +
                  '<button type="button" class="vc-btn" style="padding:4px 8px;font-size:10.5px;color:#ef4444" onclick="VidangeCenter.delHist(\'' + esc(xid) + '\',\'' + esc(e.id) + '\')"><i class="fa-solid fa-trash"></i></button>' : '') +
            '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div style="padding:26px 12px;text-align:center;color:var(--mu);border:1px dashed var(--bd);border-radius:11px;margin-top:10px">Aucune vidange enregistrée dans l\'historique pour ce camion.</div>';

    openModal(
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">' +
        '<div><h3 style="margin:0;font-size:18px"><i class="fa-solid fa-truck" style="color:#f59e0b"></i> Historique Vidanges — ' + esc(e.name) + '</h3>' +
          '<div style="font-size:11.5px;color:#64748b;margin-top:3px">' + (e.imm ? 'IMM : <b>' + esc(e.imm) + '</b> · ' : '') + (e.rule.isCustom ? 'Règle : <b>' + esc(e.rule.ruleName) + '</b>' : 'Calibration Globale') + ' (Rot. ' + num(e.rule.rotKm) + ' km · Alerte ' + num(e.rule.alertKm) + ' km)</div></div>' +
        '<span style="background:' + tm.bg + ';color:' + tm.col + ';font-size:10.5px;font-weight:800;padding:4px 10px;border-radius:999px">' + tm.lbl + '</span>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px">' +
        '<div class="vc-cell"><small>Compteur Actuel</small><b>' + num(e.odo) + ' km</b></div>' +
        '<div class="vc-cell"><small>Dernière Vidange</small><b>' + (e.lastKm ? num(e.lastKm) + ' km' : '—') + '</b></div>' +
        '<div class="vc-cell"><small>Prochaine Échéance</small><b style="color:' + tm.col + '">' + num(e.nextKm) + ' km</b></div>' +
      '</div>' +
      rowsHtml +
      '<div style="display:flex;justify-content:space-between;gap:8px;margin-top:14px;flex-wrap:wrap">' +
        '<button type="button" class="vc-btn pri" onclick="VidangeCenter.openCreate(\'' + esc(e.id) + '\')"><i class="fa-solid fa-plus"></i> Ajouter une Vidange</button>' +
        '<button type="button" class="vc-btn" onclick="VidangeCenter.closeDlg()">Fermer</button>' +
      '</div>'
    );
  }

  async function delHist(entryId, devId) {
    if (!window.confirm('Supprimer cette vidange de l\'historique ?')) return;
    try {
      await api('/api/maintenance/delete', 'POST', { id: entryId });
      toast('Entrée supprimée.', 'info');
      await syncAll();
      openHistory(devId);
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  function exportCsv() {
    var list = filteredList(allEntries());
    if (!list.length) { toast('Aucune donnée à exporter.', 'warning'); return; }
    var sep = ';';
    var rows = [['Tracteur', 'Immatriculation', 'Chassis', 'Regle', 'Rotation KM', 'Seuil Alerte KM', 'Compteur Actuel KM', 'Derniere Vidange KM', 'Date Derniere Vidange', 'Parcourus KM', 'Prochaine Vidange KM', 'Ecart KM', 'Statut'].join(sep)];
    list.forEach(function (e) {
      var cells = [e.name, e.imm, e.chassis, e.rule.ruleName || 'Calibration Globale', e.rule.rotKm, e.rule.alertKm, e.odo, e.lastKm || '', e.lastDate ? fmtD(e.lastDate) : '', e.kmDriven, e.nextKm, e.kmRem, tierMeta(e.tier).lbl];
      rows.push(cells.map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(sep));
    });
    var blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'Etat_Vidanges_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1200);
  }

  function onTrucksUpdated() {
    var sec = $('vidangePageSection');
    if (!sec || !sec.classList.contains('active')) return;
    if (document.activeElement && document.activeElement.id === 'vcSearch') refreshBody();
    else render();
  }

  window.VidangeCenter = {
    mount: function () { render(); load(false); },
    refresh: function () { S.loadedAt = 0; load(true); },
    refreshLive: function () { onTrucksUpdated(); },
    onTrucksUpdated: onTrucksUpdated,
    setFilter: function (f) { S.filter = f; render(); },
    setRuleFilter: function (r) { S.ruleFilter = r; refreshBody(); },
    setSort: function (s) { S.sort = s; refreshBody(); },
    setSearch: function (q) { S.search = q || ''; refreshBody(); },
    toggleView: function () { S.viewMode = S.viewMode === 'cards' ? 'table' : 'cards'; render(); },
    toggleQueue: function () { S.showQueue = !S.showQueue; render(); },
    openCreate: openCreate, onPickCreateTruck: onPickCreateTruck, updCreatePreview: updCreatePreview, submitCreate: submitCreate,
    openHistory: openHistory, delHist: delHist, closeDlg: closeDlg, exportCsv: exportCsv,
    syncAll: syncAll, allEntries: allEntries, openModal: openModal, truckById: truckById
  };

  function hookUi() {
    var u = uiRef();
    if (!u || typeof u.switchTab !== 'function') return false;
    if (!u.switchTab.__vcHooked) {
      var orig = u.switchTab;
      u.switchTab = function (tabName) {
        var r = orig.apply(this, arguments);
        if (tabName === 'vidangePageSection') window.VidangeCenter.mount();
        return r;
      };
      u.switchTab.__vcHooked = true;
    }
    var sec = $('vidangePageSection');
    if (sec && sec.classList.contains('active')) window.VidangeCenter.mount();
    return true;
  }

  if (!hookUi()) {
    var iv = setInterval(function () { if (hookUi()) clearInterval(iv); }, 150);
    setTimeout(function () { clearInterval(iv); }, 15000);
  }
})();

/* ═══════════════════════════════════════════════════════════════════════
 * vidange-smart-ui.js — Reworked 3-Layer Vidange GPS Deep Scanner,
 * Missed/Offline GPS Truck Audit, Batch Multi-Truck Manual Declaration,
 * Quick Manual Odometer Override & Excel Pro Export.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var DS = {
    lastScan: null,
    tab: 'visits',   // open | visits | missed | audit
    search: '',
    activeJobId: null,
    pollTimer: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString('fr-FR'); }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }

  async function api(path, method, body) {
    var r = await fetch(baseUrl() + path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
      body: body ? JSON.stringify(body) : undefined
    });
    var j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }

  function closeWide() { stopDeepScanPoll(); var e = $('vcWideOv'); if (e) e.remove(); }
  function openWide(html, maxW) {
    closeWide();
    var ov = document.createElement('div');
    ov.id = 'vcWideOv';
    ov.className = 'vc-ov';
    ov.onclick = function (e) { if (e.target === ov) closeWide(); };
    ov.innerHTML = '<div class="vc-dlg" style="max-width:' + (maxW || 980) + 'px;padding:22px 24px">' + html + '</div>';
    document.body.appendChild(ov);
  }

  // ─────────────── 1. QUICK MANUAL ODOMETER FIX ───────────────
  function openQuickOdo(devId) {
    var vc = window.VidangeCenter;
    var entries = vc && vc.allEntries ? vc.allEntries() : [];
    var e = entries.find(function (x) { return String(x.id) === String(devId); });
    if (!e) return;
    openWide(
      '<h3 style="margin:0 0 6px;font-size:17px"><i class="fa-solid fa-gauge-high" style="color:#38bdf8"></i> Corriger / Saisir Compteur Km Manuel — ' + esc(e.name) + '</h3>' +
      '<div style="font-size:12px;color:var(--mu);margin-bottom:12px">Utile si le GPS de ce camion est coupé, absent ou renvoie un odomètre à 0. Le calcul de vidange se mettra à jour immédiatement.</div>' +
      '<label>Nouveau Kilométrage Actuel (km)</label>' +
      '<input id="vcQOdoVal" type="number" min="1" value="' + (e.odo || e.lastKm || '') + '" placeholder="Ex: 148500">' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">' +
        '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">Annuler</button>' +
        '<button type="button" class="vc-btn pri" onclick="VidangeSmart.saveQuickOdo(\'' + esc(e.id) + '\',\'' + esc(e.name) + '\')"><i class="fa-solid fa-check"></i> Enregistrer Compteur</button>' +
      '</div>', 480
    );
  }

  async function saveQuickOdo(devId, name) {
    var km = Math.round(Number($('vcQOdoVal') && $('vcQOdoVal').value) || 0);
    if (km <= 0) { toast('Saisissez un kilométrage valide (> 0).', 'warning'); return; }
    try {
      await api('/api/vidange/quick-odo-override', 'POST', { deviceId: devId, truckName: name, odometer: km });
      closeWide();
      toast('✅ Compteur manuel mis à jour pour ' + name + ' (' + num(km) + ' km).', 'success');
      if (window.ui && ui.loadTruckDbCache) await ui.loadTruckDbCache();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  // ─────────────── 2. BATCH MULTI-TRUCK MANUAL DECLARATION ───────────────
  function openBatchModal() {
    var vc = window.VidangeCenter;
    var entries = (vc && vc.allEntries ? vc.allEntries() : []).slice().sort(function (a, b) { return a.kmRem - b.kmRem; });
    var today = new Date().toISOString().slice(0, 10);
    var locs = ((typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.CUSTOM_LOCATIONS) || []).filter(function (l) { return l.type === 'maintenance'; });
    var defLoc = (locs[0] && locs[0].name) || 'Atelier';

    var rowsHtml = entries.map(function (e) {
      var preChecked = (e.tier === 'overdue' || e.tier === 'alert') ? ' checked' : '';
      var badge = e.tier === 'overdue' ? '<span style="color:#ef4444;font-weight:800">RETARD ' + num(Math.abs(e.kmRem)) + ' km</span>'
        : (e.tier === 'alert' ? '<span style="color:#f97316;font-weight:800">ALERTE (' + num(e.kmRem) + ' km)</span>'
        : (e.gpsStatus !== 'online' ? '<span style="color:#f59e0b;font-weight:700">Hors-GPS</span>' : '<span style="color:#16a34a">OK</span>'));
      return '<tr class="vc-b-row" data-tier="' + e.tier + '" data-nohist="' + (!e.lastKm ? '1' : '0') + '" data-dev="' + esc(e.id) + '" data-name="' + esc(e.name) + '">' +
        '<td style="text-align:center"><input type="checkbox" class="vc-b-chk"' + preChecked + ' onchange="VidangeSmart.updateBatchCount()" style="width:16px!important;height:16px;accent-color:#f59e0b;cursor:pointer"></td>' +
        '<td><b>' + esc(e.name) + '</b><div style="font-size:10px;color:var(--mu)">' + badge + '</div></td>' +
        '<td><input type="number" class="vc-b-km" value="' + (e.odo || e.lastKm || '') + '" placeholder="Km…" style="width:115px!important;padding:6px 8px"></td>' +
        '<td><input type="date" class="vc-b-dt" value="' + today + '" style="width:135px!important;padding:6px 8px"></td>' +
        '<td><input type="text" class="vc-b-loc" value="' + esc(defLoc) + '" list="vcBatchLocs" style="width:165px!important;padding:6px 8px"></td>' +
        '<td><input type="text" class="vc-b-note" placeholder="15W40 + filtres…" style="width:160px!important;padding:6px 8px"></td>' +
      '</tr>';
    }).join('');

    openWide(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">' +
        '<div><h3 style="margin:0;font-size:18px"><i class="fa-solid fa-layer-group" style="color:#10b981"></i> Saisie Rapide en Lot — Vidanges Multi-Camions</h3>' +
        '<div style="font-size:12px;color:var(--mu);margin-top:2px">Déclarez plusieurs vidanges manuellement en 1 seul clic. Idéal pour rattraper les camions non détectés par GPS.</div></div>' +
        '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">✕</button>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:10px 12px;border-radius:11px;background:var(--surf);border:1px solid var(--bd);margin-bottom:10px">' +
        '<span style="font-size:11px;font-weight:800;color:var(--mu)">SÉLECTION RAPIDE :</span>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'overdue\')">🔴 Retards</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'urgent\')">🟠 Retards + Alertes</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'nohist\')">❔ Sans Historique</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'all\')">Tout cocher</button>' +
        '<button type="button" class="vc-btn" style="padding:4px 10px;font-size:11px" onclick="VidangeSmart.batchSelect(\'none\')">Décocher</button>' +
        '<span style="flex:1"></span>' +
        '<input id="vcBatchSearch" type="text" placeholder="Filtrer camion…" oninput="VidangeSmart.filterBatch(this.value)" style="width:160px!important;padding:5px 9px">' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;font-size:11.5px">' +
        '<span style="font-weight:700;color:var(--mu)">Appliquer à tous cochés :</span>' +
        '<input id="vcBGlobDate" type="date" value="' + today + '" style="width:135px!important;padding:5px 8px">' +
        '<input id="vcBGlobLoc" type="text" value="' + esc(defLoc) + '" list="vcBatchLocs" placeholder="Atelier" style="width:165px!important;padding:5px 8px">' +
        '<input id="vcBGlobNote" type="text" placeholder="Note globale (ex: 15W40)" style="width:165px!important;padding:5px 8px">' +
        '<button type="button" class="vc-btn" style="padding:5px 10px" onclick="VidangeSmart.applyBatchGlobals()"><i class="fa-solid fa-wand-magic-sparkles"></i> Appliquer</button>' +
      '</div>' +
      '<datalist id="vcBatchLocs">' + locs.map(function (l) { return '<option value="' + esc(l.name) + '">'; }).join('') + '</datalist>' +
      '<div style="max-height:48vh;overflow:auto;border:1px solid var(--bd);border-radius:12px">' +
        '<table class="vc-tbl"><thead><tr><th style="width:36px">✓</th><th>Camion</th><th>Kilométrage (km)</th><th>Date</th><th>Atelier / Site</th><th>Huile / Note</th></tr></thead>' +
        '<tbody id="vcBatchTbody">' + rowsHtml + '</tbody></table>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:14px;flex-wrap:wrap">' +
        '<span id="vcBatchCountLbl" style="font-size:12.5px;font-weight:700;color:#f59e0b"></span>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">Annuler</button>' +
          '<button type="button" id="vcBatchSaveBtn" class="vc-btn ok" onclick="VidangeSmart.submitBatch()"><i class="fa-solid fa-check-double"></i> Enregistrer le Lot</button>' +
        '</div>' +
      '</div>', 1020
    );
    updateBatchCount();
  }

  function updateBatchCount() {
    var n = document.querySelectorAll('#vcBatchTbody .vc-b-chk:checked').length;
    var lbl = $('vcBatchCountLbl');
    if (lbl) lbl.textContent = n + ' camion(s) sélectionné(s) pour déclaration groupée';
  }

  function batchSelect(mode) {
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var chk = tr.querySelector('.vc-b-chk');
      if (!chk) return;
      var tier = tr.getAttribute('data-tier');
      var noh = tr.getAttribute('data-nohist') === '1';
      if (mode === 'all') chk.checked = true;
      else if (mode === 'none') chk.checked = false;
      else if (mode === 'overdue') chk.checked = (tier === 'overdue');
      else if (mode === 'urgent') chk.checked = (tier === 'overdue' || tier === 'alert');
      else if (mode === 'nohist') chk.checked = noh;
    });
    updateBatchCount();
  }

  function filterBatch(q) {
    q = (q || '').trim().toLowerCase();
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var name = (tr.getAttribute('data-name') || '').toLowerCase();
      tr.style.display = (!q || name.indexOf(q) >= 0) ? '' : 'none';
    });
  }

  function applyBatchGlobals() {
    var dt = $('vcBGlobDate') ? $('vcBGlobDate').value : '';
    var loc = $('vcBGlobLoc') ? $('vcBGlobLoc').value : '';
    var note = $('vcBGlobNote') ? $('vcBGlobNote').value : '';
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var chk = tr.querySelector('.vc-b-chk');
      if (!chk || !chk.checked) return;
      if (dt) tr.querySelector('.vc-b-dt').value = dt;
      if (loc) tr.querySelector('.vc-b-loc').value = loc;
      if (note) tr.querySelector('.vc-b-note').value = note;
    });
    toast('✅ Paramètres appliqués aux camions cochés.', 'info');
  }

  async function submitBatch() {
    var items = [];
    document.querySelectorAll('#vcBatchTbody .vc-b-row').forEach(function (tr) {
      var chk = tr.querySelector('.vc-b-chk');
      if (!chk || !chk.checked) return;
      var km = Math.round(Number(tr.querySelector('.vc-b-km').value) || 0);
      if (km <= 0) return;
      items.push({
        deviceId: tr.getAttribute('data-dev'),
        truckName: tr.getAttribute('data-name'),
        odometer: km,
        date: tr.querySelector('.vc-b-dt').value,
        location: tr.querySelector('.vc-b-loc').value || 'Atelier',
        note: tr.querySelector('.vc-b-note').value || 'Déclaration groupée'
      });
    });
    if (!items.length) { toast('Cochez au moins un camion avec un kilométrage > 0.', 'warning'); return; }
    var btn = $('vcBatchSaveBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enregistrement…'; }
    try {
      var res = await api('/api/vidange/batch-declare', 'POST', { items: items });
      closeWide();
      toast('✅ ' + (res.createdCount || 0) + ' vidange(s) enregistrée(s) avec succès !', 'success');
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check-double"></i> Enregistrer le Lot'; }
      toast('❌ ' + e.message, 'error');
    }
  }

  // ─────────────── 3. FULL HISTORICAL RECOVERY GPS SCANNER & OPEN-SESSION CLOSER ───────────────
  function setScanPreset(days) {
    var d = new Date(Date.now() - days * 86400000);
    if ($('vcDsFrom')) $('vcDsFrom').value = d.toISOString().slice(0, 10);
    if ($('vcDsTo')) $('vcDsTo').value = new Date().toISOString().slice(0, 10);
  }

  function openDeepScanModal() {
    var today = new Date().toISOString().slice(0, 10);
    var d30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    openWide(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px">' +
        '<div style="display:flex;align-items:center;gap:12px">' +
          '<span style="width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#0284c7,#4f46e5);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:18px"><i class="fa-solid fa-satellite-dish"></i></span>' +
          '<div><h3 style="margin:0;font-size:18px">Deep Scan GPS — Rattrapage Historique &amp; Clôture Automatique</h3>' +
          '<div style="font-size:12px;color:var(--mu)">Scanne TOUTES les traces GPS passées, récupère le km exact du jour, détecte les sorties et clôture les sessions ouvertes.</div></div>' +
        '</div>' +
        '<button type="button" class="vc-btn" onclick="VidangeSmart.closeWide()">✕</button>' +
      '</div>' +
      '<div id="vcDsCfg" style="background:var(--surf);border:1px solid var(--bd);border-radius:14px;padding:14px;margin-bottom:12px">' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px">' +
          '<div><label style="margin-top:0">Du</label><input id="vcDsFrom" type="date" value="' + d30 + '"></div>' +
          '<div><label style="margin-top:0">Au</label><input id="vcDsTo" type="date" value="' + today + '"></div>' +
          '<div><label style="margin-top:0">Rayon Grâce Atelier (+m)</label><select id="vcDsGrace"><option value="0">+0 m (Strict)</option><option value="350" selected>+350 m (Recommandé)</option><option value="700">+700 m (Large)</option></select></div>' +
          '<div><label style="margin-top:0">Arrêt Min (min)</label><select id="vcDsStay"><option value="15">15 min</option><option value="20" selected>20 min</option><option value="45">45 min</option></select></div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center">' +
          '<span style="font-size:11px;font-weight:700;color:var(--mu)">Période rapide :</span>' +
          [7, 15, 30, 60, 90].map(function (d) { return '<button type="button" class="vc-btn" style="padding:3px 9px;font-size:10.5px" onclick="VidangeSmart.setScanPreset(' + d + ')">' + d + ' jours</button>'; }).join('') +
        '</div>' +
        '<div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:12px;align-items:center">' +
          '<label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input id="vcDsDeep" type="checkbox" checked style="width:16px!important;accent-color:#0284c7"> <b>Scan Complet Traces GPS</b> (rattrape les jours serveur arrêté)</label>' +
          '<label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input id="vcDsAuto" type="checkbox" style="width:16px!important;accent-color:#10b981"> Auto-enregistrer passages terminés</label>' +
          '<span style="flex:1"></span>' +
          '<button type="button" id="vcDsRunBtn" class="vc-btn da" onclick="VidangeSmart.runDeepScan()"><i class="fa-solid fa-radar"></i> Lancer le Scan Complet</button>' +
        '</div>' +
      '</div>' +
      '<div id="vcDsOut"><div style="padding:26px;text-align:center;color:var(--mu);font-size:12.5px">Sélectionnez la période (ex: 30j) et cliquez sur <b>Lancer le Scan Complet</b>.</div></div>', 1100
    );
  }

  function stopDeepScanPoll() {
    if (DS.pollTimer) { clearTimeout(DS.pollTimer); DS.pollTimer = null; }
  }

  async function cancelDeepScan() {
    stopDeepScanPoll();
    if (DS.activeJobId) {
      try { await api('/api/vidange/deep-scan/cancel/' + encodeURIComponent(DS.activeJobId), 'POST', {}); } catch (_) {}
      DS.activeJobId = null;
    }
    var btn = $('vcDsRunBtn');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
    toast('Scan arrêté — affichage des résultats partiels si disponibles.', 'info');
  }

  async function runDeepScan() {
    stopDeepScanPoll();
    var btn = $('vcDsRunBtn'), out = $('vcDsOut');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Scan en cours…'; }
    var renderProg = function (p, elapsed) {
      if (!out) return;
      var pct = (p && p.pct) || 0;
      out.innerHTML =
        '<div style="padding:24px;border-radius:14px;background:var(--surf);border:1px solid var(--bd)">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">' +
            '<div style="font-weight:800;color:#38bdf8;font-size:14px"><i class="fa-solid fa-satellite-dish fa-spin"></i> Scan GPS Historique en direct… ' + pct + '%</div>' +
            '<button type="button" class="vc-btn" style="color:#ef4444;border-color:rgba(239,68,68,.4)" onclick="VidangeSmart.cancelDeepScan()"><i class="fa-solid fa-stop"></i> Arrêter</button>' +
          '</div>' +
          '<div style="height:10px;border-radius:999px;background:rgba(148,163,184,.2);overflow:hidden;margin-bottom:10px">' +
            '<div style="height:100%;width:' + Math.max(3, pct) + '%;background:linear-gradient(90deg,#1e3a8a,#38bdf8,#10b981);transition:width .35s"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:12px;color:var(--mu)">' +
            '<span>🚛 Camions : <b style="color:var(--tx)">' + ((p && p.done) || 0) + ' / ' + ((p && p.total) || '…') + '</b>' + (p && p.currentTruck ? ' (' + esc(p.currentTruck) + ')' : '') + '</span>' +
            '<span>📡 Points GPS : <b style="color:var(--tx)">' + num((p && p.totalPointsAnalyzed) || 0) + '</b></span>' +
            '<span>🏭 Passages : <b style="color:#10b981">' + ((p && p.visitsFound) || 0) + '</b> · 🔓 Ouvertes : <b style="color:#f59e0b">' + ((p && p.openFound) || 0) + '</b></span>' +
            '<span>⏱ ' + (elapsed || 0) + 's</span>' +
          '</div>' +
        '</div>';
    };
    renderProg({ done: 0, total: 0, pct: 2, currentTruck: 'Initialisation…' }, 0);

    var payload = {
      from: $('vcDsFrom') ? $('vcDsFrom').value : '',
      to: $('vcDsTo') ? $('vcDsTo').value : '',
      graceRadiusMeters: Number($('vcDsGrace') && $('vcDsGrace').value) || 350,
      minStayMinutes: Number($('vcDsStay') && $('vcDsStay').value) || 20,
      deepGpsScan: $('vcDsDeep') ? $('vcDsDeep').checked : true,
      autoCreate: $('vcDsAuto') ? $('vcDsAuto').checked : false
    };

    try {
      var started = await api('/api/vidange/deep-scan/start', 'POST', payload);
      DS.activeJobId = started.jobId;
      var poll = async function () {
        if (!DS.activeJobId) return;
        try {
          var st = await api('/api/vidange/deep-scan/status/' + encodeURIComponent(DS.activeJobId), 'GET');
          if (st.status === 'running') {
            renderProg(st.progress, st.elapsedSec);
            DS.pollTimer = setTimeout(poll, 1100);
            return;
          }
          DS.activeJobId = null;
          if (st.status === 'error') throw new Error(st.error || 'Erreur Deep Scan');
          var data = st.data || {};
          DS.lastScan = data;
          if (data.openSessionsToValidate && data.openSessionsToValidate.length) DS.tab = 'open';
          else if (data.results && data.results.length) DS.tab = 'visits';
          else DS.tab = 'missed';
          renderDeepScanResults();
          if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
        } catch (err) {
          DS.activeJobId = null;
          if (out) out.innerHTML = '<div style="padding:18px;color:#ef4444;font-weight:700">❌ Erreur Deep Scan : ' + esc(err.message) + '</div>';
          if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
        }
      };
      DS.pollTimer = setTimeout(poll, 700);
    } catch (e) {
      if (out) out.innerHTML = '<div style="padding:18px;color:#ef4444;font-weight:700">❌ Erreur Deep Scan : ' + esc(e.message) + '</div>';
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
    }
  }

  function renderDeepScanResults() {
    var out = $('vcDsOut');
    var d = DS.lastScan;
    if (!out || !d) return;
    var st = d.stats || {};
    var kpi = function (v, l, c) {
      return '<div style="flex:1;min-width:120px;background:var(--surf);border:1px solid var(--bd);border-left:4px solid ' + c + ';border-radius:10px;padding:9px 12px"><div style="font-size:20px;font-weight:900;color:' + c + '">' + v + '</div><div style="font-size:10px;color:var(--mu);font-weight:700;text-transform:uppercase">' + l + '</div></div>';
    };
    var tabBtn = function (id, lbl) {
      return '<button type="button" class="vc-pill' + (DS.tab === id ? ' on' : '') + '" onclick="VidangeSmart.setDsTab(\'' + id + '\')">' + lbl + '</button>';
    };

    var bodyHtml = '';
    var openList = d.openSessionsToValidate || [];
    var unrecVisits = (d.results || []).filter(function (x) { return !x.isRecorded; });

    if (DS.tab === 'open') {
      var exitedN = openList.filter(function (x) { return x.hasExited; }).length;
      bodyHtml = openList.length ? (
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;padding:9px 12px;border-radius:10px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.35);flex-wrap:wrap">' +
          '<span style="font-size:12px;font-weight:700;color:#fbbf24"><i class="fa-solid fa-door-open"></i> Ces camions sont entrés en zone atelier et sont restés "En cours" — ont-ils terminé ?</span>' +
          (exitedN ? '<button type="button" class="vc-btn ok" style="padding:5px 11px;font-size:11px" onclick="VidangeSmart.closeAllExited()"><i class="fa-solid fa-check-double"></i> Clôturer toutes les sessions sorties (' + exitedN + ')</button>' : '') +
        '</div>' +
        '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion &amp; Zone</th><th>Entrée → Sortie GPS</th><th>Type</th><th>Km de ce jour</th><th>État GPS</th><th style="text-align:right">Validation</th>' +
        '</tr></thead><tbody>' + openList.map(function (o, idx) {
          var inStr = new Date(o.entryTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
          var outStr = o.detectedExitTime ? new Date(o.detectedExitTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'En zone';
          return '<tr>' +
            '<td><b>' + esc(o.truckName) + '</b><div style="font-size:10.5px;color:var(--mu)">' + esc(o.zoneName) + '</div></td>' +
            '<td style="font-size:11px">' + inStr + '<br>→ <b>' + outStr + '</b> (' + (o.durationMinutes || 0) + 'm)</td>' +
            '<td><select id="vcOpType_' + idx + '" style="padding:4px 7px;font-size:11px"><option value="Vidange"' + (/vidange/i.test(o.type) ? ' selected' : '') + '>Vidange</option><option value="Plaquettes de Frein"' + (/plaquette/i.test(o.type) ? ' selected' : '') + '>Plaquettes</option><option value="Maintenance Générale"' + (!/vidange|plaquette/i.test(o.type) ? ' selected' : '') + '>Maintenance</option></select></td>' +
            '<td><input id="vcOpKm_' + idx + '" type="number" value="' + (o.odometerOnDay || '') + '" style="width:95px!important;padding:4px 7px;font-size:11px"><div style="font-size:9.5px;color:#38bdf8">' + esc(o.odoSource) + '</div></td>' +
            '<td>' + (o.hasExited ? '<span style="color:#10b981;font-weight:800">✅ Sorti de zone</span>' : '<span style="color:#f59e0b;font-weight:800">⏳ Encore sur place</span>') + '</td>' +
            '<td style="text-align:right;white-space:nowrap"><button type="button" class="vc-btn ok" style="padding:4px 9px;font-size:10.5px" onclick="VidangeSmart.closeSingleOpen(' + idx + ')"><i class="fa-solid fa-check"></i> Terminé &amp; Clôturer</button></td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>'
      ) : '<div style="padding:26px;text-align:center;color:#10b981;font-weight:700">✅ Aucune session maintenance ouverte à clôturer !</div>';
    } else if (DS.tab === 'visits') {
      var list = (d.results || []).filter(function (x) {
        return !DS.search || (x.truckName + ' ' + x.zoneName).toLowerCase().indexOf(DS.search) >= 0;
      });
      bodyHtml = list.length ? (
        (unrecVisits.length ? '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
          '<span style="font-size:11.5px;color:var(--mu)"><b>' + unrecVisits.length + '</b> passage(s) atelier non enregistrés (km automatiquement adapté à la date du passage)</span>' +
          '<button type="button" id="vcRegAllBtn" class="vc-btn ok" style="padding:5px 12px;font-size:11px" onclick="VidangeSmart.registerAllVisits()"><i class="fa-solid fa-check-double"></i> Valider &amp; Enregistrer Tout (' + unrecVisits.length + ')</button>' +
        '</div>' : '') +
        '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion</th><th>Atelier &amp; Source</th><th>Entrée / Sortie</th><th>Km du Jour</th><th>Type</th><th>Statut</th><th style="text-align:right">Actions</th>' +
        '</tr></thead><tbody>' + list.map(function (x, idx) {
          var srcTag = x.source === 'gps-deep-track' ? '<span class="vc-chip" style="color:#38bdf8">🛰️ GPS Brut</span>'
            : (x.source === 'gps-grace-radius' ? '<span class="vc-chip" style="color:#a855f7">📍 Rayon +' + x.minDistM + 'm</span>' : '<span class="vc-chip">ZoneEvent</span>');
          var dt = x.entryTime ? new Date(x.entryTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
          var odoLbl = x.odoSource === 'gps-exact' ? '🎯 Exact GPS' : (x.odoSource === 'gps-same-day' ? '📅 Même jour' : '📡 Live');
          return '<tr>' +
            '<td><b>' + esc(x.truckName) + '</b></td>' +
            '<td>' + esc(x.zoneName) + '<div style="margin-top:2px">' + srcTag + '</div></td>' +
            '<td style="font-size:11px">' + dt + '<div style="color:var(--mu)">' + (x.durationMinutes || 0) + ' min ' + (x.stillInside ? '· ⏳ en zone' : '· ✅ sorti') + '</div></td>' +
            '<td>' + (x.isRecorded ? ('<b>' + num(x.odometerKm) + ' km</b>') : ('<input id="vcVisKm_' + idx + '" type="number" value="' + (x.odometerKm || '') + '" style="width:92px!important;padding:4px 6px;font-size:11px"><div style="font-size:9.5px;color:#38bdf8">' + odoLbl + '</div>')) + '</td>' +
            '<td><b>' + esc(x.detectedType) + '</b></td>' +
            '<td>' + (x.isRecorded ? '<span style="color:#10b981;font-weight:800">✅ Validé</span>' : '<span style="color:#f59e0b;font-weight:800">⏳ À valider</span>') + '</td>' +
            '<td style="text-align:right;white-space:nowrap">' +
              (x.isRecorded ? '—' :
                '<button class="vc-btn ok" style="padding:4px 8px;font-size:10.5px" onclick="VidangeSmart.quickLogVisitIdx(' + idx + ',\'Vidange\')">🛢️ Vidange</button> ' +
                '<button class="vc-btn" style="padding:4px 8px;font-size:10.5px" onclick="VidangeSmart.quickLogVisitIdx(' + idx + ',\'Plaquettes de Frein\')">🔧 Autre</button>') +
            '</td></tr>';
        }).join('') + '</tbody></table></div>'
      ) : '<div style="padding:26px;text-align:center;color:var(--mu)">Aucun passage atelier détecté sur cette période (' + num(d.totalPointsAnalyzed || 0) + ' points GPS analysés). Vérifiez vos zones de type <b>maintenance</b> dans Paramètres.</div>';
    } else if (DS.tab === 'missed') {
      var missed = (d.missedTrucks || []).filter(function (x) {
        return !DS.search || (x.truckName + ' ' + x.immatriculation + ' ' + (x.issues || []).join(' ')).toLowerCase().indexOf(DS.search) >= 0;
      });
      bodyHtml = missed.length ? (
        '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion</th><th>Statut GPS</th><th>Compteur</th><th>Dernière / Prochaine</th><th>Raisons Détectées</th><th style="text-align:right">Actions Manuelles</th>' +
        '</tr></thead><tbody>' + missed.map(function (m) {
          var gpsTag = m.gpsStatus === 'absent' ? '<span style="color:#ef4444;font-weight:800">🚫 Absent GPS</span>'
            : (m.gpsStatus === 'cut' ? '<span style="color:#f59e0b;font-weight:800">⚠️ Coupure (' + (m.hoursSinceSignal || '?') + 'h)</span>' : '<span style="color:#10b981;font-weight:700">🟢 En ligne</span>');
          return '<tr>' +
            '<td><b>' + esc(m.truckName) + '</b><div style="font-size:10px;color:var(--mu)">' + esc(m.immatriculation || m.driverName || '') + '</div></td>' +
            '<td>' + gpsTag + '</td>' +
            '<td style="font-family:monospace;font-weight:800">' + (m.odometerKm > 0 ? num(m.odometerKm) + ' km' : '<span style="color:#ef4444">0 km</span>') + '</td>' +
            '<td style="font-size:11px">Dern: ' + (m.lastVidangeKm ? num(m.lastVidangeKm) : '—') + '<br>Proch: <b>' + num(m.nextDueKm) + ' km</b></td>' +
            '<td>' + (m.issues || []).map(function (iss) { return '<div style="font-size:11px;color:#fbbf24">• ' + esc(iss) + '</div>'; }).join('') + '</td>' +
            '<td style="text-align:right;white-space:nowrap">' +
              '<button class="vc-btn pri" style="padding:4px 9px;font-size:10.5px" onclick="VidangeSmart.closeWide();VidangeCenter.openCreate(\'' + esc(m.deviceId) + '\')"><i class="fa-solid fa-oil-can"></i> Déclarer</button> ' +
              '<button class="vc-btn" style="padding:4px 9px;font-size:10.5px" onclick="VidangeSmart.openQuickOdo(\'' + esc(m.deviceId) + '\')"><i class="fa-solid fa-gauge-high"></i> Km</button>' +
            '</td></tr>';
        }).join('') + '</tbody></table></div>'
      ) : '<div style="padding:26px;text-align:center;color:#10b981;font-weight:700">✅ Aucun camion manqué par GPS ! Tous les camions sont suivis.</div>';
    } else {
      var aud = (d.fleetAudit || []).filter(function (x) {
        return !DS.search || (x.truckName + ' ' + x.immatriculation).toLowerCase().indexOf(DS.search) >= 0;
      });
      bodyHtml = '<div style="max-height:42vh;overflow:auto;border:1px solid var(--bd);border-radius:12px"><table class="vc-tbl"><thead><tr>' +
        '<th>Camion</th><th>GPS</th><th>Compteur</th><th>Dernière</th><th>Prochaine</th><th>Écart</th><th>Visites</th>' +
      '</tr></thead><tbody>' + aud.map(function (a) {
        return '<tr><td><b>' + esc(a.truckName) + '</b></td><td>' + esc(a.gpsStatus) + '</td><td>' + num(a.odometerKm) + ' km</td><td>' + (a.lastVidangeKm ? num(a.lastVidangeKm) + ' km' : '—') + '</td><td>' + num(a.nextDueKm) + ' km</td><td style="font-weight:800;color:' + (a.kmUntilNext < 0 ? '#ef4444' : '#10b981') + '">' + num(a.kmUntilNext) + ' km</td><td>' + a.visitCount + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    }

    out.innerHTML =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
        kpi(st.openSessionsCount || 0, 'Sessions Ouvertes', '#f59e0b') +
        kpi(st.totalVisits || 0, 'Passages Détectés', '#0284c7') +
        kpi(st.recoveredByDeepScan || 0, 'Rattrapés GPS Brut', '#a855f7') +
        kpi(st.missedTrucksCount || 0, 'Manqués / Alerte', '#ef4444') +
        kpi(num(d.totalPointsAnalyzed || 0), 'Points GPS Scannés', '#10b981') +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' +
        tabBtn('open', '🔓 Sessions Ouvertes (' + openList.length + ')') +
        tabBtn('visits', '🏭 Passages Atelier (' + (d.results || []).length + ')') +
        tabBtn('missed', '⚠️ Manqués / Hors-GPS (' + (d.missedTrucks || []).length + ')') +
        tabBtn('audit', '📋 Audit Complet (' + (d.fleetAudit || []).length + ')') +
        '<span style="flex:1"></span>' +
        '<input id="vcDsSearch" type="text" placeholder="Filtrer résultats…" value="' + esc(DS.search) + '" oninput="VidangeSmart.setDsSearch(this.value)" style="width:185px!important;padding:6px 10px">' +
      '</div>' +
      bodyHtml;
  }

  async function closeSingleOpen(idx) {
    var list = (DS.lastScan && DS.lastScan.openSessionsToValidate) || [];
    var o = list[idx];
    if (!o) return;
    var type = ($('vcOpType_' + idx) && $('vcOpType_' + idx).value) || o.type || 'Vidange';
    var km = Math.round(Number($('vcOpKm_' + idx) && $('vcOpKm_' + idx).value) || o.odometerOnDay || 0);
    try {
      await api('/api/vidange/close-and-validate', 'POST', {
        items: [{ maintenanceId: o.maintenanceId, type: type, odometer: km, exitTime: o.detectedExitTime || Date.now() }]
      });
      toast('✅ Session de ' + o.truckName + ' clôturée et validée (' + num(km) + ' km) !', 'success');
      list.splice(idx, 1);
      if (DS.lastScan && DS.lastScan.stats) DS.lastScan.stats.openSessionsCount = list.length;
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function closeAllExited() {
    var list = (DS.lastScan && DS.lastScan.openSessionsToValidate) || [];
    var items = list.map(function (o, idx) {
      if (!o.hasExited) return null;
      return {
        maintenanceId: o.maintenanceId,
        type: ($('vcOpType_' + idx) && $('vcOpType_' + idx).value) || o.type || 'Vidange',
        odometer: Math.round(Number($('vcOpKm_' + idx) && $('vcOpKm_' + idx).value) || o.odometerOnDay || 0),
        exitTime: o.detectedExitTime || Date.now()
      };
    }).filter(Boolean);
    if (!items.length) return;
    try {
      var r = await api('/api/vidange/close-and-validate', 'POST', { items: items });
      toast('✅ ' + (r.closedCount || 0) + ' session(s) clôturée(s) et validée(s) sans erreur !', 'success');
      DS.lastScan.openSessionsToValidate = list.filter(function (o) { return !o.hasExited; });
      if (DS.lastScan.stats) DS.lastScan.stats.openSessionsCount = DS.lastScan.openSessionsToValidate.length;
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function quickLogVisitIdx(idx, type) {
    var d = DS.lastScan;
    var filtered = ((d && d.results) || []).filter(function (x) {
      return !DS.search || (x.truckName + ' ' + x.zoneName).toLowerCase().indexOf(DS.search) >= 0;
    });
    var x = filtered[idx];
    if (!x) return;
    var km = Math.round(Number($('vcVisKm_' + idx) && $('vcVisKm_' + idx).value) || x.odometerKm || 0);
    try {
      await api('/api/vidange/batch-register-visits', 'POST', {
        items: [{ deviceId: x.deviceId, truckName: x.truckName, type: type, zoneName: x.zoneName, entryTime: x.entryTime, exitTime: x.exitTime, durationMinutes: x.durationMinutes, odometer: km, source: x.source }]
      });
      toast('✅ ' + type + ' enregistrée pour ' + x.truckName + ' (' + num(km) + ' km du jour) !', 'success');
      x.isRecorded = true; x.detectedType = type; x.odometerKm = km;
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function registerAllVisits() {
    var d = DS.lastScan;
    var filtered = ((d && d.results) || []).filter(function (x) {
      return !DS.search || (x.truckName + ' ' + x.zoneName).toLowerCase().indexOf(DS.search) >= 0;
    });
    var items = [];
    filtered.forEach(function (x, idx) {
      if (x.isRecorded) return;
      var km = Math.round(Number($('vcVisKm_' + idx) && $('vcVisKm_' + idx).value) || x.odometerKm || 0);
      items.push({ deviceId: x.deviceId, truckName: x.truckName, type: x.detectedType || 'Vidange', zoneName: x.zoneName, entryTime: x.entryTime, exitTime: x.exitTime, durationMinutes: x.durationMinutes, odometer: km, source: x.source });
    });
    if (!items.length) return;
    var btn = $('vcRegAllBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enregistrement…'; }
    try {
      var r = await api('/api/vidange/batch-register-visits', 'POST', { items: items });
      toast('✅ ' + (r.createdCount || 0) + ' passage(s) enregistrés avec le km exact du jour !', 'success');
      filtered.forEach(function (x) { if (!x.isRecorded) x.isRecorded = true; });
      renderDeepScanResults();
      if (window.VidangeCenter && VidangeCenter.syncAll) await VidangeCenter.syncAll();
    } catch (e) {
      toast('❌ ' + e.message, 'error');
      if (btn) btn.disabled = false;
    }
  }

  async function exportExcelPro() {
    toast('📊 Génération du rapport Excel Vidanges…', 'info');
    try {
      var r = await fetch(baseUrl() + '/api/vidange/export-excel', { headers: { 'x-access-code': accessCode() } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var blob = await r.blob();
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'Rapport_Vidanges_Flotte_' + new Date().toISOString().slice(0, 10) + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('✅ Excel Vidanges téléchargé !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  window.VidangeSmart = {
    setScanPreset: setScanPreset,
    openDeepScanModal: openDeepScanModal,
    runDeepScan: runDeepScan,
    setDsTab: function (t) { DS.tab = t; renderDeepScanResults(); },
    setDsSearch: function (q) {
      DS.search = (q || '').toLowerCase();
      renderDeepScanResults();
      var inp = $('vcDsSearch');
      if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {} }
    },
    closeSingleOpen: closeSingleOpen,
    closeAllExited: closeAllExited,
    quickLogVisitIdx: quickLogVisitIdx,
    registerAllVisits: registerAllVisits,
    openBatchModal: openBatchModal,
    updateBatchCount: updateBatchCount,
    batchSelect: batchSelect,
    filterBatch: filterBatch,
    applyBatchGlobals: applyBatchGlobals,
    submitBatch: submitBatch,
    openQuickOdo: openQuickOdo,
    saveQuickOdo: saveQuickOdo,
    exportExcelPro: exportExcelPro,
    cancelDeepScan: cancelDeepScan,
    closeWide: closeWide
  };

  function attach() {
    if (window.VidangeCenter) {
      window.VidangeCenter.openDeepScanModal = openDeepScanModal;
      window.VidangeCenter.openBatchModal = openBatchModal;
      window.VidangeCenter.openQuickOdo = openQuickOdo;
      window.VidangeCenter.exportExcelPro = exportExcelPro;
    }
    if (window.ui && !window.ui._vidangeSmartHooked) {
      window.ui._vidangeSmartHooked = true;
      window.ui.openVidangeScanModal = openDeepScanModal;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(attach, 300); });
  else setTimeout(attach, 300);
  setTimeout(attach, 1500);
})();

/* ═══════════════════════════════════════════════════════════════════════
 * MAINTENANCE HUB v5 — Adaptive Light/Dark Theme + Full Journal Workstation
 *
 *  Views:
 *   1. Flotte       — live vidange status of every truck
 *   2. À valider    — validate / rectify / ignore auto-detections (NO DA download here)
 *   3. Fiche camion — per-truck KPIs, interval chart, diagnosis & timeline
 *   4. Journal      — full operations table (IMM, Châssis, Prestation, Pack km, Site,
 *                     working smart filters, and instant multi-select DA .docx download)
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    view: 'pending',         // pending | history | truck | todo
    logs: [], loadedAt: 0, loading: false, error: '',
    todoFilter: 'all',       // all | urgent | soon | ok | nohist
    search: '',
    truck: '',
    tFilter: 'all',
    pAll: false,
    // Journal filters
    jSearch: '',
    jType: '',               // '' | 'Vidange' | 'Plaquettes de Frein' | 'Maintenance Générale' | 'other'
    jSite: '',
    jStatus: 'no_cancel',    // 'ready' | 'no_cancel' | 'pending' | 'annule' | 'all'
    jPeriod: 'all',          // 'all' | 'today' | '7d' | '30d' | 'month' | 'custom'
    jFrom: '',
    jTo: '',
    sel: {},                 // selected validated IDs for multi-DA .docx download
    dlBusy: false
  };
  var TTL = 20000;
  var OTHER_TYPES = ['Plaquettes de Frein', 'Maintenance Générale', 'Pneumatiques', 'Filtres', 'Batterie'];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString('fr-FR'); }
  function fc() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG) || window.FLEET_CONFIG || {}; }
  function appRef() { return (typeof app !== 'undefined' && app) || window.app || null; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); else console.log(m); }
  function base() { var c = fc(); return (c.API && c.API.baseUrl) || ''; }
  function code() {
    return localStorage.getItem('fleetAccessCode') || (window.ui && ui.currentCode) || fc().accessCode || 'Douroub_2025_Admin_Secure';
  }
  async function api(path, method, body) {
    var h = { 'Content-Type': 'application/json' };
    var c = code(); if (c) h['x-access-code'] = c;
    var r = await fetch(base() + path, { method: method || 'GET', headers: h, body: body ? JSON.stringify(body) : undefined });
    var j = null; try { j = await r.json(); } catch (_) { /* ignore */ }
    if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
    return j;
  }

  function idOf(x) { return String(x.id || x._id || ''); }
  function stOf(x) {
    var s = String(x.status || 'en_cours').toLowerCase();
    if (s === 'termine' || s === 'terminé' || s === 'done' || s === 'completed') return 'termine';
    if (s === 'annule' || s === 'annulé' || s === 'cancelled') return 'annule';
    return 'en_cours';
  }
  function isVid(x) { return /vidange/i.test(effType(x)); }
  function dateOf(x) { return new Date(x.date || x.createdAt || 0); }
  function fmtD(d) { d = new Date(d); return isNaN(d) ? '—' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  function fmtTime(d) { d = new Date(d); return isNaN(d) ? '' : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
  function age(x) {
    var end = stOf(x) === 'en_cours' ? new Date() : new Date(x.exitDate || x.date);
    var ms = end - dateOf(x); if (!(ms > 0)) return '—';
    var mins = Math.round(ms / 60000);
    if (mins < 60) return mins + ' min';
    var d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    return d > 0 ? (d + 'j ' + h + 'h') : (h + 'h ' + (m ? m + 'm' : ''));
  }
  function ageDays(x) { return (new Date() - dateOf(x)) / 86400000; }
  function trucks() {
    try {
      var a = appRef();
      var live = (a && typeof a.getAllTrucks === 'function') ? a.getAllTrucks() : [];
      if (live && live.length) return live;
      var cache = (window.ui && Array.isArray(ui.truckDbCache)) ? ui.truckDbCache : [];
      var seen = {}, calcFn = (typeof calculateVidangeStatus === 'function' && calculateVidangeStatus) || window.calculateVidangeStatus;
      return cache.filter(function (d) {
        var id = String((d && d.deviceId) || '');
        if (!id || id === 'undefined' || id === 'null' || seen[id]) return false;
        seen[id] = true; return true;
      }).map(function (d) {
        var odo = Math.round(parseFloat(d.odometer) || ((d.params && d.params.io192) ? (parseInt(d.params.io192, 10) || 0) / 1000 : 0) || 0);
        var cfg = truckCfg(d.deviceId);
        var ovr = ((fc().vidangeOverrides || fc().VIDANGE_OVERRIDES || {})[String(d.deviceId)]) || null;
        var vs = calcFn ? calcFn(odo, cfg, ovr && ovr.lastVidangeKm) : { alert: false, kmUntilNext: 25000, nextKm: 25000, alertKm: 500 };
        return { id: String(d.deviceId), name: cfg.alias || d.truckName || String(d.deviceId), odometer: odo, vidange: vs };
      });
    } catch (e) { return []; }
  }
  function truckById(id) { return trucks().find(function (k) { return String(k.id) === String(id); }); }
  function truckDbMeta(devId, tName) {
    var cache = (window.ui && ui.truckDbCache) || [];
    return cache.find(function (d) { return devId && String(d.deviceId) === String(devId); }) ||
      cache.find(function (d) { return tName && String(d.truckName) === String(tName) && d.immatriculation; }) || {};
  }

  function truckCfg(devId) {
    var fn = (typeof getTruckConfig === 'function' && getTruckConfig) || window.getTruckConfig;
    if (fn && devId) return fn(String(devId));
    return fc().DEFAULT_TRUCK_CONFIG || {};
  }
  function rotKm(devId) {
    return Number(truckCfg(devId).vidangeRotationKm) || 25000;
  }
  function closestPackKm(km, devId) {
    var odo = Math.round(Number(km) || 0), cfg = truckCfg(devId);
    var start = cfg.vidangeStartKm != null ? parseInt(cfg.vidangeStartKm, 10) : 5000;
    var rot = cfg.vidangeRotationKm != null ? parseInt(cfg.vidangeRotationKm, 10) : 25000;
    if (!Number.isFinite(start) || start < 0) start = 5000;
    if (!Number.isFinite(rot) || rot <= 0) rot = 25000;
    if (odo <= 0 || odo <= start) return start > 0 ? start : rot;
    return start + Math.max(0, Math.round((odo - start) / rot)) * rot;
  }
  function effType(x) {
    var raw = String((x && x.type) || '').trim();
    if (/vidange/i.test(raw)) return 'Vidange';
    if (/plaquette|frein/i.test(raw)) return 'Plaquettes de Frein';
    if (x && x.isAuto && !x.verified && (!raw || /^maintenance(\s*g[eé]n[eé]rale)?$/i.test(raw))) return 'Plaquettes de Frein';
    return raw || 'Plaquettes de Frein';
  }
  function isPending(x) {
    var s = stOf(x);
    if (s === 'annule') return false;
    if (s === 'en_cours') return true;
    if (x.isAuto && !x.verified) return S.pAll || ageDays(x) <= 30;
    return false;
  }
  function canDownloadDa(x) {
    if (!x) return false;
    var s = stOf(x);
    if (s === 'annule') return false;
    if (isPending(x)) return false;
    return true;
  }
  function root() { return $('vidangeSectionContainer'); }

  // ───────────────────────── ADAPTIVE THEME CSS ─────────────────────────
  function css() {
    var old = $('mhCss'); if (old) old.remove();
    var st = document.createElement('style'); st.id = 'mhCss';
    st.textContent = [
      '#vidangeSection .controls-section>h2{display:none}',
      '#vidangeSection .controls-section{background:transparent;border:none;box-shadow:none;padding:0}',
      '.mh,.mh-ov{--c-bg:#141d2e;--c-surf:#0d1422;--c-head:#1a253a;--c-b:rgba(255,255,255,.13);--c-t:#f1f5f9;--c-m:#94a3b8;--c-hov:rgba(56,189,248,.06);--c-sel:rgba(14,165,233,.15);color:var(--c-t)}',
      ':root[data-theme="light"] .mh,:root[data-theme="light"] .mh-ov{--c-bg:#ffffff;--c-surf:#f8fafc;--c-head:#f1f5f9;--c-b:#cbd5e1;--c-t:#0f172a;--c-m:#475569;--c-hov:#f8fafc;--c-sel:#e0f2fe}',
      '.mh-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px;margin-bottom:14px}',
      '.mh-kpi{background:var(--c-bg);border:1px solid var(--c-b);border-radius:13px;padding:12px 15px;cursor:pointer;transition:.15s;position:relative;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.06)}',
      '.mh-kpi:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--k,#64748b)}',
      '.mh-kpi:hover{transform:translateY(-2px)}',
      '.mh-kpi b{display:block;font-size:23px;font-weight:800;line-height:1.15;color:var(--k,#64748b)}',
      '.mh-kpi span{font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:var(--c-m);font-weight:700}',
      '.mh-banner{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding:15px 18px;border-radius:14px;margin-bottom:14px;color:#fff;box-shadow:0 8px 24px rgba(15,23,42,.22)}',
      '.mh-banner.blue{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 58%,#1d4ed8 100%);border:1px solid rgba(59,130,246,.4)}',
      '.mh-banner.grenat{background:linear-gradient(135deg,#4c0519 0%,#881337 55%,#1e3a8a 100%);border:1px solid rgba(244,63,94,.4)}',
      '.mh-banner h3{margin:0;font-size:17px;font-weight:900;color:#fff;display:flex;align-items:center;gap:9px}',
      '.mh-banner p{margin:3px 0 0;font-size:12px;color:rgba(255,255,255,.82)}',
      '.mh-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px;border-bottom:1px solid var(--c-b);padding-bottom:11px;align-items:center}',
      '.mh-tab{padding:8px 16px;border-radius:999px;border:1.5px solid var(--c-b);background:var(--c-bg);color:var(--c-m);font-weight:800;font-size:12px;cursor:pointer;font-family:inherit;transition:.15s}',
      '.mh-tab:hover{border-color:#1e3a8a;color:var(--c-t)}',
      '.mh-tab.on{background:linear-gradient(135deg,#1e3a8a,#1d4ed8);border-color:#1d4ed8;color:#fff;box-shadow:0 4px 12px rgba(30,58,138,.35)}',
      '.mh-tab.grenat.on{background:linear-gradient(135deg,#881337,#be123c);border-color:#be123c;color:#fff;box-shadow:0 4px 12px rgba(136,19,55,.35)}',
      '.mh-tab i{margin-right:6px}',
      '.mh-tab em{font-style:normal;background:rgba(15,23,42,.22);color:inherit;border-radius:9px;padding:1px 7px;margin-left:6px;font-size:10px;font-weight:800}',
      '.mh-tab em.hot{background:#ef4444;color:#fff}',
      '.mh-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}',
      '.mh input,.mh select,.mh textarea{padding:8px 11px;border-radius:9px;border:1px solid var(--c-b);background:var(--c-bg);color:var(--c-t);font-size:12px;font-family:inherit;outline:none}',
      '.mh input:focus,.mh select:focus{border-color:#0284c7}',
      '.mh-pill{padding:6px 12px;border-radius:999px;border:1px solid var(--c-b);background:var(--c-bg);color:var(--c-m);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;transition:.12s}',
      '.mh-pill.on{background:#0284c7;border-color:#0284c7;color:#fff}',
      '.mh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}',
      '.mh-card{background:var(--c-bg);border:1px solid var(--c-b);border-left:4px solid var(--mhc,#64748b);border-radius:13px;padding:14px;display:flex;flex-direction:column;gap:8px;box-shadow:0 1px 4px rgba(0,0,0,.05)}',
      '.mh-card h4{margin:0;font-size:15px;font-weight:800;color:var(--c-t)}',
      '.mh-link{cursor:pointer;color:#0284c7;font-weight:800;text-decoration:none}.mh-link:hover{text-decoration:underline}',
      ':root:not([data-theme="light"]) .mh-link{color:#38bdf8}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureExtraCss() {
    if ($('mhCss2')) return;
    var st = document.createElement('style'); st.id = 'mhCss2';
    st.textContent = [
      '.mh-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}',
      '.mh-sub{font-size:11px;color:var(--c-m)}',
      '.mh-badge{font-size:10px;font-weight:800;padding:3px 9px;border-radius:999px;color:#fff;background:var(--mhc,#64748b);white-space:nowrap}',
      '.mh-tag{font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;background:var(--c-head);color:var(--c-m);white-space:nowrap;border:1px solid var(--c-b)}',
      '.mh-bar2{height:7px;border-radius:5px;background:rgba(148,163,184,.25);overflow:hidden}',
      '.mh-bar2>div{height:100%;background:var(--mhc,#64748b);border-radius:5px}',
      '.mh-acts{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.mh-btn{padding:6px 11px;border-radius:8px;border:1px solid var(--c-b);background:var(--c-bg);color:var(--c-t);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:.12s}',
      '.mh-btn:hover{border-color:#0284c7}',
      '.mh-btn.ok{background:#059669;border-color:#059669;color:#fff}',
      '.mh-btn.da{background:#1e3a8a;border-color:#1e3a8a;color:#fff}',
      '.mh-btn.da:hover{background:#1d4ed8;border-color:#1d4ed8}',
      '.mh-btn.warn{background:linear-gradient(135deg,#881337,#be123c);border-color:#be123c;color:#fff}',
      '.mh-btn.warn:hover{filter:brightness(1.1)}',
      '.mh-btn.bad{background:rgba(220,38,38,.12);color:#dc2626;border-color:rgba(220,38,38,.45)}',
      '.mh-btn.bad:hover{background:#dc2626;color:#fff}',
      '.mh-btn.grow{flex:1;justify-content:center}',
      '.mh-btn[disabled]{opacity:.5;cursor:wait}',
      '.mh-empty{text-align:center;padding:44px 16px;color:var(--c-m);grid-column:1/-1}',
      '.mh-empty i{font-size:34px;opacity:.4;display:block;margin-bottom:10px}',
      '.mh-panel{background:var(--c-bg);border:1px solid var(--c-b);border-radius:14px;padding:14px;margin-bottom:14px}',
      '.mh-panel h5{margin:0 0 10px;font-size:12px;text-transform:uppercase;letter-spacing:.6px;color:var(--c-m)}',
      '.mh-insight{display:flex;gap:10px;align-items:flex-start;padding:11px 14px;border-radius:11px;background:rgba(14,165,233,.1);border:1px solid rgba(14,165,233,.3);font-size:12px;margin-bottom:14px;color:var(--c-t)}',
      '.mh-insight.warn{background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.35)}',
      '.mh-insight.bad{background:rgba(239,68,68,.1);border-color:rgba(239,68,68,.35)}',
      '.mh-insight.good{background:rgba(16,185,129,.1);border-color:rgba(16,185,129,.35)}',
      '.mh-fbox{background:var(--c-bg);border:1px solid var(--c-b);border-radius:14px;padding:14px;margin-bottom:12px;display:flex;flex-direction:column;gap:10px;box-shadow:0 1px 4px rgba(0,0,0,.05)}',
      '.mh-fgrid{display:grid;grid-template-columns:minmax(220px,2fr) repeat(3,minmax(160px,1fr));gap:8px;align-items:center}',
      '@media(max-width:920px){.mh-fgrid{grid-template-columns:1fr 1fr}}',
      '@media(max-width:560px){.mh-fgrid{grid-template-columns:1fr}}',
      '.mh-fgrid input,.mh-fgrid select{width:100%!important;box-sizing:border-box;height:36px}',
      '.mh-drow{display:flex;gap:7px;flex-wrap:wrap;align-items:center}',
      '.mh-dwrap{display:inline-flex;align-items:center;border:1px solid var(--c-b);border-radius:9px;background:var(--c-bg);overflow:hidden;height:34px;box-sizing:border-box;position:relative}',
      '.mh-dwrap:focus-within{border-color:#0284c7}',
      '.mh-dtxt{width:104px!important;border:none!important;background:transparent!important;padding:4px 6px 4px 9px!important;height:32px!important;font-size:12px!important;color:var(--c-t)!important;font-variant-numeric:tabular-nums}',
      '.mh-dpick{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}',
      '.mh-dcal{border:none;background:transparent;color:var(--c-m);cursor:pointer;padding:0 8px 0 3px;height:32px;display:inline-flex;align-items:center;font-size:12px}',
      '.mh-dcal:hover{color:#0284c7}',
      '.mh-pill,.mh-btn{width:auto!important}',
      '.mh-bulk{position:sticky;top:8px;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 16px;border-radius:12px;background:linear-gradient(135deg,#0f172a,#1e293b);border:1.5px solid #0284c7;color:#fff;margin-bottom:12px;box-shadow:0 8px 24px rgba(2,132,199,.25)}',
      '.mh-twrap{background:var(--c-bg);border:1px solid var(--c-b);border-radius:14px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.05)}',
      '.mh-tbl{width:100%;border-collapse:collapse;font-size:12px}',
      '.mh-tbl th{background:var(--c-head);color:var(--c-m);font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;padding:11px 12px;text-align:left;border-bottom:1px solid var(--c-b);white-space:nowrap}',
      '.mh-tbl td{padding:11px 12px;border-bottom:1px solid var(--c-b);vertical-align:middle;color:var(--c-t)}',
      '.mh-tbl tbody tr:hover{background:var(--c-hov)}',
      '.mh-tbl tbody tr.sel{background:var(--c-sel)}',
      '.mh-chk{width:17px!important;height:17px!important;accent-color:#0284c7;cursor:pointer}',
      '.mh-ov{position:fixed;inset:0;background:rgba(15,23,42,.72);backdrop-filter:blur(4px);z-index:100050;display:flex;align-items:center;justify-content:center;padding:16px}',
      '.mh-dlg{background:var(--c-bg);color:var(--c-t);border:1px solid var(--c-b);border-radius:16px;width:100%;max-width:500px;padding:22px;max-height:92vh;overflow:auto;box-shadow:0 24px 60px rgba(0,0,0,.45)}',
      '.mh-dlg h3{margin:0 0 4px;font-size:17px}',
      '.mh-dlg label{display:block;font-size:11px;font-weight:700;color:var(--c-m);margin:10px 0 4px}',
      '.mh-dlg input,.mh-dlg select,.mh-dlg textarea{width:100%!important;box-sizing:border-box;padding:8px 11px;border-radius:9px;border:1px solid var(--c-b);background:var(--c-surf);color:var(--c-t);font-size:12.5px;font-family:inherit}',
      '.mh-note{font-size:11px;padding:10px 12px;border-radius:9px;background:rgba(2,132,199,.1);border:1px solid rgba(2,132,199,.3);margin-top:12px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  // ───────────────────────── DATA ─────────────────────────
  async function load(force) {
    if (S.loading) return;
    if (!force && S.loadedAt && Date.now() - S.loadedAt < TTL) return;
    S.loading = true;
    try {
      if (window.ui && (!ui.truckDbCache || !ui.truckDbCache.length) && ui.loadTruckDbCache) {
        await ui.loadTruckDbCache();
      }
      var j = await api('/api/maintenance?limit=10000');
      S.logs = Array.isArray(j) ? j : (j.data || []);
      if (window.ui) window.ui.allMaintenanceLogs = S.logs;
      S.loadedAt = Date.now(); S.error = '';
    } catch (e) { S.error = e.message; }
    S.loading = false;
    if ($('mhMainRoot') && isFilterFocused()) {
      updateHeaderCounts();
      if (S.view === 'history') refreshJournalBody();
    } else {
      render();
    }
  }

  async function syncAfterChange() {
    var u = window.ui;
    try { if (u && u.loadSettingsFromCloud) await u.loadSettingsFromCloud(); } catch (_) {}
    try { var a = appRef(); if (a && a.forceRecalculateVidanges) a.forceRecalculateVidanges(); } catch (_) {}
    try { if (window.VidangeCenter && VidangeCenter.refresh) VidangeCenter.refresh(); } catch (_) {}
    try { if (u && u.loadActiveMaintenanceOrders) await u.loadActiveMaintenanceOrders(); } catch (_) {}
    try { if (u && u.renderStats) u.renderStats(); } catch (_) {}
    S.loadedAt = 0; S.loading = false;
    await load(true);
  }

  function truckStats(devId) {
    var ents = S.logs.filter(function (x) {
      return String(x.deviceId) === String(devId) && isVid(x) && stOf(x) !== 'annule' && Number(x.odometer) > 0;
    }).sort(function (a, b) { return dateOf(a) - dateOf(b); });
    var pts = ents.map(function (x) { return { km: Number(x.odometer), date: dateOf(x), cost: Number(x.cost) || 0, id: idOf(x) }; });
    var intervals = [], dupes = 0;
    for (var i = 1; i < pts.length; i++) {
      var dk = pts[i].km - pts[i - 1].km;
      var dd = Math.max(1, Math.round((pts[i].date - pts[i - 1].date) / 86400000));
      if (dk < 1000) { dupes++; continue; }
      intervals.push({ km: dk, days: dd, from: pts[i - 1], to: pts[i] });
    }
    var sum = function (arr, k) { return arr.reduce(function (s, v) { return s + v[k]; }, 0); };
    var last = pts.length ? pts[pts.length - 1] : null;
    return {
      points: pts, intervals: intervals, dupes: dupes, count: ents.length,
      avgKm: intervals.length ? Math.round(sum(intervals, 'km') / intervals.length) : 0,
      avgDays: intervals.length ? Math.round(sum(intervals, 'days') / intervals.length) : 0,
      lastKm: last ? last.km : 0, lastDate: last ? last.date : null,
      cost: ents.reduce(function (s, x) { return s + (Number(x.cost) || 0); }, 0)
    };
  }

  function counts() {
    var c = { pending: 0, readyDa: 0, urgent: 0, soon: 0, nohist: 0 };
    S.logs.forEach(function (x) {
      if (isPending(x)) c.pending++;
      if (canDownloadDa(x)) c.readyDa++;
    });
    trucks().forEach(function (k) {
      if (!k.vidange) return;
      var v = k.vidange, kmU = Number(v.kmUntilNext);
      if (v.alert) c.urgent++; else if (kmU < (Number(v.alertKm) || 500) + 3000) c.soon++;
      if (!v.lastKm) c.nohist++;
    });
    return c;
  }

  function isFilterFocused() {
    var ae = document.activeElement;
    if (!ae) return false;
    var el = root();
    if (!el || (typeof el.contains === 'function' && !el.contains(ae))) return false;
    return /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName || '');
  }

  function updateHeaderCounts() {
    var c = counts();
    if ($('mhKpiUrgent')) $('mhKpiUrgent').textContent = c.urgent;
    if ($('mhKpiSoon')) $('mhKpiSoon').textContent = c.soon;
    if ($('mhKpiPending')) $('mhKpiPending').textContent = c.pending;
    if ($('mhKpiReady')) $('mhKpiReady').textContent = c.readyDa;
    var tp = $('mhTabEm_pending');
    if (tp) { tp.textContent = c.pending || ''; tp.style.display = c.pending ? '' : 'none'; tp.className = c.pending > 0 ? 'hot' : ''; }
    var th = $('mhTabEm_history');
    if (th) { th.textContent = c.readyDa || ''; th.style.display = c.readyDa ? '' : 'none'; }
  }

  function syncNavHighlight() {
    var vidSec = $('vidangeSection');
    if (!vidSec || !vidSec.classList.contains('active')) return;
    var mBtn = document.querySelector('[data-tab="vidangeSection"]');
    var hBtn = document.querySelector('[data-tab="maintenanceHistory"]');
    if (S.view === 'history') {
      if (mBtn) mBtn.classList.remove('active');
      if (hBtn) hBtn.classList.add('active');
    } else {
      if (hBtn) hBtn.classList.remove('active');
      if (mBtn) mBtn.classList.add('active');
    }
  }

  function render() {
    var el = root(); if (!el) return;
    css(); ensureExtraCss();
    syncNavHighlight();
    var c = counts();
    var kp = function (id, v, l, color, view, extra) {
      return '<div class="mh-kpi" style="--k:' + color + '" onclick="MaintenanceHub.go(\'' + view + '\'' + (extra ? ',\'' + extra + '\'' : '') + ')"><b id="' + id + '">' + v + '</b><span>' + l + '</span></div>';
    };
    var tab = function (v, ic, l, n, hot, extraCls) {
      return '<button class="mh-tab' + (extraCls ? ' ' + extraCls : '') + (S.view === v ? ' on' : '') + '" onclick="MaintenanceHub.go(\'' + v + '\')"><i class="fa-solid ' + ic + '"></i>' + l +
        '<em id="mhTabEm_' + v + '"' + (hot ? ' class="hot"' : '') + (n ? '' : ' style="display:none"') + '>' + (n || '') + '</em></button>';
    };
    var isHist = S.view === 'history';
    var bannerHtml = isHist
      ? '<div class="mh-banner grenat">' +
          '<div><h3><i class="fa-solid fa-clock-rotate-left"></i> Historique Complet — Maintenance &amp; Interventions</h3>' +
          '<p>Consultez toutes les opérations passées, filtrez par camion, atelier ou date et exportez vos fiches.</p></div>' +
          '<div class="mh-acts">' +
            '<button class="mh-btn" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;border-color:transparent" onclick="if(window.FleetAIChat)FleetAIChat.openWithPrompt(\'Fais un résumé complet des maintenances, anomalies récurrentes et interventions en attente.\')"><i class="fa-solid fa-robot"></i> Aide IA</button>' +
            '<button class="mh-btn" style="background:#dc2626;color:#fff;border-color:#dc2626" onclick="MaintenanceHub.newVidange()"><i class="fa-solid fa-plus"></i> Ajouter Opération</button>' +
            '<button class="mh-btn" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.3)" onclick="MaintenanceHub.refresh()" title="Actualiser"><i class="fa-solid fa-rotate' + (S.loading ? ' fa-spin' : '') + '"></i></button>' +
          '</div>' +
        '</div>'
      : '<div class="mh-banner blue">' +
          '<div><h3><i class="fa-solid fa-screwdriver-wrench"></i> Maintenance — Validations, Suivi Récurrent &amp; Pièces IA</h3>' +
          '<p>Validez les entrées atelier GPS, gérez vos propres règles récurrentes (pneus, freins, graissage…) et consultez l\'historique. Pour les vidanges, utilisez l\'onglet dédié <b>Vidanges</b>.</p></div>' +
          '<div class="mh-acts">' +
            '<button class="mh-btn" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;border-color:transparent" onclick="if(window.FleetAIChat)FleetAIChat.openWithPrompt(\'Analyse l\\\'état maintenance de la flotte : entrées à valider, règles récurrentes et anomalies.\')"><i class="fa-solid fa-robot"></i> Aide IA</button>' +
            '<button class="mh-btn" style="background:#9f1239;color:#fff;border-color:#be123c" onclick="MaintenanceHub.newVidange()"><i class="fa-solid fa-plus"></i> Nouvelle Intervention</button>' +
            '<button class="mh-btn" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.3)" onclick="MaintenanceHub.refresh()" title="Actualiser"><i class="fa-solid fa-rotate' + (S.loading ? ' fa-spin' : '') + '"></i></button>' +
          '</div>' +
        '</div>';

    var h = '<div id="mhMainRoot" class="mh">' + bannerHtml + '<div class="mh-kpis">' +
      kp('mhKpiPending', c.pending, 'Entrées à valider', c.pending ? '#dc2626' : '#059669', 'pending') +
      kp('mhKpiReady', c.readyDa, 'Interventions validées', '#881337', 'history') +
      '<div class="mh-kpi" style="--k:#2563eb" onclick="MaintenanceHub.go(\'recurring\')"><b>🔁</b><span>Suivi Récurrent</span></div>' +
      '<div class="mh-kpi" style="--k:#7c3aed" onclick="MaintenanceHub.go(\'ai_parts\')"><b>🧠</b><span>Pièces &amp; Modales IA</span></div>' +
      '</div><div class="mh-tabs">' +
      tab('pending', 'fa-inbox', 'À valider', c.pending, c.pending > 0) +
      tab('history', 'fa-clock-rotate-left', 'Historique Interventions', c.readyDa, false, 'grenat') +
      tab('recurring', 'fa-repeat', 'Suivi Récurrent', 0, false) +
      tab('ai_parts', 'fa-brain', 'Pièces IA', 0, false) +
      tab('truck', 'fa-truck', 'Fiche Camion') +
      '</div>';
    if (S.error) h += '<div class="mh-insight bad">Erreur de chargement : ' + esc(S.error) + '</div>';
    if (S.view === 'todo') h += viewTodo();
    else if (S.view === 'pending') h += viewPending();
    else if (S.view === 'recurring') h += '<div id="recurringRulesMount" style="margin-top:6px"></div>';
    else if (S.view === 'ai_parts') h += '<div id="dynMaintMount" style="margin-top:6px"></div>';
    else if (S.view === 'truck') h += viewTruck();
    else h += viewHistory();
    h += '</div>';
    el.innerHTML = h;
    if (S.view === 'recurring' && window.RecurringRulesUI && RecurringRulesUI.mount) {
      RecurringRulesUI.mount();
    }
    if (S.view === 'ai_parts' && window.DynamicMaintenanceUI && DynamicMaintenanceUI.mount) {
      DynamicMaintenanceUI.mount();
    }
  }

  function activeVidangeFor(devId) {
    return S.logs.find(function (x) { return stOf(x) === 'en_cours' && isVid(x) && String(x.deviceId) === String(devId); });
  }
  function cls(t) {
    var v = t.vidange, k = Number(v.kmUntilNext);
    if (v.alert) return 'urgent';
    if (k < (Number(v.alertKm) || 500) + 3000) return 'soon';
    return 'ok';
  }

  // ───────────────────────── VIEW 1 : FLOTTE ─────────────────────────
  function viewTodo() {
    var list = trucks().filter(function (t) { return t.vidange; });
    var q = S.search.toLowerCase();
    if (q) list = list.filter(function (t) { return String(t.name || '').toLowerCase().indexOf(q) >= 0; });
    var all = list.length;
    if (S.todoFilter === 'nohist') list = list.filter(function (t) { return !t.vidange.lastKm; });
    else if (S.todoFilter !== 'all') list = list.filter(function (t) { return cls(t) === S.todoFilter; });
    list.sort(function (a, b) { return Number(a.vidange.kmUntilNext) - Number(b.vidange.kmUntilNext); });
    var pill = function (v, l) { return '<button class="mh-pill' + (S.todoFilter === v ? ' on' : '') + '" onclick="MaintenanceHub.setTodo(\'' + v + '\')">' + l + '</button>'; };
    var h = '<div class="mh-bar">' + pill('all', 'Tous (' + all + ')') + pill('urgent', '🔴 Urgent') + pill('soon', '🟡 Bientôt') + pill('ok', '✅ OK') + pill('nohist', '❔ Sans historique') +
      '<span style="flex:1"></span><input id="mhSearch" placeholder="Rechercher un camion…" value="' + esc(S.search) + '" oninput="MaintenanceHub.setSearch(this.value)"></div>';
    if (!list.length) return h + '<div class="mh-grid"><div class="mh-empty"><i class="fa-solid fa-circle-check"></i>Aucun camion dans cette catégorie</div></div>';
    h += '<div class="mh-grid">' + list.map(function (t) {
      var v = t.vidange, k = Number(v.kmUntilNext), c = cls(t);
      var color = c === 'urgent' ? '#ef4444' : c === 'soon' ? '#f59e0b' : '#16a34a';
      var label = c === 'urgent' ? (k < 0 ? 'EN RETARD' : 'URGENT') : c === 'soon' ? 'BIENTÔT' : 'OK';
      var rk = Number(v.rotKm) || rotKm(t.id);
      var pct = Math.max(0, Math.min(100, Math.round((1 - k / rk) * 100)));
      var act = activeVidangeFor(t.id), st = truckStats(t.id);
      var btn = act
        ? '<button class="mh-btn ok grow" onclick="MaintenanceHub.closeDlg(\'' + esc(idOf(act)) + '\')"><i class="fa-solid fa-check"></i> Terminer vidange en cours</button>'
        : (c !== 'ok' ? '<button class="mh-btn warn grow" onclick="MaintenanceHub.newVidange(\'' + esc(t.id) + '\',\'Vidange\')"><i class="fa-solid fa-oil-can"></i> Déclarer la vidange</button>' : '');
      return '<div class="mh-card" style="--mhc:' + color + '">' +
        '<div class="mh-row"><h4><span class="mh-link" onclick="MaintenanceHub.openTruck(\'' + esc(t.id) + '\')">' + esc(t.name) + '</span></h4><span class="mh-badge">' + (act ? 'EN COURS' : label) + '</span></div>' +
        '<div class="mh-bar2"><div style="width:' + pct + '%"></div></div>' +
        '<div class="mh-row"><span class="mh-sub">' + (k < 0 ? '<b style="color:' + color + '">Retard ' + num(Math.abs(k)) + ' km</b>' : 'Reste <b>' + num(k) + ' km</b>') + '</span>' +
        '<span class="mh-sub">Prochaine : <b>' + esc(v.nextKm) + ' km</b></span></div>' +
        '<div class="mh-row"><span class="mh-sub">Actuel : ' + num(t.odometer) + ' km</span>' +
        '<span class="mh-sub">Dernière : ' + (v.lastKm ? num(v.lastKm) + ' km' : '<i>non enregistrée</i>') + '</span></div>' +
        '<div class="mh-row"><span class="mh-sub">' + st.count + ' vidange(s)' + (st.avgKm ? ' · moy. ' + num(st.avgKm) + ' km' : '') + '</span>' +
        '<span class="mh-link" style="font-size:11px" onclick="MaintenanceHub.openTruck(\'' + esc(t.id) + '\')">Fiche →</span></div>' +
        (btn ? '<div class="mh-acts">' + btn + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    return h;
  }

  // ───────────────────────── VIEW 2 : À VALIDER (NO DA DOWNLOAD HERE) ─────────────────────────
  function viewPending() {
    var list = S.logs.filter(isPending).sort(function (a, b) { return dateOf(b) - dateOf(a); });
    var hidden = S.pAll ? 0 : S.logs.filter(function (x) { return stOf(x) !== 'annule' && x.isAuto && !x.verified && stOf(x) !== 'en_cours' && ageDays(x) > 30; }).length;
    var h = '<div class="mh-insight warn"><i class="fa-solid fa-shield-halved" style="margin-top:2px"></i><div>' +
      '<b>Validation préalable obligatoire.</b> Vérifiez ou rectifiez la prestation ici avant toute édition de document. ' +
      'Une fois validée, la Demande de Service (<b>.docx</b>) se télécharge depuis l\'onglet <b>Journal &amp; DA (.docx)</b>.</div></div>';
    h += '<div class="mh-bar"><span class="mh-sub"><b>' + list.length + '</b> intervention(s) à traiter</span><span style="flex:1"></span>' +
      '<label class="mh-sub" style="cursor:pointer"><input type="checkbox" ' + (S.pAll ? 'checked' : '') + ' onchange="MaintenanceHub.togglePAll(this.checked)"> Inclure &gt; 30 jours' + (hidden ? ' (' + hidden + ')' : '') + '</label></div>';
    if (!list.length) return h + '<div class="mh-grid"><div class="mh-empty"><i class="fa-solid fa-inbox"></i>Aucune intervention en attente — ouvrez <b>Journal &amp; DA (.docx)</b> pour télécharger vos demandes.</div></div>';
    h += '<div class="mh-grid">' + list.map(function (x) {
      var id = esc(idOf(x)), open = stOf(x) === 'en_cours';
      var eType = effType(x), vid = /vidange/i.test(eType), noKm = !(Number(x.odometer) > 0);
      var color = vid ? '#f59e0b' : '#0284c7';
      var t = truckById(x.deviceId), meta = truckDbMeta(x.deviceId, x.truckName);
      var packTag = vid && !noKm ? ' · Pack ' + num(closestPackKm(x.odometer, x.deviceId)) + ' km' : '';
      var acts = '';
      if (x.isAuto && !x.verified) {
        acts += (!vid || !noKm)
          ? '<button class="mh-btn ok grow" onclick="MaintenanceHub.quickValidate(\'' + id + '\')"><i class="fa-solid fa-check"></i> Valider (' + esc(eType) + ')</button>'
          : '<button class="mh-btn warn grow" onclick="MaintenanceHub.qualify(\'' + id + '\',\'Vidange\')"><i class="fa-solid fa-check"></i> Saisir km &amp; Valider</button>';
        acts += '<button class="mh-btn" onclick="MaintenanceHub.qualify(\'' + id + '\')"><i class="fa-solid fa-pen"></i> Rectifier</button>' +
          '<button class="mh-btn bad" onclick="MaintenanceHub.cancel(\'' + id + '\')" title="Ignorer faux positif"><i class="fa-solid fa-ban"></i></button>';
      } else {
        acts += '<button class="mh-btn ok grow" onclick="MaintenanceHub.closeDlg(\'' + id + '\')"><i class="fa-solid fa-check"></i> Terminer</button>' +
          '<button class="mh-btn" onclick="MaintenanceHub.qualify(\'' + id + '\')"><i class="fa-solid fa-pen"></i> Rectifier</button>' +
          '<button class="mh-btn bad" onclick="MaintenanceHub.cancel(\'' + id + '\')"><i class="fa-solid fa-ban"></i></button>';
      }
      return '<div class="mh-card" style="--mhc:' + color + '">' +
        '<div class="mh-row"><h4><span class="mh-link" onclick="MaintenanceHub.openTruck(\'' + esc(x.deviceId) + '\')">' + esc(x.truckName || x.deviceId) + '</span> ' +
        (meta.immatriculation ? '<span class="mh-tag">' + esc(meta.immatriculation) + '</span>' : '') + '</h4>' +
        '<span class="mh-badge">' + (open && !x.isAuto ? 'EN COURS' : 'À VALIDER') + '</span></div>' +
        '<div class="mh-row"><span><i class="fa-solid ' + (vid ? 'fa-oil-can' : 'fa-wrench') + '" style="color:' + color + '"></i> <b>' + esc(eType) + '</b><span class="mh-sub">' + esc(packTag) + '</span></span>' +
        '<span class="mh-sub">' + fmtD(x.date) + (open ? ' · ' + age(x) : '') + '</span></div>' +
        '<div class="mh-sub">' + (x.location ? '<i class="fa-solid fa-location-dot"></i> ' + esc(x.location) + ' · ' : '') +
        (noKm ? '<b style="color:#ef4444">km manquant</b>' : num(x.odometer) + ' km') +
        (t ? ' · actuel ' + num(t.odometer) + ' km' : '') + '</div>' +
        '<div class="mh-acts">' + acts + '</div></div>';
    }).join('') + '</div>';
    return h;
  }

  // ───────────────────────── VIEW 3 : FICHE CAMION ─────────────────────────
  function chartSvg(st, devId) {
    var iv = st.intervals.slice(-12);
    if (!iv.length) return '<div class="mh-sub" style="padding:14px 0">Pas encore assez de vidanges enregistrées pour tracer les intervalles (minimum 2).</div>';
    var target = rotKm(devId), W = 560, H = 150, pad = 26;
    var max = Math.max(target * 1.25, Math.max.apply(null, iv.map(function (i) { return i.km; })) * 1.1);
    var bw = Math.min(46, (W - pad * 2) / iv.length - 8);
    var y = function (v) { return H - pad - (v / max) * (H - pad * 1.6); };
    var bars = iv.map(function (i, n) {
      var x = pad + n * ((W - pad * 2) / iv.length) + 4;
      var ratio = i.km / target;
      var col = ratio > 1.1 ? '#ef4444' : ratio < 0.6 ? '#8b5cf6' : '#16a34a';
      return '<rect x="' + x + '" y="' + y(i.km) + '" width="' + bw + '" height="' + (H - pad - y(i.km)) + '" rx="4" fill="' + col + '"><title>' + fmtD(i.to.date) + ' · ' + num(i.km) + ' km en ' + i.days + ' j</title></rect>' +
        '<text x="' + (x + bw / 2) + '" y="' + (y(i.km) - 4) + '" font-size="9" text-anchor="middle" fill="#64748b">' + Math.round(i.km / 1000) + 'k</text>' +
        '<text x="' + (x + bw / 2) + '" y="' + (H - 10) + '" font-size="8" text-anchor="middle" fill="#64748b">' + fmtD(i.to.date).slice(0, 5) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-height:190px">' +
      '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y(target) + '" y2="' + y(target) + '" stroke="#f59e0b" stroke-dasharray="5 4"/>' +
      '<text x="' + (W - pad) + '" y="' + (y(target) - 4) + '" font-size="9" text-anchor="end" fill="#d97706">cible ' + num(target) + ' km</text>' + bars + '</svg>';
  }

  function viewTruck() {
    var all = trucks().filter(function (t) { return t.vidange; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'fr', { numeric: true }); });
    var sel = '<div class="mh-bar"><select id="mhTruckSel" onchange="MaintenanceHub.openTruck(this.value)" style="min-width:250px"><option value="">— Choisir un camion —</option>' +
      all.map(function (t) { return '<option value="' + esc(t.id) + '"' + (String(t.id) === String(S.truck) ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></div>';
    var t = S.truck && truckById(S.truck);
    if (!t) return sel + '<div class="mh-grid"><div class="mh-empty"><i class="fa-solid fa-truck"></i>Choisissez un camion pour consulter sa fiche complète.</div></div>';
    var v = t.vidange || {}, k = Number(v.kmUntilNext), c = cls(t), st = truckStats(t.id), rk = Number(v.rotKm) || rotKm(t.id);
    var color = c === 'urgent' ? '#ef4444' : c === 'soon' ? '#f59e0b' : '#16a34a';
    var db = truckDbMeta(t.id, t.name);
    var kpi = function (val, lbl, col) { return '<div class="mh-kpi" style="--k:' + (col || '#64748b') + ';cursor:default"><b style="font-size:18px">' + val + '</b><span>' + lbl + '</span></div>'; };
    var since = st.lastKm ? Math.max(0, Number(t.odometer) - st.lastKm) : 0;
    var h = sel + '<div class="mh-panel" style="border-left:4px solid ' + color + '"><div class="mh-row"><div><div style="font-size:19px;font-weight:800">' + esc(t.name) + '</div>' +
      '<div class="mh-sub">' + (db.immatriculation ? 'IMM : <b>' + esc(db.immatriculation) + '</b> · ' : '') + (db.chassisNumber ? 'Châssis : <b>' + esc(db.chassisNumber) + '</b> · ' : '') + (db.driverName ? esc(db.driverName) : '') + '</div></div>' +
      '<div class="mh-acts"><button class="mh-btn warn" onclick="MaintenanceHub.newVidange(\'' + esc(t.id) + '\',\'Vidange\')"><i class="fa-solid fa-oil-can"></i> + Vidange</button>' +
      '<button class="mh-btn" onclick="MaintenanceHub.newVidange(\'' + esc(t.id) + '\',\'Plaquettes de Frein\')"><i class="fa-solid fa-plus"></i> + Plaquettes</button>' +
      '<button class="mh-btn" onclick="MaintenanceHub.openJournalForTruck(\'' + esc(t.name) + '\')"><i class="fa-solid fa-file-word"></i> Voir dans Journal &amp; DA</button>' +
      '<button class="mh-btn" onclick="MaintenanceHub.pdf()"><i class="fa-solid fa-file-pdf"></i> PDF</button></div></div>' +
      '<div class="mh-bar2" style="margin:12px 0 4px;--mhc:' + color + '"><div style="width:' + Math.max(0, Math.min(100, Math.round((1 - k / rk) * 100))) + '%"></div></div>' +
      '<div class="mh-row"><span class="mh-sub">' + (k < 0 ? '<b style="color:' + color + '">En retard de ' + num(Math.abs(k)) + ' km</b>' : 'Reste ' + num(k) + ' km avant la prochaine') + '</span>' +
      '<span class="mh-sub">Prochaine : <b>' + esc(v.nextKm) + ' km</b></span></div></div>';
    h += '<div class="mh-kpis">' + kpi(num(t.odometer) + ' km', 'Compteur actuel', '#0284c7') +
      kpi(st.lastKm ? num(st.lastKm) + ' km' : '—', 'Dernière vidange' + (st.lastDate ? ' · ' + fmtD(st.lastDate) : ''), '#16a34a') +
      kpi(st.lastKm ? num(since) + ' km' : '—', 'Parcourus depuis', since > rk ? '#ef4444' : '#64748b') +
      kpi(st.avgKm ? num(st.avgKm) + ' km' : '—', 'Intervalle moyen' + (st.avgDays ? ' · ' + st.avgDays + ' j' : ''), '#8b5cf6') +
      kpi(st.count, 'Vidanges enregistrées', '#f59e0b') +
      kpi(st.cost ? num(st.cost) + ' DA' : '—', 'Coût cumulé', '#64748b') + '</div>';
    h += insight(st, k, rk);
    h += '<div class="mh-panel"><h5>Intervalles entre vidanges (km)</h5>' + chartSvg(st, t.id) + '</div>';
    h += truckTimelineHtml(t.id, st);
    return h;
  }

  function insight(st, k, rk) {
    var m = [], type = 'good';
    if (!st.lastKm) { m.push('Aucune vidange enregistrée : déclarez la dernière vidange connue pour caler le compteur.'); type = 'warn'; }
    if (k < 0) { m.push('Vidange en retard de <b>' + num(Math.abs(k)) + ' km</b>.'); type = 'bad'; }
    if (st.avgKm && st.avgKm > rk * 1.1) { m.push('Intervalle moyen <b>' + num(st.avgKm) + ' km</b> supérieur à la rotation cible (' + num(rk) + ' km).'); if (type !== 'bad') type = 'warn'; }
    else if (st.avgKm && st.avgKm < rk * 0.6) { m.push('Intervalle moyen <b>' + num(st.avgKm) + ' km</b> court : vérifiez d\'éventuels doublons.'); if (type === 'good') type = 'warn'; }
    else if (st.avgKm) m.push('Rythme conforme : intervalle moyen <b>' + num(st.avgKm) + ' km</b> (cible ' + num(rk) + ' km).');
    if (st.dupes) m.push(st.dupes + ' doublon(s) probable(s) (&lt; 1 000 km) ignoré(s) dans la moyenne.');
    return m.length ? '<div class="mh-insight ' + type + '"><i class="fa-solid fa-lightbulb" style="margin-top:2px"></i><div>' + m.join('<br>') + '</div></div>' : '';
  }

  // Strictly use real Maintenance database records (never fabricate phantom "Réf. Vidange" rows)
  function journalLogs() {
    return S.logs.slice();
  }

  function validDateBound(s, endOfDay) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
    if (!m) return null;
    var yr = parseInt(m[1], 10);
    if (!yr || yr < 1995 || yr > 2100) return null;
    var dt = new Date(s + (endOfDay ? 'T23:59:59' : 'T00:00:00'));
    return isNaN(dt) ? null : dt;
  }

  function truckTimelineHtml(devId, st) {
    var f = S.tFilter;
    var allForTruck = journalLogs().filter(function (x) { return String(x.deviceId) === String(devId); });
    var list = allForTruck
      .filter(function (x) { return f === 'all' || (f === 'vidange' ? isVid(x) : !isVid(x)); })
      .sort(function (a, b) { return dateOf(b) - dateOf(a); });
    var prevKm = {};
    st.points.forEach(function (p, i) { if (p.id) prevKm[p.id] = i > 0 ? p.km - st.points[i - 1].km : 0; });
    var pill = function (v, l) { return '<button class="mh-pill' + (f === v ? ' on' : '') + '" onclick="MaintenanceHub.setT(\'' + v + '\')">' + l + '</button>'; };
    var h = '<div class="mh-bar">' + pill('all', 'Tout (' + allForTruck.length + ')') + pill('vidange', '🛢 Vidanges') + pill('other', '🛑 Plaquettes & Autres') + '</div>';
    if (!list.length) return h + '<div class="mh-twrap"><div class="mh-empty">Aucun historique pour ce camion</div></div>';
    return h + renderJournalTable(list, false, prevKm);
  }

  // ───────────────────────── VIEW 4 : JOURNAL & DA WORKSTATION ─────────────────────────
  function selIds() {
    return Object.keys(S.sel).filter(function (k) {
      if (!S.sel[k]) return false;
      var x = find(k);
      return !!(x && canDownloadDa(x));
    });
  }

  function filteredJournal() {
    var q = (S.jSearch || '').trim().toLowerCase();
    var now = new Date();
    var pStart = null;
    if (S.jPeriod === 'today') pStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    else if (S.jPeriod === '7d') pStart = new Date(now.getTime() - 7 * 86400000);
    else if (S.jPeriod === '30d') pStart = new Date(now.getTime() - 30 * 86400000);
    else if (S.jPeriod === 'month') pStart = new Date(now.getFullYear(), now.getMonth(), 1);

    var dFrom = validDateBound(S.jFrom, false);
    var dTo = validDateBound(S.jTo, true);

    return journalLogs().filter(function (x) {
      var s = stOf(x), eType = effType(x), pend = isPending(x), ready = canDownloadDa(x);
      // Status filter
      if (S.jStatus === 'ready' && !ready) return false;
      if (S.jStatus === 'no_cancel' && s === 'annule') return false;
      if (S.jStatus === 'pending' && !pend) return false;
      if (S.jStatus === 'annule' && s !== 'annule') return false;

      // Prestation filter (matches effective prestation shown on screen!)
      if (S.jType === 'Vidange' && !/vidange/i.test(eType)) return false;
      if (S.jType === 'Plaquettes de Frein' && !/plaquette|frein/i.test(eType)) return false;
      if (S.jType === 'Maintenance Générale' && !/^maintenance(\s*g[eé]n[eé]rale)?$/i.test(eType)) return false;
      if (S.jType === 'other' && (/vidange|plaquette|frein|^maintenance(\s*g[eé]n[eé]rale)?$/i.test(eType))) return false;

      // Site filter
      if (S.jSite && String(x.location || '') !== S.jSite) return false;

      // Period & custom dates
      var dt = dateOf(x);
      if (pStart && dt < pStart) return false;
      if (dFrom && dt < dFrom) return false;
      if (dTo && dt > dTo) return false;

      // Smart multi-field search (Truck, IMM, Chassis, Prestation, Pack km, Site, Tech, Note)
      if (q) {
        var m = truckDbMeta(x.deviceId, x.truckName);
        var pack = /vidange/i.test(eType) ? String(closestPackKm(x.odometer, x.deviceId)) : '';
        var hay = [
          x.truckName, m.immatriculation, x.immatriculation, m.chassisNumber, x.chassisNumber,
          eType, x.type, pack, x.odometer, x.location, x.technician, x.note
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return dateOf(b) - dateOf(a); });
  }

  function bulkBarInnerHtml() {
    var ids = selIds();
    if (!ids.length) return '';
    return '<div class="mh-bulk">' +
      '<div style="display:flex;align-items:center;gap:10px">' +
        '<span style="background:#0284c7;color:#fff;font-weight:900;padding:3px 10px;border-radius:999px;font-size:12px">' + ids.length + '</span>' +
        '<span style="font-size:13px;font-weight:700">prestation(s) sélectionnée(s) pour Demande de Service (.docx)</span>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="mh-btn warn"' + (S.dlBusy ? ' disabled' : '') + ' onclick="MaintenanceHub.downloadBulk(\'files\')"><i class="fa-solid fa-file-word"></i> Télécharger ' + ids.length + ' fichier(s) .docx</button>' +
        (ids.length > 1 ? '<button type="button" class="mh-btn da"' + (S.dlBusy ? ' disabled' : '') + ' onclick="MaintenanceHub.downloadBulk(\'zip\')"><i class="fa-solid fa-file-zipper"></i> Télécharger en ZIP (.docx)</button>' : '') +
        '<button type="button" class="mh-btn" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.25)" onclick="MaintenanceHub.clearSel()">✕ Désélectionner</button>' +
      '</div></div>';
  }

  function renderJournalTable(list, showTruckCol, prevKmMap) {
    var slice = list.slice(0, 5000);
    var eligibleIds = slice.filter(canDownloadDa).map(idOf);
    var allChecked = eligibleIds.length > 0 && eligibleIds.every(function (k) { return !!S.sel[k]; });

    var rowsHtml = slice.map(function (x) {
      var rawId = idOf(x), id = esc(rawId);
      var s = stOf(x), pend = isPending(x), ready = canDownloadDa(x);
      var eType = effType(x), vid = /vidange/i.test(eType), plaq = /plaquette|frein/i.test(eType);
      var meta = truckDbMeta(x.deviceId, x.truckName);
      var imm = x.immatriculation || meta.immatriculation || '';
      var chas = x.chassisNumber || meta.chassisNumber || '';
      var pack = vid && Number(x.odometer) > 0 ? closestPackKm(x.odometer, x.deviceId) : 0;
      var delta = prevKmMap ? (prevKmMap[rawId] || 0) : 0;

      var typeBg = vid ? 'rgba(245,158,11,.15)' : (plaq ? 'rgba(2,132,199,.14)' : 'rgba(139,92,246,.14)');
      var typeCol = vid ? '#d97706' : (plaq ? '#0284c7' : '#7c3aed');
      var stBadge = s === 'annule'
        ? '<span class="mh-badge" style="--mhc:#64748b">Annulé</span>'
        : pend
          ? '<span class="mh-badge" style="--mhc:#0284c7">À valider</span>'
          : '<span class="mh-badge" style="--mhc:#16a34a">Validé</span>';

      var acts = '';
      if (ready) {
        acts += '<button type="button" class="mh-btn da" onclick="MaintenanceHub.downloadDa(\'' + id + '\')" title="Télécharger Demande de Service (.docx)"><i class="fa-solid fa-file-word"></i> DA .docx</button>';
        acts += '<button type="button" class="mh-btn" onclick="MaintenanceHub.qualify(\'' + id + '\')" title="Rectifier prestation / date / km"><i class="fa-solid fa-pen"></i></button>';
      } else if (pend) {
        acts += '<button type="button" class="mh-btn ok" onclick="MaintenanceHub.quickValidate(\'' + id + '\')" title="Valider d\'abord pour débloquer la DA"><i class="fa-solid fa-check"></i> Valider</button>';
        acts += '<button type="button" class="mh-btn" onclick="MaintenanceHub.qualify(\'' + id + '\')" title="Rectifier"><i class="fa-solid fa-pen"></i></button>';
      } else if (s === 'annule') {
        acts += '<button type="button" class="mh-btn" onclick="MaintenanceHub.reopen(\'' + id + '\')"><i class="fa-solid fa-rotate-left"></i> Rouvrir</button>';
      }
      acts += '<button type="button" class="mh-btn bad" onclick="ui.deleteMaintenanceEntry(\'' + id + '\')" title="Supprimer"><i class="fa-solid fa-trash"></i></button>';

      return '<tr id="mhRow_' + id + '" class="' + (ready && S.sel[rawId] ? 'sel' : '') + '">' +
        (showTruckCol ? '<td style="width:36px;text-align:center">' +
          (ready ? '<input type="checkbox" class="mh-chk mh-rowchk" data-id="' + id + '"' + (S.sel[rawId] ? ' checked' : '') + ' onchange="MaintenanceHub.toggleSel(\'' + id + '\',this.checked)">' : '<span class="mh-sub" title="Validez d\'abord cette ligne">—</span>') +
        '</td>' : '') +
        '<td style="white-space:nowrap"><div style="font-weight:700">' + fmtD(x.date) + ' <span class="mh-sub">' + fmtTime(x.date) + '</span></div>' +
          '<div class="mh-sub">' + (x.exitDate ? '→ ' + fmtD(x.exitDate) + ' · ' : '') + age(x) + '</div></td>' +
        (showTruckCol ? '<td><div><span class="mh-link" style="font-size:13px" onclick="MaintenanceHub.openTruck(\'' + esc(x.deviceId) + '\')">' + esc(x.truckName || '—') + '</span></div>' +
          '<div class="mh-sub">' + (imm ? 'IMM: <b>' + esc(imm) + '</b>' : '<span style="color:#ef4444">IMM non renseignée</span>') +
          (chas ? ' · <span style="font-family:monospace">' + esc(chas) + '</span>' : '') + '</div></td>' : '') +
        '<td><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
          '<span style="background:' + typeBg + ';color:' + typeCol + ';padding:3px 9px;border-radius:999px;font-weight:800;font-size:11px">' + (vid ? '🛢️ ' : (plaq ? '🛑 ' : '🔧 ')) + esc(eType) + '</span>' +
          (pack ? '<span class="mh-tag">Pack ' + num(pack) + ' km</span>' : '') +
          '<span class="mh-tag">' + (x.isAuto ? 'Auto' : 'Manuel') + '</span></div></td>' +
        '<td style="white-space:nowrap;font-family:var(--font-mono,monospace);font-weight:700">' +
          (Number(x.odometer) > 0 ? num(x.odometer) + ' km' : '<span class="mh-sub">—</span>') +
          (delta > 0 ? '<div class="mh-sub">+' + num(delta) + ' km</div>' : '') + '</td>' +
        '<td><div style="font-weight:600">' + esc(x.location || '—') + '</div>' +
          (x.cost || x.technician ? '<div class="mh-sub">' + (x.technician ? esc(x.technician) + ' ' : '') + (x.cost ? '<b>' + num(x.cost) + ' DA</b>' : '') + '</div>' : '') + '</td>' +
        '<td>' + stBadge + '</td>' +
        '<td style="text-align:right;white-space:nowrap"><div class="mh-acts" style="justify-content:flex-end">' + acts + '</div></td>' +
      '</tr>';
    }).join('');

    return '<div class="mh-twrap" style="overflow-x:auto"><table class="mh-tbl"><thead><tr>' +
      (showTruckCol ? '<th style="width:36px;text-align:center"><input type="checkbox" id="mhMasterChk" class="mh-chk"' + (allChecked ? ' checked' : '') + (eligibleIds.length ? '' : ' disabled') + ' title="Tout sélectionner sur cette liste" onchange="MaintenanceHub.selAllVis(this.checked)"></th>' : '') +
      '<th>Date Prestation</th>' +
      (showTruckCol ? '<th>Tracteur (IMM &amp; Châssis)</th>' : '') +
      '<th>Prestation &amp; Pack DA</th>' +
      '<th>Compteur</th>' +
      '<th>Site / Atelier</th>' +
      '<th>Statut</th>' +
      '<th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
      (list.length > 5000 ? '<div class="mh-sub" style="padding:10px;text-align:center">5000 premières lignes affichées sur ' + list.length + ' — affinez les filtres pour tout voir.</div>' : '') +
      '</div>';
  }

  function journalSummaryHtml(list) {
    var readyCnt = 0, vidCnt = 0, plaqCnt = 0, totalCost = 0;
    list.forEach(function (x) {
      if (canDownloadDa(x)) readyCnt++;
      var et = effType(x);
      if (/vidange/i.test(et)) vidCnt++;
      else if (/plaquette|frein/i.test(et)) plaqCnt++;
      if (stOf(x) !== 'annule') totalCost += Number(x.cost) || 0;
    });
    return '<b>' + list.length + '</b> ligne(s) · <b style="color:#16a34a">' + readyCnt + '</b> prête(s) DA · ' +
      '🛢️ ' + vidCnt + ' · 🛑 ' + plaqCnt + (totalCost > 0 ? ' · <b>' + num(totalCost) + ' DA</b>' : '');
  }

  function refreshJournalBody() {
    var list = filteredJournal();
    var wrap = $('mhJournalBodyWrap');
    if (wrap) {
      wrap.innerHTML = list.length
        ? renderJournalTable(list, true, null)
        : '<div class="mh-twrap"><div class="mh-empty"><i class="fa-solid fa-filter-circle-xmark"></i>Aucune prestation ne correspond aux filtres actifs.</div></div>';
    }
    var cnt = $('mhJCount');
    if (cnt) cnt.innerHTML = journalSummaryHtml(list);
    var bulk = $('mhBulkMount');
    if (bulk) bulk.innerHTML = bulkBarInnerHtml();
  }

  function dateBoxHtml(key, txtId, pickId, isoVal) {
    return '<span class="mh-dwrap">' +
      '<input id="' + txtId + '" class="mh-dtxt" type="text" inputmode="numeric" maxlength="10" placeholder="JJ/MM/AAAA" value="' + esc(isoToFr(isoVal)) + '" oninput="MaintenanceHub.onJDateText(\'' + key + '\',this)" onblur="MaintenanceHub.onJDateBlur(\'' + key + '\',this)">' +
      '<input id="' + pickId + '" class="mh-dpick" type="date" tabindex="-1" value="' + esc(isoVal) + '" onchange="MaintenanceHub.onJDatePick(\'' + key + '\',this.value)">' +
      '<button type="button" class="mh-dcal" tabindex="-1" title="Choisir dans le calendrier" onclick="MaintenanceHub.openDatePicker(\'' + pickId + '\')"><i class="fa-regular fa-calendar"></i></button>' +
    '</span>';
  }

  function viewHistory() {
    var list = filteredJournal();
    var siteMap = {};
    journalLogs().forEach(function (x) {
      var loc = String(x.location || '').trim();
      if (loc) siteMap[loc] = (siteMap[loc] || 0) + 1;
    });
    var sites = Object.keys(siteMap).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
    var pp = function (p, lbl) {
      return '<button type="button" class="mh-pill mh-jpill' + (S.jPeriod === p ? ' on' : '') + '" data-jp="' + p + '" onclick="MaintenanceHub.setJPeriod(\'' + p + '\')">' + lbl + '</button>';
    };

    var h = '<div class="mh-fbox">' +
      '<div class="mh-fgrid">' +
        '<input id="mhJSearch" type="text" placeholder="🔍 Rechercher camion, N° IMM, N° châssis, pack km, site…" value="' + esc(S.jSearch) + '" oninput="MaintenanceHub.setJSearch(this.value)">' +
        '<select id="mhJTypeSel" onchange="MaintenanceHub.setJFilter(\'jType\',this.value)">' +
          '<option value=""' + (S.jType === '' ? ' selected' : '') + '>Toutes les prestations</option>' +
          '<option value="Vidange"' + (S.jType === 'Vidange' ? ' selected' : '') + '>🛢️ Vidange périodique</option>' +
          '<option value="Plaquettes de Frein"' + (S.jType === 'Plaquettes de Frein' ? ' selected' : '') + '>🛑 Plaquettes de Frein</option>' +
          '<option value="Maintenance Générale"' + (S.jType === 'Maintenance Générale' ? ' selected' : '') + '>🔧 Maintenance Générale</option>' +
          '<option value="other"' + (S.jType === 'other' ? ' selected' : '') + '>⚙️ Autres prestations</option>' +
        '</select>' +
        '<select id="mhJSiteSel" onchange="MaintenanceHub.setJFilter(\'jSite\',this.value)">' +
          '<option value="">📍 Tous les sites / ateliers (' + sites.length + ')</option>' +
          sites.map(function (s) { return '<option value="' + esc(s) + '"' + (S.jSite === s ? ' selected' : '') + '>' + esc(s) + ' (' + siteMap[s] + ')</option>'; }).join('') +
        '</select>' +
        '<select id="mhJStatSel" onchange="MaintenanceHub.setJFilter(\'jStatus\',this.value)">' +
          '<option value="no_cancel"' + (S.jStatus === 'no_cancel' ? ' selected' : '') + '>📋 Actives (hors annulées)</option>' +
          '<option value="ready"' + (S.jStatus === 'ready' ? ' selected' : '') + '>✅ Validées (prêtes DA .docx)</option>' +
          '<option value="pending"' + (S.jStatus === 'pending' ? ' selected' : '') + '>📥 À valider uniquement</option>' +
          '<option value="annule"' + (S.jStatus === 'annule' ? ' selected' : '') + '>🚫 Annulées</option>' +
          '<option value="all"' + (S.jStatus === 'all' ? ' selected' : '') + '>Tout afficher</option>' +
        '</select>' +
      '</div>' +
      '<div class="mh-drow">' +
        pp('all', 'Tout') + pp('today', 'Aujourd\'hui') + pp('7d', '7 jours') + pp('30d', '30 jours') + pp('month', 'Ce mois') +
        '<span class="mh-sub" style="margin-left:4px;font-weight:700">Du</span>' +
        dateBoxHtml('jFrom', 'mhJFrom', 'mhJFromPick', S.jFrom) +
        '<span class="mh-sub" style="font-weight:700">Au</span>' +
        dateBoxHtml('jTo', 'mhJTo', 'mhJToPick', S.jTo) +
        '<button type="button" class="mh-btn" onclick="MaintenanceHub.resetJFilters()"><i class="fa-solid fa-rotate-left"></i> Réinitialiser</button>' +
        '<span style="flex:1"></span>' +
        '<span id="mhJCount" class="mh-sub">' + journalSummaryHtml(list) + '</span>' +
        '<button type="button" class="mh-btn" onclick="MaintenanceHub.exportCsv()"><i class="fa-solid fa-file-csv"></i> Export CSV</button>' +
      '</div>' +
    '</div>' +
    '<div id="mhBulkMount">' + bulkBarInnerHtml() + '</div>' +
    '<div id="mhJournalBodyWrap">' +
      (S.loading && !S.logs.length
        ? '<div class="mh-twrap"><div class="mh-empty"><i class="fa-solid fa-spinner fa-spin" style="opacity:1;color:#1d4ed8"></i>Chargement de l\'historique complet…</div></div>'
        : (list.length
          ? renderJournalTable(list, true, null)
          : '<div class="mh-twrap"><div class="mh-empty"><i class="fa-solid fa-filter-circle-xmark"></i>' +
            (S.logs.length ? 'Aucune prestation ne correspond aux filtres actifs. <button type="button" class="mh-btn da" style="margin-left:8px" onclick="MaintenanceHub.resetJFilters()">Tout afficher</button>' : 'Aucune opération enregistrée pour le moment. Lancez un <b>Scan GPS</b> ou cliquez <b>Ajouter Opération</b>.') +
          '</div></div>')) +
    '</div>';
    return h;
  }

  // ───────────────────────── DIALOGS & INTERVENTION ACTIONS ─────────────────────────
  function find(id) {
    return S.logs.find(function (x) { return idOf(x) === String(id); });
  }
  function closeOv() {
    var ov = $('mhOv'); if (ov) ov.remove();
  }
  function dlg(innerHtml) {
    css(); ensureExtraCss();
    closeOv();
    var ov = document.createElement('div');
    ov.id = 'mhOv'; ov.className = 'mh-ov';
    ov.onclick = function (e) { if (e.target === ov) closeOv(); };
    ov.innerHTML = '<div class="mh-dlg">' + innerHtml + '</div>';
    document.body.appendChild(ov);
  }
  function ask(msg) {
    if (window.ui && typeof ui.showConfirm === 'function') return ui.showConfirm('Confirmation', msg);
    return Promise.resolve(window.confirm(msg));
  }
  function anchorKm(x) {
    var k = Number(x && x.odometer) || 0;
    if (k > 0) return k;
    var t = x && truckById(x.deviceId);
    return (t && Number(t.odometer)) || 0;
  }
  function typeOptions(cur) {
    var list = ['Vidange'].concat(OTHER_TYPES);
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    return list.map(function (tp) {
      return '<option value="' + esc(tp) + '"' + (tp === cur ? ' selected' : '') + '>' + esc(tp) + '</option>';
    }).join('');
  }
  function tractorLabel(name) {
    var raw = String(name || '').trim().toUpperCase();
    var m = raw.match(/\b(T\s*\d{2,4})\b/);
    var codeStr = m ? m[1].replace(/\s+/g, '') : raw;
    if (/HOWO/.test(raw)) return 'TRACTEUR HOWO' + (codeStr && codeStr !== 'HOWO' ? ' ' + codeStr : '');
    if (/^TRACTEUR\b/.test(raw)) return raw;
    return 'TRACTEUR MAN' + (codeStr ? ' ' + codeStr : '');
  }
  function previewDesigHtml(tp, tName, devId, km, imm, chas) {
    var tr = tractorLabel(tName), title = '';
    if (/vidange/i.test(tp)) {
      var pk = closestPackKm(km, devId);
      title = 'VIDANGE PERIODIQUE ' + num(pk) + ' KM POUR ' + tr;
    } else if (/plaquette|frein/i.test(tp)) {
      title = 'F/P PLAQUETTE DU FREIN POUR ' + tr;
    } else if (/^maintenance(\s*g[eé]n[eé]rale)?$/i.test(tp)) {
      title = 'MAINTENANCE GENERALE POUR ' + tr;
    } else {
      title = String(tp || 'MAINTENANCE').toUpperCase() + ' POUR ' + tr;
    }
    return '<div style="font-family:\'Times New Roman\',serif;font-size:12px;font-weight:700;line-height:1.45;text-align:left">' +
      esc(title) + '<br><span style="font-weight:700">IMMATRICULE : ' + esc(imm || '—') + '</span><br>' +
      '<span style="font-weight:700">NUMERO DE CHASSIS : ' + esc(chas || '—') + '</span></div>';
  }

  function newVidange(devId, presetType) {
    var all = trucks().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'fr', { numeric: true }); });
    var t = devId ? truckById(devId) : (all[0] || null);
    var defType = presetType || (t && t.vidange && t.vidange.alert ? 'Vidange' : 'Plaquettes de Frein');
    var km = t ? Math.round(Number(t.odometer) || 0) : 0;
    var meta = t ? truckDbMeta(t.id, t.name) : {};
    var today = new Date().toISOString().slice(0, 10);
    dlg(
      '<h3>Nouvelle intervention validée</h3>' +
      '<div class="mh-sub">Sera enregistrée directement dans le Journal (prête pour édition DA .docx).</div>' +
      '<label>Camion / Tracteur</label>' +
      '<select id="mhNvTruck" onchange="MaintenanceHub.nvPick(this.value)">' +
        all.map(function (k) { return '<option value="' + esc(k.id) + '"' + (t && String(k.id) === String(t.id) ? ' selected' : '') + '>' + esc(k.name) + ' (' + num(k.odometer) + ' km)</option>'; }).join('') +
      '</select>' +
      '<label>Prestation</label>' +
      '<select id="mhNvType" onchange="MaintenanceHub.nvUpdPrev()">' + typeOptions(defType) + '</select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>Date prestation</label><input id="mhNvDate" type="date" value="' + today + '"></div>' +
        '<div><label>Compteur (km)</label><input id="mhNvKm" type="number" value="' + km + '" oninput="MaintenanceHub.nvUpdPrev()"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>Site / Atelier</label><input id="mhNvLoc" type="text" placeholder="Ex: Atelier MAN Alger"></div>' +
        '<div><label>Coût (DA, optionnel)</label><input id="mhNvCost" type="number" placeholder="0"></div>' +
      '</div>' +
      '<label>Technicien / Note</label><input id="mhNvNote" type="text" placeholder="Optionnel">' +
      '<div class="mh-note"><div style="font-size:10px;font-weight:800;color:#0284c7;margin-bottom:4px">APERÇU DESIGNATION DA (.DOCX)</div>' +
        '<div id="mhNvPrev">' + (t ? previewDesigHtml(defType, t.name, t.id, km, meta.immatriculation, meta.chassisNumber) : '') + '</div></div>' +
      '<div class="mh-acts" style="justify-content:flex-end;margin-top:14px">' +
        '<button type="button" class="mh-btn" onclick="MaintenanceHub.closeOv()">Annuler</button>' +
        '<button type="button" class="mh-btn ok" onclick="MaintenanceHub.doNewVidange()"><i class="fa-solid fa-check"></i> Enregistrer</button>' +
      '</div>'
    );
  }

  function nvPick(devId) {
    var t = truckById(devId);
    if (!t) return;
    var kmEl = $('mhNvKm'), tpEl = $('mhNvType');
    if (kmEl) kmEl.value = Math.round(Number(t.odometer) || 0);
    if (tpEl) tpEl.value = (t.vidange && t.vidange.alert) ? 'Vidange' : 'Plaquettes de Frein';
    nvUpdPrev();
  }
  function nvUpdPrev() {
    var devId = ($('mhNvTruck') && $('mhNvTruck').value) || '';
    var tp = ($('mhNvType') && $('mhNvType').value) || 'Vidange';
    var km = Number($('mhNvKm') && $('mhNvKm').value) || 0;
    var t = truckById(devId), meta = t ? truckDbMeta(t.id, t.name) : {};
    var box = $('mhNvPrev');
    if (box && t) box.innerHTML = previewDesigHtml(tp, t.name, t.id, km, meta.immatriculation, meta.chassisNumber);
  }
  async function doNewVidange() {
    var devId = ($('mhNvTruck') && $('mhNvTruck').value) || '';
    var tp = ($('mhNvType') && $('mhNvType').value) || 'Vidange';
    var km = Math.round(Number($('mhNvKm') && $('mhNvKm').value) || 0);
    var dt = ($('mhNvDate') && $('mhNvDate').value) || new Date().toISOString().slice(0, 10);
    var loc = ($('mhNvLoc') && $('mhNvLoc').value || '').trim();
    var cost = Number($('mhNvCost') && $('mhNvCost').value) || 0;
    var note = ($('mhNvNote') && $('mhNvNote').value || '').trim();
    var t = truckById(devId);
    if (!t) { toast('Veuillez choisir un camion.', 'warning'); return; }
    if (/vidange/i.test(tp) && km <= 0) { toast('Kilométrage requis pour une vidange.', 'warning'); return; }
    var meta = truckDbMeta(t.id, t.name);
    try {
      await api('/api/maintenance/add', 'POST', {
        deviceId: String(t.id), truckName: t.name, type: tp, odometer: km,
        date: new Date(dt + 'T12:00:00').toISOString(), exitDate: new Date(dt + 'T13:00:00').toISOString(),
        location: loc || 'Atelier', cost: cost, note: note,
        immatriculation: meta.immatriculation || '', chassisNumber: meta.chassisNumber || '',
        status: 'termine', isAuto: false, verified: true
      });
      closeOv();
      toast('Intervention enregistrée dans le Journal.', 'success');
      await syncAfterChange();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  function qualify(id, forceType) {
    var x = find(id); if (!x) return;
    var pend = isPending(x);
    var curType = forceType || effType(x);
    var km = anchorKm(x);
    var meta = truckDbMeta(x.deviceId, x.truckName);
    var imm = x.immatriculation || meta.immatriculation || '';
    var chas = x.chassisNumber || meta.chassisNumber || '';
    var dtVal = !isNaN(dateOf(x)) ? dateOf(x).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    dlg(
      '<h3>' + (pend ? 'Valider / Rectifier l\'intervention' : 'Rectifier la prestation (Journal)') + '</h3>' +
      '<div class="mh-sub">Camion : <b>' + esc(x.truckName || x.deviceId) + '</b>' + (x.location ? ' · ' + esc(x.location) : '') + '</div>' +
      '<label>Prestation retenue</label>' +
      '<select id="mhQType" onchange="MaintenanceHub.updQualPrev(\'' + esc(id) + '\')">' + typeOptions(curType) + '</select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>Date de prestation</label><input id="mhQDate" type="date" value="' + dtVal + '"></div>' +
        '<div><label>Compteur (km)</label><input id="mhQKm" type="number" value="' + km + '" oninput="MaintenanceHub.updQualPrev(\'' + esc(id) + '\')"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>N° Immatriculation</label><input id="mhQImm" type="text" value="' + esc(imm) + '" oninput="MaintenanceHub.updQualPrev(\'' + esc(id) + '\')"></div>' +
        '<div><label>N° Châssis</label><input id="mhQChas" type="text" value="' + esc(chas) + '" oninput="MaintenanceHub.updQualPrev(\'' + esc(id) + '\')"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>Site / Atelier</label><input id="mhQLoc" type="text" value="' + esc(x.location || '') + '"></div>' +
        '<div><label>Coût (DA)</label><input id="mhQCost" type="number" value="' + (Number(x.cost) || '') + '" placeholder="0"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>Technicien</label><input id="mhQTech" type="text" value="' + esc(x.technician || '') + '"></div>' +
        '<div><label>Note</label><input id="mhQNote" type="text" value="' + esc(x.note || '') + '"></div>' +
      '</div>' +
      '<div class="mh-note"><div style="font-size:10px;font-weight:800;color:#0284c7;margin-bottom:4px">DESIGNATION FUTURE SUR LA DA (.DOCX)</div>' +
        '<div id="mhQPrev">' + previewDesigHtml(curType, x.truckName, x.deviceId, km, imm, chas) + '</div></div>' +
      '<div class="mh-acts" style="justify-content:flex-end;margin-top:14px">' +
        '<button type="button" class="mh-btn" onclick="MaintenanceHub.closeOv()">Annuler</button>' +
        '<button type="button" class="mh-btn ok" onclick="MaintenanceHub.doQualify(\'' + esc(id) + '\',false)"><i class="fa-solid fa-check"></i> ' + (pend ? 'Valider &amp; Envoyer au Journal' : 'Enregistrer la rectification') + '</button>' +
        (!pend ? '<button type="button" class="mh-btn da" onclick="MaintenanceHub.doQualify(\'' + esc(id) + '\',true)"><i class="fa-solid fa-file-word"></i> Enregistrer &amp; DA .docx</button>' : '') +
      '</div>'
    );
  }

  function updQualPrev(id) {
    var x = find(id); if (!x) return;
    var tp = ($('mhQType') && $('mhQType').value) || effType(x);
    var km = Number($('mhQKm') && $('mhQKm').value) || 0;
    var imm = ($('mhQImm') && $('mhQImm').value) || '';
    var chas = ($('mhQChas') && $('mhQChas').value) || '';
    var box = $('mhQPrev');
    if (box) box.innerHTML = previewDesigHtml(tp, x.truckName, x.deviceId, km, imm, chas);
  }

  async function doQualify(id, andDownload) {
    var x = find(id); if (!x) return;
    var wasPend = isPending(x);
    var tp = ($('mhQType') && $('mhQType').value) || effType(x);
    var km = Math.round(Number($('mhQKm') && $('mhQKm').value) || 0);
    var dt = ($('mhQDate') && $('mhQDate').value) || '';
    var imm = ($('mhQImm') && $('mhQImm').value || '').trim();
    var chas = ($('mhQChas') && $('mhQChas').value || '').trim();
    var loc = ($('mhQLoc') && $('mhQLoc').value || '').trim();
    var cost = ($('mhQCost') && $('mhQCost').value) || '';
    var tech = ($('mhQTech') && $('mhQTech').value || '').trim();
    var note = ($('mhQNote') && $('mhQNote').value || '').trim();
    if (/vidange/i.test(tp) && km <= 0) { toast('Kilométrage requis pour une vidange.', 'warning'); return; }
    try {
      await api('/api/maintenance/' + encodeURIComponent(id) + '/classify', 'PATCH', {
        type: tp, odometer: km, date: dt ? new Date(dt + 'T12:00:00').toISOString() : undefined,
        immatriculation: imm, chassisNumber: chas, cost: cost === '' ? undefined : Number(cost),
        technician: tech, note: note, status: 'termine'
      });
      if (loc && loc !== String(x.location || '')) {
        await api('/api/maintenance/update', 'POST', { id: id, location: loc });
      }
      closeOv();
      toast(wasPend ? 'Intervention validée — disponible dans le Journal.' : 'Rectification enregistrée.', 'success');
      await syncAfterChange();
      if (andDownload && !wasPend) await downloadDa(id);
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  async function quickValidate(id) {
    var x = find(id); if (!x) return;
    var tp = effType(x), km = anchorKm(x);
    if (/vidange/i.test(tp) && km <= 0) { qualify(id, 'Vidange'); return; }
    try {
      await api('/api/maintenance/' + encodeURIComponent(id) + '/classify', 'PATCH', {
        type: tp, odometer: km, status: 'termine'
      });
      toast('Validée (' + tp + ') — prête pour DA .docx dans le Journal.', 'success');
      await syncAfterChange();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  function closeDlg(id) {
    var x = find(id); if (!x) return;
    var km = anchorKm(x);
    dlg(
      '<h3>Terminer l\'intervention en cours</h3>' +
      '<div class="mh-sub">Camion : <b>' + esc(x.truckName || x.deviceId) + '</b> · ' + esc(effType(x)) + '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<div><label>Compteur sortie (km)</label><input id="mhCKm" type="number" value="' + km + '"></div>' +
        '<div><label>Coût (DA)</label><input id="mhCCost" type="number" value="' + (Number(x.cost) || '') + '" placeholder="0"></div>' +
      '</div>' +
      '<label>Technicien</label><input id="mhCTech" type="text" value="' + esc(x.technician || '') + '">' +
      '<label>Note de clôture</label><input id="mhCNote" type="text" value="' + esc(x.note || '') + '">' +
      '<div class="mh-acts" style="justify-content:flex-end;margin-top:14px">' +
        '<button type="button" class="mh-btn" onclick="MaintenanceHub.closeOv()">Annuler</button>' +
        '<button type="button" class="mh-btn ok" onclick="MaintenanceHub.doClose(\'' + esc(id) + '\')"><i class="fa-solid fa-check"></i> Clôturer</button>' +
      '</div>'
    );
  }
  async function doClose(id) {
    var x = find(id); if (!x) return;
    var km = Math.round(Number($('mhCKm') && $('mhCKm').value) || 0);
    var cost = Number($('mhCCost') && $('mhCCost').value) || 0;
    var tech = ($('mhCTech') && $('mhCTech').value || '').trim();
    var note = ($('mhCNote') && $('mhCNote').value || '').trim();
    try {
      await api('/api/maintenance/' + encodeURIComponent(id) + '/complete', 'PATCH', {
        odometer: km, cost: cost, technician: tech, note: note
      });
      closeOv();
      toast('Intervention clôturée et transférée au Journal.', 'success');
      await syncAfterChange();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }
  async function cancel(id) {
    if (!(await ask('Ignorer / annuler cette intervention ?'))) return;
    try {
      await api('/api/maintenance/' + encodeURIComponent(id) + '/cancel', 'PATCH', {});
      delete S.sel[id];
      toast('Intervention annulée.', 'info');
      await syncAfterChange();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }
  async function reopen(id) {
    try {
      await api('/api/maintenance/' + encodeURIComponent(id) + '/reopen', 'PATCH', {});
      toast('Intervention rouverte.', 'info');
      await syncAfterChange();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  }

  // ───────────────────────── DEMANDE DE SERVICE (.DOCX) & EXPORTS ─────────────────────────
  function triggerBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename || 'Demande_Service.docx';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1500);
  }
  function b64ToBlob(b64, mime) {
    var bin = atob(b64), len = bin.length, u8 = new Uint8Array(len);
    for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  async function downloadDa(id) {
    var x = find(id);
    if (!x || !canDownloadDa(x)) {
      toast('Action bloquée : validez d\'abord cette intervention avant de générer la DA (.docx).', 'warning');
      return;
    }
    try {
      var h = {}; var c = code(); if (c) h['x-access-code'] = c;
      var r = await fetch(base() + '/api/maintenance/' + encodeURIComponent(id) + '/demande-service.docx', { headers: h });
      if (!r.ok) {
        var errJ = null; try { errJ = await r.json(); } catch (_) {}
        throw new Error((errJ && errJ.error) || ('HTTP ' + r.status));
      }
      var cd = r.headers.get('Content-Disposition') || '';
      var m = cd.match(/filename="?([^";]+)"?/i);
      var fname = m ? m[1] : ('DA_' + String(x.truckName || 'Camion').replace(/\s+/g, '_') + '.docx');
      var blob = await r.blob();
      triggerBlob(blob, fname);
      toast('Demande de Service téléchargée : ' + fname, 'success');
    } catch (e) { toast('Erreur DA .docx : ' + e.message, 'error'); }
  }

  async function downloadBulk(mode) {
    var ids = selIds();
    if (!ids.length) { toast('Sélectionnez au moins une prestation validée dans le Journal.', 'warning'); return; }
    if (S.dlBusy) return;
    S.dlBusy = true;
    var bm = $('mhBulkMount'); if (bm) bm.innerHTML = bulkBarInnerHtml();
    try {
      var h = { 'Content-Type': 'application/json' };
      var c = code(); if (c) h['x-access-code'] = c;
      var fmt = mode === 'zip' ? 'zip' : 'files';
      var r = await fetch(base() + '/api/maintenance/demande-service-bulk', {
        method: 'POST', headers: h, body: JSON.stringify({ ids: ids, format: fmt })
      });
      if (!r.ok) {
        var ej = null; try { ej = await r.json(); } catch (_) {}
        throw new Error((ej && ej.error) || ('HTTP ' + r.status));
      }
      if (fmt === 'zip') {
        var blob = await r.blob();
        triggerBlob(blob, 'Demandes_Service_' + new Date().toISOString().slice(0, 10) + '.zip');
        toast(ids.length + ' DA (.docx) téléchargées en archive ZIP.', 'success');
      } else {
        var j = await r.json();
        var files = (j && j.files) || [];
        for (var i = 0; i < files.length; i++) {
          (function (f, idx) {
            setTimeout(function () {
              triggerBlob(b64ToBlob(f.base64, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), f.filename);
            }, idx * 200);
          })(files[i], i);
        }
        toast(files.length + ' fichier(s) DA (.docx) générés.', 'success');
      }
    } catch (e) { toast('Erreur téléchargement multiple : ' + e.message, 'error'); }
    S.dlBusy = false;
    var bm2 = $('mhBulkMount'); if (bm2) bm2.innerHTML = bulkBarInnerHtml();
  }

  function exportCsv() {
    var list = filteredJournal();
    if (!list.length) { toast('Aucune ligne à exporter.', 'warning'); return; }
    var sep = ';';
    var rows = [['Date', 'Heure', 'Tracteur', 'Immatriculation', 'Numero Chassis', 'Prestation', 'Pack KM', 'Compteur KM', 'Site / Atelier', 'Cout DA', 'Technicien', 'Statut'].join(sep)];
    list.forEach(function (x) {
      var m = truckDbMeta(x.deviceId, x.truckName), et = effType(x);
      var pk = /vidange/i.test(et) && Number(x.odometer) > 0 ? closestPackKm(x.odometer, x.deviceId) : '';
      var st = stOf(x) === 'annule' ? 'Annule' : (isPending(x) ? 'A valider' : 'Valide');
      var cells = [fmtD(x.date), fmtTime(x.date), x.truckName || '', x.immatriculation || m.immatriculation || '', x.chassisNumber || m.chassisNumber || '', et, pk, Number(x.odometer) || '', x.location || '', Number(x.cost) || 0, x.technician || '', st];
      rows.push(cells.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(sep));
    });
    triggerBlob(new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'Journal_Maintenance_' + new Date().toISOString().slice(0, 10) + '.csv');
  }

  function pdf() {
    if (window.FleetPDF && typeof FleetPDF.generateMaintenanceReport === 'function') {
      FleetPDF.generateMaintenanceReport(S.logs, S.truck ? truckById(S.truck) : null);
    } else { window.print(); }
  }

  // ───────────────────────── INSTANT MULTI-SELECT & NAVIGATION ─────────────────────────
  function syncMasterChk() {
    var m = $('mhMasterChk'); if (!m) return;
    var slice = filteredJournal().slice(0, 5000).filter(canDownloadDa).map(idOf);
    m.disabled = !slice.length;
    m.checked = slice.length > 0 && slice.every(function (k) { return !!S.sel[k]; });
  }
  function toggleSel(id, on) {
    var x = find(id);
    if (on && x && canDownloadDa(x)) S.sel[id] = true;
    else delete S.sel[id];
    var row = $('mhRow_' + id);
    if (row) row.classList.toggle('sel', !!S.sel[id]);
    syncMasterChk();
    var bm = $('mhBulkMount'); if (bm) bm.innerHTML = bulkBarInnerHtml();
  }
  function selAllVis(on) {
    var slice = filteredJournal().slice(0, 5000);
    slice.forEach(function (x) {
      if (!canDownloadDa(x)) return;
      var k = idOf(x);
      if (on) S.sel[k] = true; else delete S.sel[k];
      var row = $('mhRow_' + k);
      if (row) row.classList.toggle('sel', !!on);
    });
    document.querySelectorAll('.mh-rowchk').forEach(function (cb) { cb.checked = !!on; });
    syncMasterChk();
    var bm = $('mhBulkMount'); if (bm) bm.innerHTML = bulkBarInnerHtml();
  }
  function clearSel() {
    S.sel = {};
    document.querySelectorAll('.mh-rowchk').forEach(function (cb) { cb.checked = false; });
    document.querySelectorAll('.mh-tbl tbody tr.sel').forEach(function (tr) { tr.classList.remove('sel'); });
    var m = $('mhMasterChk'); if (m) m.checked = false;
    var bm = $('mhBulkMount'); if (bm) bm.innerHTML = '';
  }

  function isoToFr(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? (m[3] + '/' + m[2] + '/' + m[1]) : '';
  }
  function parseUserDate(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
    var yr, mo, dy;
    if (m) { dy = parseInt(m[1], 10); mo = parseInt(m[2], 10); yr = parseInt(m[3], 10); }
    else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) { yr = parseInt(m[1], 10); mo = parseInt(m[2], 10); dy = parseInt(m[3], 10); }
    else if ((m = /^(\d{2})(\d{2})(\d{4})$/.exec(s))) { dy = parseInt(m[1], 10); mo = parseInt(m[2], 10); yr = parseInt(m[3], 10); }
    else return null;
    if (yr < 2000 || yr > 2099 || mo < 1 || mo > 12 || dy < 1 || dy > 31) return null;
    var chk = new Date(yr, mo - 1, dy);
    if (chk.getFullYear() !== yr || chk.getMonth() !== (mo - 1) || chk.getDate() !== dy) return null;
    return String(yr) + '-' + String(mo).padStart(2, '0') + '-' + String(dy).padStart(2, '0');
  }
  function syncJPills() {
    document.querySelectorAll('.mh-jpill').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-jp') === S.jPeriod);
    });
  }
  function applyJDateIso(k, iso) {
    S[k] = iso || '';
    var pickEl = $(k === 'jFrom' ? 'mhJFromPick' : 'mhJToPick');
    if (pickEl) pickEl.value = S[k];
    S.jPeriod = (S.jFrom || S.jTo) ? 'custom' : 'all';
    syncJPills();
    refreshJournalBody();
  }
  function setJSearch(v) { S.jSearch = v || ''; refreshJournalBody(); }
  function setJFilter(k, v) { S[k] = v; refreshJournalBody(); }
  function setJDate(k, v) {
    var iso = parseUserDate(v);
    if (iso === null) return;
    var txtEl = $(k === 'jFrom' ? 'mhJFrom' : 'mhJTo');
    if (txtEl) txtEl.value = iso ? isoToFr(iso) : '';
    applyJDateIso(k, iso);
  }
  function onJDateText(k, inp) {
    var raw = String((inp && inp.value) || '').trim();
    if (!raw) { if (S[k]) applyJDateIso(k, ''); return; }
    var iso = parseUserDate(raw);
    if (iso) {
      if (/^\d{8}$/.test(raw) && inp) inp.value = isoToFr(iso);
      if (S[k] !== iso) applyJDateIso(k, iso);
    } else if (S[k]) {
      applyJDateIso(k, '');
    }
  }
  function onJDateBlur(k, inp) {
    var raw = String((inp && inp.value) || '').trim();
    if (!raw) { if (S[k]) applyJDateIso(k, ''); return; }
    var iso = parseUserDate(raw);
    if (iso) { if (inp) inp.value = isoToFr(iso); if (S[k] !== iso) applyJDateIso(k, iso); }
  }
  function onJDatePick(k, isoVal) {
    var iso = parseUserDate(isoVal) || '';
    var txtEl = $(k === 'jFrom' ? 'mhJFrom' : 'mhJTo');
    if (txtEl) txtEl.value = iso ? isoToFr(iso) : '';
    applyJDateIso(k, iso);
  }
  function openDatePicker(pickId) {
    var el = $(pickId); if (!el) return;
    try { if (typeof el.showPicker === 'function') { el.showPicker(); return; } } catch (_) {}
    try { el.click(); } catch (_) {}
  }
  function setJPeriod(p) {
    S.jPeriod = p; S.jFrom = ''; S.jTo = '';
    if ($('mhJFrom')) $('mhJFrom').value = '';
    if ($('mhJTo')) $('mhJTo').value = '';
    if ($('mhJFromPick')) $('mhJFromPick').value = '';
    if ($('mhJToPick')) $('mhJToPick').value = '';
    syncJPills();
    refreshJournalBody();
  }
  function resetJFilters() {
    S.jSearch = ''; S.jType = ''; S.jSite = ''; S.jStatus = 'no_cancel';
    S.jPeriod = 'all'; S.jFrom = ''; S.jTo = '';
    render();
  }
  function openJournalForTruck(name) {
    S.view = 'history'; S.jSearch = name || ''; S.jType = ''; S.jSite = '';
    S.jStatus = 'no_cancel'; S.jPeriod = 'all'; S.jFrom = ''; S.jTo = '';
    render();
  }

  function go(v, extra) {
    S.view = v;
    if (v === 'todo' && extra) S.todoFilter = extra;
    render();
    if ((!S.loadedAt || !S.logs.length) && !S.loading) load(true);
  }
  function setTodo(v) { S.todoFilter = v; render(); }
  function setSearch(v) {
    S.search = v || '';
    render();
    var inp = $('mhSearch');
    if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {} }
  }
  function openTruck(id) { S.truck = id || ''; S.view = 'truck'; render(); }
  function setT(v) { S.tFilter = v; render(); }
  function togglePAll(on) { S.pAll = !!on; render(); }
  function refresh() { S.loadedAt = 0; load(true); }
  function refreshLive() {
    if (!$('mhMainRoot')) { mount(); return; }
    updateHeaderCounts();
    if (S.view === 'todo' && !isFilterFocused()) render();
    load(false);
  }
  function mount() {
    if ($('mhMainRoot') && isFilterFocused()) { refreshLive(); return; }
    render();
    load(false);
  }

  window.MaintenanceHub = {
    mount: mount, refresh: refresh, refreshLive: refreshLive, go: go, setTodo: setTodo, setSearch: setSearch,
    openTruck: openTruck, setT: setT, togglePAll: togglePAll,
    newVidange: newVidange, nvPick: nvPick, nvUpdPrev: nvUpdPrev, doNewVidange: doNewVidange,
    qualify: qualify, updQualPrev: updQualPrev, doQualify: doQualify, quickValidate: quickValidate,
    closeDlg: closeDlg, doClose: doClose, cancel: cancel, reopen: reopen, closeOv: closeOv,
    downloadDa: downloadDa, downloadBulk: downloadBulk, exportCsv: exportCsv, pdf: pdf,
    toggleSel: toggleSel, selAllVis: selAllVis, clearSel: clearSel,
    setJSearch: setJSearch, setJFilter: setJFilter, setJDate: setJDate,
    onJDateText: onJDateText, onJDateBlur: onJDateBlur, onJDatePick: onJDatePick, openDatePicker: openDatePicker,
    setJPeriod: setJPeriod, resetJFilters: resetJFilters, openJournalForTruck: openJournalForTruck
  };

  function patch() {
    if (!window.ui || window.ui.__mhPatchedV5) return false;
    window.ui.__mhPatchedV5 = true;
    window.ui.renderVidangeSection = function (forceMount) {
      if (forceMount && !$('mhMainRoot')) mount();
      else refreshLive();
    };
    window.ui.quickAddVidange = function (devId) { newVidange(devId, 'Vidange'); };
    var origFetch = window.ui.fetchAndRenderMaintenance;
    window.ui.fetchAndRenderMaintenance = async function () {
      if (typeof origFetch === 'function') { try { await origFetch.apply(this, arguments); } catch (_) {} }
      S.loadedAt = 0; await load(true);
    };
    if (root()) mount();
    return true;
  }
  if (!patch()) {
    var iv = setInterval(function () { if (patch()) clearInterval(iv); }, 150);
    setTimeout(function () { clearInterval(iv); }, 15000);
  }
})();

/* ═══════════════════════════════════════════════════════════════════════
 * dynamic-maintenance-ui.js — AI Dynamic Maintenance Modal Builder UI
 * - Type any component ("Pneu", "Turbo", "Batterie"...) -> instant DB template or Gemini JSON modal
 * - Live AI Refinement bar inside modal ("ajoute Dimensions et code DOT")
 * - Client-side JPEG compression for optional photo/invoice/SN attachment
 * - Permanent searchable history table + openable from Maintenance Hub & Douroub AI chat
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    templates: [],
    records: [],
    loading: false,
    generating: false,
    refining: false,
    saving: false,
    activeTpl: null,
    preselectedTruck: '',
    photoDataUrl: '',
    histQuery: '',
    histSlug: '',
    modalOpen: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && ui.currentCode) || ''; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function fmtDate(d) {
    if (!d) return '—';
    var dt = new Date(d);
    return isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function getTrucks() {
    if (window.app && typeof window.app.getAllTrucks === 'function') {
      var arr = window.app.getAllTrucks();
      if (Array.isArray(arr) && arr.length) return arr;
    }
    if (window.ui && Array.isArray(ui.truckDbCache)) {
      return ui.truckDbCache.map(function (d) { return { id: String(d.deviceId), name: d.truckName || String(d.deviceId), odometer: d.odometer || 0 }; });
    }
    return [];
  }

  async function api(path, method, body) {
    var headers = { 'Content-Type': 'application/json' };
    var ac = accessCode(); if (ac) headers['x-access-code'] = ac;
    var res = await fetch(baseUrl() + path, {
      method: method || 'GET',
      headers: headers,
      body: body ? JSON.stringify(body) : undefined
    });
    var j = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
    return j;
  }

  function injectCss() {
    if ($('dynMaintCss')) return;
    var st = document.createElement('style');
    st.id = 'dynMaintCss';
    st.textContent = [
      '.dm-wrap{display:flex;flex-direction:column;gap:14px}',
      '.dm-hero{background:linear-gradient(135deg,#1e1b4b,#312e81 55%,#4f46e5);color:#fff;border-radius:16px;padding:18px;box-shadow:0 10px 28px rgba(49,46,129,.22)}',
      '.dm-gen-row{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}',
      '.dm-gen-inp{flex:1;min-width:210px;padding:10px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.12);color:#fff;font-size:13px;outline:none;font-family:inherit}',
      '.dm-gen-inp::placeholder{color:#c7d2fe}',
      '.dm-btn-ai{padding:10px 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-weight:800;font-size:12.5px;cursor:pointer;display:inline-flex;align-items:center;gap:7px;white-space:nowrap}',
      '.dm-btn-ai:disabled{opacity:.6;cursor:not-allowed}',
      '.dm-tpl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:10px}',
      '.dm-tpl-card{background:var(--bg-surface,#fff);border:1.5px solid var(--border,#e2e8f0);border-radius:13px;padding:12px 13px;cursor:pointer;transition:.16s;display:flex;flex-direction:column;gap:5px;position:relative}',
      '.dm-tpl-card:hover{border-color:#4f46e5;transform:translateY(-2px);box-shadow:0 8px 20px rgba(79,70,229,.12)}',
      '.dm-tpl-del{position:absolute;top:8px;right:8px;border:none;background:rgba(239,68,68,.1);color:#dc2626;width:22px;height:22px;border-radius:6px;cursor:pointer;font-size:11px}',
      '.dm-tpl-del:hover{background:#dc2626;color:#fff}',
      '.dm-hist-box{background:var(--bg-surface,#fff);border:1px solid var(--border,#e2e8f0);border-radius:14px;padding:14px}',
      '.dm-tbl-w{overflow-x:auto;border:1px solid var(--border,#e2e8f0);border-radius:10px;margin-top:10px}',
      '.dm-tbl{width:100%;border-collapse:collapse;font-size:11.5px}',
      '.dm-tbl th{background:var(--bg-elevated,#f1f5f9);padding:8px 10px;text-align:left;font-weight:800;color:var(--text-primary,#0f172a);white-space:nowrap}',
      '.dm-tbl td{padding:8px 10px;border-top:1px solid var(--border,#e2e8f0);color:var(--text-primary,#0f172a);vertical-align:top}',
      '.dm-kv-pill{display:inline-block;padding:2px 7px;margin:2px 4px 2px 0;border-radius:6px;background:rgba(79,70,229,.09);color:#3730a3;font-size:10.5px;font-weight:700}',
      '#dynMaintModal{position:fixed;inset:0;z-index:99920;background:rgba(15,23,42,.68);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:14px}',
      '.dm-modal-card{width:760px;max-width:100%;max-height:92vh;overflow-y:auto;background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:18px;border:1.5px solid rgba(79,70,229,.35);box-shadow:0 24px 70px rgba(0,0,0,.45);display:flex;flex-direction:column}',
      '.dm-mhead{padding:14px 18px;background:linear-gradient(135deg,#1e1b4b,#4f46e5);color:#fff;display:flex;align-items:center;justify-content:space-between;gap:10px;border-radius:16px 16px 0 0}',
      '.dm-mbody{padding:16px 18px;display:flex;flex-direction:column;gap:14px}',
      '.dm-fgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}',
      '.dm-fld label{display:block;font-size:11px;font-weight:800;color:var(--text-secondary,#334155);margin-bottom:4px}',
      '.dm-fld input,.dm-fld select,.dm-fld textarea{width:100%;padding:8px 10px;border-radius:9px;border:1.5px solid var(--border,#cbd5e1);background:var(--bg-deep,#f8fafc);color:var(--text-primary,#0f172a);font-size:12.5px;box-sizing:border-box;outline:none;font-family:inherit}',
      '.dm-fld input:focus,.dm-fld select:focus,.dm-fld textarea:focus{border-color:#4f46e5}',
      '.dm-refine-box{background:linear-gradient(90deg,rgba(124,58,237,.1),rgba(37,99,235,.08));border:1.5px dashed rgba(124,58,237,.45);border-radius:12px;padding:11px 12px}',
      '.dm-mfoot{padding:12px 18px;border-top:1px solid var(--border,#e2e8f0);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureModalDom() {
    injectCss();
    if (!$('dynMaintModal')) {
      var ov = document.createElement('div');
      ov.id = 'dynMaintModal';
      ov.onclick = function (e) { if (e.target === ov) closeModal(); };
      document.body.appendChild(ov);
    }
  }

  function compressImageFile(file, cb) {
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxDim = 920;
        var w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        cb(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { cb(''); };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  async function loadAll() {
    S.loading = true;
    renderSection();
    try {
      var [tRes, rRes] = await Promise.all([
        api('/api/dynamic-maintenance/templates'),
        api('/api/dynamic-maintenance/records' + buildHistQs())
      ]);
      S.templates = tRes.templates || [];
      S.records = rRes.records || [];
    } catch (e) {
      toast('❌ ' + e.message, 'error');
    }
    S.loading = false;
    renderSection();
  }

  function buildHistQs() {
    var qs = [];
    if (S.histQuery) qs.push('q=' + encodeURIComponent(S.histQuery));
    if (S.histSlug) qs.push('slug=' + encodeURIComponent(S.histSlug));
    return qs.length ? ('?' + qs.join('&')) : '';
  }

  async function loadHistoryOnly() {
    try {
      var rRes = await api('/api/dynamic-maintenance/records' + buildHistQs());
      S.records = rRes.records || [];
      renderSection();
    } catch (_) {}
  }

  async function generateOrOpen(query, truckName) {
    var q = String(query || ($('dmGenInput') ? $('dmGenInput').value : '') || '').trim();
    if (q.length < 2) { toast('Tapez le nom de la pièce (ex: Pneu, Turbo, Batterie…)', 'warning'); return; }
    S.generating = true;
    S.preselectedTruck = truckName || '';
    renderSection();
    try {
      var res = await api('/api/dynamic-maintenance/templates/generate', 'POST', { query: q });
      S.activeTpl = res.template;
      S.photoDataUrl = '';
      S.modalOpen = true;
      if (!res.fromCache) {
        toast('✨ Modal IA créé pour « ' + S.activeTpl.name + ' » et enregistré en base !', 'success');
        loadAll();
      }
      renderModal();
    } catch (e) {
      toast('❌ ' + e.message, 'error');
    }
    S.generating = false;
    renderSection();
  }

  function openTemplateById(id, truckName) {
    var tpl = S.templates.find(function (t) { return String(t._id) === String(id); });
    if (!tpl) return;
    S.activeTpl = tpl;
    S.preselectedTruck = truckName || '';
    S.photoDataUrl = '';
    S.modalOpen = true;
    renderModal();
  }

  async function refineActiveTemplate() {
    if (!S.activeTpl || S.refining) return;
    var inp = $('dmRefineInput');
    var inst = inp ? inp.value.trim() : '';
    if (inst.length < 3) { toast('Expliquez à l\'IA quoi ajouter/modifier (ex: Ajoute Dimensions et Code DOT).', 'warning'); return; }
    S.refining = true;
    renderModal();
    try {
      var res = await api('/api/dynamic-maintenance/templates/' + encodeURIComponent(S.activeTpl._id) + '/refine', 'POST', { instruction: inst });
      S.activeTpl = res.template;
      toast('🪄 Formulaire mis à jour (v' + S.activeTpl.version + ') et sauvegardé !', 'success');
      loadAll();
    } catch (e) {
      toast('❌ ' + e.message, 'error');
    }
    S.refining = false;
    renderModal();
  }

  async function deleteTemplate(id, name) {
    if (!window.confirm('Supprimer le modèle IA « ' + name + ' » ? (Restaurable 30j dans Paramètres → Audit)')) return;
    try {
      await api('/api/dynamic-maintenance/templates/' + encodeURIComponent(id), 'DELETE');
      toast('🗑️ Modèle supprimé.', 'info');
      loadAll();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function onTruckSelectChange(devId) {
    var t = getTrucks().find(function (x) { return String(x.id) === String(devId); });
    var odoInp = $('dmRecOdo');
    if (t && odoInp && t.odometer) odoInp.value = Math.round(t.odometer);
  }

  function onPhotoChange(inputEl) {
    var f = inputEl && inputEl.files && inputEl.files[0];
    if (!f) return;
    compressImageFile(f, function (dataUrl) {
      S.photoDataUrl = dataUrl;
      var prev = $('dmPhotoPreview');
      if (prev) prev.innerHTML = dataUrl ? '<img src="' + dataUrl + '" style="height:44px;border-radius:7px;border:1px solid #cbd5e1">' : '';
    });
  }

  async function submitRecord() {
    if (!S.activeTpl || S.saving) return;
    var trkSel = $('dmRecTruck');
    var devId = trkSel ? trkSel.value : '';
    if (!devId) { toast('Veuillez choisir un camion.', 'warning'); return; }
    var tObj = getTrucks().find(function (x) { return String(x.id) === String(devId); });
    var customFields = {};
    for (var i = 0; i < (S.activeTpl.fields || []).length; i++) {
      var f = S.activeTpl.fields[i];
      var el = $('dmField_' + f.key);
      if (!el) continue;
      var val = f.type === 'checkbox' ? !!el.checked : String(el.value || '').trim();
      if (f.required && (val === '' || val === false)) {
        toast('Champ requis : ' + f.label, 'warning');
        el.focus();
        return;
      }
      customFields[f.key] = val;
    }

    S.saving = true;
    renderModal();
    try {
      await api('/api/dynamic-maintenance/records', 'POST', {
        templateId: S.activeTpl._id,
        templateSlug: S.activeTpl.slug,
        deviceId: devId,
        truckName: (tObj && tObj.name) || devId,
        date: ($('dmRecDate') && $('dmRecDate').value) || new Date().toISOString().slice(0, 10),
        odometer: Number(($('dmRecOdo') && $('dmRecOdo').value) || 0),
        location: ($('dmRecLoc') && $('dmRecLoc').value) || 'Atelier Biskra',
        cost: Number(($('dmRecCost') && $('dmRecCost').value) || 0),
        technician: ($('dmRecTech') && $('dmRecTech').value) || (localStorage.getItem('fleetUsername') || ''),
        note: ($('dmRecNote') && $('dmRecNote').value) || '',
        customFields: customFields,
        attachmentPhoto: S.photoDataUrl || ''
      });
      toast('✅ Intervention « ' + S.activeTpl.name + ' » enregistrée dans l\'historique !', 'success');
      S.modalOpen = false;
      S.photoDataUrl = '';
      renderModal();
      loadAll();
      if (window.MaintenanceHub && MaintenanceHub.refresh) MaintenanceHub.refresh();
    } catch (e) {
      toast('❌ ' + e.message, 'error');
    }
    S.saving = false;
    renderModal();
  }

  function closeModal() { S.modalOpen = false; renderModal(); }

  function renderModal() {
    ensureModalDom();
    var ov = $('dynMaintModal');
    if (!ov) return;
    if (!S.modalOpen || !S.activeTpl) { ov.style.display = 'none'; return; }
    var tpl = S.activeTpl;
    var trucks = getTrucks();
    var preTruck = S.preselectedTruck
      ? trucks.find(function (t) { return String(t.name).toLowerCase().indexOf(S.preselectedTruck.toLowerCase()) >= 0; })
      : null;
    var todayStr = new Date().toISOString().slice(0, 10);

    var dynFieldsHtml = (tpl.fields || []).map(function (f) {
      var reqMark = f.required ? ' <span style="color:#dc2626">*</span>' : '';
      var unitTag = f.unit ? (' <span style="color:#64748b;font-weight:600">(' + esc(f.unit) + ')</span>') : '';
      var id = 'dmField_' + esc(f.key);
      var inputHtml = '';
      if (f.type === 'select') {
        inputHtml = '<select id="' + id + '"><option value="">-- Choisir --</option>' +
          (f.options || []).map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') +
          '</select>';
      } else if (f.type === 'textarea') {
        inputHtml = '<textarea id="' + id + '" rows="2" placeholder="' + esc(f.placeholder || '') + '"></textarea>';
      } else if (f.type === 'checkbox') {
        inputHtml = '<label style="display:flex;align-items:center;gap:7px;padding:7px 0;font-weight:700"><input id="' + id + '" type="checkbox" style="width:16px;height:16px"> Oui</label>';
      } else {
        var inpType = (f.type === 'number' || f.type === 'date') ? f.type : 'text';
        inputHtml = '<input id="' + id + '" type="' + inpType + '" placeholder="' + esc(f.placeholder || '') + '">';
      }
      return '<div class="dm-fld"><label>' + esc(f.label) + unitTag + reqMark + '</label>' + inputHtml + '</div>';
    }).join('');

    ov.style.display = 'flex';
    ov.innerHTML =
      '<div class="dm-modal-card">' +
        '<div class="dm-mhead">' +
          '<div style="display:flex;align-items:center;gap:10px">' +
            '<span style="width:36px;height:36px;border-radius:10px;background:rgba(255,255,255,.16);display:inline-flex;align-items:center;justify-content:center;font-size:16px"><i class="fa-solid ' + esc(tpl.icon || 'fa-wrench') + '"></i></span>' +
            '<div><div style="font-size:15px;font-weight:900">' + esc(tpl.name) + ' <span style="font-size:11px;opacity:.8;font-weight:700">· v' + (tpl.version || 1) + ' (' + esc(tpl.category || 'IA') + ')</span></div>' +
            '<div style="font-size:11px;color:#c7d2fe">' + esc(tpl.description || 'Modal adaptatif généré par Douroub AI') + '</div></div>' +
          '</div>' +
          '<button type="button" onclick="DynamicMaintenanceUI.closeModal()" style="border:none;background:rgba(255,255,255,.18);color:#fff;width:30px;height:30px;border-radius:9px;cursor:pointer;font-weight:900">✕</button>' +
        '</div>' +
        '<div class="dm-mbody">' +
          '<div class="dm-fgrid">' +
            '<div class="dm-fld"><label>🚛 Camion <span style="color:#dc2626">*</span></label>' +
              '<select id="dmRecTruck" onchange="DynamicMaintenanceUI.onTruckChange(this.value)"><option value="">-- Sélectionner camion --</option>' +
                trucks.map(function (t) { return '<option value="' + esc(t.id) + '"' + (preTruck && preTruck.id === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') +
              '</select></div>' +
            '<div class="dm-fld"><label>📅 Date</label><input id="dmRecDate" type="date" value="' + todayStr + '"></div>' +
            '<div class="dm-fld"><label>🔢 Kilométrage (km)</label><input id="dmRecOdo" type="number" value="' + (preTruck && preTruck.odometer ? Math.round(preTruck.odometer) : '') + '" placeholder="Ex: 245000"></div>' +
            '<div class="dm-fld"><label>💰 Coût (DA)</label><input id="dmRecCost" type="number" placeholder="Ex: 48000"></div>' +
            '<div class="dm-fld"><label>📍 Site / Atelier</label><input id="dmRecLoc" type="text" value="Atelier Biskra"></div>' +
            '<div class="dm-fld"><label>👷 Technicien / Responsable</label><input id="dmRecTech" type="text" value="' + esc(localStorage.getItem('fleetUsername') || '') + '"></div>' +
          '</div>' +
          '<div style="border-top:1.5px solid var(--border,#e2e8f0);padding-top:12px">' +
            '<div style="font-size:12px;font-weight:900;color:#4f46e5;margin-bottom:9px"><i class="fa-solid fa-wand-magic-sparkles"></i> Champs spécifiques : ' + esc(tpl.name) + '</div>' +
            '<div class="dm-fgrid">' + dynFieldsHtml + '</div>' +
          '</div>' +
          '<div class="dm-fgrid">' +
            '<div class="dm-fld"><label>📝 Remarques</label><input id="dmRecNote" type="text" placeholder="Observations atelier…"></div>' +
            '<div class="dm-fld"><label>📷 Photo pièce / Facture / S/N (optionnel)</label>' +
              '<div style="display:flex;align-items:center;gap:8px"><input type="file" accept="image/*" onchange="DynamicMaintenanceUI.onPhotoChange(this)" style="font-size:11px"><span id="dmPhotoPreview"></span></div>' +
            '</div>' +
          '</div>' +
          '<div class="dm-refine-box">' +
            '<div style="font-size:11.5px;font-weight:800;color:#6d28d9;margin-bottom:6px"><i class="fa-solid fa-sparkles"></i> Ce modal manque un champ ou est incorrect ? Demandez à l\'IA de le recréer :</div>' +
            '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
              '<input id="dmRefineInput" type="text" placeholder="Ex: Ajoute Dimensions et code DOT, enlève Pression…" style="flex:1;min-width:200px;padding:8px 10px;border-radius:9px;border:1px solid rgba(124,58,237,.35);background:var(--bg-surface,#fff);color:var(--text-primary);font-size:12px;outline:none" onkeydown="if(event.key===\'Enter\')DynamicMaintenanceUI.refine()">' +
              '<button type="button" class="dm-btn-ai" style="background:linear-gradient(135deg,#7c3aed,#4f46e5)" onclick="DynamicMaintenanceUI.refine()"' + (S.refining ? ' disabled' : '') + '>' +
                (S.refining ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Mise à jour…' : '🪄 Adapter le Modal') +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="dm-mfoot">' +
          '<span style="font-size:11px;color:var(--text-muted)">💾 Enregistré dans l\'historique permanent + Safety Backup 30j</span>' +
          '<div style="display:flex;gap:8px">' +
            '<button type="button" onclick="DynamicMaintenanceUI.closeModal()" style="padding:9px 14px;border-radius:9px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-weight:700;cursor:pointer">Annuler</button>' +
            '<button type="button" class="dm-btn-ai" onclick="DynamicMaintenanceUI.submit()"' + (S.saving ? ' disabled' : '') + '>' +
              (S.saving ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Enregistrement…' : '<i class="fa-solid fa-check"></i> Enregistrer dans l\'Historique') +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderSection() {
    injectCss();
    var mount = $('dynMaintMount');
    if (!mount) return;

    var tplCards = S.templates.length
      ? '<div class="dm-tpl-grid">' + S.templates.map(function (t) {
          return '<div class="dm-tpl-card" onclick="DynamicMaintenanceUI.openTemplate(\'' + esc(t._id) + '\')">' +
            '<button type="button" class="dm-tpl-del" title="Supprimer ce modèle" onclick="event.stopPropagation();DynamicMaintenanceUI.deleteTemplate(\'' + esc(t._id) + '\',\'' + esc(t.name).replace(/'/g, '\\\'') + '\')">×</button>' +
            '<div style="display:flex;align-items:center;gap:8px">' +
              '<span style="width:32px;height:32px;border-radius:9px;background:rgba(79,70,229,.12);color:#4f46e5;display:inline-flex;align-items:center;justify-content:center;font-size:14px"><i class="fa-solid ' + esc(t.icon || 'fa-wrench') + '"></i></span>' +
              '<div style="min-width:0;padding-right:18px"><div style="font-weight:900;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(t.name) + '</div>' +
              '<div style="font-size:10px;color:var(--text-muted)">' + esc(t.category || 'IA') + ' · ' + (t.fields ? t.fields.length : 0) + ' champs · v' + (t.version || 1) + '</div></div>' +
            '</div>' +
            '<div style="font-size:10.5px;color:var(--text-secondary);line-height:1.35">' + esc((t.fields || []).slice(0, 4).map(function (f) { return f.label; }).join(' · ')) + '</div>' +
            '<div style="font-size:10px;color:#059669;font-weight:800;margin-top:auto">⚡ ' + (t.usageCount || 0) + ' enregistrement(s) · Ouvrir →</div>' +
          '</div>';
        }).join('') + '</div>'
      : '<div style="padding:18px;text-align:center;border:1.5px dashed var(--border,#cbd5e1);border-radius:12px;color:var(--text-muted);font-size:12px">Aucun modèle encore enregistré — tapez <b>Pneu</b>, <b>Batterie</b>, <b>Turbo</b> ou <b>Injecteur</b> ci-dessus pour que l\'IA crée votre premier formulaire sur-mesure !</div>';

    var recRows = S.records.length
      ? '<div class="dm-tbl-w"><table class="dm-tbl"><thead><tr><th>Date</th><th>Camion</th><th>Pièce / Type</th><th>Détails (Côté, Réf, S/N, Dimensions…)</th><th>Km / Coût</th><th>Photo</th></tr></thead><tbody>' +
        S.records.map(function (r) {
          var p0 = (Array.isArray(r.parts) && r.parts[0]) || {};
          var cf = p0.customFields || {};
          var pills = Object.keys(cf).map(function (k) {
            return '<span class="dm-kv-pill">' + esc(k.replace(/_/g, ' ')) + ': ' + esc(cf[k]) + '</span>';
          }).join('') || esc(r.description || '—');
          var photoCell = p0.attachmentPhoto
            ? '<img src="' + p0.attachmentPhoto + '" style="width:42px;height:42px;object-fit:cover;border-radius:7px;cursor:pointer;border:1px solid #cbd5e1" onclick="window.open(this.src,\'_blank\')">'
            : '<span style="color:var(--text-muted)">—</span>';
          return '<tr>' +
            '<td style="white-space:nowrap">' + esc(fmtDate(r.date)) + '</td>' +
            '<td><b>🚛 ' + esc(r.truckName) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(r.location || '') + '</div></td>' +
            '<td><b>' + esc(r.type) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(r.technician || '') + '</div></td>' +
            '<td>' + pills + (r.note ? '<div style="font-size:10.5px;color:var(--text-muted);margin-top:3px">📝 ' + esc(r.note) + '</div>' : '') + '</td>' +
            '<td style="white-space:nowrap">' + (r.odometer ? Number(r.odometer).toLocaleString('fr-FR') + ' km' : '—') + (r.cost ? '<div style="color:#059669;font-weight:800">' + Number(r.cost).toLocaleString('fr-FR') + ' DA</div>' : '') + '</td>' +
            '<td>' + photoCell + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>'
      : '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12px">Aucune intervention enregistrée pour ce filtre.</div>';

    mount.innerHTML =
      '<div class="dm-wrap">' +
        '<div class="dm-hero">' +
          '<div style="font-size:16px;font-weight:900;display:flex;align-items:center;gap:9px"><i class="fa-solid fa-brain" style="color:#a5b4fc"></i> Maintenance Intelligente Adaptative (IA)</div>' +
          '<div style="font-size:12px;color:#e0e7ff;margin-top:4px">Tapez n\'importe quelle pièce (<b>Pneu</b>, <b>Batterie</b>, <b>Turbo</b>, <b>Injecteur</b>, <b>Disque embrayage</b>…) : l\'IA génère un modal adapté (côté Gauche/Droite, dimensions, Réf, N° Série S/N…) et enrichit votre base de données !</div>' +
          '<div class="dm-gen-row">' +
            '<input id="dmGenInput" class="dm-gen-inp" type="text" placeholder="Ex: Pneu, Batterie, Turbo, Injecteur, Plaquettes de frein, Radiateur…" onkeydown="if(event.key===\'Enter\')DynamicMaintenanceUI.generate()">' +
            '<button type="button" class="dm-btn-ai" onclick="DynamicMaintenanceUI.generate()"' + (S.generating ? ' disabled' : '') + '>' +
              (S.generating ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Génération IA…' : '<i class="fa-solid fa-wand-magic-sparkles"></i> Ouvrir / Créer Modal IA') +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div style="font-size:13px;font-weight:900;margin-bottom:8px;color:var(--text-primary)">📦 Catalogue des Modales Apprises (' + S.templates.length + ') — Ouverture instantanée</div>' +
          tplCards +
        '</div>' +
        '<div class="dm-hist-box">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<b style="font-size:13.5px">📋 Historique Permanent Pièces &amp; N° Série (' + S.records.length + ')</b>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<input type="text" value="' + esc(S.histQuery) + '" placeholder="Rechercher camion, S/N, Réf, marque…" onchange="DynamicMaintenanceUI.setSearch(this.value)" onkeydown="if(event.key===\'Enter\')DynamicMaintenanceUI.setSearch(this.value)" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:12px;min-width:210px">' +
              '<select onchange="DynamicMaintenanceUI.setSlug(this.value)" style="padding:6px 9px;border-radius:8px;border:1px solid var(--border);background:var(--bg-deep);color:var(--text-primary);font-size:12px">' +
                '<option value="">Toutes pièces</option>' +
                S.templates.map(function (t) { return '<option value="' + esc(t.slug) + '"' + (S.histSlug === t.slug ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') +
              '</select>' +
              '<button type="button" onclick="DynamicMaintenanceUI.refresh()" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);cursor:pointer"><i class="fa-solid fa-rotate"></i></button>' +
            '</div>' +
          '</div>' +
          recRows +
        '</div>' +
      '</div>';
  }

  window.DynamicMaintenanceUI = {
    mount: function () { renderSection(); loadAll(); },
    refresh: loadAll,
    generate: function (q, truckName) { generateOrOpen(q, truckName); },
    open: function (componentName, truckName) { generateOrOpen(componentName, truckName); },
    openTemplate: openTemplateById,
    refine: refineActiveTemplate,
    deleteTemplate: deleteTemplate,
    onTruckChange: onTruckSelectChange,
    onPhotoChange: onPhotoChange,
    submit: submitRecord,
    closeModal: closeModal,
    setSearch: function (q) { S.histQuery = String(q || '').trim(); loadHistoryOnly(); },
    setSlug: function (sl) { S.histSlug = sl || ''; loadHistoryOnly(); }
  };
})();

/* ═══════════════════════════════════════════════════════════════════
   Maintenance — Atelier Biskra : Phase 5
   PDF « Bon de réparation » (BR-YYYY-####) + export Excel du suivi.
   100 % côté navigateur : jsPDF + autoTable + ExcelJS (déjà chargés
   dans index.html). Aucun coût affiché (décision Q7).
   Expose window.AtelierExport = { pdf(id), xlsx() }.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STATUS_LABEL = {
    ouvert: 'Ouvert', en_cours: 'En cours', en_attente_piece: 'En attente pièce', termine: 'Terminé'
  };
  var STATUS_RGB = {
    ouvert: [56, 189, 248], en_cours: [245, 158, 11], en_attente_piece: [167, 139, 250], termine: [16, 185, 129]
  };
  var KIND_LABEL = { camion: 'Camion', remorque: 'Remorque', vehicule: 'Véhicule léger' };
  var DAY = 86400000;
  var COMPANY = 'DOUROUB EL DJAZAIR';

  function toast(msg, type) {
    if (typeof window.showToast === 'function') window.showToast(msg, type || 'info');
    else console.log('[AtelierExport] ' + msg);
  }
  function baseUrl() {
    try { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
    catch (e) { return ''; }
  }
  async function fetchBon(id) {
    var res = await fetch(baseUrl() + '/api/atelier/bons/' + encodeURIComponent(id));
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || ('Erreur ' + res.status));
    return data;
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtDate(d) {
    if (!d) return '-';
    var x = new Date(d);
    if (isNaN(x)) return '-';
    return pad(x.getDate()) + '/' + pad(x.getMonth() + 1) + '/' + x.getFullYear();
  }
  function fmtDateTime(d) {
    if (!d) return '-';
    var x = new Date(d);
    if (isNaN(x)) return '-';
    return fmtDate(x) + ' ' + pad(x.getHours()) + ':' + pad(x.getMinutes());
  }
  function daysOpen(b) {
    var end = b.closedAt ? new Date(b.closedAt) : new Date();
    return Math.max(0, (end - new Date(b.openedAt)) / DAY);
  }
  function fmtDays(n) {
    n = Number(n) || 0;
    return n < 1 ? Math.round(n * 24) + ' h' : n.toFixed(1).replace('.0', '') + ' j';
  }
  function who() { try { return localStorage.getItem('fleetUserName') || ''; } catch (e) { return ''; } }
  function safeName(s) { return String(s || '').replace(/[^A-Za-z0-9._-]+/g, '_'); }

  function getJsPDF() {
    if (window.jspdf && window.jspdf.jsPDF) return window.jspdf.jsPDF;
    if (window.jsPDF) return window.jsPDF;
    return null;
  }

  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1500);
  }

  // ───────────────────────── PDF ─────────────────────────
  function drawHeader(doc, b) {
    var W = doc.internal.pageSize.getWidth();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, W, 30, 'F');
    doc.setFillColor(245, 158, 11);
    doc.rect(0, 30, W, 1.4, 'F');
    doc.setTextColor(245, 158, 11);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text(COMPANY, 14, 13);
    doc.setTextColor(203, 213, 225);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text('Atelier Biskra - Suivi des réparations', 14, 20);
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
    doc.text('BON DE RÉPARATION', W - 14, 13, { align: 'right' });
    doc.setFontSize(12); doc.setTextColor(245, 158, 11);
    doc.text(String(b.ref || ''), W - 14, 21, { align: 'right' });
  }

  function drawFooters(doc, b) {
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    var total = doc.internal.getNumberOfPages();
    for (var i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.2);
      doc.line(14, H - 12, W - 14, H - 12);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 116, 139);
      doc.text(String(b.ref || '') + '  -  Imprimé le ' + fmtDateTime(new Date()) + (who() ? ' par ' + who() : ''), 14, H - 7);
      doc.text('Page ' + i + ' / ' + total, W - 14, H - 7, { align: 'right' });
    }
  }

  function buildPdf(b) {
    var JsPDF = getJsPDF();
    if (!JsPDF) throw new Error('jsPDF non chargé (vérifiez la connexion internet)');
    var doc = new JsPDF({ unit: 'mm', format: 'a4' });
    if (typeof doc.autoTable !== 'function') throw new Error('Plugin autoTable non chargé');
    var W = doc.internal.pageSize.getWidth();
    var v = b.vehicle || {}, lines = b.lines || [];

    drawHeader(doc, b);

    // Statut + durée
    var rgb = STATUS_RGB[b.status] || [100, 116, 139];
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.roundedRect(14, 36, 46, 8, 2, 2, 'F');
    doc.setTextColor(15, 23, 42); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    doc.text((STATUS_LABEL[b.status] || b.status || '').toUpperCase(), 37, 41.4, { align: 'center' });
    doc.setTextColor(71, 85, 105); doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text((b.closedAt ? 'Durée d\'immobilisation : ' : 'Ouvert depuis : ') + fmtDays(daysOpen(b)), W - 14, 41.4, { align: 'right' });

    // Bloc véhicule / panne
    var info = [
      ['Véhicule', v.name || '-', 'Immatriculation', v.plate || '-'],
      ['Type', KIND_LABEL[v.kind] || '-', 'Châssis', v.chassis || '-'],
      ['Km à l\'entrée', v.kmAtEntry ? Number(v.kmAtEntry).toLocaleString('fr-FR') + ' km' : '-', 'Remorque attelée', v.attachedTrailer || '-'],
      ['Type de panne', b.panneType || '-', 'Date d\'ouverture', fmtDateTime(b.openedAt)],
      ['Créé par', b.createdBy || '-', 'Date de clôture', b.closedAt ? fmtDateTime(b.closedAt) : '-']
    ];
    doc.autoTable({
      startY: 49, body: info, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, lineColor: [203, 213, 225], lineWidth: 0.2, textColor: [15, 23, 42] },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 32 },
        1: { cellWidth: 56 },
        2: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 36 },
        3: { cellWidth: 58 }
      },
      margin: { left: 14, right: 14 }
    });
    var y = doc.lastAutoTable.finalY + 6;

    // Description
    if (b.description) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(180, 83, 9);
      doc.text('Description / symptômes', 14, y);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(30, 41, 59);
      var wrapped = doc.splitTextToSize(String(b.description), W - 28);
      doc.text(wrapped, 14, y + 5);
      y += 5 + wrapped.length * 4.2 + 4;
    }

    // Interventions & pièces
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(180, 83, 9);
    doc.text('Interventions & pièces', 14, y);
    var rows = lines.length ? lines.map(function (l, i) {
      var p = l.piece || {}, it = l.intervenant || {};
      return [
        String(i + 1),
        (l.intervention || '-') + (l.isVidange ? ' (vidange)' : ''),
        it.name ? it.name + (it.type === 'externe' ? ' (ext.)' : ' (int.)') : '-',
        p.designation || '-',
        p.ref || '-',
        p.sn || '-',
        p.designation ? String(p.qty || 1) : '-'
      ];
    }) : [['-', 'Aucune intervention enregistrée', '', '', '', '', '']];
    doc.autoTable({
      startY: y + 2,
      head: [['#', 'Intervention', 'Intervenant', 'Pièce', 'Référence', 'N° série', 'Qté']],
      body: rows, theme: 'striped',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: [15, 23, 42], valign: 'middle' },
      headStyles: { fillColor: [15, 23, 42], textColor: [245, 158, 11], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 6: { cellWidth: 11, halign: 'center' } },
      margin: { left: 14, right: 14, bottom: 18 }
    });
    y = doc.lastAutoTable.finalY + 6;

    // Historique des statuts
    var hist = b.statusHistory || [];
    if (hist.length) {
      if (y > 235) { doc.addPage(); drawHeader(doc, b); y = 40; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(180, 83, 9);
      doc.text('Historique', 14, y);
      doc.autoTable({
        startY: y + 2,
        head: [['Statut', 'Date', 'Par']],
        body: hist.map(function (h) { return [STATUS_LABEL[h.status] || h.status || '-', fmtDateTime(h.at), h.by || '-']; }),
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.8, lineColor: [226, 232, 240], lineWidth: 0.2, textColor: [15, 23, 42] },
        headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
        margin: { left: 14, right: 14, bottom: 18 }
      });
      y = doc.lastAutoTable.finalY + 8;
    }

    // Signatures
    var H = doc.internal.pageSize.getHeight();
    if (y > H - 55) { doc.addPage(); drawHeader(doc, b); y = 42; }
    var boxW = (W - 28 - 10) / 3, labels = ['Méthodiste', 'Intervenant', 'Responsable'];
    doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.3);
    labels.forEach(function (lb, i) {
      var x = 14 + i * (boxW + 5);
      doc.rect(x, y, boxW, 28);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(71, 85, 105);
      doc.text(lb, x + 3, y + 5);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(148, 163, 184);
      doc.text('Date, nom et signature', x + 3, y + 25);
    });

    drawFooters(doc, b);
    return doc;
  }

  async function pdf(idOrBon) {
    try {
      var b = (idOrBon && typeof idOrBon === 'object') ? idOrBon : await fetchBon(idOrBon);
      var doc = buildPdf(b);
      doc.save('Bon_' + safeName(b.ref) + '_' + safeName((b.vehicle || {}).plate || (b.vehicle || {}).name) + '.pdf');
      toast('PDF ' + b.ref + ' généré', 'success');
    } catch (e) {
      console.error('[AtelierExport] pdf', e);
      toast('PDF impossible : ' + e.message, 'error');
    }
  }

  // ───────────────────────── EXCEL ─────────────────────────
  function styleSheet(ws, widths) {
    ws.columns.forEach(function (c, i) { c.width = widths[i] || 16; });
    var head = ws.getRow(1);
    head.height = 22;
    head.eachCell(function (cell) {
      cell.font = { bold: true, color: { argb: 'FFF59E0B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (ws.rowCount > 1) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  }

  async function xlsx() {
    try {
      if (typeof ExcelJS === 'undefined') throw new Error('ExcelJS non chargé (vérifiez la connexion internet)');
      var bons;
      if (window.AtelierUI && typeof window.AtelierUI.getFiltered === 'function') bons = window.AtelierUI.getFiltered();
      if (!bons || !bons.length) {
        var res = await fetch(baseUrl() + '/api/atelier/bons?status=all&limit=5000');
        if (!res.ok) throw new Error('Erreur ' + res.status);
        bons = await res.json();
      }
      if (!bons.length) { toast('Aucun bon à exporter', 'warning'); return; }

      var lateDays = (window.AtelierUI && typeof window.AtelierUI.getLateDays === 'function' && window.AtelierUI.getLateDays()) || 3;
      var wb = new ExcelJS.Workbook();
      wb.creator = COMPANY; wb.created = new Date();

      var ws = wb.addWorksheet('Bons');
      ws.addRow(['Réf', 'Type', 'Véhicule', 'Immatriculation', 'Châssis', 'Km entrée', 'Remorque', 'Panne', 'Description',
        'Interventions', 'Intervenants', 'Pièces', 'Statut', 'Ouvert le', 'Terminé le', 'Durée (jours)', 'En retard', 'Vidange remise à zéro', 'Créé par']);
      bons.forEach(function (b) {
        var v = b.vehicle || {}, lines = b.lines || [];
        var uniq = function (arr) { return arr.filter(function (x, i) { return x && arr.indexOf(x) === i; }); };
        var d = daysOpen(b);
        ws.addRow([
          b.ref, KIND_LABEL[v.kind] || '', v.name || '', v.plate || '', v.chassis || '', v.kmAtEntry || '', v.attachedTrailer || '',
          b.panneType || '', b.description || '',
          uniq(lines.map(function (l) { return l.intervention; })).join(', '),
          uniq(lines.map(function (l) { return (l.intervenant || {}).name; })).join(', '),
          lines.map(function (l) { return (l.piece || {}).designation; }).filter(Boolean).join(', '),
          STATUS_LABEL[b.status] || b.status,
          b.openedAt ? new Date(b.openedAt) : '', b.closedAt ? new Date(b.closedAt) : '',
          Math.round(d * 10) / 10,
          (b.status !== 'termine' && d > lateDays) ? 'Oui' : '',
          b.vidangeReset ? 'Oui' : '', b.createdBy || ''
        ]);
      });
      styleSheet(ws, [15, 14, 22, 16, 20, 11, 16, 22, 34, 30, 24, 30, 16, 17, 17, 12, 10, 12, 14]);
      ws.getColumn(14).numFmt = 'dd/mm/yyyy hh:mm';
      ws.getColumn(15).numFmt = 'dd/mm/yyyy hh:mm';
      ws.getColumn(6).numFmt = '#,##0';

      var wl = wb.addWorksheet('Interventions & pièces');
      wl.addRow(['Réf bon', 'Immatriculation', 'Véhicule', 'Panne', 'Statut', 'Intervention', 'Vidange', 'Intervenant', 'Interne / Externe',
        'Pièce', 'Famille', 'Référence', 'N° série', 'Qté', 'Source', 'Ouvert le']);
      bons.forEach(function (b) {
        var v = b.vehicle || {};
        (b.lines || []).forEach(function (l) {
          var p = l.piece || {}, it = l.intervenant || {};
          wl.addRow([
            b.ref, v.plate || '', v.name || '', b.panneType || '', STATUS_LABEL[b.status] || b.status,
            l.intervention || '', l.isVidange ? 'Oui' : '', it.name || '', it.name ? (it.type === 'externe' ? 'Externe' : 'Interne') : '',
            p.designation || '', p.family || '', p.ref || '', p.sn || '', p.designation ? (p.qty || 1) : '',
            p.designation ? (p.source === 'erp' ? 'ERP' : 'Externe') : '', b.openedAt ? new Date(b.openedAt) : ''
          ]);
        });
      });
      styleSheet(wl, [15, 16, 22, 22, 16, 26, 9, 22, 12, 28, 16, 16, 20, 7, 10, 17]);
      wl.getColumn(16).numFmt = 'dd/mm/yyyy hh:mm';

      var buf = await wb.xlsx.writeBuffer();
      var stamp = new Date();
      var fname = 'Atelier_Biskra_' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) + '.xlsx';
      download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fname);
      toast('Excel exporté (' + bons.length + ' bon' + (bons.length > 1 ? 's' : '') + ')', 'success');
    } catch (e) {
      console.error('[AtelierExport] xlsx', e);
      toast('Export Excel impossible : ' + e.message, 'error');
    }
  }

  window.AtelierExport = { pdf: pdf, xlsx: xlsx };
})();

/* ═══════════════════════════════════════════════════════════════════
   UNIVERSAL RECURRING RULES & THEORETICAL-VS-ACTUAL ANOMALY ENGINE UI
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var R = { data: null, loading: false, cat: 'maintenance_hub', context: 'maintenance', sub: 'alerts', search: '', targetMount: 'recurringRulesMount', allTrucks: [], modal: null };
  var TRIG_META = {
    km: { unit: 'km', short: 'km', icon: '🛣️', ctx: 'both', btnLabel: '🛣️ Distance (km)', defInt: 70000, defWarn: 3500, quick: [10000, 25000, 45000, 70000, 100000], qPrefix: 'Tous les ', hint: 'Compte les kilomètres GPS parcourus depuis le dernier changement.' },
    days: { unit: 'jours', short: 'j', icon: '⏱️', ctx: 'both', btnLabel: '⏱️ Temps (jours)', defInt: 15, defWarn: 3, quick: [7, 15, 30, 90, 180, 365], qPrefix: 'Tous les ', hint: 'Compte les jours écoulés (ex: graissage tous les 15 j, CT tous les 180 j, assurance 365 j).' },
    fuel_liters: { unit: 'Litres (L)', short: 'L', icon: '⛽', ctx: 'maintenance', btnLabel: '⛽ Gasoil (L)', defInt: 10000, defWarn: 800, quick: [3000, 5000, 10000, 20000], qPrefix: 'Tous les ', hint: 'Cumule les litres de gasoil détectés (ex: changer filtre gasoil chaque 10 000 L).' },
    refill_count: { unit: 'pleins', short: 'pleins', icon: '🧾', ctx: 'maintenance', btnLabel: '🧾 Nb Pleins', defInt: 20, defWarn: 2, quick: [5, 10, 20, 50], qPrefix: 'Tous les ', hint: 'Compte le nombre de pleins gasoil détectés depuis le dernier contrôle.' },
    maint_count: { unit: 'interventions', short: 'interv.', icon: '🔧', ctx: 'maintenance', btnLabel: '🔧 Nb Pannes / Atelier', defInt: 3, defWarn: 1, quick: [2, 3, 5, 10], qPrefix: 'Dès ', hint: 'Alerte d\'audit technique dès qu\'un camion cumule X pannes ou passages atelier.' },
    idle_hours: { unit: 'heures d\'arrêt', short: 'h', icon: '⏳', ctx: 'both', btnLabel: '⏳ Heures Arrêt', defInt: 100, defWarn: 15, quick: [24, 50, 100, 200], qPrefix: 'Dès ', hint: 'Cumule les heures de stationnement/attente en zones GPS depuis la dernière vérification.' },
    zone_visits: { unit: 'visites', short: 'visites', icon: '📍', ctx: 'transport', btnLabel: '📍 Visites Zone / Site', defInt: 10, defWarn: 2, quick: [3, 5, 10, 20, 30], qPrefix: 'Toutes les ', hint: 'Compte combien de fois chaque camion entre dans un lieu/client précis (ex: Guedila, Biskra).' },
    missions: { unit: 'missions', short: 'missions', icon: '🚛', ctx: 'transport', btnLabel: '🚛 Nb Missions', defInt: 10, defWarn: 2, quick: [3, 5, 10, 20], qPrefix: 'Toutes les ', hint: 'Compte chaque mission effectuée : alerte automatique dès la Xème mission (ex: check après 10 missions).' },
    speed_violations: { unit: 'excès de vitesse', short: 'excès', icon: '🚨', ctx: 'transport', btnLabel: '🚨 Excès Vitesse', defInt: 5, defWarn: 1, quick: [3, 5, 10, 15], qPrefix: 'Dès ', hint: 'Compte les excès de vitesse GPS pour déclencher un avertissement ou recyclage chauffeur.' }
  };
  var RULE_PRESETS = [
    { ctx: 'maintenance', name: 'Changement Pneus', icon: '🛞', category: 'maintenance', triggerType: 'km', intervalValue: 70000, warnBefore: 3500, notes: 'Usure pneus & parallélisme' },
    { ctx: 'maintenance', name: 'Plaquettes de Frein', icon: '🛑', category: 'maintenance', triggerType: 'km', intervalValue: 45000, warnBefore: 2500, notes: 'Contrôle disques & plaquettes' },
    { ctx: 'maintenance', name: 'Graissage Châssis', icon: '🧴', category: 'maintenance', triggerType: 'days', intervalValue: 15, warnBefore: 3, notes: 'Graissage sellette, pivots & croisillons' },
    { ctx: 'maintenance', name: 'Filtre Gasoil / Décanteur', icon: '⛽', category: 'fuel', triggerType: 'fuel_liters', intervalValue: 10000, warnBefore: 800, notes: 'Changement filtre gasoil selon litres consommés' },
    { ctx: 'maintenance', name: 'Audit après 3 Pannes', icon: '🔧', category: 'maintenance', triggerType: 'maint_count', intervalValue: 3, warnBefore: 1, notes: 'Diagnostic approfondi après 3 interventions atelier' },
    { ctx: 'maintenance', name: 'Filtre à Air', icon: '💨', category: 'maintenance', triggerType: 'km', intervalValue: 25000, warnBefore: 2000, notes: 'Remplacement filtre à air moteur' },
    { ctx: 'transport', name: 'Suivi Visites Zone / Client', icon: '📍', category: 'zones', triggerType: 'zone_visits', intervalValue: 10, warnBefore: 2, notes: 'Compteur d\'accès à un site/client précis' },
    { ctx: 'transport', name: 'Contrôle Technique', icon: '📄', category: 'papers', triggerType: 'days', intervalValue: 180, warnBefore: 15, notes: 'Renouvellement semestriel obligatoire' },
    { ctx: 'transport', name: 'Assurance Flotte', icon: '🛡️', category: 'transport', triggerType: 'days', intervalValue: 365, warnBefore: 20, notes: 'Renouvellement annuel assurance' },
    { ctx: 'transport', name: 'Alerte Excès de Vitesse', icon: '🚨', category: 'transport', triggerType: 'speed_violations', intervalValue: 5, warnBefore: 1, notes: 'Avertissement sécurité dès 5 excès détectés' },
    { ctx: 'transport', name: 'Check Sécurité 10 Missions', icon: '🚛', category: 'transport', triggerType: 'missions', intervalValue: 10, warnBefore: 2, notes: 'Inspection châssis & bâche toutes les 10 missions' }
  ];
  var NOTIF_OPTS = [
    { id: 'app', label: '🔔 Alerte App (Badge & Pop-up)', desc: 'Affiché dans le tableau & cloche' },
    { id: 'email', label: '📧 Email Automatique', desc: 'Envoi par mail dès pré-alerte / retard' },
    { id: 'ai', label: '🤖 Assistant Douroub AI', desc: 'Signalé dans le briefing & chat IA' },
    { id: 'anomaly', label: '⚠️ Alerte Anomalie', desc: 'Usure prématurée ou dépassement norme' }
  ];
  function apiBase() { return (typeof CONFIG !== 'undefined' && CONFIG.BACKEND_URL) ? CONFIG.BACKEND_URL : ''; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function fmtN(n) { return (n === null || n === undefined || n === '') ? '—' : Number(n).toLocaleString('fr-FR'); }
  function fmtD(d) { if (!d) return '—'; try { return new Date(d).toLocaleDateString('fr-FR'); } catch (_) { return '—'; } }
  function trigLabel(t) {
    return ({ km: 'Kilométrage (km)', days: 'Calendrier (jours)', fuel_liters: 'Gasoil consommé (L)', refill_count: 'Nb de pleins', missions: 'Nb de missions' })[t] || t;
  }
  function catLabel(c) {
    return ({ maintenance: '🔧 Maintenance', transport: '🚛 Transport', zones: '📍 Visites Zones', papers: '📄 Papiers', fuel: '⛽ Carburant' })[c] || c;
  }
  function ensureModalCss() {
    if (document.getElementById('rrUiCss')) return;
    var s = document.createElement('style'); s.id = 'rrUiCss';
    s.textContent =
      '#rrModalOverlay .rr-box{background:#0f172a;color:#f1f5f9;border:1px solid #334155}' +
      '#rrModalOverlay .rr-panel{background:#1e293b;border:1px solid #334155;color:#f1f5f9}' +
      '#rrModalOverlay .rr-inp{background:#1e293b !important;color:#f8fafc !important;border:1.5px solid #475569 !important}' +
      '#rrModalOverlay .rr-btn-sec{background:#1e293b !important;color:#e2e8f0 !important;border:1.5px solid #475569 !important}' +
      '#rrModalOverlay .rr-btn-sec:hover{border-color:#60a5fa !important}' +
      '#rrModalOverlay .rr-btn-on{background:linear-gradient(135deg,#1e3a8a,#2563eb) !important;color:#ffffff !important;border:1.5px solid #2563eb !important}' +
      ':root[data-theme="light"] #rrModalOverlay .rr-box{background:#ffffff;color:#0f172a;border:1px solid #cbd5e1}' +
      ':root[data-theme="light"] #rrModalOverlay .rr-panel{background:#f8fafc;border:1px solid #cbd5e1;color:#0f172a}' +
      ':root[data-theme="light"] #rrModalOverlay .rr-inp{background:#ffffff !important;color:#0f172a !important;border:1.5px solid #cbd5e1 !important}' +
      ':root[data-theme="light"] #rrModalOverlay .rr-btn-sec{background:#f8fafc !important;color:#0f172a !important;border:1.5px solid #cbd5e1 !important}' +
      ':root[data-theme="light"] #rrModalOverlay .rr-btn-sec:hover{background:#eff6ff !important;border-color:#2563eb !important}' +
      ':root[data-theme="light"] .rr-root-btn{background:#ffffff !important;color:#0f172a !important;border:1.5px solid #cbd5e1 !important}' +
      ':root[data-theme="light"] .rr-root-btn.on{background:linear-gradient(135deg,#1e3a8a,#2563eb) !important;color:#ffffff !important;border-color:#1d4ed8 !important}';
    document.head.appendChild(s);
  }
  function anomBadge(st) {
    if (st === 'early_anomaly') return '<span style="background:rgba(239,68,68,.14);color:#dc2626;padding:3px 9px;border-radius:999px;font-weight:800;font-size:11px">🔴 Usure prématurée</span>';
    if (st === 'late_anomaly') return '<span style="background:rgba(245,158,11,.15);color:#d97706;padding:3px 9px;border-radius:999px;font-weight:800;font-size:11px">🟠 Retard norme</span>';
    if (st === 'normal') return '<span style="background:rgba(16,185,129,.14);color:#059669;padding:3px 9px;border-radius:999px;font-weight:800;font-size:11px">🟢 Conforme</span>';
    return '<span style="background:rgba(100,116,139,.14);color:#475569;padding:3px 9px;border-radius:999px;font-weight:700;font-size:11px">📌 Référence</span>';
  }
  function notify(msg, type) {
    if (window.ui && typeof window.ui.showToast === 'function') window.ui.showToast(msg, type || 'info');
    else alert(msg);
  }
  function fleetTrucks() {
    var byId = {};
    var add = function (t) {
      if (!t) return;
      var id = String(t.id || t.deviceId || '');
      var nm = String(t.name || t.truckName || id).trim();
      if (!id && !nm) return;
      var key = id || nm;
      if (!byId[key]) byId[key] = { id: id || nm, name: nm, driver: t.driverName || '', odometer: Math.round(Number(t.odometer || t.manualOdometer) || 0) };
      else {
        if (!byId[key].driver && t.driverName) byId[key].driver = t.driverName;
        if (!byId[key].odometer && (t.odometer || t.manualOdometer)) byId[key].odometer = Math.round(Number(t.odometer || t.manualOdometer) || 0);
      }
    };
    (R.allTrucks || []).forEach(add);
    if (window.ui && Array.isArray(window.ui.trucks)) window.ui.trucks.forEach(add);
    if (window.app && Array.isArray(window.app.trucks)) window.app.trucks.forEach(add);
    return Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'fr', { numeric: true }); });
  }
  async function ensureTrucksLoaded() {
    if (R.allTrucks && R.allTrucks.length) return;
    try {
      var res = await fetch(apiBase() + '/api/trucks/db');
      if (res.ok) {
        var list = await res.json();
        if (Array.isArray(list) && list.length) { R.allTrucks = list; return; }
      }
    } catch (_) {}
    try {
      var res2 = await fetch(apiBase() + '/api/trucks');
      if (res2.ok) {
        var j = await res2.json();
        var arr = Array.isArray(j) ? j : (j && typeof j === 'object' ? Object.keys(j).map(function (id) { var x = j[id] || {}; return Object.assign({ deviceId: id, truckName: x.name || id }, x); }) : []);
        if (arr.length) R.allTrucks = arr;
      }
    } catch (_) {}
  }
  function availableZones() {
    var set = {};
    ((R.data && R.data.availableZones) || []).forEach(function (z) { if (z) set[z] = true; });
    if (window.FLEET_CONFIG && Array.isArray(window.FLEET_CONFIG.CUSTOM_LOCATIONS)) {
      window.FLEET_CONFIG.CUSTOM_LOCATIONS.forEach(function (z) { if (z && z.name) set[String(z.name).trim()] = true; });
    }
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
  }

  async function load(mountId, ctx) {
    ensureModalCss();
    if (mountId) R.targetMount = mountId;
    if (ctx) {
      R.context = ctx;
      R.cat = ctx === 'transport' ? 'transport_hub' : 'maintenance_hub';
    }
    R.loading = true;
    render();
    try {
      var res = await fetch(apiBase() + '/api/recurring/status?category=' + encodeURIComponent(R.cat));
      var j = await res.json();
      if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
      R.data = j;
      var em = document.getElementById('mhTabEm_recurring');
      if (em && j.kpi) {
        var due = (j.kpi.overdueCount || 0) + (j.kpi.warningCount || 0);
        em.textContent = due ? String(due) : '';
        em.style.display = due ? '' : 'none';
        if (j.kpi.overdueCount > 0) em.classList.add('hot'); else em.classList.remove('hot');
      }
    } catch (e) {
      R.data = { error: e.message };
    } finally {
      R.loading = false;
      render();
    }
  }

  function render() {
    var el = document.getElementById(R.targetMount);
    if (!el) return;
    if (R.loading && !R.data) {
      el.innerHTML = '<div style="padding:28px;text-align:center;color:var(--text-muted)"><i class="fa-solid fa-spinner fa-spin"></i> Chargement du suivi récurrent…</div>';
      return;
    }
    var d = R.data || {};
    if (d.error) { el.innerHTML = '<div style="padding:16px;border-radius:12px;background:rgba(239,68,68,.1);color:#dc2626">❌ ' + esc(d.error) + '</div>'; return; }
    var rules = d.rules || [];
    var hasSysDefaults = rules.some(function (r) { return r.createdBy === 'System'; });
    var head = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px">' +
      '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
        '<button type="button" onclick="RecurringRulesUI.openRuleModal()" style="padding:8px 14px;border-radius:9px;border:none;background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;font-weight:800;font-size:12px;cursor:pointer"><i class="fa-solid fa-plus"></i> Créer une Règle</button>' +
        (rules.length ? '<button type="button" onclick="RecurringRulesUI.openLogModal()" style="padding:8px 14px;border-radius:9px;border:none;background:linear-gradient(135deg,#059669,#10b981);color:#fff;font-weight:800;font-size:12px;cursor:pointer"><i class="fa-solid fa-check-double"></i> Enregistrer Fait</button>' : '') +
        (rules.length ? '<button type="button" class="rr-root-btn" onclick="RecurringRulesUI.exportExcel()" style="padding:8px 12px;border-radius:9px;border:1.5px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-weight:700;font-size:12px;cursor:pointer"><i class="fa-solid fa-file-excel" style="color:#10b981"></i> Excel</button>' : '') +
        (hasSysDefaults ? '<button type="button" onclick="RecurringRulesUI.purgeDefaults()" style="padding:8px 12px;border-radius:9px;border:1px solid rgba(239,68,68,.35);background:rgba(239,68,68,.08);color:#dc2626;font-weight:700;font-size:12px;cursor:pointer" title="Supprimer les exemples créés automatiquement">🧹 Effacer exemples auto</button>' : '') +
        '<button type="button" onclick="if(window.FleetAIChat)FleetAIChat.openWithPrompt(\'Aide-moi à gérer mes règles récurrentes et vérifier les anomalies.\')" style="padding:8px 12px;border-radius:9px;border:none;background:linear-gradient(135deg,#7c3aed,#4f46e5);color:#fff;font-weight:700;font-size:12px;cursor:pointer"><i class="fa-solid fa-robot"></i> IA</button>' +
      '</div>' +
      (rules.length ? '<input id="rrSearchInput" placeholder="🔍 Filtrer camion ou règle…" value="' + esc(R.search) + '" oninput="RecurringRulesUI.setSearch(this.value)" style="padding:7px 12px;border-radius:8px;border:1.5px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-size:12px;min-width:210px">' : '') +
      '</div>';

    if (!rules.length) {
      el.innerHTML = head + '<div style="padding:34px 20px;text-align:center;background:var(--bg-elevated);border:1.5px dashed var(--border);border-radius:14px">' +
        '<div style="font-size:32px;margin-bottom:8px">🔁</div>' +
        '<div style="font-size:15px;font-weight:800;color:var(--text-primary);margin-bottom:4px">Aucune règle récurrente configurée</div>' +
        '<div style="font-size:12.5px;color:var(--text-muted);max-width:460px;margin:0 auto 14px">Créez uniquement les suivis qui vous intéressent (ex: Pneus tous les 70 000 km, Graissage tous les 15 jours, Visites d\'une zone…). Les compteurs démarrent à <b>0</b> dès la création (aucun faux retard !).</div>' +
        '<button type="button" onclick="RecurringRulesUI.openRuleModal()" style="padding:10px 20px;border-radius:10px;border:none;background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;font-weight:800;font-size:13px;cursor:pointer">➕ Créer ma première règle</button>' +
      '</div>';
      return;
    }

    var rulesStrip = '<div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;margin-bottom:12px">' + rules.map(function (r) {
      var tm = TRIG_META[r.triggerType] || TRIG_META.km;
      var rDue = (d.alerts || []).filter(function (a) { return a.ruleId === r.ruleId && a.status !== 'ok'; }).length;
      return '<div style="min-width:230px;flex:0 0 auto;background:var(--bg-elevated);border:1px solid var(--border);border-left:4px solid ' + esc(r.color || '#2563eb') + ';border-radius:11px;padding:10px 12px">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
          '<b style="font-size:12.5px;color:var(--text-primary)">' + esc(r.icon || '🔁') + ' ' + esc(r.name) + '</b>' +
          (rDue ? '<span style="background:#dc2626;color:#fff;padding:1px 7px;border-radius:999px;font-size:10px;font-weight:800">' + rDue + '</span>' : '<span style="background:#059669;color:#fff;padding:1px 7px;border-radius:999px;font-size:10px;font-weight:800">OK</span>') +
        '</div>' +
        '<div style="font-size:11px;color:var(--text-muted);margin:4px 0 8px">Tous les <b>' + fmtN(r.intervalValue) + ' ' + tm.short + '</b>' + (r.targetZoneName ? ' · 📍 ' + esc(r.targetZoneName) : '') + ' · ' + (r.scope === 'specific' ? ((r.truckNames || []).length + ' camion(s)') : 'Toute la flotte') + '</div>' +
        '<div style="display:flex;gap:5px">' +
          '<button type="button" onclick="RecurringRulesUI.openLogModal(\'' + esc(r.ruleId) + '\')" style="flex:1;padding:4px 8px;border-radius:6px;border:none;background:#059669;color:#fff;font-weight:700;font-size:11px;cursor:pointer">✓ Fait</button>' +
          '<button type="button" class="rr-root-btn" onclick="RecurringRulesUI.openRuleModal(\'' + esc(r.ruleId) + '\')" style="padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-surface);font-size:11px;cursor:pointer">✏️</button>' +
          '<button type="button" onclick="RecurringRulesUI.deleteRule(\'' + esc(r.ruleId) + '\')" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(239,68,68,.3);background:rgba(239,68,68,.08);color:#dc2626;font-size:11px;cursor:pointer">🗑️</button>' +
        '</div></div>';
    }).join('') + '</div>';

    var subBtn = function (v, l) {
      var on = R.sub === v;
      return '<button type="button" class="rr-root-btn' + (on ? ' on' : '') + '" onclick="RecurringRulesUI.setSub(\'' + v + '\')" style="padding:6px 13px;border-radius:9px;border:1.5px solid ' + (on ? '#1e3a8a' : 'var(--border)') + ';background:' + (on ? 'linear-gradient(135deg,#1e3a8a,#1d4ed8)' : 'var(--bg-surface)') + ';color:' + (on ? '#fff' : 'var(--text-primary)') + ';font-size:12px;font-weight:700;cursor:pointer">' + l + '</button>';
    };
    var tabs = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' +
      subBtn('alerts', '📋 Suivi par Camion (' + ((d.alerts || []).length) + ')') +
      subBtn('anomalies', '📊 Historique & Anomalies (' + ((d.logs || []).length) + ')') +
      '</div>';

    el.innerHTML = head + rulesStrip + tabs + '<div id="rrBodyWrap">' + renderSubBody(d) + '</div>';
  }
  function updateBodyOnly() {
    var b = document.getElementById('rrBodyWrap');
    if (b && R.data) b.innerHTML = renderSubBody(R.data);
  }
  async function purgeDefaults() {
    if (!confirm('Supprimer toutes les règles par défaut créées automatiquement ? (Vos propres règles sont conservées)')) return;
    var r = await fetch(apiBase() + '/api/recurring/purge-defaults', { method: 'POST' });
    var j = await r.json();
    if (!r.ok) return notify(j.error || 'Erreur', 'error');
    notify('🧹 ' + (j.deletedCount || 0) + ' règle(s) auto supprimée(s) !', 'success');
    load();
  }

  function renderSubBody(d) {
    var q = R.search.toLowerCase();
    var matchQ = function (txt) { return !q || String(txt || '').toLowerCase().indexOf(q) >= 0; };
    if (R.sub === 'alerts') {
      var list = (d.alerts || []).filter(function (a) { return matchQ(a.truckName + ' ' + a.ruleName + ' ' + a.driverName); });
      if (!list.length) return '<div style="padding:28px;text-align:center;color:var(--text-muted);background:var(--bg-elevated);border-radius:12px;border:1px solid var(--border)">Aucune alerte récurrente pour ce filtre.</div>';
      return '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px">' + list.slice(0, 120).map(function (a) {
        var clr = a.status === 'overdue' ? '#dc2626' : (a.status === 'warning' ? '#d97706' : '#059669');
        var pct = Math.min(100, Math.max(0, a.progressPct || 0));
        return '<div style="background:var(--bg-elevated);border:1px solid var(--border);border-left:4px solid ' + clr + ';border-radius:12px;padding:13px;display:flex;flex-direction:column;gap:8px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
            '<div style="font-weight:800;font-size:14px">' + esc(a.icon) + ' ' + esc(a.truckName) + ' <span style="font-weight:600;color:var(--text-muted);font-size:12px">· ' + esc(a.ruleName) + '</span></div>' +
            '<span style="background:' + clr + ';color:#fff;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:800">' + (a.status === 'overdue' ? 'DÉPASSÉ' : (a.status === 'warning' ? 'BIENTÔT' : 'OK')) + '</span>' +
          '</div>' +
          '<div style="height:7px;background:var(--border);border-radius:99px;overflow:hidden"><div style="height:100%;width:' + pct + '%;background:' + clr + '"></div></div>' +
          '<div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted)">' +
            '<span>Utilisé : <b style="color:var(--text-primary)">' + fmtN(a.usage) + ' / ' + fmtN(a.intervalValue) + ' ' + esc(a.unit) + '</b></span>' +
            '<span style="color:' + clr + ';font-weight:700">' + (a.remaining < 0 ? 'Retard +' + fmtN(Math.abs(a.remaining)) : 'Reste ' + fmtN(a.remaining)) + ' ' + esc(a.unit) + '</span>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--text-muted)">' +
            '<span>Dernier : ' + fmtD(a.lastDate) + (a.driverName ? ' · 👤 ' + esc(a.driverName) : '') + '</span>' +
            '<button onclick="RecurringRulesUI.openLogModal(\'' + esc(a.ruleId) + '\',\'' + esc(a.deviceId) + '\')" style="padding:5px 10px;border-radius:7px;border:none;background:#1d4ed8;color:#fff;font-weight:700;font-size:11px;cursor:pointer">✓ Enregistrer</button>' +
          '</div></div>';
      }).join('') + '</div>';
    }
    if (R.sub === 'anomalies') {
      var logs = (d.logs || []).filter(function (l) { return matchQ(l.truckName + ' ' + l.ruleName + ' ' + l.anomalyReason); });
      if (!logs.length) return '<div style="padding:28px;text-align:center;color:var(--text-muted);background:var(--bg-elevated);border-radius:12px;border:1px solid var(--border)">Aucun remplacement enregistré pour le moment. Cliquez sur <b>« Enregistrer Changement »</b> pour démarrer le suivi Théorique vs Réel.</div>';
      return '<div style="overflow-x:auto;background:var(--bg-elevated);border-radius:12px;border:1px solid var(--border)"><table style="width:100%;border-collapse:collapse;font-size:12px">' +
        '<thead><tr style="background:rgba(30,58,138,.08);text-align:left">' +
          '<th style="padding:10px">Date</th><th style="padding:10px">Camion</th><th style="padding:10px">Règle</th>' +
          '<th style="padding:10px">Théorique</th><th style="padding:10px">Réel</th><th style="padding:10px">Écart</th>' +
          '<th style="padding:10px">Statut Anomalie</th><th style="padding:10px">Analyse & Note</th><th style="padding:10px">Coût</th><th style="padding:10px"></th>' +
        '</tr></thead><tbody>' + logs.map(function (l) {
          var u = l.triggerType === 'km' ? 'km' : (l.triggerType === 'days' ? 'j' : (l.triggerType === 'fuel_liters' ? 'L' : l.triggerType));
          var vStr = l.variancePct !== null && l.variancePct !== undefined ? ((l.variancePct >= 0 ? '+' : '') + l.variancePct + '% (' + (l.variance >= 0 ? '+' : '') + fmtN(l.variance) + ' ' + u + ')') : '—';
          return '<tr style="border-top:1px solid var(--border)">' +
            '<td style="padding:9px;white-space:nowrap">' + fmtD(l.date) + '</td>' +
            '<td style="padding:9px;font-weight:800">' + esc(l.truckName) + '</td>' +
            '<td style="padding:9px;font-weight:700">' + esc(l.ruleName) + '</td>' +
            '<td style="padding:9px">' + fmtN(l.theoreticalTarget) + ' ' + u + '</td>' +
            '<td style="padding:9px;font-weight:800">' + (l.actualDelta !== null && l.actualDelta !== undefined ? fmtN(l.actualDelta) + ' ' + u : fmtN(l.actualMetricValue) + ' ' + u) + '</td>' +
            '<td style="padding:9px;font-weight:700;color:' + (l.anomalyStatus === 'early_anomaly' ? '#dc2626' : (l.anomalyStatus === 'late_anomaly' ? '#d97706' : '#059669')) + '">' + vStr + '</td>' +
            '<td style="padding:9px">' + anomBadge(l.anomalyStatus) + '</td>' +
            '<td style="padding:9px;max-width:260px;font-size:11px;color:var(--text-muted)">' + esc(l.anomalyReason) + (l.note ? '<br><i>' + esc(l.note) + '</i>' : '') + '</td>' +
            '<td style="padding:9px;white-space:nowrap">' + (l.cost ? fmtN(l.cost) + ' DA' : '—') + '</td>' +
            '<td style="padding:9px"><button onclick="RecurringRulesUI.deleteLog(\'' + esc(l.logId) + '\')" title="Supprimer cette ligne erronée" style="border:none;background:transparent;color:#dc2626;cursor:pointer;font-size:13px"><i class="fa-solid fa-trash"></i></button></td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';
    }
    var rules = (d.rules || []).filter(function (r) { return matchQ(r.name + ' ' + r.category + ' ' + r.notes); });
    return '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px">' + rules.map(function (r) {
      return '<div style="background:var(--bg-elevated);border:1px solid var(--border);border-top:4px solid ' + esc(r.color || '#3b82f6') + ';border-radius:12px;padding:14px">' +
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<div style="font-weight:800;font-size:14px">' + esc(r.icon || '🔁') + ' ' + esc(r.name) + '</div>' +
          '<span style="font-size:11px;font-weight:700;color:var(--text-muted)">' + catLabel(r.category) + '</span>' +
        '</div>' +
        '<div style="margin:8px 0;font-size:12px;color:var(--text-secondary)">' +
          '<div>Variable : <b>' + trigLabel(r.triggerType) + '</b> · Norme : <b>' + fmtN(r.intervalValue) + '</b></div>' +
          '<div>Alerte avant : <b>' + fmtN(r.warnBefore) + '</b> · Tolérance : <b>-' + (r.earlyTolerancePct || 20) + '% / +' + (r.lateTolerancePct || 10) + '%</b></div>' +
          '<div>Périmètre : <b>' + (r.scope === 'specific' ? (r.truckNames || []).join(', ') || 'Spécifique' : 'Toute la flotte') + '</b></div>' +
        '</div>' +
        (r.notes ? '<div style="font-size:11px;color:var(--text-muted);margin-bottom:10px">' + esc(r.notes) + '</div>' : '') +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button onclick="RecurringRulesUI.openLogModal(\'' + esc(r.ruleId) + '\')" style="flex:1;padding:6px 10px;border-radius:7px;border:none;background:#059669;color:#fff;font-weight:700;font-size:11px;cursor:pointer">✓ Enregistrer</button>' +
          '<button onclick="RecurringRulesUI.openRuleModal(\'' + esc(r.ruleId) + '\')" style="padding:6px 10px;border-radius:7px;border:1px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-weight:700;font-size:11px;cursor:pointer">✏️</button>' +
          '<button onclick="RecurringRulesUI.deleteRule(\'' + esc(r.ruleId) + '\')" style="padding:6px 10px;border-radius:7px;border:1px solid rgba(239,68,68,.3);background:rgba(239,68,68,.08);color:#dc2626;font-weight:700;font-size:11px;cursor:pointer">🗑️</button>' +
        '</div></div>';
    }).join('') + '</div>';
  }

  async function deleteRule(ruleId) {
    if (!confirm('Supprimer cette règle récurrente ? (Sauvegarde de sécurité 30j conservée)')) return;
    var r = await fetch(apiBase() + '/api/recurring/rules/' + encodeURIComponent(ruleId), { method: 'DELETE' });
    var j = await r.json();
    if (!r.ok) return notify(j.error || 'Erreur suppression', 'error');
    notify('Règle supprimée', 'success');
    load();
  }
  async function deleteLog(logId) {
    if (!confirm('Supprimer cette entrée erronée du journal récurrent ?')) return;
    var r = await fetch(apiBase() + '/api/recurring/logs/' + encodeURIComponent(logId), { method: 'DELETE' });
    var j = await r.json();
    if (!r.ok) return notify(j.error || 'Erreur suppression', 'error');
    notify('Entrée supprimée', 'success');
    load();
  }

  function showDlg(title, bodyHtml, maxW) {
    ensureModalCss();
    var old = document.getElementById('rrModalOverlay'); if (old) old.remove();
    var ov = document.createElement('div');
    ov.id = 'rrModalOverlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.68);display:flex;align-items:center;justify-content:center;padding:14px';
    ov.innerHTML = '<div class="rr-box" style="border-radius:16px;max-width:' + (maxW || 720) + 'px;width:100%;max-height:92vh;overflow:auto;box-shadow:0 24px 60px rgba(0,0,0,.42)">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.15);background:linear-gradient(135deg,#1e3a8a,#1d4ed8);color:#fff;position:sticky;top:0;z-index:2">' +
        '<strong style="font-size:15px">' + title + '</strong>' +
        '<button type="button" onclick="document.getElementById(\'rrModalOverlay\').remove()" style="border:none;background:rgba(255,255,255,.2);color:#fff;width:28px;height:28px;border-radius:8px;cursor:pointer;font-weight:800">✕</button>' +
      '</div><div style="padding:16px 18px">' + bodyHtml + '</div></div>';
    document.body.appendChild(ov);
  }

  async function openRuleModal(ruleId) {
    await ensureTrucksLoaded();
    var ex = ruleId && R.data && R.data.rules ? R.data.rules.find(function (x) { return x.ruleId === ruleId; }) : null;
    var trucks = fleetTrucks();
    var selMap = {};
    if (ex && ex.scope === 'specific') {
      var devSet = {}; (ex.truckDeviceIds || []).forEach(function (id) { devSet[String(id)] = true; });
      var nmSet = {}; (ex.truckNames || []).forEach(function (n) { nmSet[String(n).toLowerCase()] = true; });
      trucks.forEach(function (t) { if (devSet[t.id] || nmSet[t.name.toLowerCase()]) selMap[t.id] = t.name; });
    }
    var ctx = R.context || 'maintenance';
    var defaultTrig = ex ? (ex.triggerType || 'km') : (ctx === 'transport' ? 'zone_visits' : 'km');
    var defaultCat = ex ? (ex.category || 'maintenance') : (ctx === 'transport' ? 'zones' : 'maintenance');
    R.modal = {
      ruleId: ex ? ex.ruleId : '',
      icon: ex ? (ex.icon || '🔁') : (ctx === 'transport' ? '📍' : '🔁'),
      trig: defaultTrig,
      scope: (ex && ex.scope === 'specific') ? 'specific' : 'all',
      selectedTrucks: selMap,
      truckQ: '',
      notifs: (ex && Array.isArray(ex.notificationChannels) && ex.notificationChannels.length) ? ex.notificationChannels.slice() : ['app', 'ai', 'anomaly'],
      editedInt: !!ex
    };
    var inp = 'width:100%;padding:8px 10px;border-radius:8px;font-size:13px;box-sizing:border-box';
    var visiblePresets = RULE_PRESETS.map(function (p, i) { return { p: p, i: i }; }).filter(function (x) { return x.p.ctx === ctx; });
    var visibleTrigs = Object.keys(TRIG_META).filter(function (t) { return TRIG_META[t].ctx === 'both' || TRIG_META[t].ctx === ctx; });
    var zones = availableZones();
    var catOpts = ctx === 'transport' ? ['zones', 'transport', 'papers'] : ['maintenance', 'fuel'];
    if (catOpts.indexOf(defaultCat) < 0) catOpts.push(defaultCat);
    var presetsHtml = '<div style="margin-bottom:12px"><div style="font-size:11px;font-weight:800;opacity:.75;text-transform:uppercase;margin-bottom:6px">✨ Suggestions rapides (1 clic pour pré-remplir)</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px">' + visiblePresets.map(function (x) {
        var p = x.p;
        return '<button type="button" class="rr-btn-sec" onclick="RecurringRulesUI.applyPreset(' + x.i + ')" style="padding:5px 10px;border-radius:999px;font-size:11.5px;font-weight:700;cursor:pointer">' +
          p.icon + ' ' + esc(p.name) + ' <span style="color:#2563eb">(' + fmtN(p.intervalValue) + ' ' + TRIG_META[p.triggerType].short + ')</span></button>';
      }).join('') + '</div></div>';
    var trigBtns = '<div style="margin-bottom:12px"><div style="font-size:11px;font-weight:800;opacity:.75;text-transform:uppercase;margin-bottom:6px">1. Variable GPS / Unité de déclenchement *</div>' +
      '<div id="rrTrigBar" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px">' +
      visibleTrigs.map(function (t) {
        return '<button type="button" class="rr-btn-sec" data-trig="' + t + '" onclick="RecurringRulesUI.setTrig(\'' + t + '\')" style="padding:8px 6px;border-radius:9px;font-size:11.5px;font-weight:700;cursor:pointer;text-align:center">' + TRIG_META[t].btnLabel + '</button>';
      }).join('') + '</div><div id="rrTrigHint" style="font-size:11.5px;opacity:.82;margin-top:6px;font-weight:600"></div></div>';
    var zonePickerHtml = '<div id="rrZoneWrap" class="rr-panel" style="display:none;padding:10px 12px;border-radius:10px;margin-bottom:10px">' +
      '<label style="font-size:11.5px;font-weight:800;display:block;margin-bottom:5px">📍 Zone / Site / Client à compter (ex : Guedila, SITE DED BISKRA…)</label>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<select id="rrZoneSel" class="rr-inp" style="' + inp + '" onchange="if(this.value){document.getElementById(\'rrZoneTxt\').value=this.value;}RecurringRulesUI.updatePreview()">' +
          '<option value="">— Toutes zones ou choisir ci-dessous —</option>' +
          zones.map(function (z) { return '<option value="' + esc(z) + '"' + (ex && ex.targetZoneName === z ? ' selected' : '') + '>📍 ' + esc(z) + '</option>'; }).join('') +
        '</select>' +
        '<input id="rrZoneTxt" class="rr-inp" style="' + inp + '" value="' + esc(ex ? (ex.targetZoneName || '') : '') + '" oninput="RecurringRulesUI.updatePreview()" placeholder="Ou mot-clé lieu (ex: Guedila, Batna)">' +
      '</div></div>';
    var initMeta = TRIG_META[defaultTrig] || TRIG_META.km;
    var fieldsHtml = zonePickerHtml +
      '<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:10px;margin-bottom:10px">' +
      '<div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">2. Nom de la règle *</label><input id="rrName" class="rr-inp" style="' + inp + '" value="' + esc(ex ? ex.name : '') + '" oninput="RecurringRulesUI.updatePreview()" placeholder="Ex: Pneus Avant, Visites Guedila, Graissage…"></div>' +
      '<div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">Catégorie</label><select id="rrCat" class="rr-inp" style="' + inp + '" onchange="RecurringRulesUI.updatePreview()">' +
        catOpts.map(function (c) { return '<option value="' + c + '"' + (defaultCat === c ? ' selected' : '') + '>' + catLabel(c) + '</option>'; }).join('') + '</select></div></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px">' +
        '<div><label id="rrIntLbl" style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">Seuil théorique *</label><div style="position:relative;display:flex;align-items:center">' +
          '<input id="rrInt" class="rr-inp" type="number" min="1" style="' + inp + ';padding-right:92px;font-weight:800" value="' + (ex ? ex.intervalValue : initMeta.defInt) + '" oninput="RecurringRulesUI.onManualInt()">' +
          '<span id="rrIntUnit" style="position:absolute;right:6px;background:#1d4ed8;color:#fff;padding:3px 8px;border-radius:6px;font-size:11px;font-weight:800">' + initMeta.unit + '</span></div></div>' +
        '<div><label id="rrWarnLbl" style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">Pré-alerte avant échéance</label><div style="position:relative;display:flex;align-items:center">' +
          '<input id="rrWarn" class="rr-inp" type="number" min="0" style="' + inp + ';padding-right:92px;font-weight:700" value="' + (ex ? ex.warnBefore : initMeta.defWarn) + '" oninput="RecurringRulesUI.updatePreview()">' +
          '<span id="rrWarnUnit" style="position:absolute;right:6px;background:#d97706;color:#fff;padding:3px 8px;border-radius:6px;font-size:11px;font-weight:800">' + initMeta.unit + '</span></div></div></div>' +
      '<div id="rrQuickVals" style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px"></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">' +
        '<div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">🔴 Anomalie Usure Prématurée (-%)</label><input id="rrEarly" class="rr-inp" type="number" min="1" max="90" style="' + inp + '" value="' + (ex ? ex.earlyTolerancePct : 20) + '" oninput="RecurringRulesUI.updatePreview()"></div>' +
        '<div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">🟠 Anomalie Retard Norme (+%)</label><input id="rrLate" class="rr-inp" type="number" min="1" max="100" style="' + inp + '" value="' + (ex ? ex.lateTolerancePct : 10) + '" oninput="RecurringRulesUI.updatePreview()"></div></div>' +
      '<div style="margin-bottom:12px"><div style="font-size:11px;font-weight:800;opacity:.75;text-transform:uppercase;margin-bottom:6px">3. Camions concernés (' + trucks.length + ' camions réels disponibles)</div>' +
        '<div style="display:flex;gap:8px;margin-bottom:8px">' +
          '<button type="button" id="rrScAll" class="rr-btn-sec" onclick="RecurringRulesUI.setScope(\'all\')" style="flex:1;padding:9px;border-radius:9px;font-weight:700;font-size:12px;cursor:pointer">🌐 Toute la flotte (' + trucks.length + ' camions)</button>' +
          '<button type="button" id="rrScSpec" class="rr-btn-sec" onclick="RecurringRulesUI.setScope(\'specific\')" style="flex:1;padding:9px;border-radius:9px;font-weight:700;font-size:12px;cursor:pointer">🎯 Choisir des camions (clic)</button></div>' +
        '<div id="rrTruckPickerWrap" class="rr-panel" style="display:none;border-radius:10px;padding:10px"></div></div>' +
      '<div style="margin-bottom:12px"><div style="font-size:11px;font-weight:800;opacity:.75;text-transform:uppercase;margin-bottom:6px">4. Notifications à recevoir</div>' +
        '<div id="rrNotifWrap" style="display:grid;grid-template-columns:1fr 1fr;gap:6px"></div></div>' +
      '<div style="margin-bottom:10px"><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px">Notes (optionnel)</label><input id="rrNotes" class="rr-inp" style="' + inp + '" value="' + esc(ex ? ex.notes : '') + '" placeholder="Consigne atelier / transport…"></div>' +
      '<div id="rrLiveSummary" class="rr-panel" style="padding:10px 12px;border-radius:10px;border-left:4px solid #2563eb;font-size:12px;line-height:1.55;margin-bottom:12px"></div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px">' +
        '<button type="button" class="rr-btn-sec" onclick="document.getElementById(\'rrModalOverlay\').remove()" style="padding:8px 14px;border-radius:8px;font-weight:700;cursor:pointer">Annuler</button>' +
        '<button type="button" onclick="RecurringRulesUI.saveRule(\'' + esc(ex ? ex.ruleId : '') + '\')" style="padding:9px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;font-weight:800;cursor:pointer">💾 Enregistrer la règle</button></div>';
    showDlg(ex ? '✏️ Modifier Règle Récurrente' : (ctx === 'transport' ? '➕ Nouvelle Règle Transport / Visites Zones' : '➕ Nouvelle Règle Maintenance / Carburant'), presetsHtml + trigBtns + fieldsHtml, 740);
    syncModalUI(false);
  }

  function syncModalUI(resetValues) {
    var m = R.modal; if (!m) return;
    var meta = TRIG_META[m.trig] || TRIG_META.km;
    document.querySelectorAll('#rrTrigBar button').forEach(function (btn) {
      var on = btn.getAttribute('data-trig') === m.trig;
      btn.className = on ? 'rr-btn-on' : 'rr-btn-sec';
    });
    var zWrap = document.getElementById('rrZoneWrap');
    if (zWrap) zWrap.style.display = m.trig === 'zone_visits' ? 'block' : 'none';
    var hint = document.getElementById('rrTrigHint'); if (hint) hint.textContent = '💡 ' + meta.hint;
    var u1 = document.getElementById('rrIntUnit'); if (u1) u1.textContent = meta.unit;
    var u2 = document.getElementById('rrWarnUnit'); if (u2) u2.textContent = meta.unit;
    var l1 = document.getElementById('rrIntLbl'); if (l1) l1.textContent = 'Déclencher alerte après (en ' + meta.unit + ') *';
    var l2 = document.getElementById('rrWarnLbl'); if (l2) l2.textContent = 'Pré-alerte avant échéance (en ' + meta.unit + ')';
    var iEl = document.getElementById('rrInt'), wEl = document.getElementById('rrWarn');
    if (resetValues && iEl && wEl) { iEl.value = meta.defInt; wEl.value = meta.defWarn; }
    var qWrap = document.getElementById('rrQuickVals');
    if (qWrap) {
      qWrap.innerHTML = '<span style="font-size:11px;opacity:.75;align-self:center;margin-right:4px">Choix rapides :</span>' +
        meta.quick.map(function (v) {
          var lbl = m.trig === 'days'
            ? (v === 365 ? 'Tous les 365 j (1 an)' : (v === 180 ? 'Tous les 180 j (6 mois)' : (v === 30 ? 'Tous les 30 j (1 mois)' : 'Tous les ' + v + ' jours')))
            : ((meta.qPrefix || 'Tous les ') + fmtN(v) + ' ' + meta.short);
          return '<button type="button" class="rr-btn-sec" onclick="RecurringRulesUI.setQuickVal(' + v + ')" style="padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;cursor:pointer">' + lbl + '</button>';
        }).join('');
    }
    var scAll = document.getElementById('rrScAll'), scSpec = document.getElementById('rrScSpec'), pWrap = document.getElementById('rrTruckPickerWrap');
    if (scAll && scSpec) {
      scAll.className = m.scope === 'all' ? 'rr-btn-on' : 'rr-btn-sec';
      scSpec.className = m.scope === 'specific' ? 'rr-btn-on' : 'rr-btn-sec';
    }
    if (pWrap) { pWrap.style.display = m.scope === 'specific' ? 'block' : 'none'; if (m.scope === 'specific') renderTruckPicker(); }
    renderNotifOpts();
    updatePreview();
  }

  function renderTruckPicker() {
    var wrap = document.getElementById('rrTruckPickerWrap'), m = R.modal;
    if (!wrap || !m) return;
    var trucks = fleetTrucks(), selIds = Object.keys(m.selectedTrucks);
    var q = (m.truckQ || '').toLowerCase();
    var filtered = trucks.filter(function (t) { return !q || (t.name + ' ' + t.driver).toLowerCase().indexOf(q) >= 0; });
    var pills = selIds.length
      ? selIds.map(function (id) {
          return '<span style="display:inline-flex;align-items:center;gap:4px;background:#1d4ed8;color:#fff;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:700">' +
            '🚛 ' + esc(m.selectedTrucks[id]) +
            ' <button type="button" onclick="RecurringRulesUI.toggleTruck(\'' + esc(id) + '\')" style="border:none;background:transparent;color:#fff;cursor:pointer;font-weight:900;padding:0 2px">×</button></span>';
        }).join('')
      : '<span style="font-size:11.5px;color:var(--text-muted)">Aucun camion sélectionné — cliquez sur les camions ci-dessous pour les ajouter :</span>';
    wrap.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;flex-wrap:wrap">' +
        '<span style="font-size:11.5px;font-weight:800;color:#1d4ed8">' + selIds.length + ' camion(s) sélectionné(s)</span>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" onclick="RecurringRulesUI.selectAllTrucks()" style="padding:3px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-surface);color:var(--text-primary);font-size:11px;font-weight:700;cursor:pointer">Tout cocher</button>' +
          '<button type="button" onclick="RecurringRulesUI.clearTrucks()" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(239,68,68,.3);background:rgba(239,68,68,.08);color:#dc2626;font-size:11px;font-weight:700;cursor:pointer">Vider</button>' +
        '</div></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:5px;padding:7px;border-radius:8px;border:1px solid var(--border);margin-bottom:8px;min-height:30px">' + pills + '</div>' +
      '<input id="rrTruckSearch" class="rr-inp" placeholder="🔍 Filtrer un camion réel (ex: T001, T022, Ali…)" value="' + esc(m.truckQ) + '" oninput="RecurringRulesUI.filterTruckPicker(this.value)" style="width:100%;padding:7px 10px;border-radius:8px;font-size:12px;box-sizing:border-box;margin-bottom:7px">' +
      '<div style="max-height:165px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:5px">' +
        (filtered.length ? filtered.map(function (t) {
          var on = !!m.selectedTrucks[t.id];
          return '<button type="button" class="' + (on ? 'rr-btn-on' : 'rr-btn-sec') + '" onclick="RecurringRulesUI.toggleTruck(\'' + esc(t.id) + '\')" style="display:flex;align-items:center;justify-content:space-between;padding:6px 9px;border-radius:8px;font-size:11.5px;font-weight:700;cursor:pointer;text-align:left">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (on ? '✅ ' : '➕ ') + esc(t.name) + '</span>' +
            (t.driver ? '<span style="font-size:10px;opacity:.78;margin-left:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:58px">' + esc(t.driver.split(' ')[0]) + '</span>' : '') +
          '</button>';
        }).join('') : '<div style="grid-column:1/-1;text-align:center;opacity:.7;font-size:12px;padding:10px">Aucun camion trouvé</div>') +
      '</div>';
    var inp = document.getElementById('rrTruckSearch');
    if (inp && m.truckQ) { inp.focus(); inp.setSelectionRange(m.truckQ.length, m.truckQ.length); }
  }

  function renderNotifOpts() {
    var wrap = document.getElementById('rrNotifWrap'), m = R.modal;
    if (!wrap || !m) return;
    wrap.innerHTML = NOTIF_OPTS.map(function (o) {
      var on = m.notifs.indexOf(o.id) >= 0;
      return '<button type="button" class="' + (on ? 'rr-btn-on' : 'rr-btn-sec') + '" onclick="RecurringRulesUI.toggleNotif(\'' + o.id + '\')" style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:9px;cursor:pointer;text-align:left">' +
        '<span style="font-size:14px;line-height:1.1">' + (on ? '☑️' : '⬜') + '</span>' +
        '<span><div style="font-size:11.5px;font-weight:800">' + o.label + '</div><div style="font-size:10.5px;opacity:.82">' + o.desc + '</div></span></button>';
    }).join('');
  }

  function updatePreview() {
    var box = document.getElementById('rrLiveSummary'), m = R.modal;
    if (!box || !m) return;
    var meta = TRIG_META[m.trig] || TRIG_META.km;
    var nm = ((document.getElementById('rrName') || {}).value || '').trim() || 'Cette opération';
    var iv = Number((document.getElementById('rrInt') || {}).value) || 0;
    var wn = Number((document.getElementById('rrWarn') || {}).value) || 0;
    var ea = Number((document.getElementById('rrEarly') || {}).value) || 20;
    var la = Number((document.getElementById('rrLate') || {}).value) || 10;
    var minOk = Math.round(iv * (1 - ea / 100)), maxOk = Math.round(iv * (1 + la / 100));
    var selNames = Object.keys(m.selectedTrucks).map(function (id) { return m.selectedTrucks[id]; });
    var scopeTxt = m.scope === 'specific'
      ? (selNames.length ? '<b>' + selNames.length + ' camion(s)</b> (' + esc(selNames.slice(0, 6).join(', ')) + (selNames.length > 6 ? '…' : '') + ')' : '<span style="color:#dc2626"><b>⚠️ 0 camion sélectionné</b></span>')
      : '<b>Toute la flotte</b>';
    var zName = ((document.getElementById('rrZoneTxt') || {}).value || '').trim();
    var zInfo = m.trig === 'zone_visits' ? (' · 📍 Lieu ciblé : <b>' + esc(zName || 'Toutes zones') + '</b>') : '';
    var nTxt = m.notifs.length ? m.notifs.map(function (id) { var x = NOTIF_OPTS.find(function (o) { return o.id === id; }); return x ? x.label.split(' ')[0] + ' ' + id.toUpperCase() : id; }).join(' · ') : 'Aucune';
    box.innerHTML = '📋 <b>Ce que cette règle va faire :</b> Suivre <b>' + esc(nm) + '</b> sur ' + scopeTxt + zInfo + ' — alerte dès que le compteur atteint <b>' + fmtN(iv) + ' ' + meta.unit + '</b> (pré-alerte <b>' + fmtN(wn) + ' ' + meta.unit + '</b> avant).' +
      '<br>🔍 <b>Analyse Théorique vs Réel :</b> 🔴 Anomalie tôt si &lt; <b>' + fmtN(minOk) + ' ' + meta.unit + '</b> · 🟢 Normal entre <b>' + fmtN(minOk) + '</b> et <b>' + fmtN(maxOk) + ' ' + meta.unit + '</b> · 🟠 Retard si &gt; <b>' + fmtN(maxOk) + ' ' + meta.unit + '</b>.' +
      '<br>🔔 <b>Notifications :</b> ' + nTxt;
  }

  async function saveRule(ruleId) {
    var m = R.modal || { trig: 'km', scope: 'all', selectedTrucks: {}, notifs: ['app'], icon: '🔁' };
    var selIds = Object.keys(m.selectedTrucks || {});
    var selNames = selIds.map(function (id) { return m.selectedTrucks[id]; });
    if (m.scope === 'specific' && !selIds.length) return notify('Cliquez sur au moins 1 camion réel dans la liste.', 'warning');
    var body = {
      name: document.getElementById('rrName').value.trim(),
      icon: m.icon || (TRIG_META[m.trig] && TRIG_META[m.trig].icon) || '🔁',
      category: document.getElementById('rrCat').value,
      triggerType: m.trig,
      targetZoneName: m.trig === 'zone_visits' ? ((document.getElementById('rrZoneTxt') || {}).value || '').trim() : '',
      intervalValue: Number(document.getElementById('rrInt').value),
      warnBefore: Number(document.getElementById('rrWarn').value),
      earlyTolerancePct: Number(document.getElementById('rrEarly').value),
      lateTolerancePct: Number(document.getElementById('rrLate').value),
      scope: m.scope,
      truckDeviceIds: m.scope === 'specific' ? selIds : [],
      truckNames: m.scope === 'specific' ? selNames : [],
      notifyUsers: (m.notifs || []).length > 0,
      notificationChannels: m.notifs || ['app'],
      notes: document.getElementById('rrNotes').value.trim()
    };
    if (!body.name || !body.intervalValue) return notify('Nom et intervalle théorique (>0) requis.', 'warning');
    var url = apiBase() + '/api/recurring/rules' + (ruleId ? ('/' + encodeURIComponent(ruleId)) : '');
    var r = await fetch(url, { method: ruleId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    var j = await r.json();
    if (!r.ok) return notify(j.error || 'Erreur', 'error');
    var ov = document.getElementById('rrModalOverlay'); if (ov) ov.remove();
    notify('✅ Règle "' + body.name + '" enregistrée !', 'success');
    load();
  }

  async function openLogModal(ruleId, deviceId) {
    await ensureTrucksLoaded();
    var rules = (R.data && R.data.rules) || [];
    var trucks = fleetTrucks();
    var inp = 'width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:13px;box-sizing:border-box';
    showDlg('✓ Enregistrer un Changement / Renouvellement (Théorique vs Réel)',
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div style="grid-column:1/-1"><label style="font-size:11px;font-weight:700">Règle *</label><select id="rlRule" style="' + inp + '" onchange="RecurringRulesUI.syncLogUnit()">' +
          rules.map(function (r) { var tm = TRIG_META[r.triggerType] || TRIG_META.km; return '<option value="' + esc(r.ruleId) + '"' + (r.ruleId === ruleId ? ' selected' : '') + '>' + esc(r.icon || '🔁') + ' ' + esc(r.name) + ' — norme : ' + fmtN(r.intervalValue) + ' ' + tm.unit + '</option>'; }).join('') + '</select></div>' +
        '<div style="grid-column:1/-1"><label style="font-size:11px;font-weight:700">Camion réel *</label><select id="rlTruck" style="' + inp + '">' +
          trucks.map(function (t) { return '<option value="' + esc(t.id) + '" data-odo="' + (t.odometer || 0) + '"' + (t.id === String(deviceId || '') ? ' selected' : '') + '>🚛 ' + esc(t.name) + (t.driver ? ' — ' + esc(t.driver) : '') + ' (' + fmtN(t.odometer || 0) + ' km)</option>'; }).join('') + '</select></div>' +
        '<div><label style="font-size:11px;font-weight:700">Date du changement</label><input id="rlDate" type="date" style="' + inp + '" value="' + new Date().toISOString().slice(0, 10) + '"></div>' +
        '<div><label id="rlMetricLbl" style="font-size:11px;font-weight:700">Compteur actuel (km)</label><input id="rlMetric" type="number" style="' + inp + '" placeholder="Auto GPS si vide"></div>' +
        '<div><label id="rlDeltaLbl" style="font-size:11px;font-weight:700">Valeur réelle parcourue (optionnel)</label><input id="rlDelta" type="number" style="' + inp + '" placeholder="Calculé auto vs précédent"></div>' +
        '<div><label style="font-size:11px;font-weight:700">Coût (DA)</label><input id="rlCost" type="number" style="' + inp + '" value="0"></div>' +
        '<div style="grid-column:1/-1"><label style="font-size:11px;font-weight:700">Note / Observation</label><input id="rlNote" style="' + inp + '" placeholder="Ex: Pneu avant droit éclaté, marque Michelin…"></div>' +
      '</div><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">' +
        '<button type="button" onclick="document.getElementById(\'rrModalOverlay\').remove()" style="padding:8px 14px;border-radius:8px;border:1px solid var(--border);background:var(--bg-elevated);cursor:pointer">Annuler</button>' +
        '<button type="button" onclick="RecurringRulesUI.saveLog()" style="padding:8px 18px;border-radius:8px;border:none;background:#059669;color:#fff;font-weight:800;cursor:pointer">✓ Valider & Analyser Anomalie</button></div>', 600);
    syncLogUnit();
  }

  function syncLogUnit() {
    var sel = document.getElementById('rlRule'); if (!sel || !R.data || !R.data.rules) return;
    var r = R.data.rules.find(function (x) { return x.ruleId === sel.value; }); if (!r) return;
    var tm = TRIG_META[r.triggerType] || TRIG_META.km;
    var mL = document.getElementById('rlMetricLbl'), dL = document.getElementById('rlDeltaLbl'), mI = document.getElementById('rlMetric');
    if (mL) mL.textContent = r.triggerType === 'km' ? 'Odomètre actuel (en km)' : ('Valeur compteur actuelle (en ' + tm.unit + ')');
    if (dL) dL.textContent = 'Delta réel depuis dernier changement (en ' + tm.unit + ', optionnel)';
    if (mI) mI.placeholder = r.triggerType === 'km' ? 'Auto odomètre GPS si vide' : ('Calculé auto en ' + tm.unit);
  }

  async function saveLog() {
    var sel = document.getElementById('rlTruck');
    var opt = sel && sel.options[sel.selectedIndex];
    var mVal = document.getElementById('rlMetric').value;
    var dVal = document.getElementById('rlDelta').value;
    var body = {
      ruleId: document.getElementById('rlRule').value,
      deviceId: sel ? sel.value : '',
      date: document.getElementById('rlDate').value,
      actualMetricValue: mVal !== '' ? Number(mVal) : (opt ? Number(opt.getAttribute('data-odo') || 0) : undefined),
      actualDelta: dVal !== '' ? Number(dVal) : undefined,
      cost: Number(document.getElementById('rlCost').value) || 0,
      note: document.getElementById('rlNote').value.trim()
    };
    var r = await fetch(apiBase() + '/api/recurring/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    var j = await r.json();
    if (!r.ok) return notify(j.error || 'Erreur', 'error');
    var ov = document.getElementById('rrModalOverlay'); if (ov) ov.remove();
    notify((j.log && j.log.anomalyReason) || 'Enregistré avec succès', j.log && j.log.anomalyStatus === 'normal' ? 'success' : 'warning');
    R.sub = 'anomalies';
    load();
  }

  async function exportExcel() {
    if (!R.data || !window.ExcelJS) return notify('ExcelJS ou données indisponibles', 'warning');
    var wb = new ExcelJS.Workbook();
    var ws1 = wb.addWorksheet('Alertes Échéances');
    ws1.addRow(['Camion', 'Règle', 'Catégorie', 'Variable', 'Utilisé', 'Norme', 'Restant', 'Statut', 'Dernier Changement']);
    (R.data.alerts || []).forEach(function (a) { ws1.addRow([a.truckName, a.ruleName, a.category, a.triggerType, a.usage, a.intervalValue, a.remaining, a.status, fmtD(a.lastDate)]); });
    var ws2 = wb.addWorksheet('Théorique vs Réel');
    ws2.addRow(['Date', 'Camion', 'Règle', 'Théorique', 'Réel', 'Écart', 'Écart %', 'Anomalie', 'Diagnostic', 'Coût DA', 'Note']);
    (R.data.logs || []).forEach(function (l) { ws2.addRow([fmtD(l.date), l.truckName, l.ruleName, l.theoreticalTarget, l.actualDelta, l.variance, l.variancePct, l.anomalyStatus, l.anomalyReason, l.cost, l.note]); });
    var buf = await wb.xlsx.writeBuffer();
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = 'Regles_Recurrentes_Anomalies_' + new Date().toISOString().slice(0, 10) + '.xlsx'; a.click();
  }

  window.RecurringRulesUI = {
    mount: function (id, ctx) { load(id || 'recurringRulesMount', ctx || (id === 'transportRecurringMount' ? 'transport' : 'maintenance')); },
    refresh: function () { load(); },
    setCat: function (c) { R.cat = c; load(); },
    setSub: function (s) { R.sub = s; render(); },
    setSearch: function (q) { R.search = q; updateBodyOnly(); },
    purgeDefaults: purgeDefaults,
    openRuleModal: openRuleModal, saveRule: saveRule, deleteRule: deleteRule,
    applyPreset: function (idx) {
      var p = RULE_PRESETS[idx]; if (!p || !R.modal) return;
      R.modal.trig = p.triggerType; R.modal.icon = p.icon; R.modal.editedInt = false;
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.value = v; };
      set('rrName', p.name); set('rrCat', p.category); set('rrInt', p.intervalValue); set('rrWarn', p.warnBefore); set('rrNotes', p.notes);
      syncModalUI(false);
    },
    setTrig: function (t) { if (!R.modal) return; R.modal.trig = t; syncModalUI(true); },
    setQuickVal: function (v) {
      var iEl = document.getElementById('rrInt'), wEl = document.getElementById('rrWarn');
      if (iEl) iEl.value = v;
      if (wEl) wEl.value = Math.max(1, Math.round(v * 0.1));
      updatePreview();
    },
    onManualInt: function () { if (R.modal) R.modal.editedInt = true; updatePreview(); },
    setScope: function (sc) { if (!R.modal) return; R.modal.scope = sc; syncModalUI(false); },
    toggleTruck: function (id) {
      if (!R.modal) return;
      if (R.modal.selectedTrucks[id]) delete R.modal.selectedTrucks[id];
      else { var t = fleetTrucks().find(function (x) { return x.id === id; }); if (t) R.modal.selectedTrucks[id] = t.name; }
      renderTruckPicker(); updatePreview();
    },
    filterTruckPicker: function (q) { if (!R.modal) return; R.modal.truckQ = q; renderTruckPicker(); },
    selectAllTrucks: function () { if (!R.modal) return; fleetTrucks().forEach(function (t) { R.modal.selectedTrucks[t.id] = t.name; }); renderTruckPicker(); updatePreview(); },
    clearTrucks: function () { if (!R.modal) return; R.modal.selectedTrucks = {}; renderTruckPicker(); updatePreview(); },
    toggleNotif: function (id) {
      if (!R.modal) return;
      var i = R.modal.notifs.indexOf(id);
      if (i >= 0) R.modal.notifs.splice(i, 1); else R.modal.notifs.push(id);
      renderNotifOpts(); updatePreview();
    },
    updatePreview: updatePreview, syncLogUnit: syncLogUnit,
    openLogModal: openLogModal, saveLog: saveLog, deleteLog: deleteLog, exportExcel: exportExcel
  };
})();
