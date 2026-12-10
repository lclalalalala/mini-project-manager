#!/usr/bin/env node
import { access, lstat, mkdir, open, readFile, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const skillDir = resolve(scriptDir, "..");
const assetsDir = join(skillDir, "assets");

const args = process.argv.slice(2);
const positional = [];
const options = { title: "", id: "", force: false };

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--title") options.title = args[++index] ?? "";
  else if (arg === "--id") options.id = args[++index] ?? "";
  else if (arg === "--force") options.force = true;
  else if (arg === "--help" || arg === "-h") usage(0);
  else if (arg.startsWith("-")) usage(1, `Unknown option: ${arg}`);
  else positional.push(arg);
}

const destination = positional[0];
if (!destination) usage(1, "Missing project directory.");
if (positional.length > 1) usage(1, "Only one project directory is allowed.");

const projectDir = resolve(process.cwd(), destination);
const projectTitle = options.title.trim() || basename(projectDir) || "Untitled Project";
const slug = slugify(options.id || projectTitle);
const projectFile = join(projectDir, "project-data.json");
const htmlFile = join(projectDir, "project-manager.html");
const assetHtml = join(assetsDir, "project-manager.html");

await ensureFile(assetHtml, "Missing HTML asset. Publish or rebuild the skill first.");

if (!options.force) {
  for (const path of [projectFile, htmlFile]) {
    const state = await lstatOrNull(path);
    if (state?.isSymbolicLink()) {
      usage(1, `Refusing to overwrite symlink: ${path}`);
    }
    if (state) {
      usage(1, `Refusing to overwrite existing file: ${path}\nUse --force to overwrite.`);
    }
  }
}

const existingProjectDir = await lstatOrNull(projectDir);
if (existingProjectDir?.isSymbolicLink()) {
  usage(1, `Refusing to initialize through symlink: ${projectDir}`);
}
await mkdir(projectDir, { recursive: true });
await writeSafeFile(htmlFile, await readFile(assetHtml), { force: options.force });
await copyOptionalFile(join(assetsDir, "THIRD_PARTY_NOTICES.md"), join(projectDir, "THIRD_PARTY_NOTICES.md"));
await copyOptionalDirectory(join(assetsDir, "licenses"), join(projectDir, "licenses"));

const document = {
  schemaVersion: "1.0.0",
  revision: 1,
  updatedAt: new Date().toISOString(),
  project: {
    id: slug.startsWith("proj-") ? slug : `proj-${slug}`,
    title: projectTitle,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
  },
  tasks: []
};

await writeSafeFile(projectFile, `${JSON.stringify(document, null, 2)}\n`, { force: options.force });

console.log(JSON.stringify({
  ok: true,
  projectDir,
  html: htmlFile,
  data: projectFile,
  projectId: document.project.id,
  title: document.project.title,
  next: [
    `node "${join(skillDir, "scripts", "validate-project.mjs")}" "${projectFile}"`,
    `open "${htmlFile}"`
  ]
}, null, 2));

function usage(code, message = "") {
  if (message) console.error(message);
  console.error(`
Usage:
  node scripts/init-project.mjs <project-dir> [--title "Project Name"] [--id project-id] [--force]

Creates:
  <project-dir>/project-manager.html
  <project-dir>/project-data.json
  <project-dir>/THIRD_PARTY_NOTICES.md
  <project-dir>/licenses/
`.trim());
  process.exit(code);
}

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "project";
}

async function lstatOrNull(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function ensureFile(path, message) {
  try {
    await access(path, constants.R_OK);
  } catch {
    throw new Error(`${message}\nExpected: ${path}`);
  }
}

async function copyOptionalFile(source, target) {
  const state = await lstatOrNull(source);
  if (!state) return;
  const targetState = await lstatOrNull(target);
  if (targetState?.isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symlink: ${target}`);
  }
  if (targetState && !options.force) return;
  await writeSafeFile(target, await readFile(source), { force: options.force });
}

async function copyOptionalDirectory(source, target) {
  const sourceState = await lstatOrNull(source);
  if (!sourceState) return;
  if (!sourceState.isDirectory()) throw new Error(`Expected a directory: ${source}`);
  const targetState = await lstatOrNull(target);
  if (targetState?.isSymbolicLink()) {
    throw new Error(`Refusing to write through symlink: ${target}`);
  }
  if (targetState && !options.force) return;
  if (targetState && !targetState.isDirectory()) {
    throw new Error(`Refusing to replace non-directory: ${target}`);
  }
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const childSource = join(source, entry.name);
    const childTarget = join(target, entry.name);
    if (entry.isDirectory()) {
      await copyOptionalDirectory(childSource, childTarget);
    } else if (entry.isFile()) {
      await writeSafeFile(childTarget, await readFile(childSource), { force: options.force });
    } else {
      throw new Error(`Refusing to copy unsupported entry: ${childSource}`);
    }
  }
}

async function writeSafeFile(path, data, { force }) {
  const state = await lstatOrNull(path);
  if (state?.isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symlink: ${path}`);
  }
  if (state && !force) {
    throw new Error(`Refusing to overwrite existing file: ${path}`);
  }
  if (state?.isDirectory()) {
    throw new Error(`Refusing to replace a directory: ${path}`);
  }
  const flags = constants.O_WRONLY
    | constants.O_CREAT
    | constants.O_TRUNC
    | (constants.O_NOFOLLOW ?? 0)
    | (force ? 0 : constants.O_EXCL);
  const handle = await open(path, flags, 0o666);
  try {
    await handle.writeFile(data);
  } finally {
    await handle.close();
  }
}

