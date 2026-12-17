export interface DroppedProjectFile {
  handle: FileSystemFileHandle | null;
  name: string;
  text: string;
}

export interface ProjectFileDropOptions {
  canOpen: () => boolean;
  unavailableMessage: string;
  onOpen: (file: DroppedProjectFile) => Promise<void>;
  onReject: (message: string) => void;
  onFailure: (error: unknown) => void;
}

interface FileSystemHandleDataTransferItem extends DataTransferItem {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle>;
}

type DropOverlayState = "ready" | "loading" | "blocked";

export function bindProjectFileDrop(options: ProjectFileDropOptions): void {
  const overlay = document.getElementById("file-drop-overlay");
  const title = document.getElementById("file-drop-title");
  const description = document.getElementById("file-drop-description");
  if (!overlay || !title || !description) return;

  let dragDepth = 0;
  let busy = false;

  const showOverlay = (state: DropOverlayState, name = ""): void => {
    overlay.dataset.state = state;
    overlay.classList.add("is-visible");
    overlay.setAttribute("aria-hidden", "false");
    overlay.setAttribute("aria-busy", String(state === "loading"));
    if (state === "loading") {
      title.textContent = "正在读取项目…";
      description.textContent = name ? `${name} · 正在校验文件内容` : "正在校验文件内容";
    } else if (state === "blocked") {
      title.textContent = "当前模式不支持拖入文件";
      description.textContent = options.unavailableMessage;
    } else {
      title.textContent = "松开即可打开 JSON";
      description.textContent = "从访达或资源管理器拖入，文件仅在本地读取";
    }
  };

  const hideOverlay = (): void => {
    overlay.classList.remove("is-visible");
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("aria-busy", "false");
  };

  const resetDrag = (): void => {
    dragDepth = 0;
    if (!busy) hideOverlay();
  };

  const onDragEnter = (event: DragEvent): void => {
    if (!hasFilePayload(event.dataTransfer)) return;
    event.preventDefault();
    if (busy) return;
    dragDepth += 1;
    showOverlay(options.canOpen() ? "ready" : "blocked");
  };

  const onDragOver = (event: DragEvent): void => {
    if (!hasFilePayload(event.dataTransfer)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = options.canOpen() && !busy ? "copy" : "none";
    }
  };

  const onDragLeave = (event: DragEvent): void => {
    if (!hasFilePayload(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && !busy) hideOverlay();
  };

  const onDrop = (event: DragEvent): void => {
    if (!hasFilePayload(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth = 0;
    if (busy) return;

    if (!options.canOpen()) {
      hideOverlay();
      options.onReject(options.unavailableMessage);
      return;
    }

    const fileItems = Array.from(event.dataTransfer?.items ?? [])
      .filter((item) => item.kind === "file");
    if (fileItems.length !== 1) {
      hideOverlay();
      options.onReject(fileItems.length > 1 ? "一次只能打开一个 JSON 文件" : "没有找到可打开的文件");
      return;
    }

    const item = fileItems[0]!;
    const droppedFile = item.getAsFile();
    const handlePromise = requestFileHandle(item);
    busy = true;
    showOverlay("loading", droppedFile?.name);

    void (async () => {
      try {
        const handle = await handlePromise;
        const fileHandle = handle?.kind === "file" ? handle as FileSystemFileHandle : null;
        if (handle && !fileHandle) {
          options.onReject("请拖入 JSON 文件，而不是文件夹");
          return;
        }

        let file = droppedFile;
        if (fileHandle) {
          try {
            file = await fileHandle.getFile();
          } catch (error) {
            if (!file) throw error;
          }
        }
        if (!file) {
          options.onReject("无法读取拖入的项目文件");
          return;
        }
        if (!hasJsonHint(file.name, file.type)) {
          options.onReject("只能打开 .json 项目文件");
          return;
        }

        await options.onOpen({
          handle: fileHandle,
          name: file.name,
          text: await file.text()
        });
      } catch (error) {
        options.onFailure(error);
      } finally {
        busy = false;
        hideOverlay();
      }
    })();
  };

  window.addEventListener("dragenter", onDragEnter, true);
  window.addEventListener("dragover", onDragOver, true);
  window.addEventListener("dragleave", onDragLeave, true);
  window.addEventListener("drop", onDrop, true);
  window.addEventListener("blur", resetDrag);
  document.addEventListener("dragend", resetDrag);
}

function hasFilePayload(dataTransfer: DataTransfer | null): boolean {
  return Boolean(dataTransfer && Array.from(dataTransfer.types).includes("Files"));
}

function requestFileHandle(item: DataTransferItem): Promise<FileSystemHandle | null> {
  const capable = item as FileSystemHandleDataTransferItem;
  if (typeof capable.getAsFileSystemHandle !== "function") {
    return Promise.resolve(null);
  }
  try {
    return Promise.resolve(capable.getAsFileSystemHandle()).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

function hasJsonHint(name: string, mimeType: string): boolean {
  const normalizedType = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return name.toLowerCase().endsWith(".json")
    || normalizedType === "application/json"
    || normalizedType.endsWith("+json");
}
