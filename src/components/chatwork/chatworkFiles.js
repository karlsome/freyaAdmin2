// "IMG_4460.JPG (371.83 KB)" → { name: "IMG_4460.JPG", size: "371.83 KB" }
export function splitName(label) {
  const m = /^(.*?)\s*\(([\d.,]+\s*[KMG]?B)\)\s*$/i.exec(label);
  return m ? { name: m[1], size: m[2] } : { name: label, size: "" };
}

/** "image" | "pdf" | "video" for files the panel can preview, else "". */
export function attachmentKind(name) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (["mp4", "m4v", "mov", "webm"].includes(ext)) return "video";
  return "";
}

/** Previewable files in a message body, in order: [{ fileId, name, kind }]. */
export function previewableFiles(body) {
  const out = [];
  for (const m of String(body || "").matchAll(/\[download:(\d+)\]([\s\S]*?)\[\/download\]/g)) {
    const { name } = splitName(m[2].replace(/\[[^\]]*\]/g, "").trim());
    const kind = attachmentKind(name);
    if (kind) out.push({ fileId: m[1], name, kind });
  }
  return out;
}
