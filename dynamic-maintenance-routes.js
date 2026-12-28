'use strict';
/**
 * dynamic-maintenance-routes.js — AI Dynamic Maintenance Modal Builder
 * - User types any component ("Pneu", "Turbo", "Batterie", "Injecteur"...)
 * - Checks MongoDB DynamicMaintenanceTemplate first (0 AI calls if already learned!)
 * - If new, asks Gemini to design a heavy-truck JSON form schema (Left/Right, Axle, Ref, S/N, Dimensions...)
 * - Supports live conversational refinement ("ajoute Dimensions et code DOT")
 * - Logs entries permanently into Maintenance collection (with optional compressed photo) + 30-day Safety Backup & Audit
 */
const mongoose = require('mongoose');

const DynamicMaintenanceTemplateSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, index: true },
  category: { type: String, default: 'Mécanique' },
  icon: { type: String, default: 'fa-wrench' },
  description: { type: String, default: '' },
  fields: [{
    key: String,
    label: String,
    type: { type: String, default: 'text' }, // text | number | select | date | textarea | checkbox
    options: [String],
    required: { type: Boolean, default: false },
    placeholder: String,
    unit: String
  }],
  version: { type: Number, default: 1 },
  usageCount: { type: Number, default: 0 },
  createdBy: { type: String, default: 'Douroub AI' },
  updatedBy: { type: String, default: 'Douroub AI' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const DynamicMaintenanceTemplate = mongoose.models.DynamicMaintenanceTemplate ||
  mongoose.model('DynamicMaintenanceTemplate', DynamicMaintenanceTemplateSchema);

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'piece';
}

function sanitizeFields(arr) {
  const allowed = new Set(['text', 'number', 'select', 'date', 'textarea', 'checkbox']);
  const seen = new Set();
  const out = [];
  (Array.isArray(arr) ? arr : []).slice(0, 22).forEach((f, idx) => {
    if (!f || typeof f !== 'object') return;
    const label = String(f.label || f.key || '').trim().slice(0, 80);
    if (!label) return;
    let key = String(f.key || slugify(label).replace(/-/g, '_')).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) || ('field_' + idx);
    if (seen.has(key)) key = key + '_' + idx;
    seen.add(key);
    const type = allowed.has(String(f.type || '').toLowerCase()) ? String(f.type).toLowerCase() : 'text';
    const options = type === 'select' && Array.isArray(f.options)
      ? f.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 25)
      : [];
    out.push({
      key,
      label,
      type: type === 'select' && !options.length ? 'text' : type,
      options,
      required: !!f.required,
      placeholder: String(f.placeholder || '').slice(0, 90),
      unit: String(f.unit || '').slice(0, 20)
    });
  });
  return out;
}

function buildFallbackTemplate(query) {
  const q = String(query || 'Pièce').trim();
  const low = slugify(q);
  if (/pneu|roue|gomme|tire/.test(low)) {
    return {
      name: 'Pneumatique (Pneu)',
      category: 'Pneumatiques',
      icon: 'fa-circle-dot',
      description: 'Remplacement ou intervention sur pneumatique poids lourd',
      fields: [
        { key: 'position', label: 'Position / Côté', type: 'select', required: true, options: ['Avant Gauche', 'Avant Droit', 'Essieu 2 Extérieur Gauche', 'Essieu 2 Intérieur Gauche', 'Essieu 2 Extérieur Droit', 'Essieu 2 Intérieur Droit', 'Essieu 3 Gauche', 'Essieu 3 Droit', 'Remorque Gauche', 'Remorque Droit', 'Roue de secours'] },
        { key: 'dimensions', label: 'Dimensions', type: 'select', required: true, options: ['315/80 R22.5', '385/65 R22.5', '295/80 R22.5', '12.00 R20', '12.00 R24', 'Autre'] },
        { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Ex: Michelin, Bridgestone, Triangle…' },
        { key: 'reference', label: 'Référence Pièce', type: 'text', placeholder: 'Référence catalogue' },
        { key: 'serial_number', label: 'N° de Série (S/N) / DOT', type: 'text', required: true, placeholder: 'Ex: DOT 2426 / SN-...' },
        { key: 'etat', label: 'État', type: 'select', options: ['Neuf', 'Rechapé', 'Occasion', 'Réparation / Crevaison'] },
        { key: 'profondeur_mm', label: 'Profondeur sculpture', type: 'number', unit: 'mm', placeholder: '14' },
        { key: 'fournisseur', label: 'Fournisseur', type: 'text', placeholder: 'Nom fournisseur' }
      ]
    };
  }
  if (/batterie|battery/.test(low)) {
    return {
      name: 'Batterie Poids Lourd',
      category: 'Électricité',
      icon: 'fa-car-battery',
      description: 'Changement ou contrôle batterie 12V/24V',
      fields: [
        { key: 'position', label: 'Position / Côté', type: 'select', options: ['Batterie 1 (Gauche)', 'Batterie 2 (Droite)', 'Jeu Complet (×2)'] },
        { key: 'capacite_ah', label: 'Capacité', type: 'select', required: true, options: ['180 Ah', '200 Ah', '225 Ah', '240 Ah', 'Autre'] },
        { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Ex: Varta, Asaad, Bosch…' },
        { key: 'reference', label: 'Référence', type: 'text', placeholder: 'Réf. fabricant' },
        { key: 'serial_number', label: 'N° Série (S/N)', type: 'text', required: true, placeholder: 'N° série gravé' },
        { key: 'garantie_mois', label: 'Garantie', type: 'number', unit: 'mois', placeholder: '12' },
        { key: 'fournisseur', label: 'Fournisseur', type: 'text' }
      ]
    };
  }
  if (/frein|plaquette|disque|tambour/.test(low)) {
    return {
      name: q.charAt(0).toUpperCase() + q.slice(1),
      category: 'Freinage',
      icon: 'fa-compact-disc',
      description: 'Intervention système de freinage poids lourd',
      fields: [
        { key: 'position', label: 'Essieu & Côté', type: 'select', required: true, options: ['Avant Gauche', 'Avant Droit', 'Avant (Gauche + Droit)', 'Arrière Gauche', 'Arrière Droit', 'Arrière (Gauche + Droit)', 'Remorque'] },
        { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Ex: Knorr-Bremse, Wabco, Textar…' },
        { key: 'reference', label: 'Référence Pièce', type: 'text', required: true, placeholder: 'Réf. OEM' },
        { key: 'serial_number', label: 'N° Série / Lot', type: 'text', placeholder: 'S/N ou Lot' },
        { key: 'quantite', label: 'Quantité', type: 'number', unit: 'pcs', placeholder: '2' },
        { key: 'fournisseur', label: 'Fournisseur', type: 'text' }
      ]
    };
  }
  return {
    name: q.charAt(0).toUpperCase() + q.slice(1),
    category: 'Mécanique',
    icon: 'fa-gears',
    description: `Suivi détaillé d'intervention : ${q}`,
    fields: [
      { key: 'position', label: 'Emplacement / Côté', type: 'select', options: ['Gauche', 'Droite', 'Avant', 'Arrière', 'Central / Moteur', 'Non applicable'] },
      { key: 'marque', label: 'Marque', type: 'text', required: true, placeholder: 'Fabricant / OEM' },
      { key: 'reference', label: 'Référence Pièce', type: 'text', required: true, placeholder: 'Code référence' },
      { key: 'serial_number', label: 'N° de Série (S/N)', type: 'text', placeholder: 'Numéro de série' },
      { key: 'etat', label: 'Type d\'opération', type: 'select', options: ['Remplacement (Neuf)', 'Réparation / Révision', 'Occasion / Échange standard', 'Contrôle / Réglage'] },
      { key: 'quantite', label: 'Quantité', type: 'number', unit: 'pcs', placeholder: '1' },
      { key: 'garantie_mois', label: 'Garantie', type: 'number', unit: 'mois', placeholder: '6' },
      { key: 'fournisseur', label: 'Fournisseur', type: 'text' }
    ]
  };
}

function registerRoutes(app, deps) {
  const { checkAccess, Truck, Maintenance, auditSafety, callGeminiJson } = deps;

  async function generateSchemaWithAI(promptText) {
    if (typeof callGeminiJson !== 'function') return null;
    try {
      const raw = await callGeminiJson(promptText);
      if (!raw) return null;
      const cleaned = String(raw).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace < 0 || lastBrace <= firstBrace) return null;
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch (_) {
      return null;
    }
  }

  // 1. List all learned component templates
  app.get('/api/dynamic-maintenance/templates', checkAccess, async (req, res) => {
    try {
      const templates = await DynamicMaintenanceTemplate.find({}).sort({ usageCount: -1, updatedAt: -1 }).lean();
      res.json({ success: true, count: templates.length, templates });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 2. Lookup existing template OR ask Gemini to invent one and save it permanently
  app.post('/api/dynamic-maintenance/templates/generate', checkAccess, async (req, res) => {
    try {
      const query = String((req.body && req.body.query) || '').trim();
      const forceRegenerate = !!(req.body && req.body.forceRegenerate);
      if (query.length < 2) return res.status(400).json({ error: 'Indiquez le nom de la pièce ou intervention (ex: Pneu, Turbo, Batterie).' });

      const slug = slugify(query);
      if (!forceRegenerate) {
        const existing = await DynamicMaintenanceTemplate.findOne({
          $or: [{ slug }, { name: new RegExp('^' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') }]
        }).lean();
        if (existing) return res.json({ success: true, fromCache: true, template: existing });
      }

      const aiPrompt =
        `Tu es un Chef d'Atelier Poids Lourds expert (camions MAN, HOWO, semi-remorques en Algérie).\n` +
        `L'utilisateur veut créer un formulaire/modal de maintenance spécialisé pour : "${query}".\n` +
        `Retourne UNIQUEMENT un JSON valide (aucun texte autour) avec cette structure exacte :\n` +
        `{\n` +
        `  "name": "Nom propre en Français (ex: Pneumatique (Pneu))",\n` +
        `  "category": "Pneumatiques | Moteur | Freinage | Électricité | Transmission | Suspension | Carrosserie | Hydraulique | Autre",\n` +
        `  "icon": "classe FontAwesome 6 sans fa-solid, ex: fa-circle-dot, fa-car-battery, fa-gears, fa-bolt, fa-oil-can, fa-wrench",\n` +
        `  "description": "Courte description (max 90 car.)",\n` +
        `  "fields": [\n` +
        `    { "key": "snake_case", "label": "Libellé clair FR", "type": "select|text|number|date|textarea|checkbox", "options": ["..."], "required": true|false, "placeholder": "exemple", "unit": "mm|bar|Ah|mois|pcs|..." }\n` +
        `  ]\n` +
        `}\n` +
        `Règles :\n` +
        `- Adapte les champs intelligemment au composant (ex: si Pneu/Phare/Frein/Rétroviseur/Amortisseur -> inclus un select Position/Côté Gauche/Droite/Essieu ; si Pneu -> inclus Dimensions ; inclus TOUJOURS Marque, Référence Pièce, N° Série (S/N) et Fournisseur quand pertinent).\n` +
        `- Entre 6 et 10 champs précis, pratiques pour un atelier en Algérie (NE mets PAS camion/date/kilométrage/coût DA car ils sont déjà fixes en haut du modal).`;

      let spec = await generateSchemaWithAI(aiPrompt);
      const fallback = buildFallbackTemplate(query);
      if (!spec || !Array.isArray(spec.fields) || spec.fields.length < 3) spec = fallback;

      const fields = sanitizeFields(spec.fields);
      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
      const finalName = String(spec.name || fallback.name).trim().slice(0, 70);
      const finalSlug = slugify(finalName);

      const prev = await DynamicMaintenanceTemplate.findOne({ $or: [{ slug }, { slug: finalSlug }] }).lean();
      let saved;
      if (prev) {
        saved = await DynamicMaintenanceTemplate.findByIdAndUpdate(prev._id, {
          $set: {
            name: finalName,
            category: String(spec.category || fallback.category).slice(0, 40),
            icon: String(spec.icon || fallback.icon).replace(/^fa-solid\s+/, '').slice(0, 40),
            description: String(spec.description || fallback.description).slice(0, 140),
            fields,
            version: (prev.version || 1) + 1,
            updatedBy: actor,
            updatedAt: new Date()
          }
        }, { new: true }).lean();
      } else {
        saved = (await DynamicMaintenanceTemplate.create({
          name: finalName,
          slug: finalSlug,
          category: String(spec.category || fallback.category).slice(0, 40),
          icon: String(spec.icon || fallback.icon).replace(/^fa-solid\s+/, '').slice(0, 40),
          description: String(spec.description || fallback.description).slice(0, 140),
          fields,
          version: 1,
          createdBy: actor,
          updatedBy: actor
        })).toObject();
      }

      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'AI',
          action: prev ? 'REGENERATE_MAINT_TEMPLATE' : 'CREATE_MAINT_TEMPLATE',
          collectionName: 'DynamicMaintenanceTemplate',
          targetSummary: `Modal IA : ${saved.name} (${fields.length} champs)`,
          beforeSummary: prev ? `v${prev.version} (${(prev.fields || []).length} champs)` : 'Nouveau modèle de pièce',
          afterSummary: fields.map((f) => f.label).join(', '),
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'DynamicMaintenanceTemplate', docs: prev ? [prev] : [], createdIds: prev ? [] : [saved._id] }]
        });
      }

      res.json({ success: true, fromCache: false, template: saved });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 3. Conversational AI refinement of an existing modal ("ajoute Dimensions, enlève Pression")
  app.post('/api/dynamic-maintenance/templates/:id/refine', checkAccess, async (req, res) => {
    try {
      const instruction = String((req.body && req.body.instruction) || '').trim();
      if (instruction.length < 3) return res.status(400).json({ error: 'Expliquez quelle modification apporter au formulaire.' });

      const prev = await DynamicMaintenanceTemplate.findById(req.params.id).lean();
      if (!prev) return res.status(404).json({ error: 'Modèle introuvable.' });

      const aiPrompt =
        `Voici le JSON actuel d'un formulaire de maintenance poids lourd :\n` +
        `${JSON.stringify({ name: prev.name, category: prev.category, icon: prev.icon, description: prev.description, fields: prev.fields })}\n\n` +
        `Demande de modification de l'utilisateur (peut être en Français, Arabe/Darija ou Anglais) : "${instruction}"\n\n` +
        `Applique EXACTEMENT la demande (ajouter, modifier, renommer, changer les options ou supprimer les champs demandés) et retourne UNIQUEMENT le JSON complet mis à jour (sans aucun texte autour).`;

      const spec = await generateSchemaWithAI(aiPrompt);
      if (!spec || !Array.isArray(spec.fields) || !spec.fields.length) {
        return res.status(503).json({ error: 'L\'IA n\'a pas pu modifier ce formulaire pour le moment. Réessayez.' });
      }

      const fields = sanitizeFields(spec.fields);
      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
      const updated = await DynamicMaintenanceTemplate.findByIdAndUpdate(prev._id, {
        $set: {
          name: String(spec.name || prev.name).trim().slice(0, 70),
          category: String(spec.category || prev.category).slice(0, 40),
          icon: String(spec.icon || prev.icon).replace(/^fa-solid\s+/, '').slice(0, 40),
          description: String(spec.description || prev.description).slice(0, 140),
          fields,
          version: (prev.version || 1) + 1,
          updatedBy: actor,
          updatedAt: new Date()
        }
      }, { new: true }).lean();

      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'AI',
          action: 'REFINE_MAINT_TEMPLATE',
          collectionName: 'DynamicMaintenanceTemplate',
          targetSummary: `Modification Modal IA : ${updated.name} (v${updated.version})`,
          beforeSummary: `v${prev.version}: ${(prev.fields || []).map((f) => f.label).join(', ')}`,
          afterSummary: `Instruction "${instruction}" → ${fields.map((f) => f.label).join(', ')}`,
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'DynamicMaintenanceTemplate', docs: [prev], createdIds: [] }]
        });
      }

      res.json({ success: true, template: updated });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 4. Delete a template (logged + 30-day Safety Backup)
  app.delete('/api/dynamic-maintenance/templates/:id', checkAccess, async (req, res) => {
    try {
      const prev = await DynamicMaintenanceTemplate.findById(req.params.id).lean();
      if (!prev) return res.status(404).json({ error: 'Modèle introuvable.' });
      await DynamicMaintenanceTemplate.deleteOne({ _id: prev._id });
      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'APP',
          action: 'DELETE_MAINT_TEMPLATE',
          collectionName: 'DynamicMaintenanceTemplate',
          targetSummary: `Suppression Modal IA : ${prev.name}`,
          beforeSummary: `v${prev.version} (${(prev.fields || []).length} champs)`,
          afterSummary: 'Supprimé (restaurable 30j)',
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'DynamicMaintenanceTemplate', docs: [prev], createdIds: [] }]
        });
      }
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 5. Save a new dynamic component maintenance record permanently into Maintenance history
  app.post('/api/dynamic-maintenance/records', checkAccess, async (req, res) => {
    try {
      const b = req.body || {};
      const tpl = b.templateId
        ? await DynamicMaintenanceTemplate.findById(b.templateId).lean()
        : (b.templateSlug ? await DynamicMaintenanceTemplate.findOne({ slug: b.templateSlug }).lean() : null);
      if (!tpl) return res.status(400).json({ error: 'Modèle de pièce introuvable.' });
      if (!b.deviceId && !b.truckName) return res.status(400).json({ error: 'Sélectionnez un camion.' });

      const dbTruck = Truck ? await Truck.findOne(b.deviceId ? { deviceId: String(b.deviceId) } : { truckName: b.truckName }).lean() : null;
      const cleanFields = {};
      (tpl.fields || []).forEach((f) => {
        const val = b.customFields && b.customFields[f.key];
        if (val !== undefined && val !== null && val !== '') cleanFields[f.key] = val;
      });

      let photoStr = '';
      if (typeof b.attachmentPhoto === 'string' && b.attachmentPhoto.startsWith('data:image/')) {
        if (b.attachmentPhoto.length <= 360000) photoStr = b.attachmentPhoto; // <= ~260KB JPEG
      }

      const summaryParts = (tpl.fields || [])
        .filter((f) => cleanFields[f.key] !== undefined && cleanFields[f.key] !== '')
        .map((f) => `${f.label}: ${cleanFields[f.key]}${f.unit ? ' ' + f.unit : ''}`);

      const actor = auditSafety ? auditSafety.getReqUsername(req) : 'Utilisateur';
      const rec = await Maintenance.create({
        deviceId: String(b.deviceId || (dbTruck && dbTruck.deviceId) || ''),
        truckName: String(b.truckName || (dbTruck && dbTruck.truckName) || b.deviceId),
        type: tpl.name,
        location: String(b.location || 'Atelier Biskra').trim(),
        odometer: Math.max(0, Math.round(Number(b.odometer) || (dbTruck && dbTruck.odometer) || 0)),
        date: b.date ? new Date(b.date) : new Date(),
        exitDate: b.date ? new Date(b.date) : new Date(),
        cost: Math.max(0, Math.round(Number(b.cost) || 0)),
        technician: String(b.technician || actor).trim(),
        description: summaryParts.join(' · '),
        note: String(b.note || '').trim(),
        status: 'termine',
        isAuto: false,
        verified: true,
        verifiedBy: actor,
        verifiedAt: new Date(),
        chassisNumber: (dbTruck && dbTruck.chassisNumber) || '',
        immatriculation: (dbTruck && dbTruck.immatriculation) || '',
        parts: [{
          templateSlug: tpl.slug,
          templateName: tpl.name,
          category: tpl.category,
          customFields: cleanFields,
          attachmentPhoto: photoStr || undefined
        }]
      });

      await DynamicMaintenanceTemplate.updateOne({ _id: tpl._id }, { $inc: { usageCount: 1 } });

      if (auditSafety) {
        req._auditRecorded = true;
        await auditSafety.recordSafetyBackupAndAudit({
          req,
          source: 'APP',
          action: 'ADD_DYNAMIC_MAINTENANCE',
          collectionName: 'Maintenance',
          targetSummary: `${rec.truckName} — ${tpl.name}`,
          beforeSummary: 'Nouvelle intervention pièce IA',
          afterSummary: `${summaryParts.slice(0, 4).join(' · ')}${rec.cost ? ` · ${rec.cost} DA` : ''}`,
          itemCount: 1,
          isMajor: false,
          beforeSnapshots: [{ collectionName: 'Maintenance', docs: [], createdIds: [rec._id] }]
        });
      }

      res.json({ success: true, record: rec });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 6. Searchable history of all dynamic AI component maintenance entries (by truck, part, ref, S/N)
  app.get('/api/dynamic-maintenance/records', checkAccess, async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const truck = String(req.query.truck || '').trim().toLowerCase();
      const slug = String(req.query.slug || '').trim().toLowerCase();
      const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));

      const raw = await Maintenance.find({ 'parts.templateSlug': { $exists: true }, status: { $nin: ['annule', 'annulé', 'cancelled'] } })
        .sort({ date: -1 })
        .limit(400)
        .lean();

      const filtered = raw.filter((r) => {
        const p0 = Array.isArray(r.parts) ? r.parts[0] : null;
        if (slug && (!p0 || String(p0.templateSlug || '').toLowerCase() !== slug)) return false;
        if (truck && !String(r.truckName || '').toLowerCase().includes(truck)) return false;
        if (q) {
          const hay = JSON.stringify({ truck: r.truckName, type: r.type, desc: r.description, note: r.note, tech: r.technician, fields: p0 && p0.customFields }).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      res.json({ success: true, count: filtered.length, records: filtered.slice(0, limit) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

module.exports = { registerRoutes, DynamicMaintenanceTemplate };
