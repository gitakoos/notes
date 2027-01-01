import { counted } from "../format";
import { TEXT } from "../text";
import { el } from "./dom";

/** The mouse has to go this far with the button down before it is a drag and not a click. */
const START_PX = 6;
/** Near the edge of a list the list scrolls, this much in a frame. */
const EDGE_PX = 28;
const SCROLL_PX = 8;

/** Held this long over a closed folder, it opens. */
const LINGER_MS = 700;

/** Notes, or a folder with everything in it. */
export type Dragged = { name: string } & ({ notes: readonly string[] } | { folder: string });

interface Target {
  drop: (dragged: Dragged) => void;
  /** Whether this can be dropped here. */
  takes: (dragged: Dragged) => boolean;
  /** What lights up when something is over it, if not itself. */
  shown?: () => Element | null;
  /** What happens when something is held over it. */
  linger?: () => void;
}

const targets = new WeakMap<Element, Target>();

/** The click that comes when the button is let go would open the row under it. */
function skipClick(): void {
  const stop = (event: MouseEvent): void => event.stopPropagation();
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

/** Whether something is being dragged; the lists are drawn meanwhile, so that a folder can open. */
export const isDragging = (): boolean => document.body.classList.contains("is-dragging");

/** Lets dragged notes and folders be dropped on something. */
export function takeDragged(node: HTMLElement, target: Target): void {
  node.dataset.drop = "";
  targets.set(node, target);
}

/** Follows the mouse until the button is up, then drops what is dragged on what is under it. Escape gives it up. */
function follow(dragged: Dragged): void {
  const label = el("div", "drag-label", ["notes" in dragged && dragged.notes.length > 1 ? counted(dragged.notes.length, TEXT.oneNote, TEXT.notesCounted) : dragged.name]);
  let over: Element | null = null;
  let target: Target | undefined;
  let lit: Element | null = null;
  let lingering: ReturnType<typeof setTimeout> | undefined;
  let at = { x: 0, y: 0 };
  let frame = 0;
  const aim = (next: Element | null): void => {
    if (next === over) return;
    over = next;
    clearTimeout(lingering);
    lit?.classList.remove("is-target");
    const found = next ? targets.get(next) : undefined;
    target = found?.takes(dragged) ? found : undefined;
    lit = target?.shown ? target.shown() : target ? next : null;
    lit?.classList.add("is-target");
    if (target?.linger) lingering = setTimeout(target.linger, LINGER_MS);
  };
  const aimUnder = (): void => aim(document.elementFromPoint(at.x, at.y)?.closest("[data-drop]") ?? null);
  const move = (event: PointerEvent): void => {
    at = { x: event.clientX, y: event.clientY };
    label.style.translate = `${at.x}px ${at.y}px`;
    aimUnder();
  };
  const scroll = (): void => {
    const list = document.elementFromPoint(at.x, at.y)?.closest(".tree, .notes-rows");
    if (list) {
      const { top, bottom } = list.getBoundingClientRect();
      if (at.y < top + EDGE_PX) list.scrollBy(0, -SCROLL_PX);
      else if (at.y > bottom - EDGE_PX) list.scrollBy(0, SCROLL_PX);
    }
    aimUnder();
    frame = requestAnimationFrame(scroll);
  };
  const end = (): void => {
    cancelAnimationFrame(frame);
    label.remove();
    aim(null);
    document.body.classList.remove("is-dragging");
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", drop);
    document.removeEventListener("pointercancel", end);
    document.removeEventListener("keydown", onKey, true);
  };
  const drop = (): void => {
    const run = target?.drop;
    end();
    skipClick();
    run?.(dragged);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    end();
    document.addEventListener("pointerup", skipClick, { once: true });
  };
  document.body.append(label);
  document.body.classList.add("is-dragging");
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", drop);
  document.addEventListener("pointercancel", end);
  document.addEventListener("keydown", onKey, true);
  frame = requestAnimationFrame(scroll);
}

/** Lets a row be dragged; `what` tells what goes with it. */
export function dragRow(row: HTMLElement, what: () => Dragged): void {
  row.dataset.dragged = "";
  row.addEventListener("pointerdown", (down) => {
    if (down.button !== 0 || down.pointerType !== "mouse" || (down.target as Element).closest("input, .row-tools")) return;
    const stop = (): void => {
      document.removeEventListener("pointermove", start);
      document.removeEventListener("pointerup", stop);
    };
    const start = (event: PointerEvent): void => {
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < START_PX) return;
      stop();
      follow(what());
    };
    document.addEventListener("pointermove", start);
    document.addEventListener("pointerup", stop);
  });
}
