import { store } from "./app-store";
import { backgroundDone, isBusy } from "./background";
import { keepNow } from "./keeping";
import { stayAwake } from "./pass/api";
import { isPhone } from "./phone";
import { saves } from "./saving";
import { countUnsaved } from "./state";
import { waitingQueue } from "./waiting";

let leaving = 0;

/** The app is left: what changed goes to the encrypted copy and to Proton at once. A phone would stop the app on the way, so it is kept awake until then, and shows how it ended. */
export async function saveAway(): Promise<void> {
  const holds = isPhone && !store.current.offline && (countUnsaved(store.current) > 0 || isBusy());
  if (holds && leaving++ === 0) void stayAwake(true);
  try {
    await Promise.all([keepNow(), saves.flushAll(), waitingQueue.flushAll(), backgroundDone()]);
  } finally {
    if (holds && --leaving === 0) void stayAwake(false, document.visibilityState === "hidden" ? countUnsaved(store.current) === 0 : undefined);
  }
}
