import { useEffect } from "react";
import { IconClose, IconSparkles } from "../../components/ui/Icons";
import type { LogType } from "../../types/persona";
import type { JD } from "../../types/resume";
import { LogComposer } from "./LogComposer";

export function QuickCaptureModal({
  open,
  onClose,
  token,
  jds,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  jds: JD[];
  busy: boolean;
  onSubmit: (input: {
    rawContent: string;
    logType: LogType | "";
    moodTag: string;
    relatedJdId: string;
    happenedAt: string;
    imageMediaIds: string[];
  }) => Promise<boolean>;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--scrim)", backdropFilter: "blur(2px)" }}
      role="dialog"
      aria-modal="true"
      aria-label="随手记一笔"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="w-full max-w-xl bg-surface border border-hairline rounded-2xl shadow-lg p-5 flex flex-col gap-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-mint-soft text-mint-ink inline-flex items-center justify-center">
              <IconSparkles size={14} />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-ink">随手记一笔</h2>
              <p className="text-xs text-subink">即时沉淀此刻的灵感、进展或复盘，写入你的成长时间轴</p>
            </div>
          </div>
          <button
            type="button"
            className="micro-icon-btn"
            onClick={onClose}
            aria-label="关闭弹窗"
            title="关闭"
          >
            <IconClose size={16} />
          </button>
        </header>

        <LogComposer
          token={token}
          jds={jds}
          busy={busy}
          compact
          onSubmit={async input => {
            const ok = await onSubmit(input);
            if (ok) onClose();
            return ok;
          }}
        />
      </section>
    </div>
  );
}
