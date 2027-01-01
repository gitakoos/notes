import { formatNumber } from "../format";
import { isNear } from "../pass/lengths";
import { TEXT } from "../text";
import { el } from "./dom";

/** How much of the room is used, only once little of it is left. */
export class Counter {
  readonly node = el("span", "count");

  constructor() {
    this.node.hidden = true;
  }

  show(length: number, max: number, words: (value: number) => string = formatNumber): void {
    this.node.hidden = !isNear(length, max);
    if (this.node.hidden) return;
    const used = `${words(length)} / ${words(max)}`;
    this.node.textContent = length > max ? `${TEXT.overLong} ${used}` : used;
    this.node.classList.toggle("is-full", length >= max);
  }

  hide(): void {
    this.node.hidden = true;
  }
}

/** Lets a field take no more than `max` characters, and gives what counts them. */
export function limited(input: HTMLInputElement | HTMLTextAreaElement, max: number): HTMLElement {
  const counter = new Counter();
  const count = (): void => counter.show(input.value.length, max);
  input.maxLength = max;
  input.addEventListener("input", count);
  count();
  return counter.node;
}
