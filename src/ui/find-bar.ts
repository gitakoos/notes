import { ICONS } from "../icons";
import type { Range } from "../pass/search";
import { TEXT } from "../text";
import { el, iconButton, takeWordsAsTyped } from "./dom";

/** The text that is looked through. */
export interface Searched {
  /** Every place of a phrase in the text as it is now. */
  placesOf(phrase: string): Range[];
  /** Marks these places and brings the current one into view. */
  showFound(places: readonly Range[], current: number): void;
}

/** The search in the open note on a phone, in the place of the path: the word, which of its places is shown, and the steps between them. */
export class FindBar {
  readonly node: HTMLElement;
  private readonly input = el("input", "find-input");
  private readonly count = el("span", "find-count");
  private readonly steps: HTMLButtonElement[];
  private current = 0;

  constructor(
    private readonly note: Searched,
    close: () => void,
  ) {
    this.input.type = "search";
    this.input.placeholder = TEXT.search;
    takeWordsAsTyped(this.input);
    this.input.enterKeyHint = "search";
    this.input.setAttribute("aria-label", TEXT.searchNote);
    this.count.setAttribute("role", "status");
    this.steps = [this.stepButton(TEXT.previous, ICONS.chevronUp, -1), this.stepButton(TEXT.next, ICONS.chevronDown, 1)];
    this.input.addEventListener("input", () => {
      this.current = 0;
      this.show(0);
    });
    this.input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.step(event.shiftKey ? -1 : 1);
    });
    this.node = el("search", "find-bar", [iconButton(TEXT.close, ICONS.close, close), this.input, this.count, ...this.steps]);
    this.show(0);
  }

  focus(): void {
    this.input.focus();
  }

  end(): void {
    this.note.showFound([], 0);
    this.node.remove();
  }

  private stepButton(label: string, glyph: string, by: number): HTMLButtonElement {
    return iconButton(label, glyph, () => this.step(by));
  }

  /** Goes to another place; the keyboard goes away, so more of the note is seen. */
  private step(by: number): void {
    this.input.blur();
    this.show(by);
  }

  private show(by: number): void {
    const places = this.note.placesOf(this.input.value);
    this.current = places.length ? (this.current + by + places.length) % places.length : 0;
    this.note.showFound(places, this.current);
    this.count.textContent = this.input.value.trim() ? `${places.length ? this.current + 1 : 0}/${places.length}` : "";
    for (const step of this.steps) step.disabled = places.length < 2;
  }
}
