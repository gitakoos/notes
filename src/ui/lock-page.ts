import { message } from "../app-store";
import { ICONS } from "../icons";
import { drawn, unlock } from "../lock";
import { lockHost, type LockKind } from "../pass/api";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import { passwordLine } from "./password-line";
import { signingOut } from "./prompts";
import { titlebar } from "./titlebar";

/** The page over everything while the app is locked. It is a dialog, so nothing under it can be reached. */
export class LockPage {
  private readonly page = el("div", "welcome");
  readonly node = el("dialog", "lock-page", [isPhone ? null : titlebar(), this.page]);
  private kind: LockKind | null = null;
  private isAsking = false;
  private isShown = false;

  constructor(private readonly actions: Actions) {
    this.node.addEventListener("cancel", (event) => event.preventDefault());
    this.node.addEventListener("keydown", (event) => event.key === "Escape" && event.preventDefault());
    this.node.addEventListener("close", () => this.isShown && this.node.showModal());
  }

  render(locked: boolean): void {
    if (locked === this.isShown) return;
    this.isShown = locked;
    if (!locked) return this.node.close();
    this.draw();
    this.node.showModal();
  }

  /** Asks for the owner; on Linux the password is typed on the page. */
  async ask(): Promise<void> {
    if (!this.isShown || this.isAsking) return;
    this.isAsking = true;
    try {
      this.kind ??= await lockHost.kind();
      this.draw();
      await drawn();
      if (this.kind !== "password" && !(await unlock())) this.draw(TEXT.notUnlocked);
    } catch (error) {
      this.draw(message(error));
    } finally {
      this.isAsking = false;
    }
  }

  tell(words: string): void {
    this.draw(words);
  }

  private draw(problem = ""): void {
    const words: HTMLElement[] = [el("h1", "place-title", [TEXT.locked])];
    if (this.kind === "password") words.push(this.passwordForm(problem), button("pill", TEXT.forgotPassword, () => this.askSignOut()));
    else words.push(el("p", problem ? "hint is-error" : "hint", [problem]), button("pill pill-strong", TEXT.unlock, () => void this.ask()));
    this.show(words);
    this.page.querySelector<HTMLElement>("input, .pill")?.focus();
  }

  private show(words: HTMLElement[]): void {
    this.page.replaceChildren(el("div", "welcome-mark", [icon(ICONS.lock)]), el("div", "welcome-words", words));
  }

  private passwordForm(problem: string): HTMLElement {
    return passwordLine((password) => unlock(password).then((isOpen) => (isOpen ? "" : TEXT.wrongPassword), message), problem);
  }

  /** The only way in without the password: everything on this device goes, and Proton asks who it is. */
  private askSignOut(): void {
    const words = el("p", "hint", [TEXT.signOutAsk]);
    words.setAttribute("aria-live", "polite");
    const problem = el("p", "hint is-error");
    const cancel = button("pill", TEXT.cancel, () => this.draw());
    const setRunning = (on: boolean): void => {
      signOut.disabled = cancel.disabled = on;
      signOut.classList.toggle("is-busy", on);
      words.textContent = on ? TEXT.signingOut : TEXT.signOutAsk;
    };
    const leave = signingOut(this.actions);
    const signOut = button("pill pill-danger", TEXT.signOut, () => {
      problem.textContent = "";
      setRunning(true);
      void leave().catch((error) => {
        setRunning(false);
        problem.textContent = message(error);
      });
    });
    this.show([el("h1", "place-title", [TEXT.signOut]), words, problem, el("div", "dialog-actions", [cancel, signOut])]);
  }
}
