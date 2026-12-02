import { readStoredAuthUser } from "../utils/auth";

const LOCAL_URL = "http://localhost:3000/";
const ENV_URL = import.meta.env.VITE_API_URL?.trim();
const BASE_URL = (ENV_URL || LOCAL_URL).replace(/\/?$/, "/");

/** Session token from /login (null for sessions started before the Chatwork panel existed). */
export function chatworkSessionToken() {
  return readStoredAuthUser()?.token || null;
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
  const res = await fetch(`${BASE_URL}api/chatwork/${path}`, { method, headers, body: form || (body === undefined ? undefined : JSON.stringify(body)) });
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

export const chatworkRoomUrl = (roomId) => `https://www.chatwork.com/#!rid${roomId}`;
export const chatworkMessageUrl = (roomId, messageId) => `https://www.chatwork.com/#!rid${roomId}-${messageId}`;
