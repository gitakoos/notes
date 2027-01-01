import { describe, expect, it } from "vitest";
import lock from "../package-lock.json";
import crates from "../src-tauri/Cargo.lock?raw";
import licences from "../src/licences.json";
import { findParts, flowing, type Part } from "../src/licences";

const part = (name: string, licence: string): Part => ({ name, version: "1.0.0", licence, texts: [0] });
const parts = [part("serde", "MIT OR Apache-2.0"), part("selectors", "MPL-2.0")];

describe("findParts", () => {
  it("gives every part without a word", () => {
    expect(findParts(parts, " ")).toEqual(parts);
  });

  it("looks in the name and the licence, in any case", () => {
    expect(findParts(parts, "SER mit").map(({ name }) => name)).toEqual(["serde"]);
  });

  it("gives nothing for a word no part has", () => {
    expect(findParts(parts, "zlib")).toEqual([]);
  });
});

describe("flowing", () => {
  it("joins a line that was broken because it was full", () => {
    expect(flowing("Permission is hereby granted, free of charge, to any person\n   obtaining a copy")).toBe("Permission is hereby granted, free of charge, to any person obtaining a copy");
  });

  it("keeps short lines and the paragraphs apart", () => {
    expect(flowing("MIT License\nCopyright (c) Alex\n\nPermission")).toBe("MIT License\nCopyright (c) Alex\n\nPermission");
  });
});

describe("licences.json", () => {
  const inCrates = new Set([...crates.replaceAll("\r\n", "\n").matchAll(/^name = "(.+)"\nversion = "(.+)"$/gm)].map(([, name, version]) => `${name} ${version}`));
  const inNpm = new Set(Object.entries(lock.packages as Record<string, { version?: string }>).map(([folder, { version }]) => `${folder.split("node_modules/").at(-1)} ${version}`));

  it("has only versions that are still in the lock files", () => {
    const old = (licences.parts as Part[]).filter(({ version, within }) => version && !within).map(({ name, version }) => `${name} ${version}`).filter((key) => !inCrates.has(key) && !inNpm.has(key));
    expect(old).toEqual([]);
  });

  it("has everything the page depends on", () => {
    const names = licences.parts.map(({ name }) => name);
    expect(Object.keys(lock.packages[""].dependencies).filter((name) => !names.includes(name))).toEqual([]);
  });

  it("has a text for every part", () => {
    expect(licences.parts.filter(({ texts }) => !texts.length || texts.some((at) => !licences.texts[at]))).toEqual([]);
  });
});
