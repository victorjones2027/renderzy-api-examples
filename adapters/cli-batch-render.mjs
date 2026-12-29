#!/usr/bin/env node
/**
 * Zero-dependency JSONL batch video/image renderer for agencies and creators.
 *
 * Reads a JSONL file where each line is:
 *   {"id":"clip-1","modelSlug":"minimax-h3","prompt":"...","params":{"resolution":"768P-lite","duration":5}}
 *
 * Usage:
 *   node adapters/cli-batch-render.mjs --input jobs.jsonl --output results.jsonl --concurrency 2
 *
 * Docs: https://renderzy.com/docs/
 * API Keys: https://renderzy.com/account/#api-keys ($3.99 Trial = 7 MiniMax H3 clips)
 */

import fs from "node:fs";
import path from "node:path";

const DEFAULT_BASE_URL = "https://renderzy.com";
const MISSING_KEY_MSG =
  "RENDERZY_API_KEY is not set. Create a key at https://renderzy.com/account/#api-keys " +
  "(one-time packs from $3.99 = 7 MiniMax H3 clips at https://renderzy.com/pricing/#trial; " +
  "no subscription, 7-day unused refund, 100 percent auto-refund on failed renders).";

export function parseArgs(argv) {
  const opts = {
    input: "",
    output: "",
    concurrency: 2,
    pollMs: 5000,
    maxPolls: 40,
    baseUrl: process.env.RENDERZY_BASE_URL || DEFAULT_BASE_URL,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--input" && argv[i + 1]) opts.input = argv[++i];
    else if (arg === "--output" && argv[i + 1]) opts.output = argv[++i];
    else if (arg === "--concurrency" && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]) || 2);
    else if (arg === "--poll-ms" && argv[i + 1]) opts.pollMs = Math.max(10, Number(argv[++i]) || 5000);
    else if (arg === "--max-polls" && argv[i + 1]) opts.maxPolls = Math.max(1, Number(argv[++i]) || 40);
    else if (arg === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (arg === "--dry-run") opts.dryRun = true;
  }
  opts.baseUrl = opts.baseUrl.replace(/\/+$/, "");
  return opts;
}

export async function runSingleJob(item, { apiKey, baseUrl, pollMs, maxPolls }) {
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const startRes = await fetch(`${baseUrl}/api/v1/generate`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      modelSlug: item.modelSlug,
      prompt: item.prompt,
      params: item.params || {},
    }),
  });
  const startData = await startRes.json().catch(() => ({}));
  if (!startRes.ok) {
    return {
      clientId: item.id || null,
      modelSlug: item.modelSlug,
      ok: false,
      status: `http_${startRes.status}`,
      creditsCharged: 0,
      refunded: startData?.code === "UPSTREAM_FAILED_REFUNDED",
      error: startData?.error || startData?.message || "Generate failed",
    };
  }

  let job = startData.job || startData;
  let polls = 0;
  while ((job.status === "queued" || job.status === "running") && polls < maxPolls) {
    polls += 1;
    await new Promise((r) => setTimeout(r, pollMs));
    const pollRes = await fetch(`${baseUrl}/api/v1/jobs/${encodeURIComponent(job.id)}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    const pollData = await pollRes.json().catch(() => ({}));
    if (!pollRes.ok) {
      return {
        clientId: item.id || null,
        jobId: job.id,
        modelSlug: item.modelSlug,
        ok: false,
        status: `poll_http_${pollRes.status}`,
        creditsCharged: 0,
        refunded: false,
        error: pollData?.error || "Poll failed",
      };
    }
    job = pollData.job || pollData;
  }

  const succeeded = job.status === "succeeded";
  const refunded = Boolean(job.refunded);
  const creditsCharged = succeeded ? Number(job.costCredits || 0) : refunded ? 0 : Number(job.costCredits || 0);

  return {
    clientId: item.id || null,
    jobId: job.id,
    modelSlug: item.modelSlug,
    ok: succeeded,
    status: job.status || "timeout",
    creditsCharged,
    refunded,
    creditsRemaining: job.creditsRemaining ?? null,
    downloadUrl: succeeded && job.downloadUrl ? `${job.downloadUrl}?download=1` : null,
    error: succeeded ? null : job.errorMessage || "Render failed or timed out",
  };
}

export async function runBatch(items, opts) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await runSingleJob(items[idx], opts);
    }
  }

  const workerCount = Math.min(opts.concurrency, Math.max(1, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const summary = {
    total: results.length,
    succeeded: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    refundedCount: results.filter((r) => r.refunded).length,
    netCreditsSpent: results.reduce((acc, r) => acc + (r.creditsCharged || 0), 0),
    estStarterUsd: Number((results.reduce((acc, r) => acc + (r.creditsCharged || 0), 0) * 0.099).toFixed(3)),
    estProUsd: Number((results.reduce((acc, r) => acc + (r.creditsCharged || 0), 0) * 0.086).toFixed(3)),
  };

  return { results, summary };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.input) {
    console.error("Usage: node adapters/cli-batch-render.mjs --input jobs.jsonl [--output results.jsonl] [--concurrency 2] [--dry-run]");
    process.exit(1);
  }
  const rawLines = fs
    .readFileSync(path.resolve(opts.input), "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const items = rawLines.map((line, i) => {
    const obj = JSON.parse(line);
    if (!obj.modelSlug || !obj.prompt) {
      throw new Error(`Line ${i + 1}: modelSlug and prompt are required`);
    }
    return obj;
  });

  if (opts.dryRun) {
    console.log(JSON.stringify({ dryRun: true, count: items.length, models: items.map((x) => x.modelSlug) }, null, 2));
    return;
  }

  const apiKey = (process.env.RENDERZY_API_KEY || "").trim();
  if (!apiKey) {
    console.error(MISSING_KEY_MSG);
    process.exit(2);
  }

  const { results, summary } = await runBatch(items, {
    apiKey,
    baseUrl: opts.baseUrl,
    pollMs: opts.pollMs,
    maxPolls: opts.maxPolls,
    concurrency: opts.concurrency,
  });

  if (opts.output) {
    fs.writeFileSync(
      path.resolve(opts.output),
      results.map((r) => JSON.stringify(r)).join("\n") + "\n",
      "utf8"
    );
  }
  console.log(JSON.stringify({ summary, results }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
