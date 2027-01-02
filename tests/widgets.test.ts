import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../src/pass/model";

const api = vi.hoisted(() => ({
  contentWidgets: vi.fn(),
  showWidgets: vi.fn(),
  pinWidget: vi.fn(),
  localStore: {},
  lockHost: { hidePreview: vi.fn(async () => undefined) },
  OfflineError: class extends Error {},
  SignedOutError: class extends Error {},
}));
const reading = vi.hoisted(() => ({ readVault: vi.fn(), isReading: vi.fn(() => false) }));
vi.mock("../src/pass/api", () => api);
vi.mock("../src/phone", () => ({ isPhone: true }));
vi.mock("../src/reading", () => reading);

const { store } = await import("../src/app-store");
const { setLock } = await import("../src/lock");
const { changeSettings } = await import("../src/settings");
const { putNoteOn, stopWidgets, tellWidgets, watchWidgets } = await import("../src/widgets");

const note: Note = { id: "n1", itemId: "i1", shareId: "home", folderId: null, title: "Shopping", text: "- [ ] milk", fields: [], hasFiles: false, created: "2027-01-01", modified: "2027-01-01" };
const placed = { widget: 7, kind: "note", shareId: "home", noteId: "n1", isStale: false };
const withText = (text: string) => ({ home: { notes: [{ ...note, text }], folders: [] } });
const shown = () => api.showWidgets.mock.calls.at(-1)?.[0][0];

const page = { visibilityState: "visible", listeners: [] as (() => void)[], addEventListener: (_: string, run: () => void) => page.listeners.push(run) };
vi.stubGlobal("document", page);
watchWidgets();

beforeEach(async () => {
  vi.clearAllMocks();
  await stopWidgets(false);
  api.contentWidgets.mockResolvedValue({ widgets: [placed], ticks: [] });
  api.showWidgets.mockResolvedValue(undefined);
  changeSettings({ lock: false, widgetsPastLock: false });
  store.set({ phase: "ready", vaults: [{ name: "Home", shareId: "home" }], contents: withText(`- [ ] ${Math.random()}`) });
  await tellWidgets();
});

describe("the widgets", () => {
  it("hear only of what changed for them", async () => {
    await tellWidgets();
    expect(api.showWidgets).toHaveBeenCalledOnce();
    store.set({ contents: withText("- [x] milk") });
    await tellWidgets();
    expect(api.showWidgets).toHaveBeenCalledTimes(2);
    expect(shown()).toMatchObject({ widget: 7, state: "shown", lines: [{ words: "milk", isDone: true }] });
  });

  it("have only the name as soon as the lock is turned on", async () => {
    setLock(true);
    await tellWidgets();
    expect(shown()).toEqual({ widget: 7, kind: "note", state: "covered", shareId: "home", itemId: "i1", noteId: "n1", title: "Shopping" });
  });

  it("are covered too when they came after the last look at the home screen", async () => {
    api.contentWidgets.mockResolvedValue({ widgets: [placed, { ...placed, widget: 8 }], ticks: [] });
    setLock(true);
    await tellWidgets();
    expect(api.showWidgets.mock.calls.at(-1)?.[0].map(({ widget, state }: { widget: number; state: string }) => [widget, state])).toEqual([
      [7, "covered"],
      [8, "covered"],
    ]);
  });

  it("say that a note is gone only when its vault was read", async () => {
    store.set({ contents: {} });
    await tellWidgets();
    expect(api.showWidgets).toHaveBeenCalledOnce();
    store.set({ contents: { home: { notes: [], folders: [] } } });
    await tellWidgets();
    expect(shown()).toMatchObject({ state: "gone", noteId: "n1" });
  });

  it("are told again when one lost a tick", async () => {
    api.contentWidgets.mockResolvedValue({ widgets: [{ ...placed, isStale: true }], ticks: [] });
    await tellWidgets();
    expect(api.showWidgets).toHaveBeenCalledTimes(2);
  });

  it("hear nothing any more once the sign-out began", async () => {
    await stopWidgets(true);
    store.set({ contents: withText("secret") });
    await tellWidgets();
    expect(api.showWidgets).toHaveBeenCalledOnce();
  });
});

describe("a tick made on a widget", () => {
  const comeBack = (): void => page.listeners.forEach((run) => run());

  it("is taken over after the notes were read again", async () => {
    api.contentWidgets.mockResolvedValue({ widgets: [placed], ticks: [{ number: 4, shareId: "home", isSaved: true }] });
    reading.readVault.mockImplementation(async () => {
      store.set({ contents: withText("- [x] milk") });
      return true;
    });
    comeBack();
    await vi.waitFor(() => expect(api.showWidgets).toHaveBeenCalledTimes(2));
    expect(api.showWidgets).toHaveBeenLastCalledWith([expect.objectContaining({ lines: [expect.objectContaining({ isDone: true })] })], 4);
  });

  it("does not trust a reading that began before it", async () => {
    api.contentWidgets.mockResolvedValue({ widgets: [placed], ticks: [{ number: 5, shareId: "home", isSaved: true }] });
    reading.isReading.mockReturnValueOnce(true);
    reading.readVault.mockResolvedValue(true);
    comeBack();
    await vi.waitFor(() => expect(reading.readVault).toHaveBeenCalledTimes(2));
  });
});

describe("putNoteOn", () => {
  it("tells whether the lock covers the widget", async () => {
    expect(await putNoteOn(7, note)).toBe(true);
    setLock(true);
    expect(await putNoteOn(7, note)).toBe(false);
  });
});
