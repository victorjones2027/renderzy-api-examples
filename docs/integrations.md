# Integrations Guide

Connect the [Renderzy REST API v1](https://renderzy.com/docs/) from any language, workflow tool, or AI coding agent with zero monthly subscription lock-in.

All integrations share one non-expiring credit wallet (one-time packs starting at $3.99 / 35 credits on [renderzy.com/pricing/](https://renderzy.com/pricing/)), automatic refunds on failed renders, and 12-hour temporary output caching.

## Python (Zero Dependencies)

Run `python/renderzy_client.py` with the Python 3 standard library:

```bash
python python/renderzy_client.py --pricing
```

## Node.js 18+ (Zero Dependencies)

Run `node/renderzy-client.mjs` with built-in `fetch`:

```bash
node node/renderzy-client.mjs --pricing
```

## TypeScript (Node.js 22+ Native Strip-Types)

`typescript/renderzy-client.ts` exports strongly typed `PricingResponse`, `GenerateRequest`, and `JobStatusResponse` interfaces with exponential backoff polling and an `onLowBalance` callback hook:

```bash
node typescript/renderzy-client.ts --pricing
node --test typescript/renderzy-client.test.ts
```

## n8n Workflow (No Custom Node Required)

Import `integrations/n8n/renderzy-video-workflow.json` directly into n8n:

1. Replace `RENDERZY_API_KEY` in the **Set Render Params** node with a key from [renderzy.com/account/#api-keys](https://renderzy.com/account/#api-keys).
2. Choose `minimax-h3`, `happywan` (48 kHz native audio), or `wan-3-0` (US/EU open, zero HTTP 451).
3. The workflow handles `POST /api/v1/generate` (`202 Accepted`), waits 10 seconds, polls `GET /api/v1/jobs/:id`, loops while `queued`/`running`, exits safely on `failed` (100% auto-refunded), and downloads the binary MP4 on `succeeded`.

## OpenAPI 3.1 & Postman

- **OpenAPI 3.1 spec**: `openapi/renderzy-v1.openapi.yaml`
- **Postman collection**: `postman/renderzy-v1.postman_collection.json`
- **Live pricing JSON**: [`GET https://renderzy.com/api/pricing`](https://renderzy.com/api/pricing)

## Claude Desktop, Cursor & Claude Code (MCP Server)

Use the companion zero-dependency stdio MCP server:

- **Repository**: [victorjones2027/renderzy-mcp-server](https://github.com/victorjones2027/renderzy-mcp-server)
- **Tools exposed**: `renderzy_get_pricing`, `renderzy_list_models`, `renderzy_generate`, `renderzy_get_job`
- **Model docs**: [MiniMax H3](https://renderzy.com/minimax-h3/) | [HappyWan](https://renderzy.com/happywan/) | [Wan 3.0](https://renderzy.com/wan-3-0/) | [Qwen Image 2.1 & 3.0](https://renderzy.com/qwen-image-2-1/) | [Seedream 5.5](https://renderzy.com/seedream-5-5/) | [MiniMax H3 Image](https://renderzy.com/minimax-h3-image/)
