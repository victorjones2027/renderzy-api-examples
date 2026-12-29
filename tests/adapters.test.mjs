import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRenderzyVideoTool } from "../adapters/vercel-ai-sdk-tool.ts";
import { runBatch } from "../adapters/cli-batch-render.mjs";

function startMockServer() {
  let okPolls = 0;
  const server = http.createServer((req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };

    if (req.method === "POST" && req.url === "/api/v1/generate") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}");
        if (parsed.prompt === "fail_me") {
          return send(202, { job: { id: "job_fail", status: "queued" } });
        }
        if (parsed.prompt === "no_credits") {
          return send(402, { error: "Insufficient paid credits" });
        }
        return send(202, { job: { id: "job_ok", status: "queued" } });
      });
      return;
    }

    if (req.method === "GET" && req.url === "/api/v1/jobs/job_ok") {
      okPolls += 1;
      if (okPolls === 1) {
        return send(200, { job: { id: "job_ok", status: "running" } });
      }
      return send(200, {
        job: {
          id: "job_ok",
          status: "succeeded",
          costCredits: 5,
          refunded: false,
          creditsRemaining: 30,
          downloadUrl: "https://renderzy.com/api/v1/media/job_ok",
        },
      });
    }

    if (req.method === "GET" && req.url === "/api/v1/jobs/job_fail") {
      return send(200, {
        job: {
          id: "job_fail",
          status: "failed",
          costCredits: 6,
          refunded: true,
          creditsRemaining: 35,
          errorMessage: "Upstream render failed",
        },
      });
    }

    send(404, { error: "Not found" });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test("Vercel AI SDK tool & CLI batch renderer mock E2E", async () => {
  const mock = await startMockServer();
  try {
    // 1. Missing API key guide
    const noKeyTool = createRenderzyVideoTool({ apiKey: "", baseUrl: mock.baseUrl, pollIntervalMs: 10 });
    const missing = await noKeyTool.execute({ modelSlug: "minimax-h3", prompt: "sunset drone" });
    assert.equal(missing.ok, false);
    assert.equal(missing.status, "missing_api_key");
    assert.match(missing.error, /https:\/\/renderzy\.com\/account\/#api-keys/);
    assert.match(missing.error, /\$3\.99/);

    // 2. Vercel tool async poll -> succeeded + 402 hint
    const tool = createRenderzyVideoTool({ apiKey: "rzy_mock", baseUrl: mock.baseUrl, pollIntervalMs: 10 });
    const ok = await tool.execute({ modelSlug: "minimax-h3", prompt: "neon rain street" });
    assert.equal(ok.ok, true);
    assert.equal(ok.status, "succeeded");
    assert.match(ok.downloadUrl, /\?download=1$/);

    const low = await tool.execute({ modelSlug: "minimax-h3", prompt: "no_credits" });
    assert.equal(low.ok, false);
    assert.equal(low.status, "http_402");
    assert.match(low.error, /https:\/\/renderzy\.com\/pricing\/#trial/);

    // 3. Batch CLI renderer with 1 success (5 cr) + 1 auto-refunded failure (0 net cr)
    const batch = await runBatch(
      [
        { id: "c1", modelSlug: "minimax-h3", prompt: "batch clip one" },
        { id: "c2", modelSlug: "wan-3-0", prompt: "fail_me" },
      ],
      { apiKey: "rzy_mock", baseUrl: mock.baseUrl, pollMs: 10, maxPolls: 5, concurrency: 2 }
    );
    assert.equal(batch.summary.total, 2);
    assert.equal(batch.summary.succeeded, 1);
    assert.equal(batch.summary.failed, 1);
    assert.equal(batch.summary.refundedCount, 1);
    assert.equal(batch.summary.netCreditsSpent, 5);
  } finally {
    await mock.close();
  }
});
