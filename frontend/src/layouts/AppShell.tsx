import type { ReactNode } from "react";
import {
  IconFactCheck,
  IconFileText,
  IconForum,
  IconLogOut,
  IconSparkles,
  IconUser,
} from "../components/ui/Icons";

export type WorkspaceRoom = "persona" | "resume" | "interview";

const roomMeta: Record<
  WorkspaceRoom,
  { label: string; subtitle: string; Icon: typeof IconUser }
> = {
  persona: { label: "档案与项目", subtitle: "结构化求职档案与工程项目事实库", Icon: IconUser },
  resume: { label: "简历与岗位", subtitle: "主简历条目编排与目标岗位定制", Icon: IconFileText },
  interview: { label: "模拟面试", subtitle: "实证追问 · 影子考官 · 盲区沉淀", Icon: IconForum },
};

export function AppShell({
  room,
  onSelectRoom,
  pendingCount,
  profileRevision,
  reviewOpen,
  onOpenReview,
  onLogout,
  children,
}: {
  room: WorkspaceRoom;
  onSelectRoom: (next: WorkspaceRoom) => void;
  pendingCount: number;
  profileRevision: number;
  reviewOpen: boolean;
  onOpenReview: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const current = roomMeta[room];

  return (
    <div className="app-shell">
      <aside className="app-rail" aria-label="主工作区导航">
        <div>
          <div className="brand-mark">
            <span className="brand-dot" aria-hidden="true" />
            <div>
              <div className="brand-title">Meridian</div>
              <div className="brand-sub">AI Career Lab</div>
            </div>
          </div>

          <nav className="rail-nav">
            {(Object.keys(roomMeta) as WorkspaceRoom[]).map(key => {
              const { label, Icon } = roomMeta[key];
              const active = room === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`rail-btn ${active ? "is-active" : ""}`}
                  onClick={() => onSelectRoom(key)}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="rail-label">
                    <Icon size={17} className={active ? "icon-mint" : ""} />
                    <span>{label}</span>
                  </span>
                  {active && <span className="rail-active-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="rail-footer">
          <div className="rail-phase-card" aria-disabled="true" title="Phase 2 开放">
            <IconSparkles size={15} />
            <span>成长画像与记忆 · Phase 2</span>
          </div>

          <div className="rail-user-bar">
            <div className="rail-stat-pill">
              <span>档案版本</span>
              <strong className="mono">v{profileRevision}</strong>
            </div>
            <button
              type="button"
              className="rail-logout-btn"
              onClick={onLogout}
              title="退出登录"
              aria-label="退出登录"
            >
              <IconLogOut size={15} />
              <span>退出</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-left">
            <h1>{current.label}</h1>
            <span className="topbar-pill">{current.subtitle}</span>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className={`review-trigger ${reviewOpen ? "is-open" : ""}`}
              onClick={onOpenReview}
              aria-expanded={reviewOpen}
              aria-label={`打开待核对抽屉，当前 ${pendingCount} 项`}
            >
              <IconFactCheck size={15} className="icon-lime" />
              <span>待核对</span>
              <span className={`review-count ${pendingCount === 0 ? "is-zero" : ""}`}>
                {pendingCount}
              </span>
            </button>
          </div>
        </header>

        <main id="main" className="app-canvas">
          {children}
        </main>
      </div>
    </div>
  );
}
