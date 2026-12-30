export type InterviewVerdict = {
  result: "PASS" | "INTERCEPT" | "SKIP";
  is_rote: boolean;
  diagnosis: string;
  score: number | null;
};

export type InterviewTurn = {
  id?: string;
  turn_index: number;
  skill_topic: string;
  probe_depth: number;
  interviewer_question: string;
  user_answer: string | null;
  critic_verdict?: InterviewVerdict | null;
  eval_attempts?: number;
  eval_error?: string | null;
};

export type SessionMode = "BASELINE_AUDIT" | "JD_TARGETED" | "REGRESSION_DRILL";

export type InterviewSession = {
  id: string;
  session_mode?: SessionMode;
  resume_version_id?: string | null;
  target_jd_id?: string | null;
  target_spot_ids?: string[];
  initial_topics?: string[];
  ended_at: string | null;
  extraction_status?: string | null;
  overall_score: number | null;
  summary: string | null;
  turns: InterviewTurn[];
};

export type InterviewSummary = {
  id: string;
  session_mode: SessionMode;
  target_jd_id?: string | null;
  started_at: string;
  ended_at: string | null;
  overall_score: number | null;
  summary: string | null;
  passed_topics: string[];
};
