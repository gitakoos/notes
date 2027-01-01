import { message, notify, store } from "../app-store";
import { formatDuration, formatWhen } from "../format";
import { ICONS } from "../icons";
import type { Note } from "../pass/model";
import { DEFAULT_LINK_TIME, isEmail, isOpen, LINK_READS, LINK_TIMES, type Person, type Role, type SecureLink, type Shared } from "../pass/sharing";
import { isPhone } from "../phone";
import { findNote } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { ask, openDialog } from "./dialog";
import { button, el, iconButton, type Child } from "./dom";
import type { ContextMenu } from "./popover";
import { menuTool } from "./tool";

const ROLE_WORDS: Record<Person["role"], string> = { viewer: TEXT.canView, editor: TEXT.canEdit, manager: TEXT.roleManager, owner: TEXT.roleOwner, other: "" };

/** A line with what can be done with it at its right. */
const line = (name: string, state: string, tools: Child[]): HTMLElement =>
  el("div", "setting share-line", [el("span", "share-name", [name, el("span", "setting-status", [state])]), el("div", "share-tools", tools)]);

/** Shares one item: by a link, with people through Proton, and on a phone as a text for another app. */
export function openShare(menu: ContextMenu, actions: Actions, note: Note): void {
  const { sharing } = actions;
  let isClosed = false;
  let [lifetime, reads]: [number, number | null] = [DEFAULT_LINK_TIME, null];
  let role: Role = "viewer";
  let shared: Shared = { links: [], people: [] };
  let isInviting = false;
  const links = el("div", "share-list");
  const people = el("div", "share-list");
  const problem = el("p", "hint is-error");
  problem.hidden = true;

  /** Does something at Proton with the button resting meanwhile; why it was refused stands at the bottom. */
  const work = async <T>(tool: HTMLButtonElement, run: () => Promise<T>): Promise<T | undefined> => {
    problem.hidden = tool.disabled = true;
    tool.classList.add("is-busy");
    try {
      return await run();
    } catch (error) {
      problem.textContent = message(error);
      problem.hidden = false;
    } finally {
      tool.disabled = false;
      tool.classList.remove("is-busy");
    }
  };
  const send = (text: string): void => void sharing.sendText(text).catch((error: unknown) => notify("error", message(error)));
  const load = async (): Promise<void> => {
    shared = await sharing.read(note.id);
    if (!isClosed) draw();
  };

  const linkLine = (link: SecureLink): HTMLElement => {
    const { url } = link;
    const isUsable = url !== null && isOpen(link, Date.now());
    const drop = (): void =>
      ask({
        title: TEXT.deleteLink,
        text: TEXT.deleteLinkAsk,
        action: TEXT.trash,
        isDanger: true,
        run: async () => {
          await sharing.deleteLink(note.id, link.id);
          shared = { ...shared, links: (shared.links ?? []).filter(({ id }) => id !== link.id) };
          draw();
        },
      });
    return line(isOpen(link, Date.now()) ? TEXT.linkUntil.replace("{}", formatWhen(link.expires * 1000)) : TEXT.linkOver, `${TEXT.linkOpened} ${link.reads}${link.maxReads === null ? "" : ` / ${link.maxReads}`}`, [
      ...(isUsable && isPhone ? [iconButton(TEXT.share, ICONS.share, () => send(url))] : []),
      ...(isUsable ? [iconButton(TEXT.copyLink, ICONS.copy, () => actions.copySecret(url))] : []),
      iconButton(TEXT.deleteLink, ICONS.trash, drop),
    ]);
  };
  const personLine = (person: Person): HTMLElement => {
    const drop = (): void =>
      ask({
        title: `${TEXT.removePerson}: ${person.email}`,
        text: TEXT.removePersonAsk,
        action: TEXT.removePerson,
        isDanger: true,
        run: async () => {
          await sharing.removePerson(note.id, person);
          shared = { ...shared, people: (shared.people ?? []).filter(({ id }) => id !== person.id) };
          draw();
        },
      });
    const state = [ROLE_WORDS[person.role], person.state === "member" ? "" : TEXT.invited].filter(Boolean).join(" · ");
    return line(person.email, state, person.role === "owner" ? [] : [iconButton(TEXT.removePerson, ICONS.close, drop)]);
  };
  const draw = (): void => {
    const untold = (): HTMLElement[] => [el("p", "hint", [TEXT.sharedUntold])];
    links.replaceChildren(...(shared.links?.map(linkLine) ?? untold()));
    people.replaceChildren(...(shared.people?.map(personLine) ?? untold()));
  };

  const times = menuTool(menu, TEXT.linkExpires, "", () => LINK_TIMES.map((time) => ({ label: formatDuration(time), checked: time === lifetime, run: () => setTime(time) })), formatDuration(lifetime));
  const readsWords = (count: number | null): string => (count === null ? TEXT.noLimit : String(count));
  const limits = menuTool(menu, TEXT.linkViews, "", () => LINK_READS.map((count) => ({ label: readsWords(count), checked: count === reads, run: () => setReads(count) })), readsWords(reads));
  const roles = menuTool(menu, TEXT.people, "", () => (["viewer", "editor"] as const).map((one) => ({ label: ROLE_WORDS[one], checked: one === role, run: () => setRole(one) })), ROLE_WORDS[role]);
  const say = (tool: HTMLElement, words: string): void => void (tool.querySelector(".tool-value")!.textContent = words);
  const setTime = (time: number): void => say(times, formatDuration((lifetime = time)));
  const setReads = (count: number | null): void => say(limits, readsWords((reads = count)));
  const setRole = (one: Role): void => say(roles, ROLE_WORDS[(role = one)]);

  const create = button("pill pill-strong", TEXT.createLink, () =>
    void work(create, async () => {
      const link = await sharing.createLink(note.id, lifetime, reads);
      shared = { ...shared, links: [link, ...(shared.links ?? [])] };
      draw();
    }),
  );
  const email = el("input", "field-input");
  email.type = "email";
  email.placeholder = TEXT.emailAddress;
  email.setAttribute("aria-label", TEXT.emailAddress);
  email.autocomplete = "off";
  email.spellcheck = false;
  const invite = el("button", "pill pill-strong", [TEXT.invite]);
  invite.type = "submit";
  let isLoaded = false;
  create.disabled = invite.disabled = true;
  const syncInvite = (): void => void (invite.disabled = !isLoaded || isInviting || !isEmail(email.value.trim()));
  email.addEventListener("input", syncInvite);
  const form = el("form", "share-invite", [email, roles, invite]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (invite.disabled) return;
    const address = email.value.trim();
    isInviting = email.readOnly = true;
    void work(invite, async () => {
      await sharing.invite(note.id, address, role);
      email.value = "";
      notify("ok", TEXT.inviteSent);
      await load();
    }).finally(() => {
      isInviting = email.readOnly = false;
      syncInvite();
    });
  });

  const part = (title: string, hint: string, rows: Child[]): HTMLElement => el("section", "share-part", [el("h3", "share-title", [title]), el("p", "hint", [hint]), ...rows]);
  const setting = (name: string, tool: HTMLElement): HTMLElement => el("div", "setting", [el("span", "", [name]), tool]);
  const loading = el("div", "skeleton share-loading");
  const close = button("pill", TEXT.close, () => dialog.close());
  const content = el("div", "transfer-rows", [
    part(TEXT.secureLink, TEXT.secureLinkHint, [setting(TEXT.linkExpires, times), setting(TEXT.linkViews, limits), create, links]),
    part(TEXT.people, TEXT.peopleHint, [form, people]),
    isPhone && part(TEXT.sendText, TEXT.sendTextHint, [button("pill share-send", TEXT.sendText, () => {
      const { title, text } = findNote(store.current, note.id) ?? note;
      send([title, text].filter(Boolean).join("\n\n"));
    })]),
    loading,
    problem,
  ]);
  content.tabIndex = -1;
  content.autofocus = true;
  const dialog = openDialog(
    "dialog-share",
    [el("div", "transfer", [el("h2", "dialog-title", [`${TEXT.share}: ${note.title || TEXT.untitled}`]), content, el("div", "dialog-actions", [close])])],
    () => (isClosed = true),
    () => menu.isOpen,
  );
  load()
    .catch((error: unknown) => {
      problem.textContent = message(error);
      problem.hidden = false;
    })
    .finally(() => {
      // (a link made while the list is on its way would go missing from it)
      isLoaded = true;
      create.disabled = false;
      syncInvite();
      loading.remove();
    });
}
