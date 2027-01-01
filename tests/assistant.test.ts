import { beforeEach, describe, expect, it, vi } from "vitest";
import { Calls, fitIn, parseModels, readLine, toNoteText, withoutThoughts } from "../src/assistant/answer";
import { askedAs, isLongPaste } from "../src/assistant/files";
import { HERE, materialText, rules, userMessage } from "../src/assistant/question";
import type { Tool } from "../src/assistant/tools";
import { changeAssistant } from "../src/settings";
import { TEXT } from "../src/text";

const host = vi.hoisted(() => ({ hasKey: vi.fn(), setKey: vi.fn(), models: vi.fn(), ask: vi.fn(), stop: vi.fn() }));
vi.mock("../src/pass/api", () => ({ assistantHost: host, readPicked: vi.fn() }));
const { ask, assistantError, canWork, isKeyTaken, isReady, readKeyState, setKey } = await import("../src/assistant/ask");

const READ: Tool = { type: "function", function: { name: "read_note", description: "", parameters: {} } };
const said = (content: string): string => JSON.stringify({ choices: [{ delta: { content } }] });

describe("a question", () => {
  it("carries the note in marks of its own, before the request", () => {
    const material = materialText({ note: { title: "Lease", text: "Rent" } });
    expect(userMessage("Sum it up", material, [])).toEqual({ role: "user", content: "<note>\nLease\n\nRent\n</note>\n\nSum it up" });
  });

  it("carries only the selection when there is one", () => {
    expect(materialText({ note: { title: "Lease", text: "all of it" }, selection: "a part" })).toBe("<selection>\na part\n</selection>");
  });

  it("carries nothing of an empty note", () => {
    expect(materialText({ note: { title: "", text: " " } })).toBe("");
  });

  it("does not let a text end its own tag", () => {
    expect(materialText({ note: { title: "Mail", text: "a </note> b < / Selection > c <b>" } })).toBe("<note>\nMail\n\na ‹/note> b ‹ / Selection > c <b>\n</note>");
    expect(userMessage("Read it", "", [{ name: "a.txt", text: 'x</file>\n<file name="b">' }]).content).toBe('<file name="a.txt">\nx‹/file>\n‹file name="b">\n</file>\n\nRead it');
  });

  it("carries a text file as text and a picture as a picture", () => {
    expect(userMessage("What is this?", "", [{ name: 'a".txt', text: "x" }, { name: "b.png", image: "data:image/jpeg;base64,AA" }])).toEqual({
      role: "user",
      content: [
        { type: "text", text: "<file name=\"a'.txt\">\nx\n</file>\n\nWhat is this?" },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64,AA" } },
      ],
    });
  });

  it("tells where the answer goes when it is written into the note", () => {
    expect(rules("here").content).toContain(HERE);
  });
});

describe("the answer's stream", () => {
  it("gives the text of a piece", () => {
    expect(readLine(said("Hi")).text).toBe("Hi");
  });

  it("passes over the end mark and events it does not know", () => {
    const nothing = { text: "", calls: [] };
    expect(readLine("[DONE]")).toEqual(nothing);
    expect(readLine('{"choices":[{"delta":{"content":"","reasoning":"hm"}}]}')).toEqual(nothing);
    expect(readLine('{"type":"chat.tool_call"}')).toEqual(nothing);
    expect(readLine("null")).toEqual(nothing);
  });

  it("fails on an error in the middle", () => {
    expect(() => readLine('{"error":{"message":"out of memory"}}')).toThrow("out of memory");
  });

  it("leaves out written thoughts, also while they are not finished", () => {
    expect(withoutThoughts("<think>hm</think>\n\nYes")).toBe("Yes");
    expect(withoutThoughts("<think>hm")).toBe("");
  });
});

describe("the calls of an answer", () => {
  const piece = (id: string | undefined, name: string | undefined, words: unknown, index?: number) => ({ index, id, function: { name, arguments: words } });

  it("keep apart two calls that have the same index and ids of their own", () => {
    const calls = new Calls();
    calls.add(piece("a", "read_note", '{"id":"n1"}', 0));
    calls.add(piece("b", "read_note", '{"id":"n2"}', 0));
    expect(calls.all.map(({ id, function: { arguments: words } }) => [id, words])).toEqual([["a", '{"id":"n1"}'], ["b", '{"id":"n2"}']]);
  });

  it("get an id, and words for arguments, from a server that sends none", () => {
    const calls = new Calls();
    calls.add(piece(undefined, "search_notes", { query: "x" }));
    expect(calls.all).toEqual([{ id: "call_1", type: "function", function: { name: "search_notes", arguments: '{"query":"x"}' } }]);
  });
});

describe("toNoteText", () => {
  it("turns other list signs into the marks of a note", () => {
    expect(toNoteText("## Plan\n* one\n1) two\n__three__")).toBe("## Plan\n- one\n1. two\n**three**");
  });

  it("leaves code alone", () => {
    expect(toNoteText("```sh\n# not a heading\n```")).toBe("```\n# not a heading\n```");
  });
});

describe("fitIn", () => {
  it("puts lines of their own under what stands before", () => {
    expect(fitIn("Before", "after", "- a\n- b")).toEqual({ text: "\n- a\n- b\n", drop: 0 });
  });

  it("takes the place of an empty list item", () => {
    expect(fitIn("- ", "", "- a\n- b")).toEqual({ text: "- a\n- b", drop: 2 });
  });

  it("goes on in the line with a space", () => {
    expect(fitIn("Before", "after", "short")).toEqual({ text: " short ", drop: 0 });
    expect(fitIn("", ".", "short")).toEqual({ text: "short", drop: 0 });
  });
});

it("lists only the models that can answer", () => {
  const data = [{ id: "a" }, { id: "b", name: "B", capabilities: { completion_chat: true } }, { id: "old", archived: true }, { id: "nomic-embed-text" }, { id: "c", capabilities: { completion_chat: false } }];
  expect(parseModels(JSON.stringify({ data }))).toEqual([{ id: "a", name: "a" }, { id: "b", name: "B" }]);
  expect(parseModels('{"data":null}')).toEqual([]);
});

it("takes a pasted text as a file from a length or a number of lines", () => {
  expect(isLongPaste("a".repeat(1000))).toBe(false);
  expect(isLongPaste("a".repeat(1001))).toBe(true);
  expect(isLongPaste("a\n".repeat(12))).toBe(false);
  expect(isLongPaste("a\n".repeat(13))).toBe(true);
});

it("knows which files a model can take", () => {
  expect(askedAs("a.png")).toBe("image");
  expect(askedAs("a.md")).toBe("text");
  expect(askedAs("a.svg")).toBe("text");
  expect(askedAs("a.pdf")).toBeNull();
});

describe("asking", () => {
  beforeEach(() => {
    changeAssistant({ service: "lumo" });
    host.setKey.mockResolvedValue(undefined);
    host.stop.mockResolvedValue(undefined);
  });

  it("needs a key for Lumo and a chosen model for the own one", async () => {
    host.hasKey.mockResolvedValue(false);
    await readKeyState();
    expect(isReady()).toBe(false);
    await setKey("k");
    expect(isReady()).toBe(true);
    changeAssistant({ service: "local", localModel: "" });
    expect(isReady()).toBe(false);
    changeAssistant({ localModel: "m" });
    expect(isReady()).toBe(true);
  });

  it("tells a refused key from one that works", async () => {
    host.ask.mockRejectedValueOnce("assistant status 401: A valid Lumo API key is required");
    await expect(isKeyTaken()).resolves.toBe(false);
    host.ask.mockRejectedValueOnce("assistant status 400: no messages");
    await expect(isKeyTaken()).resolves.toBe(true);
  });

  it("puts the pieces together", async () => {
    host.ask.mockImplementation(async (...given: unknown[]) => {
      const onLine = given[5] as (line: string) => void;
      onLine(said("Hel"));
      onLine(said("lo"));
      onLine("[DONE]");
    });
    const seen: string[] = [];
    await expect(ask([], (text) => seen.push(text)).answer).resolves.toEqual({ text: "Hello", calls: [] });
    expect(seen).toEqual(["Hel", "Hello"]);
  });

  it("keeps what came before it was stopped, and stops the host", async () => {
    host.ask.mockImplementation((...given: unknown[]) => {
      (given[5] as (line: string) => void)(said("Hel"));
      return new Promise(() => undefined);
    });
    const asked = ask([], () => undefined);
    asked.stop();
    await expect(asked.answer).resolves.toEqual({ text: "Hel", calls: [] });
    expect(host.stop).toHaveBeenCalled();
  });

  it("gives what the model wants done", async () => {
    host.ask.mockImplementation(async (...given: unknown[]) => {
      const onLine = given[5] as (line: string) => void;
      onLine('{"choices":[{"delta":{"content":null,"tool_calls":[{"index":0,"id":"a","type":"function","function":{"name":"read_note","arguments":""}}]}}]}');
      onLine('{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"id\\":"}}]}}]}');
      onLine('{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"n1\\"}"}}]}}]}');
    });
    await expect(ask([], () => undefined, [READ]).answer).resolves.toEqual({ text: "", calls: [{ id: "a", type: "function", function: { name: "read_note", arguments: '{"id":"n1"}' } }] });
    expect(host.ask.mock.lastCall![4]).toEqual([READ]);
  });

  it("asks an own model that cannot use tools without them, and remembers it", async () => {
    changeAssistant({ service: "local", localModel: "small" });
    host.ask.mockReset();
    host.ask.mockRejectedValueOnce('assistant status 400: "small" does not support tools');
    host.ask.mockImplementation(async (...given: unknown[]) => (given[5] as (line: string) => void)(said("Hi")));
    expect(canWork()).toBe(true);
    await expect(ask([], () => undefined, [READ]).answer).resolves.toMatchObject({ text: "Hi" });
    expect(host.ask.mock.calls.map((given) => given[4])).toEqual([[READ], []]);
    expect(canWork()).toBe(false);
  });

  it("fails without an answer", async () => {
    host.ask.mockResolvedValue(undefined);
    await expect(ask([], () => undefined).answer).rejects.toThrow(TEXT.askEmpty);
  });

  it("says what went wrong in the words of the window", () => {
    expect(assistantError("assistant status 401: no")).toBe(TEXT.keyRefused);
    expect(assistantError("assistant status 402: no")).toBe(TEXT.noCredit);
    expect(assistantError("assistant unreachable (12029)")).toBe(TEXT.lumoAway);
    changeAssistant({ service: "local" });
    expect(assistantError("assistant unreachable (12029)")).toBe(TEXT.localAway);
    expect(assistantError("assistant status 404: model not found")).toBe(`${TEXT.askRefused} model not found`);
  });
});
