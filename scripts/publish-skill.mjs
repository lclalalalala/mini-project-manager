#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = join(root, "skill", "mini-pm");
const sourceAssets = join(sourceDir, "assets");
const distDir = join(root, "dist");
const publishedDir = join(distDir, "mini-pm");
const zipPath = join(distDir, "mini-pm.zip");
const builtHtml = join(distDir, "project-manager.html");

await ensureFile(join(sourceDir, "SKILL.md"), "Source SKILL.md is missing.");
await ensureFile(join(sourceDir, "scripts", "init-project.mjs"), "Source init script is missing.");
await ensureFile(join(sourceDir, "scripts", "validate-project.mjs"), "Source validator is missing.");
await ensureFile(builtHtml, "Built HTML is missing. Run `npm run build` first.");

await mkdir(sourceAssets, { recursive: true });
await cp(builtHtml, join(sourceAssets, "project-manager.html"), { force: true });

await rm(publishedDir, { recursive: true, force: true });
await rm(zipPath, { force: true });
await cp(sourceDir, publishedDir, { recursive: true, force: true });

const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const html = await readFile(join(publishedDir, "assets", "project-manager.html"));
const validator = await readFile(join(publishedDir, "scripts", "validate-project.mjs"));

const manifest = {
  name: "mini-pm",
  version: packageJson.version,
  packagedAt: new Date().toISOString(),
  html: "assets/project-manager.html",
  htmlBytes: html.length,
  htmlSha256: sha256(html),
  validator: "scripts/validate-project.mjs",
  validatorBytes: validator.length,
  validatorSha256: sha256(validator)
};
await writeFile(join(publishedDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
await assertNoDevelopmentContent(publishedDir);
await assertExactFiles(publishedDir);

execFileSync("zip", ["-qr", zipPath, "mini-pm", "-x", "*.DS_Store"], {
  cwd: distDir,
  stdio: "inherit"
});

const zip = await readFile(zipPath);
console.log(JSON.stringify({
  ok: true,
  folder: publishedDir,
  zip: zipPath,
  htmlBytes: html.length,
  htmlSha256: manifest.htmlSha256,
  validatorBytes: validator.length,
  validatorSha256: manifest.validatorSha256,
  zipBytes: zip.length,
  zipSha256: sha256(zip)
}, null, 2));

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function assertNoDevelopmentContent(directory) {
  const patterns = [
    /\bnpm\s+(?:run|install|test|ci)\b/i,
    /\b(?:vite|vitest|jest|playwright|typescript|tsc)\b/i,
    /\bdist\//
  ];
  for (const file of await listAllFiles(directory)) {
    const path = relative(directory, file).split("\\").join("/");
    if (
      /(^|\/)(?:tests?|__tests__|fixtures?)\//i.test(path) ||
      /\.(?:test|spec|e2e)\.[^/]+$/i.test(path) ||
      /^(?:test|smoke|e2e)[^/]*\.(?:mjs|js|ts|sh)$/i.test(path)
    ) {
      throw new Error(`Skill package contains test file ${path}`);
    }
    if (!/\.(?:md|mjs|json|txt)$/.test(file)) {
      continue;
    }
    const text = await readFile(file, "utf8");
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        throw new Error(`Skill package contains development reference ${pattern} in ${path}`);
      }
    }
  }
}

async function assertExactFiles(directory) {
  const expected = new Set([
    "README.md",
    "SKILL.md",
    "assets/project-manager.html",
    "examples/minimal-project.json",
    "manifest.json",
    "references/data-model.md",
    "scripts/init-project.mjs",
    "scripts/serve-project.mjs",
    "scripts/validate-project.mjs"
  ]);
  for (const file of await listAllFiles(directory)) {
    const path = relative(directory, file).split("\\").join("/");
    if (!expected.has(path)) {
      throw new Error(`Unexpected file in skill package: ${path}`);
    }
  }
}

async function listAllFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listAllFiles(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

async function ensureFile(path, message) {
  try {
    await access(path, constants.R_OK);
  } catch {
    throw new Error(`${message}\nExpected: ${path}`);
  }
}

