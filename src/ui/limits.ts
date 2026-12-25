import { TEXT } from "../text";
import { button } from "./dom";

/** Tells whether a part of the window has something new to show since it was last asked; after `forget` it has. */
export class Seen {
  private last: readonly unknown[] | null = null;

  isNew(parts: readonly unknown[]): boolean {
    const isSame = this.last?.every((part, at) => part === parts[at]) ?? false;
    this.last = parts;
    return !isSame;
  }

  forget(): void {
    this.last = null;
  }
}

/** Long lists show their first part, and more of it when asked. */
export class Limits {
  private readonly shown = new Map<string, number>();

  constructor(
    private readonly step: number,
    private readonly redraw: () => void,
  ) {}

  /** The rows of a list to show; the one at `must` is always among them. */
  rows<T>(key: string, items: readonly T[], row: (item: T) => HTMLElement | HTMLElement[], must = -1): HTMLElement[] {
    const limit = Math.max(this.shown.get(key) ?? this.step, must + 1);
    const left = items.length - limit;
    const rows = items.slice(0, limit).flatMap(row);
    if (left > 0) {
      rows.push(
        button("more-row", `${TEXT.showMore} (${left})`, () => {
          this.shown.set(key, limit + this.step);
          this.redraw();
        }),
      );
    }
    return rows;
  }
}
