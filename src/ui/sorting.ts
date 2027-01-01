import { ICONS } from "../icons";
import { naturalSort, NOTE_ORDERS, VAULT_ORDERS, type NoteOrder, type Sort, type VaultOrder } from "../pass/sort";
import { changeSettings, settings } from "../settings";
import { TEXT } from "../text";
import type { ContextMenu, MenuItem } from "./popover";
import { menuTool } from "./tool";

const LABELS: Record<NoteOrder | VaultOrder, string> = { modified: TEXT.byModified, created: TEXT.byCreated, title: TEXT.byTitle, name: TEXT.byName, recent: TEXT.byRecent, notes: TEXT.byNotes };

function sortItems<By extends NoteOrder | VaultOrder>(orders: readonly By[], sort: Sort<By>, choose: (sort: Sort<By>) => void): MenuItem[] {
  return [
    ...orders.map((by) => ({ label: LABELS[by], checked: by === sort.by, run: () => choose(by === sort.by ? sort : naturalSort(by)) })),
    { label: TEXT.ascending, checked: sort.asc, divider: true, run: () => choose({ ...sort, asc: true }) },
    { label: TEXT.descending, checked: !sort.asc, run: () => choose({ ...sort, asc: false }) },
  ];
}

const noteSortItems = (redraw: () => void): MenuItem[] =>
  sortItems(NOTE_ORDERS, settings().noteSort, (noteSort) => {
    changeSettings({ noteSort });
    redraw();
  });

const vaultSortItems = (redraw: () => void): MenuItem[] =>
  sortItems(VAULT_ORDERS, settings().vaultSort, (vaultSort) => {
    changeSettings({ vaultSort });
    redraw();
  });

/** The order of the notes, in the sidebar and in a folder's list. */
export const noteSortTool = (menu: ContextMenu, redraw: () => void): HTMLButtonElement => menuTool(menu, TEXT.sort, ICONS.sort, () => noteSortItems(redraw));

export const vaultSortTool = (menu: ContextMenu, redraw: () => void): HTMLButtonElement => menuTool(menu, TEXT.sort, ICONS.sort, () => vaultSortItems(redraw));

/** On a phone sorting is a row of the page's menu, with a sheet of its own. */
export const noteSortItem = (menu: ContextMenu, redraw: () => void): MenuItem => ({ label: TEXT.sort, icon: ICONS.sort, hint: LABELS[settings().noteSort.by], run: () => menu.ask(TEXT.sort, noteSortItems(redraw)) });

export const vaultSortItem = (menu: ContextMenu, redraw: () => void): MenuItem => ({ label: TEXT.sort, icon: ICONS.sort, hint: LABELS[settings().vaultSort.by], run: () => menu.ask(TEXT.sort, vaultSortItems(redraw)) });
