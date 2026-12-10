import type { Priority, TaskStatus, TaskType } from "./types";
import { PRIORITY_LABELS, STATUS_LABELS, TYPE_LABELS } from "./types";

let toastTimer = 0;

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]!);
}

export function uid(prefix = "task"): string {
  return `${prefix}-${crypto.randomUUID?.() ?? Date.now().toString(36)}`;
}

export function icon(name: string, className = ""): string {
  return `<svg class="icon ${className}" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
}

export function statusLabel(status: TaskStatus): string {
  return STATUS_LABELS[status];
}

export function typeLabel(type: TaskType): string {
  return TYPE_LABELS[type];
}

export function priorityLabel(priority: Priority | undefined): string {
  return priority ? PRIORITY_LABELS[priority] : "未设置";
}

export function statusClass(status: TaskStatus): string {
  return `status-${status}`;
}

export function priorityClass(priority: Priority | undefined): string {
  return priority ? `priority-${priority.toLowerCase()}` : "priority-none";
}

export function showToast(message: string, tone: "normal" | "error" = "normal"): void {
  const toast = document.querySelector<HTMLElement>("#toast");
  if (!toast) return;
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle("is-error", tone === "error");
  toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 2800);
}

export function closeDialog(dialog: HTMLDialogElement | null): void {
  if (dialog?.open) dialog.close();
}

export function formValue(form: HTMLFormElement, name: string): string {
  const element = form.elements.namedItem(name);
  if (element instanceof RadioNodeList) return element.value;
  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    return element.value;
  }
  return "";
}
