import importlib.util
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ADAPTER_PATH = Path(__file__).resolve().parent.parent / "adapters" / "python-agent-tool.py"
SPEC = importlib.util.spec_from_file_location("python_agent_tool", ADAPTER_PATH)
MOD = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MOD)


class MockRenderzyHandler(BaseHTTPRequestHandler):
    poll_counts: dict[str, int] = {}

    def log_message(self, fmt, *args):
        return

    def _send_json(self, code: int, payload: dict):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/api/pricing":
            return self._send_json(200, {"currency": "USD", "packs": [{"id": "trial", "priceUsd": 3.99, "credits": 35}]})
        if self.path.startswith("/api/v1/jobs/job_ok"):
            c = self.poll_counts.get("job_ok", 0) + 1
            self.poll_counts["job_ok"] = c
            if c == 1:
                return self._send_json(200, {"job": {"id": "job_ok", "status": "running"}})
            return self._send_json(
                200,
                {
                    "job": {
                        "id": "job_ok",
                        "status": "succeeded",
                        "downloadUrl": f"http://127.0.0.1:{self.server.server_port}/api/v1/media/job_ok",
                        "creditsRemaining": 30,
                        "refunded": False,
                    }
                },
            )
        if self.path.startswith("/api/v1/jobs/job_fail"):
            return self._send_json(
                200,
                {
                    "job": {
                        "id": "job_fail",
                        "status": "failed",
                        "refunded": True,
                        "creditsRemaining": 35,
                        "errorMessage": "Upstream timeout",
                    }
                },
            )
        return self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        if body.get("prompt") == "trigger_402":
            return self._send_json(402, {"error": "Insufficient paid credits"})
        if body.get("prompt") == "trigger_fail":
            return self._send_json(202, {"job": {"id": "job_fail", "status": "queued"}})
        return self._send_json(202, {"job": {"id": "job_ok", "status": "queued"}})


class TestPythonAgentTool(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), MockRenderzyHandler)
        cls.port = cls.server.server_port
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_missing_api_key_onboarding_guide(self):
        res = MOD.renderzy_generate_media("minimax-h3", "ocean sunrise", api_key="", base_url=self.base_url)
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], "missing_api_key")
        self.assertIn("https://renderzy.com/account/#api-keys", res["error"])
        self.assertIn("$3.99", res["error"])

    def test_pricing_no_key(self):
        res = MOD.renderzy_get_pricing(base_url=self.base_url)
        self.assertTrue(res["ok"])
        self.assertEqual(res["currency"], "USD")

    def test_async_poll_succeeded(self):
        MockRenderzyHandler.poll_counts.clear()
        res = MOD.renderzy_generate_media(
            "minimax-h3",
            "mountain drone shot",
            api_key="rzy_test_mock",
            base_url=self.base_url,
            poll_interval_sec=0.01,
            max_poll_attempts=5,
        )
        self.assertTrue(res["ok"])
        self.assertEqual(res["status"], "succeeded")
        self.assertIn("?download=1", res["download_url"])
        self.assertEqual(res["credits_remaining"], 30)

    def test_failed_job_auto_refunded_and_402_hint(self):
        fail_res = MOD.renderzy_generate_media(
            "wan-3-0",
            "trigger_fail",
            api_key="rzy_test_mock",
            base_url=self.base_url,
            poll_interval_sec=0.01,
        )
        self.assertFalse(fail_res["ok"])
        self.assertTrue(fail_res["refunded"])

        res_402 = MOD.renderzy_generate_media(
            "minimax-h3",
            "trigger_402",
            api_key="rzy_test_mock",
            base_url=self.base_url,
        )
        self.assertFalse(res_402["ok"])
        self.assertEqual(res_402["status"], "http_402")
        self.assertIn("https://renderzy.com/pricing/#trial", res_402["error"])


if __name__ == "__main__":
    unittest.main()
