import type { ReactNode } from "react";

export type WorkspaceRoom = "persona" | "resume" | "interview";

const roomMeta: Record<WorkspaceRoom, { index: string; label: string; subtitle: string }> = {
  persona: { index: "01", label: "档案与项目", subtitle: "建档对话 · PDF 导入 · 仓库实证" },
  resume: { index: "02", label: "简历与岗位", subtitle: "紧凑编排 · Typst PDF · 目标 JD" },
  interview: { index: "03", label: "模拟面试", subtitle: "实证追问 · 考官裁决 · 盲区沉淀" },
};

export function AppShell({
  room,
  onSelectRoom,
  pendingCount,
  profileRevision,
  onOpenReview,
  onLogout,
  children,
}: {
  room: WorkspaceRoom;
  onSelectRoom: (next: WorkspaceRoom) => void;
  pendingCount: number;
  profileRevision: number;
  onOpenReview: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const current = roomMeta[room];

  return (
    <div className="app-shell">
      <aside className="app-rail" aria-label="主导航">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <div>
            <div className="brand-title">Meridian</div>
            <div className="brand-sub">Forest Studio</div>
          </div>
        </div>

        <nav className="rail-nav">
          {(Object.keys(roomMeta) as WorkspaceRoom[]).map(key => {
            const item = roomMeta[key];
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
                  <span className="rail-index">{item.index}</span>
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}

          <button type="button" className="rail-btn" disabled title="Phase 2 开放">
            <span className="rail-label">
              <span className="rail-index">04</span>
              <span>成长画像与记忆</span>
            </span>
            <span className="rail-phase-tag">Phase 2</span>
          </button>
        </nav>

        <div className="rail-footer">
          <div className="rail-stat">
            <span>正式档案版本</span>
            <strong>v{profileRevision}</strong>
          </div>
          <button type="button" className="rail-btn" onClick={onLogout}>
            <span>退出登录</span>
          </button>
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
              className="review-trigger"
              onClick={onOpenReview}
              aria-label={`打开待核对抽屉，当前 ${pendingCount} 项`}
            >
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
