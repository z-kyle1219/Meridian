import { useState } from "react";
import {
  IconDownload,
  IconEdit,
  IconLock,
  IconPlus,
  IconTrash,
  IconUnlock,
} from "../../components/ui/Icons";
import type { Project } from "../../types/persona";
import type { ResumeItem } from "../../types/resume";
import type { useResume } from "./useResume";

type ResumeController = ReturnType<typeof useResume>;

const sectionLabels: Record<string, string> = {
  header: "基础信息",
  education: "教育背景",
  projects: "项目经历",
  campus: "校园经历",
};

const statusLabels: Record<string, string> = {
  SAVED: "已收藏",
  APPLIED: "已投递",
  INTERVIEWING: "面试中",
  REJECTED: "未通过",
  OFFER: "已拿 Offer",
};

const sectionOrder = ["header", "education", "projects", "campus"];

export function ResumeTargetsPage({
  resume,
  projects,
  directions,
  onGoToProjects,
}: {
  resume: ResumeController;
  projects: Project[];
  directions: string[];
  onGoToProjects: () => void;
}) {
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [addingJD, setAddingJD] = useState(false);
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");
  const [jdText, setJdText] = useState("");

  const grouped = new Map<string, ResumeItem[]>();
  for (const item of resume.items) {
    const key = item.section || "other";
    const list = grouped.get(key) ?? [];
    list.push(item);
    grouped.set(key, list);
  }
  const orderedSections = [
    ...sectionOrder.filter(sec => grouped.has(sec)),
    ...[...grouped.keys()].filter(sec => !sectionOrder.includes(sec)),
  ];

  async function handleSaveJD() {
    const ok = await resume.confirmSaveJD();
    if (ok) {
      setAddingJD(false);
      setCompany("");
      setTitle("");
      setJdText("");
    }
  }

  return (
    <div className="form-stack">
      {resume.error && (
        <div className="banner-error" role="alert">
          <span>{resume.error}</span>
        </div>
      )}
      {resume.notice && (
        <div className="banner-notice" role="status">
          <span>{resume.notice}</span>
        </div>
      )}

      <div className="bento-grid is-resume">
        {/* 主区（8/12）：悬浮版本栏 + 紧凑分组条目 */}
        <div className="bento-col" style={{ gap: 16 }}>
          <div className="toolbar-card">
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-mint btn-sm"
                disabled={resume.busy || resume.dirty}
                onClick={() => void resume.generateMaster()}
              >
                {resume.version ? "重新生成母版" : "生成母版简历"}
              </button>
              {resume.version && (
                <select
                  className="compact-select"
                  aria-label="历史版本"
                  value={resume.version.id}
                  disabled={resume.busy}
                  onChange={e => {
                    const next = resume.history.find(row => row.id === e.target.value);
                    if (next && (!resume.dirty || window.confirm("放弃当前未保存的修改？"))) {
                      setEditingItemId(null);
                      resume.selectVersion(next);
                    }
                  }}
                >
                  {resume.history.map(row => (
                    <option key={row.id} value={row.id}>
                      [{row.resume_type === "MASTER" ? "母版" : "定制"}]{" "}
                      {new Date(row.created_at).toLocaleString()} · {row.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              )}
              {resume.dirty && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={resume.busy}
                  onClick={() => {
                    setEditingItemId(null);
                    void resume.saveNewVersion();
                  }}
                >
                  保存为新版本
                </button>
              )}
            </div>

            {resume.version && (
              <div className="actions-row">
                <span className={`pill mono ${resume.version.page_count > 1 ? "is-amber" : ""}`}>
                  第 {resume.version.page_count} 页 · A4{resume.version.page_count > 1 ? " · 已跨页" : ""}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={resume.busy}
                  onClick={() => resume.version && void resume.downloadPdf(resume.version.id)}
                >
                  <IconDownload size={14} className="icon-mint" />
                  <span>下载 PDF</span>
                </button>
              </div>
            )}
          </div>

          <section className="bento-card">
            {(directions.length > 0 || projects.length > 0) && (
              <div className="form-stack" style={{ gap: 10 }}>
                {directions.length > 0 && (
                  <p style={{ fontSize: 12.5 }}>建议求职方向：{directions.join("、")}</p>
                )}
                {projects.length > 0 && (
                  <div className="project-toggle-strip" aria-label="纳入生成的项目">
                    {projects.map(project => {
                      const checked = !resume.excluded.includes(project.id);
                      return (
                        <label
                          key={project.id}
                          className={`toggle-chip ${checked ? "is-checked" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={resume.busy}
                            onChange={e => resume.toggleProjectIncluded(project.id, e.target.checked)}
                          />
                          <span>{project.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {!resume.version ? (
              <div className="empty-box">
                尚未生成母版简历。确认项目经历后，点击上方「生成母版简历」即可进行紧凑条目编排并导出中文 Typst PDF。
              </div>
            ) : (
              <div className="form-stack" style={{ gap: 18 }}>
                {orderedSections.map(sec => {
                  const groupItems = grouped.get(sec) ?? [];
                  return (
                    <div className="bullet-group" key={sec}>
                      <div
                        className="card-head"
                        style={{ paddingBottom: 6, borderBottom: "1px solid var(--border-hairline)" }}
                      >
                        <span className="bullet-group-title">
                          {sectionLabels[sec] ?? "其他条目"}
                        </span>
                        <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                          {groupItems.length} 条目
                        </span>
                      </div>

                      {groupItems.map(item => {
                        const isEditing = editingItemId === item.item_id;
                        return (
                          <div
                            key={item.item_id}
                            className={`bullet-row ${item.is_locked ? "is-locked" : ""} ${isEditing ? "is-editing" : ""}`}
                          >
                            <div className="bullet-row-top">
                              <div
                                className="bullet-text"
                                title={item.is_locked ? "已锁定，解锁后可编辑" : "点击编辑此条目"}
                                onClick={() => {
                                  if (!item.is_locked && !resume.busy) {
                                    setEditingItemId(isEditing ? null : item.item_id);
                                  }
                                }}
                              >
                                {item.text}
                              </div>
                              {item.is_locked && <span className="bullet-lock-dot">已锁</span>}
                              <div className="bullet-tools">
                                <button
                                  type="button"
                                  className={`micro-icon-btn ${item.is_locked ? "is-locked" : ""}`}
                                  disabled={resume.busy}
                                  onClick={() => {
                                    if (!item.is_locked && isEditing) setEditingItemId(null);
                                    resume.toggleLock(item);
                                  }}
                                  title={item.is_locked ? "解锁条目" : "锁定条目（重生成时保留）"}
                                  aria-label={item.is_locked ? "解锁条目" : "锁定条目"}
                                >
                                  {item.is_locked ? <IconLock size={14} /> : <IconUnlock size={14} />}
                                </button>
                                <button
                                  type="button"
                                  className="micro-icon-btn"
                                  disabled={resume.busy || item.is_locked}
                                  onClick={() => setEditingItemId(isEditing ? null : item.item_id)}
                                  title={isEditing ? "收起编辑" : "编辑条目"}
                                  aria-label={isEditing ? "收起编辑" : "编辑条目"}
                                >
                                  <IconEdit size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="micro-icon-btn is-danger"
                                  disabled={resume.busy || item.is_locked || resume.items.length === 1}
                                  onClick={() => resume.removeItem(item.item_id)}
                                  title="移除条目"
                                  aria-label="移除条目"
                                >
                                  <IconTrash size={14} />
                                </button>
                              </div>
                            </div>
                            {isEditing && !item.is_locked && (
                              <label className="field">
                                <textarea
                                  rows={3}
                                  maxLength={24000}
                                  value={item.text}
                                  onChange={e =>
                                    resume.editItem(item.item_id, { text: e.target.value })
                                  }
                                />
                              </label>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* 右列（4/12）：目标岗位 JD 卡片 */}
        <aside className="bento-col" style={{ gap: 14 }}>
          <div className="section-bar">
            <div className="actions-row">
              <h2 style={{ fontSize: 16 }}>目标岗位</h2>
              <span className="pill is-forest mono">{resume.jds.length}</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAddingJD(!addingJD)}
            >
              <IconPlus size={14} className="icon-mint-ink" />
              <span>{addingJD ? "收起" : "导入 JD"}</span>
            </button>
          </div>

          {addingJD && (
            <section className="bento-card">
              <div className="form-grid-2">
                <label className="field">
                  公司
                  <input value={company} onChange={e => setCompany(e.target.value)} maxLength={100} />
                </label>
                <label className="field">
                  岗位名称
                  <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} />
                </label>
              </div>
              <label className="field">
                职位描述（至少 30 字）
                <textarea
                  rows={4}
                  maxLength={30000}
                  value={jdText}
                  onChange={e => setJdText(e.target.value)}
                />
              </label>
              <div className="actions-row">
                <button
                  type="button"
                  className="btn btn-mint btn-sm"
                  disabled={resume.busy || jdText.trim().length < 30}
                  onClick={() => void resume.previewJD({ company, title, text: jdText })}
                >
                  解析职位描述
                </button>
              </div>
              <label className="field">
                或上传岗位截图（PNG / JPG / WEBP）
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={resume.busy}
                  onChange={e => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (file) void resume.previewJD({ company, title, file });
                  }}
                />
              </label>
            </section>
          )}

          {resume.preview && (
            <section className="bento-card">
              <div className="card-head">
                <h3>核对解析要求 · {resume.preview.job_title}</h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => resume.setPreview(undefined)}
                >
                  取消
                </button>
              </div>
              <div className="form-grid-2">
                <label className="field">
                  公司
                  <input
                    value={resume.preview.company_name ?? ""}
                    onChange={e =>
                      resume.setPreview(curr =>
                        curr ? { ...curr, company_name: e.target.value } : curr
                      )
                    }
                  />
                </label>
                <label className="field">
                  岗位
                  <input
                    value={resume.preview.job_title}
                    onChange={e =>
                      resume.setPreview(curr => (curr ? { ...curr, job_title: e.target.value } : curr))
                    }
                  />
                </label>
              </div>
              <label className="field">
                原文
                <textarea
                  rows={4}
                  value={resume.preview.raw_text}
                  onChange={e =>
                    resume.setPreview(curr => (curr ? { ...curr, raw_text: e.target.value } : curr))
                  }
                />
              </label>
              {(["required", "preferred", "focus"] as const).map(key => (
                <label className="field" key={key}>
                  {key === "required" ? "必需条件" : key === "preferred" ? "加分条件" : "岗位重点"}
                  <textarea
                    rows={2}
                    value={resume.requirementDraft[key]}
                    onChange={e =>
                      resume.setRequirementDraft(curr => ({ ...curr, [key]: e.target.value }))
                    }
                  />
                </label>
              ))}
              <button
                type="button"
                className="btn btn-mint btn-sm"
                disabled={resume.busy}
                onClick={() => void handleSaveJD()}
              >
                确认保存岗位
              </button>
            </section>
          )}

          {resume.jds.length === 0 ? (
            <div className="empty-box">
              暂无目标岗位。点击「导入 JD」粘贴职位描述或上传截图，即可一键生成定制简历并测算缺口。
            </div>
          ) : (
            resume.jds.map(jd => {
              const isTailoredActive =
                resume.version?.resume_type === "TAILORED" && resume.version.target_jd_id === jd.id;
              const req = jd.parsed_requirements;
              const previewTags = [...req.required, ...req.focus];
              return (
                <article className="bento-card" style={{ padding: 16, gap: 12 }} key={jd.id}>
                  <div className="form-stack" style={{ gap: 4 }}>
                    <div className="card-head">
                      <span className="pill">
                        {jd.company_name || "目标公司"} · {jd.source_type === "SCREENSHOT" ? "截图 JD" : "文本 JD"}
                      </span>
                      {isTailoredActive && (
                        <span className="pill is-mint mono">
                          匹配 {resume.version?.match_score ?? 0}%
                        </span>
                      )}
                    </div>
                    <h3 className="jd-full-title">{jd.job_title}</h3>
                  </div>

                  {previewTags.length > 0 && (
                    <ul className="jd-summary-points" aria-label="核心岗位要求">
                      {previewTags.slice(0, 3).map((point, idx) => (
                        <li key={`${point}-${idx}`}>{point}</li>
                      ))}
                      {previewTags.length > 3 && (
                        <li className="jd-summary-more">另有 {previewTags.length - 3} 项要求</li>
                      )}
                    </ul>
                  )}

                  <details className="repo-fold">
                    <summary>查看完整岗位要求与 JD 原文</summary>
                    <div className="jd-detail-box">
                      {req.required.length > 0 && (
                        <div>
                          <strong>必需条件：</strong>
                          <span>{req.required.join("、")}</span>
                        </div>
                      )}
                      {req.focus.length > 0 && (
                        <div>
                          <strong>岗位重点：</strong>
                          <span>{req.focus.join("、")}</span>
                        </div>
                      )}
                      {req.preferred.length > 0 && (
                        <div>
                          <strong>加分条件：</strong>
                          <span>{req.preferred.join("、")}</span>
                        </div>
                      )}
                      <div className="jd-raw-excerpt">{jd.raw_text}</div>
                    </div>
                  </details>

                  <div className="actions-row">
                    <select
                      className="compact-select"
                      aria-label="投递状态"
                      value={jd.application_status}
                      onChange={e => void resume.updateJDStatus(jd.id, e.target.value)}
                    >
                      {(["SAVED", "APPLIED", "INTERVIEWING", "REJECTED", "OFFER"] as const).map(
                        status => (
                          <option key={status} value={status}>
                            {statusLabels[status]}
                          </option>
                        )
                      )}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!resume.masterId || resume.busy || resume.dirty}
                      onClick={() => void resume.tailorForJD(jd)}
                    >
                      生成定制简历
                    </button>
                  </div>
                  {isTailoredActive && resume.version && (
                    <>
                      {resume.version.gaps.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ justifySelf: "start" }}
                          onClick={onGoToProjects}
                        >
                          去补录缺失经历 →
                        </button>
                      )}
                      {resume.version.risks.length > 0 && (
                        <ul className="jd-risks">
                          {resume.version.risks.map(risk => (
                            <li key={risk}>{risk}</li>
                          ))}
                        </ul>
                      )}
                    </>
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
