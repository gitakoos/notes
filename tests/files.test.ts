import { describe, expect, it, vi } from "vitest";
import { decodeText, fileIn, freeName, isProtected, pastedName, playAgain, renamedFile, shownAs, stemLength } from "../src/pass/files";

describe("shownAs", () => {
  it("knows a picture, a document and a text by the end of the name", () => {
    expect(shownAs("Photo.JPG")).toEqual({ kind: "image", mime: "image/jpeg" });
    expect(shownAs("Lease 2026.pdf")).toEqual({ kind: "pdf", mime: "application/pdf" });
    expect(shownAs("notes.txt")).toEqual({ kind: "text", mime: "text/plain" });
  });

  it("shows a web page or a script only as text", () => {
    expect(shownAs("page.html")).toEqual({ kind: "text", mime: "text/plain" });
    expect(shownAs("run.ps1")).toEqual({ kind: "text", mime: "text/plain" });
  });

  it("does not show a program, or a file without an ending", () => {
    expect(shownAs("setup.exe")).toBeNull();
    expect(shownAs("invoice.pdf.lnk")).toBeNull();
    expect(shownAs("README")).toBeNull();
    expect(shownAs(".env")).toBeNull();
  });
});

describe("renamedFile", () => {
  it("puts the old ending back when it is missing", () => {
    expect(renamedFile("Lease", "scan0042.pdf")).toBe("Lease.pdf");
    expect(renamedFile("Lease v1.2", "scan0042.pdf")).toBe("Lease v1.2.pdf");
  });

  it("does not double the ending", () => {
    expect(renamedFile(" Lease.PDF ", "scan0042.pdf")).toBe("Lease.PDF");
  });

  it("takes any name for a file without an ending", () => {
    expect(renamedFile("notes", "README")).toBe("notes");
  });

  it("stays empty without a name", () => {
    expect(renamedFile("  ", "scan0042.pdf")).toBe("");
  });
});

it("selects the name without its ending", () => {
  expect(stemLength("scan0042.pdf")).toBe(8);
  expect(stemLength("README")).toBe(6);
});

describe("decodeText", () => {
  it("reads Unicode", () => {
    expect(decodeText(new TextEncoder().encode("árvíztűrő"))).toBe("árvíztűrő");
  });

  it("reads the older Central European code page", () => {
    expect(decodeText(new Uint8Array([0x74, 0xfb, 0x72, 0xf5]))).toBe("tűrő");
  });

  it("reads UTF-16 with its mark", () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x71, 0x01]))).toBe("ű");
  });
});

describe("isProtected", () => {
  const pdf = (text: string): Uint8Array => new TextEncoder().encode(text);

  it("finds the encryption at the end of a long PDF", () => {
    expect(isProtected(pdf(`%PDF-1.7${" ".repeat(200_000)}trailer << /Encrypt 5 0 R >>`))).toBe(true);
  });

  it("finds it at the start, where a PDF made for the web has it", () => {
    expect(isProtected(pdf(`%PDF-1.7 << /Encrypt 5 0 R >>${" ".repeat(200_000)}%%EOF`))).toBe(true);
  });

  it("lets an open PDF be", () => {
    expect(isProtected(pdf("%PDF-1.7 trailer << /Root 1 0 R >>"))).toBe(false);
  });
});

describe("the names of pasted pictures", () => {
  it("are the time they were pasted", () => {
    expect(pastedName("image/png", new Date(2026, 0, 5, 7, 8, 9))).toBe("2026-01-05 07.08.09.png");
    expect(pastedName("text/html", new Date(2026, 0, 5))).toBeNull();
  });

  it("are each taken once", () => {
    expect(freeName("a.png", [])).toBe("a.png");
    expect(freeName("a.png", ["A.png", "a 2.png"])).toBe("a 3.png");
  });

  it("have no sign that ends a link", () => {
    expect(freeName("a[1]|b.png", [])).toBe("a 1 b.png");
  });
});

describe("fileIn", () => {
  const files = [{ name: "Bed.png" }];

  it("finds a file by its name or by a path that ends in it", () => {
    expect(fileIn(files, "bed.png")).toBe(files[0]);
    expect(fileIn(files, "images/Bed.png")).toBe(files[0]);
    expect(fileIn(files, "ed.png")).toBeUndefined();
  });
});

describe("playAgain", () => {
  const media = () => Object.assign(new EventTarget(), { load: vi.fn() });

  it("loads a sound or video again after an error", () => {
    const [video, failed] = [media(), vi.fn()];
    playAgain(video, failed);
    video.dispatchEvent(new Event("error"));
    expect(video.load).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
  });

  it("gives up after the fourth error", () => {
    const [video, failed] = [media(), vi.fn()];
    playAgain(video, failed);
    video.dispatchEvent(new Event("error"));
    video.dispatchEvent(new Event("error"));
    video.dispatchEvent(new Event("error"));
    expect(failed).not.toHaveBeenCalled();
    video.dispatchEvent(new Event("error"));
    expect(video.load).toHaveBeenCalledTimes(3);
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
