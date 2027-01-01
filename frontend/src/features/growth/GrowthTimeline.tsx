import { useMemo, useRef, useState, type FormEvent } from "react";
import { deleteMediaImage, MAX_LOG_IMAGES, uploadMediaImage } from "../../api/media";
import { AuthImage } from "../../components/ui/AuthImage";
import {
  IconCheck,
  IconClose,
  IconEdit,
  IconForum,
  IconImage,
  IconPin,
  IconSparkles,
  IconTrash,
  IconUser,
} from "../../components/ui/Icons";
import { ImageLightbox, type LightboxItem } from "../../components/ui/ImageLightbox";
import type { InterviewSummary } from "../../types/interview";
import {
  logTypeLabels,
  memoryTypeLabels,
  moodTagLabels,
  type Candidate,
  type LogType,
  type MediaAsset,
  type MemoryEvolution,
  type MoodTag,
  type PrepLog,
  type Project,
} from "../../types/persona";
import type { JD } from "../../types/resume";

type FilterKind = "ALL" | "PINNED" | "LOG" | "PROJECT" | "INTERVIEW" | "EVOLUTION" | "MILESTONE";

type TimelineEntry =
  | { id: string; kind: "LOG"; timestamp: string; tags: string[]; pinned: boolean; log: PrepLog }
  | { id: string; kind: "PROJECT"; timestamp: string; tags: string[]; pinned: boolean; project: Project }
  | { id: string; kind: "INTERVIEW"; timestamp: string; tags: string[]; pinned: boolean; session: InterviewSummary }
  | { id: string; kind: "EVOLUTION"; timestamp: string; tags: string[]; pinned: boolean; evolution: MemoryEvolution }
  | { id: string; kind: "MILESTONE"; timestamp: string; tags: string[]; pinned: boolean; jd: JD };

const filterLabels: { id: FilterKind; label: string }[] = [
  { id: "ALL", label: "全部足迹" },
  { id: "PINNED", label: "高光" },
  { id: "LOG", label: "成长记录" },
  { id: "PROJECT", label: "项目作品" },
  { id: "INTERVIEW", label: "面试复盘" },
  { id: "EVOLUTION", label: "认知演进" },
  { id: "MILESTONE", label: "求职节点" },
];

const modeLabels: Record<string, string> = {
  BASELINE_AUDIT: "摸底面",
  JD_TARGETED: "岗位面",
  REGRESSION_DRILL: "盲区复测",
};

function monthKey(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

export function GrowthTimeline({
  token,
  logs,
  projects,
  interviews,
  evolutions,
  jds,
  pendingCandidates,
  busy,
  personaBusy,
  onEditLog,
  onRemoveLog,
  onDecideMemory,
}: {
  token: string;
  logs: PrepLog[];
  projects: Project[];
  interviews: InterviewSummary[];
  evolutions: MemoryEvolution[];
  jds: JD[];
  pendingCandidates: Candidate[];
  busy: boolean;
  personaBusy: boolean;
  onEditLog: (
    logId: string,
    patch: {
      rawContent?: string;
      logType?: LogType | null;
      moodTag?: string | null;
      happenedAt?: string;
      isPinned?: boolean;
      imageMediaIds?: string[];
    }
  ) => Promise<boolean>;
  onRemoveLog: (logId: string) => Promise<boolean>;
  onDecideMemory: (item: Candidate, action: "CONFIRM" | "REJECT") => void;
}) {
  const [filterKind, setFilterKind] = useState<FilterKind>("ALL");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const [editUploading, setEditUploading] = useState(false);
  const [editUploadError, setEditUploadError] = useState("");
  const editFileRef = useRef<HTMLInputElement>(null);
  const [editingLog, setEditingLog] = useState<{
    id: string;
    rawContent: string;
    logType: LogType | "";
    moodTag: string;
    happenedDate: string;
    images: MediaAsset[];
    addedImageIds: string[];
  } | null>(null);

  const pendingMemoryByLogId = useMemo(() => {
    const map = new Map<string, Candidate[]>();
    for (const cand of pendingCandidates) {
      if (cand.kind === "MEMORY" && cand.evidence.source_type === "PREP_LOG") {
        const list = map.get(cand.evidence.source_id) ?? [];
        list.push(cand);
        map.set(cand.evidence.source_id, list);
      }
    }
    return map;
  }, [pendingCandidates]);

  const allEntries = useMemo<TimelineEntry[]>(() => {
    const items: TimelineEntry[] = [];
    for (const log of logs) {
      const tags: string[] = [];
      if (log.mood_tag && log.mood_tag in moodTagLabels) {
        tags.push(moodTagLabels[log.mood_tag as MoodTag]);
      } else if (log.mood_tag) {
        tags.push(log.mood_tag);
      }
      if (log.log_type) tags.push(logTypeLabels[log.log_type]);
      items.push({
        id: `log-${log.id}`,
        kind: "LOG",
        timestamp: log.happened_at,
        tags,
        pinned: log.is_pinned,
        log,
      });
    }
    for (const project of projects) {
      items.push({
        id: `proj-${project.id}`,
        kind: "PROJECT",
        timestamp: project.created_at || new Date().toISOString(),
        tags: project.tech_stack.slice(0, 5),
        pinned: false,
        project,
      });
    }
    for (const sess of interviews) {
      if (!sess.ended_at) continue;
      items.push({
        id: `int-${sess.id}`,
        kind: "INTERVIEW",
        timestamp: sess.ended_at || sess.started_at,
        tags: sess.passed_topics.slice(0, 4),
        pinned: false,
        session: sess,
      });
    }
    for (const ev of evolutions) {
      items.push({
        id: `evo-${ev.new_id}`,
        kind: "EVOLUTION",
        timestamp: ev.new_date,
        tags: ev.skill_tags.slice(0, 4),
        pinned: true,
        evolution: ev,
      });
    }
    for (const jd of jds) {
      if (jd.application_status === "INTERVIEWING" || jd.application_status === "OFFER") {
        items.push({
          id: `jd-${jd.id}`,
          kind: "MILESTONE",
          timestamp: jd.updated_at || jd.created_at || new Date().toISOString(),
          tags: [jd.application_status === "OFFER" ? "Offer" : "面试推进"],
          pinned: jd.application_status === "OFFER",
          jd,
        });
      }
    }
    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return items;
  }, [logs, projects, interviews, evolutions, jds]);

  const { months, topTags } = useMemo(() => {
    const monthSet = new Set<string>();
    const tagCounts = new Map<string, number>();
    for (const entry of allEntries) {
      const m = monthKey(entry.timestamp);
      if (m) monthSet.add(m);
      for (const tag of entry.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    return {
      months: [...monthSet].sort((a, b) => b.localeCompare(a)),
      topTags: [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([t]) => t),
    };
  }, [allEntries]);

  const visibleEntries = useMemo(() => {
    return allEntries.filter(entry => {
      if (filterKind === "PINNED" && !entry.pinned) return false;
      if (filterKind !== "ALL" && filterKind !== "PINNED" && entry.kind !== filterKind) return false;
      if (selectedMonth && monthKey(entry.timestamp) !== selectedMonth) return false;
      if (selectedTag && !entry.tags.includes(selectedTag)) return false;
      return true;
    });
  }, [allEntries, filterKind, selectedMonth, selectedTag]);

  function cancelEditLog() {
    if (editingLog?.addedImageIds.length) {
      for (const id of editingLog.addedImageIds) {
        void deleteMediaImage(token, id).catch(() => {});
      }
    }
    setEditingLog(null);
  }

  function startEditLog(log: PrepLog) {
    if (editingLog?.addedImageIds.length) {
      for (const id of editingLog.addedImageIds) {
        void deleteMediaImage(token, id).catch(() => {});
      }
    }
    const dt = new Date(log.happened_at);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    setEditUploadError("");
    setEditingLog({
      id: log.id,
      rawContent: log.raw_content,
      logType: log.log_type ?? "",
      moodTag: log.mood_tag ?? "",
      happenedDate: `${yyyy}-${mm}-${dd}`,
      images: log.images ?? [],
      addedImageIds: [],
    });
  }

  async function handleEditAddImages(fileList: FileList) {
    if (!editingLog) return;
    const incoming = Array.from(fileList).filter(f => f.type.startsWith("image/"));
    if (!incoming.length) return;
    const remaining = MAX_LOG_IMAGES - editingLog.images.length;
    if (remaining <= 0) {
      setEditUploadError(`单条成长记录最多附带 ${MAX_LOG_IMAGES} 张图片`);
      return;
    }
    setEditUploadError("");
    setEditUploading(true);
    try {
      const uploaded: MediaAsset[] = [];
      for (const file of incoming.slice(0, remaining)) {
        uploaded.push(await uploadMediaImage(token, file, "LOG_ATTACHMENT"));
      }
      setEditingLog(curr =>
        curr
          ? {
              ...curr,
              images: [...curr.images, ...uploaded].slice(0, MAX_LOG_IMAGES),
              addedImageIds: [...curr.addedImageIds, ...uploaded.map(u => u.id)],
            }
          : null
      );
    } catch (err) {
      setEditUploadError(err instanceof Error ? err.message : "图片上传失败");
    } finally {
      setEditUploading(false);
    }
  }

  async function handleSaveLogEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingLog) return;
    const ok = await onEditLog(editingLog.id, {
      rawContent: editingLog.rawContent,
      logType: editingLog.logType || null,
      moodTag: editingLog.moodTag || null,
      happenedAt: editingLog.happenedDate ? `${editingLog.happenedDate}T12:00:00` : undefined,
      imageMediaIds: editingLog.images.map(img => img.id),
    });
    if (ok) setEditingLog(null);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Header + Month Picker */}
      <div className="flex items-center justify-between gap-2 flex-wrap px-1">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-base font-bold text-ink">成长时间轴</h2>
          <span className="px-2 py-0.5 rounded-full bg-sage text-ink font-mono text-xs font-semibold">
            {visibleEntries.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {months.length > 0 && (
            <select
              aria-label="按月份回看"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-mono text-ink focus:outline-none focus:border-forest"
            >
              <option value="">全部月份</option>
              {months.map(m => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}
          {(filterKind !== "ALL" || selectedMonth || selectedTag) && (
            <button
              type="button"
              className="text-xs text-mint-ink hover:underline"
              onClick={() => {
                setFilterKind("ALL");
                setSelectedMonth("");
                setSelectedTag("");
              }}
            >
              重置筛选
            </button>
          )}
        </div>
      </div>

      {/* Kind & Tag Filter Strip */}
      <div className="flex flex-col gap-2 px-1">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="按足迹类型筛选">
          {filterLabels.map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterKind(tab.id)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                filterKind === tab.id
                  ? "bg-forest text-white"
                  : "bg-surface border border-hairline text-subink hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {topTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按标签筛选">
            <span className="text-[11px] text-subink">标签</span>
            {topTags.map(tag => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(active ? "" : tag)}
                  className={`px-2 py-0.5 rounded-md font-mono text-[11px] transition-colors ${
                    active
                      ? "bg-mint-soft text-mint-ink border border-mint"
                      : "bg-mist text-subink border border-hairline hover:text-ink"
                  }`}
                >
                  #{tag}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Aggregated Entries */}
      {visibleEntries.length === 0 ? (
        <div className="empty-box">
          {allEntries.length === 0
            ? "这里还是安静的空白页。在上方写下今天的第一条成长记录——无论是一句顿悟、项目推进还是复盘思考，都会汇入你的成长时间轴。"
            : "当前筛选条件下暂无足迹，试试切换类型或月份查看全部成长记录。"}
        </div>
      ) : (
        visibleEntries.map(entry => {
          if (entry.kind === "LOG") {
            const log = entry.log;
            const isEditingThis = editingLog?.id === log.id;
            const inlineMems = pendingMemoryByLogId.get(log.id) ?? [];
            const moodLabel =
              log.mood_tag && log.mood_tag in moodTagLabels
                ? moodTagLabels[log.mood_tag as MoodTag]
                : log.mood_tag;

            return (
              <article
                key={entry.id}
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
                      disabled={busy}
                      onClick={() => void onEditLog(log.id, { isPinned: !log.is_pinned })}
                      title={log.is_pinned ? "取消高光置顶" : "标记为高光"}
                      aria-label={log.is_pinned ? "取消高光置顶" : "标记为高光"}
                    >
                      <IconPin size={13} />
                    </button>
                    <button
                      type="button"
                      className="micro-icon-btn"
                      disabled={busy}
                      onClick={() => (isEditingThis ? cancelEditLog() : startEditLog(log))}
                      title="编辑此记录"
                      aria-label="编辑此记录"
                    >
                      <IconEdit size={13} />
                    </button>
                    <button
                      type="button"
                      className="micro-icon-btn is-danger"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm("删除这条成长记录？（已确认入库的长期记忆会保留）")) {
                          void onRemoveLog(log.id);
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
                  <>
                    <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                      {log.raw_content}
                    </p>
                    {log.images && log.images.length > 0 && (
                      <div
                        className={
                          log.images.length === 1
                            ? "pt-1"
                            : log.images.length === 2 || log.images.length === 4
                              ? "grid grid-cols-2 gap-2 pt-1"
                              : "grid grid-cols-3 gap-2 pt-1"
                        }
                      >
                        {log.images.map((img, idx) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() =>
                              setLightbox({
                                items: log.images.map((m, i) => ({
                                  id: m.id,
                                  url: m.url,
                                  alt: `成长记录配图 ${i + 1}`,
                                })),
                                index: idx,
                              })
                            }
                            className={`overflow-hidden rounded-xl border border-hairline bg-mist block w-full text-left focus:outline-none focus:ring-2 focus:ring-mint ${
                              log.images.length === 1 ? "max-h-72" : "aspect-square"
                            }`}
                          >
                            <AuthImage
                              token={token}
                              src={img.url}
                              alt={`成长记录配图 ${idx + 1}`}
                              className={`w-full object-cover hover:scale-[1.02] transition-transform ${
                                log.images.length === 1 ? "max-h-72" : "h-full"
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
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
                      {editUploadError && (
                        <div className="text-xs text-rose" role="alert">
                          {editUploadError}
                        </div>
                      )}
                      {editingLog.images.length > 0 && (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {editingLog.images.map((img, idx) => (
                            <div
                              key={img.id}
                              className="relative aspect-square rounded-xl overflow-hidden border border-hairline bg-mist"
                            >
                              <AuthImage
                                token={token}
                                src={img.url}
                                alt={`编辑中配图 ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                aria-label={`移除配图 ${idx + 1}`}
                                onClick={() => {
                                  if (editingLog.addedImageIds.includes(img.id)) {
                                    void deleteMediaImage(token, img.id).catch(() => {});
                                  }
                                  setEditingLog(curr =>
                                    curr
                                      ? {
                                          ...curr,
                                          images: curr.images.filter(m => m.id !== img.id),
                                          addedImageIds: curr.addedImageIds.filter(id => id !== img.id),
                                        }
                                      : null
                                  );
                                }}
                                className="absolute top-1 right-1 w-6 h-6 rounded-full bg-forest hover:bg-forest-hover text-white shadow-sm inline-flex items-center justify-center"
                              >
                                <IconClose size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={editFileRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            className="hidden"
                            onChange={e => {
                              if (e.target.files?.length) {
                                void handleEditAddImages(e.target.files);
                                e.target.value = "";
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={editUploading || editingLog.images.length >= MAX_LOG_IMAGES}
                            onClick={() => editFileRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mist border border-hairline text-xs text-ink hover:border-forest disabled:opacity-50"
                          >
                            <IconImage size={12} className="text-mint-ink" />
                            <span>
                              {editUploading
                                ? "上传中…"
                                : `配图 ${editingLog.images.length}/${MAX_LOG_IMAGES}`}
                            </span>
                          </button>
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
                            onClick={cancelEditLog}
                          >
                            取消
                          </button>
                          <button className="btn btn-mint btn-sm" disabled={busy || editUploading}>
                            保存修改
                          </button>
                        </div>
                      </div>
                    </form>
                  )
                )}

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
                              <span>AI 提炼 · {memoryTypeLabels[item.payload.memory_type]}</span>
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
          }

          if (entry.kind === "PROJECT") {
            const p = entry.project;
            return (
              <article
                key={entry.id}
                className="bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sage text-forest text-xs font-semibold">
                      <IconUser size={11} />
                      <span>作品里程碑</span>
                    </span>
                    {p.role && <span className="text-xs text-subink">{p.role}</span>}
                  </div>
                  <span className="font-mono text-xs text-subink">
                    {new Date(entry.timestamp).toLocaleDateString()}
                  </span>
                </div>
                <h3 className="font-display text-sm font-bold text-ink">{p.name}</h3>
                {p.cover_url && (
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({
                        items: [{ id: p.id, url: p.cover_url!, alt: `${p.name} 封面图` }],
                        index: 0,
                      })
                    }
                    className="overflow-hidden rounded-xl border border-hairline bg-mist aspect-video w-full block"
                  >
                    <AuthImage
                      token={token}
                      src={p.cover_url}
                      alt={`${p.name} 封面图`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}
                {p.description && <p className="text-xs text-subink leading-relaxed">{p.description}</p>}
                {p.tech_stack.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {p.tech_stack.slice(0, 6).map(t => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-md bg-mist border border-hairline font-mono text-[11px] text-subink"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          }

          if (entry.kind === "INTERVIEW") {
            const s = entry.session;
            return (
              <article
                key={entry.id}
                className="bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-mint-soft text-mint-ink text-xs font-semibold">
                      <IconForum size={11} />
                      <span>面试复盘 · {modeLabels[s.session_mode] ?? "模拟面试"}</span>
                    </span>
                    {s.overall_score !== null && (
                      <span className="font-mono text-xs font-bold text-ink">
                        {s.overall_score} 分
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs text-subink">
                    {new Date(entry.timestamp).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-xs text-ink leading-relaxed">
                  {s.summary || "已完成本场技术实证模拟面试。"}
                </p>
                {s.passed_topics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {s.passed_topics.slice(0, 5).map(topic => (
                      <span
                        key={topic}
                        className="px-2 py-0.5 rounded-full bg-mint-soft font-mono text-[11px] text-mint-ink"
                      >
                        PASS · {topic}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          }

          if (entry.kind === "EVOLUTION") {
            const ev = entry.evolution;
            return (
              <article
                key={entry.id}
                className="bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-mint-soft text-mint-ink text-xs font-semibold">
                    <IconSparkles size={11} />
                    <span>认知演进瞬间</span>
                  </span>
                  <span className="font-mono text-xs text-subink">
                    {new Date(ev.new_date).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-xs text-subink line-through">过去：{ev.old_content}</p>
                <p className="text-sm text-ink font-medium leading-relaxed">现在：{ev.new_content}</p>
              </article>
            );
          }

          const jd = entry.jd;
          const isOffer = jd.application_status === "OFFER";
          return (
            <article
              key={entry.id}
              className="bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                    isOffer ? "bg-mint-soft text-mint-ink" : "bg-sage text-forest"
                  }`}
                >
                  {isOffer ? "高光 · 收获 Offer" : "求职节点 · 进入面试"}
                </span>
                <span className="font-mono text-xs text-subink">
                  {new Date(entry.timestamp).toLocaleDateString()}
                </span>
              </div>
              <p className="text-sm font-semibold text-ink">
                {jd.company_name ? `${jd.company_name} · ` : ""}
                {jd.job_title}
              </p>
            </article>
          );
        })
      )}

      {lightbox && (
        <ImageLightbox
          token={token}
          items={lightbox.items}
          initialIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
