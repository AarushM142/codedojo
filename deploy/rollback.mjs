// `npm run rollback [address]`: deploys the previous recorded commit again, then runs deploy/check.mjs on it if an address is given.
// A second rollback goes forward again: it targets the deployment before the one now live, which is the one it just left.
// "Previous" means the latest deployed-* tag, made by deploy/deploy.mjs, whose commit differs from the one now live.
// The old commit is checked out in a temporary worktree, so its own Dockerfile and config are the ones built.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const tags = text("git", ["tag", "--list", "deployed-*"]).split("\n").filter(Boolean).sort();
if (tags.length < 2) fail(`Need at least two recorded deployments to roll back. Found ${tags.length}.`);
const current = tags[tags.length - 1];
const currentSha = text("git", ["rev-list", "-n", "1", current]);
let previous;
for (let i = tags.length - 2; i >= 0 && !previous; i--) {
  const sha = text("git", ["rev-list", "-n", "1", tags[i]]);
  if (sha !== currentSha) previous = { tag: tags[i], sha };
}
if (!previous) fail("No earlier deployment has a different commit from the current one.");
console.log(`Live: ${current} (${currentSha.slice(0, 7)}). Rolling back to: ${previous.tag} (${previous.sha.slice(0, 7)}).`);

// The old commit is built from a temporary worktree, so the working copy here is not touched.
const dir = mkdtempSync(join(tmpdir(), "codedojo-rollback-"));
text("git", ["worktree", "add", "--detach", dir, previous.sha]);
let up;
try {
  up = spawnSync("railway", ["up", "--detach", ...UP_TARGET, dir], { stdio: "inherit" });
} finally {
  spawnSync("git", ["worktree", "remove", "--force", dir], { stdio: "ignore" });
}
if (up.status !== 0) fail("railway up failed. Nothing is recorded as rolled back.");

const tag = `deployed-${new Date().toISOString().replace(/[:.]/g, "-")}`;
text("git", ["tag", tag, previous.sha]);
console.log(`Recorded rollback as ${tag} at ${previous.sha.slice(0, 7)}.`);

const address = process.argv[2] ?? process.env.DEPLOY_ADDRESS;
if (!address) {
  console.log("No address given, so the check was not run. Run: node deploy/check.mjs <address>");
  process.exit(0);
}
const check = spawnSync(process.execPath, [CHECK, address], { stdio: "inherit" });
process.exit(check.status ?? 1);
