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

export type InterviewSession = {
  id: string;
  session_mode?: "BASELINE_AUDIT" | "JD_TARGETED";
  resume_version_id?: string;
  target_jd_id?: string | null;
  initial_topics?: string[];
  ended_at: string | null;
  extraction_status?: string | null;
  overall_score: number | null;
  summary: string | null;
  turns: InterviewTurn[];
};
