import { notify } from "./app-store";
import { readClipboard } from "./pass/api";
import { TEXT } from "./text";

/** Gives the text of the clipboard to what takes it, and says when it cannot be read. */
export const pasteWith = (take: (text: string) => void): void =>
  void readClipboard().then(
    (text) => text && take(text),
    () => notify("error", TEXT.clipboardFailed),
  );
