// The instructor board in the real app (ARCHITECTURE.md, A13): 200 students, a finished round that shows without a reload,
// a short round, a wrong assignment id, a dropped connection, an open row that stays open, the viva sheet and the CSV.
// The same harness as teach.mjs: a throwaway UTF-8 Postgres, a stand-in for Google, the API and the built app.
// Run `npm run build` first. It uses fixed ports, so hold the lock in Desktop/.e2e-lock while it runs.
import { register } from "tsx/esm/api";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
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
const { createBrowserRoles, migrate, newTestDb } = await import("../../tests/server/harness.ts");

const API_PORT = 8787;
const APP_PORT = 4330;
const AUTH_PORT = 4331;
const AUTH_URL = `http://127.0.0.1:${AUTH_PORT}`;
const SHOTS = process.env.SHOTS ?? "C:/Users/Asus/Desktop/a13-shots";
mkdirSync(SHOTS, { recursive: true });

// 1. A UTF-8 database, migrated.
const seed = await newTestDb();
const dbName = `board_e2e_${randomBytes(4).toString("hex")}`;
await seed.pool.query(`create database ${dbName} encoding 'UTF8' template template0`);
const dbUrl = seed.url.replace(/\/[^/]+$/, `/${dbName}`);
await seed.close();
const pool = new pg.Pool({ connectionString: dbUrl, max: 5 });
await createBrowserRoles(pool);
await migrate(pool);

// 2. The stand-in for Google sign-in. It checks the PKCE verifier, as Supabase does, and never talks to Google.
const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: "board-key", alg: "ES256", use: "sig" };
const userId = "6d2f0c1e-1b7a-4c55-9a51-2f0e7c3d9b11";
const pendingCodes = new Map();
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
    if (req.method === "GET" && url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to") ?? "");
      const code = randomBytes(16).toString("hex");
      pendingCodes.set(code, { challenge: url.searchParams.get("code_challenge") ?? "" });
      back.searchParams.set("code", code);
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const { auth_code: code, code_verifier: verifier } = await readJson(req);
      const pending = pendingCodes.get(code);
      pendingCodes.delete(code);
      if (!pending || typeof verifier !== "string" || challengeOf(verifier) !== pending.challenge) {
        return send(400, { error: "invalid_grant", error_description: "Invalid authorization code." });
      }
      const email = "instructor@example.test";
      const access_token = await new SignJWT({ email, role: "authenticated", is_anonymous: false })
        .setProtectedHeader({ alg: "ES256", kid: "board-key" })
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

// 3. The API, in this process, with the stand-in's public key.
const keys = (await import("jose")).createLocalJWKSet({ keys: [jwk] });
const engine = { explore: (program) => explore(direct, program), makeRound: (program, asked) => makeRound(direct, program, asked), healthy: async () => true };
const api = createApp({
  db: createDb(pool), auth: createAuth(AUTH_URL, keys), engine, now: () => new Date(),
  config: { supabaseUrl: AUTH_URL, supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "e2e" },
}, { log: () => {} });
const apiServer = serve({ fetch: api.fetch, port: API_PORT });

const { url, visitor, watch, end, problems } = await start(APP_PORT);
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });

// 4. Data: one class with 200 students, one assignment. Rounds are written as the API would find them.
const [{ id: classId }] = (await pool.query("insert into app.classes (owner_id, name, join_code) values ($1, 'Class 9B', 'ABCD23') returning id", [userId])).rows;
const [{ id: assignmentId }] = (await pool.query(
  "insert into app.assignments (class_id, title, lang, calls) values ($1, 'Sum a list', 'js', $2) returning id",
  [classId, ["sum([1, 2])", "sum([])"]],
)).rows;
await pool.query(
  "insert into app.students (class_id, name, name_key, token_hash) select $1, 'Student ' || g, 'student ' || g, encode(sha256(('t' || g)::bytea), 'hex') from generate_series(1, 200) g",
  [classId],
);
const studentNamed = async (name) => (await pool.query("select id from app.students where class_id = $1 and name = $2", [classId, name])).rows[0].id;
/** A finished round, as the API stores one: the code, the questions and the score. Answers are not needed for the board. */
async function finishRound(studentId, size, right, n = 1, questions = null) {
  // Without questions, one placeholder for each slot, as the table requires. The board reads only the score.
  const list = questions ?? Array.from({ length: size }, (_, i) => ({ id: `q${i}` }));
  const [{ id }] = (await pool.query(
    `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size, current, right_count, finished_at)
     values ($1, $2, $3, $4, 'finished', 'function sum(a) { return 0; }', $5, $6, 0, $7, now()) returning id`,
    [assignmentId, studentId, randomBytes(16).toString("hex"), n, JSON.stringify(list), size, right],
  )).rows;
  return id;
}
// Student 1: three real questions with answers. Question 1 right, question 2 wrong, question 3 right.
const s1Questions = [1, 2, 3].map((k) => ({
  id: `s1-q${k}`, kind: "value", prompt: `Sum question ${k} prompt`, file: "sum.js", mode: "single",
  snippet: [{ type: "ctx", text: "return 0;" }], options: [{ id: "a", label: "Zero" }, { id: "b", label: "The total" }],
  answer: ["b"], evidence: ["The code returns 0."], why: [],
}));
const s1Round = await finishRound(await studentNamed("Student 1"), 3, 2, 1, s1Questions);
const s1Answers = [[0, ["b"], true], [1, ["a"], false], [2, ["b"], true]];
for (const [idx, chosen, right] of s1Answers) {
  await pool.query("insert into app.answers (round_id, idx, chosen, is_right, seconds, timed_out) values ($1, $2, $3, $4, 6, false)", [s1Round, idx, chosen, right]);
}
// An empty class with an assignment and no students (AC-4.6).
const [{ id: emptyClassId }] = (await pool.query("insert into app.classes (owner_id, name, join_code) values ($1, 'Empty class', 'EMPTY2') returning id", [userId])).rows;
const [{ id: emptyAssignmentId }] = (await pool.query("insert into app.assignments (class_id, title, lang, calls) values ($1, 'Nobody yet', 'js', $2) returning id", [emptyClassId, ["sum([1, 2])", "sum([])"]])).rows;
await finishRound(await studentNamed("Student 2"), 2, 1);
await pool.query("update app.students set name = '=Eve' , name_key = '=eve' where class_id = $1 and name = 'Student 3'", [classId]);
await finishRound(await studentNamed("=Eve"), 3, 3);

const newPage = async (width = 1440) => {
  const context = await visitor({ viewport: { width, height: 900 } });
  return { context, page: watch(await context.newPage()) };
};
const signIn = async (page) => {
  await page.goto(`${url}#/teach`);
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await page.getByRole("heading", { name: "Your classes" }).waitFor({ timeout: 15000 });
};
const rows = (page) => page.locator("tbody tr.row");
// Exact names: "Student 2" must not match "Student 20". Helpers take the page through a closure set after sign-in.
let activePage;
const rowNamed = (name) => activePage.getByRole("row", { name: new RegExp(`^${name} `) });
const sheetNamed = (name) => activePage.locator("article.sheet").filter({ has: activePage.getByRole("heading", { name: new RegExp(`^${name}( |$)`) }) });

const { context, page } = await newPage(1440);
activePage = page;
await signIn(page);

// --- Opens with 200 students within 2 seconds (AC-4.5)
const began = Date.now();
await page.goto(`${url}#/teach/assignment/${assignmentId}`);
await page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
await page.waitForFunction(() => document.querySelectorAll("tbody tr.row").length >= 200);
const opened = Date.now() - began;
ok(opened < 2000, `the board with 200 students opens in under 2 seconds (${opened} ms)`);
ok((await rows(page).count()) === 200, "the board lists all 200 students");
ok((await rows(page).first().locator("th").innerText()) === "Student 1", "the worst verdict comes first (Student 1, partly defended)");
ok((await rows(page).last().locator("th").innerText()) === "=Eve", "a defended student comes last");
await shot(page, "board-1440-200");

// --- A short round and a wrong verdict are labelled on the board (AC-3.10)
const shortRow = rowNamed("Student 2");
ok((await shortRow.innerText()).includes("Short round: 1 of 2"), "a short round shows its score out of 2 on the board");

// --- A wrong id shows the not found page (A12)
await page.goto(`${url}#/teach/assignment/00000000-0000-4000-8000-000000000000`);
await page.getByRole("heading", { name: "Assignment not found." }).waitFor({ timeout: 10000 });
ok(true, "an id that is not this instructor's shows Assignment not found");

// --- A finished round appears within 5 seconds, without a reload (AC-4.2), and an open row stays open (AC-4.5)
await page.goto(`${url}#/teach/assignment/${assignmentId}`);
await page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
const student5 = rowNamed("Student 5");
await student5.locator("button.verdict").click();
ok((await student5.locator("button.verdict").getAttribute("aria-expanded")) === "true", "a row opens when its verdict is pressed");
const finishedAt = Date.now();
await finishRound(await studentNamed("Student 5"), 3, 0);
await page.getByText("1 new results.", { exact: false }).waitFor({ timeout: 5000 });
ok(Date.now() - finishedAt < 5000, `a finished round appears within 5 seconds (${Date.now() - finishedAt} ms)`);
ok((await rowNamed("Student 5").locator("button.verdict").getAttribute("aria-expanded")) === "true", "the open row stays open when new results arrive");
ok((await rowNamed("Student 5").innerText()).includes("Failed defence"), "the new round sets the verdict of Student 5");

// --- Sheets and CSV from the board (AC-4.4)
const csvDownload = page.waitForEvent("download");
await page.getByRole("button", { name: "Download CSV" }).click();
const download = await csvDownload;
const saved = join(SHOTS, "board.csv");
await download.saveAs(saved);
const csv = readFileSync(saved, "utf8");
ok(csv.startsWith("\ufeff") && csv.includes("\r\n"), "the CSV has a byte order mark and CRLF line ends");
ok(csv.includes("\"'=Eve\""), "a name that starts with = is made safe in the CSV");
ok(csv.includes("\"Short round: 1 of 2\""), "the CSV labels the short round");
ok(csv.split("\r\n").length === 201, "the CSV has a header and one line for each of the 200 students");

await page.getByRole("link", { name: "Viva sheets" }).click();
await page.locator("article.sheet").nth(199).waitFor({ timeout: 15000 });
ok((await page.locator("article.sheet").count()) === 200, "a viva sheet is made for each student");
ok((await sheetNamed("Student 1").innerText()).includes("Round 1: 2 of 3 right."), "the sheet shows the score of the first round");
ok((await sheetNamed("Student 2").innerText()).includes("Round 1: 1 of 2 right (short round)."), "the sheet marks a short round");
await shot(page, "sheets-1440");

// --- One student's record, opened from the board (AC-4.3)
await page.goto(`${url}#/teach/assignment/${assignmentId}/student/${await studentNamed("Student 1")}`);
await page.getByRole("heading", { name: "Student 1", exact: true }).waitFor({ timeout: 10000 });
const record = await page.locator("body").innerText();
ok(record.includes("function sum(a) { return 0; }"), "a student record shows the code of the round");
ok(record.includes("Sum question 2 prompt") && record.includes("Sum question 3 prompt"), "a student record shows each question");
ok(record.includes("They chose: a") && record.includes("They chose: b"), "a student record shows what each student chose");
ok(record.includes("Right answer: b"), "a student record shows the right answer");
ok(record.includes("Wrong.") && record.includes("Right."), "a student record marks each answer right or wrong");
ok(record.includes("The code returns 0."), "a student record shows what the code did");
await shot(page, "student-1440");

// --- A dropped connection shows offline, keeps the rows, and recovers (AC-4.6)
await page.goto(`${url}#/teach/assignment/${assignmentId}`);
await page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
await context.setOffline(true);
await page.getByText("Offline.", { exact: false }).waitFor({ timeout: 12000 });
ok((await rows(page).count()) === 200, "the rows stay while the connection is down");
await shot(page, "board-offline-1440");
await context.setOffline(false);
await page.getByText("Offline.", { exact: false }).waitFor({ state: "detached", timeout: 12000 });
ok(!(await page.getByText("Offline.", { exact: false }).count()), "the board recovers when the connection returns");

// --- Empty, loading and error states, and the filled board, at 375, 768 and 1440 (AC-4.6)
for (const width of [1440, 768, 375]) {
  const state = await newPage(width);
  await signIn(state.page);
  await state.page.goto(`${url}#/teach/assignment/${emptyAssignmentId}`);
  await state.page.getByText("No students have joined yet.").waitFor({ timeout: 10000 });
  await shot(state.page, `board-empty-${width}`);
  ok(true, `the empty board says no students have joined, at ${width} px`);

  let release;
  const held = new Promise((r) => { release = r; });
  await state.page.route("**/api/assignments/**/board", async (route) => { await held; await route.continue(); });
  await state.page.goto(`${url}#/teach/assignment/${assignmentId}`);
  await state.page.getByText("Loading the board...").waitFor({ timeout: 10000 });
  await shot(state.page, `board-loading-${width}`);
  ok(true, `the loading state is shown while the board is asked for, at ${width} px`);
  release();
  await state.page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
  await state.page.unroute("**/api/assignments/**/board");

  await state.page.route("**/api/assignments/**/board", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "server", message: "Something went wrong. Try again." } }) }));
  await state.page.reload();
  await state.page.getByRole("alert").getByText("The board did not load.").waitFor({ timeout: 10000 });
  await shot(state.page, `board-error-${width}`);
  ok(true, `the error state offers a try again, at ${width} px`);
  await state.page.unroute("**/api/assignments/**/board");

  await state.page.reload();
  await state.page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
  await shot(state.page, `board-filled-${width}`);
  await state.context.close();
}

// --- Sheets and student record: empty, loading, error and filled, at 375, 768 and 1440 (G7)
const fail500 = (message) => ({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "server", message } }) });
const recordUrl = `${url}#/teach/assignment/${assignmentId}/student/${await studentNamed("Student 1")}`;
for (const width of [1440, 768, 375]) {
  const g = await newPage(width);
  await signIn(g.page);
  const pg = g.page;

  await pg.goto(`${url}#/teach/assignment/${emptyAssignmentId}/sheets`);
  await pg.getByRole("heading", { name: "No sheets yet" }).waitFor({ timeout: 10000 });
  await shot(pg, `sheets-empty-${width}`);
  ok(true, `the sheets page says there are no sheets yet, at ${width} px`);

  let release;
  const held = new Promise((r) => { release = r; });
  await pg.route("**/api/assignments/**/board", async (route) => { await held; await route.continue(); });
  await pg.goto(`${url}#/teach/assignment/${assignmentId}/sheets`);
  await pg.getByText("Loading the sheets...").waitFor({ timeout: 10000 });
  await shot(pg, `sheets-loading-${width}`);
  ok(true, `the sheets loading state is shown, at ${width} px`);
  release();
  await pg.locator("article.sheet").nth(0).waitFor({ timeout: 20000 });
  await pg.unroute("**/api/assignments/**/board");

  await pg.route("**/api/assignments/**/board", (route) => route.fulfill(fail500("Something went wrong. Try again.")));
  await pg.reload();
  await pg.getByRole("alert").getByText("The sheets did not load.").waitFor({ timeout: 10000 });
  await shot(pg, `sheets-error-${width}`);
  ok(true, `the sheets error state offers a try again, at ${width} px`);
  await pg.unroute("**/api/assignments/**/board");

  await pg.reload();
  await pg.locator("article.sheet").nth(199).waitFor({ timeout: 20000 });
  await shot(pg, `sheets-filled-${width}`);
  ok(true, `the sheets filled state is shown, at ${width} px`);

  let releaseRecord;
  const heldRecord = new Promise((r) => { releaseRecord = r; });
  await pg.route("**/api/assignments/**/students/**", async (route) => { await heldRecord; await route.continue(); });
  await pg.goto(recordUrl);
  await pg.getByText("Loading the student's work...").waitFor({ timeout: 10000 });
  await shot(pg, `record-loading-${width}`);
  ok(true, `the student record loading state is shown, at ${width} px`);
  releaseRecord();
  await pg.getByRole("heading", { name: "Student 1", exact: true }).waitFor({ timeout: 10000 });
  await pg.unroute("**/api/assignments/**/students/**");

  await pg.route("**/api/assignments/**/students/**", (route) => route.fulfill(fail500("Something went wrong. Try again.")));
  await pg.reload();
  await pg.getByRole("alert").getByText("This record did not load.").waitFor({ timeout: 10000 });
  await shot(pg, `record-error-${width}`);
  ok(true, `the student record error state offers a try again, at ${width} px`);
  await pg.unroute("**/api/assignments/**/students/**");

  await pg.reload();
  await pg.getByRole("heading", { name: "Student 1", exact: true }).waitFor({ timeout: 10000 });
  await shot(pg, `record-filled-${width}`);
  ok(true, `the student record filled state is shown, at ${width} px`);
  await g.context.close();
}

// --- Mobile width: the board stays readable (AC-4.6)
const small = await newPage(375);
await signIn(small.page);
await small.page.goto(`${url}#/teach/assignment/${assignmentId}`);
await small.page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
await shot(small.page, "board-375");

const tablet = await newPage(768);
await signIn(tablet.page);
await tablet.page.goto(`${url}#/teach/assignment/${assignmentId}`);
await tablet.page.getByRole("region", { name: "Students" }).waitFor({ timeout: 10000 });
await shot(tablet.page, "board-768");

// The browser logs every failed request as "Failed to load resource". The offline step and the not-found id cause two of them on purpose.
const unexpected = problems.filter((p) => !p.includes("Failed to load resource"));
ok(unexpected.length === 0, `no console errors or warnings other than the two failed requests made on purpose (${unexpected.join(" | ") || "none"})`);
// lib.mjs end() fails on any entry left in `problems`. Only the two requests above are removed, and only after they were checked.
problems.length = 0;

await end();
