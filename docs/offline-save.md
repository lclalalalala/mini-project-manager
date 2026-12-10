# 离线保存与导出

## 1. “离线”和“保存”是两件事

单 HTML 可以做到运行时完全离线，但“把修改写回同一个文件”受浏览器安全模型限制。

| 能力 | 结论 |
| --- | --- |
| 断网打开 HTML | 可满足 |
| 软件与数据在同一文件 | 可满足 |
| 静默覆盖双击打开的原文件 | 不可满足 |
| 用户授权后覆盖原文件 | Chromium 可满足 |
| Firefox/Safari 保存 | 下载新副本，用户手工替换 |

核心判断：

- 数据可以保存在同一个 HTML 中；
- 浏览器不能因为文件是本地打开的，就自动获得写权限；
- 保存必须由按钮点击等 user activation 触发；
- 不能根据 `window.location` 自动取得原 HTML 的可写 handle。

## 2. Chromium：File System Access API

建议流程：

1. 用户点击“保存”；
2. 检查 `showSaveFilePicker` 是否可用；
3. 首次保存弹出文件选择器，用户选择目标 HTML；
4. 获得 `FileSystemFileHandle`；
5. `createWritable()`；
6. 写入完整 HTML；
7. `close()` 完成提交。

```ts
let savedHandle: FileSystemFileHandle | null = null;

async function saveHtml(html: string): Promise<void> {
  if (!savedHandle) {
    const picker = (window as unknown as {
      showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
    }).showSaveFilePicker;

    if (!picker) throw new Error("当前浏览器不支持就地保存");

    savedHandle = await picker({
      suggestedName: "project-manager.html",
      types: [
        {
          description: "HTML",
          accept: { "text/html": [".html"] }
        }
      ]
    });
  }

  if (!savedHandle) throw new Error("未能获得文件写入权限");
  const writable = await savedHandle.createWritable();
  await writable.write(html);
  await writable.close();
}
```

注意：

- 当前会话内可以复用 handle，但页面刷新后不保证仍然持有权限；
- 权限可能需要重新请求；
- 用户取消 picker、权限被拒绝、磁盘写入失败都必须有可见反馈；
- 写入前必须先完成数据校验，不能把损坏数据覆盖回文件。

## 3. Firefox / Safari：下载副本

回退方案是生成新的 HTML 文件并触发下载。用户需要手工替换原文件，这不是就地覆盖。

```ts
function downloadHtml(html: string, filename = "project-manager.html"): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), {
    href: url,
    download: filename
  });
  anchor.click();
  URL.revokeObjectURL(url);
}
```

界面文案应明确说明“已下载新副本”，避免用户误以为原文件已被覆盖。

## 4. HTML 序列化

保存时只改数据区，落盘仍写完整 HTML。

```ts
function exportHtml(project: ProjectDocument): string {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  const data = clone.querySelector("#project-data");
  if (!data) throw new Error("缺少 project-data 数据块");

  data.textContent = JSON.stringify(project, null, 2).replaceAll("<", "\\u003c");
  clone.querySelector("#app")?.replaceChildren();

  return "<!doctype html>\n" + clone.outerHTML;
}
```

这是最小示意图。生产实现更建议从一份**干净的 HTML 模板**生成，而不是 clone 正在运行的 DOM。实时 DOM 可能包含：

- Gantt 生成的临时节点；
- 展开/折叠状态；
- 运行时 class 或内联样式；
- 对话框、toast 等临时 UI。

### 4.1 必须保留

- `<!doctype html>`；
- 内联 CSS；
- 内联应用脚本；
- `project-data` 数据块；
- `PROJECT_DATA_BEGIN` / `PROJECT_DATA_END` marker。

### 4.2 必须避免

- 把运行时视图状态写回；
- 让 `</script>` 出现在 JSON 字符串中；
- 写入未校验的数据；
- 在保存失败后静默清空编辑状态。

## 5. 数据安全

建议至少做到：

1. 保存前执行 schema + 图校验；
2. 保存失败时保留内存中的当前状态；
3. 首次保存或重大迁移前提示用户保留原文件；
4. 提供“导出副本”入口，即使支持就地保存；
5. 捕获权限、配额、磁盘和路径错误；
6. 不在 UI 中承诺“自动保存原文件”。

## 6. 现成单文件工具 Benchmark

### 6.1 TiddlyWiki / Projectify

TiddlyWiki 是 self-contained JavaScript Wiki，可以把应用与内容放在同一个 HTML 中。Projectify 在其上提供项目、Todo、日程和拖动能力，是“软件 + 数据同文件”的重要架构参考。

局限：

- 数据按 tiddler 分散存储，不是一个清晰、稳定的 canonical JSON block；
- 项目管理扩展生态分散，部分仓库处于归档或 fork 状态；
- Gantt 需要额外插件，难以一次满足层级、依赖、里程碑和进度。

### 6.2 Twproject Gantt

可以参考传统纯 JavaScript Gantt 的编辑交互，但它依赖 jQuery，而且只是 Gantt 组件，不是完整的三视图单 HTML 项目管理软件。

### 6.3 结论

现成工具证明“应用与数据同一 HTML”在工程上可行；但对于 Agent 友好的统一 JSON、任务树、Kanban、依赖 Gantt 与结构校验，组件化定制方案更合适。

## 7. 离线验收清单

- [ ] 构建产物只有一个 HTML；
- [ ] 断网后通过 `file://` 打开；
- [ ] 首次加载无外部网络请求；
- [ ] 任务列表、Kanban、Gantt 均能渲染；
- [ ] 可以新增、编辑、删除任务；
- [ ] 可以跨列拖动并回写 `status` / `order`；
- [ ] 可以显示里程碑和依赖；
- [ ] 非法依赖、循环和日期范围会被拒绝；
- [ ] 可以导出新 HTML；
- [ ] 导出的 HTML 重新打开后数据完整；
- [ ] Chromium 授权保存流程可用；
- [ ] Firefox/Safari 下载回退可用；
- [ ] 控制台无未处理错误。

## 8. 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| File System Access API 仅 Chromium | 跨浏览器体验不一致 | 下载回退 + 明确文案 |
| `file://` 下模块/资源加载差异 | 双击无法启动 | 构建后立即做 file smoke test |
| 运行时 DOM 被写回 | 文件膨胀、状态污染 | 从干净模板序列化 |
| 写入中断 | 数据损坏 | 先校验、写完整文件、保留副本 |
| 严格 CSP | inline 脚本被拦截 | 单独评估 hash 或放宽策略 |
| 大文件/附件 | HTML 体积失控 | MVP 只存文本或外部路径 |
| 组件许可证 | 分发合规风险 | 落地前核验 LICENSE 与发行方式 |

