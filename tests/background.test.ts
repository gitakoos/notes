import { expect, it } from "vitest";
import { backgroundDone, inBackground, isBusy, track, wouldBeCutOff } from "../src/background";

it("runs at most four at the same time, and all of them in the end", async () => {
  let running = 0;
  let most = 0;
  let done = 0;
  const work = async (): Promise<void> => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running--;
    done++;
  };
  for (const _ of "0123456789") void inBackground(work);
  await backgroundDone();
  expect(most).toBe(4);
  expect(done).toBe(10);
});

it("goes on after one that failed", async () => {
  await expect(inBackground(() => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
  await expect(inBackground(async () => "next")).resolves.toBe("next");
});

it("counts a work of another kind until it ends, also when it fails", async () => {
  let refuse = (): void => undefined;
  const job = track(new Promise<void>((_, reject) => (refuse = () => reject(new Error("refused")))), true);
  expect([isBusy(), wouldBeCutOff()]).toEqual([true, true]);
  refuse();
  await expect(job).rejects.toThrow("refused");
  expect([isBusy(), wouldBeCutOff()]).toEqual([false, false]);
});

it("does not count what goes on at the next start as cut off", async () => {
  const job = inBackground(async () => undefined);
  expect([isBusy(), wouldBeCutOff()]).toEqual([true, false]);
  await job;
});

it("waits for what a tracked work starts", async () => {
  let done = false;
  void track(
    Promise.resolve().then(() =>
      inBackground(async () => {
        done = true;
      }),
    ),
  );
  await backgroundDone();
  expect(done).toBe(true);
});
