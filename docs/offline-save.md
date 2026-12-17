# 离线读取、JSON 保存与导出

## 1. 结论先行

把项目数据放到同目录的 `project-data.json`，比“浏览器改自己的 HTML”更稳：

- HTML 应用不修改自身，避免序列化运行时 DOM、破坏脚本和样式；
- JSON 解析是浏览器原生能力，不增加解析库；
- 应用只负责读写一个数据文件，升级 HTML 时不必迁移数据；
- 浏览器仍然需要用户显式授权，不能自动发现同目录文件。

可行的主流程是：

```text
双击 HTML
  → 点击“打开数据文件”选择 project-data.json，或把 JSON 拖入窗口
  → 读取 / 解析 / 校验
  → 编辑
  → 写回同一个 JSON（Chromium，已授权）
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
| `fetch('./project-data.json')` | 失败（`TypeError: Failed to fetch`） |
| `fetch('./project-data.yaml')` | 同样失败 |
| XHR 读取同目录 JSON | 失败 |
| `<input type="file">` 读取 JSON | 可用 |
| IndexedDB | 可用 |

结论：

- **不能**用 `fetch`/XHR 自动读取同目录 JSON；
- 可以通过文件选择器、文件输入、拖放或 File System Access API 读取；
- 原生文件选择器的实际交互仍需在目标浏览器中人工验收；
- 保存回同一个文件需要 Chromium 的文件句柄和用户授权。

## 3. 三种运行模式

### 3.1 Chromium：读取并写回同一个 JSON

1. 用户点击“打开数据文件”，或把 `project-data.json` 拖入窗口；
2. 文件选择器使用 `showOpenFilePicker()`；拖放优先调用 `DataTransferItem.getAsFileSystemHandle()` 保留可写回的文件句柄；
3. 用 `handle.getFile()` 读取文本；
4. 解析、校验、渲染；
5. 保存时用 `handle.createWritable()` 写回同一个文件；
6. handle 存入 IndexedDB，下次打开可尝试恢复；
7. 每次新会话可能需要重新授权。

### 3.2 Firefox / Safari：读取后下载新副本

1. 通过拖放或 `<input type="file" accept=".json,application/json">` 读取；
2. 解析、校验、渲染；
3. 保存时把新 JSON 作为下载文件导出；
4. 用户手工替换原 JSON。

这不是就地保存，界面必须明确提示“已下载新副本”。

拖放事件由浏览器跨 Windows 和 macOS 统一处理。不要依赖系统路径或 MIME 类型：Windows 的 `.json` 文件可能报告空 MIME 类型，应以 `.json` 扩展名和实际解析校验为准。

### 3.3 零点击模式（不纳入纯浏览器方案）

如果需要打开 HTML 就自动加载、编辑后自动写回，可考虑：

- 本地 helper 进程 + 本地 HTTP 服务；
- Tauri / Electron 等桌面壳；
- 浏览器扩展；
- 用户自行启动静态服务器。

这些方案都会增加安装、启动或安全成本，不属于“双击纯 HTML”范围。

## 4. Chromium 打开 JSON

```ts
interface OpenedProject {
  handle: FileSystemFileHandle;
  text: string;
}

async function pickJson(): Promise<OpenedProject> {
  const picker = (window as unknown as {
    showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
  }).showOpenFilePicker;

  if (!picker) throw new Error("当前浏览器不支持文件句柄");

  const [handle] = await picker({
    multiple: false,
    types: [
      {
        description: "JSON",
        accept: { "application/json": [".json"] }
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

产品上应表现为“打开 HTML 时默认尝试恢复上一次 JSON”：

- 有持久权限：直接加载，用户无需操作；
- 权限为 `prompt`：显示一个显著的“授权访问数据文件”按钮；
- 权限被拒绝或 handle 失效：显示“重新选择 JSON”入口；
- 不能静默读取，也不能在页面加载时自动弹权限框。

### 4.2 选择文件夹

`showDirectoryPicker()` 可以作为可选体验：

- 用户选择项目文件夹；
- 应用在其中查找 `project-data.json`；
- 后续可为导出目录、附件预留能力。

它仍然需要用户手势和授权，不会让应用自动获得整个磁盘或同目录的访问权。

### 4.3 每次访问只授权、不重新选文件

如果用户接受“每次访问单独授权”，Chromium 可以做到“不再重新选文件”：

1. 第一次访问：用户选择一次 `project-data.json`（或选择项目文件夹）；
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

## 5. 读取与解析 JSON

```ts
function parseProjectJson(text: string): unknown {
  return JSON.parse(text);
}
```

注意：

- `JSON.parse` 是浏览器原生能力，不需要额外解析库；
- 解析后立即交给 Zod；
- 严格 JSON 不接受注释、尾随逗号和单引号；
- 对文件大小和嵌套深度做限制，避免一次性解析阻塞；
- 解析失败时显示行号附近的可读错误。

## 6. 保存回同一个 JSON

```ts
let loadedRevision = 0;

async function saveJson(handle: FileSystemFileHandle, project: ProjectDocument): Promise<void> {
  const external = JSON.parse(await (await handle.getFile()).text()) as ProjectDocument;

  if (external.revision !== loadedRevision) {
    throw new Error("JSON 已被外部修改，请先重新加载或导出本地版本");
  }

  project.revision = loadedRevision + 1;
  project.updatedAt = new Date().toISOString();

  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(project, null, 2) + "\n");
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

JSON 可能被人类或 Agent 在浏览器打开期间修改。至少做 revision 检查：

- 加载时记录 `revision`；
- 保存前重新读取 JSON；
- 文件 revision 与本地不一致时阻止覆盖；
- 提供“重新加载外部版本”与“导出本地版本”；
- 浏览器保存成功后 revision 加 1。

如果担心 revision 被手工遗漏，可再比较文件 `lastModified` 或内容 hash。浏览器不能可靠地监听文件变化；需要提供手动“重新加载”按钮。

## 7. JSON 序列化

```ts
function stringifyProject(project: ProjectDocument): string {
  return JSON.stringify(project, null, 2) + "\n";
}
```

目标：

- 2 空格缩进；
- 字段顺序稳定；
- 只写 JSON，不写 HTML；
- 写入前再次校验；
- 写入前检查 revision。

不建议把 JSON 压成一行，这会破坏人类审查和 Agent diff。

## 8. Firefox / Safari 下载回退

```ts
function downloadJson(text: string, filename = "project-data.json"): void {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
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

- 原 JSON 没有被覆盖；
- 用户需要把下载的文件替换回原位置；
- 如果浏览器支持下载目录权限，也应避免假装它是就地保存。

## 9. HTML 中的 JS/TS 能编辑、查询 JSON 吗？

可以，而且 JSON 是最直接的选择：

| 问题 | 答案 |
| --- | --- |
| 浏览器 JS 能解析 JSON 吗 | 可以，原生 `JSON.parse` |
| 浏览器 JS 能读写同目录 JSON 吗 | 需要用户选择文件/文件夹并授权；不能靠相对路径自动读写 |
| TS 能直接在浏览器运行吗 | 不能直接运行；需编译/打包成 JS |
| 能“查询” JSON 吗 | 解析成 JS 对象后使用数组/对象查询；没有内置 SQL/JSONPath |

“查询”通常指：

```ts
const doing = project.tasks.filter((task) => task.status === "doing");
const task = project.tasks.find((item) => item.id === taskId);
```

如果确实需要类似 SQL/JSONPath 的查询，可以在解析后引入查询库，但它不是 JSON 自带能力，也不应成为当前版本的依赖。

## 10. 外部编辑与文件变化

浏览器不会自动收到 JSON 文件变化通知。

- 人类/Agent 修改 JSON 后，应用需要“重新加载”才能看到；
- 可以在有 handle 的情况下轮询 `getFile().lastModified`，但不是实时可靠的文件监听；
- 外部修改与浏览器未保存修改可能冲突，必须用 revision/hash 检测；
- 不要用“最后一次写入者覆盖”作为默认策略。

## 11. 导出 CSV / Excel

CSV 和 Excel 是导出视图，不是 canonical 数据源：

- CSV：扁平 `tasks.csv`，依赖用编码列；
- Excel：`.xlsx`，包含 `Gantt`、`Project`、`Tasks`、`Dependencies`、`Field Guide`；
- 导出前校验；
- Chromium 用 `showSaveFilePicker()`，其他浏览器下载；
- 不承诺 CSV round-trip，不自动同步回 JSON。

详细列定义、公式注入和实现库见 [CSV / Excel 导出方案](./export-formats.md)。

## 12. 数据安全

建议至少做到：

1. 读取后执行 JSON 解析、schema 校验和图校验；
2. 保存前再次校验和 revision 检查；
3. 保存失败时保留内存状态；
4. 首次连接或重大迁移前提示用户备份 JSON；
5. 始终提供“导出 JSON 副本”；
6. 捕获权限、配额、磁盘和路径错误；
7. 不在 UI 中承诺“自动保存原文件”，除非当前会话确实持有权限。

## 13. 现成单文件工具 Benchmark

TiddlyWiki / Projectify 证明了“应用与内容放在同一个 HTML”可行，但它们采用内嵌数据，不是同目录 sidecar；Twproject Gantt 则只是 Gantt 组件。

本方案选择 sidecar 的原因：

- 不修改应用自身；
- 数据可独立版本控制；
- Agent 可只改 JSON；
- 应用升级与数据迁移解耦。

代价是分发、权限和文件同步比单文件复杂。

## 14. 离线验收清单

- [ ] 断网后通过 `file://` 打开 HTML；
- [ ] 通过文件输入读取 JSON；
- [ ] Chromium 通过文件选择器读取 JSON；
- [ ] 解析、schema、图校验失败时有可读错误；
- [ ] Chromium 可以写回同一个 JSON；
- [ ] 重新打开 JSON 后数据完整；
- [ ] 重新授权流程可用；
- [ ] Firefox/Safari 下载回退可用；
- [ ] revision 冲突会阻止覆盖；
- [ ] CSV 导出可用；
- [ ] Excel 导出可用；
- [ ] 无运行时外部网络请求；
- [ ] 控制台无未处理错误。

## 15. 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 用户每次会话需重新连接文件 | 体验不如单文件 | IndexedDB 保存 handle + 清晰的重连提示 |
| File System Access API 仅 Chromium | 跨浏览器体验不一致 | 文件输入 + 下载回退 |
| 不能自动读取同目录 JSON | 双击后不能零点击加载 | 明确“打开数据文件”步骤；或引入 helper |
| 外部修改无通知 | 覆盖冲突 | revision/hash + 手动重载 |
| 写入中断 | 数据损坏 | 先校验、完整写入、保留副本 |
| JSON 体积/附件 | 单文件数据过大 | 当前版本只存文本或外部路径 |
| 渲染字段 XSS | 数据注入页面 | 转义 HTML，不直接拼 `innerHTML` |
| Excel 导出库体积 | HTML 变大 | 采用 xlsx-js-style；CSV 保持零额外依赖，XLSX 承担彩色甘特图 |
| CSV 公式注入 | Excel 打开时执行公式 | 导出时转义公式样单元格 |

## 16. 若静默读写是硬需求：本地辅助进程

### 16.1 为什么换 JSON 或 YAML 都不行

JSON 和 YAML 都只是文本格式，限制在文件权限，不在解析。

实测结果：

| 文件 | `file://` 下 `fetch` 结果 |
| --- | --- |
| `project-data.json` | `TypeError: Failed to fetch` |
| `project-data.yaml` | `TypeError: Failed to fetch` |

具体限制：

1. `file://` 页面不能靠相对路径读取同目录文件；
2. 浏览器没有“按路径打开文件”的 API，也不能枚举同目录；
3. File System Access API 必须由用户手势触发选择器；
4. 写入需要文件句柄，权限可能在新会话失效；
5. 浏览器不能可靠监听外部文件变化。

所以“自动发现同目录 + 静默读写”必须由浏览器之外的本地进程持有文件权限。

### 16.2 推荐形态：Go helper + 内嵌 HTML

```text
┌─────────────────────┐      HTTP 127.0.0.1      ┌─────────────────────┐
│ 浏览器 UI            │ <──────────────────────> │ Go helper            │
│ HTML 内嵌在二进制中   │                          │ 读写 project-data.json│
└─────────────────────┘                          └─────────────────────┘
```

- Go 二进制用 `//go:embed` 把 HTML/CSS/JS 嵌入；
- 启动时定位可执行文件同目录的 `project-data.json`；
- 监听 `127.0.0.1` 随机端口，自动打开浏览器；
- 前端 `GET /api/project` 读取，`PUT /api/project` 保存；
- 服务端做 schema/图校验、原子写入和 `.bak` 备份；
- 可选 fsnotify 监听外部修改，并通过 SSE/WebSocket 通知前端；
- 只绑定 loopback，加 token 和 Origin 校验。

用户体验变成“双击应用/二进制”，不是“双击 HTML”，但能做真正的零点击自动加载和静默保存。

### 16.3 能力对比

| 需求 | 纯浏览器 HTML | 本地 Go helper |
| --- | --- | --- |
| 双击启动 | 是 | 双击二进制/应用；需分发平台版本 |
| 自动发现同目录文件 | 否 | 是 |
| 静默读取 | 否 | 是 |
| 静默写回 | 否 | 是 |
| 无需安装 | 是 | 需要二进制；macOS 可能要处理签名/Gatekeeper |
| 外部文件变化监听 | 不可靠 | fsnotify/轮询可实现 |
| 数据格式 | JSON 原生 | JSON 最省事；YAML 可做导入导出 |

### 16.4 其他选择

- Tauri / Electron：原生文件能力完整，但体积和构建成本更高；
- 本地 HTTP 服务 + 启动脚本：实现快，但需要启动脚本；
- 浏览器扩展：需安装扩展，跨浏览器差异大；
- Chrome 启动参数放宽 file 访问：不适合普通用户，也不能解决写入权限。

## 17. 为什么选择 JSON

- 浏览器原生解析，减少运行时依赖；
- 严格语法和统一工具链更适合 Agent/脚本修改；
- 树、依赖和元数据表达自然；
- 与 YAML 相比，少一层缩进/隐式类型/alias 风险；
- YAML 仍可作为可选导入/导出，不再承担 canonical 职责。

