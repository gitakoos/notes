import { message, notify, store } from "../app-store";
import { track } from "../background";
import { formatNumber, formatSize } from "../format";
import { ICONS } from "../icons";
import { branchesOf, choose, EVERYTHING, FILE_SORTS, folderIn, type Choice, type Chosen, type FileSort } from "../pass/choice";
import { withUpper } from "../pass/import";
import type { Vault } from "../pass/model";
import type { Split } from "../pass/split";
import { addVault } from "../places";
import { log } from "../log";
import { TEXT } from "../text";
import { chooseSource, dropRefused, exportVault, forgetSource, importInto, type Exported, type Failure, type Imported, type ImportSource, type Progress, type Transfer } from "../transfer";
import { checkRow, FolderChecks } from "./checks";
import { openDialog } from "./dialog";
import { button, el, icon, vaultTile, type Child } from "./dom";
import type { ContextMenu } from "./popover";
import { menuTool } from "./tool";

/** The one transfer there can be at a time. */
let current: TransferDialog | null = null;
let isChoosing = false;

/** One window from the question to the result: what stands in it changes. Closed while something runs, it goes on in the background, and the row in the sidebar opens it again. */
class TransferDialog {
  private readonly body = el("div", "transfer");
  private dialog: HTMLDialogElement | null = null;
  isRunning = false;
  /** Ends the work after the step it is at. */
  stop: () => void = () => undefined;

  constructor(
    private readonly menu: ContextMenu,
    private readonly ended: () => void,
  ) {
    current = this;
    this.open();
  }

  open(): void {
    if (this.dialog) return;
    this.dialog = openDialog("dialog-transfer", [this.body], () => this.closed(), () => this.menu.isOpen);
  }

  private closed(): void {
    this.dialog = null;
    if (this.isRunning) return;
    current = null;
    store.set({ transfer: null });
    this.ended();
  }

  show(title: string, rows: Child[], buttons: Child[]): void {
    this.body.replaceChildren(el("h2", "dialog-title", [title]), el("div", "transfer-rows", rows), el("div", "dialog-actions", buttons));
  }

  close(): void {
    this.dialog?.close();
  }

  /** Does the work and shows how far it is; it stops after the step it is at. */
  async run<T>(title: string, work: (transfer: Transfer) => Promise<T>, over: string): Promise<T> {
    let isStopped = false;
    let shown = TEXT.preparing;
    const now = el("p", "hint transfer-now", [shown]);
    const bar = el("div", "progress is-on");
    const counts = el("div", "transfer-counts");
    const stop = button("pill", TEXT.askStop, () => this.stop());
    this.stop = () => {
      isStopped = stop.disabled = true;
      now.textContent = TEXT.stopping;
    };
    this.show(title, [el("div", "transfer-bar", [bar]), now, counts], [stop, button("pill pill-strong", TEXT.importBackground, () => this.close())]);
    this.isRunning = true;
    store.set({ transfer: { title, part: 0, isOver: false } });
    const step = (progress: Progress): void => {
      shown = progress.now || shown;
      if (!isStopped) now.textContent = shown;
      const [done, total] = progress.counts.reduce(([d, t], one) => [d + one.done, t + one.total], [0, 0] as [number, number]);
      const part = total ? done / total : 0;
      bar.style.setProperty("--done", String(part));
      counts.replaceChildren(...progress.counts.map(({ label, done, total }) => valueRow(label, `${formatNumber(done)} / ${formatNumber(total)}`)));
      store.set({ transfer: { title, part, isOver: false } });
    };
    const rests = (isResting: boolean): void => {
      if (!isStopped) now.textContent = isResting ? TEXT.importRests : shown;
    };
    try {
      const result = await track(work({ step, rests, isStopped: () => isStopped }), true);
      this.isOver(over);
      return result;
    } catch (error) {
      this.isOver(message(error), true);
      throw error;
    } finally {
      this.isRunning = false;
    }
  }

  /** Tells the end when the window is not open to show it. */
  private isOver(words: string, isError = false): void {
    store.set({ transfer: { title: words, part: 1, isOver: true } });
    if (!this.dialog) notify(isError ? "error" : "ok", words);
  }
}

/** Opens the window of what runs, or of what it ended with. */
export const showTransfer = (): void => current?.open();
export const isTransferring = (): boolean => current?.isRunning === true;
export const stopTransfer = (): void => void (isTransferring() && current?.stop());

const valueRow = (name: string, value: string): HTMLElement => el("div", "setting", [el("span", "", [name]), el("span", "setting-value", [value])]);
const countRow = (name: string, count: number): HTMLElement | null => (count ? valueRow(name, formatNumber(count)) : null);

/** What did not come over, each with the reason. */
function failureList(failures: readonly Failure[]): HTMLElement | null {
  if (!failures.length) return null;
  return el("div", "transfer-list", [
    el("p", "hint is-error", [`${TEXT.notTransferred} ${failures.length}`]),
    ...failures.map(({ name, why }) => el("p", "hint", [`${name}: ${why}`])),
  ]);
}

/** A count that opens to the names behind it. */
function listRow(title: string, hint: string, lines: readonly string[]): HTMLElement | null {
  if (!lines.length) return null;
  const head = el("summary", "setting", [el("span", "", [title]), el("span", "setting-value", [formatNumber(lines.length), icon(ICONS.chevronDown)])]);
  return el("details", "transfer-more", [head, hint ? el("p", "hint", [hint]) : null, el("div", "transfer-list", lines.map((line) => el("p", "hint", [line])))]);
}

const longLine = ({ name, length }: { name: string; length: number }): string => `${name}: ${formatNumber(length)}`;

/** What is over a limit and not cut, by name and with how long or how big it is. */
const overRows = ({ titles, big }: Chosen): (HTMLElement | null)[] => [listRow(TEXT.longTitles, TEXT.longTitlesHint, titles.map(longLine)), listRow(TEXT.overSize, TEXT.overSizeHint, big.map(({ name, size }) => `${name}: ${formatSize(size)}`))];

const importedRows = ({ notes, files, same, left, rest, failures }: Imported, chosen: Chosen): (HTMLElement | null)[] => [countRow(TEXT.notes, notes), countRow(TEXT.attachments, files), countRow(TEXT.importSame, same), countRow(TEXT.importRest, rest), rest ? el("p", "hint", [TEXT.importAgain]) : null, countRow(TEXT.importLeft, left), failureList(failures), ...overRows(chosen)];
const exportedRows = ({ notes, files, secrets, rest, problem, failures }: Exported): (HTMLElement | null)[] => [
  problem ? el("p", "hint is-error", [problem]) : null,
  rest ? el("p", "hint", [TEXT.exportPartial]) : null,
  countRow(TEXT.notes, notes),
  countRow(TEXT.attachments, files),
  countRow(TEXT.importRest, rest),
  countRow(TEXT.exportSecrets, secrets),
  failureList(failures),
];

const SORT_WORDS: Record<FileSort, string> = { pictures: TEXT.sortPictures, media: TEXT.sortMedia, pdfs: TEXT.sortPdfs, others: TEXT.sortOthers };
const SPLITS: readonly { split: Split; label: string; hint: string }[] = [
  { split: "parts", label: TEXT.splitParts, hint: TEXT.splitPartsHint },
  { split: "headings", label: TEXT.splitHeadings, hint: TEXT.splitHeadingsHint },
  { split: "whole", label: TEXT.splitWhole, hint: TEXT.splitWholeHint },
];

const part = (title: string, rows: Child[]): HTMLElement => el("section", "transfer-part", [el("h3", "transfer-title", [title]), ...rows]);

const amount = ({ count, size }: { count: number; size: number }): string => (count ? `${formatNumber(count)}, ${formatSize(size)}` : "0");

/** A choice that is still being made. */
interface Draft extends Choice {
  without: Set<string>;
  sorts: Set<FileSort>;
}

/** The questions before an import: where to, which folders, which files, and what becomes of long notes. */
function choiceRows(menu: ContextMenu, source: ImportSource, choice: Draft, where: HTMLElement, changed: (chosen: Chosen) => void): HTMLElement[] {
  const { without, sorts } = choice;
  const files = el("div", "transfer-part");
  const long = el("div", "transfer-part");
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
      el("h3", "transfer-title", [TEXT.filesWord]),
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
    long.replaceChildren(
      ...[
        el("h3", "transfer-title", [TEXT.longWord]),
        listRow(TEXT.longNotes, "", chosen.long.map(longLine)),
        el("div", "setting", [el("p", "hint", [hint]), menuTool(menu, TEXT.longWord, "", () => items, label)]),
        listRow(TEXT.longRefused, "", refused.map(longLine)),
      ].filter((row) => row !== null),
    );
    changed(chosen);
  };
  const atTop = source.notes.filter(({ file }) => !folderIn(file.place)).length;
  const branches = branchesOf(source.notes.map(({ file }) => file));
  const folders = branches.length ? part(TEXT.foldersWord, [new FolderChecks(branches, atTop, without, draw).node]) : null;
  draw();
  return [where, folders, files, long, el("p", "hint", [TEXT.importHint])].filter((row) => row !== null);
}

/** Asks for a folder, where its notes go and what of it, then takes them over. */
export async function openImport(menu: ContextMenu, vaults: readonly Vault[], openVault: (shareId: string) => void, fail: (error: unknown) => void): Promise<void> {
  if (isChoosing) return;
  if (current) return current.open();
  let source: ImportSource | null;
  isChoosing = true;
  try {
    source = await chooseSource();
  } catch (error) {
    return fail(error);
  } finally {
    isChoosing = false;
  }
  if (!source) return;
  const from = source;
  const choice: Draft = { ...EVERYTHING, without: new Set(), sorts: new Set(FILE_SORTS) };
  const dialog = new TransferDialog(menu, () => {
    forgetSource(from);
    if (isOwn) dropRefused(place);
  });
  const close = (): HTMLElement => button("pill", TEXT.close, () => dialog.close());
  if (!from.notes.length) return dialog.show(TEXT.importNotes, [el("p", "hint", [TEXT.importNothing])], [close()]);
  let target = vaults.find(({ name, local }) => name === from.folder.name && !local) ?? null;
  let place = "";
  /** The vault was made here for this import, not chosen: only then may it go when Proton refuses it. */
  let isOwn = false;
  const start = async (): Promise<void> => {
    if (!place) {
      isOwn = !target;
      place = target?.shareId ?? addVault(from.folder.name); // (another try goes on in the same new vault)
    }
    try {
      const done = await dialog.run(TEXT.importing, (transfer) => importInto(from, choice, place, transfer), TEXT.imported);
      log("transfer", "imported", { notes: done.notes, files: done.files, same: done.same, rest: done.rest, failed: done.failures.length });
      const open = button("pill pill-strong", TEXT.open, () => {
        dialog.close();
        openVault(done.shareId);
      });
      const again = done.rest || done.failures.length ? button("pill", TEXT.retry, () => void start()) : null;
      place = done.shareId;
      dialog.show(TEXT.imported, importedRows(done, choose(from.notes, from.others, choice)), [close(), again, open]);
    } catch (error) {
      dialog.show(TEXT.importNotes, [el("p", "hint is-error", [message(error)]), el("p", "hint", [TEXT.importAgain])], [close(), button("pill pill-strong", TEXT.retry, () => void start())]);
    }
  };
  const where = el("div");
  const newVault = `${TEXT.newVault}: ${from.folder.name}`;
  const drawWhere = (): void => {
    const pick = (vault: Vault | null) => (): void => {
      target = vault;
      drawWhere();
    };
    const items = [{ label: newVault, icon: ICONS.add, current: !target, run: pick(null) }, ...vaults.map((vault) => ({ label: vault.name, lead: vaultTile(vault), current: vault === target, run: pick(vault) }))];
    where.replaceChildren(el("div", "setting", [el("span", "", [TEXT.importInto]), menuTool(menu, TEXT.importInto, "", () => items, target?.name ?? newVault)]));
  };
  drawWhere();
  const sum = el("p", "hint transfer-sum");
  const go = button("pill pill-strong", TEXT.importStart, () => void start());
  const over = el("div", "transfer-part");
  const rows = choiceRows(menu, from, choice, where, (chosen) => {
    const files = chosen.linked.length + [...chosen.unlinked.values()].flat().length;
    const folders = withUpper(chosen.notes.map(({ place: at }) => folderIn(at))).length;
    sum.textContent = [`${TEXT.notes}: ${formatNumber(chosen.notes.length)}`, `${TEXT.foldersWord}: ${formatNumber(folders)}`, `${TEXT.filesWord}: ${formatNumber(files)}`].join("   ");
    go.disabled = !chosen.notes.length;
    over.replaceChildren(...overRows(chosen).filter((row) => row !== null));
    over.hidden = !over.children.length;
  });
  dialog.show(TEXT.importNotes, [...rows, over], [sum, button("pill", TEXT.cancel, () => dialog.close()), go]);
}

/** Says what the files will be, then writes them where the user chooses. */
export function openExport(menu: ContextMenu, { shareId, name }: Vault): void {
  if (current) return current.open();
  const dialog = new TransferDialog(menu, () => undefined);
  const start = async (): Promise<void> => {
    try {
      const done = await dialog.run(TEXT.exporting, (transfer) => exportVault(shareId, name, transfer), TEXT.exported);
      if (!done) return dialog.close();
      log("transfer", "exported", { notes: done.notes, files: done.files, rest: done.rest, failed: done.failures.length });
      dialog.show(done.rest ? TEXT.exportNotes : TEXT.exported, exportedRows(done), [button("pill pill-strong", TEXT.close, () => dialog.close())]);
    } catch (error) {
      dialog.show(TEXT.exportNotes, [el("p", "hint is-error", [message(error)])], [button("pill", TEXT.close, () => dialog.close())]);
    }
  };
  dialog.show(`${TEXT.exportNotes}: ${name}`, [el("p", "hint", [TEXT.exportHint])], [button("pill", TEXT.cancel, () => dialog.close()), button("pill pill-strong", TEXT.chooseFolder, () => void start())]);
}
