import { apiFetch, request } from "./client";
import type { InterviewSession } from "../types/interview";

export async function startInterview(
  token: string,
  payload: {
    session_mode: "BASELINE_AUDIT" | "JD_TARGETED";
    resume_version_id: string;
    target_jd_id: string | null;
  }
) {
  return request<InterviewSession>("interviews", token, payload);
}

export async function getInterview(token: string, sessionId: string) {
  return request<InterviewSession>(`interviews/${sessionId}`, token);
}

export async function submitInterviewAnswer(
  token: string,
  sessionId: string,
  turnIndex: number,
  userAnswer: string,
  idempotencyKey: string
) {
  return request<InterviewSession>(
    `interviews/${sessionId}/answers`,
    token,
    { turn_index: turnIndex, user_answer: userAnswer },
    { idempotencyKey }
  );
}

export async function retryInterviewTurn(token: string, sessionId: string) {
  return request<InterviewSession>(`interviews/${sessionId}/retry`, token, {});
}

export async function endInterview(token: string, sessionId: string) {
  return request<InterviewSession>(`interviews/${sessionId}/end`, token, {});
}

export async function openInterviewEventStream(
  token: string,
  sessionId: string,
  signal: AbortSignal
) {
  return apiFetch(`/api/v1/interviews/${sessionId}/events`, token, {
    headers: { Authorization: "Bearer " + token, Accept: "text/event-stream" },
    signal,
  });
}
