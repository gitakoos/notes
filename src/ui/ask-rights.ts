import { store } from "../app-store";
import { chosenVaults, isAtWork } from "../assistant-reach";
import { ICONS } from "../icons";
import { changeAssistant, settings, type Asks, type Rights } from "../settings";
import { TEXT } from "../text";
import { checkRow } from "./checks";
import { el } from "./dom";
import type { MenuItem } from "./popover";
import { choiceRow, group } from "./setting-rows";

const RIGHTS: readonly [keyof Rights, string][] = [
  ["search", TEXT.rightSearch],
  ["make", TEXT.rightMake],
  ["change", TEXT.rightChange],
];

const setRight = (right: keyof Rights, isOn: boolean): void => changeAssistant({ rights: { ...settings().assistant.rights, [right]: isOn } });

/** The vaults with a box each. "All" takes the later ones along; without one of them it is a list again. */
function vaultRows(): HTMLElement {
  const node = el("div", "check-tree");
  const choose = (assistantVaults: "all" | readonly string[]): void => {
    store.set({ assistantVaults });
    draw();
  };
  const draw = (): void => {
    const { vaults, assistantVaults } = store.current;
    const chosen = new Set(chosenVaults(store.current).map(({ shareId }) => shareId));
    const toggle = (id: string): void => choose(vaults.map(({ shareId }) => shareId).filter((shareId) => (shareId === id ? !chosen.has(id) : chosen.has(shareId))));
    node.replaceChildren(
      checkRow(TEXT.allVaults, "", assistantVaults === "all" ? true : chosen.size ? "mixed" : false, () => choose(assistantVaults === "all" ? [] : "all")),
      ...vaults.map(({ shareId, name, access }) => checkRow(name, access === "view" ? TEXT.viewOnly : "", chosen.has(shareId), () => toggle(shareId))),
    );
  };
  draw();
  return node;
}

/** What the assistant may do in the notes, when it asks, and in which vaults. */
export function rightsRows(): HTMLElement[] {
  const { rights, asks } = settings().assistant;
  const right = ([name, label]: (typeof RIGHTS)[number]): HTMLElement => choiceRow(label, [["off", TEXT.off], ["on", TEXT.on]], rights[name] ? "on" : "off", (value) => setRight(name, value === "on"));
  const times: [Asks, string][] = [
    ["always", TEXT.asksAlways],
    ["changes", TEXT.asksChanges],
    ["never", TEXT.asksNever],
  ];
  return [
    group(null, [...RIGHTS.map(right), el("p", "hint", [TEXT.rightsHint])]),
    group(null, [choiceRow(TEXT.asksFirst, times, asks, (value) => changeAssistant({ asks: value })), el("p", "hint", [TEXT.asksHint])]),
    group(TEXT.rightVaults, [vaultRows(), el("p", "hint", [TEXT.rightVaultsHint])]),
  ];
}

/** The same rights as a short menu, with the way to the page. */
export function rightsMenu(openPage: () => void, changed: () => void): MenuItem[] {
  const { rights } = settings().assistant;
  const { vaults, assistantVaults } = store.current;
  const count = chosenVaults(store.current).length;
  const toggle = (name: keyof Rights): void => {
    setRight(name, !rights[name]);
    if (!rights[name] && !isAtWork()) openPage();
    changed();
  };
  return [
    ...RIGHTS.map(([name, label]) => ({ label, checked: rights[name], run: () => toggle(name) })),
    { label: TEXT.rightVaults, icon: ICONS.vaults, hint: assistantVaults === "all" ? TEXT.allVaults : `${count}/${vaults.length}`, divider: true, run: openPage },
  ];
}
