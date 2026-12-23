import { message } from "../app-store";
import { formatSize } from "../format";
import { ICONS } from "../icons";
import { decodeText, shownAs, type Shown } from "../pass/files";
import type { Attachment, Note } from "../pass/model";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { openDialog } from "./dialog";
import { button, el, icon } from "./dom";

/** The host shows files up to this size (`MAX_SHOWN_BYTES` there). */
const MAX_SHOWN_BYTES = 100_000_000;
/** A longer text would only slow the window down. */
const MAX_TEXT_BYTES = 1_000_000;

function picture(url: string): HTMLElement {
  const image = el("img", "viewer-image");
  image.src = url;
  image.alt = "";
  image.addEventListener("click", () => image.classList.toggle("is-full"));
  return image;
}

function player(kind: "audio" | "video", url: string): HTMLElement {
  const media = el(kind, "viewer-media");
  media.src = url;
  media.controls = true;
  return media;
}

function pdfFrame(url: string, name: string): HTMLElement {
  const frame = el("iframe", "viewer-frame");
  frame.src = `${url}#toolbar=0`;
  frame.title = name;
  return frame;
}

const text = (bytes: Uint8Array): HTMLElement[] => [
  el("pre", "viewer-text", [decodeText(bytes.subarray(0, MAX_TEXT_BYTES))]),
  ...(bytes.length > MAX_TEXT_BYTES ? [el("p", "hint", [TEXT.textCut])] : []),
];

/** Shows an attached file over the window. It is only in memory while it is open; saving asks for a place. */
export function openFile(actions: Actions, note: Note, file: Attachment): void {
  const known = shownAs(file.name);
  // (Android's web view cannot draw a PDF)
  const shown = isPhone && known?.kind === "pdf" ? null : known;
  const isTooBig = file.size > MAX_SHOWN_BYTES;
  const content = el("div", "viewer");
  let url = "";
  let isClosed = false;

  const show = ({ kind, mime }: Shown, bytes: Uint8Array<ArrayBuffer>): void => {
    if (kind === "text") return content.replaceChildren(...text(bytes));
    url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const node = kind === "image" ? picture(url) : kind === "pdf" ? pdfFrame(url, file.name) : player(kind, url);
    node.addEventListener("error", () => fail(TEXT.notShown));
    content.replaceChildren(node);
  };
  const fail = (words: string): void => content.replaceChildren(el("p", "hint", [words]));

  const isShown = shown !== null && !isTooBig;
  const dialog = openDialog(
    isShown ? "dialog-file" : "dialog-ask",
    [
      el("div", "viewer-head", [el("h2", "dialog-title", [file.name]), el("span", "file-size", [formatSize(file.size)])]),
      content,
      el("div", "dialog-actions", [button("pill", TEXT.close, () => dialog.close()), button("pill pill-strong", [icon(ICONS.download), TEXT.saveAs], () => actions.saveFile(note, file))]),
    ],
    () => {
      isClosed = true;
      if (url) URL.revokeObjectURL(url);
    },
  );
  if (!isShown) return fail(isTooBig ? TEXT.tooBigToShow : TEXT.onlySaved);
  content.replaceChildren(el("div", "skeleton viewer-loading"));
  actions.readFile(note, file).then(
    (bytes) => !isClosed && show(shown, bytes),
    (error) => fail(message(error)),
  );
}
