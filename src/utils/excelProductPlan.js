import * as xlsx from "xlsx";
import { BASE_URL } from "../services/api";

// Product (加工品) blocks of a month sheet of the master Excel: a name row
// (B<customer>/<品番>, a 背番号, …), an 出荷 row, a 生産 row and an optional code
// row. Used as each factory's required quantities (Factory List › Space view).
export function parseProductBlocks(rows) {
  const blocks = [];
  const cellText = (v) => String(v ?? "").trim();
  const dayNums = (row) => Array.from({ length: 31 }, (_, i) => Number(Number(row[5 + i] || 0).toFixed(3)) || 0);
  for (let r = 0; r + 2 < rows.length; r++) {
    const l1 = cellText(rows[r + 1]?.[3]);
    const l2 = cellText(rows[r + 2]?.[3]);
    const shipRow = l1 === "出荷" || (l1 === "受注" && cellText(rows[r + 1]?.[1]).startsWith("取数"));
    if (!shipRow || l2 !== "生産") continue;
    const codeRow = rows[r + 3] || [];
    // a 3-row block: the next row is already the next block's name
    const hasCode = !["出荷", "受注"].includes(cellText(rows[r + 4]?.[3]));
    blocks.push({
      row: r + 1,
      group: cellText(rows[r][0]),
      title: cellText(rows[r][1]),
      code: hasCode ? cellText(codeRow[1]) : "",
      ship: dayNums(rows[r + 1]),
      prod: dayNums(rows[r + 2]),
    });
    r += hasCode ? 3 : 2;
  }
  return blocks;
}

export const excelSheetName = (month) => {
  const [year, m] = month.split("-");
  return `${year}年${parseInt(m, 10)}月`;
};

export async function saveProductPlan(month, blocks) {
  const res = await fetch(BASE_URL + "api/production/sync-excel-products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ month, blocks }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.message || json.details || `HTTP ${res.status}`);
  return json;
}

// Downloads the master Excel once and saves the product plan of each month.
// Returns [{ month, ok, blocks, matched, error }]. 第一工場 data is not touched.
export async function syncProductPlanMonths(months) {
  const res = await fetch(BASE_URL + "api/production/sync-excel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ month: months[0] }),
  });
  if (!res.ok) throw new Error("Failed to fetch the Excel file from the server");
  const workbook = xlsx.read(await res.arrayBuffer(), { type: "array" });
  const out = [];
  for (const month of months) {
    const sheet = workbook.Sheets[excelSheetName(month)];
    if (!sheet) {
      out.push({ month, ok: false, error: `sheet ${excelSheetName(month)} not found` });
      continue;
    }
    const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: "" });
    try {
      const r = await saveProductPlan(month, parseProductBlocks(rows));
      out.push({ month, ok: true, blocks: r.blocks, matched: r.matched });
    } catch (err) {
      out.push({ month, ok: false, error: err.message });
    }
  }
  return out;
}
