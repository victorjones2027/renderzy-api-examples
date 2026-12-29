import json
import os
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OWU_DIR = os.path.join(REPO_ROOT, "examples", "open-webui-tool")
if OWU_DIR not in sys.path:
    sys.path.insert(0, OWU_DIR)

from renderzy_video_tool import Tools  # noqa: E402


class MockOwuHandler(BaseHTTPRequestHandler):
    polls = {}

    def log_message(self, *args):
        pass

    def _json(self, code, payload):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode("utf-8"))

    def do_GET(self):
        if self.path == "/api/pricing":
            self._json(200, {"currency": "USD", "packs": [{"id": "trial", "priceUsd": 3.99, "credits": 35}]})
            return
        if self.headers.get("Authorization") != "Bearer rzy_owu_test":
            self._json(401, {"error": "Unauthorized"})
            return
        if self.path == "/api/v1/me":
            self._json(200, {"paidCredits": 35, "bonusCredits": 2})
            return
        if self.path.startswith("/api/v1/jobs/"):
            jid = self.path[len("/api/v1/jobs/") :]
            cnt = self.polls.get(jid, 0) + 1
            self.polls[jid] = cnt
            if cnt == 1:
                self._json(200, {"ok": True, "job": {"id": jid, "status": "running", "refunded": False}})
            elif jid == "job_owu_fail":
                self._json(200, {"ok": True, "job": {"id": jid, "status": "failed", "refunded": True, "errorMessage": "Upstream err"}})
            else:
                self._json(200, {"ok": True, "job": {"id": jid, "status": "succeeded", "refunded": False, "downloadUrl": f"https://renderzy.com/api/v1/media/{jid}"}})
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.headers.get("Authorization") != "Bearer rzy_owu_test":
            self._json(401, {"error": "Unauthorized"})
            return
        ln = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(ln).decode("utf-8"))
        if self.path == "/api/v1/generate":
            if body["modelSlug"] == "seedream-5-5":
                self._json(200, {"ok": True, "job": {"id": "job_owu_img", "status": "succeeded", "downloadUrl": "https://renderzy.com/api/v1/media/job_owu_img"}})
                return
            jid = "job_owu_fail" if "FAIL" in body["prompt"] else "job_owu_vid"
            self.polls[jid] = 0
            self._json(202, {"ok": True, "job": {"id": jid, "status": "queued"}})
            return
        self.send_response(404)
        self.end_headers()


class TestOpenWebUITool(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        MockOwuHandler.polls = {}
        cls.server = HTTPServer(("127.0.0.1", 0), MockOwuHandler)
        cls.base_url = f"http://127.0.0.1:{cls.server.server_port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_balance_video_image_and_refund(self):
        tool = Tools()
        tool.valves.RENDERZY_BASE_URL = self.base_url
        tool.valves.POLL_INTERVAL_SECONDS = 0
        tool.valves.MAX_POLLS = 4

        msg_anon = tool.check_renderzy_balance()
        self.assertIn("$3.99", msg_anon)

        tool.valves.RENDERZY_API_KEY = "rzy_owu_test"
        self.assertIn("35 paid credits", tool.check_renderzy_balance())

        vid_msg = tool.generate_ai_video("Sunrise coffee dripper", model_slug="minimax-h3")
        self.assertIn("job_owu_vid", vid_msg)
        self.assertIn("download=1", vid_msg)

        fail_msg = tool.generate_ai_video("FAIL test", model_slug="minimax-h3")
        self.assertIn("auto_refunded=True", fail_msg)

        img_msg = tool.generate_ai_image("Minimalist cup", model_slug="seedream-5-5")
        self.assertIn("job_owu_img", img_msg)


if __name__ == "__main__":
    unittest.main()
