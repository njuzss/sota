import { useEffect, useState } from "react";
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

export function ResearchActions({
  title,
  url,
  summary,
}: {
  title: string;
  url: string | null;
  summary: string;
}) {
  const origin = radarOrigin();
  if (!origin) return null;
  const seed = new URLSearchParams({
    title,
    url: url ?? "",
    summary: summary.slice(0, 1000),
  });
  const actions = { favorite: "收藏", research: "研究一次", track: "追踪后续" };
  return (
    <span className="research-actions">
      {Object.entries(actions).map(([action, label]) => (
        <a
          key={action}
          href={origin + "/?action=" + action + "#" + seed.toString()}
          rel="noreferrer"
        >
          {label}
        </a>
      ))}
    </span>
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
      <header>
        <h1>{data && "body" in data ? data.title : "话题研究"}</h1>
        {id && <Link to="/research">查看全部报告</Link>}
        {origin && (
          <a href={origin} rel="noreferrer">
            管理我的关注 ↗
          </a>
        )}
      </header>
      {!active && <p role="status">正在读取研究报告…</p>}
      {active?.error && <p role="alert">{active.error}</p>}
      {data &&
        "reports" in data &&
        (data.reports.length ? (
          <ul className="research-list">
            {data.reports.map((report) => (
              <li key={report.job_id}>
                <time dateTime={report.published_at}>
                  {time.format(new Date(report.published_at))}
                </time>
                <h2>
                  <Link to={"/research/?id=" + report.job_id}>
                    {report.title}
                  </Link>
                </h2>
                <p>{report.summary}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p>暂无已发布的研究报告。</p>
        ))}
      {data && "body" in data && (
        <article className="research-report">
          <time dateTime={data.published_at}>
            {time.format(new Date(data.published_at))}
          </time>
          <p>{data.summary}</p>
          <div className="research-body">{data.body}</div>
          <h2>证据来源</h2>
          <ul>
            {data.sources.map((source, index) => (
              <li key={source.url + index}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title}
                </a>
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}
