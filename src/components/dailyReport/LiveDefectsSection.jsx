import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveDefects } from "../../services/digitalTwinApi";
import LiveDefectsCard from "../twin/LiveDefectsCard";
import "../twin/twin.css";

const POLL_MS = 15 * 1000;

/**
 * Daily Report (today only): machines running right now that already have NG, with what the NG is made of.
 * Same data + 3% alert + Acknowledge as the 3D dashboard's machine panel, so the admin can act before the run is submitted.
 */
export default function LiveDefectsSection({ factories = [], date, isJa }) {
  const [byFactory, setByFactory] = useState({});
  const [rule, setRule] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const sectionRef = useRef(null);
  const key = factories.join("|");

  const load = useCallback(async () => {
    const list = key ? key.split("|") : [];
    const results = await Promise.all(list.map((f) => fetchLiveDefects(f, date).then((d) => [f, d]).catch(() => [f, null])));
    const next = {};
    results.forEach(([f, d]) => {
      if (!d) return;
      next[f] = d.machines || [];
      if (d.rule) setRule(d.rule);
    });
    setByFactory(next);
    setLoaded(true);
  }, [key, date]);

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  // One card per tablet run (pair machines share a session) with NG > 0; alerts first, then highest %
  const cards = [];
  Object.entries(byFactory).forEach(([factory, machines]) => {
    const bySession = new Map();
    machines.filter((m) => (Number(m.ng) || 0) > 0).forEach((m) => {
      const k = m.sessionID || m.machine;
      if (!bySession.has(k)) bySession.set(k, []);
      bySession.get(k).push(m);
    });
    bySession.forEach((entries, k) => cards.push({ key: `${factory}|${k}`, factory, entries }));
  });
  const score = (c) => [c.entries.some((e) => e.alert) ? 1 : 0, Math.max(...c.entries.map((e) => e.pct || 0))];
  cards.sort((a, b) => score(b)[0] - score(a)[0] || score(b)[1] - score(a)[1]);
  const alertCount = cards.filter((c) => c.entries.some((e) => e.alert)).length;

  // Opened from the bell (?live=1): scroll here once the section has loaded
  const scrolled = useRef(false);
  useEffect(() => {
    if (!loaded || scrolled.current) return;
    if (new URLSearchParams(window.location.search).get("live") !== "1") return;
    scrolled.current = true;
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loaded]);

  if (!loaded) return null;
  return (
    <section id="live-defects" ref={sectionRef} className="space-y-3 scroll-mt-24" aria-label={isJa ? "生産中の不良" : "Live defects"}>
      <h2 className="text-h3 text-[var(--text-primary)] flex items-center gap-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
        </span>
        {isJa ? "いま生産中の不良" : "Defects right now (in progress)"}
        <span className="font-normal text-[var(--text-muted)]">· {cards.length}</span>
        {alertCount > 0 && (
          <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
            {isJa ? `要確認 ${alertCount}` : `${alertCount} need attention`}
          </span>
        )}
      </h2>
      <p className="text-[12px] text-[var(--text-muted)]">
        {isJa
          ? `まだ提出されていない生産の不良です（15秒ごとに更新）。${rule?.pct ?? 3}%以上かつ${rule?.minNg ?? 5}個以上で赤くなります。確認後は、確認時の%より${rule?.realertPct ?? 3}ポイント上がると再び赤くなります。`
          : `NG of runs not submitted yet (updates every 15 s). Turns red at ${rule?.pct ?? 3}% or more with at least ${rule?.minNg ?? 5} NG. After an acknowledgement it turns red again once the % is ${rule?.realertPct ?? 3} points above the acknowledged %.`}
      </p>
      {cards.length === 0 ? (
        <div className="freya-card p-4 text-[13px] text-[var(--text-muted)] flex items-center gap-2">
          <span className="material-symbols-outlined text-emerald-600" style={{ fontSize: 18 }}>check_circle</span>
          {isJa ? "いま生産中の不良はありません" : "No NG in the runs going on right now"}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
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
                  onAcked={load}
                  title={c.entries.map((e) => e.machine).join(" ⇄ ")}
                  className="twin-defects--flat"
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
