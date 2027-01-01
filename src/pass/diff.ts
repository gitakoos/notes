/** A piece of text that is in both versions, only in the newer one, or only in the older one. */
export interface Piece {
  kind: "same" | "new" | "gone";
  text: string;
}

/** A line of the comparison: a changed one has its words marked. */
export interface LineChange {
  kind: Piece["kind"] | "changed";
  pieces: Piece[];
}

/** Above this many comparisons two parts count as wholly different: it would take too long to look closer. */
const MAX_WORK = 4_000_000;
/** Two lines with less than this in common are not one changed line. */
const LIKENESS = 0.4;
/** More pairs of lines than this are not searched for changed ones. */
const MAX_PAIRS = 400;

/** What of `before` and `after` is the same, gone or new, in order. */
function compare(before: readonly string[], after: readonly string[]): Piece[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const same = (texts: readonly string[]): Piece[] => texts.map((text) => ({ kind: "same", text }));
  const old = before.slice(start, before.length - end);
  const now = after.slice(start, after.length - end);
  return [...same(before.slice(0, start)), ...between(old, now), ...same(before.slice(before.length - end))];
}

function between(old: readonly string[], now: readonly string[]): Piece[] {
  const width = now.length + 1;
  const isTooMuch = old.length * now.length > MAX_WORK;
  /** How much of what follows two places can be kept. */
  const kept = new Uint16Array(isTooMuch ? 0 : (old.length + 1) * width);
  if (!isTooMuch) for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) kept[i * width + j] = old[i] === now[j] ? kept[(i + 1) * width + j + 1]! + 1 : Math.max(kept[(i + 1) * width + j]!, kept[i * width + j + 1]!);
  const out: Piece[] = [];
  let [i, j] = [0, 0];
  while (i < old.length || j < now.length) {
    if (!isTooMuch && i < old.length && j < now.length && old[i] === now[j]) {
      out.push({ kind: "same", text: old[i++]! });
      j++;
    } else if (i < old.length && (isTooMuch || j === now.length || kept[(i + 1) * width + j]! >= kept[i * width + j + 1]!)) out.push({ kind: "gone", text: old[i++]! });
    else out.push({ kind: "new", text: now[j++]! });
  }
  return out;
}

/** Neighbours of one kind in one piece. */
function joined(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const piece of pieces) {
    const last = out.at(-1);
    if (last?.kind === piece.kind) last.text += piece.text;
    else out.push({ ...piece });
  }
  return out;
}

/** One line that was changed, or null when the two are different lines. */
function changedLine(before: string, after: string): LineChange | null {
  const words = (line: string): string[] => line.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];
  const pieces = joined(compare(words(before), words(after)));
  const kept = pieces.reduce((sum, { kind, text }) => (kind === "same" ? sum + text.trim().length : sum), 0);
  return kept >= LIKENESS * Math.max(before.trim().length, after.trim().length) && kept > 0 ? { kind: "changed", pieces } : null;
}

const whole = (kind: "new" | "gone", text: string): LineChange => ({ kind, pieces: [{ kind, text }] });

/** What is different in a text from the one before it, line by line. */
export function diffLines(before: string, after: string): LineChange[] {
  const lines = (text: string): string[] => (text.trimEnd() ? text.trimEnd().split("\n") : []);
  const out: LineChange[] = [];
  let gone: string[] = [];
  let fresh: string[] = [];
  const flush = (): void => {
    const isClose = gone.length * fresh.length <= MAX_PAIRS;
    let next = 0;
    for (const line of gone) {
      const changed = isClose ? fresh.slice(next).map((other) => changedLine(line, other)) : [];
      const at = changed.findIndex((other) => other !== null);
      if (at < 0) out.push(whole("gone", line));
      else {
        out.push(...fresh.slice(next, next + at).map((other) => whole("new", other)), changed[at]!);
        next += at + 1;
      }
    }
    out.push(...fresh.slice(next).map((line) => whole("new", line)));
    gone = [];
    fresh = [];
  };
  for (const piece of compare(lines(before), lines(after))) {
    if (piece.kind === "gone") gone.push(piece.text);
    else if (piece.kind === "new") fresh.push(piece.text);
    else {
      flush();
      out.push({ kind: "same", pieces: [piece] });
    }
  }
  flush();
  return out;
}

/** How many lines came and went; a changed line counts as both. */
export function countChanges(lines: readonly LineChange[]): { added: number; gone: number } {
  const of = (kind: LineChange["kind"]): number => lines.filter((line) => line.kind === kind).length;
  return { added: of("new") + of("changed"), gone: of("gone") + of("changed") };
}

/** Lines this near to a change are shown with it. */
const AROUND = 1;

/** Only the changed lines of a comparison and the ones beside them; what is left out between them is one line of "…". */
export function aroundChanges(lines: readonly LineChange[]): LineChange[] {
  const isNear = lines.map((_, at) => lines.slice(Math.max(0, at - AROUND), at + AROUND + 1).some(({ kind }) => kind !== "same"));
  return lines.flatMap((line, at) => (isNear[at] ? [line] : isNear[at - 1] && isNear.slice(at).some(Boolean) ? [{ kind: "same" as const, pieces: [{ kind: "same" as const, text: "…" }] }] : []));
}
