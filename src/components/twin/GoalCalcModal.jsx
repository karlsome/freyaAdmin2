import { useState } from "react";
import ModalShell from "../ModalShell";
import RecordDetailModal from "../RecordDetailModal";
import MadeBreakdownModal from "./MadeBreakdownModal";
import { fetchRecordByKey } from "../../services/api";
import { formatNumber } from "./twinTheme";

/**
 * "Goal today" explained, laid out like Factory Status › Production status:
 * three tiles (goal / made / %), then one row per machine with what the plan put on it and what it made.
 * summary: DashboardPage summary (goal, goalPieces, goalPct)
 * units:   machines / running pairs with their live pieces
 * data:    digital-twin payload (plannedMachines, goalItems, productionDate)
 */
export default function GoalCalcModal({ open, onClose, summary, units = [], data, isJa }) {
  const [madeRow, setMadeRow] = useState(null);
  const [runPick, setRunPick] = useState(null); // { serial, runs } when a part was submitted in more than one run
  const [record, setRecord] = useState(null);
  const [notice, setNotice] = useState("");
  if (!open) return null;
  const planned = new Set((data?.plannedMachines || []).map((x) => String(x).toUpperCase()));
  const hasPlan = planned.size > 0;
  const goalItems = data?.goalItems || [];

  // What the plan put on each machine / pair. Each planned item goes to ONE row: the row with the plan's first
  // machine, else any row with one of its machines (the floor pair can differ from the planned pair).
  const unitIds = units.map((u) => u.ids.map((id) => String(id).toUpperCase()));
  const itemsByUnit = units.map(() => []);
  goalItems.forEach((g) => (g.machines || []).forEach((m) => {
    const eq = String(m.equipment).split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
    let at = unitIds.findIndex((ids) => ids.includes(eq[0]));
    if (at < 0) at = unitIds.findIndex((ids) => eq.some((id) => ids.includes(id)));
    if (at >= 0) itemsByUnit[at].push({ serial: g.背番号, quantity: m.quantity });
  }));
  const rows = units
    .map((u, index) => {
      const ids = unitIds[index];
      const items = itemsByUnit[index];
      const plannedTotal = items.reduce((s, x) => s + (x.quantity || 0), 0);
      return {
        ...u,
        items,
        plannedTotal,
        counted: !hasPlan || ids.some((id) => planned.has(id)),
      };
    })
    .sort((a, b) => Number(b.counted) - Number(a.counted) || (b.pieces || 0) - (a.pieces || 0));
  // Made per 背番号 (whole factory, a pair's submitted runs once): submitted pressDB pieces + the run in progress now
  const byId = Object.fromEntries((data?.machines || []).map((m) => [m.id, m]));
  const madeBySerial = new Map(); // serial -> { submitted, live }
  const runsBySerial = new Map(); // serial -> submitted pressDB runs (for the record modal)
  const runningSerials = new Set();
  const addMade = (serial, key, n) => {
    if (!serial) return;
    const e = madeBySerial.get(serial) || { submitted: 0, live: 0 };
    e[key] += Number(n) || 0;
    madeBySerial.set(serial, e);
  };
  units.forEach((u) => {
    const primary = byId[u.id];
    ((u.together ? primary?.pair?.completedRuns : primary?.completedRuns) || []).forEach((r) => {
      addMade(r.sebanggo, "submitted", r.pieces);
      if (r.sebanggo) runsBySerial.set(r.sebanggo, [...(runsBySerial.get(r.sebanggo) || []), { ...r, machine: u.label }]);
    });
    u.ids.forEach((id) => {
      const a = byId[id]?.activeRun;
      if (!a?.sebanggo) return;
      runningSerials.add(a.sebanggo);
      addMade(a.sebanggo, "live", a.pieces);
    });
  });
  // Hand the made pieces to the planned chips in order (same part planned twice: the first chip fills first)
  const left = new Map([...madeBySerial].map(([k, v]) => [k, v.submitted + v.live]));
  rows.forEach((r) => {
    r.items = r.items.map((item) => {
      const have = left.get(item.serial) || 0;
      const take = item.quantity > 0 ? Math.min(have, item.quantity) : have;
      left.set(item.serial, have - take);
      const made = madeBySerial.get(item.serial) || { submitted: 0, live: 0 };
      return {
        ...item,
        made: take,
        fill: item.quantity > 0 ? Math.min(1, take / item.quantity) : take > 0 ? 1 : 0,
        running: runningSerials.has(item.serial),
        submitted: made.submitted,
        live: made.live,
      };
    });
  });
  const countedRows = rows.filter((r) => r.counted);
  const leftRows = rows.filter((r) => !r.counted);
  const plannedSum = countedRows.reduce((s, r) => s + r.plannedTotal, 0);
  // Goals not put on any machine yet: in the goal, but no machine row shows them
  const unscheduled = goalItems
    .map((g) => ({ serial: g.背番号, quantity: Math.max(0, (g.target || 0) - (g.machines || []).reduce((s, m) => s + (m.quantity || 0), 0)) }))
    .filter((g) => g.quantity > 0);

  const pct = summary.goalPct;
  const reached = pct != null && pct >= 100;
  const tile = "rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2";
  const tileLabel = "text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]";
  const tileValue = "mt-0.5 font-mono freya-tabular text-lg font-bold text-[var(--text-primary)]";
  const th = "px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] whitespace-nowrap";
  const td = "border-t border-[var(--border)] px-3 py-2.5";

  // Green chip -> the submitted pressDB record (several runs of the part: pick one first)
  async function openRun(run) {
    setNotice("");
    const rec = await fetchRecordByKey("Press", { 工場: data?.factory, Date: data?.productionDate, Time_start: run.start, 品番: run.hinban });
    if (rec) {
      setRunPick(null);
      setRecord(rec);
    } else setNotice(isJa ? `${run.sebanggo} の提出記録が見つかりません` : `Could not find the submitted record for ${run.sebanggo}`);
  }
  function openSerial(serial) {
    const runs = runsBySerial.get(serial) || [];
    if (runs.length === 1) openRun(runs[0]);
    else if (runs.length > 1) setRunPick({ serial, runs });
  }

  const planChips = (r) =>
    r.items.length ? (
      <div className="flex flex-wrap gap-1">
        {r.items.map((item, i) => {
          const done = item.fill >= 1;
          const charging = item.running && !done;
          const started = item.fill > 0;
          const tip = isJa
            ? `${item.serial}：計画 ${formatNumber(item.quantity)} / 実績 ${formatNumber(item.made)}（提出済み ${formatNumber(item.submitted)}・生産中 ${formatNumber(item.live)}）`
            : `${item.serial}: planned ${formatNumber(item.quantity)} / made ${formatNumber(item.made)} (submitted ${formatNumber(item.submitted)}, in progress ${formatNumber(item.live)})`;
          const hasRecord = (runsBySerial.get(item.serial) || []).length > 0;
          const Tag = hasRecord ? "button" : "span";
          return (
            <Tag
              key={`${item.serial}-${i}`}
              type={hasRecord ? "button" : undefined}
              onClick={hasRecord ? () => openSerial(item.serial) : undefined}
              title={hasRecord ? `${tip}${isJa ? " — クリックで提出記録を表示" : " — click for the submitted record"}` : tip}
              className={`goal-chip relative overflow-hidden rounded-[4px] border px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] ${
                started ? "border-emerald-500/50 bg-emerald-500/5" : "border-[var(--freya-blue)]/25 bg-[var(--freya-blue)]/5"
              } ${hasRecord ? "cursor-pointer hover:border-emerald-600 hover:shadow-sm" : ""}`}
            >
              {started && (
                <span
                  aria-hidden="true"
                  className={`goal-chip__fill ${charging ? "goal-chip__fill--charging" : ""}`}
                  style={{ width: `${Math.round(item.fill * 100)}%` }}
                />
              )}
              <span className="relative">
                {item.serial}{" "}
                <span className={`font-semibold ${started ? "text-emerald-700 dark:text-emerald-300" : "text-[var(--freya-blue)]"}`}>{formatNumber(item.quantity)}</span>
                {done && <span className="material-symbols-outlined align-[-2px] ml-0.5 text-emerald-700 dark:text-emerald-300" style={{ fontSize: 12 }}>check</span>}
              </span>
            </Tag>
          );
        })}
        {r.items.length > 1 ? (
          <span className="rounded-[4px] border border-[var(--freya-blue)] bg-[var(--freya-blue)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
            {isJa ? "合計" : "Total"} {formatNumber(r.plannedTotal)}
          </span>
        ) : null}
      </div>
    ) : (
      <span className="text-[var(--text-muted)]">—</span>
    );

  const rowPct = (r) => (r.plannedTotal > 0 ? Math.round(((r.pieces || 0) / r.plannedTotal) * 100) : null);

  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="max-w-3xl"
      eyebrow={isJa ? "本日の目標達成率" : "Goal today"}
      title={isJa ? "目標に対する進捗" : "Progress toward today's goal"}
      subtitle={data?.productionDate || undefined}
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <div className={`${tile} border-[var(--freya-blue)]/30 bg-[var(--freya-blue)]/5`}>
            <div className={`${tileLabel} text-[var(--freya-blue)]`}>{isJa ? "本日の目標" : "Today's goal"}</div>
            <div className={`${tileValue} text-[var(--freya-blue)]`}>{formatNumber(summary.goal)}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{isJa ? "生産目標の合計" : "Sum of production goals"}</div>
          </div>
          <div className={tile}>
            <div className={tileLabel}>{isJa ? "実績" : "Made"}</div>
            <div className={tileValue}>{formatNumber(summary.goalPieces)}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{hasPlan ? (isJa ? "計画の設備のみ" : "Planned machines only") : (isJa ? "全設備" : "All machines")}</div>
          </div>
          <div className={tile}>
            <div className={tileLabel}>{isJa ? "達成率" : "Progress"}</div>
            <div className={`${tileValue} ${reached ? "text-emerald-600 dark:text-emerald-400" : "text-[#a855f7]"}`}>{pct == null ? "—" : `${pct}%`}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{isJa ? "実績 ÷ 目標" : "Made ÷ goal"}</div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
          <table className="min-w-full text-xs">
            <thead className="bg-[var(--surface-subtle)]">
              <tr>
                <th className={th}>{isJa ? "設備" : "Equipment"}</th>
                <th className={th}>{isJa ? "計画数量" : "Planned qty"}</th>
                <th className={`${th} text-right`}>{isJa ? "実績" : "Made"}</th>
                <th className={th}>{isJa ? "進捗" : "Progress"}</th>
              </tr>
            </thead>
            <tbody>
              {countedRows.map((r) => {
                const p = rowPct(r);
                return (
                  <tr key={r.id} className="hover:bg-[var(--surface-hover)]">
                    <td className={`${td} font-semibold text-[var(--text-primary)] whitespace-nowrap`}>
                      {r.label}
                      {r.sebanggo ? <div className="text-[11px] font-normal text-[var(--text-muted)]">{isJa ? "生産中" : "Running"} {r.sebanggo}</div> : null}
                    </td>
                    <td className={td}>{planChips(r)}</td>
                    <td className={`${td} text-right`}>
                      <button
                        type="button"
                        onClick={() => setMadeRow(r)}
                        title={isJa ? "提出済み・生産中の内訳を表示" : "Show submitted and in-progress"}
                        className="cursor-pointer rounded-[4px] px-1.5 py-0.5 -mx-1.5 font-mono font-bold text-[var(--freya-blue)] freya-tabular underline decoration-dotted underline-offset-4 hover:bg-[var(--freya-blue)]/10"
                      >
                        {formatNumber(r.pieces || 0)}
                      </button>
                    </td>
                    <td className={`${td} w-[140px]`}>
                      {p == null ? (
                        <span className="text-[var(--text-muted)]">—</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-[var(--surface-subtle)]">
                            <div className={`h-full rounded-full ${p >= 100 ? "bg-emerald-500" : "bg-[var(--freya-blue)]"}`} style={{ width: `${Math.min(100, p)}%` }} />
                          </div>
                          <span className="w-10 text-right font-mono freya-tabular text-[11px] text-[var(--text-secondary)]">{p}%</span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-[var(--surface-subtle)]">
              <tr>
                <td className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{isJa ? "合計" : "Total"}</td>
                <td className="px-3 py-2 font-mono font-semibold text-[var(--freya-blue)]">{formatNumber(plannedSum)}</td>
                <td className="px-3 py-2 text-right font-mono font-bold text-[var(--freya-blue)] freya-tabular">{formatNumber(summary.goalPieces)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>

        {unscheduled.length > 0 && (
          <p className="text-[12px] text-[var(--text-secondary)]">
            {isJa ? "まだ設備に計画されていない目標（目標には含まれます）：" : "Goals not planned on a machine yet (still part of the goal): "}
            {unscheduled.map((g) => `${g.serial} ${formatNumber(g.quantity)}`).join(isJa ? "、" : ", ")}
          </p>
        )}

        {notice && !runPick ? <p className="text-xs text-[var(--status-danger)]">{notice}</p> : null}

        {leftRows.length > 0 && (
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
              {isJa ? "計画外の設備（達成率に含めません）" : "Machines not in today's plan (not in the %)"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {leftRows.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  onClick={() => setMadeRow(r)}
                  title={isJa ? "提出済み・生産中の内訳を表示" : "Show submitted and in-progress"}
                  className="cursor-pointer rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {r.label}{r.sebanggo ? ` · ${r.sebanggo}` : ""} · <span className="font-mono underline decoration-dotted underline-offset-2">{formatNumber(r.pieces || 0)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {madeRow ? <MadeBreakdownModal row={madeRow} data={data} isJa={isJa} onClose={() => setMadeRow(null)} /> : null}
      {runPick ? (
        <ModalShell
          open
          onClose={() => setRunPick(null)}
          zIndex="z-[60]"
          maxWidth="max-w-md"
          eyebrow={isJa ? "提出記録" : "Submitted records"}
          title={isJa ? `${runPick.serial}：${runPick.runs.length}件の提出` : `${runPick.serial}: ${runPick.runs.length} submitted runs`}
          subtitle={isJa ? "表示する記録を選んでください" : "Pick the record to open"}
        >
          <ul className="p-3 space-y-1">
            {runPick.runs.map((run, i) => (
              <li key={`${run.start}-${i}`}>
                <button
                  type="button"
                  onClick={() => openRun(run)}
                  className="w-full flex items-center justify-between gap-3 rounded-[6px] px-3 py-2 text-left text-[13px] hover:bg-emerald-500/10"
                >
                  <span className="text-[var(--text-primary)]">
                    <span className="font-semibold">{run.machine}</span> · {run.start}–{run.end}{run.worker ? ` · ${run.worker}` : ""}
                  </span>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">{formatNumber(run.pieces || 0)}</span>
                </button>
              </li>
            ))}
          </ul>
          {notice ? <p className="px-6 pb-3 text-xs text-[var(--status-danger)]">{notice}</p> : null}
        </ModalShell>
      ) : null}
      {record ? <RecordDetailModal record={record} processName="Press" zIndex="z-[70]" onClose={() => setRecord(null)} /> : null}
    </ModalShell>
  );
}
