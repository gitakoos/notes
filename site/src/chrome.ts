import { element, mount } from "./dom";

export type Page = "home" | "features" | "privacy" | "pass-cli";

interface Link {
  label: string;
  href: string;
  page?: Page;
}

const base = import.meta.env.BASE_URL;
const repository = "https://github.com/gitakoos/notes";

export const urls = {
  home: base,
  features: `${base}features/`,
  download: `${base}#download`,
  privacy: `${base}privacy/`,
  passCli: `${base}pass-cli/`,
  source: repository,
  license: `${repository}/blob/HEAD/LICENSE`,
  author: "https://akoos.eu",
  support: "https://buymeacoffee.com/akoos",
  discord: "https://discord.com/invite/9dBfxpVENq",
  photos: "https://www.photosforproton.eu/",
};

const EMAIL = "contact@notesforproton.eu";
const NAME = "Notes";

const navLinks: Link[] = [
  { label: "Features", href: urls.features, page: "features" },
  { label: "Privacy", href: urls.privacy, page: "privacy" },
  { label: "pass-cli", href: urls.passCli, page: "pass-cli" },
  { label: "Source", href: urls.source },
  { label: "Download", href: urls.download },
];

const footerLinks: Link[] = [
  { label: "GitHub", href: urls.source },
  { label: "Discord", href: urls.discord },
  { label: EMAIL, href: `mailto:${EMAIL}` },
  { label: "Buy me a coffee", href: urls.support },
  { label: "Photos for Proton", href: urls.photos },
];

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

function header(page: Page): Node[] {
  const image = element("img", { src: `${base}favicon.svg`, alt: "", width: 28, height: 28, draggable: false });
  const nav = element("nav", {}, [list(navLinks, page)]);
  nav.setAttribute("aria-label", "Main");
  return [element("a", { href: urls.home, className: "brand" }, [image, NAME]), nav];
}

function footer(page: Page): Node[] {
  const about = element("p", {}, ["Made by ", anchor({ label: "Akoos", href: urls.author }, page), ". Not affiliated with Proton AG. ", anchor({ label: "GPL-3.0", href: urls.license }, page), "."]);
  return [about, list(footerLinks, page)];
}

export function renderChrome(page: Page): void {
  mount("site-header", ...header(page));
  mount("site-footer", ...footer(page));
}
