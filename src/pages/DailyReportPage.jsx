import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import StatSummaryCard from "../components/StatSummaryCard";
import LiquidSegmentedControl from "../components/LiquidSegmentedControl";
import EmptyState from "../components/EmptyState";
import RecordDetailModal from "../components/RecordDetailModal";
import ReportCard from "../components/dailyReport/ReportCard";
import ReportDetailView from "../components/dailyReport/ReportDetailView";
import LeaderCallsModal from "../components/dailyReport/LeaderCallsModal";
import BypassDetailModal from "../components/dailyReport/BypassDetailModal";
import ReportRecordsModal from "../components/dailyReport/ReportRecordsModal";
import CalcModal from "../components/dailyReport/CalcModal";
import TrendDayModal from "../components/dailyReport/TrendDayModal";
import StopCallDetailModal from "../components/StopCallDetailModal";
import { addReportComment, fetchDailyReport, fetchReportActivity, setReportChecked } from "../services/api";
import CheckCommentModal from "../components/dailyReport/CheckCommentModal";
import ReportComments from "../components/dailyReport/ReportComments";
import LiveDefectsSection from "../components/dailyReport/LiveDefectsSection";
import { useTwinFactories } from "../hooks/useTwinFactories";
import { currentAdmin } from "../hooks/useLiveDefects";
import { useLanguage } from "../contexts/LanguageContext";
import { useRecordModal } from "../hooks/useRecordModal";
import { announceDailyReportCount, readChecked, writeChecked } from "../hooks/useDailyReportCount";
import { CATEGORY_META, GROUPS, SEVERITY_META, describeFinding, fmtNum, fmtPct, processLabel } from "../utils/dailyReportText";
import "../components/dailyReport/dailyReport.css";

// ─── date helpers (local time; the factories are all in Japan) ───────────────
function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function shiftDate(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}
function todayStr() {
  return fmtDate(new Date());
}
function longDate(dateStr, isJa) {
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString(isJa ? "ja-JP" : "en-US", { weekday: "short", year: "numeric", month: "short", day: "numeric" });
}


function useIsDarkMode() {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setIsDark(root.classList.contains("dark")));
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return isDark;
}

const PROCESS_ORDER = ["press", "kensa", "srs", "slit"];
const PROCESS_ICON = { press: "precision_manufacturing", kensa: "fact_check", srs: "layers", slit: "content_cut" };

/** Reads the date from the URL; the view below remounts per date so its state starts fresh. */
export default function DailyReportPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const today = fmtDate(new Date());
  const rawDate = searchParams.get("date");
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && rawDate <= today ? rawDate : todayStr();
  const factory = searchParams.get("factory") || "All";
  const openParam = searchParams.get("open"); // a finding id, e.g. from the top-bar bell

  const setParam = useCallback(
    (key, value) => {
      setSearchParams((prev) => {
        const p = new URLSearchParams(prev);
        if (value && value !== "All") p.set(key, value);
        else p.delete(key);
        return p;
      });
    },
    [setSearchParams]
  );

  return (
    <DailyReportView
      key={date}
      date={date}
      today={today}
      factory={factory}
      setDate={(d) => setParam("date", d)}
      setFactory={(f) => setParam("factory", f)}
      initialOpenId={openParam}
      clearOpenParam={() => setParam("open", null)}
    />
  );
}

function DailyReportView({ date, today, factory, setDate, setFactory, initialOpenId, clearOpenParam }) {
  const { t, language } = useLanguage();
  const isJa = language === "ja";
  const isDark = useIsDarkMode();

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("unchecked"); // unchecked (default) | checked | all
  const [openId, setOpenId] = useState(initialOpenId || null);
  // The bell can ask for another card while this page is already open.
  const [seenOpenParam, setSeenOpenParam] = useState(initialOpenId);
  if (initialOpenId !== seenOpenParam) {
    setSeenOpenParam(initialOpenId);
    if (initialOpenId) setOpenId(initialOpenId);
  }
  const closeDetail = useCallback(() => {
    setOpenId(null);
    clearOpenParam();
  }, [clearOpenParam]);
  const [checked, setChecked] = useState(() => readChecked(date));
  // Shared on the server: who checked each card + comment counts (this browser's list is only a cache of it)
  const [activity, setActivity] = useState({});
  const loadActivity = useCallback(() => fetchReportActivity(date)
    .then((r) => {
      const findingsAct = r.findings || {};
      setActivity(findingsAct);
      const next = new Set(Object.entries(findingsAct).filter(([, a]) => a.check?.checked).map(([id]) => id));
      setChecked(next);
      writeChecked(date, next);
    })
    .catch(() => { /* server unreachable: keep this browser's marks */ }), [date]);
  useEffect(() => {
    loadActivity();
    const timer = setInterval(loadActivity, 60 * 1000);
    return () => clearInterval(timer);
  }, [loadActivity]);
  const twinFactories = useTwinFactories();
  const { modalRecord, modalProcess, openRecord, closeRecord } = useRecordModal();
  const [leaderView, setLeaderView] = useState(null); // { name, factory }
  const [bypassView, setBypassView] = useState(null); // checklistBypassDB doc
  const [recordsView, setRecordsView] = useState(null); // { kind: "worker", name, factory } | { kind: "group", factory, proc }
  // RecordDetailModal has no Esc handling of its own: while it is open, Esc must not close the list under it.
  const modalRecordRef = useRef(null);
  useEffect(() => {
    modalRecordRef.current = modalRecord;
  }, [modalRecord]);
  // The card view replaces the grid in place: start it at the top, and return to where the list was.
  const scrollRef = useRef(null);
  const savedScroll = useRef(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = openId ? 0 : savedScroll.current;
  }, [openId]);
  const closeBypass = useCallback(() => setBypassView(null), []);
  const closeRecordsView = useCallback(() => {
    if (!modalRecordRef.current) setRecordsView(null);
  }, []);
  const [calcView, setCalcView] = useState(null); // { item, unit } — "how was this calculated"
  const [dayView, setDayView] = useState(null); // trend bar date
  const closeCalc = useCallback(() => {
    if (!modalRecordRef.current) setCalcView(null);
  }, []);
  const closeDay = useCallback(() => {
    if (!modalRecordRef.current) setDayView(null);
  }, []);
  const [stopCall, setStopCall] = useState(null); // event from flattenStopCalls
  // Stable callbacks: ModalShell re-registers as the top modal (for Esc) when onClose changes.
  const closeLeader = useCallback(() => setLeaderView(null), []);
  const closeStopCall = useCallback(() => setStopCall(null), []);

  useEffect(() => {
    let alive = true;
    fetchDailyReport(date, { refresh: refreshTick > 0 })
      .then((data) => {
        if (!alive) return;
        announceDailyReportCount(data.date, (data.findings || []).map((f) => f.id));
        setReport(data);
        setError("");
        setLoading(false);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message || "Failed to load");
        setReport(null);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [date, refreshTick]);

  const refresh = () => {
    setLoading(true);
    setRefreshTick((n) => n + 1);
  };

  const findings = useMemo(() => report?.findings || [], [report]);
  const texts = useMemo(() => {
    const m = new Map();
    findings.forEach((f) => m.set(f.id, describeFinding({ ...f, _date: report?.date }, isJa)));
    return m;
  }, [findings, isJa, report?.date]);

  const factories = useMemo(() => report?.factories || [], [report]);
  const activeFactory = factory === "All" || factories.includes(factory) ? factory : "All";
  const byFactory = useMemo(
    () => findings.filter((f) => activeFactory === "All" || f.facs.includes(activeFactory)),
    [findings, activeFactory]
  );
  const statusOf = useCallback((f) => (checked.has(f.id) ? "checked" : "unchecked"), [checked]);
  // Checked cards leave the default view; the factory and category counts follow the status tab.
  const byStatus = useMemo(() => byFactory.filter((f) => status === "all" || statusOf(f) === status), [byFactory, status, statusOf]);
  const visible = useMemo(() => byStatus.filter((f) => category === "all" || f.cat === category), [byStatus, category]);
  const statusItems = useMemo(() => {
    const nChecked = byFactory.filter((f) => statusOf(f) === "checked").length;
    return [
      { key: "unchecked", label: isJa ? "未確認" : "To check", icon: "radio_button_unchecked", badge: byFactory.length - nChecked },
      { key: "checked", label: isJa ? "確認済" : "Checked", icon: "task_alt", badge: nChecked },
      { key: "all", label: isJa ? "すべて" : "All", icon: "list", badge: byFactory.length },
    ];
  }, [byFactory, statusOf, isJa]);

  const factoryItems = useMemo(
    () =>
      ["All", ...factories].map((f) => ({
        key: f,
        label: f === "All" ? (isJa ? "全工場" : "All factories") : f,
        badge: findings.filter((x) => (f === "All" || x.facs.includes(f)) && (status === "all" || statusOf(x) === status)).length,
      })),
    [factories, findings, isJa, status, statusOf]
  );
  const categoryItems = useMemo(
    () =>
      [{ key: "all", label: isJa ? "すべての種類" : "Any type", badge: byStatus.length }].concat(
        Object.entries(CATEGORY_META).map(([key, meta]) => {
          const n = byStatus.filter((f) => f.cat === key).length;
          return { key, label: isJa ? meta.ja : meta.en, icon: meta.icon, badge: n, disabled: n === 0 };
        })
      ),
    [byStatus, isJa]
  );

  const tiles = useMemo(() => {
    const k = report?.kpis?.[activeFactory];
    if (!k) return [];
    const out = [
      {
        icon: "description",
        label: isJa ? "提出レコード" : "Records submitted",
        value: fmtNum(k.records),
        subtitle: isJa ? `${byFactory.length}件の発見` : `${byFactory.length} findings`,
      },
    ];
    PROCESS_ORDER.forEach((proc) => {
      const p = k.processes?.[proc];
      if (!p) return;
      const worse = p.rate != null && p.baseRate != null && p.rate >= Math.max(1.3 * p.baseRate, p.baseRate + 0.3);
      const better = p.rate != null && p.baseRate != null && p.baseRate > 0 && p.rate <= 0.7 * p.baseRate;
      out.push({
        icon: PROCESS_ICON[proc],
        label: isJa ? `${processLabel(proc, true)}不良率` : `${processLabel(proc, false)} NG`.replace(/^./, (c) => c.toUpperCase()),
        value: fmtPct(p.rate),
        subtitle: isJa
          ? `通常 ${fmtPct(p.baseRate)} · ${fmtNum(p.qty)}個（通常 ${fmtNum(p.baseQty)}）`
          : `normal ${fmtPct(p.baseRate)} · ${fmtNum(p.qty)} pcs (normal ${fmtNum(p.baseQty)})`,
        statusDot: worse ? "defect" : better ? "complete" : undefined,
      });
    });
    if (k.stopCalls) {
      out.push({
        icon: "phone_missed",
        label: isJa ? "ストップコール" : "Stop calls",
        value: fmtNum(k.stopCalls.today),
        subtitle: isJa ? `通常 ${fmtNum(k.stopCalls.base)}件/日` : `normal ${fmtNum(k.stopCalls.base)} a day`,
        statusDot: k.stopCalls.today >= 1.3 * k.stopCalls.base && k.stopCalls.today - k.stopCalls.base >= 5 ? "warning" : undefined,
      });
    }
    return out;
  }, [report, activeFactory, isJa, byFactory.length]);

  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({ ...g, items: visible.filter((f) => (SEVERITY_META[f.sev] || SEVERITY_META.info).group === g.key) })).filter(
        (g) => g.items.length
      ),
    [visible]
  );

  const openFinding = findings.find((f) => f.id === openId);
  const openCard = (id) => {
    savedScroll.current = scrollRef.current?.scrollTop || 0;
    setOpenId(id);
  };
  // Marking a card checked needs a comment (what was done), so everyone can see it in the thread.
  const [checkPrompt, setCheckPrompt] = useState(null); // finding id waiting for its comment
  const [commentsTick, setCommentsTick] = useState(0);
  const closeCheckPrompt = useCallback(() => setCheckPrompt(null), []);
  const requestToggleCheck = (id) => {
    if (checked.has(id)) toggleCheck(id);
    else setCheckPrompt(id);
  };
  const confirmCheck = async (body) => {
    const id = checkPrompt;
    const who = currentAdmin();
    await addReportComment({ date, findingId: id, text: body, by: who.by, role: who.role, title: texts.get(id)?.title || "" });
    setCommentsTick((n) => n + 1);
    setCheckPrompt(null);
    if (!checked.has(id)) toggleCheck(id);
  };
  const toggleCheck = (id) => {
    const next = new Set(checked);
    const nowChecked = !next.has(id);
    if (nowChecked) next.add(id);
    else next.delete(id);
    setChecked(next);
    writeChecked(date, next);
    const who = currentAdmin();
    setActivity((a) => ({ ...a, [id]: { comments: a[id]?.comments || 0, check: { checked: nowChecked, by: who.by, at: new Date().toISOString() } } }));
    setReportChecked({ date, findingId: id, checked: nowChecked, by: who.by, role: who.role, title: texts.get(id)?.title || "" })
      .then(loadActivity)
      .catch(() => { /* kept locally; the next refresh shows the server state */ });
  };

  return (
    <section ref={scrollRef} className="w-full h-screen overflow-y-auto space-y-6 pt-20 px-4 sm:px-6 md:px-8 pb-16">
      {!openFinding && (
        <>
      <PageHeader
        eyebrow={t("factories")}
        title={
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[var(--freya-blue)]">summarize</span>
            <span>{isJa ? "デイリーレポート" : "Daily Report"}</span>
          </div>
        }
        subtitle={
          isJa
            ? `${longDate(date, true)} — 各項目の直近30日と比較して目立ったこと`
            : `${longDate(date, false)} — what stood out, compared with each item's last 30 days`
        }
        className="mb-6 md:flex-row md:items-center md:justify-between"
        actions={
          <>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDate(shiftDate(date, -1))}
                aria-label={isJa ? "前日" : "Previous day"}
                className="h-9 w-9 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center justify-center"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>chevron_left</span>
              </button>
              <input
                type="date"
                value={date}
                max={today}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                aria-label={isJa ? "日付" : "Date"}
                className="h-9 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--freya-blue)]"
              />
              <button
                type="button"
                onClick={() => setDate(shiftDate(date, 1))}
                disabled={date >= today}
                aria-label={isJa ? "翌日" : "Next day"}
                className="h-9 w-9 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>chevron_right</span>
              </button>
            </div>
            <button
              type="button"
              onClick={refresh}
              className="h-9 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors flex items-center gap-1.5"
            >
              <span className={`material-symbols-outlined ${loading ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>refresh</span>
              {t("refresh")}
            </button>
          </>
        }
      />

      {error ? (
        <EmptyState icon="error" title={isJa ? "レポートを読み込めませんでした" : "Couldn't load the report"}>
          <p>{error}</p>
        </EmptyState>
      ) : !loading && report && !report.hasData ? (
        <EmptyState icon="event_busy" title={isJa ? "この日の提出データはありません" : "No submissions on this day"}>
          <p>{isJa ? "休日の可能性があります。前の日付を選んでください。" : "It may have been a day off. Try an earlier date."}</p>
        </EmptyState>
      ) : (
        <>
          <LiquidSegmentedControl items={factoryItems} activeKey={activeFactory} onChange={(k) => {
              setFactory(k);
              setCategory("all");
            }} />

          {date === today && (
            <LiveDefectsSection
              factories={(activeFactory === "All"
                ? [...new Set([...factories, ...twinFactories.map((f) => f.factory)])]
                : [activeFactory]).filter(Boolean)}
              date={date}
              isJa={isJa}
            />
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {loading && !report
              ? Array.from({ length: 5 }).map((_, i) => <StatSummaryCard key={i} variant="freya" label="—" value="" loading />)
              : tiles.map((tile) => <StatSummaryCard key={tile.label} variant="freya" loading={loading} {...tile} />)}
          </div>

          {/* Main tabs = checked status; below them, card types as filter chips. */}
          <div className="space-y-3">
            <div role="tablist" aria-label={isJa ? "確認状況" : "Check status"} className="flex flex-wrap border-b border-[var(--border)]">
              {statusItems.map((it) => {
                const active = status === it.key;
                return (
                  <button
                    key={it.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatus(it.key)}
                    className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--freya-blue)] text-[var(--freya-blue)]"
                        : "border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{it.icon}</span>
                    {it.label}
                    <span
                      className={`freya-tabular min-w-[20px] rounded-full px-1.5 py-0.5 text-[11px] leading-none text-center ${
                        active ? "bg-[var(--freya-blue)] text-white" : "bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {it.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={isJa ? "種類で絞り込み" : "Filter by type"}>
              <span className="freya-label mr-1">{isJa ? "種類" : "Type"}</span>
              {categoryItems.map((it) => {
                const active = category === it.key;
                const off = it.disabled && !active;
                return (
                  <button
                    key={it.key}
                    type="button"
                    aria-pressed={active}
                    disabled={off}
                    onClick={() => setCategory(it.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--freya-blue)] bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]"
                        : off
                          ? "border-[var(--border)] text-[var(--text-muted)] opacity-50 cursor-not-allowed"
                          : "border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {it.icon && <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{it.icon}</span>}
                    {it.label}
                    <span className="freya-tabular opacity-70">{it.badge}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {loading && !report ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="freya-card h-[300px] animate-pulse" />
              ))}
            </div>
          ) : groups.length === 0 ? (
            status === "unchecked" && byFactory.length > 0 ? (
              <EmptyState
                icon="task_alt"
                title={isJa ? "すべて確認済です" : "Everything here is checked"}
              >
                {isJa ? "確認済の項目は「確認済」タブで見られます。" : "Checked items are in the Checked tab."}
              </EmptyState>
            ) : (
              <EmptyState icon="task_alt" title={isJa ? "この条件で目立った点はありません" : "Nothing unusual in this filter"} />
            )
          ) : (
            groups.map((g) => (
              <section key={g.key} className="space-y-3">
                <h2 className="text-h3 text-[var(--text-primary)]">
                  {isJa ? g.ja : g.en} <span className="font-normal text-[var(--text-muted)]">· {g.items.length}</span>
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {g.items.map((f) => (
                    <ReportCard
                      key={f.id}
                      finding={f}
                      text={texts.get(f.id)}
                      isJa={isJa}
                      checked={checked.has(f.id)}
                      comments={activity[f.id]?.comments || 0}
                      onOpen={() => openCard(f.id)}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </>
      )}
        </>
      )}

      {openFinding && (
        <ReportDetailView
          finding={openFinding}
          text={texts.get(openFinding.id)}
          isJa={isJa}
          isDark={isDark}
          date={longDate(date, isJa)}
          checked={checked.has(openFinding.id)}
          checkInfo={activity[openFinding.id]?.check || null}
          comments={<ReportComments date={date} findingId={openFinding.id} title={texts.get(openFinding.id)?.title || ""} isJa={isJa} onChanged={loadActivity} refreshKey={commentsTick} />}
          onToggleCheck={() => requestToggleCheck(openFinding.id)}
          onClose={closeDetail}
          onOpenRecord={(r) => openRecord(r)}
          onOpenLeader={(name, fac) => setLeaderView({ name, factory: fac })}
          onOpenBypass={setBypassView}
          onOpenWorker={(w) => setRecordsView({ kind: "worker", ...w })}
          onOpenGroup={(g) => setRecordsView({ kind: "group", ...g })}
          onOpenCalc={(item, unit) => setCalcView({ item, unit })}
          onOpenDay={setDayView}
          escDisabled={Boolean(checkPrompt || modalRecord || leaderView || stopCall || bypassView || recordsView || calcView || dayView)}
        />
      )}

      {checkPrompt && (
        <CheckCommentModal
          title={texts.get(checkPrompt)?.title || ""}
          isJa={isJa}
          onCancel={closeCheckPrompt}
          onConfirm={confirmCheck}
        />
      )}

      {calcView && openFinding && (
        <CalcModal
          item={calcView.item}
          unit={calcView.unit}
          isJa={isJa}
          sevColor={(SEVERITY_META[openFinding.sev] || SEVERITY_META.info).color}
          onClose={closeCalc}
          onOpenRecord={(r) => openRecord(r)}
        />
      )}

      {dayView && openFinding && (
        <TrendDayModal
          date={date}
          findingId={openFinding.id}
          day={dayView}
          title={texts.get(openFinding.id)?.trendLabel || ""}
          isJa={isJa}
          onClose={closeDay}
          onOpenRecord={(r) => openRecord(r)}
        />
      )}

      {bypassView && (
        <BypassDetailModal bypass={bypassView} isJa={isJa} onClose={closeBypass} onOpenLeader={(name, fac) => setLeaderView({ name, factory: fac })} />
      )}

      {recordsView && <ReportRecordsModal target={recordsView} date={date} isJa={isJa} onClose={closeRecordsView} onOpenRecord={(r) => openRecord(r)} />}

      {leaderView && (
        <LeaderCallsModal
          leaderName={leaderView.name}
          factory={leaderView.factory}
          date={date}
          isJa={isJa}
          onClose={closeLeader}
          onOpenCall={setStopCall}
        />
      )}

      {stopCall && (
        <StopCallDetailModal
          open
          onClose={closeStopCall}
          record={stopCall.parentRecord}
          stopCallEntry={stopCall}
          allStopCalls={stopCall.parentRecord?.StopCall?.records || []}
          zIndex="z-[80]"
        />
      )}

      {modalRecord && (
        // z-[80]: above the full-screen card view (z-60) and the list modals (z-70).
        <RecordDetailModal record={modalRecord} processName={modalProcess} onClose={closeRecord} zIndex="z-[80]" />
      )}
    </section>
  );
}
