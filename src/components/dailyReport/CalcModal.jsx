import ModalShell from "../ModalShell";
import { fmtNum, fmtPct, fmtUnit, md, processLabel } from "../../utils/dailyReportText";

const cellCls = "freya-tabular px-2.5 py-1.5 border-b border-[var(--border)] whitespace-nowrap";
const headCls = "text-left px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] border-b border-[var(--border)] whitespace-nowrap";

function Table({ head, rows, highlight }) {
  return (
    <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead className="sticky top-0 bg-[var(--surface-raised)]">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className={headCls}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i} className={highlight?.(i) ? "bg-[var(--freya-blue-subtle)] font-semibold" : ""}>
              {cells.map((v, j) => (
                <td key={j} className={`${cellCls} text-[var(--text-primary)]`}>{v ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tile({ label, value, formula, color }) {
  return (
    <div className="freya-card p-4">
      <div className="freya-label">{label}</div>
      <div className="freya-tabular mt-1.5 text-[26px] font-bold leading-none" style={{ color: color || "var(--text-primary)" }}>{value}</div>
      {formula && <div className="freya-tabular mt-2 text-[12px] text-[var(--text-secondary)]">{formula}</div>}
    </div>
  );
}

function Section({ title, note, children }) {
  return (
    <section className="freya-card p-4 space-y-2 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
        {note && <span className="text-[12px] text-[var(--text-muted)]">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** Small bar strip for per-day counts (normal = dashed line). */
function DayBars({ perDay, normal, L }) {
  const max = Math.max(normal || 0, ...perDay.map((d) => d.value), 1);
  return (
    <div className="relative">
      <div className="flex items-end gap-[3px] h-20" role="img" aria-label={L("Count per day", "日別の件数")}>
        {perDay.map((d) => (
          <div key={d.date} className="flex-1 h-full flex items-end" title={`${d.date}: ${d.value}`}>
            <span className="block w-full rounded-[2px]" style={{ height: d.value ? `${Math.max(4, (100 * d.value) / max)}%` : 2, background: d.value ? "var(--border-strong)" : "var(--border)" }} />
          </div>
        ))}
      </div>
      {normal > 0 && (
        <div className="absolute left-0 right-0 border-t-2 border-dashed border-[var(--freya-blue)]" style={{ bottom: `${(100 * normal) / max}%` }}>
          <span className="absolute right-0 -top-5 rounded bg-[var(--surface-raised)] px-1 text-[10px] font-semibold text-[var(--freya-blue)]">
            {L("avg", "平均")} {fmtNum(normal)}
          </span>
        </div>
      )}
    </div>
  );
}

function scopeText(s, L, isJa) {
  const proc = s.process ? processLabel(s.process, isJa) : "";
  switch (s.kind) {
    case "part":
      return L(`Part ${s.seban} (${proc}), all factories and workers`, `背番号 ${s.seban}（${proc}）・全工場・全作業者`);
    case "factoryProcess":
      return L(`${s.factory} · ${proc}, all parts`, `${s.factory}・${proc}・全品目`);
    case "job":
      return L(`${s.hinban} on ${s.machine} (${s.factory})`, `${s.factory}の${s.machine}で${s.hinban}`);
    case "leaderCalls":
      return L(`Stop calls answered by ${s.name} in ${s.factory}`, `${s.factory}で${s.name}が対応したストップコール`);
    case "machineCalls":
      return L(`Stop calls on ${s.machine} (${s.factory})`, `${s.factory}・${s.machine}のストップコール`);
    case "bypass":
      return L(`Checklist bypasses in ${s.factory}`, `${s.factory}のチェックリストスキップ`);
    case "output":
      return L(`Pieces made: ${s.factory} · ${proc}`, `生産数：${s.factory}・${proc}`);
    default:
      return "";
  }
}

/**
 * "How was this number calculated?" for one Today-vs-Normal row.
 * calc comes from the server (dailyReports.js) and carries the inputs, not just the result.
 */
export default function CalcModal({ item, unit, isJa, sevColor, onClose, onOpenRecord }) {
  const L = (en, ja) => (isJa ? ja : en);
  const c = item.calc;
  const range = c.normal?.from ? `${md(c.normal.from)}–${md(c.normal.to)}` : "";
  const scope = scopeText(c.scope || {}, L, isJa);

  let body = null;

  if (c.method === "rate") {
    const t = c.today;
    const n = c.normal;
    const todayFormula = `${fmtNum(t.ng, 0)} NG ÷ ${fmtNum(t.qty, 0)} ${L("pcs", "個")} = ${fmtPct(t.value)}`;
    const normalFormula = `${fmtNum(n.ng, 0)} NG ÷ ${fmtNum(n.qty, 0)} ${L("pcs", "個")} = ${fmtPct(n.value)}`;
    const todayWhat =
      c.scope.todayKind === "record"
        ? L("Today = this one record.", "本日＝このレコード1件。")
        : c.scope.todayKind === "all"
          ? L(`Today = all ${t.n} records of ${scope} today, added together.`, `本日＝本日の${scope}の全${t.n}件を合計。`)
          : L(`Today = ${t.n} records of this part today, added together.`, `本日＝この背番号の本日${t.n}件を合計。`);
    body = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile label={L("Today", "本日")} value={fmtPct(t.value)} formula={todayFormula} color={sevColor} />
          <Tile label={L("Normal", "通常")} value={fmtPct(n.value)} formula={normalFormula} />
        </div>
        <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {todayWhat}{" "}
          {L(
            `Normal = every NG divided by every piece for ${scope} over the ${n.days.length} working days ${range} (${n.n} records). Big runs count more than small ones, so one tiny bad run can't swing it.`,
            `通常＝${range}の${n.days.length}稼働日（${n.n}件）の${scope}について、不良数の合計を数量の合計で割った値。数量の多いロットほど重く数えるので、小さなロット1件で大きく変わりません。`
          )}
        </p>
        <Section title={L("Today's records", "本日のレコード")} note={t.records.length < t.n ? L(`first ${t.records.length} of ${t.n}`, `${t.n}件中${t.records.length}件`) : null}>
          <Table
            head={["背番号", L("Machine", "設備"), L("Worker", "作業者"), "NG", L("Qty", "数量"), "NG %"]}
            rows={t.records.map((r) => [r.seban, r.machine, r.worker, fmtNum(r.ng, 0), fmtNum(r.qty, 0), fmtPct(r.qty ? (100 * r.ng) / r.qty : null)])}
          />
        </Section>
        <Section title={L("The 30 days behind “normal”", "「通常」の元になった30日間")} note={L("Each day's NG and pieces are added up", "各日の不良数と数量を合計")}>
          <Table
            head={[L("Date", "日付"), L("Records", "件数"), "NG", L("Qty", "数量"), L("Day NG %", "日別NG %")]}
            rows={n.days.map((d) => [md(d.date), d.n, fmtNum(d.ng, 0), fmtNum(d.qty, 0), fmtPct(d.rate)]).concat([[L("Total", "合計"), n.n, fmtNum(n.ng, 0), fmtNum(n.qty, 0), fmtPct(n.value)]])}
            highlight={(i) => i === n.days.length}
          />
        </Section>
      </>
    );
  } else if (c.method === "median") {
    const t = c.today;
    const n = c.normal;
    const sorted = [...n.values].sort((a, b) => a.ct - b.ct);
    const mid = sorted.length % 2 ? [Math.floor(sorted.length / 2)] : [sorted.length / 2 - 1, sorted.length / 2];
    const midSet = new Set(mid.map((i) => sorted[i]));
    body = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile label={L("Today", "本日")} value={fmtUnit(t.value, "s")} formula={t.values.length === 1 ? L("only 1 run today", "本日は1件のみ") : L(`middle of ${t.values.length} runs today`, `本日${t.values.length}件の中央値`)} color={sevColor} />
          <Tile label={L("Normal", "通常")} value={fmtUnit(n.value, "s")} formula={L(`middle of ${n.values.length} similar runs, ${range}`, `${range}の似たロット${n.values.length}件の中央値`)} />
        </div>
        <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {L(
            `Seconds per cycle for ${scope}. We take the middle value (median), so one odd run doesn't move it. Only past runs of a similar size count as normal: ${fmtNum(n.lo, 0)}–${fmtNum(n.hi, 0)} pcs (half to double today's typical run of ${fmtNum(n.runQty, 0)} pcs), because cycle time changes with run size.`,
            `${scope}の1サイクルあたりの秒数。外れ値に左右されないよう中央値を使います。サイクルタイムはロットの大きさで変わるため、「通常」には本日の代表的なロット（${fmtNum(n.runQty, 0)}個）の半分〜2倍（${fmtNum(n.lo, 0)}〜${fmtNum(n.hi, 0)}個）の過去ロットだけを使います。`
          )}
          {n.excluded > 0 && L(` ${n.excluded} runs of other sizes were left out.`, ` 大きさの違う${n.excluded}件は除外しました。`)}
        </p>
        <Section title={L("Today's runs", "本日のロット")}>
          <Table
            head={[L("Start", "開始"), L("Worker", "作業者"), L("Qty", "数量"), L("Cycle", "サイクル")]}
            rows={t.values.map((v) => [v.start, v.worker, fmtNum(v.qty, 0), fmtUnit(v.ct, "s")])}
          />
        </Section>
        <Section title={L("Past runs used for “normal”, slowest last", "「通常」に使った過去ロット（速い順）")} note={L("Highlighted = the middle value", "色付き＝中央値")}>
          <Table
            head={[L("Date", "日付"), L("Start", "開始"), L("Worker", "作業者"), L("Qty", "数量"), L("Cycle", "サイクル")]}
            rows={sorted.map((v) => [md(v.date), v.start, v.worker, fmtNum(v.qty, 0), fmtUnit(v.ct, "s")])}
            highlight={(i) => midSet.has(sorted[i])}
          />
        </Section>
      </>
    );
  } else if (c.method === "perDay") {
    const n = c.normal;
    const calendar = c.scope?.calendar;
    const isQty = c.scope?.kind === "output";
    const todayLabel = isQty ? L("pcs", "個") : L("today", "本日");
    body = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile
            label={L("Today", "本日")}
            value={fmtNum(c.today.value, 0)}
            formula={c.today.n ? L(`${c.today.n} records added up`, `${c.today.n}件の合計`) : todayLabel !== "pcs" ? L("counted today", "本日の件数") : null}
            color={sevColor}
          />
          <Tile
            label={L("Normal (per day)", "通常（1日あたり）")}
            value={fmtNum(n.value)}
            formula={`${fmtNum(n.total, 0)} ÷ ${n.days} ${calendar ? L("calendar days", "暦日") : L("working days", "稼働日")} = ${fmtNum(n.value)}`}
          />
        </div>
        <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {calendar
            ? L(
                `Normal = all bypasses in ${c.scope.factory} over the last ${n.days} calendar days (incl. today) ÷ ${n.days}. Days with none count as 0.`,
                `通常＝${c.scope.factory}の直近${n.days}暦日（本日を含む）のスキップ数 ÷ ${n.days}。0件の日も0として数えます。`
              )
            : L(
                `Normal = the total for ${scope} over the ${n.days} working days ${range}, divided by ${n.days}. A working day is a day ${c.scope.kind === "output" ? "with records for this process" : "with stop-call data in this factory"}; days with none for this ${c.scope.kind === "output" ? "process" : "item"} count as 0.${c.scope.kind === "leaderCalls" || c.scope.kind === "machineCalls" ? " Console / script unlocks are not counted." : ""}`,
                `通常＝${range}の${n.days}稼働日の${scope}の合計 ÷ ${n.days}。稼働日は${c.scope.kind === "output" ? "この工程のレコードがある日" : "この工場にストップコールのデータがある日"}で、0件の日も0として数えます。${c.scope.kind === "leaderCalls" || c.scope.kind === "machineCalls" ? "コンソール／スクリプトによる解除は数えません。" : ""}`
              )}
        </p>
        {n.perDay.length > 0 && (
          <Section title={L("Per day", "日別")}>
            <DayBars perDay={n.perDay} normal={n.value} L={L} />
            <Table
              head={[L("Date", "日付"), isQty ? L("Pieces", "個数") : L("Count", "件数")]}
              rows={n.perDay.map((d) => [md(d.date), fmtNum(d.value, 0)]).concat([[L("Total", "合計"), fmtNum(n.total, 0)]])}
              highlight={(i) => i === n.perDay.length}
            />
          </Section>
        )}
      </>
    );
  } else if (c.method === "formula") {
    const n = c.normal;
    body = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile label={L("Total entered", "入力された合計")} value={fmtNum(c.today.value, 0)} color={sevColor} />
          <Tile label={L("Expected total", "あるべき合計")} value={fmtNum(n.value, 0)} formula={`${fmtNum(n.processQty, 0)} ${L("processed", "加工数")} − ${fmtNum(n.ng, 0)} NG = ${fmtNum(n.value, 0)}`} />
        </div>
        <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {L(
            `Good pieces should equal processed pieces minus NG. This record's Total is off by ${fmtNum(Math.abs(n.value - c.today.value), 0)}.`,
            `良品数は「加工数 − 不良数」になるはずです。このレコードの合計は${fmtNum(Math.abs(n.value - c.today.value), 0)}ずれています。`
          )}
        </p>
        {c.record && (
          <button type="button" className="freya-btn-secondary" onClick={() => onOpenRecord(c.record)}>
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>open_in_new</span>
            {L("Open the record", "レコードを開く")}
          </button>
        )}
      </>
    );
  } else if (c.method === "count") {
    const k = c.scope.kind;
    const text =
      k === "notInspected"
        ? L(
            `Pieces of ${c.scope.seban} pressed today in ${c.scope.factory} (sum of Total on the press records below). Inspection records for ${c.scope.seban} today: 0.`,
            `本日${c.scope.factory}でプレスされた${c.scope.seban}の個数（下のプレス記録の合計数）。本日の${c.scope.seban}の検査記録：0件。`
          )
        : k === "timeZero"
          ? L(`Records today with pieces but a 0-minute duration or a 0 s cycle time, out of all ${c.normal.value} records in ${c.scope.factory} today.`, `本日${c.scope.factory}の全${c.normal.value}件のうち、数量があるのに作業時間0分またはサイクル0秒のレコード。`)
          : L(`Records today that ran longer than 10 hours (start → end), out of all ${c.normal.value} records in ${c.scope.factory} today.`, `本日${c.scope.factory}の全${c.normal.value}件のうち、開始〜終了が10時間を超えたレコード。`);
    body = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile label={k === "notInspected" ? L("Pressed today", "本日プレス") : L("Flagged records", "該当レコード")} value={fmtNum(c.today.value, 0)} color={sevColor} />
          <Tile label={k === "notInspected" ? L("Inspected today", "本日検査") : L("All records today", "本日の全レコード")} value={fmtNum(c.normal.value, 0)} />
        </div>
        <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">{text}</p>
        {c.today.records?.length > 0 && (
          <Section title={L("Records", "レコード")}>
            <Table
              head={[L("Date", "日付"), "背番号", L("Machine", "設備"), L("Worker", "作業者"), L("Qty", "数量")]}
              rows={c.today.records.map((r) => [md(r.date), r.seban, r.machine, r.worker, fmtNum(r.qty, 0)])}
            />
          </Section>
        )}
      </>
    );
  }

  return (
    <ModalShell
      open
      onClose={onClose}
      eyebrow={L("How this number was calculated", "この数値の計算方法")}
      title={item.label}
      subtitle={`${fmtUnit(item.today, unit)} ${L("vs", "vs")} ${fmtUnit(item.normal, unit)}${scope ? ` · ${scope}` : ""}`}
      maxWidth="max-w-4xl"
      align="start"
      zIndex="z-[70]"
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-4">{body}</div>
    </ModalShell>
  );
}
