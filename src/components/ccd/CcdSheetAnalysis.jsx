import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// Sheet analysis of one CCD record - the same picture and numbers as the miniPC's sheet window / PDF
// (ioT/ccd_mark/sheet_pdf.py analyse + render_page, ported). Input: record.sheet = the app's sheet view
//   { marks: [{id, x, y}] (PCE mm), diff: {id: [dx, dy]} (real hole - PCE), stats: {d_pce, pairs, scale_pct, x_pct, y_pct},
//     outline: {lines: [{pts: [[x, y]...]}]}, theta_known }

const C = { red: "#db2e33", blue: "#1a73e6", green: "#1a9e52", purple: "#944ddb", black: "#111", grey: "#737a85", orange: "#d98000" };
const sgn = (v, n = 2) => (v == null || isNaN(v) ? "-" : `${v >= 0 ? "+" : "-"}${Math.abs(v).toFixed(n)}`);
const devColor = (mm) => (mm > 2 ? C.red : mm >= 1.5 ? C.orange : C.green);

function analyse(v) {
  const st = v.stats || {};
  const dq = st.d_pce || {};
  const marks = v.marks || [];
  const mk = marks.filter((m) => dq[m.id]);
  const a = { marks, dq, diff: v.diff || {}, st, per: {}, model: null, before: null };
  if (!mk.length) return a;
  const n = mk.length;
  const pcx = mk.reduce((s, m) => s + m.x, 0) / n, pcy = mk.reduce((s, m) => s + m.y, 0) / n;
  const acts = Object.fromEntries(mk.map((m) => [m.id, [m.x + dq[m.id][0], m.y + dq[m.id][1]]]));
  const av = Object.values(acts);
  const mcx = av.reduce((s, p) => s + p[0], 0) / n, mcy = av.reduce((s, p) => s + p[1], 0) / n;
  if (st.x_pct != null && st.y_pct != null) {
    const fx = 1 + st.x_pct / 100, fy = 1 + st.y_pct / 100;
    a.model = (x, y) => [mcx + (x - pcx) * fx, mcy + (y - pcy) * fy];
  }
  // "before": PCE at true size, mark 1 pinned on hole 1, turned so mark 1 -> 2 points at hole 2
  const mks = [...mk].sort((p, q) => Number(p.id) - Number(q.id));
  const pin = mks.find((m) => m.id === "1") || mks[0];
  const aim = mks.find((m) => m.id === "2" && m !== pin) || mks.find((m) => m !== pin);
  const [bx, by] = acts[pin.id];
  let phi = 0;
  if (aim) {
    phi = Math.atan2(acts[aim.id][1] - by, acts[aim.id][0] - bx) - Math.atan2(aim.y - pin.y, aim.x - pin.x);
  }
  const c = Math.cos(phi), s = Math.sin(phi);
  a.before = (x, y) => [bx + c * (x - pin.x) - s * (y - pin.y), by + s * (x - pin.x) + c * (y - pin.y)];
  a.adjust = { pin: pin.id, turn: (-phi * 180) / Math.PI, shift: Math.hypot(...dq[pin.id]) };
  for (const m of mk) {
    const act = acts[m.id];
    const est = a.model ? a.model(m.x, m.y) : null;
    a.per[m.id] = { act, est, res: est ? Math.hypot(act[0] - est[0], act[1] - est[1]) : null };
  }
  if (n >= 2) {
    const xs = mk.map((m) => m.x), ys = mk.map((m) => m.y);
    const sx = Math.max(...xs) - Math.min(...xs), sy = Math.max(...ys) - Math.min(...ys);
    const one = (pct, ln) => (pct == null || ln < 1 ? null : { pce: ln, est: ln * (1 + pct / 100), diff: (ln * pct) / 100, pct });
    a.dx = one(st.x_pct, sx);
    a.dy = one(st.y_pct, sy);
    const rms = (pts) => {
      const cx = pts.reduce((t, p) => t + p[0], 0) / pts.length, cy = pts.reduce((t, p) => t + p[1], 0) / pts.length;
      return Math.sqrt(pts.reduce((t, p) => t + (p[0] - cx) ** 2 + (p[1] - cy) ** 2, 0) / pts.length);
    };
    a.radPce = rms(mk.map((m) => [m.x, m.y]));
    a.radAct = rms(av);
  }
  const rs = Object.entries(a.per).filter(([, p]) => p.res != null);
  if (rs.length) {
    const vals = rs.map(([, p]) => p.res);
    const w = rs.reduce((b, r) => (r[1].res > b[1].res ? r : b));
    a.rsum = { avg: vals.reduce((t, x) => t + x, 0) / vals.length, rms: Math.sqrt(vals.reduce((t, x) => t + x * x, 0) / vals.length), max: w[1].res, worst: w[0] };
  }
  return a;
}

// display only: turn around CCD hole 1 so holes 1 and 2 are level
function levelXf(a) {
  const p1 = a.per["1"], p2 = a.per["2"];
  if (!p1 || !p2) return (x, y) => [x, y];
  const [ax, ay] = p1.act;
  let ang = -Math.atan2(p2.act[1] - ay, p2.act[0] - ax);
  if (ang > Math.PI / 2) ang -= Math.PI;
  else if (ang < -Math.PI / 2) ang += Math.PI;
  const c = Math.cos(ang), s = Math.sin(ang);
  return (x, y) => [ax + c * (x - ax) - s * (y - ay), ay + s * (x - ax) + c * (y - ay)];
}

function summaryText(a, ja) {
  const { dx, dy } = a;
  const s = a.st.scale_pct;
  if (ja) {
    let t = "";
    if (dx && dy) t += `材料は横方向に ${Math.abs(dx.pct).toFixed(2)}% ${dx.pct >= 0 ? "伸び" : "縮み"}、縦方向に ${Math.abs(dy.pct).toFixed(2)}% ${dy.pct >= 0 ? "伸びました" : "縮みました"}。`;
    if (s != null) t += `全体の放射方向の${s >= 0 ? "伸び" : "縮み"}は ${Math.abs(s).toFixed(2)}% です。`;
    return t;
  }
  const p = [];
  if (dx && dy) p.push(`The material has ${dx.pct >= 0 ? "expanded" : "contracted"} horizontally by ${Math.abs(dx.pct).toFixed(2)}% and ${dy.pct >= 0 ? "expanded" : "contracted"} vertically by ${Math.abs(dy.pct).toFixed(2)}%.`);
  if (s != null) p.push(`The overall radial ${s >= 0 ? "expansion" : "contraction"} is ${Math.abs(s).toFixed(2)}%.`);
  return p.join(" ");
}

function H({ children }) {
  return <div className="mb-1.5 mt-4 border-b border-[var(--border)] pb-1 text-sm font-bold first:mt-0">{children}</div>;
}

const LAYERS = [
  { key: "before", color: C.red, dash: null, en: "PCE before (mark 1 on hole 1, turned to hole 2)", ja: "PCE 調整前 (マーク1 = 穴1、穴2 の方向)" },
  { key: "cut", color: C.blue, dash: "2.6 1.6", en: "Actual cut (program placement)", ja: "実際の切断 (プログラムの配置)" },
  { key: "est", color: C.green, dash: "2.2 1.4", en: "Estimated material shape (stretch)", ja: "推定した材料の形 (伸び)" },
  { key: "dev", color: C.black, dash: null, en: "Measured deviation (cut -> CCD hole)", ja: "測定したずれ (切断 → CCD の穴)" },
  { key: "resid", color: C.purple, dash: "2 1.5", en: "Residual error (estimated -> actual)", ja: "残差 (推定 → 実際)" },
  { key: "labels", color: C.grey, dash: null, en: "Mark labels", ja: "マークのラベル" },
];

// draws outlines + marks; P = display transform (PCE mm -> svg units, y up -> down), r = marker radius, w = line width
function Layers({ a, lines, P, r, w, show, marksOn = true }) {
  const bf = a.before || ((x, y) => [x, y]);
  const path = (f) => lines.map((l) => "M" + l.map((p) => P(...f(...p)).map((q) => q.toFixed(3)).join(" ")).join("L")).join("");
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      {show.before && <path d={path(bf)} stroke={C.red} strokeWidth={w} />}
      {show.cut && <path d={path((x, y) => [x, y])} stroke={C.blue} strokeWidth={w} strokeDasharray={`${w * 5} ${w * 3}`} />}
      {show.est && a.model && <path d={path(a.model)} stroke={C.green} strokeWidth={w} strokeDasharray={`${w * 4} ${w * 2.6}`} />}
      {marksOn && a.marks.map((m) => {
        const p = a.per[m.id];
        const [ox, oy] = P(m.x, m.y);
        const [rx, ry] = P(...bf(m.x, m.y));
        const ex = p?.est ? P(...p.est) : null;
        const ac = p ? P(...p.act) : null;
        return (
          <g key={m.id}>
            {show.before && <circle cx={rx} cy={ry} r={r} stroke={C.red} strokeWidth={r * 0.25} />}
            {show.cut && <circle cx={ox} cy={oy} r={r * 0.75} stroke={C.blue} strokeWidth={r * 0.25} />}
            {show.est && ex && <circle cx={ex[0]} cy={ex[1]} r={r * 0.6} stroke={C.green} strokeWidth={r * 0.2} />}
            {show.dev && ac && <line x1={ox} y1={oy} x2={ac[0]} y2={ac[1]} stroke={C.black} strokeWidth={r * 0.18} />}
            {ac && <circle cx={ac[0]} cy={ac[1]} r={r * 0.45} fill={C.blue} stroke="none" />}
            {show.resid && ex && ac && <line x1={ex[0]} y1={ex[1]} x2={ac[0]} y2={ac[1]} stroke={C.purple} strokeWidth={r * 0.2} strokeDasharray={`${r * 0.6} ${r * 0.4}`} />}
          </g>
        );
      })}
    </g>
  );
}

// marks drawn in screen pixels (u = svg units per pixel), like the miniPC zoom view: rings at the PCE spots,
// filled blue dot = hole the CCD found, black line = measured deviation, purple dashed = residual.
// detail (zoomed in): an info panel next to each mark.
function ScreenMarks({ a, P, u, show, ja, detail }) {
  const bf = a.before || ((x, y) => [x, y]);
  const pos = a.marks.map((m) => P(...(a.per[m.id] ? a.per[m.id].act : [m.x, m.y])));
  const cut = a.marks.map((m) => P(m.x, m.y));
  const cx = cut.reduce((t, q) => t + q[0], 0) / (cut.length || 1), cy = cut.reduce((t, q) => t + q[1], 0) / (cut.length || 1);
  const r = 8 * u, fs = 13 * u;
  const halo = { stroke: "#fff", strokeWidth: 13 * 0.22, paintOrder: "stroke", strokeLinejoin: "round" };
  // text at its pixel size in a group scaled by u: tiny font sizes in svg units render garbled when zoomed in
  const T = ({ x, y, size, children, ...rest }) => (
    <g transform={`translate(${x} ${y}) scale(${u})`}>
      <text x={0} y={0} fontSize={size / u} {...halo} strokeWidth={(size / u) * 0.22} {...rest}>{children}</text>
    </g>
  );
  return (
    <g style={{ fontFamily: "system-ui, sans-serif" }}>
      {a.marks.map((m, i) => {
        const p = a.per[m.id], raw = a.diff[m.id];
        const [tx, ty] = pos[i], [mx, my] = cut[i];
        const bp = P(...bf(m.x, m.y)), ep = p && p.est ? P(...p.est) : null;
        // label / panel away from the nearest mark (or from the centre); zoomed in: to the right
        let ux, uy;
        const near = pos.reduce((b, q, n) => (n !== i && Math.hypot(q[0] - tx, q[1] - ty) < b.d ? { d: Math.hypot(q[0] - tx, q[1] - ty), q } : b), { d: Infinity, q: null });
        if (detail) { ux = 1; uy = 0; } else if (near.q && near.d > 1e-6 && near.d < 250 * u) { ux = tx - near.q[0]; uy = ty - near.q[1]; } else { ux = tx - cx; uy = ty - cy; }
        const un = Math.hypot(ux, uy) || 1; ux /= un; uy /= un;
        const off = r * 1.6 + fs * 0.3, lx = tx + ux * off, ly = ty + uy * off;
        const anchor = ux > 0.35 ? "start" : ux < -0.35 ? "end" : "middle";
        const rows = detail && raw ? [
          [ja ? `マーク ${m.id}` : `Mark ${m.id}`, fs, 700, C.black],
          [ja ? `測定したずれ: ${Math.hypot(...raw).toFixed(2)} mm` : `Measured deviation: ${Math.hypot(...raw).toFixed(2)} mm`, fs * 0.85, 500, C.black],
          [ja ? `X のずれ: ${sgn(raw[0])} mm` : `X deviation: ${sgn(raw[0])} mm`, fs * 0.85, 500, C.black],
          [ja ? `Y のずれ: ${sgn(raw[1])} mm` : `Y deviation: ${sgn(raw[1])} mm`, fs * 0.85, 500, C.black],
          ...(p && p.res != null ? [[ja ? `残差: ${p.res.toFixed(2)} mm` : `Residual error: ${p.res.toFixed(2)} mm`, fs * 0.85, 600, C.purple]] : []),
        ] : null;
        const by = uy > 0.35 ? fs * 0.9 : uy < -0.35 ? -fs * 0.9 : fs * 0.1;   // svg y grows downwards
        return (
          <g key={m.id}>
            {show.before && <circle cx={bp[0]} cy={bp[1]} r={r} fill="none" stroke={C.red} strokeWidth={2 * u} />}
            {show.cut && <circle cx={mx} cy={my} r={r * 0.75} fill="none" stroke={C.blue} strokeWidth={2 * u} />}
            {p && show.est && ep && <circle cx={ep[0]} cy={ep[1]} r={5 * u} fill="none" stroke={C.green} strokeWidth={1.5 * u} />}
            {p && show.dev && <line x1={mx} y1={my} x2={tx} y2={ty} stroke={C.black} strokeWidth={1.5 * u} />}
            {p && <circle cx={tx} cy={ty} r={4 * u} fill={C.blue} />}
            {p && show.resid && ep && <line x1={ep[0]} y1={ep[1]} x2={tx} y2={ty} stroke={C.purple} strokeWidth={2 * u} strokeDasharray={`${5 * u} ${3 * u}`} strokeLinecap="round" />}
            {show.labels && (rows
              ? rows.map(([t, size, wt, fill], k) => (
                <T key={k} x={lx} y={ly - (rows.length - 1) * fs * 0.55 + k * fs * 1.15 + fs * 0.35} size={size} fontWeight={wt} fill={fill} textAnchor={anchor}>{t}</T>))
              : (
                <>
                  <T x={lx} y={ly + by} size={fs} fontWeight="700" fill={C.black} textAnchor={anchor}>
                    {raw ? `${m.id} · ${Math.hypot(...raw).toFixed(2)} mm` : `${m.id} · -`}
                  </T>
                  {raw && <T x={lx} y={ly + by + fs * 1.05} size={fs * 0.8} fontWeight="500" fill={C.black} textAnchor={anchor}>{`ΔX ${sgn(raw[0])}  ΔY ${sgn(raw[1])}`}</T>}
                </>
              ))}
          </g>
        );
      })}
    </g>
  );
}

// main picture: true size, fitted; wheel = zoom at the cursor, drag = move, click a mark / a close-up = zoom to it,
// double click = fit
function MainPicture({ a, lines, V, show, ja, focus, onFocus }) {
  const box = useMemo(() => {
    const bf = a.before || ((x, y) => [x, y]);
    let pts = [...lines.flat(), ...a.marks.map((m) => [m.x, m.y])];
    pts = [...pts, ...pts.map((p) => bf(...p))].map((p) => V(...p));
    if (!pts.length) return null;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => -p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0, 50) * 0.06;
    return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
  }, [a, lines, V]);
  const [vb, setVb] = useState(box);       // the parent re-mounts this per sheet (key), so box never changes here
  const [px, setPx] = useState([600, 600]);     // drawn size of the svg (width, height)
  const ref = useRef(null);
  const drag = useRef(null);
  const anim = useRef(0);
  const vbRef = useRef(vb);
  useEffect(() => { vbRef.current = vb; }, [vb]);
  const P = useCallback((x, y) => { const q = V(x, y); return [q[0], -q[1]]; }, [V]);

  // animated move of the view (log-scale zoom, like the miniPC)
  const animateTo = useCallback((to) => {
    cancelAnimationFrame(anim.current);
    const from = vbRef.current, t0 = performance.now(), dur = 320;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      const w = Math.exp(Math.log(from[2]) + (Math.log(to[2]) - Math.log(from[2])) * e);
      const h = Math.exp(Math.log(from[3]) + (Math.log(to[3]) - Math.log(from[3])) * e);
      const fcx = from[0] + from[2] / 2, fcy = from[1] + from[3] / 2, tcx = to[0] + to[2] / 2, tcy = to[1] + to[3] / 2;
      const mx = fcx + (tcx - fcx) * e, my = fcy + (tcy - fcy) * e;
      setVb([mx - w / 2, my - h / 2, w, h]);
      if (k < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, []);

  // zoom to one mark: PCE spot, CCD hole and estimated centre, room on the right for the info panel
  const zoomTo = useCallback((id) => {
    const m = a.marks.find((k) => k.id === id);
    if (!m || !box) return;
    const p = a.per[id];
    const pts = [P(m.x, m.y), ...(p ? [P(...p.act), ...(p.est ? [P(...p.est)] : [])] : [])];
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 0.5);
    const el = ref.current;
    const ar = el && el.clientWidth ? el.clientHeight / el.clientWidth : box[3] / box[2];   // the drawn box, not the sheet
    let w = Math.min(Math.max(span * 3.2, 6), 50), h = w * ar;
    if (h < span * 2.2) { h = span * 2.2; w = h / ar; }
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
    animateTo([mx - w * 0.4, my - h / 2, w, h]);            // the marks at 40 % of the width
  }, [a, box, P, animateTo]);

  useEffect(() => {
    if (!focus) return;
    if (focus.id) zoomTo(focus.id);
    else if (box) animateTo(box);
  }, [focus, zoomTo, animateTo, box]);
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setPx([el.clientWidth || 600, el.clientHeight || 600]));
    ro.observe(el);
    const wheel = (e) => {
      e.preventDefault();
      cancelAnimationFrame(anim.current);
      setVb((cur) => {
        const rc = el.getBoundingClientRect();
        const f = e.deltaY > 0 ? 1.25 : 0.8;
        const nw = Math.min(Math.max(cur[2] * f, 1), box[2] * 1.5), k = nw / cur[2];
        const mx = cur[0] + ((e.clientX - rc.left) / rc.width) * cur[2], my = cur[1] + ((e.clientY - rc.top) / rc.height) * cur[3];
        return [mx - (mx - cur[0]) * k, my - (my - cur[1]) * k, nw, cur[3] * k];
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("wheel", wheel); };
  }, [box]);
  if (!box || !vb) return null;
  const u = Math.max(vb[2] / px[0], vb[3] / px[1]);   // svg units per screen pixel (viewBox "meet": the tighter side)
  const zoom = box[2] / vb[2];
  const detail = vb[2] < 60;                            // zoomed in: info panel per mark

  // a click (not a drag) near a mark zooms to it
  const clickMark = (e) => {
    const el = ref.current, ctm = el?.getScreenCTM();
    if (!ctm) return;
    let best = null, bd = 40;
    for (const m of a.marks) {
      const p = a.per[m.id];
      for (const q of [P(m.x, m.y), ...(p ? [P(...p.act)] : [])]) {
        const pt = el.createSVGPoint(); pt.x = q[0]; pt.y = q[1];
        const s = pt.matrixTransform(ctm), d = Math.hypot(s.x - e.clientX, s.y - e.clientY);
        if (d < bd) { bd = d; best = m.id; }
      }
    }
    if (best) onFocus(best);
  };

  return (
    <div className="relative">
      <svg ref={ref} viewBox={vb.join(" ")} className="w-full cursor-grab select-none rounded-[6px] border border-[var(--border)] bg-white"
        style={{ aspectRatio: `${box[2]} / ${box[3]}`, maxHeight: "62vh" }}
        onMouseDown={(e) => { cancelAnimationFrame(anim.current); drag.current = { x: e.clientX, y: e.clientY, vb, moved: false }; }}
        onMouseMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true;
          if (d.moved) setVb([d.vb[0] - (e.clientX - d.x) * u, d.vb[1] - (e.clientY - d.y) * u, d.vb[2], d.vb[3]]);
        }}
        onMouseUp={(e) => { const d = drag.current; drag.current = null; if (d && !d.moved) clickMark(e); }}
        onMouseLeave={() => { drag.current = null; }}
        onDoubleClick={() => onFocus(null)}>
        <Layers a={a} lines={lines} P={P} r={0} w={1.2 * u} show={show} marksOn={false} />
        <ScreenMarks a={a} P={P} u={u} show={show} ja={ja} detail={detail} />
      </svg>
      <div className="pointer-events-none absolute left-2 right-14 top-1.5 rounded bg-white/80 px-1 text-[10px] text-[var(--text-muted)]">
        {ja ? "実寸 - 穴1 と穴2 を水平に - マーク / 下の拡大図をクリックで拡大、ホイールで拡大、ドラッグで移動、ダブルクリックで全体"
          : "True size - holes 1 and 2 level - click a mark or a close-up below to zoom to it, wheel to zoom, drag to move, double click to fit"}
        {zoom > 1.05 ? `  ·  x${zoom.toFixed(1)}` : ""}
      </div>
      {zoom > 1.05 && (
        <button type="button" onClick={() => onFocus(null)}
          className="absolute right-2 top-1.5 rounded-[6px] border border-[var(--border)] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111] shadow-sm hover:bg-slate-50">
          {ja ? "全体" : "Fit"}
        </button>
      )}
      <svg className="pointer-events-none absolute bottom-2 right-3" width="40" height="40" viewBox="0 0 40 40">
        <path d="M6 34H32M6 34V8" stroke="#111" strokeWidth="1.2" fill="none" />
        <path d="M36 34l-5-2.5v5zM6 4l-2.5 5h5z" fill="#111" />
        <text x="30" y="30" fontSize="9" fontWeight="700">X</text><text x="10" y="10" fontSize="9" fontWeight="700">Y</text>
      </svg>
    </div>
  );
}

function CloseUp({ a, m, lines, V, show, ja, active, onClick }) {
  const p = a.per[m.id];
  const pts = [[m.x, m.y], p.act, ...(p.est ? [p.est] : [])].map((q) => V(...q));
  const mx = (Math.min(...pts.map((q) => q[0])) + Math.max(...pts.map((q) => q[0]))) / 2;
  const my = (Math.min(...pts.map((q) => q[1])) + Math.max(...pts.map((q) => q[1]))) / 2;
  const half = Math.max(Math.max(...pts.map((q) => Math.max(Math.abs(q[0] - mx), Math.abs(q[1] - my)))), 0.5) * 2.4;
  const h = Math.max(half, 3);
  const P = (x, y) => { const q = V(x, y); return [q[0], -q[1]]; };
  const near = lines.filter((l) => l.some((q) => { const v = V(...q); return Math.abs(v[0] - mx) < h * 3 && Math.abs(v[1] - my) < h * 3; }));
  const raw = a.diff[m.id] || [0, 0];
  const mm = Math.hypot(...raw);
  return (
    <button type="button" onClick={onClick} className="group min-w-0 text-left" title={ja ? "クリックで上の図をこのマークに拡大" : "Click to zoom the picture to this mark"}>
      <div className="text-[11px] text-[var(--text-muted)]">dX {sgn(raw[0])}  dY {sgn(raw[1])}</div>
      <svg viewBox={`${mx - h} ${-my - h} ${2 * h} ${2 * h}`}
        className={`aspect-square w-full rounded-[6px] border bg-white transition-shadow group-hover:shadow-md ${active ? "border-[var(--freya-blue)] ring-2 ring-[var(--freya-blue)]" : "border-[var(--border)]"}`}>
        <Layers a={a} lines={near} P={P} r={(2.2 * 2 * h) / 100} w={(0.9 * 2 * h) / 100} show={show} />
      </svg>
      <div className="mt-1 text-xs font-semibold">{ja ? `マーク ${m.id}  (幅 ${(2 * h).toFixed(1)} mm)` : `Mark ${m.id}  (${(2 * h).toFixed(1)} mm wide)`}</div>
      <div className="text-[11px] text-[var(--text-muted)]">{mm.toFixed(2)} mm{p.res != null ? `   ${ja ? "残差" : "residual"} ${p.res.toFixed(2)}` : ""}</div>
    </button>
  );
}

export default function CcdSheetAnalysis({ sheet, ja }) {
  const a = useMemo(() => analyse(sheet), [sheet]);
  const lines = useMemo(() => ((sheet.outline || {}).lines || []).map((l) => l.pts).filter((l) => l && l.length >= 2), [sheet]);
  const V = useMemo(() => levelXf(a), [a]);
  const [show, setShow] = useState(() => Object.fromEntries(LAYERS.map((l) => [l.key, true])));
  const [focus, setFocus] = useState(null);      // {id} = zoom the picture to that mark, {id: null} = fit
  const focusOn = useCallback((id) => setFocus({ id }), []);
  const L = (en, jp) => (ja ? jp : en);
  const ids = a.marks.filter((m) => a.per[m.id]).slice(0, 4);
  const sc = a.st.scale_pct;
  const td = "py-1 text-right tabular-nums";
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-3">
        {!sheet.theta_known && (
          <div className="text-[11px] text-[var(--text-muted)]">{L("Sheet turn not recorded: picture approximate, numbers exact.", "回転角の記録なし: 図は概算、数値は正確。")}</div>
        )}
        <MainPicture a={a} lines={lines} V={V} show={show} ja={ja} focus={focus} onFocus={focusOn} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {ids.map((m) => <CloseUp key={m.id} a={a} m={m} lines={lines} V={V} show={show} ja={ja}
            active={focus?.id === m.id} onClick={() => focusOn(focus?.id === m.id ? null : m.id)} />)}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
          {LAYERS.map((l) => (
            <button key={l.key} type="button" onClick={() => setShow((s) => ({ ...s, [l.key]: !s[l.key] }))}
              className={`flex items-center gap-1.5 text-[11px] ${show[l.key] ? "text-[var(--text-primary)]" : "text-[var(--text-muted)] line-through"}`}
              title={L("Click to show / hide", "クリックで表示 / 非表示")}>
              <svg width="20" height="8"><line x1="1" y1="4" x2="19" y2="4" stroke={l.color} strokeWidth="1.8" strokeDasharray={l.dash ? l.dash.split(" ").map((x) => x * 1.6).join(" ") : undefined} /></svg>
              {ja ? l.ja : l.en}
            </button>
          ))}
        </div>
      </div>

      <div className="min-w-0 text-xs text-[var(--text-primary)]">
        <p className="border-l-[3px] border-[#1a73e6] pl-3 text-sm leading-relaxed">{summaryText(a, ja)}</p>

        <H>{L("Material Deformation", "材料の変形")}</H>
        {[[L("Horizontal (X)", "横方向 (X)"), a.dx], [L("Vertical (Y)", "縦方向 (Y)"), a.dy]].map(([lab, d]) => (
          <div key={lab} className="flex items-baseline gap-3 py-1">
            <span className="w-36 shrink-0 font-semibold">{lab} - {d ? (d.pct >= 0 ? L("Stretch", "伸び") : L("Shrinkage", "縮み")) : ""}</span>
            {d ? (
              <>
                <span className="flex-1 tabular-nums text-[var(--text-muted)]">{d.pce.toFixed(2)} → {d.est.toFixed(2)} mm</span>
                <span className="text-sm font-bold tabular-nums" style={{ color: devColor(Math.abs(d.diff)) }}>{sgn(d.diff)} mm ({sgn(d.pct)}%)</span>
              </>
            ) : <span className="text-[var(--text-muted)]">{L("needs 3 or more marks", "3 つ以上のマークが必要")}</span>}
          </div>
        ))}
        <div className="flex items-baseline justify-between py-1">
          <span className="font-semibold">{L("Overall Radial Stretch", "全体の放射方向の伸び")}</span>
          <span className="text-sm font-bold tabular-nums">{sc == null ? "-" : `${sgn(sc)}%`}</span>
        </div>
        {a.radPce ? (
          <div className="text-[11px] leading-snug text-[var(--text-muted)]">
            {L(`RMS radius of the marks around their centre: PCE ${a.radPce.toFixed(2)} mm, actual ${a.radAct.toFixed(2)} mm`,
              `マークの中心からの RMS 半径: PCE ${a.radPce.toFixed(2)} mm、実際 ${a.radAct.toFixed(2)} mm`)} → {sc == null ? "-" : sgn(sc, 3)}%
            <br />{L("Not an average of X and Y. X / Y: estimated from the reference marks, not measured along the whole contour.", "X と Y の平均ではありません。X / Y は基準マークからの推定で、輪郭全体を測ったものではありません。")}
          </div>
        ) : null}

        <H>{L("Reference Mark Deviation", "基準マークのずれ")}</H>
        <table className="w-full">
          <thead><tr className="font-semibold">
            <th className="py-1 text-left">{L("Mark", "マーク")}</th><th className={td}>dX mm</th><th className={td}>dY mm</th>
            <th className={td}>{L("Total mm", "合計 mm")}</th><th className={td} style={{ color: C.purple }}>{L("Residual mm", "残差 mm")}</th>
          </tr></thead>
          <tbody>
            {a.marks.map((m) => {
              const raw = a.diff[m.id], p = a.per[m.id];
              const mm = raw ? Math.hypot(...raw) : null;
              return (
                <tr key={m.id} className="border-t border-[var(--border)]">
                  <td className="py-1">{m.id}</td>
                  <td className={td} style={raw && Math.abs(raw[0]) >= 1.5 ? { color: devColor(Math.abs(raw[0])) } : undefined}>{raw ? sgn(raw[0]) : ""}</td>
                  <td className={td} style={raw && Math.abs(raw[1]) >= 1.5 ? { color: devColor(Math.abs(raw[1])) } : undefined}>{raw ? sgn(raw[1]) : ""}</td>
                  <td className={`${td} font-bold`} style={mm != null ? { color: devColor(mm) } : undefined}>{mm != null ? mm.toFixed(2) : ""}</td>
                  <td className={td} style={{ color: C.purple }}>{p && p.res != null ? p.res.toFixed(2) : "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {a.rsum && (
          <div className="mt-1.5 leading-snug">
            <div style={{ color: C.purple }}>{L(`Residual error: average ${a.rsum.avg.toFixed(2)} mm - RMS ${a.rsum.rms.toFixed(2)} mm - maximum ${a.rsum.max.toFixed(2)} mm (mark ${a.rsum.worst})`,
              `残差: 平均 ${a.rsum.avg.toFixed(2)} mm - RMS ${a.rsum.rms.toFixed(2)} mm - 最大 ${a.rsum.max.toFixed(2)} mm (マーク ${a.rsum.worst})`)}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{L("Residual = distance from the estimated centre (green) to the CCD hole: what the even stretch does not explain.", "残差 = 推定した中心 (緑) から CCD の穴までの距離: 均一な伸びでは説明できない分。")}</div>
          </div>
        )}

        <H>{L("Mark-to-mark distance", "マーク間の距離")}</H>
        <table className="w-full">
          <thead><tr className="font-semibold">
            <th className="py-1 text-left" /><th className={td}>PCE mm</th><th className={td}>{L("Actual mm", "実際 mm")}</th><th className={td}>{L("Diff mm", "差 mm")}</th><th className={td}>%</th>
          </tr></thead>
          <tbody>
            {(a.st.pairs || []).map((pr) => (
              <tr key={`${pr.a}-${pr.b}`} className="border-t border-[var(--border)]">
                <td className="py-1">{pr.a}-{pr.b}</td>
                <td className={td}>{pr.pce.toFixed(2)}</td><td className={td}>{pr.real.toFixed(2)}</td><td className={td}>{sgn(pr.diff)}</td>
                <td className={td} style={Math.abs(pr.pct) > 0.5 ? { color: C.orange } : undefined}>{sgn(pr.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {a.adjust && (
          <div className="mt-2 font-semibold">
            {L("Program adjustment (red -> blue): ", "プログラムの調整 (赤 → 青): ")}
            {ja ? `回転 ${sgn(a.adjust.turn, 3)}°、マーク ${a.adjust.pin} の移動 ${a.adjust.shift.toFixed(2)} mm`
              : `turned ${sgn(a.adjust.turn, 3)} deg, mark ${a.adjust.pin} moved ${a.adjust.shift.toFixed(2)} mm`}
          </div>
        )}
        <div className="mt-3 text-[11px] text-[var(--text-muted)]">{L("dX / dY = machine axes. Colours: over 2 mm red, 1.5 - 2 mm orange.", "dX / dY = 機械の軸。色: 2 mm 超は赤、1.5 - 2 mm はオレンジ。")}</div>
      </div>
    </div>
  );
}
