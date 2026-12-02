import { useState } from "react";

function initials(name) {
  return String(name || "?").trim().slice(0, 2).toUpperCase();
}

export function Avatar({ src, name, size = 32, square = false }) {
  const [broken, setBroken] = useState(false);
  const radius = square ? "rounded-[8px]" : "rounded-full";
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) };
  if (src && !broken) {
    return <img src={src} alt="" onError={() => setBroken(true)} className={`${radius} flex-shrink-0 border border-[var(--border)] object-cover`} style={style} />;
  }
  return (
    <span className={`${radius} flex flex-shrink-0 items-center justify-center bg-[var(--freya-blue-subtle)] font-bold text-[var(--freya-blue)]`} style={style}>
      {initials(name)}
    </span>
  );
}
