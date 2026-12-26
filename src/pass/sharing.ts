/** A link that opens an item for whoever has it. */
export interface SecureLink {
  id: string;
  /** Null when its key could not be opened. */
  url: string | null;
  reads: number;
  /** How many times it can be opened; null for any number. */
  maxReads: number | null;
  /** Unix seconds. */
  expires: number;
  isActive: boolean;
}

export type Role = "viewer" | "editor";

export interface Person {
  /** The id of their share, or of the invitation. */
  id: string;
  email: string;
  role: Role | "owner" | "manager" | "other";
  /** `new` is invited and has no Proton account yet. */
  state: "member" | "invited" | "new";
}

/** Who can open an item. Null stands for what Proton did not tell, as only the one who manages a vault sees all of it. */
export interface Shared {
  links: SecureLink[] | null;
  people: Person[] | null;
}

const HOUR = 3_600;
const DAY = 24 * HOUR;

/** How long a link can live, in seconds, as Proton Pass offers it. */
export const LINK_TIMES = [HOUR, DAY, 7 * DAY, 14 * DAY, 30 * DAY] as const;
export const DEFAULT_LINK_TIME = 7 * DAY;
export const LINK_READS = [null, 1, 3, 10, 100] as const;

const ROLES: readonly string[] = ["viewer", "editor", "owner", "manager"];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const objects = (value: unknown): Record<string, unknown>[] | null => (Array.isArray(value) ? value.filter(isObject) : null);
const count = (value: unknown): number => (typeof value === "number" ? value : 0);

function linkOf(value: Record<string, unknown>): SecureLink {
  return {
    id: String(value.id),
    url: typeof value.url === "string" && value.url.startsWith("https://") ? value.url : null,
    reads: count(value.reads),
    maxReads: count(value.max_reads) || null,
    expires: count(value.expires),
    isActive: value.active !== false,
  };
}

const personOf = (state: Person["state"]) => ({ id, email, role }: Record<string, unknown>): Person => ({
  id: String(id),
  email: String(email),
  role: ROLES.includes(String(role)) ? (role as Person["role"]) : "other",
  state,
});

export function parseLink(json: string): SecureLink {
  const data: unknown = JSON.parse(json);
  const link = isObject(data) ? linkOf(data) : null;
  if (!link?.url) throw new Error("unexpected answer");
  return link;
}

export function parseShared(json: string): Shared {
  const data: unknown = JSON.parse(json);
  if (!isObject(data)) throw new Error("unexpected answer");
  const lists = [objects(data.members)?.map(personOf("member")), objects(data.invites)?.map(personOf("invited")), objects(data.new_invites)?.map(personOf("new"))];
  const known = lists.filter((list) => list !== undefined);
  return { links: objects(data.links)?.map(linkOf) ?? null, people: known.length ? known.flat() : null };
}

/** Whether a link can still be opened. */
export const isOpen = ({ isActive, expires, reads, maxReads }: SecureLink, now: number): boolean => isActive && expires * 1000 > now && (maxReads === null || reads < maxReads);

export const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+$/.test(text) && text.length <= 254;
