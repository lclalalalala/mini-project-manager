import XLSX from "xlsx-js-style";
import type { WorkBook } from "xlsx-js-style";
import type { ProjectDocument, ProjectTask } from "./types";
import { effectiveDuration } from "./model/summary";
import { buildGanttSheet } from "./export-gantt";

const CSV_HEADERS = [
  "id",
  "key",
  "title",
  "type",
  "parentId",
  "order",
  "status",
  "progress",
  "start",
  "end",
  "durationDays",
  "priority",
  "assignee",
  "tags",
  "artifactUrl",
  "artifactNote",
  "notes",
  "dependsOn",
  "schemaVersion",
  "revision",
  "updatedAt"
];

const DEPENDENCY_HEADERS = [
  "taskId",
  "taskTitle",
  "dependsOnTaskId",
  "dependsOnTitle",
  "type",
  "lagDays",
  "lagUnit"
];

export function buildCsv(document: ProjectDocument): string {
  const rows = [
    CSV_HEADERS,
    ...document.tasks.map((task) => [
      task.id,
      task.key ?? "",
      task.title,
      task.type,
      task.parentId ?? "",
      task.order,
      task.status,
      task.progress,
      task.start ?? "",
      task.end ?? "",
      task.durationDays ?? "",
      task.priority ?? "",
      task.assignee ?? "",
      (task.tags ?? []).join("|"),
      task.artifact?.url ?? "",
      task.artifact?.note ?? "",
      task.notes ?? "",
      encodeDependencies(task),
      document.schemaVersion,
      document.revision,
      document.updatedAt
    ])
  ];

  const body = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  return `\uFEFF${body}\r\n`;
}

export function buildWorkbook(document: ProjectDocument): WorkBook {
  const workbook = XLSX.utils.book_new();
  const tasks = document.tasks.map((task) => ({
    id: task.id,
    key: safeCell(task.key ?? ""),
    title: safeCell(task.title),
    type: task.type,
    parentId: task.parentId ?? "",
    order: task.order,
    status: task.status,
    progress: task.progress,
    start: task.start ?? "",
    end: task.end ?? "",
    durationDays: task.durationDays ?? effectiveDuration(task),
    priority: task.priority ?? "",
    assignee: safeCell(task.assignee ?? ""),
    tags: safeCell((task.tags ?? []).join("|")),
    artifactUrl: safeCell(task.artifact?.url ?? ""),
    artifactNote: safeCell(task.artifact?.note ?? ""),
    notes: safeCell(task.notes ?? "")
  }));

  const tasksSheet = XLSX.utils.json_to_sheet(tasks, {
    header: [
      "id",
      "key",
      "title",
      "type",
      "parentId",
      "order",
      "status",
      "progress",
      "start",
      "end",
      "durationDays",
      "priority",
      "assignee",
      "tags",
      "artifactUrl",
      "artifactNote",
      "notes"
    ]
  });

  const dependencies = document.tasks.flatMap((task) => task.dependsOn.map((dependency) => ({
    taskId: task.id,
    taskTitle: safeCell(task.title),
    dependsOnTaskId: dependency.taskId,
    dependsOnTitle: safeCell(document.tasks.find((item) => item.id === dependency.taskId)?.title ?? ""),
    type: dependency.type,
    lagDays: dependency.lagDays ?? 0,
    lagUnit: dependency.lagUnit ?? "calendar"
  })));

  const dependenciesSheet = XLSX.utils.json_to_sheet(dependencies, {
    header: DEPENDENCY_HEADERS
  });

  const projectSheet = XLSX.utils.aoa_to_sheet([
    ["schemaVersion", document.schemaVersion],
    ["revision", document.revision],
    ["updatedAt", document.updatedAt],
    ["project.id", document.project.id],
    ["project.title", safeCell(document.project.title)],
    ["project.timezone", document.project.timezone]
  ]);

  const guideSheet = XLSX.utils.aoa_to_sheet([
    ["字段", "说明"],
    ["type", "task / summary / milestone"],
    ["status", "todo / doing / blocked / done"],
    ["progress", "0—100"],
    ["start / end", "YYYY-MM-DD；end 包含当天"],
    ["durationDays", "自然日"],
    ["Gantt", "每日一列；合并单元格和填充颜色表示任务条；今天列浅红、周末浅灰"],
    ["assignee", "负责人姓名，自由文本"],
    ["artifact", "产物链接与简短说明；支持在线文档、file:// 和相对路径"],
    ["dependsOn", "JSON 中是数组；CSV 中为 taskId:type[:lagDays[:lagUnit]]"],
    ["lagUnit", "calendar（自然日）/ working（工作日）"],
    ["revision", "每次保存递增"]
  ]);

  XLSX.utils.book_append_sheet(workbook, buildGanttSheet(document), "Gantt");
  XLSX.utils.book_append_sheet(workbook, projectSheet, "Project");
  XLSX.utils.book_append_sheet(workbook, tasksSheet, "Tasks");
  XLSX.utils.book_append_sheet(workbook, dependenciesSheet, "Dependencies");
  XLSX.utils.book_append_sheet(workbook, guideSheet, "Field Guide");

  return workbook;
}

export function buildXlsx(document: ProjectDocument): Blob {
  const workbook = buildWorkbook(document);
  const data = XLSX.write(workbook, {
    bookType: "xlsx",
    type: "array"
  }) as ArrayBuffer;
  return new Blob([data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
}

export function exportFilename(document: ProjectDocument, extension: "csv" | "xlsx"): string {
  const slug = document.project.title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 48) || "project";
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("");
  const time = [
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0")
  ].join("");
  return `${slug}-${date}-${time}.${extension}`;
}

function encodeDependencies(task: ProjectTask): string {
  return task.dependsOn.map((dependency) => {
    const parts = [dependency.taskId, dependency.type];
    if (dependency.lagDays !== undefined || dependency.lagUnit) {
      parts.push(String(dependency.lagDays ?? 0));
    }
    if (dependency.lagUnit) parts.push(dependency.lagUnit);
    return parts.join(":");
  }).join(";");
}

function csvCell(value: unknown): string {
  const text = safeCell(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function safeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return text;
}
