import { useEffect, useState } from "react";
import { fetchDailyReportSummary } from "../services/api";
import { fetchLiveDefectAlerts, LIVE_DEFECTS_ACKED_EVENT } from "../services/digitalTwinApi";

/**
 * Number of UNCHECKED findings in today's Daily Report — the same number as the
 * report page's default "Unchecked" view. The page broadcasts DAILY_REPORT_EVENT
 * whenever it loads a report or a card is (un)checked, so bell and page agree.
 */
export const DAILY_REPORT_EVENT = "dailyReport:count";
const POLL_MS = 2 * 60 * 1000; // the server caches the report for 5 min, so this is cheap
const LIVE_POLL_MS = 20 * 1000; // live NG alerts of runs not submitted yet (server caches 5 s per factory)
const checkedKey = (date) => `dailyReport.checked.${date}`;

export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// "Checked" marks are a per-viewer convenience, kept in this browser only.
export function readChecked(date) {
  try {
    return new Set(JSON.parse(localStorage.getItem(checkedKey(date)) || "[]"));
  } catch {
    return new Set();
  }
}
export function writeChecked(date, set) {
  try {
    localStorage.setItem(checkedKey(date), JSON.stringify([...set]));
  } catch {
    /* storage unavailable — marks just won't persist */
  }
  window.dispatchEvent(new CustomEvent(DAILY_REPORT_EVENT, { detail: { date } }));
}

/** Called by the report page after it loads a report (ids = every finding of that day). */
export function announceDailyReportCount(date, ids) {
  window.dispatchEvent(new CustomEvent(DAILY_REPORT_EVENT, { detail: { date, ids } }));
}

/** One id per alert episode: a re-alert after an acknowledgement (ackCount grows) counts as a new one. */
export const liveAlertId = (a) => `live:${a.factory}|${a.machine}|${a.sessionID}|${a.ackCount || 0}`;

/**
 * Returns { count, newTick, liveAlerts, liveRule }:
 *   count = unchecked findings today + live NG alerts (running, not submitted, not acknowledged);
 *   newTick goes up each time a finding or live alert appears that this tab had not seen before
 *   (report findings: not on first load, not when a card is un-checked; live alerts: also on first load).
 */
export function useDailyReportCount() {
  const [reportCount, setCount] = useState(null);
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [liveRule, setLiveRule] = useState(null);
  const [newTick, setNewTick] = useState(0);

  useEffect(() => {
    let alive = true;
    let knownIds = null; // from the page, when it has today's report open
    let seen = null; // { date, ids:Set } — every finding id this tab has seen today
    const noteIds = (date, ids) => {
      if (!Array.isArray(ids)) return;
      if (!seen || seen.date !== date) {
        seen = { date, ids: new Set(ids) }; // first look (or a new day): baseline, no shake
        return;
      }
      const fresh = ids.filter((id) => !seen.ids.has(id));
      fresh.forEach((id) => seen.ids.add(id));
      if (fresh.length) setNewTick((n) => n + 1);
    };
    const load = () => {
      const date = todayLocal();
      const checked = readChecked(date);
      if (knownIds) {
        noteIds(date, knownIds);
        setCount(knownIds.filter((id) => !checked.has(id)).length);
        return;
      }
      fetchDailyReportSummary(date, [...checked])
        .then((s) => {
          if (!alive) return;
          noteIds(s.date || date, s.ids);
          setCount(Number(s.count) || 0);
        })
        .catch(() => {});
    };
    // Live alerts: their own "seen" set; unlike report findings, alerts already on at page load also shake + sound
    let seenLive = null; // { date, ids:Set }
    const loadLive = () => {
      const date = todayLocal();
      fetchLiveDefectAlerts(date)
        .then((d) => {
          if (!alive) return;
          const alerts = d.alerts || [];
          const ids = alerts.map(liveAlertId);
          if (!seenLive || seenLive.date !== date) {
            seenLive = { date, ids: new Set(ids) };
            // Alerts already on when the page opens still ring the bell (a run is over 3% right now)
            if (ids.length) setNewTick((n) => n + 1);
          } else {
            const fresh = ids.filter((id) => !seenLive.ids.has(id));
            fresh.forEach((id) => seenLive.ids.add(id));
            if (fresh.length) setNewTick((n) => n + 1);
          }
          setLiveAlerts(alerts);
          if (d.rule) setLiveRule(d.rule);
        })
        .catch(() => {});
    };
    load();
    loadLive();
    const liveTimer = setInterval(loadLive, LIVE_POLL_MS);
    window.addEventListener(LIVE_DEFECTS_ACKED_EVENT, loadLive);
    const timer = setInterval(() => {
      knownIds = null; // re-ask the server: today's report grows during the day
      load();
    }, POLL_MS);
    const onEvent = (e) => {
      if (e.detail?.date !== todayLocal()) return;
      if (e.detail.ids) knownIds = e.detail.ids;
      load();
    };
    const onStorage = (e) => {
      if (e.key === checkedKey(todayLocal())) load(); // checked in another tab
    };
    window.addEventListener(DAILY_REPORT_EVENT, onEvent);
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      clearInterval(timer);
      clearInterval(liveTimer);
      window.removeEventListener(LIVE_DEFECTS_ACKED_EVENT, loadLive);
      window.removeEventListener(DAILY_REPORT_EVENT, onEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const count = reportCount == null && !liveAlerts.length ? null : (reportCount || 0) + liveAlerts.length;
  return { count, newTick, liveAlerts, liveRule };
}
