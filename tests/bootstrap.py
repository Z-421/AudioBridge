"""Load the production loopback page once and check that Python exits."""

import os
from pathlib import Path
import subprocess, sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    tab = browser.new_page()
    proc = subprocess.Popen(
        [sys.executable, str(root / "listen.py")], stdout=subprocess.PIPE, text=True
    )
    try:
        assert "ready" in proc.stdout.readline()
        response = tab.goto("http://127.0.0.1:8765/")
        assert response.status == 200
        assert proc.wait(timeout=5) == 0
        assert tab.evaluate(
            'typeof pack==="function" && typeof $("prepare").onclick==="function"'
        )
        assert tab.evaluate("getComputedStyle(document.body).display") == "grid"
        assert tab.is_visible("#prepare")
        print("PASS single page bootstrap, bundled script & style, process exited")
    finally:
        if proc.poll() is None:
            proc.terminate()
        browser.close()
