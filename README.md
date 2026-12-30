# Renderzy API Examples & Zero-Dependency SDKs (TypeScript, Python, Next.js, Cloudflare Workers, n8n, Make.com, Dify, MCP)

![12 GB VRAM Local OOM vs Pay-Per-Clip Cloud Video API (docs/assets/12gb-vram-vs-cloud-api-2026.png)](docs/assets/12gb-vram-vs-cloud-api-2026.png)

Drop-in single-file zero-dependency SDKs, framework adapters, and no-code blueprints for the [Renderzy REST API v1](https://renderzy.com/docs/) -- pay-per-clip AI video and image generation with **no monthly subscription** (one-time non-expiring packs from **[$3.99 Trial = 7 MiniMax H3 clips](https://renderzy.com/pricing/#trial)**, **7-day full refund on unused packs**, and **100% automatic refund on failed renders**).

## Drop-In Single-File Zero-Dependency SDKs (`sdk/`)

Copy one file straight into your codebase -- zero `npm install` or `pip install` dependencies required:

| File | Runtime | Highlights |
| :--- | :--- | :--- |
| [`sdk/renderzy.ts`](sdk/renderzy.ts) | **TypeScript (Node 18+ / Edge / Bun / Deno)** | Strict types for all 6 models, exponential backoff polling (`generateAndWait`), `refunded` detection, `402` links |
| [`sdk/renderzy.py`](sdk/renderzy.py) | **Python 3.9+ (stdlib `urllib` only)** | Typed `RenderzyClient` + dataclasses, exponential backoff polling, `refunded` auto-refund flag, binary MP4 download |

```ts
import { RenderzyClient } from "./sdk/renderzy.ts";

const rz = new RenderzyClient(); // reads process.env.RENDERZY_API_KEY
const job = await rz.generateAndWait({
  modelSlug: "minimax-h3",
  prompt: "Slow macro orbit around a glass espresso carafe in morning sunrise light",
  params: { resolution: "768P-lite", duration: 5, ratio: "16:9" },
});
const mp4 = await rz.downloadMedia(job);
```

## Plug-and-Play Framework Adapters, Proxies & Blueprints (`adapters/` & `examples/`)

Copy-paste one zero-dependency file straight into your existing agent or batch stack:

| File | Target Stack | Highlights |
| :--- | :--- | :--- |
| [`adapters/vercel-ai-sdk-tool.ts`](adapters/vercel-ai-sdk-tool.ts) | **Vercel AI SDK / Next.js** | Async `202` + polling loop, `refunded` check, HTTP `402` & missing-key onboarding links |
| [`adapters/python-agent-tool.py`](adapters/python-agent-tool.py) | **OpenAI Agents SDK / CrewAI / LangChain** | Pure Python stdlib tool + `OPENAI_TOOL_SCHEMA` + optional MP4 download |
| [`adapters/cli-batch-render.mjs`](adapters/cli-batch-render.mjs) | **Agencies & Batch Creators (JSONL CLI)** | Bounded concurrency (`--concurrency 2`), per-job USD & `refunded: true` ledger summary |
| [`examples/short-video-pipeline/`](examples/short-video-pipeline/) | **Faceless Shorts / UGC Storyboard CLI** | Renders 3-shot 15s vertical short (`~$1.49-$1.71`, 15 cr) + writes `concat.txt` & `ffmpeg` splice command (`--dry-run` works with no key) |
| [`examples/make-com-blueprint/`](examples/make-com-blueprint/) | **Make.com (No-Code Agencies)** | Importable blueprint JSON (`Webhook -> HTTP 202 -> Repeater Poll -> MP4 Download` + `refunded` branch) |
| [`examples/dify-custom-gpt/`](examples/dify-custom-gpt/) | **Dify / Coze / Custom GPT Actions** | 1-click OpenAPI `3.1.0` YAML schema (`getPricing`, `getAccountBalance`, `generateMedia`, `getJobStatus`) |
| [`examples/open-webui-tool/renderzy_video_tool.py`](examples/open-webui-tool/renderzy_video_tool.py) | **Open WebUI (`openwebui.com/tools`)** | Single-file Python `Tools` + `Valves` plugin for generating AI videos & images inside Open WebUI |
| [`ComfyUI-Renderzy`](https://github.com/victorjones2027/ComfyUI-Renderzy) | **ComfyUI (`custom_nodes`)** | Cloud MiniMax H3, HappyWan 48kHz audio & Wan 3.0 T2V/I2V nodes for 8-16 GB VRAM machines |
| [`examples/nextjs-route-handler/route.ts`](examples/nextjs-route-handler/route.ts) | **Next.js App Router SaaS Proxy** | Server-side `POST`/`GET` route handler keeping `RENDERZY_API_KEY` off client JS + `refunded: true` passthrough |
| [`examples/cloudflare-worker-proxy/worker.ts`](examples/cloudflare-worker-proxy/worker.ts) | **Cloudflare Worker Secure Proxy** | Zero-dep edge proxy with CORS allowlist, per-IP rate limiting, and `refunded: true` passthrough |
| [`examples/cursor-rule/renderzy-video.mdc`](examples/cursor-rule/renderzy-video.mdc) | **Cursor (`.cursor/rules/`)** | Drop-in `.mdc` rule wiring Cursor to `npx -y renderzy-mcp-server` & REST API v1 |
| [`examples/windsurf-rule/renderzy-video.md`](examples/windsurf-rule/renderzy-video.md) | **Windsurf (`.windsurf/rules/`)** | Drop-in Cascade rule for `npx -y renderzy-mcp-server` & pay-per-clip REST API v1 |
| [`integrations/n8n/renderzy-video-workflow.json`](integrations/n8n/renderzy-video-workflow.json) | **n8n (Cloud / Self-Hosted)** | Built-in HTTP + Wait bounded async polling (no custom node required) |
| [`renderzy-mcp-server`](https://www.npmjs.com/package/renderzy-mcp-server) | **Claude Desktop / Cursor / Windsurf / Claude Code** | `npx -y renderzy-mcp-server` (`v1.0.2` on npm & Official MCP Registry) |

![Automated First-Frame Image-to-Video (I2V) Async API Flow](docs/assets/chart-i2v-api-flow.png)

## Supported Models

| Model | `modelSlug` | Modality | Base Credits | Native Capabilities | Model Page |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **MiniMax H3 Video** | `minimax-h3` | Video | **3 cr** (5s `480P-lite`) · 5 cr (`768P-lite`) | Start/End Frames · up to 5 Reference Images ($0 surcharge) · prompt ≤ 7,000 | [MiniMax H3](https://renderzy.com/minimax-h3/) |
| **HappyWan Video** | `happywan` | Video + 48kHz Audio | 6 cr (5s) | Start/End Frames · up to 5 Reference Images · `negativePrompt` ≤ 500 · prompt ≤ 10,000 | [HappyWan](https://renderzy.com/happywan/) |
| **Wan 3.0 Video** | `wan-3-0` | Video + Audio (US/EU) | 6 cr (5s) | First / First+Last Frames · up to 5 Reference Images · `negativePrompt` ≤ 500 · prompt ≤ 10,000 | [Wan 3.0](https://renderzy.com/wan-3-0/) |
| **Qwen Image 2.1 & 3.0** | `qwen-image-2-1` | Image / Multi-Ref Edit | 1 cr (3.0 Pro 2K: 2 cr) | Multi-Ref Edit (2.1 Pro ≤ 5, 3.0 ≤ 3) · `negativePrompt` ≤ 500 · prompt ≤ 4,500 | [Qwen Image](https://renderzy.com/qwen-image-2-1/) |
| **Seedream 5.5** | `seedream-5-5` | Image / Multi-Ref Edit | 1 cr | Multi-Ref Edit (≤ 5) · Native Transparent RGBA PNG · prompt ≤ 3,000 | [Seedream 5.5](https://renderzy.com/seedream-5-5/) |
| **MiniMax H3 Image** | `minimax-h3-image` | Image / Multi-Ref Edit | 1 cr | Multi-Ref Edit (≤ 5 via `/v1/images/edits`) · 1K/2K · prompt ≤ 10,000 | [MiniMax H3 Image](https://renderzy.com/minimax-h3-image/) |

Live pricing (no API key required): [`GET https://renderzy.com/api/pricing`](https://renderzy.com/api/pricing) · Full pricing table: [renderzy.com/pricing/](https://renderzy.com/pricing/)

## Quickstart

1. Create an API key at [renderzy.com/account/#api-keys](https://renderzy.com/account/#api-keys).
2. Export your key:
   ```bash
   export RENDERZY_API_KEY="rzy_live_..."
   ```
3. Run the Python or Node.js example:
   ```bash
   # Inspect live pricing (works without an API key)
   python python/renderzy_client.py --pricing

   # Generate a 5-second MiniMax H3 video clip
   python python/renderzy_client.py --model minimax-h3 --prompt "Rainy Tokyo alley neon reflections, cinematic dolly shot"

   # Or via Node.js (Node 18+, zero dependencies)
   node node/renderzy-client.mjs --pricing
   ```

## Tests

```bash
python -m unittest discover -s tests -v
```

## Links & Technical Guides

- Homepage: https://renderzy.com/
- API v1 Reference: https://renderzy.com/docs/
- Pricing & Credit Packs: https://renderzy.com/pricing/
- Live Pricing JSON: https://renderzy.com/api/pricing
- [Pay-As-You-Go AI Video API (No Subscription Break-Even Math)](https://renderzy.com/compare/pay-as-you-go-ai-video-api/)
- [Wan 3.0 vs MiniMax H3 (+ HappyWan) Side-by-Side Comparison](https://renderzy.com/compare/wan-3-0-vs-minimax-h3/)
- [HappyWan API, n8n & MCP Integration Guide](https://renderzy.com/docs/happywan-api-n8n-mcp/)
- [ComfyUI Wan 12 GB VRAM OOM Fix & Hybrid Cloud Offload Guide](https://renderzy.com/guides/comfyui-wan-out-of-memory-12gb/)
- [Seedream 5.5 Native Transparent RGBA PNG API Guide](https://renderzy.com/docs/seedream-5-5-transparent-background-api/)
- Per-Second Cost Benchmark CLI: https://github.com/victorjones2027/ai-video-cost-benchmark
- License: MIT

## Python AI Agent Framework Adapters (Zero Required Dependencies)

Drop-in stdlib adapters that auto-wrap when the target SDK is installed:
- **LangChain / LangGraph**: [`adapters/langchain_tool.py`](./adapters/langchain_tool.py) — `create_langchain_tools()` (`StructuredTool` auto-wrap + standalone `.invoke()` shim)
- **CrewAI**: [`adapters/crewai_tool.py`](./adapters/crewai_tool.py) — `create_crewai_tools()` (`@tool` auto-wrap + standalone `.run()` shim)
- **OpenAI Agents SDK / Responses API**: [`adapters/openai_agents_tool.py`](./adapters/openai_agents_tool.py) — `OPENAI_FUNCTION_TOOLS`, `dispatch_openai_tool_call()`, and `create_openai_agents_tools()` (`@function_tool` auto-wrap)
