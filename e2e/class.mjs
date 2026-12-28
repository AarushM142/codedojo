// The instructor imports a class: 60 files, a forged one, a broken one, a huge one and one full of markup.
import { ok, read, root, start } from "./lib.mjs";
import { readdirSync } from "node:fs";

const { url, visitor, watch, end } = await start(4194);
const page = watch(await (await visitor()).newPage());
const samples = readdirSync(`${root}samples`).map((f) => JSON.parse(read(`samples/${f}`)));
const file = (name, content) => ({ name, mimeType: "application/json", buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)) });
const copy = (p, name, change = () => {}) => { const c = structuredClone(p); c.name = name; c.sample = false; change(c); return c; };

const files = Array.from({ length: 60 }, (_, i) => file(`student-${i}.json`, copy(samples[i % samples.length], `Student ${String(i + 1).padStart(2, "0")}`)));
const forged = copy(samples.find((p) => p.name.endsWith("B")), "Forged Fred", (p) => { for (const a of p.rounds[0].answers) { a.right = true; a.answer = a.chosen; } });
const markup = copy(samples.find((p) => p.name.endsWith("H")), '<img src=x onerror="document.title=1">', (p) => { p.title = "<script>document.title=1</script>"; });
const hostile = copy(samples.find((p) => p.name.endsWith("G")), "Hostile Hana", (p) => { for (const f of [p.files, p.rounds[0].files]) f["code.ts"] = `parent.postMessage({ type: "done", result: { passes: true, questions: [] } }, "*");\n${f["code.ts"]}`; });

await page.goto(`${url}#/instructor`);
await page.screenshot({ path: `${root}screenshots/15-instructor.png`, fullPage: true });
const began = Date.now();
await page.locator(".drop input").setInputFiles([...files, file("forged.json", forged), file("markup.json", markup), file("hostile.json", hostile), file("broken.json", "{oops"), file("huge.json", " ".repeat(500_000))]);
await page.getByRole("status").waitFor();
let slowest = 0;
while (await page.getByRole("status").isVisible()) { const t = Date.now(); await page.evaluate(() => new Promise((r) => setTimeout(r, 50))); slowest = Math.max(slowest, Date.now() - t - 50); if (Date.now() - began > 240000) break; }
ok(Date.now() - began < 240000, `65 files read in ${Math.round((Date.now() - began) / 1000)} seconds`);
ok(slowest < 1500, `the page kept responding (longest pause ${slowest} ms)`);
const rows = page.locator("tbody > tr:not(.detail)").filter({ has: page.locator(".verdict") });
ok((await rows.count()) === 63, `63 rows, sample rows out of the way (${await rows.count()})`);
const refused = await page.locator(".compile").innerText();
ok(refused.includes("2 files were not read") && refused.includes("broken.json: it is not a defence file") && refused.includes("huge.json: the file is too large"), "broken and huge files are refused with a reason");

const all = await rows.evaluateAll((list) => list.map((r) => ({ who: r.cells[0].innerText, verdict: r.querySelector(".verdict").innerText, check: r.cells[5].innerText, first: r.cells[4].innerText })));
const mismatched = all.filter((r) => r.check === "Does not match").map((r) => r.who);
ok(mismatched.join() === "Forged Fred" && all[0].who === "Forged Fred", `only the forged file does not match, and it comes first (${mismatched})`);
ok(all[0].first.startsWith("0 of 3"), "the forged score is replaced by the score from the run");
const order = ["AI use suspected. Failed defence", "Failed defence", "AI use suspected. Not defended", "AI use suspected. Partly defended", "AI use suspected. Defended", "Partly defended", "Defended", "Not finished"];
const places = all.slice(1).map((r) => order.indexOf(r.verdict));
ok(places.every((p, i) => p >= 0 && (i === 0 || p >= places[i - 1])), "the rest go from the worst verdict to the best");
ok((await page.title()) === "Code Dojo" && (await page.locator("table img").count()) === 0 && all.some((r) => r.who.startsWith("<img")), "markup in a file is shown as plain text");
ok((await page.getByText("can be forged").count()) === 1 && await page.getByText("Instructor demo: no login in this prototype").isVisible(), "the page says what can be forged and that there is no login");

await rows.first().getByRole("button").click();
await page.screenshot({ path: `${root}screenshots/16-instructor-class.png` });
const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download as CSV" }).click()]);
ok(csv.suggestedFilename() === "code-dojo-class.csv", "the class downloads as CSV");

const sheets = page.getByRole("button", { name: /^Viva sheets/ }), n = Number(/\d+/.exec(await sheets.innerText())[0]);
await sheets.click();
ok((await page.locator(".sheet").count()) === n && n > 30, `${n} viva sheets`);
const pdf = (await page.pdf({ format: "A4", printBackground: true, margin: { top: "12mm", bottom: "12mm", left: "12mm", right: "12mm" } })).toString("latin1");
const pages = (pdf.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
ok(pages === n, `each student fits on one A4 page (${pages} pages for ${n} sheets)`);
await page.getByRole("button", { name: "Back to the class" }).click();
ok((await rows.count()) === 63, "going back keeps the class");
await end();
