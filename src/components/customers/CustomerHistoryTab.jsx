import { useCallback, useEffect, useState } from "react";
import { addComment, deleteComment, fetchHistory, shortSha } from "../../services/customerManagementApi";
import { readStoredAuthUser } from "../../utils/auth";
import { Badge, EmptyNote, Icon } from "./customerUi";
import { COMMENT_ROLES, formatDateTime, inputClass, linkButtonClass, primaryButtonClass, secondaryButtonClass } from "./customerHelpers";

const PAGE = 30;

const FIELD_LABELS = {
  companyName: ["Company name", "会社名"],
  address: ["Address", "住所"],
  phone: ["Phone", "電話"],
  website: ["Website", "Webサイト"],
  contacts: ["Contacts", "担当者"],
  adminLinks: ["Links", "リンク"],
  notes: ["Notes", "メモ"],
  company: ["Company", "会社名"],
  email: ["Email", "メール"],
  validUntil: ["Valid until", "有効期限"],
  dbName: ["Database", "データベース"],
  devices: ["Devices", "デバイス"],
  username: ["Username", "ユーザー名"],
  type: ["Type", "種類"],
  serial: ["Serial", "シリアル"],
  mac: ["MAC", "MAC"],
  hostname: ["Hostname", "ホスト名"],
  ip: ["IP", "IP"],
  location: ["Location", "設置場所"],
  installedAt: ["Installed", "設置日"],
  catalogKey: ["Software", "ソフトウェア"],
  deviceIds: ["On devices", "対象デバイス"],
  url: ["URL", "URL"],
  versionUrl: ["Version URL", "バージョンURL"],
};

function fieldLabel(field, tr) {
  const l = FIELD_LABELS[field];
  return l ? tr(l[0], l[1]) : field;
}

/** Short readable form of a changed value. */
function formatValue(value, tr) {
  if (value == null || value === "") return <span className="italic text-[var(--text-muted)]">{tr("empty", "空")}</span>;
  if (typeof value === "string" && /^[0-9a-f]{40}$/i.test(value)) return <span className="font-mono">{shortSha(value)}</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="italic text-[var(--text-muted)]">{tr("none", "なし")}</span>;
    const parts = value.map((v) => {
      if (v && typeof v === "object") return v.uniqueId || v.name || v.label || v.url || JSON.stringify(v);
      return String(v);
    });
    return <span>{parts.join(", ")}</span>;
  }
  if (typeof value === "object") return <span className="font-mono">{JSON.stringify(value).slice(0, 200)}</span>;
  const s = String(value);
  return <span className="whitespace-pre-line">{/^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : s.slice(0, 400)}</span>;
}

function entryIcon(entry) {
  if (entry.type === "version") return "deployed_code";
  switch (entry.target?.kind) {
    case "profile": return "apartment";
    case "account": return "badge";
    case "device": return "memory";
    case "software": return "terminal";
    default: return "edit";
  }
}

function byLabel(by, tr) {
  if (!by) return "—";
  if (by.role === "device") return tr(`device ${by.username}`, `デバイス ${by.username}`);
  return by.username + (by.role ? ` (${by.role})` : "");
}

/** One-line entry, used on the Summary tab. */
export function HistoryEntrySummary({ entry, tr }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name={entryIcon(entry)} size={15} className="text-[var(--text-muted)]" />
        <span className="truncate text-[var(--text-primary)]">{entry.summary}</span>
        {entry.comments?.length ? <Badge tone="blue"><Icon name="chat_bubble" size={11} />{entry.comments.length}</Badge> : null}
      </div>
      <span className="whitespace-nowrap text-[11px] text-[var(--text-muted)]">{byLabel(entry.by, tr)} · {formatDateTime(entry.at)}</span>
    </div>
  );
}

function HistoryEntry({ entry, customerId, canComment, me, onChanged, onNotice, tr }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(entry.comments?.length > 0);

  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await addComment(customerId, entry._id, text.trim());
      onChanged({ ...entry, comments: [...(entry.comments || []), r.comment] });
      setText("");
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function remove(commentId) {
    try {
      await deleteComment(customerId, entry._id, commentId);
      onChanged({ ...entry, comments: entry.comments.filter((c) => c._id !== commentId) });
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    }
  }

  return (
    <div className="relative pl-8">
      <div className="absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]">
        <Icon name={entryIcon(entry)} size={14} className={entry.type === "version" ? "text-[var(--freya-blue)]" : "text-[var(--text-muted)]"} />
      </div>
      <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">{entry.summary}</span>
            {entry.type === "version" ? <Badge tone="blue">{tr("Version", "バージョン")}</Badge> : null}
            {entry.target?.uniqueId ? <Badge mono>{entry.target.uniqueId}</Badge> : null}
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">{byLabel(entry.by, tr)} · {formatDateTime(entry.at)}</span>
        </div>

        {entry.changes?.length ? (
          <div className="space-y-1 px-3 py-2">
            {entry.changes.map((c, i) => (
              <div key={i} className="grid grid-cols-[130px_1fr] gap-2 text-[11px]">
                <span className="truncate text-[var(--text-muted)]" title={c.field}>{fieldLabel(c.field, tr)}</span>
                <span className="min-w-0 break-words text-[var(--text-primary)]">
                  <span className="text-[var(--status-critical)]/90 line-through decoration-1">{formatValue(c.from, tr)}</span>
                  <span className="mx-1.5 text-[var(--text-muted)]">→</span>
                  <span className="text-[var(--status-complete)]">{formatValue(c.to, tr)}</span>
                </span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="border-t border-[var(--border)] px-3 py-2">
          <button type="button" className={`${linkButtonClass} inline-flex items-center gap-1 text-[var(--text-muted)]`} onClick={() => setOpen((v) => !v)}>
            <Icon name="chat_bubble" size={13} />
            {entry.comments?.length
              ? tr(`${entry.comments.length} ${entry.comments.length === 1 ? "comment" : "comments"}`, `コメント ${entry.comments.length}件`)
              : tr("Comment", "コメント")}
          </button>
          {open ? (
            <div className="mt-2 space-y-2">
              {(entry.comments || []).map((c) => (
                <div key={c._id} className="rounded-[6px] bg-[var(--surface-subtle)] px-3 py-2 text-xs">
                  <div className="mb-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span><span className="font-semibold text-[var(--text-primary)]">{c.by?.username}</span>{c.by?.role ? ` (${c.by.role})` : ""} · {formatDateTime(c.at)}</span>
                    {c.by?.username === me ? (
                      <button type="button" className={`${linkButtonClass} text-[var(--status-critical)]`} onClick={() => remove(c._id)}>{tr("Delete", "削除")}</button>
                    ) : null}
                  </div>
                  <div className="whitespace-pre-line text-[var(--text-primary)]">{c.text}</div>
                </div>
              ))}
              {canComment ? (
                <form onSubmit={submit} className="flex items-start gap-2">
                  <textarea
                    rows={2}
                    className={inputClass}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={tr("What do you think about this change?", "この変更についてのコメント")}
                  />
                  <button type="submit" disabled={busy || !text.trim()} className={primaryButtonClass}>{tr("Post", "投稿")}</button>
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function CustomerHistoryTab({ customerId, onNotice, reloadKey, tr }) {
  const [rows, setRows] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState("");
  const me = readStoredAuthUser()?.username || "";
  const canComment = COMMENT_ROLES.includes(readStoredAuthUser()?.role || "");

  const load = useCallback(async (before) => {
    setLoading(true);
    try {
      const data = await fetchHistory(customerId, { before, type, limit: PAGE });
      setRows((prev) => (before ? [...prev, ...data.rows] : data.rows));
      setHasMore(Boolean(data.hasMore));
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setLoading(false);
    }
  }, [customerId, type, onNotice]);

  useEffect(() => { load(); }, [load, reloadKey]);

  const filters = [
    ["", tr("All", "すべて")],
    ["change", tr("Changes", "変更")],
    ["version", tr("Versions", "バージョン")],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {filters.map(([value, label]) => (
            <button
              key={value || "all"}
              type="button"
              onClick={() => setType(value)}
              className={`rounded-[6px] border px-3 py-1 text-xs font-semibold transition ${type === value
                ? "border-[var(--freya-blue)] bg-[var(--freya-blue)]/10 text-[var(--freya-blue)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          {tr("Every edit and every version a device reports is recorded here. Admins can comment on any entry.", "すべての編集とデバイスが報告したバージョンがここに記録されます。管理者は各項目にコメントできます。")}
        </p>
      </div>

      {!loading && rows.length === 0 ? (
        <EmptyNote>{tr("No history yet", "履歴はまだありません")}</EmptyNote>
      ) : (
        <div className="relative space-y-3 before:absolute before:bottom-2 before:left-3 before:top-2 before:w-px before:bg-[var(--border)]">
          {rows.map((entry) => (
            <HistoryEntry
              key={entry._id}
              entry={entry}
              customerId={customerId}
              canComment={canComment}
              me={me}
              onNotice={onNotice}
              onChanged={(next) => setRows((all) => all.map((r) => (r._id === next._id ? next : r)))}
              tr={tr}
            />
          ))}
        </div>
      )}

      {loading ? <p className="text-xs text-[var(--text-muted)]">{tr("Loading...", "読み込み中...")}</p> : null}
      {hasMore && !loading ? (
        <div className="flex justify-center">
          <button type="button" className={secondaryButtonClass} onClick={() => load(rows[rows.length - 1]?.at)}>{tr("Load older", "さらに読み込む")}</button>
        </div>
      ) : null}
    </div>
  );
}
