import type { ChatMessage } from "../assistant/question";
import type { FileDrag, ImportedNote, LockKind, PickedFolder } from "./api";
import { demoFile, keepDemoFile } from "./demo-files";
import type { Account, Attachment, ExtraField, Folder, History, Note, PastVersion, Vault, VaultContent } from "./model";

/** Sample data for the page outside the app (the browser while developing), kept in memory like a vault; the app never shows it. */
const vaults: Vault[] = [
  { name: "Home", shareId: "demo-home" },
  { name: "Personal", shareId: "demo-personal" },
  { name: "Recipes", shareId: "demo-recipes" },
  { name: "Travel", shareId: "demo-travel" },
  { name: "Work", shareId: "demo-work" },
  { name: "Archive", shareId: "demo-archive" },
];

const folders: Record<string, Folder[]> = {
  "demo-home": [
    { id: "f-flat", name: "Flat", parentId: null },
    { id: "f-renovation", name: "Renovation", parentId: "f-flat" },
    { id: "f-network", name: "Network", parentId: null },
  ],
  "demo-work": [
    { id: "f-meetings", name: "Meetings", parentId: null },
    { id: "f-servers", name: "Servers", parentId: null },
  ],
  "demo-travel": [{ id: "f-lisbon", name: "Lisbon", parentId: null }],
};

const note = (shareId: string, id: string, folderId: string | null, title: string, text: string, modified: string, over: Partial<Note> = {}): Note => ({
  id,
  itemId: id,
  shareId,
  folderId,
  title,
  text,
  fields: [],
  hasFiles: false,
  created: "2026-11-02 18:20:00",
  modified,
  ...over,
});

const notes: Record<string, Note[]> = {
  "demo-home": [
    note("demo-home", "h1", "f-network", "Wi-Fi and router", "Router is in the hall cupboard, ==restart it before calling support==.\n\n**Networks**\n- willow: our devices\n- willow-guest: visitors, no access to the printer\n\n**After a power cut**\n1. wait two minutes\n2. check the light on the modem\n3. `ping 192.168.10.1`", "2026-12-21 18:05:00", {
      fields: [
        { name: "Wi-Fi password", kind: "hidden", value: "copper-lantern-42-meadow" },
        { name: "Router admin", kind: "totp", value: "otpauth://totp/Router?secret=JBSWY3DPEHPK3PXP" },
        { name: "Support number", kind: "text", value: "Contract 0042-1187" },
      ],
      hasFiles: true,
    }),
    note("demo-home", "h2", "f-flat", "Lease", "Rent is due on the ==5th==.\n\n> Notice period: 60 days, in writing.\n\nThe signed copy and the floor plan are attached. The router stays, see [[Wi-Fi and router]].", "2026-12-14 09:30:00", { hasFiles: true, fields: [{ name: "Door code", kind: "hidden", value: "4471#" }] }),
    note("demo-home", "h3", "f-renovation", "Paint colours", "## Rooms\n\n| Room | Colour | Litres |\n| --- | --- | --- |\n| Living room | warm white | 10 |\n| Study | ==sage== | 5 |\n| Hall | *still open* |  |\n\n## To do\n\n- [x] order the samples\n- [ ] ask the landlord, see [[Lease]]\n- [ ] buy tape and rollers\n\n![[Floor plan.svg|480]]", "2026-12-10 20:15:00", { hasFiles: true }),
    note("demo-home", "h4", null, "Shopping list", "- [ ] light bulbs (E27)\n- [ ] dishwasher salt\n- [ ] rollers for the [[Paint colours]]\n- [x] batteries", "2026-12-20 08:00:00"),
    note("demo-home", "h5", null, "2026-12-22", "Call the plumber about the kitchen tap, the number is in [[Lease]].\nParcel arrives between 14 and 16.", "2026-12-22 07:40:00"),
  ],
  "demo-personal": [
    note("demo-personal", "p1", null, "Books to read", "- The Left Hand of Darkness\n- Piranesi\n- A Psalm for the Wild-Built", "2026-12-18 21:10:00"),
    note("demo-personal", "p2", null, "Gift ideas", "Mum: a pottery class\nSam: ==headlamp==", "2026-12-12 12:10:00"),
  ],
  "demo-recipes": [
    note("demo-recipes", "r1", null, "Lentil soup", "**For four**\n- 250 g red lentils\n- 2 carrots, 1 onion\n- 1 tsp cumin\n\n1. Soften the onion.\n2. Add everything and simmer 25 minutes.\n3. Finish with lemon.", "2026-12-07 19:00:00"),
    note("demo-recipes", "r2", null, "Weekend bread", "Start the dough the evening before.", "2026-11-29 10:00:00"),
  ],
  "demo-travel": [note("demo-travel", "t1", "f-lisbon", "Packing", "- passport\n- charger\n- rain jacket", "2026-12-16 17:25:00"), note("demo-travel", "t2", "f-lisbon", "Places", "Tram 28 early in the morning.", "2026-12-15 11:45:00")],
  "demo-work": [
    note("demo-work", "w1", "f-servers", "Deploy checklist", "- [x] tag the release\n- [ ] back up the database\n- [ ] watch the logs for ten minutes\n\n```\nsystemctl status app\n```", "2026-12-19 15:30:00"),
    note("demo-work", "w2", "f-meetings", "Monday sync", "Decision: ==ship on Thursday==.", "2026-12-21 10:00:00"),
  ],
};

const at = (day: number, hour: number): number => Date.UTC(2026, 11, day, hour) / 1000;

/** The older versions of the sample notes, the newest first. */
const past: Record<string, PastVersion[]> = {
  h2: [
    { revision: 3, time: at(14, 9), title: "Lease", text: notes["demo-home"]!.find(({ id }) => id === "h2")!.text },
    { revision: 2, time: at(6, 18), title: "Lease", text: "Rent is due on the 5th.\n\n> Notice period: 30 days, in writing." },
    { revision: 1, time: at(2, 20), title: "Flat papers", text: "Ask the landlord for the signed copy." },
  ],
};

const file = (id: string, name: string, mime: string, size: number): Attachment => ({ id, name, mime, size });

const files: Record<string, Attachment[]> = {
  h1: [file("router", "router-config.txt", "text/plain", 4_120)],
  h3: [file("plan3", "Floor plan.svg", "image/svg+xml", 184_320)],
  h2: [file("lease", "Lease 2026.pdf", "application/pdf", 2_411_008), file("plan", "Floor plan.svg", "image/svg+xml", 184_320)],
};

let count = 0;
const nextId = (): string => `demo-${++count}`;
/** Files dropped on the page in the browser. */
const dropped: File[] = [];

const demoAnswers = {
  here: "**Before moving in**\n- take photos of every room\n- read the meters\n- ask for a second set of keys",
  panel: "Three things stand out:\n\n- **Rent** is due on the 5th.\n- **Notice** is 60 days, in writing.\n- The signed copy and the floor plan are attached.",
};

const stamp = (): string => new Date().toISOString().slice(0, 19).replace("T", " ");
const find = (shareId: string, itemId: string): Note | undefined => notes[shareId]?.find((n) => n.id === itemId);

export const demo = {
  lock: { kind: (): LockKind => (new URLSearchParams(location.search).get("lock") ?? "hello") as LockKind, password: "" },
  account: { id: "demo", name: "alex@example.com" } satisfies Account,
  vaults: (): Vault[] => [...vaults],
  content: (shareId: string): VaultContent => ({ notes: (notes[shareId] ?? []).map((n) => ({ ...n, fields: [...n.fields] })), folders: (folders[shareId] ?? []).map((f) => ({ ...f })) }),
  item(shareId: string, itemId: string): Note | null {
    const found = find(shareId, itemId);
    return found ? { ...found } : null;
  },
  files: (itemId: string): Attachment[] => [...(files[itemId] ?? [])],
  createVault(name: string): string {
    const shareId = nextId();
    vaults.push({ name, shareId });
    return shareId;
  },
  createFolder(shareId: string, parentId: string | null, name: string): string {
    const id = nextId();
    (folders[shareId] ??= []).push({ id, name, parentId });
    return id;
  },
  renameFolder(shareId: string, folderId: string, name: string): void {
    const folder = folders[shareId]?.find((f) => f.id === folderId);
    if (folder) folder.name = name;
  },
  moveFolder(shareId: string, folderId: string, parentId: string | null): void {
    Object.assign(folders[shareId]?.find((f) => f.id === folderId) ?? {}, { parentId });
  },
  deleteFolder(shareId: string, folderId: string): void {
    if (notes[shareId]?.some((n) => n.folderId === folderId) || folders[shareId]?.some((f) => f.parentId === folderId)) throw new Error("the folder is not empty");
    folders[shareId] = (folders[shareId] ?? []).filter((f) => f.id !== folderId);
  },
  createNote(shareId: string, folderId: string | null, title: string, text: string): string {
    const id = nextId();
    (notes[shareId] ??= []).unshift(note(shareId, id, folderId, title, text, stamp(), { created: stamp() }));
    return id;
  },
  updateNote(shareId: string, itemId: string, title: string, text: string): void {
    const found = find(shareId, itemId);
    if (!found) return;
    const versions = (past[itemId] ??= []);
    versions.unshift({ revision: versions.length + 1, time: Math.floor(Date.now() / 1000), title, text });
    Object.assign(found, { title, text, modified: stamp() });
  },
  trashNote(shareId: string, itemId: string): void {
    notes[shareId] = (notes[shareId] ?? []).filter((n) => n.id !== itemId);
  },
  moveNote(shareId: string, itemId: string, folderId: string | null): void {
    Object.assign(find(shareId, itemId) ?? {}, { folderId });
  },
  changeField(shareId: string, itemId: string, from: ExtraField | null, to: ExtraField | null): void {
    const found = find(shareId, itemId);
    if (!found) return;
    const at = found.fields.findIndex(({ name, kind, value }) => name === from?.name && kind === from.kind && value === from.value);
    if (!from) found.fields = [...found.fields, ...(to ? [to] : [])];
    else if (at < 0) throw new Error("the field is not there any more");
    else found.fields = found.fields.flatMap((one, index) => (index !== at ? [one] : to ? [to] : []));
    found.modified = stamp();
  },
  history: (_shareId: string, itemId: string): History => ({ versions: [...(past[itemId] ?? [])], unopened: 0 }),
  importNotes(shareId: string, imported: readonly ImportedNote[]): string[] {
    return imported.map(({ title, note: text, folderId, created, modified }) => {
      const id = nextId();
      const at = (seconds: number | null): string => (seconds ? new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ") : stamp());
      (notes[shareId] ??= []).unshift(note(shareId, id, folderId, title, text, at(modified), { created: at(created) }));
      return id;
    });
  },
  detach(shareId: string, itemId: string, attachmentId: string): void {
    files[itemId] = (files[itemId] ?? []).filter((one) => one.id !== attachmentId);
    Object.assign(find(shareId, itemId) ?? {}, { hasFiles: files[itemId].length > 0 });
  },
  /** A small folder as another notes app keeps it. */
  folder(): PickedFolder {
    const seconds = Date.UTC(2025, 4, 2) / 1000;
    const texts: Record<string, string> = {
      "Garden/Tomatoes.md": "# Tomatoes\n\nSee [[Watering]] and ![[Garden/bed.svg]]\n\n- [x] seeds\n- [ ] stakes",
      "Garden/Watering.md": "---\ntags: [garden]\n---\nEvery second day. Back to [Tomatoes](Tomatoes.md).",
      "Garden/bed.svg": new TextDecoder().decode(demoFile("plan")),
      "Welcome.md": "Start with [[Tomatoes]].",
    };
    const files = Object.entries(texts).map(([place, text]) => {
      const file = new File([text], place.split("/").at(-1)!);
      return { id: dropped.push(file) - 1, place, size: file.size, created: seconds, modified: seconds };
    });
    return { name: "Garden vault", files };
  },
  keepPasted: (bytes: Uint8Array<ArrayBuffer>): number => dropped.push(new File([bytes], "pasted.png")) - 1,
  exports: {
    written: new Map<string, string>(),
    open(name: string): number {
      this.written.clear();
      this.written.set(name, "");
      return 0;
    },
    note(names: readonly string[], text: string): void {
      this.written.set(names.join("/"), text);
    },
  },
  picked: { id: -1, name: "scan0042.pdf", size: 184_320 },
  readPicked: async (id: number): Promise<Uint8Array<ArrayBuffer>> => (dropped[id] ? new Uint8Array(await dropped[id].arrayBuffer()) : demoFile("lease")),
  onFiles(drag: FileDrag): void {
    document.addEventListener("dragover", (event) => {
      event.preventDefault();
      drag.over(event.clientX, event.clientY);
    });
    document.addEventListener("dragleave", (event) => event.relatedTarget === null && drag.left());
    document.addEventListener("drop", (event) => {
      event.preventDefault();
      const files = [...(event.dataTransfer?.files ?? [])].map((file) => ({ id: dropped.push(file) - 1, name: file.name, size: file.size }));
      drag.dropped(event.clientX, event.clientY, files);
    });
  },
  assistant: {
    hasKey: false,
    models: JSON.stringify({ data: [{ id: "lumo-lite", name: "Lumo Lite" }, { id: "lumo-max", name: "Lumo Max" }] }),
    async ask(messages: readonly ChatMessage[], onLine: (line: string) => void): Promise<void> {
      const answer = String(messages[0]?.content).includes("⟦") ? demoAnswers.here : demoAnswers.panel;
      for (const word of answer.split(/(?<= )/)) {
        await new Promise((resolve) => setTimeout(resolve, 15));
        onLine(JSON.stringify({ choices: [{ delta: { content: word } }] }));
      }
      onLine("[DONE]");
    },
  },
  read: demoFile,
  async attach(shareId: string, itemId: string, fileId: number, name: string): Promise<void> {
    const id = nextId();
    if (dropped[fileId]) keepDemoFile(id, new Uint8Array(await dropped[fileId].arrayBuffer()));
    files[itemId] = [...(files[itemId] ?? []), { id, name, mime: "", size: dropped[fileId]?.size ?? 184_320 }];
    Object.assign(find(shareId, itemId) ?? {}, { hasFiles: true });
  },
};
