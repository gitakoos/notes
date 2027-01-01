import { ICONS } from "../icons";
import { Layout, type Dot } from "../pass/graph";
import { NoteIndex } from "../pass/links";
import type { VaultContent } from "../pass/model";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { openDialog } from "./dialog";
import { el, iconButton } from "./dom";

const ZOOM = { least: 0.15, fitted: 2.4, most: 4, wheel: 0.0015 };
/** The names of all notes show from this size on; before that only those of the note under the pointer and its neighbours. */
const NAMES_FROM = 1.1;
/** With so few notes the names always show. */
const FEW = 40;
const HIT_PX = 14;
const CLICK_PX = 4;
/** What of the window the picture fills when it is opened. */
const FILL = 0.85;

const radiusOf = ({ links }: Dot): number => 3.5 + Math.min(7, Math.sqrt(links) * 1.6);

/** The notes of a vault as dots and the links between them as lines. */
class GraphView {
  readonly node = el("canvas", "graph");
  private readonly layout: Layout;
  private readonly neighbours = new Map<Dot, Set<Dot>>();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly observer: ResizeObserver;
  private readonly colours: Record<"dot" | "faint" | "line" | "name" | "here", string>;
  private readonly font: string;
  private scale = 1;
  private middle = { x: 0, y: 0 };
  private lit: Dot | null = null;
  private held: { dot: Dot | null; x: number; y: number; moved: boolean } | null = null;
  private frame = 0;
  /** The picture is fitted to the window until the user moves it. */
  private isFitted = true;

  constructor(
    { notes, folders }: VaultContent,
    private readonly hereId: string | null,
    private readonly open: (id: string) => void,
  ) {
    const index = new NoteIndex(notes, folders);
    this.layout = new Layout(notes.filter((note) => note.local !== "draft").map(({ id, title }) => ({ id, title: title || TEXT.untitled })), index.pairs());
    for (const [a, b] of this.layout.lines) {
      this.neighboursOf(a).add(b);
      this.neighboursOf(b).add(a);
    }
    const style = getComputedStyle(document.documentElement);
    const token = (name: string): string => style.getPropertyValue(name).trim();
    this.colours = { dot: token("--fg-dim"), faint: token("--fg-faint"), line: token("--line"), name: token("--fg"), here: token("--mark") };
    this.font = `${parseFloat(token("--text-xs")) * parseFloat(style.fontSize)}px ${token("--font")}`;
    this.node.setAttribute("role", "img");
    this.node.setAttribute("aria-label", TEXT.graph);
    this.listen();
    this.observer = new ResizeObserver(() => this.wake());
    this.observer.observe(this.node);
  }

  get hasLinks(): boolean {
    return this.layout.lines.length > 0;
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
  }

  private neighboursOf(dot: Dot): Set<Dot> {
    return this.neighbours.get(dot) ?? this.neighbours.set(dot, new Set()).get(dot)!;
  }

  private wake(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.step());
  }

  private step(): void {
    this.frame = 0;
    if (!this.layout.isStill) {
      this.layout.tick();
      this.wake();
    }
    this.draw();
  }

  private fit(width: number, height: number): void {
    const { dots } = this.layout;
    const [xs, ys] = [dots.map(({ x }) => x), dots.map(({ y }) => y)];
    const [left, right, top, bottom] = [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b)), ys.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.max(a, b))];
    this.middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
    this.scale = Math.max(ZOOM.least, Math.min(ZOOM.fitted, (width * FILL) / Math.max(1, right - left), (height * FILL) / Math.max(1, bottom - top)));
  }

  private draw(): void {
    const { clientWidth: width, clientHeight: height } = this.node;
    const context = this.node.getContext("2d");
    if (!context || !width || !height || !this.layout.dots.length) return;
    const ratio = devicePixelRatio;
    if (this.node.width !== Math.round(width * ratio)) this.node.width = Math.round(width * ratio);
    if (this.node.height !== Math.round(height * ratio)) this.node.height = Math.round(height * ratio);
    if (this.isFitted) this.fit(width, height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const place = ({ x, y }: Dot): [number, number] => [(x - this.middle.x) * this.scale + width / 2, (y - this.middle.y) * this.scale + height / 2];
    const near = this.lit && this.neighboursOf(this.lit);
    const isNear = (dot: Dot): boolean => !near || dot === this.lit || near.has(dot);
    context.lineWidth = 1;
    context.strokeStyle = this.colours.line;
    for (const [a, b] of this.layout.lines) {
      context.globalAlpha = !this.lit || a === this.lit || b === this.lit ? 1 : 0.25;
      context.beginPath();
      context.moveTo(...place(a));
      context.lineTo(...place(b));
      context.stroke();
    }
    const size = Math.sqrt(this.scale);
    for (const dot of this.layout.dots) {
      context.globalAlpha = isNear(dot) ? 1 : 0.25;
      context.fillStyle = dot.id === this.hereId ? this.colours.here : dot.links ? this.colours.dot : this.colours.faint;
      context.beginPath();
      context.arc(...place(dot), radiusOf(dot) * size, 0, 2 * Math.PI);
      context.fill();
    }
    context.font = this.font;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillStyle = this.colours.name;
    const areNamed = this.scale >= NAMES_FROM || this.layout.dots.length <= FEW;
    for (const dot of this.layout.dots) {
      if (this.lit ? !isNear(dot) : !areNamed && dot.id !== this.hereId) continue;
      const [x, y] = place(dot);
      if (x < -width / 2 || y < 0 || x > width * 1.5 || y > height) continue;
      context.globalAlpha = 1;
      const name = dot.title.length > 32 ? `${dot.title.slice(0, 31)}…` : dot.title;
      context.fillText(name, x, y + radiusOf(dot) * size + 3);
    }
    context.globalAlpha = 1;
  }

  private spot(event: MouseEvent): { x: number; y: number } {
    const at = this.node.getBoundingClientRect();
    return { x: (event.clientX - at.left - at.width / 2) / this.scale + this.middle.x, y: (event.clientY - at.top - at.height / 2) / this.scale + this.middle.y };
  }

  private dotAt(event: MouseEvent): Dot | null {
    const { x, y } = this.spot(event);
    let best: Dot | null = null;
    let nearest = HIT_PX / this.scale;
    for (const dot of this.layout.dots) {
      const distance = Math.hypot(dot.x - x, dot.y - y);
      if (distance < nearest) [best, nearest] = [dot, distance];
    }
    return best;
  }

  private zoom(factor: number, event: MouseEvent): void {
    this.isFitted = false;
    const before = this.spot(event);
    this.scale = Math.max(ZOOM.least, Math.min(ZOOM.most, this.scale * factor));
    const after = this.spot(event);
    this.middle = { x: this.middle.x + before.x - after.x, y: this.middle.y + before.y - after.y };
    this.wake();
  }

  private light(dot: Dot | null): void {
    if (dot === this.lit) return;
    this.lit = dot;
    this.node.classList.toggle("is-over", dot !== null);
    this.wake();
  }

  private listen(): void {
    const { node } = this;
    node.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.zoom(Math.exp(-event.deltaY * ZOOM.wheel), event);
    });
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      node.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.held = this.pointers.size === 1 ? { dot: this.dotAt(event), x: event.clientX, y: event.clientY, moved: false } : null;
      if (this.held) this.light(this.held.dot);
    });
    node.addEventListener("pointermove", (event) => this.follow(event));
    node.addEventListener("pointerup", (event) => {
      const { held } = this;
      this.letGo(event);
      if (held?.dot && !held.moved) this.open(held.dot.id);
    });
    node.addEventListener("pointercancel", (event) => this.letGo(event));
    node.addEventListener("pointerleave", () => !this.held && this.light(null));
  }

  private letGo(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    this.held = null;
    if (event.pointerType === "touch") this.light(null);
  }

  private follow(event: PointerEvent): void {
    const last = this.pointers.get(event.pointerId);
    if (!last) return this.light(this.dotAt(event));
    const step = { x: event.clientX - last.x, y: event.clientY - last.y };
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (other) {
      const [before, after] = [Math.hypot(last.x - other.x, last.y - other.y), Math.hypot(event.clientX - other.x, event.clientY - other.y)];
      if (before) this.zoom(after / before, event);
      return;
    }
    const { held } = this;
    if (!held || (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < CLICK_PX)) return;
    held.moved = true;
    this.isFitted = false;
    if (held.dot) {
      Object.assign(held.dot, this.spot(event));
      this.layout.warm();
    } else this.middle = { x: this.middle.x - step.x / this.scale, y: this.middle.y - step.y / this.scale };
    this.wake();
  }
}

/** Shows the notes of a vault and the links between them over the window. */
export function openGraph(vault: string, content: VaultContent, hereId: string | null, open: (id: string) => void): void {
  const view = new GraphView(content, hereId, (id) => {
    dialog.close();
    open(id);
  });
  const close = iconButton(isPhone ? TEXT.back : TEXT.close, isPhone ? ICONS.back : ICONS.close, () => dialog.close());
  const name = el("div", "viewer-name", [el("h2", "", [TEXT.graph]), el("span", "file-size", [vault])]);
  const dialog = openDialog("dialog-file", [el("header", "viewer-bar", isPhone ? [close, name] : [name, close]), view.node, ...(view.hasLinks ? [] : [el("p", "hint graph-hint", [TEXT.graphEmpty])])], () => view.stop());
}
