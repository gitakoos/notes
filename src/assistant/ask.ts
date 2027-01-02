import { assistantHost, readPicked, type PickedFile } from "../pass/api";
import { settings } from "../settings";
import { TEXT } from "../text";
import { Calls, parseModels, readLine, withoutThoughts, type Model } from "./answer";
import { toAsked } from "./files";
import type { AskedFile, ChatMessage, ToolCall } from "./question";
import type { Tool } from "./tools";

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
    await assistantHost.ask(++count, "lumo", settings().assistant, [], [], () => undefined);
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
export async function readFiles(files: readonly { file: PickedFile; text?: string }[]): Promise<AskedFile[]> {
  const read: AskedFile[] = [];
  for (const { file: { id, name }, text } of files) {
    try {
      read.push(text === undefined ? await toAsked(name, await readPicked(id)) : { name, text });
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

/** The whole answer, or what there was of it when it was stopped, and what the model wants the app to do. */
export interface Reply {
  text: string;
  calls: ToolCall[];
}

/** Models of the user's own that cannot use tools; known until the app stops. */
const plain = new Set<string>();

/** Whether the chosen model can work in the notes, as far as that is known. */
export const canWork = (): boolean => !plain.has(settings().assistant.localModel) || settings().assistant.service !== "local";

export interface Asked {
  answer: Promise<Reply>;
  stop(): void;
}

let running = 0;
/** Whether a model is at work on an answer. */
export const isAnswering = (): boolean => running > 0;

/** Asks the chosen model. `onProgress` gets the answer as it grows; it is empty while the model only thinks. */
export function ask(messages: readonly ChatMessage[], onProgress: (text: string) => void, tools: readonly Tool[] = []): Asked {
  const { assistant } = settings();
  const { service } = assistant;
  const id = ++count;
  let text = "";
  const calls = new Calls();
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
      const { text: more, calls: pieces } = readLine(line);
      pieces.forEach((piece) => calls.add({ ...piece, function: piece.function ?? {} }));
      text += more;
      if (more) onProgress(withoutThoughts(text));
    } catch (error) {
      failed = error;
    }
  };
  const send = async (offered: readonly Tool[]): Promise<void> => {
    if (service === "off") throw new Error(TEXT.noKey);
    await Promise.race([assistantHost.ask(id, service, assistant, messages, offered, onLine), stopped]);
    if (failed) throw failed;
  };
  const run = async (): Promise<Reply> => {
    try {
      const offered = canWork() ? tools : [];
      await send(offered).catch((error: unknown) => {
        if (isStopped || !offered.length || service !== "local" || !/^assistant status 400: .*tool/is.test(String(error instanceof Error ? error.message : error))) throw error;
        plain.add(assistant.localModel);
        return send([]);
      });
    } catch (error) {
      if (!isStopped) throw new Error(assistantError(error));
    }
    const answer = withoutThoughts(text).trim();
    if (!answer && !calls.all.length && !isStopped) throw new Error(TEXT.askEmpty);
    return { text: answer, calls: calls.all };
  };
  running++;
  return { answer: run().finally(() => running--), stop };
}
