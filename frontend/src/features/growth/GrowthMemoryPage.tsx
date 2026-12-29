import { useState, type FormEvent } from "react";
import { IconEdit, IconSearch, IconSend, IconSparkles, IconTrash } from "../../components/ui/Icons";
import {
  logTypeLabels,
  memoryTypeLabels,
  type LogType,
  type Memory,
  type MemoryType,
  type PrepLog,
} from "../../types/persona";
import type { JD } from "../../types/resume";
import { GrowthPortraitPanel } from "./GrowthPortraitPanel";
import type { useGrowth } from "./useGrowth";

type GrowthController = ReturnType<typeof useGrowth>;

const extractionBadges: Record<PrepLog["extraction_status"], { text: string; cls: string }> = {
  PENDING: { text: "排队抽取…", cls: "bg-sage text-subink" },
  PROCESSING: { text: "AI 抽取中…", cls: "bg-amber-soft text-amber" },
  DONE: { text: "已提取候选", cls: "bg-mint-soft text-mint-ink" },
  FAILED: { text: "抽取失败", cls: "bg-rose-soft text-rose" },
};

export function GrowthMemoryPage({
  growth,
  jds,
  onOpenReview,
}: {
  growth: GrowthController;
  jds: JD[];
  onOpenReview: () => void;
}) {
  const [rawContent, setRawContent] = useState("");
  const [logType, setLogType] = useState<LogType | "">("");
  const [happenedAt, setHappenedAt] = useState("");
  const [relatedJdId, setRelatedJdId] = useState("");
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await growth.addLog({
      rawContent,
      logType,
      moodTag: "",
      relatedJdId,
      happenedAt,
    });
    if (ok) {
      setRawContent("");
      setHappenedAt("");
      setRelatedJdId("");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {growth.error && (
        <div className="banner-error" role="alert">
          <span>{growth.error}</span>
        </div>
      )}
      {growth.notice && (
        <div className="banner-notice" role="status">
          <span>{growth.notice}</span>
          <button type="button" className="btn btn-mint btn-sm" onClick={onOpenReview}>
            打开待核对
          </button>
        </div>
      )}

      <GrowthPortraitPanel activity={growth.activity} portrait={growth.portrait} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* 左列（7/12）：一句话微日记输入 + 备考时间轴 */}
        <section className="lg:col-span-7 flex flex-col gap-5 min-w-0">
          <div className="bg-surface border border-hairline rounded-2xl p-5 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-ink">一句话微日记</h2>
                <p className="text-xs text-subink mt-0.5">
                  随手记录刷题收获、真实面经或项目突破，支持补录过去日期；确认后沉淀为长期记忆
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sage text-subink text-xs font-medium shrink-0">
                <IconSparkles size={13} className="text-mint-ink" />
                <span>异步抽取</span>
              </span>
            </div>

            <form className="flex flex-col gap-3" onSubmit={e => void handleSubmit(e)}>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="日志分类">
                <button
                  type="button"
                  onClick={() => setLogType("")}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                    logType === ""
                      ? "bg-forest text-white"
                      : "bg-sage text-subink hover:text-ink"
                  }`}
                >
                  自动归类
                </button>
                {(Object.keys(logTypeLabels) as LogType[]).map(key => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLogType(key)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                      logType === key
                        ? "bg-forest text-white"
                        : "bg-sage text-subink hover:text-ink"
                    }`}
                  >
                    {logTypeLabels[key]}
                  </button>
                ))}
              </div>

              <textarea
                required
                minLength={2}
                maxLength={4000}
                rows={3}
                placeholder="例如：今天二面被问到 Redis 脑裂与 min-replicas-to-write 的权衡，复盘后整理了配置边界与降级方案。"
                value={rawContent}
                onChange={e => setRawContent(e.target.value)}
                className="w-full rounded-xl border border-hairline bg-mist px-3.5 py-2.5 text-sm text-ink placeholder:text-subink focus:outline-none focus:border-forest focus:bg-surface"
              />

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="datetime-local"
                    aria-label="补录发生时间（选填）"
                    value={happenedAt}
                    onChange={e => setHappenedAt(e.target.value)}
                    className="rounded-full border border-hairline bg-mist px-3 py-1.5 text-xs text-ink font-mono"
                    title="留空则默认当前时间，填写可补录历史日期"
                  />
                  {jds.length > 0 && (
                    <select
                      aria-label="关联目标岗位（选填）"
                      value={relatedJdId}
                      onChange={e => setRelatedJdId(e.target.value)}
                      className="rounded-full border border-hairline bg-mist px-3 py-1.5 text-xs text-ink"
                    >
                      <option value="">不关联岗位</option>
                      {jds.map(jd => (
                        <option key={jd.id} value={jd.id}>
                          {jd.company_name ? `${jd.company_name} · ` : ""}
                          {jd.job_title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={growth.busy || rawContent.trim().length < 2}
                  className="btn btn-sm"
                >
                  <span>{growth.busy ? "记录中…" : "记一笔"}</span>
                  <IconSend size={13} className="icon-lime" />
                </button>
              </div>
            </form>
          </div>

          {/* 备考时间轴 */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold text-ink">备考时间轴</h2>
                <span className="px-2 py-0.5 rounded-full bg-forest text-lime font-mono text-xs font-bold">
                  {growth.logs.length}
                </span>
              </div>
              <span className="text-xs text-subink">按发生时间倒序</span>
            </div>

            {growth.logs.length === 0 ? (
              <div className="empty-box">
                还没有记录。在上方随手记一句今天的备考收获、代码改动或面经复盘，系统会立刻展示原文并在后台抽取长期记忆。
              </div>
            ) : (
              growth.logs.map(log => {
                const badge = extractionBadges[log.extraction_status];
                return (
                  <article
                    key={log.id}
                    className="bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        {log.log_type && (
                          <span className="px-2.5 py-0.5 rounded-full bg-sage text-ink text-xs font-medium">
                            {logTypeLabels[log.log_type]}
                          </span>
                        )}
                        <span className="font-mono text-xs text-subink">
                          {new Date(log.happened_at).toLocaleString()}
                        </span>
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${badge.cls}`}>
                        {badge.text}
                      </span>
                    </div>
                    <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                      {log.raw_content}
                    </p>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* 右列（5/12）：语义检索 + 已确认长期记忆 */}
        <aside className="lg:col-span-5 flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold text-ink">已确认长期记忆</h2>
              <span className="px-2 py-0.5 rounded-full bg-mint-soft text-mint-ink font-mono text-xs font-bold">
                {growth.memories.length}
              </span>
            </div>
            <span className="text-xs text-subink">悬停可更新或撤回</span>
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
                : "暂无已确认记忆。记完微日记后，待核对抽屉会收到 AI 抽取的记忆卡片，经你确认后才会归档到这里。"}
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
                          onClick={() => (isEditingThis ? setSuperseding(null) : openSupersede(mem))}
                          title="更新/替代此记忆"
                          aria-label="更新或替代此记忆"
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
                          setSuperseding(curr => (curr ? { ...curr, content: e.target.value } : null))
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
                          提交替代待核对
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })
          )}
        </aside>
      </div>
    </div>
  );
}
