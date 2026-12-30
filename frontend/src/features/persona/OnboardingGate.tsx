import { useRef, useState, type FormEvent } from "react";
import {
  IconArrowRight,
  IconForum,
  IconSend,
  IconSparkles,
  IconUpload,
} from "../../components/ui/Icons";
import { chatPrompts } from "./draftUtils";
import type { usePersona } from "./usePersona";

type PersonaController = ReturnType<typeof usePersona>;

export function OnboardingGate({
  persona,
  onSkip,
  onFinish,
}: {
  persona: PersonaController;
  onSkip: () => void;
  onFinish: () => void;
}) {
  const [mode, setMode] = useState<"choose" | "chat">("choose");
  const [chatText, setChatText] = useState("");
  const pdfInputRef = useRef<HTMLInputElement>(null);

  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitChat(chatText);
    if (ok) setChatText("");
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center py-6">
      <section className="w-full max-w-2xl bg-surface border border-hairline rounded-2xl shadow-sm p-7 flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <span className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-mint-soft text-mint-ink text-xs font-semibold">
            <IconSparkles size={13} />
            <span>初次见面</span>
          </span>
          <h2 className="font-display text-xl font-bold text-ink">
            欢迎来到你的成长空间，花 1 分钟聊聊你的经历，让我更懂你
          </h2>
          <p className="text-sm text-subink leading-relaxed">
            你可以选择用自然语言聊两句、上传旧简历快速建档，或者直接进入空间开始记录——随时都能在「档案与项目」里补充。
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

        {mode === "choose" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => setMode("chat")}
              className="text-left p-5 rounded-2xl bg-mist border border-hairline hover:border-forest transition-colors flex flex-col gap-2"
            >
              <span className="w-9 h-9 rounded-xl bg-forest text-mint inline-flex items-center justify-center">
                <IconForum size={17} />
              </span>
              <strong className="font-display text-base text-ink">和 AI 聊两句</strong>
              <span className="text-xs text-subink leading-relaxed">
                用最自然的方式介绍你的背景和代表项目，AI 帮你整理成名片与作品集草稿。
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
        ) : (
          <div className="flex flex-col gap-4">
            {persona.chatHistory.length > 0 && (
              <ol className="chat-log">
                {persona.chatHistory.map((entry, idx) => (
                  <li key={idx} className="form-stack" style={{ gap: 8 }}>
                    <div className="chat-entry">
                      <span className="chat-entry-prompt">{entry.prompt}</span>
                      <span className="chat-entry-note">{entry.systemNote}</span>
                    </div>
                    <div className="chat-entry-user-bubble">{entry.userText}</div>
                  </li>
                ))}
              </ol>
            )}

            {persona.chatTurn <= 2 ? (
              <form className="form-stack" onSubmit={e => void handleChatSubmit(e)}>
                <label className="field">
                  {chatPrompts[persona.chatTurn - 1]}
                  <textarea
                    required
                    minLength={2}
                    maxLength={8000}
                    rows={3}
                    placeholder={
                      persona.chatTurn === 1
                        ? "例如：我是计算机大三学生，方向偏后端和分布式系统，平时喜欢折腾 Go 和 PostgreSQL…"
                        : "例如：做过一个开源协作工具，负责后端架构与检索优化…"
                    }
                    value={chatText}
                    onChange={e => setChatText(e.target.value)}
                  />
                </label>
                <div className="actions-row">
                  <button className="btn btn-sm" disabled={persona.busy}>
                    <span>{persona.busy ? "AI 整理中…" : "发送并整理"}</span>
                    <IconSend size={13} className="icon-mint" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setMode("choose")}
                  >
                    返回选择
                  </button>
                </div>
              </form>
            ) : (
              <div className="actions-row">
                <button type="button" className="btn btn-mint btn-sm" onClick={onFinish}>
                  <span>完成建档，进入我的空间</span>
                  <IconArrowRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}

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
