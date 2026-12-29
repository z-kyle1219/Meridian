import { useState, type FormEvent } from "react";
import type { Spot } from "../../types/persona";
import type { JD, ResumeVersion } from "../../types/resume";
import type { useInterview } from "./useInterview";

type InterviewController = ReturnType<typeof useInterview>;

export function MockInterviewPage({
  interview,
  version,
  jds,
  spots,
  onOpenReview,
  onGoToResume,
}: {
  interview: InterviewController;
  version?: ResumeVersion;
  jds: JD[];
  spots: Spot[];
  onOpenReview: () => void;
  onGoToResume: () => void;
}) {
  const [selectedJd, setSelectedJd] = useState("");
  const [answer, setAnswer] = useState("");

  const session = interview.session;
  const currentTurn = session && session.turns.length ? session.turns[session.turns.length - 1] : undefined;

  async function handleSubmitAnswer(e: FormEvent) {
    e.preventDefault();
    if (!currentTurn) return;
    const ok = await interview.submitAnswer(currentTurn.turn_index, answer);
    if (ok) setAnswer("");
  }

  return (
    <div className="bento-grid is-interview">
      {/* 主区：沉浸式面试间 */}
      <section className="bento-card">
        <div className="card-head">
          <div>
            <h2>沉浸式模拟面试</h2>
            <p style={{ fontSize: 12.5, marginTop: 2 }}>
              基于你的真实项目经历与代码实证逐层深挖（实现细节 → 压力故障 → 架构权衡）
            </p>
          </div>
          {interview.id && !session?.ended_at && (
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={interview.busy}
                onClick={() => void interview.reconnect()}
              >
                重新连接
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={interview.busy}
                onClick={() => void interview.end()}
              >
                结束面试
              </button>
            </div>
          )}
        </div>

        {interview.error && (
          <div className="banner-error" role="alert">
            <span>{interview.error}</span>
          </div>
        )}

        {!interview.id && (
          <div className="form-stack">
            {!version ? (
              <div className="empty-box">
                开场前需要先有一份母版简历。
                <div style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-mint btn-sm" onClick={onGoToResume}>
                    去「简历与岗位」生成母版简历
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="actions-row">
                  <div className="mode-tabs" role="tablist" aria-label="面试模式">
                    <button
                      type="button"
                      className={`mode-tab ${selectedJd === "" ? "is-active" : ""}`}
                      onClick={() => setSelectedJd("")}
                    >
                      无 JD 摸底面
                    </button>
                    <button
                      type="button"
                      className={`mode-tab ${selectedJd !== "" ? "is-active" : ""}`}
                      disabled={jds.length === 0}
                      onClick={() => {
                        if (jds[0]) setSelectedJd(jds[0].id);
                      }}
                    >
                      目标岗位面
                    </button>
                  </div>

                  {selectedJd !== "" && (
                    <select
                      className="compact-select"
                      aria-label="选择目标岗位"
                      value={selectedJd}
                      onChange={e => setSelectedJd(e.target.value)}
                    >
                      {jds.map(job => (
                        <option key={job.id} value={job.id}>
                          {job.company_name ? `${job.company_name} · ` : ""}
                          {job.job_title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn-mint"
                    disabled={interview.busy}
                    onClick={() => void interview.start(version.id, selectedJd)}
                  >
                    {interview.busy ? "考官正在出题…" : "使用当前简历开场"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {currentTurn && !session?.ended_at && (
          <div className="depth-meter">
            <span className="pill is-forest mono">第 {currentTurn.turn_index} 题</span>
            <strong>考点：{currentTurn.skill_topic}</strong>
            <span className="mono" style={{ marginLeft: "auto", fontSize: 12 }}>
              深度 {currentTurn.probe_depth}/3
            </span>
            <span className="depth-bars" aria-hidden="true">
              {[1, 2, 3].map(level => (
                <span
                  key={level}
                  className={`depth-bar ${level <= currentTurn.probe_depth ? "is-lit" : ""}`}
                />
              ))}
            </span>
          </div>
        )}

        {session && session.turns.length > 0 && (
          <div className="interview-thread">
            {session.turns.map(row => (
              <div className="turn-block" key={row.turn_index}>
                <div className="bubble-interviewer">
                  <div className="card-head">
                    <span className="pill is-mint mono">
                      Q{row.turn_index} · {row.skill_topic}
                    </span>
                    <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                      深度 {row.probe_depth}/3
                    </span>
                  </div>
                  <div style={{ color: "var(--text-ink)", fontWeight: 500 }}>
                    {row.interviewer_question}
                  </div>
                </div>

                {row.user_answer && <div className="bubble-candidate">{row.user_answer}</div>}

                {row.critic_verdict && (
                  <div className="verdict-card">
                    <div className="card-head">
                      <strong style={{ color: "var(--color-mint)", fontSize: 13 }}>
                        影子考官反馈 ·{" "}
                        {row.critic_verdict.result === "PASS"
                          ? "通过"
                          : row.critic_verdict.result === "SKIP"
                            ? "已跳过"
                            : "需要追问"}
                      </strong>
                      {row.critic_verdict.score !== null && (
                        <span className="pill is-forest mono">{row.critic_verdict.score} 分</span>
                      )}
                    </div>
                    <p>{row.critic_verdict.diagnosis}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {session && !session.ended_at && currentTurn && (
          currentTurn.user_answer ? (
            currentTurn.eval_error && (currentTurn.eval_attempts ?? 0) >= 3 ? (
              <div className="banner-error" role="alert">
                <span>评估失败：{currentTurn.eval_error}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={interview.busy}
                  onClick={() => void interview.retryEvaluation()}
                >
                  重试评估
                </button>
              </div>
            ) : (
              <div className="banner-notice" role="status">
                <span>影子考官正在评估你的回答并准备追问…</span>
              </div>
            )
          ) : (
            <form className="form-stack" onSubmit={e => void handleSubmitAnswer(e)}>
              <label className="field">
                你的回答（如确实不了解可直接输入“不会”跳过本题）
                <textarea
                  rows={4}
                  maxLength={12000}
                  placeholder="尽量结合你的项目实现细节、关键参数和验证结果作答…"
                  value={answer}
                  onChange={e => setAnswer(e.target.value)}
                />
              </label>
              <div className="actions-row">
                <button className="btn" disabled={interview.busy || !answer.trim()}>
                  {interview.busy ? "提交中…" : "提交答案"}
                </button>
              </div>
            </form>
          )
        )}

        {session?.ended_at && (
          <div className="banner-notice" role="status">
            <div>
              <strong>面试已结束</strong> · {session.summary}
              {session.overall_score !== null && (
                <span className="mono"> · 综合得分 {session.overall_score}</span>
              )}
              <div style={{ fontSize: 12.5, marginTop: 4 }}>
                {session.extraction_status === "DONE"
                  ? "复盘已完成。如有新提取的知识盲区，可点击右上角「待核对」抽屉确认入库。"
                  : "正在后台异步复盘提取知识盲区…"}
              </div>
            </div>
            <div className="actions-row">
              {session.extraction_status === "DONE" && (
                <button type="button" className="btn btn-mint btn-sm" onClick={onOpenReview}>
                  打开待核对抽屉
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setAnswer("");
                  interview.reset();
                }}
              >
                开始新面试
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 侧栏：已确认知识盲区 */}
      <aside className="bento-card">
        <div className="card-head">
          <h2>已确认知识盲区</h2>
          <span className="pill is-amber mono">{spots.length}</span>
        </div>
        {spots.length === 0 ? (
          <div className="empty-box">
            暂无已确认盲区。完成模拟面试并在右上角「待核对」抽屉确认复盘盲区后，这里会归档并在下场面试中优先考察。
          </div>
        ) : (
          <div className="form-stack">
            {spots.map(spot => (
              <article className="spot-tile" key={spot.id}>
                <div className="card-head">
                  <strong>{spot.skill_tag}</strong>
                  <span className="pill is-amber mono">
                    严重度 {spot.severity}/5 · {spot.status}
                  </span>
                </div>
                <p>预期标准：{spot.expected_standard}</p>
                <p>改进动作：{spot.action_item}</p>
              </article>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
