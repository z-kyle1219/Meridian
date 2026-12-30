export type ResumeItem = {
  item_id: string;
  text: string;
  is_locked: boolean;
  section?: string;
  source_type?: string;
  project_id?: string | null;
};

export type ResumeVersion = {
  id: string;
  items: ResumeItem[];
  page_count: number;
  created_at: string;
  resume_type: "MASTER" | "TAILORED";
  target_jd_id: string | null;
  match_score: number | null;
  gaps: string[];
  risks: string[];
};

export type ApplicationStatus = "SAVED" | "APPLIED" | "INTERVIEWING" | "REJECTED" | "OFFER";

export type JDRequirements = {
  required: string[];
  preferred: string[];
  focus: string[];
};

export type JD = {
  id: string;
  company_name: string | null;
  job_title: string;
  source_type: "TEXT" | "SCREENSHOT";
  raw_text: string;
  parsed_requirements: JDRequirements;
  application_status: ApplicationStatus;
  created_at?: string | null;
  updated_at?: string | null;
};

export type JDPreview = JD & { preview_id: string };
