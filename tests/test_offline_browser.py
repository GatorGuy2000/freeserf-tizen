#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Real Chromium service worker, IndexedDB and SDL/Wasm with synthetic data."""
import argparse
import base64
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import tempfile
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from test_save_browser import BOOT, exercise, exercise_after_restart, exercise_visibility, original_fixture

FIXTURE = original_fixture()
OTHER = original_fixture("SPAF.PA", compressed=True)
INIT = """{
    let factory;
    let plugged = false;
    Object.defineProperty(globalThis, 'FreeSerf', { configurable: true,
        get: () => factory,
        set(value) {
            factory = value;
            if (plugged) return;
            plugged = true;
            """ + BOOT + """
        }
    });
    const raf = requestAnimationFrame;
    window.requestAnimationFrame = cb => setTimeout(() => raf.call(window, cb), 70);
}"""


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.server.cut or (self.server.interrupt and self.path.endswith('FreeSerf.wasm')):
            self.close_connection = True
            return
        if self.path == '/freeserf-tizen/index.html':
            self.send_response(307)
            self.send_header('Location', '/freeserf-tizen/')
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, *args):
        pass


def digest(data):
    return "sha256-" + base64.b64encode(hashlib.sha256(data).digest()).decode()


def variant(directory):
    files = {}
    worker, code = (directory / "sw.js").read_text().split("\n", 1)
    spec = json.loads(worker.removeprefix("const RELEASE = ").removesuffix(";"))
    for entry in spec["files"]:
        files[entry["path"]] = (directory / entry["path"]).read_bytes()
    test_assets = "releases/synthetic-update/"
    html = files["index.html"].decode().replace(spec["assetRoot"], test_assets)
    html = html.replace("FreeSerf · v0.5.1", "FreeSerf · v0.5.1 update")
    spec["assetRoot"] = test_assets
    for name, append in (("FreeSerf.js", b"\n// Test update\n"),
                         ("FreeSerf.wasm", b"\x00\x02\x01B")):
        original = files[name]
        files[name] = original + append
        html = html.replace(digest(original), digest(files[name]))
    files["index.html"] = html.encode()
    for entry in spec["files"]:
        asset = files[entry["path"]]
        entry["hash"] = hashlib.sha256(asset).hexdigest()
        entry["size"] = len(asset)
    spec["id"] = hashlib.sha256(json.dumps(spec["files"]).encode()).hexdigest()
    files["sw.js"] = ("const RELEASE = " + json.dumps(spec) + ";\n" + code).encode()
    return files, spec["assetRoot"]


def prepare_context(play, profile, offline=False):
    context = play.chromium.launch_persistent_context(
        profile, executable_path=shutil.which("chromium"),
        viewport={"width": 1280, "height": 1000},
        permissions=["clipboard-read", "clipboard-write"], accept_downloads=True,
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"], offline=offline)
    context.add_init_script(INIT)
    return context


def online_check(page):
    page.get_by_role("button", name="Check files and updates").click()


def expect_ready(page):
    try:
        expect(page.locator("#offlineReady")).to_have_text("Ready for offline play on this device.", timeout=30000)
    except AssertionError:
        print(page.locator("#offlinePanel").inner_text(), flush=True)
        raise


def start(page):
    page.get_by_role("button", name="Start game").click(timeout=15000)
    expect(page.locator("body")).to_have_class(re.compile(r"\bplaying\b"), timeout=15000)


def change(ctx, server, offline):
    server.cut = offline
    ctx.set_offline(offline)


def assert_stored(page, fixture):
    saved = page.evaluate("""async () => {
        const { name, bytes } = await readPrivateData();
        return { name, bytes: Array.from(new Uint8Array(bytes)) };
    }""")
    assert saved["name"] == fixture["name"] and bytes(saved["bytes"]) == fixture["buffer"]


def run(play, profile, server, app, address):
    replacement, replacement_assets = variant(app)
    original = {name: (app / name).read_bytes() for name in replacement}
    context = prepare_context(play, profile)
    page = context.new_page()
    page.goto(address)
    expect(page.get_by_text("Game data not found", exact=True)).to_be_visible(timeout=15000)
    page.get_by_role("button", name="Reload to verify").click(timeout=30000)
    expect(page.locator('[data-offline="shell"]')).to_contain_text("Verified", timeout=15000)
    assert page.evaluate("async () => (await navigator.serviceWorker.ready).scope") == address
    # The very same raw file is accepted manually and with persistence enabled.
    page.locator("#fileInput").set_input_files(FIXTURE)
    expect(page.locator("#statusText")).to_have_text("Game data ready")
    expect(page.locator('[data-offline="data"]')).to_contain_text("No stored file")
    page.locator("#offlineChoose").click()
    page.locator("#keepOriginal").check()
    page.locator("#fileInput").set_input_files({**FIXTURE, "buffer": FIXTURE["buffer"][:-1]})
    expect(page.locator("#statusText")).to_contain_text("invalid or incomplete")
    page.locator("#fileInput").set_input_files(FIXTURE)
    expect_ready(page)
    assert_stored(page, FIXTURE)

    # Abort a real write transaction after its put, preserving the prior copy.
    page.evaluate("""() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(...args) {
            const request = put.apply(this, args);
            if (this.name === 'original') request.addEventListener('success', () => this.transaction.abort());
            return request;
        };
    }""")
    page.locator("#offlineChoose").click()
    page.locator("#keepOriginal").check()
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#fileInput").set_input_files(OTHER)
    expect(page.locator("#statusText")).to_contain_text("original-data transaction")
    assert_stored(page, FIXTURE)
    page.reload()
    expect_ready(page)
    page.locator("#offlineChoose").click()
    page.locator("#keepOriginal").check()
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#fileInput").set_input_files(OTHER)
    expect(page.locator('[data-offline="data"]')).to_contain_text("SPAF.PA")
    expect_ready(page)
    assert_stored(page, OTHER)

    change(context, server, True)
    page.reload()
    expect_ready(page)
    assert page.evaluate("""async url => fetch(url, {cache:'no-store'})
        .then(() => false, () => true)""", address + "../outside-verification")
    start(page)
    exercise_visibility(page)
    saves = exercise(page, "chromium")
    print("Offline startup, input, save operations, resize, and lifecycle passed.", flush=True)
    page.close()
    context.close()

    context = prepare_context(play, profile, offline=True)
    page = context.pages[0]
    page.on("console", lambda message: print(message.text, flush=True)
            if message.text.startswith("Could not open browser save storage") else None)
    page.goto(address)
    expect_ready(page)
    assert_stored(page, OTHER)
    start(page)
    exercise_after_restart(page, saves)
    page.close()
    page = context.new_page()
    page.goto(address)
    expect_ready(page)
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="Remove stored original").click()
    expect(page.locator('[data-offline="data"]')).to_contain_text("No stored file")
    page.reload()
    expect(page.get_by_text("Game data not found", exact=True)).to_be_visible()
    page.locator("#offlineBackupFile").select_option("Alpha revised.save")
    with page.expect_download() as backup:
        page.get_by_role("button", name="Export save backup").click()
    assert Path(backup.value.path()).read_bytes() == saves[0]
    page.locator("#keepOriginal").check()
    page.locator("#fileInput").set_input_files(FIXTURE)
    expect_ready(page)

    # Missing loader while offline must not be replaced with HTTP-cached data.
    assert page.evaluate("""async url => {
        const name = (await caches.keys()).find(key => key.startsWith('serf-city-shell:'));
        return (await caches.open(name)).delete(url);
    }""", address + "index.html")
    assert page.reload().status == 503
    expect(page.get_by_role("heading", name="Application files unavailable")).to_be_visible()
    change(context, server, False)
    page.reload()
    expect_ready(page)
    print("Offline browser restart, eviction recovery and private-data reimport passed.", flush=True)

    # Serve an update with one incorrect asset, then interrupt its Wasm download.
    immutable = app / replacement_assets
    for name, value in replacement.items():
        if name != "sw.js":
            target = immutable / ('launcher.bin' if name == 'index.html' else name)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(value)
    (app / "sw.js").write_bytes(replacement["sw.js"])
    # The normal URLs deliberately continue serving the old release.
    (immutable / "FreeSerf.js").write_bytes(original["FreeSerf.js"])
    online_check(page)
    expect(page.locator("#offlineUpdateStatus")).to_contain_text("did not complete", timeout=30000)
    page.get_by_text("Update diagnostics", exact=True).click()
    expect(page.locator("#offlineDiagnostics")).to_contain_text("FreeSerf.js")
    expect(page.locator("#offlineDiagnostics")).to_contain_text("release inventory")
    (immutable / "FreeSerf.js").write_bytes(replacement["FreeSerf.js"])
    server.interrupt = True
    online_check(page)
    expect(page.locator("#offlineUpdateStatus")).to_contain_text("did not complete", timeout=30000)
    assert "v0.5.1 update" not in page.locator(".subtitle").inner_text()
    server.interrupt = False

    online_check(page)
    expect(page.locator("#offlineUpdate")).to_be_visible(timeout=30000)
    other = context.new_page()
    other.goto(address)
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#offlineUpdate").click()
    expect(page.locator("#offlineMessage")).to_contain_text("Close other")
    other.close()
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#offlineUpdate").click()
    expect(page.locator(".subtitle")).to_contain_text("v0.5.1 update", timeout=30000)
    expect_ready(page)
    assert page.evaluate("""async () => (await caches.keys())
        .filter(name => name.startsWith('serf-city-shell:')).length""") == 2
    change(context, server, True)
    page.reload()
    expect_ready(page)
    start(page)
    exercise_after_restart(page, saves)
    page.close()

    # Redeploy the prior packaged worker. Its complete cache can be reused.
    for name, value in original.items():
        (app / name).write_bytes(value)
    change(context, server, False)
    page = context.new_page()
    page.goto(address)
    online_check(page)
    expect(page.locator("#offlineUpdate")).to_be_visible(timeout=30000)
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#offlineUpdate").click()
    expect(page.locator(".subtitle")).not_to_contain_text("v0.5.1 update", timeout=30000)
    expect_ready(page)
    context.close()
    print("Integrity failure, interrupted update, controlled activation, preservation and rollback passed.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifact", type=Path, help="Directory produced by package-pages.py")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as root, tempfile.TemporaryDirectory() as profile, sync_playwright() as play:
        app = Path(root) / "freeserf-tizen"
        shutil.copytree(args.artifact, app)
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=root))
        server.cut = server.interrupt = False
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            run(play, profile, server, app, f"http://127.0.0.1:{server.server_port}/freeserf-tizen/")
        finally:
            server.shutdown()
            server.server_close()
