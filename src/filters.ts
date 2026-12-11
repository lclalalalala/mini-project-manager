import type { Filters, ProjectDocument, ProjectTask } from "./types";
import { flattenTree, getDescendantIds } from "./model/graph";
import { todayISO } from "./model/date";

export interface TaskRow {
  task: ProjectTask;
  depth: number;
  hasChildren: boolean;
}

export function createFilters(): Filters {
  return {
    query: "",
    status: "all",
    priority: "all",
    type: "all",
    tag: "all",
    overdue: false
  };
}

export function filtersActive(filters: Filters): boolean {
  return Boolean(
    filters.query.trim() ||
      filters.status !== "all" ||
      filters.priority !== "all" ||
      filters.type !== "all" ||
      filters.tag !== "all" ||
      filters.overdue
  );
}

export function isOverdue(task: ProjectTask, today = todayISO()): boolean {
  return task.status !== "done" && Boolean(task.end) && task.end! < today;
}

export function matchesTask(task: ProjectTask, filters: Filters): boolean {
  if (filters.status !== "all" && task.status !== filters.status) return false;
  if (filters.priority !== "all" && task.priority !== filters.priority) return false;
  if (filters.type !== "all" && task.type !== filters.type) return false;
  if (filters.tag !== "all" && !(task.tags ?? []).includes(filters.tag)) return false;
  if (filters.overdue && !isOverdue(task)) return false;

  const query = filters.query.trim().toLocaleLowerCase("zh-CN");
  if (!query) return true;
  const haystack = [
    task.title,
    task.key ?? "",
    task.assignee ?? "",
    task.notes ?? "",
    ...(task.tags ?? []),
    task.artifact?.url ?? "",
    task.artifact?.note ?? ""
  ]
    .join("\n")
    .toLocaleLowerCase("zh-CN");
  return haystack.includes(query);
}

export function visibleRows(document: ProjectDocument, filters: Filters): TaskRow[] {
  const rows = flattenTree(document);
  if (!filtersActive(filters)) return rows;

  const direct = new Set(rows.filter((row) => matchesTask(row.task, filters)).map((row) => row.task.id));
  const matched = new Set(direct);

  for (const id of direct) {
    const task = rows.find((row) => row.task.id === id)?.task;
    if (task?.type === "summary") {
      for (const descendantId of getDescendantIds(document, id)) matched.add(descendantId);
    }
  }

  const visible = new Set(matched);
  const byId = new Map(rows.map((row) => [row.task.id, row.task]));
  for (const id of matched) {
    let current = byId.get(id)?.parentId ?? null;
    while (current) {
      visible.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  }

  return rows.filter((row) => visible.has(row.task.id));
}

export function boardRows(document: ProjectDocument, filters: Filters): TaskRow[] {
  return visibleRows(document, filters).filter((row) => row.task.type !== "summary");
}

export function collectTags(document: ProjectDocument): string[] {
  return [...new Set(document.tasks.flatMap((task) => task.tags ?? []))]
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, "zh-CN"));
}
