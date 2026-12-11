#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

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
const expectedHtmlSha = process.env.E2E_SKILL_HTML_SHA;
if (sha256(html) !== sha256(skillHtml)) {
  throw new Error("Project HTML does not match the skill asset");
}
if (expectedHtmlSha) {
  if (sha256(html) !== expectedHtmlSha) throw new Error("Project HTML was modified during the E2E run");
  if (sha256(skillHtml) !== expectedHtmlSha) throw new Error("Skill HTML asset was modified during the E2E run");
}
const htmlStat = await stat(htmlPath);
if (htmlStat.size < 1_000_000) {
  throw new Error(`HTML asset unexpectedly small: ${htmlStat.size}`);
}

const document = JSON.parse(await readFile(jsonPath, "utf8"));
assertDocument(document);

console.log(JSON.stringify({
  ok: true,
  projectDir,
  htmlBytes: htmlStat.size,
  htmlSha256: sha256(html),
  revision: document.revision,
  tasks: document.tasks.length,
  summaries: document.tasks.filter((task) => task.type === "summary").length,
  milestones: document.tasks.filter((task) => task.type === "milestone").length
}, null, 2));

function assertDocument(document) {
  if (document.project?.title !== "Website Launch") {
    throw new Error(`Unexpected project title: ${document.project?.title}`);
  }
  if (document.schemaVersion !== "1.0.0") throw new Error("Wrong schemaVersion");
  if (document.revision < 2) {
    throw new Error(`Expected revision >= 2, got ${document.revision}`);
  }
  if (Number.isNaN(Date.parse(document.updatedAt))) throw new Error("updatedAt is not a valid timestamp");
  const startedAt = process.env.E2E_STARTED_AT ? Date.parse(process.env.E2E_STARTED_AT) : NaN;
  if (Number.isFinite(startedAt) && Date.parse(document.updatedAt) < startedAt - 5_000) {
    throw new Error(`updatedAt was not refreshed during this test: ${document.updatedAt}`);
  }
  const initAt = process.env.E2E_INIT_AT ? Date.parse(process.env.E2E_INIT_AT) : NaN;
  if (Number.isFinite(initAt) && Date.parse(document.updatedAt) <= initAt) {
    throw new Error(`updatedAt was not refreshed after project initialization: ${document.updatedAt}`);
  }
  if (document.tasks?.length !== 9) {
    throw new Error(`Expected 9 tasks, got ${document.tasks?.length}`);
  }

  const byId = new Map(document.tasks.map((task) => [task.id, task]));
  for (const removed of ["task-spike", "task-spike-child"]) {
    if (byId.has(removed)) throw new Error(`Deleted task still present: ${removed}`);
  }
  for (const task of document.tasks) {
    for (const dependency of task.dependsOn ?? []) {
      if (!byId.has(dependency.taskId)) {
        throw new Error(`Task ${task.id} references missing dependency ${dependency.taskId}`);
      }
      if (dependency.taskId === "task-spike" || dependency.taskId === "task-spike-child") {
        throw new Error(`Dependency still references deleted task: ${task.id} -> ${dependency.taskId}`);
      }
    }
  }

  const root = expectTask(byId, "task-root", "summary");
  expectValues(root, {
    title: "Website Launch",
    parentId: null,
    order: 10,
    status: "doing",
    progress: 0,
    assignee: "Program"
  });

  const discovery = expectTask(byId, "task-discovery", "summary");
  expectValues(discovery, {
    title: "Discovery",
    parentId: "task-root",
    order: 20,
    status: "doing",
    progress: 0,
    assignee: "Research Lead"
  });

  const research = expectTask(byId, "task-research", "task");
  expectValues(research, {
    title: "Research",
    parentId: "task-discovery",
    order: 10,
    status: "done",
    progress: 100,
    start: "2026-01-05",
    end: "2026-01-07",
    durationDays: 3,
    assignee: "Research"
  });
  expectDependencies(research, []);

  const requirements = expectTask(byId, "task-requirements", "task");
  expectValues(requirements, {
    title: "Requirements",
    parentId: "task-discovery",
    order: 20,
    status: "done",
    progress: 100,
    start: "2026-01-08",
    end: "2026-01-09",
    durationDays: 2,
    assignee: "Product Team"
  });
  expectDependencies(requirements, [
    { taskId: "task-research", type: "FS", lagDays: 0, lagUnit: "calendar" }
  ]);

  const design = expectTask(byId, "task-design", "task");
  expectValues(design, {
    title: "Design",
    parentId: "task-root",
    order: 30,
    status: "doing",
    progress: 60,
    start: "2026-01-12",
    end: "2026-01-16",
    durationDays: 5,
    assignee: "Design Team"
  });
  if (
    design.artifact?.url !== "https://example.com/design-spec"
    || design.artifact?.note !== "Design specification"
  ) {
    throw new Error(`Task task-design artifact expected, got ${JSON.stringify(design.artifact)}`);
  }
  expectDependencies(design, [
    { taskId: "task-requirements", type: "FS", lagDays: 0, lagUnit: "calendar" }
  ]);

  const build = expectTask(byId, "task-build", "summary");
  expectValues(build, {
    title: "Build",
    parentId: "task-root",
    order: 40,
    status: "doing",
    progress: 0,
    assignee: "Engineering Team"
  });

  const frontend = expectTask(byId, "task-frontend", "task");
  expectValues(frontend, {
    title: "Frontend",
    parentId: "task-build",
    order: 10,
    status: "doing",
    progress: 50,
    start: "2026-01-19",
    end: "2026-01-30",
    durationDays: 12,
    assignee: "Web Team"
  });
  expectDependencies(frontend, [
    { taskId: "task-design", type: "FS", lagDays: 0, lagUnit: "calendar" }
  ]);

  const backend = expectTask(byId, "task-backend", "task");
  expectValues(backend, {
    title: "Backend",
    parentId: "task-build",
    order: 20,
    status: "blocked",
    progress: 40,
    start: "2026-01-20",
    end: "2026-01-29",
    durationDays: 10,
    assignee: "Backend Team"
  });
  expectDependencies(backend, [
    { taskId: "task-design", type: "FS", lagDays: 0, lagUnit: "calendar" }
  ]);

  const launch = expectTask(byId, "task-launch", "milestone");
  expectValues(launch, {
    parentId: "task-root",
    order: 50,
    title: "Public Launch",
    status: "todo",
    progress: 0,
    start: "2026-02-05",
    end: "2026-02-05",
    durationDays: 1,
    assignee: "Release Manager"
  });
  expectDependencies(launch, [
    { taskId: "task-frontend", type: "FS", lagDays: 0, lagUnit: "calendar" },
    { taskId: "task-backend", type: "FS", lagDays: 0, lagUnit: "calendar" }
  ]);
}

function expectTask(byId, id, type) {
  const task = byId.get(id);
  if (!task) throw new Error(`Task missing: ${id}`);
  if (task.type !== type) throw new Error(`Task ${id} should be ${type}, got ${task.type}`);
  return task;
}

function expectValues(task, expected) {
  for (const [key, value] of Object.entries(expected)) {
    if (task[key] !== value) {
      throw new Error(`Task ${task.id} ${key} expected ${JSON.stringify(value)}, got ${JSON.stringify(task[key])}`);
    }
  }
}

function expectDependencies(task, expected) {
  const actual = (task.dependsOn ?? [])
    .map(dependencyKey)
    .sort((left, right) => left[0].localeCompare(right[0]));
  const wanted = expected
    .map(dependencyKey)
    .sort((left, right) => left[0].localeCompare(right[0]));
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    throw new Error(`Task ${task.id} dependencies expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
  }
}

function dependencyKey(dependency) {
  return [
    dependency.taskId,
    dependency.type,
    dependency.lagDays ?? 0,
    dependency.lagUnit ?? "calendar"
  ];
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
