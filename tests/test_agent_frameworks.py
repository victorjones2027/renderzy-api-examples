"""Mock unit tests for LangChain, CrewAI, and OpenAI Agents SDK Renderzy adapters."""

import http.server
import json
import os
import sys
import threading
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO_ROOT, "adapters"))

from langchain_tool import create_langchain_tools  # noqa: E402
from crewai_tool import create_crewai_tools  # noqa: E402
from openai_agents_tool import (  # noqa: E402
    OPENAI_FUNCTION_TOOLS,
    create_openai_agents_tools,
    dispatch_openai_tool_call,
)


class _MockRenderzyHandler(http.server.BaseHTTPRequestHandler):
    poll_count = 0

    def log_message(self, format, *args):
        pass

    def _send(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/pricing":
            return self._send(
                200,
                {
                    "currency": "USD",
                    "packs": [{"id": "trial", "priceUsd": 3.99, "credits": 35}],
                    "models": [{"slug": "minimax-h3", "baseCredits": 5}],
                },
            )
        if self.path.startswith("/api/v1/jobs/job_mock_1"):
            _MockRenderzyHandler.poll_count += 1
            return self._send(
                200,
                {
                    "job": {
                        "id": "job_mock_1",
                        "status": "succeeded",
                        "downloadUrl": "https://renderzy.com/api/v1/media/job_mock_1",
                    }
                },
            )
        return self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path == "/api/v1/generate":
            if self.headers.get("Authorization") != "Bearer rzy_live_testkey":
                return self._send(401, {"error": "unauthorized"})
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if body.get("modelSlug") == "minimax-h3":
                return self._send(202, {"job": {"id": "job_mock_1", "status": "queued"}, "creditsRemaining": 30})
            return self._send(
                200,
                {
                    "job": {
                        "id": "job_img_1",
                        "status": "succeeded",
                        "downloadUrl": "https://renderzy.com/api/v1/media/job_img_1",
                    },
                    "creditsRemaining": 34,
                },
            )
        return self._send(404, {"error": "not found"})


class TestAgentFrameworkAdapters(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _MockRenderzyHandler)
        cls.port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_langchain_adapter(self):
        pricing_tool, gen_tool = create_langchain_tools(
            api_key="rzy_live_testkey", base_url=self.base_url
        )
        p = json.loads(pricing_tool.invoke({}))
        self.assertTrue(p["ok"])
        self.assertEqual(p["packs"][0]["priceUsd"], 3.99)

        g = json.loads(
            gen_tool.invoke(
                {
                    "model_slug": "seedream-5-5",
                    "prompt": "clean matte black camera on transparent background",
                    "background": "transparent",
                }
            )
        )
        self.assertTrue(g["ok"])
        self.assertEqual(g.get("job_id") or g.get("job", {}).get("id"), "job_img_1")

    def test_crewai_adapter(self):
        pricing_tool, gen_tool = create_crewai_tools(
            api_key="rzy_live_testkey", base_url=self.base_url
        )
        p = json.loads(pricing_tool.run())
        self.assertTrue(p["ok"])
        g = json.loads(
            gen_tool.run(
                model_slug="seedream-5-5",
                prompt="studio ceramic vase",
                params={"background": "transparent"},
            )
        )
        self.assertTrue(g["ok"])

    def test_openai_agents_adapter_and_missing_key(self):
        self.assertEqual(len(OPENAI_FUNCTION_TOOLS), 2)
        names = [t["name"] for t in OPENAI_FUNCTION_TOOLS]
        self.assertIn("renderzy_get_pricing", names)
        self.assertIn("renderzy_generate_media", names)

        p = json.loads(dispatch_openai_tool_call("renderzy_get_pricing", "{}", base_url=self.base_url))
        self.assertTrue(p["ok"])

        missing = json.loads(
            dispatch_openai_tool_call(
                "renderzy_generate_media",
                {"model_slug": "minimax-h3", "prompt": "sunrise over ocean"},
                api_key="",
                base_url=self.base_url,
            )
        )
        self.assertFalse(missing["ok"])
        self.assertEqual(missing["status"], "missing_api_key")

        fns = create_openai_agents_tools(api_key="rzy_live_testkey", base_url=self.base_url)
        self.assertEqual(len(fns), 2)


if __name__ == "__main__":
    unittest.main()
