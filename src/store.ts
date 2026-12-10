import type { Dependency, ProjectDocument, ProjectTask } from "./types";
import { prepareDocument } from "./model/schema";
import { getDescendantIds } from "./model/graph";

export class ProjectStore {
  private document: ProjectDocument;
  private listeners = new Set<() => void>();
  private version = 0;
  private editRevisionValue = 0;

  constructor(document: ProjectDocument) {
    this.document = prepareDocument(document);
  }

  get snapshot(): ProjectDocument {
    return this.document;
  }

  get tasks(): ProjectTask[] {
    return this.document.tasks;
  }

  get generation(): number {
    return this.version;
  }

  get editRevision(): number {
    return this.editRevisionValue;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getTask(id: string): ProjectTask | undefined {
    return this.document.tasks.find((task) => task.id === id);
  }

  updateProject(patch: Partial<ProjectDocument["project"]>): void {
    this.mutate((draft) => {
      Object.assign(draft.project, patch);
    });
  }

  addTask(task: ProjectTask): void {
    this.mutate((draft) => {
      draft.tasks.push(task);
    });
  }

  updateTask(id: string, patch: Partial<ProjectTask>): void {
    this.mutate((draft) => {
      const task = draft.tasks.find((item) => item.id === id);
      if (!task) throw new Error(`Unknown task: ${id}`);
      Object.assign(task, patch);
    });
  }

  updateTasks(updates: Array<{ id: string; patch: Partial<ProjectTask> } | { id: string; status: ProjectTask["status"]; order: number }>): void {
    this.mutate((draft) => {
      for (const update of updates) {
        const task = draft.tasks.find((item) => item.id === update.id);
        if (!task) throw new Error(`Unknown task: ${update.id}`);
        if ("patch" in update) Object.assign(task, update.patch);
        else {
          task.status = update.status;
          task.order = update.order;
        }
      }
    });
  }

  deleteTaskCascade(id: string): string[] {
    const descendants = getDescendantIds(this.document, id);
    const removed = new Set([id, ...descendants]);
    this.mutate((draft) => {
      draft.tasks = draft.tasks
        .filter((task) => !removed.has(task.id))
        .map((task) => ({
          ...task,
          dependsOn: task.dependsOn.filter((dependency) => !removed.has(dependency.taskId))
        }));
    });
    return [...removed];
  }

  addDependency(taskId: string, dependency: Dependency): void {
    this.updateTask(taskId, {
      dependsOn: [...(this.getTask(taskId)?.dependsOn ?? []), dependency]
    });
  }

  removeDependency(taskId: string, dependency: Dependency): void {
    const task = this.getTask(taskId);
    if (!task) return;
    this.updateTask(taskId, {
      dependsOn: task.dependsOn.filter((item) => !(
        item.taskId === dependency.taskId &&
        item.type === dependency.type
      ))
    });
  }

  createSaveSnapshot(): ProjectDocument {
    const snapshot = structuredClone(this.document);
    snapshot.revision = this.document.revision + 1;
    snapshot.updatedAt = new Date().toISOString();
    return snapshot;
  }

  commitSaved(snapshot: ProjectDocument, expectedGeneration?: number): boolean {
    if (expectedGeneration !== undefined && expectedGeneration !== this.version) return false;
    this.document = snapshot;
    this.version += 1;
    this.emit();
    return true;
  }

  markSavedRevision(snapshot: ProjectDocument): void {
    this.document.revision = snapshot.revision;
    this.document.updatedAt = snapshot.updatedAt;
  }

  replaceDocument(document: ProjectDocument): void {
    this.document = prepareDocument(document);
    this.version += 1;
    this.editRevisionValue += 1;
    this.emit();
  }

  private mutate(mutator: (draft: ProjectDocument) => void): void {
    const draft = structuredClone(this.document);
    mutator(draft);
    this.document = prepareDocument(draft);
    this.version += 1;
    this.editRevisionValue += 1;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
