import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from renderzy_client import fetch_pricing


class TestLivePricing(unittest.TestCase):
    def test_fetch_pricing_schema(self):
        data = fetch_pricing()
        self.assertEqual(data["currency"], "USD")
        self.assertGreaterEqual(len(data["packs"]), 4)
        slugs = {m["slug"] for m in data["models"]}
        self.assertTrue({"minimax-h3", "happywan", "wan-3-0", "seedream-5-5"}.issubset(slugs))


if __name__ == "__main__":
    unittest.main()
