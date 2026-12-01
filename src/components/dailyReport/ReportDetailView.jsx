import { useEffect, useRef } from "react";
import ChartJS from "../analytics/chartSetup";
import { CATEGORY_META, SEVERITY_META, columnLabel, findingMachines, fmtUnit, formatCell, md } from "../../utils/dailyReportText";
import useEscapeClose from "../../hooks/useEscapeClose";

// Canvas needs real colours, not CSS variables.
const SEV_HEX = { high: "#DC2626", medium: "#D97706", info: "#64748B", ongoing: "#7C3AED", good: "#16A34A" };

function TrendChart({ points, unit, color, isDark, onPick }) {
  const canvasRef = useRef(null);
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    ChartJS.getChart(canvas)?.destroy();
    const last = points.length - 1;
    const chart = new ChartJS(canvas.getContext("2d"), {
      type: "bar",
      data: {
        labels: points.map((p) => md(p.date)),
        datasets: [
          {
            data: points.map((p) => p.value),
            backgroundColor: points.map((_, i) => (i === last ? color : isDark ? "#334155" : "#CBD5E1")),
            borderRadius: 4,
            maxBarThickness: 44,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        // Click a bar → how that day's value was worked out.
        onClick: (_evt, elements) => {
          const p = elements[0] && points[elements[0].index];
          if (p && p.value != null) pickRef.current?.(p.date);
        },
        onHover: (evt, elements) => {
          if (evt.native?.target) evt.native.target.style.cursor = elements.length ? "pointer" : "default";
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => fmtUnit(ctx.parsed.y, unit), footer: () => "Click for details / クリックで詳細" } },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.06)" },
            ticks: { callback: (v) => fmtUnit(v, unit) },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [points, unit, color, isDark]);

  return (
    <div className="relative h-[220px]">
      <canvas ref={canvasRef} role="img" aria-label="trend" />
    </div>
  );
}

export default function ReportDetailView({ finding, text, isJa, date, checked, checkInfo = null, comments = null, onToggleCheck, onClose, onOpenRecord, onOpenLeader, onOpenBypass, onOpenWorker, onOpenGroup, onOpenCalc, onOpenDay, isDark, escDisabled = false }) {
  const cat = CATEGORY_META[finding.cat] || CATEGORY_META.data;
  const sev = SEVERITY_META[finding.sev] || SEVERITY_META.info;
  const points = finding.trend?.points || [];
  const hasTrend = points.some((p) => p.value != null);
  const compare = finding.compare?.items || [];
  const unit = finding.compare?.unit || "";
  const max = Math.max(...compare.flatMap((c) => [c.today || 0, c.normal || 0]), 0.0001);
  const rows = finding.rows || [];
  const columns = finding.columns || [];
  // Every row opens something: a leader's calls, a bypass, a worker's 30 days, an approvals group, or a record.
  const canOpen = (r) => Boolean(r.leader || r.bypass || r.worker || r.group || r.record);
  const clickable = rows.some(canOpen);
  const openRow = (r) => {
    if (r.leader) onOpenLeader?.(r.leader, finding.facs[0]);
    else if (r.bypass) onOpenBypass?.(r.bypass);
    else if (r.worker) onOpenWorker?.(r.worker);
    else if (r.group) onOpenGroup?.(r.group);
    else if (r.record) onOpenRecord(r.record);
  };
  const linkFirstCell = (r) => Boolean(r.leader || r.worker || r.group);

  // Escape closes the top-most modal (not while a record modal is open on top)
  useEscapeClose(onClose, !escDisabled);

  // Rendered inside the report page (sidebar + top bar stay), in place of the card grid.
  return (
    <article aria-label={text.title} className="space-y-5">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--freya-blue)] hover:underline"
      >
        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>arrow_back</span>
        {isJa ? "デイリーレポート" : "Daily Report"}
      </button>
      <div className="space-y-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between pb-4 border-b border-[var(--border)]">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-secondary)]">
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: cat.color }}>{cat.icon}</span>
                {isJa ? cat.ja : cat.en}
              </span>
              <span className={sev.className}>
                <span className="freya-badge-dot" />
                {isJa ? sev.ja : sev.en}
              </span>
              <span className="text-[13px] text-[var(--text-muted)]">
                {finding.facs.join(" · ")}{findingMachines(finding, text.title) ? ` · ${findingMachines(finding, text.title)}` : ""} · {date}
              </span>
            </div>
            <h2 className="freya-title">{text.title}</h2>
          </div>
          <div className="flex flex-col items-end gap-1 flex-shrink-0">
            <button type="button" onClick={onToggleCheck} className="freya-btn-secondary">
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{checked ? "check_circle" : "radio_button_unchecked"}</span>
              {checked ? (isJa ? "確認済" : "Checked") : isJa ? "確認済にする" : "Mark as checked"}
            </button>
            {checked && checkInfo?.checked && checkInfo.by && (
              <span className="text-[11.5px] text-[var(--text-muted)]">
                {isJa ? `${checkInfo.by}（${new Date(checkInfo.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })}）` : `by ${checkInfo.by} · ${new Date(checkInfo.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })}`}
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="freya-card p-5">
            <div className="freya-label">{isJa ? "本日" : "Today"}</div>
            <div className="freya-tabular mt-2 text-[36px] font-bold leading-none tracking-[-0.02em]" style={{ color: sev.color }}>{text.big}</div>
          </div>
          <div className="freya-card p-5">
            <div className="freya-label">{isJa ? "通常" : "Normal"}</div>
            <div className="mt-3 text-[17px] font-semibold text-[var(--text-primary)]">{text.normal}</div>
          </div>
          <div className="freya-card p-5 sm:col-span-2">
            <div className="freya-label">{isJa ? "何が起きたか" : "What happened"}</div>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">{text.text}</p>
          </div>
        </div>

        {hasTrend && (
          <section className="freya-card p-5 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-h3 text-[var(--text-primary)]">{text.trendLabel}</h3>
              {onOpenDay && <span className="text-[12px] text-[var(--text-muted)]">{isJa ? "棒をクリックでその日の計算内訳" : "Click a bar to see how that day was worked out"}</span>}
            </div>
            <TrendChart points={points} unit={finding.trend.unit} color={SEV_HEX[finding.sev] || SEV_HEX.info} isDark={isDark} onPick={onOpenDay} />
          </section>
        )}

        <div className="grid gap-4 lg:grid-cols-2 items-start">
          {compare.length > 0 && (
            <section className="freya-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-h3 text-[var(--text-primary)]">{text.compareTitle}</h3>
                <div className="flex gap-3 text-[12px] text-[var(--text-muted)]">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block w-3 h-2 rounded-[2px]" style={{ background: sev.color }} />
                    {isJa ? "本日" : "Today"}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block w-3 h-2 rounded-[2px] bg-[var(--border-strong)]" />
                    {isJa ? "通常" : "Normal"}
                  </span>
                </div>
              </div>
              {compare.map((c) => {
                // calc → "how was this calculated"; people / approvals rows reuse their own modals.
                const open = c.calc ? () => onOpenCalc?.(c, unit) : c.worker ? () => onOpenWorker?.(c.worker) : c.group ? () => onOpenGroup?.(c.group) : null;
                const inner = (
                  <>
                    <span className="flex justify-between gap-3 text-[13px]">
                      <span className="font-semibold text-[var(--text-primary)] truncate">{c.label}</span>
                      <span className={`freya-tabular whitespace-nowrap ${open ? "text-[var(--freya-blue)] font-semibold underline decoration-dotted underline-offset-4" : "text-[var(--text-muted)]"}`}>
                        {fmtUnit(c.today, unit)} <span className="opacity-70">vs</span> {fmtUnit(c.normal, unit)}
                        {open && <span className="material-symbols-outlined align-[-3px] ml-0.5" style={{ fontSize: 15 }}>info</span>}
                      </span>
                    </span>
                    <span className="block h-2.5 rounded-full" style={{ width: `${Math.max(1, (100 * (c.today || 0)) / max)}%`, background: sev.color }} />
                    <span className="block h-2.5 rounded-full bg-[var(--border-strong)]" style={{ width: `${Math.max(1, (100 * (c.normal || 0)) / max)}%` }} />
                  </>
                );
                return open ? (
                  <button
                    key={c.label}
                    type="button"
                    onClick={open}
                    title={isJa ? "クリックで計算方法を表示" : "Click to see how this was calculated"}
                    className="block w-full space-y-1.5 rounded-[6px] -mx-2 px-2 py-1 text-left hover:bg-[var(--surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)]"
                    style={{ width: "calc(100% + 1rem)" }}
                  >
                    {inner}
                  </button>
                ) : (
                  <div key={c.label} className="space-y-1.5">
                    {inner}
                  </div>
                );
              })}
            </section>
          )}

          {rows.length > 0 && (
            <section className="freya-card p-5 space-y-3 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-h3 text-[var(--text-primary)]">{isJa ? "根拠となるレコード" : "Records behind this card"}</h3>
                {clickable && (
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {rows.some((r) => r.leader)
                      ? isJa ? "行をクリックで対応の詳細（いつ・どこで）" : "Click a leader to see when and where they responded"
                      : rows.some((r) => r.worker)
                        ? isJa ? "行をクリックで出勤とレコード（30日）" : "Click a worker to see their last 30 days"
                        : rows.some((r) => r.group)
                          ? isJa ? "行をクリックでレコードと承認状況" : "Click a row to see its records and approvals"
                          : rows.some((r) => r.bypass)
                            ? isJa ? "行をクリックでスキップの詳細" : "Click a row to see the bypass details"
                            : isJa ? "行をクリックで詳細" : "Click a row to open the record"}
                  </span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr>
                      {columns.map((c) => (
                        <th key={c} scope="col" className="text-left px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] border-b border-[var(--border)] whitespace-nowrap">
                          {columnLabel(c, isJa)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr
                        key={i}
                        onClick={canOpen(r) ? () => openRow(r) : undefined}
                        onKeyDown={canOpen(r) ? (e) => (e.key === "Enter" || e.key === " ") && openRow(r) : undefined}
                        tabIndex={canOpen(r) ? 0 : undefined}
                        className={canOpen(r) ? "cursor-pointer hover:bg-[var(--surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)]" : ""}
                      >
                        {r.cells.map((v, j) => (
                          <td key={j} className="freya-tabular px-2.5 py-2 border-b border-[var(--border)] whitespace-nowrap text-[var(--text-primary)]">
                            {linkFirstCell(r) && j === 0 ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[var(--freya-blue)]">
                                {formatCell(columns[j], v)}
                                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>chevron_right</span>
                              </span>
                            ) : (
                              formatCell(columns[j], v)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        {text.check && (
          <section className="rounded-[8px] border border-[var(--border)] bg-[var(--freya-blue-subtle)] p-5 flex gap-3">
            <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 22 }}>lightbulb</span>
            <div>
              <h3 className="text-[13px] font-semibold text-[var(--freya-blue)]">{isJa ? "確認すること" : "What to check"}</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-[var(--text-primary)]">{text.check}</p>
            </div>
          </section>
        )}

        {comments}
      </div>
    </article>
  );
}
