import test from "node:test";
import assert from "node:assert/strict";
import { RenderzyClient } from "./renderzy-client.ts";

test("getPricing returns live USD packs and 6 models", async () => {
  const client = new RenderzyClient();
  const pricing = await client.getPricing();
  assert.equal(pricing.currency, "USD");
  assert.equal(pricing.models.length, 6);
  assert.ok(pricing.packs.length >= 4);
});

test("onLowBalance fires when paidCredits <= threshold", async () => {
  let triggeredWith = -1;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        job: {
          id: "job_test",
          modelSlug: "minimax-h3",
          modality: "video",
          status: "succeeded",
          costCredits: 5,
          createdAt: "2026-12-29T00:00:00Z"
        },
        creditsRemaining: 9,
        bonusCredits: 2,
        paidCredits: 7
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  try {
    const client = new RenderzyClient({
      apiKey: "rzy_live_dummy",
      lowBalanceThreshold: 10,
      onLowBalance: (paid) => {
        triggeredWith = paid;
      }
    });
    const res = await client.pollJobUntilDone("job_test", { initialDelayMs: 1 });
    assert.equal(res.job.status, "succeeded");
    assert.equal(triggeredWith, 7);
  } finally {
    globalThis.fetch = origFetch;
  }
});
