import { message } from "../app-store";
import { formatWhen } from "../format";
import { ICONS } from "../icons";
import { pastVersions } from "../pass/history";
import type { History, Note, PastVersion } from "../pass/model";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { openDialog } from "./dialog";
import { button, el, iconButton } from "./dom";
import { Editor, SILENT } from "./editor";
import type { ContextMenu } from "./popover";
import { menuTool } from "./tool";

/** Shows the earlier versions of a note, one at a time, to copy from or to go back to. */
export function openVersions(menu: ContextMenu, actions: Actions, note: Note): void {
  const text = new Editor("", SILENT);
  const title = el("h1", "note-title");
  const page = el("div", "version-page", [title, el("div", "note-body", [text.view.dom])]);
  const content = el("div", "viewer", [el("div", "skeleton viewer-loading")]);
  content.tabIndex = -1;
  content.autofocus = true;
  const choice = el("div", "version-choice");
  let isClosed = false;

  const say = (words: string, isError = false): void => content.replaceChildren(el("p", `hint${isError ? " is-error" : ""}`, [words]));
  const show = (versions: readonly PastVersion[], at: number, unopened: number): void => {
    const version = versions[at]!;
    title.textContent = version.title || TEXT.untitled;
    text.setText(version.text);
    const copy = iconButton(TEXT.copyText, ICONS.copy, () => actions.copy(version.text));
    const restore = button("pill pill-strong", TEXT.restore, () => {
      actions.restore(note.id, { title: version.title, text: version.text });
      dialog.close();
    });
    const when = menuTool(menu, TEXT.versions, "", () => versions.map(({ time }, index) => ({ label: formatWhen(time * 1000), checked: index === at, run: () => show(versions, index, unopened) })), formatWhen(version.time * 1000));
    const newer = iconButton(TEXT.newerVersion, ICONS.chevronUp, () => show(versions, at - 1, unopened));
    const older = iconButton(TEXT.olderVersion, ICONS.chevronDown, () => show(versions, at + 1, unopened));
    newer.disabled = at === 0;
    older.disabled = at === versions.length - 1;
    choice.replaceChildren(when, ...(isPhone ? [] : [newer, older]), copy, restore);
    content.replaceChildren(page, ...(unopened ? [el("p", "hint", [`${TEXT.versionsUnopened} ${unopened}`])] : []));
    content.scrollTop = 0;
  };
  const start = (history: History): void => {
    const versions = pastVersions(history, note);
    if (versions.length) show(versions, 0, history.unopened);
    else say(TEXT.noVersions);
  };

  const close = iconButton(isPhone ? TEXT.back : TEXT.close, isPhone ? ICONS.back : ICONS.close, () => dialog.close());
  const name = el("div", "viewer-name", [el("h2", "", [TEXT.versions])]);
  const dialog = openDialog(
    "dialog-file dialog-versions",
    [el("header", "viewer-bar", isPhone ? [close, name] : [name, close]), choice, content],
    () => {
      isClosed = true;
      text.view.destroy();
    },
    () => menu.isOpen,
  );
  actions.versions(note.id).then(
    (history) => !isClosed && start(history),
    (error) => !isClosed && say(message(error), true),
  );
}
