import { element } from "./dom";

/** A picture of the app; `<name>-dark.webp` and `<name>-light.webp` lie in `public/shots`. */
export interface Picture {
  name: string;
  width: number;
  height: number;
  alt: string;
}

const folder = `${import.meta.env.BASE_URL}shots/`;

/** The picture in the colours of the system. */
export function themedPicture({ name, width, height, alt }: Picture, image: Partial<HTMLImageElement> = {}): HTMLPictureElement {
  const light = element("source", { srcset: `${folder}${name}-light.webp`, media: "(prefers-color-scheme: light)" });
  // (what decides when it loads has to stand before the address)
  const dark = element("img", { alt, width, height, decoding: "async", draggable: false, ...image, src: `${folder}${name}-dark.webp` });
  return element("picture", {}, [light, dark]);
}
