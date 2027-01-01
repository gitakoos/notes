import { formatAge, formatTime, formatWhen } from "../format";
import { ICONS } from "../icons";
import type { Folder, Note, Vault } from "../pass/model";
import type { Deed, Upload } from "../pass/uploads";
import { markOf, problemOf } from "../pass/waiting";
import { saveStatus } from "../save-status";
import { findNote, isHomeless, localPlaces, notSentNotes, placeOf, type AppState } from "../state";
import { TEXT } from "../text";
import { SAVE_WORDS } from "./account-bar";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, vaultTile, type Child } from "./dom";
import { noteIcon } from "./kinds";
import type { ContextMenu } from "./popover";
import { deleteHomeless } from "./prompts";
import { group } from "./setting-rows";

const DEEDS: Record<Deed, string> = {
  made: TEXT.deedMade,
  changed: TEXT.deedChanged,
  moved: TEXT.deedMoved,
  renamed: TEXT.deedRenamed,
  trashed: TEXT.deedTrashed,
  deleted: TEXT.deedDeleted,
  file: TEXT.attached,
  fileDropped: TEXT.fileDropped,
  field: TEXT.deedField,
  fieldDropped: TEXT.fieldDropped,
};

const GLYPHS = { note: ICONS.note, folder: ICONS.folder, vault: ICONS.vaults } as const;

const lines = (name: string, under: string, isWrong = false): HTMLElement => el("span", "sync-lines", [el("span", "sync-name", [name]), el("span", `sync-under${isWrong ? " is-error" : ""}`, [under])]);

/** What waits to be saved to Proton and why, and what reached it from here. It is drawn again when any of that changes. */
export class SyncPage {
  readonly node = el("div", "sync");
  private drawn: readonly unknown[] = [];

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly openNote: (id: string) => void,
  ) {}

  render(state: AppState): void {
    const seen = [state.contents, state.vaults, state.uploads, state.changing, state.refreshing, state.offline, state.refreshedAt];
    if (seen.every((value, at) => value === this.drawn[at]) && this.drawn.length) return;
    this.drawn = seen;
    this.node.replaceChildren(this.standing(state), ...this.waiting(state), ...this.done(state));
  }

  private standing(state: AppState): HTMLElement {
    const { status, waiting } = saveStatus(state);
    const words = waiting > 1 ? `${SAVE_WORDS[status]} (${waiting})` : SAVE_WORDS[status];
    const when = state.offline ? TEXT.offline : state.refreshedAt ? formatTime(state.refreshedAt) : "";
    const send = waiting ? button("pill", TEXT.saveNow, () => this.actions.saveNow()) : button("pill", TEXT.refresh, () => this.actions.reload());
    send.disabled = state.refreshing || status === "saving";
    return group(null, [el("div", "setting", [el("span", status === "failed" ? "is-error" : "", [words]), el("span", "setting-value", [when, send])])]);
  }

  private waiting(state: AppState): HTMLElement[] {
    const { vaults, folders } = localPlaces(state);
    const rows = [...vaults.map((vault) => this.vaultRow(vault)), ...folders.map((folder) => this.folderRow(folder)), ...notSentNotes(state).map((note) => this.noteRow(state, note))];
    return rows.length ? [group(TEXT.notSaved, rows)] : [];
  }

  private vaultRow({ shareId, name, problem, local }: Vault): HTMLElement {
    return this.row(ICONS.vaults, lines(name, problem ?? TEXT.dirty, local === "failed"), local === "failed" && this.again(() => this.actions.retryPlace(shareId)));
  }

  private folderRow({ id, name, problem, local }: Folder): HTMLElement {
    return this.row(ICONS.folder, lines(name, problem ?? TEXT.dirty, local === "failed"), local === "failed" && this.again(() => this.actions.retryPlace(id)));
  }

  private noteRow(state: AppState, note: Note): HTMLElement {
    const isLost = isHomeless(state, note);
    const isRefused = state.vaults.some(({ shareId, local }) => shareId === note.shareId && local === "failed");
    const mark = markOf(note);
    const isFailed = mark === "failed";
    const why = isFailed ? (problemOf(note) ?? TEXT.notSaved) : mark === "pending" ? TEXT.pending : TEXT.dirty;
    const place = placeOf(state, note) || TEXT.deletedVault;
    const title = note.title || TEXT.untitled;
    const words = isLost ? lines(title, note.problem ?? TEXT.vaultGone, true) : lines(title, `${place}, ${why}`, isFailed);
    const others = state.vaults.filter(({ shareId, local, access }) => shareId !== note.shareId && local !== "failed" && access !== "view");
    const choices = others.map((vault) => ({ label: vault.name, lead: vaultTile(vault), run: () => this.actions.rehome(note.id, vault.shareId) }));
    const move = button("pill", TEXT.moveTo, () => this.menu.toggleUnder(move, choices, "end"));
    move.hidden = !choices.length;
    const tools = isLost
      ? [move, iconButton(TEXT.trash, ICONS.trash, () => deleteHomeless(this.actions, note))]
      : [isFailed && (problemOf(note) === TEXT.noPermission || isRefused) && move, isFailed && this.again(() => this.actions.retryNote(note.id))];
    return this.row(noteIcon(note), isLost ? words : button("sync-open", words, () => this.openNote(note.id)), ...tools);
  }

  private readonly again = (run: () => void): HTMLElement => button("pill", TEXT.retry, run);

  private row(glyph: string, words: HTMLElement, ...tools: Child[]): HTMLElement {
    return el("div", "setting sync-row", [icon(glyph), words, ...tools]);
  }

  private done(state: AppState): HTMLElement[] {
    const { uploads } = state;
    const hint = el("p", "hint", [uploads.length ? TEXT.syncHint : TEXT.nothingUploaded]);
    if (!uploads.length) return [group(TEXT.uploaded, [hint])];
    const days = new Map<string, Upload[]>();
    for (const upload of uploads) {
      const day = formatAge(new Date(upload.at).toISOString());
      days.set(day, [...(days.get(day) ?? []), upload]);
    }
    const clear = button("pill", TEXT.clearHistory, () => this.actions.clearUploads());
    return [
      group(null, [el("div", "setting", [el("span", "setting-name", [`${TEXT.uploaded} (${uploads.length})`]), clear]), hint]),
      ...[...days].map(([day, inside]) => group(day, inside.map((upload) => this.uploadRow(state, upload)))),
    ];
  }

  private uploadRow(state: AppState, { at, deed, thing, id, name, place }: Upload): HTMLElement {
    const words = lines(name || TEXT.untitled, [DEEDS[deed], place].filter(Boolean).join(", "));
    const isThere = thing === "note" && findNote(state, id) !== undefined;
    return this.row(GLYPHS[thing], isThere ? button("sync-open", words, () => this.openNote(id)) : words, el("span", "setting-value", [formatWhen(at)]));
  }
}
