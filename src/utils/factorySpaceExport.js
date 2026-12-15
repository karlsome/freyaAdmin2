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
};

export function sortRows(rows, sort) {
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

// Same tables with each one's on-screen sort applied.
export function withSort(nodes, sorts = {}) {
  return nodes.map((n) => (sorts[n.id] ? { ...n, rows: sortRows(n.rows, sorts[n.id]) } : n));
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

// ─── CSV ──────────────────────────────────────────────────────────────────────
function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportSpaceCsv(nodes, range, { suffix } = {}) {
  const lines = [
    [`期間`, range.from, range.to].map(csvCell).join(","),
    FLAT_HEADER.map(csvCell).join(","),
    ...flatRows(nodes).map((row) => row.map(csvCell).join(",")),
  ];
  // BOM so Excel opens the Japanese text correctly
  download(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${baseName(range, suffix)}.csv`);
}

// ─── Excel ────────────────────────────────────────────────────────────────────
// Sheet 1 = summary per factory × process, Sheet 2 = every row, then one sheet per factory.
export async function exportSpaceExcel(nodes, range, factories, { suffix } = {}) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const period = range.from === range.to ? range.from : `${range.from} 〜 ${range.to}`;

  const summary = XLSX.utils.aoa_to_sheet([["期間", period], [], SUMMARY_HEADER, ...summaryRows(nodes)]);
  summary["!cols"] = [{ wch: 12 }, { wch: 16 }, { wch: 8 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, summary, "集計");

  const all = XLSX.utils.aoa_to_sheet([FLAT_HEADER, ...flatRows(nodes)]);
  all["!cols"] = [{ wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 24 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, all, "全データ");

  const used = new Set(["集計", "全データ"]);
  factories.forEach((factory) => {
    const own = dataNodes(nodes).filter((n) => n.factory === factory);
    if (own.length === 0) return;
    const aoa = [[factoryTitle(factory)], ["期間", period]];
    own.forEach((n) => {
      aoa.push([]);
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
    ws["!cols"] = [{ wch: 14 }, { wch: 26 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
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
export async function exportSpacePdf(nodes, range, factories, factoryColor, { suffix } = {}) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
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
    const own = dataNodes(nodes).filter((n) => n.factory === factory);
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
      const summary = n.kind === "psa"
        ? `ロール ${n.sum.rolls.toLocaleString()} / 完了 ${n.sum.completed.toLocaleString()} / ${n.sum.meters.toLocaleString()} m`
        : `数量 ${n.sum.total.toLocaleString()} / 不良 ${n.sum.ng.toLocaleString()} / 不良率 ${rate(n.sum.ng, n.sum.total).toFixed(2)}%`;
      doc.text(`${processLabel(n.process)}   ${summary}`, margin, y);
      y += 2;

      const head = n.kind === "psa"
        ? [["品番", "ラベル品番", "ロール", "完了", "メートル"]]
        : [["背番号", "品番", "数量", "不良", "不良率"]];
      const body = n.kind === "psa"
        ? n.rows.map((x) => [x.hinban, x.labelHinban || "", x.rolls.toLocaleString(), x.completed.toLocaleString(), x.meters.toLocaleString()])
        : n.rows.map((x) => [x.sebanggo, x.hinban, x.total.toLocaleString(), x.ng.toLocaleString(), `${rate(x.ng, x.total).toFixed(2)}%`]);
      const foot = n.kind === "psa"
        ? [["合計", "", n.sum.rolls.toLocaleString(), n.sum.completed.toLocaleString(), n.sum.meters.toLocaleString()]]
        : [["合計", "", n.sum.total.toLocaleString(), n.sum.ng.toLocaleString(), `${rate(n.sum.ng, n.sum.total).toFixed(2)}%`]];

      autoTable(doc, {
        startY: y,
        head,
        body,
        foot,
        margin: { left: margin, right: margin },
        theme: "grid",
        styles: { ...font, fontSize: 8, cellPadding: 1.4, lineColor: [225, 225, 225], lineWidth: 0.1 },
        headStyles: { ...font, fillColor: [245, 245, 245], textColor: [90, 90, 90] },
        footStyles: { ...font, fillColor: [250, 250, 250], textColor: [20, 20, 20] },
        columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
        didParseCell: (data) => {
          if (data.column.index >= 2) data.cell.styles.halign = "right";
          if (n.kind !== "psa" && data.section === "body" && data.column.index === 3 && Number(String(data.cell.raw).replace(/,/g, "")) > 0) {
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
