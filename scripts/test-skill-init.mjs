#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, readdir, rm, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const initializer = join(root, "skill", "mini-pm", "scripts", "init-project.mjs");
const tempDir = await mkdtemp(join(tmpdir(), "mini-pm-init-"));

try {
  const projectDir = join(tempDir, "existing");

  const result = spawnSync(
    process.execPath,
    [initializer, projectDir, "--title", "Existing Project"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.deepEqual(
    (await readdir(projectDir)).sort(),
    ["project-data.json", "project-manager.html"]
  );

  const duplicate = spawnSync(
    process.execPath,
    [initializer, projectDir, "--title", "Duplicate"],
    { encoding: "utf8" }
  );
  assert.notEqual(duplicate.status, 0, "existing files should require --force");

  const forceResult = spawnSync(
    process.execPath,
    [initializer, projectDir, "--title", "Replaced Project", "--force"],
    { encoding: "utf8" }
  );
  assert.equal(forceResult.status, 0, forceResult.stderr || forceResult.stdout);
  assert.equal(
    JSON.parse(await readFile(join(projectDir, "project-data.json"), "utf8")).project.title,
    "Replaced Project"
  );

  const danglingDir = join(tempDir, "dangling");
  const danglingTarget = join(tempDir, "outside-dangling.json");
  await mkdir(danglingDir);
  await symlink(danglingTarget, join(danglingDir, "project-data.json"));
  const danglingResult = spawnSync(
    process.execPath,
    [initializer, danglingDir, "--title", "Dangling"],
    { encoding: "utf8" }
  );
  assert.notEqual(danglingResult.status, 0, "dangling symlink should be rejected");
  await assert.rejects(access(danglingTarget), "dangling symlink target must not be created");

  const forcedSymlinkDir = join(tempDir, "forced-symlink");
  const forcedTarget = join(tempDir, "outside-forced.json");
  await mkdir(forcedSymlinkDir);
  await writeFile(forcedTarget, "keep\n", "utf8");
  await symlink(forcedTarget, join(forcedSymlinkDir, "project-data.json"));
  const forcedSymlinkResult = spawnSync(
    process.execPath,
    [initializer, forcedSymlinkDir, "--title", "Forced", "--force"],
    { encoding: "utf8" }
  );
  assert.notEqual(forcedSymlinkResult.status, 0, "symlink should be rejected even with --force");
  assert.equal(await readFile(forcedTarget, "utf8"), "keep\n");

  console.log(JSON.stringify({ ok: true, onlyTwoFiles: true }, null, 2));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
