import { ICONS } from "../icons";
import { pathsOf, type Branch } from "../pass/choice";
import { TEXT } from "../text";
import { button, el, iconButton } from "./dom";

export type Checked = boolean | "mixed";

/** A row with a box in front that is on, off or, for a folder, on for some of what is in it. */
export function checkRow(label: string, count: string, checked: Checked, toggle: () => void): HTMLButtonElement {
  const row = button("check-row", [el("span", "check-box"), el("span", "check-label", [label]), el("span", "check-count", [count])], toggle);
  row.title = label;
  row.setAttribute("role", "checkbox");
  row.setAttribute("aria-checked", String(checked));
  return row;
}

/** At first as many levels are open as fit into the list. */
const OPEN_ROWS = 10;

/** The folders with a box each. A folder takes the ones in it along. */
export class FolderChecks {
  readonly node = el("div", "check-tree");
  private readonly open = new Set<string>();

  constructor(
    private readonly branches: readonly Branch[],
    /** How many notes are at the top, in no folder. */
    private readonly atTop: number,
    private readonly without: Set<string>,
    private readonly changed: () => void,
  ) {
    let level = [...branches];
    let shown = level.length;
    while (level.length) {
      const under = level.flatMap((branch) => branch.branches);
      shown += under.length;
      if (!under.length || shown > OPEN_ROWS) break;
      for (const { path } of level) this.open.add(path);
      level = under;
    }
    this.draw();
  }

  private stateOf(paths: readonly string[]): Checked {
    const out = paths.filter((path) => this.without.has(path)).length;
    return out === 0 ? true : out === paths.length ? false : "mixed";
  }

  private set(paths: readonly string[], isOn: boolean): void {
    for (const path of paths) isOn ? this.without.delete(path) : this.without.add(path);
    this.branches.forEach((branch) => this.followInner(branch));
    this.draw();
    this.changed();
  }

  /** A folder without notes of its own is left out when all in it are. */
  private followInner({ path, notes, branches }: Branch): void {
    branches.forEach((branch) => this.followInner(branch));
    if (notes) return;
    if (branches.every((branch) => this.without.has(branch.path) && pathsOf(branch).every((one) => this.without.has(one)))) this.without.add(path);
    else this.without.delete(path);
  }

  private draw(): void {
    const { scrollTop } = this.node;
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-path]")?.dataset.path;
    const everything = [...(this.atTop ? [""] : []), ...this.branches.flatMap(pathsOf)];
    const all = this.stateOf(everything);
    const rows = [
      this.row("*", 0, checkRow(TEXT.allFolders, "", all, () => this.set(everything, all !== true))),
      ...(this.atTop ? [this.row("", 0, checkRow(TEXT.topOfVault, String(this.atTop), !this.without.has(""), () => this.set([""], this.without.has(""))))] : []),
      ...this.branches.flatMap((branch) => this.rowsOf(branch, 0)),
    ];
    this.node.replaceChildren(...rows);
    this.node.scrollTop = scrollTop;
    if (focused !== undefined) rows.find(({ dataset }) => dataset.path === focused)?.querySelector<HTMLElement>(".check-row")?.focus();
  }

  private row(path: string, depth: number, check: HTMLElement, tool: HTMLElement = el("span", "check-tool")): HTMLElement {
    const row = el("div", "check-line", [tool, check]);
    row.dataset.path = path;
    row.style.setProperty("--depth", String(depth));
    return row;
  }

  private rowsOf(branch: Branch, depth: number): HTMLElement[] {
    const paths = pathsOf(branch);
    const state = this.stateOf(branch.notes ? paths : paths.slice(1)); // (its own box only stands for the ones in it)
    const count = (one: Branch): number => one.branches.reduce((sum, under) => sum + count(under), one.notes);
    const isOpen = this.open.has(branch.path);
    const toggle = iconButton(TEXT.openFolder, isOpen ? ICONS.chevronDown : ICONS.chevronRight, () => {
      if (!this.open.delete(branch.path)) this.open.add(branch.path);
      this.draw();
    }, "tree-toggle check-tool");
    toggle.setAttribute("aria-expanded", String(isOpen));
    const check = checkRow(branch.name, String(count(branch)), state, () => this.set(paths, state !== true));
    return [this.row(branch.path, depth, check, branch.branches.length ? toggle : undefined), ...(isOpen ? branch.branches.flatMap((under) => this.rowsOf(under, depth + 1)) : [])];
  }
}
