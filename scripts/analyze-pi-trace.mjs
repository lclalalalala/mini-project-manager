#!/usr/bin/env node
import { readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";

const args = process.argv.slice(2);
const traceArg = positional(args);
if (!traceArg) {
  throw new Error("Usage: node scripts/analyze-pi-trace.mjs <trace.jsonl> [--json out] [--markdown out] [--skill-dir dir] [--project-dir dir] [--strict]");
}

const tracePath = resolve(traceArg);
const jsonOut = option(args, "--json");
const markdownOut = option(args, "--markdown");
const skillDirOption = option(args, "--skill-dir");
const projectDirOption = option(args, "--project-dir");
const skillDir = skillDirOption ? resolve(skillDirOption) : null;
const projectDir = projectDirOption ? resolve(projectDirOption) : null;
const strict = args.includes("--strict");
const events = (await readFile(tracePath, "utf8"))
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  })
  .filter(Boolean);

const session = events.find((event) => event.type === "session") ?? {};
const turns = events.filter((event) => event.type === "turn_end");
const agentEnd = events.find((event) => event.type === "agent_end");
const system = agentEnd?.messages?.find((message) => message.role === "system");
const systemSections = Object.fromEntries(
  Object.entries(system?.sections ?? {}).map(([key, value]) => [
    key,
    { chars: String(value).length, estimatedTokens: estimateTokens(String(value)) }
  ])
);

const totals = {
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0
};
const calls = [];
const toolCallsById = new Map();
const toolStats = new Map();
const readStats = new Map();
const toolOutputs = [];
const timeline = [];
let validatorRuns = 0;
let readHtmlAsset = false;
let modifiedHtmlAsset = false;
let broadFilesystemSearch = false;
let initializationCompletedAt = null;
let finalText = "";

for (const event of events) {
  const timestamp = eventTimestamp(event);
  if (timestamp) timeline.push(timestamp);

  if (event.type !== "turn_end") continue;
  const message = event.message ?? {};
  const usage = message.usage ?? {};
  const input = number(usage.input);
  const output = number(usage.output);
  const reasoning = number(usage.reasoning);
  const cacheRead = number(usage.cacheRead);
  const cacheWrite = number(usage.cacheWrite);
  const totalTokens = number(usage.totalTokens);
  totals.input += input;
  totals.output += output;
  totals.reasoning += reasoning;
  totals.cacheRead += cacheRead;
  totals.cacheWrite += cacheWrite;
  totals.totalTokens += totalTokens;

  const call = {
    index: calls.length + 1,
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite,
    contextTokens: input + cacheRead,
    totalTokens,
    durationMs: number(message.durationMs),
    toolCalls: []
  };

  for (const item of message.content ?? []) {
    if (item.type !== "toolCall") continue;
    const info = {
      id: item.id,
      name: item.name,
      arguments: item.arguments ?? {},
      argsBytes: byteLength(JSON.stringify(item.arguments ?? {}))
    };
    toolCallsById.set(item.id, info);
    call.toolCalls.push({ ...info, resultBytes: 0, durationMs: 0, label: toolLabel(info) });
  }

  for (const result of event.toolResults ?? []) {
    const callInfo = toolCallsById.get(result.toolCallId) ?? {
      name: result.toolName ?? "unknown",
      arguments: {},
      argsBytes: 0
    };
    const name = result.toolName ?? callInfo.name ?? "unknown";
    const text = resultText(result);
    const bytes = byteLength(text);
    const durationMs = number(result.durationMs);
    const label = toolLabel(callInfo);
    const stats = toolStats.get(name) ?? {
      calls: 0,
      resultBytes: 0,
      estimatedTokens: 0,
      durationMs: 0,
      argsBytes: 0
    };
    stats.calls += 1;
    stats.resultBytes += bytes;
    stats.estimatedTokens = estimateTokensFromBytes(stats.resultBytes);
    stats.durationMs += durationMs;
    stats.argsBytes += callInfo.argsBytes;
    toolStats.set(name, stats);

    toolOutputs.push({
      tool: name,
      label,
      bytes,
      estimatedTokens: estimateTokensFromBytes(bytes),
      durationMs,
      isError: Boolean(result.isError)
    });

    const callEntry = call.toolCalls.find((item) => item.id === result.toolCallId);
    if (callEntry) {
      callEntry.resultBytes = bytes;
      callEntry.durationMs = durationMs;
    }

    if (name === "read") {
      const path = String(callInfo.arguments?.path ?? label);
      if (/project-manager\.html$/i.test(path)) readHtmlAsset = true;
      const read = readStats.get(path) ?? { count: 0, bytes: 0 };
      read.count += 1;
      read.bytes += bytes;
      readStats.set(path, read);
    }
    if (name === "find" || name === "grep" || name === "rg") {
      const path = String(callInfo.arguments?.path ?? "");
      if (path && isBroadSearchPath(path)) {
        broadFilesystemSearch = true;
      }
      if (
        name !== "find"
        && (
          /project-manager\.html/i.test(path)
          || mentionsHtmlContent(text)
        )
      ) {
        readHtmlAsset = true;
      }
    }
    if (name === "bash") {
      const command = String(callInfo.arguments?.command ?? "");
      const touchesHtml = /project-manager\.html/i.test(command);
      const shellReader = /\b(cat|head|tail|sed|less|more|grep|rg|awk)\b/i.test(command);
      const codeReader = /\b(node|python|python3|perl|ruby|php|deno|bun)\b[^\n]*(readFile|readFileSync|open\s*\(|fs\.|read_text)/i.test(command);
      if (
        (touchesHtml && (shellReader || codeReader))
        || (shellReader && mentionsHtmlContent(text))
      ) {
        readHtmlAsset = true;
      }
      if (touchesHtml && /(^|\s)(>|>>|tee|cp|mv|sed\s+-i)\b|\bopen\s*\([^)]*["']w["']|\bwriteFile\b/i.test(command)) {
        modifiedHtmlAsset = true;
      }
      if (bashSearchesBroadly(command)) {
        broadFilesystemSearch = true;
      }
    }
    if ((name === "write" || name === "edit") && /project-manager\.html$/i.test(label)) {
      modifiedHtmlAsset = true;
    }
    if (name === "bash" && /\bnode\b[^\n]*validate-project\.mjs/.test(String(callInfo.arguments?.command ?? ""))) {
      validatorRuns += 1;
    }
    if (
      name === "bash"
      && /\bnode\b[^\n]*init-project\.mjs\b/.test(String(callInfo.arguments?.command ?? ""))
      && !result.isError
      && /"ok":\s*true/.test(text)
    ) {
      const timestamp = typeof result.timestamp === "number"
        ? result.timestamp
        : Date.parse(String(result.timestamp ?? ""));
      if (Number.isFinite(timestamp)) initializationCompletedAt = timestamp;
    }
  }
  calls.push(call);
}

finalText = lastAssistantText(agentEnd, turns);
const repeatedReads = [...readStats.entries()]
  .filter(([, value]) => value.count > 1)
  .map(([path, value]) => ({ path, ...value }))
  .sort((left, right) => right.bytes - left.bytes);
const fileReads = [...readStats.entries()]
  .map(([path, value]) => ({ path, ...value }))
  .sort((left, right) => right.bytes - left.bytes);
const topToolOutputs = [...toolOutputs]
  .sort((left, right) => right.bytes - left.bytes)
  .slice(0, 10);
const tools = Object.fromEntries(
  [...toolStats.entries()].sort(([left], [right]) => left.localeCompare(right))
);
const durationMs = timeline.length > 1 ? Math.max(...timeline) - Math.min(...timeline) : 0;
const problems = [];
if (readHtmlAsset) problems.push("Agent read project-manager.html; it should never read the 2.4 MB HTML asset.");
if (modifiedHtmlAsset) problems.push("Agent modified project-manager.html.");
if (broadFilesystemSearch) problems.push("Agent searched the whole filesystem; skill paths should be absolute.");
if (validatorRuns === 0) problems.push("Agent did not run validate-project.mjs.");
if (!finalText.includes("E2E_DONE")) problems.push("Final answer is missing E2E_DONE.");

const hotspots = [];
if (readHtmlAsset) {
  hotspots.push({ kind: "html-read", message: "A read tool call targeted project-manager.html." });
}
if (validatorRuns > 4) {
  hotspots.push({
    kind: "validator-loop",
    message: `Validator ran ${validatorRuns} times; batch related edits and validate once per logical batch.`
  });
}
if (broadFilesystemSearch) {
  hotspots.push({
    kind: "broad-filesystem-search",
    message: "Agent searched the whole filesystem; pass absolute skill paths in the prompt."
  });
}
for (const read of repeatedReads.slice(0, 5)) {
  hotspots.push({
    kind: "repeated-read",
    message: `Read ${read.path} ${read.count} times (${read.bytes} bytes total).`,
    bytes: read.bytes,
    estimatedTokens: estimateTokensFromBytes(read.bytes)
  });
}
for (const output of topToolOutputs.slice(0, 3)) {
  if (output.bytes >= 8_000) {
    hotspots.push({
      kind: "large-tool-output",
      message: `${output.tool} produced ${output.bytes} bytes for ${output.label}.`,
      bytes: output.bytes,
      estimatedTokens: output.estimatedTokens
    });
  }
}
for (const [key, value] of Object.entries(systemSections)) {
  if (value.chars >= 1_000) {
    hotspots.push({
      kind: "system-context",
      message: `System section "${key}" is ${value.chars} chars.`,
      bytes: value.chars,
      estimatedTokens: value.estimatedTokens
    });
  }
}

const report = {
  ok: problems.length === 0,
  trace: tracePath,
  model: turns.at(-1)?.message?.model ?? null,
  provider: turns.at(-1)?.message?.provider ?? null,
  thinkingLevel: turns.at(-1)?.message?.thinkingLevel ?? null,
  startedAt: session.timestamp ?? null,
  initializationCompletedAt: initializationCompletedAt === null
    ? null
    : new Date(initializationCompletedAt).toISOString(),
  durationMs,
  modelCalls: calls.length,
  turns: calls.length,
  tokens: totals,
  firstCallInputTokens: calls[0]?.input ?? 0,
  averageInputTokens: calls.length ? Math.round(totals.input / calls.length) : 0,
  systemSections,
  tools,
  readStats: {
    files: fileReads,
    repeated: repeatedReads
  },
  flags: {
    readHtmlAsset,
    modifiedHtmlAsset,
    broadFilesystemSearch,
    validatorRuns,
    finalText
  },
  topToolOutputs,
  hotspots,
  problems,
  calls,
  fileSizes: await collectFileSizes(skillDir, projectDir)
};

if (jsonOut) await writeFile(resolve(jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
if (markdownOut) await writeFile(resolve(markdownOut), renderMarkdown(report), "utf8");
console.log(JSON.stringify(report, null, 2));

if (strict && problems.length) process.exitCode = 1;

function positional(values) {
  for (let index = 0; index < values.length; index += 1) {
    if (values[index].startsWith("-")) {
      if (["--json", "--markdown", "--skill-dir", "--project-dir"].includes(values[index])) index += 1;
      continue;
    }
    return values[index];
  }
  return null;
}

function option(values, name) {
  const index = values.indexOf(name);
  return index >= 0 ? values[index + 1] ?? null : null;
}

function number(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isBroadSearchPath(value) {
  const path = normalizeSearchPath(value);
  if (!path) return false;
  const roots = [projectDir, skillDir].filter(Boolean);
  if (roots.length) return !roots.some((root) => isWithin(root, path));
  return path === "/" || path === homedir() || /^\/(?:Users|home|root)\/[^/]+\/?$/.test(path);
}

function normalizeSearchPath(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (raw === "~") return homedir();
  if (raw.startsWith("~/")) return resolve(homedir(), raw.slice(2));
  if (!isAbsolute(raw)) return resolve(projectDir ?? process.cwd(), raw);
  return resolve(raw);
}

function isWithin(root, path) {
  const nested = relative(root, path);
  return nested === "" || (!nested.startsWith("..") && !isAbsolute(nested));
}

function mentionsHtmlContent(text) {
  return /(?:^|[\r\n\s"'`(])(?:\S*\/)?project-manager\.html:\d+(?::|\b)/im.test(String(text));
}

function bashSearchesBroadly(command) {
  const tokens = shellTokens(command);
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === "find") {
      const target = findTarget(tokens, index + 1);
      if (target && isBroadSearchPath(target)) return true;
      continue;
    }
    if (token !== "grep" && token !== "rg") continue;
    const recursive = token === "rg"
      || tokens.slice(index + 1).some((value) => value === "-R" || value === "-r" || value === "--recursive");
    if (!recursive) continue;
    const operands = tokens.slice(index + 1).filter((value) => !value.startsWith("-"));
    for (const target of operands.slice(1)) {
      if (isBroadSearchPath(target)) return true;
    }
  }
  return false;
}

function findTarget(tokens, start) {
  const optionsWithValue = new Set([
    "-name", "-iname", "-path", "-ipath", "-type", "-maxdepth", "-mindepth",
    "-newer", "-size", "-user", "-group", "-perm", "-mtime", "-atime", "-ctime"
  ]);
  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.startsWith("-")) {
      if (optionsWithValue.has(token)) index += 1;
      continue;
    }
    return token;
  }
  return null;
}

function shellTokens(command) {
  return [...String(command).matchAll(/(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/g)]
    .map((match) => match[1] ?? match[2] ?? match[3])
    .filter(Boolean);
}

function eventTimestamp(event) {
  if (typeof event.timestamp === "string") {
    const parsed = Date.parse(event.timestamp);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (typeof event.timestamp === "number") return event.timestamp;
  if (typeof event.message?.timestamp === "number") return event.message.timestamp;
  for (const result of event.toolResults ?? []) {
    if (typeof result.timestamp === "number") return result.timestamp;
  }
  return 0;
}

function resultText(result) {
  if (typeof result.structuredContent === "string") return result.structuredContent;
  if (Array.isArray(result.content)) {
    return result.content
      .map((item) => (typeof item?.text === "string" ? item.text : ""))
      .join("");
  }
  if (typeof result.content === "string") return result.content;
  return result.structuredContent ? JSON.stringify(result.structuredContent) : "";
}

function toolLabel(info) {
  const values = info.arguments ?? {};
  if (typeof values.path === "string") return values.path;
  if (typeof values.command === "string") return values.command.replace(/\s+/g, " ").slice(0, 180);
  if (typeof values.pattern === "string") return values.pattern;
  return info.name ?? "unknown";
}

function lastAssistantText(agentEnd, turns) {
  const messages = agentEnd?.messages ?? [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "assistant") {
      return messageText(messages[index].content);
    }
  }
  const last = turns.at(-1)?.message;
  return last?.role === "assistant" ? messageText(last.content) : "";
}

function messageText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((item) => (typeof item?.text === "string" ? item.text : ""))
    .join("");
}

function byteLength(value) {
  return Buffer.byteLength(String(value));
}

function estimateTokens(value) {
  return Math.ceil(byteLength(value) / 4);
}

function estimateTokensFromBytes(bytes) {
  return Math.ceil(bytes / 4);
}

async function collectFileSizes(skillDir, projectDir) {
  const entries = [];
  if (skillDir) {
    for (const relative of [
      "SKILL.md",
      "references/data-model.md",
      "assets/project-manager.html",
      "scripts/validate-project.mjs",
      "scripts/init-project.mjs"
    ]) {
      entries.push(await fileSize(join(resolve(skillDir), relative), `skill/${relative}`));
    }
  }
  if (projectDir) {
    entries.push(await fileSize(join(resolve(projectDir), "project-data.json"), "project/project-data.json"));
  }
  return Object.fromEntries(entries.filter(Boolean).map((entry) => [entry.label, entry]));
}

async function fileSize(path, label) {
  try {
    const info = await stat(path);
    return {
      label,
      bytes: info.size,
      estimatedTokens: estimateTokensFromBytes(info.size)
    };
  } catch {
    return null;
  }
}

function renderMarkdown(report) {
  const lines = [
    "# Mini PM skill E2E performance",
    "",
    `- Model: \`${report.model ?? "unknown"}\``,
    `- Thinking: \`${report.thinkingLevel ?? "unknown"}\``,
    `- Duration: \`${report.durationMs} ms\``,
    `- Model calls: \`${report.modelCalls}\``,
    `- Validator runs: \`${report.flags.validatorRuns}\``,
    `- Read HTML asset: \`${report.flags.readHtmlAsset}\``,
    `- Broad filesystem search: \`${report.flags.broadFilesystemSearch}\``,
    "",
    "## Tokens",
    "",
    "| Input | Output | Reasoning | Cache read | Total |",
    "| ---: | ---: | ---: | ---: | ---: |",
    `| ${report.tokens.input} | ${report.tokens.output} | ${report.tokens.reasoning} | ${report.tokens.cacheRead} | ${report.tokens.totalTokens} |`,
    "",
    `First call input: \`${report.firstCallInputTokens}\` tokens. Average input: \`${report.averageInputTokens}\` tokens/call.`,
    "",
    "## Calls",
    "",
    "| # | Input | Cache read | Output | Reasoning | Total | Duration | Tool calls |",
    "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ...report.calls.map((call) => `| ${call.index} | ${call.input} | ${call.cacheRead} | ${call.output} | ${call.reasoning} | ${call.totalTokens} | ${call.durationMs} ms | ${call.toolCalls.map((item) => item.name).join(", ") || "-"} |`),
    "",
    "## Tools",
    "",
    "| Tool | Calls | Result bytes | Est. tokens | Duration |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...Object.entries(report.tools).map(([name, value]) => `| ${name} | ${value.calls} | ${value.resultBytes} | ${value.estimatedTokens} | ${value.durationMs} ms |`),
    "",
    "## Top tool outputs",
    "",
    "| Tool | Target | Bytes | Est. tokens |",
    "| --- | --- | ---: | ---: |",
    ...report.topToolOutputs.map((item) => `| ${item.tool} | \`${escapeCell(item.label)}\` | ${item.bytes} | ${item.estimatedTokens} |`),
    "",
    "## File reads",
    "",
    "| Path | Reads | Bytes | Est. tokens |",
    "| --- | ---: | ---: | ---: |",
    ...report.readStats.files.map((item) => `| \`${escapeCell(item.path)}\` | ${item.count} | ${item.bytes} | ${estimateTokensFromBytes(item.bytes)} |`),
    "",
    "## Hotspots",
    "",
    ...(report.hotspots.length
      ? report.hotspots.map((item) => `- **${item.kind}**: ${item.message}`)
      : ["- None above the reporting threshold."]),
    "",
    "## Result",
    "",
    report.ok ? "OK" : report.problems.map((problem) => `- ${problem}`).join("\n")
  ];
  return `${lines.join("\n")}\n`;
}

function escapeCell(value) {
  return String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}
