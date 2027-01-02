import { ICONS } from "../icons";
import type { Format } from "../pass/markdown";
import { TEXT } from "../text";
import type { MenuItem } from "./popover";

/** What can be put on or into a text: a mark, a link to a note or a web page, a table, a reminder. */
export type Tool = Format | "link" | "web" | "table" | "reminder";

export const FORMATS: { format: Tool; label: string; icon: string; key?: string }[] = [
  { format: "mark", label: TEXT.fmtMark, icon: ICONS.mark, key: "h" },
  { format: "bold", label: TEXT.fmtBold, icon: ICONS.bold, key: "b" },
  { format: "italic", label: TEXT.fmtItalic, icon: ICONS.italic, key: "i" },
  { format: "underline", label: TEXT.fmtUnderline, icon: ICONS.underline, key: "u" },
  { format: "strike", label: TEXT.fmtStrike, icon: ICONS.strike },
  { format: "heading", label: TEXT.fmtHeading, icon: ICONS.heading },
  { format: "list", label: TEXT.fmtList, icon: ICONS.list },
  { format: "task", label: TEXT.fmtTask, icon: ICONS.task },
  { format: "quote", label: TEXT.fmtQuote, icon: ICONS.quote },
  { format: "code", label: TEXT.fmtCode, icon: ICONS.code },
  { format: "codeblock", label: TEXT.fmtCodeBlock, icon: ICONS.codeblock },
  { format: "link", label: TEXT.fmtLink, icon: ICONS.link },
  { format: "web", label: TEXT.fmtWeb, icon: ICONS.web },
  { format: "table", label: TEXT.fmtTable, icon: ICONS.table },
  { format: "reminder", label: TEXT.reminder, icon: ICONS.bell },
];

/** What only makes sense where nothing is selected. */
const EMPTY_TOOLS: readonly Tool[] = ["heading", "list", "task", "link", "web", "table", "reminder"];
const isForSelection = (format: Tool): boolean => format !== "table" && format !== "reminder";

/** The tools for a selection, or for the place of the cursor. */
export const toolsFor = (hasSelection: boolean): typeof FORMATS => FORMATS.filter(({ format }) => (hasSelection ? isForSelection(format) : EMPTY_TOOLS.includes(format)));

/** The marks as items of a right-click menu. */
export const formatItems = (apply: (format: Tool) => void, hasSelection: boolean): MenuItem[] =>
  toolsFor(hasSelection).map(({ format, label, icon, key }, index) => ({ label, icon, divider: index === 0, keys: key && `Ctrl+${key.toUpperCase()}`, run: () => apply(format) }));

/** The mark a key press means (Ctrl+B and the like), if any. Ctrl+Alt is AltGr on a Hungarian keyboard. */
export const formatOf = (event: KeyboardEvent): Tool | undefined =>
  event.ctrlKey && !event.altKey && !event.shiftKey ? FORMATS.find((f) => f.key === event.key.toLowerCase())?.format : undefined;
