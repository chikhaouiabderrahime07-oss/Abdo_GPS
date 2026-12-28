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
