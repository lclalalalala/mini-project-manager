import type { ProjectDocument } from "../types";
import { daysInclusive, endFromDuration } from "./date";
import { recomputeSummaries } from "./summary";

export function normalizeDocument(input: ProjectDocument): ProjectDocument {
  const document = structuredClone(input);

  for (const task of document.tasks) {
    task.title = task.title.trim();
    task.assignee = task.assignee?.trim() || undefined;
    task.tags = task.tags?.map((tag) => tag.trim()).filter(Boolean);
    if (task.artifact) {
      const url = task.artifact.url.trim();
      const note = task.artifact.note?.trim();
      task.artifact = url ? { url, ...(note ? { note } : {}) } : undefined;
    }
    if (task.type === "summary") continue;

    if (task.type === "milestone" && task.start) {
      task.end = task.start;
      task.durationDays = 1;
      continue;
    }

    if (task.start && task.end) {
      const duration = daysInclusive(task.start, task.end);
      if (duration > 0) task.durationDays = duration;
    } else if (task.start && task.durationDays) {
      task.end = endFromDuration(task.start, task.durationDays);
    }
  }

  recomputeSummaries(document);
  return document;
}
