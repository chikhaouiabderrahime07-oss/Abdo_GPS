/* ═══════════════════════════════════════════════════════════════════════
 * frontend-fuel-transport.js — Transport Report, Gasoil Plus & Fuel Center
 * Merged from: transport-report.js, gasoil-reports-plus.js, fuel-center.js
 * ═══════════════════════════════════════════════════════════════════════ */

(function () {
  class TransportReportSection {
    constructor() {
      this.rows = [];
      this.filteredRows = [];
      this.trucks = [];
      this.preview = null;
      this.initialized = false;
      this.stylesInjected = false;
      this.root = null;
      this.currentPage = 1;
      this.perPage = 20;
      this.locationLabelCache = new Map();
      this.locationPromiseCache = new Map();
      this.locationHydrationTimer = null;
      this.importRows = [];
      this.importSummary = null;
      this.importFile = null;
      this.importInFlight = false;
      this.importCancelled = false;
      this.xlsxLoaderPromise = null;
      this.sortKey = 'requestedStartAt';
      this.sortDir = 'desc';
      this.maxImportBatch = 10000;
      this.maxAnalyzeRows = 100000;
      this.editingRow = null;
      this.selectedRowIds = new Set();

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.mount());
      } else {
        this.mount();
      }
    }

    api(path) {
      const base = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl)
        ? FLEET_CONFIG.API.baseUrl
        : '';
      return `${base}${path}`;
    }

    injectStyles() {
      if (this.stylesInjected) return;
      const style = document.createElement('style');
      style.textContent = `
        #transportReportApp { display:block; }
        .transport-shell { display:grid; gap:12px; }
        .transport-card {
          background:#ffffff;
          border:1px solid #e2e8f0;
          border-radius:14px;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
          overflow:hidden;
        }
        .transport-card.dark {
          background:#ffffff;
          color:inherit;
          border-color:#e2e8f0;
        }
        .transport-card-header {
          padding:12px 14px;
          display:flex;
          justify-content:space-between;
          align-items:center;
          gap:10px;
          flex-wrap:wrap;
          border-bottom:1px solid #eef2f7;
        }
        .transport-card-body { padding:12px 14px; }
        .transport-title {
          margin:0;
          font-size:14px;
          font-weight:800;
          color:#0f172a;
          display:flex;
          align-items:center;
          gap:8px;
        }
        .transport-subtitle { display:none; }
        .transport-badge,
        .transport-filter-chip {
          display:inline-flex;
          align-items:center;
          gap:7px;
          padding:6px 10px;
          border-radius:999px;
          font-size:11px;
          font-weight:800;
          white-space:nowrap;
          color:#075985;
          background:#eff6ff;
          border:1px solid #bfdbfe;
        }

        .transport-intake-grid {
          display:grid;
          grid-template-columns: minmax(360px, 1.2fr) minmax(320px, 1fr);
          gap:12px;
          align-items:start;
        }
        .transport-intake-card {
          border:1px solid #e2e8f0;
          border-radius:12px;
          background:#f8fafc;
          padding:12px;
        }
        .transport-intake-card.import-primary {
          border-color:#bfdbfe;
          background:linear-gradient(180deg, #f8fbff 0%, #f8fafc 100%);
        }
        .transport-section-label {
          font-size:10px;
          font-weight:800;
          text-transform:uppercase;
          letter-spacing:0.08em;
          color:#64748b;
          margin-bottom:4px;
        }
        .transport-section-title {
          font-size:13px;
          font-weight:800;
          color:#0f172a;
          display:flex;
          align-items:center;
          gap:8px;
        }
        .transport-section-subtitle {
          font-size:11px;
          color:#64748b;
          margin-top:2px;
        }
        .transport-dropzone {
          margin-top:10px;
          border:1.5px dashed #93c5fd;
          border-radius:12px;
          background:#ffffff;
          padding:12px;
          transition:all 0.2s ease;
        }
        .transport-dropzone.dragover {
          border-color:#0084a7;
          background:#effbfd;
          box-shadow:0 0 0 3px rgba(0, 132, 167, 0.08);
        }
        .transport-file-name {
          margin-top:8px;
          font-size:12px;
          font-weight:700;
          color:#0f172a;
          word-break:break-word;
        }
        .transport-file-hint {
          margin-top:4px;
          font-size:11px;
          color:#64748b;
        }
        .transport-import-actions {
          display:flex;
          gap:8px;
          flex-wrap:wrap;
          align-items:center;
          margin-top:10px;
        }
        .transport-import-filters {
          display:grid;
          grid-template-columns: 1fr 1fr 110px;
          gap:10px;
          align-items:end;
          margin-top:10px;
        }
        .transport-import-summary {
          margin-top:10px;
          border:1px solid #dbeafe;
          border-radius:10px;
          background:#ffffff;
          padding:10px 12px;
        }
        .transport-import-summary.empty {
          color:#64748b;
          border-style:dashed;
          background:#f8fafc;
        }
        .transport-import-meta {
          display:grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap:8px;
          margin-top:10px;
        }
        .transport-import-stat {
          border:1px solid #e2e8f0;
          border-radius:10px;
          background:#f8fafc;
          padding:8px 10px;
        }
        .transport-import-stat .label {
          font-size:10px;
          font-weight:800;
          text-transform:uppercase;
          letter-spacing:0.05em;
          color:#64748b;
          margin-bottom:4px;
        }
        .transport-import-stat .value {
          font-size:15px;
          font-weight:800;
          color:#0f172a;
        }
        .transport-import-list {
          margin-top:10px;
          display:flex;
          flex-wrap:wrap;
          gap:6px;
        }
        .transport-import-chip {
          display:inline-flex;
          align-items:center;
          gap:6px;
          padding:5px 9px;
          border-radius:999px;
          font-size:11px;
          font-weight:700;
          border:1px solid #cbd5e1;
          background:#ffffff;
          color:#0f172a;
        }
        .transport-import-chip.warn {
          background:#fff7ed;
          border-color:#fed7aa;
          color:#9a3412;
        }
        .transport-import-chip.good {
          background:#ecfdf5;
          border-color:#bbf7d0;
          color:#166534;
        }
        .transport-import-chip.info {
          background:#eff6ff;
          border-color:#bfdbfe;
          color:#075985;
        }
        .transport-progress {
          margin-top:10px;
          display:none;
        }
        .transport-progress.active { display:block; }
        .transport-progress-bar {
          height:8px;
          border-radius:999px;
          background:#e2e8f0;
          overflow:hidden;
        }
        .transport-progress-fill {
          height:100%;
          width:0%;
          background:linear-gradient(90deg, #0084a7, #0f766e);
          transition:width 0.2s ease;
        }
        .transport-progress-text {
          margin-top:6px;
          font-size:11px;
          font-weight:700;
          color:#334155;
          display:flex;
          justify-content:space-between;
          gap:10px;
          flex-wrap:wrap;
        }
        .transport-import-log {
          margin-top:10px;
          max-height:140px;
          overflow:auto;
          background:#0f172a;
          color:#e2e8f0;
          border-radius:10px;
          padding:10px 12px;
          font-size:11px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          display:none;
          white-space:pre-wrap;
        }
        .transport-import-log.active { display:block; }
        .transport-hidden-input { display:none; }
        .transport-mini-note {
          margin-top:8px;
          font-size:11px;
          color:#64748b;
        }
        .transport-manual-grid {
          display:grid;
          grid-template-columns: 160px 1fr 1fr;
          gap:10px;
          align-items:end;
        }
        .transport-form-grid {
          display:grid;
          grid-template-columns: 160px 190px 190px minmax(220px, 1fr);
          gap:10px;
          align-items:end;
        }
        .transport-filter-grid {
          display:grid;
          grid-template-columns: repeat(6, minmax(120px, 1fr));
          gap:10px;
          align-items:end;
          margin-top:10px;
        }
        .transport-action-row,
        .transport-toolbar {
          display:flex;
          gap:8px;
          flex-wrap:wrap;
          align-items:center;
          margin-top:10px;
        }
        .transport-action-row .btn-primary,
        .transport-action-row .btn-secondary,
        .transport-toolbar .btn-primary,
        .transport-toolbar .btn-secondary {
          min-height:38px;
          border-radius:8px;
          font-size:12px;
          padding:8px 12px;
        }
        .transport-btn-accent {
          background:#0084a7 !important;
          color:#ffffff !important;
          border:none !important;
          box-shadow:none;
        }
        .transport-btn-info {
          background:#0f172a !important;
          color:#ffffff !important;
          border:none !important;
          box-shadow:none;
        }
        .transport-btn-warning {
          background:#fff7ed !important;
          color:#c2410c !important;
          border:1px solid #fdba74 !important;
        }
        .transport-preview-empty,
        .transport-preview-ready {
          margin-top:10px;
          border:1px dashed #cbd5e1;
          border-radius:10px;
          padding:10px 12px;
          background:#f8fafc;
          color:#64748b;
          font-size:12px;
        }
        .transport-preview-ready {
          border-style:solid;
          color:#1e293b;
        }
        .transport-preview-head {
          display:flex;
          justify-content:space-between;
          align-items:flex-start;
          gap:10px;
          flex-wrap:wrap;
        }
        .transport-preview-title {
          font-size:13px;
          font-weight:800;
          color:#0f172a;
          margin-bottom:4px;
        }
        .transport-preview-sub {
          font-size:12px;
          color:#64748b;
        }
        .transport-kpis {
          display:flex;
          flex-wrap:wrap;
          gap:8px;
          margin-top:10px;
        }
        .transport-kpi {
          min-width:118px;
          padding:8px 10px;
          border:1px solid #dbeafe;
          border-radius:10px;
          background:#ffffff;
        }
        .transport-kpi-label,
        .transport-summary-label {
          font-size:10px;
          font-weight:800;
          text-transform:uppercase;
          letter-spacing:0.05em;
          color:#64748b;
          margin-bottom:4px;
        }
        .transport-kpi-value,
        .transport-summary-value {
          font-size:15px;
          font-weight:800;
          color:#0f172a;
          line-height:1.15;
        }
        .transport-summary-grid {
          display:flex;
          flex-wrap:wrap;
          gap:8px;
          margin-bottom:8px;
        }
        .transport-summary-card {
          display:flex;
          align-items:baseline;
          gap:8px;
          padding:8px 10px;
          border-radius:10px;
          border:1px solid #e2e8f0;
          background:#f8fafc;
        }
        .transport-summary-card.accent {
          background:#eefbfd;
          border-color:#bae6fd;
        }
        .transport-inline-list {
          display:flex;
          flex-wrap:wrap;
          gap:6px;
          margin-top:8px;
        }
        .transport-pill {
          display:inline-flex;
          align-items:center;
          gap:6px;
          padding:5px 9px;
          border-radius:999px;
          background:#ffffff;
          border:1px solid #cbd5e1;
          color:#0f172a;
          font-size:11px;
          font-weight:700;
        }
        .transport-pill.soft {
          background:#eff6ff;
          color:#075985;
          border-color:#bfdbfe;
        }
        .transport-pill.good {
          background:#ecfdf5;
          color:#166534;
          border-color:#bbf7d0;
        }
        .transport-pill.warn {
          background:#fff7ed;
          color:#9a3412;
          border-color:#fed7aa;
        }
        .transport-warnings {
          display:flex;
          flex-wrap:wrap;
          gap:6px;
          margin-top:8px;
        }
        .transport-warning {
          display:inline-flex;
          align-items:center;
          gap:7px;
          border-radius:999px;
          border:1px solid #fed7aa;
          background:#fff7ed;
          color:#9a3412;
          padding:6px 10px;
          font-size:11px;
          font-weight:700;
        }
        .transport-results-meta {
          margin-top:10px;
          display:flex;
          justify-content:space-between;
          gap:10px;
          align-items:center;
          flex-wrap:wrap;
          color:#64748b;
          font-size:11px;
          font-weight:700;
        }
        .transport-table-wrap {
          margin-top:10px;
          overflow:auto;
          border:1px solid #e2e8f0;
          border-radius:12px;
          background:#ffffff;
          max-height:calc(100vh - 330px);
        }
        .transport-table {
          width:100%;
          border-collapse:separate;
          border-spacing:0;
          min-width:1180px;
        }
        .transport-table th {
          position:sticky;
          top:0;
          z-index:1;
          background:#f8fafc;
          color:#0f172a;
          text-align:left;
          font-size:10px;
          font-weight:800;
          text-transform:uppercase;
          letter-spacing:0.06em;
          padding:10px 8px;
          border-bottom:1px solid #e2e8f0;
          white-space:nowrap;
        }
        .transport-table td {
          padding:9px 8px;
          border-bottom:1px solid #eef2f7;
          vertical-align:top;
          color:#1e293b;
          font-size:12px;
          background:#ffffff;
        }
        .transport-table tbody tr:nth-child(even) td { background:#fcfdff; }
        .transport-table tbody tr:hover td { background:#f8fbfc; }
        .transport-row-selected td { background:#ecfeff !important; }
        .transport-select-col {
          width:44px;
          text-align:center;
        }
        .transport-checkbox {
          width:16px;
          height:16px;
          accent-color:#0084a7;
          cursor:pointer;
        }
        .transport-bulk-bar {
          display:flex;
          justify-content:space-between;
          align-items:center;
          gap:10px;
          flex-wrap:wrap;
          padding:10px 12px;
          border:1px solid #e2e8f0;
          border-radius:12px;
          background:#f8fafc;
          margin-bottom:10px;
        }
        .transport-bulk-count {
          font-size:12px;
          font-weight:800;
          color:#0f172a;
        }
        .transport-bulk-actions {
          display:flex;
          gap:8px;
          flex-wrap:wrap;
          align-items:center;
        }
        .transport-btn-danger {
          background:#fff1f2;
          color:#be123c;
          border:1px solid #fecdd3;
        }
        .transport-btn-danger:hover {
          background:#ffe4e6;
          color:#9f1239;
          border-color:#fda4af;
        }
        .transport-row-issue td { background:#fff7ed !important; }
        .transport-row-title {
          font-weight:800;
          color:#0f172a;
          font-size:12px;
          line-height:1.35;
        }
        .transport-row-sub {
          font-size:11px;
          color:#64748b;
          line-height:1.4;
          margin-top:2px;
        }
        .transport-row-sub.route {
          display:flex;
          gap:6px;
          align-items:flex-start;
        }
        .transport-source {
          display:inline-flex;
          align-items:center;
          gap:6px;
          padding:5px 8px;
          border-radius:999px;
          font-size:10px;
          font-weight:800;
          white-space:nowrap;
          border:1px solid #dbeafe;
          background:#eff6ff;
          color:#075985;
        }
        .transport-source.odometer {
          border-color:#bbf7d0;
          background:#ecfdf5;
          color:#166534;
        }
        .transport-source.gps-distance {
          border-color:#fde68a;
          background:#fffbeb;
          color:#92400e;
        }
        .transport-actions { display:flex; gap:6px; flex-wrap:wrap; }
        .transport-small-btn {
          display:inline-flex;
          align-items:center;
          gap:6px;
          padding:7px 10px;
          border-radius:8px;
          background:#ffffff;
          border:1px solid #e2e8f0;
          color:#0f172a;
          font-size:11px;
          font-weight:800;
          cursor:pointer;
        }
        .transport-small-btn:hover { background:#f8fafc; }
        .transport-small-btn.danger {
          color:#b91c1c;
          border-color:#fecaca;
          background:#fff5f5;
        }
        .transport-empty-row {
          text-align:center;
          color:#64748b;
          padding:18px 12px !important;
          font-weight:700;
          background:#ffffff !important;
        }
        .transport-pagination {
          margin-top:10px;
          display:flex;
          justify-content:space-between;
          gap:10px;
          align-items:center;
          flex-wrap:wrap;
        }
        .transport-pagination-group {
          display:flex;
          gap:6px;
          align-items:center;
          flex-wrap:wrap;
        }
        .transport-page-btn {
          min-width:34px;
          height:34px;
          padding:0 10px;
          border:none;
          border-radius:8px;
          cursor:pointer;
          font-weight:800;
          background:#f1f5f9;
          color:#334155;
        }
        .transport-page-btn.active {
          background:#0084a7;
          color:#ffffff;
        }
        .transport-page-btn:disabled {
          opacity:0.45;
          cursor:not-allowed;
        }
        .transport-table-note {
          font-size:11px;
          font-weight:700;
          color:#64748b;
        }
        .transport-toast {
          position:fixed;
          right:20px;
          bottom:20px;
          z-index:999999;
          border-radius:12px;
          padding:12px 14px;
          font-size:12px;
          font-weight:800;
          color:#ffffff;
          background:#0f172a;
          box-shadow:0 16px 34px rgba(15, 23, 42, 0.28);
        }
        @media (max-width: 1400px) {
          .transport-intake-grid { grid-template-columns: 1fr; }
          .transport-form-grid { grid-template-columns: repeat(2, minmax(180px, 1fr)); }
          .transport-manual-grid { grid-template-columns: repeat(2, minmax(180px, 1fr)); }
          .transport-filter-grid { grid-template-columns: repeat(3, minmax(120px, 1fr)); }
          .transport-import-filters { grid-template-columns: repeat(3, minmax(120px, 1fr)); }
        }
        @media (max-width: 900px) {
          .transport-card-header,
          .transport-card-body { padding:10px 12px; }
          .transport-form-grid,
          .transport-manual-grid,
          .transport-filter-grid,
          .transport-import-filters,
          .transport-import-meta { grid-template-columns: 1fr; }
          .transport-summary-grid { display:grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .transport-action-row,
          .transport-toolbar { flex-direction:column; align-items:stretch; }
          .transport-table-wrap { max-height:none; }
          .transport-pagination { align-items:stretch; }
          .transport-pagination-group { width:100%; justify-content:center; }
        }
      `;
      document.head.appendChild(style);
      this.stylesInjected = true;
    }

    mount() {
      this.injectStyles();
      this.root = document.getElementById('transportReportApp') || document.getElementById('transportReportAppInDispo');
      if (!this.root) return;
      if (!this.initialized || !this.root.querySelector('.transport-shell')) {
        this.root.innerHTML = this.renderLayout();
        this.cacheElements();
        this.bindEvents();
        this.setDefaultDates();
        this.initialized = true;
      }
      this.attachTabHook();
      this.loadTrucks();
      this.loadRows();
    }

    attachTabHook() {
      const btn = document.querySelector('[data-tab="transportReport"]');
      if (btn && !btn.dataset.transportBound) {
        btn.addEventListener('click', () => this.onTabOpen());
        btn.dataset.transportBound = '1';
      }
    }

    onTabOpen() {
      const host = document.getElementById('transportReportApp') || document.getElementById('transportReportAppInDispo');
      if (!this.initialized || !host || !host.querySelector('.transport-shell')) {
        this.initialized = false;
        this.mount();
      }
      if (!this.initialized) return;
      this.loadTrucks();
      this.loadRows();
      if (this.fromInput && this.toInput && (!this.fromInput.value || !this.toInput.value)) this.setDefaultDates();
    }


    renderLayout() {
      return `
        <div class="transport-shell">
          <div class="transport-card">
            <div class="transport-card-header">
              <div>
                <h3 class="transport-title"><i class="fa-solid fa-table"></i> Rapport transport</h3>
              </div>
              <div class="transport-badge"><i class="fa-solid fa-layer-group"></i> Import Excel principal • manuel conservé • 20 / page</div>
            </div>
            <div class="transport-card-body">
              <div class="transport-intake-grid">
                <div class="transport-intake-card import-primary">
                  <div class="transport-section-label">Mode principal</div>
                  <div class="transport-section-title"><i class="fa-solid fa-file-arrow-up"></i> Import mission Excel</div>
                  <div class="transport-section-subtitle">Le fichier “Suivi de Mission.xlsx” est lu automatiquement. Colonnes clés reconnues: Camions, DH de départ, DH de fin de mission.</div>

                  <div class="transport-dropzone" id="transportImportDropzone">
                    <input type="file" id="transportImportFile" class="transport-hidden-input" accept=".xlsx,.xls,.csv">
                    <div class="transport-import-actions" style="margin-top:0;">
                      <button class="btn-primary transport-btn-accent" id="transportImportPickBtn"><i class="fa-solid fa-folder-open"></i> Choisir Excel</button>
                      <button class="btn-secondary" id="transportImportAnalyzeBtn"><i class="fa-solid fa-magnifying-glass"></i> Analyser</button>
                      <button class="btn-primary transport-btn-info" id="transportImportRunBtn" disabled><i class="fa-solid fa-bolt"></i> Importer absentes</button>
                      <button class="btn-secondary" id="transportImportCancelBtn" disabled><i class="fa-solid fa-stop"></i> Arrêter</button>
                    </div>
                    <div class="transport-file-name" id="transportImportFileName">Aucun fichier sélectionné</div>
                    <div class="transport-file-hint">Vous pouvez cliquer ou glisser-déposer le fichier ici.</div>
                  </div>

                  <div class="transport-import-filters">
                    <div class="form-group">
                      <label>Du (optionnel)</label>
                      <input type="date" id="transportImportStart">
                    </div>
                    <div class="form-group">
                      <label>Au (optionnel)</label>
                      <input type="date" id="transportImportEnd">
                    </div>
                    <div class="form-group">
                      <label>Lot max</label>
                      <input type="number" id="transportImportBatch" min="1" max="10000" step="1" value="1000">
                    </div>
                  </div>

                  <div id="transportImportSummary" class="transport-import-summary empty">
                    Choisissez le fichier mission, lancez <strong>Analyser</strong>, puis <strong>Importer absentes</strong>. Le système reconnaît le camion, lit les dates, ignore les doublons et calcule le reste via GPS.
                  </div>

                  <div class="transport-progress" id="transportImportProgress">
                    <div class="transport-progress-bar"><div class="transport-progress-fill" id="transportImportProgressFill"></div></div>
                    <div class="transport-progress-text">
                      <span id="transportImportProgressText">Import en attente</span>
                      <span id="transportImportProgressCount">0 / 0</span>
                    </div>
                  </div>

                  <div class="transport-import-log" id="transportImportLog"></div>
                </div>

                <div class="transport-intake-card">
                  <div class="transport-section-label">Mode secondaire</div>
                  <div class="transport-section-title"><i class="fa-solid fa-pen"></i> Ajout manuel</div>
                  <div class="transport-section-subtitle">Toujours disponible pour corriger ou ajouter une mission isolée.</div>

                  <div class="transport-form-grid transport-manual-grid" style="margin-top:10px;">
                    <div class="form-group">
                      <label>Camion</label>
                      <select id="transportTruckSelect"><option value="">-- Choisir un camion --</option></select>
                    </div>
                    <div class="form-group">
                      <label>Date / Heure départ</label>
                      <input type="datetime-local" id="transportStartInput">
                    </div>
                    <div class="form-group">
                      <label>Date / Heure fin</label>
                      <input type="datetime-local" id="transportEndInput">
                    </div>
                    <div class="form-group" style="grid-column: 1 / -1;">
                      <label>Observation</label>
                      <input type="text" id="transportNoteInput" placeholder="Ex: Livraison Alger - Biskra">
                    </div>
                  </div>

                  <div class="transport-action-row">
                    <button class="btn-primary transport-btn-accent" id="transportCalcBtn"><i class="fa-solid fa-calculator"></i> Calculer</button>
                    <button class="btn-primary transport-btn-info" id="transportSaveBtn"><i class="fa-solid fa-floppy-disk"></i> Ajouter</button>
                    <button class="btn-secondary" id="transportReloadBtn"><i class="fa-solid fa-rotate"></i> Actualiser</button>
                    <button class="btn-secondary" id="transportExportBtn"><i class="fa-solid fa-file-excel"></i> Export Excel filtré</button>
                    <button class="btn-secondary" id="transportRebuildBtn"><i class="fa-solid fa-arrows-rotate"></i> Re-scan GPS</button>
                    <button class="btn-secondary transport-btn-warning" id="transportCleanRebuildBtn"><i class="fa-solid fa-broom"></i> Nettoyer auto + re-scan</button>
                  </div>
                  <div class="transport-mini-note">Astuce: l’import Excel remplit la feuille automatiquement. Le mode manuel reste pour les exceptions.</div>
                </div>
              </div>

              <div id="transportPreview" class="transport-preview-empty">Choisissez un camion, une période, puis cliquez sur <strong>Calculer</strong> pour préparer la ligne avant ajout.</div>
            </div>
          </div>

          <div class="transport-card">
            <div class="transport-card-header">
              <div>
                <h3 class="transport-title"><i class="fa-solid fa-table-list"></i> Feuille enregistrée</h3>
              </div>
              <div class="transport-filter-chip"><i class="fa-solid fa-file-excel"></i> Export = tout le filtré • nombres sommables</div>
            </div>
            <div class="transport-card-body">
              <div class="transport-summary-grid" id="transportSummaryGrid"></div>

              <div class="transport-filter-grid">
                <div class="form-group">
                  <label>Recherche</label>
                  <input type="text" id="transportFilterText" placeholder="Camion, lieu, observation...">
                </div>
                <div class="form-group">
                  <label>Camion</label>
                  <select id="transportFilterTruck"><option value="all">Tous les camions</option></select>
                </div>
                <div class="form-group">
                  <label>Du</label>
                  <input type="date" id="transportFilterStart">
                </div>
                <div class="form-group">
                  <label>Au</label>
                  <input type="date" id="transportFilterEnd">
                </div>
                <div class="form-group">
                  <label>Source KM</label>
                  <select id="transportFilterSource">
                    <option value="all">Toutes</option>
                    <option value="odometer">Odomètre</option>
                    <option value="gps-distance">Trace GPS</option>
                  </select>
                </div>
                <div class="form-group">
                  <label>État</label>
                  <select id="transportFilterWarning">
                    <option value="all">Toutes</option>
                    <option value="clean">Sans avertissement</option>
                    <option value="warning">Avec avertissement</option>
                    <option value="issue">À revoir / non calculées</option>
                    <option value="ok">Calculées</option>
                  </select>
                </div>
              </div>

              <div class="transport-toolbar">
                <button class="btn-secondary" id="transportApplyFiltersBtn"><i class="fa-solid fa-filter"></i> Appliquer</button>
                <button class="btn-secondary" id="transportClearFiltersBtn"><i class="fa-solid fa-rotate-left"></i> Réinitialiser</button>
                <button class="btn-secondary" id="transportRetryIssuesBtn"><i class="fa-solid fa-wand-magic-sparkles"></i> Rechecker lignes à revoir</button>
              </div>

              <div class="transport-bulk-bar">
                <div class="transport-bulk-count" id="transportSelectedCount">0 ligne(s) sélectionnée(s)</div>
                <div class="transport-bulk-actions">
                  <button class="btn-secondary" id="transportSelectAllFilteredBtn"><i class="fa-solid fa-check-double"></i> Tout sélectionner (filtre)</button>
                  <button class="btn-secondary" id="transportClearSelectionBtn" disabled><i class="fa-solid fa-eraser"></i> Effacer sélection</button>
                  <button class="btn-secondary transport-btn-danger" id="transportDeleteSelectedBtn" disabled><i class="fa-solid fa-trash-can"></i> Supprimer sélection</button>
                </div>
              </div>

              <div class="transport-results-meta">
                <div id="transportResultsMeta">Chargement de la feuille...</div>
                <div class="transport-table-note">Tri asc/desc sur les colonnes • édition possible</div>
              </div>

              <div class="transport-table-wrap">
                <table class="transport-table">
                  <thead>
                    <tr>
                      <th class="transport-select-col"><input type="checkbox" id="transportSelectPageCheckbox" class="transport-checkbox" title="Sélectionner toutes les lignes visibles de la page"></th>
                      <th data-sort="rowNumber">#</th>
                      <th data-sort="truckName">Camion / trajet</th>
                      <th data-sort="requestedStartAt">DH départ</th>
                      <th data-sort="requestedEndAt">DH fin</th>
                      <th data-sort="kmTotal">KM totale</th>
                      <th data-sort="fuelStart">Carb. départ</th>
                      <th data-sort="fuelEnd">Carb. fin</th>
                      <th data-sort="refillCount">Pleins</th>
                      <th data-sort="fuelConsumedTotal">Conso gasoil</th>
                      <th data-sort="distanceSource">Source KM</th>
                      <th data-sort="status">État</th>
                      <th data-sort="note">Observation</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody id="transportRowsBody">
                    <tr><td colspan="14" class="transport-empty-row"><i class="fa-solid fa-circle-notch fa-spin"></i> Chargement...</td></tr>
                  </tbody>
                </table>
              </div>

              <div class="transport-pagination">
                <div class="transport-pagination-group">
                  <button class="transport-page-btn" id="transportPrevPageBtn"><i class="fa-solid fa-chevron-left"></i></button>
                  <div id="transportPageNumbers" class="transport-pagination-group"></div>
                  <button class="transport-page-btn" id="transportNextPageBtn"><i class="fa-solid fa-chevron-right"></i></button>
                </div>
                <div class="transport-table-note" id="transportPageMeta">Page 1</div>
              </div>
            </div>
          </div>
        </div>
        <div class="transport-edit-modal" id="transportEditModal" style="display:none;">
          <div class="transport-edit-dialog">
            <div class="transport-edit-head">
              <strong id="transportEditTitle">Modifier la ligne</strong>
              <button class="transport-small-btn" type="button" id="transportEditCloseBtn"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="transport-edit-grid">
              <div class="form-group"><label>Camion</label><select id="transportEditTruck"></select></div>
              <div class="form-group"><label>DH départ</label><input type="datetime-local" id="transportEditStart"></div>
              <div class="form-group"><label>DH fin</label><input type="datetime-local" id="transportEditEnd"></div>
              <div class="form-group"><label>KM totale</label><input type="number" step="0.01" id="transportEditKm"></div>
              <div class="form-group"><label>Carb. départ</label><input type="number" step="0.01" id="transportEditFuelStart"></div>
              <div class="form-group"><label>Carb. fin</label><input type="number" step="0.01" id="transportEditFuelEnd"></div>
              <div class="form-group"><label>Litres ajoutés</label><input type="number" step="0.01" id="transportEditFuelAdded"></div>
              <div class="form-group"><label>Conso gasoil</label><input type="number" step="0.01" id="transportEditFuelConsumed"></div>
              <div class="form-group"><label>Lieu départ</label><input type="text" id="transportEditStartLocation"></div>
              <div class="form-group"><label>Lieu fin</label><input type="text" id="transportEditEndLocation"></div>
              <div class="form-group"><label>État</label><select id="transportEditStatus"><option value="ok">Calculée</option><option value="issue">À revoir</option></select></div>
              <div class="form-group"><label>Raison / observation système</label><input type="text" id="transportEditIssueReason"></div>
              <div class="form-group" style="grid-column:1 / -1;"><label>Observation</label><textarea id="transportEditNote" rows="3"></textarea></div>
            </div>
            <div class="transport-edit-actions">
              <button class="btn-secondary" id="transportEditCancelBtn">Annuler</button>
              <button class="btn-secondary" id="transportEditRecalcBtn"><i class="fa-solid fa-arrows-rotate"></i> Recalculer GPS</button>
              <button class="btn-primary transport-btn-info" id="transportEditSaveBtn"><i class="fa-solid fa-floppy-disk"></i> Sauver</button>
            </div>
          </div>
        </div>
      `;
    }



    cacheElements() {
      this.truckSelect = document.getElementById('transportTruckSelect');
      this.fromInput = document.getElementById('transportStartInput');
      this.toInput = document.getElementById('transportEndInput');
      this.noteInput = document.getElementById('transportNoteInput');
      this.previewEl = document.getElementById('transportPreview');
      this.rowsBody = document.getElementById('transportRowsBody');
      this.calcBtn = document.getElementById('transportCalcBtn');
      this.saveBtn = document.getElementById('transportSaveBtn');
      this.reloadBtn = document.getElementById('transportReloadBtn');
      this.exportBtn = document.getElementById('transportExportBtn');
      this.rebuildBtn = document.getElementById('transportRebuildBtn');
      this.cleanRebuildBtn = document.getElementById('transportCleanRebuildBtn');
      this.summaryGrid = document.getElementById('transportSummaryGrid');
      this.filterText = document.getElementById('transportFilterText');
      this.filterTruck = document.getElementById('transportFilterTruck');
      this.filterStart = document.getElementById('transportFilterStart');
      this.filterEnd = document.getElementById('transportFilterEnd');
      this.filterSource = document.getElementById('transportFilterSource');
      this.filterWarning = document.getElementById('transportFilterWarning');
      this.applyFiltersBtn = document.getElementById('transportApplyFiltersBtn');
      this.clearFiltersBtn = document.getElementById('transportClearFiltersBtn');
      this.retryIssuesBtn = document.getElementById('transportRetryIssuesBtn');
      this.selectAllFilteredBtn = document.getElementById('transportSelectAllFilteredBtn');
      this.clearSelectionBtn = document.getElementById('transportClearSelectionBtn');
      this.deleteSelectedBtn = document.getElementById('transportDeleteSelectedBtn');
      this.selectedCountEl = document.getElementById('transportSelectedCount');
      this.selectPageCheckbox = document.getElementById('transportSelectPageCheckbox');
      this.resultsMeta = document.getElementById('transportResultsMeta');
      this.prevPageBtn = document.getElementById('transportPrevPageBtn');
      this.nextPageBtn = document.getElementById('transportNextPageBtn');
      this.pageNumbersEl = document.getElementById('transportPageNumbers');
      this.pageMetaEl = document.getElementById('transportPageMeta');
      this.sortHeaders = Array.from(document.querySelectorAll('#transportReportApp [data-sort]'));
      this.editModal = document.getElementById('transportEditModal');
      this.editTitleEl = document.getElementById('transportEditTitle');
      this.editTruck = document.getElementById('transportEditTruck');
      this.editStart = document.getElementById('transportEditStart');
      this.editEnd = document.getElementById('transportEditEnd');
      this.editKm = document.getElementById('transportEditKm');
      this.editFuelStart = document.getElementById('transportEditFuelStart');
      this.editFuelEnd = document.getElementById('transportEditFuelEnd');
      this.editFuelAdded = document.getElementById('transportEditFuelAdded');
      this.editFuelConsumed = document.getElementById('transportEditFuelConsumed');
      this.editStartLocation = document.getElementById('transportEditStartLocation');
      this.editEndLocation = document.getElementById('transportEditEndLocation');
      this.editStatus = document.getElementById('transportEditStatus');
      this.editIssueReason = document.getElementById('transportEditIssueReason');
      this.editNote = document.getElementById('transportEditNote');
      this.editCloseBtn = document.getElementById('transportEditCloseBtn');
      this.editCancelBtn = document.getElementById('transportEditCancelBtn');
      this.editSaveBtn = document.getElementById('transportEditSaveBtn');
      this.editRecalcBtn = document.getElementById('transportEditRecalcBtn');

      this.importDropzone = document.getElementById('transportImportDropzone');
      this.importFileInput = document.getElementById('transportImportFile');
      this.importFileNameEl = document.getElementById('transportImportFileName');
      this.importPickBtn = document.getElementById('transportImportPickBtn');
      this.importAnalyzeBtn = document.getElementById('transportImportAnalyzeBtn');
      this.importRunBtn = document.getElementById('transportImportRunBtn');
      this.importCancelBtn = document.getElementById('transportImportCancelBtn');
      this.importSummaryEl = document.getElementById('transportImportSummary');
      this.importStartFilter = document.getElementById('transportImportStart');
      this.importEndFilter = document.getElementById('transportImportEnd');
      this.importBatchInput = document.getElementById('transportImportBatch');
      this.importProgressWrap = document.getElementById('transportImportProgress');
      this.importProgressFill = document.getElementById('transportImportProgressFill');
      this.importProgressText = document.getElementById('transportImportProgressText');
      this.importProgressCount = document.getElementById('transportImportProgressCount');
      this.importLogEl = document.getElementById('transportImportLog');
    }

    bindEvents() {
      if (this.calcBtn) this.calcBtn.addEventListener('click', () => this.calculate(false));
      if (this.saveBtn) this.saveBtn.addEventListener('click', () => this.calculate(true));
      if (this.reloadBtn) this.reloadBtn.addEventListener('click', () => this.loadRows());
      if (this.exportBtn) this.exportBtn.addEventListener('click', () => this.exportXlsx());
      if (this.rebuildBtn) this.rebuildBtn.addEventListener('click', () => this.rebuildRefuels(false));
      if (this.cleanRebuildBtn) this.cleanRebuildBtn.addEventListener('click', () => this.rebuildRefuels(true));
      if (this.applyFiltersBtn) this.applyFiltersBtn.addEventListener('click', () => this.applyFilters(true));
      if (this.clearFiltersBtn) this.clearFiltersBtn.addEventListener('click', () => this.clearFilters());
      if (this.retryIssuesBtn) this.retryIssuesBtn.addEventListener('click', () => this.retryIssueRows());
      if (this.selectAllFilteredBtn) this.selectAllFilteredBtn.addEventListener('click', () => this.toggleSelectAllFiltered());
      if (this.clearSelectionBtn) this.clearSelectionBtn.addEventListener('click', () => this.clearSelection());
      if (this.deleteSelectedBtn) this.deleteSelectedBtn.addEventListener('click', () => this.deleteSelectedRows());
      if (this.selectPageCheckbox) this.selectPageCheckbox.addEventListener('change', (event) => this.toggleSelectCurrentPage(event.target.checked));
      if (this.prevPageBtn) this.prevPageBtn.addEventListener('click', () => this.changePage(this.currentPage - 1));
      if (this.nextPageBtn) this.nextPageBtn.addEventListener('click', () => this.changePage(this.currentPage + 1));

      [this.filterText, this.filterTruck, this.filterStart, this.filterEnd, this.filterSource, this.filterWarning].forEach((el) => {
        if (!el) return;
        const eventName = el.tagName === 'INPUT' ? 'input' : 'change';
        el.addEventListener(eventName, () => this.applyFilters(true));
      });

      if (this.rowsBody) {
        this.rowsBody.addEventListener('click', (event) => {
          const btn = event.target.closest('[data-row-action]');
          if (!btn) return;
          const action = btn.dataset.rowAction;
          const rowId = btn.dataset.rowId;
          if (action === 'delete') this.deleteRow(rowId);
          if (action === 'edit') this.openEditModal(rowId);
          if (action === 'retry') this.retryIssueRows([rowId]);
        });
        this.rowsBody.addEventListener('change', (event) => {
          const checkbox = event.target.closest('[data-row-select]');
          if (!checkbox) return;
          this.toggleRowSelection(checkbox.dataset.rowSelect, checkbox.checked);
        });
      }

      if (Array.isArray(this.sortHeaders)) {
        this.sortHeaders.forEach((header) => {
          header.addEventListener('click', () => this.toggleSort(header.dataset.sort));
        });
      }

      if (this.editCloseBtn) this.editCloseBtn.addEventListener('click', () => this.closeEditModal());
      if (this.editCancelBtn) this.editCancelBtn.addEventListener('click', () => this.closeEditModal());
      if (this.editSaveBtn) this.editSaveBtn.addEventListener('click', () => this.saveEditModal(false));
      if (this.editRecalcBtn) this.editRecalcBtn.addEventListener('click', () => this.saveEditModal(true));

      if (this.importPickBtn && this.importFileInput) {
        this.importPickBtn.addEventListener('click', () => this.importFileInput.click());
      }
      if (this.importFileInput) {
        this.importFileInput.addEventListener('change', (event) => this.handleImportFileChange(event));
      }
      if (this.importAnalyzeBtn) {
        this.importAnalyzeBtn.addEventListener('click', () => this.analyzeImportFile());
      }
      if (this.importRunBtn) {
        this.importRunBtn.addEventListener('click', () => this.importParsedRows());
      }
      if (this.importCancelBtn) {
        this.importCancelBtn.addEventListener('click', () => {
          this.importCancelled = true;
          this.appendImportLog('⏹ Arrêt demandé. Le lot en cours va se terminer puis l’import s’arrêtera.');
        });
      }
      if (this.importDropzone) {
        ['dragenter', 'dragover'].forEach((type) => {
          this.importDropzone.addEventListener(type, (event) => {
            event.preventDefault();
            this.importDropzone.classList.add('dragover');
          });
        });
        ['dragleave', 'dragend', 'drop'].forEach((type) => {
          this.importDropzone.addEventListener(type, () => this.importDropzone.classList.remove('dragover'));
        });
        this.importDropzone.addEventListener('drop', (event) => {
          event.preventDefault();
          const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
          if (!file) return;
          this.assignImportFile(file);
          this.analyzeImportFile();
        });
      }
    }




    assignImportFile(file) {
      this.importFile = file || null;
      this.importRows = [];
      this.importSummary = null;
      if (this.importFileNameEl) {
        this.importFileNameEl.textContent = this.importFile ? `${this.importFile.name} • ${(this.importFile.size / 1024).toFixed(1)} KB` : 'Aucun fichier sélectionné';
      }
      this.updateImportControls();
      this.renderImportSummary();
      this.resetImportProgress();
    }

    handleImportFileChange(event) {
      const file = event && event.target && event.target.files ? event.target.files[0] : null;
      if (!file) return;
      this.assignImportFile(file);
    }

    updateImportControls() {
      if (this.importAnalyzeBtn) this.importAnalyzeBtn.disabled = !this.importFile || this.importInFlight;
      if (this.importRunBtn) this.importRunBtn.disabled = !this.importSummary || !this.importSummary.readyCount || this.importInFlight;
      if (this.importCancelBtn) this.importCancelBtn.disabled = !this.importInFlight;
      if (this.importPickBtn) this.importPickBtn.disabled = this.importInFlight;
    }

    resetImportProgress() {
      if (this.importProgressWrap) this.importProgressWrap.classList.remove('active');
      if (this.importProgressFill) this.importProgressFill.style.width = '0%';
      if (this.importProgressText) this.importProgressText.textContent = 'Import en attente';
      if (this.importProgressCount) this.importProgressCount.textContent = '0 / 0';
      if (this.importLogEl) {
        this.importLogEl.textContent = '';
        this.importLogEl.classList.remove('active');
      }
    }

    appendImportLog(message) {
      if (!this.importLogEl) return;
      this.importLogEl.classList.add('active');
      const time = new Date().toLocaleTimeString('fr-FR');
      this.importLogEl.textContent += `[${time}] ${message}\n`;
      this.importLogEl.scrollTop = this.importLogEl.scrollHeight;
    }

    updateImportProgress(done, total, label) {
      if (!this.importProgressWrap) return;
      this.importProgressWrap.classList.add('active');
      const safeTotal = Math.max(1, Number(total) || 1);
      const safeDone = Math.min(safeTotal, Math.max(0, Number(done) || 0));
      const pct = Math.round((safeDone / safeTotal) * 100);
      if (this.importProgressFill) this.importProgressFill.style.width = `${pct}%`;
      if (this.importProgressText) this.importProgressText.textContent = label || 'Import en cours';
      if (this.importProgressCount) this.importProgressCount.textContent = `${safeDone} / ${safeTotal}`;
    }

    normalizeHeaderKey(value) {
      return String(value || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
    }

    normalizeTruckName(value) {
      return String(value || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '');
    }

    findImportedField(record, aliases) {
      const keys = Object.keys(record || {});
      for (const alias of aliases) {
        if (Object.prototype.hasOwnProperty.call(record, alias) && record[alias] !== null && record[alias] !== '') {
          return record[alias];
        }
        const hit = keys.find((key) => key.includes(alias));
        if (hit && record[hit] !== null && record[hit] !== '') {
          return record[hit];
        }
      }
      return null;
    }

    parseSpreadsheetDate(value) {
      if (value instanceof Date && !Number.isNaN(value.getTime())) return new Date(value.getTime());

      if (typeof value === 'number' && window.XLSX && window.XLSX.SSF && typeof window.XLSX.SSF.parse_date_code === 'function') {
        const parsed = window.XLSX.SSF.parse_date_code(value);
        if (parsed && parsed.y && parsed.m && parsed.d) {
          return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, Math.floor(parsed.S || 0));
        }
      }

      const raw = String(value || '').trim();
      if (!raw) return null;
      const text = raw.replace(/ /g, ' ');

      let match = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[ T](\d{1,2})[:h](\d{2})(?::(\d{2}))?)?$/);
      if (match) {
        const [, dd, mm, yyyy, hh = '0', mi = '0', ss = '0'] = match;
        const date = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
        if (!Number.isNaN(date.getTime())) return date;
      }

      match = text.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[ T](\d{1,2})[:h](\d{2})(?::(\d{2}))?)?$/);
      if (match) {
        const [, yyyy, mm, dd, hh = '0', mi = '0', ss = '0'] = match;
        const date = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
        if (!Number.isNaN(date.getTime())) return date;
      }

      const native = new Date(text);
      return Number.isNaN(native.getTime()) ? null : native;
    }

    formatImportRangeDate(date) {
      if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
      return date.toLocaleDateString('fr-FR');
    }

    // THE FIX: This new safeDate helper strips out "Z" or "+00:00" from backend dates 
    // so that the browser treats them as strict local times instead of converting them!
    safeDate(value) {
      if (value === null || value === undefined) return new Date(value);
      if (value instanceof Date) return value;
      if (typeof value === 'number') return new Date(value);
      let text = String(value).trim();
      if (text.endsWith('Z')) text = text.slice(0, -1);
      else if (text.endsWith('+00:00')) text = text.slice(0, -6);
      const parsed = new Date(text);
      return Number.isNaN(parsed.getTime()) ? new Date(value) : parsed;
    }

    toGpsDatetimeFromDate(date) {
      const d = this.safeDate(date);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }

    toMinuteKey(date) {
      const d = this.safeDate(date);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    buildRowFingerprint(truckName, startValue, endValue) {
      const truckKey = this.normalizeTruckName(truckName);
      const startKey = this.toMinuteKey(startValue);
      const endKey = this.toMinuteKey(endValue);
      return `${truckKey}|${startKey}|${endKey}`;
    }

    getExistingFingerprintSet() {
      return new Set((this.rows || []).map((row) => this.buildRowFingerprint(
        row.truckName || '',
        row.requestedStartAt || row.startAt || row.createdAt,
        row.requestedEndAt || row.endAt || row.createdAt
      )));
    }

    matchTruckByImportName(rawName) {
      const wanted = this.normalizeTruckName(rawName);
      if (!wanted) return null;
      return this.trucks.find((truck) => this.normalizeTruckName(truck.name) === wanted)
        || this.trucks.find((truck) => this.normalizeTruckName(truck.name).startsWith(wanted))
        || this.trucks.find((truck) => this.normalizeTruckName(truck.name).includes(wanted))
        || null;
    }

    buildImportNote(candidate) {
      const parts = [];
      if (candidate.pointLoading || candidate.pointUnloading) {
        parts.push([candidate.pointLoading, candidate.pointUnloading].filter(Boolean).join(' → '));
      }
      if (candidate.client) parts.push(candidate.client);
      if (candidate.driver) parts.push(`Chauffeur: ${candidate.driver}`);
      if (candidate.trailer) parts.push(`Remorque: ${candidate.trailer}`);
      return parts.join(' • ').slice(0, 240);
    }

    async ensureXlsxLibrary() {
      if (window.XLSX) return window.XLSX;
      if (!this.xlsxLoaderPromise) {
        this.xlsxLoaderPromise = new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
          script.async = true;
          script.onload = () => resolve(window.XLSX);
          script.onerror = () => reject(new Error('Impossible de charger le lecteur Excel depuis le CDN.'));
          document.head.appendChild(script);
        });
      }
      return this.xlsxLoaderPromise;
    }

    getImportWindow() {
      const startDate = this.importStartFilter ? this.parseDateValue(this.importStartFilter.value, false) : null;
      const endDate = this.importEndFilter ? this.parseDateValue(this.importEndFilter.value, true) : null;
      return { startDate, endDate };
    }

    rowMatchesImportWindow(row) {
      const { startDate, endDate } = this.getImportWindow();
      if (!startDate && !endDate) return true;
      const rowEnd = row.endDate;
      if (!(rowEnd instanceof Date) || Number.isNaN(rowEnd.getTime())) return false;
      if (startDate && rowEnd < startDate) return false;
      if (endDate && rowEnd > endDate) return false;
      return true;
    }

    summarizeImportRows(rows) {
      const validRows = rows.filter((row) => row.valid);
      const matchedRows = validRows.filter((row) => row.matchedTruck);
      const unmatchedRows = validRows.filter((row) => !row.matchedTruck);
      const duplicatesDb = matchedRows.filter((row) => row.duplicateDb);
      const duplicatesFile = matchedRows.filter((row) => row.duplicateFile);
      const inWindowRows = matchedRows.filter((row) => this.rowMatchesImportWindow(row));
      const readyRows = inWindowRows.filter((row) => !row.duplicateDb && !row.duplicateFile);
      const dates = validRows.map((row) => row.startDate).filter((date) => date instanceof Date && !Number.isNaN(date.getTime())).sort((a, b) => a - b);
      return {
        totalRows: rows.length,
        validCount: validRows.length,
        matchedCount: matchedRows.length,
        unmatchedCount: unmatchedRows.length,
        duplicateDbCount: duplicatesDb.length,
        duplicateFileCount: duplicatesFile.length,
        inWindowCount: inWindowRows.length,
        readyCount: readyRows.length,
        firstDate: dates[0] || null,
        lastDate: dates[dates.length - 1] || null,
        unmatchedNames: Array.from(new Set(unmatchedRows.map((row) => row.truckInput).filter(Boolean))).slice(0, 8),
        sampleRoutes: readyRows.slice(0, 5).map((row) => `${row.matchedTruck ? row.matchedTruck.name : row.truckInput} • ${this.formatDateTime(row.startDate)} → ${this.formatDateTime(row.endDate)}`)
      };
    }

    renderImportSummary() {
      if (!this.importSummaryEl) return;
      if (!this.importSummary) {
        this.importSummaryEl.className = 'transport-import-summary empty';
        this.importSummaryEl.innerHTML = 'Choisissez le fichier mission, lancez <strong>Analyser</strong>, puis <strong>Importer absentes</strong>. Le système reconnaît le camion, lit les dates, ignore les doublons et calcule le reste via GPS.';
        this.updateImportControls();
        return;
      }

      const s = this.importSummary;
      const unmatchedHtml = s.unmatchedNames.length
        ? `<div class="transport-import-list">${s.unmatchedNames.map((name) => `<span class="transport-import-chip warn"><i class="fa-solid fa-triangle-exclamation"></i>${this.escapeHtml(name)}</span>`).join('')}</div>`
        : '';
      const sampleHtml = s.sampleRoutes.length
        ? `<div class="transport-import-list">${s.sampleRoutes.map((item) => `<span class="transport-import-chip info"><i class="fa-solid fa-route"></i>${this.escapeHtml(item)}</span>`).join('')}</div>`
        : '';

      this.importSummaryEl.className = 'transport-import-summary';
      this.importSummaryEl.innerHTML = `
        <div class="transport-preview-head">
          <div>
            <div class="transport-preview-title">Analyse import terminée</div>
            <div class="transport-preview-sub">
              ${s.firstDate ? `${this.escapeHtml(this.formatImportRangeDate(s.firstDate))}` : '-'}
              ${s.lastDate ? ` → ${this.escapeHtml(this.formatImportRangeDate(s.lastDate))}` : ''}
              ${this.importFile ? ` • ${this.escapeHtml(this.importFile.name)}` : ''}
            </div>
          </div>
          <div class="transport-pill good"><i class="fa-solid fa-bolt"></i>${s.readyCount} prête(s) à importer</div>
        </div>

        <div class="transport-import-meta">
          <div class="transport-import-stat"><div class="label">Lignes lues</div><div class="value">${this.formatNumber(s.totalRows, 0)}</div></div>
          <div class="transport-import-stat"><div class="label">Valides</div><div class="value">${this.formatNumber(s.validCount, 0)}</div></div>
          <div class="transport-import-stat"><div class="label">Camions reconnus</div><div class="value">${this.formatNumber(s.matchedCount, 0)}</div></div>
          <div class="transport-import-stat"><div class="label">Dans la fenêtre</div><div class="value">${this.formatNumber(s.inWindowCount, 0)}</div></div>
        </div>

        <div class="transport-import-list">
          <span class="transport-import-chip good"><i class="fa-solid fa-check"></i>À importer: ${this.formatNumber(s.readyCount, 0)}</span>
          <span class="transport-import-chip warn"><i class="fa-solid fa-clone"></i>Doublons BD: ${this.formatNumber(s.duplicateDbCount, 0)}</span>
          <span class="transport-import-chip warn"><i class="fa-solid fa-copy"></i>Doublons fichier: ${this.formatNumber(s.duplicateFileCount, 0)}</span>
          <span class="transport-import-chip ${s.unmatchedCount ? 'warn' : 'good'}"><i class="fa-solid fa-truck"></i>Non reconnus: ${this.formatNumber(s.unmatchedCount, 0)}</span>
        </div>
        ${unmatchedHtml}
        ${sampleHtml}
      `;
      this.updateImportControls();
    }

    async analyzeImportFile() {
      if (!this.importFile) {
        this.showToast('Choisissez d’abord le fichier Excel mission', 'error');
        return;
      }
      try {
        this.updateImportProgress(0, 1, 'Lecture du fichier Excel...');
        const XLSX = await this.ensureXlsxLibrary();
        const buffer = await this.importFile.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: true, raw: true });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) throw new Error('Aucune feuille lisible dans le fichier.');

        const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: false });
        if (!Array.isArray(matrix) || matrix.length < 2) throw new Error('Le fichier ne contient pas assez de lignes.');
        if (matrix.length - 1 > this.maxAnalyzeRows) throw new Error(`Le fichier dépasse la limite d'analyse (${this.maxAnalyzeRows.toLocaleString('fr-FR')} lignes). Découpez-le ou importez par périodes.`);

        const headers = (matrix[0] || []).map((value) => this.normalizeHeaderKey(value));
        const existing = this.getExistingFingerprintSet();
        const fileSeen = new Set();
        const rows = [];

        for (let index = 1; index < matrix.length; index += 1) {
          const line = matrix[index] || [];
          if (!line.some((cell) => cell !== null && cell !== '')) continue;

          const record = {};
          headers.forEach((key, colIndex) => {
            if (key) record[key] = line[colIndex];
          });

          const truckInput = String(this.findImportedField(record, ['camions', 'camion']) || '').trim();
          const startDate = this.parseSpreadsheetDate(this.findImportedField(record, ['dhdedepart']));
          const endDate = this.parseSpreadsheetDate(this.findImportedField(record, ['dhdefindemission', 'dhfinmission', 'dhfin']));
          const pointLoading = String(this.findImportedField(record, ['pointdechargement']) || '').trim();
          const pointUnloading = String(this.findImportedField(record, ['pointdedechargement']) || '').trim();
          const client = String(this.findImportedField(record, ['client']) || '').trim();
          const driver = String(this.findImportedField(record, ['chauffeurs', 'chauffeur', 'driver']) || '').trim();
          const trailer = String(this.findImportedField(record, ['remorques', 'remorque', 'trailer']) || '').trim();

          const candidate = {
            sourceRow: index + 1,
            sourceFileName: this.importFile ? this.importFile.name : '',
            truckInput,
            startDate,
            endDate,
            pointLoading,
            pointUnloading,
            client,
            driver,
            trailer,
            valid: !!truckInput && !!startDate && !!endDate && endDate > startDate
          };
          candidate.issueReason = !truckInput ? 'Camion manquant' : (!startDate || !endDate ? 'Dates manquantes ou illisibles' : (endDate <= startDate ? 'DH fin avant DH départ' : ''));

          candidate.matchedTruck = candidate.valid ? this.matchTruckByImportName(candidate.truckInput) : null;
          if (candidate.matchedTruck && (!candidate.driver || !candidate.trailer)) {
            const tMeta = (window.ui && window.ui.truckDbCache || []).find(d => String(d.deviceId) === String(candidate.matchedTruck.id || candidate.matchedTruck.deviceId));
            if (tMeta) {
              if (!candidate.driver && tMeta.driverName) candidate.driver = tMeta.driverName;
              if (!candidate.trailer && tMeta.trailer) candidate.trailer = tMeta.trailer;
            }
          }
          candidate.note = this.buildImportNote(candidate);
          candidate.fingerprint = candidate.valid && candidate.matchedTruck
            ? this.buildRowFingerprint(candidate.matchedTruck.name, candidate.startDate, candidate.endDate)
            : '';
          candidate.duplicateDb = !!(candidate.fingerprint && existing.has(candidate.fingerprint));
          candidate.duplicateFile = !!(candidate.fingerprint && fileSeen.has(candidate.fingerprint));
          candidate.issueCategory = !candidate.valid ? 'invalid-row' : (!candidate.matchedTruck ? 'truck-unmatched' : '');
          if (!candidate.issueReason && !candidate.matchedTruck) candidate.issueReason = 'Camion non reconnu par le GPS';
          if (candidate.fingerprint) fileSeen.add(candidate.fingerprint);

          rows.push(candidate);
        }

        this.importRows = rows;
        this.importSummary = this.summarizeImportRows(rows);
        this.renderImportSummary();
        this.updateImportProgress(1, 1, `Analyse terminée • feuille: ${sheetName}`);
        this.showToast(`Analyse Excel OK • ${this.importSummary.readyCount} ligne(s) prête(s)`, 'success');
      } catch (error) {
        this.importRows = [];
        this.importSummary = null;
        this.renderImportSummary();
        this.updateImportProgress(0, 1, 'Analyse impossible');
        this.showToast(error.message || 'Erreur lecture Excel', 'error');
      }
    }

    async importParsedRows() {
      if (this.importInFlight) return;
      if (!this.importSummary) {
        this.showToast('Analysez d’abord le fichier puis vérifiez les lignes.', 'error');
        return;
      }

      const batchSizeRaw = Number(this.importBatchInput ? this.importBatchInput.value : 1000);
      const batchSize = Math.min(this.maxImportBatch, Number.isFinite(batchSizeRaw) && batchSizeRaw > 0 ? Math.round(batchSizeRaw) : 1000);
      if (this.importBatchInput) this.importBatchInput.value = String(batchSize);
      const inWindowRows = this.importRows.filter((row) => this.rowMatchesImportWindow(row));
      const issueCandidates = inWindowRows.filter((row) => !row.duplicateDb && !row.duplicateFile && (!row.valid || !row.matchedTruck));
      const readyRows = inWindowRows.filter((row) => row.valid && row.matchedTruck && !row.duplicateDb && !row.duplicateFile);
      const targetRows = readyRows.slice(0, batchSize);
      if (!targetRows.length && !issueCandidates.length) {
        this.showToast('Aucune ligne à importer avec les filtres actuels.', 'error');
        return;
      }

      this.importInFlight = true;
      this.importCancelled = false;
      this.updateImportControls();
      this.resetImportProgress();
      this.updateImportProgress(0, Math.max(targetRows.length, 1), 'Import démarré');
      this.appendImportLog(`📥 ${targetRows.length} ligne(s) sélectionnée(s) pour import.`);
      const errors = [];
      let imported = 0;
      let skipped = 0;
      let issueSaved = 0;
      let completed = 0;
      const knownFingerprints = this.getExistingFingerprintSet();

      for (const row of issueCandidates) {
        try {
          await this.persistImportIssueRow(row, row.issueReason || 'Ligne non importable automatiquement');
          issueSaved += 1;
          this.appendImportLog(`⚠ Ligne ${row.sourceRow} mise en revue: ${row.truckInput || '-'} • ${row.issueReason || 'À corriger manuellement'}`);
        } catch (error) {
          this.appendImportLog(`✗ Ligne ${row.sourceRow} non historisée: ${error.message || 'erreur'}`);
        }
      }

      const queue = targetRows.slice();
      const workerCount = Math.min(8, Math.max(1, queue.length));
      const workers = Array.from({ length: workerCount }, () => (async () => {
        while (queue.length && !this.importCancelled) {
          const row = queue.shift();
          if (!row) break;

          const fingerprint = row.fingerprint;
          if (fingerprint && knownFingerprints.has(fingerprint)) {
            skipped += 1;
            completed += 1;
            this.updateImportProgress(completed, targetRows.length, 'Doublon ignoré');
            this.appendImportLog(`↷ Ligne ${row.sourceRow} ignorée: déjà présente (${row.matchedTruck.name}).`);
            continue;
          }

          try {
            const payload = {
              deviceId: row.matchedTruck.id,
              truckName: row.matchedTruck.name,
              start: this.toGpsDatetimeFromDate(row.startDate),
              end: this.toGpsDatetimeFromDate(row.endDate),
              persist: true,
              note: row.note || '',
              sourceFileName: row.sourceFileName || '',
              sourceRow: row.sourceRow,
              sourceType: 'import'
            };

            const res = await fetch(this.api('/api/transport-report/calculate'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Erreur calcul import');
            imported += 1;
            knownFingerprints.add(fingerprint);
            if (json.savedRow) this.rows.unshift(json.savedRow);
            else if (json.summary) this.rows.unshift(json.summary);
            row.duplicateDb = true;
            completed += 1;
            this.updateImportProgress(completed, targetRows.length, `Import mission ${row.matchedTruck.name}`);
            this.appendImportLog(`✓ Ligne ${row.sourceRow} importée: ${row.matchedTruck.name} • ${this.formatDateTime(row.startDate)} → ${this.formatDateTime(row.endDate)}`);
          } catch (error) {
            const reason = error.message || 'erreur';
            errors.push(`L${row.sourceRow} ${row.truckInput}: ${reason}`);
            completed += 1;
            this.updateImportProgress(completed, targetRows.length, 'Erreur sur une ligne');
            this.appendImportLog(`✗ Ligne ${row.sourceRow} échouée: ${row.truckInput} • ${reason}`);
            try {
              await this.persistImportIssueRow(row, reason);
              issueSaved += 1;
            } catch (persistError) {
              this.appendImportLog(`✗ Ligne ${row.sourceRow} non historisée: ${persistError.message || 'erreur'}`);
            }
          }
        }
      })());

      await Promise.all(workers);

      this.importInFlight = false;
      this.updateImportControls();

      const statusMessage = this.importCancelled
        ? `Import arrêté • ${imported} importée(s), ${errors.length} erreur(s), ${issueSaved} en revue`
        : (errors.length
          ? `Import terminé • ${imported} importée(s), ${errors.length} erreur(s), ${issueSaved} en revue`
          : `Import terminé • ${imported} ligne(s) ajoutée(s), ${issueSaved} en revue`);
      this.showToast(statusMessage, errors.length ? 'info' : 'success');

      if (skipped) this.appendImportLog(`ℹ ${skipped} doublon(s) ignoré(s).`);
      if (errors.length) this.appendImportLog(`⚠ ${errors.length} erreur(s) au total.`);
      if (issueSaved) this.appendImportLog(`🧾 ${issueSaved} ligne(s) enregistrée(s) dans l'historique à revoir.`);
      if (readyRows.length > targetRows.length) this.appendImportLog(`ℹ ${readyRows.length - targetRows.length} ligne(s) restante(s) hors lot actuel.`);

      this.importSummary = this.summarizeImportRows(this.importRows);
      this.renderImportSummary();
      await this.loadRows();
    }

    setDefaultDates() {
      if (!this.fromInput || !this.toInput) return;
      const now = new Date();
      const start = new Date(now.getTime() - (6 * 60 * 60 * 1000));
      this.fromInput.value = this.toDatetimeLocal(start);
      this.toInput.value = this.toDatetimeLocal(now);
    }

    toDatetimeLocal(value) {
      const date = this.safeDate(value);
      const pad = (n) => String(n).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    toGpsDatetime(value) {
      if (!value) return '';
      return `${String(value).replace('T', ' ')}:00`;
    }

    parseDateValue(value, endOfDay) {
      if (!value) return null;
      const text = endOfDay ? `${value}T23:59:59` : `${value}T00:00:00`;
      const date = new Date(text);
      return Number.isNaN(date.getTime()) ? null : date;
    }

    formatDateTime(value) {
      if (!value) return '-';
      const date = this.safeDate(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleString('fr-FR');
    }

    formatNumber(value, digits = 2) {
      const num = Number(value || 0);
      if (!Number.isFinite(num)) return '-';
      return num.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: digits });
    }

    escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    csvEscape(value) {
      const text = String(value ?? '');
      return `"${text.replace(/"/g, '""')}"`;
    }

    splitDateTime(value) {
      if (!value) return { date: '-', time: '' };
      const date = this.safeDate(value);
      if (Number.isNaN(date.getTime())) return { date: String(value), time: '' };
      return {
        date: date.toLocaleDateString('fr-FR'),
        time: date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      };
    }

    extractCoordsFromLocation(value) {
      const text = String(value || '').trim();
      if (!text) return null;
      const match = text.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
      if (!match) return null;
      const lat = parseFloat(match[1]);
      const lng = parseFloat(match[2]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
      return { lat, lng, key: `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
    }

    normalizeGeoLabel(result, fallback) {
      if (!result) return fallback;
      const raw = result.formatted || [
        result.name,
        result.city || result.town || result.municipality,
        result.state || result.province
      ].filter(Boolean).join(', ');
      const text = String(raw || '').trim().replace(/^📍\s*/, '');
      if (!text) return fallback;
      if (/^(missing key|invalid coords|adresse introuvable|erreur connexion)$/i.test(text)) return fallback;
      return text;
    }

    getDisplayLocation(value) {
      const text = String(value || '').trim();
      if (!text) return '-';
      if (this.locationLabelCache.has(text)) return this.locationLabelCache.get(text);
      const coords = this.extractCoordsFromLocation(text);
      if (coords && this.locationLabelCache.has(coords.key)) return this.locationLabelCache.get(coords.key);
      return text;
    }

    async resolveLocationText(value) {
      const text = String(value || '').trim();
      if (!text) return '';
      if (this.locationLabelCache.has(text)) return this.locationLabelCache.get(text);

      const coords = this.extractCoordsFromLocation(text);
      if (!coords) {
        this.locationLabelCache.set(text, text);
        return text;
      }

      if (this.locationPromiseCache.has(coords.key)) {
        const label = await this.locationPromiseCache.get(coords.key);
        this.locationLabelCache.set(text, label);
        return label;
      }

      const task = (async () => {
        const service = (typeof geocodeService !== 'undefined' && geocodeService) ? geocodeService : (window.geocodeService || null);
        if (!service) return text;
        try {
          if (typeof service.checkCacheInstant === 'function') {
            const instant = service.checkCacheInstant(coords.lat, coords.lng);
            const instantLabel = this.normalizeGeoLabel(instant, text);
            if (instant && instantLabel) return instantLabel;
          }
          if (typeof service.reverseGeocode === 'function') {
            const result = await service.reverseGeocode(coords.lat, coords.lng);
            return this.normalizeGeoLabel(result, text);
          }
        } catch (error) {
          // Ignore geocoding failures silently: we keep raw coordinates as fallback.
        }
        return text;
      })();

      this.locationPromiseCache.set(coords.key, task);
      try {
        const label = await task;
        this.locationLabelCache.set(coords.key, label);
        this.locationLabelCache.set(text, label);
        return label;
      } finally {
        this.locationPromiseCache.delete(coords.key);
      }
    }

    async hydrateLocationTargets(values = []) {
      const unique = Array.from(new Set((Array.isArray(values) ? values : []).map((value) => String(value || '').trim()).filter(Boolean)));
      const unresolved = unique.filter((value) => this.extractCoordsFromLocation(value) && this.getDisplayLocation(value) === value);
      if (!unresolved.length) return;
      await Promise.all(unresolved.map((value) => this.resolveLocationText(value)));
    }

    queueLocationHydration(includeAllFiltered = false) {
      clearTimeout(this.locationHydrationTimer);
      this.locationHydrationTimer = setTimeout(async () => {
        const rows = includeAllFiltered ? this.filteredRows : this.getPageRows();
        const values = [];
        if (this.preview) {
          values.push(this.preview.startLocation, this.preview.endLocation);
          if (Array.isArray(this.preview.refills)) {
            this.preview.refills.forEach((refill) => values.push(refill.locationRaw));
          }
        }
        rows.forEach((row) => {
          values.push(row.startLocation, row.endLocation);
        });
        await this.hydrateLocationTargets(values);
        if (this.previewEl) this.renderPreview();
        if (this.rowsBody) this.renderRows();
      }, 20);
    }

    formatTruckList(payload) {
      const data = payload && payload.data ? payload.data : payload;
      if (Array.isArray(data)) {
        return data.map((item, idx) => ({
          id: String(item.id || item.imei || idx),
          name: item.name || item.truckName || item.imei || `Truck ${idx + 1}`
        }));
      }
      if (data && typeof data === 'object') {
        return Object.entries(data).map(([id, item]) => ({
          id: String(item.id || item.imei || id),
          name: item.name || item.truckName || item.imei || id
        }));
      }
      return [];
    }

    updateTruckFilters() {
      if (!this.filterTruck) return;
      const current = this.filterTruck.value;
      this.filterTruck.innerHTML = '<option value="all">Tous les camions</option>' + this.trucks
        .map((truck) => `<option value="${this.escapeHtml(truck.name)}">${this.escapeHtml(truck.name)}</option>`)
        .join('');
      if (current && Array.from(this.filterTruck.options).some((opt) => opt.value === current)) {
        this.filterTruck.value = current;
      }
    }

    async loadTrucks() {
      if (!this.truckSelect) return;
      try {
        const currentFormValue = this.truckSelect.value;
        const currentFilterValue = this.filterTruck ? this.filterTruck.value : 'all';
        const res = await fetch(this.api('/api/trucks'));
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Erreur chargement camions');
        this.trucks = this.formatTruckList(json).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        this.truckSelect.innerHTML = '<option value="">-- Choisir un camion --</option>' + this.trucks.map((truck) => `\n<option value="${truck.id}" data-name="${this.escapeHtml(truck.name)}">${this.escapeHtml(truck.name)}</option>`).join('');
        if (currentFormValue && this.trucks.some((truck) => truck.id === currentFormValue)) {
          this.truckSelect.value = currentFormValue;
        }
        this.updateTruckFilters();
        if (this.filterTruck && currentFilterValue && Array.from(this.filterTruck.options).some((opt) => opt.value === currentFilterValue)) {
          this.filterTruck.value = currentFilterValue;
        }
      } catch (error) {
        this.showToast(error.message || 'Impossible de charger les camions', 'error');
      }
    }

    getSelectedTruck() {
      if (!this.truckSelect) return null;
      const deviceId = this.truckSelect.value;
      if (!deviceId) return null;
      const option = this.truckSelect.selectedOptions && this.truckSelect.selectedOptions[0];
      const truckName = (option && option.dataset && option.dataset.name) || (option ? option.textContent.trim() : deviceId);
      return { deviceId, truckName };
    }

    getFormPayload() {
      const truck = this.getSelectedTruck();
      if (!truck) throw new Error('Choisissez un camion');
      if (!this.fromInput.value || !this.toInput.value) throw new Error('Choisissez la période complète');
      if (this.toInput.value <= this.fromInput.value) throw new Error('La date de fin doit être après la date de départ');
      return {
        deviceId: truck.deviceId,
        truckName: truck.truckName,
        start: this.toGpsDatetime(this.fromInput.value),
        end: this.toGpsDatetime(this.toInput.value),
        note: this.noteInput ? this.noteInput.value.trim() : ''
      };
    }

    async calculate(persist) {
      const btn = persist ? this.saveBtn : this.calcBtn;
      const originalText = btn ? btn.innerHTML : '';
      try {
        const payload = this.getFormPayload();
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = persist
            ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Enregistrement...'
            : '<i class="fa-solid fa-circle-notch fa-spin"></i> Calcul...';
        }

        const res = await fetch(this.api('/api/transport-report/calculate'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, persist: !!persist })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Erreur calcul transport');
        this.preview = json.summary || null;
        this.renderPreview();
        this.queueLocationHydration(false);
        if (persist) {
          this.showToast('Ligne ajoutée au rapport transport', 'success');
          await this.loadRows();
        }
      } catch (error) {
        this.showToast(error.message || 'Erreur transport', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = originalText;
        }
      }
    }

    renderPreview() {
      if (!this.previewEl) return;
      if (!this.preview) {
        this.previewEl.className = 'transport-preview-empty';
        this.previewEl.innerHTML = 'Choisissez un camion, une période, puis cliquez sur <strong>Calculer</strong> pour préparer la ligne avant ajout.';
        return;
      }

      const summary = this.preview;
      const warnings = Array.isArray(summary.warnings) ? summary.warnings : [];
      const refills = Array.isArray(summary.refills) ? summary.refills : [];
      const averageConfidence = refills.length
        ? Math.round((refills.reduce((sum, refill) => sum + (Number(refill.confidence) || 0), 0) / refills.length) * 100)
        : null;
      const startLabel = this.getDisplayLocation(summary.startLocation);
      const endLabel = this.getDisplayLocation(summary.endLocation);
      const refillHtml = refills.length
        ? `
          <div class="transport-inline-list">
            ${refills.map((refill) => {
              const confidenceText = Number.isFinite(Number(refill.confidence)) ? ` • ${Math.round(Number(refill.confidence) * 100)}%` : '';
              return `<div class="transport-pill ${Number(refill.confidence) >= 0.8 ? 'good' : 'warn'}"><i class="fa-solid fa-gas-pump"></i> ${this.formatDateTime(refill.time)} • +${this.formatNumber(refill.addedLiters)} L${confidenceText} • ${this.escapeHtml(this.getDisplayLocation(refill.locationRaw || '-'))}</div>`;
            }).join('')}
          </div>`
        : '';

      const warningHtml = warnings.length
        ? `<div class="transport-warnings">${warnings.map((warning) => `<div class="transport-warning"><i class="fa-solid fa-triangle-exclamation"></i> <span>${this.escapeHtml(warning)}</span></div>`).join('')}</div>`
        : '';

      this.previewEl.className = 'transport-preview-ready';
      this.previewEl.innerHTML = `
        <div class="transport-preview-head">
          <div>
            <div class="transport-preview-title">${this.escapeHtml(summary.truckName || '-')} • ${this.formatNumber(summary.kmTotal)} km • ${this.formatNumber(summary.fuelConsumedTotal)} L</div>
            <div class="transport-preview-sub">${this.formatDateTime(summary.requestedStartAt)} → ${this.formatDateTime(summary.requestedEndAt)}</div>
          </div>
          <div class="transport-inline-list" style="margin-top:0;">
            <div class="transport-pill soft"><i class="fa-solid fa-circle-info"></i> ${summary.historyPoints || 0} points</div>
            <div class="transport-pill ${summary.distanceSource === 'odometer' ? 'good' : 'warn'}">${summary.distanceSource === 'odometer' ? 'Odomètre' : 'Trace GPS'}</div>
          </div>
        </div>

        <div class="transport-kpis">
          <div class="transport-kpi">
            <div class="transport-kpi-label">Carb. départ</div>
            <div class="transport-kpi-value">${this.formatNumber(summary.fuelStart)} L</div>
          </div>
          <div class="transport-kpi">
            <div class="transport-kpi-label">Carb. fin</div>
            <div class="transport-kpi-value">${this.formatNumber(summary.fuelEnd)} L</div>
          </div>
          <div class="transport-kpi">
            <div class="transport-kpi-label">Pleins</div>
            <div class="transport-kpi-value">${summary.refillCount || 0}</div>
          </div>
          <div class="transport-kpi">
            <div class="transport-kpi-label">Ajouté</div>
            <div class="transport-kpi-value">+${this.formatNumber(summary.fuelAddedDuringTrip)} L</div>
          </div>
          ${averageConfidence !== null ? `<div class="transport-kpi"><div class="transport-kpi-label">Fiabilité</div><div class="transport-kpi-value">${averageConfidence}%</div></div>` : ''}
        </div>

        <div class="transport-inline-list">
          <div class="transport-pill"><i class="fa-solid fa-location-dot"></i> A: ${this.escapeHtml(startLabel || '-')}</div>
          <div class="transport-pill"><i class="fa-solid fa-flag-checkered"></i> B: ${this.escapeHtml(endLabel || '-')}</div>
        </div>

        ${refillHtml}
        ${warningHtml}
      `;
    }

    async loadRows() {
      if (!this.rowsBody) return;
      this.rowsBody.innerHTML = '<tr><td colspan="14" class="transport-empty-row"><i class="fa-solid fa-circle-notch fa-spin"></i> Chargement...</td></tr>';
      try {
        const res = await fetch(this.api('/api/transport-report/rows?limit=20000'));
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Erreur chargement feuille');
        this.rows = Array.isArray(json) ? json : [];
        this.applyFilters(false);
        this.queueLocationHydration(false);
      } catch (error) {
        this.rowsBody.innerHTML = `<tr><td colspan="14" class="transport-empty-row" style="color:#b91c1c;">${this.escapeHtml(error.message || 'Erreur chargement feuille')}</td></tr>`;
        if (this.resultsMeta) this.resultsMeta.textContent = error.message || 'Erreur chargement feuille';
        if (this.summaryGrid) this.summaryGrid.innerHTML = '';
      }
    }

    getFilteredRows() {
      const text = (this.filterText ? this.filterText.value : '').trim().toLowerCase();
      const truck = this.filterTruck ? this.filterTruck.value : 'all';
      const source = this.filterSource ? this.filterSource.value : 'all';
      const warningMode = this.filterWarning ? this.filterWarning.value : 'all';
      const startDate = this.filterStart ? this.parseDateValue(this.filterStart.value, false) : null;
      const endDate = this.filterEnd ? this.parseDateValue(this.filterEnd.value, true) : null;

      const filtered = this.rows.filter((row) => {
        const rowStart = this.safeDate(row.requestedStartAt || row.startAt || row.createdAt || Date.now());
        const rowEnd = this.safeDate(row.requestedEndAt || row.endAt || row.createdAt || Date.now());
        const haystack = [
          row.truckName,
          row.startLocation,
          row.endLocation,
          row.note,
          row.issueReason,
          Array.isArray(row.warnings) ? row.warnings.join(' ') : ''
        ].join(' ').toLowerCase();

        if (text && !haystack.includes(text)) return false;
        if (truck !== 'all' && String(row.truckName || '') !== truck) return false;
        if (source !== 'all' && String(row.distanceSource || '') !== source) return false;
        if (warningMode === 'warning' && !(Array.isArray(row.warnings) && row.warnings.length)) return false;
        if (warningMode === 'clean' && Array.isArray(row.warnings) && row.warnings.length) return false;
        if (warningMode === 'issue' && String(row.status || 'ok') === 'ok') return false;
        if (warningMode === 'ok' && String(row.status || 'ok') !== 'ok') return false;
        if (startDate && rowEnd < startDate) return false;
        if (endDate && rowStart > endDate) return false;
        return true;
      });
      const dir = this.sortDir === 'asc' ? 1 : -1;
      const getValue = (row) => {
        switch (this.sortKey) {
          case 'truckName': return String(row.truckName || row.inputTruckName || '').toLowerCase();
          case 'requestedEndAt': return this.safeDate(row.requestedEndAt || row.endAt || row.createdAt || 0).getTime();
          case 'kmTotal': return Number(row.kmTotal) || 0;
          case 'fuelStart': return Number(row.fuelStart) || 0;
          case 'fuelEnd': return Number(row.fuelEnd) || 0;
          case 'refillCount': return Number(row.refillCount) || 0;
          case 'fuelConsumedTotal': return Number(row.fuelConsumedTotal) || 0;
          case 'distanceSource': return String(row.distanceSource || '').toLowerCase();
          case 'status': return String(row.status || 'ok').toLowerCase();
          case 'note': return String(row.note || row.issueReason || '').toLowerCase();
          case 'rowNumber': return Number(row.sourceRow) || 0;
          case 'requestedStartAt':
          default:
            return this.safeDate(row.requestedStartAt || row.startAt || row.createdAt || 0).getTime();
        }
      };
      return filtered.sort((a, b) => {
        const va = getValue(a);
        const vb = getValue(b);
        if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'fr') * dir;
        return ((Number(va) || 0) - (Number(vb) || 0)) * dir;
      });
    }


    getRowId(row) {
      return String((row && (row.id || row._id)) || '');
    }

    pruneSelection() {
      const valid = new Set(this.rows.map((row) => this.getRowId(row)).filter(Boolean));
      Array.from(this.selectedRowIds).forEach((id) => {
        if (!valid.has(String(id))) this.selectedRowIds.delete(String(id));
      });
    }

    toggleRowSelection(id, checked) {
      const key = String(id || '');
      if (!key) return;
      if (checked) this.selectedRowIds.add(key);
      else this.selectedRowIds.delete(key);
      this.updateSelectionUi();
      if (this.rowsBody) this.renderRows();
    }

    toggleSelectCurrentPage(checked) {
      this.getPageRows().forEach((row) => {
        const id = this.getRowId(row);
        if (!id) return;
        if (checked) this.selectedRowIds.add(id);
        else this.selectedRowIds.delete(id);
      });
      this.updateSelectionUi();
      if (this.rowsBody) this.renderRows();
    }

    toggleSelectAllFiltered() {
      const selectableIds = this.filteredRows.map((row) => this.getRowId(row)).filter(Boolean);
      if (!selectableIds.length) return;
      const allSelected = selectableIds.every((id) => this.selectedRowIds.has(id));
      selectableIds.forEach((id) => {
        if (allSelected) this.selectedRowIds.delete(id);
        else this.selectedRowIds.add(id);
      });
      this.updateSelectionUi();
      if (this.rowsBody) this.renderRows();
    }

    clearSelection() {
      this.selectedRowIds.clear();
      this.updateSelectionUi();
      if (this.rowsBody) this.renderRows();
    }

    updateSelectionUi() {
      if (this.selectedCountEl) {
        this.selectedCountEl.textContent = `${this.selectedRowIds.size} ligne(s) sélectionnée(s)`;
      }
      const filteredIds = this.filteredRows.map((row) => this.getRowId(row)).filter(Boolean);
      const allFilteredSelected = filteredIds.length && filteredIds.every((id) => this.selectedRowIds.has(id));
      if (this.selectAllFilteredBtn) {
        this.selectAllFilteredBtn.innerHTML = allFilteredSelected
          ? '<i class="fa-solid fa-square-minus"></i> Tout désélectionner (filtre)'
          : '<i class="fa-solid fa-check-double"></i> Tout sélectionner (filtre)';
        this.selectAllFilteredBtn.disabled = !filteredIds.length;
      }
      if (this.clearSelectionBtn) this.clearSelectionBtn.disabled = this.selectedRowIds.size === 0;
      if (this.deleteSelectedBtn) this.deleteSelectedBtn.disabled = this.selectedRowIds.size === 0;

      const pageIds = this.getPageRows().map((row) => this.getRowId(row)).filter(Boolean);
      const selectedOnPage = pageIds.filter((id) => this.selectedRowIds.has(id)).length;
      if (this.selectPageCheckbox) {
        this.selectPageCheckbox.checked = pageIds.length > 0 && selectedOnPage == pageIds.length;
        this.selectPageCheckbox.indeterminate = selectedOnPage > 0 && selectedOnPage < pageIds.length;
        this.selectPageCheckbox.disabled = !pageIds.length;
      }
    }

    async deleteRows(ids, confirmMessage) {
      const normalized = Array.from(new Set((Array.isArray(ids) ? ids : []).map((id) => String(id || '')).filter(Boolean)));
      if (!normalized.length) return;
      if (confirmMessage && !window.confirm(confirmMessage)) return;
      try {
        let deletedCount = 0;
        if (normalized.length === 1) {
          const res = await fetch(this.api('/api/transport-report/delete'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: normalized[0] })
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || 'Suppression impossible');
          deletedCount = Number(json.deletedCount || 1) || 1;
        } else {
          const res = await fetch(this.api('/api/transport-report/delete'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: normalized })
          });
          let json = null;
          try { json = await res.json(); } catch (_) { json = null; }
          if (!res.ok) {
            deletedCount = 0;
            for (const id of normalized) {
              const singleRes = await fetch(this.api('/api/transport-report/delete'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
              });
              let singleJson = null;
              try { singleJson = await singleRes.json(); } catch (_) { singleJson = null; }
              if (!singleRes.ok) throw new Error((singleJson && singleJson.error) || (json && json.error) || 'Suppression multiple impossible');
              deletedCount += Number((singleJson && singleJson.deletedCount) || 1) || 1;
            }
          } else {
            deletedCount = Number((json && json.deletedCount) || normalized.length) || normalized.length;
          }
        }
        normalized.forEach((id) => this.selectedRowIds.delete(id));
        this.showToast(`${deletedCount} ligne(s) supprimée(s)`, 'success');
        await this.loadRows();
      } catch (error) {
        this.showToast(error.message || 'Erreur suppression', 'error');
      }
    }

    async deleteSelectedRows() {
      const ids = Array.from(this.selectedRowIds);
      if (!ids.length) return;
      await this.deleteRows(ids, `Supprimer ${ids.length} ligne(s) sélectionnée(s) du rapport transport ?`);
    }

    applyFilters(resetPage = true) {
      this.filteredRows = this.getFilteredRows();
      if (resetPage) this.currentPage = 1;
      const totalPages = Math.max(1, Math.ceil(this.filteredRows.length / this.perPage));
      if (this.currentPage > totalPages) this.currentPage = totalPages;
      this.renderSummary();
      this.pruneSelection();
      this.renderRows();
      this.renderPagination();
      this.updateSelectionUi();
      this.queueLocationHydration(false);
    }

    clearFilters() {
      if (this.filterText) this.filterText.value = '';
      if (this.filterTruck) this.filterTruck.value = 'all';
      if (this.filterStart) this.filterStart.value = '';
      if (this.filterEnd) this.filterEnd.value = '';
      if (this.filterSource) this.filterSource.value = 'all';
      if (this.filterWarning) this.filterWarning.value = 'all';
      this.applyFilters(true);
    }

    renderSummary() {
      if (!this.summaryGrid) return;
      const count = this.filteredRows.length;
      const totalKm = this.filteredRows.reduce((sum, row) => sum + (Number(row.kmTotal) || 0), 0);
      const totalFuel = this.filteredRows.reduce((sum, row) => sum + (Number(row.fuelConsumedTotal) || 0), 0);
      const totalRefills = this.filteredRows.reduce((sum, row) => sum + (Number(row.refillCount) || 0), 0);
      const warningCount = this.filteredRows.reduce((sum, row) => sum + ((Array.isArray(row.warnings) && row.warnings.length) ? 1 : 0), 0);

      this.summaryGrid.innerHTML = `
        <div class="transport-summary-card accent">
          <div class="transport-summary-label">Lignes</div>
          <div class="transport-summary-value">${this.formatNumber(count, 0)}</div>
        </div>
        <div class="transport-summary-card">
          <div class="transport-summary-label">KM</div>
          <div class="transport-summary-value">${this.formatNumber(totalKm)}</div>
        </div>
        <div class="transport-summary-card">
          <div class="transport-summary-label">Gasoil</div>
          <div class="transport-summary-value">${this.formatNumber(totalFuel)} L</div>
        </div>
        <div class="transport-summary-card">
          <div class="transport-summary-label">Pleins</div>
          <div class="transport-summary-value">${this.formatNumber(totalRefills, 0)}</div>
        </div>
        <div class="transport-summary-card">
          <div class="transport-summary-label">Alertes</div>
          <div class="transport-summary-value">${this.formatNumber(warningCount, 0)}</div>
        </div>
      `;

      if (this.resultsMeta) {
        const totalPages = Math.max(1, Math.ceil(Math.max(this.filteredRows.length, 1) / this.perPage));
        this.resultsMeta.textContent = `${this.filteredRows.length} ligne(s) après filtre • ${totalPages} page(s)`;
      }
    }

    getPageRows() {
      const start = (this.currentPage - 1) * this.perPage;
      return this.filteredRows.slice(start, start + this.perPage);
    }

    renderRows() {
      if (!this.rowsBody) return;
      const pageRows = this.getPageRows();
      if (!pageRows.length) {
        this.rowsBody.innerHTML = '<tr><td colspan="14" class="transport-empty-row">Aucune ligne ne correspond aux filtres.</td></tr>';
        this.updateSortIndicators();
        return;
      }

      const rowNumberStart = (this.currentPage - 1) * this.perPage;
      this.rowsBody.innerHTML = pageRows.map((row, index) => {
        const sourceClass = row.distanceSource === 'odometer' ? 'odometer' : 'gps-distance';
        const refillLabel = Number(row.refillCount || 0)
          ? `${this.formatNumber(row.refillCount, 0)} / +${this.formatNumber(row.fuelAddedDuringTrip)} L`
          : '0';
        const confidenceList = Array.isArray(row.refills) ? row.refills.map((refill) => Number(refill.confidence)).filter((value) => Number.isFinite(value)) : [];
        const avgConfidence = confidenceList.length ? Math.round((confidenceList.reduce((sum, value) => sum + value, 0) / confidenceList.length) * 100) : null;
        const warningBlock = Array.isArray(row.warnings) && row.warnings.length
          ? `<div class="transport-row-sub" style="margin-top:6px; color:#b45309;">${this.escapeHtml(row.warnings.join(' • '))}</div>`
          : '';
        const startParts = this.splitDateTime(row.requestedStartAt || row.startAt);
        const endParts = this.splitDateTime(row.requestedEndAt || row.endAt);
        const startLabel = this.getDisplayLocation(row.startLocation || '-');
        const endLabel = this.getDisplayLocation(row.endLocation || '-');
        const isIssue = String(row.status || 'ok') !== 'ok';
        const statusLabel = isIssue ? (row.issueReason || 'À revoir') : 'Calculée';
        const rowId = this.getRowId(row);
        const isSelected = rowId ? this.selectedRowIds.has(rowId) : false;
        return `
          <tr class="${isIssue ? 'transport-row-issue' : ''} ${isSelected ? 'transport-row-selected' : ''}">
            <td class="transport-select-col"><input type="checkbox" class="transport-checkbox" data-row-select="${this.escapeHtml(rowId)}" ${isSelected ? 'checked' : ''}></td>
            <td><div class="transport-row-title">${rowNumberStart + index + 1}</div></td>
            <td>
              <div class="transport-row-title">${this.escapeHtml(row.truckName || row.inputTruckName || '-')}</div>
              <div class="transport-row-sub route"><i class="fa-solid fa-location-dot"></i><span>${this.escapeHtml(startLabel || '-')} → ${this.escapeHtml(endLabel || '-')}</span></div>
            </td>
            <td>
              <div class="transport-row-title">${this.escapeHtml(startParts.date)}</div>
              <div class="transport-row-sub">${this.escapeHtml(startParts.time)}</div>
            </td>
            <td>
              <div class="transport-row-title">${this.escapeHtml(endParts.date)}</div>
              <div class="transport-row-sub">${this.escapeHtml(endParts.time)}</div>
            </td>
            <td>
              <div class="transport-row-title">${this.formatNumber(row.kmTotal)}</div>
              <div class="transport-row-sub">GPS: ${this.formatNumber(row.gpsDistanceKm || 0)}</div>
            </td>
            <td>${this.formatNumber(row.fuelStart)} L</td>
            <td>${this.formatNumber(row.fuelEnd)} L</td>
            <td>
              <div class="transport-row-title">${refillLabel}</div>
              <div class="transport-row-sub">${avgConfidence !== null ? `Fiabilité: ${avgConfidence}%` : '—'}</div>
            </td>
            <td>
              <div class="transport-row-title">${this.formatNumber(row.fuelConsumedTotal)} L</div>
              <div class="transport-row-sub">Brut: ${this.formatNumber(row.fuelConsumedRaw)} L</div>
            </td>
            <td><span class="transport-source ${sourceClass}">${row.distanceSource === 'odometer' ? '<i class="fa-solid fa-road"></i> Odomètre' : '<i class="fa-solid fa-location-dot"></i> Trace GPS'}</span></td>
            <td><span class="transport-source ${isIssue ? 'issue' : 'ok'}">${isIssue ? '<i class="fa-solid fa-triangle-exclamation"></i>' : '<i class="fa-solid fa-check"></i>'} ${this.escapeHtml(statusLabel)}</span></td>
            <td>
              <div>${this.escapeHtml(row.note || '-')}</div>
              ${warningBlock}
            </td>
            <td>
              <div class="transport-actions">
                <button class="transport-small-btn" data-row-action="edit" data-row-id="${this.escapeHtml(row.id || row._id || '')}"><i class="fa-solid fa-pen"></i> Modifier</button>
                ${isIssue ? `<button class="transport-small-btn warn" data-row-action="retry" data-row-id="${this.escapeHtml(row.id || row._id || '')}"><i class="fa-solid fa-wand-magic-sparkles"></i> Recheck</button>` : ''}
                <button class="transport-small-btn danger" data-row-action="delete" data-row-id="${this.escapeHtml(row.id || row._id || '')}"><i class="fa-solid fa-trash"></i> Supprimer</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
      this.updateSortIndicators();
    }

    renderPagination() {
      const totalRows = this.filteredRows.length;
      const totalPages = Math.max(1, Math.ceil(Math.max(totalRows, 1) / this.perPage));
      if (this.prevPageBtn) this.prevPageBtn.disabled = this.currentPage <= 1;
      if (this.nextPageBtn) this.nextPageBtn.disabled = this.currentPage >= totalPages;
      if (this.pageMetaEl) this.pageMetaEl.textContent = `Page ${this.currentPage} / ${totalPages} • ${totalRows} ligne(s)`;
      if (!this.pageNumbersEl) return;

      const pages = [];
      const start = Math.max(1, this.currentPage - 2);
      const end = Math.min(totalPages, this.currentPage + 2);
      for (let page = start; page <= end; page += 1) pages.push(page);

      this.pageNumbersEl.innerHTML = pages.map((page) => `
        <button class="transport-page-btn ${page === this.currentPage ? 'active' : ''}" data-page-number="${page}">${page}</button>
      `).join('');

      this.pageNumbersEl.querySelectorAll('[data-page-number]').forEach((btn) => {
        btn.addEventListener('click', () => this.changePage(Number(btn.dataset.pageNumber)));
      });
    }

    changePage(page) {
      const totalPages = Math.max(1, Math.ceil(Math.max(this.filteredRows.length, 1) / this.perPage));
      const nextPage = Math.min(totalPages, Math.max(1, Number(page) || 1));
      if (nextPage === this.currentPage) return;
      this.currentPage = nextPage;
      this.renderRows();
      this.renderPagination();
      this.updateSelectionUi();
      this.queueLocationHydration(false);
      if (this.rowsBody) this.rowsBody.closest('.transport-table-wrap').scrollTop = 0;
    }

    async deleteRow(id) {
      if (!id) return;
      await this.deleteRows([id], 'Supprimer cette ligne du rapport transport ?');
    }

    async rebuildRefuels(purgeExistingAuto) {
      const btn = purgeExistingAuto ? this.cleanRebuildBtn : this.rebuildBtn;
      const originalText = btn ? btn.innerHTML : '';
      try {
        if (purgeExistingAuto && !window.confirm('Nettoyer les pleins auto déjà enregistrés sur cette période, puis relancer un re-scan strict ?')) return;
        const payload = this.getFormPayload();
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = purgeExistingAuto
            ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Nettoyage...'
            : '<i class="fa-solid fa-circle-notch fa-spin"></i> Analyse GPS...';
        }
        const res = await fetch(this.api('/api/refuels/rebuild'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, persist: true, purgeExistingAuto: !!purgeExistingAuto })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Erreur re-scan GPS');
        const deletedText = purgeExistingAuto ? ` • supprimés: ${json.deletedCount || 0}` : '';
        this.showToast(`Pleins retenus: ${json.detected || 0} • créés: ${json.createdCount || 0}${deletedText}`, 'success');
        if (typeof window.ui !== 'undefined' && window.ui && typeof window.ui.fetchAndRenderRefuels === 'function') {
          window.ui.fetchAndRenderRefuels();
        }
        if (this.preview) await this.calculate(false);
      } catch (error) {
        this.showToast(error.message || 'Erreur re-scan GPS', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = originalText;
        }
      }
    }

    async rebuildFromReportFilters(purgeExistingAuto = false) {
      const startInput = document.getElementById('refuelDateStart');
      const endInput = document.getElementById('refuelDateEnd');
      const searchInput = document.getElementById('refuelTruckSearch');
      const btn = purgeExistingAuto ? document.getElementById('cleanupFuelLogsBtn') : document.getElementById('rebuildFuelLogsBtn');
      const originalText = btn ? btn.innerHTML : '';
      try {
        if (!this.trucks.length) await this.loadTrucks();
        const rawTruck = searchInput ? searchInput.value.trim().toLowerCase() : '';
        if (!startInput || !endInput || !startInput.value || !endInput.value) throw new Error('Choisissez la période dans le rapport carburant avant le re-scan.');
        const start = `${startInput.value} 00:00:00`;
        const end = `${endInput.value} 23:59:59`;
        const matchedTruck = rawTruck
          ? (this.trucks.find((item) => item.name.toLowerCase() === rawTruck)
            || this.trucks.find((item) => item.name.toLowerCase().startsWith(rawTruck))
            || this.trucks.find((item) => item.name.toLowerCase().includes(rawTruck)))
          : null;
        const deviceIds = matchedTruck ? [matchedTruck.id] : [];
        const label = matchedTruck ? matchedTruck.name : 'toute la flotte';
        const message = purgeExistingAuto
          ? `Nettoyer les pleins auto puis relancer une analyse complète pour ${label} sur ${startInput.value} → ${endInput.value} ?`
          : `Relancer une analyse complète pour ${label} sur ${startInput.value} → ${endInput.value} ?`;
        if (!window.confirm(message)) return;

        if (btn) {
          btn.disabled = true;
          btn.innerHTML = purgeExistingAuto ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Nettoyage + analyse...' : '<i class="fa-solid fa-circle-notch fa-spin"></i> Analyse complète...';
        }

        const res = await fetch(this.api('/api/refuels/rebuild-bulk'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ start, end, deviceIds, persist: true, purgeExistingAuto: !!purgeExistingAuto })
        });
        const rawText = await res.text();
        let json = {};
        try {
          json = rawText ? JSON.parse(rawText) : {};
        } catch (parseError) {
          const preview = String(rawText || '').trim().slice(0, 120);
          if (preview.toLowerCase().startsWith('not found') || preview.toLowerCase().includes('cannot post')) {
            throw new Error('Le serveur actif ne possède pas encore la route /api/refuels/rebuild-bulk. Remplace server.js par la version patchée puis redémarre Node.');
          }
          if (preview.startsWith('<!DOCTYPE') || preview.startsWith('<html')) {
            throw new Error("Le serveur a renvoyé une page HTML au lieu de JSON. Vérifie l'URL serveur et redémarre le backend patché.");
          }
          throw new Error(`Réponse serveur non JSON: ${preview || 'vide'}`);
        }
        if (!res.ok) throw new Error(json.error || 'Erreur re-scan GPS');
        const summary = json.summary || {};
        this.showToast(`Re-scan terminé • ${summary.successCount || 0}/${summary.targetCount || 0} camion(s) • retenus ${summary.detected || 0} • créés ${summary.createdCount || 0} • doublons supprimés ${summary.duplicateDeletedCount || 0}`, summary.failed && summary.failed.length ? 'info' : 'success');
        if (summary.failed && summary.failed.length) {
          this.showToast(`Échecs: ${summary.failed.slice(0, 3).map((item) => `${item.truckName}: ${item.error}`).join(' | ')}${summary.failed.length > 3 ? ' ...' : ''}`, 'error');
        }
        if (typeof window.ui !== 'undefined' && window.ui && typeof window.ui.fetchAndRenderRefuels === 'function') {
          await window.ui.fetchAndRenderRefuels();
        }
      } catch (error) {
        this.showToast(error.message || 'Erreur re-scan GPS', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = originalText;
        }
      }
    }

    cleanupFromReportFilters() {
      return this.rebuildFromReportFilters(true);
    }


    toggleSort(key) {
      if (!key) return;
      if (this.sortKey === key) this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
      else {
        this.sortKey = key;
        this.sortDir = key === 'requestedStartAt' ? 'desc' : 'asc';
      }
      this.applyFilters(false);
    }

    updateSortIndicators() {
      if (!Array.isArray(this.sortHeaders)) return;
      this.sortHeaders.forEach((header) => {
        const active = header.dataset.sort === this.sortKey;
        header.classList.toggle('sorted-asc', active && this.sortDir === 'asc');
        header.classList.toggle('sorted-desc', active && this.sortDir === 'desc');
      });
    }

    async persistImportIssueRow(row, reason) {
      const payload = {
        truckName: row.matchedTruck ? row.matchedTruck.name : (row.truckInput || ''),
        inputTruckName: row.truckInput || '',
        deviceId: row.matchedTruck ? row.matchedTruck.id : '',
        requestedStartAt: row.startDate,
        requestedEndAt: row.endDate,
        startAt: row.startDate,
        endAt: row.endDate,
        note: row.note || '',
        warnings: [],
        status: 'issue',
        issueReason: reason || row.issueReason || 'Ligne non calculée',
        issueCategory: row.issueCategory || 'import-error',
        issueDetails: {
          pointLoading: row.pointLoading || '',
          pointUnloading: row.pointUnloading || '',
          client: row.client || '',
          driver: row.driver || ''
        },
        sourceType: 'import-exception',
        sourceFileName: row.sourceFileName || (this.importFile ? this.importFile.name : ''),
        sourceRow: row.sourceRow,
        importFingerprint: row.fingerprint || this.buildRowFingerprint(row.truckInput || '', row.startDate, row.endDate)
      };
      const res = await fetch(this.api('/api/transport-report/import-issue'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Sauvegarde historique impossible');
      return json.row;
    }

    async retryIssueRows(ids = null) {
      const targetIds = Array.isArray(ids) && ids.length ? ids : this.filteredRows.filter((row) => String(row.status || 'ok') !== 'ok').map((row) => row.id || row._id).filter(Boolean);
      if (!targetIds.length) {
        this.showToast('Aucune ligne à revoir à rechecker.', 'info');
        return;
      }
      if (!window.confirm(`Relancer le calcul GPS sur ${targetIds.length} ligne(s) à revoir ?`)) return;
      const original = this.retryIssuesBtn ? this.retryIssuesBtn.innerHTML : '';
      try {
        if (this.retryIssuesBtn && (!ids || !ids.length)) {
          this.retryIssuesBtn.disabled = true;
          this.retryIssuesBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Recheck...';
        }
        const res = await fetch(this.api('/api/transport-report/retry-issues'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: targetIds })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Recheck impossible');
        const summary = json.summary || {};
        this.showToast(`Recheck terminé • ${summary.successCount || 0} corrigée(s) • ${summary.failedCount || 0} encore à revoir`, summary.failedCount ? 'info' : 'success');
        await this.loadRows();
      } catch (error) {
        this.showToast(error.message || 'Recheck impossible', 'error');
      } finally {
        if (this.retryIssuesBtn && (!ids || !ids.length)) {
          this.retryIssuesBtn.disabled = false;
          this.retryIssuesBtn.innerHTML = original;
        }
      }
    }

    openEditModal(rowId) {
      const row = this.rows.find((item) => String(item.id || item._id) === String(rowId));
      if (!row || !this.editModal) return;
      this.editingRow = row;
      if (this.editTitleEl) this.editTitleEl.textContent = `Modifier ${row.truckName || row.inputTruckName || 'ligne'}`;
      if (this.editTruck) {
        this.editTruck.innerHTML = '<option value="">-- Choisir un camion --</option>' + this.trucks.map((truck) => `<option value="${truck.id}" data-name="${this.escapeHtml(truck.name)}">${this.escapeHtml(truck.name)}</option>`).join('');
        const currentTruck = this.trucks.find((truck) => truck.id === row.deviceId || truck.name === row.truckName || truck.name === row.inputTruckName);
        this.editTruck.value = currentTruck ? currentTruck.id : '';
      }
      if (this.editStart) this.editStart.value = this.toDatetimeLocal(row.requestedStartAt || row.startAt || new Date());
      if (this.editEnd) this.editEnd.value = this.toDatetimeLocal(row.requestedEndAt || row.endAt || new Date());
      if (this.editKm) this.editKm.value = Number(row.kmTotal || 0);
      if (this.editFuelStart) this.editFuelStart.value = Number(row.fuelStart || 0);
      if (this.editFuelEnd) this.editFuelEnd.value = Number(row.fuelEnd || 0);
      if (this.editFuelAdded) this.editFuelAdded.value = Number(row.fuelAddedDuringTrip || 0);
      if (this.editFuelConsumed) this.editFuelConsumed.value = Number(row.fuelConsumedTotal || 0);
      if (this.editStartLocation) this.editStartLocation.value = row.startLocation || '';
      if (this.editEndLocation) this.editEndLocation.value = row.endLocation || '';
      if (this.editStatus) this.editStatus.value = row.status || 'ok';
      if (this.editIssueReason) this.editIssueReason.value = row.issueReason || '';
      if (this.editNote) this.editNote.value = row.note || '';
      this.editModal.style.display = 'flex';
    }

    closeEditModal() {
      if (this.editModal) this.editModal.style.display = 'none';
      this.editingRow = null;
    }

    async saveEditModal(recalculate) {
      if (!this.editingRow) return;
      const truckId = this.editTruck ? this.editTruck.value : '';
      const selected = this.editTruck && this.editTruck.selectedOptions ? this.editTruck.selectedOptions[0] : null;
      const truckName = selected && selected.dataset ? selected.dataset.name : (this.editingRow.truckName || this.editingRow.inputTruckName || '');
      const payload = {
        id: this.editingRow.id || this.editingRow._id,
        action: recalculate ? 'recalculate' : 'manual-save',
        deviceId: truckId || this.editingRow.deviceId || '',
        truckName,
        inputTruckName: truckName || this.editingRow.inputTruckName || this.editingRow.truckName || '',
        start: this.editStart ? this.toGpsDatetime(this.editStart.value) : '',
        end: this.editEnd ? this.toGpsDatetime(this.editEnd.value) : '',
        requestedStartAt: this.editStart ? this.editStart.value : null,
        requestedEndAt: this.editEnd ? this.editEnd.value : null,
        kmTotal: this.editKm ? this.editKm.value : 0,
        fuelStart: this.editFuelStart ? this.editFuelStart.value : 0,
        fuelEnd: this.editFuelEnd ? this.editFuelEnd.value : 0,
        fuelAddedDuringTrip: this.editFuelAdded ? this.editFuelAdded.value : 0,
        fuelConsumedTotal: this.editFuelConsumed ? this.editFuelConsumed.value : 0,
        startLocation: this.editStartLocation ? this.editStartLocation.value.trim() : '',
        endLocation: this.editEndLocation ? this.editEndLocation.value.trim() : '',
        status: this.editStatus ? this.editStatus.value : 'ok',
        issueReason: this.editIssueReason ? this.editIssueReason.value.trim() : '',
        note: this.editNote ? this.editNote.value.trim() : ''
      };
      const btn = recalculate ? this.editRecalcBtn : this.editSaveBtn;
      const original = btn ? btn.innerHTML : '';
      try {
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = recalculate ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Recalcul...' : '<i class="fa-solid fa-circle-notch fa-spin"></i> Sauvegarde...';
        }
        const res = await fetch(this.api('/api/transport-report/update'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Sauvegarde impossible');
        this.showToast(recalculate ? 'Ligne recalculée puis sauvegardée' : 'Ligne sauvegardée', 'success');
        this.closeEditModal();
        await this.loadRows();
      } catch (error) {
        this.showToast(error.message || 'Sauvegarde impossible', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = original;
        }
      }
    }

    async exportXlsx() {
      const exportRows = Array.isArray(this.filteredRows) ? this.filteredRows : [];
      if (!exportRows.length) {
        this.showToast('Aucune ligne à exporter', 'error');
        return;
      }

      const originalText = this.exportBtn ? this.exportBtn.innerHTML : '';
      try {
        if (this.exportBtn) {
          this.exportBtn.disabled = true;
          this.exportBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Export...';
        }

        await this.hydrateLocationTargets(exportRows.flatMap((row) => [row.startLocation, row.endLocation]));

        const columns = [
          { header: 'Camion', key: 'truckName', type: 'string', width: 16 },
          { header: 'DH départ', key: 'startAt', type: 'string', width: 20 },
          { header: 'DH fin', key: 'endAt', type: 'string', width: 20 },
          { header: 'KM totale', key: 'kmTotal', type: 'number', format: '#,##0.00', width: 14 },
          { header: 'Carburant départ', key: 'fuelStart', type: 'number', format: '#,##0.00', width: 16 },
          { header: 'Carburant fin', key: 'fuelEnd', type: 'number', format: '#,##0.00', width: 16 },
          { header: 'Pleins détectés', key: 'refillCount', type: 'number', format: '#,##0', width: 14 },
          { header: 'Litres ajoutés', key: 'fuelAddedDuringTrip', type: 'number', format: '#,##0.00', width: 14 },
          { header: 'Consommation gasoil', key: 'fuelConsumedTotal', type: 'number', format: '#,##0.00', width: 18 },
          { header: 'Source KM', key: 'distanceSource', type: 'string', width: 14 },
          { header: 'Observation', key: 'note', type: 'string', width: 24 },
          { header: 'Lieu départ', key: 'startLocation', type: 'string', width: 28 },
          { header: 'Lieu fin', key: 'endLocation', type: 'string', width: 28 }
        ];

        const data = exportRows.map((row) => ({
          truckName: row.truckName || '',
          startAt: this.formatDateTime(row.requestedStartAt || row.startAt),
          endAt: this.formatDateTime(row.requestedEndAt || row.endAt),
          kmTotal: Number(row.kmTotal) || 0,
          fuelStart: Number(row.fuelStart) || 0,
          fuelEnd: Number(row.fuelEnd) || 0,
          refillCount: Number(row.refillCount) || 0,
          fuelAddedDuringTrip: Number(row.fuelAddedDuringTrip) || 0,
          fuelConsumedTotal: Number(row.fuelConsumedTotal) || 0,
          distanceSource: row.distanceSource === 'odometer' ? 'Odomètre' : 'Trace GPS',
          note: row.note || '',
          startLocation: this.getDisplayLocation(row.startLocation || ''),
          endLocation: this.getDisplayLocation(row.endLocation || '')
        }));

        if (window.ExcelExportEngine) {
          await (window.ExcelExportEngine.exportTableToXlsx || window.ExcelExportEngine.exportTable)({
            filename: `rapport-transport-filtre-${new Date().toISOString().slice(0, 10)}.xlsx`,
            sheetName: 'Rapport Transport',
            columns,
            data
          });
          this.showToast('Export Excel filtré généré', 'success');
          return;
        }

        // CSV Fallback
        const headerLine = columns.map(c => `"${c.header}"`).join(',');
        const rowLines = data.map(row => columns.map(c => `"${String(row[c.key] ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const csv = '\uFEFF' + headerLine + '\n' + rowLines;
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `rapport-transport-filtre-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        this.showToast('Export CSV filtré généré', 'success');
      } finally {
        if (this.exportBtn) {
          this.exportBtn.disabled = false;
          this.exportBtn.innerHTML = originalText;
        }
      }
    }

    async exportCsv() {
      return this.exportXlsx();
    }


    showToast(message, type) {
      const toast = document.createElement('div');
      toast.className = 'transport-toast';
      if (type === 'error') toast.style.background = '#7f1d1d';
      if (type === 'success') toast.style.background = '#166534';
      if (type === 'info') toast.style.background = '#075985';
      toast.textContent = message;
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3600);
    }
  }

  window.transportReportSection = new TransportReportSection();
})();

/* ═══════════════════════════════════════════════════════════════════════
 * gasoil-reports-plus.js — Enhanced Gasoil Detection & Multi-View Reports
 * Adds: Pro Table, Per-Truck Summary, Chart.js Analytics, Verify/Edit/Delete,
 * Manual Refuel Entry, GPS Fuel Drain/Theft Scanner & Multi-Sheet Excel Pro.
 * Preserves 100% of existing refuel filters, cards, CSV/Excel & PDF exports.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    view: 'cards',      // cards | table | trucks | charts
    confFilter: 'all',  // all | verified | unverified | low
    charts: {}
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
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

  function injectCss() {
    if ($('gpCss')) return;
    var st = document.createElement('style');
    st.id = 'gpCss';
    st.textContent = [
      '.gp-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 12px;margin-bottom:12px;border-radius:12px;background:var(--bg-surface,#131c2e);border:1px solid var(--border,rgba(255,255,255,.1))}',
      '.gp-tab{padding:6px 12px;border-radius:9px;border:1px solid var(--border,rgba(255,255,255,.12));background:transparent;color:var(--text-secondary,#94a3b8);font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:.14s}',
      '.gp-tab.on{background:linear-gradient(135deg,#10b981,#059669);border-color:#10b981;color:#fff;box-shadow:0 3px 10px rgba(16,185,129,.28)}',
      '.gp-pill{padding:5px 10px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.12));background:transparent;color:var(--text-muted,#94a3b8);font-size:11px;font-weight:700;cursor:pointer}',
      '.gp-pill.on{background:rgba(56,189,248,.16);border-color:#38bdf8;color:#38bdf8}',
      '.gp-tbl-wrap{border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;overflow-x:auto;background:var(--bg-surface,#131c2e)}',
      '.gp-tbl{width:100%;border-collapse:collapse;font-size:12px}',
      '.gp-tbl th{background:var(--bg-elevated,rgba(255,255,255,.04));color:var(--text-muted);font-size:10px;text-transform:uppercase;padding:10px 11px;text-align:left;border-bottom:1px solid var(--border)}',
      '.gp-tbl td{padding:9px 11px;border-bottom:1px solid var(--border);vertical-align:middle}',
      '.gp-tbl tr:hover{background:rgba(56,189,248,.05)}',
      '.gp-act{padding:4px 8px;border-radius:7px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:11px;cursor:pointer;font-weight:700}',
      '.gp-charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-top:8px}',
      '.gp-chart-box{background:var(--bg-surface,#131c2e);border:1px solid var(--border);border-radius:14px;padding:14px 16px}',
      '.gp-ov{position:fixed;inset:0;z-index:100080;background:rgba(15,23,42,.74);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.gp-dlg{background:var(--bg-surface,#131c2e);color:var(--text-primary,#f8fafc);border:1px solid var(--border);border-radius:16px;width:100%;max-width:600px;max-height:88vh;overflow:auto;padding:20px 22px;box-shadow:0 24px 60px rgba(0,0,0,.45)}',
      '.gp-dlg label{display:block;font-size:11px;font-weight:700;color:var(--text-muted);margin:10px 0 4px}',
      '.gp-dlg input,.gp-dlg select{width:100%;box-sizing:border-box;padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-deep,#0a101d);color:var(--text-primary);font-size:12.5px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureToolbar() {
    var sec = $('reportFuelSection');
    var container = $('refuelHistoryContainer');
    if (!sec || !container) return;
    injectCss();

    var bar = $('gasoilPlusToolbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'gasoilPlusToolbar';
      bar.className = 'gp-bar';
      sec.insertBefore(bar, container);
    }

    var vBtn = function (id, icon, lbl) {
      return '<button type="button" class="gp-tab' + (S.view === id ? ' on' : '') + '" onclick="GasoilPlus.setView(\'' + id + '\')"><i class="fa-solid ' + icon + '"></i> ' + lbl + '</button>';
    };
    var cBtn = function (id, lbl) {
      return '<button type="button" class="gp-pill' + (S.confFilter === id ? ' on' : '') + '" onclick="GasoilPlus.setConf(\'' + id + '\')">' + lbl + '</button>';
    };

    bar.innerHTML =
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
        vBtn('cards', 'fa-grip', 'Cartes') +
        vBtn('table', 'fa-table-list', 'Tableau Pro') +
        vBtn('trucks', 'fa-truck-droplet', 'Par Camion') +
        vBtn('charts', 'fa-chart-column', 'Analytics') +
      '</div>' +
      '<div style="height:20px;width:1px;background:var(--border,rgba(255,255,255,.12))"></div>' +
      '<div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">' +
        cBtn('all', 'Tous') +
        cBtn('verified', '✅ Vérifiés') +
        cBtn('unverified', '⏳ À vérifier') +
        cBtn('low', '⚠️ Confiance < 75%') +
      '</div>' +
      '<span style="flex:1"></span>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="gp-tab" style="background:rgba(16,185,129,.12);border-color:rgba(16,185,129,.4);color:#34d399" onclick="GasoilPlus.openManualModal()"><i class="fa-solid fa-plus"></i> Saisie Manuelle</button>' +
        '<button type="button" class="gp-tab" style="background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.4);color:#f87171" onclick="GasoilPlus.openDrainScanModal()"><i class="fa-solid fa-shield-halved"></i> Scan Fuites/Vols</button>' +
        '<button type="button" class="gp-tab" style="background:rgba(56,189,248,.12);border-color:rgba(56,189,248,.4);color:#38bdf8" onclick="GasoilPlus.downloadExcelPro()"><i class="fa-solid fa-file-excel"></i> Excel Pro (4 onglets)</button>' +
      '</div>';
  }

  function getFilteredLogs() {
    var u = window.ui;
    var raw = (u && Array.isArray(u.allRefuelLogs)) ? u.allRefuelLogs : [];
    var startDate = u && u.refuelDateStart && u.refuelDateStart.value ? new Date(u.refuelDateStart.value) : null;
    var endDate = u && u.refuelDateEnd && u.refuelDateEnd.value ? new Date(u.refuelDateEnd.value) : null;
    if (endDate) endDate.setHours(23, 59, 59, 999);
    var tSearch = (u && u.refuelTruckSearch && u.refuelTruckSearch.value || '').toLowerCase().trim();
    var lSearch = (u && u.refuelLocationSearch && u.refuelLocationSearch.value || '').toLowerCase().trim();
    var lType = (u && u.refuelLocationTypeFilter && u.refuelLocationTypeFilter.value) || 'all';
    var srcF = ($('refuelSourceFilter') && $('refuelSourceFilter').value) || 'all';
    var autoSources = ['live-bot', 'live-replay', 'live-verified', 'gps-history-rebuild', 'gps-history-verified', 'gps-history-nightly', 'gps-history-reconciled'];
    var rescanSources = ['gps-history-rebuild', 'gps-history-reconciled', 'gps-history-nightly'];

    var intPrice = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG.fuelPricePerLiter) || 29;
    var extPrice = (u && u.naftalPricePerLiter) || 31;

    return raw.map(function (log) {
      var lat = parseFloat(log.lat || (log.params && log.params.lat) || 0) || 0;
      var lng = parseFloat(log.lng || (log.params && log.params.lng) || 0) || 0;
      var isInt = false, locName = log.locationName || '';
      if (lat && lng && typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.CUSTOM_LOCATIONS && typeof geocodeService !== 'undefined') {
        for (var i = 0; i < FLEET_CONFIG.CUSTOM_LOCATIONS.length; i++) {
          var loc = FLEET_CONFIG.CUSTOM_LOCATIONS[i];
          if (geocodeService.getDistanceMeters(lat, lng, loc.lat, loc.lng) <= (loc.radius || 500)) {
            isInt = true; locName = loc.name; break;
          }
        }
      }
      if (!isInt && !locName && lat && typeof geocodeService !== 'undefined') {
        var c = geocodeService.checkCacheInstant(lat, lng);
        locName = c ? (c.city + ', ' + c.wilaya) : (lat.toFixed(3) + ', ' + lng.toFixed(3));
      }
      var added = Math.round(Number(log.addedLiters) || 0);
      var conf = (log.meta && Number.isFinite(parseFloat(log.meta.confidence))) ? Math.round(parseFloat(log.meta.confidence) * 100) : (log.source === 'manual' ? 100 : 85);
      var verified = Boolean(log.verified || log.source === 'manual' || log.isAuto === false);
      return {
        _id: log._id || log.id,
        deviceId: String(log.deviceId || ''),
        truckName: log.truckName || String(log.deviceId || ''),
        timestamp: log.timestamp,
        added: added,
        oldL: Math.round(log.oldLevel || 0),
        newL: Math.round(log.newLevel || 0),
        lat: lat, lng: lng,
        isInternal: isInt,
        location: locName || 'Position inconnue',
        source: log.source || (log.isAuto === false ? 'manual' : 'auto'),
        conf: conf,
        verified: verified,
        flowLpm: (log.meta && log.meta.avgFlowLpm) || null,
        cost: Math.round(added * (isInt ? intPrice : extPrice))
      };
    }).filter(function (l) {
      if (l.added < 10) return false;
      var d = new Date(l.timestamp);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      if (tSearch && l.truckName.toLowerCase().indexOf(tSearch) < 0) return false;
      if (lType === 'internal' && !l.isInternal) return false;
      if (lType === 'external' && l.isInternal) return false;
      if (lSearch && l.location.toLowerCase().indexOf(lSearch) < 0) return false;
      if (srcF === 'auto' && autoSources.indexOf(l.source) < 0) return false;
      if (srcF === 'manual' && l.source !== 'manual') return false;
      if (srcF === 'naftal' && l.source !== 'naftal-declaration') return false;
      if (srcF === 'rescan' && rescanSources.indexOf(l.source) < 0) return false;
      if (S.confFilter === 'verified' && !l.verified) return false;
      if (S.confFilter === 'unverified' && l.verified) return false;
      if (S.confFilter === 'low' && l.conf >= 75) return false;
      return true;
    });
  }

  function renderProTable(logs) {
    var c = $('refuelHistoryContainer');
    if (!c) return;
    if (!logs.length) {
      c.innerHTML = '<div style="padding:36px;text-align:center;color:var(--text-muted)">Aucun remplissage ne correspond aux filtres sélectionnés.</div>';
      return;
    }
    var totL = logs.reduce(function (s, x) { return s + x.added; }, 0);
    var totC = logs.reduce(function (s, x) { return s + x.cost; }, 0);
    var rows = logs.slice(0, 400).map(function (l) {
      var dt = l.timestamp ? new Date(l.timestamp).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
      var confCol = l.conf >= 85 ? '#10b981' : l.conf >= 70 ? '#f59e0b' : '#ef4444';
      var idStr = esc(l._id || '');
      return '<tr>' +
        '<td style="white-space:nowrap;font-weight:600">' + dt + '</td>' +
        '<td><b>' + esc(l.truckName) + '</b></td>' +
        '<td style="font-weight:900;color:#10b981;font-family:monospace">+' + l.added + ' L</td>' +
        '<td style="font-family:monospace;color:var(--text-muted)">' + l.oldL + ' → <b style="color:var(--text-primary)">' + l.newL + ' L</b></td>' +
        '<td>' + (l.isInternal ? '<span style="color:#4ade80;font-weight:700">🏭 Site</span>' : '<span style="color:#fb923c;font-weight:700">⛽ Station</span>') + ' <span style="color:var(--text-secondary)">' + esc(l.location) + '</span></td>' +
        '<td style="font-weight:700">' + l.cost.toLocaleString('fr-FR') + ' DA</td>' +
        '<td><span style="color:' + confCol + ';font-weight:800">' + l.conf + '%</span>' + (l.flowLpm ? ' <small style="color:var(--text-muted)">(' + l.flowLpm + ' L/m)</small>' : '') + '</td>' +
        '<td>' + (l.verified ? '<span style="color:#10b981;font-weight:800">✅ Vérifié</span>' : '<span style="color:#f59e0b;font-weight:700">⏳ Auto</span>') + '</td>' +
        '<td style="white-space:nowrap;text-align:right">' +
          (!l.verified && idStr ? '<button class="gp-act" style="color:#10b981" title="Confirmer" onclick="GasoilPlus.verify(\'' + idStr + '\',true)"><i class="fa-solid fa-check"></i></button> ' : '') +
          (idStr ? '<button class="gp-act" style="color:#38bdf8" title="Modifier" onclick="GasoilPlus.openEditModal(\'' + idStr + '\')"><i class="fa-solid fa-pen"></i></button> ' +
            '<button class="gp-act" style="color:#ef4444" title="Supprimer" onclick="GasoilPlus.remove(\'' + idStr + '\')"><i class="fa-solid fa-trash"></i></button> ' : '') +
          (l.lat ? '<button class="gp-act" title="Voir carte" onclick="ui.viewOnMap(' + l.lat + ',' + l.lng + ')"><i class="fa-solid fa-crosshairs"></i></button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    c.innerHTML =
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;font-size:12px;color:var(--text-secondary)">' +
        '<span><b>' + logs.length + '</b> remplissages</span> · ' +
        '<span>Volume : <b style="color:#10b981">' + totL.toLocaleString('fr-FR') + ' L</b></span> · ' +
        '<span>Coût estimé : <b style="color:#f59e0b">' + totC.toLocaleString('fr-FR') + ' DA</b></span>' +
      '</div>' +
      '<div class="gp-tbl-wrap"><table class="gp-tbl"><thead><tr>' +
        '<th>Date</th><th>Camion</th><th>Ajouté</th><th>Niveau</th><th>Lieu</th><th>Coût</th><th>Confiance</th><th>Statut</th><th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderTruckSummary(logs) {
    var c = $('refuelHistoryContainer');
    if (!c) return;
    var map = {};
    logs.forEach(function (l) {
      var k = l.truckName || l.deviceId;
      if (!map[k]) map[k] = { truck: k, count: 0, vol: 0, intVol: 0, extVol: 0, cost: 0, low: 0, max: 0 };
      var m = map[k];
      m.count++; m.vol += l.added; m.cost += l.cost;
      if (l.isInternal) m.intVol += l.added; else m.extVol += l.added;
      if (l.conf < 75 && !l.verified) m.low++;
      if (l.added > m.max) m.max = l.added;
    });
    var list = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.vol - a.vol; });
    if (!list.length) {
      c.innerHTML = '<div style="padding:36px;text-align:center;color:var(--text-muted)">Aucune donnée camion sur cette période.</div>';
      return;
    }
    c.innerHTML = '<div class="gp-tbl-wrap"><table class="gp-tbl"><thead><tr>' +
      '<th>Camion</th><th>Pleins</th><th>Volume Total</th><th>Moy / Plein</th><th>Max Plein</th><th>Site vs Station</th><th>Coût Estimé</th><th>Qualité</th>' +
    '</tr></thead><tbody>' + list.map(function (t) {
      var intPct = t.vol ? Math.round((t.intVol / t.vol) * 100) : 0;
      return '<tr>' +
        '<td><b>' + esc(t.truck) + '</b></td>' +
        '<td>' + t.count + '</td>' +
        '<td style="font-weight:900;color:#38bdf8;font-family:monospace">' + t.vol.toLocaleString('fr-FR') + ' L</td>' +
        '<td>' + Math.round(t.vol / t.count) + ' L</td>' +
        '<td>' + t.max + ' L</td>' +
        '<td style="min-width:150px">' +
          '<div style="display:flex;justify-content:space-between;font-size:10px;margin-bottom:3px"><span style="color:#4ade80">Site ' + intPct + '%</span><span style="color:#fb923c">Station ' + (100 - intPct) + '%</span></div>' +
          '<div style="height:6px;border-radius:99px;background:#fb923c;overflow:hidden"><div style="width:' + intPct + '%;height:100%;background:#22c55e"></div></div>' +
        '</td>' +
        '<td style="font-weight:800;color:#f59e0b">' + t.cost.toLocaleString('fr-FR') + ' DA</td>' +
        '<td>' + (t.low ? '<span style="color:#f59e0b;font-weight:700">⚠️ ' + t.low + ' à vérif.</span>' : '<span style="color:#10b981;font-weight:700">✅ Sain</span>') + '</td>' +
      '</tr>';
    }).join('') + '</tbody></table></div>';
  }

  function renderCharts(logs) {
    var c = $('refuelHistoryContainer');
    if (!c) return;
    Object.keys(S.charts).forEach(function (k) { try { S.charts[k].destroy(); } catch (_) {} });
    S.charts = {};
    if (!logs.length) {
      c.innerHTML = '<div style="padding:36px;text-align:center;color:var(--text-muted)">Aucune donnée graphique pour cette période.</div>';
      return;
    }
    c.innerHTML =
      '<div class="gp-charts">' +
        '<div class="gp-chart-box"><h4 style="margin:0 0 10px;font-size:13px"><i class="fa-solid fa-chart-line" style="color:#38bdf8"></i> Évolution Quotidienne du Volume (L)</h4><canvas id="gpChartDaily" height="190"></canvas></div>' +
        '<div class="gp-chart-box"><h4 style="margin:0 0 10px;font-size:13px"><i class="fa-solid fa-chart-pie" style="color:#10b981"></i> Répartition Site Interne vs Station</h4><canvas id="gpChartSplit" height="190"></canvas></div>' +
        '<div class="gp-chart-box" style="grid-column:1/-1"><h4 style="margin:0 0 10px;font-size:13px"><i class="fa-solid fa-ranking-star" style="color:#f59e0b"></i> Top 12 Camions Consommateurs (Litres)</h4><canvas id="gpChartTop" height="120"></canvas></div>' +
      '</div>';

    if (typeof Chart === 'undefined') return;
    var daily = {}, byTruck = {}, intVol = 0, extVol = 0;
    logs.forEach(function (l) {
      var d = l.timestamp ? new Date(l.timestamp).toISOString().slice(0, 10) : 'N/A';
      daily[d] = (daily[d] || 0) + l.added;
      byTruck[l.truckName] = (byTruck[l.truckName] || 0) + l.added;
      if (l.isInternal) intVol += l.added; else extVol += l.added;
    });
    var dKeys = Object.keys(daily).sort();
    S.charts.daily = new Chart($('gpChartDaily'), {
      type: 'bar',
      data: { labels: dKeys, datasets: [{ label: 'Litres ajoutés', data: dKeys.map(function (k) { return daily[k]; }), backgroundColor: 'rgba(56,189,248,0.65)', borderColor: '#38bdf8', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
    S.charts.split = new Chart($('gpChartSplit'), {
      type: 'doughnut',
      data: { labels: ['Site Interne (L)', 'Station Externe / Naftal (L)'], datasets: [{ data: [intVol, extVol], backgroundColor: ['#10b981', '#f59e0b'], borderWidth: 0 }] },
      options: { plugins: { legend: { position: 'bottom' } } }
    });
    var top = Object.keys(byTruck).map(function (k) { return { k: k, v: byTruck[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 12);
    S.charts.top = new Chart($('gpChartTop'), {
      type: 'bar',
      data: { labels: top.map(function (x) { return x.k; }), datasets: [{ label: 'Volume (L)', data: top.map(function (x) { return x.v; }), backgroundColor: 'rgba(245,158,11,0.75)', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
  }

  function closeDlg() { var e = $('gpOv'); if (e) e.remove(); }
  function openDlg(html) {
    closeDlg();
    var ov = document.createElement('div');
    ov.id = 'gpOv'; ov.className = 'gp-ov';
    ov.onclick = function (e) { if (e.target === ov) closeDlg(); };
    ov.innerHTML = '<div class="gp-dlg">' + html + '</div>';
    document.body.appendChild(ov);
  }

  function openManualModal() {
    var trucks = (window.app && window.app.getAllTrucks ? window.app.getAllTrucks() : []).slice().sort(function (a, b) {
      return String(a.name).localeCompare(String(b.name), 'fr', { numeric: true });
    });
    var nowIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    openDlg(
      '<h3 style="margin:0 0 6px"><i class="fa-solid fa-gas-pump" style="color:#10b981"></i> Ajouter un Remplissage Gasoil (Manuel)</h3>' +
      '<label>Camion</label><select id="gpManTruck">' +
        trucks.map(function (t) { return '<option value="' + esc(t.id) + '" data-name="' + esc(t.name) + '">' + esc(t.name) + ' (' + Math.round(t.fuelLiters || 0) + ' L)</option>'; }).join('') +
      '</select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Quantité Ajoutée (Litres)</label><input id="gpManLit" type="number" min="1" placeholder="Ex: 350"></div>' +
        '<div><label>Date &amp; Heure</label><input id="gpManDate" type="datetime-local" value="' + nowIso + '"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Niveau Avant (L, opt.)</label><input id="gpManOld" type="number" min="0" value="0"></div>' +
        '<div><label>Lieu / Station</label><input id="gpManLoc" type="text" placeholder="Ex: Station Naftal Biskra"></div>' +
      '</div>' +
      '<label>Note / N° Bon (optionnel)</label><input id="gpManNote" type="text" placeholder="Ex: Bon Naftal #4821">' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">' +
        '<button class="gp-tab" onclick="GasoilPlus.closeDlg()">Annuler</button>' +
        '<button class="gp-tab on" onclick="GasoilPlus.submitManual()"><i class="fa-solid fa-check"></i> Enregistrer</button>' +
      '</div>'
    );
  }

  async function submitManual() {
    var sel = $('gpManTruck');
    var opt = sel && sel.options[sel.selectedIndex];
    var added = Number($('gpManLit') && $('gpManLit').value) || 0;
    if (!sel || !sel.value || added <= 0) { toast('Camion et quantité > 0 requis.', 'warning'); return; }
    try {
      await api('/api/refuels/manual', 'POST', {
        deviceId: sel.value,
        truckName: opt ? opt.getAttribute('data-name') : sel.value,
        addedLiters: added,
        oldLevel: Number($('gpManOld') && $('gpManOld').value) || 0,
        timestamp: $('gpManDate') && $('gpManDate').value ? new Date($('gpManDate').value).toISOString() : new Date().toISOString(),
        locationName: ($('gpManLoc') && $('gpManLoc').value) || 'Saisie Manuelle',
        note: ($('gpManNote') && $('gpManNote').value) || ''
      });
      closeDlg();
      toast('✅ Remplissage manuel enregistré.', 'success');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function openEditModal(id) {
    var rec = (window.ui && ui.allRefuelLogs || []).find(function (x) { return String(x._id || x.id) === String(id); });
    if (!rec) return;
    openDlg(
      '<h3 style="margin:0 0 8px"><i class="fa-solid fa-pen" style="color:#38bdf8"></i> Modifier Remplissage — ' + esc(rec.truckName) + '</h3>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div><label>Quantité Ajoutée (L)</label><input id="gpEdLit" type="number" value="' + Math.round(rec.addedLiters || 0) + '"></div>' +
        '<div><label>Lieu</label><input id="gpEdLoc" type="text" value="' + esc(rec.locationName || '') + '"></div>' +
      '</div>' +
      '<label>Note</label><input id="gpEdNote" type="text" value="' + esc((rec.meta && rec.meta.note) || '') + '">' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">' +
        '<button class="gp-tab" onclick="GasoilPlus.closeDlg()">Annuler</button>' +
        '<button class="gp-tab on" onclick="GasoilPlus.submitEdit(\'' + esc(id) + '\')"><i class="fa-solid fa-floppy-disk"></i> Sauvegarder</button>' +
      '</div>'
    );
  }

  async function submitEdit(id) {
    try {
      await api('/api/refuels/' + encodeURIComponent(id), 'PUT', {
        addedLiters: Number($('gpEdLit') && $('gpEdLit').value) || 0,
        locationName: ($('gpEdLoc') && $('gpEdLoc').value) || '',
        note: ($('gpEdNote') && $('gpEdNote').value) || '',
        verified: true
      });
      closeDlg();
      toast('✅ Remplissage modifié.', 'success');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function verify(id, val) {
    try {
      await api('/api/refuels/verify', 'POST', { id: id, verified: !!val });
      toast('✅ Remplissage confirmé.', 'success');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function remove(id) {
    if (!window.confirm('Supprimer définitivement ce remplissage ?')) return;
    try {
      await api('/api/refuels/' + encodeURIComponent(id), 'DELETE');
      toast('🗑️ Remplissage supprimé.', 'info');
      if (window.ui && ui.fetchAndRenderRefuels) await ui.fetchAndRenderRefuels();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function openDrainScanModal() {
    var today = new Date().toISOString().slice(0, 10);
    var d7 = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    openDlg(
      '<h3 style="margin:0 0 6px"><i class="fa-solid fa-shield-halved" style="color:#ef4444"></i> Scanner GPS — Chutes Anormales / Fuites / Vols Gasoil</h3>' +
      '<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px">Analyse les courbes carburant GPS pour repérer toute chute brutale à l\'arrêt ou vidange anormale du réservoir.</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">' +
        '<div><label>Du</label><input id="gpDrFrom" type="date" value="' + d7 + '"></div>' +
        '<div><label>Au</label><input id="gpDrTo" type="date" value="' + today + '"></div>' +
        '<div><label>Seuil Chute (L)</label><input id="gpDrMin" type="number" value="40" min="20"></div>' +
      '</div>' +
      '<button id="gpDrRunBtn" class="gp-tab on" style="width:100%;justify-content:center;margin-top:14px;background:linear-gradient(135deg,#ef4444,#dc2626)" onclick="GasoilPlus.runDrainScan()"><i class="fa-solid fa-radar"></i> Lancer le Scan Anti-Vol / Fuite</button>' +
      '<div id="gpDrRes" style="margin-top:14px"></div>'
    );
  }

  async function runDrainScan() {
    var btn = $('gpDrRunBtn'), resEl = $('gpDrRes');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Analyse GPS en cours…'; }
    try {
      var data = await api('/api/refuels/drains-scan', 'POST', {
        start: ($('gpDrFrom') && $('gpDrFrom').value) + ' 00:00:00',
        end: ($('gpDrTo') && $('gpDrTo').value) + ' 23:59:59',
        minDrainLiters: Number($('gpDrMin') && $('gpDrMin').value) || 40
      });
      var list = data.drains || [];
      if (!list.length) {
        resEl.innerHTML = '<div style="padding:18px;text-align:center;color:#34d399;font-weight:700;border:1px solid rgba(16,185,129,.35);border-radius:10px">✅ Aucune chute anormale détectée sur ' + (data.scannedTrucks || 0) + ' camion(s) analysé(s).</div>';
      } else {
        resEl.innerHTML = '<div style="font-size:12px;font-weight:800;color:#f87171;margin-bottom:8px">⚠️ ' + list.length + ' alerte(s) détectée(s) :</div>' +
          '<div class="gp-tbl-wrap"><table class="gp-tbl"><thead><tr><th>Camion</th><th>Date</th><th>Perte</th><th>Avant→Après</th><th>Lieu</th></tr></thead><tbody>' +
          list.map(function (d) {
            return '<tr><td><b>' + esc(d.truckName) + '</b></td><td style="font-size:11px">' + new Date(d.time).toLocaleString('fr-FR') + '</td>' +
              '<td style="color:#ef4444;font-weight:900">-' + d.drainedLiters + ' L</td>' +
              '<td>' + d.oldLevel + '→' + d.newLevel + ' L</td>' +
              '<td style="font-size:11px">' + esc(d.location || '—') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
    } catch (e) {
      resEl.innerHTML = '<div style="color:#ef4444;font-weight:700">❌ ' + esc(e.message) + '</div>';
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-radar"></i> Relancer le Scan'; }
    }
  }

  async function downloadExcelPro() {
    toast('📊 Génération du classeur Excel Pro (4 onglets)…', 'info');
    try {
      var u = window.ui;
      var r = await fetch(baseUrl() + '/api/refuels/export-excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          start: (u && u.refuelDateStart && u.refuelDateStart.value) ? (u.refuelDateStart.value + ' 00:00:00') : '',
          end: (u && u.refuelDateEnd && u.refuelDateEnd.value) ? (u.refuelDateEnd.value + ' 23:59:59') : '',
          truckSearch: (u && u.refuelTruckSearch && u.refuelTruckSearch.value) || ''
        })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var blob = await r.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'Rapport_Gasoil_Pro_' + new Date().toISOString().slice(0, 10) + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('✅ Rapport Excel Gasoil Pro téléchargé !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function refresh() {
    ensureToolbar();
    if (S.view === 'cards' && S.confFilter === 'all') {
      if (window.ui && window.ui._origRenderFilteredRefuels) {
        window.ui._origRenderFilteredRefuels();
      }
      return;
    }
    var logs = getFilteredLogs();
    if (S.view === 'table') renderProTable(logs);
    else if (S.view === 'trucks') renderTruckSummary(logs);
    else if (S.view === 'charts') renderCharts(logs);
    else {
      // cards with confFilter active -> use table or filtered render
      renderProTable(logs);
    }
  }

  function hookUi() {
    if (!window.ui || window.ui._gasoilPlusHooked) return;
    window.ui._gasoilPlusHooked = true;
    window.ui._origRenderFilteredRefuels = window.ui.renderFilteredRefuels.bind(window.ui);
    window.ui.renderFilteredRefuels = function () {
      ensureToolbar();
      if (S.view === 'cards' && S.confFilter === 'all') {
        return window.ui._origRenderFilteredRefuels();
      }
      return refresh();
    };
    ensureToolbar();
  }

  window.GasoilPlus = {
    setView: function (v) { S.view = v; ensureToolbar(); refresh(); },
    setConf: function (c) { S.confFilter = c; ensureToolbar(); refresh(); },
    openManualModal: openManualModal,
    submitManual: submitManual,
    openEditModal: openEditModal,
    submitEdit: submitEdit,
    verify: verify,
    remove: remove,
    openDrainScanModal: openDrainScanModal,
    runDrainScan: runDrainScan,
    downloadExcelPro: downloadExcelPro,
    closeDlg: closeDlg
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(hookUi, 500); });
  else setTimeout(hookUi, 500);
})();

/* ═══════════════════════════════════════════════════════════════════════
 * fuel-center.js — Espace Carburants Pro & Planificateur Multi-Destinations
 * - Complete modern rework of #fuelSection (Glassmorphic KPIs, Cards & Table)
 * - Smart Multi-Destination & Multi-Truck Engine:
 *   • Unified Search (Custom Sites + 58 Wilayas/Hubs + Live Algeria Geocoding)
 *   • Ordered Unlimited Waypoints + ↑/↓ Reorder + TSP Shortest-Order Optimizer
 *   • Real OSRM Multi-Leg Road Routing + Step-by-Step Fuel Tank Simulation
 *   • Isolated Map Polyline Drawing + Multi-Sheet Excel + PDF + WhatsApp
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var PLACES = [
    { n: 'Adrar', lat: 27.8742, lng: -0.2939 }, { n: 'Chlef', lat: 36.1652, lng: 1.3345 },
    { n: 'Laghouat', lat: 33.8000, lng: 2.8651 }, { n: 'Oum El Bouaghi', lat: 35.8754, lng: 7.1135 },
    { n: 'Batna', lat: 35.5559, lng: 6.1741 }, { n: 'Béjaïa', lat: 36.7525, lng: 5.0556 },
    { n: 'Biskra', lat: 34.8481, lng: 5.7248 }, { n: 'Béchar', lat: 31.6167, lng: -2.2167 },
    { n: 'Blida', lat: 36.4700, lng: 2.8277 }, { n: 'Bouira', lat: 36.3749, lng: 3.9020 },
    { n: 'Tamanrasset', lat: 22.7850, lng: 5.5228 }, { n: 'Tébessa', lat: 35.4042, lng: 8.1242 },
    { n: 'Tlemcen', lat: 34.8783, lng: -1.3150 }, { n: 'Tiaret', lat: 35.3710, lng: 1.3170 },
    { n: 'Tizi Ouzou', lat: 36.7118, lng: 4.0459 }, { n: 'Alger', lat: 36.7538, lng: 3.0588 },
    { n: 'Djelfa', lat: 34.6728, lng: 3.2630 }, { n: 'Jijel', lat: 36.8205, lng: 5.7667 },
    { n: 'Sétif', lat: 36.1905, lng: 5.4107 }, { n: 'Saïda', lat: 34.8303, lng: 0.1517 },
    { n: 'Skikda', lat: 36.8762, lng: 6.9092 }, { n: 'Sidi Bel Abbès', lat: 35.1899, lng: -0.6308 },
    { n: 'Annaba', lat: 36.9000, lng: 7.7667 }, { n: 'Guelma', lat: 36.4621, lng: 7.4261 },
    { n: 'Constantine', lat: 36.3650, lng: 6.6147 }, { n: 'Médéa', lat: 36.2642, lng: 2.7539 },
    { n: 'Mostaganem', lat: 35.9311, lng: 0.0892 }, { n: 'M\'Sila', lat: 35.7058, lng: 4.5419 },
    { n: 'Mascara', lat: 35.3966, lng: 0.1403 }, { n: 'Ouargla', lat: 31.9493, lng: 5.3250 },
    { n: 'Oran', lat: 35.6977, lng: -0.6337 }, { n: 'El Bayadh', lat: 33.6832, lng: 1.0193 },
    { n: 'Illizi', lat: 26.5050, lng: 8.4820 }, { n: 'Bordj Bou Arréridj', lat: 36.0732, lng: 4.7611 },
    { n: 'Boumerdès', lat: 36.7664, lng: 3.4772 }, { n: 'El Tarf', lat: 36.7672, lng: 8.3138 },
    { n: 'Tindouf', lat: 27.6711, lng: -8.1474 }, { n: 'Tissemsilt', lat: 35.6072, lng: 1.8108 },
    { n: 'El Oued', lat: 33.3683, lng: 6.8674 }, { n: 'Khenchela', lat: 35.4358, lng: 7.1433 },
    { n: 'Souk Ahras', lat: 36.2864, lng: 7.9511 }, { n: 'Tipaza', lat: 36.5897, lng: 2.4475 },
    { n: 'Mila', lat: 36.4503, lng: 6.2644 }, { n: 'Aïn Defla', lat: 36.2640, lng: 1.9679 },
    { n: 'Naâma', lat: 33.2667, lng: -0.3167 }, { n: 'Aïn Témouchent', lat: 35.2975, lng: -1.1404 },
    { n: 'Ghardaïa', lat: 32.4909, lng: 3.6735 }, { n: 'Relizane', lat: 35.7373, lng: 0.5560 },
    { n: 'Timimoun', lat: 29.2631, lng: 0.2309 }, { n: 'Bordj Badji Mokhtar', lat: 21.3278, lng: 0.9553 },
    { n: 'Ouled Djellal', lat: 34.4333, lng: 5.0667 }, { n: 'Béni Abbès', lat: 30.1322, lng: -2.1667 },
    { n: 'In Salah', lat: 27.1935, lng: 2.4607 }, { n: 'In Guezzam', lat: 19.5686, lng: 5.7722 },
    { n: 'Touggourt', lat: 33.1053, lng: 6.0580 }, { n: 'Djanet', lat: 24.5542, lng: 9.4847 },
    { n: 'El M\'Ghair', lat: 33.9506, lng: 5.9242 }, { n: 'El Meniaa', lat: 30.5833, lng: 2.8833 },
    { n: 'Hassi Messaoud', lat: 31.6804, lng: 6.0729 }, { n: 'Hassi R\'Mel', lat: 32.9278, lng: 3.2719 },
    { n: 'El Eulma', lat: 36.1528, lng: 5.6902 }, { n: 'Barika', lat: 35.3890, lng: 5.3658 },
    { n: 'Tolga', lat: 34.7222, lng: 5.3785 }, { n: 'Boussaâda', lat: 35.2092, lng: 4.1794 },
    { n: 'Aïn Oussera', lat: 35.4514, lng: 2.9058 }, { n: 'Arzew', lat: 35.8505, lng: -0.3180 }
  ];

  var ROUTE_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#22d3ee', '#84cc16', '#f97316'];

  var S = {
    subTab: 'live',          // 'live' | 'planner'
    viewMode: 'cards',       // 'cards' | 'table'
    filter: 'all',           // 'all' | 'critical' | 'warning' | 'normal' | 'gps_cut'
    sortBy: 'pct_asc',       // 'pct_asc' | 'pct_desc' | 'range_asc' | 'liters_asc' | 'name_asc'
    search: '',
    selectedIds: new Set(),
    // Multi-Destination Planner State
    plannerTruckIds: new Set(),
    plannerTruckSearch: '',
    customOrigin: null,      // null = Truck Live GPS | { name, lat, lng, kind }
    stops: [],               // [{ id, name, lat, lng, kind }]
    roundTrip: false,
    pricePerLiter: 29,
    marginOverride: null,    // null = per-truck config margin
    stopSearch: '',
    originSearch: '',
    remoteResults: [],
    calculating: false,
    calcResults: null,       // { computedAt, stops, roundTrip, pricePerLiter, rows: [...] }
    lastOptSavedKm: 0
  };
  var geoTimer = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }

  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371, r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function getDefaultPrice() {
    var s = (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.DEFAULT_TRUCK_CONFIG) || {};
    return Number(s.fuelPricePerLiter || 29);
  }

  function getAllTrucks() {
    var live = (window.app && typeof window.app.getAllTrucks === 'function') ? window.app.getAllTrucks() : [];
    var dbCache = (window.ui && Array.isArray(window.ui.truckDbCache)) ? window.ui.truckDbCache : [];
    var dbById = {};
    dbCache.forEach(function (d) { if (d && d.deviceId) dbById[String(d.deviceId)] = d; });

    return (Array.isArray(live) ? live : []).map(function (t) {
      var id = String(t.id || t.deviceId || '');
      var cfg = typeof getTruckConfig === 'function' ? getTruckConfig(id) : {};
      var db = dbById[id] || {};
      var cap = Math.max(100, Number(t.fuelTankCapacity || cfg.fuelTankCapacity || 600));
      var liters = Math.max(0, Math.round(Number(t.fuelLiters) || 0));
      var pct = Math.max(0, Math.min(100, Math.round(Number(t.fuelPercentage != null ? t.fuelPercentage : (liters / cap) * 100))));
      var conso = Math.max(12, Number(cfg.fuelConsumption || cfg.consumption || 35));
      var margin = Number(cfg.securityMarginLiters != null ? cfg.securityMarginLiters : 80);
      var rangeKm = Number(t.rangeKm || Math.round((liters / conso) * 100));
      var toFull = Math.max(0, cap - liters);
      var lat = t.coordinates ? parseFloat(t.coordinates.lat) : parseFloat(t.lat);
      var lng = t.coordinates ? parseFloat(t.coordinates.lng) : parseFloat(t.lng);
      var city = (t.location && t.location.city) || 'En route';
      var wilaya = (t.location && t.location.wilaya) || '';
      return {
        id: id,
        name: t.name || id,
        liters: liters,
        pct: pct,
        cap: cap,
        conso: conso,
        margin: margin,
        rangeKm: rangeKm,
        toFull: toFull,
        speed: Math.round(Number(t.speed) || 0),
        odometer: Math.round(Number(t.odometer) || 0),
        isCritical: !!t.isCriticalFuel || (pct > 0 && pct <= 15),
        isLow: (!!t.isLowFuel || (pct > 15 && pct <= 30)) && !(!!t.isCriticalFuel || (pct > 0 && pct <= 15)),
        isGpsCut: !!t.isGpsCut,
        lat: Number.isFinite(lat) ? lat : 0,
        lng: Number.isFinite(lng) ? lng : 0,
        city: city,
        wilaya: wilaya,
        locLabel: wilaya && wilaya !== city ? (city + ', ' + wilaya) : city,
        driver: db.driverName || '',
        immat: db.immatriculation || '',
        trailer: db.trailer || ''
      };
    });
  }

  function getCatalogPlaces() {
    var out = [];
    var seen = new Set();
    var sites = (typeof FLEET_CONFIG !== 'undefined' && Array.isArray(FLEET_CONFIG.CUSTOM_LOCATIONS)) ? FLEET_CONFIG.CUSTOM_LOCATIONS : [];
    sites.forEach(function (s) {
      var la = parseFloat(s.lat), ln = parseFloat(s.lng);
      if (!s.name || !Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0)) return;
      var k = 's:' + norm(s.name);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ name: s.name, lat: la, lng: ln, kind: s.type || 'site' });
    });
    PLACES.forEach(function (p) {
      var k = 'w:' + norm(p.n);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ name: p.n, lat: p.lat, lng: p.lng, kind: 'wilaya' });
    });
    return out;
  }

  function searchLocalPlaces(query) {
    var q = norm(query);
    var cat = getCatalogPlaces();
    if (!q) return cat.slice(0, 12);
    var starts = [], contains = [];
    cat.forEach(function (p) {
      var pn = norm(p.name);
      if (pn.indexOf(q) === 0) starts.push(p);
      else if (pn.indexOf(q) >= 0) contains.push(p);
    });
    return starts.concat(contains).slice(0, 10);
  }

  function triggerRemoteGeocode(query, listId, mode) {
    clearTimeout(geoTimer);
    var q = String(query || '').trim();
    if (q.length < 3) return;
    geoTimer = setTimeout(async function () {
      try {
        var url = 'https://nominatim.openstreetmap.org/search?countrycodes=dz&format=json&limit=5&q=' + encodeURIComponent(q);
        var r = await fetch(url, { headers: { 'Accept-Language': 'fr' } });
        if (!r.ok) return;
        var arr = await r.json();
        S.remoteResults = (Array.isArray(arr) ? arr : []).map(function (it) {
          var shortName = String(it.display_name || '').split(',').slice(0, 2).join(', ').trim();
          return { name: shortName || q, lat: parseFloat(it.lat), lng: parseFloat(it.lon), kind: 'osm' };
        }).filter(function (x) { return Number.isFinite(x.lat) && Number.isFinite(x.lng); });
        renderPlaceSuggestions(q, listId, mode);
      } catch (_) {}
    }, 380);
  }

  // ── TSP SHORTEST-ORDER ROUTE OPTIMIZER (Nearest-Neighbor + 2-Opt) ──
  function routeAirDistance(origin, stops, roundTrip) {
    if (!stops.length) return 0;
    var tot = 0;
    var cur = origin;
    for (var i = 0; i < stops.length; i++) {
      if (cur && Number.isFinite(cur.lat) && cur.lat !== 0) {
        tot += haversineKm(cur.lat, cur.lng, stops[i].lat, stops[i].lng);
      }
      cur = stops[i];
    }
    if (roundTrip && origin && cur && origin.lat !== 0) {
      tot += haversineKm(cur.lat, cur.lng, origin.lat, origin.lng);
    }
    return tot;
  }

  function optimizeStopOrder(origin, stops, roundTrip) {
    if (!Array.isArray(stops) || stops.length < 2) return { ordered: (stops || []).slice(), savedKm: 0 };
    var startPt = (origin && origin.lat) ? origin : stops[0];
    var beforeKm = routeAirDistance(startPt, stops, roundTrip) * 1.24;

    // Nearest-neighbor seed
    var pool = stops.slice();
    var ordered = [];
    var cur = startPt;
    while (pool.length) {
      var bestIdx = 0, bestD = Infinity;
      for (var i = 0; i < pool.length; i++) {
        var d = haversineKm(cur.lat, cur.lng, pool[i].lat, pool[i].lng);
        if (d < bestD) { bestD = d; bestIdx = i; }
      }
      var next = pool.splice(bestIdx, 1)[0];
      ordered.push(next);
      cur = next;
    }

    // 2-opt local improvement
    var improved = true, guard = 0;
    while (improved && guard < 40) {
      improved = false; guard++;
      var baseD = routeAirDistance(startPt, ordered, roundTrip);
      for (var a = 0; a < ordered.length - 1; a++) {
        for (var b = a + 1; b < ordered.length; b++) {
          var cand = ordered.slice(0, a).concat(ordered.slice(a, b + 1).reverse(), ordered.slice(b + 1));
          var candD = routeAirDistance(startPt, cand, roundTrip);
          if (candD + 0.2 < baseD) {
            ordered = cand;
            baseD = candD;
            improved = true;
          }
        }
      }
    }

    var afterKm = routeAirDistance(startPt, ordered, roundTrip) * 1.24;
    return { ordered: ordered, savedKm: Math.max(0, Math.round(beforeKm - afterKm)) };
  }

  // ── REAL OSRM MULTI-LEG ROAD ROUTER + TANK SIMULATOR ──
  async function fetchOsrmMultiLeg(waypoints) {
    if (!waypoints || waypoints.length < 2) return null;
    try {
      var coordStr = waypoints.map(function (w) { return w.lng.toFixed(5) + ',' + w.lat.toFixed(5); }).join(';');
      var url = 'https://router.project-osrm.org/route/v1/driving/' + coordStr + '?overview=simplified&geometries=geojson&steps=false';
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tId = ctrl ? setTimeout(function () { ctrl.abort(); }, 7000) : null;
      var r = await fetch(url, ctrl ? { signal: ctrl.signal } : {});
      if (tId) clearTimeout(tId);
      if (!r.ok) return null;
      var j = await r.json();
      if (!j || j.code !== 'Ok' || !j.routes || !j.routes[0]) return null;
      var rt = j.routes[0];
      return {
        source: 'osrm',
        totalKm: Math.round((rt.distance || 0) / 100) / 10,
        totalMin: Math.round((rt.duration || 0) / 60),
        legs: (rt.legs || []).map(function (lg) {
          return { km: Math.round((lg.distance || 0) / 100) / 10, min: Math.round((lg.duration || 0) / 60) };
        }),
        coords: (rt.geometry && rt.geometry.coordinates) || []
      };
    } catch (_) {
      return null;
    }
  }

  function simulateTruckFuelLegs(truck, waypoints, legMetrics, priceL, marginOverride) {
    var margin = marginOverride != null ? Number(marginOverride) : truck.margin;
    var tank = truck.liters;
    var totKm = 0, totMin = 0, totNeed = 0;
    var legsOut = [];
    var firstAlertStop = null;

    for (var i = 0; i < waypoints.length - 1; i++) {
      var fromW = waypoints[i], toW = waypoints[i + 1];
      var m = legMetrics && legMetrics[i];
      var km = m ? m.km : Math.round(haversineKm(fromW.lat, fromW.lng, toW.lat, toW.lng) * 1.24 * 10) / 10;
      var min = m ? m.min : Math.round((km / 65) * 60);
      var burnL = Math.round((km / 100) * truck.conso * 10) / 10;
      var arrivalL = Math.round((tank - burnL) * 10) / 10;
      var lowHere = arrivalL < margin;
      var emptyHere = arrivalL < 0;
      if ((lowHere || emptyHere) && !firstAlertStop) {
        firstAlertStop = { beforeStop: toW.name, fromStop: fromW.name, arrivalL: Math.round(arrivalL) };
      }
      legsOut.push({
        idx: i + 1,
        from: fromW.name,
        to: toW.name,
        km: Math.round(km),
        min: min,
        burnL: Math.round(burnL),
        tankStart: Math.round(tank),
        tankEnd: Math.round(arrivalL),
        status: emptyHere ? 'empty' : (lowHere ? 'low' : 'ok')
      });
      tank = arrivalL;
      totKm += km;
      totMin += min;
      totNeed += burnL;
    }

    var totalKmR = Math.round(totKm);
    var totalNeedR = Math.round(totNeed);
    var delta = truck.liters - totalNeedR;
    var toAddL = Math.max(0, Math.ceil((totalNeedR + margin) - truck.liters));
    var costDa = Math.round(totalNeedR * priceL);
    var addCostDa = Math.round(toAddL * priceL);
    var verdict = delta >= margin ? 'OK' : (delta >= 0 ? 'MARGE FAIBLE' : 'PLEIN REQUIS');

    return {
      truckId: truck.id,
      truckName: truck.name,
      driver: truck.driver,
      conso: truck.conso,
      cap: truck.cap,
      margin: margin,
      currentL: truck.liters,
      currentPct: truck.pct,
      originName: waypoints[0].name,
      totalKm: totalKmR,
      totalMin: Math.round(totMin),
      totalNeedL: totalNeedR,
      endTankL: Math.round(tank),
      toAddL: toAddL,
      costDa: costDa,
      addCostDa: addCostDa,
      verdict: verdict,
      firstAlertStop: firstAlertStop,
      legs: legsOut
    };
  }

  function fmtDur(min) {
    var m = Math.max(0, Math.round(min || 0));
    var h = Math.floor(m / 60), rm = m % 60;
    return h ? (h + 'h ' + String(rm).padStart(2, '0') + 'm') : (rm + ' min');
  }

  // ── STYLES (Modern Glassmorphic, Dark + Light Theme Compatible) ──
  function injectCss() {
    if ($('fcCss')) return;
    var st = document.createElement('style');
    st.id = 'fcCss';
    st.textContent = [
      '.fc-wrap{display:flex;flex-direction:column;gap:16px;padding:4px 2px 28px}',
      '.fc-hero{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding:18px 22px;border-radius:18px;background:linear-gradient(135deg,rgba(14,165,233,.14),rgba(16,185,129,.1) 55%,rgba(245,158,11,.12));border:1px solid var(--border,rgba(255,255,255,.12))}',
      '.fc-tabs{display:inline-flex;gap:6px;padding:4px;border-radius:12px;background:var(--bg-elevated,rgba(15,23,42,.5));border:1px solid var(--border,rgba(255,255,255,.1))}',
      '.fc-tab{padding:8px 15px;border-radius:9px;border:none;background:transparent;color:var(--text-secondary,#94a3b8);font-weight:800;font-size:12.5px;cursor:pointer;display:inline-flex;align-items:center;gap:7px;transition:.16s}',
      '.fc-tab.on{background:linear-gradient(135deg,#0284c7,#0d9488);color:#fff;box-shadow:0 4px 14px rgba(2,132,199,.35)}',
      '.fc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:12px}',
      '.fc-kpi{padding:15px 16px;border-radius:15px;background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1));position:relative;overflow:hidden;transition:.16s}',
      '.fc-kpi.click{cursor:pointer}.fc-kpi.click:hover{transform:translateY(-2px);border-color:#38bdf8}',
      '.fc-kpi-lbl{font-size:11px;font-weight:700;color:var(--text-muted,#94a3b8);text-transform:uppercase;letter-spacing:.4px}',
      '.fc-kpi-val{font-size:22px;font-weight:900;color:var(--text-primary,#f8fafc);margin-top:4px;line-height:1.15}',
      '.fc-kpi-sub{font-size:11px;color:var(--text-muted,#94a3b8);margin-top:5px}',
      '.fc-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 14px;border-radius:14px;background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1))}',
      '.fc-pills{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.fc-pill{padding:6px 12px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.12));background:var(--bg-elevated,rgba(255,255,255,.04));color:var(--text-secondary,#cbd5e1);font-size:11.5px;font-weight:800;cursor:pointer;transition:.14s}',
      '.fc-pill:hover,.fc-pill.on{border-color:#38bdf8;background:rgba(14,165,233,.18);color:var(--text-primary,#fff)}',
      '.fc-pill.crit.on{border-color:#ef4444;background:rgba(239,68,68,.2);color:#ef4444}',
      '.fc-pill.warn.on{border-color:#f59e0b;background:rgba(245,158,11,.2);color:#f59e0b}',
      '.fc-pill.ok.on{border-color:#10b981;background:rgba(16,185,129,.2);color:#10b981}',
      '.fc-inp{padding:8px 12px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg-elevated,#0b1220);color:var(--text-primary,#f8fafc);font-size:12.5px;outline:none;font-family:inherit}',
      '.fc-inp:focus{border-color:#38bdf8}',
      '.fc-btn{padding:7px 12px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg-elevated,rgba(255,255,255,.05));color:var(--text-primary,#f1f5f9);font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:.14s}',
      '.fc-btn:hover{border-color:#38bdf8;transform:translateY(-1px)}',
      '.fc-btn.pri{background:linear-gradient(135deg,#0284c7,#4f46e5);border:none;color:#fff}',
      '.fc-btn.ok{background:linear-gradient(135deg,#059669,#10b981);border:none;color:#fff}',
      '.fc-btn.ai{background:linear-gradient(135deg,#7c3aed,#ec4899);border:none;color:#fff}',
      '.fc-btn.warn{background:linear-gradient(135deg,#d97706,#f59e0b);border:none;color:#fff}',
      '.fc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}',
      '.fc-card{background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;padding:15px;display:flex;flex-direction:column;gap:11px;transition:.16s;position:relative}',
      '.fc-card:hover{transform:translateY(-2px);border-color:rgba(56,189,248,.45);box-shadow:0 12px 28px rgba(0,0,0,.22)}',
      '.fc-card.sel{border-color:#38bdf8;box-shadow:0 0 0 2px rgba(56,189,248,.3)}',
      '.fc-card.crit{border-left:4px solid #ef4444}',
      '.fc-card.warn{border-left:4px solid #f59e0b}',
      '.fc-card.ok{border-left:4px solid #10b981}',
      '.fc-tank{height:12px;border-radius:999px;background:var(--bg-elevated,rgba(148,163,184,.16));overflow:hidden;position:relative}',
      '.fc-tank-fill{height:100%;border-radius:999px;transition:width .5s ease}',
      '.fc-meta-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}',
      '.fc-meta-box{padding:6px 8px;border-radius:9px;background:var(--bg-elevated,rgba(255,255,255,.04));border:1px solid var(--border-light,rgba(255,255,255,.06));text-align:center}',
      '.fc-batch{position:sticky;bottom:14px;z-index:25;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;border-radius:15px;background:rgba(15,23,42,.95);backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,.5);color:#f8fafc;box-shadow:0 16px 40px rgba(0,0,0,.5)}',
      '.fc-tbl-wrap{overflow-x:auto;border-radius:14px;border:1px solid var(--border,rgba(255,255,255,.1));background:var(--bg-surface,#111827)}',
      '.fc-tbl{width:100%;border-collapse:collapse;font-size:12px}',
      '.fc-tbl th{padding:10px 12px;text-align:left;background:var(--bg-elevated,rgba(255,255,255,.05));color:var(--text-muted,#94a3b8);font-size:11px;text-transform:uppercase;white-space:nowrap}',
      '.fc-tbl td{padding:9px 12px;border-top:1px solid var(--border-light,rgba(255,255,255,.06));white-space:nowrap;color:var(--text-primary,#f8fafc)}',
      /* Planner Layout */
      '.fc-plan-grid{display:grid;grid-template-columns:minmax(310px,420px) 1fr;gap:16px;align-items:start}',
      '@media(max-width:960px){.fc-plan-grid{grid-template-columns:1fr}}',
      '.fc-panel{background:var(--bg-surface,#111827);border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px}',
      '.fc-stop-list{display:flex;flex-direction:column;gap:8px}',
      '.fc-stop-item{display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:11px;background:var(--bg-elevated,rgba(255,255,255,.04));border:1px solid var(--border-light,rgba(255,255,255,.08))}',
      '.fc-stop-num{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#0284c7,#6366f1);color:#fff;font-size:11px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}',
      '.fc-ac-wrap{position:relative}',
      '.fc-ac-list{position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:40;max-height:220px;overflow-y:auto;background:var(--bg-surface,#0f172a);border:1px solid #38bdf8;border-radius:11px;box-shadow:0 14px 32px rgba(0,0,0,.45);display:none;flex-direction:column;padding:4px}',
      '.fc-ac-item{padding:7px 10px;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:var(--text-primary,#f8fafc)}',
      '.fc-ac-item:hover{background:rgba(56,189,248,.16)}',
      '.fc-trk-chips{display:flex;flex-wrap:wrap;gap:6px;max-height:145px;overflow-y:auto;padding:6px;border-radius:11px;background:var(--bg-elevated,rgba(255,255,255,.03));border:1px solid var(--border-light,rgba(255,255,255,.07))}',
      '.fc-tchip{padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg-surface,#111827);color:var(--text-secondary,#cbd5e1)}',
      '.fc-tchip.on{background:linear-gradient(135deg,#0284c7,#4f46e5);border-color:transparent;color:#fff}',
      '.fc-leg-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:10px;background:var(--bg-elevated,rgba(255,255,255,.04));font-size:11.5px;border-left:3px solid #38bdf8}',
      '.fc-leg-row.low{border-left-color:#f59e0b;background:rgba(245,158,11,.09)}',
      '.fc-leg-row.empty{border-left-color:#ef4444;background:rgba(239,68,68,.12)}',
      '.fc-ov{position:fixed;inset:0;z-index:100120;background:rgba(15,23,42,.74);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.fc-dlg{background:var(--bg-surface,#131c2e);color:var(--text-primary,#f8fafc);border:1px solid var(--border,rgba(255,255,255,.16));border-radius:18px;width:100%;max-width:460px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.55)}'
    ].join('\n');
    document.head.appendChild(st);
  }

  // ── RENDER ENGINE ──
  function render() {
    var root = $('fuelSectionContainer');
    if (!root) return;
    var activeEl = document.activeElement;
    var focusId = (activeEl && root.contains(activeEl) && activeEl.id) ? activeEl.id : '';
    var caretPos = (focusId && typeof activeEl.selectionStart === 'number') ? activeEl.selectionStart : null;
    injectCss();
    if (!S.pricePerLiter) S.pricePerLiter = getDefaultPrice();

    var all = getAllTrucks();
    var totL = 0, totCap = 0, critN = 0, lowN = 0, cutN = 0, sumRange = 0, refillNeededL = 0;
    all.forEach(function (t) {
      totL += t.liters;
      totCap += t.cap;
      sumRange += t.rangeKm;
      if (t.isCritical) { critN++; refillNeededL += t.toFull; }
      else if (t.isLow) { lowN++; refillNeededL += t.toFull; }
      if (t.isGpsCut) cutN++;
    });
    var avgPct = totCap > 0 ? Math.round((totL / totCap) * 100) : 0;
    var avgRange = all.length ? Math.round(sumRange / all.length) : 0;
    var priceL = getDefaultPrice();
    var reserveValueDa = Math.round(totL * priceL);
    var refillCostDa = Math.round(refillNeededL * priceL);

    var html = '<div class="fc-wrap">' +
      /* HERO HEADER */
      '<div class="fc-hero">' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:10px">' +
            '<span style="width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#f59e0b,#ea580c);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 6px 18px rgba(245,158,11,.35)"><i class="fa-solid fa-gas-pump"></i></span>' +
            '<div><h2 style="margin:0;font-size:20px;font-weight:900;color:var(--text-primary)">Espace Carburants Pro</h2>' +
            '<div style="font-size:12px;color:var(--text-muted)">Supervision temps réel · Planificateur Multi-Destinations OSRM · ' + all.length + ' camions actifs</div></div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<div class="fc-tabs">' +
            '<button type="button" class="fc-tab' + (S.subTab === 'live' ? ' on' : '') + '" onclick="FuelCenter.setSubTab(\'live\')"><i class="fa-solid fa-gauge-high"></i> Flotte Live (' + all.length + ')</button>' +
            '<button type="button" class="fc-tab' + (S.subTab === 'planner' ? ' on' : '') + '" onclick="FuelCenter.setSubTab(\'planner\')"><i class="fa-solid fa-route"></i> Multi-Destinations' + (S.stops.length ? ' (' + S.stops.length + ')' : '') + '</button>' +
          '</div>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.exportFleetExcel()"><i class="fa-solid fa-file-excel"></i> Excel</button>' +
          '<button type="button" class="fc-btn ai" onclick="FuelCenter.askAiFuelAudit()"><i class="fa-solid fa-wand-magic-sparkles"></i> Audit IA</button>' +
        '</div>' +
      '</div>' +

      /* KPI STRIP */
      '<div class="fc-kpis">' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-lbl">Réserve Totale Flotte</div>' +
          '<div class="fc-kpi-val" style="color:#38bdf8">' + totL.toLocaleString('fr-FR') + ' <span style="font-size:13px">L</span></div>' +
          '<div class="fc-tank" style="height:6px;margin-top:6px"><div class="fc-tank-fill" style="width:' + avgPct + '%;background:linear-gradient(90deg,#0284c7,#38bdf8)"></div></div>' +
          '<div class="fc-kpi-sub">' + avgPct + '% sur ' + totCap.toLocaleString('fr-FR') + ' L · ~' + reserveValueDa.toLocaleString('fr-FR') + ' DA</div>' +
        '</div>' +
        '<div class="fc-kpi click" onclick="FuelCenter.quickFilter(\'critical\')">' +
          '<div class="fc-kpi-lbl">🔴 Critique (&le;15%)</div>' +
          '<div class="fc-kpi-val" style="color:#ef4444">' + critN + '</div>' +
          '<div class="fc-kpi-sub">Plein urgent requis</div>' +
        '</div>' +
        '<div class="fc-kpi click" onclick="FuelCenter.quickFilter(\'warning\')">' +
          '<div class="fc-kpi-lbl">🟠 Niveau Bas (16-30%)</div>' +
          '<div class="fc-kpi-val" style="color:#f59e0b">' + lowN + '</div>' +
          '<div class="fc-kpi-sub">À planifier prochainement</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-lbl">Autonomie Moyenne</div>' +
          '<div class="fc-kpi-val" style="color:#10b981">~' + avgRange.toLocaleString('fr-FR') + ' <span style="font-size:13px">km</span></div>' +
          '<div class="fc-kpi-sub">' + (cutN ? ('📡 ' + cutN + ' hors-GPS') : '🟢 Signal GPS nominal') + '</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-lbl">Appoint Urgents (100%)</div>' +
          '<div class="fc-kpi-val" style="color:#a855f7">+' + refillNeededL.toLocaleString('fr-FR') + ' <span style="font-size:13px">L</span></div>' +
          '<div class="fc-kpi-sub">Est. ' + refillCostDa.toLocaleString('fr-FR') + ' DA (' + priceL + ' DA/L)</div>' +
        '</div>' +
      '</div>' +

      (S.subTab === 'live' ? renderLiveTab(all) : renderPlannerTab(all)) +
    '</div>';

    root.innerHTML = html;
    if (focusId) {
      var refoc = $(focusId);
      if (refoc) {
        refoc.focus();
        if (caretPos != null && typeof refoc.setSelectionRange === 'function') {
          try { refoc.setSelectionRange(caretPos, caretPos); } catch (_) {}
        }
      }
    }
  }

  function filterAndSortTrucks(all) {
    var list = all.slice();
    if (S.filter === 'critical') list = list.filter(function (t) { return t.isCritical; });
    else if (S.filter === 'warning') list = list.filter(function (t) { return t.isLow; });
    else if (S.filter === 'normal') list = list.filter(function (t) { return !t.isCritical && !t.isLow && !t.isGpsCut; });
    else if (S.filter === 'gps_cut') list = list.filter(function (t) { return t.isGpsCut; });

    var q = norm(S.search);
    if (q) {
      list = list.filter(function (t) {
        return norm(t.name + ' ' + t.locLabel + ' ' + t.driver + ' ' + t.immat).indexOf(q) >= 0;
      });
    }

    list.sort(function (a, b) {
      if (S.sortBy === 'pct_desc') return b.pct - a.pct;
      if (S.sortBy === 'range_asc') return a.rangeKm - b.rangeKm;
      if (S.sortBy === 'liters_asc') return a.liters - b.liters;
      if (S.sortBy === 'name_asc') return a.name.localeCompare(b.name, 'fr');
      return a.pct - b.pct;
    });
    return list;
  }

  function renderLiveTab(all) {
    var list = filterAndSortTrucks(all);
    var priceL = getDefaultPrice();
    var critN = all.filter(function (t) { return t.isCritical; }).length;
    var lowN = all.filter(function (t) { return t.isLow; }).length;
    var okN = all.filter(function (t) { return !t.isCritical && !t.isLow && !t.isGpsCut; }).length;
    var cutN = all.filter(function (t) { return t.isGpsCut; }).length;

    var bar = '<div class="fc-bar">' +
      '<div class="fc-pills">' +
        '<button type="button" class="fc-pill' + (S.filter === 'all' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'all\')">Tous (' + all.length + ')</button>' +
        '<button type="button" class="fc-pill crit' + (S.filter === 'critical' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'critical\')">🔴 Critique (' + critN + ')</button>' +
        '<button type="button" class="fc-pill warn' + (S.filter === 'warning' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'warning\')">🟠 Bas (' + lowN + ')</button>' +
        '<button type="button" class="fc-pill ok' + (S.filter === 'normal' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'normal\')">🟢 Normal (' + okN + ')</button>' +
        (cutN ? '<button type="button" class="fc-pill' + (S.filter === 'gps_cut' ? ' on' : '') + '" onclick="FuelCenter.setFilter(\'gps_cut\')">📡 Hors-GPS (' + cutN + ')</button>' : '') +
      '</div>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
        '<input id="fcLiveSearch" type="text" class="fc-inp" style="width:210px" placeholder="🔍 Camion, wilaya, chauffeur…" value="' + esc(S.search) + '" oninput="FuelCenter.setSearch(this.value)">' +
        '<select class="fc-inp" onchange="FuelCenter.setSort(this.value)">' +
          '<option value="pct_asc"' + (S.sortBy === 'pct_asc' ? ' selected' : '') + '>Tri : Plus bas % ↑</option>' +
          '<option value="pct_desc"' + (S.sortBy === 'pct_desc' ? ' selected' : '') + '>Tri : Plus plein % ↓</option>' +
          '<option value="range_asc"' + (S.sortBy === 'range_asc' ? ' selected' : '') + '>Tri : Autonomie ↑</option>' +
          '<option value="liters_asc"' + (S.sortBy === 'liters_asc' ? ' selected' : '') + '>Tri : Litres ↑</option>' +
          '<option value="name_asc"' + (S.sortBy === 'name_asc' ? ' selected' : '') + '>Tri : Nom A→Z</option>' +
        '</select>' +
        '<button type="button" class="fc-btn" title="Basculer Cartes / Tableau" onclick="FuelCenter.toggleViewMode()"><i class="fa-solid ' + (S.viewMode === 'cards' ? 'fa-table-list' : 'fa-grip') + '"></i> ' + (S.viewMode === 'cards' ? 'Tableau' : 'Cartes') + '</button>' +
      '</div>' +
    '</div>';

    var body = '';
    if (!list.length) {
      body = '<div style="text-align:center;padding:42px 16px;color:var(--text-muted);background:var(--bg-surface);border-radius:16px;border:1px dashed var(--border)">Aucun camion ne correspond à ce filtre.</div>';
    } else if (S.viewMode === 'cards') {
      body = '<div class="fc-grid">' + list.map(function (t) {
        var cls = t.isCritical ? 'crit' : (t.isLow ? 'warn' : 'ok');
        var col = t.isCritical ? '#ef4444' : (t.isLow ? '#f59e0b' : '#10b981');
        var grad = t.isCritical ? 'linear-gradient(90deg,#dc2626,#f87171)' : (t.isLow ? 'linear-gradient(90deg,#d97706,#fbbf24)' : 'linear-gradient(90deg,#059669,#34d399)');
        var sel = S.selectedIds.has(t.id);
        var stBadge = t.isGpsCut
          ? '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.16);color:#94a3b8;font-weight:800">📡 Hors-GPS</span>'
          : (t.speed >= 1
            ? '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,.16);color:#10b981;font-weight:800">🟢 ' + t.speed + ' km/h</span>'
            : '<span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.14);color:var(--text-muted);font-weight:800">🅿️ Arrêt</span>');

        return '<div class="fc-card ' + cls + (sel ? ' sel' : '') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
            '<div style="display:flex;align-items:flex-start;gap:9px;min-width:0">' +
              '<input type="checkbox" ' + (sel ? 'checked' : '') + ' onchange="FuelCenter.toggleSelect(\'' + esc(t.id) + '\',this.checked)" style="width:16px;height:16px;accent-color:#38bdf8;margin-top:3px;cursor:pointer">' +
              '<div style="min-width:0">' +
                '<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap"><strong style="font-size:15px;color:var(--text-primary)">' + esc(t.name) + '</strong>' + stBadge + '</div>' +
                '<div style="font-size:11px;color:var(--text-muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
                  (t.driver ? ('👤 ' + esc(t.driver)) : '') + (t.driver && t.immat ? ' · ' : '') + (t.immat ? esc(t.immat) : (!t.driver ? 'Compteur ' + t.odometer.toLocaleString('fr-FR') + ' km' : '')) +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div style="text-align:right;flex-shrink:0">' +
              '<div style="font-size:21px;font-weight:900;color:' + col + ';line-height:1">' + t.liters + ' <span style="font-size:12px">L</span></div>' +
              '<div style="font-size:11px;font-weight:800;color:var(--text-muted);margin-top:2px">' + t.pct + '%</div>' +
            '</div>' +
          '</div>' +
          '<div class="fc-tank"><div class="fc-tank-fill" style="width:' + t.pct + '%;background:' + grad + '"></div></div>' +
          '<div class="fc-meta-grid">' +
            '<div class="fc-meta-box"><div style="font-size:9.5px;color:var(--text-muted)">AUTONOMIE</div><div style="font-size:12.5px;font-weight:900;color:var(--text-primary)">~' + t.rangeKm + ' km</div></div>' +
            '<div class="fc-meta-box"><div style="font-size:9.5px;color:var(--text-muted)">CONSO / CAP</div><div style="font-size:12px;font-weight:800;color:var(--text-primary)">' + t.conso + 'L · ' + t.cap + 'L</div></div>' +
            '<div class="fc-meta-box"><div style="font-size:9.5px;color:var(--text-muted)">POUR 100%</div><div style="font-size:12px;font-weight:800;color:#38bdf8">+' + t.toFull + ' L</div></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text-muted);padding-top:6px;border-top:1px solid var(--border-light,rgba(255,255,255,.07))">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><i class="fa-solid fa-location-dot" style="color:' + col + '"></i> ' + esc(t.locLabel) + '</span>' +
            '<span style="font-size:10.5px;white-space:nowrap">' + Math.round(t.toFull * priceL).toLocaleString('fr-FR') + ' DA</span>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1.4fr .8fr .8fr;gap:6px">' +
            '<button type="button" class="fc-btn pri" style="justify-content:center" onclick="FuelCenter.openPlannerFor([\'' + esc(t.id) + '\'])"><i class="fa-solid fa-route"></i> Trajet</button>' +
            '<button type="button" class="fc-btn" style="justify-content:center" onclick="FuelCenter.isolateOnMap([\'' + esc(t.name).replace(/'/g, '\\\'') + '\'])"><i class="fa-solid fa-crosshairs"></i> Carte</button>' +
            '<button type="button" class="fc-btn ok" style="justify-content:center" onclick="FuelCenter.openManualRefuelModal(\'' + esc(t.id) + '\')"><i class="fa-solid fa-plus"></i> Plein</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    } else {
      body = '<div class="fc-tbl-wrap"><table class="fc-tbl"><thead><tr>' +
        '<th><input type="checkbox" onchange="FuelCenter.toggleSelectAllVisible(this.checked)"></th>' +
        '<th>Camion</th><th>Niveau</th><th>Litres / Cap</th><th>Autonomie</th><th>Conso</th><th>Pour 100%</th><th>Localisation</th><th>Actions</th>' +
      '</tr></thead><tbody>' + list.map(function (t) {
        var col = t.isCritical ? '#ef4444' : (t.isLow ? '#f59e0b' : '#10b981');
        return '<tr>' +
          '<td><input type="checkbox" ' + (S.selectedIds.has(t.id) ? 'checked' : '') + ' onchange="FuelCenter.toggleSelect(\'' + esc(t.id) + '\',this.checked)"></td>' +
          '<td><b>' + esc(t.name) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(t.driver || t.immat) + '</div></td>' +
          '<td><div style="display:flex;align-items:center;gap:8px;min-width:110px"><div class="fc-tank" style="flex:1;height:8px"><div class="fc-tank-fill" style="width:' + t.pct + '%;background:' + col + '"></div></div><b style="color:' + col + '">' + t.pct + '%</b></div></td>' +
          '<td><b>' + t.liters + ' L</b> <span style="color:var(--text-muted)">/ ' + t.cap + ' L</span></td>' +
          '<td>~' + t.rangeKm + ' km</td>' +
          '<td>' + t.conso + ' L/100</td>' +
          '<td style="color:#38bdf8;font-weight:700">+' + t.toFull + ' L</td>' +
          '<td>' + esc(t.locLabel) + '</td>' +
          '<td><div style="display:flex;gap:5px">' +
            '<button type="button" class="fc-btn pri" style="padding:4px 8px;font-size:11px" onclick="FuelCenter.openPlannerFor([\'' + esc(t.id) + '\'])"><i class="fa-solid fa-route"></i></button>' +
            '<button type="button" class="fc-btn" style="padding:4px 8px;font-size:11px" onclick="FuelCenter.isolateOnMap([\'' + esc(t.name).replace(/'/g, '\\\'') + '\'])"><i class="fa-solid fa-crosshairs"></i></button>' +
            '<button type="button" class="fc-btn ok" style="padding:4px 8px;font-size:11px" onclick="FuelCenter.openManualRefuelModal(\'' + esc(t.id) + '\')"><i class="fa-solid fa-plus"></i></button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>';
    }

    var batchBar = S.selectedIds.size ? (
      '<div class="fc-batch">' +
        '<div><b>' + S.selectedIds.size + ' camion(s) sélectionné(s)</b></div>' +
        '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
          '<button type="button" class="fc-btn pri" onclick="FuelCenter.openPlannerForSelected()"><i class="fa-solid fa-route"></i> Planifier Multi-Destinations</button>' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.isolateSelectedOnMap()"><i class="fa-solid fa-crosshairs"></i> Isoler sur Carte</button>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.exportFleetExcel(true)"><i class="fa-solid fa-file-excel"></i> Excel Sélection</button>' +
          '<button type="button" class="fc-btn" style="color:#f87171" onclick="FuelCenter.clearSelection()">✕ Effacer</button>' +
        '</div>' +
      '</div>'
    ) : '';

    return bar + body + batchBar;
  }

  function renderPlannerTab(all) {
    var tq = norm(S.plannerTruckSearch);
    var filteredTrucks = all.filter(function (t) { return !tq || norm(t.name + ' ' + t.locLabel).indexOf(tq) >= 0; });
    var quickHubs = ['Biskra', 'Batna', 'Sétif', 'Constantine', 'Alger', 'Oran', 'Ouargla', 'Hassi Messaoud'];
    var customSites = getCatalogPlaces().filter(function (p) { return p.kind !== 'wilaya'; }).slice(0, 5);

    var leftCol =
      '<div class="fc-panel">' +
        /* STEP 1: TRUCKS */
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<b style="font-size:13.5px"><span style="color:#38bdf8">1.</span> Camion(s) (' + S.plannerTruckIds.size + ')</b>' +
          '<div style="display:flex;gap:4px">' +
            '<button type="button" class="fc-btn" style="padding:3px 7px;font-size:10.5px" onclick="FuelCenter.plannerSelectPreset(\'critical\')">🔴 Critiques</button>' +
            '<button type="button" class="fc-btn" style="padding:3px 7px;font-size:10.5px" onclick="FuelCenter.plannerSelectPreset(\'moving\')">🟢 Route</button>' +
            '<button type="button" class="fc-btn" style="padding:3px 7px;font-size:10.5px;color:#f87171" onclick="FuelCenter.plannerSelectPreset(\'none\')">✕</button>' +
          '</div>' +
        '</div>' +
        '<input id="fcPlanTruckSearch" type="text" class="fc-inp" placeholder="🔍 Filtrer camions (ex: T001)…" value="' + esc(S.plannerTruckSearch) + '" oninput="FuelCenter.setPlannerTruckSearch(this.value)">' +
        '<div class="fc-trk-chips">' +
          filteredTrucks.map(function (t) {
            var on = S.plannerTruckIds.has(t.id);
            return '<button type="button" class="fc-tchip' + (on ? ' on' : '') + '" onclick="FuelCenter.togglePlannerTruck(\'' + esc(t.id) + '\')">' + esc(t.name) + ' · ' + t.liters + 'L</button>';
          }).join('') +
        '</div>' +

        /* STEP 2: ORIGIN */
        '<div style="border-top:1px solid var(--border-light,rgba(255,255,255,.08));padding-top:10px">' +
          '<b style="font-size:13.5px"><span style="color:#10b981">2.</span> Point de Départ</b>' +
          '<div style="margin-top:6px;display:flex;align-items:center;gap:6px">' +
            (S.customOrigin
              ? '<span style="flex:1;padding:7px 10px;border-radius:9px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.4);font-size:12px;font-weight:700">📍 ' + esc(S.customOrigin.name) + '</span>' +
                '<button type="button" class="fc-btn" style="padding:6px 9px" onclick="FuelCenter.clearOrigin()">GPS Live</button>'
              : '<div class="fc-ac-wrap" style="flex:1">' +
                  '<input id="fcOriginInp" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="🛰️ Position GPS Live du camion (ou saisir ville départ…)" value="' + esc(S.originSearch) + '" oninput="FuelCenter.onPlaceInput(this.value,\'fcOriginAc\',\'origin\')" onfocus="FuelCenter.onPlaceInput(this.value,\'fcOriginAc\',\'origin\')">' +
                  '<div id="fcOriginAc" class="fc-ac-list"></div>' +
                '</div>') +
          '</div>' +
        '</div>' +

        /* STEP 3: ORDERED MULTI-STOPS */
        '<div style="border-top:1px solid var(--border-light,rgba(255,255,255,.08));padding-top:10px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
            '<b style="font-size:13.5px"><span style="color:#f59e0b">3.</span> Étapes &amp; Destinations (' + S.stops.length + ')</b>' +
            (S.stops.length >= 2 ? '<button type="button" class="fc-btn warn" style="padding:4px 9px;font-size:11px" onclick="FuelCenter.optimizeStops()"><i class="fa-solid fa-wand-sparkles"></i> Optimiser l\'ordre</button>' : '') +
          '</div>' +
          '<div class="fc-ac-wrap" style="margin-top:7px">' +
            '<input id="fcStopInp" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="➕ Ajouter une ville, wilaya, site client ou zone industrielle…" value="' + esc(S.stopSearch) + '" oninput="FuelCenter.onPlaceInput(this.value,\'fcStopAc\',\'stop\')" onfocus="FuelCenter.onPlaceInput(this.value,\'fcStopAc\',\'stop\')">' +
            '<div id="fcStopAc" class="fc-ac-list"></div>' +
          '</div>' +
          '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:7px">' +
            customSites.map(function (s) {
              return '<button type="button" class="fc-pill" style="padding:3px 8px;font-size:10px" onclick="FuelCenter.quickAddPlace(\'' + esc(s.name).replace(/'/g, '\\\'') + '\')">🏭 ' + esc(s.name) + '</button>';
            }).join('') +
            quickHubs.map(function (h) {
              return '<button type="button" class="fc-pill" style="padding:3px 8px;font-size:10px" onclick="FuelCenter.quickAddPlace(\'' + esc(h) + '\')">+ ' + esc(h) + '</button>';
            }).join('') +
          '</div>' +
          (S.lastOptSavedKm > 0 ? '<div style="margin-top:6px;padding:6px 10px;border-radius:9px;background:rgba(16,185,129,.14);color:#10b981;font-size:11px;font-weight:800">✨ Ordre optimisé : ~' + S.lastOptSavedKm + ' km économisés !</div>' : '') +
          '<div class="fc-stop-list" style="margin-top:8px">' +
            (S.stops.length
              ? S.stops.map(function (st, idx) {
                  return '<div class="fc-stop-item">' +
                    '<span class="fc-stop-num">' + (idx + 1) + '</span>' +
                    '<div style="flex:1;min-width:0"><div style="font-weight:800;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(st.name) + '</div>' +
                    '<div style="font-size:10px;color:var(--text-muted)">' + (st.kind === 'wilaya' ? 'Wilaya / Ville' : (st.kind === 'osm' ? 'Adresse GPS' : 'Site Douroub')) + ' · ' + st.lat.toFixed(3) + ', ' + st.lng.toFixed(3) + '</div></div>' +
                    '<button type="button" class="fc-btn" style="padding:3px 6px;font-size:10px" title="Monter" ' + (idx === 0 ? 'disabled' : '') + ' onclick="FuelCenter.moveStop(' + idx + ',-1)">↑</button>' +
                    '<button type="button" class="fc-btn" style="padding:3px 6px;font-size:10px" title="Descendre" ' + (idx === S.stops.length - 1 ? 'disabled' : '') + ' onclick="FuelCenter.moveStop(' + idx + ',1)">↓</button>' +
                    '<button type="button" class="fc-btn" style="padding:3px 6px;font-size:10px;color:#f87171" title="Supprimer" onclick="FuelCenter.removeStop(' + idx + ')">✕</button>' +
                  '</div>';
                }).join('')
              : '<div style="text-align:center;padding:16px;font-size:12px;color:var(--text-muted);border:1px dashed var(--border);border-radius:11px">Ajoutez 1 ou plusieurs étapes ci-dessus (ex: Biskra → Batna → Sétif).</div>') +
          '</div>' +
        '</div>' +

        /* STEP 4: OPTIONS & RUN */
        '<div style="border-top:1px solid var(--border-light,rgba(255,255,255,.08));padding-top:10px;display:flex;flex-direction:column;gap:9px">' +
          '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px;font-weight:700"><input type="checkbox" ' + (S.roundTrip ? 'checked' : '') + ' onchange="FuelCenter.setRoundTrip(this.checked)" style="width:16px;height:16px;accent-color:#10b981"> 🔄 Retour au point de départ (Boucle / Aller-Retour)</label>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
            '<div><label style="font-size:10.5px;color:var(--text-muted);display:block;margin-bottom:3px">Prix Gasoil (DA/L)</label><input type="number" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + S.pricePerLiter + '" onchange="FuelCenter.setPrice(this.value)"></div>' +
            '<div><label style="font-size:10.5px;color:var(--text-muted);display:block;margin-bottom:3px">Marge Sécu (L, vide=auto)</label><input type="number" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="Auto (config)" value="' + (S.marginOverride != null ? S.marginOverride : '') + '" onchange="FuelCenter.setMargin(this.value)"></div>' +
          '</div>' +
          '<button type="button" class="fc-btn ok" style="justify-content:center;padding:11px;font-size:13.5px" ' + (S.calculating ? 'disabled' : '') + ' onclick="FuelCenter.runMultiDestCalc()">' +
            (S.calculating ? '<i class="fa-solid fa-spinner fa-spin"></i> Calcul des routes OSRM en cours…' : '<i class="fa-solid fa-calculator"></i> Calculer Trajet Multi-Destinations &amp; Gasoil') +
          '</button>' +
        '</div>' +
      '</div>';

    var rightCol = renderPlannerResults();
    return '<div class="fc-plan-grid">' + leftCol + rightCol + '</div>';
  }

  function renderPlannerResults() {
    if (!S.calcResults) {
      return '<div class="fc-panel" style="min-height:360px;align-items:center;justify-content:center;text-align:center;color:var(--text-muted)">' +
        '<i class="fa-solid fa-route" style="font-size:44px;color:#38bdf8;opacity:.6"></i>' +
        '<div style="font-size:16px;font-weight:900;color:var(--text-primary)">Simulateur Multi-Destinations Intelligent</div>' +
        '<div style="max-width:440px;font-size:12.5px;line-height:1.6">Sélectionnez 1 ou plusieurs camions à gauche, ajoutez vos étapes dans l\'ordre (ou cliquez <b>Optimiser l\'ordre</b>), puis lancez le calcul pour obtenir les distances routières exactes OSRM, le niveau du réservoir à chaque étape et le tracé isolé sur la carte.</div>' +
      '</div>';
    }

    var res = S.calcResults;
    var rows = res.rows || [];
    var totKm = rows.reduce(function (s, r) { return s + r.totalKm; }, 0);
    var totNeed = rows.reduce(function (s, r) { return s + r.totalNeedL; }, 0);
    var totAdd = rows.reduce(function (s, r) { return s + r.toAddL; }, 0);
    var totCost = rows.reduce(function (s, r) { return s + r.costDa; }, 0);

    return '<div class="fc-panel">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
        '<div>' +
          '<h3 style="margin:0;font-size:16px;color:var(--text-primary)">📋 Résultats Mission (' + rows.length + ' camion' + (rows.length > 1 ? 's' : '') + ' · ' + res.stops.length + ' étape' + (res.stops.length > 1 ? 's' : '') + (res.roundTrip ? ' + Retour' : '') + ')</h3>' +
          '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">' + res.stops.map(function (s) { return s.name; }).join(' → ') + (res.roundTrip ? ' → Départ' : '') + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="fc-btn pri" onclick="FuelCenter.drawResultsOnMap()"><i class="fa-solid fa-map-location-dot"></i> Tracer sur Carte</button>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.exportMissionExcel()"><i class="fa-solid fa-file-excel"></i> Excel</button>' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.exportMissionPdf()"><i class="fa-solid fa-file-pdf" style="color:#ef4444"></i> PDF</button>' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.shareMissionWhatsApp()"><i class="fa-brands fa-whatsapp" style="color:#22c55e"></i> WhatsApp</button>' +
        '</div>' +
      '</div>' +

      '<div class="fc-kpis" style="grid-template-columns:repeat(auto-fit,minmax(135px,1fr))">' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">Distance Cumulée</div><div class="fc-kpi-val" style="font-size:18px;color:#38bdf8">' + totKm.toLocaleString('fr-FR') + ' km</div></div>' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">Gasoil Requis</div><div class="fc-kpi-val" style="font-size:18px">' + totNeed.toLocaleString('fr-FR') + ' L</div></div>' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">À Ravitailler</div><div class="fc-kpi-val" style="font-size:18px;color:' + (totAdd > 0 ? '#f59e0b' : '#10b981') + '">+' + totAdd.toLocaleString('fr-FR') + ' L</div></div>' +
        '<div class="fc-kpi" style="padding:11px 13px"><div class="fc-kpi-lbl">Coût Carburant</div><div class="fc-kpi-val" style="font-size:18px;color:#a855f7">' + totCost.toLocaleString('fr-FR') + ' DA</div></div>' +
      '</div>' +

      '<div style="display:flex;flex-direction:column;gap:12px">' +
        rows.map(function (r, idx) {
          var vCol = r.verdict === 'OK' ? '#10b981' : (r.verdict === 'MARGE FAIBLE' ? '#f59e0b' : '#ef4444');
          var lineCol = ROUTE_COLORS[idx % ROUTE_COLORS.length];
          return '<div style="padding:14px;border-radius:14px;background:var(--bg-elevated,rgba(255,255,255,.03));border:1px solid var(--border,rgba(255,255,255,.1));border-left:4px solid ' + lineCol + '">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:9px">' +
              '<div>' +
                '<strong style="font-size:15px">🚛 ' + esc(r.truckName) + '</strong> ' +
                '<span style="font-size:11px;color:var(--text-muted)">(' + r.conso + ' L/100km · Réservoir ' + r.currentL + ' L · ' + (r.routeSource === 'osrm' ? '🛣️ Route OSRM' : '📐 Est. Route') + ')</span>' +
              '</div>' +
              '<span style="padding:4px 10px;border-radius:999px;background:' + vCol + '22;color:' + vCol + ';border:1px solid ' + vCol + '66;font-size:11px;font-weight:900">' +
                (r.verdict === 'OK' ? '✅ AUTONOME' : (r.verdict === 'MARGE FAIBLE' ? '⚠️ MARGE FAIBLE (+' + r.toAddL + ' L)' : '🔴 PLEIN REQUIS (+' + r.toAddL + ' L)')) +
              '</span>' +
            '</div>' +
            '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin-bottom:10px">' +
              '<span>🛣️ <b>' + r.totalKm + ' km</b> (' + fmtDur(r.totalMin) + ')</span>' +
              '<span>⛽ Requis : <b style="color:#38bdf8">' + r.totalNeedL + ' L</b></span>' +
              '<span>🛢️ Arrivée : <b style="color:' + (r.endTankL < r.margin ? '#ef4444' : '#10b981') + '">' + r.endTankL + ' L</b></span>' +
              '<span>💰 Coût : <b>' + r.costDa.toLocaleString('fr-FR') + ' DA</b></span>' +
            '</div>' +
            (r.firstAlertStop ? '<div style="margin-bottom:8px;padding:6px 10px;border-radius:8px;background:rgba(245,158,11,.14);color:#f59e0b;font-size:11.5px;font-weight:700">⚠️ Ravitaillement recommandé avant <b>' + esc(r.firstAlertStop.beforeStop) + '</b> (prévoir +' + r.toAddL + ' L ≈ ' + r.addCostDa.toLocaleString('fr-FR') + ' DA).</div>' : '') +
            '<div style="display:flex;flex-direction:column;gap:5px">' +
              r.legs.map(function (lg) {
                return '<div class="fc-leg-row ' + lg.status + '">' +
                  '<span style="font-weight:900;color:#38bdf8">#' + lg.idx + '</span>' +
                  '<span style="flex:1;min-width:160px"><b>' + esc(lg.from) + '</b> → <b>' + esc(lg.to) + '</b></span>' +
                  '<span>' + lg.km + ' km · ' + fmtDur(lg.min) + '</span>' +
                  '<span style="color:#f59e0b">-' + lg.burnL + ' L</span>' +
                  '<span style="font-weight:800;color:' + (lg.status === 'empty' ? '#ef4444' : (lg.status === 'low' ? '#f59e0b' : '#10b981')) + '">Reste: ' + lg.tankEnd + ' L</span>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function renderPlaceSuggestions(query, listId, mode) {
    var box = $(listId);
    if (!box) return;
    var local = searchLocalPlaces(query);
    var combined = local.concat(S.remoteResults || []);
    var seen = new Set();
    combined = combined.filter(function (p) {
      var k = norm(p.name) + ':' + p.lat.toFixed(2);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 10);

    if (!combined.length) { box.style.display = 'none'; return; }
    box.style.display = 'flex';
    box.innerHTML = combined.map(function (p, i) {
      var badge = p.kind === 'wilaya' ? '📍 Wilaya' : (p.kind === 'osm' ? '🌍 Adresse GPS' : '🏭 Site');
      return '<div class="fc-ac-item" data-idx="' + i + '">' +
        '<span><b>' + esc(p.name) + '</b></span>' +
        '<span style="font-size:10px;color:var(--text-muted)">' + badge + '</span></div>';
    }).join('');
    box.querySelectorAll('.fc-ac-item').forEach(function (el) {
      el.onmousedown = function (e) {
        e.preventDefault();
        var item = combined[parseInt(el.getAttribute('data-idx'), 10)];
        if (!item) return;
        if (mode === 'origin') {
          S.customOrigin = item;
          S.originSearch = '';
        } else {
          S.stops.push({ id: 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: item.name, lat: item.lat, lng: item.lng, kind: item.kind });
          S.stopSearch = '';
          S.lastOptSavedKm = 0;
        }
        S.remoteResults = [];
        box.style.display = 'none';
        render();
      };
    });
  }

  // ── MULTI-DESTINATION EXECUTION ──
  async function runMultiDestCalc() {
    var all = getAllTrucks();
    var trucks = all.filter(function (t) { return S.plannerTruckIds.has(t.id); });
    if (!trucks.length) { toast('Sélectionnez au moins 1 camion.', 'warning'); return; }
    if (!S.stops.length) { toast('Ajoutez au moins 1 destination/étape.', 'warning'); return; }

    S.calculating = true;
    render();

    var rows = [];
    for (var i = 0; i < trucks.length; i++) {
      var t = trucks[i];
      var orig = S.customOrigin
        ? { name: S.customOrigin.name, lat: S.customOrigin.lat, lng: S.customOrigin.lng }
        : { name: t.locLabel + ' (GPS)', lat: t.lat, lng: t.lng };
      if (!orig.lat || !orig.lng) {
        toast('Position GPS absente pour ' + t.name + ' — choisissez un point de départ fixe.', 'warning');
        continue;
      }
      var waypoints = [orig].concat(S.stops.map(function (s) { return { name: s.name, lat: s.lat, lng: s.lng }; }));
      if (S.roundTrip) waypoints.push({ name: orig.name + ' (Retour)', lat: orig.lat, lng: orig.lng });

      var osrm = await fetchOsrmMultiLeg(waypoints);
      var sim = simulateTruckFuelLegs(t, waypoints, osrm ? osrm.legs : null, S.pricePerLiter, S.marginOverride);
      sim.routeSource = osrm ? 'osrm' : 'estimate';
      sim.coords = (osrm && osrm.coords && osrm.coords.length >= 2)
        ? osrm.coords
        : waypoints.map(function (w) { return [w.lng, w.lat]; });
      sim.waypoints = waypoints;
      rows.push(sim);
    }

    S.calculating = false;
    S.calcResults = {
      computedAt: Date.now(),
      stops: S.stops.slice(),
      roundTrip: S.roundTrip,
      pricePerLiter: S.pricePerLiter,
      rows: rows
    };
    render();
    toast('✅ Calcul Multi-Destinations terminé pour ' + rows.length + ' camion(s) !', 'success');
  }

  function drawResultsOnMap() {
    if (!S.calcResults || !S.calcResults.rows.length) return;
    if (typeof switchTab === 'function') switchTab('byWilaya');
    else if (window.ui && ui.switchTab) ui.switchTab('byWilaya');

    var payload = {
      truckNames: S.calcResults.rows.map(function (r) { return r.truckName; }),
      stops: S.calcResults.stops,
      routes: S.calcResults.rows.map(function (r, idx) {
        return { truckName: r.truckName, color: ROUTE_COLORS[idx % ROUTE_COLORS.length], coords: r.coords, totalKm: r.totalKm, totalNeedL: r.totalNeedL };
      })
    };
    var tries = 0;
    var go = function () {
      tries++;
      if (window.MapPlus && typeof window.MapPlus.drawMultiStopRoute === 'function' && window.AlgeriaMap && window.AlgeriaMap.map && (!window.AlgeriaMap.map.isStyleLoaded || window.AlgeriaMap.map.isStyleLoaded())) {
        window.MapPlus.drawMultiStopRoute(payload);
      } else if (tries < 25) {
        setTimeout(go, 320);
      }
    };
    setTimeout(go, 350);
  }

  // ── EXPORTS (EXCEL, PDF, WHATSAPP) ──
  async function saveWorkbook(wb, filename) {
    var buf = await wb.xlsx.writeBuffer();
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('📥 ' + filename + ' téléchargé !', 'success');
  }

  async function exportFleetExcel(onlySelected) {
    if (typeof ExcelJS === 'undefined') { toast('ExcelJS indisponible.', 'error'); return; }
    var all = getAllTrucks();
    var list = (onlySelected && S.selectedIds.size) ? all.filter(function (t) { return S.selectedIds.has(t.id); }) : filterAndSortTrucks(all);
    var priceL = getDefaultPrice();
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('État Carburants');
    ws.columns = [
      { header: 'Camion', key: 'name', width: 15 }, { header: 'Chauffeur', key: 'drv', width: 20 },
      { header: 'Immatriculation', key: 'imm', width: 18 }, { header: 'Carburant (L)', key: 'l', width: 15 },
      { header: 'Niveau (%)', key: 'p', width: 12 }, { header: 'Capacité (L)', key: 'cap', width: 14 },
      { header: 'Conso (L/100)', key: 'c', width: 14 }, { header: 'Autonomie (km)', key: 'r', width: 16 },
      { header: 'Pour 100% (L)', key: 'tf', width: 15 }, { header: 'Coût Plein (DA)', key: 'da', width: 16 },
      { header: 'Localisation', key: 'loc', width: 28 }, { header: 'Statut', key: 'st', width: 14 }
    ];
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
    list.forEach(function (t) {
      ws.addRow({
        name: t.name, drv: t.driver, imm: t.immat, l: t.liters, p: t.pct, cap: t.cap,
        c: t.conso, r: t.rangeKm, tf: t.toFull, da: Math.round(t.toFull * priceL),
        loc: t.locLabel, st: t.isCritical ? 'CRITIQUE' : (t.isLow ? 'BAS' : (t.isGpsCut ? 'HORS-GPS' : 'OK'))
      });
    });
    await saveWorkbook(wb, 'Espace_Carburants_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  }

  async function exportMissionExcel() {
    if (!S.calcResults || typeof ExcelJS === 'undefined') return;
    var wb = new ExcelJS.Workbook();
    var s1 = wb.addWorksheet('Synthèse Mission');
    s1.columns = [
      { header: 'Camion', key: 'n', width: 15 }, { header: 'Départ', key: 'o', width: 22 },
      { header: 'Distance (km)', key: 'km', width: 15 }, { header: 'Durée', key: 'dur', width: 13 },
      { header: 'Réservoir Actuel (L)', key: 'cur', width: 19 }, { header: 'Gasoil Requis (L)', key: 'need', width: 18 },
      { header: 'Reste Arrivée (L)', key: 'end', width: 17 }, { header: 'À Ajouter (L)', key: 'add', width: 15 },
      { header: 'Coût Est. (DA)', key: 'da', width: 16 }, { header: 'Verdict', key: 'v', width: 16 }
    ];
    s1.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    s1.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };
    S.calcResults.rows.forEach(function (r) {
      s1.addRow({ n: r.truckName, o: r.originName, km: r.totalKm, dur: fmtDur(r.totalMin), cur: r.currentL, need: r.totalNeedL, end: r.endTankL, add: r.toAddL, da: r.costDa, v: r.verdict });
    });

    var s2 = wb.addWorksheet('Détail par Étape');
    s2.columns = [
      { header: 'Camion', key: 'n', width: 14 }, { header: 'Étape #', key: 'i', width: 10 },
      { header: 'De', key: 'f', width: 24 }, { header: 'Vers', key: 't', width: 24 },
      { header: 'Distance (km)', key: 'km', width: 15 }, { header: 'Durée', key: 'd', width: 12 },
      { header: 'Conso Étape (L)', key: 'b', width: 16 }, { header: 'Réservoir Départ (L)', key: 'ts', width: 20 },
      { header: 'Réservoir Arrivée (L)', key: 'te', width: 20 }
    ];
    s2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    s2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
    S.calcResults.rows.forEach(function (r) {
      r.legs.forEach(function (lg) {
        s2.addRow({ n: r.truckName, i: lg.idx, f: lg.from, t: lg.to, km: lg.km, d: fmtDur(lg.min), b: lg.burnL, ts: lg.tankStart, te: lg.tankEnd });
      });
    });
    await saveWorkbook(wb, 'Mission_Multi_Destinations_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  }

  function exportMissionPdf() {
    if (!S.calcResults || !window.jspdf || !window.jspdf.jsPDF) { toast('jsPDF indisponible.', 'error'); return; }
    var doc = new window.jspdf.jsPDF('l', 'mm', 'a4');
    doc.setFontSize(14);
    doc.text('Douroub FleetOS — Feuille de Route Carburant Multi-Destinations', 14, 15);
    doc.setFontSize(9.5);
    doc.text('Étapes : ' + S.calcResults.stops.map(function (s) { return s.name; }).join(' -> ') + (S.calcResults.roundTrip ? ' -> Retour' : '') + ' · ' + new Date().toLocaleString('fr-FR'), 14, 22);
    doc.autoTable({
      startY: 27,
      head: [['Camion', 'Départ', 'Distance', 'Durée', 'Actuel', 'Requis', 'Arrivée', 'À Ajouter', 'Coût DA', 'Verdict']],
      body: S.calcResults.rows.map(function (r) {
        return [r.truckName, r.originName, r.totalKm + ' km', fmtDur(r.totalMin), r.currentL + ' L', r.totalNeedL + ' L', r.endTankL + ' L', '+' + r.toAddL + ' L', r.costDa.toLocaleString('fr-FR'), r.verdict];
      }),
      styles: { fontSize: 8.5 }
    });
    doc.save('Feuille_Route_Carburant_' + new Date().toISOString().slice(0, 10) + '.pdf');
    toast('📄 PDF téléchargé !', 'success');
  }

  function shareMissionWhatsApp() {
    if (!S.calcResults) return;
    var lines = ['*Douroub FleetOS — Plan Carburant Multi-Destinations*',
      '🗺️ Étapes: ' + S.calcResults.stops.map(function (s) { return s.name; }).join(' → ') + (S.calcResults.roundTrip ? ' → Retour' : ''), ''];
    S.calcResults.rows.forEach(function (r) {
      lines.push('🚛 *' + r.truckName + '* : ' + r.totalKm + ' km (' + fmtDur(r.totalMin) + ') · Requis ' + r.totalNeedL + 'L · Actuel ' + r.currentL + 'L · ' + (r.toAddL > 0 ? ('⚠️ +' + r.toAddL + 'L à faire') : '✅ OK'));
    });
    window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank', 'noopener');
  }

  // ── QUICK MANUAL REFUEL MODAL ──
  function openManualRefuelModal(truckId) {
    var t = getAllTrucks().find(function (x) { return x.id === String(truckId); });
    if (!t) return;
    closeModal();
    var ov = document.createElement('div');
    ov.id = 'fcOv'; ov.className = 'fc-ov';
    ov.onclick = function (e) { if (e.target === ov) closeModal(); };
    ov.innerHTML = '<div class="fc-dlg">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">' +
        '<h3 style="margin:0"><i class="fa-solid fa-gas-pump" style="color:#10b981"></i> Enregistrer Plein — ' + esc(t.name) + '</h3>' +
        '<button type="button" class="fc-btn" onclick="FuelCenter.closeModal()">✕</button>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:10px">' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
          '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Niveau Avant (L)</label><input id="fcRefOld" type="number" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + t.liters + '"></div>' +
          '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Quantité Ajoutée (L)</label><input id="fcRefAdd" type="number" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + (t.toFull || 200) + '"></div>' +
        '</div>' +
        '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Station / Lieu</label><input id="fcRefLoc" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" value="' + esc(t.locLabel) + '"></div>' +
        '<div><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">Note (optionnel)</label><input id="fcRefNote" type="text" class="fc-inp" style="width:100%;box-sizing:border-box" placeholder="N° bon, station Naftal, etc."></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">' +
          '<button type="button" class="fc-btn" onclick="FuelCenter.closeModal()">Annuler</button>' +
          '<button type="button" class="fc-btn ok" onclick="FuelCenter.submitManualRefuel(\'' + esc(t.id) + '\')"><i class="fa-solid fa-check"></i> Enregistrer</button>' +
        '</div>' +
      '</div></div>';
    document.body.appendChild(ov);
  }

  function closeModal() { var e = $('fcOv'); if (e) e.remove(); }

  async function submitManualRefuel(truckId) {
    var t = getAllTrucks().find(function (x) { return x.id === String(truckId); });
    if (!t) return;
    var oldL = parseFloat(($('fcRefOld') && $('fcRefOld').value) || 0);
    var addL = parseFloat(($('fcRefAdd') && $('fcRefAdd').value) || 0);
    var loc = ($('fcRefLoc') && $('fcRefLoc').value) || t.locLabel;
    var note = ($('fcRefNote') && $('fcRefNote').value) || '';
    if (!addL || addL <= 0) { toast('Quantité invalide.', 'warning'); return; }
    try {
      var r = await fetch(baseUrl() + '/api/refuels/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
        body: JSON.stringify({
          deviceId: t.id, truckName: t.name, addedLiters: addL,
          oldLevel: oldL, newLevel: oldL + addL,
          lat: t.lat, lng: t.lng, locationName: loc, note: note
        })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      closeModal();
      toast('✅ Remplissage +' + Math.round(addL) + ' L enregistré pour ' + t.name + ' !', 'success');
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  function isolateOnMap(names) {
    if (!names || !names.length) return;
    if (typeof switchTab === 'function') switchTab('byWilaya');
    else if (window.ui && ui.switchTab) ui.switchTab('byWilaya');
    var tries = 0;
    var go = function () {
      tries++;
      if (window.MapPlus && window.AlgeriaMap && window.AlgeriaMap.map) {
        window.MapPlus.selectByNames(names, { isolate: true });
      } else if (tries < 20) setTimeout(go, 300);
    };
    setTimeout(go, 350);
  }

  // ── PUBLIC API ──
  window.FuelCenter = {
    render: render,
    setSubTab: function (t) { S.subTab = t; render(); },
    setFilter: function (f) { S.filter = f; render(); },
    quickFilter: function (f) { S.subTab = 'live'; S.filter = (S.filter === f ? 'all' : f); render(); },
    setSort: function (s) { S.sortBy = s; render(); },
    setSearch: function (v) { S.search = v; render(); },
    toggleViewMode: function () { S.viewMode = S.viewMode === 'cards' ? 'table' : 'cards'; render(); },
    toggleSelect: function (id, on) { if (on) S.selectedIds.add(String(id)); else S.selectedIds.delete(String(id)); render(); },
    toggleSelectAllVisible: function (on) {
      filterAndSortTrucks(getAllTrucks()).forEach(function (t) { if (on) S.selectedIds.add(t.id); else S.selectedIds.delete(t.id); });
      render();
    },
    clearSelection: function () { S.selectedIds.clear(); render(); },
    openPlannerFor: function (ids) {
      S.subTab = 'planner';
      if (Array.isArray(ids) && ids.length) {
        S.plannerTruckIds.clear();
        ids.forEach(function (id) { S.plannerTruckIds.add(String(id)); });
      }
      if (typeof switchTab === 'function') switchTab('fuelSection');
      render();
    },
    openPlannerForSelected: function () {
      S.plannerTruckIds = new Set(S.selectedIds);
      S.subTab = 'planner';
      render();
    },
    setPlannerTruckSearch: function (v) { S.plannerTruckSearch = v; render(); },
    togglePlannerTruck: function (id) {
      var k = String(id);
      if (S.plannerTruckIds.has(k)) S.plannerTruckIds.delete(k); else S.plannerTruckIds.add(k);
      render();
    },
    plannerSelectPreset: function (mode) {
      S.plannerTruckIds.clear();
      var all = getAllTrucks();
      if (mode === 'critical') all.filter(function (t) { return t.isCritical; }).forEach(function (t) { S.plannerTruckIds.add(t.id); });
      else if (mode === 'moving') all.filter(function (t) { return t.speed >= 1 && !t.isGpsCut; }).forEach(function (t) { S.plannerTruckIds.add(t.id); });
      render();
    },
    onPlaceInput: function (val, listId, mode) {
      if (mode === 'origin') S.originSearch = val; else S.stopSearch = val;
      renderPlaceSuggestions(val, listId, mode);
      triggerRemoteGeocode(val, listId, mode);
    },
    clearOrigin: function () { S.customOrigin = null; S.originSearch = ''; render(); },
    quickAddPlace: function (name) {
      var found = getCatalogPlaces().find(function (p) { return norm(p.name) === norm(name); });
      if (!found) return;
      S.stops.push({ id: 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: found.name, lat: found.lat, lng: found.lng, kind: found.kind });
      S.lastOptSavedKm = 0;
      render();
    },
    moveStop: function (idx, dir) {
      var ni = idx + dir;
      if (ni < 0 || ni >= S.stops.length) return;
      var tmp = S.stops[idx]; S.stops[idx] = S.stops[ni]; S.stops[ni] = tmp;
      S.lastOptSavedKm = 0;
      render();
    },
    removeStop: function (idx) { S.stops.splice(idx, 1); S.lastOptSavedKm = 0; render(); },
    optimizeStops: function () {
      if (S.stops.length < 2) return;
      var orig = S.customOrigin;
      if (!orig) {
        var firstT = getAllTrucks().find(function (t) { return S.plannerTruckIds.has(t.id) && t.lat && t.lng; });
        if (firstT) orig = { name: firstT.locLabel, lat: firstT.lat, lng: firstT.lng };
      }
      var res = optimizeStopOrder(orig, S.stops, S.roundTrip);
      S.stops = res.ordered;
      S.lastOptSavedKm = res.savedKm;
      render();
      toast(res.savedKm > 0 ? ('✨ Ordre optimisé : ~' + res.savedKm + ' km économisés !') : '✅ L\'ordre des étapes est déjà optimal !', 'success');
    },
    setRoundTrip: function (v) { S.roundTrip = !!v; render(); },
    setPrice: function (v) { var n = parseFloat(v); if (Number.isFinite(n) && n > 0) S.pricePerLiter = n; },
    setMargin: function (v) { S.marginOverride = (v === '' || v == null) ? null : Math.max(0, parseFloat(v) || 0); },
    runMultiDestCalc: runMultiDestCalc,
    drawResultsOnMap: drawResultsOnMap,
    exportFleetExcel: exportFleetExcel,
    exportMissionExcel: exportMissionExcel,
    exportMissionPdf: exportMissionPdf,
    shareMissionWhatsApp: shareMissionWhatsApp,
    openManualRefuelModal: openManualRefuelModal,
    submitManualRefuel: submitManualRefuel,
    closeModal: closeModal,
    isolateOnMap: isolateOnMap,
    isolateSelectedOnMap: function () {
      var names = getAllTrucks().filter(function (t) { return S.selectedIds.has(t.id); }).map(function (t) { return t.name; });
      isolateOnMap(names);
    },
    askAiFuelAudit: function () {
      if (window.FleetAIChat) {
        window.FleetAIChat.openWithPrompt('Fais un audit carburant complet de la flotte : quels camions sont en carburant critique ou bas, combien de litres faut-il pour les ravitailler et génère un Excel.');
      }
    },
    // Exposed for automated unit verification
    _optimizeStopOrder: optimizeStopOrder,
    _simulateTruckFuelLegs: simulateTruckFuelLegs
  };

  function hookUi() {
    if (window.ui && !window.ui._fuelCenterHooked) {
      window.ui._fuelCenterHooked = true;
      window.ui.renderFuelSection = function () { FuelCenter.render(); };
      window.ui.goToPlanning = function (truckId) { FuelCenter.openPlannerFor([String(truckId)]); };
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(hookUi, 250); });
  else setTimeout(hookUi, 250);
  setTimeout(hookUi, 1200);
})();
