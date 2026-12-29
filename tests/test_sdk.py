import json
import os
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from sdk.renderzy import RenderzyClient, RenderzyError  # noqa: E402


class MockRenderzyHandler(BaseHTTPRequestHandler):
    polls = {}

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/api/pricing":
            self._json(200, {"currency": "USD", "packs": [{"id": "trial", "priceUsd": 3.99, "credits": 35}]})
            return
        if self.headers.get("Authorization") != "Bearer rzy_py_test":
            self._json(401, {"error": "Unauthorized"})
            return
        if self.path == "/api/v1/me":
            self._json(200, {"credits": 37, "bonusCredits": 2, "paidCredits": 35, "hasClaimedTrial": True})
            return
        if self.path.startswith("/api/v1/jobs/"):
            job_id = self.path[len("/api/v1/jobs/") :]
            cnt = self.polls.get(job_id, 0) + 1
            self.polls[job_id] = cnt
            if cnt == 1:
                self._json(200, {"ok": True, "job": {"id": job_id, "status": "running", "refunded": False}})
            elif job_id == "job_py_fail":
                self._json(
                    200,
                    {"ok": True, "job": {"id": job_id, "status": "failed", "refunded": True, "errorMessage": "Upstream err"}},
                )
            else:
                base = f"http://127.0.0.1:{self.server.server_port}"
                self._json(
                    200,
                    {
                        "ok": True,
                        "job": {
                            "id": job_id,
                            "status": "succeeded",
                            "refunded": False,
                            "downloadUrl": f"{base}/api/v1/media/{job_id}",
                        },
                    },
                )
            return
        if self.path == "/api/v1/media/job_py_ok?download=1":
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.end_headers()
            self.wfile.write(b"PY_MOCK_MP4")
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.headers.get("Authorization") != "Bearer rzy_py_test":
            self._json(401, {"error": "Unauthorized"})
            return
        if self.path == "/api/v1/generate":
            ln = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(ln).decode("utf-8"))
            if "NO_CREDITS" in body["prompt"]:
                self._json(402, {"error": "Not enough credits"})
                return
            job_id = "job_py_fail" if "FAIL_ME" in body["prompt"] else "job_py_ok"
            self.polls[job_id] = 0
            self._json(202, {"ok": True, "job": {"id": job_id, "status": "queued", "costCredits": 5}})
            return
        self.send_response(404)
        self.end_headers()

    def _json(self, code, payload):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode("utf-8"))


class TestRenderzyPythonSdk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        MockRenderzyHandler.polls = {}
        cls.server = HTTPServer(("127.0.0.1", 0), MockRenderzyHandler)
        cls.base_url = f"http://127.0.0.1:{cls.server.server_port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_pricing_and_missing_key_guard(self):
        anon = RenderzyClient(api_key="", base_url=self.base_url)
        self.assertEqual(anon.get_pricing()["currency"], "USD")
        with self.assertRaises(RenderzyError) as ctx:
            anon.get_balance()
        self.assertEqual(ctx.exception.status, 401)
        self.assertIn("/account/#api-keys", str(ctx.exception))

    def test_balance_generate_wait_download(self):
        client = RenderzyClient(api_key="rzy_py_test", base_url=self.base_url)
        bal = client.get_balance()
        self.assertEqual(bal.paid_credits, 35)
        job = client.generate_and_wait(
            "minimax-h3",
            "Minimalist product shot",
            {"resolution": "768P-lite", "duration": 5},
            initial_delay_s=0.01,
            max_delay_s=0.02,
            max_attempts=5,
        )
        self.assertEqual(job.status, "succeeded")
        self.assertEqual(client.download_media(job), b"PY_MOCK_MP4")

    def test_failed_refunded_and_402_hints(self):
        client = RenderzyClient(api_key="rzy_py_test", base_url=self.base_url)
        with self.assertRaises(RenderzyError) as ctx_fail:
            client.generate_and_wait(
                "minimax-h3",
                "FAIL_ME clip",
                initial_delay_s=0.01,
                max_delay_s=0.02,
                max_attempts=5,
            )
        self.assertTrue(ctx_fail.exception.refunded)

        with self.assertRaises(RenderzyError) as ctx_402:
            client.generate("minimax-h3", "NO_CREDITS clip")
        self.assertEqual(ctx_402.exception.status, 402)
        self.assertIn("pricing/#trial", str(ctx_402.exception))


if __name__ == "__main__":
    unittest.main()
