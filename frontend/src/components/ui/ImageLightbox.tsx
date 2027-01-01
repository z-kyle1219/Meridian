import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AuthImage } from "./AuthImage";
import { IconChevronLeft, IconChevronRight, IconClose } from "./Icons";

export type LightboxItem = {
  id: string;
  url: string;
  alt?: string;
};

export function ImageLightbox({
  token,
  items,
  initialIndex,
  onClose,
}: {
  token: string;
  items: LightboxItem[];
  initialIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(initialIndex);

  useEffect(() => {
    setIndex(initialIndex);
  }, [initialIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && items.length > 1) {
        setIndex(curr => (curr - 1 + items.length) % items.length);
      }
      if (e.key === "ArrowRight" && items.length > 1) {
        setIndex(curr => (curr + 1) % items.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items.length, onClose]);

  if (!items.length) return null;
  const current = items[Math.max(0, Math.min(index, items.length - 1))];

  return createPortal(
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center p-4"
      style={{ background: "var(--scrim)", backdropFilter: "blur(6px)" }}
      role="dialog"
      aria-modal="true"
      aria-label="图片大图预览"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-w-4xl max-h-[88vh] flex flex-col items-center gap-3">
        <div className="flex items-center justify-between w-full gap-4 text-white text-xs font-mono">
          <span>
            {index + 1} / {items.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭大图预览"
            className="w-8 h-8 rounded-full bg-forest hover:bg-forest-hover text-white inline-flex items-center justify-center border border-forest-border shadow-sm"
          >
            <IconClose size={16} />
          </button>
        </div>

        <div className="relative flex items-center justify-center">
          {items.length > 1 && (
            <button
              type="button"
              aria-label="上一张"
              onClick={() => setIndex(curr => (curr - 1 + items.length) % items.length)}
              className="mr-3 w-9 h-9 rounded-full bg-forest hover:bg-forest-hover text-white inline-flex items-center justify-center border border-forest-border shadow-sm shrink-0"
            >
              <IconChevronLeft size={18} />
            </button>
          )}

          <AuthImage
            token={token}
            src={current.url}
            alt={current.alt || `图片 ${index + 1}`}
            className="max-h-[76vh] max-w-[78vw] rounded-2xl object-contain bg-surface shadow-lg"
          />

          {items.length > 1 && (
            <button
              type="button"
              aria-label="下一张"
              onClick={() => setIndex(curr => (curr + 1) % items.length)}
              className="ml-3 w-9 h-9 rounded-full bg-forest hover:bg-forest-hover text-white inline-flex items-center justify-center border border-forest-border shadow-sm shrink-0"
            >
              <IconChevronRight size={18} />
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
