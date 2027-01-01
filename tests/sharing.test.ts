import { describe, expect, it } from "vitest";
import { isEmail, isOpen, parseLink, parseShared, type SecureLink } from "../src/pass/sharing";

const link = (over: Partial<SecureLink> = {}): SecureLink => ({ id: "a", url: "https://pass.example/s#key", reads: 0, maxReads: null, expires: 100, isActive: true, ...over });

describe("what an item is shared with", () => {
  it("reads the links, the members and both kinds of invitations", () => {
    const shared = parseShared(
      JSON.stringify({
        links: [{ id: "l", url: "https://pass.example/s#key", reads: 2, max_reads: 5, expires: 100, active: true }],
        members: [{ id: "m", email: "a@example.com", role: "owner" }],
        invites: [{ id: "i", email: "b@example.com", role: "viewer" }],
        new_invites: [{ id: "n", email: "c@example.com", role: "editor" }],
      }),
    );
    expect(shared.links).toEqual([{ id: "l", url: "https://pass.example/s#key", reads: 2, maxReads: 5, expires: 100, isActive: true }]);
    expect(shared.people).toEqual([
      { id: "m", email: "a@example.com", role: "owner", state: "member" },
      { id: "i", email: "b@example.com", role: "viewer", state: "invited" },
      { id: "n", email: "c@example.com", role: "editor", state: "new" },
    ]);
  });

  it("knows what Proton did not tell from an empty list", () => {
    expect(parseShared('{"links":null,"members":null,"invites":null,"new_invites":null}')).toEqual({ links: null, people: null });
    expect(parseShared('{"links":[],"members":[],"invites":null,"new_invites":null}')).toEqual({ links: [], people: [] });
  });

  it("does not take an address that is not https", () => {
    expect(parseShared('{"links":[{"id":"l","url":"javascript:x","expires":1}]}').links?.[0]?.url).toBeNull();
    expect(() => parseLink('{"id":"l","url":null,"expires":1}')).toThrow("unexpected answer");
  });
});

describe("a link", () => {
  it("opens until it expires", () => {
    expect(isOpen(link(), 99_999)).toBe(true);
    expect(isOpen(link(), 100_000)).toBe(false);
  });

  it("opens as many times as it was made for", () => {
    expect(isOpen(link({ maxReads: 3, reads: 2 }), 0)).toBe(true);
    expect(isOpen(link({ maxReads: 3, reads: 3 }), 0)).toBe(false);
  });

  it("does not open when Proton turned it off", () => {
    expect(isOpen(link({ isActive: false }), 0)).toBe(false);
  });
});

describe("an email address", () => {
  it("has a name and a host", () => {
    expect(isEmail("a@example.com")).toBe(true);
    expect(isEmail("a@")).toBe(false);
    expect(isEmail("a b@example.com")).toBe(false);
    expect(isEmail("a@b@c")).toBe(false);
  });
});
