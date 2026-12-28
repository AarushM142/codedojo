// Makes the made-up class in samples/ by using the app the way students would. Run `npm run build` first.
// The code and the right answers are real. Names, choices, times and counts are invented.
import { mkdirSync, writeFileSync } from "node:fs";
import { answerAll, downloaded, engine, read, root, roundFor, runChecks, setFile, start, startClock } from "./lib.mjs";

const { samples } = await engine();

const { url, visitor, watch, end } = await start(4195);
mkdirSync(`${root}samples`, { recursive: true });
const saved = { "App.tsx": read("src/challenges/saved/solution/App.tsx") };
const cart = { "App.tsx": read("src/challenges/cart/solution/App.tsx"), "cart.ts": read("src/challenges/cart/solution/cart.ts") };
const notes = { "server.ts": read("src/challenges/notes/solution/server.ts") };
const helper = (token) => cart["cart.ts"].replace("    return cart.map((item) =>\n      item.id === product.id ? { ...item, qty: item.qty + 1 } : item,\n    );", `    const ${token}raise = (item: Line) => (item.id === product.id ? { ...item, qty: item.qty + 1 } : item);\n    return cart.map(${token}raise);`);
const guard = (token) => notes["server.ts"].replaceAll("note.ownerId !== session.userId", `!${token}owns(note, session)`).replace("// Reads one note by its id.", `const ${token}owns = (note: Note, session: { userId: string }) => note.ownerId === session.userId;\n\n// Reads one note by its id.`);

const students = [
  { who: "A", app: "saved", files: () => saved, rounds: [0], minutes: 11, runs: 5, hints: 1 },
  { who: "B", app: "cart", files: (t) => ({ ...cart, "cart.ts": helper(t) }), paste: true, rounds: [3], minutes: 3, runs: 1 },
  { who: "C", app: "cart", files: () => cart, paste: true, rounds: [0], minutes: 9, runs: 3 },
  { who: "D", app: "notes", files: () => ({ "server.ts": notes["server.ts"].replace(/  \/\/ Only the owner may change it\.\n[\s\S]*?\n  \}\n\n/, "") }), rounds: [], minutes: 24, runs: 9, hints: 3 },
  { who: "E", app: "notes", files: (t) => ({ "server.ts": guard(t) }), rounds: [], minutes: 4, runs: 2 },
  { who: "F", app: "saved", files: () => saved, rounds: [2, 0], minutes: 16, runs: 6, hints: 2 },
  { who: "G", sample: "Binary search", rounds: [1] },
  { who: "H", sample: "Bubble sort", rounds: [2] },
];
for (const s of students) {
  const context = await visitor(), page = watch(await context.newPage());
  if (s.app) {
    await page.goto(`${url}#/fix/${s.app}`);
    await page.locator(".cm-content").waitFor();
    const token = await page.evaluate((id) => JSON.parse(localStorage["code-dojo.v2"]).sessions[id].token, s.app);
    for (const [name, text] of Object.entries(s.files(token))) await setFile(page, name, text, s.paste);
    const { fail } = await runChecks(page);
    console.log(s.who, "failing checks:", fail);
    if (s.rounds.length) await page.getByRole("link", { name: "Defend your fix" }).click();
  } else {
    await page.goto(`${url}#/any`);
    await page.getByRole("button", { name: s.sample }).click();
    await page.getByRole("button", { name: "Ask me three questions" }).click();
  }
  // Practice-any rounds are worked out here with the same engine, since the page does not send them back.
  const sample = s.sample ? samples.find((x) => x.name === s.sample) : undefined, asked = [];
  for (const [i, wrong] of s.rounds.entries()) {
    if (i) await page.getByRole("button", { name: "Take a new round" }).click();
    const qs = sample ? await roundFor(sample.code, sample.calls, asked) : undefined;
    await answerAll(page, await startClock(page, qs), wrong);
    if (qs) asked.push(...qs.map((q) => q.id));
  }
  await page.getByLabel("Your name").fill(`Sample student ${s.who}`);
  const proof = JSON.parse((await downloaded(page, /^Download my/)).text);
  Object.assign(proof, { sample: true, minutes: s.minutes ?? 0, runs: s.runs ?? 0, hints: s.hints ?? 0 });
  proof.rounds.forEach((r, i) => { r.at = Date.UTC(2026, 11, 26, 5, 30 + i * 10); r.answers.forEach((a, j) => { a.seconds = 24 + ((s.who.charCodeAt(0) * 7 + i * 13 + j * 17) % 45); }); });
  writeFileSync(`${root}samples/sample-student-${s.who.toLowerCase()}.json`, `${JSON.stringify(proof, null, 1)}\n`);
  await context.close();
}
await end();
