// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../../server/app";
import { body, fail } from "../../server/http";
import type { Deps, Engine } from "../../server/deps";

const CONFIG = {
  supabaseUrl: "https://project.example.test",
  supabasePublishableKey: "sb_publishable_test",
  languages: ["js"] as const,
  trustProxy: false,
  version: "test-1",
};

function deps(opts: { database?: "ok" | "down"; runner?: boolean } = {}): Deps {
  const engine: Engine = {
    explore: async () => { throw new Error("unused"); },
    makeRound: async () => { throw new Error("unused"); },
    healthy: async () => opts.runner ?? true,
  };
  return {
    db: {
      query: async <T>() => {
        if (opts.database === "down") throw new Error("password authentication failed for postgres://app:hunter2@db.example.test");
        return [{ "?column?": 1 }] as T[];
      },
      tx: async (work) => work(null as never),
    },
    auth: { instructor: async () => null },
    engine,
    now: () => new Date("2026-12-28T12:00:00Z"),
    config: { ...CONFIG, languages: ["js"] } as Deps["config"],
  };
}

describe("GET /api/health", () => {
  it("reports ok with the database and the runner both up", async () => {
    const res = await createApp(deps()).request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, database: true, runner: true, version: "test-1" });
  });

  it("answers 503 and says which part is down when the database is down", async () => {
    const res = await createApp(deps({ database: "down" })).request("/api/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, database: false, runner: true, version: "test-1" });
  });

  it("answers 503 and says so when the runner is down", async () => {
    const res = await createApp(deps({ runner: false })).request("/api/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, database: true, runner: false, version: "test-1" });
  });

  it("never shows a connection string or a database message", async () => {
    const res = await createApp(deps({ database: "down" })).request("/api/health");
    const text = await res.text();
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("postgres://");
  });
});

describe("GET /api/config", () => {
  it("gives the public settings the browser needs, and no secret", async () => {
    const res = await createApp(deps()).request("/api/config");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      supabaseUrl: "https://project.example.test",
      supabasePublishableKey: "sb_publishable_test",
      languages: ["js"],
    });
  });
});

describe("errors every call can give", () => {
  function withRoutes() {
    const app = createApp(deps());
    const schema = z.object({ name: z.string() });
    app.post("/api/echo", async (c) => c.json(await body(schema)(c)));
    app.get("/api/refuse", () => { fail("not_found", "Not found."); });
    return app;
  }

  it("answers an unknown route with 404 not_found in the ApiError shape", async () => {
    const res = await createApp(deps()).request("/api/nothing-here");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("maps fail() to its status and the ApiError shape", async () => {
    const res = await withRoutes().request("/api/refuse");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
  });

  it("accepts a body that matches the schema", async () => {
    const res = await withRoutes().request("/api/echo", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ann" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "Ann" });
  });

  it("refuses bad JSON, wrong types and extra fields with 400 bad_request", async () => {
    const app = withRoutes();
    const send = (raw: string) => app.request("/api/echo", {
      method: "POST", headers: { "content-type": "application/json" }, body: raw,
    });
    for (const raw of ["{not json", JSON.stringify({ name: 3 }), JSON.stringify({ name: "a", extra: 1 })]) {
      const res = await send(raw);
      expect(res.status, raw).toBe(400);
      expect((await res.json()).error.code, raw).toBe("bad_request");
    }
  });

  it("refuses a body over 32 KB with 413 too_large", async () => {
    const big = JSON.stringify({ name: "x".repeat(40 * 1024) });
    const res = await withRoutes().request("/api/echo", {
      method: "POST", headers: { "content-type": "application/json" }, body: big,
    });
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("too_large");
  });

  it("refuses an over-size body even when it has no length header", async () => {
    const chunks = [new TextEncoder().encode(`{"name":"${"x".repeat(40 * 1024)}"}`)];
    const stream = new ReadableStream({ pull(controller) { const c = chunks.shift(); if (c) controller.enqueue(c); else controller.close(); } });
    const res = await withRoutes().request("/api/echo", {
      method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
  });

  it("sends the Content-Security-Policy of ARCHITECTURE.md, with the Supabase origin in connect-src", async () => {
    const res = await createApp(deps()).request("/api/health");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://project.example.test; " +
      "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
  });

  it("sends Strict-Transport-Security", async () => {
    const res = await createApp(deps()).request("/api/health");
    expect(res.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });

  it("sends X-Content-Type-Options: nosniff", async () => {
    const res = await createApp(deps()).request("/api/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("sends Referrer-Policy: no-referrer", async () => {
    const res = await createApp(deps()).request("/api/health");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("sends no X-Frame-Options, because frame-ancestors does that job", async () => {
    const res = await createApp(deps()).request("/api/health");
    expect(res.headers.get("x-frame-options")).toBeNull();
  });
});
