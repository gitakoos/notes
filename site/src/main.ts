import "./style.css";
import { version } from "../../package.json";
import downloads from "./downloads.json";
import { fileUrl, sizeText, type Download } from "./downloads";
import { startShowcase, type Shot } from "./carousel";
import { renderChrome, urls } from "./chrome";
import { element, mount } from "./dom";

const WINDOW = { width: 1180, height: 760 };
const PHONE = { width: 360, height: 764 };

const shots: Shot[] = [
  { name: "note", ...WINDOW, title: "Write", text: "Tasks, tables, pictures, a highlighter and links between notes. Passwords, one-time codes and files stay with the note they belong to." },
  { name: "phone", ...PHONE, title: "On your phone", text: "The same notes on Android, on a layout made for a small screen." },
  { name: "search", ...WINDOW, title: "Search", text: "One field for every vault. You see the line that has the word." },
  { name: "widget", width: 1080, height: 500, title: "Widget", text: "Search, or open today's note, from the home screen. You choose the vault and folder it goes to." },
  { name: "vaults", ...PHONE, title: "Where you left off", text: "The notes you had last, then your vaults. One button starts a new note." },
];

const features: [name: string, detail: string][] = [
  ["Notes", "Headings, tasks, tables, lists, quotes, code and a highlighter, kept as plain Markdown in the note"],
  ["Links", "[[ links to another note. Each note shows what links to it, and a graph shows them all"],
  ["Pictures", "Paste one into a note, or show an attached one in the text"],
  ["Versions", "The earlier versions of a note, to look at, copy or restore"],
  ["Import and export", "From an Obsidian vault or a folder of .md files, and back to one, on a computer"],
  ["Folders", "Folders inside folders, moved by dragging"],
  ["Today's note", "One key or one tap opens the note with today's date, or starts it"],
  ["Search", "Titles first, then the texts, over all vaults or in one note"],
  ["Extra fields", "Hidden values and one-time codes, copied with a click and off the clipboard after a minute"],
  ["Files", "Pictures, PDF, text, sound and video open inside the app"],
  ["Offline", "Read and write without a connection. The window says so, and the notes wait on your device, encrypted"],
  ["Sync page", "What was saved to Proton and when, what still waits, and why"],
  ["App lock", "Windows Hello, the screen lock of your phone, or a password on Linux. Off until you turn it on"],
  ["Widget", "Search and today's note on the Android home screen"],
  ["Assistant", "Ask Proton's Lumo with your own key, or a model on your computer. Off until you set it up"],
  ["Languages", "English, German, Spanish, French, Hungarian, Dutch and Polish"],
  ["Privacy", "No ads, no tracking, no server of its own"],
];

const COPIED_MS = 2_000;

renderChrome("home");

const SYSTEMS: Record<Download["system"], [name: string, needs: string]> = {
  windows: ["Windows", "Windows 10 or 11, 64-bit. The installer is not signed, so Windows may warn about an unknown publisher"],
  linux: ["Linux", "Flatpak, for 64-bit Intel or AMD. Needs a keyring, such as GNOME Keyring or KWallet"],
  android: ["Android", "Android 8 or newer, 64-bit ARM"],
};

function copyButton(value: string, system: string): HTMLButtonElement {
  const label = `Copy the SHA-256 of the file for ${system}`;
  const copy = element("button", { className: "copy-checksum", type: "button", textContent: "Copy", ariaLabel: label });
  copy.addEventListener("click", async () => {
    copy.textContent = await navigator.clipboard.writeText(value).then(() => "Copied", () => "Not copied");
    copy.ariaLabel = copy.textContent;
    setTimeout(() => Object.assign(copy, { textContent: "Copy", ariaLabel: label }), COPIED_MS);
  });
  return copy;
}

function downloadRow({ system, name, size, sha256 }: Download): HTMLLIElement {
  const [title, needs] = SYSTEMS[system];
  return element("li", {}, [
    element("div", { className: "download-file" }, [
      element("h3", { textContent: title }),
      element("p", { textContent: needs }),
      element("p", { textContent: `${name} · ${sizeText(size)}` }),
      element("p", { className: "checksum" }, ["SHA-256 ", element("code", { textContent: sha256 }), copyButton(sha256, title)]),
    ]),
    element("a", { className: "download-button", href: fileUrl(urls.source, version, name), textContent: "Download", ariaLabel: `Download for ${title}` }),
  ]);
}

mount("download-text", document.createTextNode(`Version ${version}, free and open source. You need a Proton account. Everything it needs is in the file.`));
mount("download-list", ...(downloads as Download[]).map(downloadRow));

mount("feature-table", element("tbody", {}, features.map(([name, detail]) => element("tr", {}, [element("th", { scope: "row", textContent: name }), element("td", { textContent: detail })]))));

const showcase = document.getElementById("showcase");
const narrow = window.matchMedia("(max-width: 45rem)").matches;
// (a picture of a whole window cannot be read on a phone: there the phone pictures come first)
const ordered = narrow ? [...shots].sort((a, b) => a.width - b.width) : shots;
const stop = showcase && startShowcase(showcase, ordered);
import.meta.hot?.dispose(() => stop?.());
