import { useEffect, useRef, useState } from "react";
import { api } from "./publication-client";
import type { PublishedDay } from "../src/contracts";
import { Link, useSearchParams } from "react-router-dom";
import type {
  ResearchEntry,
  ResearchReport,
} from "../scripts/research-publication";

type ResearchIndex = { schema_version: 1; reports: ResearchEntry[] };
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const base = import.meta.env.BASE_URL;
const time = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeZone: "Asia/Shanghai",
});

function radarOrigin() {
  const origin = URL.parse(import.meta.env.VITE_TOPIC_RADAR_ORIGIN ?? "");
  if (!origin || origin.username || origin.password) return null;
  if (
    origin.protocol === "https:" ||
    (origin.protocol === "http:" && origin.hostname === "127.0.0.1")
  )
    return origin.origin;
  return null;
}

type Mode = "favorite" | "track" | "research";
type Seed = { title: string; url: string | null; summary: string };
type Receipt = { mode: Mode; existing: boolean; id: string };
const actionNames = {
  favorite: "收藏",
  track: "追踪后续",
  research: "研究一次",
};
const savedNames = {
  favorite: "已收藏",
  track: "已追踪",
  research: "已提交研究",
};

function ActionIcon({ mode }: { mode: Mode }) {
  const paths = {
    favorite: "M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z",
    track: "M19 6a9 9 0 1 1-5-3M16 9a5 5 0 1 1-5-2M12 12l9-9",
    research: "M9 3h6M10 3v6l-6 10q-1 2 2 2h12q3 0 2-2L14 9V3M7 14h10",
  };
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden="true"
    >
      <path d={paths[mode]} />
    </svg>
  );
}

export function ResearchActions({ title, url, summary }: Seed) {
  const origin = radarOrigin();
  const [receipt, setReceipt] = useState<Receipt>();
  const [waiting, setWaiting] = useState(false);
  const [mode, setMode] = useState<Mode>("track");
  const sheet = useRef<HTMLDialogElement>(null);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);
  if (!origin) return null;
  function send(action: Mode, intent = "") {
    if (!origin || waiting) return;
    const nonce = crypto.randomUUID();
    const seed = new URLSearchParams({
      title,
      url: url ?? "",
      summary: summary.slice(0, 1000),
      intent,
      nonce,
    });
    const href = origin + "/?action=" + action + "#" + seed;
    sheet.current?.close();
    const child = window.open(href, "_blank", "popup,width=980,height=720");
    if (!child) {
      location.assign(href);
      return;
    }
    setWaiting(true);
    let timer: number;
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== origin ||
        event.source !== child ||
        event.data?.nonce !== nonce
      )
        return;
      if (event.data.type === "sota:ready")
        child.postMessage({ type: "sota:confirm", nonce }, origin);
      if (
        event.data.type === "sota:saved" &&
        idPattern.test(event.data.id) &&
        Object.hasOwn(actionNames, event.data.mode)
      ) {
        setReceipt(event.data);
        stop.current();
      }
    };
    window.addEventListener("message", receive);
    timer = window.setInterval(() => {
      if (child.closed) stop.current();
    }, 700);
    stop.current = () => {
      clearInterval(timer);
      window.removeEventListener("message", receive);
      setWaiting(false);
    };
  }
  function launch(action: Mode) {
    if (action === "favorite") {
      send(action);
      return;
    }
    setMode(action);
    sheet.current?.showModal();
  }
  return (
    <div className="story-actions">
      {(["favorite", "research", "track"] as Mode[]).map((action) =>
        receipt?.mode === action ? (
          <a
            key={action}
            href={origin + "/?topic=" + receipt.id}
            className="captured"
          >
            <ActionIcon mode={action} />
            {savedNames[action]}
          </a>
        ) : (
          <button
            type="button"
            key={action}
            onClick={() => launch(action)}
            disabled={waiting}
          >
            <ActionIcon mode={action} />
            {actionNames[action]}
          </button>
        ),
      )}
      {waiting && <span role="status">正在连接研究室…</span>}
      {receipt && (
        <div className="receipt" role="status">
          {receipt.existing
            ? "这条线索已保存，可打开修改关注方式。"
            : "已保存到我的研究室。"}{" "}
          <a href={origin + "/?topic=" + receipt.id}>查看话题</a>
        </div>
      )}
      <dialog
        ref={sheet}
        className="story-dialog"
        aria-label={actionNames[mode]}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(
              mode,
              String(new FormData(e.currentTarget).get("question") || ""),
            );
          }}
        >
          <h2>{actionNames[mode]}</h2>
          <p>{title}</p>
          <label>
            你想知道什么？
            <textarea
              name="question"
              maxLength={2000}
              rows={3}
              placeholder={
                mode === "track"
                  ? "例如，有没有正式结论或新的独立证据？"
                  : "例如，有哪些实际用法，需要什么授权？"
              }
            />
          </label>
          <small>
            {mode === "track"
              ? "保存到研究室，方便持续比较后续证据。"
              : "保存到待研究清单，完成一轮查证后自动暂停。"}
          </small>
          <footer>
            <button
              type="button"
              className="secondary"
              onClick={() => sheet.current?.close()}
            >
              取消
            </button>
            <button type="submit">
              {mode === "track" ? "加入追踪" : "保存研究问题"}
            </button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}

function Discover() {
  const [day, setDay] = useState<PublishedDay>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<PublishedDay>("/api/day/latest", { signal: controller.signal })
      .then(setDay)
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  if (error)
    return (
      <p>
        当前没有可读的日报，<Link to="/archive">前往合订本</Link>。
      </p>
    );
  if (!day) return <p role="status">正在读取本期线索…</p>;
  const items = [
    ...(day.reports.frontier?.items ?? []).slice(0, 2),
    ...(day.reports.trending?.items ?? []).slice(0, 2),
  ];
  if (!items.length)
    return (
      <p>
        <Link to="/archive">从合订本选择关注的话题</Link>
      </p>
    );
  return (
    <section className="research-leads">
      <div className="leads-head">
        <h2>本期线索</h2>
        <Link to={"/day/" + day.date}>读整期 · {day.date}</Link>
      </div>
      <div className="lead-grid">
        {items.map((item) => (
          <article key={item.id}>
            <span>{item.category}</span>
            <h3>
              <Link to={"/day/" + day.date + "#item-" + item.id}>
                {item.title}
              </Link>
            </h3>
            <p>{item.summary}</p>
            {!day.demo && (
              <ResearchActions
                title={item.title}
                url={item.source_url}
                summary={item.summary}
              />
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
export function ResearchPage() {
  const [params] = useSearchParams();
  const id = params.get("id");
  const [loaded, setLoaded] = useState<{
    id: string | null;
    data: ResearchIndex | ResearchReport | null;
    error: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    if (id !== null && !idPattern.test(id)) {
      setLoaded({ id, data: null, error: "报告地址格式错误。" });
      return;
    }
    fetch(base + "data/research/" + (id ?? "index") + ".json", {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("研究报告暂不可用。");
        const data = (await response.json()) as ResearchIndex | ResearchReport;
        if (
          data.schema_version !== 1 ||
          (id === null
            ? !("reports" in data)
            : !("body" in data) || data.job_id !== id)
        ) {
          throw new Error("报告数据格式错误。");
        }
        return data;
      })
      .then((data) => setLoaded({ id, data, error: "" }))
      .catch((error: Error) => {
        if (error.name !== "AbortError")
          setLoaded({ id, data: null, error: error.message });
      });
    return () => controller.abort();
  }, [id]);
  const origin = radarOrigin();
  const active = loaded?.id === id ? loaded : null;
  const data = active?.data;
  return (
    <section className="research-page">
      {id ? (
        <Link className="research-back" to="/research">
          全部研究报告
        </Link>
      ) : (
        <header className="research-intro">
          <div>
            <h1>话题研究</h1>
            <p>从本期线索开始，或回到研究室查看你关注的后续。</p>
          </div>
          {origin && (
            <a className="research-home" rel="noreferrer" href={origin}>
              我的研究室
            </a>
          )}
        </header>
      )}
      {!active && <p role="status">正在读取研究报告…</p>}
      {active?.error && <p role="alert">{active.error}</p>}
      {data && "reports" in data && (
        <>
          {data.reports.length > 0 && (
            <>
              <h2>公开报告</h2>
              <ul className="research-list">
                {data.reports.map((report) => (
                  <li key={report.job_id}>
                    <time dateTime={report.published_at}>
                      {time.format(new Date(report.published_at))}
                    </time>
                    <h3>
                      <Link to={"/research/?id=" + report.job_id}>
                        {report.title}
                      </Link>
                    </h3>
                    <p>{report.summary}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
          <Discover />
        </>
      )}
      {data && "body" in data && (
        <article className="research-report">
          <time dateTime={data.published_at}>
            {time.format(new Date(data.published_at))}
          </time>
          <h1>{data.title}</h1>
          <p className="lead-summary">{data.summary}</p>
          <div className="research-body">{data.body}</div>
          <h2>证据来源</h2>
          <ol>
            {data.sources.map((source, index) => (
              <li key={source.url + index}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title}
                </a>
              </li>
            ))}
          </ol>
          <ResearchActions
            title={data.title}
            url={location.href}
            summary={data.summary}
          />
        </article>
      )}
    </section>
  );
}
