import "./style.css";
import { version } from "../../package.json";
import downloads from "./downloads.json";
import { fileUrl, sizeText, type Download } from "./downloads";
import { renderChrome, urls } from "./chrome";
import { element, icon, mount } from "./dom";
import { themedPicture, type Picture } from "./picture";

const PHONE = { width: 720, height: 1528 };
const CROP = { width: 1456, height: 864 };

interface Part {
  title: string;
  text: string;
  has: [icon: Parameters<typeof icon>[0], words: string][];
  pictures: Picture[];
}

const parts: Part[] = [
  {
    title: "Codes and files in the note",
    text: "Keep the password, the two-factor code and the contract next to the text they belong to.",
    has: [
      ["secret", "Hidden fields"],
      ["totp", "Two-factor codes"],
      ["file", "Files up to 100 MB"],
      ["wifi", "Wi-Fi networks with a QR code"],
    ],
    pictures: [{ name: "home-fields", ...CROP, alt: "A note with a hidden password, a two-factor code and a file" }],
  },
  {
    title: "On your phone too",
    text: "The same notes and vaults, with widgets for a note, a vault and search on your home screen.",
    has: [
      ["task", "To-dos you can tick on the home screen"],
      ["lock", "Screen lock"],
      ["refresh", "Works offline"],
    ],
    pictures: [
      { name: "phone-vaults", ...PHONE, alt: "The home page on Android" },
      { name: "widget", width: 720, height: 1153, alt: "Widgets on the Android home screen" },
    ],
  },
  {
    title: "Bring your Obsidian vault",
    text: "Folders, links, images and dates come with it. You see what is over a limit before it starts.",
    has: [
      ["link", "[[Links]] and backlinks"],
      ["graph", "Graph"],
      ["exportNotes", "Export to Markdown"],
    ],
    pictures: [{ name: "home-graph", ...CROP, alt: "The graph of a vault" }],
  },
];

const SYSTEMS: Record<Download["system"], [name: string, needs: string]> = {
  windows: ["Windows", "Windows 10 or 11, 64-bit. The installer is not signed, so Windows may show a warning."],
  linux: ["Linux", "Flatpak for 64-bit Intel and AMD. Requires a keyring such as GNOME Keyring or KWallet."],
  android: ["Android", "Android 8 or newer, 64-bit ARM."],
};

const COPIED_MS = 2_000;

const files = downloads as Download[];

function partSection({ title, text, has, pictures }: Part): HTMLElement {
  const list = element("ul", {}, has.map(([name, words]) => element("li", {}, [icon(name), words])));
  const isPhones = pictures.length > 1;
  return element("section", { className: "part" }, [
    element("div", {}, [element("h2", { textContent: title }), element("p", { textContent: text }), list]),
    element("div", { className: isPhones ? "frame phones" : "frame" }, pictures.map((picture) => themedPicture(picture, { loading: "lazy" }))),
  ]);
}

function copyButton(value: string, system: string): HTMLButtonElement {
  const label = "Copy SHA-256";
  const name = `Copy the SHA-256 of the file for ${system}`;
  const copy = element("button", { type: "button", textContent: label, ariaLabel: name });
  copy.addEventListener("click", async () => {
    copy.textContent = await navigator.clipboard.writeText(value).then(() => "Copied", () => "Not copied");
    copy.ariaLabel = copy.textContent;
    setTimeout(() => Object.assign(copy, { textContent: label, ariaLabel: name }), COPIED_MS);
  });
  return copy;
}

const address = ({ name }: Download): string => fileUrl(urls.source, version, name);

function heroButton(file: Download, at: number): HTMLAnchorElement {
  const [name] = SYSTEMS[file.system];
  return at === 0
    ? element("a", { className: "button", href: address(file) }, [icon("download"), `Download for ${name}`])
    : element("a", { className: "button is-quiet", href: address(file), textContent: name, ariaLabel: `Download for ${name}` });
}

function downloadColumn(file: Download): HTMLLIElement {
  const [name, needs] = SYSTEMS[file.system];
  return element("li", {}, [
    element("h3", { textContent: name }),
    element("p", { textContent: needs }),
    element("a", { className: "button", href: address(file), ariaLabel: `Download for ${name}` }, [icon("download"), "Download"]),
    element("div", { className: "file" }, [element("span", { textContent: sizeText(file.size) }), copyButton(file.sha256, name)]),
  ]);
}

renderChrome("home");
mount("hero-downloads", ...files.map(heroButton));
mount("parts", ...parts.map(partSection));
mount("download-text", document.createTextNode(`Version ${version}, free and open source. Requires a Proton plan that includes pass-cli, Proton's command line tool.`));
mount("download-list", ...files.map(downloadColumn));
