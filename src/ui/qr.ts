import qrcode from "qrcode-generator";

/** The empty edge a camera needs around the code, in its squares. */
const EDGE = 4;

/** The squares of a QR code, row by row. */
export function qrSquares(text: string): boolean[][] {
  const code = qrcode(0, "M");
  // (the package takes a letter for a byte)
  code.addData(String.fromCharCode(...new TextEncoder().encode(text)), "Byte");
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => code.isDark(row, column)));
}

const SVG = "http://www.w3.org/2000/svg";

/** A QR code as a picture, always dark on white: many cameras do not read the opposite. */
export function qrPicture(text: string, label: string): SVGSVGElement {
  const squares = qrSquares(text);
  const size = squares.length + 2 * EDGE;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "qr");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", squares.flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? [`M${x + EDGE} ${y + EDGE}h1v1h-1z`] : []))).join(""));
  svg.append(path);
  return svg;
}
