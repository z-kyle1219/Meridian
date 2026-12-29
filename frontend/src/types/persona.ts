export const profileLabels = {
  school: "学校",
  major: "专业",
  grade: "年级",
  city: "期望城市",
  github_url: "GitHub 主页",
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
  | "INTERVIEW_REVIEW";

export const sourceLabels: Record<SourceType, string> = {
  REPO_SCAN: "仓库静态扫描",
  INTERVIEW_REVIEW: "来自面试复盘",
  CHAT: "来自建档对话",
  RESUME_PDF: "来自简历 PDF",
  INTAKE: "来自手填资料",
  MANUAL_PROJECT: "来自手动项目",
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

export type Spot = BlindSpotPayload & {
  id: string;
  status: string;
  hit_count: number;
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
};

export type Project = ProjectFields & { id: string };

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
    };

export type Queue = {
  revision: number;
  candidates: Candidate[];
};

export type BaseProfile = ProfileFields & {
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

export type CandidateDraft =
  | { kind: "PROFILE"; fields: ProfileDraft; expanded: boolean }
  | { kind: "PROJECT"; project: ProjectDraft }
  | { kind: "BLIND_SPOT"; spot: BlindSpotDraft };

export type ChatEntry = {
  turn: number;
  prompt: string;
  userText: string;
  systemNote: string;
};
