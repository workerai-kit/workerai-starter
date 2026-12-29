function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderLandingHtml(options: {
  proCheckoutUrl: string;
  demoMode: boolean;
  model: string;
  supportEmail?: string;
  /** Leave empty to hide the GitHub link (e.g. before the repo is published). */
  githubRepoUrl?: string;
  /**
   * Public site URL of this deployment (SITE_URL var). Leave empty for a plain starter page:
   * the SEO title, meta description, canonical link, Open Graph/Twitter tags and the
   * "What's in it" section are only rendered when this is set.
   */
  siteUrl?: string;
  /**
   * Sales page URL (SALES_URL var), used only by the public demo. When set, the Pro links point
   * there instead of straight to checkout, the buttons use the sales site's teal, and the
   * canonical link and og:url point at the sales page. Leave empty for the generic starter.
   */
  salesUrl?: string;
}): string {
  const salesUrl = (options.salesUrl || "").trim().replace(/\/+$/, "");
  const demoSite = salesUrl.length > 0;
  const checkoutHref = escapeHtml(
    demoSite ? salesUrl : options.proCheckoutUrl || "https://buy.stripe.com/8x228tcl53TldwGf987Zu00"
  );
  const supportEmail = escapeHtml(options.supportEmail || "support@chacydigital.com");
  const githubUrl = (options.githubRepoUrl || "").trim();
  const githubLink = githubUrl
    ? ` · <a href="${escapeHtml(githubUrl)}" rel="noopener noreferrer" target="_blank">Source on GitHub</a>`
    : "";
  const modelLabel = escapeHtml(options.model);
  const modeLabel = options.demoMode ? "Local Demo Stream" : "Cloudflare Workers AI";
  const siteUrl = (options.siteUrl || "").trim().replace(/\/+$/, "");
  const branded = siteUrl.length > 0;
  const title = branded
    ? "WorkerAI Kit: open-source streaming AI chat starter for Cloudflare Workers"
    : "WorkerAI Kit — Cloudflare Workers + AI Starter";
  const description =
    "Open-source MIT starter for streaming AI chat on Cloudflare Workers: Hono, Workers AI streaming, optional D1 storage, and per-client and global rate limits.";
  const canonicalHref = escapeHtml((demoSite ? salesUrl : siteUrl) + "/");
  const canonicalTags = `
  <link rel="canonical" href="${canonicalHref}" />`;
  const seoHead = branded
    ? `
  <meta name="description" content="${escapeHtml(description)}" />
${canonicalTags}
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${canonicalHref}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />`
    : demoSite
      ? canonicalTags
      : "";
  const githubHref = githubUrl ? escapeHtml(githubUrl) : "";
  const whatsInIt = branded
    ? `
    <section class="whats-in-it" id="whats-in-it">
      <h2>What's in it</h2>
      <h3>Free starter (MIT)</h3>
      <ul>
        <li>TypeScript with Hono on Cloudflare Workers.</li>
        <li>Workers AI streaming chat. The parser reads both stream formats: older models send {"response": "..."} chunks, newer ones send OpenAI-style {"choices":[{"delta":{"content":"..."}}]} chunks.</li>
        <li>Optional D1 database for storing conversations and messages.</li>
        <li>Rate limits: 5 chat requests per minute per client and 30 per minute across the whole deployment.</li>
        <li>Request caps: 4 KB body, 500-character messages, 256 reply tokens.</li>
        <li>DEMO_MODE returns a canned stream, so tests and local development don't need an AI binding.</li>
        <li>No build step: deploy with Wrangler.</li>
      </ul>
      <h3>WorkerAI Kit Pro ($99 one-time)</h3>
      <ul>
        <li>Magic-link auth with D1 sessions and CSRF protection.</li>
        <li>Stripe Checkout and signed Stripe webhooks, including full refunds and disputes.</li>
        <li>Workers AI, OpenAI-compatible and Anthropic providers, with per-user quotas.</li>
        <li>Email adapters: Resend, Postmark, or console output for development.</li>
        <li>Admin page.</li>
        <li>55 automated tests.</li>
      </ul>
      <p class="links">${githubHref ? `<a href="${githubHref}" rel="noopener noreferrer" target="_blank">Free starter on GitHub</a> · ` : ""}<a href="${checkoutHref}" rel="noopener noreferrer" target="_blank">Get the Pro kit ($99)</a></p>
    </section>
`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>${seoHead}
  <style>
    :root {
      --bg: #0b0f17;
      --surface: #131a26;
      --border: #233044;
      --text: #e6edf7;
      --muted: #93a4bd;
      --accent: #f97316;
      --accent-hover: #ea580c;
      --user-bg: #1e293b;
      --ai-bg: #111827;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container { max-width: 860px; margin: 0 auto; padding: 28px 18px 64px; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      border-bottom: 1px solid var(--border);
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .brand { font-weight: 700; font-size: 1.15rem; letter-spacing: -0.01em; }
    .badge {
      display: inline-block;
      font-size: 0.75rem;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--muted);
      margin-left: 8px;
    }
    .btn {
      display: inline-block;
      background: var(--accent);
      color: #fff;
      text-decoration: none;
      font-weight: 600;
      font-size: 0.9rem;
      padding: 9px 16px;
      border-radius: 8px;
      border: none;
      cursor: pointer;
    }
    .btn:hover { background: var(--accent-hover); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .hero h1 { font-size: 1.8rem; margin: 0 0 8px; letter-spacing: -0.02em; }
    .hero p { color: var(--muted); margin: 0 0 20px; max-width: 660px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      font-size: 0.85rem;
      color: var(--muted);
    }
    #messages {
      min-height: 280px;
      max-height: 440px;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .msg {
      padding: 11px 14px;
      border-radius: 10px;
      max-width: 85%;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 0.95rem;
    }
    .msg.user { align-self: flex-end; background: var(--user-bg); border: 1px solid var(--border); }
    .msg.assistant { align-self: flex-start; background: var(--ai-bg); border: 1px solid var(--border); }
    .composer {
      display: flex;
      gap: 10px;
      padding: 12px 16px;
      border-top: 1px solid var(--border);
      background: #0f1520;
    }
    .composer input {
      flex: 1;
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 0.95rem;
    }
    .composer input:focus { outline: 2px solid var(--accent); border-color: transparent; }
    .pro-callout {
      margin-top: 24px;
      padding: 18px 20px;
      border-radius: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .pro-callout h2 { margin: 0 0 4px; font-size: 1.05rem; }
    .pro-callout p { margin: 0; color: var(--muted); font-size: 0.9rem; max-width: 560px; }
    .whats-in-it {
      margin-top: 24px;
      padding: 18px 20px;
      border-radius: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 0.92rem;
    }
    .whats-in-it h2 { margin: 0 0 8px; font-size: 1.15rem; }
    .whats-in-it h3 { margin: 14px 0 6px; font-size: 0.98rem; }
    .whats-in-it ul { margin: 0; padding-left: 20px; color: var(--muted); }
    .whats-in-it li { margin: 3px 0; }
    .whats-in-it .links { margin: 14px 0 0; }
    .whats-in-it a { color: var(--accent); }
    footer { margin-top: 28px; color: var(--muted); font-size: 0.82rem; }
    footer a { color: var(--muted); }
    footer a:hover { color: var(--text); }${
      demoSite
        ? `
    .btn { background: #2dd4bf; color: #042f2e; }
    .btn:hover { background: #5eead4; }`
        : ""
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <span class="brand">WorkerAI Kit</span>
        <span class="badge">MIT Open-Core Starter</span>
      </div>
      <a class="btn" href="${checkoutHref}" rel="noopener noreferrer" target="_blank">Get Pro Kit ($99)</a>
    </header>

    <section class="hero">
      <h1>Cloudflare Workers + AI Streaming Starter</h1>
      <p>TypeScript, Hono, Workers AI SSE streaming, and D1 SQLite persistence with zero external backend dependencies.</p>
    </section>

    <section class="card" aria-label="Live AI Chat Demo">
      <div class="card-header">
        <span>Mode: <strong>${modeLabel}</strong></span>
        <span>Model: <code>${modelLabel}</code></span>
      </div>
      <div id="messages">
        <div class="msg assistant">Ask anything below to test Server-Sent Events streaming from this Cloudflare Worker.</div>
      </div>
      <form class="composer" id="chat-form">
        <input id="prompt" type="text" placeholder="Type a message (up to 500 characters)..." autocomplete="off" maxlength="500" required />
        <button class="btn" id="send-btn" type="submit">Send</button>
      </form>
    </section>

    <section class="pro-callout">
      <div>
        <h2>Need Auth, Billing, Quotas &amp; Admin?</h2>
        <p>WorkerAI Pro Kit ($99 one-time) adds D1 magic-link auth, Stripe Checkout and signed Stripe webhooks, KV rate limiting, per-user AI quotas, multi-provider streaming, transactional email, and an admin dashboard. Checkout is handled off-site by Stripe.</p>
      </div>
      <a class="btn" href="${checkoutHref}" rel="noopener noreferrer" target="_blank">Upgrade to Pro — $99</a>
    </section>

${whatsInIt}
    <footer>
      WorkerAI Kit · Free MIT starter · Support: <a href="mailto:${supportEmail}">${supportEmail}</a> · <a href="${checkoutHref}" rel="noopener noreferrer" target="_blank">Get the Pro kit ($99)</a>${githubLink}<br />
      Public demo: replies are limited to 500 characters per message and are rate limited. Checkout is handled off-site by Stripe.
    </footer>
  </div>

  <script>
    const form = document.getElementById("chat-form");
    const input = document.getElementById("prompt");
    const sendBtn = document.getElementById("send-btn");
    const messagesEl = document.getElementById("messages");
    let conversationId = null;

    function addBubble(role, text) {
      const div = document.createElement("div");
      div.className = "msg " + role;
      div.textContent = text;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return div;
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const message = input.value.trim();
      if (!message) return;

      input.value = "";
      sendBtn.disabled = true;
      addBubble("user", message);
      const aiBubble = addBubble("assistant", "");

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, conversationId }),
        });

        const nextConv = res.headers.get("X-Conversation-Id");
        if (nextConv) conversationId = nextConv;

        if (!res.ok || !res.body) {
          const errText = await res.text();
          let msg = errText || res.statusText;
          try { const j = JSON.parse(errText); if (j && j.error) msg = j.error; } catch {}
          aiBubble.textContent = "Error: " + msg;
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split("\\n\\n");
          buffer = chunks.pop() || "";

          for (const chunk of chunks) {
            const line = chunk.trim();
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload);
              if (parsed.token) {
                aiBubble.textContent += parsed.token;
                messagesEl.scrollTop = messagesEl.scrollHeight;
              } else if (parsed.error) {
                aiBubble.textContent = "Error: " + parsed.error;
              }
            } catch {}
          }
        }
      } catch (err) {
        aiBubble.textContent = "Network error: " + String(err);
      } finally {
        sendBtn.disabled = false;
        input.focus();
      }
    });
  </script>
</body>
</html>`;
}
