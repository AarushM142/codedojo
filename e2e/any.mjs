// Defend any function: samples, own code, assignment links and hostile input.
import { answerAll, engine, ok, root, roundFor, setFile, start, startClock } from "./lib.mjs";

const { samples } = await engine();

const { url, visitor, watch, end } = await start(4196);
const page = watch(await (await visitor()).newPage());
const shot = (name) => page.screenshot({ path: `${root}screenshots/${name}.png`, fullPage: true });
const ask = () => page.getByRole("button", { name: "Ask me three questions" }).click();
const calls = page.getByRole("textbox", { name: "Example calls" });

const began = Date.now();
await page.goto(url);
await page.getByRole("link", { name: "Defend any function" }).last().click();
await page.getByRole("button", { name: "Binary search" }).click();
await page.waitForTimeout(200);
await shot("10-any");
await ask();
const qs = await startClock(page, await roundFor(samples[0].code, samples[0].calls));
ok(Date.now() - began < 60000, `from Home to the first question with a sample in ${((Date.now() - began) / 1000).toFixed(1)} seconds, without reading time`);
ok((await page.locator(".snippet .add").innerText()).includes("low < high"), "the first question changes <= to <");
await answerAll(page, qs, 1, async (step) => { if (step === "reveal-1") ok((await page.locator(".reveal").innerText()).includes("The two differ only when the sides are equal"), "a wrong answer says why, not only what happened"); if (step === "question-1") await shot("11-any-question"); if (step === "reveal-1") await shot("12-any-reveal"); if (step === "question-3") await shot("13-any-which-calls"); });
ok(await page.getByText("You predicted 2 of 3").isVisible(), "one wrong prediction scores 2 of 3");
await page.getByRole("button", { name: "Take a new round" }).click();
const again = await startClock(page, await roundFor(samples[0].code, samples[0].calls, qs.map((q) => q.id)));
ok(again.every((q) => !qs.some((f) => f.id === q.id)), "the second round asks new questions");
await page.getByRole("button", { name: "Leave this round" }).click();
await page.getByRole("button", { name: "Back to the code" }).click();
ok((await page.locator(".cm-content").innerText()).includes("binarySearch"), "the code is still there after leaving a round");

for (const sample of [samples[1], samples[2]]) {
  await page.getByRole("button", { name: sample.name }).click();
  await ask();
  await answerAll(page, await startClock(page, await roundFor(sample.code, sample.calls)));
  ok(await page.getByRole("heading", { name: "Defended" }).isVisible(), `${sample.name}: three right answers`);
  await page.getByRole("button", { name: "Back to the code" }).click();
}

const bad = [
  ["one-line function", "const unique = (list) => [...new Set(list)];", "unique([1, 1])\nunique([])", "too simple"],
  ["endless loop", "function f(n) {\n  while (true) n++;\n}", "f(1)\nf(2)", "never stops"],
  ["deep recursion", "function f(n) {\n  return f(n + 1);\n}", "f(1)\nf(2)", "never stops"],
  ["syntax error", "function f(n) {", "f(1)\nf(2)", "code.ts"],
  ["random result", "function f(n) {\n  return n * Math.random();\n}", "f(1)\nf(2)", "time or randomness"],
  ["one call only", "function f(n) {\n  return n;\n}", "f(1)", "2 to 5"],
  ["forged result", 'parent.postMessage({ type: "done", result: [] }, "*");\nfunction f(n) {\n  return n;\n}', "f(1)\nf(2)", "too simple"],
];
for (const [name, code, text, expected] of bad) {
  await setFile(page, "", code);
  await calls.fill(text);
  const t = Date.now();
  await ask();
  await page.locator(".compile", { hasText: expected }).waitFor({ timeout: 25000 });
  const alive = await page.evaluate(() => document.title);
  ok(alive === "Code Dojo", `${name}: explained in ${Date.now() - t} ms and the page still responds`);
}

// Code typed on a tablet, where the keyboard makes quotes curly.
const tablet = watch(await (await visitor({ viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true })).newPage());
await tablet.goto(`${url}#/any`);
const box = tablet.getByRole("textbox", { name: "Example calls" });
await setFile(tablet, "", "function size(word) {\n  let n = 0;\n  for (const c of word) if (c !== “ ”) n += 1;\n  if (n >= 5) return “big”;\n  if (n >= 3) return “middle”;\n  return “small”;\n}");
await box.fill("size(“hello”)\nsize(“a cat”)\nsize(‘hi’)");
ok((await box.getAttribute("autocapitalize")) === "off" && (await box.getAttribute("autocorrect")) === "off", "the calls box asks the keyboard not to capitalise or correct names");
const sizes = await tablet.evaluate(() => [".cm-content", ".anyform textarea"].map((s) => getComputedStyle(document.querySelector(s)).fontSize));
ok(sizes.every((s) => s === "16px"), `on a touch screen the code boxes use 16px text (${sizes})`);
await tablet.getByRole("button", { name: "Ask me three questions" }).click();
await startClock(tablet, []);
await tablet.getByRole("button", { name: "Leave this round" }).click();
await tablet.getByRole("button", { name: "Back to the code" }).click();
ok((await box.inputValue()).includes(`size("hello")`) && (await tablet.locator(".cm-content").innerText()).includes('return "small"'), "curly quotes run, and the boxes show the plain ones");
await setFile(tablet, "", "x");
await tablet.keyboard.press("Backspace");
for (const c of ["“", "a", "”"]) await tablet.keyboard.insertText(c);
ok((await tablet.locator(".cm-content").innerText()).trim() === '"a"', "a curly quote typed in the editor becomes a plain one");

// The instructor makes a link and a student opens it.
await page.getByRole("button", { name: "Binary search" }).click();
await page.getByText("For instructors: turn these calls").click();
await page.getByLabel("Title").fill('Lab 4 <img src=x onerror="document.title=1">');
await page.getByLabel("Instructions").fill("Write binarySearch(list, target).\nReturn the position, or -1.");
const href = await page.getByRole("link", { name: "Open it as a student" }).getAttribute("href");
const student = watch(await (await visitor()).newPage());
await student.goto(href);
ok(await student.getByRole("heading", { name: "Lab 4 <img" }).isVisible() && (await student.locator("main img").count()) === 0, "a title with HTML in it is shown as plain text");
ok((await student.locator(".calls li").count()) === 4 && (await student.locator("main textarea").count()) === 0, "the student sees the calls and cannot change them");
const studentCode = `function binarySearch(list, target) {
  let start = 0, end = list.length;
  while (start < end) {
    const middle = (start + end) >> 1;
    if (list[middle] < target) start = middle + 1;
    else end = middle;
  }
  return list[start] === target ? start : -1;
}`;
await setFile(student, "", studentCode);
await student.getByRole("button", { name: "Ask me three questions" }).click();
const other = await startClock(student, await roundFor(studentCode, samples[0].calls));
ok(other.every((q) => !qs.some((f) => f.id === q.id && q.id.startsWith("value"))), "a different correct answer gets different questions");
await answerAll(student, other);
ok(await student.getByRole("heading", { name: "Defended" }).isVisible(), "the assignment can be defended");
const link = Buffer.from(JSON.stringify(["Lab 4: binary search", "Write binarySearch(list, target).\nReturn the position, or -1 when it is missing.", "binarySearch([1, 3, 5], 5)", "binarySearch([1, 3, 5], 1)", "binarySearch([], 4)"])).toString("base64url");
await student.goto(`${url}#/any/${link}`);
await student.getByRole("heading", { name: "Lab 4: binary search" }).waitFor();
await student.screenshot({ path: `${root}screenshots/14-assignment.png`, fullPage: true });
for (const link of ["%3Cscript%3E", "a".repeat(9000), Buffer.from('["t","i","f(1)",{}]').toString("base64")]) {
  await student.goto(`${url}#/any/${link}`);
  ok(await student.getByText("This assignment link does not work").isVisible(), `a bad link is refused: ${link.slice(0, 20)}`);
}
await end();
