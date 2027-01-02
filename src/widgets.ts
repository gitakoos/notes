import { message, notify, store } from "./app-store";
import { whenLockChanges } from "./lock";
import { contentWidgets, pinWidget, showWidgets, type PlacedWidget } from "./pass/api";
import type { Note, Vault } from "./pass/model";
import { goneView, noteView, vaultView, type WidgetView } from "./pass/widget";
import { isPhone } from "./phone";
import { isReading, readVault } from "./reading";
import { settings } from "./settings";
import { canWrite, findNote } from "./state";
import { TEXT } from "./text";
import { vaultShape } from "./ui/vault-icons";
import { previewWords } from "./ui/preview";

/** After a change of the notes the widgets hear of it this soon. */
const PAUSE_MS = 1_000;
/** A tick that is still on its way to Proton is asked for again after this long, this many times. */
const TICK_MS = 3_000;
const TICK_ROUNDS = 10;

/** With the lock on a widget has only a name, unless the owner allowed more. */
const isCovered = (): boolean => settings().lock && !settings().widgetsPastLock;

const viewOfNote = (note: Note): WidgetView => noteView(note, isCovered(), canWrite(store.current, note.shareId));

const viewOfVault = (vault: Vault): WidgetView =>
  vaultView(vault, vaultShape(vault), (store.current.contents[vault.shareId]?.notes ?? []).filter((note) => note.local !== "draft").map((note) => ({ note, words: previewWords(note) })), isCovered(), TEXT.untitled);

/** The last tick the notes were read after. */
let seen = 0;
/** What each widget shows, as it was last told. */
const told = new Map<number, string>();
let isOver = false;
/** One telling after the other, so that the last one stays. */
let telling: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;

/** What a widget shows now; null while that is not known, and for one that has nothing chosen. */
function viewOf({ kind, shareId, noteId }: PlacedWidget): WidgetView | null {
  const { vaults, contents } = store.current;
  if (!shareId) return null;
  const vault = vaults.find((one) => one.shareId === shareId);
  if (kind === "vault") return vault ? (contents[shareId] || isCovered() ? viewOfVault(vault) : null) : goneView(kind, shareId, null);
  const note = noteId ? findNote(store.current, noteId) : undefined;
  if (note) return note.itemId ? viewOfNote(note) : null;
  return !vault || contents[shareId] ? goneView(kind, shareId, noteId) : null;
}

async function tell(): Promise<void> {
  if (store.current.phase !== "ready" || isOver) return;
  const { widgets } = await contentWidgets();
  const changed = widgets.flatMap((one) => {
    const view = viewOf(one);
    const words = JSON.stringify(view);
    if (!view || (told.get(one.widget) === words && !one.isStale)) return [];
    told.set(one.widget, words);
    return [{ widget: one.widget, ...view }];
  });
  if (!changed.length || isOver) return;
  // (one that was not reached is told again at the next change)
  await showWidgets(changed, seen).catch(() => changed.forEach(({ widget }) => told.delete(widget)));
}

/** Tells the widgets on the screen what changed for them. */
export function tellWidgets(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  telling = telling.then(tell).catch(() => undefined);
  return telling;
}

/** Reads a vault from now on: one that is being read already may have started before the tick was saved. */
async function readAnew(shareId: string): Promise<boolean> {
  if (isReading(shareId)) await readVault(shareId);
  return readVault(shareId);
}

/** Reads the notes again that were ticked on a widget, then tells the widgets. */
async function lookAgain(rounds = TICK_ROUNDS): Promise<void> {
  if (isOver || store.current.phase !== "ready") return;
  const { ticks } = await contentWidgets();
  const saved = ticks.filter(({ isSaved }) => isSaved);
  const read = await Promise.all([...new Set(saved.map(({ shareId }) => shareId))].map(readAnew));
  if (saved.length && read.every(Boolean)) {
    seen = Math.max(seen, ...saved.map(({ number }) => number));
    told.clear();
  }
  await tellWidgets();
  if (ticks.length > saved.length && rounds > 0) setTimeout(() => void lookAgain(rounds - 1).catch(() => undefined), TICK_MS);
}

/** Shows something else on a widget that is on the screen. False when the lock covers it, which the window then tells. */
async function choose(widget: number, view: WidgetView): Promise<boolean> {
  told.delete(widget);
  await showWidgets([{ widget, ...view }], seen);
  tellCovered();
  return !isCovered();
}

const tellCovered = (): void => {
  if (isCovered()) notify("ok", TEXT.widgetCovered);
};

export const putNoteOn = (widget: number, note: Note): Promise<boolean> => choose(widget, viewOfNote(note));
export const putVaultOn = (widget: number, vault: Vault): Promise<boolean> => choose(widget, viewOfVault(vault));

/** Asks the home screen for a new widget. */
const pin = (view: WidgetView): void =>
  void pinWidget(view).then(
    (isAsked) => (isAsked ? tellCovered() : notify("error", TEXT.widgetByHand)),
    (error) => notify("error", message(error)),
  );

export const pinNote = (note: Note): void => pin(viewOfNote(note));
export const pinVault = (vault: Vault): void => pin(viewOfVault(vault));

/** From the start of a sign-out no widget is told anything; `false` when it did not come to that. */
export async function stopWidgets(on: boolean): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  isOver = on;
  if (on) await telling;
}

/** Keeps the widgets of the home screen as the notes are. */
export function watchWidgets(): void {
  if (!isPhone) return;
  const look = (): void => void lookAgain().catch(() => undefined);
  let known = { contents: store.current.contents, vaults: store.current.vaults };
  let isStarted = false;
  store.subscribe(({ phase, contents, vaults }) => {
    if (phase !== "ready") return;
    if (!isStarted) {
      isStarted = true;
      look();
    } else if (contents !== known.contents || vaults !== known.vaults) timer ??= setTimeout(() => void tellWidgets(), PAUSE_MS);
    known = { contents, vaults };
  });
  whenLockChanges(() => void tellWidgets());
  document.addEventListener("visibilitychange", () => {
    // (leaving is when the widgets are looked at, so they are told before the page sleeps)
    if (document.visibilityState === "hidden") void tellWidgets();
    else look();
  });
}
