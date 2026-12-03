/**
 * Parses a Chatwork message body (with its [To:..] [rp ..] [qt] [info] [code] [download:..] … tags) into a small tree.
 * Unknown tags stay as plain text.
 */

const TAG_RE =
  /\[(\/?)(qt|info|title|url)\]|\[code\]|\[download:(\d+)\]|\[\/download\]|\[qtmeta aid=(\d+)(?: time=(\d+))?\]|\[To:(\d+)\]|\[rp aid=(\d+) to=(\d+)-(\d+)\]|\[toall\]|\[hr\]|\[(picon|pname|piconname):(\d+)\]|\[preview id=\d+ ht=\d+\]|\[deleted\]|\[dtext:(\w+)\]/g;

/** Parses into a small tree: { type, children, ... } and plain strings. */
export function parseChatworkBody(body) {
  const root = { type: "root", children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const text = (s) => s && top().children.push(s);
  const src = String(body || "");
  let last = 0;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(src))) {
    text(src.slice(last, m.index));
    last = TAG_RE.lastIndex;
    const tag = m[0];
    if (tag === "[code]") {
      // code is taken raw up to [/code]
      const end = src.indexOf("[/code]", last);
      const raw = end === -1 ? src.slice(last) : src.slice(last, end);
      top().children.push({ type: "code", text: raw.replace(/^\n/, "") });
      last = end === -1 ? src.length : end + "[/code]".length;
      TAG_RE.lastIndex = last;
    } else if (m[2]) {
      const name = m[2];
      if (!m[1]) {
        const node = { type: name, children: [] };
        top().children.push(node);
        stack.push(node);
      } else if (stack.length > 1 && top().type === name) {
        stack.pop();
      } else {
        text(tag);
      }
    } else if (m[3]) {
      const node = { type: "download", fileId: m[3], children: [] };
      top().children.push(node);
      stack.push(node);
    } else if (tag === "[/download]") {
      if (stack.length > 1 && top().type === "download") stack.pop();
    } else if (m[4]) {
      const qt = top();
      if (qt.type === "qt") {
        qt.aid = m[4];
        qt.time = m[5] ? Number(m[5]) : null;
      }
    } else if (m[6]) {
      top().children.push({ type: "to", aid: m[6] });
    } else if (m[7]) {
      top().children.push({ type: "reply", aid: m[7], roomId: m[8], messageId: m[9] });
    } else if (tag === "[toall]") {
      top().children.push({ type: "toall" });
    } else if (tag === "[hr]") {
      top().children.push({ type: "hr" });
    } else if (m[12]) {
      top().children.push({ type: "dtext", key: m[12] });
    } else if (m[10]) {
      top().children.push({ type: "person", aid: m[11], withIcon: m[10] !== "pname" });
    }
    // [preview …] and [deleted] are dropped
  }
  text(src.slice(last));
  return root;
}

/** An [info] block that Chatwork adds around an upload: [info][title][dtext:file_uploaded][/title][download…][/info]. */
export function isFileUploadInfo(node) {
  return (
    node?.type === "info" &&
    node.children.some((c) => c?.type === "title" && c.children.some((t) => t?.type === "dtext" && t.key === "file_uploaded"))
  );
}

/** True when a message is only uploaded file(s), no text: shown as bare file cards, without a bubble. */
export function isFileOnlyBody(body) {
  const kids = parseChatworkBody(body).children.filter((c) => !(typeof c === "string" && !c.trim()));
  return kids.length > 0 && kids.every(isFileUploadInfo);
}
