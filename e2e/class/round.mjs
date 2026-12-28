// The student's round in the real app: hand in code, answer the questions, lose the connection, reload.
// Run `npm run build` first. It uses ports 4310 and 8787, so hold the lock in Desktop/.e2e-lock while it runs.
import { register } from "tsx/esm/api";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import pg from "pg";
import { ok, start } from "../lib.mjs";

register();
const { createApp } = await import("../../server/app.ts");
const { createDb } = await import("../../server/db.ts");
const { createBrowserRoles, migrate, newTestDb } = await import("../../tests/server/harness.ts");
const { direct } = await import("../../tests/engine/direct.ts");
const { makeRound, explore } = await import("../../src/engine/core.ts");
const { samples } = await import("../../src/samples.ts");

const API_PORT = 8787;
const APP_PORT = 4310;
const SHOTS = process.env.SHOTS ?? "C:/Users/Asus/Desktop/a10-shots";
mkdirSync(SHOTS, { recursive: true });
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

const sample = (name) => samples.find((s) => s.name === name);
const BUBBLE = sample("Bubble sort");
const EXAM = sample("Exam grade");
const BINARY = sample("Binary search");
const ADD = "function add(a, b) { return a + b; }";
const ADD_CALLS = ["add(1, 2)", "add(2, 3)"];
const SHORT_MARK = "\n// short round";

// 1. A UTF-8 database, migrated, with one class and its assignments.
const seed = await newTestDb();
const dbName = `round_e2e_${randomBytes(4).toString("hex")}`;
await seed.pool.query(`create database ${dbName} encoding 'UTF8' template template0`);
const dbUrl = seed.url.replace(/\/[^/]+$/, `/${dbName}`);
await seed.close();
const pool = new pg.Pool({ connectionString: dbUrl, max: 5 });
await createBrowserRoles(pool);
await migrate(pool);

const OPEN = "RNDX24";
const classId = (await pool.query(
  `insert into app.classes (owner_id, name, join_code) values (gen_random_uuid(), $1, $2) returning id`,
  ["Class RNDX24", OPEN],
)).rows[0].id;
const addAssignment = async (title, s, calls = s.calls, closesAt = null) => (await pool.query(
  `insert into app.assignments (class_id, title, lang, calls, closes_at) values ($1, $2, 'js', $3, $4) returning id`,
  [classId, title, calls, closesAt],
)).rows[0].id;
const FULL = await addAssignment("Full sums", BUBBLE);
const SHORT = await addAssignment("Short sums", BUBBLE);
const SIMPLE = await addAssignment("Too simple", { calls: ADD_CALLS }, ADD_CALLS);
const USED = await addAssignment("Used up", EXAM);
const CUT = await addAssignment("Cut answer", BINARY);
const RELOAD = await addAssignment("Reload", BUBBLE);
const CLOSED = await addAssignment("Closed sums", BUBBLE, BUBBLE.calls, new Date(Date.now() - 86_400_000));

// 2. The API. The engine runs the same questions as the browser tests use, in this process. The runner has its own tests.
// A test-only double makes a short round: code with the marker comment gets its first two questions.
const engine = {
  explore: (program) => explore(direct, program),
  makeRound: async (program, asked) => {
    const r = await makeRound(direct, program, asked);
    if (program.code.includes(SHORT_MARK.trim()) && r.kind === "full") return { kind: "short", questions: [r.questions[0], r.questions[1]] };
    return r;
  },
  healthy: async () => true,
};
const api = createApp({
  db: createDb(pool), auth: { instructor: async () => null }, engine, now: () => new Date(),
  config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "e2e" },
}, { log: () => {} });
const apiServer = serve({ fetch: api.fetch, port: API_PORT });

const { url, visitor, watch, end, problems } = await start(APP_PORT);
// Refused and failed replies are expected in some steps, and the browser logs their status line. Only those lines are set aside.
// The test's own cut connections show as net::ERR_FAILED, and the refusals as their status line.
const EXPECTED_STATUS = /Failed to load resource: (the server responded with a status of (403|404|409|422|500|503)|net::ERR_FAILED)/;
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
const alertText = (page) => page.locator('[role="alert"]').first().innerText();
const count = async (sql, values) => (await pool.query(sql, values)).rows[0].n;
const fill = (page, label, value) => page.getByLabel(label, { exact: true }).fill(value);

async function newPage(width = 1440) {
  const context = await visitor({ viewport: { width, height: 900 } });
  const page = watch(await context.newPage());
  return { context, page };
}

/** A new student joins the class on this browser. Each test student has its own rounds. */
async function joinAs(page, name) {
  await page.goto(`${url}#/join`);
  await page.getByRole("heading", { name: "Join your class" }).waitFor();
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", name);
  await page.getByLabel("Your name", { exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
}
const studentId = async (name) => (await pool.query(`select id from app.students where name = $1`, [name])).rows[0].id;

async function openAssignment(page, id) {
  await page.goto(`${url}#/class/${id}`);
}
async function handIn(page, code) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText(code);
  await page.getByRole("button", { name: "Hand in code" }).click();
}
/** The questions the server makes for this code, worked out with the same engine. */
async function questionsFor(code, calls, asked = []) {
  const r = await makeRound(direct, { lang: "js", code, calls }, asked);
  return r.kind === "none" ? [] : r.questions;
}
/** Answers each question on the page. The first `wrong` are answered wrongly. Every reveal is read before moving on. */
async function answerAll(page, questions, wrong = 0) {
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const picks = i < wrong ? [q.options.find((o) => !q.answer.includes(o.id)).id] : q.answer;
    for (const p of picks) await page.locator(".option").nth(q.options.findIndex((o) => o.id === p)).click();
    await page.getByRole("button", { name: "Lock in my prediction" }).click();
    await page.locator(".reveal").waitFor();
    await page.locator(".reveal button").click();
    // The next question is on the page before its options are picked, so a click cannot land on the last one.
    if (i + 1 < questions.length) await page.getByRole("heading", { name: questions[i + 1].prompt, exact: true }).waitFor();
  }
}

// --- A full round, three right, on a phone-sized and a desktop screen.
const FULL_QS = await questionsFor(BUBBLE.code, BUBBLE.calls);
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Full Student");
  await openAssignment(page, FULL);
  await handIn(page, BUBBLE.code);
  await page.getByRole("button", { name: "Start the clock" }).waitFor();
  await page.getByRole("button", { name: "Start the clock" }).click();
  await page.getByRole("heading", { name: FULL_QS[0].prompt }).waitFor();
  ok((await page.locator(".progress").innerText()).includes("Question 1 of 3"), "a full round says Question 1 of 3");
  await answerAll(page, FULL_QS, 0);
  await page.getByRole("heading", { name: "Round finished." }).waitFor();
  ok((await page.locator("main").innerText()).includes("You got 3 of 3 right."), "a finished round says how many were right, out of its size");
  ok((await page.locator("main").innerText()).includes("Your instructor can see your result."), "a finished round tells the student the instructor can see it");
  const n = await count(`select count(*)::int as n from app.answers a join app.rounds r on r.id = a.round_id where r.student_id = $1 and r.assignment_id = $2`, [await studentId("Full Student"), FULL]);
  ok(n === 3, "each of the three answers is stored once");
  await context.close();
}

// --- AC-3.7: the connection drops after the server has kept an answer. The answer is not lost and not counted twice.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Cut Student");
  await openAssignment(page, CUT);
  const questions = await questionsFor(BINARY.code, BINARY.calls);
  await handIn(page, BINARY.code);
  await page.getByRole("button", { name: "Start the clock" }).click();
  await page.getByRole("heading", { name: questions[0].prompt }).waitFor();
  let drops = 0;
  // Each read of the round from the server after a drop is counted.
  let reads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && /\/api\/rounds\/[^/]+$/.test(new URL(request.url()).pathname)) reads++;
  });
  // The server gets the answer, then the reply is lost on the way back. This happens twice, on the first question.
  await page.route("**/api/rounds/*/questions/*/answer", async (route) => {
    if (drops < 2) {
      drops++;
      await route.fetch();
      return route.abort();
    }
    return route.continue();
  });
  const q = questions[0];
  for (const p of q.answer) await page.locator(".option").nth(q.options.findIndex((o) => o.id === p)).click();
  await page.getByRole("button", { name: "Lock in my prediction" }).click();
  await page.locator('[role="alert"]', { hasText: "Connection lost" }).waitFor();
  ok((await alertText(page)).includes("Your answer is safe and will not be counted twice"), "a dropped connection says the answer is safe and will not be counted twice");
  await page.locator(".reveal").waitFor({ timeout: 20000 });
  await page.getByText("Connected again.", { exact: true }).waitFor();
  ok(true, "the page says when the connection is back");
  ok(drops >= 1 && reads >= drops, "after a dropped connection the page reads the round from the server before it sends anything");
  await page.unroute("**/api/rounds/*/questions/*/answer");
  await page.locator(".reveal button").click();
  await page.getByRole("heading", { name: questions[1].prompt, exact: true }).waitFor();
  await answerAll(page, questions.slice(1), 0);
  await page.getByRole("heading", { name: "Round finished." }).waitFor();
  ok((await page.locator("main").innerText()).includes("You got 3 of 3 right."), "the round finishes with the first answer counted once");
  const n = await count(`select count(*)::int as n from app.answers a join app.rounds r on r.id = a.round_id where r.student_id = $1 and r.assignment_id = $2`, [await studentId("Cut Student"), CUT]);
  ok(n === 3, "a dropped reply does not store a second answer");
  await context.close();
}

// --- AC-3.10: a round of 2 is labelled short and finishes out of 2.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Short Student");
  await openAssignment(page, SHORT);
  const code = BUBBLE.code + SHORT_MARK;
  const questions = (await questionsFor(BUBBLE.code, BUBBLE.calls)).slice(0, 2);
  await handIn(page, code);
  await page.getByRole("button", { name: "Start the clock" }).click();
  await page.getByRole("heading", { name: questions[0].prompt }).waitFor();
  ok((await page.locator("main").innerText()).includes("Your code is short, so this round has 2 questions."), "a short round says it has 2 questions");
  ok((await page.locator(".progress").innerText()).includes("Question 1 of 2"), "a short round counts out of 2");
  await answerAll(page, questions, 1);
  await page.getByRole("heading", { name: "Round finished." }).waitFor();
  ok((await page.locator("main").innerText()).includes("You got 1 of 2 right."), "a short round finishes out of 2");
  await context.close();
}

// --- AC-3.11 and AC-3.12: code too simple for questions is handed in, with the reason, and no round is shown.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Simple Student");
  await openAssignment(page, SIMPLE);
  await handIn(page, ADD);
  await page.getByRole("heading", { name: "Code handed in." }).waitFor();
  ok((await page.locator("main").innerText()).includes("It is too short to ask about, so your instructor will talk to you about it in person."), "too-simple code says it is handed in and why no questions come");
  ok((await count(`select count(*)::int as n from app.rounds r join app.students s on s.id = r.student_id where s.name = 'Simple Student' and r.status = 'too_simple'`, [])) === 1, "the handed-in code is kept as a round that was too simple");
  await context.close();
}

// --- AC-3.12: when the code has no new questions left, the page says so and gives the next step only.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Used Student");
  await openAssignment(page, USED);
  await handIn(page, EXAM.code);
  await page.getByRole("button", { name: "Start the clock" }).waitFor();
  // A second and third hand-in of the same code make rounds from the questions not yet used. The page is reloaded between them.
  await page.reload();
  await handIn(page, EXAM.code);
  await page.getByRole("button", { name: "Start the clock" }).waitFor();
  await page.reload();
  await handIn(page, EXAM.code);
  await page.getByRole("heading", { name: "Code handed in." }).waitFor();
  const text = await page.locator("main").innerText();
  ok(text.includes("There are no new questions left about this code. Ask your instructor what to do next."), "no new questions left says so, and what to do next");
  ok(!/add another call/i.test(text), "no new questions left never suggests adding a call");
  await context.close();
}

// --- Reload in the middle of a round: the round's questions are used up and the student hands in again.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Reload Student");
  await openAssignment(page, RELOAD);
  await handIn(page, BUBBLE.code);
  await page.getByRole("button", { name: "Start the clock" }).click();
  await page.getByRole("heading", { name: FULL_QS[0].prompt }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Hand in code" }).waitFor();
  ok((await page.locator(".progress").count()) === 0, "a reload leaves the round and shows the hand-in form again");
  await handIn(page, BUBBLE.code);
  await page.getByRole("button", { name: "Start the clock" }).waitFor();
  const statuses = (await pool.query(`select r.status from app.rounds r join app.students s on s.id = r.student_id where s.name = 'Reload Student' order by r.n`)).rows.map((r) => r.status);
  ok(statuses.join(",") === "left,ready", "the round left on reload is marked left, and a new round is ready");
  await context.close();
}

// --- Wrong input: an empty box cannot be handed in, and a closed assignment cannot be opened.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Empty Student");
  await openAssignment(page, FULL);
  await page.getByRole("button", { name: "Hand in code" }).waitFor();
  ok(await page.getByRole("button", { name: "Hand in code" }).isDisabled(), "an empty box cannot be handed in");
  ok((await page.locator(".fine").innerText()).includes("Write or paste your function first."), "an empty box says what to do");
  await openAssignment(page, CLOSED);
  await page.getByRole("heading", { name: "This assignment has closed." }).waitFor();
  ok(true, "a closed assignment says it has closed");
  await context.close();
}

// --- Wrong input: code that does not run gets a plain reason and the page stays usable.
{
  const { context, page } = await newPage(1440);
  await joinAs(page, "Broken Student");
  await openAssignment(page, FULL);
  await handIn(page, "function sum(xs) { return xs.reduce((a, b) => a + b, 0;");
  await page.locator('[role="alert"]').first().waitFor();
  const text = await alertText(page);
  ok(text === "Your code could not be run. Check it for a missing bracket, comma or quote, or a typo, then hand it in again.", "code that does not run gets a plain sentence about what to fix");
  ok(!/Unexpected|code\.ts/.test(text), "the parser's own text is not shown to the student");
  ok(await page.getByRole("button", { name: "Hand in code" }).isEnabled(), "after a refused hand-in the page can be used again");
  await context.close();
}

// --- The page's states at the phone, tablet and desktop widths.
for (const width of [375, 768, 1440]) {
  const { context, page } = await newPage(width);
  await joinAs(page, `Width ${width}`);
  // The first request is held for a moment, so the loading state can be seen. Later requests pass straight through.
  let slow = true;
  await page.route("**/api/me", async (route) => {
    if (slow) await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await openAssignment(page, FULL);
  await page.getByText("Loading your assignment...").waitFor();
  await shot(page, `round-${width}-loading`);
  slow = false;
  await page.getByRole("button", { name: "Hand in code" }).waitFor();
  await shot(page, `round-${width}-empty`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `no page scrolls sideways on the round page at ${width} pixels`);
  await page.route("**/api/me", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"server","message":"x"}}' }));
  await page.reload();
  await page.getByRole("heading", { name: "This assignment could not load." }).waitFor();
  await shot(page, `round-${width}-error`);
  await context.close();
}

const unexpected = problems.filter((line) => !EXPECTED_STATUS.test(line));
problems.splice(0, problems.length, ...unexpected);
apiServer.close();
await pool.end();
await end();
