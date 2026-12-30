import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { IconCheck, IconClose } from "../../components/ui/Icons";
import {
  memoryTypeLabels,
  profileKeys,
  profileLabels,
  sourceLabels,
  type Candidate,
  type CandidateDraft,
  type MemoryType,
  type Queue,
} from "../../types/persona";
import { candidateToDraft } from "./draftUtils";
import { ProfileInputs, ProjectInputs, RepoSummaryBody } from "./PersonaForms";

function summarizeProfile(payload: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of profileKeys) {
    const val = payload[key];
    if (Array.isArray(val) && val.length > 0) parts.push(`${profileLabels[key]}：${val.join("、")}`);
    else if (typeof val === "string" && val.trim()) parts.push(`${profileLabels[key]}：${val}`);
  }
  return parts.join(" · ") || "基础档案更新";
}

export function ReviewDrawer({
  open,
  onClose,
  queue,
  drafts,
  setDrafts,
  busy,
  onDecideSingle,
  onConfirmAllFresh,
  onResubmitStale,
}: {
  open: boolean;
  onClose: () => void;
  queue: Queue;
  drafts: Record<string, CandidateDraft>;
  setDrafts: Dispatch<SetStateAction<Record<string, CandidateDraft>>>;
  busy: boolean;
  onDecideSingle: (item: Candidate, action: "CONFIRM" | "REJECT") => void;
  onConfirmAllFresh: () => void;
  onResubmitStale: (
    item: Exclude<
      Candidate,
      { kind: "REPO_SCAN" | "BLIND_SPOT" | "MEMORY" | "MEMORY_CHANGE" | "SPOT_UPDATE" }
    >
  ) => void;
}) {
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);
  if (!open) return null;

  const freshCount = queue.candidates.filter(
    c => c.kind === "SPOT_UPDATE" || c.base_revision === null || c.base_revision === queue.revision
  ).length;

  function toggleEdit(id: string) {
    setEditingIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AI 整理箱"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="drawer-panel">
        <header className="drawer-head">
          <div>
            <div className="actions-row">
              <h2 className="mono">AI 整理箱 · {queue.candidates.length}</h2>
              {queue.candidates.length > 0 && <span className="pill is-mint">可随时整理</span>}
            </div>
            <p style={{ fontSize: 12.5, marginTop: 4 }}>
              这里安静收纳 AI 异步提炼的建议与代码/面试分析，经你确认后才会并入个人空间
            </p>
          </div>
          <button
            type="button"
            className="micro-icon-btn"
            onClick={onClose}
            aria-label="关闭抽屉"
            title="关闭"
          >
            <IconClose size={16} />
          </button>
        </header>

        <div className="drawer-body">
          {queue.candidates.length === 0 ? (
            <div className="empty-box">
              整理箱很干净。当你通过 AI 建档、上传 PDF、扫描代码仓库或完成模拟面试复盘后，新的 AI 提炼建议会安静地收纳在这里。
            </div>
          ) : (
            queue.candidates.map(item => {
              const isEditing = Boolean(editingIds[item.id]);

              if (item.kind === "REPO_SCAN") {
                return (
                  <article className="candidate-tile" key={item.id}>
                    <div className="card-head">
                      <span className="pill is-mint">仓库静态扫描</span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                        {sourceLabels.REPO_SCAN}
                      </span>
                    </div>
                    <div>
                      <h3 style={{ fontSize: 15 }}>{item.payload.project_name} · 代码实证摘要</h3>
                      <p style={{ fontSize: 12.5, marginTop: 4 }}>
                        来源：<code>{item.payload.repo_url}</code>
                      </p>
                    </div>
                    <RepoSummaryBody summary={item.payload.summary} skeleton={item.payload.ast_skeleton} />
                    <footer className="candidate-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "CONFIRM")}
                      >
                        <IconCheck size={14} className="icon-mint" />
                        <span>确认入库</span>
                      </button>
                    </footer>
                  </article>
                );
              }

              if (item.kind === "SPOT_UPDATE") {
                const isMaster = item.payload.target_status === "MASTERED";
                return (
                  <article className="candidate-tile" key={item.id}>
                    <div className="card-head">
                      <span className={`pill ${isMaster ? "is-mint" : "is-amber"}`}>
                        {isMaster ? "复测通过 · 标记已掌握" : "申请盲区复测"}
                      </span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                        {sourceLabels[item.evidence.source_type] ?? item.evidence.source_type}
                      </span>
                    </div>
                    <div className="form-stack" style={{ gap: 6 }}>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded-full bg-sage font-mono text-ink">
                          {item.payload.skill_tag}
                        </span>
                        <span className="font-mono text-subink">
                          {item.payload.from_status} → {item.payload.target_status}
                        </span>
                      </div>
                      {item.payload.note && (
                        <p style={{ fontSize: 12.5, color: "var(--text-ink)" }}>
                          {item.payload.note}
                        </p>
                      )}
                    </div>
                    <footer className="candidate-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "CONFIRM")}
                      >
                        <IconCheck size={14} className="icon-mint" />
                        <span>{isMaster ? "确认已掌握" : "确认进入复测"}</span>
                      </button>
                    </footer>
                  </article>
                );
              }

              if (item.kind === "BLIND_SPOT") {
                const rawDraft = drafts[item.id] ?? candidateToDraft(item);
                const spot =
                  rawDraft.kind === "BLIND_SPOT"
                    ? rawDraft.spot
                    : {
                        skill_tag: item.payload.skill_tag,
                        category: item.payload.category,
                        severity: String(item.payload.severity),
                        expected_standard: item.payload.expected_standard,
                        action_item: item.payload.action_item,
                      };
                const updateSpot = (patch: Partial<typeof spot>) =>
                  setDrafts(prev => ({
                    ...prev,
                    [item.id]: { kind: "BLIND_SPOT", spot: { ...spot, ...patch } },
                  }));

                return (
                  <form
                    key={item.id}
                    className="candidate-tile"
                    onSubmit={e => {
                      e.preventDefault();
                      onDecideSingle(item, "CONFIRM");
                    }}
                  >
                    <div className="card-head">
                      <span className="pill is-amber">面试知识盲区 · 严重度 {spot.severity}/5</span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                        {sourceLabels.INTERVIEW_REVIEW}
                      </span>
                    </div>

                    {!isEditing ? (
                      <div className="form-stack" style={{ gap: 6 }}>
                        <h3 style={{ fontSize: 15 }}>{spot.skill_tag}</h3>
                        <p style={{ fontSize: 12.5 }}>{spot.expected_standard}</p>
                        <p style={{ fontSize: 12, color: "var(--text-subink)" }}>
                          改进建议：{spot.action_item}
                        </p>
                      </div>
                    ) : (
                      <div className="form-stack">
                        <div className="form-grid-2">
                          <label className="field">
                            盲区考点
                            <input
                              value={spot.skill_tag}
                              maxLength={120}
                              onChange={e => updateSpot({ skill_tag: e.target.value })}
                            />
                          </label>
                          <label className="field">
                            严重度（1–5）
                            <select
                              value={spot.severity}
                              onChange={e => updateSpot({ severity: e.target.value })}
                            >
                              {["5", "4", "3", "2", "1"].map(lv => (
                                <option key={lv} value={lv}>
                                  {lv}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <label className="field">
                          预期标准
                          <textarea
                            rows={2}
                            value={spot.expected_standard}
                            maxLength={1000}
                            onChange={e => updateSpot({ expected_standard: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          改进动作
                          <textarea
                            rows={2}
                            value={spot.action_item}
                            maxLength={1000}
                            onChange={e => updateSpot({ action_item: e.target.value })}
                          />
                        </label>
                      </div>
                    )}

                    <footer className="candidate-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => toggleEdit(item.id)}
                      >
                        {isEditing ? "收起" : "修改"}
                      </button>
                      <button className="btn btn-sm" disabled={busy}>
                        <IconCheck size={14} className="icon-mint" />
                        <span>确认入库</span>
                      </button>
                    </footer>
                  </form>
                );
              }

              if (item.kind === "MEMORY") {
                const rawDraft = drafts[item.id] ?? candidateToDraft(item);
                const mem =
                  rawDraft.kind === "MEMORY"
                    ? rawDraft.memory
                    : {
                        memory_type: item.payload.memory_type,
                        content: item.payload.content,
                        skill_tags: (item.payload.skill_tags ?? []).join(", "),
                      };
                const updateMem = (patch: Partial<typeof mem>) =>
                  setDrafts(prev => ({
                    ...prev,
                    [item.id]: { kind: "MEMORY", memory: { ...mem, ...patch } },
                  }));

                return (
                  <form
                    key={item.id}
                    className="candidate-tile"
                    onSubmit={e => {
                      e.preventDefault();
                      onDecideSingle(item, "CONFIRM");
                    }}
                  >
                    <div className="card-head">
                      <span className="pill is-mint">
                        长期记忆 · {memoryTypeLabels[mem.memory_type]}
                      </span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                        {sourceLabels.PREP_LOG}
                      </span>
                    </div>

                    {!isEditing ? (
                      <div className="form-stack" style={{ gap: 8 }}>
                        <p style={{ fontSize: 13.5, color: "var(--text-ink)", lineHeight: 1.6 }}>
                          {mem.content}
                        </p>
                        {item.payload.skill_tags.length > 0 && (
                          <ul className="chip-list">
                            {item.payload.skill_tags.slice(0, 6).map((tag, idx) => (
                              <li key={idx} className="chip">
                                {tag}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <div className="form-stack">
                        <label className="field">
                          记忆类型
                          <select
                            value={mem.memory_type}
                            onChange={e => updateMem({ memory_type: e.target.value as MemoryType })}
                          >
                            {(Object.keys(memoryTypeLabels) as MemoryType[]).map(k => (
                              <option key={k} value={k}>
                                {memoryTypeLabels[k]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          记忆内容
                          <textarea
                            rows={2}
                            maxLength={1000}
                            value={mem.content}
                            onChange={e => updateMem({ content: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          技能标签（逗号分隔，短词）
                          <input
                            value={mem.skill_tags}
                            onChange={e => updateMem({ skill_tags: e.target.value })}
                          />
                        </label>
                      </div>
                    )}

                    <footer className="candidate-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => toggleEdit(item.id)}
                      >
                        {isEditing ? "收起" : "修改"}
                      </button>
                      <button className="btn btn-sm" disabled={busy}>
                        <IconCheck size={14} className="icon-mint" />
                        <span>确认入库</span>
                      </button>
                    </footer>
                  </form>
                );
              }

              if (item.kind === "MEMORY_CHANGE") {
                const isSupersede = item.payload.change_type === "SUPERSEDE";
                return (
                  <article className="candidate-tile" key={item.id}>
                    <div className="card-head">
                      <span className={`pill ${isSupersede ? "is-mint" : "is-rose"}`}>
                        {isSupersede ? "替代旧记忆" : "撤回记忆"}
                      </span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                        {sourceLabels.MEMORY_CHANGE}
                      </span>
                    </div>
                    <div className="form-stack" style={{ gap: 8 }}>
                      <div className="rounded-lg bg-mist px-3 py-2 text-xs text-subink">
                        <span className="font-semibold">原记忆：</span>
                        <span className={isSupersede ? "line-through" : ""}>
                          {item.payload.target_content}
                        </span>
                      </div>
                      {isSupersede && item.payload.replacement && (
                        <div className="rounded-lg bg-sage px-3 py-2 text-xs text-ink">
                          <span className="font-semibold text-mint-ink">更新为：</span>
                          <span>{item.payload.replacement.content}</span>
                        </div>
                      )}
                      {item.payload.reason && (
                        <p style={{ fontSize: 12 }}>原因：{item.payload.reason}</p>
                      )}
                    </div>
                    <footer className="candidate-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "CONFIRM")}
                      >
                        <IconCheck size={14} className="icon-mint" />
                        <span>{isSupersede ? "确认替代" : "确认撤回"}</span>
                      </button>
                    </footer>
                  </article>
                );
              }

              const stale = item.base_revision !== queue.revision;
              const draft = drafts[item.id] ?? candidateToDraft(item);
              const sourceText = sourceLabels[item.evidence.source_type] ?? item.evidence.source_type;

              return (
                <form
                  key={item.id}
                  className="candidate-tile"
                  onSubmit={e => {
                    e.preventDefault();
                    if (stale) onResubmitStale(item);
                    else onDecideSingle(item, "CONFIRM");
                  }}
                >
                  <div className="card-head">
                    <span className={`pill ${item.kind === "PROJECT" ? "is-forest" : "is-mint"}`}>
                      {item.kind === "PROJECT" ? "项目经历" : "基础档案"}
                    </span>
                    <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                      {sourceText}
                    </span>
                  </div>

                  {stale && (
                    <div className="stale-banner">
                      档案版本已推进（基于 v{item.base_revision}，当前 v{queue.revision}），点击下方按钮同步后确认。
                    </div>
                  )}

                  {!isEditing ? (
                    item.kind === "PROJECT" ? (
                      <div className="form-stack" style={{ gap: 8 }}>
                        <div className="card-head">
                          <h3 style={{ fontSize: 15 }}>
                            {draft.kind === "PROJECT" ? draft.project.name || item.payload.name : item.payload.name}
                          </h3>
                          {(draft.kind === "PROJECT" ? draft.project.role : item.payload.role) && (
                            <span className="pill">
                              {draft.kind === "PROJECT" ? draft.project.role : item.payload.role}
                            </span>
                          )}
                        </div>
                        <p style={{ fontSize: 12.5 }}>
                          {(draft.kind === "PROJECT" ? draft.project.description : item.payload.description) ||
                            "点击「修改」可完善角色、技术栈、核心动作与量化指标。"}
                        </p>
                        {item.payload.tech_stack.length > 0 && (
                          <ul className="chip-list">
                            {item.payload.tech_stack.slice(0, 6).map((tech, idx) => (
                              <li key={idx} className="chip">
                                {tech}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <div className="form-stack" style={{ gap: 6 }}>
                        <h3 style={{ fontSize: 15 }}>更新个人基础资料</h3>
                        <p style={{ fontSize: 12.5 }}>{summarizeProfile(item.payload)}</p>
                      </div>
                    )
                  ) : draft.kind === "PROFILE" ? (
                    <ProfileInputs
                      draft={draft.fields}
                      visibleKeys={profileKeys}
                      onChange={(key, value) =>
                        setDrafts(prev => ({
                          ...prev,
                          [item.id]: {
                            kind: "PROFILE",
                            expanded: true,
                            fields: { ...draft.fields, [key]: value },
                          },
                        }))
                      }
                    />
                  ) : draft.kind === "PROJECT" ? (
                    <ProjectInputs
                      draft={draft.project}
                      onChange={(field, value) =>
                        setDrafts(prev => ({
                          ...prev,
                          [item.id]: {
                            kind: "PROJECT",
                            project: { ...draft.project, [field]: value },
                          },
                        }))
                      }
                    />
                  ) : null}

                  <footer className="candidate-footer">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => onDecideSingle(item, "REJECT")}
                    >
                      拒绝
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => toggleEdit(item.id)}
                    >
                      {isEditing ? "收起" : "修改"}
                    </button>
                    <button className="btn btn-sm" disabled={busy}>
                      <IconCheck size={14} className="icon-mint" />
                      <span>{stale ? "同步为最新候选" : "确认入库"}</span>
                    </button>
                  </footer>
                </form>
              );
            })
          )}
        </div>

        <footer className="drawer-footer">
          <span className="mono" style={{ fontSize: 12.5, color: "var(--text-subink)" }}>
            共 {queue.candidates.length} 条 AI 建议等待整理
          </span>
          {freshCount > 0 && (
            <button
              type="button"
              className="btn btn-mint btn-sm"
              disabled={busy}
              onClick={onConfirmAllFresh}
            >
              全部收纳入库（{freshCount}）
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
