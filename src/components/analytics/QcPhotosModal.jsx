import { useEffect, useMemo, useRef, useState } from "react";
import ModalShell from "../ModalShell";
import SensorDevicePhotoPreviewModal from "../SensorDevicePhotoPreviewModal";
import RecordDetailModal from "../RecordDetailModal";
import { fetchAnalyticsQcPhotos } from "../../services/api";
import { fetchFinancialsBreakdownRecord } from "../../services/financialsApi";

// Every QC photo in the analytics filter in one grid (DCP photos are stored per material lot,
// so the Material tab shows them one lot at a time). Photos are full-size camera files
// (~500 KB), so a tile only downloads when it scrolls into view and the grid grows a page
// at a time. Click a tile -> big preview with prev / next across all photos -> Open record.

const PAGE = 48;
const PROCESS_NAME = { press: "Press", kensa: "Kensa" };
const md = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ""));
  return m ? `${Number(m[2])}/${Number(m[3])}` : String(d || "");
};
const hhmm = (t) => {
  const s = String(t || "");
  const m = /(\d{1,2}):(\d{2})/.exec(s);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
};

function LazyThumb({ photo, onOpen }) {
  const ref = useRef(null);
  // no IntersectionObserver (very old browser): load right away
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  const [state, setState] = useState("loading"); // loading | ok | error
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      className="group relative block aspect-[4/3] w-full overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)]"
    >
      {visible && (
        <img
          src={photo.url}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setState("ok")}
          onError={() => setState("error")}
          className={`h-full w-full object-cover transition-opacity duration-200 group-hover:scale-[1.02] ${state === "ok" ? "opacity-100" : "opacity-0"}`}
        />
      )}
      {state !== "ok" && (
        <span className="absolute inset-0 flex items-center justify-center text-[var(--text-muted)]">
          {state === "error" ? (
            <span className="material-symbols-outlined" style={{ fontSize: 22 }}>broken_image</span>
          ) : (
            <span className="h-full w-full animate-pulse bg-[var(--surface-hover)]" />
          )}
        </span>
      )}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2 pb-1.5 pt-5 text-[10px] leading-tight text-white">
        <span className="block truncate font-semibold">{photo.ban || photo.hinban || "—"}{photo.machine ? ` · ${photo.machine}` : ""}</span>
        <span className="block truncate opacity-80">{hhmm(photo.time)}{photo.lot ? ` · ${photo.lot}` : ""}</span>
        {(photo.materialSeiban || photo.materialName) && (
          <span className="block truncate opacity-80">{[photo.materialSeiban, photo.materialName].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    </button>
  );
}

function FilterSelect({ label, value, options, onChange, allLabel }) {
  if (options.length < 2) return null;
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--freya-blue)] focus:outline-none"
      >
        <option value="">{allLabel}</option>
        {options.map(([v, n]) => (
          <option key={v} value={v}>{v} ({n})</option>
        ))}
      </select>
    </label>
  );
}

export default function QcPhotosModal({ filter, processLabel, isJa, onClose }) {
  const L = (en, ja) => (isJa ? ja : en);
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [machine, setMachine] = useState("");
  const [ban, setBan] = useState("");
  const [worker, setWorker] = useState("");
  const [material, setMaterial] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [previewIndex, setPreviewIndex] = useState(null);
  const [record, setRecord] = useState(null); // { record, source }
  const [recordLoading, setRecordLoading] = useState(false);
  const sentinelRef = useRef(null);

  const filterKey = JSON.stringify(filter || {});
  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, error: null, data: null });
    fetchAnalyticsQcPhotos({
      fromDate: filter.dateRange.from,
      toDate: filter.dateRange.to,
      collectionName: filter.collection,
      factoryFilter: filter.factory || undefined,
      bans: filter.bans,
      partNumbers: filter.partNumbers,
      advancedFilters: filter.advancedFilters,
    })
      .then((res) => {
        if (cancelled) return;
        if (res?.success) setState({ loading: false, error: null, data: res });
        else setState({ loading: false, error: res?.error || "Failed to load", data: null });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, error: err.message || "Failed to load", data: null });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  const all = useMemo(() => state.data?.photos || [], [state.data]);
  const countBy = (key) => {
    const m = new Map();
    all.forEach((p) => {
      String(p[key] || "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
        .forEach((v) => m.set(v, (m.get(v) || 0) + 1));
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "ja", { numeric: true }));
  };
  const machines = useMemo(() => countBy("machine"), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const bans = useMemo(() => countBy("ban"), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const workers = useMemo(() => countBy("worker"), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const materials = useMemo(() => countBy("materialSeiban"), [all]); // eslint-disable-line react-hooks/exhaustive-deps

  const photos = useMemo(() => {
    const has = (field, v) => !v || String(field || "").split(",").map((x) => x.trim()).includes(v);
    return all.filter((p) => has(p.machine, machine) && has(p.ban, ban) && has(p.worker, worker) && has(p.materialSeiban, material));
  }, [all, machine, ban, worker, material]);

  // new filter -> back to the first page
  useEffect(() => setShown(PAGE), [machine, ban, worker, material, filterKey]);

  // grow the grid when the bottom comes into view
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || shown >= photos.length || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown((n) => Math.min(n + PAGE, photos.length));
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, photos.length]);

  const groups = useMemo(() => {
    const out = [];
    photos.slice(0, shown).forEach((p, i) => {
      const last = out[out.length - 1];
      if (last && last.date === p.date) last.items.push({ p, i });
      else out.push({ date: p.date, items: [{ p, i }] });
    });
    return out;
  }, [photos, shown]);
  const dayTotals = useMemo(() => {
    const m = new Map();
    photos.forEach((p) => m.set(p.date, (m.get(p.date) || 0) + 1));
    return m;
  }, [photos]);

  const preview = previewIndex == null ? null : {
    eyebrow: L("QC defect photos", "品質・不良写真"),
    displayName: processLabel,
    subtitle: L(`${photos.length} photos`, `${photos.length} 枚`),
    activeIndex: previewIndex,
    images: photos.map((p, i) => ({
      url: p.url,
      label: `${md(p.date)} ${hhmm(p.time)} · ${p.ban || p.hinban || ""} · ${L("photo", "写真")} ${i + 1}`,
      details: [
        [L("Date", "日付"), `${p.date}${p.time ? ` ${hhmm(p.time)}` : ""}`],
        ["品番", p.hinban],
        ["背番号", p.ban],
        [L("Material", "材料"), p.materialName],
        ["材料背番号", p.materialSeiban],
        ["材料品番", p.materialHinban],
        [L("Factory", "工場"), p.factory],
        [L("Machine", "設備"), p.machine],
        [L("Lot", "ロット"), p.lot],
        [L("Worker", "作業者"), p.worker],
      ],
      photo: p,
    })),
  };

  const openRecord = async (p) => {
    if (!p?.recordId || recordLoading) return;
    setRecordLoading(true);
    try {
      const rec = await fetchFinancialsBreakdownRecord(p.source, p.recordId);
      if (rec) setRecord({ record: rec, source: p.source });
    } catch (err) {
      console.error("Failed to load record:", err);
    } finally {
      setRecordLoading(false);
    }
  };

  const range = filter.dateRange.from === filter.dateRange.to ? md(filter.dateRange.from) : `${md(filter.dateRange.from)}–${md(filter.dateRange.to)}`;
  const filtered = machine || ban || worker || material;

  return (
    <>
      <ModalShell
        open
        onClose={onClose}
        eyebrow={`${processLabel}${filter.factory ? ` · ${filter.factory}` : ""} · ${range}`}
        title={L("QC photos", "QC写真")}
        subtitle={state.data
          ? L(`${state.data.count} photos from ${state.data.records} records`, `${state.data.records} 件のレコードから ${state.data.count} 枚`)
          : L("All QC photos in the current filter", "現在の条件のすべてのQC写真")}
        maxWidth="max-w-6xl"
        zIndex="z-[60]"
      >
        <div className="max-h-[78vh] overflow-y-auto px-6 py-5 space-y-4">
          {state.error && !state.loading ? (
            <p className="text-sm text-[var(--status-defect)]">{state.error}</p>
          ) : state.loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="aspect-[4/3] rounded-[6px] bg-[var(--surface-subtle)] animate-pulse" />
              ))}
            </div>
          ) : all.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">{L("No QC photos in this filter.", "この条件のQC写真はありません。")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <FilterSelect label={L("Machine", "設備")} value={machine} options={machines} onChange={setMachine} allLabel={L("All", "すべて")} />
                <FilterSelect label="背番号" value={ban} options={bans} onChange={setBan} allLabel={L("All", "すべて")} />
                <FilterSelect label="材料背番号" value={material} options={materials} onChange={setMaterial} allLabel={L("All", "すべて")} />
                <FilterSelect label={L("Worker", "作業者")} value={worker} options={workers} onChange={setWorker} allLabel={L("All", "すべて")} />
                {filtered && (
                  <button
                    type="button"
                    onClick={() => { setMachine(""); setBan(""); setWorker(""); setMaterial(""); }}
                    className="text-[11px] font-semibold text-blue-600 hover:underline"
                  >
                    {L("Clear", "クリア")}
                  </button>
                )}
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">
                  {filtered ? L(`${photos.length} of ${all.length} photos`, `${all.length} 枚中 ${photos.length} 枚`) : L("Click a photo to preview it", "写真をクリックで拡大表示")}
                </span>
              </div>
              {state.data?.truncated && (
                <p className="text-[12px] text-amber-600 dark:text-amber-400">
                  {L(`Showing the newest ${all.length} of ${state.data.count} photos. Narrow the dates to see the rest.`, `${state.data.count} 枚のうち新しい ${all.length} 枚を表示しています。期間を絞ると残りを表示できます。`)}
                </p>
              )}

              {groups.map((g) => (
                <section key={g.date} className="space-y-2">
                  <h3 className="sticky top-0 z-[1] -mx-1 bg-[var(--surface)] px-1 py-1 text-[12px] font-semibold text-[var(--text-primary)]">
                    {g.date}
                    <span className="ml-2 font-normal text-[var(--text-muted)]">{L(`${dayTotals.get(g.date)} photos`, `${dayTotals.get(g.date)} 枚`)}</span>
                  </h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                    {g.items.map(({ p, i }) => (
                      <LazyThumb key={p.key} photo={p} onOpen={() => setPreviewIndex(i)} />
                    ))}
                  </div>
                </section>
              ))}
              {shown < photos.length && (
                <div ref={sentinelRef} className="flex justify-center py-3">
                  <button
                    type="button"
                    onClick={() => setShown((n) => Math.min(n + PAGE, photos.length))}
                    className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    {L(`Show more (${photos.length - shown} left)`, `さらに表示（残り ${photos.length - shown} 枚）`)}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </ModalShell>

      {preview && (
        <SensorDevicePhotoPreviewModal
          preview={preview}
          zIndex="z-[70]"
          onClose={() => setPreviewIndex(null)}
          onNavigate={(dir) => setPreviewIndex((i) => Math.min(Math.max((i ?? 0) + dir, 0), photos.length - 1))}
          renderAction={(img) => (
            <button
              type="button"
              onClick={() => openRecord(img.photo)}
              disabled={recordLoading}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] shadow-2xs transition-colors disabled:opacity-50"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{recordLoading ? "progress_activity" : "description"}</span>
              {L("Open record", "レコードを開く")}
            </button>
          )}
        />
      )}

      {record && (
        <RecordDetailModal
          record={record.record}
          processName={PROCESS_NAME[record.source] || "Press"}
          onClose={() => setRecord(null)}
          zIndex="z-[80]"
        />
      )}
    </>
  );
}
