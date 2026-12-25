import { describe, expect, it } from "vitest";
import { message } from "../src/app-store";
import { failure, OfflineError } from "../src/pass/api";
import { TEXT } from "../src/text";

describe("message", () => {
  it("says it when the vault can only be read", () => {
    expect(message(failure("Error: Error updating item\n\nCaused by:\n    Cannot update item due to permissions"))).toBe(TEXT.noPermission);
  });

  it("says it when the plan does not allow the file", () => {
    expect(message(failure("Error: File attachments are not allowed for this account"))).toBe(TEXT.noAttachments);
    expect(message(failure("Error: Error uploading\n\nCaused by:\n    File size exceeds the maximum allowed size of 100 bytes"))).toBe(TEXT.fileTooBig);
  });

  it("says it when Proton cannot be reached or did not answer in time", () => {
    expect(message(new OfflineError("x"))).toBe(TEXT.offline);
    expect(message(failure("Error: timed out"))).toBe(TEXT.offline);
  });

  it("says it when the sign-in is over", () => {
    expect(message(failure("Error: This operation requires an authenticated client"))).toBe(TEXT.sessionOver);
  });

  it("knows what the host refuses", () => {
    expect(message("the note is too long")).toBe(TEXT.tooLong);
    expect(message("the file is too big to show")).toBe(TEXT.tooBigToShow);
    expect(message(failure("Error: The field is not there any more"))).toBe(TEXT.fieldGone);
    expect(message("too many files")).toBe(TEXT.tooManyFiles);
  });

  it("has words for a CLI that still signs in", () => {
    expect(message("signing in")).toBe(TEXT.signingInNow);
    expect(message("the folder could not be checked")).toBe(TEXT.folderNotChecked);
  });

  it("does not show the CLI's own words for what it could not do", () => {
    expect(message(failure("Error: Error updating item"))).toBe(TEXT.oddAnswer);
    expect(message(new Error("unexpected answer"))).toBe(TEXT.oddAnswer);
  });

  it("gives anything else as it came", () => {
    expect(message(failure("Error: Something new"))).toBe("Something new");
  });
});
