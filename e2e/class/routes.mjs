// Every class and library route opens with no console error, and the class pages load only when opened.
// The join and student class routes are real pages now, so they are checked for what they show.
import { ok, start } from "../lib.mjs";

const { url, visitor, watch, end } = await start(4200);
const page = watch(await (await visitor()).newPage());
// The teach pages ask the API for their sign-in settings. This test runs no API, so the settings are given here.
await page.route("**/api/config", (route) => route.fulfill({ json: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"] } }));
const scripts = () => page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.endsWith(".js")));

const routes = [
  ["#/teach", "Sign in to Code Dojo"],
  ["#/teach/enter/abc123", "Sign in to Code Dojo"],
  ["#/teach/class/c1", "This class did not load."],
  ["#/teach/class/c1/new", "New assignment"],
  ["#/teach/assignment/a1", "This page is not ready yet."],
  ["#/teach/assignment/a1/edit", "Sign in to Code Dojo to open this assignment"],
  ["#/teach/assignment/a1/sheets", "This page is not ready yet."],
  ["#/teach/assignment/a1/student/s1", "This page is not ready yet."],
  ["#/join", "Join your class"],
  ["#/join/ABCD2345", "Join your class"],
  ["#/class", "No class yet"],
  ["#/class/a1", "Join the class again to continue."],
  ["#/library", "The library is not ready yet"],
  ["#/library/loops-sum?topic=loops&level=1", "The library is not ready yet"],
];

await page.goto(url);
await page.getByRole("heading").first().waitFor();
const before = new Set(await scripts());
ok(!(await page.getByRole("link", { name: "Library" }).count()), "the library link is hidden while the library is not ready");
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
ok(loaded.some((s) => /\/library-/.test(s)), "the library loads when its route opens");
await end();
