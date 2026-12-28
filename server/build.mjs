// Bundles the server and the runner that goes inside the Deno process. `npm run build:server` writes dist-server/.
import { build } from "esbuild";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("..", import.meta.url));

// src/runner/defence.ts imports the browser test harness (React) for its own probes. The server never runs those, and
// the mutation list it shares with the pack is plain data, so the runner gets a stub instead of React.
const PROBE_STUB = "export const runProbe = () => { throw new Error(\"Probes run in the browser only.\"); };\nexport const runSuite = runProbe;\n";
const withoutHarness = {
  name: "without-harness",
  setup(b) {
    b.onResolve({ filter: /^\.\/harness$/ }, (args) =>
      args.importer.endsWith("defence.ts") ? { path: "harness", namespace: "stub" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: PROBE_STUB, loader: "js" }));
  },
};

/** The runner uses no Node built-ins: it runs in Deno, with no permissions. */
export async function buildRunner(outfile) {
  await build({
    entryPoints: [`${here}runner/js.ts`],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    outfile,
    logLevel: "silent",
    plugins: [withoutHarness],
  });
}

/** The API, and the runner next to it as runner-js.js, which the API starts. */
export async function buildServer(outdir) {
  await build({
    entryPoints: [`${here}main.ts`],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    outfile: `${outdir}/main.js`,
    logLevel: "silent",
    // pg and other CommonJS packages call require(); an ES module bundle has no require, so give it one.
    banner: { js: "import { createRequire as __createRequire } from \"node:module\"; const require = __createRequire(import.meta.url);" },
  });
  await buildRunner(`${outdir}/runner-js.js`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildServer(`${root}dist-server`);
}
