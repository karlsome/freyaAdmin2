import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveDefects } from "../services/digitalTwinApi";

const POLL_MS = 10 * 1000;

/**
 * Live NG + defect breakdown per running machine (polled every 10 s; the server caches 5 s).
 * byMachine: { OZNC02: { machine, 背番号, ng, pieces, pct, defects, over, alert, ack, acks } }
 */
export function useLiveDefects(factory, date, refreshKey) {
  const [state, setState] = useState({ machines: [], rule: null, loaded: false });
  const alive = useRef(true);

  const load = useCallback(() => {
    if (!factory || !date) return Promise.resolve();
    return fetchLiveDefects(factory, date)
      .then((d) => { if (alive.current) setState({ machines: d.machines || [], rule: d.rule || null, loaded: true }); })
      .catch(() => { if (alive.current) setState((s) => ({ ...s, loaded: true })); });
  }, [factory, date]);

  useEffect(() => {
    alive.current = true;
    load();
    const timer = setInterval(load, POLL_MS);
    return () => { alive.current = false; clearInterval(timer); };
  }, [load, refreshKey]);

  const byMachine = {};
  state.machines.forEach((m) => { byMachine[String(m.machine).toUpperCase()] = m; });
  return { ...state, byMachine, reload: load };
}

/** Logged-in admin for "who did it" fields. */
export function currentAdmin() {
  try {
    const u = JSON.parse(localStorage.getItem("authUser") || "{}");
    const name = [u.lastName, u.firstName].filter(Boolean).join(" ").trim() || u.username || "";
    return { by: name || "unknown", username: u.username || "", role: u.role || "" };
  } catch {
    return { by: "unknown", username: "", role: "" };
  }
}
