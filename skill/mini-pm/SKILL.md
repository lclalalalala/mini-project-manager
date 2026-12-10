---
name: mini-pm
description: >
  Create and maintain projects with Mini Project Manager: copy a self-contained
  project-management HTML panel into a project folder, create or edit the canonical
  project JSON, manage tasks/dependencies/milestones, validate the document, and
  explain browser save/load behavior. Use when the user asks to plan, track, update,
  review, or visualize a project without a server.
---

# Mini Project Manager

Use this skill when a user wants a lightweight, offline project workspace:

- one `project-manager.html` panel
- one canonical `project-data.json`
- task tree, Kanban, Gantt, milestones, dependencies, progress, and CSV/XLSX export

Do not introduce a backend, database, local helper, or another project-management app.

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

Read `references/data-model.md` before making non-trivial JSON changes.

## Fast workflow

### 1. Create a project folder

```bash
node <skill-dir>/scripts/init-project.mjs <project-dir> --title "Project Name"
```

This creates:

```text
<project-dir>/project-manager.html
<project-dir>/project-data.json
<project-dir>/THIRD_PARTY_NOTICES.md
<project-dir>/licenses/
```

Use `--force` only when the user explicitly wants to overwrite an existing workspace.

### 2. Edit the JSON

`project-data.json` is the source of truth. Preserve stable task IDs, increment
`revision` when editing outside the browser, and refresh `updatedAt`.

After editing, always run:

```bash
node <skill-dir>/scripts/validate-project.mjs <project-dir>/project-data.json
```

Fix every error. Warnings describe values the browser will normalize.

### 3. Open the panel

Tell the user to double-click `project-manager.html`.

In Chromium:

1. click “打开项目”
2. select `project-data.json`
3. allow read/write access if prompted
4. use “保存” to write changes back to the same JSON

Other browsers fall back to upload/download. The panel never needs a web server.

## Non-negotiable data rules

- `schemaVersion` is `"1.0.0"`.
- `revision` is a non-negative integer. Increment it for manual JSON edits.
- `updatedAt` is an ISO timestamp.
- Task `id` values are stable and unique.
- `parentId: null` means a root task.
- `order` controls ordering among siblings; use gaps such as `10, 20, 30`.
- `type` is `task`, `summary`, or `milestone`.
- `status` is `todo`, `doing`, `blocked`, or `done`.
- `progress` is an integer from `0` to `100`.
- `start` and `end` are `YYYY-MM-DD`. `end` includes that day.
- `durationDays` is natural days and must be at least `1`.
- A milestone has `start === end` and `durationDays: 1`.
- A task needs `start`, plus `end` or `durationDays`.
- A summary task normally omits dates; the panel derives them from children.
- `dependsOn` references earlier task IDs and uses `FS`, `SS`, `FF`, or `SF`.
- `lagUnit` is `calendar` or `working`.
- Use `extensions` for experimental document-level fields.

If deleting a task manually, also delete its descendants and every dependency
that references the removed IDs. The browser UI does this automatically.

## Browser and embedded JavaScript

The HTML is a fully self-contained build:

- CSS and JavaScript are already inlined
- no external JS file is required
- no public `window` API is exposed
- the embedded JavaScript must run in a browser, not with Node

Do not extract, evaluate, or statically rewrite the minified inline JavaScript.
For data work, edit JSON and run the validator.

If browser automation is necessary, drive the UI with Playwright against the
`file://` URL:

1. open `project-manager.html`
2. click `#welcome-open`
3. provide the JSON through `#file-input` if requested
4. wait for `#workspace`
5. use `[data-view='list']`, `[data-view='board']`, or `[data-view='gantt']`
6. use `#save-button` only when the user wants to exercise browser saving

For headless automation, disable the native picker before navigation so the
HTML uses the file input fallback:

```js
await context.addInitScript(() => {
  Object.defineProperty(window, "showOpenFilePicker", {
    value: undefined,
    configurable: true
  });
});
```

## Common edits

### Add a task

1. append a task object with a new stable ID
2. choose the correct `parentId`
3. choose an `order` after the existing siblings
4. add `dependsOn`
5. validate

### Update progress

Set `progress` to an integer. When a non-summary task reaches `100`, also set
`status: "done"`. For summaries, change children and let the panel recompute.

### Add a dependency

On the dependent task:

```json
{
  "taskId": "predecessor-id",
  "type": "FS",
  "lagDays": 0,
  "lagUnit": "calendar"
}
```

Do not create self-dependencies or cycles.

### Reorder

Change `order` values among siblings only. Reuse gaps of 10.

## Validation output

`validate-project.mjs` is a standalone Node build of the same validation
pipeline used by the HTML panel. It checks structure, IDs, dates, parent links,
dependency links, duplicate dependencies, and parent/dependency cycles.

Exit code `0` means valid. Exit code `1` means errors must be fixed.
Warnings describe values the browser normalizes, such as summary date fields or
a `durationDays` that does not match the inclusive date range.

## References

- `references/data-model.md`: full field guide and examples
- `examples/minimal-project.json`: valid empty project

