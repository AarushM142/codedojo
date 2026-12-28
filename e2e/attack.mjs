// Tries to break the app and to cheat it: hostile code, reloads, second tabs, moved text and damaged storage.
import { ok, read, runChecks, setFile, start, startClock } from "./lib.mjs";

const { url, visitor, watch, problems, end } = await start(4198);
const context = await visitor();
const page = watch(await context.newPage());
const good = read("src/challenges/saved/solution/App.tsx"), original = read("src/challenges/saved/files/App.tsx");
const row = () => page.locator("tr:not(.sample)", { hasText: "it wasn’t" }).first();
const checks = async () => { const t = Date.now(), r = await runChecks(page); return { ...r, ms: Date.now() - t, text: await page.locator(".results").innerText() }; };

// An honest student who moves the original text around is not accused.
await page.goto(`${url}#/fix/saved`);
await page.locator(".cm-content").click();
await page.keyboard.press("Control+A"); await page.keyboard.press("Control+X");
await page.waitForTimeout(100);
await page.keyboard.press("Control+V");
ok((await page.locator(".size").innerText()).startsWith("No lines changed"), "cut and paste puts the original back");
await checks();
await page.goto(`${url}#/instructor`);
await row().getByRole("button").click();
ok((await row().innerText()).includes("Not finished") && (await page.locator(".detail").innerText()).includes("No AI signal recorded"), "cutting and pasting the original gives no AI signal");
await page.goto(`${url}#/fix/saved`);

const cases = {
  "empty file": " ",
  "syntax error": "export default function App( {",
  "endless loop at the top": "while (true) {}\nexport default () => null;",
  "endless loop while drawing": "export default function App() { for (;;); }",
  "endless awaited loop": good.replace('setStatus("saving");', 'setStatus("saving"); while (true) await null;'),
  "sets state while drawing": 'import { useState } from "react"; export default function App() { const [a, b] = useState(0); b(a + 1); return <p>{a}</p>; }',
  "effect that never settles": good.replace("  // Which state", "  useEffect(() => { setDraft((d) => d + \"x\"); });\n  // Which state").replace("{ useState }", "{ useState, useEffect }"),
  "unknown import": 'import x from "lodash"; export default () => x;',
  "reads page storage": "export default function App() { return <p>{parent.localStorage.length}</p>; }",
  "network call": 'fetch("https://example.com"); export default () => null;',
  "wipes the document": "document.body.innerHTML = ''; export default () => null;",
  "closing script tag": 'export default () => <p>{"</script><script>parent.x=1</script>"}</p>;',
  "posts its own result": 'parent.postMessage({ type: "done", result: { results: [{ id: "x", name: "x", group: "symptom", pass: true }] } }, "*"); export default () => null;',
};
for (const [name, text] of Object.entries(cases)) {
  await setFile(page, "", text);
  const r = await checks();
  ok(r.pass < 6 && r.ms < 20000 && r.text.length > 20, `${name}: handled in ${r.ms} ms, ${r.pass} pass. ${r.text.split("\n").find((l) => /\.tsx|crashed|stopped|Cannot|export/.test(l))?.slice(0, 110) ?? ""}`);
  ok(!(await page.getByRole("link", { name: "Defend your fix" }).isVisible()), `${name}: cannot be defended`);
}
// Blocked requests and storage are reported in the console. That is the sandbox working.
problems.length = 0;

await page.goto(`${url}#/defend/saved`);
ok(await page.getByText("Not ready to defend yet").isVisible(), "opening the defend link directly is refused");
await page.goto(`${url}#/fix/saved`);
await setFile(page, "", good);
await checks();

// A second tab with the code open.
const second = watch(await context.newPage());
await second.goto(`${url}#/fix/saved`);
await second.locator(".cm-content").waitFor();
const runs = () => page.evaluate(() => JSON.parse(localStorage["code-dojo.v2"]).sessions.saved.runs);
const before = await runs();
await runChecks(second); await runChecks(page);
ok((await runs()) === before + 2, "runs made in two tabs are both kept");

await page.getByRole("link", { name: "Defend your fix" }).click();
const first = await startClock(page);
await second.getByRole("heading", { name: "A prediction round is open" }).waitFor({ timeout: 3000 });
ok((await second.locator(".editor").count()) === 0 && (await second.locator(".frame").count()) === 0 && !(await second.getByRole("button", { name: "Run checks" }).isVisible()), "the second tab hides the code, the app and Run checks");
for (const hash of ["#/fix/cart", "#/defend/saved", "#/any"]) { await second.goto(url + hash); ok(await second.getByText("A prediction round is open").isVisible(), `the second tab is blocked at ${hash}`); }
await second.goto(`${url}#/fix/saved`);

await page.reload();
await second.locator(".cm-content").waitFor({ timeout: 3000 });
ok(true, "leaving the round gives the second tab its code back");
const next = await startClock(page);
ok(next.every((q) => !first.some((f) => f.id === q.id)), "reloading during a round gives three different questions");
await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 91000; });
await page.getByText("Time ran out").waitFor({ timeout: 3000 });
ok(true, "running out of time marks the question as missed");
await page.goto(`${url}#/instructor`);
ok((await row().innerText()).includes("Left 2 rounds early"), "abandoned rounds are reported");

// A tab that vanished without a goodbye. The reload puts this page's clock right again.
await page.reload();
await page.evaluate(() => { const s = JSON.parse(localStorage["code-dojo.v2"]); s.open = { owner: "gone", until: Date.now() + 4000 }; localStorage["code-dojo.v2"] = JSON.stringify(s); });
await second.getByText("A prediction round is open").waitFor({ timeout: 4000 });
await second.locator(".cm-content").waitFor({ timeout: 8000 });
ok(true, "a round left open by a closed tab expires");
await second.close();

// Farming: ask for rounds until the questions run out.
await page.goto(`${url}#/defend/saved`);
const seen = [...first, ...next].map((q) => q.id);
let more = 0;
for (; more < 8; more++) {
  await page.reload();
  await page.locator("button:text-is('Start the clock'):enabled, [role=alert]").first().waitFor({ timeout: 60000 });
  if (await page.getByText("no new questions left").isVisible()) break;
  seen.push(...(await startClock(page)).map((q) => q.id));
}
ok(new Set(seen).size === seen.length && more < 8, `no question repeats in ${more + 2} rounds, then the app says there are none left`);

// Outside paste, many runs.
await page.goto(`${url}#/fix/cart`);
await setFile(page, "cart.ts", read("src/challenges/cart/solution/cart.ts"), true);
await setFile(page, "App.tsx", read("src/challenges/cart/solution/App.tsx"), true);
for (let i = 0; i < 5; i++) await runChecks(page);
await page.goto(`${url}#/instructor`);
const cart = await page.locator("tr:not(.sample)", { hasText: "Add three, get one" }).innerText();
ok(cart.includes("AI use suspected. Not defended") && /Pasted 1,\d+ characters from outside/.test(cart), "a large outside paste stays a signal after five runs");

await page.evaluate(() => localStorage.setItem("code-dojo.v2", "{broken"));
await page.reload();
ok(await page.getByText("Who to talk to").isVisible(), "damaged storage does not stop the page");
await page.goto(`${url}#/fix/nope`);
ok(await page.getByText("Practice: repair a broken app").isVisible(), "an unknown app falls back to the home page");
await end();
