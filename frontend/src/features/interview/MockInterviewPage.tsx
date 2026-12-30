import { useState, type FormEvent } from "react";
import { IconRefresh, IconSend, IconStop } from "../../components/ui/Icons";
import type { InterviewSummary } from "../../types/interview";
import type { Spot } from "../../types/persona";
import type { JD, ResumeVersion } from "../../types/resume";
import type { useInterview } from "./useInterview";

type InterviewController = ReturnType<typeof useInterview>;

export function MockInterviewPage({
  interview,
  history = [],
  version,
  jds,
  spots,
  busyVerify,
  onVerifySpot,
  onOpenReview,
  onGoToResume,
}: {
  interview: InterviewController;
  history?: InterviewSummary[];
  version?: ResumeVersion;
  jds: JD[];
  spots: Spot[];
  busyVerify: boolean;
  onVerifySpot: (spotId: string) => void;
  onOpenReview: () => void;
  onGoToResume: () => void;
}) {
  const [mode, setMode] = useState<"BASELINE_AUDIT" | "JD_TARGETED" | "REGRESSION_DRILL">(
    "BASELINE_AUDIT"
  );
  const [selectedJd, setSelectedJd] = useState("");
  const [selectedSpotIds, setSelectedSpotIds] = useState<string[]>([]);
  const [answer, setAnswer] = useState("");

  const verifyingSpots = spots.filter(s => s.status === "VERIFYING");
  const activeSelectedSpotIds = selectedSpotIds.filter(id =>
    verifyingSpots.some(s => s.id === id)
  );
  const effectiveDrillSpotIds =
    activeSelectedSpotIds.length > 0
      ? activeSelectedSpotIds
      : verifyingSpots.slice(0, 2).map(s => s.id);

  function toggleSpotSelection(spotId: string) {
    setSelectedSpotIds(prev =>
      prev.includes(spotId) ? prev.filter(id => id !== spotId) : [...prev, spotId].slice(0, 4)
    );
  }

  const session = interview.session;
  const currentTurn =
    session && session.turns.length ? session.turns[session.turns.length - 1] : undefined;

  async function handleSubmitAnswer(e: FormEvent) {
    e.preventDefault();
    if (!currentTurn) return;
    const ok = await interview.submitAnswer(currentTurn.turn_index, answer);
    if (ok) setAnswer("");
  }

  return (
    <div className="bento-grid is-interview">
      {/* 主区（8/12）：悬浮控制栏 + 对话流 + 作答框 */}
      <div className="bento-col" style={{ gap: 16 }}>
        <div className="toolbar-card">
          <div className="actions-row">
            {!interview.id ? (
              <>
                <div className="mode-tabs" role="tablist" aria-label="面试模式">
                  <button
                    type="button"
                    className={`mode-tab ${mode === "BASELINE_AUDIT" ? "is-active" : ""}`}
                    onClick={() => {
                      setMode("BASELINE_AUDIT");
                      setSelectedJd("");
                    }}
                  >
                    摸底面
                  </button>
                  <button
                    type="button"
                    className={`mode-tab ${mode === "JD_TARGETED" ? "is-active" : ""}`}
                    disabled={jds.length === 0}
                    onClick={() => {
                      setMode("JD_TARGETED");
                      if (!selectedJd && jds[0]) setSelectedJd(jds[0].id);
                    }}
                  >
                    岗位面
                  </button>
                  <button
                    type="button"
                    className={`mode-tab ${mode === "REGRESSION_DRILL" ? "is-active" : ""}`}
                    disabled={verifyingSpots.length === 0}
                    onClick={() => {
                      setMode("REGRESSION_DRILL");
                      setSelectedJd("");
                    }}
                  >
                    盲区复测{verifyingSpots.length > 0 ? ` (${verifyingSpots.length})` : ""}
                  </button>
                </div>
                {mode === "JD_TARGETED" && (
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
              </>
            ) : (
              currentTurn && (
                <span className="pill is-mint mono">
                  {session?.session_mode === "REGRESSION_DRILL" ? "盲区复测 · " : ""}
                  考点：{currentTurn.skill_topic} · 深度 {currentTurn.probe_depth}/3
                </span>
              )
            )}
          </div>

          <div className="actions-row">
            {!interview.id ? (
              mode === "REGRESSION_DRILL" ? (
                <button
                  type="button"
                  className="btn btn-mint btn-sm"
                  disabled={interview.busy || effectiveDrillSpotIds.length === 0}
                  onClick={() =>
                    void interview.startRegressionDrill(
                      effectiveDrillSpotIds,
                      version?.id ?? null
                    )
                  }
                >
                  {interview.busy
                    ? "考官出题中…"
                    : `开启盲区复测（${effectiveDrillSpotIds.length} 项）`}
                </button>
              ) : version ? (
                <button
                  type="button"
                  className="btn btn-mint btn-sm"
                  disabled={interview.busy}
                  onClick={() =>
                    void interview.start(version.id, mode === "JD_TARGETED" ? selectedJd : "")
                  }
                >
                  {interview.busy ? "考官出题中…" : "使用当前简历开场"}
                </button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onGoToResume}>
                  先去生成母版简历
                </button>
              )
            ) : !session?.ended_at ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={interview.busy}
                  onClick={() => void interview.reconnect()}
                >
                  <IconRefresh size={13} />
                  <span>重连</span>
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={interview.busy}
                  onClick={() => void interview.end()}
                >
                  <IconStop size={14} />
                  <span>结束面试</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {interview.error && (
          <div className="banner-error" role="alert">
            <span>{interview.error}</span>
          </div>
        )}

        {!interview.id && (
          <section className="bento-card">
            <h2>沉浸式技术模拟面试</h2>
            <p style={{ fontSize: 13.5 }}>
              考官将只围绕你的<strong>真实项目经历、代码实证与已确认盲区</strong>逐层深挖（实现细节 → 压力与故障 → 架构权衡），不会询问学校、年级等无关问题。
            </p>
            {!version && (
              <div className="empty-box">
                尚未生成母版简历。请先前往「简历与岗位」生成母版简历后再开场。
              </div>
            )}
          </section>
        )}

        {!interview.id && history.length > 0 && (
          <section className="bg-surface border border-hairline rounded-2xl p-5 shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-ink">历史模拟面试回看</h3>
              <span className="font-mono text-xs text-subink">共 {history.length} 场</span>
            </div>
            <div className="flex flex-col gap-2">
              {history.slice(0, 6).map(item => (
                <div
                  key={item.id}
                  className="rounded-xl bg-mist border border-hairline px-3.5 py-2.5 flex items-start justify-between gap-3 flex-wrap"
                >
                  <div className="flex flex-col gap-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="pill is-mint">
                        {item.session_mode === "JD_TARGETED"
                          ? "岗位面"
                          : item.session_mode === "REGRESSION_DRILL"
                            ? "盲区复测"
                            : "摸底面"}
                      </span>
                      <span className="font-mono text-xs text-subink">
                        {new Date(item.started_at).toLocaleDateString()}
                      </span>
                      {item.overall_score !== null && (
                        <span className="font-mono text-xs font-bold text-ink">
                          {item.overall_score} 分
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-subink leading-relaxed">
                      {item.summary || "进行中或未生成总结"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {session && session.turns.length > 0 && (
          <div className="interview-thread">
            {session.turns.map(row => {
              const isLatestOpen = !session.ended_at && currentTurn?.turn_index === row.turn_index && !row.user_answer;
              return (
                <div className="turn-block" key={row.turn_index}>
                  <article className={`bubble-interviewer ${isLatestOpen ? "is-active" : ""}`}>
                    <div className="card-head">
                      <span className="pill is-mint mono">
                        AI 技术面试官 · 第 {row.turn_index} 问
                      </span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-subink)" }}>
                        {row.skill_topic} · 深度 {row.probe_depth}/3
                      </span>
                    </div>
                    <div style={{ color: "var(--text-ink)", fontWeight: 500, lineHeight: 1.65 }}>
                      {row.interviewer_question}
                    </div>
                  </article>

                  {row.user_answer && <div className="bubble-candidate">{row.user_answer}</div>}

                  {row.critic_verdict && (
                    <article className="verdict-card">
                      <div className="card-head">
                        <div className="actions-row">
                          <span
                            className={`pill mono ${row.critic_verdict.result === "PASS" ? "is-mint" : "is-amber"}`}
                          >
                            {row.critic_verdict.result}
                          </span>
                          <strong style={{ color: "var(--color-lime)", fontSize: 14 }}>
                            考官反馈 ·{" "}
                            {row.critic_verdict.result === "PASS"
                              ? "通过"
                              : row.critic_verdict.result === "SKIP"
                                ? "已跳过"
                                : "继续追问"}
                            {row.critic_verdict.score !== null ? ` · ${row.critic_verdict.score} 分` : ""}
                          </strong>
                        </div>
                      </div>
                      <p>{row.critic_verdict.diagnosis}</p>
                    </article>
                  )}
                </div>
              );
            })}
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
                <span>影子考官正在评估你的回答并准备下一问…</span>
              </div>
            )
          ) : (
            <section className="bento-card" style={{ padding: 16 }}>
              <form className="form-stack" onSubmit={e => void handleSubmitAnswer(e)}>
                <label className="field">
                  输入你的回答思路（确实不了解可直接输入“不会”跳过）
                  <textarea
                    rows={3}
                    maxLength={12000}
                    placeholder="尽量结合你的项目实现细节、关键参数和验证结果作答…"
                    value={answer}
                    onChange={e => setAnswer(e.target.value)}
                  />
                </label>
                <div className="actions-row" style={{ justifyContent: "flex-end" }}>
                  <button className="btn btn-sm" disabled={interview.busy || !answer.trim()}>
                    <span>{interview.busy ? "提交中…" : "提交回答"}</span>
                    <IconSend size={14} className="icon-lime" />
                  </button>
                </div>
              </form>
            </section>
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
                  ? "复盘已完成。如有新提取的知识盲区，可点击右上角「待核对」抽屉确认。"
                  : "正在后台异步复盘提取知识盲区…"}
              </div>
            </div>
            <div className="actions-row">
              {session.extraction_status === "DONE" && (
                <button type="button" className="btn btn-mint btn-sm" onClick={onOpenReview}>
                  查看待核对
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
      </div>

      {/* 右栏（4/12）：独立 Bento 卡片展示已确认知识盲区 */}
      <aside className="bento-col" style={{ gap: 14 }}>
        <div className="section-bar">
          <div className="actions-row">
            <h2 style={{ fontSize: 16 }}>已确认知识盲区</h2>
            <span className="pill is-amber mono">{spots.length}</span>
          </div>
          <span style={{ fontSize: 12, color: "var(--text-subink)" }}>按严重度排序</span>
        </div>

        {spots.length === 0 ? (
          <div className="empty-box">
            暂无已确认盲区。完成面试并在右上角「待核对」抽屉确认后，将在此归档并在下场面试中优先考察。
          </div>
        ) : (
          spots.map(spot => {
            const isVerifying = spot.status === "VERIFYING";
            const isMastered = spot.status === "MASTERED";
            const checked = effectiveDrillSpotIds.includes(spot.id);
            return (
              <article className="bento-card" style={{ padding: 16, gap: 8 }} key={spot.id}>
                <div className="card-head">
                  <div className="actions-row" style={{ gap: 6 }}>
                    {isVerifying && (
                      <input
                        type="checkbox"
                        aria-label={`选择复测盲区 ${spot.skill_tag}`}
                        checked={checked}
                        onChange={() => toggleSpotSelection(spot.id)}
                      />
                    )}
                    <span className="pill mono">{spot.skill_tag}</span>
                  </div>
                  <div className="actions-row" style={{ gap: 6 }}>
                    <span
                      className={`pill mono ${
                        isMastered ? "is-mint" : isVerifying ? "is-amber" : ""
                      }`}
                    >
                      {isMastered ? "已掌握" : isVerifying ? "复测中" : `严重度 ${spot.severity}/5`}
                    </span>
                  </div>
                </div>
                <p style={{ fontSize: 13, color: "var(--text-ink)" }}>{spot.expected_standard}</p>
                <p style={{ fontSize: 12.5 }}>改进动作：{spot.action_item}</p>
                {spot.status === "UNRESOLVED" && (
                  <div className="actions-row" style={{ justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busyVerify}
                      onClick={() => onVerifySpot(spot.id)}
                    >
                      申请复测
                    </button>
                  </div>
                )}
                {isMastered && spot.resolution_note && (
                  <p style={{ fontSize: 12, color: "var(--color-mint-ink)" }}>
                    已掌握依据：{spot.resolution_note}
                  </p>
                )}
              </article>
            );
          })
        )}
      </aside>
    </div>
  );
}
