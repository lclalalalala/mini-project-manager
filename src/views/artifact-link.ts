import type { ProjectTask } from "../types";
import { artifactHref, isSafeArtifactUrl } from "../model/artifact";
import { escapeHtml, icon } from "../ui";

export function artifactLink(task: ProjectTask, compact = false): string {
  const artifact = task.artifact;
  if (!artifact) {
    return `<span class="artifact-empty"><span aria-hidden="true">—</span><span class="sr-only">未填写产物</span></span>`;
  }
  if (!isSafeArtifactUrl(artifact.url)) {
    return `<span class="artifact-invalid">链接无效</span>`;
  }
  const label = artifact.note?.trim() || "查看产物";
  return `<a class="artifact-link${compact ? " is-compact" : ""}" href="${escapeHtml(artifactHref(artifact.url))}" target="_blank" rel="noopener noreferrer">${icon("link", "icon-sm")}<span class="artifact-link-label">${escapeHtml(label)}</span><span class="sr-only">：${escapeHtml(task.title)}</span></a>`;
}
