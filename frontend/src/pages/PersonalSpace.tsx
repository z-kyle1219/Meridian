import { useEffect, useRef, useState } from "react";
import type { Route } from "../App";
import { confirmProfile, getProfile, type ApiProfile } from "../api";
import Top from "../components/Top";
import Avatar from "../components/Avatar";
import JobScreenshot from "../components/JobScreenshot";
import { useProfile } from "../store";
import type { Employment } from "../types";
import Report from "./Report";
import Upload from "./Upload";

const SECTIONS = [
  ["portrait", "求职画像"],
  ["materials", "简历与项目"],
  ["preferences", "求职目标"],
  ["review", "面试报告"],
] as const;

function ConfirmedPortrait({ onSetup }: { onSetup: () => void }) {
  const { profile, patch } = useProfile();
  const profileId = profile.backendProfileId;
  const canSave = !!(profile.summary?.trim() || profile.skills?.length || profile.experiences?.length ||
    profile.stories.trim() || profile.projects.length);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState<ApiProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!profileId) return;
    let active = true;
    void getProfile(profileId).then(
      (result) => { if (active) setSaved(result); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [profileId, attempt]);

  async function save() {
    setSaving(true);
    setSaveError("");
    try {
      const result = await confirmProfile(profile);
      patch({ backendProfileId: result.id, profileReviewed: true });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "画像保存失败。");
    } finally {
      setSaving(false);
    }
  }

  if (!profileId) return (
    <div className="row wrap between mt-8" style={{ gap: 8 }}>
      <p className="small">暂无已确认的求职画像。</p>
      {canSave ? (
        <button type="button" className="pill sm" disabled={saving} onClick={() => void save()}>
          {saving ? "保存中…" : "用现有资料建立画像"}
        </button>
      ) : (
        <button type="button" className="pill sm" onClick={onSetup}>添加简历或经历</button>
      )}
      {saveError && <p className="small warn" role="alert">{saveError}</p>}
    </div>
  );
  if (failed) return (
    <div className="row wrap between mt-8" style={{ gap: 8 }}>
      <p className="small warn" role="alert">求职画像加载失败。</p>
      <button type="button" className="pill sm" onClick={() => {
        setFailed(false);
        setAttempt((value) => value + 1);
      }}>重试</button>
    </div>
  );
  if (!saved) return <p className="small mt-8" role="status">正在加载求职画像…</p>;

  const { summary, skills, experiences } = saved.capabilities;
  const visibleSkills = skills.filter((skill) => skill.trim());
  const visibleExperiences = experiences.filter((experience) => experience.trim());
  return (
    <>
      {summary.trim() && <p className="mt-16" style={{ whiteSpace: "pre-wrap" }}>{summary}</p>}
      {visibleSkills.length > 0 && (
        <div className="mt-16">
          <h3 className="h3">技能</h3>
          <div className="row wrap mt-8" style={{ gap: 8 }}>
            {[...new Set(visibleSkills)].map((skill) => <span className="tag" key={skill}>{skill}</span>)}
          </div>
        </div>
      )}
      {visibleExperiences.length > 0 && (
        <div className="mt-16">
          <h3 className="h3">经历</h3>
          <ul className="mt-8">
            {visibleExperiences.map((experience, index) => <li key={index}>{experience}</li>)}
          </ul>
        </div>
      )}
      {!summary.trim() && visibleSkills.length === 0 && visibleExperiences.length === 0 && (
        <p className="small mt-8">画像已确认，暂无摘要、技能或经历可展示。</p>
      )}
    </>
  );
}

export default function PersonalSpace({ go, onProjectInterview }: {
  go: (route: Route) => void;
  onProjectInterview: (runId: string) => void;
}) {
  const { user, profile, patch, setAvatar } = useProfile();
  const avatarInput = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");

  async function uploadAvatar(file?: File) {
    if (!file) return;
    setAvatarError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setAvatarError("请选择 5 MB 以内的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setAvatarBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 192;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        const side = Math.min(bitmap.width, bitmap.height);
        context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
        setAvatar(canvas.toDataURL("image/png"));
      } finally {
        bitmap.close();
      }
    } catch {
      setAvatarError("头像保存失败，请换一张图片或检查浏览器存储设置。");
    } finally {
      setAvatarBusy(false);
    }
  }
  const main = useRef<HTMLElement>(null);
  const { target } = profile;

  useEffect(() => {
    main.current?.focus();
  }, []);

  function jump(id: string) {
    document.getElementById(id)?.focus({ preventScroll: true });
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }

  return (
    <div className="shell">
      <Top onHome={() => go("home")} back={{ label: "返回主页", onClick: () => go("home") }} />
      <main id="main" className="page personal-space" ref={main} tabIndex={-1}>
        <h1 className="h2">个人空间</h1>
        {user ? (
          <div key={profile.backendUserId}>
            <div className="row wrap mt-16" style={{ gap: 12 }}>
              <Avatar user={user} large />
              <p className="small">{user.name}{user.account && ` · ${user.account}`}</p>
              <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  void uploadAvatar(file);
                }} />
              <button className="pill sm" type="button" disabled={avatarBusy}
                onClick={() => avatarInput.current?.click()}>
                {avatarBusy ? "处理中…" : user.avatar ? "更换头像" : "上传头像"}
              </button>
              {user.avatar && <button className="linkish" type="button" disabled={avatarBusy} onClick={() => {
                setAvatarError("");
                try {
                  setAvatar();
                } catch {
                  setAvatarError("恢复默认头像失败，请检查浏览器存储设置。");
                }
              }}>恢复默认头像</button>}
            </div>
            {avatarError && <p className="small warn mt-8" role="alert">{avatarError}</p>}
            <nav className="row wrap mt-24 space-nav" aria-label="个人空间区块">
              {SECTIONS.map(([id, label]) => (
                <button key={id} className="pill sm" type="button" onClick={() => jump(id)}>{label}</button>
              ))}
            </nav>
            <section id="portrait" tabIndex={-1} aria-labelledby="portrait-heading">
              <h2 id="portrait-heading" className="h2">求职画像</h2>
              <ConfirmedPortrait key={profile.backendProfileId} onSetup={() => jump("materials")} />
            </section>
            <section id="materials" tabIndex={-1} aria-labelledby="materials-heading">
              <h2 id="materials-heading" className="h2">简历、项目与经历</h2>
              <Upload embedded go={go} />
            </section>
            <section id="preferences" tabIndex={-1} aria-labelledby="preferences-heading">
              <h2 id="preferences-heading" className="h2">求职目标</h2>
              <div className="space-preferences">
                <label className="field">
                  <span>岗位方向</span>
                  <input value={target.role ?? ""} onChange={(e) => patch({ target: { ...target, role: e.target.value } })}
                    onBlur={(e) => patch({ target: { ...target, role: e.target.value.trim() || undefined } })} />
                </label>
                <label className="field">
                  <span>目标城市</span>
                  <input value={target.city ?? ""} onChange={(e) => patch({ target: { ...target, city: e.target.value } })}
                    onBlur={(e) => patch({ target: { ...target, city: e.target.value.trim() || undefined } })} />
                </label>
                <label className="field">
                  <span>期望类型</span>
                  <select value={target.employment ?? ""} onChange={(e) => patch({
                    target: { ...target, employment: (e.target.value || undefined) as Employment | undefined },
                  })}>
                    <option value="">不限</option>
                    {(["实习", "兼职", "全职", "合同"] as const).map((type) => <option key={type}>{type}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>月薪下限（元）</span>
                  <input type="number" min="0" step="1" value={target.salaryMin ?? ""} onChange={(event) => {
                    const input = event.currentTarget;
                    if (input.validity.valid) {
                      patch({ target: { ...target, salaryMin: input.value === "" ? undefined : input.valueAsNumber } });
                    }
                  }} />
                </label>
              </div>
              <JobScreenshot onProjectInterview={onProjectInterview} onSwitch={() => go("jobs")} />
            </section>
            <section id="review" tabIndex={-1} aria-labelledby="review-heading">
              <h2 id="review-heading" className="h2">面试报告</h2>
              <Report embedded go={go} />
            </section>
          </div>
        ) : <p className="small mt-16">登录后查看个人空间。</p>}
      </main>
    </div>
  );
}
