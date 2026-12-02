import { useState } from "react";
import ModalShell from "../ModalShell";

/**
 * Asked before a Daily Report card can be marked as checked: the admin must write what they did,
 * so everyone reading the card's comment thread knows. The note is saved as a normal comment.
 */
export default function CheckCommentModal({ title, isJa, onCancel, onConfirm }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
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
      maxWidth="max-w-lg"
      zIndex="z-[60]"
      eyebrow={isJa ? "確認済にする" : "Mark as checked"}
      title={title}
      subtitle={isJa ? "何をしたか（対応・確認内容）を書いてください。コメントとして全員に表示されます。" : "Write what you did or checked. It is posted as a comment everyone can see."}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={sending} className="freya-btn-secondary">
            {isJa ? "キャンセル" : "Cancel"}
          </button>
          <button type="button" onClick={submit} disabled={!body || sending} className="freya-btn-primary disabled:opacity-40">
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>check_circle</span>
            {sending ? (isJa ? "保存中…" : "Saving…") : isJa ? "コメントして確認済にする" : "Comment & mark checked"}
          </button>
        </div>
      }
    >
      <div className="space-y-2">
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          rows={4}
          maxLength={2000}
          placeholder={isJa ? "例：金型を清掃し、班長に報告しました。" : "e.g. Cleaned the die and told the shift leader."}
          className="w-full resize-y rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--freya-blue)] focus:outline-none"
        />
        {error && <p className="text-[12px] text-red-600">{error}</p>}
      </div>
    </ModalShell>
  );
}
