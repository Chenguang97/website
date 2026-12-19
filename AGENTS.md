# Development guidelines

## 共同约定（Claude 和 ChatGPT / Codex 都遵守）

> Hazel 于 2026-12-19 确定。本文件是两边唯一的共同标准。`CLAUDE.md`、`.claude/`、`~/.codex/` 里的规则只补充各自工具的用法，与本文件冲突时以本文件为准。Hazel 当次的明确要求优先于本文件；她改变长期规则时，更新本文件，不要只记在某一边。

### 分支与合并

- 每个独立任务都从最新的 `main` 开一个新分支 `task/<编号或简短英文名>`，并使用专属工作目录 `/Users/zilux/Desktop/repo/web/website/.tmp/worktrees/<同名>`。不在 `main`、主目录或别的任务的目录里开发。同一任务的返工和拆出的子任务沿用原分支；新任务再开新分支。
- 新工作目录里没有依赖。开工时运行 `ln -s /Users/zilux/Desktop/repo/web/website/node_modules node_modules`，否则全量测试会少一项。需要改依赖的任务不用这个链接，在自己的目录里单独安装。
- 开分支前先看主目录有没有未提交的改动。有就告诉 Hazel，请她先提交；新任务不依赖这些改动时可以照常从 `main` 开工。
- 合并由 Hazel 决定。她说“合并到 main”，默认是把已通过独立 QA 的差异写进主目录的工作文件，**保留为未提交改动**：不 commit、不产生 merge 提交、不 fast-forward、不 push。commit 和 push 由 Hazel 自己做，除非她明确要求助手代为执行某个 Git 动作。
- 写回主目录前检查并发改动，保留无关的已暂存和未暂存内容；有重叠时逐处处理，不整文件覆盖。
- Hazel 把改动提交进 `main` 后，核对没有遗漏，列出要清理的分支和工作目录，经她确认再删除。

### 共用工作板

- 两边共用主目录的 `/Users/zilux/Desktop/repo/web/website/.tmp/handoff/`（不进 Git，任务工作目录里没有这份，要用绝对路径）：`requests.md` 记需求和验收标准，`status.md` 记进度，`dev/`、`qa/` 放报告。不另建第二套任务台账。
- 开工前先读这两个文件。每条需求只由一边负责，在 `status.md` 的“负责方”写 Claude 或 Codex；已有负责方的不重复开工。换人接手时更新负责方并在动态日志写明。
- 新任务没有需求编号时，先在 `requests.md` 末尾追加一条，编号接着最大的往下排。写之前重新读文件，只改自己负责的行，不覆盖另一边的内容。
- 派发、交回、退回、通过、阻塞、写回主目录时都更新 `status.md`。网页看板是 `status.md` 的展示，两者不一致时以 `status.md` 为准。

### 独立验收

- **每个任务都要独立 QA，没有例外**，包括改文字、颜色这类小改动。QA 不能是写这次改动的人，也不修改源码。
- QA 按验收标准逐条给出“通过 / 不通过 / 无法验证”和证据。发现问题退回原开发者，修好后由原 QA 复验。开发者自测不算验收。
- 通过独立 QA 才能告诉 Hazel 可以合并。没能验证的部分如实说明。

### 产品方向（Hazel 已定）

- 只做桌面端。手机端问题不做、不记为待办，除非 Hazel 另外提出。
- 网站会正式上线给真实的学生和教练使用。
- 前端用 React 逐步迁移，后端用 Node.js + Hono，上线前数据库从 SQLite 换成 PostgreSQL。不再重新推荐其他框架或语言。
- 以后做原生 App，用 React Native（Expo），与网站共用后端；不做 WebView 套壳或 PWA 代替。业务规则保持不依赖 DOM，供 App 复用。
- 教练可以修改学生的预约（上课人、备注、时间），不需要学生同意，但每次改动都要留记录并在学生预约页展示。被降级的教练保留教练身份。
- 涉及界面、文案、交互和动效时，按 [docs/product-design.md](docs/product-design.md) 开发和验收。`design.md` 是 2026-11-14 的审计记录，与前者或现有 `css/design-system.css` 冲突时不以它为准。

### 和 Hazel 沟通

- 用中文，说结果，少用技术词。需求有歧义或会改变产品行为时给出推荐，由她决定。

## Design principles

- Favor high cohesion and low coupling: keep related responsibilities together and dependencies explicit.
- Maintain shared values, rules, and reusable UI in one appropriate place. Avoid duplicated implementations and scattered hardcoded values.
- Prefer simple, readable solutions. Extract abstractions for clear responsibilities or actual reuse, not speculative future needs.
- Follow existing conventions; improve relevant boundaries without expanding into unrelated refactors.

## Module architecture

- Use native ES Modules with explicit imports and exports. Each HTML page loads one page or role entry module.
- Do not restore ordered classic-script lists, compatibility globals, or hidden foreign-role DOM.
- Keep domain rules independent of DOM, browser storage, and mutable application state. Bind pure scheduling rules to runtime state only in `js/core/scheduling-rules.js`.
- Keep dependencies acyclic. Resolve cycles by clarifying ownership or extracting a cohesive shared module.
- Keep demo fixtures in `js/core/demo-data.js`, storage access in `js/core/storage-adapter.js`, serialization/recovery in `js/core/data-store.js`, and shared application state in `js/core/state.js`.
- Keep role initialization in `js/coach/app.js`, `js/student/app.js`, and `js/admin/app.js`; keep scoped DOM references under `js/dom/`. Do not create a cross-role DOM aggregate.
- Keep coach profile, bookings, and availability implementations under their matching `js/coach/` feature directories. Do not restore root-level catch-all render, action, navigation, or undo modules.
- Do not expose production functions or state on `window`/`globalThis`. Test-only bridges belong exclusively to the test harness.

## State and UI

- Give each state a single owner. Use named state operations for shared business data, saved profiles, and editing drafts. Keep the applied coach-booking student filter in `js/coach/bookings/filter-state.js` and its search/open/draft UI state in `js/coach/bookings/student-picker.js`.
- Keep transient UI state local when appropriate. Do not duplicate the same business state across modules or DOM attributes.
- Keep rendering, event handling, business rules, and persistence responsibilities distinct. Rendering must not save data; storage adapters must not manipulate DOM.
- Keep editing drafts separate from saved data and follow the established save/cancel behavior.
- Maintain shared visual rules in `css/design-system.css` and page-specific layouts in the relevant page stylesheets.
- Render editable or external text with `textContent`/DOM APIs where practical; otherwise use `js/ui/safe-html.mjs`.

## Change and verification

- Preserve existing behavior, URLs, storage compatibility, and UI except where the task explicitly requests changes.
- Preserve unrelated user changes. Treat mobile work as separate scope unless requested.
- Refactor in working, verifiable steps. Remove superseded code when its replacement is complete; do not leave parallel implementations indefinitely.
- Match verification to the change. For structural changes, run `npm test`, syntax checks, entry bundling, cycle detection, and `git diff --check`.
- Add or update behavior-focused tests for changed rules and important regression risks; avoid tests that merely mirror implementation.
- Verify affected desktop UI and primary interactions in a real browser. Report any verification limits.

## React pages and Hono routes

- Maintain the eight static React page entries in `scripts/pages/`. They must remain usable at the existing URLs on static hosts. Keep page-only templates out of the public asset path.
- Use React components for dynamic views. Import the shared React runtime from `js/ui/react.js` and keep clear ownership of root containers. Prefer a single keyed collection over a root per item. Keep focus, animation and measurement effects scoped to the component lifecycle.
- Existing named owners retain business drafts, validation, commands and receipts. Do not duplicate business state in components. Preserve native editors, autofill and IME composition across refreshes.
- Run `npm run build` after editing template JSX, account JSX or the React runtime. Ship the deterministic HTML and generated modules. Use `node scripts/build-site.mjs --check` to detect stale outputs. Never edit generated files manually.
- Register HTTP handlers through Hono. Keep the shared domain rules independent of the transport. Preserve URLs, method handling, access checks, response contracts, cookies and existing sessions.
