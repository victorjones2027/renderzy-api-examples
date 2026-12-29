import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { RenderzyClient, RenderzyError } from "../sdk/renderzy.ts";

function startMockApi() {
  const polls = new Map();
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/api/pricing") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ currency: "USD", packs: [{ id: "trial", priceUsd: 3.99, credits: 35 }] }));
      return;
    }

    if (req.headers.authorization !== "Bearer rzy_sdk_test") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (req.method === "GET" && req.url === "/api/v1/me") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ credits: 37, bonusCredits: 2, paidCredits: 35, hasClaimedTrial: true }));
      return;
    }

    if (req.method === "POST" && req.url === "/api/v1/generate") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw);
        if (body.prompt.includes("NO_CREDITS")) {
          res.writeHead(402, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Insufficient credits" }));
          return;
        }
        const jobId = body.prompt.includes("FAIL_ME") ? "job_sdk_fail" : "job_sdk_ok";
        polls.set(jobId, 0);
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, creditsRemaining: 30, job: { id: jobId, status: "queued", costCredits: 5 } }));
      });
      return;
    }

    if (req.method === "GET" && req.url?.startsWith("/api/v1/jobs/")) {
      const jobId = req.url.slice("/api/v1/jobs/".length);
      const count = (polls.get(jobId) || 0) + 1;
      polls.set(jobId, count);
      const addr = server.address();
      const base = `http://127.0.0.1:${addr.port}`;
      if (count === 1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, job: { id: jobId, status: "running", refunded: false } }));
        return;
      }
      if (jobId === "job_sdk_fail") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, job: { id: jobId, status: "failed", refunded: true, errorMessage: "Mock error" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          job: { id: jobId, status: "succeeded", refunded: false, downloadUrl: `${base}/api/v1/media/${jobId}` },
        })
      );
      return;
    }

    if (req.method === "GET" && req.url === "/api/v1/media/job_sdk_ok?download=1") {
      res.writeHead(200, { "Content-Type": "video/mp4" });
      res.end(Buffer.from("MOCK_MP4_BYTES"));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test("RenderzyClient TS SDK covers pricing, balance, backoff poll, download, refunded failure, and 402 links", async () => {
  const { server, baseUrl } = await startMockApi();
  try {
    const anon = new RenderzyClient({ apiKey: "", baseUrl });
    const pricing = await anon.getPricing();
    assert.equal(pricing.currency, "USD");
    await assert.rejects(() => anon.getBalance(), (e) => e instanceof RenderzyError && e.status === 401 && e.apiKeysUrl.includes("/account/#api-keys"));

    const client = new RenderzyClient({ apiKey: "rzy_sdk_test", baseUrl });
    const bal = await client.getBalance();
    assert.equal(bal.paidCredits, 35);

    const job = await client.generateAndWait(
      { modelSlug: "minimax-h3", prompt: "Sunset waves", params: { resolution: "768P-lite", duration: 5 } },
      { initialDelayMs: 5, maxDelayMs: 10, maxAttempts: 5 }
    );
    assert.equal(job.status, "succeeded");
    const bytes = await client.downloadMedia(job);
    assert.equal(Buffer.from(bytes).toString(), "MOCK_MP4_BYTES");

    await assert.rejects(
      () =>
        client.generateAndWait(
          { modelSlug: "minimax-h3", prompt: "FAIL_ME clip" },
          { initialDelayMs: 5, maxDelayMs: 10, maxAttempts: 5 }
        ),
      (e) => e instanceof RenderzyError && e.refunded === true
    );

    await assert.rejects(
      () => client.generate({ modelSlug: "minimax-h3", prompt: "NO_CREDITS clip" }),
      (e) => e instanceof RenderzyError && e.status === 402 && e.message.includes("pricing/#trial")
    );
  } finally {
    server.close();
  }
});
