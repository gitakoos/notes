import { ICONS } from "../icons";
import { dailyTitle } from "../pass/title";
import { TEXT } from "../text";
import type { Editor } from "./editor";
import type { MenuItem } from "./popover";
import type { Command } from "./typing-menu";

const HEADINGS = ["# ", "## ", "### "];

const asCommand = ({ label, icon = "", run }: MenuItem, words: string): Command => ({ label, icon, words, run });

/** What `/` offers in a text: what a line can be, a table, a link, the date and a reminder, then the fields and files of the note. In a table its rows and columns come first. */
export function textCommands(editor: Editor, tableItems: readonly MenuItem[], noteItems: readonly MenuItem[], remind: () => void): Command[] {
  const line = (label: string, icon: string, words: string, sign: string): Command => ({ label, icon, words, run: () => editor.signLine(sign) });
  const today = dailyTitle(new Date());
  const inLine: Command[] = [
    { label: TEXT.fmtLink, icon: ICONS.link, words: "link note", run: () => editor.format("link") },
    { label: TEXT.fmtWeb, icon: ICONS.web, words: "link web page address url", run: () => editor.format("web") },
    { label: TEXT.todaysDate, icon: ICONS.today, words: "today date", hint: today, run: () => editor.insert(today) },
    { label: TEXT.reminder, icon: ICONS.bell, words: "reminder alarm timer notification", run: remind },
  ];
  const ofNote = noteItems.map((item) => asCommand(item, "field file"));
  if (editor.isInTable) return [...tableItems.map((item) => asCommand(item, "table row column")), ...inLine, ...ofNote];
  return [
    ...HEADINGS.map((sign, at) => line(`${TEXT.fmtHeading} ${at + 1}`, ICONS.heading, `heading h${at + 1}`, sign)),
    line(TEXT.fmtTask, ICONS.task, "checklist task todo", "- [ ] "),
    line(TEXT.fmtList, ICONS.list, "list bullet", "- "),
    line(TEXT.fmtNumbered, ICONS.numbered, "numbered list", "1. "),
    line(TEXT.fmtQuote, ICONS.quote, "quote", "> "),
    { label: TEXT.fmtTable, icon: ICONS.table, words: "table", run: () => editor.format("table") },
    { label: TEXT.fmtCodeBlock, icon: ICONS.codeblock, words: "code block", run: () => editor.format("codeblock") },
    { label: TEXT.fmtRule, icon: ICONS.rule, words: "divider line rule", run: () => editor.insertLine("---") },
    ...inLine,
    ...ofNote,
  ];
}
