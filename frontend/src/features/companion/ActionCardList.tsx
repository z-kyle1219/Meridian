import { IconCheck, IconSparkles } from "../../components/ui/Icons";
import {
  profileLabels,
  type CompanionActionCard,
  type CompanionIntent,
  type ProfileKey,
} from "../../types/persona";

const intentLabels: Record<CompanionIntent, string> = {
  GROWTH_LOG: "成长记录",
  PROFILE_UPDATE: "个人名片",
  PROJECT_ADD: "新增作品",
  PROJECT_UPDATE: "更新作品",
};

function renderPayloadLines(card: CompanionActionCard): string[] {
  const p = card.payload;
  if (card.intent === "GROWTH_LOG") {
    const text = typeof p.raw_content === "string" ? p.raw_content : "";
    return text ? [text] : [];
  }
  if (card.intent === "PROFILE_UPDATE") {
    return Object.entries(p)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => {
        const label = k in profileLabels ? profileLabels[k as ProfileKey] : k;
        const val = Array.isArray(v) ? v.join("、") : String(v);
        return `${label}：${val}`;
      });
  }
  const lines: string[] = [];
  if (typeof p.name === "string" && p.name) lines.push(`作品名：${p.name}`);
  if (typeof p.role === "string" && p.role) lines.push(`角色：${p.role}`);
  if (typeof p.description === "string" && p.description) lines.push(p.description);
  if (Array.isArray(p.tech_stack) && p.tech_stack.length) {
    lines.push(`技术栈：${p.tech_stack.join(" / ")}`);
  }
  return lines;
}

export function ActionCardList({
  messageId,
  cards,
  busyCardId,
  onDecide,
}: {
  messageId: string;
  cards: CompanionActionCard[];
  busyCardId: string;
  onDecide: (messageId: string, cardId: string, action: "APPLY" | "DISMISS") => void;
}) {
  if (!cards.length) return null;

  return (
    <div className="flex flex-col gap-2 pt-2">
      {cards.map(card => {
        const lines = renderPayloadLines(card);
        const isBusy = busyCardId === card.card_id;
        return (
          <div
            key={card.card_id}
            className="rounded-xl bg-surface border border-hairline p-3 flex flex-col gap-2 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="px-2 py-0.5 rounded-full bg-sage text-forest text-[11px] font-semibold shrink-0">
                  {intentLabels[card.intent]}
                </span>
                <span className="text-xs font-semibold text-ink truncate">{card.summary}</span>
              </div>
              {card.status === "APPLIED" && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-mint-soft text-mint-ink text-[11px] font-semibold shrink-0">
                  <IconCheck size={11} />
                  <span>已生效</span>
                </span>
              )}
              {card.status === "DISMISSED" && (
                <span className="px-2 py-0.5 rounded-full bg-mist text-subink text-[11px] shrink-0">
                  已忽略
                </span>
              )}
            </div>

            {lines.length > 0 && (
              <ul className="list-none m-0 p-0 flex flex-col gap-1 text-xs text-subink leading-relaxed">
                {lines.slice(0, 4).map((line, idx) => (
                  <li key={idx} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            )}

            {card.status === "PENDING" && (
              <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-hairline">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={Boolean(busyCardId)}
                  onClick={() => onDecide(messageId, card.card_id, "DISMISS")}
                >
                  忽略
                </button>
                <button
                  type="button"
                  className="btn btn-mint btn-sm"
                  disabled={Boolean(busyCardId)}
                  onClick={() => onDecide(messageId, card.card_id, "APPLY")}
                >
                  <IconSparkles size={12} />
                  <span>{isBusy ? "写入中…" : "确认生效"}</span>
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
