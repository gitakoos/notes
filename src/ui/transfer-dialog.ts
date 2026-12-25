import { message } from "../app-store";
import { track } from "../background";
import { ICONS } from "../icons";
import type { Vault } from "../pass/model";
import { addVault } from "../places";
import { TEXT } from "../text";
import { chooseSource, exportVault, forgetSource, importInto, type Exported, type Failure, type Imported, type ImportSource, type Progress, type Transfer } from "../transfer";
import { openDialog } from "./dialog";
import { button, el, nameTile, type Child } from "./dom";
import type { ContextMenu } from "./popover";
import { menuTool } from "./tool";

const MAX_FAILURES = 50;

/** One small window from the question to the result: what stands in it changes. While something runs only its button stops it. */
class TransferDialog {
  private readonly body = el("div", "transfer");
  private readonly dialog: HTMLDialogElement;
  private isRunning = false;

  constructor(menu: ContextMenu, onClose: () => void) {
    this.dialog = openDialog("dialog-transfer", [this.body], onClose, () => this.isRunning || menu.isOpen);
  }

  show(title: string, rows: Child[], buttons: Child[]): void {
    this.body.replaceChildren(el("h2", "dialog-title", [title]), ...rows.filter((row): row is Node | string => row !== null && row !== false), el("div", "dialog-actions", buttons));
  }

  close(): void {
    this.dialog.close();
  }

  /** Does the work and shows how far it is; it stops after the step it is at. */
  async run<T>(title: string, work: (transfer: Transfer) => Promise<T>): Promise<T> {
    let isStopped = false;
    const count = el("p", "hint", [TEXT.preparing]);
    const bar = el("div", "progress is-on");
    const stop = button("pill", TEXT.askStop, () => {
      isStopped = stop.disabled = true;
      count.textContent = TEXT.stopping;
    });
    this.show(title, [count, el("div", "transfer-bar", [bar])], [stop]);
    this.isRunning = true;
    try {
      const step = ({ done, total }: Progress): void => {
        if (!isStopped) count.textContent = `${done} / ${total}`;
        bar.style.setProperty("--done", String(total ? done / total : 0));
      };
      return await track(work({ step, isStopped: () => isStopped }), true);
    } finally {
      this.isRunning = false;
    }
  }
}

const countRow = (name: string, count: number): HTMLElement | null => (count ? el("div", "setting", [el("span", "", [name]), el("span", "setting-value", [String(count)])]) : null);

/** What did not come over, each with the reason. */
function failureList(failures: readonly Failure[]): HTMLElement | null {
  if (!failures.length) return null;
  const more = failures.length - MAX_FAILURES;
  return el("div", "transfer-failures", [
    el("p", "hint is-error", [`${TEXT.notTransferred} ${failures.length}`]),
    ...failures.slice(0, MAX_FAILURES).map(({ name, why }) => el("p", "hint", [`${name}: ${why}`])),
    more > 0 && el("p", "hint", [`+ ${more}`]),
  ]);
}

const importedRows = ({ notes, files, same, left, failures }: Imported): (HTMLElement | null)[] => [countRow(TEXT.notes, notes), countRow(TEXT.attachments, files), countRow(TEXT.importSame, same), countRow(TEXT.importLeft, left), failureList(failures)];
const exportedRows = ({ notes, files, secrets, failures }: Exported): (HTMLElement | null)[] => [countRow(TEXT.notes, notes), countRow(TEXT.attachments, files), countRow(TEXT.exportSecrets, secrets), failureList(failures)];

/** Asks for a folder and where its notes go, then takes them over. */
export async function openImport(menu: ContextMenu, vaults: readonly Vault[], openVault: (shareId: string) => void, fail: (error: unknown) => void): Promise<void> {
  let source: ImportSource | null;
  try {
    source = await chooseSource();
  } catch (error) {
    return fail(error);
  }
  if (!source) return;
  const chosen = source;
  const dialog = new TransferDialog(menu, () => forgetSource(chosen));
  const close = (): HTMLElement => button("pill", TEXT.close, () => dialog.close());
  if (!chosen.notes.length) return dialog.show(TEXT.importNotes, [el("p", "hint", [TEXT.importNothing])], [close()]);
  let target: Vault | null = null;
  let place = "";
  const start = async (): Promise<void> => {
    place ||= target?.shareId ?? addVault(chosen.folder.name); // (another try goes on in the same new vault)
    try {
      const done = await dialog.run(TEXT.importing, (transfer) => importInto(chosen, place, transfer));
      const open = button("pill pill-strong", TEXT.open, () => {
        dialog.close();
        openVault(done.shareId);
      });
      dialog.show(TEXT.imported, importedRows(done), [close(), open]);
    } catch (error) {
      dialog.show(TEXT.importNotes, [el("p", "hint is-error", [message(error)]), el("p", "hint", [TEXT.importAgain])], [close(), button("pill pill-strong", TEXT.retry, () => void start())]);
    }
  };
  const draw = (): void => {
    const choose = (vault: Vault | null) => (): void => {
      target = vault;
      draw();
    };
    const newVault = `${TEXT.newVault}: ${chosen.folder.name}`;
    const items = [{ label: newVault, icon: ICONS.add, current: !target, run: choose(null) }, ...vaults.map((vault) => ({ label: vault.name, lead: nameTile(vault.name), current: vault === target, run: choose(vault) }))];
    dialog.show(
      TEXT.importNotes,
      [
        countRow(TEXT.notes, chosen.notes.length),
        countRow(TEXT.foldersWord, chosen.folders.length),
        countRow(TEXT.otherFiles, chosen.others.length),
        el("div", "setting", [el("span", "", [TEXT.importInto]), menuTool(menu, TEXT.importInto, "", () => items, target?.name ?? newVault)]),
        el("p", "hint", [TEXT.importHint]),
      ],
      [button("pill", TEXT.cancel, () => dialog.close()), button("pill pill-strong", TEXT.importStart, () => void start())],
    );
  };
  draw();
}

/** Says what the files will be, then writes them where the user chooses. */
export function openExport(menu: ContextMenu, { shareId, name }: Vault): void {
  const dialog = new TransferDialog(menu, () => undefined);
  const start = async (): Promise<void> => {
    try {
      const done = await dialog.run(TEXT.exporting, (transfer) => exportVault(shareId, name, transfer));
      if (!done) return dialog.close();
      dialog.show(TEXT.exported, exportedRows(done), [button("pill pill-strong", TEXT.close, () => dialog.close())]);
    } catch (error) {
      dialog.show(TEXT.exportNotes, [el("p", "hint is-error", [message(error)])], [button("pill", TEXT.close, () => dialog.close())]);
    }
  };
  dialog.show(`${TEXT.exportNotes}: ${name}`, [el("p", "hint", [TEXT.exportHint])], [button("pill", TEXT.cancel, () => dialog.close()), button("pill pill-strong", TEXT.chooseFolder, () => void start())]);
}
