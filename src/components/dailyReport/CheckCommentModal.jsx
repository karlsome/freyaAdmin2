import { useState } from "react";
import ModalShell from "../ModalShell";
import { currentAdmin } from "../../hooks/useLiveDefects";

/**
 * Asked before a Daily Report card can be marked as checked: the admin must write what they did,
 * so everyone reading the card's comment thread knows. The note is saved as a normal comment.
 */
export default function CheckCommentModal({ title, isJa, onCancel, onConfirm }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const me = currentAdmin();
  const body = text.trim();

  async function submit() {
    if (!body || sending) return;
    setSending(true);
    setError("");
    try {
      await onConfirm(body);
    } catch (e) {
      setError(e.message || "Failed");
      setSending(false);
    }
  }

  return (
    <ModalShell
      open
      onClose={sending ? undefined : onCancel}
      maxWidth="max-w-xl"
      zIndex="z-[70]"
      eyebrow={isJa ? "確認済にする" : "Mark as checked"}
      title={title}
      subtitle={isJa ? "確認済にする前に、何をしたかを書いてください。" : "Before marking this checked, write what you did."}
      footer={
        <>
          <button type="button" onClick={onCancel} disabled={sending} className="freya-btn-secondary">
            {isJa ? "キャンセル" : "Cancel"}
          </button>
          <button type="button" onClick={submit} disabled={!body || sending} className="freya-btn-primary disabled:opacity-40">
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>check_circle</span>
            {sending ? (isJa ? "保存中…" : "Saving…") : isJa ? "コメントして確認済にする" : "Comment & mark checked"}
          </button>
        </>
      }
    >
      <div className="px-6 py-5 space-y-3">
        <label htmlFor="check-comment" className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
          <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 16 }}>edit_note</span>
          {isJa ? "対応・確認した内容" : "What you did"}
        </label>
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--freya-blue)] text-[11px] font-bold text-white">
            {String(me.by || "?").trim().slice(0, 2).toUpperCase()}
          </span>
          <textarea
            id="check-comment"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            rows={3}
            maxLength={2000}
            placeholder={isJa ? "例：金型を清掃し、班長に報告しました。" : "e.g. Cleaned the die and told the shift leader."}
            className="min-h-[84px] flex-1 resize-none rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:border-[var(--freya-blue)] focus:bg-[var(--surface)]"
          />
        </div>
        <p className="pl-11 text-[11.5px] text-[var(--text-muted)]">
          {isJa ? `${me.by} としてコメントに投稿されます · Ctrl+Enterで送信` : `Posted to the comments as ${me.by} · Ctrl+Enter to send`}
        </p>
        {error && <p className="pl-11 text-[12px] font-semibold text-[var(--status-danger)]">{error}</p>}
      </div>
    </ModalShell>
  );
}
