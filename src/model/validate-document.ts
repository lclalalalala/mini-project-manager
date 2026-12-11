import { z } from "zod";
import type { ProjectDocument, ValidationIssue } from "../types";
import { daysInclusive, parseISODate } from "./date";
import { validateGraph } from "./graph";
import { normalizeDocument } from "./normalize";
import { issuesFromZod } from "./validation";
import { isSafeArtifactUrl } from "./artifact";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须是 YYYY-MM-DD");
const timestampString = z.string()
  .trim()
  .min(1, "updatedAt 不能为空")
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
      && !Number.isNaN(Date.parse(value)),
    "updatedAt 必须是带时区的 ISO 8601 时间"
  );

const dependencySchema = z.object({
  taskId: z.string().min(1),
  type: z.enum(["FS", "SS", "FF", "SF"]),
  lagDays: z.number().finite().optional(),
  lagUnit: z.enum(["calendar", "working"]).optional()
}).passthrough();

const artifactSchema = z.object({
  url: z.string().trim().min(1).max(2_000),
  note: z.string().trim().max(240).optional()
}).passthrough();

const taskSchema = z.object({
  id: z.string().min(1),
  key: z.string().optional(),
  title: z.string(),
  type: z.enum(["task", "summary", "milestone"]),
  parentId: z.string().nullable(),
  order: z.number().finite(),
  status: z.enum(["todo", "doing", "blocked", "done"]),
  progress: z.number().int().min(0).max(100),
  start: dateString.optional(),
  end: dateString.optional(),
  durationDays: z.number().int().min(1).optional(),
  dependsOn: z.array(dependencySchema),
  priority: z.enum(["P0", "P1", "P2", "P3"]).optional(),
  assignee: z.string().max(80).optional(),
  notes: z.string().optional(),
  tags: z.array(z.string()).optional(),
  artifact: artifactSchema.optional()
}).passthrough();

const projectSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  timezone: z.string().min(1)
}).passthrough();

const documentSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  revision: z.number().int().min(0),
  updatedAt: timestampString,
  project: projectSchema,
  tasks: z.array(taskSchema),
  extensions: z.record(z.string(), z.unknown()).optional()
}).passthrough();

export interface ProjectValidationResult {
  ok: boolean;
  document?: ProjectDocument;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

/**
 * The single validation pipeline shared by the browser app and the Node CLI.
 *
 * Browser callers use `document` and `errors`; the CLI also surfaces warnings
 * for values that the browser normalizes instead of rejecting.
 */
export function validateProjectDocument(raw: unknown): ProjectValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  collectWarnings(raw, warnings);

  const parsed = documentSchema.safeParse(raw);
  if (!parsed.success) {
    errors.push(...issuesFromZod(parsed.error));
    return { ok: false, errors, warnings };
  }

  const rawDocument = parsed.data as ProjectDocument;
  collectRawMilestoneIssues(rawDocument, errors);
  collectArtifactIssues(rawDocument, errors);
  const document = normalizeDocument(rawDocument);
  errors.push(...validateGraph(document));
  if (errors.length) return { ok: false, errors, warnings };

  return { ok: true, document, errors, warnings };
}

function collectArtifactIssues(document: ProjectDocument, errors: ValidationIssue[]): void {
  for (const task of document.tasks) {
    if (!task.artifact) continue;
    if (!isSafeArtifactUrl(task.artifact.url)) {
      errors.push({
        code: "artifact-url",
        taskId: task.id,
        message: `任务 ${task.title} 的产物链接使用了不支持的地址格式`
      });
    }
  }
}

function collectRawMilestoneIssues(document: ProjectDocument, errors: ValidationIssue[]): void {
  for (const task of document.tasks) {
    if (task.type !== "milestone") continue;
    if (!task.end) continue;
    if (!parseISODate(task.end)) {
      errors.push({
        code: "invalid-end",
        taskId: task.id,
        message: `任务 ${task.title} 的结束日期无效`
      });
    }
    if (task.start && task.start !== task.end) {
      errors.push({
        code: "milestone-range",
        taskId: task.id,
        message: `里程碑 ${task.title} 的结束日期必须等于开始日期`
      });
    }
  }
}

function collectWarnings(raw: unknown, warnings: ValidationIssue[]): void {
  if (!isRecord(raw) || !Array.isArray(raw.tasks)) return;

  raw.tasks.forEach((task, index) => {
    if (!isRecord(task)) return;
    const at = `tasks[${index}]`;
    const taskId = typeof task.id === "string" && task.id ? task.id : at;

    if (
      task.type === "summary"
      && (task.start !== undefined || task.end !== undefined || task.durationDays !== undefined)
    ) {
      warning(warnings, "summary-derived", `${at} has date fields; the browser recalculates summaries.`, taskId);
    }

    if (
      task.type !== "summary"
      && typeof task.start === "string"
      && typeof task.end === "string"
      && parseISODate(task.start)
      && parseISODate(task.end)
      && typeof task.durationDays === "number"
    ) {
      const days = daysInclusive(task.start, task.end);
      if (task.durationDays !== days) {
        warning(
          warnings,
          "duration-mismatch",
          `${at}.durationDays is ${task.durationDays}, but the date range is ${days} days.`,
          taskId
        );
      }
    }

    if (task.type === "milestone" && typeof task.durationDays === "number" && task.durationDays !== 1) {
      warning(warnings, "milestone-duration", `${at}.durationDays should be 1.`, taskId);
    }
  });
}

function warning(
  warnings: ValidationIssue[],
  code: string,
  message: string,
  taskId?: string
): void {
  warnings.push({ code, message, ...(taskId ? { taskId } : {}) });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
