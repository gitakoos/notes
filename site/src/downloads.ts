export interface Download {
  system: "windows" | "linux" | "android";
  name: string;
  size: number;
  sha256: string;
}

/** Megabytes with one decimal, as the systems show them. */
export const sizeText = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The address that gives the file itself, not a page. */
export const fileUrl = (repository: string, version: string, name: string): string => `${repository}/releases/download/v${version}/${name}`;
