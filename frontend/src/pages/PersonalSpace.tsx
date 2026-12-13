import { useEffect, useRef } from "react";
import type { Route } from "../App";
import Top from "../components/Top";
import JobScreenshot from "../components/JobScreenshot";
import { useProfile } from "../store";
import type { Employment } from "../types";
import PersonalInfo from "./PersonalInfo";
import Report from "./Report";
import Upload from "./Upload";

const SECTIONS = [
  ["materials", "简历与项目"],
  ["preferences", "求职偏好"],
  ["target-job", "目标岗位"],
  ["details", "个人资料"],
  ["review", "面试报告"],
] as const;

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
            <section id="materials" tabIndex={-1} aria-labelledby="materials-heading">
              <h2 id="materials-heading" className="h2">简历、项目与经历</h2>
              <Upload embedded go={go} />
            </section>
            <section id="preferences" tabIndex={-1} aria-labelledby="preferences-heading">
              <h2 id="preferences-heading" className="h2">求职偏好</h2>
              <div className="space-preferences">
                <label className="field">
                  <span>目标岗位</span>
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
            </section>
            <section id="target-job" tabIndex={-1} aria-labelledby="target-job-heading">
              <h2 id="target-job-heading" className="h2">目标岗位</h2>
              <JobScreenshot onProjectInterview={onProjectInterview} onSwitch={() => go("jobs")} />
            </section>
            <section id="details" tabIndex={-1} aria-labelledby="details-heading">
              <h2 id="details-heading" className="h2">个人资料与待补项</h2>
              <PersonalInfo embedded go={(route) => route === "upload" ? jump("materials") : go(route)} />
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
