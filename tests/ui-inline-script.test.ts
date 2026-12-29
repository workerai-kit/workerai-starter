import { describe, expect, it } from "vitest";
import { createApp, type Env } from "../src/index";

// Regression test for the chat UI bug: the page HTML lives in a TypeScript
// template literal, so a single backslash escape such as "\n" in the inline
// script is turned into a real newline when the page is rendered. That is a
// JavaScript SyntaxError and the whole chat script stops running in the browser.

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

function parseError(src: string): string | null {
  try {
    // Compiles the script the way a browser would parse a classic <script>.
    new Function(src);
    return null;
  } catch (err) {
    return String(err);
  }
}

describe("Served HTML pages: inline scripts parse in the browser", () => {
  it("GET / serves an inline chat script that parses", async () => {
    const app = createApp();
    const res = await app.request("/", {}, { DEMO_MODE: "true" } as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") || "").toContain("text/html");
    const html = await res.text();
    const scripts = inlineScripts(html);
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    for (const src of scripts) {
      expect(parseError(src)).toBeNull();
    }
  });

  it("GET / serves the SSE delimiter as the two-character escape \\n\\n", async () => {
    const app = createApp();
    const res = await app.request("/", {}, { DEMO_MODE: "true", GITHUB_REPO_URL: "https://github.com/example/repo" } as Env);
    const html = await res.text();
    const script = inlineScripts(html).join("\n");
    expect(script).toContain('buffer.split("\\n\\n")');
    expect(script).not.toMatch(/buffer\.split\("[\r\n]/);
  });

  it("detects a broken inline script (guards the guard)", () => {
    expect(parseError('const chunks = buffer.split("\n\n");')).not.toBeNull();
  });
});
