import { beforeEach, expect, test, vi } from "vitest";

const files = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(async () => undefined), setAside: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) }));
vi.mock("../src/pass/api", async (original) => ({ ...(await original<typeof import("../src/pass/api")>()), localStore: files }));

const { forgetKept, openKept } = await import("../src/keeping");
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
