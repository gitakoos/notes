import { describe, expect, it } from "vitest";
import { stageOf } from "../src/state";

const account = { id: "a", name: "a@example.com" };

describe("stageOf", () => {
  it("waits for Proton until the account is known, then for the vaults", () => {
    expect(stageOf({ phase: "loading", signingIn: null, account: null })).toBe("proton");
    expect(stageOf({ phase: "loading", signingIn: null, account })).toBe("vaults");
  });

  it("asks for a sign-in again when the session of a known account is over", () => {
    expect(stageOf({ phase: "login", signingIn: null, account })).toBe("sign-in");
  });

  it("waits for the browser, and for the vaults once it is done", () => {
    expect(stageOf({ phase: "login", signingIn: "browser", account: null })).toBe("browser");
    expect(stageOf({ phase: "login", signingIn: "done", account: null })).toBe("vaults");
  });

  it("shows what went wrong", () => {
    expect(stageOf({ phase: "error", signingIn: null, account: null })).toBe("error");
  });
});
