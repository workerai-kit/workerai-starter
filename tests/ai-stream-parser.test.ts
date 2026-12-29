import { describe, expect, it } from "vitest";
import { createAIEventStream, type ChatMessage } from "../src/ai";

const messages: ChatMessage[] = [{ role: "user", content: "hi" }];
const enc = new TextEncoder();

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
}

async function run(result: unknown): Promise<{ raw: string; tokens: string[]; done: boolean }> {
  const ai = { run: async () => result } as unknown as Ai;
  const out = createAIEventStream({ ai, model: "@cf/test/model", demoMode: false, messages });
  const raw = await new Response(out).text();
  const events = raw.split("\n\n").filter((e) => e.startsWith("data: ")).map((e) => e.slice(6));
  const done = events[events.length - 1] === "[DONE]";
  const tokens = events
    .filter((e) => e !== "[DONE]")
    .map((e) => (JSON.parse(e) as { token: string }).token);
  return { raw, tokens, done };
}

const legacy = (parts: string[], nl = "\n") =>
  parts.map((p) => `data: ${JSON.stringify({ response: p })}${nl}${nl}`).join("") + `data: [DONE]${nl}${nl}`;

const openai = (parts: string[], nl = "\n", extra: Record<string, unknown> = {}) =>
  `data: ${JSON.stringify({ ...extra, choices: [{ delta: { role: "assistant", content: "" } }] })}${nl}${nl}` +
  parts.map((p) => `data: ${JSON.stringify({ ...extra, choices: [{ delta: { content: p } }] })}${nl}${nl}`).join("") +
  `data: [DONE]${nl}${nl}`;

describe("Workers AI stream parser (src/ai.ts)", () => {
  it("reads the legacy format {\"response\":\"...\"}", async () => {
    const r = await run(streamOf([legacy(["Hello", ", ", "world"])]));
    expect(r.tokens.join("")).toBe("Hello, world");
    expect(r.done).toBe(true);
  });

  it("reads the OpenAI-style format choices[0].delta.content", async () => {
    const r = await run(streamOf([openai(["Hello", ", ", "world"])]));
    expect(r.tokens.join("")).toBe("Hello, world");
    expect(r.done).toBe(true);
  });

  it("reads delta.content when the chunk also has response:\"\" (not dropped)", async () => {
    const r = await run(streamOf([openai(["Hello", ", ", "world"], "\n", { response: "" })]));
    expect(r.tokens.join("")).toBe("Hello, world");
  });

  it("does not double text when response and delta.content carry the same text", async () => {
    const chunks = ["Hello", " world"].map(
      (p) => `data: ${JSON.stringify({ response: p, choices: [{ delta: { content: p } }] })}\n\n`,
    );
    const r = await run(streamOf([chunks.join("") + "data: [DONE]\n\n"]));
    expect(r.tokens.join("")).toBe("Hello world");
  });

  it("falls back to choices[0].text when that is the only text field", async () => {
    const r = await run(streamOf(['data: {"response":"","choices":[{"text":"Hi"}]}\n\ndata: [DONE]\n\n']));
    expect(r.tokens.join("")).toBe("Hi");
  });

  it("handles CRLF line endings in both formats, including [DONE]", async () => {
    const a = await run(streamOf([legacy(["Hello", " world"], "\r\n")]));
    expect(a.tokens.join("")).toBe("Hello world");
    expect(a.done).toBe(true);
    const b = await run(streamOf([openai(["Hello", " world"], "\r\n", { response: "" })]));
    expect(b.tokens.join("")).toBe("Hello world");
    expect(b.done).toBe(true);
    expect(b.raw).not.toContain("\r");
  });

  it("handles events split across reads, including mid-JSON and between \\r and \\n", async () => {
    const full = openai(["Stream", "ing ", "works"], "\r\n", { response: "" });
    const cuts = [5, 17, 40, full.indexOf("\r\n") + 1, full.length - 3];
    const pieces: string[] = [];
    let prev = 0;
    for (const c of [...cuts, full.length]) {
      pieces.push(full.slice(prev, c));
      prev = c;
    }
    const r = await run(streamOf(pieces));
    expect(r.tokens.join("")).toBe("Streaming works");
    expect(r.done).toBe(true);
  });

  it("emits exactly one [DONE] at the end and never forwards the upstream [DONE]", async () => {
    const r = await run(streamOf([legacy(["ok"])]));
    expect(r.raw.match(/\[DONE\]/g)?.length).toBe(1);
    expect(r.raw.endsWith("data: [DONE]\n\n")).toBe(true);
    expect(r.tokens).toEqual(["ok"]);
  });

  it("non-streaming: legacy response, and empty response falling back to choices[0].message.content", async () => {
    const a = await run({ response: "Legacy text" });
    expect(a.tokens).toEqual(["Legacy text"]);
    expect(a.done).toBe(true);
    const b = await run({ response: "", choices: [{ message: { role: "assistant", content: "Chat text" } }] });
    expect(b.tokens).toEqual(["Chat text"]);
    const c = await run({ response: "Kept", choices: [{ message: { content: "Other" } }] });
    expect(c.tokens).toEqual(["Kept"]);
  });
});
