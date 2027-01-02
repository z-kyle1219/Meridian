import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { deleteMediaImage, MAX_LOG_IMAGES, uploadMediaImage } from "../../api/media";
import { AuthImage } from "../../components/ui/AuthImage";
import {
  IconCheck,
  IconClose,
  IconEdit,
  IconImage,
  IconSend,
  IconSparkles,
  IconTrash,
  IconUpload,
} from "../../components/ui/Icons";
import type { MediaAsset } from "../../types/persona";
import { ActionCardList } from "./ActionCardList";
import type { useCompanion } from "./useCompanion";

type CompanionController = ReturnType<typeof useCompanion>;

const STARTER_PROMPTS = [
  "介绍一下这个网站有哪些功能？",
  "帮我总结一下我最近的成长记录和长期记忆",
  "今天攻克了一个技术难点，帮我记到成长时间轴",
  "我想更新个人名片和代表作品，直接聊给你整理",
];

export function CompanionDrawer({
  open,
  onClose,
  token,
  companionName,
  companion,
  pdfBusy,
  onRenameCompanion,
  onUploadResumePdf,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  companionName: string;
  companion: CompanionController;
  pdfBusy: boolean;
  onRenameCompanion: (nextName: string | null) => Promise<boolean>;
  onUploadResumePdf: (file: File) => Promise<void>;
}) {
  const [input, setInput] = useState("");
  const [images, setImages] = useState<MediaAsset[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(companionName);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(companionName);
  }, [companionName]);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, companion.messages.length]);

  function handleClose() {
    if (images.length > 0) {
      for (const img of images) {
        void deleteMediaImage(token, img.id).catch(() => {});
      }
      setImages([]);
    }
    setEditingName(false);
    onClose();
  }

  async function handleAddImages(fileList: FileList | File[]) {
    const incoming = Array.from(fileList).filter(f => f.type.startsWith("image/"));
    if (!incoming.length) return;
    const remaining = MAX_LOG_IMAGES - images.length;
    if (remaining <= 0) {
      companion.setError(`单条消息最多附带 ${MAX_LOG_IMAGES} 张图片`);
      return;
    }
    setUploadingImg(true);
    companion.setError("");
    try {
      const uploaded: MediaAsset[] = [];
      for (const file of incoming.slice(0, remaining)) {
        uploaded.push(await uploadMediaImage(token, file, "LOG_ATTACHMENT"));
      }
      setImages(prev => [...prev, ...uploaded].slice(0, MAX_LOG_IMAGES));
    } catch (err) {
      companion.setError(err instanceof Error ? err.message : "图片上传失败");
    } finally {
      setUploadingImg(false);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData?.items ?? [])
      .filter(i => i.kind === "file" && i.type.startsWith("image/"))
      .map(i => i.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (files.length > 0) {
      e.preventDefault();
      void handleAddImages(files);
    }
  }

  async function submitCurrentMessage() {
    const text = input.trim();
    if (!text || companion.busy || uploadingImg) return;
    const ok = await companion.send(
      text,
      images.map(img => img.id)
    );
    if (ok) {
      setInput("");
      setImages([]);
    }
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    void submitCurrentMessage();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submitCurrentMessage();
    }
  }

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    const ok = await onRenameCompanion(trimmed || null);
    if (ok) setEditingName(false);
  }

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[900] flex justify-end"
      style={{ background: "var(--scrim)", backdropFilter: "blur(4px)" }}
      role="dialog"
      aria-modal="true"
      aria-label={`${companionName} 伴侣对话`}
      onClick={e => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <aside className="w-full max-w-[420px] h-full bg-surface border-l border-hairline shadow-lg flex flex-col">
        {/* Header with DIY name */}
        <header className="px-5 py-4 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="w-8 h-8 rounded-xl bg-forest text-mint inline-flex items-center justify-center shrink-0">
              <IconSparkles size={15} />
            </span>
            {editingName ? (
              <form className="flex items-center gap-1.5 flex-1 min-w-0" onSubmit={e => void handleSaveName(e)}>
                <input
                  value={nameDraft}
                  maxLength={24}
                  placeholder="默认：拾光"
                  aria-label="自定义伴侣名称"
                  onChange={e => setNameDraft(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-mist px-2.5 py-1 text-xs text-ink focus:outline-none focus:border-forest"
                />
                <button type="submit" className="micro-icon-btn" aria-label="保存名称" title="保存名称">
                  <IconCheck size={14} />
                </button>
                <button
                  type="button"
                  className="micro-icon-btn"
                  aria-label="取消改名"
                  onClick={() => {
                    setNameDraft(companionName);
                    setEditingName(false);
                  }}
                >
                  <IconClose size={14} />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="font-display text-base font-bold text-ink truncate">{companionName}</h2>
                <button
                  type="button"
                  className="micro-icon-btn"
                  onClick={() => setEditingName(true)}
                  aria-label="修改伴侣名称"
                  title="修改伴侣名称"
                >
                  <IconEdit size={12} />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {companion.messages.length > 0 && (
              <button
                type="button"
                className="micro-icon-btn is-danger"
                disabled={companion.busy}
                onClick={() => {
                  if (window.confirm("清空当前对话记录？（已确认入库的时间轴、名片与作品集会完整保留）")) {
                    void companion.clearHistory();
                  }
                }}
                aria-label="清空对话历史"
                title="清空对话历史"
              >
                <IconTrash size={14} />
              </button>
            )}
            <button
              type="button"
              className="micro-icon-btn"
              onClick={handleClose}
              aria-label="关闭伴侣侧栏"
              title="关闭"
            >
              <IconClose size={16} />
            </button>
          </div>
        </header>

        {/* Message stream */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-3">
          {companion.error && (
            <div className="banner-error text-xs" role="alert">
              <span>{companion.error}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => companion.setError("")}
              >
                关闭
              </button>
            </div>
          )}

          {companion.messages.length === 0 ? (
            <div className="flex flex-col gap-3 py-4">
              <div className="rounded-2xl bg-mist border border-hairline p-4 flex flex-col gap-1.5">
                <p className="text-sm font-semibold text-ink">你好，我是{companionName}</p>
                <p className="text-xs text-subink leading-relaxed">
                  不用纠结去哪个菜单填表——直接告诉我你想记录的日常、个人介绍或项目经历，我会帮你分流成草稿卡片；也可以随时问我网站用法或你的长期记忆总结。
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                {STARTER_PROMPTS.map(prompt => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={companion.busy}
                    onClick={() => void companion.send(prompt)}
                    className="text-left px-3.5 py-2.5 rounded-xl bg-surface border border-hairline hover:border-forest text-xs text-ink transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            companion.messages.map(msg => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    msg.role === "user"
                      ? "bg-forest text-white"
                      : "bg-mist border border-hairline text-ink"
                  }`}
                >
                  {msg.content}
                  {msg.images.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5 mt-2">
                      {msg.images.map((img, i) => (
                        <div key={img.id} className="aspect-square rounded-lg overflow-hidden bg-surface">
                          <AuthImage
                            token={token}
                            src={img.url}
                            alt={`对话附图 ${i + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  {msg.role === "assistant" && msg.action_cards.length > 0 && (
                    <ActionCardList
                      messageId={msg.id}
                      cards={msg.action_cards}
                      busyCardId={companion.cardBusyId}
                      onDecide={(mid, cid, act) => void companion.decideCard(mid, cid, act)}
                    />
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Bottom Composer */}
        <form
          className="px-4 py-3 border-t border-hairline bg-surface flex flex-col gap-2 shrink-0"
          onSubmit={e => void handleSend(e)}
        >
          {images.length > 0 && (
            <div className="grid grid-cols-5 gap-1.5">
              {images.map((img, idx) => (
                <div
                  key={img.id}
                  className="relative aspect-square rounded-lg overflow-hidden border border-hairline bg-mist"
                >
                  <AuthImage
                    token={token}
                    src={img.url}
                    alt={`待发送附图 ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`移除附图 ${idx + 1}`}
                    onClick={() => {
                      setImages(prev => prev.filter(m => m.id !== img.id));
                      void deleteMediaImage(token, img.id).catch(() => {});
                    }}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-forest hover:bg-forest-hover text-white inline-flex items-center justify-center"
                  >
                    <IconClose size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <textarea
            rows={2}
            maxLength={4000}
            value={input}
            onChange={e => setInput(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder={`跟${companionName}说点什么…（Enter 发送，Shift+Enter 换行）`}
            className="w-full rounded-xl border border-hairline bg-mist px-3 py-2 text-xs text-ink placeholder:text-subink leading-relaxed focus:outline-none focus:border-forest resize-none"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <input
                ref={imgInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={e => {
                  if (e.target.files?.length) {
                    void handleAddImages(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <button
                type="button"
                disabled={uploadingImg || images.length >= MAX_LOG_IMAGES}
                onClick={() => imgInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mist border border-hairline text-xs text-ink hover:border-forest disabled:opacity-50"
              >
                <IconImage size={12} className="text-mint-ink" />
                <span>{uploadingImg ? "上传中…" : images.length ? `图 ${images.length}/9` : "图片"}</span>
              </button>

              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void onUploadResumePdf(file);
                }}
              />
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => pdfInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mist border border-hairline text-xs text-ink hover:border-forest disabled:opacity-50"
              >
                <IconUpload size={12} className="text-mint-ink" />
                <span>{pdfBusy ? "解析中…" : "导入简历 PDF"}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={companion.busy || uploadingImg || !input.trim()}
              className="btn btn-sm"
            >
              <span>{companion.busy ? "思考中…" : "发送"}</span>
              <IconSend size={12} className="icon-mint" />
            </button>
          </div>
        </form>
      </aside>
    </div>,
    document.body
  );
}
