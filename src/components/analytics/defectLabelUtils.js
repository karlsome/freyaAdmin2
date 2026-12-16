/**
 * Utility to resolve defect labels dynamically from defectDefinitions collection
 * or server-provided process defect labels.
 */
export function resolveDefectLabels({
  collectionName = "kensaDB",
  defectAnalysis = [],
  defectDefinitions = [],
  selectedModel = "",
  isJa = true,
}) {
  const analysis = defectAnalysis?.[0] || {};

  // For non-kensaDB processes (pressDB, slitDB, SRSDB), use server-provided defectLabels
  if (collectionName !== "kensaDB") {
    if (Array.isArray(analysis.defectLabels) && analysis.defectLabels.length > 0) {
      return analysis.defectLabels;
    }
  }

  // Generic fallback for kensaDB
  const genericLabels = Array.from({ length: 12 }, (_, i) =>
    isJa ? `カウンター${i + 1}` : `Counter ${i + 1}`
  );

  // If a specific model is selected, look up in defectDefinitions
  if (selectedModel && Array.isArray(defectDefinitions)) {
    const def = defectDefinitions.find((d) => d?.モデル === selectedModel);
    if (def) {
      const src = (!isJa && def.counters_en) ? def.counters_en : def.counters;
      const fallback = (isJa && def.counters_en) ? def.counters_en : def.counters;
      if (src && typeof src === "object") {
        return Array.from({ length: 12 }, (_, i) => {
          const key = `counter-${i + 1}`;
          const name = src[key];
          if (typeof name === "string" && name.trim()) return name.trim();
          const fb = fallback ? fallback[key] : null;
          if (typeof fb === "string" && fb.trim()) return fb.trim();
          return isJa ? `カウンター${i + 1}` : `Counter ${i + 1}`;
        });
      }
    }
  }

  return genericLabels;
}

/**
 * Wraps long defect labels into multiline arrays for Chart.js labels.
 * Splits on common separators (spaces, slashes, commas, Japanese delimiters)
 * while keeping words whole so full defect names remain completely readable without ellipses.
 */
export function wrapLabelToLines(label, maxCharsPerLine = 18) {
  if (!label || typeof label !== "string") return label || "";
  if (label.length <= maxCharsPerLine) return label;

  const tokens = label.match(/[^ \t/・、,()（）]+[ \t/・、,()（）]*/g) || [label];
  const lines = [];
  let current = "";

  for (const token of tokens) {
    if (!token) continue;
    if ((current + token).trim().length <= maxCharsPerLine) {
      current += token;
    } else {
      if (current.trim()) lines.push(current.trim());
      current = token;
    }
  }
  if (current.trim()) lines.push(current.trim());

  return lines.length > 1 ? lines : label;
}

const DEFAULT_DEFECT_FIELDS = Array.from({ length: 12 }, (_, i) => `counter${i + 1}Total`);

/**
 * One defect series for the charts: the fixed breakdown (Counters counter-1..12 on kensaDB, fixed fields on
 * press / slit / SRS) plus the dynamic defect list (不良管理) totals the server sends as `dynamicDefects`
 * ([{ id, jp, en, count }], from records with Defects[]). Entries with the same name are added together.
 * With no dynamic totals the result is the fixed breakdown exactly as before (zeros included); with dynamic
 * totals, fixed entries that are 0 are left out so the 12 empty generic counters do not crowd the chart.
 * Returns [{ label, count }].
 */
// defectFields are 'counter1Total'... = slot 0...; fall back to the position
function fixedSlotIndex(field, i) {
  const m = /^counter(\d+)Total$/.exec(String(field || ""));
  return m ? Number(m[1]) - 1 : i;
}

export function buildDefectSeries({ analysis = {}, labels = [], dynamicDefects = [], isJa = true }) {
  const fields = analysis.defectFields || DEFAULT_DEFECT_FIELDS;
  const dyn = (Array.isArray(dynamicDefects) ? dynamicDefects : [])
    .map((d) => ({
      label: String((isJa ? d?.jp || d?.en : d?.en || d?.jp) || d?.id || "?").trim(),
      count: Number(d?.count) || 0,
      sources: d?.id != null ? [{ id: d.id }] : [],
    }))
    .filter((d) => d.count > 0);
  // sources: what the drill-down asks the server for (fixed slot index / Defects[] id)
  const fixed = fields.map((field, i) => ({
    label: labels[i] || (isJa ? `カウンター${i + 1}` : `Counter ${i + 1}`),
    count: Number(analysis[field] || 0),
    sources: [{ index: fixedSlotIndex(field, i) }],
  }));
  if (!dyn.length) return fixed;
  const out = [];
  const byLabel = new Map();
  for (const item of [...fixed.filter((f) => f.count > 0), ...dyn]) {
    const hit = byLabel.get(item.label);
    if (hit) {
      hit.count += item.count;
      hit.sources = [...hit.sources, ...item.sources];
    } else {
      const entry = { ...item, sources: [...item.sources] };
      byLabel.set(item.label, entry);
      out.push(entry);
    }
  }
  return out;
}
