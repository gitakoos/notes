import type { ToolCall } from "./question";

/** A piece of a call: the first one has the id and the name, the arguments come in parts. */
interface CallPiece {
  index?: unknown;
  id?: unknown;
  function?: { name?: unknown; arguments?: unknown } | null;
}

interface Chunk {
  choices?: { delta?: { content?: unknown; tool_calls?: CallPiece[] | null } }[];
  error?: { message?: unknown } | string;
}

/** What a line of the answer's stream adds. The end mark, thoughts and events this app does not know add nothing. */
export function readLine(line: string): { text: string; calls: CallPiece[] } {
  let chunk: Chunk | null = null;
  try {
    chunk = JSON.parse(line) as Chunk | null;
  } catch {
    // ([DONE], or half a line of a stream that was cut)
  }
  if (chunk?.error) throw new Error(`assistant status 200: ${typeof chunk.error === "string" ? chunk.error : String(chunk.error.message ?? "")}`);
  const { content, tool_calls: calls } = chunk?.choices?.[0]?.delta ?? {};
  return { text: typeof content === "string" ? content : "", calls: Array.isArray(calls) ? calls : [] };
}

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** Puts the calls of an answer together from the pieces they come in. */
export class Calls {
  private readonly calls: (ToolCall & { index: unknown })[] = [];

  add({ index, id, function: { name, arguments: words } = {} }: Omit<CallPiece, "function"> & { function?: NonNullable<CallPiece["function"]> }): void {
    // (some servers give every call the same index, but an id of its own)
    const same = [...this.calls].reverse().find((call) => (index === undefined ? !isText(id) || call.id === id : call.index === index) && (!isText(id) || call.id === id));
    const part = isText(words) ? words : typeof words === "object" && words ? JSON.stringify(words) : "";
    if (same) same.function.arguments += part;
    else if (isText(name)) this.calls.push({ index, id: isText(id) ? id : `call_${this.calls.length + 1}`, type: "function", function: { name, arguments: part } });
  }

  get all(): ToolCall[] {
    return this.calls.map(({ index: _, ...call }) => call);
  }
}

/** The answer without the thoughts some models write in front of it. */
export const withoutThoughts = (text: string): string => text.replace(/^\s*<think>[\s\S]*?(?:<\/think>\s*|$)/, "");

function toNoteLine(line: string): string {
  const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
  if (heading) return `${heading[1]} ${heading[2]!.replaceAll("**", "")}`;
  return line
    .replace(/^(\s*)[*+•]\s+/, "$1- ")
    .replace(/^(\s*\d+)\)\s+/, "$1. ")
    .replace(/__(\S(?:.*?\S)?)__/g, "**$1**");
}

/** The answer in the marks a note knows; what stands in a code block is left alone. */
export function toNoteText(answer: string): string {
  let isCode = false;
  return withoutThoughts(answer)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const isFence = line.trimStart().startsWith("```");
      if (isFence) isCode = !isCode;
      return isFence ? line.trim().slice(0, 3) : isCode ? line : toNoteLine(line);
    })
    .join("\n")
    .trim();
}

/**
 * The answer with the line breaks it needs between what stands before and after it in its line. `drop` is how much of what
 * is before goes: the sign of an empty list item or quote, when the answer has lines of its own.
 */
export function fitIn(before: string, after: string, answer: string): { text: string; drop: number } {
  const isOwnLine = answer.includes("\n") || /^(?:[-*>]|\d+\.) |^```/.test(answer);
  const drop = isOwnLine && /^\s*(?:[->]|\d+\.)\s*$/.test(before) ? before.length : 0;
  if (isOwnLine) return { text: `${before.trim() && !drop ? "\n" : ""}${answer}${after.trim() ? "\n" : ""}`, drop };
  return { drop, text: `${/\S$/.test(before) ? " " : ""}${answer}${/^[\p{L}\p{N}]/u.test(after) ? " " : ""}` };
}

export interface Model {
  id: string;
  name: string;
}

/** The models that can answer, from a service's own list. */
export function parseModels(json: string): Model[] {
  const { data } = JSON.parse(json) as { data?: { id?: unknown; name?: unknown; archived?: unknown; capabilities?: { completion_chat?: unknown } }[] | null };
  return (data ?? []).flatMap(({ id, name, archived, capabilities }) =>
    typeof id !== "string" || archived === true || capabilities?.completion_chat === false || /embed/i.test(id) ? [] : [{ id, name: typeof name === "string" && name ? name : id }],
  );
}
