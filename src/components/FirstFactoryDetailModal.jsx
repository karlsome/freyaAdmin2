import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import LiquidSegmentedControl from "./LiquidSegmentedControl";
import SensorDevicePhotoPreviewModal from "./SensorDevicePhotoPreviewModal";
import { useLanguage } from "../contexts/LanguageContext";
import { fetchMasterImage } from "../services/api";
import useEscapeClose from "../hooks/useEscapeClose";
import FirstFactoryPlcTab from "./FirstFactoryPlcTab";

/**
 * FirstFactoryDetailModal
 *
 * Dedicated modal for 第一工場 (PSA Laminating process).
 * Displays production roll details, specifications, raw material QR traceability,
 * timings/epochs, and Brother label print history from submittedDB.firstFactoryProduction.
 */
export default function FirstFactoryDetailModal({
  roll,
  onClose,
  zIndex = "z-50",
}) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState("factory");
  const [photoPreview, setPhotoPreview] = useState(null);
  const [masterImage, setMasterImage] = useState(null);

  const r = roll;

  // Master image fallback if record lacks camera photo
  useEffect(() => {
    if (!r) return;
    if (!r.imageUrl && !r.photoUrl && !r.imageURL && (r.hinban || r.labelHinban)) {
      let cancelled = false;
      fetchMasterImage(r.hinban, r.labelHinban).then((img) => {
        if (!cancelled && img) setMasterImage(img);
      });
      return () => { cancelled = true; };
    }
  }, [r]);

  // Escape closes the top-most modal (the photo preview on top closes itself first)
  useEscapeClose(onClose, Boolean(r));

  if (!r) return null;

  const photoUrl =
    r.imageUrl ||
    r.photoUrl ||
    r.imageURL ||
    (Array.isArray(r.items) && r.items.find((it) => it.imageUrl || it.imageURL)?.imageUrl) ||
    masterImage?.imageURL ||
    null;

  // Extra label photos taken on Tablet 2 (packing) when something happened, e.g. meters thrown
  // away and written on the raw material label: roll.extraPhotos [{url, thumbUrl, takenAt, worker, note}]
  const extraPhotos = (Array.isArray(r.extraPhotos) ? r.extraPhotos : []).filter((p) => p && p.url);
  // Label photo retaken on Tablet 1 while the roll was waiting in the queue: old photos kept here
  const previousPhotos = (Array.isArray(r.previousPhotos) ? r.previousPhotos : []).filter((p) => p && p.url);
  const fmtTime = (t) => {
    const d = t ? new Date(t) : null;
    return d && !isNaN(d.getTime()) ? d.toLocaleString(isJa ? "ja-JP" : "en-US", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  };
  const tabletName = (p, ja) => (p.tablet === "tablet1" ? (ja ? "タブレット1" : "Tablet 1") : (ja ? "タブレット2" : "Tablet 2"));
  const tabletLong = (p) => (p.tablet === "tablet1"
    ? (isJa ? "タブレット1 (投入・履歴)" : "Tablet 1 (feeding, history)")
    : (isJa ? "タブレット2 (包装)" : "Tablet 2 (packing)"));
  const allPhotos = [
    ...(photoUrl ? [{
      url: photoUrl,
      label: isJa ? "投入時 (タブレット1)" : "At feeding (Tablet 1)",
      details: [
        [isJa ? "撮影" : "Taken", isJa ? "タブレット1 (投入)" : "Tablet 1 (feeding)"],
        ...(r.photoRetakenAt ? [[isJa ? "撮り直し" : "Retaken", fmtTime(r.photoRetakenAt)]] : []),
      ],
    }] : []),
    ...extraPhotos.map((p, i) => ({
      url: p.url,
      label: isJa ? `追加 ${i + 1} (${tabletName(p, true)})` : `Extra ${i + 1} (${tabletName(p, false)})`,
      details: [
        [isJa ? "撮影" : "Taken", `${tabletLong(p)} ${fmtTime(p.takenAt)}`],
        ...(p.worker ? [[isJa ? "作業者" : "Worker", p.worker]] : []),
        ...(p.note ? [[isJa ? "メモ" : "Note", p.note]] : []),
      ],
    })),
    ...previousPhotos.map((p, i) => ({
      url: p.url,
      label: isJa ? `撮り直し前 ${i + 1}` : `Before retake ${i + 1}`,
      details: [
        [isJa ? "差し替え" : "Replaced", `${fmtTime(p.replacedAt)}${p.replacedBy ? ` · ${p.replacedBy}` : ""}`],
      ],
    })),
  ];

  const openAllPhotos = (index = 0) => {
    if (!allPhotos.length) return;
    setPhotoPreview({
      eyebrow: isJa ? "材料現品票写真" : "Material Label Photos",
      displayName: r.hinmei || r.hinban || (isJa ? "第一工場 PSA ラミネート" : "First Factory PSA Laminating"),
      subtitle: [r.hinban, r.lotNo ? `Lot: ${r.lotNo}` : null, r.uniqueID ? `ID: ${r.uniqueID}` : null].filter(Boolean).join(" / "),
      images: allPhotos,
      activeIndex: index,
    });
  };

  const retakeNote = previousPhotos.length > 0 && (
    <button
      type="button"
      onClick={() => openAllPhotos(allPhotos.length - previousPhotos.length)}
      className="w-full text-left rounded-[6px] border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[11px] font-mono text-sky-700 dark:text-sky-400 flex items-center gap-1.5 hover:border-sky-500"
    >
      <span className="material-symbols-outlined" style={{ fontSize: 15 }}>cameraswitch</span>
      {isJa
        ? `ラベル写真はタブレット1で撮り直されました (${fmtTime(r.photoRetakenAt)})。前の写真 ${previousPhotos.length} 枚を見る`
        : `Label photo retaken on Tablet 1 (${fmtTime(r.photoRetakenAt)}). View ${previousPhotos.length} earlier photo(s)`}
    </button>
  );

  const extraPhotosBlock = (extraPhotos.length > 0 || previousPhotos.length > 0) && (
    <div className="space-y-2">
    {retakeNote}
    {extraPhotos.length > 0 && (
    <div className="rounded-[6px] border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
      <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 font-mono">
        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add_a_photo</span>
        {isJa ? `追加写真 ${extraPhotos.length} 枚` : `Extra photos: ${extraPhotos.length}`}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {extraPhotos.map((p, i) => (
          <button
            key={`${p.url}-${i}`}
            type="button"
            onClick={() => openAllPhotos((photoUrl ? 1 : 0) + i)}
            className="flex items-start gap-2.5 text-left p-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:border-amber-500 transition-colors"
            title={isJa ? "クリックして拡大表示" : "Click to enlarge"}
          >
            <img src={p.thumbUrl || p.url} alt="" className="w-16 h-16 object-cover rounded-[4px] border border-[var(--border)] flex-shrink-0 bg-black/5" />
            <span className="min-w-0 text-[11px] font-mono space-y-0.5">
              <span className="block font-bold text-[var(--text-primary)]">{isJa ? `追加 ${i + 1}` : `Extra ${i + 1}`} · {tabletName(p, isJa)} · {fmtTime(p.takenAt)}</span>
              {p.worker && <span className="block text-[var(--text-muted)]">{p.worker}</span>}
              {p.note
                ? <span className="block text-amber-700 dark:text-amber-400 font-semibold break-words">{p.note}</span>
                : <span className="block text-[var(--text-muted)] italic">{isJa ? "メモなし" : "No note"}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
    )}
    </div>
  );

  const handleOpenPhotoPreview = () => {
    if (allPhotos.length > 1) { openAllPhotos(0); return; }
    if (!photoUrl) return;
    setPhotoPreview({
      eyebrow: isJa ? "材料現品票写真" : "Material Label Photo",
      displayName: r.hinmei || r.hinban || (isJa ? "第一工場 PSA ラミネート" : "First Factory PSA Laminating"),
      subtitle: [
        r.hinban,
        r.labelHinban ? `Label: ${r.labelHinban}` : null,
        r.lotNo ? `Lot: ${r.lotNo}` : null,
        r.uniqueID ? `ID: ${r.uniqueID}` : null,
      ].filter(Boolean).join(" / "),
      images: [
        {
          url: photoUrl,
          label: r.hinmei || r.hinban || (isJa ? "材料現品票写真" : "Material Label Photo"),
        },
      ],
      activeIndex: 0,
    });
  };

  const status = (r.status || "queue").toLowerCase();

  const statusMeta =
    status === "completed"
      ? {
          label: isJa ? "完了" : "Completed",
          chip: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25",
          dot: "bg-emerald-500",
        }
      : status === "in-progress" || status === "active"
      ? {
          label: isJa ? "稼働中" : "In Progress",
          chip: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25",
          dot: "bg-amber-500",
        }
      : {
          label: isJa ? "待機中" : "Queued",
          chip: "bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/25",
          dot: "bg-slate-400",
        };

  const tabs = [
    {
      key: "factory",
      label: isJa ? "現場データ" : "Factory Data",
      labelJa: "現場データ",
    },
    {
      key: "plc",
      label: isJa ? "PLC データ" : "PLC Data",
      labelJa: "PLC データ",
      badge: r.trwReadings?.perMinuteCount || 0,
    },
    {
      key: "spec",
      label: isJa ? "仕様・品目情報" : "Product Specs",
      labelJa: "仕様・品目情報",
    },
    {
      key: "traceability",
      label: isJa ? "材料QR・トレーサビリティ" : "Traceability",
      labelJa: "材料QR・トレーサビリティ",
    },
    {
      key: "timing",
      label: isJa ? "作業時間・実績" : "Cycle & Timings",
      labelJa: "作業時間・実績",
    },
    {
      key: "printing",
      label: isJa ? "印刷履歴・固有ID" : "Print History",
      labelJa: "印刷履歴・固有ID",
      badge: Array.isArray(r.printHistory) ? r.printHistory.length : 0,
    },
  ];

  // ── Factory Data helpers (values entered/scanned on the 第一工場 tablets) ──
  const toDate = (v) => {
    if (v === undefined || v === null || v === "") return null;
    const raw = v?.$date ?? v;
    const d = typeof raw === "number" || /^\d+$/.test(String(raw)) ? new Date(Number(raw)) : new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  };
  const fmtJst = (v, withDate = false) => {
    const d = toDate(v);
    if (!d) return null;
    return d.toLocaleString("ja-JP", {
      timeZone: "Asia/Tokyo",
      ...(withDate ? { month: "2-digit", day: "2-digit" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const WORKER_ROLE_DEFS = [
    { key: "feeding", ja: "投入", en: "Feeding" },
    { key: "operator", ja: "オペレーター", en: "Operator" },
    { key: "support", ja: "サポート", en: "Support" },
    { key: "cutter", ja: "カッター", en: "Cutter" },
    { key: "unloader", ja: "取り出し", en: "Unloader" },
  ];
  const workerRoles = r.workerRoles && typeof r.workerRoles === "object" ? r.workerRoles : null;
  const hasWorkerRoles = !!workerRoles && WORKER_ROLE_DEFS.some((d) => Array.isArray(workerRoles[d.key]) && workerRoles[d.key].length > 0);

  const prints = Array.isArray(r.printHistory) ? r.printHistory : [];
  const factoryEvents = [
    {
      key: "fed",
      icon: "input",
      label: isJa ? "投入登録 (タブレット1)" : "Fed / Enqueued (Tablet 1)",
      time: fmtJst(r.createdAt, true),
      who: r.feederWorker || r.worker || "",
      tone: "blue",
    },
    {
      key: "start",
      icon: "play_circle",
      label: isJa ? "生産開始" : "Production Start",
      time: fmtJst(r.startEpoch || r.startedAt, true) || r.actualStartTime || null,
      who: "",
      tone: "purple",
    },
    ...prints.map((p, idx) => ({
      key: `print-${idx}`,
      icon: p.manualAdvance ? "skip_next" : "print",
      label: p.manualAdvance
        ? (isJa ? `手動進行 (印刷なし)${p.reason ? `: ${p.reason}` : ""}` : `Manual advance (no print)${p.reason ? `: ${p.reason}` : ""}`)
        : (isJa ? `ラベル印刷 #${idx + 1}${p.lotNo ? ` (ロット ${p.lotNo})` : ""}` : `Label print #${idx + 1}${p.lotNo ? ` (Lot ${p.lotNo})` : ""}`),
      time: fmtJst(p.timestamp, true) || p.timeStr || null,
      who: p.worker || "",
      tone: p.manualAdvance ? "amber" : "emerald",
    })),
    {
      key: "end",
      icon: r.finishedEarly ? "flag" : "check_circle",
      label: r.finishedEarly
        ? (isJa ? "完了 (早期終了)" : "Completed (finished early)")
        : (isJa ? "完了 (タブレット2)" : "Completed (Tablet 2)"),
      time: fmtJst(r.endEpoch || r.completedAt, true) || r.actualEndTime || null,
      who: r.wrapperWorker || "",
      tone: "emerald",
    },
  ].filter((e) => e.time || e.who);

  const toneClass = {
    blue: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
    purple: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
    emerald: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    amber: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  };

  const fmtM = (v) => (v !== undefined && v !== null && v !== "" ? `${v} m` : "");
  // Same order as the material label: Lot → QR → 総長 → S引長 → 実長
  const labelValues = [
    { label: isJa ? "ロット番号" : "Lot No", value: r.lotNo },
    { label: isJa ? "材料QR" : "Material QR", value: r.rawMaterialQR, wrap: true },
    { label: "総長", sub: isJa ? "" : "Gross", value: fmtM(r.socho) },
    { label: "S引長", sub: isJa ? "" : "S deduction", value: fmtM(r.shiki) },
    { label: "実長", sub: isJa ? "" : "Actual", value: fmtM(r.bicho) },
    { label: "開始時刻", sub: isJa ? "" : "Start", value: fmtJst(r.startEpoch || r.startedAt) || r.actualStartTime },
    { label: "終了時刻", sub: isJa ? "" : "End", value: fmtJst(r.endEpoch || r.completedAt) || r.actualEndTime },
  ];
  const otherValues = [
    { label: isJa ? "実巻長 (完了時)" : "Final Roll Meters", value: fmtM(r.meters ?? r.rollMeters) },
    { label: isJa ? "メーカーUID" : "Manufacturer UID", value: r.manufacturerUid },
    { label: isJa ? "作業時間" : "Duration", value: r.actualDurationMins != null ? `${r.actualDurationMins} ${isJa ? "分" : "min"}` : "" },
  ];

  const modal = (
    <div
      className={`fixed inset-0 ${zIndex} flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="freya-card rounded-[12px] w-full max-w-3xl max-h-[92vh] overflow-y-auto
                   border border-[var(--border)] bg-[var(--surface-raised)] shadow-2xl flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* ── Header ── */}
        <div className="sticky top-0 z-10 rounded-t-[12px] px-6 py-4 flex items-center justify-between
                        border-b border-[var(--border)] bg-[var(--surface-raised)] backdrop-blur-md">
          <div className="flex-1 min-w-0 pr-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2 h-2 rounded-full flex-shrink-0 bg-[var(--freya-blue)]" />
              <h3 className="text-base font-semibold text-[var(--text-primary)] truncate leading-tight">
                {isJa ? "第一工場 — PSA工程 (ラミネート実績詳細)" : "First Factory — PSA Laminating Details"}
              </h3>
              <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] text-[10px] font-mono font-bold ${statusMeta.chip}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
              {r.uniqueID && (
                <span className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] text-[10px] font-mono font-bold tracking-wider">
                  ID: {r.uniqueID}
                </span>
              )}
            </div>
            <p className="text-[11px] font-semibold text-[var(--text-muted)] mt-1 font-mono">
              Roll {r.rollIndex ?? "—"} / {r.totalRolls ?? "—"} · {r.hinban || "—"} · {r.machine || "PSA2"}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center justify-center transition-colors"
              aria-label={isJa ? "閉じる" : "Close"}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>close</span>
            </button>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="p-6 space-y-5 flex-1">
          {/* ── Key Metrics Cards ── */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1">
                {isJa ? "巻長 / 総長" : "Roll / Total"}
              </p>
              <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
                {r.meters ?? r.rollMeters ?? "—"} <span className="text-xs font-normal">m</span>
                {r.totalMeters ? (
                  <span className="text-xs font-normal text-[var(--text-muted)]"> / {r.totalMeters}m</span>
                ) : null}
              </p>
            </div>

            <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1">
                {isJa ? "設備ライン" : "Machine"}
              </p>
              <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
                {r.machine || "PSA2"}
                {r.orderIndex ? (
                  <span className="text-xs font-normal text-[var(--text-muted)]"> (#{r.orderIndex})</span>
                ) : null}
              </p>
            </div>

            <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1">
                {isJa ? "作業時間" : "Duration"}
              </p>
              <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
                {r.actualDurationMins != null ? (
                  <>
                    {r.actualDurationMins} <span className="text-xs font-normal">{isJa ? "分" : "min"}</span>
                  </>
                ) : (
                  "—"
                )}
              </p>
            </div>

            <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1">
                {isJa ? "完了モード" : "Mode"}
              </p>
              <p className={`text-xs font-bold font-mono ${r.manualAdvance ? "text-amber-500" : "text-emerald-600 dark:text-emerald-400"}`}>
                {r.manualAdvance
                  ? (isJa ? "手動進行 (印刷不可)" : "Manual Advance")
                  : (isJa ? "通常進行 (ラベル印刷)" : "Normal Print")}
              </p>
            </div>
          </div>

          {/* ── System Segmented Tabs ── */}
          <LiquidSegmentedControl
            items={tabs}
            activeKey={activeTab}
            onChange={(key) => setActiveTab(key)}
            className="w-full justify-start"
          />

          {/* ── Tab Content ── */}
          {activeTab === "plc" && <FirstFactoryPlcTab key={String(r._id)} roll={r} isJa={isJa} />}

          {activeTab === "spec" && (
            <div className="space-y-4">
              {extraPhotosBlock}
              {/* Photo Preview Card */}
              {photoUrl ? (
                <div className="p-3.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row items-center sm:items-start gap-4">
                  <div
                    onClick={handleOpenPhotoPreview}
                    className="relative group cursor-zoom-in rounded-[6px] overflow-hidden border border-[var(--border)] bg-black/5 hover:border-[var(--freya-blue)] transition-all flex-shrink-0"
                    title={isJa ? "クリックして拡大表示" : "Click to enlarge"}
                  >
                    <img
                      src={photoUrl}
                      alt={isJa ? "材料現品票写真" : "Material Label Photo"}
                      className="h-36 sm:h-44 w-auto max-w-full object-contain rounded-[5px]"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 flex items-center justify-center transition-colors">
                      <span className="material-symbols-outlined text-white opacity-0 group-hover:opacity-100 drop-shadow-md text-2xl transition-opacity">
                        zoom_in
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 space-y-2 text-xs w-full">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[var(--text-primary)] flex items-center gap-1.5 font-mono">
                        <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 16 }}>photo_camera</span>
                        {isJa ? "材料現品票写真" : "Material Label Photo"}
                      </span>
                      <button
                        type="button"
                        onClick={handleOpenPhotoPreview}
                        className="text-[11px] font-mono font-semibold text-[var(--freya-blue)] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 14 }}>fullscreen</span>
                        {isJa ? "拡大" : "Enlarge"}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                      {r.lotNo && (
                        <div>
                          <span className="text-[var(--text-muted)]">{isJa ? "ロット: " : "Lot: "}</span>
                          <span className="font-semibold text-[var(--text-primary)]">{r.lotNo}</span>
                        </div>
                      )}
                      {(r.rawMaterialLength || r.meters) && (
                        <div>
                          <span className="text-[var(--text-muted)]">{isJa ? "材料長: " : "Length: "}</span>
                          <span className="font-semibold text-[var(--text-primary)]">{r.rawMaterialLength || r.meters} m</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--surface-subtle)] text-center text-xs text-[var(--text-muted)] font-mono flex items-center justify-center gap-2">
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>no_photography</span>
                  <span>{isJa ? "材料現品票写真なし" : "No photo captured for this roll"}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "品番" : "Part Number"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono select-all">{r.hinban || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "品名" : "Product Name"}:</span>
                  <span className="font-bold text-[var(--text-primary)]">{r.hinmei || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "基材" : "Base Material"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.kizai || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "色" : "Color"}:</span>
                  <span className="font-bold text-[var(--text-primary)]">{r.color || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "図番" : "Drawing No"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.zuban || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "出荷先" : "Ship To"}:</span>
                  <span className="font-bold text-[var(--text-primary)]">{r.shippingDest || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "ラベル品番" : "Label Hinban"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.labelHinban || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "客先品番" : "Customer Hinban"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.okyakuHinban || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "巻番号 / 総巻数" : "Roll Index"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.rollIndex ?? "—"} / {r.totalRolls ?? "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "巻長" : "Roll Meters"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.meters ?? r.rollMeters ?? "—"} m</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "グループID" : "Group ID"}:</span>
                  <span className="font-mono text-[var(--text-secondary)] text-[11px] select-all truncate max-w-[50%] text-right">{r.groupId || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "アイテムID" : "Item ID"}:</span>
                  <span className="font-mono text-[var(--text-secondary)] text-[11px] select-all truncate max-w-[50%] text-right">{r.itemId || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5 sm:col-span-2">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "固有ID (Base62)" : "Unique ID"}:</span>
                  <span className="font-mono font-bold text-[var(--freya-blue)] text-sm select-all">{r.uniqueID || "—"}</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === "traceability" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "材料ロット番号" : "Material Lot No"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.lotNo || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "材料長" : "Material Length"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.rawMaterialLength ? `${r.rawMaterialLength} m` : "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "粗長" : "Socho (Gross)"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.socho ? `${r.socho} m` : "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "敷" : "Shiki"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.shiki ? `${r.shiki} m` : "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5 sm:col-span-2">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "微調" : "Bicho (Adj)"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.bicho ? `${r.bicho} m` : "—"}</span>
                </div>
              </div>

              {/* Raw Material QR String */}
              <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 space-y-1">
                <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                  {isJa ? "読取生材料QRデータ" : "Raw Material QR Payload"}
                </p>
                <p className="text-xs font-mono text-[var(--text-primary)] break-all select-all whitespace-pre-wrap bg-[var(--surface)] p-2 rounded-[4px] border border-[var(--border)]">
                  {r.rawMaterialQR || (isJa ? "（QRデータ未読込）" : "(No QR code recorded)")}
                </p>
              </div>

              {/* Material Label Photo */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                  {isJa ? "材料現品ラベル写真" : "Material Label Photo"}
                </p>
                {photoUrl ? (
                  <div className="relative inline-block">
                    <img
                      src={photoUrl}
                      alt={isJa ? "材料ラベル写真" : "Material label photo"}
                      onClick={handleOpenPhotoPreview}
                      className="max-h-56 max-w-full rounded-[6px] border border-[var(--border)] object-contain cursor-zoom-in hover:border-[var(--freya-blue)] transition-colors bg-black/10"
                    />
                    <p className="text-[10px] text-[var(--text-muted)] mt-1 font-mono">
                      {isJa ? "クリックして拡大表示" : "Click image to expand"}
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center justify-center p-6 rounded-[6px] border border-dashed border-[var(--border)] text-xs text-[var(--text-muted)] font-mono">
                    {isJa ? "ラベル写真なし" : "No photo captured for this roll"}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "timing" && (
            <div className="space-y-4">
              {/* Workers Row */}
              <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono mb-0.5">
                    {isJa ? "供給作業者 (Feeder)" : "Feeder Worker"}
                  </p>
                  <p className="text-xs font-bold text-[var(--text-primary)]">{r.feederWorker || r.worker || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono mb-0.5">
                    {isJa ? "包装作業者 (Wrapper)" : "Wrapper Worker"}
                  </p>
                  <p className="text-xs font-bold text-[var(--text-primary)]">{r.wrapperWorker || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono mb-0.5">
                    {isJa ? "総合作業者 (Worker)" : "Main Worker"}
                  </p>
                  <p className="text-xs font-bold text-[var(--text-primary)]">{r.worker || "—"}</p>
                </div>
              </div>

              {/* Timings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "生産日" : "Date"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{r.date || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "実作業時間" : "Actual Duration"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">
                    {r.actualDurationMins != null ? `${r.actualDurationMins} 分 (${r.actualDurationMins * 60}秒)` : "—"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "開始時刻" : "Start Time"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{fmtJst(r.startEpoch || r.startedAt) || r.actualStartTime || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "終了時刻" : "End Time"}:</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{fmtJst(r.endEpoch || r.completedAt) || r.actualEndTime || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "開始エポック (startEpoch)" : "Start Epoch"}:</span>
                  <span className="font-mono text-[var(--text-secondary)] text-[11px]">
                    {r.startEpoch ? `${r.startEpoch} (${new Date(r.startEpoch).toLocaleTimeString()})` : "—"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "終了エポック (endEpoch)" : "End Epoch"}:</span>
                  <span className="font-mono text-[var(--text-secondary)] text-[11px]">
                    {r.endEpoch ? `${r.endEpoch} (${new Date(r.endEpoch).toLocaleTimeString()})` : "—"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "進行方式 (manualAdvance)" : "Manual Advance"}:</span>
                  <span className={`font-mono font-bold ${r.manualAdvance ? "text-amber-500" : "text-emerald-600 dark:text-emerald-400"}`}>
                    {r.manualAdvance ? (isJa ? "True (手動進行)" : "True (Manual)") : (isJa ? "False (通常)" : "False (Normal)")}
                  </span>
                </div>
                {r.manualReason && (
                  <div className="flex justify-between border-b border-[var(--border)] pb-1.5 sm:col-span-2">
                    <span className="text-[var(--text-muted)] font-mono">{isJa ? "手動進行理由" : "Reason"}:</span>
                    <span className="font-bold text-amber-500">{r.manualReason}</span>
                  </div>
                )}
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "登録日時" : "Created At"}:</span>
                  <span className="font-mono text-[var(--text-secondary)] text-[11px]">
                    {r.createdAt?.$date || r.createdAt ? new Date(r.createdAt?.$date || r.createdAt).toLocaleString() : "—"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-[var(--text-muted)] font-mono">{isJa ? "更新日時" : "Updated At"}:</span>
                  <span className="font-mono text-[var(--text-secondary)] text-[11px]">
                    {r.updatedAt?.$date || r.updatedAt ? new Date(r.updatedAt?.$date || r.updatedAt).toLocaleString() : "—"}
                  </span>
                </div>
              </div>

              {/* Temperature Snapshot (KEYENCE TR-W1000 OCR) */}
              {(r.temperatures || r.ovenTemp1 != null || r.ambientTemp != null) && (
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono flex items-center gap-1.5">
                      <span>🌡️</span>
                      <span>{isJa ? "開始時温度スナップショット (KEYENCE TR-W1000 OCR)" : "Start Temperature Snapshot (KEYENCE TR-W1000 OCR)"}</span>
                    </p>
                    {(r.tempSnapshotAt || r.temperatures?.capturedAt) && (
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        {new Date(r.tempSnapshotAt || r.temperatures?.capturedAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                    <div className="p-2 rounded-[4px] bg-[var(--surface)] border border-[var(--border)]">
                      <p className="text-[10px] text-[var(--text-muted)] font-mono">{isJa ? "炉温 1" : "Oven 1"}</p>
                      <p className="text-sm font-bold font-mono text-[var(--text-primary)]">
                        {r.ovenTemp1 ?? r.temperatures?.ovenTemp1 ?? "—"} <span className="text-[10px] font-normal">°C</span>
                      </p>
                    </div>
                    <div className="p-2 rounded-[4px] bg-[var(--surface)] border border-[var(--border)]">
                      <p className="text-[10px] text-[var(--text-muted)] font-mono">{isJa ? "炉温 2" : "Oven 2"}</p>
                      <p className="text-sm font-bold font-mono text-[var(--text-primary)]">
                        {r.ovenTemp2 ?? r.temperatures?.ovenTemp2 ?? "—"} <span className="text-[10px] font-normal">°C</span>
                      </p>
                    </div>
                    <div className="p-2 rounded-[4px] bg-[var(--surface)] border border-[var(--border)]">
                      <p className="text-[10px] text-[var(--text-muted)] font-mono">{isJa ? "炉温 3" : "Oven 3"}</p>
                      <p className="text-sm font-bold font-mono text-[var(--text-primary)]">
                        {r.ovenTemp3 ?? r.temperatures?.ovenTemp3 ?? "—"} <span className="text-[10px] font-normal">°C</span>
                      </p>
                    </div>
                    <div className="p-2 rounded-[4px] bg-[var(--surface)] border border-[var(--border)]">
                      <p className="text-[10px] text-[var(--text-muted)] font-mono">{isJa ? "周囲温度" : "Ambient"}</p>
                      <p className="text-sm font-bold font-mono text-[var(--text-primary)]">
                        {r.ambientTemp ?? r.temperatures?.ambientTemp ?? "—"} <span className="text-[10px] font-normal">°C</span>
                      </p>
                    </div>
                    <div className="p-2 rounded-[4px] bg-[var(--surface)] border border-[var(--border)] col-span-2 sm:col-span-1">
                      <p className="text-[10px] text-[var(--text-muted)] font-mono">{isJa ? "湿度" : "Humidity"}</p>
                      <p className="text-sm font-bold font-mono text-[var(--text-primary)]">
                        {r.ambientHumidity ?? r.temperatures?.ambientHumidity ?? "—"} <span className="text-[10px] font-normal">%</span>
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "printing" && (
            <div className="space-y-4">
              <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                    {isJa ? "製品個別固有ID (Base62 Alphanumeric)" : "Roll Unique ID"}
                  </p>
                  <p className="text-base font-bold font-mono text-[var(--freya-blue)] mt-0.5 select-all">
                    {r.uniqueID || "—"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                    {isJa ? "QRコード形式" : "QR Content"}
                  </p>
                  <p className="text-xs font-mono text-[var(--text-secondary)] mt-0.5">
                    {r.labelHinban || r.hinban},{r.lotNo},{r.meters},{r.uniqueID || "—"}
                  </p>
                </div>
              </div>

              {Array.isArray(r.printHistory) && r.printHistory.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                    {isJa ? `印刷イベント履歴 (${r.printHistory.length} 件)` : `Print Logs (${r.printHistory.length})`}
                  </p>
                  <div className="space-y-2">
                    {r.printHistory.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-xs font-mono space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[var(--text-primary)]">
                            {isJa ? "印刷 #" : "Print #"}{idx + 1} — Roll {item.rollIndex ?? r.rollIndex ?? 1} / {item.totalRolls ?? r.totalRolls ?? 1}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-[4px] text-[10px] font-bold ${
                              item.manualAdvance
                                ? "bg-amber-500/15 text-amber-500"
                                : item.printSuccess !== false
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-rose-500/15 text-rose-500"
                            }`}
                          >
                            {item.manualAdvance
                              ? (isJa ? "手動スキップ" : "Manual Advance")
                              : item.printSuccess !== false
                              ? (isJa ? "印刷成功" : "Printed OK")
                              : (isJa ? "印刷失敗" : "Failed")}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[var(--text-secondary)] pt-1">
                          <div>
                            <span className="text-[var(--text-muted)]">{isJa ? "作業者:" : "Worker:"} </span>
                            {item.worker || "—"}
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">{isJa ? "設備:" : "Machine:"} </span>
                            {item.machine || r.machine || "PSA2"}
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">{isJa ? "時刻:" : "Time:"} </span>
                            {item.timeStr || (item.timestamp ? new Date(item.timestamp).toLocaleTimeString() : "—")}
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">{isJa ? "固有ID:" : "ID:"} </span>
                            <span className="font-bold text-[var(--text-primary)]">{item.uniqueID || r.uniqueID || "—"}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-center text-xs text-[var(--text-muted)] font-mono">
                  {isJa ? "ラベル印刷履歴はありません" : "No print history entries logged"}
                </div>
              )}
            </div>
          )}

          {activeTab === "factory" && (
            <div className="space-y-4">
              {extraPhotosBlock}
              {/* Material label photo taken on the feeding tablet */}
              {photoUrl ? (
                <div className="p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row items-center sm:items-start gap-4">
                  <div
                    onClick={handleOpenPhotoPreview}
                    className="relative group cursor-zoom-in rounded-[6px] overflow-hidden border border-[var(--border)] bg-black/5 hover:border-[var(--freya-blue)] transition-all flex-shrink-0"
                    title={isJa ? "クリックして拡大表示" : "Click to enlarge"}
                  >
                    <img
                      src={photoUrl}
                      alt={isJa ? "材料現品票写真" : "Material Label Photo"}
                      className="h-40 sm:h-48 w-auto max-w-full object-contain rounded-[5px]"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 flex items-center justify-center transition-colors">
                      <span className="material-symbols-outlined text-white opacity-0 group-hover:opacity-100 drop-shadow-md text-2xl transition-opacity">zoom_in</span>
                    </div>
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5 text-xs w-full">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[var(--text-primary)] flex items-center gap-1.5 font-mono">
                        <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 16 }}>photo_camera</span>
                        {isJa ? "材料現品票写真 (投入時撮影)" : "Material Label Photo (taken at feeding)"}
                      </span>
                      <button
                        type="button"
                        onClick={handleOpenPhotoPreview}
                        className="text-[11px] font-mono font-semibold text-[var(--freya-blue)] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 14 }}>fullscreen</span>
                        {isJa ? "拡大" : "Enlarge"}
                      </button>
                    </div>
                    {!(r.imageUrl || r.photoUrl || r.imageURL) && masterImage?.imageURL && (
                      <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                        {isJa ? "※ 撮影写真なし — マスター画像を表示中" : "No captured photo — showing master image"}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-[6px] border border-dashed border-[var(--border)] bg-[var(--surface-subtle)] text-center text-xs text-[var(--text-muted)] font-mono flex items-center justify-center gap-2">
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>no_photography</span>
                  <span>{isJa ? "材料現品票写真なし" : "No photo captured for this roll"}</span>
                </div>
              )}

              {/* Workers entered on the tablets */}
              <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 space-y-3">
                <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span className="material-symbols-outlined" style={{ fontSize: 14 }}>groups</span>
                  {isJa ? "作業者 (タブレット入力)" : "Workers (entered on tablet)"}
                </p>

                {hasWorkerRoles ? (
                  <div className="space-y-1.5">
                    {WORKER_ROLE_DEFS.map((d, idx) => {
                      const names = Array.isArray(workerRoles[d.key]) ? workerRoles[d.key] : [];
                      return (
                        <div key={d.key} className="flex items-start gap-3 text-xs border-b border-[var(--border)] pb-1.5 last:border-b-0">
                          <span className="w-36 flex-shrink-0 font-mono text-[var(--text-muted)]">
                            {idx + 1}. {isJa ? d.ja : d.en}
                            <span className="opacity-70"> ({isJa ? d.en : d.ja})</span>
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {names.length > 0 ? names.map((n) => (
                              <span key={n} className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] font-semibold text-[var(--text-primary)]">
                                {n}
                              </span>
                            )) : <span className="text-[var(--text-muted)]">—</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--text-muted)] font-mono">
                    {isJa ? "役割別の作業者記録なし (旧形式)" : "No per-role worker record (older roll)"}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <p className="text-[10px] font-semibold text-[var(--text-muted)] font-mono mb-0.5">
                      {isJa ? "投入登録者 (タブレット1)" : "Fed by (Tablet 1)"}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-primary)]">{r.feederWorker || r.worker || "—"}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-[var(--text-muted)] font-mono mb-0.5">
                      {isJa ? "包装・印刷者 (タブレット2)" : "Wrapped / printed by (Tablet 2)"}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-primary)]">{r.wrapperWorker || "—"}</p>
                  </div>
                </div>
              </div>

              {/* Timeline */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                  {isJa ? "作業タイムライン (JST)" : "Timeline (JST)"}
                </p>
                {factoryEvents.length > 0 ? (
                  <ol className="relative border-l border-[var(--border)] ml-3 space-y-3">
                    {factoryEvents.map((e) => (
                      <li key={e.key} className="ml-5">
                        <span className={`absolute -left-3 flex h-6 w-6 items-center justify-center rounded-full ${toneClass[e.tone]}`}>
                          <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{e.icon}</span>
                        </span>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">{e.label}</span>
                          <span className="font-mono text-[var(--text-secondary)]">{e.time || "—"}</span>
                        </div>
                        {e.who && (
                          <p className="text-[11px] text-[var(--text-muted)] font-mono mt-0.5">
                            {isJa ? "担当: " : "By: "}<span className="font-semibold text-[var(--text-primary)]">{e.who}</span>
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-center text-xs text-[var(--text-muted)] font-mono">
                    {isJa ? "記録なし" : "No events recorded"}
                  </div>
                )}
              </div>

              {/* Entered / scanned values */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider font-mono">
                  {isJa ? "入力・スキャン値" : "Entered & Scanned Values"}
                </p>
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] divide-y divide-[var(--border)]">
                  {labelValues.map((f, idx) => (
                    <div key={f.label} className="flex items-start gap-4 px-3 py-2.5">
                      <span className="w-28 flex-shrink-0 text-xs text-[var(--text-muted)] font-mono">
                        {idx + 1}. <span className="font-bold text-[var(--text-primary)]">{f.label}</span>
                        {f.sub ? <span className="block pl-4 text-[10px]">{f.sub}</span> : null}
                      </span>
                      <span className={`flex-1 text-right font-mono font-bold text-[var(--text-primary)] select-all ${f.wrap ? "text-xs break-all" : "text-base"}`}>
                        {f.value || "—"}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-2.5 text-xs pt-1">
                  {otherValues.map((f) => (
                    <div key={f.label} className="flex justify-between border-b border-[var(--border)] pb-1.5">
                      <span className="text-[var(--text-muted)] font-mono">{f.label}:</span>
                      <span className="font-bold text-[var(--text-primary)] font-mono select-all">{f.value || "—"}</span>
                    </div>
                  ))}
                </div>
                {(r.manualAdvance || r.finishedEarly) && (
                  <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                    {r.manualAdvance && (
                      <span className="px-2 py-0.5 rounded-[4px] bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                        {isJa ? "手動進行 (印刷不可)" : "Manual advance (no print)"}{r.manualReason ? `: ${r.manualReason}` : ""}
                      </span>
                    )}
                    {r.finishedEarly && (
                      <span className="px-2 py-0.5 rounded-[4px] bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                        {isJa ? "早期終了" : "Finished early"}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="sticky bottom-0 rounded-b-[12px] px-6 py-3 border-t border-[var(--border)] bg-[var(--surface-raised)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate("/firstFactory");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] text-xs font-semibold hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)] transition-colors"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>domain</span>
            {isJa ? "第一工場管理画面を開く" : "Open First Factory Page"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-[6px] bg-[var(--freya-blue)] text-white text-xs font-semibold hover:bg-[var(--freya-blue-hover)] transition-colors shadow-xs"
          >
            {isJa ? "閉じる" : "Close"}
          </button>
        </div>
      </div>

      {/* ── Standard Photo Preview Modal ── */}
      <SensorDevicePhotoPreviewModal
        preview={photoPreview}
        onClose={() => setPhotoPreview(null)}
        zIndex="z-[9999]"
      />
    </div>
  );

  return createPortal(modal, document.body);
}
