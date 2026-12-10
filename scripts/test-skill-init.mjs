#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const initializer = join(root, "skill", "mini-pm", "scripts", "init-project.mjs");
const tempDir = await mkdtemp(join(tmpdir(), "mini-pm-init-"));

try {
  const projectDir = join(tempDir, "existing");
  const licensesDir = join(projectDir, "licenses");
  await mkdir(licensesDir, { recursive: true });
  await writeFile(join(projectDir, "THIRD_PARTY_NOTICES.md"), "user notice\n", "utf8");
  await writeFile(join(licensesDir, "zod-LICENSE.md"), "user license\n", "utf8");

  const result = spawnSync(
    process.execPath,
    [initializer, projectDir, "--title", "Existing Project"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(await readFile(join(projectDir, "THIRD_PARTY_NOTICES.md"), "utf8"), "user notice\n");
  assert.equal(await readFile(join(licensesDir, "zod-LICENSE.md"), "utf8"), "user license\n");
  assert.equal(JSON.parse(await readFile(join(projectDir, "project-data.json"), "utf8")).project.title, "Existing Project");

  const forceResult = spawnSync(
    process.execPath,
    [initializer, projectDir, "--title", "Replaced Project", "--force"],
    { encoding: "utf8" }
  );
  assert.equal(forceResult.status, 0, forceResult.stderr || forceResult.stdout);
  assert.notEqual(await readFile(join(projectDir, "THIRD_PARTY_NOTICES.md"), "utf8"), "user notice\n");

  console.log(JSON.stringify({ ok: true, preservedWithoutForce: true }, null, 2));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
