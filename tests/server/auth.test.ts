// @vitest-environment node
import { randomBytes } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { describe, expect, it } from "vitest";
import { createAuth } from "../../server/auth";
import { createApp } from "../../server/app";
import { requireInstructor } from "../../server/http";
import type { Deps } from "../../server/deps";

const SUPABASE_URL = "https://project.example.test";
const ISSUER = `${SUPABASE_URL}/auth/v1`;

async function signingKeys() {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256", use: "sig" } as JWK;
  return { privateKey, jwk };
}

const main = await signingKeys();
const auth = createAuth(SUPABASE_URL, createLocalJWKSet({ keys: [main.jwk] }));

function instructorToken(key: CryptoKey, options: { expired?: boolean } = {}, claims: Record<string, unknown> = {}) {
  const payload = { email: "teacher@example.test", is_anonymous: false, ...claims };
  const expiry = options.expired ? Math.floor(Date.now() / 1000) - 60 : "1h";
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setSubject("11111111-1111-4111-8111-111111111111")
    .setAudience("authenticated")
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(key);
}

function base64url(text: string): string {
  return Buffer.from(text).toString("base64url");
}

describe("instructor sign-in tokens", () => {
  it("accepts a valid token and returns the instructor's id", async () => {
    const token = await instructorToken(main.privateKey);
    expect(await auth.instructor(token)).toEqual({ id: "11111111-1111-4111-8111-111111111111" });
  });

  it("refuses an expired token", async () => {
    expect(await auth.instructor(await instructorToken(main.privateKey, { expired: true }))).toBeNull();
  });

  it("refuses a token signed with another key", async () => {
    const other = await signingKeys();
    expect(await auth.instructor(await instructorToken(other.privateKey))).toBeNull();
  });

  it("refuses a token from another issuer", async () => {
    const jwt = await new SignJWT({ email: "teacher@example.test" })
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setAudience("authenticated").setIssuer("https://elsewhere.example.test/auth/v1")
      .setExpirationTime("1h").sign(main.privateKey);
    expect(await auth.instructor(jwt)).toBeNull();
  });

  it("refuses a token for another audience", async () => {
    const jwt = await new SignJWT({ email: "teacher@example.test" })
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setAudience("anon").setIssuer(ISSUER)
      .setExpirationTime("1h").sign(main.privateKey);
    expect(await auth.instructor(jwt)).toBeNull();
  });

  it("refuses alg none, even with a well-formed payload", async () => {
    const payload = base64url(JSON.stringify({
      sub: "11111111-1111-4111-8111-111111111111", email: "teacher@example.test",
      aud: "authenticated", iss: ISSUER, exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    expect(await auth.instructor(`${base64url('{"alg":"none"}')}.${payload}.`)).toBeNull();
  });

  it("refuses a token signed with a shared secret (HS256 with the public key)", async () => {
    const secret = randomBytes(32);
    const jwt = await new SignJWT({ email: "teacher@example.test" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setAudience("authenticated").setIssuer(ISSUER)
      .setExpirationTime("1h").sign(secret);
    expect(await auth.instructor(jwt)).toBeNull();
  });

  it("refuses HS256 even when the key on offer is a shared secret", async () => {
    // A key store that hands out a symmetric key for any algorithm: only the algorithm allowlist stops the forgery.
    const secret = new TextEncoder().encode("a-shared-secret-of-at-least-32-bytes!!");
    const confused = createAuth(SUPABASE_URL, async () => secret);
    const jwt = await new SignJWT({ email: "teacher@example.test" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setAudience("authenticated").setIssuer(ISSUER)
      .setExpirationTime("1h").sign(secret);
    expect(await confused.instructor(jwt)).toBeNull();
  });

  it("refuses a token with no email, or an anonymous one", async () => {
    const noEmail = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setAudience("authenticated").setIssuer(ISSUER)
      .setExpirationTime("1h").sign(main.privateKey);
    expect(await auth.instructor(noEmail)).toBeNull();
    expect(await auth.instructor(await instructorToken(main.privateKey, {}, { is_anonymous: true }))).toBeNull();
  });

  it("refuses a student token and missing tokens", async () => {
    expect(await auth.instructor(randomBytes(32).toString("base64url"))).toBeNull();
    expect(await auth.instructor("")).toBeNull();
    expect(await auth.instructor("not-a-token")).toBeNull();
  });
});

describe("instructor routes", () => {
  function appWithGuard(): ReturnType<typeof createApp> {
    const deps = {
      db: { query: async () => [], tx: async <T>(w: (db: unknown) => Promise<T>) => w(null) },
      auth,
      engine: { explore: async () => { throw new Error("unused"); }, makeRound: async () => { throw new Error("unused"); }, healthy: async () => false },
      now: () => new Date(),
      config: { supabaseUrl: SUPABASE_URL, supabasePublishableKey: "pk", languages: ["js"], trustProxy: false, version: "test" },
    } as unknown as Deps;
    const app = createApp(deps);
    app.get("/api/guarded", requireInstructor(auth), (c) => c.json({ ok: true }));
    return app;
  }

  it("answers 401 sign_in with no token, and with a student's token", async () => {
    const app = appWithGuard();
    const none = await app.request("/api/guarded");
    expect(none.status).toBe(401);
    expect((await none.json()).error.code).toBe("sign_in");
    const student = await app.request("/api/guarded", { headers: { Authorization: `Bearer ${randomBytes(32).toString("base64url")}` } });
    expect(student.status).toBe(401);
    expect((await student.json()).error.code).toBe("sign_in");
  });

  it("lets a valid instructor token through", async () => {
    const app = appWithGuard();
    const token = await instructorToken(main.privateKey);
    const res = await app.request("/api/guarded", { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("never echoes the token it was sent in the reply", async () => {
    const app = appWithGuard();
    const token = randomBytes(32).toString("base64url");
    const res = await app.request("/api/guarded", { headers: { Authorization: `Bearer ${token}` } });
    expect(await res.text()).not.toContain(token);
  });
});
