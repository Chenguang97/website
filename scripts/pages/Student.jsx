export function StudentPage() {
  return (
    <>

        <main className="app-shell student-app-shell">
          <section className="workspace">
            <div className="student-workspace-container">
            <section id="studentView" className="view active" aria-labelledby="studentHeading">
              <Welcome />



              <div className="student-workspace-tools">
              <Navigation />
              </div>

              <BookLessons />

              <Requests />

              <MyBookings />

              <Account />
            </section>
            </div>
          </section>
        </main>

        <BookingDialog />

        <StudentSlotOptionsDialog />

        <BookingDetailsDialog />

        <StudentChangeDialog />
        <StudentRequestDialog />
        <StudentDirectBookingDialog />
        <StudentWaitlistDialog />
        <StudentPasswordDialog />
        <StudentHistoryDetailsDialog />

    </>
  );
}

function BookLessons() {
  return (
    <section className="student-tab-panel active" id="studentBookPanel" role="tabpanel" aria-labelledby="studentBookPanelTab" data-student-content="studentBookPanel">
      <div className="student-schedule-panel">
        <div className="student-panel-heading student-request-heading">
          <h3>预约课程</h3>
          <div id="studentRequestEntry" className="student-request-heading-actions">
            <button className="ghost-button" type="button" data-action="new-student-request" hidden><svg className="student-request-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M20 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 18 0Z"/><path d="M8 11h8m-4-4v8"/></svg><span>特殊约课</span></button>
            <a id="studentRequestServiceLink" className="ghost-button" hidden>服务版特殊约课</a>
            <a id="studentRequestLogin" className="ghost-button" href="login/index.html" hidden>登录后特殊约课</a>
          </div>
        </div>
      <div id="studentControls" className="student-controls">
        <fieldset className="student-filter-group">
          <legend>教练</legend>
          <div className="student-filter-compact">
            <input id="studentCoachSearch" aria-label="搜索和筛选教练" aria-expanded="false" aria-controls="studentCoachFilterPanel" type="search" placeholder="搜索教练" />
          </div>
          <div id="studentCoachChips" className="student-filter-chips" aria-label="已选教练"></div>
          <p id="studentCoachFilterSummary" className="student-filter-summary">已选 3 位教练</p>
          <div id="studentCoachFilterPanel" className="student-filter-panel is-hidden">
            <div id="studentCoachFilterGroup" className="student-filter-options"></div>
            <button className="ghost-button student-filter-toggle" type="button" data-student-filter-panel="coach">应用筛选</button>
          </div>
        </fieldset>
        <fieldset className="student-filter-group">
          <legend>冰场</legend>
          <div className="student-filter-compact">
            <input id="studentRinkSearch" aria-label="搜索和筛选冰场 / Zoom" aria-expanded="false" aria-controls="studentRinkFilterPanel" type="search" placeholder="搜索冰场 / Zoom" />
          </div>
          <div id="studentRinkChips" className="student-filter-chips" aria-label="已选冰场"></div>
          <p id="studentRinkFilterSummary" className="student-filter-summary">已选 4 个冰场</p>
          <div id="studentRinkFilterPanel" className="student-filter-panel is-hidden">
            <div id="studentRinkFilterGroup" className="student-filter-options"></div>
            <button className="ghost-button student-filter-toggle" type="button" data-student-filter-panel="rink">应用筛选</button>
          </div>
        </fieldset>
        <label>
          课程时长
          <select id="studentLessonDurationFilter">
            <option value="all">全部时长</option>
          </select>
        </label>

      </div>
      <button id="studentRequestHint" className="student-request-hint" type="button" data-request-workspace-link="" hidden><span data-request-hint-text=""></span><span className="student-request-hint-link">查看我的请求 ›</span></button>
      <div className="student-calendar-workspace">
      <div id="studentCalendarToolbar" className="student-calendar-toolbar">
        <div className="student-date-navigation">
          <p className="date-navigation-heading student-view-date-range">
            <button id="studentDateTrigger" type="button" aria-labelledby="studentViewDateRange" aria-label="选择日期" title="选择日期" aria-haspopup="dialog" aria-expanded="false" aria-controls="studentDatePopover" className="date-navigation-title">
              <svg className="date-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#calendar-grid"/></svg>
              <span id="studentViewDateRange" className="date-navigation-label" aria-live="polite" aria-atomic="true"></span>
              <svg className="date-navigation-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
            </button>
          </p>
          <div className="date-navigation-actions" role="group" aria-label="日期导航">
            <button type="button" data-action="student-week" data-offset="-7" aria-label="上一周" className="date-nav-button date-nav-arrow date-nav-previous">‹</button>
            <button type="button" data-action="student-today" className="date-nav-button date-nav-today">今天</button>
            <button type="button" data-action="student-week" data-offset="7" aria-label="下一周" className="date-nav-button date-nav-arrow date-nav-next">›</button>
          </div>
          <div id="studentDatePopover" className="coach-schedule-date-popover student-date-popover" role="dialog" aria-label="选择日期" hidden></div>
        </div>
        <div className="student-view-mode-control" aria-label="查看方式">
          <div className="student-view-mode-buttons" role="group" aria-label="选择日视图或周视图">
            <button className="student-view-mode-button" type="button" data-action="set-student-view-mode" data-view-mode="day" aria-pressed="false">日视图</button>
            <button className="student-view-mode-button active" type="button" data-action="set-student-view-mode" data-view-mode="week" aria-pressed="true">周视图</button>
          </div>
        </div>
        <button className="ghost-button student-all-day" type="button" data-action="student-show-all-day">显示全天</button>
      </div>
      <div id="studentDayAvailability" className="student-day-availability is-hidden" aria-live="polite"></div>
      <div id="studentSlots" className="booking-grid" aria-live="polite"></div>
      </div>
      <p className="student-booking-note">课程需至少提前 2 小时预约 · 冰票另购</p>
      </div>
    </section>
  );
}

function Requests() {
  return (
    <section className="student-tab-panel" id="studentRequestsPanel" role="tabpanel" aria-labelledby="studentRequestsPanelTab" data-student-content="studentRequestsPanel">
      <div className="student-simple-panel">
        <section id="studentSpecialRequests" className="student-special-requests student-request-section" aria-labelledby="studentRequestWorkspaceTitle" tabIndex="-1">
          <div className="student-panel-heading student-request-title"><h3 id="studentRequestWorkspaceTitle">我的请求</h3><span id="studentRequestDemoTag" className="student-demo-tag" title="示例与对话仅保存在此浏览器，未发送真实请求。" hidden>本地 Demo</span></div>
          <div id="studentRequestAccess">
            <p id="studentRequestAccessMessage" role="status">本地演示未连接约课服务，请使用服务版发起请求。</p>
          </div>
          <p id="studentSpecialMessage" role="status"></p>
          <section id="studentServiceRecords" hidden aria-label="约课请求与候补">
            <div className="student-discussion-heading"><p>商议不占用时段，双方确认前保留原预约。</p><div className="student-request-entry-actions"><button className="ghost-button" type="button" data-student-service="refresh" data-request-refresh="">刷新对话</button><button className="primary-button" type="button" data-action="new-student-request">申请特殊约课</button></div></div>
            <details className="student-special-section">
              <summary>向多位教练发起商议</summary>
              <fieldset className="student-filter-group">
                <legend>选择教练</legend>
                <select id="multiCoachRequestTargets" multiple hidden aria-label="本次商议的教练"></select>
                <div id="studentRequestTargetChoices" className="student-request-targets" role="group" aria-label="选择本次商议的教练"></div>
                <p>每位教练分别商议，达成一项不会自动结束其他商议。</p>
                <button className="ghost-button" type="button" data-action="send-multi-coach-request">填写各教练的商议方案</button>
              </fieldset>
            </details>
            <div id="studentRequestFeedback" role="status" aria-live="polite"></div>
            <div id="studentRequests"></div>
            <details className="student-waitlist-section" data-waitlist="">
              <summary>我的候补</summary>
              <p>没有合适时段时可以登记候补。候补不占用课程；邮件和短信通知尚未接通。</p>
              <button className="ghost-button" type="button" data-action="subscribe-opening">登记候补</button>
              <div id="studentWaitlists"></div>
            </details>
          </section>
        </section>
      </div>
    </section>
  );
}

function MyBookings() {
  return (
    <section className="student-tab-panel" id="studentBookingsPanel" role="tabpanel" aria-labelledby="studentBookingsPanelTab" data-student-content="studentBookingsPanel">
                <div className="student-simple-panel">
                  <div className="student-panel-heading"><h3>我的预约</h3></div>
                  <div id="studentHistoryControls" className="student-history-controls">
    <label>预约状态<select id="studentHistoryStatus"><option value="all">全部状态</option><option value="upcoming">未结束</option><option value="completed">已结束</option><option value="cancelled">已取消</option></select></label>
    <div className="student-view-mode-buttons student-history-view-switch view-icon-switch" role="group" aria-label="我的预约查看方式"><button type="button" className="student-view-mode-button" data-history-view="calendar" aria-pressed="false"><svg className="control-view-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#view-calendar"/></svg><span>日历</span></button><button type="button" className="student-view-mode-button active" data-history-view="list" aria-pressed="true"><svg className="control-view-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#view-list"/></svg><span>列表</span></button></div>
    <p id="studentHistorySummary" role="status"></p><p id="studentHistoryLater" className="heading-note" hidden></p></div>
                  <div id="studentHistoryCalendarNavigation" className="student-history-calendar-navigation" hidden>
                    <p className="date-navigation-heading student-history-week-title">
                      <button id="studentHistoryDateTrigger" type="button" aria-labelledby="studentHistoryWeekTitle" title="选择预约周" aria-label="选择预约周" aria-haspopup="dialog" aria-controls="studentHistoryDatePopover" aria-expanded="false" className="date-navigation-title">
                        <svg className="date-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#calendar-grid"/></svg>
                        <span id="studentHistoryWeekTitle" className="date-navigation-label" aria-live="polite" aria-atomic="true"></span>
                        <svg className="date-navigation-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
                      </button>
                    </p>
                    <div className="date-navigation-actions" role="group" aria-label="预约周导航">
                      <button type="button" data-history-calendar-step="-7" aria-label="预约上一周" className="date-nav-button date-nav-arrow date-nav-previous">‹</button>
                      <button type="button" data-history-calendar-step="0" className="date-nav-button date-nav-today">今天</button>
                      <button type="button" data-history-calendar-step="7" aria-label="预约下一周" className="date-nav-button date-nav-arrow date-nav-next">›</button>
                    </div>
                    <div id="studentHistoryDatePopover" className="coach-schedule-date-popover student-history-date-popover" role="dialog" aria-label="选择预约周" hidden></div>
                  </div>
                  <div id="studentOwnBookings" className="student-mini-list" aria-live="polite"></div>

                </div>
              </section>
  );
}

function Account() {
  return (
    <section className="student-tab-panel" id="studentAccountPanel" role="tabpanel" aria-labelledby="studentAccountPanelTab" data-student-content="studentAccountPanel">
                <div className="student-simple-panel">
                  <form method="post" id="studentAccountForm" className="student-account-form account-profile-card" noValidate>
    <aside className="account-sidebar" aria-label="账户分区"></aside><div className="account-sections-content">
                    <div id="studentAccountBasicPanel" className="account-section-panel" data-account-section="basic" aria-labelledby="studentAccountbasicHeading" tabIndex="-1"><div className="account-section-heading"></div><dl className="account-section-summary" data-section-summary=""></dl><div className="account-section-fields">
    <section className="student-account-section"><h4>基本信息</h4><div className="student-account-grid"><label>
                            注册姓名
                            <output id="studentAccountName"></output>
                          </label><label>
                            登录邮箱
                            <output id="studentAccountEmail"></output>
                          </label><label>
                            手机号
                            <input id="studentAccountPhone" data-student-profile="contact.phone" type="tel" maxLength="30" placeholder="例如：480-555-0198" autoComplete="tel" />
                          </label></div></section>
    <section className="student-account-section"><h4>监护与紧急联系</h4><div className="student-account-grid"><label>
                            监护人姓名
                            <input id="studentGuardianName" data-student-profile="guardian.name" type="text" placeholder="未成年学员建议填写" />
                          </label><label>
                            监护人电话
                            <input id="studentGuardianPhone" data-student-profile="guardian.phone" type="tel" maxLength="30" placeholder="未成年学员建议填写" />
                          </label><label>
                            与学生关系
                            <input id="studentEmergencyRelationship" data-student-profile="emergencyContact.relationship" type="text" placeholder="例如：母亲、父亲、监护人" />
                          </label><label>
                            紧急联系人
                            <input id="studentEmergencyName" data-student-profile="emergencyContact.name" type="text" placeholder="例如：家长或监护人" />
                          </label></div></section>
    <section className="student-account-section"><h4>健康和安全 · 仅自己可见</h4><div className="student-account-grid"><label>
                          健康和安全备注
                          <textarea id="studentSafetyNote" aria-describedby="studentSafetyPrivacy" data-student-profile="safetyNote" maxLength="2000" rows="3" placeholder="例如：需要注意的健康或安全事项"></textarea>
                          <span id="studentSafetyPrivacy">仅自己可见</span>
                        </label></div></section>
    <label hidden>
                            首选联系渠道
                            <select id="studentAccountChannel" data-student-profile="contact.preferredChannel" disabled><option value="">请选择</option><option value="sms">短信</option><option value="email">邮件</option></select>
                          </label>
    <div className="account-section-actions"><button className="ghost-button" type="button" data-section-cancel="">取消</button><button id="studentAccountSave" className="primary-button" type="submit" data-section-save="basic">保存</button></div></div>                  <section className="student-account-section student-account-security"><h4>账户安全</h4>
                        <div className="student-account-actions">
                          <button id="studentPasswordOpen" className="ghost-button" type="button">修改密码</button>
                          <button className="danger-button" type="button" disabled aria-describedby="studentDeletionNote">删除账户</button>
                        </div>
                        <p id="studentDeletionNote">账户删除暂未开放。</p></section></div>
                    <div id="studentAccountSkatingPanel" className="account-section-panel" data-account-section="skating" aria-labelledby="studentAccountskatingHeading" tabIndex="-1"><div className="account-section-heading"></div><dl className="account-section-summary" data-section-summary=""></dl><div className="account-section-fields">
    <section className="student-account-section"><h4>水平</h4><div className="student-account-grid"><label>
                            年龄类别
                            <select id="studentParticipantKind" data-student-profile="ageCategory"><option value="">请选择</option><option value="kids-teens">Kids / Teens</option><option value="adults">Adults</option></select>
                          </label><label>
                            滑冰水平
                            <select id="studentSkatingLevel" data-student-profile="skating.level"><option value="">请选择</option><option value="beginner">初学</option><option value="basic">Basic Skills</option><option value="freestyle">Freestyle</option><option value="competition">比赛训练</option></select>
                          </label></div></section>
    <section className="student-account-section"><h4>目标与备注</h4><div className="student-account-grid"><label>
                            学习目标
                            <select id="studentSkatingGoal" data-student-profile="skating.goal"><option value="">请选择</option><option value="basics">基础滑行</option><option value="jumps">跳跃</option><option value="spins">旋转</option><option value="dance">冰舞</option><option value="competition">比赛训练</option></select>
                          </label><label>
                          给教练的长期备注
                          <textarea id="studentLongTermNote" data-student-profile="skating.longTermNote" maxLength="2000" rows="3" placeholder="例如：希望加强后交叉步和基础滑行。"></textarea>
                        </label></div></section>

    <div className="account-section-actions"><button className="ghost-button" type="button" data-section-cancel="">取消</button><button className="primary-button" type="submit" data-section-save="skating">保存</button></div></div></div>
                    <div id="studentAccountPreferencesPanel" className="account-section-panel" data-account-section="preferences" aria-labelledby="studentAccountpreferencesHeading" tabIndex="-1"><div className="account-section-heading"></div><dl className="account-section-summary" data-section-summary=""></dl><div className="account-section-fields">
    <section className="student-account-section"><h4>课程</h4><div className="student-account-grid"><label>
                            默认课程时长
                            <select id="studentDefaultDuration" data-student-profile="preferences.durationMinutes"><option value="">未设置</option><option value="30">30 分钟</option><option value="45">45 分钟</option><option value="60">60 分钟</option></select>
                          </label><label>
                            常用冰场
                            <select id="studentDefaultRink" data-student-profile="preferences.rinkId"><option value="">未设置</option></select>
                          </label></div></section>
    <section className="student-account-section"><h4>教练</h4><div className="student-account-grid"><label>
                            常约教练
                            <select id="studentDefaultCoach" data-student-profile="preferences.coachId"><option value="">未设置</option></select>
                          </label><label>
                            是否接受其他教练
                            <select id="studentAcceptOtherCoaches" data-student-profile="preferences.acceptOtherCoaches"><option value="">未设置</option><option value="true">接受</option><option value="false">不接受</option></select>
                          </label></div></section>
    <details id="studentNotificationPreferences" className="student-account-section" hidden>
                        <summary>通知偏好</summary>
                        <div className="student-account-checks">
                          <label><input id="studentNotifyBookingReminder" type="checkbox" disabled data-student-profile="notifications.bookingReminder" /> 预约确认与课前提醒</label>
                          <label><input id="studentNotifyBookingChanges" type="checkbox" disabled data-student-profile="notifications.bookingChanges" /> 预约取消与改期通知</label>
                          <label><input id="studentNotifyWaitlist" type="checkbox" disabled data-student-profile="notifications.waitlist" /> 候补与空余时段通知</label>
                          <label><input id="studentNotifyMarketing" type="checkbox" disabled data-student-profile="notifications.marketing" /> 营销信息</label>
                        </div>
                      </details>
    <div className="account-section-actions"><button className="ghost-button" type="button" data-section-cancel="">取消</button><button className="primary-button" type="submit" data-section-save="preferences">保存</button></div></div></div>
                    <div className="student-account-save">
                      <p id="studentAccountMessage" role="status" aria-live="polite"></p>

                    </div>
                  </div>
                  </form>
                </div>
              </section>
  );
}

function Welcome() {
  return (
    <div className="section-header student-welcome-header">
      <div className="student-welcome-copy">
        <div className="student-welcome-row">
          <nav className="role-page-nav page-back-nav" aria-label="页面导航">
            <a className="role-home-link" href="../index.html"><svg className="role-home-link-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"><rect x="3" y="3" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/><rect x="14" y="3" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/><rect x="3" y="14" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/><rect x="14" y="14" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/></svg><span>角色入口</span></a>
          </nav>
          <h2 id="studentHeading" lang="en">Welcome!</h2>
          <img className="student-welcome-mascot" src="../assets/snowball-welcome.png" alt="" width="48" height="48" />
        </div>
        <p id="studentWelcomeMode" className="heading-note" hidden></p>
        <p id="studentAccessMessage" className="heading-note">未登录时只显示未来 3 小时内是否有可预约时间；登录后可查看教练、场馆、价格并预约。</p>
      </div>
      <div className="student-welcome-actions">
        <section id="studentServiceToolbar" className="student-service-toolbar" hidden aria-label="学生服务操作">
          <p id="studentServiceMessage" role="status" aria-live="polite"></p>
          <button className="ghost-button" type="button" data-student-service="refresh">刷新</button>
          <button className="ghost-button" type="button" data-student-service="retry" hidden>重试原请求</button>
          <button className="ghost-button" type="button" data-student-service="undo" disabled>撤销上次预约操作</button>
          <button className="ghost-button" type="button" data-student-service="reload" hidden>重新载入 / 验证登录</button>
          <p id="studentQueryMessage" role="status"></p>
        </section>
        <a id="studentLoginPrompt" className="primary-button" href="login/index.html">登录查看完整时间表</a>
        <div className="welcome-account-host" data-account-host=""></div>
      </div>
    </div>
  );
}

function Navigation() {
  return (
    <nav className="student-page-tabs primary-page-tabs" role="tablist" aria-label="学生页面导航">
      <button className="student-page-tab active" type="button" id="studentBookPanelTab" role="tab" aria-controls="studentBookPanel" data-student-panel="studentBookPanel" aria-selected="true">预约课程</button>
      <button className="student-page-tab" type="button" id="studentRequestsPanelTab" role="tab" aria-controls="studentRequestsPanel" data-student-panel="studentRequestsPanel" data-requires-full-access="" aria-selected="false">我的请求<span className="student-tab-badge" data-request-badge="" aria-hidden="true" hidden></span></button>
      <button className="student-page-tab" type="button" id="studentBookingsPanelTab" role="tab" aria-controls="studentBookingsPanel" data-student-panel="studentBookingsPanel" aria-selected="false">我的预约</button>
      <button className="student-page-tab" type="button" id="studentAccountPanelTab" role="tab" aria-controls="studentAccountPanel" data-student-panel="studentAccountPanel" aria-selected="false">账户</button>
    </nav>
  );
}

function BookingDialog() {
  return (
    <dialog id="bookingDialog" className="booking-dialog" aria-labelledby="bookingDialogHeading" aria-describedby="dialogTitle">
      <form id="bookingForm" method="dialog">
        <div className="dialog-heading">
          <div>
            <h3 id="bookingDialogHeading">确认预约</h3>
          </div>
          <button className="icon-button" type="button" id="closeDialog" aria-label="关闭">×</button>
        </div>
        <p id="dialogTitle" className="student-booking-summary">预约时间</p>
        <input id="bookingSlotId" type="hidden" />
        <input id="bookingDialogMode" type="hidden" defaultValue="create" />
        <input id="bookingLessonId" type="hidden" />
        <label id="bookingLocationLabel" className="is-hidden">
          上课冰场
          <select id="bookingLocation"></select>
        </label>
        <label className="checkbox-row booking-self-row">
          <input id="bookingForSelf" type="checkbox" defaultChecked />
          给自己预约
        </label>
        <label id="studentNameLabel" className="is-hidden">
          学生姓名
          <input id="studentName" type="text" autoComplete="name" maxLength="100" />
        </label>
        <label id="studentEmailLabel" className="is-hidden">
          邮箱
          <input id="studentEmail" type="email" autoComplete="email" disabled />
        </label>
        <label>
          给教练的备注
          <textarea id="studentNote" rows="3" maxLength="2000" placeholder="想学习的内容、当前水平、问题等"></textarea>
        </label>
        <section id="studentBookingSessions" hidden aria-label="对应场次与冰票提示"></section>
        <button id="bookingSubmitButton" className="primary-button" type="submit">确认预约</button>
      </form>
    </dialog>
  );
}

function StudentSlotOptionsDialog() {
  return (
    <dialog aria-labelledby="studentSlotOptionsTitle" id="studentSlotOptionsDialog" className="booking-dialog">
      <form method="dialog">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">选择教练</p>
            <h3 id="studentSlotOptionsTitle">这个时段可预约</h3>
          </div>
          <button className="icon-button" type="button" id="closeStudentSlotOptions" aria-label="关闭">×</button>
        </div>
        <div id="studentSlotOptionsList" className="student-coach-option-list"></div>
      </form>
    </dialog>
  );
}

function BookingDetailsDialog() {
  return (
    <dialog aria-labelledby="bookingDetailsTitle" id="bookingDetailsDialog" className="booking-dialog">
      <form method="dialog">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">预约详情</p>
            <h3 id="bookingDetailsTitle">已预约课程</h3>
          </div>
          <button className="icon-button" type="button" id="closeBookingDetails" aria-label="关闭">×</button>
        </div>
        <div id="bookingDetailsBody" className="details-list"></div>
        <div className="dialog-actions">
          <button className="danger-button" type="button" id="removeBookingDetails">取消预约</button>
          <button className="ghost-button" type="submit">关闭</button>
        </div>
      </form>
    </dialog>
  );
}

function StudentChangeDialog() {
  return (
    <dialog id="studentChangeDialog" className="booking-dialog" aria-labelledby="studentChangeTitle">
      <form method="post" id="studentChangeForm">
        <div className="dialog-heading"><h3 id="studentChangeTitle">选择新的开放课程</h3><button type="button" className="icon-button" data-student-close="studentChangeDialog" aria-label="关闭改期">×</button></div>
        <label>日期 <input id="studentChangeDate" type="date" required /></label>
        <button type="button" className="ghost-button" id="studentChangeSearch">查询开放课程</button>
        <p id="studentChangeMessage" role="status"></p>
        <label>可预约课程 <select id="studentChangeOffer" required></select></label>
        <p>确认改期前保留原预约；需要其他安排可发起商议。</p>
        <button type="submit" className="primary-button">确认普通改期</button>
      </form>
    </dialog>
  );
}

function StudentRequestDialog() {
  return (
    <dialog id="studentRequestDialog" className="booking-dialog" aria-labelledby="studentRequestTitle">
      <form method="post" id="studentRequestForm">
        <div className="dialog-heading"><h3 id="studentRequestTitle">申请特殊约课</h3><button type="button" className="icon-button" data-student-close="studentRequestDialog" aria-label="关闭商议">×</button></div>
        <input id="studentRequestId" type="hidden" /><input id="studentRequestBookingId" type="hidden" />
        <label>教练 <select id="studentRequestCoach" required></select></label>
        <label>日期 <input id="studentRequestDate" type="date" required /></label>
        <label>开始 <input id="studentRequestStart" type="time" required /></label>
        <label>结束 <select id="studentRequestEnd" required></select></label>
        <label>地点 <select id="studentRequestLocation" required></select></label>
        <label>课程 <select id="studentRequestLesson" required></select></label>
        <label>本版本商议价格 <input id="studentRequestPrice" type="number" min="0" step="0.01" required /></label>
        <label>需求说明 <textarea id="studentRequestMessage" maxLength="4000"></textarea></label>
        <div id="studentBatchResults" role="status" aria-live="polite"></div><div id="studentBatchChoices" hidden></div><p>报价属于此版本；对方提出新版本后须重新确认。商议不占用时段，确认时会再次检查是否可预约。</p>
        <button type="submit" className="primary-button">提交商议</button>
      </form>
    </dialog>
  );
}

function StudentDirectBookingDialog() {
  return (
    <dialog id="studentDirectBookingDialog" className="booking-dialog" aria-labelledby="studentDirectBookingTitle" aria-describedby="studentDirectBookingSummary">
      <form method="dialog" id="studentDirectBookingForm">
        <div className="dialog-heading"><h3 id="studentDirectBookingTitle">这个时间可以直接预约</h3><button type="button" className="icon-button" data-student-close="studentDirectBookingDialog" aria-label="返回修改特殊约课">×</button></div>
        <p id="studentDirectBookingSummary" className="student-booking-summary"></p>
        <p>该时段已开放，课程和价格与教练公开设置一致，直接预约无需等待教练确认。</p>
        <p id="studentDirectBookingNote" className="form-message" role="status" hidden>已填写的需求说明会作为预约备注一起带入。</p>
        <div className="dialog-actions">
          <button type="button" className="ghost-button" id="studentDirectBookingContinue">继续提交特殊请求</button>
          <button type="button" className="primary-button" id="studentDirectBookingConfirm">直接预约</button>
        </div>
      </form>
    </dialog>
  );
}

function StudentWaitlistDialog() {
  return (
    <dialog id="studentWaitlistDialog" className="booking-dialog" aria-labelledby="studentWaitlistTitle">
      <form method="post" id="studentWaitlistForm">
        <div className="dialog-heading"><h3 id="studentWaitlistTitle">加入候补</h3><button type="button" className="icon-button" data-student-close="studentWaitlistDialog" aria-label="关闭候补">×</button></div>
        <label>教练 <select id="studentWaitlistCoach" required></select></label>
        <label>日期 <input id="studentWaitlistDate" type="date" required /></label>
        <label>开始 <input id="studentWaitlistStart" type="time" required /></label>
        <label>结束 <select id="studentWaitlistEnd" required></select></label>
        <label>地点 <select id="studentWaitlistLocation"><option value="">不限地点</option></select></label>
        <p>保存候补偏好，不代表已发送通知或锁定预约。</p><button type="submit" className="primary-button">保存候补</button>
      </form>
    </dialog>
  );
}

function StudentPasswordDialog() {
  return (
    <dialog id="studentPasswordDialog" className="booking-dialog" aria-labelledby="studentPasswordTitle">
      <form method="post" id="studentPasswordForm">
        <div className="dialog-heading"><h3 id="studentPasswordTitle">修改密码</h3><button type="button" className="icon-button" data-student-close="studentPasswordDialog" aria-label="关闭修改密码">×</button></div>
        <label>当前密码 <input id="studentCurrentPassword" type="password" autoComplete="current-password" required /></label>
        <label>新密码 <input id="studentNewPassword" type="password" minLength="12" maxLength="128" autoComplete="new-password" required /></label>
        <p id="studentPasswordMessage" role="status"></p><button type="submit" className="primary-button">保存新密码</button>
      </form>
    </dialog>
  );
}

function StudentHistoryDetailsDialog() {
  return (
    <dialog id="studentHistoryDetailsDialog" className="booking-dialog" aria-labelledby="studentHistoryDetailsTitle">
      <form method="dialog">
        <div className="dialog-heading"><h3 id="studentHistoryDetailsTitle">预约详情</h3><button type="button" className="icon-button" data-history-close="" aria-label="关闭预约详情">×</button></div>
        <div id="studentHistoryDetailsBody"></div>
      </form>
    </dialog>
  );
}

