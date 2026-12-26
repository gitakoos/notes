import { moment } from "./moment";
import { TEXT } from "./text";

/** A changed note is saved this long after the last change, or at once when it is left; a failed save goes again after it. */
export const SAVE_IDLE_MS = 30_000;
/** How long nothing is saved after Proton said that it got too many requests. */
const REST_MS = 5 * 60_000;

/** The refusals another try would only repeat; they wait for the user. */
export const FINAL: readonly string[] = [TEXT.tooLong, TEXT.noPermission, TEXT.planFull, TEXT.badName, TEXT.fieldGone, TEXT.fileGone, TEXT.noAttachments, TEXT.fileTooBig, TEXT.notInPlan, TEXT.noMoreVaults, TEXT.vaultsByAdmin, TEXT.noFolders];

/** How the CLI says that Proton got too many requests; `Banned` is its name for the code that comes with it. */
export const TOO_MANY = /too many requests|Reason: Banned/i;

let restsUntil = -Infinity;

/** Holds every save for a while: Proton said that it got too many requests. */
export const rest = (): void => void (restsUntil = moment() + REST_MS);
export const isResting = (): boolean => moment() < restsUntil;
