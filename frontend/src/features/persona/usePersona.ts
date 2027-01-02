import { useCallback, useEffect, useState } from "react";
import * as personaApi from "../../api/persona";
import type {
  Candidate,
  CandidateDraft,
  ChatEntry,
  ProfileDraft,
  ProjectDraft,
  Queue,
  Spot,
  WorkspaceProfile,
} from "../../types/persona";
import {
  buildEditedPayload,
  candidateToDraft,
  chatPrompts,
  draftToProfileFields,
  draftToProjectFields,
  profileToDraft,
  projectToDraft,
} from "./draftUtils";

export function usePersona(token: string) {
  const [state, setState] = useState<{
    profile: WorkspaceProfile;
    queue: Queue;
    spots: Spot[];
  }>();
  const [candidateDrafts, setCandidateDrafts] = useState<Record<string, CandidateDraft>>({});
  const [chatTurn, setChatTurn] = useState(1);
  const [chatHistory, setChatHistory] = useState<ChatEntry[]>([]);
  const [resumePreview, setResumePreview] = useState<{
    text: string;
    usedOcr: boolean;
    filename: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const data = await personaApi.fetchWorkspaceState(token);
    setState(data);
    setCandidateDrafts(prev => {
      const next: Record<string, CandidateDraft> = {};
      for (const item of data.queue.candidates) {
        if (
          item.kind !== "REPO_SCAN" &&
          item.kind !== "MEMORY_CHANGE" &&
          item.kind !== "SPOT_UPDATE"
        ) {
          next[item.id] = prev[item.id] ?? candidateToDraft(item);
        }
      }
      return next;
    });
  }, [token]);

  useEffect(() => {
    refresh().catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [refresh]);

  const activeRepoIds =
    state?.profile.project_repos
      .filter(repo => repo.scan_status === "PENDING" || repo.scan_status === "PROCESSING")
      .map(repo => repo.repo_id) ?? [];
  const activeKey = activeRepoIds.join(",");

  useEffect(() => {
    if (!activeKey || busy) return;
    const ids = activeKey.split(",");
    const timer = window.setInterval(async () => {
      try {
        const statuses = await Promise.all(ids.map(id => personaApi.fetchRepoStatus(token, id)));
        if (statuses.some(s => s.scan_status === "DONE" || s.scan_status === "FAILED")) {
          await refresh();
        } else {
          setState(curr =>
            curr
              ? {
                  ...curr,
                  profile: {
                    ...curr.profile,
                    project_repos: curr.profile.project_repos.map(
                      old => statuses.find(s => s.repo_id === old.repo_id) ?? old
                    ),
                  },
                }
              : curr
          );
        }
      } catch {
        // ignore transient polling errors
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [activeKey, busy, token, refresh]);

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function submitChat(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 2) return false;
    const currentTurn = chatTurn <= 2 ? chatTurn : 2;
    let ok = false;
    await runAction(async () => {
      const result = await personaApi.submitChatIntake(token, currentTurn, trimmed);
      const note = result.note || "已提取候选，可在右上角「AI 整理箱」确认收纳入库。";
      setChatHistory(prev => [
        ...prev,
        { turn: currentTurn, prompt: chatPrompts[currentTurn - 1], userText: trimmed, systemNote: note },
      ]);
      setChatTurn(currentTurn === 1 ? 2 : 3);
      setMessage(note);
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function uploadResume(file?: File) {
    if (!file) return;
    await runAction(async () => {
      const result = await personaApi.uploadResumePdf(token, file);
      setResumePreview({
        text: result.extracted_text ?? "",
        usedOcr: Boolean(result.used_ocr),
        filename: file.name,
      });
      setMessage(
        result.note ||
          (result.used_ocr
            ? "已识别扫描版 PDF，可在右上角「AI 整理箱」确认收纳入库"
            : "已解析 PDF 简历，可在右上角「AI 整理箱」确认收纳入库")
      );
      await refresh();
    });
  }

  async function reExtractPreview() {
    if (!resumePreview || resumePreview.text.trim().length < 2) {
      setError("原文不能为空");
      return;
    }
    await runAction(async () => {
      const result = await personaApi.reExtractRawText(token, resumePreview.text.trim());
      setMessage(result.note || "已根据修正原文重新生成待核对候选。");
      await refresh();
    });
  }

  async function submitManualProfile(draft: ProfileDraft) {
    const fields = draftToProfileFields(draft);
    if (!Object.keys(fields).length) {
      setError("请填写至少一项基础资料");
      return false;
    }
    let ok = false;
    await runAction(async () => {
      await personaApi.submitProfileIntake(token, fields, true);
      setMessage("个人资料已直接保存生效。");
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function submitManualProject(draft: ProjectDraft, coverMediaId?: string | null) {
    const payload = draftToProjectFields(draft);
    if (!payload.name) {
      setError("请填写项目名称");
      return false;
    }
    let ok = false;
    await runAction(async () => {
      await personaApi.submitManualProject(
        token,
        {
          ...payload,
          ...(coverMediaId ? { cover_media_id: coverMediaId } : {}),
        },
        true
      );
      setMessage("项目作品已直接保存生效。");
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function updateProfileMedia(patch: {
    avatar_media_id?: string | null;
    cover_media_id?: string | null;
  }) {
    let ok = false;
    await runAction(async () => {
      await personaApi.submitProfileIntake(token, patch, true);
      setMessage("个人名片视觉已更新生效。");
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function updateCompanionName(name: string | null) {
    let ok = false;
    await runAction(async () => {
      await personaApi.submitProfileIntake(token, { companion_name: name }, true);
      setMessage(name ? `伴侣名称已更新为「${name}」。` : "已恢复默认名称「拾光」。");
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function updateProjectCover(projectId: string, coverMediaId: string | null) {
    let ok = false;
    await runAction(async () => {
      await personaApi.updateProject(token, projectId, { cover_media_id: coverMediaId });
      setMessage(coverMediaId ? "作品封面图已更新生效。" : "已移除作品封面图。");
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function bindRepo(projectId: string, githubUrl: string, file?: File) {
    const url = githubUrl.trim();
    const hasFile = Boolean(file && file.size > 0);
    if (!url && !hasFile) {
      setError("请粘贴 GitHub 仓库地址或选择本地 ZIP 压缩包");
      return false;
    }
    if (url && hasFile) {
      setError("每次绑定请只选择一种来源（GitHub 地址或 ZIP 二选一）");
      return false;
    }
    let ok = false;
    await runAction(async () => {
      await personaApi.bindProjectRepo(token, projectId, hasFile ? { file } : { githubUrl: url });
      setMessage("仓库已加入静态扫描队列，完成后将出现在右上角「AI 整理箱」。");
      await refresh();
      ok = true;
    });
    return ok;
  }

  async function decideSingle(item: Candidate, action: "CONFIRM" | "REJECT") {
    if (!state) return;
    await runAction(async () => {
      const decision: personaApi.DecisionInput =
        action === "REJECT"
          ? { id: item.id, kind: item.kind, action: "REJECT" }
          : {
              id: item.id,
              kind: item.kind,
              action: "CONFIRM",
              ...(item.kind !== "REPO_SCAN" &&
                item.kind !== "MEMORY_CHANGE" &&
                item.kind !== "SPOT_UPDATE" && {
                  edited_payload: buildEditedPayload(item, candidateDrafts),
                }),
            };
      await personaApi.submitDecisions(token, state.queue.revision, [decision]);
      setMessage(
        action === "REJECT"
          ? "已拒绝该条候选更新"
          : item.kind === "REPO_SCAN"
            ? "仓库代码实证已确认入库"
            : item.kind === "BLIND_SPOT"
              ? "知识盲区已确认入库，下场面试将优先考察"
              : item.kind === "MEMORY"
                ? "长期记忆已收进「我的空间」长期记忆库"
                : item.kind === "MEMORY_CHANGE"
                  ? "长期记忆变更已确认生效"
                  : item.kind === "SPOT_UPDATE"
                    ? "盲区复测状态已确认更新"
                    : item.kind === "PROJECT"
                    ? "项目卡片已确认写入正式档案"
                    : "基础档案已确认更新"
      );
      await refresh();
    });
  }

  async function confirmAllFresh() {
    if (!state) return;
    const fresh = state.queue.candidates.filter(
      c => c.kind === "SPOT_UPDATE" || c.base_revision === null || c.base_revision === state.queue.revision
    );
    if (!fresh.length) return;
    await runAction(async () => {
      const decisions: personaApi.DecisionInput[] = fresh.map(item => ({
        id: item.id,
        kind: item.kind,
        action: "CONFIRM",
        ...(item.kind !== "REPO_SCAN" &&
          item.kind !== "MEMORY_CHANGE" &&
          item.kind !== "SPOT_UPDATE" && {
            edited_payload: buildEditedPayload(item, candidateDrafts),
          }),
      }));
      await personaApi.submitDecisions(token, state.queue.revision, decisions);
      setMessage(`已一次性确认 ${decisions.length} 项更新并同步正式画像。`);
      await refresh();
    });
  }

  async function resubmitStaleCandidate(
    item: Exclude<
      Candidate,
      { kind: "REPO_SCAN" | "BLIND_SPOT" | "MEMORY" | "MEMORY_CHANGE" | "SPOT_UPDATE" }
    >
  ) {
    if (!state) return;
    await runAction(async () => {
      const edited = buildEditedPayload(item, candidateDrafts);
      await personaApi.submitDecisions(token, state.queue.revision, [
        { id: item.id, kind: item.kind, action: "REJECT" },
      ]);
      if (item.kind === "PROJECT") {
        await personaApi.submitManualProject(token, edited as ReturnType<typeof draftToProjectFields>);
      } else {
        await personaApi.submitProfileIntake(token, edited as ReturnType<typeof draftToProfileFields>);
      }
      setMessage("已替换为最新版本的待核对候选，请点击确认更新。");
      await refresh();
    });
  }

  async function requestSpotVerify(spotId: string, note?: string) {
    await runAction(async () => {
      await personaApi.proposeSpotVerify(token, spotId, note);
      setMessage("已提交盲区复测申请，请在右上角「待核对」抽屉确认进入复测。");
      await refresh();
    });
  }

  return {
    state,
    candidateDrafts,
    setCandidateDrafts,
    chatTurn,
    setChatTurn,
    chatHistory,
    setChatHistory,
    resumePreview,
    setResumePreview,
    busy,
    error,
    setError,
    message,
    setMessage,
    refresh,
    submitChat,
    uploadResume,
    reExtractPreview,
    submitManualProfile,
    submitManualProject,
    updateProfileMedia,
    updateCompanionName,
    updateProjectCover,
    bindRepo,
    requestSpotVerify,
    decideSingle,
    confirmAllFresh,
    resubmitStaleCandidate,
    getProfileDraft: () => profileToDraft(state?.profile),
    emptyProjectDraft: projectToDraft,
  };
}
