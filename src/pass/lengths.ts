/** The longest title of a note in Proton Pass's own apps, which cannot save a longer one. Other names have the same limit here. */
export const MAX_NAME = 200;
/** The longest text of a note in Proton Pass's own apps; a field gets the same room. */
export const MAX_TEXT = 25_000;
/** What the title, the text and the fields of one item may take together: Proton refuses more (measured, 39 856 went and 39 861 did not). */
export const MAX_ITEM_BYTES = 39_800;
/** What a field takes beside its name and value. */
const FIELD_BYTES = 40;

const encoder = new TextEncoder();
/** A letter with an accent takes two bytes, one of Chinese three. */
export const bytesOf = (text: string): number => encoder.encode(text).length;

export interface Weighed {
  title: string;
  text: string;
  fields?: readonly { name: string; value: string }[];
}

/** What an item takes of `MAX_ITEM_BYTES`. */
export const weightOf = ({ title, text, fields = [] }: Weighed): number => fields.reduce((sum, { name, value }) => sum + FIELD_BYTES + bytesOf(name) + bytesOf(value), bytesOf(title) + bytesOf(text));

/** Whether a text may go into a note that has `room` bytes for it. */
export const fitsNote = (next: string, before: string, room: number): boolean =>
  fits(next.length, before.length, MAX_TEXT) && (next.length * 3 <= room || fits(bytesOf(next), bytesOf(before), room));

/** How full something is when it is told how much more fits. */
const NEAR = 0.9;

export const isNear = (length: number, max: number): boolean => length >= max * NEAR;

/** Whether a change may go in: what is too long already can still get shorter. */
export const fits = (length: number, before: number, max: number): boolean => length <= max || length <= before;
