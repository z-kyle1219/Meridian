import { apiFetch, request } from "./client";
import type {
  ActivitySummary,
  BaseProfile,
  BlindSpotPayload,
  Candidate,
  GrowthPortrait,
  IntakeResponse,
  LogType,
  Memory,
  MemoryPayload,
  PrepLog,
  ProfileFields,
  Project,
  ProjectFields,
  Queue,
  RepoStatus,
  Spot,
  WorkspaceProfile,
} from "../types/persona";

export async function fetchWorkspaceState(token: string) {
  const [queue, profile, spots] = await Promise.all([
    request<Queue>("persona/candidates", token),
    request<WorkspaceProfile>("persona", token),
    request<Spot[]>("persona/spots", token),
  ]);
  return { queue, profile, spots };
}

export async function submitProfileIntake(
  token: string,
  fields: ProfileFields & {
    companion_name?: string | null;
    avatar_media_id?: string | null;
    cover_media_id?: string | null;
  },
  autoConfirm = false
) {
  const body: Record<string, unknown> = {};
  for (const key of [
    "school",
    "major",
    "grade",
    "city",
    "github_url",
    "bio",
    "companion_name",
    "target_directions",
    "campus_experiences",
    "avatar_media_id",
    "cover_media_id",
  ] as const) {
    if (key in fields && fields[key] !== undefined) {
      body[key] = fields[key];
    }
  }
  if (autoConfirm) body.auto_confirm = true;
  return request<IntakeResponse>("persona/intake", token, body);
}

export async function submitChatIntake(token: string, turn: number, message: string) {
  return request<IntakeResponse>("persona/intake", token, { chat: { turn, message } });
}

export async function reExtractRawText(token: string, raw_text: string) {
  return request<IntakeResponse>("persona/intake", token, {
    raw_text,
    source_type: "RESUME_PDF",
  });
}

export async function uploadResumePdf(token: string, file: File): Promise<IntakeResponse> {
  const formData = new FormData();
  formData.set("file", file);
  const response = await apiFetch("/api/v1/persona/intake", token, {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: formData,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new Error(body?.message || `PDF 解析失败（HTTP ${response.status}）`);
  }
  return body as IntakeResponse;
}

export async function submitManualProject(
  token: string,
  project: ProjectFields,
  autoConfirm = false
) {
  return request("persona/projects", token, {
    name: project.name,
    role: project.role,
    description: project.description,
    tech_stack: project.tech_stack,
    actions: project.actions,
    metrics: project.metrics,
    ...(project.cover_media_id !== undefined ? { cover_media_id: project.cover_media_id } : {}),
    ...(autoConfirm ? { auto_confirm: true } : {}),
  });
}

export async function updateProject(
  token: string,
  projectId: string,
  patch: Partial<ProjectFields>
) {
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.role !== undefined) body.role = patch.role;
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.tech_stack !== undefined) body.tech_stack = patch.tech_stack;
  if (patch.actions !== undefined) body.actions = patch.actions;
  if (patch.metrics !== undefined) body.metrics = patch.metrics;
  if (patch.cover_media_id !== undefined) body.cover_media_id = patch.cover_media_id;
  return request<Project>(`persona/projects/${projectId}`, token, body, { method: "PATCH" });
}

export async function fetchRepoStatus(token: string, repoId: string) {
  return request<RepoStatus>(`persona/repos/${repoId}`, token);
}

export async function bindProjectRepo(
  token: string,
  projectId: string,
  input: { githubUrl?: string; file?: File }
) {
  const hasFile = Boolean(input.file);
  const data = new FormData();
  if (input.file) data.set("file", input.file);
  const response = await apiFetch(`/api/v1/persona/projects/${projectId}/repos`, token, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      ...(!hasFile && { "Content-Type": "application/json" }),
    },
    body: hasFile ? data : JSON.stringify({ github_url: input.githubUrl }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? "绑定仓库失败");
  }
}

export type DecisionInput = {
  id: string;
  kind: Candidate["kind"];
  action: "CONFIRM" | "REJECT";
  edited_payload?: ProfileFields | ProjectFields | Partial<BlindSpotPayload> | Partial<MemoryPayload>;
};

export async function submitDecisions(token: string, revision: number, decisions: DecisionInput[]) {
  return request<BaseProfile>("persona/decisions", token, { revision, decisions });
}

export async function createPrepLog(
  token: string,
  payload: {
    raw_content: string;
    log_type?: LogType | null;
    mood_tag?: string | null;
    related_jd_id?: string | null;
    happened_at?: string | null;
    is_pinned?: boolean;
    image_media_ids?: string[];
  }
) {
  return request<PrepLog>("persona/logs", token, {
    raw_content: payload.raw_content,
    ...(payload.log_type ? { log_type: payload.log_type } : {}),
    ...(payload.mood_tag ? { mood_tag: payload.mood_tag } : {}),
    ...(payload.related_jd_id ? { related_jd_id: payload.related_jd_id } : {}),
    ...(payload.happened_at ? { happened_at: payload.happened_at } : {}),
    ...(payload.is_pinned ? { is_pinned: true } : {}),
    ...(payload.image_media_ids?.length ? { image_media_ids: payload.image_media_ids } : {}),
  });
}

export async function updatePrepLog(
  token: string,
  logId: string,
  payload: {
    raw_content?: string;
    log_type?: LogType | null;
    mood_tag?: string | null;
    related_jd_id?: string | null;
    happened_at?: string;
    is_pinned?: boolean;
    image_media_ids?: string[];
  }
) {
  const body: Record<string, unknown> = {};
  if (payload.raw_content !== undefined) body.raw_content = payload.raw_content;
  if (payload.log_type !== undefined) body.log_type = payload.log_type;
  if (payload.mood_tag !== undefined) body.mood_tag = payload.mood_tag;
  if (payload.related_jd_id !== undefined) body.related_jd_id = payload.related_jd_id;
  if (payload.happened_at !== undefined) body.happened_at = payload.happened_at;
  if (payload.is_pinned !== undefined) body.is_pinned = payload.is_pinned;
  if (payload.image_media_ids !== undefined) body.image_media_ids = payload.image_media_ids;
  return request<PrepLog>(`persona/logs/${logId}`, token, body, { method: "PATCH" });
}

export async function deletePrepLog(token: string, logId: string) {
  await request<unknown>(`persona/logs/${logId}`, token, undefined, { method: "DELETE" });
}

export async function listPrepLogs(token: string) {
  return request<PrepLog[]>("persona/logs", token);
}

export async function listMemories(token: string, query?: string) {
  const cleaned = (query ?? "").trim();
  const path = cleaned
    ? `persona/memories?q=${encodeURIComponent(cleaned)}`
    : "persona/memories";
  return request<Memory[]>(path, token);
}

export async function proposeMemoryChange(
  token: string,
  memoryId: string,
  payload: {
    change_type: "RETRACT" | "SUPERSEDE";
    reason?: string;
    auto_confirm?: boolean;
    replacement?: {
      memory_type: MemoryPayload["memory_type"];
      content: string;
      skill_tags: string[];
    };
  }
) {
  return request<Candidate>(`persona/memories/${memoryId}/changes`, token, {
    change_type: payload.change_type,
    ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    ...(payload.replacement ? { replacement: payload.replacement } : {}),
    ...(payload.auto_confirm ? { auto_confirm: true } : {}),
  });
}

export async function proposeSpotVerify(token: string, spotId: string, note?: string) {
  return request<Candidate>(
    `persona/spots/${spotId}/verify`,
    token,
    note?.trim() ? { note: note.trim() } : {}
  );
}

export async function fetchActivity(token: string, tz: string, days = 84) {
  return request<ActivitySummary>(
    `persona/activity?tz=${encodeURIComponent(tz)}&days=${days}`,
    token
  );
}

export async function fetchGrowthPortrait(token: string) {
  return request<GrowthPortrait>("persona/portrait", token);
}
