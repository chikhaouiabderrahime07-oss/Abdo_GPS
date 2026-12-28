/* ═══════════════════════════════════════════════════════════════════════
 * frontend-core.js — GeocodeService, ExcelExportEngine & FleetPDF
 * Merged from: geocode.js, excel-export-engine.js, pdf-generator.js
 * ═══════════════════════════════════════════════════════════════════════ */

// ─── geocode.js ───────────────────────────────────────────────────────────────
/**
 * SMART GEOCODING SERVICE
 * FEATURES:
 * 1. Persistent Caching (LocalStorage) - Instantly loads known addresses on refresh.
 * 2. Proximity Check - Returns cached address if truck moved < 100m.
 * 3. Request Queuing - Limits concurrent API calls to prevent freezing.
 * 4. Key Rotation - Rotates keys to avoid limits.
 */

class GeocodeService {
  constructor(apiKey, additionalKeys = []) {
    // 1. Setup Keys
    this.apiKeys = [];
    if (apiKey) this.apiKeys.push(apiKey);
    if (additionalKeys && Array.isArray(additionalKeys)) {
        additionalKeys.forEach(k => {
            const clean = k.trim();
            if(clean && !this.apiKeys.includes(clean)) this.apiKeys.push(clean);
        });
    }
    this.currentKeyIndex = 0;

    // 2. Setup Queue
    this.requestQueue = [];
    this.activeRequests = 0;
    this.MAX_CONCURRENT = 5; // Keep 5 to avoid browser blocking
    this.REQUEST_DELAY = 50; 

    // 3. Load Persistent Cache
    this.cache = new Map();
    this.loadCache();
    
    // Auto-save cache every 30 seconds
    setInterval(() => this.saveCache(), 30000); 

    console.log(`✅ Smart Geocoder Active: ${this.cache.size} cached locations loaded.`);
  }

  updateKeys(newKeys) {
      this.apiKeys = newKeys.filter(k => k && k.trim().length > 0);
      this.currentKeyIndex = 0;
  }

  getRotatedKey() {
      if (this.apiKeys.length === 0) return null;
      const key = this.apiKeys[this.currentKeyIndex];
      this.currentKeyIndex = (this.currentKeyIndex + 1) % this.apiKeys.length;
      return key;
  }

  loadCache() {
      try {
          const saved = localStorage.getItem('fleet_geo_cache');
          if (saved) {
              const parsed = JSON.parse(saved);
              parsed.forEach(item => this.cache.set(item.key, item.val));
              if (this.cache.size > 2000) this.cache.clear(); 
          }
      } catch (e) { console.warn("Cache load failed", e); }
  }

  saveCache() {
      try {
          const data = Array.from(this.cache.entries()).map(([key, val]) => ({key, val}));
          localStorage.setItem('fleet_geo_cache', JSON.stringify(data));
      } catch (e) { /* Ignore quota errors */ }
  }

  getDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371e3; 
    const φ1 = lat1 * Math.PI/180;
    const φ2 = lat2 * Math.PI/180;
    const Δφ = (lat2-lat1) * Math.PI/180;
    const Δλ = (lon2-lon1) * Math.PI/180;
    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }

  // --- NEW: SYNCHRONOUS INSTANT CHECK (CRASH PROOF VERSION) ---
  // Returns data immediately if found, or null if API needed
  checkCacheInstant(lat, lng) {
    // 🛡️ SAFETY 1: Stop immediately if coordinates are missing/invalid
    if (lat === undefined || lat === null || lng === undefined || lng === null) {
        return null; 
    }

    // 🛡️ SAFETY 2: Ensure they are numbers
    const nLat = parseFloat(lat);
    const nLng = parseFloat(lng);
    if (isNaN(nLat) || isNaN(nLng)) return null;

    // 1. Custom Locations (Fastest)
    const custom = this.checkCustomLocations(nLat, nLng);
    if (custom) return custom;

    // 2. Exact Cache Match
    // Now safe because we know nLat/nLng are valid numbers
    const exactKey = `${nLat.toFixed(4)},${nLng.toFixed(4)}`;
    if (this.cache.has(exactKey)) return this.cache.get(exactKey);

    // 3. Proximity Check (Sync Loop)
    // Only check if we have cache to avoid empty loop overhead
    if (this.cache.size > 0) {
        for (const [key, val] of this.cache.entries()) {
            // key format "lat,lng"
            const parts = key.split(',');
            const cLat = parseFloat(parts[0]);
            const cLng = parseFloat(parts[1]);
            const dist = this.getDistanceMeters(nLat, nLng, cLat, cLng);
            if (dist < 100) return val; // Found nearby!
        }
    }
    return null;
  }

  // Async Method for Background Queue
  async reverseGeocode(lat, lng) {
    // We double check cache here just in case, but usually called after checkCacheInstant fails
    const instant = this.checkCacheInstant(lat, lng);
    if (instant) return instant;

    // 🛡️ Extra Safety for the Async call too
    if (!lat || !lng) return { city: 'Unknown', wilaya: 'Error', formatted: 'Invalid Coords' };

    return this.enqueueRequest(lat, lng, `${lat.toFixed(4)},${lng.toFixed(4)}`);
  }

  checkCustomLocations(lat, lng) {
    if (typeof FLEET_CONFIG === 'undefined' || !FLEET_CONFIG.CUSTOM_LOCATIONS) return null;
    for (const loc of FLEET_CONFIG.CUSTOM_LOCATIONS) {
      const dist = this.getDistanceMeters(lat, lng, loc.lat, loc.lng);
      const radius = loc.radius || 500;
      if (dist <= radius) {
        return {
          city: loc.name,
          wilaya: loc.wilaya || 'Zone Perso',
          country: 'Algérie',
          formatted: `📍 ${loc.name} (${Math.round(dist)}m)`,
          isCustom: true
        };
      }
    }
    return null;
  }

  enqueueRequest(lat, lng, cacheKey) {
      return new Promise((resolve) => {
          this.requestQueue.push({ lat, lng, cacheKey, resolve });
          this.processQueue();
      });
  }

  async processQueue() {
      if (this.activeRequests >= this.MAX_CONCURRENT || this.requestQueue.length === 0) return;

      this.activeRequests++;
      const req = this.requestQueue.shift(); 

      try {
          const result = await this.fetchFromApi(req.lat, req.lng);
          this.cache.set(req.cacheKey, result);
          req.resolve(result);
      } catch (e) {
          req.resolve({ city: '...', wilaya: '...', formatted: 'Erreur Connexion' });
      } finally {
          this.activeRequests--;
          setTimeout(() => this.processQueue(), this.REQUEST_DELAY);
      }
  }

  async fetchFromApi(lat, lng) {
      const apiKey = this.getRotatedKey();
      if (!apiKey) return { city: 'No Key', wilaya: 'Erreur', formatted: 'Missing Key' };

      try {
          const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lng}&apiKey=${apiKey}`;
          const res = await fetch(url);
          if (!res.ok) throw new Error(res.status);
          const data = await res.json();

          const result = {
            city: 'Zone Inconnue',
            wilaya: 'Inconnue',
            country: 'Algérie',
            formatted: 'Adresse introuvable',
            isCustom: false
          };

          if (data.features && data.features.length > 0) {
            const p = data.features[0].properties;
            result.city = p.city || p.town || p.municipality || p.name || 'Zone Rurale';
            result.wilaya = p.state || p.province || 'Algérie';
            result.formatted = p.formatted || `${result.city}, ${result.wilaya}`;
          }
          return result;

      } catch (error) {
          console.warn("API Error:", error);
          throw error;
      }
  }
}

const geocodeService = (typeof FLEET_CONFIG !== 'undefined')
  ? new GeocodeService(FLEET_CONFIG.GEOAPIFY_API_KEY, FLEET_CONFIG.GEOAPIFY_API_KEYS)
  : null;
if (typeof window !== 'undefined') {
  window.GeocodeService = GeocodeService;
  window.geocodeService = geocodeService;
}

// ─── excel-export-engine.js ───────────────────────────────────────────────────
/* ============================================================================
   FLEET TRACKER PRO (DOUROUB EL DJAZAIR)
   NATIVE FORMATTED EXCEL EXPORT ENGINE (excel-export-engine.js)
   Version: 1.1.0 (Iteration 2 Core Engine Remediation)
   Features: F1 (Core Engine), F2-F8 (Workbook Formatting)
   ============================================================================ */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ExcelExportEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Styling Constants (Palette: Brand Deep Teal & Clean Slate)
  const TEAL_HEADER_COLOR = '#0D7F91';
  const ALT_ROW_COLOR = '#F8FAFC';

  const STYLES = {
    brandTeal: 'FF0D7F91',
    brandTealDark: 'FF085865',
    white: 'FFFFFFFF',
    slateHeader: 'FF0F172A',
    slateMuted: 'FF64748B',
    slateBorder: 'FFE2E8F0',
    zebraLight: 'FFF8FAFC',
    zebraWhite: 'FFFFFFFF',
    fontFamily: 'Calibri'
  };

  /**
   * Safe Dynamic Loader for ExcelJS
   * Resolves window.ExcelJS or node require('exceljs'), with CDN fallback
   */
  async function resolveExcelJS() {
    if (typeof window !== 'undefined' && window.ExcelJS) {
      return window.ExcelJS;
    }
    if (typeof global !== 'undefined' && global.ExcelJS) {
      return global.ExcelJS;
    }
    if (typeof require === 'function') {
      try {
        const lib = require('exceljs');
        if (lib) return lib;
      } catch (e) { /* continue to browser dynamic load */ }
    }

    if (typeof document !== 'undefined') {
      return new Promise((resolve, reject) => {
        const primaryCdn = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
        const fallbackCdn = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';

        const s = document.createElement('script');
        s.src = primaryCdn;
        s.onload = () => {
          if (window.ExcelJS) resolve(window.ExcelJS);
          else reject(new Error('ExcelJS not found on window after script load'));
        };
        s.onerror = () => {
          const s2 = document.createElement('script');
          s2.src = fallbackCdn;
          s2.onload = () => {
            if (window.ExcelJS) resolve(window.ExcelJS);
            else reject(new Error('ExcelJS fallback failed'));
          };
          s2.onerror = () => reject(new Error('Failed to load ExcelJS from CDNs'));
          document.head.appendChild(s2);
        };
        document.head.appendChild(s);
      });
    }

    throw new Error('ExcelJS library is unavailable in current runtime');
  }

  /**
   * Format value safely according to column type
   */
  function prepareCellValue(raw, type, transform, row) {
    let val = (transform && typeof transform === 'function') ? transform(raw, row) : raw;
    if (val === null || val === undefined || val === '') return null;

    switch (type) {
      case 'number': {
        if (typeof val === 'number') return Number.isFinite(val) ? val : null;
        const num = parseFloat(String(val).replace(/,/g, '.').replace(/[^\d.-]/g, ''));
        return Number.isFinite(num) ? num : null;
      }
      case 'integer': {
        if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : null;
        const intVal = parseInt(String(val).replace(/[^\d-]/g, ''), 10);
        return Number.isFinite(intVal) ? intVal : null;
      }
      case 'currency': {
        if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
        const cur = parseFloat(String(val).replace(/,/g, '.').replace(/[^\d.-]/g, ''));
        return Number.isFinite(cur) ? cur : 0;
      }
      case 'date':
      case 'datetime': {
        if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
        const d = new Date(val);
        return isNaN(d.getTime()) ? String(val) : d;
      }
      case 'percentage': {
        let p = (typeof val === 'number') ? val : parseFloat(String(val).replace(/,/g, '.').replace(/[^\d.-]/g, ''));
        if (Number.isFinite(p)) {
          return Math.abs(p) > 1 ? p / 100 : p;
        }
        return null;
      }
      case 'string':
        return String(val);
      default:
        if (typeof val === 'number') {
          return Number.isFinite(val) ? val : null;
        }
        return String(val);
    }
  }

  /**
   * Determine numFmt pattern based on column configuration
   */
  function resolveNumFmt(col, currencySymbol) {
    if (col.format || col.numFmt) return col.format || col.numFmt;
    switch (col.type) {
      case 'currency':
        return `#,##0.00 "${currencySymbol || 'DZD'}"`;
      case 'number':
        return '#,##0.00';
      case 'integer':
        return '#,##0';
      case 'percentage':
        return '0.0%';
      case 'date':
        return 'dd/mm/yyyy';
      case 'datetime':
        return 'dd/mm/yyyy hh:mm';
      default:
        return undefined;
    }
  }

  /**
   * Apply borders to cell
   */
  function applyBorders(cell, colorArg = STYLES.slateBorder) {
    cell.border = {
      top: { style: 'thin', color: { argb: colorArg } },
      left: { style: 'thin', color: { argb: colorArg } },
      bottom: { style: 'thin', color: { argb: colorArg } },
      right: { style: 'thin', color: { argb: colorArg } }
    };
  }

  /**
   * Build a single styled worksheet
   */
  function buildWorksheet(workbook, { sheetName, title, columns, data, metadata }) {
    let cleanName = String(sheetName || 'Rapport')
      .replace(/[*?:/\\\[\]]/g, '')
      .replace(/^'+|'+$/g, '')
      .trim()
      .slice(0, 31)
      .replace(/^'+|'+$/g, '')
      .trim();

    if (!cleanName || cleanName.toLowerCase() === 'history') {
      cleanName = cleanName ? 'Historique' : 'Rapport';
    }

    let wsName = cleanName;
    let counter = 1;
    const sheetExists = (name) => {
      if (typeof workbook.getWorksheet === 'function' && workbook.getWorksheet(name)) {
        return true;
      }
      const list = workbook.worksheets || workbook._worksheets;
      if (Array.isArray(list)) {
        return list.some(w => w && w.name && w.name.toLowerCase() === name.toLowerCase());
      }
      return false;
    };

    while (sheetExists(wsName)) {
      const suffix = `_${counter++}`;
      wsName = cleanName.slice(0, 31 - suffix.length) + suffix;
    }

    const ws = workbook.addWorksheet(wsName);

    const meta = metadata || {};
    const company = meta.companyName || 'SPA DOUROUB EL DJAZAIR';
    const currency = meta.currencySymbol || 'DZD';
    const isRtl = Boolean(meta.rtl);

    if (isRtl) {
      ws.views = [{ rightToLeft: true }];
    }

    let currentRowIdx = 1;

    // Optional Title Banner Block
    const hasBanner = Boolean(title || meta.title);
    if (hasBanner) {
      const bannerTitle = title || meta.title;
      const titleRow = ws.getRow(currentRowIdx);
      titleRow.height = 28;
      const titleCell = titleRow.getCell(1);
      titleCell.value = `${company} — ${bannerTitle}`;
      titleCell.font = { name: STYLES.fontFamily, size: 14, bold: true, color: { argb: STYLES.brandTeal } };
      titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
      currentRowIdx++;

      // Subtitle / Filters recap
      const subRow = ws.getRow(currentRowIdx);
      subRow.height = 18;
      const subCell = subRow.getCell(1);
      const exportDateStr = (meta.exportedAt ? new Date(meta.exportedAt) : new Date()).toLocaleString('fr-FR');
      let subText = `Généré le: ${exportDateStr}`;
      if (meta.filtersApplied) {
        const filterStr = typeof meta.filtersApplied === 'object'
          ? Object.entries(meta.filtersApplied).map(([k, v]) => `${k}: ${v}`).join(' | ')
          : String(meta.filtersApplied);
        subText += ` | Filtres: ${filterStr}`;
      }
      subCell.value = subText;
      subCell.font = { name: STYLES.fontFamily, size: 9, italic: true, color: { argb: STYLES.slateMuted } };
      subCell.alignment = { vertical: 'middle', horizontal: 'left' };
      currentRowIdx++;

      // Blank spacing row
      ws.getRow(currentRowIdx).height = 8;
      currentRowIdx++;
    }

    const headerRowIdx = currentRowIdx;

    // Header Row Construction
    const headerRow = ws.getRow(headerRowIdx);
    headerRow.height = 26;

    columns.forEach((col, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = col.header || col.key;
      cell.font = { name: STYLES.fontFamily, size: 11, bold: true, color: { argb: STYLES.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STYLES.brandTeal } };
      cell.alignment = { vertical: 'middle', horizontal: col.alignment?.horizontal || 'center', wrapText: true };
      applyBorders(cell, STYLES.brandTealDark);
    });

    currentRowIdx++;

    // Data Rows Construction
    const rows = Array.isArray(data) ? data : [];
    const colMaxLengths = columns.map(c => (c.header || c.key || '').length);

    rows.forEach((item, rIdx) => {
      const dataRow = ws.getRow(currentRowIdx);
      dataRow.height = 20;
      const isZebraOdd = (rIdx % 2 === 1);
      const bgArgb = isZebraOdd ? STYLES.zebraLight : STYLES.zebraWhite;

      columns.forEach((col, cIdx) => {
        const cell = dataRow.getCell(cIdx + 1);
        const rawVal = item[col.key];
        const colType = col.type || ((col.format || col.numFmt) ? 'number' : undefined);
        const formattedVal = prepareCellValue(rawVal, colType, col.transform, item);

        cell.value = formattedVal;
        cell.font = { name: STYLES.fontFamily, size: 10, color: { argb: STYLES.slateHeader } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
        applyBorders(cell);

        const numFmt = resolveNumFmt(col, currency);
        if (numFmt) cell.numFmt = numFmt;

        // Alignment by type
        let hAlign = 'left';
        if (col.alignment?.horizontal) {
          hAlign = col.alignment.horizontal;
        } else if (colType === 'currency' || colType === 'number' || colType === 'integer' || colType === 'percentage') {
          hAlign = 'right';
        } else if (colType === 'date' || colType === 'datetime') {
          hAlign = 'center';
        }
        cell.alignment = { vertical: 'middle', horizontal: hAlign, wrapText: Boolean(col.alignment?.wrapText) };

        // Column width tracking
        let displayLen = 0;
        if (formattedVal instanceof Date) {
          displayLen = colType === 'datetime' ? 16 : 10;
        } else if (colType === 'currency') {
          displayLen = String(formattedVal ?? '').length + 4; // account for " DZD"
        } else {
          displayLen = String(formattedVal ?? '').length;
        }
        colMaxLengths[cIdx] = Math.max(colMaxLengths[cIdx], displayLen);
      });

      currentRowIdx++;
    });

    // Auto-calculate column widths
    const autoWidth = meta.autoWidth !== false;
    columns.forEach((col, cIdx) => {
      const wsCol = ws.getColumn(cIdx + 1);
      if (col.width) {
        wsCol.width = col.width;
      } else if (autoWidth) {
        const computed = Math.min(60, Math.max(10, colMaxLengths[cIdx] + 4));
        wsCol.width = computed;
      }
    });

    // Auto-filter
    if (columns.length > 0) {
      ws.autoFilter = {
        from: { row: headerRowIdx, column: 1 },
        to: { row: headerRowIdx, column: columns.length }
      };
    }

    // Freeze panes below header & merge with RTL
    const freeze = meta.freezeHeader !== false;
    if (freeze) {
      const view = {
        ...(isRtl ? { rightToLeft: true } : {}),
        state: 'frozen',
        xSplit: 0,
        ySplit: headerRowIdx,
        activeCell: `A${headerRowIdx + 1}`
      };
      ws.views = [view];
    } else if (isRtl) {
      ws.views = [{ rightToLeft: true }];
    }

    return ws;
  }

  /**
   * Browser File Download Trigger
   */
  function triggerDownload(buffer, filename, mimeType) {
    if (typeof window === 'undefined' || !window.document) {
      throw new Error('triggerDownload can only run in a browser environment');
    }
    const blob = new Blob([buffer], { type: mimeType });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 400);
  }

  /**
   * Graceful CSV Fallback (if ExcelJS is completely blocked offline)
   */
  function exportCsvFallback(filename, columns, data) {
    let csv = '\uFEFF' + columns.map(c => `"${String(c.header || c.key).replace(/"/g, '""')}"`).join(',') + '\n';
    (data || []).forEach(row => {
      csv += columns.map(c => {
        let val = (c.transform && typeof c.transform === 'function') ? c.transform(row[c.key], row) : row[c.key];
        if (val === null || val === undefined) val = '';
        if (val instanceof Date) {
          val = (c.type === 'datetime') ? val.toLocaleString('fr-FR') : val.toLocaleDateString('fr-FR');
        }
        return `"${String(val).replace(/"/g, '""')}"`;
      }).join(',') + '\n';
    });
    const cleanName = filename.replace(/\.xlsx$/i, '') + '.csv';
    triggerDownload(csv, cleanName, 'text/csv;charset=utf-8;');
  }

  /**
   * Public API
   */
  const engine = {
    TEAL_HEADER_COLOR,
    ALT_ROW_COLOR,
    STYLES,

    /**
     * Export single table to .xlsx workbook
     */
    async exportTableToXlsx({ filename, sheetName, title, columns, data, metadata }) {
      try {
        const ExcelJS = await resolveExcelJS();
        const workbook = new ExcelJS.Workbook();
        workbook.creator = metadata?.creator || 'Fleet Tracker Pro';
        workbook.created = new Date();

        buildWorksheet(workbook, { sheetName, title, columns, data, metadata });

        const buffer = await workbook.xlsx.writeBuffer();
        const finalName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
        triggerDownload(buffer, finalName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      } catch (err) {
        console.warn('[ExcelExportEngine] Falling back to UTF-8 CSV due to:', err.message);
        exportCsvFallback(filename, columns, data);
      }
    },

    /**
     * Export multi-sheet workbook to .xlsx
     */
    async exportMultiSheetXlsx({ filename, sheets, metadata }) {
      try {
        const ExcelJS = await resolveExcelJS();
        const workbook = new ExcelJS.Workbook();
        workbook.creator = metadata?.creator || 'Fleet Tracker Pro';
        workbook.created = new Date();

        (sheets || []).forEach((sh, idx) => {
          buildWorksheet(workbook, {
            sheetName: sh.sheetName || sh.name || ('Feuille ' + (idx + 1)),
            title: sh.title,
            columns: sh.columns,
            data: sh.data,
            metadata: sh.metadata || metadata
          });
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const finalName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
        triggerDownload(buffer, finalName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      } catch (err) {
        console.warn('[ExcelExportEngine] Multi-sheet fallback to first sheet CSV:', err.message);
        if (sheets && sheets[0]) {
          exportCsvFallback(filename, sheets[0].columns, sheets[0].data);
        }
      }
    },

    /**
     * Headless Buffer Generation (Node.js test harness & headless verification)
     */
    async generateXlsxBuffer({ sheetName, title, columns, data, metadata }) {
      const ExcelJS = await resolveExcelJS();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = metadata?.creator || 'Fleet Tracker Pro';
      workbook.created = new Date();

      buildWorksheet(workbook, { sheetName, title, columns, data, metadata });
      return await workbook.xlsx.writeBuffer();
    },

    /**
     * Headless Multi-Sheet Buffer Generation
     */
    async generateMultiSheetXlsxBuffer({ sheets, metadata }) {
      const ExcelJS = await resolveExcelJS();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = metadata?.creator || 'Fleet Tracker Pro';
      workbook.created = new Date();

      (sheets || []).forEach((sh, idx) => {
        buildWorksheet(workbook, {
          sheetName: sh.sheetName || sh.name || ('Feuille ' + (idx + 1)),
          title: sh.title,
          columns: sh.columns,
          data: sh.data,
          metadata: sh.metadata || metadata
        });
      });

      return await workbook.xlsx.writeBuffer();
    }
  };

  function validateExportContract(options) {
    const VALID_TYPES = ['string', 'number', 'integer', 'date', 'datetime', 'currency', 'percentage'];
    const errors = [];
    if (!options || typeof options !== 'object') {
      return { valid: false, errors: ['Options must be a non-null object'] };
    }
    if (!options.filename || typeof options.filename !== 'string') {
      errors.push('filename is required and must be a string');
    } else if (!options.filename.toLowerCase().endsWith('.xlsx')) {
      errors.push(`filename must end with .xlsx, got: "${options.filename}"`);
    }
    if (options.sheetName !== undefined) {
      if (typeof options.sheetName !== 'string' || options.sheetName.length === 0) {
        errors.push('sheetName must be a non-empty string');
      } else if (options.sheetName.length > 31) {
        errors.push(`sheetName exceeds 31 characters limit: "${options.sheetName}"`);
      } else if (/[:\\/?*\[\]]/.test(options.sheetName)) {
        errors.push(`sheetName contains prohibited Excel characters: "${options.sheetName}"`);
      }
    }
    if (!Array.isArray(options.columns) || options.columns.length === 0) {
      errors.push('columns must be a non-empty array');
    } else {
      options.columns.forEach((col, idx) => {
        if (!col || typeof col !== 'object') {
          errors.push(`column[${idx}] must be an object`);
          return;
        }
        if (!col.header || typeof col.header !== 'string') {
          errors.push(`column[${idx}] missing required string header`);
        }
        if (!col.key || typeof col.key !== 'string') {
          errors.push(`column[${idx}] missing required string key`);
        }
        if (col.type && !VALID_TYPES.includes(col.type)) {
          errors.push(`column[${idx}] has invalid type: "${col.type}". Expected: ${VALID_TYPES.join(', ')}`);
        }
      });
    }
    if (!Array.isArray(options.data)) {
      errors.push('data must be an array');
    }
    return { valid: errors.length === 0, errors };
  }

  function calculateExpectedColumnWidth(column, dataRows = []) {
    let maxLen = (column.header || '').length;
    dataRows.forEach((row) => {
      const val = row[column.key];
      if (val !== undefined && val !== null) {
        let strVal = String(val);
        if (column.type === 'currency') {
          strVal = `${strVal} DZD`;
        }
        if (strVal.length > maxLen) {
          maxLen = strVal.length;
        }
      }
    });
    return Math.min(60, Math.max(10, maxLen + 4));
  }

  // Aliases for seamless interface compatibility
  engine.exportTable = engine.exportTableToXlsx;
  engine.exportWorkbook = engine.exportMultiSheetXlsx;
  engine.exportWorkbookToXlsx = engine.exportMultiSheetXlsx;
  engine.generateWorkbookXlsxBuffer = engine.generateMultiSheetXlsxBuffer;
  engine.buildWorkbook = buildWorksheet;
  engine.buildBuffer = engine.generateXlsxBuffer;
  engine.validateExportContract = validateExportContract;
  engine.computeColumnWidths = calculateExpectedColumnWidth;
  engine.calculateExpectedColumnWidth = calculateExpectedColumnWidth;
  engine.csvFallback = exportCsvFallback;

  return engine;
}));

// ─── pdf-generator.js ─────────────────────────────────────────────────────────
/* =============================================================
   DOUROUB FLEET V4.0 — PDF GENERATOR
   Generates PDF reports for maintenance orders, fleet status, refuels
   Uses jsPDF library (loaded from CDN)
   ============================================================= */
(function() {
  'use strict';

  function getJsPDF() {
    if (window.jspdf && window.jspdf.jsPDF) return window.jspdf.jsPDF;
    if (window.jsPDF) return window.jsPDF;
    return null;
  }

  class FleetPDFGenerator {
    constructor() {
      this.companyName = 'DOUROUB EL DJAZAIR';
      this.companySubtitle = 'Système de Gestion de Flotte V4.0';
    }

    // ─── Header for all PDFs ───
    _addHeader(doc, title) {
      // Company header
      doc.setFillColor(10, 15, 28);
      doc.rect(0, 0, 210, 35, 'F');

      doc.setTextColor(56, 189, 248);
      doc.setFontSize(16);
      doc.setFont(undefined, 'bold');
      doc.text(this.companyName, 15, 15);

      doc.setTextColor(148, 163, 184);
      doc.setFontSize(9);
      doc.setFont(undefined, 'normal');
      doc.text(this.companySubtitle, 15, 22);

      // Title
      doc.setTextColor(226, 232, 240);
      doc.setFontSize(12);
      doc.setFont(undefined, 'bold');
      doc.text(title, 15, 30);

      // Date
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.text('Généré le ' + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }), 150, 15);

      doc.setTextColor(0, 0, 0);
      return 42;
    }

    // ─── Generate Maintenance Order PDF ───
    generateMaintenanceOrder(order) {
      const JSPDF = getJsPDF();
      if (!JSPDF) { alert('jsPDF non chargé'); return; }

      const doc = new JSPDF();
      let y = this._addHeader(doc, 'ORDRE DE MAINTENANCE');

      // Order info box
      doc.setDrawColor(56, 189, 248);
      doc.setLineWidth(0.5);
      doc.roundedRect(15, y, 180, 30, 3, 3);
      
      doc.setFontSize(10);
      doc.setFont(undefined, 'bold');
      doc.text('Camion:', 20, y + 8);
      doc.text('Type:', 20, y + 15);
      doc.text('Date:', 20, y + 22);
      doc.text('Statut:', 110, y + 8);
      doc.text('Priorité:', 110, y + 15);
      doc.text('Technicien:', 110, y + 22);

      doc.setFont(undefined, 'normal');
      doc.text(order.truckName || '—', 50, y + 8);
      doc.text(order.type || '—', 50, y + 15);
      doc.text(order.date ? new Date(order.date).toLocaleDateString('fr-FR') : '—', 50, y + 22);
      doc.text(order.status || 'en_cours', 140, y + 8);
      doc.text(order.priority || 'normal', 140, y + 15);
      doc.text(order.technician || '—', 140, y + 22);

      y += 38;

      // Description
      if (order.description) {
        doc.setFontSize(10);
        doc.setFont(undefined, 'bold');
        doc.text('Description:', 15, y);
        y += 6;
        doc.setFont(undefined, 'normal');
        doc.setFontSize(9);
        const lines = doc.splitTextToSize(order.description, 175);
        doc.text(lines, 15, y);
        y += lines.length * 5 + 5;
      }

      // Parts table
      if (order.parts && order.parts.length > 0) {
        doc.setFontSize(10);
        doc.setFont(undefined, 'bold');
        doc.text('Pièces utilisées:', 15, y);
        y += 4;

        doc.autoTable({
          startY: y,
          head: [['Pièce', 'Quantité', 'Coût unitaire', 'Total']],
          body: order.parts.map(p => [
            p.name || '—',
            p.quantity || 1,
            (p.cost || 0).toLocaleString('fr-FR') + ' DA',
            ((p.cost || 0) * (p.quantity || 1)).toLocaleString('fr-FR') + ' DA'
          ]),
          theme: 'grid',
          headStyles: { fillColor: [56, 189, 248], textColor: [255, 255, 255], fontSize: 9 },
          bodyStyles: { fontSize: 9 },
          margin: { left: 15, right: 15 }
        });

        y = doc.lastAutoTable.finalY + 10;
      }

      // Total cost
      if (order.cost) {
        doc.setFillColor(240, 249, 255);
        doc.roundedRect(15, y, 180, 12, 2, 2, 'F');
        doc.setFontSize(11);
        doc.setFont(undefined, 'bold');
        doc.text('Coût Total: ' + order.cost.toLocaleString('fr-FR') + ' DA', 20, y + 8);
        y += 18;
      }

      // GPS Confirmation
      if (order.gpsConfirmed !== undefined) {
        doc.setFontSize(9);
        doc.text('Confirmation GPS: ' + (order.gpsConfirmed ? '✓ Confirmé' : '✗ Non confirmé'), 15, y);
        y += 8;
      }

      // Signature lines
      y = Math.max(y + 10, 230);
      doc.setDrawColor(200, 200, 200);
      doc.line(15, y, 85, y);
      doc.line(120, y, 190, y);
      doc.setFontSize(8);
      doc.text('Signature Responsable', 25, y + 5);
      doc.text('Signature Technicien', 135, y + 5);

      doc.save(`ordre_maintenance_${order.truckName || 'unknown'}_${new Date().toISOString().slice(0,10)}.pdf`);
      window.showToast && window.showToast('📄 PDF généré avec succès', 'success');
    }

    // ─── Generate Maintenance History PDF ───
    generateMaintenanceHistoryReport(logs) {
      const JSPDF = getJsPDF();
      if (!JSPDF) { alert('jsPDF non chargé'); return; }

      const doc = new JSPDF();
      let y = this._addHeader(doc, 'HISTORIQUE DE MAINTENANCE');

      const totalCost = logs.reduce((s, l) => s + (l.cost || 0), 0);
      doc.setFontSize(10);
      doc.text(`Total interventions: ${logs.length}`, 15, y);
      doc.text(`Coût total: ${totalCost.toLocaleString('fr-FR')} DA`, 15, y + 6);
      y += 16;

      doc.autoTable({
        startY: y,
        head: [['Date', 'Camion', 'Type', 'Compteur', 'Lieu', 'Coût']],
        body: logs.map(l => [
          l.date ? new Date(l.date).toLocaleDateString('fr-FR') : '—',
          l.truckName || '—',
          l.type || '—',
          (l.odometer || 0) + ' km',
          l.location || '—',
          (l.cost || 0).toLocaleString('fr-FR') + ' DA'
        ]),
        theme: 'striped',
        headStyles: { fillColor: [56, 189, 248], textColor: [255, 255, 255], fontSize: 8 },
        bodyStyles: { fontSize: 7 },
        margin: { left: 10, right: 10 }
      });

      doc.save(`historique_maintenance_${new Date().toISOString().slice(0,10)}.pdf`);
      window.showToast && window.showToast('📄 Historique maintenance généré', 'success');
    }

    // ─── Generate Fleet Report PDF ───
    generateFleetReport(trucks, predictions) {
      const JSPDF = getJsPDF();
      if (!JSPDF) { alert('jsPDF non chargé'); return; }

      const doc = new JSPDF();
      let y = this._addHeader(doc, 'RAPPORT DE FLOTTE');

      // Summary
      doc.setFontSize(10);
      doc.text(`Nombre de camions: ${trucks.length}`, 15, y);
      doc.text(`Date du rapport: ${new Date().toLocaleDateString('fr-FR')}`, 15, y + 6);
      y += 16;

      // Trucks table
      doc.autoTable({
        startY: y,
        head: [['Camion', 'Vitesse', 'Carburant %', 'Zone', 'Statut']],
        body: trucks.map(t => [
          t.truckName || t.name || '—',
          (t.speed || 0) + ' km/h',
          (t.lastFuelPercent || 0) + '%',
          t.zone || '—',
          t.speed > 0 ? 'En route' : 'Arrêté'
        ]),
        theme: 'striped',
        headStyles: { fillColor: [56, 189, 248], textColor: [255, 255, 255], fontSize: 9 },
        bodyStyles: { fontSize: 8 },
        margin: { left: 15, right: 15 }
      });

      doc.save(`rapport_flotte_${new Date().toISOString().slice(0,10)}.pdf`);
      window.showToast && window.showToast('📄 Rapport flotte généré', 'success');
    }

    // ─── Generate Refuel Report PDF ───
    generateRefuelReport(refuels) {
      const JSPDF = getJsPDF();
      if (!JSPDF) { alert('jsPDF non chargé'); return; }

      const doc = new JSPDF();
      let y = this._addHeader(doc, 'RAPPORT DE CARBURANT');

      const totalLiters = refuels.reduce((s, r) => s + (r.addedLiters || 0), 0);
      doc.setFontSize(10);
      doc.text(`Total remplissages: ${refuels.length}`, 15, y);
      doc.text(`Total litres: ${totalLiters.toLocaleString('fr-FR')} L`, 15, y + 6);
      y += 16;

      doc.autoTable({
        startY: y,
        head: [['Camion', 'Date', 'Litres', 'Ancien', 'Nouveau', 'Source']],
        body: refuels.slice(0, 100).map(r => [
          r.truckName || '—',
          r.timestamp ? new Date(r.timestamp).toLocaleDateString('fr-FR') : '—',
          (r.addedLiters || 0) + ' L',
          (r.oldLevel || 0) + ' L',
          (r.newLevel || 0) + ' L',
          r.source || 'auto'
        ]),
        theme: 'striped',
        headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255], fontSize: 8 },
        bodyStyles: { fontSize: 7 },
        margin: { left: 10, right: 10 }
      });

      doc.save(`rapport_carburant_${new Date().toISOString().slice(0,10)}.pdf`);
      window.showToast && window.showToast('📄 Rapport carburant généré', 'success');
    }
  }

  if (typeof window !== 'undefined') {
    window.FleetPDF = new FleetPDFGenerator();
    console.log('📄 Fleet PDF Generator V4.0 loaded');
  }
})();
