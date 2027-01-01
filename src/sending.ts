import { OfflineError, readItem } from "./pass/api";
import { TEXT } from "./text";

/** So many files, and about so many bytes, go to Proton with one call: each call costs a few requests of its own. */
export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 20_000_000;

/** Sends a file of a note. When that breaks off while Proton can still be reached, it is the file's own failure: the rest can go on. */
export async function sendFile(shareId: string, itemId: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof OfflineError)) throw error;
    const isReachable = await readItem(shareId, itemId).then(
      () => true,
      (reason) => !(reason instanceof OfflineError),
    );
    throw isReachable ? new Error(TEXT.uploadBroke) : error;
  }
}
