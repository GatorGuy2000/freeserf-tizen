# Test FreeSerf mobile v0.2.1

## Start the Windows server

1. Open the repository on GitHub. Select **mobile-touch-v0.2.1** from the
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
