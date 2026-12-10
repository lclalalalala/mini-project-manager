#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKILL_DIR="${1:-$ROOT/skill/mini-pm}"
PI_BIN="${PI_BIN:-pi}"
PI_MODEL="${PI_MODEL:-workbuddy/hy4flash-free}"
PI_TIMEOUT="${PI_TIMEOUT:-600}"

if [[ ! -f "$SKILL_DIR/SKILL.md" ]]; then
  echo "Missing skill: $SKILL_DIR" >&2
  exit 1
fi
if [[ ! -x "$PI_BIN" ]] && ! command -v "$PI_BIN" >/dev/null 2>&1; then
  echo "pi command not found: $PI_BIN" >&2
  exit 1
fi

TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/mini-pm-skill-e2e.XXXXXX")"
PROJECT_DIR="$TEST_ROOT/project"
LOG_FILE="$TEST_ROOT/pi.log"

echo "TEST_ROOT=$TEST_ROOT"
echo "SKILL_DIR=$SKILL_DIR"
echo "PI_MODEL=$PI_MODEL"

read -r -d '' PROMPT <<EOF || true
You are running an isolated end-to-end test for the mini-pm skill.

Rules:
- Use ONLY the mini-pm skill loaded from: $SKILL_DIR
- Do not use MCP, other skills, web browsing, or files outside the skill and current test directory.
- Work in the current directory.
- Actually create files and run commands; do not just describe them.

Task:
Create a Mini Project Manager workspace in ./project using the skill's initialization script.
Project title: Skill E2E Launch

Use project-data.json as the canonical data file. After initialization, edit it so it contains exactly these five tasks:

1. id task-root, title "Skill E2E Launch", type summary, parentId null, order 10,
   status doing, progress 0, dependsOn []

2. id task-discovery, title "Discovery", type task, parentId task-root, order 10,
   status done, progress 100, start 2026-01-05, end 2026-01-07, durationDays 3,
   assignee "Research", dependsOn []

3. id task-design, title "Design", type task, parentId task-root, order 20,
   status doing, progress 60, start 2026-01-08, end 2026-01-12, durationDays 5,
   assignee "Design", dependsOn [{taskId:"task-discovery",type:"FS",lagDays:0,lagUnit:"calendar"}]

4. id task-build, title "Build", type task, parentId task-root, order 30,
   status todo, progress 0, start 2026-01-13, end 2026-01-20, durationDays 8,
   assignee "Engineering", dependsOn [{taskId:"task-design",type:"FS",lagDays:0,lagUnit:"calendar"}]

5. id task-launch, title "Launch", type milestone, parentId task-root, order 40,
   status todo, progress 0, start 2026-01-21, end 2026-01-21, durationDays 1,
   assignee "Release", dependsOn [{taskId:"task-build",type:"FS",lagDays:0,lagUnit:"calendar"}]

Requirements:
- Preserve schemaVersion "1.0.0".
- Set revision to 2 and updatedAt to the current ISO timestamp.
- Do not modify project-manager.html.
- Run the skill validator on project/project-data.json.
- Fix all validation errors and rerun the validator until it passes.
- Finish with a line containing exactly: E2E_DONE
EOF

ISOLATION_PROMPT="This is an isolated skill test. Use only the mini-pm skill. Do not use MCP, other skills, or web browsing."

(
  cd "$TEST_ROOT"
  timeout "$PI_TIMEOUT" "$PI_BIN" --print \
    --skill "$SKILL_DIR" \
    --no-skills \
    --no-mcp \
    --no-extensions \
    --no-prompt-templates \
    --no-themes \
    --no-context-files \
    --no-session \
    --tools read,bash,edit,write,ls,find,grep \
    --approve \
    --model "$PI_MODEL" \
    --thinking high \
    --append-system-prompt "$ISOLATION_PROMPT" \
    "$PROMPT"
) 2>&1 | tee "$LOG_FILE"

if [[ ! -f "$PROJECT_DIR/project-manager.html" ]]; then
  echo "E2E failed: project-manager.html missing" >&2
  exit 1
fi
if [[ ! -f "$PROJECT_DIR/project-data.json" ]]; then
  echo "E2E failed: project-data.json missing" >&2
  exit 1
fi

node "$SKILL_DIR/scripts/validate-project.mjs" "$PROJECT_DIR/project-data.json"
node "$ROOT/scripts/verify-skill-e2e.mjs" "$PROJECT_DIR" "$SKILL_DIR"

echo "E2E passed"
echo "Artifacts: $PROJECT_DIR"
echo "Pi log: $LOG_FILE"

