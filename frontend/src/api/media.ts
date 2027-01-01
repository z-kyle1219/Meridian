import { AUTH_EXPIRED_EVENT, apiFetch } from "./client";
import type { MediaAsset, MediaPurpose } from "../types/persona";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_LOG_IMAGES = 9;
export const ACCEPTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const objectUrlCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string>>();

export function clearMediaCache() {
  for (const url of objectUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  objectUrlCache.clear();
  inflightRequests.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener(AUTH_EXPIRED_EVENT, clearMediaCache);
}

export async function uploadMediaImage(
  token: string,
  file: File,
  purpose: MediaPurpose = "LOG_ATTACHMENT"
): Promise<MediaAsset> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("单张图片不能超过 5 MB");
  }
  const formData = new FormData();
  formData.set("file", file);
  formData.set("purpose", purpose);
  const response = await apiFetch("/api/v1/media/images", token, {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: formData,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const msg =
      (typeof body?.detail === "string" && body.detail) ||
      body?.message ||
      `图片上传失败（HTTP ${response.status}）`;
    throw new Error(msg);
  }
  return body as MediaAsset;
}

export async function deleteMediaImage(token: string, mediaId: string): Promise<void> {
  const response = await apiFetch(`/api/v1/media/${mediaId}`, token, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + token },
  });
  if (!response.ok && response.status !== 404) {
    const body = await response.json().catch(() => null);
    const msg =
      (typeof body?.detail === "string" && body.detail) ||
      body?.message ||
      `删除图片失败（HTTP ${response.status}）`;
    throw new Error(msg);
  }
}

export async function fetchMediaObjectUrl(token: string, srcUrl: string): Promise<string> {
  const cacheKey = `${token.slice(-12)}:${srcUrl}`;
  const cached = objectUrlCache.get(cacheKey);
  if (cached) return cached;

  const pending = inflightRequests.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    const response = await apiFetch(srcUrl, token, {
      method: "GET",
      headers: { Authorization: "Bearer " + token },
    });
    if (!response.ok) {
      throw new Error(`图片加载失败（HTTP ${response.status}）`);
    }
    const blob = await response.blob();
    const objUrl = URL.createObjectURL(blob);
    objectUrlCache.set(cacheKey, objUrl);
    return objUrl;
  })().finally(() => {
    inflightRequests.delete(cacheKey);
  });

  inflightRequests.set(cacheKey, task);
  return task;
}
