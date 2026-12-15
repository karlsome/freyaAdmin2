/**
 * Customer management API (Kurachi).
 *
 * Legacy endpoints (same as the old FreyaAdmin "Customer Management" page):
 *   POST /createMasterUser  { username, password, company, email, validUntil, dbName, devices, by }
 *   POST /deleteMasterUser  { id, by }   (record only; the customer database is kept)
 *
 * New endpoints (Kurachi customerAdmin.js, /api/customer-admin/*):
 *   customers list (paged), detail, account / profile / device / software edits,
 *   GitHub versions, history with admin comments, shared software catalog.
 *
 * devices: [{ name, uniqueId, brand }] in masterUsers — uniqueId is what a customer's
 * Raspberry Pi / miniPC uses as its ID (e.g. KSG opcua_client.py RASPBERRY_ID).
 */
import { BASE_URL } from "./api";
import { readStoredAuthUser } from "../utils/auth";

const ADMIN = "api/customer-admin";

function currentBy() {
  const user = readStoredAuthUser() || {};
  return { username: user.username || "unknown", role: user.role || "" };
}

async function request(endpoint, { method = "GET", body } = {}) {
  const res = await fetch(BASE_URL + endpoint, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data?.error || data?.message || `API ${res.status}`);
  return data;
}

// ── list / legacy create + delete ──
export function fetchCustomers({ q = "", page = 1, limit = 25, sort = "company", dir = "asc" } = {}) {
  const params = new URLSearchParams({ q, page: String(page), limit: String(limit), sort, dir });
  return request(`${ADMIN}/customers?${params}`);
}

export function createMasterUser(body) {
  return request("createMasterUser", { method: "POST", body: { ...body, by: currentBy() } });
}

export function deleteMasterUser(id) {
  return request("deleteMasterUser", { method: "POST", body: { id, by: currentBy() } });
}

// ── detail ──
export function fetchCustomerDetail(id) {
  return request(`${ADMIN}/customers/${id}`);
}

export function updateAccount(id, account) {
  return request(`${ADMIN}/customers/${id}/account`, { method: "PUT", body: { ...account, by: currentBy() } });
}

export function updateProfile(id, profile) {
  return request(`${ADMIN}/customers/${id}/profile`, { method: "PUT", body: { profile, by: currentBy() } });
}

export function updateDeviceDetails(id, uniqueId, device) {
  return request(`${ADMIN}/customers/${id}/devices/${encodeURIComponent(uniqueId)}`, { method: "PUT", body: { device, by: currentBy() } });
}

export function addSoftware(id, item) {
  return request(`${ADMIN}/customers/${id}/software`, { method: "POST", body: { item, by: currentBy() } });
}

export function updateSoftware(id, softwareId, item) {
  return request(`${ADMIN}/customers/${id}/software/${softwareId}`, { method: "PUT", body: { item, by: currentBy() } });
}

export function removeSoftware(id, softwareId) {
  return request(`${ADMIN}/customers/${id}/software/${softwareId}`, { method: "DELETE", body: { by: currentBy() } });
}

export function fetchVersions(id) {
  return request(`${ADMIN}/customers/${id}/versions`);
}

// ── history + comments ──
export function fetchHistory(id, { before, type, limit = 30 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set("before", before);
  if (type) params.set("type", type);
  return request(`${ADMIN}/customers/${id}/history?${params}`);
}

export function addComment(id, entryId, text) {
  return request(`${ADMIN}/customers/${id}/history/${entryId}/comments`, { method: "POST", body: { text, by: currentBy() } });
}

export function deleteComment(id, entryId, commentId) {
  return request(`${ADMIN}/customers/${id}/history/${entryId}/comments/${commentId}`, { method: "DELETE", body: { by: currentBy() } });
}

// ── software catalog (shared by all customers) ──
export function fetchCatalog() {
  return request(`${ADMIN}/catalog`);
}

export function createCatalogItem(item) {
  return request(`${ADMIN}/catalog`, { method: "POST", body: { item, by: currentBy() } });
}

export function updateCatalogItem(key, item) {
  return request(`${ADMIN}/catalog/${encodeURIComponent(key)}`, { method: "PUT", body: { item, by: currentBy() } });
}

export function deleteCatalogItem(key) {
  return request(`${ADMIN}/catalog/${encodeURIComponent(key)}`, { method: "DELETE", body: { by: currentBy() } });
}

// ── helpers ──
/** 6-character device ID, same format as legacy (e.g. "6C10F6"). */
export function generateDeviceId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(6, "0");
}

/**
 * FreyaAccess login sends each customer to <company>.freyaaccess.com
 * (FreyaAccess index.html companyToSubdomain). KSG is served by its own server
 * at the same kind of address.
 */
export function freyaAccessUrl(company) {
  const sub = String(company || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return sub ? `https://${sub}.freyaaccess.com` : "";
}

export function githubFileUrl(entry) {
  if (!entry?.repo) return "";
  const branch = entry.branch || "main";
  return entry.path
    ? `https://github.com/${entry.repo}/blob/${branch}/${entry.path}`
    : `https://github.com/${entry.repo}/tree/${branch}`;
}

export function shortSha(sha) {
  return sha ? String(sha).slice(0, 7) : "";
}
