/** How the window shows a file; the ones without a kind are only saved. */
export type FileKind = "image" | "text" | "pdf" | "audio" | "video";

export interface Shown {
  kind: FileKind;
  /** The type the file is shown as. It comes from here and never from the file, so nothing in it can run as a page. */
  mime: string;
}

const MIMES: Record<Exclude<FileKind, "text">, Record<string, string>> = {
  image: { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon", svg: "image/svg+xml" },
  pdf: { pdf: "application/pdf" },
  audio: { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", opus: "audio/ogg" },
  video: { mp4: "video/mp4", webm: "video/webm", mov: "video/mp4", m4v: "video/mp4", "3gp": "video/3gpp" },
};
const TEXTS = new Set("txt md csv tsv log json xml yml yaml toml ini conf cfg env html css js ts py rs go java c h cpp sh bat ps1 sql srt vtt ics vcf kt pem crt pub asc".split(" "));

const splitName = (name: string): { stem: string; extension: string } => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" };
};

/** How a file can be shown, by the end of its name; null when it cannot. */
export function shownAs(name: string): Shown | null {
  const extension = splitName(name).extension.slice(1).toLowerCase();
  if (TEXTS.has(extension)) return { kind: "text", mime: "text/plain" };
  for (const kind of ["image", "pdf", "audio", "video"] as const) {
    const mime = MIMES[kind][extension];
    if (mime) return { kind, mime };
  }
  return null;
}

/** The ends of a PDF, where it says whether it is encrypted. */
const PDF_END_BYTES = 65_536;

/** Whether a PDF is protected, with or without a password to open it. */
export function isProtected(pdf: Uint8Array): boolean {
  const latin = new TextDecoder("latin1");
  return [pdf.subarray(0, PDF_END_BYTES), pdf.subarray(-PDF_END_BYTES)].some((end) => latin.decode(end).includes("/Encrypt"));
}

/** How long the part of a file name is that a new name replaces. */
export const stemLength = (name: string): number => splitName(name).stem.length;

/** A new name for a file; it keeps the old ending, without which nothing could open it. */
export function renamedFile(typed: string, original: string): string {
  const name = typed.trim();
  const { extension } = splitName(original);
  return name && !name.toLowerCase().endsWith(extension.toLowerCase()) ? name + extension : name;
}

/** The text in a file: Unicode when it is that, otherwise the older Central European Windows code page. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1250").decode(bytes);
  }
}

export const isPicture = (name: string): boolean => shownAs(name)?.kind === "image";

/** The last part of a path in a link. */
export const lastPart = (path: string): string => path.split(/[\\/]/).at(-1)!;

/** The file of a note that a mark in its text means, with or without the folders another app wrote before its name. */
export function fileIn<T extends { name: string }>(files: readonly T[], target: string): T | undefined {
  const same = (name: string) => (file: T): boolean => file.name.normalize("NFC").toLowerCase() === name.normalize("NFC").toLowerCase();
  return files.find(same(target)) ?? files.find(same(lastPart(target)));
}

/** A name no other file has: "plan.png", then "plan 2.png". It has nothing in it that a mark in a text cannot have. */
export function freeName(wanted: string, taken: readonly string[]): string {
  const { stem, extension } = splitName(wanted.replace(/[[\]|#^\\/]+/g, " ").replace(/\s+/g, " ").trim() || "file");
  const used = new Set(taken.map((name) => name.toLowerCase()));
  let name = stem + extension;
  for (let count = 2; used.has(name.toLowerCase()); count++) name = `${stem} ${count}${extension}`;
  return name;
}

const PASTED: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp", "image/avif": "avif", "image/svg+xml": "svg" };

/** The name of a picture from the clipboard, from the time it was pasted; null when it is no picture the app can show. */
export function pastedName(mime: string, now: Date): string | null {
  const two = (value: number): string => String(value).padStart(2, "0");
  const extension = PASTED[mime];
  return extension ? `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}.${extension}` : null;
}

const PLAY_TRIES = 4;

/** WebKitGTK now and then misreads an MP4 from memory and plays the same one at the next try. */
export function playAgain(media: EventTarget & { load(): void }, failed: () => void): void {
  let left = PLAY_TRIES - 1;
  media.addEventListener("error", () => (left-- > 0 ? media.load() : failed()));
}
