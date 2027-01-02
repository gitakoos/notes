import { ICONS } from "../icons";
import { isPhone } from "../phone";
import { stageOf, type AppState, type Stage } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import { play } from "./motion";
import { passwordLine } from "./password-line";

const WAITING: ReadonlySet<Stage> = new Set(["browser", "proton", "vaults"]);

/** The page before the vaults: the sign-in, what is waited for, and what went wrong. The mark stays while the words change. */
export class WelcomePage {
  readonly node: HTMLElement;
  private readonly mark = el("div", "welcome-mark", [icon(ICONS.noteText)]);
  private readonly words = el("div", "welcome-words");
  private shown = "";

  constructor(private readonly actions: Actions) {
    this.words.setAttribute("role", "status");
    this.node = el("div", "welcome", [this.mark, this.words]);
  }

  render(state: AppState): void {
    const stage = stageOf(state);
    const key = `${stage} ${state.extraPassword} ${state.error}`;
    if (key === this.shown) return;
    this.shown = key;
    this.mark.classList.toggle("is-waiting", WAITING.has(stage));
    this.words.replaceChildren(...this.wordsOf(stage, state));
    play(this.words);
    if (stage === "extra-password") this.words.querySelector("input")?.focus();
  }

  private wordsOf(stage: Stage, { error, extraPassword }: AppState): HTMLElement[] {
    const title = (words: string): HTMLElement => el("h1", "place-title", [words]);
    const hint = (words: string): HTMLElement => el("p", "hint", [words]);
    if (stage === "sign-in") return [title(TEXT.signInTitle), hint(TEXT.signInHint), button("pill pill-strong", TEXT.signIn, () => this.actions.signIn())];
    const cancel = (): HTMLElement => button("pill", TEXT.cancel, () => this.actions.giveUpSignIn());
    if (stage === "browser") return [title(TEXT.signingIn), hint(isPhone ? TEXT.signingInPhone : TEXT.signingInHint), cancel()];
    if (stage === "extra-password") {
      const field = passwordLine((password) => this.actions.giveExtraPassword(password).then(() => ""), extraPassword === "wrong" ? TEXT.wrongPassword : "", TEXT.signIn);
      return [title(TEXT.extraPassword), hint(TEXT.extraPasswordHint), field, cancel()];
    }
    if (stage === "proton" && extraPassword === "given") return [title(TEXT.connecting), cancel()];
    if (stage === "error") return [title(TEXT.noConnect), el("p", "hint is-error", [error]), button("pill pill-strong", TEXT.retry, () => this.actions.reload())];
    return [title(stage === "vaults" ? TEXT.loadingVaults : TEXT.connecting)];
  }
}
