/**
 * Zero-dependency Node.js 18+ client for the Renderzy REST API v1.
 * Docs:    https://renderzy.com/docs/
 * Pricing: https://renderzy.com/api/pricing
 */

const BASE_URL = "https://renderzy.com";

export async function fetchPricing() {
  const res = await fetch(`${BASE_URL}/api/pricing`, {
    headers: { Accept: "application/json", "User-Agent": "renderzy-api-examples/1.0" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function generateAndWait({
  modelSlug = "minimax-h3",
  prompt,
  params = {},
  apiKey = process.env.RENDERZY_API_KEY,
  pollIntervalMs = 5000,
  timeoutMs = 300000,
}) {
  if (!apiKey) {
    throw new Error("Set RENDERZY_API_KEY first (https://renderzy.com/account/#api-keys)");
  }
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
    "User-Agent": "renderzy-api-examples/1.0",
  };
  const createRes = await fetch(`${BASE_URL}/api/v1/generate`, {
    method: "POST",
    headers,
    body: JSON.stringify({ modelSlug, prompt, params }),
  });
  const created = await createRes.json();
  if (!createRes.ok) throw new Error(JSON.stringify(created));

  const job = created.job || created;
  const jobId = job.id || created.jobId || created.id;
  if (!jobId || ["succeeded", "failed"].includes(job.status)) return created;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const pollRes = await fetch(`${BASE_URL}/api/v1/jobs/${jobId}`, { headers });
    const polled = await pollRes.json();
    const pjob = polled.job || polled;
    if (["completed", "succeeded", "failed", "error"].includes(pjob.status)) {
      return polled;
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
  throw new Error(`Job ${jobId} timed out`);
}

if (process.argv.includes("--pricing")) {
  const pricing = await fetchPricing();
  console.log(
    JSON.stringify(
      {
        currency: pricing.currency,
        models: pricing.models.map((m) => ({
          slug: m.slug,
          modality: m.modality,
          baseCredits: m.baseCredits,
        })),
      },
      null,
      2
    )
  );
}
