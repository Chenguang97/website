# 现有 UI / UX 设计系统记录

> 本文档是对当前代码库的逆向提取，不是重新设计方案。最初的审计做于 2026-11-14；本版于 2026-12-19 按 `main` 的提交 `40220ae` 逐项对照源码（`css/design-system.css`、各页面样式、`scripts/pages/*.jsx` 和 `js/`）重写。本次只读源码，没有在浏览器里实机渲染。
>
> 适用优先级：界面、文案、交互和动效的开发与验收以 [`docs/product-design.md`](docs/product-design.md) 为准；具体数值以 `css/design-system.css` 和实际代码为准。本文与它们冲突时，不以本文为准。只有标记为“已确立”的内容可视为现有稳定模式；“建议”不代表已经批准。

## 0. 状态与使用方式

本文统一使用以下五种状态：

| 状态 | 含义 | 后续编码时的处理 |
| --- | --- | --- |
| **已确立（Established）** | 在多个页面或共享实现中稳定出现，且有明确代码依据 | 新界面应优先复用，但仍需服从具体产品需求 |
| **不一致（Inconsistent）** | 同类界面存在两套以上规则，或源码与实际渲染不完全一致 | 不要任意复制其中一套；先确认适用范围 |
| **建议（Proposed）** | 审计提出、尚未批准的改进方向 | 不得当作现有规范直接实施 |
| **待定（TBD）** | 当前代码不足以判断，需产品或设计确认 | 实施前需要明确决定 |
| **已定（Decided）** | Hazel 已确认的设计决定，现有代码可能还没跟上 | 新代码按决定写；代码未跟上的地方另开任务修改，本文逐条注明 |

维护原则：`design.md` 应记录团队认可的设计，而不只是记录某次实现。确认某项设计后，先标为“已定”；代码全部跟上后，再改为“已确立”，并补充实现入口。2026-12-19 Hazel 确认的决定集中列在第 13 节。

## 1. 范围与证据

### 1.1 页面

页面由 `scripts/pages/` 里的 React 模板生成静态 HTML（`npm run build`），共八个入口：

- 角色入口：`index.html`（`scripts/pages/Landing.jsx`）
- 学生登录：`student/login/index.html`；教练登录：`coach/login/index.html`；管理员登录：`admin/login/index.html`（共用 `scripts/pages/credentials.jsx`，各自的说明区在 `student-intro.jsx`、`coach-intro.jsx`、`admin-intro.jsx`）
- 学生预约（公开预览与登录后完整功能）：`student/index.html`、`student/index.html?access=full`（`scripts/pages/Student.jsx`）
- 教练工作台：`coach/index.html`（`scripts/pages/Coach.jsx`）
- 教练公开资料：`coach/profile.html`（`scripts/pages/CoachProfile.jsx`）
- 管理端：`admin/index.html`（`scripts/pages/Admin.jsx`）

### 1.2 主要实现来源

- 共享视觉层：`css/design-system.css`
- 旧版基础与页面布局（`@layer legacy`）：`css/base.css`、`css/calendar.css`、`css/forms-dialogs.css`、`css/student-bookings.css`、`css/responsive.css`，以及 `css/coach-profile.css` 的后半部分
- 在共享层之后加载的页面样式：`css/student-product.css`、`css/coach-workspace.css`、`css/coach-service.css`、`css/coach-calendar-tools.css`、`css/admin-product.css`、`css/service-auth.css`、`css/date-navigation.css`、`css/account-sections.css`
- 两个角色共用、由 `@import` 引入的样式：`css/booking-list.css`（已确认预约列表）、`css/conversation.css`（商议对话）
- 公开教练资料：`css/public-profile.css`
- 品牌图形：`assets/brand-mark.svg`；控件图标：`assets/control-icons.svg`
- 共享界面组件：`js/ui/`；登录态与账户控件：`js/service/`；角色逻辑：`js/coach/`、`js/student/`、`js/admin/`

### 1.3 CSS 层叠现状

**已确立：** 旧文件包在 `@layer legacy` 中，层内规则的优先级低于所有未分层规则，所以 `design-system.css` 能覆盖旧样式。`css/coach-profile.css` 开头的教练工作台框架规则没有分层，后面的部分在 `@layer legacy` 中。

**已确立：** 学生、教练、管理端和登录页在 `design-system.css` 之后还会加载各自的页面样式（见 1.2）。这些文件也未分层，同等优先级时后加载的生效，所以页面样式可以覆盖共享层。公开教练资料页只加载 `public-profile.css` 和 `design-system.css`。

**不一致：** 系统仍是“旧蓝灰样式 + 暖色共享层 + 页面样式”三层并存。`base.css` 里仍定义旧的蓝灰 token（如 `--bg: #f4f7fb`、`--blue: #1d4ed8`），共享层用同名变量覆盖它们。部分旧值仍会因选择器优先级、局部变量或动态颜色进入最终界面，因此不能把 `design-system.css` 当作唯一来源。

### 1.4 验证情况

**本次限制：** 2026-12-19 的更新只对照了源码，没有实机渲染任何页面。2026-11-14 审计记录过 `coach/profile.html` 和 `admin/index.html` 本地打开为空白；这一点本次没有复查，管理端的代码也已大幅改写（见 10.6），旧结论不再可靠。

**范围：** 按 `AGENTS.md` 的产品方向，只做桌面端。移动端规则虽然存在于代码中，但不在设计和验收范围内（见第 9 节）。

## 2. 产品概览与目标用户

### 2.1 产品定位

**已确立：** 这是一个滑冰私教课程预约网站，会正式上线给真实的学生和教练使用。界面围绕教练资料、授课冰场、课程价格、开放时间、学生预约、商议请求和排课管理组织。界面以中文为主，部分业务名词仍是英文。

### 2.2 用户角色

| 角色 | 当前主要目标 | 代码入口 | 状态 |
| --- | --- | --- | --- |
| 未登录访客 | 查看未来 3 小时是否有空档（`publicStudentPreviewHours = 3`），不暴露具体教练、场馆和价格 | `student/index.html` | 已确立 |
| 学生 | 按教练、冰场、课程时长筛选，查看日/周可预约时间；预约、改约、取消；发起和查看商议请求；维护账户 | `student/index.html?access=full` | 已确立 |
| 教练 | 编辑公开资料和价格，设置开放时间，管理预约，处理商议请求 | `coach/index.html` | 已确立 |
| 管理员 | 审批用户与教练、授权冰场、维护教练资料与课程、冰场与停场、Freestyle 场次、预约记录，导入旧资料 | `admin/index.html`、`admin/login/index.html` | 源码已确立；视觉未复核 |

## 3. 当前体验反映出的核心原则

`docs/product-design.md` 规定了四项验收原则：每个元素都有用途、操作简单结果明确、用用户的话写文案、体验与功能共同验收。下面是现有代码体现出的模式：

1. **已确立 — 按角色分流。** 首页只给学生和教练两个入口；每个角色有独立页面和入口模块（`js/*-entry.js`），不在同一 DOM 中隐藏另一角色的界面。
2. **已确立 — 先公开浏览，登录后逐步解锁。** 学生先看弱化后的短期空档；登录后才显示教练、场馆、价格和完整预约能力。
3. **已确立 — 时间和场馆是核心信息。** 日历、周视图、场馆颜色、课程时长和预约状态占据主要视觉层级。
4. **已确立 — 编辑草稿与已保存数据分离。** 教练端有保存状态反馈和固定位置的保存工具条；离开或退出前若有未保存修改会询问。
5. **不一致 — 确认方式有三种。** 预约、详情、不可预约时间等使用原生 `<dialog>`；“结束商议”使用共享确认弹窗 `js/ui/confirm-dialog.js`；取消预约、放弃未保存修改等仍使用浏览器 `window.confirm()`（详见 7.5）。**已定（2026-12-19）：** 全部改用共享确认弹窗，代码尚未跟上。
6. **已确立 — 低饱和、低压力的视觉。** 品牌层使用暖米白和橄榄绿；高彩度主要留给场馆、预约状态和警告。`docs/product-design.md` 明确保留“米白、橄榄绿、场地颜色、水滴切换与七天日历”。
7. **不一致 — 产品语气尚未统一。** 中文界面中仍有 `Admin dashboard`、`Coaches`、`Bookings`、`Rinks`（管理端 eyebrow）、`Freestyle 场次` 等英文，教练主导航的 `aria-label` 是 `Coach settings`。**已定（2026-12-19）：** 文案语言暂时保持现状，先不改。

## 4. 视觉设计语言

### 4.1 总体风格

**已确立（2026-12-17，Hazel 确认的“全站 Apple Calendar 风格”）：** 缩小圆角、弱化阴影、次要按钮去描边改为浅灰底、日历图例不再做成嵌套卡片、预约列表卡片去外框只保留场馆色左边条。品牌色和液态滑块动画保持不变。`design-system.css` 的注释为 “Apple Calendar-like restraint: hairline surfaces, small radii, quiet shadows.”

**已确立：** 页面背景为暖米白并叠一层浅绿径向渐变，内容面板接近象牙白；边框细而低对比，阴影很轻。按钮和输入框是小圆角矩形；胶囊形主要用于分段切换、tab、chip、登录按钮和管理端没有 class 的按钮。

**已确立：** 品牌标志统一使用 `assets/brand-mark.svg`，由 `design-system.css` 以背景图方式注入 `.brand-mark`、`.landing-brand-mark`、`.student-auth-logo`、`.student-login-mark`、`.brand-symbol`，原内联 SVG 设为隐藏。

**不一致：** 首页仍保留 CSS 绘制的冰鞋和雪花装饰（`.landing-ice-scene` 透明度 `.25`）；应用内页偏功能型，几乎无插画。公开教练页是编辑式布局，和工作台页面的视觉密度不同。

### 4.2 主色与语义色

以下是 `css/design-system.css` `:root` 中的共享 token。

| Token | 值 | 当前用途 | 状态 |
| --- | --- | --- | --- |
| `--bg` | `#f5f0e7` | 页面背景 | 已确立 |
| `--surface` | `#fffcf7` | 主卡片、对话框、弹出面板 | 已确立 |
| `--surface-strong` | `#eee9df` | 表头、空状态、弱化区 | 已确立 |
| `--surface-white` | `#fffefa` | 输入框、嵌套卡片 | 已确立 |
| `--text` | `#29271f` | 主文本 | 已确立 |
| `--muted` | `#6e685d` | 次要文本、说明 | 已确立 |
| `--line` | `#dcd5c8` | 默认边框和分隔线 | 已确立 |
| `--brand` | `#526149` | 主按钮、选中态、链接 | 已确立 |
| `--brand-hover` | `#3b4934` | 主色 hover / 强调文字 | 已确立 |
| `--brand-soft` | `#e5eadc` | 浅品牌背景、chip、次要按钮 hover | 已确立 |
| `--brand-border` | `#bac4ac` | 浅品牌边框 | 已确立 |
| `--green` | `#496443` | 成功 / 绿色兼容值 | 部分确立，语义未完全统一 |
| `--yellow` | `#ba9252` | 提醒 / 未保存兼容值 | 部分确立 |
| `--red` | `#a34435` | 错误、危险操作 | 已确立 |
| `--danger-soft` | `#faeee7` | 危险按钮浅底 | 已确立 |
| `--warning-soft` | `#f7eedb` | 已预约、警示背景 | 已确立 |

兼容别名：`--blue` 和 `--blue-dark` 指向 `--brand` / `--brand-hover`；`--ink`、`--cream`、`--paper`、`--sage` 分别指向 `--text`、`--bg`、`--surface`、`--brand`。它们用于让旧样式继承新颜色，新代码不要直接使用。

共享层里常见的硬编码值：

- 全局焦点环：`#8a5a37`，3px，外偏移 3px（`:focus-visible` 共享规则）。
- 文本选中背景：`#d8dfcb`。
- 输入框边框：`#ccc5b7`；占位文字：`#8a8274`；聚焦光圈：`0 0 0 3px #52614916`；错误背景：`#fff9f5`。
- 主按钮文字：`#fffdf8`；选中 tab / 分段按钮文字：`#fffdf5`。
- 次要按钮底色：`#29271f0b`。
- 嵌套面板底色：`#f3efe6`；侧栏底色：`#eeeade`；eyebrow 文字：`#7b705d`。
- 分段控件轨道：`#eae5da`（主导航和新切换控件）与 `#ebe7dc`（旧分组切换）。
- 弱品牌提示 `.student-inline-note`：底 `#edf0e5`，字 `#46533d`。
- 未保存主按钮外圈：`0 0 0 3px #ba925233`。
- 液态切换渐变：`#829174 → #68795c`，见 `js/ui/liquid-motion.js`。

### 4.3 日历和场馆色

**已确立：** 品牌色与排期编码分离，日历可以使用更丰富的颜色表达场馆和状态。共享注释写明 “Calendar colors encode availability, not marketing accents. Rink colors stay intact.”

学生可用量（`design-system.css`）：

| 状态 | 值 |
| --- | --- |
| 空档少 | `#e7ecdf` |
| 空档中等 | `#c3d0b5` |
| 空档多 | `#9bb18a` |

场馆色：浅色定义在 `js/core/config.js` 的 `rinkColors`，深色定义在 `js/ui/location-colors.js`。这一套调色板同时供教练日历和两个角色的已确认预约列表使用；`js/coach/calendar-colors.js` 只是转出。

| 场馆 | 可预约 / 浅色 | 已预约 / 深色 |
| --- | --- | --- |
| Polar Ice Rink | `#bbf7d0` | `#22c55e` |
| Arcadia Ice Arena | `#bfdbfe` | `#3b82f6` |
| Oceanside Ice Arena | `#fde68a` | `#f59e0b` |
| Any served rink | `#ddd6fe` | `#8b5cf6` |
| Zoom | `#bae6fd` | `#0ea5e9` |
| Unavailable | `#e2e8f0` | 不适用 |

未列出的场馆回退到 `#bbf7d0` / `#22c55e`。预约列表卡片用深色做 3px 左边条，用浅色与 `#fffdf8` 混合做底色（`css/booking-list.css`）。

**不一致：** 场馆色仍是早期 Tailwind 风格的蓝、绿、橙、紫数值，与暖色品牌 token 不同。`docs/product-design.md` 要求保留“场地颜色”，但没有说明是否维持这些具体数值，也没有说明新增场馆如何取色。不要把这些颜色扩展到营销或普通组件。

**已定（2026-12-19）：** 暂时保留现有场馆色数值，代码不需要改。新增场馆的取色规则仍待定（见 13.2）。

## 5. 字体与文字层级

### 5.1 字体栈

**已确立：** 共享字体栈为：

```css
Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif
```

**不一致：** 项目没有 `@font-face`，也不加载外部字体，设备未安装 Inter 时使用系统字体。`base.css` 的旧字体栈包含 `ui-sans-serif` 和 `system-ui`，`public-profile.css` 也重复声明了字体。

**已定（2026-12-19）：** 使用系统字体，去掉 Inter，即字体栈改为 `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`。**代码尚未跟上：** `css/design-system.css`、`css/public-profile.css` 和 `css/base.css` 的字体栈仍以 `Inter` 开头。

### 5.2 共享层级

| 用途 | 当前值 | 状态 |
| --- | --- | --- |
| 全局正文 | `14px / 1.6` | 已确立 |
| H1 | `clamp(28px, 3.5vw, 42px) / 1.2` | 已确立 |
| H2 | `clamp(24px, 2.5vw, 32px) / 1.25` | 已确立 |
| H3 | `20px / 1.4` | 已确立 |
| H4 | `15px / 1.5` | 已确立 |
| 标题字重 | `600` | 已确立 |
| H1 / H2 字距 | `-0.035em` | 已确立 |
| Eyebrow / section index | `11px`、`600`、`0.07em`、`#7b705d` | 已确立 |
| 表单标签 | `13px`、`600` | 已确立 |
| 次要说明 | 通常 `12–13px`、`--muted`、`400` | 已确立，但数值范围较松 |

页面特例：

- 首页和登录页展示标题：`clamp(30px, 3.5vw, 42px)`，行高 `1.25`；登录页在 `≤920px` 时为 `36px`。
- 登录卡标题：`26px`；工作台区块标题 `.section-header h2`：`28px`。
- 公开教练页：H1 `clamp(30px, 3.1vw, 42px)`，H2 `20px`，课程侧栏 H2 `23px`。
- 确认弹窗标题：`17px`；预约列表开始时间：`19px`；管理端统计卡数字：`30px`；学生欢迎标题：`30px`。

**不一致：** 旧样式中仍有大量 `800/900` 字重，最终是否生效取决于选择器。页面样式里仍有不少 `10–11px` 辅助文字（如预约状态标签、登录页卖点说明、教练工作台的辅助信息）。学生欢迎标题使用中性灰 `#575757`（`css/student-product.css`），不在暖色 token 内。

## 6. 间距、尺寸与布局

### 6.1 共享间距

**已确立：** `design-system.css` 定义 4px 基准的共享间距：

| Token | 值 |
| --- | --- |
| `--space-1` | `4px` |
| `--space-2` | `8px` |
| `--space-3` | `12px` |
| `--space-4` | `16px` |
| `--space-5` | `20px` |
| `--space-6` | `24px` |
| `--space-8` | `32px` |

其他尺寸 token：`--page-content-width: 1320px`（页面内容最大宽度）、`--time-control-width: 184px`（时间输入最小宽度）、`--entry-control-height: 48px` 和 `--entry-icon-size: 20px`（登录入口控件）。

**不一致：** 代码仍大量直接写 `5、6、10、14、18、28、40、48、56px` 等值，间距 token 不是强制尺度，只能视为“常用值”。

### 6.2 圆角与阴影

| Token | 值 | 用途 |
| --- | --- | --- |
| `--radius-card` | `12px` | 主卡片、页面面板 |
| `--radius-panel` | `10px` | 嵌套面板、小卡片、弹出面板、空状态 |
| `--radius-control` | `8px` | 输入框、日历容器、列表项 |
| `--radius-button` | `8px` | 按钮（含日期导航“今天”） |
| `--radius-dialog` | `14px` | 对话框、登录卡、首页主容器 |
| `--radius-pill` | `999px` | 分段切换 / tab（保留滑块动画）、chip |
| `--shadow-card` | `0 1px 2px #29271f0a` | 页面卡片，几乎无阴影 |
| `--shadow` | `0 1px 2px #29271f0a, 0 6px 18px #29271f0f` | 浮层、弹出面板、hover 中的角色卡 |
| `--shadow-dialog` | `0 0 0 .5px #29271f14, 0 18px 50px #29271f2e` | 模态对话框 |

**已确立：** 首页主容器、登录卡和对话框统一用 `--radius-dialog`；公开教练资料的主卡和课程侧栏用 `--radius-card`。2026-11-14 记录的卡片、登录卡和首页容器 24/28/32px 大圆角已经不再使用。

**不一致：** 页面样式里仍有不少不走 token 的圆角，例如：管理端分区导航链接 `24px`（`css/admin-product.css`）；旧分组切换轨道和教练底部保存工具条 `18px`；品牌标志容器 `14px`、首页品牌标志 `18px`、登录卡内标志 `16px`；预约列表卡内按钮 `7px`；`css/coach-workspace.css`、`css/student-product.css` 中还有 `4–9px` 的小圆角。下拉菜单使用独立的 `--menu-radius: 10px` 和 `--menu-item-radius: 6px`。

### 6.3 页面宽度与栅格

- **已确立：** 教练和学生页使用同一套外框：内容容器最大 `1160px`（`.coach-workspace-container`、`.student-workspace-container`）；workspace 宽度上限 `1512px`，`≥761px` 时右侧留 `160px`（教练页用来放固定保存工具条），左侧 `28px`，`≥1101px` 时左侧加到 `168px`（`css/coach-profile.css`、`css/student-product.css`）。学生页 workspace 底部内边距 `96px`。
- **已确立：** 管理端内容区宽度 `min(100%, var(--page-content-width))`，即最大 `1320px`，内边距 `20px 28px`（`css/admin-product.css`）。共享层也给教练和学生 workspace 定义了同样的 `1320px`，但被上面的页面样式覆盖。
- **已确立：** 三个角色页都不再用侧栏两栏布局。`.app-shell` 仍定义 `1480px` 与 `232px + 自适应` 两栏，但教练、学生、管理端都把它改为单栏（`display: block`）。管理端原侧栏改为内容区顶部的一行导航和统计（`css/admin-product.css`）。
- **已确立：** 普通 `.workspace` 默认最大宽度 `1240px`、内边距 `28px`。
- **已确立：** 学生完整筛选区桌面两列，第三个及以后的筛选组占整行；账户网格四列。
- **已确立：** 登录页最大宽度 `1180px`，左侧说明 + 右侧最大 `440px` 登录卡，间距 `56px`。
- **已确立：** 公开教练资料页内容最大宽度同为 `var(--page-content-width)`；主卡为 `230px` 肖像 + 自适应简介，课程侧栏粘性定位（`top: 24px`）。

## 7. 可复用组件规范

### 7.1 按钮

**已确立：** 通用按钮最低高度 `44px`，内边距 `10px 16px`，`14px / 600`，圆角 `--radius-button`（8px）。实现类包括 `.primary-button`、`.ghost-button`、`.danger-button`、`.icon-button`、`.button-primary`、`.button-outline`。

| 类型 | 外观 | 典型用途 |
| --- | --- | --- |
| Primary | `--brand` 底、`#fffdf8` 字；hover 为 `--brand-hover` | 保存、登录、确认 |
| Ghost / Outline | `#29271f0b` 浅灰底、无描边；hover 为 `--brand-soft` 底、`--brand-hover` 字 | 次要操作、取消、预览 |
| Danger | `--danger-soft` 底、`--red` 字；hover 为 `#f2dbd0` 底、`#823023` 字 | 删除 / 危险操作 |
| Icon | `44×44px`，网格居中，与 Ghost 同底色 | 关闭、紧凑工具操作 |

交互状态：disabled 或 `aria-disabled="true"` 透明度 `.48`；`aria-busy="true"` 时主按钮叠一层光带渐变；教练头部按钮按下缩放到 `.97`，减少动态效果时取消。

尺寸变体：

- 教练头部按钮 `.coach-header-action`：高 `44px`、最小宽 `118px`；放进保存工具条时为 `40px`。
- 日期导航按钮：`44×44px`，“今天”宽 `76px`，带 `--line` 描边。
- 账户按钮 `.account-control-trigger`：最低 `44px`，与 Ghost 同底色。
- 登录按钮 `.auth-button`：最低 `46px`，胶囊形。
- 学生登录页的公开预览按钮 `.public-preview-button`：最低 `48px`、最宽 `380px`，胶囊形。
- 预约列表卡内操作：最低 `32px`、`12px` 字、圆角 `7px`，无底色。

**不一致：** 按钮主要是 8px 圆角矩形，但登录相关按钮和管理端没有 class 的按钮（`css/admin-product.css`）是胶囊形；高度有 32、40、44、46、48px 几种上下文变体。

### 7.2 表单

**已确立：** 文本输入、select、textarea 最低 `44px`，内边距 `10px 12px`，圆角 `--radius-control`（8px），边框 `#ccc5b7`，底色 `--surface-white`。label 为 `13px / 600`，字段与标签间距 `8px`。

**已确立：** 聚焦时边框变 `--brand` 并加 `0 0 0 3px #52614916` 光圈。`aria-invalid="true"` 或 `:user-invalid` 时边框变 `--red`、底色 `#fff9f5`。`.form-message` 为 `13px` 品牌色，`.form-message.error` 和 `[role="alert"]` 为红色；弹窗字段错误 `.dialog-field-message` 为 `12px` 红色。

**已确立：** checkbox 和 radio 为 `16px`。radio 由 CSS 自绘：未选为 `#767676` 圆环，选中为品牌色圆环加 `6px` 圆点。单选下拉框去掉系统外观，改用 CSS 内嵌的箭头图标。

**已确立：** 时间输入使用 `16px` 等宽数字，最小宽度 `--time-control-width`（184px）。增强版时间控件 `.time-control.is-enhanced` 在右侧放 `32px` 的选择按钮，点开 `288px` 宽的弹出面板（`js/ui/time-picker.js`、`js/ui/time-picker-panel.js`）。

**已确立：** 登录输入框高 `48px`，左侧留 `42px` 放图标。

**已确立：** 编辑类页面保留“草稿—保存—取消/离开确认”模式；学生日期选择先暂选，确认后才应用。

**不一致：** 登录页的密码显示按钮使用字符 `◎`，邮箱和密码图标由 CSS 绘制，没有统一图标集。

### 7.3 卡片与表面

**已确立：** 主卡片为 `--surface` 底、1px `--line` 边框、`--radius-card`（12px）、`--shadow-card`，内边距 `20px`（日历、授课冰场、课程价格面板为 `18px`）。卡片里嵌套的日历面板改用 `--radius-panel` 且去掉阴影。

**已确立：** 嵌套卡片为 `--surface-white` 或 `#f3efe6` 底、`--radius-panel`（10px）、无阴影；新增课程卡 `.lesson-add-card` 使用虚线边框。

**已确立：** 空状态 `.empty-state` / `.compact-empty` 为虚线边框、`--surface-strong` 底、`--radius-panel`、`13px` 次要文字，内边距 `18px`。

**已确立：** 已确认预约列表卡片 `.booking-list-card`（`css/booking-list.css`，由 `js/ui/booking-list.js` 渲染）两个角色共用：无外框，只保留场馆色 3px 左边条，圆角 `--radius-control`，最低高度 `118px`，三列为时间 `108px`、信息自适应、价格与操作 `132px`。状态标签为 `10px` 胶囊：正常 `#edf1e8` 底 `#536443` 字，已取消 `#f3ece8` 底 `#8f5649` 字，已结束 `#efede8` 底 `#6b655a` 字。

### 7.4 Tabs、分段控制与液态切换

**已确立：** 主导航 `.primary-page-tabs` 由两个角色共用：`#eae5da` 胶囊轨道，内边距 `8px`，按钮间距 `4px`；按钮最低 `40px`、`14px`；选中项为 `--brand` 底、`#fffdf5` 字。

**已确立：** 日历/列表切换 `.view-icon-switch` 和分段控件 `.segmented-switch`：`#eae5da` 胶囊轨道，内边距 `4px`；按钮最低 `42px`、`14px`。日历/列表图标来自 `assets/control-icons.svg`，`17px`。

**已确立：** 液态（水滴）选中效果由 `js/ui/liquid-switch-motion.js` 的 `createLiquidSwitchMotion` 统一提供，它给控件加上 `has-liquid-switch` 和 `segmented-switch` 两个类。时长 `LIQUID_DURATION = 1.85`（秒，`js/ui/liquid-motion.js`），并响应 `prefers-reduced-motion`。目前使用的位置：

- 教练主导航：`js/coach/tab-motion.js`
- 教练预约管理的日历/列表与“即将上课 / 历史预约”：`js/coach/bookings/view-motion.js`、`js/coach/bookings/period-motion.js`
- 教练开放时间的方式切换：`js/coach/availability/method-motion.js`
- 学生主导航：`js/student/navigation.js`
- 学生日视图/周视图：`js/student/app.js`
- 学生预约历史视图：`js/student/history-controls.js`

**不一致（遗留规则）：** `design-system.css` 仍保留一套旧分组切换规则（`.availability-subnav`、`.method-switch`、`.exception-method-switch`、`.student-view-mode-buttons`：`#ebe7dc` 轨道、`18px` 圆角、`5px` 内边距、`40px` / `13px` 按钮）。从源码看，`.availability-subnav` 和 `.exception-method-switch` 在页面里已不再使用；`.method-switch` 和 `.student-view-mode-buttons` 的实例会被 `createLiquidSwitchMotion` 加上 `segmented-switch`，由优先级更高的新规则显示。旧规则可能只在脚本未运行时出现，本次没有实机确认。

### 7.5 对话框与弹层

**已确立：** 学生和教练的对话框都用原生 `<dialog>` 加 `.booking-dialog`：预约、时段选项（“这个时段可预约”）、改约、商议请求、直接预约、候补、修改密码、预约历史详情、预约详情、头像、工作时间、不可预约时间、删除开放时段。尺寸为宽 `min(620px, calc(100vw - 32px))`，最大高度 `calc(100dvh - 32px)`，圆角 `--radius-dialog`，阴影 `--shadow-dialog`，表单内边距 `24px`；backdrop 为 `#29271f40` 加 `3px` 模糊。

**已确立：** 共享确认弹窗 `js/ui/confirm-dialog.js`（`openConfirmDialog`、`confirmEndNegotiation`）：宽 `min(400px, calc(100vw - 32px))`，标题 `17px`；危险确认按钮为实心 `--red` 底、白字，hover 为 `#8f2f22`。只有明确按下确认才返回 true，关闭后焦点回到触发元素。目前用于学生和教练的“结束商议”。

**已确立：** 下拉菜单使用一组 macOS 风格 token（`--menu-surface`、`--menu-border`、`--menu-shadow`、`--menu-radius`、`--menu-item-min-height: 28px`、`--menu-font-size: 13px` 等）：半透明纸面、细边框、高亮项为品牌色实底、选中项用细勾而不是方框。学生筛选面板使用整套；教练学生选择器使用同样的细勾样式。

**已确立：** 锚定式弹层：日期选择器（`js/ui/date-picker.js` 等）、时间选择面板、账户面板 `.account-control-panel`（宽 `min(300px, calc(100vw - 16px))`，最大高 `min(420px, calc(100dvh - 16px))`，`js/service/account-control.js`）。

**已定（2026-12-19）：** 所有确认都改用共享确认弹窗 `js/ui/confirm-dialog.js`，不再使用浏览器 `window.confirm()`。**代码尚未跟上：** 以下操作仍使用 `window.confirm()`：

- 取消预约：`js/coach/bookings/details-actions.js`、`js/student/booking-actions.js`
- 放弃未保存修改：`js/coach/profile/save-controller.js`；退出登录前：`js/coach-entry.js`、`js/student/service-app.js`
- 有未保存修改时预览公开主页：`js/coach/header-actions.js`
- 接受会收紧开放时间的商议方案：`js/coach/bookings/request-actions.js`
- 保存会关闭部分开放时段的开放时间：`js/coach/availability/actions.js`

### 7.6 日历

**已确立：** 教练周历以 30 分钟为基本行（`calendarStep = 30`），横轴为一周七天，颜色同时表达场馆与可预约/已预约状态，不可预约为灰色；场馆名以水印显示在连续区间中（`.calendar-location-watermark`）。日历样式主要在 `css/calendar.css`（`@layer legacy`）和 `css/coach-calendar-tools.css`。

**已确立：** 学生端支持日视图和周视图；周视图用“空档少 / 中等 / 多”三档绿色表达密度，再进入具体可预约选项。

**已确立：** 日期导航共用一套结构和尺寸（`css/date-navigation.css` 与 `design-system.css` 的 `.date-navigation-*` 规则），共享层注释写明有四处调用：可点击的日期标题、前后箭头、“今天”和日历按钮。

**已确立：** 日历图例是工具栏下方的扁平说明文字（`12px`、`--muted`），不再是嵌套卡片。

**不一致：** 教练日历色彩丰富；学生公开预览是近似表格的弱化布局，两种日历语言差异明显。

## 8. 交互与导航模式

### 8.1 全局和角色导航

- **已确立：** 首页只提供学生和教练两个角色入口；管理端通过 `admin/login/index.html` 单独登录，首页不显示。
- **已确立：** 学生和教练页面都有“角色入口”链接，管理端为“返回角色入口”。
- **已确立：** 登录后导航行右侧显示账户控件（姓名、角色、展开面板），由 `js/service/account-control.js` 负责。
- **已确立：** 教练端主导航：基本资料 / 预约管理 / 开放时间。
- **已确立：** 学生端主导航：预约课程 / 我的请求 / 我的预约 / 账户。“我的请求”有未读角标，未登录时不可用。
- **已确立：** 当前 tab 会写入本地存储，刷新时恢复。

### 8.2 学生主流程

1. 访客查看未来 3 小时的弱化可用性。
2. 登录后在“预约课程”按教练、冰场、课程时长筛选，选择日期和日/周视图。
3. 点击可预约时间，在对话框中确认课程、地点、学生信息并提交。
4. 在“我的请求”与教练商议；“向多位教练发起商议”和“我的候补”默认折叠在 `<details>` 中。
5. 在“我的预约”查看、改约或取消；在“账户”维护资料与偏好。

**已确立：** 多教练商议和候补已从预约主界面移到“我的请求”并默认折叠，预约主界面只保留基础筛选。

### 8.3 教练主流程

1. 编辑个人资料、头像、教学方向、授课冰场与课程价格；保存工具条固定在页面右侧。
2. 保存后通过“预览主页”查看公开资料。
3. 在“开放时间”维护日历中的开放和不可预约时段。
4. 在“预约管理”切换日历/列表、即将上课/历史预约，按学生和日期筛选。
5. 处理商议请求，查看详情，取消预约。

**已确立：** 商议请求不自动锁定日历时段；已结束的请求收在“历史请求”折叠区（`.request-history`）。

### 8.4 反馈与状态

- **已确立：** 成功和保存反馈通过 `role="status"`、`aria-live="polite"` 和就地文字呈现。
- **已确立：** 错误通过字段旁消息、`role="alert"` 或对话框说明呈现。
- **已确立：** 空状态有独立虚线卡片。
- **已确立：** disabled、busy、未保存都有样式；未保存的主按钮有黄色外圈。
- **不一致：** 没有统一的骨架屏或全页加载组件；公开资料页初始只显示“正在读取教练资料…”文字。

## 9. 响应式设计

**已确立（Hazel 已定）：** 只做桌面端。下面的移动端规则来自现有代码，不作为设计目标，也不作为验收范围；除非 Hazel 另外提出，不要为移动端新增规则或记为待办。

| 断点 | 当前代码中的行为 |
| --- | --- |
| `≤1100px` | 旧侧栏缩到 `200px`；workspace 内边距 `24px`；学生账户网格四列变两列；教练和学生 workspace 左侧不再加宽；公开教练资料肖像变小；教练预约侧导航改为随内容排列 |
| `≤1000px` | 学生“我的请求”改为上下排列；学生筛选区的单个字段最宽 `200px` |
| `≤920px` | 登录页变单栏，登录卡在说明之前 |
| `≤800px` | 公开教练资料主栏与侧栏合并 |
| `761–1200px` | 教练预约筛选行改为单列 |
| `≤760px` | 教练保存工具条改为底部横排；学生日期标题缩小 |
| `≤700px` | 学生页 workspace 内边距 `16px`，筛选和账户网格改一列，对话框表单内边距 `20px`；学生请求摘要和回复区改为单列；教练开放时间标题区改为单列 |
| `≤640px` | 内容内边距 `20px 16px`；卡片内边距 `16px`；筛选和表单改一列；首页角色卡单列（学生页的内边距和单列规则已由 `≤700px` 的页面样式先行覆盖） |
| `≤480px` | 公开资料进一步缩小头部和肖像 |

**不一致：** `responsive.css` 和 `design-system.css` 对同一断点重复定义；公开资料、学生页和教练页各自使用 `800/480px`、`1000/700px`、`760/761/1101px` 等独立断点。

## 10. 页面特有设计模式

### 10.1 角色入口

**已确立：** 居中的主容器（`--radius-dialog`，内边距 `40px 48px`，浅渐变底和 `--shadow`），品牌标志 `60px`，展示标题、说明文字和两个等权角色卡。角色卡最低 `184px`、`--radius-card`，图标 `64px`，标题 `24px`；hover 时上移 `2px`、底色 `#edf0e4`、出现品牌边框和 `--shadow`。背景保留低透明度冰鞋与雪花装饰。

### 10.2 登录页

**已确立：** 学生、教练、管理员共用一套结构（`scripts/pages/credentials.jsx`），只替换文案。桌面端左侧说明公开与登录后的能力差异，右侧是 `--radius-dialog` 的登录卡（内边距 `28px`、`--shadow`）。

### 10.3 学生预约页

**已确立：** 页面标题、欢迎区和主导航；未登录显示弱化时间表，登录后显示筛选和预约日历。筛选结果用 chip 和摘要回显，筛选面板使用下拉菜单样式。

### 10.4 教练工作台

**已确立：** 顶部是教练身份、待处理和预览等操作；下方主导航切换三类任务，保存工具条固定在右侧留白中。预约管理再用日历/列表和时间范围二级切换。这是交互密度最高的页面。

### 10.5 公开教练资料

**源码已确立，视觉未复核：** 顶部站点栏，主卡为肖像加简介，页面内分区导航，课程与价格侧栏在桌面端粘性定位。内容为空时隐藏相应分区并提供文字替代；页面有跳到正文的链接，教练照片有动态 alt。资料状态写在 `#dataNote` 中（`js/service/public-profile-page.js`），例如“本地示例资料 · 待教练确认”“公开资料 · 资历待核实”。

**已定（2026-12-19）：** 不向学生显示“示例资料 / 待核实”这类标注。**代码尚未跟上：** `#dataNote` 在三种情况下都会显示这类文字：接入账号服务时为“公开资料 · 资历待核实”，本地保存时为“当前站点保存资料 · 资历待核实”，本地示例时为“本地示例资料 · 待教练确认”。

### 10.6 管理端

**源码已确立，视觉未复核：** 单栏布局。顶部一行是返回链接和计数（原侧栏）；主区标题为“平台管理”，下面是教练、预约、冰场三张统计卡（`.admin-card`）。之后是管理面板区（`#adminProduct`，默认隐藏，接入账号服务时由 `js/admin/product-controller.js` 显示，同时隐藏“本地示例”提示和重置按钮）：用户与教练审批、用户资料、教练冰场授权、教练资料与课程、冰场资料与停场、Freestyle 场次与批量场次、预约记录与不可预约安排、导入旧资料（`.admin-product-panel`：`--radius-card`、内边距 `24px`）。本地示例模式下，最后显示“本地示例”提示卡（`#adminLocalNotice`）。表格区最大高 `460px`，表头粘性。

## 11. 无障碍现状

### 11.1 已有基础

- **已确立：** 页面使用语义化 `main`、`nav`、`section`、`form`、`fieldset`、`legend` 和原生 `<dialog>`。
- **已确立：** 多数输入有可见 label；图标按钮有 `aria-label`。
- **已确立：** 学生主导航使用 `role="tab"` 和 `aria-controls`；切换按钮维护 `aria-selected` / `aria-pressed`；弹层触发器维护 `aria-expanded` / `aria-controls`。
- **已确立：** 保存、筛选、预约反馈使用 `aria-live`；错误使用 `role="alert"`。
- **已确立：** 日期选择器支持方向键、Home、End、PageUp/PageDown 和 Enter，并管理 roving `tabIndex`（`js/ui/date-picker-model.js`、`js/ui/date-picker-menu.js`、`js/ui/date-picker-view.js`）。
- **已确立：** 共享确认弹窗关闭后焦点回到触发元素。
- **已确立：** 全局、液态切换和教练头部按钮都响应 `prefers-reduced-motion`。
- **已确立：** 公开教练资料页有 skip link。

### 11.2 风险与未验证项

- **不一致：** 焦点样式有两套：全局为 `3px #8a5a37`、偏移 `3px`（公开教练资料页的链接偏移 `5px`）；主导航、分段控件、日期导航、菜单项、历史请求折叠条等较新的组件为 `2px` 品牌色，偏移从 `-3px` 到 `4px` 不等。**已定（2026-12-19）：** 全站统一为 `2px` 品牌色焦点框。**代码尚未跟上：** `css/design-system.css` 的全局 `:focus-visible` 和 `css/public-profile.css` 的 `a:focus-visible` 仍是 `3px #8a5a37`。
- **不一致：** 教练主导航只有 `role="tablist"`，按钮没有 `role="tab"` / `aria-controls`，与学生端不同。
- **不一致：** 日历大量依赖颜色区分场馆与状态，虽有图例和文字，色觉缺陷下的辨识度未验证。
- **不一致：** `10–11px` 辅助字号仍较多。
- **不一致：** `window.confirm()` 与产品对话框的焦点、文案和外观不一致。
- **待定：** 颜色对比尚未做自动化 WCAG 测量；浅品牌色、muted 文字和半透明背景尤其需要检查。
- **待定：** 屏幕阅读器流程、对话框焦点回归、日历键盘体验尚未实测。

## 12. 已发现的主要不一致

| 设计项目 | 当前状态 | 证据 / 影响 | 下一步（尚未批准） |
| --- | --- | --- | --- |
| CSS 设计源 | 不一致 | 旧层、共享层、页面层三层并存，页面样式在共享层之后加载 | 确认是否逐步把最终值收敛到共享层 |
| 品牌色 vs 日历色 | 已定暂保留 | 场馆仍用高彩度蓝/绿/橙/紫 | 新增场馆的取色规则待定 |
| 字体 | 已定，代码未跟上 | 声明 Inter 但不加载；多套备选字体 | 已定用系统字体，另开任务去掉 Inter |
| 字重 | 不一致 | 新层主用 500/600，旧层大量 800/900 | 确认目标字重并清理未覆盖值 |
| 间距 | 不一致 | 有 token，但大量硬编码 | 确认哪些是页面特例 |
| 按钮形状与高度 | 不一致 | 8px 圆角为主，登录相关仍是胶囊；高度 32/40/44/46/48px 并存 | 决定允许哪些上下文变体 |
| 分段控件 | 遗留规则 | 共享层仍留着旧轨道规则（`#ebe7dc`、18px），实际页面多数已由新切换控件（`#eae5da`、胶囊）显示 | 确认后清理旧规则 |
| 焦点样式 | 已定，代码未跟上 | 3px 棕色与 2px 品牌色两套 | 已定统一为 2px 品牌色，另开任务修改 |
| 确认交互 | 已定，代码未跟上 | `<dialog>`、共享确认弹窗与 `window.confirm()` 并存 | 已定全部改用共享确认弹窗，另开任务修改 |
| 文案语言 | 已定暂不改 | 管理端 eyebrow、Freestyle 等英文 | 暂时保持现状 |
| 图标 | 不一致 | SVG 精灵图、CSS 图形、Unicode 字符混用 | 确定统一图标来源和尺寸/线宽 |
| 加载状态 | 不完整 | 有 busy 样式和文字状态，无统一加载组件 | 确定异步场景范围后再设计 |
| 公开资料与管理端 | 未复核 | 两页本次未实机渲染，管理端已重写 | 实机复核后补充 |

## 13. 设计决定

### 13.1 已定（Hazel，2026-12-19）

| 项目 | 决定 | 现有代码 |
| --- | --- | --- |
| 字体 | 使用系统字体，去掉 Inter（见 5.1） | 未跟上：三个 CSS 文件的字体栈仍以 `Inter` 开头 |
| 场馆颜色 | 暂时保留现有数值（见 4.3） | 已符合 |
| 文案语言 | 暂时保持现状，先不改中英文用词 | 已符合 |
| 确认对话框 | 全部改用 `js/ui/confirm-dialog.js`，不再用 `window.confirm()`（见 7.5） | 未跟上：8 处仍用 `window.confirm()` |
| 焦点样式 | 全站统一为 `2px` 品牌色焦点框（见 11.2） | 未跟上：全局和公开资料页仍是 `3px #8a5a37` |
| 公开教练页状态标注 | 不向学生显示“示例资料 / 待核实”这类标注（见 10.5） | 未跟上：`#dataNote` 仍会显示“资历待核实”或“待教练确认” |

修改代码属于后续单独的任务，本文只记录决定。

### 13.2 仍待确认

1. **TBD：新增场馆的取色规则。** 新场馆如何分配颜色，是否需要图案或文字冗余？
2. **TBD：公开教练页认证徽章的含义。** 徽章代表什么，由谁确认？

## 14. 建议机会（未批准）

1. **建议：建立“最终 token → 组件 → 页面特例”的三层清单。** 先记录当前最终计算值，再逐步减少旧文件的覆盖关系，不需要一次性重构所有 CSS。
2. **建议：实机复核公开教练页和管理端。** 这两页的“已确立”目前只有源码依据。
3. **建议：按 13.1 的决定另开任务修改代码。** 涉及字体、焦点框、确认弹窗和公开页标注。
4. **建议：做一次颜色对比和非颜色信息审计。** 重点检查 muted 文字、浅绿色 chip、场馆色和不可预约状态。
5. **建议：清理旧分段控件规则。** 新切换控件已覆盖实际页面，旧规则可以在确认后删除。

## 15. 给未来开发者 / AI 的执行准则

1. 界面、文案、交互和动效按 `docs/product-design.md` 开发和验收；具体数值看 `css/design-system.css`。
2. 不要把 `base.css` 里的旧蓝色 token 当作品牌规范；先看最终层叠和 `design-system.css`，再看页面样式是否覆盖。
3. 优先复用 `--bg / --surface / --text / --brand / --line`、圆角、阴影和间距 token，不新增近似硬编码色值。
4. 场馆色属于信息编码，只从 `js/core/config.js` 和 `js/ui/location-colors.js` 取，不用于普通按钮、营销卡或插画。
5. 主要可点击控件保持至少 `44px` 高；使用其他高度时说明上下文依据。
6. 新的业务文字优先用 DOM API / `textContent`；需要 HTML 模板时用 `js/ui/safe-html.mjs`。
7. 新交互必须提供 hover、focus-visible、disabled、错误和空状态；异步操作还需明确处理中、成功、失败和结果未知。
8. 新的选择类切换优先复用 `js/ui/liquid-switch-motion.js`（水滴切换是已确认保留的设计）；新的确认交互用 `js/ui/confirm-dialog.js`，不要再写 `window.confirm()`。
9. 新代码使用系统字体栈和 `2px` 品牌色焦点框，不再新增 `Inter` 或 `3px #8a5a37` 的写法。
10. 页面级 CSS 只负责布局特例；共享视觉规则放在 `css/design-system.css`。
11. 只做桌面端；不要根据桌面截图推断移动端可用，也不要主动做移动端改动。
12. 每次设计决定被确认后，更新本文对应状态和实现引用。
