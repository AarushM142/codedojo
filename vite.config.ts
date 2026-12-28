import { resolve } from "node:path";
import { defineConfig, normalizePath, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { build } from "esbuild";

/** Bundles the exercise runner into one string, so it can run inside a sandboxed srcdoc iframe with no network. */
function runner(): Plugin {
  const id = "\0virtual:runner";
  return {
    name: "exercise-runner",
    resolveId: (s) => (s === "virtual:runner" ? id : null),
    async load(s) {
      if (s !== id) return null;
      const out = await build({
        entryPoints: ["src/runner/entry.ts"], bundle: true, minify: true, write: false, format: "iife", target: "es2022",
        define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, metafile: true, charset: "ascii",
      });
      for (const f of Object.keys(out.metafile.inputs)) if (f.startsWith("src/")) this.addWatchFile(normalizePath(resolve(f)));
      const code = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
      return `export default ${JSON.stringify(code)}`;
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), runner()],
  build: { chunkSizeWarningLimit: 2500 },
  server: { proxy: { "/api": "http://localhost:8787" } },
});
