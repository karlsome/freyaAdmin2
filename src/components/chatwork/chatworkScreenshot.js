import { CHATWORK_MAX_FILE_BYTES } from "../../services/chatworkApi";

// Elements never shown in the screenshot: the Chatwork panel/bubble themselves.
const SKIP = ["chatwork-panel", "chatwork-bubble"];

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function pageSlug() {
  const path = window.location.pathname.replace(/^\/freyaAdmin2\/?/, "").replace(/\/+$/, "");
  return (path || "home").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "page";
}

// Google Fonts stylesheets are cross-origin, so the library cannot read their @font-face rules, and a picture
// drawn through SVG cannot load fonts from another site. So the icon font (Material Symbols, else every icon is
// drawn as its name: "warning", "close"…) and Inter's basic-Latin files are fetched once (Google allows CORS)
// and inlined as data: URLs. Japanese text uses the system fallback: those fonts are many MB.
const INLINE_FONTS = [
  { link: /Material\+Symbols/, face: () => true },
  { link: /family=Inter\b/, face: (f) => /font-style:\s*normal/.test(f) && /unicode-range:\s*U\+0000-00FF/i.test(f) },
];
let iconFontCss;
async function loadIconFontCss() {
  const links = [...document.querySelectorAll('link[rel="stylesheet"][href*="fonts.googleapis.com"]')];
  const parts = await Promise.all(INLINE_FONTS.map((spec) => {
    const link = links.find((l) => spec.link.test(l.href));
    return link ? inlineFaces(link.href, spec.face) : "";
  }));
  return parts.join("\n");
}
async function inlineFaces(href, keep) {
  const css = await fetch(href).then((r) => (r.ok ? r.text() : ""));
  const faces = (css.match(/@font-face\s*{[^}]*}/g) || []).filter(keep);
  const inlined = await Promise.all(
    faces.map(async (face) => {
      const url = /url\(([^)]+)\)/.exec(face)?.[1]?.replace(/["']/g, "");
      if (!url) return "";
      const blob = await fetch(url, { cache: "force-cache" }).then((r) => (r.ok ? r.blob() : null));
      if (!blob) return "";
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
      return face.replace(url, dataUrl);
    })
  );
  return inlined.join("\n");
}
function iconFontCssText() {
  if (!iconFontCss) iconFontCss = loadIconFontCss().catch(() => ((iconFontCss = undefined), ""));
  return iconFontCss;
}

/** Screenshot of what is on screen now (the visible viewport of freyaAdmin2), as a PNG File (JPEG if a PNG is over 5 MB). */
export async function captureCurrentPage() {
  const [{ domToBlob }, fontCss] = await Promise.all([import("modern-screenshot"), iconFontCssText()]);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const opts = (scale, type, quality) => ({
    width,
    height,
    scale,
    type,
    quality,
    backgroundColor: getComputedStyle(document.body).backgroundColor || "#ffffff",
    filter: (node) => !(node instanceof Element && SKIP.some((c) => node.classList.contains(c))),
    // The page's own scroll position: show what the user sees, not the top of the document.
    style: { transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)` },
    fetch: { requestInit: { cache: "force-cache" } },
    font: fontCss ? { cssText: fontCss } : undefined,
  });
  const name = `freyaAdmin_${pageSlug()}_${stamp()}`;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  let blob = await domToBlob(document.body, opts(scale, "image/png"));
  if (blob && blob.size <= CHATWORK_MAX_FILE_BYTES) return new File([blob], `${name}.png`, { type: "image/png" });
  for (const q of [0.9, 0.75]) {
    blob = await domToBlob(document.body, opts(1, "image/jpeg", q));
    if (blob && blob.size <= CHATWORK_MAX_FILE_BYTES) return new File([blob], `${name}.jpg`, { type: "image/jpeg" });
  }
  throw new Error("screenshot is larger than 5 MB");
}
