import { shownAs } from "./files";

/** A web address as it is typed. A bracket or a `|` is not a part of it, they belong to the marks around it. */
const TYPED = /(?:https?:\/\/|www\.)[^\s<>"`|\\[\]]+/iy;
const HAS_HOST = /^(?:https?:\/\/[^/?#]*[\p{L}\p{N}]|www\.[^./?#]+\.\p{L})/iu;
/** What ends a sentence, not an address. */
const SENTENCE_END = /[.,;:!?'*’”»…]$/;
const SITE = /^(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?::\d+)?(?:[/?#]|$)/u;
const OTHER_FILES = /\.(?:zip|7z|rar|iso|exe|msi|dmg|apk|epub|rtf|docx?|xlsx?|pptx?|od[tsp])$/i;

const count = (text: string, sign: string): number => text.split(sign).length - 1;

/** The address that is typed at a place of a text, up to `to` at most, without the sentence around it; empty when there is none. */
export function typedAddress(src: string, at: number, to: number): string {
  if (/[\p{L}\p{N}]/u.test(src[at - 1] ?? "")) return "";
  TYPED.lastIndex = at;
  let address = TYPED.exec(src)?.[0].slice(0, to - at) ?? "";
  while (SENTENCE_END.test(address) || (address.endsWith(")") && count(address, ")") > count(address, "("))) address = address.slice(0, -1);
  return HAS_HOST.test(address) ? address : "";
}

/** The address of the web page a link means, for the browser; null when it means something else, like a file. */
export function webAddress(target: string): string | null {
  const isFile = !target.includes("/") && (shownAs(target) !== null || OTHER_FILES.test(target));
  const address = /^https?:\/\//i.test(target) ? target : SITE.test(target) && (!isFile || /^www\./i.test(target)) ? `https://${target}` : null;
  return address && URL.canParse(address) ? address : null;
}
