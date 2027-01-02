import { message, store } from "../app-store";
import type { Model } from "../assistant/answer";
import { findParts, flowing, type Licences, type Part } from "../licences";
import { assistantError, hasKey, isKeyTaken, listModels, setKey } from "../assistant/ask";
import { ICONS } from "../icons";
import { IS_WINDOWS, isPhone } from "../phone";
import { applyLook, changeAssistant, changeSettings, languageCodes, LANGUAGES, LOCAL_URL, settings, type Service, type Theme } from "../settings";
import type { ItemKind } from "../pass/model";
import { showKinds } from "../reading";
import type { AppState } from "../state";
import { TEXT } from "../text";
import { version } from "../../package.json";
import { aboutRows, accessRows } from "./about-page";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, takeWordsAsTyped } from "./dom";
import { rightsRows } from "./ask-rights";
import { tellReminders } from "../reminders";
import { lockSettings } from "./lock-settings";
import { logRows } from "./log-page";
import { play } from "./motion";
import type { ContextMenu, MenuItem } from "./popover";
import { askSignOut } from "./prompts";
import { choiceRow, group, wayRow } from "./setting-rows";
import { storageRows } from "./storage-page";
import { SyncPage } from "./sync-page";
import { menuTool } from "./tool";

/** The items beside notes that can be shown, each with what it is. */
function itemSettings(): HTMLElement {
  const row = (kind: ItemKind, label: string, hint = ""): HTMLElement => {
    const { kinds } = settings();
    const node = choiceRow(label, [["off", TEXT.off], ["on", TEXT.on]], kinds.includes(kind) ? "on" : "off", (value) => {
      const others = settings().kinds.filter((one) => one !== kind);
      showKinds(value === "on" ? [...others, kind] : others);
    });
    if (hint) node.firstElementChild!.append(el("span", "setting-status", [hint]));
    return node;
  };
  return group(TEXT.otherItems, [row("custom", TEXT.customItems, TEXT.customItemsHint), row("ssh-key", TEXT.sshKeys), row("wifi", TEXT.wifiNetworks), el("p", "hint", [TEXT.otherItemsHint])]);
}

const traySettings = (): HTMLElement =>
  group(null, [
    choiceRow(TEXT.toTray, [["off", TEXT.off], ["on", TEXT.on]], settings().toTray ? "on" : "off", (value) => changeSettings({ toTray: value === "on" })),
    el("p", "hint", [TEXT.toTrayHint]),
  ]);

/** Whether a notification says what it is about. */
const reminderSettings = (): HTMLElement =>
  group(TEXT.reminders, [
    choiceRow(TEXT.reminderText, [["off", TEXT.off], ["on", TEXT.on]], settings().reminderText ? "on" : "off", (value) => {
      changeSettings({ reminderText: value === "on" });
      void tellReminders();
    }),
    el("p", "hint", [[TEXT.reminderTextHint, IS_WINDOWS && TEXT.reminderTextWindows].filter(Boolean).join(" ")]),
  ]);

/** Who the assistant is: nobody, Lumo with a key, or a model of the user's own. */
function assistantSettings(menu: ContextMenu, openRights: () => void): HTMLElement {
  const rightsRow = (): HTMLElement => wayRow(TEXT.assistantRights, "", openRights);
  const rows = el("div", "setting-group");
  const problem = el("p", "hint is-error");
  let models: Model[] = [];
  let count = 0;

  const loadModels = async (): Promise<void> => {
    const mine = ++count;
    models = [];
    let words = "";
    try {
      models = await listModels();
      if (!models.length) words = TEXT.noModels;
    } catch (error) {
      words = message(error);
    }
    if (mine !== count) return;
    const { service, localModel } = settings().assistant;
    if (service === "local" && models.length && !models.some(({ id }) => id === localModel)) changeAssistant({ localModel: models.length === 1 ? models[0]!.id : "" });
    draw(words);
  };
  const saveKey = async (key: string): Promise<void> => {
    try {
      await setKey(key);
      draw();
      if (!key) return;
      const loading = loadModels();
      const mine = count;
      await loading;
      if (!(await isKeyTaken()) && mine === count) draw(TEXT.keyRefused);
    } catch (error) {
      draw(assistantError(error));
    }
  };
  /** The address as it is shown: the one of this device says nothing on a phone, where no server runs. */
  const shownUrl = (): string => {
    const { localUrl } = settings().assistant;
    return isPhone && localUrl === LOCAL_URL ? "" : localUrl;
  };
  const restart = (): void => {
    draw();
    const { service } = settings().assistant;
    if (service === "local" ? shownUrl() : hasKey()) void loadModels();
  };
  const field = (label: string, input: HTMLInputElement, tool: HTMLElement | null): HTMLElement => {
    input.setAttribute("aria-label", label);
    input.autocomplete = "off";
    input.spellcheck = false;
    return el("div", "field-label", [label, el("div", "setting-field", [input, tool])]);
  };
  const keyRow = (): HTMLElement => {
    if (hasKey()) return el("div", "setting", [el("span", "", [TEXT.lumoKey]), el("span", "setting-value", [TEXT.keyKept, iconButton(TEXT.trash, ICONS.trash, () => void saveKey(""))])]);
    const input = el("input", "field-input");
    input.type = "password";
    const save = button("pill", TEXT.save, () => input.value.trim() && void saveKey(input.value.trim()));
    input.addEventListener("keydown", (event) => event.key === "Enter" && save.click());
    return field(TEXT.lumoKey, input, save);
  };
  const urlRow = (): HTMLElement => {
    const input = el("input", "field-input");
    input.value = shownUrl();
    input.type = "url";
    input.placeholder = isPhone ? "http://192.168.1.10:11434/v1" : LOCAL_URL;
    input.addEventListener("change", () => {
      changeAssistant({ localUrl: input.value.trim(), localModel: "" });
      restart();
    });
    return field(TEXT.localUrl, input, null);
  };
  const modelRow = (): HTMLElement => {
    const { service, lumoModel, localModel } = settings().assistant;
    const chosen = service === "lumo" ? lumoModel : localModel;
    const choose = (id: string): void => {
      changeAssistant(service === "lumo" ? { lumoModel: id } : { localModel: id });
      draw();
    };
    const tool = menuTool(menu, TEXT.model, ICONS.ask, () => models.map(({ id, name }) => ({ label: name, checked: id === chosen, run: () => choose(id) })), models.find(({ id }) => id === chosen)?.name ?? (chosen || TEXT.chooseModel));
    tool.disabled = !models.length;
    return el("div", "setting", [el("span", "", [TEXT.model]), tool]);
  };
  const draw = (words = ""): void => {
    const { service } = settings().assistant;
    problem.textContent = words;
    problem.hidden = !words;
    if (service === "off") rows.replaceChildren();
    else if (service === "local") rows.replaceChildren(urlRow(), modelRow(), rightsRow(), problem, el("p", "hint", [TEXT.localHint]));
    else rows.replaceChildren(keyRow(), ...(hasKey() ? [modelRow(), rightsRow()] : []), problem, el("p", "hint", [TEXT.keyHint]));
  };
  const services: [Service, string][] = [
    ["off", TEXT.off],
    ["lumo", "Lumo"],
    ["local", TEXT.localModel],
  ];
  const node = el("div", "setting-group", [
    choiceRow(TEXT.assistant, services, settings().assistant.service, (service) => {
      count++;
      models = [];
      changeAssistant({ service });
      restart();
    }),
    rows,
  ]);
  restart();
  return node;
}

/** The app is loaded again for another language: the settings come back after it. */
const REOPEN = "notes.settings-open";
export const reopenSettings = (): void => sessionStorage.setItem(REOPEN, "1");

/** The settings, a page of its own over the whole window; what is about the app and the licences are pages under it. */
export class SettingsPage {
  readonly node = el("main", "full settings");
  /** The pages from the settings to the one that is shown. */
  private readonly pages: HTMLElement[] = [];
  private onClose: () => void = () => undefined;
  private sync: SyncPage | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.node.hidden = true;
  }

  get isOpen(): boolean {
    return this.pages.length > 0;
  }

  open(onClose: () => void = () => undefined): void {
    if (this.isOpen) return;
    this.onClose = onClose;
    this.show(TEXT.settings, this.settingRows());
    this.redraw();
  }

  /** Opens the page about saving by itself, from outside the settings. */
  openSync(): void {
    if (this.isOpen) return;
    this.onClose = () => undefined;
    this.show(TEXT.sync, this.syncRows());
    this.redraw();
  }

  /** Opens the page about what the assistant may do by itself. */
  openRights(): void {
    if (this.isOpen) return;
    this.onClose = () => undefined;
    this.show(TEXT.assistantRights, rightsRows());
    this.redraw();
  }

  /** Follows the state on the page that shows it. */
  render(state: AppState): void {
    if (this.sync?.node.isConnected) this.sync.render(state);
  }

  /** One page up, from the settings back to the window. */
  back(): void {
    if (this.pages.length <= 1) return this.close();
    this.menu.hide();
    this.pages.pop()!.remove();
    this.reveal();
  }

  close(): void {
    if (!this.isOpen) return;
    this.menu.hide();
    this.pages.length = 0;
    this.node.replaceChildren();
    this.node.hidden = true;
    this.redraw();
    this.onClose();
  }

  onKey(event: KeyboardEvent): void {
    const isBack = event.key === "Escape" || (event.altKey && !event.ctrlKey && event.key === "ArrowLeft");
    if (!isBack) return;
    event.preventDefault();
    if (!this.menu.isOpen) this.back();
  }

  private show(title: string, rows: HTMLElement[]): void {
    const head = el("div", "page-head", [iconButton(TEXT.back, ICONS.back, () => this.back()), el("h1", "place-title", [title])]);
    const page = el("div", "picker settings-page", [el("div", "picker-head", [head]), ...rows]);
    this.pages.push(page);
    this.node.append(page);
    this.reveal();
  }

  private reveal(): void {
    this.node.hidden = false;
    this.pages.forEach((page, at) => (page.hidden = at < this.pages.length - 1));
    const page = this.pages.at(-1)!;
    this.node.scrollTop = Number(page.dataset.scroll ?? 0);
    play(page);
  }

  /** Goes a page deeper, and keeps the place on this one for the way back. */
  private enter(title: string, rows: HTMLElement[]): void {
    this.pages.at(-1)!.dataset.scroll = String(this.node.scrollTop);
    this.show(title, rows);
  }

  private syncRows(): HTMLElement[] {
    this.sync = new SyncPage(this.actions, this.menu, (id) => {
      this.close();
      this.actions.openNote(id);
    });
    this.sync.render(store.current);
    return [this.sync.node];
  }

  private settingRows(): HTMLElement[] {
    const { theme, language, textWidth, onlyWithNotes, notePreviews } = settings();
    const themes: [Theme, string][] = [
      ["system", TEXT.themeSystem],
      ["dark", TEXT.themeDark],
      ["light", TEXT.themeLight],
    ];
    const languages = (): MenuItem[] => languageCodes.map((code) => ({ label: LANGUAGES[code], checked: code === language, run: () => code !== language && this.actions.changeLanguage(code) }));
    return [
      group(TEXT.look, [
        choiceRow(TEXT.theme, themes, theme, (value) => {
          changeSettings({ theme: value });
          applyLook();
        }),
        !isPhone && choiceRow(TEXT.textWidth, [["narrow", TEXT.widthNarrow], ["medium", TEXT.widthMedium], ["full", TEXT.widthFull]], textWidth, (value) => {
          changeSettings({ textWidth: value });
          applyLook();
        }),
        el("div", "setting", [el("span", "", [TEXT.language]), menuTool(this.menu, TEXT.language, "", languages, LANGUAGES[language])]),
      ]),
      group(TEXT.lists, [
        choiceRow(TEXT.vaultList, [["some", TEXT.withNotes], ["all", TEXT.all]], onlyWithNotes ? "some" : "all", (value) => changeSettings({ onlyWithNotes: value === "some" })),
        choiceRow(TEXT.previews, [["off", TEXT.off], ["on", TEXT.on]], notePreviews ? "on" : "off", (value) => changeSettings({ notePreviews: value === "on" })),
      ]),
      itemSettings(),
      reminderSettings(),
      group(null, [assistantSettings(this.menu, () => this.enter(TEXT.assistantRights, rightsRows()))]),
      ...(IS_WINDOWS ? [traySettings()] : []),
      lockSettings(this.menu),
      group(TEXT.account, [
        wayRow(TEXT.sync, "", () => this.enter(TEXT.sync, this.syncRows())),
        el("div", "setting", [el("span", "setting-name", [store.current.account?.name || TEXT.account]), button("pill pill-danger", TEXT.signOut, () => askSignOut(this.actions))]),
      ]),
      group(null, [
        wayRow(TEXT.access, "", () => this.enter(TEXT.access, accessRows())),
        wayRow(TEXT.storage, "", () => this.enter(TEXT.storage, storageRows())),
        wayRow(TEXT.log, "", () => this.enter(TEXT.log, logRows())),
        wayRow(TEXT.about, `${TEXT.app} ${version}`, () => this.enter(TEXT.about, aboutRows(() => void this.openLicences()))),
      ]),
    ];
  }

  private async openLicences(): Promise<void> {
    const from = this.pages.at(-1);
    const licences = (await import("../licences.json")).default as Licences;
    if (this.pages.at(-1) !== from) return;
    const search = el("input", "search-input");
    search.type = "search";
    search.placeholder = TEXT.findPart;
    search.setAttribute("aria-label", TEXT.findPart);
    takeWordsAsTyped(search);
    const list = el("div", "settings-parts");
    const read = (name: string, texts: readonly number[]): void => this.enter(name, texts.map((at) => el("p", "licence-text", [flowing(licences.texts[at]!)])));
    const partRow = (part: Part): HTMLElement => wayRow([part.name, part.version].filter(Boolean).join(" "), part.licence, () => read(part.name, part.texts));
    const draw = (): void => {
      const found = findParts(licences.parts, search.value);
      list.replaceChildren(...(found.length ? found.map(partRow) : [el("p", "hint", [TEXT.noMatch])]));
    };
    search.addEventListener("input", draw);
    draw();
    this.enter(TEXT.licences, [
      group(null, [wayRow(TEXT.app, "GPL-3.0", () => read(TEXT.app, [licences.own]))]),
      group(null, [el("p", "hint", [TEXT.licencesHint]), el("label", "search-field", [icon(ICONS.search), search]), list]),
    ]);
  }

  /** Shows the settings again after the app was loaded for another language. */
  resume(): void {
    if (sessionStorage.getItem(REOPEN) === null) return;
    sessionStorage.removeItem(REOPEN);
    this.open();
  }
}
