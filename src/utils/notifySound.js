/**
 * Notification sounds (public/sounds/*.mp3). Browsers only play sound after the person has clicked or
 * typed on the page once; before that play() is refused and we stay silent. Only one open tab plays a
 * given sound at a time.
 */
const cache = new Map();

function audioFor(name) {
  if (!cache.has(name)) {
    const a = new Audio(`${import.meta.env.BASE_URL}sounds/${name}.mp3`);
    a.preload = "auto";
    a.volume = 0.7;
    cache.set(name, a);
  }
  return cache.get(name);
}

/** name: "chatwork" | "bell". force skips the one-tab check (menu preview). */
export function playNotifySound(name, { force = false } = {}) {
  if (!force) {
    const key = `notifySound.last.${name}`;
    try {
      const last = Number(localStorage.getItem(key)) || 0;
      if (Date.now() - last < 2500) return; // another tab (or another part of this page) just played it
      localStorage.setItem(key, String(Date.now()));
    } catch {
      /* fine */
    }
  }
  const a = audioFor(name);
  try {
    a.currentTime = 0;
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* not allowed yet */
  }
}
