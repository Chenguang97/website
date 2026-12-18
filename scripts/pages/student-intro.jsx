export function StudentLoginIntro() {
  return (
    <section className="student-auth-hero">

      <div className="student-auth-copy">
        <h1 id="authHeading">预约<span>滑冰</span>课程</h1>
        <p>公开时间表随时可看，想真正上课时再注册。</p>
      </div>

      <a className="primary-button public-preview-button" href="../index.html?view=public">不注册，先看公开时间表</a>

      <div className="access-summary-list">
        <div className="access-summary-item">
          <span className="access-icon public-access-icon" aria-hidden="true">□</span>
          <div>
            <strong>未注册</strong>
            <p>可查看未来 3 小时是否有空档，暂不显示具体教练。</p>
          </div>
        </div>
        <div className="access-summary-item">
          <span className="access-icon full-access-icon" aria-hidden="true">✓</span>
          <div>
            <strong>已登录</strong>
            <p>解锁完整教练、场馆、价格，可直接预约上课。</p>
          </div>
        </div>
      </div>

    </section>
  );
}

