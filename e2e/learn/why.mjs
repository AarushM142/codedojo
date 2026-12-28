// AC-7.1: an explanation follows each of the six kinds of question. Run `npm run build` first.
// Set SHOTS to a folder to also get each explanation at 375, 768 and 1440 pixels.
import { readdirSync } from "node:fs";
import { answerAll, engine, ok, read, root, roundFor, runChecks, setFile, start, startClock } from "../lib.mjs";

const { samples } = await engine();
const { url, visitor, watch, end } = await start(4187);
const page = watch(await (await visitor()).newPage());
const seen = new Set();

/** Answers a round, the first question wrongly, and reads the explanation after each answer. */
async function answer(qs) {
  let at = 0;
  await answerAll(page, qs, 1, async (step) => {
    if (!step.startsWith("reveal")) return;
    const q = qs[at++];
    await page.locator(".reveal h3", { hasText: "Why" }).waitFor({ timeout: 5000 }).catch(() => {});
    const why = await page.locator(".reveal h3 ~ p").allInnerTexts();
    ok(why.length >= 2 && why.join(" ") === q.why?.join(" ") && !/undefined|__/.test(why.join(" ")), `${q.kind}: explained after answering: ${why.join(" ")}`);
    if (!seen.has(q.kind)) {
      await page.setViewportSize({ width: 375, height: 900 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      ok(wide <= 0, `${q.kind} at 375: no sideways scrolling (${wide})`);
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    if (process.env.SHOTS && !seen.has(q.kind)) {
      for (const width of [375, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({ path: `${process.env.SHOTS}/${q.kind}-${width}.png`, fullPage: true });
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 0, `${q.kind} at ${width}: no sideways scrolling (${wide})`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    seen.add(q.kind);
  });
}

// Pasted code: value, plain and calls.
const { code, calls } = samples[0];
await page.goto(`${url}#/any`);
await page.getByRole("button", { name: "Binary search" }).click();
await page.getByRole("button", { name: "Ask me three questions" }).click();
const first = await roundFor(code, calls);
await answer(await startClock(page, first));

// A practice app: undo, change and probe.
const id = "saved", dir = `src/challenges/${id}/solution`;
await page.goto(`${url}#/fix/${id}`);
await page.locator(".cm-content").waitFor();
for (const f of readdirSync(`${root}${dir}`)) await setFile(page, f, read(`${dir}/${f}`));
ok((await runChecks(page)).fail === 0, "the fix passes its checks");
await page.getByRole("link", { name: "Defend your fix" }).click();
const practice = await startClock(page);
// The page's questions come from the sandbox, so their explanations do too.
await answer(practice);
ok([...seen].sort().join() === "calls,change,plain,probe,undo,value", `all six kinds were explained (${[...seen].sort()})`);

// Wrong input: code that does not parse gets a reason, not a round.
await page.goto(`${url}#/any`);
await setFile(page, "", "function f(n) {");
await page.getByRole("textbox", { name: "Example calls" }).fill("f(1)\nf(2)");
await page.getByRole("button", { name: "Ask me three questions" }).click();
await page.locator(".compile", { hasText: "code.ts" }).waitFor({ timeout: 25000 });
ok((await page.locator(".reveal").count()) === 0, "broken code is refused with a reason");

// Interrupted: the page is reloaded in the middle of a question. The next round is new and still explains itself.
await page.getByRole("button", { name: "Binary search" }).click();
await page.getByRole("button", { name: "Ask me three questions" }).click();
const second = await roundFor(code, calls, first.map((q) => q.id));
await startClock(page, second);
await page.locator(".option").first().click();
await page.reload();
await page.getByRole("button", { name: "Binary search" }).click();
await page.getByRole("button", { name: "Ask me three questions" }).click();
const third = await roundFor(code, calls, [...first, ...second].map((q) => q.id));
await answer(await startClock(page, third));
await end();
