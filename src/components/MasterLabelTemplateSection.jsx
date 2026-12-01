// Label template (Brother P-touch .lbx) of one masterDB item, for the 小瀬 / OZE DCP interactive print button.
// The item's labelTemplate (file name) is what the tablet prints: the machine's miniPC (ioT/brotherPrinterSend.py)
// downloads that .lbx from the server and prints it on the Brother; Smooth Print (fallback) uses the file with the
// same name on the tablet. No template = the tablet's old rule (sample6.lbx, SRS3.lbx, NC21.lbx, 311BPlr*.lbx).
// Templates are shared by all items: uploading a file with an existing name replaces it for every item using it.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import { readStoredAuthUser } from "../utils/auth";
import { BASE_URL, updateMasterRecord } from "../services/api";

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
  "inline-flex items-center gap-1 rounded-lg border border-outline-variant/40 bg-surface px-2.5 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-variant/40 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary =
  "inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

export default function MasterLabelTemplateSection({ record }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const [templates, setTemplates] = useState([]);
  const [assigned, setAssigned] = useState(record?.labelTemplate || "");
  const [choice, setChoice] = useState(record?.labelTemplate || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }
  const fileRef = useRef(null);
  const recordId = record?._id?.$oid ?? record?._id;
  const user = readStoredAuthUser();

  const load = useCallback(async () => {
    try {
      const list = await api("api/label-templates");
      setTemplates(Array.isArray(list) ? list : []);
    } catch (e) {
      setMsg({ ok: false, text: (isJa ? "テンプレート一覧を読み込めません: " : "Could not load templates: ") + e.message });
    }
  }, [isJa]);
  useEffect(() => { load(); }, [load]);

  async function assign(name) {
    if (!recordId) return;
    setBusy(true); setMsg(null);
    try {
      await updateMasterRecord({ recordId, updates: { labelTemplate: name }, username: user?.username || "unknown", role: user?.role });
      setAssigned(name);
      setMsg({ ok: true, text: name ? (isJa ? `「${name}」を設定しました` : `Set to ${name}`) : (isJa ? "標準に戻しました" : "Back to the default") });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function upload(file) {
    if (!file) return;
    if (!/\.lbx$/i.test(file.name)) { setMsg({ ok: false, text: isJa ? ".lbx ファイルを選んでください" : "Choose a .lbx file" }); return; }
    const exists = templates.some((t) => t.name === file.name);
    if (exists && !window.confirm(isJa
      ? `「${file.name}」は既にあります。置き換えると、このテンプレートを使う全ての品番の印刷が変わります。置き換えますか？`
      : `${file.name} already exists. Replacing it changes the label of every item that uses it. Replace?`)) return;
    setBusy(true); setMsg(null);
    try {
      const data = await toBase64(file);
      const r = await api("api/label-templates", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, data, uploadedBy: user?.username || "unknown" }),
      });
      await load();
      setChoice(file.name);
      setMsg({ ok: true, text: r.unchanged ? (isJa ? "同じファイルです (変更なし)" : "Same file (no change)") : (isJa ? `「${file.name}」をアップロードしました` : `Uploaded ${file.name}`) });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const current = templates.find((t) => t.name === assigned);
  const missing = assigned && templates.length > 0 && !current;

  return (
    <div className="bg-surface-variant/10 border border-outline-variant/25 rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="text-[10px] font-bold text-outline uppercase tracking-wider">
          {isJa ? "ラベルテンプレート (印刷ボタン)" : "Label template (print button)"}
        </div>
        <button type="button" className={btn} disabled={busy} onClick={() => fileRef.current?.click()}>
          <span className="material-symbols-outlined" style={{ fontSize: 14 }}>upload</span>
          {isJa ? ".lbx をアップロード" : "Upload .lbx"}
        </button>
        <input ref={fileRef} type="file" accept=".lbx" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      </div>

      <div className="flex flex-col gap-1 mb-3">
        <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "現在" : "Current"}</span>
        <span className="font-mono font-bold text-sm text-on-surface">
          {assigned || (isJa ? "標準 (タブレットの既定: sample6.lbx など)" : "Default (tablet rule: sample6.lbx etc.)")}
        </span>
        {current && (
          <span className="text-[11px] text-outline">
            {Math.round((current.size || 0) / 1024)} KB · {fmtDate(current.updatedAt)}{current.uploadedBy ? ` · ${current.uploadedBy}` : ""}
          </span>
        )}
        {missing && (
          <span className="text-[11px] text-[var(--semantic-error)]">
            {isJa ? "このテンプレートはサーバーにありません。アップロードしてください (印刷はSmooth Printになります)。" : "This template is not on the server. Upload it (until then the tablet uses Smooth Print)."}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
          className="min-w-[220px] rounded-lg border border-outline-variant/40 bg-surface px-2 py-1.5 text-xs text-on-surface"
        >
          <option value="">{isJa ? "標準 (タブレットの既定)" : "Default (tablet rule)"}</option>
          {templates.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          {choice && !templates.some((t) => t.name === choice) && <option value={choice}>{choice}</option>}
        </select>
        <button type="button" className={btnPrimary} disabled={busy || choice === assigned} onClick={() => assign(choice)}>
          {isJa ? "この品番に設定" : "Use for this item"}
        </button>
      </div>

      {msg && <p className={`mt-2 text-[11px] ${msg.ok ? "text-emerald-600" : "text-[var(--semantic-error)]"}`}>{msg.text}</p>}
      <p className="mt-2 text-[11px] text-outline leading-relaxed">
        {isJa
          ? "印刷は設備のminiPCがこのテンプレートを読み込み、ブラザープリンターへ直接送ります。miniPCに届かない時はタブレットのSmooth Printが同じ名前の .lbx で印刷するので、タブレットにも同じファイルを入れておいてください。表 (テーブル)・縦書き・回転を使うテンプレートは miniPC では印刷できず、Smooth Print になります。"
          : "The machine's miniPC loads this template and sends it straight to the Brother printer. When the miniPC cannot print, the tablet's Smooth Print uses the .lbx with the same name, so keep the same file on the tablets too. Templates with tables, vertical text or rotated objects are printed through Smooth Print."}
      </p>
    </div>
  );
}
