import type { ProjectDocument } from "./types";
import { parseProject } from "./model/schema";

interface PickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

interface FilePickerWindow extends Window {
  showOpenFilePicker?: (options: {
    multiple?: boolean;
    types?: PickerAcceptType[];
  }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: PickerAcceptType[];
  }) => Promise<FileSystemFileHandle>;
}

interface PermissionCapableHandle extends FileSystemFileHandle {
  queryPermission?: (descriptor: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
}

const DB_NAME = "mini-project-manager";
const DB_VERSION = 1;
const HANDLE_STORE = "handles";
const HANDLE_KEY = "current-project";

export class ProjectConflictError extends Error {
  readonly currentText: string;
  readonly currentRevision: number | null;

  constructor(currentText: string, currentRevision: number | null) {
    super("数据文件已被外部修改");
    this.name = "ProjectConflictError";
    this.currentText = currentText;
    this.currentRevision = currentRevision;
  }
}

export function canUseFilePicker(): boolean {
  return typeof (window as FilePickerWindow).showOpenFilePicker === "function";
}

export function canUseSavePicker(): boolean {
  return typeof (window as FilePickerWindow).showSaveFilePicker === "function";
}

export async function pickProjectFile(): Promise<{ handle: FileSystemFileHandle; text: string }> {
  const picker = (window as FilePickerWindow).showOpenFilePicker;
  if (!picker) throw new Error("当前浏览器不支持文件选择器");
  const [handle] = await picker({
    multiple: false,
    types: [
      {
        description: "项目 JSON",
        accept: { "application/json": [".json"] }
      }
    ]
  });
  const file = await handle.getFile();
  return { handle, text: await file.text() };
}

export async function pickSaveFile(suggestedName: string): Promise<FileSystemFileHandle> {
  const picker = (window as FilePickerWindow).showSaveFilePicker;
  if (!picker) throw new Error("当前浏览器不支持保存选择器");
  return picker({
    suggestedName,
    types: [
      {
        description: "项目 JSON",
        accept: { "application/json": [".json"] }
      }
    ]
  });
}

export async function readHandle(handle: FileSystemFileHandle): Promise<string> {
  const file = await handle.getFile();
  return file.text();
}

export async function queryPermission(handle: FileSystemFileHandle): Promise<PermissionState> {
  const capable = handle as PermissionCapableHandle;
  if (!capable.queryPermission) return "granted";
  return capable.queryPermission({ mode: "readwrite" });
}

export async function requestPermission(handle: FileSystemFileHandle): Promise<PermissionState> {
  const capable = handle as PermissionCapableHandle;
  if (!capable.requestPermission) return "granted";
  return capable.requestPermission({ mode: "readwrite" });
}

export async function writeHandle(
  handle: FileSystemFileHandle,
  text: string,
  expectedRevision?: number
): Promise<void> {
  if (expectedRevision !== undefined) {
    const currentText = await readHandle(handle);
    let currentRevision: number | null = null;
    try {
      const current = JSON.parse(currentText) as { revision?: unknown };
      currentRevision = typeof current.revision === "number" ? current.revision : null;
    } catch {
      currentRevision = null;
    }
    if (currentRevision !== expectedRevision) {
      throw new ProjectConflictError(currentText, currentRevision);
    }
  }

  const writable = await (handle as FileSystemFileHandle & {
    createWritable: () => Promise<FileSystemWritableFileStream>;
  }).createWritable();
  await writable.write(text);
  await writable.close();
}

export function parseProjectText(text: string): ProjectDocument {
  return parseProject(JSON.parse(text));
}

export function suggestedJsonName(document: ProjectDocument): string {
  const slug = document.project.title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 48);
  return `${slug || "project"}.json`;
}

export async function saveHandle(handle: FileSystemFileHandle): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(HANDLE_STORE, "readwrite");
    transaction.objectStore(HANDLE_STORE).put(handle, HANDLE_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function loadHandle(): Promise<FileSystemFileHandle | null> {
  try {
    const db = await openDb();
    const handle = await new Promise<FileSystemFileHandle | undefined>((resolve, reject) => {
      const transaction = db.transaction(HANDLE_STORE, "readonly");
      const request = transaction.objectStore(HANDLE_STORE).get(HANDLE_KEY);
      request.onsuccess = () => resolve(request.result as FileSystemFileHandle | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return handle ?? null;
  } catch {
    return null;
  }
}

export async function clearHandle(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(HANDLE_STORE, "readwrite");
      transaction.objectStore(HANDLE_STORE).delete(HANDLE_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  } catch {
    return;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), {
    href: url,
    download: filename
  });
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(text: string, filename: string): void {
  downloadBlob(new Blob([text], { type: "application/json;charset=utf-8" }), filename);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(HANDLE_STORE)) {
        request.result.createObjectStore(HANDLE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
