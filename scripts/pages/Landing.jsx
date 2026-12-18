export function LandingPage() {
  return (
    <main className="role-landing" aria-labelledby="landingHeading">
      <section className="landing-hero">
        <div className="landing-ice-scene" aria-hidden="true">
          <div className="skate-boot">
            <span className="boot-top"></span>
            <span className="boot-body"></span>
            <span className="boot-heel"></span>
            <span className="boot-blade"></span>
          </div>
          <div className="ice-ring ice-ring-one"></div>
          <div className="ice-ring ice-ring-two"></div>
        </div>
        <span className="snowflake snowflake-one" aria-hidden="true">✳</span>
        <span className="snowflake snowflake-two" aria-hidden="true">✳</span>
        <span className="snowflake snowflake-three" aria-hidden="true">✳</span>
        <div className="landing-copy">
          <div className="landing-brand-mark" aria-hidden="true">
          </div>
          <p className="eyebrow">冰场预约</p>
          <h1 id="landingHeading">滑冰私教课程预约</h1>
          <p className="landing-subtitle"><span></span>选择你的入口，开启专属冰上之旅<span></span></p>
          <div className="role-card-grid">
            <a className="role-card" href="student/login/index.html">
              <div className="role-card-icon calendar-icon" aria-hidden="true">
                <span></span>
              </div>
              <div>
                <span>学生入口</span>
                <strong>我要预约课程</strong>
                <small>登录后选择教练、场馆、时间和课程类型。</small>
              </div>
            </a>
            <a className="role-card" href="coach/login/index.html">
              <div className="role-card-icon check-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false">
                  <rect x="3.5" y="3.5" width="17" height="17" rx="3.5"></rect>
                  <path d="m7.5 12.25 3 3 6-6"></path>
                </svg>
              </div>
              <div>
                <span>教练入口</span>
                <strong>我要管理日程</strong>
                <small>登录后编辑资料、开放时间和实际课表。</small>
              </div>
            </a>
          </div>
          <p className="landing-tip">温馨提示：建议使用 Chrome、Safari 或 Edge 浏览器以获得最佳体验</p>
        </div>
      </section>
    </main>
  );
}


