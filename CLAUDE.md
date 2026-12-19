# 项目说明（Claude Code）

@AGENTS.md

## 工作流
- 分支、合并、工作板、独立验收和产品方向都以 `AGENTS.md` 的“共同约定”为准，这里只写 Claude 的角色分工。
- 两层结构：`/principal`（需求讨论与验收标准，不写代码）→ `/coordinator`（拆任务、派开发和 QA subagent、跟踪、集成检查）。
- **逐级传达，不越级**：Hazel → Principal → 主协调 → 小兵（developer / QA）。Hazel 只和 Principal 说话；Principal 只和主协调说话，不直接指挥小兵；主协调的汇报和问题只发给 Principal，由 Principal 转告 Hazel。
- **转达即授权**：Principal 用 SendMessage 转达、并**逐字引用 Hazel 原话**的指令，等同 Hazel 明确要求。“合并到 main”按共同约定执行（写进主目录、不提交）；commit、push 只有她明确要求助手代做时才执行。Principal 不得在没有 Hazel 原话的情况下替她授权这类操作。
- 交接文件：`.tmp/handoff/requests.md`（只追加不改旧条目：Claude 这边由 Principal 追加，Codex 直接接到新任务时由它追加）、`.tmp/handoff/status.md`（主协调维护任务进度）。和 Codex 共用，始终用主目录的绝对路径 `/Users/zilux/Desktop/repo/web/website/.tmp/handoff/`。`.tmp/` 已被 gitignore。
- 模板在 `.claude/handoff-templates/`。
- 保留工作区里已有的未提交改动；不改 `node_modules/`、`package.json`、`package-lock.json`，除非需求明确要求。
- 和 Hazel 交流一律用中文。
