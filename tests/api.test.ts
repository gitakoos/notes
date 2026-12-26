import { describe, expect, it, vi } from "vitest";
import { failure, readAccount, signInFailure, OfflineError, SignedOutError } from "../src/pass/api";
import { isResting } from "../src/refusals";

describe("failure", () => {
  it("takes the line of the error", () => {
    expect(failure("noise\nError: Item not found\n\nCaused by: x").message).toBe("Item not found");
  });

  it("takes off terminal colours", () => {
    expect(failure("\u001b[31mError: no\u001b[0m").message).toBe("no");
  });

  it("knows when Proton cannot be reached", () => {
    expect(failure("Error: Error sending request for url")).toBeInstanceOf(OfflineError);
  });

  it("knows when nobody is signed in", () => {
    expect(failure("Error: This operation requires an authenticated client")).toBeInstanceOf(SignedOutError);
  });

  it("asks for a new sign-in when the key of the session is gone", () => {
    expect(failure("Error: Local encryption key not found but local data exists. Forcing logout for security.")).toBeInstanceOf(SignedOutError);
  });

  it("passes over the lines of the log", () => {
    expect(failure("2026-12-25T14:59:00Z ERROR pass/src/auth/store.rs:306: no network lock\nSomething happened").message).toBe("Something happened");
    expect(failure("WARN network: slow\nSomething happened")).not.toBeInstanceOf(OfflineError);
    expect(failure("2026-12-25T14:59:00Z  WARN pass: no lock").message).toBe("pass-cli failed");
  });

  it("takes any other error for a refusal", () => {
    const error = failure("Error: Invalid share id");
    expect(error).not.toBeInstanceOf(OfflineError);
    expect(error).not.toBeInstanceOf(SignedOutError);
  });
});

describe("signInFailure", () => {
  it("tells the reason, which stands last", () => {
    expect(signInFailure("Error: Error in web login flow\n\nCaused by:\n    0: Session fork failed\n    1: Refused by the server\n").message).toBe("Refused by the server");
  });

  it("knows when Proton cannot be reached", () => {
    expect(signInFailure("Error: Error in web login flow\n\nCaused by:\n    0: error sending request")).toBeInstanceOf(OfflineError);
  });

  it("does not take a line of the log for the reason", () => {
    expect(signInFailure("CLI access is not included in your current plan\nERROR pass/src/auth/store.rs:306: Could not lock the session storage").message).toBe("CLI access is not included in your current plan");
  });

  it("says something when the CLI did not", () => {
    expect(signInFailure("").message).toBe("pass-cli failed");
  });
});

describe("a call Proton answers with too many requests", () => {
  it("holds everything that goes by itself", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: async () => ({ ok: false, stdout: "", stderr: "Error: no\n\nCaused by:\n    Invalid status code: 429 Too Many Requests" }) } });
    expect(isResting()).toBe(false);
    await expect(readAccount()).rejects.toThrow("no");
    expect(isResting()).toBe(true);
  });
});
