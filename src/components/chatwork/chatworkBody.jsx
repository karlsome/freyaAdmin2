/** Renders a parsed Chatwork message body as React. Text is never injected as HTML. */
import { parseChatworkBody } from "./chatworkParse";
import { replaceEmoticons } from "./chatworkEmoticons";

function Linkified({ text }) {
  const out = [];
  let last = 0;
  const re = /https?:\/\/[^\s<>"'\]]+/g;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(replaceEmoticons(text.slice(last, m.index)));
    out.push(
      <a key={m.index} href={m[0]} target="_blank" rel="noopener noreferrer" className="break-all text-[var(--freya-blue)] underline underline-offset-2">
        {m[0]}
      </a>
    );
    last = re.lastIndex;
  }
  if (last < text.length) out.push(replaceEmoticons(text.slice(last)));
  return out;
}

function nameFollows(next, name) {
  if (!name || typeof next !== "string") return false;
  const squash = (x) => x.replace(/\s+/g, "");
  return squash(next).startsWith(squash(name));
}

const pill = "mx-0.5 inline-flex items-center gap-1 rounded-[4px] px-1.5 py-px align-baseline text-[11.5px] font-semibold";

export function ChatworkBody({ body, isJa, nameOf, timeOf, onOpenFile }) {
  const render = (node, keyBase = "n") => {
    const kids = node.children;
    return kids.map((c, i) => {
      const key = `${keyBase}-${i}`;
      if (typeof c === "string") {
        const prev = kids[i - 1];
        const s = prev && typeof prev === "object" && ["info", "qt", "hr", "code", "download"].includes(prev.type) ? c.replace(/^\n/, "") : c;
        return <Linkified key={key} text={s} />;
      }
      switch (c.type) {
        case "to": {
          // Chatwork users usually type the name right after the tag; don't repeat it.
          const name = nameOf(c.aid);
          const typed = name && nameFollows(kids[i + 1], name);
          return (
            <span key={key} className={`${pill} bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]`}>
              {typed ? "To" : `To ${name || c.aid}`}
            </span>
          );
        }
        case "toall":
          return (
            <span key={key} className={`${pill} bg-[var(--status-warning-bg)] text-[var(--status-warning)]`}>
              {isJa ? "全員" : "To all"}
            </span>
          );
        case "reply":
          return (
            <span key={key} className={`${pill} bg-[var(--surface-hover)] text-[var(--text-secondary)]`}>
              <span className="material-symbols-outlined" style={{ fontSize: 13 }}>reply</span>
              {nameFollows(kids[i + 1], nameOf(c.aid)) ? (isJa ? "返信" : "Re") : isJa ? `${nameOf(c.aid) || c.aid} へ返信` : `Re: ${nameOf(c.aid) || c.aid}`}
            </span>
          );
        case "dtext": {
          // Chatwork system phrases, e.g. the title of a file post.
          const DTEXT = { file_uploaded: ["ファイルをアップロードしました", "Uploaded a file"], chatroom_chat_edited: ["チャット情報を変更しました", "Changed the chat info"], task_added: ["タスクを追加しました", "Added a task"], task_done: ["タスクを完了しました", "Completed a task"] };
          const t = DTEXT[c.key];
          return t ? <span key={key}>{isJa ? t[0] : t[1]}</span> : null;
        }
        case "person":
          return <span key={key} className="font-semibold">{nameOf(c.aid) || c.aid}</span>;
        case "hr":
          return <span key={key} className="my-1.5 block h-px bg-[var(--border)]" />;
        case "code":
          return (
            <code key={key} className="my-1 block overflow-x-auto whitespace-pre rounded-[6px] bg-[var(--surface-hover)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--text-primary)]">
              {c.text}
            </code>
          );
        case "url":
          return <Linkified key={key} text={c.children.filter((x) => typeof x === "string").join("")} />;
        case "title":
          return (
            <span key={key} className="mb-1 flex items-center gap-1 font-semibold text-[var(--text-primary)]">
              <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 15 }}>info</span>
              {render(c, key)}
            </span>
          );
        case "info":
          return (
            <span key={key} className="my-1 block rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
              {render(c, key)}
            </span>
          );
        case "qt": {
          const when = c.time && timeOf ? timeOf(c.time) : "";
          return (
            <span key={key} className="my-1 block border-l-[3px] border-[var(--border-strong)] pl-2.5 text-[var(--text-secondary)]">
              {c.aid && (
                <span className="mb-0.5 block text-[11.5px] font-semibold text-[var(--text-muted)]">
                  {nameOf(c.aid) || c.aid}
                  {when ? ` · ${when}` : ""}
                </span>
              )}
              {render(c, key)}
            </span>
          );
        }
        case "download": {
          const name = c.children.filter((x) => typeof x === "string").join("").trim() || (isJa ? "ファイル" : "File");
          return (
            <button
              key={key}
              type="button"
              onClick={() => onOpenFile?.(c.fileId)}
              className="my-1 flex max-w-full items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[12.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--freya-blue)]"
            >
              <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 18 }}>description</span>
              <span className="min-w-0 truncate">{name}</span>
              <span className="material-symbols-outlined ml-auto text-[var(--text-muted)]" style={{ fontSize: 16 }}>download</span>
            </button>
          );
        }
        default:
          return null;
      }
    });
  };
  return <>{render(parseChatworkBody(body))}</>;
}
