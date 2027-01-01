/** What was done to something in Proton. */
export type Deed = "made" | "changed" | "moved" | "renamed" | "trashed" | "deleted" | "file" | "fileDropped" | "field" | "fieldDropped";
export type Thing = "note" | "folder" | "vault";

/** One change that reached Proton. */
export interface Upload {
  at: number;
  deed: Deed;
  thing: Thing;
  /** The app's id of a note, or the id of a folder or vault. */
  id: string;
  name: string;
  place: string;
}

const KEPT = 200;
/** A note saves itself again and again while it is written: within this time that is one line of the list. */
const ONE_WRITING_MS = 10 * 60_000;

/** The list with one more change, the newest first; the oldest ones drop off. */
export function withUpload(uploads: readonly Upload[], next: Upload): Upload[] {
  const isWriting = (upload: Upload): boolean => upload.id === next.id && (upload.deed === "changed" || upload.deed === "made") && next.at - upload.at < ONE_WRITING_MS;
  const before = next.deed === "changed" ? uploads.find((upload) => upload.id === next.id) : undefined;
  if (!before || !isWriting(before)) return [next, ...uploads].slice(0, KEPT);
  return [{ ...next, deed: before.deed }, ...uploads.filter((upload) => upload !== before)];
}
