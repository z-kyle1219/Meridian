import { apiFetch, request } from "./client";
import type { JD, JDPreview, JDRequirements, ResumeItem, ResumeVersion } from "../types/resume";

export async function listResumes(token: string) {
  return request<ResumeVersion[]>("resumes", token);
}

export async function generateResume(
  token: string,
  payload: {
    resume_type: "MASTER" | "TAILORED";
    parent_version_id?: string;
    target_jd_id?: string;
    project_ids?: string[];
  }
) {
  return request<ResumeVersion>("resumes", token, payload);
}

export async function saveResumeVersion(
  token: string,
  versionId: string,
  items: ResumeItem[],
  unlockedIds: string[]
) {
  return request<ResumeVersion>(`resumes/${versionId}/versions`, token, {
    items: items.map(({ item_id, text, is_locked }) => ({ item_id, text, is_locked })),
    unlocked_item_ids: unlockedIds,
  });
}

export async function downloadResumePdf(token: string, versionId: string) {
  const response = await apiFetch(`/api/v1/resumes/${versionId}/pdf`, token, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? "PDF 下载失败");
  }
  return response.blob();
}

export async function listJDs(token: string) {
  return request<JD[]>("jds", token);
}

export async function previewJDText(
  token: string,
  payload: { raw_text: string; company_name: string; job_title: string }
) {
  return request<JDPreview>("jds/preview", token, {
    source_type: "TEXT",
    raw_text: payload.raw_text,
    company_name: payload.company_name,
    job_title: payload.job_title,
  });
}

export async function previewJDScreenshot(
  token: string,
  file: File,
  companyName: string,
  jobTitle: string
): Promise<JDPreview> {
  const form = new FormData();
  form.set("file", file);
  form.set("company_name", companyName);
  form.set("job_title", jobTitle);
  const response = await apiFetch("/api/v1/jds/preview", token, {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: form,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.message || "截图解析失败");
  }
  return body as JDPreview;
}

export async function saveJD(
  token: string,
  payload: {
    preview_id: string;
    source_type: "TEXT" | "SCREENSHOT";
    company_name: string | null;
    job_title: string;
    raw_text: string;
    parsed_requirements: JDRequirements;
  }
) {
  return request<JD>("jds", token, payload);
}

export async function updateJDStatus(token: string, jdId: string, application_status: string) {
  return request<JD>(`jds/${jdId}`, token, { application_status }, { method: "PATCH" });
}
