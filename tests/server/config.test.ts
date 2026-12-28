// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../server/app";
import type { Deps } from "../../server/deps";

function deps(): Deps {
  return {
    db: { query: async () => [], tx: async (work) => work(null as never) },
    auth: { instructor: async () => null },
    engine: { explore: async () => { throw new Error("unused"); }, makeRound: async () => { throw new Error("unused"); }, healthy: async () => true },
    now: () => new Date(),
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "pk", languages: ["js", "python"], trustProxy: false, version: "t" },
  };
}

describe("GET /api/config languages", () => {
  it("lists only js while server/python.ts is null", async () => {
    const res = await createApp(deps()).request("/api/config");
    expect((await res.json()).languages).toEqual(["js"]);
  });
});

describe("GET /api/config languages with Python on", () => {
  it("lists python too once server/python.ts is set", async () => {
    vi.resetModules();
    vi.doMock("../../server/python", () => ({ python: { script: "pyodide.js", readDir: "py" } }));
    const { createApp: createOn } = await import("../../server/app");
    const res = await createOn(deps()).request("/api/config");
    expect((await res.json()).languages).toEqual(["js", "python"]);
    vi.doUnmock("../../server/python");
  });
});
