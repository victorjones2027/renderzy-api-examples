"""Zero-dependency Python 3.10+ client for the Renderzy REST API v1.

Docs:    https://renderzy.com/docs/
Pricing: https://renderzy.com/pricing/ (live JSON: https://renderzy.com/api/pricing)
"""

from __future__ import annotations

import argparse
import json
import os
import time
import urllib.request
from typing import Any

BASE_URL = "https://renderzy.com"


def api_request(
    path: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    api_key: str | None = None,
    timeout: int = 30,
) -> dict[str, Any]:
    headers = {
        "Accept": "application/json",
        "User-Agent": "renderzy-api-examples/1.0",
    }
    key = api_key if api_key is not None else os.environ.get("RENDERZY_API_KEY", "")
    if key:
        headers["Authorization"] = f"Bearer {key}"

    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")

    req = urllib.request.Request(
        f"{BASE_URL}{path}", data=data, headers=headers, method=method
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_pricing() -> dict[str, Any]:
    """Fetch live packs and model credit costs (public, no auth required)."""
    return api_request("/api/pricing", api_key="")


def generate_and_wait(
    model_slug: str,
    prompt: str,
    params: dict[str, Any] | None = None,
    poll_interval: int = 5,
    timeout: int = 300,
) -> dict[str, Any]:
    """Submit an async job to POST /api/v1/generate and poll until done."""
    if not os.environ.get("RENDERZY_API_KEY"):
        raise RuntimeError(
            "Set RENDERZY_API_KEY first (https://renderzy.com/account/#api-keys)"
        )
    body: dict[str, Any] = {
        "modelSlug": model_slug,
        "prompt": prompt,
        "params": params or {},
    }

    created = api_request("/api/v1/generate", method="POST", payload=body)
    job = created.get("job") if isinstance(created.get("job"), dict) else created
    job_id = job.get("id") or created.get("jobId") or created.get("id")
    if not job_id or job.get("status") in ("succeeded", "failed"):
        return created

    deadline = time.time() + timeout
    while time.time() < deadline:
        polled = api_request(f"/api/v1/jobs/{job_id}")
        pjob = polled.get("job") if isinstance(polled.get("job"), dict) else polled
        if pjob.get("status") in ("completed", "succeeded", "failed", "error"):
            return polled
        time.sleep(poll_interval)
    raise TimeoutError(f"Job {job_id} did not finish within {timeout}s")


def main() -> None:
    parser = argparse.ArgumentParser(description="Renderzy REST API v1 quickstart")
    parser.add_argument("--pricing", action="store_true", help="Print live pricing JSON")
    parser.add_argument("--model", default="minimax-h3", help="Model slug (e.g. minimax-h3, happywan, wan-3-0)")
    parser.add_argument("--prompt", help="Generation prompt")
    args = parser.parse_args()

    if args.pricing or not args.prompt:
        pricing = fetch_pricing()
        print(json.dumps({
            "currency": pricing.get("currency"),
            "packs": [
                {"id": p["id"], "priceUsd": p["priceUsd"], "credits": p["credits"]}
                for p in pricing.get("packs", [])
            ],
            "models": [
                {"slug": m["slug"], "modality": m["modality"], "baseCredits": m["baseCredits"]}
                for m in pricing.get("models", [])
            ],
        }, indent=2))
        return

    result = generate_and_wait(args.model, args.prompt)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
