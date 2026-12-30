import { useState, type FormEvent } from "react";
import { IconCalendar, IconSend } from "../../components/ui/Icons";
import {
  logTypeLabels,
  moodTagLabels,
  type LogType,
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
  // Preserve midday local time so cross-timezone date stays intuitive
  return new Date(`${customDate}T12:00:00`).toISOString();
}

export function LogComposer({
  jds,
  busy,
  compact = false,
  onSubmit,
}: {
  jds: JD[];
  busy: boolean;
  compact?: boolean;
  onSubmit: (input: {
    rawContent: string;
    logType: LogType | "";
    moodTag: string;
    relatedJdId: string;
    happenedAt: string;
  }) => Promise<boolean>;
}) {
  const [rawContent, setRawContent] = useState("");
  const [logType, setLogType] = useState<LogType | "">("");
  const [moodTag, setMoodTag] = useState<MoodTag | "">("");
  const [timePreset, setTimePreset] = useState<TimePreset>("today");
  const [customDate, setCustomDate] = useState("");
  const [relatedJdId, setRelatedJdId] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await onSubmit({
      rawContent,
      logType,
      moodTag,
      relatedJdId,
      happenedAt: resolvePresetIso(timePreset, customDate),
    });
    if (ok) {
      setRawContent("");
      setMoodTag("");
      setTimePreset("today");
      setCustomDate("");
      setRelatedJdId("");
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={e => void handleSubmit(e)}>
      <textarea
        required
        minLength={2}
        maxLength={4000}
        rows={compact ? 4 : 3}
        placeholder="此刻想记点什么？可以是一句话灵感、今天的代码突破，也可以是一段长一点的复盘思考…"
        value={rawContent}
        onChange={e => setRawContent(e.target.value)}
        className="w-full rounded-xl border border-hairline bg-mist px-4 py-3 text-sm text-ink placeholder:text-subink leading-relaxed focus:outline-none focus:border-forest focus:bg-surface transition-colors resize-y"
      />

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

      {/* 底部栏：时间胶囊 + 关联岗位 + 提交 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-hairline">
        <div className="flex flex-wrap items-center gap-2">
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
