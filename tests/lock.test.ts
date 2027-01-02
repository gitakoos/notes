import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({ kind: vi.fn(), verify: vi.fn(), checkPassword: vi.fn(), setPassword: vi.fn(), hidePreview: vi.fn() }));
vi.mock("../src/pass/api", () => ({ lockHost: host, localStore: {}, OfflineError: class extends Error {}, SignedOutError: class extends Error {} }));
vi.mock("../src/phone", () => ({ isPhone: false }));

const { store } = await import("../src/app-store");
const { askOwner, comeBack, drawn, Idle, leaveApp, setLock, unlock, watchLock, whenLockChanges, whenUnlocked } = await import("../src/lock");
const { changeSettings, settings } = await import("../src/settings");

const MINUTE = 60_000;

const unlockAsOwner = async (): Promise<void> => {
  host.verify.mockResolvedValueOnce("verified");
  await unlock();
};

beforeEach(() => {
  vi.resetAllMocks();
  changeSettings({ lock: true });
  store.set({ locked: true });
});

describe("Idle", () => {
  it("is over once the minutes have passed", () => {
    let clock = 0;
    const idle = new Idle(() => clock, () => 0);
    clock = 5 * MINUTE - 1;
    expect(idle.isOver(5)).toBe(false);
    clock = 5 * MINUTE;
    expect(idle.isOver(5)).toBe(true);
  });

  it("starts again when the app is used", () => {
    let clock = 0;
    const idle = new Idle(() => clock, () => 0);
    clock = 4 * MINUTE;
    idle.used();
    clock = 8 * MINUTE;
    expect(idle.isOver(5)).toBe(false);
  });

  it("is not put off by a clock that was set back", () => {
    let [clock, steady] = [100 * MINUTE, 0];
    const idle = new Idle(() => clock, () => steady);
    [clock, steady] = [0, 6 * MINUTE];
    expect(idle.isOver(5)).toBe(true);
  });
});

describe("drawn", () => {
  it("is over after the frame that shows the change", async () => {
    const frames: (() => void)[] = [];
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
    const done = vi.fn();
    const waiting = drawn().then(done);
    frames.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).not.toHaveBeenCalled();
    frames.shift()?.();
    await waiting;
    expect(done).toHaveBeenCalledOnce();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does not wait for a window that draws nothing", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.useFakeTimers();
    const waiting = drawn();
    await vi.advanceTimersByTimeAsync(300);
    await expect(waiting).resolves.toBeUndefined();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("unlock", () => {
  it("opens for the owner", async () => {
    host.verify.mockResolvedValue("verified");
    expect(await unlock()).toBe(true);
    expect(store.current.locked).toBe(false);
  });

  it("stays locked when the owner did not answer", async () => {
    host.verify.mockResolvedValue("refused");
    expect(await unlock()).toBe(false);
    expect(store.current.locked).toBe(true);
  });

  it("stays locked when the question fails", async () => {
    host.verify.mockRejectedValue(new Error("broken"));
    await expect(unlock()).rejects.toThrow("broken");
    expect(store.current.locked).toBe(true);
  });

  it("does not take a second question while one is open", async () => {
    let answer = (_: string): void => {};
    host.verify.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const first = unlock();
    expect(await unlock()).toBe(false);
    expect(host.verify).toHaveBeenCalledOnce();
    answer("verified");
    expect(await first).toBe(true);
  });

  it("checks a typed password", async () => {
    host.checkPassword.mockResolvedValue("refused");
    expect(await unlock("wrong")).toBe(false);
    expect(host.checkPassword).toHaveBeenCalledWith("wrong");
    expect(host.verify).not.toHaveBeenCalled();
  });

  it("turns the lock off when nothing is set up to ask for any more", async () => {
    host.verify.mockResolvedValue("unavailable");
    expect(await unlock()).toBe(true);
    expect(settings().lock).toBe(false);
  });
});

describe("a question that is refused while the app is open", () => {
  const askedAfter = async (minutes: number): Promise<boolean> => {
    vi.useFakeTimers();
    host.verify.mockResolvedValueOnce("verified");
    await unlock();
    await vi.advanceTimersByTimeAsync(minutes * MINUTE);
    host.verify.mockResolvedValueOnce("refused");
    await askOwner();
    vi.useRealTimers();
    return store.current.locked;
  };

  it("does not count as using the app", async () => {
    changeSettings({ lockAfter: 5 });
    expect(await askedAfter(5)).toBe(true);
  });

  it("locks nothing before its time", async () => {
    changeSettings({ lockAfter: 5 });
    expect(await askedAfter(4)).toBe(false);
  });

  it("locks nothing when the lock comes only with minimizing", async () => {
    changeSettings({ lockAfter: 0 });
    expect(await askedAfter(60)).toBe(false);
  });
});

describe("setLock", () => {
  it("covers the widgets again and tells everyone who asked", () => {
    const [first, second] = [vi.fn(), vi.fn()];
    whenLockChanges(first);
    whenLockChanges(second);
    changeSettings({ widgetsPastLock: true });
    host.hidePreview.mockResolvedValue(undefined);
    setLock(true);
    expect(settings().widgetsPastLock).toBe(false);
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });
});

describe("the tray", () => {
  const curtain = { before: vi.fn(), cover: vi.fn(), ask: vi.fn() };
  const startOpen = (lockAfter: 0 | 5): void => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { addEventListener: () => undefined });
    vi.stubGlobal("window", {});
    watchLock(curtain);
    changeSettings({ lockAfter });
    store.set({ locked: false });
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("locks at once when the lock comes with minimizing", () => {
    startOpen(0);
    leaveApp();
    expect(store.current.locked).toBe(true);
    comeBack();
    expect(curtain.ask).toHaveBeenCalledOnce();
  });

  it("covers the note, and locks it before it is seen again when the time is over", async () => {
    startOpen(5);
    await unlockAsOwner();
    leaveApp();
    expect(curtain.cover).toHaveBeenLastCalledWith(true);
    vi.setSystemTime(Date.now() + 6 * MINUTE);
    comeBack();
    expect(store.current.locked).toBe(true);
    expect(curtain.ask).toHaveBeenCalledOnce();
  });

  it("opens without a question before its time", async () => {
    startOpen(5);
    await unlockAsOwner();
    leaveApp();
    comeBack();
    expect(store.current.locked).toBe(false);
    expect(curtain.cover).toHaveBeenLastCalledWith(false);
    expect(curtain.ask).not.toHaveBeenCalled();
  });
});

describe("whenUnlocked", () => {
  it("waits for the lock to open", async () => {
    const work = vi.fn();
    whenUnlocked(work);
    expect(work).not.toHaveBeenCalled();
    host.verify.mockResolvedValue("verified");
    await unlock();
    expect(work).toHaveBeenCalledOnce();
  });

  it("runs at once without a lock", () => {
    store.set({ locked: false });
    const work = vi.fn();
    whenUnlocked(work);
    expect(work).toHaveBeenCalledOnce();
  });
});
