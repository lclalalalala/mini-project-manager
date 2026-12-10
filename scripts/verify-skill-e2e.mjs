import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const projectDir = resolve(process.argv[2] ?? "");
const skillDir = resolve(process.argv[3] ?? "");
if (!process.argv[2] || !process.argv[3]) {
  throw new Error("Usage: node scripts/verify-skill-e2e.mjs <project-dir> <skill-dir>");
}

const htmlPath = join(projectDir, "project-manager.html");
const jsonPath = join(projectDir, "project-data.json");
const skillHtmlPath = join(skillDir, "assets", "project-manager.html");
const html = await readFile(htmlPath);
const skillHtml = await readFile(skillHtmlPath);
if (sha256(html) !== sha256(skillHtml)) {
  throw new Error("Project HTML does not match the skill asset");
}
const htmlStat = await stat(htmlPath);
if (htmlStat.size < 1_000_000) throw new Error(`HTML asset unexpectedly small: ${htmlStat.size}`);

const document = JSON.parse(await readFile(jsonPath, "utf8"));
assertDocument(document);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
await context.addInitScript(() => {
  Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
});
const page = await context.newPage();
const externalRequests = [];
page.on("request", (request) => {
  if (/^https?:/i.test(request.url())) externalRequests.push(request.url());
});

try {
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.locator("#welcome-open").click();
  await page.locator("#file-input").setInputFiles(jsonPath);
  await page.locator("#workspace").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelectorAll(".task-table tbody tr").length === 5);

  const text = await page.locator(".task-table").textContent();
  for (const title of ["Skill E2E Launch", "Discovery", "Design", "Build", "Launch"]) {
    if (!text?.includes(title)) throw new Error(`Task missing in HTML: ${title}`);
  }

  await page.locator("[data-view='gantt']").click();
  await page.locator(".gantt_container").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelectorAll(".gantt_task_line").length >= 5);
  if (!(await page.locator(".gantt_task_line.gantt_milestone").count())) {
    throw new Error("Milestone missing from Gantt");
  }
  if (externalRequests.length) throw new Error(`External requests detected: ${externalRequests.join(", ")}`);

  console.log(JSON.stringify({
    ok: true,
    projectDir,
    htmlBytes: htmlStat.size,
    tasks: document.tasks.length,
    milestoneCount: 1,
    externalRequests: externalRequests.length
  }, null, 2));
} finally {
  await browser.close();
}

function assertDocument(document) {
  if (document.project?.title !== "Skill E2E Launch") {
    throw new Error(`Unexpected project title: ${document.project?.title}`);
  }
  if (document.schemaVersion !== "1.0.0") throw new Error("Wrong schemaVersion");
  if (document.revision !== 2) throw new Error(`Expected revision 2, got ${document.revision}`);
  if (Number.isNaN(Date.parse(document.updatedAt))) throw new Error("updatedAt is not a valid timestamp");
  if (document.tasks?.length !== 5) throw new Error(`Expected 5 tasks, got ${document.tasks?.length}`);
  const byId = new Map(document.tasks.map((task) => [task.id, task]));
  const root = byId.get("task-root");
  if (!root || root.type !== "summary" || root.parentId !== null) throw new Error("Root summary missing");

  const expected = [
    ["task-discovery", "2026-01-05", "2026-01-07", "done", 100],
    ["task-design", "2026-01-08", "2026-01-12", "doing", 60],
    ["task-build", "2026-01-13", "2026-01-20", "todo", 0]
  ];
  for (const [id, start, end, status, progress] of expected) {
    const task = byId.get(id);
    if (!task || task.parentId !== "task-root") throw new Error(`Task missing or wrong parent: ${id}`);
    if (task.start !== start || task.end !== end || task.status !== status || task.progress !== progress) {
      throw new Error(`Task values mismatch: ${id}`);
    }
  }
  const launch = byId.get("task-launch");
  if (!launch || launch.type !== "milestone" || launch.start !== "2026-01-21" || launch.end !== "2026-01-21") {
    throw new Error("Milestone is invalid");
  }
  if (byId.get("task-design")?.dependsOn?.[0]?.taskId !== "task-discovery") {
    throw new Error("Design dependency missing");
  }
  if (byId.get("task-build")?.dependsOn?.[0]?.taskId !== "task-design") {
    throw new Error("Build dependency missing");
  }
  if (launch.dependsOn?.[0]?.taskId !== "task-build") throw new Error("Milestone dependency missing");
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
