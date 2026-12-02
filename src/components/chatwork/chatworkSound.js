/**
 * New-message chime for the Chatwork panel, made with Web Audio (no sound file).
 * Browsers only allow sound after the person has clicked or typed on the page once, so the
 * audio is unlocked on the first interaction. Only one open tab chimes per message.
 */
const SOUND_KEY = "chatwork.sound"; // "off" = muted
const LAST_KEY = "chatwork.lastChime";
let ctx = null;

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

if (typeof window !== "undefined") {
  const unlock = () => {
    const a = audio();
    if (a && a.state === "suspended") a.resume().catch(() => {});
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

export function isChatworkSoundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
export function setChatworkSoundOn(on) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
}

/** Two soft notes. `force` skips the mute + one-tab checks (used for the menu's preview). */
export function playChatworkChime({ force = false } = {}) {
  if (!force) {
    if (!isChatworkSoundOn()) return;
    try {
      const last = Number(localStorage.getItem(LAST_KEY)) || 0;
      if (Date.now() - last < 2500) return; // another tab (or the room view) just chimed
      localStorage.setItem(LAST_KEY, String(Date.now()));
    } catch {
      /* fine */
    }
  }
  const a = audio();
  if (!a || a.state !== "running") return;
  const now = a.currentTime;
  [
    [880, 0],
    [1318.5, 0.12],
  ].forEach(([freq, at]) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + at);
    gain.gain.exponentialRampToValueAtTime(0.18, now + at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.45);
    osc.connect(gain).connect(a.destination);
    osc.start(now + at);
    osc.stop(now + at + 0.5);
  });
}
