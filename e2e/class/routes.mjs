// Every class and library route opens with no console error, and the class pages load only when opened.
// The join and student class routes are real pages now, so they are checked for what they show.
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ok, start } from "../lib.mjs";

const { url, visitor, watch, end } = await start(4200);
const SHOTS = process.env.SHOTS ?? join(tmpdir(), "codedojo-account-shots");
mkdirSync(SHOTS, { recursive: true });
const page = watch(await (await visitor()).newPage());
// The teach pages ask the API for their sign-in settings. This test runs no API, so the settings are given here.
await page.route("**/api/config", (route) => route.fulfill({ json: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"] } }));
const scripts = () => page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.endsWith(".js")));

const routes = [
  ["#/teach", "Sign in to Code Dojo"],
  ["#/teach/enter/abc123", "Sign in to Code Dojo"],
  ["#/teach/class/c1", "Sign in to Code Dojo to open this class"],
  ["#/teach/class/c1/new", "New assignment"],
  ["#/teach/assignment/a1", "The board did not load."],
  ["#/teach/assignment/a1/edit", "Sign in to Code Dojo to open this assignment"],
  ["#/teach/assignment/a1/sheets", "The sheets did not load."],
  ["#/teach/assignment/a1/student/s1", "This record did not load."],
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
// Nobody signed in: the menu offers Log in, and no Settings or Log out. The home page loads no Supabase client.
const menu = page.locator("header.top nav");
ok((await menu.getByRole("link", { name: "Log in", exact: true }).getAttribute("href")) === "#/teach", "signed out, the menu has a Log in link to #/teach");
ok((await menu.getByRole("link", { name: "Settings", exact: true }).count()) === 0 && (await menu.getByRole("button", { name: "Log out" }).count()) === 0, "signed out, the menu has no Settings and no Log out");
ok(![...before].some((s) => /\/session-/.test(s)), "the home page does not load the Supabase client");
for (const width of [360, 375, 1440]) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(url);
  await page.getByRole("heading").first().waitFor();
  ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, `signed out, the menu fits at ${width}px with no sideways scroll`);
  const boxes = await menu.locator("a, button").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
  ok(boxes.every((b) => b.height >= 44 && b.x >= 0 && b.x + b.width <= width), `signed out, every menu target is at least 44px high and inside ${width}px`);
  await page.locator("header.top").screenshot({ path: join(SHOTS, `menu-${width}-nobody.png`) });
}
await page.setViewportSize({ width: 1440, height: 900 });
// #/settings with nobody signed in: the words and the two ways on.
await page.goto(`${url}#/settings`);
await page.getByRole("heading", { name: "Settings" }).waitFor();
ok((await page.getByRole("heading", { name: "You are not signed in." }).count()) === 1, "#/settings with nobody signed in says You are not signed in.");
ok((await page.locator("main").getByRole("link", { name: "Log in", exact: true }).getAttribute("href")) === "#/teach" && (await page.locator("main").getByRole("link", { name: "join a class" }).getAttribute("href")) === "#/join", "#/settings with nobody signed in links to log in and to join a class");
await page.screenshot({ path: join(SHOTS, "settings-1440-nobody.png"), fullPage: true });
await page.setViewportSize({ width: 375, height: 812 });
await page.screenshot({ path: join(SHOTS, "settings-375-nobody.png"), fullPage: true });
await page.setViewportSize({ width: 1440, height: 900 });
// The header links reach the class area. Each is found by its role and exact name, and the page it opens is checked.
for (const [name, route, words] of [["Practise", "#/practise", "Broken apps"], ["Teach a class", "#/teach", "Sign in to Code Dojo"], ["Join a class", "#/join", "Join your class"]]) {
  await page.goto(url);
  await page.getByRole("heading").first().waitFor();
  await page.locator("header.top nav").getByRole("link", { name, exact: true }).click();
  await page.getByText(words, { exact: false }).waitFor({ timeout: 10000 });
  ok(new URL(page.url()).hash === route, `the "${name}" header link opens ${route}`);
  ok((await page.locator("header.top nav").getByRole("link", { name, exact: true }).getAttribute("aria-current")) === "page", `the "${name}" header link is marked as the current page`);
}
// At 375px wide the home page does not scroll sideways, and both links sit inside the screen.
await page.setViewportSize({ width: 375, height: 812 });
await page.goto(url);
await page.getByRole("heading").first().waitFor();
ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 375, "the home page does not scroll sideways at 375px wide");
for (const name of ["Practise", "Teach a class", "Join a class"]) {
  const box = await page.locator("header.top nav").getByRole("link", { name, exact: true }).boundingBox();
  ok(!!box && box.x >= 0 && box.x + box.width <= 375, `the "${name}" link is visible inside 375px`);
}
await page.setViewportSize({ width: 1440, height: 900 });
// Each page load starts a new list of resources, so the scripts are collected after every route that is opened.
const seen = new Set();
for (const [route, words] of routes) {
  await page.goto(`${url}${route}`);
  await page.getByText(words, { exact: false }).waitFor({ timeout: 10000 });
  ok((await page.locator("main").count()) === 1 && (await page.locator("header.top").count()) === 1, `${route} shows its stub inside the page header`);
  for (const s of await scripts()) seen.add(s);
}
// The code in the address fills the class code field, which holds 6 characters.
await page.goto(`${url}#/join/ABCD2345`);
await page.getByRole("heading", { name: "Join your class" }).waitFor();
ok((await page.getByLabel("Class code", { exact: true }).inputValue()) === "ABCD23", "#/join/CODE fills the class code field with its first 6 characters");
// Practise lists the three broken apps, and each one opens. The example question on Home answers correctly.
await page.goto(`${url}#/practise`);
await page.getByRole("heading", { name: "Broken apps" }).waitFor();
const tiles = page.locator("main a.tile");
ok((await tiles.count()) === 3, "Practise lists the three broken apps");
const tileCount = await tiles.count();
for (let i = 0; i < tileCount; i++) {
  await page.goto(`${url}#/practise`);
  await page.getByRole("heading", { name: "Broken apps" }).waitFor();
  const href = await page.locator("main a.tile").nth(i).getAttribute("href");
  await page.locator("main a.tile").nth(i).click();
  // The Practise heading stays up until the app is drawn, so wait for it to go. If it never does, the check below fails.
  await page.locator("main h1", { hasText: /^Practise$/ }).waitFor({ state: "hidden", timeout: 10000 }).catch(() => {});
  await page.locator("main h1").first().waitFor({ timeout: 10000 });
  ok(new URL(page.url()).hash === href && (await page.locator("main h1").first().innerText()) !== "Practise", `the Practise tile ${href} opens its app`);
}
await page.goto(url);
await page.getByRole("heading", { name: "Your code is the examiner" }).waitFor();
await page.getByRole("button", { name: "Yes, it still finds it", exact: true }).click();
ok(await page.getByText("Not this time.", { exact: false }).isVisible(), "the example question says Yes is not this time");
await page.getByRole("button", { name: "No, it misses the last item", exact: true }).click();
ok(await page.getByText("Correct.", { exact: false }).isVisible(), "the example question answers No correctly");
// Vite names the chunk after its first file, so the class area is "class-<hash>.js" and the library "library-<hash>.js".
const loaded = [...seen].filter((s) => !before.has(s));
ok(![...before].some((s) => /\/class-/.test(s)), "the home page does not load the class area");
ok(loaded.some((s) => /\/class-/.test(s)), "the class area loads when a class route opens");
ok(loaded.some((s) => /\/library-/.test(s)), "the library loads when its route opens");
await end();
