import { notify } from "../app-store";
import { onFiles, type PickedFile } from "../pass/api";
import { TEXT } from "../text";

type Drop = (files: readonly PickedFile[]) => void;

const targets = new WeakMap<Element, { drop: Drop; takes: () => boolean }>();

/** Lets files from outside the window be dropped on something; while it does not take them, what it is in may. */
export function takeFiles(node: HTMLElement, drop: Drop, takes: () => boolean = () => true): void {
  node.dataset.files = "";
  targets.set(node, { drop, takes });
}

/** Follows files held over the window and gives them to what they are dropped on. */
export function watchFiles(): void {
  let lit: Element | null = null;
  const aim = (next: Element | null): void => {
    if (next === lit) return;
    lit?.classList.remove("is-files");
    next?.classList.add("is-files");
    lit = next;
  };
  const under = (x: number, y: number): Element | null => {
    let node = document.elementFromPoint(x, y)?.closest("[data-files]");
    while (node && !targets.get(node)?.takes()) node = node.parentElement?.closest("[data-files]");
    return node ?? null;
  };
  onFiles({
    over: (x, y) => aim(under(x, y)),
    left: () => aim(null),
    dropped(x, y, files) {
      const target = under(x, y);
      aim(null);
      if (!target) return;
      if (files.length) targets.get(target)?.drop(files);
      else notify("error", TEXT.notDropped);
    },
  });
}
