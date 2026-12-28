// Joining a class in the real app: the built page, the API on port 8787 and a throwaway UTF-8 Postgres.
// Run `npm run build` first. It uses port 8787, so hold the lock in Desktop/.e2e-lock while it runs.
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

const API_PORT = 8787;
const APP_PORT = 4310;
const SHOTS = process.env.SHOTS ?? join(tmpdir(), "codedojo-a8-shots");
mkdirSync(SHOTS, { recursive: true });
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// 1. A UTF-8 database (the shared test cluster may use a single-byte encoding), migrated and seeded.
const seed = await newTestDb();
const dbName = `join_e2e_${randomBytes(4).toString("hex")}`;
await seed.pool.query(`create database ${dbName} encoding 'UTF8' template template0`);
const dbUrl = seed.url.replace(/\/[^/]+$/, `/${dbName}`);
await seed.close();
const pool = new pg.Pool({ connectionString: dbUrl, max: 5 });
await createBrowserRoles(pool);
await migrate(pool);

const OPEN = "ABCDE2";
const ARCHIVED = "ARCHV2";
const EMPTY = "EMPTY2";
const REPLACED_OLD = "RPCD24";
const REPLACED_NEW = "RPTW68";
const MULTI_A = "PQRST2";
const MULTI_A_NEW = "HJKMN7";
const MULTI_B = "WXYZ36";
const RETURN = "K7M2P9QX4R";
const insertClass = async (code, archived = false) => (await pool.query(
  `insert into app.classes (owner_id, name, join_code, archived_at) values (gen_random_uuid(), $1, $2, $3) returning id`,
  [`Class ${code}`, code, archived ? new Date() : null],
)).rows[0].id;
const classId = await insertClass(OPEN);
await insertClass(ARCHIVED, true);
await insertClass(EMPTY);
await insertClass(REPLACED_OLD);
await insertClass(MULTI_A);
await insertClass(MULTI_B);
await pool.query(`insert into app.assignments (class_id, title, lang, calls) values ($1, 'Open sums', 'js', '{"sum([1, 2])","sum([])"}')`, [classId]);
await pool.query(
  `insert into app.assignments (class_id, title, lang, calls, closes_at) values ($1, 'Closed sums', 'js', '{"sum([1, 2])","sum([])"}', now() - interval '1 day')`,
  [classId],
);

// 2. The API, on its port. Vite passes /api there in development and in preview.
const engine = {
  explore: async () => { throw new Error("unused"); },
  makeRound: async () => { throw new Error("unused"); },
  healthy: async () => true,
};
const api = createApp({
  db: createDb(pool), auth: { instructor: async () => null }, engine, now: () => new Date(),
  config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "e2e" },
}, { log: () => {} });
const apiServer = serve({ fetch: api.fetch, port: API_PORT });

const { url, visitor, watch, end, problems } = await start(APP_PORT);
// Refused tries are expected replies, and the page shows each one as text. The browser also logs their status line, so only those lines are set aside.
const EXPECTED_REFUSAL = /Failed to load resource: the server responded with a status of (400|401|404|409|410|429)/;
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
const alertText = (page) => page.locator('[role="alert"]').first().innerText();
// The join's own status line. The class list below it may also be a status while it loads, so this names the line.
const statusText = (page) => page.locator('p[role="status"]', { hasText: "You have joined" }).first().innerText();
const count = async (sql, values) => (await pool.query(sql, values)).rows[0].n;

async function newPage(width = 1440, options = {}) {
  const context = await visitor({ viewport: { width, height: 900 }, ...options });
  // SLOW_ME=1 holds every class list back for 1.5 seconds, as a slow machine does, to show timing faults.
  if (process.env.SLOW_ME) {
    await context.route("**/api/me", async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
  }
  const page = watch(await context.newPage());
  return { context, page };
}
async function openJoin(page, path = "#/join") {
  await page.goto(`${url}${path}`);
  await page.getByRole("heading", { name: "Join your class" }).waitFor();
}
const fill = (page, label, value) => page.getByLabel(label, { exact: true }).fill(value);
const submit = (page) => page.getByRole("button", { name: /^(Join class|Joining\.\.\.|Continue)$/ }).click();

// --- The page as a student meets it.
{
  const { context, page } = await newPage(1440);
  await openJoin(page);
  const note = page.locator("div.storage");
  const noteBox = await note.boundingBox();
  const nameBox = await page.getByLabel("Your name", { exact: true }).boundingBox();
  ok(noteBox && nameBox && noteBox.y < nameBox.y, "the storage note is shown above the name field, before a name is typed");
  ok((await note.innerText()).includes("No email or password is asked."), "the note says no email or password is asked");
  const noteText = await note.innerText();
  const NOTE_LINES = [
    "your name, the class you joined, and when you joined",
    "the code you submit for each round",
    "each question with its correct answer, what you answered, the result and the times",
    "a scrambled copy of the token that keeps you signed in",
    "a scrambled copy of any return code, with when it expires and whether it was used",
    "while a wrong class code is counted: your browser id and your network address, for 10 minutes, then deleted",
    "your teacher's email is held by the sign-in service, not by Code Dojo",
  ];
  ok(noteText.startsWith("Code Dojo keeps these on its server:"), "the note opens with what the server keeps");
  ok((await note.locator("li").count()) === NOTE_LINES.length, "the note has exactly one item for each line the storage plan lists");
  for (const line of NOTE_LINES) ok(noteText.includes(line), `the note lists: ${line}`);
  ok(noteText.includes("This browser keeps: your sign-in token, your student id, your name, the class you joined (its name and id), the class code you joined with, and a random browser id."), "the note says what this browser keeps");
  ok(await page.getByRole("button", { name: "I have a return code" }).isVisible(), "the return-code link is shown");
  await shot(page, "join-1440-empty");

  // One wrong input: a code that is not a class.
  await fill(page, "Class code", "ZZZZ99");
  await fill(page, "Your name", "Ada Lovelace");
  await submit(page);
  await page.getByText("That code does not match a class. Check it with your instructor.").waitFor();
  ok((await alertText(page)) === "That code does not match a class. Check it with your instructor.", "a wrong code gets its own message");
  ok(await page.evaluate(() => document.activeElement?.getAttribute("role") === "alert"), "the error takes keyboard focus");
  await shot(page, "join-1440-wrong-code");

  // A name is needed for a new join.
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", "   ");
  await submit(page);
  ok((await alertText(page)) === "Type your name, then press Join class.", "an empty name is asked for in plain words");

  // An archived class.
  await fill(page, "Class code", ARCHIVED);
  await fill(page, "Your name", "Ada Lovelace");
  await submit(page);
  await page.getByText("This class is archived. Ask your instructor.").waitFor();
  ok(true, "an archived class gets its own message");

  // Joins with the keyboard alone: Enter in the name field submits.
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", "Ada Lovelace");
  await page.getByLabel("Your name", { exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  ok((await statusText(page)) === `You have joined Class ${OPEN}. You stay signed in as Ada Lovelace on this browser.`, "a join says the class and the name");
  const open = page.locator("a.ticket", { hasText: "Open sums" });
  ok((await open.getAttribute("href")).startsWith("#/class/"), "an open assignment is a link to its round");
  const closed = page.locator(".ticket[aria-disabled='true']", { hasText: "Closed sums" });
  ok((await closed.count()) === 1 && (await closed.innerText()).includes("Closed"), "a closed assignment is shown as Closed and is not a link");
  await shot(page, "join-1440-joined");
  await context.close();
}

// --- Two saved classes: the code of the first is replaced, and the student rejoins it with no name.
{
  const { context, page } = await newPage(1440);
  await openJoin(page, `#/join/${MULTI_A}`);
  await fill(page, "Your name", "Multi Ada");
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  await page.goto(url);
  await openJoin(page, `#/join/${MULTI_B}`);
  await fill(page, "Your name", "Multi Ada");
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  const studentsA = await count(`select count(*)::int as n from app.students s join app.classes c on c.id = s.class_id where c.join_code = $1 and s.name = 'Multi Ada'`, [MULTI_A]);
  await pool.query(`update app.classes set join_code = $1 where join_code = $2`, [MULTI_A_NEW, MULTI_A]);
  await page.goto(url);
  await openJoin(page, `#/join/${MULTI_A_NEW}`);
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  const studentsAfter = await count(`select count(*)::int as n from app.students s join app.classes c on c.id = s.class_id where c.join_code = $1 and s.name = 'Multi Ada'`, [MULTI_A_NEW]);
  ok(studentsA === 1 && studentsAfter === 1 && (await statusText(page)).includes("You stay signed in as Multi Ada"), "with two saved classes, a replaced code rejoins the right class with no name, as the same student");

  // A wrong code costs exactly one wrong try, however many classes are saved.
  const missesBefore = await count(`select count(*)::int as n from app.join_misses`);
  await page.goto(url);
  await openJoin(page, "#/join/NOPE99");
  await submit(page);
  await page.getByText("That code does not match a class. Check it with your instructor.").waitFor();
  const missesAfter = await count(`select count(*)::int as n from app.join_misses`);
  ok(missesAfter - missesBefore === 2, "one wrong code with saved classes records exactly one wrong try (a browser row and an address row)");
  await context.close();
}

// --- The instructor replaces the class code: the same browser joins with the new code and keeps its student.
{
  const { context, page } = await newPage(1440);
  await openJoin(page, `#/join/${REPLACED_OLD}`);
  await fill(page, "Your name", "Ivy Replace");
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  const before = await count(`select count(*)::int as n from app.students where name = 'Ivy Replace'`);
  await pool.query(`update app.classes set join_code = $1 where join_code = $2`, [REPLACED_NEW, REPLACED_OLD]);
  await page.goto(url);
  await openJoin(page, `#/join/${REPLACED_NEW}`);
  await fill(page, "Your name", "Ivy Replace");
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  const after = await count(`select count(*)::int as n from app.students where name = 'Ivy Replace'`);
  ok(before === 1 && after === 1 && (await statusText(page)).includes("You stay signed in as Ivy Replace"), "after a code change, the same browser continues as the same student with the new code");
  await context.close();
}

// --- The page's states at the phone and tablet widths: empty, then loading while the join is sent.
for (const width of [375, 768, 1440]) {
  const { context, page } = await newPage(width);
  await openJoin(page);
  await shot(page, `join-${width}-empty`);
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", `Width ${width}`);
  await page.route("**/api/join", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await submit(page);
  await page.getByRole("button", { name: "Joining..." }).waitFor();
  await shot(page, `join-${width}-loading`);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  await shot(page, `join-${width}-joined`);
  await page.unroute("**/api/join");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `no page scrolls sideways at ${width} pixels`);
  await context.close();
}

// --- The same browser comes back: the same student, and no name is asked.
const grace = await newPage(1440);
await openJoin(grace.page);
await fill(grace.page, "Class code", OPEN);
await fill(grace.page, "Your name", "Grace Hopper");
await submit(grace.page);
await grace.page.getByRole("heading", { name: "Your assignments" }).waitFor();
const recordsBefore = await count(`select count(*)::int as n from app.students where name = 'Grace Hopper'`);
await grace.page.reload();
await openJoin(grace.page, `#/join/${OPEN}`);
await fill(grace.page, "Class code", OPEN);
await submit(grace.page);
await grace.page.getByRole("heading", { name: "Your assignments" }).waitFor();
const recordsAfter = await count(`select count(*)::int as n from app.students where name = 'Grace Hopper'`);
ok(recordsBefore === 1 && recordsAfter === 1, "coming back in the same browser continues as the same student, with no second record");
ok((await statusText(grace.page)).includes("You stay signed in as Grace Hopper"), "the return visit says who is signed in");
await grace.page.goto(`${url}#/class`);
await grace.page.getByRole("heading", { name: `Class ${OPEN}` }).waitFor();
await grace.page.locator("a.ticket", { hasText: "Open sums" }).waitFor();
ok(true, "the class page lists the open assignments for this browser");

// --- Another browser cannot take a used name.
{
  const { context, page } = await newPage(768);
  await openJoin(page);
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", "grace  hopper");
  await submit(page);
  await page.getByText("That name is already used in this class. Ask your instructor for a return code.").waitFor();
  ok(true, "a name already used in the class is refused with advice");
  await shot(page, "join-768-name-taken");
  await context.close();
}

// --- A dropped connection, then the same button again.
{
  const { context, page } = await newPage(375, { isMobile: true, hasTouch: true });
  const logged = problems.length;
  await page.route("**/api/join", (route) => route.abort());
  await openJoin(page);
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", "Katherine Johnson");
  await submit(page);
  await page.getByText("We could not reach the server. Press Join class again. If it then says your name is taken, ask your instructor for a return code.").waitFor();
  ok((await page.getByLabel("Your name", { exact: true }).inputValue()) === "Katherine Johnson", "a dropped connection keeps the name typed");
  // The browser logs the request we aborted on purpose. Only that line is set aside.
  for (let i = problems.length - 1; i >= logged; i--) if (problems[i].includes("net::ERR_FAILED")) problems.splice(i, 1);
  await shot(page, "join-375-offline");
  await page.unroute("**/api/join");
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  ok(true, "pressing Join class again once the connection is back joins the class");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "no page scrolls sideways at 375 pixels");
  await shot(page, "join-375-joined");
  await context.close();
}

// --- A return code signs the student back in, and the old device's token stops working.
{
  const studentId = (await pool.query(`select id from app.students where name = 'Grace Hopper'`)).rows[0].id;
  await pool.query(
    `insert into app.return_codes (student_id, code_hash, expires_at) values ($1, $2, now() + interval '10 minutes')`,
    [studentId, sha256(RETURN)],
  );
  const { context, page } = await newPage(1440);
  await openJoin(page);
  await page.getByRole("button", { name: "I have a return code" }).click();
  await fill(page, "Return code", RETURN.toLowerCase());
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  ok((await statusText(page)).includes("You stay signed in as Grace Hopper"), "a return code signs the student back in on this browser");
  // The class page loads its list once per visit, so the old device reloads it.
  await grace.page.reload();
  await grace.page.getByText("Join the class again to continue.").waitFor();
  ok(true, "the old device asks for the class again once a return code has been used");
  await context.close();
}

// --- No class saved yet, then a saved sign-in that the server refuses.
{
  const { context, page } = await newPage(1440);
  await page.goto(`${url}#/class`);
  await page.getByRole("heading", { name: "No class yet" }).waitFor();
  ok(true, "the class page with no class joined says so");
  await shot(page, "class-1440-empty");
  await page.evaluate((token) => {
    localStorage.setItem("code-dojo.class.v1", JSON.stringify({
      current: "00000000-0000-4000-8000-000000000001",
      classes: [{ classId: "00000000-0000-4000-8000-000000000001", className: "Class ABCDE2", studentId: "00000000-0000-4000-8000-000000000002", name: "Old", code: "ABCDE2", token }],
    }));
  }, randomBytes(32).toString("base64url"));
  await openJoin(page, `#/join/${OPEN}`);
  await submit(page);
  await page.getByText("Your saved sign-in for this class no longer works. Type your name to join again.").waitFor();
  ok(true, "a saved sign-in the server refuses is dropped, and the student is asked for a name");
  await context.close();
}

// --- Too many wrong tries from one browser.
{
  const { context, page } = await newPage(1440);
  await openJoin(page);
  for (let i = 0; i < 10; i++) {
    await fill(page, "Class code", `NOPE0${i}`);
    await fill(page, "Your name", "Guesser");
    await submit(page);
    await page.getByText("That code does not match a class. Check it with your instructor.").waitFor();
  }
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", "Guesser");
  await submit(page);
  await page.getByText("Too many tries. Wait 10 minutes, then try again.").waitFor();
  ok(true, "after 10 wrong tries from one browser, the right code is refused with a plain message");
  await shot(page, "join-1440-too-many");
  await context.close();
}

// --- The join page's error state at the tablet and desktop widths.
for (const width of [768, 1440]) {
  const { context, page } = await newPage(width);
  const logged = problems.length;
  await page.route("**/api/join", (route) => route.abort());
  await openJoin(page);
  await fill(page, "Class code", OPEN);
  await fill(page, "Your name", `Error ${width}`);
  await submit(page);
  await page.getByText("We could not reach the server.", { exact: false }).waitFor();
  await shot(page, `join-${width}-error`);
  for (let i = problems.length - 1; i >= logged; i--) if (problems[i].includes("net::ERR_FAILED")) problems.splice(i, 1);
  await context.close();
}

// --- The class home at each width: error, loading, then empty (a class with no assignments yet).
for (const width of [375, 768, 1440]) {
  const { context, page } = await newPage(width);
  await openJoin(page);
  await fill(page, "Class code", EMPTY);
  await fill(page, "Your name", `Class ${width}`);
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  const logged = problems.length;
  await page.route("**/api/me", (route) => route.abort());
  await page.goto(`${url}#/class`);
  await page.getByText("Your assignments did not load. Check your connection.").waitFor();
  await shot(page, `class-${width}-error`);
  for (let i = problems.length - 1; i >= logged; i--) if (problems[i].includes("net::ERR_FAILED")) problems.splice(i, 1);
  await page.unroute("**/api/me");
  await page.route("**/api/me", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.reload();
  await page.getByText("Loading your assignments...").waitFor();
  await shot(page, `class-${width}-loading`);
  await page.getByText("No assignments are open yet.").waitFor();
  await page.unroute("**/api/me");
  await shot(page, `class-${width}-empty`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `no page scrolls sideways on the class page at ${width} pixels`);
  await context.close();
}

// --- Settings for a student: the name and class, and leaving this browser. Cancel changes nothing. Leaving deletes this
// browser's sign-in only, the same name then needs a return code, and a return code brings the student back.
const LEAVER_RETURN = "H7KMP2QW9T";
{
  const { context, page } = await newPage(1440);
  await openJoin(page, `#/join/${OPEN}`);
  await fill(page, "Your name", "Leaver Lin");
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  await page.goto(`${url}#/class`);
  await page.getByRole("heading", { name: `Class ${OPEN}` }).waitFor();
  ok((await page.getByRole("link", { name: "Leave this class on this browser" }).getAttribute("href")) === "#/settings", "the class page links to Settings to leave this class");
  await page.locator("header.top").screenshot({ path: join(SHOTS, "menu-1440-student.png") });
  await page.getByRole("link", { name: "Leave this class on this browser" }).click();
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  await page.getByText(`You are signed in as Leaver Lin in Class ${OPEN} on this browser.`).waitFor();
  ok((await page.locator("header.top nav").getByRole("link", { name: "Settings", exact: true }).getAttribute("aria-current")) === "page", "the Settings link is marked as the current page for a student");
  await page.setViewportSize({ width: 375, height: 812 });
  await shot(page, "settings-375-student");
  await page.setViewportSize({ width: 1440, height: 900 });
  ok((await page.getByRole("heading", { name: "Teacher" }).count()) === 0, "a student's settings have no teacher section");
  await shot(page, "settings-1440-student");

  await page.getByRole("button", { name: "Leave this class on this browser" }).click();
  await page.getByText("you will need a return code from your teacher", { exact: false }).waitFor();
  ok(await page.getByText("your work stays with your teacher", { exact: false }).isVisible(), "leaving says the work stays with the teacher");
  ok(await page.getByText("its clock keeps running", { exact: false }).isVisible(), "leaving says the clock keeps running if a round is open");
  await shot(page, "settings-1440-student-confirm");
  await page.getByRole("button", { name: "Cancel" }).click();
  ok((await page.evaluate(() => JSON.parse(localStorage.getItem("code-dojo.class.v1")).classes.length)) === 1, "cancel leaves this browser's sign-in in place");
  ok((await page.getByRole("button", { name: "Leave this class on this browser" }).count()) === 1, "after cancel the leave button is back and nothing is asked");
  ok((await page.evaluate(() => document.activeElement?.textContent)) === "Leave this class on this browser", "after Cancel, focus returns to the Leave this class button");

  await page.getByRole("button", { name: "Leave this class on this browser" }).click();
  await page.getByRole("button", { name: "Yes, leave this class" }).click();
  await page.getByText(`Your sign-in for Class ${OPEN} is deleted from this browser. Nothing on the server changed.`).waitFor();
  ok((await page.evaluate(() => document.activeElement?.textContent)) === `Your sign-in for Class ${OPEN} is deleted from this browser. Nothing on the server changed.`, "after leaving, focus is on the status message");
  ok((await page.evaluate(() => JSON.parse(localStorage.getItem("code-dojo.class.v1")).classes.length)) === 0, "confirming removes this browser's sign-in for the class");
  ok((await count(`select count(*)::int as n from app.students where name = 'Leaver Lin'`)) === 1, "confirming changes nothing on the server: the student is still in the class");
  ok((await page.locator("header.top nav").getByRole("link", { name: "Log in", exact: true }).count()) === 1, "with no class left on this browser, the menu offers Log in");
  await shot(page, "menu-1440-student-left");

  await page.goto(`${url}#/join/${OPEN}`);
  await fill(page, "Your name", "Leaver Lin");
  await submit(page);
  await page.getByText("That name is already used in this class. Ask your instructor for a return code.").waitFor();
  ok(true, "after leaving, the same name cannot join again without a return code");
  const leaverId = (await pool.query(`select id from app.students where name = 'Leaver Lin'`)).rows[0].id;
  await pool.query(
    `insert into app.return_codes (student_id, code_hash, expires_at) values ($1, $2, now() + interval '10 minutes')`,
    [leaverId, sha256(LEAVER_RETURN)],
  );
  await page.getByRole("button", { name: "I have a return code" }).click();
  await fill(page, "Return code", LEAVER_RETURN.toLowerCase());
  await submit(page);
  await page.getByRole("heading", { name: "Your assignments" }).waitFor();
  ok((await statusText(page)).includes("You stay signed in as Leaver Lin"), "a return code brings a student who left back on this browser");
  ok((await count(`select count(*)::int as n from app.students where name = 'Leaver Lin'`)) === 1, "the return code brings back the same student, not a new one");
  await context.close();
}

await grace.context.close();
const unexpected = problems.filter((line) => !EXPECTED_REFUSAL.test(line));
problems.splice(0, problems.length, ...unexpected);
apiServer.close();
await pool.end();
await end();
