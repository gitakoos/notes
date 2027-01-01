import type { Vault } from "../pass/model";
import { isPhone } from "../phone";
import { realId } from "../places";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon, vaultTile, VAULT_COLORS } from "./dom";
import type { ContextMenu } from "./popover";
import { VAULT_ICONS, vaultIcon } from "./vault-icons";

/** Where a vault stands in the window now: its row, its card, or the button of the open one. */
const rowOf = (shareId: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>(`[data-vault="${CSS.escape(shareId)}"]`)].find((row) => row.getClientRects().length) ?? null;

const numbers = (count: number): number[] => Array.from({ length: count }, (_, at) => at + 1);

/** The colours and icons a vault can have in Proton Pass, where its menu was. A click changes it at once, and the menu stays for another try. */
export function openVaultLook(menu: ContextMenu, actions: Actions, vault: Vault): void {
  const { shareId } = vault;
  const node = el("div", "vault-look");
  const choice = (className: string, label: string, isChosen: boolean, content: HTMLElement | null, run: () => void): HTMLButtonElement => {
    const one = button(className, [content], run);
    one.setAttribute("aria-label", label);
    one.setAttribute("aria-pressed", String(isChosen));
    return one;
  };
  const draw = (color: number | undefined, chosen: number | undefined): void => {
    const colors = numbers(VAULT_COLORS).map((number) => {
      const swatch = choice("look-color", `${TEXT.vaultColor} ${number}`, number === color, null, () => {
        actions.changeVault(shareId, { color: number });
        draw(number, chosen);
      });
      swatch.style.setProperty("--tint", `var(--vault-${number})`);
      return swatch;
    });
    const icons = numbers(VAULT_ICONS).map((number) =>
      choice("look-icon", `${TEXT.vaultIcon} ${number}`, number === chosen, icon(vaultIcon(number)), () => {
        actions.changeVault(shareId, { icon: number });
        draw(color, number);
      }),
    );
    if (color) node.style.setProperty("--tint", `var(--vault-${color})`);
    const at = [...node.querySelectorAll("button")].indexOf(document.activeElement as HTMLButtonElement);
    const head = isPhone && el("div", "sheet-head", [vaultTile({ ...vault, color, icon: chosen }), el("span", "row-title", [vault.name])]);
    node.replaceChildren(...(head ? [head] : []), el("h2", "group-name", [TEXT.vaultColor]), el("div", "look-colors", colors), el("h2", "group-name", [TEXT.vaultIcon]), el("div", "look-icons", icons));
    if (at >= 0) node.querySelectorAll("button")[at]?.focus();
  };
  draw(vault.color, vault.icon);
  menu.openBeside(() => rowOf(realId(shareId)), node);
}
