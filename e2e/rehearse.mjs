// Follows the video script step by step, the way a presenter would.
import { readdirSync } from "node:fs";
import { ok, read, root, runChecks, start, startClock } from "./lib.mjs";

const { url, visitor, watch, end } = await start(4197);
const page = watch(await (await visitor()).newPage());
const stars = () => page.locator(".meta .stars").getAttribute("aria-label");

// 0:00 The page said Saved. The server said no.
await page.goto(url);
await page.getByRole("link", { name: "Start with a broken app" }).click();
const app = page.frameLocator(".frame iframe");
await app.getByLabel("Display name").fill("admin");
await app.getByRole("button", { name: "Save" }).click();
await app.getByText("Saved!").waitFor();
await page.locator(".log .error").waitFor();
ok(true, "0:00 the page says Saved! and the log shows the refusal");
await page.locator(".cm-content").click();
// Scroll until the line is on screen, then type at its start or end.
const goTo = async (text, key) => { for (let i = 0; i < 40 && !(await page.locator(".cm-line", { hasText: text }).count()); i++) await page.keyboard.press("PageDown"); await page.locator(".cm-line", { hasText: text }).first().click(); await page.keyboard.press(key); };
await goTo("saveProfile({ name: draft });", "Home");
await page.keyboard.type("await ");
ok((await runChecks(page)).fail === 1 && (await stars()).startsWith("1"), "0:12 await gives one star and leaves one check failing");
await goTo('setStatus("saving");', "End");
await page.keyboard.type("\nsetError(null);");
ok((await runChecks(page)).fail === 0 && (await stars()).startsWith("2"), "0:18 clearing the old error passes everything");

// 0:25 It works. But do I know why?
await page.getByRole("link", { name: "Defend your fix" }).click();
await startClock(page);
ok((await page.locator(".snippet .del").innerText()).includes("setError(null)"), "0:25 question 1 undoes setError(null)");
await page.locator(".option", { hasText: "A refused name does not say Saved!" }).click();
await page.getByRole("button", { name: "Lock in my prediction" }).click();
ok(await page.getByText("Not what happened").isVisible() && (await page.locator(".option.truth").innerText()).includes("The old reason goes away"), "0:40 the wrong guess is shown beside what really fails");

// 0:50 Now any function.
await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Practise" }).click();
await page.getByRole("link", { name: "Defend any function" }).first().click();
await page.getByRole("button", { name: "Binary search" }).click();
await page.getByRole("button", { name: "Ask me three questions" }).click();
await startClock(page);
ok((await page.locator(".snippet .del").innerText()).includes("low <= high") && (await page.locator(".snippet .add").innerText()).includes("low < high") && (await page.locator("h1").innerText()).includes("16], 16)"), "0:50 question 1 changes <= to < and asks for the last item");
await page.locator(".option", { hasText: /^-1$/ }).click();
await page.getByRole("button", { name: "Lock in my prediction" }).click();
ok(await page.getByText("You called it").isVisible(), "1:10 the scripted answer, -1, is right");

// 1:20 The instructor.
await page.getByRole("link", { name: "Teach a class" }).click();
await page.getByRole("link", { name: "Just looking? See a sample class" }).click();
const files = readdirSync(`${root}samples`).map((name) => ({ name, text: read(`samples/${name}`) }));
const dataTransfer = await page.evaluateHandle((list) => { const d = new DataTransfer(); for (const f of list) d.items.add(new File([f.text], f.name, { type: "application/json" })); return d; }, files);
await page.locator(".drop").dispatchEvent("drop", { dataTransfer });
await page.locator("tr.sample", { hasText: "Re-checked here" }).nth(7).waitFor({ timeout: 60000 });
const worst = page.locator("tr.sample", { hasText: "Sample student B" });
ok((await page.locator("tr.sample").first().innerText()).includes("Sample student B"), "1:25 Sample student B is at the top");
ok(await worst.getByRole("button", { name: "AI use suspected. Failed defence" }).isVisible(), "1:25 with the firm verdict");
await worst.getByRole("button").click();
await page.screenshot({ path: `${root}screenshots/17-sample-class.png`, fullPage: true });
await page.locator(".detail").getByRole("button", { name: "Viva sheet" }).click();
ok((await page.locator(".sheet").innerText()).includes("They said") && (await page.locator(".sheet .tag").innerText()) === "Sample", "1:35 the viva sheet is labelled as a sample");
await page.screenshot({ path: `${root}screenshots/18-viva-sheet.png`, fullPage: true });

// 1:45 Back to the home page for the close.
await page.getByRole("link", { name: "Code Dojo home" }).click();
await page.getByRole("heading", { name: "Your code is the examiner" }).waitFor();
ok(true, "1:45 the close");
await end();
