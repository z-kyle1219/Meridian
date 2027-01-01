import { useMemo, useRef, useState, type FormEvent } from "react";
import { deleteMediaImage, uploadMediaImage } from "../../api/media";
import { AuthImage } from "../../components/ui/AuthImage";
import {
  IconCamera,
  IconCheck,
  IconClose,
  IconEdit,
  IconImage,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconUser,
} from "../../components/ui/Icons";
import { ImageLightbox, type LightboxItem } from "../../components/ui/ImageLightbox";
import {
  profileKeys,
  profileLabels,
  type MediaAsset,
  type ProfileDraft,
  type ProjectDraft,
} from "../../types/persona";
import { IntakeAssistantDrawer } from "./IntakeAssistantDrawer";
import { ProfileInputs, ProjectInputs } from "./PersonaForms";
import type { usePersona } from "./usePersona";

type PersonaController = ReturnType<typeof usePersona>;

export function ProfileProjectsPage({
  token,
  persona,
  onOpenReview,
}: {
  token: string;
  persona: PersonaController;
  onOpenReview: () => void;
}) {
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [manualProfile, setManualProfile] = useState<ProfileDraft>({});
  const [addingProject, setAddingProject] = useState(false);
  const [projectDraft, setProjectDraft] = useState<ProjectDraft>(() => persona.emptyProjectDraft());
  const [newProjectCover, setNewProjectCover] = useState<MediaAsset | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<string>("");
  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);

  const coverInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const newProjCoverInputRef = useRef<HTMLInputElement>(null);

  const profile = persona.state?.profile;

  const { verifiedSkills, selfSkills } = useMemo(() => {
    if (!profile) return { verifiedSkills: [] as string[], selfSkills: [] as string[] };
    const verified = new Set<string>();
    for (const repo of profile.project_repos) {
      if (repo.confirmation_status === "CONFIRMED" && repo.summary) {
        for (const tech of repo.summary.verified_stack) verified.add(tech);
      }
    }
    const self = new Set<string>();
    for (const proj of profile.projects) {
      for (const tech of proj.tech_stack) {
        if (!verified.has(tech)) self.add(tech);
      }
    }
    return {
      verifiedSkills: [...verified].slice(0, 12),
      selfSkills: [...self].slice(0, 14),
    };
  }, [profile]);

  if (!profile) return <div className="empty-box">正在加载个人名片与作品集…</div>;

  const directions = Array.isArray(profile.target_directions) ? profile.target_directions : [];
  const bio = typeof profile.bio === "string" ? profile.bio : "";
  const basicKeys = (["school", "major", "grade", "city", "github_url"] as const).filter(
    key => Boolean(profile[key])
  );

  async function handleProfileImageUpload(file: File, kind: "avatar" | "cover") {
    setUploadingSlot(kind);
    persona.setError("");
    try {
      const asset = await uploadMediaImage(
        token,
        file,
        kind === "avatar" ? "PROFILE_AVATAR" : "PROFILE_COVER"
      );
      await persona.updateProfileMedia(
        kind === "avatar" ? { avatar_media_id: asset.id } : { cover_media_id: asset.id }
      );
    } catch (err) {
      persona.setError(err instanceof Error ? err.message : "图片上传失败");
    } finally {
      setUploadingSlot("");
    }
  }

  async function handleProjectCoverUpload(projectId: string, file: File) {
    setUploadingSlot(`proj-${projectId}`);
    persona.setError("");
    try {
      const asset = await uploadMediaImage(token, file, "PROJECT_COVER");
      await persona.updateProjectCover(projectId, asset.id);
    } catch (err) {
      persona.setError(err instanceof Error ? err.message : "作品封面上传失败");
    } finally {
      setUploadingSlot("");
    }
  }

  async function handleNewProjectCoverUpload(file: File) {
    setUploadingSlot("new-proj");
    persona.setError("");
    try {
      if (newProjectCover) {
        await deleteMediaImage(token, newProjectCover.id).catch(() => {});
      }
      const asset = await uploadMediaImage(token, file, "PROJECT_COVER");
      setNewProjectCover(asset);
    } catch (err) {
      persona.setError(err instanceof Error ? err.message : "作品封面上传失败");
    } finally {
      setUploadingSlot("");
    }
  }

  async function handleManualProfile(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitManualProfile(manualProfile);
    if (ok) {
      setEditingProfile(false);
      setManualProfile({});
    }
  }

  function closeAddProjectForm() {
    if (newProjectCover) {
      void deleteMediaImage(token, newProjectCover.id).catch(() => {});
      setNewProjectCover(null);
    }
    setAddingProject(false);
  }

  async function handleManualProject(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitManualProject(projectDraft, newProjectCover?.id ?? null);
    if (ok) {
      setAddingProject(false);
      setProjectDraft(persona.emptyProjectDraft());
      setNewProjectCover(null);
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
    <div className="flex flex-col gap-6">
      {/* 顶部：带氛围封面与自定义头像的个人名片卡 */}
      <section className="bg-surface border border-hairline rounded-2xl overflow-hidden shadow-sm flex flex-col">
        {/* 顶部封面图 */}
        <div className="relative h-36 sm:h-44 w-full bg-gradient-to-r from-forest via-forest-hover to-ocean-cta/80 overflow-hidden group">
          {profile.cover_url && (
            <button
              type="button"
              onClick={() =>
                setLightbox({
                  items: [{ id: profile.cover_media_id || "cover", url: profile.cover_url!, alt: "个人名片封面图" }],
                  index: 0,
                })
              }
              className="w-full h-full block"
              aria-label="查看封面大图"
            >
              <AuthImage
                token={token}
                src={profile.cover_url}
                alt="个人名片封面图"
                className="w-full h-full object-cover"
              />
            </button>
          )}
          <input
            ref={coverInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) void handleProfileImageUpload(file, "cover");
              e.target.value = "";
            }}
          />
          <div className="absolute top-3 right-3 flex items-center gap-1.5">
            <button
              type="button"
              disabled={persona.busy || uploadingSlot === "cover"}
              onClick={() => coverInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-forest/75 hover:bg-forest text-white text-xs font-medium border border-white/20 backdrop-blur-sm transition-colors"
            >
              <IconCamera size={13} />
              <span>{uploadingSlot === "cover" ? "上传中…" : profile.cover_url ? "更换封面" : "上传封面"}</span>
            </button>
            {profile.cover_url && (
              <button
                type="button"
                disabled={persona.busy}
                onClick={() => void persona.updateProfileMedia({ cover_media_id: null })}
                aria-label="移除封面图"
                title="移除封面图"
                className="w-7 h-7 rounded-full bg-forest/75 hover:bg-rose text-white inline-flex items-center justify-center border border-white/20 backdrop-blur-sm transition-colors"
              >
                <IconTrash size={12} />
              </button>
            )}
          </div>
        </div>

        {/* 名片主体 */}
        <div className="px-6 pb-6 flex flex-col gap-5">
          <div className="flex items-end justify-between gap-4 flex-wrap -mt-10 relative z-10">
            <div className="flex items-end gap-4 min-w-0">
              <div className="relative shrink-0">
                <div className="w-20 h-20 rounded-full border-4 border-surface bg-sage shadow-sm overflow-hidden flex items-center justify-center text-forest">
                  {profile.avatar_url ? (
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          items: [{ id: profile.avatar_media_id || "avatar", url: profile.avatar_url!, alt: "个人头像" }],
                          index: 0,
                        })
                      }
                      className="w-full h-full block"
                      aria-label="查看头像大图"
                    >
                      <AuthImage
                        token={token}
                        src={profile.avatar_url}
                        alt="个人头像"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <IconUser size={30} />
                  )}
                </div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) void handleProfileImageUpload(file, "avatar");
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={persona.busy || uploadingSlot === "avatar"}
                  onClick={() => avatarInputRef.current?.click()}
                  title="更换头像"
                  aria-label="更换头像"
                  className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-forest hover:bg-forest-hover text-white border-2 border-surface inline-flex items-center justify-center shadow-sm"
                >
                  <IconCamera size={12} />
                </button>
              </div>

              <div className="flex flex-col gap-1 pb-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-xl font-bold text-ink">我的个人名片</h2>
                  {profile.revision > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-mint-soft text-mint-ink font-mono text-xs font-semibold">
                      <IconCheck size={11} />
                      <span>v{profile.revision}</span>
                    </span>
                  )}
                  {profile.avatar_url && (
                    <button
                      type="button"
                      disabled={persona.busy}
                      onClick={() => void persona.updateProfileMedia({ avatar_media_id: null })}
                      className="text-xs text-subink hover:text-rose transition-colors"
                    >
                      移除头像
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0 pt-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAssistantOpen(true)}
              >
                <IconSparkles size={13} className="icon-mint-ink" />
                <span>AI 梳理 / 导入简历</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  if (!editingProfile) setManualProfile(persona.getProfileDraft());
                  setEditingProfile(!editingProfile);
                }}
              >
                <IconEdit size={13} className="icon-mint" />
                <span>{editingProfile ? "收起编辑" : "编辑名片"}</span>
              </button>
            </div>
          </div>

          <p className="text-sm text-ink leading-relaxed max-w-2xl">
            {bio || "写一句介绍现在的自己、热爱的技术方向或正在探索的课题吧。"}
          </p>

          {(directions.length > 0 || basicKeys.length > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              {directions.map(dir => (
                <span
                  key={dir}
                  className="px-3 py-1 rounded-full bg-forest text-white text-xs font-medium"
                >
                  {dir}
                </span>
              ))}
              {basicKeys.map(key => {
                const val = String(profile[key] ?? "");
                return (
                  <span
                    key={key}
                    className="px-3 py-1 rounded-full bg-mist border border-hairline text-xs text-ink"
                  >
                    <span className="text-subink mr-1">{profileLabels[key]}</span>
                    <strong>{val}</strong>
                  </span>
                );
              })}
            </div>
          )}

          {(verifiedSkills.length > 0 || selfSkills.length > 0) && (
            <div className="pt-4 border-t border-hairline flex flex-col gap-2">
              <span className="text-xs font-medium text-subink">技能云（自动汇总自作品集与代码实证）</span>
              <div className="flex flex-wrap gap-1.5">
                {verifiedSkills.map(skill => (
                  <span
                    key={`v-${skill}`}
                    className="px-2.5 py-1 rounded-full bg-mint-soft text-mint-ink font-mono text-xs font-semibold"
                  >
                    ✓ {skill}
                  </span>
                ))}
                {selfSkills.map(skill => (
                  <span
                    key={`s-${skill}`}
                    className="px-2.5 py-1 rounded-full bg-sage text-ink font-mono text-xs"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {editingProfile && (
            <form
              className="form-stack pt-4 border-t border-hairline"
              onSubmit={e => void handleManualProfile(e)}
            >
              <ProfileInputs
                draft={manualProfile}
                visibleKeys={profileKeys}
                onChange={(k, v) => setManualProfile(curr => ({ ...curr, [k]: v }))}
              />
              <div className="actions-row">
                <button className="btn btn-mint btn-sm" disabled={persona.busy}>
                  保存名片（直接生效）
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditingProfile(false)}
                >
                  取消
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* 下方：作品集卡片墙 */}
      <section className="flex flex-col gap-4" id="profile-projects">
        <div className="flex items-center justify-between gap-3 flex-wrap px-1">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-bold text-ink">作品集卡片墙</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-forest text-lime font-mono text-xs font-bold">
              {profile.projects.length}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => (addingProject ? closeAddProjectForm() : setAddingProject(true))}
          >
            <IconPlus size={14} className="icon-mint-ink" />
            <span>{addingProject ? "收起表单" : "添加作品"}</span>
          </button>
        </div>

        {addingProject && (
          <section className="bento-card">
            <form className="form-stack" onSubmit={e => void handleManualProject(e)}>
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-subink">作品封面图 / 成果截图（选填）</span>
                <input
                  ref={newProjCoverInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) void handleNewProjectCoverUpload(file);
                    e.target.value = "";
                  }}
                />
                {newProjectCover ? (
                  <div className="relative aspect-video max-w-sm rounded-xl overflow-hidden border border-hairline bg-mist">
                    <AuthImage
                      token={token}
                      src={newProjectCover.url}
                      alt="新作品封面预览"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label="移除封面预览"
                      onClick={() => {
                        void deleteMediaImage(token, newProjectCover.id).catch(() => {});
                        setNewProjectCover(null);
                      }}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-forest/80 text-white inline-flex items-center justify-center"
                    >
                      <IconClose size={13} />
                    </button>
                  </div>
                ) : (
                  <div>
                    <button
                      type="button"
                      disabled={uploadingSlot === "new-proj"}
                      onClick={() => newProjCoverInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-mist border border-hairline text-xs text-ink hover:border-forest"
                    >
                      <IconImage size={13} className="text-mint-ink" />
                      <span>{uploadingSlot === "new-proj" ? "上传中…" : "上传 16:9 封面图"}</span>
                    </button>
                  </div>
                )}
              </div>

              <ProjectInputs
                draft={projectDraft}
                onChange={(f, v) => setProjectDraft(curr => ({ ...curr, [f]: v }))}
              />
              <div className="actions-row">
                <button className="btn btn-mint btn-sm" disabled={persona.busy || uploadingSlot === "new-proj"}>
                  保存作品（直接生效）
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={closeAddProjectForm}
                >
                  取消
                </button>
              </div>
            </form>
          </section>
        )}

        {profile.projects.length === 0 ? (
          <div className="empty-box">
            还没有收录作品。点击右上角「添加作品」手动记录，或打开「AI 梳理 / 导入简历」从旧简历中一键提取。
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {profile.projects.map(project => {
              const repos = profile.project_repos.filter(r => r.project_id === project.id);
              const hasConfirmedCode = repos.some(
                r => r.scan_status === "DONE" && r.confirmation_status === "CONFIRMED"
              );
              const isUploadingCover = uploadingSlot === `proj-${project.id}`;
              return (
                <article
                  className="bg-surface border border-hairline rounded-2xl overflow-hidden shadow-sm flex flex-col"
                  key={project.id}
                >
                  {project.cover_url && (
                    <div className="relative aspect-video w-full bg-mist border-b border-hairline group">
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({
                            items: [{ id: project.id, url: project.cover_url!, alt: `${project.name} 封面图` }],
                            index: 0,
                          })
                        }
                        className="w-full h-full block"
                        aria-label={`查看 ${project.name} 封面大图`}
                      >
                        <AuthImage
                          token={token}
                          src={project.cover_url}
                          alt={`${project.name} 封面图`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-forest/80 hover:bg-forest text-white text-xs border border-white/20">
                          <IconCamera size={12} />
                          <span>{isUploadingCover ? "上传中…" : "更换封面"}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            disabled={persona.busy || isUploadingCover}
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) void handleProjectCoverUpload(project.id, file);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={persona.busy}
                          onClick={() => void persona.updateProjectCover(project.id, null)}
                          aria-label="移除项目封面"
                          title="移除项目封面"
                          className="w-7 h-7 rounded-full bg-forest/80 hover:bg-rose text-white inline-flex items-center justify-center border border-white/20"
                        >
                          <IconTrash size={12} />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="p-5 flex flex-col gap-3.5">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="flex flex-col gap-1">
                        <h3 className="font-display text-base font-bold text-ink">{project.name}</h3>
                        {project.created_at && (
                          <span className="font-mono text-[11px] text-subink">
                            收录于 {new Date(project.created_at).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {!project.cover_url && (
                          <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mist border border-hairline text-xs text-subink hover:text-ink hover:border-forest transition-colors">
                            <IconImage size={12} className="text-mint-ink" />
                            <span>{isUploadingCover ? "上传中…" : "上传封面"}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              disabled={persona.busy || isUploadingCover}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) void handleProjectCoverUpload(project.id, file);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                        {hasConfirmedCode && (
                          <span className="pill is-mint">
                            <IconCheck size={11} />
                            <span>代码实证</span>
                          </span>
                        )}
                        {project.role && <span className="pill">{project.role}</span>}
                      </div>
                    </div>

                    {project.description && (
                      <p className="text-sm text-subink leading-relaxed">{project.description}</p>
                    )}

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

                    <details className="repo-fold pt-2 border-t border-hairline">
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
                          <input
                            name="github_url"
                            type="url"
                            placeholder="https://github.com/owner/repo"
                          />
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
                                  PENDING_USER: { text: "待整理", cls: "is-amber" },
                                  CONFIRMED: { text: "已实证", cls: "is-mint" },
                                  REJECTED: { text: "已忽略", cls: "" },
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
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <IntakeAssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        persona={persona}
      />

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
