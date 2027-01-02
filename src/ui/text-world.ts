import { Facet, StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** A picture of a note: its address in this window, on its way, or not there. */
export type Picture = { url: string } | "loading" | "missing";

/** What the text of a note can reach outside of itself: other notes, and its own files. */
export interface TextWorld {
  hasNote(target: string): boolean;
  /** Opens the note a link means; one that is not there yet is made. */
  openNote(target: string): void;
  /** Null when the file is not a picture. */
  picture(name: string): Picture | null;
  hasFile(name: string): boolean;
  openFile(name: string): void;
  /** Follows a link out of the app. */
  openAddress(address: string): void;
  copyAddress(address: string): void;
  /** Changes the reminder that stands at a place of the text, or takes it out. */
  openReminder(view: EditorView, from: number, at: string, chip: HTMLElement): void;
}

export const textWorld = Facet.define<TextWorld, TextWorld | null>({ combine: ([first]) => first ?? null });

const redraw = StateEffect.define<null>();

/** Draws the text again: something it shows from outside is different now. */
export const drawAgain = (view: EditorView): void => view.dispatch({ effects: redraw.of(null) });

export const isDrawAgain = (effect: StateEffect<unknown>): boolean => effect.is(redraw);
