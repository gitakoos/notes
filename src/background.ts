/** Every one is a run of the CLI: more at once would only slow each other down. */
const AT_ONCE = 4;

const waiting: (() => void)[] = [];
const running = new Set<Promise<unknown>>();
let count = 0;

/** Runs a change that is already shown in the window, a few of them at the same time. */
export function inBackground<T>(work: () => Promise<T>): Promise<T> {
  const turn = count < AT_ONCE ? Promise.resolve() : new Promise<void>((resolve) => waiting.push(resolve));
  count++;
  const job = turn.then(work).finally(() => {
    count--;
    running.delete(job);
    waiting.shift()?.();
  });
  running.add(job);
  return job;
}

/** Resolves when nothing that was started is still on its way. */
export async function backgroundDone(): Promise<void> {
  while (running.size) await Promise.allSettled([...running]);
}
