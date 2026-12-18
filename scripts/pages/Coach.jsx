export function CoachPage() {
  return (
    <>

        <main className="app-shell coach-app-shell">
          <section className="workspace">
            <div className="coach-workspace-container">
              <section id="coachView" className="view active" aria-labelledby="coachHeading">
                <div className="section-header coach-action-bar">
                  <div className="coach-welcome-group">
                    <nav className="role-page-nav page-back-nav" aria-label="页面导航">
                      <a className="role-home-link" href="../index.html"><svg className="coach-operation-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/><rect x="14" y="3" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/><rect x="3" y="14" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/><rect x="14" y="14" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.8"/></svg><span>角色入口</span></a>
                    </nav>
                    <div className="coach-header-identity coach-welcome-row">
                      <h2 id="coachHeading" lang="en">Welcome!</h2>
                      <img className="coach-welcome-mascot" src="../assets/snowball-welcome.png" alt="" width="48" height="48" />
                    </div>
                  </div>
                  <div className="header-actions">
                    <section id="coachServiceControls" className="coach-service-controls" hidden aria-label="服务同步"><button id="coachServiceRefresh" type="button" className="ghost-button">刷新</button><button id="coachServiceRetry" type="button" className="ghost-button" hidden>重试上次操作</button><button id="coachRemoteUndo" type="button" className="ghost-button" hidden>撤销上次预约更改</button><a id="coachServiceReload" hidden>重新载入</a><p id="coachServiceMessage" role="status" aria-live="polite"></p></section>
                    <div className="welcome-account-host" data-account-host=""></div>
                    <div className="coach-pending-menu">
                      <button id="coachPendingTrigger" className="ghost-button coach-header-action coach-pending-trigger" type="button" aria-controls="coachRequestWorkspace">
                        <svg className="coach-operation-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 4-3 9v7h18v-7l-3-9H6ZM3 13h5l2 3h4l2-3h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg><span>待处理</span><span id="coachPendingBadge" className="coach-pending-badge" hidden></span>
                      </button>
                    </div>
                  </div>
                </div>
                <SaveControls />

              <div className="coach-tabs primary-page-tabs" role="tablist" aria-label="Coach settings">
                <button className="coach-tab active" type="button" data-coach-panel="profilePanel" aria-selected="true">基本资料</button>
                <button className="coach-tab" type="button" data-coach-panel="bookingsPanel" aria-selected="false">预约管理</button>
                <button className="coach-tab" type="button" data-coach-panel="availabilityPanel" aria-selected="false">开放时间</button>
              </div>

              <div className="coach-layout">
                <Profile />

                <Availability />

                <Bookings />
              </div>
            </section>
            </div>
          </section>
        </main>


        <CoachWorkTimeDialog />
        <CoachPhotoDialog />

        <BookingDetailsDialog />

        <BlockDialog />



        <CoachCalendarDeleteDialog />

    </>
  );
}

function Profile() {
  return (
    <form id="coachProfileForm" noValidate className="profile-panel coach-panel active" data-coach-content="profilePanel">
                  <div className="account-coach-identity">                    <div className="profile-form-row profile-avatar-row">
                          <span className="profile-row-label">头像</span>
                          <div className="profile-row-control profile-identity-control">
                            <div className="profile-avatar-action">
                              <button id="openCoachPhotoDialog" data-section-edit-target="basic" className="avatar-change-button" type="button" aria-label="更换头像" title="更换头像">
                                <span id="coachPhotoPreview" className="avatar-preview" aria-label="教练头像">MC</span>
                                <span className="avatar-camera-badge" aria-hidden="true">
                                  <svg viewBox="0 0 24 24" focusable="false">
                                    <path d="M8.6 5.5 10 3.8h4l1.4 1.7H18a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3h2.6ZM12 16.8a4.3 4.3 0 1 0 0-8.6 4.3 4.3 0 0 0 0 8.6Zm0-2a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6Z" />
                                  </svg>
                                </span>
                              </button>
                            </div>
                            <div className="profile-identity-copy">
                              <strong id="coachProfileName" aria-label="注册姓名"></strong>

                              <div className="profile-identity-meta" aria-label="教练身份信息">
                                <span className="coach-role-badge">
                                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2a5 5 0 0 1 3.9 8.13A8 8 0 0 1 20 17v3H4v-3a8 8 0 0 1 4.1-6.87A5 5 0 0 1 12 2Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 8c-3.31 0-6 2.24-6 5v1h12v-1c0-2.76-2.69-5-6-5Z" /></svg>
                                  教练
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>                <a id="previewCoachProfile" className="ghost-button coach-header-action" href="profile.html?coach=maya" target="_blank" rel="noopener" title="预览已保存版本"><svg className="coach-operation-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8"/></svg><span>预览公开主页</span></a></div>


                  <div id="coachAccountBasicPanel" className="account-section-panel" data-account-section="basic" aria-labelledby="coachAccountbasicHeading" tabIndex="-1"><div className="account-section-heading"><h3 id="coachAccountbasicHeading">个人介绍 <span className="account-private-label">公开</span></h3><button className="ghost-button account-edit-button" type="button" data-section-edit="">编辑</button></div><dl className="account-section-summary" data-section-summary=""></dl><div className="account-section-fields">
                    <section className="photo-panel profile-photo-panel" aria-label="个人资料">
                      <div className="profile-personal-layout">

                        <div className="profile-form-row profile-bio-row">
                          <label className="profile-row-label" htmlFor="coachBio">个人介绍</label>
                          <div className="profile-row-control">
                            <textarea id="coachBio" rows="4" placeholder="教学方向与经历（选填）"></textarea>
                          </div>
                        </div>
                      </div>
                    </section>
                  <div className="account-section-actions"><button className="ghost-button" type="button" data-section-cancel="">取消</button><button className="primary-button" type="submit" data-section-save="basic">保存</button></div></div></div>
                  <div id="coachAccountSkatingPanel" className="account-section-panel" data-account-section="skating" aria-labelledby="coachAccountskatingHeading" tabIndex="-1"><div className="account-section-heading"><h3 id="coachAccountskatingHeading">教学资料 <span className="account-private-label">公开</span></h3><button className="ghost-button account-edit-button" type="button" data-section-edit="">编辑</button></div><dl className="account-section-summary" data-section-summary=""></dl><div className="account-section-fields">
                    <section className="photo-panel profile-photo-panel" aria-label="教学资料"><div className="profile-personal-layout"><div className="profile-form-row profile-disciplines-field" role="group" aria-labelledby="coachTeachingDisciplinesLabel" aria-describedby="coachTeachingDisciplinesHint">
                          <div className="profile-row-heading">
                            <span id="coachTeachingDisciplinesLabel" className="profile-row-label">教学项目</span>
                            <span id="coachTeachingDisciplinesHint" className="profile-row-hint">选填，可多选</span>
                          </div>
                          <div id="coachTeachingDisciplines" className="profile-row-control coach-teaching-disciplines"></div>
                        </div><div className="profile-form-row profile-specialties-field" role="group" aria-labelledby="coachSpecialtiesLabel" aria-describedby="coachSpecialtiesHint">
                          <div className="profile-row-heading">
                            <span id="coachSpecialtiesLabel" className="profile-row-label">教学专长</span>
                            <span id="coachSpecialtiesHint" className="profile-row-hint">选填，可多选</span>
                          </div>
                          <div className="profile-row-control coach-specialty-group">
                            <div id="coachSpecialtyOptions" className="coach-specialty-options"></div>
                            <div id="coachCustomSpecialties" className="coach-custom-specialties" aria-label="其他教学专长"></div>
                            <button id="toggleCustomSpecialty" className="specialty-add-trigger" type="button" aria-expanded="false" aria-controls="customSpecialtyEditor">＋ 添加专长</button>
                            <div id="customSpecialtyEditor" className="custom-specialty-editor" hidden>
                              <label className="visually-hidden" htmlFor="customSpecialtyInput">其他专长</label>
                              <div className="custom-specialty-entry">
                                <input id="customSpecialtyInput" type="text" maxLength="30" placeholder="例如：成人零基础" />
                                <button id="addCustomSpecialty" className="specialty-editor-action specialty-editor-add" type="button">添加</button>
                                <button id="cancelCustomSpecialty" className="specialty-editor-action" type="button">取消</button>
                              </div>
                              <p id="customSpecialtyMessage" className="field-hint" aria-live="polite"></p>
                            </div>
                          </div>
                    </div></div></section>
                    <section className="lesson-rate-panel" aria-label="课程时长和价格">
                      <div className="panel-heading">
                        <h3>课程时长和价格</h3>
                      </div>
                      <div className="lesson-rate-layout">
                        <div className="rate-summary-card">
                          <div className="profile-field profile-field-rate">
                            <div className="rate-label-copy">
                              <label htmlFor="coachRate">基础价格</label>
                            </div>
                            <span className="money-input">
                              <span>$</span>
                              <input id="coachRate" type="number" min="1" step="1" placeholder="60" />
                              <span>/30分钟</span>
                            </span>
                          </div>
                        </div>
                        <div className="lesson-options-area">
                          <div className="lesson-options-list">
                            <div className="lesson-option-header" aria-hidden="true">
                              <span>课程名称</span>
                              <span>时长（分钟）</span>
                              <span>价格（美元）</span>
                              <span>操作</span>
                            </div>
                            <div id="lessonOptionsList" className="lesson-options-rows"></div>
                            <div className="lesson-add-section">
                              <button id="openLessonOptionEditor" className="lesson-add-trigger" type="button" aria-expanded="false" aria-controls="lessonOptionEditor">＋ 添加课程</button>
                              <div id="lessonOptionEditor" className="lesson-option-editor" hidden>
                                <div className="lesson-option-new-row">
                                  <div className="lesson-new-field">
                                    <input id="lessonName" type="text" placeholder="例如：45 分钟私教" aria-label="课程名称" />
                                    <span id="lessonNameError" className="lesson-field-error" aria-live="polite"></span>
                                  </div>
                                  <div className="lesson-new-field">
                                    <input id="lessonDuration" type="number" min="15" max="1440" step="15" placeholder="例如：45" aria-label="时长（分钟）" aria-describedby="lessonDurationError" />
                                    <span id="lessonDurationError" className="lesson-field-error" aria-live="polite"></span>
                                  </div>
                                  <div className="lesson-new-field">
                                    <input id="lessonPrice" type="number" min="0" step="0.01" placeholder="例如：90" aria-label="价格（美元）" aria-describedby="lessonPriceError" />
                                    <span id="lessonPriceError" className="lesson-field-error" aria-live="polite"></span>
                                  </div>
                                  <span className="lesson-new-operation" aria-hidden="true"></span>
                                </div>
                                <div className="lesson-new-actions">
                                  <button id="addLessonOption" className="ghost-button" type="button">添加</button>
                                  <button id="cancelLessonOption" className="ghost-button" type="button">取消</button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="teaching-location-panel" aria-label="授课地点">
                      <div className="panel-heading">
                        <h3>授课地点</h3>
                      </div>
                      <div className="teaching-location-grid">
                        <div className="profile-field profile-field-rinks">
                          <span className="profile-field-title">可授课冰场</span>
                          <div id="servedRinks" className="checkbox-stack">
                            <label><input type="checkbox" name="servedRinks" defaultValue="Arcadia Ice Arena" /> Arcadia Ice Arena</label>
                            <label><input type="checkbox" name="servedRinks" defaultValue="Oceanside Ice Arena" /> Oceanside Ice Arena</label>
                            <label><input type="checkbox" name="servedRinks" defaultValue="Polar Ice Rink" defaultChecked /> Polar Ice Rink</label>
                          </div>
                        </div>
                        <div className="profile-field profile-field-travel">
                          <div className="profile-field profile-travel-control">
                            <label className="profile-field-title" htmlFor="travelsToOtherRinks">接受在其他冰场授课</label>
                            <select id="travelsToOtherRinks">
                              <option value="no">不接受</option>
                              <option value="negotiable">可协商</option>
                            </select>
                          </div>
                          <label id="travelConditionsLabel" className="profile-field profile-field-conditions is-hidden" htmlFor="travelConditions">
                            授课条件（选填）
                            <textarea id="travelConditions" rows="3" maxLength="200" placeholder="例如：可授课范围、交通安排或需协商的费用"></textarea>
                          </label>
                        </div>
                      </div>
                    </section>
                  <div className="account-section-actions"><button className="ghost-button" type="button" data-section-cancel="">取消</button><button className="primary-button" type="submit" data-section-save="skating">保存</button></div></div></div>

    <section className="account-private-section" aria-labelledby="coachAccountPrivateHeading"><h3 id="coachAccountPrivateHeading">账户与联系方式 <span className="account-private-label">私密</span></h3><div className="account-value"><span>登录邮箱</span><span data-coach-login-email="" aria-label="登录邮箱" hidden></span></div></section>
                  <div id="profileFeedback" className="profile-feedback" role="status" aria-live="polite">
                    <span id="profileMessage" className="form-message"></span>
                    <button id="undoProfileChange" className="profile-undo-button" type="button" hidden>撤销</button>
                  </div>
    </form>
  );
}

function Availability() {
  return (
    <section className="availability-panel coach-panel" data-coach-content="availabilityPanel">
      <div className="panel-heading coach-panel-heading">
        <h3>开放时间</h3>
        <div className="method-switch liquid-switch availability-method-switch booking-view-switch view-icon-switch" role="tablist" aria-label="选择可预约时间设置方式">
          <button className="method-button active" type="button" data-method="calendarPanel" aria-selected="true"><svg className="booking-view-icon control-view-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#view-calendar"/></svg><span>日历</span></button>
          <button className="method-button" type="button" data-method="dropdownPanel" aria-selected="false"><svg className="booking-view-icon control-view-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#view-list"/></svg><span>时段总览</span></button>
        </div>
      </div>

      <section id="regularAvailabilitySection" className="availability-section active" data-availability-content="regularAvailabilitySection">
      <p id="formMessage" className="form-message coach-availability-feedback" role="status" aria-live="polite"></p>
      <div className="availability-shared-week">
        <div className="availability-date-region coach-editing-range">
          <div id="coachArrangementMode" className="coach-arrangement-mode" role="group" aria-labelledby="availabilityRangeLabel">
            <span className="availability-range-label" id="availabilityRangeLabel">安排方式</span>
            <label><input aria-label="每周安排" aria-describedby="coachWeeklyModeTip" id="coachArrangementWeekly" name="coachArrangementMode" type="radio" defaultValue="weekly" defaultChecked/><span>每周安排</span><span id="coachWeeklyModeTip" className="coach-mode-tooltip" role="tooltip" hidden>设置每周固定的开放时段，在生效日期范围内按周重复。</span></label>
            <label><input aria-label="自由安排" aria-describedby="coachFreeModeTip" id="coachArrangementFree" name="coachArrangementMode" type="radio" defaultValue="dates"/><span>自由安排</span><span id="coachFreeModeTip" className="coach-mode-tooltip" role="tooltip" hidden>仅调整所选日期的开放时段，不影响每周规则及其他日期。</span></label>
          </div>
          <div id="coachEditingRangeFields" className="planner-scope-controls" role="group" aria-labelledby="availabilityRangeLabel">
            <div className="planner-date-field">
              <label htmlFor="coachPlannerFrom">开始日期</label>
              <div className="planner-date-control coach-schedule-date-picker">
                <input id="coachPlannerFrom" type="text" inputMode="numeric" placeholder="YYYY-MM-DD" aria-describedby="coachPlannerFromError" autoComplete="off"/>
                <button id="coachPlannerFromTrigger" className="planner-date-toggle" type="button" aria-label="选择开始日期" aria-haspopup="dialog" aria-expanded="false" aria-controls="coachPlannerFromPopover"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 11h18M7 15h2M11 15h2M15 15h2"/></svg></button>
              </div>
              <div id="coachPlannerFromPopover" className="coach-schedule-date-popover" role="dialog" aria-label="选择开始日期" hidden></div>
              <span id="coachPlannerFromError" className="dialog-field-message" hidden></span>
            </div>
            <div className="planner-date-field">
              <label htmlFor="coachPlannerTo">结束日期</label>
              <div className="planner-end-controls">
                <div id="coachPlannerToControl" className="planner-date-control coach-schedule-date-picker">
                  <input id="coachPlannerTo" type="text" inputMode="numeric" placeholder="YYYY-MM-DD" aria-describedby="coachPlannerToError" autoComplete="off"/>
                  <button id="coachPlannerToTrigger" className="planner-date-toggle" type="button" aria-label="选择结束日期" aria-haspopup="dialog" aria-expanded="false" aria-controls="coachPlannerToPopover"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 11h18M7 15h2M11 15h2M15 15h2"/></svg></button>
                </div>
                <label id="coachPlannerLongTermLabel" className="planner-long-term-check"><input id="coachPlannerLongTerm" type="checkbox"/><span>长期有效</span></label>
              </div>
              <div id="coachPlannerToPopover" className="coach-schedule-date-popover" role="dialog" aria-label="选择结束日期" hidden></div>
              <span id="coachPlannerToError" className="dialog-field-message" hidden></span>
            </div>
          </div>
          <p id="coachPlannerRangeHint" className="coach-filter-note" role="status" aria-live="polite" hidden></p>
          <p id="coachEditingRangeError" className="dialog-field-message" role="status" hidden></p>
        </div>
        <button id="openCoachScheduler" className="ghost-button" type="button">自动排程</button>
      </div>
      <div className="availability-week-row">
        <h4 className="date-navigation-heading coach-schedule-week-range">
          <button id="availabilityWeekTrigger" type="button" aria-labelledby="availabilityWeekRange" aria-label="选择开放时间周" aria-haspopup="dialog" aria-expanded="false" aria-controls="availabilityWeekPopover" className="date-navigation-title">
            <svg className="date-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#calendar-grid"/></svg>
            <span id="availabilityWeekRange" className="date-navigation-label" aria-live="polite" aria-atomic="true"></span>
            <svg className="date-navigation-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
          </button>
        </h4>
        <div className="date-navigation-actions" role="group" aria-label="切换开放时间周">
          <button id="previousCalendarWeek" type="button" aria-label="上一周" className="date-nav-button date-nav-arrow date-nav-previous">‹</button>
          <button id="todayCalendarWeek" type="button" className="date-nav-button date-nav-today">今天</button>
          <button id="nextCalendarWeek" type="button" aria-label="下一周" className="date-nav-button date-nav-arrow date-nav-next">›</button>
          <input id="calendarWeekStart" type="hidden" />
          <div id="availabilityWeekPopover" className="coach-schedule-date-popover" role="dialog" aria-label="选择开放时间周" hidden></div>
        </div>
      </div>
      <div id="dropdownPanel" className="method-panel is-hidden" data-method-panel="dropdownPanel">
        <section className="dropdown-open-panel" aria-label="现有开放安排">
          <div className="panel-heading compact-heading"><div><h4>本周开放总览</h4></div></div>
          <div id="dropdownOpenSlots" className="availability-timetable" aria-live="polite"></div>
        </section>
      </div>

      <div id="calendarPanel" className="calendar-panel method-panel" data-method-panel="calendarPanel">
        <div className="coach-availability-calendar-toolbar" role="group" aria-label="日历工具">
          <div className="rink-picker" role="group" aria-label="设置开放状态">
            <div className="coach-availability-paint-tools">
              <div id="calendarRinkOptions" className="rink-option-grid" role="group" aria-label="日历工具：选择或绘制开放时段"></div>
            </div>
            <select id="calendarLocationType" className="hidden-control" aria-hidden="true" tabIndex="-1">
              <option value="">选择时间范围</option>
            </select>
          </div>
          <button id="toggleCalendarHours" className="ghost-button" type="button">显示全天</button>
        </div>
        <div className="coach-calendar-feedback-row">
          <p id="calendarPaintHint" className="coach-filter-note" role="status" aria-live="polite" hidden></p>
          <p id="coachOpenSelectionStatus" className="coach-filter-note" role="status" aria-live="polite" hidden></p>
          <p id="coachOpenOperationMessage" className="coach-filter-note" role="status" aria-live="polite" hidden></p>
        </div>
        <div id="coachOpenContextMenu" className="coach-open-context-menu" role="menu" aria-label="开放时段操作" hidden></div>
        <div id="coachSchedulerSuggestionRow" className="planner-suggestion-row" hidden><p id="coachSchedulerSuggestions" className="coach-filter-note" role="status"></p><button id="reviewCoachScheduleSuggestions" className="ghost-button" type="button">查看优化建议</button></div>
        <div id="dragCalendar" className="drag-calendar coach-week-calendar" aria-label="可预约时间日历"></div>
      </div>
      <details id="coachSchedulerPanel" className="coach-availability-rules coach-availability-settings coach-scheduler-panel">
        <summary id="coachAvailabilityRulesTitle">自动排程设置</summary>
        <fieldset className="planner-lunch-modes planner-optimization-scope"><legend>本次优化范围</legend><div className="planner-lunch-options">
          <label><input type="radio" name="optimizationScope" data-optimize-scope="today" defaultChecked/><span>今天</span></label>
          <label><input type="radio" name="optimizationScope" data-optimize-scope="tomorrow"/><span>明天</span></label>
          <label><input type="radio" name="optimizationScope" data-optimize-scope="week"/><span>本周</span></label>
        </div><p id="coachOptimizationDates" className="coach-filter-note" aria-live="polite"></p></fieldset>
        <div id="coachSchedulerConfig"></div>
        <div id="coachSchedulePreview" className="planner-section" hidden></div>
        <p id="coachSchedulerMessage" className="form-message" role="status" aria-live="polite"></p>
        <div className="planner-generate-actions"><button id="generateCoachSchedule" className="ghost-button" type="button">生成开放草稿</button></div>
      </details>
      <div className="availability-actions" hidden>
        <button id="saveAvailability" className="primary-button" type="button">保存</button>
        <span id="availabilitySaveMessage" className="save-status">没有未保存修改</span>
      </div>
      </section>

    </section>
  );
}

function Bookings() {
  return (
    <section className="bookings-panel coach-panel" data-coach-content="bookingsPanel" data-booking-view="calendar">
      <aside className="coach-booking-side-nav-position">
        <nav className="coach-booking-side-nav" aria-label="预约管理分类">
          <button id="coachBookingRecordsTrigger" className="ghost-button coach-request-section-trigger active" type="button" aria-pressed="true"><svg className="coach-request-section-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="16" height="17" rx="2" stroke="currentColor" strokeWidth="1.8"/><path d="M8 2v4m8-4v4M8 11h8m-8 5h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg><span>预约记录</span></button>{' '}
          <button id="coachRequestSectionTrigger" className="ghost-button coach-request-section-trigger" type="button" aria-pressed="false"><svg className="coach-request-section-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.5 11.2c0 4.1-3.8 7.4-8.5 7.4-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.7c-1.1-1.3-1.8-3.1-1.8-5.1 0-4.1 3.8-7.4 8.5-7.4s8.5 3.3 8.5 7.4Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg><span>特殊请求</span><span id="coachRequestNavBadge" className="coach-pending-badge" hidden></span></button>
        </nav>
      </aside>
      <div id="coachBookingScheduleWorkspace" className="coach-booking-schedule-workspace">
      <div className="panel-heading coach-panel-heading">
        <h3 id="coachBookingContentTitle">预约记录</h3>
      </div>{' '}
      <div className="coach-booking-content-nav" aria-label="预约管理内容">
        <div className="method-switch liquid-switch booking-view-switch view-icon-switch" role="tablist" aria-label="预约管理视图">
          <button className="method-button booking-subtab active" type="button" data-booking-section="bookingCalendarSection" aria-selected="true"><svg className="booking-view-icon control-view-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#view-calendar"/></svg><span>日历</span></button>{' '}
          <button className="method-button booking-subtab" type="button" data-booking-section="bookingListSection" aria-selected="false"><svg className="booking-view-icon control-view-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#view-list"/></svg><span>预约列表</span></button>
        </div>
      </div>{' '}

      <div className="coach-booking-controls">
      <div className="coach-booking-filter-row">
        <div className="method-switch liquid-switch booking-period-switch" role="group" aria-label="预约列表分类">
          <button className="method-button coach-booking-period active" type="button" data-coach-booking-period="upcoming" aria-pressed="true">即将上课</button>{' '}
          <button className="method-button coach-booking-period" type="button" data-coach-booking-period="past" aria-pressed="false">历史预约</button>
        </div>{' '}
        <div id="coachScheduleStudentFilterMount">
        <div id="coachBookingStudentPicker" className="coach-student-picker">
          <span id="coachBookingStudentLabel" className="coach-booking-filter-label">查看学生</span>{' '}
          <button id="coachBookingStudentTrigger" className="coach-student-picker-input" type="button" aria-labelledby="coachBookingStudentLabel coachBookingStudentSummary" aria-haspopup="listbox" aria-expanded="false" aria-controls="coachBookingStudentResults">
            <span id="coachBookingStudentSummary">全部学生</span>{' '}
            <svg className="control-chevron coach-student-picker-caret" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3 6 5 5 5-5" /></svg>
          </button>{' '}
          <div id="coachBookingStudentResults" className="coach-student-results" aria-label="选择学生" hidden>
            <div className="coach-student-search-row">
              <label className="visually-hidden" htmlFor="coachBookingStudentSearch">搜索学生</label>{' '}
              <input id="coachBookingStudentSearch" type="search" role="combobox" placeholder="搜索姓名或邮箱" autoComplete="off" aria-expanded="true" aria-autocomplete="list" aria-controls="coachBookingStudentOptions" aria-describedby="coachBookingStudentStatus" />
              <button className="coach-student-search-clear" type="button" data-student-action="clear-search" aria-label="清除搜索" hidden><span aria-hidden="true">×</span></button>
            </div>{' '}
            <div className="coach-student-panel-toolbar">
              <label className="coach-student-select-all"><input type="checkbox" data-student-action="select-matches" /><span>全选</span></label>{' '}
              <button type="button" data-student-action="clear-draft">清空选择</button>
            </div>{' '}
            <div id="coachBookingStudentOptions" className="coach-student-options" role="listbox" aria-multiselectable="true"></div>{' '}
            <div className="coach-student-panel-footer" aria-label="学生筛选操作">
              <div className="coach-student-selection-meta">
                <span id="coachBookingStudentDraftCount" aria-live="polite">已选 0 位学生</span>{' '}
                <span id="coachBookingStudentValidation" className="coach-student-selection-hint" hidden>未选择学生</span>
              </div>{' '}
              <div className="coach-student-panel-actions">
                <button type="button" className="ghost-button" data-student-action="cancel">取消</button>{' '}
                <button type="button" className="ghost-button" data-student-action="apply" aria-describedby="coachBookingStudentValidation">应用筛选</button>
              </div>
            </div>
          </div>{' '}
          <span id="coachBookingStudentStatus" className="visually-hidden" role="status" aria-live="polite"></span>
        </div>
        </div>{' '}

        <div className="booking-week-navigation">
          <h4 className="date-navigation-heading booking-week-title">
            <button id="coachScheduleDateTrigger" type="button" aria-labelledby="coachScheduleWeekRange" aria-label="选择预约查看日期" aria-haspopup="dialog" aria-expanded="false" aria-controls="coachScheduleDatePopover" className="date-navigation-title">
              <svg className="date-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href="../assets/control-icons.svg#calendar-grid"/></svg>{' '}
              <span id="coachScheduleWeekRange" className="date-navigation-label" aria-live="polite" aria-atomic="true"></span>{' '}
              <svg className="date-navigation-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
            </button>
          </h4>{' '}
          <div className="date-navigation-actions" role="group" aria-label="切换预约周">
            <button id="previousScheduleWeek" type="button" aria-label="上一周" className="date-nav-button date-nav-arrow date-nav-previous">‹</button>{' '}
            <button id="todayScheduleWeek" type="button" className="date-nav-button date-nav-today">今天</button>{' '}
            <button id="nextScheduleWeek" type="button" aria-label="下一周" className="date-nav-button date-nav-arrow date-nav-next">›</button>
          </div>{' '}
          <input id="exceptionCalendarWeekStart" type="hidden" />
          <div id="coachScheduleDatePopover" className="coach-schedule-date-popover" role="dialog" aria-label="选择预约查看日期" hidden></div>
        </div>
      </div>{' '}

      <p id="coachBookingActionStatus" className="coach-booking-action-status" role="status" hidden></p>
      </div>{' '}

      <section id="bookingCalendarSection" className="booking-section active" data-booking-content="bookingCalendarSection">
        <div id="exceptionCalendarPanel" className="exception-method-panel" data-exception-method-panel="exceptionCalendarPanel">
          <div className="coach-booking-calendar-tools" aria-label="预约日历工具">
            <p id="coachCalendarFilterSummary" className="coach-calendar-filter-summary" role="status"></p>{' '}
            <button id="toggleExceptionCalendarHours" className="ghost-button" type="button">显示全天</button>
          </div>{' '}
          <div id="scheduleLegend" className="calendar-legend schedule-legend" aria-label="课表图例"></div>{' '}
          <div id="exceptionDragCalendar" className="drag-calendar coach-week-calendar" aria-label="预约周日历"></div>
        </div>
      </section>{' '}

      <section id="bookingListSection" className="booking-section" data-booking-content="bookingListSection">
        <div className="coach-booking-list-results">
          <div className="coach-booking-list-filter">
            <div id="coachListStudentFilterMount"></div>{' '}
            <p id="coachBookingListSummary" className="coach-filter-note" role="status"></p>
          </div>{' '}
          <p id="coachBookingListSort" className="coach-filter-note"></p>
        </div>{' '}
        <div id="coachAppointmentsListContent" className="coach-appointments-list-content">
          <section id="coachAppointmentRecords" className="coach-history-group" aria-labelledby="coachAppointmentRecordsHeading">
            <h4 id="coachAppointmentRecordsHeading" className="visually-hidden" hidden>课程记录</h4>{' '}
            <div id="coachSlots" className="slot-list" aria-live="polite"></div>
          </section>
        </div>
      </section>{' '}

      <section id="coachRequestWorkspace" className="coach-request-workspace" aria-label="特殊请求" hidden>
        <p className="coach-request-mode-note" data-coach-request-mode-note="" role="status" hidden>本地演示：回复和处理结果仅保存在此浏览器，不会发送给真实学生。真实请求请在已连接账号服务的工作台处理。</p>{' '}
        <div className="coach-request-workspace-body">
          <aside className="coach-request-master" aria-label="商议记录">
            <div id="coachRequestScopeHeading" className="coach-request-scope-heading">
              <div className="coach-request-scope-label"><h5 id="coachRequestScopeTitle">当前请求</h5><span id="coachRequestScopeCount" className="coach-request-scope-count">0</span></div>
            </div>{' '}
            <div id="coachRequestStudentFilterMount" className="coach-request-student-filter-mount"></div>{' '}
            <div id="coachRequestCurrentFilters" className="coach-request-filters" role="group" aria-label="筛选商议记录">
              <button className="coach-request-filter active" type="button" data-request-filter="all" aria-pressed="true">全部 <span id="coachRequestAllCount" className="coach-request-count">0</span></button>{' '}
              <button className="coach-request-filter" type="button" data-request-filter="coach" aria-pressed="false">等我回应 <span id="coachRequestFilterBadge" className="coach-request-count">0</span></button>{' '}
              <button className="coach-request-filter" type="button" data-request-filter="student" aria-pressed="false">等待对方 <span id="coachRequestStudentCount" className="coach-request-count">0</span></button>
            </div>{' '}
            <div id="coachRequestRecords" className="coach-request-record-list" aria-live="polite"></div>{' '}
            <details id="coachRequestHistory" className="request-history" hidden>
              <summary><span className="request-history-title">历史请求</span><span id="coachRequestHistoryCount" className="coach-request-count">0</span><svg className="control-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg></summary>{' '}
              <div id="coachRequestHistoryRecords" className="coach-request-record-list"></div>
            </details>
          </aside>

          <form id="coachRequestForm" className="coach-request-detail" aria-labelledby="coachRequestDialogTitle" aria-describedby="coachRequestType">
            <input id="coachRequestId" type="hidden" />
            <div id="coachRequestEmpty" className="empty-state coach-request-empty">
              <strong>暂无商议记录</strong>{' '}
              <p>新的特殊约课或预约修改请求会显示在这里。</p>
            </div>{' '}
            <div id="coachRequestDetailContent" className="coach-request-detail-content" hidden>
              <div className="coach-request-detail-heading">
                <div className="coach-request-title-line">
                  <h4 id="coachRequestDialogTitle">商议详情</h4>{' '}
                  <span id="coachRequestType" className="coach-request-type"></span>{' '}
                  <span id="coachRequestStatus" className="coach-request-status-pill"></span>
                </div>{' '}
                <span id="coachRequestActionLabel" className="coach-request-action-label"></span>
              </div>{' '}
              <div id="coachRequestSummary" className="coach-request-summary"></div>{' '}
              <p id="coachRequestConflict" className="coach-request-conflict" hidden></p>{' '}

              <section className="coach-request-conversation" aria-labelledby="coachRequestConversationTitle">
                <h5 id="coachRequestConversationTitle">交流记录</h5>{' '}
                <div id="coachRequestConversation" className="coach-request-conversation-list"></div>{' '}
                <div className="coach-request-reply-row">
                  <label className="visually-hidden" htmlFor="coachRequestReply">输入回复</label>{' '}
                  <input id="coachRequestReply" type="text" placeholder="输入回复…" />
                  <button id="sendCoachRequestReply" className="ghost-button" type="button">发送回复</button>
                </div>
              </section>{' '}

              <fieldset id="coachRequestProposalFields" className="coach-request-fields" hidden>
                <legend>提出具体方案</legend>{' '}
                <label>日期<input id="coachRequestDate" type="date" required /></label>{' '}
                <label>开始时间<input id="coachRequestStart" type="time" required /></label>{' '}
                <label>结束时间<input id="coachRequestEnd" type="time" required /></label>{' '}
                <label>地点<input id="coachRequestLocation" type="text" required /></label>{' '}
                <label>价格<input id="coachRequestPrice" type="number" min="0" step="0.01" required /></label>{' '}
                <div className="coach-request-proposal-actions">
                  <button id="cancelCoachRequestProposal" className="ghost-button" type="button">取消</button>{' '}
                  <button id="counterCoachRequest" className="primary-button" type="button">提交新方案</button>
                </div>
              </fieldset>{' '}

              <p id="coachRequestMessage" className="form-message" role="status"></p>{' '}
              <div className="coach-request-actions">
                <button id="endCoachRequest" className="coach-request-text-action is-danger" type="button">拒绝请求</button>{' '}
                <div className="coach-request-expiry-actions">
                  <span id="coachRequestExpiry"></span>{' '}
                  <button id="extendCoachRequest" className="coach-request-text-action" type="button">延长商议</button>
                </div>{' '}
                <div className="coach-request-primary-actions">
                  <button id="acceptCoachRequest" className="primary-button" type="button">接受当前方案</button>{' '}
                  <button id="openCoachRequestProposal" className="ghost-button" type="button">提出具体方案</button>
                </div>
              </div>{' '}
              <p id="coachRequestAcceptHint" className="coach-request-accept-hint" hidden></p>
            </div>
          </form>
        </div>
      </section>
      </div>
    </section>
  );
}

function SaveControls() {
  return (
    <section id="coachSaveToolbar" className="coach-save-toolbar" aria-label="编辑操作">
        <div className="profile-save-state" aria-live="polite">
          <span id="profileSaveStatus" className="profile-save-status" data-tone="saved">已保存</span>
        </div>

        <button id="saveProfileChanges" className="primary-button coach-header-action" type="button" disabled><svg className="coach-operation-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 3h13l4 4v14H3V3h1ZM7 3v6h10V3M7 21v-8h10v8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg><span id="coachSaveLabel">保存更改</span></button>
        <p id="coachSaveError" className="coach-save-error" role="alert" hidden></p>
    </section>
  );
}

function CoachWorkTimeDialog() {
  return (
    <dialog id="coachWorkTimeDialog" className="booking-dialog" aria-labelledby="coachWorkTimeTitle">
      <form id="coachWorkTimeForm">
        <h3 id="coachWorkTimeTitle">编辑开放时段</h3><p id="coachWorkTimeDate" className="coach-filter-note"></p>
        <div className="two-column"><label>开始时间<input id="coachWorkTimeStart" type="time" step="60" required/></label><label>结束时间<input id="coachWorkTimeEnd" type="time" step="60" required/></label></div>
        <label>授课地点<select id="coachWorkTimeLocation" required></select></label>
        <details className="availability-note"><summary>备注（可选）</summary><label>备注<textarea id="coachWorkTimeMemo" rows="2"></textarea></label></details>
        <p id="coachWorkTimeNote" className="coach-filter-note"></p>
        <p id="coachWorkTimeMessage" className="form-message" role="status"></p>
        <div className="planner-generate-actions"><button className="primary-button" type="submit">确认修改</button><button id="deleteCoachWorkTime" className="danger-button" type="button" hidden>确认删除</button><button id="cancelCoachWorkTime" className="ghost-button" type="button">取消</button></div>
      </form>
    </dialog>
  );
}

function CoachPhotoDialog() {
  return (
    <dialog id="coachPhotoDialog" className="booking-dialog coach-photo-dialog" aria-labelledby="coachPhotoDialogTitle">
      <form id="coachPhotoDialogForm" method="dialog">
        <div className="dialog-heading">
          <h3 id="coachPhotoDialogTitle">更换头像</h3>
          <button id="closeCoachPhotoDialog" className="icon-button" type="button" aria-label="关闭">×</button>
        </div>
        <div id="coachPhotoDialogPreview" className="avatar-preview coach-photo-dialog-preview" aria-label="照片预览">MC</div>
        <div className="coach-photo-dialog-controls">
          <button id="chooseCoachPhoto" className="ghost-button" type="button">选择照片</button>
          <input id="coachPhotoFile" type="file" accept="image/*" hidden />
          <p id="photoMessage" className="form-message" role="status" aria-live="polite"></p>
        </div>
        <div className="dialog-actions">
          <button id="cancelCoachPhotoDialog" className="ghost-button" type="button">取消</button>
          <button id="confirmCoachPhoto" className="primary-button" type="button" disabled>确定</button>
        </div>
      </form>
    </dialog>
  );
}

function BookingDetailsDialog() {
  return (
    <dialog id="bookingDetailsDialog" className="booking-dialog" aria-labelledby="bookingDetailsTitle">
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

function BlockDialog() {
  return (
    <dialog id="blockDialog" className="booking-dialog" aria-labelledby="blockDialogTitle">
      <form id="blockDialogForm" method="dialog" noValidate>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">课表日历</p>
            <h3 id="blockDialogTitle">添加不可预约时间</h3>
          </div>
          <button className="icon-button" type="button" id="closeBlockDialog" aria-label="关闭">×</button>
        </div>
        <label>
          日期
          <input id="blockDialogDate" type="date" required autoFocus aria-describedby="blockDialogDateMessage" />
          <span id="blockDialogDateMessage" className="dialog-field-message" role="alert" hidden></span>
        </label>
        <div className="two-column block-time-range">
          <label>
            开始时间
            <select id="blockDialogStart" required aria-describedby="blockDialogMessage"></select>
          </label>
          <label>
            结束时间
            <select id="blockDialogEnd" required aria-describedby="blockDialogMessage"></select>
          </label>
        </div>
        <p id="blockDialogMessage" className="dialog-field-message" role="alert" hidden></p>
        <label className="checkbox-row">
          <input id="blockRepeatWeekly" type="checkbox" />
          每周重复
        </label>
        <div className="dialog-actions">
          <button className="ghost-button" type="button" id="cancelBlockDialog">取消</button>
          <button className="primary-button" type="submit">添加不可预约时间</button>
        </div>
      </form>
    </dialog>
  );
}

function CoachCalendarDeleteDialog() {
  return (
    <dialog id="coachCalendarDeleteDialog" className="booking-dialog coach-calendar-delete-dialog" aria-labelledby="coachCalendarDeleteTitle" aria-describedby="coachCalendarDeleteSelection coachCalendarDeleteImpact">
      <form id="coachCalendarDeleteForm">
        <h3 id="coachCalendarDeleteTitle">删除开放时段</h3>
        <p id="coachCalendarDeleteSelection"></p>
        <p id="coachCalendarDeleteImpact"></p>
        <p>已有预约的时间、地点和价格不变；删除结果保存后发布。</p>
        <p id="coachCalendarDeleteMessage" className="form-message" role="alert" hidden></p>
        <div className="dialog-actions">
          <button id="cancelCoachCalendarDelete" className="ghost-button" type="button">取消</button>
          <button className="danger-button" type="submit">确认删除</button>
        </div>
      </form>
    </dialog>
  );
}

