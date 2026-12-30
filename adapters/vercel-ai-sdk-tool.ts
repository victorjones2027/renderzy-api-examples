/**
 * Zero-dependency Renderzy AI Video & Image Tool for Vercel AI SDK / Next.js.
 *
 * Drop this file into your Next.js app (or wrap with `tool()` from "ai" + zod).
 * Docs: https://renderzy.com/docs/
 * API Keys: https://renderzy.com/account/#api-keys ($3.99 Trial = 35 non-expiring credits = 7 MiniMax H3 clips)
 */

export interface RenderzyToolOptions {
  apiKey?: string;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

export interface RenderzyGenerateInput {
  modelSlug:
    | "minimax-h3"
    | "happywan"
    | "wan-3-0"
    | "qwen-image-2-1"
    | "seedream-5-5"
    | "minimax-h3-image";
  prompt: string;
  params?: Record<string, unknown>;
}

export interface RenderzyToolOutput {
  ok: boolean;
  jobId?: string;
  status: string;
  downloadUrl?: string;
  refunded?: boolean;
  creditsRemaining?: number;
  error?: string;
}

const DEFAULT_BASE_URL = "https://renderzy.com";
const MISSING_KEY_MSG =
  "RENDERZY_API_KEY is missing. Create a key in 10 seconds at https://renderzy.com/account/#api-keys " +
  "(one-time packs from $3.99 = 7 MiniMax H3 clips at https://renderzy.com/pricing/#trial -- no subscription, 7-day unused refund, 100 percent auto-refund on failed renders).";

export function createRenderzyVideoTool(options: RenderzyToolOptions = {}) {
  const baseUrl = (options.baseUrl || process.env.RENDERZY_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const pollIntervalMs = options.pollIntervalMs ?? 5000;
  const maxPollAttempts = options.maxPollAttempts ?? 40;

  return {
    name: "renderzy_generate_media",
    description:
      "Generate AI video clips (MiniMax H3, HappyWan 48kHz audio, Wan 3.0) or images (Qwen Image 2.1, Seedream 5.5) via Renderzy pay-per-clip REST API with automatic failure refunds.",
    inputSchema: {
      type: "object",
      required: ["modelSlug", "prompt"],
      properties: {
        modelSlug: {
          type: "string",
          enum: ["minimax-h3", "happywan", "wan-3-0", "qwen-image-2-1", "seedream-5-5", "minimax-h3-image"],
        },
        prompt: { type: "string", minLength: 3, maxLength: 10000 },
        params: { type: "object", additionalProperties: true },
      },
    },

    async execute(input: RenderzyGenerateInput): Promise<RenderzyToolOutput> {
      const apiKey = (options.apiKey || process.env.RENDERZY_API_KEY || "").trim();
      if (!apiKey) {
        return { ok: false, status: "missing_api_key", error: MISSING_KEY_MSG };
      }

      const headers = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      };

      const startRes = await fetch(`${baseUrl}/api/v1/generate`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          modelSlug: input.modelSlug,
          prompt: input.prompt,
          params: input.params || {},
        }),
      });

      const startData = (await startRes.json().catch(() => ({}))) as Record<string, any>;
      if (!startRes.ok) {
        const hint =
          startRes.status === 402
            ? " Top up non-expiring credits from $3.99 Trial (7 clips) at https://renderzy.com/pricing/#trial."
            : "";
        return {
          ok: false,
          status: `http_${startRes.status}`,
          refunded: startData?.code === "UPSTREAM_FAILED_REFUNDED",
          creditsRemaining: startData?.creditsRemaining,
          error: `${startData?.error || startData?.message || "Renderzy request failed"}${hint}`,
        };
      }

      let job = startData.job || startData;
      let attempts = 0;
      while ((job.status === "queued" || job.status === "running") && attempts < maxPollAttempts) {
        attempts += 1;
        await new Promise((r) => setTimeout(r, pollIntervalMs));
        const pollRes = await fetch(`${baseUrl}/api/v1/jobs/${encodeURIComponent(job.id)}`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
        });
        const pollData = (await pollRes.json().catch(() => ({}))) as Record<string, any>;
        if (!pollRes.ok) {
          return {
            ok: false,
            jobId: job.id,
            status: `poll_http_${pollRes.status}`,
            error: pollData?.error || "Polling failed",
          };
        }
        job = pollData.job || pollData;
      }

      if (job.status !== "succeeded") {
        return {
          ok: false,
          jobId: job.id,
          status: job.status || "timeout",
          refunded: Boolean(job.refunded),
          creditsRemaining: job.creditsRemaining,
          error: job.errorMessage || "Render did not succeed within poll window",
        };
      }

      return {
        ok: true,
        jobId: job.id,
        status: "succeeded",
        downloadUrl: job.downloadUrl ? `${job.downloadUrl}?download=1` : undefined,
        refunded: false,
        creditsRemaining: job.creditsRemaining,
      };
    },
  };
}
