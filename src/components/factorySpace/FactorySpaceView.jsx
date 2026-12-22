import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clearRequiredPlanCache, fetchFactorySpaceSummary, fetchMasterFactories, fetchMaterialStock, fetchRequiredPlan, query as dbQuery } from "../../services/api";
import MasterProductDetailModal from "../MasterProductDetailModal";
import { syncProductPlanMonths } from "../../utils/excelProductPlan";
import { useLanguage } from "../../contexts/LanguageContext";
import { exportSpaceCsv, exportSpaceExcel, exportSpacePdf, sortRows, withSort, dayMetricValue } from "../../utils/factorySpaceExport";
import { getDefectStatus } from "../../utils/statusHelpers";
import DayRecordsModal from "./DayRecordsModal";
import MaterialStockModal from "./MaterialStockModal";
import RecordDetailModal from "../RecordDetailModal";
import FirstFactoryDetailModal from "../FirstFactoryDetailModal";

// ─── Factory List › Space view ────────────────────────────────────────────────
// A free canvas (pan / zoom) with one table per factory × process. Tables can be
// dragged anywhere; positions and the camera are kept in this browser only.

const LAYOUT_KEY = "freya.factorySpace.layout.v4"; // x relative to the factory's flow spot
const OLD_LAYOUT_KEY = "freya.factorySpace.layout.v3"; // absolute x, no longer read
const VIEW_KEY = "freya.factorySpace.view.v1";
const SORT_KEY = "freya.factorySpace.sort.v1";
const OLD_LAYOUT_DAILY_KEY = "freya.factorySpace.layout.daily.v1"; // no longer used (one arrangement now)
const METRIC_KEY = "freya.factorySpace.metric.v1";
const OLD_MODE_KEY = "freya.factorySpace.mode.v1"; // mode is kept with the range now
// { preset: "today" | "week" | "month" } (rolls with the date) or { from, to },
// plus mode: "summary" | "daily" chosen for that range
const RANGE_KEY = "freya.factorySpace.range.v1";
// { [tableId]: { summary: { w, h }, daily: { w, h }, cols: { [columnKey]: deltaPx } } }
// w = table width before column changes, h = fixed height (rows scroll), cols = how much
// each column was widened (+) or narrowed (-); "day" = every day column of the table.
const SIZE_KEY = "freya.factorySpace.size.v1";
const HIDDEN_KEY = "freya.factorySpace.hidden.v1"; // factories the user hid: [name, ...]
const HIDDEN_PROC_KEY = "freya.factorySpace.hiddenProcesses.v1"; // table types hidden in every factory: [process, ...]

const NODE_W = 400; // summary table width
const STOCK_W = 530; // 材料在庫 table: wide enough for every header and a full 材料品番
const DAY_W = 58; // one day column in daily mode
const DAILY_BASE_W = 410; // daily table width without the day columns
const MAX_DAILY_DAYS = 31; // a whole month
const COL_GAP = 220; // between factories
const PROC_GAP = 40; // between process tables of one factory
const GROUP_PAD = 28; // space between a factory's title and its tables
const GROUP_HEAD = 96; // title area above the tables
const CLUSTER_GAP = 300; // tables of one factory further apart than this get their own title
const MIN_SCALE = 0.1;
const MAX_SCALE = 2.5;
const FOCUS_SCALE = 1.1;
const ANIM_MS = 360;
const ROW_H = 26;
const HEADER_H = 24;

const PROCESS_ORDER = ["pressDB", "SRSDB", "slitDB", "kensaDB", "firstFactoryProduction", "plan", "materialStock"]; // 材料在庫 last (right-most) by default
const STOCK_DAYS = 30; // 材料在庫: rolls printed in the last N days
const PROCESS_META = {
  pressDB: { en: "Press", ja: "プレス", accent: "#2563eb" },
  SRSDB: { en: "SRS", ja: "SRS", accent: "#7c3aed" },
  slitDB: { en: "Slit", ja: "スリット", accent: "#0891b2" },
  kensaDB: { en: "Inspection", ja: "検査", accent: "#059669" },
  firstFactoryProduction: { en: "PSA (laminating)", ja: "PSA (ラミネート)", accent: "#d97706" },
  materialStock: { en: "Material stock", ja: "材料在庫", accent: "#0f766e" },
  plan: { en: "Required vs made", ja: "必要数 vs 加工数", accent: "#dc2626" },
};
const FACTORY_COLORS = ["#d97706", "#2563eb", "#059669", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#475569"];

const TEXT = {
  from: ["From", "開始"],
  to: ["To", "終了"],
  today: ["Today", "今日"],
  thisWeek: ["This week", "今週"],
  hideFactory: ["Hide this factory's tables", "この工場の表を隠す"],
  tmFreeze: ["Freeze", "固定"],
  tmFreezeCols: ["Freeze columns up to \"{c}\"", "「{c}」までの列を固定"],
  tmFreezeRows: ["Freeze the header + first {n} rows", "見出し＋先頭 {n} 行を固定"],
  tmUnfreezeCols: ["Unfreeze columns", "列の固定を解除"],
  tmUnfreezeRows: ["Unfreeze rows", "行の固定を解除"],
  tmNoScrollX: ["Takes effect when the table scrolls sideways: drag its right edge to make it narrower", "表が横にスクロールすると効きます（右端をドラッグして狭く）"],
  tmNoScrollY: ["Takes effect when the table scrolls: drag its bottom edge to make it shorter", "表がスクロールすると効きます（下端をドラッグして低く）"],
  tmCopy: ["Copy", "コピー"],
  tmCopySel: ["Copy selection ({n} cells)", "選択範囲をコピー（{n} セル）"],
  tmCopyRow: ["Copy row", "行をコピー"],
  tmCopyCol: ["Copy column \"{c}\"", "「{c}」列をコピー"],
  tmCopyTable: ["Copy table (with headers and total)", "表全体をコピー（見出し・合計つき）"],
  tmColumns: ["Columns", "列"],
  tmHideCol: ["Hide column \"{c}\"", "「{c}」列を隠す"],
  tmHideDays: ["Hide all \"{g}\" day columns", "「{g}」の日別列をすべて隠す"],
  tmShowDays: ["Show \"{g}\" day columns", "「{g}」の日別列を表示"],
  tmShowCol: ["Show \"{c}\"", "「{c}」を表示"],
  tmShowAll: ["Show all hidden columns", "隠した列をすべて表示"],
  tmDays: ["Days", "日別"],
  tmNoHideFlex: ["This column sets the table width", "この列は表の幅を決める列です"],
  showFactory: ["Show this factory's tables", "この工場の表を表示"],
  tablesLabel: ["Tables", "表"],
  hideProcess: ["Hide this table in every factory", "すべての工場でこの表を隠す"],
  showProcess: ["Show this table in every factory", "すべての工場でこの表を表示"],
  allTablesHidden: ["All tables are hidden. Tick a table type above to show it.", "すべての表が非表示です。上の表の種類にチェックを入れると表示されます。"],
  zoomFactory: ["Zoom to this factory", "この工場へ移動"],
  showAll: ["Show all", "すべて表示"],
  hideAll: ["Hide all", "すべて隠す"],
  allHidden: ["All factories are hidden. Tick a factory above to show it.", "すべての工場が非表示です。上の工場にチェックを入れると表示されます。"],
  thisMonth: ["This month", "今月"],
  search: ["Search 背番号, 品番, factory, process", "背番号・品番・工場・工程で検索"],
  matches: ["matches", "件"],
  noMatch: ["No match", "該当なし"],
  refresh: ["Refresh", "更新"],
  fit: ["Fit all", "全体表示"],
  resetLayout: ["Reset layout", "配置をリセット"],
  resetConfirm: ["Put every table back in its default place?", "すべての表を初期配置に戻しますか？"],
  resetFactory: ["Put this factory's tables back in their default place", "この工場の表を初期配置に戻す"],
  loading: ["Loading", "読み込み中"],
  noProduction: ["No production in this range", "この期間の生産はありません"],
  parts: ["parts", "品目"],
  materials: ["materials", "材料"],
  stockRolls: ["Rolls in stock", "在庫ロール"],
  stockOldest: ["Oldest", "最古"],
  stockWindow: ["Printed in", "対象期間"],
  stockDaysN: ["last {n} days", "過去 {n} 日"],
  materialSeiban: ["Material", "材料背番号"],
  materialHinban: ["Material part no.", "材料品番"],
  openStock: ["Show these rolls and their lots", "このロールとロットを表示"],
  stockMeters: ["Meters", "メートル"],
  metersHint: ["Roll length from the material master (梱包数) × rolls", "材料マスターの梱包数 (ロール長) × ロール数"],
  metersPartial: ["{n} roll(s) have no length in the material master", "{n} 本は材料マスターに長さがありません"],
  stockEmpty: ["No unscanned rolls", "未スキャンのロールはありません"],
  noFactory: ["no product in masterDB uses this material", "この材料を使う製品がマスターにありません"],
  alsoUsedIn: ["also used in", "他の使用工場:"],
  noFactoryNote: ["Amber: no product in masterDB uses this material yet", "オレンジ: この材料を使う製品がマスターにありません"],
  total: ["Total", "数量"],
  ng: ["NG", "不良"],
  rate: ["Rate", "不良率"],
  rolls: ["Rolls", "ロール"],
  completed: ["Completed", "完了"],
  meters: ["Meters", "メートル"],
  labelHinban: ["Label", "ラベル"],
  sum: ["Total", "合計"],
  hint: ["Scroll: zoom · Middle-drag or Space + drag: pan · Middle double-click: fit all · Click: select (Shift adds) · Drag on empty space: select several · Drag a table: move selection · Arrow keys: nudge · Drag a factory title: move its tables", "スクロール: ズーム・中ボタン / Space + ドラッグ: 移動・中ボタンをダブルクリック: 全体表示・クリック: 選択 (Shift で追加)・空白をドラッグ: 範囲選択・表をドラッグ: 選択中を移動・矢印キー: 微調整・工場名をドラッグ: その表を移動"],
  loadError: ["Could not load data", "データを読み込めませんでした"],
  export: ["Export", "エクスポート"],
  exporting: ["Exporting", "出力中"],
  exportNote: ["All tables in the selected period", "選択期間のすべての表"],
  exportFailed: ["Export failed", "エクスポートに失敗しました"],
  exportTable: ["Export this table", "この表をエクスポート"],
  summary: ["Summary", "集計"],
  daily: ["Daily", "日別"],
  dailyDisabled: ["Daily columns: choose 2 to 31 days", "日別表示は 2〜31 日の期間で使えます"],
  dailyNeedsServer: ["Daily columns need the updated server", "日別表示にはサーバーの更新が必要です"],
  qty: ["Qty", "数量"],
  showInDays: ["Day cells show", "日別セルの表示"],
  openDay: ["Show the records for this day", "この日のレコードを表示"],
  openProduct: ["Show the product record (masterDB)", "製品レコードを表示 (masterDB)"],
  productMissing: ["Not found in masterDB", "masterDBに見つかりません"],
  productLoading: ["Loading product…", "製品を読み込み中…"],
  openTotal: ["Show the records behind this total", "合計のレコードを表示"],
  required: ["Required", "必要数"],
  requiredExcel: ["Required (Noda / Excel 生産)", "必要数 (野田 / Excel 生産)"],
  madePress: ["Made (press)", "加工した (プレス)"],
  made: ["Made", "加工数"],
  lacking: ["Lacking", "足りない分"],
  behind: ["Behind", "遅れ"],
  behindTitle: ["Required up to today minus made", "今日までの必要数 − 加工数"],
  leftWeek: ["Left this week", "今週の残り"],
  leftShort: ["Left", "残り"],
  leftTitle: ["Required for the whole week(s) minus made", "週全体の必要数 − 加工数"],
  upcoming: ["upcoming", "予定"],
  weekOf: ["Week", "週"],
  monthOf: ["Month", "月"],
  weeksOf: ["Weeks", "週"],
  leftMonth: ["Left this month", "今月の残り"],
  leftWeeks: ["Left in these weeks", "期間内の残り"],
  achieved: ["Achieved", "達成率"],
  unplanned: ["Made without a plan (not in Noda or the Excel)", "計画がない加工 (野田・Excelにない)"],
  planNotSynced: ["Excel plan not synced for", "Excel計画が未同期:"],
  planSyncHint: ["press Sync Excel", "「Excel同期」を押してください"],
  syncExcel: ["Sync Excel", "Excel同期"],
  syncExcelTitle: ["Load the required quantities (生産 row) for the months in this range from the master Excel now. 第一工場 data is not changed. It also syncs automatically every day at 2:00 (this month and next).", "この期間の月の必要数（生産）を今すぐマスターExcelから読み込みます。第一工場のデータは変わりません。毎日 2:00 にも自動同期されます（今月と来月）。"],
  syncing: ["Syncing Excel… (about a minute)", "Excel同期中…（約1分）"],
  synced: ["Excel synced", "Excel同期完了"],
  syncFailed: ["Excel sync failed", "Excel同期失敗"],
  plans: ["plans", "件"],
  matchedWord: ["matched", "照合"],
  sum2: ["Sum", "合計"],
  count: ["Count", "個数"],
  average: ["Average", "平均"],
  copyHint: ["Cmd/Ctrl+C copies", "Cmd/Ctrl+Cでコピー"],
  copied: ["Copied", "コピーしました"],
  dragToMove: ["Drag here to move the table", "ここをドラッグして移動"],
  resizeTable: ["Drag to resize the table", "ドラッグでサイズ変更"],
  resizeCol: ["Drag to resize, double-click to fit", "ドラッグで幅変更・ダブルクリックで自動調整"],
  sourceNoda: ["Required from Noda (customer orders, by 納入指示日)", "必要数: 野田（客先注文・納入指示日）"],
  sourceExcel: ["Required from the Excel plan (生産 row)", "必要数: Excel計画（生産）"],
  exportNoteSelected: ["Selected tables only ({n})", "選択中の表のみ ({n} 件)"],
  selected: ["{n} selected", "{n} 件選択中"],
  clearSelection: ["Clear (Esc)", "解除 (Esc)"],
};

// 小瀬 -> 小瀬工場; names already ending in 工場 or in latin letters (SCNA, NFH) stay as they are
function factoryTitle(name) {
  if (!name || name.endsWith("工場")) return name;
  return /[\u3040-\u30ff\u4e00-\u9fff]/.test(name) ? `${name}工場` : name;
}

// ─── helpers ──────────────────────────────────────────────────────────────────
function dayStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function presetRange(kind) {
  const now = new Date();
  if (kind === "week" || kind === "last7") {
    // Monday of this week to today ("last7" = the old 7-days preset, saved before)
    const start = new Date(now);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return { from: dayStr(start), to: todayStr() };
  }
  if (kind === "month") return { from: dayStr(new Date(now.getFullYear(), now.getMonth(), 1)), to: todayStr() };
  return { from: todayStr(), to: todayStr() };
}

function todayStr() {
  return dayStr(new Date());
}
function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: layout just won't persist
  }
}
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
function norm(s) {
  return String(s ?? "").normalize("NFKC").toLowerCase().trim();
}
function fmt(n) {
  return (Number(n) || 0).toLocaleString();
}
function rateOf(ng, total) {
  return total > 0 ? Math.round((ng / total) * 10000) / 100 : 0;
}
// Same rule and colors as the Cards tab (statusHelpers.getDefectStatus):
// >= 2.0% red, >= 1.5% amber, below that green. NG counts are red (text-error).
function rateClass(rate) {
  return getDefectStatus(rate).valueColor;
}
const NG_CLASS = "text-error font-bold";
// process key used by the shared RecordDetailModal
const RECORD_PROCESS_NAME = { pressDB: "Press", kensaDB: "Kensa", SRSDB: "SRS", slitDB: "Slit" };
const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function weekdayOf(date, isJa) {
  const d = new Date(`${date}T00:00:00`).getDay();
  return isJa ? WEEKDAYS_JA[d] : WEEKDAYS_EN[d];
}
function dayCellText(row, date, metric, psa) {
  const v = dayMetricValue(row, date, metric, psa);
  if (v == null) return "";
  if (!psa && metric === "rate") return `${v.toFixed(2)}%`;
  return fmt(v);
}
function dayCellClass(row, date, metric, psa) {
  const v = dayMetricValue(row, date, metric, psa);
  if (v == null) return "";
  if (psa) return "text-[var(--text-primary)]";
  if (metric === "ng") return v > 0 ? NG_CLASS : "text-[var(--text-muted)]";
  if (metric === "rate") return `font-bold ${rateClass(v)}`;
  return "text-[var(--text-primary)]";
}
function daySumText(daySum, date, metric, psa) {
  const d = daySum?.[date];
  if (!d) return "";
  if (psa) return fmt(metric === "rolls" ? d.rolls : d.meters);
  if (metric === "ng") return fmt(d.ng);
  if (metric === "rate") return d.total > 0 ? `${rateOf(d.ng, d.total).toFixed(2)}%` : "";
  return fmt(d.total);
}
function estimateHeight(node) {
  if (node.kind === "empty") return 90;
  if (node.kind === "plan") return 200 + node.rows.length * ROW_H;
  return 140 + node.rows.length * ROW_H;
}

// Column sizing: the key a column's width is saved under (all day columns share one).
const DAY_COL_KEY = "day";
// 品番 (flex) column: its narrowest width while the table scrolls sideways (not part of the table width)
const FLEX_COL_KEY = "__flex";
const MIN_COL_W = 28;
const MIN_FLEX_W = 56; // 品番 column
const MIN_TABLE_W = 260; // a table can be dragged this narrow (its columns then scroll sideways)
function colSizeKey(c) {
  return /^(day|req|made):/.test(c.sortKey || "") ? DAY_COL_KEY : c.sortKey;
}
// Total width the column changes add to a table.
function colDeltaSum(node, cols, daily, dayCount) {
  let sum = 0;
  Object.entries(cols || {}).forEach(([k, d]) => {
    if (k === FLEX_COL_KEY) return;
    if (k === DAY_COL_KEY) {
      if (daily && node.kind !== "stock") sum += node.kind === "plan" ? d * 2 * (node.planDays?.length ?? dayCount) : d * dayCount;
    } else sum += d;
  });
  return sum;
}
// Number in a cell's text ("1,234", "2.81%"), or null.
function cellNumber(text) {
  const t = String(text ?? "").trim();
  if (!/^-?[\d,]+(\.\d+)?%?$/.test(t)) return null;
  const n = Number(t.replace(/[,%]/g, ""));
  return Number.isFinite(n) ? n : null;
}

// Required vs made: a month range (1st .. today or month end) covers the whole month;
// anything else covers whole weeks, Monday to Sunday, around the selected range.
function planRangeFor(from, to, today) {
  const month = from.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const last = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
  if (from.endsWith("-01") && from !== to && to.slice(0, 7) === month && (to === today || to === last)) {
    return { from, to: last, kind: "month" };
  }
  const w = weekRange(from, to);
  return { ...w, kind: datesBetween(w.from, w.to).length > 7 ? "weeks" : "week" };
}
function weekRange(from, to) {
  const d1 = new Date(`${from}T00:00:00`);
  d1.setDate(d1.getDate() - ((d1.getDay() + 6) % 7)); // back to Monday
  const d2 = new Date(`${to}T00:00:00`);
  d2.setDate(d2.getDate() + ((7 - d2.getDay()) % 7)); // on to Sunday
  return { from: dayStr(d1), to: dayStr(d2) };
}

// All dates from..to (inclusive), YYYY-MM-DD.
function datesBetween(from, to) {
  const out = [];
  if (!from || !to || from > to) return out;
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  while (d <= end && out.length < 400) {
    out.push(dayStr(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const PLAN_W = 540; // required-vs-made table, Summary mode
const PLAN_DAILY_BASE_W = 600; // + two day columns (required, made) per day
function nodeWidth(node, daily, dayCount) {
  if (node.kind === "plan") return daily ? PLAN_DAILY_BASE_W + 2 * dayCount * DAY_W : PLAN_W;
  if (node.kind === "stock") return STOCK_W;
  if (!daily || node.kind === "empty") return NODE_W;
  return DAILY_BASE_W + dayCount * DAY_W;
}

// Turn the API response into nodes, one per factory × process (+ one empty node
// for a factory that made nothing in the range, so it stays on the map).
// With per-day rows (byDay), each part row also gets row.days[date].
function buildNodes(data, masterFactories, { daily = false, dayCount = 1, plan = null, planMade = null, planDays = [], planKind = "week", today = "", stock = null } = {}) {
  const byId = new Map();
  const ensure = (factory, process, kind) => {
    const id = `${factory}::${process}`;
    if (!byId.has(id)) byId.set(id, { id, factory, process, kind, rows: [], rowMap: new Map() });
    return byId.get(id);
  };
  const rowOf = (node, key, init) => {
    if (!node.rowMap.has(key)) {
      const row = { key, ...init, days: {} };
      node.rowMap.set(key, row);
      node.rows.push(row);
    }
    return node.rowMap.get(key);
  };

  (data?.rows ?? []).forEach((r) => {
    const factory = r.factory || "—";
    const node = ensure(factory, r.process, "table");
    const row = rowOf(node, `${r.sebanggo}|${r.hinban}`, { sebanggo: r.sebanggo, hinban: r.hinban, total: 0, ng: 0, records: 0 });
    const total = Number(r.total) || 0;
    const ng = Number(r.ng) || 0;
    row.total += total;
    row.ng += ng;
    row.records += Number(r.records) || 0;
    if (r.date) {
      const d = row.days[r.date] || (row.days[r.date] = { total: 0, ng: 0 });
      d.total += total;
      d.ng += ng;
    }
  });
  (data?.firstFactory ?? []).forEach((r) => {
    const node = ensure("第一工場", "firstFactoryProduction", "psa");
    const row = rowOf(node, r.hinban, { hinban: r.hinban, labelHinban: r.labelHinban, hinmei: r.hinmei, rolls: 0, completed: 0, meters: 0 });
    const rolls = Number(r.rolls) || 0;
    const completed = Number(r.completed) || 0;
    const meters = Number(r.meters) || 0;
    row.rolls += rolls;
    row.completed += completed;
    row.meters = Math.round((row.meters + meters) * 10) / 10;
    if (r.date) {
      const d = row.days[r.date] || (row.days[r.date] = { rolls: 0, completed: 0, meters: 0 });
      d.rolls += rolls;
      d.completed += completed;
      d.meters = Math.round((d.meters + meters) * 10) / 10;
    }
  });

  byId.forEach((node) => {
    delete node.rowMap;
    node.width = nodeWidth(node, daily, dayCount);
    node.daySum = {};
    if (node.kind === "psa") {
      node.rows.sort((a, b) => b.meters - a.meters);
      node.sum = node.rows.reduce(
        (s, r) => ({ rolls: s.rolls + r.rolls, completed: s.completed + r.completed, meters: s.meters + r.meters }),
        { rolls: 0, completed: 0, meters: 0 }
      );
      node.sum.meters = Math.round(node.sum.meters * 10) / 10;
      node.rows.forEach((r) => Object.entries(r.days).forEach(([date, d]) => {
        const t = node.daySum[date] || (node.daySum[date] = { rolls: 0, completed: 0, meters: 0 });
        t.rolls += d.rolls;
        t.completed += d.completed;
        t.meters = Math.round((t.meters + d.meters) * 10) / 10;
      }));
    } else {
      node.rows.sort((a, b) => b.total - a.total);
      node.sum = node.rows.reduce((s, r) => ({ total: s.total + r.total, ng: s.ng + r.ng }), { total: 0, ng: 0 });
      node.rows.forEach((r) => Object.entries(r.days).forEach(([date, d]) => {
        const t = node.daySum[date] || (node.daySum[date] = { total: 0, ng: 0 });
        t.total += d.total;
        t.ng += d.ng;
      }));
    }
  });

  if (data) addPlanNodes(byId, planMade ?? data, plan, daily, { planDays, planKind, today });

  // 材料在庫 (not tied to the date range): one table per factory the material belongs to
  // (masterDB 工場 of the products using it); materials no product uses stay with 第一工場,
  // where they were printed. One row per material, the rolls ride along for the pop-up.
  if (data && stock?.materials) {
    const byFactory = new Map();
    stock.materials.forEach((m) => {
      const factory = m.factory || "第一工場";
      if (!byFactory.has(factory)) byFactory.set(factory, []);
      byFactory.get(factory).push({
        key: m.seiban,
        sebanggo: m.seiban,
        hinban: m.materialHinban || "",
        rolls: m.count,
        meters: m.meters,
        metersUnknown: m.metersUnknown || 0,
        oldest: m.oldest,
        noFactory: !m.factory,
        otherFactories: Object.keys(m.factoryCounts || {}).filter((f) => f !== m.factory),
        lotText: m.rolls.map((r) => r.lot).join(" "),
        stockRolls: m.rolls,
        days: {},
      });
    });
    byFactory.forEach((rows, factory) => {
      const node = { id: `${factory}::materialStock`, factory, process: "materialStock", kind: "stock", rows, stockDays: stock.days };
      node.width = nodeWidth(node, daily, dayCount);
      node.daySum = {};
      node.sum = { rolls: rows.reduce((s, r) => s + r.rolls, 0), meters: Math.round(rows.reduce((s, r) => s + (r.meters || 0), 0) * 10) / 10, materials: rows.length, oldest: rows.reduce((o, r) => (r.oldest && (!o || r.oldest < o) ? r.oldest : o), null) };
      byId.set(node.id, node);
    });
  }

  const seen = new Set();
  const factories = [];
  const addFactory = (f) => {
    if (f && !seen.has(f)) {
      seen.add(f);
      factories.push(f);
    }
  };
  addFactory("第一工場");
  (masterFactories ?? []).forEach(addFactory);
  byId.forEach((n) => addFactory(n.factory));

  // nothing loaded yet: don't show "no production" placeholders
  if (!data) return { nodes: [], factories };

  const nodes = [];
  factories.forEach((factory) => {
    const own = PROCESS_ORDER.map((p) => byId.get(`${factory}::${p}`)).filter(Boolean);
    // unknown process names (future collections) go last
    byId.forEach((n) => {
      if (n.factory === factory && !PROCESS_ORDER.includes(n.process)) own.push(n);
    });
    if (own.length === 0) {
      nodes.push({ id: `${factory}::_empty`, factory, process: null, kind: "empty", rows: [], sum: null, width: NODE_W, daySum: {} });
    } else {
      nodes.push(...own);
    }
  });
  return { nodes, factories };
}

// Required vs made, one table per factory that has Excel plan rows in the range:
// required = Excel product plan (生産 row), made = pressDB. Parts made without a
// plan are kept apart (node.unplanned).
function addPlanNodes(byId, data, plan, daily, { planDays, planKind, today }) {
  if (!plan) return;
  // Made is grouped by the part's masterDB 工場 (the same factory as its requirement),
  // whichever factory actually pressed it; parts not in masterDB keep the press factory.
  const made = new Map(); // factory -> Map(key -> { key, sebanggo, hinban, total, days })
  (data.rows ?? []).forEach((r) => {
    if (r.process !== "pressDB") return;
    const key = `${r.sebanggo}|${r.hinban}`;
    const factory = plan.partFactory?.[key] || r.factory || "—";
    if (!made.has(factory)) made.set(factory, new Map());
    const m = made.get(factory);
    if (!m.has(key)) m.set(key, { key, sebanggo: r.sebanggo, hinban: r.hinban, total: 0, days: {} });
    const row = m.get(key);
    const qty = Number(r.total) || 0;
    row.total += qty;
    if (r.date) row.days[r.date] = (row.days[r.date] || 0) + qty;
  });
  // every factory with a requirement or with press work in the range gets a table
  const byFactory = new Map([...made.keys()].filter((f) => f !== "—").map((f) => [f, []]));
  (plan.rows ?? []).forEach((p) => {
    if (!byFactory.has(p.factory)) byFactory.set(p.factory, []);
    byFactory.get(p.factory).push(p);
  });
  byFactory.forEach((rawList, factory) => {
    const m = made.get(factory) ?? new Map();
    // masterDB can hold the same 品番 twice under different 背番号 (e.g. 26Bチ and
    // H7_26Bﾁ): one Excel block then matches both. Keep the one press actually made
    // (or the first), so the requirement isn't counted twice.
    const byHinban = new Map();
    rawList.forEach((p) => {
      const k = p.source === "noda" ? `${p.sebanggo}|${p.hinban}` : p.hinban;
      const cur = byHinban.get(k);
      const madeHere = m.has(`${p.sebanggo}|${p.hinban}`);
      if (!cur || (!cur.madeHere && madeHere)) byHinban.set(k, { p, madeHere });
    });
    const list = [...byHinban.values()].map((x) => x.p);
    const daySum = {};
    const rows = list.map((p) => {
      const key = `${p.sebanggo}|${p.hinban}`;
      const mm = m.get(key);
      const days = {};
      Object.entries(p.days || {}).forEach(([d, q]) => { days[d] = { req: q, made: 0 }; });
      Object.entries(mm?.days || {}).forEach(([d, q]) => { days[d] = { req: days[d]?.req ?? 0, made: q }; });
      Object.entries(days).forEach(([d, v]) => {
        const t = daySum[d] || (daySum[d] = { req: 0, made: 0 });
        t.req += v.req;
        t.made += v.made;
      });
      const required = Number(p.total) || 0;
      const madeTotal = mm?.total ?? 0;
      // due so far = required on days up to today
      const due = Object.entries(p.days || {}).reduce((a, [d, q]) => (d <= today ? a + q : a), 0);
      return {
        key, sebanggo: p.sebanggo, hinban: p.hinban, source: p.source || "excel",
        required, made: madeTotal, due,
        // made comes from every factory that pressed it when masterDB knows the part's 工場
        madeAnyFactory: Boolean(plan.partFactory?.[key]),
        behind: Math.max(0, due - madeTotal), // late now
        lacking: Math.max(0, required - madeTotal), // left for the whole week(s)
        days,
      };
    }).sort((a, b) => b.required - a.required);
    const planned = new Set(rows.map((r) => r.key));
    const unplanned = [...m.values()].filter((x) => !planned.has(x.key)).sort((a, b) => b.total - a.total);
    const sum = rows.reduce(
      (s, r) => ({ required: s.required + r.required, made: s.made + r.made, lacking: s.lacking + r.lacking, behind: s.behind + r.behind, due: s.due + r.due }),
      { required: 0, made: 0, lacking: 0, behind: 0, due: 0 }
    );
    const node = { id: `${factory}::plan`, factory, process: "plan", kind: "plan", rows, unplanned, sum, daySum, planDays, planKind, today };
    node.width = nodeWidth(node, daily, planDays.length);
    byId.set(node.id, node);
  });
}

// Base layout, in Summary-width coordinates (every table NODE_W wide).
// Factories go in order. Each one's "flow spot" (cursor) is COL_GAP after the
// tables already placed in the rows it occupies (0 when nothing is there), so a
// factory follows whatever came before it, whatever the date range brought in.
// - a factory never arranged: its tables side by side from the flow spot, y 0;
// - an arranged factory: saved x is relative to its flow spot (saved y is
//   absolute), so it keeps its inner arrangement and any extra gap the user gave
//   it; a new table of it goes right of its saved tables;
// - anything that would still overlap is pushed right, clear of it.
// pin: { factory: cursor } holds a factory's flow spot still while it is dragged.
// Returns { pos: { id: {x, y} } (absolute base), cursors: { factory: cursor } }.
// expandLayout() then makes room for wide (Daily) tables.
function computeLayout(nodes, factories, saved, heights = {}, pin = {}) {
  const pos = {};
  const cursors = {};
  const byFactory = new Map(factories.map((f) => [f, []]));
  nodes.forEach((n) => {
    if (!byFactory.has(n.factory)) byFactory.set(n.factory, []);
    byFactory.get(n.factory).push(n);
  });
  const hOf = (n) => heights[n.id] ?? estimateHeight(n);
  const placed = []; // { x, y, y2 }

  byFactory.forEach((own, factory) => {
    if (own.length === 0) return;
    // local layout: x from the flow spot, y absolute
    const local = [];
    const savedOwn = own.filter((n) => saved[n.id]);
    if (savedOwn.length) {
      let x = Math.max(...savedOwn.map((n) => saved[n.id].x + NODE_W)) + PROC_GAP;
      const y = Math.min(...savedOwn.map((n) => saved[n.id].y));
      own.forEach((n) => {
        if (saved[n.id]) {
          local.push({ n, x: saved[n.id].x, y: saved[n.id].y });
        } else {
          local.push({ n, x, y });
          x += NODE_W + PROC_GAP;
        }
      });
    } else {
      own.forEach((n, i) => local.push({ n, x: i * (NODE_W + PROC_GAP), y: 0 }));
    }
    const y1 = Math.min(...local.map((b) => b.y));
    const y2 = Math.max(...local.map((b) => b.y + hOf(b.n)));
    let cursor = pin[factory];
    if (cursor == null) {
      const inRow = placed.filter((m) => m.y < y2 && y1 < m.y2);
      cursor = inRow.length ? Math.max(...inRow.map((m) => m.x + NODE_W)) + COL_GAP : 0;
    }
    cursors[factory] = cursor;
    const block = local.map((b) => ({ ...b, x: cursor + b.x }));
    // still overlapping something placed (e.g. dragged onto it): pushed right
    let shift = 0;
    block.forEach((b) => {
      const by2 = b.y + hOf(b.n);
      placed.forEach((m) => {
        if (m.y < by2 && b.y < m.y2 && b.x + shift < m.x + NODE_W && m.x < b.x + shift + NODE_W) {
          shift = Math.max(shift, m.x + NODE_W + COL_GAP - b.x);
        }
      });
    });
    block.forEach((b) => {
      pos[b.n.id] = { x: b.x + shift, y: b.y };
      placed.push({ x: b.x + shift, y: b.y, y2: b.y + hOf(b.n) });
    });
  });
  return { pos, cursors };
}

// Base positions -> on-screen positions.
// 1. Inside a factory, left to right: a table wider than NODE_W (Daily) pushes the
//    tables to its right in the same row, keeping every gap exactly as arranged.
// 2. Then factories as whole blocks, left to right: a factory moves right just
//    enough to keep its gap to the factories before it (the arranged gap, or
//    COL_GAP when they overlapped in the base, e.g. a factory that gained tables
//    in a longer range). A factory's tables always stay together.
// At Summary width with nothing overlapping, this is the base arrangement.
function expandLayout(base, nodes, heights, factories) {
  const items = nodes
    .filter((n) => base[n.id])
    .map((n) => {
      const p = base[n.id];
      const h = heights[n.id] ?? estimateHeight(n);
      return { id: n.id, factory: n.factory, bx: p.x, y: p.y, y2: p.y + h, w: n.width ?? NODE_W, x: p.x };
    });
  const sameRow = (a, b) => a.y < b.y2 && b.y < a.y2;
  const order = (a, b) => a.bx - b.bx || a.y - b.y || (a.id < b.id ? -1 : 1);

  // 1. per factory
  const byFactory = new Map();
  items.forEach((it) => {
    if (!byFactory.has(it.factory)) byFactory.set(it.factory, []);
    byFactory.get(it.factory).push(it);
  });
  byFactory.forEach((list) => {
    list.sort(order);
    list.forEach((n, i) => {
      let x = n.bx;
      for (let k = 0; k < i; k += 1) {
        const m = list[k];
        if (!sameRow(m, n)) continue;
        const baseGap = n.bx - (m.bx + NODE_W);
        x = Math.max(x, m.x + m.w + (baseGap >= 0 ? baseGap : PROC_GAP));
      }
      n.x = x;
    });
  });

  // 2. factories as blocks
  const rank = new Map((factories ?? []).map((f, i) => [f, i]));
  const blocks = [...byFactory.entries()]
    .map(([factory, list]) => ({ factory, list, minX: Math.min(...list.map((it) => it.bx)) }))
    .sort((a, b) => a.minX - b.minX || (rank.get(a.factory) ?? 0) - (rank.get(b.factory) ?? 0));
  const placed = [];
  blocks.forEach((blk) => {
    let shift = 0;
    blk.list.forEach((n) => {
      placed.forEach((m) => {
        if (!sameRow(m, n)) return;
        const baseGap = n.bx - (m.bx + NODE_W);
        const gap = baseGap >= 0 ? baseGap : COL_GAP;
        // only tables that start right of m's start need to clear it
        if (n.bx < m.bx && baseGap < 0 && n.bx + NODE_W <= m.bx) return;
        shift = Math.max(shift, m.x + m.w + gap - n.x);
      });
    });
    blk.list.forEach((n) => {
      n.x += shift;
      placed.push(n);
    });
  });

  const out = {};
  items.forEach((it) => {
    out[it.id] = { x: it.x, y: it.y };
  });
  return out;
}

function findMatches(nodes, query) {
  const q = norm(query);
  if (!q) return [];
  const out = [];
  nodes.forEach((n) => {
    const meta = PROCESS_META[n.process];
    const nodeText = [n.factory, n.process, meta?.en, meta?.ja].map(norm).join(" ");
    const rowHits = n.rows.filter((r) =>
      [r.sebanggo, r.hinban, r.labelHinban, r.hinmei, r.lotText].some((v) => v && norm(v).includes(q))
    );
    if (rowHits.length) rowHits.forEach((r) => out.push({ nodeId: n.id, rowKey: r.key }));
    else if (nodeText.includes(q)) out.push({ nodeId: n.id, rowKey: null });
  });
  return out;
}

// ─── One table on the canvas ──────────────────────────────────────────────────
const SpaceNode = memo(function SpaceNode({
  node, x, y, z, color, dimmed, highlighted, selected, matchedRows, activeRowKey, isJa, onMeasure, sort, onSort, onOpenStock,
  onExportNode, exportBusy, dayList, emptyDays, metric = "qty", onMetric, onOpenDay, unsyncedDays,
  cellSel, copyRef, onOpenProduct, onSelStats, onTableView, onHiddenWidth, onCopyText,
}) {
  const ref = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unplannedOpenRaw, setUnplannedOpen] = useState(null); // null = default
  const unplannedOpen = unplannedOpenRaw ?? node.rows.length === 0;
  const L = (k) => TEXT[k][isJa ? 1 : 0];
  const meta = PROCESS_META[node.process] ?? { en: node.process, ja: node.process, accent: "#64748b" };
  const psa = node.kind === "psa";
  const daily = Boolean(dayList?.length);
  const fullSort = useMemo(
    () => (sort?.key?.startsWith("day:") ? { ...sort, metric, psa } : sort),
    [sort, metric, psa]
  );
  const dayCols = (dayList ?? []).map((date, di) => ({
    sepLeft: di === 0,
    label: date.slice(5).replace("-", "/"),
    sub: weekdayOf(date, isJa),
    sortKey: `day:${date}`,
    numeric: true,
    width: DAY_W,
    right: true,
    dim: emptyDays?.has(date),
    cell: (r) => dayCellText(r, date, metric, psa),
    cls: (r) => dayCellClass(r, date, metric, psa),
    onCell: (r) => (r.days?.[date] ? () => onOpenDay(node, r, date) : null),
    cellTitle: L("openDay"),
  }));
  const daySumCells = (dayList ?? []).map((date) => ({
    value: daySumText(node.daySum, date, metric, psa),
    dim: emptyDays?.has(date),
    cls: !psa && metric === "rate" && node.daySum?.[date]?.total > 0
      ? rateClass(rateOf(node.daySum[date].ng, node.daySum[date].total))
      : "",
  }));
  const fixedH = node.fixedH ?? null;
  const tableProps = { cols: node.cols, fixedH: Boolean(fixedH), cellSel, copyRef, isJa, onSelStats, nodeId: node.id, view: node.tableView, onTableView, onHiddenWidth, onCopyText };
  // 背番号 / 品番 open the masterDB product record
  const productCell = { onCell: (r) => () => onOpenProduct(node.factory, r), cellTitle: L("openProduct") };
  const metricOptions = psa
    ? [["qty", "m"], ["rolls", L("rolls")]]
    : [["qty", L("qty")], ["ng", "NG"], ["rate", L("rate")]];

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    onMeasure(node.id, el.offsetHeight);
    const ro = new ResizeObserver(() => onMeasure(node.id, el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [node.id, onMeasure]);

  return (
    <div
      ref={ref}
      data-space-node={node.id}
      className={`group/node absolute left-0 top-0 rounded-[8px] border bg-[var(--surface)] shadow-sm select-none transition-[opacity,box-shadow] duration-200 ${fixedH ? "flex flex-col" : ""} ${
        selected
          ? "border-blue-500 ring-[3px] ring-blue-500/40"
          : highlighted
            ? "border-amber-500 ring-2 ring-amber-400/50"
            : "border-[var(--border)] hover:border-[var(--border-strong)]"
      }`}
      style={{ transform: `translate(${x}px, ${y}px)`, width: node.width, height: fixedH ?? undefined, zIndex: menuOpen ? 100000 : z, opacity: dimmed ? 0.28 : 1 }}
    >
      {/* header = the drag handle */}
      <div
        data-node-head
        title={L("dragToMove")}
        className="flex flex-shrink-0 cursor-grab items-center gap-2 rounded-t-[8px] px-3 pt-2.5 pb-2 border-b border-[var(--border)] active:cursor-grabbing"
      >
        <span className="h-2.5 w-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
        <span className="text-[11px] font-bold text-[var(--text-primary)]">{node.factory}</span>
        {node.process && (
          <>
            <span className="text-[var(--text-muted)] text-[11px]">/</span>
            <span className="text-[13px] font-bold" style={{ color: meta.accent }}>{isJa ? meta.ja : meta.en}</span>
            <span className="text-[10px] font-mono text-[var(--text-muted)]">
              {node.kind === "plan" && node.planDays?.length
                ? `${L(node.planKind === "month" ? "monthOf" : node.planKind === "weeks" ? "weeksOf" : "weekOf")} ${node.planDays[0].slice(5).replace("-", "/")}–${node.planDays[node.planDays.length - 1].slice(5).replace("-", "/")}`
                : node.process}
            </span>
          </>
        )}
        {node.kind !== "empty" && (
          <>
            {daily && node.kind !== "plan" && node.kind !== "stock" && (
              <div
                data-no-drag
                title={L("showInDays")}
                className="ml-auto inline-flex rounded-[5px] border border-[var(--border)] bg-[var(--surface-hover)] p-0.5 gap-0.5"
              >
                {metricOptions.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onMetric(node.id, key)}
                    className={`h-5 cursor-pointer rounded-[3px] px-1.5 text-[10px] font-semibold ${
                      metric === key
                        ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <span className={`${daily && node.kind !== "plan" && node.kind !== "stock" ? "" : "ml-auto "}text-[10px] font-mono text-[var(--text-muted)]`}>
              {node.rows.length} {L(node.kind === "stock" ? "materials" : "parts")}
            </span>
            {node.kind !== "stock" && <NodeExportMenu
              open={menuOpen}
              setOpen={setMenuOpen}
              busy={exportBusy}
              title={L("exportTable")}
              onExport={(kind) => onExportNode(node.id, kind)}
            />}
          </>
        )}
      </div>

      {node.kind === "empty" && (
        <div className="px-3 py-5 text-center text-xs text-[var(--text-muted)]">{L("noProduction")}</div>
      )}

      {node.kind === "table" && (
        <>
          <div className="grid flex-shrink-0 grid-cols-3 gap-2 mx-3 my-2.5 p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
            <Stat label={L("total")} value={fmt(node.sum.total)} />
            <Stat label={L("ng")} value={fmt(node.sum.ng)} />
            <Stat
              label={L("rate")}
              value={`${rateOf(node.sum.ng, node.sum.total).toFixed(2)}%`}
              className={rateClass(rateOf(node.sum.ng, node.sum.total))}
            />
          </div>
          <NodeTable
            columns={[
              { label: "背番号", sortKey: "sebanggo", width: 76, cell: (r) => r.sebanggo || "—", cls: () => "font-bold text-[var(--text-primary)]", ...productCell },
              { label: "品番", sortKey: "hinban", cell: (r) => r.hinban || "—", title: (r) => r.hinban, cls: () => "text-[var(--text-muted)]", ...productCell },
              ...dayCols,
              { label: L("total"), sortKey: "total", sepLeft: daily, numeric: true, width: 66, right: true, cell: (r) => fmt(r.total), cls: () => "text-[var(--text-primary)]", onCell: (r) => () => onOpenDay(node, r, null), cellTitle: L("openTotal") },
              { label: L("ng"), sortKey: "ng", numeric: true, width: 46, right: true, cell: (r) => fmt(r.ng), cls: (r) => (r.ng > 0 ? NG_CLASS : "text-[var(--text-muted)]") },
              { label: L("rate"), sortKey: "rate", numeric: true, width: 62, right: true, cell: (r) => `${rateOf(r.ng, r.total).toFixed(2)}%`, cls: (r) => `font-bold ${rateClass(rateOf(r.ng, r.total))}` },
            ]}
            rows={node.rows}
            sumCells={[
              { span: 2, value: L("sum") },
              ...daySumCells,
              { value: fmt(node.sum.total) },
              { value: fmt(node.sum.ng) },
              { value: `${rateOf(node.sum.ng, node.sum.total).toFixed(2)}%`, cls: rateClass(rateOf(node.sum.ng, node.sum.total)) },
            ]}
            matchedRows={matchedRows}
            sort={fullSort}
            onSort={(key, numeric) => onSort(node.id, key, numeric)}
            activeRowKey={activeRowKey}
            {...tableProps}
          />
        </>
      )}

      {node.kind === "plan" && (() => {
        const days = daily ? node.planDays ?? [] : [];
        const future = (d) => d > node.today;
        const dimDay = (d) => future(d) || unsyncedDays?.has(d);
        const dayCol = (d, i, kind) => ({
          group: kind,
          groupLabel: kind === "req" ? L("requiredExcel") : L("madePress"),
          groupCls: kind === "req" ? "bg-red-500/10 text-red-700 dark:text-red-300" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          sepLeft: i === 0,
          label: d.slice(5).replace("-", "/"),
          sub: future(d) ? `${weekdayOf(d, isJa)} · ${L("upcoming")}` : weekdayOf(d, isJa),
          sortKey: `${kind}:${d}`,
          numeric: true,
          width: DAY_W,
          right: true,
          dim: dimDay(d),
          cell: (r) => (kind === "made" && future(d) ? "" : r.days?.[d]?.[kind] ? fmt(r.days[d][kind]) : ""),
          ...(kind === "made" ? { onCell: (r) => (!future(d) && r.days?.[d]?.made ? () => onOpenDay(node, r, d) : null), cellTitle: L("openDay") } : {}),
          cls: (r) => {
            const v = r.days?.[d];
            if (kind === "req" && future(d)) return "text-[var(--text-muted)]";
            if (kind === "made" && v?.req > 0 && (v.made || 0) < v.req) return "text-amber-600 font-semibold";
            return "text-[var(--text-primary)]";
          },
        });
        const reqGroup = { group: "req", groupLabel: L("requiredExcel"), groupCls: "bg-red-500/10 text-red-700 dark:text-red-300" };
        const madeGroup = { group: "made", groupLabel: L("madePress"), groupCls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" };
        const lackCls = (v) => (v > 0 ? NG_CLASS : "text-[var(--status-normal,#16a34a)] font-bold");
        const columns = [
          {
            label: "背番号",
            sortKey: "sebanggo",
            width: 104,
            title: (r) => (r.source === "noda" ? L("sourceNoda") : L("sourceExcel")),
            text: (r) => r.sebanggo || "",
            cell: (r) => (
              <span className="inline-flex items-center gap-1">
                {r.sebanggo || "—"}
                <span
                  title={r.source === "noda" ? L("sourceNoda") : L("sourceExcel")}
                  className={`rounded-[3px] px-1 text-[8px] font-semibold leading-[13px] ${
                    r.source === "noda" ? "bg-violet-500/15 text-violet-700 dark:text-violet-300" : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  }`}
                >
                  {r.source === "noda" ? "Noda" : "Excel"}
                </span>
              </span>
            ),
            cls: () => "font-bold text-[var(--text-primary)]",
            ...productCell,
          },
          { label: "品番", sortKey: "hinban", cell: (r) => r.hinban || "—", title: (r) => r.hinban, cls: () => "text-[var(--text-muted)]", ...productCell },
          ...days.map((d, i) => dayCol(d, i, "req")),
          { ...reqGroup, label: daily ? L("total") : L("required"), sortKey: "required", sepLeft: !daily, numeric: true, width: 70, right: true, cell: (r) => fmt(r.required), cls: () => "font-bold text-[var(--text-primary)]" },
          ...days.map((d, i) => dayCol(d, i, "made")),
          { ...madeGroup, label: daily ? L("total") : L("made"), sortKey: "made", sepLeft: !daily, numeric: true, width: 66, right: true, cell: (r) => fmt(r.made), cls: () => "font-bold text-[var(--text-primary)]", onCell: (r) => (r.made ? () => onOpenDay(node, r, null) : null), cellTitle: L("openTotal") },
          { label: L("behind"), sortKey: "behind", sepLeft: true, numeric: true, width: 66, right: true, cell: (r) => fmt(r.behind), cls: (r) => lackCls(r.behind), title: () => L("behindTitle") },
          { label: L("leftShort"), sortKey: "lacking", numeric: true, width: 70, right: true, cell: (r) => fmt(r.lacking), cls: (r) => (r.lacking > 0 ? "font-bold text-amber-600" : lackCls(0)), title: () => L("leftTitle") },
        ];
        const sumCells = [
          { span: 2, value: L("sum") },
          ...days.map((d) => ({ value: node.daySum?.[d]?.req ? fmt(node.daySum[d].req) : "" })),
          { value: fmt(node.sum.required) },
          ...days.map((d) => ({ value: !future(d) && node.daySum?.[d]?.made ? fmt(node.daySum[d].made) : "" })),
          { value: fmt(node.sum.made) },
          { value: fmt(node.sum.behind), cls: lackCls(node.sum.behind) },
          { value: fmt(node.sum.lacking), cls: node.sum.lacking > 0 ? "text-amber-600" : lackCls(0) },
        ];
        const achieved = node.sum.required > 0 ? Math.min(999, (node.sum.made / node.sum.required) * 100) : 0;
        return (
          <>
            <div className="grid flex-shrink-0 grid-cols-5 gap-2 mx-3 my-2.5 p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
              <Stat label={L("required")} value={fmt(node.sum.required)} />
              <Stat label={L("made")} value={fmt(node.sum.made)} />
              <Stat label={L("behind")} value={fmt(node.sum.behind)} className={lackCls(node.sum.behind)} />
              <Stat label={L(node.planKind === "month" ? "leftMonth" : node.planKind === "weeks" ? "leftWeeks" : "leftWeek")} value={fmt(node.sum.lacking)} className={node.sum.lacking > 0 ? "text-amber-600" : lackCls(0)} />
              <Stat
                label={L("achieved")}
                value={node.sum.required > 0 ? `${achieved.toFixed(0)}%` : "—"}
                className={node.sum.required <= 0 ? "text-[var(--text-muted)]" : achieved >= 100 ? "text-[var(--status-normal,#16a34a)]" : "text-amber-600"}
              />
            </div>
            <NodeTable
              columns={columns}
              rows={node.rows}
              sumCells={sumCells}
              matchedRows={matchedRows}
              sort={sort}
              onSort={(key, numeric) => onSort(node.id, key, numeric)}
              activeRowKey={activeRowKey}
              {...tableProps}
            />
            {node.unplanned.length > 0 && (
              <div className={`mx-3 mb-3 flex-shrink-0 rounded-[6px] border border-[var(--border)] ${fixedH ? "max-h-[45%] overflow-auto overscroll-contain" : ""}`} data-space-scroll={fixedH ? "" : undefined}>
                <button
                  type="button"
                  data-no-drag
                  onClick={() => setUnplannedOpen((o) => !(o ?? node.rows.length === 0))}
                  className="flex w-full cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{unplannedOpen ? "expand_less" : "expand_more"}</span>
                  {L("unplanned")} ({node.unplanned.length})
                  <span className="ml-auto font-mono">{fmt(node.unplanned.reduce((s2, r) => s2 + r.total, 0))}</span>
                </button>
                {unplannedOpen && (
                  <table className="w-full table-fixed text-[11px] font-mono border-t border-[var(--border)]">
                    <colgroup><col style={{ width: 76 }} /><col /><col style={{ width: 70 }} /></colgroup>
                    <tbody>
                      {node.unplanned.map((r) => (
                        <tr key={r.key} className="border-b border-[var(--border)] last:border-b-0" style={{ height: ROW_H }}>
                          <td className="pl-2.5 font-bold text-[var(--text-primary)] truncate">
                            <button type="button" data-no-drag title={L("openProduct")} onClick={() => onOpenProduct(node.factory, r)} className="max-w-full cursor-pointer truncate text-left underline-offset-2 hover:underline">
                              {r.sebanggo || "—"}
                            </button>
                          </td>
                          <td className="pl-1.5 text-[var(--text-muted)] truncate" title={r.hinban}>
                            <button type="button" data-no-drag title={L("openProduct")} onClick={() => onOpenProduct(node.factory, r)} className="max-w-full cursor-pointer truncate text-left underline-offset-2 hover:underline">
                              {r.hinban || "—"}
                            </button>
                          </td>
                          <td className="pr-2.5 text-right text-[var(--text-primary)]">{fmt(r.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </>
        );
      })()}

      {node.kind === "psa" && (
        <>
          <div className="grid flex-shrink-0 grid-cols-3 gap-2 mx-3 my-2.5 p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
            <Stat label={L("rolls")} value={fmt(node.sum.rolls)} />
            <Stat label={L("completed")} value={`${fmt(node.sum.completed)} / ${fmt(node.sum.rolls)}`} />
            <Stat label={L("meters")} value={`${fmt(node.sum.meters)} m`} />
          </div>
          <NodeTable
            columns={[
              { label: "品番", sortKey: "hinban", cell: (r) => r.hinban || "—", title: (r) => `${r.hinban}${r.hinmei ? ` ${r.hinmei}` : ""}`, cls: () => "font-bold text-[var(--text-primary)]" },
              { label: L("labelHinban"), sortKey: "labelHinban", width: 64, cell: (r) => r.labelHinban || "—", cls: () => "text-[var(--text-muted)]" },
              ...dayCols,
              { label: L("rolls"), sortKey: "rolls", sepLeft: daily, numeric: true, width: 50, right: true, cell: (r) => fmt(r.rolls), cls: () => "text-[var(--text-primary)]" },
              { label: L("completed"), sortKey: "completed", numeric: true, width: 74, right: true, cell: (r) => fmt(r.completed), cls: () => "text-[var(--text-primary)]" },
              { label: "m", sortKey: "meters", numeric: true, width: 64, right: true, cell: (r) => fmt(r.meters), cls: () => "text-[var(--text-primary)]", onCell: (r) => () => onOpenDay(node, r, null), cellTitle: L("openTotal") },
            ]}
            rows={node.rows}
            sumCells={[
              { span: 2, value: L("sum") },
              ...daySumCells,
              { value: fmt(node.sum.rolls) },
              { value: fmt(node.sum.completed) },
              { value: fmt(node.sum.meters) },
            ]}
            matchedRows={matchedRows}
            sort={fullSort}
            onSort={(key, numeric) => onSort(node.id, key, numeric)}
            activeRowKey={activeRowKey}
            {...tableProps}
          />
        </>
      )}

      {node.kind === "stock" && (
        <>
          <div className="grid flex-shrink-0 grid-cols-3 gap-2 mx-3 my-2.5 p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
            <Stat label={L("stockRolls")} value={fmt(node.sum.rolls)} />
            <Stat label={L("stockWindow")} value={L("stockDaysN").replace("{n}", node.stockDays ?? STOCK_DAYS)} />
            <Stat
              label={L("stockOldest")}
              value={node.sum.oldest ? `${new Date(node.sum.oldest).getMonth() + 1}/${new Date(node.sum.oldest).getDate()}` : "—"}
            />
          </div>
          {node.rows.length === 0 ? (
            <div className="px-3 pb-4 text-center text-xs text-[var(--text-muted)]">{L("stockEmpty")}</div>
          ) : (
            <NodeTable
              columns={[
                {
                  label: L("materialSeiban"), sortKey: "sebanggo", width: 96, cell: (r) => r.sebanggo || "—",
                  title: (r) => (r.noFactory ? `${r.sebanggo} · ${L("noFactory")}` : r.otherFactories?.length ? `${r.sebanggo} · ${L("alsoUsedIn")} ${r.otherFactories.join(", ")}` : r.sebanggo),
                  cls: (r) => (r.noFactory ? "font-bold text-amber-600" : "font-bold text-[var(--text-primary)]"),
                },
                { label: L("materialHinban"), sortKey: "hinban", cell: (r) => r.hinban || "—", title: (r) => r.hinban, cls: () => "text-[var(--text-muted)]" },
                { label: L("stockOldest"), sortKey: "oldest", width: 78, right: true, cell: (r) => (r.oldest ? `${new Date(r.oldest).getMonth() + 1}/${new Date(r.oldest).getDate()}` : "—"), cls: () => "text-[var(--text-muted)]" },
                { label: L("rolls"), sortKey: "rolls", numeric: true, width: 70, right: true, cell: (r) => fmt(r.rolls), cls: () => "font-bold text-[var(--text-primary)]", onCell: (r) => () => onOpenStock(node, r), cellTitle: L("openStock") },
                {
                  label: L("stockMeters"), sortKey: "meters", numeric: true, width: 80, right: true,
                  cell: (r) => (r.meters == null ? "—" : `${fmt(r.meters)}${r.metersUnknown ? "+" : ""}`),
                  title: (r) => (r.metersUnknown ? L("metersPartial").replace("{n}", r.metersUnknown) : L("metersHint")),
                  cls: () => "text-[var(--text-primary)]",
                  onCell: (r) => () => onOpenStock(node, r), cellTitle: L("openStock"),
                },
              ]}
              rows={node.rows}
              sumCells={[
                { span: 3, value: L("sum") },
                { value: fmt(node.sum.rolls) },
                { value: fmt(node.sum.meters) },
              ]}
              matchedRows={matchedRows}
              sort={sort}
              onSort={(key, numeric) => onSort(node.id, key, numeric)}
              activeRowKey={activeRowKey}
              {...tableProps}
            />
          )}
          {node.rows.some((r) => r.noFactory) && (
            <div className="flex-shrink-0 px-3 pb-2 pt-1 text-[10px] text-amber-600">{L("noFactoryNote")}</div>
          )}
        </>
      )}

      {node.kind !== "empty" && (
        <>
          <div
            data-node-resize="x"
            title={L("resizeTable")}
            className="absolute top-2 bottom-4 cursor-ew-resize"
            style={{ right: "calc(-5px * var(--inv, 1))", width: "calc(10px * var(--inv, 1))" }}
          />
          <div
            data-node-resize="y"
            title={L("resizeTable")}
            className="absolute left-2 right-4 cursor-ns-resize"
            style={{ bottom: "calc(-5px * var(--inv, 1))", height: "calc(10px * var(--inv, 1))" }}
          />
          <div
            data-node-resize="xy"
            title={L("resizeTable")}
            className="absolute flex items-end justify-end cursor-nwse-resize"
            style={{ right: "calc(-6px * var(--inv, 1))", bottom: "calc(-6px * var(--inv, 1))", width: "calc(18px * var(--inv, 1))", height: "calc(18px * var(--inv, 1))" }}
          >
            <svg viewBox="0 0 10 10" className="pointer-events-none mb-[6px] mr-[6px] h-2.5 w-2.5 text-[var(--text-muted)] opacity-0 transition-opacity group-hover/node:opacity-70">
              <path d="M9 3 3 9M9 6 6 9" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}
    </div>
  );
});

// Small download button in a table header: CSV / Excel / PDF of just that table.
function NodeExportMenu({ open, setOpen, busy, title, onExport }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  return (
    <div ref={ref} data-no-drag className="relative">
      <button
        type="button"
        title={title}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex h-6 w-6 items-center justify-center rounded-[4px] cursor-pointer text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:cursor-wait ${
          open ? "bg-[var(--surface-hover)] text-[var(--text-primary)]" : ""
        }`}
      >
        <span className={`material-symbols-outlined ${busy ? "animate-pulse" : ""}`} style={{ fontSize: 16 }}>download</span>
      </button>
      {open && (
        <div className="absolute right-0 top-7 w-40 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
          {[
            ["csv", "CSV", "description"],
            ["xlsx", "Excel (.xlsx)", "table_chart"],
            ["pdf", "PDF", "picture_as_pdf"],
          ].map(([kind, label, icon]) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                setOpen(false);
                onExport(kind);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>{icon}</span>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Frozen cells cover what scrolls under them: opaque background + the row / selection tint.
const TINT = {
  active: "linear-gradient(rgba(251,191,36,0.4),rgba(251,191,36,0.4))",
  matched: "linear-gradient(rgba(252,211,77,0.25),rgba(252,211,77,0.25))",
  selected: "linear-gradient(rgba(59,130,246,0.2),rgba(59,130,246,0.2))",
};
const EDGE = "var(--border-strong, var(--border))";
const colKeyOf = (c) => c.sortKey || `label:${c.label}`;
// all day columns of one kind ("day", "req", "made") hide together under this key
const dayGroupOf = (c) => (colSizeKey(c) === DAY_COL_KEY ? `days:${String(c.sortKey).split(":")[0]}` : null);
const headerTextOf = (c) => [c.groupLabel, c.label, c.sub].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
// numbers without thousands commas so Excel reads them as numbers
const copyValue = (t) => {
  const n = cellNumber(t);
  return n != null && !String(t).endsWith("%") ? String(n) : String(t ?? "").replace(/[\t\n]/g, " ");
};

function NodeTable({
  columns: allColumns, rows: rawRows, sumCells: allSumCells, matchedRows, activeRowKey, sort, onSort, cols, fixedH,
  cellSel, copyRef, isJa, onSelStats, nodeId, view, onTableView, onHiddenWidth, onCopyText,
}) {
  const rows = useMemo(() => sortRows(rawRows, sort), [rawRows, sort]);
  const L = (k) => TEXT[k][isJa ? 1 : 0];
  const colW = (c) => (c.width != null ? Math.max(MIN_COL_W, c.width + (cols?.[colSizeKey(c)] ?? 0)) : undefined);

  // hidden columns (the 品番 / flex column can't be hidden: it carries the table width)
  const hidden = new Set(view?.hidden ?? []);
  const isHidden = (c) => c.width != null && (hidden.has(colKeyOf(c)) || (dayGroupOf(c) != null && hidden.has(dayGroupOf(c))));
  const columns = allColumns.filter((c) => !isHidden(c));
  const hiddenPx = allColumns.reduce((s, c) => (isHidden(c) ? s + colW(c) : s), 0);
  useEffect(() => {
    onHiddenWidth?.(nodeId, hiddenPx);
  }, [onHiddenWidth, nodeId, hiddenPx]);
  // total row: spans re-counted over the visible columns
  const sumCells = [];
  {
    let pos = 0;
    allSumCells.forEach((cell) => {
      const span = cell.span ?? 1;
      const shown = allColumns.slice(pos, pos + span).filter((c) => !isHidden(c));
      if (shown.length) sumCells.push({ ...cell, span: shown.length, first: columns.indexOf(shown[0]) });
      pos += span;
    });
  }
  // narrowest the columns allow; a narrower table scrolls sideways
  const flexMin = Math.max(MIN_COL_W, MIN_FLEX_W + (cols?.[FLEX_COL_KEY] ?? 0));
  const minTableW = columns.reduce((s, c) => s + (c.width != null ? colW(c) : flexMin), 0);

  // frozen columns / rows (default: the first two columns, 背番号 + 品番)
  const fz = view?.freeze ?? null;
  let freezeN = columns.length > 3 ? 2 : 0;
  if (fz) {
    const idx = fz.col ? columns.findIndex((c) => colKeyOf(c) === fz.col) : -1;
    freezeN = !fz.col ? 0 : idx >= 0 ? idx + 1 : Math.min(fz.n ?? 0, columns.length);
  }
  freezeN = Math.max(0, Math.min(freezeN, columns.length - 1));
  const freezeRows = Math.max(0, Math.min(fz?.rows ?? 0, rows.length));
  const tableRef = useRef(null);
  const [geo, setGeo] = useState({ lefts: [], headH: HEADER_H });
  const visSig = columns.map(colKeyOf).join("|");
  useEffect(() => {
    const t = tableRef.current;
    if (!t || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => {
      const ths = [...t.querySelectorAll("thead tr:last-child th")];
      const lefts = [];
      let x = 0;
      for (let i = 0; i < freezeN; i += 1) {
        lefts.push(x);
        x += ths[i]?.offsetWidth ?? 0;
      }
      const headH = t.tHead?.offsetHeight ?? HEADER_H;
      setGeo((g) => (g.headH === headH && g.lefts.length === lefts.length && g.lefts.every((v, i) => v === lefts[i]) ? g : { lefts, headH }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    t.querySelectorAll("thead tr:last-child th").forEach((th, i) => { if (i <= freezeN) ro.observe(th); });
    return () => ro.disconnect();
  }, [freezeN, visSig]);
  const frozenCol = (ci) => ci < freezeN;
  const lastFrozenShadow = (ci) => (freezeN > 0 && ci === freezeN - 1 ? `inset -1px 0 0 ${EDGE}` : null);
  const shadows = (...list) => list.filter(Boolean).join(", ") || undefined;

  const colgroup = (
    <colgroup>
      {columns.map((c, i) => <col key={i} style={c.width != null ? { width: colW(c) } : undefined} />)}
    </colgroup>
  );
  const pad = (i) => `${i === 0 ? "pl-3" : "pl-1.5"} ${i === columns.length - 1 ? "pr-3" : "pr-1.5"}`;
  // greyed day columns (no production that day) and separators around the day block
  const colCls = (c, i) =>
    `${c.dim ? "bg-[var(--surface-subtle)]" : ""} ${i > 0 ? "border-l" : ""} ${
      c.sepLeft ? "border-l-[color:var(--border-strong,var(--border))]" : "border-l-[color:var(--border)]"
    }`;
  const textOf = (c, r) => {
    if (c.text) return String(c.text(r) ?? "");
    const v = c.cell(r);
    return typeof v === "string" || typeof v === "number" ? String(v) : "";
  };

  // cell selection (rows in the order shown, visible columns)
  const sel = cellSel
    ? {
        r1: Math.min(cellSel.a.r, cellSel.b.r),
        r2: Math.min(rows.length - 1, Math.max(cellSel.a.r, cellSel.b.r)),
        c1: Math.min(cellSel.a.c, cellSel.b.c),
        c2: Math.min(columns.length - 1, Math.max(cellSel.a.c, cellSel.b.c)),
      }
    : null;
  const inSel = (ri, ci) => sel && ri >= sel.r1 && ri <= sel.r2 && ci >= sel.c1 && ci <= sel.c2;
  const selInfo = useMemo(() => {
    if (!sel || sel.r2 < sel.r1) return null;
    const lines = [];
    let sum = 0;
    let count = 0;
    let numbers = 0;
    for (let ri = sel.r1; ri <= sel.r2; ri += 1) {
      const line = [];
      for (let ci = sel.c1; ci <= sel.c2; ci += 1) {
        const t = textOf(columns[ci], rows[ri]);
        const n = cellNumber(t);
        if (t !== "") count += 1;
        if (n != null) {
          numbers += 1;
          sum += n;
        }
        line.push(copyValue(t));
      }
      lines.push(line.join("\t"));
    }
    return { text: lines.join("\n"), sum, count, numbers, cells: (sel.r2 - sel.r1 + 1) * (sel.c2 - sel.c1 + 1) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.r1, sel?.r2, sel?.c1, sel?.c2, rows, visSig]);
  useLayoutEffect(() => {
    if (!copyRef || !selInfo) return undefined;
    const entry = { text: selInfo.text };
    copyRef.current = entry;
    onSelStats?.(selInfo);
    return () => {
      if (copyRef.current === entry) copyRef.current = null;
      onSelStats?.((cur) => (cur === selInfo ? null : cur));
    };
  }, [copyRef, selInfo, onSelStats]);

  // ── right-click menu: freeze, copy, hide columns ──
  const [menu, setMenu] = useState(null); // { x, y, ci, ri, canX, canY }
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => {
      if (e.type === "keydown" && e.key !== "Escape") return;
      if (e.type === "pointerdown" && e.target.closest?.("[data-table-menu]")) return;
      if (e.type === "keydown") e.preventDefault();
      setMenu(null);
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close, true);
    window.addEventListener("wheel", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);
  const onContextMenu = (e) => {
    const td = e.target.closest("td[data-c]");
    const th = td ? null : e.target.closest("th[data-ci]");
    if (!td && !th) return;
    e.preventDefault();
    e.stopPropagation();
    const sc = e.currentTarget;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      ci: Number(td ? td.getAttribute("data-c") : th.getAttribute("data-ci")),
      ri: td ? Number(td.getAttribute("data-r")) : null,
      canX: sc.scrollWidth > sc.clientWidth + 1,
      canY: sc.scrollHeight > sc.clientHeight + 1,
    });
  };
  const copyLines = (lines) => onCopyText?.(lines.map((l) => l.join("\t")).join("\n"));
  const sumLine = () => {
    const line = columns.map(() => "");
    sumCells.forEach((cell) => { if (cell.first >= 0) line[cell.first] = copyValue(typeof cell.value === "string" || typeof cell.value === "number" ? String(cell.value) : ""); });
    return line;
  };
  const menuItems = (() => {
    if (!menu) return [];
    const c = columns[menu.ci];
    if (!c) return [];
    const label = headerTextOf(c) || "—";
    const out = [];
    const curCol = freezeN > 0 ? colKeyOf(columns[freezeN - 1]) : null;
    const setFreeze = (patch) => onTableView?.(nodeId, { freeze: { col: curCol, n: freezeN, rows: freezeRows, ...patch } });
    // freeze
    out.push({ head: L("tmFreeze") });
    if (menu.ci < columns.length - 1 && freezeN !== menu.ci + 1) {
      out.push({ icon: "view_column", text: L("tmFreezeCols").replace("{c}", label), note: menu.canX ? null : L("tmNoScrollX"), run: () => setFreeze({ col: colKeyOf(c), n: menu.ci + 1 }) });
    }
    if (menu.ri != null && freezeRows !== menu.ri + 1) {
      out.push({ icon: "table_rows", text: L("tmFreezeRows").replace("{n}", String(menu.ri + 1)), note: menu.canY ? null : L("tmNoScrollY"), run: () => setFreeze({ rows: menu.ri + 1 }) });
    }
    if (freezeN > 0) out.push({ icon: "close", text: L("tmUnfreezeCols"), run: () => setFreeze({ col: null, n: 0 }) });
    if (freezeRows > 0) out.push({ icon: "close", text: L("tmUnfreezeRows"), run: () => setFreeze({ rows: 0 }) });
    // copy
    out.push({ head: L("tmCopy") });
    if (selInfo) out.push({ icon: "content_copy", text: L("tmCopySel").replace("{n}", String(selInfo.cells)), run: () => onCopyText?.(selInfo.text) });
    if (menu.ri != null) out.push({ icon: "content_copy", text: L("tmCopyRow"), run: () => copyLines([columns.map((cc) => copyValue(textOf(cc, rows[menu.ri])))]) });
    out.push({ icon: "content_copy", text: L("tmCopyCol").replace("{c}", label), run: () => copyLines([[headerTextOf(c)], ...rows.map((r) => [copyValue(textOf(c, r))])]) });
    out.push({
      icon: "table",
      text: L("tmCopyTable"),
      run: () => copyLines([columns.map(headerTextOf), ...rows.map((r) => columns.map((cc) => copyValue(textOf(cc, r)))), ...(sumCells.length ? [sumLine()] : [])]),
    });
    // columns
    out.push({ head: L("tmColumns") });
    const visibleFixed = columns.filter((cc) => cc.width != null).length;
    if (c.width != null && visibleFixed > 1) {
      out.push({ icon: "visibility_off", text: L("tmHideCol").replace("{c}", label), run: () => onTableView?.(nodeId, { hidden: [...hidden, colKeyOf(c)] }) });
      const g = dayGroupOf(c);
      if (g && columns.filter((cc) => dayGroupOf(cc) === g).length > 1) {
        out.push({ icon: "visibility_off", text: L("tmHideDays").replace("{g}", c.groupLabel || L("tmDays")), run: () => onTableView?.(nodeId, { hidden: [...hidden, g] }) });
      }
    } else if (c.width == null) {
      out.push({ icon: "visibility_off", text: L("tmHideCol").replace("{c}", label), disabled: true, note: L("tmNoHideFlex") });
    }
    // hidden columns of this table that exist in the current view
    const shownBack = [];
    [...hidden].forEach((k) => {
      if (k.startsWith("days:")) {
        const any = allColumns.find((cc) => dayGroupOf(cc) === k);
        if (any) shownBack.push({ key: k, text: L("tmShowDays").replace("{g}", any.groupLabel || L("tmDays")) });
      } else {
        const cc = allColumns.find((x) => colKeyOf(x) === k);
        if (cc) shownBack.push({ key: k, text: L("tmShowCol").replace("{c}", headerTextOf(cc)) });
      }
    });
    shownBack.slice(0, 8).forEach((s) => out.push({ icon: "visibility", text: s.text, run: () => onTableView?.(nodeId, { hidden: [...hidden].filter((k) => k !== s.key) }) }));
    if (hidden.size > 1 || shownBack.length > 8) out.push({ icon: "visibility", text: L("tmShowAll"), run: () => onTableView?.(nodeId, { hidden: [] }) });
    return out;
  })();
  const menuEl = menu && menuItems.length > 0 && createPortal(
    <div
      data-table-menu=""
      role="menu"
      className="fixed z-[80] w-64 rounded-[8px] border border-[var(--border)] bg-[var(--surface-raised,var(--surface))] py-1 text-[12px] shadow-xl"
      style={{
        left: menu.x > window.innerWidth - 270 ? Math.max(4, menu.x - 256) : menu.x,
        ...(menu.y > window.innerHeight * 0.55 ? { bottom: window.innerHeight - menu.y } : { top: menu.y }),
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menuItems.map((it, i) =>
        it.head ? (
          <div key={i} className={`px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] ${i > 0 ? "mt-1 border-t border-[var(--border)]" : ""}`}>
            {it.head}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => { setMenu(null); it.run?.(); }}
            className="flex w-full items-start gap-2 px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:cursor-default disabled:text-[var(--text-muted)] disabled:hover:bg-transparent"
          >
            <span className="material-symbols-outlined mt-px text-[var(--text-muted)]" style={{ fontSize: 15 }}>{it.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{it.text}</span>
              {it.note && <span className="block text-[10px] leading-snug text-[var(--text-muted)]">{it.note}</span>}
            </span>
          </button>
        )
      )}
    </div>,
    document.body
  );

  // header group row: group cells span their columns; other columns get one cell each (so they can freeze)
  const groupCells = columns.some((c) => c.group)
    ? columns.reduce((cells, c, i) => {
        const last = cells[cells.length - 1];
        if (last && c.group && last.group === c.group) last.span += 1;
        else cells.push({ group: c.group, label: c.groupLabel, cls: c.groupCls, span: 1, first: i });
        return cells;
      }, [])
    : null;

  return (
    <div className={fixedH ? "mb-2 flex min-h-0 flex-1 flex-col" : "mb-2"}>
      <div
        data-space-scroll=""
        onContextMenu={onContextMenu}
        className={`overflow-x-auto ${fixedH ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : "overflow-y-hidden"}`}
      >
        <table ref={tableRef} className="w-full table-fixed text-[11px] font-mono" style={{ minWidth: minTableW }}>
          {colgroup}
          <thead className="sticky top-0 z-[3] bg-[var(--surface)]">
            {groupCells && (
              <tr className="text-[9px] font-bold tracking-wider" style={{ height: 20 }}>
                {groupCells.map((g) => {
                  const sticky = !g.group && frozenCol(g.first);
                  return (
                    <th
                      key={g.first}
                      colSpan={g.span}
                      className={`${g.group ? `${g.cls} border-l border-l-[color:var(--border-strong,var(--border))] text-center` : ""} truncate px-1`}
                      style={sticky ? { position: "sticky", left: geo.lefts[g.first] ?? 0, zIndex: 2, background: "var(--surface)", boxShadow: lastFrozenShadow(g.first) ?? undefined } : undefined}
                    >
                      {g.label || ""}
                    </th>
                  );
                })}
              </tr>
            )}
            <tr className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]" style={{ height: HEADER_H }}>
              {columns.map((c, i) => {
                const active = sort?.key === c.sortKey;
                return (
                  <th
                    key={colKeyOf(c) + i}
                    data-ci={i}
                    data-flex-col={c.width == null ? "" : undefined}
                    className={`relative font-semibold border-b border-b-[color:var(--border-strong,var(--border))] ${c.right ? "text-right" : "text-left"} ${pad(i)} ${colCls(c, i)}`}
                    style={frozenCol(i) ? { position: "sticky", left: geo.lefts[i] ?? 0, zIndex: 2, background: "var(--surface)", boxShadow: lastFrozenShadow(i) ?? undefined } : undefined}
                  >
                    <button
                      type="button"
                      data-no-drag
                      onClick={() => onSort(c.sortKey, c.numeric)}
                      className={`inline-flex max-w-full items-center gap-0.5 overflow-hidden uppercase tracking-wider cursor-pointer hover:text-[var(--text-primary)] ${
                        active ? "text-[var(--text-primary)]" : ""
                      } ${c.right ? "flex-row-reverse" : ""}`}
                    >
                      {c.sub ? (
                        <span className="flex flex-col items-end leading-tight">
                          <span>{c.label}</span>
                          <span className="text-[8px] normal-case tracking-normal opacity-80">{c.sub}</span>
                        </span>
                      ) : <span className="truncate">{c.label}</span>}
                      <span
                        className={`material-symbols-outlined ${active ? "" : "opacity-0"}`}
                        style={{ fontSize: 11 }}
                      >
                        {active && sort.dir === "asc" ? "arrow_upward" : "arrow_downward"}
                      </span>
                    </button>
                    {i < columns.length - 1 && (
                      <div
                        data-col-resize={c.width == null ? "" : colSizeKey(c)}
                        data-col-index={i}
                        data-col-w0={c.width ?? ""}
                        title={L("resizeCol")}
                        className="absolute top-0 bottom-0 z-[3] cursor-col-resize hover:bg-blue-500/40"
                        style={{ right: "calc(-3px * var(--inv, 1))", width: "calc(6px * var(--inv, 1))" }}
                      />
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => {
              const rowFrozen = ri < freezeRows;
              const tint = activeRowKey === r.key ? TINT.active : matchedRows?.has(r.key) ? TINT.matched : null;
              return (
                <tr
                  key={r.key}
                  data-space-row={r.key}
                  style={{ height: ROW_H }}
                  className={rowClass(matchedRows?.has(r.key), activeRowKey === r.key)}
                >
                  {columns.map((c, i) => {
                    const colFrozen = frozenCol(i);
                    const stuck = colFrozen || rowFrozen;
                    const selected = inSel(ri, i);
                    const style = stuck
                      ? {
                          position: "sticky",
                          ...(colFrozen ? { left: geo.lefts[i] ?? 0 } : {}),
                          ...(rowFrozen ? { top: geo.headH + ri * ROW_H } : {}),
                          zIndex: colFrozen && rowFrozen ? 2 : 1,
                          backgroundColor: c.dim ? "var(--surface-subtle)" : "var(--surface)",
                          backgroundImage: selected ? TINT.selected : tint ?? undefined,
                          boxShadow: shadows(colFrozen && lastFrozenShadow(i), rowFrozen && ri === freezeRows - 1 && `inset 0 -1px 0 ${EDGE}`),
                        }
                      : undefined;
                    return (
                      <td
                        key={colKeyOf(c) + i}
                        data-r={ri}
                        data-c={i}
                        title={c.title ? c.title(r) : undefined}
                        style={style}
                        className={`truncate cursor-cell border-b border-b-[color:var(--border)] ${c.right ? "text-right" : "text-left"} ${pad(i)} ${colCls(c, i)} ${c.cls ? c.cls(r) : ""} ${
                          selected && !stuck ? "!bg-blue-500/20" : ""
                        }`}
                      >
                        {(() => {
                          const click = c.onCell?.(r);
                          if (!click) return c.cell(r);
                          return (
                            <button
                              type="button"
                              title={c.cellTitle}
                              onClick={click}
                              className={`w-full cursor-pointer truncate rounded-[3px] ${c.right ? "text-right" : "text-left"} underline-offset-2 hover:bg-blue-500/10 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500`}
                            >
                              {c.cell(r)}
                            </button>
                          );
                        })()}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {sumCells.length > 0 && (
            <tfoot className="sticky bottom-0 z-[3]">
              <tr className="font-bold text-[var(--text-primary)]" style={{ height: ROW_H + 2 }}>
                {sumCells.map((cell, i) => {
                  const first = cell.first;
                  const last = first + cell.span === columns.length;
                  const colFrozen = frozenCol(first);
                  return (
                    <td
                      key={i}
                      colSpan={cell.span > 1 ? cell.span : undefined}
                      className={`truncate ${first === 0 ? "pl-3 text-left" : "pl-1.5 text-right"} ${last ? "pr-3" : "pr-1.5"} ${colCls(columns[first] ?? {}, first)} ${cell.cls ?? ""}`}
                      style={{
                        backgroundColor: columns[first]?.dim ? "var(--surface-subtle)" : "var(--surface)",
                        boxShadow: shadows(`inset 0 2px 0 ${EDGE}`, colFrozen && lastFrozenShadow(first + cell.span - 1)),
                        ...(colFrozen ? { position: "sticky", left: geo.lefts[first] ?? 0, zIndex: 2 } : {}),
                      }}
                    >
                      {cell.value}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {menuEl}
    </div>
  );
}

function rowClass(matched, active) {
  if (active) return "bg-amber-400/40 outline outline-2 -outline-offset-2 outline-amber-500";
  if (matched) return "bg-amber-300/25";
  return "hover:bg-[var(--surface-hover)]";
}

function Stat({ label, value, className = "text-[var(--text-primary)]" }) {
  return (
    <div>
      <p className="text-[9px] text-[var(--text-muted)] uppercase tracking-wider font-mono mb-0.5">{label}</p>
      <p className={`text-xs font-bold font-mono ${className}`}>{value}</p>
    </div>
  );
}

// ─── Canvas ───────────────────────────────────────────────────────────────────
export default function FactorySpaceView({ toolbarStart = null, toolbarEnd = null }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const L = (k) => TEXT[k][isJa ? 1 : 0];

  // Sharp text at any zoom: while the camera moves, the world is one GPU layer
  // (smooth), but that layer is a bitmap from the zoom it was made at and gets
  // blurry when scaled. Shortly after the camera stops, drop the layer so the
  // browser redraws the text at the new zoom.
  const worldRef = useRef(null);
  const sharpTimer = useRef(null);
  const markCameraMoving = useCallback(() => {
    const el = worldRef.current;
    if (!el) return;
    el.style.willChange = "transform";
    clearTimeout(sharpTimer.current);
    sharpTimer.current = setTimeout(() => {
      if (worldRef.current) worldRef.current.style.willChange = "auto";
    }, ANIM_MS + 200);
  }, []);
  useEffect(() => () => clearTimeout(sharpTimer.current), []);

  // data
  const [range, setRangeRaw] = useState(() => {
    const saved = readJson(RANGE_KEY, null);
    if (saved?.preset) return presetRange(saved.preset === "last7" ? "week" : saved.preset);
    const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
    if (ok(saved?.from) && ok(saved?.to) && saved.from <= saved.to) {
      const t = todayStr();
      return { from: saved.from > t ? t : saved.from, to: saved.to > t ? t : saved.to };
    }
    return presetRange("today");
  });
  const dayList = useMemo(() => datesBetween(range.from, range.to), [range.from, range.to]);
  const dayCount = dayList.length;
  const dailyRangeOk = dayCount >= 2 && dayCount <= MAX_DAILY_DAYS;
  // Summary | Daily. Picking a range switches it automatically (2-31 days -> Daily); the
  // user can still flip it, and the choice for the current range is kept.
  const [mode, setMode] = useState(() => {
    const n = datesBetween(range.from, range.to).length;
    const auto = n >= 2 && n <= MAX_DAILY_DAYS ? "daily" : "summary";
    const savedMode = readJson(RANGE_KEY, null)?.mode;
    return savedMode === "summary" || (savedMode === "daily" && auto === "daily") ? savedMode : auto;
  });
  const rangeEntry = useRef(readJson(RANGE_KEY, null) ?? {});
  useEffect(() => localStorage.removeItem(OLD_MODE_KEY), []);
  const rangeRef = useRef(range);
  const setRange = useCallback((next, preset = null) => {
    const r = typeof next === "function" ? next(rangeRef.current) : next;
    rangeRef.current = r;
    setRangeRaw(r);
    const n = datesBetween(r.from, r.to).length;
    const auto = n >= 2 && n <= MAX_DAILY_DAYS ? "daily" : "summary";
    rangeEntry.current = preset ? { preset, mode: auto } : { from: r.from, to: r.to, mode: auto };
    writeJson(RANGE_KEY, rangeEntry.current);
    setMode(auto);
  }, []);
  const changeMode = (m) => {
    setMode(m);
    rangeEntry.current = { ...rangeEntry.current, mode: m };
    writeJson(RANGE_KEY, rangeEntry.current);
  };
  const [reloadTick, setReloadTick] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const [masterFactories, setMasterFactories] = useState([]);
  const rangeKey = `${range.from}_${range.to}_${reloadTick}`;
  const loading = result.key !== rangeKey;

  useEffect(() => {
    let alive = true;
    fetchMasterFactories().then((list) => { if (alive) setMasterFactories(list || []); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    fetchFactorySpaceSummary(range.from, range.to, { byDay: dayCount >= 2 })
      .then((data) => { if (alive) setResult({ key: rangeKey, data, error: null }); })
      .catch((err) => { if (alive) setResult((prev) => ({ key: rangeKey, data: prev.data, error: err.message })); });
    return () => { alive = false; };
  }, [range.from, range.to, rangeKey, dayCount]);

  // 材料在庫: always "now", independent of the date range; optional (no table on error)
  const [stock, setStock] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchMaterialStock(STOCK_DAYS)
      .then((data) => { if (alive) setStock(data); })
      .catch(() => { if (alive) setStock(null); });
    return () => { alive = false; };
  }, [reloadTick]);

  // Required vs made: whole weeks (Mon-Sun) around the range, made up to today
  const today = todayStr();
  const planRange = useMemo(() => planRangeFor(range.from, range.to, today), [range.from, range.to, today]);
  const planDays = useMemo(() => datesBetween(planRange.from, planRange.to), [planRange]);
  const planMadeTo = planRange.to > today ? today : planRange.to;
  // Excel product plan (required quantities); optional: on error there are no plan tables
  const [planResult, setPlanResult] = useState({ key: null, data: null });
  useEffect(() => {
    let alive = true;
    fetchRequiredPlan(planRange.from, planRange.to)
      .then((data) => { if (alive) setPlanResult({ key: rangeKey, data }); })
      .catch(() => { if (alive) setPlanResult({ key: rangeKey, data: null }); });
    return () => { alive = false; };
  }, [planRange, rangeKey]);
  const plan = planResult.key === rangeKey ? planResult.data : null;
  // press output for the plan weeks (the selected range may not cover them)
  const [planMadeResult, setPlanMadeResult] = useState({ key: null, data: null });
  useEffect(() => {
    let alive = true;
    fetchFactorySpaceSummary(planRange.from, planMadeTo, { byDay: true })
      .then((data) => { if (alive) setPlanMadeResult({ key: rangeKey, data }); })
      .catch(() => { if (alive) setPlanMadeResult({ key: rangeKey, data: null }); });
    return () => { alive = false; };
  }, [planRange.from, planMadeTo, rangeKey]);
  const planMade = planMadeResult.key === rangeKey ? planMadeResult.data : null;

  // Sync Excel: product plan of every month in the range (第一工場 data untouched)
  const [excelSync, setExcelSync] = useState({ busy: false, msg: null, error: false });
  const syncExcel = useCallback(async () => {
    const T = (k) => TEXT[k][isJa ? 1 : 0];
    const months = [...new Set([planRange.from.slice(0, 7), planRange.to.slice(0, 7)])];
    for (let d = new Date(`${planRange.from.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 7) < planRange.to.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) {
      months.push(d.toISOString().slice(0, 7));
    }
    const list = [...new Set(months)].sort();
    setExcelSync({ busy: true, msg: null, error: false });
    try {
      const out = await syncProductPlanMonths(list);
      const bad = out.filter((o) => !o.ok);
      const ok = out.filter((o) => o.ok).map((o) => `${o.month}: ${o.blocks} ${T("plans")}, ${o.matched} ${T("matchedWord")}`);
      setExcelSync({
        busy: false,
        error: bad.length > 0,
        msg: [bad.length ? T("syncFailed") : T("synced"), ...ok, ...bad.map((o) => `${o.month}: ${o.error}`)].join(" · "),
      });
    } catch (err) {
      setExcelSync({ busy: false, error: true, msg: `${T("syncFailed")}: ${err.message}` });
    }
    clearRequiredPlanCache();
    setReloadTick((t) => t + 1);
  }, [planRange, isJa]);
  useEffect(() => {
    if (!excelSync.msg || excelSync.busy) return undefined;
    const t = setTimeout(() => setExcelSync((s) => ({ ...s, msg: null })), excelSync.error ? 15000 : 8000);
    return () => clearTimeout(t);
  }, [excelSync]);
  const unsyncedMonths = useMemo(
    () => Object.entries(plan?.months ?? {}).filter(([, m]) => !m.synced).map(([m]) => m),
    [plan]
  );
  const unsyncedDays = useMemo(
    () => new Set(planDays.filter((d) => unsyncedMonths.includes(d.slice(0, 7)))),
    [planDays, unsyncedMonths]
  );

  // the loaded data has per-day rows (an older server won't send dates)
  const dataHasDays = Boolean(result.data?.byDay);
  const daily = mode === "daily" && dailyRangeOk && dataHasDays && !loading;
  const { nodes: rawNodes, factories: allFactories } = useMemo(
    () => buildNodes(result.data, masterFactories, { daily, dayCount, plan: planMade ? plan : null, planMade, planDays, planKind: planRange.kind, today, stock }),
    [result.data, masterFactories, daily, dayCount, plan, planMade, planDays, planRange.kind, today, stock]
  );
  // table sizes the user set (width / height per mode, column widths); kept in this browser
  const [sizes, setSizes] = useState(() => readJson(SIZE_KEY, {}));
  const sizeMode = daily ? "daily" : "summary";
  // factories the user hid (chips at the top); kept in this browser
  const [hiddenFactories, setHiddenFactories] = useState(() => new Set(readJson(HIDDEN_KEY, [])));
  const setHidden = useCallback((next) => {
    setHiddenFactories((prev) => {
      const s = typeof next === "function" ? next(prev) : next;
      writeJson(HIDDEN_KEY, [...s]);
      return s;
    });
  }, []);
  const factories = useMemo(() => allFactories.filter((f) => !hiddenFactories.has(f)), [allFactories, hiddenFactories]);
  // table types (press, inspection, required vs made...) the user hid in every factory; kept in this browser
  const [hiddenProcesses, setHiddenProcessesState] = useState(() => new Set(readJson(HIDDEN_PROC_KEY, [])));
  const setHiddenProcesses = useCallback((next) => {
    setHiddenProcessesState((prev) => {
      const s = typeof next === "function" ? next(prev) : next;
      writeJson(HIDDEN_PROC_KEY, [...s]);
      return s;
    });
  }, []);
  // table types present in the loaded data, in the usual order
  const allProcesses = useMemo(() => {
    const present = new Set(rawNodes.map((n) => n.process).filter(Boolean));
    return [...PROCESS_ORDER.filter((p) => present.has(p)), ...[...present].filter((p) => !PROCESS_ORDER.includes(p))];
  }, [rawNodes]);
  // width of each table's hidden columns (reported by the table) -> the table narrows by it
  const [hiddenW, setHiddenW] = useState({});
  const hiddenWRef = useRef(hiddenW);
  useEffect(() => { hiddenWRef.current = hiddenW; }, [hiddenW]);
  const onHiddenWidth = useCallback((id, px) => setHiddenW((prev) => ((prev[id] || 0) === px ? prev : { ...prev, [id]: px })), []);
  const nodes = useMemo(
    () => rawNodes.filter((n) => !hiddenFactories.has(n.factory) && !(n.process && hiddenProcesses.has(n.process))).map((n) => {
      const sz = sizes[n.id];
      const hw = hiddenW[n.id] || 0;
      if ((!sz && !hw) || n.kind === "empty") return n;
      const m = sz?.[sizeMode] || {};
      const hasCols = sz?.cols && Object.keys(sz.cols).length > 0;
      // freeze + hidden columns (right-click menu)
      const tableView = sz && (sz.freeze || sz.hidden?.length) ? { freeze: sz.freeze ?? null, hidden: sz.hidden ?? [] } : null;
      if (m.w == null && m.h == null && !hasCols && !tableView && !hw) return n;
      const width = Math.max(MIN_TABLE_W, Math.round((m.w ?? n.width) + colDeltaSum(n, sz?.cols, daily, dayCount) - hw));
      return { ...n, defaultWidth: n.width, width, fixedH: m.h ?? null, cols: sz?.cols, tableView };
    }),
    [rawNodes, hiddenFactories, hiddenProcesses, hiddenW, sizes, sizeMode, daily, dayCount]
  );
  useEffect(() => {
    const t = setTimeout(() => writeJson(SIZE_KEY, sizes), 300);
    return () => clearTimeout(t);
  }, [sizes]);
  // dates with no production anywhere -> greyed columns
  const emptyDays = useMemo(() => {
    const used = new Set();
    (result.data?.rows ?? []).forEach((r) => r.date && used.add(r.date));
    (result.data?.firstFactory ?? []).forEach((r) => r.date && used.add(r.date));
    return new Set(dayList.filter((d) => !used.has(d)));
  }, [result.data, dayList]);

  // per-table day-cell metric: qty | ng | rate (第一工場: qty = meters | rolls)
  const [metrics, setMetrics] = useState(() => readJson(METRIC_KEY, {}));
  const onMetric = useCallback((nodeId, metric) => {
    setMetrics((prev) => {
      const next = { ...prev, [nodeId]: metric };
      writeJson(METRIC_KEY, next);
      return next;
    });
  }, []);
  const factoryColor = useMemo(
    () => new Map(allFactories.map((f, i) => [f, FACTORY_COLORS[i % FACTORY_COLORS.length]])),
    [allFactories]
  );

  // layout
  // One arrangement for both modes, saved in base (Summary width) coordinates.
  const [saved, setSaved] = useState(() => readJson(LAYOUT_KEY, {}));
  useEffect(() => {
    localStorage.removeItem(OLD_LAYOUT_DAILY_KEY);
    localStorage.removeItem(OLD_LAYOUT_KEY);
  }, []);
  const [pin, setPin] = useState({}); // flow spots held still during a drag
  const heightsRef = useRef({});
  const [heights, setHeights] = useState({});
  const layout = useMemo(() => computeLayout(nodes, factories, saved, heights, pin), [nodes, factories, saved, heights, pin]);
  const basePositions = layout.pos;
  // on screen: wide (Daily) tables push the tables to their right
  const positions = useMemo(
    () => expandLayout(basePositions, nodes, heights, factories),
    [basePositions, nodes, heights, factories]
  );
  // factories the user arranged (shows the reset icon)
  const movedFactories = useMemo(() => new Set(nodes.filter((n) => saved[n.id]).map((n) => n.factory)), [nodes, saved]);
  const positionsRef = useRef(positions); // on-screen (hit tests, fit, search)
  const basePositionsRef = useRef(basePositions); // absolute base, where moves start
  const cursorsRef = useRef(layout.cursors); // each factory's flow spot
  const nodesRef = useRef(nodes);
  const factoriesRef = useRef(factories);
  const factoryOf = (id) => nodesRef.current.find((n) => n.id === id)?.factory;
  // saved form (x relative to the flow spot) of every table in these tables' factories
  const factoryPositions = useCallback((ids) => {
    const fs = new Set(nodesRef.current.filter((n) => ids.includes(n.id)).map((n) => n.factory));
    const out = {};
    nodesRef.current.forEach((n) => {
      const p = basePositionsRef.current[n.id];
      if (fs.has(n.factory) && p) out[n.id] = { x: p.x - (cursorsRef.current[n.factory] ?? 0), y: p.y };
    });
    return out;
  }, []);
  const onMeasure = useCallback((id, h) => {
    heightsRef.current[id] = h;
    setHeights((prev) => (prev[id] === h ? prev : { ...prev, [id]: h }));
  }, []);
  // cells selected inside one table: { nodeId, a: { r, c }, b: { r, c }, key }
  const [cellSelRaw, setCellSel] = useState(null);
  // per-table sort: { [tableId]: { key, dir } }, kept in this browser
  const [sorts, setSorts] = useState(() => readJson(SORT_KEY, {}));
  const onSort = useCallback((nodeId, key, numeric) => {
    setCellSel(null); // row order changes
    setSorts((prev) => {
      const cur = prev[nodeId];
      const firstDir = numeric ? "desc" : "asc";
      const next = { ...prev };
      if (!cur || cur.key !== key) next[nodeId] = { key, dir: firstDir };
      else if (cur.dir === firstDir) next[nodeId] = { key, dir: firstDir === "desc" ? "asc" : "desc" };
      else delete next[nodeId]; // third click: back to the default order
      writeJson(SORT_KEY, next);
      return next;
    });
  }, []);

  // selection (table ids)
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const selectedRef = useRef(selectedIds);

  // keep the layout in this browser (debounced; covers drags and arrow-key nudges)
  useEffect(() => {
    const t = setTimeout(() => {
      writeJson(LAYOUT_KEY, saved);
    }, 300);
    return () => clearTimeout(t);
  }, [saved]);

  const [zOrder, setZOrder] = useState({});
  const zCounter = useRef(1);

  // camera
  const containerRef = useRef(null);
  const [view, setView] = useState(() => readJson(VIEW_KEY, null) ?? { x: 40, y: 40, scale: 0.8 });
  useLayoutEffect(() => {
    markCameraMoving();
  }, [view, markCameraMoving]);
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    positionsRef.current = positions;
    basePositionsRef.current = basePositions;
    cursorsRef.current = layout.cursors;
    factoriesRef.current = factories;
    nodesRef.current = nodes;
    viewRef.current = view;
    selectedRef.current = selectedIds;
  }, [positions, basePositions, layout, factories, nodes, view, selectedIds]);
  const [animating, setAnimating] = useState(false);
  const animTimer = useRef(null);
  const hadSavedView = useRef(readJson(VIEW_KEY, null) != null);

  useEffect(() => {
    const t = setTimeout(() => writeJson(VIEW_KEY, view), 300);
    return () => clearTimeout(t);
  }, [view]);

  const animateTo = useCallback((next) => {
    clearTimeout(animTimer.current);
    setAnimating(true);
    setView(next);
    animTimer.current = setTimeout(() => setAnimating(false), ANIM_MS);
  }, []);

  const fitBounds = useCallback((ids, { maxScale = 1.2, padding = 60 } = {}) => {
    const el = containerRef.current;
    if (!el || ids.length === 0) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach((id) => {
      const p = positionsRef.current[id];
      if (!p) return;
      const node = nodesRef.current.find((n) => n.id === id);
      const h = heightsRef.current[id] ?? (node ? estimateHeight(node) : 200);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y - GROUP_HEAD - GROUP_PAD);
      maxX = Math.max(maxX, p.x + (node?.width ?? NODE_W));
      maxY = Math.max(maxY, p.y + h);
    });
    if (!Number.isFinite(minX)) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    const scale = clamp(Math.min((cw - padding * 2) / (maxX - minX), (ch - padding * 2) / (maxY - minY)), MIN_SCALE, maxScale);
    animateTo({
      scale,
      x: cw / 2 - ((minX + maxX) / 2) * scale,
      y: ch / 2 - ((minY + maxY) / 2) * scale,
    });
  }, [animateTo]);

  const fitAll = useCallback(() => fitBounds(nodesRef.current.map((n) => n.id)), [fitBounds]);

  // first load without a saved camera: frame everything once the tables are measured
  const didInitialFit = useRef(false);
  useEffect(() => {
    if (didInitialFit.current || hadSavedView.current || !result.data) return undefined;
    didInitialFit.current = true;
    const id = requestAnimationFrame(() => requestAnimationFrame(fitAll));
    return () => cancelAnimationFrame(id);
  }, [result.data, fitAll]);

  // wheel / two-finger scroll / pinch: zoom at the cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      // over a table with hidden rows the wheel scrolls it (Cmd/Ctrl + wheel still zooms)
      if (!e.ctrlKey && !e.metaKey) {
        const sc = e.target.closest?.("[data-space-scroll]");
        if (sc) {
          const sideways = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
          if (sideways && sc.scrollWidth > sc.clientWidth + 1) {
            // Shift + wheel on a mouse sends deltaY: turn it into a sideways scroll
            if (!e.deltaX) {
              e.preventDefault();
              sc.scrollLeft += e.deltaY;
            }
            return;
          }
          if (!sideways && sc.scrollHeight > sc.clientHeight + 1) return;
        }
      }
      e.preventDefault();
      clearTimeout(animTimer.current);
      setAnimating(false);
      const v = viewRef.current;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; // Firefox reports lines
      // pinch (ctrlKey) sends small deltas; a mouse notch is ~100
      const speed = e.ctrlKey ? 0.01 : 0.0015;
      const scale = clamp(v.scale * Math.exp(-dy * speed), MIN_SCALE, MAX_SCALE);
      const k = scale / v.scale;
      const next = { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
      viewRef.current = next;
      setView(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = useCallback((factor) => {
    const el = containerRef.current;
    if (!el) return;
    const v = viewRef.current;
    const px = el.clientWidth / 2;
    const py = el.clientHeight / 2;
    const scale = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
    const k = scale / v.scale;
    animateTo({ scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
  }, [animateTo]);

  // ── pointer ──
  // middle-drag or Space + left-drag: pan
  // left on a table: select it (Shift / ⌘ adds or removes), drag moves every selected table
  // left on empty space: click clears the selection, drag draws a selection box
  // left on a factory title: drag moves that whole factory
  const drag = useRef(null);
  const spaceHeld = useRef(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const [marquee, setMarquee] = useState(null); // screen rect inside the canvas
  const DRAG_THRESHOLD = 4;
  // cells selected inside one table: see cellSelRaw (declared with the layout state)
  const selKey = `${rangeKey}|${sizeMode}`;
  const cellSel = cellSelRaw?.key === selKey ? cellSelRaw : null; // a reload drops it
  const cellSelRef = useRef(cellSel);
  useLayoutEffect(() => {
    cellSelRef.current = cellSel;
  }, [cellSel]);
  const copyRef = useRef(null); // { text } of the selected cells, set by the table
  const [selStats, setSelStats] = useState(null); // { sum, numbers, count, cells } of the selected cells
  const suppressClick = useRef(false);
  const lastHandleDown = useRef({ key: null, t: 0 });
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const sizesRef = useRef(sizes);
  useLayoutEffect(() => {
    sizesRef.current = sizes;
  }, [sizes]);
  const setNodeSize = useCallback((id, patch) => {
    setSizes((prev) => {
      const cur = prev[id] || {};
      const next = { ...cur, ...patch(cur) };
      return { ...prev, [id]: next };
    });
  }, []);

  const onTableView = useCallback((id, patch) => setNodeSize(id, () => ({
    ...(patch.freeze !== undefined ? { freeze: patch.freeze } : {}),
    ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}),
  })), [setNodeSize]);
  const onCopyText = useCallback((text) => {
    navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {});
  }, []);

  const bringToFront = (ids) => {
    zCounter.current += 1;
    const z = zCounter.current;
    setZOrder((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, z])) }));
  };

  const startMove = (ids, e) => {
    const starts = Object.fromEntries(ids.map((id) => [id, basePositionsRef.current[id]]).filter(([, p]) => p));
    const pins = {};
    Object.keys(starts).forEach((id) => {
      const f = factoryOf(id);
      if (f != null) pins[f] = cursorsRef.current[f] ?? 0;
    });
    drag.current = { ...drag.current, type: "move", starts, pins, sx: e.clientX, sy: e.clientY, moved: false };
  };

  const lastMiddleDown = useRef({ t: 0, x: 0, y: 0 });
  const onPointerDown = (e) => {
    const el = containerRef.current;
    const isMiddle = e.button === 1;
    const isLeft = e.button === 0;
    if (!isMiddle && !isLeft) return;
    // middle-button double click -> Fit all (a pan still starts on the first press)
    if (isMiddle) {
      const now = performance.now();
      const last = lastMiddleDown.current;
      lastMiddleDown.current = { t: now, x: e.clientX, y: e.clientY };
      if (now - last.t < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6) {
        e.preventDefault();
        lastMiddleDown.current = { t: 0, x: 0, y: 0 };
        fitAll();
        return;
      }
    }
    const capture = () => {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // capture is a nicety (keeps the drag when the cursor leaves the canvas)
      }
    };

    // table / column resize handles
    if (isLeft && !spaceHeld.current) {
      const colEl = e.target.closest("[data-col-resize]");
      const resEl = colEl ? null : e.target.closest("[data-node-resize]");
      const handleNode = (colEl || resEl)?.closest("[data-space-node]");
      if (handleNode) {
        e.preventDefault();
        const id = handleNode.getAttribute("data-space-node");
        const node = nodesRef.current.find((n) => n.id === id);
        if (!node) return;
        const flexTh = handleNode.querySelector("th[data-flex-col]");
        const flexPx = flexTh ? flexTh.offsetWidth : MIN_FLEX_W;
        const scrollEl = handleNode.querySelector("[data-space-scroll]");
        const boxH = handleNode.offsetHeight;
        const natural = scrollEl ? boxH - scrollEl.clientHeight + scrollEl.scrollHeight : boxH;
        const minH = scrollEl ? boxH - scrollEl.clientHeight + HEADER_H + 20 + ROW_H * 2 : boxH;
        const base = {
          id,
          sx: e.clientX,
          sy: e.clientY,
          w0: node.width,
          h0: boxH,
          minW: node.width - Math.max(0, flexPx - MIN_FLEX_W),
          natural,
          minH: Math.min(minH, natural),
          colDelta: colDeltaSum(node, sizesRef.current[id]?.cols, daily, dayCount) - (hiddenWRef.current[id] || 0),
        };
        // the table's own edges may go narrower than its columns (they scroll sideways then);
        // the 品番 edge still stops at the narrowest 品番
        if (resEl) base.minW = Math.min(base.minW, MIN_TABLE_W);
        // double-click a column edge: fit the column to its widest value
        // while the table scrolls sideways the 品番 edge sizes 品番 itself (not the table)
        const sideways = Boolean(scrollEl && scrollEl.scrollWidth > scrollEl.clientWidth + 1);
        const keyOf = (el) => el.getAttribute("data-col-resize") || (sideways ? FLEX_COL_KEY : "");
        const w0Of = (el) => (el.getAttribute("data-col-resize") ? Number(el.getAttribute("data-col-w0")) || 0 : MIN_FLEX_W);
        const handleKey = colEl ? `${id}|${colEl.getAttribute("data-col-index")}` : null;
        const now = Date.now();
        if (handleKey && lastHandleDown.current.key === handleKey && now - lastHandleDown.current.t < 350) {
          lastHandleDown.current = { key: null, t: 0 };
          const ci = colEl.getAttribute("data-col-index");
          let fit = 0;
          handleNode.querySelectorAll(`td[data-c="${ci}"]`).forEach((td) => {
            // a clickable cell's button cuts its own text short: measure the button's content
            const b = td.querySelector("button");
            const padX = td.offsetWidth - td.clientWidth + (parseFloat(getComputedStyle(td).paddingLeft) || 0) + (parseFloat(getComputedStyle(td).paddingRight) || 0);
            fit = Math.max(fit, td.scrollWidth, b ? b.scrollWidth + padX : 0);
          });
          const th = handleNode.querySelector(`th[data-ci="${ci}"]`);
          const btn = th?.querySelector("button");
          if (th && btn) fit = Math.max(fit, btn.scrollWidth + (th.offsetWidth - th.clientWidth) + 14);
          fit = Math.ceil(fit + 4);
          const key = keyOf(colEl);
          if (key) {
            const w0 = w0Of(colEl);
            setNodeSize(id, (cur) => ({ cols: { ...cur.cols, [key]: Math.max(MIN_COL_W, fit) - w0 } }));
          } else {
            const w = Math.max(base.minW, base.w0 + (Math.max(MIN_FLEX_W, fit) - flexPx));
            setNodeSize(id, (cur) => ({ [sizeMode]: { ...cur[sizeMode], w: Math.round(w - base.colDelta) } }));
          }
          return;
        }
        if (handleKey) lastHandleDown.current = { key: handleKey, t: now };
        capture();
        const colKey = colEl ? keyOf(colEl) : "";
        if (colEl && colKey) {
          drag.current = {
            ...base,
            type: "col",
            key: colKey,
            cw0: w0Of(colEl),
            start: sizesRef.current[id]?.cols?.[colKey] ?? 0,
          };
        } else {
          const axis = colEl ? "x" : resEl.getAttribute("data-node-resize"); // 品番 edge = table width
          drag.current = { ...base, type: "resize", axis };
        }
        return;
      }
    }

    // header sort buttons etc.: a plain click, no select / drag
    if (isLeft && !spaceHeld.current && e.target.closest("[data-no-drag]")) return;
    e.preventDefault(); // no text selection, no middle-click autoscroll
    clearTimeout(animTimer.current);
    setAnimating(false);

    const bodyNode = isLeft && !spaceHeld.current ? e.target.closest("[data-space-node]") : null;
    if (bodyNode && !e.target.closest("[data-node-head]")) {
      // table body: select the table (no move); on a cell, start selecting cells.
      // No pointer capture here, so a click on a number still opens its records.
      const id = bodyNode.getAttribute("data-space-node");
      const current = selectedRef.current;
      let next = current;
      if (e.metaKey || e.ctrlKey) next = current.has(id) ? new Set([...current].filter((x) => x !== id)) : new Set([...current, id]);
      else if (!current.has(id) || (!e.shiftKey && current.size > 1)) next = new Set([id]);
      if (next !== current) {
        selectedRef.current = next;
        setSelectedIds(next);
      }
      const td = e.target.closest("td[data-c]");
      if (td && td.closest("[data-space-node]") === bodyNode && td.closest("[data-space-scroll]")) {
        const cell = { r: Number(td.getAttribute("data-r")), c: Number(td.getAttribute("data-c")) };
        const prev = cellSelRef.current;
        const anchor = e.shiftKey && prev?.nodeId === id ? prev.a : cell;
        setCellSel({ nodeId: id, a: anchor, b: cell, key: selKey });
        drag.current = { type: "cells", nodeId: id, anchor, sx: e.clientX, sy: e.clientY, moved: false };
      } else {
        drag.current = null;
      }
      return;
    }
    capture();

    if (isMiddle || spaceHeld.current) {
      drag.current = { type: "pan", sx: e.clientX, sy: e.clientY, ox: viewRef.current.x, oy: viewRef.current.y };
      setPanning(true);
      return;
    }

    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const groupEl = e.target.closest("[data-space-group]");
    const nodeEl = e.target.closest("[data-space-node]");

    if (groupEl) {
      let ids = [];
      try {
        ids = JSON.parse(groupEl.getAttribute("data-space-group-ids") || "[]");
      } catch {
        ids = [];
      }
      bringToFront(ids);
      drag.current = {};
      startMove(ids, e);
      return;
    }

    if (nodeEl) {
      const id = nodeEl.getAttribute("data-space-node");
      const current = selectedRef.current;
      let next = current;
      let removeOnClick = false;
      if (additive) {
        if (current.has(id)) removeOnClick = true; // toggled off on release if not dragged
        else next = new Set([...current, id]);
      } else if (!current.has(id)) {
        next = new Set([id]);
      }
      if (next !== current) {
        selectedRef.current = next;
        setSelectedIds(next);
      }
      const ids = [...next];
      bringToFront(ids);
      drag.current = { removeOnClick, clickedId: id, additive };
      startMove(ids, e);
      return;
    }

    // empty space: selection box
    const rect = el.getBoundingClientRect();
    drag.current = {
      type: "marquee",
      ox: e.clientX - rect.left,
      oy: e.clientY - rect.top,
      sx: e.clientX,
      sy: e.clientY,
      additive,
      base: additive ? new Set(selectedRef.current) : new Set(),
      moved: false,
    };
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (d.type === "pan") {
      setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
      return;
    }
    if (d.type === "col") {
      const s = viewRef.current.scale;
      const delta = Math.max(MIN_COL_W - d.cw0, Math.round(d.start + dx / s));
      setNodeSize(d.id, (cur) => ({ cols: { ...cur.cols, [d.key]: delta } }));
      return;
    }
    if (d.type === "resize") {
      const s = viewRef.current.scale;
      setNodeSize(d.id, (cur) => {
        const m = { ...cur[sizeMode] };
        if (d.axis.includes("x")) m.w = Math.round(Math.max(d.minW, d.w0 + dx / s) - d.colDelta);
        if (d.axis.includes("y")) {
          const h = Math.round(Math.max(d.minH, d.h0 + dy / s));
          m.h = h >= d.natural - 1 ? null : h; // as tall as the rows: back to auto
        }
        return { [sizeMode]: m };
      });
      return;
    }
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

    if (d.type === "cells") {
      d.moved = true;
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("td[data-c]");
      if (!hit || hit.closest("[data-space-node]")?.getAttribute("data-space-node") !== d.nodeId || !hit.closest("[data-space-scroll]")) return;
      const b = { r: Number(hit.getAttribute("data-r")), c: Number(hit.getAttribute("data-c")) };
      setCellSel((prev) => (prev && prev.b.r === b.r && prev.b.c === b.c && prev.nodeId === d.nodeId ? prev : { nodeId: d.nodeId, a: d.anchor, b, key: selKey }));
      return;
    }

    if (d.type === "move") {
      if (!d.moved) {
        d.moved = true;
        // hold the moved factories' flow spots still while dragging, and save
        // their tables (their unsaved siblings would otherwise re-flow)
        setPin(d.pins);
        setSaved((prev) => ({ ...prev, ...factoryPositions(Object.keys(d.starts)) }));
      }
      const s = viewRef.current.scale;
      setSaved((prev) => {
        const next = { ...prev };
        Object.entries(d.starts).forEach(([id, p]) => {
          const c = d.pins[factoryOf(id)] ?? 0;
          next[id] = { x: Math.round(p.x + dx / s - c), y: Math.round(p.y + dy / s) };
        });
        return next;
      });
      return;
    }

    if (d.type === "marquee") {
      d.moved = true;
      const rect = containerRef.current.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const box = { x: Math.min(d.ox, cx), y: Math.min(d.oy, cy), w: Math.abs(cx - d.ox), h: Math.abs(cy - d.oy) };
      setMarquee(box);
      // tables touching the box (world coordinates)
      const v = viewRef.current;
      const wx1 = (box.x - v.x) / v.scale;
      const wy1 = (box.y - v.y) / v.scale;
      const wx2 = (box.x + box.w - v.x) / v.scale;
      const wy2 = (box.y + box.h - v.y) / v.scale;
      const next = new Set(d.base);
      nodesRef.current.forEach((n) => {
        const p = positionsRef.current[n.id];
        if (!p) return;
        const h = heightsRef.current[n.id] ?? estimateHeight(n);
        if (p.x < wx2 && p.x + n.width > wx1 && p.y < wy2 && p.y + h > wy1) next.add(n.id);
      });
      selectedRef.current = next;
      setSelectedIds(next);
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    setMarquee(null);
    if (!d) return;
    if (d.type === "cells" && d.moved) {
      suppressClick.current = true; // a drag that ends on a number must not open it
      setTimeout(() => { suppressClick.current = false; }, 0);
    }
    if (d.type === "move" && d.moved) {
      // where the tables were dropped stays put, but from now on it is measured
      // from the flow spot of the rows they landed in
      setSaved((prev) => {
        const { cursors } = computeLayout(nodesRef.current, factoriesRef.current, prev, heightsRef.current, {});
        const next = { ...prev };
        Object.entries(d.pins).forEach(([f, c]) => {
          const delta = c - (cursors[f] ?? 0);
          if (!delta) return;
          nodesRef.current.forEach((n) => {
            if (n.factory === f && next[n.id]) next[n.id] = { ...next[n.id], x: next[n.id].x + delta };
          });
        });
        return next;
      });
      setPin({});
    }
    if (d.type === "move" && !d.moved && d.removeOnClick) {
      const next = new Set(selectedRef.current);
      next.delete(d.clickedId);
      selectedRef.current = next;
      setSelectedIds(next);
    }
    if (d.type === "marquee" && !d.moved && !d.additive) {
      const empty = new Set();
      selectedRef.current = empty;
      setSelectedIds(empty);
    }
  };

  const clearSelection = useCallback(() => {
    const empty = new Set();
    selectedRef.current = empty;
    setSelectedIds(empty);
  }, []);

  // Day cell drill-down: records behind the number, then one record's detail
  const [dayTarget, setDayTarget] = useState(null);
  const [recordDetail, setRecordDetail] = useState(null); // { record, psa, processName }
  // masterDB product record of a clicked 背番号 / 品番
  const [productPeek, setProductPeek] = useState(null);
  const [productState, setProductState] = useState(""); // "" | "loading" | "missing"
  const onOpenProduct = useCallback(async (factory, row) => {
    const seban = String(row.sebanggo || "").trim();
    const hinban = String(row.hinban || "").trim();
    if (!seban && !hinban) return;
    setProductState("loading");
    try {
      let docs = hinban ? await dbQuery("Sasaki_Coating_MasterDB", "masterDB", { 品番: hinban }, { limit: 20 }) : [];
      if ((!Array.isArray(docs) || !docs.length) && seban) docs = await dbQuery("Sasaki_Coating_MasterDB", "masterDB", { 背番号: seban }, { limit: 20 });
      const list = Array.isArray(docs) ? docs : [];
      // same item listed for several factories: both numbers and this factory first
      const score = (d) => (d["品番"] === hinban ? 2 : 0) + (d["背番号"] === seban ? 2 : 0) + (d["工場"] === factory ? 1 : 0);
      const best = [...list].sort((a, b) => score(b) - score(a))[0];
      if (best) {
        setProductPeek(best);
        setProductState("");
      } else setProductState("missing");
    } catch {
      setProductState("missing");
    }
  }, []);
  useEffect(() => {
    if (productState !== "missing") return undefined;
    const t = setTimeout(() => setProductState(""), 3000);
    return () => clearTimeout(t);
  }, [productState]);
  const [stockTarget, setStockTarget] = useState(null); // 材料在庫 pop-up
  const modalOpenRef = useRef(false);
  useLayoutEffect(() => {
    modalOpenRef.current = Boolean(dayTarget || recordDetail || productPeek || stockTarget);
  }, [dayTarget, recordDetail, productPeek, stockTarget]);
  const onOpenStock = useCallback(
    (node, row) => setStockTarget({
      factory: node.factory,
      processLabel: isJa ? PROCESS_META.materialStock.ja : PROCESS_META.materialStock.en,
      days: node.stockDays ?? STOCK_DAYS,
      row: { seiban: row.sebanggo, materialHinban: row.hinban, rolls: row.stockRolls, noFactory: row.noFactory, otherFactories: row.otherFactories },
    }),
    [isJa]
  );
  const onOpenDay = useCallback(
    (node, row, date) => {
      const plan = node.kind === "plan";
      const meta = PROCESS_META[plan ? "pressDB" : node.process];
      const planTo = node.planDays?.length ? node.planDays[node.planDays.length - 1] : range.to;
      setDayTarget({
        factory: node.factory,
        process: plan ? "pressDB" : node.process,
        processLabel: meta ? (isJa ? meta.ja : meta.en) : node.process,
        anyFactory: plan && Boolean(row.madeAnyFactory),
        sebanggo: row.sebanggo,
        hinban: row.hinban,
        labelHinban: row.labelHinban,
        // a day cell -> that date; a Total cell -> the whole range
        // (Required vs made: its own weeks / month, made up to today)
        ...(date ? { date } : plan ? { from: node.planDays?.[0] ?? range.from, to: planTo > node.today ? node.today : planTo } : { from: range.from, to: range.to }),
        psa: node.kind === "psa",
      });
    },
    [isJa, range.from, range.to]
  );

  // keyboard: Space (hold) pans, arrows nudge the selection, Esc clears it
  useEffect(() => {
    const typing = () => {
      if (modalOpenRef.current) return true;
      const a = document.activeElement;
      return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
    };
    const onKeyDown = (e) => {
      if (typing()) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!spaceHeld.current) {
          spaceHeld.current = true;
          setSpaceDown(true);
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c" && cellSelRef.current && copyRef.current?.text) {
        e.preventDefault();
        navigator.clipboard?.writeText(copyRef.current.text).then(() => setCopied(true)).catch(() => {});
        return;
      }
      if (e.key === "Escape" && cellSelRef.current) {
        e.preventDefault();
        setCellSel(null);
        return;
      }
      if (e.key === "Escape" && selectedRef.current.size) {
        e.preventDefault();
        clearSelection();
        return;
      }
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const dir = dirs[e.key];
      if (!dir || selectedRef.current.size === 0) return;
      e.preventDefault();
      const stepPx = e.shiftKey ? 50 : 10;
      const ids = [...selectedRef.current];
      setSaved((prev) => {
        const next = { ...prev, ...factoryPositions(ids) };
        ids.forEach((id) => {
          const p = next[id];
          if (p) next[id] = { x: p.x + dir[0] * stepPx, y: p.y + dir[1] * stepPx };
        });
        return next;
      });
    };
    const onKeyUp = (e) => {
      if (e.code !== "Space") return;
      if (!typing()) e.preventDefault(); // don't "press" a focused button
      spaceHeld.current = false;
      setSpaceDown(false);
    };
    const onBlur = () => {
      spaceHeld.current = false;
      setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [clearSelection, factoryPositions]);

  // one factory back to its default slot; every other table stays where it is
  const resetFactory = (factory) => {
    const ids = nodesRef.current.filter((n) => n.factory === factory).map((n) => n.id);
    setSaved((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });
    setSizes((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });
    requestAnimationFrame(() => requestAnimationFrame(() => fitBounds(ids, { maxScale: FOCUS_SCALE })));
  };

  const resetLayout = () => {
    if (!window.confirm(L("resetConfirm"))) return;
    setSaved({});
    setSizes({});
    setZOrder({});
    requestAnimationFrame(() => requestAnimationFrame(fitAll));
  };

  // search
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const searchTimer = useRef(null);
  const searchInputRef = useRef(null);
  const matches = useMemo(() => findMatches(nodes, appliedQuery), [nodes, appliedQuery]);

  const focusMatch = useCallback((m) => {
    const el = containerRef.current;
    const p = positionsRef.current[m.nodeId];
    if (!el || !p) return;
    if (!m.rowKey) {
      fitBounds([m.nodeId], { maxScale: FOCUS_SCALE });
      return;
    }
    const nodeEl = el.querySelector(`[data-space-node="${CSS.escape(m.nodeId)}"]`);
    const rowEl = nodeEl && [...nodeEl.querySelectorAll("[data-space-row]")].find(
      (r) => r.getAttribute("data-space-row") === m.rowKey
    );
    let rowY = p.y + 20;
    const sc = rowEl?.closest("[data-space-scroll]");
    if (sc && sc.scrollHeight > sc.clientHeight) {
      sc.scrollTop = Math.max(0, rowEl.offsetTop - sc.clientHeight / 2);
    }
    if (nodeEl && rowEl) {
      const nr = nodeEl.getBoundingClientRect();
      const rr = rowEl.getBoundingClientRect();
      const visualScale = nr.width / (nodeEl.offsetWidth || NODE_W) || 1;
      rowY = p.y + (rr.top - nr.top + rr.height / 2) / visualScale;
    }
    const scale = clamp(Math.max(viewRef.current.scale, FOCUS_SCALE), MIN_SCALE, MAX_SCALE);
    animateTo({
      scale,
      x: el.clientWidth / 2 - (p.x + (nodesRef.current.find((n) => n.id === m.nodeId)?.width ?? NODE_W) / 2) * scale,
      y: el.clientHeight / 2 - rowY * scale,
    });
  }, [animateTo, fitBounds]);

  const applySearch = useCallback((text) => {
    setAppliedQuery(text);
    const found = findMatches(nodesRef.current, text);
    if (found.length === 1) {
      setActiveIndex(0);
      requestAnimationFrame(() => focusMatch(found[0]));
    } else {
      setActiveIndex(-1);
      if (found.length > 1) fitBounds([...new Set(found.map((m) => m.nodeId))], { maxScale: FOCUS_SCALE });
    }
  }, [fitBounds, focusMatch]);

  const onQueryChange = (text) => {
    setQuery(text);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => applySearch(text), 280);
  };

  const step = (dir) => {
    if (matches.length === 0) return;
    if (norm(query) !== norm(appliedQuery)) {
      clearTimeout(searchTimer.current);
      applySearch(query);
      return;
    }
    const next = activeIndex < 0
      ? (dir > 0 ? 0 : matches.length - 1)
      : (activeIndex + dir + matches.length) % matches.length;
    setActiveIndex(next);
    focusMatch(matches[next]);
  };

  const clearSearch = () => {
    clearTimeout(searchTimer.current);
    setQuery("");
    setAppliedQuery("");
    setActiveIndex(-1);
  };

  // "/" focuses search
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || modalOpenRef.current) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // per-node highlight props (stable per node so untouched tables don't re-render)
  const searchActive = norm(appliedQuery) !== "";
  const matchInfo = useMemo(() => {
    const byNode = new Map();
    matches.forEach((m) => {
      if (!byNode.has(m.nodeId)) byNode.set(m.nodeId, { rows: new Set(), whole: false });
      const entry = byNode.get(m.nodeId);
      if (m.rowKey) entry.rows.add(m.rowKey);
      else entry.whole = true;
    });
    return byNode;
  }, [matches]);
  const activeMatch = activeIndex >= 0 ? matches[activeIndex] : null;

  // one tinted area + big title per factory, wrapped around wherever its tables are
  // A title per cluster of a factory's tables: tables within CLUSTER_GAP of each other
  // (chained) share one title; a table dragged far away gets its own title.
  const groups = useMemo(() => {
    const out = [];
    factories.forEach((factory) => {
      const own = nodes.filter((n) => n.factory === factory);
      if (own.length === 0) return;
      const box = (n) => {
        const p = positions[n.id];
        return { x1: p.x, y1: p.y, x2: p.x + n.width, y2: p.y + (heights[n.id] ?? estimateHeight(n)) };
      };
      const boxes = own.map(box);
      const gap = (a, b) => Math.hypot(
        Math.max(0, Math.max(a.x1, b.x1) - Math.min(a.x2, b.x2)),
        Math.max(0, Math.max(a.y1, b.y1) - Math.min(a.y2, b.y2))
      );
      // single-link clustering (a handful of tables per factory)
      const clusterOf = own.map((_, k) => k);
      const find = (k) => (clusterOf[k] === k ? k : (clusterOf[k] = find(clusterOf[k])));
      for (let a = 0; a < own.length; a += 1) {
        for (let b = a + 1; b < own.length; b += 1) {
          if (gap(boxes[a], boxes[b]) <= CLUSTER_GAP) clusterOf[find(a)] = find(b);
        }
      }
      const clusters = new Map();
      own.forEach((n, k) => {
        const root = find(k);
        if (!clusters.has(root)) clusters.set(root, []);
        clusters.get(root).push(k);
      });

      clusters.forEach((members) => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        members.forEach((k) => {
          minX = Math.min(minX, boxes[k].x1);
          minY = Math.min(minY, boxes[k].y1);
          maxX = Math.max(maxX, boxes[k].x2);
          maxY = Math.max(maxY, boxes[k].y2);
        });
        const clusterNodes = members.map((k) => own[k]);
        const summary = clusterNodes
          .filter((n) => n.kind !== "empty")
          .map((n) => {
            const meta = PROCESS_META[n.process] ?? { en: n.process, ja: n.process };
            const value = n.kind === "psa"
              ? `${fmt(n.sum.meters)} m`
              : n.kind === "stock"
                ? `${fmt(n.sum.rolls)} ${isJa ? "本" : "rolls"}`
              : n.kind === "plan"
                ? `${fmt(n.sum.made)} / ${fmt(n.sum.required)}`
                : `${fmt(n.sum.total)}`;
            return { label: isJa ? meta.ja : meta.en, value, accent: meta.accent };
          });
        const ids = clusterNodes.map((n) => n.id);
        out.push({
          key: `${factory}#${[...ids].sort()[0]}`,
          factory,
          ids,
          x: minX - GROUP_PAD,
          y: minY - GROUP_HEAD - GROUP_PAD,
          w: maxX - minX + GROUP_PAD * 2,
          h: maxY - minY + GROUP_HEAD + GROUP_PAD * 2,
          summary,
        });
      });
    });
    return out;
  }, [factories, nodes, positions, heights, isJa]);

  // export
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);
  const selectedExisting = nodes.filter((n) => selectedIds.has(n.id) && n.kind !== "empty");
  const runExport = async (kind) => {
    setExportOpen(false);
    const exportNodes = withSort(selectedExisting.length ? selectedExisting : nodes, sorts, metrics);
    setExporting(kind);
    setExportError(null);
    try {
      const opts = { daily: daily ? { dayList, metrics } : undefined };
      if (kind === "csv") exportSpaceCsv(exportNodes, range, opts);
      if (kind === "xlsx") await exportSpaceExcel(exportNodes, range, factories, opts);
      if (kind === "pdf") await exportSpacePdf(exportNodes, range, factories, factoryColor, opts);
    } catch (err) {
      console.error("Space view export failed:", err);
      setExportError(err.message || String(err));
    } finally {
      setExporting(null);
    }
  };
  const canExport = !loading && nodes.some((n) => n.kind !== "empty");

  const [exportingNodeId, setExportingNodeId] = useState(null);
  const exportNode = useCallback(async (nodeId, kind) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node || node.kind === "empty") return;
    const [one] = withSort([node], sorts, metrics);
    const meta = PROCESS_META[node.process];
    const suffix = `${node.factory}_${meta?.ja ?? node.process}`;
    setExportingNodeId(nodeId);
    setExportError(null);
    try {
      const opts = { suffix, daily: daily ? { dayList, metrics } : undefined };
      if (kind === "csv") exportSpaceCsv([one], range, opts);
      if (kind === "xlsx") await exportSpaceExcel([one], range, [node.factory], opts);
      if (kind === "pdf") await exportSpacePdf([one], range, [node.factory], factoryColor, opts);
    } catch (err) {
      console.error("Table export failed:", err);
      setExportError(err.message || String(err));
    } finally {
      setExportingNodeId(null);
    }
  }, [nodes, sorts, metrics, range, factoryColor, daily, dayList]);

  // date presets
  const setPreset = (kind) => setRange(presetRange(kind), kind);
  const setFrom = (v) => v && setRange((r) => (v > r.to ? { from: v, to: v } : { ...r, from: v }));
  const setTo = (v) => v && setRange((r) => (v < r.from ? { from: v, to: v } : { ...r, to: v }));
  const presetActive = (kind) => {
    const t = todayStr();
    if (kind === "today") return range.from === t && range.to === t;
    if (kind === "week") {
      const w = presetRange("week");
      return range.from === w.from && range.to === w.to;
    }
    const now = new Date();
    return range.from === dayStr(new Date(now.getFullYear(), now.getMonth(), 1)) && range.to === t;
  };

  const inputCls = "h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]";
  const btnCls = "inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors";

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        {toolbarStart}
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          {L("from")}
          <input type="date" className={inputCls} value={range.from} max={todayStr()} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          {L("to")}
          <input type="date" className={inputCls} value={range.to} max={todayStr()} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-hover)] p-0.5 gap-0.5">
          {[["today", "today"], ["week", "thisWeek"], ["month", "thisMonth"]].map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              onClick={() => setPreset(kind)}
              className={`h-7 rounded-[4px] px-2.5 text-[11px] font-semibold transition-colors ${
                presetActive(kind)
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {L(label)}
            </button>
          ))}
        </div>

        <div
          title={!dataHasDays && dayCount >= 2 && !loading ? L("dailyNeedsServer") : !dailyRangeOk ? L("dailyDisabled") : undefined}
          className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-hover)] p-0.5 gap-0.5"
        >
          {[["summary", "summary", "table_rows"], ["daily", "daily", "calendar_view_week"]].map(([key, label, icon]) => {
            const disabled = key === "daily" && (!dailyRangeOk || (!loading && !dataHasDays));
            const active = key === "daily" ? daily : !daily;
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => changeMode(key)}
                className={`inline-flex h-7 items-center gap-1 rounded-[4px] px-2.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{icon}</span>
                {L(label)}
              </button>
            );
          })}
        </div>

        <div className="relative ml-auto flex items-center">
          <span className="material-symbols-outlined pointer-events-none absolute left-2 text-[var(--text-muted)]" style={{ fontSize: 16 }}>search</span>
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            placeholder={L("search")}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
              if (e.key === "Escape") clearSearch();
            }}
            className={`${inputCls} w-48 lg:w-72 pl-7 pr-24 font-sans`}
          />
          {query && (
            <div className="absolute right-1 flex items-center gap-0.5">
              <span className={`px-1 text-[10px] font-mono ${searchActive && matches.length === 0 ? "text-[var(--status-danger)]" : "text-[var(--text-muted)]"}`}>
                {searchActive
                  ? matches.length === 0
                    ? L("noMatch")
                    : activeIndex >= 0 ? `${activeIndex + 1}/${matches.length}` : `${matches.length} ${L("matches")}`
                  : ""}
              </span>
              <IconBtn icon="keyboard_arrow_up" onClick={() => step(-1)} />
              <IconBtn icon="keyboard_arrow_down" onClick={() => step(1)} />
              <IconBtn icon="close" onClick={clearSearch} />
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            className={`${btnCls} disabled:opacity-50 disabled:cursor-not-allowed`}
            disabled={!canExport || Boolean(exporting)}
            onClick={() => setExportOpen((o) => !o)}
          >
            <span className={`material-symbols-outlined text-[var(--text-muted)] ${exporting ? "animate-pulse" : ""}`} style={{ fontSize: 16 }}>download</span>
            {exporting ? `${L("exporting")}…` : L("export")}
            <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>expand_more</span>
          </button>
          {exportOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setExportOpen(false)} />
              <div className="absolute right-0 top-9 z-50 w-56 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
                <p className="px-2.5 pb-1 pt-1.5 text-[10px] text-[var(--text-muted)]">{selectedExisting.length
                  ? L("exportNoteSelected").replace("{n}", selectedExisting.length)
                  : L("exportNote")}</p>
                {[
                  ["csv", "CSV", "description"],
                  ["xlsx", "Excel (.xlsx)", "table_chart"],
                  ["pdf", "PDF", "picture_as_pdf"],
                ].map(([kind, label, icon]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => runExport(kind)}
                    className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>{icon}</span>
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <button type="button" className={btnCls} onClick={syncExcel} disabled={excelSync.busy} title={L("syncExcelTitle")} style={excelSync.busy ? { opacity: 0.6, cursor: "wait" } : undefined}>
          <span className={`material-symbols-outlined text-[var(--text-muted)] ${excelSync.busy ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>sync</span>
          {L("syncExcel")}
        </button>

        <button type="button" className={btnCls} onClick={() => setReloadTick((t) => t + 1)}>
          <span className={`material-symbols-outlined text-[var(--text-muted)] ${loading ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>refresh</span>
          {L("refresh")}
        </button>
        {toolbarEnd}
      </div>

      {/* canvas */}
      <div
        ref={containerRef}
        onPointerDown={onPointerDown}
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClickCapture={(e) => {
          if (!suppressClick.current) return;
          suppressClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerCancel={onPointerUp}
        className={`relative flex-1 min-h-[240px] overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] touch-none ${panning ? "cursor-grabbing [&_*]:!cursor-grabbing" : spaceDown ? "cursor-grab [&_*]:!cursor-grab" : "cursor-default"}`}
        style={{
          backgroundImage: "radial-gradient(var(--border-strong, var(--border)) 1px, transparent 1px)",
          backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div
          ref={worldRef}
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            "--inv": 1 / view.scale, // handles keep a usable size when zoomed out
            transition: animating ? `transform ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1)` : "none",
          }}
        >
          {groups.map((g) => {
            const color = factoryColor.get(g.factory) ?? "#64748b";
            const groupDimmed = searchActive && matches.length > 0 && !g.ids.some((id) => matchInfo.has(id));
            return (
              <div
                key={`group-${g.key}`}
                className="pointer-events-none absolute left-0 top-0 transition-opacity duration-200"
                style={{
                  transform: `translate(${g.x}px, ${g.y}px)`,
                  width: g.w,
                  height: g.h,
                  opacity: groupDimmed ? 0.35 : 1,
                }}
              >
                <div
                  data-space-group={g.factory}
                  data-space-group-ids={JSON.stringify(g.ids)}
                  title={isJa ? "ドラッグでこの見出しの表を移動" : "Drag to move the tables under this title"}
                  className="pointer-events-auto absolute left-0 top-0 flex cursor-grab select-none flex-col justify-center gap-1.5 px-7 active:cursor-grabbing"
                  style={{ height: GROUP_HEAD + GROUP_PAD - 8 }}
                >
                  <div className="flex items-center gap-3">
                    <span className="h-4 w-4 flex-shrink-0 rounded-full" style={{ background: color }} />
                    <span className="whitespace-nowrap text-[34px] font-bold leading-none tracking-tight" style={{ color }}>
                      {factoryTitle(g.factory)}
                    </span>
                    {movedFactories.has(g.factory) && (
                      <button
                        type="button"
                        data-no-drag
                        title={L("resetFactory")}
                        onClick={() => resetFactory(g.factory)}
                        className="ml-1 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] shadow-2xs hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 22 }}>restart_alt</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-7 text-[13px] font-mono text-[var(--text-muted)]">
                    {g.summary.map((item) => (
                          <span key={item.label} className="whitespace-nowrap">
                            <span className="font-semibold" style={{ color: item.accent }}>{item.label}</span>{" "}
                            <span className="text-[var(--text-primary)] font-bold">{item.value}</span>
                          </span>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}

          {nodes.map((n) => {
            const p = positions[n.id];
            const info = matchInfo.get(n.id);
            return (
              <SpaceNode
                key={n.id}
                node={n}
                x={p.x}
                y={p.y}
                z={zOrder[n.id] ?? 0}
                color={factoryColor.get(n.factory)}
                dimmed={searchActive && matches.length > 0 && !info}
                highlighted={Boolean(info?.whole) || (activeMatch?.nodeId === n.id && !activeMatch.rowKey)}
                matchedRows={info?.rows}
                activeRowKey={activeMatch?.nodeId === n.id ? activeMatch.rowKey : null}
                isJa={isJa}
                onMeasure={onMeasure}
                selected={selectedIds.has(n.id)}
                sort={sorts[n.id]}
                onSort={onSort}
                onExportNode={exportNode}
                exportBusy={exportingNodeId === n.id}
                dayList={daily ? dayList : null}
                emptyDays={daily ? emptyDays : null}
                metric={metrics[n.id] ?? "qty"}
                onMetric={onMetric}
                onOpenDay={onOpenDay}
                onOpenStock={onOpenStock}
                unsyncedDays={daily ? unsyncedDays : null}
                cellSel={cellSel?.nodeId === n.id ? cellSel : null}
                copyRef={copyRef}
                onOpenProduct={onOpenProduct}
                onSelStats={setSelStats}
                onTableView={onTableView}
                onHiddenWidth={onHiddenWidth}
                onCopyText={onCopyText}
              />
            );
          })}
        </div>

        {/* factory chips: checkbox shows / hides a factory, the name zooms to it;
            table chips below: hide a table type in every factory */}
        <div className="absolute left-3 top-3 z-20 flex max-w-[calc(100%-340px)] flex-col items-start gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-1.5">
          {allFactories.map((f) => {
            const shown = !hiddenFactories.has(f);
            return (
              <span
                key={f}
                className={`inline-flex items-center rounded-full border bg-[var(--surface)] text-[11px] font-semibold shadow-2xs backdrop-blur ${
                  shown ? "border-[var(--border)] text-[var(--text-primary)] hover:border-[var(--border-strong)]" : "border-dashed border-[var(--border)] text-[var(--text-muted)]"
                }`}
                style={{ borderColor: shown ? undefined : "var(--border)" }}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={shown}
                  title={shown ? L("hideFactory") : L("showFactory")}
                  onClick={() => setHidden((prev) => {
                    const s = new Set(prev);
                    if (s.has(f)) s.delete(f);
                    else s.add(f);
                    return s;
                  })}
                  className="flex h-6 items-center pl-2 pr-1"
                >
                  <span className={`flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border ${shown ? "border-blue-600 bg-blue-600 text-white" : "border-[var(--border-strong)] bg-[var(--surface)]"}`} style={{ borderColor: shown ? undefined : "var(--border-strong)" }}>
                    {shown && <span className="material-symbols-outlined" style={{ fontSize: 12, fontWeight: 700 }}>check</span>}
                  </span>
                </button>
                <button
                  type="button"
                  title={L("zoomFactory")}
                  onClick={() => {
                    if (!shown) {
                      setHidden((prev) => { const s = new Set(prev); s.delete(f); return s; });
                      return;
                    }
                    fitBounds(nodes.filter((n) => n.factory === f).map((n) => n.id), { maxScale: FOCUS_SCALE });
                  }}
                  className={`inline-flex h-6 items-center gap-1.5 pl-0.5 pr-2.5 ${shown ? "" : "line-through"}`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: factoryColor.get(f), opacity: shown ? 1 : 0.4 }} />
                  {f}
                </button>
              </span>
            );
          })}
          {allFactories.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setHidden(new Set())}
                disabled={hiddenFactories.size === 0}
                className="h-6 rounded-full px-2 text-[11px] font-semibold text-blue-600 hover:underline disabled:text-[var(--text-muted)] disabled:no-underline"
              >
                {L("showAll")}
              </button>
              <button
                type="button"
                onClick={() => setHidden(new Set(allFactories))}
                disabled={factories.length === 0}
                className="h-6 rounded-full px-2 text-[11px] font-semibold text-blue-600 hover:underline disabled:text-[var(--text-muted)] disabled:no-underline"
              >
                {L("hideAll")}
              </button>
            </>
          )}
        </div>
        {allProcesses.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{L("tablesLabel")}</span>
            {allProcesses.map((p) => {
              const shown = !hiddenProcesses.has(p);
              const meta = PROCESS_META[p];
              return (
                <button
                  key={p}
                  type="button"
                  role="checkbox"
                  aria-checked={shown}
                  title={shown ? L("hideProcess") : L("showProcess")}
                  onClick={() => setHiddenProcesses((prev) => {
                    const s = new Set(prev);
                    if (s.has(p)) s.delete(p);
                    else s.add(p);
                    return s;
                  })}
                  className={`inline-flex h-6 items-center gap-1.5 rounded-full border bg-[var(--surface)] pl-2 pr-2.5 text-[11px] font-semibold shadow-2xs ${
                    shown ? "border-[var(--border)] text-[var(--text-primary)] hover:border-[var(--border-strong)]" : "border-dashed border-[var(--border)] text-[var(--text-muted)]"
                  }`}
                >
                  <span className={`flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border ${shown ? "border-blue-600 bg-blue-600 text-white" : "border-[var(--border-strong)] bg-[var(--surface)]"}`}>
                    {shown && <span className="material-symbols-outlined" style={{ fontSize: 12, fontWeight: 700 }}>check</span>}
                  </span>
                  <span className="h-2 w-2 rounded-sm" style={{ background: meta?.accent || "var(--text-muted)", opacity: shown ? 1 : 0.4 }} />
                  <span className={shown ? "" : "line-through"}>{meta ? (isJa ? meta.ja : meta.en) : p}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setHiddenProcesses(new Set())}
              disabled={hiddenProcesses.size === 0}
              className="h-6 rounded-full px-2 text-[11px] font-semibold text-blue-600 hover:underline disabled:text-[var(--text-muted)] disabled:no-underline"
            >
              {L("showAll")}
            </button>
          </div>
        )}
        </div>
        {allFactories.length > 0 && factories.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-[var(--text-muted)]">
            {L("allHidden")}
          </div>
        )}
        {factories.length > 0 && rawNodes.length > 0 && nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-[var(--text-muted)]">
            {L("allTablesHidden")}
          </div>
        )}

        {/* selection box */}
        {marquee && (
          <div
            className="pointer-events-none absolute z-30 rounded-[2px] border border-blue-500 bg-blue-500/10"
            style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
          />
        )}

        {/* bottom bar: selected tables + selected cells, side by side */}
        {(selectedIds.size > 0 || (cellSel && selStats && selStats.cells > 0)) && (
          <div className="pointer-events-none absolute bottom-6 left-1/2 z-30 flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2">
        {selectedIds.size > 0 && (
          <div
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-blue-500/40 bg-[var(--surface)] py-1 pl-3 pr-1 text-[11px] font-semibold text-[var(--text-primary)] shadow-sm"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="h-2 w-2 rounded-full bg-blue-500" />
            {L("selected").replace("{n}", selectedIds.size)}
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-full px-2 py-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              {L("clearSelection")}
            </button>
          </div>
        )}

        {cellSel && selStats && selStats.cells > 0 && (
          <div
            className="pointer-events-auto flex items-center gap-3 rounded-full border border-blue-500/40 bg-[var(--surface)] py-1 pl-3 pr-1 text-[11px] font-mono text-[var(--text-primary)] shadow-lg dark:border-blue-700"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {selStats.numbers > 0 && (
              <>
                <span><span className="text-[var(--text-muted)]">{L("sum2")}</span> <b>{fmt(Math.round(selStats.sum * 100) / 100)}</b></span>
                <span><span className="text-[var(--text-muted)]">{L("average")}</span> <b>{fmt(Math.round((selStats.sum / selStats.numbers) * 100) / 100)}</b></span>
              </>
            )}
            <span><span className="text-[var(--text-muted)]">{L("count")}</span> <b>{fmt(selStats.count)}</b></span>
            <span className="text-[10px] text-[var(--text-muted)]">{L("copyHint")}</span>
            <button
              type="button"
              title="Esc"
              onClick={() => setCellSel(null)}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
            </button>
          </div>
        )}
          </div>
        )}

        {/* status */}
        {exportError && (
          <div className="absolute left-1/2 top-12 z-20 -translate-x-1/2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold text-[var(--status-danger)] shadow-sm">
            {L("exportFailed")} ({exportError})
          </div>
        )}
        {productState && (
          <div className={`absolute left-1/2 bottom-[4.5rem] z-20 -translate-x-1/2 rounded-full border bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold shadow-sm ${
            productState === "missing" ? "border-amber-400 text-amber-700 dark:text-amber-300" : "border-[var(--border)] text-[var(--text-muted)]"
          }`}>
            {productState === "missing" ? L("productMissing") : L("productLoading")}
          </div>
        )}
        {copied && (
          <div className="absolute left-1/2 bottom-[4.5rem] z-20 -translate-x-1/2 rounded-full border border-blue-400 bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold text-blue-700 shadow-sm dark:text-blue-300">
            {L("copied")}
          </div>
        )}
        {(excelSync.busy || excelSync.msg) && (
          <div className={`absolute left-1/2 top-12 z-20 max-w-[80%] -translate-x-1/2 rounded-full border bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold shadow-sm ${
            excelSync.busy ? "border-[var(--border)] text-[var(--text-muted)]" : excelSync.error ? "border-[var(--status-danger)] text-[var(--status-danger)]" : "border-emerald-500 text-emerald-700 dark:text-emerald-300"
          }`}>
            {excelSync.busy ? L("syncing") : excelSync.msg}
          </div>
        )}
        {!loading && !result.error && !excelSync.busy && unsyncedMonths.length > 0 && (
          <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full border border-amber-400 bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold text-amber-700 shadow-sm dark:text-amber-300">
            {L("planNotSynced")} {unsyncedMonths.join(", ")} — {L("planSyncHint")}
          </div>
        )}
        {(loading || result.error) && (
          <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold shadow-sm">
            {result.error && !loading
              ? <span className="text-[var(--status-danger)]">{L("loadError")} ({result.error})</span>
              : <span className="text-[var(--text-muted)]">{L("loading")}…</span>}
          </div>
        )}

        {/* camera controls */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-sm" onPointerDown={(e) => e.stopPropagation()}>
          <IconBtn icon="remove" onClick={() => zoomBy(1 / 1.25)} />
          <span className="w-11 text-center text-[11px] font-mono text-[var(--text-muted)]">{Math.round(view.scale * 100)}%</span>
          <IconBtn icon="add" onClick={() => zoomBy(1.25)} />
          <span className="mx-0.5 h-5 w-px bg-[var(--border)]" />
          <button type="button" onClick={fitAll} className="h-7 rounded-[4px] px-2 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]">{L("fit")}</button>
          <button type="button" onClick={resetLayout} className="h-7 rounded-[4px] px-2 text-[11px] font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">{L("resetLayout")}</button>
        </div>

        <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded bg-[var(--surface-subtle)] px-1 text-[10px] text-[var(--text-muted)]">{L("hint")}</div>
      </div>

      {/* tells the page a pop-up is open, so Esc closes it instead of leaving focus mode */}
      {(dayTarget || recordDetail || productPeek || stockTarget) && <span data-space-modal="" hidden />}
      {stockTarget && <MaterialStockModal target={stockTarget} isJa={isJa} onClose={() => setStockTarget(null)} />}
      {dayTarget && (
        <DayRecordsModal
          target={dayTarget}
          isJa={isJa}
          onClose={() => setDayTarget(null)}
          onOpenRecord={(record) =>
            setRecordDetail({ record, psa: dayTarget.psa, processName: RECORD_PROCESS_NAME[dayTarget.process] ?? "Press" })
          }
        />
      )}
      {recordDetail &&
        (recordDetail.psa ? (
          <FirstFactoryDetailModal roll={recordDetail.record} onClose={() => setRecordDetail(null)} zIndex="z-[70]" />
        ) : (
          <RecordDetailModal
            record={recordDetail.record}
            processName={recordDetail.processName}
            onClose={() => setRecordDetail(null)}
            zIndex="z-[70]"
          />
        ))}
      {productPeek && (
        <MasterProductDetailModal open readOnly record={productPeek} onClose={() => setProductPeek(null)} />
      )}
    </div>
  );
}

function IconBtn({ icon, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
    >
      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{icon}</span>
    </button>
  );
}
