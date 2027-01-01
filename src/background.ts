/** Every one is a run of the CLI: more at once would only slow each other down. */
const AT_ONCE = 4;

const waiting: (() => void)[] = [];
const running = new Set<Promise<unknown>>();
const cutOff = new Set<Promise<unknown>>();
let count = 0;

/** Counts a work as running until it ends. One that `isCutOff` when the app stops is not begun again at the next start. */
export function track<T>(work: Promise<T>, isCutOff = false): Promise<T> {
  const job = work.finally(() => {
    running.delete(job);
    cutOff.delete(job);
  });
  running.add(job);
  if (isCutOff) cutOff.add(job);
  return job;
}

/** Runs a change that is already shown in the window, a few of them at the same time. */
export function inBackground<T>(work: () => Promise<T>, isCutOff = false): Promise<T> {
  const turn = count < AT_ONCE ? Promise.resolve() : new Promise<void>((resolve) => waiting.push(resolve));
  count++;
  const job = turn.then(work).finally(() => {
    count--;
    waiting.shift()?.();
  });
  return track(job, isCutOff);
}

export const isBusy = (): boolean => running.size > 0;

/** Whether something runs that stopping the app would leave half done. */
export const wouldBeCutOff = (): boolean => cutOff.size > 0;

/** Resolves when nothing that was started is still on its way. */
export async function backgroundDone(): Promise<void> {
  while (running.size) await Promise.allSettled([...running]);
}
