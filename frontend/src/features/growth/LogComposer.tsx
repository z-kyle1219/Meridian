import {
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { deleteMediaImage, MAX_LOG_IMAGES, uploadMediaImage } from "../../api/media";
import { AuthImage } from "../../components/ui/AuthImage";
import { IconCalendar, IconClose, IconImage, IconSend } from "../../components/ui/Icons";
import {
  logTypeLabels,
  moodTagLabels,
  type LogType,
  type MediaAsset,
  type MoodTag,
} from "../../types/persona";
import type { JD } from "../../types/resume";

type TimePreset = "today" | "yesterday" | "custom";

function resolvePresetIso(preset: TimePreset, customDate: string): string {
  if (preset === "today") return "";
  if (preset === "yesterday") {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString();
  }
  if (!customDate) return "";
  return new Date(`${customDate}T12:00:00`).toISOString();
}

export function LogComposer({
  token,
  jds,
  busy,
  compact = false,
  onSubmit,
}: {
  token: string;
  jds: JD[];
  busy: boolean;
  compact?: boolean;
  onSubmit: (input: {
    rawContent: string;
    logType: LogType | "";
    moodTag: string;
    relatedJdId: string;
    happenedAt: string;
    imageMediaIds: string[];
  }) => Promise<boolean>;
}) {
  const [rawContent, setRawContent] = useState("");
  const [logType, setLogType] = useState<LogType | "">("");
  const [moodTag, setMoodTag] = useState<MoodTag | "">("");
  const [timePreset, setTimePreset] = useState<TimePreset>("today");
  const [customDate, setCustomDate] = useState("");
  const [relatedJdId, setRelatedJdId] = useState("");
  const [images, setImages] = useState<MediaAsset[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList).filter(f => f.type.startsWith("image/"));
    if (!incoming.length) return;
    const remaining = MAX_LOG_IMAGES - images.length;
    if (remaining <= 0) {
      setUploadError(`单条成长记录最多附带 ${MAX_LOG_IMAGES} 张图片`);
      return;
    }
    const batch = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      setUploadError(`最多附带 ${MAX_LOG_IMAGES} 张图片，已自动截取前 ${remaining} 张`);
    } else {
      setUploadError("");
    }
    setUploading(true);
    try {
      const uploaded: MediaAsset[] = [];
      for (const file of batch) {
        const asset = await uploadMediaImage(token, file, "LOG_ATTACHMENT");
        uploaded.push(asset);
      }
      setImages(prev => [...prev, ...uploaded].slice(0, MAX_LOG_IMAGES));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "图片上传失败");
    } finally {
      setUploading(false);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const pastedFiles = items
      .filter(item => item.kind === "file" && item.type.startsWith("image/"))
      .map(item => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleFiles(pastedFiles);
    }
  }

  function handleDrop(e: DragEvent<HTMLFormElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  }

  async function handleRemoveImage(mediaId: string) {
    setImages(prev => prev.filter(img => img.id !== mediaId));
    await deleteMediaImage(token, mediaId).catch(() => {});
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await onSubmit({
      rawContent,
      logType,
      moodTag,
      relatedJdId,
      happenedAt: resolvePresetIso(timePreset, customDate),
      imageMediaIds: images.map(img => img.id),
    });
    if (ok) {
      setRawContent("");
      setMoodTag("");
      setTimePreset("today");
      setCustomDate("");
      setRelatedJdId("");
      setImages([]);
      setUploadError("");
    }
  }

  return (
    <form
      className={`flex flex-col gap-3 rounded-xl transition-colors ${
        dragging ? "ring-2 ring-mint bg-mint-soft p-1 -m-1" : ""
      }`}
      onSubmit={e => void handleSubmit(e)}
      onDragOver={e => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <textarea
        required
        minLength={2}
        maxLength={4000}
        rows={compact ? 4 : 3}
        placeholder="此刻想记点什么？可以是一句话灵感、今天的代码突破，也可以直接 Ctrl+V 粘贴或拖入图片…"
        value={rawContent}
        onChange={e => setRawContent(e.target.value)}
        onPaste={handlePaste}
        className="w-full rounded-xl border border-hairline bg-mist px-4 py-3 text-sm text-ink placeholder:text-subink leading-relaxed focus:outline-none focus:border-forest focus:bg-surface transition-colors resize-y"
      />

      {uploadError && (
        <div className="text-xs text-rose px-1" role="alert">
          {uploadError}
        </div>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {images.map((img, idx) => (
            <div
              key={img.id}
              className="relative aspect-square rounded-xl overflow-hidden border border-hairline bg-mist group"
            >
              <AuthImage
                token={token}
                src={img.url}
                alt={`待发送配图 ${idx + 1}`}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                aria-label={`移除配图 ${idx + 1}`}
                onClick={() => void handleRemoveImage(img.id)}
                className="absolute top-1 right-1 w-6 h-6 rounded-full bg-forest hover:bg-forest-hover text-white shadow-sm inline-flex items-center justify-center"
              >
                <IconClose size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 心情/状态（选填） + 分类 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="此刻状态">
          <span className="text-xs text-subink mr-0.5">状态</span>
          {(Object.keys(moodTagLabels) as MoodTag[]).map(key => {
            const active = moodTag === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMoodTag(active ? "" : key)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  active
                    ? "bg-mint-soft text-mint-ink border border-mint"
                    : "bg-mist text-subink border border-hairline hover:text-ink"
                }`}
              >
                {moodTagLabels[key]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="记录分类">
          <button
            type="button"
            onClick={() => setLogType("")}
            className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
              logType === ""
                ? "bg-forest text-white"
                : "bg-sage text-subink hover:text-ink"
            }`}
          >
            自动归类
          </button>
          {(Object.keys(logTypeLabels) as LogType[]).map(key => (
            <button
              key={key}
              type="button"
              onClick={() => setLogType(key)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                logType === key
                  ? "bg-forest text-white"
                  : "bg-sage text-subink hover:text-ink"
              }`}
            >
              {logTypeLabels[key]}
            </button>
          ))}
        </div>
      </div>

      {/* 底部栏：配图 + 时间胶囊 + 关联岗位 + 提交 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-hairline">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={e => {
              if (e.target.files?.length) {
                void handleFiles(e.target.files);
                e.target.value = "";
              }
            }}
          />
          <button
            type="button"
            disabled={uploading || images.length >= MAX_LOG_IMAGES}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-mist border border-hairline text-xs font-medium text-ink hover:border-forest transition-colors disabled:opacity-50"
          >
            <IconImage size={13} className="text-mint-ink" />
            <span>
              {uploading
                ? "上传中…"
                : images.length > 0
                  ? `配图 ${images.length}/${MAX_LOG_IMAGES}`
                  : "配图"}
            </span>
          </button>

          <div
            className="inline-flex items-center gap-1 rounded-full bg-mist border border-hairline p-0.5"
            role="group"
            aria-label="记录时间"
          >
            <span className="pl-2 pr-1 text-subink inline-flex items-center">
              <IconCalendar size={12} />
            </span>
            {(
              [
                { id: "today", label: "今天" },
                { id: "yesterday", label: "昨天" },
                { id: "custom", label: "补录日期" },
              ] as const
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimePreset(opt.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  timePreset === opt.id
                    ? "bg-surface text-ink shadow-sm"
                    : "text-subink hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {timePreset === "custom" && (
            <input
              type="date"
              aria-label="选择补录日期"
              value={customDate}
              max={new Date().toISOString().slice(0, 10)}
              onChange={e => setCustomDate(e.target.value)}
              className="rounded-full border border-hairline bg-mist px-3 py-1 text-xs text-ink font-mono focus:outline-none focus:border-forest"
            />
          )}

          {jds.length > 0 && (
            <select
              aria-label="关联目标岗位（选填）"
              value={relatedJdId}
              onChange={e => setRelatedJdId(e.target.value)}
              className="rounded-full border border-hairline bg-mist px-3 py-1 text-xs text-ink focus:outline-none focus:border-forest"
            >
              <option value="">不关联岗位</option>
              {jds.map(jd => (
                <option key={jd.id} value={jd.id}>
                  {jd.company_name ? `${jd.company_name} · ` : ""}
                  {jd.job_title}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          type="submit"
          disabled={
            busy ||
            uploading ||
            rawContent.trim().length < 2 ||
            (timePreset === "custom" && !customDate)
          }
          className="btn btn-sm"
        >
          <span>{busy ? "记录中…" : "记一笔"}</span>
          <IconSend size={13} className="icon-mint" />
        </button>
      </div>
    </form>
  );
}
