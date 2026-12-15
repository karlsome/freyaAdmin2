import { useCallback, useEffect, useState } from "react";
import ModalShell from "../ModalShell";
import {
  createCatalogItem,
  deleteCatalogItem,
  fetchCatalog,
  githubFileUrl,
  updateCatalogItem,
} from "../../services/customerManagementApi";
import { Badge, EmptyNote, ExternalLink, Field, Icon } from "./customerUi";
import { inputClass, kindLabel, linkButtonClass, primaryButtonClass, secondaryButtonClass } from "./customerHelpers";

const EMPTY = { key: "", name: "", kind: "device-script", repo: "karlsome/", branch: "main", path: "", runsOn: "", description: "" };

/**
 * Shared list of our software (one entry per script / app, reused by every customer).
 * Device script = a file in a repo that runs on a device; web app = a deployed server.
 */
export default function SoftwareCatalogModal({ open, onClose, onChanged, tr }) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ deviceTypes: [], githubConfigured: true });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // null | { mode: "create" | "edit", item }
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchCatalog();
      setRows(data.rows || []);
      setMeta({ deviceTypes: data.deviceTypes || [], githubConfigured: data.githubConfigured });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (open) { setForm(null); load(); } }, [open, load]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (form.mode === "create") await createCatalogItem(form.item);
      else await updateCatalogItem(form.item.key, form.item);
      setForm(null);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(key) {
    setError("");
    try {
      await deleteCatalogItem(key);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message);
    }
  }

  const set = (field) => (e) => setForm((f) => ({ ...f, item: { ...f.item, [field]: e.target.value } }));

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={tr("Software Catalog", "ソフトウェアカタログ")}
      subtitle={tr("Our scripts and apps, with their GitHub location. Shared by all customers.", "自社のスクリプト・アプリとGitHubの場所。全顧客で共有します。")}
      maxWidth="max-w-3xl"
      footer={form ? (
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButtonClass} onClick={() => setForm(null)}>{tr("Back", "戻る")}</button>
          <button type="submit" form="catalogForm" disabled={saving} className={primaryButtonClass}>{tr("Save", "保存")}</button>
        </div>
      ) : (
        <div className="flex justify-between gap-2">
          <button type="button" className={primaryButtonClass} onClick={() => setForm({ mode: "create", item: { ...EMPTY } })}>
            <Icon name="add" />{tr("Add Software", "ソフトウェア追加")}
          </button>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>{tr("Close", "閉じる")}</button>
        </div>
      )}
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-5">
        {!meta.githubConfigured ? (
          <p className="rounded-[6px] border border-[var(--status-warning)]/30 bg-[var(--status-warning)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
            {tr("GitHub token is not set on the server (GITHUB_TOKEN), so latest versions cannot be checked yet.", "サーバーにGitHubトークン（GITHUB_TOKEN）が未設定のため、最新バージョンを確認できません。")}
          </p>
        ) : null}
        {error ? <p className="text-xs font-semibold text-[var(--status-critical)]">{error}</p> : null}

        {form ? (
          <form id="catalogForm" onSubmit={save} className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-2">
            <Field label={tr("Name", "名前")}>
              <input required className={inputClass} value={form.item.name} onChange={set("name")} placeholder="KSG OPC UA client" />
            </Field>
            <Field label={tr("Key", "キー")} hint={tr("Short ID, cannot change later", "短いID。後から変更不可")}>
              <input required readOnly={form.mode === "edit"} className={`${inputClass} font-mono`} value={form.item.key} onChange={set("key")} placeholder="ksg-opcua-client" />
            </Field>
            <Field label={tr("Kind", "種類")}>
              <select className={inputClass} value={form.item.kind} onChange={set("kind")}>
                {["device-script", "web-app", "other"].map((k) => <option key={k} value={k}>{kindLabel(k, tr)}</option>)}
              </select>
            </Field>
            <Field label={tr("Runs on", "動作機器")}>
              <select className={inputClass} value={form.item.runsOn} onChange={set("runsOn")}>
                <option value="">—</option>
                {meta.deviceTypes.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label={tr("GitHub repo", "GitHubリポジトリ")} hint="owner/name">
              <input className={`${inputClass} font-mono`} value={form.item.repo} onChange={set("repo")} placeholder="karlsome/KSG" />
            </Field>
            <Field label={tr("Branch", "ブランチ")}>
              <input className={`${inputClass} font-mono`} value={form.item.branch} onChange={set("branch")} placeholder="main" />
            </Field>
            <Field
              label={tr("File path", "ファイルパス")}
              className="md:col-span-2"
              hint={form.item.kind === "device-script"
                ? tr("Required: the script file in the repo, e.g. raspberry_pi/opcua_client.py", "必須：リポジトリ内のスクリプト（例: raspberry_pi/opcua_client.py）")
                : tr("Optional for web apps", "Webアプリは任意")}
            >
              <input required={form.item.kind === "device-script"} className={`${inputClass} font-mono`} value={form.item.path} onChange={set("path")} />
            </Field>
            <Field label={tr("Description", "説明")} className="md:col-span-2">
              <textarea rows={3} className={inputClass} value={form.item.description} onChange={set("description")} />
            </Field>
          </form>
        ) : loading ? (
          <p className="text-xs text-[var(--text-muted)]">{tr("Loading...", "読み込み中...")}</p>
        ) : rows.length === 0 ? (
          <EmptyNote>{tr("No software registered yet", "ソフトウェアが未登録です")}</EmptyNote>
        ) : (
          <div className="divide-y divide-[var(--border)] rounded-[8px] border border-[var(--border)]">
            {rows.map((row) => (
              <div key={row.key} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{row.name}</span>
                    <Badge mono>{row.key}</Badge>
                    <Badge tone="blue">{kindLabel(row.kind, tr)}</Badge>
                    {row.runsOn ? <Badge>{row.runsOn}</Badge> : null}
                  </div>
                  <div className="text-[11px]">
                    <ExternalLink href={githubFileUrl(row)} mono>{row.repo}{row.path ? ` / ${row.path}` : ""} ({row.branch || "main"})</ExternalLink>
                  </div>
                  {row.description ? <p className="text-[11px] text-[var(--text-muted)]">{row.description}</p> : null}
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={() => setForm({ mode: "edit", item: { ...EMPTY, ...row } })}>{tr("Edit", "編集")}</button>
                  <button type="button" className={`${linkButtonClass} text-[var(--status-critical)]`} onClick={() => remove(row.key)}>{tr("Delete", "削除")}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
