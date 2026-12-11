# Test FreeSerf mobile v0.2.3

## Start the Windows server

1. Open the repository on GitHub. Select **mobile-touch-v0.2.3** from the
   branch menu, then click **Code → Download ZIP**.
2. Extract the ZIP. Open the extracted folder that contains `web`. Right-click
   an empty spot in that folder and choose **Open in Terminal**.
3. Run this command and keep the terminal window open.

   ```powershell
   py -3 -m http.server 8080 --bind 0.0.0.0 --directory web
   ```

4. On Windows, open **http://localhost:8080/** in Firefox. Click **Choose
   files…**, select your private `SPAE.PA`, then click **Start game**. Keep
   `SPAE.PA` outside the downloaded folder so the server serves only the
   browser files.
5. For iPhone testing, join the same Wi-Fi network as the Windows computer. In
   a second Windows terminal, run `ipconfig` and find the Wi-Fi adapter's
   **IPv4 Address**. In Safari on the iPhone, enter
   `http://YOUR-WINDOWS-IP:8080/`, replacing `YOUR-WINDOWS-IP` with that
   address. If Windows Firewall prompts for access, use **Private networks**
   on your trusted Wi-Fi network.
6. Put your private `SPAE.PA` in the iPhone's **Files** app, select it with
   **Choose files…**, then tap **Start game**. Press **Ctrl+C** in the server
   terminal when you're finished.

## v0.2.3 save-manager acceptance

Test at the same browser origin you used for v0.2.2. On the established
network, use **http://192.168.12.69:8080/** on the iPhone and
**http://localhost:8080/** on Windows. If you open the terminal inside
`web` instead of its parent folder, run:

```powershell
py -m http.server 8080 --bind 0.0.0.0
```

- [ ] Open **Save**, tap **New save name**, and type `Mission 2 - Castle (A7)`
  with the on-screen keyboard. Edit it using Backspace, cursor movement, and
  selection. Try copy, cut, paste, and AutoFill. Typing should leave the map
  position, zoom, and game speed alone. Close the manager and check that game
  input works.
- [ ] With a physical keyboard, also check Delete, arrows, and Tab and
  Shift+Tab. Reopen the save manager after canceling, after a bad filename,
  and after a rejected overwrite. You should still be able to type.
- [ ] Use **Save current game** to create two different checkpoints. Select the
  first checkpoint in the dropdown and tap **Rename selected**. Edit the
  prefilled name and tap **Rename**. The old name should disappear and a
  success message should show the new one.
- [ ] Try renaming to the second save's name. The manager should show a
  conflict and keep both files. Restart Safari, reopen the renamed save, and
  check the original settlement. Compare it with the second checkpoint.
- [ ] With the keyboard showing, rotate between portrait and landscape. Check
  that you can scroll to the actions and close the dialog. Repeat on iPad or
  Fire Silk when available, and check Windows Firefox or Chromium.
- [ ] Confirm overwrite and delete still ask first. Export/reimport a save,
  reject a damaged file, and verify the original autosave stays separate.
  Repeat the map, long-press demolition, and independent menu-scale checks
  below.

## iPhone checklist

- [ ] Import the file in Safari and start a new game. Check the terrain,
  original panel, and popup labels. Test landscape with the cutout on each
  side. Rotate to portrait and back during play. The canvas should stay in
  proportion, and the controls should remain reachable.
- [ ] Select a specific tile near each canvas corner. Repeat after zooming.
  Try a slightly shaky tap. Each tap should select the intended location once.
- [ ] Drag slowly in each direction, then use a fast swipe. Compare small
  consecutive drags with one longer drag. The map should follow the finger
  without jumping at the start or selecting a tile at release.
- [ ] Tap **Zoom +** repeatedly to reach 3×, then **Zoom −** repeatedly to reach
  0.8×. Press **Reset zoom** to return to 1×. Terrain, buildings, and workers
  should change size. The original wooden panel, popups, and browser buttons
  should stay the same size. Check all four edges for black bands or clipping.
- [ ] Pinch both ways over a landmark away from the center. The map should
  zoom around the midpoint of your fingers. Lift one finger first and move the
  other. The remaining finger should leave the map and selection alone.
- [ ] At maximum zoom, rotate to portrait, return to landscape, and repeat
  several times. Reveal or hide Safari's address bar if available. Check that
  the game fills the available area each time and the wooden panel stays visible.
- [ ] Pan and select tiles near each edge at both zoom limits. Open a building
  panel, place a flag, and start and finish a road after changing zoom.
- [ ] Hold on a flag or building for at least half a second and lift. Compare
  the result to right-clicking the same object with a mouse. Double-tap to
  check the original double-click action.
- [ ] Place a castle or another building, place a flag, and build a road via
  the original panel and tile taps. Check a road-building double-tap or
  special action where applicable.
- [ ] Try Zoom +/−, Speed +/−, Pause/Resume, Menu, Sound, Save and Build sites.
  Check sound effects with the iPhone volume up. The original Music setting
  controls music separately.
- [ ] Save a game, wait for the quicksave message, then reload and import
  `SPAE.PA` again. Open **Menu → Load** and load the quicksave. Use the same
  hostname and port so Safari opens the same saved data.
- [ ] Interrupt a drag with rotation or by switching apps. Return and tap
  a different tile. There should be no stuck gesture or extra click.
- [ ] In Windows Firefox, check ordinary click, right-click, keyboard
  shortcuts, and clicking tiles and the original panel at multiple zoom levels.

## Development checks

The optional browser regression runs the shipped Wasm main loop with synthetic
animation metadata and a native-generated map save from
`tests/fixtures/keyboard-game.save.gz`. The fixture was generated with the
FreeSerf native game manager and serializer. It contains no original game data.
The test uses real browser key events and a persistent browser profile.

With Python Playwright and the relevant browsers installed, run
`python tests/test_save_browser.py --browser chromium`. The same command
accepts `webkit` or `firefox`. The compressed fixture stays outside `web`.

The v0.2.2 dialog stopped keydown and keyup at the dialog, but SDL registered
a separate keypress listener on the window. With SDL text input enabled,
Emscripten canceled keypress before the browser could insert a character.
The v0.2.3 web shell registers SDL keyboard listeners on the canvas and
clears SDL key state when canvas focus moves to an HTML control.


Run the gesture tests with `node --test tests/web-touch.test.cjs`. They use
Node's built-in test runner.

The browser files were rebuilt from this branch using Emscripten 6.0.10.
With that SDK active, run the following in a Bash shell from the repository
root to rebuild them.

```bash
emcmake cmake -S . -B build-mobile -DCMAKE_BUILD_TYPE=Release \
  -DENABLE_TESTS=OFF -DENABLE_TRANSLATIONS=OFF
cmake --build build-mobile --target FreeSerf
cp build-mobile/src/FreeSerf.{js,wasm} web/
```

## Version 0.2.2 acceptance pass

The owner passed all nine v0.2.1 checks on a physical iPhone in Safari on
December 10, 2026. Repeat them on this branch with your own `SPAE.PA`.
These save and scaling checks also apply to v0.2.3.

- [ ] Repeat pan, precise tap, pinch, long press, road construction, building
  construction, landscape layout, Expand, and supplemental controls. Verify
  a tap alone cannot confirm demolition. Test the existing hold-and-release
  action using a disposable building site.
- [ ] Start one mission and create two saves with different names using
  **Save**. Advance the game between them. Check dates and mission labels,
  then load each and verify it restores the correct position in play.
- [ ] Try to overwrite an existing save. Cancel first and verify its game is
  intact. Repeat and confirm. Rename one save and try deleting it. Cancel
  first, then confirm only when you are ready to remove the test save.
- [ ] Enable autosave in the original Advanced options and play until it
  writes. Check that **Autosave** appears next to your manual saves. Refresh,
  then close and reopen the game at the same web address. Re-select your
  private game data and verify the saves are still listed.
- [ ] Export a save to Files or Downloads and import it under a new name. Try
  importing a text file renamed to `.save`. Check that it shows an error and
  leaves the current game and existing files intact.
- [ ] Test **Menus** at 75%, 100%, 125%, 150%, and 175%. Open building,
  inventory, statistics, and the main menu at each end of the range. Check
  button alignment with touch and mouse. Use **100%** to reset, then refresh
  after changing the setting to verify it is remembered.
- [ ] Keep **Menus** at 175%, pinch the map, and rotate in both directions.
  Confirm the map zoom still works, the UI stays in bounds, and the toolbar
  remains usable. Repeat in iPad Safari and Fire Silk, in portrait and
  landscape, and check keyboard and mouse on Windows Firefox and Chromium.

### Save format and browser limits

The save manager uses the existing FreeSerf text `.save` format. It lists
existing text saves from the same browser address alongside new ones.
Autosaves use the original `autosave.save` slot. Older binary saves continue
to use the original game load menu. The browser manager validates text imports
up to 16 MB and shows the mission number when the file records one.
Compatibility still depends on the FreeSerf versions used on both devices.

Browser saves belong to the site address, including protocol, host and port.
Export before switching addresses or clearing browser data. On HTTP LAN setups,
keep the game open in one tab at a time. Browsers offering Web Locks prevent a
second tab of this version from writing the shared save directory. A browser
that blocks IndexedDB cannot persist new saves.

The tablet layout uses the available viewport and input capabilities. Silk
installation and offline behavior vary by Fire OS version. This release is a
browser build and has no Fire OS package or offline installation feature.
