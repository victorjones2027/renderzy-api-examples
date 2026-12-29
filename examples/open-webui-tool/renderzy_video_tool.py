"""
title: Renderzy AI Video & Image Generator (MiniMax H3, HappyWan, Wan 3.0)
author: Renderzy (https://renderzy.com)
author_url: https://github.com/victorjones2027/renderzy-api-examples
funding_url: https://renderzy.com/pricing/#trial
version: 1.0.0
license: MIT
description: Generate short AI videos (MiniMax H3, HappyWan 48kHz native audio, Wan 3.0 US/EU) and images (Qwen Image, Seedream 5.5) inside Open WebUI on pay-per-clip non-expiring credits starting at $3.99 (no monthly subscription, 100 percent auto-refund on failed renders).
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional

try:
    from pydantic import BaseModel, Field  # type: ignore
except ImportError:
    class BaseModel:  # fallback for stdlib-only unit testing
        def __init__(self, **kwargs: Any) -> None:
            for k, v in self.__class__.__dict__.items():
                if not k.startswith("_") and not callable(v):
                    setattr(self, k, kwargs.get(k, v))

    def Field(default: Any = None, **kwargs: Any) -> Any:
        return default


class Tools:
    class Valves(BaseModel):
        RENDERZY_API_KEY: str = Field(
            default="",
            description="Your Renderzy Bearer API key (create at https://renderzy.com/account/#api-keys; packs from $3.99).",
        )
        RENDERZY_BASE_URL: str = Field(
            default="https://renderzy.com",
            description="Renderzy API base URL.",
        )
        POLL_INTERVAL_SECONDS: int = Field(
            default=10,
            description="Seconds between async video status polls.",
        )
        MAX_POLLS: int = Field(
            default=24,
            description="Maximum number of status polls before timing out.",
        )

    def __init__(self) -> None:
        self.valves = self.Valves()

    def _request_json(
        self,
        path: str,
        method: str = "GET",
        payload: Optional[Dict[str, Any]] = None,
        auth: bool = True,
    ) -> Dict[str, Any]:
        base = (self.valves.RENDERZY_BASE_URL or "https://renderzy.com").rstrip("/")
        headers = {"User-Agent": "OpenWebUI-Renderzy/1.0.0"}
        if auth:
            key = (self.valves.RENDERZY_API_KEY or "").strip()
            if not key:
                raise RuntimeError(
                    "RENDERZY_API_KEY is not set in Open WebUI Tool Valves. "
                    "Create a key at https://renderzy.com/account/#api-keys "
                    "($3.99 Trial = 35 non-expiring credits / 7 MiniMax H3 clips)."
                )
            headers["Authorization"] = f"Bearer {key}"
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            if exc.code == 402:
                raise RuntimeError(
                    "Insufficient Renderzy credits (HTTP 402). Top up one-time non-expiring credits from $3.99 "
                    "at https://renderzy.com/pricing/#trial (7-day full refund on unused packs)."
                ) from exc
            raise RuntimeError(f"Renderzy API HTTP {exc.code}: {body[:200]}") from exc

    def check_renderzy_balance(self) -> str:
        """Check remaining paid and free bonus credits (or live public pricing if no key is configured)."""
        if not (self.valves.RENDERZY_API_KEY or "").strip():
            pricing = self._request_json("/api/pricing", auth=False)
            packs = pricing.get("packs") or []
            return (
                f"No API key configured in Valves yet. Renderzy offers {len(packs)} one-time non-expiring packs "
                f"starting at $3.99 (35 credits = 7 MiniMax H3 clips). Create a key at https://renderzy.com/account/#api-keys"
            )
        me = self._request_json("/api/v1/me")
        return (
            f"Renderzy balance: {me.get('paidCredits', 0)} paid credits + "
            f"{me.get('bonusCredits', 0)} free image bonus credits."
        )

    def generate_ai_video(
        self,
        prompt: str,
        model_slug: str = "minimax-h3",
        resolution: str = "768P-lite",
        duration: int = 5,
        ratio: str = "16:9",
    ) -> str:
        """
        Generate a short AI video clip via Renderzy (MiniMax H3, HappyWan 48kHz audio, or Wan 3.0 US/EU).
        Returns the 12-hour download URL when complete, or clearly reports automatic credit refund on failure.
        """
        params: Dict[str, Any] = {
            "resolution": resolution,
            "duration": int(duration),
            "ratio": ratio,
        }
        if model_slug in ("happywan", "wan-3-0"):
            params["audio"] = True

        sub = self._request_json(
            "/api/v1/generate",
            method="POST",
            payload={"modelSlug": model_slug, "prompt": prompt.strip(), "params": params},
        )
        job = sub.get("job") or {}
        job_id = str(job.get("id") or "")
        if not job_id:
            return "Renderzy did not return a job ID."

        latest = job
        for _ in range(int(self.valves.MAX_POLLS)):
            if latest.get("status") in ("succeeded", "failed"):
                break
            time.sleep(float(self.valves.POLL_INTERVAL_SECONDS))
            polled = self._request_json(f"/api/v1/jobs/{urllib.parse.quote(job_id, safe='')}")
            latest = polled.get("job") or latest

        if latest.get("status") == "succeeded":
            dl = latest.get("downloadUrl") or f"https://renderzy.com/api/v1/media/{job_id}"
            return (
                f"Video ready (job `{job_id}`, model `{model_slug}`): {dl}?download=1\n"
                f"Note: Download promptly -- Renderzy caches temporary files for 12 hours."
            )
        refunded = bool(latest.get("refunded", False))
        err = latest.get("errorMessage") or "Render timed out."
        return f"Video job `{job_id}` failed (auto_refunded={refunded}): {err}"

    def generate_ai_image(
        self,
        prompt: str,
        model_slug: str = "seedream-5-5",
        size: str = "1024x1024",
    ) -> str:
        """Generate an AI image synchronously via Seedream 5.5, Qwen Image 2.1/3.0, or MiniMax H3 Image (1 credit)."""
        params = {"aspectRatio": "16:9", "area": "2K"} if model_slug == "minimax-h3-image" else {"size": size}
        res = self._request_json(
            "/api/v1/generate",
            method="POST",
            payload={"modelSlug": model_slug, "prompt": prompt.strip(), "params": params},
        )
        job = res.get("job") or {}
        job_id = str(job.get("id") or "")
        dl = job.get("downloadUrl") or f"https://renderzy.com/api/v1/media/{job_id}"
        return f"Image ready (job `{job_id}`, model `{model_slug}`): {dl}?download=1"
