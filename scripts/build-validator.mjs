#!/usr/bin/env node
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "src", "cli", "validate-project.ts");
const outputDir = join(root, "skill", "mini-pm", "scripts");
const outputFile = join(outputDir, "validate-project.mjs");
const tempDir = join(root, ".validator-build");

await rm(tempDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

await build({
  configFile: false,
  root,
  logLevel: "warn",
  ssr: {
    noExternal: true
  },
  build: {
    ssr: true,
    target: "node20",
    outDir: tempDir,
    emptyOutDir: true,
    minify: true,
    lib: {
      entry,
      formats: ["es"],
      fileName: () => "validate-project.mjs"
    },
    rollupOptions: {
      external: ["node:fs/promises", "node:path"],
      output: {
        entryFileNames: "validate-project.mjs"
      }
    }
  }
});

const generated = await readFile(join(tempDir, "validate-project.mjs"), "utf8");
if (/(?:from|require\()\s*["']zod["']/.test(generated)) {
  throw new Error("Generated validator still imports zod; standalone publish would break.");
}
const banner = [
  "#!/usr/bin/env node",
  "// Standalone validator."
].join("\n");

const sourceStripped = generated
  .replace(/^#!.*\n/, "")
  .replace(/^\/\/ (?:src|node_modules)\/.*\.(?:ts|js)\n/gm, "")
  .replace(/^\/\/ @__NO_SIDE_EFFECTS__\n/gm, "")
  .replace(/\/\*[#@]__PURE__\*\//g, "");

await writeFile(outputFile, `${banner}\n${sourceStripped}`, "utf8");
await rm(tempDir, { recursive: true, force: true });

console.log(JSON.stringify({
  ok: true,
  output: outputFile,
  bytes: (await readFile(outputFile)).length
}, null, 2));
