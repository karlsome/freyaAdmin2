import { useEffect, useState } from "react";
import ModalShell from "../ModalShell";
import { fetchTrendDay } from "../../services/api";
import { fmtNum, fmtPct, fmtUnit, fmtWait, md } from "../../utils/dailyReportText";

const cellCls = "freya-tabular px-2.5 py-1.5 border-b border-[var(--border)] whitespace-nowrap text-[var(--text-primary)]";
const headCls = "text-left px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] border-b border-[var(--border)] whitespace-nowrap";

/** One bar of a card's trend chart: the records (or stop calls) that make up that day's value. */
export default function TrendDayModal({ date, findingId, day, title, isJa, onClose, onOpenRecord }) {
  const L = (en, ja) => (isJa ? ja : en);
  const key = `${date}|${findingId}|${day}`;
  const [state, setState] = useState({ key: "", data: null, error: "" });
  const loading = state.key !== key;

  useEffect(() => {
    let alive = true;
    fetchTrendDay(date, findingId, day)
      .then((data) => alive && setState({ key, data, error: "" }))
      .catch((e) => alive && setState({ key, data: null, error: e.message || "Failed to load" }));
    return () => {
      alive = false;
    };
  }, [key, date, findingId, day]);

  const d = state.data;
  let tile = null;
  let explain = "";
  let head = [];
  let rows = [];

  if (d) {
    const recs = d.records || [];
    if (d.method === "rate") {
      tile = { value: fmtPct(d.value), formula: `${fmtNum(d.ng, 0)} NG ÷ ${fmtNum(d.qty, 0)} ${L("pcs", "個")} = ${fmtPct(d.value)}` };
      explain = L(
        `All NG on this day divided by all pieces on this day, across the ${d.n} records below.`,
        `この日の不良数の合計 ÷ この日の数量の合計（下の${d.n}件）。`
      );
      head = [L("Start", "開始"), "背番号", L("Machine", "設備"), L("Worker", "作業者"), "NG", L("Qty", "数量"), "NG %"];
      rows = recs.map((r) => ({ r, cells: [r.start, r.seban, r.machine, r.worker, fmtNum(r.ng, 0), fmtNum(r.qty, 0), fmtPct(r.qty ? (100 * r.ng) / r.qty : null)] }));
    } else if (d.method === "median") {
      tile = { value: fmtUnit(d.value, "s"), formula: d.n === 1 ? L("only 1 run", "1件のみ") : L(`middle of ${d.n} runs`, `${d.n}件の中央値`) };
      explain = L(
        "The middle cycle time (median) of this day's runs, so one odd run doesn't move it. Highlighted = the middle value.",
        "この日のロットのサイクルタイムの中央値（外れ値に左右されません）。色付き＝中央値。"
      );
      const sorted = [...recs].sort((a, b) => a.ct - b.ct);
      const mid = new Set(sorted.length % 2 ? [sorted[Math.floor(sorted.length / 2)]] : [sorted[sorted.length / 2 - 1], sorted[sorted.length / 2]]);
      head = [L("Start", "開始"), L("Worker", "作業者"), L("Qty", "数量"), L("Cycle", "サイクル")];
      rows = sorted.map((r) => ({ r, mid: mid.has(r), cells: [r.start, r.worker, fmtNum(r.qty, 0), fmtUnit(r.ct, "s")] }));
    } else if (d.method === "sum") {
      tile = { value: fmtNum(d.value, 0), formula: L(`${d.n} records added up`, `${d.n}件の合計`) };
      explain = L("Pieces on every record of this day, added together.", "この日の全レコードの数量を合計。");
      head = [L("Start", "開始"), "背番号", L("Machine", "設備"), L("Worker", "作業者"), L("Qty", "数量")];
      rows = recs.map((r) => ({ r, cells: [r.start, r.seban, r.machine, r.worker, fmtNum(r.qty, 0)] }));
    } else if (d.method === "events") {
      tile = { value: fmtNum(d.value, 0), formula: L("stop calls counted", "ストップコール件数") };
      explain = L("Each stop call on this day is counted once. Console / script unlocks are not counted.", "この日のストップコールを1件ずつ数えます。コンソール／スクリプトによる解除は数えません。");
      head = [L("Called", "呼出"), L("Arrived", "到着"), L("Leader", "リーダー"), L("Machine", "設備"), "背番号", L("Wait", "待ち")];
      rows = (d.events || []).map((e) => ({ r: e, cells: [e.calledAt, e.arrivedAt, e.leader, e.machine, e.seban, fmtWait(e.wait)] }));
    }
  }

  return (
    <ModalShell
      open
      onClose={onClose}
      eyebrow={L("How this day was worked out", "この日の計算内訳")}
      title={`${md(day)} · ${title}`}
      maxWidth="max-w-4xl"
      align="start"
      zIndex="z-[70]"
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-4">
        {state.error && !loading ? (
          <p className="text-sm text-[var(--status-defect)]">{state.error}</p>
        ) : loading || !d ? (
          <div className="space-y-3">
            <div className="h-20 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
            <div className="h-40 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
          </div>
        ) : (
          <>
            <div className="freya-card p-4">
              <div className="freya-label">{md(day)}</div>
              <div className="freya-tabular mt-1.5 text-[26px] font-bold leading-none text-[var(--text-primary)]">{tile?.value}</div>
              {tile?.formula && <div className="freya-tabular mt-2 text-[12px] text-[var(--text-secondary)]">{tile.formula}</div>}
            </div>
            <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">{explain}</p>
            <section className="freya-card p-4 space-y-2 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{d.method === "events" ? L("Stop calls", "ストップコール") : L("Records", "レコード")}</h3>
                {rows.length > 0 && <span className="text-[12px] text-[var(--text-muted)]">{L("Click a row to open the record", "行をクリックで詳細")}</span>}
              </div>
              {rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">{L("Nothing on this day", "この日はありません")}</p>
              ) : (
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead className="sticky top-0 bg-[var(--surface-raised)]">
                      <tr>
                        {head.map((h) => (
                          <th key={h} scope="col" className={headCls}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, i) => (
                        <tr
                          key={i}
                          tabIndex={0}
                          onClick={() => onOpenRecord(row.r.record)}
                          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpenRecord(row.r.record)}
                          className={`cursor-pointer hover:bg-[var(--surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)] ${row.mid ? "bg-[var(--freya-blue-subtle)] font-semibold" : ""}`}
                        >
                          {row.cells.map((v, j) => (
                            <td key={j} className={cellCls}>{v ?? "—"}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </ModalShell>
  );
}
