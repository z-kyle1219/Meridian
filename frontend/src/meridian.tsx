import { useEffect, useState, type FormEvent } from "react";
import "./meridian.css";

const labels = {
  school: "学校", major: "专业", grade: "年级", city: "期望城市",
  github_url: "GitHub 主页", target_directions: "意向方向", campus_experiences: "校园经历",
};
type Key = keyof typeof labels;
const keys = Object.keys(labels) as Key[];
type Fields = Partial<Record<Key, string | string[] | null>>;
type Candidate = { id: string; base_revision: number; payload: Fields };
type Queue = { revision: number; candidates: Candidate[] };
type Profile = Fields & { revision: number };

async function request<T>(path: string, token: string, data?: unknown): Promise<T> {
  const response = await fetch("/api/v1/" + path, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && {Authorization: "Bearer " + token}) },
    body: JSON.stringify(data),
  });
  const body = await response.json();
  if (!response.ok) {
    const error = typeof body.detail === "string" ? body.detail : body.message;
    throw new Error(error || "请检查邮箱、网址和字段长度");
  }
  return body;
}

function values(form: HTMLFormElement) {
  const data = new FormData(form);
  const fields: Fields = {};
  for (const key of keys) {
    const value = String(data.get(key) ?? "").trim();
    if (!value) continue;
    if (key === "target_directions" || key === "campus_experiences") {
      const parts = value.split(key === "target_directions" ? /[,，、\n]/ : /\n/);
      fields[key] = parts.map(part => part.trim()).filter(Boolean);
    } else fields[key] = value;
  }
  return fields;
}

function Inputs({ fields }: { fields?: Fields }) {
  return <div className="form-grid">{keys.filter(key => !fields || key in fields).map(key => {
    const value = fields?.[key];
    const props = {name: key, required: !!fields, defaultValue: Array.isArray(value) ? value.join("\n") : value ?? ""};
    return <label key={key}>{labels[key]}
      {key === "target_directions" || key === "campus_experiences"
        ? <textarea {...props} rows={3} placeholder="每项一行" />
        : <input {...props} maxLength={key === "city" ? 32 : key === "github_url" ? 2083 : 64}
                 type={key === "github_url" ? "url" : "text"} />}
    </label>;
  })}</div>;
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
      const result = await request<{access_token: string}>(register ? "auth/register" : "auth/login", "",
        {email: data.get("email"), password: data.get("password")});
      sessionStorage.setItem(storageKey, result.access_token);
      setToken(result.access_token);
      setError("");
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  }

  function logout() {
    sessionStorage.removeItem(storageKey);
    setToken(null);
    setRegister(false);
  }

  return <main id="main" className="meridian">
    <header><h1>Meridian</h1>{token && <button className="plain" onClick={logout}>退出登录</button>}</header>
    {token ? <Workspace token={token} onboarding={register} /> :
      <form className="auth" onSubmit={authenticate}>
        <h2>{register ? "创建求职档案" : "登录工作台"}</h2>
        <label>邮箱<input name="email" type="email" autoComplete="email" required maxLength={120}/></label>
        <label>密码<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"}
          minLength={register ? 10 : 1} placeholder={register ? "至少 10 个字符" : ""} maxLength={128} required/></label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{register ? "注册" : "登录"}</button>
        <button disabled={busy} type="button" className="plain" onClick={() => {setRegister(!register); setError("");}}>
          {register ? "已有账号，登录" : "创建新账号"}
        </button>
      </form>}
  </main>;
}

function Workspace({token, onboarding}: {token: string; onboarding: boolean}) {
  const [state, setState] = useState<{profile: Profile; queue: Queue}>();
  const [editing, setEditing] = useState(onboarding);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function refresh() {
    const queue = await request<Queue>("persona/candidates", token);
    const profile = await request<Profile>("persona", token);
    setState({profile, queue});
  }

  useEffect(() => { refresh().catch(err => setError(String(err))); }, [token]);

  async function submit(fields: Fields, item?: Candidate, reject = false) {
    if (!reject && !Object.keys(fields).length) {
      setError("请填写至少一项资料");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (item) {
        const decision = {id: item.id, kind: "PROFILE", action: reject ? "REJECT" : "CONFIRM",
          edited_payload: reject ? undefined : fields};
        await request("persona/decisions", token, {revision: state?.queue.revision, decisions: [decision]});
        setMessage(reject ? "已拒绝该条更新" : "档案已更新");
      } else {
        await request("persona/intake", token, fields);
        setEditing(false);
        setMessage("请核对本次填写的资料");
      }
    } catch (err) { setError(String(err)); }
    finally {
      await refresh().catch(err => setError(String(err)));
      setBusy(false);
    }
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    {state && <div className="columns">
      <section className="work">
        <div className="section-head"><h2>求职工作台</h2>
          {!editing && <button onClick={() => setEditing(true)}>补充资料</button>}</div>
        <div className="profile-grid">{keys.map(key => {
          const value = state.profile[key];
          return <div key={key}><span>{labels[key]}</span>
            <strong>{(Array.isArray(value) ? value.join("、") : value) || "未填写"}</strong></div>;
        })}</div>
      </section>
      <section className="work">
        {editing && <form className="intake" onSubmit={event => {event.preventDefault(); submit(values(event.currentTarget));}}>
          <div className="section-head"><h2>填写基础资料</h2>
            <button disabled={busy} className="plain" type="button" onClick={() => setEditing(false)}>先跳过</button></div>
          <Inputs/><button disabled={busy}>提交待核对资料</button>
        </form>}
        <h2>待核对更新 · {state.queue.candidates.length}</h2>
        {!editing && !state.queue.candidates.length && <p>暂无待核对资料</p>}
        {state.queue.candidates.map(item => {
          const stale = item.base_revision !== state.queue.revision;
          return <form key={item.id} className="candidate" onSubmit={event => {
            event.preventDefault();
            submit(values(event.currentTarget), stale ? undefined : item);
          }}>
            {stale && <p>档案已更新。请重新提交，核对后可拒绝旧记录。</p>}
            <Inputs fields={item.payload}/>
            <div className="actions"><button disabled={busy}>{stale ? "重新提交" : "确认更新"}</button>
              <button type="button" className="secondary" disabled={busy}
                onClick={() => submit({}, item, true)}>拒绝</button></div>
          </form>;
        })}
      </section>
    </div>}
  </>;
}
