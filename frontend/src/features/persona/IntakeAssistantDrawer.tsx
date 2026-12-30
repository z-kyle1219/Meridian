import { useEffect, useRef, useState, type FormEvent } from "react";
import { IconClose, IconSend, IconSparkles, IconUpload } from "../../components/ui/Icons";
import { chatPrompts } from "./draftUtils";
import type { usePersona } from "./usePersona";

type PersonaController = ReturnType<typeof usePersona>;

export function IntakeAssistantDrawer({
  open,
  onClose,
  persona,
}: {
  open: boolean;
  onClose: () => void;
  persona: PersonaController;
}) {
  const [chatText, setChatText] = useState("");
  const pdfInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await persona.submitChat(chatText);
    if (ok) setChatText("");
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AI 梳理与导入简历"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="drawer-panel">
        <header className="drawer-head">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-mint-soft text-mint-ink inline-flex items-center justify-center">
              <IconSparkles size={15} />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-ink">AI 梳理 / 导入简历</h2>
              <p className="text-xs text-subink mt-0.5">
                通过对话或旧简历 PDF 快速提取草稿，结果会安静收纳在「AI 整理箱」
              </p>
            </div>
          </div>
          <button
            type="button"
            className="micro-icon-btn"
            onClick={onClose}
            aria-label="关闭抽屉"
            title="关闭"
          >
            <IconClose size={16} />
          </button>
        </header>

        <div className="drawer-body">
          <section className="bento-card">
            <div className="card-head">
              <h3>两轮对话梳理</h3>
              <span className="pill is-mint mono">
                {persona.chatTurn <= 2 ? `第 ${persona.chatTurn} / 2 轮` : "可继续补充"}
              </span>
            </div>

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
                    rows={4}
                    placeholder={
                      persona.chatTurn === 1
                        ? "例如：我是计算机大三学生，想找北京或上海的后端开发实习，GitHub 是 https://github.com/example"
                        : "例如：做过校园秒杀系统，担任后端负责人，用 Go、Redis 和 PostgreSQL 实现库存预扣与异步下单"
                    }
                    value={chatText}
                    onChange={e => setChatText(e.target.value)}
                  />
                </label>
                <div className="actions-row">
                  <button className="btn btn-sm" disabled={persona.busy}>
                    <span>{persona.busy ? "AI 整理中…" : "发送并提取"}</span>
                    <IconSend size={14} className="icon-mint" />
                  </button>
                  {persona.chatTurn === 1 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={persona.busy}
                      onClick={() => persona.setChatTurn(2)}
                    >
                      跳到第 2 轮聊作品
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <div className="actions-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => persona.setChatTurn(2)}
                >
                  继续补充作品
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    persona.setChatTurn(1);
                    persona.setChatHistory([]);
                  }}
                >
                  重置对话
                </button>
              </div>
            )}
          </section>

          <section className="form-stack" style={{ gap: 12 }}>
            <div className="upload-drop-card">
              <div className="actions-row" style={{ gap: 12, minWidth: 0 }}>
                <div className="upload-icon-box">
                  <IconUpload size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ fontSize: 14.5 }}>导入简历 PDF</h3>
                  <p style={{ fontSize: 12.5 }}>
                    {persona.resumePreview
                      ? `已解析：${persona.resumePreview.filename}`
                      : "支持文字版 PDF 与扫描件视觉 OCR"}
                  </p>
                </div>
              </div>
              <input
                ref={pdfInputRef}
                className="sr-file-input"
                type="file"
                accept="application/pdf,.pdf"
                disabled={persona.busy}
                onChange={e => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  void persona.uploadResume(file);
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={persona.busy}
                onClick={() => pdfInputRef.current?.click()}
              >
                {persona.resumePreview ? "重新上传" : "选择 PDF"}
              </button>
            </div>

            {persona.resumePreview && (
              <section className="bento-card">
                <div className="card-head">
                  <h3>
                    解析原文核对（{persona.resumePreview.usedOcr ? "视觉 OCR" : "文本直读"}）
                  </h3>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => persona.setResumePreview(null)}
                  >
                    收起
                  </button>
                </div>
                <label className="field">
                  如识别有误可直接修改后重新提取
                  <textarea
                    rows={5}
                    value={persona.resumePreview.text}
                    onChange={e =>
                      persona.setResumePreview(curr =>
                        curr ? { ...curr, text: e.target.value } : null
                      )
                    }
                  />
                </label>
                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={persona.busy}
                    onClick={() => void persona.reExtractPreview()}
                  >
                    按修正原文重新提取
                  </button>
                </div>
              </section>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}
