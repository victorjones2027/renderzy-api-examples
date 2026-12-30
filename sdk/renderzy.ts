/**
 * Renderzy Zero-Dependency TypeScript SDK (Node 18+ / Edge / Deno / Bun)
 *
 * Copy this single file into your project (`src/lib/renderzy.ts`).
 * - Full TypeScript types for all 6 Renderzy models
 * - Bounded exponential backoff polling for async video renders
 * - Automatic `refunded: true` detection on upstream failures
 * - Actionable HTTP 402 & missing-key onboarding links
 *
 * API Keys: https://renderzy.com/account/#api-keys
 * Pricing : https://renderzy.com/pricing/#trial ($3.99 Trial = 35 non-expiring credits)
 */

export type VideoModelSlug = "minimax-h3" | "happywan" | "wan-3-0";
export type ImageModelSlug = "qwen-image-2-1" | "seedream-5-5" | "minimax-h3-image";
export type ModelSlug = VideoModelSlug | ImageModelSlug;

export type MiniMaxH3Resolution = "480P-lite" | "768P-lite" | "768P" | "2K";
export type DashScopeVideoResolution = "480P" | "720P" | "1080P";
export type VideoRatio = "16:9" | "9:16" | "1:1" | "4:3" | "3:4" | "21:9";

export interface MiniMaxH3Params {
  resolution?: MiniMaxH3Resolution;
  duration?: 5 | 8;
  ratio?: VideoRatio;
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  /** Up to 5 signed image URLs ($0 extra fee). Mutually exclusive with firstFrameUrl/lastFrameUrl. */
  referenceImageUrls?: string[];
}

export interface HappyWanParams {
  resolution?: DashScopeVideoResolution;
  duration?: 5 | 10 | 15;
  ratio?: VideoRatio;
  audio?: boolean;
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  /** Up to 5 signed image URLs. Mutually exclusive with firstFrameUrl/lastFrameUrl. */
  referenceImageUrls?: string[];
  /** Optional negative prompt (<= 500 chars). */
  negativePrompt?: string;
}

export interface Wan30Params {
  resolution?: DashScopeVideoResolution;
  duration?: 5 | 10;
  ratio?: VideoRatio;
  audio?: boolean;
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  /** Up to 5 signed image URLs. Mutually exclusive with firstFrameUrl/lastFrameUrl. */
  referenceImageUrls?: string[];
  /** Optional negative prompt (<= 500 chars). */
  negativePrompt?: string;
}

export interface ImageParams {
  size?: string;
  aspectRatio?: string;
  area?: "1K" | "2K";
  background?: "auto" | "transparent";
  promptExtend?: boolean;
  /** Optional Image-to-Image / Multi-Ref signed URLs (up to 5; Qwen 3.0 presets cap at 3). */
  referenceImageUrls?: string[];
  /** Optional negative prompt (<= 500 chars, supported on qwen-image-2-1). */
  negativePrompt?: string;
}

export type GenerationParams =
  | MiniMaxH3Params
  | HappyWanParams
  | Wan30Params
  | ImageParams
  | Record<string, unknown>;

export interface JobRecord {
  id: string;
  modelSlug?: ModelSlug;
  status: "queued" | "running" | "succeeded" | "failed";
  costCredits?: number;
  refunded: boolean;
  downloadUrl: string | null;
  errorMessage: string | null;
}

export interface GenerateResult {
  ok: boolean;
  creditsRemaining?: number;
  job: JobRecord;
}

export interface AccountBalance {
  emailMasked?: string;
  credits: number;
  bonusCredits: number;
  paidCredits: number;
  hasClaimedTrial?: boolean;
}

export interface RenderzyClientOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface PollOptions {
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  maxAttempts?: number;
}

export class RenderzyError extends Error {
  readonly status: number;
  readonly refunded: boolean;
  readonly pricingUrl: string;
  readonly apiKeysUrl: string;

  constructor(
    message: string,
    opts: { status?: number; refunded?: boolean } = {}
  ) {
    super(message);
    this.name = "RenderzyError";
    this.status = opts.status ?? 500;
    this.refunded = Boolean(opts.refunded);
    this.pricingUrl = "https://renderzy.com/pricing/#trial";
    this.apiKeysUrl = "https://renderzy.com/account/#api-keys";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class RenderzyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: RenderzyClientOptions = {}) {
    this.apiKey = (opts.apiKey ?? process.env.RENDERZY_API_KEY ?? "").trim();
    this.baseUrl = (opts.baseUrl ?? process.env.RENDERZY_BASE_URL ?? "https://renderzy.com").replace(/\/+$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private requireApiKey(): string {
    if (!this.apiKey) {
      throw new RenderzyError(
        "Missing RENDERZY_API_KEY. Create a key at https://renderzy.com/account/#api-keys ($3.99 Trial = 35 non-expiring credits / 7 clips, 7-day unused refund).",
        { status: 401 }
      );
    }
    return this.apiKey;
  }

  private async requestJson<T>(
    path: string,
    init: { method?: string; body?: unknown; auth?: boolean } = {}
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (init.auth !== false) {
      headers.Authorization = `Bearer ${this.requireApiKey()}`;
    }
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      if (res.status === 402) {
        throw new RenderzyError(
          `Insufficient Renderzy credits (HTTP 402). Top up one-time non-expiring credits from $3.99 at https://renderzy.com/pricing/#trial (manage keys: https://renderzy.com/account/#api-keys).`,
          { status: 402 }
        );
      }
      const msg = String(data.error || data.message || `Renderzy API HTTP ${res.status}`);
      throw new RenderzyError(msg, { status: res.status });
    }

    return data as T;
  }

  /** Public read-only live USD pricing & model catalog (works without API key). */
  async getPricing(): Promise<Record<string, unknown>> {
    return this.requestJson<Record<string, unknown>>("/api/pricing", { auth: false });
  }

  /** Inspect remaining paid and free bonus credits. */
  async getBalance(): Promise<AccountBalance> {
    return this.requestJson<AccountBalance>("/api/v1/me");
  }

  /** Submit sync image generation (HTTP 200) or async video render (HTTP 202). */
  async generate(input: {
    modelSlug: ModelSlug;
    prompt: string;
    params?: GenerationParams;
  }): Promise<GenerateResult> {
    const raw = await this.requestJson<{
      ok?: boolean;
      creditsRemaining?: number;
      job?: Partial<JobRecord>;
    }>("/api/v1/generate", {
      method: "POST",
      body: {
        modelSlug: input.modelSlug,
        prompt: input.prompt,
        params: input.params ?? {},
      },
    });

    if (!raw.job?.id) {
      throw new RenderzyError("Renderzy /api/v1/generate did not return job.id.");
    }

    return {
      ok: Boolean(raw.ok ?? true),
      creditsRemaining: raw.creditsRemaining,
      job: {
        id: raw.job.id,
        modelSlug: input.modelSlug,
        status: raw.job.status ?? "queued",
        costCredits: raw.job.costCredits,
        refunded: Boolean(raw.job.refunded),
        downloadUrl: raw.job.downloadUrl ?? null,
        errorMessage: raw.job.errorMessage ?? null,
      },
    };
  }

  /** Poll current job status once. */
  async getJob(jobId: string): Promise<JobRecord> {
    const raw = await this.requestJson<{ job?: Partial<JobRecord> }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}`
    );
    return {
      id: raw.job?.id ?? jobId,
      status: raw.job?.status ?? "queued",
      costCredits: raw.job?.costCredits,
      refunded: Boolean(raw.job?.refunded),
      downloadUrl: raw.job?.downloadUrl ?? null,
      errorMessage: raw.job?.errorMessage ?? null,
    };
  }

  /** Poll with bounded exponential backoff until succeeded or failed. */
  async waitForJob(jobId: string, opts: PollOptions = {}): Promise<JobRecord> {
    const initialDelayMs = opts.initialDelayMs ?? 5000;
    const maxDelayMs = opts.maxDelayMs ?? 20000;
    const backoffFactor = opts.backoffFactor ?? 1.5;
    const maxAttempts = opts.maxAttempts ?? 24;

    let delay = initialDelayMs;
    let latest: JobRecord = {
      id: jobId,
      status: "queued",
      refunded: false,
      downloadUrl: null,
      errorMessage: null,
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      latest = await this.getJob(jobId);
      if (latest.status === "succeeded") {
        return latest;
      }
      if (latest.status === "failed") {
        throw new RenderzyError(
          `Renderzy job ${jobId} failed (refunded=${latest.refunded}): ${latest.errorMessage || "upstream failure"}`,
          { status: 502, refunded: latest.refunded }
        );
      }
      if (attempt < maxAttempts) {
        await sleep(delay);
        delay = Math.min(maxDelayMs, Math.round(delay * backoffFactor));
      }
    }

    throw new RenderzyError(
      `Renderzy job ${jobId} timed out after ${maxAttempts} polls (last status: ${latest.status}).`,
      { status: 504, refunded: latest.refunded }
    );
  }

  /** End-to-end helper: submit generation and wait for completion if async. */
  async generateAndWait(
    input: { modelSlug: ModelSlug; prompt: string; params?: GenerationParams },
    pollOpts?: PollOptions
  ): Promise<JobRecord> {
    const res = await this.generate(input);
    if (res.job.status === "succeeded") {
      return res.job;
    }
    if (res.job.status === "failed") {
      throw new RenderzyError(
        `Renderzy job ${res.job.id} failed (refunded=${res.job.refunded}): ${res.job.errorMessage || "upstream failure"}`,
        { status: 502, refunded: res.job.refunded }
      );
    }
    return this.waitForJob(res.job.id, pollOpts);
  }

  /** Download rendered image or MP4 binary promptly (cached 12 hours). */
  async downloadMedia(job: Pick<JobRecord, "id" | "downloadUrl">): Promise<Uint8Array> {
    const key = this.requireApiKey();
    const base = job.downloadUrl || `${this.baseUrl}/api/v1/media/${encodeURIComponent(job.id)}`;
    const url = base.includes("?") ? `${base}&download=1` : `${base}?download=1`;
    const res = await this.fetchImpl(url, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) {
      throw new RenderzyError(`Media download failed (HTTP ${res.status}) for ${job.id}`, {
        status: res.status,
      });
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}
