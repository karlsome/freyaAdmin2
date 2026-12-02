import { useEffect, useRef } from "react";

/**
 * Runs `fn` now and then every `ms` while `enabled` and the browser tab is visible.
 * The next run is scheduled after the previous one finishes, so slow answers never pile up.
 */
export function usePoll(fn, ms, enabled = true) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let alive = true;
    let running = false;
    const tick = async () => {
      if (!alive || running) return;
      clearTimeout(timer);
      if (document.hidden) return; // resumes on visibilitychange
      running = true;
      try {
        await fnRef.current();
      } finally {
        running = false;
        if (alive) timer = setTimeout(tick, ms);
      }
    };
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, enabled]);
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
