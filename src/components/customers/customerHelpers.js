/* Plain helpers + style constants for the Customer Management screens. */

export const CUSTOMER_PAGE_ROLES = ["admin"]; // same rule as legacy FreyaAdmin
export const COMMENT_ROLES = ["admin"];

export const inputClass =
  "w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all duration-150 focus:border-[var(--freya-blue)] focus:ring-1 focus:ring-[var(--freya-blue)] read-only:opacity-70";
export const primaryButtonClass =
  "inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--freya-blue)] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-90 disabled:opacity-50";
export const secondaryButtonClass =
  "inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] shadow-2xs transition hover:bg-[var(--surface-hover)] disabled:opacity-50";
export const dangerButtonClass =
  "inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--status-critical)] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-90 disabled:opacity-50";
export const linkButtonClass = "text-xs font-semibold hover:underline disabled:opacity-50";
export const cardClass = "freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm";

export function dateOnly(value) {
  if (!value) return "";
  return String(value).split("T")[0];
}

export function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "3 min ago" style, short. */
export function timeAgo(value, tr) {
  if (!value) return tr("never", "なし");
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return "—";
  const min = Math.round(ms / 60000);
  if (min < 1) return tr("just now", "たった今");
  if (min < 60) return tr(`${min} min ago`, `${min}分前`);
  const h = Math.round(min / 60);
  if (h < 48) return tr(`${h} h ago`, `${h}時間前`);
  return tr(`${Math.round(h / 24)} days ago`, `${Math.round(h / 24)}日前`);
}

/** Devices report every ~30 s; 3 minutes without a report = offline. */
export function isOnline(lastSeen) {
  if (!lastSeen) return false;
  return Date.now() - new Date(lastSeen).getTime() < 3 * 60 * 1000;
}

export function expiryState(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (d < today) return "expired";
  if (d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth()) return "thisMonth";
  return null;
}

export function cleanDevices(devices) {
  return devices.map((d) => ({
    name: String(d.name || "").trim(),
    uniqueId: String(d.uniqueId || "").trim(),
    brand: String(d.brand || "").trim(),
  }));
}

export function duplicateDeviceId(devices) {
  const seen = new Set();
  for (const d of devices) {
    if (seen.has(d.uniqueId)) return d.uniqueId;
    seen.add(d.uniqueId);
  }
  return null;
}

export function kindLabel(kind, tr) {
  if (kind === "device-script") return tr("Device script", "端末スクリプト");
  if (kind === "web-app") return tr("Web app / server", "Webアプリ / サーバー");
  return tr("Other", "その他");
}
