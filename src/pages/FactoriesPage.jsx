import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useDashboardData } from "../hooks/useDashboardData";
import FactoryCard from "../components/FactoryCard";
import PageHeader from "../components/PageHeader";
import RecordDetailModal from "../components/RecordDetailModal";
import FirstFactoryDetailModal from "../components/FirstFactoryDetailModal";
import { getDefectStatus } from "../utils/statusHelpers";
import { useRecordModal } from "../hooks/useRecordModal";
import { useLanguage } from "../contexts/LanguageContext";
import LiquidSegmentedControl from "../components/LiquidSegmentedControl";
import FactorySpaceView from "../components/factorySpace/FactorySpaceView";

const TAB_KEY = "freya.factoryList.tab";
const FOCUS_KEY = "freya.factoryList.spaceFocus";

const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const fsSupported = () =>
  typeof document !== "undefined" && Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const TABS = [
  { key: "cards", label: "Cards", labelJa: "カード" },
  { key: "space", label: "Space view", labelJa: "スペースビュー" },
];

export default function FactoriesPage() {
  const { factories, loading, error, refresh } = useDashboardData();
  const navigate = useNavigate();
  const { modalRecord, modalProcess, openRecord, closeRecord } = useRecordModal();
  const { t } = useLanguage();

  const [firstFactoryRoll, setFirstFactoryRoll] = useState(null);
  const [showFirstFactoryModal, setShowFirstFactoryModal] = useState(false);
  // tab lives in the address (/factories/cards, /factories/space); plain /factories
  // opens the tab used last in this browser
  const { tab: tabParam } = useParams();
  const savedTab = () => {
    try {
      return localStorage.getItem(TAB_KEY) === "space" ? "space" : "cards";
    } catch {
      return "cards";
    }
  };
  const tab = TABS.some((x) => x.key === tabParam) ? tabParam : savedTab();
  useEffect(() => {
    if (tabParam !== tab) navigate(`/factories/${tab}`, { replace: true });
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch {
      // ignore
    }
  }, [tab, tabParam, navigate]);
  const changeTab = (key) => navigate(`/factories/${key}`);
  const { language } = useLanguage();
  const isJa = language === "ja";

  // Space view focus mode: the canvas covers the whole window (side menu and
  // top bar hidden). Remembered in this browser. Full screen = focus mode plus
  // the browser's own full screen (tabs and address bar hidden too).
  const [focus, setFocus] = useState(() => {
    try {
      return localStorage.getItem(FOCUS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [isFullscreen, setIsFullscreen] = useState(() => typeof document !== "undefined" && Boolean(fsElement()));
  const inFocus = tab === "space" && focus;

  const setFocusSaved = useCallback((on) => {
    setFocus(on);
    try {
      localStorage.setItem(FOCUS_KEY, on ? "1" : "0");
    } catch {
      // ignore
    }
  }, []);

  const exitFullscreen = () => {
    if (!fsElement()) return;
    (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  };

  const toggleFocus = () => {
    if (inFocus) {
      exitFullscreen();
      setFocusSaved(false);
    } else {
      setFocusSaved(true);
    }
  };

  const toggleFullscreen = () => {
    if (fsElement()) {
      exitFullscreen();
      return;
    }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    setFocusSaved(true);
    req.call(el)?.catch?.(() => {});
  };

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(fsElement()));
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("freya-space-focus", inFocus);
    return () => document.body.classList.remove("freya-space-focus");
  }, [inFocus]);

  // leaving the Space tab (or the page) ends browser full screen
  useEffect(() => {
    if (tab !== "space") exitFullscreen();
  }, [tab]);
  useEffect(() => () => exitFullscreen(), []);

  // Esc leaves focus mode, unless it was meant for something else (a text box,
  // a table selection, a menu). In browser full screen the browser takes Esc
  // first and only leaves full screen; focus mode stays.
  useEffect(() => {
    if (!inFocus) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("[data-space-modal], [role='dialog'], [aria-modal='true']")) return;
      // the canvas marks an Esc it used (clear selection, close a menu) with
      // preventDefault; check after every listener has run
      setTimeout(() => {
        if (!e.defaultPrevented) setFocusSaved(false);
      }, 0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inFocus, setFocusSaved]);

  const total    = factories.length;
  const normal   = factories.filter((f) => getDefectStatus(f.defectRate).level === "normal").length;
  const warnings = factories.filter((f) => getDefectStatus(f.defectRate).level === "warning").length;
  const critical = factories.filter((f) => getDefectStatus(f.defectRate).level === "high").length;

  const smallBtn = "inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors";

  // Space view: the page title and the big tab switch are replaced by a small
  // switch at the start of the canvas toolbar, so the tables get the height.
  const spaceTabSwitch = (
    <>
      <h1 className="sr-only">{t("factoryListTitle")}</h1>
      <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-hover)] p-0.5 gap-0.5">
        {TABS.map((x) => (
          <button
            key={x.key}
            type="button"
            onClick={() => {
              if (x.key !== "space") setFocusSaved(false);
              changeTab(x.key);
            }}
            className={`h-7 rounded-[4px] px-2.5 text-[11px] font-semibold transition-colors ${
              tab === x.key
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {isJa ? x.labelJa : x.label}
          </button>
        ))}
      </div>
    </>
  );

  const spaceViewButtons = (
    <>
      <button
        type="button"
        className={smallBtn}
        onClick={toggleFocus}
        title={inFocus
          ? (isJa ? "通常表示に戻る (Esc)" : "Back to the normal page (Esc)")
          : (isJa ? "表だけを画面いっぱいに表示" : "Show only the tables, filling the window")}
      >
        <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>
          {inFocus ? "close_fullscreen" : "open_in_full"}
        </span>
        {inFocus ? (isJa ? "戻る" : "Exit focus") : (isJa ? "フォーカス" : "Focus")}
      </button>
      {fsSupported() && (
        <button
          type="button"
          className={smallBtn}
          onClick={toggleFullscreen}
          title={isFullscreen
            ? (isJa ? "全画面を終了 (Esc)" : "Leave full screen (Esc)")
            : (isJa ? "ブラウザの全画面で表示" : "Browser full screen (tabs and address bar hidden)")}
        >
          <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>
            {isFullscreen ? "fullscreen_exit" : "fullscreen"}
          </span>
          {isFullscreen ? (isJa ? "全画面終了" : "Exit full screen") : (isJa ? "全画面" : "Full screen")}
        </button>
      )}
    </>
  );

  return (
    <section
      className={`w-full h-screen px-4 sm:px-6 md:px-8 ${
        tab === "space"
          ? `flex flex-col overflow-hidden ${inFocus ? "!px-2 sm:!px-3 pt-2 pb-2" : "pt-[72px] pb-3"}`
          : "pt-20 overflow-y-auto space-y-6 pb-16"
      }`}
    >
      {tab === "cards" && (
      <PageHeader
        title={t("factoryListTitle")}
        subtitle={(
          <>
            {total} facilit{total === 1 ? "y" : "ies"} {"-"} {normal} normal, {warnings} warning{warnings !== 1 ? "s" : ""}, {critical} critical
          </>
        )}
        className="mb-6 md:flex-row md:items-end md:justify-between"
        actionsClassName="md:justify-end"
        actions={tab === "cards" && (
          <button
            onClick={refresh}
            className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs"
          >
            <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>refresh</span>
            {t("refresh")}
          </button>
        )}
      />
      )}

      {tab === "cards" && (
        <LiquidSegmentedControl items={TABS} activeKey={tab} onChange={changeTab} />
      )}

      {tab === "space" && (
        <div className="flex-1 min-h-0">
          <FactorySpaceView toolbarStart={spaceTabSwitch} toolbarEnd={spaceViewButtons} />
        </div>
      )}

      {/* ── Error banner ── */}
      {tab === "cards" && error && (
        <div className="freya-card rounded-[8px] border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 p-4 mb-6 flex items-center gap-3 text-[var(--status-danger)]">
          <span className="material-symbols-outlined" style={{ fontSize: 20 }}>error</span>
          <p className="text-xs font-semibold">Backend unreachable — showing last cached data. ({error})</p>
        </div>
      )}

      {/* ── Factory grid ── */}
      {tab === "cards" && (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 pb-8">
        {loading && factories.length === 0
          ? Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-5 h-64 animate-pulse" />
            ))
          : factories.map((factory) => (
              <FactoryCard
                key={factory.name}
                factory={factory}
                onClick={() => {
                  navigate(`/factory/${encodeURIComponent(factory.name)}`);
                }}
                onDefectClick={openRecord}
                onPsaRollClick={(roll) => {
                  setFirstFactoryRoll(roll);
                  setShowFirstFactoryModal(true);
                }}
              />
            ))}
      </div>
      )}

      {modalRecord && (
        <RecordDetailModal
          record={modalRecord}
          processName={modalProcess}
          onClose={closeRecord}
        />
      )}

      {showFirstFactoryModal && (
        <FirstFactoryDetailModal
          roll={firstFactoryRoll}
          onClose={() => setShowFirstFactoryModal(false)}
        />
      )}
    </section>
  );
}
