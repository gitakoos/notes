import { message } from "../app-store";
import { whenUnlocked } from "../lock";
import { TEXT } from "../text";
import { button, el } from "./dom";
import { removeFaded } from "./motion";

/** A window over the app; while that is locked it waits. Escape and a click beside it close it, unless it is `held`. */
export function openDialog(className: string, children: HTMLElement[], onClose: () => void = () => undefined, held: () => boolean = () => false): HTMLDialogElement {
  const dialog = el("dialog", `dialog ${className}`, [el("div", "dialog-body", children)]);
  dialog.addEventListener("mousedown", (event) => {
    if (event.target === dialog && !held()) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && held()) event.preventDefault();
  });
  dialog.addEventListener("cancel", (event) => {
    if (held()) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    void removeFaded(dialog);
    onClose();
  });
  document.body.append(dialog);
  whenUnlocked(() => dialog.isConnected && dialog.showModal());
  return dialog;
}

/** Closes a window as Escape does: not while it is held. */
export function cancelDialog(dialog: HTMLDialogElement): void {
  if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
}

export const isDialogOpen = (): boolean => document.querySelector("dialog[open]") !== null;

export interface Question {
  title: string;
  text?: string;
  /** The fields to fill in, in order. */
  fields?: { label: string; value?: string; secret?: boolean; check?: (value: string) => string | null }[];
  action: string;
  isDanger?: boolean;
  /** Stands in the place of the text while it is done, for what can take long. */
  running?: string;
  /** Does it with the values; the dialog stays open with the message when it fails. */
  run: (...values: string[]) => Promise<void>;
}

/** Asks for the values of a few fields, or only for a yes. */
export function ask({ title, text, fields = [], action, isDanger = false, running, run }: Question): void {
  const inputs = fields.map(({ label, value = "", secret }) => {
    const input = el("input", "field-input");
    input.type = secret ? "password" : "text";
    input.value = value;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", label);
    return input;
  });
  const words = text ? el("p", "hint", [text]) : null;
  words?.setAttribute("aria-live", "polite");
  const problem = el("p", "hint is-error");
  problem.hidden = true;
  const confirm = el("button", `pill ${isDanger ? "pill-danger" : "pill-strong"}`, [action]);
  confirm.type = "submit";
  const cancel = button("pill", TEXT.cancel, () => dialog.close());
  let isRunning = false;
  const setRunning = (on: boolean): void => {
    isRunning = cancel.disabled = confirm.disabled = on;
    confirm.classList.toggle("is-busy", on);
    if (words && text && running) words.textContent = on ? running : text;
    if (on) problem.hidden = true;
  };
  const complain = (words: string): void => {
    problem.textContent = words;
    problem.hidden = false;
  };
  const sync = (): void => void (confirm.disabled = inputs.some((input) => !input.value.trim()));
  const form = el("form", "dialog-form", [
    el("h2", "dialog-title", [title]),
    words,
    ...fields.map((field, index) => el("label", "field-label", [field.label, inputs[index]!])),
    problem,
    el("div", "dialog-actions", [cancel, confirm]),
  ]);
  form.addEventListener("input", sync);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = inputs.map((input) => input.value.trim());
    const wrong = fields.map((field, index) => field.check?.(values[index]!) ?? null).find(Boolean);
    if (wrong) return complain(wrong);
    setRunning(true);
    void run(...values).then(
      () => dialog.close(),
      (error) => {
        setRunning(false);
        sync();
        complain(message(error));
      },
    );
  });
  const dialog = openDialog("dialog-ask", [form], undefined, () => isRunning);
  sync();
  inputs[0]?.focus();
  inputs[0]?.select();
}
