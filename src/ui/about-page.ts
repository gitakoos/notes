import { newestVersion } from "../pass/api";
import { isNewer } from "../pass/version";
import { TEXT } from "../text";
import { version } from "../../package.json";
import { button, el } from "./dom";
import { group, linkRow, showPage, wayRow } from "./setting-rows";

/** Asks GitHub for the newest version, only when it is pressed; the new one is downloaded in the browser. */
function updateRow(): HTMLElement {
  const words = el("span", "", [`${TEXT.app} ${version}`]);
  words.setAttribute("role", "status");
  const row = el("div", "setting", [words]);
  const check = button("pill", TEXT.checkUpdates, () => {
    check.disabled = true;
    void newestVersion()
      .then((newest) => {
        const isOld = isNewer(newest, version);
        words.textContent = isOld ? `${TEXT.newVersion} ${newest}` : TEXT.upToDate;
        if (isOld) check.replaceWith(button("pill", TEXT.download, () => showPage("releases")));
      })
      .catch(() => (words.textContent = TEXT.updateFailed))
      .finally(() => (check.disabled = false));
  });
  row.append(check);
  return row;
}

export const aboutRows = (openLicences: () => void): HTMLElement[] => [
  group(null, [updateRow()]),
  group(null, [
    linkRow(TEXT.author, "Akoos", "author"),
    linkRow(TEXT.website, "notes.akoos.eu", "site"),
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
