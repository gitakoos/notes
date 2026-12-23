import type { LocalMark } from "../pass/model";
import { TEXT } from "../text";
import { el } from "./dom";

const WORDS = { dirty: TEXT.dirty, pending: TEXT.pending, failed: TEXT.notSaved } as const;

/** The small dot of something Proton does not have as it is here; red when it was refused. */
export function savingDot(local: LocalMark | undefined): HTMLElement | null {
  if (!local || local === "draft") return null;
  const dot = el("span", `dot${local === "failed" ? " is-failed" : ""}`);
  dot.title = WORDS[local];
  dot.setAttribute("role", "img");
  dot.setAttribute("aria-label", WORDS[local]);
  return dot;
}
