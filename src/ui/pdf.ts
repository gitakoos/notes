import { getDocument, GlobalWorkerOptions, PasswordResponses, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { ICONS } from "../icons";
import { TEXT } from "../text";
import { el, icon, iconButton } from "./dom";

GlobalWorkerOptions.workerSrc = workerUrl;

/** The character maps, fonts and picture decoders a PDF may need. They come with the app, the page has no network. */
const SHIPPED = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(["/node_modules/pdfjs-dist/cmaps/*.bcmap", "/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}", "/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm"], {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1), url]),
);

class ShippedFiles {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = SHIPPED[filename];
    if (!url) throw new Error(`${filename} is not in the app`);
    return new Uint8Array(await (await fetch(url)).arrayBuffer());
  }
}

/** A page is drawn when it is this near to what is seen, and dropped when it is farther. */
const NEAR = "100% 0px";
/** Browsers refuse to draw on a larger canvas. */
const MAX_CANVAS_PIXELS = 16_000_000;

/** The question for the password of a protected PDF, in the place of its pages. */
function lock(isWrong: boolean, open: (password: string) => void): HTMLElement {
  const input = el("input", "field-input");
  input.type = "password";
  input.autocomplete = "off";
  input.placeholder = TEXT.password;
  input.setAttribute("aria-label", TEXT.password);
  const submit = iconButton(TEXT.open, ICONS.chevronRight, () => undefined);
  submit.type = "submit";
  submit.disabled = true;
  const problem = el("p", "hint is-error", [isWrong ? TEXT.wrongPassword : ""]);
  const form = el("form", "pdf-lock", [icon(ICONS.lock), el("p", "", [TEXT.pdfLocked]), el("div", "pdf-key", [input, submit]), problem]);
  form.addEventListener("input", () => {
    submit.disabled = !input.value;
    problem.textContent = "";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (input.value) open(input.value);
  });
  requestAnimationFrame(() => input.focus());
  return form;
}

const loading = (): HTMLElement => el("div", "skeleton viewer-loading");

/** A PDF as a column of pages. A tap or a click enlarges it at that point, the next one fits it to the width again. */
export class PdfView {
  readonly node = el("div", "pdf", [loading()]);
  private readonly task;
  /** The sheets near to what is seen, with the width they were last drawn for. */
  private readonly wanted = new Map<Element, number>();
  private near: IntersectionObserver | null = null;
  private isClosed = false;

  constructor(
    bytes: Uint8Array<ArrayBuffer>,
    private readonly fail: () => void,
  ) {
    this.task = getDocument({ data: bytes, BinaryDataFactory: ShippedFiles, useWorkerFetch: false });
    this.task.onPassword = (use: (password: string) => void, reason: number) => {
      const open = (password: string): void => {
        this.node.replaceChildren(loading());
        use(password);
      };
      this.node.replaceChildren(lock(reason === PasswordResponses.INCORRECT_PASSWORD, open));
    };
    this.task.promise.then((pdf) => this.lay(pdf)).catch(() => this.isClosed || this.fail());
  }

  close(): void {
    this.isClosed = true;
    this.near?.disconnect();
    void this.task.destroy();
  }

  /** Lays out an empty sheet for every page, in the shape of the first one until a page is drawn. */
  private async lay(pdf: PDFDocumentProxy): Promise<void> {
    const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
    if (this.isClosed) return;
    const sheets = Array.from({ length: pdf.numPages }, () => {
      const sheet = el("div", "pdf-page");
      sheet.style.aspectRatio = `${width} / ${height}`;
      return sheet;
    });
    this.draw = (sheet) => this.drawPage(pdf, sheets.indexOf(sheet) + 1, sheet);
    this.node.replaceChildren(...sheets);
    this.node.addEventListener("click", (event) => this.enlarge(event));
    this.near = new IntersectionObserver((seen) => this.follow(seen), { root: this.node.parentElement, rootMargin: NEAR });
    for (const sheet of sheets) this.near.observe(sheet);
  }

  private draw: (sheet: HTMLDivElement) => Promise<void> = async () => undefined;

  private follow(seen: readonly IntersectionObserverEntry[]): void {
    for (const { target, isIntersecting } of seen) {
      if (isIntersecting) {
        void this.draw(target as HTMLDivElement).catch(() => undefined);
      } else {
        this.wanted.delete(target);
        target.replaceChildren();
      }
    }
  }

  private async drawPage(pdf: PDFDocumentProxy, number: number, sheet: HTMLDivElement): Promise<void> {
    const drawnFor = sheet.clientWidth;
    this.wanted.set(sheet, drawnFor);
    const page = await pdf.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    sheet.style.aspectRatio = `${width} / ${height}`;
    const scale = Math.min((drawnFor * devicePixelRatio) / width, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
    const viewport = page.getViewport({ scale });
    const canvas = el("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, viewport }).promise;
    if (this.wanted.get(sheet) === drawnFor) sheet.replaceChildren(canvas);
    page.cleanup();
  }

  private enlarge({ clientX, clientY }: MouseEvent): void {
    const before = this.node.getBoundingClientRect();
    this.node.classList.toggle("is-full");
    const after = this.node.getBoundingClientRect();
    const x = ((clientX - before.left) / before.width) * after.width + after.left;
    const y = ((clientY - before.top) / before.height) * after.height + after.top;
    this.node.parentElement?.scrollBy(x - clientX, y - clientY);
    for (const sheet of [...this.wanted.keys()]) void this.draw(sheet as HTMLDivElement).catch(() => undefined);
  }
}
