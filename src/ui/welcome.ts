import { ICONS } from "../icons";
import { isPhone } from "../phone";
import { stageOf, type AppState, type Stage } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import { play } from "./motion";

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
    const key = `${stage} ${state.error}`;
    if (key === this.shown) return;
    this.shown = key;
    this.mark.classList.toggle("is-waiting", WAITING.has(stage));
    this.words.replaceChildren(...this.wordsOf(stage, state.error));
    play(this.words, "is-arriving");
  }

  private wordsOf(stage: Stage, error: string): HTMLElement[] {
    const title = (words: string): HTMLElement => el("h1", "place-title", [words]);
    const hint = (words: string): HTMLElement => el("p", "hint", [words]);
    if (stage === "sign-in") return [title(TEXT.signInTitle), hint(TEXT.signInHint), button("pill pill-strong", TEXT.signIn, () => this.actions.signIn())];
    if (stage === "browser") return [title(TEXT.signingIn), hint(isPhone ? TEXT.signingInPhone : TEXT.signingInHint), button("pill", TEXT.cancel, () => this.actions.giveUpSignIn())];
    if (stage === "error") return [title(TEXT.noConnect), el("p", "hint is-error", [error]), button("pill pill-strong", TEXT.retry, () => this.actions.reload())];
    return [title(stage === "vaults" ? TEXT.loadingVaults : TEXT.connecting)];
  }
}
