import { useState } from "react";
import ModalShell from "../ModalShell";
import RecordDetailModal from "../RecordDetailModal";
import { fetchRecordByKey } from "../../services/api";
import { formatNumber } from "./twinTheme";
import { unitMadeParts } from "./unitMade";

/**
 * What one machine / pair "made" today, as the dashboard counts it:
 *   submitted runs (pressDB, pieces incl. NG) + the run in progress (cycle counter x pcs per cycle).
 *   A pair counts its submitted runs once and the in-progress pieces of both machines.
 * row:  GoalCalcModal row (a twinUnits unit: id, ids, label, together, pieces)
 * data: digital-twin payload (machines[].completedRuns / pair.completedRuns / activeRun, factory, productionDate)
 */
export default function MadeBreakdownModal({ row, data, isJa, onClose }) {
  const [record, setRecord] = useState(null);
  const [notice, setNotice] = useState("");
  if (!row) return null;

  const byId = Object.fromEntries((data?.machines || []).map((m) => [m.id, m]));
  // other = machines with no submitted run and no live run yet, counted from today's cycles only
  const { runs, active, submitted: submittedPieces, live: activePieces, other, total } = unitMadeParts(row, byId);
  const short = (id) => String(id).replace(/^OZ/i, "");
  const runsNg = runs.reduce((sum, r) => sum + (Number(r.ng) || 0), 0);
  const liveCycles = active.reduce((sum, a) => sum + (Number(a.run.shots) || 0), 0);

  async function openRun(run) {
    setNotice("");
    const rec = await fetchRecordByKey("Press", { 工場: data?.factory, Date: data?.productionDate, Time_start: run.start, 品番: run.hinban });
    if (rec) setRecord(rec);
    else setNotice(isJa ? `${run.sebanggo} の提出記録が見つかりません` : `Could not find the submitted record for ${run.sebanggo}`);
  }

  const th = "px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] whitespace-nowrap";
  const td = "border-t border-[var(--border)] px-3 py-2";
  const num = `${td} text-right font-mono freya-tabular`;
  const box = "overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)]";

  return (
    <>
      <ModalShell
        open
        onClose={onClose}
        zIndex="z-[60]"
        maxWidth="max-w-2xl"
        eyebrow={isJa ? "実績の内訳" : "What was made"}
        title={row.fullLabel || row.label}
        subtitle={data?.productionDate || undefined}
      >
        <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{isJa ? "提出済み" : "Submitted"}</div>
              <div className="mt-0.5 font-mono freya-tabular text-lg font-bold text-emerald-600 dark:text-emerald-400">{formatNumber(submittedPieces)}</div>
            </div>
            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{isJa ? "生産中" : "In progress"}</div>
              <div className="mt-0.5 font-mono freya-tabular text-lg font-bold text-amber-600 dark:text-amber-400">{formatNumber(activePieces + other)}</div>
            </div>
            <div className="rounded-[8px] border border-[var(--freya-blue)]/30 bg-[var(--freya-blue)]/5 px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--freya-blue)]">{isJa ? "実績（合計）" : "Made (total)"}</div>
              <div className="mt-0.5 font-mono freya-tabular text-lg font-bold text-[var(--freya-blue)]">{formatNumber(total)}</div>
            </div>
          </div>

          <section>
            <h4 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">{isJa ? "提出済み" : "Submitted"}</h4>
            {runs.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)]">{isJa ? "本日はまだ提出がありません" : "Nothing submitted yet today"}</p>
            ) : (
              <div className={box}>
                <table className="min-w-full text-xs">
                  <thead className="bg-[var(--surface-subtle)]">
                    <tr>
                      <th className={th}>{isJa ? "背番号" : "Part"}</th>
                      <th className={th}>{isJa ? "時間" : "Time"}</th>
                      <th className={th}>{isJa ? "作業者" : "Operator"}</th>
                      <th className={`${th} text-right`}>{isJa ? "生産数" : "Pieces"}</th>
                      <th className={`${th} text-right`}>NG</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r, i) => (
                      <tr
                        key={`${r.sebanggo}-${r.start}-${i}`}
                        onClick={() => openRun(r)}
                        title={isJa ? "提出記録を表示" : "View the submitted record"}
                        className="cursor-pointer hover:bg-emerald-500/10"
                      >
                        <td className={`${td} font-mono font-semibold text-[var(--text-primary)]`}>{r.sebanggo || "—"}</td>
                        <td className={`${td} whitespace-nowrap text-[var(--text-secondary)]`}>{r.start}–{r.end}</td>
                        <td className={`${td} text-[var(--text-primary)]`}>{r.worker || "—"}</td>
                        <td className={`${num} font-semibold text-emerald-600 dark:text-emerald-400`}>{formatNumber(r.pieces || 0)}</td>
                        <td className={`${num} ${r.ng ? "text-red-600 dark:text-red-400" : "text-[var(--text-muted)]"}`}>{formatNumber(r.ng || 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[var(--surface-subtle)]">
                    <tr className="font-semibold">
                      <td className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]" colSpan={3}>
                        {isJa ? `合計（${runs.length}件）` : `Total (${runs.length} runs)`}
                      </td>
                      <td className="px-3 py-2 text-right font-mono freya-tabular font-bold text-emerald-600 dark:text-emerald-400">{formatNumber(submittedPieces)}</td>
                      <td className={`px-3 py-2 text-right font-mono freya-tabular font-bold ${runsNg ? "text-red-600 dark:text-red-400" : "text-[var(--text-muted)]"}`}>{formatNumber(runsNg)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <section>
            <h4 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">{isJa ? "生産中（まだ提出されていない）" : "In progress (not submitted yet)"}</h4>
            {active.length === 0 && other === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)]">{isJa ? "いま生産中の作業はありません" : "Nothing running right now"}</p>
            ) : (
              <div className={box}>
                <table className="min-w-full text-xs">
                  <thead className="bg-[var(--surface-subtle)]">
                    <tr>
                      <th className={th}>{isJa ? "設備" : "Machine"}</th>
                      <th className={th}>{isJa ? "背番号" : "Part"}</th>
                      <th className={th}>{isJa ? "開始" : "Started"}</th>
                      <th className={th}>{isJa ? "作業者" : "Operator"}</th>
                      <th className={`${th} text-right`}>{isJa ? "サイクル" : "Cycles"}</th>
                      <th className={`${th} text-right`}>{isJa ? "生産数" : "Pieces"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {active.map((a) => (
                      <tr key={a.machine}>
                        <td className={`${td} whitespace-nowrap text-[var(--text-primary)]`}>{short(a.machine)}</td>
                        <td className={`${td} font-mono font-semibold text-[var(--text-primary)]`}>{a.run.sebanggo || "—"}</td>
                        <td className={`${td} whitespace-nowrap text-[var(--text-secondary)]`}>{a.run.start || "—"}</td>
                        <td className={`${td} text-[var(--text-primary)]`}>{a.run.worker || "—"}</td>
                        <td className={`${num} text-[var(--text-secondary)]`}>{formatNumber(a.run.shots || 0)}</td>
                        <td className={`${num} font-semibold text-amber-600 dark:text-amber-400`}>{formatNumber(a.run.pieces || 0)}</td>
                      </tr>
                    ))}
                    {other > 0 && (
                      <tr>
                        <td className={`${td} text-[var(--text-secondary)]`} colSpan={5}>
                          {isJa ? "本日のサイクル数から計算（作業の記録なし）" : "From today's cycle count (no run logged)"}
                        </td>
                        <td className={`${num} font-semibold text-amber-600 dark:text-amber-400`}>{formatNumber(other)}</td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot className="bg-[var(--surface-subtle)]">
                    <tr className="font-semibold">
                      <td className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]" colSpan={4}>
                        {isJa ? "合計" : "Total"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono freya-tabular font-bold text-[var(--text-secondary)]">{formatNumber(liveCycles)}</td>
                      <td className="px-3 py-2 text-right font-mono freya-tabular font-bold text-amber-600 dark:text-amber-400">{formatNumber(activePieces + other)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <p className="text-[12px] text-[var(--text-muted)]">
            {isJa
              ? "生産数は不良（NG）を含みます。生産中の数はサイクルカウンター × 取り数の見込み値で、提出すると提出済みに移ります。"
              : "Pieces include NG. In-progress pieces are estimates (cycle counter × pieces per cycle) and move to Submitted when the run is submitted."}
          </p>
          {notice ? <p className="text-xs text-[var(--status-danger)]">{notice}</p> : null}
        </div>
      </ModalShell>
      {record ? <RecordDetailModal record={record} processName="Press" zIndex="z-[70]" onClose={() => setRecord(null)} /> : null}
    </>
  );
}
