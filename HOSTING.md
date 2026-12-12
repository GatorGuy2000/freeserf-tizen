# FreeSerf mobile HTTPS hosting

The public app uses the `gh-pages` branch of this repository. The development
branch is `mobile-hosting-v0.3`, based on the accepted `v0.2.3` tag. The release
acceptance record is in [RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md).

On GitHub, open **Settings → Pages → Build and deployment**. Set the source to
**Deploy from a branch** and select **gh-pages / (root)**. Enable **Enforce
HTTPS** when GitHub offers it. The project site address is
[https://gatorguy2000.github.io/freeserf-tizen/](https://gatorguy2000.github.io/freeserf-tizen/).
GitHub may take several minutes to publish the first deployment.

## Play and move existing saves

1. On the original LAN address, open **Save** and export the checkpoints you
   want to keep. The hosted HTTPS address has its own browser storage.
2. Open the HTTPS site. Tap **Choose files…**, select your private
   `SPAE.PA` from your device, and tap **Start game**. File contents go into
   the browser's virtual filesystem. The page doesn't send them to a server.
3. Open **Save** and use the import control to restore a checkpoint. Verify
   you can load it and that it appears again after closing and reopening the
   browser at the same HTTPS address.

The hosted build gets the game font from your private data. The options popup
uses **MORE** for the Advanced button. The bundled font and button image
described in `resources/README.md` are excluded from public deployment.

## Build the corresponding source

The hosted page links the matching source ZIP, GPL-3.0 license, and a copy of
the source revision identifier. Use Emscripten SDK 6.0.10 and CMake from
the source directory:

```sh
emcmake cmake -S . -B build-mobile -DCMAKE_BUILD_TYPE=Release \
  -DENABLE_TESTS=OFF -DENABLE_TRANSLATIONS=OFF
cmake --build build-mobile --target FreeSerf
cp build-mobile/src/FreeSerf.js build-mobile/src/FreeSerf.wasm web/
```

The source bundle includes the C++ and browser source and relevant build
scripts. It omits the compiled binaries and optional derived game artwork.
Emscripten fetches its SDL2 ports at build time.

## Package and publish an update

1. Commit the reviewed source and the matching built JavaScript and Wasm.
2. Run `node --test tests/web-*.test.cjs`, then
   `python3 scripts/package-pages.py _site` from a clean checkout. The output
   directory must be new. The packager reads a committed revision and selects
   the explicit public file list. The revision and source ZIP are included in
   the artifact so they travel with the binary.
3. Serve `_site` locally and verify it opens from a subdirectory. Check that
   Wasm has the `application/wasm` MIME type, the source and license links
   work, and the file picker expects private data. Test save export/import
   and menu scaling with your private copy before accepting the deployment.
4. Update the root of the dedicated `gh-pages` branch from that verified
   artifact and push it. Use a normal Git commit so the previous deployment
   stays in branch history. Keep `.nojekyll` in the artifact and keep the
   Pages source set to this dedicated branch.

The Pages package check on the development branch verifies and uploads the
artifact when repository Actions are enabled. The dedicated Pages branch is
the deployment source. Never copy the entire `web` tree to it, or put
`SPAE.PA`, other original data, private saves or derived game artwork in the
artifact. Independent offline operation is planned for v0.5.

## v0.4 staging, promotion and rollback

See [PWA.md](PWA.md) for installation, storage migration and device checks.
The public staging origin is hosted at
[Serf City Mobile Staging](https://serf-city-mobile-v04-staging.bestearth130.chatgpt.site/).
The prior Cloud preview required a ChatGPT session. GitHub rejected staging
repository creation with the connected credentials. This public Site has
its own HTTPS hostname and accepts visitors without sign-in.

The browser isolates staging's IndexedDB saves, menu-scale settings and
Web Locks from production by origin. A second repository on the same
`gatorguy2000.github.io` hostname would share that storage origin. Export a
save from production and explicitly import a copy to test it on staging.
The stage's manifest and Apple Home Screen name identify the app as a test.
The staging origin now hosts the v0.5 candidate.

To reproduce the staging package on a local test server, run the following
commands at the repository root. On Windows, use `py` in place of `python3`.

```sh
python3 scripts/package-pages.py --staging staging/freeserf-tizen
python3 -m http.server 8080 --bind 0.0.0.0 --directory staging
```

Open `http://localhost:8080/freeserf-tizen/` for browser testing. For the
physical installation checklist, use the public staging URL. Use the
packager without `--staging` when preparing an approved production release.

After physical checks and explicit owner approval, package the approved
commit and update the root of `gh-pages` with a normal commit. Verify the
production manifest, icons, Wasm, source ZIP and revision under HTTPS.
To roll back, revert the promotion commit on `gh-pages` and wait for
Pages to deploy. Verify that `source-revision.txt` returns the accepted
v0.3 source revision. Keep the production origin and browser storage intact.

## Offline release operations

The live v0.4 release comes from the exact accepted v0.4 tag. The Pages
commit is fa5f5ac. To reproduce that deployment, use the packager from
a v0.4 checkout. For v0.5, the packager also emits a generated sw.js tied
to the application inventory. Use the staging switch only for the test
site. See [OFFLINE.md](OFFLINE.md) for verification, promotion and rollback.
