import { ITEM_KINDS, type ItemKind } from "./pass/model";
import { naturalSort, NOTE_ORDERS, VAULT_ORDERS, type NoteOrder, type Sort, type VaultOrder } from "./pass/sort";

export type Theme = "system" | "dark" | "light";
/** The languages of the window, each under its own name. */
export const LANGUAGES = { en: "English", de: "Deutsch", es: "Español", fr: "Français", hu: "Magyar", nl: "Nederlands", pl: "Polski" } as const;
export type Language = keyof typeof LANGUAGES;
/** Who answers the questions: nobody, Proton's Lumo, or a model of the user's own. */
export type Service = "off" | "lumo" | "local";

export interface AssistantSettings {
  service: Service;
  lumoModel: string;
  localUrl: string;
  /** Empty until one was chosen. */
  localModel: string;
}

/** After how many minutes the app locks itself; 0 is as soon as it is left. */
export const LOCK_AFTER = [0, 1, 5, 15, 60] as const;
export type LockAfter = (typeof LOCK_AFTER)[number];

export interface Settings {
  theme: Theme;
  language: Language;
  /** Whether the list of vaults has only the ones with notes. */
  onlyWithNotes: boolean;
  /** Whether the lists show the start of each note. */
  notePreviews: boolean;
  /** The items beside notes that are shown. */
  kinds: readonly ItemKind[];
  noteSort: Sort<NoteOrder>;
  vaultSort: Sort<VaultOrder>;
  assistant: AssistantSettings;
  /** Whether the app asks who opens it. */
  lock: boolean;
  lockAfter: LockAfter;
}

const KEY = "notes.settings";
/** Where Ollama listens on the computer it runs on. */
export const LOCAL_URL = "http://localhost:11434/v1";
const ASSISTANT: AssistantSettings = { service: "off", lumoModel: "lumo-lite", localUrl: LOCAL_URL, localModel: "" };
const DEFAULTS: Omit<Settings, "language"> = { theme: "system", onlyWithNotes: true, notePreviews: true, kinds: [], noteSort: naturalSort("modified"), vaultSort: naturalSort("name"), assistant: ASSISTANT, lock: false, lockAfter: 5 };

export const languageCodes = Object.keys(LANGUAGES) as Language[];

const flag = (value: unknown, otherwise: boolean): boolean => (typeof value === "boolean" ? value : otherwise);
const oneOf = <T extends string>(value: unknown, choices: readonly T[], otherwise: T): T => (choices.includes(value as T) ? (value as T) : otherwise);

function sortFrom<By extends string>(value: unknown, orders: readonly By[], otherwise: Sort<By>): Sort<By> {
  const { by, asc } = (value ?? {}) as Partial<Record<keyof Sort<By>, unknown>>;
  return orders.includes(by as By) && typeof asc === "boolean" ? { by: by as By, asc } : otherwise;
}

const words = (value: unknown, otherwise: string): string => (typeof value === "string" ? value : otherwise);

function assistantFrom(value: unknown): AssistantSettings {
  const { service, lumoModel, localUrl, localModel } = (value ?? {}) as Partial<Record<keyof AssistantSettings, unknown>>;
  return {
    service: oneOf(service, ["off", "lumo", "local"], ASSISTANT.service),
    lumoModel: words(lumoModel, ASSISTANT.lumoModel),
    localUrl: words(localUrl, ASSISTANT.localUrl),
    localModel: words(localModel, ASSISTANT.localModel),
  };
}

/** The language of the window until one is chosen, from the one of the system. */
export const languageFor = (system: string): Language => oneOf(system.slice(0, 2).toLowerCase(), languageCodes, "en");

/** Settings from their stored form; anything missing or odd gets its default, the language the one given. */
export function parseSettings(json: string | null, language: Language): Settings {
  let data: Partial<Record<keyof Settings, unknown>> = {};
  try {
    data = (JSON.parse(json ?? "{}") as typeof data | null) ?? {};
  } catch {
    // (unreadable settings are the defaults)
  }
  return {
    theme: oneOf(data.theme, ["system", "dark", "light"], DEFAULTS.theme),
    language: oneOf(data.language, languageCodes, language),
    onlyWithNotes: flag(data.onlyWithNotes, DEFAULTS.onlyWithNotes),
    notePreviews: flag(data.notePreviews, DEFAULTS.notePreviews),
    kinds: Array.isArray(data.kinds) ? ITEM_KINDS.filter((kind) => (data.kinds as unknown[]).includes(kind)) : DEFAULTS.kinds,
    noteSort: sortFrom(data.noteSort, NOTE_ORDERS, DEFAULTS.noteSort),
    vaultSort: sortFrom(data.vaultSort, VAULT_ORDERS, DEFAULTS.vaultSort),
    assistant: assistantFrom(data.assistant),
    lock: flag(data.lock, DEFAULTS.lock),
    lockAfter: LOCK_AFTER.find((minutes) => minutes === data.lockAfter) ?? DEFAULTS.lockAfter,
  };
}

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let current = parseSettings(stored(), languageFor(navigator.language));

export const settings = (): Settings => current;

export function changeSettings(change: Partial<Settings>): void {
  current = { ...current, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // (the choice lasts until the window closes)
  }
}

export const changeAssistant = (change: Partial<AssistantSettings>): void => changeSettings({ assistant: { ...current.assistant, ...change } });

/** Puts the chosen theme on the page; "system" leaves it to Windows. */
export function applyTheme(): void {
  if (current.theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = current.theme;
}
