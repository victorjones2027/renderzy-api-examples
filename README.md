# Renderzy API Examples (Python, Node.js, curl)

Zero-dependency quickstart examples for the [Renderzy REST API v1](https://renderzy.com/docs/) — pay-per-clip AI video and image generation with no monthly subscription.

![Automated First-Frame Image-to-Video (I2V) Async API Flow](docs/assets/chart-i2v-api-flow.png)

## Supported Models

| Model | `modelSlug` | Modality | Base Credits | Native Audio | Model Page |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **MiniMax H3 Video** | `minimax-h3` | T2V / I2V | 5 cr (5s 768P-lite) | No | [MiniMax H3](https://renderzy.com/minimax-h3/) |
| **HappyWan Video** | `happywan` | T2V / I2V | 6 cr (5s) | Yes (48 kHz) | [HappyWan](https://renderzy.com/happywan/) |
| **Wan 3.0 Video** | `wan-3-0` | T2V / I2V | 6 cr (5s) | Yes | [Wan 3.0](https://renderzy.com/wan-3-0/) |
| **Qwen Image 2.1 & 3.0** | `qwen-image-2-1` | T2I | 1 cr | — | [Qwen Image](https://renderzy.com/qwen-image-2-1/) |
| **Seedream 5.5** | `seedream-5-5` | T2I | 1 cr | — | [Seedream 5.5](https://renderzy.com/seedream-5-5/) |
| **MiniMax H3 Image** | `minimax-h3-image` | T2I | 1 cr | — | [MiniMax H3 Image](https://renderzy.com/minimax-h3-image/) |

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

## Links

- Homepage: https://renderzy.com/
- API v1 Reference: https://renderzy.com/docs/
- Pricing & Credit Packs: https://renderzy.com/pricing/
- Live Pricing JSON: https://renderzy.com/api/pricing
- Per-Second Cost Benchmark CLI: https://github.com/victorjones2027/ai-video-cost-benchmark
- License: MIT
