import { message, notify, store } from "../app-store";
import { track } from "../background";
import { formatNumber } from "../format";
import { ICONS } from "../icons";
import { Pace } from "../pace";
import { TEXT } from "../text";
import type { Progress, Transfer } from "../transfer";
import { openDialog } from "./dialog";
import { button, el, icon, iconButton, type Child } from "./dom";
import { play } from "./motion";
import type { ContextMenu } from "./popover";

/** What stands in the window at one time. */
export interface Page {
  /** The step it belongs to, from 0; only an import has them. */
  step?: number;
  title?: string;
  rows: Child[];
  /** Stands beside the buttons. */
  words?: Child;
  buttons: Child[];
}

/** How the words of a transfer differ. */
interface Kind {
  title: string;
  steps: readonly string[];
  running: string;
  over: string;
  /** Stands beside the buttons while it runs. */
  hint: string;
}

/** The one transfer there can be at a time. */
let current: TransferWindow | null = null;

export const currentTransfer = (): TransferWindow | null => current;

/** Opens the window of what runs, or of what it ended with. */
export const showTransfer = (): void => current?.open();
export const isTransferring = (): boolean => current?.isRunning === true;
export const stopTransfer = (): void => void (isTransferring() && current?.stop());

const countdown = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** A thing that comes over, with how much of it: a tick when all of it is there. */
export function countLine(name: string, value: string, isDone = true): HTMLElement {
  return el("div", "transfer-count", [icon(isDone ? ICONS.check : ICONS.more), el("span", "", [name]), el("span", "setting-value", [value])]);
}

/** One window from the question to the result: what stands in it changes. Closed while something runs, it goes on in the background, and the row in the sidebar opens it again. */
export class TransferWindow {
  private readonly title = el("h2", "dialog-title");
  private readonly steps: HTMLElement[];
  private readonly body = el("div", "transfer-body");
  private readonly foot = el("div", "dialog-actions");
  private readonly parts: HTMLElement[];
  private dialog: HTMLDialogElement | null = null;
  isRunning = false;
  /** Ends the work after the step it is at. */
  stop: () => void = () => undefined;

  constructor(
    private readonly menu: ContextMenu,
    private readonly kind: Kind,
    private readonly ended: () => void = () => undefined,
  ) {
    this.steps = kind.steps.map((words, index) => el("li", "transfer-step", [`${index + 1}. ${words}`]));
    const beta = this.steps.length ? el("span", "beta", [TEXT.beta]) : null;
    this.parts = [el("div", "transfer-head", [this.title, beta, iconButton(TEXT.close, ICONS.close, () => this.close())]), ...(this.steps.length ? [el("ol", "transfer-steps", this.steps)] : []), this.body, this.foot];
    current = this;
    this.open();
  }

  open(): void {
    if (this.dialog) return;
    this.dialog = openDialog(`dialog-transfer${this.steps.length ? " has-steps" : ""}`, this.parts, () => this.closed(), () => this.menu.isOpen);
  }

  close(): void {
    this.dialog?.close();
  }

  private closed(): void {
    this.dialog = null;
    if (this.isRunning) return;
    current = null;
    store.set({ transfer: null });
    this.ended();
  }

  show({ step = 0, title = this.kind.title, rows, words = null, buttons }: Page): void {
    this.title.textContent = title;
    this.steps.forEach((one, index) => {
      one.classList.toggle("is-on", index <= step);
      if (index === step) one.setAttribute("aria-current", "step");
      else one.removeAttribute("aria-current");
    });
    this.body.replaceChildren(...rows.filter((row) => row !== null && row !== false));
    this.body.scrollTop = 0;
    this.foot.replaceChildren(el("p", "transfer-sum", [words]), ...buttons.filter((one) => one !== null && one !== false));
    play(this.body);
    this.foot.querySelector<HTMLElement>(".pill-strong")?.focus();
  }

  /** Does the work and shows how far it is; it stops after the step it is at. */
  async run<T>(work: (transfer: Transfer) => Promise<T>): Promise<T> {
    const { running, over, hint, steps } = this.kind;
    let isStopped = false;
    let until: number | null = null;
    let latest: Progress = { now: TEXT.preparing, counts: [] };
    const pace = new Pace();
    const now = el("span", "transfer-place");
    const left = el("span", "transfer-left");
    const progress = el("div", "progress is-on");
    const bar = el("div", "transfer-bar", [progress]);
    const counts = el("div", "transfer-counts");
    const clock = el("p", "transfer-rest-title");
    const rest = el("div", "transfer-rest", [icon(ICONS.versions), el("div", "", [clock, steps.length ? el("p", "hint", [TEXT.importRestsHint]) : null])]);
    const stop = button("pill", TEXT.askStop, () => this.stop());

    const draw = (): void => {
      const [done, total] = latest.counts.reduce(([d, t], one) => [d + one.done, t + one.total], [0, 0] as [number, number]);
      const part = total ? done / total : 0;
      const isResting = until !== null && !isStopped;
      const minutes = pace.minutesLeft(latest.counts);
      now.textContent = isStopped ? TEXT.stopping : isResting ? TEXT.importPaused : latest.now;
      left.textContent = isStopped || isResting || !minutes ? "" : TEXT.minutesLeft.replace("#", formatNumber(minutes));
      progress.style.setProperty("--done", String(part));
      bar.classList.toggle("is-resting", isResting);
      rest.hidden = !isResting;
      if (until !== null) clock.textContent = `${TEXT.importRests} ${countdown(until - Date.now())}`;
      counts.replaceChildren(...latest.counts.map(({ label, done, total }) => countLine(label, `${formatNumber(done)} / ${formatNumber(total)}`, done === total)));
      store.set({ transfer: { title: isResting ? TEXT.importPaused : running, part, isOver: false } });
    };

    this.stop = () => {
      isStopped = stop.disabled = true;
      draw();
    };
    this.show({ step: 2, title: running, rows: [bar, el("p", "hint transfer-now", [now, left]), counts, rest], words: hint, buttons: [stop, button("pill pill-strong", TEXT.importBackground, () => this.close())] });
    this.isRunning = true;
    draw();
    const step = (progress: Progress): void => {
      latest = { ...progress, now: progress.now || latest.now };
      draw();
    };
    const rests = (moment: number | null): void => {
      until = moment;
      pace.rests(moment !== null);
      draw();
    };
    const ticks = setInterval(() => until !== null && draw(), 1000);
    try {
      const result = await track(work({ step, rests, isStopped: () => isStopped }), true);
      this.isOver(over);
      return result;
    } catch (error) {
      this.isOver(message(error), true);
      throw error;
    } finally {
      clearInterval(ticks);
      this.isRunning = false;
    }
  }

  /** Tells the end when the window is not open to show it. */
  private isOver(words: string, isError = false): void {
    store.set({ transfer: { title: words, part: 1, isOver: true } });
    if (!this.dialog) notify(isError ? "error" : "ok", words);
  }
}
