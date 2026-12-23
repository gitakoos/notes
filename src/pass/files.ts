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
