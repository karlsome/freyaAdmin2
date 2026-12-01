// Label template (Brother P-touch .lbx) of one masterDB item, for the 小瀬 / OZE DCP interactive print button.
// The item's labelTemplate (file name) is what the tablet prints: the machine's miniPC (ioT/brotherPrinterSend.py)
// downloads that .lbx from the server and prints it on the Brother; Smooth Print (fallback) uses the file with the
// same name on the tablet. No template = the tablet's old rule (sample6.lbx, SRS3.lbx, NC21.lbx, 311BPlr*.lbx).
// Templates are shared by all items: uploading a file with an existing name replaces it for every item using it.
// Read-only until Edit is pressed (no accidental changes while reading); the choice is a gallery of previews.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import { readStoredAuthUser } from "../utils/auth";
import { BASE_URL, updateMasterRecord } from "../services/api";
import LbxPreview from "./LbxPreview";
import { itemLabelValues, tabletRuleTemplate } from "../utils/lbxPreview";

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

export default function MasterLabelTemplateSection({ record, readOnly = false }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const [templates, setTemplates] = useState([]);
  const [assigned, setAssigned] = useState(record?.labelTemplate || "");
  const [choice, setChoice] = useState(record?.labelTemplate || "");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [filter, setFilter] = useState("");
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
      return true;
    } catch (e) {
      setMsg({ ok: false, text: e.message });
      return false;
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
  const values = useMemo(() => itemLabelValues(record), [record]);
  const ruleName = tabletRuleTemplate(record);
  const shaOf = (name) => templates.find((t) => t.name === name)?.sha256;
  const shown = assigned || ruleName; // what the print button uses for this item
  const choiceShown = choice || ruleName;
  const list = templates.filter((t) => !filter || t.name.toLowerCase().includes(filter.toLowerCase()));

  function startEdit() { setChoice(assigned); setMsg(null); setFilter(""); setEditing(true); }
  function cancelEdit() { setChoice(assigned); setEditing(false); }
  async function save() {
    if (await assign(choice)) setEditing(false);
  }

  const card = (name, label, sub) => {
    const sel = choice === name;
    return (
      <button
        key={name || "__default"}
        type="button"
        onClick={() => setChoice(name)}
        className={`text-left rounded-xl border p-2 transition-all cursor-pointer bg-surface ${sel ? "border-primary ring-2 ring-primary/40" : "border-outline-variant/40 hover:border-primary/50"}`}
      >
        <LbxPreview name={name || ruleName} sha={shaOf(name || ruleName)} values={values} thumb />
        <div className="mt-1.5 flex items-center justify-between gap-1">
          <span className="font-mono text-[11px] font-bold text-on-surface truncate">{label}</span>
          {sel && <span className="material-symbols-outlined text-primary" style={{ fontSize: 16 }}>check_circle</span>}
        </div>
        {sub && <div className="text-[10px] text-outline truncate">{sub}</div>}
      </button>
    );
  };

  return (
    <div className="bg-surface-variant/10 border border-outline-variant/25 rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="text-[10px] font-bold text-outline uppercase tracking-wider">
          {isJa ? "ラベルテンプレート (印刷ボタン)" : "Label template (print button)"}
        </div>
        {readOnly ? null : !editing ? (
          <button type="button" className={btn} onClick={startEdit}>
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>edit</span>
            {isJa ? "編集" : "Edit"}
          </button>
        ) : (
          <>
            <button type="button" className={btn} disabled={busy} onClick={() => fileRef.current?.click()}>
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>upload</span>
              {isJa ? ".lbx をアップロード" : "Upload .lbx"}
            </button>
            <input ref={fileRef} type="file" accept=".lbx" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </>
        )}
      </div>

      {!editing && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "現在" : "Current"}</span>
          <span className="font-mono font-bold text-sm text-on-surface">
            {assigned || (isJa ? `標準 (タブレットの既定: ${ruleName})` : `Default (tablet rule: ${ruleName})`)}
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
          <div className="mt-2 max-w-[560px]">
            <LbxPreview name={shown} sha={shaOf(shown)} values={values} showIssues className="max-w-[440px]" />
            <p className="mt-1 text-[10px] text-outline">
              {isJa ? "この品番の値で表示 (日付は現在時刻、QRは見本の模様です)" : "Shown with this item's values (date = now, the QR is a sample pattern)"}
            </p>
          </div>
        </div>
      )}

      {editing && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start gap-4">
            <div className="w-full max-w-[460px]">
              <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "選択中" : "Selected"}</span>
              <div className="font-mono font-bold text-sm text-on-surface mb-1">
                {choice || (isJa ? `標準 (タブレットの既定: ${ruleName})` : `Default (tablet rule: ${ruleName})`)}
              </div>
              <LbxPreview name={choiceShown} sha={shaOf(choiceShown)} values={values} showIssues className="max-w-[440px]" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={isJa ? "テンプレートを検索…" : "Search templates…"}
              className="w-full max-w-[260px] rounded-lg border border-outline-variant/40 bg-surface px-2 py-1.5 text-xs text-on-surface"
            />
            <span className="text-[11px] text-outline">{list.length} / {templates.length}</span>
          </div>
          <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(170px,1fr))] max-h-[420px] overflow-y-auto pr-1">
            {!filter && card("", isJa ? "標準 (既定)" : "Default (rule)", ruleName)}
            {list.map((t) => card(t.name, t.name, fmtDate(t.updatedAt)))}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" className={btn} disabled={busy} onClick={cancelEdit}>{isJa ? "キャンセル" : "Cancel"}</button>
            <button type="button" className={btnPrimary} disabled={busy || choice === assigned} onClick={save}>
              {isJa ? "この品番に設定" : "Use for this item"}
            </button>
          </div>
        </div>
      )}

      {msg && <p className={`mt-2 text-[11px] ${msg.ok ? "text-emerald-600" : "text-[var(--semantic-error)]"}`}>{msg.text}</p>}
      {editing && (
        <p className="mt-2 text-[11px] text-outline leading-relaxed">
          {isJa
            ? "印刷は設備のminiPCがこのテンプレートを読み込み、ブラザープリンターへ直接送ります。miniPCに届かない時はタブレットのSmooth Printが同じ名前の .lbx で印刷するので、タブレットにも同じファイルを入れておいてください。miniPCで印刷できないテンプレート (プレビューの下に表示) は Smooth Print になります。"
            : "The machine's miniPC loads this template and sends it straight to the Brother printer. When the miniPC cannot print, the tablet's Smooth Print uses the .lbx with the same name, so keep the same file on the tablets too. Templates the miniPC cannot print (shown under the preview) are printed through Smooth Print."}
        </p>
      )}
    </div>
  );
}
