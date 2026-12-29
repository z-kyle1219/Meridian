import type { FormEvent } from "react";

export function AuthView({
  registerMode,
  busy,
  error,
  onSubmit,
  onToggleMode,
}: {
  registerMode: boolean;
  busy: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onToggleMode: () => void;
}) {
  return (
    <div className="auth-shell">
      <section className="auth-brand">
        <div>
          <div className="brand-mark">
            <span className="brand-dot" aria-hidden="true" />
            <div>
              <div className="brand-title">Meridian</div>
              <div className="brand-sub">Forest Studio</div>
            </div>
          </div>
          <h1>把项目实证、简历定制与技术面试连成闭环</h1>
          <p>
            每一条 AI 提取的档案、代码实证与面试盲区都经由你亲手核对入库，不编造指标，不丢失版本。
          </p>
          <ul className="auth-pillars">
            <li>01 · 两轮对话与 PDF 导入，快速生成可验证项目卡片</li>
            <li>02 · 紧凑母版/定制简历编排，支持锁定条目与中文 Typst PDF</li>
            <li>03 · 影子考官实时追问与异步盲区复盘，直击真实短板</li>
          </ul>
        </div>
        <p className="mono">MERIDIAN · PRECISION CAREER STUDIO</p>
      </section>

      <main id="main" className="auth-stage">
        <form className="auth-card" onSubmit={onSubmit}>
          <div>
            <h2>{registerMode ? "创建求职工作台" : "登录 Meridian"}</h2>
            <p style={{ marginTop: 4 }}>
              {registerMode ? "注册后可直接跳至工作台并随时补充资料" : "继续你的简历编排与模拟面试"}
            </p>
          </div>
          <label className="field">
            邮箱
            <input name="email" type="email" autoComplete="email" required maxLength={120} />
          </label>
          <label className="field">
            密码
            <input
              name="password"
              type="password"
              autoComplete={registerMode ? "new-password" : "current-password"}
              minLength={registerMode ? 10 : 1}
              placeholder={registerMode ? "至少 10 个字符" : ""}
              maxLength={128}
              required
            />
          </label>
          {error && (
            <div className="banner-error" role="alert">
              <span>{error}</span>
            </div>
          )}
          <div className="actions-row">
            <button className="btn" disabled={busy}>
              {busy ? "处理中…" : registerMode ? "注册并进入" : "登录"}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onToggleMode}>
              {registerMode ? "已有账号？去登录" : "没有账号？去注册"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
