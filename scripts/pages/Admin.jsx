export function AdminPage() {
  return (
    <>

        <main className="app-shell admin-app-shell">
          <Sidebar />

          <section className="workspace">
            <section id="adminView" className="view active" aria-labelledby="adminHeading">
              <div className="section-header">
                <div>
                  <p className="eyebrow">Admin dashboard</p>
                  <h2 id="adminHeading">平台管理</h2>
                </div>
                <button id="resetDemo" className="ghost-button" type="button">重置本地示例</button>
              </div>

              <div className="admin-grid">
                <article className="admin-card">
                  <p className="eyebrow">Coaches</p>
                  <strong id="adminCoachCount">0</strong>
                  <span>管理教练资料、照片、授课地点和课程价格；可批准、暂停或移除教练在各冰场的授课权限。</span>
                </article>
                <article className="admin-card">
                  <p className="eyebrow">Bookings</p>
                  <strong id="adminBookedCount">0</strong>
                  <span>查看学生预约、取消记录和临时不可预约时段。</span>
                </article>
                <article className="admin-card">
                  <p className="eyebrow">Rinks</p>
                  <strong id="adminRinkCount">0</strong>
                  <span>维护可授课冰场列表和后续扩展规则。</span>
                </article>
              </div>
    <Administration />
    <section id="adminLocalNotice" className="admin-rule-card"><strong>本地示例</strong><p>当前资料仅保存在这个网址的浏览器中。可导出备份，再主动导入账号服务。</p><button type="button" id="adminExportLocal">导出已保存本地资料</button><p id="adminExportStatus" role="status" aria-live="polite"></p><p className="admin-help">备份含联系方式和照片，请妥善保管，不要公开分享。</p></section><p id="adminResetReceipt" role="status" aria-live="polite"></p><section className="admin-rule-card"><strong>场次与行程安排</strong><span>课程不能跨越 Freestyle Session；同一冰场的连续课程不强制额外休息。跨冰场切换时间与准备时间按教练已保存的行程安排校验。</span></section></section></section></main>
        <AdminResetDialog />

    </>
  );
}

function Administration() {
  return (
    <section id="adminProduct" hidden aria-label="账号服务管理"><div className="admin-actions"><button type="button" id="adminRefresh">刷新资料</button><span id="adminRevision"></span></div><p id="adminNotice" role="status" aria-live="polite" tabIndex="-1"></p><div id="adminIdentityRecovery" hidden><a href="login/index.html">重新登录管理员账号</a> <button type="button" id="adminReload">重新载入</button></div><nav className="admin-section-nav" aria-label="管理区域"><a href="#usersHeading">用户</a><a href="#permissionHeading">冰场授权</a><a href="#profileHeading">教练资料</a><a href="#rinkHeading">冰场</a><a href="#sessionsHeading">场次</a><a href="#recordsHeading">预约记录</a><a href="#legacyHeading">导入旧资料</a></nav>
    <section className="admin-product-panel"><h3 id="usersHeading">用户与教练审批</h3><label>搜索姓名、邮箱或状态<input id="adminUserFilter" type="search" /></label><div id="adminUserList" className="admin-table-region"></div>
    <form data-admin-form="user" aria-labelledby="userHeading"><h3 id="userHeading">用户资料</h3><p className="admin-help">账户审批与冰场授权分别管理。暂停账户不会取消既有预约。</p><div className="admin-form-grid">
    <label>选择用户<select name="userId" required></select></label>
    <label>姓名<input name="name" type="text" required maxLength="100" /></label>
    <label>角色<select name="role"><option value="student">学生</option><option value="coach">教练</option><option value="admin">管理员</option></select></label>
    <label>账户状态<select name="status"><option value="active">启用／批准</option><option value="pending">待审核</option><option value="suspended">暂停</option></select></label>
    </div><div className="admin-actions"><button type="submit" className="primary-button">保存用户</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    </section><section className="admin-product-panel">
    <form data-admin-form="permission" aria-labelledby="permissionHeading"><h3 id="permissionHeading">教练冰场授权</h3><p className="admin-help">仅影响该教练在此冰场的新安排，既有预约保持不变。</p><div className="admin-form-grid">
    <label>教练<select name="coachId" required></select></label>
    <label>冰场<select name="rinkId" required></select></label>
    <label>此冰场权限<select name="status"><option value="approved">批准</option><option value="suspended">暂停</option><option value="removed">移除</option></select></label>
    </div><div className="admin-actions"><button type="submit" className="primary-button">保存此场授权</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    <div id="adminPermissionList" className="admin-table-region"></div></section><section className="admin-product-panel">
    <form data-admin-form="profile" aria-labelledby="profileHeading"><h3 id="profileHeading">教练资料与课程</h3><p className="admin-help">保存期间可以继续输入，新的修改会保留。</p><div className="admin-form-grid">
    <label>选择教练<select name="coachId" required></select></label>
    <label>公开姓名<input name="name" type="text" required maxLength="100" /></label>
    <label>简介标题<input name="subject" type="text"  /></label>
    <label>城市<input name="city" type="text"  /></label>
    <label>个人简介<textarea name="bio" rows="3" ></textarea></label>
    <label>照片网址<input name="photoUrl" type="text" placeholder="https://… 或 /assets/…" /></label><p className="admin-help">当前使用照片网址，不提供文件上传。</p><input type="hidden" name="servedRinks" /><fieldset className="admin-wide"><legend>授课冰场</legend><div data-editor="servedRinks"></div></fieldset><label>常用冰场<select name="homeRink" ></select></label>
    <label><span data-rate-label="">每 30 分钟基础价格</span><input name="rate" type="number" required min="1" step="1" /></label><input type="hidden" name="basePriceUnitMinutes" /><div className="admin-wide"><h4>课程</h4><p className="admin-help">调整课程价格不会改变已经预约的价格。</p><input type="hidden" name="lessonOptions" /><div data-editor="lessonOptions"></div><button type="button" data-add-lesson="">添加课程</button></div><label>授课项目（每行一项）<textarea name="teachingDisciplines" rows="3" ></textarea></label>
    <label>专长（每行一项）<textarea name="specialties" rows="3" ></textarea></label>
    <label>自定义专长（每行一项）<textarea name="customSpecialties" rows="3" ></textarea></label>
    <label>要展示的自定义专长（每行一项）<textarea name="selectedCustomSpecialties" rows="3" ></textarea></label>
    <label>开始滑冰年份<input name="skatingStartYear" type="number" step="1" /></label>
    <label>开始执教年份<input name="coachingStartYear" type="number" step="1" /></label>
    <label>可赴其它冰场<input name="travelsToOtherRinks" type="checkbox"  /></label>
    <label>出行安排说明<textarea name="travelConditions" rows="3" ></textarea></label>
    <label>取消需提前多少分钟（可留空）<input name="cancellationLeadMinutes" type="number" min="0" step="any" /></label>
    </div><div className="admin-actions"><button type="submit" className="primary-button">保存教练资料</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    </section><section className="admin-product-panel">
    <form data-admin-form="rink" aria-labelledby="rinkHeading"><h3 id="rinkHeading">冰场资料</h3><p className="admin-help">停场或暂停冰场不会取消既有预约。</p><div className="admin-form-grid">
    <label>选择冰场<select name="id" ></select></label>
    <label>冰场名称<input name="name" type="text" required maxLength="200" /></label>
    <label>地址<textarea name="address" rows="3" ></textarea></label>
    <label>启用冰场<input name="active" type="checkbox"  /></label><input type="hidden" name="closures" /><div className="admin-wide"><h4>停场日期与时间</h4><div data-editor="closures"></div><button type="button" data-add-closure="">添加停场安排</button></div></div><div className="admin-actions"><button type="submit" className="primary-button">保存冰场</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    <div id="adminRinkList" className="admin-table-region"></div></section><section className="admin-product-panel">
    <form data-admin-form="sessions" aria-labelledby="sessionsHeading"><h3 id="sessionsHeading">Freestyle 场次</h3><p className="admin-help">选择已有场次可修改；新建场次需明确日期，不设置自动重复。</p><div className="admin-form-grid">
    <label>选择场次<select name="sessionId" ></select></label>
    <label>冰场<select name="sessionRinkId" required></select></label>
    <label>日期<input name="sessionDate" type="date" required /></label>
    <label>开始<input name="sessionStart" type="time" required step="60" /></label>
    <label>结束<input name="sessionEnd" type="time" required step="60" /></label>
    <label>至当日结束（24:00）<input name="sessionDayEnd" type="checkbox"  /></label>
    <label>场次名称<input name="sessionName" type="text" required /></label>
    <label>价格（可留空）<input name="sessionPrice" type="number" min="0" step="0.01" /></label>
    <label>容量（可留空）<input name="sessionCapacity" type="number" min="0" step="1" /></label>
    <label>启用场次<input name="sessionActive" type="checkbox"  /></label><input type="hidden" name="sessions" /></div><div className="admin-actions"><button type="submit" className="primary-button">保存场次</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    <div id="adminSessionList" className="admin-table-region"></div><details><summary>高级：批量导入明确日期场次</summary>
    <form data-admin-form="sessionBatch" aria-labelledby="sessionBatchHeading"><h3 id="sessionBatchHeading">批量场次</h3><p className="admin-help">只更新所列场次，其它场次保留。格式示例见下方。</p><div className="admin-form-grid">
    <label>场次 JSON 数组<textarea name="sessionsBatch" rows="3" ></textarea></label>
    </div><div className="admin-actions"><button type="submit" className="primary-button">提交批量场次</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    <button type="button" id="adminSessionPreview">预览批量内容</button><pre id="adminSessionPreviewResult" aria-live="polite"></pre><p className="admin-help">{'[{"rinkId":"冰场标识","date":"2035-01-08","start":"09:00","end":"12:00","name":"Freestyle","price":0,"capacity":20,"active":true}]'}</p></details></section>
    <section className="admin-product-panel"><h3 id="recordsHeading">预约记录与不可预约安排</h3><p>可查看取消记录。此页面不取消或改动课程；冰场、授权和课程资料的变更不会取消既有预约。</p><label>搜索教练、日期、学生或状态<input id="adminRecordFilter" type="search" /></label><div id="adminRecordList" className="admin-table-region"></div></section><section className="admin-product-panel">
    <form data-admin-form="legacy" aria-labelledby="legacyHeading"><h3 id="legacyHeading">导入旧资料</h3><p className="admin-help">先回到原来使用的网址，在管理员页导出本地资料，再选择文件。检查会发送所选资料进行核对，确认前不追加课程或预约。</p><div className="admin-form-grid"><div className="admin-wide"><label>选择旧资料文件<input type="file" id="adminLegacyFile" accept="application/json,.json" /></label><p id="adminLegacyFileStatus" role="status" aria-live="polite"></p><details><summary>或粘贴已有导出内容</summary><label>已有导出内容<textarea name="source" rows="3" ></textarea></label></details><div id="adminLegacySummary" role="status"></div><fieldset><legend>旧教练对应哪位教练</legend><div data-editor="coachMapping"></div></fieldset><fieldset><legend>历史预约与请求对应哪位学生（可不关联）</legend><p className="admin-help">不关联时保留原联系人，不会按邮箱自动认领。</p><div data-editor="studentMapping"></div></fieldset></div><input type="hidden" name="coachMapping" /><input type="hidden" name="studentMapping" /></div><div className="admin-actions"><button type="submit" className="primary-button">检查导入</button><button type="button" data-retry="" hidden>确认上次操作</button><button type="button" data-rebase="" hidden>核对并合并最新资料</button><button type="button" data-discard="">放弃本表单修改</button></div><p data-feedback="" role="status" aria-live="polite" tabIndex="-1"></p><details className="admin-diagnostics"><summary>查看详细回执</summary><pre data-result="" hidden></pre></details></form>
    <label className="admin-confirm"><input type="checkbox" id="adminImportConfirm" /> 我已核对检查结果，确认追加这些资料</label><button type="button" id="adminApplyImport" disabled>确认追加</button></section></section>
  );
}

function Sidebar() {
  return (
    <aside className="sidebar" aria-label="Application navigation">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
        </div>
        <div>
          <p className="eyebrow">冰场预约</p>
          <h1>滑冰课程预约</h1>
        </div>
      </div>

      <nav className="role-page-nav" aria-label="页面导航">
        <span>管理员页面</span>
        <a className="role-home-link" href="../index.html">返回角色入口</a>
      </nav>

      <section className="sidebar-panel" aria-label="今日概览">
        <p className="panel-label">本周状态</p>
        <div className="stat-grid">
          <div>
            <strong id="availableCount">0</strong>
            <span>可预约</span>
          </div>
          <div>
            <strong id="bookedCount">0</strong>
            <span>已预订</span>
          </div>
        </div>
      </section>
    </aside>
  );
}

function AdminResetDialog() {
  return (
    <dialog id="adminResetDialog" aria-labelledby="adminResetHeading" aria-describedby="adminResetWarning">
      <h2 id="adminResetHeading">恢复本地示例？</h2>
      <p id="adminResetWarning">将覆盖此浏览器已保存的资料，包括预约和排期。请先下载并确认备份。是否继续恢复示例？</p>
      <div className="admin-actions"><button type="button" id="adminResetCancel">取消，保留资料</button><button type="button" id="adminResetConfirm">已确认备份，恢复示例</button></div>
    </dialog>
  );
}

