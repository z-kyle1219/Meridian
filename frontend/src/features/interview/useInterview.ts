import { useEffect, useState } from "react";
import * as interviewApi from "../../api/interview";
import type { InterviewSession } from "../../types/interview";

const INTERVIEW_STORAGE_KEY = "meridian.interview";

export function useInterview(token: string, onReviewReady?: () => void) {
  const [id, setId] = useState(() => sessionStorage.getItem(INTERVIEW_STORAGE_KEY) ?? "");
  const [session, setSession] = useState<InterviewSession>();
  const [retryState, setRetryState] = useState<{ turn: number; answer: string; key: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const seen = new Set<string>();

    async function refreshSession(): Promise<InterviewSession | undefined> {
      const current = await interviewApi.getInterview(token, id);
      if (!active) return undefined;
      setSession(current);
      setError("");
      return current;
    }

    async function subscribe() {
      try {
        const current = await refreshSession();
        if (!active || !current || (current.ended_at && current.extraction_status === "DONE")) return;
        controller = new AbortController();
        const response = await interviewApi.openInterviewEventStream(token, id, controller.signal);
        if (!response.ok || !response.body) {
          throw new Error(`事件流连接失败（HTTP ${response.status}）`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let closed = false;
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          let shouldRefresh = false;
          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(":")) continue;
            let eventId = "";
            let eventType = "";
            for (const line of frame.split("\n")) {
              if (line.startsWith("id:")) eventId = line.slice(3).trim();
              if (line.startsWith("event:")) eventType = line.slice(6).trim();
            }
            if (eventType === "error") throw new Error("实时连接中断");
            if (eventId && seen.has(eventId)) continue;
            if (eventId) seen.add(eventId);
            if (
              eventType === "question" ||
              eventType === "answered" ||
              eventType === "eval_failed" ||
              eventType === "closed" ||
              eventType === "review_ready"
            ) {
              shouldRefresh = true;
              if (eventType === "review_ready") {
                closed = true;
                onReviewReady?.();
              }
            }
          }
          if (shouldRefresh) {
            const latest = await refreshSession();
            if (!active || !latest || (latest.ended_at && latest.extraction_status === "DONE") || closed) {
              return;
            }
          }
        }
        if (active) timer = window.setTimeout(() => void subscribe(), 1000);
      } catch (err) {
        if (!active || (err as Error).name === "AbortError") return;
        setError(`${(err as Error).message}。正在自动重连，也可点击重新连接。`);
        timer = window.setTimeout(() => void subscribe(), 2000);
      }
    }

    void subscribe();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [id, token]);

  async function run(op: () => Promise<InterviewSession>) {
    setError("");
    setBusy(true);
    try {
      const current = await op();
      setSession(current);
      setId(current.id);
      sessionStorage.setItem(INTERVIEW_STORAGE_KEY, current.id);
      return true;
    } catch (err) {
      setError(`${(err as Error).message}。可重试或重新连接。`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function start(resumeVersionId: string, jdId: string) {
    return run(() =>
      interviewApi.startInterview(token, {
        session_mode: jdId ? "JD_TARGETED" : "BASELINE_AUDIT",
        resume_version_id: resumeVersionId,
        target_jd_id: jdId || null,
      })
    );
  }

  async function startRegressionDrill(spotIds: string[], resumeVersionId?: string | null) {
    return run(() =>
      interviewApi.startInterview(token, {
        session_mode: "REGRESSION_DRILL",
        resume_version_id: resumeVersionId ?? null,
        target_jd_id: null,
        spot_ids: spotIds,
      })
    );
  }

  async function submitAnswer(turnIndex: number, rawAnswer: string) {
    const value = rawAnswer.trim();
    if (!value || !id) return false;
    const key =
      retryState && retryState.turn === turnIndex && retryState.answer === value
        ? retryState.key
        : crypto.randomUUID();
    setRetryState({ turn: turnIndex, answer: value, key });
    return run(() => interviewApi.submitInterviewAnswer(token, id, turnIndex, value, key));
  }

  async function retryEvaluation() {
    if (!id) return false;
    return run(() => interviewApi.retryInterviewTurn(token, id));
  }

  async function reconnect() {
    if (!id) return false;
    return run(() => interviewApi.getInterview(token, id));
  }

  async function end() {
    if (!id) return false;
    return run(() => interviewApi.endInterview(token, id));
  }

  function reset() {
    sessionStorage.removeItem(INTERVIEW_STORAGE_KEY);
    setId("");
    setSession(undefined);
    setRetryState(undefined);
    setError("");
  }

  return {
    id,
    session,
    busy,
    error,
    start,
    startRegressionDrill,
    submitAnswer,
    retryEvaluation,
    reconnect,
    end,
    reset,
  };
}
