import { beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(async () => undefined), setAside: vi.fn(), clear: vi.fn(async () => undefined) }));
vi.mock("../src/pass/api", () => ({ localStore: files }));

const { changeLast, forgetLast, last, parseLast, readLast, rememberVault } = await import("../src/last");
const NOTHING = { account: null, vault: null, recentVaults: [] };

beforeEach(async () => {
  await forgetLast();
  vi.clearAllMocks();
});

describe("where the app was left", () => {
  it("comes back at the next start", async () => {
    files.read.mockResolvedValue({ whole: '{"account":"a","vault":"v","recentVaults":["v","w"]}', changes: null });
    await readLast();
    expect(last()).toEqual({ account: "a", vault: "v", recentVaults: ["v", "w"] });
  });

  it("is empty when it cannot be read", async () => {
    files.read.mockRejectedValue("the kept data could not be read");
    await readLast();
    expect(last()).toEqual(NOTHING);
  });

  it("is empty for odd values", () => {
    expect(parseLast('{"account":5,"recentVaults":"v"}')).toEqual(NOTHING);
    expect(parseLast(null)).toEqual(NOTHING);
  });

  it("goes into the encrypted store, not into the settings", async () => {
    changeLast({ account: "a" });
    rememberVault("v");
    rememberVault("w");
    rememberVault("v");
    await vi.waitFor(() => expect(files.write).toHaveBeenLastCalledWith("last", "whole", '{"account":"a","vault":"v","recentVaults":["v","w"]}'));
  });

  it("is deleted after what was still being written", async () => {
    rememberVault("v");
    await forgetLast();
    expect(files.write.mock.invocationCallOrder[0]!).toBeLessThan(files.clear.mock.invocationCallOrder[0]!);
    expect(last()).toEqual(NOTHING);
  });
});
