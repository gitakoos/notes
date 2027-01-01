import { MAX_NAME } from "./lengths";
import { emptied, isFixed, type Attachment, type ExtraField, type FieldChange, type LocalMark, type Note, type NoteChange, type VaultContent } from "./model";

/** What is known of a note's attached files: still loading, not readable, or read. */
type Known = "loading" | "failed" | readonly Attachment[] | undefined;

/** A field as it is shown, with the change of it that Proton does not have yet. */
export interface ShownField {
  field: ExtraField;
  change?: FieldChange;
}

export interface ShownFiles {
  list: Attachment[];
  /** What is wrong with the list of the files in Proton, if it is not known. */
  rest: "loading" | "failed" | null;
}

const isSecret = ({ kind }: ExtraField): boolean => kind === "hidden" || kind === "totp";

const isEqual = (one: ExtraField, other: ExtraField): boolean => one.name === other.name && one.kind === other.kind && one.value === other.value && one.place === other.place;

/** Whether the value of a hidden field is not known here: the kept copy has them without it. */
export const isBlank = (field: ExtraField): boolean => isSecret(field) && field.value === "" && !field.isEmpty;

/** Whether a field of the note is the one meant. */
export const isMeant = (here: ExtraField, meant: ExtraField): boolean => isEqual(here, meant) || ((isBlank(here) || isBlank(meant)) && here.name === meant.name && here.kind === meant.kind && here.place === meant.place);

const NOTHING: readonly NoteChange[] = [];
const waitingOf = ({ waiting }: Pick<Note, "waiting">): readonly NoteChange[] => waiting ?? NOTHING;

/** Whether a change can still be rewritten: Proton surely has nothing of it. */
export const isOpen = ({ mark, tried }: NoteChange): boolean => mark === "failed" || (!mark && !tried);

/** The list with one more change of a field. What changes a field that only waits here is one change with it. */
export function withFieldChange(waiting: readonly NoteChange[], next: FieldChange): NoteChange[] {
  const { from, to } = next;
  const before = from && waiting.find((one): one is FieldChange => one.kind === "field" && one.to !== null && isEqual(one.to, from) && isOpen(one));
  if (!before) return from && to && isEqual(from, to) ? [...waiting] : [...waiting, next];
  const isUndone = before.from && to ? !before.tried && isEqual(before.from, to) : !before.from && !to;
  return waiting.flatMap((one) => (one !== before ? [one] : isUndone ? [] : [{ ...before, to, ...(before.tried && { sent: before.sent ?? from }), isQuiet: next.isQuiet, mark: undefined, problem: undefined }]));
}

export function shownFields(note: Pick<Note, "fields" | "waiting">): ShownField[] {
  const shown: ShownField[] = note.fields.map((field) => ({ field }));
  for (const change of waitingOf(note)) {
    if (change.kind !== "field") continue;
    const { from, to } = change;
    const at = from ? shown.findIndex(({ field }) => isMeant(field, from)) : -1;
    const there = to ? shown.findIndex(({ field }) => isEqual(field, to)) : -1;
    if (!to) at >= 0 && shown.splice(at, 1);
    else if (at >= 0 || there >= 0) shown[at >= 0 ? at : there] = { field: to, change };
    else shown.push({ field: to, change });
  }
  return shown;
}

/** The fields of a note with what waits to be saved. */
export const fieldsOf = (note: Pick<Note, "fields" | "waiting">): ExtraField[] => (note.waiting ? shownFields(note).map(({ field }) => field) : note.fields);

/** The fields after a change reached Proton. */
export const withField = (fields: ExtraField[], change: FieldChange): ExtraField[] => fieldsOf({ fields, waiting: [change] });

export const waitingFiles = (note: Pick<Note, "waiting">): Attachment[] => waitingOf(note).flatMap((change) => (change.kind === "attach" ? [{ id: change.id, name: change.name, mime: "", size: change.size }] : []));

/** The attached files of a note with what waits to be attached, without what waits to be deleted. */
export function shownFiles(note: Pick<Note, "hasFiles" | "waiting">, known: Known): ShownFiles {
  const gone = new Set(waitingOf(note).flatMap((change) => (change.kind === "detach" ? [change.file.id] : [])));
  const isKnown = Array.isArray(known);
  return {
    list: [...(isKnown ? (known as readonly Attachment[]) : []), ...waitingFiles(note)].filter(({ id }) => !gone.has(id)),
    rest: isKnown || !note.hasFiles ? null : known === "failed" ? "failed" : "loading",
  };
}

/** The file a change attached, among the ones Proton has. */
export const arrivedFile = ({ name, known = [] }: { name: string; known?: string[] }, files: readonly Attachment[]): Attachment | undefined => files.find((file) => file.name === name && !known.includes(file.id));

type NewFile = NoteChange & { kind: "attach" };

/** The files from this change on that Proton surely has nothing of and that can go with one call. */
export function filesFrom(waiting: readonly NoteChange[], changeId: string, maxFiles: number, maxBytes: number): NewFile[] {
  const files: NewFile[] = [];
  let bytes = 0;
  for (const change of waiting.slice(waiting.findIndex(({ id }) => id === changeId))) {
    if (change.kind !== "attach" || change.mark || change.tried || files.length === maxFiles) break;
    bytes += change.size;
    if (files.length && bytes > maxBytes) break;
    files.push(change);
  }
  return files;
}

/** A change that is kept: the hidden value Proton has is left out, and read again before it is sent. */
export const keptChange = (change: NoteChange): NoteChange => ({
  ...change,
  ...(change.mark === "pending" && { mark: undefined }),
  ...(change.kind === "field" && change.from && isSecret(change.from) && { from: { ...change.from, value: "" } }),
});

/** Whether Proton has a change already whose answer was lost. */
export function isDone(change: NoteChange, { fields, files }: { fields: readonly ExtraField[]; files: readonly Attachment[] }): boolean {
  if (change.kind === "attach") return arrivedFile(change, files) !== undefined;
  if (change.kind === "detach") return !files.some(({ id }) => id === change.file.id);
  const { from, to } = change;
  const has = (wanted: ExtraField): boolean => fields.some((field) => isEqual(field, wanted));
  return (!from || !has(from)) && (!to || has(to));
}

/** Whether a note waits with something that would be lost without it. */
export const holdsNew = (note: Pick<Note, "waiting">): boolean => waitingOf(note).some((change) => change.kind === "attach" || (change.kind === "field" && change.to !== null));

/** Where a note stands compared to Proton with all that belongs to it, the worst first. */
export function markOf(note: Pick<Note, "local" | "moving" | "waiting">): LocalMark | undefined {
  const waiting = waitingOf(note);
  if (note.local === "failed" || waiting.some(({ mark }) => mark === "failed")) return "failed";
  return note.local ?? (waiting.some(({ mark }) => mark) || note.moving ? "pending" : waiting.length ? "dirty" : undefined);
}

/** Why something of the note was refused. */
export const problemOf = (note: Pick<Note, "local" | "problem" | "waiting">): string | undefined => (note.local === "failed" ? note.problem : waitingOf(note).find(({ mark }) => mark === "failed")?.problem);

/** A field as a new item can have it: without sections and the security of a network, which stay in its name. */
function asExtra({ section, place, ...field }: ExtraField): ExtraField {
  if (place === "security") return { ...field, name: "Security" };
  if (isFixed({ ...field, place })) return { ...field, place };
  return section ? { ...field, name: `${section}: ${field.name}`.slice(0, MAX_NAME) } : field;
}

/** What a note takes with it when Proton gets it as a new one: its fields go again, a section with only a title too, and the files that only wait here. A hidden field without its value cannot. An item that is not a note is made with its fields, so they stand there empty until then. */
export function asNew(note: Note): Pick<Note, "fields" | "hasFiles" | "waiting"> {
  const all = fieldsOf(note).map(asExtra);
  const added = all
    .filter((field) => (field.isEmpty ? !note.kind && field.kind === "text" : field.value))
    .map((to): NoteChange => ({ id: crypto.randomUUID(), kind: "field", from: note.kind ? emptied(to) : null, to }));
  const files = waitingOf(note).flatMap((change): NoteChange[] => (change.kind === "attach" ? [{ id: change.id, kind: "attach", name: change.name, size: change.size }] : []));
  const waiting = [...added, ...files];
  return { fields: note.kind ? all.map(emptied) : [], hasFiles: false, waiting: waiting.length ? waiting : undefined };
}

/** The fields an item is made with, and the changes that are done with that: all but the fixed ones, which go after it. */
export function madeWith({ fields, waiting }: Pick<Note, "fields" | "waiting">): { fields: ExtraField[]; done: ReadonlySet<string> } {
  const changes = (waiting ?? []).filter((change): change is FieldChange => change.kind === "field" && change.to !== null && !isFixed(change.to));
  return { fields: fieldsOf({ fields, waiting: changes }).filter((field) => !isFixed(field)), done: new Set(changes.map(({ id }) => id)) };
}

const waitingSecrets = (contents: Record<string, VaultContent>): string[] =>
  Object.values(contents)
    .flatMap(({ notes }) => notes.flatMap(waitingOf))
    .flatMap((change) => (change.kind === "field" && change.to && isSecret(change.to) ? [change.to.value] : []));

/** Whether a hidden value waited then and does not any more. */
export function hasOldSecrets(before: Record<string, VaultContent>, now: Record<string, VaultContent>): boolean {
  const here = new Set(waitingSecrets(now));
  return waitingSecrets(before).some((value) => !here.has(value));
}
