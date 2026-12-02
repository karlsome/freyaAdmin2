import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  chatworkMessageUrl,
  chatworkRoomUrl,
  fetchChatworkFile,
  fetchChatworkMembers,
  fetchChatworkMessages,
  markChatworkRead,
  sendChatworkMessage,
} from "../../services/chatworkApi";
import { ChatworkBody } from "./chatworkBody";
import { QUICK_REPLIES } from "./chatworkEmoticons";
import { Avatar } from "./chatworkShared";
import { usePoll } from "./chatworkUtils";

const POLL_MS = 6000;

function dayKey(sec) {
  return new Date(sec * 1000).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" });
}
function clock(sec) {
  return new Date(sec * 1000).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
}
function dayLabel(sec, isJa) {
  const d = dayKey(sec);
  const today = dayKey(Date.now() / 1000);
  const yesterday = dayKey(Date.now() / 1000 - 86400);
  if (d === today) return isJa ? "今日" : "Today";
  if (d === yesterday) return isJa ? "昨日" : "Yesterday";
  return new Date(sec * 1000).toLocaleDateString(isJa ? "ja-JP" : "en-US", { month: "short", day: "numeric", weekday: "short", timeZone: "Asia/Tokyo" });
}

/** One conversation: messages (newest 100, refreshed every few seconds while visible) + composer. */
export default function ChatworkRoom({ room, me, isJa, active, onBack, onRead, onError }) {
  const roomId = room.room_id;
  const [messages, setMessages] = useState(null);
  const [members, setMembers] = useState([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [toOpen, setToOpen] = useState(false);
  const [quickFor, setQuickFor] = useState(null); // message_id whose quick replies are showing
  const [quickSending, setQuickSending] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const stickToBottom = useRef(true);
  const lastMarked = useRef(null);
  const unreadRef = useRef(room.unread_num);
  unreadRef.current = room.unread_num;

  const loadMessages = useCallback(
    () =>
      fetchChatworkMessages(roomId)
        .then((list) => setMessages(list))
        .catch((e) => {
          setMessages((m) => m || []);
          onError?.(e);
        }),
    [roomId, onError]
  );
  usePoll(loadMessages, POLL_MS, active);

  useEffect(() => {
    fetchChatworkMembers(roomId).then(setMembers).catch(() => {});
  }, [roomId]);

  const nameById = useMemo(() => {
    const m = new Map();
    members.forEach((p) => m.set(String(p.account_id), p.name));
    (messages || []).forEach((x) => m.set(String(x.account.account_id), x.account.name));
    return m;
  }, [members, messages]);
  const nameOf = useCallback((aid) => nameById.get(String(aid)) || "", [nameById]);
  const timeOf = useCallback((sec) => `${dayLabel(sec, isJa)} ${clock(sec)}`, [isJa]);

  // Keep the view at the newest message unless the reader scrolled up.
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const onScroll = () => {
    const el = listRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Mark read in Chatwork once the newest message is on screen.
  useEffect(() => {
    if (!active || !messages?.length) return;
    const newest = messages[messages.length - 1].message_id;
    if (newest === lastMarked.current || !unreadRef.current) return;
    lastMarked.current = newest;
    markChatworkRead(roomId, newest)
      .then(() => onRead?.(roomId))
      .catch(() => {
        lastMarked.current = null;
      });
  }, [messages, active, roomId, onRead, room.unread_num]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [roomId]);

  const insert = (snippet) => {
    setText((t) => (t && !t.endsWith("\n") ? `${t}\n` : t) + snippet);
    setToOpen(false);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = el.value.length;
    });
  };
  const reply = (m) => insert(`[rp aid=${m.account.account_id} to=${roomId}-${m.message_id}]${m.account.name}${isJa ? "さん" : ""}\n`);
  const quote = (m) => insert(`[qt][qtmeta aid=${m.account.account_id} time=${m.send_time}]${m.body}[/qt]\n`);
  const mention = (p) => insert(`[To:${p.account_id}]${p.name}${isJa ? "さん" : ""}\n`);

  const sendFailed = (e) => {
    setSendError(e.code === "rate_limited" ? (isJa ? "送信が多すぎます。少し待ってから送ってください。" : "Too many messages — wait a few seconds and send again.") : e.message);
    onError?.(e);
  };

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError("");
    try {
      await sendChatworkMessage(roomId, body);
      setText("");
      stickToBottom.current = true;
      await loadMessages();
    } catch (e) {
      sendFailed(e);
    } finally {
      setSending(false);
    }
  }

  // Chatwork's API has no reactions: a quick reply is a normal reply to that message.
  async function sendQuick(m, q) {
    if (quickSending) return;
    setQuickSending(true);
    setSendError("");
    try {
      const text = isJa || !q.en ? q.code : q.en;
      await sendChatworkMessage(roomId, `[rp aid=${m.account.account_id} to=${roomId}-${m.message_id}]${m.account.name}${isJa ? "さん" : ""}\n${text}`);
      setQuickFor(null);
      stickToBottom.current = true;
      await loadMessages();
    } catch (e) {
      sendFailed(e);
    } finally {
      setQuickSending(false);
    }
  }

  async function openFile(fileId) {
    const w = window.open("", "_blank");
    try {
      const f = await fetchChatworkFile(roomId, fileId);
      if (w && f.download_url) w.location.href = f.download_url;
      else w?.close();
    } catch (e) {
      w?.close();
      onError?.(e);
    }
  }

  const others = members.filter((p) => String(p.account_id) !== String(me?.accountId));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <button type="button" onClick={onBack} aria-label={isJa ? "戻る" : "Back"} className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">
          <span className="material-symbols-outlined" style={{ fontSize: 20 }}>arrow_back</span>
        </button>
        <Avatar src={room.icon_path} name={room.name} size={30} square={room.type === "group"} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold text-[var(--text-primary)]">{room.name}</div>
          {members.length > 0 && room.type === "group" && (
            <div className="text-[11.5px] text-[var(--text-muted)]">{isJa ? `${members.length}人` : `${members.length} members`}</div>
          )}
        </div>
        <a
          href={chatworkRoomUrl(roomId)}
          target="_blank"
          rel="noopener noreferrer"
          title={isJa ? "Chatworkで開く" : "Open in Chatwork"}
          className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
        >
          <span className="material-symbols-outlined" style={{ fontSize: 18 }}>open_in_new</span>
        </a>
      </div>

      <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {messages === null ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-2.5">
                <div className="h-8 w-8 rounded-full bg-[var(--surface-subtle)] animate-pulse" />
                <div className="h-14 flex-1 rounded-[12px] bg-[var(--surface-subtle)] animate-pulse" />
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[13px] text-[var(--text-muted)]">
            <span className="material-symbols-outlined" style={{ fontSize: 32 }}>chat_bubble_outline</span>
            {isJa ? "まだメッセージはありません" : "No messages yet"}
          </div>
        ) : (
          <ul className="space-y-1">
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || dayKey(prev.send_time) !== dayKey(m.send_time);
              const grouped = !newDay && prev && prev.account.account_id === m.account.account_id && m.send_time - prev.send_time < 300;
              const mine = String(m.account.account_id) === String(me?.accountId);
              return (
                <li key={m.message_id}>
                  {newDay && (
                    <div className="my-3 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      <span className="h-px flex-1 bg-[var(--border)]" />
                      {dayLabel(m.send_time, isJa)}
                      <span className="h-px flex-1 bg-[var(--border)]" />
                    </div>
                  )}
                  <div className={`group flex gap-2.5 ${grouped ? "" : "pt-2"}`}>
                    <div className="w-8 flex-shrink-0">{!grouped && <Avatar src={m.account.avatar_image_url} name={m.account.name} size={32} />}</div>
                    <div className="min-w-0 flex-1">
                      {!grouped && (
                        <div className="mb-0.5 flex items-baseline gap-2">
                          <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">{m.account.name}</span>
                          <span className="flex-shrink-0 text-[11px] text-[var(--text-muted)]">{clock(m.send_time)}</span>
                        </div>
                      )}
                      <div className="flex items-start gap-1">
                        <div
                          className={`min-w-0 max-w-full whitespace-pre-wrap break-words rounded-[14px] px-3 py-1.5 text-[13.5px] leading-relaxed text-[var(--text-primary)] ${mine ? "bg-[var(--freya-blue-subtle)]" : "bg-[var(--surface-subtle)]"}`}
                        >
                          <ChatworkBody body={m.body} isJa={isJa} nameOf={nameOf} timeOf={timeOf} onOpenFile={openFile} />
                          {m.update_time > 0 && <span className="ml-1 text-[10.5px] text-[var(--text-muted)]">{isJa ? "（編集済）" : "(edited)"}</span>}
                        </div>
                        <div className={`flex flex-shrink-0 gap-0.5 transition-opacity group-hover:opacity-100 focus-within:opacity-100 ${quickFor === m.message_id ? "opacity-100" : "opacity-0"}`}>
                          {room.role !== "readonly" && (
                            <button
                              type="button"
                              onClick={() => setQuickFor((id) => (id === m.message_id ? null : m.message_id))}
                              title={isJa ? "クイック返信" : "Quick reply"}
                              className={`${quickFor === m.message_id ? "bg-[var(--freya-blue-subtle)] !text-[var(--freya-blue)] " : ""}flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]`}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>add_reaction</span>
                            </button>
                          )}
                          <button type="button" onClick={() => reply(m)} title={isJa ? "返信" : "Reply"} className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">
                            <span className="material-symbols-outlined" style={{ fontSize: 15 }}>reply</span>
                          </button>
                          <button type="button" onClick={() => quote(m)} title={isJa ? "引用" : "Quote"} className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">
                            <span className="material-symbols-outlined" style={{ fontSize: 15 }}>format_quote</span>
                          </button>
                          <a
                            href={chatworkMessageUrl(roomId, m.message_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={isJa ? "Chatworkで開く（リアクションなど）" : "Open in Chatwork (to react, etc.)"}
                            className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 15 }}>open_in_new</span>
                          </a>
                        </div>
                      </div>
                      {quickFor === m.message_id && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {QUICK_REPLIES.map((q) => (
                            <button
                              key={q.code}
                              type="button"
                              disabled={quickSending}
                              onClick={() => sendQuick(m, q)}
                              title={q.emoji ? q.code : undefined}
                              className={`inline-flex h-7 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] font-semibold text-[var(--text-primary)] transition hover:border-[var(--freya-blue)] hover:bg-[var(--freya-blue-subtle)] disabled:opacity-50 ${q.emoji ? "w-9 justify-center text-[15px]" : "px-2.5 text-[12px]"}`}
                            >
                              {q.emoji || (isJa ? q.ja : q.en)}
                            </button>
                          ))}
                          <a
                            href={chatworkMessageUrl(roomId, m.message_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ml-0.5 text-[11.5px] font-semibold text-[var(--freya-blue)] hover:underline"
                          >
                            {isJa ? "Chatworkでリアクション" : "React in Chatwork"}
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {room.role === "readonly" ? (
        <div className="border-t border-[var(--border)] px-4 py-3 text-center text-[12.5px] text-[var(--text-muted)]">
          {isJa ? "このチャットは閲覧のみです" : "This chat is read-only for you"}
        </div>
      ) : (
        <div className="relative border-t border-[var(--border)] px-3 pb-3 pt-2">
          {toOpen && others.length > 0 && (
            <div className="absolute bottom-full left-3 right-3 mb-1 max-h-56 overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface-raised)] py-1 shadow-[var(--shadow-2)]">
              {others.map((p) => (
                <button key={p.account_id} type="button" onClick={() => mention(p)} className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]">
                  <Avatar src={p.avatar_image_url} name={p.name} size={24} />
                  <span className="min-w-0 truncate">{p.name}</span>
                </button>
              ))}
            </div>
          )}
          <div className="mb-1.5 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setToOpen((v) => !v)}
              disabled={others.length === 0}
              className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-40 ${toOpen ? "bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>alternate_email</span>
              To
            </button>
          </div>
          <div className="flex items-end gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 focus-within:border-[var(--freya-blue)]">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
                if (e.key === "Escape" && toOpen) {
                  e.preventDefault();
                  setToOpen(false);
                }
              }}
              rows={1}
              maxLength={65535}
              placeholder={isJa ? "メッセージを入力…（Shift+Enterで改行）" : "Write a message… (Shift+Enter for a new line)"}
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
          {sendError && <p className="mt-1.5 pl-1 text-[12px] font-semibold text-[var(--status-defect)]">{sendError}</p>}
        </div>
      )}
    </div>
  );
}

