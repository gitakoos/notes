import { beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ stayAwake: vi.fn(async () => undefined), left: 1, afterwards: 0 }));
vi.mock("../src/pass/api", () => ({ stayAwake: phone.stayAwake }));
vi.mock("../src/phone", () => ({ isPhone: true }));
vi.mock("../src/app-store", () => ({ store: { current: { offline: false } } }));
vi.mock("../src/state", () => ({ countUnsaved: () => phone.left }));
vi.mock("../src/background", () => ({ isBusy: () => false, backgroundDone: async () => undefined }));
vi.mock("../src/keeping", () => ({ keepNow: async () => true }));
vi.mock("../src/waiting", () => ({ waitingQueue: { flushAll: async () => undefined } }));
vi.mock("../src/saving", () => ({ saves: { flushAll: async () => void (phone.left = phone.afterwards) } }));

import { saveAway } from "../src/away";

describe("leaving the app on a phone", () => {
  beforeEach(() => {
    phone.stayAwake.mockClear();
    phone.left = 1;
    phone.afterwards = 0;
    vi.stubGlobal("document", { visibilityState: "hidden" });
  });

  it("keeps it awake, then tells that all is saved", async () => {
    await saveAway();
    expect(phone.stayAwake.mock.calls).toEqual([[true], [false, true]]);
  });

  it("tells when something could not be saved", async () => {
    phone.afterwards = 1;
    await saveAway();
    expect(phone.stayAwake).toHaveBeenLastCalledWith(false, false);
  });

  it("tells nothing when the app is open again", async () => {
    vi.stubGlobal("document", { visibilityState: "visible" });
    await saveAway();
    expect(phone.stayAwake).toHaveBeenLastCalledWith(false, undefined);
  });

  it("does nothing when all is saved already", async () => {
    phone.left = 0;
    await saveAway();
    expect(phone.stayAwake).not.toHaveBeenCalled();
  });
});
