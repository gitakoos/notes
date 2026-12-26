import { TEXT } from "./text";
import { countUnsaved, localPlaces, movingNotes, unsavedNotes, waitingNotes, type AppState } from "./state";

export type SaveStatus = "saved" | "waiting" | "saving" | "failed";

const OF_LOCAL = { dirty: "waiting", pending: "saving", failed: "failed" } as const;

/** Where saving stands, the worst first, and how many notes, folders and vaults are not in Proton as they are here. */
export function saveStatus(state: AppState): { status: SaveStatus; waiting: number } {
  const { vaults, folders } = localPlaces(state);
  const changes = waitingNotes(state).flatMap(({ waiting = [] }) => waiting.map(({ mark }) => mark ?? "dirty"));
  const marks = new Set([...[...unsavedNotes(state), ...vaults, ...folders].map((thing) => thing.local), ...changes]);
  const worst = (["failed", "pending", "dirty"] as const).find((mark) => marks.has(mark));
  return { status: worst ? OF_LOCAL[worst] : movingNotes(state).length || state.changing.size ? "saving" : "saved", waiting: countUnsaved(state) };
}

/** What the window says while Proton cannot be reached; null with a connection, and before the notes are shown. */
export function offlineWords(state: AppState): string | null {
  if (!state.offline || state.phase !== "ready") return null;
  const waiting = countUnsaved(state);
  return waiting ? `${TEXT.offline}, ${waiting} ${TEXT.waits}` : TEXT.offline;
}
