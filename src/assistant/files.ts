import { decodeText, shownAs } from "../pass/files";
import { TEXT } from "../text";
import type { AskedFile } from "./question";

/** Lumo takes at most this many pictures with a request. */
export const MAX_FILES = 10;
/** Longer texts would not fit in a model's memory. */
const MAX_TEXT_CHARS = 200_000;
/** Pictures are made this small; more detail only costs more. */
const MAX_PICTURE_PX = 2048;
const JPEG_QUALITY = 0.9;

/** A pasted text longer than this goes as a file, so that the question stays short. */
const LONG_PASTE = { chars: 1_000, lines: 12 };

export const isLongPaste = (text: string): boolean => text.length > LONG_PASTE.chars || text.trim().split("\n").length > LONG_PASTE.lines;

/** How a file can go with a question; null when it cannot. */
export function askedAs(name: string): "text" | "image" | null {
  const shown = shownAs(name);
  if (shown?.kind === "text" || shown?.mime === "image/svg+xml") return "text";
  return shown?.kind === "image" ? "image" : null;
}

/** The picture drawn again as a JPEG, which leaves out where and with what it was taken. */
async function pictureUrl(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<string> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  const scale = Math.min(1, MAX_PICTURE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

/** A file made ready for a question. */
export async function toAsked(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<AskedFile> {
  const kind = askedAs(name);
  if (kind === "text") return { name, text: decodeText(bytes).slice(0, MAX_TEXT_CHARS) };
  if (kind !== "image") throw new Error(TEXT.askFileKind);
  try {
    return { name, image: await pictureUrl(bytes, shownAs(name)!.mime) };
  } catch {
    throw new Error(TEXT.notShown);
  }
}
