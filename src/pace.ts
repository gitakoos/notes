import type { Count } from "./transfer";

const MINUTE_MS = 60_000;
/** Before this much is known, a guess would jump about. */
const LEAST_DONE = 5;
const LEAST_MS = 15_000;

/** Guesses how long the part of a transfer that runs now still takes, from how fast it was so far; its rests do not count. */
export class Pace {
  private phase = "";
  private began = 0;
  private doneBefore = 0;
  private restedSince: number | null = null;

  rests(isResting: boolean, now = Date.now()): void {
    if (isResting) this.restedSince = now;
    else if (this.restedSince !== null) {
      this.began += now - this.restedSince;
      this.restedSince = null;
    }
  }

  /** In whole minutes, or null when it cannot tell yet or it is nearly over. */
  minutesLeft(counts: readonly Count[], now = Date.now()): number | null {
    const current = counts.find(({ done, total }) => done < total);
    if (!current) return null;
    if (current.label !== this.phase) {
      this.phase = current.label;
      this.began = now;
      this.doneBefore = current.done;
    }
    const done = current.done - this.doneBefore;
    const took = now - this.began;
    if (done < LEAST_DONE || took < LEAST_MS) return null;
    const left = Math.round(((took / done) * (current.total - current.done)) / MINUTE_MS);
    return left || null;
  }
}
