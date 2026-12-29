#!/usr/bin/env node
/**
 * Renderzy Multi-Shot Short-Video Storyboard Pipeline (Zero-Dependency Node 18+ ESM)
 *
 * Reads a storyboard JSON (e.g. 3 shots x 5s), estimates or renders each shot via
 * Renderzy REST API v1 with rate-safe concurrency, downloads MP4 clips locally,
 * summarizes net credits & USD cost (excluding auto-refunded failed shots), writes
 * an ffmpeg concat manifest, and prints a copy-paste ffmpeg command to stitch the short.
 *
 * Usage:
 *   # Estimate credits & USD cost without an API key:
 *   node examples/short-video-pipeline/render-storyboard.mjs --dry-run
 *
 *   # Render all shots, download MP4s, and prepare ffmpeg concat:
 *   export RENDERZY_API_KEY="rzy_live_..."
 *   node examples/short-video-pipeline/render-storyboard.mjs \
 *     --storyboard examples/short-video-pipeline/sample-storyboard.json \
 *     --out-dir ./out-short --concurrency 1 --delay-ms 1500
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_BASE_URL = "https://renderzy.com";
const TRIAL_USD_PER_CR = 3.99 / 35;    // $0.1140/cr
const STARTER_USD_PER_CR = 9.90 / 100; // $0.0990/cr
const PRO_USD_PER_CR = 49.90 / 580;    // $0.0860/cr

const CREDIT_TABLE = {
  "minimax-h3": {
    "480P-lite": { 5: 3, 8: 5 },
    "768P-lite": { 5: 5, 8: 8 },
    "768P": { 5: 9, 8: 15 },
    "2K": { 5: 15, 8: 23 },
  },
  happywan: {
    "480P": { 5: 6, 10: 12, 15: 18 },
    "720P": { 5: 11, 10: 22, 15: 33 },
    "1080P": { 5: 22, 10: 44, 15: 66 },
  },
  "wan-3-0": {
    "480P": { 5: 6, 10: 12 },
    "720P": { 5: 11, 10: 22 },
    "1080P": { 5: 22, 10: 44 },
  },
};

export function estimateShotCredits(shot) {
  const modelTable = CREDIT_TABLE[shot.modelSlug];
  if (!modelTable) return 5;
  const resTable = modelTable[shot.resolution];
  if (!resTable) return 5;
  return resTable[shot.duration] ?? Object.values(resTable)[0] ?? 5;
}

export function normalizeStoryboard(raw) {
  if (!raw || !Array.isArray(raw.shots) || raw.shots.length === 0) {
    throw new Error("Storyboard JSON must contain a non-empty 'shots' array.");
  }
  const d = raw.defaults || {};
  return {
    title: String(raw.title || "Untitled Short"),
    outputFile: String(raw.outputFile || "final-short.mp4"),
    shots: raw.shots.map((s, idx) => {
      if (!s.prompt || typeof s.prompt !== "string") {
        throw new Error(`Shot #${idx + 1} is missing a string 'prompt'.`);
      }
      const id = String(s.id || `shot-${String(idx + 1).padStart(2, "0")}`).replace(/[^a-zA-Z0-9_-]/g, "_");
      const modelSlug = String(s.modelSlug || d.modelSlug || "minimax-h3");
      const resolution = String(s.resolution || d.resolution || "768P-lite");
      const duration = Number(s.duration ?? d.duration ?? 5);
      const ratio = String(s.ratio || d.ratio || "9:16");
      const params = { resolution, duration, ratio };
      if (s.firstFrameUrl) params.firstFrameUrl = String(s.firstFrameUrl);
      return {
        index: idx + 1,
        id,
        modelSlug,
        resolution,
        duration,
        ratio,
        prompt: s.prompt.trim(),
        params,
        estimatedCredits: estimateShotCredits({ modelSlug, resolution, duration }),
      };
    }),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiJson(url, { method = "GET", apiKey, body, fetchImpl = fetch } = {}) {
  const headers = { Authorization: `Bearer ${apiKey}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetchImpl(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 402) {
      throw new Error(
        `Insufficient Renderzy credits (HTTP 402). Top up from $3.99 Trial (35 cr / 7 clips, 7-day unused refund): https://renderzy.com/pricing/#trial`
      );
    }
    throw new Error(data.error || data.message || `HTTP ${res.status} from ${url}`);
  }
  return data;
}

async function renderOneShot(shot, opts) {
  const { baseUrl, apiKey, outDir, pollIntervalMs, maxPolls, fetchImpl = fetch } = opts;
  const submit = await apiJson(`${baseUrl}/api/v1/generate`, {
    method: "POST",
    apiKey,
    body: {
      modelSlug: shot.modelSlug,
      prompt: shot.prompt,
      params: shot.params,
    },
    fetchImpl,
  });

  const jobId = submit?.job?.id;
  const chargedCredits = Number(submit?.job?.costCredits ?? shot.estimatedCredits);
  if (!jobId) {
    throw new Error(`Shot ${shot.id}: missing job.id in /api/v1/generate response.`);
  }

  let latest = submit.job;
  for (let attempt = 1; attempt <= maxPolls; attempt++) {
    if (latest.status === "succeeded" || latest.status === "failed") break;
    await sleep(pollIntervalMs);
    const poll = await apiJson(`${baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      apiKey,
      fetchImpl,
    });
    latest = poll?.job || latest;
  }

  if (latest.status !== "succeeded") {
    const refunded = Boolean(latest.refunded);
    return {
      id: shot.id,
      jobId,
      status: latest.status === "failed" ? "failed" : "timeout",
      refunded,
      netCredits: refunded ? 0 : chargedCredits,
      filePath: null,
      error: latest.errorMessage || "Render did not complete within poll cap.",
    };
  }

  const dlBase = latest.downloadUrl || `${baseUrl}/api/v1/media/${encodeURIComponent(jobId)}`;
  const dlUrl = dlBase.includes("?") ? `${dlBase}&download=1` : `${dlBase}?download=1`;
  const mediaRes = await fetchImpl(dlUrl, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!mediaRes.ok) {
    throw new Error(`Shot ${shot.id}: media download failed (HTTP ${mediaRes.status}).`);
  }
  const buf = Buffer.from(await mediaRes.arrayBuffer());
  const fileName = `${String(shot.index).padStart(2, "0")}-${shot.id}.mp4`;
  const filePath = path.join(outDir, fileName);
  await fs.writeFile(filePath, buf);

  return {
    id: shot.id,
    jobId,
    status: "succeeded",
    refunded: false,
    netCredits: chargedCredits,
    bytes: buf.length,
    fileName,
    filePath,
  };
}

export async function runStoryboardPipeline({
  storyboardPath,
  outDir = "./out-short",
  baseUrl = process.env.RENDERZY_BASE_URL || DEFAULT_BASE_URL,
  apiKey = process.env.RENDERZY_API_KEY || "",
  concurrency = 1,
  delayMs = 1500,
  pollIntervalMs = 10000,
  maxPolls = 30,
  dryRun = false,
  fetchImpl = fetch,
}) {
  const raw = JSON.parse(await fs.readFile(storyboardPath, "utf8"));
  const sb = normalizeStoryboard(raw);
  const estCredits = sb.shots.reduce((acc, s) => acc + s.estimatedCredits, 0);

  if (dryRun) {
    return {
      mode: "dry-run",
      title: sb.title,
      shots: sb.shots.length,
      estimatedCredits: estCredits,
      estimatedUsd: {
        trial: Number((estCredits * TRIAL_USD_PER_CR).toFixed(2)),
        starter: Number((estCredits * STARTER_USD_PER_CR).toFixed(2)),
        pro: Number((estCredits * PRO_USD_PER_CR).toFixed(2)),
      },
      ffmpegCommand: `ffmpeg -f concat -safe 0 -i "${path.join(outDir, "concat.txt")}" -c copy "${path.join(outDir, sb.outputFile)}"`,
    };
  }

  if (!apiKey) {
    throw new Error(
      "Missing RENDERZY_API_KEY. Create one at https://renderzy.com/account/#api-keys ($3.99 Trial = 35 cr / 7 clips, 0 monthly sub), or pass --dry-run to estimate cost."
    );
  }

  const cleanBase = baseUrl.replace(/\/+$/, "");
  await fs.mkdir(outDir, { recursive: true });

  const workerCount = Math.max(1, Math.min(Number(concurrency) || 1, 3));
  const results = new Array(sb.shots.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= sb.shots.length) return;
      if (idx > 0 && delayMs > 0) await sleep(delayMs);
      try {
        results[idx] = await renderOneShot(sb.shots[idx], {
          baseUrl: cleanBase,
          apiKey,
          outDir,
          pollIntervalMs,
          maxPolls,
          fetchImpl,
        });
      } catch (err) {
        results[idx] = {
          id: sb.shots[idx].id,
          jobId: null,
          status: "error",
          refunded: false,
          netCredits: 0,
          filePath: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const succeeded = results.filter((r) => r.status === "succeeded");
  const refundedCount = results.filter((r) => r.refunded).length;
  const totalNetCredits = results.reduce((acc, r) => acc + (r.netCredits || 0), 0);

  const concatPath = path.join(outDir, "concat.txt");
  const concatBody = succeeded.map((r) => `file '${r.fileName.replace(/'/g, "'\\''")}'`).join("\n") + (succeeded.length ? "\n" : "");
  await fs.writeFile(concatPath, concatBody, "utf8");

  const finalOut = path.join(outDir, sb.outputFile);
  const ffmpegCommand = `ffmpeg -f concat -safe 0 -i "${concatPath}" -c copy "${finalOut}"`;

  return {
    mode: "render",
    title: sb.title,
    shotsTotal: sb.shots.length,
    shotsSucceeded: succeeded.length,
    shotsFailedRefunded: refundedCount,
    totalNetCredits,
    estimatedUsd: {
      trial: Number((totalNetCredits * TRIAL_USD_PER_CR).toFixed(2)),
      starter: Number((totalNetCredits * STARTER_USD_PER_CR).toFixed(2)),
      pro: Number((totalNetCredits * PRO_USD_PER_CR).toFixed(2)),
    },
    concatPath,
    ffmpegCommand,
    results,
  };
}

function parseCliArgs(argv) {
  const thisDir = path.dirname(fileURLToPath(import.meta.url));
  const opts = {
    storyboardPath: path.join(thisDir, "sample-storyboard.json"),
    outDir: "./out-short",
    concurrency: 1,
    delayMs: 1500,
    pollIntervalMs: 10000,
    maxPolls: 30,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--storyboard" && argv[i + 1]) opts.storyboardPath = argv[++i];
    else if (a === "--out-dir" && argv[i + 1]) opts.outDir = argv[++i];
    else if (a === "--concurrency" && argv[i + 1]) opts.concurrency = Number(argv[++i]);
    else if (a === "--delay-ms" && argv[i + 1]) opts.delayMs = Number(argv[++i]);
    else if (a === "--poll-ms" && argv[i + 1]) opts.pollIntervalMs = Number(argv[++i]);
    else if (a === "--max-polls" && argv[i + 1]) opts.maxPolls = Number(argv[++i]);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  runStoryboardPipeline(opts)
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      console.log(`\nNext step (stitch clips with ffmpeg):\n  ${summary.ffmpegCommand}`);
    })
    .catch((err) => {
      console.error(`[render-storyboard] ${err.message}`);
      process.exit(1);
    });
}
