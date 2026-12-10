import Sortable from "sortablejs";
import type { Filters, ProjectDocument, ProjectTask, TaskStatus } from "../types";
import { STATUSES, STATUS_LABELS } from "../types";
import { boardRows, filtersActive, isOverdue } from "../filters";
import { formatRange, workingDaysInclusive } from "../model/date";
import type { ProjectStore } from "../store";
import {
  escapeHtml,
  icon,
  priorityClass,
  priorityLabel,
  showToast
} from "../ui";

export interface BoardViewOptions {
  store: ProjectStore;
  document: ProjectDocument;
  filters: Filters;
  onEdit: (taskId: string) => void;
  onAdd: (status: TaskStatus) => void;
  onDelete: (taskId: string) => void;
  onClearFilters: () => void;
  onDragStateChange?: (dragging: boolean) => void;
}

let sortables: Sortable[] = [];
let dragging = false;

export function isBoardDragging(): boolean {
  return dragging;
}

export function renderBoardView(root: HTMLElement, options: BoardViewOptions): void {
  destroySortables();
  const { document, filters } = options;
  const rows = boardRows(document, filters);

  if (!rows.length) {
    root.innerHTML = `
      <div class="empty-state">
        ${icon(filtersActive(filters) ? "search" : "board")}
        <h2>${filtersActive(filters) ? "没有匹配的任务" : "看板还是空的"}</h2>
        <p>${filtersActive(filters) ? "调整搜索词或筛选条件后再试。" : "看板显示所有可执行任务和里程碑；汇总任务只在列表与甘特图中出现。"}</p>
        ${filtersActive(filters)
          ? `<button class="btn btn-ghost" type="button" data-empty-action="clear">清除筛选</button>`
          : `<button class="btn btn-primary" type="button" data-empty-action="add">${icon("plus")} 新建任务</button>`}
      </div>
    `;
    root.onclick = (event) => {
      const action = (event.target as Element).closest<HTMLElement>("[data-empty-action]")?.dataset.emptyAction;
      if (action === "add") options.onAdd("todo");
      if (action === "clear") options.onClearFilters();
    };
    root.onchange = null;
    return;
  }

  const byStatus = new Map<TaskStatus, ProjectTask[]>(STATUSES.map((status) => [status, []]));
  for (const row of rows) {
    byStatus.get(row.task.status)?.push(row.task);
  }

  root.innerHTML = `
    <div class="board">
      ${STATUSES.map((status) => {
        const tasks = byStatus.get(status) ?? [];
        return `
          <section class="board-column" data-column-status="${status}" aria-label="${STATUS_LABELS[status]}">
            <header class="board-column-head">
              <span class="board-column-title">
                <span class="status-badge status-${status}">${STATUS_LABELS[status]}</span>
              </span>
              <span class="board-count">${tasks.length}</span>
            </header>
            <div class="board-cards" data-status="${status}">
              ${tasks.map((task) => card(task)).join("")}
            </div>
            <div style="padding:0 9px 9px">
              <button class="board-add" type="button" data-action="add" data-status="${status}">
                ${icon("plus", "icon-sm")} 在“${STATUS_LABELS[status]}”中新建
              </button>
            </div>
          </section>
        `;
      }).join("")}
    </div>
  `;

  root.onclick = (event) => {
    const actionElement = (event.target as Element).closest<HTMLElement>("[data-action]");
    if (!actionElement) return;
    const taskId = actionElement.dataset.id;
    if (actionElement.dataset.action === "edit" && taskId) options.onEdit(taskId);
    if (actionElement.dataset.action === "delete" && taskId) options.onDelete(taskId);
    if (actionElement.dataset.action === "add") {
      options.onAdd((actionElement.dataset.status ?? "todo") as TaskStatus);
    }
  };

  root.onchange = (event) => {
    const select = (event.target as Element).closest<HTMLSelectElement>("select[data-action='status']");
    if (!select) return;
    const taskId = select.dataset.id;
    const task = taskId ? options.store.getTask(taskId) : undefined;
    if (!taskId || !task) return;
    const status = select.value as TaskStatus;
    try {
      options.store.updateTask(taskId, {
        status,
        progress: status === "done" ? 100 : task.progress
      });
    } catch (error) {
      showToast(error instanceof Error ? error.message : "更新状态失败", "error");
    }
  };

  for (const container of root.querySelectorAll<HTMLElement>(".board-cards")) {
    const status = container.dataset.status as TaskStatus;
    if (!status) continue;
    sortables.push(Sortable.create(container, {
      group: "mpm-board",
      animation: 150,
      draggable: ".task-card",
      filter: "button, select, input, textarea, a",
      preventOnFilter: false,
      ghostClass: "sortable-ghost",
      dragClass: "is-dragging",
      onStart: () => {
        dragging = true;
        options.onDragStateChange?.(true);
      },
      onEnd: (event) => {
        dragging = false;
        options.onDragStateChange?.(false);
        const targetColumn = (event.to.dataset.status ?? status) as TaskStatus;
        const cards = [...event.to.querySelectorAll<HTMLElement>(".task-card")];
        const updates = cards
          .map((cardElement, index) => ({
            id: cardElement.dataset.id ?? "",
            status: targetColumn,
            order: (index + 1) * 10
          }))
          .filter((update) => update.id);
        if (!updates.length) return;
        window.setTimeout(() => {
          try {
            options.store.updateTasks(updates);
          } catch (error) {
            showToast(error instanceof Error ? error.message : "调整看板失败", "error");
          }
        }, 0);
      }
    }));
  }
}

export function destroyBoardView(): void {
  dragging = false;
  destroySortables();
}

function card(task: ProjectTask): string {
  const overdue = isOverdue(task);
  const dateText = task.type === "milestone"
    ? `里程碑 · ${task.start ?? "未设置"}`
    : formatRange(task.start, task.end);
  const working = task.start && task.end && task.type !== "milestone"
    ? ` · 工作日 ${workingDaysInclusive(task.start, task.end)} 天`
    : "";

  return `
    <article class="task-card" data-id="${escapeHtml(task.id)}" aria-label="${escapeHtml(task.title)}">
      <div class="task-card-top">
        <button class="task-card-title" type="button" data-action="edit" data-id="${escapeHtml(task.id)}">${escapeHtml(task.title)}</button>
        <span class="priority ${priorityClass(task.priority)}">${escapeHtml(priorityLabel(task.priority))}</span>
      </div>
      <div class="task-card-meta">
        <span>${escapeHtml(dateText)}${escapeHtml(working)}</span>
        ${task.assignee ? `<span class="assignee">@${escapeHtml(task.assignee)}</span>` : ""}
        ${overdue ? `<span class="badge badge-overdue">逾期</span>` : ""}
        ${task.key ? `<span class="task-key">${escapeHtml(task.key)}</span>` : ""}
      </div>
      <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${task.progress}" aria-label="${escapeHtml(task.title)} 进度">
        <div class="progress-fill ${task.status === "done" ? "is-done" : ""}" style="width:${task.progress}%"></div>
      </div>
      <div class="task-card-footer">
        <select class="inline-status" data-action="status" data-id="${escapeHtml(task.id)}" aria-label="${escapeHtml(task.title)} 的状态">
          ${STATUSES.map((status) => `<option value="${status}"${task.status === status ? " selected" : ""}>${STATUS_LABELS[status]}</option>`).join("")}
        </select>
        <span style="display:flex;align-items:center;gap:4px">
          ${(task.tags ?? []).slice(0, 2).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}
          <span class="task-key">${task.progress}%</span>
          <button class="icon-button is-danger" type="button" data-action="delete" data-id="${escapeHtml(task.id)}" title="删除任务" aria-label="删除 ${escapeHtml(task.title)}">${icon("trash", "icon-sm")}</button>
        </span>
      </div>
    </article>
  `;
}

function destroySortables(): void {
  for (const instance of sortables) instance.destroy();
  sortables = [];
}
