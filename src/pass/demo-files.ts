/** The files of the sample notes, made here so that nothing has to be shipped for them. */

const bytes = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

const room = (x: number, y: number, w: number, h: number, name: string, size: string): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#3a3a3a" stroke-width="6"/><text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" font-size="22" fill="#3a3a3a">${name}</text><text x="${x + w / 2}" y="${y + h / 2 + 26}" text-anchor="middle" font-size="16" fill="#8a8a8a">${size}</text>`;

const FLOOR_PLAN = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600" font-family="Segoe UI, sans-serif"><rect width="960" height="600" fill="#f4f1ea"/>${room(60, 60, 420, 300, "Living room", "24 m²")}${room(480, 60, 420, 200, "Bedroom", "15 m²")}${room(60, 360, 260, 180, "Kitchen", "9 m²")}${room(320, 360, 160, 180, "Hall", "5 m²")}${room(480, 260, 220, 280, "Study", "11 m²")}${room(700, 260, 200, 280, "Bathroom", "7 m²")}</svg>`;

/** A one-page PDF with a few lines of text. */
function pdf(lines: readonly string[]): string {
  const drawn = lines.map((line, index) => `BT /F1 ${index ? 12 : 22} Tf 72 ${760 - index * 26} Td (${line.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const starts = objects.map((object, index) => {
    const at = out.length;
    out += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const table = starts.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${out.length}\n%%EOF`;
}

const CONTENT: Record<string, string> = {
  plan: FLOOR_PLAN,
  plan3: FLOOR_PLAN,
  lease: pdf(["Lease agreement", "Flat: 14 Willow Lane, 2nd floor", "Term: 1 March 2026 to 28 February 2028", "Rent: 940 a month, due on the 5th", "Deposit: two months, returned within 30 days", "Notice: 60 days, in writing"]),
  router: "# Home router, exported 2026-12-02\nhostname willow\nlan 192.168.10.0/24\ndhcp 192.168.10.100 - 192.168.10.199\nguest-network on\nupnp off\nwps off\n",
};

const attached = new Map<string, Uint8Array<ArrayBuffer>>();

/** Keeps what was attached while trying the page, until it is loaded again. */
export const keepDemoFile = (id: string, content: Uint8Array<ArrayBuffer>): void => void attached.set(id, content);

/** What is in a sample file; one attached while trying the page is a line of text. */
export const demoFile = (id: string): Uint8Array<ArrayBuffer> => attached.get(id) ?? bytes(CONTENT[id] ?? "Sample file\n");
