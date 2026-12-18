export function CoachLoginIntro() {
  return (
    <section className="student-auth-hero">
      <div className="student-auth-copy">
        <h1 id="authHeading">管理<span>教练</span>后台</h1>
        <p>设置每周开放时间，维护资料和价格，并查看实际预约课表。</p>
      </div>

      <a data-demo-only="" hidden className="primary-button public-preview-button" href="../index.html">先进入 demo 后台</a>

      <div className="access-summary-list">
        <div className="access-summary-item">
          <span className="access-icon public-access-icon" aria-hidden="true">□</span>
          <div>
            <strong>未审核</strong>
            <p>可以提交教练资料，等待冰场或管理员确认。</p>
          </div>
        </div>
        <div className="access-summary-item">
          <span className="access-icon full-access-icon" aria-hidden="true">✓</span>
          <div>
            <strong>已登录</strong>
            <p>管理开放时间、学生预约、课程价格和授课场馆。</p>
          </div>
        </div>
      </div>

      <div className="student-auth-benefits">
        <div>
          <span>◇</span>
          <strong>资料管理</strong>
          <small>头像、价格、场馆</small>
        </div>
        <div>
          <span>○</span>
          <strong>开放时间</strong>
          <small>每周重复设置</small>
        </div>
        <div>
          <span>☆</span>
          <strong>预约课表</strong>
          <small>查看学生安排</small>
        </div>
      </div>
    </section>
  );
}

