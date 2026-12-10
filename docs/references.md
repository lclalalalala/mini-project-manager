# 参考资料

本页整理自 2026-12-10 的预研文档《完全离线、单 HTML 项目管理工具：组件选型与 MVP 蓝图》。落地时已核验实际 npm 包版本与许可证：

- `dhtmlx-gantt@10.1.1`：MIT；
- `sortablejs@1.15.7`：MIT；
- `xlsx-js-style@1.2.0`（SheetJS CE + cell styles）：Apache-2.0；
- `zod@4.6.7`：MIT。

| 主题 | 官方来源 |
| --- | --- |
| DHTMLX Gantt | [文档](https://docs.dhtmlx.com/gantt/) · [GitHub](https://github.com/DHTMLX/gantt) |
| SVAR Svelte Gantt | [文档](https://docs.svar.dev/svelte/gantt/overview/) |
| Frappe Gantt | [GitHub](https://github.com/frappe/gantt) |
| SortableJS | [GitHub](https://github.com/SortableJS/Sortable) |
| Tabulator | [文档](https://tabulator.info/docs/) |
| Zod | [文档](https://zod.dev/) · [GitHub](https://github.com/colinhacks/zod) |
| Vite SingleFile | [GitHub](https://github.com/richardtallent/vite-plugin-singlefile) |
| File System Access API | [MDN](https://developer.mozilla.org/docs/Web/API/File_System_API) |
| File System Access 持久权限 | [Chrome for Developers](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api) |
| `FileSystemHandle.requestPermission()` | [MDN](https://developer.mozilla.org/docs/Web/API/FileSystemHandle/requestPermission) |
| IndexedDB | [MDN](https://developer.mozilla.org/docs/Web/API/IndexedDB_API) |
| CSV 规范 | [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) |
| CSV 公式注入 | [OWASP](https://owasp.org/www-community/attacks/CSV_Injection) |
| xlsx-js-style | [GitHub](https://github.com/gitbrent/xlsx-js-style) |
| ExcelJS | [GitHub](https://github.com/exceljs/exceljs) |
| YAML 1.2 规范（可选导入/导出） | [yaml.org](https://yaml.org/spec/1.2.2/) |
| `yaml` 解析库（可选） | [文档](https://eemeli.org/yaml/) · [GitHub](https://github.com/eemeli/yaml) |
| `js-yaml` 解析库（可选） | [GitHub](https://github.com/nodeca/js-yaml) |
| TiddlyWiki | [官网](https://tiddlywiki.com/) · [GitHub](https://github.com/TiddlyWiki/TiddlyWiki5) |

## 需要额外核验

- ~~DHTMLX Gantt Community Edition 的许可证、分发义务和商业授权边界~~：10.x CE 已确认 MIT；
- vite-plugin-singlefile 的当前配置项与输出行为；
- File System Access API 在各目标 Chromium 版本中的权限与会话保持行为；
- `file://` 下文件选择器、文件 handle 恢复与写回的实际交互；
- ~~SheetJS / ExcelJS 的许可证、体积、XLSX 兼容性和导出样式能力~~：已采用 xlsx-js-style 1.2.0（Apache-2.0），保留 SheetJS API 并支持单元格填充色；
- CSV 在 Excel/LibreOffice 不同区域设置下的分隔符、BOM 和公式注入行为；
- YAML 仅作为可选导入/导出时的注释保留、类型推断和 alias 限制；
- DHTMLX、SVAR、Frappe 对层级、四类依赖、里程碑和进度编辑的实际支持范围；
- 目标浏览器在 `file://` 下的模块加载、下载和保存行为。

