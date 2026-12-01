// All Brother P-touch .lbx label templates on the server (labelTemplatesDB), for the 小瀬 / OZE print button.
// Upload many at once, see which masterDB items use each file, and which of the tablet's default
// templates (sample6.lbx, SRS3.lbx, NC21.lbx, 311BPlr3.lbx) are still missing. Same name = replace.
import { useCallback, useEffect, useRef, useState } from "react";
import ModalShell from "./ModalShell";
import { useLanguage } from "../contexts/LanguageContext";
import { readStoredAuthUser } from "../utils/auth";
import { BASE_URL, query } from "../services/api";
import { createPortal } from "react-dom";
import LbxPreview from "./LbxPreview";

// The tablet's built-in rule when an item has no template (DCP interactive backend.js printLabel)
const DEFAULTS = [
  { name: "sample6.lbx", ja: "標準 (全品番)", en: "Default (all items)" },
  { name: "SRS3.lbx", ja: "SRS 有り", en: "SRS = 有り" },
  { name: "NC21.lbx", ja: "背番号 NC2", en: "背番号 NC2" },
  { name: "311BPlr3.lbx", ja: "背番号 RA01 / RA02", en: "背番号 RA01 / RA02" },
];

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

async function api(path, options) {
  const res = await fetch(BASE_URL + path, options);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && data.error) || `API ${res.status}`);
  return data;
}

const btn =
  "inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--freya-blue)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--freya-blue-hover)] disabled:opacity-50 disabled:cursor-not-allowed";

export default function LabelTemplateLibraryModal({ open, onClose }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const t = (ja, en) => (isJa ? ja : en);
  const [bigName, setBigName] = useState(""); // template shown large
  const [editing, setEditing] = useState(false); // delete buttons only while editing (no accidental deletion)
  const [sort, setSort] = useState({ key: "name", dir: 1 });
  const [templates, setTemplates] = useState([]);
  const [usage, setUsage] = useState({}); // name -> [{ 品番, 背番号 }]
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]); // [{ name, ok, text }]
  const [openUsage, setOpenUsage] = useState("");
  const fileRef = useRef(null);
  const user = readStoredAuthUser();

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [list, items] = await Promise.all([
        api("api/label-templates"),
        query("Sasaki_Coating_MasterDB", "masterDB", { labelTemplate: { $exists: true, $nin: ["", null] } },
          { projection: { 品番: 1, 背番号: 1, labelTemplate: 1 }, limit: 5000 }).catch(() => []),
      ]);
      setTemplates(Array.isArray(list) ? list : []);
      const map = {};
      (Array.isArray(items) ? items : []).forEach((r) => { (map[r.labelTemplate] ||= []).push(r); });
      setUsage(map);
    } catch (e) {
      setError(t("テンプレート一覧を読み込めません: ", "Could not load templates: ") + e.message);
    } finally {
      setLoading(false);
    }
  }, [isJa]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (open) { setResults([]); load(); } }, [open, load]);

  async function uploadAll(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const lbx = files.filter((f) => /\.lbx$/i.test(f.name));
    const out = files.filter((f) => !/\.lbx$/i.test(f.name)).map((f) => ({ name: f.name, ok: false, text: t(".lbx ではありません", "Not a .lbx file") }));
    const replacing = lbx.filter((f) => templates.some((x) => x.name === f.name)).map((f) => f.name);
    if (replacing.length && !window.confirm(t(
      `次のファイルは既にあります。置き換えると、使っている全ての品番のラベルが変わります。\n\n${replacing.join("\n")}\n\n続けますか？`,
      `These files already exist. Replacing them changes the label of every item that uses them.\n\n${replacing.join("\n")}\n\nContinue?`))) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy(true); setResults([]);
    for (const f of lbx) {
      try {
        const data = await toBase64(f);
        const r = await api("api/label-templates", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: f.name, data, uploadedBy: user?.username || "unknown" }),
        });
        out.push({ name: f.name, ok: true, text: r.unchanged ? t("同じファイル (変更なし)", "Same file (no change)") : r.replaced ? t("置き換えました", "Replaced") : t("追加しました", "Added") });
      } catch (e) {
        out.push({ name: f.name, ok: false, text: e.message });
      }
      setResults([...out]);
    }
    setResults(out);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    load();
  }

  async function remove(name) {
    const n = (usage[name] || []).length;
    if (!window.confirm(t(
      `「${name}」を削除しますか？${n ? `\n${n} 件の品番が使っています (印刷はSmooth Printになります)。` : ""}`,
      `Delete ${name}?${n ? `\n${n} item(s) use it (they will print through Smooth Print).` : ""}`))) return;
    setBusy(true);
    try {
      await api(`api/label-templates?name=${encodeURIComponent(name)}&by=${encodeURIComponent(user?.username || "unknown")}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const names = new Set(templates.map((x) => x.name));
  const missingDefaults = DEFAULTS.filter((d) => !names.has(d.name));
  const assignedMissing = Object.keys(usage).filter((n) => !names.has(n));

  const usedCount = (x) => (usage[x.name] || []).length * 2 + (DEFAULTS.some((d) => d.name === x.name) ? 1 : 0);
  const sortValue = {
    name: (x) => x.name.toLowerCase(),
    used: usedCount,
    size: (x) => x.size || 0,
    updated: (x) => x.updatedAt || "",
  };
  const sorted = [...templates].sort((a, b) => {
    const f = sortValue[sort.key];
    const va = f(a), vb = f(b);
    const c = va < vb ? -1 : va > vb ? 1 : a.name.localeCompare(b.name);
    return c * sort.dir;
  });
  const sortBy = (key) => setSort((s0) => (s0.key === key ? { key, dir: -s0.dir } : { key, dir: key === "name" ? 1 : -1 }));
  const th = (key, label, align = "left") => (
    <th className={`px-3 py-2 font-semibold text-${align}`}>
      <button
        type="button"
        onClick={() => sortBy(key)}
        className={`inline-flex items-center gap-0.5 hover:text-[var(--text-primary)] ${sort.key === key ? "text-[var(--text-primary)]" : ""}`}
      >
        {label}
        <span className="material-symbols-outlined" style={{ fontSize: 14, opacity: sort.key === key ? 1 : 0.35 }}>
          {sort.key === key && sort.dir < 0 ? "arrow_downward" : "arrow_upward"}
        </span>
      </button>
    </th>
  );

  const footer = (
    <div className="flex justify-end gap-2">
      <button type="button" className={editing ? btnPrimary : btn} onClick={() => setEditing((v) => !v)} disabled={busy}>
        <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{editing ? "check" : "edit"}</span>
        {editing ? t("編集終了", "Done") : t("編集", "Edit")}
      </button>
      <button type="button" className={btn} onClick={onClose} disabled={busy}>{t("閉じる", "Close")}</button>
    </div>
  );

  return (
    <ModalShell
      open={open}
      onClose={busy ? undefined : onClose}
      title={t("全ての .lbx ファイル", "All .lbx files")}
      subtitle={t("小瀬の印刷ボタンで使うラベルテンプレート。設備のminiPCがここから読み込みます。", "Label templates for the 小瀬 print button. The machines' miniPCs load them from here.")}
      footer={footer}
      maxWidth="max-w-3xl"
      cardClassName="max-h-[calc(100dvh-2rem)]"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => fileRef.current?.click()}>
            <span className={`material-symbols-outlined ${busy ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>{busy ? "progress_activity" : "upload"}</span>
            {busy ? t("アップロード中…", "Uploading…") : t(".lbx をアップロード (複数可)", "Upload .lbx (several at once)")}
          </button>
          <button type="button" className={btn} disabled={busy || loading} onClick={load}>
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>refresh</span>{t("更新", "Refresh")}
          </button>
          <input ref={fileRef} type="file" accept=".lbx" multiple className="hidden" onChange={(e) => uploadAll(e.target.files)} />
        </div>

        {results.length > 0 && (
          <div className="rounded-[8px] border border-[var(--border)] text-xs">
            <div className="flex flex-wrap gap-x-3 border-b border-[var(--border)] px-3 py-1.5 font-semibold">
              <span className="text-emerald-600">✓ {results.filter((r) => r.ok).length} {t("件 完了", "done")}</span>
              {results.some((r) => !r.ok) && <span className="text-[var(--semantic-error)]">✕ {results.filter((r) => !r.ok).length} {t("件 失敗", "failed")}</span>}
              {busy && <span className="text-[var(--text-muted)]">{t("アップロード中…", "Uploading…")}</span>}
            </div>
            <div className="max-h-32 space-y-0.5 overflow-y-auto px-3 py-1.5">
            {[...results].sort((a, b) => a.ok - b.ok).map((r) => (
              <div key={r.name} className={r.ok ? "text-emerald-600" : "text-[var(--semantic-error)]"}>
                {r.ok ? "✓" : "✕"} <span className="font-mono">{r.name}</span> — {r.text}
              </div>
            ))}
            </div>
          </div>
        )}

        {error && <p className="text-xs text-[var(--semantic-error)]">{error}</p>}

        {(missingDefaults.length > 0 || assignedMissing.length > 0) && !loading && !busy && (
          <div className="rounded-[8px] border border-amber-400/60 bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <div className="font-semibold mb-1">{t("サーバーにないテンプレート (miniPCで印刷できず、Smooth Printになります)", "Missing on the server (the miniPC cannot print these; the tablet uses Smooth Print)")}</div>
            {missingDefaults.map((d) => (
              <div key={d.name}><span className="font-mono font-semibold">{d.name}</span> — {t("タブレット既定", "tablet default")}: {isJa ? d.ja : d.en}</div>
            ))}
            {assignedMissing.map((n) => (
              <div key={n}><span className="font-mono font-semibold">{n}</span> — {t(`${usage[n].length} 件の品番に設定済み`, `assigned to ${usage[n].length} item(s)`)}</div>
            ))}
          </div>
        )}

        <div className="overflow-hidden rounded-[8px] border border-[var(--border)]">
          <table className="w-full text-xs">
            <thead className="bg-[var(--surface-hover)] text-[var(--text-muted)]">
              <tr>
                {th("name", t("ファイル", "File"))}
                <th className="px-3 py-2 text-left font-semibold w-[168px]">{t("プレビュー", "Preview")}</th>
                {th("used", t("使用", "Used by"))}
                {th("size", t("サイズ", "Size"), "right")}
                {th("updated", t("更新", "Updated"))}
                {editing && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody>
              {loading && templates.length === 0 && (
                <tr><td colSpan={editing ? 6 : 5} className="px-3 py-6 text-center text-[var(--text-muted)]">{t("読み込み中…", "Loading…")}</td></tr>
              )}
              {!loading && templates.length === 0 && !error && (
                <tr><td colSpan={editing ? 6 : 5} className="px-3 py-6 text-center text-[var(--text-muted)]">{t("まだテンプレートがありません", "No templates yet")}</td></tr>
              )}
              {sorted.map((x) => {
                const items = usage[x.name] || [];
                const def = DEFAULTS.find((d) => d.name === x.name);
                return (
                  <tr key={x.name} className="border-t border-[var(--border)] align-top">
                    <td className="px-3 py-2 font-mono font-semibold text-[var(--text-primary)]">{x.name}</td>
                    <td className="px-3 py-2">
                      <button type="button" title={t("拡大", "Enlarge")} className="block w-[150px] cursor-zoom-in" onClick={() => setBigName(x.name)}>
                        <LbxPreview name={x.name} sha={x.sha256} thumb />
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      {def && <div className="text-[var(--text-muted)]">{t("タブレット既定", "Tablet default")}: {isJa ? def.ja : def.en}</div>}
                      {items.length > 0 ? (
                        <button type="button" className="text-[var(--freya-blue)] hover:underline" onClick={() => setOpenUsage(openUsage === x.name ? "" : x.name)}>
                          {t(`${items.length} 件の品番`, `${items.length} item(s)`)} {openUsage === x.name ? "▴" : "▾"}
                        </button>
                      ) : !def && <span className="text-[var(--text-muted)]">—</span>}
                      {openUsage === x.name && (
                        <div className="mt-1 max-h-40 overflow-y-auto font-mono text-[11px] text-[var(--text-primary)]">
                          {items.map((r) => <div key={String(r._id?.$oid ?? r._id)}>{r.品番}{r.背番号 ? ` · ${r.背番号}` : ""}</div>)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{Math.max(1, Math.round((x.size || 0) / 1024))} KB</td>
                    <td className="px-3 py-2 text-[var(--text-muted)]">{fmtDate(x.updatedAt)}{x.uploadedBy ? ` · ${x.uploadedBy}` : ""}</td>
                    {editing && (
                      <td className="px-3 py-2 text-right">
                        <button type="button" title={t("削除", "Delete")} className="text-[var(--text-muted)] hover:text-[var(--semantic-error)] disabled:opacity-50" disabled={busy} onClick={() => remove(x.name)}>
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>delete</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
          {t("同じ名前のファイルは置き換えになります (前の版は履歴に残ります)。品番ごとのテンプレートは各品番の詳細で設定します。プレビューの下に、miniPCで印刷できるか (できない時はSmooth Print) が表示されます。",
            "A file with an existing name replaces it (the old version is kept in history). Set a template per item in each item's detail. Under each preview it says whether the miniPC can print the template (if not, the tablet uses Smooth Print).")}
        </p>
      </div>
      {bigName && createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-6" onClick={() => setBigName("")}>
          <div className="w-full max-w-[860px] max-h-full overflow-y-auto rounded-xl bg-[var(--surface)] p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-mono text-sm font-bold text-[var(--text-primary)]">{bigName}</span>
              <button type="button" className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)]" onClick={() => setBigName("")}>
                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>close</span>
              </button>
            </div>
            <LbxPreview name={bigName} sha={templates.find((x) => x.name === bigName)?.sha256} showIssues />
            <p className="mt-1 text-[10px] text-[var(--text-muted)]">{t("テンプレートの見本の値で表示 (QRは見本の模様です)", "Shown with the template's sample values (the QR is a sample pattern)")}</p>
          </div>
        </div>,
        document.body
      )}
    </ModalShell>
  );
}
