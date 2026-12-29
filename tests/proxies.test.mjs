import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { POST as nextPost, GET as nextGet } from "../examples/nextjs-route-handler/route.ts";
import worker, { resetRateLimitBuckets } from "../examples/cloudflare-worker-proxy/worker.ts";

const SECRET_KEY = "rzy_live_mock_secret_never_leak";

function startMockUpstream() {
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${SECRET_KEY}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (req.method === "POST" && req.url === "/api/v1/generate") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw);
        if (body.prompt.includes("TRIGGER_402")) {
          res.writeHead(402, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Not enough credits" }));
          return;
        }
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            creditsRemaining: 30,
            job: { id: "job_proxy_1", status: "queued", costCredits: 5 },
          })
        );
      });
      return;
    }

    if (req.method === "GET" && req.url === "/api/v1/jobs/job_proxy_1") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          job: {
            id: "job_proxy_1",
            status: "failed",
            refunded: true,
            downloadUrl: null,
            errorMessage: "Simulated upstream failure",
          },
        })
      );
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

test("Next.js App Router proxy hides key, forwards POST 202 / 402, and preserves refunded:true on GET", async () => {
  const { server, baseUrl } = await startMockUpstream();
  const prevKey = process.env.RENDERZY_API_KEY;
  const prevBase = process.env.RENDERZY_BASE_URL;
  process.env.RENDERZY_API_KEY = SECRET_KEY;
  process.env.RENDERZY_BASE_URL = baseUrl;

  try {
    const rBad = await nextPost(
      new Request("http://localhost:3000/api/renderzy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelSlug: "invalid-model", prompt: "test prompt" }),
      })
    );
    assert.equal(rBad.status, 400);

    const rOk = await nextPost(
      new Request("http://localhost:3000/api/renderzy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelSlug: "minimax-h3",
          prompt: "Glass bottle orbital shot",
          params: { resolution: "768P-lite", duration: 5 },
        }),
      })
    );
    assert.equal(rOk.status, 202);
    const okText = await rOk.text();
    assert.ok(!okText.includes(SECRET_KEY));
    assert.equal(JSON.parse(okText).job.id, "job_proxy_1");

    const r402 = await nextPost(
      new Request("http://localhost:3000/api/renderzy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelSlug: "minimax-h3", prompt: "TRIGGER_402 video" }),
      })
    );
    assert.equal(r402.status, 402);
    assert.match(await r402.text(), /pricing\/#trial/);

    const rPoll = await nextGet(new Request("http://localhost:3000/api/renderzy?jobId=job_proxy_1"));
    assert.equal(rPoll.status, 200);
    const pollData = await rPoll.json();
    assert.equal(pollData.job.status, "failed");
    assert.equal(pollData.job.refunded, true);
  } finally {
    server.close();
    if (prevKey === undefined) delete process.env.RENDERZY_API_KEY;
    else process.env.RENDERZY_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.RENDERZY_BASE_URL;
    else process.env.RENDERZY_BASE_URL = prevBase;
  }
});

test("Cloudflare Worker proxy enforces CORS, rate-limit 429, hides key, and passes refunded:true", async () => {
  const { server, baseUrl } = await startMockUpstream();
  resetRateLimitBuckets();
  const env = {
    RENDERZY_API_KEY: SECRET_KEY,
    RENDERZY_BASE_URL: baseUrl,
    ALLOWED_ORIGIN: "https://app.example.com",
    RATE_LIMIT_PER_MIN: "1",
  };

  try {
    const rOpt = await worker.fetch(
      new Request("https://proxy.example.com/generate", {
        method: "OPTIONS",
        headers: { Origin: "https://app.example.com" },
      }),
      env
    );
    assert.equal(rOpt.status, 204);
    assert.equal(rOpt.headers.get("Access-Control-Allow-Origin"), "https://app.example.com");

    const r1 = await worker.fetch(
      new Request("https://proxy.example.com/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://app.example.com",
          "CF-Connecting-IP": "203.0.113.10",
        },
        body: JSON.stringify({ modelSlug: "wan-3-0", prompt: "Rain on glass cafe window" }),
      }),
      env
    );
    assert.equal(r1.status, 202);
    assert.equal(r1.headers.get("Access-Control-Allow-Origin"), "https://app.example.com");
    const r1Txt = await r1.text();
    assert.ok(!r1Txt.includes(SECRET_KEY));

    const r2 = await worker.fetch(
      new Request("https://proxy.example.com/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.10",
        },
        body: JSON.stringify({ modelSlug: "wan-3-0", prompt: "Second request hits limit" }),
      }),
      env
    );
    assert.equal(r2.status, 429);

    const rPoll = await worker.fetch(
      new Request("https://proxy.example.com/jobs/job_proxy_1", { method: "GET" }),
      env
    );
    assert.equal(rPoll.status, 200);
    const pollJson = await rPoll.json();
    assert.equal(pollJson.job.refunded, true);
  } finally {
    server.close();
  }
});
