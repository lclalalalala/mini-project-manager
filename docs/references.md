# 参考资料

本页整理自 2026-12-10 的预研文档《完全离线、单 HTML 项目管理工具：组件选型与 MVP 蓝图》。本次整理未重新联网核验版本号、浏览器兼容性和许可证；正式落地前应再次检查官方文档、LICENSE 与最新 release。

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
| YAML 1.2 规范 | [yaml.org](https://yaml.org/spec/1.2.2/) |
| `yaml` 解析库 | [文档](https://eemeli.org/yaml/) · [GitHub](https://github.com/eemeli/yaml) |
| `js-yaml` 解析库 | [GitHub](https://github.com/nodeca/js-yaml) |
| IndexedDB | [MDN](https://developer.mozilla.org/docs/Web/API/IndexedDB_API) |
| TiddlyWiki | [官网](https://tiddlywiki.com/) · [GitHub](https://github.com/TiddlyWiki/TiddlyWiki5) |

## 需要额外核验

- DHTMLX Gantt Community Edition 的许可证、分发义务和商业授权边界；
- vite-plugin-singlefile 的当前配置项与输出行为；
- File System Access API 在各目标 Chromium 版本中的权限与会话保持行为；
- `file://` 下文件选择器、文件 handle 恢复与写回的实际交互；
- YAML 解析器的注释保留、类型推断、alias 限制和错误定位能力；
- DHTMLX、SVAR、Frappe 对层级、四类依赖、里程碑和进度编辑的实际支持范围；
- 目标浏览器在 `file://` 下的模块加载、下载和保存行为。

