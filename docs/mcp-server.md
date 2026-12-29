# Zero-Dependency AI Video MCP Server (`renderzy-mcp-server`)

Connect **Claude Desktop**, **Cursor**, **Claude Code**, or any Model Context Protocol (MCP) client directly to pay-per-use AI video and image models on [Renderzy](https://renderzy.com/) -- with zero third-party npm dependencies and no recurring monthly subscription.

- **npm package (`v1.0.1`)**: [npmjs.com/package/renderzy-mcp-server](https://www.npmjs.com/package/renderzy-mcp-server) (`npx -y renderzy-mcp-server`)
- **Official MCP Registry**: [`io.github.victorjones2027/renderzy-mcp-server`](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.victorjones2027%2Frenderzy-mcp-server/versions/1.0.1) (`status: active`)
- **Glama Directory**: [glama.ai/mcp/servers/victorjones2027/renderzy-mcp-server](https://glama.ai/mcp/servers/victorjones2027/renderzy-mcp-server)
- **Source Code (MIT)**: [github.com/victorjones2027/renderzy-mcp-server](https://github.com/victorjones2027/renderzy-mcp-server)

## 1. One-Minute Client Configuration

Add the following block to your Claude Desktop (`claude_desktop_config.json`) or Cursor MCP configuration. Create a Bearer key at [Renderzy API Keys](https://renderzy.com/account/#api-keys):

```json
{
  "mcpServers": {
    "renderzy": {
      "command": "npx",
      "args": ["-y", "renderzy-mcp-server"],
      "env": {
        "RENDERZY_API_KEY": "rzy_live_YOUR_KEY_HERE"
      }
    }
  }
}
```

*Tip: `renderzy_get_pricing` and `renderzy_list_models` work without an API key or account, so you can verify live pricing immediately after adding the server.*

## 2. Exposed MCP Tools (4)

| Tool | Auth Required | Underlying REST Endpoint | Purpose |
| :--- | :---: | :--- | :--- |
| `renderzy_get_pricing` | No | [`GET /api/pricing`](https://renderzy.com/api/pricing) | Fetch live USD credit packs (`$3.99` to `$49.90`) and per-tier credit rates |
| `renderzy_list_models` | No | [`GET /api/pricing`](https://renderzy.com/api/pricing) | Inspect all 6 models, supported resolutions, audio flags, and first-frame I2V specs |
| `renderzy_generate` | `RENDERZY_API_KEY` | `POST /api/v1/generate` | Run synchronous images (`200`) or enqueue async video jobs (`202`) |
| `renderzy_get_job` | `RENDERZY_API_KEY` | `GET /api/v1/jobs/:id` | Poll status (`queued/running/succeeded/failed`), check `refunded: true`, and get 12h `downloadUrl` |

## 3. Supported Models & Pay-Per-Clip Pricing

Credits purchased on the [Renderzy Pricing page](https://renderzy.com/pricing/) never expire and share one unified wallet across Web Studio, REST API, and MCP:

- **[MiniMax H3 Video](https://renderzy.com/minimax-h3/)**: 5 credits per 5s `768P-lite` (`$0.430` Pro / `$0.495` Starter), 9 credits `768P` HD, 15 credits `2K`, with First-Frame I2V.
- **[HappyWan](https://renderzy.com/happywan/)**: 6 credits per 5s `480P` (`$0.516` Pro / `$0.594` Starter), 11 credits `720P`, 22 credits `1080P`, native 48kHz synchronized audio (5s-15s).
- **[Wan 3.0](https://renderzy.com/wan-3-0/)**: Identical per-second rates to HappyWan, open to US and EU IPs with zero HTTP 451 region blocks.
- **Image Models (1 credit / `$0.086-$0.099`)**: [Qwen Image 2.1](https://renderzy.com/qwen-image-2-1/), [Seedream 5.5](https://renderzy.com/seedream-5-5/), and [MiniMax H3 Image](https://renderzy.com/minimax-h3-image/) (2 complimentary signup image credits included).

## 4. Why Zero-Dependency `stdio` Matters

Many MCP servers pull dozens of npm dependencies that occasionally print warnings to `stdout`, corrupting JSON-RPC framing in Claude Desktop or Cursor. `renderzy-mcp-server` (`5.6 kB` tarball) uses only Node.js 18+ built-ins (`node:readline` and global `fetch`), passes `node --test` end-to-end, and automatically honors Renderzy's 100 percent failed-job credit refund contract documented in the [Renderzy REST API Docs](https://renderzy.com/docs/).

See also our [n8n Async Video Workflow guide](n8n-workflow.md) and [Live Break-Even Benchmark](https://victorjones2027.github.io/renderzy-api-examples/).
