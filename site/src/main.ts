import "./style.css";
import { version } from "../../package.json";
import { startShowcase, type Shot } from "./carousel";
import { renderChrome, urls } from "./chrome";
import { element, mount } from "./dom";

const WINDOW = { width: 1180, height: 760 };
const PHONE = { width: 360, height: 660 };

const shots: Shot[] = [
  { name: "note", ...WINDOW, title: "Write", text: "Lists, quotes, code and a highlighter. Passwords, one-time codes and files stay with the note they belong to." },
  { name: "phone", ...PHONE, title: "On your phone", text: "The same notes on Android, on a layout made for a small screen." },
  { name: "search", ...WINDOW, title: "Search", text: "One field for every vault. You see the line that has the word." },
  { name: "widget", width: 1080, height: 500, title: "Widget", text: "Search, or open today's note, from the home screen. You choose the vault and folder it goes to." },
  { name: "vaults", ...PHONE, title: "Your vaults", text: "Pick one and write. New vaults and folders are made right there." },
];

const features: [name: string, detail: string][] = [
  ["Notes", "Highlight, bold, italic, lists, quotes and code, kept as plain characters in the note"],
  ["Folders", "Folders inside folders, moved by dragging"],
  ["Today's note", "One key or one tap opens the note with today's date, or starts it"],
  ["Search", "Titles first, then the texts, over all vaults or in one note"],
  ["Extra fields", "Hidden values and one-time codes, copied with a click and off the clipboard after a minute"],
  ["Files", "Pictures, PDF, text, sound and video open inside the app"],
  ["Offline", "Read and write without a connection. The window says so, and the notes wait on your device, encrypted"],
  ["Widget", "Search and today's note on the Android home screen"],
  ["Assistant", "Ask Proton's Lumo with your own key, or a model on your computer. Off until you set it up"],
  ["Languages", "English and Hungarian"],
  ["Privacy", "No ads, no tracking, no server of its own"],
];

renderChrome("home");

mount(
  "download-card",
  element("div", { className: "download-text" }, [
    element("strong", { textContent: "Notes for Windows, Linux and Android" }),
    element("span", { textContent: `Version ${version} · Windows 10 or 11, Linux with Flatpak, Android 8 or newer · free, open source` }),
    element("span", { textContent: "You need a Proton account. On Windows also Proton's pass-cli; on Linux and Android it is in the app." }),
  ]),
  element("a", { className: "download-button", href: urls.releases, textContent: "Download", rel: "noopener" }),
);

mount("feature-table", element("tbody", {}, features.map(([name, detail]) => element("tr", {}, [element("th", { scope: "row", textContent: name }), element("td", { textContent: detail })]))));

const showcase = document.getElementById("showcase");
const narrow = window.matchMedia("(max-width: 45rem)").matches;
// (a picture of a whole window cannot be read on a phone: there the phone pictures come first)
const ordered = narrow ? [...shots].sort((a, b) => a.width - b.width) : shots;
const stop = showcase && startShowcase(showcase, ordered);
import.meta.hot?.dispose(() => stop?.());
