import { useRef, useState, type FormEvent } from "react";
import {
  IconCheck,
  IconEdit,
  IconPlus,
  IconSend,
  IconUpload,
} from "../../components/ui/Icons";
import { profileKeys, profileLabels, type ProfileDraft, type ProjectDraft } from "../../types/persona";
import { chatPrompts } from "./draftUtils";
import { ProfileInputs, ProjectInputs } from "./PersonaForms";
import type { usePersona } from "./usePersona";

type PersonaController = ReturnType<typeof usePersona>;

export function ProfileProjectsPage({
  persona,
  onOpenReview,
}: {
  persona: PersonaController;
  onOpenReview: () => void;
}) {
  const [chatText, setChatText] = useState("");
  const [editingProfile, setEditingProfile] = useState(false);
  const [manualProfile, setManualProfile] = useState<ProfileDraft>({});
  const [addingProject, setAddingProject] = useState(false);
  const [projectDraft, setProjectDraft] = useState<ProjectDraft>(() => persona.emptyProjectDraft());
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const profile = persona.state?.profile;
  if (!profile) return <div className="empty-box">正在加载求职档案…</div>;

  const filledKeys = profileKeys.filter(key => {
    const value = profile[key];
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
  });
  const missingKeys = profileKeys.filter(key => !filledKeys.includes(key));

  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitChat(chatText);
    if (ok) setChatText("");
  }

  async function handleManualProfile(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitManualProfile(manualProfile);
    if (ok) {
      setEditingProfile(false);
      setManualProfile({});
    }
  }

  async function handleManualProject(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitManualProject(projectDraft);
    if (ok) {
      setAddingProject(false);
      setProjectDraft(persona.emptyProjectDraft());
    }
  }

  async function handleBindRepo(projectId: string, formEl: HTMLFormElement) {
    const form = new FormData(formEl);
    const url = String(form.get("github_url") ?? "");
    const file = form.get("file");
    const ok = await persona.bindRepo(
      projectId,
      url,
      file instanceof File && file.size > 0 ? file : undefined
    );
    if (ok) formEl.reset();
  }

  return (
    <div className="bento-grid">
      {/* 左列（5/12）：两轮建档对话 + 紧凑 PDF 导入卡片 */}
      <div className="bento-col">
        <section className="bento-card">
          <div className="card-head">
            <h2>建档对话</h2>
            <span className="pill is-mint mono">
              {persona.chatTurn <= 2 ? `第 ${persona.chatTurn} / 2 轮` : "可继续补充"}
            </span>
          </div>
          <p style={{ fontSize: 13 }}>
            用自然语言介绍你的背景与项目，AI 自动提取候选并推送至右上角「待核对」抽屉。
          </p>

          {persona.chatHistory.length > 0 && (
            <ol className="chat-log">
              {persona.chatHistory.map((entry, idx) => (
                <li key={idx} className="form-stack" style={{ gap: 8 }}>
                  <div className="chat-entry">
                    <span className="chat-entry-prompt">{entry.prompt}</span>
                    <span className="chat-entry-note">{entry.systemNote}</span>
                  </div>
                  <div className="chat-entry-user-bubble">{entry.userText}</div>
                </li>
              ))}
            </ol>
          )}

          {persona.chatTurn <= 2 ? (
            <form className="form-stack" onSubmit={e => void handleChatSubmit(e)}>
              <label className="field">
                {chatPrompts[persona.chatTurn - 1]}
                <textarea
                  required
                  minLength={2}
                  maxLength={8000}
                  rows={4}
                  placeholder={
                    persona.chatTurn === 1
                      ? "例如：我是北京邮电大学软件工程大三学生，想找北京或上海的后端开发实习，GitHub 是 https://github.com/example"
                      : "例如：做过校园秒杀系统，担任后端负责人，用 Go、Redis 和 PostgreSQL 实现库存预扣与异步下单，压测 QPS 2500"
                  }
                  value={chatText}
                  onChange={e => setChatText(e.target.value)}
                />
              </label>
              <div className="actions-row">
                <button className="btn btn-sm" disabled={persona.busy}>
                  <span>{persona.busy ? "AI 提取中…" : "发送并提取"}</span>
                  <IconSend size={14} className="icon-mint" />
                </button>
                {persona.chatTurn === 1 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={persona.busy}
                    onClick={() => persona.setChatTurn(2)}
                  >
                    跳到第 2 轮聊项目
                  </button>
                )}
              </div>
            </form>
          ) : (
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => persona.setChatTurn(2)}
              >
                继续补充项目
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  persona.setChatTurn(1);
                  persona.setChatHistory([]);
                }}
              >
                重置对话
              </button>
            </div>
          )}
        </section>

        {/* 紧凑 PDF 简历导入卡片（对齐 Stitch） */}
        <section className="form-stack" style={{ gap: 12 }}>
          <div className="upload-drop-card">
            <div className="actions-row" style={{ gap: 12, minWidth: 0 }}>
              <div className="upload-icon-box">
                <IconUpload size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: 14.5 }}>导入简历 PDF</h3>
                <p style={{ fontSize: 12.5 }}>
                  {persona.resumePreview
                    ? `已解析：${persona.resumePreview.filename}`
                    : "支持文字版 PDF 与扫描件视觉 OCR"}
                </p>
              </div>
            </div>
            <input
              ref={pdfInputRef}
              className="sr-file-input"
              type="file"
              accept="application/pdf,.pdf"
              disabled={persona.busy}
              onChange={e => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void persona.uploadResume(file);
              }}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={persona.busy}
              onClick={() => pdfInputRef.current?.click()}
            >
              {persona.resumePreview ? "重新上传" : "选择 PDF"}
            </button>
          </div>

          {persona.resumePreview && (
            <section className="bento-card">
              <div className="card-head">
                <h3>
                  解析原文核对（{persona.resumePreview.usedOcr ? "视觉 OCR" : "文本直读"}）
                </h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => persona.setResumePreview(null)}
                >
                  收起
                </button>
              </div>
              <label className="field">
                如识别有误可直接修改后重新提取
                <textarea
                  rows={5}
                  value={persona.resumePreview.text}
                  onChange={e =>
                    persona.setResumePreview(curr => (curr ? { ...curr, text: e.target.value } : null))
                  }
                />
              </label>
              <div className="actions-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={persona.busy}
                  onClick={() => void persona.reExtractPreview()}
                >
                  按修正原文重新提取
                </button>
              </div>
            </section>
          )}
        </section>
      </div>

      {/* 右列（7/12）：已确认档案摘要 + 结构化项目卡片 */}
      <div className="bento-col">
        <section className="bento-card">
          <div className="card-head">
            <div className="actions-row">
              <h2>已确认求职档案</h2>
              {filledKeys.length > 0 && (
                <span className="pill is-mint">
                  <IconCheck size={12} />
                  <span>v{profile.revision}</span>
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                if (!editingProfile) setManualProfile(persona.getProfileDraft());
                setEditingProfile(!editingProfile);
              }}
            >
              <IconEdit size={13} />
              <span>{editingProfile ? "收起编辑" : "编辑档案"}</span>
            </button>
          </div>

          {filledKeys.length === 0 ? (
            <div className="empty-box">
              尚未确认基础资料。你可以在左侧对话介绍自己、导入简历 PDF，或点击右上角「编辑档案」手动补充。
            </div>
          ) : (
            <>
              <div className="profile-kv">
                {filledKeys.map(key => {
                  const value = profile[key];
                  const display = Array.isArray(value) ? value.join("、") : value;
                  return (
                    <div className="profile-kv-item" key={key}>
                      <span>{profileLabels[key]}</span>
                      <strong>{display}</strong>
                    </div>
                  );
                })}
              </div>
              {missingKeys.length > 0 && !editingProfile && (
                <p className="profile-missing-hint">
                  待补充：{missingKeys.map(k => profileLabels[k]).join("、")}
                </p>
              )}
            </>
          )}

          {editingProfile && (
            <form className="form-stack" onSubmit={e => void handleManualProfile(e)}>
              <ProfileInputs
                draft={manualProfile}
                visibleKeys={profileKeys}
                onChange={(k, v) => setManualProfile(curr => ({ ...curr, [k]: v }))}
              />
              <div className="actions-row">
                <button className="btn btn-mint btn-sm" disabled={persona.busy}>
                  生成待核对资料
                </button>
              </div>
            </form>
          )}
        </section>

        <div className="section-bar" id="profile-projects">
          <div className="actions-row">
            <h2 style={{ fontSize: 16 }}>项目经历卡片</h2>
            <span className="pill is-forest mono">{profile.projects.length}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setAddingProject(!addingProject)}
          >
            <IconPlus size={14} className="icon-mint-ink" />
            <span>{addingProject ? "收起表单" : "添加项目"}</span>
          </button>
        </div>

        {addingProject && (
          <section className="bento-card">
            <form className="form-stack" onSubmit={e => void handleManualProject(e)}>
              <ProjectInputs
                draft={projectDraft}
                onChange={(f, v) => setProjectDraft(curr => ({ ...curr, [f]: v }))}
              />
              <div className="actions-row">
                <button className="btn btn-mint btn-sm" disabled={persona.busy}>
                  保存为待核对项目
                </button>
              </div>
            </form>
          </section>
        )}

        {profile.projects.length === 0 ? (
          <div className="empty-box">
            暂无已确认项目。通过左侧对话、导入 PDF 或点击「添加项目」，确认后即可在此关联 GitHub / ZIP 仓库并用于简历和模拟面试。
          </div>
        ) : (
          <div className="project-list">
            {profile.projects.map(project => {
              const repos = profile.project_repos.filter(r => r.project_id === project.id);
              return (
                <article className="bento-card" key={project.id}>
                  <div className="card-head">
                    <h3>{project.name}</h3>
                    {project.role && <span className="pill">{project.role}</span>}
                  </div>
                  {project.description && <p style={{ fontSize: 13.5 }}>{project.description}</p>}
                  {project.tech_stack.length > 0 && (
                    <ul className="chip-list">
                      {project.tech_stack.map((tech, idx) => (
                        <li key={idx} className="chip">
                          {tech}
                        </li>
                      ))}
                    </ul>
                  )}
                  {project.actions.length > 0 && (
                    <ul className="action-bullets">
                      {project.actions.map((act, idx) => (
                        <li key={idx}>{act}</li>
                      ))}
                    </ul>
                  )}
                  {Object.keys(project.metrics).length > 0 && (
                    <dl className="metric-strip">
                      {Object.entries(project.metrics).map(([k, v]) => (
                        <div className="metric-pill" key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  <details className="repo-fold">
                    <summary>+ 关联 GitHub 仓库或本地 ZIP 静态扫描</summary>
                    <form
                      className="form-stack"
                      style={{ marginTop: 10 }}
                      onSubmit={e => {
                        e.preventDefault();
                        void handleBindRepo(project.id, e.currentTarget);
                      }}
                    >
                      <label className="field">
                        GitHub 公开仓库地址
                        <input name="github_url" type="url" placeholder="https://github.com/owner/repo" />
                      </label>
                      <label className="field">
                        或上传本地 ZIP（≤20 MB）
                        <input name="file" type="file" accept=".zip,application/zip" />
                      </label>
                      <div className="actions-row">
                        <button className="btn btn-sm" disabled={persona.busy}>
                          开始静态扫描
                        </button>
                      </div>
                    </form>
                  </details>

                  {repos.length > 0 && (
                    <ul className="repo-status-list">
                      {repos.map(repo => {
                        const badge =
                          repo.scan_status === "DONE"
                            ? {
                                PENDING_USER: { text: "待核对", cls: "is-amber" },
                                CONFIRMED: { text: "已实证", cls: "is-mint" },
                                REJECTED: { text: "已拒绝", cls: "" },
                              }[repo.confirmation_status]
                            : {
                                PENDING: { text: "排队中…", cls: "" },
                                PROCESSING: { text: "扫描中…", cls: "is-amber" },
                                FAILED: { text: "未通过", cls: "is-rose" },
                              }[repo.scan_status];
                        return (
                          <li key={repo.repo_id} className="repo-status-row">
                            <div className="card-head">
                              <code>{repo.repo_url}</code>
                              <span
                                className={`pill ${badge.cls}`}
                                style={
                                  repo.scan_status === "DONE" &&
                                  repo.confirmation_status === "PENDING_USER"
                                    ? { cursor: "pointer" }
                                    : undefined
                                }
                                onClick={() => {
                                  if (
                                    repo.scan_status === "DONE" &&
                                    repo.confirmation_status === "PENDING_USER"
                                  ) {
                                    onOpenReview();
                                  }
                                }}
                              >
                                {badge.text}
                              </span>
                            </div>
                            {repo.error?.message && (
                              <p style={{ color: "var(--color-rose)", fontSize: 12 }}>
                                {repo.error.message}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
