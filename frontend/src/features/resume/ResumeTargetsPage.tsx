import { useState } from "react";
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

      <div className="bento-grid">
        {/* 左列：紧凑母版/定制简历编排 */}
        <section className="bento-card">
          <div className="card-head">
            <div>
              <h2>母版与定制简历</h2>
              {(directions.length > 0 || projects.some(p => p.tech_stack.length > 0)) && (
                <p style={{ fontSize: 12.5, marginTop: 2 }}>
                  建议方向：
                  {directions.length
                    ? directions.join("、")
                    : [...new Set(projects.flatMap(p => p.tech_stack))]
                        .slice(0, 5)
                        .map(t => `${t} 相关开发`)
                        .join("、")}
                </p>
              )}
            </div>
            {resume.version && (
              <span className={`pill mono ${resume.version.page_count > 1 ? "is-amber" : "is-mint"}`}>
                PDF {resume.version.page_count} 页{resume.version.page_count > 1 ? " · 已跨页" : ""}
              </span>
            )}
          </div>

          {projects.length > 0 && (
            <div className="form-stack" style={{ gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-subink)" }}>
                纳入生成的项目
              </span>
              <div className="project-toggle-strip">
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
            </div>
          )}

          <div className="actions-row">
            <button
              type="button"
              className="btn btn-mint"
              disabled={resume.busy || resume.dirty}
              onClick={() => void resume.generateMaster()}
            >
              {resume.version ? "重新生成母版" : "生成母版简历"}
            </button>
            {resume.version && (
              <>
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
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={resume.busy}
                  onClick={() => resume.version && void resume.downloadPdf(resume.version.id)}
                >
                  下载 PDF
                </button>
              </>
            )}
            {resume.dirty && (
              <button
                type="button"
                className="btn"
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

          {!resume.version ? (
            <div className="empty-box">
              尚未生成母版简历。确认基础资料与项目经历后，点击上方「生成母版简历」即可开始紧凑编排并导出中文 Typst PDF。
            </div>
          ) : (
            <div className="form-stack">
              {orderedSections.map(sec => {
                const groupItems = grouped.get(sec) ?? [];
                return (
                  <div className="bullet-group" key={sec}>
                    <span className="bullet-group-title">
                      {sectionLabels[sec] ?? "其他条目"}（{groupItems.length}）
                    </span>
                    {groupItems.map(item => {
                      const isEditing = editingItemId === item.item_id;
                      return (
                        <div
                          key={item.item_id}
                          className={`bullet-row ${item.is_locked ? "is-locked" : ""}`}
                        >
                          <div className="bullet-row-top">
                            <div className="bullet-text">{item.text}</div>
                            <div className="bullet-tools">
                              <button
                                type="button"
                                className={`icon-btn ${item.is_locked ? "is-locked" : ""}`}
                                disabled={resume.busy}
                                onClick={() => {
                                  if (!item.is_locked && isEditing) setEditingItemId(null);
                                  resume.toggleLock(item);
                                }}
                                title={item.is_locked ? "已锁定，重生成时保留" : "锁定条目"}
                              >
                                {item.is_locked ? "已锁" : "锁定"}
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                disabled={resume.busy || item.is_locked}
                                onClick={() => setEditingItemId(isEditing ? null : item.item_id)}
                              >
                                {isEditing ? "收起" : "编辑"}
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                disabled={resume.busy || item.is_locked || resume.items.length === 1}
                                onClick={() => resume.removeItem(item.item_id)}
                              >
                                移除
                              </button>
                            </div>
                          </div>
                          {isEditing && !item.is_locked && (
                            <label className="field">
                              <textarea
                                rows={3}
                                maxLength={24000}
                                value={item.text}
                                onChange={e => resume.editItem(item.item_id, { text: e.target.value })}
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

        {/* 右列：目标岗位 JD 与定制匹配 */}
        <section className="bento-card">
          <div className="card-head">
            <h2>目标岗位 · {resume.jds.length}</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAddingJD(!addingJD)}
            >
              {addingJD ? "收起导入" : "+ 添加目标岗位"}
            </button>
          </div>

          {addingJD && (
            <div className="form-stack">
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
            </div>
          )}

          {resume.preview && (
            <div className="candidate-tile">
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
                      resume.setPreview(curr => (curr ? { ...curr, company_name: e.target.value } : curr))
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
            </div>
          )}

          {resume.jds.length === 0 ? (
            <div className="empty-box">
              暂无目标岗位。点击右上角「+ 添加目标岗位」粘贴 JD 或上传截图，即可一键生成定制简历并测算技能缺口。
            </div>
          ) : (
            <div className="form-stack">
              {resume.jds.map(jd => {
                const isTailoredActive =
                  resume.version?.resume_type === "TAILORED" && resume.version.target_jd_id === jd.id;
                return (
                  <article className="jd-tile" key={jd.id}>
                    <div className="card-head">
                      <h3>
                        {jd.company_name ? `${jd.company_name} · ` : ""}
                        {jd.job_title}
                      </h3>
                      {isTailoredActive && (
                        <span className="pill is-mint mono">
                          匹配参考分 {resume.version?.match_score ?? 0}
                        </span>
                      )}
                    </div>
                    <div className="actions-row">
                      <select
                        className="compact-select"
                        aria-label="投递状态"
                        value={jd.application_status}
                        onChange={e => void resume.updateJDStatus(jd.id, e.target.value)}
                      >
                        {["SAVED", "APPLIED", "INTERVIEWING", "REJECTED", "OFFER"].map(status => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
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
                            去「档案与项目」补录缺失经历 →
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
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
