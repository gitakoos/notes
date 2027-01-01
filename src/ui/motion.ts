import { el } from "./dom";

const MOVES = ["is-shown", "is-folding-in", "is-rolling-in"] as const;
const COUNT_MS = 320;

const stillness = matchMedia("(prefers-reduced-motion: reduce)");

/** A move is over: without its class a later drawing does not play it again. */
document.addEventListener("animationend", ({ target }) => (target as HTMLElement).classList?.remove(...MOVES));

function start(node: HTMLElement, move: (typeof MOVES)[number]): void {
  node.classList.remove(...MOVES);
  void node.offsetWidth;
  node.classList.add(move);
}

/** Fades in a part of the page that has something else in it now, where it stands; from its start, also when it is still fading. */
export const play = (node: HTMLElement): void => start(node, "is-shown");

/** Takes away what has faded or moved out, once it has. */
export async function removeFaded(node: HTMLElement): Promise<void> {
  await Promise.allSettled(node.getAnimations().map((animation) => animation.finished));
  node.remove();
}

/** A copy that only shows what was there while it goes. */
function shadowOf(node: HTMLElement): HTMLElement {
  const shadow = node.cloneNode(true) as HTMLElement;
  shadow.classList.remove(...MOVES);
  shadow.inert = true;
  shadow.setAttribute("aria-hidden", "true");
  return shadow;
}

/** Folds up what a `.fold` holds now, over the place where it stands; what comes in its place is drawn into the same `.fold` after it. */
export function foldAway(fold: HTMLElement): void {
  fold.parentElement?.querySelectorAll(":scope > .is-folding-out").forEach((shadow) => shadow.remove());
  const shadow = shadowOf(fold);
  shadow.classList.add("is-folding-out");
  fold.before(shadow);
  void removeFaded(shadow);
}

/** Opens a `.fold` from nothing to the height of what is in it. */
export const unfold = (fold: HTMLElement): void => start(fold, "is-folding-in");

/** A place where one thing pushes the last one out, like a drum: no moment is empty. */
export const roll = (className: string, child: HTMLElement): HTMLElement => el("span", `roll ${className}`, [child]);

/** Rolls to the next thing, upwards, or down on the way back. */
export function rollTo(drum: HTMLElement, next: HTMLElement, isBack: boolean): void {
  const old = drum.querySelector<HTMLElement>(":scope > :not(.is-rolling-out)");
  drum.style.setProperty("--way", isBack ? "-1" : "1");
  if (!old) return drum.replaceChildren(next);
  const shadow = shadowOf(old);
  shadow.classList.add("is-rolling-out");
  next.classList.add("is-rolling-in");
  drum.replaceChildren(shadow, next);
  void removeFaded(shadow);
}

/** Counts from the number that stood there to the new one. */
export function countTo(node: HTMLElement, from: number, to: number): void {
  if (stillness.matches || from === to) return void (node.textContent = String(to));
  const began = performance.now();
  const step = (now: number): void => {
    const left = Math.min(1, Math.max(0, 1 - (now - began) / COUNT_MS));
    node.textContent = String(Math.round(to + (from - to) * left ** 3));
    if (left && node.isConnected) requestAnimationFrame(step);
  };
  node.textContent = String(from);
  requestAnimationFrame(step);
}
