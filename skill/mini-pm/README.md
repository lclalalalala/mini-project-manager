# mini-pm skill

Offline project management skill for agents. It ships a single-file HTML panel
and creates a canonical JSON project beside it.

## Create a project

```bash
node scripts/init-project.mjs ../../my-project --title "My Project"
node scripts/validate-project.mjs ../../my-project/project-data.json
```

Open `my-project/project-manager.html`, load `project-data.json`, and save changes
from Chromium when write permission is available.

## Development

The source skill lives in `skill/mini-pm`. Build the app first, then run the
repository publish script:

```bash
npm run build
npm run skill:publish
```

Outputs:

```text
dist/mini-pm/
dist/mini-pm.zip
```

Run the isolated Pi end-to-end test:

```bash
scripts/test-skill-e2e.sh
```

