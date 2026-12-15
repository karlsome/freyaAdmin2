import { useEffect, useState } from "react";
import ModalShell from "../ModalShell";
import { query } from "../../services/api";

// The records behind one cell of a Space view table: a day cell (Daily mode) or a
// Total cell (the whole date range). Same
// match the server sums for that cell, so the list adds up to the number clicked.
// A row opens the shared record detail (RecordDetailModal / FirstFactoryDetailModal)
// through onOpenRecord.

const num = (v) => (v == null || v === "" ? "—" : (Number(v) || 0).toLocaleString());
const toNum = (v) => Number(v) || 0;
const isApproved = (r) => r.approvalStatus && !/pending|reject/i.test(r.approvalStatus);
// SRSDB keeps NG in SRS_Total_NG (the server takes the larger of the two)
const ngOf = (r) => Math.max(toNum(r.SRS_Total_NG), toNum(r.Total_NG));
const metersOf = (r) => toNum(r.meters ?? r.rollMeters);
const hhmm = (v) => {
  if (!v) return "";
  if (/^\d{1,2}:\d{2}/.test(String(v))) return String(v).slice(0, 5);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const md = (s) => (s && s.length >= 10 ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : "");

// target: { factory, process, processLabel, sebanggo, hinban, labelHinban, psa, anyFactory
//           (Required vs made: the part's press records from every factory),
//           date (one day) | from + to (a range, for a Total cell) }
export default function DayRecordsModal({ target, isJa, onClose, onOpenRecord }) {
  const L = (en, ja) => (isJa ? ja : en);
  const { psa } = target;
  const isRange = !target.date;
  const dateMatch = isRange ? { $gte: target.from, $lte: target.to } : target.date;
  const key = JSON.stringify(target);
  const [state, setState] = useState({ key: "", records: [], error: "" });
  const loading = state.key !== key;

  useEffect(() => {
    let alive = true;
    const req = psa
      ? query("submittedDB", "firstFactoryProduction", { hinban: target.hinban ?? null, date: dateMatch }, { sort: { date: 1, startEpoch: 1 }, limit: 2000 })
      : query(
          "submittedDB",
          target.process,
          { ...(target.anyFactory ? {} : { 工場: target.factory }), 背番号: target.sebanggo ?? null, 品番: target.hinban ?? null, Date: dateMatch },
          { sort: { Date: 1, Time_start: 1 }, limit: 2000 }
        );
    req
      .then((list) => alive && setState({ key, records: Array.isArray(list) ? list : [], error: "" }))
      .catch((e) => alive && setState({ key, records: [], error: e.message || "Failed to load" }));
    return () => {
      alive = false;
    };
    // target is captured by key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const records = state.records;
  const sum = psa
    ? { rolls: records.length, completed: records.filter((r) => r.status === "completed").length, meters: Math.round(records.reduce((s, r) => s + metersOf(r), 0) * 10) / 10 }
    : { total: records.reduce((s, r) => s + toNum(r.Total), 0), ng: records.reduce((s, r) => s + ngOf(r), 0) };
  const rate = !psa && sum.total > 0 ? (sum.ng / sum.total) * 100 : 0;

  const tiles = psa
    ? [
        [L("Rolls", "ロール"), num(sum.rolls)],
        [L("Completed", "完了"), num(sum.completed)],
        [L("Meters", "メートル"), `${num(sum.meters)} m`],
      ]
    : [
        [L("Records", "レコード"), num(records.length)],
        [L("Total", "数量"), num(sum.total)],
        ["NG", num(sum.ng)],
        [L("Rate", "不良率"), `${rate.toFixed(2)}%`],
      ];

  const baseHead = psa
    ? [L("Roll", "ロール"), L("Lot", "ロット"), L("Machine", "設備"), L("Worker", "作業者"), L("Time", "時間"), "m", L("Status", "状態")]
    : [L("Machine", "設備"), L("Worker", "作業者"), L("Time", "時間"), L("Qty", "数量"), "NG", L("Approval", "承認")];
  const head = isRange ? [L("Date", "日付"), ...baseHead] : baseHead;
  const shift = isRange ? 1 : 0;
  const numCols = new Set((psa ? [5] : [3, 4]).map((i) => i + shift));
  const cell = "px-2.5 py-2 border-b border-[var(--border)] whitespace-nowrap";

  const title = psa
    ? `${target.hinban || "—"}${target.labelHinban ? ` (${target.labelHinban})` : ""}`
    : `${target.sebanggo || "—"} · ${target.hinban || "—"}`;

  return (
    <ModalShell
      open
      onClose={onClose}
      eyebrow={`${target.factory} · ${target.processLabel}`}
      title={title}
      subtitle={
        isRange
          ? target.from === target.to
            ? L(`Records on ${md(target.from)} that make up this total`, `${md(target.from)} の内訳（合計を構成するレコード）`)
            : L(`Records ${md(target.from)}–${md(target.to)} that make up this total`, `${md(target.from)}〜${md(target.to)} の内訳（合計を構成するレコード）`)
          : L(`Records on ${md(target.date)} that make up this number`, `${md(target.date)} の内訳（この数字を構成するレコード）`)
      }
      maxWidth="max-w-4xl"
      zIndex="z-[60]"
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-5">
        {state.error && !loading ? (
          <p className="text-sm text-[var(--status-defect)]">{state.error}</p>
        ) : loading ? (
          <div className="space-y-3">
            <div className="h-20 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
            <div className="h-40 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
          </div>
        ) : (
          <>
            <div className={`grid grid-cols-2 gap-3 ${psa ? "md:grid-cols-3" : "md:grid-cols-4"}`}>
              {tiles.map(([label, value]) => (
                <div key={label} className="freya-card p-4">
                  <div className="freya-label">{label}</div>
                  <div className="freya-tabular mt-1.5 text-[24px] font-bold text-[var(--text-primary)]">{value}</div>
                </div>
              ))}
            </div>

            <section className="freya-card p-4 space-y-2 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{L("Records", "レコード")}</h3>
                {records.length > 0 && (
                  <span className="text-[12px] text-[var(--text-muted)]">{L("Click a row to open the submitted data", "行をクリックで提出データを表示")}</span>
                )}
              </div>
              {records.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">{L("No records", "レコードはありません")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr>
                        {head.map((h, i) => (
                          <th
                            key={h}
                            scope="col"
                            className={`px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] border-b border-[var(--border)] whitespace-nowrap ${numCols.has(i) ? "text-right" : "text-left"}`}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((r) => {
                        const open = () => onOpenRecord(r);
                        return (
                          <tr
                            key={String(r._id)}
                            tabIndex={0}
                            onClick={open}
                            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open()}
                            className="cursor-pointer hover:bg-[var(--surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)]"
                          >
                            {isRange && <td className={`${cell} freya-tabular`}>{md(String((psa ? r.date : r.Date) || "")) || "—"}</td>}
                            {psa ? (
                              <>
                                <td className={`${cell} freya-tabular`}>{r.rollIndex != null ? `${r.rollIndex}${r.totalRolls ? ` / ${r.totalRolls}` : ""}` : "—"}</td>
                                <td className={cell}>{r.lotNo || "—"}</td>
                                <td className={cell}>{r.machine || "—"}</td>
                                <td className={cell}>{r.worker || "—"}</td>
                                <td className={`${cell} freya-tabular`}>{hhmm(r.actualStartTime || r.startedAt) || "—"}–{hhmm(r.actualEndTime || r.completedAt)}</td>
                                <td className={`${cell} freya-tabular text-right`}>{num(metersOf(r))}</td>
                                <td className={cell}>
                                  <span className={`freya-badge ${r.status === "completed" ? "freya-badge-normal" : "freya-badge-warning"}`}>{r.status || "—"}</span>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className={cell}>{target.anyFactory && r["工場"] && r["工場"] !== target.factory ? `${r["工場"]} · ` : ""}{r["設備"] || "—"}</td>
                                <td className={cell}>{r.Worker_Name || "—"}</td>
                                <td className={`${cell} freya-tabular`}>{r.Time_start || "—"}–{r.Time_end || ""}</td>
                                <td className={`${cell} freya-tabular text-right font-semibold text-[var(--text-primary)]`}>{num(r.Total)}</td>
                                <td className={`${cell} freya-tabular text-right ${ngOf(r) > 0 ? "text-error font-bold" : "text-[var(--text-muted)]"}`}>{num(ngOf(r))}</td>
                                <td className={cell}>
                                  {isApproved(r) ? (
                                    <span className="freya-badge freya-badge-normal">{L("Approved", "承認済")}</span>
                                  ) : (
                                    <span className="freya-badge freya-badge-warning">{L("Waiting", "承認待ち")}</span>
                                  )}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="font-bold text-[var(--text-primary)]">
                        {psa ? (
                          <>
                            <td className="px-2.5 py-2" colSpan={5 + shift}>{L("Total", "合計")}</td>
                            <td className="px-2.5 py-2 freya-tabular text-right">{num(sum.meters)}</td>
                            <td className="px-2.5 py-2" />
                          </>
                        ) : (
                          <>
                            <td className="px-2.5 py-2" colSpan={3 + shift}>{L("Total", "合計")}</td>
                            <td className="px-2.5 py-2 freya-tabular text-right">{num(sum.total)}</td>
                            <td className={`px-2.5 py-2 freya-tabular text-right ${sum.ng > 0 ? "text-error" : ""}`}>{num(sum.ng)}</td>
                            <td className="px-2.5 py-2" />
                          </>
                        )}
                      </tr>
                    </tfoot>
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
