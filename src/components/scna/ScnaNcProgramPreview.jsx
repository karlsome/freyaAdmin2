import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";

// Colours follow Xiao's pen palette (SP0-SP11). Pens above 11 are neutral grey.
const PEN_COLORS = {
  0: "#9ca3af",  // grey
  1: "#ef4444",  // red
  2: "#facc15",  // yellow
  3: "#4ade80",  // green
  4: "#22d3ee",  // cyan
  5: "#3b82f6",  // blue
  6: "#a855f7",  // purple
  7: "#ffffff",  // white
  8: "#d1d5db",  // light grey
  9: "#2f8f8f",  // teal
  10: "#7e22ce", // dark purple
  11: "#f97316", // orange
};
const OTHER_PEN_COLOR = "#9ca3af";
const PEN_NAMES = {
  0: "grey", 1: "red", 2: "yellow", 3: "green", 4: "cyan", 5: "blue",
  6: "purple", 7: "white", 8: "light grey", 9: "teal", 10: "dark purple", 11: "orange",
};
const PEN_UP_COLOR = "#6b7280";
const LABEL_COLOR = "#f0a868";
const PADDING_PX = 16;
const MEASURE_COLOR = "#facc15";
const SNAP_RADIUS_PX = 14;
const CLICK_SLOP_PX = 4;
const TABLE_COLOR = "#ef4444";
const TABLE_STORAGE_KEY = "scnaNcTableSize";
const RULER_L = 44; // left gutter (Y scale) and bottom gutter (X scale), in px
const RULER_B = 22;
const RULER_BG = "#111827";
const RULER_TEXT = "#d4b84a";
const DEFAULT_TABLE = { w: 2000, h: 1500 }; // Xiao's "workrect"

// The table size is a per-viewer convenience, so a missing or blocked storage just means defaults.
function loadTableSize() {
  try {
    const saved = JSON.parse(localStorage.getItem(TABLE_STORAGE_KEY));
    if (saved && saved.w > 0 && saved.h > 0) return { w: saved.w, h: saved.h };
  } catch {
    // ignore
  }
  return DEFAULT_TABLE;
}

const penColor = (pen) => PEN_COLORS[pen] || OTHER_PEN_COLOR;

// A stroke is one pen-up move followed by its pen-down points (same grouping the machine sees).
function buildStrokes(points) {
  const strokes = [];
  for (const p of points) {
    if (p.flag === 0 || strokes.length === 0) {
      strokes.push({ pen: p.layer, pts: [p] });
    } else {
      strokes[strokes.length - 1].pts.push(p);
    }
  }
  return strokes;
}

function boundsOf(points) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

// 1-2-5 step so ticks stay at least minPx apart whatever the zoom
function niceStep(minMm) {
  const pow = 10 ** Math.floor(Math.log10(minMm));
  for (const m of [1, 2, 5, 10]) if (pow * m >= minMm) return pow * m;
  return pow * 10;
}

const num = (v) => Math.round(v * 100) / 100;

// initial (optional): starting toggles, e.g. { numbers: false, arrows: false, penUp: false, table: false } for CAD drawings.
export default function ScnaNcProgramPreview({ points, height = "380px", initial }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 380 });
  const [view, setView] = useState(null); // { cx, cy, scale } scale = mm per pixel; null = fit
  const [showNumbers, setShowNumbers] = useState(initial?.numbers ?? true);
  const [showArrows, setShowArrows] = useState(initial?.arrows ?? true);
  const [showPenUp, setShowPenUp] = useState(initial?.penUp ?? true);
  const [measuring, setMeasuring] = useState(false);
  const [measurements, setMeasurements] = useState([]); // [{ a, b }] in mm, real (un-flipped) Y
  const [pendingStart, setPendingStart] = useState(null);
  const [hover, setHover] = useState(null); // snapped or raw point under the cursor, in mm
  const [showTable, setShowTable] = useState(initial?.table ?? true);
  const [table, setTable] = useState(loadTableSize); // workrect in mm, origin bottom-left like Xiao
  const [draft, setDraft] = useState(() => {
    const t = loadTableSize();
    return { w: String(t.w), h: String(t.h) };
  });

  const strokes = useMemo(() => buildStrokes(points || []), [points]);
  const bounds = useMemo(() => boundsOf(points || []), [points]);

  // The Y axis points up in Xiao, SVG's points down, so every Y is mirrored once here.
  const flipY = bounds.minY + bounds.maxY;
  const toY = (y) => flipY - y;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height: h } = entry.contentRect;
      if (width > RULER_L && h > RULER_B) setSize({ w: width - RULER_L, h: h - RULER_B });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fit frames the table as well as the job, so an out-of-bounds drawing is visible straight away.
  const fitBox = useMemo(() => {
    if (!showTable) return bounds;
    return {
      minX: Math.min(bounds.minX, 0),
      maxX: Math.max(bounds.maxX, table.w),
      minY: Math.min(bounds.minY, 0),
      maxY: Math.max(bounds.maxY, table.h),
    };
  }, [bounds, showTable, table]);

  const fit = useMemo(() => {
    const bw = Math.max(fitBox.maxX - fitBox.minX, 1);
    const bh = Math.max(fitBox.maxY - fitBox.minY, 1);
    return {
      cx: (fitBox.minX + fitBox.maxX) / 2,
      cy: toY((fitBox.minY + fitBox.maxY) / 2),
      scale: Math.max(bw / (size.w - PADDING_PX * 2), bh / (size.h - PADDING_PX * 2)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitBox, size]);

  const outOfBounds = useMemo(() => {
    let strokeCount = 0;
    for (const s of strokes) {
      if (s.pts.some((p) => p.x < 0 || p.y < 0 || p.x > table.w || p.y > table.h)) strokeCount += 1;
    }
    return strokeCount;
  }, [strokes, table]);

  // The field follows what the user types; the table only changes once the value is a valid size.
  function changeTable(key, raw) {
    setDraft((d) => ({ ...d, [key]: raw }));
    const value = Number(raw);
    if (raw === "" || !Number.isFinite(value) || value <= 0) return;
    const next = { ...table, [key]: value };
    setTable(next);
    try {
      localStorage.setItem(TABLE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  const current = view || fit;
  const vbW = size.w * current.scale;
  const vbH = size.h * current.scale;
  const viewBox = `${num(current.cx - vbW / 2)} ${num(current.cy - vbH / 2)} ${num(vbW)} ${num(vbH)}`;

  // Wheel needs a non-passive listener to stop the page scrolling while zooming.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      setView((prev) => {
        const base = prev || fit;
        const factor = e.deltaY < 0 ? 0.8 : 1.25;
        const scale = Math.min(Math.max(base.scale * factor, fit.scale / 200), fit.scale * 4);
        // keep the point under the cursor fixed
        const mmX = base.cx + (px - size.w / 2) * base.scale;
        const mmY = base.cy + (py - size.h / 2) * base.scale;
        return { scale, cx: mmX - (px - size.w / 2) * scale, cy: mmY - (py - size.h / 2) * scale };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [fit, size]);

  // Stroke ends win over mid-line vertices, so "end to end" gaps are easy to pick.
  const snapTargets = useMemo(() => {
    const ends = [];
    const mids = [];
    for (const s of strokes) {
      s.pts.forEach((p, i) => (i === 0 || i === s.pts.length - 1 ? ends : mids).push(p));
    }
    return { ends, mids };
  }, [strokes]);

  // pointer position -> mm (real Y), snapped to the nearest vertex within a few pixels
  function pointerToMm(e) {
    const rect = svgRef.current.getBoundingClientRect();
    const base = view || fit;
    const x = base.cx + (e.clientX - rect.left - size.w / 2) * base.scale;
    const y = flipY - (base.cy + (e.clientY - rect.top - size.h / 2) * base.scale);
    const radius = SNAP_RADIUS_PX * base.scale;
    let best = null;
    let bestD = radius;
    const consider = (list, bonus) => {
      for (const p of list) {
        const d = Math.hypot(p.x - x, p.y - y) * bonus;
        if (d < bestD) { bestD = d; best = p; }
      }
    };
    consider(snapTargets.ends, 0.6);
    consider(snapTargets.mids, 1);
    return best ? { x: best.x, y: best.y, snapped: true } : { x, y, snapped: false };
  }

  function onPointerDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, view: view || fit, moved: false };
  }
  function onPointerMove(e) {
    const drag = dragRef.current;
    if (measuring && !drag) setHover(pointerToMm(e));
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > CLICK_SLOP_PX) drag.moved = true;
    if (!drag.moved) return;
    setView({
      scale: drag.view.scale,
      cx: drag.view.cx - (e.clientX - drag.x) * drag.view.scale,
      cy: drag.view.cy - (e.clientY - drag.y) * drag.view.scale,
    });
  }
  function onPointerUp(e) {
    const drag = dragRef.current;
    dragRef.current = null;
    // a press without movement is a click: in measure mode it picks a point instead of panning
    if (measuring && drag && !drag.moved && e.type === "pointerup") {
      const point = pointerToMm(e);
      if (!pendingStart) {
        setPendingStart(point);
      } else {
        setMeasurements((list) => [...list, { a: pendingStart, b: point }]);
        setPendingStart(null);
      }
    }
  }

  function toggleMeasure(on) {
    setMeasuring(on);
    setPendingStart(null);
    setHover(null);
  }

  const penPaths = useMemo(() => {
    const byPen = new Map();
    for (const s of strokes) {
      const d = s.pts.map((p, i) => `${i === 0 ? "M" : "L"}${num(p.x)} ${num(toY(p.y))}`).join("");
      byPen.set(s.pen, (byPen.get(s.pen) || "") + d);
    }
    return [...byPen.entries()].sort((a, b) => a[0] - b[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes, flipY]);

  const penUpPath = useMemo(() => {
    let d = "";
    for (let i = 1; i < strokes.length; i += 1) {
      const from = strokes[i - 1].pts[strokes[i - 1].pts.length - 1];
      const to = strokes[i].pts[0];
      d += `M${num(from.x)} ${num(toY(from.y))}L${num(to.x)} ${num(toY(to.y))}`;
    }
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes, flipY]);

  const penStats = useMemo(() => {
    const stats = new Map();
    for (const s of strokes) stats.set(s.pen, (stats.get(s.pen) || 0) + 1);
    return [...stats.entries()].sort((a, b) => a[0] - b[0]);
  }, [strokes]);

  if (!points?.length) return null;

  const px = current.scale; // mm per screen pixel
  const arrowSize = px * 9;
  // Text is drawn in a separate layer in screen pixels: SVG text sized in mm becomes a tiny
  // font size when zoomed in, which browsers render with overlapping glyphs.
  const toScreen = (x, yFlipped) => [
    (x - (current.cx - vbW / 2)) / px,
    (yFlipped - (current.cy - vbH / 2)) / px,
  ];
  const textStyle = { userSelect: "none", paintOrder: "stroke", stroke: "#0b0f14", strokeWidth: 3, strokeLinejoin: "round" };
  const lineWidth = px * 1.4;

  const arrows = showArrows
    ? strokes.map((s, i) => {
        const a = s.pts[0];
        const b = s.pts[1] || s.pts[0];
        const ax = a.x;
        const ay = toY(a.y);
        const angle = Math.atan2(toY(b.y) - ay, b.x - ax);
        const tip = [ax + Math.cos(angle) * arrowSize, ay + Math.sin(angle) * arrowSize];
        const l = [ax + Math.cos(angle + 2.5) * arrowSize * 0.6, ay + Math.sin(angle + 2.5) * arrowSize * 0.6];
        const r = [ax + Math.cos(angle - 2.5) * arrowSize * 0.6, ay + Math.sin(angle - 2.5) * arrowSize * 0.6];
        return (
          <polygon
            key={i}
            points={`${tip[0]},${tip[1]} ${l[0]},${l[1]} ${r[0]},${r[1]}`}
            fill="#facc15"
          />
        );
      })
    : null;

  const numberLabels = showNumbers
    ? strokes.map((st, i) => {
        const mid = st.pts[Math.floor(st.pts.length / 2)];
        const [sx, sy] = toScreen(mid.x, toY(mid.y));
        if (sx < 0 || sy < 0 || sx > size.w || sy > size.h) return null;
        return (
          <text key={i} x={sx + 3} y={sy - 3} fontSize={11} fill={LABEL_COLOR} style={textStyle}>
            {i + 1}
          </text>
        );
      })
    : null;

  function renderMeasurementShape({ a, b }, key, live = false) {
    return (
      <g key={key} opacity={live ? 0.8 : 1} style={{ pointerEvents: "none" }}>
        <line x1={a.x} y1={toY(a.y)} x2={b.x} y2={toY(b.y)} stroke={MEASURE_COLOR} strokeWidth={px * 1.5} strokeDasharray={live ? `${px * 5} ${px * 3}` : undefined} />
        <circle cx={a.x} cy={toY(a.y)} r={px * 3.5} fill={MEASURE_COLOR} />
        <circle cx={b.x} cy={toY(b.y)} r={px * 3.5} fill={MEASURE_COLOR} />
      </g>
    );
  }

  // Same precision as Xiao's status bar (3 decimals). Signs are B minus A.
  function renderMeasurementLabel({ a, b }, key) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const [sx, sy] = toScreen((a.x + b.x) / 2, (toY(a.y) + toY(b.y)) / 2);
    return (
      <g key={key}>
        <text x={sx + 12} y={sy - 8} fontSize={14} fontWeight="600" fill={MEASURE_COLOR} style={textStyle}>
          {Math.hypot(dx, dy).toFixed(3)} mm
        </text>
        <text x={sx + 12} y={sy + 8} fontSize={11} fill={MEASURE_COLOR} style={textStyle}>
          {`ΔX ${dx.toFixed(3)}   ΔY ${dy.toFixed(3)}`}
        </text>
      </g>
    );
  }

  // Rulers sit in their own gutters (left = Y, bottom = X) and read in mm like Xiao's.
  const step = niceStep(px * 60);
  const rulerTicks = [];
  const x0 = current.cx - vbW / 2;
  for (let x = Math.ceil(x0 / step) * step; x <= x0 + vbW; x += step) {
    const sx = RULER_L + (x - x0) / px;
    rulerTicks.push(
      <g key={`x${x}`}>
        <line x1={sx} y1={size.h} x2={sx} y2={size.h + 5} stroke={RULER_TEXT} />
        <text x={sx + 3} y={size.h + 16} fontSize={11} fill={RULER_TEXT}>{num(x)}</text>
      </g>
    );
  }
  const yTop = flipY - (current.cy - vbH / 2); // real Y at the top edge
  for (let y = Math.floor(yTop / step) * step; y >= yTop - vbH; y -= step) {
    const sy = (yTop - y) / px;
    if (sy < 0 || sy > size.h) continue;
    rulerTicks.push(
      <g key={`y${y}`}>
        <line x1={RULER_L - 5} y1={sy} x2={RULER_L} y2={sy} stroke={RULER_TEXT} />
        <text x={RULER_L - 7} y={sy - 3} fontSize={11} fill={RULER_TEXT} textAnchor="end">{num(y)}</text>
      </g>
    );
  }
  const rulers = (
    <svg
      width={size.w + RULER_L}
      height={size.h + RULER_B}
      style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}
    >
      <rect x={0} y={0} width={RULER_L} height={size.h + RULER_B} fill={RULER_BG} />
      <rect x={0} y={size.h} width={size.w + RULER_L} height={RULER_B} fill={RULER_BG} />
      <clipPath id="scna-ruler-clip-x"><rect x={RULER_L} y={size.h} width={size.w} height={RULER_B} /></clipPath>
      <clipPath id="scna-ruler-clip-y"><rect x={0} y={0} width={RULER_L} height={size.h} /></clipPath>
      <g clipPath="url(#scna-ruler-clip-x)">{rulerTicks.filter((t) => String(t.key).startsWith("x"))}</g>
      <g clipPath="url(#scna-ruler-clip-y)">{rulerTicks.filter((t) => String(t.key).startsWith("y"))}</g>
    </svg>
  );

  const toggle = (checked, onChange, label) => (
    <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[6px] bg-[var(--surface-muted,transparent)] text-[11px] text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">{isJa ? "線の色 = ペン（SP）" : "Line colour = pen (SP)"}</span>
        {penStats.map(([pen, count]) => (
          <span key={pen} className="flex items-center gap-1">
            <span className="inline-block h-2 w-5 rounded-sm" style={{ background: penColor(pen) }} />
            SP{pen} {PEN_COLORS[pen] ? `(${PEN_NAMES[pen]})` : ""} · {count} {isJa ? "本" : count === 1 ? "stroke" : "strokes"}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block w-5 border-t border-dashed" style={{ borderColor: PEN_UP_COLOR }} />
          {isJa ? "移動（切らない）" : "pen-up move"}
        </span>
        <span>{num(bounds.maxX - bounds.minX)} × {num(bounds.maxY - bounds.minY)} mm</span>
        {showTable && (
          <span className="flex items-center gap-1">
            <span className="inline-block w-5 border-t border-dashed" style={{ borderColor: TABLE_COLOR }} />
            {isJa ? "テーブル" : "Table"} {table.w} × {table.h} mm
          </span>
        )}
      </div>

      {showTable && outOfBounds > 0 && (
        <p className="rounded-[6px] border border-[var(--status-danger)] px-2 py-1 text-[11px] font-semibold text-[var(--status-danger)]">
          {isJa
            ? `⚠ ${outOfBounds} 本の線がテーブル範囲外です（ジョブ ${num(bounds.minX)}…${num(bounds.maxX)} × ${num(bounds.minY)}…${num(bounds.maxY)} mm）`
            : `⚠ ${outOfBounds} stroke${outOfBounds === 1 ? " is" : "s are"} outside the table (job spans X ${num(bounds.minX)}…${num(bounds.maxX)}, Y ${num(bounds.minY)}…${num(bounds.maxY)} mm)`}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {toggle(showNumbers, setShowNumbers, isJa ? "カット順の番号" : "Cut order numbers")}
        {toggle(showArrows, setShowArrows, isJa ? "開始位置の矢印" : "Start arrows")}
        {toggle(showPenUp, setShowPenUp, isJa ? "移動線" : "Pen-up moves")}
        {toggle(showTable, setShowTable, isJa ? "テーブル枠" : "Table")}
        <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
          {isJa ? "テーブル" : "Table"} X
          <input
            type="number"
            min="1"
            value={draft.w}
            onChange={(e) => changeTable("w", e.target.value)}
            onBlur={() => setDraft((d) => ({ ...d, w: String(table.w) }))}
            className="w-16 rounded-[4px] border border-[var(--border)] bg-transparent px-1 py-0.5 text-[var(--text-primary)]"
          />
          Y
          <input
            type="number"
            min="1"
            value={draft.h}
            onChange={(e) => changeTable("h", e.target.value)}
            onBlur={() => setDraft((d) => ({ ...d, h: String(table.h) }))}
            className="w-16 rounded-[4px] border border-[var(--border)] bg-transparent px-1 py-0.5 text-[var(--text-primary)]"
          />
          mm
        </span>
        <button type="button" onClick={() => setView(null)} className="text-[11px] font-semibold text-[var(--freya-blue)]">
          {isJa ? "全体表示" : "Reset view"}
        </button>
        <span className="mx-1 h-4 w-px bg-[var(--border)]" />
        <button
          type="button"
          onClick={() => toggleMeasure(!measuring)}
          className={`rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
            measuring ? "border-[#facc15] bg-[#facc15] text-black" : "border-[var(--border)] text-[var(--text-primary)]"
          }`}
        >
          {isJa ? "📏 計測" : "📏 Measure"}
        </button>
        {measurements.length > 0 && (
          <button
            type="button"
            onClick={() => { setMeasurements([]); setPendingStart(null); }}
            className="text-[11px] font-semibold text-[var(--status-danger)]"
          >
            {isJa ? "計測を消去" : "Clear measurements"} ({measurements.length})
          </button>
        )}
        {measuring && (
          <span className="text-[11px] text-[var(--text-muted)]">
            {pendingStart
              ? (isJa ? "2点目をクリック" : "Click the second point")
              : (isJa ? "1点目をクリック（端点にスナップします）" : "Click the first point (snaps to line ends)")}
          </span>
        )}
      </div>

      <div ref={wrapRef} className="relative min-h-0 overflow-hidden rounded-[8px] border border-[var(--border)]" style={{ position: "relative", overflow: "hidden", background: "#0b0f14", height, flex: height === "100%" ? "1 1 0%" : "none" }}>
        <svg
          ref={svgRef}
          width={size.w}
          height={size.h}
          viewBox={viewBox}
          style={{ position: "absolute", left: RULER_L, top: 0, touchAction: "none", cursor: measuring ? "crosshair" : "grab" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setHover(null)}
        >
          {showTable && (
            <rect
              x={0}
              y={toY(table.h)}
              width={table.w}
              height={table.h}
              fill="none"
              stroke={TABLE_COLOR}
              strokeWidth={px * 1.2}
              strokeDasharray={`${px * 8} ${px * 5}`}
            />
          )}
          {showPenUp && (
            <path d={penUpPath} fill="none" stroke={PEN_UP_COLOR} strokeWidth={lineWidth * 0.7} strokeDasharray={`${px * 4} ${px * 4}`} />
          )}
          {penPaths.map(([pen, d]) => (
            <path key={pen} d={d} fill="none" stroke={penColor(pen)} strokeWidth={lineWidth} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {arrows}
          {measurements.map((m, i) => renderMeasurementShape(m, i))}
          {measuring && pendingStart && hover && renderMeasurementShape({ a: pendingStart, b: hover }, "live", true)}
          {measuring && hover && (
            <circle cx={hover.x} cy={toY(hover.y)} r={px * (hover.snapped ? 6 : 3)} fill="none" stroke={MEASURE_COLOR} strokeWidth={px * 1.5} />
          )}
        </svg>
        <svg
          width={size.w}
          height={size.h}
          viewBox={`0 0 ${size.w} ${size.h}`}
          style={{ position: "absolute", left: RULER_L, top: 0, pointerEvents: "none" }}
        >
          {showTable && (() => {
            const [ox, oy] = toScreen(0, toY(0));
            const [tx, ty] = toScreen(0, toY(table.h));
            return (
              <g>
                <text x={ox + 4} y={oy - 4} fontSize={11} fill={TABLE_COLOR} style={textStyle}>0, 0</text>
                <text x={tx + 4} y={ty + 13} fontSize={11} fill={TABLE_COLOR} style={textStyle}>{table.w} × {table.h} mm</text>
              </g>
            );
          })()}
          {numberLabels}
          {measurements.map((m, i) => renderMeasurementLabel(m, i))}
          {measuring && pendingStart && hover && renderMeasurementLabel({ a: pendingStart, b: hover }, "live")}
        </svg>
        {rulers}
      </div>
      <p className="text-[11px] text-[var(--text-muted)]">
        {isJa ? "ホイールで拡大縮小・ドラッグで移動" : "Scroll to zoom, drag to pan"}
      </p>
    </div>
  );
}
