"""Zero-dependency Renderzy AI Video & Image Agent Tool (pure Python stdlib).

Compatible with OpenAI Agents SDK (@function_tool), CrewAI (@tool), LangChain
(StructuredTool.from_function), or standalone Python scripts.

Docs: https://renderzy.com/docs/
API Keys: https://renderzy.com/account/#api-keys ($3.99 Trial = 35 non-expiring credits = 7 MiniMax H3 clips)
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from typing import Any

DEFAULT_BASE_URL = "https://renderzy.com"
MISSING_KEY_MSG = (
    "RENDERZY_API_KEY is not set. Create a key at https://renderzy.com/account/#api-keys "
    "(one-time non-expiring packs from $3.99 = 7 MiniMax H3 clips at https://renderzy.com/pricing/#trial; "
    "no subscription, 7-day unused refund, 100 percent auto-refund on failed renders)."
)


def _http_json(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    payload: dict[str, Any] | None = None,
    timeout: int = 60,
) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw) if raw.strip() else {}
        except Exception:
            parsed = {"error": raw}
        return err.code, parsed


def renderzy_get_pricing(base_url: str | None = None) -> dict[str, Any]:
    """Fetch live Renderzy USD credit packs and per-model rates (no API key required)."""
    base = (base_url or os.environ.get("RENDERZY_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
    status, data = _http_json(f"{base}/api/pricing", headers={"Accept": "application/json"}, timeout=30)
    if status != 200:
        return {"ok": False, "status": f"http_{status}", "error": data.get("error", "Failed to load pricing")}
    return {"ok": True, **data}


def renderzy_generate_media(
    model_slug: str,
    prompt: str,
    params: dict[str, Any] | None = None,
    *,
    api_key: str | None = None,
    base_url: str | None = None,
    poll_interval_sec: float = 5.0,
    max_poll_attempts: int = 40,
    download_path: str | None = None,
) -> dict[str, Any]:
    """Generate an AI video clip or image on Renderzy with automatic polling and refund reporting.

    Args:
        model_slug: One of minimax-h3, happywan, wan-3-0, qwen-image-2-1, seedream-5-5, minimax-h3-image.
        prompt: Text prompt (3 chars up to per-model limit: 3000-10000 chars).
        params: Optional model parameters (e.g. resolution incl. 480P-lite, duration, ratio, audio, firstFrameUrl, lastFrameUrl, referenceImageUrls, negativePrompt).
        api_key: Optional override; defaults to RENDERZY_API_KEY env var.
        base_url: Optional override; defaults to https://renderzy.com.
        poll_interval_sec: Seconds between async status polls.
        max_poll_attempts: Maximum poll loops before returning timeout.
        download_path: Optional local file path to save the completed MP4/PNG binary.
    """
    key = (api_key if api_key is not None else os.environ.get("RENDERZY_API_KEY", "")).strip()
    if not key:
        return {"ok": False, "status": "missing_api_key", "error": MISSING_KEY_MSG}

    base = (base_url or os.environ.get("RENDERZY_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
    auth_headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    status, start_data = _http_json(
        f"{base}/api/v1/generate",
        method="POST",
        headers=auth_headers,
        payload={"modelSlug": model_slug, "prompt": prompt, "params": params or {}},
        timeout=90,
    )
    if status not in (200, 201, 202):
        hint = (
            " Top up non-expiring credits from $3.99 Trial (7 clips) at https://renderzy.com/pricing/#trial."
            if status == 402
            else ""
        )
        return {
            "ok": False,
            "status": f"http_{status}",
            "refunded": start_data.get("code") == "UPSTREAM_FAILED_REFUNDED",
            "credits_remaining": start_data.get("creditsRemaining"),
            "error": f"{start_data.get('error') or start_data.get('message') or 'Request failed'}{hint}",
        }

    job = start_data.get("job") if isinstance(start_data.get("job"), dict) else start_data
    attempts = 0
    while job.get("status") in ("queued", "running") and attempts < max_poll_attempts:
        attempts += 1
        time.sleep(poll_interval_sec)
        p_status, poll_data = _http_json(
            f"{base}/api/v1/jobs/{job['id']}",
            method="GET",
            headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
            timeout=30,
        )
        if p_status != 200:
            return {
                "ok": False,
                "job_id": job.get("id"),
                "status": f"poll_http_{p_status}",
                "error": poll_data.get("error", "Polling failed"),
            }
        job = poll_data.get("job") if isinstance(poll_data.get("job"), dict) else poll_data

    if job.get("status") != "succeeded":
        return {
            "ok": False,
            "job_id": job.get("id"),
            "status": job.get("status", "timeout"),
            "refunded": bool(job.get("refunded")),
            "credits_remaining": job.get("creditsRemaining"),
            "error": job.get("errorMessage") or "Render did not succeed within poll window",
        }

    download_url = f"{job['downloadUrl']}?download=1" if job.get("downloadUrl") else None
    saved_to = None
    if download_path and download_url:
        dl_req = urllib.request.Request(download_url, headers={"Authorization": f"Bearer {key}"})
        with urllib.request.urlopen(dl_req, timeout=120) as dl_resp, open(download_path, "wb") as out_f:
            out_f.write(dl_resp.read())
        saved_to = download_path

    return {
        "ok": True,
        "job_id": job.get("id"),
        "status": "succeeded",
        "download_url": download_url,
        "saved_to": saved_to,
        "refunded": False,
        "credits_remaining": job.get("creditsRemaining"),
    }


# OpenAI / LangChain tool schema metadata for easy registration
OPENAI_TOOL_SCHEMA = {
    "type": "function",
    "function": {
        "name": "renderzy_generate_media",
        "description": "Generate pay-per-clip AI video (MiniMax H3, HappyWan 48kHz audio, Wan 3.0) or images via Renderzy REST API.",
        "parameters": {
            "type": "object",
            "required": ["model_slug", "prompt"],
            "properties": {
                "model_slug": {
                    "type": "string",
                    "enum": ["minimax-h3", "happywan", "wan-3-0", "qwen-image-2-1", "seedream-5-5", "minimax-h3-image"],
                },
                "prompt": {"type": "string"},
                "params": {"type": "object"},
            },
        },
    },
}
