export const STATUS_ORDER = ["stopCall", "cncCancel", "maintenance", "break", "idle", "running", "off"];

export const STATUS_THEME = {
  running:     { color: "#22c55e", ja: "稼働中",   en: "Running",     icon: "play_circle",   pulse: false },
  idle:        { color: "#f59e0b", ja: "アイドル", en: "Idle",        icon: "hourglass_top", pulse: true },
  off:         { color: "#64748b", ja: "未稼働",   en: "Off",         icon: "power_settings_new", pulse: false },
  break:       { color: "#3b82f6", ja: "休憩中",   en: "Break",       icon: "coffee",        pulse: false },
  maintenance: { color: "#a855f7", ja: "メンテ中", en: "Maintenance", icon: "build",         pulse: true },
  stopCall:    { color: "#ef4444", ja: "呼出中",   en: "Stop call",   icon: "campaign",      pulse: true },
  cncCancel:   { color: "#ec4899", ja: "CNC中断",  en: "CNC cancel",  icon: "dangerous",     pulse: true },
  paused:      { color: "#f97316", ja: "一時停止", en: "Paused",      icon: "pause_circle",  pulse: true },
  // SCNA: the NC cutter has been unreachable for 80s+ (reported by its Python listener) -> assumed powered off
  powerOff:    { color: "#475569", ja: "電源OFF",  en: "Power OFF",   icon: "power_off",     pulse: false },
};

export const ATTENTION_STATUSES = new Set(["stopCall", "cncCancel", "maintenance", "idle"]);

export const TIMELINE_THEME = {
  running:     { color: "#22c55e", ja: "稼働",     en: "Running",     icon: "play_circle" },
  idle:        { color: "#f59e0b", ja: "待機",     en: "Idle",        icon: "hourglass_top" },
  setup:       { color: "#eab308", ja: "段取切替", en: "Setup",       icon: "tune" },
  break:       { color: "#3b82f6", ja: "休憩",     en: "Break",       icon: "coffee" },
  stopCall:    { color: "#ef4444", ja: "停止呼出", en: "Stop call",   icon: "campaign" },
  maintenance: { color: "#a855f7", ja: "メンテ",   en: "Maintenance", icon: "build" },
  off:         { color: "#64748b", ja: "未稼働",   en: "Off",         icon: "power_settings_new" },
  upcoming:    { color: "#cbd5e1", ja: "未到来",   en: "Upcoming",    icon: "schedule" },
};

export function statusLabel(status, isJa) {
  const theme = STATUS_THEME[status] || STATUS_THEME.off;
  return isJa ? theme.ja : theme.en;
}

/**
 * Time that has not happened yet is "upcoming", not idle. The server now sends it that way; for an older server
 * (idle / setup / off filled up to 19:00) split those segments at now and take the future part out of the uptime %.
 * Returns { timeline, summary }.
 */
export function splitUpcomingTimeline(rawTimeline = [], rawSummary = null) {
  const nowParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const nowMin = Number(nowParts.find((p) => p.type === "hour")?.value) * 60 + Number(nowParts.find((p) => p.type === "minute")?.value);
  const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  let futureIdleMin = 0;
  const timeline = rawTimeline.flatMap((seg) => {
    const fillable = seg.type === "idle" || seg.type === "setup" || seg.type === "off";
    if (!fillable || !Number.isFinite(seg.startMin) || !Number.isFinite(seg.endMin) || seg.endMin <= nowMin) return [seg];
    const futureStart = Math.max(seg.startMin, nowMin);
    if (seg.type !== "off") futureIdleMin += seg.endMin - futureStart;
    const future = { ...seg, type: "upcoming", live: false, startMin: futureStart, start: hhmm(futureStart), durationMin: seg.endMin - futureStart };
    if (seg.startMin >= nowMin) return [future];
    return [{ ...seg, endMin: nowMin, end: hhmm(nowMin), durationMin: nowMin - seg.startMin }, future];
  });
  const summary = rawSummary && futureIdleMin > 0
    ? (() => {
        const idleMin = Math.max(0, (rawSummary.idleMin || 0) - futureIdleMin);
        const operating = (rawSummary.runningMin || 0) + idleMin + (rawSummary.setupMin || 0) + (rawSummary.stopCallMin || 0) + (rawSummary.maintenanceMin || 0);
        return { ...rawSummary, idleMin, uptimePercent: operating > 0 ? Math.round(((rawSummary.runningMin || 0) / operating) * 100) : 0 };
      })()
    : rawSummary;
  return { timeline, summary };
}

export function timelineLabel(type, isJa) {
  const theme = TIMELINE_THEME[type] || TIMELINE_THEME.off;
  return isJa ? theme.ja : theme.en;
}

/** Paired machines running together share one status. */
export function effectiveStatus(machine) {
  if (!machine) return "off";
  return machine.pair?.together && machine.pair?.status ? machine.pair.status : machine.status || "off";
}

export function formatAgo(seconds, isJa) {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return isJa ? `${seconds}秒前` : `${seconds}s ago`;
  const min = Math.floor(seconds / 60);
  if (min < 60) return isJa ? `${min}分前` : `${min} min ago`;
  const h = Math.floor(min / 60);
  return isJa ? `${h}時間${min % 60}分前` : `${h}h ${min % 60}m ago`;
}

export function formatNumber(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return Number(n).toLocaleString();
}

