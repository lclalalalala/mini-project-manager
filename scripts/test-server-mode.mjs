#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverScript = join(root, "skill", "mini-pm", "scripts", "serve-project.mjs");
const demo = join(root, "examples", "demo-project.json");
const tempDir = await mkdtemp(join(tmpdir(), "mini-pm-server-"));
const projectOne = join(tempDir, "project-data.json");
await copyFile(demo, projectOne);

let server;
try {
  const { url, output } = await startServer(tempDir);
  const health = await (await fetch(`${url}/api/health`)).json();
  assert.equal(health.mode, "server");
  const projectList = await (await fetch(`${url}/api/projects`)).json();
  assert.equal(projectList.projects.length, 1);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "load" });
    await page.locator("#workspace").waitFor({ state: "visible" });
    assert.equal(await page.locator("#welcome").isHidden(), true);
    assert.equal(await page.locator("#server-picker").isHidden(), true);
    assert.equal(await page.locator('[data-view="gantt"]').getAttribute("aria-selected"), "true");

    const second = JSON.parse(await readFile(projectOne, "utf8"));
    second.project.id = "proj-second";
    second.project.title = "Second Project";
    second.revision = 1;
    await writeFile(
      join(tempDir, "project-two.json"),
      `${JSON.stringify(second, null, 2)}\n`,
      "utf8"
    );

    await page.reload({ waitUntil: "load" });
    await page.locator("#server-picker").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-server-file]").count(), 2);
    await page.locator('[data-server-file="project-two.json"]').click();
    await page.locator("#workspace").waitFor({ state: "visible" });
    assert.equal(await page.locator('[data-view="gantt"]').getAttribute("aria-selected"), "true");
    assert.ok((await page.locator("#project-title").textContent())?.includes("Second Project"));
  } finally {
    await browser.close();
  }

  const current = JSON.parse(await readFile(projectOne, "utf8"));
  const next = structuredClone(current);
  next.revision += 1;
  next.updatedAt = new Date().toISOString();
  next.project.title = "Server Save";
  const response = await fetch(`${url}/api/project?file=project-data.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ baseRevision: current.revision, document: next })
  });
  assert.equal(response.status, 200);
  const saved = JSON.parse(await readFile(projectOne, "utf8"));
  assert.equal(saved.project.title, "Server Save");

  console.log(JSON.stringify({ ok: true, url, output }, null, 2));
} finally {
  server?.kill("SIGTERM");
  await rm(tempDir, { recursive: true, force: true });
}

function startServer(directory) {
  return new Promise((resolveStart, reject) => {
    const child = spawn(
      process.execPath,
      [serverScript, directory, "--port", "0"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    server = child;
    let output = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`server timeout\n${output}\n${stderr}`));
    }, 10000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/Open: (http:\/\/[^\s]+)\//);
      if (match) {
        clearTimeout(timer);
        resolveStart({ url: match[1], output: output.trim() });
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (!output.includes("Open:")) {
        reject(new Error(`server exited ${code}\n${output}\n${stderr}`));
      }
    });
  });
}
