import { describe, expect, it } from "vitest";
import { decodeText, isProtected, renamedFile, shownAs, stemLength } from "../src/pass/files";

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
