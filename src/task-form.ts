import type {
  Dependency,
  DependencyType,
  LagUnit,
  Priority,
  ProjectTask,
  TaskStatus,
  TaskType
} from "./types";
import {
  DEPENDENCY_LABELS,
  DEPENDENCY_TYPES,
  LAG_UNITS,
  LAG_UNIT_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  STATUSES,
  STATUS_LABELS,
  TASK_TYPES,
  TYPE_LABELS
} from "./types";
import { flattenTree, getDescendantIds } from "./model/graph";
import { cloneTask } from "./model/schema";
import {
  formatDateLong,
  daysInclusive,
  endFromDuration,
  endFromWorkingDays,
  todayISO,
  workingDaysInclusive
} from "./model/date";
import { ProjectValidationError } from "./model/validation";
import { isSafeArtifactUrl } from "./model/artifact";
import type { ProjectStore } from "./store";
import { escapeHtml, icon, showToast, uid } from "./ui";

interface TaskDialogOptions {
  store: ProjectStore;
  taskId?: string;
  defaultStatus: TaskStatus;
  defaultParentId?: string | null;
  onSaved: () => void;
  confirmDelete: (title: string, count: number) => Promise<boolean>;
}

export function openTaskDialog(options: TaskDialogOptions): void {
  const { store, taskId } = options;
  const dialog = document.querySelector<HTMLDialogElement>("#task-dialog");
  if (!dialog) return;

  const existing = taskId ? store.getTask(taskId) : undefined;
  const task = existing ? cloneTask(existing) : null;
  const project = store.snapshot;
  const blockedIds = task ? new Set([task.id, ...getDescendantIds(project, task.id)]) : new Set<string>();
  const parentOptions = flattenTree(project).filter(({ task: item }) => !blockedIds.has(item.id));
  const dependencyOptions = flattenTree(project).filter(({ task: item }) => item.id !== task?.id);
  const assigneeOptions = [...new Set(project.tasks.map((item) => item.assignee).filter((value): value is string => Boolean(value)))]
    .sort((left, right) => left.localeCompare(right, "zh-CN"));
  const newOrder = Math.max(0, ...project.tasks.map((item) => item.order)) + 1;
  const initialType = task?.type ?? "task";
  const initialStart = task?.start ?? todayISO();
  const initialDuration = task?.durationDays ?? 1;
  const initialEnd = task?.end ?? endFromDuration(initialStart, initialDuration);
  const initialWorkingDuration = task?.start && task?.end
    ? workingDaysInclusive(task.start, task.end)
    : workingDaysInclusive(initialStart, initialEnd);
  const initialProgress = task?.progress ?? 0;
  const initialStatus = task?.status ?? options.defaultStatus;
  const initialPriority = task?.priority ?? "P2";
  const initialParent = task?.parentId ?? options.defaultParentId ?? null;
  const title = existing ? "编辑任务" : "新建任务";
  const parentLabel = project.project.title;

  dialog.innerHTML = `
    <form class="dialog-form task-form" id="task-form" method="dialog" novalidate>
      <header class="dialog-head">
        <p class="eyebrow">${escapeHtml(parentLabel)}</p>
        <h1>${title}</h1>
      </header>
      <div class="form-error" id="task-form-errors" role="alert" hidden></div>
      <div class="field">
        <label for="task-title-input">任务名称 <span class="req" aria-hidden="true">*</span></label>
        <input id="task-title-input" name="title" type="text" required maxlength="120" autocomplete="off" value="${escapeHtml(task?.title ?? "")}" placeholder="例如：完成落地页视觉稿" autofocus>
      </div>
      <div class="field-row field-row-3">
        <div class="field">
          <label for="task-type-input">类型</label>
          <select id="task-type-input" name="type">
            ${TASK_TYPES.map((type) => `<option value="${type}"${initialType === type ? " selected" : ""}>${TYPE_LABELS[type]}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="task-status-input">状态</label>
          <select id="task-status-input" name="status">
            ${STATUSES.map((status) => `<option value="${status}"${initialStatus === status ? " selected" : ""}>${STATUS_LABELS[status]}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="task-priority-input">优先级</label>
          <select id="task-priority-input" name="priority">
            ${PRIORITIES.map((priority) => `<option value="${priority}"${initialPriority === priority ? " selected" : ""}>${PRIORITY_LABELS[priority]}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="task-parent-input">父任务</label>
          <select id="task-parent-input" name="parentId">
            <option value="">无（根任务）</option>
            ${parentOptions.map(({ task: item, depth }) => `<option value="${escapeHtml(item.id)}"${initialParent === item.id ? " selected" : ""}>${"　".repeat(depth)}${escapeHtml(item.title)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="task-key-input">短键 <span class="hint">选填</span></label>
          <input id="task-key-input" name="key" type="text" maxlength="24" autocomplete="off" value="${escapeHtml(task?.key ?? "")}" placeholder="例如：DESIGN">
        </div>
        <div class="field">
          <label for="task-order-input">排序</label>
          <input id="task-order-input" name="order" type="number" step="1" value="${task?.order ?? newOrder}">
        </div>
      </div>
      <fieldset class="form-section" id="task-date-section">
        <legend>日期与进度</legend>
        <div class="field-row field-row-3">
          <div class="field">
            <label for="task-start-input">开始日期 <span class="req" aria-hidden="true">*</span></label>
            <input id="task-start-input" name="start" type="date" value="${initialStart}">
          </div>
          <div class="field" id="end-field">
            <label for="task-end-input">结束日期 <span class="hint">包含当天</span></label>
            <input id="task-end-input" name="end" type="date" value="${initialEnd}">
          </div>
          <div class="field" id="duration-field">
            <label for="task-duration-input">工期（工作日）</label>
            <input id="task-duration-input" name="workingDays" type="number" min="0" step="1" value="${initialWorkingDuration}">
          </div>
        </div>
        <p class="field-hint" id="duration-hint"></p>
        <div class="field">
          <label for="task-progress-input">进度 <output id="progress-output">${initialProgress}%</output></label>
          <input id="task-progress-input" name="progress" type="range" min="0" max="100" step="1" value="${initialProgress}">
        </div>
        <p class="field-hint" id="summary-hint" hidden>汇总任务的日期和进度由子任务自动计算。</p>
      </fieldset>
      <div class="field-row">
        <div class="field">
          <label for="task-assignee-input">负责人</label>
          <input id="task-assignee-input" name="assignee" type="text" maxlength="80" autocomplete="off" list="assignee-options" value="${escapeHtml(task?.assignee ?? "")}" placeholder="例如：林晓">
          <datalist id="assignee-options">
            ${assigneeOptions.map((assignee) => `<option value="${escapeHtml(assignee)}"></option>`).join("")}
          </datalist>
        </div>
        <div class="field">
          <label for="task-tags-input">标签 <span class="hint">用逗号分隔</span></label>
          <input id="task-tags-input" name="tags" type="text" autocomplete="off" value="${escapeHtml((task?.tags ?? []).join(", "))}" placeholder="design, web">
        </div>
      </div>
      <div class="field">
        <label for="task-notes-input">备注</label>
        <textarea id="task-notes-input" name="notes" rows="3" maxlength="3000" placeholder="补充说明、验收标准或链接…">${escapeHtml(task?.notes ?? "")}</textarea>
      </div>
      <fieldset class="form-section">
        <legend>产物</legend>
        <div class="field">
          <label for="task-artifact-url-input">产物链接 <span class="hint">选填</span></label>
          <input id="task-artifact-url-input" name="artifactUrl" type="text" inputmode="url" maxlength="2000" autocomplete="off" value="${escapeHtml(task?.artifact?.url ?? "")}" placeholder="https://… 或 ./artifacts/design.pdf">
        </div>
        <div class="field">
          <label for="task-artifact-note-input">产物说明</label>
          <input id="task-artifact-note-input" name="artifactNote" type="text" maxlength="240" autocomplete="off" value="${escapeHtml(task?.artifact?.note ?? "")}" placeholder="例如：最终视觉稿及组件清单">
        </div>
      </fieldset>
      <fieldset class="form-section">
        <legend>依赖关系</legend>
        <div class="dependency-editor" id="dependency-editor">
          ${(task?.dependsOn ?? []).map((dependency) => dependencyRow(dependency, dependencyOptions, task?.id)).join("")}
        </div>
        <button type="button" class="btn btn-ghost btn-small" id="add-dependency">${icon("plus", "icon-sm")} 添加依赖</button>
      </fieldset>
      <footer class="dialog-actions">
        ${existing ? `<button type="button" class="btn btn-danger-ghost" id="delete-task-button">${icon("trash", "icon-sm")} 删除任务</button>` : ""}
        <span class="dialog-actions-spacer"></span>
        <button type="button" class="btn btn-ghost" data-close-dialog>取消</button>
        <button type="submit" class="btn btn-primary">${existing ? "保存任务" : "创建任务"}</button>
      </footer>
    </form>
  `;

  const form = dialog.querySelector<HTMLFormElement>("#task-form");
  const errorBox = dialog.querySelector<HTMLElement>("#task-form-errors");
  const typeInput = dialog.querySelector<HTMLSelectElement>("#task-type-input");
  const startInput = dialog.querySelector<HTMLInputElement>("#task-start-input");
  const endInput = dialog.querySelector<HTMLInputElement>("#task-end-input");
  const durationInput = dialog.querySelector<HTMLInputElement>("#task-duration-input");
  const progressInput = dialog.querySelector<HTMLInputElement>("#task-progress-input");
  const progressOutput = dialog.querySelector<HTMLOutputElement>("#progress-output");
  const durationHint = dialog.querySelector<HTMLElement>("#duration-hint");
  const summaryHint = dialog.querySelector<HTMLElement>("#summary-hint");
  const endField = dialog.querySelector<HTMLElement>("#end-field");
  const durationField = dialog.querySelector<HTMLElement>("#duration-field");
  const dependencyEditor = dialog.querySelector<HTMLElement>("#dependency-editor");

  if (!form || !errorBox || !typeInput || !startInput || !endInput || !durationInput || !progressInput || !progressOutput || !durationHint || !summaryHint || !endField || !durationField || !dependencyEditor) {
    return;
  }

  const syncDates = (source: "start" | "end" | "duration"): void => {
    if (source !== "end" && startInput.value && durationInput.value) {
      endInput.value = endFromWorkingDays(startInput.value, Number(durationInput.value) || 0);
    } else if (source === "end" && startInput.value && endInput.value) {
      durationInput.value = String(workingDaysInclusive(startInput.value, endInput.value));
    } else if (source === "duration" && startInput.value) {
      endInput.value = endFromWorkingDays(startInput.value, Number(durationInput.value) || 0);
    }
    updateDurationHint();
  };

  const updateDurationHint = (): void => {
    if (typeInput.value === "summary") {
      durationHint.textContent = "日期和进度由子任务汇总";
      return;
    }
    if (!startInput.value || !endInput.value) {
      durationHint.textContent = "";
      return;
    }
    const calendar = daysInclusive(startInput.value, endInput.value);
    const working = workingDaysInclusive(startInput.value, endInput.value);
    durationHint.textContent = `${formatDateLong(startInput.value)} → ${formatDateLong(endInput.value)} · 自然日 ${calendar} 天 · 工作日 ${working} 天`;
  };

  const syncType = (): void => {
    const type = typeInput.value as TaskType;
    const isSummary = type === "summary";
    const isMilestone = type === "milestone";
    startInput.disabled = isSummary;
    endInput.disabled = isSummary || isMilestone;
    durationInput.disabled = isSummary || isMilestone;
    progressInput.disabled = isSummary;
    summaryHint.hidden = !isSummary;
    endField.classList.toggle("is-hidden", isMilestone);
    durationField.classList.toggle("is-hidden", isMilestone);
    if (isMilestone && startInput.value) {
      endInput.value = startInput.value;
      durationInput.value = "1";
    }
    updateDurationHint();
  };

  typeInput.addEventListener("change", syncType);
  startInput.addEventListener("change", () => syncDates("start"));
  endInput.addEventListener("change", () => syncDates("end"));
  durationInput.addEventListener("change", () => syncDates("duration"));
  progressInput.addEventListener("input", () => {
    progressOutput.textContent = `${progressInput.value}%`;
  });

  dialog.querySelector("#add-dependency")?.addEventListener("click", () => {
    const row = document.createElement("div");
    row.className = "dependency-row";
    row.dataset.dependencyRow = "true";
    row.innerHTML = dependencyRowContent({ taskId: "", type: "FS", lagUnit: "calendar" }, dependencyOptions, task?.id);
    dependencyEditor.append(row);
  });

  dialog.onclick = async (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-close-dialog]")) {
      dialog.close();
      return;
    }
    if (target.closest("[data-remove-dependency]")) {
      target.closest("[data-dependency-row]")?.remove();
      return;
    }
    if (target.closest("#delete-task-button") && existing) {
      const descendantCount = getDescendantIds(store.snapshot, existing.id).length;
      const confirmed = await options.confirmDelete(existing.title, 1 + descendantCount);
      if (!confirmed) return;
      store.deleteTaskCascade(existing.id);
      dialog.close();
      options.onSaved();
      showToast(`已删除 ${1 + descendantCount} 个任务`);
    }
  };

  form.addEventListener("submit", (event: SubmitEvent) => {
    event.preventDefault();
    errorBox.hidden = true;
    const titleValue = (form.elements.namedItem("title") as HTMLInputElement).value.trim();
    if (!titleValue) {
      errorBox.textContent = "请输入任务名称。";
      errorBox.hidden = false;
      (form.elements.namedItem("title") as HTMLInputElement).focus();
      return;
    }

    const type = typeInput.value as TaskType;
    const status = (form.elements.namedItem("status") as HTMLSelectElement).value as TaskStatus;
    const priority = (form.elements.namedItem("priority") as HTMLSelectElement).value as Priority;
    const parentValue = (form.elements.namedItem("parentId") as HTMLSelectElement).value;
    const key = (form.elements.namedItem("key") as HTMLInputElement).value.trim();
    const rank = Number((form.elements.namedItem("order") as HTMLInputElement).value) || newOrder;
    const progress = type === "summary" ? 0 : Number(progressInput.value);
    const assignee = (form.elements.namedItem("assignee") as HTMLInputElement).value.trim();
    const tags = (form.elements.namedItem("tags") as HTMLInputElement).value
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const notes = (form.elements.namedItem("notes") as HTMLTextAreaElement).value.trim();
    const artifactUrl = (form.elements.namedItem("artifactUrl") as HTMLInputElement).value.trim();
    const artifactNote = (form.elements.namedItem("artifactNote") as HTMLInputElement).value.trim();
    const dependsOn = readDependencies(dependencyEditor);

    if (artifactNote && !artifactUrl) {
      errorBox.textContent = "填写产物说明时，请同时填写产物链接。";
      errorBox.hidden = false;
      return;
    }
    if (artifactUrl && !isSafeArtifactUrl(artifactUrl)) {
      errorBox.textContent = "产物链接格式不受支持；请使用 http(s)、file:// 或本地相对路径。";
      errorBox.hidden = false;
      return;
    }
    const artifact = artifactUrl
      ? { url: artifactUrl, ...(artifactNote ? { note: artifactNote } : {}) }
      : undefined;

    let start: string | undefined;
    let end: string | undefined;
    let durationDays: number | undefined;

    if (type === "summary") {
      start = undefined;
      end = undefined;
      durationDays = undefined;
    } else {
      start = startInput.value || undefined;
      end = type === "milestone" ? start : (endInput.value || undefined);
      durationDays = type === "milestone" ? 1 : start && end ? daysInclusive(start, end) : undefined;
      if (start && end && end < start) {
        errorBox.textContent = "结束日期不能早于开始日期。";
        errorBox.hidden = false;
        return;
      }
      if (type === "task" && (!start || (!end && !durationDays))) {
        errorBox.textContent = "普通任务需要开始日期，以及结束日期或工期。";
        errorBox.hidden = false;
        return;
      }
      if (type === "milestone" && !start) {
        errorBox.textContent = "里程碑需要开始日期。";
        errorBox.hidden = false;
        return;
      }
    }

    const patch: Partial<ProjectTask> = {
      title: titleValue,
      type,
      status,
      priority,
      assignee: assignee || undefined,
      parentId: parentValue || null,
      key: key || undefined,
      order: rank,
      progress: Math.max(0, Math.min(100, Math.round(progress))),
      start,
      end,
      durationDays,
      dependsOn,
      notes: notes || undefined,
      tags: tags.length ? tags : undefined,
      artifact
    };

    try {
      if (existing) {
        store.updateTask(existing.id, patch);
      } else {
        store.addTask({
          id: uid(),
          ...patch,
          title: titleValue,
          type,
          parentId: parentValue || null,
          order: rank,
          status,
          progress: Math.max(0, Math.min(100, Math.round(progress))),
          dependsOn
        } as ProjectTask);
      }
      dialog.close();
      options.onSaved();
      showToast(existing ? "任务已保存" : "任务已创建");
    } catch (error) {
      errorBox.innerHTML = error instanceof ProjectValidationError
        ? error.issues.map((issue) => `<div>${escapeHtml(issue.message)}</div>`).join("")
        : escapeHtml(error instanceof Error ? error.message : "保存任务失败");
      errorBox.hidden = false;
    }
  });

  syncType();
  updateDurationHint();
  if (dialog.open) dialog.close();
  dialog.showModal();
  form.querySelector<HTMLInputElement>("#task-title-input")?.focus();
}

function dependencyRow(
  dependency: Dependency,
  options: Array<{ task: ProjectTask; depth: number }>,
  currentId?: string
): string {
  return `<div class="dependency-row" data-dependency-row>${dependencyRowContent(dependency, options, currentId)}</div>`;
}

function dependencyRowContent(
  dependency: Dependency,
  options: Array<{ task: ProjectTask; depth: number }>,
  currentId?: string
): string {
  return `
    <select data-dep-task aria-label="依赖任务">
      <option value="">选择任务</option>
      ${options.filter(({ task }) => task.id !== currentId).map(({ task, depth }) => `<option value="${escapeHtml(task.id)}"${dependency.taskId === task.id ? " selected" : ""}>${"　".repeat(depth)}${escapeHtml(task.title)}</option>`).join("")}
    </select>
    <select data-dep-type aria-label="依赖类型">
      ${DEPENDENCY_TYPES.map((type) => `<option value="${type}"${dependency.type === type ? " selected" : ""}>${type} · ${DEPENDENCY_LABELS[type]}</option>`).join("")}
    </select>
    <input data-dep-lag type="number" step="1" value="${dependency.lagDays ?? 0}" aria-label="Lag 天数" placeholder="Lag">
    <select data-dep-unit aria-label="Lag 单位">
      ${LAG_UNITS.map((unit) => `<option value="${unit}"${(dependency.lagUnit ?? "calendar") === unit ? " selected" : ""}>${LAG_UNIT_LABELS[unit]}</option>`).join("")}
    </select>
    <button type="button" class="icon-button is-danger" data-remove-dependency aria-label="移除依赖">${icon("trash", "icon-sm")}</button>
  `;
}

function readDependencies(editor: HTMLElement): Dependency[] {
  const rows = editor.querySelectorAll<HTMLElement>("[data-dependency-row]");
  return [...rows].map((row) => {
    const taskId = row.querySelector<HTMLSelectElement>("[data-dep-task]")?.value ?? "";
    const type = (row.querySelector<HTMLSelectElement>("[data-dep-type]")?.value ?? "FS") as DependencyType;
    const lagValue = row.querySelector<HTMLInputElement>("[data-dep-lag]")?.value;
    const lagUnit = (row.querySelector<HTMLSelectElement>("[data-dep-unit]")?.value ?? "calendar") as LagUnit;
    const lagDays = lagValue === "" ? undefined : Number(lagValue);
    return { taskId, type, lagDays: lagDays !== undefined && Number.isFinite(lagDays) ? lagDays : undefined, lagUnit };
  }).filter((dependency) => dependency.taskId);
}
