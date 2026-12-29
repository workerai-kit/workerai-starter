import { describe, expect, it } from "vitest";
import { createApp, siteOrigin, type Env } from "../src/index";

const DEMO = "https://workerai-demo.workerai-kit.workers.dev";
const demoEnv = {
  DEMO_MODE: "true",
  SITE_URL: DEMO,
  PRO_CHECKOUT_URL: "https://buy.stripe.com/example",
  GITHUB_REPO_URL: "https://github.com/example/repo",
} as Env;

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

describe("SEO routes", () => {
  it("GET /robots.txt allows all and points at the sitemap on the request origin when SITE_URL is unset", async () => {
    const res = await createApp().request("https://clone.example.workers.dev/robots.txt", {}, { DEMO_MODE: "true" } as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") || "").toContain("text/plain");
    const body = await res.text();
    expect(body).toContain("User-agent: *");
    expect(body).toContain("Allow: /");
    expect(body).toContain("Sitemap: https://clone.example.workers.dev/sitemap.xml");
    expect(body).not.toContain("Disallow: /\n");
  });

  it("GET /robots.txt uses SITE_URL when it is set", async () => {
    const res = await createApp().request("https://other-host.example/robots.txt", {}, demoEnv);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Sitemap: " + DEMO + "/sitemap.xml");
  });

  it("GET /sitemap.xml lists only the home URL", async () => {
    const res = await createApp().request("https://clone.example.workers.dev/sitemap.xml", {}, { DEMO_MODE: "true" } as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") || "").toContain("xml");
    const body = await res.text();
    expect(body).toContain("<urlset");
    expect(body.match(/<loc>/g)?.length).toBe(1);
    expect(body).toContain("<loc>https://clone.example.workers.dev/</loc>");

    const demo = await createApp().request("https://other-host.example/sitemap.xml", {}, demoEnv);
    expect(demo.status).toBe(200);
    expect(await demo.text()).toContain("<loc>" + DEMO + "/</loc>");
  });

  it("siteOrigin rejects non-http values", () => {
    expect(siteOrigin(undefined)).toBe("");
    expect(siteOrigin("")).toBe("");
    expect(siteOrigin("javascript:alert(1)")).toBe("");
    expect(siteOrigin("not a url")).toBe("");
    expect(siteOrigin(DEMO + "/")).toBe(DEMO);
  });
});

describe("Landing page SEO metadata and What's in it section", () => {
  it("without SITE_URL: plain page, no marketing section, no canonical or Open Graph URL", async () => {
    const res = await createApp().request("https://clone.example.workers.dev/", {}, {
      DEMO_MODE: "true",
      PRO_CHECKOUT_URL: "https://buy.stripe.com/example",
      GITHUB_REPO_URL: "https://github.com/example/repo",
    } as Env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>WorkerAI Kit — Cloudflare Workers + AI Starter</title>");
    expect(html).not.toContain('id="whats-in-it"');
    expect(html).not.toContain("What's in it");
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain("og:url");
    expect(html).not.toContain('name="description"');
  });

  it("with SITE_URL: SEO title, description, canonical, Open Graph/Twitter tags and the section", async () => {
    const res = await createApp().request(DEMO + "/", {}, demoEnv);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>WorkerAI Kit: open-source streaming AI chat starter for Cloudflare Workers</title>");
    const desc = html.match(/<meta name="description" content="([^"]*)"/);
    expect(desc).not.toBeNull();
    expect((desc as RegExpMatchArray)[1].length).toBeGreaterThanOrEqual(120);
    expect((desc as RegExpMatchArray)[1].length).toBeLessThanOrEqual(170);
    expect(html).toContain('<link rel="canonical" href="' + DEMO + '/" />');
    expect(html).toContain('<meta property="og:title"');
    expect(html).toContain('<meta property="og:description"');
    expect(html).toContain('<meta property="og:url" content="' + DEMO + '/" />');
    expect(html).toContain('<meta name="twitter:card" content="summary" />');
    expect(html).toContain('id="whats-in-it"');
    expect(html).toContain('href="https://github.com/example/repo"');
    expect(html).toContain('href="https://buy.stripe.com/example"');
    const section = html.slice(html.indexOf('id="whats-in-it"'), html.indexOf("<footer>"));
    for (const banned of [/production-grade/i, /hours/i, /testimonial/i, /limited time/i, /Oscarson/i]) {
      expect(section).not.toMatch(banned);
    }
  });

  it("with SITE_URL: the inline chat script still parses", async () => {
    const html = await (await createApp().request(DEMO + "/", {}, demoEnv)).text();
    const scripts = inlineScripts(html);
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    for (const src of scripts) {
      expect(() => new Function(src)).not.toThrow();
      expect(src).toContain('buffer.split("\\n\\n")');
    }
  });

  it("an invalid SITE_URL is ignored", async () => {
    const html = await (await createApp().request("/", {}, { DEMO_MODE: "true", SITE_URL: "javascript:alert(1)" } as Env)).text();
    expect(html).not.toContain('id="whats-in-it"');
    expect(html).not.toContain("javascript:");
  });
});
