# mini-pm skill

Offline project management skill for agents. It ships a single-file HTML panel
and creates a canonical JSON project beside it.

## Create a project

In the current project folder:

```bash
cd my-project
node <skill-dir>/scripts/init-project.mjs . --title "My Project"
node <skill-dir>/scripts/validate-project.mjs project-data.json
```

Or create a separate folder:

```bash
node scripts/init-project.mjs ../../my-project --title "My Project"
node scripts/validate-project.mjs ../../my-project/project-data.json
```

If `project-data.json` already exists, edit it instead of re-running the
initializer.

The user can open `my-project/project-manager.html` themselves and load
`project-data.json`. The agent must not open, edit, or visually check the HTML.

## Service mode

Start the local server for a folder:

```bash
node <skill-dir>/scripts/serve-project.mjs <project-dir>
```

Open the printed URL. If the folder has one project JSON, it opens Gantt
directly; if it has several, choose one from the project list. Changes are
saved with `POST` back to the JSON file.

## Task artifacts

Each task can include an optional artifact link and short note:

```json
{
  "artifact": {
    "url": "https://1drv.ms/example-spec",
    "note": "Final specification"
  }
}
```

Artifacts can point to online documents, `file://` local files, relative
paths, or Windows local paths. The task list and completed Kanban cards show
the artifact as a quick link.

