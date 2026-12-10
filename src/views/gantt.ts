import { gantt } from "dhtmlx-gantt";
import "dhtmlx-gantt/codebase/dhtmlxgantt.css";
import type { Filters, ProjectDocument } from "../types";
import { filtersActive, isOverdue, visibleRows, type TaskRow } from "../filters";
import { addDays, daysInclusive, parseISODate, todayISO } from "../model/date";
import { escapeHtml, icon } from "../ui";

export interface GanttViewOptions {
  document: ProjectDocument;
  filters: Filters;
  onEdit: (taskId: string) => void;
  onClearFilters: () => void;
}

type GanttScale = "day" | "week" | "month";

let scale: GanttScale = "day";
let host: HTMLElement | null = null;
let currentOptions: GanttViewOptions | null = null;
let taskClickHandler: string | number | null = null;

const LINK_TYPES = { FS: "0", SS: "1", FF: "2", SF: "3" } as const;

export function renderGanttView(root: HTMLElement, options: GanttViewOptions): void {
  currentOptions = options;
  const rows = visibleRows(options.document, options.filters);

  if (!rows.length) {
    destroyGantt();
    root.innerHTML = `
      <div class="empty-state">
        ${icon(filtersActive(options.filters) ? "search" : "gantt")}
        <h2>${filtersActive(options.filters) ? "没有匹配的任务" : "甘特图还是空的"}</h2>
        <p>${filtersActive(options.filters) ? "调整搜索词或筛选条件后再试。" : "创建带日期的任务后，这里会显示时间轴、里程碑和依赖连线。"}</p>
        ${filtersActive(options.filters)
          ? `<button class="btn btn-ghost" type="button" data-empty-action="clear">清除筛选</button>`
          : ""}
      </div>
    `;
    root.onclick = (event) => {
      const action = (event.target as Element).closest<HTMLElement>("[data-empty-action]")?.dataset.emptyAction;
      if (action === "clear") options.onClearFilters();
    };
    root.onchange = null;
    return;
  }

  if (!host || !root.contains(host)) {
    destroyGantt();
    root.innerHTML = `
      <div class="gantt-shell">
        <div class="gantt-toolbar">
          <div class="gantt-legend">
            <span class="legend-item"><span class="legend-swatch"></span>任务</span>
            <span class="legend-item"><span class="legend-swatch is-summary"></span>汇总</span>
            <span class="legend-item"><span class="legend-swatch is-milestone"></span>里程碑</span>
            <span class="legend-item"><span class="legend-swatch is-today"></span>今天</span>
            <span class="legend-item">${icon("link", "icon-sm")} 依赖</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <div class="scale-switch" role="group" aria-label="时间尺度">
              <button type="button" data-gantt-scale="day" aria-pressed="${scale === "day"}">日</button>
              <button type="button" data-gantt-scale="week" aria-pressed="${scale === "week"}">周</button>
              <button type="button" data-gantt-scale="month" aria-pressed="${scale === "month"}">月</button>
            </div>
            <button class="btn btn-small btn-ghost" type="button" data-gantt-today>今天</button>
          </div>
        </div>
        <div class="dhtmlx-gantt-host" id="mpm-gantt-host"></div>
      </div>
    `;
    host = root.querySelector<HTMLElement>("#mpm-gantt-host");
    if (!host) return;
    initializeGantt(host);
  } else {
    const dayButtons = root.querySelectorAll<HTMLButtonElement>("[data-gantt-scale]");
    for (const button of dayButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.ganttScale === scale));
    }
  }

  root.onclick = (event) => {
    const scaleButton = (event.target as Element).closest<HTMLElement>("[data-gantt-scale]");
    if (scaleButton?.dataset.ganttScale) {
      scale = scaleButton.dataset.ganttScale as GanttScale;
      renderGanttView(root, options);
      return;
    }
    if ((event.target as Element).closest("[data-gantt-today]")) {
      try {
        gantt.showDate(new Date());
      } catch {
        // The current range may not include today.
      }
      return;
    }
    const action = (event.target as Element).closest<HTMLElement>("[data-empty-action]")?.dataset.emptyAction;
    if (action === "clear") options.onClearFilters();
  };
  root.onchange = null;

  if (!host) return;
  const bounds = visibleBounds(rows, scale);
  const scroll = readScrollState();

  try {
    try {
      gantt.setSkin(document.documentElement.dataset.theme === "dark" ? "dark" : "terrace");
    } catch {
      // Older builds may not expose the skin switcher.
    }
    gantt.config.start_date = bounds.start;
    gantt.config.end_date = bounds.end;
    applyScale();
    gantt.clearAll();
    gantt.parse(toGanttData(options.document, rows) as never);
    gantt.render();
    restoreScrollState(scroll);
  } catch (error) {
    console.error("Gantt render failed", error);
    root.innerHTML = `
      <div class="empty-state">
        ${icon("alert")}
        <h2>甘特图渲染失败</h2>
        <p>${escapeHtml(error instanceof Error ? error.message : "未知错误")}</p>
      </div>
    `;
    destroyGantt();
  }
}

function initializeGantt(target: HTMLElement): void {
  const dark = document.documentElement.dataset.theme === "dark";
  try {
    gantt.setSkin(dark ? "dark" : "terrace");
  } catch {
    // Older builds may not expose the skin switcher.
  }

  gantt.config.date_format = "%Y-%m-%d";
  gantt.config.duration_unit = "day";
  gantt.config.work_time = false;
  gantt.config.round_dnd_dates = true;
  gantt.config.auto_scheduling = false;
  gantt.config.drag_move = false;
  gantt.config.drag_resize = false;
  gantt.config.drag_progress = false;
  gantt.config.drag_links = false;
  gantt.config.details_on_create = false;
  gantt.config.details_on_dblclick = false;
  gantt.config.open_tree_initially = true;
  gantt.config.show_links = true;
  gantt.config.show_progress = true;
  gantt.config.row_height = 38;
  gantt.config.bar_height = 20;
  gantt.config.grid_width = 342;
  gantt.config.min_column_width = 34;
  gantt.config.scale_height = 52;
  gantt.config.columns = [
    { name: "text", label: "任务", tree: true, width: 210, resize: true },
    { name: "start_date", label: "开始", align: "center", width: 74 },
    { name: "duration", label: "天", align: "center", width: 40 }
  ];
  gantt.templates.task_text = (_start: Date, _end: Date, task: { text?: string }) =>
    escapeHtml(task.text ?? "");
  gantt.templates.timeline_cell_class = (_task: unknown, date: Date) =>
    date.getDay() === 0 || date.getDay() === 6 ? "mpm-weekend" : "";
  gantt.templates.scale_cell_class = (date: Date) =>
    date.getDay() === 0 || date.getDay() === 6 ? "mpm-weekend" : "";
  gantt.templates.grid_date_format = (date: Date) =>
    new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(date);
  if (taskClickHandler !== null) {
    try {
      gantt.detachEvent(taskClickHandler as string);
    } catch {
      // The previous instance may already be destroyed.
    }
  }
  taskClickHandler = gantt.attachEvent("onTaskClick", (id, event) => {
    const target = event?.target as Element | undefined;
    if (target?.closest(".gantt_tree_icon")) return true;
    currentOptions?.onEdit(String(id));
    return false;
  });
  gantt.init(target);
  host = target;
}

function applyScale(): void {
  if (scale === "day") {
    gantt.config.min_column_width = 40;
    gantt.config.scale_height = 52;
    gantt.config.scales = [
      { unit: "month", step: 1, format: (date: Date) => `${date.getFullYear()}年${date.getMonth() + 1}月` },
      { unit: "day", step: 1, format: (date: Date) => String(date.getDate()) }
    ];
  } else if (scale === "week") {
    gantt.config.min_column_width = 56;
    gantt.config.scale_height = 52;
    gantt.config.scales = [
      { unit: "month", step: 1, format: (date: Date) => `${date.getFullYear()}年${date.getMonth() + 1}月` },
      { unit: "week", step: 1, format: (date: Date) => `${date.getMonth() + 1}/${date.getDate()}` }
    ];
  } else {
    gantt.config.min_column_width = 66;
    gantt.config.scale_height = 52;
    gantt.config.scales = [
      { unit: "year", step: 1, format: (date: Date) => `${date.getFullYear()}年` },
      { unit: "month", step: 1, format: (date: Date) => `${date.getMonth() + 1}月` }
    ];
  }
}

function visibleBounds(rows: TaskRow[], currentScale: GanttScale): { start: Date; end: Date } {
  const today = todayISO();
  const starts = rows.map((row) => row.task.start).filter((value): value is string => Boolean(value && parseISODate(value)));
  const ends = rows.map((row) => row.task.end).filter((value): value is string => Boolean(value && parseISODate(value)));
  let min = starts.sort()[0] ?? addDays(today, -7);
  let max = ends.sort().at(-1) ?? addDays(today, 21);

  if (min > max) {
    const swap = min;
    min = max;
    max = swap;
  }

  min = addDays(min, -2);
  max = addDays(max, 2);
  const minimumDays = currentScale === "day" ? 21 : currentScale === "week" ? 70 : 180;
  const span = daysInclusive(min, max);
  if (span < minimumDays) {
    const extra = minimumDays - span;
    min = addDays(min, -Math.floor(extra / 2));
    max = addDays(max, Math.ceil(extra / 2));
  }

  return {
    start: parseISODate(min) ?? new Date(),
    end: parseISODate(addDays(max, 1)) ?? new Date()
  };
}

function toGanttData(document: ProjectDocument, rows: TaskRow[]): { data: unknown[]; links: unknown[] } {
  const visible = new Set(rows.map((row) => row.task.id));
  const data = rows.map(({ task }) => {
    const item: Record<string, unknown> = {
      id: task.id,
      text: task.title,
      parent: task.parentId && visible.has(task.parentId) ? task.parentId : 0,
      open: true,
      progress: Math.max(0, Math.min(1, task.progress / 100)),
      type: task.type === "summary" ? "project" : task.type === "milestone" ? "milestone" : "task",
      readonly: true,
      status: task.status,
      overdue: isOverdue(task)
    };
    if (task.start) item.start_date = task.start;
    if (task.type === "milestone") {
      item.start_date = task.start;
      item.end_date = task.start;
      item.duration = 0;
    } else if (task.end) {
      item.end_date = addDays(task.end, 1);
    } else if (task.durationDays) {
      item.duration = task.durationDays;
    }
    return item;
  });

  const links = document.tasks.flatMap((task) => {
    if (!visible.has(task.id)) return [];
    return task.dependsOn
      .filter((dependency) => visible.has(dependency.taskId))
      .map((dependency) => ({
        id: `${task.id}::${dependency.taskId}::${dependency.type}`,
        source: dependency.taskId,
        target: task.id,
        type: LINK_TYPES[dependency.type],
        lag: dependency.lagDays ?? 0,
        readonly: true
      }));
  });

  return { data, links };
}

function readScrollState(): { x: number; y: number } | null {
  try {
    return gantt.getScrollState();
  } catch {
    return null;
  }
}

function restoreScrollState(state: { x: number; y: number } | null): void {
  try {
    if (state) gantt.scrollTo(state.x, state.y);
    else gantt.showDate(new Date());
  } catch {
    // Ignore scroll restoration errors.
  }
}

export function destroyGantt(): void {
  // Keep the singleton instance alive. DHTMLX 10 can re-init on a new host
  // after the old container is removed; calling destructor() here prevents
  // a later gantt.init() from rendering again.
  host = null;
}
