#!/usr/bin/env python3
"""Real-browser contract tests for the cruise loyalty directory.

Run with a Python environment that has Playwright installed:
    python -m unittest tests.test_ships_browser -v

The tests are skipped when Playwright or its Chromium build is unavailable, so
the ordinary static suite remains runnable in a minimal checkout.
"""
import json
import os
import socket
import subprocess
import sys
import time
import unittest
import urllib.request

try:
    from playwright.sync_api import sync_playwright
except Exception:  # pragma: no cover - optional dependency
    sync_playwright = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OPERATOR_DOMAINS = {
    "royalcaribbean.com",
    "celebritycruises.com",
    "ncl.com",
    "carnival.com",
    "princess.com",
}
HUB = "https://iamthecasino.com/articles/casino/advantage-plays.html"
BRIDGE = "#comp-ev-bridge"


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


@unittest.skipIf(sync_playwright is None, "Playwright is not installed")
class BrowserDirectoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.proc = subprocess.Popen(
            [sys.executable, "-m", "http.server", str(cls.port), "--bind", "127.0.0.1"],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        deadline = time.time() + 10
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(
                    f"http://127.0.0.1:{cls.port}/ships.html", timeout=2
                ) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError("static server did not start")

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page()
        cls.page.goto(f"http://127.0.0.1:{cls.port}/ships.html", wait_until="networkidle")
        cls.page.wait_for_selector(".program-card")

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.proc.terminate()
        cls.proc.wait(timeout=5)

    def test_five_program_cards_render(self):
        self.assertEqual(self.page.locator(".program-card").count(), 5)

    def test_hub_directory_link_visible(self):
        link = self.page.locator('a[href="https://iamthecasino.com/directory/"]')
        self.assertEqual(link.count(), 1)
        self.assertTrue(link.first.is_visible())

    def test_roster_context_visible(self):
        body = self.page.locator("body").inner_text().lower()
        self.assertIn("not a venue listing", body)
        self.assertIn("context", body)

    def test_no_rendered_operator_anchors(self):
        hrefs = self.page.eval_on_selector_all(
            "a[href]", "els => els.map(e => e.getAttribute('href'))"
        )
        for href in hrefs:
            for domain in OPERATOR_DOMAINS:
                self.assertNotIn(domain, href, f"operator URL rendered as anchor: {href}")

    def test_per_tier_calculate_links_render(self):
        links = self.page.locator(".tier-comp-ev a")
        self.assertGreater(links.count(), 0)
        texts = links.all_inner_texts()
        self.assertTrue(any("Calculate Comp-EV" in t for t in texts))

    def test_verified_tiers_carry_parameters(self):
        hrefs = self.page.eval_on_selector_all(
            ".tier-comp-ev a[href]", "els => els.map(e => e.getAttribute('href'))"
        )
        computed = [h for h in hrefs if "compCoinIn=" in h]
        self.assertGreater(len(computed), 0)
        for href in computed:
            self.assertIn("compHouseEdge=", href)
            self.assertIn(BRIDGE, href)

    def test_manual_tiers_have_no_parameters(self):
        hrefs = self.page.eval_on_selector_all(
            ".tier-comp-ev a[href]", "els => els.map(e => e.getAttribute('href'))"
        )
        manual = [h for h in hrefs if "compCoinIn=" not in h]
        self.assertGreater(len(manual), 0)
        for href in manual:
            self.assertEqual(href, HUB + BRIDGE)

    def test_manual_tier_reason_is_visible(self):
        text = " ".join(self.page.locator(".tier-comp-ev").all_inner_texts()).lower()
        self.assertIn("manual", text)
        self.assertIn("annual", text)

    def test_line_level_controls_still_render(self):
        self.assertGreater(self.page.locator(".comp-ev a").count(), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
