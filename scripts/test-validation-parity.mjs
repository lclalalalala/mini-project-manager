#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const validator = join(root, "skill", "mini-pm", "scripts", "validate-project.mjs");
const demo = JSON.parse(await readFile(join(root, "examples", "demo-project.json"), "utf8"));
const tempDir = await mkdtemp(join(tmpdir(), "mini-pm-validation-"));
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true }
});

try {
  const { validateProjectDocument } = await server.ssrLoadModule("/src/model/validate-document.ts");
  const cases = buildCases(demo);

  for (const testCase of cases) {
    const file = join(tempDir, `${testCase.name}.json`);
    await writeFile(file, JSON.stringify(testCase.document, null, 2), "utf8");
    const cli = await runValidator(file);
    const shared = validateProjectDocument(testCase.document);

    assert.equal(cli.json?.ok, shared.ok, `${testCase.name}: ok mismatch`);
    assert.deepEqual(
      cli.json?.errors?.map((item) => item.code).sort(),
      shared.errors.map((item) => item.code).sort(),
      `${testCase.name}: error codes mismatch`
    );
    assert.deepEqual(
      cli.json?.errors?.map((item) => item.message).sort(),
      shared.errors.map((item) => item.message).sort(),
      `${testCase.name}: error messages mismatch`
    );
    assert.deepEqual(
      cli.json?.warnings?.map((item) => item.code).sort(),
      shared.warnings.map((item) => item.code).sort(),
      `${testCase.name}: warning codes mismatch`
    );
    assert.deepEqual(
      cli.json?.warnings?.map((item) => item.message).sort(),
      shared.warnings.map((item) => item.message).sort(),
      `${testCase.name}: warning messages mismatch`
    );
    assert.equal(cli.code, shared.ok ? 0 : 1, `${testCase.name}: exit code mismatch`);
  }

  const badJson = join(tempDir, "bad-json.json");
  await writeFile(badJson, "{", "utf8");
  const badJsonResult = await runValidator(badJson);
  assert.equal(badJsonResult.code, 1, "invalid JSON should fail");
  assert.equal(badJsonResult.json?.errors?.[0]?.code, "read-error", "invalid JSON should report read-error");

  const isolatedDir = await mkdtemp(join(tmpdir(), "mini-pm-validator-isolated-"));
  const isolatedValidator = join(isolatedDir, "validate-project.mjs");
  const isolatedProject = join(isolatedDir, "project-data.json");
  await copyFile(validator, isolatedValidator);
  await copyFile(join(root, "skill", "mini-pm", "examples", "minimal-project.json"), isolatedProject);
  const isolated = await runValidator(isolatedProject, isolatedValidator, isolatedDir);
  assert.equal(isolated.code, 0, "isolated validator should run without repo node_modules");

  console.log(JSON.stringify({
    ok: true,
    cases: cases.length + 2,
    validator,
    validatorBytes: (await readFile(validator)).length,
    isolatedValidator: true
  }, null, 2));
  await rm(isolatedDir, { recursive: true, force: true });
} finally {
  await server.close();
  await rm(tempDir, { recursive: true, force: true });
}

function buildCases(base) {
  return [
    {
      name: "valid-demo",
      document: structuredClone(base)
    },
    {
      name: "valid-artifact-online",
      document: mutate(base, (document) => {
        task(document, "demo-design").artifact = {
          url: "https://1drv.ms/example-design-spec",
          note: "OneDrive 设计规范"
        };
      })
    },
    {
      name: "valid-artifact-local-file",
      document: mutate(base, (document) => {
        task(document, "demo-design").artifact = {
          url: "file:///Users/example/Documents/design-spec.pdf",
          note: "本地设计稿"
        };
      })
    },
    {
      name: "valid-artifact-relative",
      document: mutate(base, (document) => {
        task(document, "demo-design").artifact = {
          url: "./artifacts/design-spec.pdf",
          note: "项目内产物"
        };
      })
    },
    {
      name: "invalid-artifact-scheme",
      document: mutate(base, (document) => {
        task(document, "demo-design").artifact = {
          url: "javascript:alert(1)",
          note: "Bad"
        };
      })
    },
    {
      name: "summary-dates",
      document: mutate(base, (document) => {
        const summary = task(document, "demo-website");
        summary.start = "2026-12-03";
        summary.end = "2026-12-24";
        summary.durationDays = 22;
      })
    },
    {
      name: "duration-mismatch",
      document: mutate(base, (document) => {
        task(document, "demo-design").durationDays = 9;
      })
    },
    {
      name: "milestone-duration",
      document: mutate(base, (document) => {
        document.tasks.push({
          id: "demo-milestone",
          title: "发布",
          type: "milestone",
          parentId: "demo-website",
          order: 90,
          status: "todo",
          progress: 0,
          start: "2026-12-24",
          end: "2026-12-24",
          durationDays: 2,
          dependsOn: []
        });
      })
    },
    {
      name: "milestone-missing-end",
      document: mutate(base, (document) => {
        document.tasks.push({
          id: "demo-milestone-missing-end",
          title: "Missing End",
          type: "milestone",
          parentId: "demo-website",
          order: 91,
          status: "todo",
          progress: 0,
          start: "2026-12-24",
          durationDays: 1,
          dependsOn: []
        });
      })
    },
    {
      name: "milestone-range",
      document: mutate(base, (document) => {
        document.tasks.push({
          id: "demo-milestone-range",
          title: "Bad Range",
          type: "milestone",
          parentId: "demo-website",
          order: 92,
          status: "todo",
          progress: 0,
          start: "2026-12-24",
          end: "2026-12-28",
          durationDays: 1,
          dependsOn: []
        });
      })
    },
    {
      name: "milestone-invalid-end",
      document: mutate(base, (document) => {
        document.tasks.push({
          id: "demo-milestone-invalid-end",
          title: "Invalid End",
          type: "milestone",
          parentId: "demo-website",
          order: 93,
          status: "todo",
          progress: 0,
          start: "2026-12-24",
          end: "2026-02-30",
          durationDays: 1,
          dependsOn: []
        });
      })
    },
    {
      name: "invalid-updated-at",
      document: mutate(base, (document) => {
        document.updatedAt = "not-a-date";
      })
    },
    {
      name: "blank-updated-at",
      document: mutate(base, (document) => {
        document.updatedAt = "   ";
      })
    },
    {
      name: "non-iso-updated-at",
      document: mutate(base, (document) => {
        document.updatedAt = "March 1, 2026";
      })
    },
    {
      name: "missing-parent",
      document: mutate(base, (document) => {
        task(document, "demo-design").parentId = "missing-parent";
      })
    },
    {
      name: "dependency-cycle",
      document: mutate(base, (document) => {
        task(document, "demo-req").dependsOn = [
          { taskId: "demo-build", type: "FS", lagDays: 0, lagUnit: "calendar" }
        ];
      })
    },
    {
      name: "self-dependency",
      document: mutate(base, (document) => {
        task(document, "demo-req").dependsOn = [
          { taskId: "demo-req", type: "FS", lagDays: 0, lagUnit: "calendar" }
        ];
      })
    },
    {
      name: "invalid-date",
      document: mutate(base, (document) => {
        const item = task(document, "demo-req");
        item.start = "2026-02-30";
        item.end = "2026-03-02";
      })
    },
    {
      name: "schema-version",
      document: mutate(base, (document) => {
        document.schemaVersion = "2.0.0";
      })
    },
    {
      name: "duplicate-id",
      document: mutate(base, (document) => {
        task(document, "demo-design").id = "demo-req";
      })
    },
    {
      name: "reserved-id",
      document: mutate(base, (document) => {
        document.tasks.push({
          id: "0",
          title: "Reserved Zero",
          type: "task",
          parentId: "demo-website",
          order: 94,
          status: "todo",
          progress: 0,
          start: "2026-12-24",
          end: "2026-12-25",
          durationDays: 2,
          dependsOn: []
        });
      })
    },
    {
      name: "unknown-field",
      document: mutate(base, (document) => {
        document.extensions = { custom: { retained: true } };
        document.tasks[0].customField = "kept";
      })
    },
    {
      name: "large-invalid-output",
      document: mutate(base, (document) => {
        document.tasks = Array.from({ length: 800 }, (_, index) => ({
          id: `bulk-${index}`,
          title: "",
          type: "task",
          parentId: null,
          order: index,
          status: "todo",
          progress: 0,
          dependsOn: []
        }));
      })
    }
  ];
}

function mutate(base, apply) {
  const document = structuredClone(base);
  apply(document);
  return document;
}

function task(document, id) {
  const found = document.tasks.find((item) => item.id === id);
  if (!found) throw new Error(`Missing fixture task: ${id}`);
  return found;
}

function runValidator(file, validatorPath = validator, cwd = root) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [validatorPath, file, "--json"], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      let json = null;
      try {
        json = JSON.parse(stdout);
      } catch {
        // The caller only needs the exit code for malformed output assertions.
      }
      resolvePromise({ code, json, stdout, stderr });
    });
  });
}
