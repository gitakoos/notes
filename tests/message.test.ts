import { describe, expect, it } from "vitest";
import { message } from "../src/app-store";
import { failure, OfflineError, signInFailure } from "../src/pass/api";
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

  it("has words for a CLI that still signs in or is not in the plan", () => {
    expect(message(signInFailure("CLI access is not included in your current plan"))).toBe(TEXT.notInPlan);
    expect(message(signInFailure("Too many incorrect extra password attempts\nMake sure the password you entered is the right one.\nError: Error in extra password flow"))).toBe(TEXT.extraPasswordFailed);
    expect(message("signing in")).toBe(TEXT.signingInNow);
    expect(message("the folder could not be checked")).toBe(TEXT.folderNotChecked);
  });

  it("does not show the CLI's own words for what it could not do", () => {
    expect(message(failure("Error: Error updating item"))).toBe(TEXT.oddAnswer);
    expect(message(new Error("unexpected answer"))).toBe(TEXT.oddAnswer);
  });

  it("gives Proton's own reason for a refusal it has no words for", () => {
    const refused = (reason: string): string => `2027-01-01T00:07:18Z  WARN pass/src/utils.rs:37: Proton says: The network is closed\nError: Error updating item\n\nCaused by:\n    Could not perform operation. Reason: ${reason}`;
    expect(message(failure(refused("NotAllowed (400 Bad Request)")))).toBe(`${TEXT.refused} The network is closed`);
    expect(message(failure(refused("PermissionDenied (422 Unprocessable Entity)")))).toBe(TEXT.noPermission);
  });

  it("says that Proton got too many requests, however the CLI tells it", () => {
    expect(message(failure("Error: Error updating item\n\nCaused by:\n    Invalid status code: 429 Too Many Requests"))).toBe(TEXT.tooMany);
    expect(message(failure("Error: Error updating item\n\nCaused by:\n    Could not perform operation. Reason: Banned (422 Unprocessable Entity)"))).toBe(TEXT.tooMany);
  });

  it("says what the plan or the organization does not allow", () => {
    expect(message(failure("Error: error creating vault\n\nCaused by:\n    Cannot create a new vault (10/10)"))).toBe(TEXT.noMoreVaults);
    expect(message(failure("Error: error creating vault\n\nCaused by:\n    Your organization does not allow you to create new vaults"))).toBe(TEXT.vaultsByAdmin);
    expect(message(failure("Error: Error creating folder\n\nCaused by:\n    Your plan does not include creating this type of item"))).toBe(TEXT.noFolders);
  });

  it("tells a full disk from another problem of the disk", () => {
    expect(message("the file could not be written: No space left on device (os error 28)")).toBe(TEXT.diskFull);
    expect(message("Access is denied. (os error 5)")).toBe(TEXT.diskError);
  });

  it("does not take the name of a file for a lost connection", () => {
    expect(message(failure("Error: Cannot open file C:\\Network\\dns.png"))).toBe(TEXT.fileNotRead);
  });

  it("gives what the CLI says in no other words than its own, and what the app says as it came", () => {
    expect(message(failure("Error: Something new"))).toBe(TEXT.oddAnswer);
    expect(message(new Error("Something new"))).toBe("Something new");
  });
});
