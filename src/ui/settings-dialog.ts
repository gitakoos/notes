import { message, notify } from "../app-store";
import type { Model } from "../assistant/answer";
import { assistantError, hasKey, isKeyTaken, listModels, setKey } from "../assistant/ask";
import { ICONS } from "../icons";
import { isPhone } from "../phone";
import { applyTheme, changeAssistant, changeSettings, settings, type Language, type Service, type Theme } from "../settings";
import { TEXT } from "../text";
import { version } from "../../package.json";
import { openPage, type WebPage } from "../pass/api";
import type { Actions } from "./actions";
import { openDialog } from "./dialog";
import { button, el, iconButton } from "./dom";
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

/** What this app is, whose, and where its code is. */
function about(): HTMLElement {
  const link = (label: string, words: string, page: WebPage): HTMLElement =>
    el("div", "setting", [el("span", "", [label]), button("pill", words, () => void openPage(page).catch(() => notify("error", TEXT.noBrowser)))]);
  return el("section", "about", [
    el("div", "setting", [el("span", "", [TEXT.version]), el("span", "setting-value", [`${TEXT.app} ${version}`])]),
    link(TEXT.author, "akoos.eu", "author"),
    link(TEXT.source, "github.com/gitakoos/notes", "source"),
    el("p", "hint", [TEXT.aboutHint]),
  ]);
}

export function openSettings(actions: Actions, menu: ContextMenu, onClose: () => void = () => undefined): void {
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
  const close = (): void => {
    actions.redraw();
    onClose();
  };
  const dialog = openDialog("dialog-ask", [
    el("h2", "dialog-title", [TEXT.settings]),
    choiceRow(TEXT.theme, themes, theme, (value) => {
      changeSettings({ theme: value });
      applyTheme();
    }),
    choiceRow(TEXT.language, languages, language, (value) => {
      dialog.close();
      if (value !== language) actions.changeLanguage(value);
    }),
    choiceRow(TEXT.vaultList, [["some", TEXT.withNotes], ["all", TEXT.all]], onlyWithNotes ? "some" : "all", (value) => changeSettings({ onlyWithNotes: value === "some" })),
    choiceRow(TEXT.previews, [["off", TEXT.off], ["on", TEXT.on]], previews ? "on" : "off", (value) => {
      changeSettings({ previews: value === "on" });
      actions.redraw();
    }),
    assistantSettings(menu),
    about(),
    el("div", "dialog-actions", [
      button("pill pill-danger", TEXT.signOut, () => {
        dialog.close();
        askSignOut(actions);
      }),
      button("pill pill-strong", TEXT.close, () => dialog.close()),
    ]),
  ], close, () => menu.isOpen);
}
