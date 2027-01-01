import { useCallback, useEffect, useState } from "react";
import * as interviewApi from "../../api/interview";
import * as personaApi from "../../api/persona";
import type { InterviewSummary } from "../../types/interview";
import type {
  ActivitySummary,
  GrowthPortrait,
  LogType,
  Memory,
  MemoryType,
  PrepLog,
} from "../../types/persona";

function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function useGrowth(token: string, onQueueChanged?: () => void) {
  const [logs, setLogs] = useState<PrepLog[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [interviews, setInterviews] = useState<InterviewSummary[]>([]);
  const [activity, setActivity] = useState<ActivitySummary>();
  const [portrait, setPortrait] = useState<GrowthPortrait>();
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(
    async (searchOverride?: string) => {
      const q = searchOverride !== undefined ? searchOverride : query;
      const tz = detectTimezone();
      const [logRows, memRows, interviewRows, actSummary, growthPortrait] = await Promise.all([
        personaApi.listPrepLogs(token),
        personaApi.listMemories(token, q),
        interviewApi.listInterviews(token).catch(() => [] as InterviewSummary[]),
        personaApi.fetchActivity(token, tz, 365),
        personaApi.fetchGrowthPortrait(token),
      ]);
      setLogs(logRows);
      setMemories(memRows);
      setInterviews(interviewRows);
      setActivity(actSummary);
      setPortrait(growthPortrait);
      setLoaded(true);
    },
    [token, query]
  );

  useEffect(() => {
    refresh().catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [refresh]);

  const hasPendingLogs = logs.some(
    l => l.extraction_status === "PENDING" || l.extraction_status === "PROCESSING"
  );

  useEffect(() => {
    if (!hasPendingLogs) return;
    const timer = window.setInterval(async () => {
      try {
        const nextLogs = await personaApi.listPrepLogs(token);
        setLogs(nextLogs);
        const stillPending = nextLogs.some(
          l => l.extraction_status === "PENDING" || l.extraction_status === "PROCESSING"
        );
        if (!stillPending) onQueueChanged?.();
      } catch {
        // ignore transient polling errors
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [hasPendingLogs, token, onQueueChanged]);

  async function addLog(input: {
    rawContent: string;
    logType: LogType | "";
    moodTag: string;
    relatedJdId: string;
    happenedAt: string;
    isPinned?: boolean;
    imageMediaIds?: string[];
  }) {
    const content = input.rawContent.trim();
    if (content.length < 2) {
      setError("成长记录至少输入 2 个字");
      return false;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const isoDate = input.happenedAt ? new Date(input.happenedAt).toISOString() : null;
      const created = await personaApi.createPrepLog(token, {
        raw_content: content,
        log_type: input.logType || null,
        mood_tag: input.moodTag.trim() || null,
        related_jd_id: input.relatedJdId || null,
        happened_at: isoDate,
        is_pinned: input.isPinned,
        image_media_ids: input.imageMediaIds,
      });
      setLogs(prev => [created, ...prev]);
      setNotice("已记录到成长时间轴，AI 正在后台悄悄提炼长期记忆。");
      void refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function editLog(
    logId: string,
    patch: {
      rawContent?: string;
      logType?: LogType | null;
      moodTag?: string | null;
      happenedAt?: string;
      isPinned?: boolean;
      imageMediaIds?: string[];
    }
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload: Parameters<typeof personaApi.updatePrepLog>[2] = {};
      if (patch.rawContent !== undefined) {
        const trimmed = patch.rawContent.trim();
        if (trimmed.length < 2) {
          setError("成长记录至少输入 2 个字");
          return false;
        }
        payload.raw_content = trimmed;
      }
      if (patch.logType !== undefined) payload.log_type = patch.logType;
      if (patch.moodTag !== undefined) payload.mood_tag = patch.moodTag;
      if (patch.happenedAt !== undefined && patch.happenedAt) {
        payload.happened_at = new Date(patch.happenedAt).toISOString();
      }
      if (patch.isPinned !== undefined) payload.is_pinned = patch.isPinned;
      if (patch.imageMediaIds !== undefined) payload.image_media_ids = patch.imageMediaIds;

      const updated = await personaApi.updatePrepLog(token, logId, payload);
      setLogs(prev => prev.map(row => (row.id === logId ? updated : row)));
      void refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removeLog(logId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await personaApi.deletePrepLog(token, logId);
      setLogs(prev => prev.filter(row => row.id !== logId));
      onQueueChanged?.();
      void refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function searchMemories(nextQuery: string) {
    setQuery(nextQuery);
    setError("");
    try {
      const rows = await personaApi.listMemories(token, nextQuery);
      setMemories(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function requestRetract(memoryId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await personaApi.proposeMemoryChange(token, memoryId, {
        change_type: "RETRACT",
        auto_confirm: true,
      });
      await refresh();
      onQueueChanged?.();
      setNotice("已撤回该条长期记忆。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function requestSupersede(
    memoryId: string,
    input: { memoryType: MemoryType; content: string; skillTags: string; reason?: string }
  ) {
    const content = input.content.trim();
    if (!content) {
      setError("新记忆内容不能为空");
      return false;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await personaApi.proposeMemoryChange(token, memoryId, {
        change_type: "SUPERSEDE",
        reason: input.reason,
        auto_confirm: true,
        replacement: {
          memory_type: input.memoryType,
          content,
          skill_tags: input.skillTags
            .split(/[,，、\n]/)
            .map(v => v.trim())
            .filter(Boolean)
            .slice(0, 10),
        },
      });
      await refresh();
      onQueueChanged?.();
      setNotice("长期记忆已更新生效。");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    logs,
    memories,
    interviews,
    activity,
    portrait,
    loaded,
    query,
    busy,
    error,
    notice,
    setNotice,
    setError,
    refresh,
    addLog,
    editLog,
    removeLog,
    searchMemories,
    requestRetract,
    requestSupersede,
  };
}
