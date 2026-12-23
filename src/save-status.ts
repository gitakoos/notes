import { countUnsaved, localPlaces, movingNotes, unsavedNotes, type AppState } from "./state";

export type SaveStatus = "saved" | "waiting" | "saving" | "failed";

const OF_LOCAL = { dirty: "waiting", pending: "saving", failed: "failed" } as const;

/** Where saving stands, the worst first, and how many notes, folders and vaults are not in Proton as they are here. */
export function saveStatus(state: AppState): { status: SaveStatus; waiting: number } {
  const { vaults, folders } = localPlaces(state);
  const marks = new Set([...unsavedNotes(state), ...vaults, ...folders].map((thing) => thing.local));
  const worst = (["failed", "pending", "dirty"] as const).find((mark) => marks.has(mark));
  return { status: worst ? OF_LOCAL[worst] : movingNotes(state).length || state.changing.size ? "saving" : "saved", waiting: countUnsaved(state) };
}
