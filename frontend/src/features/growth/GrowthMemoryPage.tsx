import { useState, type FormEvent } from "react";
import { IconEdit, IconSearch, IconTrash } from "../../components/ui/Icons";
import {
  memoryTypeLabels,
  type Candidate,
  type Memory,
  type MemoryType,
  type Project,
} from "../../types/persona";
import type { JD } from "../../types/resume";
import { CompactHeatmapCard } from "./CompactHeatmapCard";
import { GrowthPortraitPanel } from "./GrowthPortraitPanel";
import { GrowthTimeline } from "./GrowthTimeline";
import { LogComposer } from "./LogComposer";
import type { useGrowth } from "./useGrowth";

type GrowthController = ReturnType<typeof useGrowth>;
type SpaceTab = "journal" | "overview";

export function GrowthMemoryPage({
  token,
  growth,
  projects,
  jds,
  pendingCandidates,
  personaBusy,
  onDecideMemory,
  onOpenReview,
}: {
  token: string;
  growth: GrowthController;
  projects: Project[];
  jds: JD[];
  pendingCandidates: Candidate[];
  personaBusy: boolean;
  onDecideMemory: (item: Candidate, action: "CONFIRM" | "REJECT") => void;
  onOpenReview: () => void;
}) {
  const [activeTab, setActiveTab] = useState<SpaceTab>("journal");
  const [searchInput, setSearchInput] = useState(growth.query);
  const [superseding, setSuperseding] = useState<{
    id: string;
    memoryType: MemoryType;
    content: string;
    skillTags: string;
  } | null>(null);

  function openSupersede(mem: Memory) {
    setSuperseding({
      id: mem.id,
      memoryType: mem.memory_type,
      content: mem.content,
      skillTags: mem.skill_tags.join(", "),
    });
  }

  async function handleSupersedeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!superseding) return;
    const ok = await growth.requestSupersede(superseding.id, {
      memoryType: superseding.memoryType,
      content: superseding.content,
      skillTags: superseding.skillTags,
    });
    if (ok) setSuperseding(null);
  }

  return (
    <div className="flex flex-col gap-5 min-w-0">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="mode-tabs" role="tablist" aria-label="个人空间视图">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "journal"}
            className={`mode-tab ${activeTab === "journal" ? "is-active" : ""}`}
            onClick={() => setActiveTab("journal")}
          >
            成长记录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "overview"}
            className={`mode-tab ${activeTab === "overview" ? "is-active" : ""}`}
            onClick={() => setActiveTab("overview")}
          >
            时光概览
          </button>
        </div>

        <span className="text-xs text-subink">
          {activeTab === "journal"
            ? "随手记录日常思考与突破，项目、面试与认知演进自动汇入成长时间轴"
            : "回看一整年的成长热力图、自述与实测画像及认知演进"}
        </span>
      </div>

      {growth.error && (
        <div className="banner-error" role="alert">
          <span>{growth.error}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => growth.setError("")}
          >
            关闭
          </button>
        </div>
      )}
      {growth.notice && (
        <div className="banner-notice" role="status">
          <span>{growth.notice}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => growth.setNotice("")}
          >
            关闭
          </button>
        </div>
      )}

      {activeTab === "overview" ? (
        <GrowthPortraitPanel activity={growth.activity} portrait={growth.portrait} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* 左列（7/12）：首屏置顶写作框 + 全足迹聚合成长时间轴 */}
          <section className="lg:col-span-7 flex flex-col gap-5 min-w-0">
            <div className="bg-surface border border-hairline rounded-2xl p-5 shadow-sm flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-ink">写一条成长记录</h2>
                <span className="text-xs text-subink">支持短句随记与长文复盘</span>
              </div>
              <LogComposer token={token} jds={jds} busy={growth.busy} onSubmit={growth.addLog} />
            </div>

            <GrowthTimeline
              token={token}
              logs={growth.logs}
              projects={projects}
              interviews={growth.interviews}
              evolutions={growth.portrait?.evolutions ?? []}
              jds={jds}
              pendingCandidates={pendingCandidates}
              busy={growth.busy}
              personaBusy={personaBusy}
              onEditLog={growth.editLog}
              onRemoveLog={growth.removeLog}
              onDecideMemory={onDecideMemory}
            />
          </section>

          {/* 右列（5/12）：紧凑 16 周小热力图 + 语义检索 & 长期记忆 */}
          <aside className="lg:col-span-5 flex flex-col gap-4 min-w-0">
            <CompactHeatmapCard
              activity={growth.activity}
              onOpenOverview={() => setActiveTab("overview")}
            />

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-ink">长期记忆库</h2>
                  <span className="px-2 py-0.5 rounded-full bg-mint-soft text-mint-ink font-mono text-xs font-bold">
                    {growth.memories.length}
                  </span>
                </div>
                <span className="text-xs text-subink">悬停可直接编辑或撤回</span>
              </div>

              <form
                className="flex items-center gap-2 bg-surface border border-hairline rounded-full px-3.5 py-1.5 shadow-sm"
                onSubmit={e => {
                  e.preventDefault();
                  void growth.searchMemories(searchInput);
                }}
              >
                <IconSearch size={14} className="text-subink shrink-0" />
                <input
                  type="search"
                  aria-label="检索长期记忆"
                  placeholder="按语义或技能关键词检索记忆…"
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  className="flex-1 bg-transparent border-0 text-xs text-ink placeholder:text-subink focus:outline-none"
                />
                {growth.query && (
                  <button
                    type="button"
                    className="text-xs text-subink hover:text-ink"
                    onClick={() => {
                      setSearchInput("");
                      void growth.searchMemories("");
                    }}
                  >
                    清除
                  </button>
                )}
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-full bg-sage text-ink text-xs font-medium hover:bg-hairline"
                >
                  检索
                </button>
              </form>

              {growth.memories.length === 0 ? (
                <div className="empty-box">
                  {growth.query
                    ? `未找到与「${growth.query}」相关的有效记忆。`
                    : "暂无长期记忆。写完成长记录后，AI 提炼的卡片会出现在记录下方，点一下「收进记忆库」即可沉淀到这里。"}
                  {pendingCandidates.some(c => c.kind === "MEMORY") && (
                    <div className="mt-2">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={onOpenReview}
                      >
                        在 AI 整理箱查看全部建议
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                growth.memories.map(mem => {
                  const isEditingThis = superseding?.id === mem.id;
                  return (
                    <article
                      key={mem.id}
                      className="group bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-sage text-ink text-xs font-semibold">
                          {memoryTypeLabels[mem.memory_type]}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs text-subink">
                            {new Date(mem.valid_from).toLocaleDateString()}
                          </span>
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            <button
                              type="button"
                              className="micro-icon-btn"
                              disabled={growth.busy}
                              onClick={() =>
                                isEditingThis ? setSuperseding(null) : openSupersede(mem)
                              }
                              title="更新此记忆"
                              aria-label="更新此记忆"
                            >
                              <IconEdit size={13} />
                            </button>
                            <button
                              type="button"
                              className="micro-icon-btn is-danger"
                              disabled={growth.busy}
                              onClick={() => void growth.requestRetract(mem.id)}
                              title="撤回此记忆"
                              aria-label="撤回此记忆"
                            >
                              <IconTrash size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                      <p className="text-sm text-ink leading-relaxed">{mem.content}</p>
                      {mem.skill_tags.length > 0 && (
                        <ul className="flex flex-wrap gap-1.5 list-none m-0 p-0">
                          {mem.skill_tags.slice(0, 6).map((tag, idx) => (
                            <li
                              key={`${tag}-${idx}`}
                              className="px-2 py-0.5 rounded-md bg-mist border border-hairline font-mono text-xs text-subink"
                            >
                              {tag}
                            </li>
                          ))}
                        </ul>
                      )}

                      {isEditingThis && superseding && (
                        <form
                          className="pt-2.5 border-t border-hairline flex flex-col gap-2"
                          onSubmit={e => void handleSupersedeSubmit(e)}
                        >
                          <textarea
                            rows={2}
                            required
                            maxLength={1000}
                            value={superseding.content}
                            onChange={e =>
                              setSuperseding(curr =>
                                curr ? { ...curr, content: e.target.value } : null
                              )
                            }
                            className="w-full rounded-xl border border-hairline bg-mist px-3 py-2 text-xs text-ink"
                          />
                          <input
                            placeholder="技能标签（逗号分隔）"
                            value={superseding.skillTags}
                            onChange={e =>
                              setSuperseding(curr =>
                                curr ? { ...curr, skillTags: e.target.value } : null
                              )
                            }
                            className="w-full rounded-xl border border-hairline bg-mist px-3 py-1.5 text-xs text-ink"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setSuperseding(null)}
                            >
                              取消
                            </button>
                            <button className="btn btn-mint btn-sm" disabled={growth.busy}>
                              保存更新
                            </button>
                          </div>
                        </form>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
