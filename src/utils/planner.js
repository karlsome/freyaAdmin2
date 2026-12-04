export const PLANNER_CONFIG = {
  workStartTime: "08:45",
  workEndTime: "20:00",
  intervalMinutes: 15,
  defaultCycleTime: 22.5,
  defaultPcPerCycle: 1,
};

export const DEFAULT_BREAKS = [
  { id: "default-lunch", name: "Lunch Break", start: "12:00", end: "12:45", isDefault: true, equipment: null },
  { id: "default-break", name: "Break", start: "15:00", end: "15:15", isDefault: true, equipment: null },
];

const PRODUCT_COLORS = [
  "#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6",
  "#EC4899", "#06B6D4", "#84CC16", "#F97316", "#6366F1",
  "#14B8A6", "#F43F5E", "#A855F7", "#22C55E", "#FBBF24",
  "#E879F9", "#2DD4BF", "#FB7185", "#A3E635", "#818CF8",
];

function hashString(input) {
  let hash = 0;
  const value = String(input || "");

  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(index);
    hash |= 0;
  }

  return Math.abs(hash);
}

function normalizeEquipmentParts(equipment = "") {
  return String(equipment)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function createScheduleId(seed = "") {
  return `sched_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}_${String(seed).slice(0, 8)}`;
}

export function cloneBreaks(breaks = DEFAULT_BREAKS) {
  return (Array.isArray(breaks) ? breaks : DEFAULT_BREAKS).map((item) => ({ ...item }));
}

export function getUserDisplayName(authUser = {}) {
  const firstName = String(authUser?.firstName || "").trim();
  const lastName = String(authUser?.lastName || "").trim();
  const fullName = `${firstName} ${lastName}`.trim();

  return fullName || authUser?.username || "Unknown";
}

export function timeToMinutes(timeStr) {
  if (typeof timeStr !== "string" || !timeStr.includes(":")) return 0;

  const [hoursPart, minutesPart] = timeStr.split(":");
  const hours = Number(hoursPart);
  const minutes = Number(minutesPart);

  if (Number.isNaN(hours) || Number.isNaN(minutes)) return 0;
  return Math.round((hours * 60) + minutes);
}

export function minutesToTime(totalMinutes) {
  const wholeMinutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const hours = Math.floor(wholeMinutes / 60);
  const minutes = wholeMinutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.round((safeSeconds % 3600) / 60);

  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

const _productLookupCache = new WeakMap();

function getProductIndex(products = []) {
  if (!Array.isArray(products) || !products.length) return { bySerial: new Map(), byCode: new Map(), byId: new Map() };
  let index = _productLookupCache.get(products);
  if (!index) {
    const bySerial = new Map();
    const byCode = new Map();
    const byId = new Map();
    products.forEach((p) => {
      if (p.背番号 && !bySerial.has(p.背番号)) bySerial.set(p.背番号, p);
      if (p.品番 && !byCode.has(p.品番)) byCode.set(p.品番, p);
      if (p._id) byId.set(String(p._id), p);
    });
    index = { bySerial, byCode, byId };
    _productLookupCache.set(products, index);
  }
  return index;
}

export function getMatchingProduct(item, products = []) {
  if (!item) return null;

  if (Array.isArray(products) && products.length > 50) {
    const { bySerial, byCode, byId } = getProductIndex(products);
    if (item.背番号 && bySerial.has(item.背番号)) return bySerial.get(item.背番号);
    if (item.品番 && byCode.has(item.品番)) return byCode.get(item.品番);
    if (item._id && byId.has(String(item._id))) return byId.get(String(item._id));
    return null;
  }

  return products.find((product) => (
    (item.背番号 && product.背番号 === item.背番号)
    || (item.品番 && product.品番 === item.品番)
    || (item._id && String(product._id) === String(item._id))
  )) || null;
}

// ─── Per-machine capability overrides (productionCapabilityDB) ──────────────
// capabilities: { "<factory>::<背番号>::<品番>": { eligibleMachines: [{ equipment, cycleTimeSeconds, pcPerCycle, boxQuantityOverride }] } }

export function buildCapabilityKey(factory = "", sebanggo = "", hinban = "") {
  return `${String(factory || "").trim()}::${String(sebanggo || "").trim()}::${String(hinban || "").trim()}`;
}

function toNumberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function getCapabilityMachine(item, equipment, capabilities, factory) {
  const name = String(equipment || "").trim();
  if (!name || !capabilities) return null;

  const key = buildCapabilityKey(factory || item?.factory || item?.工場, item?.背番号, item?.品番);
  const entry = capabilities[key];
  if (!entry || !Array.isArray(entry.eligibleMachines)) return null;

  return entry.eligibleMachines.find((machine) => String(machine?.equipment || machine?.設備 || "").trim() === name) || null;
}

// Cycle time / pcs per cycle / box size for one product on one machine.
// Priority: capability override → machineConfig (pcPerCycle) → product master → defaults.
export function resolveMachineSpec(item, equipment = "", capabilities = null, factory = "") {
  const machine = getCapabilityMachine(item, equipment, capabilities, factory);

  const cycleOverride = toNumberOrNull(machine?.cycleTimeSeconds);
  const masterCycle = toNumberOrNull(item?.["秒数(1pcs何秒)"]);
  const cycleTimeSeconds = cycleOverride > 0 ? cycleOverride : (masterCycle > 0 ? masterCycle : PLANNER_CONFIG.defaultCycleTime);

  const pcOverride = toNumberOrNull(machine?.pcPerCycle);
  let masterPc = toNumberOrNull(item?.pcPerCycle);
  const config = item?.machineConfig && typeof item.machineConfig === "object" ? item.machineConfig : null;
  const names = normalizeEquipmentParts(equipment);
  if (config && names.length === 1) {
    masterPc = toNumberOrNull(config[names[0]]?.pcPerCycle) ?? masterPc;
  } else if (config && names.length > 1) {
    const values = names.map((name) => toNumberOrNull(config[name]?.pcPerCycle)).filter((value) => value !== null);
    if (values.length === names.length && values.every((value) => value === values[0])) masterPc = values[0];
  }
  const pcPerCycle = pcOverride > 0 ? pcOverride : (masterPc > 0 ? masterPc : PLANNER_CONFIG.defaultPcPerCycle);

  const boxOverride = toNumberOrNull(machine?.boxQuantityOverride);
  const masterBox = toNumberOrNull(item?.["収容数"]);
  const boxQuantity = boxOverride > 0 ? boxOverride : (masterBox > 0 ? masterBox : null);

  return { cycleTimeSeconds, pcPerCycle, boxQuantity };
}

export function getProductCapacity(item, products = [], spec = null) {
  if (spec?.boxQuantity > 0) return spec.boxQuantity;

  const directCapacity = Number(item?.["収容数"] || 0);
  if (directCapacity > 0) return directCapacity;

  const product = getMatchingProduct(item, products);
  const matchedCapacity = Number(product?.["収容数"] || 0);

  return matchedCapacity > 0 ? matchedCapacity : 1;
}

export function calculateBoxesNeeded(item, quantity, products = [], spec = null) {
  const capacity = getProductCapacity(item, products, spec);
  const safeQuantity = Math.max(0, Number(quantity) || 0);

  return Math.ceil(safeQuantity / capacity);
}

// 秒数(1pcs何秒) is seconds per piece (not per cycle), so total time = quantity × seconds per piece.
export function calculateProductionTime(item, quantity, spec = null) {
  const resolved = spec || resolveMachineSpec(item, item?.equipment);
  const secondsPerPiece = resolved.cycleTimeSeconds;
  const pcPerCycle = resolved.pcPerCycle;
  const safeQuantity = Math.max(0, Number(quantity) || 0);
  const cyclesNeeded = Math.ceil(safeQuantity / pcPerCycle);
  const totalSeconds = safeQuantity * secondsPerPiece;

  return {
    totalSeconds,
    totalMinutes: totalSeconds / 60,
    cycleTimeSeconds: secondsPerPiece,
    secondsPerPiece,
    pcPerCycle,
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    cyclesNeeded,
    formattedTime: formatDuration(totalSeconds),
  };
}

function getProductIdentity(item) {
  return item?.背番号 || item?.品番 || item?.品名 || JSON.stringify(item || {});
}

export function isGroupEquipment(equipment = "") {
  return normalizeEquipmentParts(equipment).length > 1;
}

function getSpecialPlannerColor(item, products = []) {
  const product = getMatchingProduct(item, products) || item;
  const model = String(product?.モデル || "").trim();
  const serial = String(product?.背番号 || "");

  if (model !== "992W(310D)" || !serial) return null;

  switch (serial.charAt(0)) {
    case "1":
    case "5":
      return "#10B981";
    case "2":
    case "6":
      return "#6B7280";
    case "3":
    case "7":
      return "#1E40AF";
    case "4":
    case "8":
      return "#0EA5E9";
    default:
      return null;
  }
}

export function getColorForProduct(item, products = []) {
  const special = getSpecialPlannerColor(item, products);
  if (special) return special;

  return PRODUCT_COLORS[hashString(getProductIdentity(item)) % PRODUCT_COLORS.length];
}

export function buildProductColorMap(products = [], extraItems = []) {
  const productColors = {};

  [...products, ...extraItems].forEach((item) => {
    if (!item?.背番号) return;
    if (!productColors[item.背番号]) {
      productColors[item.背番号] = getColorForProduct(item, products);
    }
  });

  return productColors;
}

function sanitizeStartTime(startTime) {
  if (!startTime) return "";
  if (String(startTime).includes(".")) {
    return minutesToTime(timeToMinutes(String(startTime)));
  }
  return startTime;
}

export function normalizePlanProducts(planProducts = [], products = [], productColors = {}) {
  return (Array.isArray(planProducts) ? planProducts : []).map((item, index) => {
    const matchedProduct = getMatchingProduct(item, products) || {};
    const merged = { ...matchedProduct, ...item };
    const quantity = Math.max(0, Number(merged.quantity) || 0);
    const estimatedTime = merged.estimatedTime?.totalSeconds
      ? {
          ...merged.estimatedTime,
          formattedTime: merged.estimatedTime.formattedTime || formatDuration(merged.estimatedTime.totalSeconds),
        }
      : calculateProductionTime(merged, quantity);

    return {
      ...merged,
      goalId: merged.goalId || merged._id || matchedProduct?._id || "",
      _scheduleId: merged._scheduleId || merged.scheduleId || createScheduleId(index),
      quantity,
      boxes: calculateBoxesNeeded(merged, quantity, products),
      estimatedTime,
      startTime: sanitizeStartTime(merged.startTime),
      color: productColors[merged.背番号] || getColorForProduct(merged, products),
    };
  });
}

export function isBreakAtSlot(slotMinutes, equipment, breaks = DEFAULT_BREAKS) {
  return (Array.isArray(breaks) ? breaks : []).find((item) => {
    const breakStart = timeToMinutes(item.start);
    const breakEnd = timeToMinutes(item.end);
    const matchesEquipment = !item.equipment || item.equipment === equipment;

    return matchesEquipment && slotMinutes >= breakStart && slotMinutes < breakEnd;
  }) || null;
}

export function findNextAvailableTime(startMinutes, durationMinutes, equipment, breaks = DEFAULT_BREAKS) {
  let currentMinutes = Math.round(Number(startMinutes) || 0);
  let remainingProduction = Math.ceil(Number(durationMinutes) || 0);

  const breakAtStart = isBreakAtSlot(currentMinutes, equipment, breaks);
  if (breakAtStart) {
    currentMinutes = timeToMinutes(breakAtStart.end);
  }

  let scanMinute = currentMinutes;

  while (remainingProduction > 0) {
    if (!isBreakAtSlot(scanMinute, equipment, breaks)) {
      remainingProduction -= 1;
    }
    scanMinute += 1;
  }

  return {
    startTime: currentMinutes,
    endTime: scanMinute,
    actualDuration: scanMinute - currentMinutes,
  };
}

const _spanCache = new WeakMap();

export function getScheduledSpan(item, breaks = DEFAULT_BREAKS) {
  if (item && typeof item === "object") {
    const cached = _spanCache.get(item);
    if (cached && cached.breaks === breaks && cached.startTime === item.startTime) {
      return cached.span;
    }
    const startMinutes = timeToMinutes(item?.startTime || PLANNER_CONFIG.workStartTime);
    const totalSeconds = Number(item?.estimatedTime?.totalSeconds || 0);
    const durationMinutes = totalSeconds / 60;
    const span = findNextAvailableTime(startMinutes, durationMinutes, item?.equipment, breaks);
    _spanCache.set(item, { breaks, startTime: item.startTime, span });
    return span;
  }

  const startMinutes = timeToMinutes(item?.startTime || PLANNER_CONFIG.workStartTime);
  const totalSeconds = Number(item?.estimatedTime?.totalSeconds || 0);
  const durationMinutes = totalSeconds / 60;

  return findNextAvailableTime(startMinutes, durationMinutes, item?.equipment, breaks);
}

export function getLatestEquipmentEnd(scheduledProducts = [], equipment, breaks = DEFAULT_BREAKS, customStartTime = PLANNER_CONFIG.workStartTime) {
  const items = scheduledProducts.filter((item) => item.equipment === equipment && item.startTime);
  if (!items.length) {
    return timeToMinutes(customStartTime || PLANNER_CONFIG.workStartTime);
  }

  return Math.max(...items.map((item) => getScheduledSpan(item, breaks).endTime));
}

export function getTimelineSlots(scheduledProducts = [], actualBlocks = [], breaks = DEFAULT_BREAKS, customStartTime = null) {
  const slots = [];
  const baseStartStr = customStartTime || PLANNER_CONFIG.workStartTime;
  let startMinutes = timeToMinutes(baseStartStr);
  let endMinutes = timeToMinutes(PLANNER_CONFIG.workEndTime);

  scheduledProducts.forEach((item) => {
    if (!item?.startTime || !item?.estimatedTime?.totalSeconds) return;
    const itemStart = timeToMinutes(item.startTime);
    startMinutes = Math.min(startMinutes, itemStart);
    const span = getScheduledSpan(item, breaks);
    endMinutes = Math.max(endMinutes, span.endTime);
  });

  actualBlocks.forEach((block) => {
    if (block?.startTime) {
      startMinutes = Math.min(startMinutes, timeToMinutes(block.startTime));
    }
    const end = timeToMinutes(block?.endTime || PLANNER_CONFIG.workEndTime);
    endMinutes = Math.max(endMinutes, end);
  });

  // Snap startMinutes down to nearest interval
  startMinutes = Math.floor(startMinutes / PLANNER_CONFIG.intervalMinutes) * PLANNER_CONFIG.intervalMinutes;

  // Cap single-day timeline slots at 24:00 (1440 minutes) to avoid generating hundreds of empty multi-day columns
  const maxDayMinutes = 1440;
  if (endMinutes > maxDayMinutes) {
    console.warn(`⚠️ [Planner] Production extends past midnight (${minutesToTime(endMinutes)}). Capping single-day timeline view at 24:00.`);
    endMinutes = maxDayMinutes;
  }

  for (let minute = startMinutes; minute <= endMinutes; minute += PLANNER_CONFIG.intervalMinutes) {
    slots.push(minutesToTime(minute));
  }

  return slots;
}

export function getFirstVisibleSlotMinutes(item, breaks = DEFAULT_BREAKS, customStartTime = PLANNER_CONFIG.workStartTime) {
  let current = timeToMinutes(item?.startTime || customStartTime || PLANNER_CONFIG.workStartTime);

  while (isBreakAtSlot(current, item?.equipment, breaks)) {
    current += PLANNER_CONFIG.intervalMinutes;
  }

  return current;
}

export function isSlotOccupiedByProduct(slotMinutes, item, breaks = DEFAULT_BREAKS) {
  if (!item?.startTime || !item?.estimatedTime?.totalSeconds) return false;

  const span = getScheduledSpan(item, breaks);
  const slotEnd = slotMinutes + PLANNER_CONFIG.intervalMinutes;

  if (slotEnd <= span.startTime || slotMinutes >= span.endTime) return false;

  for (let minute = slotMinutes; minute < slotEnd; minute += 1) {
    if (minute >= span.startTime && minute < span.endTime && !isBreakAtSlot(minute, item.equipment, breaks)) {
      return true;
    }
  }

  return false;
}

export function getProductForSlot(slotMinutes, equipment, scheduledProducts = [], breaks = DEFAULT_BREAKS) {
  return scheduledProducts.find((item) => item.equipment === equipment && isSlotOccupiedByProduct(slotMinutes, item, breaks)) || null;
}

export function processActualProductionData(records = []) {
  if (!Array.isArray(records) || !records.length) return [];

  function roundToNearest15(timeStr) {
    const totalMinutes = timeToMinutes(timeStr);
    const rounded = Math.round(totalMinutes / PLANNER_CONFIG.intervalMinutes) * PLANNER_CONFIG.intervalMinutes;

    return minutesToTime(rounded);
  }

  const grouped = new Map();

  records.forEach((record) => {
    const equipment = record?.設備 || "";
    const serial = record?.背番号 || "";
    const key = `${equipment}_${serial}`;
    const existing = grouped.get(key) || {
      equipment,
      背番号: serial,
      品番: record?.品番 || "",
      品名: record?.品名 || "",
      records: [],
      startTime: null,
      endTime: null,
      totalQuantity: 0,
    };

    const startTime = roundToNearest15(record?.Time_start || "00:00");
    const endTime = roundToNearest15(record?.Time_end || "00:00");
    existing.records.push(record);
    existing.totalQuantity += Number(record?.Process_Quantity || 0);
    existing.startTime = existing.startTime ? (startTime < existing.startTime ? startTime : existing.startTime) : startTime;
    existing.endTime = existing.endTime ? (endTime > existing.endTime ? endTime : existing.endTime) : endTime;

    grouped.set(key, existing);
  });

  return Array.from(grouped.values());
}

export function processInProgressData(records = []) {
  if (!Array.isArray(records) || !records.length) return {};

  const sessionsByEquipment = {};

  records.forEach((record) => {
    const equipment = record?.設備;
    const sessionId = record?.sessionID;
    const timestamp = record?.Timestamp;

    if (!equipment || !sessionId || !timestamp) return;

    if (!sessionsByEquipment[equipment]) sessionsByEquipment[equipment] = {};

    const existing = sessionsByEquipment[equipment][sessionId] || {
      sessionID: sessionId,
      背番号: record?.背番号 || "",
      品番: record?.品番 || "",
      firstTimestamp: timestamp,
      lastTimestamp: timestamp,
      lastStatus: record?.Status || "",
    };

    const currentTime = new Date(timestamp);
    if (currentTime < new Date(existing.firstTimestamp)) existing.firstTimestamp = timestamp;
    if (currentTime > new Date(existing.lastTimestamp)) {
      existing.lastTimestamp = timestamp;
      existing.lastStatus = record?.Status || existing.lastStatus;
    }

    sessionsByEquipment[equipment][sessionId] = existing;
  });

  const slotData = {};

  Object.entries(sessionsByEquipment).forEach(([equipment, sessions]) => {
    slotData[equipment] = {};

    Object.values(sessions).forEach((session) => {
      if (session.lastStatus === "Completed" || session.lastStatus === "Reset") return;

      const start = new Date(session.firstTimestamp);
      const end = new Date(Math.max(Date.now(), new Date(session.lastTimestamp).getTime()));
      const cursor = new Date(start);
      cursor.setMinutes(Math.floor(cursor.getMinutes() / PLANNER_CONFIG.intervalMinutes) * PLANNER_CONFIG.intervalMinutes, 0, 0);

      while (cursor <= end) {
        const slot = `${String(cursor.getHours()).padStart(2, "0")}:${String(cursor.getMinutes()).padStart(2, "0")}`;
        if (!slotData[equipment][slot]) {
          slotData[equipment][slot] = {
            背番号: session.背番号,
            品番: session.品番,
            sessionID: session.sessionID,
          };
        }
        cursor.setMinutes(cursor.getMinutes() + PLANNER_CONFIG.intervalMinutes);
      }
    });
  });

  return slotData;
}

export function equipmentConflicts(leftEquipment, rightEquipment) {
  if (leftEquipment === rightEquipment) return true;

  const leftParts = normalizeEquipmentParts(leftEquipment);
  const rightParts = normalizeEquipmentParts(rightEquipment);

  return leftParts.some((part) => rightParts.includes(part));
}

export function timeRangesOverlap(startA, endA, startB, endB, equipment, breaks = DEFAULT_BREAKS) {
  const leftStart = typeof startA === "string" ? timeToMinutes(startA) : Number(startA);
  const leftEnd = typeof endA === "string" ? timeToMinutes(endA) : Number(endA);
  const rightStart = typeof startB === "string" ? timeToMinutes(startB) : Number(startB);
  const rightEnd = typeof endB === "string" ? timeToMinutes(endB) : Number(endB);

  const overlapStart = Math.max(leftStart, rightStart);
  const overlapEnd = Math.min(leftEnd, rightEnd);

  if (overlapStart >= overlapEnd) return false;

  for (let minute = overlapStart; minute < overlapEnd; minute += 1) {
    if (!isBreakAtSlot(minute, equipment, breaks)) {
      return true;
    }
  }

  return false;
}

export function hasSchedulingConflict(candidateItem, existingItems = [], breaks = DEFAULT_BREAKS, options = {}) {
  const candidateSpan = getScheduledSpan(candidateItem, breaks);
  const ignoreScheduleId = options.ignoreScheduleId || null;

  for (const existing of existingItems) {
    if (ignoreScheduleId && existing._scheduleId === ignoreScheduleId) continue;
    if (!equipmentConflicts(candidateItem.equipment, existing.equipment)) continue;

    const existingSpan = getScheduledSpan(existing, breaks);
    const overlaps = timeRangesOverlap(
      candidateSpan.startTime,
      candidateSpan.endTime,
      existingSpan.startTime,
      existingSpan.endTime,
      candidateItem.equipment,
      breaks,
    );

    if (overlaps) {
      return {
        hasConflict: true,
        conflictingItem: existing,
        conflictingRange: `${existing.startTime} - ${minutesToTime(existingSpan.endTime)}`,
      };
    }
  }

  return { hasConflict: false, conflictingItem: null, conflictingRange: "" };
}

export function groupGoalsByDate(goals = []) {
  return goals.reduce((groups, goal) => {
    const date = goal?.date || "Unknown";
    if (!groups[date]) groups[date] = [];
    groups[date].push(goal);
    return groups;
  }, {});
}

export function sortGoals(goals = []) {
  return [...goals].sort((left, right) => {
    if (left.date !== right.date) return String(left.date).localeCompare(String(right.date));

    const leftComplete = left.status === "completed" || Number(left.remainingQuantity || 0) <= 0;
    const rightComplete = right.status === "completed" || Number(right.remainingQuantity || 0) <= 0;
    if (leftComplete !== rightComplete) return leftComplete ? 1 : -1;

    return String(left.背番号 || "").localeCompare(String(right.背番号 || ""), "ja");
  });
}

export function getAssignedEquipmentForGoal(goal, scheduledProducts = []) {
  const equipments = scheduledProducts
    .filter((item) => (
      (goal?._id && item.goalId === goal._id)
      || (goal?.背番号 && item.背番号 === goal.背番号)
    ))
    .map((item) => item.equipment)
    .filter(Boolean);

  return [...new Set(equipments)];
}

export function getPlannerGoalState(goal) {
  const targetQuantity = Number(goal?.targetQuantity || 0);
  const scheduledQuantity = Number(goal?.scheduledQuantity || 0);
  const remainingQuantity = Number(goal?.remainingQuantity ?? (targetQuantity - scheduledQuantity));
  const percentage = targetQuantity > 0 ? Math.min(100, Math.round((scheduledQuantity / targetQuantity) * 100)) : 0;
  const isCompleted = remainingQuantity <= 0 || scheduledQuantity >= targetQuantity;
  const isInProgress = !isCompleted && scheduledQuantity > 0;

  if (isCompleted) {
    return {
      percentage,
      isCompleted,
      isInProgress,
      barClassName: "bg-emerald-500",
      surfaceClassName: "border-emerald-500/25 bg-emerald-500/8",
      textClassName: "text-emerald-600 dark:text-emerald-300",
      dotClassName: "bg-emerald-500",
      label: "Completed",
      labelJa: "完了",
    };
  }

  if (isInProgress) {
    return {
      percentage,
      isCompleted,
      isInProgress,
      barClassName: "bg-amber-500",
      surfaceClassName: "border-amber-500/25 bg-amber-500/8",
      textClassName: "text-amber-600 dark:text-amber-300",
      dotClassName: "bg-amber-500",
      label: "In Progress",
      labelJa: "進行中",
    };
  }

  return {
    percentage,
    isCompleted,
    isInProgress,
    barClassName: "bg-rose-500",
    surfaceClassName: "border-rose-500/25 bg-rose-500/8",
    textClassName: "text-rose-600 dark:text-rose-300",
    dotClassName: "bg-rose-500",
    label: "Pending",
    labelJa: "未着手",
  };
}

export function getEffectiveWorkMinutes(breaks = DEFAULT_BREAKS, equipment = null, customStartTime = PLANNER_CONFIG.workStartTime) {
  const workStart = timeToMinutes(customStartTime || PLANNER_CONFIG.workStartTime);
  const workEnd = timeToMinutes(PLANNER_CONFIG.workEndTime);
  const totalMinutes = Math.max(1, workEnd - workStart);

  const breakMinutes = (Array.isArray(breaks) ? breaks : []).reduce((sum, item) => {
    const matchesEquipment = !equipment || !item.equipment || item.equipment === equipment;
    if (!matchesEquipment) return sum;
    return sum + Math.max(0, timeToMinutes(item.end) - timeToMinutes(item.start));
  }, 0);

  return Math.max(1, totalMinutes - breakMinutes);
}

export function getEquipmentUtilization(scheduledProducts = [], equipment, breaks = DEFAULT_BREAKS, customStartTime = PLANNER_CONFIG.workStartTime) {
  const products = scheduledProducts.filter((item) => item.equipment === equipment);
  const totalMinutes = products.reduce((sum, item) => sum + ((Number(item?.estimatedTime?.totalSeconds || 0)) / 60), 0);
  const utilization = Math.round((totalMinutes / getEffectiveWorkMinutes(breaks, equipment, customStartTime)) * 100);

  return {
    totalMinutes,
    utilization,
    formattedTime: formatDuration(totalMinutes * 60),
  };
}

export function sortScheduledProducts(scheduledProducts = []) {
  return [...scheduledProducts].sort((left, right) => {
    if (left.equipment !== right.equipment) return String(left.equipment).localeCompare(String(right.equipment), "ja");
    return timeToMinutes(left.startTime) - timeToMinutes(right.startTime);
  });
}

export function createScheduledItem({ goal, equipment, quantity, startMinutes, products = [], productColors = {}, breaks = DEFAULT_BREAKS, capabilities = null, factory = "" }) {
  const spec = resolveMachineSpec({ ...getMatchingProduct(goal, products), ...goal }, equipment, capabilities, factory || goal?.factory);
  const estimatedTime = calculateProductionTime(goal, quantity, spec);
  const timing = findNextAvailableTime(startMinutes, estimatedTime.totalSeconds / 60, equipment, breaks);

  return {
    ...getMatchingProduct(goal, products),
    ...goal,
    goalId: goal._id,
    _scheduleId: createScheduleId(goal._id),
    equipment,
    quantity,
    boxes: calculateBoxesNeeded(goal, quantity, products, spec),
    estimatedTime,
    startTime: minutesToTime(timing.startTime),
    color: productColors[goal.背番号] || getColorForProduct(goal, products),
  };
}

function getMaterialSuffix(serial = "") {
  return serial.length >= 2 ? serial.slice(1) : "";
}

function is992WProduct(goal, products = []) {
  const fullProduct = getMatchingProduct(goal, products) || goal;
  return String(fullProduct?.モデル || "").trim() === "992W(310D)";
}

export function buildSmartAssignments(goals = [], currentDate, trends = {}, products = [], unavailableEquipment = []) {
  const todaysGoals = goals.filter((goal) => goal.date === currentDate && Number(goal.remainingQuantity || 0) > 0);
  const assignments = {};
  const tdLockedEquipment = { group: null, single: null };
  let totalAssigned = 0;
  let totalUnassigned = 0;

  const sortedGoals = [...todaysGoals].sort((left, right) => {
    const leftIs992W = is992WProduct(left, products);
    const rightIs992W = is992WProduct(right, products);

    if (leftIs992W && !rightIs992W) return -1;
    if (!leftIs992W && rightIs992W) return 1;
    if (!leftIs992W && !rightIs992W) return 0;

    const leftMaterial = getMaterialSuffix(String(left?.背番号 || ""));
    const rightMaterial = getMaterialSuffix(String(right?.背番号 || ""));
    const leftIsTD = leftMaterial === "TD";
    const rightIsTD = rightMaterial === "TD";

    if (leftIsTD && !rightIsTD) return -1;
    if (!leftIsTD && rightIsTD) return 1;
    if (leftMaterial !== rightMaterial) return leftMaterial.localeCompare(rightMaterial);

    return String(left?.背番号 || "").localeCompare(String(right?.背番号 || ""), "ja");
  });

  sortedGoals.forEach((goal) => {
    const identifier = goal.背番号 || goal.品番;
    const trend = trends[identifier];
    const is992W = is992WProduct(goal, products);
    let bestEquipment = null;

    if (is992W && goal.背番号 && trend?.equipmentDistribution) {
      const firstDigit = Number(String(goal.背番号).charAt(0));
      const material = getMaterialSuffix(String(goal.背番号));
      const needsGroup = firstDigit >= 1 && firstDigit <= 4;
      const equipmentType = needsGroup ? "group" : "single";

      if (material === "TD" && tdLockedEquipment[equipmentType] && !isEquipmentUnavailable(tdLockedEquipment[equipmentType], unavailableEquipment)) {
        bestEquipment = tdLockedEquipment[equipmentType];
      } else {
        const equipmentOptions = Object.entries(trend.equipmentDistribution)
          .filter(([equipment]) => {
            if (isEquipmentUnavailable(equipment, unavailableEquipment)) return false;
            return needsGroup ? isGroupEquipment(equipment) : !isGroupEquipment(equipment);
          })
          .map(([equipment, frequency]) => {
            const materialBonus = (assignments[equipment] || []).filter((item) => {
              return is992WProduct(item, products) && getMaterialSuffix(String(item.背番号 || "")) === material;
            }).length * 1000;

            return {
              equipment,
              score: Number(frequency) + materialBonus,
            };
          })
          .sort((left, right) => right.score - left.score);

        if (equipmentOptions.length > 0) {
          bestEquipment = equipmentOptions[0].equipment;
          if (material === "TD" && !tdLockedEquipment[equipmentType]) {
            tdLockedEquipment[equipmentType] = bestEquipment;
          }
        }
      }
    } else if (trend?.equipmentDistribution) {
      const candidates = Object.entries(trend.equipmentDistribution)
        .filter(([equipment]) => !isEquipmentUnavailable(equipment, unavailableEquipment))
        .sort((left, right) => right[1] - left[1]);
      if (candidates.length > 0) {
        bestEquipment = candidates[0][0];
      }
    } else if (trend?.mostFrequentEquipment && !isEquipmentUnavailable(trend.mostFrequentEquipment, unavailableEquipment)) {
      bestEquipment = trend.mostFrequentEquipment;
    }

    if (!bestEquipment) {
      totalUnassigned += 1;
      return;
    }

    if (!assignments[bestEquipment]) assignments[bestEquipment] = [];

    assignments[bestEquipment].push({
      ...goal,
      quantity: Number(goal.remainingQuantity || 0),
      confidence: trend?.totalRecords ? (Number(trend.frequency || 0) / Number(trend.totalRecords)) : 0,
    });

    totalAssigned += 1;
  });

  return {
    assignments,
    totalAssigned,
    totalUnassigned,
    sourceGoals: todaysGoals,
  };
}

// ─── Equipment Availability & Machine Status ────────────────────────────────
export function getUnavailableStorageKey(factory = "") {
  return `planner_unavailable_equipment_${String(factory || "").trim()}`;
}

export function loadUnavailableEquipmentFromStorage(factory = "") {
  if (!factory) return {};
  try {
    const raw = localStorage.getItem(getUnavailableStorageKey(factory));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveUnavailableEquipmentToStorage(factory = "", map = {}) {
  if (!factory) return;
  try {
    localStorage.setItem(getUnavailableStorageKey(factory), JSON.stringify(map || {}));
  } catch (err) {
    console.warn("Failed to save unavailable equipment to localStorage:", err);
  }
}

// A machine is broken only when THAT name was reported. A pair row ("OZNC03,OZNC05") is not broken because
// one of its machines is: the pair keeps running on the other machine (DCP skips the broken one).
export function isEquipmentUnavailable(equipmentName = "", unavailableMap = {}) {
  const normalized = String(equipmentName || "").trim();
  if (!normalized || !unavailableMap || typeof unavailableMap !== "object") return false;
  return !!unavailableMap[normalized]?.isUnavailable;
}

export function getEquipmentUnavailableInfo(equipmentName = "", unavailableMap = {}) {
  const normalized = String(equipmentName || "").trim();
  if (!normalized || !unavailableMap || typeof unavailableMap !== "object") return null;
  return unavailableMap[normalized]?.isUnavailable ? unavailableMap[normalized] : null;
}

// Machines of a pair row that are reported broken on their own, e.g. "OZNC03,OZNC05" -> ["OZNC03"]
export function getBrokenGroupMembers(equipmentName = "", unavailableMap = {}) {
  const normalized = String(equipmentName || "").trim();
  if (!normalized.includes(",") || !unavailableMap || typeof unavailableMap !== "object") return [];
  return normalized.split(",").map((p) => p.trim()).filter((p) => p && unavailableMap[p]?.isUnavailable);
}

export function getBrokenDownEquipmentCount(equipmentList = [], unavailableMap = {}) {
  if (!Array.isArray(equipmentList) || !equipmentList.length) return 0;
  return equipmentList.filter((eq) => isEquipmentUnavailable(eq, unavailableMap)).length;
}