// Dev stack for the class area: a throwaway Postgres, a pretend Supabase Auth, the API and the app.
// Started by `npm run dev:server`. Nothing here talks to a real Supabase project.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { createServer as createViteServer } from "vite";

const root = resolve(import.meta.dirname, "../..");
const MIGRATION = readFileSync(join(root, "supabase/migrations/20261228160000_class_release.sql"), "utf8");

function freePort() {
  return new Promise((ok, fail) => {
    const probe = createNetServer();
    probe.on("error", fail);
    probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => ok(port)); });
  });
}

// 1. Postgres, with the migration applied. Nothing is kept when the script stops.
const dbPort = await freePort();
const postgres = new EmbeddedPostgres({
  databaseDir: mkdtempSync(join(tmpdir(), "codedojo-dev-pg-")), port: dbPort,
  user: "postgres", password: "postgres", authMethod: "password", persistent: false,
  onLog: () => {}, onError: () => {},
});
await postgres.initialise();
await postgres.start();
await postgres.createDatabase("codedojo");
const admin = new pg.Client({ connectionString: `postgres://postgres:postgres@127.0.0.1:${dbPort}/codedojo` });
await admin.connect();
await admin.query(MIGRATION);
await admin.end();

// 2. A pretend Supabase Auth with a stand-in for Google sign-in. It never talks to Google: /auth/v1/authorize
// sends the browser straight back with a code, and /auth/v1/token checks the PKCE verifier like Supabase does.
const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: "dev-key", alg: "ES256", use: "sig" };
const authPort = await freePort();
const authUrl = `http://127.0.0.1:${authPort}`;
const pendingCodes = new Map();
const userId = randomUUID();
// The next sign-in's outcome: "ok", "cancel" (Google sends access_denied) or "fail" (the code exchange is refused).
let nextOutcome = "ok";

async function readJson(req) {
  let text = "";
  for await (const chunk of req) text += chunk;
  return text ? JSON.parse(text) : {};
}
const challengeOf = (verifier) => createHash("sha256").update(verifier).digest("base64url");

const auth = createHttpServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, x-supabase-api-version");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const send = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body)); };
  const url = new URL(req.url, authUrl);
  try {
    if (req.method === "GET" && url.pathname === "/auth/v1/.well-known/jwks.json") return send(200, { keys: [jwk] });
    if (req.method === "POST" && url.pathname === "/stand-in/outcome") {
      const { outcome } = await readJson(req);
      if (!["ok", "cancel", "fail"].includes(outcome)) return send(400, { error: "bad outcome" });
      nextOutcome = outcome;
      return send(200, { outcome });
    }
    if (req.method === "GET" && url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to") ?? "");
      const outcome = nextOutcome;
      nextOutcome = "ok";
      // As GoTrue does, the answer goes in the query, before the # of a hash route: /?code=...#/teach.
      if (outcome === "cancel") { back.searchParams.set("error", "access_denied"); back.searchParams.set("error_description", "The user cancelled"); }
      else {
        const code = randomBytes(16).toString("hex");
        pendingCodes.set(code, { challenge: url.searchParams.get("code_challenge") ?? "", outcome });
        back.searchParams.set("code", code);
      }
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const { auth_code: code, code_verifier: verifier } = await readJson(req);
      const pending = pendingCodes.get(code);
      pendingCodes.delete(code);
      if (!pending || pending.outcome === "fail" || typeof verifier !== "string" || challengeOf(verifier) !== pending.challenge) {
        return send(400, { error: "invalid_grant", error_description: "Invalid authorization code." });
      }
      const email = "instructor@example.test";
      const access_token = await new SignJWT({ email, role: "authenticated", is_anonymous: false })
        .setProtectedHeader({ alg: "ES256", kid: "dev-key" })
        .setSubject(userId).setAudience("authenticated").setIssuer(`${authUrl}/auth/v1`)
        .setIssuedAt().setExpirationTime("1h").sign(privateKey);
      return send(200, {
        access_token, token_type: "bearer", expires_in: 3600, refresh_token: randomBytes(16).toString("hex"),
        user: { id: userId, aud: "authenticated", role: "authenticated", email },
      });
    }
    send(404, { error: "not found" });
  } catch {
    send(400, { error: "bad request" });
  }
});
await new Promise((ok) => auth.listen(authPort, "127.0.0.1", ok));

// 3. The API, through the same entry point the container runs.
process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${dbPort}/codedojo`;
process.env.SUPABASE_URL = authUrl;
process.env.SUPABASE_PUBLISHABLE_KEY = "dev-publishable-key";
process.env.PORT = process.env.PORT ?? "8787";
process.env.TRUST_PROXY = "0";
await import("../../server/main.ts");

// 4. The app, with /api passed on to the API by vite.config.ts.
const vite = await createViteServer({ root, server: { port: 5173 } });
await vite.listen();
console.log("Dev stack ready: app http://localhost:5173, API http://localhost:" + process.env.PORT);
