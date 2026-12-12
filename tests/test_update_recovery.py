#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Recover the original v0.5 profile without unregistering or clearing storage."""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from test_offline_browser import FIXTURE, Handler, INIT, assert_stored, expect_ready, start


ADDED_HTML = b"<!-- substituted by the test server -->"


class RecoveryHandler(Handler):
    def do_GET(self):
        if self.server.transform_html and "/releases/" in self.path and self.path.endswith("/"):
            self.send_payload(b"<!doctype html><title>Substituted HTML alias</title>", "text/html")
            return
        if self.server.corrupt_binary and self.path.endswith("/launcher.bin"):
            data = Path(self.translate_path(self.path)).read_bytes()
            if self.server.corrupt_binary == "longer":
                data += ADDED_HTML
            else:
                data = b"!" + data[1:]
            self.send_payload(data, "application/octet-stream")
            return
        if (self.server.block_update and self.path.endswith("/sw.js")) or (
            self.server.fail_resource and self.path.endswith("/FreeSerf.wasm") and "/releases/" in self.path
        ):
            self.send_error(503)
            return
        super().do_GET()

    def send_payload(self, data, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def launch(play, browser, profile):
    options = {"viewport": {"width": 1280, "height": 1000}}
    if browser == "chromium":
        options.update(executable_path=shutil.which("chromium"),
                       args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    context = getattr(play, browser).launch_persistent_context(profile, **options)
    context.add_init_script(INIT)
    return context


def seed_save(play, browser, profile, address):
    context = launch(play, browser, profile)
    page = context.pages[0] if context.pages else context.new_page()
    page.goto(address)
    page.get_by_role("button", name="Reload to verify").click(timeout=30000)
    expect(page.locator('[data-offline="shell"]')).to_contain_text("Verified", timeout=15000)
    expect(page.get_by_text("Game data not found", exact=True)).to_be_visible()
    page.locator("#fileInput").set_input_files(FIXTURE)
    start(page)
    page.get_by_role("button", name="Manage saved games").click()
    page.get_by_role("textbox", name="New save name").press_sequentially("Before recovery")
    page.get_by_role("button", name="Save current game").click()
    expect(page.locator("#saveStatus")).to_have_text("Saved to browser storage.")
    page.goto("about:blank")
    context.close()


def recover(play, browser, mode, profile, address, server, app, candidate):
    context = launch(play, browser, profile)
    page = context.pages[0] if context.pages else context.new_page()
    page.goto(address)
    expect(page.locator(".subtitle")).to_contain_text("v0.5 · Staging")
    expect(page.locator('[data-offline="shell"]')).to_contain_text("Verified")
    expect(page.locator('[data-offline="data"]')).to_contain_text("No stored file")
    expect(page.locator('#offlineBackupFile option')).to_contain_text('Before recovery.save')
    installed_scope = page.evaluate("async () => (await navigator.serviceWorker.ready).scope")
    assert installed_scope == address
    server.block_update = mode == "direct"
    server.fail_resource = True
    server.transform_html = True
    shutil.copytree(candidate, app, dirs_exist_ok=True)
    if mode == "direct":
        page.goto(address + "recover/")
    else:
        page.get_by_role("button", name="Check files and updates").click()
        page.once("dialog", lambda dialog: dialog.accept())
        page.get_by_role("button", name="Install verified update").click(timeout=30000)
    expect(page.get_by_role("heading", name="Serf City Test update recovery")).to_be_visible()
    assert page.evaluate("""async () => (await caches.keys())
        .some(name => name.startsWith('serf-city-shell:'))""")
    if mode == "foreground":
        server.cut = True
        page.get_by_role("link", name="Open the verified previous launcher").click()
        expect(page.locator(".subtitle")).to_contain_text("v0.5 · Staging")
        expect(page.locator("#offlineBackupFile option")).to_contain_text("Before recovery.save")
        server.cut = False
        page.goto(address)
    button = page.get_by_role("button", name="Verify and install v0.5.1")
    spec = json.loads((candidate / "sw.js").read_text().splitlines()[0][len("const RELEASE = "):-1])
    launcher = next(file for file in spec["files"] if file["path"] == "index.html")
    url = address + spec["assetRoot"] + launcher["download"]
    original = (candidate / "index.html").read_bytes()
    server.corrupt_binary = "longer"
    button.click()
    expect(page.locator("#recoveryStatus")).to_contain_text("0/16 verified. index.html")
    expect(page.locator("#recoveryStatus")).to_contain_text("File length mismatch")
    diagnostic = json.loads(page.locator("#diagnosticReport").input_value())
    assert diagnostic["revision"] == spec["revision"]
    assert diagnostic["stage"] == "verify bytes"
    assert diagnostic["requestedURL"] == diagnostic["finalURL"] == url
    assert diagnostic["actualBytes"] == launcher["size"] + len(ADDED_HTML)
    assert diagnostic["expectedBytes"] == launcher["size"]
    assert diagnostic["expectedSHA256"] == launcher["hash"]
    assert diagnostic["actualSHA256"] == hashlib.sha256(original + ADDED_HTML).hexdigest()
    assert diagnostic["httpStatus"] == 200 and not diagnostic["redirected"]

    server.corrupt_binary = "same length"
    button.click()
    expect(page.locator("#recoveryStatus")).to_contain_text("SHA-256 does not match this release")
    diagnostic = json.loads(page.locator("#diagnosticReport").input_value())
    assert diagnostic["actualBytes"] == diagnostic["expectedBytes"]
    assert diagnostic["actualSHA256"] != diagnostic["expectedSHA256"]
    server.corrupt_binary = None

    button.click()
    expect(page.locator("#recoveryStatus")).to_contain_text("FreeSerf.wasm · HTTP 503")
    server.fail_resource = False
    button.click()
    expect(page.locator(".subtitle")).to_contain_text("v0.5.1", timeout=30000)
    expect(page.locator('[data-offline="shell"]')).to_contain_text(re.compile("verified", re.I))
    cached = page.evaluate("""async id => {
        const cache = await caches.open('serf-city-shell:' + new URL('./', location.href).href + id);
        return (await cache.keys()).length;
    }""", spec["id"])
    assert cached == len(spec["files"]) + 1
    expect(page.locator("#offlineBackupFile option")).to_contain_text("Before recovery.save")
    assert page.evaluate("async () => (await navigator.serviceWorker.ready).scope") == installed_scope
    page.locator("#keepOriginal").check()
    page.locator("#fileInput").set_input_files(FIXTURE)
    expect_ready(page)
    assert_stored(page, FIXTURE)
    server.cut = True
    page.reload()
    assert page.evaluate("""async () => {
        try {
            await fetch('unavailable.txt', {cache:'no-store'});
            return false;
        } catch {
            return true;
        }
    }""")
    expect_ready(page)
    start(page)
    context.close()
    print(f"{browser} / {mode}: old save, verified recovery, same scope and offline launch passed.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path, help="Original v0.5 staging artifact")
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--browser", choices=("chromium", "webkit"), default="chromium")
    parser.add_argument("--mode", choices=("foreground", "direct"), default="foreground")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as root, tempfile.TemporaryDirectory() as profile, sync_playwright() as play:
        app = Path(root) / "freeserf-tizen"
        shutil.copytree(args.baseline, app)
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(RecoveryHandler, directory=root))
        server.cut = server.interrupt = server.block_update = server.fail_resource = False
        server.transform_html = False
        server.corrupt_binary = None
        Thread(target=server.serve_forever, daemon=True).start()
        address = f"http://127.0.0.1:{server.server_port}/freeserf-tizen/"
        try:
            seed_save(play, args.browser, profile, address)
            recover(play, args.browser, args.mode, profile, address, server, app, args.candidate)
        finally:
            server.shutdown()
            server.server_close()
