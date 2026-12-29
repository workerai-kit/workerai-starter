import { describe, expect, it } from "vitest";
import { createApp, type Env } from "../src/index";

const DEMO = "https://workerai-demo.workerai-kit.workers.dev";
const SALES = "https://workerai.chacydigital.com";
const CHECKOUT = "https://buy.stripe.com/example";
const baseEnv = {
  DEMO_MODE: "true",
  SITE_URL: DEMO,
  PRO_CHECKOUT_URL: CHECKOUT,
  GITHUB_REPO_URL: "https://github.com/example/repo",
} as Env;
const salesEnv = { ...baseEnv, SALES_URL: SALES } as Env;

function inlineScripts(html: string): string[] {
  const out: string[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (/\bsrc\s*=/i.test(m[1])) continue;
    out.push(m[2]);
  }
  return out;
}

describe("SALES_URL (public demo only)", () => {
  it("without SALES_URL: Pro links go to checkout, buttons stay orange, no noindex header", async () => {
    const res = await createApp().request(DEMO + "/", {}, baseEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBeNull();
    const html = await res.text();
    expect(html.split('href="' + CHECKOUT + '"').length - 1).toBe(4);
    expect(html).not.toContain(SALES);
    expect(html).toContain("--accent: #f97316;");
    expect(html).not.toContain("#2dd4bf");
    expect(html).toContain('<link rel="canonical" href="' + DEMO + '/" />');
  });

  it("with SALES_URL: every Pro link goes to the sales page, not straight to checkout", async () => {
    const res = await createApp().request(DEMO + "/", {}, salesEnv);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.split('href="' + SALES + '"').length - 1).toBe(4);
    expect(html).not.toContain("buy.stripe.com");
    const header = html.slice(html.indexOf("<header>"), html.indexOf("</header>"));
    expect(header).toContain('class="btn" href="' + SALES + '"');
    const footer = html.slice(html.indexOf("<footer>"));
    expect(footer).toContain('href="' + SALES + '"');
    // The GitHub link is unchanged.
    expect(html).toContain('href="https://github.com/example/repo"');
  });

  it("with SALES_URL: buttons use the sales site teal with dark text", async () => {
    const html = await (await createApp().request(DEMO + "/", {}, salesEnv)).text();
    expect(html).toContain(".btn { background: #2dd4bf; color: #042f2e; }");
    expect(html).toContain(".btn:hover { background: #5eead4; }");
  });

  it("with SALES_URL: canonical and og:url point at the sales page, and the response is noindex", async () => {
    const res = await createApp().request(DEMO + "/", {}, salesEnv);
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="' + SALES + '/" />');
    expect(html).toContain('<meta property="og:url" content="' + SALES + '/" />');
    expect(html).not.toContain('rel="canonical" href="' + DEMO);
    expect(html).not.toContain('og:url" content="' + DEMO);
    // Still one canonical link.
    expect(html.match(/rel="canonical"/g)?.length).toBe(1);
  });

  it("with SALES_URL but without SITE_URL: canonical to the sales page is still emitted", async () => {
    const res = await createApp().request(DEMO + "/", {}, { DEMO_MODE: "true", SALES_URL: SALES } as Env);
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="' + SALES + '/" />');
  });

  it("with SALES_URL: sitemap.xml lists no URLs; robots.txt is unchanged", async () => {
    const sm = await createApp().request(DEMO + "/sitemap.xml", {}, salesEnv);
    expect(sm.status).toBe(200);
    const xml = await sm.text();
    expect(xml).toContain("<urlset");
    expect(xml).not.toContain("<loc>");
    const rb = await createApp().request(DEMO + "/robots.txt", {}, salesEnv);
    expect(rb.status).toBe(200);
    expect(await rb.text()).toContain("Sitemap: " + DEMO + "/sitemap.xml");
  });

  it("an invalid SALES_URL is ignored", async () => {
    const res = await createApp().request(DEMO + "/", {}, { ...baseEnv, SALES_URL: "javascript:alert(1)" } as Env);
    expect(res.headers.get("x-robots-tag")).toBeNull();
    const html = await res.text();
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="' + CHECKOUT + '"');
    expect(html).not.toContain("#2dd4bf");
  });

  it("with SALES_URL: the inline chat script still parses and keeps the SSE delimiter escape", async () => {
    const html = await (await createApp().request(DEMO + "/", {}, salesEnv)).text();
    const scripts = inlineScripts(html);
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    for (const src of scripts) {
      expect(() => new Function(src)).not.toThrow();
      expect(src).toContain('buffer.split("\\n\\n")');
    }
  });

  it("chat still streams with SALES_URL set", async () => {
    const res = await createApp().request(
      DEMO + "/api/chat",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Say hi" }) },
      salesEnv
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") || "").toContain("text/event-stream");
    expect(await res.text()).toContain("data:");
  });
});
