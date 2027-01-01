import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveQueue } from "../src/save-queue";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("SaveQueue", () => {
  it("saves once after the quiet time, counted from the last change", async () => {
    const save = vi.fn(async () => undefined);
    const queue = new SaveQueue(save, 1000);
    queue.touch("a");
    await vi.advanceTimersByTimeAsync(900);
    queue.touch("a");
    await vi.advanceTimersByTimeAsync(900);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("saves at once when flushed, and not again later", async () => {
    const save = vi.fn(async () => undefined);
    const queue = new SaveQueue(save, 1000);
    queue.touch("a");
    await queue.flush("a");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("does not save a note that did not change", async () => {
    const save = vi.fn(async () => undefined);
    await new SaveQueue(save, 1000).flush("a");
    expect(save).not.toHaveBeenCalled();
  });

  it("waits for the running save of a note before the next one", async () => {
    const ends: (() => void)[] = [];
    const save = vi.fn(() => new Promise<void>((resolve) => ends.push(resolve)));
    const queue = new SaveQueue(save, 1000);
    queue.touch("a");
    void queue.flush("a");
    await vi.advanceTimersByTimeAsync(0);
    queue.touch("a");
    void queue.flush("a");
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    ends[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("resolves flushAll only when a save already running is done", async () => {
    let end = (): void => undefined;
    const queue = new SaveQueue(() => new Promise<void>((resolve) => (end = resolve)), 1000);
    queue.touch("a");
    void queue.flush("a");
    await vi.advanceTimersByTimeAsync(0);
    let done = false;
    void queue.flushAll().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    end();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it("does not save a forgotten note", async () => {
    const save = vi.fn(async () => undefined);
    const queue = new SaveQueue(save, 1000);
    queue.touch("a");
    queue.forget("a");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it("runs other work on a note after its save, and the next save after that", async () => {
    const order: string[] = [];
    const queue = new SaveQueue(async () => void order.push("save"), 1000);
    queue.touch("a");
    void queue.flush("a");
    void queue.after("a", async () => void order.push("move"));
    queue.touch("a");
    await queue.flush("a");
    expect(order).toEqual(["save", "move", "save"]);
  });

  it("hands on the error of other work and still saves afterwards", async () => {
    const save = vi.fn(async () => undefined);
    const queue = new SaveQueue(save, 1000);
    await expect(queue.after("a", async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    queue.touch("a");
    await queue.flush("a");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("tries a refused note again later and later, and soon after the next change", async () => {
    const save = vi.fn(async (id: string) => queue.retry(id));
    const queue: SaveQueue = new SaveQueue(save, 1000);
    queue.touch("a");
    await vi.advanceTimersByTimeAsync(1000 + 1000 + 2000 + 4000);
    expect(save).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(7900);
    expect(save).toHaveBeenCalledTimes(4);
    queue.touch("a");
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(5);
  });
});
