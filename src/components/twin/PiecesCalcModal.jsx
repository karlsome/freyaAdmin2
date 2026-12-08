import { useState } from "react";
import ModalShell from "../ModalShell";
import MadeBreakdownModal from "./MadeBreakdownModal";
import { unitMadeParts } from "./unitMade";
import { formatNumber } from "./twinTheme";

/**
 * "Pieces today" explained: every machine / running pair on the floor (planned or not), submitted + in progress.
 * Clicking a total opens that machine's runs (MadeBreakdownModal).
 * units: twinUnits units (pairs counted once), data: digital-twin payload
 */
export default function PiecesCalcModal({ open, onClose, total, units = [], data, isJa }) {
  const [madeRow, setMadeRow] = useState(null);
  if (!open) return null;

  const byId = Object.fromEntries((data?.machines || []).map((m) => [m.id, m]));
  const rows = units
    .map((u) => ({ ...u, made: unitMadeParts(u, byId) }))
    .filter((r) => r.made.total > 0)
    .sort((a, b) => b.made.total - a.made.total);
  const idle = units.length - rows.length;
  const sum = rows.reduce(
    (acc, r) => ({ submitted: acc.submitted + r.made.submitted, live: acc.live + r.made.live + r.made.other }),
    { submitted: 0, live: 0 }
  );

  const tile = "rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2";
  const tileLabel = "text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]";
  const tileValue = "mt-0.5 font-mono freya-tabular text-lg font-bold";
  const th = "px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] whitespace-nowrap";
  const td = "border-t border-[var(--border)] px-3 py-2.5";
  const num = `${td} text-right font-mono freya-tabular`;

  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="max-w-3xl"
      eyebrow={isJa ? "本日の生産数" : "Pieces today"}
      title={isJa ? "この数字の内訳" : "What makes up this number"}
      subtitle={data?.productionDate || undefined}
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <div className={tile}>
            <div className={tileLabel}>{isJa ? "提出済み" : "Submitted"}</div>
            <div className={`${tileValue} text-emerald-600 dark:text-emerald-400`}>{formatNumber(sum.submitted)}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{isJa ? "提出された作業" : "Runs already submitted"}</div>
          </div>
          <div className={tile}>
            <div className={tileLabel}>{isJa ? "生産中" : "In progress"}</div>
            <div className={`${tileValue} text-amber-600 dark:text-amber-400`}>{formatNumber(sum.live)}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{isJa ? "まだ提出されていない" : "Not submitted yet"}</div>
          </div>
          <div className={`${tile} border-[var(--freya-blue)]/30 bg-[var(--freya-blue)]/5`}>
            <div className={`${tileLabel} text-[var(--freya-blue)]`}>{isJa ? "本日の生産数" : "Pieces today"}</div>
            <div className={`${tileValue} text-[var(--freya-blue)]`}>{formatNumber(total)}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{isJa ? "提出済み ＋ 生産中" : "Submitted + in progress"}</div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
          <table className="min-w-full text-xs">
            <thead className="bg-[var(--surface-subtle)]">
              <tr>
                <th className={th}>{isJa ? "設備" : "Equipment"}</th>
                <th className={th}>{isJa ? "生産中の背番号" : "Running now"}</th>
                <th className={`${th} text-right`}>{isJa ? "提出済み" : "Submitted"}</th>
                <th className={`${th} text-right`}>{isJa ? "生産中" : "In progress"}</th>
                <th className={`${th} text-right`}>{isJa ? "合計" : "Total"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--surface-hover)]">
                  <td className={`${td} font-semibold text-[var(--text-primary)] whitespace-nowrap`}>{r.label}</td>
                  <td className={`${td} font-mono text-[var(--text-primary)]`}>{r.sebanggo || <span className="text-[var(--text-muted)]">—</span>}</td>
                  <td className={`${num} text-emerald-600 dark:text-emerald-400`}>{r.made.submitted ? formatNumber(r.made.submitted) : "—"}</td>
                  <td className={`${num} text-amber-600 dark:text-amber-400`}>{r.made.live + r.made.other ? formatNumber(r.made.live + r.made.other) : "—"}</td>
                  <td className={`${td} text-right`}>
                    <button
                      type="button"
                      onClick={() => setMadeRow(r)}
                      title={isJa ? "提出済み・生産中の内訳を表示" : "Show submitted and in-progress"}
                      className="cursor-pointer rounded-[4px] px-1.5 py-0.5 -mx-1.5 font-mono font-bold text-[var(--freya-blue)] freya-tabular underline decoration-dotted underline-offset-4 hover:bg-[var(--freya-blue)]/10"
                    >
                      {formatNumber(r.made.total)}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[var(--surface-subtle)]">
              <tr>
                <td colSpan={2} className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                  {isJa ? `合計（${rows.length}台／ペア）` : `Total (${rows.length} machines / pairs)`}
                </td>
                <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">{formatNumber(sum.submitted)}</td>
                <td className="px-3 py-2 text-right font-mono font-semibold text-amber-600 dark:text-amber-400">{formatNumber(sum.live)}</td>
                <td className="px-3 py-2 text-right font-mono font-bold text-[var(--freya-blue)] freya-tabular">{formatNumber(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <p className="text-[12px] text-[var(--text-muted)]">
          {isJa
            ? `工場のすべての設備を数えます（計画外の設備も含む）。ペアで動いている設備は1行で、生産数は二重に数えません。生産数は不良（NG）を含み、生産中の数はサイクルカウンター × 取り数の見込み値です。${idle ? `本日まだ生産のない設備 ${idle}台は表示していません。` : ""}`
            : `Every machine on the floor is counted, planned or not. Machines running as a pair are one row, so their pieces are not counted twice. Pieces include NG; in-progress pieces are estimates (cycle counter × pieces per cycle).${idle ? ` ${idle} machine(s) with no output today are not shown.` : ""}`}
        </p>
      </div>
      {madeRow ? <MadeBreakdownModal row={madeRow} data={data} isJa={isJa} onClose={() => setMadeRow(null)} /> : null}
    </ModalShell>
  );
}
