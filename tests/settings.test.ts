import { describe, expect, it } from "vitest";
import { languageFor, parseSettings } from "../src/settings";

const DEFAULTS = { theme: "system", language: "en", onlyWithNotes: true, notePreviews: true, kinds: [], noteSort: { by: "modified", asc: false }, vaultSort: { by: "name", asc: true }, assistant: { service: "off", lumoModel: "lumo-lite", localUrl: "http://localhost:11434/v1", localModel: "" }, lock: false, lockAfter: 5 };

describe("languageFor", () => {
  it("follows the system when the app has its language", () => {
    expect(languageFor("hu-HU")).toBe("hu");
    expect(languageFor("de")).toBe("de");
    expect(languageFor("PL-pl")).toBe("pl");
  });

  it("is English on any other", () => {
    expect(languageFor("it-IT")).toBe("en");
    expect(languageFor("")).toBe("en");
  });
});

describe("parseSettings", () => {
  it("gives the defaults without stored settings", () => {
    expect(parseSettings(null, "en")).toEqual(DEFAULTS);
  });

  it("reads what was stored", () => {
    expect(parseSettings('{"theme":"dark","language":"en","onlyWithNotes":false,"notePreviews":false,"kinds":["wifi","login"],"noteSort":{"by":"title","asc":true},"vaultSort":{"by":"notes","asc":false},"assistant":{"service":"local","lumoModel":"lumo-max","localUrl":"http://localhost:1234/v1","localModel":"m"},"lock":true,"lockAfter":15}', "hu")).toEqual({ theme: "dark", language: "en", onlyWithNotes: false, notePreviews: false, kinds: ["wifi"], noteSort: { by: "title", asc: true }, vaultSort: { by: "notes", asc: false }, assistant: { service: "local", lumoModel: "lumo-max", localUrl: "http://localhost:1234/v1", localModel: "m" }, lock: true, lockAfter: 15 });
  });

  it("gives the defaults for broken or odd values", () => {
    expect(parseSettings("{", "en")).toEqual(DEFAULTS);
    expect(parseSettings("null", "en")).toEqual(DEFAULTS);
    expect(parseSettings('{"theme":"pink","language":3,"onlyWithNotes":1,"noteSort":{"by":"size","asc":true},"vaultSort":null,"assistant":{"service":"cloud","localUrl":5},"lock":"no","lockAfter":7}', "en")).toEqual(DEFAULTS);
  });
});
