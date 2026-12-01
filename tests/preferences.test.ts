import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  projectId,
  projectIds,
  parsePreferences,
  type TrendingPreferences,
} from "../src/trending-preferences.js";
import { handleRequest } from "../worker/index.js";

const empty: TrendingPreferences = {
  schema_version: 1,
  updated_at: null,
  blocked: [],
};
const env = {
  ADMIN_TOKEN: "test-admin",
  GITHUB_TOKEN: "test-pat",
  ALLOWED_ORIGINS: "https://njuzss.github.io",
};
const path = "https://worker.example/api/preferences/trending";
function request(
  method: string,
  id?: string,
  token = env.ADMIN_TOKEN,
  origin = env.ALLOWED_ORIGINS,
) {
  return new Request(path, {
    method,
    headers: {
      Origin: origin,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: id ? JSON.stringify({ id, name: "项目一" }) : undefined,
  });
}
test("tracked preferences seed and canonical GitHub and product IDs", async () => {
  parsePreferences(
    JSON.parse(await readFile("data/preferences/trending.json", "utf8")),
  );
  for (const value of [
    "Acme/Tool.git",
    "https://GITHUB.com/ACME/Tool/releases/tag/v1?q=x#top",
    "github:acme/tool",
  ])
    assert.equal(projectId(value), "github:acme/tool");
  assert.equal(
    projectId("http://www.Example.org/Store/A/?utm_medium=x&b=2&id=tool#top"),
    "url:https://example.org/Store/A?b=2&id=tool",
  );
  assert.notEqual(
    projectId("https://store.example/app?id=1"),
    projectId("https://store.example/app?id=2"),
  );
  for (const value of [
    "Tool",
    "javascript:x",
    "https://user:pw@github.com/a/b",
    "https://github.com/topics/ai",
    "https://news.ycombinator.com/item?id=77",
  ])
    assert.equal(projectId(value), null);
  assert.deepEqual(
    projectIds({
      extra: { repo: "Acme/Tool", official_url: "https://tool.example/" },
      source_url: "https://press.example/coverage",
    }),
    ["github:acme/tool", "url:https://tool.example"],
  );
});
test("auth, exact origin, routing, preflight and canonical input precede storage access", async () => {
  const noNetwork = async () => {
    assert.fail("unexpected GitHub request");
  };
  for (const [req, status] of [
    [request("GET", undefined, "wrong"), 401],
    [request("PUT", "github:a/b", "", env.ALLOWED_ORIGINS), 401],
    [
      request("DELETE", "github:a/b", env.ADMIN_TOKEN, "https://evil.example"),
      403,
    ],
    [request("PUT", "A/B"), 400],
    [request("PUT", "url:javascript:foo"), 400],
    [request("POST"), 405],
    [new Request(path + "/other"), 404],
  ] as const)
    assert.equal((await handleRequest(req, env, noNetwork)).status, status);
  const preflight = await handleRequest(request("OPTIONS"), env, noNetwork);
  assert.equal(preflight.status, 204);
  assert.equal(
    preflight.headers.get("Access-Control-Allow-Origin"),
    env.ALLOWED_ORIGINS,
  );
  assert.equal(
    (
      await handleRequest(
        request("GET"),
        { ...env, ADMIN_TOKEN: "" },
        noNetwork,
      )
    ).status,
    503,
  );
});
const file = (data: unknown, sha = "sha") =>
  Response.json({
    sha,
    encoding: "base64",
    content: Buffer.from(JSON.stringify(data)).toString("base64"),
  });
test("Unicode block and undo are idempotent, retrying SHA conflicts preserves other devices' entries", async () => {
  let prefs = structuredClone(empty),
    version = 1,
    writes = 0;
  const other = {
    id: "github:other/device",
    name: "其他设备",
    added_at: "2026-11-30T12:00:00Z",
  };
  const transport: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, "manual");
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      "Bearer test-pat",
    );
    if (init?.method !== "PUT") {
      assert.equal(
        String(url),
        "https://api.github.com/repos/njuzss/sota/contents/data/preferences/trending.json?ref=main",
      );
      return file(prefs, String(version));
    }
    const body = JSON.parse(String(init.body));
    assert.equal(body.branch, "main");
    assert.equal(body.sha, String(version));
    version++;
    writes++;
    if (writes === 1) {
      prefs = { ...empty, updated_at: other.added_at, blocked: [other] };
      return new Response(null, { status: 409 });
    }
    prefs = parsePreferences(
      JSON.parse(Buffer.from(body.content, "base64").toString("utf8")),
    );
    return Response.json({});
  };
  for (const method of ["PUT", "PUT", "GET", "DELETE", "DELETE"]) {
    const response = await handleRequest(
      request(method, method === "GET" ? undefined : "github:a/b"),
      env,
      transport,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), prefs);
    assert.equal(prefs.blocked.length, method === "DELETE" ? 1 : 2);
    if (method === "PUT") assert.equal(prefs.blocked[1].name, "项目一");
    assert.deepEqual(prefs.blocked[0], other);
  }
  assert.equal(writes, 3);
});
test("missing, corrupt or unknown preferences are never replaced; conflicts are bounded", async () => {
  for (const bad of [
    new Response(null, { status: 404 }),
    file({}),
    file({ ...empty, schema_version: 2 }),
    file({ ...empty, blocked: ["bad"] }),
    Response.json({ encoding: "base64", sha: "sha", content: "invalid" }),
  ]) {
    const response = await handleRequest(
      request("PUT", "github:a/b"),
      env,
      async (_, init) => {
        assert.notEqual(init?.method, "PUT");
        return bad;
      },
    );
    assert.equal(response.status, 502);
  }
  let writes = 0;
  const response = await handleRequest(
    request("PUT", "github:a/b"),
    env,
    async (_, init) => {
      if (init?.method !== "PUT") return file(empty);
      writes++;
      return new Response(null, { status: 422 });
    },
  );
  assert.equal(response.status, 409);
  assert.equal(writes, 3);
});

test("publication applies the policy at delivery and isolates only the offending edition", async (t) => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { committedTrendingPolicy } =
    await import("../scripts/trending-policy.js");
  const { ReportDirectoryAdapter } = await import("../src/report-source.js");
  const root = await mkdtemp(join(tmpdir(), "sota-pref-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.test",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: root, encoding: "utf8" },
    ).trim();
  const reportRoot = join(root, "data/reports");
  await mkdir(join(reportRoot, "trending"), { recursive: true });
  await mkdir(join(root, "data/preferences"), { recursive: true });
  git("init", "-q");
  const template = JSON.parse(
    await readFile("fixtures/reports/PH_TRENDING_2026-10-03.json", "utf8"),
  );
  const id = projectIds(template.items[0])[0];
  assert.ok(id);
  const report = (day: string) =>
    writeFile(
      join(reportRoot, `trending/PH_TRENDING_${day}.json`),
      JSON.stringify({ ...template, date: day }),
    );
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "test");
  };
  await report("2026-10-03");
  commit();
  const added = "2026-10-04T12:00:00Z";
  const blocked = {
    schema_version: 1,
    updated_at: added,
    blocked: [{ id, name: "示例", added_at: added }],
  };
  const path = join(root, "data/preferences/trending.json");
  await writeFile(path, JSON.stringify(blocked));
  await report("2026-10-04");
  commit();
  await writeFile(path, JSON.stringify({ ...empty, updated_at: added }));
  await report("2026-10-05");
  commit();
  const policy = committedTrendingPolicy(root, git("rev-parse", "HEAD"));
  const adapter = new ReportDirectoryAdapter(reportRoot, new Set(), policy);
  const valid = await adapter.scan();
  assert.deepEqual(valid.map((v) => v.date).sort(), [
    "2026-10-03",
    "2026-10-05",
  ]);
  assert.deepEqual(
    adapter.errors.map((e) => e.source_id),
    ["trending/PH_TRENDING_2026-10-04.json"],
  );
  assert.ok(adapter.errors[0].error.includes(id));
});
