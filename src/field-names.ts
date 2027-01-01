import { isFixed, type ExtraField, type FixedPlace } from "./pass/model";
import { TEXT } from "./text";

const FIXED: Record<FixedPlace, string> = { ssid: TEXT.networkName, password: TEXT.password, security: TEXT.networkSecurity, "public-key": TEXT.publicKey, "private-key": TEXT.privateKey };

/** What a field is called in the window: a fixed one has a word in every language, the others their own name. */
export const fieldLabel = (field: ExtraField): string => (isFixed(field) ? FIXED[field.place as FixedPlace] : field.name);
