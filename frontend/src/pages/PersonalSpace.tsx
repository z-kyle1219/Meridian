import { useEffect, useRef, useState } from "react";
import type { Route } from "../App";
import { getProfile, type ApiProfile } from "../api";
import Top from "../components/Top";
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

function ConfirmedPortrait({ profileId, onSetup }: { profileId?: string; onSetup: () => void }) {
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

  if (!profileId) return (
    <div className="row wrap between mt-8" style={{ gap: 8 }}>
      <p className="small">暂无已确认的求职画像。</p>
      <button type="button" className="pill sm" onClick={onSetup}>完善求职画像</button>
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
  const { user, profile, patch } = useProfile();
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
            <p className="small mt-8">{user.name}{user.account && ` · ${user.account}`}</p>
            <nav className="row wrap mt-24 space-nav" aria-label="个人空间区块">
              {SECTIONS.map(([id, label]) => (
                <button key={id} className="pill sm" type="button" onClick={() => jump(id)}>{label}</button>
              ))}
            </nav>
            <section id="portrait" tabIndex={-1} aria-labelledby="portrait-heading">
              <h2 id="portrait-heading" className="h2">求职画像</h2>
              <ConfirmedPortrait key={profile.backendProfileId} profileId={profile.backendProfileId}
                onSetup={() => go("upload")} />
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
