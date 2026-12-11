export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type TaskType = "task" | "summary" | "milestone";
export type DependencyType = "FS" | "SS" | "FF" | "SF";
export type LagUnit = "calendar" | "working";
export type Priority = "P0" | "P1" | "P2" | "P3";
export type ViewId = "list" | "board" | "gantt";

export interface Dependency {
  taskId: string;
  type: DependencyType;
  lagDays?: number;
  lagUnit?: LagUnit;
}

export interface TaskArtifact {
  url: string;
  note?: string;
}

export interface ProjectTask {
  id: string;
  key?: string;
  title: string;
  type: TaskType;
  parentId: string | null;
  order: number;
  status: TaskStatus;
  progress: number;
  start?: string;
  end?: string;
  durationDays?: number;
  dependsOn: Dependency[];
  priority?: Priority;
  assignee?: string;
  notes?: string;
  tags?: string[];
  artifact?: TaskArtifact;
}

export interface ProjectDocument {
  schemaVersion: "1.0.0";
  revision: number;
  updatedAt: string;
  project: {
    id: string;
    title: string;
    timezone: string;
  };
  tasks: ProjectTask[];
  extensions?: Record<string, unknown>;
}

export interface ValidationIssue {
  code: string;
  message: string;
  taskId?: string;
}

export interface Filters {
  query: string;
  status: TaskStatus | "all";
  priority: Priority | "all";
  type: TaskType | "all";
  tag: string | "all";
  overdue: boolean;
}

export interface FileState {
  handle: FileSystemFileHandle | null;
  name: string | null;
  permission: "granted" | "prompt" | "denied" | "unavailable" | "none";
  dirty: boolean;
  saving: boolean;
  savedAt: string | null;
}

export const STATUSES: TaskStatus[] = ["todo", "doing", "blocked", "done"];
export const TASK_TYPES: TaskType[] = ["task", "summary", "milestone"];
export const DEPENDENCY_TYPES: DependencyType[] = ["FS", "SS", "FF", "SF"];
export const LAG_UNITS: LagUnit[] = ["calendar", "working"];
export const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "待办",
  doing: "进行中",
  blocked: "受阻",
  done: "已完成"
};

export const TYPE_LABELS: Record<TaskType, string> = {
  task: "任务",
  summary: "汇总",
  milestone: "里程碑"
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  P0: "P0 紧急",
  P1: "P1 高",
  P2: "P2 中",
  P3: "P3 低"
};

export const DEPENDENCY_LABELS: Record<DependencyType, string> = {
  FS: "完成 → 开始",
  SS: "开始 → 开始",
  FF: "完成 → 完成",
  SF: "开始 → 完成"
};

export const LAG_UNIT_LABELS: Record<LagUnit, string> = {
  calendar: "自然日",
  working: "工作日"
};
