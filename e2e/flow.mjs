// The three practice apps from the broken version to the third star, then the phone layout. Run `npm run build` first.
import { mkdirSync, readdirSync } from "node:fs";
import { answerAll, ok, read, root, runChecks, setFile, start, startClock } from "./lib.mjs";

const { url, visitor, watch, end } = await start(4199);
mkdirSync(`${root}screenshots`, { recursive: true });
const page = watch(await (await visitor()).newPage());
const shot = (name, fullPage = false) => page.screenshot({ path: `${root}screenshots/${name}.png`, fullPage });

await page.goto(url);
await page.getByRole("heading", { name: "Your code is the examiner" }).waitFor();
await page.evaluate(() => document.fonts.ready);
await shot("01-home", true);

for (const [i, id] of ["saved", "cart", "notes"].entries()) {
  const dir = `src/challenges/${id}/solution`;
  await page.goto(`${url}#/fix/${id}`);
  const app = page.frameLocator(".frame iframe");
  await app.locator("h1").waitFor();
  // The preview shows the reported bug.
  if (id === "saved") {
    await app.getByLabel("Display name").fill("admin"); await app.getByRole("button", { name: "Save" }).click();
    await app.getByText("Saved!").waitFor();
    await page.locator(".log .error").waitFor();
    ok((await page.locator(".log").innerText()).includes("nothing handled it"), "saved: preview shows the false Saved! and the log shows the lost rejection");
  } else if (id === "cart") {
    await app.getByRole("button", { name: "Add 3 Tea" }).click();
    ok(await app.getByText("Tea x 1").isVisible(), "cart: preview shows Add 3 giving 1");
  } else {
    await app.getByLabel("Open a note by id").fill("n3"); await app.getByRole("button", { name: "Open", exact: true }).click();
    ok((await app.getByLabel("Text").inputValue()).includes("4417"), "notes: preview leaks the private note");
  }
  await shot(`0${i + 2}-${id}-broken`);
  const broken = await runChecks(page);
  ok(broken.fail >= 4, `${id}: broken app fails ${broken.fail} checks`);
  if (i === 0) await shot("05-checks-failing", true);
  for (const f of readdirSync(`${root}${dir}`)) await setFile(page, f, read(`${dir}/${f}`), i === 1);
  const fixed = await runChecks(page);
  ok(fixed.fail === 0 && fixed.pass >= 6, `${id}: fix passes ${fixed.pass} checks`);
  if (i === 0) await shot("06-checks-passing", true);

  await page.getByRole("link", { name: "Defend your fix" }).click();
  const first = await startClock(page);
  await answerAll(page, first, i === 0 ? 1 : 0, async (step) => {
    if (i === 0 && step === "question-1") await shot("07-undo-question", true);
    if (i === 0 && step === "reveal-1") await shot("08-undo-reveal", true);
  });
  if (i === 0) {
    ok(await page.getByText("You predicted 2 of 3").isVisible(), "saved: one wrong prediction scores 2 of 3");
    await shot("09-missed-one", true);
    await page.evaluate(() => (window.__round = null));
    await page.getByRole("button", { name: "Take a new round" }).click();
    const second = await startClock(page);
    ok(second.every((q) => !first.some((f) => f.id === q.id)), "saved: the second round repeats no question");
    await answerAll(page, second);
    ok(await page.getByText("Defended, on round 2").isVisible(), "saved: the result names the round");
  } else ok(await page.getByRole("heading", { name: "Defended" }).isVisible(), `${id}: three right predictions defend it`);
  await page.goto(`${url}#/fix/${id}`);
  ok((await page.locator(".meta .stars").getAttribute("aria-label")).startsWith("3"), `${id}: third star`);
}

// Hidden sentence and reload.
const token = await page.evaluate(() => JSON.parse(localStorage["code-dojo.v2"]).sessions.notes.token);
ok((await page.locator(".marker").innerText()).includes(token), "the hidden sentence uses this session's own name");
await setFile(page, "server.ts", `${read("src/challenges/notes/solution/server.ts")}\nconst ${token}check = 1;\n`);
await runChecks(page);
await page.reload();
await page.locator(".cm-content").waitFor();
ok(await page.evaluate((t) => JSON.parse(localStorage["code-dojo.v2"]).sessions.notes.files["server.ts"].includes(t), token), "edits survive a reload");

await page.goto(`${url}#/instructor`);
const row = (title) => page.locator("tr:not(.sample)", { hasText: title });
ok((await page.locator("tr.sample").count()) === 8 && (await page.locator("tr.sample .tag").count()) === 8, "every sample row is labelled");
ok((await row("Someone else’s notes").innerText()).includes(`Contains ${token}check`), "the marker row names what was found");
ok((await row("Add three, get one").innerText()).includes("AI use suspected. Defended"), "a pasted and defended fix says both");
ok(/^Partly defended/.test(await row("it wasn’t").locator("td").nth(1).innerText()), "round 1 decides, although round 2 was perfect");
ok((await row("it wasn’t").innerText()).includes("3 of 3 on round 2"), "the better round is still shown");

await page.setViewportSize({ width: 390, height: 844 });
for (const [name, hash] of [["20-phone-home", ""], ["21-phone-fix", "#/fix/saved"], ["22-phone-any", "#/any"], ["23-phone-instructor", "#/instructor"]]) {
  await page.goto(url + hash);
  if (hash.includes("fix")) {
    await page.reload();
    await page.frameLocator(".frame iframe").locator("h1").waitFor();
    await page.waitForTimeout(600);
    // CodeMirror measures itself only while on screen, so look at it the way a person would.
    await page.locator(".editor").scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const drift = await page.evaluate(() => {
      const tops = [...document.querySelectorAll(".cm-line")].map((r) => r.getBoundingClientRect().top);
      const nums = [...document.querySelectorAll(".cm-lineNumbers .cm-gutterElement")].filter((e) => getComputedStyle(e).visibility !== "hidden");
      if (nums.length < 10) return 999;
      return Math.max(...nums.map((n) => Math.min(...tops.map((t) => Math.abs(t - n.getBoundingClientRect().top)))));
    });
    await page.locator(".preview").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${root}screenshots/24-phone-preview.png` });
    await page.evaluate(() => scrollTo(0, 0));
    ok(drift < 3, `phone: line numbers sit beside their lines (${drift.toFixed(1)}px)`);
  }
  await page.waitForTimeout(500);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(wide <= 0, `${name}: no sideways scrolling (${wide})`);
  await shot(name, true);
}
await end();
