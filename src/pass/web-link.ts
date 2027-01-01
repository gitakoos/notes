import { typedAddress } from "./address";
import { parseLines, parseMarks, type Edit, type Mark } from "./markdown";

/** A selected part of one line: its words without the spaces and the sign of the line around them, and the marks beside them. */
interface Picked {
  from: number;
  to: number;
  words: string;
  marks: Mark[];
}

/** What is selected as far as it can be in a link; null over more lines, and in code. */
function pick(text: string, start: number, end: number): Picked | null {
  const line = parseLines(text).find(({ to }) => start <= to)!;
  if (end > line.to || line.kind === "code" || line.kind === "fence") return null;
  const [first, last] = [Math.max(start, line.contentFrom), Math.max(end, line.contentFrom)];
  const picked = text.slice(first, last);
  const from = first + (picked.trim() ? picked.length - picked.trimStart().length : 0);
  const marks = parseMarks(text, line.contentFrom, line.to);
  return marks.some((mark) => mark.kind === "code" && mark.from < last && first < mark.to) ? null : { from, to: picked.trim() ? first + picked.trimEnd().length : last, words: picked.trim(), marks };
}

/** Whether words can become a link: without a bracket or a line of a table in them, and without a link. */
const canBeLinked = ({ from, to, words, marks }: Picked): boolean =>
  !/[[\]|]/.test(words) && !marks.some((mark) => ["web", "link", "image"].includes(mark.kind) && mark.from < to && from < mark.to);

/** Puts something in the place of a part of a text, with the cursor `cursor` characters after its start. */
const put = (text: string, from: number, to: number, insert: string, cursor: number): Edit => ({ text: text.slice(0, from) + insert + text.slice(to), start: from + cursor, end: from + cursor });

/** An address as it can stand in the round brackets of a link. */
const forLink = (address: string): string => address.replaceAll("(", "%28").replaceAll(")", "%29");

/** Makes a link to a web page of the selected words, with the cursor where its address goes, or starts an empty one. An address gets words; a link that is there is taken off and leaves its words. */
export function toggleWebLink(text: string, start: number, end: number): Edit {
  const picked = pick(text, start, end);
  if (!picked) return { text, start, end };
  const { from, to, words, marks } = picked;
  const link = marks.find((mark) => mark.kind === "web" && mark.from <= from && to <= mark.to);
  if (link && link.innerFrom > link.from) {
    const left = text.slice(link.innerFrom, link.innerTo);
    return put(text, link.from, link.to, left, left.length);
  }
  if (link) return put(text, link.from, link.to, `[](${forLink(text.slice(link.from, link.to))})`, 1);
  if (!words) return put(text, from, to, "[]()", 1);
  return canBeLinked(picked) ? put(text, from, to, `[${words}]()`, words.length + 3) : { text, start, end };
}

/** Makes a link of the selected words when an address is pasted over them; null when it is something else that is pasted or selected. */
export function pasteLink(text: string, start: number, end: number, pasted: string): Edit | null {
  const address = pasted.trim();
  if (start === end || !address || typedAddress(address, 0, address.length) !== address) return null;
  const picked = pick(text, start, end);
  if (!picked?.words || !canBeLinked(picked)) return null;
  const link = `[${picked.words}](${forLink(address)})`;
  return put(text, picked.from, picked.to, link, link.length);
}

/** Where the cursor goes on in a link that is written: from the end of its words to its address, and from there behind it. */
export function nextInLink(text: string, at: number): number | null {
  const before = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  const after = text.slice(at).split("\n", 1)[0]!;
  const address = /\[[^[\]]*$/.test(before) ? /^\]\([^()\s]*\)/.exec(after) : null;
  const next = address ? at + address[0].length - 1 : /\[[^[\]]*\]\([^()\s]*$/.test(before) && after.startsWith(")") ? at + 1 : null;
  return next === null || !pick(text, at, at) ? null : next;
}
