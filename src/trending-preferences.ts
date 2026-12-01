import type { ReportItem } from "./contracts.js";

// A null policy means that the preference file at delivery was unreadable.
export type EditionPolicies = ReadonlyMap<string, ReadonlySet<string> | null>;

export interface BlockedProject {
  id: string;
  name: string;
  added_at: string;
}
export interface TrendingPreferences {
  schema_version: 1;
  updated_at: string | null;
  blocked: BlockedProject[];
}

const reservedOwners = new Set([
  "about",
  "account",
  "apps",
  "collections",
  "contact",
  "discussions",
  "enterprise",
  "events",
  "explore",
  "features",
  "issues",
  "login",
  "marketplace",
  "new",
  "notifications",
  "orgs",
  "organizations",
  "pricing",
  "pulls",
  "search",
  "security",
  "settings",
  "site",
  "sponsors",
  "topics",
  "trending",
  "users",
]);
const discoverySites =
  /(^|\.)(news\.ycombinator\.com|reddit\.com|producthunt\.com|x\.com|twitter\.com)$/;

function repoId(path: string) {
  const match = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9._-]+)$/i.exec(
    path.replace(/\.git$/i, ""),
  );
  if (
    !match ||
    /^\.{1,2}$/.test(match[2]) ||
    reservedOwners.has(match[1].toLowerCase())
  )
    return null;
  return `github:${match[1].toLowerCase()}/${match[2].toLowerCase()}`;
}

// Keep product paths and identity-bearing queries (e.g. store IDs). Only strip tracking.
export function projectId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (!input || input.length > 1500) return null;
  if (!input.includes("://"))
    return repoId(input.replace(/^github:/i, "").replace(/\/$/, ""));
  let url: URL;
  try {
    url = new URL(input.replace(/^url:/, ""));
  } catch {
    return null;
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "github.com") {
    if (url.port) return null;
    const [, owner, repo] = url.pathname.split("/");
    return owner && repo ? repoId(`${owner}/${repo}`) : null;
  }
  if (discoverySites.test(host)) return null;
  url.protocol = "https:";
  url.hostname = host;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|gclid|fbclid|ref_src)$/i.test(key))
      url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return `url:${url.origin}${url.pathname.replace(/\/+$/, "")}${url.search}`;
}

export function projectIds(
  item: Pick<ReportItem, "extra" | "source_url">,
): string[] {
  const candidate = projectId(item.extra.repo);
  const repo = candidate?.startsWith("github:") ? candidate : null;
  const official = projectId(item.extra.official_url);
  const source = projectId(item.source_url);
  // A reporting URL is not an alias when an explicit project identity is available.
  return [
    ...new Set(
      [
        repo,
        source?.startsWith("github:") ? source : null,
        official,
        !repo && !official ? source : null,
      ].filter((id): id is string => !!id),
    ),
  ];
}

export function validName(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= 512
  );
}

function timestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export function parsePreferences(value: unknown): TrendingPreferences {
  const prefs = value as TrendingPreferences | null;
  if (
    !prefs ||
    prefs.schema_version !== 1 ||
    !Array.isArray(prefs.blocked) ||
    !(
      timestamp(prefs.updated_at) ||
      (prefs.updated_at === null && !prefs.blocked.length)
    )
  ) {
    throw new Error("热门项目偏好文件无效");
  }
  const ids = new Set<string>();
  for (const entry of prefs.blocked) {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      projectId(entry.id) !== entry.id ||
      !validName(entry.name) ||
      !(
        timestamp(entry.added_at) ||
        (typeof entry.added_at === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(entry.added_at) &&
          Number.isFinite(Date.parse(entry.added_at)))
      ) ||
      ids.has(entry.id)
    )
      throw new Error("热门项目黑名单条目无效");
    ids.add(entry.id);
  }
  return prefs;
}
