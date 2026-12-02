import { useEffect, useRef, useState } from "react";
import { fetchChatworkFileUrl } from "../../services/chatworkApi";

// "IMG_4460.JPG (371.83 KB)" → { name: "IMG_4460.JPG", size: "371.83 KB" }
function splitName(label) {
  const m = /^(.*?)\s*\(([\d.,]+\s*[KMG]?B)\)\s*$/i.exec(label);
  return m ? { name: m[1], size: m[2] } : { name: label, size: "" };
}

function attachmentKind(name) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (["mp4", "m4v", "mov", "webm"].includes(ext)) return "video";
  return "";
}

/** Loads once the element scrolls near the viewport, so opening a long chat does not download every picture. */
function useNearViewport(ref) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: "300px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, near]);
  return near;
}

function ImageThumb({ roomId, fileId, name, onPreview, onFallback }) {
  const ref = useRef(null);
  const near = useNearViewport(ref);
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!near) return undefined;
    let alive = true;
    fetchChatworkFileUrl(roomId, fileId).then(
      (u) => alive && setUrl(u),
      () => alive && setFailed(true)
    );
    return () => {
      alive = false;
    };
  }, [near, roomId, fileId]);

  if (failed) return onFallback();
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => url && onPreview(url)}
      className="block overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)]"
      aria-label={name}
      title={name}
    >
      {url ? (
        <img src={url} alt={name} className="block max-h-[220px] max-w-[260px] object-contain" draggable="false" />
      ) : (
        <span className="flex h-[150px] w-[220px] items-center justify-center">
          <span className="material-symbols-outlined animate-pulse text-[var(--text-muted)]" style={{ fontSize: 28 }}>image</span>
        </span>
      )}
    </button>
  );
}

/** A Chatwork [download] block: picture thumbnail for images, plus name, Preview (images/PDF) and Download. */
export default function ChatworkAttachment({ roomId, fileId, label, isJa, onDownload, onPreview }) {
  const { name, size } = splitName(label);
  const kind = attachmentKind(name);
  const [busy, setBusy] = useState(false);

  async function preview(knownUrl) {
    if (busy) return;
    setBusy(true);
    try {
      const url = knownUrl || (await fetchChatworkFileUrl(roomId, fileId));
      onPreview?.({ url, name, kind });
    } catch {
      onDownload?.(fileId); // too large / not previewable: fall back to opening it in Chatwork's download
    } finally {
      setBusy(false);
    }
  }

  const row = (
    <span className="flex max-w-full items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[12.5px]">
      <span className="material-symbols-outlined shrink-0 text-[var(--freya-blue)]" style={{ fontSize: 18 }}>
        {kind === "image" ? "image" : kind === "pdf" ? "picture_as_pdf" : kind === "video" ? "movie" : "description"}
      </span>
      <span className="min-w-0 truncate font-semibold text-[var(--cw-text)]" title={name}>{name}</span>
      {size && <span className="shrink-0 text-[var(--text-muted)]">{size}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1 pl-1">
        {kind && (
          <button
            type="button"
            onClick={() => preview()}
            disabled={busy}
            className="rounded-[6px] border border-[var(--freya-blue)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--freya-blue)] hover:bg-[var(--freya-blue-subtle)] disabled:opacity-60"
          >
            {busy ? (isJa ? "読み込み中…" : "Loading…") : kind === "video" ? (isJa ? "再生" : "Play") : isJa ? "プレビュー" : "Preview"}
          </button>
        )}
        <button
          type="button"
          onClick={() => onDownload?.(fileId)}
          aria-label={isJa ? "ダウンロード" : "Download"}
          title={isJa ? "ダウンロード" : "Download"}
          className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
        >
          <span className="material-symbols-outlined" style={{ fontSize: 17 }}>download</span>
        </button>
      </span>
    </span>
  );

  return (
    <span className="my-1 flex max-w-full flex-col items-start gap-1.5">
      {kind === "image" && roomId && (
        <ImageThumb roomId={roomId} fileId={fileId} name={name} onPreview={(u) => preview(u)} onFallback={() => null} />
      )}
      {row}
    </span>
  );
}
