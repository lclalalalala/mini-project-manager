# mini-pm Skill E2E 与性能记录

## 测试目标

`ALLOW_REMOTE_SKILL_TEST=1 npm run skill:test` 同时验证两件事：

1. **功能**：Agent 能否只靠 mini-pm skill 完成一个完整项目生命周期。
2. **性能**：记录 Pi 的 token、模型调用、工具输出和耗时，定位热点。

测试不启动浏览器。HTML 只作为人类预览产物校验哈希，Agent 的编辑路径是
`project-data.json` + `scripts/validate-project.mjs`。

该测试会把 `bash` / `write` / `edit` 工具交给远程模型，默认拒绝运行；只在
可丢弃环境中设置 `ALLOW_REMOTE_SKILL_TEST=1`。

## 覆盖场景

当前测试从空目录开始，由 Agent 自己初始化，然后完成：

- 在当前目录初始化 `project-manager.html` 和 `project-data.json`
- 创建根汇总任务、Discovery / Build 两个汇总任务
- 分解 Research、Requirements、Design、Frontend、Backend 子任务
- 设置开始/结束日期、自然日工期和 FS 依赖
- 修改任务进度、状态、负责人和排期
- 新增里程碑并修改标题、日期、负责人
- 新增临时汇总任务和子任务，再删除并验证级联清理
- 重排根级任务 `order`
- 更新 `revision` / `updatedAt`
- 运行校验器直到 0 error
- 确认 `project-manager.html` 未被修改

断言位于 `scripts/verify-skill-e2e.mjs`。

## 用例结构

```text
scripts/test-skill-e2e.sh       # 场景、Pi 调用、失败汇总
scripts/verify-skill-e2e.mjs    # 最终 JSON 与 HTML 哈希断言
scripts/analyze-pi-trace.mjs    # token、工具、热点报告
```

Pi 以 `--mode json` 运行，trace 保存为 JSONL，再由分析脚本生成：

```text
<test-root>/performance.json
<test-root>/performance.md
```

可选复制到固定目录：

```bash
ALLOW_REMOTE_SKILL_TEST=1 REPORT_DIR=reports npm run skill:test
```

验证发布产物：

```bash
npm run skill:publish
ALLOW_REMOTE_SKILL_TEST=1 scripts/test-skill-e2e.sh dist/mini-pm
```

## 最近结果

环境：`workbuddy/hy4flash-free`，thinking `high`。

| 指标 | 开发目录 | 发布产物 `dist/mini-pm` |
| --- | ---: | ---: |
| 模型调用 | 9 | 9 |
| 总耗时 | 38,295 ms | 38,734 ms |
| Input tokens | 16,559 | 10,851 |
| Output tokens | 6,770 | 3,825 |
| Reasoning tokens | 4,272 | 2,045 |
| Cache read tokens | 59,648 | 52,672 |
| Total tokens | 82,977 | 67,348 |
| 校验器运行 | 1 | 1 |
| 读取 HTML 资源 | 否 | 否 |

## 热点分析

| 热点 | 大小 | 估算 tokens | 说明 |
| --- | ---: | ---: | --- |
| `SKILL.md` | 7,419 chars | ~1,855 | 最大单次文件读取，属于必要成本 |
| `references/data-model.md` | 2,679 chars | ~670 | 非平凡编辑时读取，合理 |
| Pi system `docs` section | 1,320 chars | ~330 | Pi 自身注入，不是 skill 文件 |
| `project-data.json` | 222 bytes | ~56 | 初始读取，批处理后可避免重复读取 |

关键结论：

- Agent 没有读取 2.4 MB 的 `project-manager.html`，这是最大的潜在 token 风险。
- 批量编辑后只运行 1 次校验器；早期“每次写入都校验”的规则曾导致 16 次校验、
  41 次模型调用、约 53 万 total tokens。
- 当前 9 次调用、约 8.3 万 total tokens，说明“一次批量编辑 + 一次校验”是
  更合适的默认策略。
- 发布产物也通过了同一套功能断言；测试脚本必须把 skill 目录解析成绝对路径，
  否则 Agent 会在项目目录里找不到 skill，触发 `find /` 全盘搜索。
- 其他可优化项：避免重复完整读取 `project-data.json`；不要读取或 grep 生成的
  校验器源码，直接运行即可。

## 注意

token 与耗时受模型、provider、缓存命中、thinking level 和网络状态影响，以上
数据是一次实测快照，不是硬性阈值。功能断言是硬性要求；性能阈值目前只用于
报告和热点标记。
