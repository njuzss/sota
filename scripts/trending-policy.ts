import { execFileSync } from "node:child_process";
import { parsePreferences } from "../src/trending-preferences.js";

const preferencesPath = "data/preferences/trending.json";
const reportPrefix = "data/reports/trending/";

// Replay main in integration order. Each report edition keeps the policy in force
// when that edition reached main, including when both files changed in one merge.
export function committedTrendingPolicy(root: string, revision: string) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("无效的出版提交");
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }).trim();
  if (git("rev-parse", "--is-shallow-repository") !== "false")
    throw new Error("核对每期热门项目偏好需要完整 main 历史");
  const changes = git(
    "log",
    "--first-parent",
    "--reverse",
    "--root",
    "--diff-merges=first-parent",
    "--format=@%H",
    "--name-only",
    "--no-renames",
    revision,
    "--",
    preferencesPath,
    reportPrefix,
  );
  let policyCommit: string | undefined;
  const deliveries = new Map<string, string>();
  for (const block of changes.split(/^@/m).filter(Boolean)) {
    const [sha, ...paths] = block.trim().split("\n").filter(Boolean);
    if (paths.includes(preferencesPath)) policyCommit = sha;
    if (policyCommit) {
      for (const path of paths) {
        if (path.startsWith(reportPrefix))
          deliveries.set(path.slice("data/reports/".length), policyCommit);
      }
    }
  }
  const policies = new Map<string, ReadonlySet<string> | null>();
  for (const sha of new Set(deliveries.values())) {
    try {
      const prefs = parsePreferences(
        JSON.parse(git("show", `${sha}:${preferencesPath}`)),
      );
      policies.set(sha, new Set(prefs.blocked.map((entry) => entry.id)));
    } catch {
      policies.set(sha, null);
    }
  }
  return new Map(
    Array.from(deliveries, ([path, sha]) => [path, policies.get(sha)!]),
  );
}
