import { useState } from "react";
import { polishJobWorkflow, previewPolishMaterials } from "../api";
import { useProfile } from "../store";

type Props = { runId: string; onInterview?: () => void; onSwitch: () => void };

export default function JobPolish({ runId, onInterview, onSwitch }: Props) {
  const { profile } = useProfile();
  const [repository, setRepository] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [materials, setMaterials] = useState<Awaited<ReturnType<typeof previewPolishMaterials>>>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [state, setState] = useState<Awaited<ReturnType<typeof polishJobWorkflow>>>();
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showLearning, setShowLearning] = useState(false);

  async function importMaterials() {
    setBusy(true);
    setError("");
    setMaterials([]);
    setSelected([]);
    try {
      if (files.length > 8 || files.some((file) => file.size > 64000)) {
        throw new Error("最多选择 8 份文件，每份最多 64 KB。");
      }
      const result = await previewPolishMaterials(runId, {
        github_url: repository.trim(),
        files: await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))),
      });
      if (!result.length) throw new Error("没有可读取的项目材料。");
      setMaterials(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "项目材料读取失败");
    } finally {
      setBusy(false);
    }
  }

  async function advance(action: Parameters<typeof polishJobWorkflow>[1] = {}) {
    setBusy(true);
    setError("");
    try {
      setState(await polishJobWorkflow(runId, action));
    } catch (err) {
      setError(err instanceof Error ? err.message : "打磨失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-16">
      {!state && <button className="pill solid" disabled={busy} onClick={() => void advance()}>按 JD 打磨</button>}
      {state?.stage === "evidence" && (
        <fieldset disabled={busy}>
          <legend>规划 · 待补证的岗位要求</legend>
          <ul>{state.plan.map((gap, index) => <li key={index}>{gap}</li>)}</ul>
          <label className="field">
            <span>选择档案中的 GitHub 项目</span>
            <select value="" onChange={(event) => setRepository(event.target.value)}>
              <option value="">选择项目</option>
              {profile.projects.filter((project) => project.source === "github").map((project) => (
                <option key={project.id} value={`https://github.com/${project.name}`}>{project.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>GitHub 公开仓库链接</span>
            <input type="url" value={repository} onChange={(event) => setRepository(event.target.value)} />
          </label>
          <label className="field">
            <span>上传项目材料（.md、.txt）</span>
            <input type="file" multiple accept=".md,.txt" onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
          </label>
          <button type="button" className="pill" disabled={!repository.trim() && !files.length} onClick={() => void importMaterials()}>
            读取项目材料
          </button>
          {materials.length > 0 && (
            <details open>
              <summary>核对项目材料</summary>
              {materials.map((material, index) => (
                <section key={index}>
                  <label>
                    <input type="checkbox" checked={selected.includes(index)}
                      disabled={selected.length >= 4 && !selected.includes(index)}
                      onChange={(event) => {
                        setSelected(event.target.checked ? [...selected, index] : selected.filter((item) => item !== index));
                      }} />
                    {material.source}
                  </label>
                  <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{material.text}</pre>
                </section>
              ))}
            </details>
          )}
          <label className="field">
            <span>确认个人分工与成果</span>
            <textarea value={evidence} maxLength={4000} onChange={(event) => setEvidence(event.target.value)} />
          </label>
          <button className="pill solid" onClick={() => void advance({
            evidence: evidence.trim(),
            excerpts: selected.map((index) => materials[index]),
          })} disabled={!evidence.trim()}>确认补充</button>
          <button className="pill" onClick={() => void advance({ evidence: "" })}>跳过补充</button>
        </fieldset>
      )}
      {state?.draft && (
        <>
          <h3 className="h3">打磨稿与证据</h3>
          <p>{state.draft.content?.summary}</p>
          {state.draft.content?.experiences.map((item, index) => (
            <div key={index}>
              <h4>{item.heading}</h4>
              <ul>{item.bullets.map((bullet, i) => <li key={i}>{bullet.text} · {bullet.sources.join("、")}</li>)}</ul>
            </div>
          ))}
          <details><summary>查看引用原文</summary>{state.draft.sources.map((source) => <p key={source.id}>{source.id} · {source.text}</p>)}</details>
          {state.draft.notes.map((note, index) => <p key={index}>{note}</p>)}
        </>
      )}
      {state?.stage === "review" && (
        <>
          <button className="pill solid" disabled={busy} onClick={() => void advance({ accept: true })}>确认打磨稿</button>
          <button className="pill" disabled={busy} onClick={() => void advance({ accept: false })}>结束打磨</button>
        </>
      )}
      {state?.stage === "done" && <p>{state.resume_id ? `打磨稿已保存 · v${state.version}` : "打磨已结束"}</p>}
      {state?.comparison && (
        <section className="mt-16">
          <h3 className="h3">
            匹配度 {Math.round(state.comparison.before.score * 100)}% → {Math.round(state.comparison.after.score * 100)}%
          </h3>
          <ul>
            {state.comparison.before.breakdown.map((before) => {
              const after = state.comparison?.after.breakdown.find((item) => item.requirement_id === before.requirement_id);
              return after && (
                <li key={before.requirement_id}>
                  {before.text} · {Math.round(before.coverage * 100)}% → {Math.round(after.coverage * 100)}%
                </li>
              );
            })}
          </ul>
          {state.comparison.after.gaps.length > 0 && (
            <p>剩余缺口 · {state.comparison.after.gaps.join("、")}</p>
          )}
        </section>
      )}
      {state?.next_steps && (
        <section className="mt-16">
          <h3 className="h3">下一步建议</h3>
          <p className="small">80 分是建议参考线。</p>
          <div className="row wrap mt-8" style={{ gap: 8 }}>
            {state.next_steps.actions.filter((action) => action !== "interview" || onInterview).map((action, index) => (
              <button key={action} type="button" className={index === 0 ? "pill solid" : "pill"}
                aria-expanded={action === "learn" ? showLearning : undefined}
                onClick={action === "interview" ? onInterview : action === "switch" ? onSwitch : () => setShowLearning((shown) => !shown)}>
                {action === "interview" ? "开始模拟面试" : action === "switch" ? "换个岗位" : "查看学习建议"}
              </button>
            ))}
          </div>
          {showLearning && (state.next_steps.learning.length ? (
            <ul className="mt-8">{state.next_steps.learning.map((item) => (
              <li key={item.requirement_id}><strong>{item.text}</strong><p>{item.practice}</p></li>
            ))}</ul>
          ) : <p className="mt-8">当前评分没有待补的岗位要求。</p>)}
        </section>
      )}
      {busy && <p role="status">处理中…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
