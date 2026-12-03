import { useEffect, useState } from "react";

/**
 * "Something new, not looked at yet" flags (bell, Chatwork bubble). Kept in localStorage so the pulse
 * survives a reload and every open tab agrees: set when something new arrives, cleared when the person
 * presses the button, and set again only by the next new thing.
 */
const EVENT = "attention:change";
const storageKey = (key) => `attention.${key}`;

export function readAttention(key) {
  try {
    return localStorage.getItem(storageKey(key)) === "1";
  } catch {
    return false;
  }
}

export function setAttention(key, on) {
  try {
    if (on) localStorage.setItem(storageKey(key), "1");
    else localStorage.removeItem(storageKey(key));
  } catch {
    /* storage unavailable: the pulse just won't persist */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { key, on } }));
}

export function useAttention(key) {
  const [on, setOn] = useState(() => readAttention(key));
  useEffect(() => {
    const onChange = (e) => {
      if (e.detail?.key === key) setOn(Boolean(e.detail.on));
    };
    const onStorage = (e) => {
      if (e.key === storageKey(key)) setOn(e.newValue === "1"); // another tab
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [key]);
  return on;
}
