#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Optional Playwright regression with the production WASM and SDL loop."""
import argparse
import base64
from contextlib import contextmanager
from functools import partial
import gzip
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import shutil
import struct
import tempfile
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SAVE = gzip.decompress((ROOT / "tests/fixtures/keyboard-game.save.gz").read_bytes())

# Supply only synthetic animation metadata and a native-generated save.
# The real main(), game loop, SDL bindings and storage bridge all run.
BOOT = r"""
const realFactory = FreeSerf;
FreeSerf = async options => {
    const engine = await realFactory(options);
    if (!options.canvas) return engine;
    window.testEngine = engine;
    const start = engine.callMain;
    engine.callMain = args => {
        for (const name of engine.FS.readdir('/data')) {
            if (/^SPA[EDFU]\.PA$/.test(name)) engine.FS.unlink('/data/' + name);
        }
        engine.FS.mkdirTree('/data/animation');
        engine.FS.writeFile('/data/meta.ini', '[general]\nname=SDL test fixture\n');
        engine.FS.writeFile('/data/animation/meta.ini', '[general]\n');
        for (let i = 0; i < 200; i++) {
            const path = '/data/animation/' + String(i).padStart(3, '0') + '.ini';
            engine.FS.writeFile(path, '[general]\ncount=0\n');
        }
        engine.FS.writeFile('/fixture.save', Uint8Array.from(atob('__DATA__'), c => c.charCodeAt(0)));
        return start([...args, '-d', '5', '-l', '/fixture.save']);
    };
    return engine;
};
""".replace("__DATA__", base64.b64encode(SAVE).decode("ascii"))


def original_fixture(name="SPAE.PA", compressed=False):
    prefix = 4 if compressed else 8
    end = prefix + 4000 * 8
    data = bytearray(end + 804)
    endian = ">" if compressed else "<"
    struct.pack_into(endian + "I", data, prefix - 4, 4000)
    struct.pack_into(endian + "II", data, prefix + 8, 804, end)
    struct.pack_into(">" + "I" * 201, data, end, 804, *([800] * 200))
    if compressed:
        data = b"TPWM" + struct.pack("<H", len(data)) + b"".join(
            b"\0" + data[i:i + 8] for i in range(0, len(data), 8))
    return {"name": name, "mimeType": "application/octet-stream", "buffer": bytes(data)}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve_web(directory=ROOT / "web", subpath=""):
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(QuietServer, directory=directory)
    )
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/{subpath}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def start_game(context, address):
    def instrument(route):
        response = route.fetch()
        route.fulfill(response=response, body=BOOT + response.text())

    context.route("**/launcher.js", instrument)
    page = context.new_page()
    page.set_default_timeout(12000)
    # Asset-free rendering is noisy and slow on software WebGL.
    page.add_init_script("""const raf = window.requestAnimationFrame;
        window.requestAnimationFrame = cb => setTimeout(() => raf.call(window, cb), 70);""")
    page.goto(address)
    expect(page.get_by_text("Game data not found", exact=True)).to_be_visible()
    page.locator("#fileInput").set_input_files(
        original_fixture()
    )
    page.get_by_role("button", name="Start game").click()
    expect(page.locator("body")).to_have_class(re.compile(r"\bplaying\b"), timeout=15000)
    return page


def type_name(page, field, value):
    field.click()
    page.keyboard.press("Control+a")
    page.keyboard.type(value)
    expect(field).to_have_value(value)


def saved_bytes(page, filename):
    return bytes(page.evaluate("""name => Array.from(testEngine.FS.readFile(saveDirectory + '/' + name))""",
                               filename))


def live_tick(page):
    value = page.evaluate(r"""() => {
        if (!testEngine._freeserf_web_save()) throw Error('No active game');
        const save = testEngine.FS.readFile(saveStage, { encoding: 'utf8' });
        testEngine.FS.unlink(saveStage);
        return Number(/^  tick = (\d+)/m.exec(save)[1]);
    }""")
    return value


def apply_next_dialog(page, accept):
    page.once("dialog", lambda dialog: dialog.accept() if accept else dialog.dismiss())


def exercise_visibility(page):
    def set_hidden(hidden):
        page.evaluate("""hidden => {
            Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        }""", hidden)

    set_hidden(True)
    tick = live_tick(page)
    page.wait_for_timeout(400)
    assert live_tick(page) == tick
    assert page.evaluate("testEngine._freeserf_web_command(112, 0)") == -1
    set_hidden(False)
    page.wait_for_function(r"""before => testEngine._freeserf_web_save() &&
        Number(/^  tick = (\d+)/m.exec(testEngine.FS.readFile(saveStage,
        {encoding: 'utf8'}))[1]) > before""", arg=tick)
    # Test a second transition while paused, without toggling the speed on resume.
    assert page.evaluate("testEngine._freeserf_web_command(112, 0)") == 1
    tick = live_tick(page)
    set_hidden(True)
    set_hidden(False)
    page.wait_for_timeout(400)
    assert live_tick(page) == tick
    assert page.evaluate("testEngine._freeserf_web_command(112, 0)") == 0
    page.evaluate("delete document.hidden")


def exercise(page, browser_name):
    save_button = page.get_by_role("button", name="Manage saved games")
    name = page.get_by_role("textbox", name="New save name")
    listing = page.locator("#saveList")
    status = page.locator("#saveStatus")
    create = page.get_by_role("button", name="Save current game")
    close = page.get_by_role("button", name="Close", exact=True)
    canvas = page.locator("#canvas")
    page.get_by_role("button", name="Pause or resume game").click()
    expect(page.get_by_role("button", name="Resume game")).to_be_visible()
    tick = live_tick(page)
    save_button.click()
    type_name(page, name, "Mission P2 - A7.p")
    page.keyboard.press("Backspace")
    page.keyboard.press("Home")
    page.keyboard.press("Delete")
    page.keyboard.press("m")
    page.keyboard.press("End")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Shift+ArrowRight")
    page.keyboard.press(".")
    expect(name).to_have_value("mission P2 - A7.")
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.closest('#saveManager') && document.activeElement.id !== 'saveName'")
    page.keyboard.press("Shift+Tab")
    expect(name).to_be_focused()
    # P, numbers and the speed shortcut were typed while the real engine ran.
    assert live_tick(page) == tick
    if browser_name == "chromium":
        page.keyboard.press("Control+a")
        page.keyboard.press("Control+x")
        expect(name).to_have_value("")
        page.keyboard.press("Control+v")
        expect(name).to_have_value("mission P2 - A7.")
        page.keyboard.press("Control+a")
        page.keyboard.press("Control+c")
        page.keyboard.press("End")
        page.keyboard.press("Control+v")
        expect(name).to_have_value("mission P2 - A7.mission P2 - A7.")
    type_name(page, name, "Alpha 1")
    create.click()
    expect(status).to_have_text("Saved to browser storage.")
    first = saved_bytes(page, "Alpha 1.save")
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    # A genuine canvas shortcut resumes the game after the native modal closes.
    page.keyboard.press("p")
    page.wait_for_function(r"() => testEngine._freeserf_web_save() && Number(/^  tick = (\d+)/m.exec(testEngine.FS.readFile(saveStage, {encoding:'utf8'}))[1]) > " + str(tick + 35))
    page.keyboard.press("p")

    save_button.click()
    type_name(page, name, "Beta 2")
    create.click()
    expect(status).to_have_text("Saved to browser storage.")
    second = saved_bytes(page, "Beta 2.save")
    assert first != second
    listing.select_option("Alpha 1.save")
    edit = page.get_by_role("button", name="Rename selected")
    edit.click()
    page.get_by_role("button", name="Cancel rename").click()
    assert saved_bytes(page, "Alpha 1.save") == first
    edit.click()
    rename = page.get_by_role("textbox", name="Rename selected save")
    expect(rename).to_be_focused()
    expect(rename).to_have_value("Alpha 1")
    type_name(page, rename, "Beta 2")
    rename.press("Enter")
    expect(status).to_have_text("A save with that name already exists.")
    expect(rename).to_be_focused()
    type_name(page, rename, "Alpha revised")
    rename.press("Enter")
    expect(status).to_have_text("Renamed to “Alpha revised.save”.")
    expect(listing.locator("option")).to_have_count(2)
    assert saved_bytes(page, "Alpha revised.save") == first
    assert not page.evaluate("testEngine.FS.analyzePath(saveDirectory + '/Alpha 1.save').exists")

    type_name(page, name, "Alpha revised")
    apply_next_dialog(page, False)
    create.click()
    assert saved_bytes(page, "Alpha revised.save") == first
    apply_next_dialog(page, False)
    page.get_by_role("button", name="Delete", exact=True).click()
    expect(listing.locator("option")).to_have_count(2)

    with page.expect_download() as download:
        page.get_by_role("button", name="Export", exact=True).click()
    assert Path(download.value.path()).read_bytes() == first
    type_name(page, name, "Imported")
    imports = page.locator("#saveImport")
    imports.set_input_files({"name": "export.save", "mimeType": "application/octet-stream", "buffer": first})
    expect(status).to_have_text("Save imported to browser storage.", timeout=15000)
    type_name(page, name, "Broken test")
    imports.set_input_files({"name": "bad.save", "mimeType": "application/octet-stream", "buffer": b"invalid"})
    expect(status).to_have_text("This file is not a readable FreeSerf text save.", timeout=15000)
    expect(listing.locator('option[value="Broken test.save"]')).to_have_count(0)
    listing.select_option("Imported.save")
    type_name(page, name, "Imported")
    apply_next_dialog(page, True)
    create.click()
    expect(status).to_have_text("Saved to browser storage.")
    assert saved_bytes(page, "Imported.save") != first
    apply_next_dialog(page, True)
    page.get_by_role("button", name="Delete", exact=True).click()
    expect(status).to_have_text("Save deleted.")

    # Exercise autosave's reserved slot without waiting for the original timer.
    page.evaluate("""() => {
        testEngine.FS.writeFile(saveDirectory + '/autosave.save',
            testEngine.FS.readFile(saveDirectory + '/Beta 2.save'));
        testEngine.onEngineSave(true);
    }""")
    close.click()
    save_button.click()
    listing.select_option("autosave.save")
    expect(page.get_by_role("button", name="Rename selected")).to_be_disabled()
    expect(page.locator("#saveDetails")).to_contain_text("Autosave")
    # Await a further real write before shutting down the browser.
    type_name(page, name, "Restart checkpoint")
    create.click()
    expect(status).to_have_text("Saved to browser storage.")
    close.click()

    for width, height in [(844, 390), (390, 664), (1180, 820), (820, 1180)]:
        page.set_viewport_size({"width": width, "height": height})
        for scale in ["75", "100", "125", "150", "175"]:
            page.get_by_label("Original menu scale").select_option(scale)
        if page.locator("body").evaluate("element => element.classList.contains('standalone')"):
            page.wait_for_function("""() => {
                const [w, h] = gameRenderSize(gameContainer.clientWidth, gameContainer.clientHeight);
                return canvas.width === w && canvas.height === h;
            }""")
        dimensions = canvas.evaluate("element => [element.width, element.height]")
        page.get_by_role("button", name="Zoom in", exact=True).click()
        page.get_by_role("button", name="Reset map zoom").click()
        assert canvas.evaluate("element => [element.width, element.height]") == dimensions
        save_button.click()
        bounds = page.get_by_role("dialog").bounding_box()
        assert bounds and bounds["width"] <= width and bounds["height"] <= height
        close.click()
    return first, second


def exercise_after_restart(page, saves):
    page.get_by_role("button", name="Manage saved games").click()
    listing = page.locator("#saveList")
    expect(listing.locator('option[value="Alpha revised.save"]')).to_have_count(1)
    expect(listing.locator('option[value="Alpha 1.save"]')).to_have_count(0)
    expect(listing.locator('option[value="autosave.save"]')).to_have_count(1)
    for filename, expected in zip(("Alpha revised.save", "Beta 2.save"), saves):
        if not listing.is_visible():
            page.get_by_role("button", name="Manage saved games").click()
        listing.select_option(filename)
        assert saved_bytes(page, filename) == expected
        apply_next_dialog(page, True)
        page.get_by_role("button", name="Load", exact=True).click()
        expect(page.locator("#saveManager")).to_be_hidden(timeout=15000)
        saved_tick = int(re.search(rb"^  tick = (\d+)", expected, re.MULTILINE)[1])
        assert saved_tick <= live_tick(page) < saved_tick + 36


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=("chromium", "firefox", "webkit"), default="chromium")
    parser.add_argument("--web-root", type=Path, default=ROOT / "web")
    parser.add_argument("--subpath", default="")
    parser.add_argument("--standalone", action="store_true")
    args = parser.parse_args()
    with serve_web(args.web_root, args.subpath) as address, tempfile.TemporaryDirectory() as profile, sync_playwright() as play:
        browser = getattr(play, args.browser)
        settings = {"viewport": {"width": 1280, "height": 1000}, "accept_downloads": True}
        if args.browser == "chromium":
            settings["executable_path"] = shutil.which("chromium")
            settings["args"] = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
            settings["permissions"] = ["clipboard-read", "clipboard-write"]
        context = browser.launch_persistent_context(profile, timeout=15000, **settings)
        try:
            if args.standalone:
                context.add_init_script("Object.defineProperty(navigator, 'standalone', {value: true})")
            page = start_game(context, address)
            if args.standalone:
                assert page.locator("body").evaluate("body => body.classList.contains('standalone')")
                expect(page.locator("#installHelp")).to_be_hidden()
            exercise_visibility(page)
            saves = exercise(page, args.browser)
        finally:
            context.close()
        context = browser.launch_persistent_context(profile, timeout=15000, **settings)
        try:
            exercise_after_restart(start_game(context, address), saves)
        finally:
            context.close()
    print(f"{args.browser}: running SDL/Wasm save manager and restart checks passed")


if __name__ == "__main__":
    main()
