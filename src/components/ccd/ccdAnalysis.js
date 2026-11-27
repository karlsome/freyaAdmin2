// Analysis of one CCD sheet - same maths as the miniPC (ioT/ccd_mark/sheet_pdf.py analyse / level_xf / summary).
// Shared by the sheet window (CcdSheetAnalysis.jsx) and the PDF export (ccdPdf.js).

export const sgn = (v, n = 2) => (v == null || isNaN(v) ? "-" : `${v >= 0 ? "+" : "-"}${Math.abs(v).toFixed(n)}`);

export function analyse(v) {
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
export function levelXf(a) {
  const p1 = a.per["1"], p2 = a.per["2"];
  if (!p1 || !p2) return (x, y) => [x, y];
  const [ax, ay] = p1.act;
  let ang = -Math.atan2(p2.act[1] - ay, p2.act[0] - ax);
  if (ang > Math.PI / 2) ang -= Math.PI;
  else if (ang < -Math.PI / 2) ang += Math.PI;
  const c = Math.cos(ang), s = Math.sin(ang);
  return (x, y) => [ax + c * (x - ax) - s * (y - ay), ay + s * (x - ax) + c * (y - ay)];
}

export function summaryText(a, ja) {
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
