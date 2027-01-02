const MAX_RETRY_MS = 30 * 60_000;

/**
 * When changed notes are saved: after a quiet time, or at once when asked. A refused one goes again later and later. Saves of one note never overlap, so an
 * earlier text cannot arrive after a later one.
 */
export class SaveQueue {
  private readonly waiting = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly tries = new Map<string, number>();
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    private readonly save: (id: string) => Promise<void>,
    private readonly idleMs: number,
  ) {}

  /** The note changed: saves it after the quiet time, which starts again with every change. */
  touch(id: string): void {
    this.tries.delete(id);
    this.wait(id, this.idleMs);
  }

  /** Saving failed: tries again, after twice as long as the last time. */
  retry(id: string): void {
    const tries = this.tries.get(id) ?? 0;
    this.tries.set(id, tries + 1);
    this.wait(id, Math.min(this.idleMs * 2 ** tries, MAX_RETRY_MS));
  }

  private wait(id: string, time: number): void {
    clearTimeout(this.waiting.get(id));
    this.waiting.set(id, setTimeout(() => void this.flush(id), time));
  }

  /** Whether a save of the note is on its way or comes later. */
  isBusy(id: string): boolean {
    return this.waiting.has(id) || this.running.has(id);
  }

  /** Saves the note now if it waits, and resolves when nothing of it is on its way. */
  flush(id: string): Promise<void> {
    if (!this.waiting.has(id)) return this.running.get(id) ?? Promise.resolve();
    this.forget(id);
    return this.after(id, () => this.save(id));
  }

  /** Runs something else on a note when nothing of it is on its way, and holds its saves until that is done. */
  after<T>(id: string, work: () => Promise<T>): Promise<T> {
    const result = (this.running.get(id) ?? Promise.resolve()).then(work);
    const done = result.then(
      () => undefined,
      () => undefined,
    );
    this.running.set(id, done);
    void done.then(() => {
      if (this.running.get(id) === done) this.running.delete(id);
    });
    return result;
  }

  async flushAll(): Promise<void> {
    await Promise.all([...new Set([...this.waiting.keys(), ...this.running.keys()])].map((id) => this.flush(id)));
  }

  /** Drops the waiting save of a note. */
  forget(id: string): void {
    clearTimeout(this.waiting.get(id));
    this.waiting.delete(id);
  }
}
