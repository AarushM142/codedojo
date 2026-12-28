// Runs the browser tests in e2e/, all at once, except the ones that share the API's port. `npm run e2e` runs every test it finds;
// `npm run e2e -- learn/library` runs e2e/learn/library.mjs only. Run `npm run build` first.
import { readdirSync, existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, relative, resolve } from "node:path";

const dir = fileURLToPath(new URL(".", import.meta.url));
const helpers = new Set(["run.mjs", "lib.mjs", "make-samples.mjs"]);

function findTests(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return findTests(path);
    return entry.name.endsWith(".mjs") && !helpers.has(entry.name) ? [path] : [];
  });
}

const wanted = process.argv[2];
let files;
if (wanted) {
  const file = resolve(dir, `${wanted}.mjs`);
  if (!file.startsWith(dir) || !existsSync(file)) {
    console.error(`No browser test named "${wanted}" (looked for e2e/${wanted}.mjs)`);
    process.exit(1);
  }
  files = [file];
} else {
  files = findTests(dir).sort();
}
if (files.length === 0) {
  console.error("No browser tests found in e2e/");
  process.exit(1);
}

function runOne(file) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [file], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    let output = "";
    child.stdout.on("data", (d) => { output += d; });
    child.stderr.on("data", (d) => { output += d; });
    child.on("close", (code) => done({ name: relative(dir, file).replaceAll("\\", "/"), code, output }));
  });
}

// The class tests that start the API all use its one port, so they take turns. The rest run at once.
const sharesPort = (file) => /\bAPI_PORT\b|\b8787\b|class\/lib\.mjs|from "\.\/lib\.mjs"/.test(readFileSync(file, "utf8")) && relative(dir, file).replaceAll("\\", "/").startsWith("class/");
async function inTurn(list) {
  const done = [];
  for (const file of list) done.push(await runOne(file));
  return done;
}
// The board test times a page (AC-4.5), so it runs on its own after the rest, not against them.
const timed = (file) => relative(dir, file).replaceAll("\\", "/") === "class/board.mjs";
const rest = files.filter((f) => !timed(f));
const [apart, together] = await Promise.all([inTurn(rest.filter(sharesPort)), Promise.all(rest.filter((f) => !sharesPort(f)).map(runOne))]);
const alone = await inTurn(files.filter(timed));
const results = [...together, ...apart, ...alone].sort((a, b) => a.name.localeCompare(b.name));
let failed = 0;
for (const { name, code, output } of results) {
  console.log(`\n=== e2e/${name} (${code === 0 ? "passed" : `failed, exit ${code}`}) ===`);
  process.stdout.write(output);
  if (code !== 0) failed++;
}
console.log(`\n${results.length - failed} of ${results.length} browser tests passed`);
process.exit(failed === 0 ? 0 : 1);
