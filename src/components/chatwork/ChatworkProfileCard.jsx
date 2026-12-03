import { useEffect, useLayoutEffect, useRef, useState } from "react";
import useEscapeClose from "../../hooks/useEscapeClose";
import { Avatar } from "./chatworkShared";

const ROLE = {
  admin: { ja: "管理者", en: "Admin" },
  member: { ja: "メンバー", en: "Member" },
  readonly: { ja: "閲覧のみ", en: "Read-only" },
};

/**
 * Small profile card for a chat member (click an avatar or name), like Chatwork's.
 * person: { account_id, name, avatar_image_url, chatwork_id?, organization_name?, department?, role? }
 * anchor: DOMRect of what was clicked; the card opens below it (above if there is no room), inside the panel.
 */
export default function ChatworkProfileCard({ person, anchor, isJa, isMe, directRoom, onDirect, onMention, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ top: anchor.bottom + 6, left: anchor.left, ready: false });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const panel = el.closest(".chatwork-panel")?.getBoundingClientRect() || { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(panel.left + 8, Math.min(anchor.left - 4, panel.right - width - 8));
    const below = anchor.bottom + 6;
    const top = below + height <= panel.bottom - 8 ? below : Math.max(panel.top + 8, anchor.top - height - 6);
    setPos({ top, left, ready: true });
  }, [anchor]);

  useEscapeClose(onClose, true);
  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);

  const role = ROLE[person.role];
  const org = [person.organization_name, person.department].filter(Boolean).join(" ・ ");

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={person.name}
      className="fixed z-[60] w-[300px] overflow-hidden rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface-raised)] shadow-[0_16px_40px_-8px_rgba(15,23,42,0.35)]"
      style={{ top: pos.top, left: pos.left, visibility: pos.ready ? "visible" : "hidden" }}
    >
      <div className="h-14 bg-gradient-to-r from-[var(--freya-blue-subtle)] to-[var(--cw-for-me)]" />
      <div className="-mt-9 px-4 pb-3">
        <div className="rounded-full border-[3px] border-[var(--surface-raised)] bg-[var(--surface-raised)]" style={{ width: 70, height: 70 }}>
          <Avatar src={person.avatar_image_url} name={person.name} size={64} />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="min-w-0 truncate text-[15px] font-bold text-[var(--cw-text)]">{person.name}</span>
          {role && <span className="flex-shrink-0 rounded-[4px] bg-[var(--surface-subtle)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-muted)]">{isJa ? role.ja : role.en}</span>}
        </div>
        {org && <div className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">{org}</div>}
        {person.chatwork_id && (
          <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Chatwork ID: <span className="font-semibold text-[var(--freya-blue)]">{person.chatwork_id}</span>
          </div>
        )}
      </div>
      {!isMe && (
        <div className="flex gap-2 border-t border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5">
          <button
            type="button"
            onClick={onDirect}
            disabled={!directRoom}
            title={directRoom ? undefined : isJa ? "この人とのダイレクトチャットがまだありません（Chatworkで始めてください）" : "No direct chat with this person yet — start one in Chatwork"}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--freya-blue)] px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-[var(--freya-blue-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chat</span>
            {isJa ? "ダイレクトチャット" : "Direct chat"}
          </button>
          {onMention && (
            <button
              type="button"
              onClick={onMention}
              className="inline-flex items-center justify-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--cw-text)] hover:bg-[var(--surface-hover)]"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>alternate_email</span>
              To
            </button>
          )}
        </div>
      )}
    </div>
  );
}
