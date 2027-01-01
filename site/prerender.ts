import { createServer, type Plugin } from "vite";

/** What the scripts of the pages use of a browser, enough to write their elements down as HTML. */
const ATTRIBUTES: Record<string, string> = { className: "class", ariaLabel: "aria-label" };
const EMPTY = new Set(["img", "source"]);
const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

class PageNode {
  [name: string]: unknown;
  readonly #tag: string;
  readonly #attributes = new Map<string, string>();
  readonly #styles = new Map<string, string>();
  #children: (PageNode | string)[] = [];
  readonly dataset: Record<string, string> = {};
  readonly style = { setProperty: (name: string, value: string): void => void this.#styles.set(name, value) };
  readonly classList = { add: (...names: string[]): void => void (this.className = [this.className, ...names].filter(Boolean).join(" ")) };

  constructor(tag: string) {
    this.#tag = tag;
  }

  append(...children: (PageNode | string)[]): void {
    this.#children.push(...children);
  }

  setAttribute(name: string, value: string): void {
    this.#attributes.set(name, value);
  }

  addEventListener(): void {}

  get html(): string {
    const { dataset, style: _style, classList: _classList, innerHTML, textContent, ...own } = this;
    const given = Object.entries(own).map(([name, value]): [string, unknown] => [ATTRIBUTES[name] ?? name, name === "draggable" ? String(value) : value]);
    const data = Object.entries(dataset).map(([name, value]): [string, unknown] => [`data-${name}`, value]);
    const styles = [...this.#styles].map(([name, value]) => `${name}:${value}`).join(";");
    const words = [...given, ...this.#attributes, ...data, ["style", styles] as const].filter(([, value]) => value !== "" || this.#tag === "img").filter(([name, value]) => value !== false && (name !== "style" || value));
    const open = `<${[this.#tag, ...words.map(([name, value]) => `${name}="${escaped(String(value))}"`)].join(" ")}>`;
    if (EMPTY.has(this.#tag)) return open;
    return `${open}${innerHTML ?? escaped(String(textContent ?? ""))}${this.#children.map((child) => (typeof child === "string" ? escaped(child) : child.html)).join("")}</${this.#tag}>`;
  }
}

/** Runs the script of a page and gives what it puts where, by the id of the place. */
async function drawn(load: (path: string) => Promise<unknown>, script: string): Promise<Map<string, string>> {
  const places = new Map<string, string>();
  const browser = {
    document: {
      createElement: (tag: string) => new PageNode(tag),
      createElementNS: (_: string, tag: string) => new PageNode(tag),
      createTextNode: (text: string) => text,
      getElementById: (id: string) => ({ replaceChildren: (...nodes: (PageNode | string)[]) => places.set(id, nodes.map((node) => (typeof node === "string" ? escaped(node) : node.html)).join("")) }),
    },
    location: { hash: "" },
    IntersectionObserver: class {
      observe(): void {}
    },
  };
  Object.assign(globalThis, browser);
  await load(script);
  for (const name of Object.keys(browser)) Reflect.deleteProperty(globalThis, name);
  return places;
}

async function placesOf(script: string): Promise<Map<string, string>> {
  const server = await createServer({ root: import.meta.dirname, configFile: false, appType: "custom", logLevel: "error", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  return drawn((path) => server.ssrLoadModule(path), script).finally(() => server.close());
}

/** Puts what the scripts draw into the built pages, for search engines and browsers without scripts. */
export function prerender(): Plugin {
  // (the pages come at the same time, and the scripts share one `document`)
  let last: Promise<Map<string, string>> = Promise.resolve(new Map());
  return {
    name: "prerender",
    apply: "build",
    transformIndexHtml: {
      order: "pre",
      async handler(html, { filename }) {
        const script = /<script type="module" src="([^"]+)"/.exec(html)?.[1];
        if (!script) throw new Error(`no script in ${filename}`);
        const places = await (last = last.then(() => placesOf(script)));
        return [...places].reduce((page, [id, content]) => {
          const place = new RegExp(`(<(\\w+)[^>]* id="${id}"[^>]*>)(</\\2>)`);
          if (!place.test(page)) throw new Error(`${filename} has no empty place "${id}"`);
          return page.replace(place, (_, open: string, _tag: string, close: string) => open + content + close);
        }, html);
      },
    },
  };
}
