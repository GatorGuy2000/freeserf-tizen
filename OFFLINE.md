# Serf City Mobile v0.5 offline staging

The [production app](https://gatorguy2000.github.io/freeserf-tizen/) runs
accepted v0.4. On iPhone or iPad, open it in Safari, tap **Share** then
**Add to Home Screen**, enable **Open as Web App** if offered, and tap **Add**.
Open **Serf City** from the Home Screen and import your private SPAE.PA.
To bring a save from Safari or staging, open **Save** there and export it to
Files. Open **Save** in the production app, import the backup and load it.
Keep your original backup. Any saves already visible in production are
available at the same URL. The browser may give the installed app a separate
storage container even on the same origin.

## Prepare the offline candidate

Open the public [v0.5 staging site](https://serf-city-mobile-v04-staging.bestearth130.chatgpt.site/)
in Safari and install **Serf City Test** using the same steps. This reuses
the v0.4 staging origin and test icon. Use your existing stage installation
if it still opens that URL. Staging and production storage are separate.
Do the following steps from the Home Screen app if that is how you intend
to play offline.

1. While online, wait for the application cache download. Tap **Reload to
   verify** when prompted.
2. Check **Keep SPAE.PA on this device for offline play** and choose the file.
   The app verifies the file structure and copies it locally. Manual import
   remains available when that box is unchecked.
3. Wait for **Ready for offline play on this device** before disconnecting.
   It reflects a loaded engine, a verified cached shell in the controlling
   worker, a verified stored file and writable save storage.
4. Tap **Start game**. Use **Save** to create a named checkpoint and export
   a backup to Files. On a fresh launch, use **Start game** and then **Save**
   to load a checkpoint.

The launcher's **Application and storage** section reports the engine,
cache size, original file, saved games, estimated origin usage, network
hint and verified updates. **Request persistent storage** asks the browser
to protect its storage where supported. Browser and OS eviction remain
possible. **Remove stored original** removes only the private file after
confirmation. Select another file and opt in again to replace it. Save
deletion and import or export remain in the existing Save dialog. If the
original file is unavailable, export a saved game from the launcher before
reimporting SPAE.PA.

## Updates and rollback

The packager generates the worker's SHA-256 inventory from the exact static
application bytes. An update caches and validates every file separately.
Until it is complete, the current worker continues serving its own version.
Script and Wasm integrity checks also protect initial online loads. Workers
cache only the allowlisted application files. The manifest resolves its
identity, start URL and scope relative to the deployment directory.

An available update appears at the launcher. Save and export during
gameplay first, then close the game and return to the launcher. To apply an
update with a launcher still open, close other game windows, then choose
**Install verified update** and confirm. A verified waiting worker can also
activate when all its controlled windows close. It keeps the current and
one prior completed shell cache. Interrupted installs leave the previous
worker and cache available. Cache Storage is separate from IndexedDB.
The private-file database has a single transactionally replaced record.
The existing save database and formats are preserved.

If the shell cache is missing, reconnect and check files or reload. The
worker can only repair entries whose bytes match its inventory. If the
server moved to a different version, close and reopen after the new worker
downloads. If the whole origin was evicted, the browser may be unable to
show an offline recovery page until it reconnects. Missing or corrupt
original data can be reimported locally when the shell remains available.
If the save database was evicted, restore an exported backup.

Production promotion requires physical acceptance and explicit approval.
While production is on v0.4, roll back to v0.3 by reverting fa5f5ac and
verifying the served revision. Once a worker-enabled release is deployed,
an older worker-enabled package at the same scope is itself a checked update.
To roll back to a release predating service workers, also publish a reviewed
retirement worker at the same sw.js URL. It must wait until the running
client exits, relinquish registration, and remove only this scope's shell
caches. Restoring a pre-worker HTML artifact alone leaves an installed
worker able to serve its cached release. Keep the app origin, manifest
identity, IndexedDB databases and save export options throughout rollback.

## Physical iPhone test checklist

Use the standalone stage and a disposable save name. Keep exported saves.

- [ ] Install from Safari and check the castle icon, **Serf City Test** and v0.5 label.
- [ ] Opt in to keeping SPAE.PA, import it once, and confirm all offline readiness checks.
- [ ] Turn on Airplane Mode. In Settings confirm both Wi-Fi and cellular are off. Fully close the app and reopen from its icon.
- [ ] With networking still disabled, start an original mission. Pan, tap, pinch, long-press, build a road and building, and verify demolition requires the expected confirmation.
- [ ] Rotate to portrait and landscape. Check Expand where available, safe areas, controls, and all five menu scales.
- [ ] Create multiple offline saves. Load an earlier save, rename it, cancel an overwrite and a delete, export to Files and reimport offline.
- [ ] Fully close and reopen offline, then reboot the iPhone without restoring networking. Reopen without selecting SPAE.PA and load a save.
- [ ] Try backgrounding and screen lock during play, both paused and running. Confirm the selected speed survives and elapsed background time is not replayed.
- [ ] Remove the stored original, confirm saves remain, and reimport the file while still offline.
- [ ] Reconnect. When a second staging revision is available, start its download and disconnect before completion. Confirm the old version still launches offline.
- [ ] Reconnect again, let the new version verify, save and close gameplay, apply the update and confirm the original file and saves survive.
- [ ] Recheck normal browser play. Repeat across Safari and installed iPad if available. Check offline behavior on Firefox, Chromium and Fire Silk separately.

## Platform and verification limits

Safari and standalone storage may differ. Prepare offline using the same
installed app or browser profile that will later play. iOS can evict storage
and terminate the live session. Browser restart tests with synthetic data verify
the shell and save architecture. Physical iPhone installation, original asset
behavior, OS eviction and device restart require device checks. The owner's
Fire Silk result covers browser gameplay in v0.4. Silk standalone installation,
offline reliability and persistent storage availability depend on the device
and remain unverified. Desktop browsers can play offline in a normal tab if
service workers, Cache Storage and IndexedDB are enabled.

## v0.5.1 corrective update

The v0.5 import copied the file directly to FreeSerf for manual play.
Selecting persistent storage first ran a separate JavaScript parser. For a
raw DOS archive that parser read the entry count at byte zero. The native
loader had already consumed the four-byte prefix while testing for TPWM, so
it read the count at byte four. The old synthetic fixture put its count at
byte zero and bypassed native archive loading. A corrected synthetic fixture
reproduces the mismatch. The owner's History Edition file stayed private, so
its individual bytes were not inspected here.

Both import modes now use FreeSerf's DOS archive loader before handing off
the original bytes. The engine checks raw and TPWM archives without starting
a game or altering its live data. A private copy is optional and is accepted
only after IndexedDB returns identical bytes and commits the write. The app
rechecks the stored digest and engine compatibility on launch. The same
database and key are used for older v0.5 records.

### Update the existing iPhone installation

Keep the existing **Serf City Test** icon. While connected, save or export
any in-progress settlement, then fully close gameplay and reopen the
launcher from that icon. Open **Application and storage** and tap **Check
files and updates**. When it reports **Update downloaded and verified**,
tap **Install verified update** and confirm. Close other stage windows if
prompted. The launcher reloads and shows **v0.5.1**. If the update activated
while the app was closed, the new version is already shown.

### Physical corrective checklist

- [ ] The existing app detects and installs the verified update. The launcher shows v0.5.1.
- [ ] The application cache is verified and your existing saves are listed.
- [ ] With **Keep the selected original file on this device for offline play** unchecked, manually choose your original SPAE.PA and verify the game starts.
- [ ] Close the app and reopen it. Check the offline option and choose the **same** SPAE.PA. Confirm the private file and offline readiness both show as verified.
- [ ] Turn on Airplane Mode and verify Wi-Fi and cellular are off. Close and reopen the app, start the game without selecting SPAE.PA, and load a prior settlement.
- [ ] Restart the iPhone while still offline, then reopen the app and load the save again.
- [ ] Continue the full offline checklist above after the correction passes.


### Recover a v0.5 installation that cannot download its update

Keep the existing Serf City Test icon. Close other staging windows and leave
the game at its launcher while online. Tap **Check files and updates** and
then **Install verified update**. If the older launcher opens **Serf City
Test update recovery**, tap **Verify and install v0.5.1** and keep that
screen open. This downloads and verifies the new release while the app is
in the foreground. If interrupted, it offers a retry and can reopen the
previous verified launcher. The old cache, saves and original data stay
available in their own stores.

For a stuck desktop browser, open
[the recovery page](https://serf-city-mobile-v04-staging.bestearth130.chatgpt.site/recover/)
in the same regular browser profile that contains your saves. Close other
staging tabs before starting. The old worker does not intercept this
dedicated path. On iPhone, use recovery inside the existing Home Screen
app because opening the link in Safari may use a separate storage container.

Once the new launcher opens, confirm the v0.5.1 label, a verified application
cache and your existing save list. Resume the physical corrective checklist.
If recovery stops, the message includes the resource and failure stage. Keep
the installed app and all browser data in place.


### If recovery reported an index.html file-length mismatch

The recovery build downloads the launcher as a binary artifact, then
checks its actual byte length and SHA-256 before storing it as HTML.
The public launcher and the verified artifact contain the same bytes.
The previous verified launcher remains available while recovery is
incomplete.

On the existing iPhone installation, tap **Open the verified previous
launcher** on the old recovery screen. Use **Check files and updates**
and **Install verified update**. Then close the app and reopen it using
the same Home Screen icon. Tap **Verify and install v0.5.1** on the new
recovery screen. If it stops, tap **Copy diagnostic report** and share
the copied text. The report contains public release and response details.
