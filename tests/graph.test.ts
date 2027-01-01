import { describe, expect, it } from "vitest";
import { Layout, type Dot } from "../src/pass/graph";

const note = (id: string): { id: string; title: string } => ({ id, title: id });
const far = (a: Dot, b: Dot): number => Math.hypot(a.x - b.x, a.y - b.y);

function settled(ids: string[], pairs: [string, string][]): Layout {
  const layout = new Layout(ids.map(note), pairs.map(([a, b]) => [note(a), note(b)] as const));
  while (!layout.isStill) layout.tick();
  return layout;
}

describe("Layout", () => {
  it("puts linked notes nearer than the others", () => {
    const { dots } = settled(["a", "b", "c", "d", "e"], [["a", "e"]]);
    const [a, b, c, d, e] = dots as [Dot, Dot, Dot, Dot, Dot];
    expect(far(a, e)).toBeLessThan(Math.max(far(b, c), far(c, d), far(b, d)));
  });

  it("gives the same picture each time and no broken number", () => {
    const pairs: [string, string][] = [["a", "b"], ["b", "c"]];
    const first = settled(["a", "b", "c"], pairs).dots;
    expect(settled(["a", "b", "c"], pairs).dots).toEqual(first);
    expect(first.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
  });

  it("counts the links and leaves out a line to a note that is not there", () => {
    const layout = settled(["a", "b"], [["a", "b"], ["a", "x"]]);
    expect(layout.lines).toHaveLength(1);
    expect(layout.dots.map(({ links }) => links)).toEqual([1, 1]);
  });
});
