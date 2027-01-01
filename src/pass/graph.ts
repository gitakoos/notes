/** A note in the picture of the links. */
export interface Dot {
  id: string;
  title: string;
  /** How many notes it is linked with. */
  links: number;
  x: number;
  y: number;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** How far apart two linked notes want to be, and how far a note pushes the others away. */
const LINK_LENGTH = 60;
const REACH = 160;
const PUSH = 900;
const PULL = 0.06;
const TO_MIDDLE = 0.012;
const MAX_STEP = 24;
/** Each round moves less; under this the picture stands still. */
const COOLING = 0.985;
const STILL = 0.03;

/** Lays the notes out so that linked ones are near each other. The same notes always give the same picture. */
export class Layout {
  readonly dots: Dot[];
  readonly lines: [Dot, Dot][];
  private heat = 1;

  constructor(notes: readonly { id: string; title: string }[], pairs: readonly (readonly [{ id: string }, { id: string }])[]) {
    this.dots = notes.map(({ id, title }, index) => ({ id, title, links: 0, x: Math.cos(index * GOLDEN_ANGLE) * 18 * Math.sqrt(index), y: Math.sin(index * GOLDEN_ANGLE) * 18 * Math.sqrt(index) }));
    const byId = new Map(this.dots.map((dot) => [dot.id, dot]));
    this.lines = pairs.flatMap(([a, b]): [Dot, Dot][] => {
      const [from, to] = [byId.get(a.id), byId.get(b.id)];
      if (!from || !to) return [];
      from.links++;
      to.links++;
      return [[from, to]];
    });
  }

  get isStill(): boolean {
    return this.heat < STILL;
  }

  /** Starts to move again a little, as after a note was dragged. */
  warm(): void {
    this.heat = Math.max(this.heat, 0.3);
  }

  tick(): void {
    const moves = new Map(this.dots.map((dot) => [dot, { x: -dot.x * TO_MIDDLE, y: -dot.y * TO_MIDDLE }]));
    this.push(moves);
    for (const [a, b] of this.lines) {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const distance = Math.hypot(dx, dy) || 1;
      const force = ((distance - LINK_LENGTH) * PULL) / distance;
      const share = a.links / (a.links + b.links);
      const [ma, mb] = [moves.get(a)!, moves.get(b)!];
      ma.x += dx * force * (1 - share) * 2;
      ma.y += dy * force * (1 - share) * 2;
      mb.x -= dx * force * share * 2;
      mb.y -= dy * force * share * 2;
    }
    for (const [dot, move] of moves) {
      const length = Math.hypot(move.x, move.y) || 1;
      const step = Math.min(length, MAX_STEP) * this.heat;
      dot.x += (move.x / length) * step;
      dot.y += (move.y / length) * step;
    }
    this.heat *= COOLING;
  }

  /** Only notes near each other push: they are found by the squares they are in. */
  private push(moves: Map<Dot, { x: number; y: number }>): void {
    const squares = new Map<string, Dot[]>();
    const at = (dot: Dot): [number, number] => [Math.floor(dot.x / REACH), Math.floor(dot.y / REACH)];
    for (const dot of this.dots) {
      const key = at(dot).join(",");
      const square = squares.get(key);
      if (square) square.push(dot);
      else squares.set(key, [dot]);
    }
    for (const dot of this.dots) {
      const [column, row] = at(dot);
      const move = moves.get(dot)!;
      for (let x = column - 1; x <= column + 1; x++) {
        for (let y = row - 1; y <= row + 1; y++) {
          for (const other of squares.get(`${x},${y}`) ?? []) {
            const [dx, dy] = [dot.x - other.x, dot.y - other.y];
            const square = dx * dx + dy * dy;
            if (other === dot || square > REACH * REACH) continue;
            const force = PUSH / Math.max(square, 25);
            const distance = Math.sqrt(square) || 1;
            move.x += (dx / distance) * force;
            move.y += (dy / distance) * force;
          }
        }
      }
    }
  }
}
