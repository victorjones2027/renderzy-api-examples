# n8n Async AI Video Workflow (MiniMax H3, HappyWan & Wan 3.0)

AI video generation takes 40 to 180 seconds per clip, causing synchronous n8n HTTP Request nodes to time out. This guide documents a bounded **9-node Submit-and-Poll workflow** for [Renderzy](https://renderzy.com/) using only built-in n8n nodes (no custom community node install required).

- **Importable MIT JSON**: [`integrations/n8n/renderzy-video-workflow.json`](https://github.com/victorjones2027/renderzy-api-examples/blob/main/integrations/n8n/renderzy-video-workflow.json)
- **Full REST API Contract**: [renderzy.com/docs/](https://renderzy.com/docs/)
- **Create API Key**: [renderzy.com/account/#api-keys](https://renderzy.com/account/#api-keys)

## 1. Bounded Async Polling Architecture

1. **Trigger & Parameters**: Accept `modelSlug` (`minimax-h3`, `happywan`, or `wan-3-0`), `prompt`, `resolution`, `duration`, and `ratio`.
2. **Enqueue (`POST https://renderzy.com/api/v1/generate`)**: Authenticate using n8n's built-in **HTTP Header Auth** credential (`Name: Authorization`, `Value: Bearer rzy_live_...`). Renderzy screens the prompt before debiting and returns HTTP `202 Accepted` immediately with `job.id`.
3. **Wait Node (`10-15s`)**: Pauses workflow execution cleanly without holding an open HTTP socket.
4. **Poll (`GET https://renderzy.com/api/v1/jobs/{{job.id}}`)**: Enable **Retry On Fail** (3 retries, 3000ms wait) to handle transient network blips safely.
5. **Terminal Branch & Auto-Refund Guard**:
   - `job.status === "succeeded"` -> Download binary MP4 (`GET {{job.downloadUrl}}?download=1` with `Response Format: File`) within the 12-hour edge cache window and stream to S3, Cloudflare R2, or Google Drive.
   - `job.status === "failed"` -> Exit cleanly; upstream failures automatically restore 100 percent of credits (`job.refunded === true`).
   - `queued` / `running` -> Loop back to Wait with a circuit-breaker cap (e.g., max 24 iterations).

## 2. Automation & Agency Batch Cost Math

Compare non-expiring pay-per-clip packs on [Renderzy Pricing](https://renderzy.com/pricing/) (`$3.99` Trial = 35 cr; `$9.90` Starter = 100 cr; `$49.90` Pro = 580 cr) against a typical `$59/mo` flat video subscription:

| Monthly Clips (5s) | [MiniMax H3](https://renderzy.com/minimax-h3/) `768P-lite` (Pro `$0.430`) | [HappyWan](https://renderzy.com/happywan/) / [Wan 3.0](https://renderzy.com/wan-3-0/) `480P` Audio (Pro `$0.516`) | Flat `$59/mo` Subscription |
| :---: | :---: | :---: | :---: |
| `10` clips/mo | `$4.30` (unused credits never expire) | `$5.16` | `$59.00` (`$5.90`/clip effective) |
| `30` clips/mo | `$12.90` | `$15.48` | `$59.00` (`$1.97`/clip effective) |
| `60` clips/mo | `$25.80` | `$30.96` | `$59.00` (`$0.98`/clip effective) |

You can pull live rates dynamically inside n8n before queuing batch runs via the unauthenticated endpoint [`GET https://renderzy.com/api/pricing`](https://renderzy.com/api/pricing).

## 3. Production Hardening Checklist

- **Use Native Credentials**: Never hardcode `rzy_live_...` keys inside Set nodes or expressions; store the key in an n8n `Header Auth` credential object.
- **Stream Binary Files Promptly**: Renderzy stages completed MP4/PNG files for 12 hours and deletes them automatically afterward. Push outputs straight to permanent object storage inside the same n8n run.
- **Image-to-Video (I2V) Pipelines**: Generate a 1-credit keyframe via [Qwen Image 2.1](https://renderzy.com/qwen-image-2-1/) or [MiniMax H3 Image](https://renderzy.com/minimax-h3-image/), upload it to `POST /api/v1/reference-frames`, and pass `firstFrameUrl` into MiniMax H3, HappyWan, or Wan 3.0.

Looking for IDE/agent control instead of visual workflows? Check the [Renderzy MCP Server guide](mcp-server.md) or [Pricing Comparison](https://renderzy.com/compare/minimax-h3-pricing/).
