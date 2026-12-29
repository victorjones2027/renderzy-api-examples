# Make.com Blueprint: Async AI Video Generation (Renderzy REST API v1)

Import [`renderzy-make-scenario.json`](renderzy-make-scenario.json) into **Make.com** to run **MiniMax H3**, **HappyWan (48 kHz native audio)**, and **Wan 3.0 (US/EU)** on one-time non-expiring credits starting at **[$3.99 Trial = 7 clips](https://renderzy.com/pricing/#trial)** (no monthly subscription, **100% auto-refund on failed renders**, **7-day full refund on unused packs**).

## 60-Second Setup (English)

1. Create a Bearer API key at [renderzy.com/account/#api-keys](https://renderzy.com/account/#api-keys).
2. In Make.com, open **Scenarios -> Create a new scenario -> More (...) -> Import Blueprint** and upload `renderzy-make-scenario.json`.
3. Replace `YOUR_RENDERZY_API_KEY` in modules **2**, **5**, and **7** with your `rzy_live_...` key (or store it in a Make Team/Scenario variable).
4. Trigger the Webhook with JSON:
   ```json
   {
     "modelSlug": "minimax-h3",
     "prompt": "Slow macro orbit around a glass perfume bottle in sunrise light",
     "resolution": "768P-lite",
     "duration": 5,
     "ratio": "16:9"
   }
   ```
5. Attach Google Drive, S3, R2, or Slack after Module **7 (HTTP Get a File)** to archive the downloaded MP4 promptly (Renderzy caches temporary outputs for **12 hours**).

## 60 秒快速配置（中文说明）

1. 在 [renderzy.com/account/#api-keys](https://renderzy.com/account/#api-keys) 生成 `rzy_live_...` API Key（新账号送 2 张免费生图积分；首单视频试用包仅 `$3.99` = 35 永不过期积分，可跑 7 条 MiniMax H3 5 秒视频，失败 100% 自动退分，未使用包 7 天内全额退）。
2. 在 Make.com 场景右上角点击 **More (...) -> Import Blueprint**，上传 `renderzy-make-scenario.json`。
3. 将模块 **2 / 5 / 7** 请求头中的 `YOUR_RENDERZY_API_KEY` 替换为你的真实 Key。
4. 向模块 1 的 Webhook 发送 JSON 即可自动完成「提交任务 (`202`) -> 休眠轮询 -> 成功后下载 MP4（失败自动校验 `refunded: true` 退分）」。
5. 建议在模块 **7** 后接 Google Drive / S3 / R2 转存，Renderzy 临时缓存保留 **12 小时**。
