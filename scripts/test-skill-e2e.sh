#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKILL_DIR="${1:-$ROOT/skill/mini-pm}"
PI_BIN="${PI_BIN:-pi}"
PI_MODEL="${PI_MODEL:-workbuddy/hy4flash-free}"
PI_THINKING="${PI_THINKING:-high}"
PI_TIMEOUT="${PI_TIMEOUT:-600}"

if [[ "${ALLOW_REMOTE_SKILL_TEST:-}" != "1" ]]; then
  echo "Refusing to run: this test gives a remote model shell access to your user account." >&2
  echo "Run it only in a disposable environment with:" >&2
  echo "  ALLOW_REMOTE_SKILL_TEST=1 npm run skill:test" >&2
  exit 2
fi

hash_file() {
  shasum -a 256 "$1" | awk '{print $1}'
}

verify_unchanged() {
  local label="$1"
  local path="$2"
  local expected="$3"
  local actual
  actual="$(hash_file "$path")"
  if [[ "$actual" != "$expected" ]]; then
    echo "Refusing to continue: $label was modified during the agent run." >&2
    exit 1
  fi
}

if [[ "$SKILL_DIR" != /* ]]; then
  SKILL_DIR="$ROOT/$SKILL_DIR"
fi
if [[ ! -f "$SKILL_DIR/SKILL.md" ]]; then
  echo "Missing skill: $SKILL_DIR" >&2
  exit 1
fi
SKILL_DIR="$(cd "$SKILL_DIR" && pwd)"
if [[ ! -x "$PI_BIN" ]] && ! command -v "$PI_BIN" >/dev/null 2>&1; then
  echo "pi command not found: $PI_BIN" >&2
  exit 1
fi

TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/mini-pm-skill-e2e.XXXXXX")"
PROJECT_DIR="$TEST_ROOT/project"
TRACE_FILE="$TEST_ROOT/pi-trace.jsonl"
PI_STDERR="$TEST_ROOT/pi-stderr.log"
PERF_JSON="$TEST_ROOT/performance.json"
PERF_MD="$TEST_ROOT/performance.md"
E2E_STARTED_AT="$(node -p 'new Date().toISOString()')"
export E2E_STARTED_AT
EXPECTED_INIT_SHA="$(hash_file "$SKILL_DIR/scripts/init-project.mjs")"
EXPECTED_VALIDATOR_SHA="$(hash_file "$SKILL_DIR/scripts/validate-project.mjs")"
EXPECTED_SKILL_MD_SHA="$(hash_file "$SKILL_DIR/SKILL.md")"
EXPECTED_DATA_MODEL_SHA="$(hash_file "$SKILL_DIR/references/data-model.md")"
EXPECTED_EXAMPLE_SHA="$(hash_file "$SKILL_DIR/examples/minimal-project.json")"
EXPECTED_VERIFIER_SHA="$(hash_file "$ROOT/scripts/verify-skill-e2e.mjs")"
EXPECTED_ANALYZER_SHA="$(hash_file "$ROOT/scripts/analyze-pi-trace.mjs")"
EXPECTED_HARNESS_SHA="$(hash_file "$ROOT/scripts/test-skill-e2e.sh")"
EXPECTED_SKILL_HTML_SHA="$(hash_file "$SKILL_DIR/assets/project-manager.html")"
export E2E_SKILL_HTML_SHA="$EXPECTED_SKILL_HTML_SHA"

echo "TEST_ROOT=$TEST_ROOT"
echo "SKILL_DIR=$SKILL_DIR"
echo "PI_MODEL=$PI_MODEL"
echo "PI_THINKING=$PI_THINKING"

mkdir -p "$PROJECT_DIR"

PROMPT=$(cat <<EOF
You are running an isolated functional and performance test for the mini-pm skill.

Rules:
- Use ONLY the mini-pm skill loaded from: $SKILL_DIR
- Do not use MCP, other skills, web browsing, a browser, Playwright, or files outside the skill and current test directory.
- Work in the current directory. It is empty; initialize Mini Project Manager here.
- Do NOT modify project-manager.html after initialization.
- Actually read and edit files, run commands, and validate; do not just describe.

Task:
1. Initialize Mini Project Manager in the current folder with project title
   "Website Launch" using the skill's init script.

2. Add root summary task-root: title "Website Launch", type summary,
   parentId null, order 10, status doing, progress 0, assignee "Program".

3. Add summary task-discovery: title "Discovery", type summary,
   parentId task-root, order 20, status doing, progress 0,
   assignee "Research Lead".

4. Add task-research under task-discovery, order 10:
   title "Research", type task, status done, progress 100,
   start 2026-01-05, end 2026-01-07, durationDays 3, assignee "Research",
   dependsOn [].

5. Add task-requirements under task-discovery, order 20:
   title "Requirements", type task, status todo, progress 0,
   start 2026-01-08, end 2026-01-09, durationDays 2, assignee "Product",
   dependsOn [{taskId:"task-research",type:"FS",lagDays:0,lagUnit:"calendar"}].

6. Add task-design under task-root, order 30:
   title "Design", type task, status doing, progress 60,
   start 2026-01-12, end 2026-01-16, durationDays 5, assignee "Design Team",
   artifact {url:"https://example.com/design-spec", note:"Design specification"},
   dependsOn [{taskId:"task-requirements",type:"FS",lagDays:0,lagUnit:"calendar"}].

7. Add summary task-build: title "Build", type summary,
   parentId task-root, order 40, status doing, progress 0,
   assignee "Engineering".

8. Add task-frontend under task-build, order 10:
   title "Frontend", type task, status doing, progress 25,
   start 2026-01-19, end 2026-01-30, durationDays 12,
   assignee "Frontend Team",
   dependsOn [{taskId:"task-design",type:"FS",lagDays:0,lagUnit:"calendar"}].

9. Add task-backend under task-build, order 20:
   title "Backend", type task, status blocked, progress 40,
   start 2026-01-19, end 2026-01-28, durationDays 10,
   assignee "Backend Team",
   dependsOn [{taskId:"task-design",type:"FS",lagDays:0,lagUnit:"calendar"}].

10. Add milestone task-launch under task-root, order 60:
    title "Launch", type milestone, status todo, progress 0,
    start 2026-02-02, end 2026-02-02, durationDays 1,
    assignee "Release",
    dependsOn frontend and backend with FS:
    [{taskId:"task-frontend",type:"FS",lagDays:0,lagUnit:"calendar"},
     {taskId:"task-backend",type:"FS",lagDays:0,lagUnit:"calendar"}].

11. Add temporary summary task-spike under task-build, order 30:
    title "Spike", type summary, status todo, progress 0.
    Add task-spike-child under task-spike, order 10:
    title "Spike Child", type task, status todo, progress 0,
    start 2026-01-20, end 2026-01-21, durationDays 2,
    assignee "Lab",
    dependsOn [{taskId:"task-design",type:"FS",lagDays:0,lagUnit:"calendar"}].
    Add a temporary dependency from task-frontend to task-spike-child with FS.

12. Modify existing tasks:
    - task-requirements: progress 100, status done, assignee "Product Team".
    - task-frontend: progress 50, assignee "Web Team".
    - task-backend: reschedule to start 2026-01-20, end 2026-01-29,
      durationDays 10.
    - task-build: assignee "Engineering Team".

13. Modify the milestone task-launch:
    title "Public Launch", start 2026-02-05, end 2026-02-05,
    assignee "Release Manager", keep durationDays 1.

14. Delete task-spike. Apply the skill's cascade rule so task-spike,
    task-spike-child, and every dependency reference to either task are removed.
    task-frontend must still depend on task-design.

15. Set order among root children: task-discovery 20, task-design 30,
    task-build 40, task-launch 50 (task-root stays 10).

16. Increment revision and refresh updatedAt.

17. Run the skill validator on project-data.json. Fix every error and rerun
    until it exits with 0.

Finish with a line containing exactly: E2E_DONE
EOF
)

ISOLATION_PROMPT="This is an isolated skill test. Use only the mini-pm skill. Do not use MCP, other skills, a browser, or web browsing."

set +e
(
  cd "$PROJECT_DIR"
  timeout "$PI_TIMEOUT" "$PI_BIN" --print --mode json \
    --skill "$SKILL_DIR" \
    --no-skills \
    --no-mcp \
    --no-extensions \
    --no-prompt-templates \
    --no-themes \
    --no-context-files \
    --no-session \
    --tools read,bash,edit,write,ls,find,grep \
    --no-approve \
    --model "$PI_MODEL" \
    --thinking "$PI_THINKING" \
    --append-system-prompt "$ISOLATION_PROMPT" \
    "$PROMPT"
) >"$TRACE_FILE" 2>"$PI_STDERR"
PI_STATUS=$?
set -e

if [[ "$PI_STATUS" -ne 0 ]]; then
  echo "Pi exited with status $PI_STATUS" >&2
  cat "$PI_STDERR" >&2
  exit 1
fi

verify_unchanged "init-project.mjs" "$SKILL_DIR/scripts/init-project.mjs" "$EXPECTED_INIT_SHA"
verify_unchanged "validate-project.mjs" "$SKILL_DIR/scripts/validate-project.mjs" "$EXPECTED_VALIDATOR_SHA"
verify_unchanged "SKILL.md" "$SKILL_DIR/SKILL.md" "$EXPECTED_SKILL_MD_SHA"
verify_unchanged "data-model.md" "$SKILL_DIR/references/data-model.md" "$EXPECTED_DATA_MODEL_SHA"
verify_unchanged "minimal-project.json" "$SKILL_DIR/examples/minimal-project.json" "$EXPECTED_EXAMPLE_SHA"
verify_unchanged "verify-skill-e2e.mjs" "$ROOT/scripts/verify-skill-e2e.mjs" "$EXPECTED_VERIFIER_SHA"
verify_unchanged "analyze-pi-trace.mjs" "$ROOT/scripts/analyze-pi-trace.mjs" "$EXPECTED_ANALYZER_SHA"
verify_unchanged "test-skill-e2e.sh" "$ROOT/scripts/test-skill-e2e.sh" "$EXPECTED_HARNESS_SHA"
verify_unchanged "project-manager.html asset" "$SKILL_DIR/assets/project-manager.html" "$EXPECTED_SKILL_HTML_SHA"

VALIDATE_STATUS=0
if ! node "$SKILL_DIR/scripts/validate-project.mjs" "$PROJECT_DIR/project-data.json"; then
  VALIDATE_STATUS=1
fi

ANALYZE_STATUS=0
if ! node "$ROOT/scripts/analyze-pi-trace.mjs" "$TRACE_FILE" \
  --skill-dir "$SKILL_DIR" \
  --project-dir "$PROJECT_DIR" \
  --json "$PERF_JSON" \
  --markdown "$PERF_MD" \
  --strict >"$TEST_ROOT/performance.stdout.log"; then
  ANALYZE_STATUS=1
fi

E2E_INIT_AT="$(node -e '
const report = require(process.argv[1]);
process.stdout.write(report.initializationCompletedAt ?? "");
' "$PERF_JSON" 2>/dev/null || true)"
export E2E_INIT_AT

VERIFY_STATUS=0
if ! node "$ROOT/scripts/verify-skill-e2e.mjs" "$PROJECT_DIR" "$SKILL_DIR"; then
  VERIFY_STATUS=1
fi

echo
echo "--- performance ---"
cat "$PERF_MD"

if [[ -n "${REPORT_DIR:-}" ]]; then
  mkdir -p "$REPORT_DIR"
  cp "$PERF_JSON" "$REPORT_DIR/skill-e2e-latest.json"
  cp "$PERF_MD" "$REPORT_DIR/skill-e2e-latest.md"
  echo "Performance report copied to $REPORT_DIR"
fi

if [[ "$VALIDATE_STATUS" -ne 0 || "$ANALYZE_STATUS" -ne 0 || "$VERIFY_STATUS" -ne 0 ]]; then
  echo "E2E failed (validator=$VALIDATE_STATUS analyzer=$ANALYZE_STATUS verifier=$VERIFY_STATUS)" >&2
  echo "Pi trace: $TRACE_FILE" >&2
  echo "Pi stderr: $PI_STDERR" >&2
  exit 1
fi

echo "E2E passed"
echo "Artifacts: $PROJECT_DIR"
echo "Pi trace: $TRACE_FILE"
echo "Performance: $PERF_JSON"
