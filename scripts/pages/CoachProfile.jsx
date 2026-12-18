export function CoachProfilePage() {
  return (
    <>

        <a className="skip-link" href="#profileContent">跳至教练资料</a>
        <header className="site-header">
          <a className="site-brand" href="../index.html" aria-label="冰场预约首页">
            <span className="brand-symbol" aria-hidden="true">✳</span>
            <span>冰场预约<small>一起，找到冰上的节奏</small></span>
          </a>
          <nav aria-label="主导航">
            <a className="button button-outline" id="profileLogin" href="../student/login/index.html">学生登录</a>
          </nav>
        </header>

        <main id="profileContent" className="profile-shell">
          <div className="page-context">
            <a href="../index.html">首页</a><span aria-hidden="true">/</span><span>教练公开资料</span>
            <span className="data-note" id="dataNote">正在读取教练资料…</span>
          </div>
          <div id="profileError" role="status" hidden></div>
          <div id="profileLayout" className="profile-layout" hidden>
            <div className="profile-main">
              <section className="coach-hero" aria-labelledby="coachName">
                <figure className="coach-portrait" id="coachPortrait">
                  <div className="portrait-fallback" id="portraitFallback">
                    <span id="coachInitials" aria-hidden="true"></span>
                    <p>教练照片暂未提供</p>
                  </div>
                  <img id="coachPhoto" alt="" hidden />
                  <figcaption>认识你的滑冰教练</figcaption>
                </figure>
                <div className="hero-copy">
                  <p className="eyebrow">ON THE ICE · 一对一私教</p>
                  <h1 id="coachName"></h1>
                  <div className="public-coach-identity" aria-label="教练身份信息">
                    <span className="public-coach-badge">
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2a5 5 0 0 1 3.9 8.13A8 8 0 0 1 20 17v3H4v-3a8 8 0 0 1 4.1-6.87A5 5 0 0 1 12 2Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 8c-3.31 0-6 2.24-6 5v1h12v-1c0-2.76-2.69-5-6-5Z" /></svg>
                      教练
                    </span>
                    <span id="coachDisciplines" className="public-identity-detail" hidden></span>
                  </div>
                  <p className="hero-description">从了解教练开始，<br />安排适合自己的冰上课程。</p>
                  <a className="text-link" id="profileDetailsLink" href="#teachingRinks">了解教学信息 <span aria-hidden="true">↓</span></a>
                </div>
              </section>

              <nav className="section-nav" aria-label="教练资料内容">
                <a id="aboutCoachNav" href="#aboutCoach" hidden>教练介绍</a>
                <a id="teachingSpecialtiesNav" href="#teachingSpecialties" hidden>教学专长</a>
                <a id="teachingRinksNav" href="#teachingRinks">服务冰场</a>
              </nav>

              <section className="detail-section" id="aboutCoach" aria-labelledby="aboutHeading" hidden>
                <p className="section-index">01 / ABOUT</p>
                <div><h2 id="aboutHeading">认识教练</h2><p id="coachBio"></p></div>
              </section>
              <section className="detail-section" id="teachingSpecialties" aria-labelledby="specialtiesHeading" hidden>
                <p className="section-index">02 / FOCUS</p>
                <div><h2 id="specialtiesHeading">教学专长</h2><div className="specialty-chips" id="coachSpecialties"></div></div>
              </section>
              <section className="detail-section" id="teachingRinks" aria-labelledby="rinksHeading">
                <p className="section-index">03 / LOCATIONS</p>
                <div><h2 id="rinksHeading">在哪里上课</h2><ul className="rink-list" id="coachRinks"></ul>
                  <p className="quiet-note" id="travelNote"></p>
                </div>
              </section>
            </div>

            <aside className="lesson-panel" aria-labelledby="lessonsHeading">
              <p className="eyebrow">给自己一段专注的练习时间</p>
              <h2 id="lessonsHeading">你的下一节冰上课</h2>
              <p className="lesson-intro">先了解课程，再选择合适的时间。</p>
              <ul className="lesson-list" id="publicLessons"></ul>
              <p className="price-note">价格为单次私教课费用，冰票需另购。</p>
              <a className="button button-primary" id="bookCoach" href="../student/index.html?view=public">查看可预约时间 <span aria-hidden="true">→</span></a>
              <p className="booking-help" id="bookingHelp">登录后可查看完整课表并预约。</p>
              <div className="booking-steps"><span>01 选时间</span><span>02 确认课程</span><span>03 提交预约</span></div>
              <p className="booking-rule">可预约时段、确认方式及提前预约要求，以预约页为准。</p>
            </aside>
          </div>
          <noscript><p>请启用 JavaScript 读取教练资料。你也可以<a href="../student/index.html?view=public">前往预约页面</a>。</p></noscript>
        </main>
        <footer className="site-footer"><span>冰场预约 · 让每次练习都有方向</span><span>教练资料与课程费用，以当前站点保存内容为准。</span></footer>

    </>
  );
}


