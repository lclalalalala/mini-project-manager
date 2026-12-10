import type { ZodError } from "zod";
import type { ValidationIssue } from "../types";

export class ProjectValidationError extends Error {
  readonly issues: ValidationIssue[];

  constructor(issues: ValidationIssue[]) {
    super(issues.map((issue) => issue.message).join("\n") || "项目数据校验失败");
    this.name = "ProjectValidationError";
    this.issues = issues;
  }
}

export function issuesFromZod(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    code: "schema",
    message: `${issue.path.length ? issue.path.join(".") + "：" : ""}${issue.message}`
  }));
}
