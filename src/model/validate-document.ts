import { z } from "zod";
import type { ProjectDocument, ValidationIssue } from "../types";
import { daysInclusive, parseISODate } from "./date";
import { validateGraph } from "./graph";
import { normalizeDocument } from "./normalize";
import { issuesFromZod } from "./validation";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须是 YYYY-MM-DD");

const dependencySchema = z.object({
  taskId: z.string().min(1),
  type: z.enum(["FS", "SS", "FF", "SF"]),
  lagDays: z.number().finite().optional(),
  lagUnit: z.enum(["calendar", "working"]).optional()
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
  tags: z.array(z.string()).optional()
}).passthrough();

const projectSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  timezone: z.string().min(1)
}).passthrough();

const documentSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  revision: z.number().int().min(0),
  updatedAt: z.string().min(1),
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
  collectUpdatedAtIssue(raw, errors);

  const parsed = documentSchema.safeParse(raw);
  if (!parsed.success) {
    errors.push(...issuesFromZod(parsed.error));
    return { ok: false, errors, warnings };
  }

  const document = normalizeDocument(parsed.data as ProjectDocument);
  errors.push(...validateGraph(document));
  if (errors.length) return { ok: false, errors, warnings };

  return { ok: true, document, errors, warnings };
}

function collectUpdatedAtIssue(raw: unknown, errors: ValidationIssue[]): void {
  if (!isRecord(raw) || typeof raw.updatedAt !== "string" || !raw.updatedAt.trim()) return;
  if (Number.isNaN(Date.parse(raw.updatedAt))) {
    errors.push({
      code: "updated-at-format",
      message: "updatedAt is not parseable as a date."
    });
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
