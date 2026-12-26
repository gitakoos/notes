import { assistantHost, readPicked, type PickedFile } from "../pass/api";
import { settings } from "../settings";
import { TEXT } from "../text";
import { parseModels, readLine, withoutThoughts, type Model } from "./answer";
import { toAsked } from "./files";
import type { AskedFile, ChatMessage } from "./question";

let hasLumoKey = false;
let count = 0;

/** Whether an assistant was chosen in the settings. */
export const hasAssistant = (): boolean => settings().assistant.service !== "off";

export const hasKey = (): boolean => hasLumoKey;

/** Looks whether a Lumo key is kept on this computer. */
export async function readKeyState(): Promise<void> {
  hasLumoKey = await assistantHost.hasKey().catch(() => false);
}

/** Keeps a Lumo key, or deletes it when it is empty. */
export async function setKey(key: string): Promise<void> {
  await assistantHost.setKey(key);
  hasLumoKey = key.trim() !== "";
}

/** Whether Proton takes the kept key. The list of models is open to anyone, so an empty question is sent, which only a wrong key gets a 401 for. */
export async function isKeyTaken(): Promise<boolean> {
  try {
    await assistantHost.ask(++count, "lumo", settings().assistant, [], () => undefined);
    return true;
  } catch (error) {
    return assistantError(error) !== TEXT.keyRefused;
  }
}

/** Whether there is someone to ask. */
export function isReady(): boolean {
  const { service, localModel } = settings().assistant;
  return service === "lumo" ? hasLumoKey : service === "local" && localModel !== "";
}

export const assistantName = (): string => (settings().assistant.service === "local" ? TEXT.localModel : "Lumo");

/** The server of a model that runs on another machine; empty for one on this device. */
function otherHost(): string {
  try {
    const { hostname } = new URL(settings().assistant.localUrl);
    return /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname) ? "" : hostname;
  } catch {
    return "";
  }
}

export const whereItGoes = (): string => {
  if (settings().assistant.service !== "local") return TEXT.goesToProton;
  const host = otherHost();
  return host ? TEXT.goesTo.replace("{}", host) : TEXT.staysHere;
};

/** "Lumo", or only that it is an assistant: a model of one's own has no name to call it by. */
const isNamed = (): boolean => settings().assistant.service !== "local";

export const askLabel = (): string => (isNamed() ? TEXT.askWho.replace("{}", assistantName()) : TEXT.askAssistant);

export const writeHereLabel = (): string => (isNamed() ? TEXT.askWriteHere.replace("{}", assistantName()) : TEXT.assistantWriteHere);

/** Its name where there is room for one word. */
export const shortName = (): string => (isNamed() ? assistantName() : TEXT.assistant);

/** What went wrong, in the words of the window. */
export function assistantError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const isLocal = settings().assistant.service === "local";
  const status = /^assistant status (\d+): (.*)$/s.exec(text);
  if (text.startsWith("assistant unreachable")) return isLocal ? TEXT.localAway : TEXT.lumoAway;
  if (text === "assistant address") return TEXT.localAddress;
  if (text === "assistant model elsewhere") return TEXT.modelElsewhere;
  if (text === "assistant key") return TEXT.badKey;
  if (text === "assistant without a key") return TEXT.noKey;
  if (text === "assistant question too long" || text === "the file is too big to ask about") return TEXT.askTooLong;
  if (!status) return text;
  const [, code, reason] = status;
  if (!isLocal && (code === "401" || code === "403")) return TEXT.keyRefused;
  if (!isLocal && code === "402") return TEXT.noCredit;
  if (code === "429") return TEXT.askTooMany;
  return `${TEXT.askRefused} ${reason || code}`;
}

/** Reads the chosen files for a question, one after the other. */
export async function readFiles(files: readonly PickedFile[]): Promise<AskedFile[]> {
  const read: AskedFile[] = [];
  for (const { id, name } of files) {
    try {
      read.push(await toAsked(name, await readPicked(id)));
    } catch (error) {
      throw new Error(`${name}: ${assistantError(error)}`);
    }
  }
  return read;
}

export async function listModels(): Promise<Model[]> {
  const { service, localUrl } = settings().assistant;
  if (service === "off") return [];
  try {
    return parseModels(await assistantHost.models(service, localUrl));
  } catch (error) {
    throw new Error(assistantError(error));
  }
}

export interface Asked {
  /** The whole answer, or what there was of it when it was stopped. */
  answer: Promise<string>;
  stop(): void;
}

/** Asks the chosen model. `onProgress` gets the answer as it grows; it is empty while the model only thinks. */
export function ask(messages: readonly ChatMessage[], onProgress: (text: string) => void): Asked {
  const { assistant } = settings();
  const { service } = assistant;
  const id = ++count;
  let text = "";
  let failed: unknown;
  let isStopped = false;
  let end: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => (end = resolve));
  const stop = (): void => {
    isStopped = true;
    void assistantHost.stop(id);
    end();
  };
  const onLine = (line: string): void => {
    if (isStopped || failed) return;
    try {
      text += readLine(line);
      onProgress(withoutThoughts(text));
    } catch (error) {
      failed = error;
    }
  };
  const run = async (): Promise<string> => {
    try {
      if (service === "off") throw new Error(TEXT.noKey);
      await Promise.race([assistantHost.ask(id, service, assistant, messages, onLine), stopped]);
      if (failed) throw failed;
    } catch (error) {
      if (!isStopped) throw new Error(assistantError(error));
    }
    const answer = withoutThoughts(text).trim();
    if (!answer && !isStopped) throw new Error(TEXT.askEmpty);
    return answer;
  };
  return { answer: run(), stop };
}
