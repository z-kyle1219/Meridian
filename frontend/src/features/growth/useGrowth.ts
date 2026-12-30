import { useCallback, useEffect, useState } from "react";
import * as personaApi from "../../api/persona";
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
  const [activity, setActivity] = useState<ActivitySummary>();
  const [portrait, setPortrait] = useState<GrowthPortrait>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(
    async (searchOverride?: string) => {
      const q = searchOverride !== undefined ? searchOverride : query;
      const tz = detectTimezone();
      const [logRows, memRows, actSummary, growthPortrait] = await Promise.all([
        personaApi.listPrepLogs(token),
        personaApi.listMemories(token, q),
        personaApi.fetchActivity(token, tz, 365),
        personaApi.fetchGrowthPortrait(token),
      ]);
      setLogs(logRows);
      setMemories(memRows);
      setActivity(actSummary);
      setPortrait(growthPortrait);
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
  }) {
    const content = input.rawContent.trim();
    if (content.length < 2) {
      setError("微日记至少输入 2 个字");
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
      });
      setLogs(prev => [created, ...prev]);
      setNotice("已记录微日记，AI 正在后台抽取长期记忆候选。");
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
      await personaApi.proposeMemoryChange(token, memoryId, { change_type: "RETRACT" });
      onQueueChanged?.();
      setNotice("已提交撤回申请，请在右上角「待核对」抽屉确认生效。");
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
      onQueueChanged?.();
      setNotice("已提交记忆更新申请，请在右上角「待核对」抽屉确认替代。");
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
    activity,
    portrait,
    query,
    busy,
    error,
    notice,
    refresh,
    addLog,
    searchMemories,
    requestRetract,
    requestSupersede,
  };
}
