import { beforeEach, expect, test, vi } from "vitest";
import type { Note } from "../src/pass/model";

const files = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(async () => undefined), setAside: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) }));
const waiting = vi.hoisted(() => ({ keepOnly: vi.fn(async () => undefined) }));
vi.mock("../src/pass/api", async (original) => ({ ...(await original<typeof import("../src/pass/api")>()), localStore: files, waitingStore: waiting }));

const { store } = await import("../src/app-store");
const { forgetKept, keepNow, openKept } = await import("../src/keeping");
const { TEXT } = await import("../src/text");
const ACCOUNT = { id: "a1", name: "test" };

beforeEach(() => vi.clearAllMocks());

test("leaves the copy where it is when the keyring was not opened", async () => {
  files.read.mockRejectedValue("no keyring (it was not opened)");
  await expect(openKept(ACCOUNT)).rejects.toBe("no keyring (it was not opened)");
  expect(files.setAside).not.toHaveBeenCalled();
  expect(files.write).not.toHaveBeenCalled();
});

test("sets a damaged copy aside", async () => {
  files.read.mockRejectedValue("the kept data could not be read");
  await openKept(ACCOUNT);
  expect(files.setAside).toHaveBeenCalledWith("a1");
});

test("signing out deletes the copy even when it could not be set aside", async () => {
  files.read.mockRejectedValue("the kept data could not be read");
  files.setAside.mockRejectedValueOnce("no");
  await openKept(ACCOUNT);
  await forgetKept();
  expect(files.clear).toHaveBeenCalledWith("a1");
});

test("leaves the copy where it is when the disk did not give it", async () => {
  files.read.mockRejectedValue("the kept file did not open: busy");
  await expect(openKept(ACCOUNT)).rejects.toContain("did not open");
  expect(files.setAside).not.toHaveBeenCalled();
});

test("a hidden value leaves the whole copy once Proton has it", async () => {
  files.read.mockResolvedValue({ whole: null, changes: null });
  await openKept(ACCOUNT);
  const note: Note = { id: "n", itemId: "n", shareId: "v", folderId: null, title: "n", text: "", fields: [], hasFiles: false, created: "", modified: "" };
  const show = (over: Partial<Note>): void => store.set({ contents: { v: { folders: [], notes: [{ ...note, ...over }] } } });
  show({ waiting: [{ id: "c", kind: "field", from: null, to: { name: "Pin", kind: "hidden", value: "SECRET" } }] });
  await keepNow();
  expect(files.write).toHaveBeenLastCalledWith("a1", "whole", expect.stringContaining("SECRET"));
  show({ fields: [{ name: "Pin", kind: "hidden", value: "SECRET" }] });
  await keepNow();
  expect(files.write).toHaveBeenLastCalledWith("a1", "whole", expect.not.stringContaining("SECRET"));
});

test("a damaged copy keeps its waiting files", async () => {
  files.read.mockRejectedValue("the kept data could not be read");
  await openKept(ACCOUNT);
  expect(waiting.keepOnly).not.toHaveBeenCalled();
});

test("tells once that nothing can be kept, until it works again", async () => {
  files.read.mockResolvedValue({ whole: null, changes: null });
  await openKept(ACCOUNT);
  files.write.mockRejectedValue("There is not enough space on the disk. (os error 112)");
  store.set({ toast: null, recent: ["a"] });
  await keepNow();
  expect(store.current.toast?.text).toContain(TEXT.diskFull);
  store.set({ toast: null, recent: ["b"] });
  await keepNow();
  expect(store.current.toast).toBeNull();
  files.write.mockResolvedValue(undefined);
});
