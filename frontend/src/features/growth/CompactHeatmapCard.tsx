import { useMemo } from "react";
import { IconArrowRight } from "../../components/ui/Icons";
import type { ActivityDay, ActivitySummary } from "../../types/persona";

const HEAT_LEVEL_VARS = [
  "var(--heatmap-0)",
  "var(--heatmap-1)",
  "var(--heatmap-2)",
  "var(--heatmap-3)",
  "var(--heatmap-4)",
] as const;

const HEAT_BORDER_STYLE = { borderColor: "var(--heatmap-border)" } as const;

function computeLevel(total: number, maxCount: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  const scale = Math.max(maxCount, 4);
  const ratio = total / scale;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function CompactHeatmapCard({
  activity,
  onOpenOverview,
}: {
  activity?: ActivitySummary;
  onOpenOverview: () => void;
}) {
  const { weeks, maxCount, recentCount } = useMemo(() => {
    const daily = activity?.daily ?? [];
    // Show last 16 weeks (112 days) cleanly aligned into 16 columns x 7 rows
    const recent = daily.slice(-112);
    let peak = 0;
    let sum = 0;
    for (const d of recent) {
      if (d.total > peak) peak = d.total;
      sum += d.total;
    }
    const cols: ActivityDay[][] = [];
    for (let i = 0; i < recent.length; i += 7) {
      cols.push(recent.slice(i, i + 7));
    }
    return { weeks: cols, maxCount: peak, recentCount: sum };
  }, [activity]);

  if (!activity) return null;

  return (
    <section className="bg-surface border border-hairline rounded-2xl p-4 shadow-sm flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-ink">近 16 周成长足迹</h3>
          <p className="text-xs text-subink mt-0.5">
            累计 <strong className="font-mono text-ink">{recentCount}</strong> 次记录 · 连续{" "}
            <strong className="font-mono text-mint-ink">{activity.streak_days}</strong> 天
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOverview}
          className="inline-flex items-center gap-1 text-xs font-medium text-mint-ink hover:underline shrink-0"
        >
          <span>全年概览</span>
          <IconArrowRight size={12} />
        </button>
      </div>

      <div className="overflow-x-auto pb-0.5">
        <div
          className="inline-flex gap-[3px]"
          role="img"
          aria-label={`近 16 周累计 ${recentCount} 次成长记录`}
        >
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
              {week.map(day => {
                const level = computeLevel(day.total, maxCount);
                return (
                  <span
                    key={day.date}
                    title={`${day.date}：${day.total} 次成长活动`}
                    style={{
                      backgroundColor: HEAT_LEVEL_VARS[level],
                      ...HEAT_BORDER_STYLE,
                    }}
                    className="w-[10px] h-[10px] rounded-[2px] border"
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
