import { useCallback, useEffect, useRef, useState } from "react";
import { addReportComment, deleteReportComment, fetchReportComments } from "../../services/api";
import { currentAdmin } from "../../hooks/useLiveDefects";

const POLL_MS = 30 * 1000;

function when(at, isJa) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return isJa ? "たった今" : "just now";
  if (mins < 60) return isJa ? `${mins}分前` : `${mins}m ago`;
  const time = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
  const day = d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", timeZone: "Asia/Tokyo" });
  const today = new Date().toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", timeZone: "Asia/Tokyo" });
  return day === today ? time : `${day} ${time}`;
}

function initials(name) {
  const s = String(name || "?").trim();
  return s.slice(0, 2).toUpperCase();
}

/**
 * Comment thread under one Daily Report card: everyone sees the same thread (newest at the bottom).
 * Saved in Sasaki_Coating_MasterDB.freyaAdmin2Logs (type "reportComment"). Writers can remove their own comment
 * (kept in the log with deletedAt). Also shows who checked / unchecked the card and when.
 */
export default function ReportComments({ date, findingId, title, isJa, onChanged, refreshKey = 0 }) {
  const [comments, setComments] = useState([]);
  const [checkHistory, setCheckHistory] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const me = currentAdmin();
  const listEnd = useRef(null);

  const load = useCallback(() => fetchReportComments(date, findingId)
    .then((r) => { setComments(r.comments || []); setCheckHistory(r.checkHistory || []); setError(""); })
    .catch((e) => setError(e.message || "Failed"))
    .finally(() => setLoaded(true)), [date, findingId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load, refreshKey]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const r = await addReportComment({ date, findingId, text: body, by: me.by, role: me.role, title });
      setComments((cs) => [...cs, r.comment]);
      setText("");
      onChanged?.();
      setTimeout(() => listEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
    } catch (e) {
      setError(e.message || "Failed");
    } finally {
      setSending(false);
    }
  }

  async function remove(c) {
    try {
      await deleteReportComment(c.id, me.by);
      setComments((cs) => cs.filter((x) => x.id !== c.id));
      onChanged?.();
    } catch (e) {
      setError(e.message || "Failed");
    }
  }

  return (
    <section className="freya-card p-5 space-y-4" aria-label={isJa ? "コメント" : "Comments"}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
          <span className="material-symbols-outlined" style={{ fontSize: 20 }}>forum</span>
          {isJa ? "コメント" : "Comments"}
          <span className="text-[var(--text-muted)] font-normal">· {comments.length}</span>
        </h3>
        {checkHistory.length > 0 && (
          <span className="text-[12px] text-[var(--text-muted)]">
            {checkHistory[0].checked
              ? isJa ? `${checkHistory[0].by} が確認済にしました（${when(checkHistory[0].at, isJa)}）` : `Checked by ${checkHistory[0].by} · ${when(checkHistory[0].at, isJa)}`
              : isJa ? `${checkHistory[0].by} が未確認に戻しました（${when(checkHistory[0].at, isJa)}）` : `Unchecked by ${checkHistory[0].by} · ${when(checkHistory[0].at, isJa)}`}
          </span>
        )}
      </div>

      {!loaded ? (
        <div className="h-12 rounded-md bg-[var(--surface-subtle)] animate-pulse" />
      ) : comments.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">
          {isJa ? "まだコメントはありません。対応したことや気づいたことを書いてください。" : "No comments yet. Write what was done or what you noticed."}
        </p>
      ) : (
        <ul className="space-y-3">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--freya-blue-subtle)] text-[11px] font-bold text-[var(--freya-blue)]">
                {initials(c.by)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="inline-block max-w-full rounded-[14px] bg-[var(--surface-subtle)] px-3.5 py-2">
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {c.by}
                    {c.role && <span className="ml-1.5 font-normal text-[var(--text-muted)]">{c.role}</span>}
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[var(--text-primary)]">{c.text}</p>
                </div>
                <div className="mt-1 flex items-center gap-3 pl-2 text-[11.5px] text-[var(--text-muted)]">
                  <span title={new Date(c.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}>{when(c.at, isJa)}</span>
                  {c.by === me.by && (
                    <button type="button" onClick={() => remove(c)} className="font-semibold hover:text-[var(--text-primary)]">
                      {isJa ? "削除" : "Delete"}
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
          <li ref={listEnd} aria-hidden="true" />
        </ul>
      )}

      {error && <p className="text-[12px] text-red-600">{error}</p>}

      <div className="flex items-end gap-3">
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--freya-blue)] text-[11px] font-bold text-white">
          {initials(me.by)}
        </span>
        <div className="flex flex-1 items-end gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 focus-within:border-[var(--freya-blue)]">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            rows={1}
            maxLength={2000}
            placeholder={isJa ? "コメントを書く…（Shift+Enterで改行）" : "Write a comment… (Shift+Enter for a new line)"}
            className="max-h-40 min-h-[28px] flex-1 resize-none bg-transparent py-1 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            style={{ fieldSizing: "content" }}
          />
          <button
            type="button"
            onClick={send}
            disabled={!text.trim() || sending}
            aria-label={isJa ? "送信" : "Send"}
            className="mb-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--freya-blue)] hover:bg-[var(--freya-blue-subtle)] disabled:opacity-40"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 20 }}>send</span>
          </button>
        </div>
      </div>
    </section>
  );
}
