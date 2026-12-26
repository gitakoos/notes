import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../src/pass/model";

const api = vi.hoisted(() => ({
  listVaults: vi.fn(),
  readAccount: vi.fn(),
  readContent: vi.fn(),
  readNote: vi.fn(),
  updateNote: vi.fn(),
  localStore: { read: vi.fn(async () => ({ whole: null, changes: null })), write: vi.fn(async () => undefined), setAside: vi.fn(), clear: vi.fn() },
  waitingStore: { keepOnly: vi.fn(async () => undefined) },
  OfflineError: class OfflineError extends Error {},
  SignedOutError: class SignedOutError extends Error {},
}));
vi.mock("../src/pass/api", () => api);
vi.mock("../src/phone", () => ({ isPhone: false }));

const note = (id: string, over: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "v0", folderId: null, title: id, text: "", fields: [], hasFiles: false, created: "", modified: "", ...over });
const VAULTS = ["v0", "v1", "v2", "v3", "v4"].map((shareId) => ({ name: shareId, shareId }));
const NONE: ReadonlySet<string> = new Set();
const HOUR = 60 * 60_000;

/** The app as it is after a start: every test gets its own. */
async function fresh() {
  vi.resetModules();
  const { store } = await import("../src/app-store");
  return { store, ...(await import("../src/reading")) };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.readAccount.mockResolvedValue({ id: "a", name: "a" });
  api.listVaults.mockResolvedValue({ vaults: VAULTS, unopened: NONE });
  api.readContent.mockImplementation(async (shareId: string) => ({ notes: [note(`${shareId}-n`, { shareId })], folders: [], unopened: NONE }));
  api.readNote.mockResolvedValue(note("v0-n"));
});

describe("how often Proton is asked", () => {
  it("reads every vault once at the first start, a few at the same time", async () => {
    let [now, most] = [0, 0];
    api.readContent.mockImplementation(async () => {
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 2));
      now--;
      return { notes: [], folders: [], unopened: NONE };
    });
    const { connect } = await fresh();
    await connect();
    expect(api.readContent.mock.calls.map(([shareId]) => shareId).sort()).toEqual(["v0", "v1", "v2", "v3", "v4"]);
    expect(most).toBe(3);
  });

  it("reads at a start only the vaults not read for an hour", async () => {
    const { connect, store } = await fresh();
    const contents = Object.fromEntries(VAULTS.map(({ shareId }) => [shareId, { notes: [], folders: [] }]));
    const now = Date.now();
    store.set({ account: { id: "a", name: "a" }, vaults: VAULTS, contents, readAt: { v0: now - 1000, v1: now - 2 * HOUR, v2: now - 1000, v3: now + HOUR } });
    await connect();
    expect(api.readContent.mock.calls.map(([shareId]) => shareId).sort()).toEqual(["v1", "v3", "v4"]);
  });

  it("does not read a vault again that was just read", async () => {
    const { readIfOld } = await fresh();
    await readIfOld("v0");
    await readIfOld("v0");
    expect(api.readContent).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when the app comes back soon", async () => {
    const { catchUp, connect } = await fresh();
    await connect();
    api.readAccount.mockClear();
    catchUp();
    expect(api.readAccount).not.toHaveBeenCalled();
  });
});

describe("a reading that is not whole", () => {
  it("keeps the folders when the CLI could not list them", async () => {
    const { readVault, store } = await fresh();
    const folders = [{ id: "f", name: "F", parentId: null }];
    store.set({ vaults: VAULTS, contents: { v0: { notes: [], folders } } });
    api.readContent.mockResolvedValue({ notes: [], folders: null, unopened: NONE });
    await readVault("v0");
    expect(store.current.contents.v0!.folders).toBe(folders);
  });

  it("keeps a vault the CLI could not open, with its notes", async () => {
    const { connect, store } = await fresh();
    store.set({ account: { id: "a", name: "a" }, vaults: VAULTS, contents: { v4: { notes: [note("n")], folders: [] } } });
    api.listVaults.mockResolvedValue({ vaults: VAULTS.slice(0, 4), unopened: new Set(["v4"]) });
    api.readContent.mockResolvedValue({ notes: [note("n")], folders: [], unopened: NONE });
    await connect();
    expect(store.current.vaults).toHaveLength(5);
    expect(store.current.contents.v4!.notes).toHaveLength(1);
  });

  it("leaves everything as it was when nothing changed", async () => {
    const { readVault, store } = await fresh();
    await readVault("v0");
    const { contents } = store.current;
    await readVault("v0");
    expect(store.current.contents).toBe(contents);
  });
});

describe("after a time without a connection", () => {
  const dirty = note("n", { local: "dirty" });
  const whole = { notes: [note("n")], folders: [], unopened: NONE };
  const unsaved = async () => {
    vi.stubGlobal("window", { addEventListener: vi.fn() });
    const app = await fresh();
    app.watchConnection();
    api.readContent.mockResolvedValue(whole);
    api.listVaults.mockResolvedValue({ vaults: VAULTS.slice(0, 1), unopened: NONE });
    api.readNote.mockResolvedValue(note("n"));
    app.store.set({ phase: "ready", account: { id: "a", name: "a" }, vaults: VAULTS.slice(0, 1), contents: { v0: { notes: [dirty], folders: [] } }, readAt: { v0: Date.now() } });
    return app;
  };

  it("saves what waited when a reading gets through", async () => {
    const { readVault, store } = await unsaved();
    store.set({ offline: true });
    await readVault("v0");
    await vi.waitFor(() => expect(api.updateNote).toHaveBeenCalledOnce());
  });

  it("saves what waited also when the vaults cannot be listed", async () => {
    const { connect, store } = await unsaved();
    store.set({ offline: true });
    api.listVaults.mockRejectedValue(new Error("refused"));
    await connect();
    await vi.waitFor(() => expect(api.updateNote).toHaveBeenCalledOnce());
  });
});

describe("after too many requests", () => {
  it("reads no other vault until the rest is over", async () => {
    const { connect } = await fresh();
    const { rest } = await import("../src/refusals");
    api.readContent.mockImplementationOnce(async () => {
      rest();
      throw new Error("429 Too Many Requests");
    });
    await connect();
    expect(api.readContent.mock.calls.length).toBeLessThan(VAULTS.length);
  });

  it("goes on by itself when the rest is over", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { addEventListener: vi.fn() });
    const { store, watchConnection } = await fresh();
    const { rest } = await import("../src/refusals");
    watchConnection();
    store.set({ phase: "ready", account: { id: "a", name: "a" }, vaults: VAULTS.slice(0, 1), contents: {} });
    api.listVaults.mockResolvedValue({ vaults: VAULTS.slice(0, 1), unopened: NONE });
    rest();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(api.readContent).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(api.readContent).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

describe("a vault that cannot be read in the background", () => {
  it("is named", async () => {
    api.readContent.mockImplementation(async (shareId: string) => {
      if (shareId === "v3") throw new Error("refused");
      return { notes: [], folders: [], unopened: NONE };
    });
    const { connect, store } = await fresh();
    const { TEXT } = await import("../src/text");
    await connect();
    expect(store.current.toast).toMatchObject({ kind: "error", text: `${TEXT.vaultsUnread} v3` });
  });
});

describe("other items beside the notes", () => {
  const wifi = note("w", { kind: "wifi" });

  it("do not come back when they are turned off while they are read", async () => {
    let answer = (_: unknown): void => undefined;
    const { showKinds, readIfOld, store } = await fresh();
    store.set({ vaults: VAULTS.slice(0, 1), contents: { v0: { notes: [], folders: [] } } });
    const { changeSettings } = await import("../src/settings");
    changeSettings({ kinds: ["wifi"] });
    api.readContent.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const reading = readIfOld("v0");
    showKinds([]);
    answer({ notes: [note("n"), wifi], folders: [], unopened: NONE });
    await reading;
    expect(api.readContent).toHaveBeenCalledWith("v0", ["wifi"]);
    expect(store.current.contents.v0?.notes.map(({ id }) => id)).toEqual(["n"]);
  });

  it("go at once when they are turned off, but not what Proton does not have", async () => {
    const { showKinds, store } = await fresh();
    const { changeSettings } = await import("../src/settings");
    changeSettings({ kinds: ["wifi"] });
    store.set({ contents: { v0: { notes: [note("n"), wifi, { ...wifi, id: "x", local: "dirty" }], folders: [] } } });
    showKinds([]);
    expect(store.current.contents.v0?.notes.map(({ id }) => id)).toEqual(["n", "x"]);
  });
});
