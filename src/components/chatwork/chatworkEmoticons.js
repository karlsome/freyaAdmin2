/** Chatwork's built-in emoticons → emoji, so "(bow)" or ":)" reads as it does in Chatwork. */
const PAREN = {
  sweat: "😅", blush: "😊", inlove: "😍", talk: "🗣️", yawn: "🥱", puke: "🤮", emo: "🥲", nod: "😌", shake: "🙅",
  "^^;": "😅", whew: "😮‍💨", clap: "👏", bow: "🙇", roger: "🫡", flex: "💪", dance: "💃", ":/": "😕", gogo: "🙌",
  think: "🤔", please: "🙏", quick: "🏃", anger: "😠", devil: "😈", lightbulb: "💡", "*": "⭐", h: "❤️", F: "🌸",
  cracker: "🎉", eat: "🍽️", "^": "🎂", coffee: "☕", beer: "🍺", handshake: "🤝", y: "👍",
};
// Face emoticons only when they stand alone (start/end or next to a space), so "http://" or "A:D" stay as typed.
const FACES = {
  ":)": "🙂", ":(": "🙁", ":D": "😄", "8-)": "😎", ":o": "😮", ";)": "😉", ";(": "😢", ":|": "😐", ":*": "😘",
  ":p": "😛", ":^)": "🤔", "|-)": "😪", "]:)": "😈", "8-|": "🤓", ":#": "🤐",
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const PAREN_RE = new RegExp(`\\((${Object.keys(PAREN).map(esc).join("|")})\\)`, "g");
const FACE_RE = new RegExp(`(^|\\s)(${Object.keys(FACES).sort((a, b) => b.length - a.length).map(esc).join("|")})(?=$|\\s)`, "g");

export function replaceEmoticons(text) {
  return String(text).replace(PAREN_RE, (_, k) => PAREN[k]).replace(FACE_RE, (_, pre, k) => pre + FACES[k]);
}

/** Picker order (same order as Chatwork's own emoticon list). */
export const EMOTICON_LIST = [
  ":)", ":(", ":D", "8-)", ":o", ";)", ";(", "(sweat)", ":|", ":*", ":p", "(blush)", ":^)", "|-)", "(inlove)", "]:)",
  "(talk)", "(yawn)", "(puke)", "(emo)", "8-|", ":#", "(nod)", "(shake)", "(^^;)", "(whew)", "(clap)", "(bow)", "(roger)",
  "(flex)", "(dance)", "(:/)", "(gogo)", "(think)", "(please)", "(quick)", "(anger)", "(devil)", "(lightbulb)", "(*)", "(h)",
  "(F)", "(cracker)", "(eat)", "(^)", "(coffee)", "(beer)", "(handshake)", "(y)",
].map((code) => ({ code, emoji: code.startsWith("(") && code.endsWith(")") && PAREN[code.slice(1, -1)] ? PAREN[code.slice(1, -1)] : FACES[code] }));

/** One-click replies under a message (sent as a Chatwork reply, since the API has no reactions). */
export const QUICK_REPLIES = [
  { code: "(y)", emoji: "👍" },
  { code: "(bow)", emoji: "🙇" },
  { code: "(clap)", emoji: "👏" },
  { code: "(please)", emoji: "🙏" },
  { code: "了解です", ja: "了解です", en: "Got it" },
  { code: "確認します", ja: "確認します", en: "Will check" },
];
