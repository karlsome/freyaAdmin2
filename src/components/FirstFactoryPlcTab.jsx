import { useEffect, useMemo, useState } from "react";
import { BASE_URL } from "../services/api";

/**
 * PLC data of one 第一工場 roll (PSA2 miniPC, ioT/trw_ocr), shown in FirstFactoryDetailModal.
 *
 * Source: submittedDB.firstFactoryProduction.trwReadings
 *   start / end   readings taken when the roll started / finished
 *   perMinute     one entry per minute while the roll ran (uploaded once, at the end)
 *   lengthM       roll length from the miniPC meters counter (end - start)
 * perMinute is fetched from Kurachi GET /api/production/queue/trw-minutes when the
 * record passed in does not carry it (lists usually leave it out).
 */

const FIELDS = [
  { key: "lineSpeed", ja: "ラインスピード", en: "Line speed", unit: "m/min" },
  { key: "ovenTemp1", ja: "炉 1", en: "Oven 1", unit: "°C" },
  { key: "ovenTemp2", ja: "炉 2", en: "Oven 2", unit: "°C" },
  { key: "ovenTemp3", ja: "炉 3", en: "Oven 3", unit: "°C" },
  { key: "gapLami1L", ja: "ラミネート1 L", en: "Gap 1 L", unit: "mm" },
  { key: "gapLami1R", ja: "ラミネート1 R", en: "Gap 1 R", unit: "mm" },
  { key: "gapLami2L", ja: "ラミネート2 L", en: "Gap 2 L", unit: "mm" },
  { key: "gapLami2R", ja: "ラミネート2 R", en: "Gap 2 R", unit: "mm" },
  { key: "gapLami3L", ja: "ラミネート3 L", en: "Gap 3 L", unit: "mm" },
  { key: "gapLami3R", ja: "ラミネート3 R", en: "Gap 3 R", unit: "mm" },
  { key: "gapConveyor", ja: "コンベアギャップ", en: "Conveyor gap", unit: "mm" },
  { key: "windTension", ja: "巻取張力", en: "Tension", unit: "%" },
  { key: "rollTemp", ja: "ロール温度", en: "Roll temp", unit: "°C" },
  { key: "rollTempTarget", ja: "ロール目標温度", en: "Roll target", unit: "°C" },
  { key: "ambientTemp", ja: "室温", en: "Room temp", unit: "°C" },
  { key: "ambientHumidity", ja: "湿度", en: "Humidity", unit: "%" },
  { key: "windLength", ja: "巻取長さ", en: "Wound length", unit: "m" },
];

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const fmt = (v, digits = 1) => (num(v) === null ? "—" : v.toFixed(digits));
const fmtTime = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit" });
};

function Sparkline({ values }) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v !== null);
  if (pts.length < 2) return <span className="text-[var(--text-muted)]">—</span>;
  const W = 120;
  const H = 26;
  const min = Math.min(...pts.map(([, v]) => v));
  const max = Math.max(...pts.map(([, v]) => v));
  const span = max - min || 1;
  const last = values.length - 1 || 1;
  const d = pts
    .map(([i, v], n) => `${n ? "L" : "M"}${((i / last) * (W - 2) + 1).toFixed(1)},${(H - 2 - ((v - min) / span) * (H - 4)).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-blue-500" />
    </svg>
  );
}

export default function FirstFactoryPlcTab({ roll, isJa }) {
  const trw = roll?.trwReadings || {};
  const [minutes, setMinutes] = useState(Array.isArray(trw.perMinute) ? trw.perMinute : null);
  const [error, setError] = useState("");
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    if (Array.isArray(trw.perMinute) || !roll?._id) return undefined;
    let cancelled = false;
    fetch(`${BASE_URL}api/production/queue/trw-minutes?_id=${encodeURIComponent(String(roll._id))}`)
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok || !data.success) throw new Error(data.error || "load failed");
        setMinutes(Array.isArray(data.perMinute) ? data.perMinute : []);
      })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [roll?._id, trw.perMinute]);

  const loading = minutes === null && !error && Boolean(roll?._id);
  const list = useMemo(() => minutes || [], [minutes]);
  const stats = useMemo(() => FIELDS.map((f) => {
    const vals = list.map((m) => num(m[f.key]));
    const ok = vals.filter((v) => v !== null);
    return {
      ...f,
      vals,
      min: ok.length ? Math.min(...ok) : null,
      max: ok.length ? Math.max(...ok) : null,
      avg: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null,
    };
  }), [list]);

  const hasAny = trw.start || trw.end || list.length;
  if (!hasAny && !loading) {
    return (
      <div className="p-6 rounded-[6px] border border-dashed border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
        {error
          ? (isJa ? `PLC データを読み込めません (${error})` : `Could not load PLC data (${error})`)
          : (isJa ? "このロールの PLC データはありません" : "No PLC data for this roll")}
      </div>
    );
  }

  const card = "p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)]";
  const label = "text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1";

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className={card}>
          <p className={label}>{isJa ? "ロール長さ (PLC)" : "Roll length (PLC)"}</p>
          <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
            {num(trw.lengthM) === null ? "—" : <>{trw.lengthM.toFixed(1)} <span className="text-xs font-normal">m</span></>}
          </p>
        </div>
        <div className={card}>
          <p className={label}>{isJa ? "平均ラインスピード" : "Avg line speed"}</p>
          <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
            {fmt(stats[0].avg)} <span className="text-xs font-normal">m/min</span>
          </p>
        </div>
        <div className={card}>
          <p className={label}>{isJa ? "開始時記録" : "Start reading"}</p>
          <p className="text-sm font-bold text-[var(--text-primary)] font-mono">{fmtTime(trw.start?.capturedAt)}</p>
        </div>
        <div className={card}>
          <p className={label}>{isJa ? "毎分データ" : "Per-minute data"}</p>
          <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
            {loading ? (isJa ? "読込中..." : "Loading...") : <>{list.length} <span className="text-xs font-normal">{isJa ? "分" : "min"}</span></>}
          </p>
        </div>
      </div>

      {/* Per value: start / end / min / avg / max + trend */}
      <div className="rounded-[6px] border border-[var(--border)] overflow-x-auto">
        <table className="w-full text-xs font-mono">
          <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
            <tr>
              <th className="text-left px-3 py-2 font-semibold">{isJa ? "項目" : "Value"}</th>
              <th className="text-right px-2 py-2 font-semibold">{isJa ? "開始" : "Start"}</th>
              <th className="text-right px-2 py-2 font-semibold">{isJa ? "終了" : "End"}</th>
              <th className="text-right px-2 py-2 font-semibold">{isJa ? "最小" : "Min"}</th>
              <th className="text-right px-2 py-2 font-semibold">{isJa ? "平均" : "Avg"}</th>
              <th className="text-right px-2 py-2 font-semibold">{isJa ? "最大" : "Max"}</th>
              <th className="text-left px-3 py-2 font-semibold">{isJa ? "推移" : "Trend"}</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.key} className="border-t border-[var(--border)]">
                <td className="px-3 py-1.5 text-[var(--text-secondary)] whitespace-nowrap">
                  {isJa ? s.ja : s.en} <span className="text-[var(--text-muted)]">({s.unit})</span>
                </td>
                <td className="px-2 py-1.5 text-right text-[var(--text-primary)]">{fmt(trw.start?.[s.key])}</td>
                <td className="px-2 py-1.5 text-right text-[var(--text-primary)]">{fmt(trw.end?.[s.key])}</td>
                <td className="px-2 py-1.5 text-right">{fmt(s.min, 2)}</td>
                <td className="px-2 py-1.5 text-right font-bold text-[var(--text-primary)]">{fmt(s.avg, 2)}</td>
                <td className="px-2 py-1.5 text-right">{fmt(s.max, 2)}</td>
                <td className="px-3 py-1"><Sparkline values={s.vals} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Every minute */}
      {list.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
          >
            {showTable
              ? (isJa ? "毎分データを閉じる" : "Hide per-minute data")
              : (isJa ? `毎分データを表示 (${list.length} 分)` : `Show per-minute data (${list.length} min)`)}
          </button>
          {showTable && (
            <div className="mt-2 rounded-[6px] border border-[var(--border)] overflow-auto max-h-[360px]">
              <table className="text-[11px] font-mono whitespace-nowrap">
                <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)] sticky top-0">
                  <tr>
                    <th className="text-left px-2 py-1.5 font-semibold">{isJa ? "時刻" : "Time"}</th>
                    {FIELDS.map((f) => (
                      <th key={f.key} className="text-right px-2 py-1.5 font-semibold">{isJa ? f.ja : f.en}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.map((m, i) => (
                    <tr key={`${m.at}-${i}`} className="border-t border-[var(--border)]">
                      <td className="px-2 py-1 text-[var(--text-secondary)]">{fmtTime(m.at)}</td>
                      {FIELDS.map((f) => (
                        <td key={f.key} className="px-2 py-1 text-right text-[var(--text-primary)]">
                          {fmt(m[f.key], f.key.startsWith("gap") ? 2 : 1)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <p className="text-[10px] text-[var(--text-muted)]">
        {isJa
          ? "PSA2 の PLC から miniPC が毎秒読み取り、1 分ごとに記録 (ギャップは 1 分平均)。ロール完了時に 1 回だけアップロードされます。"
          : "Read from the PSA2 PLC by the miniPC every second, logged once a minute (gaps = 1-minute average). Uploaded once when the roll finishes."}
      </p>
    </div>
  );
}
