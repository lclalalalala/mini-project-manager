#!/usr/bin/env node
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, lstat, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const scriptDir = dirname(fileURLToPath(import.meta.url));
const skillDir = resolve(scriptDir, "..");
const htmlPath = join(skillDir, "assets", "project-manager.html");
const validatorPath = join(scriptDir, "validate-project.mjs");
const MAX_BODY = 5 * 1024 * 1024;

const args = process.argv.slice(2);
let host = "127.0.0.1";
let port = 4317;
let destination = "";

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--port") {
    port = Number(args[++index]);
  } else if (arg === "--host") {
    host = args[++index] ?? host;
  } else if (arg === "--help" || arg === "-h") {
    usage(0);
  } else if (arg.startsWith("-")) {
    usage(1, `Unknown option: ${arg}`);
  } else {
    destination = arg;
  }
}

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  usage(1, "Port must be between 0 and 65535.");
}

const projectDir = resolve(process.cwd(), destination || ".");
await access(htmlPath, constants.R_OK);
await access(validatorPath, constants.R_OK);

const dirState = await stat(projectDir);
if (!dirState.isDirectory()) {
  usage(1, `Not a directory: ${projectDir}`);
}

const server = createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendJson(res, error?.status ?? 500, { error: error?.message ?? "Server error" });
  });
});

const actualPort = await listenWithFallback(server, host, port);
const projects = await discoverProjects();

console.log("Mini Project Manager server");
console.log(`Folder: ${projectDir}`);
console.log(`Projects: ${projects.length}`);
for (const project of projects) {
  console.log(`  - ${project.file} (${project.title}, revision ${project.revision})`);
}
console.log(`Open: http://${host}:${actualPort}/`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}

async function handleRequest(req, res) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/project-manager.html")) {
    const html = await readFile(htmlPath);
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": html.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(html);
    return;
  }

  if (req.method === "GET" && url.pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, { app: "mini-pm", mode: "server", apiVersion: 1 });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/projects") {
    sendJson(res, 200, { projects: await discoverProjects() });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/project") {
    const file = url.searchParams.get("file") ?? "";
    const project = await resolveProject(file);
    if (!project) {
      sendJson(res, 404, { error: "Project not found" });
      return;
    }
    const text = await readFile(project.full, "utf8");
    const document = JSON.parse(text);
    sendJson(res, 200, {
      file: project.file,
      document,
      revision: Number.isInteger(document.revision) ? document.revision : 0,
      hash: sha256(text)
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/project") {
    if (!isAllowedOrigin(req)) {
      sendJson(res, 403, { error: "Origin not allowed" });
      return;
    }
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) {
      sendJson(res, 415, { error: "Content-Type must be application/json" });
      return;
    }

    const body = await readJsonBody(req);
    if (!body || typeof body !== "object") {
      sendJson(res, 400, { error: "Invalid JSON body" });
      return;
    }
    const file = url.searchParams.get("file") ?? body.file ?? "";
    const project = await resolveProject(file);
    if (!project) {
      sendJson(res, 404, { error: "Project not found" });
      return;
    }

    const currentText = await readFile(project.full, "utf8");
    let currentDocument;
    try {
      currentDocument = JSON.parse(currentText);
    } catch {
      sendJson(res, 500, { error: "Current project JSON is invalid" });
      return;
    }
    const currentRevision = Number.isInteger(currentDocument.revision) ? currentDocument.revision : 0;
    if (typeof body.baseRevision === "number" && body.baseRevision !== currentRevision) {
      sendJson(res, 409, {
        error: "conflict",
        currentRevision,
        document: currentDocument
      });
      return;
    }

    const document = body.document;
    if (!isProjectDocument(document)) {
      sendJson(res, 422, { error: "Document is not a valid Mini Project Manager project" });
      return;
    }

    const tempPath = join(
      projectDir,
      `.mini-pm-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
    );
    try {
      await writeFile(tempPath, `${JSON.stringify(document, null, 2)}\n`, {
        encoding: "utf8",
        flag: "wx"
      });
      try {
        await execFileAsync(process.execPath, [validatorPath, tempPath, "--json"], {
          maxBuffer: 2 * 1024 * 1024
        });
      } catch (error) {
        const details = [error?.stdout, error?.stderr].filter(Boolean).join("\n").trim();
        let report = null;
        try {
          report = JSON.parse(String(error?.stdout ?? ""));
        } catch {
          report = null;
        }
        const message = Array.isArray(report?.errors) && report.errors.length
          ? report.errors.map((item) => item.message).join("; ")
          : details || "Project validation failed";
        sendJson(res, 422, { error: message, errors: report?.errors ?? [] });
        return;
      }
      await rename(tempPath, project.full);
    } finally {
      await rm(tempPath, { force: true });
    }

    const savedText = await readFile(project.full, "utf8");
    sendJson(res, 200, {
      ok: true,
      file: project.file,
      revision: Number.isInteger(document.revision) ? document.revision : currentRevision,
      hash: sha256(savedText)
    });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

async function discoverProjects() {
  const entries = await readdir(projectDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json") && !entry.name.startsWith("."))
    .map((entry) => entry.name);
  const projects = [];

  for (const file of files) {
    try {
      const text = await readFile(join(projectDir, file), "utf8");
      const document = JSON.parse(text);
      if (!isProjectDocument(document)) continue;
      projects.push({
        file,
        title: typeof document.project?.title === "string" && document.project.title.trim()
          ? document.project.title.trim()
          : file,
        revision: Number.isInteger(document.revision) ? document.revision : 0,
        updatedAt: typeof document.updatedAt === "string" ? document.updatedAt : null
      });
    } catch {
      // Ignore non-project or invalid JSON files in the folder.
    }
  }

  projects.sort((left, right) => {
    if (left.file === "project-data.json") return -1;
    if (right.file === "project-data.json") return 1;
    return left.file.localeCompare(right.file);
  });
  return projects;
}

async function resolveProject(file) {
  if (typeof file !== "string" || !file || basename(file) !== file || !file.endsWith(".json")) {
    return null;
  }
  const projects = await discoverProjects();
  if (!projects.some((project) => project.file === file)) return null;
  const full = join(projectDir, file);
  const state = await lstat(full);
  if (!state.isFile() || state.isSymbolicLink()) return null;
  return { file, full };
}

function isProjectDocument(value) {
  return Boolean(
    value
    && typeof value === "object"
    && !Array.isArray(value)
    && typeof value.schemaVersion === "string"
    && value.project
    && typeof value.project === "object"
    && !Array.isArray(value.project)
    && Array.isArray(value.tasks)
  );
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(httpError(413, "Request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(httpError(400, "Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function listenWithFallback(serverInstance, listenHost, startPort) {
  return new Promise((resolvePort, reject) => {
    let attempt = 0;
    const tryListen = (candidate) => {
      const onError = (error) => {
        serverInstance.off("listening", onListening);
        if (error?.code === "EADDRINUSE" && attempt < 20 && startPort !== 0) {
          attempt += 1;
          tryListen(startPort + attempt);
          return;
        }
        reject(error);
      };
      const onListening = () => {
        serverInstance.off("error", onError);
        const address = serverInstance.address();
        resolvePort(typeof address === "object" && address ? address.port : candidate);
      };
      serverInstance.once("error", onError);
      serverInstance.once("listening", onListening);
      serverInstance.listen(candidate, listenHost);
    };
    tryListen(startPort);
  });
}

function usage(code, message = "") {
  if (message) console.error(message);
  console.error(`
Usage:
  node scripts/serve-project.mjs [project-dir] [--port 4317] [--host 127.0.0.1]

Serves project-manager.html and discovers project JSON files in project-dir.
`.trim());
  process.exit(code);
}
