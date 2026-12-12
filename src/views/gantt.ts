import { gantt } from "dhtmlx-gantt";
import "dhtmlx-gantt/codebase/dhtmlxgantt.css";
import type { DependencyType, Filters, LagUnit, ProjectDocument, ProjectTask } from "../types";
import {
  DEPENDENCY_LABELS,
  DEPENDENCY_TYPES,
  LAG_UNITS,
  LAG_UNIT_LABELS,
  STATUS_LABELS,
  TYPE_LABELS
} from "../types";
import { filtersActive, isOverdue, visibleRows, type TaskRow } from "../filters";
import { addDays, daysInclusive, formatRange, parseISODate, toISODate, todayISO, workingDaysInclusive } from "../model/date";
import type { ProjectStore } from "../store";
import { escapeHtml, icon, showToast } from "../ui";

export interface GanttViewOptions {
  store: ProjectStore;
  document: ProjectDocument;
  filters: Filters;
  onEdit: (taskId: string) => void;
  onClearFilters: () => void;
  onRemoveDependency: (sourceId: string, targetId: string, type: DependencyType) => void | Promise<void>;
}

type GanttScale = "day" | "week" | "month";

let scale: GanttScale = "day";
let host: HTMLElement | null = null;
let currentRoot: HTMLElement | null = null;
let currentOptions: GanttViewOptions | null = null;
let taskClickHandler: string | number | null = null;
let taskDragStartHandler: string | number | null = null;
let taskDragHandler: string | number | null = null;
let taskDragMoveHandler: string | number | null = null;
let taskDragCancelHandler: string | number | null = null;
let rowDragStartHandler: string | number | null = null;
let rowDragBeforeEndHandler: string | number | null = null;
let rowDragEndHandler: string | number | null = null;
let linkBeforeAddHandler: string | number | null = null;
let linkDragEndHandler: string | number | null = null;
let linkClickHandler: string | number | null = null;
let tooltipReadyHandler: string | number | null = null;
let pluginsInitialized = false;
let ganttDragging = false;
let parsingGantt = false;
let lastDragAt = 0;
let pointerDown: { x: number; y: number } | null = null;
let dragTooltip: HTMLElement | null = null;
let linkMode = false;
let linkPopover: HTMLElement | null = null;
let linkPopoverCleanup: (() => void) | null = null;

const LINK_TYPES = { FS: "0", SS: "1", FF: "2", SF: "3" } as const;
const LINK_TYPES_FROM_GANTT: Record<string, DependencyType> = {
  "0": "FS",
  "1": "SS",
  "2": "FF",
  "3": "SF"
};
const GANTT_HINT_DEFAULT = "拖动任务条移动，拖两端调整工期，拖进度点改进度，拖表格行上下排序";
const GANTT_HINT_LINK = "依赖关系模式：从起点任务拖到终点任务；单击已有连线可删除；Esc 退出";

export function renderGanttView(root: HTMLElement, options: GanttViewOptions): void {
  currentOptions = options;
  currentRoot = root;
  hideGanttDragTooltip();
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
            <span class="legend-item"><span class="legend-swatch is-status-todo"></span>待办</span>
            <span class="legend-item"><span class="legend-swatch is-status-doing"></span>进行中</span>
            <span class="legend-item"><span class="legend-swatch is-status-blocked"></span>受阻</span>
            <span class="legend-item"><span class="legend-swatch is-status-done"></span>已完成</span>
            <span class="legend-item"><span class="legend-swatch is-summary"></span>汇总</span>
            <span class="legend-item"><span class="legend-swatch is-milestone"></span>里程碑</span>
            <span class="legend-item"><span class="legend-swatch is-today"></span>今天</span>
            <span class="legend-item">${icon("link", "icon-sm")} 依赖</span>
            <span class="gantt-hint" data-gantt-hint>${linkMode ? GANTT_HINT_LINK : GANTT_HINT_DEFAULT}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <button class="btn btn-small btn-ghost gantt-link-toggle" type="button" data-gantt-link-mode aria-pressed="${linkMode}">
              ${icon("link", "icon-sm")}添加依赖关系
            </button>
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
    const linkButton = (event.target as Element).closest<HTMLElement>("[data-gantt-link-mode]");
    if (linkButton) {
      setGanttLinkMode(!linkMode);
      return;
    }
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
    parsingGantt = true;
    try {
      gantt.clearAll();
      gantt.parse(toGanttData(options.document, rows) as never);
      gantt.render();
      restoreScrollState(scroll);
    } finally {
      parsingGantt = false;
    }
    syncGanttLinkModeUI();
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
  if (!pluginsInitialized) {
    gantt.plugins({ tooltip: true });
    pluginsInitialized = true;
  }
  detachGanttEvent(tooltipReadyHandler);
  tooltipReadyHandler = gantt.attachEvent("onGanttReady", () => {
    configureTaskTooltips();
  });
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
  gantt.config.drag_move = !linkMode;
  gantt.config.drag_resize = !linkMode;
  gantt.config.drag_progress = !linkMode;
  gantt.config.drag_links = linkMode;
  gantt.config.details_on_create = false;
  gantt.config.details_on_dblclick = false;
  gantt.config.open_tree_initially = true;
  gantt.config.show_links = true;
  gantt.config.show_progress = true;
  gantt.config.order_branch = linkMode ? false : "marker";
  gantt.config.order_branch_free = false;
  gantt.config.row_height = 38;
  gantt.config.bar_height = 20;
  gantt.config.grid_width = 410;
  gantt.config.min_column_width = 34;
  gantt.config.scale_height = 52;
  gantt.config.inherit_scale_class = true;
  gantt.config.columns = [
    {
      name: "text",
      label: "任务",
      tree: true,
      width: 180,
      resize: true,
      template: (task) => escapeHtml(String((task as { text?: string }).text ?? ""))
    },
    { name: "assignee", label: "负责人", align: "left", width: 64, template: (task) => escapeHtml((task as { assignee?: string }).assignee ?? "") },
    { name: "start_date", label: "开始", align: "center", width: 74 },
    { name: "duration", label: "自然日", align: "center", width: 48 }
  ];
  gantt.templates.task_text = (_start: Date, _end: Date, task: { text?: string }) =>
    escapeHtml(task.text ?? "");
  gantt.templates.timeline_cell_class = (_task: unknown, date: Date) =>
    toISODate(date) === todayISO()
      ? "mpm-today-cell"
      : date.getDay() === 0 || date.getDay() === 6 ? "mpm-weekend" : "";
  gantt.templates.scale_cell_class = (date: Date) =>
    toISODate(date) === todayISO()
      ? "mpm-today-scale"
      : date.getDay() === 0 || date.getDay() === 6 ? "mpm-weekend" : "";
  gantt.templates.grid_date_format = (date: Date) =>
    new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(date);
  gantt.templates.task_class = (_start: Date, _end: Date, task) =>
    `mpm-status-${(task as { status?: string }).status ?? "todo"}`;
  gantt.templates.tooltip_text = (start: Date, end: Date, task: { id?: string | number }) => {
    if (ganttDragging) return "";
    const source = currentOptions?.store.getTask(String(task.id));
    if (!source) return "";

    const startISO = dateValueToISO(start) ?? source.start;
    let endISO = dateValueToISO(end) ?? source.end;
    if (source.type === "milestone") endISO = startISO;
    else if (endISO) endISO = addDays(endISO, -1);
    const duration = startISO && endISO ? daysInclusive(startISO, endISO) : 0;
    const workingDays = startISO && endISO ? workingDaysInclusive(startISO, endISO) : 0;
    const assignee = source.assignee
      ? `<div class="mpm-gantt-tooltip-row">负责人：${escapeHtml(source.assignee)}</div>`
      : "";

    return `
      <div class="mpm-gantt-tooltip">
        <strong>${escapeHtml(source.title)}</strong>
        <div class="mpm-gantt-tooltip-row">${escapeHtml(TYPE_LABELS[source.type])} · ${escapeHtml(STATUS_LABELS[source.status])} · ${source.progress}%</div>
        <div class="mpm-gantt-tooltip-row">${escapeHtml(formatRange(startISO ?? undefined, endISO ?? undefined))}</div>
        <div class="mpm-gantt-tooltip-row">自然日 ${duration} 天 · 工作日 ${workingDays} 天</div>
        ${assignee}
      </div>
    `;
  };
  if (taskClickHandler !== null) {
    try {
      gantt.detachEvent(taskClickHandler as string);
    } catch {
      // The previous instance may already be destroyed.
    }
  }
  taskClickHandler = gantt.attachEvent("onTaskClick", (id, event) => {
    if (Date.now() - lastDragAt < 350) return false;
    const target = event?.target as Element | undefined;
    if (target?.closest(".gantt_tree_icon")) return true;
    if (linkMode) return false;
    currentOptions?.onEdit(String(id));
    return false;
  });
  detachGanttEvent(taskDragStartHandler);
  taskDragStartHandler = gantt.attachEvent("onBeforeTaskDrag", (id, mode) => {
    lastDragAt = Date.now();
    if (linkMode) return false;
    const task = currentOptions?.store.getTask(String(id));
    if (!task || task.type === "summary") return false;
    if (mode === "progress" && task.type !== "task") return false;
    ganttDragging = true;
    gantt.ext.tooltips?.tooltip.hide();
    return true;
  });
  detachGanttEvent(taskDragHandler);
  taskDragHandler = gantt.attachEvent("onAfterTaskDrag", (id, mode) => {
    lastDragAt = Date.now();
    ganttDragging = false;
    hideGanttDragTooltip();
    syncGanttDrag(String(id), mode);
  });
  detachGanttEvent(taskDragMoveHandler);
  taskDragMoveHandler = gantt.attachEvent("onTaskDrag", (id, mode, task, _original, event) => {
    showGanttDragTooltip(String(id), mode, task, event);
  });
  detachGanttEvent(taskDragCancelHandler);
  taskDragCancelHandler = gantt.attachEvent("onTaskDragCancel", () => {
    ganttDragging = false;
    hideGanttDragTooltip();
  });
  detachGanttEvent(rowDragStartHandler);
  rowDragStartHandler = gantt.attachEvent("onRowDragStart", () => {
    const options = currentOptions;
    return !linkMode && (!options || !filtersActive(options.filters));
  });
  detachGanttEvent(rowDragBeforeEndHandler);
  rowDragBeforeEndHandler = gantt.attachEvent("onBeforeRowDragEnd", (id, parent) => {
    const options = currentOptions;
    if (!options || filtersActive(options.filters)) return false;
    const task = options.store.getTask(String(id));
    if (!task) return false;
    const targetParent = Number(parent) === 0 ? null : String(parent);
    return task.parentId === targetParent;
  });
  detachGanttEvent(rowDragEndHandler);
  rowDragEndHandler = gantt.attachEvent("onRowDragEnd", (id) => {
    syncGanttOrder(String(id));
  });
  detachGanttEvent(linkBeforeAddHandler);
  linkBeforeAddHandler = gantt.attachEvent("onBeforeLinkAdd", () => parsingGantt);
  detachGanttEvent(linkDragEndHandler);
  linkDragEndHandler = gantt.attachEvent("onLinkDragEnd", (state) => {
    if (parsingGantt || !linkMode) return;
    const sourceId = state.link_source_id ? String(state.link_source_id) : "";
    const targetId = state.link_target_id ? String(state.link_target_id) : "";
    if (!sourceId || !targetId) return;
    if (sourceId === targetId) {
      showToast("不能将任务连接到自身", "error");
      return;
    }
    openGanttLinkPopover(
      sourceId,
      targetId,
      linkTypeFromEndpoints(Boolean(state.link_from_start), Boolean(state.link_to_start)),
      0
    );
  });
  detachGanttEvent(linkClickHandler);
  linkClickHandler = gantt.attachEvent("onLinkClick", (id) => {
    if (!linkMode) return false;
    const link = gantt.getLink(id);
    if (!link) return false;
    const type = LINK_TYPES_FROM_GANTT[String(link.type)];
    if (!type) return false;
    closeGanttLinkPopover();
    void currentOptions?.onRemoveDependency(String(link.source), String(link.target), type);
    return false;
  });
  document.removeEventListener("keydown", handleGanttLinkKeydown);
  document.addEventListener("keydown", handleGanttLinkKeydown);
  target.addEventListener("mousedown", (event) => {
    if (event.button === 0) pointerDown = { x: event.clientX, y: event.clientY };
  }, true);
  target.addEventListener("mouseup", (event) => {
    if (pointerDown && (Math.abs(event.clientX - pointerDown.x) > 4 || Math.abs(event.clientY - pointerDown.y) > 4)) {
      lastDragAt = Date.now();
    }
    pointerDown = null;
  }, true);
  host = target;
  gantt.init(target);
  syncGanttLinkModeUI();
}

function setGanttLinkMode(next: boolean): void {
  linkMode = next;
  if (!linkMode) closeGanttLinkPopover();
  try {
    gantt.ext.tooltips?.tooltip.hide();
  } catch {
    // Tooltips are optional.
  }
  syncGanttLinkModeUI();
  if (host) {
    try {
      gantt.render();
    } catch {
      // The next render will recreate the handles.
    }
  }
}

function syncGanttLinkModeUI(): void {
  const root = currentRoot;
  if (!root) return;
  const button = root.querySelector<HTMLElement>("[data-gantt-link-mode]");
  button?.setAttribute("aria-pressed", String(linkMode));
  const hint = root.querySelector<HTMLElement>("[data-gantt-hint]");
  if (hint) hint.textContent = linkMode ? GANTT_HINT_LINK : GANTT_HINT_DEFAULT;
  root.querySelector(".gantt-shell")?.classList.toggle("is-link-mode", linkMode);
  if (!host) return;
  gantt.config.drag_links = linkMode;
  gantt.config.drag_move = !linkMode;
  gantt.config.drag_resize = !linkMode;
  gantt.config.drag_progress = !linkMode;
  gantt.config.order_branch = linkMode ? false : "marker";
}

function handleGanttLinkKeydown(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  if (linkPopover) {
    event.preventDefault();
    closeGanttLinkPopover();
    return;
  }
  if (linkMode) {
    event.preventDefault();
    setGanttLinkMode(false);
  }
}

function linkTypeFromEndpoints(fromStart: boolean, toStart: boolean): DependencyType {
  if (fromStart && toStart) return "SS";
  if (fromStart) return "SF";
  return toStart ? "FS" : "FF";
}

function openGanttLinkPopover(
  sourceId: string,
  targetId: string,
  type: DependencyType,
  lagDays: number
): void {
  const options = currentOptions;
  if (!options) return;
  const source = options.store.getTask(sourceId);
  const target = options.store.getTask(targetId);
  if (!source || !target) return;

  closeGanttLinkPopover();
  const popover = document.createElement("div");
  popover.className = "gantt-link-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", "添加依赖");
  popover.innerHTML = `
    <div class="gantt-link-popover-head">
      <strong>添加依赖</strong>
      <button class="icon-button" type="button" data-link-close aria-label="关闭">${icon("x", "icon-sm")}</button>
    </div>
    <div class="gantt-link-route">
      <span>前置任务</span>
      <strong title="${escapeHtml(source.title)}">${escapeHtml(source.title)}</strong>
      <span>后续任务</span>
      <strong title="${escapeHtml(target.title)}">${escapeHtml(target.title)}</strong>
    </div>
    <label class="gantt-link-field">
      <span>依赖类型</span>
      <select data-link-type>
        ${DEPENDENCY_TYPES.map((item) => `<option value="${item}"${item === type ? " selected" : ""}>${item} · ${DEPENDENCY_LABELS[item]}</option>`).join("")}
      </select>
    </label>
    <div class="gantt-link-lag-grid">
      <label class="gantt-link-field">
        <span>Lag</span>
        <input data-link-lag type="number" step="1" value="${lagDays}" inputmode="numeric">
      </label>
      <label class="gantt-link-field">
        <span>单位</span>
        <select data-link-unit>
          ${LAG_UNITS.map((unit) => `<option value="${unit}"${unit === "calendar" ? " selected" : ""}>${LAG_UNIT_LABELS[unit]}</option>`).join("")}
        </select>
      </label>
    </div>
    <p class="gantt-link-help">根据拖动方向预选，可修改。</p>
    <p class="gantt-link-error" data-link-error hidden></p>
    <div class="gantt-link-actions">
      <button class="btn btn-small btn-ghost" type="button" data-link-cancel>取消</button>
      <button class="btn btn-small btn-primary" type="button" data-link-confirm>添加依赖</button>
    </div>
  `;
  document.body.append(popover);
  linkPopover = popover;
  positionGanttLinkPopover(popover, targetId);

  const error = popover.querySelector<HTMLElement>("[data-link-error]");
  const showError = (message: string): void => {
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (!popover.contains(event.target as Node)) closeGanttLinkPopover();
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  linkPopoverCleanup = () => document.removeEventListener("pointerdown", onPointerDown, true);

  popover.querySelector("[data-link-close]")?.addEventListener("click", closeGanttLinkPopover);
  popover.querySelector("[data-link-cancel]")?.addEventListener("click", closeGanttLinkPopover);
  popover.querySelector("[data-link-confirm]")?.addEventListener("click", () => {
    const selectedType = popover.querySelector<HTMLSelectElement>("[data-link-type]")?.value as DependencyType | undefined;
    const lagValue = popover.querySelector<HTMLInputElement>("[data-link-lag]")?.value.trim() ?? "";
    const lagUnit = popover.querySelector<HTMLSelectElement>("[data-link-unit]")?.value as LagUnit | undefined;
    const parsedLag = lagValue === "" ? 0 : Number(lagValue);
    if (!selectedType || !DEPENDENCY_TYPES.includes(selectedType)) {
      showError("请选择有效的依赖类型。");
      return;
    }
    if (!Number.isFinite(parsedLag)) {
      showError("Lag 必须是有效数字。");
      return;
    }
    if (error) error.hidden = true;
    try {
      options.store.addDependency(targetId, {
        taskId: sourceId,
        type: selectedType,
        lagDays: parsedLag,
        lagUnit: lagUnit ?? "calendar"
      });
      closeGanttLinkPopover();
      showToast(`已添加依赖：${source.title} → ${target.title}`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message.split("\n")[0] : "添加依赖失败。";
      showError(message || "添加依赖失败。");
    }
  });
  popover.querySelector<HTMLSelectElement>("[data-link-type]")?.focus();
}

function positionGanttLinkPopover(popover: HTMLElement, targetId: string): void {
  const node = gantt.getTaskNode(targetId);
  const rect = node?.getBoundingClientRect();
  const margin = 12;
  const width = popover.offsetWidth;
  const height = popover.offsetHeight;
  let left = rect ? rect.left : (window.innerWidth - width) / 2;
  let top = rect ? rect.bottom + 8 : (window.innerHeight - height) / 2;
  if (rect && top + height > window.innerHeight - margin) top = rect.top - height - 8;
  left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
  top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function closeGanttLinkPopover(): void {
  linkPopoverCleanup?.();
  linkPopoverCleanup = null;
  linkPopover?.remove();
  linkPopover = null;
}

function configureTaskTooltips(): void {
  const tooltips = gantt.ext.tooltips;
  if (!tooltips) return;
  tooltips.detach("[data-task-id]:not(.gantt_task_row)");
  tooltips.detach(".gantt_task_line");
  tooltips.tooltipFor({
    selector: ".gantt_task_line",
    global: false,
    html: (_event, node) => {
      const taskId = node.getAttribute("data-task-id") ?? node.getAttribute("task_id");
      const task = taskId ? gantt.getTask(taskId) : null;
      if (!task) return "";
      const start = task.start_date instanceof Date ? task.start_date : new Date(String(task.start_date));
      const end = task.end_date instanceof Date ? task.end_date : start;
      return gantt.templates.tooltip_text(start, end, task) || "";
    }
  });
}

function detachGanttEvent(handler: string | number | null): void {
  if (handler === null) return;
  try {
    gantt.detachEvent(handler as string);
  } catch {
    // The previous instance may already be destroyed.
  }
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
      readonly: task.type === "summary",
      assignee: task.assignee ?? "",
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

function syncGanttDrag(taskId: string, mode: string): void {
  const options = currentOptions;
  if (!options) return;
  const source = options.store.getTask(taskId);
  if (!source) return;
  const dragged = gantt.getTask(taskId);
  let patch: Partial<ProjectTask> | null = null;
  let message = "";

  if (mode === "progress") {
    if (source.type !== "task") return;
    const progress = Math.max(0, Math.min(100, Math.round(Number(dragged.progress) * 100)));
    if (progress === source.progress) return;
    patch = { progress };
    if (progress >= 100) patch.status = "done";
    else if (source.status === "done") patch.status = "doing";
    message = `已更新「${source.title}」进度：${progress}%`;
  } else {
    const start = dateValueToISO(dragged.start_date);
    if (!start) return;
    let end = dateValueToISO(dragged.end_date);
    if (source.type === "milestone") {
      end = start;
    } else {
      if (!end) return;
      end = addDays(end, -1);
      if (end < start) end = start;
    }
    const durationDays = daysInclusive(start, end);
    if (source.start === start && source.end === end && source.durationDays === durationDays) return;
    patch = { start, end, durationDays };
    message = `已调整「${source.title}」：${formatRange(start, end)} · ${durationDays} 个自然日`;
  }

  const root = currentRoot;
  window.setTimeout(() => {
    try {
      options.store.updateTask(taskId, patch!);
      showToast(message);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "调整任务失败", "error");
      if (root) renderGanttView(root, options);
    }
  }, 0);
}

function syncGanttOrder(taskId: string): void {
  const options = currentOptions;
  if (!options || filtersActive(options.filters)) return;
  const task = options.store.getTask(taskId);
  if (!task) return;

  const siblings = options.store.snapshot.tasks
    .filter((item) => item.parentId === task.parentId)
    .sort((left, right) => left.order - right.order || left.title.localeCompare(right.title, "zh-CN"));
  const orderedIds = gantt.getChildren(task.parentId ?? 0).map(String);
  if (orderedIds.length !== siblings.length) return;

  const updates = orderedIds
    .map((id, index) => ({ id, patch: { order: (index + 1) * 10 } }))
    .filter(({ id, patch }) => options.store.getTask(id)?.order !== patch.order);
  if (!updates.length) return;

  const root = currentRoot;
  window.setTimeout(() => {
    try {
      options.store.updateTasks(updates);
      showToast(`已调整「${task.title}」的显示顺序`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "调整顺序失败", "error");
      if (root) renderGanttView(root, options);
    }
  }, 0);
}

function dateValueToISO(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : toISODate(value);
  }
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : toISODate(date);
  }
  return null;
}

function showGanttDragTooltip(
  taskId: string,
  mode: string,
  task: { start_date?: unknown; end_date?: unknown; progress?: unknown },
  event: Event
): void {
  const source = currentOptions?.store.getTask(taskId);
  if (!source) return;

  let text = "";
  if (mode === "progress") {
    const progress = Math.max(0, Math.min(100, Math.round(Number(task.progress) * 100)));
    text = `进度 ${progress}%`;
  } else {
    const start = dateValueToISO(task.start_date);
    let end = dateValueToISO(task.end_date);
    if (!start || !end) return;
    if (source.type === "milestone") {
      end = start;
    } else {
      end = addDays(end, -1);
      if (end < start) end = start;
    }
    text = `${formatRange(start, end)} · 自然日 ${daysInclusive(start, end)} 天 · 工作日 ${workingDaysInclusive(start, end)} 天`;
  }

  const tooltip = ensureDragTooltip();
  tooltip.textContent = text;
  tooltip.hidden = false;
  if (event instanceof MouseEvent) {
    const margin = 14;
    const left = Math.min(event.clientX + margin, window.innerWidth - tooltip.offsetWidth - 8);
    const top = Math.min(event.clientY + margin, window.innerHeight - tooltip.offsetHeight - 8);
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  }
}

function ensureDragTooltip(): HTMLElement {
  if (dragTooltip) return dragTooltip;
  const element = document.createElement("div");
  element.className = "gantt-drag-tooltip";
  element.setAttribute("role", "tooltip");
  element.hidden = true;
  document.body.append(element);
  dragTooltip = element;
  return element;
}

function hideGanttDragTooltip(): void {
  if (dragTooltip) dragTooltip.hidden = true;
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
  linkMode = false;
  closeGanttLinkPopover();
  document.removeEventListener("keydown", handleGanttLinkKeydown);
  host = null;
  hideGanttDragTooltip();
}
