import { isPhone } from "../phone";
import { inApp, windowControls } from "../window";

/** The mouse has to go this far with the button down before the window moves; a click does nothing to it. */
const START_PX = 4;

/** What of a part of the window moves it: its empty places, those and a double click for its full size, or its buttons too. */
type Grip = "empty" | "bar" | "all";

const CONTROLS = "button, a, input, textarea, select, label, [contenteditable=true]";

/** Lets the window be moved by this part of it. */
export function movesWindow(node: HTMLElement, grip: Grip = "empty"): void {
  node.dataset.moves = grip;
}

/** Whether the mouse is on the scroll bar of what is under it. */
const isOnScrollBar = (target: Element, x: number): boolean => target.scrollHeight > target.clientHeight && x >= target.getBoundingClientRect().left + target.clientLeft + target.clientWidth;

/** What the window can be grabbed by here, or null. What is dragged itself does not move the window. */
function gripAt(target: Element, x: number): Grip | null {
  const region = target.closest<HTMLElement>("[data-moves]");
  if (!region || target.closest("[data-dragged]") || isOnScrollBar(target, x)) return null;
  const grip = region.dataset.moves as Grip;
  const control = target.closest(CONTROLS);
  if (!control || !region.contains(control)) return grip;
  return grip === "all" && control.matches("button") ? grip : null;
}

/** After the window was moved by a button, letting go of it is not a click on it; one with the keys still is. */
function skipClick(): void {
  const stop = (event: MouseEvent): void => void (event.detail > 0 && event.stopPropagation());
  window.addEventListener("click", stop, true);
  window.addEventListener("pointerdown", () => window.removeEventListener("click", stop, true), { capture: true, once: true });
}

/** Moves the window by the marked parts of the page. */
export function watchWindowDrag(): void {
  if (!inApp() || isPhone) return;
  document.addEventListener("pointerdown", (down) => {
    if (down.button !== 0 || !gripAt(down.target as Element, down.clientX)) return;
    const stop = (): void => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
    };
    const move = (event: PointerEvent): void => {
      if (!(event.buttons & 1)) return stop();
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < START_PX) return;
      stop();
      skipClick();
      windowControls.move();
      document.dispatchEvent(new PointerEvent("pointercancel")); // (the page is not told when the button is let go)
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
  });
  document.addEventListener("dblclick", (event) => {
    if (gripAt(event.target as Element, event.clientX) === "bar") windowControls.toggleMaximize();
  });
}
