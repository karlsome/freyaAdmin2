/**
 * API Service — mirrors the data-fetching logic from the original FreyaAdmin.
 *
 * Backend: Express + MongoDB at VITE_API_URL (default: http://localhost:3000/)
 *   POST /queries       → { dbName, collectionName, query, sort, limit }
 *   GET  /api/masterdb/factories
 *
 * Environmental data: server-side weather batch via /api/factory-overview/env
 */

// ─── API Base URL ─────────────────────────────────────────────────────────────
const LOCAL_URL = "http://localhost:3000/";
const ENV_URL = import.meta.env.VITE_API_URL?.trim();

// Local dev falls back to localhost. Hosted builds must provide VITE_API_URL.
export const BASE_URL = (ENV_URL || LOCAL_URL).replace(/\/?$/, "/");

// ─── Cache ────────────────────────────────────────────────────────────────────
const _cache = new Map();
const _inflight = new Map();
const ENV_TTL    = 10 * 60 * 1000; // 10 min
const SENSOR_TTL =  2 * 60 * 1000; // 2 min
const MASTER_TTL =  5 * 60 * 1000; // 5 min

function _getCached(key, ttl) {
  const e = _cache.get(key);
  if (e && Date.now() - e.ts < ttl) return e.data;
  return null;
}
function _setCache(key, data) { _cache.set(key, { data, ts: Date.now() }); }

async function _withInFlight(key, loader) {
  const pending = _inflight.get(key);
  if (pending) return pending;

  const task = Promise.resolve()
    .then(loader)
    .finally(() => {
      _inflight.delete(key);
    });

  _inflight.set(key, task);
  return task;
}

async function _readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function _postJson(endpoint, body) {
  const res = await fetch(BASE_URL + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await _readJson(res);
  if (!res.ok) {
    const message = typeof data === "string"
      ? data
      : data?.error || data?.message || `API ${res.status}`;
    throw new Error(message);
  }
  return data;
}

async function _getJson(endpoint) {
  const res = await fetch(BASE_URL + endpoint);
  const data = await _readJson(res);
  if (!res.ok) {
    const message = typeof data === "string"
      ? data
      : data?.error || data?.message || `API ${res.status}`;
    throw new Error(message);
  }
  return data;
}

async function _deleteJson(endpoint, body) {
  const res = await fetch(BASE_URL + endpoint, {
    method: "DELETE",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await _readJson(res);
  if (!res.ok) {
    const message = typeof data === "string"
      ? data
      : data?.error || data?.message || `API ${res.status}`;
    throw new Error(message);
  }
  return data;
}

// ─── Universal query helper ───────────────────────────────────────────────────
export async function query(dbName, collectionName, q = {}, { sort, limit, projection, aggregation } = {}) {
  const res = await fetch(BASE_URL + "queries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dbName, collectionName, query: q, sort, limit, projection, aggregation }),
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function fetchCustomFields(dbName, collectionName) {
  const res = await fetch(BASE_URL + "schema/custom-fields", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dbName, collectionName }),
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json();
}

// ─── Factory list ─────────────────────────────────────────────────────────────
export async function fetchMasterFactories() {
  const key = "masterFactories";
  const cached = _getCached(key, ENV_TTL);
  if (cached) return cached;
  try {
    const res = await fetch(BASE_URL + "api/masterdb/factories");
    if (!res.ok) throw new Error(`API ${res.status}`);
    const result = await res.json();
    const data = Array.isArray(result) ? result : (result.data ?? []);
    _setCache(key, data);
    return data;
  } catch {
    return ["倉知", "肥田瀬", "第二工場", "天徳", "SCNA", "NFH", "小瀬"];
  }
}

export async function fetchFactoryDBRecords() {
  return query("Sasaki_Coating_MasterDB", "factoryDB", {}, { sort: { 工場: 1 } });
}

export async function fetchSetsubiDBRecords() {
  return query("Sasaki_Coating_MasterDB", "setsubiDB", { _archived: { $ne: true } }, { sort: { 工場: 1, name: 1 } });
}

export async function archiveEquipmentRecord({ recordId, username, role }) {
  return updateMasterRecord({
    recordId,
    updates: {
      _archived: true,
      _archivedAt: new Date().toISOString(),
      _archivedBy: username,
    },
    username,
    role,
    tabKey: "setsubiDB",
  });
}

export async function fetchSetsubiArchive() {
  return query("Sasaki_Coating_MasterDB", "setsubiDB", { _archived: true }, { sort: { _archivedAt: -1 } });
}

export async function restoreEquipmentRecord({ recordId, username, role }) {
  return updateMasterRecord({
    recordId,
    updates: { _archived: false, _archivedAt: null, _archivedBy: null },
    username,
    role,
    tabKey: "setsubiDB",
  });
}

export async function permanentDeleteEquipmentRecord({ recordId, username, role }) {
  return deleteMasterRecord({ recordId, username, role, tabKey: "setsubiDB" });
}

export async function fetchEquipmentHistory(equipmentId) {
  return query("Sasaki_Coating_MasterDB", "equipmentHistoryDB", { equipmentId, _deleted: { $ne: true } }, { sort: { eventDate: -1 } });
}

export async function fetchAllEquipmentHistory() {
  const archived = await fetchSetsubiArchive();
  const archivedIds = archived
    .map((r) => String(r._id?.$oid ?? r._id ?? ""))
    .filter(Boolean);
  const baseQuery = { _deleted: { $ne: true } };
  if (archivedIds.length > 0) baseQuery.equipmentId = { $nin: archivedIds };
  return query("Sasaki_Coating_MasterDB", "equipmentHistoryDB", baseQuery, { sort: { eventDate: -1 } });
}

export async function softDeleteEquipmentHistory({ recordId, username, role, reason }) {
  return updateMasterRecord({
    recordId,
    updates: {
      _deleted: true,
      _deletedAt: new Date().toISOString(),
      _deletedBy: username,
      _deleteReason: reason,
    },
    username,
    role,
    tabKey: "equipmentHistoryDB",
  });
}

export async function fetchEquipmentHistoryBin() {
  return query("Sasaki_Coating_MasterDB", "equipmentHistoryDB", { _deleted: true }, { sort: { _deletedAt: -1 } });
}

export async function restoreEquipmentHistoryRecord({ recordId, username, role }) {
  return updateMasterRecord({
    recordId,
    updates: { _deleted: false, _deletedAt: null, _deletedBy: null, _deleteReason: null },
    username,
    role,
    tabKey: "equipmentHistoryDB",
  });
}

export async function permanentDeleteEquipmentHistory({ recordId, username, role }) {
  return deleteMasterRecord({ recordId, username, role, tabKey: "equipmentHistoryDB" });
}

export async function uploadEquipmentEventImage({ file, base64, factoryName, equipmentName, username }) {
  if (file) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('factoryName', factoryName || "");
    formData.append('equipmentName', equipmentName || "");
    formData.append('username', username || "");

    const res = await fetch(BASE_URL + "api/upload-equipment-event-file", {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
    return res.json();
  }
  return _postJson("api/upload-equipment-event-image", { base64, factoryName, equipmentName, username });
}

// ─── Blades (Sasaki_Coating_MasterDB → NCBladeDB) ──────────────────────────────
export async function fetchBladeRecords() {
  return query("Sasaki_Coating_MasterDB", "NCBladeDB", {}, { sort: { name: 1 } });
}

// Reuses the equipment upload route (same Firebase bucket); files land under equipmentEvents/blades/<name>/.
export async function uploadBladeImage({ base64, bladeName, username }) {
  return uploadEquipmentEventImage({ base64, factoryName: "blades", equipmentName: bladeName || "blade", username });
}

export async function deleteEquipmentEventImage(imageURL) {
  return _postJson("api/delete-equipment-event-image", { imageURL });
}

export async function translateTextApi(text, langpair = "en|ja") {
  const res = await _postJson("api/translate", { text, langpair });
  return res.translatedText;
}

// ─── Production data (aggregates all 4 process DBs) ──────────────────────────
const PROCESS_COLLECTIONS = ["kensaDB", "pressDB", "slitDB", "SRSDB"];

export async function fetchProductionData(factoryName, date) {
  const key = `prod_${factoryName}_${date}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;

  try {
    const data = await _getJson(`api/factory/production/${encodeURIComponent(factoryName)}/${encodeURIComponent(date)}`);
    _setCache(key, data);
    return data;
  } catch {
    return { records: [], total: 0, totalNG: 0, defectRate: 0 };
  }
}

// ─── Factory List "Space view" summary (per factory / process / 背番号) ───────
// Required quantities (Excel product plan, 生産 row) per factory part per day.
// { months: { 'YYYY-MM': { synced, syncedAt, blocks } }, rows: [{ factory, sebanggo, hinban, total, days }] }
// Nightly Excel sync (Render Cron Job, 02:00 JST): last run + schedule-change report not yet dismissed
export async function fetchExcelSyncStatus() {
  const res = await fetch(`${BASE_URL}api/production/excel-sync-status`);
  if (!res.ok) throw new Error(`Excel sync status failed (${res.status})`);
  return res.json();
}
export async function dismissExcelSyncReport(id, by) {
  const res = await fetch(`${BASE_URL}api/production/excel-sync-status/dismiss`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, by }),
  });
  if (!res.ok) throw new Error(`Dismiss failed (${res.status})`);
  return res.json();
}

export function clearRequiredPlanCache() {
  [..._cache.keys()].forEach((k) => { if (k.startsWith("requiredPlan_")) _cache.delete(k); });
}
export async function fetchRequiredPlan(from, to) {
  const key = `requiredPlan_${from}_${to}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;
  const data = await _getJson(`api/factory/required-plan?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  _setCache(key, data);
  return data;
}

// byDay: one row per part per day (rows carry `date`), used for the daily columns.
export async function fetchFactorySpaceSummary(from, to, { byDay = false } = {}) {
  const key = `spaceSummary_${from}_${to}_${byDay ? "d" : "s"}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;
  const data = await _getJson(
    `api/factory/space-summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${byDay ? "&byDay=1" : ""}`
  );
  _setCache(key, data);
  return data;
}

// Space view 材料在庫: rolls printed in the last `days` days and not scanned in DCP yet
export async function fetchMaterialStock(days = 30) {
  const key = `materialStock_${days}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;
  const data = await _getJson(`api/factory/material-stock?days=${encodeURIComponent(days)}`);
  _setCache(key, data);
  return data;
}

// ─── First Factory (PSA Process) Production Data ─────────────────────────────
export async function fetchFirstFactoryProduction(date) {
  const key = `firstFactoryProd_${date}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;

  try {
    const res = await fetch(`${BASE_URL}api/production/status?date=${encodeURIComponent(date)}`);
    if (res.ok) {
      const json = await res.json();
      if (json.success && Array.isArray(json.records)) {
        _setCache(key, json.records);
        return json.records;
      }
    }
  } catch {
    // fallback to universal query
  }

  try {
    const data = await query("submittedDB", "firstFactoryProduction", { date });
    const records = Array.isArray(data) ? data : (data?.records || data?.data || []);
    _setCache(key, records);
    return records;
  } catch {
    return [];
  }
}

export async function fetchFirstFactoryProductionByPeriod(from, to, partNumbers = [], filters = {}) {
  const queryObj = {};
  if (from && to && from === to) {
    queryObj.date = from;
  } else if (from && to) {
    queryObj.date = { $gte: from, $lte: to };
  } else if (from) {
    queryObj.date = { $gte: from };
  } else if (to) {
    queryObj.date = { $lte: to };
  }

  if (Array.isArray(partNumbers) && partNumbers.length > 0) {
    queryObj.hinban = { $in: partNumbers };
  }

  if (filters?.machine) queryObj.machine = filters.machine;
  if (filters?.worker) queryObj.worker = filters.worker;
  if (filters?.status) queryObj.status = filters.status;

  try {
    const data = await query("submittedDB", "firstFactoryProduction", queryObj, {
      sort: { date: -1, startEpoch: -1, createdAt: -1 },
      limit: 3000,
    });
    return Array.isArray(data) ? data : (data?.records || data?.data || []);
  } catch (err) {
    console.error("fetchFirstFactoryProductionByPeriod error:", err);
    return [];
  }
}


// ─── Sensor data (tempHumidityDB) ─────────────────────────────────────────────
export function calcWBGT(temperature, humidity) {
  try {
    const T  = parseFloat(temperature);
    const RH = parseFloat(humidity);
    if (isNaN(T) || isNaN(RH) || T < -50 || T > 60 || RH < 0 || RH > 100) return null;
    const Tw =
      T  * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) +
      Math.atan(T + RH) -
      Math.atan(RH - 1.676331) +
      0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) -
      4.686035;
    return Math.round((0.7 * Tw + 0.3 * T) * 10) / 10;
  } catch {
    return null;
  }
}

function _parseSensorReadings(readings, offsets = {}, names = {}) {
  const sensorMap = new Map();
  readings.forEach((r) => {
    const id = String(r.device ?? "").trim();
    if (!id) return;
    const rTime = new Date(`${r.Date} ${r.Time}`);
    const existing = sensorMap.get(id);
    if (!existing || rTime > new Date(`${existing.Date} ${existing.Time}`)) {
      sensorMap.set(id, r);
    }
  });

  const sensors = Array.from(sensorMap.values()).map((r) => {
    const id = String(r.device ?? "").trim();
    let rawTemp = parseFloat(String(r.Temperature ?? "").replace("°C", "").trim());
    if (!isNaN(rawTemp) && offsets[id]) {
      rawTemp += offsets[id];
    }
    const rawHumid = parseFloat(String(r.Humidity ?? "").replace("%", "").trim());
    return {
      deviceId:    id,
      name:        names[id] || null,
      temperature: Math.round(rawTemp * 100) / 100,
      humidity:    Math.round(rawHumid * 100) / 100,
      status:      r.sensorStatus ?? "OK",
      lastUpdate:  `${r.Date} ${r.Time}`,
      factory:     r["工場"],
    };
  });

  const temps  = sensors.map((s) => s.temperature).filter((t) => !isNaN(t));
  const humids = sensors.map((s) => s.humidity).filter((h) => !isNaN(h));

  const highestTemp     = temps.length  ? Math.max(...temps)  : null;
  const averageHumidity = humids.length
    ? Math.round((humids.reduce((a, b) => a + b, 0) / humids.length) * 10) / 10
    : null;

  const wbgtVals = sensors.map((s) => calcWBGT(s.temperature, s.humidity)).filter((v) => v !== null);
  const wbgt = wbgtVals.length ? Math.max(...wbgtVals) : null;

  return { sensors, highestTemp, averageHumidity, wbgt, sensorCount: sensors.length, hasData: sensors.length > 0 };
}

export async function fetchSensorData(factoryName, date) {
  const key = `sensor_${factoryName}_${date}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;

  const empty = { sensors: [], highestTemp: null, averageHumidity: null, wbgt: null, sensorCount: 0, hasData: false };
  try {
    let readings = [];
    try {
      readings = await _getJson(`api/factory/sensors/${encodeURIComponent(factoryName)}/${encodeURIComponent(date)}`);
    } catch {
      readings = [];
    }
    if (!readings?.length) {
      readings = await query(
        "submittedDB",
        "tempHumidityDB",
        { 工場: factoryName },
        { sort: { Date: -1, Time: -1 }, limit: 200 }
      );
    }
    if (!readings?.length) { _setCache(key, empty); return empty; }

    const deviceNames = await fetchIoTDeviceNames(factoryName);
    const offsets = {};
    const names = {};
    if (Array.isArray(deviceNames)) {
      deviceNames.forEach((d) => {
        const id = String(d?.deviceId ?? "").trim();
        if (!id) return;
        if (d.offset) offsets[id] = Number(d.offset);
        if (d.name) names[id] = String(d.name).trim();
      });
    }

    const data = _parseSensorReadings(readings, offsets, names);
    _setCache(key, data);
    return data;
  } catch {
    return empty;
  }
}

function buildSensorFactoryNameExpression() {
  return {
    $trim: {
      input: {
        $toString: {
          $ifNull: ["$工場", ""],
        },
      },
    },
  };
}

// Sensor `Date` fields are written in JST (factory-local time). `toISOString()`
// is UTC, which lags JST by up to 9 hours and misses today's readings between
// 00:00-09:00 JST — use this instead when matching against sensor data.
function todayJST() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
}

export async function fetchSensorFactoryOverview(date = todayJST()) {
  const cacheKey = `sensorFactoryOverview:${date}`;
  const cached = _getCached(cacheKey, SENSOR_TTL);
  if (cached) return cached;

  return _withInFlight(cacheKey, async () => {
    let offsets = {};
    try {
      const iotNames = await fetchIoTDeviceNames();
      offsets = Object.fromEntries(
        (Array.isArray(iotNames) ? iotNames : []).map(d => [d.deviceId, d.offset]).filter(([_, offset]) => offset)
      );
    } catch {
      // ignore
    }

    const result = await _postJson("api/factory/sensors/overview", { date, offsets });

    const payload = extractAggregationResultDocument(result);
    const knownFactories = mapAggregationFacetValues(payload?.allFactories);
    const activeFactories = Array.isArray(payload?.todayByFactory) ? payload.todayByFactory : [];
    const activeMap = new Map(activeFactories.map((factory) => [String(factory?.factory ?? "").trim(), factory]));
    const allFactoryNames = Array.from(new Set([
      ...knownFactories,
      ...activeFactories.map((factory) => String(factory?.factory ?? "").trim()).filter(Boolean),
    ])).sort((left, right) => left.localeCompare(right, "ja"));

    const overview = allFactoryNames.map((name) => {
      const summary = activeMap.get(name);

      if (!summary) {
        return {
          name,
          sensor: {
            averageHumidity: null,
            hasData: false,
            hasHistorical: true,
            highestTemp: null,
            sensorCount: 0,
            offlineCount: 0,
            wbgt: null,
          },
        };
      }

      const highestTemp = Number(summary.highestTemp);
      const averageHumidity = Number(summary.averageHumidity);
      const wbgt = Number(summary.wbgt);
      const now = Date.now();
      const offlineThresholdMs = 30 * 60 * 1000;
      const offlineCount = Array.isArray(summary.deviceLatest)
        ? summary.deviceLatest.reduce((count, entry) => {
            const dateValue = String(entry?.date ?? "").trim();
            const timeValue = String(entry?.time ?? "").trim() || "00:00:00";
            if (!dateValue) return count + 1;
            const parsed = new Date(`${dateValue}T${timeValue}`);
            const timestamp = Number.isNaN(parsed.getTime())
              ? new Date(`${dateValue} ${timeValue}`).getTime()
              : parsed.getTime();
            if (!Number.isFinite(timestamp)) return count + 1;
            return now - timestamp >= offlineThresholdMs ? count + 1 : count;
          }, 0)
        : 0;

      return {
        name,
        sensor: {
          averageHumidity: Number.isFinite(averageHumidity) ? averageHumidity : null,
          hasData: true,
          hasHistorical: true,
          highestTemp: Number.isFinite(highestTemp) ? highestTemp : null,
          sensorCount: Number(summary.sensorCount) || 0,
          offlineCount,
          wbgt: Number.isFinite(wbgt) ? wbgt : null,
        },
      };
    });

    _setCache(cacheKey, overview);
    return overview;
  });
}

// ─── Historical sensor data (for SensorDetailPage) ───────────────────────────
export async function fetchHistoricalSensorData(factoryName, startDate, endDate) {
  try {
    return await query(
      "submittedDB", "tempHumidityDB",
      { 工場: factoryName, Date: { $gte: startDate, $lte: endDate } },
      { sort: { Date: -1, Time: -1 }, limit: 1000 }
    );
  } catch {
    return [];
  }
}

export async function fetchHistoricalSensorReadingsPage({
  factoryName,
  startDate,
  endDate,
  years,
  deviceId = "all",
  sortKey = "date_desc",
  page = 1,
  limit = 15,
  offsets = {},
} = {}) {
  const safeLimit = Math.max(1, Number(limit) || 15);
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const result = await _postJson("api/factory/sensors/historical", {
    factoryName,
    startDate,
    endDate,
    years,
    deviceId,
    sortKey,
    skip,
    limit: safeLimit,
    offsets
  });

  const payload = extractAggregationResultDocument(result);
  const totalItems = Number(payload?.totalCount?.[0]?.count) || 0;
  const totalPages = totalItems > 0 ? Math.ceil(totalItems / safeLimit) : 0;

  if (totalItems > 0 && safePage > 1 && (!Array.isArray(payload?.data) || payload.data.length === 0)) {
    return fetchHistoricalSensorReadingsPage({
      factoryName,
      startDate,
      endDate,
      years,
      deviceId,
      sortKey,
      page: totalPages,
      limit: safeLimit,
      offsets,
    });
  }

  return {
    data: Array.isArray(payload?.data) ? payload.data : [],
    pagination: {
      currentPage: totalPages > 0 ? Math.min(safePage, totalPages) : 1,
      totalPages,
      totalItems,
      itemsPerPage: safeLimit,
    },
  };
}

export async function fetchHistoricalSensorOverview({
  factoryName,
  startDate,
  endDate,
  years,
  deviceId = "all",
  offsets = {},
} = {}) {
  const cacheKey = `sensorOverview:${factoryName}:${startDate}:${endDate}:${years?.join(",")}:${deviceId}:${JSON.stringify(offsets)}`;
  const cached = _getCached(cacheKey, SENSOR_TTL);
  if (cached) return cached;

  return _withInFlight(cacheKey, async () => {
    const result = await _postJson("api/factory/sensors/historical/overview", {
      factoryName,
      startDate,
      endDate,
      years,
      deviceId,
      offsets
    });

    const payload = extractAggregationResultDocument(result);
    const summary = payload?.summary?.[0] ?? {};
    const overview = {
      devices: mapAggregationFacetValues(payload?.deviceOptions),
      totalReadings: Number(summary.totalReadings) || 0,
      avgTemp: Number.isFinite(Number(summary.avgTemp)) ? Number(summary.avgTemp) : null,
      peakTemp: Number.isFinite(Number(summary.peakTemp)) ? Number(summary.peakTemp) : null,
      minTemp: Number.isFinite(Number(summary.minTemp)) ? Number(summary.minTemp) : null,
      avgHumid: Number.isFinite(Number(summary.avgHumid)) ? Number(summary.avgHumid) : null,
      heatAlerts: Number(summary.heatAlerts) || 0,
      trends: Array.isArray(payload?.trends) ? payload.trends : [],
      latestDevices: Array.isArray(payload?.latestDevices) ? payload.latestDevices : [],
    };

    _setCache(cacheKey, overview);
    return overview;
  });
}

export async function fetchHistoricalSensorExport({
  factoryName,
  startDate,
  endDate,
  deviceId = "all",
  sortKey = "date_desc",
  offsets = {},
} = {}) {
  const result = await _postJson("api/factory/sensors/historical/export", {
    factoryName,
    startDate,
    endDate,
    deviceId,
    sortKey,
    offsets
  });

  return Array.isArray(result) ? result : [];
}

// ─── IoT device names (Sasaki_Coating_MasterDB → ioTNames) ───────────────────
export async function fetchIoTDeviceNames(factoryName) {
  const filter = factoryName ? { factoryName } : {};
  return query("Sasaki_Coating_MasterDB", "ioTNames", filter);
}

export async function fetchAllIoTDevicesWithUsers() {
  const result = await query(
    "Sasaki_Coating_MasterDB",
    "ioTNames",
    {},
    {
      aggregation: [
        {
          $lookup: {
            from: "users",
            localField: "username",
            foreignField: "username",
            as: "registeredBy",
          },
        },
        {
          $addFields: {
            registeredBy: { $arrayElemAt: ["$registeredBy", 0] },
          },
        },
        {
          $project: {
            factoryName: 1,
            deviceId: 1,
            name: 1,
            imageURLs: 1,
            createdAt: 1,
            updatedAt: 1,
            username: 1,
            offset: 1,
            "registeredBy.firstName": 1,
            "registeredBy.lastName": 1,
            "registeredBy.email": 1,
          },
        },
        { $sort: { factoryName: 1, name: 1 } },
      ],
    }
  );

  return Array.isArray(result) ? result : [];
}

export async function saveIoTDeviceName({ deviceId, factoryName, name, imageURLs, username, offset }) {
  return _postJson("api/iot-device-names/save", { deviceId, factoryName, name, imageURLs, username, offset });
}

export async function uploadIoTDeviceImage({ base64, deviceId, factoryName, username }) {
  return _postJson("api/upload-iot-device-image", { base64, deviceId, factoryName, username });
}

export async function deleteIoTDeviceImage({ deviceId, factoryName, imageUrl, username }) {
  return _postJson("api/iot-device-names/delete-image", { deviceId, factoryName, imageUrl, username });
}

// ─── Environmental data (shared server-side weather batch) ──────────────────
function _todayKey() {
  return new Date().toISOString().split("T")[0];
}

function _normalizeEnvSnapshot(snapshot, coordinateSource = "server-batch") {
  if (!snapshot) return null;
  return {
    temperature: snapshot.temperature ?? null,
    humidity: snapshot.humidity ?? null,
    co2: snapshot.co2 ?? null,
    timestamp: snapshot.timestamp ?? Date.now(),
    isDefault: Boolean(snapshot.isDefault),
    coordinateSource: snapshot.coordinateSource ?? coordinateSource,
    apparentTemperature: snapshot.apparentTemperature ?? null,
    isDay: snapshot.isDay ?? null,
    weatherCode: snapshot.weatherCode ?? null,
  };
}

async function _fetchEnvironmentalOverview(date = _todayKey()) {
  const key = `env_overview_${date}`;
  const cached = _getCached(key, ENV_TTL);
  if (cached) return cached;

  return _withInFlight(key, async () => {
    try {
      const result = await _getJson(`api/factory-overview/env?date=${encodeURIComponent(date)}`);
      const data = result?.data && typeof result.data === "object" ? result.data : {};
      if (Object.keys(data).length > 0) {
        _setCache(key, data);
      }
      return data;
    } catch {
      return {};
    }
  });
}

function _defaultEnv() {
  const hour   = new Date().getHours();
  const temp   = Math.max(18, Math.min(26, Math.round((22 + Math.sin((hour - 6) * Math.PI / 12) * 4) * 10) / 10));
  const humid  = Math.max(40, Math.min(60, Math.round(50 + Math.sin(hour * Math.PI / 12) * 10)));
  const isWork = hour >= 8 && hour <= 18;
  return {
    temperature: temp,
    humidity:    humid,
    co2:         Math.round(isWork ? 500 + Math.random() * 200 : 400 + Math.random() * 100),
    timestamp:   Date.now(),
    isDefault:   true,
    coordinateSource: null,
  };
}

export async function fetchEnvironmentalData(factoryName) {
  const key = `env_${factoryName}`;
  const cached = _getCached(key, ENV_TTL);
  if (cached) return cached;

  return _withInFlight(key, async () => {
    const overview = await _fetchEnvironmentalOverview();
    const snapshot = _normalizeEnvSnapshot(overview[factoryName]);
    const result = snapshot ?? _defaultEnv();
    _setCache(key, result);
    return result;
  });
}

// ─── Full production range (for FactoryDetailPage) ────────────────────────────
const PROCESSES = [
  { name: "Kensa", collection: "kensaDB" },
  { name: "Press",  collection: "pressDB"  },
  { name: "SRS",   collection: "SRSDB"    },
  { name: "Slit",  collection: "slitDB"   },
];

function _hasFactoryScope(factory) {
  return Boolean(factory && factory !== "__all__");
}

function _averageMetric(values, digits = 1) {
  if (!values.length) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  const factor = 10 ** digits;
  return Math.round((total / values.length) * factor) / factor;
}

// Maps process short name → collection (exported for useRecordModal)
export const PROC_TO_COLLECTION = {
  Kensa: "kensaDB", Press: "pressDB", SRS: "SRSDB", Slit: "slitDB",
};

/**
 * Fetch a single production record by its unique key fields.
 * Used by useRecordModal to re-open a record from a shared URL.
 */
export async function fetchRecordByKey(proc, { 工場: factory, Date: date, Time_start: timeStart, 品番: hinban }) {
  const collection = PROC_TO_COLLECTION[proc];
  if (!collection) return null;
  try {
    const rows = await query(
      "submittedDB", collection,
      { 工場: factory, Date: date, Time_start: timeStart, 品番: hinban },
      { limit: 1 }
    );
    if (!rows?.length) return null;
    return { ...rows[0], _source: collection };
  } catch {
    return null;
  }
}

const _NUMBER_FIELDS = new Set(["Total", "Total_NG", "Process_Quantity", "Cycle_Time", "Remaining_Quantity", "Spare"]);

function _toDistinctSortedStrings(values = []) {
  return [...new Set(
    values
      .map((value) => (value == null ? "" : String(value).trim()))
      .filter(Boolean)
  )].sort((a, b) => String(a).localeCompare(String(b), "ja"));
}

/**
 * Returns sorted distinct (non-null) values for `field` across all 4 production
 * collections, scoped to the given factory.
 */
export async function fetchDistinctValues(factory, field) {
  if (["モデル", "品番", "背番号"].includes(field)) {
    const rows = await query("Sasaki_Coating_MasterDB", "masterDB", {}, {
      projection: { [field]: 1, _id: 0 },
      limit: 10000,
    });
    return _toDistinctSortedStrings(Array.isArray(rows) ? rows.map((row) => row?.[field]) : []);
  }

  if (field === "Worker_Name") {
    const rows = await query("Sasaki_Coating_MasterDB", "workerDB", {}, {
      projection: { Name: 1, _id: 0 },
      limit: 10000,
    });
    return _toDistinctSortedStrings(Array.isArray(rows) ? rows.map((row) => row?.Name) : []);
  }

  if (field === "設備") {
    const factoryQuery = _hasFactoryScope(factory) ? { 工場: factory } : {};
    const rows = await query("Sasaki_Coating_MasterDB", "setsubiDB", factoryQuery, {
      projection: { name: 1, _id: 0 },
      limit: 10000,
    });
    return _toDistinctSortedStrings(Array.isArray(rows) ? rows.map((row) => row?.name) : []);
  }

  const proj = { [field]: 1, _id: 0 };
  const factoryQuery = _hasFactoryScope(factory) ? { 工場: factory } : {};
  const settled = await Promise.allSettled(
    PROCESSES.map((p) =>
      query("submittedDB", p.collection, factoryQuery, { projection: proj, limit: 10000 })
    )
  );
  const flat = settled.flatMap((r) =>
    r.status === "fulfilled" ? r.value.map((doc) => doc[field]).filter((v) => v != null && v !== "") : []
  );
  return _toDistinctSortedStrings(flat);
}

async function _buildProdQuery(factory, start, end, partNumbers, serialNumbers, advancedFilters = []) {
  const baseQuery = {
    Date: { $gte: start, $lte: end },
  };
  if (_hasFactoryScope(factory)) baseQuery["工場"] = factory;
  if (partNumbers.length > 0) baseQuery["品番"] = { $in: partNumbers };
  if (serialNumbers.length > 0) baseQuery["背番号"] = { $in: serialNumbers };

  const groupedClauses = new Map();

  for (const { field, operator, value, type } of advancedFilters) {
    const isEmptyArray = Array.isArray(value) && value.length === 0;
    if (!field || !operator || value === "" || value === undefined || isEmptyArray) continue;

    if (field === "モデル") {
      const modelValues = Array.isArray(value)
        ? value.map((item) => String(item || "").trim()).filter(Boolean)
        : String(value || "")
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);

      if (!modelValues.length) continue;

      const rows = await query("Sasaki_Coating_MasterDB", "masterDB", {
        モデル: { $in: modelValues },
      }, {
        projection: { 背番号: 1, _id: 0 },
        limit: 10000,
      });

      const serials = _toDistinctSortedStrings(Array.isArray(rows) ? rows.map((row) => row?.背番号) : []);
      if (!serials.length) continue;

      const clause = { 背番号: { $in: serials } };
      if (!groupedClauses.has(field)) groupedClauses.set(field, []);
      groupedClauses.get(field).push(clause);
      continue;
    }

    let targetField = field;
    if (field === "初回生産品") targetField = "非不良廃棄_詳細.初回生産品";
    else if (field === "終物") targetField = "非不良廃棄_詳細.終物";
    else if (field === "サンプル") targetField = "非不良廃棄_詳細.サンプル";
    else if (field === "調整用") targetField = "非不良廃棄_詳細.調整用";

    const coerced = (_NUMBER_FIELDS.has(field) || type === "number") ? Number(value) : value;
    let clause = null;

    switch (operator) {
      case "equals":
        clause = { [targetField]: coerced };
        break;
      case "in": {
        const values = Array.isArray(value)
          ? value.map((item) => ((_NUMBER_FIELDS.has(field) || type === "number") ? Number(item) : item)).filter((item) => item !== "" && item !== undefined)
          : String(value || "")
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
              .map((item) => ((_NUMBER_FIELDS.has(field) || type === "number") ? Number(item) : item));
        clause = values.length ? { [targetField]: { $in: values } } : null;
        break;
      }
      case "contains":
        clause = { [targetField]: { $regex: value, $options: "i" } };
        break;
      case "greater_than":
        clause = { [targetField]: { $gt: coerced } };
        break;
      case "less_than":
        clause = { [targetField]: { $lt: coerced } };
        break;
      default:
        break;
    }

    if (!clause) continue;
    if (!groupedClauses.has(field)) groupedClauses.set(field, []);
    groupedClauses.get(field).push(clause);
  }

  const clauses = Array.from(groupedClauses.values()).map((fieldClauses) => {
    if (fieldClauses.length === 1) return fieldClauses[0];
    return { $or: fieldClauses };
  });

  if (!clauses.length) return baseQuery;

  return {
    $and: [baseQuery, ...clauses],
  };
}

async function _fetchRange(factory, start, end, partNumbers, serialNumbers, advancedFilters = []) {
  const queries = await Promise.all(PROCESSES.map(() => _buildProdQuery(factory, start, end, partNumbers, serialNumbers, advancedFilters)));
  
  const response = await fetch(BASE_URL + "api/factory/production-period", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ queries })
  });
  
  if (!response.ok) {
    throw new Error("Failed to fetch production period");
  }
  
  return await response.json();
}

function _fmtDate(d) { return d.toISOString().split("T")[0]; }

/**
 * Fetches every production record for a given date across ALL factories and
 * all 4 process collections.  Used by the Dashboard.
 * Returns flat array of records, each tagged with `_process` ("Kensa"|"Press"|"SRS"|"Slit").
 */
export async function fetchTodayAllRecords(date) {
  const key = `today_all_${date}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;

  const settled = await Promise.allSettled(
    PROCESSES.map((p) =>
      query("submittedDB", p.collection, { Date: date }, { sort: { createdAt: -1 }, limit: 2000 })
    )
  );
  const records = settled.flatMap((r, i) =>
    r.status === "fulfilled"
      ? r.value.map((doc) => ({ ...doc, _process: PROCESSES[i].name }))
      : []
  );
  _setCache(key, records);
  return records;
}

// ─── Stop Call ────────────────────────────────────────────────────────────────
/**
 * Fetches press records that contain StopCall data, with server-side pagination.
 * Returns { data, summaryData, pagination: { currentPage, totalPages, totalItems, itemsPerPage } }.
 */
export async function fetchStopCallRecords({ dateFrom, dateTo, factory, page = 1, limit = 20, sortColumn, sortDirection } = {}) {
  return _postJson("api/analytics/stop-calls", { dateFrom, dateTo, factory, page, limit, sortColumn, sortDirection });
}

/**
 * Lightweight fetch to pull all StopCall summary data for KPI and leaderboard aggregation.
 * Hits the same dedicated route which returns unpaginated summaryData for the date range.
 */
export async function fetchStopCallSummary({ dateFrom, dateTo, factory } = {}) {
  const result = await _postJson("api/analytics/stop-calls", { dateFrom, dateTo, factory, page: 1, limit: 1 });
  return result.summaryData || [];
}

/**
 * Daily report: findings for one day vs each item's 30-day normal.
 * date = "YYYY-MM-DD" (server defaults to yesterday, JST). refresh skips the 5-min server cache.
 */
export async function fetchDailyReport(date, { refresh = false } = {}) {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (refresh) params.set("refresh", "1");
  const res = await fetch(`${BASE_URL}api/reports/daily?${params}`);
  if (!res.ok) throw new Error(`Daily report failed (${res.status})`);
  return res.json();
}

/** Records behind a Daily Report people/approvals row: { worker } (30 days) or { factory, proc } (that day). */
export async function fetchReportRecords(date, { worker, factory, proc } = {}) {
  const params = new URLSearchParams({ date });
  if (worker) params.set("worker", worker);
  if (factory) params.set("factory", factory);
  if (proc) params.set("proc", proc);
  const res = await fetch(`${BASE_URL}api/reports/records?${params}`);
  if (!res.ok) throw new Error(`Report records failed (${res.status})`);
  return res.json();
}

/** The records / calls behind one bar of a Daily Report card's trend chart. */
export async function fetchTrendDay(date, id, day) {
  const params = new URLSearchParams({ date, id, day });
  const res = await fetch(`${BASE_URL}api/reports/daily/trend-day?${params}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Trend day failed (${res.status})`);
  return body;
}

/** One page of compact findings for the bell popup (15 at a time). */
export async function fetchDailyReportList(date, { offset = 0, limit = 15, exclude = [] } = {}) {
  const params = new URLSearchParams({ list: "1", offset: String(offset), limit: String(limit) });
  if (date) params.set("date", date);
  if (exclude.length) params.set("exclude", exclude.join(","));
  const res = await fetch(`${BASE_URL}api/reports/daily?${params}`);
  if (!res.ok) throw new Error(`Daily report list failed (${res.status})`);
  return res.json();
}

/** Just the finding count for a day (top-bar bell). */
export async function fetchDailyReportSummary(date, exclude = []) {
  const params = new URLSearchParams({ summary: "1" });
  if (date) params.set("date", date);
  if (exclude.length) params.set("exclude", exclude.join(","));
  const res = await fetch(`${BASE_URL}api/reports/daily?${params}`);
  if (!res.ok) throw new Error(`Daily report summary failed (${res.status})`);
  return res.json();
}

/** Who checked which report + comment counts for a day: { findings: { [id]: { comments, check: { checked, by, at } | null } } } */
export async function fetchReportActivity(date) {
  const res = await fetch(`${BASE_URL}api/reports/activity?${new URLSearchParams({ date })}`);
  if (!res.ok) throw new Error(`Report activity failed (${res.status})`);
  return res.json();
}

/** One report's comments (oldest first) and its checked history. */
export async function fetchReportComments(date, findingId) {
  const res = await fetch(`${BASE_URL}api/reports/comments?${new URLSearchParams({ date, findingId })}`);
  if (!res.ok) throw new Error(`Comments failed (${res.status})`);
  return res.json();
}

async function postJson(path, body, method = "POST") {
  const res = await fetch(`${BASE_URL}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${path} failed (${res.status})`);
  return data;
}

export function addReportComment({ date, findingId, text, by, role, title }) {
  return postJson("api/reports/comments", { date, findingId, text, by, role, title });
}

export function deleteReportComment(id, by) {
  return postJson(`api/reports/comments/${encodeURIComponent(id)}?${new URLSearchParams({ by })}`, { by }, "DELETE");
}

export function setReportChecked({ date, findingId, checked, by, role, title }) {
  return postJson("api/reports/check", { date, findingId, checked, by, role, title });
}

/**
 * Fetches production data for a period (or single day → 3 sections: Daily/Weekly/Monthly).
 * Returns { isSingleDay, sections: { [label]: { Kensa, Press, SRS, Slit } } }
 */
export async function fetchProductionByPeriod(factory, from, to, partNumbers = [], serialNumbers = [], advancedFilters = []) {
  const isSingleDay = from === to;
  if (isSingleDay) {
    const base  = new Date(from);
    const wkStart = new Date(base); wkStart.setDate(base.getDate() - 6);
    const moStart = new Date(base); moStart.setDate(base.getDate() - 29);
    const [daily, weekly, monthly] = await Promise.all([
      _fetchRange(factory, from, from, partNumbers, serialNumbers, advancedFilters),
      _fetchRange(factory, _fmtDate(wkStart), from, partNumbers, serialNumbers, advancedFilters),
      _fetchRange(factory, _fmtDate(moStart), from, partNumbers, serialNumbers, advancedFilters),
    ]);
    return { isSingleDay: true, sections: { Daily: daily, Weekly: weekly, Monthly: monthly } };
  }
  const data = await _fetchRange(factory, from, to, partNumbers, serialNumbers, advancedFilters);
  return { isSingleDay: false, sections: { Period: data } };
}

export async function fetchCombinedSensorData(date) {
  const key = `sensor_all_${date}`;
  const cached = _getCached(key, SENSOR_TTL);
  if (cached) return cached;

  const empty = {
    sensors: [],
    highestTemp: null,
    averageHumidity: null,
    wbgt: null,
    sensorCount: 0,
    hasData: false,
    factoryCount: 0,
    activeFactoryCount: 0,
  };

  try {
    const factories = await fetchMasterFactories();
    const settled = await Promise.allSettled(factories.map((factory) => fetchSensorData(factory, date)));
    const summaries = settled
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value);

    const active = summaries.filter((item) => item?.hasData);
    const highestTemps = active.map((item) => item.highestTemp).filter((value) => value !== null);
    const humidities = active.map((item) => item.averageHumidity).filter((value) => value !== null);
    const wbgtValues = active.map((item) => item.wbgt).filter((value) => value !== null);

    const result = {
      sensors: active.flatMap((item) => item?.sensors || []),
      highestTemp: highestTemps.length ? Math.max(...highestTemps) : null,
      averageHumidity: _averageMetric(humidities, 1),
      wbgt: wbgtValues.length ? Math.max(...wbgtValues) : null,
      sensorCount: active.reduce((sum, item) => sum + (Number(item?.sensorCount) || 0), 0),
      hasData: active.length > 0,
      factoryCount: factories.length,
      activeFactoryCount: active.length,
    };

    _setCache(key, result);
    return result;
  } catch {
    return empty;
  }
}

export async function fetchCombinedEnvironmentalData() {
  const key = "env_all";
  const cached = _getCached(key, ENV_TTL);
  if (cached) return cached;

  return _withInFlight(key, async () => {
    const overview = await _fetchEnvironmentalOverview();
    const snapshots = Object.values(overview)
      .map((snapshot) => _normalizeEnvSnapshot(snapshot, "combined"))
      .filter(Boolean);

    if (!snapshots.length) {
      const fallback = { ..._defaultEnv(), coordinateSource: "combined" };
      _setCache(key, fallback);
      return fallback;
    }

    const temperatures = snapshots.map((item) => item.temperature).filter((value) => value !== null && value !== undefined);
    const humidities = snapshots.map((item) => item.humidity).filter((value) => value !== null && value !== undefined);
    const co2Values = snapshots.map((item) => item.co2).filter((value) => value !== null && value !== undefined);

    const result = {
      temperature: _averageMetric(temperatures, 1),
      humidity: _averageMetric(humidities, 0),
      co2: _averageMetric(co2Values, 0),
      timestamp: Math.max(...snapshots.map((item) => item.timestamp || 0), Date.now()),
      isDefault: snapshots.every((item) => item.isDefault),
      coordinateSource: "combined",
    };

    _setCache(key, result);
    return result;
  });
}

// ─── Manufacturing lot lookup ──────────────────────────────────────────────────
export async function checkMaterialSebanggo(hinban) {
  const res = await fetch(BASE_URL + "api/check-material-sebanggo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ 品番: hinban }),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

export async function lookupMaterialLot(hinban, lotNumber, sebanggo) {
  const res = await fetch(BASE_URL + "api/material-lot-lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ 品番: hinban, 材料ロット: lotNumber, 材料背番号: sebanggo }),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

// ─── Master image lookup ──────────────────────────────────────────────────────
export async function fetchMasterImage(hinban, sebanggo) {
  try {
    if (hinban) {
      const r = await query("Sasaki_Coating_MasterDB", "masterDB",
        { 品番: hinban },
        { projection: { imageURL: 1, 品番: 1, 背番号: 1, 品名: 1 } }
      );
      if (r?.length && r[0].imageURL) return r[0];
    }
    if (sebanggo) {
      const r = await query("Sasaki_Coating_MasterDB", "masterDB",
        { 背番号: sebanggo },
        { projection: { imageURL: 1, 品番: 1, 背番号: 1, 品名: 1 } }
      );
      if (r?.length && r[0].imageURL) return r[0];
    }
    return null;
  } catch {
    return null;
  }
}

// ─── Master DB page (React migration) ────────────────────────────────────────
const MASTER_FACTORY_COLLECTIONS = ["kensaDB", "pressDB", "SRSDB", "slitDB"];

export function getMasterCollectionConfig(tabKey = "masterDB") {
  if (tabKey === "materialDB") {
    return { collectionName: "materialMasterDB3", baseQuery: {} };
  }
  if (tabKey === "factoryDB") {
    return { collectionName: "factoryDB", baseQuery: {} };
  }
  if (tabKey === "setsubiDB") {
    return { collectionName: "setsubiDB", baseQuery: {} };
  }

  if (tabKey === "processDB") {
    return { collectionName: "processMasterDB", baseQuery: {} };
  }
  if (tabKey === "bomDB") {
    return { collectionName: "bomMasterDB", baseQuery: {} };
  }
  if (tabKey === "equipmentHistoryDB") {
    return { collectionName: "equipmentHistoryDB", baseQuery: {} };
  }
  if (tabKey === "ncBladeDB") {
    return { collectionName: "NCBladeDB", baseQuery: {} };
  }
  return { collectionName: "masterDB", baseQuery: {} };
}

export async function fetchMasterPage({
  tabKey = "masterDB",
  page = 1,
  limit = 25,
  sort = { column: null, direction: 1 },
  simpleFilters = {},
  advancedFilters = {},
  searchTags = [],
  searchFields = [],
  searchLogicMode = "OR",
} = {}) {
  const { collectionName, baseQuery } = getMasterCollectionConfig(tabKey);
  const result = await _postJson("api/masterdb/paginate", {
    collectionName,
    baseQuery,
    page,
    limit,
    sort,
    simpleFilters,
    advancedFilters,
    searchTags,
    searchFields,
    searchLogicMode,
  });

  return {
    data: Array.isArray(result?.data) ? result.data : [],
    totalCount: Number(result?.totalCount) || 0,
    filteredCount: Number(result?.filteredCount) || 0,
    withImageCount: Number(result?.withImageCount) || 0,
    totalPages: Number(result?.totalPages) || 0,
  };
}

export async function fetchMasterSchema(tabKey = "masterDB") {
  const { collectionName, baseQuery } = getMasterCollectionConfig(tabKey);
  const query = new URLSearchParams({
    collection: collectionName,
    query: JSON.stringify(baseQuery),
  });
  const cacheKey = `master_schema_${tabKey}`;
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const result = await _getJson(`api/masterdb/schema?${query.toString()}`);
  const fields = Array.isArray(result) ? result : [];
  _setCache(cacheKey, fields);
  return fields;
}

export async function fetchMasterDistinctField(field, tabKey = "masterDB") {
  const { collectionName, baseQuery } = getMasterCollectionConfig(tabKey);
  const cacheKey = `master_distinct_${tabKey}_${field}`;
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const result = await _postJson("api/distinct", {
    dbName: "Sasaki_Coating_MasterDB",
    collectionName,
    field,
    filter: baseQuery,
  });
  const values = Array.isArray(result?.values) ? result.values : [];
  _setCache(cacheKey, values);
  return values;
}

export async function fetchMasterFilterOptions(tabKey = "masterDB") {
  const cacheKey = `master_filter_options_${tabKey}`;
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const processEndpoint = tabKey === "materialDB"
    ? "api/masterdb/materials"
    : "api/masterdb/equipment";

  const [factoryResult, rlResult, colorResult, processResult] = await Promise.all([
    _postJson("api/factories/batch", { collections: MASTER_FACTORY_COLLECTIONS }),
    _getJson("api/masterdb/rl"),
    _getJson("api/masterdb/colors"),
    _getJson(processEndpoint),
  ]);

  const factories = Object.values(factoryResult?.results || {}).flatMap((entry) =>
    Array.isArray(entry?.factories) ? entry.factories : []
  );
  const uniqueFactories = [...new Set(factories.filter((value) => value && String(value).trim()))].sort((a, b) =>
    String(a).localeCompare(String(b), "ja")
  );

  const options = {
    factories: uniqueFactories,
    rl: Array.isArray(rlResult?.data) ? rlResult.data : [],
    colors: Array.isArray(colorResult?.data) ? colorResult.data : [],
    processes: Array.isArray(processResult?.data) ? processResult.data : [],
  };

  _setCache(cacheKey, options);
  return options;
}

export async function createMasterRecord({ data, username, role, tabKey = "masterDB" }) {
  const { collectionName } = getMasterCollectionConfig(tabKey);
  return _postJson("submitToMasterDB", {
    data,
    username,
    role,
    collectionName,
  });
}

export async function updateMasterRecord({ recordId, updates, username, role, tabKey = "masterDB" }) {
  const { collectionName } = getMasterCollectionConfig(tabKey);
  return _postJson("updateMasterRecord", {
    recordId,
    updates,
    username,
    role,
    collectionName,
  });
}

export async function deleteMasterRecord({ recordId, username, role, tabKey = "masterDB" }) {
  const { collectionName } = getMasterCollectionConfig(tabKey);
  return _postJson("queries", {
    dbName: "Sasaki_Coating_MasterDB",
    collectionName,
    query: { _id: recordId },
    delete: true,
    username,
    role,
  });
}

export async function uploadMasterImage({ base64, recordId, username, tabKey = "masterDB", label = "main" }) {
  const { collectionName } = getMasterCollectionConfig(tabKey);
  return _postJson("uploadMasterImage", {
    base64,
    label,
    recordId,
    username,
    collectionName,
  });
}

export async function fetchMasterRecordIds({ query, tabKey = "masterDB" }) {
  const { collectionName } = getMasterCollectionConfig(tabKey);
  const result = await _postJson("api/masterdb/ids", {
    collectionName,
    query,
  });
  return Array.isArray(result) ? result : [];
}

export async function batchUpdateMasterRecords({ recordIds, updates, username, tabKey = "masterDB" }) {
  const { collectionName } = getMasterCollectionConfig(tabKey);
  return _postJson("batchUpdateMasterRecords", {
    recordIds,
    updates,
    username,
    collectionName,
  });
}

// ─── Product PDFs (梱包 / 検査基準 / 3点照合) ───────────────────────────────
// ─── Worker / user name lookup ────────────────────────────────────────────────
export async function fetchWorkerNames() {
  const [workers, users] = await Promise.all([
    query("Sasaki_Coating_MasterDB", "workerDB", {}, { projection: { Name: 1 } }),
    query("Sasaki_Coating_MasterDB", "users", {}, { projection: { firstName: 1, lastName: 1 } }),
  ]);
  const fromWorkers = (Array.isArray(workers) ? workers : [])
    .map((w) => String(w.Name || "").trim())
    .filter(Boolean);
  const fromUsers = (Array.isArray(users) ? users : [])
    .map((u) => [u.firstName, u.lastName].filter(Boolean).join(" ").trim())
    .filter(Boolean);
  return [...new Set([...fromWorkers, ...fromUsers])].sort((a, b) =>
    a.localeCompare(b, "ja")
  );
}

export async function createWorkerRecord(name) {
  return _postJson("submitToMasterDB", {
    data: { Name: String(name).trim() },
    username: "system",
    role: "admin",
    collectionName: "workerDB",
  });
}

// ─── Equipment history (submittedDB › setsubiHistory) ─────────────────────────

export async function fetchSetsubiHistoryRecords({ factory, equipmentId, status, search, dateFrom, dateTo, page = 1, limit = 50, sortColumn, sortDir = "desc" } = {}) {
  const params = new URLSearchParams();
  if (factory) params.append("factory", factory);
  if (equipmentId) params.append("equipmentId", equipmentId);
  if (status) params.append("status", status);
  if (search) params.append("search", search);
  if (dateFrom) params.append("dateFrom", dateFrom);
  if (dateTo) params.append("dateTo", dateTo);
  params.append("page", page);
  params.append("limit", limit);
  if (sortColumn) params.append("sortColumn", sortColumn);
  params.append("sortDir", sortDir);

  const res = await fetch(`${BASE_URL}api/setsubi-history?${params.toString()}`);
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function createSetsubiHistoryRecord(data) {
  return _postJson("queries", {
    dbName: "submittedDB",
    collectionName: "setsubiHistory",
    insertData: { ...data, createdAt: new Date().toISOString() },
  });
}

export async function updateSetsubiHistoryRecord(id, data) {
  return _postJson("queries", {
    dbName: "submittedDB",
    collectionName: "setsubiHistory",
    query: { _id: id },
    update: { $set: { ...data, updatedAt: new Date().toISOString() } },
  });
}

function normalizePaginatedItems(result) {
  if (Array.isArray(result)) {
    return {
      items: result,
      page: 1,
      limit: result.length,
      total: result.length,
      totalPages: 1,
    };
  }

  return {
    items: Array.isArray(result?.items) ? result.items : [],
    page: Number(result?.page) || 1,
    limit: Number(result?.limit) || 25,
    total: Number(result?.total) || 0,
    totalPages: Number(result?.totalPages) || 1,
  };
}

export async function fetchProductPDFProducts() {
  const cacheKey = "product_pdf_products_v2";
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const products = await query(
    "Sasaki_Coating_MasterDB",
    "masterDB",
    {},
    { projection: { 背番号: 1, モデル: 1, 品番: 1, 工場: 1 } }
  );

  const nextProducts = Array.isArray(products) ? products : [];
  _setCache(cacheKey, nextProducts);
  return nextProducts;
}

export async function fetchProductPDFsByType({
  pdfType,
  page = 1,
  limit = 25,
  searchQuery = "",
  model = "",
  sortField = "uploadedAt",
  sortDir = "desc",
  includeHinban = true,
} = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  if (includeHinban) query.set("includeHinban", "1");
  if (searchQuery) query.set("q", searchQuery);
  if (model) query.set("model", model);
  if (sortField) query.set("sortField", sortField);
  if (sortDir) query.set("sortDir", sortDir);

  const result = await _getJson(`api/product-pdfs-by-type/${encodeURIComponent(pdfType)}?${query.toString()}`);
  return normalizePaginatedItems(result);
}

export async function checkExistingProductPDFs({ pdfType, serialNumbers = [] }) {
  return _postJson("api/check-existing-pdfs", {
    pdfType,
    背番号Array: serialNumbers,
  });
}

export async function uploadProductPDFFile({
  pdfType,
  serialNumbers = [],
  pdfBase64,
  fileName,
  uploadedBy,
  resolutions = {},
}) {
  return _postJson("api/upload-product-pdf", {
    pdfType,
    背番号Array: serialNumbers,
    pdfBase64,
    fileName,
    uploadedBy,
    resolutions,
  });
}

export async function uploadProductPDFImage({ documentId, imageBase64, pdfType }) {
  return _postJson("api/upload-pdf-image", {
    documentId,
    imageBase64,
    pdfType,
  });
}

export async function batchDeleteProductPDFs(documentIds = []) {
  return _postJson("api/product-pdf-batch-delete", {
    documentIds,
  });
}

export async function deleteProductPDF(documentId) {
  return _deleteJson(`api/product-pdf/${encodeURIComponent(documentId)}`);
}

export async function fetchProductPDFTrash({ page = 1, limit = 25 } = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const result = await _getJson(`api/product-pdfs-trash?${query.toString()}`);
  return normalizePaginatedItems(result);
}

export async function recoverProductPDF(documentId) {
  return _postJson(`api/product-pdf-recover/${encodeURIComponent(documentId)}`, {});
}

export async function permanentlyDeleteProductPDF(documentId) {
  return _deleteJson(`api/product-pdf-permanent/${encodeURIComponent(documentId)}`);
}

// ─── Material PDFs ─────────────────────────────────────────────────────────────

export async function fetchMaterialPDFMaterials() {
  const cacheKey = "material_pdf_materials";
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const materials = await query(
    "Sasaki_Coating_MasterDB",
    "materialMasterDB3",
    {},
    { projection: { "品目マスタ.図番": 1, "品目マスタ.品名": 1, 品番: 1, "品目マスタ.工程コード": 1 } }
  );

  const nextMaterials = Array.isArray(materials) ? materials.map(m => ({
    ...m,
    図番: m.品目マスタ?.図番 || m.図番,
    品名: m.品目マスタ?.品名 || m.品名,
    工程コード: m.品目マスタ?.工程コード || m.工程コード
  })) : [];
  _setCache(cacheKey, nextMaterials);
  return nextMaterials;
}

export async function fetchMaterialPDFsByType({
  pdfType,
  page = 1,
  limit = 25,
  searchQuery = "",
  processCode = "",
  sortField = "uploadedAt",
  sortDir = "desc",
  includeHinban = true,
} = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  if (includeHinban) query.set("includeHinban", "1");
  if (searchQuery) query.set("q", searchQuery);
  if (processCode) query.set("processCode", processCode);
  if (sortField) query.set("sortField", sortField);
  if (sortDir) query.set("sortDir", sortDir);

  const result = await _getJson(`api/material-pdfs-by-type/${encodeURIComponent(pdfType)}?${query.toString()}`);
  return normalizePaginatedItems(result);
}

export async function checkExistingMaterialPDFs({ pdfType, drawingNumbers = [] }) {
  return _postJson("api/check-existing-material-pdfs", {
    pdfType,
    図番Array: drawingNumbers,
  });
}

export async function uploadMaterialPDFFile({
  pdfType,
  drawingNumbers = [],
  pdfBase64,
  fileName,
  uploadedBy,
  resolutions = {},
  excludedMaterialIds = [],
}) {
  return _postJson("api/upload-material-pdf", {
    pdfType,
    図番Array: drawingNumbers,
    pdfBase64,
    fileName,
    uploadedBy,
    resolutions,
    excludedMaterialIds,
  });
}

export async function uploadMaterialPDFImage({ documentId, imageBase64, pdfType }) {
  return _postJson("api/upload-material-pdf-image", {
    documentId,
    imageBase64,
    pdfType,
  });
}

export async function batchDeleteMaterialPDFs(documentIds = []) {
  return _postJson("api/material-pdf-batch-delete", {
    documentIds,
  });
}

export async function deleteMaterialPDF(documentId) {
  return _deleteJson(`api/material-pdf/${encodeURIComponent(documentId)}`);
}

export async function fetchMaterialPDFTrash({ page = 1, limit = 25 } = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const result = await _getJson(`api/material-pdfs-trash?${query.toString()}`);
  return normalizePaginatedItems(result);
}

export async function recoverMaterialPDF(documentId) {
  return _postJson(`api/material-pdf-recover/${encodeURIComponent(documentId)}`, {});
}

export async function permanentlyDeleteMaterialPDF(documentId) {
  return _deleteJson(`api/material-pdf-permanent/${encodeURIComponent(documentId)}`);
}

// ─── Furyo Kanri (不良管理) ──────────────────────────────────────────────────
export async function fetchFuryoModels() {
  const cacheKey = "furyo_models";
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const result = await query(
    "Sasaki_Coating_MasterDB",
    "masterDB",
    {},
    {
      aggregation: [
        { $group: { _id: "$モデル" } },
        { $sort: { _id: 1 } },
      ],
    }
  );

  const models = (Array.isArray(result) ? result : [])
    .map((item) => item?._id)
    .filter((value) => value && String(value).trim() !== "")
    .map((value) => String(value));

  _setCache(cacheKey, models);
  return models;
}

export async function fetchDefectDefinitions(model = "") {
  const query = model
    ? `?${new URLSearchParams({ model }).toString()}`
    : "";
  const result = await _getJson(`defectDefinitions${query}`);
  return Array.isArray(result) ? result : [];
}

export async function saveDefectDefinition({ model, counters, countersEn, username }) {
  return _postJson("defectDefinitions", {
    model,
    counters,
    counters_en: countersEn,
    username,
  });
}

// ─── 不良管理: defect master + per-process lists + per-model differences ─────
export async function fetchDefectCatalog() {
  const result = await _getJson("defectCatalog");
  return Array.isArray(result) ? result : [];
}

// action: "create" | "update" | "delete" | "restore"
export async function saveDefectCatalogItem({ action, id, jp, en, pt, username }) {
  return _postJson("defectCatalog", { action, id, jp, en, pt, username });
}

// Base lists: [{ process, items: [id], updatedAt, updatedBy }]
export async function fetchProcessDefectDefinitions() {
  const result = await _getJson("processDefectDefinitions");
  return Array.isArray(result) ? result : [];
}

export async function saveProcessDefectDefinition({ process, items, username }) {
  return _postJson("processDefectDefinitions", { process, items, username });
}

// Per-model differences: [{ process, model, hidden: [id], extras: [id], updatedAt, updatedBy }]
export async function fetchModelDefectOverrides(process = "") {
  const query = process ? `?${new URLSearchParams({ process }).toString()}` : "";
  const result = await _getJson(`modelDefectOverrides${query}`);
  return Array.isArray(result) ? result : [];
}

export async function saveModelDefectOverride({ process, model, sources, hidden, extras, username }) {
  return _postJson("modelDefectOverrides", { process, model, sources, hidden, extras, username });
}

// Per-品番 settings (set from the per-factory card): [{ process, 品番, 工場, sources, hidden, extras, ... }]
export async function fetchHinbanDefectOverrides(process = "") {
  const query = process ? `?${new URLSearchParams({ process }).toString()}` : "";
  const result = await _getJson(`hinbanDefectOverrides${query}`);
  return Array.isArray(result) ? result : [];
}

// Same setting for every listed 品番; remove: true (or a base-only setting) deletes their settings
export async function saveHinbanDefectOverrides({ process, hinbans, factory, sources, hidden, extras, remove = false, username }) {
  return _postJson("hinbanDefectOverrides", { process, hinbans, factory, sources, hidden, extras, remove, username });
}

// Defect sets (不良セット): named groups of master defects, shared across processes
export async function fetchDefectSets() {
  const result = await _getJson("defectSets");
  return Array.isArray(result) ? result : [];
}

// action: "create" | "update" | "delete" (delete is refused while models use the set)
export async function saveDefectSet({ action, id, name, items, username }) {
  return _postJson("defectSets", { action, id, name, items, username });
}

// Remove a set from some models ({ process, model } targets) or from all of them
export async function detachDefectSet({ setId, targets, all, username }) {
  return _postJson("defectSets/detach", { setId, targets, all, username });
}

export async function fetchFuryoModelProducts(model) {
  return query(
    "Sasaki_Coating_MasterDB",
    "masterDB",
    { モデル: model },
    {
      projection: { 背番号: 1, 品番: 1, 品名: 1, imageURL: 1, _id: 0 },
    }
  );
}

// ─── Maintenance Check Forms ──────────────────────────────────────────────────
export async function fetchCheckFormTemplates(factory) {
  const q = factory ? { 工場: factory } : {};
  return query("Sasaki_Coating_MasterDB", "checkFormTemplatesDB", q, { sort: { createdAt: -1 } });
}

export async function fetchCheckFormReferenceImages(folderKey) {
  const normalizedFolderKey = String(folderKey || "").trim();
  if (!normalizedFolderKey) return { folderKey: "", images: [] };
  return _getJson(`api/check-forms/reference-images?folderKey=${encodeURIComponent(normalizedFolderKey)}`);
}

export async function fetchCheckFormReferenceImageSource(imageURL) {
  const normalizedImageURL = String(imageURL || "").trim();
  if (!normalizedImageURL) {
    throw new Error("imageURL is required");
  }

  return _postJson("api/check-forms/reference-images/source", { imageURL: normalizedImageURL });
}

export async function uploadCheckFormReferenceImage({ base64, folderKey, username }) {
  return _postJson("api/check-forms/reference-images", { base64, folderKey, username });
}

export function formatWorkerNames(val) {
  if (!val) return "";
  if (Array.isArray(val)) {
    const names = val
      .map((item) => (typeof item === "object" ? (item?.name || item?.Name || "") : String(item).trim()))
      .filter(Boolean);
    return names.length > 0 ? names.join(", ") : "";
  }
  if (typeof val === "object") {
    return val.name || val.Name || JSON.stringify(val);
  }
  return String(val).trim();
}

export async function createCheckFormTemplate(draft, username) {
  return _postJson("submitToMasterDB", {
    data: {
      ...draft,
      createdBy: username,
      createdAt: new Date().toISOString(),
      updatedBy: null,
      updatedAt: null,
    },
    username,
    role: "admin",
    collectionName: "checkFormTemplatesDB",
  });
}

export async function updateCheckFormTemplate(id, updates, username) {
  return _postJson("updateMasterRecord", {
    recordId: id,
    updates: { ...updates, updatedBy: username, updatedAt: new Date().toISOString() },
    username,
    role: "admin",
    collectionName: "checkFormTemplatesDB",
  });
}

export async function deleteCheckFormTemplate(recordId, username) {
  return _postJson("queries", {
    dbName: "Sasaki_Coating_MasterDB",
    collectionName: "checkFormTemplatesDB",
    query: { _id: recordId },
    delete: true,
    username,
    role: "admin",
  });
}

function normalizeMongoDate(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value.$date) return value.$date;
  return "";
}

function normalizeId(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object" && typeof value.$oid === "string") return value.$oid;
  if (typeof value?.toHexString === "function") return value.toHexString();
  if (typeof value?.toString === "function") {
    const stringValue = value.toString();
    return stringValue === "[object Object]" ? "" : stringValue;
  }
  return "";
}

function normalizeCheckFormAnswerValue(answer) {
  if (answer.type === "toggle") {
    return String(answer.status ?? answer.value ?? "").trim().toLowerCase();
  }
  if (answer.displayValue !== undefined && answer.displayValue !== null && answer.displayValue !== "") {
    return answer.displayValue;
  }
  return answer.value ?? "";
}

function normalizeCheckFormResponses(answers = []) {
  return answers.reduce((responseMap, answer) => {
    responseMap[answer.fieldId] = normalizeCheckFormAnswerValue(answer);
    if (answer.fieldPhotoURL) {
      responseMap[`${answer.fieldId}_photo`] = answer.fieldPhotoURL;
    }
    return responseMap;
  }, {});
}

function pickFirstNonEmptyDate(...candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string" && !candidate.trim()) continue;
    const normalized = normalizeMongoDate(candidate);
    if (normalized) return normalized;
  }
  return "";
}

function normalizeCheckFormRecord(record) {
  if (!record || typeof record !== "object") return null;

  const answers = Array.isArray(record.answers) ? record.answers : [];
  const derivedHasNg = answers.some((answer) => {
    const status = String(answer.status ?? "").trim().toLowerCase();
    return status === "ng" || status === "out-of-range";
  }) || (Array.isArray(record.tickets) && record.tickets.length > 0);

  return {
    ...record,
    formId: String(record.formId ?? record.templateId ?? ""),
    formName: record.formName ?? record.templateName ?? "",
    schedule: String(record.schedule ?? "").trim().toLowerCase(),
    machineId: String(record.machineId ?? record.equipmentId ?? ""),
    machineName: record.machineName ?? record["加工設備"] ?? "",
    completedBy: formatWorkerNames(record.completedBy ?? record.workerName ?? record.Worker_Name ?? ""),
    completedAt: pickFirstNonEmptyDate(
      record.completedAt,
      record.submittedAtClient,
      record.createdAt,
      record.updatedAt,
      record.submittedAt
    ),
    periodStart: record.periodStart ?? record.startDate ?? "",
    periodEnd: record.periodEnd ?? record.startDate ?? "",
    factory: record.factory ?? record.工場 ?? "",
    hasNG: typeof record.hasNG === "boolean" ? record.hasNG : derivedHasNg,
    answers,
    responses: record.responses ?? normalizeCheckFormResponses(answers),
  };
}

function normalizeNgStatusHistoryEntry(entry) {
  if (!entry || typeof entry !== "object") return null;

  return {
    action: String(entry.action ?? "").trim(),
    comment: String(entry.comment ?? entry.note ?? "").trim(),
    fixReason: String(entry.fixReason ?? "").trim(),
    reason: String(entry.reason ?? "").trim(),
    imageURLs: Array.isArray(entry.imageURLs) ? entry.imageURLs.filter(Boolean) : [],
    fromStatus: String(entry.fromStatus ?? "").trim().toLowerCase(),
    timestamp: normalizeMongoDate(entry.timestamp ?? entry.createdAt ?? entry.updatedAt),
    toStatus: String(entry.toStatus ?? "").trim().toLowerCase(),
    user: String(entry.user ?? entry.actorName ?? "").trim(),
    username: String(entry.username ?? entry.actorUsername ?? "").trim(),
  };
}

function isAnswerValueOkOrInRange(report) {
  const ansStr = String(report.answerValue ?? report.value ?? "").trim();
  const lower = ansStr.toLowerCase();
  if (lower === "ok" || lower === "合格" || lower === "正常" || lower === "なし" || lower === "適用") {
    return true;
  }
  if (lower === "ng" || lower === "不合格" || lower === "異常" || lower === "あり") {
    return false;
  }
  // Check numeric min/max if defined
  const min = report.min !== null && report.min !== undefined && report.min !== "" ? Number(report.min) : null;
  const max = report.max !== null && report.max !== undefined && report.max !== "" ? Number(report.max) : null;
  if ((min !== null || max !== null) && ansStr !== "") {
    const num = Number(ansStr);
    if (!Number.isNaN(num)) {
      const isOutOfRange = (min !== null && !Number.isNaN(min) && num < min) || (max !== null && !Number.isNaN(max) && num > max);
      return !isOutOfRange;
    }
  }
  return false;
}

function normalizeNgReport(report) {
  const rawType = String(report.ticketType ?? report.type ?? report.ticket_type ?? report.ticketCategory ?? "").trim().toLowerCase();
  let ticketType = "";
  let isOpt = false;

  if (rawType === "optional") {
    ticketType = "optional";
    isOpt = true;
  } else if (rawType === "defect") {
    ticketType = "defect";
    isOpt = false;
  } else if (report.isOptional === true || report.optional === true || report.required === false) {
    ticketType = "optional";
    isOpt = true;
  } else if (report.isDefect === true || report.required === true) {
    ticketType = "defect";
    isOpt = false;
  } else {
    // When no explicit ticketType is set in ngReportsDB, answerValue "OK" (or in-range) indicates an optional ticket
    const isOkAnswer = isAnswerValueOkOrInRange(report);
    if (isOkAnswer) {
      ticketType = "optional";
      isOpt = true;
    } else {
      ticketType = "defect";
      isOpt = false;
    }
  }

  return {
    ...report,
    ticketId: normalizeId(report._id ?? report.ticketId),
    recordId: normalizeId(report.checkFormRecordId ?? report.recordId ?? report.checkFormRecordID),
    fieldId: String(report.fieldId ?? report.checkItemId ?? ""),
    formId: String(report.formId ?? report.templateId ?? ""),
    formName: report.formName ?? report.templateName ?? "",
    machineId: String(report.machineId ?? report.equipmentId ?? ""),
    machineName: report.machineName ?? report["加工設備"] ?? "",
    completedBy: report.completedBy ?? report.workerName ?? "",
    factory: report.factory ?? report.工場 ?? "",
    ticketType,
    isOptional: isOpt,
    isDefect: !isOpt,
    required: report.required ?? !isOpt,
    createdAt: normalizeMongoDate(
      report.createdAt
      ?? report.completedAt
      ?? report.updatedAt
      ?? report.submittedAt
    ),
    fieldLabel: report.fieldLabel ?? "",
    fieldType: report.fieldType ?? "",
    answerValue: report.answerValue ?? report.value ?? "",
    reason: report.reason ?? "",
    imageURLs: Array.isArray(report.imageURLs) ? report.imageURLs.filter(Boolean) : [],
    min: report.min ?? null,
    max: report.max ?? null,
    unit: report.unit ?? "",
    closedAt: normalizeMongoDate(report.closedAt),
    closedBy: report.closedBy ?? "",
    closedByUsername: report.closedByUsername ?? "",
    fixReason: report.fixReason ?? "",
    ticketNo: report.ticketNo ?? null,
    status: report.status ?? "open",
    statusHistory: Array.isArray(report.statusHistory)
      ? report.statusHistory.map(normalizeNgStatusHistoryEntry).filter(Boolean)
      : [],
  };
}

function escapeRegexPattern(value) {
  return String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toDayStartTimestamp(value) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed.getTime();
}

function toDayEndTimestamp(value) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(23, 59, 59, 999);
  return parsed.getTime();
}

function buildMongoIfNullChain(paths = [], fallback = "") {
  return [...paths].reverse().reduce((accumulator, path) => ({ $ifNull: [path, accumulator] }), fallback);
}

function buildMongoStringExpression(paths = [], fallback = "") {
  return { $toString: buildMongoIfNullChain(paths, fallback) };
}

function buildNgTicketNormalizationStages() {
  const createdAtSource = buildMongoIfNullChain(["$createdAt", "$completedAt", "$updatedAt", "$submittedAt"], null);
  const closedAtSource = buildMongoIfNullChain(["$closedAt"], null);
  const imageArraySource = {
    $cond: [
      { $isArray: "$imageURLs" },
      "$imageURLs",
      [],
    ],
  };

  return [
    {
      $project: {
        _id: 1,
        ticketId: { $toString: "$_id" },
        recordId: buildMongoStringExpression(["$checkFormRecordId", "$recordId", "$checkFormRecordID"]),
        fieldId: buildMongoStringExpression(["$fieldId", "$checkItemId"]),
        formId: buildMongoStringExpression(["$formId", "$templateId"]),
        formName: buildMongoStringExpression(["$formName", "$templateName"]),
        machineId: buildMongoStringExpression(["$machineId", "$equipmentId"]),
        machineName: buildMongoStringExpression(["$machineName", "$加工設備"]),
        completedBy: buildMongoStringExpression(["$completedBy", "$workerName"]),
        closedBy: buildMongoStringExpression(["$closedBy"]),
        closedByUsername: buildMongoStringExpression(["$closedByUsername"]),
        factory: buildMongoStringExpression(["$factory", "$工場"]),
        createdAtRaw: createdAtSource,
        closedAtRaw: closedAtSource,
        fieldLabel: buildMongoStringExpression(["$fieldLabel"]),
        fieldType: buildMongoStringExpression(["$fieldType"]),
        answerValue: buildMongoStringExpression(["$answerValue", "$value"]),
        reason: buildMongoStringExpression(["$reason"]),
        imageURLs: imageArraySource,
        min: { $ifNull: ["$min", null] },
        max: { $ifNull: ["$max", null] },
        statusHistory: { $ifNull: ["$statusHistory", []] },
        unit: buildMongoStringExpression(["$unit"]),
        status: { $toLower: buildMongoStringExpression(["$status"], "open") },
        ticketNo: { $ifNull: ["$ticketNo", null] },
      },
    },
    {
      $addFields: {
        createdAt: {
          $convert: {
            input: "$createdAtRaw",
            to: "date",
            onError: null,
            onNull: null,
          },
        },
        closedAt: {
          $convert: {
            input: "$closedAtRaw",
            to: "date",
            onError: null,
            onNull: null,
          },
        },
        imageCount: { $size: "$imageURLs" },
      },
    },
    {
      $addFields: {
        createdAtMs: {
          $convert: {
            input: "$createdAt",
            to: "long",
            onError: null,
            onNull: null,
          },
        },
        hasImages: { $gt: ["$imageCount", 0] },
      },
    },
    {
      $project: {
        createdAtRaw: 0,
        closedAtRaw: 0,
      },
    },
  ];
}

function buildNgTicketTextCondition(field, value, { exact = false } = {}) {
  const normalizedValue = String(value ?? "").trim();
  if (!normalizedValue) return null;

  const escapedValue = escapeRegexPattern(normalizedValue);
  return {
    [field]: {
      $regex: exact ? `^${escapedValue}$` : escapedValue,
      $options: "i",
    },
  };
}

function buildNgTicketKeywordCondition(value) {
  const normalizedValue = String(value ?? "").trim();
  if (!normalizedValue) return null;

  const searchableFields = [
    "recordId",
    "factory",
    "machineName",
    "formName",
    "fieldLabel",
    "fieldType",
    "answerValue",
    "reason",
    "completedBy",
    "status",
  ];

  return {
    $or: searchableFields
      .map((field) => buildNgTicketTextCondition(field, normalizedValue))
      .filter(Boolean),
  };
}

function normalizeNgTicketImageFilterValue(value) {
  const normalizedValue = String(value ?? "").trim().toLowerCase();
  if (normalizedValue === "with images") return true;
  if (normalizedValue === "without images") return false;
  return null;
}

function buildNgTicketAdvancedClauseCondition(clause) {
  if (!clause?.field || !clause?.operator) return null;

  if (clause.field === "keyword") {
    return buildNgTicketKeywordCondition(clause.value);
  }

  if (clause.field === "hasImages") {
    if (clause.operator === "in") {
      const values = (Array.isArray(clause.value) ? clause.value : [clause.value])
        .map(normalizeNgTicketImageFilterValue)
        .filter((value) => value !== null);

      if (!values.length) return null;
      return { hasImages: { $in: [...new Set(values)] } };
    }

    const imageFilterValue = normalizeNgTicketImageFilterValue(clause.value);
    return imageFilterValue === null ? null : { hasImages: imageFilterValue };
  }

  if (clause.type === "date") {
    const fieldName = "createdAtMs";

    if (clause.operator === "range") {
      const startValue = toDayStartTimestamp(clause.valueFrom);
      const endValue = toDayEndTimestamp(clause.valueTo);
      if (startValue == null || endValue == null) return null;

      return {
        [fieldName]: {
          $gte: Math.min(startValue, endValue),
          $lte: Math.max(startValue, endValue),
        },
      };
    }

    const equalsStart = toDayStartTimestamp(clause.value);
    const equalsEnd = toDayEndTimestamp(clause.value);
    if (equalsStart == null || equalsEnd == null) return null;

    if (clause.operator === "equals") {
      return {
        [fieldName]: {
          $gte: equalsStart,
          $lte: equalsEnd,
        },
      };
    }

    if (clause.operator === "greater") {
      return { [fieldName]: { $gt: equalsEnd } };
    }

    if (clause.operator === "less") {
      return { [fieldName]: { $lt: equalsStart } };
    }

    return null;
  }

  if (clause.type === "number") {
    const fieldName = clause.field;

    if (clause.operator === "range") {
      const valueFrom = Number(clause.valueFrom);
      const valueTo = Number(clause.valueTo);
      if (!Number.isFinite(valueFrom) || !Number.isFinite(valueTo)) return null;

      return {
        [fieldName]: {
          $gte: Math.min(valueFrom, valueTo),
          $lte: Math.max(valueFrom, valueTo),
        },
      };
    }

    const comparisonValue = Number(clause.value);
    if (!Number.isFinite(comparisonValue)) return null;

    if (clause.operator === "equals") return { [fieldName]: comparisonValue };
    if (clause.operator === "greater") return { [fieldName]: { $gt: comparisonValue } };
    if (clause.operator === "less") return { [fieldName]: { $lt: comparisonValue } };
    if (clause.operator === "in") {
      const values = (Array.isArray(clause.value) ? clause.value : [clause.value])
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));

      return values.length ? { [fieldName]: { $in: values } } : null;
    }

    return null;
  }

  const fieldName = clause.field;

  if (clause.operator === "contains") {
    return buildNgTicketTextCondition(fieldName, clause.value);
  }

  if (clause.operator === "equals") {
    return buildNgTicketTextCondition(fieldName, clause.value, { exact: true });
  }

  if (clause.operator === "in") {
    const values = (Array.isArray(clause.value) ? clause.value : [clause.value])
      .map((value) => String(value ?? "").trim())
      .filter(Boolean);

    if (!values.length) return null;

    return {
      $or: values.map((value) => buildNgTicketTextCondition(fieldName, value, { exact: true })),
    };
  }

  return null;
}

function buildNgTicketMatchConditions({ advancedFilters = [], filters = {} } = {}) {
  const conditions = [];
  const keywordCondition = buildNgTicketKeywordCondition(filters.keyword);
  if (keywordCondition) conditions.push(keywordCondition);

  const factoryCondition = buildNgTicketTextCondition("factory", filters.factory, { exact: true });
  if (factoryCondition) conditions.push(factoryCondition);

  const statusCondition = buildNgTicketTextCondition("status", filters.status, { exact: true });
  if (statusCondition) conditions.push(statusCondition);

  const startTimestamp = toDayStartTimestamp(filters.startDate);
  const endTimestamp = toDayEndTimestamp(filters.endDate);
  if (startTimestamp != null || endTimestamp != null) {
    const timestampFilter = {};
    if (startTimestamp != null) timestampFilter.$gte = startTimestamp;
    if (endTimestamp != null) timestampFilter.$lte = endTimestamp;
    conditions.push({ createdAtMs: timestampFilter });
  }

  const clausesByField = (Array.isArray(advancedFilters) ? advancedFilters : []).reduce((map, clause) => {
    const fieldKey = String(clause?.field ?? "").trim();
    if (!fieldKey) return map;

    const fieldClauses = map.get(fieldKey) ?? [];
    fieldClauses.push(clause);
    map.set(fieldKey, fieldClauses);
    return map;
  }, new Map());

  clausesByField.forEach((fieldClauses) => {
    const alternatives = fieldClauses
      .map((clause) => buildNgTicketAdvancedClauseCondition(clause))
      .filter(Boolean);

    if (alternatives.length === 1) {
      conditions.push(alternatives[0]);
    } else if (alternatives.length > 1) {
      conditions.push({ $or: alternatives });
    }
  });

  return conditions;
}

function buildNgTicketSortStage(sort = {}) {
  const allowedSortFields = new Map([
    ["createdAt", "createdAtMs"],
    ["factory", "factory"],
    ["machineName", "machineName"],
    ["formName", "formName"],
    ["fieldLabel", "fieldLabel"],
    ["completedBy", "completedBy"],
    ["status", "status"],
    ["imageCount", "imageCount"],
  ]);

  const sortField = allowedSortFields.get(String(sort?.column ?? "").trim()) ?? "createdAtMs";
  const sortDirection = Number(sort?.direction) === 1 ? 1 : -1;

  return {
    [sortField]: sortDirection,
    createdAtMs: sortField === "createdAtMs" ? sortDirection : -1,
    _id: -1,
  };
}

function buildNgTicketFilteredAggregationStages({ filters = {}, advancedFilters = [] } = {}) {
  const matchConditions = buildNgTicketMatchConditions({ filters, advancedFilters });

  return [
    ...buildNgTicketNormalizationStages(),
    ...(matchConditions.length ? [{ $match: { $and: matchConditions } }] : []),
  ];
}

function extractAggregationResultDocument(result) {
  if (Array.isArray(result)) return result[0] ?? {};
  return result ?? {};
}

function mapAggregationFacetValues(items = []) {
  return items
    .map((item) => String(item?._id ?? "").trim())
    .filter(Boolean);
}

export async function fetchCheckFormRecords(formIds = []) {
  if (formIds.length === 0) return [];
  const records = await query(
    "submittedDB",
    "checkFormRecordsDB",
    { $or: [{ formId: { $in: formIds } }, { templateId: { $in: formIds } }] },
    { sort: { completedAt: -1, createdAt: -1 } }
  );

  return Array.isArray(records) ? records.map(normalizeCheckFormRecord) : [];
}

export async function fetchTodayChecklistOverview({ factory = "", date = "" } = {}) {
  const query = new URLSearchParams();
  if (factory) query.set("factory", factory);
  if (date) query.set("date", date);

  const endpoint = query.toString()
    ? `api/check-forms/today-overview?${query.toString()}`
    : "api/check-forms/today-overview";

  return _getJson(endpoint);
}

export async function fetchCheckFormRecordById(recordId) {
  const normalizedRecordId = normalizeId(recordId);
  if (!normalizedRecordId) return null;

  const records = await query(
    "submittedDB",
    "checkFormRecordsDB",
    { _id: normalizedRecordId },
    { limit: 1 }
  );

  if (!Array.isArray(records) || records.length === 0) return null;
  return normalizeCheckFormRecord(records[0]);
}

export async function createCheckFormRecord(data) {
  return _postJson("submitToMasterDB", {
    data: { ...data, submittedAt: new Date().toISOString() },
    username: data.completedBy || "simulator",
    role: "worker",
    collectionName: "checkFormRecordsDB",
    dbName: "submittedDB",
  });
}

export async function createNgReport(data) {
  return _postJson("submitToMasterDB", {
    data: {
      ...data,
      status: String(data?.status ?? "open").trim().toLowerCase() || "open",
      statusHistory: Array.isArray(data?.statusHistory) ? data.statusHistory : [],
      submittedAt: new Date().toISOString(),
    },
    username: data.completedBy || "simulator",
    role: "worker",
    collectionName: "ngReportsDB",
    dbName: "submittedDB",
  });
}

export async function updateNgTicketRecord({ ticketId, update, username, role }) {
  const normalizedTicketId = typeof ticketId === "object"
    ? ticketId
    : normalizeId(ticketId);
  if (!normalizedTicketId) throw new Error("A ticket ID is required.");

  return _postJson("api/check-forms/ng-tickets/update-status", {
    ticketId: normalizedTicketId,
    update,
    username,
    role,
  });
}

export async function fetchNgReports(formIds = []) {
  if (formIds.length === 0) return [];
  const reports = await query("submittedDB", "ngReportsDB",
    { formId: { $in: formIds } },
    { sort: { completedAt: -1 } }
  );

  return Array.isArray(reports) ? reports.map(normalizeNgReport) : [];
}

export async function fetchNgReportsByRecordIds(recordIds = []) {
  if (recordIds.length === 0) return [];
  const reports = await query(
    "submittedDB",
    "ngReportsDB",
    { checkFormRecordId: { $in: recordIds } },
    { sort: { createdAt: -1, completedAt: -1 } }
  );

  return Array.isArray(reports) ? reports.map(normalizeNgReport) : [];
}

export async function fetchNgTicketFilterOptions() {
  const cacheKey = "ngTicketFilterOptions";
  const cached = _getCached(cacheKey, MASTER_TTL);
  if (cached) return cached;

  const options = await _getJson("api/check-forms/ng-tickets/filter-options");
  _setCache(cacheKey, options);
  return options;
}

export async function fetchCheckFormTemplateById(templateId) {
  if (!templateId) return null;
  const response = await fetch(`/api/check-forms/template/${templateId}`);
  if (!response.ok) {
    throw new Error(`Failed to load template (HTTP ${response.status})`);
  }
  const payload = await response.json();
  return payload.template || payload;
}

export async function fetchNgTicketPage({ filters = {}, advancedFilters = [], page = 1, limit = 10, sort = {} } = {}) {
  const payload = await _postJson("api/check-forms/ng-tickets/page", {
    filters,
    advancedFilters,
    page,
    limit,
    sort,
  });

  return {
    data: Array.isArray(payload?.data) ? payload.data.map(normalizeNgReport) : [],
    summary: payload?.summary || { totalTickets: 0, imageTickets: 0, recordCount: 0, machineCount: 0, operatorCount: 0 },
    pagination: payload?.pagination || { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: limit },
  };
}

export async function fetchNgTicketExport({ filters = {}, advancedFilters = [], sort = {} } = {}) {
  const result = await _postJson("api/check-forms/ng-tickets/export", {
    filters,
    advancedFilters,
    sort,
  });

  return Array.isArray(result) ? result.map(normalizeNgReport) : [];
}

export async function fetchNgInspectionCount() {
  const recs = await query(
    "submittedDB",
    "checkFormRecordsDB",
    { hasNG: true },
    { projection: { _id: 1 }, limit: 9999 }
  );
  return Array.isArray(recs) ? recs.length : 0;
}

export async function fetchCameraStreamUrl() {
  const res = await fetch(`${BASE_URL}api/camera-stream-url`);
  const data = await _readJson(res);
  if (!res.ok) throw new Error(data?.error || `Camera stream URL fetch failed (${res.status})`);
  return String(data.url || "");
}

// ─── PCE File Upload ──────────────────────────────────────────────────────────
export async function fetchPceMasterData() {
  return _withInFlight('pce-master-data', async () => {
    const cached = _getCached('pce-master-data', MASTER_TTL);
    if (cached) return cached;
    const data = await _getJson('api/masterdb/pce-data');
    _setCache('pce-master-data', data);
    return data;
  });
}

export async function uploadPceFiles({ fileBase64, sebanggoList, machineSuffix, entries, overwrite }) {
  const res = await fetch(`${BASE_URL}api/pce/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileBase64, sebanggoList, machineSuffix, entries, overwrite }),
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 409 && data.conflicts?.length) {
      const err = new Error(`Already exists in Drive — ${data.conflicts.join(", ")}`);
      err.isConflict = true;
      err.conflicts = data.conflicts;
      throw err;
    }
    const detail = data?.google
      ? JSON.stringify(data.google)
      : data?.details || data?.error || `API ${res.status}`;
    throw new Error(`${data?.error || "Upload failed"} — ${detail}`);
  }
  return data;
}

// ─── Prototype (試作) Registration ─────────────────────────────────────────────
export async function fetchShisakuList({ page = 1, limit = 10, sortColumn = "createdAt", sortDirection = -1 } = {}) {
  const url = new URL(`${BASE_URL}api/shisaku`);
  url.searchParams.set("page", page);
  url.searchParams.set("limit", limit);
  url.searchParams.set("sortColumn", sortColumn);
  url.searchParams.set("sortDirection", sortDirection);
  
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { "Content-Type": "application/json" }
  });
  const data = await _readJson(res);
  if (!res.ok) throw new Error(data?.error || "Failed to fetch prototype list");
  return data;
}

export async function fetchShisaku(id) {
  return _getJson(`api/shisaku/${encodeURIComponent(id)}`);
}

export async function registerShisaku({ shisakuNo, deadline, eventName, modelName, customerName, registeredBy, cybozuLink, createdBy, status, dxfFiles, pdfFiles, pdfImageFiles, pceFiles, colors, materials, boxTypes }) {
  const res = await fetch(`${BASE_URL}api/shisaku/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shisakuNo, deadline, eventName, modelName, customerName, registeredBy, cybozuLink, createdBy, status, dxfFiles, pdfFiles, pdfImageFiles, pceFiles, colors, materials, boxTypes }),
  });
  const data = await _readJson(res);
  if (!res.ok) {
    const detail = data?.google ? JSON.stringify(data.google) : data?.details || data?.error || `API ${res.status}`;
    throw new Error(`${data?.error || "Registration failed"} — ${detail}`);
  }
  return data;
}

export async function updateShisaku(id, { shisakuNo, deadline, eventName, modelName, customerName, registeredBy, cybozuLink, createdBy, status, dxfFiles, pdfFiles, pdfImageFiles, pceFiles, colors, materials, boxTypes }) {
  const res = await fetch(`${BASE_URL}api/shisaku/update/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shisakuNo, deadline, eventName, modelName, customerName, registeredBy, cybozuLink, createdBy, status, dxfFiles, pdfFiles, pdfImageFiles, pceFiles, colors, materials, boxTypes }),
  });
  const data = await _readJson(res);
  if (!res.ok) {
    const detail = data?.google ? JSON.stringify(data.google) : data?.details || data?.error || `API ${res.status}`;
    throw new Error(`${data?.error || "Update failed"} — ${detail}`);
  }
  return data;
}

export async function deleteShisaku(id) {
  return _deleteJson(`api/shisaku/${encodeURIComponent(id)}`);
}

// ─── Prototype Request (試作依頼) ───────────────────────────────────────────────
export async function fetchAvailableShisakuForRequest() {
  const url = new URL(`${BASE_URL}api/shisaku-request/available`);
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { "Content-Type": "application/json" }
  });
  const data = await _readJson(res);
  if (!res.ok) throw new Error(data?.error || "Failed to fetch available prototypes for request");
  return data;
}

export async function fetchShisakuRequestList({ shisakudb_id, page = 1, limit = 30, sortColumn = "createdAt", sortDirection = -1 } = {}) {
  const url = new URL(`${BASE_URL}api/shisaku-request/list`);
  if (shisakudb_id) url.searchParams.set("shisakudb_id", shisakudb_id);
  url.searchParams.set("page", page);
  url.searchParams.set("limit", limit);
  url.searchParams.set("sortColumn", sortColumn);
  url.searchParams.set("sortDirection", sortDirection);
  
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { "Content-Type": "application/json" }
  });
  const data = await _readJson(res);
  if (!res.ok) throw new Error(data?.error || "Failed to fetch prototype request list");
  return data;
}

export async function fetchShisakuRequestGroupedList({ page = 1, limit = 30, sortColumn = "latestDate", sortDirection = -1 } = {}) {
  const url = new URL(`${BASE_URL}api/shisaku-request/grouped-list`);
  url.searchParams.set("page", page);
  url.searchParams.set("limit", limit);
  url.searchParams.set("sortColumn", sortColumn);
  url.searchParams.set("sortDirection", sortDirection);
  
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { "Content-Type": "application/json" }
  });
  const data = await _readJson(res);
  if (!res.ok) throw new Error(data?.error || "Failed to fetch grouped prototype requests");
  return data;
}

export async function registerShisakuRequest({ name, dxf, pdf, pce, okuriPitch, pcPerCycle, color, material, boxType, quantity, shisakudb_id, createdBy, status, orderNumber }) {
  return _postJson("api/shisaku-request/register", { name, dxf, pdf, pce, okuriPitch, pcPerCycle, color, material, boxType, quantity, shisakudb_id, createdBy, status, orderNumber });
}

export async function updateShisakuRequest(id, { name, dxf, pdf, pce, okuriPitch, pcPerCycle, color, material, boxType, quantity, status, orderNumber }) {
  return _postJson(`api/shisaku-request/update/${encodeURIComponent(id)}`, { name, dxf, pdf, pce, okuriPitch, pcPerCycle, color, material, boxType, quantity, status, orderNumber });
}

export async function deleteShisakuRequest(id) {
  return _deleteJson(`api/shisaku-request/${encodeURIComponent(id)}`);
}

export async function bulkDeleteShisakuRequests(ids) {
  return _postJson("api/shisaku-request/bulk-delete", { ids });
}

export async function reorderShisakuRequests(updates) {
  return _postJson("api/shisaku-request/reorder", { updates });
}

export async function translateJapaneseText(text) {
  const query = new URLSearchParams({
    q: text,
    langpair: "ja|en",
  });
  const res = await fetch(`https://api.mymemory.translated.net/get?${query.toString()}`);
  const data = await _readJson(res);

  if (!res.ok) {
    const message = typeof data === "string"
      ? data
      : data?.responseDetails || data?.error || `Translate ${res.status}`;
    throw new Error(message);
  }

  return String(data?.responseData?.translatedText || "").trim();
}

/**
 * Edit an existing submitted record securely.
 * POST /api/approvals/edit-document
 */
export async function editSubmittedRecord(payload) {
  const url = `${BASE_URL}api/approvals/edit-document`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to edit record: ${res.status} - ${errorText}`);
  }
  return res.json();
}

/**
 * Upload maintenance photo to Firebase Storage (via Kurachi backend)
 * POST /api/upload-maintenance-image
 */
export async function uploadMaintenanceImage(payload) {
  const url = `${BASE_URL}api/upload-maintenance-image`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to upload maintenance image: ${res.status} - ${errorText}`);
  }
  return res.json();
}

/**
 * Upload material label photo to Firebase Storage (via Kurachi backend)
 * POST /api/upload-material-label-image
 */
export async function uploadMaterialLabelImage(payload) {
  const url = `${BASE_URL}api/upload-material-label-image`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to upload material label image: ${res.status} - ${errorText}`);
  }
  return res.json();
}

// ─── Export Templates ────────────────────────────────────────────────────────
export async function fetchExportTemplates(processType = "All") {
  const q = processType === "All" ? {} : { processType };
  return _postJson("queries", {
    dbName: "Sasaki_Coating_MasterDB",
    collectionName: "exportTemplatesDB",
    query: q,
    sort: { templateName: 1 }
  });
}

export async function saveExportTemplate(templateData) {
  return _postJson("queries", {
    dbName: "Sasaki_Coating_MasterDB",
    collectionName: "exportTemplatesDB",
    insertData: templateData
  });
}

// ─── Material Lots Analytics ────────────────────────────────────────────────
export async function fetchMaterialLotAnalytics(params = {}) {
  const queryParams = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== "") {
      queryParams.append(key, val);
    }
  });
  const endpoint = `api/analytics/material-lots${queryParams.toString() ? `?${queryParams.toString()}` : ""}`;
  return _getJson(endpoint);
}

// ─── FREYA Industrial AI Copilot ────────────────────────────────────────────
export async function askAICopilot({ prompt, currentPersona, kpiContext, history = [] }) {
  const res = await fetch(`${BASE_URL}api/ai/copilot`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, currentPersona, kpiContext, history })
  });
  const data = await _readJson(res);
  if (!res.ok) throw new Error(data?.error || `AI Copilot request failed (${res.status})`);
  return data;
}

// ─── Production & Quality Analytics ─────────────────────────────────────────
export async function fetchAnalyticsData({
  fromDate,
  toDate,
  collectionName = "kensaDB",
  factoryFilter,
  bans = [],
  partNumbers = [],
  models = [],
  advancedFilters = [],
  userRole = "admin",
  factoryAccess = [],
}) {
  const body = {
    fromDate,
    toDate,
    collectionName,
    userRole,
    factoryAccess,
  };
  if (factoryFilter) body.factoryFilter = factoryFilter;
  if (Array.isArray(bans) && bans.length > 0) body.bans = bans;
  if (Array.isArray(partNumbers) && partNumbers.length > 0) body.partNumbers = partNumbers;
  if (Array.isArray(models) && models.length > 0) body.models = models;
  if (Array.isArray(advancedFilters) && advancedFilters.length > 0) body.advancedFilters = advancedFilters;

  return _postJson("api/analytics-data", body);
}

/**
 * Records behind one bar / slice of the analytics defect charts, with yen loss
 * (pieces x masterDB pricePerPc, same as Financials). Same filter fields as
 * fetchAnalyticsData plus sources: [{ index }] fixed slots / [{ id }] Defects[] ids.
 */
export async function fetchAnalyticsDefectRecords({
  fromDate,
  toDate,
  collectionName = "kensaDB",
  factoryFilter,
  bans = [],
  partNumbers = [],
  advancedFilters = [],
  sources = [],
  limit = 300,
  userRole = "admin",
  factoryAccess = [],
}) {
  const body = { fromDate, toDate, collectionName, sources, limit, userRole, factoryAccess };
  if (factoryFilter) body.factoryFilter = factoryFilter;
  if (Array.isArray(bans) && bans.length > 0) body.bans = bans;
  if (Array.isArray(partNumbers) && partNumbers.length > 0) body.partNumbers = partNumbers;
  if (Array.isArray(advancedFilters) && advancedFilters.length > 0) body.advancedFilters = advancedFilters;
  return _postJson("api/analytics-defect-records", body);
}

/**
 * QC photos of every record in the analytics filter (pressDB: DCP photos per lot,
 * kensaDB: inspection defect photos). countOnly returns just { count, records }.
 */
export async function fetchAnalyticsQcPhotos({
  fromDate,
  toDate,
  collectionName = "kensaDB",
  factoryFilter,
  bans = [],
  partNumbers = [],
  advancedFilters = [],
  countOnly = false,
  userRole = "admin",
  factoryAccess = [],
}) {
  const body = { fromDate, toDate, collectionName, countOnly, userRole, factoryAccess };
  if (factoryFilter) body.factoryFilter = factoryFilter;
  if (Array.isArray(bans) && bans.length > 0) body.bans = bans;
  if (Array.isArray(partNumbers) && partNumbers.length > 0) body.partNumbers = partNumbers;
  if (Array.isArray(advancedFilters) && advancedFilters.length > 0) body.advancedFilters = advancedFilters;
  return _postJson("api/analytics-qc-photos", body);
}

export async function fetchMasterDbProducts(model) {
  const queryParam = model ? `?model=${encodeURIComponent(model)}` : "";
  return _getJson(`api/masterdb/products${queryParam}`);
}

/**
 * Fetch equipment list grouped by factory for Equipment Management / Machine Performance.
 */
export async function fetchEquipmentList() {
  return _getJson("api/equipment/list");
}

/**
 * Fetch detailed production records for equipment analytics.
 * @param {Object} params
 * @param {string} params.startDate
 * @param {string} params.endDate
 * @param {string[]} [params.equipment]
 * @param {string} [params.hinban]
 * @param {string} [params.seiban]
 */
export async function fetchEquipmentData({ startDate, endDate, equipment, hinban, seiban, hinbans, parts } = {}) {
  return _postJson("api/equipment/data", {
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    equipment: Array.isArray(equipment) && equipment.length > 0 ? equipment : undefined,
    hinban: hinban || undefined,
    seiban: seiban || undefined,
    hinbans: Array.isArray(hinbans) && hinbans.length > 0 ? hinbans : undefined,
    parts: Array.isArray(parts) && parts.length > 0 ? parts : undefined,
  });
}

/**
 * Fetch cross-machine part comparison data for given part(s)
 * @param {Object} params
 * @param {string} [params.hinban]
 * @param {string} [params.seiban]
 * @param {Array<{hinban: string, seiban?: string}>} [params.parts]
 * @param {string[]} [params.hinbans]
 * @param {string} [params.startDate]
 * @param {string} [params.endDate]
 */
export async function fetchPartCrossMachineComparison({ hinban, seiban, hinbans, parts, startDate, endDate } = {}) {
  return _postJson("api/equipment/part-comparison", {
    hinban: hinban || undefined,
    seiban: seiban || undefined,
    hinbans: Array.isArray(hinbans) && hinbans.length > 0 ? hinbans : undefined,
    parts: Array.isArray(parts) && parts.length > 0 ? parts : undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
  });
}

// ─── Digital Twin 3D Annotations (Sensors & Cameras Coordinates in MongoDB) ──
export async function fetchTwinAnnotations(factoryName) {
  if (!factoryName) return null;

  // 1. Try dedicated REST endpoint
  try {
    const res = await fetch(`${BASE_URL}api/digital-twin/${encodeURIComponent(factoryName)}/annotations`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && (data.sensors !== null || data.cameras !== null || data.callMonitor !== null)) {
        return {
          sensors: Array.isArray(data.sensors) ? data.sensors : [],
          cameras: Array.isArray(data.cameras) ? data.cameras : [],
          callMonitor: data.callMonitor || null,
          updatedAt: data.updatedAt,
        };
      }
    }
  } catch (_) {
    // fallback to generic queries
  }

  // 2. Fallback to Sasaki_Coating_MasterDB.twinAnnotations via POST /queries
  try {
    const rows = await query("Sasaki_Coating_MasterDB", "twinAnnotations", { factory: factoryName });
    if (rows && rows.length > 0) {
      const doc = rows[0];
      return {
        sensors: Array.isArray(doc.sensors) ? doc.sensors : [],
        cameras: Array.isArray(doc.cameras) ? doc.cameras : [],
        callMonitor: doc.callMonitor || null,
        updatedAt: doc.updatedAt,
      };
    }
  } catch (err) {
    console.warn("fetchTwinAnnotations query fallback failed:", err);
  }

  return null;
}

export async function saveTwinAnnotations(factoryName, { sensors, cameras, callMonitor, username = "admin" }) {
  if (!factoryName) return false;

  const payload = {
    factory: factoryName,
    sensors: Array.isArray(sensors) ? sensors : [],
    cameras: Array.isArray(cameras) ? cameras : [],
    callMonitor: callMonitor || null,
    updatedAt: new Date().toISOString(),
    updatedBy: username,
  };

  let saved = false;

  // 1. Try dedicated REST endpoint
  try {
    const res = await _postJson(`api/digital-twin/${encodeURIComponent(factoryName)}/annotations`, payload);
    if (res?.success) saved = true;
  } catch (_) {
    // fallback to generic queries
  }

  // 2. Fallback: Save directly via POST /queries to MongoDB
  if (!saved) {
    try {
      const existing = await query("Sasaki_Coating_MasterDB", "twinAnnotations", { factory: factoryName });
      if (existing && existing.length > 0) {
        await _postJson("queries", {
          dbName: "Sasaki_Coating_MasterDB",
          collectionName: "twinAnnotations",
          query: { factory: factoryName },
          update: {
            $set: {
              sensors: payload.sensors,
              cameras: payload.cameras,
              callMonitor: payload.callMonitor,
              updatedAt: new Date(),
              updatedBy: username,
            },
          },
        });
      } else {
        await _postJson("queries", {
          dbName: "Sasaki_Coating_MasterDB",
          collectionName: "twinAnnotations",
          insertData: {
            factory: factoryName,
            sensors: payload.sensors,
            cameras: payload.cameras,
            callMonitor: payload.callMonitor,
            createdAt: new Date(),
            updatedAt: new Date(),
            updatedBy: username,
          },
        });
      }
      saved = true;
    } catch (err) {
      console.error("Failed to save twin annotations to MongoDB:", err);
    }
  }

  return saved;
}

export async function resetTwinAnnotations(factoryName) {
  if (!factoryName) return;

  try {
    await fetch(`${BASE_URL}api/digital-twin/${encodeURIComponent(factoryName)}/annotations`, { method: "DELETE" });
  } catch (_) {}

  try {
    await _postJson("queries", {
      dbName: "Sasaki_Coating_MasterDB",
      collectionName: "twinAnnotations",
      query: { factory: factoryName },
      update: {
        $set: {
          sensors: [],
          cameras: [],
          callMonitor: null,
          updatedAt: new Date(),
          _reset: true,
        },
      },
    });
  } catch (_) {}
}





// ─── MDB import (materialMasterDB3 / bomMasterDB / processMasterDB) ─────────
async function _mdbJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

export async function startMdbImportPreview(file, username) {
  const form = new FormData();
  form.append("username", username || "");
  form.append("originalName", file.name);
  form.append("file", file);
  return _mdbJson(await fetch(BASE_URL + "api/masterdb/import-mdb/preview", { method: "POST", body: form }));
}

export async function startMdbImportApply(previewJobId, username) {
  return _mdbJson(
    await fetch(BASE_URL + "api/masterdb/import-mdb/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ previewJobId, username }),
    })
  );
}

export async function getMdbImportJob(jobId) {
  return _mdbJson(await fetch(BASE_URL + `api/masterdb/import-mdb/jobs/${jobId}`));
}
