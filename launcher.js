// SPDX-License-Identifier: GPL-3.0-or-later

(async function launchFreeSerf() {
    const canvas = document.getElementById('canvas');
    const overlay = document.getElementById('loadingOverlay');
    const status = document.getElementById('statusText');
    const spinner = document.getElementById('spinner');
    const start = document.getElementById('startButton');
    const upload = document.getElementById('uploadArea');
    const fileInput = document.getElementById('fileInput');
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
    }

    start.addEventListener('click', () => {
        start.classList.remove('visible');
        status.textContent = 'Starting game…';
        canvas.focus({ preventScroll: true });
        try {
            const result = instance.callMain(['-g', '/data']);
            if (result) showError('Could not start. Reload and select your original SPAE.PA.');
        } catch (error) {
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
        const files = Array.from(selected).filter(file => /\.pa$/i.test(file.name));
        if (!files.length) {
            status.textContent = 'Select an original .PA game data file.';
            return;
        }

        upload.classList.remove('visible');
        status.textContent = 'Reading game data…';
        try {
            writeFiles('data', await Promise.all(files.map(async file => ({
                name: file.name.toUpperCase(),
                bytes: await file.arrayBuffer()
            }))));
            showReady();
        } catch (error) {
            fileInput.value = '';
            upload.classList.add('visible');
            showError('Could not read your file. Choose it again.', error);
        }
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
            FreeSerf({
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
        instance.FS.mkdir('/data');
        instance.FS.mkdir('/resources');
        writeFiles('resources', resources);
        await prepareSaves();
        if (data.length) {
            writeFiles('data', data);
            showReady();
        } else {
            spinner.hidden = true;
            status.textContent = 'Game data not found';
            upload.classList.add('visible');
        }
    } catch (error) {
        showError('Could not load FreeSerf. Reload the page and try again.', error);
    }
})();
