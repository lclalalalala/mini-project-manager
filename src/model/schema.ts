import type { Dependency, ProjectDocument, ProjectTask } from "../types";
import { ProjectValidationError } from "./validation";
import { validateProjectDocument } from "./validate-document";

export function parseProject(raw: unknown): ProjectDocument {
  return requireDocument(raw);
}

export function prepareDocument(document: ProjectDocument): ProjectDocument {
  return requireDocument(document);
}

export function createEmptyDocument(title = "未命名项目"): ProjectDocument {
  return {
    schemaVersion: "1.0.0",
    revision: 1,
    updatedAt: new Date().toISOString(),
    project: {
      id: `proj-${crypto.randomUUID?.() ?? Date.now().toString(36)}`,
      title,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
    },
    tasks: []
  };
}

export function toStoredDocument(document: ProjectDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function cloneDependency(dependency: Dependency): Dependency {
  return { ...dependency };
}

export function cloneTask(task: ProjectTask): ProjectTask {
  return {
    ...task,
    dependsOn: task.dependsOn.map(cloneDependency),
    tags: task.tags ? [...task.tags] : undefined,
    artifact: task.artifact ? { ...task.artifact } : undefined
  };
}

function requireDocument(raw: unknown): ProjectDocument {
  const result = validateProjectDocument(raw);
  if (!result.document) throw new ProjectValidationError(result.errors);
  return result.document;
}
