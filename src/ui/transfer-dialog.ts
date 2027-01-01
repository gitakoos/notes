import { message } from "../app-store";
import { formatNumber } from "../format";
import { log } from "../log";
import { choose, EVERYTHING, FILE_SORTS, type Chosen } from "../pass/choice";
import type { Vault } from "../pass/model";
import { addVault } from "../places";
import { TEXT } from "../text";
import { chooseSource, dropRefused, exportVault, forgetSource, importInto, type Exported, type Imported, type ImportSource } from "../transfer";
import { button, el } from "./dom";
import { sumOf, whatPage, wherePage, type Draft, type Place } from "./import-pages";
import type { ContextMenu } from "./popover";
import { failureList, overRows } from "./transfer-rows";
import { countLine, currentTransfer, TransferWindow } from "./transfer-window";

let isChoosing = false;

const countRow = (name: string, count: number): HTMLElement | null => (count ? countLine(name, formatNumber(count)) : null);
const problemRow = (words: string): HTMLElement => el("p", "hint is-error", [words]);

const importedRows = ({ notes, files, same, left, rest, failures }: Imported, chosen: Chosen): (HTMLElement | null)[] => [
  el("div", "transfer-counts", [countRow(TEXT.notes, notes), countRow(TEXT.attachments, files), countRow(TEXT.importSame, same)]),
  failureList([...failures, ...(rest ? [{ name: `${TEXT.notes}: ${formatNumber(rest)}`, why: TEXT.importRest }] : [])]),
  ...[left ? el("div", "setting", [el("span", "", [TEXT.importLeft]), el("span", "setting-value", [formatNumber(left)])]) : null, ...overRows(chosen)],
];
const exportedRows = ({ notes, files, secrets, rest, problem, failures }: Exported): (HTMLElement | null)[] => [
  problem ? problemRow(problem) : null,
  rest ? el("p", "hint", [TEXT.exportPartial]) : null,
  el("div", "transfer-counts", [countRow(TEXT.notes, notes), countRow(TEXT.attachments, files), countRow(TEXT.importRest, rest), countRow(TEXT.exportSecrets, secrets)]),
  failureList(failures),
];

/** Asks for a folder, what of it comes over and where to, then takes it over. */
export async function openImport(menu: ContextMenu, vaults: readonly Vault[], openVault: (shareId: string) => void, fail: (error: unknown) => void): Promise<void> {
  if (isChoosing) return;
  const running = currentTransfer();
  if (running) return running.open();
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
  const place: Place = { target: vaults.find(({ name, local }) => name === from.folder.name && !local) ?? null };
  let shareId = "";
  /** The vault was made here for this import, not chosen: only then may it go when Proton refuses it. */
  let isOwn = false;
  const view = new TransferWindow(menu, { title: TEXT.importNotes, steps: [TEXT.importWhat, TEXT.importWhere, TEXT.importStart], running: TEXT.importing, over: TEXT.imported, hint: TEXT.importCloses }, () => {
    forgetSource(from);
    if (isOwn) dropRefused(shareId);
  });
  const close = (): HTMLElement => button("pill", TEXT.close, () => view.close());
  if (!from.notes.length) return view.show({ rows: [el("p", "hint", [TEXT.importNothing])], buttons: [close()] });

  const start = async (): Promise<void> => {
    if (!shareId) {
      isOwn = !place.target;
      shareId = place.target?.shareId ?? addVault(from.folder.name); // (another try goes on in the same new vault)
    }
    const again = (isMain: boolean): HTMLElement => button(`pill${isMain ? " pill-strong" : ""}`, TEXT.retry, () => void start());
    try {
      const done = await view.run((transfer) => importInto(from, choice, shareId, transfer));
      log("transfer", "imported", { notes: done.notes, files: done.files, same: done.same, rest: done.rest, failed: done.failures.length });
      const open = button("pill pill-strong", TEXT.open, () => {
        view.close();
        openVault(done.shareId);
      });
      shareId = done.shareId;
      const isPartial = done.rest > 0 || done.failures.length > 0;
      view.show({ step: 2, title: TEXT.imported, rows: importedRows(done, choose(from.notes, from.others, choice)), words: isPartial ? TEXT.importAgain : "", buttons: [close(), isPartial && again(false), open] });
    } catch (error) {
      view.show({ step: 2, rows: [problemRow(message(error))], words: TEXT.importAgain, buttons: [close(), again(true)] });
    }
  };

  const sum = el("span");
  const next = button("pill pill-strong", TEXT.next, () => showWhere());
  const what = whatPage(menu, from, choice, (chosen) => {
    sum.textContent = sumOf(chosen);
    next.disabled = !chosen.notes.length;
  });
  const showWhat = (): void => view.show({ rows: [what], words: sum, buttons: [button("pill", TEXT.cancel, () => view.close()), next] });
  const showWhere = (): void => view.show({ step: 1, rows: [wherePage(menu, from, choice, vaults, place)], words: TEXT.importPauses, buttons: [button("pill", TEXT.back, showWhat), button("pill pill-strong", TEXT.importStart, () => void start())] });
  showWhat();
}

/** Says what the files will be, then writes them where the user chooses. */
export function openExport(menu: ContextMenu, { shareId, name }: Vault): void {
  const running = currentTransfer();
  if (running) return running.open();
  const view = new TransferWindow(menu, { title: `${TEXT.exportNotes}: ${name}`, steps: [], running: TEXT.exporting, over: TEXT.exported, hint: "" });
  const close = (className = "pill", words = TEXT.close): HTMLElement => button(className, words, () => view.close());
  const start = async (): Promise<void> => {
    try {
      const done = await view.run((transfer) => exportVault(shareId, name, transfer));
      if (!done) return view.close();
      log("transfer", "exported", { notes: done.notes, files: done.files, rest: done.rest, failed: done.failures.length });
      view.show({ title: done.rest ? TEXT.exportNotes : TEXT.exported, rows: exportedRows(done), buttons: [close("pill pill-strong")] });
    } catch (error) {
      view.show({ title: TEXT.exportNotes, rows: [problemRow(message(error))], buttons: [close()] });
    }
  };
  view.show({ rows: [el("p", "hint", [TEXT.exportHint])], buttons: [close("pill", TEXT.cancel), button("pill pill-strong", TEXT.chooseFolder, () => void start())] });
}
