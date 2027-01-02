import { ICONS } from "../icons";
import { TEXT } from "../text";
import { el, icon } from "./dom";

/** A field for a password with an arrow in it, and the line under it that tells when it is wrong. `send` gives what to say, empty when it was right. */
export function passwordLine(send: (password: string) => Promise<string>, words = "", label: string = TEXT.unlock): HTMLFormElement {
  const input = el("input", "field-input");
  input.type = "password";
  input.autocomplete = "off";
  input.placeholder = TEXT.password;
  input.setAttribute("aria-label", TEXT.password);
  const submit = el("button", "icon-button", [icon(ICONS.chevronRight)]);
  submit.type = "submit";
  submit.title = label;
  submit.setAttribute("aria-label", label);
  submit.disabled = true;
  const problem = el("p", "hint is-error", [words]);
  problem.setAttribute("role", "status");
  const form = el("form", "password-line", [el("div", "pdf-key", [input, submit]), problem]);
  form.addEventListener("input", () => {
    submit.disabled = !input.value;
    problem.textContent = "";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit.disabled = input.disabled = true;
    void send(input.value).then((words) => {
      problem.textContent = words;
      input.disabled = false;
      input.value = "";
      input.focus();
    });
  });
  return form;
}
