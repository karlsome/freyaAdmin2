import { BASE_URL } from "./api";

/**
 * Live digital-twin snapshot for one factory.
 * Backend: Kurachi GET /api/digital-twin/:factoryName
 */
export async function fetchDigitalTwin(factoryName) {
  const response = await fetch(`${BASE_URL}api/digital-twin/${encodeURIComponent(factoryName)}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) {
    throw new Error(data?.error || `API ${response.status}`);
  }
  return data;
}

/**
 * Factories the dashboard can show (recent press records or a cycle sensor).
 * Backend: Kurachi GET /api/digital-twin-factories
 */
export async function fetchTwinFactories() {
  const response = await fetch(`${BASE_URL}api/digital-twin-factories`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) {
    throw new Error(data?.error || `API ${response.status}`);
  }
  return Array.isArray(data.factories) ? data.factories : [];
}

/**
 * Real (unsubmitted) pieces of every machine that is running right now:
 * cycle counter - today's submitted shots on that machine, x pcs per cycle.
 * Backend: Kurachi GET /api/planner/live-production -> { machines: [{ machine, 背番号, cycles, pcPerCycle, pieces, ng, source, counter }] }
 * Returns [] when the server cannot answer, so the caller degrades to submitted-only numbers.
 */
export async function fetchLiveProductionMachines(factoryName, date) {
  try {
    const params = new URLSearchParams({ factory: factoryName, date });
    const response = await fetch(`${BASE_URL}api/planner/live-production?${params.toString()}`);
    const data = await response.json().catch(() => ({}));
    return response.ok && Array.isArray(data?.data?.machines) ? data.data.machines : [];
  } catch {
    return [];
  }
}

/**
 * Live NG of every running machine and the defects it is made of (from the tablets' defect button logs).
 * Backend: Kurachi GET /api/defects/live -> { machines: [{ machine, 背番号, sessionID, worker, pieces, ng, pct,
 *   defects: [{ key, name, count }], over, alert, ack, acks }], rule: { pct, minNg, realertPct } }
 */
export async function fetchLiveDefects(factoryName, date) {
  const params = new URLSearchParams({ factory: factoryName, date });
  const response = await fetch(`${BASE_URL}api/defects/live?${params.toString()}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.success) throw new Error(data?.error || `API ${response.status}`);
  return data.data || { machines: [], rule: null };
}

/**
 * Every factory's machines whose live NG alert is on right now (top-bar bell).
 * Backend: Kurachi GET /api/defects/live/alerts -> { alerts: [{ factory, machine, 背番号, sessionID, worker, pieces, ng, pct,
 *   defects, ack, ackCount }], rule }
 */
export async function fetchLiveDefectAlerts(date) {
  const params = new URLSearchParams({ date });
  const response = await fetch(`${BASE_URL}api/defects/live/alerts?${params.toString()}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.success) throw new Error(data?.error || `API ${response.status}`);
  return data.data || { alerts: [], rule: null };
}

/** Sent after an acknowledgement so the bell re-reads the live alerts at once. */
export const LIVE_DEFECTS_ACKED_EVENT = "liveDefects:acked";

/** An admin acknowledged a machine's NG alert -> saved in Sasaki_Coating_MasterDB.freyaAdmin2Logs */
export async function acknowledgeDefectAlert(payload) {
  const response = await fetch(`${BASE_URL}api/defects/ack`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.success) throw new Error(data?.error || `API ${response.status}`);
  return data.ack;
}
