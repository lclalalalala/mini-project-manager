#!/usr/bin/env node
import { access, cp, mkdir, writeFile } from "node:fs/promises";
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
    if (await exists(path)) {
      usage(1, `Refusing to overwrite existing file: ${path}\nUse --force to overwrite.`);
    }
  }
}

await mkdir(projectDir, { recursive: true });
await cp(assetHtml, htmlFile, { force: true });
await copyOptional(join(assetsDir, "THIRD_PARTY_NOTICES.md"), join(projectDir, "THIRD_PARTY_NOTICES.md"), options.force);
await copyOptional(join(assetsDir, "licenses"), join(projectDir, "licenses"), options.force);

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

await writeFile(projectFile, `${JSON.stringify(document, null, 2)}\n`, "utf8");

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

async function copyOptional(source, target, force) {
  if (!(await exists(source))) return;
  if (!force && (await exists(target))) return;
  await cp(source, target, { recursive: true, force: true });
}

