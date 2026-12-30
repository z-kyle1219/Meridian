import { useMemo, useState } from "react";
import { IconCheck, IconSparkles, IconUser } from "../../components/ui/Icons";
import type { ActivityDay, ActivitySummary, GrowthPortrait } from "../../types/persona";

const HEAT_LEVEL_VARS = [
  "var(--heatmap-0)",
  "var(--heatmap-1)",
  "var(--heatmap-2)",
  "var(--heatmap-3)",
  "var(--heatmap-4)",
] as const;

const HEAT_BORDER_STYLE = { borderColor: "var(--heatmap-border)" } as const;

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * GitHub-style 5-level quartile intensity mapping:
 * - 0 actions -> Level 0 (neutral empty square)
 * - >0 actions -> relative quartiles against max(peakDay, 4) so early activity
 *   scales naturally from light spring green (heat-1) to deep GitHub green (heat-4).
 */
function computeGithubLevel(total: number, maxCount: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  const scale = Math.max(maxCount, 4);
  const ratio = total / scale;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function parseLocalDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function GrowthPortraitPanel({
  activity,
  portrait,
}: {
  activity?: ActivitySummary;
  portrait?: GrowthPortrait;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const daily = activity?.daily ?? [];
  const defaultSelected: ActivityDay | undefined =
    daily.find(d => d.date === selectedDate) ??
    [...daily].reverse().find(d => d.total > 0) ??
    daily[daily.length - 1];

  // Build GitHub Sun-Sat aligned week columns + month labels
  const { weeks, monthLabels, maxCount, totalActions } = useMemo(() => {
    if (daily.length === 0) {
      return {
        weeks: [] as (ActivityDay | null)[][],
        monthLabels: [] as { colIndex: number; label: string }[],
        maxCount: 0,
        totalActions: 0,
      };
    }

    let peak = 0;
    let sum = 0;
    for (const d of daily) {
      if (d.total > peak) peak = d.total;
      sum += d.total;
    }

    const firstWeekday = parseLocalDate(daily[0].date).getDay(); // 0=Sun .. 6=Sat
    const padded: (ActivityDay | null)[] = [
      ...Array.from({ length: firstWeekday }, () => null),
      ...daily,
    ];
    while (padded.length % 7 !== 0) {
      padded.push(null);
    }

    const cols: (ActivityDay | null)[][] = [];
    for (let i = 0; i < padded.length; i += 7) {
      cols.push(padded.slice(i, i + 7));
    }

    const labels: { colIndex: number; label: string }[] = [];
    let lastMonth = -1;
    cols.forEach((col, colIndex) => {
      const firstReal = col.find((cell): cell is ActivityDay => cell !== null);
      if (!firstReal) return;
      const month = parseLocalDate(firstReal.date).getMonth();
      if (month !== lastMonth) {
        if (labels.length > 0 && colIndex - labels[labels.length - 1].colIndex < 3) {
          // Drop tiny partial leading month (e.g., 1-week Dec at col 0) so Jan renders cleanly
          if (labels.length === 1 && labels[0].colIndex === 0) {
            labels[0] = { colIndex, label: MONTH_NAMES[month] };
          }
        } else {
          labels.push({ colIndex, label: MONTH_NAMES[month] });
        }
        lastMonth = month;
      }
    });

    return { weeks: cols, monthLabels: labels, maxCount: peak, totalActions: sum };
  }, [daily]);

  return (
    <div className="flex flex-col gap-5 min-w-0">
      {/* 1. Top Hero Bento Card: GitHub-style Contribution Heatmap + KPI Strip */}
      {activity && (
        <section className="bg-surface border border-hairline rounded-2xl p-6 shadow-sm flex flex-col gap-5 min-w-0">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-display text-base font-bold text-ink">
                近一年累计 {totalActions} 次成长记录
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-sage text-subink font-mono text-xs">
                {activity.timezone}
              </span>
            </div>
            <div className="flex items-center gap-4 text-xs text-subink">
              <span>
                连续打卡 <strong className="font-mono text-ink">{activity.streak_days}</strong> 天
              </span>
              <span>
                累计活跃 <strong className="font-mono text-ink">{activity.active_days}</strong> 天
              </span>
              <span>
                有效记忆{" "}
                <strong className="font-mono text-mint-ink">{activity.total_memories}</strong> 条
              </span>
              <span>
                模拟面试 <strong className="font-mono text-ink">{activity.total_interviews}</strong>{" "}
                场
              </span>
            </div>
          </div>

          {/* GitHub-style Calendar Frame */}
          <div className="rounded-xl border border-hairline bg-surface p-4 flex flex-col gap-3 min-w-0 overflow-hidden">
            <div className="overflow-x-auto pb-1">
              <div className="inline-flex flex-col gap-1.5 min-w-max">
                {/* Month labels row (aligned to exact week column width: 11px + 3px = 14px) */}
                <div className="relative h-4 ml-8">
                  {monthLabels.map(m => (
                    <span
                      key={`${m.label}-${m.colIndex}`}
                      style={{ left: `${m.colIndex * 14}px` }}
                      className="absolute top-0 text-[11px] text-subink font-medium select-none"
                    >
                      {m.label}
                    </span>
                  ))}
                </div>

                {/* Weekday labels + 53 week columns */}
                <div className="flex items-start gap-2">
                  <div className="grid grid-rows-7 gap-[3px] text-[10px] leading-[11px] text-subink w-6 shrink-0 select-none">
                    <span aria-hidden="true" />
                    <span>Mon</span>
                    <span aria-hidden="true" />
                    <span>Wed</span>
                    <span aria-hidden="true" />
                    <span>Fri</span>
                    <span aria-hidden="true" />
                  </div>

                  <div
                    className="flex gap-[3px]"
                    role="grid"
                    aria-label="近一年成长贡献热力图"
                  >
                    {weeks.map((week, wIdx) => (
                      <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                        {week.map((day, dIdx) => {
                          if (!day) {
                            return <span key={`pad-${wIdx}-${dIdx}`} className="w-[11px] h-[11px]" />;
                          }
                          const level = computeGithubLevel(day.total, maxCount);
                          return (
                            <button
                              key={day.date}
                              type="button"
                              onClick={() => setSelectedDate(day.date)}
                              title={`${day.date}：${day.total} 次成长活动（${day.log_count} 条成长记录 · ${day.interview_count} 场面试 · ${day.memory_count} 条记忆）`}
                              aria-label={`${day.date}，${day.total} 次成长活动`}
                              style={{
                                backgroundColor: HEAT_LEVEL_VARS[level],
                                borderColor: "var(--heatmap-border)",
                              }}
                              className="w-[11px] h-[11px] p-0 rounded-[2.5px] border transition-transform hover:scale-125 focus:outline-none"
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Legend Bar (exact GitHub style: Less [5 squares] More) */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 text-[11px] text-subink">
              <span>点击任意方块回溯当日成长记录与亮点</span>
              <div className="flex items-center gap-1.5">
                <span>Less</span>
                {HEAT_LEVEL_VARS.map((colorVar, idx) => (
                  <span
                    key={idx}
                    style={{ backgroundColor: colorVar, ...HEAT_BORDER_STYLE }}
                    className="w-[11px] h-[11px] rounded-[2.5px] border"
                  />
                ))}
                <span>More</span>
              </div>
            </div>
          </div>

          {/* Selected Day Recall Strip */}
          {defaultSelected && (
            <div className="flex flex-col gap-1.5 px-4 py-2.5 rounded-xl bg-mist border border-hairline">
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="flex items-center gap-2 font-medium text-ink">
                  <span
                    style={{
                      backgroundColor:
                        HEAT_LEVEL_VARS[computeGithubLevel(defaultSelected.total, maxCount)],
                      ...HEAT_BORDER_STYLE,
                    }}
                    className="w-2.5 h-2.5 rounded-[2.5px] border shrink-0"
                  />
                  <span className="font-mono">{defaultSelected.date}</span>
                  <span>
                    · {defaultSelected.log_count} 条成长记录 · {defaultSelected.interview_count} 场模拟面试 ·{" "}
                    {defaultSelected.memory_count} 条长期记忆
                  </span>
                </div>
                <span className="font-mono text-subink">
                  {defaultSelected.total > 0 ? `当日活跃度 ${defaultSelected.total}` : "当日无记录"}
                </span>
              </div>
              {defaultSelected.highlights.length > 0 && (
                <ul className="list-none m-0 p-0 flex flex-col gap-0.5 text-xs text-subink">
                  {defaultSelected.highlights.map((item, idx) => (
                    <li key={idx} className="truncate">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. Middle Dual-Column Growth Portrait: 自述能力 vs 面试实测 */}
      {portrait && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left: 自述与代码能力 */}
          <article className="bg-surface border border-hairline rounded-2xl p-6 shadow-sm flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-sage text-forest flex items-center justify-center">
                  <IconUser size={16} />
                </span>
                <h2 className="font-display text-base font-bold text-ink">自述与代码能力</h2>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-sage text-subink text-xs font-medium">
                已确认档案 · {portrait.self_reported.project_count} 个项目
              </span>
            </header>

            <div className="flex flex-col gap-1">
              <span className="text-xs text-subink">已确认求职方向</span>
              <p className="text-sm font-semibold text-ink">
                {portrait.self_reported.directions.length > 0
                  ? portrait.self_reported.directions.join(" · ")
                  : "尚未填写求职方向"}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs text-subink">项目与代码栈</span>
              {portrait.self_reported.project_skills.length === 0 &&
              portrait.self_reported.verified_code_skills.length === 0 ? (
                <p className="text-xs text-subink">确认项目或绑定代码仓库后自动汇聚</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {portrait.self_reported.project_skills.slice(0, 10).map(skill => (
                    <span
                      key={`p-${skill}`}
                      className="px-2.5 py-1 rounded-full bg-sage font-mono text-xs text-ink"
                    >
                      {skill}
                    </span>
                  ))}
                  {portrait.self_reported.verified_code_skills
                    .filter(s => !portrait.self_reported.project_skills.includes(s))
                    .slice(0, 5)
                    .map(skill => (
                      <span
                        key={`c-${skill}`}
                        className="px-2.5 py-1 rounded-full bg-mint-soft font-mono text-xs text-mint-ink"
                      >
                        ✓ {skill}
                      </span>
                    ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-hairline flex items-center justify-between gap-2 text-xs">
              <span className="text-subink">高频记忆主题</span>
              <span className="font-medium text-ink truncate">
                {portrait.self_reported.memory_themes.length > 0
                  ? portrait.self_reported.memory_themes.slice(0, 4).join(" · ")
                  : "随成长记录确认自动提炼"}
              </span>
            </div>
          </article>

          {/* Right: 面试实测画像 */}
          <article className="bg-surface border border-hairline rounded-2xl p-6 shadow-sm flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-mint-soft text-mint-ink flex items-center justify-center">
                  <IconCheck size={16} />
                </span>
                <h2 className="font-display text-base font-bold text-ink">面试实测画像</h2>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  portrait.verified.has_samples
                    ? "bg-mint-soft text-mint-ink"
                    : "bg-sage text-subink"
                }`}
              >
                {portrait.verified.status_label}
              </span>
            </header>

            {!portrait.verified.has_samples ? (
              <div className="rounded-xl bg-mist border border-dashed border-hairline p-5 flex flex-col gap-1.5">
                <span className="font-display text-base font-bold text-ink">暂无实测</span>
                <p className="text-xs text-subink leading-relaxed">
                  实测画像严格只采纳已完成的模拟面试评分与确认过的盲区证据，绝不靠自述推测。完成一场模拟面试后自动点亮。
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-xl bg-forest text-white p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs opacity-75">实测综合均分</span>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-2xl font-bold text-lime">
                        {portrait.verified.average_score ?? "—"}
                      </span>
                      <span className="text-xs opacity-80">分</span>
                    </div>
                  </div>
                  <div className="text-right flex flex-col gap-0.5 text-xs">
                    <span className="font-mono font-semibold text-mint">
                      已完成 {portrait.verified.interview_count} 场面试
                    </span>
                    <span className="opacity-75">
                      盲区已掌握 {portrait.verified.mastered_spots_count} · 待攻克{" "}
                      {portrait.verified.unresolved_spots_count}
                    </span>
                  </div>
                </div>

                {portrait.verified.passed_skills.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs text-subink">PASS 实测过关考点</span>
                    <div className="flex flex-wrap gap-1.5">
                      {portrait.verified.passed_skills.slice(0, 8).map(skill => (
                        <span
                          key={skill}
                          className="px-2.5 py-1 rounded-full bg-mint-soft font-mono text-xs font-medium text-mint-ink"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </article>
        </section>
      )}

      {/* 3. Cognitive Evolution Recall Strip (only shown when superseded evolutions exist) */}
      {portrait && portrait.evolutions.length > 0 && (
        <section className="bg-surface border border-hairline rounded-2xl p-5 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <IconSparkles size={15} className="text-mint-ink" />
              <h2 className="font-display text-base font-bold text-ink">认知演进回忆</h2>
              <span className="px-2 py-0.5 rounded-full bg-mint-soft text-mint-ink font-mono text-xs font-bold">
                {portrait.evolutions.length}
              </span>
            </div>
            <span className="text-xs text-subink">记录你从“卡壳”到“攻克”的真实进步</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {portrait.evolutions.slice(0, 4).map(ev => (
              <article
                key={ev.new_id}
                className="rounded-xl bg-mist p-3.5 flex flex-col gap-2 border border-hairline"
              >
                <div className="text-xs text-subink line-through">
                  过去（{new Date(ev.old_date).toLocaleDateString()}）：{ev.old_content}
                </div>
                <div className="text-sm font-medium text-ink leading-relaxed">
                  <span className="text-mint-ink font-semibold">现在：</span>
                  {ev.new_content}
                </div>
                {ev.skill_tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {ev.skill_tags.slice(0, 4).map((tag, idx) => (
                      <span
                        key={`${tag}-${idx}`}
                        className="px-2 py-0.5 rounded-md bg-surface border border-hairline font-mono text-xs text-subink"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
