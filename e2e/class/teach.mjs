// The instructor pages in the real app: the built page, the API on port 8787 and a throwaway UTF-8 Postgres.
// Google is replaced by a stand-in on port 4321 that never talks to Google. Run `npm run build` first.
// It uses fixed ports, so hold the lock in Desktop/.e2e-lock while it runs.
import { register } from "tsx/esm/api";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { ok, start } from "../lib.mjs";

register();
const { createApp } = await import("../../server/app.ts");
const { createAuth } = await import("../../server/auth.ts");
const { createDb } = await import("../../server/db.ts");
const { explore, makeRound } = await import("../../src/engine/core.ts");
const { direct } = await import("../../tests/engine/direct.ts");
const { samples } = await import("../../src/samples.ts");
const { library } = await import("../../src/library/items/index.ts");
const SAMPLE = samples[0];
const { createBrowserRoles, migrate, newTestDb } = await import("../../tests/server/harness.ts");

const API_PORT = 8787;
const APP_PORT = 4320;
const AUTH_PORT = 4321;
const AUTH_URL = `http://127.0.0.1:${AUTH_PORT}`;
const SHOTS = process.env.SHOTS ?? "C:/Users/Asus/Desktop/a7-shots";
mkdirSync(SHOTS, { recursive: true });

// 1. A UTF-8 database, migrated.
const seed = await newTestDb();
const dbName = `teach_e2e_${randomBytes(4).toString("hex")}`;
await seed.pool.query(`create database ${dbName} encoding 'UTF8' template template0`);
const dbUrl = seed.url.replace(/\/[^/]+$/, `/${dbName}`);
await seed.close();
const pool = new pg.Pool({ connectionString: dbUrl, max: 5 });
await createBrowserRoles(pool);
await migrate(pool);

// 2. The stand-in for Supabase Auth with Google. It checks the PKCE verifier, so the app's exchange is really tested.
const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256", use: "sig" };
const userId = "6d2f0c1e-1b7a-4c55-9a51-2f0e7c3d9b10";
const pendingCodes = new Map();
let nextOutcome = "ok";
const challengeOf = (verifier) => createHash("sha256").update(verifier).digest("base64url");
const readJson = async (req) => { let text = ""; for await (const chunk of req) text += chunk; return text ? JSON.parse(text) : {}; };
const standIn = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, x-supabase-api-version");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const send = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  const url = new URL(req.url, AUTH_URL);
  try {
    if (req.method === "GET" && url.pathname === "/auth/v1/.well-known/jwks.json") return send(200, { keys: [jwk] });
    if (req.method === "POST" && url.pathname === "/auth/v1/logout") return res.writeHead(204).end();
    if (req.method === "POST" && url.pathname === "/stand-in/outcome") {
      const { outcome } = await readJson(req);
      nextOutcome = outcome;
      return send(200, { outcome });
    }
    if (req.method === "GET" && url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to") ?? "");
      const outcome = nextOutcome;
      nextOutcome = "ok";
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
        .setProtectedHeader({ alg: "ES256", kid: "test-key" })
        .setSubject(userId).setAudience("authenticated").setIssuer(`${AUTH_URL}/auth/v1`)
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
await new Promise((resolve) => standIn.listen(AUTH_PORT, "127.0.0.1", resolve));
const setOutcome = (outcome) => fetch(`${AUTH_URL}/stand-in/outcome`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome }) });

// 3. The API, in this process. Sign-in tokens are checked with the stand-in's public key, as the real API checks Supabase's.
const keys = createLocalJWKSet({ keys: [jwk] });
const engine = {
  explore: (program) => explore(direct, program),
  makeRound: (program, asked) => makeRound(direct, program, asked),
  healthy: async () => true,
};
const api = createApp({
  db: createDb(pool), auth: createAuth(AUTH_URL, keys), engine, now: () => new Date(),
  config: { supabaseUrl: AUTH_URL, supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "e2e" },
}, { log: () => {} });
const apiServer = serve({ fetch: api.fetch, port: API_PORT });

const { url, visitor, watch, end, problems } = await start(APP_PORT);
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
const alertText = (page) => page.locator('[role="alert"]').first().innerText();
const statusText = (page) => page.locator('[role="status"]').last().innerText();
const newPage = async (width = 1440) => {
  const context = await visitor({ viewport: { width, height: 900 } });
  return { context, page: watch(await context.newPage()) };
};
const signIn = async (page) => {
  await page.goto(`${url}#/teach`);
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await page.getByRole("heading", { name: "Your classes" }).waitFor({ timeout: 15000 });
};
const count = async (sql, values) => (await pool.query(sql, values)).rows[0].n;
// Every request the test cuts on purpose. Each one is logged by the browser as net::ERR_FAILED, and only those are set aside.
const cuts = [];
const cut = (route) => { cuts.push(route.request().url()); return route.abort(); };

// --- Sign in with Google (AC-1.1)
const { context: ctx1, page: p1 } = await newPage(1440);
await p1.goto(`${url}#/teach`);
await p1.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor();
ok((await p1.locator("p.lede").innerText()) === "Use your Google account. There is no password to remember.", "the sign-in page says to use Google, with no password");
await shot(p1, "teach-1440-signin");

await setOutcome("cancel");
await p1.getByRole("button", { name: "Sign in with Google" }).click();
await p1.getByText("Google sign-in did not finish. Try again.").waitFor({ timeout: 15000 });
ok((await alertText(p1)) === "Google sign-in did not finish. Try again.", "a cancelled Google sign-in says so and offers to try again");
ok(await p1.getByRole("button", { name: "Sign in with Google" }).isEnabled(), "after a cancelled sign-in the button works again");

await setOutcome("fail");
await p1.getByRole("button", { name: "Sign in with Google" }).click();
await p1.getByText("Google sign-in did not finish. Try again.").waitFor({ timeout: 15000 });
ok((await alertText(p1)) === "Google sign-in did not finish. Try again.", "a failed code exchange says the same and offers to try again");

// The return from Google lands on #/teach, with the code taken out of the address bar.
await setOutcome("ok");
await p1.getByRole("button", { name: "Sign in with Google" }).click();
await p1.getByRole("heading", { name: "Your classes" }).waitFor({ timeout: 15000 });
ok(new URL(p1.url()).hash.startsWith("#/teach") && !p1.url().includes("code="), "a good sign-in returns to #/teach and the code leaves the address bar");

// --- Classes: empty, then a wrong input, then create (AC-1.2)
await p1.getByText("Loading your classes...").waitFor({ state: "hidden", timeout: 15000 });
ok((await p1.getByText("You have no classes yet. Create one to get a join code for your students.").count()) === 1, "a new instructor sees the empty classes message");
await shot(p1, "teach-1440-empty");
await p1.getByRole("button", { name: "New class" }).click();
await p1.getByLabel("Class name", { exact: true }).fill("   ");
await p1.getByRole("button", { name: "Create class" }).click();
ok((await alertText(p1)) === "Type a class name first.", "an empty class name is refused in plain words");
await p1.getByLabel("Class name", { exact: true }).fill("Biology 101");
await p1.getByRole("button", { name: "Create class" }).click();
await p1.getByText("Class created. Share its join code with your students.").waitFor();
const joinCell = await p1.locator("tr", { hasText: "Biology 101" }).locator("code").innerText();
ok(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(joinCell), "the new class has a 6 character join code with no look-alikes");

// --- One class: rename, archive, replace the code (AC-1.2, AC-1.3)
await p1.locator("tr", { hasText: "Biology 101" }).getByRole("button", { name: "Open" }).click();
await p1.getByRole("heading", { name: "Biology 101" }).waitFor();
const oldCode = await p1.locator("code").first().innerText();
await p1.getByRole("button", { name: "Rename" }).click();
await p1.getByLabel("Class name", { exact: true }).fill("Biology 102");
await p1.getByRole("button", { name: "Save name" }).click();
await p1.getByRole("heading", { name: "Biology 102" }).waitFor();
ok(true, "a class can be renamed");

await p1.getByRole("button", { name: "Archive" }).click();
await p1.getByText("Class archived. Students cannot join it.").waitFor();
ok((await p1.locator("h1 .tag").innerText()) === "Archived", "an archived class is marked Archived");
await p1.getByRole("button", { name: "Restore" }).click();
await p1.getByText("Class restored.").waitFor();
ok((await p1.locator("h1 .tag").count()) === 0, "an archived class can be restored");

await p1.getByRole("button", { name: "Replace code" }).click();
ok((await p1.getByText("The old code stops working at once. Students who have not joined yet need the new code.").count()) === 1, "replacing the code asks first and says what happens");
await p1.getByRole("button", { name: "Replace code" }).last().click();
await p1.getByText("Join code replaced. The old code no longer works.").waitFor();
const newCode = await p1.locator("code").first().innerText();
ok(newCode !== oldCode, "the join code is replaced");
await p1.getByRole("button", { name: "Copy link" }).click();
ok((await p1.evaluate(() => navigator.clipboard.readText())).endsWith(`/#/join/${newCode}`), "Copy link copies the join link with the current code");
const oldJoin = await p1.evaluate(async (code) => (await fetch("/api/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ browser: "b-old", joinCode: code, name: "Ada" }) })).status, oldCode);
ok(oldJoin === 404, "the old join code stops working");

// --- Assignment form: calls that give no round are refused, then calls that give three rounds are saved (AC-1.4)
await p1.getByRole("button", { name: "New assignment" }).click();
await p1.getByRole("heading", { name: "New assignment" }).waitFor();
await p1.getByLabel("Title", { exact: true }).fill("Search");
await p1.getByLabel("Instructions", { exact: true }).fill("Write binary search.");
await p1.getByLabel("Model function (not saved)", { exact: true }).fill("function add(a, b) {\n  return a + b;\n}");
await p1.getByLabel("Example call 1", { exact: true }).fill("add(1, 2)");
await p1.getByLabel("Example call 2", { exact: true }).fill("add(2, 3)");
await p1.getByRole("button", { name: "Try it" }).click();
await p1.getByText("These calls give no full round of three questions.").waitFor({ timeout: 60000 });
ok((await alertText(p1)).startsWith("These calls give no full round of three questions. Add a call or change the function so it has more to ask about."), "calls that give no round are refused with a plain reason");
await shot(p1, "teach-1440-too-few");

await p1.getByLabel("Model function (not saved)", { exact: true }).fill(SAMPLE.code);
await p1.getByLabel("Example call 1", { exact: true }).fill(SAMPLE.calls[0]);
await p1.getByLabel("Example call 2", { exact: true }).fill(SAMPLE.calls[1]);
for (let i = 3; i <= 4; i++) {
  await p1.getByRole("button", { name: "Add a call" }).click();
  await p1.getByLabel(`Example call ${i}`, { exact: true }).fill(SAMPLE.calls[i - 1]);
}
await p1.getByRole("button", { name: "Try it" }).click();
await p1.getByText("full rounds of three questions").waitFor({ timeout: 60000 });
ok((await statusText(p1)).includes("Two are needed to open the assignment."), "Try it says how many full rounds the calls give");

// Five calls at most: "Add a call" is disabled at 5 and the page says so.
await p1.getByRole("button", { name: "Add a call" }).click();
ok(await p1.getByRole("button", { name: "Add a call" }).isDisabled(), "Add a call is disabled at 5 calls");
await p1.getByRole("button", { name: "Remove call" }).nth(4).click();
ok((await p1.getByLabel(/^Example call \d$/).count()) === 4, "a call can be removed again");

await p1.getByRole("button", { name: "Save assignment" }).click();
await p1.getByText("Saved. Students see it on their join page.").waitFor({ timeout: 60000 });
ok((await count("select count(*)::int as n from app.assignments")) === 1, "the assignment is saved once");

// Interrupted action: the network drops while the assignment is being saved.
await p1.route("**/api/assignments/**", cut);
await p1.getByLabel("Title", { exact: true }).fill("Sums again");
await p1.getByRole("button", { name: "Save assignment" }).click();
await p1.getByText("Cannot reach the server.").waitFor({ timeout: 15000 });
ok((await alertText(p1)).startsWith("Cannot reach the server."), "a dropped connection while saving says so");
await p1.unroute("**/api/assignments/**");

// --- Locked once a student has started (AC-1.6)
const classId = (await pool.query("select id from app.classes where name = 'Biology 102'")).rows[0].id;
const assignmentId = (await pool.query("select id from app.assignments where class_id = $1", [classId])).rows[0].id;
const studentId = (await pool.query("insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ada Lovelace', 'ada lovelace', $2) returning id", [classId, randomBytes(32).toString("hex")])).rows[0].id;
await pool.query(
  "insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size, finished_at) values ($1, $2, gen_random_uuid(), 1, 'too_simple', 'x', '[]', 0, null)",
  [assignmentId, studentId],
);
await p1.goto(`${url}#/teach/class/${classId}`);
await p1.getByRole("heading", { name: "Biology 102" }).waitFor();
await p1.locator("tr", { hasText: "Search" }).getByRole("link", { name: "Edit" }).click();
await p1.getByText("Students have started, so the calls and language cannot change.").waitFor();
ok(await p1.getByLabel("Example call 1", { exact: true }).isDisabled(), "after a student starts, the example calls cannot change, and the page says why");
await shot(p1, "teach-1440-locked");

// A new tab has no memory of the class: the edit page finds the assignment by itself and shows the lock.
const tab = watch(await ctx1.newPage());
await tab.goto(`${url}#/teach/assignment/${assignmentId}/edit`);
await tab.getByText("Students have started, so the calls and language cannot change.").waitFor({ timeout: 15000 });
ok((await tab.getByLabel("Title", { exact: true }).inputValue()) === "Search", "a new tab opens the edit page with the form and the lock");
await shot(tab, "teach-1440-edit-new-tab");
await tab.close();

// Changing the address to another assignment in the same tab opens that one, and Save changes only that one.
const bondsId = (await pool.query(
  "insert into app.assignments (class_id, title, instructions, lang, calls) values ($1, 'Bonds', '', 'js', '{\"bond(1)\",\"bond(2)\"}') returning id",
  [classId],
)).rows[0].id;
await p1.goto(`${url}#/teach/assignment/${bondsId}/edit`);
await p1.waitForFunction(() => document.querySelector("#a-title")?.value === "Bonds");
ok((await p1.getByText("Students have started, so the calls and language cannot change.").count()) === 0, "another assignment in the same tab opens with its own form, not the locked one");
await p1.getByLabel("Title", { exact: true }).fill("Bonds two");
await p1.getByRole("button", { name: "Save assignment" }).click();
await p1.getByText("Saved. Students see it on their join page.").waitFor({ timeout: 15000 });
ok((await pool.query("select title from app.assignments where id = $1", [bondsId])).rows[0].title === "Bonds two", "Save changes the assignment that is open");
ok((await pool.query("select title from app.assignments where id = $1", [assignmentId])).rows[0].title === "Search", "the other assignment keeps its title");
await pool.query("delete from app.assignments where id = $1", [bondsId]);

// --- Delete names what is lost, and asks first (AC-1.2)
await p1.goto(`${url}#/teach/class/${classId}`);
await p1.getByRole("heading", { name: "Biology 102" }).waitFor();
await p1.getByRole("button", { name: "Delete class" }).click();
await p1.getByText("Delete Biology 102? This removes 1 assignment, 1 student, 1 round, their code and their answers. This cannot be undone.").waitFor();
await p1.getByRole("button", { name: "Keep class" }).click();
ok((await count("select count(*)::int as n from app.classes")) === 1, "Keep class leaves the class in place");
await p1.getByRole("button", { name: "Delete class" }).click();
await p1.getByRole("button", { name: "Delete class" }).last().click();
await p1.getByRole("heading", { name: "Your classes" }).waitFor();
ok((await count("select count(*)::int as n from app.classes")) === 0, "a confirmed delete removes the class");

// --- Error and loading states on the class list, at three widths (AC-7.3 and G7)
for (const width of [375, 768, 1440]) {
  const { context, page } = await newPage(width);
  await page.goto(`${url}#/teach`);
  await page.getByRole("heading", { name: "Your classes" }).waitFor({ timeout: 15000 }).catch(async () => {
    await page.getByRole("button", { name: "Sign in with Google" }).click();
    await page.getByRole("heading", { name: "Your classes" }).waitFor({ timeout: 15000 });
  });
  await shot(page, `teach-${width}-empty`);
  await page.route("**/api/classes", cut);
  await page.reload();
  await page.getByText("Your classes did not load. Check your connection.").waitFor({ timeout: 15000 });
  await shot(page, `teach-${width}-error`);
  await page.unroute("**/api/classes");
  await page.route("**/api/classes", async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.reload();
  await page.getByText("Loading your classes...").waitFor({ timeout: 10000 });
  await shot(page, `teach-${width}-loading`);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  ok(!sideways, `the classes page does not scroll sideways at ${width} pixels`);
  await page.unroute("**/api/classes");
  await context.close();
}

// --- Start from the library: the picker is on a new form only, fills the fields, and asks before it replaces typed text
const LOOKS = "C:/Users/Asus/Desktop/codedojo-looks/picker";
mkdirSync(LOOKS, { recursive: true });
const bubble = library.find((item) => item.id === "bubble-sort-swaps");
const offered = library.filter((item) => item.lang === "js");
const TOPIC_LABELS = ["Loops", "Conditions", "Arrays", "Strings", "Objects", "Recursion", "Searching", "Sorting", "Numbers"];
{
  const { context, page } = await newPage(1440);
  await signIn(page);
  await page.getByRole("button", { name: "New class" }).click();
  await page.getByLabel("Class name", { exact: true }).fill("Sorting class");
  await page.getByRole("button", { name: "Create class" }).click();
  await page.locator("tr", { hasText: "Sorting class" }).getByRole("button", { name: "Open" }).click();
  await page.getByRole("heading", { name: "Sorting class" }).waitFor();
  const sortingId = (await pool.query("select id from app.classes where name = 'Sorting class'")).rows[0].id;
  await page.getByRole("button", { name: "New assignment" }).click();
  await page.getByRole("heading", { name: "New assignment" }).waitFor();

  // 1. The picker: a labelled select, Write my own first, one group per topic, the offered functions only.
  const picker = page.getByLabel("Start from the library (optional)", { exact: true });
  ok((await picker.evaluate((el) => el.tagName)) === "SELECT" && (await picker.inputValue()) === "", "the library picker is a labelled select and starts on Write my own");
  ok((await picker.locator("option").first().textContent()) === "Write my own", "the first choice in the library picker is Write my own");
  ok(JSON.stringify(await picker.locator("optgroup").evaluateAll((els) => els.map((e) => e.label))) === JSON.stringify(TOPIC_LABELS), "the library picker has one group per topic, in topic order");
  ok((await picker.locator("option[value]:not([value=''])").count()) === offered.length, "the library picker lists every function in an offered language");
  ok((await page.getByText("Fills in the form with a ready-made function. You can change anything.").count()) === 1, "a short line under the picker says what it does");

  // 3. Wrong input: a title is typed, so choosing a function asks first. "No" leaves everything, the select included.
  await page.getByLabel("Title", { exact: true }).fill("My own");
  let answer = "dismiss";
  const asked = [];
  page.on("dialog", async (dialog) => {
    asked.push(dialog.message());
    if (answer === "accept") await dialog.accept();
    else await dialog.dismiss();
  });
  await picker.selectOption(bubble.id);
  ok(asked.length === 1 && asked[0] === "Replace what you typed with this function?", "choosing a function asks before it replaces what was typed");
  ok((await picker.inputValue()) === "", "No keeps the picker on Write my own");
  ok((await page.getByLabel("Title", { exact: true }).inputValue()) === "My own", "No keeps the typed title");
  ok((await page.getByLabel("Model function (not saved)", { exact: true }).inputValue()) === "", "No leaves the model function as it was");
  ok((await page.getByLabel("Example call 1", { exact: true }).inputValue()) === "", "No leaves the example calls as they were");

  // 2. Nothing typed now: a function fills every field without a question. Language, calls, code and instructions are set.
  await page.getByLabel("Title", { exact: true }).fill("");
  asked.length = 0;
  await picker.selectOption(bubble.id);
  ok(asked.length === 0, "with nothing typed, a function is filled in without a question");
  ok((await page.getByLabel("Title", { exact: true }).inputValue()) === bubble.title, "choosing a function fills Title with its title");
  ok((await page.getByLabel("Language", { exact: true }).inputValue()) === bubble.lang, "choosing a function fills Language with its language");
  ok((await page.getByLabel("Instructions", { exact: true }).inputValue()) === `Write a function called bubbleSort. What it does: ${bubble.about}`, "choosing a function writes the instructions from its name and purpose");
  const filledCalls = await page.locator('input[id^="call-"]').evaluateAll((els) => els.map((e) => e.value));
  ok(JSON.stringify(filledCalls) === JSON.stringify(bubble.calls), "choosing a function fills the example calls with a copy of its calls");
  ok((await page.getByLabel("Model function (not saved)", { exact: true }).inputValue()) === bubble.code, "choosing a function fills the model function with its code");
  await page.screenshot({ path: join(LOOKS, "picker-1440-filled.png"), fullPage: true });

  // 3. Write my own: fields the function filled are emptied, a title the teacher edited is kept.
  await page.getByLabel("Title", { exact: true }).fill("My bubble sort");
  asked.length = 0;
  await picker.selectOption("");
  ok(asked.length === 0, "choosing Write my own asks nothing");
  ok((await page.getByLabel("Title", { exact: true }).inputValue()) === "My bubble sort", "Write my own keeps a title the teacher edited");
  ok((await page.getByLabel("Instructions", { exact: true }).inputValue()) === "", "Write my own empties the instructions the function filled in");
  ok(JSON.stringify(await page.locator('input[id^="call-"]').evaluateAll((els) => els.map((e) => e.value))) === JSON.stringify(["", ""]), "Write my own empties the example calls the function filled in");
  ok((await page.getByLabel("Model function (not saved)", { exact: true }).inputValue()) === "", "Write my own empties the model function the function filled in");
  ok((await picker.inputValue()) === "", "the picker is back on Write my own");

  // Errors clear when a function is chosen. The teacher accepts the replacement this time.
  await page.getByRole("button", { name: "Save assignment" }).click();
  ok((await page.getByRole("alert").count()) > 0, "saving the half-written form shows what to fix");
  answer = "accept";
  asked.length = 0;
  await picker.selectOption(bubble.id);
  ok(asked.length === 1, "a typed title asks again before a function replaces it");
  ok((await page.getByRole("alert").count()) === 0, "choosing a function clears the errors");
  ok((await page.getByLabel("Title", { exact: true }).inputValue()) === bubble.title, "Yes replaces the typed title with the function's title");
  answer = "dismiss";

  // 6. Saving sends the function's title, five calls and code as the model, in the same request as before.
  const posted = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/assignments"));
  await page.getByRole("button", { name: "Save assignment" }).click();
  const body = (await posted).postDataJSON();
  ok(body.title === bubble.title && JSON.stringify(body.calls) === JSON.stringify(bubble.calls) && body.model === bubble.code, "saving a function sends its title, its calls and its code as the model");
  await page.getByText("Saved. Students see it on their join page.").waitFor({ timeout: 60000 });
  const stored = (await pool.query("select * from app.assignments where title = $1", [bubble.title])).rows[0];
  ok(stored && !JSON.stringify(stored).includes(bubble.code), "the model function is not stored");

  // 4. The picker is for creating only: not after saving, and not on an edit page.
  ok((await picker.count()) === 0, "the picker is gone once the assignment is saved");
  const editTab = watch(await context.newPage());
  await editTab.goto(`${url}#/teach/assignment/${stored.id}/edit`);
  await editTab.getByRole("heading", { name: "Edit assignment" }).waitFor({ timeout: 15000 });
  ok((await editTab.getByLabel("Start from the library (optional)", { exact: true }).count()) === 0, "the picker is not shown on an edit page");
  const newTab = watch(await context.newPage());
  await newTab.goto(`${url}#/teach/class/${sortingId}/new`);
  await newTab.getByRole("heading", { name: "New assignment" }).waitFor({ timeout: 15000 });
  ok((await newTab.getByLabel("Start from the library (optional)", { exact: true }).count()) === 1, "a new assignment shows the picker");
  await context.close();

  // 7. At 375 pixels: no sideways scroll, and the picker works from the keyboard.
  const narrow = await newPage(375);
  await signIn(narrow.page);
  await narrow.page.goto(`${url}#/teach/class/${sortingId}/new`);
  await narrow.page.getByRole("heading", { name: "New assignment" }).waitFor();
  await narrow.page.getByLabel("Start from the library (optional)", { exact: true }).focus();
  await narrow.page.keyboard.press("ArrowDown");
  ok((await narrow.page.getByLabel("Title", { exact: true }).inputValue()) === offered[0].title, "the picker can be used from the keyboard");
  const sidewaysForm = await narrow.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  ok(!sidewaysForm, "the new assignment form does not scroll sideways at 375 pixels");
  await narrow.page.screenshot({ path: join(LOOKS, "picker-375-filled.png"), fullPage: true });
  await narrow.context.close();
}

// --- Return code: the student gets one, and joins from another browser (AC-2.3)
{
  const { context, page } = await newPage(1440);
  await signIn(page);
  await page.getByRole("button", { name: "New class" }).click();
  await page.getByLabel("Class name", { exact: true }).fill("Chemistry");
  await page.getByRole("button", { name: "Create class" }).click();
  await page.locator("tr", { hasText: "Chemistry" }).getByRole("button", { name: "Open" }).click();
  await page.getByRole("heading", { name: "Chemistry" }).waitFor();
  const chemCode = await page.locator("code").first().innerText();
  const chemId = (await pool.query("select id from app.classes where name = 'Chemistry'")).rows[0].id;
  await pool.query("insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ivy Return', 'ivy return', $2)", [chemId, randomBytes(32).toString("hex")]);
  await page.reload();
  await page.getByRole("heading", { name: "Chemistry" }).waitFor();
  await page.locator("tr", { hasText: "Ivy Return" }).getByRole("button", { name: "Make return code" }).click();
  await page.getByText("Valid for 10 minutes. It works once, on any device.").waitFor();
  const returnCode = await page.locator("tr", { hasText: "Ivy Return" }).locator("code").innerText();
  const { context: other, page: student } = await newPage(1440);
  await student.goto(`${url}#/join`);
  await student.getByRole("heading", { name: "Join your class" }).waitFor();
  await student.getByRole("button", { name: "I have a return code" }).click();
  await student.getByLabel("Return code", { exact: true }).fill(returnCode);
  await student.getByRole("button", { name: "Continue" }).click();
  await student.locator('[role="status"]').filter({ hasText: "You have joined" }).waitFor({ timeout: 15000 });
  ok(true, "a student joins with the return code from another browser");
  ok(chemCode.length === 6, "the Chemistry class has its join code");
  await other.close();
  await context.close();
}

// --- Screens for G7: sign-in, class page and assignment form at three widths, in their loading, empty and error states.
const chemistryId = (await pool.query("select id from app.classes where name = 'Chemistry'")).rows[0].id;
const atomsId = (await pool.query(
  "insert into app.assignments (class_id, title, instructions, lang, calls) values ($1, 'Atoms', '', 'js', '{\"atom(1)\",\"atom(2)\"}') returning id",
  [chemistryId],
)).rows[0].id;
for (const width of [375, 768, 1440]) {
  const { context, page } = await newPage(width);
  await page.goto(`${url}#/teach`);
  await page.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor();
  await shot(page, `teach-${width}-signin`);
  await setOutcome("cancel");
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await page.getByText("Google sign-in did not finish. Try again.").waitFor({ timeout: 15000 });
  await shot(page, `teach-${width}-signin-error`);
  await setOutcome("ok");
  await signIn(page);

  await page.goto(`${url}#/teach/class/${chemistryId}`);
  await page.getByRole("heading", { name: "Chemistry" }).waitFor();
  await shot(page, `teach-${width}-class`);
  await page.route("**/api/classes/**", async (route) => { await new Promise((r) => setTimeout(r, 2000)); await route.continue(); });
  await page.reload();
  await page.getByText("Loading the class...").waitFor({ timeout: 10000 });
  await shot(page, `teach-${width}-class-loading`);
  await page.getByRole("heading", { name: "Chemistry" }).waitFor({ timeout: 15000 });
  await page.unroute("**/api/classes/**");
  await page.route("**/api/classes/**", cut);
  await page.reload();
  await page.getByText("This class did not load. Try again.").waitFor({ timeout: 15000 });
  await shot(page, `teach-${width}-class-error`);
  await page.unroute("**/api/classes/**");

  await page.goto(`${url}#/teach/class/${chemistryId}/new`);
  await page.getByRole("heading", { name: "New assignment" }).waitFor();
  await shot(page, `teach-${width}-form-empty`);
  await page.goto(`${url}#/teach/assignment/${atomsId}/edit`);
  await page.route("**/api/classes", async (route) => { await new Promise((r) => setTimeout(r, 2000)); await route.continue(); });
  await page.reload();
  await page.getByText("Loading your assignment...").waitFor({ timeout: 10000 });
  await shot(page, `teach-${width}-form-loading`);
  await page.getByRole("heading", { name: "Edit assignment" }).waitFor({ timeout: 15000 });
  await page.unroute("**/api/classes");
  await page.route("**/api/classes", cut);
  await page.reload();
  await page.getByText("This assignment did not load. Try again.").waitFor({ timeout: 15000 });
  await shot(page, `teach-${width}-form-error`);
  await page.unroute("**/api/classes");
  await context.close();
}

// --- The class page links each assignment to its results board, and fits a phone.
{
  const { context, page } = await newPage(1440);
  await signIn(page);
  await page.goto(`${url}#/teach/class/${chemistryId}`);
  const link = page.getByRole("link", { name: "See results for Atoms" });
  await link.waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 375, height: 900 });
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the class page with See results does not scroll sideways at 375 pixels");
  await shot(page, "class-375-results-link");
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot(page, "class-1440-results-link");
  await link.click();
  await page.getByRole("heading", { name: "Atoms" }).waitFor({ timeout: 15000 });
  ok(new URL(page.url()).hash === `#/teach/assignment/${atomsId}`, "See results opens the board for that assignment");
  await context.close();
}

// --- Log out, in this browser only: once with a good connection, once with the connection lost.
for (const lost of [false, true]) {
  const when = lost ? "with the connection lost" : "with a connection";
  const { context, page } = await newPage(lost ? 375 : 1440);
  await signIn(page);
  await page.getByText("Loading your classes...").waitFor({ state: "hidden", timeout: 15000 });
  const button = page.locator("main").getByRole("button", { name: "Log out" });
  ok(await button.isVisible() && (!lost || (await button.boundingBox()).height >= 44), `${when}: Log out shows${lost ? ", at least 44 pixels high on a phone" : ""}`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${when}: the classes page does not scroll sideways`);
  await shot(page, `classes-signed-in-${lost ? 375 : 1440}`);
  if (lost) await page.route("**/auth/v1/logout*", cut);
  await button.click();
  await page.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor({ timeout: 15000 });
  ok((await statusText(page)) === "You are signed out.", `${when}: signing out says so`);
  ok((await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*auth-token$/.test(k)))).length === 0, `${when}: no session is left in the browser`);
  await page.goto(`${url}#/teach/class/${chemistryId}`);
  await page.waitForFunction(() => { const m = [...document.querySelectorAll("main")].find((e) => e.offsetParent); return m && m.innerText.trim() && !/Loading/.test(m.innerText); }, null, { timeout: 15000 });
  const words = await page.locator("main:visible").innerText();
  ok(!/Chemistry|Ivy Return|Atoms/.test(words) && /sign in/i.test(words), `${when}: a class address asks to sign in: ${words.replace(/\s+/g, " ").slice(0, 80)}`);
  await context.close();
}

// --- The menu for a teacher: Settings and Log out, Log in gone. It updates at once in a second tab, and works offline.
const menuShot = (page, name) => page.locator("header.top").screenshot({ path: join(SHOTS, `${name}.png`) });
{
  const { context, page } = await newPage(1440);
  await page.goto(url);
  await page.getByRole("heading").first().waitFor();
  const menu = page.locator("header.top nav");
  ok((await menu.getByRole("link", { name: "Log in", exact: true }).count()) === 1, "signed out, the menu offers Log in");
  await menuShot(page, "menu-1440-nobody-teach");
  await signIn(page);
  ok((await menu.getByRole("link", { name: "Log in", exact: true }).count()) === 0, "signed in, the menu no longer offers Log in");
  ok((await menu.getByRole("button", { name: "Log out" }).count()) === 1, "signed in, the menu offers Log out");
  await menu.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  ok((await menu.getByRole("link", { name: "Settings", exact: true }).getAttribute("aria-current")) === "page", "the Settings link is marked as the current page");
  await page.getByText("Signed in with Google as instructor@example.test.").waitFor({ timeout: 15000 });
  ok(true, "settings shows the Google email of the signed-in teacher");
  await shot(page, "settings-1440-teacher");
  await menuShot(page, "menu-1440-teacher");

  // A second tab in the same browser sees the change at once: the first tab's menu changes to Log in with no reload.
  const other = watch(await context.newPage());
  await other.goto(`${url}#/teach`);
  await other.getByRole("heading", { name: "Your classes" }).waitFor({ timeout: 15000 });
  await other.locator("header.top nav").getByRole("button", { name: "Log out" }).click();
  await other.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor({ timeout: 15000 });
  await menu.getByRole("link", { name: "Log in", exact: true }).waitFor({ timeout: 10000 });
  ok((await menu.getByRole("button", { name: "Log out" }).count()) === 0, "a sign-out in a second tab changes the first tab's menu at once");
  await other.close();
  await context.close();
}

const menuClassId = (await pool.query("select id from app.classes where name = 'Chemistry'")).rows[0].id;
// Log out from the menu on a class page: the page is cleared, the session is gone, and it works with no connection.
{
  const { context, page } = await newPage(1440);
  await signIn(page);
  await page.goto(`${url}#/teach/class/${menuClassId}`);
  await page.getByRole("heading", { name: "Chemistry" }).waitFor({ timeout: 15000 });
  // No connection: every call to the API and the sign-in service is cut, as the requests the test cuts on purpose.
  await page.route("**/api/**", cut);
  await page.route("**/auth/v1/**", cut);
  await page.locator("header.top nav").getByRole("button", { name: "Log out" }).click();
  await page.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor({ timeout: 15000 });
  ok((await statusText(page)) === "You are signed out.", "the menu's Log out says You are signed out. with no connection");
  ok(!(await page.locator("main").innerText()).includes("Chemistry"), "after the menu's Log out, no class is left on the page");
  ok((await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*auth-token$/.test(k)))).length === 0, "after the menu's Log out, no teacher session is left in the browser");
  ok((await page.locator("header.top nav").getByRole("link", { name: "Log in", exact: true }).count()) === 1, "after the menu's Log out, the menu offers Log in");
  await menuShot(page, "menu-1440-after-logout");
  await context.close();
}

// Log out after a fresh load of a class page, with the server and the sign-in service blocked: the page is cleared,
// the signed-out message shows, and it has keyboard focus.
{
  const { context, page } = await newPage(1440);
  await signIn(page);
  const fresh = watch(await context.newPage());
  await fresh.route("**/api/config", cut);
  await fresh.route("**/auth/v1/**", cut);
  await fresh.goto(`${url}#/teach/class/${menuClassId}`);
  const freshLogOut = fresh.locator("header.top nav").getByRole("button", { name: "Log out" });
  await freshLogOut.waitFor({ timeout: 15000 });
  await freshLogOut.click();
  await fresh.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor({ timeout: 15000 });
  ok((await statusText(fresh)) === "You are signed out.", "after a fresh load with no connection, Log out still says You are signed out.");
  ok((await fresh.evaluate(() => document.activeElement?.textContent)) === "You are signed out.", "the signed-out message has keyboard focus");
  ok(!(await fresh.locator("main").innerText()).includes("Chemistry"), "after a fresh-load Log out, no class is left on the page");
  ok((await fresh.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*auth-token$/.test(k)))).length === 0, "after a fresh-load Log out, no teacher session is left in the browser");
  await fresh.close();
  await context.close();
}

// The API refuses a session that still looks good in the browser. With the sign-in service cut off, the session is kept.
// When the sign-in service says that it is dead, the session is removed and the menu corrects itself with no reload.
{
  const { context, page } = await newPage(1440);
  await signIn(page);
  const stored = () => page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*auth-token$/.test(k)).length);
  const menuHas = (role, name) => page.locator("header.top nav").getByRole(role, { name, exact: true });
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*auth-token$/.test(k));
    const session = JSON.parse(localStorage.getItem(key));
    session.access_token = session.access_token.replace(/[^.]+$/, (signature) => signature.split("").reverse().join(""));
    localStorage.setItem(key, JSON.stringify(session));
  });
  await page.route("**/auth/v1/token**", cut);
  await page.goto(`${url}#/settings`);
  await page.reload();
  await page.goto(`${url}#/teach/class/${menuClassId}`);
  await page.getByRole("link", { name: "Go to sign in" }).waitFor({ timeout: 60000 });
  ok((await stored()) === 1 && (await menuHas("button", "Log out").count()) === 1, "a refused call keeps the session when the sign-in service cannot be reached");
  await page.unroute("**/auth/v1/token**", cut);
  await page.goto(`${url}#/settings`);
  // A fresh page: the Supabase client waits a minute after a failed refresh before it tries again.
  await page.reload();
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  await page.goto(`${url}#/teach/class/${menuClassId}`);
  await menuHas("link", "Log in").waitFor({ timeout: 15000 });
  ok((await stored()) === 0 && (await menuHas("button", "Log out").count()) === 0, "a session that the sign-in service says is dead is removed, and the menu offers Log in with no reload");
  await context.close();
}

// The teacher's menu and settings on a phone: everything fits, and each target is at least 44 pixels high.
{
  const { context, page } = await newPage(360);
  await signIn(page);
  const menu = page.locator("header.top nav");
  await menuShot(page, "menu-360-teacher");
  for (const width of [360, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${url}#/settings`);
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, `teacher settings fit at ${width}px with no sideways scroll`);
    const boxes = await menu.locator("a, button").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
    ok(boxes.every((b) => b.height >= 44 && b.x >= 0 && b.x + b.width <= width), `teacher menu targets are at least 44px high and inside ${width}px`);
    await shot(page, `settings-${width}-teacher`);
  }
  // Log out on the settings page: the signed-out message on #/teach has focus.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${url}#/settings`);
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  await page.locator("main").getByRole("button", { name: "Log out" }).click();
  await page.getByRole("heading", { name: "Sign in to Code Dojo" }).waitFor({ timeout: 15000 });
  ok((await page.evaluate(() => document.activeElement?.textContent)) === "You are signed out.", "Log out on the settings page leaves focus on the signed-out message");
  await context.close();
}

// Refusals the test causes on purpose: a failed exchange (400), a refused session (401) and an old join code (404). Requests the test cut on
// purpose show as net::ERR_FAILED, and only as many as `cuts` are set aside. Any other console error still fails the run.
const REFUSED = /the server responded with a status of (400|401|404) /;
const CUT = /Failed to load resource: net::ERR_FAILED/;
let cutLeft = cuts.length;
for (let i = problems.length - 1; i >= 0; i--) {
  if (REFUSED.test(problems[i])) { problems.splice(i, 1); continue; }
  if (CUT.test(problems[i]) && cutLeft > 0) { cutLeft -= 1; problems.splice(i, 1); }
}
await apiServer.close();
standIn.close();
await pool.end();
await end();
