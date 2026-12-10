import type {
  Priority,
  ProjectDocument,
  ProjectTask,
  TaskStatus,
  TaskType,
  ValidationIssue
} from "../types";
import { DEPENDENCY_TYPES, LAG_UNITS, PRIORITIES, STATUSES, TASK_TYPES } from "../types";
import { daysInclusive, parseISODate } from "./date";

export function validateGraph(document: ProjectDocument): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byId = new Map<string, ProjectTask>();
  const keys = new Set<string>();

  for (const task of document.tasks) {
    if (task.id === "0") {
      issues.push({ code: "reserved-id", taskId: task.id, message: "任务 ID 不能使用保留值 0" });
    }
    if (byId.has(task.id)) {
      issues.push({ code: "duplicate-id", taskId: task.id, message: `任务 ID 重复：${task.id}` });
    }
    byId.set(task.id, task);
    if (task.key) {
      if (keys.has(task.key)) {
        issues.push({ code: "duplicate-key", taskId: task.id, message: `任务 key 重复：${task.key}` });
      }
      keys.add(task.key);
    }
    if (!task.title.trim()) {
      issues.push({ code: "empty-title", taskId: task.id, message: `任务 ${task.id} 缺少标题` });
    }
    if (!STATUSES.includes(task.status as TaskStatus)) {
      issues.push({ code: "status", taskId: task.id, message: `任务 ${task.id} 的状态无效` });
    }
    if (!TASK_TYPES.includes(task.type as TaskType)) {
      issues.push({ code: "type", taskId: task.id, message: `任务 ${task.id} 的类型无效` });
    }
    if (task.priority && !PRIORITIES.includes(task.priority as Priority)) {
      issues.push({ code: "priority", taskId: task.id, message: `任务 ${task.id} 的优先级无效` });
    }
    if (task.assignee && task.assignee.length > 80) {
      issues.push({ code: "assignee", taskId: task.id, message: `任务 ${task.id} 的负责人名称过长` });
    }
    validateDates(task, issues);
  }

  for (const task of document.tasks) {
    if (task.parentId !== null) {
      const parent = byId.get(task.parentId);
      if (!parent) {
        issues.push({ code: "missing-parent", taskId: task.id, message: `任务 ${task.title} 的父任务不存在` });
      } else if (parent.id === task.id) {
        issues.push({ code: "self-parent", taskId: task.id, message: `任务 ${task.title} 不能以自身为父任务` });
      }
    }

    for (const dependency of task.dependsOn) {
      const target = byId.get(dependency.taskId);
      if (!target) {
        issues.push({ code: "missing-dependency", taskId: task.id, message: `任务 ${task.title} 依赖的任务不存在：${dependency.taskId}` });
      } else if (target.id === task.id) {
        issues.push({ code: "self-dependency", taskId: task.id, message: `任务 ${task.title} 不能依赖自身` });
      }
      if (!DEPENDENCY_TYPES.includes(dependency.type)) {
        issues.push({ code: "dependency-type", taskId: task.id, message: `任务 ${task.title} 的依赖类型无效` });
      }
      if (dependency.lagUnit && !LAG_UNITS.includes(dependency.lagUnit)) {
        issues.push({ code: "lag-unit", taskId: task.id, message: `任务 ${task.title} 的 lag 单位无效` });
      }
      if (dependency.lagDays !== undefined && !Number.isFinite(dependency.lagDays)) {
        issues.push({ code: "lag-days", taskId: task.id, message: `任务 ${task.title} 的 lagDays 无效` });
      }
    }

    const dependencyKeys = new Set<string>();
    for (const dependency of task.dependsOn) {
      const key = `${dependency.taskId}:${dependency.type}`;
      if (dependencyKeys.has(key)) {
        issues.push({ code: "duplicate-dependency", taskId: task.id, message: `任务 ${task.title} 存在重复依赖：${key}` });
      }
      dependencyKeys.add(key);
    }
  }

  detectParentCycles(document, byId, issues);
  detectDependencyCycles(document, byId, issues);

  return issues;
}

function validateDates(task: ProjectTask, issues: ValidationIssue[]): void {
  if (task.type !== "summary") {
    if (!task.start) {
      issues.push({ code: "missing-start", taskId: task.id, message: `任务 ${task.title} 缺少开始日期` });
    }
    if (task.type === "task" && !task.end && !task.durationDays) {
      issues.push({ code: "missing-end", taskId: task.id, message: `任务 ${task.title} 缺少结束日期或工期` });
    }
  }

  if (task.start && !parseISODate(task.start)) {
    issues.push({ code: "invalid-start", taskId: task.id, message: `任务 ${task.title} 的开始日期无效` });
  }
  if (task.end && !parseISODate(task.end)) {
    issues.push({ code: "invalid-end", taskId: task.id, message: `任务 ${task.title} 的结束日期无效` });
  }
  if (task.start && task.end && parseISODate(task.start) && parseISODate(task.end)) {
    const duration = daysInclusive(task.start, task.end);
    if (duration < 1) {
      issues.push({ code: "date-range", taskId: task.id, message: `任务 ${task.title} 的结束日期早于开始日期` });
    }
    if (task.type === "milestone" && task.start !== task.end) {
      issues.push({ code: "milestone-range", taskId: task.id, message: `里程碑 ${task.title} 的结束日期必须等于开始日期` });
    }
  }
  if (task.type === "milestone" && task.start && !task.end) {
    issues.push({ code: "milestone-end", taskId: task.id, message: `里程碑 ${task.title} 缺少结束日期` });
  }
  if (task.durationDays !== undefined && (!Number.isFinite(task.durationDays) || task.durationDays < 1)) {
    issues.push({ code: "duration", taskId: task.id, message: `任务 ${task.title} 的工期必须至少为 1 天` });
  }
}

function detectParentCycles(
  document: ProjectDocument,
  byId: Map<string, ProjectTask>,
  issues: ValidationIssue[]
): void {
  const state = new Map<string, "visiting" | "done">();

  const visit = (id: string): boolean => {
    if (state.get(id) === "visiting") return true;
    if (state.get(id) === "done") return false;
    state.set(id, "visiting");
    const task = byId.get(id);
    if (task?.parentId) {
      if (visit(task.parentId)) return true;
    }
    state.set(id, "done");
    return false;
  };

  for (const task of document.tasks) {
    if (visit(task.id)) {
      issues.push({ code: "parent-cycle", taskId: task.id, message: `任务 ${task.title} 的父级关系形成循环` });
      break;
    }
  }
}

function detectDependencyCycles(
  document: ProjectDocument,
  byId: Map<string, ProjectTask>,
  issues: ValidationIssue[]
): void {
  const state = new Map<string, "visiting" | "done">();
  let cycleReported = false;

  const visit = (id: string): boolean => {
    if (state.get(id) === "visiting") return true;
    if (state.get(id) === "done") return false;
    state.set(id, "visiting");
    const task = byId.get(id);
    for (const dependency of task?.dependsOn ?? []) {
      if (visit(dependency.taskId)) return true;
    }
    state.set(id, "done");
    return false;
  };

  for (const task of document.tasks) {
    if (visit(task.id) && !cycleReported) {
      cycleReported = true;
      issues.push({ code: "dependency-cycle", taskId: task.id, message: `任务 ${task.title} 的依赖关系形成循环` });
    }
  }
}

export function getChildren(document: ProjectDocument, parentId: string | null): ProjectTask[] {
  return document.tasks
    .filter((task) => task.parentId === parentId)
    .sort((left, right) => left.order - right.order || left.title.localeCompare(right.title, "zh-CN"));
}

export function getDescendantIds(document: ProjectDocument, taskId: string): string[] {
  const result: string[] = [];
  const stack = [taskId];
  while (stack.length) {
    const current = stack.pop()!;
    for (const child of document.tasks.filter((task) => task.parentId === current)) {
      result.push(child.id);
      stack.push(child.id);
    }
  }
  return result;
}

export function getTaskDepth(document: ProjectDocument, task: ProjectTask): number {
  let depth = 0;
  let current: ProjectTask | undefined = task;
  while (current?.parentId) {
    const parent = document.tasks.find((item) => item.id === current!.parentId);
    if (!parent) break;
    depth += 1;
    current = parent;
  }
  return depth;
}

export function flattenTree(document: ProjectDocument): Array<{ task: ProjectTask; depth: number; hasChildren: boolean }> {
  const rows: Array<{ task: ProjectTask; depth: number; hasChildren: boolean }> = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const task of getChildren(document, parentId)) {
      const hasChildren = document.tasks.some((item) => item.parentId === task.id);
      rows.push({ task, depth, hasChildren });
      walk(task.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}
