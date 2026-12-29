import { apiFetch, request } from "./client";
import type {
  BaseProfile,
  BlindSpotPayload,
  Candidate,
  IntakeResponse,
  ProfileFields,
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

export async function submitProfileIntake(token: string, fields: ProfileFields) {
  return request<IntakeResponse>("persona/intake", token, fields);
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

export async function submitManualProject(token: string, project: ProjectFields) {
  return request("persona/projects", token, {
    name: project.name,
    role: project.role,
    description: project.description,
    tech_stack: project.tech_stack,
    actions: project.actions,
    metrics: project.metrics,
  });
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
  edited_payload?: ProfileFields | ProjectFields | Partial<BlindSpotPayload>;
};

export async function submitDecisions(token: string, revision: number, decisions: DecisionInput[]) {
  return request<BaseProfile>("persona/decisions", token, { revision, decisions });
}
