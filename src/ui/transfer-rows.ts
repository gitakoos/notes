import { formatNumber, formatSize } from "../format";
import { ICONS } from "../icons";
import type { Chosen } from "../pass/choice";
import { TEXT } from "../text";
import type { Failure } from "../transfer";
import { el, icon } from "./dom";

/** A count that opens to the names behind it. */
export function listRow(title: string, hint: string, lines: readonly string[]): HTMLElement | null {
  if (!lines.length) return null;
  const head = el("summary", "setting", [el("span", "", [title]), el("span", "setting-value", [formatNumber(lines.length), icon(ICONS.chevronDown)])]);
  return el("details", "transfer-more", [head, hint ? el("p", "hint", [hint]) : null, el("div", "transfer-list", lines.map((line) => el("p", "hint", [line])))]);
}

export const longLine = ({ name, length }: { name: string; length: number }): string => `${name}: ${formatNumber(length)}`;

/** What is over a limit and not cut, by name and with how long or how big it is. */
export const overRows = ({ titles, big }: Chosen): (HTMLElement | null)[] => [listRow(TEXT.longTitles, TEXT.longTitlesHint, titles.map(longLine)), listRow(TEXT.overSize, TEXT.overSizeHint, big.map(({ name, size }) => `${name}: ${formatSize(size)}`))];

/** What did not come over, each with the reason. */
export function failureList(failures: readonly Failure[]): HTMLElement | null {
  if (!failures.length) return null;
  return el("section", "transfer-part", [
    el("h3", "transfer-title", [`${TEXT.notTransferred} ${formatNumber(failures.length)}`]),
    el("dl", "transfer-missed", failures.flatMap(({ name, why }) => [el("dt", "", [name]), el("dd", "", [why])])),
  ]);
}
