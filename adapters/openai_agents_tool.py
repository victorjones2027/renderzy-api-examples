"""Zero-dependency OpenAI Agents SDK & Responses API tool adapter for Renderzy.

Provides:
- `OPENAI_FUNCTION_TOOLS`: JSON schemas ready for OpenAI Responses / Chat Completions `tools=[...]`.
- `dispatch_openai_tool_call(name, arguments)`: executes tool calls cleanly via stdlib.
- `create_openai_agents_tools()`: wraps functions with `agents.function_tool` if OpenAI Agents SDK is installed.

Docs: https://renderzy.com/docs/
API Keys: https://renderzy.com/account/#api-keys ($3.99 Trial = 35 non-expiring credits)
"""

from __future__ import annotations

import importlib.util
import json
import os
from typing import Any, Dict, List, Optional, Union

_ADAPTER_DIR = os.path.dirname(os.path.abspath(__file__))


def _load_core():
    spec = importlib.util.spec_from_file_location(
        "_renderzy_openai_agents_core",
        os.path.join(_ADAPTER_DIR, "python-agent-tool.py"),
    )
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


_CORE = _load_core()

OPENAI_FUNCTION_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "name": "renderzy_get_pricing",
        "description": (
            "Fetch live Renderzy USD credit packs and supported AI video/image model rates "
            "(MiniMax H3, HappyWan, Wan 3.0, Qwen Image, Seedream 5.5). No API key required."
        ),
        "parameters": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "renderzy_generate_media",
        "description": (
            "Generate an AI video clip (minimax-h3, happywan, wan-3-0) or image "
            "(qwen-image-2-1, seedream-5-5, minimax-h3-image) on Renderzy with automatic "
            "async job polling and 100% failed-job credit refunds."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "model_slug": {
                    "type": "string",
                    "enum": [
                        "minimax-h3",
                        "happywan",
                        "wan-3-0",
                        "qwen-image-2-1",
                        "seedream-5-5",
                        "minimax-h3-image",
                    ],
                },
                "prompt": {
                    "type": "string",
                    "description": "Generation prompt (3 chars up to per-model cap: 3000-10000 chars).",
                },
                "params": {
                    "type": "object",
                    "description": "Optional model parameters (resolution, duration, ratio, audio, background, size).",
                },
            },
            "required": ["model_slug", "prompt"],
            "additionalProperties": False,
        },
    },
]


def dispatch_openai_tool_call(
    name: str,
    arguments: Union[str, Dict[str, Any], None] = None,
    *,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> str:
    """Execute a Renderzy tool call from OpenAI Responses / Agents SDK and return JSON string."""
    if isinstance(arguments, str):
        args = json.loads(arguments) if arguments.strip() else {}
    elif isinstance(arguments, dict):
        args = arguments
    else:
        args = {}

    if name == "renderzy_get_pricing":
        return json.dumps(_CORE.renderzy_get_pricing(base_url=base_url), ensure_ascii=False)
    if name == "renderzy_generate_media":
        res = _CORE.renderzy_generate_media(
            model_slug=str(args.get("model_slug", "")),
            prompt=str(args.get("prompt", "")),
            params=args.get("params") if isinstance(args.get("params"), dict) else {},
            api_key=api_key,
            base_url=base_url,
        )
        return json.dumps(res, ensure_ascii=False)
    return json.dumps({"ok": False, "error": f"Unknown tool: {name}"}, ensure_ascii=False)


def create_openai_agents_tools(
    *,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> List[Any]:
    """Return functions decorated with `agents.function_tool` when OpenAI Agents SDK is installed."""

    def renderzy_get_pricing() -> str:
        """Fetch live Renderzy USD credit packs and supported video/image models (no API key required)."""
        return dispatch_openai_tool_call("renderzy_get_pricing", {}, base_url=base_url)

    def renderzy_generate_media(
        model_slug: str,
        prompt: str,
        resolution: Optional[str] = None,
        duration: Optional[int] = None,
        ratio: Optional[str] = None,
        audio: Optional[bool] = None,
    ) -> str:
        """Generate AI video or image on Renderzy with automatic async polling and failed-job refunds."""
        params: Dict[str, Any] = {}
        if resolution is not None:
            params["resolution"] = resolution
        if duration is not None:
            params["duration"] = duration
        if ratio is not None:
            params["ratio"] = ratio
        if audio is not None:
            params["audio"] = audio
        return dispatch_openai_tool_call(
            "renderzy_generate_media",
            {"model_slug": model_slug, "prompt": prompt, "params": params},
            api_key=api_key,
            base_url=base_url,
        )

    try:
        from agents import function_tool  # type: ignore

        return [function_tool(renderzy_get_pricing), function_tool(renderzy_generate_media)]
    except ImportError:
        return [renderzy_get_pricing, renderzy_generate_media]
