import type { Dispatch, SetStateAction } from "react";
import {
  profileKeys,
  sourceLabels,
  type Candidate,
  type CandidateDraft,
  type Queue,
} from "../../types/persona";
import { candidateToDraft } from "./draftUtils";
import { ProfileInputs, ProjectInputs, RepoSummaryBody } from "./PersonaForms";

export function ReviewDrawer({
  open,
  onClose,
  queue,
  drafts,
  setDrafts,
  busy,
  onDecideSingle,
  onConfirmAllFresh,
  onResubmitStale,
}: {
  open: boolean;
  onClose: () => void;
  queue: Queue;
  drafts: Record<string, CandidateDraft>;
  setDrafts: Dispatch<SetStateAction<Record<string, CandidateDraft>>>;
  busy: boolean;
  onDecideSingle: (item: Candidate, action: "CONFIRM" | "REJECT") => void;
  onConfirmAllFresh: () => void;
  onResubmitStale: (item: Exclude<Candidate, { kind: "REPO_SCAN" | "BLIND_SPOT" }>) => void;
}) {
  if (!open) return null;

  const freshCount = queue.candidates.filter(
    c => c.base_revision === null || c.base_revision === queue.revision
  ).length;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="全局待核对抽屉"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="drawer-panel">
        <header className="drawer-head">
          <div>
            <h2>待核对更新 · {queue.candidates.length}</h2>
            <p style={{ fontSize: 12.5 }}>所有 AI 提取结果均需你确认后才写入正式画像</p>
          </div>
          <div className="actions-row">
            {freshCount > 1 && (
              <button
                type="button"
                className="btn btn-mint btn-sm"
                disabled={busy}
                onClick={onConfirmAllFresh}
              >
                全部确认（{freshCount}）
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              关闭
            </button>
          </div>
        </header>

        <div className="drawer-body">
          {queue.candidates.length === 0 ? (
            <div className="empty-box">
              当前没有待核对项。在「档案与项目」对话/上传 PDF、扫描代码仓库，或在「模拟面试」结束复盘后，新候选会立刻在这里亮起。
            </div>
          ) : (
            queue.candidates.map(item => {
              if (item.kind === "REPO_SCAN") {
                return (
                  <article className="candidate-tile" key={item.id}>
                    <div className="card-head">
                      <h3>{item.payload.project_name} · 仓库代码体检</h3>
                      <span className="pill is-mint">{sourceLabels.REPO_SCAN}</span>
                    </div>
                    <p style={{ fontSize: 12.5 }}>
                      来源：<code>{item.payload.repo_url}</code>
                    </p>
                    <RepoSummaryBody summary={item.payload.summary} skeleton={item.payload.ast_skeleton} />
                    <div className="actions-row">
                      <button
                        type="button"
                        className="btn btn-mint btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "CONFIRM")}
                      >
                        确认纳入代码实证
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                    </div>
                  </article>
                );
              }

              if (item.kind === "BLIND_SPOT") {
                const rawDraft = drafts[item.id] ?? candidateToDraft(item);
                const spot =
                  rawDraft.kind === "BLIND_SPOT"
                    ? rawDraft.spot
                    : {
                        skill_tag: item.payload.skill_tag,
                        category: item.payload.category,
                        severity: String(item.payload.severity),
                        expected_standard: item.payload.expected_standard,
                        action_item: item.payload.action_item,
                      };
                const updateSpot = (patch: Partial<typeof spot>) =>
                  setDrafts(prev => ({
                    ...prev,
                    [item.id]: { kind: "BLIND_SPOT", spot: { ...spot, ...patch } },
                  }));

                return (
                  <form
                    key={item.id}
                    className="candidate-tile"
                    onSubmit={e => {
                      e.preventDefault();
                      onDecideSingle(item, "CONFIRM");
                    }}
                  >
                    <div className="card-head">
                      <h3>知识盲区 · 严重度 {spot.severity}/5</h3>
                      <span className="pill is-amber">{sourceLabels.INTERVIEW_REVIEW}</span>
                    </div>
                    <p style={{ fontSize: 12.5 }}>原回答摘录：{item.payload.failure_quote}</p>
                    <div className="form-grid-2">
                      <label className="field">
                        盲区考点
                        <input
                          value={spot.skill_tag}
                          maxLength={120}
                          onChange={e => updateSpot({ skill_tag: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        严重度（1–5）
                        <select
                          value={spot.severity}
                          onChange={e => updateSpot({ severity: e.target.value })}
                        >
                          {["5", "4", "3", "2", "1"].map(lv => (
                            <option key={lv} value={lv}>
                              {lv}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="field">
                      预期标准
                      <textarea
                        rows={2}
                        value={spot.expected_standard}
                        maxLength={1000}
                        onChange={e => updateSpot({ expected_standard: e.target.value })}
                      />
                    </label>
                    <label className="field">
                      改进动作
                      <textarea
                        rows={2}
                        value={spot.action_item}
                        maxLength={1000}
                        onChange={e => updateSpot({ action_item: e.target.value })}
                      />
                    </label>
                    <div className="actions-row">
                      <button className="btn btn-mint btn-sm" disabled={busy}>
                        确认纳入盲区
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => onDecideSingle(item, "REJECT")}
                      >
                        拒绝
                      </button>
                    </div>
                  </form>
                );
              }

              const stale = item.base_revision !== queue.revision;
              const draft = drafts[item.id] ?? candidateToDraft(item);
              const sourceText = sourceLabels[item.evidence.source_type] ?? item.evidence.source_type;

              return (
                <form
                  key={item.id}
                  className="candidate-tile"
                  onSubmit={e => {
                    e.preventDefault();
                    if (stale) onResubmitStale(item);
                    else onDecideSingle(item, "CONFIRM");
                  }}
                >
                  <div className="card-head">
                    <h3>{item.kind === "PROJECT" ? "项目经历候选" : "基础档案候选"}</h3>
                    <span className="pill">{sourceText}</span>
                  </div>
                  {stale && (
                    <div className="stale-banner">
                      档案版本已更新（基于 v{item.base_revision}，当前 v{queue.revision}），请先重新提交同步。
                    </div>
                  )}
                  {draft.kind === "PROFILE" ? (
                    <>
                      <ProfileInputs
                        draft={draft.fields}
                        visibleKeys={
                          draft.expanded
                            ? profileKeys
                            : profileKeys.filter(
                                k => k in item.payload || Boolean(draft.fields[k]?.trim())
                              )
                        }
                        onChange={(key, value) =>
                          setDrafts(prev => ({
                            ...prev,
                            [item.id]: {
                              kind: "PROFILE",
                              expanded: draft.expanded,
                              fields: { ...draft.fields, [key]: value },
                            },
                          }))
                        }
                      />
                      {!draft.expanded &&
                        profileKeys.some(
                          k => !(k in item.payload) && !Boolean(draft.fields[k]?.trim())
                        ) && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              setDrafts(prev => ({
                                ...prev,
                                [item.id]: { ...draft, expanded: true },
                              }))
                            }
                          >
                            + 补填其他字段
                          </button>
                        )}
                    </>
                  ) : draft.kind === "PROJECT" ? (
                    <ProjectInputs
                      draft={draft.project}
                      onChange={(field, value) =>
                        setDrafts(prev => ({
                          ...prev,
                          [item.id]: {
                            kind: "PROJECT",
                            project: { ...draft.project, [field]: value },
                          },
                        }))
                      }
                    />
                  ) : null}
                  <div className="actions-row">
                    <button className="btn btn-mint btn-sm" disabled={busy}>
                      {stale ? "重新提交为最新候选" : "确认入库"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => onDecideSingle(item, "REJECT")}
                    >
                      拒绝
                    </button>
                  </div>
                </form>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
