import { apiFetch, request } from "./client";
import type { InterviewSession, InterviewSummary, SessionMode } from "../types/interview";

export async function listInterviews(token: string) {
  return request<InterviewSummary[]>("interviews", token);
}

export async function startInterview(
  token: string,
  payload: {
    session_mode: SessionMode;
    resume_version_id: string | null;
    target_jd_id: string | null;
    spot_ids?: string[];
  }
) {
  return request<InterviewSession>("interviews", token, {
    session_mode: payload.session_mode,
    resume_version_id: payload.resume_version_id,
    target_jd_id: payload.target_jd_id,
    ...(payload.spot_ids && payload.spot_ids.length > 0 ? { spot_ids: payload.spot_ids } : {}),
  });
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
