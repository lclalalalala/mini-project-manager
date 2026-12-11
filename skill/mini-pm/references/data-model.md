# Project JSON data model

## Document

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
  "tasks": [],
  "extensions": {}
}
```

`revision` increments when a save or manual edit changes the document. Browser
saves also update `updatedAt`.

## Task

```json
{
  "id": "task-design",
  "key": "DESIGN",
  "title": "Design",
  "type": "task",
  "parentId": "task-root",
  "order": 20,
  "status": "doing",
  "progress": 60,
  "start": "2026-01-08",
  "end": "2026-01-12",
  "durationDays": 5,
  "dependsOn": [
    {
      "taskId": "task-discovery",
      "type": "FS",
      "lagDays": 0,
      "lagUnit": "calendar"
    }
  ],
  "priority": "P1",
  "assignee": "Design Team",
  "notes": "Design and component rules.",
  "tags": ["design"],
  "artifact": {
    "url": "https://1drv.ms/example-design-spec",
    "note": "Final design spec"
  }
}
```

Required fields:

- `id`, `title`, `type`, `parentId`, `order`, `status`, `progress`, `dependsOn`

Optional fields:

- `key`, `start`, `end`, `durationDays`, `priority`, `assignee`, `notes`, `tags`, `artifact`

`artifact` has an optional shape:

```json
{
  "url": "https://example.com/spec",
  "note": "Short description"
}
```

`url` accepts `http(s)`, `file://`, relative paths, and Windows local paths.
Do not use `javascript:` or `data:` URLs. `note` is optional and limited to
240 characters.

Examples:

```json
{
  "artifact": {
    "url": "https://1drv.ms/example-design-spec",
    "note": "Online design specification"
  }
}
```

```json
{
  "artifact": {
    "url": "file:///Users/me/Documents/design-spec.pdf",
    "note": "Local design file"
  }
}
```

```json
{
  "artifact": {
    "url": "./artifacts/design-spec.pdf"
  }
}
```

To remove an artifact, delete the entire `artifact` property. Do not encode
artifact links in `tags` or `notes`. The list view and completed Kanban cards
show the artifact as a quick link.

## Task types

### `task`

- requires `start`
- requires `end` or `durationDays`
- if both a start and end exist, `durationDays` is inclusive

### `summary`

- groups children through `parentId`
- dates and progress are derived by the browser from descendants
- omit `start`, `end`, and `durationDays` in normal edits
- keep a root summary when the user wants an overall project row

### `milestone`

- requires `start`
- requires `end === start`
- `end` may be omitted and is derived from `start`
- `durationDays` should be `1`

## Dates

All dates are local calendar dates in `YYYY-MM-DD`.

```text
start = 2026-01-05
end   = 2026-01-07
natural duration = 3 days
```

`end` includes the end day. Do not use timestamps in task dates.

## Dependencies

```json
{
  "taskId": "predecessor-id",
  "type": "FS",
  "lagDays": 2,
  "lagUnit": "working"
}
```

Types:

- `FS`: predecessor finishes, successor starts
- `SS`: predecessor starts, successor starts
- `FF`: predecessor finishes, successor finishes
- `SF`: predecessor starts, successor finishes

`lagUnit` defaults to `calendar` when omitted. `working` excludes Saturday and
Sunday.

No duplicate dependency target/type pairs, self-dependencies, or cycles.

## Ordering and hierarchy

- `parentId: null` for root tasks
- `order` applies only among children of the same parent
- use `10, 20, 30...` and leave gaps
- a parent must exist
- hierarchy cycles are invalid

## Deleting tasks

Manual JSON deletion must be cascade-safe:

1. collect the task and all descendants
2. remove them from `tasks`
3. remove dependency entries whose `taskId` points to any removed task

