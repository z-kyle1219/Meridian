import {
  profileKeys,
  type BlindSpotPayload,
  type Candidate,
  type CandidateDraft,
  type MemoryPayload,
  type ProfileDraft,
  type ProfileFields,
  type ProjectDraft,
  type ProjectFields,
} from "../../types/persona";

export const chatPrompts = [
  "第 1 轮 · 介绍学校、专业、年级、期望城市和求职方向",
  "第 2 轮 · 介绍 1～2 段代表项目或校园经历（技术栈、个人动作、量化结果）",
];

export function profileToDraft(fields?: ProfileFields): ProfileDraft {
  const draft: ProfileDraft = {};
  if (!fields) return draft;
  for (const key of profileKeys) {
    if (!(key in fields)) continue;
    const val = fields[key];
    if (Array.isArray(val)) draft[key] = val.join("\n");
    else if (typeof val === "string") draft[key] = val;
  }
  return draft;
}

export function draftToProfileFields(draft: ProfileDraft): ProfileFields {
  const fields: ProfileFields = {};
  for (const key of profileKeys) {
    const raw = (draft[key] ?? "").trim();
    if (!raw) continue;
    if (key === "target_directions" || key === "campus_experiences") {
      const parts = raw
        .split(key === "target_directions" ? /[,，、\n]/ : /\n/)
        .map(part => part.trim())
        .filter(Boolean);
      if (parts.length) fields[key] = parts;
    } else {
      fields[key] = raw;
    }
  }
  return fields;
}

export function formatMetrics(metrics?: Record<string, string>): string {
  if (!metrics) return "";
  return Object.entries(metrics)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

export function parseMetrics(raw: string): Record<string, string> {
  const metrics: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(":") >= 0 ? trimmed.indexOf(":") : trimmed.indexOf("：");
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    if (key && val) metrics[key] = val;
  }
  return metrics;
}

export function projectToDraft(project?: Partial<ProjectFields>): ProjectDraft {
  return {
    name: project?.name ?? "",
    role: project?.role ?? "",
    description: project?.description ?? "",
    tech_stack: (project?.tech_stack ?? []).join(", "),
    actions: (project?.actions ?? []).join("\n"),
    metrics: formatMetrics(project?.metrics),
  };
}

export function draftToProjectFields(draft: ProjectDraft): ProjectFields {
  return {
    name: draft.name.trim(),
    role: draft.role.trim() || null,
    description: draft.description.trim(),
    tech_stack: draft.tech_stack
      .split(/[,，、\n]/)
      .map(v => v.trim())
      .filter(Boolean),
    actions: draft.actions
      .split("\n")
      .map(v => v.trim())
      .filter(Boolean),
    metrics: parseMetrics(draft.metrics),
  };
}

export function candidateToDraft(
  item: Exclude<Candidate, { kind: "REPO_SCAN" | "MEMORY_CHANGE" | "SPOT_UPDATE" }>
): CandidateDraft {
  if (item.kind === "PROJECT") {
    return { kind: "PROJECT", project: projectToDraft(item.payload) };
  }
  if (item.kind === "BLIND_SPOT") {
    return {
      kind: "BLIND_SPOT",
      spot: {
        skill_tag: item.payload.skill_tag,
        category: item.payload.category,
        severity: String(item.payload.severity),
        expected_standard: item.payload.expected_standard,
        action_item: item.payload.action_item,
      },
    };
  }
  if (item.kind === "MEMORY") {
    return {
      kind: "MEMORY",
      memory: {
        memory_type: item.payload.memory_type,
        content: item.payload.content,
        skill_tags: (item.payload.skill_tags ?? []).join(", "),
      },
    };
  }
  return {
    kind: "PROFILE",
    fields: profileToDraft(item.payload),
    expanded: false,
  };
}

export function buildEditedPayload(
  item: Candidate,
  drafts: Record<string, CandidateDraft>
): ProfileFields | ProjectFields | Partial<BlindSpotPayload> | Partial<MemoryPayload> | undefined {
  if (item.kind === "REPO_SCAN" || item.kind === "MEMORY_CHANGE" || item.kind === "SPOT_UPDATE") {
    return undefined;
  }
  const draft = drafts[item.id] ?? candidateToDraft(item);
  if (draft.kind === "MEMORY") {
    const content = draft.memory.content.trim();
    if (!content) throw new Error("长期记忆内容不能为空");
    return {
      memory_type: draft.memory.memory_type,
      content,
      skill_tags: draft.memory.skill_tags
        .split(/[,，、\n]/)
        .map(v => v.trim())
        .filter(Boolean)
        .slice(0, 10),
    };
  }
  if (draft.kind === "BLIND_SPOT") {
    const skill_tag = draft.spot.skill_tag.trim();
    const expected_standard = draft.spot.expected_standard.trim();
    const action_item = draft.spot.action_item.trim();
    const severity = Number(draft.spot.severity);
    if (!skill_tag || !expected_standard || !action_item) {
      throw new Error("盲区标签、预期标准与改进动作不能为空");
    }
    if (!Number.isInteger(severity) || severity < 1 || severity > 5) {
      throw new Error("盲区严重度须为 1 至 5 的整数");
    }
    return {
      skill_tag,
      category: draft.spot.category,
      severity,
      expected_standard,
      action_item,
    };
  }
  if (draft.kind === "PROJECT") {
    const project = draftToProjectFields(draft.project);
    if (!project.name) throw new Error("项目名称不能为空");
    return project;
  }
  const fields = draftToProfileFields(draft.fields);
  if (!Object.keys(fields).length) {
    throw new Error("基础资料候选中请保留至少一项有效内容，或直接点击拒绝");
  }
  return fields;
}
