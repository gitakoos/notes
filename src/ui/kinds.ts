import { ICONS } from "../icons";
import { emptied, newFixedFields, type ExtraField, type FieldKind, type ItemKind, type Note } from "../pass/model";
import { settings } from "../settings";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import type { ContextMenu, MenuItem } from "./popover";

const KIND_ICONS: Record<ItemKind, string> = { custom: ICONS.customItem, "ssh-key": ICONS.sshKey, wifi: ICONS.wifi };

export const noteIcon = ({ kind }: Pick<Note, "kind">): string => (kind ? KIND_ICONS[kind] : ICONS.note);

/** What a new item starts with. */
export interface Template {
  kind: ItemKind;
  label: string;
  icon: string;
  fields: ExtraField[];
}

const template = (kind: ItemKind, label: string, icon: string, fields: readonly [string, FieldKind][] = []): Template => ({
  kind,
  label,
  icon,
  fields: [...newFixedFields(kind), ...fields.map(([name, of]) => emptied({ name, kind: of, value: "" }))],
});

/** The fields are the ones Proton Pass gives to the same items. */
const TEMPLATES: readonly Template[] = [
  template("custom", TEXT.apiCredential, ICONS.code, [[TEXT.apiKey, "hidden"], [TEXT.apiSecret, "hidden"], [TEXT.expiryDate, "timestamp"], [TEXT.permissions, "text"]]),
  template("custom", TEXT.database, ICONS.database, [[TEXT.host, "text"], [TEXT.port, "text"], [TEXT.username, "text"], [TEXT.password, "hidden"], [TEXT.databaseType, "text"]]),
  template("custom", TEXT.server, ICONS.server, [[TEXT.ipAddress, "text"], [TEXT.hostname, "text"], [TEXT.operatingSystem, "text"], [TEXT.username, "text"], [TEXT.password, "hidden"]]),
  template("custom", TEXT.softwareLicense, ICONS.secret, [[TEXT.licenseKey, "hidden"], [TEXT.product, "text"], [TEXT.expiryDate, "timestamp"], [TEXT.owner, "text"]]),
  template("custom", TEXT.customItem, ICONS.customItem),
  template("ssh-key", TEXT.sshKey, ICONS.sshKey, [[TEXT.username, "text"], [TEXT.host, "text"]]),
  template("wifi", TEXT.wifiNetwork, ICONS.wifi),
];

/** The items that can be made, of the kinds that are shown. */
export const templateItems = (actions: Actions, folderId?: string | null): MenuItem[] =>
  TEMPLATES.filter(({ kind }) => settings().kinds.includes(kind)).map((one) => ({ label: one.label, icon: one.icon, run: () => actions.newItem(one, folderId) }));

/** A row of a menu that leads to them; none while only notes are shown. */
export const newItemRow = (actions: Actions, menu: ContextMenu, folderId?: string | null): MenuItem[] =>
  settings().kinds.length ? [{ label: TEXT.newItem, icon: ICONS.customItem, run: () => menu.again(templateItems(actions, folderId)) }] : [];
