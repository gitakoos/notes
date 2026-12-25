import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { parseLines } from "../pass/markdown";
import { cellAt, cellStop, enterCell, intoCell, nextCell, wordsBetween, type TableEdit } from "../pass/table";

type Place = NonNullable<ReturnType<typeof cellAt>>;

/** Changes the table the cursor is in; false when it is in none. */
export function changeTable(view: EditorView, change: (src: string, place: Place) => TableEdit | null): boolean {
  const src = view.state.doc.toString();
  const place = view.state.readOnly ? null : cellAt(src, view.state.selection.main.head);
  const edit = place && change(src, place);
  if (!edit) return false;
  const { from, to, insert, select } = edit;
  view.dispatch({ ...(from !== to || insert ? { changes: { from, to, insert } } : {}), selection: { anchor: select[0], head: select[1] }, scrollIntoView: true, userEvent: "input.table" });
  return true;
}

/** Keeps the lines between the cells whole: deleting stops at the edge of a cell, and over many it takes only their words. */
function deleteWords(isForward: boolean) {
  return (view: EditorView): boolean => {
    const { main } = view.state.selection;
    const src = view.state.doc.toString();
    if (view.state.readOnly) return false;
    if (main.empty) {
      const cell = cellAt(src, main.head)?.cell;
      return cell !== undefined && (isForward ? main.head >= cell.to : main.head <= cell.from);
    }
    const parts = wordsBetween(src, main.from, main.to);
    if (!parts) return false;
    view.dispatch({ changes: parts, selection: { anchor: parts[0]?.from ?? main.from }, userEvent: "delete.selection" });
    return true;
  };
}

/** The cursor goes from cell to cell and never stands in the signs around them. */
const stopInCells = EditorState.transactionFilter.of((transaction) => {
  const { newSelection, startState, newDoc } = transaction;
  const { head, empty } = newSelection.main;
  if (!transaction.selection || transaction.docChanged || startState.readOnly || !empty || !newDoc.lineAt(head).text.includes("|")) return transaction;
  const at = cellStop(newDoc.toString(), head, startState.selection.main.head);
  return at === head ? transaction : [transaction, { selection: { anchor: at } }];
});

/** The first line of a note can be a table: Enter at its start makes room over it. */
function roomAbove(view: EditorView): boolean {
  const { head } = view.state.selection.main;
  const first = parseLines(view.state.doc.toString())[0]!;
  if (!first.row || head > first.row.cells[0]!.from || first.row.cells[0]!.from === first.row.cells[0]!.to) return false;
  view.dispatch({ changes: { from: 0, insert: "\n" }, selection: { anchor: 0 }, userEvent: "input" });
  return true;
}

/** How the keys work in a table: Tab and Enter go from cell to cell, and a `|` that is typed or pasted is a part of the words. */
export const tableKeys: Extension = [
  keymap.of([
    { key: "Tab", run: (view) => changeTable(view, (_, place) => nextCell(place, false)), shift: (view) => changeTable(view, (_, place) => nextCell(place, true)) },
    { key: "Enter", run: (view) => !view.state.readOnly && (roomAbove(view) || changeTable(view, (_, place) => enterCell(place))) },
    { key: "Backspace", run: deleteWords(false) },
    { key: "Delete", run: deleteWords(true) },
  ]),
  stopInCells,
  EditorView.inputHandler.of((view, from, to, text) => {
    if (!text.includes("|")) return false;
    const words = intoCell(view.state.doc.toString(), from, to, text);
    if (words === text) return false;
    view.dispatch({ changes: { from, to, insert: words }, selection: { anchor: from + words.length }, userEvent: "input.type" });
    return true;
  }),
  EditorView.clipboardInputFilter.of((text, { doc, selection: { main } }) => intoCell(doc.toString(), main.from, main.to, text)),
];
