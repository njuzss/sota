import "dotenv/config";
import { join, resolve } from "node:path";
import { committedTrendingPolicy } from "./trending-policy.js";
import { buildPublication } from "../src/build-publication.js";
import { buildResearch } from "./research-publication.js";
const demo = process.argv.includes("--demo");
const source = resolve(
  demo ? "fixtures/reports" : process.env.SOURCE_DIR || "data/reports",
);
const policies =
  !demo && process.env.BUILD_COMMIT && source === resolve("data/reports")
    ? committedTrendingPolicy(process.cwd(), process.env.BUILD_COMMIT)
    : undefined;
const { result, manifest } = await buildPublication(
  source,
  "web/public/data",
  {
    demo,
    allowEmpty: !demo || process.argv.includes("--allow-empty"),
    prepareOutput: (directory) => buildResearch(demo ? "fixtures/research" : "data/research", join(directory, "research")),
  },
  policies,
);
console.log(
  JSON.stringify({
    reports: result.imported,
    days: manifest.dates.length,
    latest: manifest.latest,
    revision: manifest.revision,
    demo,
  }),
);
