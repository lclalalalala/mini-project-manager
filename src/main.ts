import type { DependencyType, FileState, Filters, ProjectDocument, TaskStatus, ViewId } from "./types";
import { DEPENDENCY_LABELS } from "./types";
import { collectTags, createFilters } from "./filters";
import { createEmptyDocument, toStoredDocument } from "./model/schema";
import { ProjectValidationError } from "./model/validation";
import { getDescendantIds } from "./model/graph";
import { ProjectStore } from "./store";
import {
  canUseFilePicker,
  canUseSavePicker,
  clearHandle,
  downloadBlob,
  downloadJson,
  loadHandle,
  parseProjectText,
  pickProjectFile,
  pickSaveFile,
  ProjectConflictError,
  queryPermission,
  readHandle,
  requestPermission,
  saveHandle,
  suggestedJsonName,
  writeHandle
} from "./persistence";
import { buildCsv, buildXlsx, exportFilename } from "./export";
import { openTaskDialog as showTaskDialog } from "./task-form";
import { createDemoDocument } from "./demo";
import { bindProjectFileDrop, type DroppedProjectFile } from "./file-drop";
import { resetListView, renderListView } from "./views/list";
import { destroyBoardView, isBoardDragging, renderBoardView } from "./views/board";
import { destroyGantt, renderGanttView } from "./views/gantt";
import { escapeHtml, formValue, showToast } from "./ui";
import "./theme.css";
import "./styles.css";

const PREF_VIEW = "mpm-view";
const PREF_THEME = "mpm-theme";
const PREF_PALETTE = "mpm-palette";

type PaletteId = "ocean" | "forest" | "sunset";
type AppMode = "local" | "server";

interface ServerProjectSummary {
  file: string;
  title: string;
  revision: number;
  updatedAt: string | null;
}

interface ServerProjectResponse {
  file?: string;
  document?: ProjectDocument;
  revision?: number;
  hash?: string;
  error?: string;
  currentRevision?: number;
}

let store: ProjectStore | null = null;
let fileHandle: FileSystemFileHandle | null = null;
let appMode: AppMode = "local";
let serverFile: string | null = null;
let serverProjects: ServerProjectSummary[] = [];
let fileName = "";
let permission: FileState["permission"] = "none";
let dirty = false;
let saving = false;
let savedAt: string | null = null;
let saveTimer = 0;
let autoSaveBlocked = false;
let applyingSave = false;
let unsubscribeStore: (() => void) | null = null;
let filters: Filters = createFilters();
let currentView: ViewId = readViewPreference();
let renderedView: ViewId | null = null;
let saveChain: Promise<void> = Promise.resolve();
let conflictOpen = false;
let documentEpoch = 0;
let reloadInFlight = false;
let restoreToken = 0;
let switchInFlight = false;
let boardRenderPending = false;
let confirmQueue: Promise<void> = Promise.resolve();

void boot();

async function boot(): Promise<void> {
  bindEvents();
  bindProjectFileDrop({
    canOpen: () => appMode === "local",
    unavailableMessage: "服务模式由服务器管理项目文件；拖入打开仅支持本地文件模式",
    onOpen: openDroppedProject,
    onReject: (message) => showToast(message, "error"),
    onFailure: (error) => void showError("无法打开拖入的项目", error)
  });
  initTheme();
  initPalette();
  setView(currentView, false);
  appMode = await detectMode();
  if (appMode === "server") {
    await bootServerMode();
    return;
  }
  await restoreLastFile();
}

function bindEvents(): void {
  byId("open-button").addEventListener("click", () => void openProject());
  byId("new-button").addEventListener("click", () => void createProject());
  byId("save-button").addEventListener("click", () => void saveProject(true));
  byId("welcome-open").addEventListener("click", () => void openProject());
  byId("welcome-new").addEventListener("click", () => void createProject());
  byId("welcome-demo").addEventListener("click", () => void loadDemo());
  byId("banner-open-button").addEventListener("click", () => void openProject());
  byId("reconnect-button").addEventListener("click", () => void reconnectHandle());
  byId("server-refresh-button").addEventListener("click", () => void refreshServerProjects());
  byId("server-project-list").addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-server-file]");
    if (button?.dataset.serverFile) void openServerProject(button.dataset.serverFile, true);
  });
  byId("add-task-button").addEventListener("click", () => openNewTask("todo"));
  byId("clear-filters").addEventListener("click", clearFilters);
  byId("theme-button").addEventListener("click", toggleTheme);
  byId("licenses-button").addEventListener("click", () => void showLicenses());

  const search = byId<HTMLInputElement>("search-input");
  search.addEventListener("input", () => {
    filters.query = search.value;
    renderView();
  });

  byId<HTMLSelectElement>("filter-status").addEventListener("change", (event) => {
    filters.status = (event.target as HTMLSelectElement).value as Filters["status"];
    renderView();
  });
  byId<HTMLSelectElement>("filter-priority").addEventListener("change", (event) => {
    filters.priority = (event.target as HTMLSelectElement).value as Filters["priority"];
    renderView();
  });
  byId<HTMLSelectElement>("filter-type").addEventListener("change", (event) => {
    filters.type = (event.target as HTMLSelectElement).value as Filters["type"];
    renderView();
  });
  byId<HTMLSelectElement>("filter-tag").addEventListener("change", (event) => {
    filters.tag = (event.target as HTMLSelectElement).value;
    renderView();
  });
  byId<HTMLInputElement>("filter-overdue").addEventListener("change", (event) => {
    filters.overdue = (event.target as HTMLInputElement).checked;
    renderView();
  });

  for (const tab of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    tab.addEventListener("click", () => {
      const view = tab.dataset.view as ViewId | undefined;
      if (view === "list" || view === "board" || view === "gantt") setView(view);
    });
  }

  const moreButton = byId("more-button");
  moreButton.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMenu();
  });
  byId("more-menu").addEventListener("click", (event) => {
    const palette = (event.target as Element).closest<HTMLElement>("[data-menu-palette]")?.dataset.menuPalette;
    if (palette === "ocean" || palette === "forest" || palette === "sunset") {
      setPalette(palette);
      closeMenu();
      return;
    }
    const action = (event.target as Element).closest<HTMLElement>("[data-menu-action]")?.dataset.menuAction;
    if (!action) return;
    closeMenu();
    void handleMenuAction(action);
  });
  document.addEventListener("click", (event) => {
    if (!(event.target as Element).closest(".menu-wrap")) closeMenu();
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void saveProject(true);
    }
    if (event.key === "Escape") closeMenu();
  });

  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

async function detectMode(): Promise<AppMode> {
  if (location.protocol === "file:") return "local";
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 800);
  try {
    const response = await fetch("./api/health", { cache: "no-store", signal: controller.signal });
    if (!response.ok) return "local";
    const data = await response.json() as { app?: string; mode?: string; apiVersion?: number };
    return data.app === "mini-pm" && data.mode === "server" && data.apiVersion === 1
      ? "server"
      : "local";
  } catch {
    return "local";
  } finally {
    window.clearTimeout(timer);
  }
}

async function bootServerMode(): Promise<void> {
  const projects = await loadServerProjects();
  if (projects === null) {
    showServerProjectPicker("无法读取服务端项目列表。");
    return;
  }
  serverProjects = projects;
  if (projects.length === 1) {
    await openServerProject(projects[0].file, true);
    return;
  }
  showServerProjectPicker();
}

async function refreshServerProjects(): Promise<void> {
  const projects = await loadServerProjects();
  if (projects === null) {
    showServerProjectPicker("无法读取服务端项目列表。");
    return;
  }
  serverProjects = projects;
  showServerProjectPicker();
}

async function loadServerProjects(): Promise<ServerProjectSummary[] | null> {
  try {
    const response = await fetch("./api/projects", { cache: "no-store" });
    if (!response.ok) return null;
    const data = await response.json() as { projects?: ServerProjectSummary[] };
    return Array.isArray(data.projects) ? data.projects : [];
  } catch {
    return null;
  }
}

function showServerProjectPicker(message = ""): void {
  byId("welcome").hidden = true;
  byId("workspace").hidden = true;
  byId("stats").hidden = true;
  byId("server-picker").hidden = false;
  byId("project-title").textContent = "服务模式";
  documentTitle("选择项目");
  const list = byId("server-project-list");
  if (!serverProjects.length) {
    list.innerHTML = `<div class="welcome-note"><p>${escapeHtml(message || "当前文件夹中没有发现项目 JSON。")}</p></div>`;
    return;
  }
  list.innerHTML = serverProjects.map((project) => `
    <button class="server-project-item" type="button" data-server-file="${escapeHtml(project.file)}">
      <span>
        <strong>${escapeHtml(project.title)}</strong>
        <span class="server-project-meta">${escapeHtml(project.file)} · revision ${project.revision}</span>
      </span>
      <span>进入甘特图 →</span>
    </button>
  `).join("");
}

async function openServerProject(file: string, openGantt: boolean): Promise<void> {
  if (dirty && !(await confirmDiscard("切换项目"))) return;
  const openEpoch = documentEpoch;
  const openStore = store;
  const openEditRevision = openStore?.editRevision ?? 0;
  const unchanged = (): boolean =>
    documentEpoch === openEpoch
    && store === openStore
    && (!openStore || openStore.editRevision === openEditRevision);
  switchInFlight = true;
  window.clearTimeout(saveTimer);
  try {
    const data = await fetchServerProject(file);
    if (!unchanged()) return;
    const document = parseProjectText(JSON.stringify(data.document));
    activateDocument(document, {
      handle: null,
      serverFile: file,
      name: file,
      dirty: false,
      permission: "granted",
      savedAt: new Date().toISOString()
    });
    if (openGantt) setView("gantt");
    showToast(`已打开 ${file}`);
  } catch (error) {
    await showError("无法打开服务端项目", error);
  } finally {
    switchInFlight = false;
  }
}

async function fetchServerProject(
  file: string
): Promise<ServerProjectResponse & { document: ProjectDocument }> {
  const response = await fetch(`./api/project?file=${encodeURIComponent(file)}`, { cache: "no-store" });
  const data = await response.json().catch(() => null) as ServerProjectResponse | null;
  if (!response.ok || !data?.document) {
    throw new Error(data?.error || `无法读取项目（HTTP ${response.status}）`);
  }
  return data as ServerProjectResponse & { document: ProjectDocument };
}

async function restoreLastFile(): Promise<void> {
  const restoreEpoch = documentEpoch;
  const restoreAttempt = restoreToken;
  const restoreIsCurrent = (): boolean =>
    documentEpoch === restoreEpoch && restoreToken === restoreAttempt;
  const handle = await loadHandle();
  if (!restoreIsCurrent()) return;
  if (!handle) {
    showWelcome();
    updateStatusBar();
    return;
  }

  let state: FileState["permission"];
  try {
    state = await queryPermission(handle);
  } catch {
    state = "unavailable";
  }
  if (!restoreIsCurrent()) return;

  if (state === "granted") {
    try {
      const text = await readHandle(handle);
      if (!restoreIsCurrent()) return;
      const document = parseProjectText(text);
      if (!restoreIsCurrent()) return;
      activateDocument(document, {
        handle,
        name: handle.name,
        dirty: false,
        permission: state,
        savedAt: new Date().toISOString()
      });
      showToast(`已恢复 ${handle.name}`);
      return;
    } catch (error) {
      if (!restoreIsCurrent()) return;
      fileHandle = handle;
      fileName = handle.name;
      permission = state;
      showWelcome();
      showBanner("无法读取上次文件", `${handle.name} 可能已被移动、删除或内容无效。请重新选择。`, true);
      showToast(errorMessage(error), "error");
      updateStatusBar();
      return;
    }
  }

  fileHandle = handle;
  fileName = handle.name;
  permission = state;
  updateStatusBar();
  showWelcome();
  if (state === "prompt") {
    showBanner("继续上次项目", `浏览器需要你再次授权访问 “${handle.name}”。`, true);
  } else if (state === "denied") {
    showBanner("上次文件的权限已被拒绝", `请重新选择 “${handle.name}” 或打开其他 JSON。`, false);
  } else {
    showBanner("需要重新连接文件", "当前浏览器或文件系统不允许继续访问上次的 JSON。", false);
  }
  updateStatusBar();
}

function cancelPendingRestore(): void {
  restoreToken += 1;
}

async function reconnectHandle(): Promise<void> {
  if (!fileHandle) {
    await openProject();
    return;
  }
  try {
    const state = await requestPermission(fileHandle);
    permission = state;
    if (state !== "granted") {
      updateStatusBar();
      showToast("未获得文件访问权限", "error");
      return;
    }

    if (store) {
      autoSaveBlocked = false;
      hideBanner();
      updateStatusBar();
      showToast("已重新获得文件访问权限");
      if (dirty) scheduleAutoSave();
      return;
    }

    const text = await readHandle(fileHandle);
    const document = parseProjectText(text);
    activateDocument(document, {
      handle: fileHandle,
      name: fileHandle.name,
      dirty: false,
      permission: state,
      savedAt: new Date().toISOString()
    });
    showToast(`已打开 ${fileHandle.name}`);
  } catch (error) {
    if (isAbortError(error)) return;
    await showError("无法连接文件", error);
  }
}

async function openProject(): Promise<void> {
  cancelPendingRestore();
  if (appMode === "server") {
    showServerProjectPicker();
    return;
  }
  if (dirty && !(await confirmDiscard("打开其他文件"))) return;
  const openEpoch = documentEpoch;
  const openStore = store;
  const openEditRevision = openStore?.editRevision ?? 0;
  const unchanged = (): boolean =>
    documentEpoch === openEpoch
    && store === openStore
    && (!openStore || openStore.editRevision === openEditRevision);
  switchInFlight = true;
  window.clearTimeout(saveTimer);
  try {
    if (canUseFilePicker()) {
      const picked = await pickProjectFile();
      if (!unchanged()) {
        showToast("打开期间当前项目已修改，已取消打开");
        return;
      }
      const document = parseProjectText(picked.text);
      let state = await queryPermission(picked.handle);
      if (state === "prompt") {
        try {
          state = await requestPermission(picked.handle);
        } catch {
          state = "prompt";
        }
      }
      if (!unchanged()) {
        showToast("打开期间当前项目已修改，已取消打开");
        return;
      }
      activateDocument(document, {
        handle: picked.handle,
        name: picked.handle.name,
        dirty: false,
        permission: state,
        savedAt: new Date().toISOString()
      });
      await rememberHandle(picked.handle);
      if (state !== "granted") {
        showBanner("需要写入权限", `已读取 ${picked.handle.name}；保存前需要授权写入。`, true);
      }
      showToast(`已打开 ${picked.handle.name}`);
      return;
    }

    const file = await chooseFileViaInput();
    if (!file) return;
    const document = parseProjectText(await file.text());
    if (!unchanged()) {
      showToast("打开期间当前项目已修改，已取消打开");
      return;
    }
    activateDocument(document, {
      handle: null,
      name: file.name,
      dirty: true,
      permission: "unavailable",
      savedAt: null
    });
    showToast("已读取 JSON；当前浏览器不支持就地写回，保存会下载新副本");
  } catch (error) {
    if (isAbortError(error)) return;
    await showError("无法打开项目", error);
  } finally {
    switchInFlight = false;
    if (dirty && store === openStore) scheduleAutoSave();
  }
}

async function openDroppedProject(dropped: DroppedProjectFile): Promise<void> {
  cancelPendingRestore();
  if (appMode === "server") {
    showToast("服务模式不支持拖入打开；请切换到本地文件模式", "error");
    return;
  }
  if (switchInFlight) {
    showToast("正在打开其他项目，请稍候", "error");
    return;
  }
  if (dirty && !(await confirmDiscard("打开拖入的文件"))) return;

  const openEpoch = documentEpoch;
  const openStore = store;
  const openEditRevision = openStore?.editRevision ?? 0;
  const unchanged = (): boolean =>
    documentEpoch === openEpoch
    && store === openStore
    && (!openStore || openStore.editRevision === openEditRevision);
  switchInFlight = true;
  window.clearTimeout(saveTimer);
  try {
    const document = parseProjectText(dropped.text);
    if (!unchanged()) {
      showToast("打开期间当前项目已修改，已取消打开");
      return;
    }

    let state: FileState["permission"] = "unavailable";
    if (dropped.handle) {
      state = await queryPermission(dropped.handle);
      if (state === "prompt") {
        try {
          state = await requestPermission(dropped.handle);
        } catch {
          state = "prompt";
        }
      }
      if (!unchanged()) {
        showToast("打开期间当前项目已修改，已取消打开");
        return;
      }
    }

    activateDocument(document, {
      handle: dropped.handle,
      name: dropped.name,
      dirty: dropped.handle === null,
      permission: dropped.handle ? state : "unavailable",
      savedAt: dropped.handle ? new Date().toISOString() : null
    });
    if (dropped.handle) {
      await rememberHandle(dropped.handle);
      if (state !== "granted") {
        showBanner("需要写入权限", `已读取 ${dropped.name}；保存前需要授权写入。`, true);
      }
      showToast(`已打开 ${dropped.name}`);
    } else {
      showToast("已读取 JSON；当前浏览器不支持就地写回，保存会下载新副本");
    }
  } catch (error) {
    await showError("无法打开拖入的项目", error);
  } finally {
    switchInFlight = false;
    if (dirty && store === openStore) scheduleAutoSave();
  }
}

async function createProject(): Promise<void> {
  cancelPendingRestore();
  if (appMode === "server") {
    showToast("服务模式只打开已有项目；新建请使用文件模式", "error");
    return;
  }
  if (dirty && !(await confirmDiscard("新建项目"))) return;
  const createEpoch = documentEpoch;
  const createStore = store;
  const createEditRevision = createStore?.editRevision ?? 0;
  const unchanged = (): boolean =>
    documentEpoch === createEpoch
    && store === createStore
    && (!createStore || createStore.editRevision === createEditRevision);
  const document = createEmptyDocument();
  switchInFlight = true;
  window.clearTimeout(saveTimer);
  try {
    if (canUseSavePicker()) {
      const handle = await pickSaveFile(suggestedJsonName(document));
      if (!unchanged()) {
        showToast("新建期间当前项目已修改，已取消新建");
        return;
      }
      await writeHandle(handle, toStoredDocument(document));
      if (!unchanged()) {
        showToast("新建期间当前项目已修改，已保留当前项目；目标文件已写入空项目");
        return;
      }
      let state = await queryPermission(handle);
      if (state === "prompt") {
        try {
          state = await requestPermission(handle);
        } catch {
          state = "prompt";
        }
      }
      if (!unchanged()) {
        showToast("新建期间当前项目已修改，已保留当前项目；目标文件已写入空项目");
        return;
      }
      activateDocument(document, {
        handle,
        name: handle.name,
        dirty: false,
        permission: state,
        savedAt: new Date().toISOString()
      });
      await rememberHandle(handle);
      if (state !== "granted") {
        showBanner("需要写入权限", `已创建 ${handle.name}；保存前需要授权写入。`, true);
      }
      showToast(`已创建 ${handle.name}`);
      return;
    }

    const name = suggestedJsonName(document);
    downloadJson(toStoredDocument(document), name);
    activateDocument(document, {
      handle: null,
      name,
      dirty: true,
      permission: "unavailable",
      savedAt: null
    });
    showToast("已下载新项目 JSON；后续保存会继续下载副本");
  } catch (error) {
    if (isAbortError(error)) return;
    await showError("无法新建项目", error);
  } finally {
    switchInFlight = false;
    if (dirty && store === createStore) scheduleAutoSave();
  }
}

async function loadDemo(): Promise<void> {
  cancelPendingRestore();
  if (appMode === "server") {
    showToast("服务模式只打开已有项目，不支持载入示例", "error");
    return;
  }
  const demoEpoch = documentEpoch;
  if (dirty && !(await confirmDiscard("载入示例"))) return;
  if (documentEpoch !== demoEpoch) return;
  const document = createDemoDocument();
  activateDocument(document, {
    handle: null,
    name: "示例项目（未保存）",
    dirty: true,
    permission: "none",
    savedAt: null
  });
  showToast("示例已载入；点击保存选择 JSON 位置");
}

function activateDocument(
  projectDocument: Parameters<ProjectStore["replaceDocument"]>[0],
  options: {
    handle: FileSystemFileHandle | null;
    serverFile?: string | null;
    name: string;
    dirty: boolean;
    permission: FileState["permission"];
    savedAt: string | null;
  }
): void {
  documentEpoch += 1;
  closeApplicationDialogs();
  unsubscribeStore?.();
  unsubscribeStore = null;
  store = new ProjectStore(projectDocument);
  unsubscribeStore = store.subscribe(onDocumentChanged);
  fileHandle = options.handle;
  serverFile = options.serverFile ?? null;
  fileName = options.name;
  permission = options.permission;
  dirty = options.dirty;
  savedAt = options.savedAt;
  autoSaveBlocked = false;
  applyingSave = false;
  filters = createFilters();
  destroyAllViews();
  hideBanner();
  populateTagFilter();
  syncFilterControls();
  renderAll();
}

function closeApplicationDialogs(): void {
  for (const id of ["task-dialog", "confirm-dialog", "project-dialog", "conflict-dialog"]) {
    document.querySelector<HTMLDialogElement>(`#${id}`)?.close();
  }
}

function onDocumentChanged(): void {
  if (applyingSave) {
    renderAll();
    return;
  }
  dirty = true;
  renderAll();
  scheduleAutoSave();
}

function renderAll(): void {
  if (!store) {
    showWelcome();
    updateStatusBar();
    return;
  }
  byId("welcome").hidden = true;
  byId("server-picker").hidden = true;
  byId("workspace").hidden = false;
  byId("stats").hidden = false;
  const document = store.snapshot;
  byId("project-title").textContent = document.project.title;
  documentTitle(document.project.title);
  populateTagFilter();
  renderStats();
  renderView();
  updateStatusBar();
}

function renderStats(): void {
  if (!store) return;
  const tasks = store.snapshot.tasks.filter((task) => task.type !== "summary");
  const done = tasks.filter((task) => task.status === "done").length;
  const doing = tasks.filter((task) => task.status === "doing").length;
  const blocked = tasks.filter((task) => task.status === "blocked").length;
  const overdue = tasks.filter((task) => task.status !== "done" && task.end && task.end < todayISO()).length;
  const average = tasks.length
    ? Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / tasks.length)
    : 0;

  byId("stats").innerHTML = [
    statCard("任务总数", String(tasks.length)),
    statCard("进行中", String(doing)),
    statCard("已完成", String(done), "is-success"),
    statCard("受阻", String(blocked), blocked ? "is-danger" : ""),
    statCard("逾期", String(overdue), overdue ? "is-danger" : ""),
    statCard("平均进度", `${average}%`)
  ].join("");
}

function statCard(label: string, value: string, className = ""): string {
  return `<div class="stat-card ${className}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div></div>`;
}

function renderView(): void {
  if (!store) return;
  if (currentView === "board" && isBoardDragging()) {
    boardRenderPending = true;
    return;
  }
  const root = byId("view-root");
  if (renderedView !== null && renderedView !== currentView) {
    if (renderedView === "board") destroyBoardView();
    if (renderedView === "gantt") destroyGantt();
  }
  renderedView = currentView;

  if (currentView === "list") {
    renderListView(root, {
      store,
      document: store.snapshot,
      filters,
      onEdit: openTask,
      onAddChild: (parentId) => openNewTask("todo", parentId || null),
      onDelete: (taskId) => void deleteTask(taskId),
      onClearFilters: clearFilters
    });
  } else if (currentView === "board") {
    renderBoardView(root, {
      store,
      document: store.snapshot,
      filters,
      onEdit: openTask,
      onAdd: (status) => openNewTask(status),
      onDelete: (taskId) => void deleteTask(taskId),
      onClearFilters: clearFilters,
      onDragStateChange: (dragging) => {
        if (dragging || !boardRenderPending) return;
        window.setTimeout(() => {
          if (!boardRenderPending || !store) return;
          boardRenderPending = false;
          renderAll();
        }, 0);
      }
    });
  } else {
    renderGanttView(root, {
      store,
      document: store.snapshot,
      filters,
      onEdit: openTask,
      onClearFilters: clearFilters,
      onRemoveDependency: removeGanttDependency
    });
  }
}

function openTask(taskId: string): void {
  if (!store) return;
  showTaskDialog({
    store,
    taskId,
    defaultStatus: "todo",
    onSaved: () => undefined,
    confirmDelete: deleteConfirmation
  });
}

function openNewTask(status: TaskStatus, parentId: string | null = null): void {
  if (!store) return;
  showTaskDialog({
    store,
    defaultStatus: status,
    defaultParentId: parentId,
    onSaved: () => undefined,
    confirmDelete: deleteConfirmation
  });
}

async function deleteTask(taskId: string): Promise<void> {
  if (!store) return;
  const deleteStore = store;
  const task = deleteStore.getTask(taskId);
  if (!task) return;
  const descendants = getDescendantIds(deleteStore.snapshot, taskId);
  const total = descendants.length + 1;
  const confirmed = await confirmAction({
    title: "删除任务",
    message: total > 1
      ? `确定删除“${task.title}”及其 ${descendants.length} 个子任务吗？相关依赖会被清理。`
      : `确定删除“${task.title}”吗？相关依赖会被清理。`,
    confirmLabel: total > 1 ? `删除 ${total} 个任务` : "删除任务",
    danger: true
  });
  if (!confirmed) return;
  if (store !== deleteStore) return;
  deleteStore.deleteTaskCascade(taskId);
  showToast(total > 1 ? `已删除 ${total} 个任务` : "任务已删除");
}

async function removeGanttDependency(
  sourceId: string,
  targetId: string,
  type: DependencyType
): Promise<void> {
  const activeStore = store;
  if (!activeStore) return;
  const source = activeStore.getTask(sourceId);
  const target = activeStore.getTask(targetId);
  if (!source || !target) return;
  const dependency = target.dependsOn.find((item) => item.taskId === sourceId && item.type === type);
  if (!dependency) return;
  const confirmed = await confirmAction({
    title: "删除依赖关系",
    message: `确定删除“${source.title}” → “${target.title}”的依赖关系（${type} · ${DEPENDENCY_LABELS[type]}）吗？任务本身不会被删除。`,
    confirmLabel: "删除依赖关系",
    danger: true
  });
  if (!confirmed || store !== activeStore) return;
  try {
    activeStore.removeDependency(targetId, { taskId: sourceId, type });
    showToast("依赖关系已删除");
  } catch (error) {
    showToast(error instanceof Error ? error.message.split("\n")[0] : "删除依赖关系失败", "error");
  }
}

function deleteConfirmation(title: string, count: number): Promise<boolean> {
  return confirmAction({
    title: "删除任务",
    message: count > 1
      ? `确定删除“${title}”及其 ${count - 1} 个子任务吗？相关依赖会被清理。`
      : `确定删除“${title}”吗？`,
    confirmLabel: count > 1 ? `删除 ${count} 个任务` : "删除任务",
    danger: true
  });
}

function saveProject(allowPrompt: boolean): Promise<void> {
  const run = () => doSave(allowPrompt);
  saveChain = saveChain.then(run, run);
  return saveChain;
}

async function doSave(allowPrompt: boolean): Promise<void> {
  if (!store) return;
  if (reloadInFlight || switchInFlight) return;
  if (appMode === "server" && serverFile) {
    await saveServerProject(allowPrompt);
    return;
  }
  if (!fileHandle) {
    if (allowPrompt) await saveAs();
    return;
  }
  if (saving) return;
  saving = true;
  updateStatusBar();
  const saveStore = store;
  const handle = fileHandle;
  const saveEpoch = documentEpoch;

  try {
    const state = await ensurePermission(handle, allowPrompt);
    if (!isCurrentSave(saveStore, handle, saveEpoch)) return;
    permission = state;
    updateStatusBar();
    if (state !== "granted") {
      if (allowPrompt) {
        showToast("没有文件写入权限；请点击“授权访问”后重试", "error");
      } else {
        showBanner("自动保存需要授权", `浏览器没有 “${fileName}” 的写入权限。点击授权后继续。`, true);
      }
      return;
    }

    const expectedRevision = saveStore.snapshot.revision;
    const generation = saveStore.generation;
    const snapshot = saveStore.createSaveSnapshot();
    await writeHandle(handle, toStoredDocument(snapshot), expectedRevision);
    if (!isCurrentSave(saveStore, handle, saveEpoch)) return;
    if (saveStore.generation !== generation) {
      saveStore.markSavedRevision(snapshot);
      dirty = true;
      savedAt = new Date().toISOString();
      autoSaveBlocked = false;
      hideBanner();
      updateStatusBar();
      scheduleAutoSave();
      showToast("保存期间有新的修改，已保留本地修改并排队再次保存");
      return;
    }
    applyingSave = true;
    try {
      saveStore.commitSaved(snapshot, generation);
    } finally {
      applyingSave = false;
    }
    dirty = false;
    savedAt = new Date().toISOString();
    autoSaveBlocked = false;
    hideBanner();
    if (allowPrompt) showToast(`已保存到 ${handle.name}`);
  } catch (error) {
    if (!isCurrentSave(saveStore, handle, saveEpoch)) return;
    dirty = true;
    if (error instanceof ProjectConflictError) {
      autoSaveBlocked = true;
      await showConflict(error);
    } else if (!isAbortError(error)) {
      autoSaveBlocked = true;
      showToast(`保存失败：${errorMessage(error)}`, "error");
      if ((error as Error)?.name === "NotAllowedError") {
        showBanner("需要文件写入权限", `请授权访问 “${fileName}” 后重试。`, true);
      }
    }
  } finally {
    saving = false;
    if (dirty && store && fileHandle && permission === "granted" && !autoSaveBlocked) {
      scheduleAutoSave();
    }
    updateStatusBar();
  }
}

async function saveServerProject(allowPrompt: boolean): Promise<void> {
  if (!store || !serverFile) return;
  if (saving) return;
  saving = true;
  updateStatusBar();
  const saveStore = store;
  const file = serverFile;
  const saveEpoch = documentEpoch;
  const generation = saveStore.generation;

  try {
    const expectedRevision = saveStore.snapshot.revision;
    const snapshot = saveStore.createSaveSnapshot();
    const response = await fetch(`./api/project?file=${encodeURIComponent(file)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseRevision: expectedRevision,
        document: snapshot
      })
    });
    const data = await response.json().catch(() => null) as ServerProjectResponse | null;
    if (response.status === 409) {
      const currentText = data?.document ? JSON.stringify(data.document) : "";
      const currentRevision = typeof data?.currentRevision === "number"
        ? data.currentRevision
        : null;
      throw new ProjectConflictError(currentText, currentRevision);
    }
    if (!response.ok) {
      throw new Error(data?.error || `服务端保存失败（HTTP ${response.status}）`);
    }
    if (store !== saveStore || serverFile !== file || documentEpoch !== saveEpoch) return;
    if (saveStore.generation !== generation) {
      saveStore.markSavedRevision(snapshot);
      dirty = true;
      savedAt = new Date().toISOString();
      autoSaveBlocked = false;
      hideBanner();
      updateStatusBar();
      scheduleAutoSave();
      showToast("保存期间有新的修改，已保留本地修改并排队再次保存");
      return;
    }
    applyingSave = true;
    try {
      saveStore.commitSaved(snapshot, generation);
    } finally {
      applyingSave = false;
    }
    dirty = false;
    savedAt = new Date().toISOString();
    autoSaveBlocked = false;
    hideBanner();
    if (allowPrompt) showToast(`已保存到 ${file}`);
  } catch (error) {
    if (store !== saveStore || serverFile !== file || documentEpoch !== saveEpoch) return;
    dirty = true;
    if (error instanceof ProjectConflictError) {
      autoSaveBlocked = true;
      await showConflict(error);
    } else if (!isAbortError(error)) {
      autoSaveBlocked = true;
      showToast(`保存失败：${errorMessage(error)}`, "error");
    }
  } finally {
    saving = false;
    if (dirty && store && serverFile && !autoSaveBlocked) scheduleAutoSave();
    updateStatusBar();
  }
}

function scheduleAutoSave(): void {
  window.clearTimeout(saveTimer);
  const canSave = appMode === "server" ? serverFile !== null : fileHandle !== null;
  if (!store || !canSave || autoSaveBlocked || reloadInFlight || switchInFlight) return;
  saveTimer = window.setTimeout(() => {
    if (!store || !dirty || autoSaveBlocked) return;
    if (saving) {
      scheduleAutoSave();
      return;
    }
    if (appMode === "server") {
      if (!serverFile) return;
      void saveProject(false);
      return;
    }
    if (!fileHandle) return;
    const state = permission === "granted";
    if (!state) {
      showBanner("自动保存需要授权", `浏览器没有 “${fileName}” 的写入权限。点击授权后继续。`, true);
      return;
    }
    void saveProject(false);
  }, 900);
}

async function ensurePermission(
  handle: FileSystemFileHandle,
  allowPrompt: boolean
): Promise<PermissionState> {
  let state = await queryPermission(handle);
  if (state === "granted" || !allowPrompt) return state;
  try {
    state = await requestPermission(handle);
  } catch {
    state = await queryPermission(handle);
  }
  return state;
}

async function saveAs(): Promise<void> {
  if (appMode === "server") {
    showToast("服务模式按当前文件名保存，不支持另存为", "error");
    return;
  }
  if (!store || saving || reloadInFlight || switchInFlight) return;
  const saveStore = store;
  const saveEpoch = documentEpoch;
  const document = saveStore.snapshot;
  const suggested = suggestedJsonName(document);

  if (canUseSavePicker()) {
    let handle: FileSystemFileHandle;
    try {
      handle = await pickSaveFile(suggested);
    } catch (error) {
      if (isAbortError(error)) return;
      await showError("无法选择保存位置", error);
      return;
    }

    const generation = saveStore.generation;
    const snapshot = saveStore.createSaveSnapshot();
    try {
      await writeHandle(handle, toStoredDocument(snapshot));
    } catch (error) {
      if (!isAbortError(error)) await showError("无法保存项目", error);
      return;
    }
    if (documentEpoch !== saveEpoch || store !== saveStore) return;
    const nextPermission = await queryPermission(handle);
    if (documentEpoch !== saveEpoch || store !== saveStore) return;
    if (saveStore.generation !== generation) {
      saveStore.markSavedRevision(snapshot);
      fileHandle = handle;
      fileName = handle.name;
      permission = nextPermission;
      dirty = true;
      savedAt = new Date().toISOString();
      autoSaveBlocked = false;
      await rememberHandle(handle);
      hideBanner();
      updateStatusBar();
      scheduleAutoSave();
      showToast("保存期间有新的修改，已保留本地修改并排队再次保存");
      return;
    }
    applyingSave = true;
    try {
      saveStore.commitSaved(snapshot, generation);
    } finally {
      applyingSave = false;
    }
    fileHandle = handle;
    fileName = handle.name;
    permission = nextPermission;
    dirty = false;
    savedAt = new Date().toISOString();
    autoSaveBlocked = false;
    await rememberHandle(handle);
    hideBanner();
    updateStatusBar();
    showToast(`已另存为 ${handle.name}`);
    return;
  }

  const snapshot = store.createSaveSnapshot();
  downloadJson(toStoredDocument(snapshot), suggested);
  applyingSave = true;
  try {
    store.commitSaved(snapshot);
  } finally {
    applyingSave = false;
  }
  fileHandle = null;
  fileName = suggested;
  permission = "unavailable";
  dirty = false;
  savedAt = new Date().toISOString();
  hideBanner();
  updateStatusBar();
  showToast("当前浏览器不支持就地写回，已下载 JSON 副本");
}

async function reloadFromFile(): Promise<void> {
  if (appMode === "server" && serverFile) {
    await openServerProject(serverFile, false);
    return;
  }
  if (!store || !fileHandle) {
    await openProject();
    return;
  }
  if (saving) {
    showToast("正在保存，请稍后再重新加载");
    return;
  }
  reloadInFlight = true;
  window.clearTimeout(saveTimer);
  try {
    if (dirty) {
      const confirmed = await confirmAction({
        title: "重新加载文件",
        message: "磁盘上的版本会覆盖当前内容；未保存修改将丢失。",
        confirmLabel: "重新加载",
        danger: true
      });
      if (!confirmed) return;
    }
    if (saving) {
      showToast("正在保存，请稍后再重新加载");
      return;
    }
    const reloadStore = store;
    const reloadHandle = fileHandle;
    if (!reloadStore || !reloadHandle) return;
    const reloadEpoch = documentEpoch;
    const reloadGeneration = reloadStore.generation;
    closeApplicationDialogs();
    const state = await ensurePermission(reloadHandle, true);
    if (store !== reloadStore || fileHandle !== reloadHandle || documentEpoch !== reloadEpoch) return;
    const text = await readHandle(reloadHandle);
    if (store !== reloadStore || fileHandle !== reloadHandle || documentEpoch !== reloadEpoch) return;
    if (reloadStore.generation !== reloadGeneration) {
      showToast("重新加载期间项目已修改，已取消");
      return;
    }
    const document = parseProjectText(text);
    const handle = reloadHandle;
    const name = fileName || handle.name;
    activateDocument(document, {
      handle,
      name,
      dirty: false,
      permission: state,
      savedAt: new Date().toISOString()
    });
    showToast(`已重新加载 ${name}`);
  } catch (error) {
    if (!isAbortError(error)) await showError("重新加载失败", error);
  } finally {
    reloadInFlight = false;
    if (dirty) scheduleAutoSave();
  }
}

function isCurrentSave(
  saveStore: ProjectStore,
  handle: FileSystemFileHandle,
  epoch: number
): boolean {
  return store === saveStore && fileHandle === handle && documentEpoch === epoch;
}

async function showConflict(error: ProjectConflictError): Promise<void> {
  if (conflictOpen) return;
  conflictOpen = true;
  let reloading = false;
  try {
    const choice = await conflictChoice(error.currentRevision);
    if (choice === "reload") {
      if (appMode === "server" && serverFile) {
        const file = serverFile;
        if (!store) return;
        reloading = true;
        reloadInFlight = true;
        window.clearTimeout(saveTimer);
        closeApplicationDialogs();
        const reloadStore = store;
        const reloadEpoch = documentEpoch;
        const reloadGeneration = reloadStore.generation;
        const data = await fetchServerProject(file);
        if (store !== reloadStore || serverFile !== file || documentEpoch !== reloadEpoch) return;
        if (reloadStore.generation !== reloadGeneration) {
          showToast("重新加载期间项目已修改，已取消；当前修改仍保留在内存中");
          return;
        }
        const document = parseProjectText(JSON.stringify(data.document));
        activateDocument(document, {
          handle: null,
          serverFile: file,
          name: file,
          dirty: false,
          permission: "granted",
          savedAt: new Date().toISOString()
        });
        showToast("已重新加载服务端版本");
        return;
      }
      if (!store || !fileHandle) return;
      reloading = true;
      reloadInFlight = true;
      window.clearTimeout(saveTimer);
      closeApplicationDialogs();
      const reloadStore = store;
      const handle = fileHandle;
      const reloadEpoch = documentEpoch;
      const reloadGeneration = reloadStore.generation;
      const state = await ensurePermission(handle, true);
      if (store !== reloadStore || fileHandle !== handle || documentEpoch !== reloadEpoch) return;
      const text = await readHandle(handle);
      if (store !== reloadStore || fileHandle !== handle || documentEpoch !== reloadEpoch) return;
      if (reloadStore.generation !== reloadGeneration) {
        showToast("重新加载期间项目已修改，已取消；当前修改仍保留在内存中");
        return;
      }
      const document = parseProjectText(text);
      activateDocument(document, {
        handle,
        name: handle.name,
        dirty: false,
        permission: state,
        savedAt: new Date().toISOString()
      });
      showToast("已重新加载外部版本");
      return;
    }
    if (choice === "export" && store) {
      const localName = suggestedJsonName(store.snapshot).replace(/\.json$/i, "-local.json");
      downloadJson(toStoredDocument(store.snapshot), localName);
      autoSaveBlocked = true;
      updateStatusBar();
      showToast("已导出本地副本；自动保存保持暂停");
    }
  } catch (error) {
    if (!isAbortError(error)) await showError("处理保存冲突失败", error);
  } finally {
    conflictOpen = false;
    if (reloading) {
      reloadInFlight = false;
      if (dirty) scheduleAutoSave();
    }
  }
}

function conflictChoice(currentRevision: number | null): Promise<"reload" | "export" | "cancel"> {
  const dialog = byId<HTMLDialogElement>("conflict-dialog");
  dialog.innerHTML = `
    <header class="dialog-head">
      <p class="eyebrow">保存冲突</p>
      <h1>文件已被外部修改</h1>
    </header>
    <div class="confirm-body">
      <p>${appMode === "server" ? "服务端" : "磁盘上"}的 revision 是 ${currentRevision ?? "未知"}，本地是 ${store?.snapshot.revision ?? "未知"}。为避免覆盖外部修改，本次保存已暂停。</p>
      <ul class="conflict-list">
        <li>重新加载：丢弃本地未保存修改，读取磁盘版本。</li>
        <li>导出本地副本：保留当前修改，稍后手动合并。</li>
      </ul>
    </div>
    <footer class="dialog-actions">
      <span class="dialog-actions-spacer"></span>
      <button class="btn btn-ghost" type="button" data-conflict-choice="cancel">取消</button>
      <button class="btn btn-ghost" type="button" data-conflict-choice="export">导出本地副本</button>
      <button class="btn btn-danger" type="button" data-conflict-choice="reload">重新加载</button>
    </footer>
  `;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice: "reload" | "export" | "cancel") => {
      if (settled) return;
      settled = true;
      dialog.close();
      resolve(choice);
    };
    dialog.onclick = (event) => {
      const choice = (event.target as Element).closest<HTMLElement>("[data-conflict-choice]")?.dataset.conflictChoice;
      if (choice === "reload" || choice === "export" || choice === "cancel") finish(choice);
    };
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish("cancel");
    };
    dialog.onclose = () => finish("cancel");
    if (dialog.open) dialog.close();
    dialog.showModal();
  });
}

async function forgetFile(): Promise<void> {
  if (appMode === "server") {
    showToast("服务模式由服务器管理项目文件", "error");
    return;
  }
  if (!store) return;
  const confirmed = await confirmAction({
    title: "忘记当前文件",
    message: "应用会清除记住的文件句柄，但当前内容仍保留在内存中。之后保存需要重新选择位置。",
    confirmLabel: "忘记文件"
  });
  if (!confirmed) return;
  try {
    await clearHandle();
  } catch {
    // IndexedDB may be unavailable.
  }
  fileHandle = null;
  fileName = "";
  permission = "none";
  dirty = true;
  savedAt = null;
  hideBanner();
  updateStatusBar();
  showToast("已忘记文件；保存时会重新选择位置");
}

function openProjectSettings(): void {
  if (!store) {
    showToast("请先打开或新建项目", "error");
    return;
  }
  const dialog = byId<HTMLDialogElement>("project-dialog");
  const settingsStore = store;
  const document = settingsStore.snapshot;
  dialog.innerHTML = `
    <form class="dialog-form" id="project-settings-form" novalidate>
      <header class="dialog-head">
        <p class="eyebrow">项目设置</p>
        <h1>项目信息</h1>
      </header>
      <div class="dialog-body">
        <div class="settings-grid">
          <div class="field">
            <label for="project-name-input">项目名称 <span class="req" aria-hidden="true">*</span></label>
            <input id="project-name-input" name="title" type="text" required maxlength="120" value="${escapeHtml(document.project.title)}" autofocus>
          </div>
          <div class="field">
            <label for="project-timezone-input">时区 <span class="hint">IANA 名称</span></label>
            <input id="project-timezone-input" name="timezone" type="text" value="${escapeHtml(document.project.timezone)}" placeholder="Asia/Shanghai">
          </div>
        </div>
        <div class="form-error" id="project-form-error" role="alert" hidden></div>
      </div>
      <footer class="dialog-actions">
        <span class="dialog-actions-spacer"></span>
        <button class="btn btn-ghost" type="button" data-close-project>取消</button>
        <button class="btn btn-primary" type="submit">保存设置</button>
      </footer>
    </form>
  `;
  const form = dialog.querySelector<HTMLFormElement>("#project-settings-form");
  const errorBox = dialog.querySelector<HTMLElement>("#project-form-error");
  if (!form || !errorBox) return;

  dialog.onclick = (event) => {
    if ((event.target as Element).closest("[data-close-project]")) dialog.close();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const title = formValue(form, "title").trim();
    const timezone = formValue(form, "timezone").trim();
    if (!title) {
      errorBox.textContent = "项目名称不能为空。";
      errorBox.hidden = false;
      return;
    }
    try {
      if (store !== settingsStore) return;
      settingsStore.updateProject({ title, timezone: timezone || document.project.timezone });
      dialog.close();
      showToast("项目设置已保存");
    } catch (error) {
      errorBox.textContent = errorMessage(error);
      errorBox.hidden = false;
    }
  };
  if (dialog.open) dialog.close();
  dialog.showModal();
}

async function handleMenuAction(action: string): Promise<void> {
  switch (action) {
    case "save-as":
      await saveAs();
      break;
    case "reload":
      await reloadFromFile();
      break;
    case "export-json":
      await exportJsonCopy();
      break;
    case "export-csv":
      await exportCsv();
      break;
    case "export-xlsx":
      await exportExcel();
      break;
    case "project-settings":
      openProjectSettings();
      break;
    case "forget-file":
      await forgetFile();
      break;
    default:
      break;
  }
}

async function exportCsv(): Promise<void> {
  if (!store) return;
  const document = store.snapshot;
  const text = buildCsv(document);
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  await saveExport(blob, exportFilename(document, "csv"), "CSV 表格", {
    "text/csv": [".csv"]
  });
}

async function exportExcel(): Promise<void> {
  if (!store) return;
  const document = store.snapshot;
  const blob = buildXlsx(document);
  await saveExport(blob, exportFilename(document, "xlsx"), "Excel 工作簿", {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"]
  });
}

async function exportJsonCopy(): Promise<void> {
  if (!store) return;
  const text = toStoredDocument(store.snapshot);
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  await saveExport(blob, suggestedJsonName(store.snapshot), "项目 JSON", {
    "application/json": [".json"]
  });
}

async function saveExport(
  blob: Blob,
  filename: string,
  description: string,
  accept: Record<string, string[]>
): Promise<void> {
  const picker = (window as Window & {
    showSaveFilePicker?: (options: {
      suggestedName?: string;
      types?: Array<{ description?: string; accept: Record<string, string[]> }>;
    }) => Promise<FileSystemFileHandle>;
  }).showSaveFilePicker;

  if (typeof picker === "function") {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description, accept }]
      });
      const writable = await (handle as FileSystemFileHandle & {
        createWritable: () => Promise<FileSystemWritableFileStream>;
      }).createWritable();
      await writable.write(blob);
      await writable.close();
      showToast(`已导出 ${filename}`);
      return;
    } catch (error) {
      if (isAbortError(error)) return;
    }
  }
  downloadBlob(blob, filename);
  showToast(`已下载 ${filename}`);
}

function clearFilters(): void {
  filters = createFilters();
  syncFilterControls();
  renderView();
}

function populateTagFilter(): void {
  if (!store) return;
  const select = byId<HTMLSelectElement>("filter-tag");
  const tags = collectTags(store.snapshot);
  if (filters.tag !== "all" && !tags.includes(filters.tag)) filters.tag = "all";
  select.innerHTML = `<option value="all">全部标签</option>${tags.map((tag) => `<option value="${escapeHtml(tag)}">${escapeHtml(tag)}</option>`).join("")}`;
  select.value = filters.tag;
}

function syncFilterControls(): void {
  byId<HTMLInputElement>("search-input").value = filters.query;
  byId<HTMLSelectElement>("filter-status").value = filters.status;
  byId<HTMLSelectElement>("filter-priority").value = filters.priority;
  byId<HTMLSelectElement>("filter-type").value = filters.type;
  byId<HTMLSelectElement>("filter-tag").value = filters.tag;
  byId<HTMLInputElement>("filter-overdue").checked = filters.overdue;
}

function setView(view: ViewId, shouldRender = true): void {
  currentView = view;
  writePref(PREF_VIEW, view);
  for (const tab of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    tab.setAttribute("aria-selected", String(tab.dataset.view === view));
  }
  if (shouldRender) renderView();
}

function destroyAllViews(): void {
  destroyBoardView();
  destroyGantt();
  resetListView();
  renderedView = null;
}

function updateStatusBar(): void {
  const serverMode = appMode === "server" && serverFile !== null;
  const fileLabel = fileName
    ? `${fileName}${serverMode ? " · 服务模式" : fileHandle && permission !== "granted" ? " · 需要授权" : ""}`
    : "未关联文件";
  byId("file-name").textContent = fileLabel;
  byId("revision-status").textContent = `revision ${store?.snapshot.revision ?? 0}`;

  let status = "未保存";
  if (saving) status = "保存中…";
  else if (!store) status = serverMode ? "未打开项目" : fileHandle ? "等待授权" : "未打开项目";
  else if (dirty) status = serverMode ? "有未保存修改" : fileHandle ? (permission === "granted" ? "有未保存修改" : "需要授权后保存") : "未保存到文件";
  else if (savedAt) status = `已保存 ${formatTime(savedAt)}`;
  byId("save-status").textContent = status;
}

function showWelcome(): void {
  byId("welcome").hidden = false;
  byId("server-picker").hidden = true;
  byId("workspace").hidden = true;
  byId("stats").hidden = true;
  byId("project-title").textContent = "未打开项目";
  documentTitle("Mini Project Manager");

  const note = byId("welcome-note").querySelector("p");
  if (note) {
    if (!canUseFilePicker()) {
      note.textContent = "当前浏览器不支持 File System Access API：可以读取 JSON，但保存会下载新副本。Chromium 浏览器支持直接写回同一文件。";
    } else if (fileHandle && !store) {
      note.textContent = `上次项目：${fileHandle.name}。浏览器需要你再次确认访问权限，点击上方“授权访问”即可继续。`;
    }
  }
}

function showBanner(title: string, text: string, canReconnect: boolean): void {
  const banner = byId("file-banner");
  byId("file-banner-title").textContent = title;
  byId("file-banner-text").textContent = text;
  byId("reconnect-button").hidden = !canReconnect;
  banner.hidden = false;
}

function hideBanner(): void {
  byId("file-banner").hidden = true;
}

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  hideCancel?: boolean;
}

function confirmAction(options: ConfirmOptions): Promise<boolean> {
  const run = confirmQueue.then(
    () => showConfirmDialog(options),
    () => showConfirmDialog(options)
  );
  confirmQueue = run.then(() => undefined, () => undefined);
  return run;
}

function showConfirmDialog(options: ConfirmOptions): Promise<boolean> {
  const dialog = byId<HTMLDialogElement>("confirm-dialog");
  dialog.innerHTML = `
    <header class="dialog-head">
      <p class="eyebrow">确认</p>
      <h1>${escapeHtml(options.title)}</h1>
    </header>
    <div class="confirm-body">
      <p>${escapeHtml(options.message)}</p>
    </div>
    <footer class="dialog-actions">
      <span class="dialog-actions-spacer"></span>
      ${options.hideCancel ? "" : `<button class="btn btn-ghost" type="button" data-confirm-cancel>${escapeHtml(options.cancelLabel ?? "取消")}</button>`}
      <button class="btn ${options.danger ? "btn-danger" : "btn-primary"}" type="button" data-confirm-ok>${escapeHtml(options.confirmLabel)}</button>
    </footer>
  `;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      dialog.close();
      resolve(value);
    };
    dialog.onclick = (event) => {
      const target = event.target as Element;
      if (target.closest("[data-confirm-ok]")) finish(true);
      else if (target.closest("[data-confirm-cancel]")) finish(false);
    };
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish(false);
    };
    dialog.onclose = () => finish(false);
    dialog.showModal();
  });
}

async function confirmDiscard(action: string): Promise<boolean> {
  return confirmAction({
    title: "放弃未保存修改？",
    message: `“${action}”会丢弃当前项目中尚未保存的修改。`,
    confirmLabel: "放弃修改",
    danger: true
  });
}

async function showError(title: string, error: unknown): Promise<void> {
  await confirmAction({
    title,
    message: errorMessage(error),
    confirmLabel: "知道了",
    hideCancel: true
  });
}

interface EmbeddedLicenseBundle {
  notices: string;
  licenses: { name: string; text: string }[];
}

function readEmbeddedLicenseBundle(): EmbeddedLicenseBundle | null {
  const node = document.getElementById("mini-pm-licenses");
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent) as EmbeddedLicenseBundle;
  } catch {
    return null;
  }
}

async function showLicenses(): Promise<void> {
  const notices = readEmbeddedLicenseBundle()?.notices
    ?.replace(/^# Third-Party Notices\n\n/, "");
  await confirmAction({
    title: "开源许可",
    message: notices
      ? `${notices}\n\n完整许可证文本已内嵌在本 HTML 文件中。`
      : "完整许可证文本已内嵌在 HTML 文件中。",
    confirmLabel: "关闭",
    hideCancel: true
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof ProjectValidationError) {
    return error.issues
      .slice(0, 12)
      .map((issue) => issue.taskId ? `${issue.taskId}：${issue.message}` : issue.message)
      .join("\n");
  }
  if (error instanceof SyntaxError) return `JSON 语法错误：${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

async function rememberHandle(handle: FileSystemFileHandle): Promise<void> {
  try {
    await saveHandle(handle);
  } catch {
    showToast("浏览器无法记住文件句柄；下次打开时仍需重新选择", "error");
  }
}

function chooseFileViaInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = byId<HTMLInputElement>("file-input");
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.removeEventListener("change", onChange);
      window.removeEventListener("focus", onFocus);
      resolve(file);
    };
    const onChange = () => finish(input.files?.[0] ?? null);
    const onFocus = () => {
      window.setTimeout(() => finish(input.files?.[0] ?? null), 400);
    };
    input.value = "";
    input.addEventListener("change", onChange);
    window.addEventListener("focus", onFocus);
    input.click();
  });
}

function toggleMenu(): void {
  const menu = byId("more-menu");
  const button = byId("more-button");
  const open = menu.hidden;
  menu.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
}

function closeMenu(): void {
  byId("more-menu").hidden = true;
  byId("more-button").setAttribute("aria-expanded", "false");
}

function initTheme(): void {
  const saved = readPref(PREF_THEME);
  const preferred = saved === "dark" || saved === "light"
    ? saved
    : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  applyTheme(preferred);
}

function toggleTheme(): void {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  writePref(PREF_THEME, next);
  if (currentView === "gantt" && store) renderView();
}

function initPalette(): void {
  applyPalette(readPalettePreference(), false);
}

function setPalette(palette: PaletteId): void {
  applyPalette(palette, true);
}

function applyPalette(palette: PaletteId, persist: boolean): void {
  document.documentElement.dataset.palette = palette;
  if (persist) writePref(PREF_PALETTE, palette);
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-menu-palette]")) {
    const active = button.dataset.menuPalette === palette;
    button.setAttribute("aria-checked", String(active));
    button.classList.toggle("is-active", active);
  }
}

function applyTheme(theme: "light" | "dark"): void {
  document.documentElement.dataset.theme = theme;
  const button = byId("theme-button");
  button.setAttribute("aria-label", theme === "dark" ? "切换浅色模式" : "切换深色模式");
  button.setAttribute("title", theme === "dark" ? "切换浅色模式" : "切换深色模式");
  button.querySelector("use")?.setAttribute("href", theme === "dark" ? "#icon-sun" : "#icon-moon");
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function todayISO(): string {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");
}

function documentTitle(projectTitle: string): void {
  document.title = `${projectTitle} · Mini Project Manager`;
}

function readViewPreference(): ViewId {
  const saved = readPref(PREF_VIEW);
  return saved === "board" || saved === "gantt" || saved === "list" ? saved : "list";
}

function readPalettePreference(): PaletteId {
  const saved = readPref(PREF_PALETTE);
  return saved === "forest" || saved === "sunset" || saved === "ocean"
    ? saved
    : "ocean";
}

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage may be unavailable on file://.
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : (error as Error | null)?.name === "AbortError";
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}
