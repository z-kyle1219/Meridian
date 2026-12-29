export const TOKEN_STORAGE_KEY = "meridian.token";
export const AUTH_EXPIRED_EVENT = "meridian:auth-expired";

export async function apiFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status === 401 && token) {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
  return response;
}

export async function request<T>(
  path: string,
  token: string,
  data?: unknown,
  options?: { method?: string; idempotencyKey?: string }
): Promise<T> {
  const method = options?.method ?? (data !== undefined ? "POST" : "GET");
  const response = await apiFetch("/api/v1/" + path, token, {
    method,
    headers: {
      ...(data !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
      ...(options?.idempotencyKey && { "Idempotency-Key": options.idempotencyKey }),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = typeof body.detail === "string" ? body.detail : body.message;
    throw new Error(error || `请求失败（HTTP ${response.status}）`);
  }
  return body as T;
}
