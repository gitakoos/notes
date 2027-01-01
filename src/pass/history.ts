import { isFixed, type ExtraField, type History, type NoteVersion, type PastVersion } from "./model";
import { isBlank, isMeant } from "./waiting";

/** Versions saved closer together than this are one round of writing: only its last one is listed. */
const ROUND_SECONDS = 5 * 60;

/** What a version has: the files are not part of it. */
export type Content = NoteVersion & { fields: ExtraField[] };

const missingIn = (fields: readonly ExtraField[], wanted: readonly ExtraField[]): ExtraField[] => wanted.filter((one) => !fields.some((field) => isMeant(field, one)));

const isSameText = (a: NoteVersion, b: NoteVersion): boolean => a.title === b.title && a.text.trimEnd() === b.text.trimEnd();

/** Whether two versions have the same title, text and fields. */
export const isSame = (a: Content, b: Content): boolean => isSameText(a, b) && !missingIn(a.fields, b.fields).length && !missingIn(b.fields, a.fields).length;

export const newestOf = ({ versions }: History): PastVersion | null => versions.reduce<PastVersion | null>((last, one) => (last && last.revision > one.revision ? last : one), null);

/** The fields of the note with the hidden values that are only known from its newest version. */
export function filled(fields: readonly ExtraField[], history: History): ExtraField[] {
  const newest = newestOf(history);
  return fields.map((field) => (isBlank(field) ? (newest?.fields.find((one) => isMeant(one, field)) ?? field) : field));
}

/** The versions worth choosing from, the newest first: those that differ from the note as it is and from the one after them. Every field a version ever had is in one of them, so one round of deletions is one line. */
export function pastVersions({ versions }: History, now: Content): PastVersion[] {
  const out: PastVersion[] = [];
  let after: Content = now;
  const sorted = [...versions].sort((a, b) => b.revision - a.revision);
  sorted.forEach((version, at) => {
    if (isSame(version, after)) return;
    after = version;
    const last = out.at(-1);
    const older = sorted.slice(at + 1).find((other) => !isSame(other, version));
    const isInOlder = older !== undefined && version.time - older.time < ROUND_SECONDS && !missingIn(older.fields, version.fields).length;
    const isRound = last !== undefined && last.time - version.time < ROUND_SECONDS;
    const isKnown = isRound ? isInOlder || !missingIn(last.fields, version.fields).length : !last && isInOlder && isSameText(older, version);
    if (!isKnown || version.revision === 1) out.push(version);
  });
  return out;
}

const isSameSlot = (a: ExtraField, b: ExtraField): boolean => a.name === b.name && a.kind === b.kind && a.place === b.place;
const isRenamed = (a: ExtraField, b: ExtraField): boolean => a.value !== "" && a.value === b.value && a.kind === b.kind && a.place === b.place;

/** A field of one list and the one in its place in the other: without `from` it is new, without `to` it is gone. */
export interface FieldStep {
  from: ExtraField | null;
  to: ExtraField | null;
}

/** How the fields differ: what is gone first, so that a name is free again before it is used. */
export function fieldSteps(before: readonly ExtraField[], after: readonly ExtraField[]): FieldStep[] {
  const left = missingIn(after, before);
  const missing = missingIn(before, after);
  const take = (to: ExtraField, isIt: typeof isSameSlot): ExtraField | null => {
    const at = left.findIndex((from) => isIt(from, to));
    return at < 0 ? null : left.splice(at, 1)[0]!;
  };
  const kept = new Map(missing.map((to) => [to, take(to, isSameSlot)]));
  const steps = missing.map((to): FieldStep => ({ from: kept.get(to) ?? take(to, isRenamed), to }));
  return [...left.map((from): FieldStep => ({ from, to: null })), ...steps];
}

/** Whether the step can be taken: a fixed field always stays, the security of a network is only shown, and Proton takes no TOTP field without a value. */
const isPossible = ({ from, to }: FieldStep): boolean => ![from, to].some((field) => field?.place === "security") && !(to?.kind === "totp" && to.isEmpty) && !((!from || !to) && isFixed((from ?? to)!));

/** What makes the fields of the note those of an older version again. */
export const stepsBack = (now: readonly ExtraField[], then: readonly ExtraField[]): FieldStep[] => fieldSteps(now, then).filter(isPossible);
