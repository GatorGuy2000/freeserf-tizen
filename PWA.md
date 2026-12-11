# Serf City Mobile v0.4

## Install and play

Open [Serf City Mobile v0.4 Staging](https://serf-city-mobile-v04-staging.bestearth130.chatgpt.site/)
directly in Safari on iPhone or iPad. It is public and requires no sign-in.
Tap **Share** → **Add to Home Screen**. Turn on **Open as Web App** if the
option appears, then tap **Add**. Launch **Serf City Test** using the castle
icon. In standalone mode the app
uses the available viewport and safe-area insets without Safari's navigation
bars. **Expand** is available where the platform exposes element fullscreen;
the standalone layout already fills the available window.

Select your private SPAE.PA after a fresh start. The file stays in memory
on your device. An internet connection is required to launch this release.
The same application remains playable in a normal browser tab.

The relative manifest identity, start URL and scope resolve to the repository
directory on GitHub Pages. Keep that directory and manifest identity stable
across future releases. There is no orientation lock.

The castle is original pixel artwork drawn with rectangles and an original
palette by `scripts/draw-pwa-icons.py`, without reference art or imported
assets. The generator and generated icons are licensed GPL-3.0-or-later.
The maskable variant places the castle inside the central safe circle.

## Saves and device storage

The app still uses the same FreeSerf save format and IndexedDB storage.
Browser and installed contexts can expose different storage containers,
even at the same URL. An installed app can also be scoped to a different
profile. Physical sharing behavior is pending on the owner's iPhone and iPad.
The test app uses a different HTTPS hostname from production. Its saves
and menu settings are separate. The test app starts with its own save list;
use export and import to try a copy of a production save.

Export a named checkpoint from **Save** in the original context. Open the
installed app and check its save list. If the checkpoint is missing, import
the exported file via **Save** and load it. Save again, fully close the app,
and relaunch at the same address to verify persistence. Keep the exported
backup until verification is complete. Repeat this procedure for any
checkpoints you want on another device or in another browser.

## App lifecycle

| Event | Expected implementation behavior |
|---|---|
| Home-screen launch or fresh browser open | Load a fresh Wasm session over HTTPS. Select SPAE.PA and load a saved game if you want to continue. |
| Switch apps, screen lock, or background | On the visibility change, stop advancing engine frames and clear held input. The selected game speed and pause setting stay intact. |
| Resume while the page is retained | Resume the same loop at its prior speed or paused state. Reset the frame clock so elapsed background time is not simulated. Refresh viewport dimensions and touch state. |
| Rotate | Refit the canvas and save dialog to the current viewport. Retain the active map zoom and menu scale. |
| OS eviction, forced closure, restart or cached history restoration | Reload a fresh session. The app reacquires save-storage access and reads committed saves. Unsaved live state should be treated as lost. |

Wait for the save manager to report success before closing. This release
does not add a shutdown autosave. The original autosave and manual save
operations retain their existing behavior.

## Platform assessment

| Platform | Installation and validation |
|---|---|
| iPhone Safari | Share → Add to Home Screen supports standalone launch. The manifest, Apple metadata and touch icon are supplied. Verify physical installation, safe areas and keyboard with the checklist. |
| iPad Safari | Same installation route. Check both orientations, multitasking and browser-to-installed storage physically. |
| Amazon Fire Silk | Installation capabilities depend on Silk and Fire OS. A home-screen shortcut can open the browser. Check the device menu and keep browser mode as the supported alternative. |
| Windows Chromium | Current versions can expose installation in the browser menu. UI and promotion criteria vary by version and policy. Browser play works independently of installation. |
| Windows Firefox | Browser mode is supported. Treat standalone installation as unavailable unless your version explicitly offers it. |

No install prompt event is needed for Safari. The optional help is available
before play over HTTPS, and hidden in standalone mode and during gameplay.

## Automated verification

Run `node --test tests/web-*.test.cjs` for manifest, icon, gesture, layout
and save-manager checks. Use the project CMake test configuration and
`ctest --test-dir <build-directory> --output-on-failure` for native tests.

After packaging as described in [HOSTING.md](HOSTING.md), run the optional
Playwright integration tests from the repository root:

```sh
python3 tests/test_save_browser.py --browser chromium --web-root staging --subpath freeserf-tizen/
python3 tests/test_save_browser.py --browser webkit --web-root staging --subpath freeserf-tizen/ --standalone
```

The browser harness starts the rebuilt SDL/Wasm engine with synthetic
data and exercises saves, keyboard input, resize, scale selection,
map zoom and visibility transitions. The standalone flag simulates iOS
display-mode detection on desktop. Use the physical checklist to verify
installation, OS suspension, actual safe areas and private-data gameplay.

## Physical acceptance checklist

- [ ] Launch the staged URL in normal Safari, see v0.4, and import private data.
- [ ] Add from Safari, check the castle icon and title, then launch from the
  home screen. Confirm there are no ordinary Safari navigation bars.
- [ ] In both orientations check notch, Dynamic Island and home-indicator
  clearance. Check Expand if offered and all supplemental buttons.
- [ ] Test tap, pan, pinch and long-press protection. Build a road and a
  building. Confirm a normal tap cannot confirm demolition.
- [ ] Test all five menu scales and the Save dialog with the virtual keyboard.
- [ ] Create and load named saves, rename a checkpoint, and try overwrite and
  delete confirmations. Export and reimport an existing v0.3 checkpoint.
- [ ] Check whether a Safari save appears in the installed app. If absent,
  migrate by export/import. Close and relaunch, then load it again.
- [ ] While running and again while paused, switch apps, lock the phone and
  resume. Check that speed and input are intact and time did not jump.
- [ ] Close and relaunch, then reboot and relaunch. Recover a committed save.
- [ ] Reopen in browser mode and verify private import and gameplay. Repeat
  on iPad, and verify browser mode on Silk, Windows Chromium and Firefox.

## Proposed v0.5 offline architecture

Register a scoped service worker only for the repository app. Publish a
versioned inventory with digests for the shell, JS and Wasm. Populate a new
cache completely before activation, and keep the prior complete version
until the replacement is healthy. Pin each running page to one complete
build so a reload cannot mix JS and Wasm. Offer an update after the current
session can save, rather than forcing a worker takeover during play.

Store the private original file in a separate local IndexedDB store after
explicit opt-in. Validate it locally on first import and after recovery.
Keep existing named saves and autosave in the existing filesystem database,
independent of the shell cache and the original file. Expose storage usage
and export; use quota estimates and request persistent storage when the
API and platform permit. Handle denied persistence, private browsing and
eviction by explaining what is missing and offering local re-import or
re-download over HTTPS. Never fetch or upload original game data to host it.

An offline start should verify a complete shell and locally available
game data, then populate the virtual filesystem and start the engine.
If an update fails to populate, retain the installed version. On rollback,
serve the prior complete manifest and shell under the same stable identity.
Keep save serialization readable across supported versions and preserve
exports as recovery. Validate on a physical phone in airplane mode before
accepting v0.5.
