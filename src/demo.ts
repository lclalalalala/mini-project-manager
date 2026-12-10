import type { ProjectDocument, ProjectTask } from "./types";
import { addDays, todayISO } from "./model/date";

export function createDemoDocument(): ProjectDocument {
  const today = todayISO();
  const date = (offset: number) => addDays(today, offset);
  const updatedAt = new Date().toISOString();

  const tasks: ProjectTask[] = [
    {
      id: "demo-website",
      key: "WEB",
      title: "官网改版",
      type: "summary",
      parentId: null,
      order: 10,
      status: "doing",
      progress: 0,
      dependsOn: [],
      assignee: "项目组",
      notes: "示例汇总任务：日期和进度由子任务自动计算。"
    },
    {
      id: "demo-req",
      key: "REQ",
      title: "需求与范围",
      type: "task",
      parentId: "demo-website",
      order: 10,
      status: "done",
      progress: 100,
      start: date(-7),
      end: date(-4),
      dependsOn: [],
      priority: "P1",
      assignee: "需求组",
      tags: ["research"],
      notes: "确认目标用户、页面清单和验收标准。"
    },
    {
      id: "demo-design",
      key: "DESIGN",
      title: "视觉稿与组件规范",
      type: "task",
      parentId: "demo-website",
      order: 20,
      status: "doing",
      progress: 65,
      start: date(-3),
      end: date(1),
      dependsOn: [{ taskId: "demo-req", type: "FS", lagDays: 0, lagUnit: "calendar" }],
      priority: "P1",
      assignee: "设计组",
      tags: ["design", "web"]
    },
    {
      id: "demo-build",
      key: "BUILD",
      title: "前端实现",
      type: "task",
      parentId: "demo-website",
      order: 30,
      status: "doing",
      progress: 25,
      start: date(0),
      end: date(6),
      dependsOn: [{ taskId: "demo-design", type: "FS", lagDays: 1, lagUnit: "working" }],
      priority: "P0",
      assignee: "前端组",
      tags: ["web", "frontend"]
    },
    {
      id: "demo-content",
      key: "CONTENT",
      title: "内容迁移与校对",
      type: "task",
      parentId: "demo-website",
      order: 40,
      status: "blocked",
      progress: 10,
      start: date(3),
      end: date(9),
      dependsOn: [{ taskId: "demo-req", type: "SS", lagDays: 2, lagUnit: "calendar" }],
      priority: "P2",
      assignee: "内容组",
      tags: ["content"]
    },
    {
      id: "demo-launch",
      key: "LAUNCH",
      title: "上线检查",
      type: "milestone",
      parentId: "demo-website",
      order: 50,
      status: "todo",
      progress: 0,
      start: date(10),
      end: date(10),
      durationDays: 1,
      dependsOn: [
        { taskId: "demo-build", type: "FS", lagDays: 0, lagUnit: "working" },
        { taskId: "demo-content", type: "FS", lagDays: 0, lagUnit: "working" }
      ],
      priority: "P0",
      assignee: "发布组",
      tags: ["release"]
    },
    {
      id: "demo-retro",
      key: "RETRO",
      title: "复盘与下一期排期",
      type: "task",
      parentId: null,
      order: 20,
      status: "todo",
      progress: 0,
      start: date(11),
      end: date(12),
      dependsOn: [{ taskId: "demo-launch", type: "FS", lagDays: 1, lagUnit: "working" }],
      priority: "P3",
      assignee: "项目组",
      tags: ["planning"]
    }
  ];

  return {
    schemaVersion: "1.0.0",
    revision: 1,
    updatedAt,
    project: {
      id: "proj-demo",
      title: "官网改版（示例）",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
    },
    tasks
  };
}
