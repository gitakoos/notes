import { describe, expect, it } from "vitest";
import { failure, OfflineError, SignedOutError } from "../src/pass/api";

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

  it("takes any other error for a refusal", () => {
    const error = failure("Error: Invalid share id");
    expect(error).not.toBeInstanceOf(OfflineError);
    expect(error).not.toBeInstanceOf(SignedOutError);
  });
});
