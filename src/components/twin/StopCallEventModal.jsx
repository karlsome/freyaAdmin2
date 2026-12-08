import ModalShell from "../ModalShell";
import "./twin.css";

function formatWait(sec, isJa) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (isJa) return m ? `${m}分${r ? `${r}秒` : ""}` : `${r}秒`;
  return m ? `${m}m${r ? ` ${r}s` : ""}` : `${r}s`;
}

function StopCard({ e, isJa, together, focused }) {
  const isCnc = e.type === "cncCancel";
  const color = isCnc ? "#ec4899" : "#ef4444";
  const wait = e.open ? e.durationSec : (e.waitSeconds ?? e.durationSec);
  const resolvedBy = e.resolution === "canceled"
    ? (isJa ? "取消（猶予時間内）" : "Canceled (grace period)")
    : e.leaderName
      ? `${e.leaderName}${e.leaderRole ? `（${e.leaderRole}）` : ""}${e.resolution === "gatekeeper" ? (isJa ? " · ゲートキーパー" : " · gatekeeper") : ""}`
      : e.open ? (isJa ? "対応待ち" : "Waiting") : (isJa ? "自動解除" : "Auto unlock");
  return (
    <div
      className={`twin-stop-card${e.open ? " twin-stop-card--open" : ""}`}
      style={{ "--stop": color, ...(focused ? { boxShadow: `0 0 0 2px ${color}` } : {}) }}
    >
      <div className="twin-stop-card__top">
        <span className="twin-stop-card__type">
          <span className="material-symbols-outlined">{isCnc ? "dangerous" : "campaign"}</span>
          {isCnc ? (isJa ? "CNC中断" : "CNC cancel") : (isJa ? "停止呼出" : "Stop call")}
        </span>
        {e.unit && together ? <span className="twin-run-card__order">{e.unit}</span> : null}
        {e.sebanggo ? <span className="twin-stop-card__sebanggo">{e.sebanggo}</span> : null}
        <span className="twin-stop-card__time">
          {e.start}〜{e.open ? (isJa ? "対応中" : "now") : e.end}
          <b>{formatWait(wait, isJa)}</b>
        </span>
      </div>
      <div className="twin-stop-card__people">
        <span title={isJa ? "呼出者" : "Called by"}>
          <span className="material-symbols-outlined">person</span>
          <em>{isJa ? "呼出" : "Called"}</em>{e.caller || "—"}
        </span>
        <span title={isJa ? "対応者" : "Resolved by"}>
          <span className="material-symbols-outlined">{e.leaderName ? "verified_user" : e.open ? "hourglass_top" : "lock_open"}</span>
          <em>{isJa ? "対応" : "Resolved"}</em>{resolvedBy}
        </span>
      </div>
      {e.reason ? (
        <div className="mt-1.5 text-[12px] text-[var(--text-secondary)]">
          <span className="font-semibold">{isJa ? "理由" : "Reason"}：</span>{e.reason}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Timeline stop call (red segment) -> who called, which leader came and how long it took.
 * events: the machine's (and its running partner's) stop calls today; focusIds: the ones inside the clicked segment.
 */
export default function StopCallEventModal({ open, onClose, machineLabel, events = [], focusIds = [], together, date, isJa }) {
  if (!open) return null;
  const focus = new Set(focusIds);
  const clicked = events.filter((e) => focus.has(e.id));
  const others = events.filter((e) => !focus.has(e.id));
  const totalSec = events.reduce((s, e) => s + (Number(e.open ? e.durationSec : (e.waitSeconds ?? e.durationSec)) || 0), 0);

  return (
    <ModalShell
      open
      onClose={onClose}
      zIndex="z-[60]"
      maxWidth="max-w-xl"
      eyebrow={isJa ? "呼出・停止" : "Stop call"}
      title={machineLabel}
      subtitle={`${date ? `${date} · ` : ""}${isJa ? `本日 ${events.length}回 · 合計 ${formatWait(totalSec, isJa)}` : `${events.length} today · ${formatWait(totalSec, isJa)} in total`}`}
    >
      <div className="max-h-[70vh] overflow-y-auto px-6 py-5 space-y-4">
        {clicked.length === 0 ? (
          <p className="text-[13px] text-[var(--text-muted)]">
            {isJa ? "この時間の呼出の詳細は見つかりませんでした（停止はCNCロックの可能性があります）。" : "No stop call details found for this time (it may have been a CNC lock)."}
          </p>
        ) : (
          <div className="twin-stops-list">
            {clicked.map((e) => <StopCard key={e.id} e={e} isJa={isJa} together={together} focused />)}
          </div>
        )}
        {others.length > 0 && (
          <div>
            <p className="mb-2 text-[12px] font-semibold text-[var(--text-secondary)]">{isJa ? "本日のほかの呼出" : "Other stop calls today"}</p>
            <div className="twin-stops-list">
              {others.map((e) => <StopCard key={e.id} e={e} isJa={isJa} together={together} />)}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
