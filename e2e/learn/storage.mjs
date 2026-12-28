// Full browser storage: the student is told, and can download the work that was not saved. Run `npm run build` first.
import { mkdirSync } from "node:fs";
import { downloaded, ok, setFile, start } from "../lib.mjs";

const { url, visitor, watch, end } = await start(Number(process.env.PORT ?? 4307));
const page = watch(await (await visitor()).newPage());
const notice = page.getByRole("alert").filter({ hasText: "not saved" });
const stored = () => page.evaluate(() => localStorage.getItem("code-dojo.v2") ?? "");
/** Fills the storage to the last character, so that no write can grow. */
const fill = () => page.evaluate(() => {
  let text = "x".repeat(1 << 22), n = 0;
  while (text.length) {
    try { localStorage.setItem(`filler${n}`, text); n++; } catch { text = text.slice(0, text.length >> 1); }
  }
});
const empty = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("filler")).forEach((k) => localStorage.removeItem(k)));
const shots = async (name) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
    const box = await notice.count() ? await notice.boundingBox() : null;
    if (box) ok(box.x >= 0 && box.x + box.width <= width, `${name}: the notice fits ${width} pixels`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
};
const work = async () => JSON.parse((await downloaded(page, "Download my work")).text);

await page.goto(`${url}#/fix/saved`);
await page.locator(".cm-content").waitFor();
await setFile(page, "App.tsx", "// while there is room");
ok((await notice.count()) === 0, "no notice while the work is saved");
await shots("saved");

await fill();
const long = `// typed with no room left\n${"// more of my work\n".repeat(20)}`;
await setFile(page, "App.tsx", long);
await notice.waitFor();
ok(true, "the notice appears when the storage is full");
ok(!(await stored()).includes("no room left"), "the new work is not in storage");
await shots("full");
const file = await downloaded(page, "Download my work");
ok(file.name === "code-dojo-saved-work.json", "the download has the same name as the one after a crash");
ok(JSON.parse(file.text).sessions.saved.files["App.tsx"].includes("no room left"), "the download holds the work that was not saved");

// Wrong input: code that is not JavaScript, with no room left.
await page.goto(`${url}#/any`);
await setFile(page, null, "def total(nums:\n  return (");
await page.locator("textarea").first().fill("total([1])\ntotal([])");
await page.getByRole("button", { name: "Ask me three questions" }).click();
await page.locator("p.compile[role=alert]").waitFor({ timeout: 60000 });
ok(await notice.isVisible(), "wrong input gets its own message, and the storage notice stays");
ok((await work()).drafts.own.code.startsWith("def total"), "wrong input is downloaded as typed, and the notice stays on another page");

// Interrupted: the download is pressed twice in a row, then the page is left and opened again.
await page.getByRole("button", { name: "Download my work" }).dblclick();
await page.goto(`${url}#/`);
ok((await work()).sessions.saved.files["App.tsx"].includes("no room left"), "moving between pages keeps the work and the notice");

await empty();
await page.goto(`${url}#/fix/saved`);
await page.locator(".cm-content").waitFor();
await setFile(page, "App.tsx", "// room again");
await notice.waitFor({ state: "detached" });
ok((await stored()).includes("room again") && (await stored()).includes("def total"), "once there is room, everything is saved and the notice goes");

await fill();
await setFile(page, "App.tsx", long);
await notice.waitFor();
await page.reload();
await page.locator(".cm-content").waitFor();
ok((await page.locator(".cm-content").innerText()).includes("room again"), "a reload goes back to the last saved work, as the notice warns");
await empty();
await end();
