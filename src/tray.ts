import { store } from "./app-store";
import { isAnswering } from "./assistant/ask";
import { backgroundDone } from "./background";
import { keepNow } from "./keeping";
import { comeBack, leaveApp, whenUnlocked } from "./lock";
import { onTrayOpened, trayHost } from "./pass/api";
import { IS_WINDOWS } from "./phone";
import { catchUp } from "./reading";
import { saves } from "./saving";
import { settings } from "./settings";
import { countUnsaved } from "./state";
import { TEXT } from "./text";
import { isTransferring } from "./ui/transfer-window";
import { waitingQueue } from "./waiting";
import { windowControls } from "./window";

/** What still has to be done in the tray is looked at this often. */
const LOOK_EVERY_MS = 15_000;

export interface TrayWindow {
  /** Takes over what is being typed. */
  before(): void;
  newNote(): void;
}

let over: TrayWindow | null = null;
/** Counts the times the window came back, so that an older wait ends. */
let times = 0;

/** Lets the app finish its work out of sight, and then sleep. Without a connection it stays awake, so that what waits is sent when there is one. */
async function sleepWhenDone(): Promise<void> {
  const mine = times;
  for (;;) {
    await Promise.allSettled([saves.flushAll(), waitingQueue.flushAll(), backgroundDone()]);
    await keepNow();
    if (mine !== times) return;
    if (!countUnsaved(store.current) && !isTransferring() && !isAnswering()) return trayHost.sleep();
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    if (mine !== times) return;
  }
}

async function goToTray(): Promise<void> {
  over?.before();
  leaveApp();
  try {
    await trayHost.hide({ open: TEXT.open, newNote: TEXT.newNote, quit: TEXT.quit });
  } catch {
    comeBack();
    return windowControls.close();
  }
  await sleepWhenDone();
}

/** What the close button does: the app ends, or goes to the tray when that is chosen and somebody is signed in. */
export const closeWindow = (): void => (IS_WINDOWS && settings().toTray && store.current.phase === "ready" ? void goToTray() : windowControls.close());

/** Goes on where the app was left when its window comes back from the tray. */
export function watchTray(window: TrayWindow): void {
  over = window;
  onTrayOpened((wantsNote) => {
    times++;
    comeBack();
    catchUp();
    if (wantsNote) whenUnlocked(() => window.newNote());
  });
}
