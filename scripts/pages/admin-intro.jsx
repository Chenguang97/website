export function AdminLoginIntro() {
  return (
    <section className="student-auth-hero">
      <div className="student-auth-copy">
        <h1 id="authHeading">管理<span>站点</span>后台</h1>
        <p>审核教练申请，管理场馆及站点业务资料。</p>
      </div>

      <a data-demo-only="" hidden className="primary-button public-preview-button" href="../index.html">先进入 demo 后台</a>

      <div className="access-summary-list">
        <div className="access-summary-item">
          <span className="access-icon public-access-icon" aria-hidden="true">□</span>
          <div>
            <strong>授权账号</strong>
            <p>管理员账号由站点授权提供，此入口不开放自行注册。</p>
          </div>
        </div>
        <div className="access-summary-item">
          <span className="access-icon full-access-icon" aria-hidden="true">✓</span>
          <div>
            <strong>已登录</strong>
            <p>管理站点资料与审核权限。</p>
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

