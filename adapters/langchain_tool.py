"""Zero-dependency LangChain tool adapters for Renderzy AI Video & Image API.

Works out-of-the-box with pure Python stdlib; automatically wraps into native
`langchain_core.tools.StructuredTool` instances when `langchain-core` is installed.

Docs: https://renderzy.com/docs/
API Keys: https://renderzy.com/account/#api-keys ($3.99 Trial = 35 non-expiring credits)
"""

from __future__ import annotations

import json
import os
import sys
from typing import Any, Callable, Dict, List, Optional

_ADAPTER_DIR = os.path.dirname(os.path.abspath(__file__))
if _ADAPTER_DIR not in sys.path:
    sys.path.insert(0, _ADAPTER_DIR)

import importlib.util


def _load_core():
    spec = importlib.util.spec_from_file_location(
        "_renderzy_python_agent_core",
        os.path.join(_ADAPTER_DIR, "python-agent-tool.py"),
    )
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


_CORE = _load_core()


def get_renderzy_pricing_json(base_url: Optional[str] = None) -> str:
    """Return live Renderzy pay-per-clip USD pricing and supported model parameters as JSON (no API key required)."""
    return json.dumps(_CORE.renderzy_get_pricing(base_url=base_url), ensure_ascii=False)


def run_renderzy_generation_json(
    model_slug: str,
    prompt: str,
    resolution: Optional[str] = None,
    duration: Optional[int] = None,
    ratio: Optional[str] = None,
    audio: Optional[bool] = None,
    background: Optional[str] = None,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> str:
    """Generate an AI video clip (minimax-h3, happywan, wan-3-0) or image (qwen-image-2-1, seedream-5-5, minimax-h3-image) on Renderzy."""
    params: Dict[str, Any] = {}
    if resolution is not None:
        params["resolution"] = resolution
    if duration is not None:
        params["duration"] = duration
    if ratio is not None:
        params["ratio"] = ratio
    if audio is not None:
        params["audio"] = audio
    if background is not None:
        params["background"] = background
    result = _CORE.renderzy_generate_media(
        model_slug=model_slug,
        prompt=prompt,
        params=params,
        api_key=api_key,
        base_url=base_url,
    )
    return json.dumps(result, ensure_ascii=False)


class SimpleCallableTool:
    """Zero-dependency LangChain-compatible tool shim when langchain-core is not installed."""

    def __init__(self, name: str, description: str, func: Callable[..., str]) -> None:
        self.name = name
        self.description = description
        self.func = func

    def invoke(self, tool_input: Optional[Dict[str, Any]] = None) -> str:
        return self.func(**(tool_input or {}))

    def run(self, tool_input: Optional[Dict[str, Any]] = None) -> str:
        return self.invoke(tool_input)


def create_langchain_tools(
    *,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> List[Any]:
    """Return [renderzy_get_pricing, renderzy_generate_media] for LangChain / LangGraph agents."""

    def _pricing() -> str:
        return get_renderzy_pricing_json(base_url=base_url)

    def _generate(
        model_slug: str,
        prompt: str,
        resolution: Optional[str] = None,
        duration: Optional[int] = None,
        ratio: Optional[str] = None,
        audio: Optional[bool] = None,
        background: Optional[str] = None,
    ) -> str:
        return run_renderzy_generation_json(
            model_slug=model_slug,
            prompt=prompt,
            resolution=resolution,
            duration=duration,
            ratio=ratio,
            audio=audio,
            background=background,
            api_key=api_key,
            base_url=base_url,
        )

    pricing_desc = (
        "Fetch live Renderzy pay-per-clip USD credit packs and supported video/image models "
        "(no API key required)."
    )
    gen_desc = (
        "Generate an AI video (minimax-h3, happywan, wan-3-0) or image "
        "(qwen-image-2-1, seedream-5-5, minimax-h3-image) on Renderzy with automatic polling "
        "and 100% failed-job refunds. Requires RENDERZY_API_KEY."
    )

    try:
        from langchain_core.tools import StructuredTool  # type: ignore

        return [
            StructuredTool.from_function(
                func=_pricing,
                name="renderzy_get_pricing",
                description=pricing_desc,
            ),
            StructuredTool.from_function(
                func=_generate,
                name="renderzy_generate_media",
                description=gen_desc,
            ),
        ]
    except ImportError:
        return [
            SimpleCallableTool("renderzy_get_pricing", pricing_desc, _pricing),
            SimpleCallableTool("renderzy_generate_media", gen_desc, _generate),
        ]
