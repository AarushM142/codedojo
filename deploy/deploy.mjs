// `npm run deploy`: sends the current folder to Railway as one service. Refuses unless the work is committed and the last run on main passed.
// Railway's CLI reference: `railway up --detach` (https://docs.railway.com/cli). The public address is not created here (AC-8.1).
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// The Railway project, environment and service. Passed to railway up explicitly, so the deploy does not depend on a link
// in this folder (a temporary rollback worktree has none). Override with DEPLOY_PROJECT_ID, DEPLOY_ENVIRONMENT, DEPLOY_SERVICE.
const PROJECT_ID = process.env.DEPLOY_PROJECT_ID ?? "dfb1c328-0fe9-45bf-a57b-1f8e5c618caf";
const ENVIRONMENT = process.env.DEPLOY_ENVIRONMENT ?? "production";
const SERVICE = process.env.DEPLOY_SERVICE ?? "codedojo";
const UP_TARGET = ["--project", PROJECT_ID, "--environment", ENVIRONMENT, "--service", SERVICE];
const CHECK = fileURLToPath(new URL("./check.mjs", import.meta.url));

function text(command, args) {
  return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

// dist-server/ is this build's output and is not in .gitignore yet (Lane A owns it), so it does not count as a change.
const dirty = text("git", ["status", "--porcelain"]).split("\n").filter((line) => line && !line.endsWith(" dist-server/")).join("\n");
if (dirty) fail("Uncommitted changes. Commit or stash them first, then deploy:\n" + dirty);

let lastRun;
try {
  lastRun = JSON.parse(text("gh", ["run", "list", "--branch", "main", "--limit", "1", "--json", "conclusion,status,headSha"]));
} catch {
  fail("Could not read the last run on main with gh. Check that gh is signed in.");
}
if (!lastRun[0] || lastRun[0].conclusion !== "success") {
  fail(`The last run on main is not a success (${lastRun[0]?.conclusion ?? "none"}). Fix it first.`);
}

const up = spawnSync("railway", ["up", "--detach", ...UP_TARGET], { stdio: "inherit" });
if (up.status !== 0) fail("railway up failed.");
// Record what went out, so that rollback knows which commit was deployed before this one (see deploy/rollback.mjs).
const tag = `deployed-${new Date().toISOString().replace(/[:.]/g, "-")}`;
text("git", ["tag", tag, "HEAD"]);
console.log(`Recorded deployment ${tag} at ${text("git", ["rev-parse", "--short", "HEAD"])}.`);

const address = process.env.DEPLOY_ADDRESS;
if (!address) {
  console.log("Deployed. No public address is set, so the check was not run. Once the owner has approved going public, run:");
  console.log("  node deploy/check.mjs <address>");
  process.exit(0);
}
const check = spawnSync(process.execPath, [CHECK, address], { stdio: "inherit" });
process.exit(check.status ?? 1);
