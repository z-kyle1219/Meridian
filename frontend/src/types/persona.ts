export const profileLabels = {
  school: "学校",
  major: "专业",
  grade: "年级",
  city: "期望城市",
  github_url: "GitHub 主页",
  bio: "一句话介绍",
  target_directions: "意向方向",
  campus_experiences: "校园经历",
} as const;

export type ProfileKey = keyof typeof profileLabels;
export const profileKeys = Object.keys(profileLabels) as ProfileKey[];

export type SourceType =
  | "INTAKE"
  | "CHAT"
  | "RESUME_PDF"
  | "MANUAL_PROJECT"
  | "REPO_SCAN"
  | "INTERVIEW_REVIEW"
  | "PREP_LOG"
  | "MEMORY_CHANGE"
  | "SPOT_VERIFY";

export const sourceLabels: Record<SourceType, string> = {
  REPO_SCAN: "仓库静态扫描",
  INTERVIEW_REVIEW: "来自面试复盘",
  CHAT: "来自建档对话",
  RESUME_PDF: "来自简历 PDF",
  INTAKE: "来自手填资料",
  MANUAL_PROJECT: "来自手动项目",
  PREP_LOG: "来自成长记录提炼",
  MEMORY_CHANGE: "长期记忆变更",
  SPOT_VERIFY: "盲区复测申请",
};

export type LogType = "DAILY_PREP" | "REAL_INTERVIEW" | "CODE_UPDATE" | "REFLECTION";

export const logTypeLabels: Record<LogType, string> = {
  DAILY_PREP: "日常成长",
  REAL_INTERVIEW: "真实面经",
  CODE_UPDATE: "代码迭代",
  REFLECTION: "复盘反思",
};

export type MoodTag = "BREAKTHROUGH" | "REFLECTION" | "CONFUSED" | "CHARGING" | "CALM";

export const moodTagLabels: Record<MoodTag, string> = {
  BREAKTHROUGH: "有突破",
  REFLECTION: "复盘",
  CONFUSED: "迷茫",
  CHARGING: "蓄力",
  CALM: "平静",
};

export type MemoryType =
  | "TECH_LEARNING"
  | "INTERVIEW_LESSON"
  | "PROJECT_UPDATE"
  | "SELF_REFLECTION"
  | "GOAL";

export const memoryTypeLabels: Record<MemoryType, string> = {
  TECH_LEARNING: "技术收获",
  INTERVIEW_LESSON: "面试教训",
  PROJECT_UPDATE: "项目进展",
  SELF_REFLECTION: "自我反思",
  GOAL: "阶段目标",
};

export type MediaPurpose =
  | "LOG_ATTACHMENT"
  | "PROFILE_AVATAR"
  | "PROFILE_COVER"
  | "PROJECT_COVER";

export type MediaAsset = {
  id: string;
  purpose: MediaPurpose;
  mime_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  url: string;
  created_at: string;
};

export type PrepLog = {
  id: string;
  log_type: LogType | null;
  raw_content: string;
  mood_tag: string | null;
  is_pinned: boolean;
  related_jd_id: string | null;
  images: MediaAsset[];
  extraction_status: "PENDING" | "PROCESSING" | "DONE" | "FAILED";
  happened_at: string;
  created_at: string;
};

export type MemoryPayload = {
  memory_type: MemoryType;
  content: string;
  skill_tags: string[];
  evidence_weight: number;
  temporal_mode: "POINT" | "INTERVAL" | "ONGOING";
  valid_from?: string | null;
  valid_until?: string | null;
};

export type MemoryChangePayload = {
  change_type: "RETRACT" | "SUPERSEDE";
  target_memory_id: string;
  target_content: string;
  reason?: string | null;
  replacement?: MemoryPayload | null;
};

export type Memory = {
  id: string;
  memory_type: MemoryType;
  content: string;
  skill_tags: string[];
  evidence_weight: number;
  temporal_mode: "POINT" | "INTERVAL" | "ONGOING";
  valid_from: string;
  valid_until: string | null;
  embedding_status?: string | null;
  evidence: Evidence;
  created_at: string;
};

export type ActivityDay = {
  date: string;
  log_count: number;
  interview_count: number;
  memory_count: number;
  total: number;
  highlights: string[];
};

export type ActivitySummary = {
  timezone: string;
  days: number;
  streak_days: number;
  active_days: number;
  total_logs: number;
  total_interviews: number;
  total_memories: number;
  daily: ActivityDay[];
};

export type MemoryEvolution = {
  old_id: string;
  old_content: string;
  old_date: string;
  new_id: string;
  new_content: string;
  new_date: string;
  skill_tags: string[];
};

export type GrowthPortrait = {
  self_reported: {
    directions: string[];
    project_skills: string[];
    verified_code_skills: string[];
    memory_themes: string[];
    project_count: number;
  };
  verified: {
    has_samples: boolean;
    status_label: string;
    interview_count: number;
    average_score: number | null;
    passed_skills: string[];
    mastered_spots_count: number;
    unresolved_spots_count: number;
  };
  evolutions: MemoryEvolution[];
};

export type Evidence = {
  source_type: SourceType;
  source_id: string;
  item_key: string;
};

export type BlindSpotCategory = "TECH_DEPTH" | "ARCHITECTURE" | "PROJECT_TRUTH" | "EXPRESSION";

export type BlindSpotPayload = {
  skill_tag: string;
  category: BlindSpotCategory;
  severity: number;
  failure_quote: string;
  expected_standard: string;
  action_item: string;
};

export type SpotUpdatePayload = {
  spot_id: string;
  skill_tag: string;
  from_status: string;
  target_status: "VERIFYING" | "MASTERED";
  note?: string | null;
  resolved_by_source_type?: string | null;
  resolved_by_source_id?: string | null;
};

export type Spot = BlindSpotPayload & {
  id: string;
  status: string;
  hit_count: number;
  resolved_at?: string | null;
  resolution_note?: string | null;
  evidence: Evidence;
};

export type ProfileFields = Partial<Record<ProfileKey, string | string[] | null>>;

export type ProjectFields = {
  name: string;
  role: string | null;
  description: string;
  tech_stack: string[];
  actions: string[];
  metrics: Record<string, string>;
  cover_media_id?: string | null;
};

export type Project = ProjectFields & {
  id: string;
  cover_url?: string | null;
  created_at?: string | null;
};

export type ScanFact = {
  path: string;
  role?: string;
  symbols: string[];
  stack?: string[];
};

export type TopModule = {
  path: string;
  display_name: string;
  role: string;
  highlights: string[];
};

export type RepoScanSummary = {
  primary_dir: string;
  core_file_count: number;
  skipped_aux_count: number;
  detected_stack: string[];
  verified_stack: string[];
  unverified_stack: string[];
  top_modules: TopModule[];
};

export type RepoStatus = {
  repo_id: string;
  project_id: string;
  project_name: string;
  source_type: "GITHUB_URL" | "ZIP_UPLOAD";
  repo_url: string;
  scan_status: "PENDING" | "PROCESSING" | "DONE" | "FAILED";
  confirmation_status: "PENDING_USER" | "CONFIRMED" | "REJECTED";
  summary: RepoScanSummary | null;
  ast_skeleton: ScanFact[];
  error: { code?: string; message: string } | null;
};

export type Candidate =
  | {
      id: string;
      kind: "REPO_SCAN";
      evidence: Evidence;
      confirmation_status: "PENDING_USER";
      base_revision: null;
      payload: {
        project_id: string;
        project_name: string;
        source_type: "GITHUB_URL" | "ZIP_UPLOAD";
        repo_url: string;
        summary: RepoScanSummary;
        ast_skeleton: ScanFact[];
      };
    }
  | {
      id: string;
      kind: "PROFILE";
      evidence: Evidence;
      payload: ProfileFields;
      confirmation_status: "PENDING_USER";
      base_revision: number;
    }
  | {
      id: string;
      kind: "PROJECT";
      evidence: Evidence;
      payload: ProjectFields;
      confirmation_status: "PENDING_USER";
      base_revision: number;
    }
  | {
      id: string;
      kind: "BLIND_SPOT";
      evidence: Evidence;
      payload: BlindSpotPayload;
      confirmation_status: "PENDING_USER";
      base_revision: null;
    }
  | {
      id: string;
      kind: "MEMORY";
      evidence: Evidence;
      payload: MemoryPayload;
      confirmation_status: "PENDING_USER";
      base_revision: null;
    }
  | {
      id: string;
      kind: "MEMORY_CHANGE";
      evidence: Evidence;
      payload: MemoryChangePayload;
      confirmation_status: "PENDING_USER";
      base_revision: number;
    }
  | {
      id: string;
      kind: "SPOT_UPDATE";
      evidence: Evidence;
      payload: SpotUpdatePayload;
      confirmation_status: "PENDING_USER";
      base_revision: number | null;
    };

export type Queue = {
  revision: number;
  candidates: Candidate[];
};

export type BaseProfile = ProfileFields & {
  companion_name?: string | null;
  avatar_media_id?: string | null;
  avatar_url?: string | null;
  cover_media_id?: string | null;
  cover_url?: string | null;
  projects: Project[];
  revision: number;
  persona_snapshot: Record<string, unknown>;
  pending_count: number;
};

export type WorkspaceProfile = BaseProfile & {
  project_repos: RepoStatus[];
};

export type IntakeResponse = Queue & {
  intake_id: string;
  extracted_text?: string | null;
  used_ocr?: boolean;
  turn?: number | null;
  note?: string | null;
};

export type ProfileDraft = Partial<Record<ProfileKey, string>>;

export type ProjectDraft = {
  name: string;
  role: string;
  description: string;
  tech_stack: string;
  actions: string;
  metrics: string;
};

export type BlindSpotDraft = {
  skill_tag: string;
  category: BlindSpotCategory;
  severity: string;
  expected_standard: string;
  action_item: string;
};

export type MemoryDraft = {
  memory_type: MemoryType;
  content: string;
  skill_tags: string;
};

export type CandidateDraft =
  | { kind: "PROFILE"; fields: ProfileDraft; expanded: boolean }
  | { kind: "PROJECT"; project: ProjectDraft }
  | { kind: "BLIND_SPOT"; spot: BlindSpotDraft }
  | { kind: "MEMORY"; memory: MemoryDraft };

export type ChatEntry = {
  turn: number;
  prompt: string;
  userText: string;
  systemNote: string;
};

export type CompanionIntent =
  | "GROWTH_LOG"
  | "PROFILE_UPDATE"
  | "PROJECT_ADD"
  | "PROJECT_UPDATE";

export type CompanionCardStatus = "PENDING" | "APPLIED" | "DISMISSED";

export type CompanionActionCard = {
  card_id: string;
  intent: CompanionIntent;
  summary: string;
  payload: Record<string, unknown>;
  status: CompanionCardStatus;
  target_project_id?: string | null;
};

export type CompanionMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  images: MediaAsset[];
  action_cards: CompanionActionCard[];
  created_at: string;
};

export type CompanionChatTurn = {
  user_message: CompanionMessage;
  assistant_message: CompanionMessage;
};
