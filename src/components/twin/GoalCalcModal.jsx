import ModalShell from "../ModalShell";
import { formatNumber } from "./twinTheme";

/**
 * "Goal today" explained: pieces on the planned machines ÷ today's goal.
 * summary: DashboardPage summary (goal, goalPieces, goalPct, goalPlanned)
 * units:   machines / running pairs with their live pieces
 * data:    digital-twin payload (plannedMachines, goalItems, productionDate)
 */
export default function GoalCalcModal({ open, onClose, summary, units = [], data, isJa }) {
  if (!open) return null;
  const planned = new Set((data?.plannedMachines || []).map((x) => String(x).toUpperCase()));
  const hasPlan = planned.size > 0;
  const rows = units
    .map((u) => ({
      ...u,
      counted: !hasPlan || u.ids.some((id) => planned.has(String(id).toUpperCase())),
    }))
    .sort((a, b) => Number(b.counted) - Number(a.counted) || (b.pieces || 0) - (a.pieces || 0));
  const counted = rows.filter((r) => r.counted);
  const left = rows.filter((r) => !r.counted);
  const leftPieces = left.reduce((s, r) => s + (r.pieces || 0), 0);
  const goalItems = data?.goalItems || [];
  const goalSum = goalItems.reduce((s, g) => s + (g.target || 0), 0);
  const short = (id) => String(id).replace(/^OZ/i, "");

  const th = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]";
  const td = "px-3 py-1.5 text-[13px] text-[var(--text-primary)]";
  const num = "px-3 py-1.5 text-[13px] text-right tabular-nums";

  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="max-w-3xl"
      eyebrow={isJa ? "本日の目標達成率" : "Goal today"}
      title={isJa ? "この数字の計算方法" : "How this number is calculated"}
      subtitle={data?.productionDate ? `${data.productionDate}` : undefined}
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-6">
        {/* Formula */}
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[var(--text-primary)]">
            <span className="text-[13px] text-[var(--text-muted)]">{isJa ? "計画の設備の生産数" : "Pieces on planned machines"}</span>
            <b className="text-xl tabular-nums">{formatNumber(summary.goalPieces)}</b>
            <span className="text-[var(--text-muted)]">÷</span>
            <span className="text-[13px] text-[var(--text-muted)]">{isJa ? "本日の目標" : "Today's goal"}</span>
            <b className="text-xl tabular-nums">{formatNumber(summary.goal)}</b>
            <span className="text-[var(--text-muted)]">=</span>
            <b className="text-2xl tabular-nums text-[#a855f7]">{summary.goalPct == null ? "—" : `${summary.goalPct}%`}</b>
          </div>
          <p className="mt-2 text-[12px] text-[var(--text-muted)]">
            {hasPlan
              ? isJa
                ? "生産数は本日の生産計画に入っている設備のみを数えます（ペア設備はどちらかが計画に入っていれば数えます）。生産数はサイクルカウンターからのライブの見込み値です。"
                : "Only machines in today's production plan are counted (a running pair counts when either machine is in the plan). Pieces are live estimates from the cycle counters."
              : isJa
                ? "本日の生産計画に設備が入っていないため、すべての設備を数えています。"
                : "Today's production plan has no machines, so every machine is counted."}
          </p>
        </div>

        {/* Pieces */}
        <section>
          <h4 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">
            {isJa ? "① 生産数（設備ごと）" : "1. Pieces by machine"}
          </h4>
          <div className="overflow-hidden rounded-[10px] border border-[var(--border)]">
            <table className="w-full">
              <thead className="bg-[var(--surface)]">
                <tr>
                  <th className={th}>{isJa ? "設備" : "Machine"}</th>
                  <th className={th}>{isJa ? "背番号" : "Part"}</th>
                  <th className={`${th} text-right`}>{isJa ? "生産数" : "Pieces"}</th>
                  <th className={th}>{isJa ? "計算に" : "In the %"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`border-t border-[var(--border)] ${r.counted ? "" : "opacity-50"}`}>
                    <td className={td}>{r.label}</td>
                    <td className={td}>{r.sebanggo || "—"}</td>
                    <td className={num}>{formatNumber(r.pieces || 0)}</td>
                    <td className={td}>
                      {r.counted
                        ? isJa ? "含む" : "counted"
                        : isJa ? "計画外のため除外" : "not in plan, left out"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[var(--surface)]">
                <tr className="border-t border-[var(--border)] font-semibold">
                  <td className={td} colSpan={2}>{isJa ? `合計（${counted.length}台／ペア）` : `Total (${counted.length} machines / pairs)`}</td>
                  <td className={num}>{formatNumber(summary.goalPieces)}</td>
                  <td className={`${td} font-normal text-[var(--text-muted)]`}>
                    {left.length ? (isJa ? `除外 ${formatNumber(leftPieces)}個` : `${formatNumber(leftPieces)} left out`) : ""}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Goal */}
        <section>
          <h4 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">
            {isJa ? "② 本日の目標（生産目標の合計）" : "2. Today's goal (sum of production goals)"}
          </h4>
          {goalItems.length === 0 ? (
            <p className="text-[13px] text-[var(--text-muted)]">{isJa ? "本日の生産目標はありません" : "No production goals today"}</p>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface)]">
                  <tr>
                    <th className={th}>{isJa ? "背番号" : "Part"}</th>
                    <th className={th}>{isJa ? "品番" : "Part no."}</th>
                    <th className={th}>{isJa ? "計画の設備" : "Planned on"}</th>
                    <th className={`${th} text-right`}>{isJa ? "目標" : "Goal"}</th>
                  </tr>
                </thead>
                <tbody>
                  {goalItems.map((g, i) => (
                    <tr key={`${g.背番号}-${i}`} className="border-t border-[var(--border)]">
                      <td className={td}>{g.背番号 || "—"}</td>
                      <td className={`${td} text-[var(--text-muted)]`}>{g.品番 || "—"}</td>
                      <td className={td}>
                        {g.machines?.length
                          ? g.machines.map((m) => m.equipment.split(",").map(short).join(" ⇄ ")).join(" / ")
                          : <span className="text-[var(--text-muted)]">{isJa ? "未計画" : "not scheduled"}</span>}
                      </td>
                      <td className={num}>{formatNumber(g.target)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[var(--surface)]">
                  <tr className="border-t border-[var(--border)] font-semibold">
                    <td className={td} colSpan={3}>{isJa ? `合計（${goalItems.length}件）` : `Total (${goalItems.length} goals)`}</td>
                    <td className={num}>{formatNumber(goalSum)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      </div>
    </ModalShell>
  );
}
