import { readStoredAuthUser } from "../utils/auth";

const LOCAL_URL = "http://localhost:3000/";
const ENV_URL = import.meta.env.VITE_API_URL?.trim();
const BASE_URL = (ENV_URL || LOCAL_URL).replace(/\/?$/, "/");

/** Session token from /login (null for sessions started before the Chatwork panel existed). */
export function chatworkSessionToken() {
  return readStoredAuthUser()?.token || null;
}

/**
 * fetch with a time limit, so a request that never answers (network dropped, laptop slept) fails instead of
 * hanging; the panel's polling waits for each request, so one hung request would stop updates until a reload.
 */
async function timedFetch(url, opts, ms) {
  try {
    return await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
    throw Object.assign(new Error(timedOut ? "Chatwork did not answer in time" : "Can't reach the server"), { code: "unreachable", status: 0 });
  }
}

async function call(path, { method = "GET", body, form, auth = true } = {}) {
  const headers = {};
  if (body !== undefined && !form) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = chatworkSessionToken();
    if (!token) {
      const err = new Error("Sign in again to use Chatwork");
      err.code = "no_session";
      err.status = 401;
      throw err;
    }
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await timedFetch(`${BASE_URL}api/chatwork/${path}`, { method, headers, body: form || (body === undefined ? undefined : JSON.stringify(body)) }, form ? 150_000 : 25_000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Chatwork ${res.status}`);
    err.status = res.status;
    err.code = data.code || (res.status === 404 ? "not_configured" : "");
    err.retryAfter = data.retryAfter || Number(res.headers.get("Retry-After")) || 0;
    throw err;
  }
  return data;
}

export const fetchChatworkConfig = () => call("config", { auth: false });
export const fetchChatworkConnection = () => call("connection");
export const startChatworkConnect = () => call("oauth/start", { method: "POST", body: {} });
export const disconnectChatwork = () => call("connection", { method: "DELETE" });
export const fetchChatworkStatus = () => call("status");
export const fetchChatworkRooms = () => call("rooms").then((r) => r.rooms || []);
export const fetchChatworkMessages = (roomId) => call(`rooms/${roomId}/messages`).then((r) => r.messages || []);
export const fetchChatworkMembers = (roomId) => call(`rooms/${roomId}/members`).then((r) => r.members || []);
export const sendChatworkMessage = (roomId, body) => call(`rooms/${roomId}/messages`, { method: "POST", body: { body } });
export const editChatworkMessage = (roomId, messageId, body) => call(`rooms/${roomId}/messages/${messageId}`, { method: "PUT", body: { body } });
export const deleteChatworkMessage = (roomId, messageId) => call(`rooms/${roomId}/messages/${messageId}`, { method: "DELETE" });
export const markChatworkUnread = (roomId, messageId) => call(`rooms/${roomId}/unread`, { method: "PUT", body: { messageId } });
export const markChatworkRead = (roomId, messageId) => call(`rooms/${roomId}/read`, { method: "PUT", body: { messageId } });
export const CHATWORK_MAX_FILE_BYTES = 5 * 1024 * 1024;
export function uploadChatworkFile(roomId, file, message = "") {
  const form = new FormData();
  form.append("filename", file.name || "file");
  if (message) form.append("message", message);
  form.append("file", file, file.name || "file");
  return call(`rooms/${roomId}/files`, { method: "POST", form });
}
export const fetchChatworkFile = (roomId, fileId) => call(`rooms/${roomId}/files/${fileId}`);

// Image/PDF bytes for in-panel thumbnails and preview, as an object URL. Kept for the page's lifetime so
// re-renders and polls never download a picture twice; at most 3 downloads run at once.
const fileUrlCache = new Map(); // `${roomId}:${fileId}` → Promise<string>
let active = 0;
const waiting = [];
async function slot(fn) {
  if (active >= 3) await new Promise((r) => waiting.push(r));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}
export function fetchChatworkFileUrl(roomId, fileId) {
  const key = `${roomId}:${fileId}`;
  if (!fileUrlCache.has(key)) {
    const p = slot(async () => {
      const token = chatworkSessionToken();
      if (!token) throw Object.assign(new Error("Sign in again to use Chatwork"), { code: "no_session" });
      const res = await timedFetch(`${BASE_URL}api/chatwork/rooms/${roomId}/files/${fileId}/content`, { headers: { Authorization: `Bearer ${token}` } }, 150_000);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw Object.assign(new Error(data.error || `Chatwork ${res.status}`), { status: res.status, code: data.code || "" });
      }
      return URL.createObjectURL(await res.blob());
    });
    p.catch(() => fileUrlCache.delete(key)); // let a later render retry
    fileUrlCache.set(key, p);
  }
  return fileUrlCache.get(key);
}

export const chatworkRoomUrl = (roomId) => `https://www.chatwork.com/#!rid${roomId}`;
export const chatworkMessageUrl = (roomId, messageId) => `https://www.chatwork.com/#!rid${roomId}-${messageId}`;
