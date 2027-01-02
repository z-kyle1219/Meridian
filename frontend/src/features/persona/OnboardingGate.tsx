import { useRef } from "react";
import {
  IconArrowRight,
  IconForum,
  IconSparkles,
  IconUpload,
} from "../../components/ui/Icons";
import type { usePersona } from "./usePersona";

type PersonaController = ReturnType<typeof usePersona>;

export function OnboardingGate({
  persona,
  companionName,
  onOpenCompanion,
  onSkip,
  onFinish,
}: {
  persona: PersonaController;
  companionName: string;
  onOpenCompanion: () => void;
  onSkip: () => void;
  onFinish: () => void;
}) {
  const pdfInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="min-h-[70vh] flex items-center justify-center py-6">
      <section className="w-full max-w-2xl bg-surface border border-hairline rounded-2xl shadow-sm p-7 flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <span className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-mint-soft text-mint-ink text-xs font-semibold">
            <IconSparkles size={13} />
            <span>初次见面</span>
          </span>
          <h2 className="font-display text-xl font-bold text-ink">
            欢迎来到你的成长空间，花 1 分钟和{companionName}聊聊你的经历吧
          </h2>
          <p className="text-sm text-subink leading-relaxed">
            你可以直接和{companionName}随口聊聊、导入旧简历 PDF，或者直接进入空间开始记录——随时都能在「名片与作品集」里补充。
          </p>
        </header>

        {persona.error && (
          <div className="banner-error" role="alert">
            <span>{persona.error}</span>
          </div>
        )}
        {persona.message && (
          <div className="banner-notice" role="status">
            <span>{persona.message}</span>
            <button type="button" className="btn btn-mint btn-sm" onClick={onFinish}>
              进入我的空间
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={onOpenCompanion}
            className="text-left p-5 rounded-2xl bg-mist border border-hairline hover:border-forest transition-colors flex flex-col gap-2"
          >
            <span className="w-9 h-9 rounded-xl bg-forest text-mint inline-flex items-center justify-center">
              <IconForum size={17} />
            </span>
            <strong className="font-display text-base text-ink">和{companionName}聊两句</strong>
            <span className="text-xs text-subink leading-relaxed">
              用最自然的方式说说你的近况、背景或代表作品，{companionName}自动帮你分流成可一键确认的卡片。
            </span>
          </button>

          <button
            type="button"
            disabled={persona.busy}
            onClick={() => pdfInputRef.current?.click()}
            className="text-left p-5 rounded-2xl bg-mist border border-hairline hover:border-forest transition-colors flex flex-col gap-2"
          >
            <span className="w-9 h-9 rounded-xl bg-mint-soft text-mint-ink inline-flex items-center justify-center">
              <IconUpload size={17} />
            </span>
            <strong className="font-display text-base text-ink">
              {persona.busy ? "正在解析 PDF…" : "导入旧简历 PDF"}
            </strong>
            <span className="text-xs text-subink leading-relaxed">
              支持文字版与扫描件 OCR，快速提取你的教育背景与项目作品底稿。
            </span>
          </button>

          <input
            ref={pdfInputRef}
            className="sr-file-input"
            type="file"
            accept="application/pdf,.pdf"
            disabled={persona.busy}
            onChange={e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void persona.uploadResume(file);
            }}
          />
        </div>

        <footer className="pt-4 border-t border-hairline flex items-center justify-between gap-3 flex-wrap">
          <span className="text-xs text-subink">不会打扰你，所有内容随时可以增删改</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onSkip}>
            <span>先进入空间，稍后再说</span>
            <IconArrowRight size={14} />
          </button>
        </footer>
      </section>
    </div>
  );
}
