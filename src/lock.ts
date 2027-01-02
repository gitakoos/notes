import { notify, store } from "./app-store";
import { lockHost, type LockAnswer } from "./pass/api";
import { isPhone } from "./phone";
import { changeSettings, settings, type LockAfter } from "./settings";
import { TEXT } from "./text";
import { inApp, windowControls } from "./window";

const LOOK_EVERY_MS = 5_000;
const MINUTE_MS = 60_000;
/** A window that is not seen draws nothing, so nothing waits longer than this for it. */
const DRAWN_WITHIN_MS = { computer: 300, phone: 2_000 };

/** How long the app was not used. The computer's clock can be set back and the other one stops while it sleeps, so the longer time counts. */
export class Idle {
  private at: { clock: number; steady: number };

  constructor(
    private readonly clock = (): number => Date.now(),
    private readonly steady = (): number => performance.now(),
  ) {
    this.at = this.now();
  }

  private now(): { clock: number; steady: number } {
    return { clock: this.clock(), steady: this.steady() };
  }

  used(): void {
    this.at = this.now();
  }

  isOver(minutes: LockAfter): boolean {
    const now = this.now();
    return Math.max(now.clock - this.at.clock, now.steady - this.at.steady) >= minutes * MINUTE_MS;
  }
}

const idle = new Idle();
/** The system's own question is open: it can cover the app or take it off the screen, which is not leaving it. */
let isAsking = false;
let afterUnlock: (() => void)[] = [];

/** Runs something as soon as the app is not locked. */
export function whenUnlocked(work: () => void): void {
  if (store.current.locked) afterUnlock.push(work);
  else work();
}

function open(): void {
  idle.used();
  store.set({ locked: false });
  const waiting = afterUnlock;
  afterUnlock = [];
  for (const work of waiting) work();
}

/** Asks for the owner, or checks the password of the app on Linux. Only one question at a time. */
export async function askOwner(password?: string): Promise<LockAnswer> {
  if (isAsking) return "refused";
  isAsking = true;
  let answer: LockAnswer = "refused";
  try {
    answer = await (password === undefined ? lockHost.verify(TEXT.unlockReason) : lockHost.checkPassword(password));
  } finally {
    isAsking = false;
    if (answer === "refused") lockIfDue();
    else idle.used();
  }
  return answer;
}

/** Locks an app that was not used for too long. A computer that locks when it is minimized has no such time. */
function lockIfDue(): void {
  const { lockAfter } = settings();
  if ((lockAfter > 0 || isPhone) && idle.isOver(lockAfter)) lockNow();
}

/** Opens the app when the owner is here. Without anything set up to ask for there is nothing to wait for. */
export async function unlock(password?: string): Promise<boolean> {
  const answer = await askOwner(password);
  if (answer === "refused") return false;
  if (answer === "unavailable") setLock(false);
  open();
  if (answer === "unavailable") notify("error", TEXT.lockGone);
  return true;
}

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Waits until what the page shows now is on the screen: under the system's question stands the last picture that was drawn. */
export const drawn = (): Promise<void> => {
  const [seen, within] = isPhone && inApp() ? [lockHost.showPage().catch(nextFrame), DRAWN_WITHIN_MS.phone] : [nextFrame(), DRAWN_WITHIN_MS.computer];
  return Promise.race([seen, new Promise<void>((resolve) => setTimeout(resolve, within))]);
};

const onLock: (() => void)[] = [];

/** Runs when the lock was turned on or off. */
export const whenLockChanges = (run: () => void): void => void onLock.push(run);

/** Turns the lock on or off. Either way the widgets get covered by it again. */
export function setLock(on: boolean): void {
  changeSettings({ lock: on, widgetsPastLock: false });
  void lockHost.hidePreview(on);
  for (const run of onLock) run();
}

/** Signing out takes everything with it, the lock and its password too. */
export async function forgetLock(): Promise<void> {
  setLock(false);
  await lockHost.setPassword("");
}

export interface Curtain {
  /** Runs before the lock comes: takes over what is being typed. */
  before(): void;
  /** Hides the window's content at once, before it is known how long the app is left. */
  cover(on: boolean): void;
  /** Asks for the owner. */
  ask(): void;
}

let curtain: Curtain | null = null;
/** Its window is hidden in the tray, which no event of the window tells. */
let isHidden = false;
let left = (): void => undefined;
let back = (): void => undefined;

/** The app goes to the tray, which is leaving it. */
export function leaveApp(): void {
  isHidden = true;
  left();
}

/** The window is back from there. */
export function comeBack(): void {
  isHidden = false;
  back();
}

function lockNow(): void {
  if (!settings().lock || store.current.locked || isAsking) return;
  curtain?.before();
  store.set({ locked: true });
}

/** With the lock on the app starts locked, and asks at once. */
export function startLock(): void {
  void lockHost.hidePreview(settings().lock);
  lockNow();
  if (store.current.locked) curtain?.ask();
}

/** Watches when the app is left or not used, and locks it. */
export function watchLock(over: Curtain): void {
  curtain = over;
  /** It was left by the user, not covered by the system's own question. */
  let isAway = false;
  left = (): void => {
    if (!settings().lock || isAsking) return;
    isAway = true;
    over.cover(true);
    if (settings().lockAfter === 0) lockNow();
  };
  back = (): void => {
    if (!isAway || isHidden) return;
    isAway = false;
    lockIfDue();
    over.cover(false);
    if (store.current.locked) over.ask();
  };
  if (isPhone) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "hidden") {
        back();
        return void drawn();
      }
      if (!isAsking) idle.used();
      left();
    });
    return;
  }
  // (what wakes an app left alone for too long finds the lock, not the note)
  const use = (): void => {
    lockIfDue();
    if (!store.current.locked) idle.used();
  };
  for (const kind of ["pointerdown", "pointermove", "wheel", "keydown"]) document.addEventListener(kind, use, { capture: true, passive: true });
  setInterval(lockIfDue, LOOK_EVERY_MS);
  if (inApp()) windowControls.onResized(() => void windowControls.isMinimized().then((isMinimized) => (isMinimized ? left() : back())));
}
