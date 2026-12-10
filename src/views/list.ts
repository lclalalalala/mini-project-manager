import type { Filters, ProjectDocument, TaskStatus } from "../types";
import { STATUSES, STATUS_LABELS, TYPE_LABELS } from "../types";
import {
  filtersActive,
  isOverdue,
  visibleRows
} from "../filters";
import { formatRange, workingDaysInclusive } from "../model/date";
import type { ProjectStore } from "../store";
import {
  escapeHtml,
  icon,
  priorityClass,
  priorityLabel,
  showToast
} from "../ui";

export interface ListViewOptions {
  store: ProjectStore;
  document: ProjectDocument;
  filters: Filters;
  onEdit: (taskId: string) => void;
  onAddChild: (parentId: string) => void;
  onDelete: (taskId: string) => void;
  onClearFilters: () => void;
}

const collapsed = new Set<string>();

export function resetListView(): void {
  collapsed.clear();
}

export function renderListView(root: HTMLElement, options: ListViewOptions): void {
  const { document, filters } = options;
  const rows = visibleRows(document, filters);

  if (!rows.length) {
    root.innerHTML = emptyState(filtersActive(filters));
    bindEmptyState(root, options);
    return;
  }

  const successors = new Map<string, number>();
  for (const task of document.tasks) {
    for (const dependency of task.dependsOn) {
      successors.set(dependency.taskId, (successors.get(dependency.taskId) ?? 0) + 1);
    }
  }

  let hiddenBelow: number | null = null;
  const body: string[] = [];
  const filtering = filtersActive(filters);

  for (const row of rows) {
    if (hiddenBelow !== null && row.depth > hiddenBelow) continue;
    hiddenBelow = null;

    const task = row.task;
    const isCollapsed = !filtering && row.hasChildren && collapsed.has(task.id);
    if (isCollapsed) hiddenBelow = row.depth;

    const canAddChild = task.type !== "milestone";
    const overdue = isOverdue(task);
    const dateRange = formatRange(task.start, task.end);
    const showWorkingDays = Boolean(task.start && task.end);
    const durationText = task.type === "summary"
      ? "自动汇总"
      : task.type === "milestone"
        ? "里程碑"
        : `自然日 ${task.durationDays ?? "-"} 天`;

    const toggle = row.hasChildren && !filtering
      ? `<button class="tree-toggle" type="button" data-action="toggle" data-id="${escapeHtml(task.id)}" aria-expanded="${isCollapsed ? "false" : "true"}" aria-label="${isCollapsed ? "展开" : "折叠"}${escapeHtml(task.title)}">${icon(isCollapsed ? "chevron-right" : "chevron-down", "icon-sm")}</button>`
      : `<span class="tree-spacer" aria-hidden="true"></span>`;

    body.push(`
      <tr class="${task.type === "summary" ? "is-summary" : ""} ${task.status === "done" ? "is-done" : ""}" data-row-id="${escapeHtml(task.id)}">
        <td>
          <div class="task-title-cell">
            <span class="tree-indent" style="width:${row.depth * 18}px"></span>
            ${toggle}
            <button class="task-title-button ${task.type === "summary" ? "is-summary" : ""}" type="button" data-action="edit" data-id="${escapeHtml(task.id)}" title="编辑 ${escapeHtml(task.title)}">
              ${task.type !== "task" ? `<span class="badge badge-type-${task.type}">${TYPE_LABELS[task.type]}</span>` : ""}
              <span class="task-title-text">${escapeHtml(task.title)}</span>
              ${task.key ? `<span class="task-key">${escapeHtml(task.key)}</span>` : ""}
              ${overdue ? `<span class="badge badge-overdue">逾期</span>` : ""}
            </button>
          </div>
        </td>
        <td>
          <select class="inline-status" data-action="status" data-id="${escapeHtml(task.id)}" aria-label="${escapeHtml(task.title)} 的状态">
            ${STATUSES.map((status) => `<option value="${status}"${task.status === status ? " selected" : ""}>${STATUS_LABELS[status]}</option>`).join("")}
          </select>
        </td>
        <td><span class="${task.assignee ? "assignee" : "assignee is-empty"}">${escapeHtml(task.assignee ?? "未分配")}</span></td>
        <td><span class="priority ${priorityClass(task.priority)}">${escapeHtml(priorityLabel(task.priority))}</span></td>
        <td>
          <div class="progress-cell">
            <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${task.progress}" aria-label="${escapeHtml(task.title)} 进度">
              <div class="progress-fill ${task.status === "done" ? "is-done" : ""}" style="width:${task.progress}%"></div>
            </div>
            <output>${task.progress}%</output>
          </div>
        </td>
        <td class="date-cell">
          ${escapeHtml(dateRange)}
          <small>${escapeHtml(durationText)}${showWorkingDays ? ` · 工作日 ${workingDaysInclusive(task.start!, task.end!)} 天` : ""}</small>
        </td>
        <td>
          <span class="badge" title="前置依赖 ${task.dependsOn.length} 个；后续任务 ${successors.get(task.id) ?? 0} 个">${icon("link", "icon-sm")}${task.dependsOn.length} / ${successors.get(task.id) ?? 0}</span>
        </td>
        <td>
          <div class="tag-list">
            ${(task.tags ?? []).slice(0, 3).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}
            ${(task.tags ?? []).length > 3 ? `<span class="tag">+${(task.tags ?? []).length - 3}</span>` : ""}
          </div>
        </td>
        <td>
          <div class="row-actions">
            ${canAddChild ? `<button class="icon-button" type="button" data-action="add-child" data-id="${escapeHtml(task.id)}" title="添加子任务" aria-label="为 ${escapeHtml(task.title)} 添加子任务">${icon("plus", "icon-sm")}</button>` : ""}
            <button class="icon-button" type="button" data-action="edit" data-id="${escapeHtml(task.id)}" title="编辑任务" aria-label="编辑 ${escapeHtml(task.title)}">${icon("pencil", "icon-sm")}</button>
            <button class="icon-button is-danger" type="button" data-action="delete" data-id="${escapeHtml(task.id)}" title="删除任务" aria-label="删除 ${escapeHtml(task.title)}">${icon("trash", "icon-sm")}</button>
          </div>
        </td>
      </tr>
    `);
  }

  root.innerHTML = `
    <div class="panel">
      <div class="task-table-wrap">
        <table class="task-table">
          <thead>
            <tr>
              <th scope="col">任务</th>
              <th scope="col">状态</th>
              <th scope="col">负责人</th>
              <th scope="col">优先级</th>
              <th scope="col">进度</th>
              <th scope="col">日期 / 工期</th>
              <th scope="col" title="前置 / 后续">依赖</th>
              <th scope="col">标签</th>
              <th scope="col"><span class="sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody>${body.join("")}</tbody>
        </table>
      </div>
    </div>
  `;

  root.onclick = (event) => {
    const actionElement = (event.target as Element).closest<HTMLElement>("[data-action]");
    if (!actionElement) return;
    const taskId = actionElement.dataset.id;
    if (!taskId) return;

    switch (actionElement.dataset.action) {
      case "toggle":
        if (collapsed.has(taskId)) collapsed.delete(taskId);
        else collapsed.add(taskId);
        renderListView(root, options);
        break;
      case "edit":
        options.onEdit(taskId);
        break;
      case "add-child":
        options.onAddChild(taskId);
        break;
      case "delete":
        options.onDelete(taskId);
        break;
      default:
        break;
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
}

function emptyState(filtered: boolean): string {
  if (filtered) {
    return `
      <div class="empty-state">
        ${icon("search")}
        <h2>没有匹配的任务</h2>
        <p>调整搜索词或筛选条件，也可以清除全部筛选。</p>
        <button class="btn btn-ghost" type="button" data-empty-action="clear">清除筛选</button>
      </div>
    `;
  }
  return `
    <div class="empty-state">
      ${icon("list")}
      <h2>还没有任务</h2>
      <p>从第一个任务开始。可以设置类型、父任务、日期、进度和依赖。</p>
      <button class="btn btn-primary" type="button" data-empty-action="add">${icon("plus")} 新建任务</button>
    </div>
  `;
}

function bindEmptyState(root: HTMLElement, options: ListViewOptions): void {
  root.onclick = (event) => {
    const action = (event.target as Element).closest<HTMLElement>("[data-empty-action]")?.dataset.emptyAction;
    if (action === "add") options.onAddChild("");
    if (action === "clear") options.onClearFilters();
  };
  root.onchange = null;
}
