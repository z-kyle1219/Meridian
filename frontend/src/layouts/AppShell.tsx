import type { ReactNode } from "react";
import {
  IconFileText,
  IconForum,
  IconInbox,
  IconLogOut,
  IconPlus,
  IconSparkles,
  IconUser,
} from "../components/ui/Icons";

export type WorkspaceRoom = "growth" | "persona" | "resume" | "interview";

const roomMeta: Record<
  WorkspaceRoom,
  { label: string; subtitle: string; Icon: typeof IconUser }
> = {
  growth: { label: "我的空间", subtitle: "成长记录 · 长期记忆 · 时光概览", Icon: IconSparkles },
  persona: { label: "名片与作品集", subtitle: "个人名片、技能云与项目作品墙", Icon: IconUser },
  resume: { label: "简历与岗位", subtitle: "母版编排与目标岗位定制", Icon: IconFileText },
  interview: { label: "模拟面试", subtitle: "项目实证追问与复盘沉淀", Icon: IconForum },
};

export function AppShell({
  room,
  onSelectRoom,
  pendingCount,
  profileRevision,
  companionName,
  companionOpen,
  onOpenCompanion,
  reviewOpen,
  onOpenReview,
  onOpenQuickCapture,
  onLogout,
  children,
}: {
  room: WorkspaceRoom;
  onSelectRoom: (next: WorkspaceRoom) => void;
  pendingCount: number;
  profileRevision: number;
  companionName: string;
  companionOpen: boolean;
  onOpenCompanion: () => void;
  reviewOpen: boolean;
  onOpenReview: () => void;
  onOpenQuickCapture: () => void;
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
              <div className="brand-sub">Personal Growth Space</div>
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
          <div className="rail-user-bar">
            <div className="rail-stat-pill">
              <span>档案快照</span>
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
              className="btn btn-sm"
              onClick={onOpenQuickCapture}
              aria-label="随手记一笔成长记录"
            >
              <IconPlus size={14} className="icon-mint" />
              <span>记一笔</span>
            </button>
            <button
              type="button"
              className={`inbox-trigger ${companionOpen ? "is-open" : ""}`}
              onClick={onOpenCompanion}
              aria-expanded={companionOpen}
              aria-label={`打开${companionName}伴侣对话`}
              title={`打开${companionName}：随口聊即可分流记录、整理名片/作品或检索记忆`}
            >
              <IconSparkles size={15} className="icon-mint-ink" />
              <span>{companionName}</span>
            </button>
            <button
              type="button"
              className={`inbox-trigger ${reviewOpen ? "is-open" : ""}`}
              onClick={onOpenReview}
              aria-expanded={reviewOpen}
              title={
                pendingCount > 0
                  ? `AI 整理箱：有 ${pendingCount} 条 AI 提炼内容可随时查看`
                  : "AI 整理箱：暂无新的 AI 提炼内容"
              }
              aria-label={
                pendingCount > 0
                  ? `打开 AI 整理箱，有 ${pendingCount} 条待整理建议`
                  : "打开 AI 整理箱"
              }
            >
              <IconInbox size={16} />
              <span className="hidden sm:inline">AI 整理箱</span>
              {pendingCount > 0 && <span className="inbox-dot" aria-hidden="true" />}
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
