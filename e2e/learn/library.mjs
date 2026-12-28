// The practice library: filters, where to start, one round with the network cut, and the finished mark. Run `npm run build` first.
import { build } from "esbuild";
import { answerAll, ok, root, roundFor, start, startClock } from "../lib.mjs";

const out = await build({ entryPoints: [`${root}src/library/items/index.ts`], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const { library } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const { url, visitor, watch, end } = await start(Number(process.env.PORT) || 4231);
const context = await visitor();
const page = watch(await context.newPage());
const cards = page.locator(".library-list li");

await page.goto(url);
await page.getByRole("main").getByRole("link", { name: "Practice library" }).click();
await cards.first().waitFor();
ok((await cards.count()) === library.length, `every item is listed (${await cards.count()})`);
const first = cards.filter({ hasText: "Start here" });
ok((await first.count()) === 1 && (await first.innerText()).includes("Level 1"), "a new visitor sees Start here on a level 1 item");

const item = library.find((i) => i.level === 1 && i.topic === "loops");
await page.getByLabel("Topic").selectOption("loops");
await page.getByLabel("Level").selectOption("1");
await page.getByLabel("Language").selectOption("js");
const word = item.title.split(" ")[0];
await page.getByLabel("Search titles").pressSequentially(word);
const wanted = library.filter((i) => i.topic === "loops" && i.level === 1 && i.title.toLowerCase().includes(word.toLowerCase())).length;
ok((await cards.count()) === wanted, `the filters narrow the list (${await cards.count()} of ${wanted})`);
const chosen = async () => [await page.getByLabel("Topic").inputValue(), await page.getByLabel("Level").inputValue(), await page.getByLabel("Language").inputValue(), await page.getByLabel("Search titles").inputValue()].join();
const set = `loops,1,js,${word}`;
ok((await chosen()) === set, "typing keeps every letter");
await page.reload();
await cards.first().waitFor();
ok((await chosen()) === set && (await cards.count()) === wanted, "the filters survive a reload");

await cards.getByRole("link", { name: item.title }).click();
await page.getByRole("heading", { name: item.title }).waitFor();
await page.goBack();
await cards.first().waitFor();
ok((await chosen()) === set && (await cards.count()) === wanted, "the filters survive the back button");

// The network is cut once the page has loaded.
await page.waitForLoadState("networkidle");
await page.evaluate(() => document.fonts.ready);
await context.setOffline(true);
await cards.getByRole("link", { name: item.title }).click();
await page.getByRole("heading", { name: item.title }).waitFor();
const hasLesson = async () => (await page.locator("body").innerText()).includes(item.lesson);
ok((await page.locator("main").innerText()).includes(item.about) && !(await hasLesson()), "the item says what it is for, without the lesson");
await page.getByRole("button", { name: "Take a round" }).click();
const qs = await startClock(page, await roundFor(item.code, item.calls));
let early = false;
await answerAll(page, qs, 0, async () => { early ||= await hasLesson(); });
ok(!early, "no lesson while the round lasts");
await page.getByRole("heading", { name: "Defended" }).waitFor();
ok(await hasLesson(), "the lesson is shown after the round, with the network cut");

await page.getByRole("link", { name: "Library", exact: true }).click();
await cards.first().waitFor();
ok((await cards.filter({ hasText: item.title }).innerText()).includes("Finished"), "a finished item is marked");
ok((await page.getByText("Start here").count()) === 0, "Start here goes away once something is finished");
await context.setOffline(false);

// Wrong input.
await page.goto(`${url}#/library?topic=nonsense&q=zzzz`);
await page.getByText("No function matches.").waitFor();
await page.getByRole("link", { name: "Show all functions" }).click();
await cards.first().waitFor();
ok((await cards.count()) === library.length && (await page.getByLabel("Search titles").inputValue()) === "", "an empty result offers a way back");
await page.goto(`${url}#/library/no-such-thing`);
await page.getByRole("heading", { name: "No such function" }).waitFor();
ok(true, "an unknown address says so");

// Interrupted: a reload in the middle of a round uses up its questions, and the item is not marked.
const other = library.find((i) => i.level === 1 && i.id !== item.id);
await page.goto(`${url}#/library/${other.id}`);
await page.getByRole("button", { name: "Take a round" }).click();
await startClock(page, []);
await page.locator(".option").first().waitFor();
await page.reload();
await page.getByRole("button", { name: "Take a round" }).waitFor();
ok(!(await page.locator("body").innerText()).includes(other.lesson), "an interrupted round shows no lesson");
await page.goto(`${url}#/library`);
ok(!(await cards.filter({ hasText: other.title }).innerText()).includes("Finished"), "an interrupted round does not mark the item");

// Used up: every question has been asked, so the page must not tell the visitor to change code they cannot change.
const spent = library.find((i) => i.title === "Merge two sorted lists");
const ids = [];
for (;;) {
  const next = await roundFor(spent.code, spent.calls, ids).catch(() => null);
  if (!next) break;
  ids.push(...next.map((q) => q.id));
}
await page.goto(`${url}#/library?level=3`);
await page.evaluate(([i, ids]) => {
  const state = JSON.parse(localStorage["code-dojo.v2"]);
  const files = { "code.ts": i.code };
  state.any[`lib ${i.id}`] = { title: i.title, calls: i.calls, files, rounds: [{ at: Date.now(), files, calls: i.calls, ids, answers: [] }] };
  state.open = null;
  localStorage["code-dojo.v2"] = JSON.stringify(state);
}, [spent, ids]);
await page.reload();
await cards.getByRole("link", { name: spent.title }).click();
await page.getByRole("button", { name: "Take a round" }).click();
await page.getByRole("heading", { name: "No new round" }).waitFor();
const said = await page.locator("main").innerText();
ok(said.includes("questions for this function are used up") && !/change the code/i.test(said), "a used-up item says so, and does not ask for new code");
await page.locator("main").getByRole("link", { name: "Choose another function" }).click();
await cards.first().waitFor();
ok((await page.getByLabel("Level").inputValue()) === "3", "and leads back to the library with the filters kept");

await page.setViewportSize({ width: 375, height: 812 });
for (const hash of ["#/library", `#/library/${item.id}`]) {
  await page.goto(url + hash);
  await page.locator("main h1").waitFor();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(wide <= 0, `${hash}: no sideways scrolling at 375 (${wide})`);
}
await end();
