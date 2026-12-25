import type { History, NoteVersion, PastVersion } from "./model";

/** Versions saved closer together than this are one round of writing: only its last one is listed. */
const ROUND_SECONDS = 5 * 60;

const isSame = (a: NoteVersion, b: NoteVersion): boolean => a.title === b.title && a.text.trimEnd() === b.text.trimEnd();

/** The versions worth choosing from, the newest first: those that differ from the note as it is and from the one after them. */
export function pastVersions({ versions }: History, now: NoteVersion): PastVersion[] {
  const out: PastVersion[] = [];
  let after: NoteVersion = now;
  for (const version of [...versions].sort((a, b) => b.revision - a.revision)) {
    if (isSame(version, after)) continue;
    after = version;
    const last = out.at(-1);
    if (!last || last.time - version.time >= ROUND_SECONDS || version.revision === 1) out.push(version);
  }
  return out;
}
