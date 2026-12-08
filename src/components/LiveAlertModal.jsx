import { useEffect, useState } from "react";
import ModalShell from "./ModalShell";
import LiveDefectsCard from "./twin/LiveDefectsCard";
import { readStoredAuthUser } from "../utils/auth";
import { liveAlertId, todayLocal } from "../hooks/useDailyReportCount";
import "./twin/twin.css";

/** Roles that get the pop-up (班長 and above), same set as the approvals. */
const POPUP_ROLES = new Set(["admin", "部長", "課長", "係長", "班長"]);
const SNOOZE_MS = 10 * 60 * 1000;
const snoozeKey = (date) => `liveAlert.snooze.${date}`;

function readSnooze(date) {
  try {
    return JSON.parse(localStorage.getItem(snoozeKey(date)) || "{}");
  } catch {
    return {};
  }
}
function writeSnooze(date, map) {
  try {
    localStorage.setItem(snoozeKey(date), JSON.stringify(map));
  } catch {
    /* storage unavailable: "Later" only lasts until the next poll */
  }
}

/** "Later": hide these alerts for SNOOZE_MS. Returns the new snooze map and the time it was set. */
function snoozeAlerts(date, ids) {
  const at = Date.now();
  const map = { ...readSnooze(date) };
  ids.forEach((id) => { map[id] = at + SNOOZE_MS; });
  writeSnooze(date, map);
  return { map, at };
}

/**
 * Pop-up for live NG alerts (runs not submitted yet, >= 3% NG, not acknowledged), so a 班長 or above can step in
 * while the run is still going. Shows every unacknowledged alert, also the ones already on when the page opens.
 * "Later" hides them for 10 minutes (kept in this browser, shared by its tabs); Acknowledge clears the alert for
 * everyone until the % is 3 points above the acknowledged %.
 */
export default function LiveAlertModal({ alerts = [], rule, isJa, onOpenReport }) {
  const date = todayLocal();
  const [now, setNow] = useState(() => Date.now());
  const [snooze, setSnooze] = useState(() => readSnooze(date));

  // Re-check snoozes every 30 s, and pick up "Later" pressed in another tab
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30 * 1000);
    const onStorage = (e) => {
      if (e.key === snoozeKey(todayLocal())) setSnooze(readSnooze(todayLocal()));
    };
    window.addEventListener("storage", onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const role = readStoredAuthUser()?.role || "";
  if (!POPUP_ROLES.has(role)) return null;

  const visible = alerts.filter((a) => !(snooze[liveAlertId(a)] > now));
  if (!visible.length) return null;

  // One card per tablet run (pair machines share a session)
  const cards = [];
  const byKey = new Map();
  visible.forEach((a) => {
    const k = `${a.factory}|${a.sessionID || a.machine}`;
    if (!byKey.has(k)) {
      byKey.set(k, []);
      cards.push({ key: k, factory: a.factory, entries: byKey.get(k) });
    }
    byKey.get(k).push({ ...a, alert: true, over: true, acks: a.ack ? [a.ack] : [] });
  });

  const later = () => {
    const { map, at } = snoozeAlerts(date, visible.map(liveAlertId));
    setSnooze(map);
    setNow(at);
  };

  return (
    <ModalShell
      open
      onClose={later}
      zIndex="z-[70]"
      maxWidth="max-w-2xl"
      eyebrow={isJa ? "生産中の不良アラート" : "Live NG alert"}
      title={
        isJa
          ? `${visible.length}台の生産中の不良率が${rule?.pct ?? 3}%を超えています`
          : `${visible.length} running machine${visible.length > 1 ? "s are" : " is"} over ${rule?.pct ?? 3}% NG`
      }
      subtitle={
        isJa
          ? "まだ提出されていない生産です。現場の機械・材料・作業を確認し、「確認しました」を押してください。"
          : "These runs are not submitted yet. Check the machine, material and work on the floor, then press Acknowledge."
      }
      footer={
        <>
          <button
            type="button"
            onClick={onOpenReport}
            className="rounded-[6px] px-3 py-1.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-primary/10"
          >
            {isJa ? "デイリーレポートで見る" : "Open in Daily Report"}
          </button>
          <button
            type="button"
            onClick={later}
            className="rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
          >
            {isJa ? "10分後に再表示" : "Remind me in 10 min"}
          </button>
        </>
      }
    >
      <div className="max-h-[65vh] overflow-y-auto p-4 grid gap-3 sm:grid-cols-2">
        {cards.map((c) => {
          const e0 = c.entries[0];
          return (
            <div key={c.key} className="freya-card p-1.5">
              <div className="px-2.5 pt-1.5 pb-1 text-[12px] text-[var(--text-muted)]">
                {c.factory} · {e0.背番号}{e0.worker ? ` · ${e0.worker}` : ""}
                {e0.pieces != null && ` · ${isJa ? "生産" : "made"} ${e0.pieces}`}
              </div>
              <LiveDefectsCard
                entries={c.entries}
                isJa={isJa}
                factory={c.factory}
                date={date}
                rule={rule}
                title={c.entries.map((e) => e.machine).join(" ⇄ ")}
                className="twin-defects--flat"
              />
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}
