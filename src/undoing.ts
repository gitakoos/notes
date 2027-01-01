type Around = (shareId: string, undo: () => void) => void;

let around: Around = (_, undo) => undo();

/** Says what goes with putting back a name or a place Proton refused: the links to it were written anew and have to follow. */
export const onUndo = (next: Around): void => void (around = next);

/** Puts back what Proton refused in a vault. */
export const undo: Around = (shareId, back) => around(shareId, back);
