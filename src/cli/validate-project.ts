import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ValidationIssue } from "../types";
import { validateProjectDocument } from "../model/validate-document";

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const quiet = args.includes("--quiet");
const file = args.find((arg) => !arg.startsWith("-"));

if (!file) {
  console.error("Usage: node scripts/validate-project.mjs <project-data.json> [--json] [--quiet]");
  process.exit(1);
}

const resolvedFile = resolve(file);
let errors: ValidationIssue[] = [];
let warnings: ValidationIssue[] = [];

try {
  const raw = await readFile(resolvedFile, "utf8");
  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof SyntaxError ? `Invalid JSON: ${error.message}` : String(error);
    errors.push({ code: "read-error", message });
  }

  if (!errors.length) {
    const result = validateProjectDocument(document);
    errors = result.errors;
    warnings = result.warnings;
  }
} catch (error) {
  const message = error instanceof SyntaxError ? `Invalid JSON: ${error.message}` : String(error);
  errors.push({ code: "read-error", message });
}

report();

function report(): void {
  const result = {
    ok: errors.length === 0,
    file: resolvedFile,
    errors,
    warnings
  };

  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!quiet || !result.ok) {
    if (result.ok) console.log(`OK: ${result.file}`);
    for (const item of warnings) console.log(`WARN [${item.code}] ${item.message}`);
    for (const item of errors) console.error(`ERROR [${item.code}] ${item.message}`);
    if (errors.length) {
      console.error(`Validation failed: ${errors.length} error(s), ${warnings.length} warning(s).`);
    } else {
      console.log(`Validation passed with ${warnings.length} warning(s).`);
    }
  }

  process.exitCode = result.ok ? 0 : 1;
}
