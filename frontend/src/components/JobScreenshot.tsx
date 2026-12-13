import { useState } from "react";
import { extractJobScreenshot, getToken, scoreJobWorkflow, startJobWorkflow, type JobWorkflow, type ScreenshotJD } from "../api";
import { useProfile } from "../store";
import LoginModal from "./LoginModal";
import JobPolish from "./JobPolish";

const FIELDS = {
  title: "岗位名称",
  company: "公司",
  location: "地点",
  description: "岗位职责",
  requirements: "任职要求",
} satisfies Record<keyof ScreenshotJD, string>;

export default function JobScreenshot({ onProjectInterview, onSwitch }: {
  onProjectInterview: (runId: string) => void;
  onSwitch?: () => void;
}) {
  const { profile } = useProfile();
  const [run, setRun] = useState<JobWorkflow | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<ScreenshotJD | null>(null);
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function extract() {
    if (!file) return;
    if (!getToken()) {
      setLogin(true);
      return;
    }
    setBusy(true);
    setError("");
    setDraft(null);
    setRun(null);
    setCopied(false);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("截图不能超过 5 MB");
      setDraft(await extractJobScreenshot(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "识别失败，请重新上传。");
    } finally {
      setBusy(false);
    }
  }

  async function saveOrScore() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      setRun(run ? await scoreJobWorkflow(run.id) : await startJobWorkflow({ screenshot: draft }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-16">
      <summary>上传 JD 截图</summary>
      <label className="field">
        <span>岗位截图（PNG、JPEG 或 WebP，最多 5 MB）</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setDraft(null);
            setRun(null);
            setError("");
            setCopied(false);
          }} />
      </label>
      <button className="pill solid mt-8" type="button" disabled={!file || busy} onClick={() => void extract()}>
        {busy ? "识别中…" : "提取 JD"}
      </button>
      {draft && (
        <section className="mt-16">
          <h2 className="h3">核对提取结果</h2>
          {(Object.keys(FIELDS) as (keyof ScreenshotJD)[]).map((field) => {
            const props = {
              value: draft[field],
              disabled: busy,
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                setDraft({ ...draft, [field]: event.target.value });
                setRun(null);
                setCopied(false);
              },
            };
            return (
              <label className="field" key={field}>
                <span>{FIELDS[field]}</span>
                {field === "description" || field === "requirements" ? <textarea rows={5} {...props} /> : <input {...props} />}
              </label>
            );
          })}
          <button className="pill solid mt-8" type="button"
            disabled={busy || !!run?.baseline || (!!run && !profile.backendProfileId)}
            onClick={() => void saveOrScore()}>
            {run?.baseline ? "已完成首次匹配" : run ? "测试匹配度" : "确认并保存个人 JD"}
          </button>
          {run && <p className="small mt-8">{profile.backendProfileId ? "个人 JD 已保存" : "个人 JD 已保存，确认求职画像后可测试匹配度。"}</p>}
          {run?.baseline && (
            <div className="mt-8">
              <p>匹配度 {Math.round(run.baseline.result.score * 100)}%</p>
              <ul>{run.baseline.result.gaps.map((gap, index) => <li key={index}>{gap}</li>)}</ul>
              <JobPolish key={run.id} runId={run.id} onInterview={() => onProjectInterview(run.id)} onSwitch={() => {
                setRun(null);
                setDraft(null);
                setFile(null);
                if (onSwitch) onSwitch();
                else document.getElementById("job-search-modes")?.focus();
              }} />
            </div>
          )}
          <button className="pill mt-8" type="button" onClick={async () => {
            try {
              const text = (Object.keys(FIELDS) as (keyof ScreenshotJD)[])
                .filter((field) => draft[field].trim())
                .map((field) => [FIELDS[field], draft[field]].join("\n"))
                .join("\n\n");
              await navigator.clipboard.writeText(text);
              setError("");
              setCopied(true);
            } catch {
              setError("复制失败，请手动选择文本。");
            }
          }}>
            {copied ? "已复制" : "复制 JD"}
          </button>
        </section>
      )}
      {error && <p className="small warn mt-8" role="alert">{error}</p>}
      <LoginModal open={login} onClose={() => setLogin(false)} onNext={() => setLogin(false)} />
    </details>
  );
}
