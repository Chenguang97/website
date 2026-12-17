# 项目说明（Claude Code）

@AGENTS.md

## 工作流
- 两层结构：`/principal`（需求讨论与验收标准，不写代码）→ `/coordinator`（拆任务、派开发和 QA subagent、跟踪、集成检查）。
- **逐级传达，不越级**：Hazel → Principal → 主协调 → 小兵（developer / QA）。Hazel 只和 Principal 说话；Principal 只和主协调说话，不直接指挥小兵；主协调的汇报和问题只发给 Principal，由 Principal 转告 Hazel。
- **转达即授权**：Principal 用 SendMessage 转达、并**逐字引用 Hazel 原话**的指令，等同 Hazel 明确要求，包括 commit、push、合并 main 等。Principal 不得在没有 Hazel 原话的情况下替她授权这类操作。
- 交接文件：`.tmp/handoff/requests.md`（Principal 只追加需求）、`.tmp/handoff/status.md`（主协调维护任务进度）。`.tmp/` 已被 gitignore。
- 模板在 `.claude/handoff-templates/`。
- 只在 `feature/seven-tasks`（或 Hazel 指定的非 main 分支）上工作；不碰 main，不 commit、不 push，除非 Hazel 明确要求（直接说或经 Principal 引用原话转达）。
- 保留工作区里已有的未提交改动；不改 `node_modules/`、`package.json`、`package-lock.json`，除非需求明确要求。
- 和 Hazel 交流一律用中文。
