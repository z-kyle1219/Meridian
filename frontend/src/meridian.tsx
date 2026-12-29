import { useEffect, useState, type FormEvent } from "react";
import "./meridian.css";

const labels = {
  school: "学校",
  major: "专业",
  grade: "年级",
  city: "期望城市",
  github_url: "GitHub 主页",
  target_directions: "意向方向",
  campus_experiences: "校园经历",
};
type Key = keyof typeof labels;
const keys = Object.keys(labels) as Key[];

type SourceType = "INTAKE" | "CHAT" | "RESUME_PDF" | "MANUAL_PROJECT" | "REPO_SCAN" | "INTERVIEW_REVIEW";
type Evidence = { source_type: SourceType; source_id: string; item_key: string };
type BlindSpotCategory = "TECH_DEPTH" | "ARCHITECTURE" | "PROJECT_TRUTH" | "EXPRESSION";
type BlindSpotPayload = {
  skill_tag: string;
  category: BlindSpotCategory;
  severity: number;
  failure_quote: string;
  expected_standard: string;
  action_item: string;
};
type Spot = BlindSpotPayload & {
  id: string;
  status: string;
  hit_count: number;
  evidence: Evidence;
};
type ProfileFields = Partial<Record<Key, string | string[] | null>>;
type ProjectFields = {
  name: string;
  role: string | null;
  description: string;
  tech_stack: string[];
  actions: string[];
  metrics: Record<string, string>;
};
type Project = ProjectFields & { id: string };
type ScanFact = { path: string; role?: string; symbols: string[]; stack?: string[] };
type TopModule = {
  path: string;
  display_name: string;
  role: string;
  highlights: string[];
};
type RepoScanSummary = {
  primary_dir: string;
  core_file_count: number;
  skipped_aux_count: number;
  detected_stack: string[];
  verified_stack: string[];
  unverified_stack: string[];
  top_modules: TopModule[];
};
type RepoStatus = {
  repo_id: string;
  project_id: string;
  project_name: string;
  source_type: "GITHUB_URL" | "ZIP_UPLOAD";
  repo_url: string;
  scan_status: "PENDING" | "PROCESSING" | "DONE" | "FAILED";
  confirmation_status: "PENDING_USER" | "CONFIRMED" | "REJECTED";
  summary: RepoScanSummary | null;
  ast_skeleton: ScanFact[];
  error: { code?: string; message: string } | null;
};
type Candidate =
  | {
      id: string;
      kind: "REPO_SCAN";
      evidence: Evidence;
      confirmation_status: "PENDING_USER";
      base_revision: null;
      payload: {
        project_id: string;
        project_name: string;
        source_type: "GITHUB_URL" | "ZIP_UPLOAD";
        repo_url: string;
        summary: RepoScanSummary;
        ast_skeleton: ScanFact[];
      };
    }
  | {
      id: string;
      kind: "PROFILE";
      evidence: Evidence;
      payload: ProfileFields;
      confirmation_status: "PENDING_USER";
      base_revision: number;
    }
  | {
      id: string;
      kind: "PROJECT";
      evidence: Evidence;
      payload: ProjectFields;
      confirmation_status: "PENDING_USER";
      base_revision: number;
    }
  | {
      id: string;
      kind: "BLIND_SPOT";
      evidence: Evidence;
      payload: BlindSpotPayload;
      confirmation_status: "PENDING_USER";
      base_revision: null;
    };

type Queue = { revision: number; candidates: Candidate[] };
type BaseProfile = ProfileFields & {
  projects: Project[];
  revision: number;
  persona_snapshot: Record<string, unknown>;
  pending_count: number;
};
type WorkspaceProfile = BaseProfile & {
  project_repos: RepoStatus[];
};
type IntakeResponse = Queue & {
  intake_id: string;
  extracted_text?: string | null;
  used_ocr?: boolean;
  turn?: number | null;
  note?: string | null;
};

type ProfileDraft = Partial<Record<Key, string>>;
type ProjectDraft = {
  name: string;
  role: string;
  description: string;
  tech_stack: string;
  actions: string;
  metrics: string;
};
type BlindSpotDraft = {
  skill_tag: string;
  category: BlindSpotCategory;
  severity: string;
  expected_standard: string;
  action_item: string;
};
type CandidateDraft =
  | { kind: "PROFILE"; fields: ProfileDraft; expanded: boolean }
  | { kind: "PROJECT"; project: ProjectDraft }
  | { kind: "BLIND_SPOT"; spot: BlindSpotDraft };

type ChatEntry = {
  turn: number;
  prompt: string;
  userText: string;
  systemNote: string;
};

const chatPrompts = [
  "第 1 轮 · 介绍学校、专业、年级、期望城市和求职方向",
  "第 2 轮 · 介绍 1～2 段代表项目或校园经历（技术栈、个人动作、量化结果）",
];

const sourceLabels: Record<SourceType, string> = {
  REPO_SCAN: "仓库静态扫描",
  INTERVIEW_REVIEW: "来自面试复盘",
  CHAT: "来自建档对话",
  RESUME_PDF: "来自简历 PDF",
  INTAKE: "来自手填资料",
  MANUAL_PROJECT: "来自手动项目",
};

const storageKey = "meridian.token";
const authExpiredEvent = "meridian:auth-expired";

async function apiFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status === 401 && token) {
    sessionStorage.removeItem(storageKey);
    window.dispatchEvent(new Event(authExpiredEvent));
  }
  return response;
}

async function request<T>(path: string, token: string, data?: unknown, answerKey?: string): Promise<T> {
  const response = await apiFetch("/api/v1/" + path, token, {
    method: data !== undefined ? "POST" : "GET",
    headers: {
      ...(data !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
      ...(answerKey && { "Idempotency-Key": answerKey }),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = typeof body.detail === "string" ? body.detail : body.message;
    throw new Error(error || `请求失败（HTTP ${response.status}）`);
  }
  return body;
}

function profileToDraft(fields?: ProfileFields): ProfileDraft {
  const draft: ProfileDraft = {};
  if (!fields) return draft;
  for (const key of keys) {
    if (!(key in fields)) continue;
    const val = fields[key];
    if (Array.isArray(val)) draft[key] = val.join("\n");
    else if (typeof val === "string") draft[key] = val;
  }
  return draft;
}

function draftToProfileFields(draft: ProfileDraft): ProfileFields {
  const fields: ProfileFields = {};
  for (const key of keys) {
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

function formatMetrics(metrics?: Record<string, string>): string {
  if (!metrics) return "";
  return Object.entries(metrics)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function parseMetrics(raw: string): Record<string, string> {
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

function projectToDraft(project?: Partial<ProjectFields>): ProjectDraft {
  return {
    name: project?.name ?? "",
    role: project?.role ?? "",
    description: project?.description ?? "",
    tech_stack: (project?.tech_stack ?? []).join(", "),
    actions: (project?.actions ?? []).join("\n"),
    metrics: formatMetrics(project?.metrics),
  };
}

function draftToProjectFields(draft: ProjectDraft): ProjectFields {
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

function candidateToDraft(item: Exclude<Candidate, { kind: "REPO_SCAN" }>): CandidateDraft {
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
  return {
    kind: "PROFILE",
    fields: profileToDraft(item.payload),
    expanded: false,
  };
}

function ProfileInputs({
  draft,
  visibleKeys,
  onChange,
}: {
  draft: ProfileDraft;
  visibleKeys: Key[];
  onChange: (key: Key, value: string) => void;
}) {
  return (
    <div className="form-grid">
      {visibleKeys.map(key => (
        <label key={key}>
          {labels[key]}
          {key === "target_directions" || key === "campus_experiences" ? (
            <textarea
              name={key}
              rows={3}
              placeholder={key === "target_directions" ? "可换行或用顿号分隔" : "每项一行"}
              value={draft[key] ?? ""}
              onChange={event => onChange(key, event.target.value)}
            />
          ) : (
            <input
              name={key}
              maxLength={key === "city" ? 32 : key === "github_url" ? 2083 : 64}
              type={key === "github_url" ? "url" : "text"}
              placeholder={key === "github_url" ? "https://github.com/username" : ""}
              value={draft[key] ?? ""}
              onChange={event => onChange(key, event.target.value)}
            />
          )}
        </label>
      ))}
    </div>
  );
}

function ProjectInputs({
  draft,
  onChange,
}: {
  draft: ProjectDraft;
  onChange: (field: keyof ProjectDraft, value: string) => void;
}) {
  return (
    <div className="project-form-grid">
      <div className="form-grid">
        <label>
          项目名称 *
          <input
            name="name"
            required
            maxLength={100}
            value={draft.name}
            onChange={e => onChange("name", e.target.value)}
          />
        </label>
        <label>
          个人角色
          <input
            name="role"
            maxLength={200}
            placeholder="如：后端开发 / 核心作者"
            value={draft.role}
            onChange={e => onChange("role", e.target.value)}
          />
        </label>
      </div>
      <label>
        项目描述
        <textarea
          name="description"
          rows={2}
          maxLength={4000}
          value={draft.description}
          onChange={e => onChange("description", e.target.value)}
        />
      </label>
      <label>
        技术栈
        <input
          name="tech_stack"
          placeholder="逗号或顿号分隔，如 Python, FastAPI, PostgreSQL"
          value={draft.tech_stack}
          onChange={e => onChange("tech_stack", e.target.value)}
        />
      </label>
      <label>
        核心动作
        <textarea
          name="actions"
          rows={3}
          placeholder="每行一条具体实现动作"
          value={draft.actions}
          onChange={e => onChange("actions", e.target.value)}
        />
      </label>
      <label>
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

function RepoSummaryBody({
  summary,
  skeleton,
}: {
  summary: RepoScanSummary;
  skeleton: ScanFact[];
}) {
  const verifiedLower = new Set(summary.verified_stack.map(s => s.toLowerCase()));
  const extraDetected = summary.detected_stack.filter(s => !verifiedLower.has(s.toLowerCase()));

  return (
    <div className="repo-summary">
      <div className="repo-summary-row">
        <span className="repo-summary-label">核心范围</span>
        <div>
          <strong>
            主目录 <code>{summary.primary_dir}</code> · 识别 {summary.core_file_count} 个核心业务模块
          </strong>
          {summary.skipped_aux_count > 0 && (
            <span className="repo-aux-note">
              （已自动过滤 {summary.skipped_aux_count} 个脚本/测试辅助文件与内部私有函数）
            </span>
          )}
        </div>
      </div>

      <div className="repo-summary-row">
        <span className="repo-summary-label">技术实证</span>
        <div className="repo-stack-wrap">
          <ul className="chip-list" aria-label="代码检出技术栈">
            {summary.verified_stack.map(tech => (
              <li key={`v-${tech}`} className="chip is-verified">
                ✓ {tech}（与项目卡片一致）
              </li>
            ))}
            {extraDetected.map(tech => (
              <li key={`d-${tech}`} className="chip">
                {tech}
              </li>
            ))}
          </ul>
          {summary.unverified_stack.length > 0 && (
            <p className="repo-unverified-note">
              此仓库未检出：{summary.unverified_stack.join("、")}（若位于前端/其它仓库或配置文件中可忽略）
            </p>
          )}
        </div>
      </div>

      {summary.top_modules.length > 0 && (
        <div className="repo-summary-row">
          <span className="repo-summary-label">代表模块</span>
          <ul className="repo-top-modules">
            {summary.top_modules.map(mod => (
              <li key={mod.path}>
                <span className="role-pill">{mod.role}</span>
                <code>{mod.display_name}</code>
                <span className="mod-highlights">— {mod.highlights.join("、")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="raw-ast-fold">
        <summary>
          查看底层索引明细（共 {skeleton.length} 个文件，仅供系统简历与面试追问使用）
        </summary>
        <ul className="raw-ast-list">
          {skeleton.map(fact => (
            <li key={fact.path}>
              <code>{fact.path}</code>
              <span>{fact.symbols.join("、")}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export default function Meridian() {
  const [token, setToken] = useState(sessionStorage.getItem(storageKey));
  const [register, setRegister] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function handleExpired() {
      sessionStorage.removeItem(storageKey);
      setToken(null);
      setRegister(false);
      setError("登录已过期，请重新登录");
    }
    window.addEventListener(authExpiredEvent, handleExpired);
    return () => window.removeEventListener(authExpiredEvent, handleExpired);
  }, []);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await request<{ access_token: string }>(
        register ? "auth/register" : "auth/login",
        "",
        { email: data.get("email"), password: data.get("password") }
      );
      sessionStorage.setItem(storageKey, result.access_token);
      setToken(result.access_token);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    sessionStorage.removeItem(storageKey);
    setToken(null);
    setRegister(false);
  }

  return (
    <main id="main" className="meridian">
      <header>
        <h1>Meridian</h1>
        {token && (
          <button className="plain" onClick={logout}>
            退出登录
          </button>
        )}
      </header>
      {token ? (
        <Workspace token={token} onboarding={register} />
      ) : (
        <form className="auth" onSubmit={authenticate}>
          <h2>{register ? "创建求职档案" : "登录工作台"}</h2>
          <label>
            邮箱
            <input name="email" type="email" autoComplete="email" required maxLength={120} />
          </label>
          <label>
            密码
            <input
              name="password"
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              minLength={register ? 10 : 1}
              placeholder={register ? "至少 10 个字符" : ""}
              maxLength={128}
              required
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>{register ? "注册" : "登录"}</button>
          <button
            disabled={busy}
            type="button"
            className="plain"
            onClick={() => {
              setRegister(!register);
              setError("");
            }}
          >
            {register ? "已有账号，登录" : "创建新账号"}
          </button>
        </form>
      )}
    </main>
  );
}

function Workspace({ token, onboarding }: { token: string; onboarding: boolean }) {
  const [state, setState] = useState<{ profile: WorkspaceProfile; queue: Queue; spots: Spot[] }>();
  const [editing, setEditing] = useState(onboarding);
  const [manualDraft, setManualDraft] = useState<ProfileDraft>({});
  const [projectMode, setProjectMode] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState<ProjectDraft>(projectToDraft());
  const [candidateDrafts, setCandidateDrafts] = useState<Record<string, CandidateDraft>>({});

  const [chatTurn, setChatTurn] = useState(1);
  const [chatText, setChatText] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatEntry[]>([]);

  const [resumePreview, setResumePreview] = useState<{
    text: string;
    usedOcr: boolean;
    filename: string;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function refresh() {
    const [queue, profile, spots] = await Promise.all([
      request<Queue>("persona/candidates", token),
      request<WorkspaceProfile>("persona", token),
      request<Spot[]>("persona/spots", token),
    ]);
    setState({ profile, queue, spots });
    setCandidateDrafts(prev => {
      const next: Record<string, CandidateDraft> = {};
      for (const item of queue.candidates) {
        if (item.kind !== "REPO_SCAN") next[item.id] = prev[item.id] ?? candidateToDraft(item);
      }
      return next;
    });
  }

  useEffect(() => {
    refresh().catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [token]);

  function openManualProfileEditor() {
    setManualDraft(profileToDraft(state?.profile));
    setEditing(true);
  }

  async function submitManualProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = draftToProfileFields(manualDraft);
    if (!Object.keys(fields).length) {
      setError("请填写至少一项基础资料");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request<IntakeResponse>("persona/intake", token, fields);
      setEditing(false);
      setManualDraft({});
      setMessage("手填资料已生成待核对候选，请在右侧核对后确认入库。");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentTurn = chatTurn <= 2 ? chatTurn : 2;
    const promptText = chatPrompts[currentTurn - 1];
    const submittedText = chatText.trim();
    if (submittedText.length < 2) return;

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await request<IntakeResponse>("persona/intake", token, {
        chat: { turn: currentTurn, message: submittedText },
      });
      const note = result.note || "已提取候选，请在右侧核对后确认。";
      setChatHistory(prev => [
        ...prev,
        { turn: currentTurn, prompt: promptText, userText: submittedText, systemNote: note },
      ]);
      setChatText("");
      setChatTurn(currentTurn === 1 ? 2 : 3);
      if (result.candidates.length > 0) setEditing(false);
      setMessage(note);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function uploadResume(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await apiFetch("/api/v1/persona/intake", token, {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: formData,
      });
      const result: IntakeResponse | null = await response.json().catch(() => null);
      if (!response.ok || !result) {
        const msg =
          (result as unknown as { message?: string })?.message ||
          `PDF 解析失败（HTTP ${response.status}）`;
        throw new Error(msg);
      }
      setResumePreview({
        text: result.extracted_text ?? "",
        usedOcr: Boolean(result.used_ocr),
        filename: file.name,
      });
      if (result.candidates.length > 0) setEditing(false);
      setMessage(
        result.note ||
          (result.used_ocr ? "已识别扫描版 PDF，结果待右侧核对" : "已解析 PDF 简历，结果待右侧核对")
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function reExtractFromEditedText() {
    if (!resumePreview || resumePreview.text.trim().length < 2) {
      setError("原文不能为空");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await request<IntakeResponse>("persona/intake", token, {
        raw_text: resumePreview.text.trim(),
        source_type: "RESUME_PDF",
      });
      setMessage(result.note || "已根据修正后的原文重新生成待核对候选。");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitManualProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = draftToProjectFields(newProjectDraft);
    if (!payload.name) {
      setError("请填写项目名称");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request("persona/projects", token, payload);
      setProjectMode(false);
      setNewProjectDraft(projectToDraft());
      setMessage("项目卡片已加入待核对列表，确认后写入正式档案。");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const activeRepoIds =
    state?.profile.project_repos
      .filter(repo => repo.scan_status === "PENDING" || repo.scan_status === "PROCESSING")
      .map(repo => repo.repo_id) ?? [];
  const hasRunningScans = activeRepoIds.length > 0;

  useEffect(() => {
    if (!hasRunningScans || busy) return;
    const timer = window.setInterval(async () => {
      try {
        const statuses = await Promise.all(
          activeRepoIds.map(id => request<RepoStatus>(`persona/repos/${id}`, token))
        );
        if (statuses.some(s => s.scan_status === "DONE" || s.scan_status === "FAILED")) {
          await refresh();
        } else {
          setState(curr =>
            curr
              ? {
                  ...curr,
                  profile: {
                    ...curr.profile,
                    project_repos: curr.profile.project_repos.map(
                      old => statuses.find(s => s.repo_id === old.repo_id) ?? old
                    ),
                  },
                }
              : curr
          );
        }
      } catch {
        // ignore transient polling errors
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [hasRunningScans, activeRepoIds.join(","), busy, token]);

  async function bindRepo(projectId: string, formEl: HTMLFormElement) {
    const form = new FormData(formEl);
    const url = String(form.get("github_url") ?? "").trim();
    const file = form.get("file");
    const hasFile = file instanceof File && file.size > 0;
    if (!url && !hasFile) {
      setError("请粘贴 GitHub 仓库地址或选择本地 ZIP 压缩包");
      return;
    }
    if (url && hasFile) {
      setError("每次绑定请只选择一种来源（GitHub 地址或 ZIP 二选一）");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = new FormData();
      if (hasFile) data.set("file", file);
      const response = await apiFetch("/api/v1/persona/projects/" + projectId + "/repos", token, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          ...(!hasFile && { "Content-Type": "application/json" }),
        },
        body: hasFile ? data : JSON.stringify({ github_url: url }),
      });
      if (!response.ok) {
        const errBody = await response.json().catch(() => null);
        throw new Error(errBody?.message ?? "绑定仓库失败");
      }
      formEl.reset();
      await refresh();
      setMessage("仓库已加入静态扫描队列，完成后将生成精简体检卡片供核对。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function buildEditedPayload(
    item: Candidate
  ): ProfileFields | ProjectFields | Partial<BlindSpotPayload> | undefined {
    if (item.kind === "REPO_SCAN") return undefined;
    const draft = candidateDrafts[item.id] ?? candidateToDraft(item);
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
      if (!project.name) {
        throw new Error("项目名称不能为空");
      }
      return project;
    }
    const fields = draftToProfileFields(draft.fields);
    if (!Object.keys(fields).length) {
      throw new Error("基础资料候选中请保留至少一项有效内容，或直接点击拒绝");
    }
    return fields;
  }

  async function decideSingle(item: Candidate, action: "CONFIRM" | "REJECT") {
    if (!state) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const decision =
        action === "REJECT"
          ? { id: item.id, kind: item.kind, action: "REJECT" as const }
          : {
              id: item.id,
              kind: item.kind,
              action: "CONFIRM" as const,
              ...(item.kind !== "REPO_SCAN" && { edited_payload: buildEditedPayload(item) }),
            };
      await request<BaseProfile>("persona/decisions", token, {
        revision: state.queue.revision,
        decisions: [decision],
      });
      setMessage(
        action === "REJECT"
          ? "已拒绝该条候选更新"
          : item.kind === "REPO_SCAN"
            ? "仓库代码实证已确认入库，后续简历与面试将自动引用"
            : item.kind === "BLIND_SPOT"
              ? "知识盲区已确认入库，下一场模拟面试将按严重度优先考察"
              : item.kind === "PROJECT"
                ? "项目卡片已确认并写入正式档案"
                : "基础档案已确认更新"
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function confirmAllFresh() {
    if (!state) return;
    const fresh = state.queue.candidates.filter(
      c => c.base_revision === null || c.base_revision === state.queue.revision
    );
    if (!fresh.length) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const decisions = fresh.map(item => ({
        id: item.id,
        kind: item.kind,
        action: "CONFIRM" as const,
        ...(item.kind !== "REPO_SCAN" && { edited_payload: buildEditedPayload(item) }),
      }));
      await request<BaseProfile>("persona/decisions", token, {
        revision: state.queue.revision,
        decisions,
      });
      setMessage(`已一次性确认 ${decisions.length} 项更新并同步正式画像。`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function resubmitStaleCandidate(item: Exclude<Candidate, { kind: "REPO_SCAN" | "BLIND_SPOT" }>) {
    if (!state) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const edited = buildEditedPayload(item);
      await request<BaseProfile>("persona/decisions", token, {
        revision: state.queue.revision,
        decisions: [{ id: item.id, kind: item.kind, action: "REJECT" }],
      });
      if (item.kind === "PROJECT") {
        await request("persona/projects", token, edited);
      } else {
        await request("persona/intake", token, edited);
      }
      setMessage("已替换为基于当前档案版本的最新待核对候选，请点击确认更新。");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  const freshCandidates =
    state?.queue.candidates.filter(
      c => c.base_revision === null || c.base_revision === state.queue.revision
    ) ?? [];

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {state && <ResumeWorkspace token={token} projects={state.profile.projects}
        directions={Array.isArray(state.profile.target_directions) ? state.profile.target_directions : []}
        onReviewReady={() => void refresh()} />}
      {state && (
        <div className="columns">
          {/* 左栏：两轮建档对话 + PDF 简历导入与可编辑原文 */}
          <section className="work">
            <div className="section-head">
              <h2>建档对话</h2>
              <span className="meta-tag">
                {chatTurn <= 2 ? `第 ${chatTurn} / 2 轮` : "可继续补充"}
              </span>
            </div>
            <p className="hint">
              在左侧用自然语言介绍或导入简历 PDF，系统会自动抽取基础资料与项目卡片，出现在右侧供你逐项核对确认。
            </p>

            {chatHistory.length > 0 && (
              <ol className="chat-history">
                {chatHistory.map((entry, index) => (
                  <li key={index} className="chat-turn">
                    <p className="chat-prompt">{entry.prompt}</p>
                    <p className="chat-reply">{entry.userText}</p>
                    <p className="chat-system">{entry.systemNote}</p>
                  </li>
                ))}
              </ol>
            )}

            {chatTurn <= 2 ? (
              <form className="intake" onSubmit={submitChat}>
                <label>
                  {chatPrompts[chatTurn - 1]}
                  <textarea
                    required
                    minLength={2}
                    maxLength={8000}
                    rows={4}
                    placeholder={
                      chatTurn === 1
                        ? "例如：我是北京邮电大学软件工程大三学生，想找北京或上海的后端开发实习，GitHub 是 https://github.com/example"
                        : "例如：做过校园秒杀系统，担任后端负责人，用 Go、Redis 和 PostgreSQL 实现了库存预扣与异步下单，压测 QPS 达到 2500"
                    }
                    value={chatText}
                    onChange={event => setChatText(event.target.value)}
                  />
                </label>
                <div className="actions">
                  <button disabled={busy}>{busy ? "AI 提取中…" : "发送并生成右侧候选"}</button>
                  {chatTurn === 1 && (
                    <button
                      type="button"
                      className="plain"
                      disabled={busy}
                      onClick={() => setChatTurn(2)}
                    >
                      跳到第 2 轮聊项目
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <div className="intake">
                <p>两轮引导已完成，你可以继续通过对话补充新项目或修正信息。</p>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setChatTurn(2)}
                  >
                    继续对话补充经历
                  </button>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      setChatTurn(1);
                      setChatHistory([]);
                    }}
                  >
                    重置新对话
                  </button>
                </div>
              </div>
            )}

            <div className="pdf-box">
              <div className="section-head">
                <h3>导入简历 PDF</h3>
                <span className="meta-tag">支持文字版 &amp; 扫描件 OCR</span>
              </div>
              <label className="file-upload">
                <span>选择本地 PDF 简历（自动提取基础资料 + 项目卡片至右侧待核对区）</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={busy}
                  onChange={event => {
                    const selected = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    void uploadResume(selected);
                  }}
                />
              </label>

              {resumePreview && (
                <div className="raw-preview">
                  <div className="section-head">
                    <strong>
                      解析原文核对 · {resumePreview.filename}（
                      {resumePreview.usedOcr ? "视觉 OCR 识别" : "PDF 文本直读"}）
                    </strong>
                    <button
                      type="button"
                      className="plain small"
                      onClick={() => setResumePreview(null)}
                    >
                      收起
                    </button>
                  </div>
                  <label>
                    可编辑原文（如识别有误可在此修正后重新提取候选）
                    <textarea
                      rows={6}
                      value={resumePreview.text}
                      onChange={e =>
                        setResumePreview(curr => (curr ? { ...curr, text: e.target.value } : null))
                      }
                    />
                  </label>
                  <div className="actions">
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={reExtractFromEditedText}
                    >
                      按修正后原文重新提取
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 右栏：待核对候选队列 + 已确认求职档案 + 已确认项目卡片 */}
          <section className="work">
            <div className="section-head">
              <h2>待核对更新 · {state.queue.candidates.length}</h2>
              {freshCandidates.length > 1 && (
                <button type="button" disabled={busy} onClick={confirmAllFresh}>
                  全部确认入库（{freshCandidates.length} 项）
                </button>
              )}
            </div>

            {state.queue.candidates.length === 0 ? (
              <p className="empty">
                暂无待核对资料。在左侧对话、上传 PDF 简历，或在项目卡片中绑定代码仓库后，核对卡片会出现在这里。
              </p>
            ) : (
              <div className="candidate-list">
                {state.queue.candidates.map(item => {
                  if (item.kind === "REPO_SCAN") {
                    return (
                      <article className="candidate-card is-repo" key={item.id}>
                        <div className="candidate-head">
                          <strong>{item.payload.project_name} · 代码仓库体检卡</strong>
                          <span className="meta-tag">{sourceLabels.REPO_SCAN}</span>
                        </div>
                        <p className="repo-source-line">
                          来源：<code>{item.payload.repo_url}</code>
                        </p>

                        <RepoSummaryBody
                          summary={item.payload.summary}
                          skeleton={item.payload.ast_skeleton}
                        />

                        <div className="actions">
                          <button
                            type="button"
                            className="btn-confirm"
                            disabled={busy}
                            onClick={() => void decideSingle(item, "CONFIRM")}
                          >
                            确认无误，纳入代码实证
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => void decideSingle(item, "REJECT")}
                          >
                            拒绝
                          </button>
                        </div>
                      </article>
                    );
                  }

                  if (item.kind === "BLIND_SPOT") {
                    const spotDraft = candidateDrafts[item.id] ?? candidateToDraft(item);
                    const spotFields = spotDraft.kind === "BLIND_SPOT" ? spotDraft.spot : {
                      skill_tag: item.payload.skill_tag,
                      category: item.payload.category,
                      severity: String(item.payload.severity),
                      expected_standard: item.payload.expected_standard,
                      action_item: item.payload.action_item,
                    };
                    return (
                      <form
                        key={item.id}
                        className="candidate-card is-project"
                        onSubmit={event => {
                          event.preventDefault();
                          void decideSingle(item, "CONFIRM");
                        }}
                      >
                        <div className="candidate-head">
                          <strong>知识盲区候选 · 严重度 {spotFields.severity}/5</strong>
                          <span className="meta-tag">{sourceLabels.INTERVIEW_REVIEW}</span>
                        </div>
                        <p className="repo-source-line">原回答摘录：{item.payload.failure_quote}</p>
                        <label>
                          盲区考点
                          <input
                            value={spotFields.skill_tag}
                            maxLength={120}
                            onChange={event =>
                              setCandidateDrafts(prev => ({
                                ...prev,
                                [item.id]: {
                                  kind: "BLIND_SPOT",
                                  spot: { ...spotFields, skill_tag: event.target.value },
                                },
                              }))
                            }
                          />
                        </label>
                        <label>
                          严重度（1–5）
                          <select
                            value={spotFields.severity}
                            onChange={event =>
                              setCandidateDrafts(prev => ({
                                ...prev,
                                [item.id]: {
                                  kind: "BLIND_SPOT",
                                  spot: { ...spotFields, severity: event.target.value },
                                },
                              }))
                            }
                          >
                            {["5", "4", "3", "2", "1"].map(level => (
                              <option key={level} value={level}>{level}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          预期标准
                          <textarea
                            value={spotFields.expected_standard}
                            maxLength={1000}
                            onChange={event =>
                              setCandidateDrafts(prev => ({
                                ...prev,
                                [item.id]: {
                                  kind: "BLIND_SPOT",
                                  spot: { ...spotFields, expected_standard: event.target.value },
                                },
                              }))
                            }
                          />
                        </label>
                        <label>
                          改进动作
                          <textarea
                            value={spotFields.action_item}
                            maxLength={1000}
                            onChange={event =>
                              setCandidateDrafts(prev => ({
                                ...prev,
                                [item.id]: {
                                  kind: "BLIND_SPOT",
                                  spot: { ...spotFields, action_item: event.target.value },
                                },
                              }))
                            }
                          />
                        </label>
                        <div className="actions">
                          <button disabled={busy}>确认纳入盲区</button>
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => void decideSingle(item, "REJECT")}
                          >
                            拒绝
                          </button>
                        </div>
                      </form>
                    );
                  }

                  const stale = item.base_revision !== state.queue.revision;
                  const draft = candidateDrafts[item.id] ?? candidateToDraft(item);
                  const sourceText =
                    sourceLabels[item.evidence.source_type] ?? item.evidence.source_type;

                  return (
                    <form
                      key={item.id}
                      className={`candidate-card ${item.kind === "PROJECT" ? "is-project" : "is-profile"}`}
                      onSubmit={event => {
                        event.preventDefault();
                        if (stale) void resubmitStaleCandidate(item);
                        else void decideSingle(item, "CONFIRM");
                      }}
                    >
                      <div className="candidate-head">
                        <strong>
                          {item.kind === "PROJECT" ? "项目经历候选卡片" : "基础档案候选"}
                        </strong>
                        <span className="meta-tag">{sourceText}</span>
                      </div>

                      {stale && (
                        <p className="stale-tip">
                          正式档案版本已推进（候选基于 v{item.base_revision}，当前 v{state.queue.revision}
                          ）。点击「重新提交为最新候选」即可同步到当前版本后确认。
                        </p>
                      )}

                      {draft.kind === "PROFILE" ? (
                        <>
                          <ProfileInputs
                            draft={draft.fields}
                            visibleKeys={
                              draft.expanded
                                ? keys
                                : keys.filter(
                                    k => k in item.payload || Boolean(draft.fields[k]?.trim())
                                  )
                            }
                            onChange={(key, value) =>
                              setCandidateDrafts(prev => ({
                                ...prev,
                                [item.id]: {
                                  kind: "PROFILE",
                                  expanded: draft.expanded,
                                  fields: { ...draft.fields, [key]: value },
                                },
                              }))
                            }
                          />
                          {!draft.expanded &&
                            keys.some(
                              k => !(k in item.payload) && !Boolean(draft.fields[k]?.trim())
                            ) && (
                              <div>
                                <button
                                  type="button"
                                  className="plain small"
                                  onClick={() =>
                                    setCandidateDrafts(prev => ({
                                      ...prev,
                                      [item.id]: { ...draft, expanded: true },
                                    }))
                                  }
                                >
                                  + 顺便补填其余未识别字段
                                </button>
                              </div>
                            )}
                        </>
                      ) : draft.kind === "PROJECT" ? (
                        <ProjectInputs
                          draft={draft.project}
                          onChange={(field, value) =>
                            setCandidateDrafts(prev => ({
                              ...prev,
                              [item.id]: {
                                kind: "PROJECT",
                                project: { ...draft.project, [field]: value },
                              },
                            }))
                          }
                        />
                      ) : null}

                      <div className="actions">
                        <button disabled={busy}>
                          {stale ? "重新提交为最新候选" : "确认更新"}
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => decideSingle(item, "REJECT")}
                        >
                          拒绝
                        </button>
                      </div>
                    </form>
                  );
                })}
              </div>
            )}

            <div className="divider-block">
              <div className="section-head">
                <h2>已确认知识盲区（{state.spots.length}）</h2>
              </div>
              {state.spots.length === 0 ? (
                <p className="empty">暂无已确认盲区。完成模拟面试并确认复盘候选后，盲区将在此归档并在下场面试中优先考察。</p>
              ) : (
                <div className="candidate-list">
                  {state.spots.map(spot => (
                    <article className="candidate-card" key={spot.id}>
                      <div className="candidate-head">
                        <strong>{spot.skill_tag}</strong>
                        <span className="meta-tag">严重度 {spot.severity}/5 · {spot.status}</span>
                      </div>
                      <p>预期标准：{spot.expected_standard}</p>
                      <p>改进动作：{spot.action_item}</p>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="divider-block">
              <div className="section-head">
                <h2>已确认求职档案（v{state.profile.revision}）</h2>
                {!editing && (
                  <button type="button" className="secondary" onClick={openManualProfileEditor}>
                    手填补充资料
                  </button>
                )}
              </div>

              <div className="profile-grid">
                {keys.map(key => {
                  const value = state.profile[key];
                  const text = Array.isArray(value) ? value.join("、") : value;
                  return (
                    <div key={key}>
                      <span>{labels[key]}</span>
                      <strong>{text || "未填写"}</strong>
                    </div>
                  );
                })}
              </div>

              {editing && (
                <form className="intake panel-box" onSubmit={submitManualProfile}>
                  <div className="section-head">
                    <h3>手动填写基础资料</h3>
                    <button
                      disabled={busy}
                      className="plain small"
                      type="button"
                      onClick={() => setEditing(false)}
                    >
                      先跳过
                    </button>
                  </div>
                  <ProfileInputs
                    draft={manualDraft}
                    visibleKeys={keys}
                    onChange={(key, value) =>
                      setManualDraft(curr => ({ ...curr, [key]: value }))
                    }
                  />
                  <div className="actions">
                    <button disabled={busy}>生成待核对资料</button>
                  </div>
                </form>
              )}
            </div>

            <div className="divider-block" id="profile-projects">
              <div className="section-head">
                <h2>项目经历卡片 · {state.profile.projects.length}</h2>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setProjectMode(!projectMode)}
                >
                  {projectMode ? "收起手动添加" : "+ 手动添加项目"}
                </button>
              </div>

              {projectMode && (
                <form className="intake panel-box" onSubmit={submitManualProject}>
                  <h3>新增项目候选卡片</h3>
                  <ProjectInputs
                    draft={newProjectDraft}
                    onChange={(field, value) =>
                      setNewProjectDraft(curr => ({ ...curr, [field]: value }))
                    }
                  />
                  <div className="actions">
                    <button disabled={busy}>保存为待核对项目</button>
                  </div>
                </form>
              )}

              {state.profile.projects.length === 0 ? (
                <p className="empty">
                  暂无已确认项目。在左侧第 2 轮对话介绍项目、导入简历 PDF，或点击「+ 手动添加项目」，确认后即可生成正式项目卡片。
                </p>
              ) : (
                <div className="project-cards">
                  {state.profile.projects.map(project => {
                    const boundRepos = state.profile.project_repos.filter(
                      repo => repo.project_id === project.id
                    );
                    return (
                      <article key={project.id} className="project-card">
                        <div className="project-card-head">
                          <h3>{project.name}</h3>
                          {project.role && <span className="meta-tag">{project.role}</span>}
                        </div>
                        {project.description && (
                          <p className="project-desc">{project.description}</p>
                        )}
                        {project.tech_stack.length > 0 && (
                          <ul className="chip-list" aria-label="技术栈">
                            {project.tech_stack.map((tech, idx) => (
                              <li key={idx} className="chip">
                                {tech}
                              </li>
                            ))}
                          </ul>
                        )}
                        {project.actions.length > 0 && (
                          <ul className="action-list">
                            {project.actions.map((act, idx) => (
                              <li key={idx}>{act}</li>
                            ))}
                          </ul>
                        )}
                        {Object.keys(project.metrics).length > 0 && (
                          <dl className="metric-list">
                            {Object.entries(project.metrics).map(([k, v]) => (
                              <div key={k} className="metric-badge">
                                <dt>{k}</dt>
                                <dd>{v}</dd>
                              </div>
                            ))}
                          </dl>
                        )}

                        <div className="repo-bind-area">
                          <details className="repo-bind-details">
                            <summary>+ 绑定代码仓库（GitHub 链接或 ZIP 压缩包）</summary>
                            <form
                              className="intake repo-bind-form"
                              onSubmit={event => {
                                event.preventDefault();
                                void bindRepo(project.id, event.currentTarget);
                              }}
                            >
                              <label>
                                GitHub 公开仓库地址
                                <input
                                  name="github_url"
                                  type="url"
                                  placeholder="https://github.com/owner/repo"
                                  onChange={event => {
                                    if (event.currentTarget.value.trim()) {
                                      const fileInput =
                                        event.currentTarget.form?.elements.namedItem("file");
                                      if (fileInput instanceof HTMLInputElement) {
                                        fileInput.value = "";
                                      }
                                    }
                                  }}
                                />
                              </label>
                              <label>
                                或上传本地 ZIP 源码包（二选一，≤20 MB）
                                <input
                                  name="file"
                                  type="file"
                                  accept=".zip,application/zip"
                                  onChange={event => {
                                    if (event.currentTarget.files?.length) {
                                      const urlInput =
                                        event.currentTarget.form?.elements.namedItem("github_url");
                                      if (urlInput instanceof HTMLInputElement) {
                                        urlInput.value = "";
                                      }
                                    }
                                  }}
                                />
                              </label>
                              <div className="actions">
                                <button disabled={busy}>开始静态扫描</button>
                              </div>
                            </form>
                          </details>

                          {boundRepos.length > 0 && (
                            <ul className="repo-status-list" aria-label="扫描列表">
                              {boundRepos.map(repo => {
                                const statusLabel =
                                  repo.scan_status === "DONE"
                                    ? {
                                        PENDING_USER: "待上方核对",
                                        CONFIRMED: "✓ 已确认实证",
                                        REJECTED: "已拒绝",
                                      }[repo.confirmation_status]
                                    : {
                                        PENDING: "排队中…",
                                        PROCESSING: "静态扫描中…",
                                        FAILED: "未通过",
                                      }[repo.scan_status];

                                const statusClass =
                                  repo.scan_status === "FAILED"
                                    ? "is-failed"
                                    : repo.scan_status === "DONE" &&
                                        repo.confirmation_status === "CONFIRMED"
                                      ? "is-confirmed"
                                      : "is-pending";

                                return (
                                  <li key={repo.repo_id} className={`repo-status-item ${statusClass}`}>
                                    <div className="repo-status-main">
                                      <code>{repo.repo_url}</code>
                                      <span className="repo-badge">{statusLabel}</span>
                                    </div>
                                    {repo.error?.message && (
                                      <p className="repo-error-msg">{repo.error.message}</p>
                                    )}
                                    {repo.scan_status === "DONE" &&
                                      repo.confirmation_status === "CONFIRMED" &&
                                      repo.summary && (
                                        <p className="repo-confirmed-brief">
                                          主目录 <code>{repo.summary.primary_dir}</code> ·{" "}
                                          {repo.summary.core_file_count} 个核心模块 ·{" "}
                                          {repo.summary.detected_stack.slice(0, 5).join(" / ")}
                                        </p>
                                      )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
type ResumeItem = { item_id: string; text: string; is_locked: boolean };
type ResumeVersion = { id: string; items: ResumeItem[]; page_count: number; created_at: string;
  resume_type: "MASTER" | "TAILORED"; target_jd_id: string | null; match_score: number | null;
  gaps: string[]; risks: string[] };
type JD = { id: string; company_name: string | null; job_title: string; source_type: "TEXT" | "SCREENSHOT";
  raw_text: string; parsed_requirements: { required: string[]; preferred: string[]; focus: string[] };
  application_status: string };

type InterviewVerdict = {
  result: "PASS" | "INTERCEPT" | "SKIP";
  is_rote: boolean;
  diagnosis: string;
  score: number | null;
};

type Interview = {
  id: string;
  ended_at: string | null;
  extraction_status?: string | null;
  overall_score: number | null;
  summary: string | null;
  turns: {
    turn_index: number;
    skill_topic: string;
    probe_depth: number;
    interviewer_question: string;
    user_answer: string | null;
    critic_verdict?: InterviewVerdict | null;
    eval_attempts?: number;
    eval_error?: string | null;
  }[];
};

function InterviewPanel({ token, version, jds, onReviewReady }: {
  token: string; version?: ResumeVersion; jds: JD[]; onReviewReady?: () => void;
}) {
  const storage = "meridian.interview";
  const [id, setId] = useState(() => sessionStorage.getItem(storage) ?? "");
  const [session, setSession] = useState<Interview>();
  const [jd, setJD] = useState("");
  const [answer, setAnswer] = useState("");
  const [retry, setRetry] = useState<{ turn: number; answer: string; key: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const seen = new Set<string>();

    async function refreshSession(): Promise<Interview | undefined> {
      const current = await request<Interview>(`interviews/${id}`, token);
      if (!active) return undefined;
      setSession(current);
      setError("");
      return current;
    }

    async function subscribe() {
      try {
        const current = await refreshSession();
        if (!active || !current || (current.ended_at && current.extraction_status === "DONE")) return;
        controller = new AbortController();
        const response = await apiFetch(`/api/v1/interviews/${id}/events`, token, {
          headers: { Authorization: "Bearer " + token, Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`事件流连接失败（HTTP ${response.status}）`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let closed = false;
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          let shouldRefresh = false;
          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(":")) continue;
            let eventId = "";
            let eventType = "";
            for (const line of frame.split("\n")) {
              if (line.startsWith("id:")) eventId = line.slice(3).trim();
              if (line.startsWith("event:")) eventType = line.slice(6).trim();
            }
            if (eventType === "error") {
              throw new Error("实时连接中断");
            }
            if (eventId && seen.has(eventId)) continue;
            if (eventId) seen.add(eventId);
            if (
              eventType === "question" ||
              eventType === "answered" ||
              eventType === "eval_failed" ||
              eventType === "closed" ||
              eventType === "review_ready"
            ) {
              shouldRefresh = true;
              if (eventType === "review_ready") {
                closed = true;
                onReviewReady?.();
              }
            }
          }
          if (shouldRefresh) {
            const latest = await refreshSession();
            if (!active || !latest || (latest.ended_at && latest.extraction_status === "DONE") || closed) return;
          }
        }
        if (active) {
          timer = window.setTimeout(() => void subscribe(), 1000);
        }
      } catch (err) {
        if (!active || (err as Error).name === "AbortError") return;
        setError(String((err as Error).message) + "。正在自动重连，也可点击重新连接。");
        timer = window.setTimeout(() => void subscribe(), 2000);
      }
    }

    void subscribe();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [id, token]);

  async function run(operation: () => Promise<Interview>) {
    setError("");
    setBusy(true);
    try {
      const current = await operation();
      setSession(current);
      setId(current.id);
      sessionStorage.setItem(storage, current.id);
    } catch (err) {
      setError(String((err as Error).message) + "。可重试或重新连接。");
    } finally {
      setBusy(false);
    }
  }

  const turn = session && session.turns.length ? session.turns[session.turns.length - 1] : undefined;
  return (
    <section>
      <h3>模拟面试</h3>
      {error && <p role="alert">{error}</p>}
      {!id && <>
        <label>面试模式<select value={jd} onChange={event => setJD(event.target.value)}>
          <option value="">摸底面</option>
          {jds.map(job => <option key={job.id} value={job.id}>岗位面 · {job.job_title}</option>)}
        </select></label>
        <button disabled={!version || busy} onClick={() => version && void run(() =>
          request("interviews", token, {
            session_mode: jd ? "JD_TARGETED" : "BASELINE_AUDIT",
            resume_version_id: version.id,
            target_jd_id: jd || null,
          }))}>使用当前简历开场</button>
      </>}
      {id && !session?.ended_at && <button disabled={busy} onClick={() =>
        void run(() => request(`interviews/${id}`, token))}>重新连接</button>}
      {session?.turns.map(row => <div key={row.turn_index}>
        <p>第 {row.turn_index} 题（{row.skill_topic} · 深度 {row.probe_depth}/3）· {row.interviewer_question}</p>
        {row.user_answer && <p>你的回答：{row.user_answer}</p>}
        {row.critic_verdict && (
          <p className="hint">
            考官反馈（{row.critic_verdict.result === "PASS" ? "通过" : row.critic_verdict.result === "SKIP" ? "跳过" : "需追问"}
            {row.critic_verdict.score !== null ? ` · ${row.critic_verdict.score} 分` : ""}）：{row.critic_verdict.diagnosis}
          </p>
        )}
      </div>)}
      {session && !session.ended_at && turn && <>
        {turn.user_answer ? (
          turn.eval_error && (turn.eval_attempts ?? 0) >= 3 ? (
            <div role="alert">
              <p>评估失败：{turn.eval_error}</p>
              <button disabled={busy} onClick={() => void run(() =>
                request(`interviews/${id}/retry`, token, {}))}>重试评估</button>
            </div>
          ) : (
            <p role="status">正在评估答案…</p>
          )
        ) :
          <form onSubmit={event => {
            event.preventDefault();
            const value = answer.trim();
            const key = retry && retry.turn === turn.turn_index && retry.answer === value
              ? retry.key : crypto.randomUUID();
            setRetry({ turn: turn.turn_index, answer: value, key });
            void run(async () => {
              const result = await request<Interview>(`interviews/${id}/answers`, token,
                { turn_index: turn.turn_index, user_answer: value }, key);
              setAnswer("");
              return result;
            });
          }}>
            <label>回答<textarea value={answer} maxLength={12000} onChange={event => setAnswer(event.target.value)} /></label>
            <button disabled={busy || !answer.trim()}>提交答案</button>
          </form>}
        <button disabled={busy} onClick={() => void run(() =>
          request(`interviews/${id}/end`, token, {}))}>结束面试</button>
      </>}
      {session?.ended_at && <>
        <p role="status">
          面试已结束 · {session.summary}{session.overall_score !== null && ` 得分 ${session.overall_score}。`}
          {session.extraction_status === "DONE"
            ? " 复盘已完成，可在右侧核对队列确认或拒绝知识盲区。"
            : " 正在后台异步复盘提取盲区…"}
        </p>
        <button onClick={() => { sessionStorage.removeItem(storage); setId(""); setSession(undefined); setAnswer(""); setError(""); }}>开始新面试</button>
      </>}
    </section>
  );
}

function ResumeWorkspace({ token, projects, directions, onReviewReady }: {
  token: string; projects: Project[]; directions: string[]; onReviewReady?: () => void;
}) {
  const [history, setHistory] = useState<ResumeVersion[]>([]);
  const [version, setVersion] = useState<ResumeVersion>();
  const [items, setItems] = useState<ResumeItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [jds, setJds] = useState<JD[]>([]);
  const [jdText, setJdText] = useState("");
  const [preview, setPreview] = useState<(JD & { preview_id: string })>();
  const [requirementDraft, setRequirementDraft] = useState({ required: "", preferred: "", focus: "" });
  const [masterId, setMasterId] = useState("");
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");

  function select(next: ResumeVersion) {
    if (next.resume_type === "MASTER") setMasterId(next.id);
    setVersion(next);
    setItems(next.items);
    setUnlocked([]);
  }

  useEffect(() => {
    let active = true;
    request<ResumeVersion[]>("resumes", token).then(rows => {
      if (!active) return;
      setHistory(rows);
      setMasterId(rows.find(row => row.resume_type === "MASTER")?.id ?? "");
      if (rows[0]) select(rows[0]);
    }).catch(err => { if (active) setError(String(err.message)); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    request<JD[]>("jds", token).then(setJds).catch(err => setError(String(err.message)));
  }, [token]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await operation(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  async function persist(save: boolean) {
    if (save && items.some(item => !item.text.trim())) throw new Error("简历条目不能为空");
    const next = save && version
      ? await request<ResumeVersion>("resumes/" + version.id + "/versions", token, {
          items: items.map(({ item_id, text, is_locked }) => ({ item_id, text, is_locked })),
          unlocked_item_ids: unlocked,
        })
      : await request<ResumeVersion>("resumes", token, {
          resume_type: "MASTER", parent_version_id: version?.resume_type === "MASTER" ? version.id : undefined,
          project_ids: projects.filter(project => !excluded.includes(project.id)).map(project => project.id),
        });
    select(next);
    setHistory(rows => [next, ...rows]);
  }

  async function download(id: string) {
    const response = await apiFetch("/api/v1/resumes/" + id + "/pdf", token, {
      headers: { Authorization: "Bearer " + token },
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.message ?? "PDF 下载失败");
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = "meridian-" + id + ".pdf";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function previewJD(file?: File) {
    setBusy(true);
    setError("");
    try {
      let result: JD & { preview_id: string };
      if (file) {
        const form = new FormData();
        form.set("file", file);
        form.set("company_name", company);
        form.set("job_title", title);
        const response = await apiFetch("/api/v1/jds/preview", token, {
          method: "POST", headers: { Authorization: "Bearer " + token }, body: form,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || "截图解析失败");
        result = body;
      } else {
        result = await request("jds/preview", token, {
          source_type: "TEXT", raw_text: jdText, company_name: company, job_title: title,
        });
      }
      setPreview(result);
      const { required, preferred, focus } = result.parsed_requirements;
      setRequirementDraft({ required: required.join("\n"), preferred: preferred.join("\n"), focus: focus.join("\n") });
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  async function saveJD() {
    if (!preview) return;
    const lines = (value: string) => value.split("\n").map(line => line.trim()).filter(Boolean);
    const saved = await request<JD>("jds", token, {
      preview_id: preview.preview_id,
      source_type: preview.source_type,
      company_name: preview.company_name,
      job_title: preview.job_title,
      raw_text: preview.raw_text,
      parsed_requirements: {
        required: lines(requirementDraft.required),
        preferred: lines(requirementDraft.preferred),
        focus: lines(requirementDraft.focus),
      },
    });
    setJds(rows => [saved, ...rows]);
    setPreview(undefined);
    setJdText("");
    setCompany("");
    setTitle("");
  }

  async function updateJD(id: string, application_status: string) {
    const response = await apiFetch("/api/v1/jds/" + id, token, {
      method: "PATCH",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ application_status }),
    });
    const saved = await response.json();
    if (!response.ok) throw new Error(saved.message || "投递状态更新失败");
    setJds(rows => rows.map(row => row.id === id ? saved : row));
  }

  async function tailor(jd: JD) {
    if (!masterId) throw new Error("请先生成母版简历");
    const result = await request<ResumeVersion>("resumes", token, {
      resume_type: "TAILORED", target_jd_id: jd.id, parent_version_id: masterId,
      project_ids: projects.filter(project => !excluded.includes(project.id)).map(project => project.id),
    });
    setHistory(rows => [result, ...rows]);
    select(result);
  }

  function edit(id: string, patch: Partial<ResumeItem>) {
    setItems(rows => rows.map(row => row.item_id === id ? { ...row, ...patch } : row));
  }

  const dirty = version && (items.length !== version.items.length || items.some((item, i) =>
    item.text !== version.items[i].text || item.is_locked !== version.items[i].is_locked));

  return (
    <section className="work">
      <h2>母版简历</h2>
      <InterviewPanel token={token} version={version} jds={jds} onReviewReady={onReviewReady} />
      {(directions.length > 0 || projects.some(project => project.tech_stack.length > 0)) &&
        <p>备选方向 · {directions.length ? directions.join("、") :
          [...new Set(projects.flatMap(project => project.tech_stack))].slice(0, 5).map(tech => tech + " 相关开发").join("、")}</p>}
      {error && <p role="alert">{error}</p>}
      {projects.length > 0 && <fieldset disabled={busy}>
        <legend>纳入生成的项目</legend>
        {projects.map(project => <label key={project.id}>
          <input type="checkbox" checked={!excluded.includes(project.id)} onChange={event => {
            const checked = event.target.checked;
            setExcluded(ids => checked ? ids.filter(id => id !== project.id) : [...ids, project.id]);
          }} /> {project.name}
        </label>)}
      </fieldset>}
      <div className="actions">
        <button className="btn-confirm" disabled={busy || !!dirty} onClick={() => void run(() => persist(false))}>
          {version ? "重新生成" : "生成母版"}
        </button>
        {version && <>
          <label>历史版本 <select value={version.id} disabled={busy} onChange={event => {
            const next = history.find(row => row.id === event.target.value);
            if (next && (!dirty || window.confirm("放弃当前未保存的修改？"))) select(next);
          }}>
            {history.map(row => <option key={row.id} value={row.id}>
              [{row.resume_type === "MASTER" ? "母版" : "定制"}] {new Date(row.created_at).toLocaleString()} · {row.id.slice(0, 8)}
            </option>)}
          </select></label>
          <button className="secondary" disabled={busy} onClick={() => void run(() => download(version.id))}>下载 PDF</button>
        </>}
      </div>
      {version && <>
        <p role="status">已保存版本 PDF 共 {version.page_count} 页{version.page_count > 1 && "，已跨页"}</p>
        <form className="intake" onSubmit={event => { event.preventDefault(); void run(() => persist(true)); }}>
          {items.map((item, index) => <div className="intake" key={item.item_id}>
            <label>条目 {index + 1}
              <textarea required maxLength={24000} rows={3} value={item.text} readOnly={item.is_locked}
                onChange={event => edit(item.item_id, { text: event.target.value })} />
            </label>
            <label><input type="checkbox" checked={item.is_locked}
              disabled={busy} onChange={event => {
                const checked = event.target.checked;
                if (!checked && version.items.some(old => old.item_id === item.item_id && old.is_locked)) {
                  setUnlocked(ids => ids.includes(item.item_id) ? ids : [...ids, item.item_id]);
                }
                edit(item.item_id, { is_locked: checked });
              }} /> 锁定条目 {index + 1}</label>
            <button type="button" className="secondary" disabled={busy || item.is_locked || items.length === 1}
              onClick={() => setItems(rows => rows.filter(row => row.item_id !== item.item_id))}>移除条目</button>
          </div>)}
          <button disabled={busy || !dirty}>保存为新版本</button>
        </form>
      </>}
      <hr />
      <h3>目标岗位</h3>
      <label>公司<input value={company} onChange={event => setCompany(event.target.value)} maxLength={100} /></label>
      <label>岗位<input value={title} onChange={event => setTitle(event.target.value)} maxLength={100} /></label>
      <label>职位描述<textarea value={jdText} onChange={event => setJdText(event.target.value)} rows={5} maxLength={30000} /></label>
      <button className="btn-confirm" disabled={busy || jdText.trim().length < 30}
        onClick={() => void previewJD()}>解析职位描述</button>
      <label>或截图<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
        onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void previewJD(file); }} /></label>
      {preview && <div className="candidate-card is-project">
        <h4>核对岗位要求 · {preview.job_title}</h4>
        <label>公司<input value={preview.company_name ?? ""} onChange={event =>
          setPreview(row => row && ({ ...row, company_name: event.target.value }))} /></label>
        <label>岗位<input value={preview.job_title} onChange={event =>
          setPreview(row => row && ({ ...row, job_title: event.target.value }))} /></label>
        <label>原文<textarea rows={7} value={preview.raw_text} onChange={event =>
          setPreview(row => row && ({ ...row, raw_text: event.target.value }))} /></label>
        {(["required", "preferred", "focus"] as const).map(key => <label key={key}>
          {key === "required" ? "必需条件" : key === "preferred" ? "加分条件" : "岗位重点"}
          <textarea rows={3} value={requirementDraft[key]} onChange={event => {
            const value = event.target.value;
            setRequirementDraft(row => ({ ...row, [key]: value }));
          }} />
        </label>)}
        <button disabled={busy} onClick={() => void run(saveJD)}>确认保存岗位</button>
      </div>}
      {jds.map(jd => <article className="candidate-card" key={jd.id}>
        <h4>{jd.company_name ? jd.company_name + " · " : ""}{jd.job_title}</h4>
        <label>投递状态<select value={jd.application_status} onChange={event =>
          void run(() => updateJD(jd.id, event.target.value))}>
          {["SAVED", "APPLIED", "INTERVIEWING", "REJECTED", "OFFER"].map(status =>
            <option key={status} value={status}>{status}</option>)}
        </select></label>
        <button className="secondary" disabled={!masterId || busy || !!dirty} onClick={() => void run(() => tailor(jd))}>
          生成定制简历
        </button>
        {version?.resume_type === "TAILORED" && version.target_jd_id === jd.id && <>
          <p>匹配参考分：{version.match_score ?? 0}</p>
          {version.gaps.length > 0 && <a href="#profile-projects">去补录缺失经历</a>}
          <ul>{version.risks.map(risk => <li key={risk}>{risk}</li>)}</ul>
        </>}
      </article>)}
    </section>
  );
}
