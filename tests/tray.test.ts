import { beforeEach, describe, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({
  toTray: true,
  phase: "ready",
  unsaved: 0,
  givenUp: [] as { id: string; local: string }[],
  isBusy: false,
  flushAll: vi.fn(async () => undefined),
  isTransferring: false,
  hide: vi.fn(async () => undefined),
  sleep: vi.fn(async () => undefined),
  close: vi.fn(),
  leaveApp: vi.fn(),
  comeBack: vi.fn(),
  open: (_wantsNote: boolean): void => undefined,
}));
vi.mock("../src/app-store", () => ({ store: { current: app } }));
vi.mock("../src/assistant/ask", () => ({ isAnswering: () => false }));
vi.mock("../src/background", () => ({ backgroundDone: async () => undefined }));
vi.mock("../src/keeping", () => ({ keepNow: async () => true }));
vi.mock("../src/lock", () => ({ comeBack: app.comeBack, leaveApp: app.leaveApp, whenUnlocked: (run: () => void) => run() }));
vi.mock("../src/pass/api", () => ({ trayHost: { hide: app.hide, sleep: app.sleep }, onTrayOpened: (run: typeof app.open) => (app.open = run) }));
vi.mock("../src/phone", () => ({ IS_WINDOWS: true }));
vi.mock("../src/reading", () => ({ catchUp: () => undefined }));
vi.mock("../src/saving", () => ({ saves: { flushAll: app.flushAll, isBusy: () => app.isBusy } }));
vi.mock("../src/settings", () => ({ settings: () => app }));
vi.mock("../src/state", () => ({ countUnsaved: () => app.unsaved, notSentNotes: () => app.givenUp }));
vi.mock("../src/text", () => ({ TEXT: {} }));
vi.mock("../src/ui/transfer-window", () => ({ isTransferring: () => app.isTransferring }));
vi.mock("../src/waiting", () => ({ waitingQueue: { flushAll: async () => undefined, isBusy: () => false } }));
vi.mock("../src/window", () => ({ windowControls: { close: app.close } }));

import { closeWindow, watchTray } from "../src/tray";

const newNote = vi.fn();

describe("the close button", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    Object.assign(app, { toTray: true, phase: "ready", unsaved: 0, givenUp: [], isBusy: false, isTransferring: false });
    watchTray({ before: () => undefined, newNote });
  });

  it("hides the window and lets it sleep when all is saved", async () => {
    closeWindow();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.leaveApp).toHaveBeenCalledOnce();
    expect(app.sleep).toHaveBeenCalledOnce();
    expect(app.close).not.toHaveBeenCalled();
  });

  it("stays awake until what waits is in Proton", async () => {
    app.unsaved = 1;
    closeWindow();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(app.sleep).not.toHaveBeenCalled();
    app.unsaved = 0;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(app.sleep).toHaveBeenCalledOnce();
  });

  it("leaves a refused note to its own later tries", async () => {
    Object.assign(app, { unsaved: 1, givenUp: [{ id: "a", local: "failed" }], isBusy: true });
    closeWindow();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(app.flushAll).toHaveBeenCalledOnce();
    expect(app.sleep).not.toHaveBeenCalled();
  });

  it("sleeps with a note that Proton refused for good", async () => {
    Object.assign(app, { unsaved: 1, givenUp: [{ id: "a", local: "failed" }] });
    closeWindow();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.sleep).toHaveBeenCalledOnce();
  });

  it("does not fall asleep after the window came back", async () => {
    app.isTransferring = true;
    closeWindow();
    await vi.advanceTimersByTimeAsync(0);
    app.open(false);
    app.isTransferring = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(app.sleep).not.toHaveBeenCalled();
    expect(app.comeBack).toHaveBeenCalledOnce();
  });

  it("starts the note that was asked for in the tray", () => {
    app.open(true);
    expect(newNote).toHaveBeenCalledOnce();
  });

  it("ends the app when the tray is off, when nobody is signed in, or when there is no tray", async () => {
    app.toTray = false;
    closeWindow();
    Object.assign(app, { toTray: true, phase: "login" });
    closeWindow();
    app.phase = "ready";
    app.hide.mockRejectedValueOnce(new Error("no icon"));
    closeWindow();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.close).toHaveBeenCalledTimes(3);
  });
});
