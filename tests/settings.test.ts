import { describe, expect, it } from "vitest";
import { languageFor, parseSettings } from "../src/settings";

const DEFAULTS = { theme: "system", language: "en", vault: null, account: null, recentVaults: [], onlyWithNotes: true, previews: false, noteSort: { by: "modified", asc: false }, vaultSort: { by: "name", asc: true }, assistant: { service: "off", lumoModel: "lumo-lite", localUrl: "http://localhost:11434/v1", localModel: "" } };

describe("languageFor", () => {
  it("is Hungarian on a Hungarian system", () => {
    expect(languageFor("hu-HU")).toBe("hu");
    expect(languageFor("hu")).toBe("hu");
  });

  it("is English on any other", () => {
    expect(languageFor("de-DE")).toBe("en");
    expect(languageFor("")).toBe("en");
  });
});

describe("parseSettings", () => {
  it("gives the defaults without stored settings", () => {
    expect(parseSettings(null, "en")).toEqual(DEFAULTS);
  });

  it("reads what was stored", () => {
    expect(parseSettings('{"theme":"dark","language":"en","vault":"v","account":"a","recentVaults":["v","w"],"onlyWithNotes":false,"previews":true,"noteSort":{"by":"title","asc":true},"vaultSort":{"by":"notes","asc":false},"assistant":{"service":"local","lumoModel":"lumo-max","localUrl":"http://localhost:1234/v1","localModel":"m"}}', "hu")).toEqual({ theme: "dark", language: "en", vault: "v", account: "a", recentVaults: ["v", "w"], onlyWithNotes: false, previews: true, noteSort: { by: "title", asc: true }, vaultSort: { by: "notes", asc: false }, assistant: { service: "local", lumoModel: "lumo-max", localUrl: "http://localhost:1234/v1", localModel: "m" } });
  });

  it("gives the defaults for broken or odd values", () => {
    expect(parseSettings("{", "en")).toEqual(DEFAULTS);
    expect(parseSettings("null", "en")).toEqual(DEFAULTS);
    expect(parseSettings('{"theme":"pink","language":3,"vault":5,"recentVaults":"v","onlyWithNotes":1,"noteSort":{"by":"size","asc":true},"vaultSort":null,"assistant":{"service":"cloud","localUrl":5}}', "en")).toEqual(DEFAULTS);
  });
});
