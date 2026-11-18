# 管理员页面

内部专用登录 `/admin/login/`，工作台 `/admin/` 或 `/admin/index.html`，不在公开首页、学生／教练入口或公共导航显示。真实服务的管理HTML（包括canonical别名）匿名401、非管理员403，管理API另行校验当前管理员权限；无公开管理员注册／自助升级。真实服务需要管理员登录；页面从已确认的管理资料读取用户、教练、冰场、场次、独立授权、预约和不可预约安排。连接或权限失败不会切换到本地示例。页面保留米白绿主题，不包含 OJO 大视觉方案。

## 日常操作

- 用户：选择姓名／邮箱，审核待批准教练，暂停或恢复账户，编辑姓名及角色。自降、最后管理员等限制由服务器判定。批准账户不会自动获得任何冰场授权。
- 冰场授权：分别选择教练、冰场及批准／暂停／移除。每场单独保存，变更不会取消既有预约。
- 教练资料：选择教练，修改姓名、简介、照片网址、年份、出行安排等。授课冰场用目录复选框，常用冰场从已选地点选择；原先保存的其它地点明确标注。授课项目和专长每行一项。课程用“添加课程／移除此课程”及名称、分钟、价格控件，不要求填写标识或 JSON。既有课程标识和未知元数据保留，新课程自动创建稳定标识。基础价的分钟单位按原资料显示并保留。没有照片上传服务，网址保存不代表上传。资料变价不会改变既有预约价格；删除被引用课程等操作可能被服务拒绝。
- 冰场资料：新建或选择冰场，编辑名称、地址、启用状态。“添加停场安排”逐行填明确日期和开始／结束；“至当日结束”表示 24:00，不代表跨日或每周重复。已有预约引用的场名不能直接改名。停场／停用不会取消预约。
- Freestyle 场次：新建或在列表点“编辑”，填写冰场、日期、开始、结束、名称及可选价格／容量／启用。已有场次保持同一标识，保存其余场次不受影响。时间使用原站共享时间控件，支持明确 24:00。高级折叠区才使用可选批量 JSON；没有另创重复规则。
- 预约、取消记录、不可预约及排程占用可搜索查看。没有管理员全局取消、改期或改价入口，不增加取消豁免。

## 旧资料追加

1. 在原来使用的网址打开本地管理员页，点击“导出已保存本地资料”。确认浏览器确实保存了文件，并妥善保管其中的联系人、照片和原始内容。服务模式不读取旧网址浏览器资料，也不自动搬迁。
2. 在真实服务管理员页选择该 JSON 文件，或展开粘贴已有导出。读取文件只在本页处理，尚未发送或追加。每位旧教练用姓名／邮箱下拉选择真实教练；历史预约与请求可以明确选择学生。默认不关联，绝不按邮箱自动认领。
3. 点击“检查导入”才向服务发送资料。结果显示数量及可读问题；检查本身不追加业务记录，但服务可记录检查回执。资料或对应关系改变后必须重新检查。
4. 检查通过后勾选确认，再点“确认追加”。只追加经过检查的内容，重复记录、已存在教练资料、时间冲突等会拒绝或显示问题；不会清空或覆盖真实资料。无需查看原始标识或构造映射 JSON。详细服务回执可按需展开。

备份为 `icecoach-local-backup` v1：可导入的 v2 `source`、照片／未知数据、以及含四个已知保存 key 原文的私密 `privateTrace`。普通导入只发送 source 与明确映射，不发送 privateTrace。导出不安装示例、不扫存储、不写入／删除／联网；只在用户点击时使用 strict 读取。缺少 key 与存储访问失败不同：任何读取失败拒绝完整备份；可读取但格式损坏的原文可备份，标明暂不可导入。超过 20 MiB 拒绝且不截断。服务现有请求上限 2 MiB，较大的完整备份可能不能一次导入；页面显示真实错误并保留文件，不称作已迁移。

## 保存、确认和恢复

每份表单独立保留输入。提交后仍可编辑，回包不会覆盖之后输入或其它表单。切换对象前需保存、确认上次结果，或明确放弃本表单修改。网络结果未知时，使用“确认上次操作”，重复使用原操作，不能盲目提交第二次。已保存但页面未同步时先刷新核对。冲突时刷新，再明确核对并合并最新资料，保留已改字段后重新提交。

登录／账号／角色改变会停用并清除旧私有表单、映射标签和表格，要求登录或重新载入。销毁后的迟到响应不改变 DOM；重建不会重复绑定。表单有标签、错误状态、保存状态提示和键盘提交；错误不会夺走其它表单或后来输入的焦点。

本地模式保留示例及直接 `resetDemoData` 原契约。普通“恢复示例”点击先打开有名称的确认窗口，明确说明将覆盖本浏览器资料（含预约和排期），要求先下载并确认备份。取消或 Escape 不写入；只有确认才执行。失败可能已经改变当前页面内资料或部分已保存资料，反馈要求检查备份与重试，不谎称全部未改变。服务模式隐藏并再次拒绝重置；不操作真实数据库。

## 空真实 DB：本地 operator 初始化首个管理员

需要 Node24.22.1，使用和产品服务相同的**绝对、站点外** DB 路径。此命令只供获授权的本地 operator 显式调用；产品启动、signup、页面刷新都不会自动创建 admin，也没有默认管理员密码。

```sh
# 示例：交互 shell 静默读入；密码不写入命令历史、argv 或环境变量。
read -r -s ADMIN_INIT_PASSWORD
printf '\n'
printf '%s' "$ADMIN_INIT_PASSWORD" | node scripts/product-admin.mjs bootstrap \
  --database /absolute/private/directory/product.sqlite \
  --name 'Administrator Name' --email admin@example.com --password-stdin
unset ADMIN_INIT_PASSWORD
node scripts/product-db.mjs validate --database /absolute/private/directory/product.sqlite
```

然后启动已组合的服务，用该邮箱与自己选择的密码访问 `/admin/login/`。CLI 输出只含 public user DTO，不输出密码/hash/token，不自动登录。密码沿认证模块的 12–128 字符校验及独立盐 scrypt，只从专门 stdin flag 读取；拒绝 TTY 回显、额外密码参数、多行/过长/非法输入。仅去掉管道的一个末尾换行，保留密码空格。

scrypt 在事务前完成；`BEGIN IMMEDIATE` 内重查任何 admin（包括 suspended/pending）及规范化邮箱，再原子 createUser + audit。只要已有 admin 就拒绝再次 bootstrap；不会把同邮箱普通用户升权或覆盖，也不提供密码重置/MFA/邮件规则。两个进程竞争最多一个成功。工作区/预约 revision 和已有用户资料不变，audit 失败则用户创建回滚。A 自己的正常 schema init/migrations 仍由 openProductStore 管理，不修改 A 文件。

既有 synthetic seed 体验保留；seed 已有管理员时 CLI 应拒绝，不能借此替换。对真实已有库的管理需要 operator 自身授权；worker 测试只操作新临时 SQLite。

## 维护与验证

管理控制器只拥有本页草稿，业务事实归 C immutable owner。读 `readConfirmedServiceProjection`；写使用 awaited `executeServiceCommand`／`saveAdminCoachProfile`，按 typed receipt 的 `.ok === true`、`committed`、`applied` 处理。结果未知保留 C opaque operation 原 key 重试；409 需要明确刷新／合并，不自动重发。角色 DTO 不包含密码散列或令牌，外部文本经 DOM/textContent 渲染。

专项测试：

- `product-admin-controller.mjs`：真实 DOM 绑定、拒绝／冲突／未知回执、同 key 重试、行控件稳定标识与未知字段、保存后输入、文件读取竞争、显式映射、跨账号／销毁／重建隔离。
- `product-admin-service.mjs`：实际 C entry/client/owner → A HTTP listener/auth → B handlers → 临时 SQLite；无 TCP。覆盖审批、逐场授权且保留预约、资料变价、真实场次、导出文件到追加导入、显式学生归属、提交后 502 同 key 重试、权限撤销。
- `product-admin-export.mjs`：四 key 零写入，旧数组／v2 单一 codec、照片／未知字段／私密原文、读取失败与 memory fallback 隔离、损坏与体积限制。
- `product-admin-static.mjs`、`admin-reset-controller.mjs`：真实静态 gate、本地下载、命名确认取消／确认、原部分失败回执及单次／销毁绑定。直接函数业务断言保留；旧点击 setup 已按明确确认要求迁移。
- `product-admin-provisioning.mjs`：临时 SQLite、stdin 密码、重复／停用管理员／邮箱冲突、audit 回滚、业务保留、无秘密输出及双进程唯一性。

当前代码直接运行已组合的服务接口。本地导出用 strict 读取和唯一 domain codec；source receiver、typed receipt 与状态提交归共享 owner，页面不绕过。现有 URL 与入口结构保持；后续排队的登录／公开表／admin 入口调整尚未作为当前行为交付。实际 TCP/headless 验收应附对应源码和日志，不能由 jsdom 或历史 worker 结果代替。
