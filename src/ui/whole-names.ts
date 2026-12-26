const isCut = (node: HTMLElement): boolean => !node.childElementCount && (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 2) && getComputedStyle(node).textOverflow === "ellipsis";

/** A name that is cut off shows whole when the pointer rests on it, or on the button it is in. */
export function showCutNames(root: Document = document): void {
  root.addEventListener("pointerover", ({ target }) => {
    if (!(target instanceof HTMLElement)) return;
    const names = target instanceof HTMLButtonElement ? [...target.querySelectorAll<HTMLElement>("span")] : [target];
    const cut = names.find(isCut);
    if (cut && (!target.title || target.dataset.cut !== undefined)) {
      target.title = cut.textContent;
      target.dataset.cut = "";
    } else if (!cut && target.dataset.cut !== undefined) {
      target.removeAttribute("title");
      delete target.dataset.cut;
    }
  });
}
