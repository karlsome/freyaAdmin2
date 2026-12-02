// Minimal ASCII DXF reader for previews: turns the drawing into the same point list parsePce()/parsePlt()
// return ({ flag: 0 pen-up | 1 pen-down, layer, x, y } in drawing units, usually mm), so ScnaNcProgramPreview
// can show it.
//
// Drawn: LINE, LWPOLYLINE (with bulges), POLYLINE/VERTEX, CIRCLE, ARC, ELLIPSE, SPLINE (B-spline evaluated
// from control points, else fit points), and INSERT (blocks, with position/scale/rotation, nested).
// Not drawn: TEXT/MTEXT, DIMENSION, HATCH fills, 3D entities, paper-space layouts. Binary DXF is refused.
// Each DXF layer gets its own pen number (1, 2, 3… in order of first use) so layers show in different colours.

const MAX_POINTS = 600_000;
const ARC_STEP = Math.PI / 36; // 5° per segment
const SPLINE_SEGMENTS_PER_SPAN = 12;

function pairs(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i], 10);
    if (Number.isNaN(code)) continue;
    out.push([code, lines[i + 1].trim()]);
  }
  return out;
}

/** Splits the pair list into entities: [{ type, g: [[code, value], ...] }]. */
function entitiesOf(list) {
  const ents = [];
  let cur = null;
  for (const [code, value] of list) {
    if (code === 0) {
      cur = { type: value, g: [] };
      ents.push(cur);
    } else if (cur) cur.g.push([code, value]);
  }
  return ents;
}

const num = (g, code, dflt = 0) => {
  const hit = g.find(([c]) => c === code);
  return hit ? parseFloat(hit[1]) || 0 : dflt;
};
const str = (g, code, dflt = "") => g.find(([c]) => c === code)?.[1] ?? dflt;
const all = (g, code) => g.filter(([c]) => c === code).map(([, v]) => parseFloat(v) || 0);

function arcPoints(cx, cy, r, a0, a1) {
  // a0 → a1 counter-clockwise, radians
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += Math.PI * 2;
  const n = Math.max(2, Math.ceil(sweep / ARC_STEP));
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const a = a0 + (sweep * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

// Polyline vertices with bulges (bulge = tan(θ/4), on the segment from vertex i to i+1).
function bulgePolyline(verts, closed) {
  const pts = [];
  const n = verts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i += 1) {
    const [x0, y0, b] = verts[i];
    const [x1, y1] = verts[(i + 1) % n];
    if (i === 0) pts.push([x0, y0]);
    if (!b) {
      pts.push([x1, y1]);
      continue;
    }
    const theta = 4 * Math.atan(b);
    const chord = Math.hypot(x1 - x0, y1 - y0);
    if (chord < 1e-12) continue;
    const r = chord / (2 * Math.sin(theta / 2));
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const d = r * Math.cos(theta / 2); // centre distance from the chord midpoint
    const ux = -(y1 - y0) / chord;
    const uy = (x1 - x0) / chord;
    const cx = mx + ux * d;
    const cy = my + uy * d;
    const a0 = Math.atan2(y0 - cy, x0 - cx);
    const steps = Math.max(2, Math.ceil(Math.abs(theta) / ARC_STEP));
    for (let k = 1; k <= steps; k += 1) {
      const a = a0 + (theta * k) / steps;
      pts.push([cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)]);
    }
  }
  if (n === 1) pts.push([verts[0][0], verts[0][1]]);
  return pts;
}

function splinePoints(g) {
  const degree = num(g, 71, 3);
  const knots = all(g, 40);
  const cx = all(g, 10);
  const cy = all(g, 20);
  const ctrl = cx.map((x, i) => [x, cy[i] ?? 0]);
  if (ctrl.length > degree && knots.length === ctrl.length + degree + 1) {
    // de Boor evaluation over the valid knot range
    const lo = knots[degree];
    const hi = knots[ctrl.length];
    const spans = Math.max(1, ctrl.length - degree);
    const total = spans * SPLINE_SEGMENTS_PER_SPAN;
    const pts = [];
    for (let s = 0; s <= total; s += 1) {
      const t = s === total ? hi - 1e-9 : lo + ((hi - lo) * s) / total;
      let k = degree;
      while (k < ctrl.length - 1 && t >= knots[k + 1]) k += 1;
      const d = [];
      for (let j = 0; j <= degree; j += 1) d.push([...ctrl[j + k - degree]]);
      for (let r = 1; r <= degree; r += 1) {
        for (let j = degree; j >= r; j -= 1) {
          const i = j + k - degree;
          const den = knots[i + degree - r + 1] - knots[i];
          const a = den === 0 ? 0 : (t - knots[i]) / den;
          d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1]];
        }
      }
      pts.push(d[degree]);
    }
    return pts;
  }
  const fx = all(g, 11);
  const fy = all(g, 21);
  if (fx.length >= 2) return fx.map((x, i) => [x, fy[i] ?? 0]);
  return ctrl;
}

function ellipsePoints(g) {
  const cx = num(g, 10);
  const cy = num(g, 20);
  const mx = num(g, 11);
  const my = num(g, 21);
  const ratio = num(g, 40, 1);
  let t0 = num(g, 41, 0);
  let t1 = num(g, 42, Math.PI * 2);
  const a = Math.hypot(mx, my);
  const rot = Math.atan2(my, mx);
  let sweep = t1 - t0;
  while (sweep <= 0) sweep += Math.PI * 2;
  const n = Math.max(8, Math.ceil(sweep / ARC_STEP));
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const t = t0 + (sweep * i) / n;
    const ex = a * Math.cos(t);
    const ey = a * ratio * Math.sin(t);
    pts.push([cx + ex * Math.cos(rot) - ey * Math.sin(rot), cy + ex * Math.sin(rot) + ey * Math.cos(rot)]);
  }
  return pts;
}

/** Parses DXF text. Returns { points, layers, entityCount, skipped }. Throws on binary / unreadable files. */
export function parseDxf(text) {
  if (typeof text !== "string" || text.startsWith("AutoCAD Binary DXF")) throw new Error("Binary DXF is not supported");
  const list = pairs(text);
  if (!list.some(([c, v]) => c === 0 && v === "SECTION")) throw new Error("Not a DXF file");

  // Sections
  const sections = {};
  let name = null;
  let start = 0;
  for (let i = 0; i < list.length; i += 1) {
    const [c, v] = list[i];
    if (c === 0 && v === "SECTION") {
      name = list[i + 1]?.[0] === 2 ? list[i + 1][1] : null;
      start = i + 2;
    } else if (c === 0 && v === "ENDSEC" && name) {
      sections[name] = list.slice(start, i);
      name = null;
    }
  }

  // Blocks: name → { base, ents }
  const blocks = new Map();
  let curBlock = null;
  for (const e of entitiesOf(sections.BLOCKS || [])) {
    if (e.type === "BLOCK") {
      curBlock = { base: [num(e.g, 10), num(e.g, 20)], ents: [] };
      blocks.set(str(e.g, 2), curBlock);
    } else if (e.type === "ENDBLK") curBlock = null;
    else if (curBlock) curBlock.ents.push(e);
  }

  const layerPen = new Map();
  const penOf = (layer) => {
    if (!layerPen.has(layer)) layerPen.set(layer, (layerPen.size % 11) + 1);
    return layerPen.get(layer);
  };
  const points = [];
  const skipped = new Map();
  let entityCount = 0;
  let truncated = false;

  const emit = (pts, layer, xf) => {
    if (pts.length < 2 || truncated) return;
    if (points.length + pts.length > MAX_POINTS) {
      truncated = true;
      return;
    }
    const pen = penOf(layer);
    pts.forEach(([x, y], i) => {
      const [tx, ty] = xf(x, y);
      points.push({ flag: i === 0 ? 0 : 1, layer: pen, x: tx, y: ty });
    });
    entityCount += 1;
  };

  const walk = (ents, xf, depth, parentLayer) => {
    let poly = null; // open POLYLINE collecting VERTEX entities
    for (const e of ents) {
      const g = e.g;
      let layer = str(g, 8, parentLayer || "0");
      if (layer === "0" && parentLayer) layer = parentLayer; // block entities on layer 0 take the insert's layer
      const ocsFlip = num(g, 230, 1) < 0; // extrusion (0,0,-1): mirrored in X
      const fx = ocsFlip ? (x, y) => xf(-x, y) : xf;

      if (poly) {
        if (e.type === "VERTEX") {
          poly.verts.push([num(g, 10), num(g, 20), num(g, 42)]);
          continue;
        }
        emit(bulgePolyline(poly.verts, poly.closed), poly.layer, poly.xf);
        poly = null;
        if (e.type === "SEQEND") continue;
      }

      switch (e.type) {
        case "LINE":
          emit([[num(g, 10), num(g, 20)], [num(g, 11), num(g, 21)]], layer, xf);
          break;
        case "LWPOLYLINE": {
          const verts = [];
          let v = null;
          for (const [c, val] of g) {
            if (c === 10) {
              v = [parseFloat(val) || 0, 0, 0];
              verts.push(v);
            } else if (c === 20 && v) v[1] = parseFloat(val) || 0;
            else if (c === 42 && v) v[2] = parseFloat(val) || 0;
          }
          emit(bulgePolyline(verts, (num(g, 70) & 1) === 1), layer, fx);
          break;
        }
        case "POLYLINE":
          if ((num(g, 70) & (16 | 64)) === 0) poly = { verts: [], closed: (num(g, 70) & 1) === 1, layer, xf: fx };
          else skipped.set("POLYLINE (mesh)", (skipped.get("POLYLINE (mesh)") || 0) + 1);
          break;
        case "CIRCLE":
          emit(arcPoints(num(g, 10), num(g, 20), num(g, 40), 0, Math.PI * 2), layer, fx);
          break;
        case "ARC":
          emit(arcPoints(num(g, 10), num(g, 20), num(g, 40), (num(g, 50) * Math.PI) / 180, (num(g, 51) * Math.PI) / 180), layer, fx);
          break;
        case "ELLIPSE":
          emit(ellipsePoints(g), layer, xf);
          break;
        case "SPLINE":
          emit(splinePoints(g), layer, xf);
          break;
        case "INSERT": {
          const block = blocks.get(str(g, 2));
          if (!block || depth > 8) break;
          const ix = num(g, 10);
          const iy = num(g, 20);
          const sx = num(g, 41, 1);
          const sy = num(g, 42, 1);
          const rot = (num(g, 50) * Math.PI) / 180;
          const cos = Math.cos(rot);
          const sin = Math.sin(rot);
          const [bx, by] = block.base;
          // Block point → insert's OCS (scale, rotate, move) → world (fx mirrors X when the extrusion is -Z).
          const child = (x, y) => {
            const lx = (x - bx) * sx;
            const ly = (y - by) * sy;
            return fx(ix + lx * cos - ly * sin, iy + lx * sin + ly * cos);
          };
          walk(block.ents, child, depth + 1, layer);
          break;
        }
        case "SEQEND":
        case "VERTEX":
          break;
        default:
          skipped.set(e.type, (skipped.get(e.type) || 0) + 1);
      }
    }
    if (poly) emit(bulgePolyline(poly.verts, poly.closed), poly.layer, poly.xf);
  };

  walk(entitiesOf(sections.ENTITIES || []), (x, y) => [x, y], 0, "");
  if (!points.length) throw new Error("No drawable lines found in this DXF");
  return { points, layers: [...layerPen.keys()], entityCount, skipped: Object.fromEntries(skipped), truncated };
}

/** DXF files are text in the drawing's code page; Japanese CAD often writes Shift_JIS. Geometry is ASCII either way. */
export function decodeDxf(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder("shift_jis").decode(buffer);
    } catch {
      return new TextDecoder("latin1").decode(buffer);
    }
  }
}
