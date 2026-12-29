import { useState } from "react";
import { IconCheck, IconSparkles, IconUser } from "../../components/ui/Icons";
import type { ActivityDay, ActivitySummary, GrowthPortrait } from "../../types/persona";

function cellIntensityClass(total: number): string {
  if (total <= 0) return "bg-sage";
  if (total === 1) return "bg-mint-soft";
  if (total === 2) return "bg-mint/60";
  if (total === 3) return "bg-mint-ink";
  return "bg-forest";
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

  // Group 84 days into 12 columns of 7 days (oldest -> newest)
  const weeks: ActivityDay[][] = [];
  for (let i = 0; i < daily.length; i += 7) {
    weeks.push(daily.slice(i, i + 7));
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Top Hero Bento Card: 备考成长轨迹与热力图 */}
      {activity && (
        <section className="bg-surface border border-hairline rounded-2xl p-6 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 flex flex-col gap-4 min-w-0">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-base font-bold text-ink">备考成长轨迹与热力图</h2>
                <span className="px-2.5 py-0.5 rounded-full bg-sage text-subink font-mono text-xs">
                  近 12 周 · {activity.timezone}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-subink">
                <span>低</span>
                <span className="w-3 h-3 rounded bg-sage" />
                <span className="w-3 h-3 rounded bg-mint-soft" />
                <span className="w-3 h-3 rounded bg-mint/60" />
                <span className="w-3 h-3 rounded bg-mint-ink" />
                <span className="w-3 h-3 rounded bg-forest" />
                <span>高</span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div
                className="grid grid-cols-12 gap-1.5 min-w-[340px]"
                role="grid"
                aria-label="12周备考热力图"
              >
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                    {week.map(day => {
                      const isSelected = defaultSelected?.date === day.date;
                      return (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => setSelectedDate(day.date)}
                          title={`${day.date}：${day.total} 条活动`}
                          aria-label={`${day.date}，${day.total} 条活动`}
                          className={`h-3.5 w-full rounded transition-transform hover:scale-110 ${cellIntensityClass(
                            day.total
                          )} ${isSelected ? "ring-2 ring-forest ring-offset-1" : ""}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {defaultSelected && (
              <div className="flex flex-col gap-1.5 px-4 py-2.5 rounded-xl bg-mist border border-hairline">
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-2 font-medium text-ink">
                    <span className="w-2 h-2 rounded-full bg-mint shrink-0" />
                    <span className="font-mono">{defaultSelected.date}</span>
                    <span>
                      · {defaultSelected.log_count} 条微日记 · {defaultSelected.interview_count} 场模拟面试 ·{" "}
                      {defaultSelected.memory_count} 条长期记忆
                    </span>
                  </div>
                  <span className="font-mono text-mint-ink font-semibold">点击格子回溯当日</span>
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
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-mist p-4 flex flex-col gap-1">
              <span className="text-xs text-subink">连续打卡</span>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold text-ink">{activity.streak_days}</span>
                <span className="text-xs text-subink">天</span>
              </div>
            </div>
            <div className="rounded-xl bg-mist p-4 flex flex-col gap-1">
              <span className="text-xs text-subink">累计活跃</span>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold text-ink">{activity.active_days}</span>
                <span className="text-xs text-subink">天</span>
              </div>
            </div>
            <div className="rounded-xl bg-mist p-4 flex flex-col gap-1">
              <span className="text-xs text-subink">有效记忆</span>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold text-mint-ink">
                  {activity.total_memories}
                </span>
                <span className="text-xs text-subink">条</span>
              </div>
            </div>
            <div className="rounded-xl bg-mist p-4 flex flex-col gap-1">
              <span className="text-xs text-subink">模拟面试</span>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold text-ink">
                  {activity.total_interviews}
                </span>
                <span className="text-xs text-subink">场</span>
              </div>
            </div>
          </div>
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
                  : "随微日记确认自动提炼"}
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
