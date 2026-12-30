/**
 * Zero-Dependency Cloudflare Worker Secure Proxy for Renderzy REST API v1
 *
 * Keeps RENDERZY_API_KEY in Cloudflare Worker secrets (`wrangler secret put RENDERZY_API_KEY`)
 * and adds strict CORS allowlisting + lightweight per-IP rate limiting.
 *
 * Routes:
 *   OPTIONS *            -> CORS preflight
 *   POST    /generate    -> Proxies POST /api/v1/generate
 *   GET     /jobs/:id    -> Proxies GET  /api/v1/jobs/:id (passes through `refunded: true`)
 *
 * Production note: For strict global rate limits across Cloudflare PoPs,
 * swap the in-isolate Map below for a Cloudflare Durable Object or Rate Limiting binding.
 */

export interface Env {
  RENDERZY_API_KEY: string;
  RENDERZY_BASE_URL?: string;
  ALLOWED_ORIGIN?: string;
  RATE_LIMIT_PER_MIN?: string;
}

const ALLOWED_MODELS = new Set([
  "minimax-h3",
  "happywan",
  "wan-3-0",
  "qwen-image-2-1",
  "seedream-5-5",
  "minimax-h3-image",
]);

const ipBuckets = new Map<string, { windowStart: number; count: number }>();

export function resetRateLimitBuckets(): void {
  ipBuckets.clear();
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGIN || "*").trim();
  const reqOrigin = request.headers.get("Origin") || "";
  const originValue = allowed === "*" ? "*" : reqOrigin === allowed ? reqOrigin : allowed;
  return {
    "Access-Control-Allow-Origin": originValue,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(data: unknown, status: number, request: Request, env: Env): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(request, env),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function checkRateLimit(request: Request, env: Env): boolean {
  const limit = Math.max(1, Number(env.RATE_LIMIT_PER_MIN || "20") || 20);
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown";
  const now = Date.now();
  const entry = ipBuckets.get(ip);
  if (!entry || now - entry.windowStart >= 60_000) {
    ipBuckets.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (!env.RENDERZY_API_KEY) {
      return jsonResponse(
        {
          error: "Worker secret RENDERZY_API_KEY is not configured.",
          setupUrl: "https://renderzy.com/account/#api-keys",
        },
        500,
        request,
        env
      );
    }

    const url = new URL(request.url);
    const baseUrl = (env.RENDERZY_BASE_URL || "https://renderzy.com").replace(/\/+$/, "");

    if (request.method === "POST" && url.pathname === "/generate") {
      if (!checkRateLimit(request, env)) {
        return jsonResponse(
          { error: "Rate limit exceeded. Please wait before submitting more renders." },
          429,
          request,
          env
        );
      }

      let body: { modelSlug?: string; prompt?: string; params?: Record<string, unknown> };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return jsonResponse({ error: "Invalid JSON body." }, 400, request, env);
      }

      const modelSlug = String(body.modelSlug || "").trim();
      const prompt = String(body.prompt || "").trim();
      if (!ALLOWED_MODELS.has(modelSlug)) {
        return jsonResponse({ error: "Unsupported modelSlug." }, 400, request, env);
      }
      if (prompt.length < 3 || prompt.length > 10000) {
        return jsonResponse({ error: "Prompt must be 3-10,000 characters (exact cap enforced per model upstream)." }, 400, request, env);
      }

      const upstream = await fetch(`${baseUrl}/api/v1/generate`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RENDERZY_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          modelSlug,
          prompt,
          params: body.params && typeof body.params === "object" ? body.params : {},
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      return jsonResponse(data, upstream.status, request, env);
    }

    if (request.method === "GET" && url.pathname.startsWith("/jobs/")) {
      const jobId = url.pathname.slice("/jobs/".length).trim();
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(jobId)) {
        return jsonResponse({ error: "Invalid jobId." }, 400, request, env);
      }

      const upstream = await fetch(`${baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${env.RENDERZY_API_KEY}`,
        },
      });
      const data = await upstream.json().catch(() => ({}));
      return jsonResponse(data, upstream.status, request, env);
    }

    return jsonResponse({ error: "Not found. Use POST /generate or GET /jobs/:id." }, 404, request, env);
  },
};
