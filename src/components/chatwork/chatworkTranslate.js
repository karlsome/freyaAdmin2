import { translateTextApi } from "../../services/api";

/**
 * Chatwork message translation through Kurachi's /api/translate (MyMemory, same service as Defect management).
 * To use as little of the daily allowance as possible:
 *  - only the readable text is sent (Chatwork tags, To/RE name lines, quotes, file names and URLs are dropped);
 *  - every result is kept in this browser (localStorage), so a message is translated once per language;
 *  - the panel only asks for messages that are on screen, two at a time.
 */
/**
 * Off by default. Turning it on lasts for this browser tab only (sessionStorage: gone when the tab is closed)
 * and for at most one hour, so it can't be left running by accident.
 */
export const TRANSLATE_KEY = "chatwork.translateTo"; // sessionStorage: { code, until }
export const TRANSLATE_FOR_MS = 60 * 60 * 1000;
export const TRANSLATE_LANGS = [
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "zh-CN", label: "中文（简体）" },
  { code: "pt-BR", label: "Português" },
  { code: "es", label: "Español" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "tl", label: "Filipino" },
  { code: "ko", label: "한국어" },
];

const CACHE_PREFIX = "chatwork.tr.";
const MAX_BYTES = 450; // MyMemory accepts up to 500 bytes per request
const enc = new TextEncoder();
const bytes = (s) => enc.encode(s).length;

/** { code, until } while translation is on, else null. */
export function readTranslate() {
  try {
    localStorage.removeItem(TRANSLATE_KEY); // older builds kept it on forever here
    const v = JSON.parse(sessionStorage.getItem(TRANSLATE_KEY) || "null");
    if (v?.code && Number(v.until) > Date.now()) return { code: String(v.code), until: Number(v.until) };
    sessionStorage.removeItem(TRANSLATE_KEY);
  } catch {
    /* fine */
  }
  return null;
}
/** Turns translation on for one hour (code) or off (""). Returns the new state. */
export function writeTranslate(code) {
  const v = code ? { code, until: Date.now() + TRANSLATE_FOR_MS } : null;
  try {
    if (v) sessionStorage.setItem(TRANSLATE_KEY, JSON.stringify(v));
    else sessionStorage.removeItem(TRANSLATE_KEY);
  } catch {
    /* fine */
  }
  return v;
}

/** The text worth translating: no tags, names, quotes, files or links. "" when nothing is left. */
export function translatableText(body) {
  return String(body || "")
    .replace(/\[qt\][\s\S]*?\[\/qt\]/g, "")
    .replace(/\[download:\d+\][\s\S]*?\[\/download\]/g, "")
    .replace(/\[title\][\s\S]*?\[\/title\]/g, "")
    .replace(/\[(To:\d+|rp aid=\d+ to=\d+-\d+)\][^\n]*\n?/g, "") // To/RE + the name that follows, to end of line
    .replace(/\[(picon|pname|piconname):\d+\]/g, "")
    .replace(/\[[^\]\n]{1,60}\]/g, "") // any other [tag]
    .replace(/https?:\/\/\S+/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

const hasJapanese = (s) => /[぀-ヿ㐀-鿿ｦ-ﾟ]/.test(s);

/** Source language guess: Japanese if it has kana/kanji, else English. null when no translation is needed. */
export function sourceLang(text, target) {
  const src = hasJapanese(text) ? "ja" : "en";
  if (src === target.split("-")[0]) return null;
  if (!/\p{L}/u.test(text)) return null; // only numbers / symbols
  return src;
}

function chunks(text) {
  const out = [];
  let cur = "";
  const push = (piece) => {
    if (cur && bytes(`${cur}\n${piece}`) > MAX_BYTES) {
      out.push(cur);
      cur = piece;
    } else cur = cur ? `${cur}\n${piece}` : piece;
  };
  for (const line of text.split("\n")) {
    if (bytes(line) <= MAX_BYTES) {
      push(line);
      continue;
    }
    // A very long line: split after Japanese/English sentence ends, then hard-split if still too long.
    for (const sentence of line.split(/(?<=[。！？!?.])/)) {
      let s = sentence;
      while (bytes(s) > MAX_BYTES) {
        let cut = s.length;
        while (bytes(s.slice(0, cut)) > MAX_BYTES) cut = Math.floor(cut * 0.8);
        push(s.slice(0, cut));
        s = s.slice(cut);
      }
      if (s) push(s);
    }
  }
  if (cur) out.push(cur);
  return out;
}

const cacheKey = (messageId, target) => `${CACHE_PREFIX}${target}.${messageId}`;
export function cachedTranslation(messageId, target) {
  try {
    return localStorage.getItem(cacheKey(messageId, target));
  } catch {
    return null;
  }
}

// Two requests at a time across the whole panel.
let active = 0;
const waiting = [];
async function slot(fn) {
  if (active >= 2) await new Promise((r) => waiting.push(r));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

const inflight = new Map();
/** Translates one message (cached per message + language). Resolves to the translated text. */
export function translateMessage(messageId, text, target) {
  const key = cacheKey(messageId, target);
  const hit = cachedTranslation(messageId, target);
  if (hit != null) return Promise.resolve(hit);
  if (inflight.has(key)) return inflight.get(key);
  const src = sourceLang(text, target);
  const p = (async () => {
    const parts = [];
    for (const c of chunks(text)) parts.push(await slot(() => translateTextApi(c, `${src}|${target}`)));
    const result = parts.join("\n").trim();
    try {
      localStorage.setItem(key, result);
    } catch {
      /* storage full: keep it for this page only */
    }
    return result;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
