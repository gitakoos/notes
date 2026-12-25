import { describe, expect, it } from "vitest";
import { choicesFor } from "../src/ui/link-picker";

describe("the notes offered for a link", () => {
  it("has those that start with what is typed first", () => {
    expect(choicesFor(["Old lease", "Lease", "Paint"], "le")).toEqual(["Lease", "Old lease"]);
  });

  it("offers every note before something is typed, each name once", () => {
    expect(choicesFor(["Lease", "Lease", "Paint", ""], "")).toEqual(["Lease", "Paint"]);
  });
});
