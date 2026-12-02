import { playNotifySound } from "../../utils/notifySound";

/** New-message sound for the Chatwork panel (public/sounds/chatwork.mp3), with an on/off setting. */
const SOUND_KEY = "chatwork.sound"; // "off" = muted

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

/** `force` skips the mute + one-tab checks (used for the menu's preview). */
export function playChatworkChime({ force = false } = {}) {
  if (!force && !isChatworkSoundOn()) return;
  playNotifySound("chatwork", { force });
}
