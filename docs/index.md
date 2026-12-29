# Renderzy REST API Quickstart

Pay-per-clip AI video and image generation API with non-expiring credits and no monthly subscriptions.

- Official Studio: [https://renderzy.com/](https://renderzy.com/)
- Full API v1 Reference: [https://renderzy.com/docs/](https://renderzy.com/docs/)
- Pricing & Credit Packs: [https://renderzy.com/pricing/](https://renderzy.com/pricing/)
- Live Pricing JSON (No Auth): [https://renderzy.com/api/pricing](https://renderzy.com/api/pricing)
- Open-Source Cost Benchmark CLI: [github.com/victorjones2027/ai-video-cost-benchmark](https://github.com/victorjones2027/ai-video-cost-benchmark)

![Automated First-Frame Image-to-Video (I2V) Async API Flow](assets/chart-i2v-api-flow.png)

## Python Quickstart (Zero Dependencies)

```bash
export RENDERZY_API_KEY="rzy_live_..."
python python/renderzy_client.py --pricing
python python/renderzy_client.py --model minimax-h3 --prompt "Rainy Tokyo alley neon reflections, cinematic dolly shot"
```

## Node.js Quickstart (Node 18+, Zero Dependencies)

```bash
node node/renderzy-client.mjs --pricing
```

## OpenAPI 3.1 & Postman Collection

- OpenAPI 3.1 specification: `openapi/renderzy-v1.openapi.yaml`
- Postman v2.1 collection: `postman/renderzy-v1.postman_collection.json`
