import { naturalSort, NOTE_ORDERS, VAULT_ORDERS, type NoteOrder, type Sort, type VaultOrder } from "./pass/sort";

export type Theme = "system" | "dark" | "light";
export type Language = "hu" | "en";
/** Who answers the questions: nobody, Proton's Lumo, or a model on this computer. */
export type Service = "off" | "lumo" | "local";

export interface AssistantSettings {
  service: Service;
  lumoModel: string;
  localUrl: string;
  /** Empty until one was chosen. */
  localModel: string;
}

export interface Settings {
  theme: Theme;
  language: Language;
  /** The vault open last, and the account it belongs to. */
  vault: string | null;
  account: string | null;
  /** The vaults opened last, the newest first. */
  recentVaults: readonly string[];
  /** Whether the list of vaults has only the ones with notes. */
  onlyWithNotes: boolean;
  /** Whether a folder's list shows the start of each note. */
  previews: boolean;
  noteSort: Sort<NoteOrder>;
  vaultSort: Sort<VaultOrder>;
  assistant: AssistantSettings;
}

const KEY = "passnotes.settings";
const ASSISTANT: AssistantSettings = { service: "off", lumoModel: "lumo-lite", localUrl: "http://localhost:11434/v1", localModel: "" };
const DEFAULTS: Omit<Settings, "language"> = { theme: "system", vault: null, account: null, recentVaults: [], onlyWithNotes: true, previews: false, noteSort: naturalSort("modified"), vaultSort: naturalSort("name"), assistant: ASSISTANT };
const MAX_RECENT_VAULTS = 20;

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
export const languageFor = (system: string): Language => (/^hu\b/i.test(system) ? "hu" : "en");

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
    language: oneOf(data.language, ["hu", "en"], language),
    vault: typeof data.vault === "string" ? data.vault : null,
    account: typeof data.account === "string" ? data.account : null,
    recentVaults: Array.isArray(data.recentVaults) ? data.recentVaults.filter((id) => typeof id === "string") : [],
    onlyWithNotes: flag(data.onlyWithNotes, DEFAULTS.onlyWithNotes),
    previews: flag(data.previews, DEFAULTS.previews),
    noteSort: sortFrom(data.noteSort, NOTE_ORDERS, DEFAULTS.noteSort),
    vaultSort: sortFrom(data.vaultSort, VAULT_ORDERS, DEFAULTS.vaultSort),
    assistant: assistantFrom(data.assistant),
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

/** Remembers the vault that is open now, first of the ones opened last. */
export const rememberVault = (shareId: string): void => changeSettings({ vault: shareId, recentVaults: [shareId, ...current.recentVaults.filter((id) => id !== shareId)].slice(0, MAX_RECENT_VAULTS) });

/** Puts the chosen theme on the page; "system" leaves it to Windows. */
export function applyTheme(): void {
  if (current.theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = current.theme;
}
