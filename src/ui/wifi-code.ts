import { fieldsOf } from "../pass/waiting";
import type { Note } from "../pass/model";
import { wifiCode } from "../pass/wifi";
import { TEXT } from "../text";
import { openDialog } from "./dialog";
import { button, el } from "./dom";
import { awayWords } from "./fields";
import { qrPicture } from "./qr";

/** Shows the code phones join the network with. */
export function openWifiCode(note: Note): void {
  const fields = fieldsOf(note);
  const text = wifiCode(fields);
  const isAway = fields.some(({ place, value, isEmpty }) => place === "password" && !value && !isEmpty);
  const problem = isAway ? awayWords() : TEXT.qrNoName;
  const name = fields.find(({ place }) => place === "ssid")?.value || note.title || TEXT.untitled;
  const close = button("pill", TEXT.close, () => dialog.close());
  const dialog = openDialog("dialog-qr", [
    el("h2", "dialog-title", [name]),
    ...(text && !isAway ? [qrPicture(text, TEXT.qrCode) as unknown as HTMLElement, el("p", "hint", [TEXT.qrHint])] : [el("p", "hint", [problem])]),
    el("div", "dialog-actions", [close]),
  ]);
}
