#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = join(root, "release");

run("build");
run("skill:publish");

const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const version = packageJson.version;
const sourceZip = join(root, "dist", "mini-pm.zip");
const targetZip = join(releaseDir, `mini-pm-v${version}.zip`);

await mkdir(releaseDir, { recursive: true });
await copyFile(sourceZip, targetZip);

const zip = await readFile(targetZip);
const sha256 = createHash("sha256").update(zip).digest("hex");

const manifest = {
  name: "mini-pm",
  version,
  packagedAt: new Date().toISOString(),
  zip: `release/mini-pm-v${version}.zip`,
  zipBytes: zip.length,
  zipSha256: sha256
};
await writeFile(join(releaseDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(JSON.stringify({ ok: true, folder: releaseDir, ...manifest }, null, 2));

function run(script) {
  execFileSync("npm", ["run", script], { cwd: root, stdio: "inherit" });
}
