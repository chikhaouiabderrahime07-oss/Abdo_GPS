/* ═══════════════════════════════════════════════════════════════════════
 * audit-safety-ui.js — Settings-Only Audit Trail & 30-Day Safety Backups
 * - Strictly mounted inside #suSettingsContentWrap (behind Superuser OTP lock)
 * - Lists every major/minor modification (AI + App UI) with actor username
 * - 1-Click Restore from MongoDB "Safety backup before change" (30d TTL)
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    view: 'logs',
    q: '',
    source: '',
    collection: '',
    loading: false,
    logs: [],
    backups: [],
    totalLogs: 0,
    activeBackups: 0,
    error: ''
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function fmtDate(d) {
    if (!d) return '—';
    try { return new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch (_) { return String(d); }
  }

  function injectCss() {
    if ($('auditSafetyCss')) return;
    var st = document.createElement('style');
    st.id = 'auditSafetyCss';
    st.textContent = [
      '#auditSafetyPanel{margin:18px 0 22px;background:var(--bg-surface,#ffffff);border:1.5px solid rgba(37,99,235,.28);border-radius:16px;padding:18px;box-shadow:0 8px 26px rgba(15,23,42,.08)}',
      '.as-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid var(--border,#e2e8f0)}',
      '.as-title{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:900;color:var(--text-primary,#0f172a)}',
      '.as-badge-ttl{padding:3px 9px;border-radius:999px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);color:#059669;font-size:11px;font-weight:800}',
      '.as-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0}',
      '.as-inp,.as-sel{padding:7px 10px;border-radius:9px;border:1px solid var(--border,#cbd5e1);background:var(--bg-deep,#f8fafc);color:var(--text-primary,#0f172a);font-size:12px;outline:none;font-family:inherit}',
      '.as-inp{flex:1;min-width:180px}',
      '.as-tab{padding:6px 12px;border-radius:9px;border:1px solid var(--border,#cbd5e1);background:var(--bg-elevated,#f1f5f9);color:var(--text-secondary,#334155);font-size:11.5px;font-weight:800;cursor:pointer}',
      '.as-tab.on{background:linear-gradient(135deg,#1d4ed8,#4f46e5);color:#fff;border-color:transparent}',
      '.as-tbl-w{overflow-x:auto;border:1px solid var(--border,#e2e8f0);border-radius:11px;max-height:430px;overflow-y:auto}',
      '.as-tbl{width:100%;border-collapse:collapse;font-size:11.5px}',
      '.as-tbl th{position:sticky;top:0;background:var(--bg-elevated,#f1f5f9);color:var(--text-primary,#1e293b);padding:8px 10px;text-align:left;font-weight:800;border-bottom:1px solid var(--border,#cbd5e1);white-space:nowrap}',
      '.as-tbl td{padding:8px 10px;border-bottom:1px solid var(--border,#e2e8f0);vertical-align:top;color:var(--text-primary,#0f172a)}',
      '.as-src-ai{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:rgba(124,58,237,.14);color:#6d28d9;font-weight:800;font-size:10.5px}',
      '.as-src-app{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:rgba(2,132,199,.14);color:#0369a1;font-weight:800;font-size:10.5px}',
      '.as-restore-btn{padding:5px 9px;border-radius:8px;border:1px solid rgba(217,119,6,.45);background:rgba(245,158,11,.14);color:#b45309;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap}',
      '.as-restore-btn:hover{background:#d97706;color:#fff}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureHost() {
    var wrap = $('suSettingsContentWrap');
    if (!wrap) return null;
    // Never mount outside Settings or while Settings is hidden behind Superuser lock
    var panel = $('auditSafetyPanel');
    if (!panel) {
      injectCss();
      panel = document.createElement('div');
      panel.id = 'auditSafetyPanel';
      var suBox = $('suSecurityControls');
      if (suBox && suBox.parentNode === wrap) suBox.insertAdjacentElement('afterend', panel);
      else wrap.insertBefore(panel, wrap.firstChild);
    }
    return panel;
  }

  async function apiReq(path, method) {
    var headers = { 'Content-Type': 'application/json' };
    var ac = localStorage.getItem('fleetAccessCode') || '';
    if (ac) headers['x-access-code'] = ac;
    var su = sessionStorage.getItem('fleetSuperuserToken') || '';
    if (su) headers['x-superuser-token'] = su;
    var u = localStorage.getItem('fleetUsername') || '';
    if (u) headers['x-fleet-user'] = encodeURIComponent(u);
    var res = await fetch(baseUrl() + path, { method: method || 'GET', headers: headers });
    var j = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
    return j;
  }

  async function loadData() {
    var host = ensureHost();
    if (!host) return;
    if (!sessionStorage.getItem('fleetSuperuserToken')) {
      S.error = 'Verrouillé — déverrouillez les Paramètres (Superuser) pour consulter l\'Audit.';
      render();
      return;
    }
    S.loading = true;
    S.error = '';
    render();
    try {
      if (S.view === 'logs') {
        var qs = [];
        if (S.q) qs.push('q=' + encodeURIComponent(S.q));
        if (S.source) qs.push('source=' + encodeURIComponent(S.source));
        if (S.collection) qs.push('collection=' + encodeURIComponent(S.collection));
        var r = await apiReq('/api/audit/logs' + (qs.length ? ('?' + qs.join('&')) : ''));
        S.logs = r.logs || [];
        S.totalLogs = r.totalLogs || S.logs.length;
        S.activeBackups = r.activeBackups || 0;
      } else {
        var b = await apiReq('/api/audit/backups');
        S.backups = b.backups || [];
        S.activeBackups = b.count || S.backups.length;
      }
    } catch (e) {
      S.error = e.message;
    }
    S.loading = false;
    render();
  }

  async function restoreBackup(backupId, label) {
    if (!backupId) return;
    if (!window.confirm('Restaurer cet état précédent ?\n\n' + (label || 'Safety backup before change') + '\n\n(Un nouveau backup de sécurité sera aussi pris automatiquement avant la restauration.)')) return;
    try {
      var res = await apiReq('/api/audit/restore/' + encodeURIComponent(backupId), 'POST');
      toast('✅ Restauration terminée : ' + (res.restoredCount || 0) + ' restauré(s), ' + (res.deletedCreatedCount || 0) + ' création(s) annulée(s).', 'success');
      loadData();
    } catch (e) {
      toast('❌ Échec restauration : ' + e.message, 'error');
    }
  }

  function render() {
    var host = ensureHost();
    if (!host) return;

    var rowsHtml = '';
    if (S.loading) {
      rowsHtml = '<div style="padding:24px;text-align:center;color:var(--text-muted)"><i class="fa-solid fa-circle-notch fa-spin"></i> Chargement du journal d\'audit…</div>';
    } else if (S.error) {
      rowsHtml = '<div style="padding:16px;color:#b45309;background:rgba(245,158,11,.1);border-radius:10px;font-size:12px;font-weight:700">🔒 ' + esc(S.error) + '</div>';
    } else if (S.view === 'logs') {
      if (!S.logs.length) {
        rowsHtml = '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px">Aucune modification enregistrée pour ce filtre.</div>';
      } else {
        rowsHtml = '<div class="as-tbl-w"><table class="as-tbl"><thead><tr>' +
          '<th>Date</th><th>Utilisateur</th><th>Source</th><th>Cible &amp; Action</th><th>Avant → Après</th><th>Safety Backup (30j)</th>' +
          '</tr></thead><tbody>' +
          S.logs.map(function (l) {
            var srcBadge = l.source === 'AI'
              ? '<span class="as-src-ai">🤖 IA</span>'
              : '<span class="as-src-app">🖱️ App</span>';
            var bkpCell = l.backupAvailable
              ? '<div style="font-size:10px;color:#059669;font-weight:700;margin-bottom:4px">💾 ' + (l.backupDaysLeft || 0) + 'j restants' + (l.restoredAt ? ' · <span style="color:#d97706">Déjà restauré</span>' : '') + '</div>' +
                '<button type="button" class="as-restore-btn" onclick="AuditSafetyUI.restore(\'' + esc(l.backupId) + '\',\'' + esc(l.backupLabel || l.targetSummary).replace(/'/g, '\\\'') + '\')">↩️ Restaurer</button>'
              : '<span style="font-size:10.5px;color:var(--text-muted)">—</span>';
            return '<tr>' +
              '<td style="white-space:nowrap">' + esc(fmtDate(l.timestamp)) + '</td>' +
              '<td><b>👤 ' + esc(l.username) + '</b></td>' +
              '<td>' + srcBadge + (l.isMajor ? ' <span style="color:#dc2626;font-weight:900;font-size:10px">MAJEUR</span>' : '') + '</td>' +
              '<td><b>' + esc(l.targetSummary || l.action) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(l.collectionName) + ' · ' + (l.itemCount || 1) + ' élém.</div></td>' +
              '<td style="max-width:270px"><div style="font-size:10.5px;color:#64748b"><b>Avant :</b> ' + esc(l.beforeSummary || '—') + '</div><div style="font-size:10.5px;color:#0f172a;margin-top:2px"><b>Après :</b> ' + esc(l.afterSummary || '—') + '</div></td>' +
              '<td>' + bkpCell + '</td>' +
            '</tr>';
          }).join('') +
          '</tbody></table></div>';
      }
    } else {
      if (!S.backups.length) {
        rowsHtml = '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px">Aucun Safety Backup actif dans les 30 derniers jours.</div>';
      } else {
        rowsHtml = '<div class="as-tbl-w"><table class="as-tbl"><thead><tr>' +
          '<th>Nom du Backup</th><th>Utilisateur</th><th>Source</th><th>Collection</th><th>Expiration</th><th>Action</th>' +
          '</tr></thead><tbody>' +
          S.backups.map(function (b) {
            return '<tr>' +
              '<td><b>💾 ' + esc(b.label) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(fmtDate(b.createdAt)) + ' · ' + (b.itemCount || 1) + ' doc(s)</div></td>' +
              '<td>👤 ' + esc(b.username) + '</td>' +
              '<td>' + (b.source === 'AI' ? '<span class="as-src-ai">🤖 IA</span>' : '<span class="as-src-app">🖱️ App</span>') + '</td>' +
              '<td>' + esc(b.collectionName) + '</td>' +
              '<td style="white-space:nowrap;color:#059669;font-weight:800">' + (b.daysLeft || 0) + ' jour(s)</td>' +
              '<td><button type="button" class="as-restore-btn" onclick="AuditSafetyUI.restore(\'' + esc(b._id) + '\',\'' + esc(b.label).replace(/'/g, '\\\'') + '\')">↩️ Restaurer</button>' +
                (b.restoredAt ? '<div style="font-size:9.5px;color:#d97706;margin-top:3px">Restauré le ' + esc(fmtDate(b.restoredAt)) + '</div>' : '') + '</td>' +
            '</tr>';
          }).join('') +
          '</tbody></table></div>';
      }
    }

    host.innerHTML =
      '<div class="as-head">' +
        '<div class="as-title">' +
          '<i class="fa-solid fa-shield-halved" style="color:#1d4ed8;font-size:18px"></i>' +
          '<span>Audit des Modifications &amp; Safety Backups</span>' +
          '<span class="as-badge-ttl">💾 Conservation Auto : 30 jours (' + S.activeBackups + ' actif(s))</span>' +
        '</div>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="as-tab' + (S.view === 'logs' ? ' on' : '') + '" onclick="AuditSafetyUI.setView(\'logs\')">📋 Journal (' + S.totalLogs + ')</button>' +
          '<button type="button" class="as-tab' + (S.view === 'backups' ? ' on' : '') + '" onclick="AuditSafetyUI.setView(\'backups\')">💾 Safety Backups (' + S.activeBackups + ')</button>' +
          '<button type="button" class="as-tab" onclick="AuditSafetyUI.refresh()"><i class="fa-solid fa-rotate"></i></button>' +
        '</div>' +
      '</div>' +
      (S.view === 'logs' ? (
        '<div class="as-toolbar">' +
          '<input class="as-inp" type="text" value="' + esc(S.q) + '" placeholder="Rechercher par utilisateur, camion, action…" onkeydown="if(event.key===\'Enter\')AuditSafetyUI.setSearch(this.value)" onchange="AuditSafetyUI.setSearch(this.value)">' +
          '<select class="as-sel" onchange="AuditSafetyUI.setSource(this.value)">' +
            '<option value="">Toutes sources</option>' +
            '<option value="AI"' + (S.source === 'AI' ? ' selected' : '') + '>🤖 Douroub AI</option>' +
            '<option value="APP"' + (S.source === 'APP' ? ' selected' : '') + '>🖱️ Manuel (App)</option>' +
          '</select>' +
          '<select class="as-sel" onchange="AuditSafetyUI.setCollection(this.value)">' +
            '<option value="">Toutes collections</option>' +
            ['Truck', 'Maintenance', 'VehicleReference', 'Driver', 'Trailer', 'Refuel', 'RepairOrder', 'Settings', 'DynamicMaintenanceTemplate'].map(function (c) {
              return '<option value="' + c + '"' + (S.collection === c ? ' selected' : '') + '>' + c + '</option>';
            }).join('') +
          '</select>' +
        '</div>'
      ) : '') +
      rowsHtml;
  }

  window.AuditSafetyUI = {
    refresh: loadData,
    setView: function (v) { S.view = v; loadData(); },
    setSearch: function (q) { S.q = String(q || '').trim(); loadData(); },
    setSource: function (src) { S.source = src || ''; loadData(); },
    setCollection: function (col) { S.collection = col || ''; loadData(); },
    restore: restoreBackup
  };

  function watchSettingsUnlock() {
    // Poll briefly for Superuser unlock / Settings tab visibility
    var lastLoadedTok = '';
    setInterval(function () {
      var wrap = $('suSettingsContentWrap');
      var tab = $('settings');
      var tok = sessionStorage.getItem('fleetSuperuserToken') || '';
      if (wrap && tab && tab.classList.contains('active') && wrap.style.display !== 'none' && tok) {
        if (!$('auditSafetyPanel') || lastLoadedTok !== tok) {
          lastLoadedTok = tok;
          loadData();
        }
      }
    }, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchSettingsUnlock);
  else watchSettingsUnlock();
})();
