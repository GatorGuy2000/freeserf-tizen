#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Package a committed FreeSerf browser build for static HTTPS hosting."""

import argparse
import base64
import json
import hashlib
import shutil
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
WEB_FILES = (
    "index.html", "FreeSerf.js", "FreeSerf.wasm", "launcher.js",
    "mobile-controls.js", "mobile.css", "save-manager.js", "pwa.js",
    "manifest.webmanifest", "offline.js", "private-data.js", "icons/apple-touch.png", "icons/favicon.png",
    "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png",
)
SOURCE_FILES = (
    "COPYING", "CMakeLists.txt", "build-wasm.ps1", "README.md",
    "HOSTING.md", "RELEASE-ACCEPTANCE.md", "MOBILE-TESTING.md",
    "scripts/package-pages.py", "scripts/draw-pwa-icons.py", "PWA.md", "OFFLINE.md",
    "web/sw.js", "web/recover.html", "web/legacy-staging-shell.json",
)
SOURCE_SUFFIXES = {
    "src": {".cc", ".h", ".in", ".txt"},
    "cmake": {".cmake", ".in", ".txt", ".json"},
    "po": {".po", ".pot", ".md"},
}


def git(*args):
    return subprocess.check_output(("git", *args), cwd=ROOT)


def source_paths(commit):
    paths = [*SOURCE_FILES]
    paths.extend("web/" + name for name in WEB_FILES if name not in ("FreeSerf.js", "FreeSerf.wasm"))
    for raw in git("ls-tree", "-r", "-z", commit, "--", *SOURCE_SUFFIXES).split(b"\0"):
        if not raw:
            continue
        metadata, filename = raw.split(b"\t", 1)
        path = Path(filename.decode("utf-8"))
        if metadata.startswith((b"100644 blob ", b"100755 blob ")) and path.suffix in SOURCE_SUFFIXES[path.parts[0]]:
            paths.append(path.as_posix())
    return paths


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="A new directory for the Pages artifact")
    parser.add_argument("--revision", default="HEAD")
    parser.add_argument("--staging", action="store_true",
                        help="Label a package for deployment on a separate staging origin")
    args = parser.parse_args()
    commit = git("rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}").decode().strip()
    args.output.mkdir(parents=True)
    inventory = []
    asset_root = "releases/" + commit + ("-staging/" if args.staging else "/")
    def integrity(name):
        digest = hashlib.sha256(git("show", f"{commit}:web/{name}")).digest()
        return b"sha256-" + base64.b64encode(digest)
    for name in WEB_FILES:
        data = git("show", f"{commit}:web/{name}")
        if name == "index.html":
            marker = b"<!-- Hosting links -->"
            if b"<body>" not in data or data.count(marker) != 1:
                raise ValueError("The hosted page needs its body and source-link markers.")
            links = ('· <a href="source.zip">Source code</a> '
                     '· <a href="COPYING">GPL-3.0 license</a>')
            data = data.replace(b"<body>", b"<body data-hosted>", 1)
            data = data.replace(marker, links.encode("utf-8"))
            data = data.replace(b"</head>",
                                b'    <meta name="wasm-integrity" content="' +
                                integrity("FreeSerf.wasm") + b'">\n' +
                                b'    <meta name="application-revision" content="' +
                                commit.encode() + b'">\n' +
                                b'    <meta name="application-assets" content="' +
                                asset_root.encode() + b'">\n</head>', 1)
            for script in (name for name in WEB_FILES if name.endswith(".js")):
                source = b'src="' + script.encode() + b'"'
                versioned = b'src="' + asset_root.encode() + script.encode() + b'"'
                data = data.replace(source, versioned + b' integrity="' + integrity(script) + b'"', 1)
            data = data.replace(b'href="mobile.css"',
                                b'href="' + asset_root.encode() + b'mobile.css"', 1)
            if args.staging:
                data = data.replace(b"<title>Serf City Mobile</title>",
                                    b"<title>Serf City Mobile v0.5.1 Staging</title>")
                data = data.replace(b'name="apple-mobile-web-app-title" content="Serf City"',
                                    b'name="apple-mobile-web-app-title" content="Serf City Test"')
                data = data.replace("FreeSerf · v0.5.1".encode(),
                                    "FreeSerf · v0.5.1 · Staging".encode())
        elif name == "manifest.webmanifest" and args.staging:
            manifest = json.loads(data)
            manifest["name"] = "Serf City Mobile v0.5.1 Staging"
            manifest["short_name"] = "Serf City Test"
            data = (json.dumps(manifest, indent=2) + "\n").encode()
        target = args.output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        entry = {"path": name, "size": len(data), "hash": hashlib.sha256(data).hexdigest()}
        if name == "index.html":
            # Serve verified launcher bytes through a non-HTML URL. The public
            # index still supports normal navigation before a worker is active.
            entry["download"] = "launcher.bin"
        inventory.append(entry)
    inventory_json = json.dumps(inventory, separators=(",", ":"))
    release = {"id": hashlib.sha256(inventory_json.encode()).hexdigest(),
               "revision": commit, "assetRoot": asset_root, "files": inventory}
    # An installing worker must not depend on mutable deployment aliases.
    # Use ordinary paths since hosting proxies can block cache-busting queries.
    immutable = args.output / asset_root
    for name in WEB_FILES:
        target = immutable / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(args.output / name, target)
    shutil.copyfile(args.output / "index.html", immutable / "launcher.bin")
    legacy = (json.loads(git("show", f"{commit}:web/legacy-staging-shell.json"))
              if args.staging else None)
    template = git("show", f"{commit}:web/recover.html").decode()
    def recovery_page(scope, previous):
        config = {**release, "scope": scope, "previous": previous}
        return template.replace("__RELEASE__", json.dumps(config, separators=(",", ":")))

    recovery = args.output / "recover"
    recovery.mkdir()
    (recovery / "index.html").write_text(recovery_page("../", False), encoding="utf-8")
    worker = git("show", f"{commit}:web/sw.js")
    worker_bytes = (
        ("const RELEASE = " + json.dumps(release, separators=(",", ":")) + ";\n").encode() +
        ("const LEGACY = " + json.dumps(legacy, separators=(",", ":")) + ";\n").encode() +
        ("const RECOVERY_PAGE = " + json.dumps(recovery_page("./", legacy is not None)) + ";\n").encode() +
        worker
    )
    (args.output / "sw.js").write_bytes(worker_bytes)
    (args.output / "recovery-worker.js").write_bytes(worker_bytes)
    (args.output / "COPYING").write_bytes(git("show", f"{commit}:COPYING"))
    (args.output / "source-revision.txt").write_text(commit + "\n", encoding="utf-8")
    (args.output / "source.zip").write_bytes(git(
        "archive", "--format=zip", "--prefix=freeserf-source/",
        commit, "--", *source_paths(commit),
    ))
    (args.output / ".nojekyll").touch()


if __name__ == "__main__":
    main()
