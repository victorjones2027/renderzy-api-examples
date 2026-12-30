"""Zero-dependency CrewAI tool adapter for Renderzy AI Video & Image API.

Uses pure Python stdlib; subclasses `crewai.tools.BaseTool` automatically when
`crewai` is installed, or runs standalone with `.run(...)` without external packages.

Docs: https://renderzy.com/docs/
API Keys: https://renderzy.com/account/#api-keys ($3.99 Trial = 35 non-expiring credits)
"""

from __future__ import annotations

import importlib.util
import json
import os
from typing import Any, Dict, List, Optional

_ADAPTER_DIR = os.path.dirname(os.path.abspath(__file__))


def _load_core():
    spec = importlib.util.spec_from_file_location(
        "_renderzy_crewai_core",
        os.path.join(_ADAPTER_DIR, "python-agent-tool.py"),
    )
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


_CORE = _load_core()


class RenderzyCrewPricingTool:
    """CrewAI-compatible tool to fetch live Renderzy pricing without an API key."""

    name: str = "renderzy_get_pricing"
    description: str = (
        "Fetch live Renderzy USD credit packs and supported AI video/image models "
        "(MiniMax H3, HappyWan, Wan 3.0, Qwen Image, Seedream 5.5). No API key required."
    )

    def __init__(self, base_url: Optional[str] = None) -> None:
        self.base_url = base_url

    def _run(self) -> str:
        return json.dumps(_CORE.renderzy_get_pricing(base_url=self.base_url), ensure_ascii=False)

    def run(self) -> str:
        return self._run()


class RenderzyCrewGenerateTool:
    """CrewAI-compatible tool to run Renderzy AI video & image jobs with auto-polling."""

    name: str = "renderzy_generate_media"
    description: str = (
        "Generate an AI video clip (minimax-h3, happywan, wan-3-0) or image "
        "(qwen-image-2-1, seedream-5-5, minimax-h3-image) via Renderzy REST API v1. "
        "Requires RENDERZY_API_KEY env var or api_key override."
    )

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
    ) -> None:
        self.api_key = api_key
        self.base_url = base_url

    def _run(
        self,
        model_slug: str,
        prompt: str,
        params: Optional[Dict[str, Any]] = None,
    ) -> str:
        res = _CORE.renderzy_generate_media(
            model_slug=model_slug,
            prompt=prompt,
            params=params or {},
            api_key=self.api_key,
            base_url=self.base_url,
        )
        return json.dumps(res, ensure_ascii=False)

    def run(
        self,
        model_slug: str,
        prompt: str,
        params: Optional[Dict[str, Any]] = None,
    ) -> str:
        return self._run(model_slug=model_slug, prompt=prompt, params=params)


def create_crewai_tools(
    *,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> List[Any]:
    """Return CrewAI-ready Renderzy tools (uses native crewai.tools.tool decorator if installed)."""
    pricing_tool = RenderzyCrewPricingTool(base_url=base_url)
    gen_tool = RenderzyCrewGenerateTool(api_key=api_key, base_url=base_url)

    try:
        from crewai.tools import tool as crew_tool  # type: ignore

        @crew_tool("renderzy_get_pricing")
        def _crew_pricing() -> str:
            """Fetch live Renderzy USD credit packs and supported video/image models (no API key required)."""
            return pricing_tool._run()

        @crew_tool("renderzy_generate_media")
        def _crew_generate(
            model_slug: str,
            prompt: str,
            resolution: Optional[str] = None,
            duration: Optional[int] = None,
            ratio: Optional[str] = None,
            audio: Optional[bool] = None,
        ) -> str:
            """Generate AI video or image on Renderzy with automatic polling and failed-job refunds."""
            p: Dict[str, Any] = {}
            if resolution is not None:
                p["resolution"] = resolution
            if duration is not None:
                p["duration"] = duration
            if ratio is not None:
                p["ratio"] = ratio
            if audio is not None:
                p["audio"] = audio
            return gen_tool._run(model_slug=model_slug, prompt=prompt, params=p)

        return [_crew_pricing, _crew_generate]
    except ImportError:
        return [pricing_tool, gen_tool]
