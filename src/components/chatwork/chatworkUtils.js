import { useEffect, useRef } from "react";

/**
 * Runs `fn` now and then every `ms` while `enabled` and the browser tab is visible. While the tab is hidden it
 * stops, or with `hiddenMs` keeps going at that slower pace (browsers slow hidden tabs to about once a minute).
 * The next run is scheduled after the previous one finishes, so slow answers never pile up.
 */
export function usePoll(fn, ms, enabled = true, { hiddenMs = 0 } = {}) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let alive = true;
    let running = 0; // start time of the run in progress, 0 = none
    const tick = async () => {
      // A run stuck for over a minute (should not happen: requests time out) no longer blocks new ones.
      if (!alive || (running && Date.now() - running < 60_000)) return;
      clearTimeout(timer);
      if (document.hidden && !hiddenMs) return; // resumes on visibilitychange
      const me = Date.now();
      running = me;
      try {
        await fnRef.current();
      } catch {
        /* the caller shows errors; keep polling */
      } finally {
        if (running === me) {
          running = 0;
          if (alive) timer = setTimeout(tick, document.hidden && hiddenMs ? hiddenMs : ms);
        }
      }
    };
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    tick();
    // Check at once when the tab comes back, the window is focused again, or the network returns.
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [ms, enabled, hiddenMs]);
}

export function relativeTime(sec, isJa) {
  if (!sec) return "";
  const mins = Math.round((Date.now() / 1000 - sec) / 60);
  if (mins < 1) return isJa ? "たった今" : "now";
  if (mins < 60) return isJa ? `${mins}分前` : `${mins}m`;
  const d = new Date(sec * 1000);
  const sameDay = d.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" }) === new Date().toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" });
  if (sameDay) return d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
  return d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", timeZone: "Asia/Tokyo" });
}
