// Mark-difference report as a vector PDF, one A4 landscape page per sheet - a port of the miniPC's
// ioT/ccd_mark/sheet_pdf.py (render_page + write_pdf), so the download matches the PDF made on the miniPC.
// No library: Latin text in Helvetica, Japanese in the standard (not embedded) HeiseiKakuGo-W5 font, which
// PDF viewers supply (Acrobat, Chrome / Edge, Preview).
import { analyse, levelXf, sgn, summaryText } from "./ccdAnalysis";

const PAGE_W = 842, PAGE_H = 595;
const RED = [0.86, 0.18, 0.20], BLUE = [0.10, 0.45, 0.90], GREEN = [0.10, 0.62, 0.32], PURPLE = [0.58, 0.30, 0.86];
const BLACK = [0, 0, 0], GREY = [0.45, 0.48, 0.52], LIGHT = [0.82, 0.84, 0.87], ORANGE = [0.85, 0.50, 0.0];

// Helvetica widths (1/1000 em) for the characters used; others ~556
const W = { " ": 278, ".": 278, ",": 278, "-": 333, "+": 584, "(": 333, ")": 333, "%": 889, "/": 278, ":": 278, "=": 584, ">": 584,
  "<": 584, "·": 278, i: 222, l: 222, j: 222, t: 278, f: 278, r: 333, I: 278, m: 833, w: 722, M: 833, W: 944, "|": 260 };
for (const c of "0123456789") W[c] = 556;

const f3 = (v) => v.toFixed(3);
const norm = (s) => String(s).replace(/−/g, "-").replace(/→/g, "->").replace(/[–—]/g, "-").replace(/Δ/g, "d").replace(/√/g, "sqrt");
const latin = (c) => { const k = c.charCodeAt(0); return k < 0x80 || (k >= 0xa0 && k <= 0xff); };
function runs(s) {
  const out = [];
  for (const c of norm(s)) {
    const k = latin(c);
    if (out.length && out[out.length - 1][0] === k) out[out.length - 1][1] += c;
    else out.push([k, c]);
  }
  return out;
}
function textW(s, size, bold = false) {
  let w = 0;
  for (const [lat, t] of runs(s)) {
    w += lat ? [...t].reduce((a, c) => a + (W[c] ?? (c >= "A" && c <= "Z" ? 611 : 556)), 0) * (bold ? 1.06 : 1) : 1000 * [...t].length;
  }
  return (w / 1000) * size;
}
const esc = (t) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const hex16 = (t) => [...t].map((c) => {
  const cp = c.codePointAt(0);
  if (cp > 0xffff) { const v = cp - 0x10000; return ((0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16)).toUpperCase(); }
  return cp.toString(16).toUpperCase().padStart(4, "0");
}).join("");

class Page {
  constructor() { this.ops = []; }
  o(s) { this.ops.push(s); }
  stroke(rgb, w = 0, dash = null) { this.o(`${rgb.map(f3).join(" ")} RG ${f3(w)} w ` + (dash ? `[${dash.map(f3).join(" ")}] 0 d` : "[] 0 d")); }
  fill(rgb) { this.o(`${rgb.map(f3).join(" ")} rg`); }
  poly(pts, close = false) {
    if (pts.length < 2) return;
    this.o([`${f3(pts[0][0])} ${f3(pts[0][1])} m`, ...pts.slice(1).map(([x, y]) => `${f3(x)} ${f3(y)} l`)].join(" ") + (close ? " h S" : " S"));
  }
  line(x1, y1, x2, y2) { this.o(`${f3(x1)} ${f3(y1)} m ${f3(x2)} ${f3(y2)} l S`); }
  circle(cx, cy, r, op = "S") {
    const k = 0.5523 * r;
    this.o(`${f3(cx + r)} ${f3(cy)} m ${f3(cx + r)} ${f3(cy + k)} ${f3(cx + k)} ${f3(cy + r)} ${f3(cx)} ${f3(cy + r)} c `
      + `${f3(cx - k)} ${f3(cy + r)} ${f3(cx - r)} ${f3(cy + k)} ${f3(cx - r)} ${f3(cy)} c `
      + `${f3(cx - r)} ${f3(cy - k)} ${f3(cx - k)} ${f3(cy - r)} ${f3(cx)} ${f3(cy - r)} c `
      + `${f3(cx + k)} ${f3(cy - r)} ${f3(cx + r)} ${f3(cy - k)} ${f3(cx + r)} ${f3(cy)} c ${op}`);
  }
  rect(x, y, w, h, op = "S") { this.o(`${f3(x)} ${f3(y)} ${f3(w)} ${f3(h)} re ${op}`); }
  text(x, y, s, size = 8, bold = false, rgb = BLACK, align = "l") {
    if (align !== "l") { const tw = textW(s, size, bold); x -= align === "r" ? tw : tw / 2; }
    this.fill(rgb);
    let b = `BT ${f3(x)} ${f3(y)} Td `;
    for (const [lat, t] of runs(s)) {
      if (lat) b += `0 Tr /${bold ? "F2" : "F1"} ${size.toFixed(2)} Tf (${esc(t)}) Tj `;
      else {                                   // the Japanese font has no bold: fill + thin outline instead
        b += bold ? `${rgb.map(f3).join(" ")} RG ${f3(size * 0.03)} w 2 Tr ` : "0 Tr ";
        b += `/F3 ${size.toFixed(2)} Tf <${hex16(t)}> Tj `;
      }
    }
    this.ops.push(b + "ET");
  }
  push() { this.o("q"); }
  pop() { this.o("Q"); }
  clip(x, y, w, h) { this.o(`${f3(x)} ${f3(y)} ${f3(w)} ${f3(h)} re W n`); }
  content() { return this.ops.join("\n"); }      // every char < 256: one byte each
}

function writePdf(pages, title) {
  const objs = [];
  const add = (b) => { objs.push(b); return objs.length; };
  const F1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const F2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const fd = add("<< /Type /FontDescriptor /FontName /HeiseiKakuGo-W5 /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 "
    + "/Ascent 880 /Descent -120 /CapHeight 737 /StemV 114 >>");
  const dfont = add("<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 "
    + `/CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor ${fd} 0 R /DW 1000 >>`);
  const F3 = add(`<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5-UniJIS-UCS2-H /Encoding /UniJIS-UCS2-H /DescendantFonts [${dfont} 0 R] >>`);
  const pagesId = objs.length + 1 + 2 * pages.length;
  const kids = [];
  for (const pg of pages) {
    const c = pg.content();
    const cid = add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${cid} 0 R `
      + `/Resources << /Font << /F1 ${F1} 0 R /F2 ${F2} 0 R /F3 ${F3} 0 R >> >> >>`));
  }
  add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const info = add(`<< /Title <FEFF${hex16(norm(title))}> /Producer (Freya CCD) >>`);
  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offs = [];
  objs.forEach((b, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

const devRgb = (mm) => (mm > 2 ? RED : mm >= 1.5 ? ORANGE : GREEN);

function wrap(s, size, width) {
  const allLatin = [...norm(s)].every(latin);
  const words = allLatin ? s.split(/\s+/).filter(Boolean) : [...s];      // Japanese: break anywhere
  const sep = allLatin ? " " : "";
  const out = [];
  let cur = "";
  for (const w of words) {
    const t = sep ? (cur + sep + w).trim() : (cur + w).replace(/^\s+/, "");
    if (textW(t, size) > width && cur) { out.push(cur); cur = w; } else cur = t;
  }
  return cur ? [...out, cur] : out;
}

function drawLayers(pg, a, lines, T, mkR, near = null, pre = (x, y) => [x, y]) {
  const keep = (l, f = (x, y) => [x, y]) => {
    if (!near) return true;
    const q = l.map((p) => pre(...f(...p)));
    const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    return !(Math.max(...xs) < near[0] || Math.min(...xs) > near[2] || Math.max(...ys) < near[1] || Math.min(...ys) > near[3]);
  };
  const bf = a.before || ((x, y) => [x, y]);
  const sel = lines.filter((l) => l.length >= 2 && (keep(l) || keep(l, bf) || (a.model && keep(l, a.model))));
  pg.stroke(RED, 0);
  for (const l of sel) pg.poly(l.map((p) => T(...bf(...p))));
  pg.stroke(BLUE, 0, [2.6, 1.6]);
  for (const l of sel) pg.poly(l.map((p) => T(...p)));
  if (a.model) {
    pg.stroke(GREEN, 0, [2.2, 1.4]);
    for (const l of sel) pg.poly(l.map((p) => T(...a.model(...p))));
  }
  for (const m of a.marks) {
    const p = a.per[m.id];
    const [ox, oy] = T(m.x, m.y);
    const [rx, ry] = T(...bf(m.x, m.y));
    pg.stroke(RED, mkR * 0.25); pg.circle(rx, ry, mkR);
    pg.stroke(BLUE, mkR * 0.25); pg.circle(ox, oy, mkR * 0.75);
    if (!p) continue;
    const [ax, ay] = T(...p.act);
    let ex, ey;
    if (p.est) { [ex, ey] = T(...p.est); pg.stroke(GREEN, mkR * 0.2); pg.circle(ex, ey, mkR * 0.6); }
    pg.stroke(BLACK, mkR * 0.18); pg.line(ox, oy, ax, ay);
    pg.fill(BLUE); pg.circle(ax, ay, mkR * 0.45, "f");
    if (p.est) { pg.stroke(PURPLE, mkR * 0.2, [mkR * 0.6, mkR * 0.4]); pg.line(ex, ey, ax, ay); }
  }
}

function renderPage(v, generated, ja) {
  const L = (en, jp) => (ja ? jp : en);
  const a = analyse(v);
  const pg = new Page();
  const lines = ((v.outline || {}).lines || []).map((l) => l.pts).filter((l) => l && l.length >= 2);
  // ---- header
  const title = `${v.date || ""} ${v.time || ""}`.trim();
  pg.text(24, PAGE_H - 30, `Freya CCD - ${L("mark difference", "マーク差")}   ${title}   ${v.sebanggo || "-"}${v.id ? `   ${v.id}` : ""}`, 13, true);
  const meta = [v.mode, v.outcome, v.reference ? L("ref ", "基準 ") + v.reference : ""].filter(Boolean).join(" - ");
  pg.text(24, PAGE_H - 44, meta + (v.theta_known ? "" : L("   (sheet turn not recorded: picture approximate, numbers exact)", "   (回転角の記録なし: 図は概算、数値は正確)")), 8, false, GREY);
  pg.text(PAGE_W - 24, PAGE_H - 30, L("generated ", "作成 ") + generated, 7, false, GREY, "r");

  // ---- main picture (true size, fitted to the box)
  const bx = 24, by = 168, bw = 430, bh = 370;
  pg.stroke(LIGHT, 0.5); pg.rect(bx, by, bw, bh);
  const bfx = a.before || ((x, y) => [x, y]);
  const V = levelXf(a);
  let allp = [...lines.flat(), ...a.marks.map((m) => [m.x, m.y])];
  allp = [...allp, ...allp.map((p) => bfx(...p))].map((p) => V(...p));
  if (allp.length) {
    const xs = allp.map((p) => p[0]), ys = allp.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0, 50) * 0.06;
    const s = Math.min((bw - 20) / (x1 - x0 + 2 * pad), (bh - 20) / (y1 - y0 + 2 * pad));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const T0 = (x, y) => [bx + bw / 2 + (x - cx) * s, by + bh / 2 + (y - cy) * s];
    const T = (x, y) => T0(...V(x, y));
    pg.push(); pg.clip(bx, by, bw, bh);
    drawLayers(pg, a, lines, T, Math.max(0.12 * s, 0.05));     // marks ~0.12 mm: zoom in to see them apart
    const sp = a.marks.map((m) => T(m.x, m.y));
    const [ccx] = T0(cx, cy);
    a.marks.forEach((m, i) => {                                 // locator rings + labels at 100 %
      const [ox, oy] = sp[i];
      pg.stroke(GREY, 0.4); pg.circle(ox, oy, 6);
      let near = { d: 1e9, q: null };
      sp.forEach((q, j) => { if (j !== i) { const d = Math.hypot(q[0] - ox, q[1] - oy); if (d < near.d) near = { d, q }; } });
      const [ux, uy] = near.d < 90 ? [ox - near.q[0], oy - near.q[1]] : [ox - ccx, 0];
      let al, lx, ly;
      if (Math.abs(ux) >= Math.abs(uy)) [al, lx, ly] = ux >= 0 ? ["l", ox + 9, oy + 1] : ["r", ox - 9, oy + 1];
      else [al, lx, ly] = uy > 0 ? ["c", ox, oy + 12] : ["c", ox, oy - 15];
      const raw = a.diff[m.id];
      if (raw) {
        pg.text(lx, ly, `${m.id} - ${Math.hypot(...raw).toFixed(2)} mm`, 8, true, BLACK, al);
        pg.text(lx, ly - 8, `dX ${sgn(raw[0])}  dY ${sgn(raw[1])}`, 6.5, false, BLACK, al);
      } else pg.text(lx, ly - 3, `${m.id}`, 8, true, BLACK, al);
    });
    pg.pop();
    const ratio = (1 / ((s / 72) * 25.4)).toFixed(0);
    pg.text(bx + 4, by + bh - 10, L(`true size, 1:${ratio} on A4 - view turned so CCD holes 1 and 2 are level - zoom in to see each mark`,
      `実寸、A4 で 1:${ratio} - CCD の穴1 と穴2 が水平になるよう回転 - 拡大すると各マークが見えます`), 6.5, false, GREY);
    const ax0 = bx + bw - 34, ay0 = by + 8;                     // axes
    pg.stroke(BLACK, 0.8); pg.line(ax0, ay0, ax0 + 22, ay0); pg.line(ax0, ay0, ax0, ay0 + 22);
    pg.fill(BLACK);
    pg.o(`${f3(ax0 + 25)} ${f3(ay0)} m ${f3(ax0 + 20)} ${f3(ay0 + 2.5)} l ${f3(ax0 + 20)} ${f3(ay0 - 2.5)} l f`);
    pg.o(`${f3(ax0)} ${f3(ay0 + 25)} m ${f3(ax0 - 2.5)} ${f3(ay0 + 20)} l ${f3(ax0 + 2.5)} ${f3(ay0 + 20)} l f`);
    pg.text(ax0 + 26, ay0 - 3, "X", 7, true);
    pg.text(ax0 - 3, ay0 + 27, "Y", 7, true);
  }

  // ---- close-ups of each mark
  const ids = a.marks.filter((m) => a.per[m.id]);
  const iw = 100, gap = 10, iy = 40;
  ids.slice(0, 4).forEach((m, i) => {
    const p = a.per[m.id];
    const pts = [[m.x, m.y], p.act, ...(p.est ? [p.est] : [])].map((q) => V(...q));
    const mx = (Math.min(...pts.map((q) => q[0])) + Math.max(...pts.map((q) => q[0]))) / 2;
    const my = (Math.min(...pts.map((q) => q[1])) + Math.max(...pts.map((q) => q[1]))) / 2;
    let half = Math.max(Math.max(...pts.map((q) => Math.abs(q[0] - mx))), Math.max(...pts.map((q) => Math.abs(q[1] - my))), 0.5) * 2.4;
    half = Math.max(half, 3.0);
    const x = 24 + i * (iw + gap), s2 = iw / (2 * half);
    const T2 = (X, Y) => { const q = V(X, Y); return [x + iw / 2 + (q[0] - mx) * s2, iy + iw / 2 + (q[1] - my) * s2]; };
    pg.stroke(LIGHT, 0.5); pg.rect(x, iy, iw, iw);
    pg.push(); pg.clip(x, iy, iw, iw);
    drawLayers(pg, a, lines, T2, 2.2, [mx - half * 1.5, my - half * 1.5, mx + half * 1.5, my + half * 1.5], V);
    pg.pop();
    const raw = a.diff[m.id] || [0, 0];
    const mm = Math.hypot(...raw);
    pg.text(x, iy + iw + 12, L(`Mark ${m.id}  (${(2 * half).toFixed(1)} mm wide)`, `マーク ${m.id}  (幅 ${(2 * half).toFixed(1)} mm)`), 7.5, true);
    pg.text(x, iy + iw + 4, p.res != null ? `${mm.toFixed(2)} mm   ${L("residual", "残差")} ${p.res.toFixed(2)}` : `${mm.toFixed(2)} mm`, 6.5, false, GREY);
    pg.text(x, iy - 9, `dX ${sgn(raw[0])}  dY ${sgn(raw[1])}`, 6.5, false, GREY);
  });

  // ---- legend (under the close-ups)
  const lg = [[RED, null, L("PCE before (mark 1 on hole 1, turned to hole 2)", "PCE 調整前 (マーク1 = 穴1、穴2 の方向)")],
    [BLUE, [2.6, 1.6], L("Actual cut (program placement)", "実際の切断 (プログラムの配置)")],
    [GREEN, [2.2, 1.4], L("Estimated material shape (stretch)", "推定した材料の形 (伸び)")],
    [BLACK, null, L("Measured deviation (cut -> CCD hole)", "測定したずれ (切断 → CCD の穴)")],
    [PURPLE, [2, 1.5], L("Residual error (estimated -> actual)", "残差 (推定 → 実際)")]];
  lg.forEach(([rgb, dash, t], i) => {
    const x = 24 + [0, 190, 325][i % 3], y = 16 - Math.floor(i / 3) * 9 + 4;
    pg.stroke(rgb, 1.2, dash); pg.line(x, y + 2.5, x + 16, y + 2.5);
    pg.text(x + 20, y, t, 6.5);
  });

  // ---- right column: tables
  const X0 = 474, X1 = PAGE_W - 24;
  let y = PAGE_H - 70;
  const top = y + 10;
  for (const ln of wrap(summaryText(a, ja), 9, X1 - X0 - 8)) { pg.text(X0 + 6, y, ln, 9); y -= 12; }
  if (y + 12 < top - 10) { pg.stroke(BLUE, 1.5); pg.line(X0, top, X0, y + 8); }
  y -= 10;
  const head = (t) => { pg.text(X0, y, t, 10, true); y -= 4; pg.stroke(LIGHT, 0.5); pg.line(X0, y, X1, y); y -= 12; };

  head(L("Material Deformation", "材料の変形"));
  for (const [lab, dv] of [[L("Horizontal (X)", "横方向 (X)"), a.dx], [L("Vertical (Y)", "縦方向 (Y)"), a.dy]]) {
    if (!dv) { pg.text(X0, y, `${lab} - ` + L("needs 3 or more marks", "3 つ以上のマークが必要"), 8.5, false, GREY); y -= 14; continue; }
    pg.text(X0, y, `${lab} - ` + (dv.pct >= 0 ? L("Stretch", "伸び") : L("Shrinkage", "縮み")), 9, true);
    pg.text(X0 + 150, y, `${dv.pce.toFixed(2)} -> ${dv.est.toFixed(2)} mm`, 8.5, false, GREY);
    pg.text(X1, y, `${sgn(dv.diff)} mm (${sgn(dv.pct)}%)`, 10, true, devRgb(Math.abs(dv.diff)), "r");
    y -= 15;
  }
  const sc = a.st.scale_pct;
  pg.text(X0, y, L("Overall Radial Stretch", "全体の放射方向の伸び"), 9, true);
  pg.text(X1, y, sc == null ? "-" : `${sgn(sc)}%`, 10, true, BLACK, "r");
  y -= 11;
  if (a.radPce) {
    pg.text(X0, y, L(`RMS radius of the marks around their centre: PCE ${a.radPce.toFixed(2)} mm, actual ${a.radAct.toFixed(2)} mm `,
      `マークの中心からの RMS 半径: PCE ${a.radPce.toFixed(2)} mm、実際 ${a.radAct.toFixed(2)} mm `) + `-> ${sc != null ? sgn(sc, 3) : "-"}%`, 7, false, GREY);
    y -= 9;
    pg.text(X0, y, L("Not an average of X and Y. X / Y: estimated from the reference marks, not measured along the whole contour.",
      "X と Y の平均ではありません。X / Y は基準マークからの推定で、輪郭全体を測ったものではありません。"), 6.5, false, GREY);
    y -= 16;
  }

  head(L("Reference Mark Deviation", "基準マークのずれ"));
  let cols = [X0, X0 + 90, X0 + 150, X0 + 215, X1];
  [L("Mark", "マーク"), "dX mm", "dY mm", L("Total mm", "合計 mm"), L("Residual mm", "残差 mm")].forEach((t, i) =>
    pg.text(cols[i], y, t, 8, true, i === 4 ? PURPLE : BLACK, i === 0 ? "l" : "r"));
  y -= 12;
  for (const m of a.marks) {
    const raw = a.diff[m.id], p = a.per[m.id];
    pg.text(cols[0], y, m.id, 8.5);
    if (raw) {
      const mm = Math.hypot(...raw);
      pg.text(cols[1], y, sgn(raw[0]), 8.5, false, Math.abs(raw[0]) >= 1.5 ? devRgb(Math.abs(raw[0])) : BLACK, "r");
      pg.text(cols[2], y, sgn(raw[1]), 8.5, false, Math.abs(raw[1]) >= 1.5 ? devRgb(Math.abs(raw[1])) : BLACK, "r");
      pg.text(cols[3], y, mm.toFixed(2), 8.5, true, devRgb(mm), "r");
      pg.text(cols[4], y, p && p.res != null ? p.res.toFixed(2) : "-", 8.5, false, PURPLE, "r");
    }
    y -= 3.5; pg.stroke(LIGHT, 0.3); pg.line(X0, y, X1, y); y -= 9;
  }
  y -= 2;
  const rs = a.rsum;
  if (rs) {
    pg.text(X0, y, L(`Residual error: average ${rs.avg.toFixed(2)} mm - RMS ${rs.rms.toFixed(2)} mm - maximum ${rs.max.toFixed(2)} mm (mark ${rs.worst})`,
      `残差: 平均 ${rs.avg.toFixed(2)} mm - RMS ${rs.rms.toFixed(2)} mm - 最大 ${rs.max.toFixed(2)} mm (マーク ${rs.worst})`), 8, false, PURPLE);
    y -= 9;
    pg.text(X0, y, L("Residual = distance from the estimated centre (green) to the CCD hole: what the even stretch does not explain.",
      "残差 = 推定した中心 (緑) から CCD の穴までの距離: 均一な伸びでは説明できない分。"), 6.5, false, GREY);
    y -= 16;
  } else y -= 6;

  head(L("Mark-to-mark distance", "マーク間の距離"));
  cols = [X0, X0 + 110, X0 + 175, X0 + 235, X1];
  ["", "PCE mm", L("Actual mm", "実際 mm"), L("Diff mm", "差 mm"), "%"].forEach((t, i) => pg.text(cols[i], y, t, 8, true, BLACK, i === 0 ? "l" : "r"));
  y -= 12;
  for (const pr of a.st.pairs || []) {
    pg.text(cols[0], y, `${pr.a}-${pr.b}`, 8.5);
    pg.text(cols[1], y, pr.pce.toFixed(2), 8.5, false, BLACK, "r");
    pg.text(cols[2], y, pr.real.toFixed(2), 8.5, false, BLACK, "r");
    pg.text(cols[3], y, sgn(pr.diff), 8.5, false, BLACK, "r");
    pg.text(cols[4], y, sgn(pr.pct), 8.5, false, Math.abs(pr.pct) > 0.5 ? ORANGE : BLACK, "r");
    y -= 3.5; pg.stroke(LIGHT, 0.3); pg.line(X0, y, X1, y); y -= 9;
  }
  const ad = a.adjust;
  if (ad) {
    y -= 4;
    const t = ja ? `回転 ${ad.turn >= 0 ? "+" : ""}${ad.turn.toFixed(3)}°、マーク ${ad.pin} の移動 ${ad.shift.toFixed(2)} mm`
      : `turned ${ad.turn >= 0 ? "+" : ""}${ad.turn.toFixed(3)} deg, mark ${ad.pin} moved ${ad.shift.toFixed(2)} mm`;
    pg.text(X0, y, L("Program adjustment (red -> blue): ", "プログラムの調整 (赤 → 青): ") + t, 8, true);
  }
  pg.text(X0, 24, L("dX / dY = machine axes. Colours: over 2 mm red, 1.5 - 2 mm orange.", "dX / dY = 機械の軸。色: 2 mm 超は赤、1.5 - 2 mm はオレンジ。"), 6.5, false, GREY);
  return pg;
}

// record = one submittedDB.ccdDB document (with .sheet). Returns PDF bytes.
export function buildCcdPdf(records, lang = "en") {
  const ja = lang === "ja";
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  const generated = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const pages = records.filter((r) => r.sheet).map((r) => renderPage({
    ...r.sheet, id: r.id, date: r.date, time: r.time, sebanggo: r["背番号"], mode: r.mode, outcome: r.outcome, reference: r.reference,
  }, generated, ja));
  return writePdf(pages, ja ? "Freya CCD マーク差" : "Freya CCD mark difference");
}

export function downloadCcdPdf(record, lang = "en") {
  const blob = new Blob([buildCcdPdf([record], lang)], { type: "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ccd_${record.id || `${record.date}_${String(record.time || "").replace(/:/g, "")}`}${lang === "ja" ? "_ja" : ""}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
