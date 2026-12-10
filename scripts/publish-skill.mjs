#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = join(root, "skill", "mini-pm");
const sourceAssets = join(sourceDir, "assets");
const distDir = join(root, "dist");
const publishedDir = join(distDir, "mini-pm");
const zipPath = join(distDir, "mini-pm.zip");
const builtHtml = join(distDir, "project-manager.html");
const builtNotices = join(distDir, "THIRD_PARTY_NOTICES.md");
const builtLicenses = join(distDir, "licenses");

await ensureFile(join(sourceDir, "SKILL.md"), "Source SKILL.md is missing.");
await ensureFile(join(sourceDir, "scripts", "init-project.mjs"), "Source init script is missing.");
await ensureFile(join(sourceDir, "scripts", "validate-project.mjs"), "Source validator is missing.");
await ensureFile(builtHtml, "Built HTML is missing. Run `npm run build` first.");
await ensureFile(builtNotices, "Built third-party notices are missing. Run `npm run build` first.");

await mkdir(sourceAssets, { recursive: true });
await cp(builtHtml, join(sourceAssets, "project-manager.html"), { force: true });
await cp(builtNotices, join(sourceAssets, "THIRD_PARTY_NOTICES.md"), { force: true });
await rm(join(sourceAssets, "licenses"), { recursive: true, force: true });
if (await exists(builtLicenses)) {
  await cp(builtLicenses, join(sourceAssets, "licenses"), { recursive: true, force: true });
}

await rm(publishedDir, { recursive: true, force: true });
await rm(zipPath, { force: true });
await cp(sourceDir, publishedDir, { recursive: true, force: true });

const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const html = await readFile(join(publishedDir, "assets", "project-manager.html"));
const validator = await readFile(join(publishedDir, "scripts", "validate-project.mjs"));
let sourceCommit = null;
let sourceDirty = false;
try {
  sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  sourceDirty = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim().length > 0;
} catch {
  // Publishing does not require a git checkout.
}

const manifest = {
  name: "mini-pm",
  version: packageJson.version,
  publishedAt: new Date().toISOString(),
  sourceHead: sourceCommit,
  sourceCommit: sourceDirty ? null : sourceCommit,
  sourceDirty,
  html: "assets/project-manager.html",
  htmlBytes: html.length,
  htmlSha256: sha256(html),
  validator: "scripts/validate-project.mjs",
  validatorBytes: validator.length,
  validatorSha256: sha256(validator)
};
await writeFile(join(publishedDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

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

async function exists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function ensureFile(path, message) {
  try {
    await access(path, constants.R_OK);
  } catch {
    throw new Error(`${message}\nExpected: ${path}`);
  }
}

