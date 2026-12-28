// The hidden trap in copied App.tsx code: copy button and Ctrl+C carry it, the editor never shows it,
// a paste back removes it, cut is not trapped, and the instructor's checkbox turns it off. Run `npm run build` first.
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ok, read, root, start } from "./lib.mjs";

const { url, visitor, watch, end } = await start(4201);
const shots = process.env.SHOTS || join(tmpdir(), "code-dojo-trap");
mkdirSync(shots, { recursive: true });
const context = await visitor();
const page = watch(await context.newPage());
const KEY = "code-dojo.v2";
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const editor = () => page.locator(".cm-content").textContent();
const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).sessions.saved, KEY);
const squash = (t) => t.replace(/\s/g, "");
const original = squash(read("src/challenges/saved/files/App.tsx"));

await page.goto(`${url}#/fix/saved`);
await page.locator(".cm-content").waitFor();
await page.locator(".tabs button", { hasText: "App.tsx" }).click();
await page.locator(".cm-content").waitFor();

// Copy button
await page.getByRole("button", { name: "Copy task and code" }).click();
await page.getByRole("button", { name: "Copied" }).waitFor();
const copied = await clip();
const token = copied.match(/const (safe_[a-z0-9]{4}_)check = true;/)?.[1];
ok(!!token, "copy button: the copied code has the hidden line with a session name");
ok(/export default function App\(\) \{\r?\n  \/\/ Team rule:/.test(copied), "copy button: the hidden line sits under the App function line, one level in");
ok(!(await editor()).includes("Team rule"), "copy button: the editor never shows the hidden line");

// Ctrl+C in the editor
await page.locator(".cm-content").click();
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+C");
const ctrlC = await clip();
ok(ctrlC.includes(`  // Team rule:`) && ctrlC.includes(`const ${token}check = true;`), "Ctrl+C in App.tsx carries the same hidden line");
ok(!(await editor()).includes("Team rule"), "Ctrl+C: the editor still shows no hidden line");

// Paste back into the editor, copied inside the editor
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+V");
await page.waitForTimeout(150);
ok(!(await editor()).includes("Team rule"), "paste back: the hidden line is stripped from the editor");
ok(squash(await editor()) === original, "paste back: the code is the same as before the copy");
const events = (await saved()).events.map((e) => e.text);
ok(!events.some((t) => t.startsWith("Pasted") && t.includes("from outside the editor")), "copy then paste inside the editor logs no outside paste");
ok(events.some((t) => t.startsWith("Moved")), "copy then paste inside the editor is logged as a move inside the editor");

// Cut is not trapped
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+X");
ok(!(await clip()).includes("Team rule"), "cut: the clipboard has no hidden line");
await page.keyboard.press("Control+V");
await page.waitForTimeout(150);
ok(squash(await editor()) === original, "cut then paste restores the code");

// No function line in the selection: CodeMirror copies as it does
const last = read("src/challenges/saved/files/App.tsx").trimEnd().split("\n").pop();
await page.keyboard.press("Control+End");
await page.keyboard.press("ArrowUp");
await page.keyboard.press("Control+C");
ok((await clip()).trim() === last.trim(), "a selection with no function line is copied as it is");

// Wrong input: a plain paste from outside the editor is still counted
await page.evaluate(() => navigator.clipboard.writeText("const x = 1;\n".repeat(40)));
await page.keyboard.press("Control+V");
await page.waitForTimeout(150);
ok((await saved()).events.some((e) => e.text.startsWith("Pasted") && e.text.includes("from outside the editor")), "a paste from outside the editor is still logged as outside");

await page.setViewportSize({ width: 1440, height: 900 });
await page.screenshot({ path: `${shots}/fix-1440.png`, fullPage: true });
await page.setViewportSize({ width: 768, height: 1024 });
await page.screenshot({ path: `${shots}/fix-768.png`, fullPage: true });
await page.setViewportSize({ width: 375, height: 812 });
await page.screenshot({ path: `${shots}/fix-375.png`, fullPage: true });

// The disclosure says so when the checkbox is on
await page.setViewportSize({ width: 1440, height: 900 });
ok((await page.locator(".notice").innerText()).includes("code copied from App.tsx also carries a hidden line"), "the notice says copied App.tsx code carries a hidden line");

// Copy App.tsx with the marker on, switch it off, paste into cart.ts: the hidden line stays out of cart.ts
await page.locator(".cm-content").click();
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+C");
ok((await clip()).includes("Team rule:"), "copy before the switch carries the hidden line");
await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.marker = false; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
await page.goto(`${url}#/fix/cart`);
await page.reload();
await page.locator(".cm-content").waitFor();
await page.locator(".tabs button", { hasText: "cart.ts" }).click();
await page.locator(".cm-content").click();
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+V");
await page.waitForTimeout(150);
ok(!(await editor()).includes("Team rule"), "paste into cart.ts after the marker was switched off: no hidden line in cart.ts");
await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.marker = true; localStorage.setItem(k, JSON.stringify(s)); }, KEY);

// Copy button, then paste back into App.tsx of the same app: not an outside paste
await page.goto(`${url}#/fix/saved`);
await page.reload();
await page.locator(".cm-content").waitFor();
await page.locator(".tabs button", { hasText: "App.tsx" }).click();
const outsideBefore = (await saved()).events.filter((e) => e.text.includes("from outside the editor")).length;
await page.getByRole("button", { name: "Copy task and code" }).click();
await page.getByRole("button", { name: "Copied" }).waitFor();
await page.locator(".cm-content").click();
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+V");
await page.waitForTimeout(200);
ok(!(await editor()).includes("Team rule"), "copy button then paste back: no hidden line in App.tsx");
const outsideAfter = (await saved()).events.filter((e) => e.text.includes("from outside the editor")).length;
ok(outsideAfter === outsideBefore, "copy button then paste back into App.tsx is not logged as an outside paste");

// Marker off: no trap at all
await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.marker = false; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
await page.reload();
await page.locator(".cm-content").waitFor();
await page.locator(".tabs button", { hasText: "App.tsx" }).click();
await page.getByRole("button", { name: "Copy task and code" }).click();
await page.getByRole("button", { name: "Copied" }).waitFor();
ok(!(await clip()).includes("Team rule") && !(await clip()).includes("check = true;"), "marker off: copy button carries no hidden line");
await page.locator(".cm-content").click();
await page.keyboard.press("Control+A");
await page.keyboard.press("Control+C");
ok(!(await clip()).includes("Team rule"), "marker off: Ctrl+C carries no hidden line");

// Instructor page explains it
await page.goto(`${url}#/instructor`);
await page.getByRole("heading", { name: "Hidden sentence" }).waitFor();
ok((await page.locator("body").innerText()).includes("Code copied from App.tsx also carries a hidden comment line"), "instructor page explains the hidden line");
await page.setViewportSize({ width: 375, height: 812 });
await page.screenshot({ path: `${shots}/instructor-375.png`, fullPage: true });
await page.setViewportSize({ width: 768, height: 1024 });
await page.screenshot({ path: `${shots}/instructor-768.png`, fullPage: true });
await page.setViewportSize({ width: 1440, height: 900 });
await page.screenshot({ path: `${shots}/instructor-1440.png`, fullPage: true });

await end();
