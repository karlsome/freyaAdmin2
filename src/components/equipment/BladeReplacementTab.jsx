import { useEffect, useMemo, useRef, useState } from "react";
import { query } from "../../services/api";
import { useLanguage } from "../../contexts/LanguageContext";
import SensorDevicePhotoPreviewModal from "../SensorDevicePhotoPreviewModal";
import { BLADE_PREFILTER_REGEX, extractBladeEvents } from "../../utils/bladeReplacement";

const inputCls =
  "rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none transition-all duration-150 focus:border-[var(--freya-blue)] focus:ring-1 focus:ring-[var(--freya-blue)] font-body placeholder:text-[var(--text-muted)]";

const RANGE_PRESETS = [
  { key: "30", days: 30, en: "30 days", ja: "30日" },
  { key: "90", days: 90, en: "90 days", ja: "90日" },
  { key: "365", days: 365, en: "1 year", ja: "1年" },
  { key: "all", days: null, en: "All", ja: "全期間" },
];

const EVENTS_PAGE = 50;

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function daysAgoStr(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayDiff(a, b) {
  return Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
}

const naturalCompare = (a, b) => String(a).localeCompare(String(b), "ja", { numeric: true });

export default function BladeReplacementTab() {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const L = (en, ja) => (isJa ? ja : en);

  const [docs, setDocs] = useState([]);
  const [bladeMaster, setBladeMaster] = useState([]);
  const [selectedBlade, setSelectedBlade] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  const [rangeKey, setRangeKey] = useState("365");
  const [dateFrom, setDateFrom] = useState(daysAgoStr(365));
  const [dateTo, setDateTo] = useState("");
  const [selectedFactories, setSelectedFactories] = useState([]);
  const [search, setSearch] = useState("");
  const [pickedMachine, setSelectedMachine] = useState(null); // { factory, machine }
  const [visible, setVisible] = useState({ list: null, count: EVENTS_PAGE });
  const [preview, setPreview] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    let active = true;
    query("submittedDB", "pressDB", {}, {
      aggregation: [
        {
          $match: {
            "Maintenance_Data.records.comment": { $regex: BLADE_PREFILTER_REGEX, $options: "i" },
          },
        },
        {
          $project: {
            "工場": 1, "設備": 1, Date: 1, Worker_Name: 1, "品番": 1, "背番号": 1, Comment: 1,
            "Maintenance_Data.records": 1,
          },
        },
        // Maintenance saved on the tablet with no production run (DCP "Save maintenance")
        {
          $unionWith: {
            coll: "maintenanceSubmitted",
            pipeline: [
              { $match: { "Maintenance_Data.records.comment": { $regex: BLADE_PREFILTER_REGEX, $options: "i" } } },
              { $project: { "工場": 1, "設備": 1, Date: 1, Worker_Name: 1, "Maintenance_Data.records": 1, maintenanceOnly: { $literal: true } } },
            ],
          },
        },
      ],
    })
      .then((res) => { if (active) setDocs(Array.isArray(res) ? res : []); })
      .catch((err) => { if (active) setError(err?.message || "Failed to load"); })
      .finally(() => { if (active) setLoading(false); });
    query("Sasaki_Coating_MasterDB", "NCBladeDB", {})
      .then((res) => { if (active) setBladeMaster(Array.isArray(res) ? res : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [reload]);

  const bladeImage = useMemo(() => {
    const map = {};
    for (const b of bladeMaster) {
      if (b?.name && b.imageURL) map[b.name] = b.imageURL;
      const id = b?._id?.$oid ?? b?._id;
      if (id && b.imageURL) map[String(id)] = b.imageURL;
    }
    return map;
  }, [bladeMaster]);

  const allEvents = useMemo(() => docs.flatMap(extractBladeEvents), [docs]);

  const bladeOptions = useMemo(
    () => [...new Set(allEvents.flatMap((e) => e.blades.map((b) => b.bladeName)).filter(Boolean))].sort(naturalCompare),
    [allEvents]
  );

  const factoryOptions = useMemo(
    () => [...new Set(allEvents.map((e) => e.factory))].sort(naturalCompare),
    [allEvents]
  );

  // Events after the page filters (not the machine selection)
  const events = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEvents
      .filter((e) => !dateFrom || e.date >= dateFrom)
      .filter((e) => !dateTo || e.date <= dateTo)
      .filter((e) => !selectedFactories.length || selectedFactories.includes(e.factory))
      .filter((e) => !selectedBlade || e.blades.some((b) => b.bladeName === selectedBlade))
      .filter((e) => {
        if (!q) return true;
        return [e.machine, e.partNo, e.backNo, e.worker, e.note, e.comment, e.originalComment, ...e.blades.map((b) => `${b.head} ${b.bladeName}`)]
          .some((v) => String(v || "").toLowerCase().includes(q));
      })
      .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
  }, [allEvents, dateFrom, dateTo, selectedFactories, selectedBlade, search]);

  // factory -> machine -> stats
  const groups = useMemo(() => {
    const today = todayStr();
    const byFactory = new Map();
    for (const e of events) {
      if (!byFactory.has(e.factory)) byFactory.set(e.factory, new Map());
      const machines = byFactory.get(e.factory);
      if (!machines.has(e.machine)) machines.set(e.machine, []);
      machines.get(e.machine).push(e);
    }
    return [...byFactory.entries()]
      .map(([factory, machines]) => {
        const machineStats = [...machines.entries()]
          .sort(([a], [b]) => naturalCompare(a, b))
          .map(([machine, list]) => {
            const dates = [...new Set(list.map((e) => e.date).filter(Boolean))].sort();
            const last = dates[dates.length - 1] || "";
            const avgGap = dates.length >= 2
              ? Math.round(dayDiff(dates[0], last) / (dates.length - 1))
              : null;
            const timed = list.filter((e) => e.minutes != null);
            const avgMinutes = timed.length
              ? Math.round(timed.reduce((s, e) => s + e.minutes, 0) / timed.length)
              : null;
            const bladeTally = {};
            for (const e of list) for (const b of e.blades) {
              if (b.bladeName) bladeTally[b.bladeName] = (bladeTally[b.bladeName] || 0) + 1;
            }
            return {
              machine,
              bladeTally: Object.entries(bladeTally).sort((a, b) => b[1] - a[1]),
              count: list.length,
              last,
              daysSince: last ? dayDiff(last, today) : null,
              avgGap,
              avgMinutes,
            };
          });
        const total = machineStats.reduce((s, m) => s + m.count, 0);
        const max = Math.max(...machineStats.map((m) => m.count), 1);
        return { factory, total, max, machines: machineStats };
      })
      .sort((a, b) => b.total - a.total || naturalCompare(a.factory, b.factory));
  }, [events]);

  // A machine selection the filters no longer show counts as no selection
  const selectedMachine = useMemo(() => {
    if (!pickedMachine) return null;
    const still = events.some((e) => e.factory === pickedMachine.factory && e.machine === pickedMachine.machine);
    return still ? pickedMachine : null;
  }, [events, pickedMachine]);

  const listEvents = useMemo(
    () => selectedMachine
      ? events.filter((e) => e.factory === selectedMachine.factory && e.machine === selectedMachine.machine)
      : events,
    [events, selectedMachine]
  );

  // Paging restarts whenever the list changes
  const visibleCount = visible.list === listEvents ? visible.count : EVENTS_PAGE;

  function applyPreset(preset) {
    setRangeKey(preset.key);
    setDateFrom(preset.days ? daysAgoStr(preset.days) : "");
    setDateTo("");
  }

  function toggleFactory(f) {
    setSelectedFactories((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]));
  }

  function selectMachine(factory, machine) {
    const same = selectedMachine?.factory === factory && selectedMachine?.machine === machine;
    setSelectedMachine(same ? null : { factory, machine });
    if (!same) {
      requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  function openPhotos(evt, index) {
    setPreview({
      images: evt.photos.map((url) => ({ url, label: L("Blade replacement", "刃物交換") })),
      activeIndex: index,
      displayName: `${evt.machine} · ${evt.date}`,
      eyebrow: evt.factory,
    });
  }

  function lastLabel(m) {
    if (m.daysSince == null) return "—";
    if (m.daysSince === 0) return L("today", "今日");
    return L(m.daysSince === 1 ? "1 day ago" : `${m.daysSince} days ago`, `${m.daysSince}日前`);
  }

  const totalCount = events.length;
  const machineCount = groups.reduce((s, g) => s + g.machines.length, 0);
  const lastDate = events[0]?.date || "—";

  return (
    <div className="space-y-6">
      {/* Filter bar */}
      <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{L("Period", "期間")}</div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-[6px] border border-[var(--border)] overflow-hidden">
                {RANGE_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`px-3 py-2 text-xs font-semibold transition-colors ${
                      rangeKey === p.key
                        ? "bg-[var(--freya-blue)] text-white"
                        : "bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    {isJa ? p.ja : p.en}
                  </button>
                ))}
              </div>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => { setDateFrom(e.target.value); setRangeKey("custom"); }}
                className={inputCls}
              />
              <span className="text-xs text-[var(--text-muted)]">〜</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => { setDateTo(e.target.value); setRangeKey("custom"); }}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{L("Factory", "工場")}</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedFactories([])}
                className={`rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedFactories.length === 0
                    ? "border-[var(--freya-blue)] bg-[var(--freya-blue)]/10 text-[var(--freya-blue)]"
                    : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {L("All", "すべて")}
              </button>
              {factoryOptions.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => toggleFactory(f)}
                  className={`rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selectedFactories.includes(f)
                      ? "border-[var(--freya-blue)] bg-[var(--freya-blue)]/10 text-[var(--freya-blue)]"
                      : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {bladeOptions.length > 0 && (
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{L("Blade", "刃物")}</div>
              <div className="flex flex-wrap gap-1.5">
                {["", ...bladeOptions].map((b) => (
                  <button
                    key={b || "all"}
                    type="button"
                    onClick={() => setSelectedBlade(b)}
                    className={`inline-flex items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedBlade === b
                        ? "border-[var(--freya-blue)] bg-[var(--freya-blue)]/10 text-[var(--freya-blue)]"
                        : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {b && bladeImage[b] && <img src={bladeImage[b]} alt="" className="h-4 w-4 rounded-[3px] object-cover" />}
                    {b || L("All", "すべて")}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 min-w-[220px]">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{L("Search", "検索")}</div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={L("Machine, part no., worker, note...", "設備・品番・作業者・メモ...")}
              className={`${inputCls} w-full`}
            />
          </div>
        </div>

      </div>

      {error && (
        <div className="rounded-[6px] border border-error/20 bg-error/10 px-4 py-3 flex items-center gap-3">
          <span className="material-symbols-outlined text-error" style={{ fontSize: 18 }}>report</span>
          <p className="text-xs font-semibold text-on-surface flex-1">{error}</p>
          <button type="button" onClick={() => { setLoading(true); setError(""); setReload((n) => n + 1); }} className="text-xs font-semibold text-[var(--freya-blue)]">
            {L("Retry", "再試行")}
          </button>
        </div>
      )}

      {loading ? (
        <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--text-muted)]">
          <span className="material-symbols-outlined animate-spin align-middle mr-2" style={{ fontSize: 16 }}>progress_activity</span>
          {L("Loading blade replacements...", "刃物交換を読み込み中...")}
        </div>
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SummaryTile label={L("Blade replacements", "刃物交換回数")} value={totalCount} />
            <SummaryTile label={L("Machines", "設備数")} value={machineCount} />
            <SummaryTile label={L("Latest replacement", "最新の交換")} value={lastDate} />
          </div>

          {groups.length === 0 && (
            <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">{L("No blade replacements found", "刃物交換の記録がありません")}</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{L("Try a longer period or another factory.", "期間や工場を変えてください。")}</p>
            </div>
          )}

          {/* Factory sections with machine tiles */}
          {groups.map((g) => (
            <div key={g.factory} className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center gap-3">
                <span className="w-8 h-8 rounded-[6px] bg-[var(--freya-blue)]/10 flex items-center justify-center flex-shrink-0">
                  <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 18 }}>factory</span>
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">{g.factory}</h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {L(
                      `${g.total} replacements on ${g.machines.length} machines`,
                      `${g.machines.length}台・${g.total}回の交換`
                    )}
                  </p>
                </div>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {g.machines.map((m) => {
                  const active = selectedMachine?.factory === g.factory && selectedMachine?.machine === m.machine;
                  return (
                    <button
                      key={m.machine}
                      type="button"
                      onClick={() => selectMachine(g.factory, m.machine)}
                      className={`text-left rounded-[8px] border p-3.5 transition-all ${
                        active
                          ? "border-[var(--freya-blue)] ring-1 ring-[var(--freya-blue)] bg-[var(--freya-blue)]/5"
                          : "border-[var(--border)] hover:border-[var(--freya-blue)]/50 hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)] break-all">{m.machine}</span>
                        <span className="text-right">
                          <span className="block text-2xl font-bold leading-none text-[var(--text-primary)]">{m.count}</span>
                          <span className="block text-[10px] text-[var(--text-muted)] mt-1">{L("times", "回")}</span>
                        </span>
                      </div>
                      <div className="mt-2.5 h-1.5 rounded-full bg-[var(--surface-hover)] overflow-hidden">
                        <div className="h-full rounded-full bg-[var(--freya-blue)]" style={{ width: `${(m.count / g.max) * 100}%` }} />
                      </div>
                      {m.bladeTally.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {m.bladeTally.map(([name, n]) => (
                            <span key={name} className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]">
                              {bladeImage[name] && <img src={bladeImage[name]} alt="" className="h-3.5 w-3.5 rounded-[2px] object-cover" />}
                              {name} <span className="text-[var(--text-muted)]">{n}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <dl className="mt-3 space-y-1 text-[11px]">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">{L("Last", "最終")}</dt>
                          <dd className="text-[var(--text-primary)] font-medium">{m.last || "—"} <span className="text-[var(--text-muted)] font-normal">({lastLabel(m)})</span></dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">{L("Average interval", "平均間隔")}</dt>
                          <dd className="text-[var(--text-primary)] font-medium">
                            {m.avgGap == null ? "—" : L(m.avgGap === 1 ? "every day" : `every ${m.avgGap} days`, `${m.avgGap}日ごと`)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">{L("Average stop", "平均停止時間")}</dt>
                          <dd className="text-[var(--text-primary)] font-medium">
                            {m.avgMinutes == null ? "—" : L(`${m.avgMinutes} min`, `${m.avgMinutes}分`)}
                          </dd>
                        </div>
                      </dl>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Event list */}
          {groups.length > 0 && (
            <div ref={listRef} className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm overflow-hidden scroll-mt-24">
              <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-[6px] bg-[var(--freya-blue)]/10 flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 18 }}>content_cut</span>
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {selectedMachine
                        ? `${selectedMachine.factory} · ${selectedMachine.machine}`
                        : L("All blade replacements", "すべての刃物交換")}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      {L(`${listEvents.length} records, newest first`, `${listEvents.length}件（新しい順）`)}
                    </p>
                  </div>
                </div>
                {selectedMachine ? (
                  <button
                    type="button"
                    onClick={() => setSelectedMachine(null)}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
                    {L("Show all machines", "全設備を表示")}
                  </button>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">{L("Click a machine above to see only its history.", "上の設備をクリックするとその設備のみ表示します。")}</p>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[var(--surface-hover)] text-left text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Date", "日付")}</th>
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Time", "時間")}</th>
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Machine", "設備")}</th>
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Blade", "刃物")}</th>
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Part", "品番 / 背番号")}</th>
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Worker", "作業者")}</th>
                      <th className="px-4 py-2.5 font-semibold">{L("Maintenance note", "メンテナンス内容")}</th>
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">{L("Photos", "写真")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listEvents.slice(0, visibleCount).map((e) => (
                      <tr key={e.key} className="border-t border-[var(--border)] align-top">
                        <td className="px-4 py-2.5 whitespace-nowrap font-semibold text-[var(--text-primary)]">{e.date || "—"}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-[var(--text-primary)]">
                          {e.start ? `${e.start}–${e.end || ""}` : "—"}
                          {e.minutes != null && <span className="text-[var(--text-muted)]"> ({L(`${e.minutes} min`, `${e.minutes}分`)})</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="font-semibold text-[var(--text-primary)]">{e.machine}</span>
                          {e.machineGroup && e.machineGroup !== e.machine && (
                            <span className="block text-[10px] text-[var(--text-muted)]">{L("run as", "セット")}: {e.machineGroup}</span>
                          )}
                          {!selectedMachine && <span className="block text-[10px] text-[var(--text-muted)]">{e.factory}</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {e.blades.length ? (
                            <div className="space-y-1">
                              {e.blades.map((b) => (
                                <div key={`${b.head}-${b.bladeName}`} className="flex items-center gap-2">
                                  {(bladeImage[b.bladeId] || bladeImage[b.bladeName]) ? (
                                    <img src={bladeImage[b.bladeId] || bladeImage[b.bladeName]} alt="" className="h-7 w-7 rounded-[4px] border border-[var(--border)] object-cover" />
                                  ) : (
                                    <span className="h-7 w-7 rounded-[4px] border border-[var(--border)] bg-[var(--surface-hover)]" />
                                  )}
                                  <span>
                                    <span className="block font-semibold text-[var(--text-primary)]">{b.bladeName || "—"}</span>
                                    <span className="block text-[10px] text-[var(--text-muted)]">{b.head === "SP3" ? L("SP3 · Punch blade", "SP3 · パンチ刃") : b.head}</span>
                                  </span>
                                </div>
                              ))}
                              {e.bladeAssumed && (
                                <span className="block text-[10px] text-amber-700">{L("Not written, assumed", "記載なし・推定")}</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-[var(--text-primary)]">
                          {e.maintenanceOnly ? (
                            <span className="text-[var(--text-muted)]">{L("No production run", "生産なし")}</span>
                          ) : (e.partNo || "—")}
                          {e.backNo && <span className="block text-[10px] text-[var(--text-muted)]">{e.backNo}</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-[var(--text-primary)]">{e.worker || "—"}</td>
                        <td className="px-4 py-2.5 min-w-[260px] max-w-[460px]">
                          <p className="font-semibold text-[var(--text-primary)]">{e.note}</p>
                          {e.originalComment && (
                            <p className="mt-1 whitespace-pre-line text-[11px] text-[var(--text-muted)] line-clamp-3">
                              {L("Typed", "入力内容")}: {e.originalComment}
                            </p>
                          )}
                          {e.migrated && e.comment && (
                            <p className="mt-1 whitespace-pre-line text-[11px] text-[var(--text-muted)] line-clamp-4">
                              {L("Worker comment", "作業者コメント")}: {e.comment}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {e.photos.length ? (
                            <div className="flex gap-1.5">
                              {e.photos.slice(0, 3).map((url, i) => (
                                <button
                                  key={url}
                                  type="button"
                                  onClick={() => openPhotos(e, i)}
                                  className="h-10 w-10 rounded-[6px] border border-[var(--border)] overflow-hidden bg-[var(--surface-hover)] hover:ring-1 hover:ring-[var(--freya-blue)]"
                                >
                                  <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                </button>
                              ))}
                              {e.photos.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() => openPhotos(e, 3)}
                                  className="h-10 w-10 rounded-[6px] border border-[var(--border)] text-[10px] font-bold text-[var(--text-primary)]"
                                >
                                  +{e.photos.length - 3}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {visibleCount < listEvents.length && (
                <div className="border-t border-[var(--border)] p-3 text-center">
                  <button
                    type="button"
                    onClick={() => setVisible({ list: listEvents, count: visibleCount + EVENTS_PAGE })}
                    className="rounded-[6px] border border-[var(--border)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    {L(`Show more (${listEvents.length - visibleCount} left)`, `さらに表示（残り${listEvents.length - visibleCount}件）`)}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <SensorDevicePhotoPreviewModal
        preview={preview}
        onClose={() => setPreview(null)}
        onNavigate={(dir) => setPreview((p) => (p ? { ...p, activeIndex: p.activeIndex + dir } : null))}
      />
    </div>
  );
}

function SummaryTile({ label, value, hint }) {
  return (
    <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 shadow-sm">
      <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{label}</div>
      <div className="mt-1.5 text-2xl font-bold text-[var(--text-primary)]">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{hint}</div>}
    </div>
  );
}
