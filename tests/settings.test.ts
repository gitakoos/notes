import { describe, expect, it } from "vitest";
import { languageFor, parseSettings } from "../src/settings";

const DEFAULTS = { theme: "system", language: "en", textWidth: "medium", onlyWithNotes: true, notePreviews: true, kinds: [], noteSort: { by: "modified", asc: false }, vaultSort: { by: "name", asc: true }, assistant: { service: "off", lumoModel: "lumo-lite", localUrl: "http://localhost:11434/v1", localModel: "", rights: { search: false, make: false, change: false }, asks: "changes" }, reminderText: false, toTray: false, lock: false, lockAfter: 5, widgetsPastLock: false };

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
    expect(parseSettings('{"theme":"dark","language":"en","textWidth":"full","onlyWithNotes":false,"notePreviews":false,"kinds":["wifi","login"],"noteSort":{"by":"title","asc":true},"vaultSort":{"by":"notes","asc":false},"assistant":{"service":"local","lumoModel":"lumo-max","localUrl":"http://localhost:1234/v1","localModel":"m","rights":{"search":true,"make":1},"asks":"never"},"reminderText":true,"toTray":true,"lock":true,"lockAfter":15}', "hu")).toEqual({ theme: "dark", language: "en", textWidth: "full", onlyWithNotes: false, notePreviews: false, kinds: ["wifi"], noteSort: { by: "title", asc: true }, vaultSort: { by: "notes", asc: false }, assistant: { service: "local", lumoModel: "lumo-max", localUrl: "http://localhost:1234/v1", localModel: "m", rights: { search: true, make: false, change: false }, asks: "never" }, reminderText: true, toTray: true, lock: true, lockAfter: 15, widgetsPastLock: false });
  });

  it("gives the defaults for broken or odd values", () => {
    expect(parseSettings("{", "en")).toEqual(DEFAULTS);
    expect(parseSettings("null", "en")).toEqual(DEFAULTS);
    expect(parseSettings('{"theme":"pink","textWidth":"wide","language":3,"onlyWithNotes":1,"noteSort":{"by":"size","asc":true},"vaultSort":null,"assistant":{"service":"cloud","localUrl":5,"rights":true,"asks":"sometimes"},"lock":"no","lockAfter":7}', "en")).toEqual(DEFAULTS);
  });
});
