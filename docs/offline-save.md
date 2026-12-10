# 离线读取、YAML 保存与导出

## 1. 结论先行

把项目数据放到同目录的 `project-data.yaml`，比“浏览器改自己的 HTML”更稳：

- HTML 应用不修改自身，避免序列化运行时 DOM、破坏脚本和样式；
- YAML 更适合人类和 Agent 阅读、编辑、diff；
- 应用只负责读写一个数据文件，升级 HTML 时不必迁移数据；
- 浏览器仍然需要用户显式授权，不能自动发现同目录文件。

可行的主流程是：

```text
双击 HTML
  → 点击“打开数据文件”
  → 选择同目录 project-data.yaml
  → 读取 / 解析 / 校验
  → 编辑
  → 写回同一个 YAML（Chromium，已授权）
```

如果用户希望“双击后完全零点击自动加载、自动保存”，纯浏览器方案做不到；需要本地服务、桌面壳或浏览器扩展作为辅助。

## 2. 实测边界

在 macOS Chromium headless、`file://` 页面下实测：

| 能力 | 结果 |
| --- | --- |
| `isSecureContext` | `true` |
| `showOpenFilePicker` | 存在 |
| `showSaveFilePicker` | 存在 |
| `showDirectoryPicker` | 存在 |
| `fetch('./project-data.yaml')` | 失败（`TypeError: Failed to fetch`） |
| XHR 读取同目录 YAML | 失败 |
| `<input type="file">` 读取 YAML | 可用 |
| IndexedDB | 可用 |

结论：

- **不能**用 `fetch`/XHR 自动读取同目录 YAML；
- 可以通过文件选择器、文件输入或 File System Access API 读取；
- 原生文件选择器的实际交互仍需在目标浏览器中人工验收；
- 保存回同一个文件需要 Chromium 的文件句柄和用户授权。

## 3. 三种运行模式

### 3.1 Chromium：读取并写回同一个 YAML

1. 用户点击“打开数据文件”；
2. 调用 `showOpenFilePicker()` 选择 `project-data.yaml`；
3. 用 `handle.getFile()` 读取文本；
4. 解析、校验、渲染；
5. 保存时用 `handle.createWritable()` 写回同一个文件；
6. handle 存入 IndexedDB，下次打开可尝试恢复；
7. 每次新会话可能需要重新授权。

### 3.2 Firefox / Safari：读取后下载新副本

1. 用 `<input type="file" accept=".yaml,.yml">` 读取；
2. 解析、校验、渲染；
3. 保存时把新 YAML 作为下载文件导出；
4. 用户手工替换原 YAML。

这不是就地保存，界面必须明确提示“已下载新副本”。

### 3.3 零点击模式（不纳入纯浏览器 MVP）

如果需要打开 HTML 就自动加载、编辑后自动写回，可考虑：

- 本地 helper 进程 + 本地 HTTP 服务；
- Tauri / Electron 等桌面壳；
- 浏览器扩展；
- 用户自行启动静态服务器。

这些方案都会增加安装、启动或安全成本，不属于“双击纯 HTML”范围。

## 4. Chromium 打开 YAML

```ts
interface OpenedProject {
  handle: FileSystemFileHandle;
  text: string;
}

async function pickYaml(): Promise<OpenedProject> {
  const picker = (window as unknown as {
    showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
  }).showOpenFilePicker;

  if (!picker) throw new Error("当前浏览器不支持文件句柄");

  const [handle] = await picker({
    multiple: false,
    types: [
      {
        description: "YAML",
        accept: { "application/yaml": [".yaml", ".yml"] }
      }
    ]
  });

  const file = await handle.getFile();
  return { handle, text: await file.text() };
}
```

### 4.1 恢复上次的 handle

可以把 `FileSystemFileHandle` 存入 IndexedDB。页面重新打开后：

1. 从 IndexedDB 取出 handle；
2. `queryPermission({ mode: "readwrite" })`；
3. 如果已是 `granted`，直接读取；
4. 否则显示“重新连接数据文件”按钮；
5. 在用户点击后调用 `requestPermission()`，或重新打开 picker。

不要在没有 user activation 的情况下自动弹出 picker，也不要把“handle 存在”当成“权限一定仍然有效”。

### 4.2 选择文件夹

`showDirectoryPicker()` 可以作为可选体验：

- 用户选择项目文件夹；
- 应用在其中查找 `project-data.yaml`；
- 后续可为附件、导出目录预留能力。

它仍然需要用户手势和授权，不会让应用自动获得整个磁盘或同目录的访问权。

### 4.3 每次访问只授权、不重新选文件

如果用户接受“每次访问单独授权”，Chromium 可以做到“不再重新选文件”：

1. 第一次访问：用户选择一次 `project-data.yaml`（或选择项目文件夹）；
2. 应用把 handle 存入 IndexedDB；
3. 下次访问：从 IndexedDB 取出 handle；
4. 用户点击“授权访问数据文件”；
5. 调用 `requestPermission({ mode: "readwrite" })`；
6. 浏览器弹出权限提示，用户选择“仅本次允许”或“每次访问都允许”；
7. 授权后自动读取；本次会话内的保存可以静默写回。

```ts
const permission = await handle.queryPermission({ mode: "readwrite" });

if (permission !== "granted") {
  const result = await handle.requestPermission({ mode: "readwrite" });
  if (result !== "granted") throw new Error("未获得数据文件权限");
}
```

关键限制：

- `requestPermission()` 必须由用户手势（点击/按键）触发，不能在页面加载时自动弹窗；
- Chrome 120+ 的提示会提供“Allow on every visit”（每次访问都允许），用户主动选择后可获得持久权限；
- 如果用户选择“Allow this time”（仅本次允许），下次会话仍需一次授权；
- 不能用 `navigator.permissions.request('filesystem')` 申请宽泛的文件系统权限；
- 普通网页的设置页没有“预授权整个磁盘”入口；
- 企业策略 `FileSystemReadAskForUrls` / `FileSystemWriteAskForUrls` 也只控制“是否允许询问”，不是静默授权。

`file://` 的额外注意：

- Chromium 中 `file://` 页面的 IndexedDB 可用，且实测会按 `file://` 共享存储；
- 文件 handle 能否跨浏览器重启复用，取决于 Chrome 版本和 `file://` 权限实现，必须在目标版本实测；
- 如果 handle 失效，退回“重新选择文件”即可，不应阻断应用。

## 5. 读取与解析 YAML

```ts
import { parse } from "yaml";

function parseProjectYaml(text: string): unknown {
  return parse(text, {
    schema: "core"
  });
}
```

注意：

- 解析后先转换为普通对象，再交给 Zod；
- 不使用 YAML 库返回的节点对象或隐式 Date；
- 日期、版本号在 YAML 中加引号；
- 对重复 key、Tab 缩进、超深嵌套和 alias 数量做限制；
- 解析失败时显示行号附近的可读错误。

## 6. 保存回同一个 YAML

```ts
let loadedRevision = 0;

async function saveYaml(handle: FileSystemFileHandle, project: ProjectDocument): Promise<void> {
  const external = parse(await (await handle.getFile()).text(), { schema: "core" }) as ProjectDocument;

  if (external.revision !== loadedRevision) {
    throw new Error("YAML 已被外部修改，请先重新加载或导出本地版本");
  }

  project.revision = loadedRevision + 1;
  project.updatedAt = new Date().toISOString();

  const writable = await handle.createWritable();
  await writable.write(stringifyProject(project));
  await writable.close();

  loadedRevision = project.revision;
}
```

### 6.1 自动保存

- 编辑后 debounce 500—1000ms；
- 写入串行化，避免并发 `createWritable()`；
- 保存中显示“保存中”，成功后显示“已保存”；
- 失败时保留内存状态，显示“需要重新授权/保存失败”；
- 不建议在用户完全不知情的情况下持续覆盖外部文件。

### 6.2 冲突检测

YAML 可能被人类或 Agent 在浏览器打开期间修改。至少做 revision 检查：

- 加载时记录 `revision`；
- 保存前重新读取 YAML；
- 文件 revision 与本地不一致时阻止覆盖；
- 提供“重新加载外部版本”与“导出本地版本”；
- 浏览器保存成功后 revision 加 1。

如果担心 revision 被手工遗漏，可再比较文件 `lastModified` 或内容 hash。浏览器不能可靠地监听文件变化；需要提供手动“重新加载”按钮。

## 7. YAML 序列化

```ts
import { stringify } from "yaml";

function stringifyProject(project: ProjectDocument): string {
  return stringify(project, {
    lineWidth: 0,
    defaultStringType: "QUOTE_DOUBLE",
    defaultKeyType: "PLAIN"
  });
}
```

目标：

- 2 空格缩进；
- 字段顺序稳定；
- 版本、日期、时间加引号；
- 保留文件末尾换行；
- 只写 YAML，不写 HTML；
- 写入前再次校验。

### 7.1 注释与格式

`parse` + `stringify` 会规范化 YAML，通常**不保留注释和原始排版**。

如果注释必须保留：

- 使用 `yaml` 的 `parseDocument` / Document API；
- 只修改对应节点，而不是重建整个文档；
- 为注释保留策略写测试。

如果 MVP 选择简化实现，应在界面或文档中明确说明“浏览器保存后 YAML 会被规范化，注释可能丢失”。

### 7.2 锚点与别名

- canonical 数据不使用锚点、别名和 merge key；
- 外部 YAML 如包含这些语法，先在解析层展开或拒绝；
- 限制 alias 数量，避免异常文件造成资源耗尽。

## 8. Firefox / Safari 下载回退

```ts
function downloadYaml(text: string, filename = "project-data.yaml"): void {
  const blob = new Blob([text], { type: "application/yaml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), {
    href: url,
    download: filename
  });
  anchor.click();
  URL.revokeObjectURL(url);
}
```

界面文案应说明：

- 原 YAML 没有被覆盖；
- 用户需要把下载的文件替换回原位置；
- 如果浏览器支持下载目录权限，也应避免假装它是就地保存。

## 9. HTML 中的 JS/TS 能编辑、查询 YAML 吗？

可以，但需要区分三件事：

| 问题 | 答案 |
| --- | --- |
| 浏览器 JS 能解析 YAML 吗 | 可以，使用 `yaml` 或 `js-yaml` |
| 浏览器 JS 能读写同目录 YAML 吗 | 需要用户选择文件/文件夹并授权；不能靠相对路径自动读写 |
| TS 能直接在浏览器运行吗 | 不能直接运行；需编译/打包成 JS |
| 能“查询” YAML 吗 | 解析成 JS 对象后使用数组/对象查询；没有内置 YAML 查询语言 |

“查询”通常指：

```ts
const doing = project.tasks.filter((task) => task.status === "doing");
const task = project.tasks.find((item) => item.id === taskId);
```

如果确实需要类似 SQL/JSONPath 的查询，可以在解析后引入查询库，但它不是 YAML 自带能力，也不应成为 MVP 的依赖。

## 10. 外部编辑与文件变化

浏览器不会自动收到 YAML 文件变化通知。

- 人类/Agent 修改 YAML 后，应用需要“重新加载”才能看到；
- 可以在有 handle 的情况下轮询 `getFile().lastModified`，但不是实时可靠的文件监听；
- 外部修改与浏览器未保存修改可能冲突，必须用 revision/hash 检测；
- 不要用“最后一次写入者覆盖”作为默认策略。

## 11. 数据安全

建议至少做到：

1. 读取后执行 YAML 解析、schema 校验和图校验；
2. 保存前再次校验和 revision 检查；
3. 保存失败时保留内存状态；
4. 首次连接或重大迁移前提示用户备份 YAML；
5. 始终提供“导出 YAML 副本”；
6. 捕获权限、配额、磁盘和路径错误；
7. 不在 UI 中承诺“自动保存原文件”，除非当前会话确实持有权限。

## 12. 现成单文件工具 Benchmark

TiddlyWiki / Projectify 证明了“应用与内容放在同一个 HTML”可行，但它们采用内嵌数据，不是同目录 sidecar；Twproject Gantt 则只是 Gantt 组件。

本方案选择 sidecar 的原因：

- 不修改应用自身；
- 数据可独立版本控制；
- Agent 可只改 YAML；
- 应用升级与数据迁移解耦。

代价是分发、权限和文件同步比单文件复杂。

## 13. 离线验收清单

- [ ] 断网后通过 `file://` 打开 HTML；
- [ ] 通过文件输入读取 YAML；
- [ ] Chromium 通过文件选择器读取 YAML；
- [ ] 解析、schema、图校验失败时有可读错误；
- [ ] Chromium 可以写回同一个 YAML；
- [ ] 重新打开 YAML 后数据完整；
- [ ] 重新授权流程可用；
- [ ] Firefox/Safari 下载回退可用；
- [ ] revision 冲突会阻止覆盖；
- [ ] YAML 注释/格式策略已明确；
- [ ] 无运行时外部网络请求；
- [ ] 控制台无未处理错误。

## 14. 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 用户每次会话需重新连接文件 | 体验不如单文件 | IndexedDB 保存 handle + 清晰的重连提示 |
| File System Access API 仅 Chromium | 跨浏览器体验不一致 | 文件输入 + 下载回退 |
| 不能自动读取同目录 YAML | 双击后不能零点击加载 | 明确“打开数据文件”步骤；或引入 helper |
| YAML 注释/格式丢失 | 人类编辑体验下降 | Document API 或明确规范化策略 |
| YAML 类型推断 | 日期/版本被错误转换 | 引号 + core schema + Zod |
| 外部修改无通知 | 覆盖冲突 | revision/hash + 手动重载 |
| 写入中断 | 数据损坏 | 先校验、完整写入、保留副本 |
| 大文件/附件 | HTML/YAML 体积失控 | MVP 只存文本或外部路径 |
| 渲染字段 XSS | 数据注入页面 | 转义 HTML，不直接拼 `innerHTML` |

## 15. 为什么换成 JSON 也不能自动发现/静默读写

JSON 和 YAML 都只是文本格式。限制不在解析，而在浏览器是否被允许访问文件。

实测结果：

| 文件 | `file://` 下 `fetch('./data.json')` / `fetch('./data.yaml')` |
| --- | --- |
| `data.json` | `TypeError: Failed to fetch` |
| `data.yaml` | `TypeError: Failed to fetch` |

具体限制：

1. `file://` 页面没有可用于同目录文件的普通 HTTP 源，脚本不能靠相对路径读取兄弟文件；
2. 浏览器没有“给我这个路径的文件”这种 API，页面不能按路径打开 `data.json`；
3. File System Access API 必须由用户手势触发选择器，不能静默取得文件句柄；
4. 写入需要文件句柄；即使句柄存在，权限也可能在刷新或新会话后失效；
5. 浏览器不能可靠地监听外部文件变化，也不能枚举同目录文件。

所以：

- **纯浏览器 + JSON**：仍然不能自动发现、静默读取或静默写回；
- **纯浏览器 + YAML**：同样不能；
- JSON 的收益只是解析更简单、类型更少歧义，不会改变权限模型。

如果采用本地辅助进程，JSON 是很好的 canonical 格式：

| 维度 | JSON | YAML |
| --- | --- | --- |
| 浏览器解析 | 原生 `JSON.parse` | 需要额外解析库 |
| Go 解析 | 标准库 `encoding/json` | 需要 `yaml.v3` |
| 注释 | 不支持 | 支持 |
| 人类可读性 | 良好（2 空格缩进） | 更好，适合多行文本 |
| 类型歧义 | 少 | 日期/布尔/版本号需要引号 |
| 自动保存/覆盖 | 简单 | 需额外考虑注释和格式保留 |

因此：**如果目标改为本地 helper，推荐 canonical JSON；YAML 可作为导入/导出格式。**

## 16. 若静默读写是硬需求：本地辅助进程

纯浏览器做不到“自动发现同目录 + 静默读写”。要满足这个目标，必须让浏览器之外的一个本地进程持有文件权限。

推荐形态：

```text
┌─────────────────────┐      HTTP 127.0.0.1      ┌─────────────────────┐
│ 浏览器 UI            │ <──────────────────────> │ Go helper            │
│ HTML 内嵌在二进制中   │                          │ 读写 data.json       │
└─────────────────────┘                          └─────────────────────┘
```

### 16.1 运行方式

- 做一个 Go 二进制，用 `//go:embed` 把 HTML/CSS/JS 嵌入；
- 启动时定位可执行文件所在目录，读取/创建同目录 `data.json`；
- 监听 `127.0.0.1` 的随机端口，自动打开浏览器；
- 前端通过 `GET /api/project` 读取，通过 `PUT /api/project` 保存；
- 服务端做 schema/图校验、原子写入（临时文件 + rename）和 `.bak` 备份；
- 可选：用 fsnotify 监听 `data.json`，外部修改后通过 SSE/WebSocket 通知前端；
- 只绑定 loopback，加随机 token 和 Origin 校验，避免本机其他页面调用。

用户体验变成：**双击应用/二进制，而不是双击 HTML**。自动发现和静默保存都能实现，但不再是“纯 HTML 文件”。

### 16.2 能力对比

| 需求 | 纯浏览器 HTML | 本地 Go helper |
| --- | --- | --- |
| 双击启动 | 是 | 双击二进制/应用；需分发对应平台版本 |
| 自动发现同目录文件 | 否 | 是 |
| 静默读取 | 否 | 是 |
| 静默写回 | 否 | 是 |
| 无需安装 | 是 | 需要二进制；macOS 可能要处理签名/Gatekeeper |
| 外部文件变化监听 | 不可靠 | fsnotify/轮询可实现 |
| 数据格式 | JSON/YAML 都受限 | JSON 最省事，YAML 可做导入导出 |

### 16.3 其他选择

- **Tauri / Electron**：原生文件能力更完整，但体积、构建和分发成本更高；
- **本地 HTTP 服务 + 启动脚本**：实现快，但用户需要启动脚本或常驻进程；
- **浏览器扩展**：可申请文件访问权限，但需要安装扩展，跨浏览器差异大；
- **Chrome 启动参数放宽 file 访问**：不适合普通用户，也不能解决写入权限。

结论：如果“自动发现 + 静默读写”是硬需求，应把产品定义从“纯 HTML”改为“本地 helper + 浏览器 UI”。JSON 可以放心使用；YAML 则更适合作为人类友好的导入/导出格式。

