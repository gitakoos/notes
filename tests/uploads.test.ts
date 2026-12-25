import { describe, expect, it } from "vitest";
import { withUpload, type Upload } from "../src/pass/uploads";

const MINUTE = 60_000;
const upload = (at: number, over: Partial<Upload> = {}): Upload => ({ at, deed: "changed", thing: "note", id: "a", name: "A", place: "Home", ...over });

describe("withUpload", () => {
  it("puts the newest first", () => {
    expect(withUpload([upload(1, { id: "b" })], upload(2)).map(({ id }) => id)).toEqual(["a", "b"]);
  });

  it("keeps one line for a note that saves itself while it is written", () => {
    expect(withUpload([upload(0)], upload(9 * MINUTE, { name: "New name" }))).toEqual([upload(9 * MINUTE, { name: "New name" })]);
  });

  it("still says that a note was made after its next save", () => {
    expect(withUpload([upload(0, { deed: "made" })], upload(MINUTE))).toEqual([upload(MINUTE, { deed: "made" })]);
  });

  it("starts a new line when the note is changed again later", () => {
    expect(withUpload([upload(0)], upload(10 * MINUTE))).toHaveLength(2);
  });

  it("never joins anything but a change", () => {
    expect(withUpload([upload(0)], upload(1, { deed: "moved" }))).toHaveLength(2);
  });

  it("drops the oldest after 200", () => {
    const full = Array.from({ length: 200 }, (_, at) => upload(200 - at, { id: String(at) }));
    const next = withUpload(full, upload(1_000));
    expect(next).toHaveLength(200);
    expect(next.at(-1)?.id).toBe("198");
  });
});
