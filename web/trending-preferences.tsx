import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import {
  parsePreferences,
  projectIds,
  type TrendingPreferences,
} from "../src/trending-preferences";
import type { PublishedItem } from "../src/contracts";
import { api } from "./publication-client";

type Action =
  { method: "GET" } | { method: "PUT" | "DELETE"; id: string; name: string };
const configuredOrigin = import.meta.env.VITE_PREFERENCES_WORKER_ORIGIN;
function workerEndpoint() {
  if (!configuredOrigin) return null;
  if (!URL.canParse(configuredOrigin)) return null;
  const url = new URL(configuredOrigin);
  if (
    url.origin !== configuredOrigin ||
    (url.protocol !== "https:" &&
      !(
        import.meta.env.DEV &&
        url.hostname === "127.0.0.1" &&
        url.protocol === "http:"
      ))
  )
    return null;
  return url.origin + "/api/preferences/trending";
}
const endpoint = workerEndpoint();
type PreferencesContext = {
  data: TrendingPreferences | null;
  live: boolean;
  busy: boolean;
  signedIn: boolean;
  readError: string;
  run(action: Action): void;
  logout(): void;
};
const Context = createContext<PreferencesContext | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<TrendingPreferences | null>(null);
  const [live, setLive] = useState(false);
  const [readError, setReadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [prompt, setPrompt] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const gotLive = useRef(false);
  useEffect(() => {
    let active = true;
    api<unknown>("/api/preferences/trending")
      .then(parsePreferences)
      .then((value) => {
        if (active && !gotLive.current) setData(value);
      })
      .catch(() => {
        if (active && !gotLive.current)
          setReadError("出版快照中的黑名单读取失败。");
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (prompt) dialog.current?.showModal();
    else dialog.current?.close();
  }, [prompt]);
  async function execute(action: Action, secret: string) {
    if (!endpoint || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: action.method,
        cache: "no-store",
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(20000),
        headers: {
          Authorization: `Bearer ${secret}`,
          ...(action.method === "GET"
            ? {}
            : { "Content-Type": "application/json" }),
        },
        body:
          action.method === "GET"
            ? undefined
            : JSON.stringify({ id: action.id, name: action.name }),
      });
      if (response.status === 401) {
        setToken("");
        setPrompt(action);
        throw new Error("管理员口令无效，请重新输入。");
      }
      if (!response.ok)
        throw new Error("云端未确认操作。请同步最新状态后重试。");
      const next = parsePreferences(await response.json());
      gotLive.current = true;
      setLive(true);
      setData(next);
      setReadError("");
      setToken(secret);
      setPrompt(null);
      setNotice(
        action.method === "GET"
          ? "已同步最新黑名单。"
          : action.method === "PUT"
            ? `已将「${action.name}」加入黑名单。`
            : `已恢复推荐「${action.name}」。`,
      );
    } catch (e) {
      setError(
        e instanceof TypeError || e instanceof DOMException
          ? "无法确认云端状态，请检查连接后同步。"
          : e instanceof Error
            ? e.message
            : "操作失败，请重试。",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function run(action: Action) {
    setError("");
    setNotice("");
    if (token) void execute(action, token);
    else setPrompt(action);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const secret = String(new FormData(form).get("token") || "");
    form.reset();
    if (prompt && secret) void execute(prompt, secret);
  }
  return (
    <Context.Provider
      value={{
        data,
        live,
        busy,
        signedIn: !!token,
        readError,
        run,
        logout: () => {
          setToken("");
          setNotice("已退出管理员模式。");
        },
      }}
    >
      {children}
      <dialog
        ref={dialog}
        className="pref-dialog"
        aria-labelledby="admin-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else {
            setPrompt(null);
            setError("");
          }
        }}
      >
        <h2 id="admin-title">管理员验证</h2>
        <form onSubmit={submit}>
          <label>
            管理员口令
            <input
              type="password"
              name="token"
              autoComplete="current-password"
              required
              autoFocus
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="pref-actions">
            <button disabled={busy}>{busy ? "正在同步…" : "确认"}</button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setPrompt(null);
                setError("");
              }}
            >
              取消
            </button>
          </div>
        </form>
      </dialog>
      {!prompt && (notice || error) && (
        <div className="pref-notice">
          <span role={error ? "alert" : "status"}>{error || notice}</span>
          <button
            aria-label="关闭提示"
            onClick={() => {
              setError("");
              setNotice("");
            }}
          >
            ×
          </button>
        </div>
      )}
    </Context.Provider>
  );
}

export function ProjectAction({ item }: { item: PublishedItem }) {
  const { data, busy, run } = useContext(Context)!;
  const ids = projectIds(item);
  if (!ids.length) return null;
  const entry = data?.blocked.find((p) => ids.includes(p.id));
  if (!endpoint) return entry ? <small>已设为不再推荐</small> : null;
  return (
    <button
      className="pref-link"
      disabled={busy}
      onClick={() =>
        run({
          method: entry ? "DELETE" : "PUT",
          id: entry?.id || ids[0],
          name: entry?.name || item.title,
        })
      }
    >
      {entry ? "撤销不再推荐" : "不再推荐"}
    </button>
  );
}

export function PreferencesPage() {
  const { data, live, busy, signedIn, run, logout, readError } =
    useContext(Context)!;
  return (
    <section className="preferences">
      <header className="page-title">
        <Link to="/trending">← 热门项目</Link>
        <h1>项目黑名单</h1>
        <p>
          加入后，后续热门项目日报和 Top 3 都会跳过该项目。你可以随时恢复推荐。
        </p>
      </header>
      <div className="pref-toolbar">
        <h2>不再推荐 {data && <small>({data.blocked.length})</small>}</h2>
        <div className="pref-actions">
          {endpoint && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => run({ method: "GET" })}
            >
              {busy ? "正在同步…" : "同步最新黑名单"}
            </button>
          )}
          {signedIn && (
            <button className="pref-link" disabled={busy} onClick={logout}>
              退出管理员模式
            </button>
          )}
        </div>
      </div>
      {data && (
        <p className="settings-note">
          {live ? "已从 GitHub 同步" : "本次出版快照"}
          {data.updated_at &&
            ` · 最近变更 ${new Date(data.updated_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}（上海时间）`}
        </p>
      )}
      {!endpoint && (
        <p className="source-note">本站尚未配置偏好服务，当前仅供查看。</p>
      )}
      {readError && <p role="alert">{readError}</p>}
      {!data && !readError && <p>正在读取黑名单…</p>}
      {data?.blocked.length === 0 && <p>还没有屏蔽项目。</p>}
      <ul className="blocked-list">
        {data?.blocked.map((entry) => (
          <li key={entry.id}>
            <div>
              <strong>{entry.name}</strong>
              <code>{entry.id}</code>
            </div>
            {endpoint && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => run({ method: "DELETE", ...entry })}
              >
                恢复推荐
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
