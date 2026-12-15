import { cardClass, expiryState } from "./customerHelpers";

/* Shared look for the Customer Management screens (list, detail tabs, dialogs). */

export function Icon({ name, size = 16, className = "" }) {
  return <span className={`material-symbols-outlined ${className}`} style={{ fontSize: size }}>{name}</span>;
}

export function Field({ label, children, className = "", hint }) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{label}</span>
      {children}
      {hint ? <span className="text-[11px] text-[var(--text-muted)]">{hint}</span> : null}
    </label>
  );
}

const TONES = {
  blue: "border-[var(--freya-blue)]/30 bg-[var(--freya-blue)]/10 text-[var(--freya-blue)]",
  green: "border-[var(--status-complete)]/30 bg-[var(--status-complete)]/10 text-[var(--status-complete)]",
  amber: "border-[var(--status-warning)]/30 bg-[var(--status-warning)]/10 text-[var(--status-warning)]",
  red: "border-[var(--status-critical)]/30 bg-[var(--status-critical)]/10 text-[var(--status-critical)]",
  gray: "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]",
};

export function Badge({ tone = "gray", children, mono = false, title }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium ${mono ? "font-mono" : ""} ${TONES[tone] || TONES.gray}`}>
      {children}
    </span>
  );
}

export function Card({ title, icon, actions, children, className = "", bodyClassName = "p-4" }) {
  return (
    <div className={`${cardClass} ${className}`}>
      {title ? (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            {icon ? <Icon name={icon} className="text-[var(--freya-blue)]" /> : null}
            {title}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

export function InfoRow({ label, children }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 py-1.5 text-xs">
      <span className="text-[var(--text-muted)]">{label}</span>
      <span className="min-w-0 break-words text-[var(--text-primary)]">{children ?? "—"}</span>
    </div>
  );
}

export function Notice({ notice, onClose }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-3 rounded-[6px] border px-4 py-3 text-xs font-semibold ${notice.tone === "success"
        ? "border-[var(--status-complete)]/30 bg-[var(--status-complete)]/10 text-[var(--text-primary)]"
        : "border-[var(--status-critical)]/30 bg-[var(--status-critical)]/10 text-[var(--text-primary)]"}`}
    >
      <span>{notice.message}</span>
      <button type="button" onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

export function ExternalLink({ href, children, mono = false }) {
  if (!href) return <span className="text-[var(--text-muted)]">—</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1 text-[var(--freya-blue)] hover:underline ${mono ? "font-mono" : ""}`}>
      <span className="break-all">{children || href}</span>
      <Icon name="open_in_new" size={12} />
    </a>
  );
}

export function ExpiryBadge({ value, tr }) {
  const state = expiryState(value);
  if (state === "expired") return <Badge tone="red">{tr("Expired", "期限切れ")}</Badge>;
  if (state === "thisMonth") return <Badge tone="amber">{tr("This month", "今月まで")}</Badge>;
  return null;
}

/** State of a device script / server against GitHub. */
export function VersionBadge({ state, behindBy, tr }) {
  switch (state) {
    case "up-to-date":
      return <Badge tone="green">{tr("Up to date", "最新")}</Badge>;
    case "behind":
      return <Badge tone="amber">{tr(`${behindBy} behind`, `${behindBy}件遅れ`)}</Badge>;
    case "unknown-version":
      return <Badge tone="red" title={tr("Does not match any recent GitHub version (edited on the device, or very old)", "最近のGitHubのどのバージョンとも一致しません（端末上で編集済み、または古い）")}>{tr("Unknown version", "不明なバージョン")}</Badge>;
    case "not-reporting":
      return <Badge tone="gray" title={tr("The device has not reported a script version yet", "端末からバージョン報告がまだありません")}>{tr("Not reporting", "報告なし")}</Badge>;
    case "no-version":
      return <Badge tone="gray">{tr("No version info", "バージョン情報なし")}</Badge>;
    case "unreachable":
      return <Badge tone="red">{tr("Unreachable", "接続不可")}</Badge>;
    case "error":
      return <Badge tone="red">{tr("Error", "エラー")}</Badge>;
    default:
      return <Badge tone="gray">—</Badge>;
  }
}

export function EmptyNote({ children }) {
  return (
    <p className="rounded-[6px] border border-dashed border-[var(--border)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">{children}</p>
  );
}
