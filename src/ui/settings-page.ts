import { message, notify, store } from "../app-store";
import type { Model } from "../assistant/answer";
import { findParts, flowing, type Licences, type Part } from "../licences";
import { assistantError, hasKey, isKeyTaken, listModels, setKey } from "../assistant/ask";
import { ICONS } from "../icons";
import { isPhone } from "../phone";
import { applyTheme, changeAssistant, changeSettings, settings, type Language, type Service, type Theme } from "../settings";
import { TEXT } from "../text";
import { version } from "../../package.json";
import { openPage, type WebPage } from "../pass/api";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, takeWordsAsTyped } from "./dom";
import { play } from "./motion";
import type { ContextMenu } from "./popover";
import { askSignOut } from "./prompts";
import { menuTool } from "./tool";

/** A few choices side by side, one of them chosen. */
function choiceRow<T extends string>(label: string, choices: readonly (readonly [T, string])[], chosen: T, choose: (value: T) => void): HTMLElement {
  const buttons = choices.map(([value, name]) => {
    const b = button("segment", name, () => {
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === b)));
      choose(value);
    });
    b.setAttribute("aria-pressed", String(value === chosen));
    return b;
  });
  return el("div", "setting", [el("span", "", [label]), el("div", "segments", buttons)]);
}

/** Who the assistant is: nobody, Lumo with a key, or a model on this computer. */
function assistantSettings(menu: ContextMenu): HTMLElement {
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
  const restart = (): void => {
    draw();
    if (settings().assistant.service === "local" || hasKey()) void loadModels();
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
    input.value = settings().assistant.localUrl;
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
    else if (service === "local") rows.replaceChildren(urlRow(), modelRow(), problem, el("p", "hint", [TEXT.localHint]));
    else rows.replaceChildren(keyRow(), ...(hasKey() ? [modelRow()] : []), problem, el("p", "hint", [TEXT.keyHint]));
  };
  const services: [Service, string][] = [
    ["off", TEXT.off],
    ["lumo", "Lumo"],
    ...(isPhone ? [] : [["local", TEXT.localModel] as [Service, string]]),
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

/** A row that leads to a page of its own. */
const wayRow = (label: string, hint: string, go: () => void): HTMLElement => button("setting setting-way", [el("span", "", [label]), el("span", "setting-value", [hint, icon(ICONS.chevronRight)])], go);

const linkRow = (label: string, words: string, page: WebPage): HTMLElement =>
  el("div", "setting", [el("span", "", [label]), button("pill", words, () => void openPage(page).catch(() => notify("error", TEXT.noBrowser)))]);

const group = (name: string | null, rows: HTMLElement[]): HTMLElement => el("section", "settings-group", [name && el("h2", "settings-name", [name]), el("div", "settings-rows", rows)]);

/** The app is loaded again for another language: the settings come back after it. */
const REOPEN = "notes.settings-open";
export const reopenSettings = (): void => sessionStorage.setItem(REOPEN, "1");

/** The settings, a page of its own over the whole window; what is about the app and the licences are pages under it. */
export class SettingsPage {
  readonly node = el("main", "full settings");
  /** The pages from the settings to the one that is shown. */
  private readonly pages: HTMLElement[] = [];
  private onClose: () => void = () => undefined;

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

  /** One page up, from the settings back to the window. */
  back(): void {
    if (this.pages.length <= 1) return this.close();
    this.menu.hide();
    this.pages.pop()!.remove();
    this.reveal("is-backward");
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
    this.reveal("is-forward");
  }

  private reveal(way: "is-forward" | "is-backward"): void {
    this.node.hidden = false;
    this.pages.forEach((page, at) => (page.hidden = at < this.pages.length - 1));
    const page = this.pages.at(-1)!;
    this.node.scrollTop = Number(page.dataset.scroll ?? 0);
    play(page, way);
  }

  /** Goes a page deeper, and keeps the place on this one for the way back. */
  private enter(title: string, rows: HTMLElement[]): void {
    this.pages.at(-1)!.dataset.scroll = String(this.node.scrollTop);
    this.show(title, rows);
  }

  private settingRows(): HTMLElement[] {
    const { theme, language, onlyWithNotes, previews } = settings();
    const themes: [Theme, string][] = [
      ["system", TEXT.themeSystem],
      ["dark", TEXT.themeDark],
      ["light", TEXT.themeLight],
    ];
    const languages: [Language, string][] = [
      ["hu", "Magyar"],
      ["en", "English"],
    ];
    return [
      group(TEXT.look, [
        choiceRow(TEXT.theme, themes, theme, (value) => {
          changeSettings({ theme: value });
          applyTheme();
        }),
        choiceRow(TEXT.language, languages, language, (value) => value !== settings().language && this.actions.changeLanguage(value)),
      ]),
      group(TEXT.lists, [
        choiceRow(TEXT.vaultList, [["some", TEXT.withNotes], ["all", TEXT.all]], onlyWithNotes ? "some" : "all", (value) => changeSettings({ onlyWithNotes: value === "some" })),
        choiceRow(TEXT.previews, [["off", TEXT.off], ["on", TEXT.on]], previews ? "on" : "off", (value) => changeSettings({ previews: value === "on" })),
      ]),
      group(null, [assistantSettings(this.menu)]),
      group(TEXT.account, [el("div", "setting", [el("span", "setting-name", [store.current.account?.name || TEXT.account]), button("pill pill-danger", TEXT.signOut, () => askSignOut(this.actions))])]),
      group(null, [wayRow(TEXT.about, `${TEXT.app} ${version}`, () => this.enter(TEXT.about, this.aboutRows()))]),
    ];
  }

  private aboutRows(): HTMLElement[] {
    return [
      group(null, [
        el("div", "setting", [el("span", "", [TEXT.version]), el("span", "setting-value", [`${TEXT.app} ${version}`])]),
        linkRow(TEXT.author, "akoos.eu", "author"),
        linkRow(TEXT.source, "github.com/gitakoos/notes", "source"),
        wayRow(TEXT.licences, "GPL-3.0", () => void this.openLicences()),
      ]),
      el("p", "hint", [TEXT.aboutHint]),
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
