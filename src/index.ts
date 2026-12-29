import { Hono } from "hono";
import { createAIEventStream, type ChatMessage } from "./ai";
import { renderLandingHtml } from "./ui";

export interface Env {
  AI?: Ai;
  DB?: D1Database;
  /** Optional D1 database holding strict rate-limit counters (table rate_limits). */
  LIMITS?: D1Database;
  /** Optional Workers Rate Limiting binding (per IP, per Cloudflare location). */
  RATE_LIMITER?: RateLimit;
  /** Optional Workers Rate Limiting binding keyed "global" (caps total demo traffic per location). */
  GLOBAL_RATE_LIMITER?: RateLimit;
  AI_MODEL?: string;
  DEMO_MODE?: string;
  PRO_CHECKOUT_URL?: string;
  SUPPORT_EMAIL?: string;
  GITHUB_REPO_URL?: string;
  /**
   * Public URL of this deployment, e.g. "https://example.workers.dev". When set, the landing page
   * gets SEO metadata (title, description, canonical, Open Graph/Twitter) and the "What's in it"
   * section. Unset by default so a fresh clone serves a plain page.
   */
  SITE_URL?: string;
  /**
   * Sales page URL, set only on the public demo (e.g. "https://workerai.chacydigital.com").
   * When set, the Pro links go to the sales page, the buttons use the sales site's teal, the
   * canonical link and og:url point at the sales page, the landing page is sent with
   * "X-Robots-Tag: noindex", and sitemap.xml lists no URLs so the demo is not advertised as
   * the primary page. Unset by default so a fresh clone is unchanged.
   */
  SALES_URL?: string;
  MAX_OUTPUT_TOKENS?: string;
}

export const DEFAULT_CHECKOUT_URL = "https://buy.stripe.com/8x228tcl53TldwGf987Zu00";
export const DEFAULT_SUPPORT_EMAIL = "support@chacydigital.com";
export const DEFAULT_GITHUB_REPO_URL = "https://github.com/workerai-kit/workerai-starter";

/** Normalizes SITE_URL to an origin (scheme + host), or "" if unset or not an http(s) URL. */
export function siteOrigin(value: string | undefined): string {
  const raw = (value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Small, inexpensive Workers AI model.
const DEFAULT_MODEL = "@cf/ibm-granite/granite-4.0-h-micro";
const MAX_MESSAGE_LENGTH = 500;
const MAX_BODY_BYTES = 4096;
const MAX_CONVERSATION_ID_LENGTH = 64;
const DEFAULT_MAX_OUTPUT_TOKENS = 256;
const MAX_HISTORY_MESSAGES = 6;

// In-memory per-IP fallback limiter (per isolate; best effort).
export const MEMORY_LIMIT_PER_WINDOW = 5;
export const MEMORY_WINDOW_MS = 60_000;
const memoryHits = new Map<string, number[]>();

export function checkMemoryRateLimit(key: string, now = Date.now()): boolean {
  const cutoff = now - MEMORY_WINDOW_MS;
  const hits = (memoryHits.get(key) ?? []).filter((t) => t > cutoff);
  if (hits.length >= MEMORY_LIMIT_PER_WINDOW) {
    memoryHits.set(key, hits);
    return false;
  }
  hits.push(now);
  memoryHits.set(key, hits);
  if (memoryHits.size > 5000) {
    for (const [k, v] of memoryHits) {
      if (v.every((t) => t <= cutoff)) memoryHits.delete(k);
    }
  }
  return true;
}

export function resetMemoryRateLimit(): void {
  memoryHits.clear();
}


export const PER_CLIENT_LIMIT = 5;
export const GLOBAL_LIMIT = 30;
export const LIMIT_WINDOW_MS = 60_000;

/**
 * Strict fixed-window counter in D1 (atomic upsert). Returns true if the request is allowed.
 * Used because the Workers Rate Limiting binding is approximate and in-memory counts are per isolate.
 */
export async function checkD1RateLimit(
  db: D1Database,
  key: string,
  limit: number,
  now = Date.now()
): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN rate_limits.window_start <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN rate_limits.window_start <= ?3 THEN ?2 ELSE rate_limits.window_start END
       RETURNING count`
    )
    .bind(key, now, now - LIMIT_WINDOW_MS)
    .first<{ count: number }>();
  return (row?.count ?? 1) <= limit;
}

function clientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "unknown";
}

/**
 * Rate-limit key for a client. IPv4 is keyed by full address. IPv6 is keyed by its /64 prefix,
 * because one IPv6 client (or network) can rotate through many addresses in the same /64.
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail !== undefined && tail ? tail.split(":") : [];
  const full =
    tail === undefined
      ? headParts
      : [...headParts, ...Array(Math.max(0, 8 - headParts.length - tailParts.length)).fill("0"), ...tailParts];
  return full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

function tooMany(message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": "60" },
  });
}

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/health", (c) => {
    const demoMode = c.env.DEMO_MODE !== "false" || !c.env.AI;
    return c.json({
      ok: true,
      service: "workerai-kit-starter",
      mode: demoMode ? "demo" : "workers-ai",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/", (c) => {
    const model = c.env.AI_MODEL || DEFAULT_MODEL;
    const demoMode = c.env.DEMO_MODE !== "false" || !c.env.AI;
    const proCheckoutUrl = c.env.PRO_CHECKOUT_URL || DEFAULT_CHECKOUT_URL;
    const supportEmail = c.env.SUPPORT_EMAIL || DEFAULT_SUPPORT_EMAIL;
    const githubRepoUrl = c.env.GITHUB_REPO_URL ?? DEFAULT_GITHUB_REPO_URL;
    const siteUrl = siteOrigin(c.env.SITE_URL);
    const salesUrl = siteOrigin(c.env.SALES_URL);
    const html = renderLandingHtml({ proCheckoutUrl, demoMode, model, supportEmail, githubRepoUrl, siteUrl, salesUrl });
    if (salesUrl) {
      return c.html(html, 200, { "X-Robots-Tag": "noindex" });
    }
    return c.html(html);
  });

  // Base URL for robots.txt and sitemap.xml: SITE_URL when set, otherwise the request origin.
  const seoBase = (env: Env, requestUrl: string) => siteOrigin(env.SITE_URL) || new URL(requestUrl).origin;

  app.get("/robots.txt", (c) => {
    const base = seoBase(c.env, c.req.url);
    return c.body("User-agent: *\nAllow: /\n\nSitemap: " + base + "/sitemap.xml\n", 200, {
      "Content-Type": "text/plain; charset=utf-8",
    });
  });

  app.get("/sitemap.xml", (c) => {
    // With SALES_URL set (public demo), the sitemap lists nothing: the demo is noindex and the
    // sales page is the primary page.
    const base = siteOrigin(c.env.SALES_URL) ? "" : seoBase(c.env, c.req.url);
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      (base ? "  <url><loc>" + xmlEscape(base + "/") + "</loc></url>\n" : "") +
      "</urlset>\n";
    return c.body(xml, 200, { "Content-Type": "application/xml; charset=utf-8" });
  });

  app.get("/api/conversations/:id", async (c) => {
    const db = c.env.DB;
    if (!db) {
      return c.json({ error: "D1 database binding (DB) is not configured" }, 503);
    }

    const id = c.req.param("id");
    const conv = await db
      .prepare("SELECT id, title, created_at FROM conversations WHERE id = ?")
      .bind(id)
      .first<{ id: string; title: string; created_at: string }>();

    if (!conv) {
      return c.json({ error: "Conversation not found" }, 404);
    }

    const { results } = await db
      .prepare(
        "SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC"
      )
      .bind(id)
      .all<{ id: string; role: string; content: string; created_at: string }>();

    return c.json({ conversation: conv, messages: results ?? [] });
  });

  app.post("/api/chat", async (c) => {
    // Request-size cap (before parsing).
    const declared = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return c.json({ error: `Request body exceeds ${MAX_BODY_BYTES} bytes` }, 413);
    }

    // Abuse protection: per-IP and global limits.
    const ip = rateLimitKey(clientIp(c.req.raw));
    if (!checkMemoryRateLimit(ip)) {
      return tooMany("Too many requests. Please wait a minute and try again.");
    }
    if (c.env.RATE_LIMITER) {
      const { success } = await c.env.RATE_LIMITER.limit({ key: `ip:${ip}` });
      if (!success) {
        return tooMany("Too many requests. Please wait a minute and try again.");
      }
    }
    if (c.env.GLOBAL_RATE_LIMITER) {
      const { success } = await c.env.GLOBAL_RATE_LIMITER.limit({ key: "global" });
      if (!success) {
        return tooMany("The demo is busy right now. Please try again in a minute.");
      }
    }
    if (c.env.LIMITS) {
      try {
        if (!(await checkD1RateLimit(c.env.LIMITS, `ip:${ip}`, PER_CLIENT_LIMIT))) {
          return tooMany("Too many requests. Please wait a minute and try again.");
        }
        if (!(await checkD1RateLimit(c.env.LIMITS, "global", GLOBAL_LIMIT))) {
          return tooMany("The demo is busy right now. Please try again in a minute.");
        }
      } catch {
        // If the counter store is unavailable, fall back to the checks above.
      }
    }

    const raw = await c.req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return c.json({ error: `Request body exceeds ${MAX_BODY_BYTES} bytes` }, 413);
    }
    let body: { message?: unknown; conversationId?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!body || typeof body !== "object") {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) {
      return c.json({ error: "Field 'message' is required" }, 400);
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return c.json({ error: `Message exceeds ${MAX_MESSAGE_LENGTH} characters` }, 400);
    }

    const db = c.env.DB;
    const conversationId =
      typeof body.conversationId === "string" &&
      body.conversationId.trim().length > 0 &&
      body.conversationId.trim().length <= MAX_CONVERSATION_ID_LENGTH
        ? body.conversationId.trim()
        : crypto.randomUUID();

    const history: ChatMessage[] = [
      {
        role: "system",
        content:
          "You are a concise, helpful assistant running on Cloudflare Workers. Keep answers short.",
      },
    ];

    if (db) {
      const existing = await db
        .prepare("SELECT id FROM conversations WHERE id = ?")
        .bind(conversationId)
        .first<{ id: string }>();

      if (!existing) {
        const title = message.slice(0, 80);
        await db
          .prepare("INSERT INTO conversations (id, title) VALUES (?, ?)")
          .bind(conversationId, title)
          .run();
      } else {
        const { results } = await db
          .prepare(
            "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?"
          )
          .bind(conversationId, MAX_HISTORY_MESSAGES)
          .all<{ role: "system" | "user" | "assistant"; content: string }>();

        for (const row of (results ?? []).reverse()) {
          history.push({ role: row.role, content: row.content.slice(0, MAX_MESSAGE_LENGTH) });
        }
      }

      await db
        .prepare("INSERT INTO messages (id, conversation_id, role, content) VALUES (?, ?, ?, ?)")
        .bind(crypto.randomUUID(), conversationId, "user", message)
        .run();
    }

    history.push({ role: "user", content: message });

    const model = c.env.AI_MODEL || DEFAULT_MODEL;
    const demoMode = c.env.DEMO_MODE !== "false" || !c.env.AI;
    const parsedMax = Number(c.env.MAX_OUTPUT_TOKENS);
    const maxTokens =
      Number.isFinite(parsedMax) && parsedMax > 0 ? Math.min(parsedMax, 512) : DEFAULT_MAX_OUTPUT_TOKENS;

    const stream = createAIEventStream({
      ai: c.env.AI,
      model,
      demoMode,
      messages: history,
      maxTokens,
      onComplete: async (fullText) => {
        if (db && fullText.trim().length > 0) {
          await db
            .prepare("INSERT INTO messages (id, conversation_id, role, content) VALUES (?, ?, ?, ?)")
            .bind(crypto.randomUUID(), conversationId, "assistant", fullText)
            .run();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Conversation-Id": conversationId,
      },
    });
  });

  return app;
}

const app = createApp();
export default app;
