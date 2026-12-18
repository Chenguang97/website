function LoginHeader() {
  return (
    <header className="student-auth-header">
      <div className="student-auth-brand">
        <div className="student-auth-logo" aria-hidden="true">
        </div>
        <div>
          <strong>冰场预约</strong>
          <span>专业滑冰教学预约平台</span>
        </div>
      </div>
      <a className="auth-back-link student-page-back site-home-link" href="../../index.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"><path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg><span>返回首页</span></a>
    </header>
  );
}

export function Login({ role, title, subtitle, id, register, children }) {
  const student = role === "student";
  return (
    <main className={student ? "student-auth-shell" : "student-auth-shell coach-auth-shell"} aria-labelledby="authHeading">
      <LoginHeader />
      {children}
      <section className="auth-panel student-login-panel">
        <div className="auth-copy">
          <div className="student-login-mark" aria-hidden="true">
          </div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>

        <form id={id} className="auth-form" data-auth-form="" method="post" action="/api/auth/login">
          <label hidden>姓名<span className="auth-input-wrap"><input name="name" type="text" autoComplete="name" maxLength="100" /></span></label>
          <label>邮箱<span className="auth-input-wrap auth-input-email"><input name="email" type="email" placeholder={role + "@example.com"} autoComplete="email" required /></span></label>
          <label>密码<span className="auth-input-wrap auth-input-password">
            <input name="password" maxLength="128" type="password" placeholder="输入密码" autoComplete="current-password" required />
            <button type="button" className="auth-eye" data-auth-visibility="" aria-label="显示密码" aria-pressed="false">◎</button>
          </span></label>
          <div className="password-help-row"><button type="button" className="forgot-password-link" data-auth-recovery="">忘记密码？</button></div>
          <div className="auth-form-row"><label className="checkbox-row"><input name="remember" type="checkbox" />记住我</label></div>
          <p data-auth-message="" role="status" aria-live="polite"></p>
          <button type="button" className="ghost-button" data-auth-retry="" hidden>重新连接</button>
          <button type="submit" className="primary-button auth-button" data-auth-submit="" disabled>登录</button>
          {register && <>
          <div className="auth-divider"><span>或</span></div>
          <button type="button" className="ghost-button auth-button" data-auth-register="" aria-pressed="false">{register}</button>
          </>}
          <button type="button" className="ghost-button" data-auth-continue="" hidden>继续使用当前账号</button>
          <button type="button" className="ghost-button" data-auth-logout="" hidden>退出登录</button>
          {student ? <a className="ghost-button auth-button" data-demo-only="" hidden href="../index.html?access=full">本地 demo：模拟已登录</a> : <a className="ghost-button" data-demo-only="" hidden href="../index.html">本地 demo：预览后台</a>}
        </form>
      </section>
    </main>
  );
}
