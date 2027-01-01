import { StateEffect, StateField, type Range as Placed } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import type { Range } from "../pass/search";

/** The places of what is looked for in the open note, and which of them is shown. */
export const showPlaces = StateEffect.define<{ places: readonly Range[]; current: number }>();

const place = Decoration.mark({ class: "is-found" });
const currentPlace = Decoration.mark({ class: "is-found is-current" });

export const foundPlaces = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, { changes, effects }) {
    const shown = effects.find((effect) => effect.is(showPlaces));
    if (!shown) return marks.map(changes);
    const { places, current } = shown.value;
    return Decoration.set(places.map(({ from, to }, index): Placed<Decoration> => (index === current ? currentPlace : place).range(from, to)));
  },
  provide: (field) => EditorView.decorations.from(field),
});
