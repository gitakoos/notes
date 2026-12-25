import { de } from "./languages/de";
import { en, type Words } from "./languages/en";
import { es } from "./languages/es";
import { fr } from "./languages/fr";
import { hu } from "./languages/hu";
import { nl } from "./languages/nl";
import { pl } from "./languages/pl";
import { settings, type Language } from "./settings";

const WORDS: Record<Language, Words> = { en, de, es, fr, hu, nl, pl };
const LOCALES: Record<Language, string> = { en: "en-GB", de: "de-DE", es: "es-ES", fr: "fr-FR", hu: "hu-HU", nl: "nl-NL", pl: "pl-PL" };

/** The words of the window in the chosen language; a new language shows after a reload. */
export const TEXT = WORDS[settings().language];
export const LOCALE = LOCALES[settings().language];
