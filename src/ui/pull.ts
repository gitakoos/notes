import { ICONS } from "../icons";
import { el, icon } from "./dom";

/** The finger goes this many times further than the sign. */
const RESISTANCE = 2.2;
/** Less than this is a tap or a row that scrolls. */
const START_PX = 10;

/** On a phone a list pulled down at its top is read again: a round sign comes with the finger, and turns while it is read. */
export class Pull {
  readonly node = el("div", "pull", [icon(ICONS.refresh)]);
  private from: { x: number; y: number } | null = null;
  private isPulling = false;
  /** Let go far enough: the sign stays until the reading is over. */
  private isRunning = false;

  constructor(
    page: HTMLElement,
    private readonly canPull: () => boolean,
    private readonly run: () => void,
  ) {
    this.node.setAttribute("aria-hidden", "true");
    const listen = { passive: true };
    page.addEventListener("touchstart", (event) => this.start(event), listen);
    page.addEventListener("touchmove", (event) => this.move(event), listen);
    page.addEventListener("touchend", () => this.end(true), listen);
    page.addEventListener("touchcancel", () => this.end(false), listen);
  }

  /** The state changed: a sign that waits for the reading goes away when it is over. */
  sync(isReading: boolean): void {
    if (!this.isRunning || isReading) return;
    this.isRunning = false;
    this.node.classList.remove("is-running");
    this.show(0);
  }

  private start({ target, touches }: TouchEvent): void {
    const list = (target as Element).closest(".content, .full");
    const [finger] = touches;
    this.from = finger && touches.length === 1 && list && list.scrollTop <= 0 && !this.isRunning && this.canPull() ? { x: finger.clientX, y: finger.clientY } : null;
  }

  private move({ touches }: TouchEvent): void {
    const [finger] = touches;
    if (!this.from || !finger) return;
    const down = finger.clientY - this.from.y;
    if (!this.isPulling && (down < START_PX || Math.abs(finger.clientX - this.from.x) > down)) {
      if (down < -START_PX || Math.abs(finger.clientX - this.from.x) > START_PX) this.from = null;
      return;
    }
    this.isPulling = true;
    this.node.classList.add("is-held");
    this.show((down - START_PX) / RESISTANCE / this.node.offsetHeight / 2);
  }

  private end(isLetGo: boolean): void {
    const isFar = this.isPulling && isLetGo && this.part >= 1;
    this.from = null;
    this.isPulling = false;
    this.node.classList.remove("is-held");
    if (!isFar) return this.show(this.isRunning ? 1 : 0);
    this.isRunning = true;
    this.node.classList.add("is-running");
    this.show(1);
    this.run();
  }

  private get part(): number {
    return Number(this.node.style.getPropertyValue("--part"));
  }

  /** How far the sign is on its way: 1 is where letting go reads again. */
  private show(part: number): void {
    this.node.style.setProperty("--part", String(Math.min(1, Math.max(0, part)).toFixed(3)));
  }
}
