import type { LineChange, Piece } from "../pass/diff";
import { el } from "./dom";

export const pieceNode = ({ kind, text }: Piece): Node => (kind === "same" ? document.createTextNode(text) : el(kind === "new" ? "ins" : "del", "", [text]));

/** A text with what came and what went, line by line. */
export const comparison = (lines: readonly LineChange[]): HTMLElement =>
  el("div", "version-lines", lines.map(({ kind, pieces }) => (kind === "gone" || kind === "new" ? el(kind === "new" ? "ins" : "del", "version-line", [pieces[0]!.text || " "]) : el("p", "version-line", pieces.map(pieceNode)))));
