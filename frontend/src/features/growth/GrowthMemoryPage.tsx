import { useState, type FormEvent } from "react";
import {
  IconCheck,
  IconEdit,
  IconPin,
  IconSearch,
  IconSparkles,
  IconTrash,
} from "../../components/ui/Icons";
import {
  logTypeLabels,
  memoryTypeLabels,
  moodTagLabels,
  type Candidate,
  type LogType,
  type Memory,
  type MemoryType,
  type MoodTag,
  type PrepLog,
} from "../../types/persona";
import type { JD } from "../../types/resume";
import { CompactHeatmapCard } from "./CompactHeatmapCard";
import { GrowthPortraitPanel } from "./GrowthPortraitPanel";
import { LogComposer } from "./LogComposer";
import type { useGrowth } from "./useGrowth";

type GrowthController = ReturnType<typeof useGrowth>;
type SpaceTab = "journal" | "overview";

export function GrowthMemoryPage({
  growth,
  jds,
  pendingCandidates,
  personaBusy,
  onDecideMemory,
  onOpenReview,
}: {
  growth: GrowthController;
  jds: JD[];
  pendingCandidates: Candidate[];
  personaBusy: boolean;
  onDecideMemory: (item: Candidate, action: "CONFIRM" | "REJECT") => void;
  onOpenReview: () => void;
}) {
  const [activeTab, setActiveTab] = useState<SpaceTab>("journal");
  const [searchInput, setSearchInput] = useState(growth.query);
  const [editingLog, setEditingLog] = useState<{
    id: string;
    rawContent: string;
    logType: LogType | "";
    moodTag: string;
    happenedDate: string;
  } | null>(null);
  const [superseding, setSuperseding] = useState<{
    id: string;
    memoryType: MemoryType;
    content: string;
    skillTags: string;
  } | null>(null);

  const pendingMemoryByLogId = new Map<string, Candidate[]>();
  for (const cand of pendingCandidates) {
    if (cand.kind === "MEMORY" && cand.evidence.source_type === "PREP_LOG") {
      const list = pendingMemoryByLogId.get(cand.evidence.source_id) ?? [];
      list.push(cand);
      pendingMemoryByLogId.set(cand.evidence.source_id, list);
    }
  }

  function startEditLog(log: PrepLog) {
    const dt = new Date(log.happened_at);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    setEditingLog({
      id: log.id,
      rawContent: log.raw_content,
      logType: log.log_type ?? "",
      moodTag: log.mood_tag ?? "",
      happenedDate: `${yyyy}-${mm}-${dd}`,
    });
  }

  async function handleSaveLogEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingLog) return;
    const ok = await growth.editLog(editingLog.id, {
      rawContent: editingLog.rawContent,
      logType: editingLog.logType || null,
      moodTag: editingLog.moodTag || null,
      happenedAt: editingLog.happenedDate ? `${editingLog.happenedDate}T12:00:00` : undefined,
    });
    if (ok) setEditingLog(null);
  }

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
    <div className="flex flex-col gap-5">
      {/* 顶部双轻 Tab：「成长记录」｜「时光概览」 */}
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
            ? "随手记录日常思考与突破，AI 提炼的记忆会安静地附在对应记录下方"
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
          {/* 左列（7/12）：首屏置顶写作框 + 成长时间轴 */}
          <section className="lg:col-span-7 flex flex-col gap-5 min-w-0">
            <div className="bg-surface border border-hairline rounded-2xl p-5 shadow-sm flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-ink">写一条成长记录</h2>
                <span className="text-xs text-subink">支持短句随记与长文复盘</span>
              </div>
              <LogComposer jds={jds} busy={growth.busy} onSubmit={growth.addLog} />
            </div>

            {/* 成长时间轴 */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-ink">成长时间轴</h2>
                  <span className="px-2 py-0.5 rounded-full bg-sage text-ink font-mono text-xs font-semibold">
                    {growth.logs.length}
                  </span>
                </div>
                <span className="text-xs text-subink">按发生时间倒序</span>
              </div>

              {growth.logs.length === 0 ? (
                <div className="empty-box">
                  这里还是安静的空白页。在上方写下今天的第一条成长记录——无论是一句顿悟、代码推进还是情绪复盘，都会沉淀在这里。
                </div>
              ) : (
                growth.logs.map(log => {
                  const isEditingThis = editingLog?.id === log.id;
                  const inlineMems = pendingMemoryByLogId.get(log.id) ?? [];
                  const moodLabel =
                    log.mood_tag && log.mood_tag in moodTagLabels
                      ? moodTagLabels[log.mood_tag as MoodTag]
                      : log.mood_tag;

                  return (
                    <article
                      key={log.id}
                      className="group bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {log.is_pinned && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-mint-soft text-mint-ink text-xs font-semibold">
                              <IconPin size={11} />
                              <span>高光</span>
                            </span>
                          )}
                          {moodLabel && (
                            <span className="px-2.5 py-0.5 rounded-full bg-mist border border-hairline text-ink text-xs font-medium">
                              {moodLabel}
                            </span>
                          )}
                          {log.log_type && (
                            <span className="px-2.5 py-0.5 rounded-full bg-sage text-subink text-xs font-medium">
                              {logTypeLabels[log.log_type]}
                            </span>
                          )}
                          <span className="font-mono text-xs text-subink">
                            {new Date(log.happened_at).toLocaleDateString()}
                          </span>
                          {(log.extraction_status === "PENDING" ||
                            log.extraction_status === "PROCESSING") && (
                            <span className="inline-flex items-center gap-1 text-xs text-subink">
                              <IconSparkles size={11} className="text-mint-ink" />
                              <span>正在整理记忆…</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            className={`micro-icon-btn ${log.is_pinned ? "is-locked" : ""}`}
                            disabled={growth.busy}
                            onClick={() =>
                              void growth.editLog(log.id, { isPinned: !log.is_pinned })
                            }
                            title={log.is_pinned ? "取消高光置顶" : "标记为高光"}
                            aria-label={log.is_pinned ? "取消高光置顶" : "标记为高光"}
                          >
                            <IconPin size={13} />
                          </button>
                          <button
                            type="button"
                            className="micro-icon-btn"
                            disabled={growth.busy}
                            onClick={() => (isEditingThis ? setEditingLog(null) : startEditLog(log))}
                            title="编辑此记录"
                            aria-label="编辑此记录"
                          >
                            <IconEdit size={13} />
                          </button>
                          <button
                            type="button"
                            className="micro-icon-btn is-danger"
                            disabled={growth.busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  "删除这条成长记录？（已确认入库的长期记忆会保留）"
                                )
                              ) {
                                void growth.removeLog(log.id);
                              }
                            }}
                            title="删除此记录"
                            aria-label="删除此记录"
                          >
                            <IconTrash size={13} />
                          </button>
                        </div>
                      </div>

                      {!isEditingThis ? (
                        <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                          {log.raw_content}
                        </p>
                      ) : (
                        editingLog && (
                          <form
                            className="flex flex-col gap-2.5 pt-1"
                            onSubmit={e => void handleSaveLogEdit(e)}
                          >
                            <textarea
                              rows={4}
                              required
                              minLength={2}
                              maxLength={4000}
                              value={editingLog.rawContent}
                              onChange={e =>
                                setEditingLog(curr =>
                                  curr ? { ...curr, rawContent: e.target.value } : null
                                )
                              }
                              className="w-full rounded-xl border border-hairline bg-mist px-3 py-2 text-sm text-ink leading-relaxed focus:outline-none focus:border-forest"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="date"
                                  aria-label="修改日期"
                                  value={editingLog.happenedDate}
                                  onChange={e =>
                                    setEditingLog(curr =>
                                      curr ? { ...curr, happenedDate: e.target.value } : null
                                    )
                                  }
                                  className="rounded-full border border-hairline bg-mist px-3 py-1 text-xs font-mono text-ink"
                                />
                                <select
                                  aria-label="修改状态"
                                  value={editingLog.moodTag}
                                  onChange={e =>
                                    setEditingLog(curr =>
                                      curr ? { ...curr, moodTag: e.target.value } : null
                                    )
                                  }
                                  className="rounded-full border border-hairline bg-mist px-3 py-1 text-xs text-ink"
                                >
                                  <option value="">无状态</option>
                                  {(Object.keys(moodTagLabels) as MoodTag[]).map(k => (
                                    <option key={k} value={k}>
                                      {moodTagLabels[k]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setEditingLog(null)}
                                >
                                  取消
                                </button>
                                <button className="btn btn-mint btn-sm" disabled={growth.busy}>
                                  保存修改
                                </button>
                              </div>
                            </div>
                          </form>
                        )
                      )}

                      {/* AI 提炼长期记忆：就地轻确认卡片 */}
                      {inlineMems.length > 0 && (
                        <div className="pt-2 border-t border-hairline flex flex-col gap-2">
                          {inlineMems.map(item => {
                            if (item.kind !== "MEMORY") return null;
                            return (
                              <div
                                key={item.id}
                                className="rounded-xl bg-mist px-3.5 py-2.5 flex items-start justify-between gap-3 flex-wrap"
                              >
                                <div className="flex flex-col gap-1 min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 text-xs text-mint-ink font-medium">
                                    <IconSparkles size={12} />
                                    <span>
                                      AI 提炼 · {memoryTypeLabels[item.payload.memory_type]}
                                    </span>
                                  </div>
                                  <p className="text-xs text-ink leading-relaxed">
                                    {item.payload.content}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={personaBusy}
                                    onClick={() => onDecideMemory(item, "REJECT")}
                                  >
                                    忽略
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-mint btn-sm"
                                    disabled={personaBusy}
                                    onClick={() => onDecideMemory(item, "CONFIRM")}
                                  >
                                    <IconCheck size={13} />
                                    <span>收进记忆库</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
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
