import { useEffect, useState } from "react";
import { fetchDailyReportSummary } from "../services/api";

/**
 * Number of UNCHECKED findings in today's Daily Report — the same number as the
 * report page's default "Unchecked" view. The page broadcasts DAILY_REPORT_EVENT
 * whenever it loads a report or a card is (un)checked, so bell and page agree.
 */
export const DAILY_REPORT_EVENT = "dailyReport:count";
const POLL_MS = 2 * 60 * 1000; // the server caches the report for 5 min, so this is cheap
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

/**
 * Returns { count, newTick }: count = unchecked findings today; newTick goes up each time a finding
 * appears that this tab had not seen before (not on first load, not when a card is un-checked).
 */
export function useDailyReportCount() {
  const [count, setCount] = useState(null);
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
    load();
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
      window.removeEventListener(DAILY_REPORT_EVENT, onEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return { count, newTick };
}
