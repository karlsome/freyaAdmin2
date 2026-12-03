import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  chatworkMessageUrl,
  chatworkRoomUrl,
  CHATWORK_MAX_FILE_BYTES,
  fetchChatworkFile,
  fetchChatworkFileUrl,
  fetchChatworkMembers,
  fetchChatworkMessages,
  deleteChatworkMessage,
  editChatworkMessage,
  markChatworkRead,
  markChatworkUnread,
  sendChatworkMessage,
  uploadChatworkFile,
} from "../../services/chatworkApi";
import SensorDevicePhotoPreviewModal from "../SensorDevicePhotoPreviewModal";
import ChatworkProfileCard from "./ChatworkProfileCard";
import { ChatworkBody } from "./chatworkBody";
import { isFileOnlyBody } from "./chatworkParse";
import { isCadKind, previewableFiles } from "./chatworkFiles";
import ChatworkTranslation from "./ChatworkTranslation";
import { readTranslate, TRANSLATE_LANGS, writeTranslate } from "./chatworkTranslate";
import ScnaNcPreviewModal from "../scna/ScnaNcPreviewModal";
import { parsePce } from "../../utils/pceParser";
import { decodeDxf, parseDxf } from "../../utils/dxfParser";
import { EMOTICON_LIST, QUICK_REPLIES } from "./chatworkEmoticons";
import { Avatar } from "./chatworkShared";
import { playChatworkChime } from "./chatworkSound";
import { usePoll } from "./chatworkUtils";
import { captureCurrentPage } from "./chatworkScreenshot";

const POLL_MS = 6000;

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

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
// Shown in the previewer while a file loads (or if it cannot be previewed).
function previewPlaceholder(text) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="100%" height="100%" fill="#f1f5f9"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="22" fill="#64748b">${text}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Chatwork highlights a message when it is To me, To all, or a reply to me.
function isForMe(body, accountId) {
  const text = String(body || "");
  if (/\[toall\]/i.test(text)) return true;
  if (!accountId) return false;
  const id = String(accountId);
  return new RegExp(`\\[To:${id}\\]|\\[rp aid=${id}\\b`).test(text);
}

export default function ChatworkRoom({ room, me, isJa, active, onBack, onRead, onUnread, onError, findDirectRoom, onOpenRoom }) {
  const roomId = room.room_id;
  const [messages, setMessages] = useState(null);
  const [members, setMembers] = useState([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [toOpen, setToOpen] = useState(false);
  const [quickFor, setQuickFor] = useState(null); // message_id whose quick replies are showing
  const [quickSending, setQuickSending] = useState(false);
  const [editing, setEditing] = useState(null); // { id, text } — editing one of my messages
  const [confirmDelete, setConfirmDelete] = useState(null); // message_id waiting for "Delete?" confirmation
  const [busyId, setBusyId] = useState(null); // message_id being saved / deleted / marked unread
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [files, setFiles] = useState([]); // File objects waiting to be sent
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const composerRef = useRef(null);
  useEffect(() => {
    if (!emojiOpen && !toOpen && !attachOpen) return undefined;
    const onDown = (e) => {
      if (composerRef.current && !composerRef.current.contains(e.target)) {
        setEmojiOpen(false);
        setToOpen(false);
        setAttachOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [emojiOpen, toOpen, attachOpen]);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const stickToBottom = useRef(true);
  const lastMarked = useRef(null);
  const unreadRef = useRef(room.unread_num);
  unreadRef.current = room.unread_num;

  const seenIds = useRef(null); // message ids already shown; null until the first load
  const loadMessages = useCallback(
    () =>
      fetchChatworkMessages(roomId)
        .then((list) => {
          // Chime for messages from others that arrive while this chat is open.
          if (seenIds.current) {
            const fresh = list.filter((m) => !seenIds.current.has(m.message_id) && String(m.account.account_id) !== String(me?.accountId));
            if (fresh.length) playChatworkChime();
          }
          seenIds.current = new Set(list.map((m) => m.message_id));
          setMessages(list);
        })
        .catch((e) => {
          setMessages((m) => m || []);
          onError?.(e);
        }),
    [roomId, onError, me?.accountId]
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
  const insertAtCursor = (snippet) => {
    const el = inputRef.current;
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const next = text.slice(0, start) + snippet + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = start + snippet.length;
    });
  };
  const pickEmoji = async (e, code) => {
    // Like Chatwork: ⌘/Ctrl + click sends the emoticon right away.
    if (e.metaKey || e.ctrlKey) {
      setEmojiOpen(false);
      setSendError("");
      try {
        await sendChatworkMessage(roomId, code);
        stickToBottom.current = true;
        await loadMessages();
      } catch (err) {
        sendFailed(err);
      }
      return;
    }
    setEmojiOpen(false);
    insertAtCursor(code);
  };
  const addFiles = (list) => {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    const tooBig = picked.filter((f) => f.size > CHATWORK_MAX_FILE_BYTES);
    const ok = picked.filter((f) => f.size <= CHATWORK_MAX_FILE_BYTES);
    setSendError(tooBig.length ? (isJa ? `5MBを超えるファイルは送れません：${tooBig.map((f) => f.name).join("、")}` : `Files over 5 MB can't be sent: ${tooBig.map((f) => f.name).join(", ")}`) : "");
    setFiles((cur) => [...cur, ...ok].slice(0, 10));
    inputRef.current?.focus();
  };
  async function attachScreenshot() {
    setAttachOpen(false);
    setCapturing(true);
    try {
      const file = await captureCurrentPage();
      addFiles([file]);
    } catch (e) {
      setSendError(isJa ? `スクリーンショットを撮れませんでした：${e.message}` : `Couldn't take the screenshot: ${e.message}`);
    } finally {
      setCapturing(false);
    }
  }
  const reply = (m) => insert(`[rp aid=${m.account.account_id} to=${roomId}-${m.message_id}]${m.account.name}${isJa ? "さん" : ""}\n`);
  const quote = (m) => insert(`[qt][qtmeta aid=${m.account.account_id} time=${m.send_time}]${m.body}[/qt]\n`);
  const mention = (p) => insert(`[To:${p.account_id}]${p.name}${isJa ? "さん" : ""}\n`);

  const sendFailed = (e) => {
    setSendError(
      e.code === "rate_limited"
        ? isJa ? "送信が多すぎます。少し待ってから送ってください。" : "Too many messages — wait a few seconds and send again."
        : e.code === "too_large" ? (isJa ? "5MBを超えるファイルは送れません" : "Files over 5 MB can't be sent") : e.message
    );
    onError?.(e);
  };

  async function send() {
    const body = text.trim();
    if ((!body && !files.length) || sending) return;
    setSending(true);
    setEmojiOpen(false);
    setSendError("");
    try {
      if (files.length) {
        // One upload per file (Chatwork's API); the typed text goes with the first file.
        const queue = [...files];
        for (let i = 0; i < queue.length; i += 1) {
          await uploadChatworkFile(roomId, queue[i], i === 0 ? body : "");
          setFiles((cur) => cur.filter((f) => f !== queue[i]));
        }
      } else {
        await sendChatworkMessage(roomId, body);
      }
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

  async function saveEdit() {
    if (!editing || busyId) return;
    const body = editing.text.trim();
    const original = (messages || []).find((m) => m.message_id === editing.id)?.body;
    if (!body || body === original?.trim()) {
      setEditing(null);
      return;
    }
    setBusyId(editing.id);
    setSendError("");
    try {
      await editChatworkMessage(roomId, editing.id, body);
      setEditing(null);
      await loadMessages();
    } catch (e) {
      sendFailed(e);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteMessage(id) {
    if (busyId) return;
    setBusyId(id);
    setSendError("");
    try {
      await deleteChatworkMessage(roomId, id);
      setConfirmDelete(null);
      await loadMessages();
    } catch (e) {
      sendFailed(e);
    } finally {
      setBusyId(null);
    }
  }

  // Chatwork marks this message and every later one unread; then we leave the chat so it is not read again at once.
  async function markUnread(id) {
    if (busyId) return;
    setBusyId(id);
    setSendError("");
    try {
      const counts = await markChatworkUnread(roomId, id);
      lastMarked.current = null;
      onUnread?.(roomId, counts);
    } catch (e) {
      sendFailed(e);
      setBusyId(null);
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

  // Preview set: every picture/PDF/video in the sender's group of messages, browsable with ←/→. Files load when shown.
  const [preview, setPreview] = useState(null); // { items: [{ fileId, name, kind, url? }], index }
  const groupStarts = useMemo(() => {
    const starts = [];
    (messages || []).forEach((m, i) => {
      const prev = messages[i - 1];
      const same = prev && dayKey(prev.send_time) === dayKey(m.send_time) && prev.account.account_id === m.account.account_id && m.send_time - prev.send_time < 300;
      starts.push(same ? starts[i - 1] : i);
    });
    return starts;
  }, [messages]);
  // PCE / DXF: drawn in freyaAdmin2's NC program viewer (same one as the PCE files workspace).
  const [cad, setCad] = useState(null); // { name, kind, points?, subtitle?, error? }
  const openCad = useCallback(
    async (p) => {
      setCad({ name: p.name, kind: p.kind });
      try {
        const buf = await (await fetch(p.url)).arrayBuffer();
        if (p.kind === "pce") {
          const r = parsePce(buf);
          setCad((c) => c && { ...c, points: r.points, subtitle: isJa ? `PCE ・ ${r.points.length.toLocaleString()} ポイント` : `PCE · ${r.points.length.toLocaleString()} points` });
        } else {
          const r = parseDxf(decodeDxf(buf));
          const skipped = Object.entries(r.skipped).map(([k, n]) => `${k} ${n}`).join(", ");
          const parts = [
            `DXF ・ ${r.entityCount.toLocaleString()} ${isJa ? "図形" : "shapes"}`,
            `${isJa ? "レイヤー" : "layers"} ${r.layers.length}`,
            skipped && (isJa ? `表示しない: ${skipped}` : `not drawn: ${skipped}`),
            r.truncated && (isJa ? "大きすぎるため一部のみ表示" : "too large — partly drawn"),
          ].filter(Boolean);
          setCad((c) => c && { ...c, points: r.points, subtitle: parts.join(" ・ ") });
        }
      } catch (e) {
        setCad((c) => c && { ...c, error: (isJa ? "このファイルは表示できません：" : "Can't draw this file: ") + e.message });
      }
    },
    [isJa]
  );
  const openPreview = useCallback(
    (msgIndex, p) => {
      if (isCadKind(p.kind)) {
        openCad(p);
        return;
      }
      const start = groupStarts[msgIndex] ?? msgIndex;
      const items = [];
      for (let j = start; j < messages.length && groupStarts[j] === start; j += 1) items.push(...previewableFiles(messages[j].body));
      let index = items.findIndex((it) => String(it.fileId) === String(p.fileId));
      if (index < 0) {
        items.splice(0, items.length, { fileId: p.fileId, name: p.name, kind: p.kind });
        index = 0;
      }
      items[index] = { ...items[index], url: p.url };
      setPreview({ items, index });
    },
    [groupStarts, messages, openCad]
  );
  const navigatePreview = useCallback(
    (delta) => {
      setPreview((cur) => {
        if (!cur) return cur;
        const index = Math.min(Math.max(cur.index + delta, 0), cur.items.length - 1);
        const it = cur.items[index];
        if (!it.url && !it.loading) {
          fetchChatworkFileUrl(roomId, it.fileId).then(
            (url) => setPreview((c) => c && { ...c, items: c.items.map((x) => (x.fileId === it.fileId ? { ...x, url, loading: false } : x)) }),
            () => setPreview((c) => c && { ...c, items: c.items.map((x) => (x.fileId === it.fileId ? { ...x, failed: true, loading: false } : x)) })
          );
          const items = cur.items.map((x, k) => (k === index ? { ...x, loading: true } : x));
          return { items, index };
        }
        return { ...cur, index };
      });
    },
    [roomId]
  );
  const [profile, setProfile] = useState(null); // { person, anchor }
  const [translate, setTranslate] = useState(readTranslate); // { code, until } | null
  const translateTo = translate?.code || ""; // "" = off
  // Switches itself off when the hour is up.
  useEffect(() => {
    if (!translate) return undefined;
    const t = setTimeout(() => setTranslate(readTranslate()), Math.max(0, translate.until - Date.now()) + 500);
    return () => clearTimeout(t);
  }, [translate]);
  const [langMenu, setLangMenu] = useState(false);
  const langMenuRef = useRef(null);
  useEffect(() => {
    if (!langMenu) return undefined;
    const onDown = (e) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target)) setLangMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [langMenu]);
  const chooseLang = (code) => {
    setTranslate(writeTranslate(code));
    setLangMenu(false);
  };
  const openProfile = (account, e) => {
    const member = members.find((p) => String(p.account_id) === String(account.account_id));
    setProfile({ person: { ...account, ...member }, anchor: e.currentTarget.getBoundingClientRect() });
  };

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
        <div ref={langMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setLangMenu((v) => !v)}
            title={
              translate
                ? (() => {
                    const at = new Date(translate.until).toLocaleTimeString(isJa ? "ja-JP" : "en-US", { hour: "2-digit", minute: "2-digit" });
                    return isJa ? `翻訳中（${at}に自動オフ）` : `Translating (turns off at ${at})`;
                  })()
                : isJa ? "翻訳" : "Translate"
            }
            aria-label={isJa ? "翻訳" : "Translate"}
            aria-expanded={langMenu}
            className={`flex h-8 items-center gap-1 rounded-[6px] px-1.5 text-[12px] font-bold ${translateTo ? "bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>translate</span>
            {translateTo && <span>{translateTo.split("-")[0].toUpperCase()}</span>}
          </button>
          {langMenu && (
            <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-[210px] overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface-raised)] py-1 shadow-[var(--shadow-2)]">
              <p className="px-3 pb-1 pt-1.5 text-[11px] leading-snug text-[var(--text-muted)]">
                {isJa ? "画面に表示されたメッセージだけを翻訳します。1時間後、またはタブを閉じると自動でオフになります" : "Only messages you scroll to are translated. Turns itself off after 1 hour or when you close the tab"}
              </p>
              {TRANSLATE_LANGS.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={translateTo === l.code}
                  onClick={() => chooseLang(l.code)}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[13px] hover:bg-[var(--surface-hover)] ${translateTo === l.code ? "font-bold text-[var(--freya-blue)]" : "text-[var(--cw-text)]"}`}
                >
                  {l.label}
                  {translateTo === l.code && <span className="material-symbols-outlined" style={{ fontSize: 16 }}>check</span>}
                </button>
              ))}
              {translateTo && (
                <button type="button" role="menuitem" onClick={() => chooseLang("")} className="mt-1 flex w-full items-center gap-1.5 border-t border-[var(--border)] px-3 py-2 text-left text-[12.5px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]">
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>translate_off</span>
                  {isJa ? "翻訳をオフ" : "Turn translation off"}
                </button>
              )}
            </div>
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
              const forMe = !mine && isForMe(m.body, me?.accountId);
              const fileOnly = isFileOnlyBody(m.body);
              const deleted = m.body === "[deleted]"; // Chatwork keeps deleted messages with this body
              return (
                <li key={m.message_id}>
                  {newDay && (
                    <div className="my-3 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      <span className="h-px flex-1 bg-[var(--border)]" />
                      {dayLabel(m.send_time, isJa)}
                      <span className="h-px flex-1 bg-[var(--border)]" />
                    </div>
                  )}
                  <div className={`group relative flex gap-2.5 ${grouped ? "" : "pt-2.5"} ${!grouped && !newDay && prev ? "cw-row--new-sender" : ""} ${forMe ? "cw-row--for-me" : ""}`}>
                    <div className="w-8 flex-shrink-0">
                      {!grouped && (
                        <button type="button" onClick={(e) => openProfile(m.account, e)} aria-label={m.account.name} className="block rounded-full hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)]">
                          <Avatar src={m.account.avatar_image_url} name={m.account.name} size={32} />
                        </button>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      {!grouped && (
                        <div className="mb-0.5 flex items-baseline gap-2">
                          <button type="button" onClick={(e) => openProfile(m.account, e)} className="truncate text-left text-[12.5px] font-bold text-[var(--cw-text)] hover:underline">{m.account.name}</button>
                          <span className="flex-shrink-0 text-[11.5px] text-[var(--text-muted)]">{clock(m.send_time)}</span>
                        </div>
                      )}
                      <div className="relative flex items-start">
                        {deleted ? (
                          <div className="flex items-center gap-1 py-0.5 text-[12.5px] italic text-[var(--text-muted)]">
                            <span className="material-symbols-outlined not-italic" style={{ fontSize: 15 }}>block</span>
                            {isJa ? "このメッセージは削除されました" : "Message deleted"}
                          </div>
                        ) : editing?.id === m.message_id ? (
                          <div className="min-w-0 flex-1 pr-1">
                            <textarea
                              autoFocus
                              value={editing.text}
                              onChange={(e) => setEditing((ed) => ed && { ...ed, text: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  e.stopPropagation();
                                  setEditing(null);
                                } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  saveEdit();
                                }
                              }}
                              rows={Math.min(10, Math.max(2, editing.text.split("\n").length))}
                              className="w-full resize-y rounded-[8px] border border-[var(--freya-blue)] bg-[var(--surface)] px-2.5 py-1.5 text-[13.5px] leading-[1.55] text-[var(--cw-text)] outline-none"
                            />
                            <div className="mt-1 flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                              <button type="button" onClick={saveEdit} disabled={busyId === m.message_id} className="rounded-[6px] bg-[var(--freya-blue)] px-2.5 py-1 font-semibold text-white hover:bg-[var(--freya-blue-hover)] disabled:opacity-60">
                                {busyId === m.message_id ? (isJa ? "保存中…" : "Saving…") : isJa ? "保存" : "Save"}
                              </button>
                              <button type="button" onClick={() => setEditing(null)} className="rounded-[6px] border border-[var(--border)] px-2.5 py-1 font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]">
                                {isJa ? "キャンセル" : "Cancel"}
                              </button>
                              <span>{isJa ? "Enterで保存・Escでキャンセル" : "Enter to save · Esc to cancel"}</span>
                            </div>
                          </div>
                        ) : (
                        <div lang="ja" className={fileOnly ? "min-w-0 max-w-full whitespace-pre-wrap break-words" : `cw-bubble ${mine ? "cw-bubble--mine" : ""} min-w-0 max-w-full whitespace-pre-wrap break-words rounded-[16px] px-3.5 py-2 ${grouped ? "rounded-tl-[6px]" : ""}`}>
                          <ChatworkBody body={m.body} isJa={isJa} nameOf={nameOf} timeOf={timeOf} onOpenFile={openFile} roomId={roomId} onPreviewFile={(p) => openPreview(i, p)} />
                          {m.update_time > 0 && <span className="ml-1 text-[11px] text-[var(--text-muted)]">{isJa ? "（編集済）" : "(edited)"}</span>}
                        </div>
                        )}
                        {/* Floats over the bottom-right edge of the message so the bubble can use the full width. */}
                        <div className={`absolute bottom-0 right-1 z-[1] translate-y-1/2 flex gap-0.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-raised)] p-0.5 shadow-[var(--shadow-1)] group-hover:visible focus-within:visible ${quickFor === m.message_id || confirmDelete === m.message_id ? "visible" : "invisible"} ${editing?.id === m.message_id || deleted ? "hidden" : ""}`}>
                          {room.role !== "readonly" && (
                            <button
                              type="button"
                              onClick={() => setQuickFor((id) => (id === m.message_id ? null : m.message_id))}
                              title={isJa ? "クイック返信" : "Quick reply"}
                              className={`${quickFor === m.message_id ? "bg-[var(--freya-blue-subtle)] !text-[var(--freya-blue)] " : ""}flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]`}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>add_reaction</span>
                            </button>
                          )}
                          <button type="button" onClick={() => reply(m)} title={isJa ? "返信" : "Reply"} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">
                            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>reply</span>
                          </button>
                          <button type="button" onClick={() => quote(m)} title={isJa ? "引用" : "Quote"} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">
                            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>format_quote</span>
                          </button>
                          {mine && room.role !== "readonly" && !fileOnly && (
                            <button type="button" onClick={() => { setConfirmDelete(null); setEditing({ id: m.message_id, text: m.body }); }} title={isJa ? "編集" : "Edit"} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]">
                              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>edit</span>
                            </button>
                          )}
                          {mine && room.role !== "readonly" && (
                            <button type="button" onClick={() => setConfirmDelete((id) => (id === m.message_id ? null : m.message_id))} title={isJa ? "削除" : "Delete"} className={`${confirmDelete === m.message_id ? "bg-[var(--surface-hover)] !text-[var(--status-defect)] " : ""}flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--status-defect)]`}>
                              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>delete</span>
                            </button>
                          )}
                          {!mine && (
                            <button type="button" onClick={() => markUnread(m.message_id)} disabled={busyId === m.message_id} title={isJa ? "ここから未読にする" : "Mark unread from here"} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50">
                              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>mark_chat_unread</span>
                            </button>
                          )}
                          <a
                            href={chatworkMessageUrl(roomId, m.message_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={isJa ? "Chatworkで開く（リアクションなど）" : "Open in Chatwork (to react, etc.)"}
                            className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>open_in_new</span>
                          </a>
                        </div>
                      </div>
                      {confirmDelete === m.message_id && (
                        <div role="alertdialog" className="mt-5 flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--status-defect)] bg-[var(--surface)] px-2.5 py-1.5 text-[12.5px] text-[var(--cw-text)]">
                          <span className="font-semibold">{isJa ? "このメッセージを削除しますか？全員のChatworkから消え、元に戻せません。" : "Delete this message? It's removed for everyone in Chatwork and can't be undone."}</span>
                          <span className="ml-auto flex gap-1.5">
                            <button type="button" onClick={() => deleteMessage(m.message_id)} disabled={busyId === m.message_id} className="rounded-[6px] bg-[var(--status-defect)] px-2.5 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-60">
                              {busyId === m.message_id ? (isJa ? "削除中…" : "Deleting…") : isJa ? "削除" : "Delete"}
                            </button>
                            <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-[6px] border border-[var(--border)] px-2.5 py-1 font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]">
                              {isJa ? "キャンセル" : "Cancel"}
                            </button>
                          </span>
                        </div>
                      )}
                      {translateTo && !fileOnly && editing?.id !== m.message_id && <ChatworkTranslation messageId={m.message_id} body={m.body} target={translateTo} isJa={isJa} />}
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
        <div
          ref={composerRef}
          className={`relative border-t px-3 pb-3 pt-2 ${dragOver ? "border-[var(--freya-blue)] bg-[var(--freya-blue-subtle)]" : "border-[var(--border)]"}`}
          onDragOver={(e) => {
            if (!e.dataTransfer?.types?.includes("Files")) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
          }}
          onDrop={(e) => {
            if (!e.dataTransfer?.files?.length) return;
            e.preventDefault();
            setDragOver(false);
            addFiles(e.dataTransfer.files);
          }}
        >
          {emojiOpen && (
            <div className="absolute bottom-full left-3 mb-1 w-[300px] overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface-raised)] shadow-[var(--shadow-2)]">
              <div className="grid grid-cols-7 gap-0.5 p-2">
                {EMOTICON_LIST.map((x) => (
                  <button
                    key={x.code}
                    type="button"
                    title={x.code}
                    onClick={(e) => pickEmoji(e, x.code)}
                    className="flex h-9 w-9 items-center justify-center rounded-[6px] text-[20px] leading-none transition hover:bg-[var(--surface-hover)] hover:scale-110"
                  >
                    {x.emoji}
                  </button>
                ))}
              </div>
              <div className="border-t border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-center text-[11.5px] text-[var(--text-muted)]">
                {isJa ? "⌘ / Ctrl + クリックですぐ送信" : "⌘ / Ctrl + click to send right away"}
              </div>
            </div>
          )}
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
              onClick={() => {
                setToOpen((v) => !v);
                setEmojiOpen(false);
              }}
              disabled={others.length === 0}
              className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-40 ${toOpen ? "bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>alternate_email</span>
              To
            </button>
            <button
              type="button"
              onClick={() => {
                setEmojiOpen((v) => !v);
                setToOpen(false);
              }}
              title={isJa ? "絵文字" : "Emoticons"}
              aria-label={isJa ? "絵文字" : "Emoticons"}
              className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-40 ${emojiOpen ? "bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>sentiment_satisfied</span>
            </button>
            <span className="relative">
              <button
                type="button"
                onClick={() => {
                  setAttachOpen((v) => !v);
                  setEmojiOpen(false);
                  setToOpen(false);
                }}
                disabled={capturing}
                title={isJa ? "添付" : "Attach"}
                aria-label={isJa ? "添付" : "Attach"}
                aria-expanded={attachOpen}
                className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-60 ${attachOpen ? "bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
              >
                <span className={`material-symbols-outlined ${capturing ? "animate-spin" : ""}`} style={{ fontSize: 18 }}>{capturing ? "progress_activity" : "attach_file"}</span>
                {capturing && <span>{isJa ? "撮影中…" : "Capturing…"}</span>}
              </button>
              {attachOpen && (
                <span role="menu" className="absolute bottom-full left-0 z-10 mb-1 flex w-[230px] flex-col rounded-[10px] border border-[var(--border)] bg-[var(--surface-raised)] p-1 shadow-[var(--shadow-2)]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAttachOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-[13px] font-semibold text-[var(--cw-text)] hover:bg-[var(--surface-hover)]"
                  >
                    <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 19 }}>upload_file</span>
                    <span>
                      {isJa ? "ファイルを選択" : "Upload a file"}
                      <span className="block text-[11px] font-normal text-[var(--text-muted)]">{isJa ? "5MBまで" : "Up to 5 MB"}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={attachScreenshot}
                    className="flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-[13px] font-semibold text-[var(--cw-text)] hover:bg-[var(--surface-hover)]"
                  >
                    <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 19 }}>screenshot_monitor</span>
                    <span>
                      {isJa ? "この画面のスクリーンショット" : "Screenshot this page"}
                      <span className="block text-[11px] font-normal text-[var(--text-muted)]">{isJa ? "チャット欄を除いて自動で添付" : "Attached automatically, chat panel left out"}</span>
                    </span>
                  </button>
                </span>
              )}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {files.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex max-w-full items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] py-1 pl-2 pr-1 text-[12px]">
                  <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 16 }}>{f.type.startsWith("image/") ? "image" : "description"}</span>
                  <span className="min-w-0 max-w-[180px] truncate font-semibold text-[var(--text-primary)]">{f.name}</span>
                  <span className="flex-shrink-0 text-[var(--text-muted)]">{fmtSize(f.size)}</span>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setFiles((cur) => cur.filter((x) => x !== f))}
                    aria-label={isJa ? "外す" : "Remove"}
                    className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 focus-within:border-[var(--freya-blue)]">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                if (e.clipboardData?.files?.length) {
                  e.preventDefault();
                  addFiles(e.clipboardData.files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
                if (e.key === "Escape" && (toOpen || emojiOpen)) {
                  e.preventDefault();
                  setToOpen(false);
                  setEmojiOpen(false);
                }
              }}
              rows={1}
              maxLength={65535}
              placeholder={isJa ? "メッセージを入力…（Shift+Enterで改行）" : "Write a message… (Shift+Enter for a new line)"}
              className="max-h-40 min-h-[28px] flex-1 resize-none bg-transparent py-1 text-[13.5px] text-[var(--cw-text)] placeholder:text-[var(--text-muted)] focus:outline-none"
              style={{ fieldSizing: "content" }}
            />
            <button
              type="button"
              onClick={send}
              disabled={(!text.trim() && !files.length) || sending}
              aria-label={isJa ? "送信" : "Send"}
              className="mb-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--freya-blue)] hover:bg-[var(--freya-blue-subtle)] disabled:opacity-40"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 20 }}>send</span>
            </button>
          </div>
          {sending && files.length > 0 && (
            <p className="mt-1.5 pl-1 text-[12px] text-[var(--text-muted)]">{isJa ? "アップロード中…" : "Uploading…"}</p>
          )}
          {sendError && <p className="mt-1.5 pl-1 text-[12px] font-semibold text-[var(--status-defect)]">{sendError}</p>}
        </div>
      )}
      {profile && (() => {
        const { person } = profile;
        const isMe = String(person.account_id) === String(me?.accountId);
        const direct = isMe ? null : findDirectRoom?.(person.name);
        const isMember = members.some((p) => String(p.account_id) === String(person.account_id));
        return (
          <ChatworkProfileCard
            person={person}
            anchor={profile.anchor}
            isJa={isJa}
            isMe={isMe}
            directRoom={direct}
            onDirect={() => {
              setProfile(null);
              if (direct) onOpenRoom?.(direct.room_id);
            }}
            onMention={isMember && room.role !== "readonly" ? () => {
              setProfile(null);
              mention(person);
            } : undefined}
            onClose={() => setProfile(null)}
          />
        );
      })()}
      {cad && (
        <ScnaNcPreviewModal
          title={cad.name}
          subtitle={cad.subtitle || ""}
          points={cad.points || null}
          loading={!cad.points && !cad.error}
          error={cad.error}
          initial={cad.kind === "dxf" ? { numbers: false, arrows: false, penUp: false, table: false } : undefined}
          onClose={() => setCad(null)}
        />
      )}
      {preview && (
        <SensorDevicePhotoPreviewModal
          preview={{
            images: preview.items.map((it) => ({
              url: it.url || (it.failed ? previewPlaceholder(isJa ? "プレビューできません（ダウンロードしてください）" : "Can't preview — download it instead") : previewPlaceholder(isJa ? "読み込み中…" : "Loading…")),
              label: it.name,
              kind: it.url ? it.kind : "image",
            })),
            activeIndex: preview.index,
            displayName: preview.items[preview.index]?.name || "",
            eyebrow: isJa ? "Chatwork 添付ファイル" : "Chatwork attachment",
            subtitle: room?.name || "",
          }}
          onNavigate={navigatePreview}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

