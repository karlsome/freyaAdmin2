import { useEffect, useState } from "react";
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

  const total    = factories.length;
  const normal   = factories.filter((f) => getDefectStatus(f.defectRate).level === "normal").length;
  const warnings = factories.filter((f) => getDefectStatus(f.defectRate).level === "warning").length;
  const critical = factories.filter((f) => getDefectStatus(f.defectRate).level === "high").length;

  return (
    <section
      className={`w-full h-screen pt-20 px-4 sm:px-6 md:px-8 ${
        tab === "space" ? "flex flex-col overflow-hidden pb-4" : "overflow-y-auto space-y-6 pb-16"
      }`}
    >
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

      <LiquidSegmentedControl
        items={TABS}
        activeKey={tab}
        onChange={changeTab}
        className={tab === "space" ? "mb-3 self-start" : ""}
      />

      {tab === "space" && (
        <div className="flex-1 min-h-0">
          <FactorySpaceView />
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
