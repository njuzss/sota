import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildResearch } from "../scripts/research-publication.js";

test("research export includes only explicitly public and validated artifacts", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sota-research-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const src = join(root, "src");
  const out = join(root, "out");
  const id = "12345678-1234-1234-1234-1234567890ab";
  const path = join(src, id + ".json");
  const report = {
    schema_version: 1,
    visibility: "public",
    job_id: id,
    title: "公开报告",
    summary: "摘要",
    body: "正文",
    published_at: "2026-12-03T01:30:00.000Z",
    sources: [{ title: "公开来源", url: "https://example.org/notice" }],
  };
  await mkdir(src);
  await writeFile(path, JSON.stringify(report));
  await buildResearch(src, out);
  const index = JSON.parse(await readFile(join(out, "index.json"), "utf8"));
  assert.deepEqual(index, {
    schema_version: 1,
    reports: [
      {
        job_id: id,
        title: report.title,
        summary: report.summary,
        published_at: report.published_at,
      },
    ],
  });
  assert.deepEqual(
    JSON.parse(await readFile(join(out, id + ".json"), "utf8")),
    report,
  );
  for (const invalid of [
    { ...report, visibility: "private" },
    { ...report, private_intent: "private" },
  ]) {
    await writeFile(path, JSON.stringify(invalid));
    await assert.rejects(
      buildResearch(src, join(root, "bad")),
      /validation failed/,
    );
  }
});
