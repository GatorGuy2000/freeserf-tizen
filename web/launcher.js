// SPDX-License-Identifier: GPL-3.0-or-later

(async function launchFreeSerf() {
    const canvas = document.getElementById('canvas');
    const overlay = document.getElementById('loadingOverlay');
    const status = document.getElementById('statusText');
    const spinner = document.getElementById('spinner');
    const start = document.getElementById('startButton');
    const upload = document.getElementById('uploadArea');
    const fileInput = document.getElementById('fileInput');
    const keepOriginal = document.getElementById('keepOriginal');
    const chooseOriginal = document.getElementById('offlineChoose');
    const forgetOriginal = document.getElementById('offlineForget');
    const offline = setupOfflineLauncher(document.getElementById('offlinePanel'));
    let privateState = 'checking';
    let reading = false;
    let instance;
    let running = false;
    let storage;
    let openSaveManager;
    let showGameStatus;

    function showReady() {
        upload.classList.remove('visible');
        spinner.hidden = true;
        status.textContent = 'Game data ready';
        start.classList.add('visible');
        start.focus({ preventScroll: true });
    }

    function reportPrivate(state, message) {
        privateState = state;
        forgetOriginal.disabled = state === 'missing';
        offline.set('data', state === 'stored', message);
    }

    function showError(message, error) {
        if (error) console.error(error);
        spinner.hidden = true;
        status.textContent = message;
    }

    async function fetchFiles(directory, names) {
        const files = await Promise.all(names.map(async name => {
            try {
                const response = await fetch(directory + '/' + name);
                if (response.ok) return { name, bytes: await response.arrayBuffer() };
            } catch {
                // A hosted build may omit local game data or optional resources.
            }
            return null;
        }));
        return files.filter(Boolean);
    }

    function writeFiles(directory, files) {
        for (const { name, bytes } of files) {
            instance.FS.writeFile('/' + directory + '/' + name, new Uint8Array(bytes));
        }
    }

    async function prepareSaves() {
        const fs = instance.FS;
        // GameStore uses HOME/freeserf/saves with Emscripten's default HOME.
        const path = saveDirectory;
        fs.mkdirTree(path);
        let mounted = false;
        let writable = false;
        let blockedByWindow = false;
        try {
            fs.mount(fs.filesystems.IDBFS, {}, path);
            mounted = true;
            writable = true;
            if (navigator.locks) {
                writable = await new Promise((resolve, reject) => {
                    navigator.locks.request('freeserf-save-files', { ifAvailable: true }, lock => {
                        resolve(Boolean(lock));
                        if (lock) return new Promise(release =>
                            window.addEventListener('pagehide', () => {
                                storage?.disableWrites();
                                release();
                            }, { once: true }));
                    }).catch(reject);
                });
            }
            blockedByWindow = !writable;
            await new Promise((resolve, reject) => {
                fs.syncfs(true, error => error ? reject(error) : resolve());
            });
        } catch (error) {
            writable = false;
            if (mounted) fs.unmount(path);
            console.warn('Could not open browser save storage.', error);
        }
        storage = createSaveStorage(fs, writable);
        openSaveManager = createSaveManager(instance, storage);
        const saves = storage.list();
        const bytes = saves.reduce((total, save) => total + fs.stat(path + '/' + save.name).size, 0);
        const backup = document.getElementById('offlineBackupFile');
        backup.replaceChildren(...saves.map(save => new Option(save.name, save.name)));
        document.getElementById('offlineBackup').hidden = !saves.length;
        document.getElementById('offlineExport').addEventListener('click', () => {
            try {
                downloadSave(backup.value, storage.read(backup.value));
            } catch {
                panelMessage('Could not export that save. Reload and try again.');
            }
        });
        offline.set('saves', writable, writable ? 'Available · ' + saves.length + ' files · ' +
            offline.quantity(bytes) : blockedByWindow ? 'Another Serf City window is using your saves. Close it and reload.'
                : 'Save storage could not be opened. Check this browser’s storage settings.');
    }

    start.addEventListener('click', () => {
        start.classList.remove('visible');
        status.textContent = 'Starting game…';
        canvas.focus({ preventScroll: true });
        offline.setPlaying(true);
        try {
            const result = instance.callMain(['-g', '/data']);
            if (result) {
                offline.setPlaying(false);
                showError('Could not start. Reload and select your original SPAE.PA.');
            }
        } catch (error) {
            offline.setPlaying(false);
            showError('Could not start. Reload and select your original SPAE.PA.', error);
        }
    });

    function syncVisibility() {
        if (running) instance._freeserf_web_set_hidden(Number(document.hidden));
    }

    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pagehide', () => {
        if (running) instance._freeserf_web_set_hidden(1);
    });
    window.addEventListener('pageshow', event => {
        // A cached page may have released its exclusive save-storage lock.
        if (event.persisted) window.location.reload();
        else syncVisibility();
    });

    window.addEventListener('beforeunload', event => {
        if (running) event.preventDefault();
    });

    async function importFiles(selected) {
        if (reading) return;
        const files = Array.from(selected);
        if (!files.length) return;
        const consent = keepOriginal.checked;
        if (files.some(file => !originalFileName.test(file.name))) {
            status.textContent = 'Choose a supported original file: SPAE.PA, SPAD.PA, SPAF.PA or SPAU.PA.';
            return;
        }
        if (consent && files.length !== 1) {
            status.textContent = 'Choose one original file to keep on this device.';
            return;
        }
        if (files.some(file => file.size > privateDataLimit)) {
            status.textContent = 'The selected original file exceeds the 64 MiB limit.';
            return;
        }
        if (consent && privateState !== 'missing' &&
            !window.confirm('Replace the stored original game data on this device? Saved games will be kept.')) {
            fileInput.value = '';
            return;
        }
        reading = true;
        chooseOriginal.disabled = true;
        forgetOriginal.disabled = true;
        upload.classList.remove('visible');
        let phase = 'read';
        status.textContent = 'Reading game data…';
        try {
            const entries = await Promise.all(files.map(async file => ({
                name: file.name.toUpperCase(),
                bytes: await file.arrayBuffer()
            })));
            phase = 'validate';
            status.textContent = 'Checking the archive with FreeSerf…';
            for (const { bytes } of entries) validateOriginal(instance, bytes);
            if (consent) {
                phase = 'store';
                status.textContent = 'Saving the verified original on this device…';
                await storePrivateData(entries[0]);
                reportPrivate('stored', 'Verified · ' + entries[0].name + ' · ' +
                    offline.quantity(entries[0].bytes.byteLength));
            }
            phase = 'load';
            for (const name of instance.FS.readdir('/data')) {
                if (originalFileName.test(name)) instance.FS.unlink('/data/' + name);
            }
            writeFiles('data', entries);
            showReady();
        } catch (error) {
            upload.classList.add('visible');
            showError(originalImportError(error, phase));
        } finally {
            fileInput.value = '';
            reading = false;
            chooseOriginal.disabled = false;
            forgetOriginal.disabled = privateState === 'missing';
            offline.showEstimate();
        }
    }

    function originalImportError(error, phase) {
        if (phase === 'read') return 'The selected file could not be read. Open Files and choose it again.';
        if (phase === 'load') return 'FreeSerf could not stage the verified file. Reload the app and try again.';
        if (error instanceof OriginalDataError) return error.message;
        if (error.name === 'QuotaExceededError') {
            return 'Device storage is full. Free space or uncheck the offline option to play from the file.';
        }
        if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
            return 'The browser blocked local storage. Check its permissions or use manual import.';
        }
        return 'The browser could not write the original file to local storage. Any previous copy was kept.';
    }

    chooseOriginal.addEventListener('click', () => {
        start.classList.remove('visible');
        keepOriginal.checked = false;
        upload.classList.add('visible');
        status.textContent = 'Choose an original game data file.';
        keepOriginal.focus();
    });

    forgetOriginal.addEventListener('click', async () => {
        if (!window.confirm('Remove the stored original game data from this device? Saved games and the application cache will be kept.')) return;
        forgetOriginal.disabled = true;
        try {
            await removePrivateData();
            reportPrivate('missing', 'No stored file. Choose SPAE.PA to prepare offline play.');
            offline.showEstimate();
        } catch {
            forgetOriginal.disabled = false;
            panelMessage('Could not remove the stored file. Try again.');
        }
    });

    function panelMessage(message) {
        document.getElementById('offlineMessage').textContent = message;
    }

    fileInput.addEventListener('change', () => importFiles(fileInput.files));
    upload.addEventListener('dragover', event => {
        event.preventDefault();
        upload.classList.add('dragover');
    });
    upload.addEventListener('dragleave', () => upload.classList.remove('dragover'));
    upload.addEventListener('drop', event => {
        event.preventDefault();
        upload.classList.remove('dragover');
        if (upload.classList.contains('visible')) importFiles(event.dataTransfer.files);
    });

    try {
        const hosted = document.body.hasAttribute('data-hosted');
        const [runtime, resources, data] = await Promise.all([
            createReleaseEngine({
                canvas,
                noInitialRun: true,
                print: message => console.log('[FreeSerf]', message),
                printErr: message => console.error('[FreeSerf]', message),
                onGameReady() {
                    showGameStatus = enableGameControls(instance, canvas, openSaveManager);
                    running = true;
                    syncVisibility();
                    overlay.classList.add('hidden');
                },
                openSaveManager() { queueMicrotask(openSaveManager); },
                onEngineSave(written) {
                    if (!written) {
                        showGameStatus?.('The game could not write its save file.');
                        return;
                    }
                    storage.flush().catch(error => showGameStatus?.(error.message));
                }
            }),
            hosted ? [] : fetchFiles('resources', ['settlers.ttf', 'button-advanced.png']),
            hosted ? [] : fetchFiles('data', ['SPAE.PA', 'SPAD.PA', 'SPAF.PA', 'SPAU.PA'])
        ]);
        instance = runtime;
        offline.set('engine', true, 'WebAssembly engine loaded.');
        instance.FS.mkdir('/data');
        instance.FS.mkdir('/resources');
        writeFiles('resources', resources);
        await prepareSaves();
        chooseOriginal.disabled = false;
        try {
            const original = await readPrivateData();
            if (original) {
                validateOriginal(instance, original.bytes);
                writeFiles('data', [original]);
                reportPrivate('stored', 'Verified · ' + original.name + ' · ' +
                    offline.quantity(original.bytes.byteLength));
                showReady();
                return;
            }
            reportPrivate('missing', 'No stored file. Choose SPAE.PA to prepare offline play.');
        } catch (error) {
            reportPrivate('unavailable', error instanceof OriginalDataError ? error.message :
                'Storage unavailable. Manual import is still available.');
        }
        if (data.length) {
            writeFiles('data', data);
            showReady();
        } else {
            spinner.hidden = true;
            status.textContent = 'Game data not found';
            upload.classList.add('visible');
        }
    } catch (error) {
        offline.set('engine', false, 'Unavailable. Reconnect to restore the application files.');
        showError('Could not load FreeSerf. Reconnect and reload the page.', error);
    }
})();
