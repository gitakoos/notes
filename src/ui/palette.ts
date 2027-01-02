import { ICONS } from "../icons";
import { last } from "../last";
import type { Note } from "../pass/model";
import { findInNote, findInTexts, findNotes, findRanges, snippetOf, wholeText, type Range, type Snippet } from "../pass/search";
import { isPhone } from "../phone";
import { allNotes, findNote, isRead, lastNotes, openNote, placeOf, type AppState } from "../state";
import { TEXT } from "../text";
import { settings } from "../settings";
import { findVaults, switchVaults } from "../vaults";
import type { Actions } from "./actions";
import { openDialog } from "./dialog";
import { button, el, emptyPlace, icon, iconButton, takeWordsAsTyped, vaultTile } from "./dom";
import { noteIcon } from "./kinds";
import type { ContextMenu, MenuItem } from "./popover";
import { menuTool } from "./tool";

/** How many of a kind are shown, and how many more a click on "more" adds. */
const STEP = 20;
const MAX_RECENT = 6;
const MAX_VAULTS = 5;
/** Without a word a phone lists this many notes, and nothing else. */
const LAST_NOTES = 8;
/** Places listed in the open note; with more than this the word is too common to look through. */
const MAX_HITS = 200;
/** The search starts this long after the last letter. */
const TYPING_MS = 80;

/** Where the search looks: everywhere, only in titles, only in texts, or in the open note. */
export type Scope = "all" | "title" | "text" | "note";

/** In place of opening what is found, one note is picked. */
export interface Pick {
  question: string;
  run(note: Note): void;
}

/** The search over the window: without a word the last notes, the new notes and the vaults, with one what has it, the titles first. On a phone it is a page with one plain list. */
export function openPalette(state: AppState, actions: Actions, menu: ContextMenu, firstScope: Scope, reveal: (range: Range) => void, pick?: Pick): void {
  const openFound = (note: Note): void => (pick ? pick.run(note) : actions.openNote(note.id));
  const open = isPhone ? undefined : openNote(state);
  const scopes: { scope: Scope; label: string; ask: string }[] = [
    { scope: "all", label: TEXT.scopeAll, ask: pick?.question ?? TEXT.searchAll },
    { scope: "title", label: TEXT.scopeTitle, ask: TEXT.searchTitles },
    { scope: "text", label: TEXT.scopeText, ask: TEXT.searchTexts },
    ...(open ? [{ scope: "note" as const, label: TEXT.scopeNote, ask: TEXT.searchNote }] : []),
  ];
  // (a widget shows notes Proton has, and nothing of the other kinds)
  const isOffered = (note: Note): boolean => !pick || (!note.kind && note.itemId !== null);
  let scope = firstScope;
  let current = 0;
  /** How many rows each group shows. */
  let limits: Record<string, number> = {};
  const input = el("input", "palette-input");
  input.type = "search";
  takeWordsAsTyped(input);
  const results = el("div", "choices");
  const clear = iconButton(TEXT.clearWord, ICONS.close, () => {
    input.value = "";
    drawFromTop();
    input.focus();
  });

  const run = (action: () => void) => (): void => {
    dialog.close();
    action();
  };
  const row = (lead: HTMLElement | null, name: HTMLElement | string, detail: HTMLElement | string, action: () => void): HTMLButtonElement => {
    const b = button("choice", [lead, typeof name === "string" ? el("span", "choice-name", [name]) : name, typeof detail === "string" ? el("span", "choice-detail", [detail]) : detail], action);
    b.tabIndex = -1;
    return b;
  };
  const shown = ({ before, hit, after }: Snippet): HTMLElement => el("span", "choice-text", [before, el("mark", "", [hit]), after]);

  const noteRow = (note: Note): HTMLElement => {
    const title = note.title || TEXT.untitled;
    const open = run(() => openFound(note));
    if (!isPhone) return row(icon(noteIcon(note)), title, placeOf(state, note), open);
    const b = row(icon(noteIcon(note)), el("span", "choice-two", [el("span", "choice-name", [title]), el("span", "choice-text", [placeOf(state, note)])]), "", open);
    b.classList.add("is-tall");
    return b;
  };
  const textRow = (note: Note): HTMLElement => {
    const snippet = snippetOf(note, input.value);
    const name = el("span", "choice-two", [el("span", "choice-name", [note.title || TEXT.untitled]), snippet && shown(snippet)]);
    const b = row(
      icon(noteIcon(note)),
      name,
      isPhone ? "" : placeOf(state, note),
      run(() => {
        openFound(note);
        if (pick) return;
        const range = snippet && findRanges(wholeText(note), snippet.hit)[0];
        if (range) reveal(range);
      }),
    );
    b.classList.add("is-tall");
    return b;
  };
  const vaultRow = (vault: AppState["vaults"][number]): HTMLElement => row(vaultTile(vault), vault.name, "", run(() => actions.openVault(vault.shareId)));

  const group = <T>(title: string, items: readonly T[], toRow: (item: T) => HTMLElement, step = STEP): HTMLElement[] => {
    if (!items.length) return [];
    const limit = limits[title] ?? step;
    const left = items.length - limit;
    const more = (): void => {
      limits = { ...limits, [title]: limit + STEP };
      const at = current;
      draw();
      point(at);
    };
    return [...(isPhone ? [] : [el("h2", "group-name", [title])]), ...items.slice(0, limit).map(toRow), ...(left > 0 ? [row(null, `${TEXT.showMore} (${left})`, "", more)] : [])];
  };

  const start = (): HTMLElement[] => {
    if (scope === "note") return [];
    if (isPhone) return lastNotes(state, pick ? STEP : LAST_NOTES).filter(isOffered).map(noteRow);
    const recent = state.recent.map((id) => findNote(state, id)).filter((note) => note !== undefined);
    const write = isRead(state) ? [row(icon(ICONS.noteAdd), TEXT.newNote, el("kbd", "", ["Ctrl+N"]), run(() => actions.newNote())), row(icon(ICONS.today), TEXT.dailyNote, el("kbd", "", ["Ctrl+D"]), run(() => actions.dailyNote()))] : [];
    return [
      ...write,
      ...group(TEXT.recent, recent.slice(0, MAX_RECENT), noteRow),
      ...group(TEXT.vaults, switchVaults(state, settings(), last().recentVaults, MAX_VAULTS), vaultRow),
      ...(state.vaults.length > MAX_VAULTS ? [row(icon(ICONS.vaults), TEXT.allVaults, String(state.vaults.length), run(() => actions.chooseVault()))] : []),
    ];
  };
  const found = (query: string): HTMLElement[] => {
    if (scope === "note" && open) return findInNote(wholeText(open), query, MAX_HITS).map(({ from, to, snippet }) => row(null, shown(snippet), "", run(() => reveal({ from, to }))));
    const notes = allNotes(state).filter(isOffered).sort((a, b) => Number(b.shareId === state.vaultId) - Number(a.shareId === state.vaultId));
    if (scope === "text") return group(TEXT.inText, findInTexts(notes, query), textRow);
    const { inTitle, inText } = findNotes(notes, query);
    const titles = group(TEXT.inTitle, inTitle, noteRow);
    if (scope === "title") return titles;
    const vaults = pick ? [] : group(TEXT.vaults, findVaults(state.vaults, query), vaultRow, MAX_VAULTS);
    return [...(isPhone ? [vaults, titles] : [titles, vaults]).flat(), ...group(TEXT.inText, inText, textRow)];
  };

  const choices = (): HTMLElement[] => [...results.querySelectorAll<HTMLElement>(".choice")];
  const point = (index: number): void => {
    const rows = choices();
    current = Math.max(0, Math.min(index, rows.length - 1));
    rows.forEach((node, at) => node.classList.toggle("is-current", at === current));
    rows[current]?.scrollIntoView({ block: "nearest" });
  };
  const draw = (): void => {
    const query = input.value;
    const rows = query.trim() ? found(query) : start();
    const top = results.scrollTop;
    clear.hidden = !query;
    const isEmpty = !rows.length && (isPhone || query.trim() !== "");
    results.replaceChildren(...(isEmpty ? [isPhone ? emptyPlace(ICONS.search, query.trim() ? TEXT.noMatch : TEXT.noNotes) : el("p", "hint", [query.trim() ? TEXT.noMatch : TEXT.noNotes])] : rows));
    results.scrollTop = top;
  };
  let waiting = 0;
  const drawFromTop = (): void => {
    clearTimeout(waiting);
    waiting = 0;
    limits = {};
    draw();
    results.scrollTop = 0;
    point(0);
  };

  const where = el("div");
  const choose = (value: Scope): void => {
    scope = value;
    const { label, ask } = scopes.find((s) => s.scope === value)!;
    const items = (): MenuItem[] => scopes.map((s) => ({ label: s.label, checked: s.scope === value, run: () => choose(s.scope) }));
    const tool = menuTool(menu, `${TEXT.filter} (Tab)`, ICONS.filter, items, value === "all" ? "" : label);
    tool.tabIndex = -1;
    tool.addEventListener("mousedown", (event) => event.preventDefault());
    if (!isPhone) where.replaceChildren(tool);
    input.placeholder = ask;
    input.setAttribute("aria-label", ask);
    drawFromTop();
    input.focus();
  };

  // (quick typing waits for its last letter)
  input.addEventListener("input", () => {
    clearTimeout(waiting);
    waiting = window.setTimeout(drawFromTop, TYPING_MS);
  });
  input.addEventListener("keydown", (event) => {
    if (waiting && ["Enter", "ArrowDown", "ArrowUp"].includes(event.key)) drawFromTop();
    const isCtrl = event.ctrlKey && !event.altKey && !event.shiftKey;
    if (event.key === "Escape" && !menu.isOpen) dialog.close();
    else if (event.key === "Escape") menu.hide();
    else if (isCtrl && event.key.toLowerCase() === "f") choose(open ? "note" : "all");
    else if (isCtrl && event.key.toLowerCase() === "k") choose("all");
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") point(current + (event.key === "ArrowDown" ? 1 : -1));
    else if (event.key === "Enter") choices()[current]?.click();
    else if (event.key === "Tab") choose(scopes[(scopes.findIndex((s) => s.scope === scope) + (event.shiftKey ? scopes.length - 1 : 1)) % scopes.length]!.scope);
    else return;
    event.preventDefault();
  });
  results.addEventListener("mousemove", (event) => {
    const at = choices().indexOf((event.target as HTMLElement).closest<HTMLElement>(".choice")!);
    if (at >= 0 && at !== current) point(at);
  });
  const dialog = openDialog("palette", [el(isPhone ? "div" : "label", "palette-head", isPhone ? [iconButton(TEXT.back, ICONS.back, () => dialog.close()), input, clear] : [icon(ICONS.search), input, where]), results]);
  choose(firstScope);
}
