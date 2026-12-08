import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../contexts/LanguageContext";
import { useDigitalTwin } from "../hooks/useDigitalTwin";
import { useDashboardLayout } from "../hooks/useDashboardLayout";
import { useRecordModal } from "../hooks/useRecordModal";
import CameraModal from "../components/CameraModal";
import RecordDetailModal from "../components/RecordDetailModal";
import AICopilotPanel from "../components/dashboard/AICopilotPanel";
import AIShapeRenderer from "../components/dashboard/AIShapeRenderer";
import MachineDrawer from "../components/twin/MachineDrawer";
import { getFactory3DLayout, has3DLayout, machineIdsFor, normalizeFactoryMachineId } from "../data/factoryLayouts";
import { SCNA_KENSA_IDS } from "../data/factoryLayouts/scna";
import { useSelectedFactory, useTwinFactories } from "../hooks/useTwinFactories";
import { useAlertChime } from "../hooks/useAlertChime";
import { useLiveDefects } from "../hooks/useLiveDefects";
import FactoryPicker from "../components/panels/FactoryPicker";
import { STATUS_ORDER, STATUS_THEME, effectiveStatus, formatNumber } from "../components/twin/twinTheme";
import { applyDemo, isDemoMode } from "../components/twin/twinDemo";
import PanelSlot from "../components/panels/PanelSlot";
import WidgetPicker from "../components/panels/WidgetPicker";
import LayoutSwitcher from "../components/panels/LayoutSwitcher";
import TwinPanel from "../components/panels/TwinPanel";
import MachineBoardPanel from "../components/panels/MachineBoardPanel";
import TimelinePanel from "../components/panels/TimelinePanel";
import AlertsPanel from "../components/panels/AlertsPanel";
import GoalPanel from "../components/panels/GoalPanel";
import GoalCalcModal from "../components/twin/GoalCalcModal";
import PiecesCalcModal from "../components/twin/PiecesCalcModal";
import TimelineModal from "../components/panels/TimelineModal";
import WorkersPanel from "../components/panels/WorkersPanel";
import LegacyCardPanel, { LegacyDataLoader } from "../components/panels/LegacyCardPanel";
import { attentionUnits, buildUnits } from "../components/panels/twinUnits";
import { AI_CARD_TO_WIDGET, LAYOUT_MODES, RIGHT_EDGE_SLOTS, WIDGETS } from "../components/panels/widgetRegistry";
import "../components/twin/twin.css";
import "../components/panels/panels.css";
import useEscapeClose from "../hooks/useEscapeClose";

const DEFAULT_STREAM = "tapo_cam";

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

function KpiCard({ icon, label, value, unit, color, progress, title, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`twin-kpi ${onClick ? "twin-kpi--clickable" : ""}`}
      style={{ "--kpi-color": color }}
      title={title}
    >
      <div className="twin-kpi__icon">
        <span className="material-symbols-outlined">{icon}</span>
      </div>
      <div className="twin-kpi__body">
        <div className="twin-kpi__label">{label}</div>
        <div className="twin-kpi__value">
          {value}
          {unit && <small>{unit}</small>}
        </div>
      </div>
      {progress !== undefined && (
        <div className="twin-kpi__bar">
          <span style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
        </div>
      )}
    </Tag>
  );
}

/** Picks the factory, then renders its dashboard. `key` remounts everything on switch. */
export default function DashboardPage() {
  const [factory, setFactory] = useSelectedFactory();
  const factories = useTwinFactories();
  return <FactoryDashboard key={factory} factory={factory} factories={factories} onFactoryChange={setFactory} />;
}

function FactoryDashboard({ factory, factories, onFactoryChange }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const isDark = useIsDarkMode();
  const navigate = useNavigate();
  const { data: liveData, loading, error, lastRefresh, refresh } = useDigitalTwin(factory);
  const demo = isDemoMode();
  const data = useMemo(() => (demo ? applyDemo(liveData, factory) : liveData), [demo, liveData, factory]);
  const has3D = has3DLayout(factory);
  // Live NG per machine + the defects behind it (3D NG alert at 3% / 5 NG, drawer Defects card)
  const liveDefects = useLiveDefects(demo ? null : factory, data?.productionDate);

  const { mode, slots, allSlots, setMode, setSlotWidget, applySlots, resetMode } = useDashboardLayout(factory);
  const { modalRecord, modalProcess, openRecord, closeRecord } = useRecordModal();

  const [selectedId, setSelectedId] = useState(null);
  const [goalCalcOpen, setGoalCalcOpen] = useState(false);
  const [piecesCalcOpen, setPiecesCalcOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [camera, setCamera] = useState(null);
  const [pickerSlot, setPickerSlot] = useState(null);
  const [legacy, setLegacy] = useState(null);
  const [highlighted, setHighlighted] = useState(null);
  const [spotlight, setSpotlight] = useState(null);
  const highlightTimer = useRef(null);

  const machinesById = useMemo(() => {
    const map = {};
    const layout3d = has3D ? getFactory3DLayout(factory) : null;
    const defaultSpecs = layout3d?.defaultSpecs || {};
    const defaultPairs = new Map();
    (layout3d?.pairs || []).forEach(([a, b]) => {
      defaultPairs.set(a, b);
      defaultPairs.set(b, a);
    });

    (data?.machines || []).forEach((m) => {
      const canonicalId = normalizeFactoryMachineId(m.id, factory);
      const spec = defaultSpecs[canonicalId] || {};
      const defaultPartner = defaultPairs.get(canonicalId);
      const normalizedPair = m.pair
        ? { ...m.pair, partner: normalizeFactoryMachineId(m.pair.partner, factory) }
        : defaultPartner
          ? { partner: defaultPartner, together: false }
          : null;
      const merged = {
        ...spec,
        ...m,
        id: canonicalId,
        pair: normalizedPair,
      };
      map[m.id] = merged;
      map[canonicalId] = merged;
    });

    // Seed fallback entries for 3D layout machines not yet present in backend payload
    if (layout3d) {
      const allIds = machineIdsFor(factory);
      allIds.forEach((id) => {
        if (!map[id]) {
          const spec = defaultSpecs[id] || {};
          const partner = defaultPairs.get(id);
          map[id] = {
            id,
            status: "off",
            todayCycles: 0,
            pieces: null,
            ...spec,
            pair: partner ? { partner, together: false } : null,
          };
        }
      });
    }

    return map;
  }, [data, factory, has3D]);

  // 小瀬: the fixed floor map. Other factories: machines used in the last 30 days.
  const machineIds = useMemo(() => machineIdsFor(factory, data?.machines || []), [factory, data]);
  const floorMachines = useMemo(
    () => machineIds.map((id) => machinesById[id]).filter(Boolean),
    [machineIds, machinesById]
  );

  const units = useMemo(() => buildUnits(machinesById, machineIds), [machinesById, machineIds]);
  const attention = useMemo(() => attentionUnits(units), [units]);
  const [chimeOn, toggleChime] = useAlertChime(attention);

  // ── Summary over the machines on the floor ──
  const summary = useMemo(() => {
    const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
    let pieces = 0;
    machineIds.forEach((id) => {
      const m = machinesById[id];
      counts[effectiveStatus(m)] += 1;
    });
    // Pieces per UNIT: machines running together share one piece count, so summing every machine counted pairs twice
    units.forEach((u) => { pieces += u.pieces || 0; });
    const goal = data?.goal || 0;
    // Goal % counts only the machines in today's production plan (a pair counts when either machine is planned);
    // no plan with machines -> every machine, as before.
    const planned = new Set((data?.plannedMachines || []).map((x) => String(x).toUpperCase()));
    let goalPieces = 0;
    units.forEach((u) => {
      if (!planned.size || u.ids.some((id) => planned.has(String(id).toUpperCase()))) goalPieces += u.pieces || 0;
    });
    return {
      counts,
      total: machineIds.length,
      running: counts.running,
      pieces,
      goal,
      goalPieces,
      goalPlanned: planned.size > 0,
      goalPct: goal > 0 ? Math.round((goalPieces / goal) * 100) : null,
    };
  }, [machineIds, machinesById, units, data]);

  const selected = selectedId ? machinesById[selectedId] || { id: selectedId, status: "off" } : null;
  // Inspection tables (IT1 / IT2) have their own drawer inside the twin panel
  const isKensaSelected = Boolean(selectedId) && SCNA_KENSA_IDS.includes(selectedId) && factory === "SCNA";
  const selectedPartner = selected?.pair?.together ? machinesById[selected.pair.partner] : null;

  // Escape closes the machine drawer (shared stack with the modals)
  useEscapeClose(() => setSelectedId(null), Boolean(selectedId));

  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  const needsLegacy = slots.some((id) => WIDGETS[id]?.legacy);

  const flashSlot = useCallback((widgetId) => {
    setHighlighted(widgetId);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlighted(null), 6000);
  }, []);

  // ── AI copilot still answers with the old card names: map them onto the slots ──
  const handleAiLayout = useCallback((cardOrder = [], highlightCard, uiAction) => {
    const widgets = cardOrder.map((c) => AI_CARD_TO_WIDGET[c]).filter((w) => w && w !== "twin");
    if (widgets.length) {
      const targetMode = mode === 1 ? 3 : mode;
      const list = [...allSlots[targetMode]];
      let k = 0;
      list.forEach((id, i) => {
        if (id === "twin" || k >= widgets.length) return;
        list[i] = widgets[k++];
      });
      applySlots(targetMode, list);
    }
    const hl = AI_CARD_TO_WIDGET[highlightCard];
    if (hl) flashSlot(hl);

    if (uiAction?.spotlight) {
      setSpotlight(uiAction.spotlight);
    } else if (uiAction?.activeWorkers?.length) {
      setSpotlight({
        type: "workers",
        title: `Active Personnel Shift Overview — ${uiAction.factory || factory} Factory`,
        summary: `Zero-noise breakdown of ${uiAction.activeWorkers.length} active operators and their machine assignments today.`,
        factory: uiAction.factory || factory,
        workers: uiAction.activeWorkers,
      });
    }
  }, [mode, allSlots, applySlots, flashSlot, factory]);

  const askAI = useCallback(() => setChatOpen(true), []);
  const openCamera = useCallback((cam = factory, stream = DEFAULT_STREAM) => setCamera({ factory: cam, stream }), [factory]);

  const renderWidget = (widgetId, index) => {
    switch (widgetId) {
      case "twin":
        return (
          <TwinPanel
            factory={factory}
            machinesById={machinesById}
            selectedId={selectedId}
            onSelect={setSelectedId}
            isDark={isDark}
            isJa={isJa}
            attention={attention}
            counts={summary.counts}
            hasData={Boolean(data)}
            error={error}
            loading={loading}
            drawerCovers={RIGHT_EDGE_SLOTS[mode].includes(index)}
            has3D={has3D}
            units={units}
            hasSensors={Boolean(data?.hasCycleSensors)}
            kensaToday={data?.kensaToday || null}
            defectsByMachine={liveDefects.byMachine}
            onOpenCamera={(streamId) => openCamera(factory, streamId)}
          />
        );
      case "machines":
        return <MachineBoardPanel units={units} selectedId={selectedId} onSelect={setSelectedId} isJa={isJa} />;
      case "timeline":
        return (
          <TimelinePanel
            machines={floorMachines}
            selectedMachineId={selectedId}
            onSelectMachine={setSelectedId}
            isJa={isJa}
          />
        );
      case "alerts":
        return <AlertsPanel attention={attention} onSelect={setSelectedId} isJa={isJa} hasData={Boolean(data)} />;
      case "goal":
        return <GoalPanel summary={summary} units={units} onSelect={setSelectedId} onGoalClick={() => setGoalCalcOpen(true)} isJa={isJa} />;
      case "workers":
        return <WorkersPanel units={units} onSelect={setSelectedId} isJa={isJa} hasData={Boolean(data)} />;
      default:
        return (
          <LegacyCardPanel
            widgetId={widgetId}
            legacy={legacy}
            onAskAI={askAI}
            onRecordClick={openRecord}
            onOpenCamera={openCamera}
          />
        );
    }
  };

  const refreshLabel = lastRefresh
    ? lastRefresh.toLocaleTimeString(isJa ? "ja-JP" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "—";

  const areas = LAYOUT_MODES[mode].areas;

  return (
    <section className="w-full max-w-full min-w-0 min-h-screen lg:min-h-0 lg:h-dvh lg:max-h-screen flex flex-col gap-2 pt-[60px] px-3 sm:px-4 md:px-5 pb-2.5 lg:overflow-hidden overflow-x-hidden">
      {needsLegacy && <LegacyDataLoader onData={setLegacy} />}

      {/* ── Header: title + 3 compact KPI pills + actions ── */}
      <header className="flex flex-col xl:flex-row xl:items-center gap-2 min-w-0 flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-[170px] flex-shrink-0">
          <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 26 }}>factory</span>
          <div>
            <FactoryPicker factory={factory} factories={factories} onChange={onFactoryChange} isJa={isJa} />
            <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1.5 leading-tight">
              <span className={`w-1.5 h-1.5 rounded-full ${error ? "bg-rose-500" : "bg-emerald-500 animate-pulse"}`} />
              {isJa ? "ライブ" : "Live"} · {refreshLabel}
              {demo && (
                <button
                  type="button"
                  id="dashboard-exit-preview"
                  onClick={() => {
                    const url = new URL(window.location.href);
                    url.searchParams.delete("demo");
                    window.location.assign(url);
                  }}
                  className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-500 hover:bg-amber-600 text-white text-[9.5px] font-bold flex items-center gap-1"
                  title={isJa ? "サンプルデータ表示中 — クリックで実データに戻る" : "Sample data — click to show live data"}
                >
                  {isJa ? "サンプルデータ ✕" : "SAMPLE DATA ✕"}
                </button>
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-0">
          <KpiCard
            icon="precision_manufacturing"
            label={isJa ? "稼働中の設備" : "Machines running"}
            value={summary.running}
            unit={`/ ${summary.total}`}
            color={STATUS_THEME.running.color}
            progress={summary.total ? (summary.running / summary.total) * 100 : 0}
            onClick={() => setTimelineOpen(true)}
            title={isJa ? "クリックで設備ごとのタイムラインを表示" : "Click for each machine's timeline"}
          />
          <KpiCard
            icon="inventory_2"
            label={isJa ? "本日の生産数" : "Pieces today"}
            value={formatNumber(summary.pieces)}
            unit={isJa ? "個" : "pcs"}
            color="#3b82f6"
            onClick={() => setPiecesCalcOpen(true)}
            title={isJa ? "クリックで内訳を表示" : "Click to see how this is counted"}
          />
          <KpiCard
            icon="flag"
            label={isJa ? "本日の目標達成率" : "Goal today"}
            value={summary.goalPct === null ? "—" : summary.goalPct}
            unit={summary.goalPct === null ? "" : `% (${formatNumber(summary.goal)})`}
            color="#a855f7"
            progress={summary.goalPct ?? 0}
            onClick={() => setGoalCalcOpen(true)}
            title={
              summary.goalPlanned
                ? isJa
                  ? `計画に入っている設備のみ：${formatNumber(summary.goalPieces)} / ${formatNumber(summary.goal)}個`
                  : `Planned machines only: ${formatNumber(summary.goalPieces)} of ${formatNumber(summary.goal)} pcs`
                : isJa
                  ? "本日の計画に設備がないため、全設備で計算しています"
                  : "No machines in today's plan, so every machine is counted"
            }
          />
        </div>

        <div className="flex items-center gap-1.5 self-end xl:self-center flex-shrink-0">
          <LayoutSwitcher mode={mode} onChange={setMode} isJa={isJa} />
          <button
            type="button"
            onClick={() => { refresh(); legacy?.refresh?.(); }}
            className="twin-icon-btn"
            title={isJa ? "更新" : "Refresh"}
            aria-label={isJa ? "更新" : "Refresh"}
          >
            <span className={`material-symbols-outlined ${loading ? "animate-spin" : ""}`}>refresh</span>
          </button>
          <button
            type="button"
            id="dashboard-chime-toggle"
            onClick={toggleChime}
            className={`twin-icon-btn ${chimeOn ? "is-on" : ""}`}
            aria-pressed={chimeOn}
            title={isJa ? (chimeOn ? "アラート音: オン" : "アラート音: オフ") : (chimeOn ? "Alert sound: on" : "Alert sound: off")}
            aria-label={isJa ? "アラート音" : "Alert sound"}
          >
            <span className="material-symbols-outlined">{chimeOn ? "notifications_active" : "notifications_off"}</span>
          </button>
          <button
            type="button"
            id="dashboard-view-reports"
            onClick={() => navigate("/factory/reports")}
            className="h-9 px-3 rounded-[10px] border text-xs font-bold flex items-center gap-1.5 transition-colors bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border)] hover:bg-[var(--surface-hover)]"
            title={isJa ? "本日のデイリーレポートを開く" : "Open today's daily report"}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>summarize</span>
            {isJa ? "レポートを見る" : "View reports"}
          </button>
          <button
            type="button"
            onClick={() => setChatOpen((v) => !v)}
            className={`h-9 px-3 rounded-[10px] border text-xs font-bold flex items-center gap-1.5 transition-colors ${
              chatOpen
                ? "bg-[var(--freya-blue)] text-white border-[var(--freya-blue)]"
                : "bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border)] hover:bg-[var(--surface-hover)]"
            }`}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>smart_toy</span>
            {isJa ? "AIチャット" : "AI chat"}
          </button>
        </div>
      </header>

      {/* ── Body: layout grid + collapsible AI chat ── */}
      <div className="flex-1 min-h-0 min-w-0 flex gap-3 overflow-hidden">
        <div className="relative flex-1 min-w-0 min-h-0 flex overflow-hidden">
          <div className={`dash-grid dash-grid--${mode}`}>
            {slots.map((widgetId, i) => (
              <PanelSlot
                key={widgetId}
                widgetId={widgetId}
                area={areas[i]}
                highlighted={highlighted === widgetId}
                onChange={() => setPickerSlot(i)}
                isJa={isJa}
                flush={widgetId === "twin"}
                title={widgetId === "twin" && !has3D ? (isJa ? "工場フロア" : "Factory floor") : undefined}
              >
                {renderWidget(widgetId, i)}
              </PanelSlot>
            ))}
          </div>

          <TimelineModal
            open={timelineOpen}
            onClose={() => setTimelineOpen(false)}
            machines={floorMachines}
            running={summary.running}
            total={summary.total}
            factory={factory}
            date={data?.productionDate}
            selectedId={selectedId}
            onSelectMachine={setSelectedId}
            isJa={isJa}
          />
          <PiecesCalcModal open={piecesCalcOpen} onClose={() => setPiecesCalcOpen(false)} total={summary.pieces} units={units} data={data} isJa={isJa} />
          <GoalCalcModal open={goalCalcOpen} onClose={() => setGoalCalcOpen(false)} summary={summary} units={units} data={data} isJa={isJa} />
          <MachineDrawer
            machine={isKensaSelected ? null : selected}
            partner={selectedPartner}
            isJa={isJa}
            factory={factory}
            productionDate={data?.productionDate}
            refreshKey={lastRefresh ? +new Date(lastRefresh) : 0}
            liveDefects={liveDefects}
            onClose={() => setSelectedId(null)}
            onCamera={() => openCamera()}
            onDetails={() => navigate("/factoryStatus")}
          />

          {spotlight && (
            <div className="dash-spotlight">
              <AIShapeRenderer spotlight={spotlight} onClose={() => setSpotlight(null)} onAskAI={askAI} />
            </div>
          )}
        </div>

        {chatOpen && (
          <div className="hidden lg:block w-80 xl:w-96 flex-shrink-0 min-h-0">
            <AICopilotPanel
              currentPersona="plant_operations"
              kpiContext={{ factory, ...summary }}
              onReorderCards={handleAiLayout}
              onReset={() => { setSpotlight(null); setHighlighted(null); }}
              onClose={() => setChatOpen(false)}
            />
          </div>
        )}
      </div>

      <WidgetPicker
        open={pickerSlot !== null}
        currentId={pickerSlot !== null ? slots[pickerSlot] : null}
        usedIds={slots}
        isJa={isJa}
        onPick={(id) => { setSlotWidget(pickerSlot, id); setPickerSlot(null); }}
        onReset={() => { resetMode(); setPickerSlot(null); }}
        onClose={() => setPickerSlot(null)}
      />

      {camera && (
        <CameraModal
          factory={camera.factory || factory}
          stream={camera.stream || DEFAULT_STREAM}
          onClose={() => setCamera(null)}
        />
      )}

      {modalRecord && (
        <RecordDetailModal record={modalRecord} processName={modalProcess} onClose={closeRecord} />
      )}
    </section>
  );
}
