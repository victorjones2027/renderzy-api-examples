import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runStoryboardPipeline } from "../examples/short-video-pipeline/render-storyboard.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_SB = path.resolve(__dirname, "../examples/short-video-pipeline/sample-storyboard.json");

function startMockServer({ failShotNumber = 0 } = {}) {
  let jobCounter = 0;
  const pollCounts = new Map();

  const server = http.createServer((req, res) => {
    const auth = req.headers.authorization;
    if (auth !== "Bearer rzy_test_sb") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (req.method === "POST" && req.url === "/api/v1/generate") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body);
        jobCounter += 1;
        const jobId = `job_sb_${jobCounter}`;
        pollCounts.set(jobId, 0);
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            job: {
              id: jobId,
              modelSlug: parsed.modelSlug,
              status: "queued",
              costCredits: 5,
            },
          })
        );
      });
      return;
    }

    if (req.method === "GET" && req.url?.startsWith("/api/v1/jobs/")) {
      const jobId = req.url.slice("/api/v1/jobs/".length);
      const count = (pollCounts.get(jobId) || 0) + 1;
      pollCounts.set(jobId, count);
      const shotNum = Number(jobId.split("_").pop());
      const addr = server.address();
      const base = `http://127.0.0.1:${addr.port}`;

      if (count === 1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, job: { id: jobId, status: "running", refunded: false } }));
        return;
      }

      if (failShotNumber && shotNum === failShotNumber) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            job: {
              id: jobId,
              status: "failed",
              errorMessage: "Simulated upstream failure",
              refunded: true,
            },
          })
        );
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          job: {
            id: jobId,
            status: "succeeded",
            refunded: false,
            downloadUrl: `${base}/api/v1/media/${jobId}`,
          },
        })
      );
      return;
    }

    if (req.method === "GET" && req.url?.startsWith("/api/v1/media/")) {
      res.writeHead(200, { "Content-Type": "video/mp4" });
      res.end(Buffer.from("\x00\x00\x00\x18ftypmp42MOCK_SHOT"));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test("storyboard --dry-run estimates 3 shots = 15 credits (~$1.49 Starter / $1.71 Trial) with no API key", async () => {
  const out = await runStoryboardPipeline({
    storyboardPath: SAMPLE_SB,
    outDir: "./tmp-dry",
    apiKey: "",
    dryRun: true,
  });
  assert.equal(out.mode, "dry-run");
  assert.equal(out.shots, 3);
  assert.equal(out.estimatedCredits, 15);
  assert.equal(out.estimatedUsd.starter, 1.49);
  assert.equal(out.estimatedUsd.trial, 1.71);
  assert.match(out.ffmpegCommand, /ffmpeg -f concat -safe 0/);
});

test("storyboard end-to-end renders 3 shots, downloads MP4s, writes concat.txt, and tallies 15 cr", async () => {
  const { server, baseUrl } = await startMockServer();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rz-sb-ok-"));
  try {
    const out = await runStoryboardPipeline({
      storyboardPath: SAMPLE_SB,
      outDir: tmpDir,
      baseUrl,
      apiKey: "rzy_test_sb",
      concurrency: 2,
      delayMs: 5,
      pollIntervalMs: 5,
      maxPolls: 5,
    });
    assert.equal(out.shotsTotal, 3);
    assert.equal(out.shotsSucceeded, 3);
    assert.equal(out.shotsFailedRefunded, 0);
    assert.equal(out.totalNetCredits, 15);
    assert.equal(out.estimatedUsd.trial, 1.71);

    const concat = await fs.readFile(out.concatPath, "utf8");
    assert.match(concat, /file '01-shot-01-hook\.mp4'/);
    assert.match(concat, /file '02-shot-02-pour\.mp4'/);
    assert.match(concat, /file '03-shot-03-hero\.mp4'/);
    const stat = await fs.stat(path.join(tmpDir, "01-shot-01-hook.mp4"));
    assert.ok(stat.size > 10);
  } finally {
    server.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("storyboard accounts for auto-refunded failed shot (10 net credits instead of 15)", async () => {
  const { server, baseUrl } = await startMockServer({ failShotNumber: 2 });
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rz-sb-fail-"));
  try {
    const out = await runStoryboardPipeline({
      storyboardPath: SAMPLE_SB,
      outDir: tmpDir,
      baseUrl,
      apiKey: "rzy_test_sb",
      concurrency: 1,
      delayMs: 5,
      pollIntervalMs: 5,
      maxPolls: 5,
    });
    assert.equal(out.shotsTotal, 3);
    assert.equal(out.shotsSucceeded, 2);
    assert.equal(out.shotsFailedRefunded, 1);
    assert.equal(out.totalNetCredits, 10);
  } finally {
    server.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
