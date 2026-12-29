import { request } from "./client";

export async function authenticate(
  mode: "register" | "login",
  email: string,
  password: string
): Promise<{ access_token: string }> {
  return request<{ access_token: string }>(`auth/${mode}`, "", { email, password });
}
