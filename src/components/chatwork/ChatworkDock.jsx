import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import useEscapeClose from "../../hooks/useEscapeClose";
import {
  chatworkSessionToken,
  disconnectChatwork,
  fetchChatworkConfig,
  fetchChatworkConnection,
  fetchChatworkRooms,
  fetchChatworkStatus,
  startChatworkConnect,
} from "../../services/chatworkApi";
import ChatworkRoom from "./ChatworkRoom";
import { Avatar } from "./chatworkShared";
import { relativeTime, usePoll } from "./chatworkUtils";
import { isChatworkSoundOn, playChatworkChime, setChatworkSoundOn } from "./chatworkSound";
import { setAttention, useAttention } from "../../utils/attention";
import "./chatwork.css";

const STATUS_POLL_CLOSED_MS = 15 * 1000; // ~20 calls per 5 min per person (Chatwork allows 300)
const STATUS_POLL_OPEN_MS = 15 * 1000;
const ROOMS_POLL_MS = 20 * 1000;
const STATUS_POLL_HIDDEN_MS = 2 * 60 * 1000; // freyaAdmin on another tab / minimized: still chime + pulse
const OPEN_KEY = "chatwork.panel";
const CHATWORK_ICON = `${import.meta.env.BASE_URL}chatwork-icon.png`; // official app icon (public/)

function readPanel() {
  try {
    return JSON.parse(sessionStorage.getItem(OPEN_KEY) || "{}");
  } catch {
    return {};
  }
}

/**
 * Chatwork bubble (bottom right) + side panel. Each admin connects their own Chatwork account once;
 * the server keeps the connection, so it survives reloads. Hidden until the server is set up.
 */
export default function ChatworkDock({ onSignOut }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const [configured, setConfigured] = useState(false);
  const [open, setOpen] = useState(() => Boolean(readPanel().open));
  const [roomId, setRoomId] = useState(() => readPanel().roomId || null);
  const [conn, setConn] = useState(null); // { connected, account } | null while loading
  const [connError, setConnError] = useState(""); // "no_session" | "not_configured" | message
  const [status, setStatus] = useState(null);
  const [rooms, setRooms] = useState(null);
  const [roomsError, setRoomsError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all"); // all | unread | mention
  const [connecting, setConnecting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(isChatworkSoundOn);
  const lastUnread = useRef(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  const pulse = useAttention("chatwork");
  const popupTimer = useRef(null);
  const hasSession = Boolean(chatworkSessionToken());

  useEffect(() => {
    sessionStorage.setItem(OPEN_KEY, JSON.stringify({ open, roomId }));
  }, [open, roomId]);

  useEffect(() => {
    fetchChatworkConfig()
      .then((c) => setConfigured(Boolean(c.configured)))
      .catch(() => setConfigured(false));
  }, []);

  const handleError = useCallback((e) => {
    if (e?.code === "not_connected") {
      setConn({ connected: false, account: null });
      setStatus(null);
      setRooms(null);
    } else if (e?.code === "no_session" || e?.code === "not_configured") {
      setConnError(e.code);
    }
  }, []);

  const loadConnection = useCallback(
    () =>
      fetchChatworkConnection()
        .then((c) => {
          setConn(c);
          setConnError("");
        })
        .catch((e) => {
          setConn({ connected: false, account: null });
          setConnError(e.code || e.message);
        }),
    []
  );
  useEffect(() => {
    if (configured && hasSession) loadConnection();
  }, [configured, hasSession, loadConnection]);

  const connected = Boolean(conn?.connected);
  const loadStatus = useCallback(
    () =>
      fetchChatworkStatus()
        .then((s) => {
          // Chime when the unread count goes up (new message somewhere), not on the first check.
          if (lastUnread.current !== null && s.unread_num > lastUnread.current) {
            playChatworkChime();
            if (!openRef.current) setAttention("chatwork", true); // pulse the bubble until it is pressed
          }
          lastUnread.current = s.unread_num;
          setStatus(s);
        })
        .catch(handleError),
    [handleError]
  );
  usePoll(loadStatus, open ? STATUS_POLL_OPEN_MS : STATUS_POLL_CLOSED_MS, configured && connected, { hiddenMs: STATUS_POLL_HIDDEN_MS });

  const loadRooms = useCallback(
    () =>
      fetchChatworkRooms()
        .then((r) => {
          setRooms(r);
          setRoomsError("");
        })
        .catch((e) => {
          handleError(e);
          setRoomsError(e.message);
        }),
    [handleError]
  );
  usePoll(loadRooms, ROOMS_POLL_MS, configured && connected && open);

  useEffect(() => () => clearInterval(popupTimer.current), []);

  // Chatwork's API (with our scopes) has no "direct chat with account X" lookup; a direct chat is named after the other person.
  const findDirectRoom = useCallback(
    (name) => {
      const key = String(name || "").replace(/\s+/g, "");
      return key ? (rooms || []).find((r) => r.type === "direct" && String(r.name || "").replace(/\s+/g, "") === key) || null : null;
    },
    [rooms]
  );

  useEscapeClose(() => {
    if (menuOpen) setMenuOpen(false);
    else if (roomId) setRoomId(null);
    else setOpen(false);
  }, open);

  async function connect() {
    // Open the window inside the click, then point it at Chatwork (popup blockers allow only that).
    const w = window.open("", "chatwork-connect", "width=560,height=720");
    setConnecting(true);
    try {
      const { url } = await startChatworkConnect();
      if (w) w.location.href = url;
      else window.location.href = url;
      // Watch the server rather than the window: some login pages cut the link to the opener.
      clearInterval(popupTimer.current);
      const started = Date.now();
      popupTimer.current = setInterval(async () => {
        const c = await fetchChatworkConnection().catch(() => null);
        if (c?.connected) {
          clearInterval(popupTimer.current);
          setConn(c);
          setConnError("");
          setConnecting(false);
        } else if (Date.now() - started > 10 * 60 * 1000) {
          clearInterval(popupTimer.current);
          setConnecting(false);
        }
      }, 2000);
    } catch (e) {
      w?.close();
      setConnecting(false);
      setConnError(e.code || e.message);
    }
  }

  function cancelConnect() {
    clearInterval(popupTimer.current);
    setConnecting(false);
  }

  async function disconnect() {
    setMenuOpen(false);
    try {
      await disconnectChatwork();
    } catch {
      /* the next check shows the real state */
    }
    setConn({ connected: false, account: null });
    setStatus(null);
    setRooms(null);
    setRoomId(null);
  }

  // After "mark unread": back to the list (staying in the chat would mark it read again), no chime for our own change.
  const onRoomUnread = useCallback(
    (id, counts) => {
      setRoomId(null);
      setRooms((rs) => rs && rs.map((r) => (r.room_id === id ? { ...r, unread_num: counts?.unreadNum ?? r.unread_num, mention_num: counts?.mentionNum ?? r.mention_num } : r)));
      fetchChatworkStatus()
        .then((s) => {
          lastUnread.current = s.unread_num;
          setStatus(s);
        })
        .catch(handleError);
      loadRooms();
    },
    [handleError, loadRooms]
  );
  const onRoomRead = useCallback(
    (id) => {
      setRooms((rs) => rs && rs.map((r) => (r.room_id === id ? { ...r, unread_num: 0, mention_num: 0 } : r)));
      loadStatus();
    },
    [loadStatus]
  );

  const sortedRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rooms || [])
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .filter((r) => (filter === "unread" ? r.unread_num > 0 : filter === "mention" ? r.mention_num > 0 : true))
      .sort((a, b) => Number(b.sticky) - Number(a.sticky) || b.last_update_time - a.last_update_time);
  }, [rooms, query, filter]);
  const openRoom = rooms?.find((r) => r.room_id === roomId) || null;

  if (!configured) return null;

  const unread = status?.unread_num || 0;
  const badge = unread > 99 ? "99+" : String(unread);

  const filters = [
    { key: "all", label: isJa ? "すべて" : "All" },
    { key: "unread", label: isJa ? "未読" : "Unread", n: status?.unread_room_num },
    { key: "mention", label: isJa ? "自分宛" : "To me", n: status?.mention_room_num },
  ];

  const problem = hasSession ? connError : "no_session";
  let body;
  if (problem === "no_session") {
    body = (
      <EmptyState icon="lock" title={isJa ? "もう一度サインインしてください" : "Please sign in again"}>
        {isJa ? "Chatworkを使うには、一度サインアウトしてもう一度サインインしてください。" : "To use Chatwork here, sign out of freyaAdmin and sign back in once."}
        <button type="button" onClick={onSignOut} className="freya-btn-secondary mt-4">
          <span className="material-symbols-outlined" style={{ fontSize: 18 }}>logout</span>
          {isJa ? "サインアウト" : "Sign out"}
        </button>
      </EmptyState>
    );
  } else if (problem === "not_configured") {
    body = <EmptyState icon="settings" title={isJa ? "Chatworkはまだ設定されていません" : "Chatwork isn't set up yet"}>{isJa ? "管理者がサーバーの設定を終えると使えるようになります。" : "It will work once the server is set up."}</EmptyState>;
  } else if (!conn) {
    body = <div className="m-4 h-24 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />;
  } else if (!connected) {
    body = (
      <EmptyState icon="forum" title={isJa ? "Chatworkに接続" : "Connect your Chatwork"}>
        {isJa
          ? "自分のChatworkアカウントでログインすると、ここでチャットを読んだり送ったりできます。接続は保存されるので、毎回ログインする必要はありません。"
          : "Log in with your own Chatwork account to read and send chats here. The connection is saved, so you won't need to log in again on every reload."}
        <button type="button" onClick={connect} disabled={connecting} className="freya-btn-primary mt-4 disabled:opacity-60">
          <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{connecting ? "hourglass_top" : "link"}</span>
          {connecting ? (isJa ? "Chatworkでログイン中…" : "Waiting for Chatwork…") : isJa ? "Chatworkでログイン" : "Log in with Chatwork"}
        </button>
        {connecting && (
          <p className="mt-2 text-[11.5px] text-[var(--text-muted)]">
            {isJa ? "開いたウィンドウでログインして「許可」を押してください。" : "Log in and press Allow in the window that opened."}{" "}
            <button type="button" onClick={cancelConnect} className="font-semibold text-[var(--freya-blue)] hover:underline">
              {isJa ? "キャンセル" : "Cancel"}
            </button>
          </p>
        )}
        {connError && connError !== "no_session" && connError !== "not_configured" && (
          <p className="mt-2 text-[12px] font-semibold text-[var(--status-defect)]">{connError}</p>
        )}
      </EmptyState>
    );
  } else if (roomId) {
    body = openRoom ? (
      <ChatworkRoom key={roomId} room={openRoom} me={conn.account} isJa={isJa} active={open} onBack={() => setRoomId(null)} onRead={onRoomRead} onUnread={onRoomUnread} onError={handleError} findDirectRoom={findDirectRoom} onOpenRoom={setRoomId} />
    ) : rooms ? (
      <EmptyState icon="search_off" title={isJa ? "チャットが見つかりません" : "Chat not found"}>
        <button type="button" onClick={() => setRoomId(null)} className="freya-btn-secondary mt-3">{isJa ? "一覧に戻る" : "Back to chats"}</button>
      </EmptyState>
    ) : (
      <div className="m-4 h-24 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
    );
  } else {
    body = (
      <div className="flex h-full min-h-0 flex-col">
        <div className="space-y-2.5 border-b border-[var(--border)] px-4 pb-3 pt-3">
          <div className="relative">
            <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" style={{ fontSize: 18 }}>search</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isJa ? "チャットを検索" : "Search chats"}
              className="w-full rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] py-1.5 pl-9 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:border-[var(--freya-blue)] focus:bg-[var(--surface)]"
            />
          </div>
          <div className="flex gap-1.5">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold transition ${
                  filter === f.key
                    ? "border-[var(--freya-blue)] bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]"
                    : "border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {f.label}
                {f.n > 0 && <span className="freya-tabular text-[11px] opacity-80">{f.n}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {rooms === null ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
              ))}
            </div>
          ) : sortedRooms.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-[var(--text-muted)]">
              {roomsError || (isJa ? "該当するチャットはありません" : "No chats here")}
            </p>
          ) : (
            <ul>
              {sortedRooms.map((r) => (
                <li key={r.room_id}>
                  <button type="button" onClick={() => setRoomId(r.room_id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-hover)]">
                    <Avatar src={r.icon_path} name={r.name} size={38} square={r.type === "group"} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className={`truncate text-[13.5px] ${r.unread_num ? "font-bold text-[var(--cw-text)]" : "text-[var(--cw-text)]"}`}>{r.name}</span>
                        {r.sticky && <span className="material-symbols-outlined flex-shrink-0 text-[var(--text-muted)]" style={{ fontSize: 14 }}>push_pin</span>}
                      </span>
                      <span className="block text-[12px] text-[var(--text-muted)]">
                        {r.type === "my" ? (isJa ? "マイチャット" : "My chat") : r.type === "direct" ? (isJa ? "個人チャット" : "Direct") : isJa ? "グループ" : "Group"}
                        {" · "}
                        {relativeTime(r.last_update_time, isJa)}
                      </span>
                    </span>
                    <span className="flex flex-shrink-0 items-center gap-1">
                      {r.mention_num > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--status-defect)] px-1.5 text-[11px] font-bold text-white">@</span>
                      )}
                      {r.unread_num > 0 && (
                        <span className="freya-tabular flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--freya-blue)] px-1.5 text-[11px] font-bold text-white">
                          {r.unread_num > 99 ? "99+" : r.unread_num}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => {
            setAttention("chatwork", false);
            setOpen(true);
          }}
          aria-label={isJa ? `Chatwork（未読 ${unread}件）` : `Chatwork (${unread} unread)`}
          title="Chatwork"
          className="chatwork-bubble fixed bottom-5 right-5 z-[45] flex h-14 w-14 items-center justify-center rounded-full border border-[var(--border)] bg-white shadow-[var(--shadow-2)] hover:scale-105"
        >
          <img src={CHATWORK_ICON} alt="" className="h-8 w-8 select-none" draggable="false" />
          {unread > 0 && (
            <span className={`freya-tabular absolute -right-1 -top-1 flex h-[22px] min-w-[22px] items-center justify-center rounded-full border-2 border-[var(--page-bg)] px-1 text-[11px] font-bold text-white bg-[var(--status-defect)]`}>
              {badge}
            </span>
          )}
          {pulse && <span className="chatwork-bubble-ping absolute inset-0 rounded-full" aria-hidden="true" />}
        </button>
      )}

      {open && (
        <aside
          className="chatwork-panel fixed bottom-0 right-0 top-16 z-[45] flex w-full flex-col overflow-hidden border-[var(--border-strong)] bg-[var(--surface-raised)] sm:bottom-3 sm:right-3 sm:top-[76px] sm:w-[440px] sm:rounded-[14px] sm:border"
          aria-label="Chatwork"
        >
          <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border)] bg-white">
              <img src={CHATWORK_ICON} alt="" className="h-6 w-6 select-none" draggable="false" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold leading-tight text-[var(--text-primary)]">Chatwork</div>
              <div className="truncate text-[11.5px] text-[var(--text-muted)]">
                {connected
                  ? `${conn.account?.name || ""}${unread ? (isJa ? ` · 未読 ${unread}` : ` · ${unread} unread`) : ""}`
                  : isJa ? "未接続" : "Not connected"}
              </div>
            </div>
            {connected && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label={isJa ? "メニュー" : "Menu"}
                  className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }}>more_horiz</span>
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-full z-10 mt-1 w-56 rounded-[8px] border border-[var(--border)] bg-[var(--surface-raised)] py-1 shadow-[var(--shadow-2)]">
                    <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3 py-2">
                      <Avatar src={conn.account?.avatar} name={conn.account?.name} size={28} />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{conn.account?.name}</div>
                        <div className="truncate text-[11px] text-[var(--text-muted)]">{conn.account?.organization}</div>
                      </div>
                    </div>
                    <a href="https://www.chatwork.com/" target="_blank" rel="noopener noreferrer" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]">
                      <span className="material-symbols-outlined" style={{ fontSize: 17 }}>open_in_new</span>
                      {isJa ? "Chatworkを開く" : "Open Chatwork"}
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !soundOn;
                        setSoundOn(next);
                        setChatworkSoundOn(next);
                        if (next) playChatworkChime({ force: true });
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 17 }}>{soundOn ? "volume_up" : "volume_off"}</span>
                      <span className="flex-1">{isJa ? "通知音" : "Notification sound"}</span>
                      <span className={`text-[11.5px] font-semibold ${soundOn ? "text-[var(--freya-blue)]" : "text-[var(--text-muted)]"}`}>{soundOn ? (isJa ? "オン" : "On") : isJa ? "オフ" : "Off"}</span>
                    </button>
                    <button type="button" onClick={disconnect} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-[var(--status-defect)] hover:bg-[var(--surface-hover)]">
                      <span className="material-symbols-outlined" style={{ fontSize: 17 }}>link_off</span>
                      {isJa ? "接続を解除" : "Disconnect"}
                    </button>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={isJa ? "閉じる" : "Close"}
              className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
            </button>
          </div>
          <div className="min-h-0 flex-1">{body}</div>
        </aside>
      )}
    </>
  );
}

function EmptyState({ icon, title, children }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]">
        <span className="material-symbols-outlined" style={{ fontSize: 24 }}>{icon}</span>
      </span>
      <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</h3>
      <div className="mt-1.5 flex flex-col items-center text-[13px] leading-relaxed text-[var(--text-muted)]">{children}</div>
    </div>
  );
}
