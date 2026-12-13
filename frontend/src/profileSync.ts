import type { Profile } from "./types";

export function requireConfirmedProfile(profile: Profile): string {
  if (profile.backendProfileId) return profile.backendProfileId;
  throw new Error("请先在个人空间建立求职画像。");
}
