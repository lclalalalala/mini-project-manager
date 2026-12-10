import { z } from "zod";
import type { Dependency, ProjectDocument, ProjectTask } from "../types";
import { validateGraph } from "./graph";
import { normalizeDocument } from "./normalize";
import { issuesFromZod, ProjectValidationError } from "./validation";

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

export function parseProject(raw: unknown): ProjectDocument {
  const parsed = documentSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProjectValidationError(issuesFromZod(parsed.error));
  }
  const document = normalizeDocument(parsed.data as ProjectDocument);
  const issues = validateGraph(document);
  if (issues.length) throw new ProjectValidationError(issues);
  return document;
}

export function prepareDocument(document: ProjectDocument): ProjectDocument {
  const normalized = normalizeDocument(document);
  const issues = validateGraph(normalized);
  if (issues.length) throw new ProjectValidationError(issues);
  return normalized;
}

export function createEmptyDocument(title = "未命名项目"): ProjectDocument {
  return {
    schemaVersion: "1.0.0",
    revision: 1,
    updatedAt: new Date().toISOString(),
    project: {
      id: `proj-${crypto.randomUUID?.() ?? Date.now().toString(36)}`,
      title,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
    },
    tasks: []
  };
}

export function toStoredDocument(document: ProjectDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function cloneDependency(dependency: Dependency): Dependency {
  return { ...dependency };
}

export function cloneTask(task: ProjectTask): ProjectTask {
  return {
    ...task,
    dependsOn: task.dependsOn.map(cloneDependency),
    tags: task.tags ? [...task.tags] : undefined
  };
}
