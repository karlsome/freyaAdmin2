// Export for Factory List › Space view: every factory × process table in the
// current date range, as CSV, Excel or PDF. Labels are Japanese (the data is).

const PROCESS_JA = {
  pressDB: "プレス",
  SRSDB: "SRS",
  slitDB: "スリット",
  kensaDB: "検査",
  firstFactoryProduction: "PSA (ラミネート)",
};

function processLabel(process) {
  return PROCESS_JA[process] ?? process;
}

// Column sort rules, shared by the on-screen tables and every export.
export const SORT_FIELDS = {
  sebanggo: { value: (r) => r.sebanggo },
  hinban: { value: (r) => r.hinban },
  labelHinban: { value: (r) => r.labelHinban },
  total: { value: (r) => r.total, numeric: true },
  ng: { value: (r) => r.ng, numeric: true },
  rate: { value: (r) => rate(r.ng, r.total), numeric: true },
  rolls: { value: (r) => r.rolls, numeric: true },
  completed: { value: (r) => r.completed, numeric: true },
  meters: { value: (r) => r.meters, numeric: true },
  oldest: { value: (r) => (r.oldest ? new Date(r.oldest).getTime() : 0), numeric: true },
  required: { value: (r) => r.required, numeric: true },
  made: { value: (r) => r.made, numeric: true },
  lacking: { value: (r) => r.lacking, numeric: true },
  behind: { value: (r) => r.behind, numeric: true },
};

// Value of one day cell for the given metric (daily mode). null = nothing that day.
// metric: "qty" | "ng" | "rate" for process tables, "qty" (meters) | "rolls" for 第一工場.
export function dayMetricValue(row, date, metric, psa) {
  const d = row.days?.[date];
  if (!d) return null;
  if (psa) return metric === "rolls" ? d.rolls : d.meters;
  if (metric === "ng") return d.ng;
  if (metric === "rate") return d.total > 0 ? rate(d.ng, d.total) : null;
  return d.total;
}

export function sortRows(rows, sort) {
  // required-vs-made day columns: "req:YYYY-MM-DD" / "made:YYYY-MM-DD"
  const plan = sort?.key?.match(/^(req|made):(.+)$/);
  if (plan) {
    const dir = sort.dir === "asc" ? 1 : -1;
    const v = (r) => r.days?.[plan[2]]?.[plan[1]] ?? 0;
    return [...rows].sort((a, b) => (v(a) - v(b)) * dir);
  }
  if (sort?.key?.startsWith("day:")) {
    const date = sort.key.slice(4);
    const dir = sort.dir === "asc" ? 1 : -1;
    const v = (r) => dayMetricValue(r, date, sort.metric, sort.psa);
    // days without production go last either way
    return [...rows].sort((a, b) => {
      const va = v(a);
      const vb = v(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va - vb) * dir;
    });
  }
  const field = sort && SORT_FIELDS[sort.key];
  if (!field) return rows; // default order: as built (biggest first)
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = field.value(a);
    const vb = field.value(b);
    if (field.numeric) return ((Number(va) || 0) - (Number(vb) || 0)) * dir;
    return String(va ?? "").localeCompare(String(vb ?? ""), "ja", { numeric: true }) * dir;
  });
}

// Same tables with each one's on-screen sort applied (metrics: per-table day metric).
export function withSort(nodes, sorts = {}, metrics = {}) {
  return nodes.map((n) => {
    const sort = sorts[n.id];
    if (!sort) return n;
    const full = { ...sort, metric: metrics[n.id] ?? "qty", psa: n.kind === "psa" };
    return { ...n, rows: sortRows(n.rows, full) };
  });
}

function rate(ng, total) {
  return total > 0 ? Math.round((ng / total) * 10000) / 100 : 0;
}

function factoryTitle(name) {
  if (!name || name.endsWith("工場")) return name;
  return /[぀-ヿ一-鿿]/.test(name) ? `${name}工場` : name;
}

function baseName(range, suffix = "") {
  const period = range.from === range.to ? range.from : `${range.from}_${range.to}`;
  const extra = suffix ? `_${String(suffix).replace(/[\\/:*?"<>|]/g, "_")}` : "";
  return `工場別生産集計_${period}${extra}`;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Only tables with data (skip "no production" placeholders).
function dataNodes(nodes) {
  return nodes.filter((n) => n.kind === "table" || n.kind === "psa");
}

const FLAT_HEADER = ["工場", "工程", "コレクション", "背番号", "品番", "数量", "不良", "不良率(%)", "ラベル品番", "ロール", "完了ロール", "メートル"];

function flatRows(nodes) {
  const out = [];
  dataNodes(nodes).forEach((n) => {
    n.rows.forEach((r) => {
      if (n.kind === "psa") {
        out.push([n.factory, processLabel(n.process), n.process, "", r.hinban, "", "", "", r.labelHinban || "", r.rolls, r.completed, r.meters]);
      } else {
        out.push([n.factory, processLabel(n.process), n.process, r.sebanggo, r.hinban, r.total, r.ng, rate(r.ng, r.total), "", "", "", ""]);
      }
    });
  });
  return out;
}

function summaryRows(nodes) {
  return dataNodes(nodes).map((n) =>
    n.kind === "psa"
      ? [n.factory, processLabel(n.process), n.rows.length, "", "", "", n.sum.rolls, n.sum.completed, n.sum.meters]
      : [n.factory, processLabel(n.process), n.rows.length, n.sum.total, n.sum.ng, rate(n.sum.ng, n.sum.total), "", "", ""]
  );
}
const SUMMARY_HEADER = ["工場", "工程", "品目数", "数量", "不良", "不良率(%)", "ロール", "完了ロール", "メートル"];

// ─── Daily (one column per day) ───────────────────────────────────────────────
// daily = { dayList: [YYYY-MM-DD], metrics: { [tableId]: "qty" | "ng" | "rate" | "rolls" } }
const WEEK_JA = ["日", "月", "火", "水", "木", "金", "土"];
function dayHeader(date) {
  return `${date.slice(5).replace("-", "/")}(${WEEK_JA[new Date(`${date}T00:00:00`).getDay()]})`;
}
function metricLabel(metric, psa) {
  if (psa) return metric === "rolls" ? "ロール" : "メートル";
  if (metric === "ng") return "不良";
  if (metric === "rate") return "不良率(%)";
  return "数量";
}
function daySumValue(daySum, date, metric, psa) {
  const d = daySum?.[date];
  if (!d) return null;
  if (psa) return metric === "rolls" ? d.rolls : d.meters;
  if (metric === "ng") return d.ng;
  if (metric === "rate") return d.total > 0 ? rate(d.ng, d.total) : null;
  return d.total;
}

// Table as rows/columns with day columns. Values are raw numbers (null = no production).
function pivotTable(n, daily) {
  const psa = n.kind === "psa";
  const metric = daily.metrics?.[n.id] ?? "qty";
  const days = daily.dayList;
  const dayVals = (r) => days.map((d) => dayMetricValue(r, d, metric, psa));
  if (psa) {
    return {
      metric,
      label: metricLabel(metric, psa),
      head: ["品番", "ラベル品番", ...days.map(dayHeader), "ロール", "完了ロール", "メートル"],
      body: n.rows.map((r) => [r.hinban, r.labelHinban || "", ...dayVals(r), r.rolls, r.completed, r.meters]),
      foot: ["合計", "", ...days.map((d) => daySumValue(n.daySum, d, metric, psa)), n.sum.rolls, n.sum.completed, n.sum.meters],
      ngCol: -1,
    };
  }
  return {
    metric,
    label: metricLabel(metric, psa),
    head: ["背番号", "品番", ...days.map(dayHeader), "数量", "不良", "不良率(%)"],
    body: n.rows.map((r) => [r.sebanggo, r.hinban, ...dayVals(r), r.total, r.ng, rate(r.ng, r.total)]),
    foot: ["合計", "", ...days.map((d) => daySumValue(n.daySum, d, metric, psa)), n.sum.total, n.sum.ng, rate(n.sum.ng, n.sum.total)],
    ngCol: 2 + days.length + 1,
  };
}

// One row per part per day (easy to pivot in Excel).
const DAILY_FLAT_HEADER = ["工場", "工程", "コレクション", "日付", "背番号", "品番", "数量", "不良", "不良率(%)", "ラベル品番", "ロール", "完了ロール", "メートル"];
function dailyFlatRows(nodes, dayList) {
  const out = [];
  dataNodes(nodes).forEach((n) => {
    n.rows.forEach((r) => {
      dayList.forEach((date) => {
        const d = r.days?.[date];
        if (!d) return;
        if (n.kind === "psa") {
          out.push([n.factory, processLabel(n.process), n.process, date, "", r.hinban, "", "", "", r.labelHinban || "", d.rolls, d.completed, d.meters]);
        } else {
          out.push([n.factory, processLabel(n.process), n.process, date, r.sebanggo, r.hinban, d.total, d.ng, rate(d.ng, d.total), "", "", "", ""]);
        }
      });
    });
  });
  return out;
}

// ─── Required vs made (plan tables) ──────────────────────────────────────────
function planNodes(nodes) {
  return nodes.filter((n) => n.kind === "plan");
}
const SOURCE_JA = { noda: "野田", excel: "Excel" };
const NO_PLAN = "計画なし";
// Rows: planned parts, then parts made without a plan (source 計画なし).
function planTable(n, daily) {
  const days = daily ? n.planDays ?? daily.dayList : [];
  const reqDays = (r) => days.map((d) => r.days?.[d]?.req || null);
  const madeDays = (r) => days.map((d) => r.days?.[d]?.made || null);
  const unplannedDays = (r) => days.map((d) => r.days?.[d] || null);
  const head = daily
    ? ["背番号", "品番", "出典", ...days.map((d) => `${dayHeader(d)} 必要`), "必要数", ...days.map((d) => `${dayHeader(d)} 加工`), "加工数", "遅れ", "残り"]
    : ["背番号", "品番", "出典", "必要数", "加工数", "遅れ", "残り"];
  const body = [
    ...n.rows.map((r) => [r.sebanggo, r.hinban, SOURCE_JA[r.source] ?? r.source, ...reqDays(r), r.required, ...madeDays(r), r.made, r.behind ?? 0, r.lacking]),
    ...(n.unplanned ?? []).map((r) => [r.sebanggo, r.hinban, NO_PLAN, ...days.map(() => null), 0, ...unplannedDays(r), r.total, 0, 0]),
  ];
  const unplannedMade = (n.unplanned ?? []).reduce((a, r) => a + r.total, 0);
  const unplannedDay = (d) => (n.unplanned ?? []).reduce((a, r) => a + (r.days?.[d] || 0), 0);
  const foot = [
    "合計", "", "",
    ...days.map((d) => n.daySum?.[d]?.req || null), n.sum.required,
    ...days.map((d) => ((n.daySum?.[d]?.made || 0) + unplannedDay(d)) || null), n.sum.made + unplannedMade,
    n.sum.behind ?? 0, n.sum.lacking,
  ];
  return { head, body, foot, lackCol: head.length - 2, dayCount: days.length };
}
function planSummaryText(n) {
  const achieved = n.sum.required > 0 ? `${Math.round((n.sum.made / n.sum.required) * 100)}%` : "—";
  const week = n.planDays?.length ? `${n.planKind === "month" ? "月" : "週"} ${n.planDays[0]}〜${n.planDays[n.planDays.length - 1]} / ` : "";
  return `${week}必要数 ${n.sum.required.toLocaleString()} / 加工数 ${n.sum.made.toLocaleString()} / 遅れ ${(n.sum.behind ?? 0).toLocaleString()} / 残り ${n.sum.lacking.toLocaleString()} / 達成率 ${achieved}`;
}
// Flat rows for CSV and the Excel 必要数vs加工数 sheet (one row per part, or per part per day).
const PLAN_FLAT_HEADER = ["工場", "背番号", "品番", "出典", "必要数", "加工数", "遅れ", "残り"];
const PLAN_DAILY_FLAT_HEADER = ["工場", "日付", "背番号", "品番", "出典", "必要数", "加工数", "不足"];
function planFlatRows(nodes, daily) {
  const out = [];
  planNodes(nodes).forEach((n) => {
    const all = [
      ...n.rows.map((r) => ({ r, source: SOURCE_JA[r.source] ?? r.source, planned: true })),
      ...(n.unplanned ?? []).map((r) => ({ r, source: NO_PLAN, planned: false })),
    ];
    all.forEach(({ r, source, planned }) => {
      if (!daily) {
        out.push(planned
          ? [n.factory, r.sebanggo, r.hinban, source, r.required, r.made, r.behind ?? 0, r.lacking]
          : [n.factory, r.sebanggo, r.hinban, source, 0, r.total, 0, 0]);
        return;
      }
      (n.planDays ?? daily.dayList).forEach((d) => {
        const req = planned ? r.days?.[d]?.req || 0 : 0;
        const made = planned ? r.days?.[d]?.made || 0 : r.days?.[d] || 0;
        if (!req && !made) return;
        out.push([n.factory, d, r.sebanggo, r.hinban, source, req, made, Math.max(0, req - made)]);
      });
    });
  });
  return out;
}

// ─── CSV ──────────────────────────────────────────────────────────────────────
function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportSpaceCsv(nodes, range, { suffix, daily } = {}) {
  const lines = [[`期間`, range.from, range.to].map(csvCell).join(",")];
  if (dataNodes(nodes).length) {
    const header = daily ? DAILY_FLAT_HEADER : FLAT_HEADER;
    const rows = daily ? dailyFlatRows(nodes, daily.dayList) : flatRows(nodes);
    lines.push(header.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(",")));
  }
  if (planNodes(nodes).length) {
    if (lines.length > 1) lines.push("", csvCell("必要数 vs 加工数"));
    lines.push(
      (daily ? PLAN_DAILY_FLAT_HEADER : PLAN_FLAT_HEADER).map(csvCell).join(","),
      ...planFlatRows(nodes, daily).map((row) => row.map(csvCell).join(","))
    );
  }
  // BOM so Excel opens the Japanese text correctly
  download(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${baseName(range, suffix)}.csv`);
}

// ─── Excel ────────────────────────────────────────────────────────────────────
// Sheet 1 = summary per factory × process, Sheet 2 = every row, then one sheet per factory.
export async function exportSpaceExcel(nodes, range, factories, { suffix, daily } = {}) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const period = range.from === range.to ? range.from : `${range.from} 〜 ${range.to}`;

  const hasProd = dataNodes(nodes).length > 0;
  if (hasProd) {
  const summary = XLSX.utils.aoa_to_sheet([["期間", period], [], SUMMARY_HEADER, ...summaryRows(nodes)]);
  summary["!cols"] = [{ wch: 12 }, { wch: 16 }, { wch: 8 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, summary, "集計");

  const all = daily
    ? XLSX.utils.aoa_to_sheet([DAILY_FLAT_HEADER, ...dailyFlatRows(nodes, daily.dayList)])
    : XLSX.utils.aoa_to_sheet([FLAT_HEADER, ...flatRows(nodes)]);
  all["!cols"] = daily
    ? [{ wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }]
    : [{ wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 24 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, all, "全データ");
  }

  const used = new Set(["集計", "全データ"]);
  if (planNodes(nodes).length) {
    const ws = XLSX.utils.aoa_to_sheet([
      ["期間", period],
      [],
      daily ? PLAN_DAILY_FLAT_HEADER : PLAN_FLAT_HEADER,
      ...planFlatRows(nodes, daily),
    ]);
    ws["!cols"] = daily
      ? [{ wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 9 }, { wch: 10 }, { wch: 10 }, { wch: 10 }]
      : [{ wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 9 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, "必要数vs加工数");
    used.add("必要数vs加工数");
  }
  factories.forEach((factory) => {
    const own = nodes.filter((n) => n.factory === factory && (n.kind === "table" || n.kind === "psa" || n.kind === "plan"));
    if (own.length === 0) return;
    const aoa = [[factoryTitle(factory)], ["期間", period]];
    let widest = 0;
    own.forEach((n) => {
      aoa.push([]);
      if (n.kind === "plan") {
        const t = planTable(n, daily);
        widest = Math.max(widest, t.head.length);
        aoa.push(["必要数 vs 加工数", "", planSummaryText(n)]);
        aoa.push(t.head);
        t.body.forEach((row) => aoa.push(row.map((v) => (v == null ? "" : v))));
        aoa.push(t.foot.map((v) => (v == null ? "" : v)));
        return;
      }
      if (daily) {
        const t = pivotTable(n, daily);
        aoa.push([`${processLabel(n.process)} (${n.process})`, "", `日別: ${t.label}`]);
        aoa.push(t.head);
        t.body.forEach((row) => aoa.push(row.map((v) => (v == null ? "" : v))));
        aoa.push(t.foot.map((v) => (v == null ? "" : v)));
        return;
      }
      aoa.push([`${processLabel(n.process)} (${n.process})`]);
      if (n.kind === "psa") {
        aoa.push(["品番", "ラベル品番", "ロール", "完了ロール", "メートル"]);
        n.rows.forEach((r) => aoa.push([r.hinban, r.labelHinban || "", r.rolls, r.completed, r.meters]));
        aoa.push(["合計", "", n.sum.rolls, n.sum.completed, n.sum.meters]);
      } else {
        aoa.push(["背番号", "品番", "数量", "不良", "不良率(%)"]);
        n.rows.forEach((r) => aoa.push([r.sebanggo, r.hinban, r.total, r.ng, rate(r.ng, r.total)]));
        aoa.push(["合計", "", n.sum.total, n.sum.ng, rate(n.sum.ng, n.sum.total)]);
      }
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const baseCols = daily
      ? [{ wch: 14 }, { wch: 26 }, ...daily.dayList.map(() => ({ wch: 10 })), { wch: 10 }, { wch: 10 }, { wch: 10 }]
      : [{ wch: 14 }, { wch: 26 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
    while (baseCols.length < widest) baseCols.push({ wch: 10 });
    ws["!cols"] = baseCols;
    // sheet names: max 31 chars, no []:*?/\ , unique
    let name = String(factory).replace(/[[\]:*?/\\]/g, "_").slice(0, 31) || "Sheet";
    while (used.has(name)) name = `${name.slice(0, 28)}_${used.size}`;
    used.add(name);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });

  XLSX.writeFile(wb, `${baseName(range, suffix)}.xlsx`);
}

// ─── PDF ──────────────────────────────────────────────────────────────────────
let fontBase64 = null;
async function loadJapaneseFont(doc) {
  if (!fontBase64) {
    const res = await fetch(`${import.meta.env.BASE_URL}fonts/NotoSansJP-Regular.ttf`);
    if (!res.ok) throw new Error(`Font HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length)));
    }
    fontBase64 = btoa(binary);
  }
  doc.addFileToVFS("NotoSansJP-Regular.ttf", fontBase64);
  doc.addFont("NotoSansJP-Regular.ttf", "NotoSansJP", "normal");
  doc.setFont("NotoSansJP", "normal");
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return [71, 85, 105];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// One section per factory (big title), one table per process.
export async function exportSpacePdf(nodes, range, factories, factoryColor, { suffix, daily } = {}) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const planDays = planNodes(nodes).length && daily ? daily.dayList.length * 2 : 0;
  const landscape = Boolean(daily) && (daily.dayList.length > 5 || planDays > 4);
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "mm", format: "a4" });
  await loadJapaneseFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const period = range.from === range.to ? range.from : `${range.from} 〜 ${range.to}`;
  const font = { font: "NotoSansJP", fontStyle: "normal" };

  doc.setFontSize(16);
  doc.setTextColor(20, 20, 20);
  doc.text("工場別 生産集計", margin, 18);
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text(`期間: ${period}`, margin, 24);
  let y = 32;

  const ensureSpace = (needed) => {
    if (y + needed > pageH - margin) {
      doc.addPage();
      doc.setFont("NotoSansJP", "normal");
      y = margin + 4;
    }
  };

  factories.forEach((factory) => {
    const own = nodes.filter((n) => n.factory === factory && (n.kind === "table" || n.kind === "psa" || n.kind === "plan"));
    if (own.length === 0) return;
    ensureSpace(30);
    const [r, g, b] = hexToRgb(factoryColor?.get(factory));
    doc.setFontSize(15);
    doc.setTextColor(r, g, b);
    doc.text(factoryTitle(factory), margin, y);
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(0.5);
    doc.line(margin, y + 2, pageW - margin, y + 2);
    y += 8;

    own.forEach((n) => {
      ensureSpace(24);
      doc.setFontSize(10);
      doc.setTextColor(40, 40, 40);
      if (n.kind === "plan") {
        const t = planTable(n, daily);
        doc.text(`必要数 vs 加工数   ${planSummaryText(n)}`, margin, y);
        y += 2;
        const cell = (v) => (v == null || v === "" ? "" : typeof v === "number" ? v.toLocaleString() : v);
        const wide = t.head.length > 14;
        autoTable(doc, {
          startY: y,
          head: [t.head],
          body: t.body.map((row) => row.map(cell)),
          foot: [t.foot.map(cell)],
          margin: { left: margin, right: margin },
          theme: "grid",
          styles: { ...font, fontSize: wide ? 6 : 8, cellPadding: wide ? 0.8 : 1.4, lineColor: [225, 225, 225], lineWidth: 0.1 },
          headStyles: { ...font, fillColor: [245, 245, 245], textColor: [90, 90, 90] },
          footStyles: { ...font, fillColor: [250, 250, 250], textColor: [20, 20, 20] },
          didParseCell: (data) => {
            if (data.column.index >= 3) data.cell.styles.halign = "right";
            const ci = data.column.index;
            // required block light red, made block light green (like the screen)
            if (data.section === "head" && ci >= 3 && ci < t.lackCol) {
              data.cell.styles.fillColor = ci <= 3 + t.dayCount ? [253, 236, 236] : [232, 246, 238];
            }
            const positive = Number(String(data.cell.raw).replace(/,/g, "")) > 0;
            if (data.section !== "head" && ci === t.lackCol && positive) data.cell.styles.textColor = [200, 30, 30];
            if (data.section !== "head" && ci === t.lackCol + 1 && positive) data.cell.styles.textColor = [200, 120, 0];
          },
          willDrawPage: () => doc.setFont("NotoSansJP", "normal"),
        });
        y = doc.lastAutoTable.finalY + 7;
        return;
      }
      const summary = n.kind === "psa"
        ? `ロール ${n.sum.rolls.toLocaleString()} / 完了 ${n.sum.completed.toLocaleString()} / ${n.sum.meters.toLocaleString()} m`
        : `数量 ${n.sum.total.toLocaleString()} / 不良 ${n.sum.ng.toLocaleString()} / 不良率 ${rate(n.sum.ng, n.sum.total).toFixed(2)}%`;
      const pivot = daily ? pivotTable(n, daily) : null;
      doc.text(`${processLabel(n.process)}   ${summary}${pivot ? `   (日別: ${pivot.label})` : ""}`, margin, y);
      y += 2;

      const fmtCell = (v, isRate) => (v == null || v === "" ? "" : typeof v === "number" ? (isRate ? `${v.toFixed(2)}%` : v.toLocaleString()) : v);
      const rateCols = new Set();
      if (pivot) {
        if (n.kind !== "psa") rateCols.add(pivot.head.length - 1);
        if (n.kind !== "psa" && pivot.metric === "rate") daily.dayList.forEach((_, i) => rateCols.add(2 + i));
      }
      const head = pivot ? [pivot.head] : n.kind === "psa"
        ? [["品番", "ラベル品番", "ロール", "完了", "メートル"]]
        : [["背番号", "品番", "数量", "不良", "不良率"]];
      const body = pivot ? pivot.body.map((row) => row.map((v, i) => fmtCell(v, rateCols.has(i)))) : n.kind === "psa"
        ? n.rows.map((x) => [x.hinban, x.labelHinban || "", x.rolls.toLocaleString(), x.completed.toLocaleString(), x.meters.toLocaleString()])
        : n.rows.map((x) => [x.sebanggo, x.hinban, x.total.toLocaleString(), x.ng.toLocaleString(), `${rate(x.ng, x.total).toFixed(2)}%`]);
      const foot = pivot ? [pivot.foot.map((v, i) => fmtCell(v, rateCols.has(i)))] : n.kind === "psa"
        ? [["合計", "", n.sum.rolls.toLocaleString(), n.sum.completed.toLocaleString(), n.sum.meters.toLocaleString()]]
        : [["合計", "", n.sum.total.toLocaleString(), n.sum.ng.toLocaleString(), `${rate(n.sum.ng, n.sum.total).toFixed(2)}%`]];

      autoTable(doc, {
        startY: y,
        head,
        body,
        foot,
        margin: { left: margin, right: margin },
        theme: "grid",
        styles: { ...font, fontSize: pivot && daily.dayList.length > 7 ? 7 : 8, cellPadding: 1.4, lineColor: [225, 225, 225], lineWidth: 0.1 },
        headStyles: { ...font, fillColor: [245, 245, 245], textColor: [90, 90, 90] },
        footStyles: { ...font, fillColor: [250, 250, 250], textColor: [20, 20, 20] },
        columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
        didParseCell: (data) => {
          if (data.column.index >= 2) data.cell.styles.halign = "right";
          const ngIdx = pivot ? pivot.ngCol : 3;
          const isNgDay = pivot && n.kind !== "psa" && pivot.metric === "ng" && data.column.index >= 2 && data.column.index < 2 + daily.dayList.length;
          if (n.kind !== "psa" && data.section === "body" && (data.column.index === ngIdx || isNgDay) && Number(String(data.cell.raw).replace(/,/g, "")) > 0) {
            data.cell.styles.textColor = [200, 30, 30];
          }
        },
        willDrawPage: () => doc.setFont("NotoSansJP", "normal"),
      });
      y = doc.lastAutoTable.finalY + 7;
    });
    y += 4;
  });

  // page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(`${i} / ${pages}`, pageW - margin, pageH - 6, { align: "right" });
  }

  doc.save(`${baseName(range, suffix)}.pdf`);
}
