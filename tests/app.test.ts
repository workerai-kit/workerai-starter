import { describe, expect, it } from "vitest";
import { beforeEach } from "vitest";
import { createApp, rateLimitKey, resetMemoryRateLimit, type Env } from "../src/index";

beforeEach(() => resetMemoryRateLimit());

interface ConversationRow {
  id: string;
  title: string;
  created_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  created_at: string;
}

function createMockD1(): D1Database {
  const conversations = new Map<string, ConversationRow>();
  const messages: MessageRow[] = [];

  return {
    prepare(query: string) {
      let bound: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T>() {
          if (query.includes("FROM conversations WHERE id = ?")) {
            const row = conversations.get(String(bound[0]));
            return (row ?? null) as T | null;
          }
          return null as T | null;
        },
        async all<T>() {
          if (query.includes("FROM messages WHERE conversation_id = ?")) {
            const convId = String(bound[0]);
            const rows = messages.filter((m) => m.conversation_id === convId);
            return { results: rows as unknown as T[], success: true, meta: {} };
          }
          return { results: [] as T[], success: true, meta: {} };
        },
        async run() {
          if (query.startsWith("INSERT INTO conversations")) {
            conversations.set(String(bound[0]), {
              id: String(bound[0]),
              title: String(bound[1]),
              created_at: new Date().toISOString(),
            });
          } else if (query.startsWith("INSERT INTO messages")) {
            messages.push({
              id: String(bound[0]),
              conversation_id: String(bound[1]),
              role: String(bound[2]),
              content: String(bound[3]),
              created_at: new Date().toISOString(),
            });
          }
          return { success: true, meta: {} };
        },
      };
      return stmt as unknown as D1PreparedStatement;
    },
  } as unknown as D1Database;
}

describe("WorkerAI Kit Free Starter", () => {
  it("returns health check JSON", async () => {
    const app = createApp();
    const res = await app.request("/health", {}, { DEMO_MODE: "true" } satisfies Env);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; mode: string };
    expect(json.ok).toBe(true);
    expect(json.mode).toBe("demo");
  });

  it("renders landing page with off-site checkout redirect and no card inputs", async () => {
    const app = createApp();
    const res = await app.request(
      "/",
      {},
      { DEMO_MODE: "true", PRO_CHECKOUT_URL: "https://checkout.stripe.com/c/pay/test" } satisfies Env
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("WorkerAI Kit");
    expect(html).toContain("https://checkout.stripe.com/c/pay/test");
    expect(html).not.toMatch(/cc-number|cardnumber|cvv/i);
  });

  it("rejects empty chat messages with 400", async () => {
    const app = createApp();
    const res = await app.request(
      "/api/chat",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "   " }),
      },
      { DEMO_MODE: "true" } satisfies Env
    );
    expect(res.status).toBe(400);
  });

  it("streams SSE tokens in demo mode and persists messages to D1", async () => {
    const app = createApp();
    const db = createMockD1();
    const env: Env = { DB: db, DEMO_MODE: "true" };

    const chatRes = await app.request(
      "/api/chat",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello Cloudflare" }),
      },
      env
    );

    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("content-type")).toContain("text/event-stream");
    const convId = chatRes.headers.get("x-conversation-id");
    expect(convId).toBeTruthy();

    const body = await chatRes.text();
    expect(body).toContain("data: ");
    expect(body).toContain("data: [DONE]");

    const assembled = body
      .split("\n\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("data:") && !line.includes("[DONE]"))
      .map((line) => (JSON.parse(line.slice(5).trim()) as { token?: string }).token ?? "")
      .join("");
    expect(assembled).toContain("Hello Cloudflare");

    const historyRes = await app.request(`/api/conversations/${convId}`, {}, env);
    expect(historyRes.status).toBe(200);
    const history = (await historyRes.json()) as {
      conversation: { id: string };
      messages: { role: string; content: string }[];
    };
    expect(history.conversation.id).toBe(convId);
    expect(history.messages.length).toBe(2);
    expect(history.messages[0].role).toBe("user");
    expect(history.messages[1].role).toBe("assistant");
  });
  it("shows the support footer, Pro link and filled placeholders, with no personal names", async () => {
    const app = createApp();
    const res = await app.request("/", {}, { DEMO_MODE: "false" } satisfies Env);
    const html = await res.text();
    expect(html).toContain("WorkerAI Kit · Free MIT starter · Support:");
    expect(html).toContain("mailto:support@chacydigital.com");
    expect(html).toContain("https://buy.stripe.com/8x228tcl53TldwGf987Zu00");
    expect(html).toContain("Get the Pro kit ($99)");
    expect(html).not.toContain("YOUR_");
    expect(html.replaceAll("chacydigital.com", "")).not.toMatch(/chad|oscarson|\bLLC\b|chacy/i);
  });

  it("hides the GitHub link when GITHUB_REPO_URL is empty and shows it otherwise", async () => {
    const app = createApp();
    const hidden = await (await app.request("/", {}, { GITHUB_REPO_URL: "" } satisfies Env)).text();
    expect(hidden).not.toContain("github.com/workerai-kit");
    const shown = await (await app.request("/", {}, {} satisfies Env)).text();
    expect(shown).toContain("https://github.com/workerai-kit/workerai-starter");
  });

  it("rejects messages over 500 characters with 400", async () => {
    const app = createApp();
    const res = await app.request(
      "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "a".repeat(501) }) },
      { DEMO_MODE: "true" } satisfies Env
    );
    expect(res.status).toBe(400);
  });

  it("rejects request bodies over 4 KB with 413", async () => {
    const app = createApp();
    const res = await app.request(
      "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "hi", pad: "x".repeat(5000) }) },
      { DEMO_MODE: "true" } satisfies Env
    );
    expect(res.status).toBe(413);
  });

  it("rate limits the 6th chat request from the same IP within a minute (in-memory)", async () => {
    const app = createApp();
    const send = () =>
      app.request(
        "/api/chat",
        { method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify({ message: "hi" }) },
        { DEMO_MODE: "true" } satisfies Env
      );
    for (let i = 0; i < 5; i++) expect((await send()).status).toBe(200);
    const sixth = await send();
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("retry-after")).toBe("60");
    const other = await app.request(
      "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": "203.0.113.10" }, body: JSON.stringify({ message: "hi" }) },
      { DEMO_MODE: "true" } satisfies Env
    );
    expect(other.status).toBe(200);
  });

  it("returns 429 when the rate limiting binding denies the request", async () => {
    const app = createApp();
    const deny = { limit: async () => ({ success: false }) } as unknown as RateLimit;
    const res = await app.request(
      "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "hi" }) },
      { DEMO_MODE: "true", RATE_LIMITER: deny } satisfies Env
    );
    expect(res.status).toBe(429);
  });

  it("passes a capped max_tokens to Workers AI", async () => {
    const app = createApp();
    let seen: Record<string, unknown> | undefined;
    const ai = {
      run: async (_model: string, opts: Record<string, unknown>) => {
        seen = opts;
        return new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('data: {"response":"Hello"}\n\ndata: [DONE]\n\n'));
            c.close();
          },
        });
      },
    } as unknown as Ai;
    const res = await app.request(
      "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "hi" }) },
      { DEMO_MODE: "false", AI: ai } satisfies Env
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Hello");
    expect(seen?.max_tokens).toBe(256);
    expect(seen?.stream).toBe(true);
  });
  it("streams OpenAI-style chunks from newer Workers AI models", async () => {
    const app = createApp();
    const ai = {
      run: async () =>
        new ReadableStream({
          start(c) {
            const enc = new TextEncoder();
            c.enqueue(enc.encode('data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n'));
            c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n'));
            c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":" there"}}]}\n\n'));
            c.enqueue(enc.encode("data: [DONE]\n\n"));
            c.close();
          },
        }),
    } as unknown as Ai;
    const res = await app.request(
      "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "hi" }) },
      { DEMO_MODE: "false", AI: ai } satisfies Env
    );
    const body = await res.text();
    const text = body
      .split("\n\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("data:") && !l.includes("[DONE]"))
      .map((l) => (JSON.parse(l.slice(5).trim()) as { token?: string }).token ?? "")
      .join("");
    expect(text).toBe("Hi there");
  });
  it("keys IPv6 clients by /64 prefix and IPv4 clients by full address", () => {
    expect(rateLimitKey("2605:59c7:a000:1479::162:277")).toBe("2605:59c7:a000:1479::/64");
    expect(rateLimitKey("2605:59c7:a000:1479:0:50a:0:9")).toBe("2605:59c7:a000:1479::/64");
    expect(rateLimitKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(rateLimitKey("203.0.113.9")).toBe("203.0.113.9");
  });

  it("rate limits rotating IPv6 addresses inside the same /64", async () => {
    const app = createApp();
    const send = (ip: string) =>
      app.request(
        "/api/chat",
        { method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ message: "hi" }) },
        { DEMO_MODE: "true" } satisfies Env
      );
    for (let i = 1; i <= 5; i++) expect((await send(`2001:db8:abcd:1::${i}`)).status).toBe(200);
    expect((await send("2001:db8:abcd:1::99")).status).toBe(429);
    expect((await send("2001:db8:abcd:2::1")).status).toBe(200);
  });
  it("strictly rate limits per client with the D1 counter store", async () => {
    const app = createApp();
    const rows = new Map<string, { window_start: number; count: number }>();
    const limits = {
      prepare() {
        let bound: unknown[] = [];
        const stmt = {
          bind(...v: unknown[]) {
            bound = v;
            return stmt;
          },
          async first() {
            const key = String(bound[0]);
            const now = Number(bound[1]);
            const cutoff = Number(bound[2]);
            const row = rows.get(key);
            if (!row || row.window_start <= cutoff) rows.set(key, { window_start: now, count: 1 });
            else row.count += 1;
            return { count: rows.get(key)!.count };
          },
        };
        return stmt;
      },
    } as unknown as D1Database;
    const send = () =>
      app.request(
        "/api/chat",
        { method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": "198.51.100.7" }, body: JSON.stringify({ message: "hi" }) },
        { DEMO_MODE: "true", LIMITS: limits } satisfies Env
      );
    // Memory limiter allows 5; reset it between calls so only the D1 counter is tested.
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      resetMemoryRateLimit();
      codes.push((await send()).status);
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
  });
});
