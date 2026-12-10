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

`skill/mini-pm/scripts/validate-project.mjs` is generated from
`src/cli/validate-project.ts` and the shared validator in
`src/model/validate-document.ts`. Do not edit the generated file by hand.

```bash
npm run validator:build   # regenerate only the standalone validator
npm run test:validation   # compare CLI and browser validation logic
```

Run the isolated Pi functional and performance E2E test:

```bash
scripts/test-skill-e2e.sh
```

