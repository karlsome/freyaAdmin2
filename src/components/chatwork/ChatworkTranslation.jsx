import { useEffect, useMemo, useRef, useState } from "react";
import { cachedTranslation, sourceLang, translatableText, translateMessage, TRANSLATE_LANGS } from "./chatworkTranslate";

/** Translation under one message. Asks only once the message is actually on screen (cached afterwards). */
export default function ChatworkTranslation({ messageId, body, target, isJa }) {
  const ref = useRef(null);
  const text = useMemo(() => translatableText(body), [body]);
  const needed = Boolean(text && sourceLang(text, target));
  const [seen, setSeen] = useState(false);
  const key = `${target}|${messageId}`;
  const [results, setResults] = useState({}); // key → { text } | { error }
  const cached = needed ? cachedTranslation(messageId, target) : null;
  const result = cached != null ? { text: cached } : results[key];
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || seen || !needed) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    }, { threshold: 0.01 });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, needed]);

  const want = seen && needed && cached == null && !results[key];
  useEffect(() => {
    if (!want) return undefined;
    let alive = true;
    translateMessage(messageId, text, target).then(
      (t) => alive && setResults((r) => ({ ...r, [key]: { text: t } })),
      (e) => alive && setResults((r) => ({ ...r, [key]: { error: e.message || "failed" } }))
    );
    return () => {
      alive = false;
    };
  }, [want, messageId, text, target, key, retry]);
  const state = result || (want ? { loading: true } : null);

  if (!needed) return null;
  const label = TRANSLATE_LANGS.find((l) => l.code === target)?.label || target;
  return (
    <div ref={ref} className="cw-translation mt-1.5 min-h-[4px] max-w-full">
      {state?.text != null && (
        <div className="rounded-[8px] border-l-[3px] border-[var(--freya-blue)] bg-[var(--freya-blue-subtle)] px-2.5 py-1.5">
          <div className="mb-0.5 flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--freya-blue)]">
            <span className="material-symbols-outlined" style={{ fontSize: 13 }}>translate</span>
            {label}
          </div>
          <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.55] text-[var(--cw-text)]">{state.text}</div>
        </div>
      )}
      {state?.loading && (
        <div className="flex items-center gap-1 text-[11.5px] text-[var(--text-muted)]">
          <span className="material-symbols-outlined animate-spin" style={{ fontSize: 13 }}>progress_activity</span>
          {isJa ? "翻訳中…" : "Translating…"}
        </div>
      )}
      {state?.error && (
        <button type="button" onClick={() => {
            setResults((r) => {
              const next = { ...r };
              delete next[key];
              return next;
            });
            setRetry((n) => n + 1);
          }} className="text-[11.5px] font-semibold text-[var(--status-defect)] hover:underline">
          {isJa ? "翻訳できませんでした — もう一度" : "Couldn't translate — try again"}
        </button>
      )}
    </div>
  );
}
