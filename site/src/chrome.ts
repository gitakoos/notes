import { element, mount, svgElement } from "./dom";

export type Page = "home" | "privacy";

interface Link {
  label: string;
  href: string;
  page?: Page;
}

const base = import.meta.env.BASE_URL;
const repository = "https://github.com/gitakoos/notes";

export const urls = {
  home: base,
  features: `${base}#features`,
  download: `${base}#download`,
  privacy: `${base}privacy/`,
  releases: `${repository}/releases/latest`,
  source: repository,
  license: `${repository}/blob/HEAD/LICENSE`,
  author: "https://akoos.eu",
  support: "https://buymeacoffee.com/akoos",
};

const NAME = "Notes";
const TAGLINE = "For your Proton Pass notes.";

const navLinks: Link[] = [
  { label: "Features", href: urls.features },
  { label: "Privacy", href: urls.privacy, page: "privacy" },
  { label: "Source", href: urls.source },
];

const footerColumns: { title: string; links: Link[] }[] = [
  {
    title: "Site",
    links: [
      { label: "Download", href: urls.download },
      { label: "Features", href: urls.features },
      { label: "Privacy", href: urls.privacy, page: "privacy" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Source", href: urls.source },
      { label: "GPL-3.0 License", href: urls.license },
      { label: "akoos.eu", href: urls.author },
      { label: "Support", href: urls.support },
    ],
  },
];

const COFFEE = ["M18 8h1a4 4 0 0 1 0 8h-1", "M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z", "M6 1v3", "M10 1v3", "M14 1v3"];

function anchor({ label, href, page }: Link, current: Page, className = ""): HTMLAnchorElement {
  const node = element("a", { href, textContent: label, className });
  if (href.startsWith("http")) node.rel = "noopener";
  if (page === current) node.setAttribute("aria-current", "page");
  return node;
}

const list = (links: readonly Link[], current: Page): HTMLElement =>
  element(
    "ul",
    {},
    links.map((link) => element("li", {}, [anchor(link, current)])),
  );

function supportButton(): HTMLAnchorElement {
  const icon = svgElement(
    "svg",
    { viewBox: "0 0 24 24", "aria-hidden": "true" },
    COFFEE.map((d) => svgElement("path", { d })),
  );
  return element("a", { href: urls.support, className: "support", rel: "noopener" }, [icon, element("span", { textContent: "Support" })]);
}

function header(page: Page): Node[] {
  const icon = element("img", { src: `${base}favicon.svg`, alt: "", width: 28, height: 28 });
  const home = element("a", { href: urls.home, className: "brand" }, [icon, NAME]);
  const nav = element("nav", {}, [list(navLinks, page)]);
  nav.setAttribute("aria-label", "Main");
  return [page === "home" ? element("h1", { className: "brand-wrap" }, [home]) : home, element("p", { className: "tagline", textContent: TAGLINE }), nav, supportButton()];
}

function footer(page: Page): Node[] {
  const columns = footerColumns.map(({ title, links }) => element("div", { className: "footer-col" }, [element("h2", { textContent: title }), list(links, page)]));
  const sitemap = element("nav", { className: "footer-nav" }, columns);
  sitemap.setAttribute("aria-label", "Site map");
  return [
    element("div", { className: "footer-inner" }, [
      element("div", { className: "footer-brand" }, [
        element("a", { href: urls.home, textContent: NAME, className: "wordmark" }),
        element("p", { textContent: TAGLINE }),
        element("p", { textContent: "Not made by Proton." }),
      ]),
      sitemap,
    ]),
    element("div", { className: "footer-bottom" }, [element("span", { textContent: "© 2026 Akoos" }), anchor({ label: "GPL-3.0 License", href: urls.license }, page)]),
  ];
}

export function renderChrome(page: Page): void {
  mount("site-header", ...header(page));
  mount("site-footer", ...footer(page));
}
