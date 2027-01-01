import { busy, message, notify, store } from "./app-store";
import { hideApp, setWidgetPlace, showKeyboard, takeErrand, type Errand } from "./pass/api";
import type { Vault } from "./pass/model";
import { placeName, placeState } from "./pass/widget";
import { readVault } from "./reading";
import { canWrite } from "./state";
import { TEXT } from "./text";
import { vaultTile } from "./ui/dom";
import type { MenuItem } from "./ui/popover";
import { folderChoices } from "./ui/prompts";

/** What the window does for a widget. */
export interface ErrandWindow {
  /** Closes what is open over the page. */
  clear(): void;
  search(): void;
  /** Asks a question with a few choices. */
  ask(question: string, choices: MenuItem[]): void;
  /** Opens a place and today's note in it. */
  writeDaily(shareId: string, folderId: string | null): void;
}

/** Does what the widgets on the home screen ask for, once the vaults are there. */
export class Errands {
  private waiting: Errand | null = null;
  /** The one that runs; a newer one takes its place. */
  private current: Errand | null = null;

  constructor(private readonly window: ErrandWindow) {
    store.subscribe(() => {
      if (this.waiting) queueMicrotask(() => this.start());
    });
  }

  async take(): Promise<void> {
    this.waiting = (await takeErrand()) ?? this.waiting;
    this.start();
  }

  private start(): void {
    const errand = this.waiting;
    if (!errand || store.current.phase !== "ready" || store.current.locked) return;
    this.waiting = null;
    this.current = errand;
    this.window.clear();
    void this.run(errand).catch((error) => notify("error", message(error)));
  }

  private async run(errand: Errand): Promise<void> {
    if (errand.kind === "place") return this.askVault(errand);
    if (errand.kind === "daily") return this.writeDaily(errand);
    this.window.search();
    await showKeyboard();
  }

  private async writeDaily(errand: Errand): Promise<void> {
    const { shareId, folderId } = errand;
    const { vaults, contents } = store.current;
    if (shareId && placeState(errand, vaults, contents) === "unread") await this.read(shareId);
    if (this.current !== errand) return;
    if (!shareId || placeState(errand, vaults, store.current.contents) !== "ready" || !canWrite(store.current, shareId)) return this.askVault(errand);
    this.window.writeDaily(shareId, folderId);
    await showKeyboard();
    await this.keep(errand.widget, shareId, folderId);
  }

  private askVault(errand: Errand): void {
    const vaults = store.current.vaults.filter((vault) => !vault.local && vault.access !== "view");
    if (!vaults.length) return notify("error", TEXT.noVaults);
    this.window.ask(
      TEXT.widgetVault,
      vaults.map((vault) => ({ label: vault.name, lead: vaultTile(vault), current: vault.shareId === errand.shareId, run: () => void this.askFolder(errand, vault).catch((error) => notify("error", message(error))) })),
    );
  }

  private async askFolder(errand: Errand, { shareId }: Vault): Promise<void> {
    await this.read(shareId);
    if (this.current !== errand) return;
    const choose = (folderId: string | null): void => void this.settle({ ...errand, shareId, folderId }).catch((error) => notify("error", message(error)));
    const folders = store.current.contents[shareId]!.folders.filter((folder) => !folder.local);
    if (folders.length) this.window.ask(TEXT.widgetFolder, folderChoices(folders, errand.shareId === shareId ? errand.folderId : undefined, choose));
    else choose(null);
  }

  /** The widget has its place: today's note opens when that was asked for, otherwise the home screen comes back. */
  private async settle(errand: Errand): Promise<void> {
    this.current = errand;
    if (errand.kind === "daily") return this.writeDaily(errand);
    await this.keep(errand.widget, errand.shareId!, errand.folderId);
    await hideApp();
  }

  private async read(shareId: string): Promise<void> {
    if (!store.current.contents[shareId]) await busy(TEXT.loadingNotes, () => readVault(shareId));
    if (!store.current.contents[shareId]) throw new Error(store.current.offline ? TEXT.offline : TEXT.refreshFailed);
  }

  private async keep(widget: number, shareId: string, folderId: string | null): Promise<void> {
    const vault = store.current.vaults.find((v) => v.shareId === shareId);
    if (vault) await setWidgetPlace(widget, shareId, folderId, placeName(vault, store.current.contents[shareId]?.folders ?? [], folderId));
  }
}
