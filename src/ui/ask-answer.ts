import { toNoteText } from "../assistant/answer";
import { shownAnswer, type Refer, type Reference } from "../assistant/references";
import type { TalkView } from "../assistant/talk";
import type { Audience, Deed, Step } from "../assistant/worker";
import { counted } from "../format";
import { ICONS } from "../icons";
import { aroundChanges, diffLines } from "../pass/diff";
import type { Vault } from "../pass/model";
import { TEXT } from "../text";
import { comparison } from "./comparison";
import { button, el, icon, iconButton, vaultTile, type Child } from "./dom";
import { Editor, SILENT } from "./editor";
import type { ContextMenu } from "./popover";
import type { TextWorld } from "./text-world";
import { menuTool } from "./tool";

type Allowed = { shareId?: string } | null;

const QUESTIONS: Record<Deed["kind"], string> = { make: TEXT.deedMake, folder: TEXT.deedFolder, add: TEXT.deedChange, edit: TEXT.deedChange, move: TEXT.deedMove };
const DONE: Record<Deed["kind"], string> = { make: TEXT.stepMade, folder: TEXT.stepFolder, add: TEXT.stepChanged, edit: TEXT.stepChanged, move: TEXT.stepMoved };
const GLYPHS: Record<Deed["kind"], string> = { make: ICONS.noteAdd, folder: ICONS.folderAdd, add: ICONS.rename, edit: ICONS.rename, move: ICONS.move };

/** An answer in the talk: what the assistant said, looked at and did, in this order, and its questions to the user. */
export class AskAnswer implements Audience, TalkView {
  private readonly waits = el("p", "hint", [TEXT.askWaiting]);
  readonly node = el("div", "ask-answer", [this.waits]);
  private shown: Editor | null = null;
  private read: HTMLElement | null = null;
  private answer: ((allowed: Allowed) => void) | null = null;
  private isFinished = false;
  /** Whether something was done or looked at beside the words. */
  hasSteps = false;
  /** Whether it made or changed something itself. */
  hasDone = false;
  /** The notes it read, and the ones it made or changed. */
  readonly readIds = new Set<string>();
  readonly doneIds = new Set<string>();
  private readonly world: TextWorld;

  constructor(
    private readonly menu: ContextMenu,
    private readonly refer: Refer,
    private readonly events: { open(id: string): void; follow(reference: Reference): void; copy(address: string): void; grown(): void; done(step: Step & { kind: "done" }): void },
  ) {
    this.world = {
      hasNote: () => true,
      openNote: (target) => {
        const reference = refer(target);
        if (reference) events.follow(reference);
      },
      picture: () => null,
      hasFile: () => false,
      openFile: () => undefined,
      // (a page could be told in its address what the model read, so an answer opens none)
      openAddress: events.copy,
      copyAddress: events.copy,
      openReminder: () => undefined,
    };
  }

  show(text: string): void {
    if (!text) return;
    if (!this.shown) {
      this.shown = new Editor("", SILENT, this.world);
      this.put(this.shown.view.dom);
    }
    this.waits.hidden = true;
    this.shown.setText(shownAnswer(toNoteText(text), this.refer));
    this.events.grown();
  }

  nextRound(): void {
    this.shown = null;
    this.waits.hidden = this.isFinished;
    this.events.grown();
  }

  /** Nothing comes any more. */
  finish(): void {
    this.isFinished = true;
    this.answer?.(null);
    this.waits.hidden = true;
  }

  tell(step: Step): void {
    this.hasSteps = true;
    if (step.kind === "read") this.readIds.add(step.id);
    if (step.kind === "done" && step.id) this.doneIds.add(step.id);
    if (step.kind === "read" && this.read?.nextElementSibling === this.waits) this.read.append(", ", this.link(step.id, step.title));
    else this.put(this.stepRow(step));
    this.events.grown();
    if (step.kind !== "done") return;
    this.hasDone = true;
    if (!this.isFinished) this.events.done(step);
  }

  allow(deed: Deed, vaults?: readonly Vault[]): Promise<Allowed> {
    if (this.isFinished) return Promise.resolve(null);
    return new Promise((resolve) => {
      let shareId = vaults?.[0]?.shareId;
      const place = el("div", "ask-deed-place");
      const drawPlace = (): void => {
        const chosen = vaults?.find((vault) => vault.shareId === shareId);
        const items = () => (vaults ?? []).map((vault) => ({ label: vault.name, lead: vaultTile(vault), current: vault.shareId === shareId, run: () => ((shareId = vault.shareId), drawPlace()) }));
        place.replaceChildren(chosen ? menuTool(this.menu, TEXT.noteVault, "", items, chosen.name) : deed.place);
      };
      const end = (allowed: Allowed): void => {
        this.answer = null;
        card.remove();
        this.waits.hidden = false;
        resolve(allowed);
      };
      const yes = button("pill pill-strong", TEXT.allow, () => end(vaults ? { shareId } : {}));
      const card = el("section", "ask-deed", [
        el("h3", "ask-deed-question", [QUESTIONS[deed.kind]]),
        deed.title ? el("p", "ask-deed-title", [deed.title]) : null,
        place,
        this.preview(deed),
        el("div", "ask-deed-buttons", [button("pill", TEXT.refuse, () => end(null)), yes]),
      ]);
      card.setAttribute("aria-label", QUESTIONS[deed.kind]);
      drawPlace();
      this.answer = end;
      this.waits.hidden = true;
      this.put(card);
      this.events.grown();
      yes.focus();
    });
  }

  private put(node: HTMLElement): void {
    this.waits.before(node);
  }

  private preview({ before, after }: Deed): HTMLElement | null {
    if (!after?.text.trim()) return null;
    if (before) return el("div", "ask-deed-text", [comparison(aroundChanges(diffLines(before.text, after.text)))]);
    return el("div", "ask-deed-text", [new Editor(after.text, SILENT).view.dom]);
  }

  private link(id: string, title: string): HTMLElement {
    return button("ask-step-link", title.trim() || TEXT.untitled, () => this.events.open(id));
  }

  private stepRow(step: Step): HTMLElement {
    const row = (glyph: string, words: Child[], tool: HTMLElement | null = null): HTMLElement => el("div", "ask-step", [icon(glyph), el("span", "ask-step-words", words), tool]);
    switch (step.kind) {
      case "searched":
        return row(ICONS.search, [`${TEXT.stepSearched} ${step.words} · ${counted(step.count, TEXT.oneNote, TEXT.notesCounted)}`]);
      case "listed":
        return row(ICONS.folder, [`${TEXT.stepListed} ${step.place || TEXT.allVaults}`]);
      case "read": {
        const node = row(ICONS.noteText, [`${TEXT.stepRead} `, this.link(step.id, step.title)]);
        this.read = node.querySelector(".ask-step-words");
        return node;
      }
      case "refused":
        return row(ICONS.close, [`${TEXT.stepRefused} ${step.deed.title || step.deed.place}`]);
      case "done": {
        const { deed, id, undo } = step;
        const words = el("span", "ask-step-words", [`${DONE[deed.kind]} `, id ? this.link(id, deed.title) : deed.place, id && (deed.kind === "make" || deed.kind === "move") ? el("span", "ask-step-place", [deed.place]) : null]);
        const back = undo && iconButton(TEXT.undo, ICONS.undo, () => {
          back?.remove();
          undo();
        }, "row-tool");
        return el("div", "ask-step", [icon(GLYPHS[deed.kind]), words, back]);
      }
    }
  }
}
