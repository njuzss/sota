import {
  parsePreferences,
  projectId,
  validName,
  type TrendingPreferences,
} from "../src/trending-preferences.js";

interface Env {
  ADMIN_TOKEN: string;
  GITHUB_TOKEN: string;
  ALLOWED_ORIGINS: string;
}

const contents =
  "https://api.github.com/repos/njuzss/sota/contents/data/preferences/trending.json";
const path = "/api/preferences/trending";
const encoder = new TextEncoder();
class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
async function authenticated(header: string | null, token: string) {
  if (!header?.startsWith("Bearer ") || !token) return false;
  const digest = async (text: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  const [actual, expected] = await Promise.all([
    digest(header.slice(7)),
    digest(token),
  ]);
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= actual[i] ^ expected[i];
  return mismatch === 0;
}
function toBase64(value: string) {
  let bytes = "";
  for (const byte of encoder.encode(value)) bytes += String.fromCharCode(byte);
  return btoa(bytes);
}

export async function handleRequest(
  request: Request,
  env: Env,
  transport: typeof fetch = fetch,
) {
  const origin = request.headers.get("Origin");
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers });
  try {
    if (new URL(request.url).pathname !== path)
      throw new ApiError(404, "未知的资源");
    if (
      origin &&
      !(env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((x) => x.trim())
        .includes(origin)
    )
      throw new ApiError(403, "此站点无权访问");
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "GET, PUT, DELETE, OPTIONS");
      headers.set(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type",
      );
      return new Response(null, { status: 204, headers });
    }
    if (!["GET", "PUT", "DELETE"].includes(request.method))
      throw new ApiError(405, "不支持此操作");
    if (!env.ADMIN_TOKEN || !env.GITHUB_TOKEN)
      throw new ApiError(503, "管理员服务尚未配置");
    if (
      !(await authenticated(
        request.headers.get("Authorization"),
        env.ADMIN_TOKEN,
      ))
    )
      throw new ApiError(401, "管理员口令无效");
    let id = "",
      name = "";
    if (request.method !== "GET") {
      if (
        request.headers.get("Content-Type")?.split(";")[0].trim() !==
        "application/json"
      )
        throw new ApiError(415, "请求必须为 JSON");
      const input = (await request.json().catch(() => null)) as {
        id?: unknown;
        name?: unknown;
      } | null;
      if (
        typeof input?.id !== "string" ||
        projectId(input.id) !== input.id ||
        (request.method === "PUT" && !validName(input.name))
      )
        throw new ApiError(400, "项目 ID 或名称无效");
      id = input.id;
      if (validName(input.name)) name = input.name.trim();
    }
    const ghHeaders = {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "sota-preferences",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    // Re-read and reapply only the requested id on a stale blob SHA.
    for (let attempt = 0; attempt < 3; attempt++) {
      const read = await transport(contents + "?ref=main", {
        headers: ghHeaders,
        cache: "no-store",
        redirect: "manual",
      });
      if (!read.ok) throw new ApiError(502, "读取 GitHub 偏好文件失败");
      const file = (await read.json()) as {
        sha: string;
        content: string;
        encoding: string;
      };
      if (!file.sha || file.encoding !== "base64")
        throw new Error("invalid contents");
      const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
      const prefs = parsePreferences(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
      const exists = prefs.blocked.some((entry) => entry.id === id);
      if (request.method === "GET" || exists === (request.method === "PUT"))
        return reply(prefs);
      const now = new Date().toISOString();
      const next: TrendingPreferences = {
        ...prefs,
        updated_at: now,
        blocked: exists
          ? prefs.blocked.filter((entry) => entry.id !== id)
          : [...prefs.blocked, { id, name, added_at: now }],
      };
      const write = await transport(contents, {
        method: "PUT",
        redirect: "manual",
        headers: { ...ghHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Update trending project preferences",
          branch: "main",
          sha: file.sha,
          content: toBase64(JSON.stringify(next, null, 2) + "\n"),
        }),
      });
      if (write.ok) return reply(next);
      if (![409, 422].includes(write.status))
        throw new ApiError(502, "GitHub 未确认偏好写入，请同步最新状态");
    }
    throw new ApiError(409, "偏好已发生变更，请同步后重试");
  } catch (error) {
    return reply(
      {
        error:
          error instanceof ApiError
            ? error.message
            : "无法验证 GitHub 偏好数据，请同步后重试",
      },
      error instanceof ApiError ? error.status : 502,
    );
  }
}

export default {
  fetch(request: Request, env: Env) {
    return handleRequest(request, env);
  },
};
