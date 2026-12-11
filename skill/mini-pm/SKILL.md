---
name: mini-pm
description: >
  Edit and validate a Mini Project Manager project-data.json: add, update,
  delete, or reorder tasks; manage summaries, milestones, dependencies, dates,
  progress, assignees, tags, notes, and artifact links; run the bundled validator. Also creates
  the offline project-manager.html workspace for human viewing. Use when the
  user asks to plan, track, update, review, or validate a project in an offline
  folder.
---

# Mini Project Manager

## Core job

This skill lets an agent edit a project's canonical JSON directly and prove the
result is valid. The HTML panel is for humans; it is not an agent API.

For every project change:

1. Locate `project-data.json`.
2. Read the current document once before editing.
3. Batch all related JSON changes into as few writes as practical.
4. Run the bundled validator once per logical batch.
5. Fix every error and rerun until exit code is `0`.
6. Report what changed and whether warnings remain.

Do not edit `project-manager.html`. Do not use Playwright, a browser, or a local
server to change project data. Project edits are JSON edits plus validation.
Do not introduce a backend, database, local helper, or another
project-management app.

## Skill files

`<skill-dir>` means the directory containing this `SKILL.md`.

```text
<skill-dir>/
├── assets/project-manager.html
├── scripts/init-project.mjs
├── scripts/validate-project.mjs
├── references/data-model.md
└── examples/minimal-project.json
```

Read `references/data-model.md` before non-trivial edits: new fields, hierarchy,
dependencies, migrations, or anything you are unsure about. For a simple
progress or assignee update, the rules below are sufficient.

Never read the full `assets/project-manager.html`; it is about 2.4 MB and is
only a human-facing build. Never extract, evaluate, or rewrite its inline
JavaScript.

## Create a workspace

### In the current project folder

To initialize Mini Project Manager in the folder the user is already working
in, run the initializer with `.` as the destination:

```bash
cd <project-dir>
node <skill-dir>/scripts/init-project.mjs . --title "Project Name"
```

This adds `project-manager.html` and `project-data.json` to the current folder.
It does not scan, move, or modify other project files.

If `project-data.json` already exists, do not run the initializer again. Read
and edit the existing file instead.

### In a new folder

To create a separate project folder:

```bash
node <skill-dir>/scripts/init-project.mjs <project-dir> --title "Project Name"
```

Either form creates:

```text
<project-dir>/project-manager.html
<project-dir>/project-data.json
<project-dir>/THIRD_PARTY_NOTICES.md
<project-dir>/licenses/
```

Use `--force` only when the user explicitly asks to overwrite an existing
workspace. Without `--force`, existing `THIRD_PARTY_NOTICES.md` and `licenses/`
are preserved as-is.

Do not read or grep `init-project.mjs` or `validate-project.mjs`; run them.

## Edit protocol

`project-data.json` is the only source of truth.

- Preserve existing task IDs; they are referenced by `parentId` and `dependsOn`.
- Increment `revision` by 1 for each manual edit.
- Set `updatedAt` to the current ISO timestamp.
- Keep unknown fields unless the user asks to remove them.
- Use `extensions` for experimental document-level data.
- Validate after each logical batch of edits, ideally once at the end of the
  requested changes. Do not validate after every individual field.

### Required document shape

```json
{
  "schemaVersion": "1.0.0",
  "revision": 1,
  "updatedAt": "2026-01-01T09:00:00.000Z",
  "project": {
    "id": "proj-example",
    "title": "Example Project",
    "timezone": "Asia/Shanghai"
  },
  "tasks": []
}
```

### Task rules

- `id` is stable and unique; do not use `"0"` (reserved by the Gantt renderer).
- `key` is optional but unique when present.
- `parentId: null` means a root task.
- `order` controls ordering only among siblings; use gaps such as `10, 20, 30`.
- `type` is `task`, `summary`, or `milestone`.
- `status` is `todo`, `doing`, `blocked`, or `done`.
- `progress` is an integer from `0` to `100`.
- `start` and `end` are `YYYY-MM-DD`; `end` includes that day.
- `durationDays` is natural days and must be at least `1`.
- A `task` needs `start`, plus `end` or `durationDays`.
- A `milestone` has `start === end` and `durationDays: 1`. `end` may be omitted
  and is derived from `start`.
- A `summary` gets dates and progress from its children. The JSON still needs
  the required `progress` field; set a placeholder such as `0` and let the
  browser recompute on open. Do not hand-calculate summary dates.
- `dependsOn` references earlier task IDs and uses `FS`, `SS`, `FF`, or `SF`.
- `lagUnit` is `calendar` or `working`.
- `assignee` is at most 80 characters.
- `artifact` is optional: `{ "url": "...", "note": "..." }`. The URL can be
  an online document, `file://` local file, relative path, or Windows local
  path. The note is optional and limited to 240 characters.
- `priority` is optional and is one of `P0`, `P1`, `P2`, or `P3`.

If deleting a task manually, also delete all descendants and every dependency
entry that references any removed ID. The browser UI does this automatically;
manual JSON edits do not.

## Common edits

### Add a task

1. Choose a new stable ID.
2. Choose the correct `parentId`.
3. Choose an `order` after the existing siblings.
4. Add dates, status, progress, assignee, tags, artifact, and `dependsOn` as needed.
5. Validate.

Minimal example:

```json
{
  "id": "task-build",
  "title": "Build",
  "type": "task",
  "parentId": "task-root",
  "order": 30,
  "status": "todo",
  "progress": 0,
  "start": "2026-01-13",
  "end": "2026-01-20",
  "durationDays": 8,
  "dependsOn": []
}
```

### Update a task

Find the task by `id` and change only the requested fields. Do not change its
`id`. When a non-summary task reaches `100`, set `status: "done"` as well.

### Add or update an artifact

`artifact` is a first-class optional task field. Do not put the URL in `tags`
or `notes`.

```json
{
  "artifact": {
    "url": "https://1drv.ms/example-design-spec",
    "note": "Final design specification"
  }
}
```

Supported URL examples:

```text
https://docs.example.com/spec
file:///Users/me/Documents/spec.pdf
./artifacts/spec.pdf
C:\Users\me\Documents\spec.pdf
```

`note` is optional and limited to 240 characters. To remove an artifact,
delete the whole `artifact` property. The task list and completed Kanban cards
render the artifact as a quick link.

### Delete a task

Collect the task, all descendants, and all dependency references to those IDs.
Remove all of them in one edit, then validate.

### Add or remove a dependency

The dependency lives on the dependent task:

```json
{
  "taskId": "predecessor-id",
  "type": "FS",
  "lagDays": 0,
  "lagUnit": "calendar"
}
```

Do not create self-dependencies, duplicate `taskId + type` pairs, or cycles.

### Reorder siblings

Change only the `order` values of tasks that share the same `parentId`. Reuse
gaps of 10 so later inserts do not require renumbering everything.

## Validate

Always run:

```bash
node <skill-dir>/scripts/validate-project.mjs <project-dir>/project-data.json
```

Use `--json` when another tool or script needs machine-readable output.

- Exit code `0`: valid.
- Exit code `1`: errors must be fixed.
- Errors block the edit.
- Warnings describe values the browser will normalize; they do not block saving.
- Typical warnings: summary date fields, `durationDays` that does not match the
  inclusive date range, or a milestone `durationDays` other than 1.

The validator normalizes in memory and does not rewrite the JSON file. The
browser recomputes summaries when it opens the document.

`validate-project.mjs` is a generated standalone Node build of the same
validation pipeline used by the HTML panel. Do not edit the generated file.
Do not read or grep the generated file; run it.

## Human preview

Only when the user asks to view or interact with the panel, tell them to open
`project-manager.html`.

In Chromium:

1. click “打开项目”
2. select `project-data.json`
3. allow read/write access if prompted
4. use “保存” to write changes back to the same JSON

Other browsers fall back to upload/download. This preview step is optional and
is never part of the agent's edit loop.

## References

- `references/data-model.md`: full field guide and examples
- `examples/minimal-project.json`: valid empty project
