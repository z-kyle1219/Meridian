import { useEffect, useState } from "react";
import { ProfileProvider } from "./store";
import AccountDock from "./components/AccountDock";
import Intro from "./pages/Intro";
import Home from "./pages/Home";
import Upload from "./pages/Upload";
import Resume from "./pages/Resume";
import Jobs from "./pages/Jobs";
import JobDetail from "./pages/JobDetail";
import Archive from "./pages/Archive";
import Interview from "./pages/Interview";
import Report from "./pages/Report";
import Compare from "./pages/Compare";
import ResumeDraft from "./pages/ResumeDraft";
import NewResume from "./pages/NewResume";
import Purchase from "./pages/Purchase";
import PersonalInfo from "./pages/PersonalInfo";
import PersonalSpace from "./pages/PersonalSpace";
import Placeholder from "./pages/Placeholder";

/** 页面路由；profile-info 是后端「还缺什么」清单的入口 */
export type Route =
  | "intro"
  | "home"
  | "upload"
  | "resume"
  | "resume-draft"
  | "resume-new"
  | "resume-update"
  | "profile-info"
  | "personal-space"
  | "jobs"
  | "job"
  | "interview"
  | "report"
  | "purchase"
  | "compare"
  | "archive";

const TITLES: Record<Route, string> = {
  intro: "开场",
  home: "主页",
  upload: "上传 · 建立求职档案",
  resume: "简历 · 选择方式",
  "resume-draft": "简历 · 草稿",
  "resume-new": "生成新简历",
  "resume-update": "更新已有简历",
  "profile-info": "个人信息 · 补全清单",
  "personal-space": "个人空间",
  jobs: "岗位 · 搜索结果",
  job: "岗位 · 匹配详情",
  interview: "面试 · 进行中",
  report: "面试 · 报告",
  purchase: "购买 · 完整报告",
  compare: "岗位 · 对比",
  archive: "匹配档案",
};

function readRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "");
  return (raw || "intro") as Route;
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  // 还没选岗位时保持空值，而不是默认一个假 id
  const [jobId, setJobId] = useState<string | null>(null);
  const [projectRunId, setProjectRunId] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (next: Route) => {
    setProjectRunId(null);
    window.location.hash = "/" + next;
    setRoute(next);
  };

  const openProjectInterview = (runId: string) => {
    go("interview");
    setProjectRunId(runId);
  };

  return (
    <ProfileProvider>
      {route === "intro" ? (
        <Intro onEnter={() => go("home")} go={go} />
      ) : route === "home" ? (
        <Home go={go} />
      ) : route === "upload" ? (
        <Upload go={go} />
      ) : route === "resume" ? (
        <Resume go={go} />
      ) : route === "resume-draft" ? (
        <ResumeDraft go={go} />
      ) : route === "resume-new" || route === "resume-update" ? (
        <NewResume key={route} go={go} updating={route === "resume-update"} />
      ) : route === "profile-info" ? (
        <PersonalInfo go={go} />
      ) : route === "personal-space" ? (
        <PersonalSpace go={go} onProjectInterview={openProjectInterview} />
      ) : route === "jobs" ? (
        <Jobs
          go={go}
          onProjectInterview={openProjectInterview}
          onPick={(id) => {
            setJobId(id);
            go("job");
          }}
        />
      ) : route === "job" ? (
        <JobDetail key={jobId} go={go} jobId={jobId ?? ""} onProjectInterview={openProjectInterview} />
      ) : route === "archive" ? (
        <Archive go={go} />
      ) : route === "interview" ? (
        <Interview key={projectRunId ?? jobId} go={go} jobId={jobId ?? ""} projectRunId={projectRunId} />
      ) : route === "report" ? (
        <Report go={go} />
      ) : route === "purchase" ? (
        <Purchase go={go} />
      ) : route === "compare" ? (
        <Compare go={go} />
      ) : (
        <Placeholder title={TITLES[route] ?? "页面"} onBack={() => go("home")} go={go} />
      )}

      {/* 账户入口挂在路由之外：哪一屏都有，随时能回个人空间 */}
      <AccountDock go={go} />
    </ProfileProvider>
  );
}
