import { describe, expect, it } from "vitest";
import { isFreeName, freeName, isSection, type ExtraField, parseAttachments, parseCreatedId, parseHistory, parseImported, parseNote, parseReading, parseVaults, unopenedIn } from "../src/pass/model";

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

  it("tells what a vault shared by somebody else can be used for, and drops a word it does not know", () => {
    const vaults = [{ name: "A", share_id: "a", access: "view" }, { name: "B", share_id: "b", access: "edit" }, { name: "C", share_id: "c", access: "all" }];
    expect(parseVaults(JSON.stringify({ vaults }))).toEqual([{ name: "A", shareId: "a", access: "view" }, { name: "B", shareId: "b", access: "edit" }, { name: "C", shareId: "c" }]);
  });

  it("takes the icon and colour chosen in Proton Pass, and nothing that is not a number from 1", () => {
    const vaults = [{ name: "A", share_id: "a", icon: 30, color: 10 }, { name: "B", share_id: "b", icon: 0, color: "red" }];
    expect(parseVaults(JSON.stringify({ vaults }))).toEqual([{ name: "A", shareId: "a", icon: 30, color: 10 }, { name: "B", shareId: "b" }]);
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

  it("reads one from the trash only when that is wanted", () => {
    const answer = JSON.stringify({ item: item({ state: "Trashed" }) });
    expect(parseNote(answer)).toBeNull();
    expect(parseNote(answer, true)).toMatchObject({ itemId: "i1", title: "Cím" });
  });

  it("puts the newest modified note first", () => {
    const json = JSON.stringify({ items: [item({ id: "old", modify_time: "2026-01-01 00:00:00" }), item({ id: "new", modify_time: "2026-12-31 00:00:00" })] });
    expect(parseNotes(json).map((n) => n.id)).toEqual(["new", "old"]);
  });

  it("keeps the extra fields of every kind it knows, and knows the empty ones", () => {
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
      { name: "Üres", kind: "text", value: "", isEmpty: true },
      { name: "Rejtett", kind: "hidden", value: "x" },
      { name: "Kód", kind: "totp", value: "otpauth://abc" },
    ]);
  });

  it("reads a date, and one that was not filled in as empty", () => {
    const fields = [{ name: "Expiry", content: { Timestamp: 1830297600 } }, { name: "Start", content: { Timestamp: 0 } }];
    const [note] = parseNotes(JSON.stringify({ items: [item({ content: { title: "t", note: "", extra_fields: fields } })] }));
    expect(note?.fields).toEqual([
      { name: "Expiry", kind: "timestamp", value: "1830297600" },
      { name: "Start", kind: "timestamp", value: "0", isEmpty: true },
    ]);
  });

  it("reads a custom item with its sections", () => {
    const content = { title: "API", note: "", content: { Custom: { sections: [{ section_name: "Live", section_fields: [{ name: "Key", content: { Hidden: "k" } }] }] } }, extra_fields: [{ name: "Scope", content: { Text: "read" } }] };
    const [note] = parseNotes(JSON.stringify({ items: [item({ content })] }));
    expect(note?.kind).toBe("custom");
    expect(note?.fields).toEqual([
      { name: "Key", kind: "hidden", value: "k", place: "s0", section: "Live" },
      { name: "Scope", kind: "text", value: "read" },
    ]);
  });

  it("reads the fixed fields of an SSH key and a network, the empty ones too", () => {
    const read = (content: unknown) => parseNotes(JSON.stringify({ items: [item({ content: { title: "t", note: "", content, extra_fields: [] } })] }))[0];
    expect(read({ SshKey: { public_key: "", private_key: "secret", sections: [] } })?.fields).toEqual([
      { name: "public-key", kind: "text", value: "", place: "public-key", isEmpty: true },
      { name: "private-key", kind: "hidden", value: "secret", place: "private-key" },
    ]);
    expect(read({ Wifi: { ssid: "home", password: "p", security: "WPA2", sections: [] } })?.fields.map(({ place, kind, value }) => [place, kind, value])).toEqual([
      ["ssid", "text", "home"],
      ["password", "hidden", "p"],
      ["security", "text", "WPA2"],
    ]);
    expect(read({ Wifi: { ssid: "home", password: "p", security: "UnspecifiedWifiSecurity", sections: [] } })?.fields).toHaveLength(2);
  });

  it("does not give a note a kind", () => {
    expect(parseNotes(JSON.stringify({ items: [item({ content: { title: "t", note: "", content: { Note: null } } })] }))[0]).not.toHaveProperty("kind");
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

  it("have names of their own", () => {
    expect(isFreeName("PIN", [door])).toBe(true);
    expect(isFreeName(" door CODE ", [door])).toBe(false);
    expect(isFreeName("a=b", [])).toBe(true);
  });
});

describe("a section of a note", () => {
  const field = (value: string, over: Partial<ExtraField> = {}): ExtraField => ({ name: "Text", kind: "text", value, ...over });

  it("is every text field of a note, a short and an empty one too", () => {
    expect(isSection(field("12"), {})).toBe(true);
    expect(isSection(field("", { isEmpty: true }), {})).toBe(true);
  });

  it("is never a hidden value, a date or a fixed field", () => {
    expect(isSection(field("12", { kind: "hidden" }), {})).toBe(false);
    expect(isSection(field("12", { kind: "timestamp" }), {})).toBe(false);
    expect(isSection(field("a".repeat(200), { place: "public-key" }), { kind: "ssh-key" })).toBe(false);
  });

  it("is in another item only a text of more than eighty characters or with lines", () => {
    expect(isSection(field("a".repeat(80)), { kind: "custom" })).toBe(false);
    expect(isSection(field("one\n"), { kind: "custom" })).toBe(false);
    expect(isSection(field("a".repeat(81)), { kind: "custom" })).toBe(true);
    expect(isSection(field("one\ntwo"), { kind: "custom" })).toBe(true);
  });
});

describe("a free name", () => {
  const named = (name: string): ExtraField => ({ name, kind: "text", value: "" });

  it("is the wanted one when nothing has it", () => {
    expect(freeName("Section", [named("Other")])).toBe("Section");
  });

  it("gets the first free number otherwise", () => {
    expect(freeName("Section", [named("section"), named("Section 2")])).toBe("Section 3");
  });
});

describe("parseHistory", () => {
  it("reads the versions and how many could not be opened", () => {
    expect(parseHistory('{"versions":[{"revision":2,"time":10,"title":"A","note":"a\\r\\nb","content":"Note","extra_fields":[]},{"title":"no number"}],"unopened":1}')).toEqual({ versions: [{ revision: 2, time: 10, title: "A", text: "a\nb", fields: [] }], unopened: 1 });
  });

  it("reads the fields of a version", () => {
    const version = { revision: 1, time: 10, title: "A", note: "", content: { Wifi: { ssid: "Home", password: "p", security: "WPA2", sections: [] } }, extra_fields: [{ name: "Room", content: { Text: "hall" } }] };
    expect(parseHistory(JSON.stringify({ versions: [version], unopened: 0 })).versions[0]?.fields.map(({ name, value }) => [name, value])).toEqual([
      ["ssid", "Home"],
      ["password", "p"],
      ["security", "WPA2"],
      ["Room", "hall"],
    ]);
  });

  it("refuses an answer without the fields: they would look deleted", () => {
    expect(() => parseHistory('{"versions":[{"revision":2,"time":10,"title":"A","note":""}],"unopened":0}')).toThrow("unexpected answer");
  });
});

describe("parseImported", () => {
  it("wants an id for each note", () => {
    expect(parseImported('{"ids":["a","b"]}', 2)).toEqual(["a", "b"]);
    expect(() => parseImported('{"ids":["a"]}', 2)).toThrow("unexpected answer");
  });
});

describe("the name of an attached file", () => {
  it("loses the marks that would show its ending backwards", () => {
    const json = JSON.stringify({ attachments: [{ id: "f", size: 1, content: { name: "bill\u202efdp.exe" } }] });
    expect(parseAttachments(json)[0]?.name).toBe("billfdp.exe");
  });
});
