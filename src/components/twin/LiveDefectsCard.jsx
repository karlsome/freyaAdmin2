import { useState } from "react";
import { acknowledgeDefectAlert, LIVE_DEFECTS_ACKED_EVENT } from "../../services/digitalTwinApi";
import { currentAdmin } from "../../hooks/useLiveDefects";
import { formatNumber } from "./twinTheme";

function hhmm(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
}

/**
 * Live NG of the machine(s) in the current run and the defects it is made of, with the 3% alert and its
 * Acknowledge button (saved in Sasaki_Coating_MasterDB.freyaAdmin2Logs: who / when / NG at that moment).
 *
 * entries: /api/defects/live machines for this unit (1, or 2 for a pair). Machines of the same tablet session share
 *          one defect list (the tablet logs a run total), each keeps its own NG.
 */
export default function LiveDefectsCard({ entries = [], isJa, factory, date, rule, onAcked, compact = false, title = null, className = "" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const list = entries.filter(Boolean);
  if (!list.length) return null;

  const alerting = list.filter((e) => e.alert);
  const over = list.some((e) => e.over);
  const ng = Math.max(...list.map((e) => Number(e.ng) || 0));
  const pctList = list.map((e) => e.pct).filter((p) => p != null);
  const pct = pctList.length ? Math.max(...pctList) : null;
  // one defect list per tablet session
  const sessions = new Map();
  // (a grouped tablet that logs per machine gives each machine its own list -> add them up)
  list.forEach((e) => { const k = e.defectsPerMachine ? `${e.sessionID}|${e.machine}` : e.sessionID; if (!sessions.has(k)) sessions.set(k, e); });
  const defects = [];
  sessions.forEach((e) => (e.defects || []).forEach((d) => {
    const ex = defects.find((x) => x.name === d.name);
    if (ex) ex.count += d.count; else defects.push({ ...d });
  }));
  defects.sort((a, b) => b.count - a.count);
  const maxCount = Math.max(1, ...defects.map((d) => d.count));
  const lastAck = list.map((e) => e.ack).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
  const history = list.flatMap((e) => (e.acks || []).map((a) => ({ ...a, machine: e.machine })))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const limit = rule?.pct ?? 3;
  // After an acknowledgement the alert comes back when the % is realertPct points above the acknowledged %
  const nextAlertPct = lastAck?.pct != null ? Math.round((Number(lastAck.pct) + (rule?.realertPct ?? 3)) * 10) / 10 : null;

  async function acknowledge() {
    setBusy(true);
    setError("");
    try {
      const who = currentAdmin();
      for (const e of alerting) {
        await acknowledgeDefectAlert({
          factory, date, machine: e.machine, 背番号: e.背番号, sessionID: e.sessionID, worker: e.worker,
          ng: e.ng, pieces: e.pieces, pct: e.pct, defects: e.defects, by: who.by, role: who.role,
        });
      }
      window.dispatchEvent(new CustomEvent(LIVE_DEFECTS_ACKED_EVENT));
      await onAcked?.();
    } catch (err) {
      setError(err.message || "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`twin-drawer__section twin-defects ${alerting.length ? "twin-defects--alert" : ""} ${className}`} aria-label={isJa ? "不良（生産中）" : "Defects (live)"}>
      {!compact && (
        <div className="twin-drawer__section-header">
          <span className="twin-drawer__section-title">
            <span className="material-symbols-outlined">report</span>
            {title || (isJa ? "不良（生産中）" : "Defects (live)")}
          </span>
          <span className={`twin-defects__pill ${over ? "twin-defects__pill--over" : ""}`}>
            NG {formatNumber(ng)}{pct != null ? ` · ${pct}%` : ""}
          </span>
        </div>
      )}

      {list.length > 1 && (
        <div className="twin-defects__machines">
          {list.map((e) => (
            <span key={e.machine}>{e.machine} NG <b>{formatNumber(e.ng)}</b>{e.pct != null ? ` (${e.pct}%)` : ""}</span>
          ))}
        </div>
      )}

      {alerting.length > 0 && (
        <div className="twin-defects__alert" role="alert">
          <span className="material-symbols-outlined">warning</span>
          <div className="min-w-0 flex-1">
            <b>{isJa ? `不良率 ${pct}%（基準 ${limit}%）` : `NG at ${pct}% (limit ${limit}%)`}</b>
            <div>{isJa ? "機械・材料・作業を確認してください" : "Check the machine, material and work now"}</div>
          </div>
          <button type="button" className="twin-defects__ack" onClick={acknowledge} disabled={busy}>
            {busy ? "…" : isJa ? "確認しました" : "Acknowledge"}
          </button>
        </div>
      )}
      {error && <div className="twin-defects__error">{error}</div>}

      {!alerting.length && lastAck && (
        <div className="twin-defects__acked">
          <span className="material-symbols-outlined">task_alt</span>
          {isJa
            ? `${lastAck.by} が ${hhmm(lastAck.at)} に確認（NG ${lastAck.ng}${lastAck.pct != null ? `・${lastAck.pct}%` : ""}）${nextAlertPct != null ? `・${nextAlertPct}%で再通知` : ""}`
            : `Acknowledged by ${lastAck.by} at ${hhmm(lastAck.at)} (NG ${lastAck.ng}${lastAck.pct != null ? `, ${lastAck.pct}%` : ""})${nextAlertPct != null ? ` · alerts again at ${nextAlertPct}%` : ""}`}
        </div>
      )}

      {defects.length ? (
        <ul className="twin-defects__list">
          {defects.map((d) => (
            <li key={d.name}>
              <span className="twin-defects__name" title={d.name}>{d.name}</span>
              <span className="twin-defects__bar"><span style={{ width: `${(d.count / maxCount) * 100}%` }} /></span>
              <b>{formatNumber(d.count)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <div className="twin-defects__empty">
          {ng > 0
            ? isJa ? "不良の内訳はまだ記録されていません" : "No breakdown logged for this NG yet"
            : isJa ? "この生産ではまだ不良はありません" : "No defects in this run yet"}
        </div>
      )}

      {pct == null && ng > 0 && (
        <div className="twin-defects__note">{isJa ? "生産数がわからないため不良率は出せません" : "No live piece count, so no NG %"}</div>
      )}

      {history.length > 0 && (
        <div className="twin-defects__history">
          <button type="button" onClick={() => setShowHistory((v) => !v)}>
            {isJa ? `確認履歴 ${history.length} 件` : `${history.length} acknowledgement(s)`}
            <span className="material-symbols-outlined">{showHistory ? "expand_less" : "expand_more"}</span>
          </button>
          {showHistory && (
            <ul>
              {history.map((a, i) => (
                <li key={`${a.machine}-${a.at}-${i}`}>
                  <span>{hhmm(a.at)}</span> <b>{a.by}</b> · {a.machine} · NG {a.ng}{a.pct != null ? ` (${a.pct}%)` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
