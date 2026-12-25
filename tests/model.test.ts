import { describe, expect, it } from "vitest";
import { isChangeable, isFreeName, isRemakeable, parseAttachments, parseCreatedId, parseReading, parseVaults, unopenedIn } from "../src/pass/model";

const parseNotes = (json: string) => parseReading(json, "").notes;
const parseFolders = (json: string) => parseReading(json, "").folders;

const item = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  share_id: "s1",
  vault_id: "v1",
  state: "Active",
  create_time: "2026-12-01 10:00:00",
  modify_time: "2026-12-02 10:00:00",
  content: { title: "Cím", note: "szöveg", extra_fields: [] },
  ...over,
});

describe("parseVaults", () => {
  it("lists the vaults by name", () => {
    const json = JSON.stringify({ vaults: [{ name: "Zöld", vault_id: "v2", share_id: "s2" }, { name: "Alma", vault_id: "v1", share_id: "s1" }] });
    expect(parseVaults(json)).toEqual([
      { name: "Alma", shareId: "s1" },
      { name: "Zöld", shareId: "s2" },
    ]);
  });

  it("skips an entry without a share id", () => {
    expect(parseVaults(JSON.stringify({ vaults: [{ name: "x" }] }))).toEqual([]);
  });

  it("does not take an output without a list for an account without vaults", () => {
    expect(() => parseVaults("{}")).toThrow("unexpected answer");
  });
});

describe("the notes of a reading", () => {
  it("reads the title, text and dates", () => {
    const [note] = parseNotes(JSON.stringify({ items: [item()] }));
    expect(note).toEqual({ id: "i1", itemId: "i1", shareId: "s1", folderId: null, title: "Cím", text: "szöveg", fields: [], hasFiles: false, created: "2026-12-01 10:00:00", modified: "2026-12-02 10:00:00" });
  });

  it("leaves out trashed notes", () => {
    expect(parseNotes(JSON.stringify({ items: [item({ state: "Trashed" })] }))).toEqual([]);
  });

  it("puts the newest modified note first", () => {
    const json = JSON.stringify({ items: [item({ id: "old", modify_time: "2026-01-01 00:00:00" }), item({ id: "new", modify_time: "2026-12-31 00:00:00" })] });
    expect(parseNotes(json).map((n) => n.id)).toEqual(["new", "old"]);
  });

  it("keeps the extra fields of every kind and drops the empty ones", () => {
    const fields = [
      { name: "Forrás", content: { Text: "könyv" } },
      { name: "Üres", content: { Text: "" } },
      { name: "Rejtett", content: { Hidden: "x" } },
      { name: "Kód", content: { Totp: "otpauth://abc" } },
      { name: "Más", content: { Valami: "y" } },
    ];
    const [note] = parseNotes(JSON.stringify({ items: [item({ content: { title: "t", note: "n", extra_fields: fields } })] }));
    expect(note?.fields).toEqual([
      { name: "Forrás", kind: "text", value: "könyv" },
      { name: "Rejtett", kind: "hidden", value: "x" },
      { name: "Kód", kind: "totp", value: "otpauth://abc" },
    ]);
  });

  it("reads Windows line ends as plain ones, as a text field gives them", () => {
    expect(parseNotes(JSON.stringify({ items: [item({ content: { title: "t", note: "a\r\nb" } })] }))[0]?.text).toBe("a\nb");
  });

  it("copes with a note that has no text", () => {
    const [note] = parseNotes(JSON.stringify({ items: [item({ content: { title: "t", note: null } })] }));
    expect(note?.text).toBe("");
  });

  it("reads the folder a note is in", () => {
    expect(parseNotes(JSON.stringify({ items: [item({ folder_id: "f1" })] }))[0]?.folderId).toBe("f1");
  });
});

describe("parseAttachments", () => {
  it("lists the files of an item with their name, type and size", () => {
    const json = JSON.stringify({ attachments: [{ id: "a1", size: 1234, content: { name: "kep.png", mime_type: "image/png" } }] });
    expect(parseAttachments(json)).toEqual([{ id: "a1", name: "kep.png", mime: "image/png", size: 1234 }]);
  });

  it("gives an empty list for an item without files", () => {
    expect(parseAttachments(JSON.stringify({ attachments: [] }))).toEqual([]);
    expect(parseAttachments("{}")).toEqual([]);
  });

  it("falls back to the id when a file has no name", () => {
    expect(parseAttachments(JSON.stringify({ attachments: [{ id: "a2", size: 1, content: {} }] }))[0]?.name).toBe("a2");
  });
});

describe("a note's files flag", () => {
  it("is set when the CLI marks the item as having files", () => {
    const base = { id: "i", share_id: "s", state: "Active", create_time: "", modify_time: "", content: { title: "t", note: "" } };
    const [withFiles, without] = parseNotes(JSON.stringify({ items: [{ ...base, flags: ["ItemHasFiles", "ItemHasHadFiles"] }, { ...base, id: "j", flags: [] }] }));
    expect(withFiles?.hasFiles).toBe(true);
    expect(without?.hasFiles).toBe(false);
  });
});

describe("the folders of a reading", () => {
  it("reads the folders of a vault by name, with the folder they are in", () => {
    const folders = [
      { folder_id: "f2", folder_name: "Systemd", parent_id: "f1" },
      { folder_id: "f1", folder_name: "Linux", parent_id: null },
    ];
    expect(parseFolders(JSON.stringify({ items: [], folders }))).toEqual([
      { id: "f1", name: "Linux", parentId: null },
      { id: "f2", name: "Systemd", parentId: "f1" },
    ]);
  });

  it("tells folders that could not be listed from no folders", () => {
    expect(parseFolders(JSON.stringify({ items: [] }))).toBeNull();
    expect(parseFolders(JSON.stringify({ items: [], folders: [] }))).toEqual([]);
  });
});

describe("what the CLI left out of a list", () => {
  it("is found in its complaints, whether a note, a folder or a vault", () => {
    const complaints = [
      "2026-12-25T10:00:00Z ERROR pass/src/item/open.rs:259: Error getting item key for item abcDEF_123-x==: no key",
      "2026-12-25T10:00:00Z  WARN pass/src/folder/list.rs:355: Error opening folder folder-12345: no key. Skipping.",
      "2026-12-25T10:00:00Z  WARN pass/src/folder/list.rs:95: Found dangling folder [folder_id=dangling-1] [missing_parent_id=x]",
      "2026-12-25T10:00:00Z ERROR pass/src/vault/list.rs:84: Error opening share share-12345: no key",
    ];
    expect([...unopenedIn(complaints.join("\n"))]).toEqual(["abcDEF_123-x==", "folder-12345", "dangling-1", "share-12345"]);
  });

  it("is nothing without complaints", () => {
    expect(unopenedIn("").size).toBe(0);
  });

  it("makes an answer without its items an error, not an empty vault", () => {
    expect(() => parseReading("{}", "")).toThrow("unexpected answer");
  });
});

describe("parseCreatedId", () => {
  it("takes the id the CLI prints", () => {
    expect(parseCreatedId("Qk3x9aBcDeFgHiJkLmNoPqRs_-==\r\n")).toBe("Qk3x9aBcDeFgHiJkLmNoPqRs_-==");
  });

  it("gives null for a sentence and for no output", () => {
    expect(parseCreatedId("Item created successfully")).toBeNull();
    expect(parseCreatedId("")).toBeNull();
  });
});

describe("extra fields", () => {
  const door = { name: "Door code", kind: "hidden", value: "1" } as const;
  const code = { name: "Router", kind: "totp", value: "JBSWY3DPEHPK3PXP" } as const;

  it("have names of their own", () => {
    expect(isFreeName("PIN", [door])).toBe(true);
    expect(isFreeName(" door CODE ", [door])).toBe(false);
    expect(isFreeName("Title", [])).toBe(false);
    expect(isFreeName("a=b", [])).toBe(false);
  });

  it("can be changed when the CLI finds them by their name", () => {
    expect(isChangeable(door, [door, code])).toBe(true);
    expect(isChangeable(code, [door, code])).toBe(false);
    expect(isChangeable(door, [door, { ...door }])).toBe(false);
    expect(isChangeable({ ...door, name: "note" }, [])).toBe(false);
    expect(isChangeable({ ...door, name: "Door " }, [])).toBe(false);
  });
});

describe("isRemakeable", () => {
  it("is not when the note has files or a date, which a new note cannot get", () => {
    expect(isRemakeable({ fields: [{ name: "Code", kind: "totp", value: "x" }] })).toBe(true);
    expect(isRemakeable({ fields: [{ name: "Born", kind: "timestamp", value: "5" }] })).toBe(false);
  });
});

describe("the name of an attached file", () => {
  it("loses the marks that would show its ending backwards", () => {
    const json = JSON.stringify({ attachments: [{ id: "f", size: 1, content: { name: "bill\u202efdp.exe" } }] });
    expect(parseAttachments(json)[0]?.name).toBe("billfdp.exe");
  });
});
