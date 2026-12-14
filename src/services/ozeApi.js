// 小瀬 (OZE) box traceability: ozeBoxDB on the Kurachi server. SCNA has its own API (scnaApi.js).
import { BASE_URL, query } from "./api";

async function getJson(path, fallback) {
  const res = await fetch(BASE_URL + path, { headers: { "Content-Type": "application/json" } });
  if (res.status === 404) return null;
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) throw new Error(body?.error || body?.details || `${fallback} (HTTP ${res.status})`);
  return body;
}

// One box with its stages (press | stock -> kensa -> saiKensa), usedAsSpare, kensaRecordIds. null = not found.
export function fetchOzeBox(boxId) {
  return getJson(`api/oze-boxes/${encodeURIComponent(boxId)}`, "Failed to load the box");
}
// Newest first, max 500
export async function fetchOzeBoxesBySebanggo(sebanggo) {
  return (await getJson(`api/oze-boxes?${new URLSearchParams({ 背番号: sebanggo })}`, "Failed to list boxes")) || [];
}
// Boxes of one cutter run, in print order
export async function fetchOzeBoxesByRun(runId) {
  return (await getJson(`api/oze-boxes?${new URLSearchParams({ runId })}`, "Failed to list boxes")) || [];
}
// Boxes waiting for 再検査 (sai kensa), oldest first
export async function fetchOzePendingSai(factory = "小瀬") {
  return (await getJson(`api/oze-kensa/pending-sai?${new URLSearchParams({ factory })}`, "Failed to list boxes")) || [];
}
// Void trace (labels voided on the tablets with a leader scan): every try, newest first, max 500.
// { factory, boxId, action: void | refused | alreadyVoided | unvoid, from, to (ISO) }
export async function fetchOzeVoidLog(params = {}) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); });
  return (await getJson(`api/oze-boxes/void-log?${q}`, "Failed to load the void log")) || [];
}
export async function fetchKensaRecordById(id) {
  const list = await query("submittedDB", "kensaDB", { _id: id }, { limit: 1 });
  return Array.isArray(list) ? list[0] || null : null;
}
export async function fetchPressRecordByRun(runId) {
  const list = await query("submittedDB", "pressDB", { Run_ID: runId }, { limit: 1 });
  return Array.isArray(list) ? list[0] || null : null;
}
