/**
 * Zero-dependency TypeScript client for the Renderzy REST API v1.
 * Compatible with Node.js 22+ native type stripping (`node typescript/renderzy-client.ts --pricing`).
 * Docs: https://renderzy.com/docs/
 */

export type ModelSlug =
  | "minimax-h3"
  | "happywan"
  | "wan-3-0"
  | "qwen-image-2-1"
  | "seedream-5-5"
  | "minimax-h3-image";

export interface CreditPack {
  id: string;
  name: string;
  priceUsd: number;
  credits: number;
  pricePerCreditUsd: number;
  oneTimePerAccount: boolean;
  summary: string;
}

export interface ModelPricingSpec {
  slug: ModelSlug;
  name: string;
  modality: "video" | "image";
  baseCredits: number;
  allowFreeBonusCredits: boolean;
  defaultParams: Record<string, unknown>;
  options: Record<string, unknown>;
}

export interface PricingResponse {
  currency: string;
  docsUrl: string;
  pricingUrl: string;
  apiKeysUrl: string;
  freeSignupCredits: number;
  packs: CreditPack[];
  models: ModelPricingSpec[];
}

export interface GenerateRequest {
  modelSlug: ModelSlug;
  prompt: string;
  params?: Record<string, unknown>;
}

export interface JobRecord {
  id: string;
  modelSlug: ModelSlug;
  modality: "video" | "image";
  status: "queued" | "running" | "succeeded" | "failed";
  costCredits: number;
  mediaUrl?: string | null;
  downloadUrl?: string | null;
  expiresAt?: string | null;
  expired?: boolean;
  retentionHours?: number;
  errorMessage?: string | null;
  refunded?: boolean;
  createdAt: string;
}

export interface JobStatusResponse {
  job: JobRecord;
  creditsRemaining: number;
  bonusCredits: number;
  paidCredits: number;
  lowBalance?: boolean;
  topUpUrl?: string;
}

export interface RenderzyClientOptions {
  apiKey?: string;
  baseUrl?: string;
  lowBalanceThreshold?: number;
  onLowBalance?: (paidCredits: number, response: JobStatusResponse) => void;
}

export class RenderzyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly lowBalanceThreshold: number;
  private readonly onLowBalance?: (paidCredits: number, response: JobStatusResponse) => void;

  constructor(options: RenderzyClientOptions = {}) {
    this.apiKey = (options.apiKey ?? process.env.RENDERZY_API_KEY ?? "").trim();
    this.baseUrl = (options.baseUrl ?? "https://renderzy.com").replace(/\/+$/, "");
    this.lowBalanceThreshold = options.lowBalanceThreshold ?? 10;
    this.onLowBalance = options.onLowBalance;
  }

  private authHeaders(includeJson = false): Record<string, string> {
    if (!this.apiKey) {
      throw new Error(
        "RENDERZY_API_KEY is required. Create one at https://renderzy.com/account/#api-keys"
      );
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json"
    };
    if (includeJson) headers["Content-Type"] = "application/json";
    return headers;
  }

  private notifyIfLowBalance(payload: JobStatusResponse): void {
    if (
      this.onLowBalance &&
      typeof payload.paidCredits === "number" &&
      payload.paidCredits <= this.lowBalanceThreshold
    ) {
      this.onLowBalance(payload.paidCredits, payload);
    }
  }

  async getPricing(): Promise<PricingResponse> {
    const res = await fetch(`${this.baseUrl}/api/pricing`, {
      method: "GET",
      headers: { Accept: "application/json" }
    });
    if (!res.ok) throw new Error(`GET /api/pricing failed: HTTP ${res.status}`);
    return (await res.json()) as PricingResponse;
  }

  async generate(req: GenerateRequest): Promise<JobStatusResponse> {
    const res = await fetch(`${this.baseUrl}/api/v1/generate`, {
      method: "POST",
      headers: this.authHeaders(true),
      body: JSON.stringify({
        modelSlug: req.modelSlug,
        prompt: req.prompt,
        params: req.params ?? {}
      })
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`POST /api/v1/generate failed (HTTP ${res.status}): ${text}`);
    const data = JSON.parse(text) as JobStatusResponse;
    this.notifyIfLowBalance(data);
    return data;
  }

  async getJob(jobId: string): Promise<JobStatusResponse> {
    const res = await fetch(`${this.baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
      headers: this.authHeaders(false)
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`GET /api/v1/jobs/${jobId} failed (HTTP ${res.status}): ${text}`);
    const data = JSON.parse(text) as JobStatusResponse;
    this.notifyIfLowBalance(data);
    return data;
  }

  async pollJobUntilDone(
    jobId: string,
    opts: { initialDelayMs?: number; maxDelayMs?: number; timeoutMs?: number } = {}
  ): Promise<JobStatusResponse> {
    const initialDelayMs = opts.initialDelayMs ?? 4000;
    const maxDelayMs = opts.maxDelayMs ?? 12000;
    const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
    const deadline = Date.now() + timeoutMs;
    let delay = initialDelayMs;

    while (true) {
      let attempt = 0;
      let state: JobStatusResponse;
      while (true) {
        try {
          state = await this.getJob(jobId);
          break;
        } catch (err) {
          if (attempt >= 3) throw err;
          await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** attempt, 8000)));
          attempt += 1;
        }
      }
      if (state.job.status === "succeeded" || state.job.status === "failed") {
        return state;
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for job ${jobId} (server-side auto-refund handles stalled jobs).`);
      }
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(Math.round(delay * 1.25), maxDelayMs);
    }
  }
}

// Direct CLI check: `node typescript/renderzy-client.ts --pricing`
const isDirectRun =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv.includes("--pricing");

if (isDirectRun) {
  const client = new RenderzyClient();
  const pricing = await client.getPricing();
  console.log(
    JSON.stringify(
      {
        currency: pricing.currency,
        freeSignupCredits: pricing.freeSignupCredits,
        packCount: pricing.packs.length,
        models: pricing.models.map((m) => ({
          slug: m.slug,
          modality: m.modality,
          baseCredits: m.baseCredits
        }))
      },
      null,
      2
    )
  );
}
