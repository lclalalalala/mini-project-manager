#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const TASK_TYPES = new Set(["task", "summary", "milestone"]);
const STATUSES = new Set(["todo", "doing", "blocked", "done"]);
const PRIORITIES = new Set(["P0", "P1", "P2", "P3"]);
const DEPENDENCY_TYPES = new Set(["FS", "SS", "FF", "SF"]);
const LAG_UNITS = new Set(["calendar", "working"]);

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const quiet = args.includes("--quiet");
const file = args.find((arg) => !arg.startsWith("-"));

if (!file) {
  console.error("Usage: node scripts/validate-project.mjs <project-data.json> [--json] [--quiet]");
  process.exit(1);
}

const errors = [];
const warnings = [];

try {
  const raw = await readFile(resolve(file), "utf8");
  const document = JSON.parse(raw);
  validateDocument(document);
  report();
} catch (error) {
  const message = error instanceof SyntaxError ? `Invalid JSON: ${error.message}` : String(error?.message ?? error);
  errors.push({ code: "read-error", message });
  report();
}

function validateDocument(document) {
  if (!isRecord(document)) {
    error("document-type", "Document must be a JSON object.");
    return;
  }
  if (document.schemaVersion !== "1.0.0") {
    error("schema-version", 'schemaVersion must be "1.0.0".');
  }
  if (!Number.isInteger(document.revision) || document.revision < 0) {
    error("revision", "revision must be a non-negative integer.");
  }
  if (typeof document.updatedAt !== "string" || !document.updatedAt.trim()) {
    error("updated-at", "updatedAt must be a non-empty ISO timestamp.");
  } else if (Number.isNaN(Date.parse(document.updatedAt))) {
    error("updated-at-format", "updatedAt is not parseable as a date.");
  }
  if (document.extensions !== undefined && !isRecord(document.extensions)) {
    error("extensions", "extensions must be an object when present.");
  }

  if (!isRecord(document.project)) {
    error("project", "project must be an object.");
  } else {
    if (typeof document.project.id !== "string" || !document.project.id.trim()) {
      error("project-id", "project.id must be a non-empty string.");
    }
    if (typeof document.project.title !== "string" || !document.project.title.trim()) {
      error("project-title", "project.title must be a non-empty string.");
    }
    if (typeof document.project.timezone !== "string" || !document.project.timezone.trim()) {
      error("project-timezone", "project.timezone must be a non-empty string.");
    }
  }

  if (!Array.isArray(document.tasks)) {
    error("tasks", "tasks must be an array.");
    return;
  }

  const byId = new Map();
  const keys = new Set();
  document.tasks.forEach((task, index) => {
    const at = `tasks[${index}]`;
    if (!isRecord(task)) {
      error("task-type", `${at} must be an object.`, at);
      return;
    }
    if (typeof task.id !== "string" || !task.id.trim()) {
      error("task-id", `${at}.id must be a non-empty string.`, at);
    } else if (byId.has(task.id)) {
      error("duplicate-id", `Duplicate task id: ${task.id}`, at);
    } else {
      byId.set(task.id, task);
    }
    if (task.key !== undefined) {
      if (typeof task.key !== "string" || !task.key.trim()) {
        error("task-key", `${at}.key must be a non-empty string.`, at);
      } else if (keys.has(task.key)) {
        error("duplicate-key", `Duplicate task key: ${task.key}`, at);
      }
      keys.add(task.key);
    }
    if (typeof task.title !== "string" || !task.title.trim()) {
      error("task-title", `${at}.title must be a non-empty string.`, at);
    }
    if (!TASK_TYPES.has(task.type)) {
      error("task-type-value", `${at}.type must be task, summary, or milestone.`, at);
    }
    if (task.parentId !== null && typeof task.parentId !== "string") {
      error("parent-id", `${at}.parentId must be null or a string.`, at);
    }
    if (!Number.isFinite(task.order)) {
      error("order", `${at}.order must be a finite number.`, at);
    }
    if (!STATUSES.has(task.status)) {
      error("status", `${at}.status must be todo, doing, blocked, or done.`, at);
    }
    if (!Number.isInteger(task.progress) || task.progress < 0 || task.progress > 100) {
      error("progress", `${at}.progress must be an integer from 0 to 100.`, at);
    }
    if (task.priority !== undefined && !PRIORITIES.has(task.priority)) {
      error("priority", `${at}.priority must be P0, P1, P2, or P3.`, at);
    }
    if (task.assignee !== undefined && (typeof task.assignee !== "string" || task.assignee.length > 80)) {
      error("assignee", `${at}.assignee must be a string of at most 80 characters.`, at);
    }
    if (task.tags !== undefined && (!Array.isArray(task.tags) || task.tags.some((tag) => typeof tag !== "string"))) {
      error("tags", `${at}.tags must be an array of strings.`, at);
    }
    if (!Array.isArray(task.dependsOn)) {
      error("depends-on", `${at}.dependsOn must be an array.`, at);
    }

    validateTaskDates(task, at);
    validateDependencies(task, at);
  });

  for (const task of document.tasks) {
    if (!isRecord(task) || typeof task.id !== "string") continue;
    if (task.parentId !== null) {
      if (!byId.has(task.parentId)) {
        error("missing-parent", `Task ${task.id} references missing parent ${task.parentId}.`, task.id);
      } else if (task.parentId === task.id) {
        error("self-parent", `Task ${task.id} cannot be its own parent.`, task.id);
      }
    }
    if (Array.isArray(task.dependsOn)) {
      for (const dependency of task.dependsOn) {
        if (!isRecord(dependency) || typeof dependency.taskId !== "string") continue;
        if (!byId.has(dependency.taskId)) {
          error("missing-dependency", `Task ${task.id} references missing dependency ${dependency.taskId}.`, task.id);
        } else if (dependency.taskId === task.id) {
          error("self-dependency", `Task ${task.id} cannot depend on itself.`, task.id);
        }
      }
    }
  }

  detectParentCycles(document.tasks, byId);
  detectDependencyCycles(document.tasks, byId);
}

function validateTaskDates(task, at) {
  if (task.type === "summary") {
    if (task.start !== undefined || task.end !== undefined || task.durationDays !== undefined) {
      warning("summary-derived", `${at} has date fields; the browser recalculates summaries.`, at);
    }
    return;
  }

  if (!task.start) {
    error("missing-start", `${at}.start is required.`, at);
  } else if (!isValidDate(task.start)) {
    error("invalid-start", `${at}.start must be a real YYYY-MM-DD date.`, at);
  }
  if (task.end !== undefined && !isValidDate(task.end)) {
    error("invalid-end", `${at}.end must be a real YYYY-MM-DD date.`, at);
  }
  if (task.durationDays !== undefined && (!Number.isInteger(task.durationDays) || task.durationDays < 1)) {
    error("duration", `${at}.durationDays must be an integer of at least 1.`, at);
  }

  if (task.type === "task" && !task.end && task.durationDays === undefined) {
    error("missing-end", `${at} needs end or durationDays.`, at);
  }
  if (task.type === "milestone") {
    if (!task.end) error("milestone-end", `${at}.end is required for a milestone.`, at);
    if (task.start && task.end && task.start !== task.end) {
      error("milestone-range", `${at} must have start === end.`, at);
    }
    if (task.durationDays !== undefined && task.durationDays !== 1) {
      warning("milestone-duration", `${at}.durationDays should be 1.`, at);
    }
  }

  if (isValidDate(task.start) && isValidDate(task.end)) {
    const days = daysInclusive(task.start, task.end);
    if (days < 1) {
      error("date-range", `${at}.end is before start.`, at);
    } else if (task.durationDays !== undefined && task.durationDays !== days) {
      warning("duration-mismatch", `${at}.durationDays is ${task.durationDays}, but the date range is ${days} days.`, at);
    }
  }
}

function validateDependencies(task, at) {
  if (!Array.isArray(task.dependsOn)) return;
  const seen = new Set();
  task.dependsOn.forEach((dependency, index) => {
    const depAt = `${at}.dependsOn[${index}]`;
    if (!isRecord(dependency)) {
      error("dependency-type", `${depAt} must be an object.`, at);
      return;
    }
    if (typeof dependency.taskId !== "string" || !dependency.taskId.trim()) {
      error("dependency-target", `${depAt}.taskId must be a non-empty string.`, at);
    }
    if (!DEPENDENCY_TYPES.has(dependency.type)) {
      error("dependency-type-value", `${depAt}.type must be FS, SS, FF, or SF.`, at);
    }
    if (dependency.lagDays !== undefined && !Number.isFinite(dependency.lagDays)) {
      error("lag-days", `${depAt}.lagDays must be a finite number.`, at);
    }
    if (dependency.lagUnit !== undefined && !LAG_UNITS.has(dependency.lagUnit)) {
      error("lag-unit", `${depAt}.lagUnit must be calendar or working.`, at);
    }
    const key = `${dependency.taskId}:${dependency.type}`;
    if (seen.has(key)) {
      error("duplicate-dependency", `${at} has a duplicate dependency ${key}.`, at);
    }
    seen.add(key);
  });
}

function detectParentCycles(tasks, byId) {
  const state = new Map();
  const visit = (id) => {
    if (state.get(id) === "visiting") return true;
    if (state.get(id) === "done") return false;
    state.set(id, "visiting");
    const parentId = byId.get(id)?.parentId;
    if (parentId && visit(parentId)) return true;
    state.set(id, "done");
    return false;
  };
  for (const task of tasks) {
    if (task?.id && visit(task.id)) {
      error("parent-cycle", `Parent cycle detected at ${task.id}.`, task.id);
      return;
    }
  }
}

function detectDependencyCycles(tasks, byId) {
  const state = new Map();
  const visit = (id) => {
    if (state.get(id) === "visiting") return true;
    if (state.get(id) === "done") return false;
    state.set(id, "visiting");
    const task = byId.get(id);
    if (Array.isArray(task?.dependsOn)) {
      for (const dependency of task.dependsOn) {
        if (dependency?.taskId && visit(dependency.taskId)) return true;
      }
    }
    state.set(id, "done");
    return false;
  };
  for (const task of tasks) {
    if (task?.id && visit(task.id)) {
      error("dependency-cycle", `Dependency cycle detected at ${task.id}.`, task.id);
      return;
    }
  }
}

function report() {
  const result = {
    ok: errors.length === 0,
    file: resolve(file),
    errors,
    warnings
  };
  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!quiet || !result.ok) {
    if (result.ok) console.log(`OK: ${result.file}`);
    for (const warning of warnings) console.log(`WARN [${warning.code}] ${warning.message}`);
    for (const item of errors) console.error(`ERROR [${item.code}] ${item.message}`);
    if (errors.length) console.error(`Validation failed: ${errors.length} error(s), ${warnings.length} warning(s).`);
    else console.log(`Validation passed with ${warnings.length} warning(s).`);
  }
  process.exit(result.ok ? 0 : 1);
}

function error(code, message, taskId) {
  errors.push({ code, message, ...(taskId ? { taskId } : {}) });
}

function warning(code, message, taskId) {
  warnings.push({ code, message, ...(taskId ? { taskId } : {}) });
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function daysInclusive(start, end) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const startTime = Date.UTC(startYear, startMonth - 1, startDay);
  const endTime = Date.UTC(endYear, endMonth - 1, endDay);
  return Math.round((endTime - startTime) / 86400000) + 1;
}
