import { message } from "../app-store";
import { askOwner, setLock } from "../lock";
import { lockHost, type LockKind } from "../pass/api";
import { isPhone } from "../phone";
import { changeSettings, LOCK_AFTER, settings, type LockAfter } from "../settings";
import { TEXT } from "../text";
import { button, el } from "./dom";
import { passwordLine } from "./password-line";
import type { ContextMenu } from "./popover";
import { choiceRow, group } from "./setting-rows";
import { menuTool } from "./tool";
import { tellWidgets } from "../widgets";

const MIN_PASSWORD = 8;
const HINTS: Record<LockKind, string> = { hello: TEXT.lockHello, device: TEXT.lockDevice, password: TEXT.lockPassword, none: isPhone ? TEXT.lockNoDevice : TEXT.lockNoHello };

const nameOf = (after: LockAfter): string => (after ? `${after} ${TEXT.minutes}` : isPhone ? TEXT.rightAway : TEXT.whenMinimized);

/** The app lock: on, off, and after how long. Making it weaker asks for the owner first. */
export function lockSettings(menu: ContextMenu): HTMLElement {
  const node = group(null, []);
  const rows = node.querySelector<HTMLElement>(".settings-rows")!;
  let kind: LockKind = "none";

  const draw = (problem = "", form: HTMLElement | null = null): void => {
    const { lock, lockAfter } = settings();
    const isLocking = lock && kind !== "none";
    const turn = button("pill", isLocking ? TEXT.turnOff : TEXT.turnOn, () => void (isLocking ? asOwner(() => setLock(false)) : turnOn()));
    turn.disabled = kind === "none";
    const after = menuTool(menu, TEXT.lockAfter, "", () => LOCK_AFTER.map((minutes) => ({ label: nameOf(minutes), checked: minutes === lockAfter, run: () => choose(minutes) })), nameOf(lockAfter));
    rows.replaceChildren(
      ...[
        el("div", "setting", [el("span", "", [TEXT.lock]), turn]),
        form,
        isLocking && !form ? el("div", "setting", [el("span", "", [TEXT.lockAfter]), after]) : null,
        isLocking && !form && isPhone ? choiceRow(TEXT.widgetsPastLock, [["off", TEXT.off], ["on", TEXT.on]], settings().widgetsPastLock ? "on" : "off", (value) => showOnWidgets(value === "on")) : null,
        isLocking && !form && isPhone ? el("p", "hint", [TEXT.widgetsPastLockHint]) : null,
        problem ? el("p", "hint is-error", [problem]) : null,
        el("p", "hint", [HINTS[kind]]),
      ].filter((row) => row !== null),
    );
    form?.querySelector("input")?.focus();
  };

  /** Runs something once the owner is known, asked in the way of this system. */
  const asOwner = async (run: () => void): Promise<void> => {
    const answer = async (password?: string): Promise<string> => {
      const isKnown = (await askOwner(password)) !== "refused";
      if (!isKnown) return password === undefined ? TEXT.notUnlocked : TEXT.wrongPassword;
      run();
      draw();
      return "";
    };
    if (kind === "password") return draw("", passwordLine((password) => answer(password).catch(message)));
    draw(await answer().catch(message));
  };

  const choose = (after: LockAfter): void => {
    const change = (): void => {
      changeSettings({ lockAfter: after });
      draw();
    };
    // (a computer that locks when minimized does not lock when it is left alone, so that is not stricter than a time)
    const isStricter = after <= settings().lockAfter && (after > 0 || isPhone);
    if (isStricter) change();
    else void asOwner(change);
  };

  const showOnWidgets = (on: boolean): void => {
    const change = (): void => {
      changeSettings({ widgetsPastLock: on });
      void tellWidgets();
      draw();
    };
    if (on) void asOwner(change);
    else change();
  };

  const turnOn = (): Promise<void> | void => (kind === "password" ? draw("", newPassword()) : asOwner(() => setLock(true)));

  const newPassword = (): HTMLElement => {
    const field = (label: string): HTMLInputElement => {
      const input = el("input", "field-input");
      input.type = "password";
      input.autocomplete = "off";
      input.setAttribute("aria-label", label);
      return input;
    };
    const [first, again] = [field(TEXT.newPassword), field(TEXT.passwordAgain)];
    const problem = el("p", "hint is-error");
    const save = el("button", "pill pill-line", [TEXT.turnOn]);
    save.type = "submit";
    const form = el("form", "dialog-form", [
      el("label", "field-label", [TEXT.newPassword, first]),
      el("label", "field-label", [TEXT.passwordAgain, again]),
      problem,
      el("div", "field-buttons", [button("pill", TEXT.cancel, () => draw()), save]),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const wrong = [...first.value].length < MIN_PASSWORD ? TEXT.passwordShort : first.value !== again.value ? TEXT.passwordDiffers : "";
      problem.textContent = wrong;
      if (wrong) return;
      void lockHost.setPassword(first.value).then(
        () => {
          setLock(true);
          draw();
        },
        (error) => (problem.textContent = message(error)),
      );
    });
    return form;
  };

  draw();
  void lockHost.kind().then((known) => {
    kind = known;
    draw();
  });
  return node;
}
