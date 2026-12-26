import { version } from "../package.json";
import { store } from "./app-store";
import { logHost, type LogFields } from "./pass/api";
import { settings, type Settings } from "./settings";
import { allNotes, countUnsaved, unsavedNotes, waitingNotes, type AppState } from "./state";

/** Something for the log: numbers and codes, never a name or a text. */
export interface Entry {
  area: string;
  event: string;
  fields?: LogFields;
}

export const log = (area: string, event: string, fields: LogFields = {}): void => logHost.note(area, event, fields);

const failedNotes = (state: AppState): number => unsavedNotes(state).filter((note) => note.local === "failed").length;
const isOver = ({ transfer }: AppState): boolean => !transfer || transfer.isOver;

/** What there is to write down about a change of the state. */
export function entriesOf(before: AppState, after: AppState): Entry[] {
  const entries: Entry[] = [];
  if (before.phase !== after.phase) entries.push({ area: "app", event: after.phase });
  if (before.signingIn !== after.signingIn && after.signingIn) entries.push({ area: "app", event: `sign_in_${after.signingIn}` });
  if (before.locked !== after.locked) entries.push({ area: "app", event: after.locked ? "locked" : "unlocked" });
  if (before.offline !== after.offline) entries.push({ area: "sync", event: after.offline ? "offline" : "online" });
  if (!before.keepError && after.keepError) entries.push({ area: "app", event: "copy_not_written" });
  if (isOver(before) !== isOver(after)) entries.push({ area: "transfer", event: isOver(after) ? "over" : "started" });
  if (before.readAt !== after.readAt) {
    for (const [shareId, at] of Object.entries(after.readAt)) {
      const { notes = [], folders = [] } = after.contents[shareId] ?? {};
      if (before.readAt[shareId] !== at) entries.push({ area: "sync", event: "vault_read", fields: { notes: notes.length, folders: folders.length } });
    }
  }
  const newest = after.uploads[0];
  if (newest && newest !== before.uploads[0] && before.phase !== "loading") entries.push({ area: "sync", event: "saved", fields: { deed: newest.deed, thing: newest.thing } });
  if (before.contents !== after.contents) {
    const failed = failedNotes(after);
    if (failed !== failedNotes(before)) entries.push({ area: "sync", event: "not_saved", fields: { notes: failed } });
    if (countUnsaved(before) && !countUnsaved(after)) entries.push({ area: "sync", event: "all_saved" });
  }
  return entries;
}

/** Where in the app's own code an error came from, as "main-abc.js:1:2345". */
const placeOf = (error: unknown): string => /([\w-]+\.(?:js|ts)):(\d+):(\d+)/.exec(error instanceof Error ? (error.stack ?? "") : "")?.[0] ?? "-";

/** An error that nothing took care of. Its message stays out: it can have any word in it. */
const lost = (error: unknown): void => log("app", "error", { kind: error instanceof Error ? error.name : typeof error, at: placeOf(error) });

export function watchForLog(): void {
  let before = store.current;
  store.subscribe((after) => {
    const entries = entriesOf(before, after);
    before = after;
    for (const { area, event, fields } of entries) log(area, event, fields);
  });
  window.addEventListener("error", ({ error }) => lost(error));
  window.addEventListener("unhandledrejection", ({ reason }) => lost(reason));
}

interface UserAgentData {
  platform: string;
  getHighEntropyValues(names: readonly string[]): Promise<{ platformVersion?: string }>;
}

/** The first Windows 11 says that it is 13. */
const WINDOWS_11 = 13;

/** The system and the engine of the window, without the model of a phone. */
export async function systemName(): Promise<string> {
  const { userAgent } = navigator;
  const engine = /(?:Edg|Chrome|AppleWebKit)\/[\d.]+/.exec(userAgent)?.[0] ?? "-";
  const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  if (!data) return `${/Linux/.test(userAgent) ? "Linux" : "-"}, ${engine}`;
  const { platformVersion = "" } = await data.getHighEntropyValues(["platformVersion"]);
  if (data.platform !== "Windows") return `${data.platform} ${platformVersion}, ${engine}`;
  return `Windows ${Number.parseInt(platformVersion) >= WINDOWS_11 ? 11 : 10} (${platformVersion}), ${engine}`;
}

const onOff = (is: boolean): string => (is ? "on" : "off");

/** What a report says of the app before its lines: the version, the settings and how things stand. */
export function headerOf(state: AppState, { language, theme, onlyWithNotes, notePreviews, kinds, assistant, lock, lockAfter }: Settings, system: string, now = new Date()): string[] {
  const hours = -now.getTimezoneOffset() / 60;
  const notes = allNotes(state);
  const folders = Object.values(state.contents).reduce((sum, content) => sum + content.folders.length, 0);
  return [
    `App ${version}, language ${language}, theme ${theme}`,
    `System: ${system}`,
    `Settings: empty vaults=${onOff(!onlyWithNotes)}, previews=${onOff(notePreviews)}, other items=${kinds.join("+") || "off"}, assistant=${assistant.service}, lock=${lock ? `after ${lockAfter} min` : "off"}`,
    `Now: ${state.phase}, ${state.offline ? "offline" : "online"}, vaults=${state.vaults.length}, folders=${folders}, notes=${notes.length}, not saved=${countUnsaved(state)}, refused=${failedNotes(state)}, with waiting files or fields=${waitingNotes(state).length}`,
    `Times: UTC${hours < 0 ? "-" : "+"}${Math.abs(hours)}`,
  ];
}

export const logHeader = async (): Promise<string[]> => headerOf(store.current, settings(), await systemName().catch(() => "-"));

/** The name a saved log is offered under: "notes-log-20261226-2150.txt". */
export function logName(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `notes-log-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.txt`;
}
