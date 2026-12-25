import { describe, expect, it } from "vitest";
import { failure, signInFailure, OfflineError, SignedOutError } from "../src/pass/api";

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

  it("says something when the CLI did not", () => {
    expect(signInFailure("").message).toBe("pass-cli failed");
  });
});
