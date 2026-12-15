/**
 * Customer management API — same Kurachi endpoints as the legacy FreyaAdmin
 * "Customer Management" (Master User Admin Panel) page.
 *   GET  /masterUsers       list (Sasaki_Coating_MasterDB.masterUsers, password hidden)
 *   POST /createMasterUser  { username, password, company, email, validUntil, dbName, devices }
 *   POST /updateMasterUser  { id, company, email, validUntil, dbName, devices }
 *   POST /deleteMasterUser  { id }   (record only; the customer database is kept)
 *
 * devices: [{ name, uniqueId, brand }] — uniqueId is what a customer's
 * Raspberry Pi uses as its ID (e.g. KSG opcua_client.py RASPBERRY_ID).
 */
import { BASE_URL } from "./api";

async function request(endpoint, body) {
  const res = await fetch(BASE_URL + endpoint, body === undefined
    ? undefined
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data?.error || data?.message || `API ${res.status}`);
  return data;
}

export async function fetchMasterUsers() {
  const rows = await request("masterUsers");
  return Array.isArray(rows) ? rows : [];
}

export function createMasterUser(body) {
  return request("createMasterUser", body);
}

export function updateMasterUser(body) {
  return request("updateMasterUser", body);
}

export function deleteMasterUser(id) {
  return request("deleteMasterUser", { id });
}

/** 6-character device ID, same format as legacy (e.g. "6C10F6"). */
export function generateDeviceId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(6, "0");
}
