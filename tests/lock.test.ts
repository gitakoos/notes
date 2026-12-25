import { beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({ kind: vi.fn(), verify: vi.fn(), checkPassword: vi.fn(), setPassword: vi.fn(), hidePreview: vi.fn() }));
vi.mock("../src/pass/api", () => ({ lockHost: host, localStore: {}, OfflineError: class extends Error {}, SignedOutError: class extends Error {} }));
vi.mock("../src/phone", () => ({ isPhone: false }));

const { store } = await import("../src/app-store");
const { Idle, unlock, whenUnlocked } = await import("../src/lock");
const { changeSettings, settings } = await import("../src/settings");

const MINUTE = 60_000;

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
