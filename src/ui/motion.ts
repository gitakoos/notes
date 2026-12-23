type Move = "is-forward" | "is-backward" | "is-arriving";

const MOVES: readonly Move[] = ["is-forward", "is-backward", "is-arriving"];

/** A move is over: without its class a later drawing does not play it again. */
document.addEventListener("animationend", ({ target }) => (target as HTMLElement).classList?.remove(...MOVES));

/** Plays the move of a part of the page from its start, also when one is running. */
export function play(node: HTMLElement, move: Move): void {
  node.classList.remove(...MOVES);
  void node.offsetWidth;
  node.classList.add(move);
}

/** Takes a closed dialog away once it has faded out. */
export async function removeFaded(node: HTMLElement): Promise<void> {
  await Promise.allSettled(node.getAnimations().map((animation) => animation.finished));
  node.remove();
}
