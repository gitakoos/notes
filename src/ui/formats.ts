import { ICONS } from "../icons";
import type { Format } from "../pass/markdown";
import { TEXT } from "../text";
import type { MenuItem } from "./popover";

export const FORMATS: { format: Format; label: string; icon: string; key?: string }[] = [
  { format: "mark", label: TEXT.fmtMark, icon: ICONS.mark, key: "h" },
  { format: "bold", label: TEXT.fmtBold, icon: ICONS.bold, key: "b" },
  { format: "italic", label: TEXT.fmtItalic, icon: ICONS.italic, key: "i" },
  { format: "underline", label: TEXT.fmtUnderline, icon: ICONS.underline, key: "u" },
  { format: "strike", label: TEXT.fmtStrike, icon: ICONS.strike },
  { format: "list", label: TEXT.fmtList, icon: ICONS.list },
  { format: "quote", label: TEXT.fmtQuote, icon: ICONS.quote },
  { format: "code", label: TEXT.fmtCode, icon: ICONS.code },
  { format: "codeblock", label: TEXT.fmtCodeBlock, icon: ICONS.codeblock },
];

/** The marks as items of a right-click menu. */
export const formatItems = (apply: (format: Format) => void): MenuItem[] =>
  FORMATS.map(({ format, label, icon, key }, index) => ({ label, icon, divider: index === 0, keys: key && `Ctrl+${key.toUpperCase()}`, run: () => apply(format) }));

/** The mark a key press means (Ctrl+B and the like), if any. Ctrl+Alt is AltGr on a Hungarian keyboard. */
export const formatOf = (event: KeyboardEvent): Format | undefined =>
  event.ctrlKey && !event.altKey && !event.shiftKey ? FORMATS.find((f) => f.key === event.key.toLowerCase())?.format : undefined;
