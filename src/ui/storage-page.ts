import { message, notify } from "../app-store";
import { formatSize } from "../format";
import { storageHost, type Storage, type StoragePlace } from "../pass/api";
import { TEXT } from "../text";
import { button, el } from "./dom";
import { group } from "./setting-rows";

const PLACES: Record<StoragePlace["what"], readonly [name: string, words: string]> = {
  notes: [TEXT.placeNotes, TEXT.placeNotesText],
  session: [TEXT.placeSession, TEXT.placeSessionText],
  lumoKey: [TEXT.lumoKey, TEXT.placeSealedText],
  log: [TEXT.log, TEXT.placeSealedText],
  window: [TEXT.placeWindow, TEXT.placeWindowText],
};

const placeRow = ({ what, name, bytes }: StoragePlace): HTMLElement => {
  const [title, words] = PLACES[what];
  return el("div", "setting storage-place", [
    el("div", "storage-words", [el("span", "", [title]), el("span", "setting-status", [words]), el("code", "storage-path", [name])]),
    el("span", "setting-value", [formatSize(bytes)]),
  ]);
};

/** Where the app keeps what on this device, and how much it is. */
export function storageRows(): HTMLElement[] {
  const node = el("div");
  const failed = (error: unknown): void => notify("error", message(error));
  const draw = ({ folder, places }: Storage): void => {
    const canShow = places.some(({ what }) => what === "window"); // (only on Windows, where the user can get into the folder)
    const show = canShow && button("pill", TEXT.openDataFolder, () => void storageHost.open().catch(failed));
    node.replaceChildren(group(null, [el("p", "setting-words", [TEXT.storageHint]), el("div", "setting", [el("code", "storage-path", [folder]), show])]), group(null, places.map(placeRow)));
  };
  void storageHost.read().then(draw, failed);
  return [node];
}
