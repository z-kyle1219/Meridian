import { useEffect, type FormEvent } from "react";
import { IconClose, IconCompass } from "../../components/ui/Icons";

export function AuthDrawer({
  open,
  registerMode,
  busy,
  error,
  onClose,
  onSubmit,
  onToggleMode,
}: {
  open: boolean;
  registerMode: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onToggleMode: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <>
      <div
        className={`landing-scrim ${open ? "is-open" : ""}`}
        aria-hidden={!open}
        onClick={onClose}
      />
      <aside
        className={`landing-drawer ${open ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-labelledby="auth-drawer-heading"
      >
        <div>
          <div className="landing-drawer-head">
            <span className="landing-brand">
              <span className="landing-brand-mark" aria-hidden="true">
                <IconCompass size={15} />
              </span>
              <span className="landing-brand-name">Meridian</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClose}
              aria-label="关闭登录抽屉"
            >
              <IconClose size={15} />
              <span>关闭</span>
            </button>
          </div>

          <h2 id="auth-drawer-heading" className="landing-drawer-title">
            {registerMode ? "开启你的个人成长空间" : "欢迎回到 Meridian"}
          </h2>
          <p className="landing-drawer-sub">
            {registerMode
              ? "注册后直接进入空间，所有档案与成长记忆 100% 归你本人所有。"
              : "继续你的成长记录、定制简历编排与模拟面试复盘。"}
          </p>

          <form className="landing-auth-form" onSubmit={onSubmit}>
            <label className="field">
              邮箱地址
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
                maxLength={120}
              />
            </label>
            <label className="field">
              登录密码
              <input
                name="password"
                type="password"
                autoComplete={registerMode ? "new-password" : "current-password"}
                minLength={registerMode ? 10 : 1}
                placeholder={registerMode ? "至少 10 个字符" : "请输入密码"}
                maxLength={128}
                required
              />
            </label>

            {error && (
              <div className="banner-error" role="alert">
                <span>{error}</span>
              </div>
            )}

            <button className="btn landing-btn-submit" disabled={busy}>
              {busy ? "处理中…" : registerMode ? "注册并进入空间" : "立即登录"}
            </button>
            <button
              type="button"
              className="btn btn-ghost landing-btn-switch"
              disabled={busy}
              onClick={onToggleMode}
            >
              {registerMode ? "已有账号？去登录" : "没有账号？免费注册"}
            </button>
          </form>
        </div>

        <p className="landing-drawer-foot">
          AI 仅提供提炼建议，未经本人确认绝不覆盖你的正式画像与履历。
        </p>
      </aside>
    </>
  );
}
