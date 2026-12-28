// Shared by the browser tests. They use the production build, or the development server when DEV=1 is set.
import { createServer, preview } from "vite";
import { chromium } from "playwright";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));
export const read = (path) => readFileSync(`${root}${path}`, "utf8").replace(/\r\n/g, "\n");
export const ok = (cond, label) => { if (!cond) { console.error("FAILED:", label); process.exitCode = 1; } else console.log("ok:", label); };

export async function start(port, options = {}) {
  const dev = !!process.env.DEV;
  const server = dev ? await (await createServer({ root, server: { port, strictPort: true, open: false } })).listen()
    : await preview({ root, preview: { port, strictPort: true, open: false } });
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const problems = [];
  const watch = (page) => {
    page.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    return page;
  };
  const visitor = async (more = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true, ...options, ...more });
    // The questions pass through postMessage. A person with developer tools could read them the same way.
    await context.addInitScript(() => addEventListener("message", (e) => { if (e.data?.type === "done" && Array.isArray(e.data.result)) window.__round = e.data.result; }));
    return context;
  };
  return {
    url: `http://localhost:${port}/`, browser, problems, watch, visitor,
    async end() { ok(problems.length === 0, `no console errors or warnings${problems.length ? `: ${problems.join(" | ")}` : ""}`); await browser.close(); await server.close(); process.exit(process.exitCode ?? 0); },
  };
}

export async function setFile(page, name, text, paste = false) {
  if (name) await page.locator(".tabs button", { hasText: name }).click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+A");
  if (paste) { await page.evaluate((t) => navigator.clipboard.writeText(t), text); await page.keyboard.press("Control+V"); }
  else await page.keyboard.insertText(text);
  await page.waitForTimeout(50);
}
export async function runChecks(page) {
  await page.getByRole("button", { name: "Run checks" }).click();
  await page.getByRole("button", { name: "Run checks" }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(100);
  return { pass: await page.locator(".checks li.pass").count(), fail: await page.locator(".checks li.fail").count() };
}
// Practice-any rounds are worked out in the page, not sent back to the test, so the test works them out with the same engine.
let engineModule;
/** The question engine and the sample functions, bundled for Node from tests/engine/direct.ts. */
export async function engine() {
  if (!engineModule) {
    const out = await build({ entryPoints: [`${root}tests/engine/direct.ts`], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
    engineModule = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  }
  return engineModule;
}
/** The three questions the practice-any page shows for this code and calls, given the questions already asked. */
export async function roundFor(code, calls, asked = []) {
  return (await engine()).roundOf(code, calls, asked);
}
/** Starts the clock. `expected` is the round for practice-any pages; fix and defend pages send theirs back to the test. */
export async function startClock(page, expected) {
  await page.getByRole("button", { name: "Start the clock" }).click({ timeout: 60000 });
  return expected ?? page.evaluate(() => window.__round);
}
/** Answers the three questions. The first `wrong` of them are answered wrongly. */
export async function answerAll(page, qs, wrong = 0, look = async () => {}) {
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i], picks = i < wrong ? [q.options.find((o) => !q.answer.includes(o.id))?.id ?? q.options[0].id] : q.answer;
    for (const p of picks) await page.locator(".option").nth(q.options.findIndex((o) => o.id === p)).click();
    await look(`question-${i + 1}`);
    await page.getByRole("button", { name: "Lock in my prediction" }).click();
    await page.locator(".reveal").waitFor();
    await look(`reveal-${i + 1}`);
    await page.locator(".reveal button").click();
  }
}
export async function downloaded(page, button) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  return { name: file.suggestedFilename(), text: readFileSync(await file.path(), "utf8") };
}
