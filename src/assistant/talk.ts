import { ask, type Asked, type Reply } from "./ask";
import type { ChatMessage, ToolCall } from "./question";
import type { Tool } from "./tools";

/** How many times the model can go on working before it has to answer. */
const MAX_ROUNDS = 24;
/** Of what the tools gave for earlier questions this much stays: the model can look again. */
const MAX_OLD_RESULT = 300;

export interface Work {
  tools(): Tool[];
  run(call: ToolCall): Promise<string>;
  stop(): void;
}

/** Follows a talk while the model works. */
export interface TalkView {
  /** The text of this round as it grows. */
  show(text: string): void;
  /** What the model said is whole, and it works on. */
  nextRound(): void;
}

export interface Talk {
  /** The messages the talk goes on with, and the last words of the model; what there was of them when it was stopped. */
  done: Promise<{ messages: ChatMessage[]; text: string }>;
  stop(): void;
}

/** The earlier part of a talk, without the long results of its tools. */
export const shortened = (messages: readonly ChatMessage[]): ChatMessage[] =>
  messages.map((message) => (message.role === "tool" && message.content.length > MAX_OLD_RESULT ? { ...message, content: `${message.content.slice(0, MAX_OLD_RESULT)}…\n(cut; look again when it is needed)` } : message));

/** Asks, does what the model wants done, and asks again with the results until it only answers. */
export function converse(system: ChatMessage, earlier: readonly ChatMessage[], question: ChatMessage, work: Work, view: TalkView): Talk {
  let asked: Asked | null = null;
  let isStopped = false;
  const messages: ChatMessage[] = [...shortened(earlier), question];
  const next = async (isLast: boolean): Promise<Reply> => {
    asked = ask([system, ...messages], (text) => view.show(text), isLast ? [] : work.tools());
    return asked.answer;
  };
  const run = async (): Promise<{ messages: ChatMessage[]; text: string }> => {
    for (let round = 1; ; round++) {
      const { text, calls } = await next(round >= MAX_ROUNDS);
      if (!calls.length || isStopped || round >= MAX_ROUNDS) {
        if (text) messages.push({ role: "assistant", content: text });
        return { messages, text };
      }
      messages.push({ role: "assistant", content: text || null, tool_calls: calls });
      view.nextRound();
      // (every call has to get an answer, or the service refuses the rest of the talk)
      for (const call of calls) messages.push({ role: "tool", tool_call_id: call.id, content: await work.run(call) });
      if (isStopped) return { messages, text: "" };
    }
  };
  return {
    done: run(),
    stop() {
      isStopped = true;
      asked?.stop();
      work.stop();
    },
  };
}
