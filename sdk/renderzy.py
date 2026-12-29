"""
Renderzy Zero-Dependency Python 3.9+ Typed SDK (Standard Library urllib only)

Drop this single file into your project (`renderzy.py`).
- Typed wrappers for all 6 Renderzy models (MiniMax H3, HappyWan, Wan 3.0, Qwen Image, Seedream 5.5, MiniMax H3 Image)
- Bounded exponential backoff polling for async video renders
- Automatic `refunded=True` detection on failed upstream renders
- Actionable HTTP 402 & missing-key onboarding links

API Keys: https://renderzy.com/account/#api-keys
Pricing : https://renderzy.com/pricing/#trial ($3.99 Trial = 35 non-expiring credits)
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Dict, Literal, Optional

ModelSlug = Literal[
    "minimax-h3",
    "happywan",
    "wan-3-0",
    "qwen-image-2-1",
    "seedream-5-5",
    "minimax-h3-image",
]

JobStatus = Literal["queued", "running", "succeeded", "failed"]

PRICING_TRIAL_URL = "https://renderzy.com/pricing/#trial"
API_KEYS_URL = "https://renderzy.com/account/#api-keys"


class RenderzyError(RuntimeError):
    """Typed error carrying HTTP status, auto-refund state, and onboarding links."""

    def __init__(self, message: str, status: int = 500, refunded: bool = False) -> None:
        super().__init__(message)
        self.status = status
        self.refunded = refunded
        self.pricing_url = PRICING_TRIAL_URL
        self.api_keys_url = API_KEYS_URL


@dataclass
class JobRecord:
    id: str
    status: str
    refunded: bool = False
    download_url: Optional[str] = None
    error_message: Optional[str] = None
    cost_credits: Optional[int] = None


@dataclass
class AccountBalance:
    credits: int
    bonus_credits: int
    paid_credits: int
    has_claimed_trial: bool = False
    email_masked: Optional[str] = None


class RenderzyClient:
    """Zero-dependency Renderzy REST API v1 client."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout: int = 30,
    ) -> None:
        self.api_key = (api_key if api_key is not None else os.environ.get("RENDERZY_API_KEY", "")).strip()
        self.base_url = (
            base_url if base_url is not None else os.environ.get("RENDERZY_BASE_URL", "https://renderzy.com")
        ).rstrip("/")
        self.timeout = timeout

    def _require_key(self) -> str:
        if not self.api_key:
            raise RenderzyError(
                f"Missing RENDERZY_API_KEY. Create a key at {API_KEYS_URL} "
                f"($3.99 Trial = 35 non-expiring credits / 7 clips, 7-day unused refund).",
                status=401,
            )
        return self.api_key

    def _request_json(
        self,
        path: str,
        method: str = "GET",
        payload: Optional[Dict[str, Any]] = None,
        auth: bool = True,
    ) -> Dict[str, Any]:
        headers: Dict[str, str] = {"User-Agent": "renderzy-python-sdk/1.0"}
        if auth:
            headers["Authorization"] = f"Bearer {self._require_key()}"
        data_bytes: Optional[bytes] = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data_bytes = json.dumps(payload).encode("utf-8")

        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data_bytes,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            try:
                err_json = json.loads(err_body)
            except Exception:
                err_json = {}
            if exc.code == 402:
                raise RenderzyError(
                    f"Insufficient Renderzy credits (HTTP 402). Top up one-time non-expiring credits from $3.99 "
                    f"at {PRICING_TRIAL_URL} (manage keys: {API_KEYS_URL}).",
                    status=402,
                ) from exc
            msg = err_json.get("error") or err_json.get("message") or f"Renderzy API HTTP {exc.code}"
            raise RenderzyError(str(msg), status=exc.code) from exc

    def get_pricing(self) -> Dict[str, Any]:
        """Public read-only live USD pricing & model catalog (no API key required)."""
        return self._request_json("/api/pricing", auth=False)

    def get_balance(self) -> AccountBalance:
        """Read remaining paid and free bonus credits."""
        d = self._request_json("/api/v1/me")
        return AccountBalance(
            credits=int(d.get("credits", 0)),
            bonus_credits=int(d.get("bonusCredits", 0)),
            paid_credits=int(d.get("paidCredits", 0)),
            has_claimed_trial=bool(d.get("hasClaimedTrial", False)),
            email_masked=d.get("emailMasked"),
        )

    def generate(
        self,
        model_slug: ModelSlug,
        prompt: str,
        params: Optional[Dict[str, Any]] = None,
    ) -> JobRecord:
        """Submit sync image generation (HTTP 200) or async video render (HTTP 202)."""
        d = self._request_json(
            "/api/v1/generate",
            method="POST",
            payload={
                "modelSlug": model_slug,
                "prompt": prompt,
                "params": params or {},
            },
        )
        job = d.get("job") or {}
        job_id = job.get("id")
        if not job_id:
            raise RenderzyError("Renderzy /api/v1/generate did not return job.id.")
        return JobRecord(
            id=str(job_id),
            status=str(job.get("status", "queued")),
            refunded=bool(job.get("refunded", False)),
            download_url=job.get("downloadUrl"),
            error_message=job.get("errorMessage"),
            cost_credits=job.get("costCredits"),
        )

    def get_job(self, job_id: str) -> JobRecord:
        """Poll current status for an async video job."""
        d = self._request_json(f"/api/v1/jobs/{urllib.parse.quote(job_id, safe='')}")
        job = d.get("job") or {}
        return JobRecord(
            id=str(job.get("id", job_id)),
            status=str(job.get("status", "queued")),
            refunded=bool(job.get("refunded", False)),
            download_url=job.get("downloadUrl"),
            error_message=job.get("errorMessage"),
            cost_credits=job.get("costCredits"),
        )

    def wait_for_job(
        self,
        job_id: str,
        initial_delay_s: float = 5.0,
        max_delay_s: float = 20.0,
        backoff_factor: float = 1.5,
        max_attempts: int = 24,
    ) -> JobRecord:
        """Poll with bounded exponential backoff until succeeded or failed."""
        delay = initial_delay_s
        latest = JobRecord(id=job_id, status="queued")
        for attempt in range(1, max_attempts + 1):
            latest = self.get_job(job_id)
            if latest.status == "succeeded":
                return latest
            if latest.status == "failed":
                raise RenderzyError(
                    f"Renderzy job {job_id} failed (refunded={latest.refunded}): "
                    f"{latest.error_message or 'upstream failure'}",
                    status=502,
                    refunded=latest.refunded,
                )
            if attempt < max_attempts:
                time.sleep(delay)
                delay = min(max_delay_s, delay * backoff_factor)
        raise RenderzyError(
            f"Renderzy job {job_id} timed out after {max_attempts} polls (last status: {latest.status}).",
            status=504,
            refunded=latest.refunded,
        )

    def generate_and_wait(
        self,
        model_slug: ModelSlug,
        prompt: str,
        params: Optional[Dict[str, Any]] = None,
        initial_delay_s: float = 5.0,
        max_delay_s: float = 20.0,
        backoff_factor: float = 1.5,
        max_attempts: int = 24,
    ) -> JobRecord:
        """Submit generation and automatically wait if async."""
        job = self.generate(model_slug=model_slug, prompt=prompt, params=params)
        if job.status == "succeeded":
            return job
        if job.status == "failed":
            raise RenderzyError(
                f"Renderzy job {job.id} failed (refunded={job.refunded}): {job.error_message or 'upstream failure'}",
                status=502,
                refunded=job.refunded,
            )
        return self.wait_for_job(
            job.id,
            initial_delay_s=initial_delay_s,
            max_delay_s=max_delay_s,
            backoff_factor=backoff_factor,
            max_attempts=max_attempts,
        )

    def download_media(self, job: JobRecord) -> bytes:
        """Download rendered image or MP4 bytes promptly (cached 12 hours)."""
        key = self._require_key()
        base = job.download_url or f"{self.base_url}/api/v1/media/{urllib.parse.quote(job.id, safe='')}"
        url = f"{base}&download=1" if "?" in base else f"{base}?download=1"
        req = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {key}",
                "User-Agent": "renderzy-python-sdk/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            raise RenderzyError(f"Media download failed (HTTP {exc.code}) for {job.id}", status=exc.code) from exc
