import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "../components/PageHeader";
import StatSummaryCard from "../components/StatSummaryCard";
import EmptyState from "../components/EmptyState";
import { query } from "../services/api";
import { useLanguage } from "../contexts/LanguageContext";

// CCD mark results of the NC cutter (ioT/ccd_mark on the cutter's miniPC): one row per finished sheet,
// the same table the miniPC shows. Stored by the Kurachi server in submittedDB.ccdDB (one doc per machine + sheet ID).
//   doc: { id "CCD-yymmdd-nnn", machine, date, time, 背番号, pce, mode, reference, outcome,
//          m1_dx .. m4_mm (strings, mm; real hole - PCE), deform { x, y: {pce, est, diff, pct}, radial },
//          cut_scale_x / cut_scale_y / cut_median_mm (cut check), placement, marks_found, cut_check }

const DB = "submittedDB";
const COLLECTION = "ccdDB";
const MARKS = [1, 2, 3, 4];

function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return fmtDate(d);
}
const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const sgn = (v, n = 2) => (v == null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(n)}`);
// same rule as the miniPC: over 2 mm red, 1.5 - 2 mm orange, else green
function mmClass(v) {
  if (v == null) return "text-[var(--text-muted)]";
  const a = Math.abs(v);
  return a > 2 ? "text-red-500 font-semibold" : a >= 1.5 ? "text-amber-500 font-semibold" : "text-emerald-600 dark:text-emerald-400";
}
function worstMark(r) {
  let w = null;
  for (const i of MARKS) {
    const v = num(r[`m${i}_mm`]);
    if (v != null && (!w || v > w.mm)) w = { mark: i, mm: v };
  }
  return w;
}

const INPUT = "rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--freya-blue)]";
const LABEL = "mb-1 block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]";
const TH = "px-2 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] whitespace-nowrap";
const TD = "px-2 py-1.5 whitespace-nowrap tabular-nums";

export default function CcdResultsPage() {
  const { t, language } = useLanguage();
  const L = useCallback((ja, en) => (language === "ja" ? ja : en), [language]);

  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(fmtDate(new Date()));
  const [sebanggo, setSebanggo] = useState("");
  const [machine, setMachine] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await query(DB, COLLECTION, { date: { $gte: from, $lte: to } }, { sort: { date: -1, time: -1, id: -1 }, limit: 2000 });
      setRows(Array.isArray(list) ? list : []);
    } catch (e) {
      setRows([]);
      setError(e.message || String(e));
    }
    setLoading(false);
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const sebanggos = useMemo(() => [...new Set(rows.map((r) => r["背番号"]).filter(Boolean))].sort(), [rows]);
  const machines = useMemo(() => [...new Set(rows.map((r) => r.machine).filter(Boolean))].sort(), [rows]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) =>
      (!sebanggo || r["背番号"] === sebanggo) &&
      (!machine || r.machine === machine) &&
      (!q || [r.id, r["背番号"], r.reference, r.outcome].some((v) => String(v || "").toLowerCase().includes(q))));
  }, [rows, sebanggo, machine, search]);

  const kpis = useMemo(() => {
    const worst = shown.map(worstMark).filter(Boolean);
    const over2 = worst.filter((w) => w.mm > 2).length;
    const max = worst.reduce((m, w) => (!m || w.mm > m.mm ? w : m), null);
    const rad = shown.map((r) => r.deform?.radial).filter((v) => typeof v === "number");
    const avgRad = rad.length ? rad.reduce((a, b) => a + b, 0) / rad.length : null;
    return { total: shown.length, over2, max, avgRad };
  }, [shown]);

  function exportCsv() {
    const cols = ["id", "machine", "date", "time", "背番号", "mode", "reference", "outcome",
      ...MARKS.flatMap((i) => [`m${i}_dx`, `m${i}_dy`, `m${i}_mm`]), "x_pce", "x_est", "x_diff", "x_pct", "y_pce", "y_est", "y_diff", "y_pct", "radial_pct"];
    const val = (r, c) => {
      const m = c.match(/^([xy])_(pce|est|diff|pct)$/);
      if (m) return r.deform?.[m[1]]?.[m[2]] ?? "";
      if (c === "radial_pct") return r.deform?.radial ?? "";
      return r[c] ?? "";
    };
    const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = "﻿" + [cols.join(","), ...shown.map((r) => cols.map((c) => esc(val(r, c))).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `ccd_results_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const deformCell = (d) => d
    ? <span className={mmClass(d.diff)}>{sgn(d.diff)} <span className="text-[var(--text-muted)] font-normal">({sgn(d.pct)}%)</span></span>
    : <span className="text-[var(--text-muted)]">—</span>;

  return (
    <section className="w-full h-screen overflow-y-auto space-y-6 pt-20 px-4 sm:px-6 md:px-8 pb-16">
      <PageHeader
        eyebrow={t("factories")}
        title={(
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[var(--freya-blue)]">center_focus_strong</span>
            <span>{t("ccdResults")}</span>
          </div>
        )}
        subtitle={L(`NC カッターの CCD マーク: 実際の穴 − PCE (mm) · ${from} — ${to}`, `NC cutter CCD marks: real hole − PCE (mm) · ${from} — ${to}`)}
        className="mb-6 md:flex-row md:items-center md:justify-between"
        actions={(
          <div className="flex gap-2">
            <button type="button" onClick={exportCsv} disabled={!shown.length}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs flex items-center gap-1.5 disabled:opacity-50">
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>download</span>CSV
            </button>
            <button type="button" onClick={load}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs flex items-center gap-1.5">
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>refresh</span>{t("refresh")}
            </button>
          </div>
        )}
      />

      {/* filters */}
      <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm flex flex-wrap items-end gap-3">
        <div><label className={LABEL}>{L("開始日", "From")}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={INPUT} /></div>
        <div><label className={LABEL}>{L("終了日", "To")}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={INPUT} /></div>
        <div>
          <label className={LABEL}>背番号</label>
          <select value={sebanggo} onChange={(e) => setSebanggo(e.target.value)} className={INPUT}>
            <option value="">{t("all")}</option>
            {sebanggos.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className={LABEL}>{L("機械", "Machine")}</label>
          <select value={machine} onChange={(e) => setMachine(e.target.value)} className={INPUT}>
            <option value="">{t("all")}</option>
            {machines.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className={LABEL}>{L("ID / 検索", "ID / search")}</label>
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="CCD-261127-001" className={`w-full ${INPUT}`} />
        </div>
        <button type="button" onClick={() => { setFrom(daysAgo(6)); setTo(fmtDate(new Date())); setSebanggo(""); setMachine(""); setSearch(""); }}
          className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] shadow-2xs transition-colors">
          {t("reset")}
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatSummaryCard icon="content_cut" label={L("シート数", "Sheets")} value={kpis.total} loading={loading}
          accent="bg-[var(--freya-blue)]/10 text-[var(--freya-blue)]" />
        <StatSummaryCard icon="warning" label={L("2 mm 超のマークがあるシート", "Sheets with a mark over 2 mm")} value={kpis.over2} loading={loading}
          accent="bg-red-500/10 text-red-500" />
        <StatSummaryCard icon="straighten" label={L("最大のずれ", "Largest deviation")} loading={loading}
          value={kpis.max ? `${kpis.max.mm.toFixed(2)} mm` : "—"} subtitle={kpis.max ? L(`マーク ${kpis.max.mark}`, `mark ${kpis.max.mark}`) : ""}
          accent="bg-amber-500/10 text-amber-500" />
        <StatSummaryCard icon="open_in_full" label={L("全体の放射方向の伸び (平均)", "Overall radial stretch (avg)")} loading={loading}
          value={kpis.avgRad == null ? "—" : `${sgn(kpis.avgRad)}%`} accent="bg-emerald-500/10 text-emerald-600" />
      </div>

      {/* table */}
      {error ? (
        <EmptyState icon="error" title={L("読み込めませんでした", "Could not load")}>{error}</EmptyState>
      ) : !loading && !shown.length ? (
        <EmptyState icon="center_focus_strong" title={L("この期間のシートはありません", "No sheets in this period")}>
          {L("切断が終わると miniPC からここに送られます。", "Finished sheets are sent here by the cutter's miniPC.")}
        </EmptyState>
      ) : (
        <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm overflow-x-auto">
          <table className="min-w-full text-xs text-[var(--text-primary)]">
            <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                <th className={`${TH} text-left`}>ID</th>
                <th className={`${TH} text-left`}>{L("日時", "Date / time")}</th>
                <th className={`${TH} text-left`}>背番号</th>
                <th className={`${TH} text-left`}>{L("基準", "Ref")}</th>
                {MARKS.map((i) => <th key={i} className={`${TH} text-right`}>{L(`マーク${i}`, `Mark ${i}`)} mm</th>)}
                <th className={`${TH} text-right`}>X</th>
                <th className={`${TH} text-right`}>Y</th>
                <th className={`${TH} text-right`}>{L("放射", "Radial")}</th>
                <th className={`${TH} text-left`}>{L("結果", "Outcome")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r._id || r.id} onClick={() => setDetail(r)}
                  className="border-b border-[var(--border)] last:border-0 cursor-pointer hover:bg-[var(--surface-hover)]">
                  <td className={`${TD} font-semibold text-[var(--freya-blue)]`}>{r.id || "—"}</td>
                  <td className={TD}>{r.date} {r.time}</td>
                  <td className={TD}>{r["背番号"] || "—"}</td>
                  <td className={`${TD} text-[var(--text-muted)]`}>{r.reference}</td>
                  {MARKS.map((i) => {
                    const v = num(r[`m${i}_mm`]);
                    return <td key={i} className={`${TD} text-right ${mmClass(v)}`}>{v == null ? "—" : v.toFixed(2)}</td>;
                  })}
                  <td className={`${TD} text-right`}>{deformCell(r.deform?.x)}</td>
                  <td className={`${TD} text-right`}>{deformCell(r.deform?.y)}</td>
                  <td className={`${TD} text-right`}>{r.deform?.radial == null ? "—" : `${sgn(r.deform.radial)}%`}</td>
                  <td className={`${TD} text-[var(--text-muted)]`}>{[r.mode, r.outcome].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && <CcdDetail r={detail} L={L} onClose={() => setDetail(null)} />}
    </section>
  );
}

function CcdDetail({ r, L, onClose }) {
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const d = r.deform || {};
  const deformBlock = (title, v) => (
    <div className="rounded-[8px] border border-[var(--border)] p-3">
      <div className="text-xs font-semibold">{title} — {v ? (v.diff >= 0 ? L("伸び", "Stretch") : L("縮み", "Shrinkage")) : "—"}</div>
      {v ? (
        <>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">{v.pce.toFixed(2)} → {v.est.toFixed(2)} mm</div>
          <div className={`text-lg tabular-nums ${mmClass(v.diff)}`}>{sgn(v.diff)} mm ({sgn(v.pct)}%)</div>
        </>
      ) : <div className="text-[11px] text-[var(--text-muted)]">{L("3 つ以上のマークが必要", "needs 3 or more marks")}</div>}
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="freya-card w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)] shadow-xl">
        <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-[var(--freya-blue)]">{r.id || "—"}</div>
            <div className="text-xs text-[var(--text-muted)]">{r.date} {r.time} · {r["背番号"]} · {r.machine} · {L("基準", "ref")} {r.reference}</div>
          </div>
          <button type="button" onClick={onClose} className="rounded-[6px] border border-[var(--border)] px-2 py-1 text-xs hover:bg-[var(--surface-hover)]">
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
          </button>
        </div>
        <div className="space-y-4 p-4 text-xs text-[var(--text-primary)]">
          <div>
            <div className="mb-1 font-semibold">{L("基準マークのずれ (実際の穴 − PCE)", "Reference mark deviation (real hole − PCE)")}</div>
            <table className="w-full tabular-nums">
              <thead className="text-[var(--text-muted)]">
                <tr><th className="text-left py-1">{L("マーク", "Mark")}</th><th className="text-right">ΔX</th><th className="text-right">ΔY</th><th className="text-right">{L("合計", "Total")}</th></tr>
              </thead>
              <tbody>
                {MARKS.map((i) => {
                  const dx = num(r[`m${i}_dx`]), dy = num(r[`m${i}_dy`]), mm = num(r[`m${i}_mm`]);
                  if (mm == null) return null;
                  return (
                    <tr key={i} className="border-t border-[var(--border)]">
                      <td className="py-1">{i}</td>
                      <td className={`text-right ${Math.abs(dx) >= 1.5 ? mmClass(dx) : ""}`}>{sgn(dx)}</td>
                      <td className={`text-right ${Math.abs(dy) >= 1.5 ? mmClass(dy) : ""}`}>{sgn(dy)}</td>
                      <td className={`text-right ${mmClass(mm)}`}>{mm.toFixed(2)} mm</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div>
            <div className="mb-1 font-semibold">{L("材料の変形", "Material deformation")}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {deformBlock(L("横方向 (X)", "Horizontal (X)"), d.x)}
              {deformBlock(L("縦方向 (Y)", "Vertical (Y)"), d.y)}
            </div>
            <div className="mt-2 flex justify-between rounded-[8px] border border-[var(--border)] p-3">
              <span className="font-semibold">{L("全体の放射方向の伸び", "Overall radial stretch")}</span>
              <span className="tabular-nums font-semibold">{d.radial == null ? "—" : `${sgn(d.radial)}%`}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[var(--text-muted)]">
            <span>{L("モード / 結果", "Mode / outcome")}</span><span className="text-right text-[var(--text-primary)]">{[r.mode, r.outcome].filter(Boolean).join(" · ")}</span>
            <span>PCE</span><span className="text-right text-[var(--text-primary)]">{r.pce || "—"}</span>
            <span>{L("切断チェック (倍率 X / Y)", "Cut check (scale X / Y)")}</span>
            <span className="text-right text-[var(--text-primary)] tabular-nums">{r.cut_scale_x ? `${r.cut_scale_x} / ${r.cut_scale_y} · median ${r.cut_median_mm} mm` : "—"}</span>
            <span>{L("送信", "Uploaded")}</span><span className="text-right text-[var(--text-primary)]">{r.uploadedAt ? new Date(r.uploadedAt).toLocaleString() : "—"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
