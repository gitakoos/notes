import { parseLines, type Cell, type Line } from "./markdown";

/** A change of a table: what goes in the place of `from` to `to`, and what is selected then. */
export interface TableEdit {
  from: number;
  to: number;
  insert: string;
  select: [from: number, to: number];
}

interface Place {
  /** The lines of the table, with the one of dashes under its head. */
  lines: Line[];
  /** The index of the line in them, and of the cell in its row. */
  row: number;
  column: number;
  cell: Cell;
}

/** The cell a place of the text is in; null outside a table. */
export function cellAt(src: string, at: number): Place | null {
  const lines = parseLines(src);
  const here = lines.findIndex((line) => line.from <= at && at <= line.to);
  const { row } = lines[here] ?? {};
  if (!row?.cells.length) return null;
  let first = here;
  while (!lines[first]!.row?.isHead) first--;
  let last = here;
  while (lines[last + 1]?.row && !lines[last + 1]!.row!.isHead) last++;
  if (row.isHead && lines[here + 1]?.kind === "columns") {
    last = here + 1;
    while (lines[last + 1]?.row && !lines[last + 1]!.row!.isHead) last++;
  }
  const column = Math.max(0, row.cells.filter(({ start }) => start <= at).length - 1);
  return { lines: lines.slice(first, last + 1), row: here - first, column, cell: row.cells[column]! };
}

const move = ({ from, to }: Cell): TableEdit => ({ from, to: from, insert: "", select: [from, to] });

const emptyRow = (columns: number): string => `|${"  |".repeat(columns)}`;

const columnsOf = ({ lines }: Place): number => lines[0]!.row!.cells.length;

/** The row over or under one, over the line of dashes. */
function rowBeside({ lines, row }: Place, step: 1 | -1): Line | undefined {
  const next = lines[row + step];
  return next?.kind === "columns" ? lines[row + 2 * step] : next;
}

export function rowBelow(place: Place): TableEdit {
  const { to } = place.lines[place.row === 0 ? 1 : place.row]!;
  return { from: to, to, insert: `\n${emptyRow(columnsOf(place))}`, select: [to + 3, to + 3] };
}

/** What Tab does in a table: the next cell or the one before, and after the last one a new row. */
export function nextCell(place: Place, isBack: boolean): TableEdit {
  const { lines, row, column, cell } = place;
  const beside = lines[row]!.row!.cells[column + (isBack ? -1 : 1)];
  if (beside) return move(beside);
  const other = rowBeside(place, isBack ? -1 : 1);
  if (other) return move(other.row!.cells.at(isBack ? -1 : 0)!);
  return isBack ? move(cell) : rowBelow(place);
}

const isEmptyRow = (line: Line): boolean => line.row!.cells.every(({ from, to }) => from === to);

/** What Enter does in a table: the cell under this one, or a new row; an empty last row ends the table. */
export function enterCell(place: Place): TableEdit {
  const { lines, row, column } = place;
  const line = lines[row]!;
  const under = rowBeside(place, 1);
  if (under) return move(under.row!.cells[Math.min(column, under.row!.cells.length - 1)]!);
  if (row > 0 && isEmptyRow(line)) return { from: line.from, to: line.to, insert: "", select: [line.from, line.from] };
  return rowBelow(place);
}

/** Where the cursor stands when it gets to `at` from `before`: the signs around the cells are not shown, so it never stops in them. */
export function cellStop(src: string, at: number, before: number): number {
  const lines = parseLines(src);
  const here = lines.findIndex((line) => line.from <= at && at <= line.to);
  const line = lines[here];
  if (!line?.row && line?.kind !== "columns") return at;
  const cells = line.row?.cells ?? [];
  if (cells.some(({ from, to }) => from <= at && at <= to)) return at;
  const isStep = Math.abs(at - before) === 1;
  if (line.row && !isStep) return cells.flatMap(({ from, to }) => [from, to]).reduce((best, edge) => (Math.abs(edge - at) < Math.abs(best - at) ? edge : best));
  if (at < before) {
    const cell = cells.filter(({ to }) => to < at).at(-1);
    if (cell) return cell.to;
    return here > 0 ? cellStop(src, lines[here - 1]!.to, lines[here - 1]!.to + 1) : cells[0]!.from;
  }
  const cell = cells.find(({ from }) => from > at);
  if (cell) return cell.from;
  return lines[here + 1] ? cellStop(src, lines[here + 1]!.from, lines[here + 1]!.from - 1) : (cells.at(-1) ?? lines[here - 1]!.row!.cells.at(-1)!).to;
}

/** What comes into a cell stays in it: on one line, with every `|` as a letter. In a row that is still written by hand nothing changes. */
export function intoCell(src: string, from: number, to: number, words: string): string {
  if (!/[|\n]/.test(words)) return words;
  const place = cellAt(src, from);
  const isClosed = src.slice(to, place?.lines[place.row]!.to).trimEnd().endsWith("|");
  if (!place || !isClosed || to > place.cell.end) return words;
  return words.trim().replace(/\s*\n\s*/g, " ").replace(/(?<!\\)\|/g, "\\|");
}

/** What goes when a part of a table is deleted: the words of its cells, not the lines between them. Null when that is not all in one table, or is all of it. */
export function wordsBetween(src: string, from: number, to: number): { from: number; to: number }[] | null {
  const place = cellAt(src, from);
  if (!place || to > place.lines.at(-1)!.to || (from <= place.lines[0]!.row!.cells[0]!.from && to >= place.lines.at(-1)!.row!.cells.at(-1)!.to)) return null;
  const parts = place.lines.flatMap((line) => line.row?.cells ?? []).map((cell) => ({ from: Math.max(from, cell.from), to: Math.min(to, cell.to) }));
  return parts.filter((part) => part.from < part.to);
}

/** The table without a row; without its head it is gone. */
export function dropRow({ lines, row }: Place): TableEdit {
  if (row === 0) return { from: lines[0]!.from, to: lines.at(-1)!.to, insert: "", select: [lines[0]!.from, lines[0]!.from] };
  const { from, to } = lines[row]!;
  const before = lines[row - 1]!.row ? lines[row - 1]! : lines[row - 2]!;
  const at = before.row!.cells[0]!.from;
  return { from: from - 1, to, insert: "", select: [at, at] };
}

/** Writes all lines of a table again, each made of its cells. */
function rewritten(src: string, { lines, row }: Place, column: number, change: (cells: string[], isDashes: boolean) => string[]): TableEdit {
  const from = lines[0]!.from;
  const texts = lines.map((line) => {
    const isDashes = line.kind === "columns";
    const cells = isDashes ? src.slice(line.from, line.to).replace(/^\s*\||\|\s*$/g, "").split("|").map((dashes) => dashes.trim()) : line.row!.cells.map((cell) => src.slice(cell.from, cell.to));
    while (cells.length < lines[0]!.row!.cells.length) cells.push(isDashes ? "---" : "");
    return `|${change(cells, isDashes).map((words) => ` ${words} |`).join("")}`;
  });
  const insert = texts.join("\n");
  const start = texts.slice(0, row).reduce((sum, text) => sum + text.length + 1, from);
  const cell = cellAt(insert, start - from)?.lines[row]?.row?.cells[column];
  return { from, to: lines.at(-1)!.to, insert, select: cell ? [from + cell.from, from + cell.to] : [from, from] };
}

export const columnRight = (src: string, place: Place): TableEdit =>
  rewritten(src, place, place.column + 1, (cells, isDashes) => [...cells.slice(0, place.column + 1), isDashes ? "---" : "", ...cells.slice(place.column + 1)]);

/** The table without a column; without its only one it is gone. */
export const dropColumn = (src: string, place: Place): TableEdit =>
  columnsOf(place) < 2 ? dropRow({ ...place, row: 0 }) : rewritten(src, place, Math.max(0, place.column - 1), (cells) => cells.filter((_, column) => column !== place.column));

/** A table with nothing in it, with the cursor in its first cell when it is put at the start of a line. */
export const EMPTY_TABLE = "|  |  |\n| --- | --- |\n|  |  |";
