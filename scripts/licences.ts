/**
 * Writes src/licences.json: everything that is part of the app on some system, with its licence and the text of it.
 * Run it after a change of the dependencies: `npm run licences`. It needs every crate on the disk: `cargo fetch` in src-tauri.
 * After a new version of pass-cli: `npm run licences -- <folder of its source>`, fetched too. Without it the parts of pass-cli stay as they are.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Licences, Part } from "../src/licences.ts";

interface CargoPackage {
  id: string;
  name: string;
  version: string;
  license: string | null;
  manifest_path: string;
  authors: string[];
  targets: { kind: string[] }[];
}

interface Metadata {
  packages: CargoPackage[];
  resolve: { root: string | null; nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
}

const SYSTEMS = ["x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu", "aarch64-linux-android"];
const TEXT_FILE = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;
/** Of the licences to choose from the first of these is taken, and only its text kept. */
const PREFERRED = ["MIT", "ISC", "BSD-3-Clause", "BSD-2-Clause", "Zlib", "Apache-2.0"];
/** What the package managers do not know of. */
const PACKED: { name: string; version: string; licence: string; text: string }[] = [
  { name: "pass-cli", version: "", licence: "GPL-3.0", text: "LICENSE" },
  { name: "Proton Pass vault icons (WebClients)", version: "", licence: "GPL-3.0", text: "LICENSE" },
  { name: "Lucide", version: "", licence: "ISC", text: "scripts/lucide-licence.txt" },
];
const APACHE = ["OpenSSL", "AndroidX", "Material Components for Android", "Kotlin"];

const texts: string[] = [];
const known = new Map<string, number>();
const parts = new Map<string, Part>();
/** Packages that come without the text of their licence, and who wrote them. */
const bare = new Map<string, string>();

function keep(text: string): number {
  const clean = text.replaceAll("\r\n", "\n").trim();
  const key = clean.replace(/\s+/g, " ");
  const at = known.get(key) ?? texts.push(clean) - 1;
  known.set(key, at);
  return at;
}

const chosenOf = (licence: string): string | undefined => {
  const choices = licence.split(/\s+OR\s+|\//).map((one) => one.replace(/[()]/g, "").trim());
  return choices.length > 1 ? PREFERRED.find((one) => choices.includes(one)) : undefined;
};

/** The files in a package that came with a licence of their own, as the fonts and tables of pdf.js. */
const foldersOf = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).filter((one) => one.isDirectory() && one.name !== "node_modules").map(({ name }) => join(folder, name));

/** The files with the licence of a package; of several licences to choose from only the chosen one. */
function textsOf(folder: string, licence: string): string[] {
  const files = readdirSync(folder, { withFileTypes: true }).filter((file) => file.isFile() && TEXT_FILE.test(file.name)).map((file) => file.name);
  const chosen = chosenOf(licence)?.split("-")[0]!;
  const own = chosen ? files.filter((name) => name.toUpperCase().includes(chosen.toUpperCase())) : [];
  return (own.length ? own : files).map((name) => readFileSync(join(folder, name), "utf8"));
}

function add(name: string, version: string, licence: string, found: string[], authors: string, within?: string): void {
  if (within && parts.has(`${name} ${version}`)) return;
  if (!found.length) bare.set(`${name} ${version}`, authors);
  parts.set(`${name} ${version}`, { name, version, licence, texts: [...new Set(found.map(keep))], ...(within && { within }) });
}

/** A package without the text gets the one of another package under the same licence, with its own authors. */
function lendText(key: string, authors: string): void {
  const part = parts.get(key)!;
  const wanted = chosenOf(part.licence) ?? part.licence;
  const lender = [...parts.values()].find(({ licence, texts: [first] }) => first !== undefined && licence === wanted);
  if (!lender) throw new Error(`no text of ${part.licence} for ${key}`);
  const text = texts[lender.texts[0]!]!;
  part.texts = [keep(/^(Apache|MPL)/.test(wanted) ? text : `Copyright (c) ${authors || part.name}\n\n${text.replace(/^\s*Copyright.*$/gim, "").trim()}`)];
}

/** Only what is linked into the program: not what builds it, and no macros. */
function addCrates(system: string, project = "src-tauri", within?: string): void {
  const out = execFileSync("cargo", ["metadata", "--offline", "--locked", "--format-version", "1", "--filter-platform", system], { cwd: project, encoding: "utf8", maxBuffer: 1 << 28 });
  const { packages, resolve } = JSON.parse(out) as Metadata;
  const byId = new Map(packages.map((one) => [one.id, one]));
  const root = resolve.root ?? packages.find(({ name }) => name === within)!.id;
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const walk = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const one = byId.get(id)!;
    if (one.targets.some(({ kind }) => kind.includes("proc-macro"))) return;
    // (Proton's own crates name no licence: they stand under the one of pass-cli)
    if (id !== root && (one.license || !within)) add(one.name, one.version, one.license ?? "?", textsOf(dirname(one.manifest_path), one.license ?? ""), one.authors.join(", "), within);
    for (const { pkg, dep_kinds } of nodes.get(id)!.deps) if (dep_kinds.some(({ kind }) => kind === null)) walk(pkg);
  };
  walk(root);
}

/** The parts of `pass-cli` on every system the app has it for. */
function addPassCli(source: string | undefined): void {
  if (source) return SYSTEMS.forEach((system) => addCrates(system, source, "pass-cli"));
  const old = JSON.parse(readFileSync("src/licences.json", "utf8")) as Licences;
  for (const { name, version, licence, texts: places, within } of old.parts) if (within) add(name, version, licence, places.map((at) => old.texts[at]!), "", within);
}

function addNpm(): void {
  const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8")) as { packages: Record<string, { version: string; license?: string; dev?: boolean; optional?: boolean }> };
  for (const [folder, { version, license = "?", dev, optional }] of Object.entries(packages)) {
    if (folder && !dev && !optional) add(folder.split("node_modules/").at(-1)!, version, license, [textsOf(folder, license), ...foldersOf(folder).map((inner) => textsOf(inner, ""))].flat(), "");
  }
}

for (const { name, version, licence, text } of PACKED) add(name, version, licence, [readFileSync(text, "utf8")], "");
SYSTEMS.forEach((system) => addCrates(system));
addNpm();
addPassCli(process.argv[2]);
for (const [key, authors] of bare) lendText(key, authors);
const apache = texts.findIndex((text) => /^\s*Apache License\s+Version 2\.0/.test(text));
for (const name of APACHE) parts.set(name, { name, version: "", licence: "Apache-2.0", texts: [apache] });

const sorted = [...parts.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.version.localeCompare(b.version, "en"));
writeFileSync("src/licences.json", `${JSON.stringify({ own: keep(readFileSync("LICENSE", "utf8")), parts: sorted, texts }, null, 1)}\n`);
console.log(`${sorted.length} parts, ${texts.length} texts`);
