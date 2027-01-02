import { request } from "./client";
import type { CompanionChatTurn, CompanionMessage } from "../types/persona";

export async function fetchCompanionMessages(token: string, limit = 40) {
  return request<CompanionMessage[]>(`persona/companion/messages?limit=${limit}`, token);
}

export async function sendCompanionMessage(
  token: string,
  payload: { message: string; image_media_ids?: string[] }
) {
  return request<CompanionChatTurn>("persona/companion/messages", token, {
    message: payload.message,
    ...(payload.image_media_ids?.length ? { image_media_ids: payload.image_media_ids } : {}),
  });
}

export async function decideCompanionCard(
  token: string,
  messageId: string,
  cardId: string,
  payload: { action: "APPLY" | "DISMISS"; edited_payload?: Record<string, unknown> }
) {
  return request<CompanionMessage>(
    `persona/companion/messages/${messageId}/cards/${cardId}`,
    token,
    {
      action: payload.action,
      ...(payload.edited_payload ? { edited_payload: payload.edited_payload } : {}),
    }
  );
}

export async function clearCompanionMessages(token: string) {
  await request<unknown>("persona/companion/messages", token, undefined, { method: "DELETE" });
}
