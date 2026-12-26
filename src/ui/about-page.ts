import { message } from "../app-store";
import { newestVersion } from "../pass/api";
import { isNewer } from "../pass/version";
import { TEXT } from "../text";
import { version } from "../../package.json";
import { button, el } from "./dom";
import { group, linkRow, showPage, wayRow } from "./setting-rows";

/** Asks GitHub for the newest version, only when it is pressed; the new one is downloaded in the browser. */
function updateRow(): HTMLElement {
  const status = el("span", "setting-status");
  status.setAttribute("role", "status");
  const row = el("div", "setting", [el("div", "", [el("span", "", [`${TEXT.app} ${version}`]), status])]);
  const check = button("pill", TEXT.checkUpdates, () => {
    check.disabled = true;
    status.textContent = TEXT.checking;
    void newestVersion()
      .then((newest) => {
        const isOld = isNewer(newest, version);
        status.textContent = isOld ? `${TEXT.newVersion} ${newest}` : TEXT.upToDate;
        if (isOld) check.replaceWith(button("pill", TEXT.download, () => showPage("releases")));
      })
      .catch((error) => (status.textContent = message(error) === TEXT.noRelease ? TEXT.noRelease : TEXT.updateFailed))
      .finally(() => (check.disabled = false));
  });
  row.append(check);
  return row;
}

export const aboutRows = (openLicences: () => void): HTMLElement[] => [
  group(null, [updateRow()]),
  group(null, [
    linkRow(TEXT.author, "Akoos", "author"),
    linkRow(TEXT.website, "notesforproton.eu", "site"),
    linkRow(TEXT.source, "github.com/gitakoos/notes", "source"),
    wayRow(TEXT.licences, "GPL-3.0", openLicences),
  ]),
  el("p", "hint", [TEXT.aboutHint]),
];

/** What the app reads, writes and keeps, and what it talks to. */
export const accessRows = (): HTMLElement[] =>
  [
    [TEXT.accessReads, TEXT.accessReadsText],
    [TEXT.accessNever, TEXT.accessNeverText],
    [TEXT.accessWrites, TEXT.accessWritesText],
    [TEXT.accessKeeps, TEXT.accessKeepsText],
    [TEXT.accessFiles, TEXT.accessFilesText],
    [TEXT.clipboard, TEXT.clipboardText],
    [TEXT.accessNetwork, TEXT.accessNetworkText],
  ].map(([name, words]) => group(name!, [el("p", "setting-words", [words!])]));
