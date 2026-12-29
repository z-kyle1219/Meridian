import { useCallback, useEffect, useState } from "react";
import * as personaApi from "../../api/persona";
import type { LogType, Memory, PrepLog } from "../../types/persona";

export function useGrowth(token: string, onExtracted?: () => void) {
  const [logs, setLogs] = useState<PrepLog[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const [logRows, memRows] = await Promise.all([
      personaApi.listPrepLogs(token),
      personaApi.listMemories(token),
    ]);
    setLogs(logRows);
    setMemories(memRows);
  }, [token]);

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
        if (!stillPending) {
          onExtracted?.();
        }
      } catch {
        // ignore transient polling errors
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [hasPendingLogs, token, onExtracted]);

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
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { logs, memories, busy, error, notice, refresh, addLog };
}
