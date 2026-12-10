# 开发与构建检查

使用 `package.json` 要求的 Node 24.22.1 或更新兼容版本。`esbuild` 用于入口／测试 bundle，`jsdom` 用于 DOM 行为测试；两者都是开发依赖。锁文件保留全部平台 optional 包，不按当前 Mac 平台裁剪。无 npm 的既有依赖环境可直接执行下列 Node 命令，无需重新安装。

```sh
node scripts/run-tests.mjs
node scripts/check-modules.mjs
node tests/module-architecture.mjs
git diff --check
```

`run-tests.mjs` 自动发现 tests 根目录的 `.js`／`.mjs`，按文件名排序，每组单独启动 Node 进程。失败后继续其它组，最后统一非零退出。不要把多组 import 到同一进程来提速：DOM globals、模块缓存和测试 clock 必须隔离。新增 support／fixture 放子目录，新增可执行组放 tests 根目录。真实浏览器组以 `-browser.mjs` 结尾，使用 `node scripts/run-tests.mjs --browser` 显式执行，并遵守各组自己的准备要求。专项直接执行对应测试文件。

`check-modules.mjs` 检查 js、server、tests、scripts 下所有 JS 语法，并从全部 HTML 发现本地 module script。七个现有入口在同一次 esbuild 调用中构建，每个入口仍产生完整独立 bundle；不启用 splitting、不执行应用、不写 bundle 文件。保留 `platform: browser`，因此 Node-only 依赖不能混入浏览器入口。`outbase` 保留目录层级，使不同目录的同名入口不会互相覆盖。静态架构及环检查由 `tests/module-architecture.mjs` 继续承担。

测试专用 owner 能力只由 `tests/fixtures/owner-build.mjs` 注入测试 bundle。其它源码 instrumentation 用 `source-transform.mjs` 校验锚点恰好一次；生产声明改变时应明确失败并复核测试端口，不能静默丢失 instrumentation，更不能在夹具中补写缺失的生产行为。学生草稿捕获由真实 service controller 执行，夹具只提供拒绝、身份投影及观察端口。

账户 support 可以在单个测试进程内按模式复用不可变编译文本；每次 page 仍重新创建后端、DOM、session、client 和 owner，并在独立 window 中求值。不得缓存求值后的 app 或状态。其它已有 support 的差异包含真实角色、事务或 transport 合同，不强行合并。

工具侧专项：

```sh
node tests/cleanup-tooling-build-check.mjs
node tests/cleanup-tooling-fixtures.mjs
node tests/student-account-exit.mjs
node tests/student-experience-drafts.mjs
```

这些检查不提供真实 HTTP、cookie 或浏览器布局证据。完整组合回归与隔离 Chrome 检查由整合方执行；不要用 jsdom 的矩形 stub 或注入 transport 冒称真实浏览器／TCP。
