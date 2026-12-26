import { ICONS } from "../icons";
import { previewOf, type PreviewLine } from "../pass/markdown";
import type { Note } from "../pass/model";
import { fieldsOf } from "../pass/waiting";
import { settings } from "../settings";
import { el, icon } from "./dom";

/** The start of a note; of an item without a text its first plain field. A hidden value is never in it. */
function linesOf(note: Note, max: number): PreviewLine[] {
  if (!settings().notePreviews) return [];
  const lines = previewOf(note.text, max);
  if (lines.length || !note.kind) return lines;
  const first = fieldsOf(note).find(({ kind, value }) => kind === "text" && value.trim());
  return first ? [{ words: [{ text: first.value, isMarked: false }] }] : [];
}

const LIST_LINES = 6;
const CARD_LINES = 3;

/** The start of a note as one run of words. */
export const previewWords = (note: Note): string =>
  linesOf(note, LIST_LINES)
    .map(({ words }) => words.map(({ text }) => text).join(""))
    .join(" ")
    .trim()
    .replace(/\s+/g, " ");

/** The first lines of a note with their boxes and highlights. */
export const previewLines = (note: Note): HTMLElement[] =>
  linesOf(note, CARD_LINES).map(({ words, box }) => el("p", "", [box ? icon(box === "done" ? ICONS.select : ICONS.circle) : null, ...words.map(({ text, isMarked }) => (isMarked ? el("mark", "", [text]) : text))]));
