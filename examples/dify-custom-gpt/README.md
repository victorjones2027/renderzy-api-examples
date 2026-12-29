# Dify, Coze & Custom GPT OpenAPI 3.1 Action Schema (Renderzy)

Import [`renderzy-openapi-dify.yaml`](renderzy-openapi-dify.yaml) directly into **Dify (Tools -> Custom -> Create Custom Tool)**, **OpenAI Custom GPT Actions**, **Coze**, or **FastGPT** to give any no-code AI agent instant access to **MiniMax H3**, **HappyWan (48 kHz native audio)**, **Wan 3.0 (US/EU)**, **Qwen Image**, and **Seedream 5.5**.

## 30-Second Import

1. Create a Bearer API key at [renderzy.com/account/#api-keys](https://renderzy.com/account/#api-keys) (2 free image credits on signup; video packs start at **[$3.99 Trial = 7 clips](https://renderzy.com/pricing/#trial)**, non-expiring, **100% failed-job auto-refund**, **7-day unused pack refund**).
2. Paste the raw YAML URL or contents of `renderzy-openapi-dify.yaml` into your platform's OpenAPI schema box:
   - **Authentication Type**: `API Key` -> `Bearer`
   - **Header**: `Authorization: Bearer rzy_live_YOUR_KEY_HERE`
3. Your agent automatically gets 4 typed actions:
   - `getPricing` (public live credit rates)
   - `getAccountBalance` (`paidCredits` / `bonusCredits`)
   - `generateMedia` (sync `200` images, async `202` videos)
   - `getJobStatus` (polls `status`, `refunded`, and 12-hour `downloadUrl`)
