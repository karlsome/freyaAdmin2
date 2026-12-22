import { useState, useEffect } from "react";
import ModalShell from "../ModalShell";
import RecordDetailModal from "../RecordDetailModal";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  fetchOzeBox,
  fetchOzeBoxesBySebanggo,
  fetchOzeBoxesByRun,
  fetchOzePendingSai,
  fetchKensaRecordById,
  fetchPressRecordByRun,
  fetchOzeVoidLog,
} from "../../services/ozeApi";

// 小瀬 box traceability: scan / type a box ID (or the whole label QR "品番,qty,boxId") and see what happened to the
// box, process by process: made (press) or old stock -> kensa (inline / solo / DCP / teleport) -> 再検査 (sai).
// SCNA has its own lookup (components/scna/ScnaBoxLookupModal.jsx); this one only reads ozeBoxDB.

const fmtNum = (v) => {
  const n = Number(v);
  return v == null || v === "" || Number.isNaN(n) ? "—" : n.toLocaleString();
};
const fmtTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso)
    : d.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};
// "品番,qty,boxId" -> boxId; a bare ID stays as it is
function parseOzeBoxId(text) {
  const parts = String(text || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3) return parts[2];
  return parts.length === 1 ? parts[0] : "";
}
const looksLikeBoxId = (s) => /-B\d+$/i.test(String(s || "").trim());

const STATUS = {
  none: { ja: "未検査", en: "Not inspected", cls: "border-[var(--border)] text-[var(--text-secondary)]" },
  saiPending: { ja: "再検査待ち", en: "Waiting for sai", cls: "border-amber-500/50 text-amber-500" },
  done: { ja: "検査済", en: "Inspected", cls: "border-emerald-500/50 text-emerald-500" },
  spare: { ja: "予備", en: "Spare", cls: "border-sky-500/50 text-sky-500" },
  inspected: { ja: "検査済", en: "Inspected", cls: "border-emerald-500/50 text-emerald-500" },
  hold: { ja: "保留品", en: "On hold", cls: "border-orange-500/50 text-orange-500" },
  voided: { ja: "無効", en: "Voided", cls: "border-[var(--semantic-error)]/50 text-[var(--semantic-error)]" },
};
// = REASONS in Kurachi "oze void label.js"
const VOID_REASONS = {
  accidental: { ja: "誤って印刷", en: "Accidental print" },
  wrongButton: { ja: "ボタンの押し間違い", en: "Pressed the wrong button" },
  double: { ja: "二重印刷", en: "Printed twice" },
  tooMany: { ja: "箱より多く印刷", en: "More labels than boxes" },
  wrongQty: { ja: "数量間違い", en: "Wrong count" },
  wrongItem: { ja: "品番・背番号間違い", en: "Wrong item" },
  test: { ja: "テスト印刷", en: "Test print" },
  other: { ja: "その他", en: "Other" },
};
const voidReason = (id, note, isJa) => {
  const r = VOID_REASONS[id];
  const t = r ? (isJa ? r.ja : r.en) : id || "—";
  return note ? `${t} (${note})` : t;
};
const VOID_ACTIONS = {
  void: { ja: "無効にした", en: "Voided", cls: "text-[var(--semantic-error)]" },
  refused: { ja: "拒否（リーダー以外）", en: "Refused (no leader)", cls: "text-amber-500" },
  alreadyVoided: { ja: "無効済みを再スキャン", en: "Already voided", cls: "text-[var(--text-secondary)]" },
  unvoid: { ja: "無効を取消", en: "Void undone", cls: "text-sky-500" },
};
const REFUSE_TEXT = {
  "leader scan required": { ja: "リーダーのスキャンなし", en: "No leader scan" },
  "not a leader": { ja: "リーダーではない", en: "Not a leader" },
  "leader not found": { ja: "ユーザーが見つからない", en: "User not found" },
};
const daysAgoIso = (n) => new Date(Date.now() - n * 86400000).toISOString();
const KIND = {
  inline: { ja: "インライン", en: "Inline" },
  solo: { ja: "単独", en: "Solo" },
  dcp: { ja: "DCP（検査チェック）", en: "DCP (検査 checkbox)" },
  teleport: { ja: "引継ぎ", en: "Hand-over" },
  sai: { ja: "再検査", en: "Sai" },
};

function StatusBadge({ status, isJa }) {
  const s = STATUS[status || "none"] || STATUS.none;
  return (
    <span className={`inline-block rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>
      {isJa ? s.ja : s.en}
    </span>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <dt className="text-[11px] font-medium text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-0.5 break-all font-mono text-sm font-semibold text-[var(--text-primary)]">{children ?? "—"}</dd>
    </div>
  );
}

function BoxLink({ id, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(id)}
      className="font-mono text-xs font-semibold text-[var(--freya-blue)] hover:underline break-all"
    >
      {id}
    </button>
  );
}

function StageCard({ stage, isJa, onOpenBox, onOpenRecord, busy }) {
  const p = stage.process;
  if (p === "void" || p === "unvoid") {
    return (
      <li className="relative pl-6">
        <span className="absolute -left-3 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]">
          <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 14 }}>{p === "void" ? "block" : "undo"}</span>
        </span>
        <div className={`rounded-[8px] border p-3 ${p === "void" ? "border-[var(--semantic-error)]/40" : "border-[var(--border)]"} bg-[var(--surface)]`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-sm font-semibold ${p === "void" ? "text-[var(--semantic-error)]" : "text-[var(--text-primary)]"}`}>
              {p === "void" ? (isJa ? "ラベル無効" : "Label voided") : (isJa ? "無効を取消" : "Void undone")}
            </span>
            <span className="ml-auto text-[11px] text-[var(--text-muted)]">{fmtTime(stage.at)}</span>
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
            <Field label={isJa ? "担当" : "By"}>{stage.worker || "—"}</Field>
            {p === "void" && <Field label={isJa ? "承認リーダー" : "Leader"}>{stage.leaderName || stage.leader || "—"}</Field>}
            {p === "void" && <Field label={isJa ? "理由" : "Reason"}>{voidReason(stage.reason, stage.note, isJa)}</Field>}
            {p === "void" && <Field label={isJa ? "端末" : "Device"}>{stage.device || "—"}</Field>}
          </dl>
        </div>
      </li>
    );
  }
  const icon = p === "press" ? "precision_manufacturing" : p === "stock" ? "inventory" : p === "saiKensa" ? "fact_check" : "search";
  const title =
    p === "press" ? (isJa ? "生産（ラベル印刷）" : "Made (label printed)")
      : p === "stock" ? (isJa ? "在庫（旧ラベル・ID付与）" : "Old stock (box ID given)")
        : p === "saiKensa" ? (isJa ? "再検査" : "Re-inspection (sai)")
          : `${isJa ? "検査" : "Kensa"} · ${(KIND[stage.kind] && (isJa ? KIND[stage.kind].ja : KIND[stage.kind].en)) || stage.kind || ""}`;
  const who = p === "press" ? stage.worker : (stage.workers || []).join(", ");
  const machines = Array.isArray(stage.machines) ? stage.machines.join(", ") : stage.machine;
  const defects = Array.isArray(stage.defects) ? stage.defects.filter((d) => Number(d.count) > 0) : [];
  const spare = Array.isArray(stage.spareAdded) ? stage.spareAdded : [];
  const canOpen = (p === "press" && stage.runId) || ((p === "kensa" || p === "saiKensa") && stage.kensaRecordId);
  return (
    <li className="relative pl-6">
      <span className="absolute -left-3 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]">
        <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 14 }}>{icon}</span>
      </span>
      <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-[var(--text-primary)]">{title}</span>
          {stage.needsSai && (
            <span className="rounded-[4px] border border-amber-500/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500">
              {isJa ? "新人 → 再検査" : "New staff → sai"}
            </span>
          )}
          {stage.layout && p !== "press" && p !== "stock" && (
            <span className="rounded-[4px] border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
              {isJa ? "ラベル" : "label"}: {stage.layout}
            </span>
          )}
          <span className="ml-auto text-[11px] text-[var(--text-muted)]">{fmtTime(stage.at)}</span>
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          <Field label={isJa ? "担当" : "By"}>{who || "—"}</Field>
          <Field label={isJa ? "設備" : "Machine"}>{machines || "—"}</Field>
          {p === "press" || p === "stock" ? (
            <Field label={isJa ? "数量" : "Qty"}>{fmtNum(stage.qty)}</Field>
          ) : (
            <>
              <Field label={isJa ? "受入 → 箱の数" : "In → out"}>
                {fmtNum(stage.qtyIn)} → {fmtNum(stage.qtyOut)}
              </Field>
              <Field label={isJa ? "不良" : "NG"}>{fmtNum(stage.ngTotal)}</Field>
            </>
          )}
        </dl>
        {defects.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {defects.map((d) => (
              <span key={d.id} className="rounded-[4px] border border-[var(--semantic-error)]/40 px-2 py-0.5 text-[11px] text-[var(--semantic-error)]">
                {(isJa ? d.jp : d.en || d.jp) || d.id} × {d.count}
              </span>
            ))}
          </div>
        )}
        {spare.length > 0 && (
          <div className="mt-2 text-xs text-[var(--text-secondary)]">
            <span className="font-semibold">{isJa ? "予備で補充" : "Refilled from spare"}:</span>{" "}
            {spare.map((s, i) => (
              <span key={i} className="mr-2 inline-flex items-center gap-1">
                {s.sourceBoxId ? <BoxLink id={s.sourceBoxId} onOpen={onOpenBox} /> : <span className="font-mono">{s.lotNumber}</span>}
                <span className="font-mono">× {s.qty}</span>
              </span>
            ))}
          </div>
        )}
        {p === "saiKensa" && stage.full === false && (
          <p className="mt-2 text-xs font-semibold text-sky-500">{isJa ? "予備が足りず、予備箱になりました" : "Not enough spare: became a spare box"}</p>
        )}
        {canOpen && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenRecord(stage)}
            className="mt-2 inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>description</span>
            {p === "press" ? (isJa ? "生産記録を開く" : "Open press record") : (isJa ? "検査記録を開く" : "Open kensa record")}
          </button>
        )}
      </div>
    </li>
  );
}

function BoxTable({ boxes, isJa, onOpen }) {
  if (!boxes.length) return <p className="text-sm text-[var(--text-muted)]">{isJa ? "箱がありません。" : "No boxes."}</p>;
  return (
    <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
      <table className="w-full text-xs">
        <thead className="border-b border-[var(--border)] bg-[var(--surface-raised)] text-[11px] uppercase text-[var(--text-muted)]">
          <tr>
            <th className="px-3 py-2 text-left">{isJa ? "ボックスID" : "Box ID"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "状態" : "Status"}</th>
            <th className="px-3 py-2 text-right">{isJa ? "数量" : "Qty"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "検査" : "Kensa by"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "印刷" : "Printed"}</th>
          </tr>
        </thead>
        <tbody>
          {boxes.map((b) => {
            const k = (b.stages || []).filter((s) => s.process === "kensa").pop();
            return (
              <tr key={b.boxId} onClick={() => onOpen(b.boxId)} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-hover)]">
                <td className="px-3 py-2 font-mono font-semibold">{b.boxId}{b.partial ? <span className="ml-1 text-[var(--text-muted)]">({isJa ? "部分" : "partial"})</span> : null}</td>
                <td className="px-3 py-2"><StatusBadge status={b.kensaStatus} isJa={isJa} /></td>
                <td className="px-3 py-2 text-right font-mono">{fmtNum(b.qtyLabel)}</td>
                <td className="px-3 py-2">{k ? (k.workers || []).join(", ") : "—"}</td>
                <td className="px-3 py-2 font-mono">{fmtTime(b.printedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VoidLogTable({ rows, isJa, onOpen }) {
  if (!rows.length) return <p className="text-sm text-[var(--text-muted)]">{isJa ? "この期間に無効ラベルの記録はありません。" : "No void records in this period."}</p>;
  return (
    <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
      <table className="w-full text-xs">
        <thead className="border-b border-[var(--border)] bg-[var(--surface-raised)] text-[11px] uppercase text-[var(--text-muted)]">
          <tr>
            <th className="px-3 py-2 text-left">{isJa ? "日時" : "When"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "操作" : "Action"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "ボックスID" : "Box ID"}</th>
            <th className="px-3 py-2 text-right">{isJa ? "数量" : "Qty"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "担当" : "By"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "承認リーダー" : "Leader"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "理由" : "Reason"}</th>
            <th className="px-3 py-2 text-left">{isJa ? "端末" : "Device"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const a = VOID_ACTIONS[r.action] || { ja: r.action, en: r.action, cls: "" };
            const refused = r.action === "refused" ? REFUSE_TEXT[r.error] : null;
            return (
              <tr key={r._id || `${r.at}-${r.boxId}`} className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-hover)]">
                <td className="px-3 py-2 font-mono whitespace-nowrap">{fmtTime(r.at)}</td>
                <td className={`px-3 py-2 font-semibold ${a.cls}`}>
                  {isJa ? a.ja : a.en}
                  {r.action === "refused" && (
                    <span className="block font-normal text-[var(--text-muted)]">
                      {refused ? (isJa ? refused.ja : refused.en) : r.error}{r.leaderCode ? ` · ${r.leaderCode}` : ""}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {r.boxId ? <BoxLink id={r.boxId} onOpen={onOpen} /> : "—"}
                  {r["背番号"] && <span className="block text-[var(--text-muted)]">{r["背番号"]}</span>}
                </td>
                <td className="px-3 py-2 text-right font-mono">{fmtNum(r.qtyLabel)}</td>
                <td className="px-3 py-2">{r.by || "—"}</td>
                <td className="px-3 py-2">{r.leader ? (r.leader.name || r.leader.username) : "—"}</td>
                <td className="px-3 py-2">{r.reason ? voidReason(r.reason, r.note, isJa) : "—"}</td>
                <td className="px-3 py-2 font-mono">{r.device || "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// initialBoxId: open straight on this box (box ID links in the record details).
// fallbackLots: material lot numbers of the record the box came from, shown when the box itself saved none
// (inline kensa on a machine group saved boxes with lots: [] until the tablet fix).
export default function OzeBoxLookupModal({ open, onClose, factory = "小瀬", initialBoxId = "", fallbackLots = [], zIndex = "z-50", recordZIndex = "z-[70]" }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const [mode, setMode] = useState("box"); // box | sebanggo | pending
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [box, setBox] = useState(null);
  const [list, setList] = useState(null); // { title, boxes }
  const [history, setHistory] = useState([]); // earlier views, for Back
  const [record, setRecord] = useState(null); // { rec, processName }
  const [recBusy, setRecBusy] = useState(false);
  const [voidLog, setVoidLog] = useState(null); // rows of the void trace
  const [voidDays, setVoidDays] = useState(7);
  const [voidAction, setVoidAction] = useState("");

  useEffect(() => {
    if (open && initialBoxId) { setMode("box"); setInput(initialBoxId); setHistory([]); setList(null); openBox(initialBoxId); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialBoxId]);

  function remember() {
    if (box || list) setHistory((h) => [...h.slice(-19), { box, list }]);
  }
  function goBack() {
    if (!history.length) { setBox(null); setList(null); setError(""); return; }   // opened from the void log: back to it
    setHistory((h) => {
      const prev = h[h.length - 1];
      if (prev) { setBox(prev.box); setList(prev.list); setError(""); }
      return h.slice(0, -1);
    });
  }

  async function openBox(id) {
    const boxId = parseOzeBoxId(id);
    if (!boxId) return;
    setLoading(true); setError("");
    try {
      const b = await fetchOzeBox(boxId);
      if (!b) { setError(isJa ? `ボックスID「${boxId}」は見つかりませんでした。` : `Box ID "${boxId}" was not found.`); return; }
      remember();
      setBox(b); setList(null);
    } catch (err) {
      setError(err.message || (isJa ? "検索に失敗しました。" : "Lookup failed."));
    } finally {
      setLoading(false);
    }
  }
  async function openList(loader, title) {
    setLoading(true); setError("");
    try {
      const boxes = await loader();
      remember();
      setList({ title, boxes: Array.isArray(boxes) ? boxes : [] }); setBox(null);
    } catch (err) {
      setError(err.message || (isJa ? "検索に失敗しました。" : "Lookup failed."));
    } finally {
      setLoading(false);
    }
  }
  function handleSearch(e) {
    e?.preventDefault();
    const v = input.trim();
    if (mode === "pending") return openList(() => fetchOzePendingSai(factory), isJa ? "再検査待ちの箱" : "Boxes waiting for sai");
    if (!v) return;
    // a box ID / label QR typed in 背番号 mode (or the other way round) still goes to the right place
    if (mode === "box" || looksLikeBoxId(parseOzeBoxId(v))) return openBox(v);
    return openList(() => fetchOzeBoxesBySebanggo(v), `${isJa ? "背番号" : "背番号"} ${v}`);
  }
  async function openRecord(stage) {
    setRecBusy(true); setError("");
    try {
      if (stage.process === "press") {
        const rec = await fetchPressRecordByRun(stage.runId);
        if (!rec) setError(isJa ? "生産記録はまだ提出されていません。" : "The press record is not submitted yet.");
        else setRecord({ rec, processName: "Press" });
      } else {
        const rec = await fetchKensaRecordById(stage.kensaRecordId);
        if (!rec) setError(isJa ? "検査記録が見つかりません。" : "Kensa record not found.");
        else setRecord({ rec, processName: "Kensa" });
      }
    } catch (err) {
      setError(err.message || "Failed");
    } finally {
      setRecBusy(false);
    }
  }
  async function loadVoidLog(days = voidDays, action = voidAction) {
    setLoading(true); setError("");
    try {
      const rows = await fetchOzeVoidLog({ factory, action, from: days ? daysAgoIso(days) : "" });
      setVoidLog(Array.isArray(rows) ? rows : []); setBox(null); setList(null); setHistory([]);
    } catch (err) {
      setError(err.message || (isJa ? "読み込みに失敗しました。" : "Load failed."));
    } finally {
      setLoading(false);
    }
  }
  function close() {
    setVoidLog(null);
    setBox(null); setList(null); setHistory([]); setError(""); setInput(""); setRecord(null);
    onClose?.();
  }

  const modes = [
    { key: "box", label: isJa ? "ボックスID / QR" : "Box ID / QR" },
    { key: "sebanggo", label: isJa ? "背番号" : "背番号" },
    { key: "pending", label: isJa ? "再検査待ち" : "Waiting for sai" },
    { key: "voided", label: isJa ? "無効ラベル" : "Voided labels" },
  ];
  const stages = Array.isArray(box?.stages) ? box.stages : [];
  const used = Array.isArray(box?.usedAsSpare) ? box.usedAsSpare : [];
  const lots = Array.isArray(box?.lots) ? box.lots : [];
  const shownFallback = box && !box.legacyStock && !lots.some((l) => l && l.source !== "spare")
    ? Array.from(new Set((Array.isArray(fallbackLots) ? fallbackLots : []).map((x) => String(x || "").trim()).filter(Boolean)))
    : [];

  return (
    <ModalShell
      open={open}
      onClose={close}
      eyebrow={factory}
      title={isJa ? "ボックス検索" : "Box lookup"}
      subtitle={isJa ? "箱のQRをスキャンするか、ボックスIDを入力" : "Scan the box QR or type a box ID"}
      maxWidth="max-w-4xl"
      align="start"
      zIndex={zIndex}
    >
      <div className="space-y-4" data-testid="oze-box-lookup">
        <div className="flex flex-wrap gap-1.5">
          {modes.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => { setMode(m.key); setError(""); if (m.key !== "voided") setVoidLog(null); if (m.key === "voided") loadVoidLog(); if (m.key === "pending") openList(() => fetchOzePendingSai(factory), isJa ? "再検査待ちの箱" : "Boxes waiting for sai"); }}
              className={`rounded-[6px] border px-3 py-1.5 text-xs font-semibold ${mode === m.key ? "border-[var(--freya-blue)] bg-[var(--freya-blue)] text-white" : "border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode === "voided" && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={voidDays}
              onChange={(e) => { const d = Number(e.target.value); setVoidDays(d); loadVoidLog(d, voidAction); }}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
            >
              {[[1, isJa ? "今日から24時間" : "Last 24 h"], [7, isJa ? "7日間" : "7 days"], [30, isJa ? "30日間" : "30 days"], [0, isJa ? "すべて (最新500件)" : "All (latest 500)"]].map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <select
              value={voidAction}
              onChange={(e) => { setVoidAction(e.target.value); loadVoidLog(voidDays, e.target.value); }}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="">{isJa ? "すべての操作" : "All actions"}</option>
              {Object.entries(VOID_ACTIONS).map(([k, a]) => <option key={k} value={k}>{isJa ? a.ja : a.en}</option>)}
            </select>
            <button type="button" onClick={() => loadVoidLog()} disabled={loading} className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50">
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>refresh</span>
              {isJa ? "更新" : "Refresh"}
            </button>
          </div>
        )}
        {mode === "voided" && voidLog && !box && (
          <VoidLogTable rows={voidLog} isJa={isJa} onOpen={openBox} />
        )}
        {mode !== "pending" && mode !== "voided" && (
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={mode === "box" ? (isJa ? "例: 1GD-20261203-B001 または 品番,数量,ボックスID" : "e.g. 1GD-20261203-B001 or the label QR text") : (isJa ? "例: 1GD" : "e.g. 1GD")}
              className="min-w-0 flex-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] outline-none focus:border-[var(--freya-blue)]"
            />
            <button type="submit" disabled={loading} className="rounded-[6px] bg-[var(--freya-blue)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {loading ? "…" : isJa ? "検索" : "Search"}
            </button>
          </form>
        )}
        {(history.length > 0 || (mode === "voided" && box)) && (
          <button type="button" onClick={goBack} className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--freya-blue)] hover:underline">
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>arrow_back</span>
            {isJa ? "戻る" : "Back"}
          </button>
        )}
        {error && <p className="rounded-[6px] border border-[var(--semantic-error)]/40 px-3 py-2 text-sm text-[var(--semantic-error)]">{error}</p>}

        {list && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[var(--text-primary)]">{list.title} <span className="text-[var(--text-muted)]">({list.boxes.length})</span></p>
            <BoxTable boxes={list.boxes} isJa={isJa} onOpen={openBox} />
          </div>
        )}

        {box && (
          <div className="space-y-4">
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-bold text-[var(--text-primary)] break-all">{box.boxId}</span>
                <StatusBadge status={box.kensaStatus} isJa={isJa} />
                {box.partial && <span className="rounded-[4px] border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">{isJa ? "部分箱" : "Partial"}</span>}
                {box.legacyStock && <span className="rounded-[4px] border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">{isJa ? "旧在庫" : "Old stock"}</span>}
              </div>
              {box.voided && (
                <div className="mt-3 rounded-[8px] border border-[var(--semantic-error)]/40 px-3 py-2 text-xs text-[var(--semantic-error)]">
                  <p className="font-semibold">{isJa ? "このラベルは無効です（使用禁止）" : "This label is voided (must not be used)"}</p>
                  <p className="mt-0.5 text-[var(--text-secondary)]">
                    {fmtTime(box.voidedAt)} · {isJa ? "担当" : "by"} {box.voidedBy || "—"} · {isJa ? "承認リーダー" : "leader"} {box.voidLeaderName || box.voidLeader || "—"} · {voidReason(box.voidReason, box.voidNote, isJa)}
                  </p>
                </div>
              )}
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                <Field label="背番号">{box["背番号"]}</Field>
                <Field label={isJa ? "品番" : "Part no."}>{box["品番"]}</Field>
                <Field label={isJa ? "ラベルの数量" : "Label qty"}>{fmtNum(box.qtyLabel)}{box.qtyFull ? ` / ${fmtNum(box.qtyFull)}` : ""}</Field>
                <Field label={isJa ? "ラベル版" : "Label version"}>{box.labelVersion ? `v${box.labelVersion} (${box.layout || "press"})` : "—"}</Field>
                <Field label={isJa ? "製造日" : "Production date"}>{box.productionLot}</Field>
                <Field label={isJa ? "最初の印刷" : "First printed"}>{fmtTime(box.printedAt)}</Field>
                <Field label={isJa ? "工場" : "Factory"}>{box.factory}</Field>
                <Field label="Run ID">
                  {box.runId ? (
                    <button type="button" className="text-[var(--freya-blue)] hover:underline" onClick={() => openList(() => fetchOzeBoxesByRun(box.runId), `${isJa ? "同じランの箱" : "Boxes of the same run"}`)}>
                      {box.runId}
                    </button>
                  ) : "—"}
                </Field>
              </dl>
              {lots.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    {isJa ? "ロット" : "Lots"}
                    {lots.some((l) => l && l.approx) && (
                      <span className="ml-1.5" title={isJa ? "複数のロット・設備の部品が混ざるため、切断機のカウントから推定した数です。" : "Pieces from several lots / machines mix on the table: estimated from the cutter counts."}>
                        · {isJa ? "≈ = 切断カウントからの推定" : "≈ = estimated from the cutter counts"}
                      </span>
                    )}
                    {box.lotsRebuilt && (
                      <span className="ml-1.5" title={isJa ? "印刷時にロットが保存されなかった箱（4台グループ）。切断機の記録から、印刷時刻までにスキャンされたロットで復元。" : "Lots were not saved at print (4-machine group). Rebuilt from the cutter records: lots scanned before this box was printed."}>
                        · {isJa ? `切断記録から復元 (${fmtTime(box.lotsRebuilt.at)})` : `rebuilt from cutter records (${fmtTime(box.lotsRebuilt.at)})`}
                      </span>
                    )}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {lots.map((l, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-secondary)]">
                        {l.source === "spare" ? (isJa ? "予備 " : "spare ") : ""}{l.prodDate ? `${l.prodDate} · ` : ""}{l.lotNumber || "—"}{l.machine ? ` · ${l.machine}` : ""}{(l.pieces ?? l.qty) ? ` · ${l.approx ? "≈" : ""}${fmtNum(l.pieces ?? l.qty)} ${isJa ? "個" : "pcs"}` : ""}
                        {l.sourceBoxId && <>{" ← "}<BoxLink id={l.sourceBoxId} onOpen={openBox} /></>}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {shownFallback.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">{isJa ? "材料ロット（この記録のロット）" : "Material lots (from this record)"}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {shownFallback.map((n) => (
                      <span key={n} className="inline-flex items-center rounded-[4px] border border-[var(--border)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-secondary)]">{n}</span>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {isJa
                      ? "この箱にはロットが保存されていません。検査記録の材料ロットを表示しています（この箱に入っているのはこの中のどれか）。"
                      : "This box saved no lots of its own. These are the record's material lots: the box's pieces came from one or more of them."}
                  </p>
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{isJa ? "工程の流れ" : "Process chain"}</p>
              {stages.length ? (
                <ol className="space-y-3 border-l border-[var(--border)] ml-3 pl-0">
                  {stages.map((s, i) => (
                    <StageCard key={s.stageUid || i} stage={s} isJa={isJa} onOpenBox={openBox} onOpenRecord={openRecord} busy={recBusy} />
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-[var(--text-muted)]">{isJa ? "この箱は工程の記録が始まる前に印刷されました。" : "This box was printed before process tracking started."}</p>
              )}
            </div>

            {used.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{isJa ? "この箱から予備として使用" : "Used as spare for"}</p>
                <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                  {used.map((u, i) => (
                    <li key={i}><BoxLink id={u.intoBoxId} onOpen={openBox} /> · {fmtNum(u.pieces)} {isJa ? "個" : "pcs"} · {fmtTime(u.at)}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
      {record && (
        <RecordDetailModal record={record.rec} processName={record.processName} onClose={() => setRecord(null)} zIndex={recordZIndex} />
      )}
    </ModalShell>
  );
}
