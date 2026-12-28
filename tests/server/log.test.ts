// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { fail } from "../../server/http";
import type { Deps } from "../../server/deps";

function deps(): Deps {
  return {
    db: { query: async () => [], tx: async (work) => work(null as never) },
    auth: { instructor: async () => null },
    engine: { explore: async () => { throw new Error("unused"); }, makeRound: async () => { throw new Error("unused"); }, healthy: async () => true },
    now: () => new Date(),
    config: { supabaseUrl: "https://p.example.test", supabasePublishableKey: "pk", languages: ["js"], trustProxy: false, version: "t" },
  };
}

describe("request log", () => {
  it("writes one line with method, route pattern, status, milliseconds and error code", async () => {
    const lines: string[] = [];
    const app = createApp(deps(), { log: (line) => lines.push(line) });
    app.get("/api/things/:id", () => { fail("not_found", "Not found."); });
    await app.request("/api/things/abc");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/GET \/api\/things\/:id 404 \d+ms not_found/);
  });

  it("never writes a body, a name, an address, a query or a header value", async () => {
    const lines: string[] = [];
    const app = createApp(deps(), { log: (line) => lines.push(line) });
    app.post("/api/things/:id", async (c) => c.json({ ok: true }));
    await app.request("/api/things/abc?secret=QUERY-SECRET", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer HEADER-SECRET", "x-forwarded-for": "203.0.113.9" },
      body: JSON.stringify({ name: "STUDENT-NAME", code: "function STUDENT-CODE() {}" }),
    });
    const text = lines.join("\n");
    for (const forbidden of ["QUERY-SECRET", "HEADER-SECRET", "203.0.113.9", "STUDENT-NAME", "STUDENT-CODE", "abc"]) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).toMatch(/POST \/api\/things\/:id 200 \d+ms/);
  });

  it("writes a line for a request that matches no route, with the path left out", async () => {
    const lines: string[] = [];
    const app = createApp(deps(), { log: (line) => lines.push(line) });
    await app.request("/api/no-such/12345?token=ABC");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/404 \d+ms not_found/);
    expect(lines[0]).not.toContain("12345");
    expect(lines[0]).not.toContain("ABC");
  });
});
