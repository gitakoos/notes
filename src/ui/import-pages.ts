import { formatNumber, formatSize } from "../format";
import { ICONS } from "../icons";
import { branchesOf, choose, FILE_SORTS, folderIn, type Choice, type Chosen, type FileSort } from "../pass/choice";
import { withUpper } from "../pass/import";
import { lookOf } from "../pass/look";
import type { Vault } from "../pass/model";
import type { Split } from "../pass/split";
import { TEXT } from "../text";
import type { ImportSource } from "../transfer";
import { checkRow, FolderChecks } from "./checks";
import { button, el, icon, nameTile, vaultTile } from "./dom";
import type { ContextMenu } from "./popover";
import { menuTool } from "./tool";
import { listRow, longLine, overRows } from "./transfer-rows";

const SORT_WORDS: Record<FileSort, string> = { pictures: TEXT.sortPictures, media: TEXT.sortMedia, pdfs: TEXT.sortPdfs, others: TEXT.sortOthers };
const SPLITS: readonly { split: Split; label: string; hint: string }[] = [
  { split: "parts", label: TEXT.splitParts, hint: TEXT.splitPartsHint },
  { split: "headings", label: TEXT.splitHeadings, hint: TEXT.splitHeadingsHint },
  { split: "whole", label: TEXT.splitWhole, hint: TEXT.splitWholeHint },
];
/** The rows of the picture of the vault that fit beside the table. */
const LOOK_ROWS = 10;

/** A choice that is still being made. */
export interface Draft extends Choice {
  without: Set<string>;
  sorts: Set<FileSort>;
}

const amount = ({ count, size }: { count: number; size: number }): string => (count ? `${formatNumber(count)}, ${formatSize(size)}` : "0");

const foldersOf = (chosen: Chosen): number => withUpper([...chosen.notes.map(({ place }) => folderIn(place)), ...chosen.unlinked.keys()]).length;

/** How much a choice takes. */
export function sumOf(chosen: Chosen): string {
  const files = chosen.linked.length + [...chosen.unlinked.values()].flat().length;
  return [`${TEXT.notes}: ${formatNumber(chosen.notes.length)}`, `${TEXT.foldersWord}: ${formatNumber(foldersOf(chosen))}`, `${TEXT.filesWord}: ${formatNumber(files)}`].join("   ");
}

const part = (): HTMLElement => el("section", "transfer-part");
const title = (words: string): HTMLElement => el("h3", "transfer-title", [words]);

/** The first page: which folders, which files, and what becomes of long notes. */
export function whatPage(menu: ContextMenu, source: ImportSource, choice: Draft, changed: (chosen: Chosen) => void): HTMLElement {
  const { without, sorts } = choice;
  const files = part();
  const long = part();
  const over = part();
  const toggle = (sort: FileSort) => (): void => {
    if (!sorts.delete(sort)) sorts.add(sort);
    draw();
  };
  const draw = (): void => {
    const chosen = choose(source.notes, source.others, choice);
    const focused = files.contains(document.activeElement) ? [...files.querySelectorAll("button")].indexOf(document.activeElement as HTMLButtonElement) : -1;
    const unlinked = checkRow(TEXT.importUnlinked, amount(chosen.others), choice.unlinked, () => {
      choice.unlinked = !choice.unlinked;
      draw();
    });
    files.replaceChildren(
      title(TEXT.filesWord),
      ...FILE_SORTS.filter((sort) => chosen.sorts[sort].count).map((sort) => checkRow(SORT_WORDS[sort], amount(chosen.sorts[sort]), sorts.has(sort), toggle(sort))),
      ...(chosen.others.count ? [unlinked] : []),
      ...(choice.unlinked ? [el("p", "hint", [TEXT.importUnlinkedHint])] : []),
    );
    files.hidden = files.children.length < 2;
    if (focused >= 0) files.querySelectorAll("button")[focused]?.focus();
    const { label, hint } = SPLITS.find(({ split }) => split === choice.split)!;
    const items = SPLITS.map((one) => ({
      label: one.label,
      current: one.split === choice.split,
      run: () => {
        choice.split = one.split;
        draw();
      },
    }));
    const refused = choice.split === "whole" ? chosen.long.filter(({ fitsWhole }) => !fitsWhole) : [];
    long.hidden = !chosen.long.length;
    const longRows = [el("div", "setting", [title(TEXT.longWord), menuTool(menu, TEXT.longWord, "", () => items, label)]), el("p", "hint", [hint]), listRow(TEXT.longNotes, "", chosen.long.map(longLine)), listRow(TEXT.longRefused, "", refused.map(longLine))];
    long.replaceChildren(...longRows.filter((row) => row !== null));
    over.replaceChildren(...overRows(chosen).filter((row) => row !== null));
    over.hidden = !over.children.length;
    changed(chosen);
  };
  const atTop = source.notes.filter(({ file }) => !folderIn(file.place)).length;
  const branches = branchesOf(source.notes.map(({ file }) => file));
  const folders = branches.length ? el("section", "transfer-part", [title(TEXT.foldersWord), new FolderChecks(branches, atTop, without, draw).node]) : null;
  draw();
  return el("div", `transfer-columns${folders ? "" : " is-one"}`, [folders && el("div", "transfer-column", [folders]), el("div", "transfer-column", [files, long, over])]);
}

type MapLine = readonly [from: string, to: string, count: number | null];

/** What becomes of each kind of thing, with how many there are, and then what is left out. */
function mapLines(chosen: Chosen, { sorts, unlinked, split }: Draft): MapLine[] {
  const folders = foldersOf(chosen);
  const refused = split === "whole" ? chosen.long.filter(({ fitsWhole }) => !fitsWhole).length : 0;
  const loose = [...chosen.unlinked.values()].flat().length;
  const takes: MapLine[] = [
    [TEXT.mapFolder, TEXT.mapFolderTo, folders],
    [TEXT.mapNote, TEXT.mapNoteTo, chosen.notes.length - refused],
    [TEXT.mapFile, TEXT.mapFileTo, chosen.linked.length],
    [TEXT.mapLong, TEXT.mapLongTo, split === "whole" ? 0 : chosen.long.length],
    [TEXT.mapUnlinked, TEXT.mapUnlinkedTo, loose],
  ];
  const leaves: MapLine[] = [
    [TEXT.mapLong, TEXT.mapLeftOut, refused],
    ...FILE_SORTS.map((sort): MapLine => [SORT_WORDS[sort], TEXT.mapLeftOut, sorts.has(sort) ? 0 : chosen.sorts[sort].count]),
    [TEXT.mapUnlinked, TEXT.mapLeftOut, unlinked ? 0 : chosen.others.count],
    [TEXT.overSize, TEXT.mapLeftOut, chosen.big.length],
  ];
  return [...takes.filter(([, , count]) => count), [`[[${TEXT.mapNote}]]`, TEXT.mapLinkTo, null], ...leaves.filter(([, , count]) => count)];
}

/** Where the notes go: a new vault, or one that is there. */
export interface Place {
  target: Vault | null;
}

/** The second page: which vault, what becomes of what, and how the vault will look. */
export function wherePage(menu: ContextMenu, source: ImportSource, choice: Draft, vaults: readonly Vault[], place: Place): HTMLElement {
  const chosen = choose(source.notes, source.others, choice);
  const { name } = source.folder;
  const where = el("div", "transfer-where");
  const look = el("div", "transfer-look");
  let other = place.target ?? vaults[0];

  const pickRow = (lead: HTMLElement, words: string, hint: string, isOn: boolean, pick: () => void): HTMLButtonElement => {
    const row = button("transfer-pick", [lead, el("span", "row-title", [words]), el("span", "row-place", [hint])], pick);
    row.setAttribute("aria-pressed", String(isOn));
    return row;
  };
  const pick = (target: Vault | null) => (): void => {
    place.target = target;
    other = target ?? other;
    draw();
  };
  const draw = (): void => {
    const { target } = place;
    const items = vaults.map((vault) => ({ label: vault.name, lead: vaultTile(vault), current: vault === target, run: pick(vault) }));
    where.replaceChildren(
      pickRow(nameTile(name), name, TEXT.newVault, !target, pick(null)),
      ...(other ? [el("div", "transfer-other", [pickRow(vaultTile(other), other.name, TEXT.existingVault, target === other, pick(other)), vaults.length > 1 ? menuTool(menu, TEXT.existingVault, "", () => items) : null])] : []),
    );
    const { rows, more } = lookOf(source.notes.filter(({ file }) => !choice.without.has(folderIn(file.place))), LOOK_ROWS);
    const line = (lead: HTMLElement, words: string, count: string, depth: number): HTMLElement => {
      const row = el("div", "transfer-look-row", [lead, el("span", "row-title", [words]), el("span", "row-place", [count])]);
      row.style.setProperty("--depth", String(depth));
      return row;
    };
    look.replaceChildren(
      line(target ? vaultTile(target) : nameTile(name), target?.name ?? name, "", 0),
      ...rows.map(({ kind, name: words, depth, count }) => line(icon(kind === "folder" ? ICONS.folder : ICONS.note), words, count ? formatNumber(count) : "", depth)),
      ...(more ? [el("p", "hint", [`+ ${formatNumber(more)}`])] : []),
    );
  };
  draw();
  const table = el("table", "transfer-map", [el("tbody", "", mapLines(chosen, choice).map(([from, to, count]) => el("tr", to === TEXT.mapLeftOut ? "is-out" : "", [el("td", "", [from]), el("td", "", [to]), el("td", "", [count === null ? "" : formatNumber(count)])])))]);
  return el("div", "transfer-columns", [
    el("div", "transfer-column", [el("section", "transfer-part", [title(TEXT.importVault), where]), el("section", "transfer-part", [title(TEXT.importMap), table])]),
    el("div", "transfer-column", [el("section", "transfer-part", [title(TEXT.importLook), look, el("p", "hint", [TEXT.importHint])])]),
  ]);
}
