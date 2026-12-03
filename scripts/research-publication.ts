import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export type ResearchEntry = {
  job_id: string;
  title: string;
  summary: string;
  published_at: string;
};
export type ResearchReport = ResearchEntry & {
  schema_version: 1;
  visibility: "public";
  body: string;
  sources: Array<{ title: string; url: string }>;
};

function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new Error("Invalid public research fields");
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit)
    throw new Error("Invalid public research text");
  return value.trim();
}

function validate(input: unknown, id: string): ResearchReport {
  const report = record(input, [
    "schema_version",
    "visibility",
    "job_id",
    "title",
    "summary",
    "body",
    "published_at",
    "sources",
  ]);
  if (
    report.schema_version !== 1 ||
    report.visibility !== "public" ||
    report.job_id !== id
  ) {
    throw new Error(
      "Research report needs public visibility and a matching ID",
    );
  }
  const published_at = text(report.published_at, 24);
  const date = new Date(published_at);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== published_at)
    throw new Error("Expected UTC ISO date");
  if (
    !Array.isArray(report.sources) ||
    !report.sources.length ||
    report.sources.length > 16
  )
    throw new Error("Expected 1 to 16 sources");
  return {
    schema_version: 1,
    visibility: "public",
    job_id: id,
    published_at,
    title: text(report.title, 240),
    summary: text(report.summary, 2000),
    body: text(report.body, 16000),
    sources: report.sources.map((source: unknown) => {
      const data = record(source, ["title", "url"]);
      const url = URL.parse(text(data.url, 2048));
      if (
        !url ||
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        throw new Error("Invalid source URL");
      return { title: text(data.title, 300), url: url.href };
    }),
  };
}

export async function buildResearch(source: string, destination: string) {
  const files = await readdir(source, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const reports = [];
  for (const file of files) {
    if (!file.name.endsWith(".json")) continue;
    const id = file.name.slice(0, -5);
    if (!file.isFile() || !idPattern.test(id))
      throw new Error("Invalid research report path");
    try {
      reports.push(
        validate(
          JSON.parse(await readFile(join(source, file.name), "utf8")),
          id,
        ),
      );
    } catch (error) {
      throw new Error("Research report validation failed in " + file.name, {
        cause: error,
      });
    }
  }
  reports.sort(
    (a, b) =>
      b.published_at.localeCompare(a.published_at) ||
      a.job_id.localeCompare(b.job_id),
  );
  await mkdir(destination, { recursive: true });
  for (const report of reports) {
    await writeFile(
      join(destination, report.job_id + ".json"),
      JSON.stringify(report) + "\n",
    );
  }
  const index = reports.map(({ job_id, title, summary, published_at }) => ({
    job_id,
    title,
    summary,
    published_at,
  }));
  await writeFile(
    join(destination, "index.json"),
    JSON.stringify({ schema_version: 1, reports: index }) + "\n",
  );
}
