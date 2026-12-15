import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fetchFactorySpaceSummary, fetchMasterFactories } from "../../services/api";
import { useLanguage } from "../../contexts/LanguageContext";
import { exportSpaceCsv, exportSpaceExcel, exportSpacePdf } from "../../utils/factorySpaceExport";

// ─── Factory List › Space view ────────────────────────────────────────────────
// A free canvas (pan / zoom) with one table per factory × process. Tables can be
// dragged anywhere; positions and the camera are kept in this browser only.

const LAYOUT_KEY = "freya.factorySpace.layout.v2";
const VIEW_KEY = "freya.factorySpace.view.v1";

const NODE_W = 400;
const COL_GAP = 220;
const GROUP_PAD = 28; // space between a factory's title and its tables
const GROUP_HEAD = 96; // title area above the tables
const ROW_GAP = 40;
const MIN_SCALE = 0.1;
const MAX_SCALE = 2.5;
const FOCUS_SCALE = 1.1;
const ANIM_MS = 360;
const MAX_ROWS = 12;
const ROW_H = 26;
const HEADER_H = 24;
const EXPANDED_KEY = "freya.factorySpace.expanded.v1";

const PROCESS_ORDER = ["pressDB", "SRSDB", "slitDB", "kensaDB", "firstFactoryProduction"];
const PROCESS_META = {
  pressDB: { en: "Press", ja: "プレス", accent: "#2563eb" },
  SRSDB: { en: "SRS", ja: "SRS", accent: "#7c3aed" },
  slitDB: { en: "Slit", ja: "スリット", accent: "#0891b2" },
  kensaDB: { en: "Inspection", ja: "検査", accent: "#059669" },
  firstFactoryProduction: { en: "PSA (laminating)", ja: "PSA (ラミネート)", accent: "#d97706" },
};
const FACTORY_COLORS = ["#d97706", "#2563eb", "#059669", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#475569"];

const TEXT = {
  from: ["From", "開始"],
  to: ["To", "終了"],
  today: ["Today", "今日"],
  last7: ["7 days", "7日間"],
  thisMonth: ["This month", "今月"],
  search: ["Search 背番号, 品番, factory, process", "背番号・品番・工場・工程で検索"],
  matches: ["matches", "件"],
  noMatch: ["No match", "該当なし"],
  refresh: ["Refresh", "更新"],
  fit: ["Fit all", "全体表示"],
  resetLayout: ["Reset layout", "配置をリセット"],
  resetConfirm: ["Put every table back in its default place?", "すべての表を初期配置に戻しますか？"],
  loading: ["Loading", "読み込み中"],
  noProduction: ["No production in this range", "この期間の生産はありません"],
  parts: ["parts", "品目"],
  total: ["Total", "数量"],
  ng: ["NG", "不良"],
  rate: ["Rate", "不良率"],
  rolls: ["Rolls", "ロール"],
  completed: ["Completed", "完了"],
  meters: ["Meters", "メートル"],
  labelHinban: ["Label", "ラベル"],
  sum: ["Total", "合計"],
  hint: ["Drag empty space to pan · Ctrl/⌘ + scroll or pinch to zoom · drag a table to move it · drag a factory title to move the whole factory", "空白をドラッグで移動・Ctrl/⌘ + スクロールでズーム・表をドラッグで配置・工場名をドラッグで工場ごと移動"],
  loadError: ["Could not load data", "データを読み込めませんでした"],
  expand: ["Show all rows", "全行を表示"],
  export: ["Export", "エクスポート"],
  exporting: ["Exporting", "出力中"],
  exportNote: ["All tables in the selected period", "選択期間のすべての表"],
  exportFailed: ["Export failed", "エクスポートに失敗しました"],
  collapse: ["Show fewer rows", "行を折りたたむ"],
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
function rateClass(rate) {
  if (rate >= 2) return "text-[var(--status-danger)]";
  if (rate >= 1) return "text-amber-600 dark:text-amber-400";
  return "text-emerald-600 dark:text-emerald-400";
}
function estimateHeight(node, expanded = false) {
  if (node.kind === "empty") return 90;
  const shown = expanded ? node.rows.length : Math.min(node.rows.length, MAX_ROWS);
  return 140 + shown * ROW_H;
}

// Turn the API response into nodes, one per factory × process (+ one empty node
// for a factory that made nothing in the range, so it stays on the map).
function buildNodes(data, masterFactories) {
  const byId = new Map();
  const ensure = (factory, process, kind) => {
    const id = `${factory}::${process}`;
    if (!byId.has(id)) byId.set(id, { id, factory, process, kind, rows: [] });
    return byId.get(id);
  };

  (data?.rows ?? []).forEach((r) => {
    const factory = r.factory || "—";
    const node = ensure(factory, r.process, "table");
    node.rows.push({
      key: `${r.sebanggo}|${r.hinban}`,
      sebanggo: r.sebanggo,
      hinban: r.hinban,
      total: Number(r.total) || 0,
      ng: Number(r.ng) || 0,
      records: r.records,
    });
  });
  (data?.firstFactory ?? []).forEach((r) => {
    const node = ensure("第一工場", "firstFactoryProduction", "psa");
    node.rows.push({
      key: r.hinban,
      hinban: r.hinban,
      labelHinban: r.labelHinban,
      hinmei: r.hinmei,
      rolls: Number(r.rolls) || 0,
      completed: Number(r.completed) || 0,
      meters: Number(r.meters) || 0,
    });
  });

  byId.forEach((node) => {
    if (node.kind === "psa") {
      node.rows.sort((a, b) => b.meters - a.meters);
      node.sum = node.rows.reduce(
        (s, r) => ({ rolls: s.rolls + r.rolls, completed: s.completed + r.completed, meters: s.meters + r.meters }),
        { rolls: 0, completed: 0, meters: 0 }
      );
      node.sum.meters = Math.round(node.sum.meters * 10) / 10;
    } else {
      node.rows.sort((a, b) => b.total - a.total);
      node.sum = node.rows.reduce((s, r) => ({ total: s.total + r.total, ng: s.ng + r.ng }), { total: 0, ng: 0 });
    }
  });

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
      nodes.push({ id: `${factory}::_empty`, factory, process: null, kind: "empty", rows: [], sum: null });
    } else {
      nodes.push(...own);
    }
  });
  return { nodes, factories };
}

// Saved positions win. A node without one goes under its factory's other tables,
// or into its factory's default column.
function computeLayout(nodes, factories, saved) {
  const pos = {};
  const colIndex = new Map(factories.map((f, i) => [f, i]));
  const bottomByFactory = new Map();
  const xByFactory = new Map();

  nodes.forEach((n) => {
    const s = saved[n.id];
    if (s) {
      pos[n.id] = { x: s.x, y: s.y };
      const bottom = s.y + estimateHeight(n);
      bottomByFactory.set(n.factory, Math.max(bottomByFactory.get(n.factory) ?? -Infinity, bottom));
      if (!xByFactory.has(n.factory)) xByFactory.set(n.factory, s.x);
    }
  });
  nodes.forEach((n) => {
    if (pos[n.id]) return;
    const x = xByFactory.has(n.factory) ? xByFactory.get(n.factory) : (colIndex.get(n.factory) ?? 0) * (NODE_W + COL_GAP);
    const prevBottom = bottomByFactory.get(n.factory);
    const y = prevBottom == null || prevBottom === -Infinity ? 0 : prevBottom + ROW_GAP;
    pos[n.id] = { x, y };
    xByFactory.set(n.factory, x);
    bottomByFactory.set(n.factory, y + estimateHeight(n));
  });
  return pos;
}

function findMatches(nodes, query) {
  const q = norm(query);
  if (!q) return [];
  const out = [];
  nodes.forEach((n) => {
    const meta = PROCESS_META[n.process];
    const nodeText = [n.factory, n.process, meta?.en, meta?.ja].map(norm).join(" ");
    const rowHits = n.rows.filter((r) =>
      [r.sebanggo, r.hinban, r.labelHinban, r.hinmei].some((v) => v && norm(v).includes(q))
    );
    if (rowHits.length) rowHits.forEach((r) => out.push({ nodeId: n.id, rowKey: r.key }));
    else if (nodeText.includes(q)) out.push({ nodeId: n.id, rowKey: null });
  });
  return out;
}

// Scroll a row into the middle of its table's own scroll area (not the page).
function findRowEl(container, nodeId, rowKey) {
  const nodeEl = container?.querySelector(`[data-space-node="${CSS.escape(nodeId)}"]`);
  return nodeEl ? [...nodeEl.querySelectorAll("[data-space-row]")].find((r) => r.getAttribute("data-space-row") === rowKey) : null;
}
function scrollRowIntoTable(rowEl) {
  const scroller = rowEl?.closest("[data-space-scroll]");
  if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return;
  const sr = scroller.getBoundingClientRect();
  const rr = rowEl.getBoundingClientRect();
  const vs = sr.width / scroller.offsetWidth || 1;
  const rowTop = (rr.top - sr.top) / vs + scroller.scrollTop;
  scroller.scrollTop = Math.max(0, rowTop - scroller.clientHeight / 2 + ROW_H / 2);
}

// ─── One table on the canvas ──────────────────────────────────────────────────
const SpaceNode = memo(function SpaceNode({
  node, x, y, z, color, dimmed, highlighted, matchedRows, activeRowKey, isJa, onMeasure, expanded, onToggleExpand,
}) {
  const ref = useRef(null);
  const L = (k) => TEXT[k][isJa ? 1 : 0];
  const meta = PROCESS_META[node.process] ?? { en: node.process, ja: node.process, accent: "#64748b" };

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
      className={`absolute left-0 top-0 rounded-[8px] border bg-[var(--surface)] shadow-sm cursor-grab active:cursor-grabbing select-none transition-[opacity,box-shadow] duration-200 ${
        highlighted ? "border-amber-500 ring-2 ring-amber-400/50" : "border-[var(--border)] hover:border-[var(--border-strong)]"
      }`}
      style={{ transform: `translate(${x}px, ${y}px)`, width: NODE_W, zIndex: z, opacity: dimmed ? 0.28 : 1 }}
    >
      {/* header */}
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-2 border-b border-[var(--border)]">
        <span className="h-2.5 w-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
        <span className="text-[11px] font-bold text-[var(--text-primary)]">{node.factory}</span>
        {node.process && (
          <>
            <span className="text-[var(--text-muted)] text-[11px]">/</span>
            <span className="text-[13px] font-bold" style={{ color: meta.accent }}>{isJa ? meta.ja : meta.en}</span>
            <span className="text-[10px] font-mono text-[var(--text-muted)]">{node.process}</span>
          </>
        )}
        {node.kind !== "empty" && (
          <span className="ml-auto text-[10px] font-mono text-[var(--text-muted)]">
            {node.rows.length} {L("parts")}
          </span>
        )}
        {node.rows.length > MAX_ROWS && (
          <button
            type="button"
            data-no-drag
            title={expanded ? L("collapse") : L("expand")}
            onClick={() => onToggleExpand(node.id)}
            className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{expanded ? "unfold_less" : "unfold_more"}</span>
          </button>
        )}
      </div>

      {node.kind === "empty" && (
        <div className="px-3 py-5 text-center text-xs text-[var(--text-muted)]">{L("noProduction")}</div>
      )}

      {node.kind === "table" && (
        <>
          <div className="grid grid-cols-3 gap-2 mx-3 my-2.5 p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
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
              { label: "背番号", width: 76, cell: (r) => r.sebanggo || "—", cls: () => "font-bold text-[var(--text-primary)]" },
              { label: "品番", cell: (r) => r.hinban || "—", title: (r) => r.hinban, cls: () => "text-[var(--text-muted)]" },
              { label: L("total"), width: 66, right: true, cell: (r) => fmt(r.total), cls: () => "text-[var(--text-primary)]" },
              { label: L("ng"), width: 46, right: true, cell: (r) => fmt(r.ng), cls: (r) => (r.ng > 0 ? "text-[var(--status-danger)] font-semibold" : "text-[var(--text-muted)]") },
              { label: L("rate"), width: 62, right: true, cell: (r) => `${rateOf(r.ng, r.total).toFixed(2)}%`, cls: (r) => (r.ng > 0 ? rateClass(rateOf(r.ng, r.total)) : "text-[var(--text-muted)]") },
            ]}
            rows={node.rows}
            sumCells={[
              { span: 2, value: L("sum") },
              { value: fmt(node.sum.total) },
              { value: fmt(node.sum.ng) },
              { value: `${rateOf(node.sum.ng, node.sum.total).toFixed(2)}%`, cls: rateClass(rateOf(node.sum.ng, node.sum.total)) },
            ]}
            expanded={expanded}
            matchedRows={matchedRows}
            activeRowKey={activeRowKey}
          />
        </>
      )}

      {node.kind === "psa" && (
        <>
          <div className="grid grid-cols-3 gap-2 mx-3 my-2.5 p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
            <Stat label={L("rolls")} value={fmt(node.sum.rolls)} />
            <Stat label={L("completed")} value={`${fmt(node.sum.completed)} / ${fmt(node.sum.rolls)}`} />
            <Stat label={L("meters")} value={`${fmt(node.sum.meters)} m`} />
          </div>
          <NodeTable
            columns={[
              { label: "品番", cell: (r) => r.hinban || "—", title: (r) => `${r.hinban}${r.hinmei ? ` ${r.hinmei}` : ""}`, cls: () => "font-bold text-[var(--text-primary)]" },
              { label: L("labelHinban"), width: 64, cell: (r) => r.labelHinban || "—", cls: () => "text-[var(--text-muted)]" },
              { label: L("rolls"), width: 50, right: true, cell: (r) => fmt(r.rolls), cls: () => "text-[var(--text-primary)]" },
              { label: L("completed"), width: 74, right: true, cell: (r) => fmt(r.completed), cls: () => "text-[var(--text-primary)]" },
              { label: "m", width: 64, right: true, cell: (r) => fmt(r.meters), cls: () => "text-[var(--text-primary)]" },
            ]}
            rows={node.rows}
            sumCells={[
              { span: 2, value: L("sum") },
              { value: fmt(node.sum.rolls) },
              { value: fmt(node.sum.completed) },
              { value: fmt(node.sum.meters) },
            ]}
            expanded={expanded}
            matchedRows={matchedRows}
            activeRowKey={activeRowKey}
          />
        </>
      )}
    </div>
  );
});

function NodeTable({ columns, rows, sumCells, expanded, matchedRows, activeRowKey }) {
  const colgroup = (
    <colgroup>
      {columns.map((c, i) => <col key={i} style={c.width ? { width: c.width } : undefined} />)}
    </colgroup>
  );
  const pad = (i) => `${i === 0 ? "pl-3" : ""} ${i === columns.length - 1 ? "pr-3" : "pr-1"}`;
  return (
    <div className="mb-2">
      <div
        data-space-scroll
        className="relative overflow-y-auto overscroll-contain"
        style={{ maxHeight: expanded ? undefined : HEADER_H + ROW_H * MAX_ROWS }}
      >
        <table className="w-full table-fixed text-[11px] font-mono">
          {colgroup}
          <thead className="sticky top-0 z-[1] bg-[var(--surface)]">
            <tr className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]" style={{ height: HEADER_H }}>
              {columns.map((c, i) => (
                <th key={i} className={`font-semibold ${c.right ? "text-right" : "text-left"} ${pad(i)}`}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.key}
                data-space-row={r.key}
                style={{ height: ROW_H }}
                className={rowClass(matchedRows?.has(r.key), activeRowKey === r.key)}
              >
                {columns.map((c, i) => (
                  <td
                    key={i}
                    title={c.title ? c.title(r) : undefined}
                    className={`truncate ${c.right ? "text-right" : "text-left"} ${pad(i)} ${c.cls ? c.cls(r) : ""}`}
                  >
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <table className="w-full table-fixed text-[11px] font-mono border-t border-[var(--border)]">
        {colgroup}
        <tbody>
          <tr className="font-bold text-[var(--text-primary)]" style={{ height: ROW_H + 2 }}>
            {sumCells.map((cell, i) => {
                const first = sumCells.slice(0, i).reduce((n, c) => n + (c.span ?? 1), 0);
                const last = first + (cell.span ?? 1) === columns.length;
                return (
                  <td
                    key={i}
                    colSpan={cell.span}
                    className={`truncate ${first === 0 ? "pl-3 text-left" : "text-right"} ${last ? "pr-3" : "pr-1"} ${cell.cls ?? ""}`}
                  >
                    {cell.value}
                  </td>
                );
              })}
          </tr>
        </tbody>
      </table>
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
export default function FactorySpaceView() {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const L = (k) => TEXT[k][isJa ? 1 : 0];

  // data
  const [range, setRange] = useState(() => ({ from: todayStr(), to: todayStr() }));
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
    fetchFactorySpaceSummary(range.from, range.to)
      .then((data) => { if (alive) setResult({ key: rangeKey, data, error: null }); })
      .catch((err) => { if (alive) setResult((prev) => ({ key: rangeKey, data: prev.data, error: err.message })); });
    return () => { alive = false; };
  }, [range.from, range.to, rangeKey]);

  const { nodes, factories } = useMemo(
    () => buildNodes(result.data, masterFactories),
    [result.data, masterFactories]
  );
  const factoryColor = useMemo(
    () => new Map(factories.map((f, i) => [f, FACTORY_COLORS[i % FACTORY_COLORS.length]])),
    [factories]
  );

  // layout
  const [saved, setSaved] = useState(() => readJson(LAYOUT_KEY, {}));
  const positions = useMemo(() => computeLayout(nodes, factories, saved), [nodes, factories, saved]);
  const positionsRef = useRef(positions);
  const nodesRef = useRef(nodes);
  const heightsRef = useRef({});
  const [heights, setHeights] = useState({});
  const onMeasure = useCallback((id, h) => {
    heightsRef.current[id] = h;
    setHeights((prev) => (prev[id] === h ? prev : { ...prev, [id]: h }));
  }, []);
  const [expandedIds, setExpandedIds] = useState(() => new Set(readJson(EXPANDED_KEY, [])));
  const toggleExpand = useCallback((id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeJson(EXPANDED_KEY, [...next]);
      return next;
    });
  }, []);
  const [zOrder, setZOrder] = useState({});
  const zCounter = useRef(1);

  // camera
  const containerRef = useRef(null);
  const [view, setView] = useState(() => readJson(VIEW_KEY, null) ?? { x: 40, y: 40, scale: 0.8 });
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    positionsRef.current = positions;
    nodesRef.current = nodes;
    viewRef.current = view;
  }, [positions, nodes, view]);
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
      maxX = Math.max(maxX, p.x + NODE_W);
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

  // wheel: pan, or zoom with Ctrl/⌘ (trackpad pinch sends ctrlKey)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      const scroller = e.target.closest?.("[data-space-scroll]");
      if (scroller && !(e.ctrlKey || e.metaKey) && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        const canDown = scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1;
        const canUp = scroller.scrollTop > 0;
        if ((e.deltaY > 0 && canDown) || (e.deltaY < 0 && canUp)) return; // native table scroll
      }
      e.preventDefault();
      clearTimeout(animTimer.current);
      setAnimating(false);
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const scale = clamp(v.scale * Math.exp(-e.deltaY * 0.01), MIN_SCALE, MAX_SCALE);
        const k = scale / v.scale;
        const next = { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
        viewRef.current = next;
        setView(next);
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        const next = { ...v, x: v.x - dx, y: v.y - dy };
        viewRef.current = next;
        setView(next);
      }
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

  // pointer: drag a table, or pan on empty space
  const drag = useRef(null);
  const [panning, setPanning] = useState(false);

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("[data-no-drag]")) return;
    const scroller = e.target.closest("[data-space-scroll]");
    if (scroller && e.target === scroller && e.nativeEvent.offsetX > scroller.clientWidth) return; // scrollbar
    const nodeEl = e.target.closest("[data-space-node]");
    const groupEl = e.target.closest("[data-space-group]");
    e.preventDefault();
    clearTimeout(animTimer.current);
    setAnimating(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (groupEl) {
      const factory = groupEl.getAttribute("data-space-group");
      const ids = nodesRef.current.filter((n) => n.factory === factory).map((n) => n.id);
      const starts = Object.fromEntries(ids.map((id) => [id, positionsRef.current[id]]));
      setSaved((prev) => ({ ...prev, ...positionsRef.current }));
      zCounter.current += 1;
      const z = zCounter.current;
      setZOrder((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, z])) }));
      drag.current = { type: "group", starts, sx: e.clientX, sy: e.clientY };
    } else if (nodeEl) {
      const id = nodeEl.getAttribute("data-space-node");
      const start = positionsRef.current[id];
      // freeze every current position so nothing else shifts while this one moves
      setSaved((prev) => ({ ...prev, ...positionsRef.current }));
      zCounter.current += 1;
      setZOrder((z) => ({ ...z, [id]: zCounter.current }));
      drag.current = { type: "node", id, sx: e.clientX, sy: e.clientY, ox: start.x, oy: start.y };
    } else {
      drag.current = { type: "pan", sx: e.clientX, sy: e.clientY, ox: viewRef.current.x, oy: viewRef.current.y };
      setPanning(true);
    }
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (d.type === "pan") {
      setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
    } else if (d.type === "group") {
      const s = viewRef.current.scale;
      setSaved((prev) => {
        const next = { ...prev };
        Object.entries(d.starts).forEach(([id, p]) => {
          next[id] = { x: Math.round(p.x + dx / s), y: Math.round(p.y + dy / s) };
        });
        return next;
      });
    } else {
      const s = viewRef.current.scale;
      setSaved((prev) => ({ ...prev, [d.id]: { x: Math.round(d.ox + dx / s), y: Math.round(d.oy + dy / s) } }));
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (d?.type === "node" || d?.type === "group") {
      setSaved((prev) => {
        writeJson(LAYOUT_KEY, prev);
        return prev;
      });
    }
  };

  const resetLayout = () => {
    if (!window.confirm(L("resetConfirm"))) return;
    writeJson(LAYOUT_KEY, {});
    setSaved({});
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
    scrollRowIntoTable(rowEl);
    if (nodeEl && rowEl) {
      const nr = nodeEl.getBoundingClientRect();
      const rr = rowEl.getBoundingClientRect();
      const visualScale = nr.width / NODE_W || 1;
      rowY = p.y + (rr.top - nr.top + rr.height / 2) / visualScale;
    }
    const scale = clamp(Math.max(viewRef.current.scale, FOCUS_SCALE), MIN_SCALE, MAX_SCALE);
    animateTo({
      scale,
      x: el.clientWidth / 2 - (p.x + NODE_W / 2) * scale,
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
      if (found.length > 1) {
        fitBounds([...new Set(found.map((m) => m.nodeId))], { maxScale: FOCUS_SCALE });
        // show each matching table's first matching row
        requestAnimationFrame(() => {
          const firstPerNode = new Map();
          found.forEach((m) => { if (m.rowKey && !firstPerNode.has(m.nodeId)) firstPerNode.set(m.nodeId, m.rowKey); });
          firstPerNode.forEach((rowKey, nodeId) => scrollRowIntoTable(findRowEl(containerRef.current, nodeId, rowKey)));
        });
      }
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
      if (e.key !== "/" || e.metaKey || e.ctrlKey) return;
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
  const groups = useMemo(() => factories.map((factory) => {
    const own = nodes.filter((n) => n.factory === factory);
    if (own.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    own.forEach((n) => {
      const p = positions[n.id];
      const h = heights[n.id] ?? estimateHeight(n);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + NODE_W);
      maxY = Math.max(maxY, p.y + h);
    });
    const summary = own
      .filter((n) => n.kind !== "empty")
      .map((n) => {
        const meta = PROCESS_META[n.process] ?? { en: n.process, ja: n.process };
        const value = n.kind === "psa" ? `${fmt(n.sum.meters)} m` : `${fmt(n.sum.total)}`;
        return { label: isJa ? meta.ja : meta.en, value, accent: meta.accent };
      });
    return {
      factory,
      ids: own.map((n) => n.id),
      x: minX - GROUP_PAD,
      y: minY - GROUP_HEAD - GROUP_PAD,
      w: maxX - minX + GROUP_PAD * 2,
      h: maxY - minY + GROUP_HEAD + GROUP_PAD * 2,
      summary,
    };
  }).filter(Boolean), [factories, nodes, positions, heights, isJa]);

  // export
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);
  const runExport = async (kind) => {
    setExportOpen(false);
    setExporting(kind);
    setExportError(null);
    try {
      if (kind === "csv") exportSpaceCsv(nodes, range);
      if (kind === "xlsx") await exportSpaceExcel(nodes, range, factories);
      if (kind === "pdf") await exportSpacePdf(nodes, range, factories, factoryColor);
    } catch (err) {
      console.error("Space view export failed:", err);
      setExportError(err.message || String(err));
    } finally {
      setExporting(null);
    }
  };
  const canExport = !loading && nodes.some((n) => n.kind !== "empty");

  // date presets
  const setPreset = (kind) => {
    const now = new Date();
    if (kind === "today") setRange({ from: todayStr(), to: todayStr() });
    if (kind === "last7") {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setRange({ from: dayStr(start), to: todayStr() });
    }
    if (kind === "month") setRange({ from: dayStr(new Date(now.getFullYear(), now.getMonth(), 1)), to: todayStr() });
  };
  const setFrom = (v) => v && setRange((r) => (v > r.to ? { from: v, to: v } : { ...r, from: v }));
  const setTo = (v) => v && setRange((r) => (v < r.from ? { from: v, to: v } : { ...r, to: v }));
  const presetActive = (kind) => {
    const t = todayStr();
    if (kind === "today") return range.from === t && range.to === t;
    if (kind === "last7") {
      const s = new Date();
      s.setDate(s.getDate() - 6);
      return range.from === dayStr(s) && range.to === t;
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
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          {L("from")}
          <input type="date" className={inputCls} value={range.from} max={todayStr()} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          {L("to")}
          <input type="date" className={inputCls} value={range.to} max={todayStr()} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-hover)] p-0.5 gap-0.5">
          {[["today", "today"], ["last7", "last7"], ["month", "thisMonth"]].map(([kind, label]) => (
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
            className={`${inputCls} w-72 pl-7 pr-24 font-sans`}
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
                <p className="px-2.5 pb-1 pt-1.5 text-[10px] text-[var(--text-muted)]">{L("exportNote")}</p>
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

        <button type="button" className={btnCls} onClick={() => setReloadTick((t) => t + 1)}>
          <span className={`material-symbols-outlined text-[var(--text-muted)] ${loading ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>refresh</span>
          {L("refresh")}
        </button>
      </div>

      {/* canvas */}
      <div
        ref={containerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`relative flex-1 min-h-[420px] overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] touch-none ${panning ? "cursor-grabbing" : "cursor-grab"}`}
        style={{
          backgroundImage: "radial-gradient(var(--border-strong, var(--border)) 1px, transparent 1px)",
          backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            transition: animating ? `transform ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1)` : "none",
            willChange: "transform",
          }}
        >
          {groups.map((g) => {
            const color = factoryColor.get(g.factory) ?? "#64748b";
            const groupDimmed = searchActive && matches.length > 0 && !g.ids.some((id) => matchInfo.has(id));
            return (
              <div
                key={`group-${g.factory}`}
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
                  title={isJa ? "ドラッグで工場ごと移動" : "Drag to move this whole factory"}
                  className="pointer-events-auto absolute left-0 top-0 flex cursor-grab select-none flex-col justify-center gap-1.5 px-7 active:cursor-grabbing"
                  style={{ height: GROUP_HEAD + GROUP_PAD - 8 }}
                >
                  <div className="flex items-center gap-3">
                    <span className="h-4 w-4 flex-shrink-0 rounded-full" style={{ background: color }} />
                    <span className="whitespace-nowrap text-[34px] font-bold leading-none tracking-tight" style={{ color }}>
                      {factoryTitle(g.factory)}
                    </span>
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
                expanded={expandedIds.has(n.id)}
                onToggleExpand={toggleExpand}
              />
            );
          })}
        </div>

        {/* factory jump list */}
        <div className="absolute left-3 top-3 flex max-w-[calc(100%-340px)] flex-wrap gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          {factories.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => fitBounds(nodes.filter((n) => n.factory === f).map((n) => n.id), { maxScale: FOCUS_SCALE })}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)]/90 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] shadow-2xs backdrop-blur hover:border-[var(--border-strong)]"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: factoryColor.get(f) }} />
              {f}
            </button>
          ))}
        </div>

        {/* status */}
        {exportError && (
          <div className="absolute left-1/2 top-12 -translate-x-1/2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold text-[var(--status-danger)] shadow-sm">
            {L("exportFailed")} ({exportError})
          </div>
        )}
        {(loading || result.error) && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold shadow-sm">
            {result.error && !loading
              ? <span className="text-[var(--status-danger)]">{L("loadError")} ({result.error})</span>
              : <span className="text-[var(--text-muted)]">{L("loading")}…</span>}
          </div>
        )}

        {/* camera controls */}
        <div className="absolute right-3 top-3 flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-sm" onPointerDown={(e) => e.stopPropagation()}>
          <IconBtn icon="remove" onClick={() => zoomBy(1 / 1.25)} />
          <span className="w-11 text-center text-[11px] font-mono text-[var(--text-muted)]">{Math.round(view.scale * 100)}%</span>
          <IconBtn icon="add" onClick={() => zoomBy(1.25)} />
          <span className="mx-0.5 h-5 w-px bg-[var(--border)]" />
          <button type="button" onClick={fitAll} className="h-7 rounded-[4px] px-2 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]">{L("fit")}</button>
          <button type="button" onClick={resetLayout} className="h-7 rounded-[4px] px-2 text-[11px] font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">{L("resetLayout")}</button>
        </div>

        <div className="pointer-events-none absolute bottom-3 left-3 text-[10px] text-[var(--text-muted)]">{L("hint")}</div>
      </div>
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
