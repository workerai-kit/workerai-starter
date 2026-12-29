export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface StreamOptions {
  ai?: Ai;
  model: string;
  demoMode: boolean;
  messages: ChatMessage[];
  /** Cap on generated tokens (passed to Workers AI as max_tokens). */
  maxTokens?: number;
  onComplete?: (fullText: string) => Promise<void> | void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface WorkersAIChunk {
  response?: unknown;
  choices?: Array<{
    delta?: { content?: unknown };
    message?: { content?: unknown };
    text?: unknown;
  }>;
}

/**
 * Extracts the text piece from one Workers AI stream chunk. Handles both shapes:
 * - legacy: {"response":"..."}
 * - OpenAI-style (newer models): {"choices":[{"delta":{"content":"..."}}]}
 * Some newer models also send response:"" next to delta.content, so an empty
 * legacy field is skipped and the text is not dropped. When both fields carry
 * the same text, the legacy field wins so the text is not doubled.
 */
export function extractWorkersAIStreamPiece(parsed: WorkersAIChunk): string {
  if (typeof parsed.response === "string" && parsed.response.length > 0) {
    return parsed.response;
  }
  const choice = parsed.choices?.[0];
  const delta = choice?.delta?.content;
  if (typeof delta === "string" && delta.length > 0) {
    return delta;
  }
  if (typeof choice?.text === "string" && choice.text.length > 0) {
    return choice.text;
  }
  return "";
}

/** Extracts the full text from a non-streaming Workers AI result (legacy or OpenAI-style). */
export function extractWorkersAIResultText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const obj = result as WorkersAIChunk;
  if (typeof obj.response === "string" && obj.response.length > 0) {
    return obj.response;
  }
  const content = obj.choices?.[0]?.message?.content;
  if (typeof content === "string" && content.length > 0) return content;
  const text = obj.choices?.[0]?.text;
  if (typeof text === "string") return text;
  // Keep the old behaviour for an empty legacy response with nothing else to use.
  return typeof obj.response === "string" ? obj.response : "";
}

function sseEvent(payload: string): Uint8Array {
  return encoder.encode(`data: ${payload}\n\n`);
}

function buildDemoReply(messages: ChatMessage[]): string {
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const prompt = lastUser?.content.trim() || "hello";
  return [
    `[Demo Mode] Received: "${prompt}".`,
    "This starter is streaming Server-Sent Events directly from a Cloudflare Worker using Hono.",
    "Set DEMO_MODE=false and run `wrangler dev --remote` (or deploy) to switch to live Cloudflare Workers AI.",
  ].join(" ");
}

/**
 * Streams an AI response as SSE (`data: {"token":"..."}` followed by `data: [DONE]`).
 * Falls back to a deterministic local demo stream when DEMO_MODE is true or AI binding is absent.
 */
export function createAIEventStream(options: StreamOptions): ReadableStream<Uint8Array> {
  const { ai, model, demoMode, messages, onComplete, maxTokens } = options;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let fullText = "";

      try {
        if (demoMode || !ai) {
          const reply = buildDemoReply(messages);
          const tokens = reply.match(/\S+\s*/g) ?? [reply];
          for (const token of tokens) {
            fullText += token;
            controller.enqueue(sseEvent(JSON.stringify({ token })));
          }
          controller.enqueue(sseEvent("[DONE]"));
          if (onComplete) {
            await onComplete(fullText);
          }
          controller.close();
          return;
        }

        const aiResult = await ai.run(model as keyof AiModels, {
          messages,
          stream: true,
          max_tokens: maxTokens ?? 256,
        } as Record<string, unknown>);

        if (aiResult instanceof ReadableStream) {
          const reader = aiResult.getReader();
          let buffer = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += typeof value === "string" ? value : decoder.decode(value, { stream: true });
            // Split on LF or CRLF so Windows-style line endings do not leave a trailing \r.
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith("data:")) continue;
              const data = line.slice(5).trim();
              if (!data || data === "[DONE]") continue;

              try {
                const parsed = JSON.parse(data) as WorkersAIChunk;
                const piece = extractWorkersAIStreamPiece(parsed);
                if (typeof piece === "string" && piece.length > 0) {
                  fullText += piece;
                  controller.enqueue(sseEvent(JSON.stringify({ token: piece })));
                }
              } catch {
                // Ignore non-JSON keepalive fragments
              }
            }
          }
        } else if (aiResult && typeof aiResult === "object" && "response" in aiResult) {
          const text = extractWorkersAIResultText(aiResult);
          fullText = text;
          controller.enqueue(sseEvent(JSON.stringify({ token: text })));
        }

        controller.enqueue(sseEvent("[DONE]"));
        if (onComplete) {
          await onComplete(fullText);
        }
        controller.close();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Streaming error";
        controller.enqueue(sseEvent(JSON.stringify({ error: message })));
        controller.enqueue(sseEvent("[DONE]"));
        controller.close();
      }
    },
  });
}
