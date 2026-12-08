import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../contexts/LanguageContext";
import { fetchDailyReportList } from "../services/api";
import { readChecked, useDailyReportCount, todayLocal, liveAlertId } from "../hooks/useDailyReportCount";
import { CATEGORY_META, SEVERITY_META, describeFinding, findingMachines } from "../utils/dailyReportText";
import "./dailyReport/dailyReport.css";
import useEscapeClose from "../hooks/useEscapeClose";
import { setAttention, useAttention } from "../utils/attention";
import { playNotifySound } from "../utils/notifySound";
import LiveAlertModal from "./LiveAlertModal";

const PAGE_SIZE = 15;

/**
 * Top-bar bell: live NG alerts of runs still in progress (>= 3% NG, not acknowledged) on top,
 * then today's Daily Report findings. Opens a popup list that loads 15 findings at a time
 * ("Load more"); clicking an item opens that card (or the live section) on the report page.
 */
export default function NotificationBell() {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const isJa = language === "ja";
  const { count, newTick, liveAlerts, liveRule } = useDailyReportCount();
  // Shake the bell when a new finding arrives (newTick only rises for findings not seen before).
  const [shake, setShake] = useState(0);
  const lastTick = useRef(0);
  useEffect(() => {
    if (newTick <= lastTick.current) return undefined;
    lastTick.current = newTick;
    setAttention("bell", true); // pulse until the bell is pressed
    playNotifySound("bell");
    const start = setTimeout(() => setShake(newTick), 0);
    const stop = setTimeout(() => setShake(0), 1300);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [newTick]);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState({ date: "", items: [], total: 0, hasMore: false });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(null);

  const loadPage = (offset) => {
    setLoading(true);
    setError("");
    const date = todayLocal();
    // Checked findings are left out, like the report's default "Unchecked" view.
    fetchDailyReportList(date, { offset, limit: PAGE_SIZE, exclude: [...readChecked(date)] })
      .then((page) => {
        setList((prev) => ({
          date: page.date,
          total: page.total,
          hasMore: page.hasMore,
          items: offset === 0 ? page.items : prev.items.concat(page.items),
        }));
      })
      .catch((e) => setError(e.message || "Failed to load"))
      .finally(() => setLoading(false));
  };

  const pulse = useAttention("bell");
  const toggle = () => {
    setAttention("bell", false);
    const next = !open;
    setOpen(next);
    if (next) loadPage(0); // always start from the first 15 when opened
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  // Escape closes the dropdown (shared stack with the modals)
  useEscapeClose(() => setOpen(false), open);

  const goTo = (path) => {
    setOpen(false);
    navigate(path);
  };

  const label = count ? t("dailyReportBell", { n: count }) : t("reports");

  return (
    <div className="relative" ref={ref}>
      <LiveAlertModal alerts={liveAlerts} rule={liveRule} isJa={isJa} onOpenReport={() => goTo(`/factory/reports?date=${todayLocal()}&live=1`)} />
      <button
        className={`relative p-2 rounded-xl transition-all ${open ? "text-primary bg-primary/10" : "text-outline hover:text-primary hover:bg-primary/10"}`}
        type="button"
        onClick={toggle}
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="true"
      >
        {pulse && <span className="bell-pulse pointer-events-none absolute inset-0 rounded-xl" aria-hidden="true" />}
        <span key={shake} className={`material-symbols-outlined ${shake ? "bell-shake" : ""}`}>{shake ? "notifications_active" : "notifications"}</span>
        {count > 0 && (
          <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-on-primary text-[10px] font-bold leading-[18px] text-center tabular-nums shadow-sm">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2.5 w-[380px] max-w-[calc(100vw-24px)] rounded-2xl border border-white/20 dark:border-white/10 bg-surface/95 dark:bg-[rgba(15,18,32,0.96)] backdrop-blur-xl shadow-2xl z-50 animate-in fade-in slide-in-from-top-2 duration-150 overflow-hidden">
          <div className="px-4 py-3 border-b border-separator/40 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-outline">{isJa ? "デイリーレポート" : "Daily report"}</p>
              <p className="text-sm font-semibold text-on-surface truncate">
                {isJa
                  ? `本日（${list.date || todayLocal()}）· 未確認 ${list.total || 0}件${liveAlerts.length ? ` · 生産中 ${liveAlerts.length}件` : ""}`
                  : `Today (${list.date || todayLocal()}) · ${list.total || 0} unchecked${liveAlerts.length ? ` · ${liveAlerts.length} live` : ""}`}
              </p>
            </div>
            <span className="material-symbols-outlined text-outline" style={{ fontSize: 18 }}>summarize</span>
          </div>

          <div className="max-h-[60vh] overflow-y-auto p-1.5">
            {liveAlerts.length > 0 && (
              <ul className="space-y-0.5 mb-1 pb-1 border-b border-separator/40">
                {liveAlerts.map((a) => (
                  <li key={liveAlertId(a)}>
                    <button
                      type="button"
                      onClick={() => goTo(`/factory/reports?date=${todayLocal()}&live=1`)}
                      className="w-full flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all hover:bg-primary/10"
                    >
                      <span className="relative mt-1.5 flex h-2.5 w-2.5 flex-shrink-0 mx-[4px]">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold leading-snug text-on-surface">
                          {isJa ? `${a.machine}：生産中の不良率が高い（${a.背番号}）` : `${a.machine}: high NG in a run in progress (${a.背番号})`}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-outline truncate">
                          {a.factory}{a.worker ? ` · ${a.worker}` : ""} · <span className="font-semibold text-[var(--status-defect)]">{a.pct}%</span> · NG {a.ng}/{a.pieces}
                          {a.ack ? (isJa ? ` · 前回 ${a.ack.pct}% で確認済み` : ` · acknowledged at ${a.ack.pct}%`) : ""}
                        </span>
                      </span>
                      <span className="flex-shrink-0 rounded-full bg-red-600 px-2 h-5 leading-5 text-[10px] font-bold text-white">{isJa ? "生産中" : "Live"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error ? (
              <p className="px-3 py-6 text-center text-sm text-[var(--status-defect)]">{error}</p>
            ) : list.items.length === 0 && loading ? (
              Array.from({ length: 4 }).map((_, i) => <div key={i} className="m-1.5 h-14 rounded-xl bg-[var(--surface-subtle)] animate-pulse" />)
            ) : list.items.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-outline">{isJa ? "未確認の項目はありません" : "Nothing left to check"}</p>
            ) : (
              <ul className="space-y-0.5">
                {list.items.map((f) => {
                  const text = describeFinding({ ...f, _date: list.date }, isJa);
                  const cat = CATEGORY_META[f.cat] || CATEGORY_META.data;
                  const sev = SEVERITY_META[f.sev] || SEVERITY_META.info;
                  return (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => goTo(`/factory/reports?date=${list.date}&open=${encodeURIComponent(f.id)}`)}
                        className="w-full flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all hover:bg-primary/10"
                      >
                        <span className="material-symbols-outlined mt-0.5 flex-shrink-0" style={{ fontSize: 18, color: cat.color }}>{cat.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold leading-snug text-on-surface">{text.title}</span>
                          <span className="mt-0.5 block text-[11px] text-outline truncate">
                            {f.facs.join(" · ")}{findingMachines(f, text.title) ? ` · ${findingMachines(f, text.title)}` : ""} · <span className="font-semibold" style={{ color: sev.color }}>{text.big}</span> · {text.normal}
                          </span>
                        </span>
                        <span className={`${sev.className} flex-shrink-0 !h-5 !px-2 !text-[10px]`}>{isJa ? sev.ja : sev.en}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="px-3 py-2.5 border-t border-separator/40 flex items-center justify-between gap-2">
            {list.hasMore ? (
              <button
                type="button"
                onClick={() => loadPage(list.items.length)}
                disabled={loading}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 disabled:opacity-50 flex items-center gap-1.5"
              >
                <span className={`material-symbols-outlined ${loading ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>{loading ? "progress_activity" : "expand_more"}</span>
                {isJa ? `さらに読み込む（${list.items.length} / ${list.total}）` : `Load more (${list.items.length} of ${list.total})`}
              </button>
            ) : (
              <span className="px-1 text-[11px] text-outline">{list.total ? (isJa ? `全${list.total}件を表示` : `All ${list.total} shown`) : ""}</span>
            )}
            <button
              type="button"
              onClick={() => goTo(`/factory/reports${list.date ? `?date=${list.date}` : ""}`)}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-primary/10 flex items-center gap-1"
            >
              {isJa ? "レポートを開く" : "Open daily report"}
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>arrow_forward</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
