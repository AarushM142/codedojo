import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const KEYS = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "TRUST_PROXY", "PORT"];
const root = process.cwd(); // npm test runs from the repository root

/** Exit code 0 means git ignores the path. Exit code 1 means it does not. */
function ignored(path: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", path], { cwd: root });
    return true;
  } catch (e) {
    if ((e as { status?: number }).status === 1) return false;
    throw e;
  }
}

describe("environment files (AC-0.6)", () => {
  it("git ignores .env and its variants, but not the example", () => {
    expect(ignored(".env")).toBe(true);
    expect(ignored(".env.local")).toBe(true);
    expect(ignored(".env.production")).toBe(true);
    expect(ignored(".env.example")).toBe(false);
  });

  it("the example lists every variable the server reads", () => {
    const lines = readFileSync(join(root, ".env.example"), "utf8").split(/\r?\n/);
    const names = lines.filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split("=")[0]);
    for (const key of KEYS) expect(names).toContain(key);
  });

  it("the example holds no values", () => {
    const lines = readFileSync(join(root, ".env.example"), "utf8").split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim() || line.startsWith("#")) continue;
      expect(line).toMatch(/^[A-Z_]+=$/);
    }
  });
});
