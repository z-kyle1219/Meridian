import { useCallback, useEffect, useState } from "react";
import * as companionApi from "../../api/companion";
import type { CompanionMessage } from "../../types/persona";

export function useCompanion(token: string, onDataMutated?: () => void) {
  const [messages, setMessages] = useState<CompanionMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cardBusyId, setCardBusyId] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const rows = await companionApi.fetchCompanionMessages(token, 40);
    setMessages(rows);
    setLoaded(true);
  }, [token]);

  useEffect(() => {
    refresh().catch(() => setLoaded(true));
  }, [refresh]);

  async function send(message: string, imageMediaIds: string[] = []) {
    const trimmed = message.trim();
    if (!trimmed) return false;
    setBusy(true);
    setError("");
    try {
      const turn = await companionApi.sendCompanionMessage(token, {
        message: trimmed,
        image_media_ids: imageMediaIds,
      });
      setMessages(prev => [...prev, turn.user_message, turn.assistant_message]);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function decideCard(
    messageId: string,
    cardId: string,
    action: "APPLY" | "DISMISS"
  ) {
    setCardBusyId(cardId);
    setError("");
    try {
      const updated = await companionApi.decideCompanionCard(token, messageId, cardId, { action });
      setMessages(prev => prev.map(m => (m.id === messageId ? updated : m)));
      if (action === "APPLY") {
        onDataMutated?.();
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setCardBusyId("");
    }
  }

  async function clearHistory() {
    setBusy(true);
    setError("");
    try {
      await companionApi.clearCompanionMessages(token);
      setMessages([]);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    messages,
    loaded,
    busy,
    cardBusyId,
    error,
    setError,
    refresh,
    send,
    decideCard,
    clearHistory,
  };
}
