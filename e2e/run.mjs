// Runs the browser tests in e2e/, all at once, each on its own port. `npm run e2e` runs every test it finds;
// `npm run e2e -- learn/library` runs e2e/learn/library.mjs only. Run `npm run build` first.
import { readdirSync, existsSync } from "node:fs";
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

const results = await Promise.all(files.map(runOne));
let failed = 0;
for (const { name, code, output } of results) {
  console.log(`\n=== e2e/${name} (${code === 0 ? "passed" : `failed, exit ${code}`}) ===`);
  process.stdout.write(output);
  if (code !== 0) failed++;
}
console.log(`\n${results.length - failed} of ${results.length} browser tests passed`);
process.exit(failed === 0 ? 0 : 1);
