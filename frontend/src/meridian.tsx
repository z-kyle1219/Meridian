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

type SourceType = "INTAKE" | "CHAT" | "RESUME_PDF" | "MANUAL_PROJECT";
type Evidence = { source_type: SourceType; source_id: string; item_key: string };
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
type Candidate =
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
    };

type Queue = { revision: number; candidates: Candidate[] };
type Profile = ProfileFields & {
  projects: Project[];
  revision: number;
  persona_snapshot: Record<string, unknown>;
  pending_count: number;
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
type CandidateDraft =
  | { kind: "PROFILE"; fields: ProfileDraft; expanded: boolean }
  | { kind: "PROJECT"; project: ProjectDraft };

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
  CHAT: "来自建档对话",
  RESUME_PDF: "来自简历 PDF",
  INTAKE: "来自手填资料",
  MANUAL_PROJECT: "来自手动项目",
};

async function request<T>(path: string, token: string, data?: unknown): Promise<T> {
  const response = await fetch("/api/v1/" + path, {
    method: data !== undefined ? "POST" : "GET",
    headers: {
      ...(data !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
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

function candidateToDraft(item: Candidate): CandidateDraft {
  if (item.kind === "PROJECT") {
    return { kind: "PROJECT", project: projectToDraft(item.payload) };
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

const storageKey = "meridian.token";

export default function Meridian() {
  const [token, setToken] = useState(sessionStorage.getItem(storageKey));
  const [register, setRegister] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
  const [state, setState] = useState<{ profile: Profile; queue: Queue }>();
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
    const [queue, profile] = await Promise.all([
      request<Queue>("persona/candidates", token),
      request<Profile>("persona", token),
    ]);
    setState({ profile, queue });
    setCandidateDrafts(prev => {
      const next: Record<string, CandidateDraft> = {};
      for (const item of queue.candidates) {
        next[item.id] = prev[item.id] ?? candidateToDraft(item);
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
      const response = await fetch("/api/v1/persona/intake", {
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

  function buildEditedPayload(item: Candidate): ProfileFields | ProjectFields {
    const draft = candidateDrafts[item.id] ?? candidateToDraft(item);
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
              edited_payload: buildEditedPayload(item),
            };
      await request<Profile>("persona/decisions", token, {
        revision: state.queue.revision,
        decisions: [decision],
      });
      setMessage(
        action === "REJECT"
          ? "已拒绝该条候选更新"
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
    const fresh = state.queue.candidates.filter(c => c.base_revision === state.queue.revision);
    if (!fresh.length) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const decisions = fresh.map(item => ({
        id: item.id,
        kind: item.kind,
        action: "CONFIRM" as const,
        edited_payload: buildEditedPayload(item),
      }));
      await request<Profile>("persona/decisions", token, {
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

  async function resubmitStaleCandidate(item: Candidate) {
    if (!state) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const edited = buildEditedPayload(item);
      await request<Profile>("persona/decisions", token, {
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
    state?.queue.candidates.filter(c => c.base_revision === state.queue.revision) ?? [];

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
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
                暂无待核对资料。在左侧对话、上传 PDF 简历，或在下方手动添加后，候选卡片会出现在这里。
              </p>
            ) : (
              <div className="candidate-list">
                {state.queue.candidates.map(item => {
                  const stale = item.base_revision !== state.queue.revision;
                  const draft = candidateDrafts[item.id] ?? candidateToDraft(item);
                  const sourceText = sourceLabels[item.evidence.source_type] ?? item.evidence.source_type;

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
                      ) : (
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
                      )}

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

            <div className="divider-block">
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
                  {state.profile.projects.map(project => (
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
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
