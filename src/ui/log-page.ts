import { message, notify } from "../app-store";
import { logHeader, logName } from "../log";
import { logHost } from "../pass/api";
import { TEXT } from "../text";
import { button, el } from "./dom";
import { group } from "./setting-rows";

/** The log as it would be sent, with the ways to take it along. */
export function logRows(): HTMLElement[] {
  const text = el("pre", "log-text");
  text.tabIndex = 0;
  const failed = (error: unknown): void => notify("error", message(error));
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(await logHost.text(await logHeader()));
    notify("ok", TEXT.copied);
  };
  const save = async (): Promise<void> => {
    if (await logHost.save(await logHeader(), logName(new Date()))) notify("ok", TEXT.logSaved);
  };
  void logHeader()
    .then((header) => logHost.text(header))
    .then((words) => {
      text.textContent = words;
      text.scrollTop = text.scrollHeight;
    }, failed);
  return [
    group(null, [el("p", "setting-words", [TEXT.logHint]), el("div", "log-tools", [button("pill pill-line", TEXT.save, () => void save().catch(failed)), button("pill pill-line", TEXT.copy, () => void copy().catch(failed))])]),
    text,
  ];
}
