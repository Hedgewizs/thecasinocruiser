#!/usr/bin/env python3
"""Contract tests for the cruise loyalty & ship comp directory.

Run from the repo root:
    python3 -m unittest tests.test_ships_directory -v

These tests are intentionally strict about provenance.  They do not attempt to
re-check the live operator pages; they check that every published claim carries
an official URL, a checked date, a scope/period, and that unknown values are
marked unavailable rather than invented.
"""
import json
import os
import re
import socket
import subprocess
import sys
import time
import unittest
import urllib.request
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "ships.json")
HTML = os.path.join(ROOT, "ships.html")
SITEMAP = os.path.join(ROOT, "sitemap.xml")

HUB = "https://iamthecasino.com/articles/casino/advantage-plays.html"
BRIDGE = "#comp-ev-bridge"
CTA_HEADING = "Offline Casino AP Cheat Sheet & Comp Cruise Deals"

REQUIRED_LINES = {
    "royal-caribbean": "Club Royale",
    "celebrity-cruises": "Blue Chip Club",
    "norwegian-cruise-line": "Casinos at Sea",
    "carnival-cruise-line": "Carnival Players Club",
    "princess-cruises": "Princess Players Advantage",
}
OFFICIAL_DOMAINS = {
    "royal-caribbean": "royalcaribbean.com",
    "celebrity-cruises": "celebritycruises.com",
    "norwegian-cruise-line": "ncl.com",
    "carnival-cruise-line": "carnival.com",
    "princess-cruises": "princess.com",
}


class _Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.text = []
        self.attrs = []
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        self.attrs.append((tag, dict(attrs)))
        if tag == "script":
            self.scripts.append(dict(attrs).get("src"))

    def handle_data(self, data):
        self.text.append(data)


def load():
    with open(DATA, encoding="utf-8") as fh:
        return json.load(fh)


def html_text():
    with open(HTML, encoding="utf-8") as fh:
        raw = fh.read()
    p = _Text()
    p.feed(raw)
    return raw, " ".join(p.text), p.attrs, p.scripts


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class DataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = load()

    def test_roster_preserved(self):
        # The directory must not damage the sailing finder's roster contract.
        lines = [k for k in self.data if not k.startswith("_")]
        self.assertEqual(len(lines), 9)
        self.assertEqual(sum(len(self.data[k]) for k in lines), 178)

    def test_five_programs(self):
        progs = self.data.get("_programs")
        self.assertIsInstance(progs, list)
        self.assertEqual(len(progs), 5)
        by_line = {p["line"]: p for p in progs}
        self.assertEqual(set(by_line), set(REQUIRED_LINES))
        for line, name in REQUIRED_LINES.items():
            self.assertIn(name.lower(), by_line[line]["program_name"].lower())

    def test_each_program_has_provenance(self):
        for p in self.data["_programs"]:
            with self.subTest(program=p["program_name"]):
                self.assertTrue(p["official_url"].startswith("https://"))
                self.assertIn(OFFICIAL_DOMAINS[p["line"]], p["official_url"])
                self.assertRegex(p["checked"], r"^\d{4}-\d{2}-\d{2}$")
                self.assertTrue(p["scope"].strip())
                self.assertTrue(p["period"].strip())
                self.assertIn(p["status"], {"Verified", "Verified — partial"})
                self.assertTrue(p["unknowns"], "unknowns must be explicit")
                for u in p["unknowns"]:
                    self.assertTrue(u.strip())

    def test_tiers_are_numeric_and_ordered(self):
        for p in self.data["_programs"]:
            tiers = p.get("tiers") or []
            if not tiers:
                self.assertTrue(
                    p.get("tiers_unavailable", "").strip(),
                    f"{p['program_name']} needs tiers or an explicit unavailable marker",
                )
                continue
            points = []
            for t in tiers:
                self.assertTrue(t["name"].strip())
                self.assertIsInstance(t["threshold_points"], int)
                self.assertGreaterEqual(t["threshold_points"], 1)
                points.append(t["threshold_points"])
            self.assertEqual(points, sorted(points), "tiers must ascend")

    def test_earning_rates_are_labeled(self):
        for p in self.data["_programs"]:
            for e in p.get("earning", []):
                self.assertTrue(e["game"].strip())
                self.assertTrue(e["basis"].strip())
                self.assertTrue(e["rate"].strip())
                # Every numeric conversion must carry its own basis; table
                # games without a published conversion must be null.
                if e.get("dollars_per_point") is not None:
                    self.assertIsInstance(e["dollars_per_point"], (int, float))
                    self.assertGreater(e["dollars_per_point"], 0)

    def test_comp_ev_links_follow_hub_contract(self):
        for p in self.data["_programs"]:
            ev = p.get("comp_ev")
            self.assertIsNotNone(ev, f"{p['program_name']} needs a comp_ev block")
            self.assertEqual(ev["base_url"], HUB + BRIDGE)
            if ev.get("compCoinIn") is not None:
                self.assertIn("compCoinIn=", ev["url"])
                self.assertIn("compHouseEdge=", ev["url"])
                self.assertIn(BRIDGE, ev["url"])
                self.assertTrue(ev["edge_label"].strip())
                self.assertIn("assumption", ev["edge_label"].lower())
                self.assertIn("not a program", ev["edge_label"].lower())
                # Same measurement basis: annual tier threshold x game coin-in/point.
                self.assertAlmostEqual(
                    ev["compCoinIn"],
                    ev["threshold_points"] * ev["dollars_per_point"],
                    places=2,
                )
                self.assertTrue(ev["annual_basis"])
            else:
                # No verified conversion: manual input only, no invented params.
                self.assertEqual(ev["url"], HUB + BRIDGE)
                self.assertNotIn("compCoinIn=", ev["url"])
                self.assertNotIn("compHouseEdge=", ev["url"])
                self.assertIn("annual", ev["manual_note"].lower())

    def test_ship_entries_are_attributed_or_absent(self):
        for p in self.data["_programs"]:
            for s in p.get("ship_entries", []):
                self.assertTrue(s["ship"].strip())
                self.assertIn(s["status"], {"Reported", "Verify Onboard"})
                self.assertTrue(s["source"].strip())
                self.assertTrue(s["note"].strip())
                # A ship-specific entry may not smuggle in a new rate or tier.
                self.assertNotIn("house_edge", s)
                self.assertNotIn("threshold_points", s)

    def test_tier_comp_ev_contract(self):
        """Every published tier gets its own Calculate Comp-EV control.

        A tier may carry query parameters only when its threshold, conversion
        rate, currency and period are all verified on the same annual basis.
        Otherwise the control opens manual-input mode and states why.
        """
        for p in self.data["_programs"]:
            for t in p.get("tiers", []):
                with self.subTest(program=p["program_name"], tier=t["name"]):
                    ev = t.get("comp_ev")
                    self.assertIsNotNone(ev, "tier needs a comp_ev block")
                    self.assertIn(ev["mode"], {"calculated", "manual"})
                    if ev["mode"] == "calculated":
                        self.assertEqual(ev["currency"], "USD")
                        self.assertEqual(ev["basis"], "annual")
                        self.assertTrue(ev["currency_basis"].strip())
                        self.assertIn("compCoinIn=", ev["url"])
                        self.assertIn("compHouseEdge=", ev["url"])
                        self.assertIn(BRIDGE, ev["url"])
                        self.assertAlmostEqual(
                            ev["compCoinIn"],
                            t["threshold_points"] * ev["dollars_per_point"],
                            places=2,
                        )
                        self.assertIn("illustrative", ev["edge_label"].lower())
                        self.assertIn("not a program", ev["edge_label"].lower())
                        self.assertTrue(ev["edge_basis"].strip())
                        self.assertIn("annual", ev["annual_basis"].lower())
                        self.assertIn("not a per-trip", ev["annual_basis"].lower())
                    else:
                        self.assertEqual(ev["url"], HUB + BRIDGE)
                        self.assertNotIn("compCoinIn=", ev["url"])
                        self.assertNotIn("compHouseEdge=", ev["url"])
                        self.assertTrue(ev["manual_reason"].strip())

    def test_zero_or_free_tier_is_manual(self):
        for p in self.data["_programs"]:
            for t in p.get("tiers", []):
                if t["threshold_points"] <= 0:
                    ev = t["comp_ev"]
                    self.assertEqual(ev["mode"], "manual")
                    self.assertIn("no expected gambling", ev["manual_reason"].lower())

    def test_calculated_tiers_match_verified_line_data(self):
        for p in self.data["_programs"]:
            line_ev = p.get("comp_ev") or {}
            line_calculated = line_ev.get("compCoinIn") is not None
            for t in p.get("tiers", []):
                self.assertEqual(
                    t["comp_ev"]["mode"] == "calculated",
                    line_calculated,
                    f"{p['program_name']} tier {t['name']} must follow the line-level verified/manual state",
                )


class HtmlTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw, cls.text, cls.attrs, cls.scripts = html_text()

    def test_title_and_meta(self):
        self.assertIn("Cruise Loyalty", self.text)
        self.assertIn("ship comp", self.text.lower())
        self.assertIn('name="description"', self.raw)

    def test_nav_active(self):
        nav = [a for t, a in self.attrs if t == "a" and a.get("href") == "ships.html"]
        self.assertTrue(nav)
        self.assertTrue(any("active" in a.get("class", "") for a in nav))

    def test_fetches_local_json(self):
        self.assertIn("data/ships.json", self.raw)
        self.assertIn("fetch(", self.raw)

    def test_no_remote_scripts(self):
        allowed = {
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://www.googletagmanager.com/gtag/js",
        }
        for src in self.scripts:
            if not src:
                continue
            if src.startswith("http"):
                self.assertTrue(
                    any(src.startswith(a) for a in allowed),
                    f"unexpected remote script breaks offline: {src}",
                )

    def test_cta_heading_exact(self):
        self.assertIn(CTA_HEADING, self.text)

    def test_cta_uses_existing_endpoint_only(self):
        # The only subscriber endpoint allowed is the existing Substack.
        self.assertIn("iamthecasinocombethehouse.substack.com", self.raw)
        self.assertNotIn("TODO", self.raw)
        self.assertNotIn("REPLACE_ME", self.raw)

    def test_reported_and_verify_labels(self):
        self.assertIn("Reported", self.text)
        self.assertIn("Verify Onboard", self.text)

    def test_unavailable_language(self):
        self.assertIn("Unavailable", self.text)
        self.assertIn("not published", self.text.lower())

    def test_comp_ev_bridge_contract_visible(self):
        self.assertIn("comp-ev-bridge", self.raw)
        self.assertIn("compCoinIn", self.raw)
        self.assertIn("compHouseEdge", self.raw)

    def test_hub_directory_internal_link(self):
        # Obvious internal link to the hub directory, without duplicating its
        # casino list on this cruise page.
        self.assertIn('href="https://iamthecasino.com/directory/"', self.raw)
        self.assertIn("does not duplicate", self.text.lower())

    def test_roster_is_context_not_venue_listing(self):
        self.assertIn("not a venue listing", self.text.lower())
        self.assertIn("context", self.text.lower())

    def test_no_clickable_operator_anchors(self):
        for tag, attrs in self.attrs:
            if tag != "a":
                continue
            href = attrs.get("href", "")
            for domain in OFFICIAL_DOMAINS.values():
                self.assertNotIn(
                    domain,
                    href,
                    f"operator verification URL must stay non-clickable: {href}",
                )

    def test_no_new_unpaid_external_anchors(self):
        allowed_hosts = {
            "iamthecasino.com",
            "iamthecasinocombethehouse.substack.com",
        }
        for tag, attrs in self.attrs:
            if tag != "a":
                continue
            href = attrs.get("href", "")
            if not href.startswith("http"):
                continue
            host = href.split("://", 1)[1].split("/", 1)[0].split(":", 1)[0]
            self.assertIn(
                host,
                allowed_hosts,
                f"unpaid external anchor is not allowed: {href}",
            )

    def test_stale_2022_copy_fixed(self):
        self.assertNotIn("2022 tier-chart", self.text)
        self.assertIn("2019", self.text)

    def test_report_correction_mailto(self):
        self.assertIn("Report a correction", self.text)
        self.assertIn("mailto:contact@iamthecasino.com?subject=Cruise%20directory%20correction", self.raw)

    def test_sitemap_has_ships(self):
        with open(SITEMAP, encoding="utf-8") as fh:
            sitemap = fh.read()
        self.assertIn("https://cruise.iamthecasino.com/ships.html", sitemap)


class StaticServingTests(unittest.TestCase):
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
                        return
            except Exception:
                time.sleep(0.2)
        raise RuntimeError("static server did not start")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)

    def test_ships_html_served(self):
        with urllib.request.urlopen(
            f"http://127.0.0.1:{self.port}/ships.html", timeout=5
        ) as r:
            body = r.read().decode("utf-8")
        self.assertEqual(r.status, 200)
        self.assertIn(CTA_HEADING, body)

    def test_ships_json_served_and_parses(self):
        with urllib.request.urlopen(
            f"http://127.0.0.1:{self.port}/data/ships.json", timeout=5
        ) as r:
            body = r.read().decode("utf-8")
        self.assertEqual(r.status, 200)
        parsed = json.loads(body)
        self.assertEqual(len(parsed["_programs"]), 5)


if __name__ == "__main__":
    unittest.main(verbosity=2)
