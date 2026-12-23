import { expect, it } from "vitest";
import { backgroundDone, inBackground } from "../src/background";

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
