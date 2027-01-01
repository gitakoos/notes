import { beforeEach, expect, it, vi } from "vitest";
import type { Reply } from "../src/assistant/ask";
import type { ChatMessage } from "../src/assistant/question";

const ask = vi.hoisted(() => vi.fn());
vi.mock("../src/assistant/ask", () => ({ ask }));
const { converse, shortened } = await import("../src/assistant/talk");

const RULES: ChatMessage = { role: "system", content: "rules" };
const QUESTION: ChatMessage = { role: "user", content: "make a note" };
const CALL = { id: "c1", type: "function" as const, function: { name: "create_note", arguments: "{}" } };
const view = { show: vi.fn(), nextRound: vi.fn() };
const stop = vi.fn();
const replies = (...all: Reply[]): void => all.forEach((reply) => ask.mockReturnValueOnce({ answer: Promise.resolve(reply), stop: vi.fn() }));

beforeEach(() => {
  ask.mockReset();
  view.nextRound.mockReset();
});

it("does what the model wants, and gives it the result", async () => {
  replies({ text: "", calls: [CALL] }, { text: "Done.", calls: [] });
  const run = vi.fn(async () => "The note is made.");
  const { messages, text } = await converse(RULES, [], QUESTION, { tools: () => [], run, stop }, view).done;
  expect(run).toHaveBeenCalledWith(CALL);
  expect(text).toBe("Done.");
  expect(messages).toEqual([QUESTION, { role: "assistant", content: null, tool_calls: [CALL] }, { role: "tool", tool_call_id: "c1", content: "The note is made." }, { role: "assistant", content: "Done." }]);
  expect(view.nextRound).toHaveBeenCalledTimes(1);
});

it("does nothing more once it was stopped, and leaves a talk that can go on", async () => {
  replies({ text: "", calls: [CALL, { ...CALL, id: "c2" }] });
  let isStopped = false;
  const run = vi.fn(async () => {
    if (isStopped) return "The user stopped this.";
    talk.stop();
    return "made";
  });
  stop.mockImplementationOnce(() => (isStopped = true));
  const talk = converse(RULES, [], QUESTION, { tools: () => [], run, stop }, view);
  const { messages } = await talk.done;
  expect(ask).toHaveBeenCalledTimes(1);
  expect(messages.at(-1)).toEqual({ role: "tool", tool_call_id: "c2", content: "The user stopped this." });
});

it("ends a model that never stops working", async () => {
  ask.mockImplementation((_messages: unknown, _show: unknown, tools: unknown[]) => ({ answer: Promise.resolve(tools.length ? { text: "", calls: [CALL] } : { text: "That is all.", calls: [] }), stop: vi.fn() }));
  const { text } = await converse(RULES, [], QUESTION, { tools: () => [{} as never], run: async () => "ok", stop }, view).done;
  expect(text).toBe("That is all.");
  expect(ask).toHaveBeenCalledTimes(24);
});

it("cuts the long results of earlier questions", () => {
  const cut = shortened([QUESTION, { role: "tool", tool_call_id: "c", content: "x".repeat(301) }, { role: "tool", tool_call_id: "d", content: "x".repeat(300) }]);
  expect(cut[0]).toBe(QUESTION);
  expect(cut[1]!.content).toHaveLength(300 + "…\n(cut; look again when it is needed)".length);
  expect(cut[2]!.content).toBe("x".repeat(300));
});
