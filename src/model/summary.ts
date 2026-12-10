import type { ProjectDocument, ProjectTask } from "../types";
import { daysInclusive } from "./date";

interface Rollup {
  start?: string;
  end?: string;
  progress: number;
  weight: number;
}

export function effectiveDuration(task: ProjectTask): number {
  if (task.type === "milestone") return 1;
  if (task.durationDays && task.durationDays > 0) return task.durationDays;
  if (task.start && task.end) {
    const duration = daysInclusive(task.start, task.end);
    return duration > 0 ? duration : 1;
  }
  return 1;
}

export function recomputeSummaries(document: ProjectDocument): void {
  const children = new Map<string, ProjectTask[]>();

  for (const task of document.tasks) {
    if (!task.parentId) continue;
    const list = children.get(task.parentId) ?? [];
    list.push(task);
    children.set(task.parentId, list);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (task: ProjectTask): Rollup => {
    if (task.type !== "summary") {
      return {
        start: task.start,
        end: task.end,
        progress: task.progress,
        weight: effectiveDuration(task)
      };
    }

    if (visited.has(task.id)) {
      return {
        start: task.start,
        end: task.end,
        progress: task.progress,
        weight: effectiveDuration(task)
      };
    }

    if (visiting.has(task.id)) {
      return { progress: task.progress, weight: 1 };
    }

    visiting.add(task.id);
    const childTasks = children.get(task.id) ?? [];
    let start: string | undefined;
    let end: string | undefined;
    let weighted = 0;
    let totalWeight = 0;

    for (const child of childTasks) {
      const rollup = visit(child);
      if (rollup.start && (!start || rollup.start < start)) start = rollup.start;
      if (rollup.end && (!end || rollup.end > end)) end = rollup.end;
      if (rollup.weight > 0) {
        weighted += rollup.progress * rollup.weight;
        totalWeight += rollup.weight;
      }
    }

    visiting.delete(task.id);
    visited.add(task.id);

    task.start = start;
    task.end = end;
    task.progress = totalWeight > 0 ? Math.round(weighted / totalWeight) : 0;
    delete task.durationDays;

    return {
      start,
      end,
      progress: task.progress,
      weight: effectiveDuration(task)
    };
  };

  for (const task of document.tasks) {
    if (task.type === "summary" || !task.parentId) visit(task);
  }

  for (const task of document.tasks) {
    if (task.type === "summary" && !visited.has(task.id)) visit(task);
  }
}
