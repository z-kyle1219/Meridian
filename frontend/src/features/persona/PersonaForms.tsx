import {
  profileLabels,
  type ProfileDraft,
  type ProfileKey,
  type ProjectDraft,
  type RepoScanSummary,
  type ScanFact,
} from "../../types/persona";

export function ProfileInputs({
  draft,
  visibleKeys,
  onChange,
}: {
  draft: ProfileDraft;
  visibleKeys: ProfileKey[];
  onChange: (key: ProfileKey, value: string) => void;
}) {
  return (
    <div className="form-grid-2">
      {visibleKeys.map(key => (
        <label className="field" key={key}>
          {profileLabels[key]}
          {key === "bio" ? (
            <textarea
              name={key}
              rows={2}
              maxLength={240}
              placeholder="用一句话介绍现在的自己、热爱的技术方向或阶段目标…"
              value={draft[key] ?? ""}
              onChange={e => onChange(key, e.target.value)}
            />
          ) : key === "target_directions" || key === "campus_experiences" ? (
            <textarea
              name={key}
              rows={3}
              placeholder={key === "target_directions" ? "可换行或用顿号分隔" : "每项一行"}
              value={draft[key] ?? ""}
              onChange={e => onChange(key, e.target.value)}
            />
          ) : (
            <input
              name={key}
              maxLength={key === "city" ? 32 : key === "github_url" ? 2083 : 64}
              type={key === "github_url" ? "url" : "text"}
              placeholder={key === "github_url" ? "https://github.com/username" : ""}
              value={draft[key] ?? ""}
              onChange={e => onChange(key, e.target.value)}
            />
          )}
        </label>
      ))}
    </div>
  );
}

export function ProjectInputs({
  draft,
  onChange,
}: {
  draft: ProjectDraft;
  onChange: (field: keyof ProjectDraft, value: string) => void;
}) {
  return (
    <div className="form-stack">
      <div className="form-grid-2">
        <label className="field">
          项目名称 *
          <input
            name="name"
            required
            maxLength={100}
            value={draft.name}
            onChange={e => onChange("name", e.target.value)}
          />
        </label>
        <label className="field">
          个人角色
          <input
            name="role"
            maxLength={200}
            placeholder="如：后端核心开发"
            value={draft.role}
            onChange={e => onChange("role", e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        项目描述
        <textarea
          name="description"
          rows={2}
          maxLength={4000}
          value={draft.description}
          onChange={e => onChange("description", e.target.value)}
        />
      </label>
      <label className="field">
        技术栈
        <input
          name="tech_stack"
          placeholder="逗号或顿号分隔，如 Python, FastAPI, PostgreSQL"
          value={draft.tech_stack}
          onChange={e => onChange("tech_stack", e.target.value)}
        />
      </label>
      <label className="field">
        核心动作
        <textarea
          name="actions"
          rows={3}
          placeholder="每行一条具体实现动作"
          value={draft.actions}
          onChange={e => onChange("actions", e.target.value)}
        />
      </label>
      <label className="field">
        量化成果（选填）
        <textarea
          name="metrics"
          rows={2}
          placeholder={"每行 指标名: 数值，禁止编造\n如 响应延迟: 降低 35%"}
          value={draft.metrics}
          onChange={e => onChange("metrics", e.target.value)}
        />
      </label>
    </div>
  );
}

export function RepoSummaryBody({
  summary,
  skeleton,
}: {
  summary: RepoScanSummary;
  skeleton: ScanFact[];
}) {
  const verifiedLower = new Set(summary.verified_stack.map(s => s.toLowerCase()));
  const extraDetected = summary.detected_stack.filter(s => !verifiedLower.has(s.toLowerCase()));

  return (
    <div className="repo-summary-box">
      <div>
        <strong>
          主目录 <code>{summary.primary_dir}</code> · 识别 {summary.core_file_count} 个核心模块
        </strong>
        {summary.skipped_aux_count > 0 && (
          <p style={{ fontSize: 12 }}>已过滤 {summary.skipped_aux_count} 个脚本/测试辅助文件</p>
        )}
      </div>

      <ul className="chip-list" aria-label="代码检出技术栈">
        {summary.verified_stack.map(tech => (
          <li key={`v-${tech}`} className="chip is-verified">
            ✓ {tech}
          </li>
        ))}
        {extraDetected.map(tech => (
          <li key={`d-${tech}`} className="chip">
            {tech}
          </li>
        ))}
      </ul>

      {summary.unverified_stack.length > 0 && (
        <p style={{ fontSize: 12 }}>此仓库未检出：{summary.unverified_stack.join("、")}</p>
      )}

      {summary.top_modules.length > 0 && (
        <ul className="action-bullets">
          {summary.top_modules.map(mod => (
            <li key={mod.path}>
              <span className="pill">{mod.role}</span> <code>{mod.display_name}</code> —{" "}
              {mod.highlights.join("、")}
            </li>
          ))}
        </ul>
      )}

      <details className="repo-fold">
        <summary>查看底层 AST 明细（{skeleton.length} 个文件）</summary>
        <ul className="action-bullets" style={{ marginTop: 6 }}>
          {skeleton.map(fact => (
            <li key={fact.path}>
              <code>{fact.path}</code> · {fact.symbols.join("、")}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
