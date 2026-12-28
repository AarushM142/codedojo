// Every class and library route opens with no console error, and the class pages load only when opened.
// The join and student class routes are real pages now, so they are checked for what they show.
import { ok, start } from "../lib.mjs";

const { url, visitor, watch, end } = await start(4200);
const page = watch(await (await visitor()).newPage());
const scripts = () => page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.endsWith(".js")));

const routes = [
  ["#/teach", "This page is not ready yet."],
  ["#/teach/enter/abc123", "This page is not ready yet."],
  ["#/teach/class/c1", "This page is not ready yet."],
  ["#/teach/class/c1/new", "This page is not ready yet."],
  ["#/teach/assignment/a1", "This page is not ready yet."],
  ["#/teach/assignment/a1/edit", "This page is not ready yet."],
  ["#/teach/assignment/a1/sheets", "This page is not ready yet."],
  ["#/teach/assignment/a1/student/s1", "This page is not ready yet."],
  ["#/join", "Join your class"],
  ["#/join/ABCD2345", "Join your class"],
  ["#/class", "No class yet"],
  ["#/class/a1", "This page is not ready yet."],
  ["#/library", "Practice library"],
  ["#/library/loops-sum?topic=loops&level=1", "No such function"],
];

await page.goto(url);
await page.getByRole("heading").first().waitFor();
const before = new Set(await scripts());
const link = page.locator("nav").getByRole("link", { name: "Library", exact: true });
await link.waitFor({ timeout: 10000 });
ok((await link.count()) === 1, "the top bar links to the library");
for (const [route, words] of routes) {
  await page.goto(`${url}${route}`);
  await page.getByText(words, { exact: false }).waitFor({ timeout: 10000 });
  ok((await page.locator("main").count()) === 1 && (await page.locator("header.top").count()) === 1, `${route} shows its stub inside the page header`);
}
// The code in the address fills the class code field, which holds 6 characters.
await page.goto(`${url}#/join/ABCD2345`);
await page.getByRole("heading", { name: "Join your class" }).waitFor();
ok((await page.getByLabel("Class code", { exact: true }).inputValue()) === "ABCD23", "#/join/CODE fills the class code field with its first 6 characters");
// Vite names the chunk after its first file, so the class area is "class-<hash>.js" and the library "library-<hash>.js".
const loaded = (await scripts()).filter((s) => !before.has(s));
ok(![...before].some((s) => /\/class-/.test(s)), "the home page does not load the class area");
ok(loaded.some((s) => /\/class-/.test(s)), "the class area loads when a class route opens");
// The library loads in the background after the first page, so it may be there before a route opens.
ok((await scripts()).some((s) => /\/library-/.test(s)), "the library loads");
await end();
