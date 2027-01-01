import { message } from "../app-store";
import { formatSize } from "../format";
import { ICONS } from "../icons";
import { decodeText, isProtected, playAgain, shownAs, type Shown } from "../pass/files";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { openDialog } from "./dialog";
import type { Actions } from "./actions";
import { button, el, icon, iconButton } from "./dom";
import type { ContextMenu, MenuItem } from "./popover";

/** The host shows files up to this size (`MAX_SHOWN_BYTES` there). */
const MAX_SHOWN_BYTES = 100_000_000;
/** A longer text would only slow the window down. */
const MAX_TEXT_BYTES = 1_000_000;
/** WebView2 shows a PDF by itself; Android's web view does not, and WebKit's own viewer needs scripts the page does not allow. */
const HAS_PDF_VIEW = /Windows/.test(navigator.userAgent) && !isPhone;

function picture(url: string): HTMLElement {
  const image = el("img", "viewer-image");
  image.src = url;
  image.alt = "";
  image.addEventListener("click", () => image.classList.toggle("is-full"));
  return image;
}

function player(kind: "audio" | "video", url: string, failed: () => void): HTMLElement {
  const media = el(kind, "viewer-media");
  playAgain(media, failed);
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

/** A file to show, attached to a note or from outside, with what can be done with it. */
export interface FileToShow {
  name: string;
  size: number;
  read(): Promise<Uint8Array<ArrayBuffer>>;
  items(close: () => void): MenuItem[];
  closed?(): void;
}

/** Shows a file over the window, under one bar. It is only in memory while it is open. */
export function openFile(menu: ContextMenu, actions: Pick<Actions, "copy">, file: FileToShow): void {
  const shown = shownAs(file.name);
  const isTooBig = file.size > MAX_SHOWN_BYTES;
  const content = el("div", "viewer");
  content.tabIndex = -1;
  content.autofocus = true;
  let url = "";
  let pdf: { close(): void } | null = null;
  let isClosed = false;
  let words = "";

  const show = ({ kind, mime }: Shown, bytes: Uint8Array<ArrayBuffer>): void => {
    if (kind === "text") {
      words = decodeText(bytes);
      return content.replaceChildren(...text(bytes));
    }
    if (kind === "pdf" && (!HAS_PDF_VIEW || isProtected(bytes))) return void showPages(bytes).catch(() => fail(TEXT.notShown));
    url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const failed = (): void => fail(TEXT.notShown);
    if (kind === "audio" || kind === "video") return content.replaceChildren(player(kind, url, failed));
    const node = kind === "image" ? picture(url) : pdfFrame(url, file.name);
    node.addEventListener("error", failed);
    content.replaceChildren(node);
  };
  /** The one of WebView2 asks for a password in its own look. */
  const showPages = async (bytes: Uint8Array<ArrayBuffer>): Promise<void> => {
    const { PdfView } = await import("./pdf");
    if (isClosed) return;
    const view = new PdfView(bytes, () => fail(TEXT.notShown));
    pdf = view;
    content.replaceChildren(view.node);
  };
  const fail = (why: string): void => {
    const [first] = items();
    content.replaceChildren(el("div", "viewer-note", [icon(ICONS.note), el("p", "hint", [why]), first ? button("pill pill-strong", first.label, first.run) : null]));
  };
  const items = (): MenuItem[] => [...file.items(() => dialog.close()), ...(words ? [{ label: TEXT.copyText, icon: ICONS.copy, run: () => actions.copy(words) }] : [])];

  const isShown = shown !== null && !isTooBig;
  const more = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, items(), "end"));
  const close = iconButton(isPhone ? TEXT.back : TEXT.close, isPhone ? ICONS.back : ICONS.close, () => dialog.close());
  const name = el("div", "viewer-name", [el("h2", "", [file.name]), el("span", "file-size", [formatSize(file.size)])]);
  const dialog = openDialog(
    "dialog-file",
    [el("header", "viewer-bar", isPhone ? [close, name, more] : [name, more, close]), content],
    () => {
      isClosed = true;
      if (url) URL.revokeObjectURL(url);
      pdf?.close();
      file.closed?.();
    },
    () => menu.isOpen,
  );
  if (!isShown) return fail(isTooBig ? TEXT.tooBigToShow : TEXT.onlySaved);
  content.replaceChildren(el("div", "skeleton viewer-loading"));
  file.read().then(
    (bytes) => !isClosed && show(shown, bytes),
    (error) => fail(message(error)),
  );
}
