import "./style.css";
import { version } from "../../package.json";
import { renderChrome } from "./chrome";
import { element, mount, svgElement } from "./dom";
import { groups, limits, messages, missing, way, type Feature, type Group } from "./features";
import { themedPicture } from "./picture";

const CHECK = "m5 12.5 4.5 4.5L19 7.5";
/** Seen as open from this far under the header. */
const OPEN_BELOW = "-20% 0px -70% 0px";

const steps = (lines: readonly string[]): HTMLElement =>
  element(
    "ol",
    { className: "steps" },
    lines.map((line) => element("li", { textContent: line })),
  );

function mark(system: string, isThere: boolean): HTMLElement {
  const tick = svgElement("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, [svgElement("path", { d: CHECK })]);
  return element("td", { className: "has" }, [...(isThere ? [tick] : []), element("span", { className: "only-read", textContent: `${system}: ${isThere ? "yes" : "no"}` })]);
}

const head = (names: readonly string[], className = ""): HTMLElement =>
  element("thead", {}, [
    element(
      "tr",
      {},
      names.map((name, at) => element("th", { scope: "col", textContent: name, className: at > 1 ? className : "" })),
    ),
  ]);

const featureRow = ({ name, detail, on }: Feature): HTMLElement =>
  element("tr", {}, [element("th", { scope: "row", textContent: name }), element("td", { textContent: detail }), mark("Desktop", on !== "android"), mark("Android", on !== "desktop")]);

const featureTable = (features: readonly Feature[]): HTMLElement => element("table", { className: "group-table" }, [head(["Feature", "What it does", "Desktop", "Android"], "has"), element("tbody", {}, features.map(featureRow))]);

/** Three columns: on a narrow page the last two stand under the first, each with its name. */
function wordTable(names: readonly [string, string, string], rows: readonly (readonly [string, string, string])[]): HTMLElement {
  const row = ([first, ...others]: readonly [string, string, string]): HTMLElement => {
    const cells = others.map((text, at) => {
      const cell = element("td", { textContent: text });
      cell.dataset.label = names[at + 1]!;
      return cell;
    });
    return element("tr", {}, [element("th", { scope: "row", textContent: first }), ...cells]);
  };
  return element("table", { className: "services" }, [head(names), element("tbody", {}, rows.map(row))]);
}

function section(id: string, title: string, lead: string, children: Node[]): HTMLElement {
  const heading = element("h2", { id: `${id}-title`, textContent: title });
  const node = element("section", { id, className: "group" }, [heading, element("p", { className: "group-lead", textContent: lead }), ...children]);
  node.setAttribute("aria-labelledby", heading.id);
  return node;
}

function groupSection({ id, title, lead, pictures, steps: lines, features }: Group): HTMLElement {
  const shots = pictures.map((picture) => {
    const shot = themedPicture(picture, { loading: "lazy" });
    shot.style.setProperty("--ratio", String(picture.width / picture.height));
    shot.classList.add(picture.width < picture.height ? "is-phone-shot" : "is-wide-shot");
    return shot;
  });
  return section(id, title, lead, [element("div", { className: "group-shots" }, shots), ...(lines ? [steps(lines)] : []), featureTable(features)]);
}

const sections: { id: string; title: string; node: HTMLElement }[] = [
  { id: "way", title: "How it works", node: section("way", "How it works", "Notes is an app for the notes in your Proton Pass account. Everything stays in Proton Pass.", [steps(way)]) },
  ...groups.map((group) => ({ id: group.id, title: group.title, node: groupSection(group) })),
  { id: "limits", title: "Limits", node: section("limits", "Limits", "Most of these are set by Proton.", [wordTable(["What", "Limit", "Details"], limits)]) },
  { id: "messages", title: "Error messages", node: section("messages", "Error messages", "What they mean and what happens to your notes.", [wordTable(["Message", "Reason", "What happens"], messages)]) },
  {
    id: "missing",
    title: "Not supported",
    node: section("missing", "Not supported", `As of version ${version}.`, [
      element(
        "ul",
        { className: "missing" },
        missing.map((line) => element("li", { textContent: line })),
      ),
    ]),
  },
];

const links = new Map(sections.map(({ id, title }) => [id, element("a", { href: `#${id}`, textContent: title })]));

function follow(): void {
  const watch = new IntersectionObserver(
    (entries) => {
      const open = entries.find(({ isIntersecting }) => isIntersecting)?.target.id;
      if (open) for (const [id, link] of links) id === open ? link.setAttribute("aria-current", "true") : link.removeAttribute("aria-current");
    },
    { rootMargin: OPEN_BELOW },
  );
  for (const { node } of sections) watch.observe(node);
}

renderChrome("features");
mount("groups-list", ...[...links.values()].map((link) => element("li", {}, [link])));
mount("groups", ...sections.map(({ node }) => node));
// (the page is made here, so the browser could not find the place in the address yet)
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
follow();
