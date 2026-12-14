// Master DB > miniPC: the scripts the factory miniPCs run (小瀬, 倉知: NC listener + label print server).
// Upload a new version of a script, tick the 設備 that should run it and press 配布. Each miniPC's updater
// (ioT/minipc_update/minipc_updater.py) asks the Kurachi server every minute, installs the chosen version when
// the machine is idle (listener: cutter not cutting; print server: no label printing), checks that it starts,
// puts the old file back if not, and reports. Every uploaded version is kept (history: what ran where, when).
// Server: /api/minipc/* in Kurachi server.js. Only admins upload / deploy; everyone else can look.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import { BASE_URL } from "../services/api";
import { getAuthUser } from "../utils/masterDB";
import ModalShell from "./ModalShell";

const FACTORIES = [
  { key: "小瀬", ready: true },
  { key: "SCNA", ready: false },
  { key: "倉知", ready: true },
];
const REFRESH_MS = 30000;

const primaryBtn =
  "inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--freya-blue)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--freya-blue-hover)] active:scale-[0.98] transition-all shadow-xs disabled:cursor-not-allowed disabled:opacity-50";
const secondaryBtn =
  "inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-all shadow-2xs disabled:cursor-not-allowed disabled:opacity-50";
const inputCls =
  "w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition focus:border-[var(--freya-blue)] focus:ring-1 focus:ring-[var(--freya-blue)]";
const card = "freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm";

async function api(path, options) {
  const res = await fetch(BASE_URL + path, { cache: "no-store", ...options });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && data.error) || `API ${res.status}`);
  return data;
}
const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onloadend = () => resolve(String(reader.result || "").split(",")[1] || "");
    reader.readAsDataURL(file);
  });
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function ago(iso, isJa) {
  if (!iso) return "";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 90) return isJa ? `${s}秒前` : `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 90) return isJa ? `${m}分前` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return isJa ? `${h}時間前` : `${h} h ago`;
  return fmtDate(iso);
}

function Icon({ name, size = 16, className = "" }) {
  return <span className={`material-symbols-outlined ${className}`} style={{ fontSize: size }}>{name}</span>;
}

const TONES = {
  green: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30",
  amber: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30",
  blue: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30",
  red: "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30",
  grey: "bg-[var(--surface-subtle)] text-[var(--text-muted)] border-[var(--border)]",
};
function Badge({ tone = "grey", children, title }) {
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  );
}

// The updater's reasons are English; the common ones in Japanese
const REASON_JA = [
  [/did not answer within 2\.5 minutes/, "更新後2.5分以内に起動しませんでした"],
  [/does not compile/, "ファイルにエラーがあり実行できません"],
  [/sha256 does not match/, "ダウンロードしたファイルが壊れています"],
  [/line not found/, "必要な設定行（MACHINE_NAME など）がありません"],
  [/did not stop/, "古いスクリプトが停止しませんでした"],
];
function reasonText(reason, isJa) {
  if (!reason || !isJa) return reason;
  const hit = REASON_JA.find(([re]) => re.test(reason));
  return hit ? `${hit[1]}（${reason}）` : reason;
}

// What the row says for one script: { tone, label, detail }
function machineState(m, key, latest, isJa) {
  const s = m.scripts[key] || {};
  const want = s.desired;
  const run = s.running;
  if (!m.updater) return { tone: "grey", label: isJa ? "アップデーター未導入" : "No updater", detail: isJa ? "USBインストーラーでの導入が必要です" : "Needs the USB installer once" };
  if (!m.updater.online) return { tone: "grey", label: isJa ? "オフライン" : "Offline", detail: `${isJa ? "最終通信" : "Last seen"} ${ago(m.updater.lastSeen, isJa)}` };
  if (!want) {
    if (run && run.version && latest && run.version === latest.version) return { tone: "green", label: isJa ? "最新" : "Latest" };
    return { tone: "grey", label: isJa ? "未指定" : "Not assigned", detail: isJa ? "配布するとこのバージョンに更新されます" : "Deploy to choose its version" };
  }
  if (run && run.sha256 && run.sha256 === want.sha256) {
    return latest && want.version === latest.version
      ? { tone: "green", label: isJa ? "最新" : "Latest" }
      : { tone: "green", label: isJa ? "指定どおり" : "As assigned", detail: isJa ? `最新は v${latest?.version}` : `Newest is v${latest?.version}` };
  }
  const lr = run && run.lastResult;
  if (lr && lr.version === want.version && lr.result === "rolled_back") return { tone: "red", label: isJa ? "元に戻した" : "Rolled back", detail: reasonText(lr.reason, isJa) };
  if (lr && lr.version === want.version && lr.result === "failed") return { tone: "red", label: isJa ? "失敗" : "Failed", detail: reasonText(lr.reason, isJa) };
  if (run && run.waiting) {
    const w = /cutter busy/.test(run.waiting) ? (isJa ? "加工中" : "cutting") : /print/.test(run.waiting) ? (isJa ? "印刷中" : "printing") : run.waiting;
    return { tone: "amber", label: isJa ? `更新待ち（${w}）` : `Waiting (${w})`, detail: run.waiting };
  }
  return { tone: "blue", label: isJa ? "更新予定" : "Pending", detail: isJa ? "1分以内に更新します（機械が空いていれば）" : "Within a minute, when the machine is idle" };
}

const EVENT_LABEL = {
  uploaded: ["アップロード", "Uploaded", "blue"],
  assigned: ["配布指示", "Deployed", "blue"],
  updated: ["更新完了", "Updated", "green"],
  rolled_back: ["元に戻した", "Rolled back", "red"],
  failed: ["失敗", "Failed", "red"],
};

export default function MiniPCWorkspace({ onFlash }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const authUser = getAuthUser();
  const canEdit = authUser?.role === "admin";
  const by = authUser?.username || authUser?.name || "unknown";

  const [factory, setFactory] = useState("小瀬");
  const [data, setData] = useState(null);
  const [log, setLog] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [scriptKey, setScriptKey] = useState("listener");
  const [selected, setSelected] = useState(() => new Set());
  const [deployId, setDeployId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const [note, setNote] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true);
    try {
      const f = encodeURIComponent(factory);
      const [ov, lg] = await Promise.all([api(`api/minipc/overview?factory=${f}`), api(`api/minipc/log?factory=${f}&limit=60`)]);
      setData(ov);
      setLog(lg || []);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [factory]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) load(true); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const scripts = data?.scripts || [];
  const script = scripts.find((s) => s.key === scriptKey) || scripts[0];
  const versions = useMemo(() => (data?.versions || []).filter((v) => v.key === script?.key), [data, script]);
  const latest = versions[0] || null;
  const machines = useMemo(() => data?.machines || [], [data]);

  // the version 配布 sends: the one chosen, else the newest
  useEffect(() => {
    if (!versions.some((v) => v._id === deployId)) setDeployId(latest ? latest._id : "");
  }, [versions, latest, deployId]);
  const deployVersion = versions.find((v) => v._id === deployId) || null;

  const counts = useMemo(() => {
    const c = {};
    machines.forEach((m) => {
      const run = m.scripts[script?.key]?.running;
      if (run && run.version) c[run.version] = (c[run.version] || 0) + 1;
    });
    return c;
  }, [machines, script]);

  const allSelected = machines.length > 0 && machines.every((m) => selected.has(m.name));
  const toggle = (name) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(machines.map((m) => m.name)));

  const pickFile = (f) => {
    if (!f) return;
    if (!/\.py$/i.test(f.name)) { onFlash?.({ type: "error", message: isJa ? ".py ファイルを選んでください" : "Choose a .py file" }); return; }
    setFile(f);
  };

  const upload = async () => {
    if (!file || !script) return;
    setBusy(true);
    try {
      const r = await post("api/minipc/scripts", {
        factory, key: script.key, filename: file.name, data: await toBase64(file), note, uploadedBy: by,
      });
      setFile(null);
      setNote("");
      if (fileRef.current) fileRef.current.value = "";
      await load(true);
      setDeployId(r._id);
      onFlash?.({
        type: "success",
        message: r.unchanged
          ? (isJa ? `同じファイルが v${r.version} として登録済みです` : `The same file is already v${r.version}`)
          : (isJa ? `v${r.version} をアップロードしました。配布する設備を選んでください` : `Uploaded v${r.version}. Now choose the machines to deploy it to`),
      });
    } catch (e) {
      onFlash?.({ type: "error", message: e.message });
    } finally {
      setBusy(false);
    }
  };

  const deploy = async () => {
    if (!deployVersion || !selected.size) return;
    setBusy(true);
    try {
      const r = await post("api/minipc/assign", { factory, key: script.key, scriptId: deployVersion._id, machines: [...selected], by });
      setConfirmOpen(false);
      setSelected(new Set());
      await load(true);
      onFlash?.({ type: "success", message: isJa ? `${r.assigned}台に v${r.version} を配布しました。機械が空いた時に更新されます` : `v${r.version} sent to ${r.assigned} machine(s). They update when idle` });
    } catch (e) {
      onFlash?.({ type: "error", message: e.message });
    } finally {
      setBusy(false);
    }
  };

  const download = async (v) => {
    try {
      const r = await api(`api/minipc/scripts/file?id=${v._id}`);
      const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "text/x-python" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      onFlash?.({ type: "error", message: e.message });
    }
  };

  const selectedList = machines.filter((m) => selected.has(m.name));
  const neverInstalled = deployVersion && !machines.some((m) => m.scripts[script.key]?.running?.sha256 === deployVersion.sha256);
  const shownVersions = showAllVersions ? versions : versions.slice(0, 5);
  const scriptLabel = (s) => (isJa ? s.labelJa : s.label);

  return (
    <div className="grid gap-5">
      {/* header: factory + script */}
      <div className={`${card} p-5`}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{isJa ? "miniPC スクリプト" : "miniPC scripts"}</h2>
            <p className="mt-1 max-w-3xl text-xs text-[var(--text-muted)]">
              {isJa
                ? "新しいスクリプトをアップロードし、設備を選んで配布します。各miniPCは1分ごとにサーバーを確認し、機械が空いている時（加工中・印刷中でない時）に更新します。起動しない場合は自動で元のファイルに戻します。"
                : "Upload a new script, choose the machines and deploy. Each miniPC checks every minute and updates when the machine is idle (not cutting / printing). If the new file does not start, it puts the old one back by itself."}
            </p>
          </div>
          <button type="button" className={secondaryBtn} onClick={() => load()} disabled={loading}>
            <Icon name="refresh" className={loading ? "animate-spin" : ""} /> {isJa ? "更新" : "Refresh"}
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {FACTORIES.map((f) => (
            <button
              key={f.key}
              type="button"
              disabled={!f.ready}
              onClick={() => { setFactory(f.key); setSelected(new Set()); }}
              title={f.ready ? "" : (isJa ? "準備中（スクリプトが異なるため）" : "Not set up yet (different scripts)")}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${factory === f.key
                ? "border-[var(--freya-blue)] bg-[var(--freya-blue)] text-white"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"} disabled:cursor-not-allowed disabled:opacity-45`}
            >
              {f.key}{!f.ready && <span className="ml-1.5 font-medium">{isJa ? "準備中" : "soon"}</span>}
            </button>
          ))}
          <span className="mx-2 h-5 w-px bg-[var(--border)]" />
          {scripts.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => { setScriptKey(s.key); setSelected(new Set()); setFile(null); }}
              className={`rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition ${script?.key === s.key
                ? "border-[var(--freya-blue)] bg-blue-50 text-[var(--freya-blue)] dark:bg-blue-500/10"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"}`}
            >
              {scriptLabel(s)}
            </button>
          ))}
        </div>
        {error && <p className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      </div>

      {script && (
        <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
          {/* left: versions + upload */}
          <div className="grid content-start gap-5">
            <div className={`${card} p-5`}>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{isJa ? "最新バージョン" : "Newest version"}</div>
              {latest ? (
                <div className="mt-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold text-[var(--text-primary)]">v{latest.version}</span>
                    <span className="truncate text-xs font-medium text-[var(--text-muted)]">{latest.filename}{latest.scriptVersion ? ` (${latest.scriptVersion})` : ""}</span>
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-muted)]">{fmtDate(latest.uploadedAt)} · {latest.uploadedBy}</div>
                  {latest.note && <p className="mt-2 whitespace-pre-wrap text-xs text-[var(--text-primary)]">{latest.note}</p>}
                  {(latest.warnings || []).map((w) => (
                    <p key={w} className="mt-2 flex gap-1.5 text-xs text-amber-700 dark:text-amber-300"><Icon name="warning" size={14} /> {w}</p>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-[var(--text-muted)]">{isJa ? "まだアップロードされていません" : "Nothing uploaded yet"}</p>
              )}
            </div>

            {canEdit && (
              <div className={`${card} p-5`}>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{isJa ? "新しいバージョンをアップロード" : "Upload a new version"}</div>
                <input ref={fileRef} type="file" accept=".py" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files?.[0]); }}
                  className={`mt-3 flex w-full flex-col items-center gap-1.5 rounded-[8px] border-2 border-dashed px-4 py-6 text-xs transition ${dragOver
                    ? "border-[var(--freya-blue)] bg-blue-50 dark:bg-blue-500/10"
                    : "border-[var(--border)] bg-[var(--surface-subtle)] hover:border-[var(--freya-blue)]/60"}`}
                >
                  <Icon name="upload_file" size={26} className="text-[var(--text-muted)]" />
                  {file ? (
                    <span className="font-semibold text-[var(--text-primary)]">{file.name} ({Math.round(file.size / 1024)} KB)</span>
                  ) : (
                    <span className="text-[var(--text-muted)]">
                      {isJa ? `${script.key === "listener" ? (factory === "倉知" ? "pclistener…-Kurachi.py" : "pclistenerNC….py") : "brotherPrinterSend.py"} をここにドロップ、またはクリックして選択` : `Drop ${script.key === "listener" ? (factory === "倉知" ? "pclistener…-Kurachi.py" : "pclistenerNC….py") : "brotherPrinterSend.py"} here, or click to choose`}
                    </span>
                  )}
                </button>
                <textarea
                  className={`${inputCls} mt-3 resize-y`}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={isJa ? "変更内容のメモ（例: 送信を高速化）" : "What changed (e.g. faster send)"}
                />
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  {isJa
                    ? "アップロードだけでは何も変わりません。次に設備を選んで「配布」を押します。各PCの設備名・カッターIPは各PCの設定から自動で入ります。"
                    : "Uploading alone changes nothing; then choose machines and press Deploy. Each PC fills in its own machine name and cutter IP."}
                </p>
                <button type="button" className={`${primaryBtn} mt-3`} disabled={!file || busy} onClick={upload}>
                  <Icon name="cloud_upload" /> {isJa ? "アップロード" : "Upload"}
                </button>
              </div>
            )}

            <div className={`${card} p-5`}>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{isJa ? "バージョン履歴" : "Version history"}</div>
              <div className="mt-2 grid gap-1">
                {shownVersions.map((v) => (
                  <div
                    key={v._id}
                    className={`flex items-start gap-2 rounded-[6px] border px-2.5 py-2 ${deployId === v._id ? "border-[var(--freya-blue)] bg-blue-50/60 dark:bg-blue-500/10" : "border-transparent hover:bg-[var(--surface-hover)]"}`}
                  >
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setDeployId(v._id)} title={isJa ? "配布するバージョンにする" : "Use this version for Deploy"}>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">v{v.version}</span>
                        <span className="truncate text-[11px] text-[var(--text-muted)]">{v.filename}{v.scriptVersion ? ` (${v.scriptVersion})` : ""}</span>
                        {counts[v.version] ? <Badge tone="green">{isJa ? `${counts[v.version]}台で稼働` : `on ${counts[v.version]}`}</Badge> : null}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">{fmtDate(v.uploadedAt)} · {v.uploadedBy}</div>
                      {v.note && <div className="truncate text-[11px] text-[var(--text-primary)]" title={v.note}>{v.note}</div>}
                    </button>
                    <button type="button" className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--freya-blue)]" title={isJa ? "ダウンロード" : "Download"} onClick={() => download(v)}>
                      <Icon name="download" />
                    </button>
                  </div>
                ))}
                {!versions.length && <p className="text-xs text-[var(--text-muted)]">{isJa ? "なし" : "None"}</p>}
                {versions.length > 5 && (
                  <button type="button" className="mt-1 text-left text-xs font-semibold text-[var(--freya-blue)]" onClick={() => setShowAllVersions((x) => !x)}>
                    {showAllVersions ? (isJa ? "閉じる" : "Show less") : (isJa ? `すべて表示（${versions.length}）` : `Show all (${versions.length})`)}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* right: machines */}
          <div className={`${card} min-w-0 p-5`}>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">{isJa ? `設備（${factory}）` : `Machines (${factory})`}</div>
                <div className="text-xs text-[var(--text-muted)]">
                  {isJa ? `${machines.filter((m) => m.updater?.online).length} / ${machines.length} 台がオンライン` : `${machines.filter((m) => m.updater?.online).length} of ${machines.length} online`}
                </div>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <select className={`${inputCls} w-auto max-w-[240px]`} value={deployId} onChange={(e) => setDeployId(e.target.value)} disabled={!versions.length}>
                    {versions.map((v) => <option key={v._id} value={v._id}>v{v.version} {v.filename}</option>)}
                  </select>
                  <button type="button" className={`${primaryBtn} whitespace-nowrap`} disabled={!selected.size || !deployVersion || busy} onClick={() => setConfirmOpen(true)}>
                    <Icon name="send" /> {isJa ? `配布（${selected.size}台）` : `Deploy (${selected.size})`}
                  </button>
                </div>
              )}
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <th className="w-8 py-2 pr-2">
                      {canEdit && <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label={isJa ? "すべて選択" : "Select all"} />}
                    </th>
                    <th className="py-2 pr-3">{isJa ? "設備" : "Machine"}</th>
                    <th className="py-2 pr-3">miniPC</th>
                    <th className="py-2 pr-3">{isJa ? "稼働中" : "Running"}</th>
                    <th className="py-2 pr-3">{isJa ? "指定" : "Assigned"}</th>
                    <th className="py-2 pr-3">{isJa ? "状態" : "State"}</th>
                  </tr>
                </thead>
                <tbody>
                  {machines.map((m) => {
                    const s = m.scripts[script.key] || {};
                    const st = machineState(m, script.key, latest, isJa);
                    const run = s.running;
                    return (
                      <tr
                        key={m.name}
                        className={`border-b border-[var(--border)] last:border-0 ${selected.has(m.name) ? "bg-blue-50/60 dark:bg-blue-500/10" : ""} ${canEdit ? "cursor-pointer hover:bg-[var(--surface-hover)]" : ""}`}
                        onClick={canEdit ? () => toggle(m.name) : undefined}
                      >
                        <td className="py-2.5 pr-2">
                          {canEdit && <input type="checkbox" checked={selected.has(m.name)} onChange={() => toggle(m.name)} onClick={(e) => e.stopPropagation()} />}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-[var(--text-primary)]">
                          {m.name}
                          {!m.inSetsubi && <span className="ml-1.5 text-[10px] font-medium text-amber-600" title={isJa ? "設備DBにない名前で通信しています" : "Reports a name that is not in the equipment DB"}>{isJa ? "設備DB外" : "not in DB"}</span>}
                        </td>
                        <td className="py-2.5 pr-3">
                          {m.updater ? (
                            <div className="flex items-center gap-2">
                              <span className={`h-2 w-2 shrink-0 rounded-full ${m.updater.online ? "bg-emerald-500" : "bg-[var(--text-muted)]"}`} />
                              <div className="min-w-0">
                                <div className="truncate text-[var(--text-primary)]">{m.updater.pc} · {(m.updater.ips || []).join(", ")}</div>
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {ago(m.updater.lastSeen, isJa)}{m.updater.listenerState ? ` · ${m.updater.listenerState}` : ""}
                                </div>
                              </div>
                            </div>
                          ) : <span className="text-[var(--text-muted)]">—</span>}
                        </td>
                        <td className="py-2.5 pr-3">
                          {run ? (
                            <div title={run.file}>
                              <span className="font-semibold text-[var(--text-primary)]">{run.version ? `v${run.version}` : (isJa ? "不明" : "unknown")}</span>
                              {!run.version && <div className="text-[11px] text-[var(--text-muted)]">{run.sha256 === null && run.fileSha256 ? (isJa ? "アップロード外のファイル" : "not an uploaded file") : ""}</div>}
                              {!run.running && <div className="text-[11px] text-red-600">{isJa ? "停止中" : "not running"}</div>}
                            </div>
                          ) : <span className="text-[var(--text-muted)]">—</span>}
                        </td>
                        <td className="py-2.5 pr-3">
                          {s.desired ? (
                            <div title={`${fmtDate(s.desired.assignedAt)} · ${s.desired.assignedBy}`}>
                              <span className="font-semibold text-[var(--text-primary)]">v{s.desired.version}</span>
                            </div>
                          ) : <span className="text-[var(--text-muted)]">—</span>}
                        </td>
                        <td className="py-2.5 pr-3"><Badge tone={st.tone} title={st.detail}>{st.label}</Badge>
                          {st.detail && st.tone === "red" && <div className="mt-1 max-w-[260px] truncate text-[11px] text-red-600" title={st.detail}>{st.detail}</div>}
                        </td>
                      </tr>
                    );
                  })}
                  {!machines.length && !loading && (
                    <tr><td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">{isJa ? "設備がありません" : "No machines"}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* update log */}
      <div className={`${card} p-5`}>
        <div className="text-sm font-semibold text-[var(--text-primary)]">{isJa ? "更新履歴" : "Update log"}</div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <th className="py-2 pr-3">{isJa ? "日時" : "Time"}</th>
                <th className="py-2 pr-3">{isJa ? "内容" : "Event"}</th>
                <th className="py-2 pr-3">{isJa ? "スクリプト" : "Script"}</th>
                <th className="py-2 pr-3">{isJa ? "設備" : "Machine"}</th>
                <th className="py-2 pr-3">{isJa ? "バージョン" : "Version"}</th>
                <th className="py-2 pr-3">{isJa ? "詳細" : "Details"}</th>
              </tr>
            </thead>
            <tbody>
              {log.map((e) => {
                const [ja, en, tone] = EVENT_LABEL[e.type] || [e.type, e.type, "grey"];
                const def = scripts.find((s) => s.key === e.key);
                return (
                  <tr key={e._id} className="border-b border-[var(--border)] last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3 text-[var(--text-muted)]">{fmtDate(e.at)}</td>
                    <td className="py-2 pr-3"><Badge tone={tone}>{isJa ? ja : en}</Badge></td>
                    <td className="py-2 pr-3 text-[var(--text-primary)]">{def ? scriptLabel(def) : e.key}</td>
                    <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">{e.machine || "—"}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-[var(--text-primary)]">
                      {e.fromVersion ? `v${e.fromVersion} → ` : ""}{e.version ? `v${e.version}` : "—"}
                    </td>
                    <td className="max-w-[360px] truncate py-2 pr-3 text-[var(--text-muted)]" title={e.reason || e.note || ""}>
                      {[e.by, e.note, reasonText(e.reason, isJa), e.seconds ? `${e.seconds} s` : ""].filter(Boolean).join(" · ")}
                    </td>
                  </tr>
                );
              })}
              {!log.length && <tr><td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">{isJa ? "まだ履歴がありません" : "No events yet"}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <ModalShell
        open={confirmOpen}
        onClose={() => !busy && setConfirmOpen(false)}
        title={isJa ? "配布の確認" : "Confirm deploy"}
        subtitle={script && deployVersion ? `${scriptLabel(script)} v${deployVersion.version} · ${deployVersion.filename}` : ""}
        maxWidth="max-w-xl"
        footer={(
          <div className="flex items-center justify-end gap-3">
            <button type="button" className={secondaryBtn} onClick={() => setConfirmOpen(false)} disabled={busy}>{isJa ? "キャンセル" : "Cancel"}</button>
            <button type="button" className={primaryBtn} onClick={deploy} disabled={busy}>
              <Icon name="send" /> {isJa ? `${selected.size}台に配布` : `Deploy to ${selected.size}`}
            </button>
          </div>
        )}
      >
        <div className="grid gap-3 px-6 py-5 text-xs">
          {neverInstalled && selected.size > 1 && (
            <div className="flex gap-2 rounded-[6px] border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <Icon name="warning" size={16} />
              <span>{isJa
                ? "このバージョンはまだどの設備でも動いていません。まず1台で試し、問題がないことを確認してから残りに配布することをおすすめします。"
                : "This version has not run on any machine yet. Try it on one machine first, then deploy to the rest."}</span>
            </div>
          )}
          {(deployVersion?.warnings || []).map((w) => (
            <div key={w} className="flex gap-2 text-amber-700 dark:text-amber-300"><Icon name="warning" size={14} /> {w}</div>
          ))}
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] font-semibold text-[var(--text-muted)]">
                <th className="py-1.5 pr-3">{isJa ? "設備" : "Machine"}</th>
                <th className="py-1.5 pr-3">{isJa ? "現在" : "Now"}</th>
                <th className="py-1.5 pr-3">{isJa ? "配布後" : "After"}</th>
                <th className="py-1.5">{isJa ? "備考" : "Note"}</th>
              </tr>
            </thead>
            <tbody>
              {selectedList.map((m) => {
                const run = m.scripts[script.key]?.running;
                return (
                  <tr key={m.name} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-1.5 pr-3 font-semibold text-[var(--text-primary)]">{m.name}</td>
                    <td className="py-1.5 pr-3">{run?.version ? `v${run.version}` : (run ? (isJa ? "不明" : "unknown") : "—")}</td>
                    <td className="py-1.5 pr-3 font-semibold">v{deployVersion?.version}</td>
                    <td className="py-1.5 text-[var(--text-muted)]">
                      {!m.updater ? (isJa ? "アップデーター導入後に更新" : "Updates once the updater is installed")
                        : !m.updater.online ? (isJa ? "オンラインになったら更新" : "Updates when back online")
                          : (script.key === "listener" ? (isJa ? "加工していない時に更新" : "Updates when not cutting") : (isJa ? "印刷していない時に更新" : "Updates when not printing"))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-[var(--text-muted)]">
            {isJa
              ? "更新後2.5分以内に起動しない場合、そのPCは自動で元のファイルに戻し、「元に戻した」と表示します。"
              : "If the new file does not answer within 2.5 minutes, that PC puts the old file back and shows Rolled back."}
          </p>
        </div>
      </ModalShell>
    </div>
  );
}
