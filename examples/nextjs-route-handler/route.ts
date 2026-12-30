/**
 * Next.js App Router Server-Side Proxy for Renderzy REST API v1
 *
 * Drop into: app/api/renderzy/route.ts
 * Keeps RENDERZY_API_KEY strictly on the server (never exposed to browser JS).
 *
 * Env vars:
 *   RENDERZY_API_KEY="rzy_live_..."   (create at https://renderzy.com/account/#api-keys)
 *   RENDERZY_BASE_URL="https://renderzy.com" (optional)
 *
 * Routes:
 *   POST /api/renderzy              -> Proxies POST /api/v1/generate (sync 200 images / async 202 videos)
 *   GET  /api/renderzy?jobId=job_.. -> Proxies GET /api/v1/jobs/:id (returns status, refunded, downloadUrl)
 */

const ALLOWED_MODELS = new Set([
  "minimax-h3",
  "happywan",
  "wan-3-0",
  "qwen-image-2-1",
  "seedream-5-5",
  "minimax-h3-image",
]);

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function getConfig() {
  const apiKey = (process.env.RENDERZY_API_KEY || "").trim();
  const baseUrl = (process.env.RENDERZY_BASE_URL || "https://renderzy.com").replace(/\/+$/, "");
  return { apiKey, baseUrl };
}

export async function POST(request: Request): Promise<Response> {
  const { apiKey, baseUrl } = getConfig();
  if (!apiKey) {
    return json(
      {
        error: "Server is missing RENDERZY_API_KEY.",
        setupUrl: "https://renderzy.com/account/#api-keys",
      },
      500
    );
  }

  let body: { modelSlug?: string; prompt?: string; params?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON request body." }, 400);
  }

  const modelSlug = String(body.modelSlug || "").trim();
  const prompt = String(body.prompt || "").trim();
  if (!ALLOWED_MODELS.has(modelSlug)) {
    return json({ error: "Unsupported modelSlug.", allowedModels: Array.from(ALLOWED_MODELS) }, 400);
  }
  if (prompt.length < 3 || prompt.length > 10000) {
    return json({ error: "Prompt must be between 3 and 10,000 characters (exact cap enforced per model)." }, 400);
  }

  const upstream = await fetch(`${baseUrl}/api/v1/generate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      modelSlug,
      prompt,
      params: body.params && typeof body.params === "object" ? body.params : {},
    }),
  });

  const data = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
  if (upstream.status === 402) {
    return json(
      {
        error: data.error || "Insufficient Renderzy credits.",
        pricingUrl: "https://renderzy.com/pricing/#trial",
        hint: "One-time non-expiring packs start at $3.99 (35 credits = 7 MiniMax H3 clips; 7-day unused refund).",
      },
      402
    );
  }

  return json(data, upstream.status);
}

export async function GET(request: Request): Promise<Response> {
  const { apiKey, baseUrl } = getConfig();
  if (!apiKey) {
    return json({ error: "Server is missing RENDERZY_API_KEY." }, 500);
  }

  const url = new URL(request.url);
  const jobId = (url.searchParams.get("jobId") || "").trim();
  if (!jobId || !/^[a-zA-Z0-9_-]{3,80}$/.test(jobId)) {
    return json({ error: "Valid jobId query parameter is required." }, 400);
  }

  const upstream = await fetch(`${baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });

  const data = (await upstream.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: {
      id?: string;
      status?: string;
      refunded?: boolean;
      downloadUrl?: string | null;
      errorMessage?: string | null;
    };
    error?: string;
  };

  if (!upstream.ok) {
    return json({ error: data.error || `Upstream poll failed (HTTP ${upstream.status}).` }, upstream.status);
  }

  return json(
    {
      ok: Boolean(data.ok ?? true),
      job: {
        id: data.job?.id || jobId,
        status: data.job?.status || "queued",
        refunded: Boolean(data.job?.refunded),
        downloadUrl: data.job?.downloadUrl || null,
        errorMessage: data.job?.errorMessage || null,
      },
    },
    200
  );
}
