import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { fetchMasterImage, editSubmittedRecord, query } from "../services/api";
import { searchApprovalMasterProducts } from "../services/approvalsApi";
import {
  APPROVAL_EDIT_HIDDEN_FIELDS,
  buildApprovalEditSections,
  resolveApprovalEditFieldKind,
  computeApprovalDerivedFields,
  prepareApprovalEditDraft,
  flattenApprovalEditChanges,
} from "../utils/approvalEdit";
import CollapsibleSection from "./CollapsibleSection";
import SensorDevicePhotoPreviewModal from "./SensorDevicePhotoPreviewModal";
import MasterProductDetailModal from "./MasterProductDetailModal";
import RecordEditModal from "./RecordEditModal";
import { useLanguage } from "../contexts/LanguageContext";
import useEscapeClose from "../hooks/useEscapeClose";
import { getMaterialLabelImages } from "../utils/scna";
import OzeBoxLookupModal from "./oze/OzeBoxLookupModal";

// A box ID that opens the box lookup (lots, qty, process chain). Plain text when there is no handler (SCNA).
function BoxIdLink({ id, onOpen, children }) {
  if (!id || !onOpen) return <>{children ?? id}</>;
  return (
    <button type="button" onClick={() => onOpen(id)} title="Open box"
      className="font-mono text-[var(--freya-blue)] hover:underline text-left break-all">
      {children ?? id}
    </button>
  );
}

// ─── Constants ────────────────────────────────────────────────────────────────
export const PROCESS_ACCENT = {
  Kensa: { dot: "bg-amber-400",   label: "text-amber-400", db: "kensaDB" },
  Press: { dot: "bg-emerald-400", label: "text-emerald-400", db: "pressDB" },
  SRS:   { dot: "bg-slate-400",   label: "text-slate-400", db: "SRSDB" },
  Slit:  { dot: "bg-sky-400",     label: "text-sky-400", db: "slitDB" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
function calcWorkHours(start, end) {
  if (!start || !end) return null;
  const s = new Date(`2000-01-01T${start}`);
  const e = new Date(`2000-01-01T${end}`);
  if (e <= s) return null;
  return (e - s) / 3_600_000;
}

function defectChip(rate) {
  const n = parseFloat(rate);
  if (n > 2) return "bg-error/15 text-error";
  if (n > 1) return "bg-amber-400/15 text-amber-400";
  return "bg-emerald-400/15 text-emerald-400";
}

function parseStructuredValue(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

function isStructuredValue(value) {
  return value != null && typeof value === "object";
}

function isLikelyImage(value) {
  return typeof value === "string" && /(?:^data:image\/|\.(png|jpg|jpeg|gif|webp|avif|svg))(?:\?.*)?$/i.test(value);
}

function formatPrimitiveValue(value) {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number" && Number.isFinite(value)) return value.toLocaleString();
  return String(value);
}

function PrimitiveFieldValue({ value, align = "right" }) {
  if (isLikelyImage(value)) {
    return (
      <div className={`flex ${align === "right" ? "justify-end" : "justify-start"}`}>
        <img
          src={value}
          alt="Record field"
          className="max-h-28 rounded-2xl border border-separator/40 bg-surface object-contain"
        />
      </div>
    );
  }

  return (
    <span
      className={`block min-w-0 whitespace-pre-wrap break-all text-xs font-mono text-on-surface-variant ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {formatPrimitiveValue(value)}
    </span>
  );
}

function StructuredValueCard({ value, depth = 0 }) {
  const normalizedValue = parseStructuredValue(value);

  if (!isStructuredValue(normalizedValue)) {
    return <PrimitiveFieldValue value={normalizedValue} align={depth > 0 ? "left" : "right"} />;
  }

  if (Array.isArray(normalizedValue)) {
    const items = normalizedValue.filter((item) => item != null && item !== "");

    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-separator/40 bg-surface-container/40 px-3 py-2 text-[11px] text-outline">
          Empty array
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-separator/40 bg-surface-container/40 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-outline">Array</span>
          <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-on-surface-variant">
            {items.length} item{items.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="space-y-2">
          {items.map((item, index) => {
            const nestedValue = parseStructuredValue(item);
            const nestedStructured = isStructuredValue(nestedValue);
            return (
              <div key={index} className="rounded-2xl border border-outline-variant/15 bg-surface px-3 py-2.5">
                {nestedStructured ? (
                  <div className="space-y-2">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-outline">
                      Item {index + 1}
                    </span>
                    <StructuredValueCard value={nestedValue} depth={depth + 1} />
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-outline">
                      Item {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <PrimitiveFieldValue value={nestedValue} align="right" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const objectEntries = Object.entries(normalizedValue).filter(([, nestedValue]) => nestedValue != null && nestedValue !== "");

  if (objectEntries.length === 0) {
    return (
      <div className="rounded-2xl border border-separator/40 bg-surface-container/40 px-3 py-2 text-[11px] text-outline">
        Empty object
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-separator/40 bg-surface-container/40 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-outline">Object</span>
        <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-on-surface-variant">
          {objectEntries.length} field{objectEntries.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="space-y-2">
        {objectEntries.map(([nestedKey, nestedValue]) => {
          const normalizedNestedValue = parseStructuredValue(nestedValue);
          const nestedStructured = isStructuredValue(normalizedNestedValue);
          return (
            <div key={nestedKey} className="rounded-2xl border border-outline-variant/15 bg-surface px-3 py-2.5">
              {nestedStructured ? (
                <div className="space-y-2">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-outline break-all">
                    {nestedKey}
                  </span>
                  <StructuredValueCard value={normalizedNestedValue} depth={depth + 1} />
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[11px] font-semibold text-outline break-all">{nestedKey}</span>
                  <div className="min-w-0 flex-1">
                    <PrimitiveFieldValue value={normalizedNestedValue} align="right" />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── PhotosSection ────────────────────────────────────────────────────────────
function PhotosSection({ checkImages, labelImages, defectImages = [], totalCount, onPreview }) {
  const { language } = useLanguage();
  const isJa = language === "ja";

  return (
    <CollapsibleSection
      icon="photo_library"
      label={isJa ? "写真一覧" : "Uploaded Photos"}
      badge={<span className="px-1.5 py-0.5 rounded-full bg-surface-container text-[9px] font-semibold normal-case tracking-normal">{totalCount}</span>}
    >
      <div className="pb-5 space-y-4">
          {checkImages.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              {checkImages.map(({ label, url }, index) => (
                <div key={label}>
                  <p className="text-[10px] font-semibold text-outline mb-1.5">{label}</p>
                  <button
                    type="button"
                    onClick={() => onPreview?.("check", index)}
                    className="block w-full rounded-[6px] overflow-hidden border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors duration-150 cursor-zoom-in"
                  >
                    <img src={url} alt={label} className="w-full object-cover max-h-36 bg-black/20" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {labelImages.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-[0.04em]">
                {isJa ? `材料ラベル (${labelImages.length})` : `Material Labels (${labelImages.length})`}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {labelImages.map((url, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onPreview?.("label", i)}
                    className="block w-full rounded-[6px] overflow-hidden border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors duration-150 cursor-zoom-in"
                  >
                    <img
                      src={url}
                      alt={isJa ? `材料ラベル ${i + 1}` : `Material Label ${i + 1}`}
                      className="w-full aspect-square object-cover bg-black/20"
                    />
                    <p className="text-[10px] text-[var(--text-muted)] text-center py-1">
                      {isJa ? `材料ラベル ${i + 1}` : `Material Label ${i + 1}`}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
          {defectImages.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-[0.04em]">
                {isJa ? `不良画像 (${defectImages.length})` : `Defect Images (${defectImages.length})`}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {defectImages.map((url, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onPreview?.("defect", i)}
                    className="block w-full rounded-[6px] overflow-hidden border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors duration-150 cursor-zoom-in"
                  >
                    <img src={url} alt={isJa ? `不良画像 ${i + 1}` : `Defect Image ${i + 1}`} className="w-full aspect-square object-cover bg-black/20" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
    </CollapsibleSection>
  );
}

// ─── BreakTimeSection ─────────────────────────────────────────────────────────
function BreakTimeSection({ record }) {
  const { language } = useLanguage();
  const isJa = language === "ja";

  const data = record.Break_Time_Data ?? {};
  const breaks = Object.entries(data)
    .filter(([, v]) => v?.start && v?.end)
    .map(([k, v]) => ({ key: Array.isArray(data) ? `break${Number(k) + 1}` : k, start: v.start, end: v.end }));

  if (breaks.length === 0) return null;

  // New kensa submissions store breaks as an array + Break_Time_Total_Minutes; legacy uses an object + Total_Break_Minutes.
  const totalMin = record.Total_Break_Minutes ?? record.Break_Time_Total_Minutes ?? 0;
  const breakHeadings = isJa ? ["休憩", "開始", "終了", "所要時間"] : ["Break", "Start", "End", "Duration"];

  return (
    <CollapsibleSection
      icon="coffee"
      label={isJa ? "休憩時間" : "Break Times"}
      badge={<span className="px-2 py-0.5 rounded-[4px] bg-[var(--surface)] border border-[var(--border)] text-[11px] font-medium text-[var(--text-secondary)] normal-case freya-tabular">{totalMin} {isJa ? "分" : "min"}</span>}
    >
      <div className="pb-5">
        <div className="rounded-[8px] overflow-hidden border border-[var(--border)]">
          <table className="ui-table-data w-full">
            <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
              <tr>
                {breakHeadings.map((h) => (
                  <th key={h} className="ui-table-heading px-3.5 py-2 text-left uppercase tracking-[0.04em] text-[var(--text-muted)] text-[12px]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
              {breaks.map(({ key, start, end }) => {
                const s = new Date(`2000-01-01T${start}`);
                const e = new Date(`2000-01-01T${end}`);
                const mins = e > s ? Math.round((e - s) / 60000) : null;
                const formattedKey = isJa
                  ? key.replace(/^break/i, "休憩 ").replace(/([0-9]+)/, " $1").trim()
                  : key.replace(/([0-9]+)/, " $1");
                return (
                  <tr key={key} className="hover:bg-[var(--surface-raised)] transition-colors">
                    <td className="px-3.5 py-2.5 font-medium text-[var(--text-primary)] capitalize">{formattedKey}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--text-secondary)] freya-tabular">{start}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--text-secondary)] freya-tabular">{end}</td>
                    <td className="px-3.5 py-2.5 text-[var(--text-muted)] freya-tabular">{mins != null ? `${mins} ${isJa ? "分" : "min"}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-[var(--text-muted)] mt-2 text-right freya-tabular">
          {isJa
            ? `合計: ${totalMin}分 (${record.Total_Break_Hours ?? 0}時間)`
            : `Total: ${totalMin} min (${record.Total_Break_Hours ?? 0} hrs)`}
        </p>
      </div>
    </CollapsibleSection>
  );
}

// ─── MaintenanceSection ───────────────────────────────────────────────────────
function MaintenanceSection({ record, onPreview }) {
  const { language } = useLanguage();
  const isJa = language === "ja";

  const maint = record.Maintenance_Data ?? {};
  const records = Array.isArray(maint.records) ? maint.records.filter((r) => r.startTime || r.comment) : [];

  if (records.length === 0) return null;

  const totalMin = maint.totalMinutes ?? record.Total_Trouble_Minutes ?? 0;

  return (
    <CollapsibleSection
      icon="build"
      label={isJa ? "メンテナンス / トラブル" : "Maintenance / Trouble"}
      badge={<span className="px-2 py-0.5 rounded-[4px] bg-[var(--surface)] border border-[var(--border)] text-[var(--semantic-warning)] text-[11px] font-medium normal-case freya-tabular">{records.length} {isJa ? "件" : (records.length > 1 ? "records" : "record")}</span>}
    >
      <div className="pb-5 space-y-3">
        {records.map((rec) => {
          const photos = Array.isArray(rec.photos) ? rec.photos.filter(Boolean) : [];
          const s = rec.startTime ? new Date(`2000-01-01T${rec.startTime}`) : null;
          const e = rec.endTime   ? new Date(`2000-01-01T${rec.endTime}`)   : null;
          const mins = (s && e && e > s) ? Math.round((e - s) / 60000) : null;
          return (
            <div key={rec.id ?? rec.timestamp} className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center gap-3 flex-wrap">
                    {rec.startTime && (
                      <span className="text-xs font-mono font-medium text-[var(--text-primary)] freya-tabular">
                        {rec.startTime}{rec.endTime ? ` → ${rec.endTime}` : ""}
                      </span>
                    )}
                    {mins != null && (
                      <span className="px-2 py-0.5 rounded-[4px] bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--semantic-warning)] text-[11px] font-semibold freya-tabular">
                        {mins} {isJa ? "分" : "min"}
                      </span>
                    )}
                  </div>
                  {rec.comment && (
                    <p className="text-xs text-[var(--text-secondary)]">{rec.comment}</p>
                  )}
                </div>
              </div>
              {photos.length > 0 && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {photos.map((url, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onPreview?.(rec, i)}
                      className="block w-full rounded-[6px] overflow-hidden border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors duration-150 cursor-zoom-in"
                    >
                      <img
                        src={url}
                        alt={isJa ? `トラブル写真 ${i + 1}` : `Maintenance photo ${i + 1}`}
                        className="w-full aspect-square object-cover bg-black/20"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <p className="text-[11px] text-[var(--text-muted)] text-right freya-tabular">
          {isJa
            ? `トラブル合計: ${totalMin}分 (${maint.totalHours ?? record.Total_Trouble_Hours ?? 0}時間)`
            : `Total trouble: ${totalMin} min (${maint.totalHours ?? record.Total_Trouble_Hours ?? 0} hrs)`}
        </p>
      </div>
    </CollapsibleSection>
  );
}

// ─── OzeKensaSection ──────────────────────────────────────────────────────────
// 小瀬 kensa interactive records (Kensa_Type inline | solo | sai | dcp | teleport): who inspected how, the new-staff
// flag, hand-overs between the inline tablet and the cutter, sai parents + who missed what, and the boxes labelled.
// Older kensa records have no Kensa_Type, so this renders nothing for them.
const OZE_KENSA_TYPE = {
  inline: { ja: "インライン検査", en: "Inline kensa" },
  solo: { ja: "単独検査", en: "Solo kensa" },
  sai: { ja: "再検査", en: "Re-inspection (sai)" },
  dcp: { ja: "DCP（検査チェック）", en: "DCP (検査 checkbox)" },
  teleport: { ja: "DCP（インラインから引継ぎ）", en: "DCP (handed over from inline)" },
};
function OzeKensaRow({ label, children }) {
  return (
    <div className="flex gap-3 text-xs">
      <span className="w-40 shrink-0 text-[var(--text-muted)]">{label}</span>
      <span className="min-w-0 break-all text-[var(--text-primary)]">{children}</span>
    </div>
  );
}
function OzeKensaSection({ record, onOpenBox }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const type = record?.Kensa_Type;
  if (!type || !OZE_KENSA_TYPE[type]) return null;
  const toArr = (v) => (Array.isArray(v) ? v : []);
  const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? "—" : Number(v).toLocaleString());
  const fmtDT = (v) => {
    if (!v) return "—";
    const d = new Date(typeof v === "number" ? v : String(v));
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
  };
  const ho = record.Kensa_Handover && typeof record.Kensa_Handover === "object" ? record.Kensa_Handover : null;
  const hoFrom = record.Kensa_Handover_From && typeof record.Kensa_Handover_From === "object" ? record.Kensa_Handover_From : null;
  const missed = toArr(record.Missed_By);
  const parents = toArr(record.Parent_Kensa_IDs).length ? toArr(record.Parent_Kensa_IDs) : (record.Parent_Kensa_ID ? [record.Parent_Kensa_ID] : []);
  const printed = toArr(record.Printed_Boxes);
  const layoutText = (l) => ({ final: isJa ? "検査済" : "Inspected", saiPending: isJa ? "再検査待ち" : "Waiting for sai", spare: isJa ? "予備" : "Spare" }[l] || l || "—");
  const th = "px-3 py-2 text-left uppercase tracking-[0.04em] text-[var(--text-muted)] text-[11px] font-semibold";
  const td = "px-3 py-2 text-xs text-[var(--text-primary)] align-top";
  const Row = OzeKensaRow;
  return (
    <CollapsibleSection icon="fact_check" label={isJa ? "小瀬 検査" : "OZE kensa"} defaultOpen
      badge={<span className="px-1.5 py-0.5 rounded-full bg-surface-container text-[9px] font-semibold normal-case tracking-normal">{isJa ? OZE_KENSA_TYPE[type].ja : OZE_KENSA_TYPE[type].en}</span>}>
      <div className="pb-5 space-y-3">
        <Row label={isJa ? "検査の種類" : "Kensa type"}>{isJa ? OZE_KENSA_TYPE[type].ja : OZE_KENSA_TYPE[type].en}</Row>
        {record.Needs_SaiKensa === true && (
          <Row label={isJa ? "再検査" : "Sai kensa"}><span className="font-semibold text-amber-500">{isJa ? "必要（新人の検査）" : "Required (new staff)"}</span></Row>
        )}
        {ho && (
          <Row label={isJa ? "切断者へ引継ぎ" : "Handed to the cutter"}>
            {ho.by === "deadTablet" ? (isJa ? "タブレット停止のため切断機側で再開" : "Tablet stopped: continued on the cutter") : (isJa ? "検査者が引継ぎ" : "By the inspector")}
            {" · "}{fmtDT(ho.at)}{ho.toWorker ? ` → ${ho.toWorker}` : ""}
          </Row>
        )}
        {hoFrom && (
          <Row label={isJa ? "引継ぎ元" : "Continued from"}>
            {isJa ? "インライン検査の記録" : "Inline kensa record"} <span className="font-mono">{hoFrom.kensaRecordId || "—"}</span> · {fmtDT(hoFrom.at)}
          </Row>
        )}
        {record.Inline_Kensa_Taken != null && (
          <Row label={isJa ? "インライン検査済み" : "Already inspected inline"}>{num(record.Inline_Kensa_Taken)} {isJa ? "個（この記録はその残り）" : "pcs (this record = the rest of the run)"}</Row>
        )}
        {record.Spare_Added != null && <Row label={isJa ? "予備で補充" : "Refilled from spare"}>{num(record.Spare_Added)}</Row>}
        {parents.length > 0 && <Row label={isJa ? "最初の検査記録" : "First kensa record(s)"}><span className="font-mono">{parents.join(", ")}</span></Row>}
        {record.Source_Run_ID && <Row label="Run ID"><span className="font-mono">{record.Source_Run_ID}</span></Row>}
        {missed.length > 0 && (
          <div>
            <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-[0.04em]">{isJa ? "見逃し（再検査で見つかった不良）" : "Missed (NG found by sai)"}</p>
            <div className="rounded-[8px] overflow-x-auto border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
                  <tr><th className={th}>{isJa ? "最初の検査者" : "First inspector"}</th><th className={th}>{isJa ? "不良" : "NG"}</th><th className={th}>{isJa ? "箱" : "Boxes"}</th></tr>
                </thead>
                <tbody>
                  {missed.map((m, i) => (
                    <tr key={i} className="border-b border-[var(--border)] last:border-0">
                      <td className={td}>{m.worker || "—"}</td>
                      <td className={`${td} font-mono ${Number(m.ng) > 0 ? "text-[var(--semantic-error)] font-semibold" : ""}`}>{num(m.ng)}</td>
                      <td className={`${td} font-mono`}>{toArr(m.boxes).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {printed.length > 0 && (
          <div>
            <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-[0.04em]">{isJa ? "ラベルを印刷した箱" : "Boxes labelled"} ({printed.length})</p>
            <div className="rounded-[8px] overflow-x-auto border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
                  <tr>
                    <th className={th}>{isJa ? "ボックスID" : "Box ID"}</th>
                    <th className={th}>{isJa ? "ラベル" : "Label"}</th>
                    {printed.some((b) => b.qtyIn != null) && <th className={th}>{isJa ? "受入" : "In"}</th>}
                    {printed.some((b) => b.qtyIn != null) && <th className={th}>{isJa ? "不良" : "NG"}</th>}
                    {printed.some((b) => Number(b.spareAdded) > 0) && <th className={th}>{isJa ? "予備" : "Spare"}</th>}
                    <th className={th}>{isJa ? "数量" : "Qty"}</th>
                    <th className={th}>{isJa ? "再印刷" : "Reprints"}</th>
                  </tr>
                </thead>
                <tbody>
                  {printed.map((b, i) => (
                    <tr key={i} className="border-b border-[var(--border)] last:border-0">
                      <td className={`${td} font-mono`}>{b.boxId ? <BoxIdLink id={b.boxId} onOpen={onOpenBox} /> : (isJa ? "（IDなし）" : "(no ID)")}{b.partial ? <span className="ml-1 text-[var(--text-muted)]">{isJa ? "部分" : "partial"}</span> : null}</td>
                      <td className={td}>{layoutText(b.layout)}</td>
                      {printed.some((x) => x.qtyIn != null) && <td className={`${td} font-mono`}>{num(b.qtyIn)}</td>}
                      {printed.some((x) => x.qtyIn != null) && <td className={`${td} font-mono`}>{num(b.ng)}</td>}
                      {printed.some((x) => Number(x.spareAdded) > 0) && <td className={`${td} font-mono`}>{num(b.spareAdded)}</td>}
                      <td className={`${td} font-mono`}>{num(b.qty)}</td>
                      <td className={`${td} font-mono`}>{num(b.reprints)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
}

// ─── KensaTraceSection ────────────────────────────────────────────────────────
// New-format kensaDB records (box traceability): inputs (Lot_Details), spare lots, label bypass,
// unlabelled NG and stop calls. Legacy records have none of these, so this renders nothing for them.
// Press records (DCP interactive, 小瀬 OZE and SCNA) also have Lot_Details, but one entry per MATERIAL LOT
// ({ lotNumber, machine, shots, feedPitch, meters, pieces, … }); those get their own material lot table.
function isBoxEntry(d) {
  return !!d && typeof d === "object" && (d.boxId != null || d.srsId != null || d.qty != null || d.ngTotal != null
    || Array.isArray(d.lots) || Array.isArray(d.lotDetails) || d.legacy === true);
}
function isMaterialLotEntry(d) {
  return !!d && typeof d === "object" && !isBoxEntry(d) && d.lotNumber != null;
}

function KensaTraceSection({ record, processName, onOpenBox }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const toArr = (v) => (Array.isArray(v) ? v : []);
  const kensaBoxes = toArr(record.Kensa_Box_IDs);
  const inputBoxes = toArr(record.Box_IDs);
  const allLotDetails = toArr(record.Lot_Details);
  const lotDetails = allLotDetails.filter(isBoxEntry);
  const materialLots = allLotDetails.filter(isMaterialLotEntry);
  // On a press record Box_IDs are the boxes it printed; on kensa / SRS they are the boxes that went in
  const isPress = processName !== "Kensa" && processName !== "SRS" && kensaBoxes.length === 0;
  const spareLots = toArr(record.Spare_Lots);
  // OZE press: every label print (also prints without an ID while the server was down), partial boxes flagged
  const printedBoxes = toArr(record.Printed_Boxes);
  const leftover = record.Leftover_Spare && typeof record.Leftover_Spare === "object" ? record.Leftover_Spare : null;
  const mismatch = record.Box_Mismatch && typeof record.Box_Mismatch === "object" ? record.Box_Mismatch : null;
  const unlabelled = toArr(record.Kensa_Unlabelled_NG);
  const stop = record.StopCall && typeof record.StopCall === "object" ? record.StopCall : null;
  const stopRecords = stop ? toArr(stop.records) : [];
  const hasStop = stop && (Number(stop.count) > 0 || stopRecords.length > 0);
  const bypass = record.Kensa_Label_Bypass;

  const hasAny = printedBoxes.length || leftover || mismatch || kensaBoxes.length || inputBoxes.length || lotDetails.length || materialLots.length || spareLots.length || unlabelled.length || hasStop || bypass || record.Submit_UID;
  if (!hasAny) return null;

  const num = (v, digits) => {
    const n = Number(v);
    if (v == null || v === "" || !Number.isFinite(n)) return "—";
    return digits != null ? n.toLocaleString(undefined, { maximumFractionDigits: digits }) : n.toLocaleString();
  };
  const fmtDT = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
  };
  const ngEntries = (ng) => Object.entries(ng && typeof ng === "object" ? ng : {}).filter(([, v]) => Number(v) > 0);
  const th = "px-3 py-2 text-left uppercase tracking-[0.04em] text-[var(--text-muted)] text-[11px] font-semibold";
  const td = "px-3 py-2 text-xs text-[var(--text-primary)] align-top";
  const Chip = ({ children, danger, boxId }) => (boxId && onOpenBox ? (
    <button type="button" onClick={() => onOpenBox(boxId)} title={isJa ? "箱の中身を見る" : "See what is in this box"}
      className="inline-block px-2 py-0.5 rounded-[4px] border text-[11px] font-mono freya-tabular border-[var(--border)] text-[var(--freya-blue)] bg-[var(--surface)] hover:border-[var(--freya-blue)] hover:underline">{children}</button>
  ) : (
    <span className={`inline-block px-2 py-0.5 rounded-[4px] border text-[11px] font-mono freya-tabular ${danger ? "border-[var(--semantic-error)]/40 text-[var(--semantic-error)]" : "border-[var(--border)] text-[var(--text-secondary)]"} bg-[var(--surface)]`}>{children}</span>
  ));
  const Block = ({ title, children }) => (
    <div>
      <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-[0.04em]">{title}</p>
      {children}
    </div>
  );

  return (
    <CollapsibleSection
      icon="inventory_2"
      label={isJa ? "ボックス・ロット トレーサビリティ" : "Boxes & Lot Traceability"}
      defaultOpen
      badge={(lotDetails.length || materialLots.length) > 0 ? <span className="px-1.5 py-0.5 rounded-full bg-surface-container text-[9px] font-semibold normal-case tracking-normal">{lotDetails.length || materialLots.length}</span> : null}
    >
      <div className="pb-5 space-y-4">
        {(kensaBoxes.length > 0 || inputBoxes.length > 0 || record.Submit_UID || record.Run_ID || bypass) && (
          <div className="grid grid-cols-1 gap-3">
            {kensaBoxes.length > 0 && (
              <Block title={isJa ? "検査ボックスID" : "Kensa Box IDs"}>
                <div className="flex flex-wrap gap-1.5">{kensaBoxes.map((b) => <Chip key={b} boxId={b}>{b}</Chip>)}</div>
              </Block>
            )}
            {record.Run_ID && (
              <Block title="Run ID"><span className="text-xs font-mono text-[var(--text-secondary)] break-all">{record.Run_ID}</span></Block>
            )}
            {inputBoxes.length > 0 && !(isPress && printedBoxes.length > 0) && (
              <Block title={isPress ? (isJa ? "印刷ボックスID" : "Printed Box IDs") : (isJa ? "投入ボックスID" : "Input Box IDs")}>
                <div className="flex flex-wrap gap-1.5">{inputBoxes.map((b) => <Chip key={b} boxId={b}>{b}</Chip>)}</div>
              </Block>
            )}
            {bypass && (
              <Block title={isJa ? "ラベルバイパス" : "Label Bypass"}>
                <span className="text-xs text-[var(--text-primary)] break-all">{typeof bypass === "object" ? JSON.stringify(bypass) : String(bypass)}</span>
              </Block>
            )}
            {record.Submit_UID && (
              <Block title="Submit UID"><span className="text-xs font-mono text-[var(--text-secondary)] break-all">{record.Submit_UID}</span></Block>
            )}
          </div>
        )}

        {isPress && printedBoxes.length > 0 && (
          <Block title={`${isJa ? "印刷ボックス" : "Printed boxes"} (${printedBoxes.length}) — ${record.Boxed_Pieces != null ? num(record.Boxed_Pieces) : "—"} pcs`}>
            <div className="rounded-[8px] overflow-x-auto border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
                  <tr>
                    <th className={th}>{isJa ? "ボックスID" : "Box ID"}</th>
                    <th className={`${th} text-right`}>{isJa ? "数量" : "Qty"}</th>
                    <th className={th}>{isJa ? "備考" : "Notes"}</th>
                    <th className={th}>{isJa ? "印刷日時" : "Printed"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                  {printedBoxes.map((b, i) => (
                    <tr key={`${b.boxId || "noid"}-${i}`}>
                      <td className={`${td} font-mono`}>{b.boxId ? <BoxIdLink id={b.boxId} onOpen={onOpenBox} /> : <span className="text-[var(--text-muted)]">{isJa ? "(IDなし・サーバー未接続)" : "(no ID — server offline)"}</span>}</td>
                      <td className={`${td} text-right font-mono freya-tabular`}>{num(b.qty)}</td>
                      <td className={td}>
                        <div className="flex flex-wrap gap-1">
                          {b.partial ? <Chip danger>{isJa ? "部分箱" : "Partial"}</Chip> : null}
                          {Number(b.sparePieces) > 0 ? <Chip>{isJa ? "スペア" : "Spare"} {b.sparePieces}</Chip> : null}
                          {Number(b.reprints) > 0 ? <Chip>{isJa ? "再印刷" : "Reprinted"} ×{b.reprints}</Chip> : null}
                          {!b.partial && !(Number(b.sparePieces) > 0) && !(Number(b.reprints) > 0) ? "—" : null}
                        </div>
                      </td>
                      <td className={`${td} font-mono`}>{fmtDT(b.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Block>
        )}

        {(leftover || mismatch) && (
          <div className="space-y-1.5">
            {leftover && (
              <div className="text-xs text-[var(--text-primary)]">
                <Chip>{isJa ? "在庫として保管" : "Kept as spare (在庫)"}</Chip>{" "}
                {num(leftover.pieces)} pcs{toArr(leftover.lots).length ? ` — ${toArr(leftover.lots).map((l) => l?.lotNumber).filter(Boolean).join(", ")}` : ""}
              </div>
            )}
            {mismatch && (
              <div className="text-xs text-[var(--semantic-error)]">
                <Chip danger>{isJa ? "ラベル過多" : "More labels than pieces"}</Chip>{" "}
                {isJa ? `ラベル ${num(mismatch.labelled)} 個 / 良品 ${num(mismatch.good)} 個 (作業者が確認後に送信)` : `labelled ${num(mismatch.labelled)} / good ${num(mismatch.good)} (submitted anyway by the worker)`}
              </div>
            )}
          </div>
        )}

        {lotDetails.length > 0 && (
          <Block title={isJa ? "投入内訳 (ロット / 不良)" : "Inputs (lots / NG)"}>
            <div className="rounded-[8px] overflow-x-auto border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
                  <tr>
                    <th className={th}>{isJa ? "ボックス" : "Box"}</th>
                    <th className={`${th} text-right`}>{isJa ? "数量" : "Qty"}</th>
                    <th className={th}>{isJa ? "ロット" : "Lots"}</th>
                    <th className={th}>NG</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                  {lotDetails.map((d, i) => {
                    const lots = toArr(d.lotDetails).length > 0
                      ? toArr(d.lotDetails).map((l) => ({ lotNumber: l.lotNumber, pieces: l.pieces }))
                      : toArr(d.lots).map((l) => ({ lotNumber: typeof l === "string" ? l : l?.lotNumber, pieces: null }));
                    const ng = ngEntries(d.ng);
                    return (
                      <tr key={`${d.boxId || d.srsId || "legacy"}-${i}`}>
                        <td className={`${td} font-mono`}>
                          {d.boxId ? <BoxIdLink id={d.boxId} onOpen={onOpenBox} /> : (d.srsId || (isJa ? "(ラベルなし)" : "(no label)"))}
                          {d.srsId && d.boxId ? <div className="text-[var(--text-muted)]">SRS {d.srsId}</div> : null}
                          {d.legacy ? <div className="text-[var(--text-muted)]">legacy</div> : null}
                        </td>
                        <td className={`${td} text-right font-mono freya-tabular`}>{d.qty != null ? Number(d.qty).toLocaleString() : "—"}</td>
                        <td className={td}>
                          <div className="flex flex-wrap gap-1">
                            {lots.length === 0 ? "—" : lots.map((l, j) => (
                              <Chip key={`${l.lotNumber}-${j}`}>{l.lotNumber}{l.pieces != null ? ` · ${l.pieces}pcs` : ""}</Chip>
                            ))}
                          </div>
                        </td>
                        <td className={td}>
                          {Number(d.ngTotal) > 0 || ng.length > 0 ? (
                            <div className="flex flex-wrap gap-1 items-center">
                              <span className="text-[var(--semantic-error)] font-semibold freya-tabular mr-1">{Number(d.ngTotal) || ng.reduce((a, [, v]) => a + Number(v), 0)}</span>
                              {ng.map(([k, v]) => <Chip key={k} danger>{k.replace(/^counter-/, "#")}: {v}</Chip>)}
                            </div>
                          ) : "0"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Block>
        )}

        {materialLots.length > 0 && (
          <Block title={isJa ? "材料ロット" : "Material lots"}>
            <div className="rounded-[8px] overflow-x-auto border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
                  <tr>
                    <th className={th}>{isJa ? "ロット" : "Lot"}</th>
                    <th className={th}>{isJa ? "設備" : "Machine"}</th>
                    <th className={`${th} text-right`}>{isJa ? "ショット" : "Shots"}</th>
                    <th className={`${th} text-right`}>{isJa ? "送りピッチ" : "Feed pitch"}</th>
                    <th className={`${th} text-right`}>{isJa ? "メートル" : "Meters"}</th>
                    <th className={`${th} text-right`}>{isJa ? "数量" : "Pieces"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                  {materialLots.map((l, i) => (
                    <tr key={`${l.lotNumber}-${l.machine || ""}-${i}`}>
                      <td className={`${td} font-mono`}>
                        {l.lotNumber || "—"}
                        {l.materialSeiban ? <div className="text-[var(--text-muted)]">{l.materialSeiban}</div> : null}
                      </td>
                      <td className={`${td} font-mono`}>{l.machine || "—"}</td>
                      <td className={`${td} text-right font-mono freya-tabular`}>
                        {num(l.shots)}
                        {l.countSource === "auto-confirmed" ? <div className="text-[10px] text-[var(--text-muted)]">{isJa ? "自動" : "auto"}</div> : null}
                      </td>
                      <td className={`${td} text-right font-mono freya-tabular`}>{l.feedPitch != null ? `${num(l.feedPitch)}` : "—"}</td>
                      <td className={`${td} text-right font-mono freya-tabular`}>{l.meters != null ? `${num(l.meters, 2)} m` : "—"}</td>
                      <td className={`${td} text-right font-mono freya-tabular`}>{num(l.pieces)}</td>
                    </tr>
                  ))}
                </tbody>
                {materialLots.length > 1 && (
                  <tfoot className="border-t border-[var(--border)] bg-[var(--surface-raised)]">
                    <tr>
                      <td className={`${td} font-semibold`} colSpan={2}>{isJa ? "合計" : "Total"}</td>
                      <td className={`${td} text-right font-mono freya-tabular font-semibold`}>{num(materialLots.reduce((a, l) => a + (Number(l.shots) || 0), 0))}</td>
                      <td className={td} />
                      <td className={`${td} text-right font-mono freya-tabular font-semibold`}>{`${num(record.Total_Meters ?? materialLots.reduce((a, l) => a + (Number(l.meters) || 0), 0), 2)} m`}</td>
                      <td className={`${td} text-right font-mono freya-tabular font-semibold`}>{num(record.Total_Pieces ?? materialLots.reduce((a, l) => a + (Number(l.pieces) || 0), 0))}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </Block>
        )}

        {spareLots.length > 0 && (
          <Block title={`${isJa ? "スペアからの部分数" : "Partial From Spare"} (${spareLots.length}) — ${Number(record["スペアからの部分数"]) || spareLots.reduce((a, l) => a + (Number(l.pieces) || 0), 0)} pcs`}>
            <div className="rounded-[8px] overflow-x-auto border border-[var(--border)]">
              <table className="w-full">
                <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)]">
                  <tr>
                    <th className={th}>{isJa ? "ロット" : "Lot"}</th>
                    <th className={`${th} text-right`}>{isJa ? "数量" : "Pieces"}</th>
                    <th className={th}>{isJa ? "追加日時" : "Added"}</th>
                    <th className={th}>{isJa ? "作業者" : "Worker"}</th>
                    <th className={th}>{isJa ? "使用ボックス" : "Used in box"}</th>
                    {spareLots.some((l) => l.sourceBoxId) && <th className={th}>{isJa ? "元の箱" : "From box"}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                  {spareLots.map((l, i) => (
                    <tr key={`${l.lotNumber}-${i}`}>
                      <td className={`${td} font-mono`}>{l.lotNumber || "—"}</td>
                      <td className={`${td} text-right font-mono freya-tabular`}>{l.pieces ?? "—"}</td>
                      <td className={`${td} font-mono`}>{fmtDT(l.at)}</td>
                      <td className={td}>{l.worker || "—"}</td>
                      <td className={`${td} font-mono`}>{l.boxId || l.consumedByBoxUid || (l.used === false ? (isJa ? "未使用" : "not used") : "—")}</td>
                      {spareLots.some((x) => x.sourceBoxId) && <td className={`${td} font-mono`}>{l.sourceBoxId || "—"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Block>
        )}

        {unlabelled.length > 0 && (
          <Block title={isJa ? "ラベルなし不良" : "Unlabelled NG"}>
            <div className="space-y-1.5">
              {unlabelled.map((u, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-mono text-[var(--text-primary)]">{u.boxId || u.srsId || (isJa ? "(ラベルなし)" : "(no label)")}</span>
                  <span className="text-[var(--semantic-error)] font-semibold freya-tabular">{u.ngTotal}</span>
                  {ngEntries(u.ng).map(([k, v]) => <Chip key={k} danger>{k.replace(/^counter-/, "#")}: {v}</Chip>)}
                </div>
              ))}
            </div>
          </Block>
        )}

        {hasStop && (
          <Block title={`${isJa ? "停止呼出" : "Stop Calls"} — ${stop.count ?? stopRecords.length}× · ${stop.totalWaitMinutes ?? 0} ${isJa ? "分" : "min"}`}>
            {stopRecords.length > 0 && (
              <div className="overflow-x-auto rounded-[6px] border border-[var(--border)]">
                <table className="min-w-full border-collapse">
                  <thead className="bg-[var(--surface-subtle)]">
                    <tr>
                      <th className={th}>#</th>
                      <th className={th}>{isJa ? "呼出" : "Called"}</th>
                      <th className={th}>{isJa ? "到着" : "Arrived"}</th>
                      <th className={`${th} text-right`}>{isJa ? "待ち時間" : "Wait"}</th>
                      <th className={th}>{isJa ? "対応者" : "Responder"}</th>
                      <th className={th}>{isJa ? "解除方法" : "Resolved by"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stopRecords.map((r, i) => {
                      const waitSec = Number(r.waitSeconds);
                      const wait = Number.isFinite(waitSec)
                        ? (waitSec >= 60 ? `${Math.floor(waitSec / 60)}m ${waitSec % 60}s` : `${waitSec}s`)
                        : (r.waitMinutes != null ? `${r.waitMinutes} ${isJa ? "分" : "min"}` : "—");
                      const isAuto = r.leaderRole === "Auto" || r.leaderUsername === "system" || Boolean(r.resolvedBy);
                      return (
                        <tr key={i} className="border-t border-[var(--border)]">
                          <td className={`${td} text-[var(--text-muted)] font-mono`}>{i + 1}</td>
                          <td className={`${td} font-mono`}>{r.calledAt || "—"}</td>
                          <td className={`${td} font-mono`}>{r.arrivedAt || "—"}</td>
                          <td className={`${td} text-right font-mono freya-tabular`}>{wait}</td>
                          <td className={td}>
                            <div className="font-medium">{r.leaderName || "—"}</div>
                            {r.leaderRole || r.leaderUsername ? (
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {[r.leaderRole, r.leaderUsername && r.leaderUsername !== "system" ? `@${r.leaderUsername}` : ""].filter(Boolean).join(" · ")}
                              </div>
                            ) : null}
                          </td>
                          <td className={td}>
                            {r.resolvedBy ? <Chip>{r.resolvedBy}</Chip> : isAuto ? <Chip>{isJa ? "自動" : "Auto"}</Chip> : <span className="text-[var(--text-muted)]">{isJa ? "班長" : "Leader"}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Block>
        )}
      </div>
    </CollapsibleSection>
  );
}

// ─── RecordDetailModal ────────────────────────────────────────────────────────
// Props:
//   record      — the raw production record object
//   processName — string key matching PROCESS_ACCENT (e.g. "Press", "Kensa")
//   onClose     — callback to close the modal
//   onLotClick  — optional callback(lot: string) when a 材料ロット chip is clicked
//   onUpdated   — optional callback triggered after successful edit
export default function RecordDetailModal({ record, processName, onClose, onLotClick, onUpdated, zIndex }) {
  // Escape closes the top-most modal
  useEscapeClose(onClose);
  const { language } = useLanguage();
  const isJa = language === "ja";

  const [imageData,    setImageData]    = useState(null);
  const [imageLoading, setImageLoading] = useState(true);
  const [copied,       setCopied]       = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);
  // Read-only peek at this item's masterDB record (品番 / 背番号 links, image overlay)
  const [masterPeek, setMasterPeek] = useState(null); // masterDB doc
  const [masterPeekState, setMasterPeekState] = useState(""); // "" | "loading" | "missing"
  // Box ID clicked in the kensa / traceability sections -> 小瀬 box lookup (ozeBoxDB). SCNA boxes live elsewhere.
  const [boxPeek, setBoxPeek] = useState("");

  async function openMasterPeek(by) {
    const hinban = String(record?.["品番"] || "").trim();
    const seban = String(record?.["背番号"] || "").trim();
    const value = by === "背番号" ? seban : hinban;
    if (!value) return;
    setMasterPeekState("loading");
    try {
      let docs = await query("Sasaki_Coating_MasterDB", "masterDB", { [by]: value }, { limit: 20 });
      if (!Array.isArray(docs) || !docs.length) {
        const other = by === "背番号" ? "品番" : "背番号";
        const otherValue = by === "背番号" ? hinban : seban;
        docs = otherValue ? await query("Sasaki_Coating_MasterDB", "masterDB", { [other]: otherValue }, { limit: 20 }) : [];
      }
      const list = Array.isArray(docs) ? docs : [];
      // Same item in several factories: the one with both numbers and this record's factory first
      const score = (d) => (d["品番"] === hinban ? 2 : 0) + (d["背番号"] === seban ? 2 : 0) + (d["工場"] === record?.["工場"] ? 1 : 0);
      const best = [...list].sort((a, b) => score(b) - score(a))[0];
      if (best) { setMasterPeek(best); setMasterPeekState(""); }
      else setMasterPeekState("missing");
    } catch {
      setMasterPeekState("missing");
    }
  }
  useEffect(() => {
    if (masterPeekState !== "missing") return undefined;
    const t = setTimeout(() => setMasterPeekState(""), 3000);
    return () => clearTimeout(t);
  }, [masterPeekState]);

  const [isEditing, setIsEditing] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const editFieldOptionsCacheRef = useRef(new Map());

  const authUser = JSON.parse(localStorage.getItem("authUser")) || {};
  const role = authUser.role || "";
  const canEdit = ["admin", "部長", "係長", "課長"].includes(role);

  function handleEditClick() {
    if (!canEdit) {
      alert(isJa ? "編集モードを使用する権限がありません。" : "You are not permitted to use the edit mode.");
      return;
    }
    setIsEditing(true);
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  useEffect(() => {
    if (!record || isEditing) return;
    let cancelled = false;
    setImageLoading(true);
    setImageData(null);
    fetchMasterImage(record["品番"], record["背番号"]).then((d) => {
      if (!cancelled) { setImageData(d); setImageLoading(false); }
    });
    return () => { cancelled = true; };
  }, [record, isEditing]);

  async function loadFieldPickerOptions(path, draft) {
    const currentValue = String(draft?.[path] || "").trim();
    if (!["設備", "Worker_Name", "工場"].includes(path)) {
      return currentValue ? [currentValue] : [];
    }
    const selectedFactory = String(draft?.工場 || "").trim();
    const cacheKey = `${path}::${selectedFactory}`;
    if (editFieldOptionsCacheRef.current.has(cacheKey)) {
      const cachedOptions = editFieldOptionsCacheRef.current.get(cacheKey);
      return [...new Set([...cachedOptions, currentValue].filter(Boolean))]
        .sort((left, right) => String(left).localeCompare(String(right), "ja"));
    }
    let values = [];
    try {
      if (path === "工場") {
        const res = await query("Sasaki_Coating_MasterDB", "factoryDB", {}, { projection: { "工場": 1 } });
        values = (Array.isArray(res) ? res : res.data || []).map(doc => doc["工場"]);
      } else if (path === "設備") {
        const q = selectedFactory ? { "工場": selectedFactory } : {};
        const res = await query("Sasaki_Coating_MasterDB", "setsubiDB", q, { projection: { "name": 1 } });
        values = (Array.isArray(res) ? res : res.data || []).map(doc => doc.name);
      } else if (path === "Worker_Name") {
        const res = await query("Sasaki_Coating_MasterDB", "workerDB", {}, { projection: { "Name": 1 } });
        values = (Array.isArray(res) ? res : res.data || []).map(doc => doc.Name);
      }
    } catch (e) {
      console.error("Failed to load options for", path, e);
    }
    editFieldOptionsCacheRef.current.set(cacheKey, values);
    return [...new Set([...values, currentValue].filter(Boolean))]
      .sort((left, right) => String(left).localeCompare(String(right), "ja"));
  }

  async function handleSaveEdit({ draft, note }) {
    if (!canEdit) {
      alert(isJa ? "編集モードを使用する権限がありません。" : "You are not permitted to use the edit mode.");
      setIsEditing(false);
      return;
    }
    if (!PROCESS_ACCENT[processName]?.db) return;
    setEditBusy(true);
    try {
      const flattenedChanges = flattenApprovalEditChanges(draft);

      await editSubmittedRecord({
        collection: PROCESS_ACCENT[processName].db,
        docId: record._id?.$oid || record._id,
        changes: flattenedChanges,
        editedBy: authUser.name || authUser.username,
        editedByUsername: authUser.username,
        editNote: note,
        pendingImageOps: draft._pendingImageOps || []
      });
      alert(isJa ? "実績を更新しました。" : "Record updated successfully!");
      setIsEditing(false);
      if (typeof onUpdated === "function") {
        onUpdated();
      }
      onClose();
    } catch (err) {
      alert(isJa ? `変更の保存に失敗しました: ${err.message}` : `Failed to save changes: ${err.message}`);
    } finally {
      setEditBusy(false);
    }
  }

  if (!record) return null;

  const qty      = Number(record.Process_Quantity) || Number(record.Total) || 0;
  const ng       = Number(record.SRS_Total_NG) || Number(record.Total_NG) || 0;
  const defRate  = qty > 0 ? ((ng / qty) * 100).toFixed(2) : "0.00";
  const hrs      = calcWorkHours(record.Time_start, record.Time_end);
  const defColor = parseFloat(defRate) > 2 ? "text-error" : parseFloat(defRate) > 1 ? "text-amber-400" : "text-emerald-400";

  const materialLots = record["材料ロット"]
    ? String(record["材料ロット"]).split(",").map((l) => l.trim()).filter(Boolean)
    : [];
  // Lots the box lookup falls back on when a box saved none: 材料ロット + material Lot_Details of this record
  const boxFallbackLots = Array.from(new Set([
    ...materialLots,
    ...(Array.isArray(record.Lot_Details) ? record.Lot_Details : []).filter(isMaterialLotEntry).map((l) => String(l.lotNumber)),
  ]));
  const openBox = /SCNA/i.test(String(record["工場"] || "")) ? null : (id) => setBoxPeek(String(id || ""));

  const SKIP    = new Set(["_id", "_source", "__v", "非不良廃棄_詳細"]);
  const entries = Object.entries(record).filter(([k]) => !SKIP.has(k) && record[k] != null && record[k] !== "");

  const kensaCounters = Object.entries(record?.Counters || {})
    .filter(([, v]) => Number(v) > 0)
    .map(([k, v]) => [k, v, true]);

  const isHidase = record["工場"] === "肥田瀬";

  const keyFields = [
    [isJa ? "工場" : "Factory",         record["工場"]],
    [isJa ? "日付" : "Date",            record.Date],
    [isJa ? "作業者" : "Operator",       record.Worker_Name || record["作業者"] || record.worker || record.operator],
    [isJa ? "設備" : "Equipment",       record["設備"]],
    [isJa ? "開始時刻" : "Start Time",   record.Time_start],
    [isJa ? "終了時刻" : "End Time",     record.Time_end],
    [isJa ? "稼働時間" : "Work Hours",   hrs != null ? (isJa ? `${hrs.toFixed(2)} 時間` : `${hrs.toFixed(2)} hrs`) : (record.Total_Work_Hours != null ? (isJa ? `${Number(record.Total_Work_Hours).toFixed(2)} 時間` : `${Number(record.Total_Work_Hours).toFixed(2)} hrs`) : null)],
    ...(isHidase ? [
      [isJa ? "疵引処理数" : "Scratch Rework Qty", record["疵引処理数"]],
    ] : []),
    [isJa ? "サイクルタイム" : "Cycle Time", record.Cycle_Time ? (isJa ? `${record.Cycle_Time}秒` : `${record.Cycle_Time}s`) : null],
    [isJa ? "ショット数" : "Shot Count",  record["ショット数"]],
    ...kensaCounters,
    ["疵引不良",  record["疵引不良"], true],
    ["加工不良",  record["加工不良"], true],
    ["くっつき・めくれ", record["くっつき・めくれ"], true],
    ["シワ",      record["シワ"], true],
    ["転写位置ズレ", record["転写位置ズレ"], true],
    ["転写不良",  record["転写不良"], true],
    ["文字欠け",  record["文字欠け"], true],
    ["その他不良", record["その他"], true],
    [isJa ? "予備 (Spare)" : "Spare",     record.Spare],
    [isJa ? "スペアからの部分数" : "Partial From Spare", record["スペアからの部分数"]],
    ...(processName === "Kensa" ? [
      [isJa ? "残数量" : "Remaining Qty", record.Remaining_Quantity],
      [isJa ? "タブレット" : "Tablet", record.Tablet_Home],
    ] : []),
    [isJa ? "コメント" : "Comment",      record.Comment],
    [isJa ? "製造ロット" : "Production Lot", record["製造ロット"]],
  ].filter(([, v]) => v != null && v !== "");

  // Quantity breakdown, one row each so it reads as a sum: 処理数 − 不良 (− 非不良廃棄 at 肥田瀬) = 合計
  const qtyRows = [
    { key: "pq", sign: "", label: isJa ? "処理数" : "Process Quantity", value: record.Process_Quantity },
    { key: "ng", sign: "−", label: isJa ? "不良数 (合計)" : "Total Defects", value: record.SRS_Total_NG ?? record.Total_NG, ng: true },
    ...(isHidase ? [{ key: "disp", sign: "−", label: isJa ? "非不良廃棄" : "Non-defect Disposal", value: record["非不良廃棄"] }] : []),
    { key: "total", sign: "=", label: isJa ? "合計 (良品数)" : "Total (Good)", value: record.Total, total: true },
  ].filter((r) => r.value != null && r.value !== "");

  const processAccent = PROCESS_ACCENT[processName];

  const modal = (
    <div
      className={`fixed inset-0 ${zIndex || "z-50"} flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="freya-card rounded-[12px] w-full max-w-2xl max-h-[92vh] overflow-y-auto
                   border border-[var(--border)] bg-[var(--surface-raised)] shadow-2xl scrollbar-hide"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 rounded-t-[12px] px-6 py-4 flex items-center justify-between
                        border-b border-[var(--border)] bg-[var(--surface-raised)] backdrop-blur-md">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${processAccent?.dot ?? "bg-[var(--freya-blue)]"}`} />
              <h3 className="text-base font-semibold text-[var(--text-primary)] truncate leading-tight">
                {isJa ? `${processName}工程 — 実績詳細` : `${processName} Process — Record Details`}
              </h3>
            </div>
            <p className="text-[15px] font-semibold tracking-[0.02em] text-[var(--text-muted)] mt-1 font-mono flex flex-wrap items-center gap-x-1.5">
              {["品番", "背番号"].map((key, i) => (
                <span key={key} className="inline-flex items-center gap-1">
                  {i > 0 && <span>/</span>}
                  {record[key] ? (
                    <button
                      type="button"
                      onClick={() => openMasterPeek(key)}
                      title={isJa ? `${key}のマスターを見る` : `View this item in masterDB (${key})`}
                      className="font-mono uppercase text-[var(--freya-blue)] underline decoration-dotted underline-offset-2 hover:decoration-solid cursor-pointer"
                    >
                      {record[key]}
                    </button>
                  ) : (
                    <span>—</span>
                  )}
                </span>
              ))}
              {masterPeekState === "loading" && (
                <span className="material-symbols-outlined animate-spin normal-case" style={{ fontSize: 13 }}>progress_activity</span>
              )}
              {masterPeekState === "missing" && (
                <span className="normal-case tracking-normal font-sans text-[var(--semantic-error)]">
                  {isJa ? "マスターに見つかりません" : "Not found in masterDB"}
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={handleEditClick}
                className="px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] font-semibold hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)] text-xs transition-colors"
              >
                {isJa ? "編集" : "Edit"}
              </button>
            )}
            <button
              onClick={copyLink}
              title={isJa ? "共有リンクをコピー" : "Copy shareable link"}
              className="w-8 h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center justify-center transition-colors"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                {copied ? "check" : "link"}
              </span>
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center justify-center transition-colors"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
            </button>
          </div>
        </div>

        {/* Product image */}
        <div className="px-6 pt-5 pb-2">
          {imageLoading ? (
            <div className="w-full h-40 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
          ) : imageData?.imageURL ? (
            <div className="relative" data-img-wrap>
            <button
              type="button"
              onClick={() => setPhotoPreview({
                eyebrow: isJa ? "マスター画像" : "Master Image",
                displayName: imageData["品名"] ?? record["品番"] ?? (isJa ? "マスター画像" : "Master image"),
                subtitle: `${record["品番"] ?? ""}${record["背番号"] ? ` / ${record["背番号"]}` : ""}`.trim() || undefined,
                images: [{ url: imageData.imageURL, label: imageData["品名"] ?? record["品番"] ?? (isJa ? "マスター画像" : "Master image") }],
                activeIndex: 0,
              })}
              className="block w-full overflow-hidden rounded-[6px] border border-[var(--border)]
                         hover:border-[var(--border-strong)] transition-colors duration-150 cursor-zoom-in"
            >
              <img
                src={imageData.imageURL}
                alt={imageData["品名"] ?? record["品番"]}
                className="w-full max-h-52 object-contain bg-black/10"
                onError={(e) => { e.currentTarget.closest("[data-img-wrap]").classList.add("hidden"); }}
              />
            </button>
            {/* Quick peek at the item's masterDB record */}
            <button
              type="button"
              onClick={() => openMasterPeek("品番")}
              title={isJa ? "マスターを見る" : "View in masterDB"}
              aria-label={isJa ? "マスターを見る" : "View in masterDB"}
              className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white shadow-md backdrop-blur-sm transition hover:bg-black/75 hover:scale-105 cursor-pointer"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>open_in_new</span>
            </button>
            </div>
          ) : (
            <div className="w-full h-10 flex items-center justify-center rounded-[6px] bg-[var(--surface)]
                            border border-[var(--border)] text-xs text-[var(--text-muted)] gap-1.5">
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>image_not_supported</span>
              {isJa ? "画像がありません" : "No image available"}
            </div>
          )}
        </div>

        {/* Stats strip */}
        <div className={`grid ${isHidase ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"} gap-3 px-6 py-4 border-b border-[var(--border)]`}>
          {(isHidase ? [
            { label: isJa ? "良品 (Total)" : "Total (Good)", value: (Number(record.Total) || qty).toLocaleString(), color: "text-[var(--text-primary)]", bg: "bg-[var(--surface)]" },
            { label: isJa ? "処理数" : "Processed (Qty)", value: (Number(record.Process_Quantity) || qty).toLocaleString(), color: "text-[var(--text-primary)]", bg: "bg-[var(--surface)]" },
            { label: isJa ? "非不良廃棄" : "Non-defect Disposal", value: Number(record["非不良廃棄"] ?? 0).toLocaleString(), color: Number(record["非不良廃棄"]) > 0 ? "text-amber-500" : "text-[var(--text-primary)]", bg: "bg-[var(--surface)]" },
            { label: isJa ? "不良数" : "Total NG", value: ng.toLocaleString(), color: ng > 0 ? "text-[var(--semantic-error)]" : "text-[var(--text-primary)]", bg: "bg-[var(--surface)]" },
          ] : [
            { label: isJa ? "総数" : "Total",         value: qty.toLocaleString(), color: "text-[var(--text-primary)]",  bg: "bg-[var(--surface)]" },
            { label: isJa ? "不良数" : "Total NG",     value: ng.toLocaleString(),  color: ng > 0 ? "text-[var(--semantic-error)]" : "text-[var(--text-primary)]", bg: "bg-[var(--surface)]" },
            { label: isJa ? "不良率" : "Defect Rate",  value: `${defRate}%`,        color: defColor, bg: "bg-[var(--surface)]" },
          ]).map(({ label, value, color, bg }) => (
            <div key={label} className={`rounded-[6px] px-3.5 py-3 text-center border border-[var(--border)] ${bg}`}>
              <p className={`text-xl sm:text-2xl font-semibold leading-none freya-tabular ${color}`}>{value}</p>
              <p className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-[0.04em] mt-1.5">{label}</p>
            </div>
          ))}
        </div>

        {/* Key metrics */}
        <div className="px-6 py-4 grid grid-cols-2 gap-x-4 gap-y-3 border-b border-[var(--border)]">
          {keyFields.map(([label, value, isDefectForce]) => {
            const isDefect = isDefectForce || label.includes("不良");
            const hasDefect = isDefect && Number(value) > 0;
            return (
              <div key={label} className="flex flex-col gap-0.5">
                <span className={`text-[11px] font-semibold uppercase tracking-[0.04em] ${hasDefect ? 'text-[var(--semantic-error)]' : 'text-[var(--text-muted)]'}`}>{label}</span>
                <span className={`text-sm font-medium freya-tabular ${hasDefect ? 'text-[var(--semantic-error)] font-semibold' : 'text-[var(--text-primary)]'}`}>{value}</span>
              </div>
            );
          })}
          {qtyRows.length > 0 && (
            <div className="col-span-2 rounded-[6px] border border-[var(--border)] overflow-hidden">
              {qtyRows.map((r) => {
                const n = Number(r.value);
                const red = r.ng && n > 0;
                return (
                  <div
                    key={r.key}
                    className={`flex items-center justify-between gap-3 px-3 py-2 ${r.total ? "bg-[var(--surface)] border-t border-[var(--border)]" : ""}`}
                  >
                    <span className={`flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.04em] ${red ? "text-error" : "text-[var(--text-muted)]"}`}>
                      <span className="w-3 text-center text-sm">{r.sign}</span>
                      {r.label}
                    </span>
                    <span className={`freya-tabular ${r.total ? "text-base font-semibold text-[var(--text-primary)]" : red ? "text-sm font-semibold text-error" : "text-sm font-medium text-[var(--text-primary)]"}`}>
                      {Number.isFinite(n) ? n.toLocaleString() : String(r.value)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {materialLots.length > 0 ? (
            <div className="flex flex-col gap-1.5 col-span-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                {isJa ? "材料ロット" : "Material Lots"}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {materialLots.map((lot) => (
                  <button
                    key={lot}
                    onClick={() => onLotClick?.(lot)}
                    className="px-2.5 py-1 rounded-[4px] bg-[var(--surface)] text-[var(--text-primary)] text-xs font-mono font-medium
                               hover:bg-[var(--surface-raised)] hover:border-[var(--border-strong)] transition-colors duration-150
                               border border-[var(--border)]"
                  >
                    {lot}
                  </button>
                ))}
              </div>
            </div>
          ) : record["材料ロット"] != null && (
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                {isJa ? "材料ロット" : "Material Lots"}
              </span>
              <span className="text-sm font-medium text-[var(--text-primary)] font-mono">{record["材料ロット"]}</span>
            </div>
          )}
        </div>

        {/* Dynamic defect list (不良管理): Defects: [{ id, jp, en, count }] — every defect of the list, NG ones first */}
        {Array.isArray(record.Defects) && record.Defects.length > 0 && (() => {
          const items = record.Defects
            .map((d, i) => ({ key: d?.id ?? i, label: (isJa ? d?.jp : d?.en) || d?.jp || d?.en || d?.id || "?", sub: isJa ? d?.en : d?.jp, count: Number(d?.count) || 0, i }))
            .sort((a, b) => (b.count > 0) - (a.count > 0) || a.i - b.i);
          const sum = items.reduce((s, d) => s + d.count, 0);
          return (
            <div className="px-6 py-4 border-b border-[var(--border)]">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                  {isJa ? "不良内訳" : "Defects"}
                </span>
                <span className={`text-xs font-semibold freya-tabular ${sum > 0 ? "text-error" : "text-[var(--text-muted)]"}`}>
                  {isJa ? `合計 ${sum.toLocaleString()}` : `Total ${sum.toLocaleString()}`}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {items.map((d) => (
                  <div
                    key={d.key}
                    className={`rounded-[6px] border px-3 py-2 flex items-center justify-between gap-2 ${
                      d.count > 0 ? "border-error/30 bg-error/10" : "border-[var(--border)] bg-[var(--surface)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className={`text-xs font-semibold truncate ${d.count > 0 ? "text-error" : "text-[var(--text-primary)]"}`} title={d.label}>{d.label}</p>
                      {d.sub && d.sub !== d.label && (
                        <p className="text-[10px] text-[var(--text-muted)] truncate" title={d.sub}>{d.sub}</p>
                      )}
                    </div>
                    <span className={`text-base font-semibold freya-tabular ${d.count > 0 ? "text-error" : "text-[var(--text-muted)]"}`}>
                      {d.count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* 肥田瀬 初回生産品 / 終物 / サンプル / 調整用 (非不良廃棄) section */}
        {isHidase && (record["非不良廃棄_詳細"] || record["非不良廃棄"] != null) && (
          <div className="px-6 py-4 border-b border-separator/40 bg-surface-container/20">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-500" style={{ fontSize: 18 }}>
                  delete_sweep
                </span>
                <h4 className="text-xs font-semibold text-on-surface uppercase tracking-wider">
                  初回生産品 ・ 終物 ・ サンプル ・ 調整用
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-outline">非不良廃棄 合計:</span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 text-xs font-bold font-mono">
                  {Number(record["非不良廃棄"] ?? 0).toLocaleString()}
                </span>
              </div>
            </div>

            {(() => {
              const details = record["非不良廃棄_詳細"] || {};
              const categories = [
                {
                  label: "初回生産品",
                  count: Number(details["初回生産品"] ?? record["初回生産品"] ?? 0),
                  icon: "flag",
                },
                {
                  label: "終物",
                  count: Number(details["終物"] ?? record["終物"] ?? 0),
                  icon: "stop_circle",
                },
                {
                  label: "サンプル",
                  count: Number(details["サンプル"] ?? record["サンプル"] ?? 0),
                  icon: "science",
                },
                {
                  label: "調整用",
                  count: Number(details["調整用"] ?? record["調整用"] ?? 0),
                  icon: "tune",
                },
              ];

              return (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {categories.map(({ label, count, icon }) => (
                    <div
                      key={label}
                      className={`rounded-xl p-3 border transition-all ${
                        count > 0
                          ? "bg-amber-500/10 border-amber-500/30 shadow-sm"
                          : "bg-surface-container/40 border-separator/30 opacity-70"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-outline mb-1">
                        <span className="material-symbols-outlined text-[13px]">{icon}</span>
                        <span className="text-[10px] font-semibold tracking-wide truncate">{label}</span>
                      </div>
                      <p className={`text-lg font-bold font-mono ${count > 0 ? "text-amber-500" : "text-on-surface-variant"}`}>
                        {count.toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )}

        {/* New-format kensa: boxes, lots, spare, stop calls (renders nothing for legacy records) */}
        <OzeKensaSection record={record} onOpenBox={openBox} />
        <KensaTraceSection record={record} processName={processName} onOpenBox={openBox} />

        {/* Uploaded photos — collapsible */}
        {(() => {
          const checkImages = [
            { label: isJa ? "初物チェック画像" : "Initial Check Image", url: record["初物チェック画像"] },
            { label: isJa ? "終物チェック画像" : "Final Check Image", url: record["終物チェック画像"] },
          ].filter((i) => i.url);
          const labelImages = getMaterialLabelImages(record);
          // Kensa defect photos: OZE kensa tablet 不良写真画像 (array; a single URL string is accepted too) and the older
          // defectImages array. Old OZE kensa records kept one 初物チェック画像 instead: shown above as Initial Check.
          const asList = (v) => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v.trim()] : []).filter((u) => typeof u === "string" && u);
          const defectPhotos = [...new Set([...asList(record["不良写真画像"]), ...asList(record.defectImages)])];
          const totalCount = checkImages.length + labelImages.length + defectPhotos.length;
          if (totalCount === 0) return null;

          function handleOpenPreview(group, index) {
            const combined = [
              ...checkImages.map((image) => ({ url: image.url, label: image.label })),
              ...labelImages.map((url, i) => ({ url, label: isJa ? `材料ラベル ${i + 1}` : `Material Label ${i + 1}` })),
              ...defectPhotos.map((url, i) => ({ url, label: isJa ? `不良画像 ${i + 1}` : `Defect Image ${i + 1}` })),
            ];
            const activeIndex = group === "defect" ? checkImages.length + labelImages.length + index : group === "label" ? checkImages.length + index : index;
            setPhotoPreview({
              eyebrow: isJa ? "実績写真" : "Record Photos",
              displayName: isJa ? `${processName ?? "実績"}写真` : `${processName ?? "Record"} Photos`,
              subtitle: `${record["品番"] ?? ""} / ${record["背番号"] ?? ""}`.trim() || undefined,
              images: combined,
              activeIndex,
            });
          }

          return <PhotosSection checkImages={checkImages} labelImages={labelImages} defectImages={defectPhotos} totalCount={totalCount} onPreview={handleOpenPreview} />;
        })()}

        {/* Break times — collapsible */}
        <BreakTimeSection record={record} />

        {/* Maintenance — collapsible */}
        <MaintenanceSection
          record={record}
          onPreview={(rec, index) => {
            const photos = Array.isArray(rec?.photos) ? rec.photos.filter(Boolean) : [];
            if (!photos.length) return;
            setPhotoPreview({
              eyebrow: isJa ? "メンテナンス写真" : "Maintenance Photos",
              displayName: isJa ? "メンテナンス / トラブル" : "Maintenance / Trouble",
              subtitle: rec?.comment || (rec?.startTime ? `${rec.startTime}${rec?.endTime ? ` → ${rec.endTime}` : ""}` : undefined),
              images: photos.map((url, i) => ({ url, label: isJa ? `トラブル写真 ${i + 1}` : `Maintenance photo ${i + 1}` })),
              activeIndex: index,
            });
          }}
        />

        {/* All fields — collapsible */}
        <CollapsibleSection label={isJa ? "全項目" : "All Fields"} wrapperClassName="px-6 py-4">
          <div className="space-y-0 mt-3">
            {entries.map(([k, v]) => {
              const normalizedValue = parseStructuredValue(v);
              const structured = isStructuredValue(normalizedValue);
              return (
                <div
                  key={k}
                  className="grid grid-cols-1 gap-2 py-3 border-b border-separator/40 last:border-0 md:grid-cols-[minmax(120px,160px)_1fr] md:gap-4"
                >
                  <span className="text-[11px] font-semibold text-outline md:pt-1">{k}</span>
                  {structured ? (
                    <StructuredValueCard value={normalizedValue} />
                  ) : (
                    <PrimitiveFieldValue value={normalizedValue} align="right" />
                  )}
                </div>
              );
            })}
          </div>
        </CollapsibleSection>
      </div>
      <SensorDevicePhotoPreviewModal
        preview={photoPreview}
        onClose={() => setPhotoPreview(null)}
        onNavigate={(direction) => setPhotoPreview((current) => {
          if (!current) return current;
          const images = Array.isArray(current.images) ? current.images : [];
          const next = (Number.isInteger(current.activeIndex) ? current.activeIndex : 0) + direction;
          if (next < 0 || next >= images.length) return current;
          return { ...current, activeIndex: next };
        })}
      />
      <RecordEditModal
        open={isEditing}
        title={isJa ? `${processName} 実績編集` : `Edit ${processName} Record`}
        subtitle={`${record?.品番 || ""} / ${record?.背番号 || ""}`}
        record={record}
        busy={editBusy}
        onClose={() => setIsEditing(false)}
        onSave={handleSaveEdit}
        saveLabel={isJa ? "変更を保存" : "Save Changes"}
        notePlaceholder={isJa ? "変更理由を入力... (必須)" : "Enter reason for edit... (Required)"}
        buildSections={buildApprovalEditSections}
        resolveFieldKind={resolveApprovalEditFieldKind}
        computeDraft={computeApprovalDerivedFields}
        prepareDraft={prepareApprovalEditDraft}
        schemaContext={PROCESS_ACCENT[processName]?.db}
        hiddenFields={APPROVAL_EDIT_HIDDEN_FIELDS}
        linkedProductPaths={{ partNumberPath: "品番", serialNumberPath: "背番号" }}
        loadLinkedProductOptions={searchApprovalMasterProducts}
        loadFieldPickerOptions={loadFieldPickerOptions}
      />
      {boxPeek && (
        <OzeBoxLookupModal
          open
          onClose={() => setBoxPeek("")}
          factory={record["工場"] || "小瀬"}
          initialBoxId={boxPeek}
          fallbackLots={boxFallbackLots}
          zIndex="z-[80]"
          recordZIndex="z-[90]"
        />
      )}
      {masterPeek && (
        <MasterProductDetailModal
          open
          readOnly
          layered
          record={masterPeek}
          onClose={() => setMasterPeek(null)}
        />
      )}
    </div>
  );

  return createPortal(modal, document.body);
}
