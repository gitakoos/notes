import type { Note } from "./pass/model";
import type { AppState } from "./state";

/** The tabs after a note was opened: in the place of the one that was open, or in a tab of its own beside it. */
export function withNote(tabs: readonly string[], open: string | null, id: string, isOwn: boolean): readonly string[] {
  if (tabs.includes(id)) return tabs;
  const at = open === null ? -1 : tabs.indexOf(open);
  if (at < 0) return [...tabs, id];
  return isOwn ? [...tabs.slice(0, at + 1), id, ...tabs.slice(at + 1)] : tabs.map((tab, i) => (i === at ? id : tab));
}

/** The tab that opens when this one is closed: the next, after the last one the one before; the last one for the empty tab. */
export function besideTab(tabs: readonly string[], id: string | null): string | null {
  const at = id === null ? tabs.length : tabs.indexOf(id);
  return tabs[at + 1] ?? tabs[at - 1] ?? null;
}

/** The tab some steps away, round from the last one to the first. */
export function tabAfter(tabs: readonly string[], id: string | null, by: 1 | -1): string | null {
  const at = id === null ? (by > 0 ? -1 : 0) : tabs.indexOf(id);
  return tabs.at((at + by) % tabs.length) ?? null;
}

/** The notes in the tabs, without the ones that are gone. */
export function tabNotes({ tabs, contents }: Pick<AppState, "tabs" | "contents">): Note[] {
  if (!tabs.length) return [];
  const wanted = new Map<string, Note>();
  for (const { notes } of Object.values(contents)) for (const note of notes) if (tabs.includes(note.id)) wanted.set(note.id, note);
  return tabs.flatMap((id) => wanted.get(id) ?? []);
}
