// SPDX-License-Identifier: GPL-3.0-or-later

const saveDirectory = '/home/web_user/freeserf/saves';
const saveStage = '/tmp/freeserf-web.save';
const maxSaveSize = 16 * 1024 * 1024;

function saveFileName(name) {
    const stem = name.trim().normalize('NFC').replace(/\.save$/i, '');
    if (!stem || stem.length > 64 || /^[. ]|[. ]$|[\\/:*?"<>|\u0000-\u001f\u007f]/.test(stem) ||
        /^(autosave|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) {
        throw new Error('Use a name of up to 64 characters. Avoid reserved names such as Autosave and filename punctuation such as slashes.');
    }
    return stem + '.save';
}

function describeSave(bytes) {
    const text = new TextDecoder().decode(bytes);
    const section = text.match(/^\[game 0\]\s*\r?\n([^[]*)/m)?.[1];
    const type = /^\s*game_type\s*=\s*(\d+)/m.exec(section || '')?.[1];
    const field = type === '0' ? 'mission_level' : 'tutorial_level';
    const level = new RegExp('^\\s*' + field + '\\s*=\\s*(\\d+)', 'm').exec(section || '')?.[1];
    if (level !== undefined && (type === '0' || type === '1')) {
        return (type === '0' ? 'Mission ' : 'Tutorial ') + (Number(level) + 1);
    }
    return type === '2' || type === '3' ? 'Custom game' : '';
}

function createSaveStorage(fs, storageReady) {
    let pending = Promise.resolve();

    function sync() {
        if (!storageReady) throw new Error('Browser storage is unavailable. Changes cannot be saved.');
        return new Promise((resolve, reject) => {
            fs.syncfs(false, error => error
                ? reject(new Error('Could not write to browser storage. Check available space and try again.'))
                : resolve());
        });
    }

    function enqueue(work) {
        const next = pending.then(work);
        pending = next.catch(() => {});
        return next;
    }

    function path(name) {
        return saveDirectory + '/' + name;
    }

    function change(entries) {
        return enqueue(async () => {
            if (!storageReady) await sync();
            const previous = entries.map(([name]) => {
                const target = path(name);
                if (!fs.analyzePath(target).exists) return [target, null];
                const stat = fs.stat(target);
                return [target, fs.readFile(target), stat];
            });
            try {
                for (const [index, [name, bytes, mtime]] of entries.entries()) {
                    const target = path(name);
                    if (bytes === null) {
                        fs.unlink(target);
                    } else {
                        fs.writeFile(target, bytes);
                        const oldTime = previous[index][2]?.mtime;
                        const time = mtime || Math.max(Date.now(), oldTime ? +oldTime + 1 : 0);
                        fs.utime(target, +time, +time);
                    }
                }
                await sync();
            } catch (error) {
                for (const [target, bytes, stat] of previous) {
                    if (bytes === null) {
                        if (fs.analyzePath(target).exists) fs.unlink(target);
                    } else {
                        fs.writeFile(target, bytes);
                        fs.utime(target, +stat.atime, +stat.mtime);
                    }
                }
                throw error;
            }
        });
    }

    return {
        canWrite: () => storageReady,
        disableWrites() { storageReady = false; },
        flush: () => enqueue(sync),
        change,
        read: name => fs.readFile(path(name)),
        list: () => fs.readdir(saveDirectory)
            .filter(name => /\.save$/i.test(name) && fs.isFile(fs.lstat(path(name)).mode))
            .map(name => ({ name, time: fs.stat(path(name)).mtime }))
            .sort((a, b) => b.time - a.time || a.name.localeCompare(b.name))
    };
}

function downloadSave(filename, bytes) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function createSaveManager(instance, storage) {
    const dialog = document.getElementById('saveManager');
    const list = document.getElementById('saveList');
    const name = document.getElementById('saveName');
    const file = document.getElementById('saveImport');
    const details = document.getElementById('saveDetails');
    const status = document.getElementById('saveStatus');
    const fieldset = dialog.querySelector('fieldset');
    const renameForm = document.getElementById('renameSave');
    const renameName = document.getElementById('renameSaveName');
    const editName = document.getElementById('editSaveName');
    const visualViewport = window.visualViewport;
    let renameSource;

    function closeRename() {
        renameForm.hidden = true;
        renameSource = undefined;
    }

    function fitDialog() {
        if (!dialog.open || !visualViewport?.height) return;
        dialog.style.setProperty('--save-viewport-top', visualViewport.offsetTop + 'px');
        dialog.style.setProperty('--save-viewport-height', visualViewport.height + 'px');
    }
    visualViewport?.addEventListener('resize', fitDialog);
    visualViewport?.addEventListener('scroll', fitDialog);

    function refresh(selected) {
        const saves = storage.list();
        list.replaceChildren(...saves.map(save =>
            new Option(save.name.replace(/\.save$/i, ''), save.name)));
        if (saves.some(save => save.name === selected)) list.value = selected;
        const current = saves.find(save => save.name === list.value);
        for (const button of dialog.querySelectorAll('[data-requires-save]')) {
            button.disabled = !current ||
                (button === editName && /^autosave\.save$/i.test(current.name));
        }
        details.textContent = current ? [
            /^autosave\.save$/i.test(current.name) ? 'Autosave' : 'Manual save',
            current.time.toLocaleString(), describeSave(storage.read(current.name))
        ].filter(Boolean).join(' · ') : 'No saved games yet.';
    }

    function withStage(bytes, use) {
        const fs = instance.FS;
        try {
            if (bytes) fs.writeFile(saveStage, bytes);
            return use();
        } finally {
            if (fs.analyzePath(saveStage).exists) fs.unlink(saveStage);
        }
    }

    function targetName(value, allowOverwrite) {
        const filename = saveFileName(value);
        const collision = storage.list().find(save =>
            save.name.normalize('NFC').toLowerCase() === filename.toLowerCase());
        if (!collision) return filename;
        if (!allowOverwrite) throw new Error('A save with that name already exists.');
        return window.confirm('Overwrite “' + collision.name + '”?') ? collision.name : null;
    }

    async function validateImport(bytes) {
        // A parser trap must stay inside a separate engine instance.
        const validator = await createReleaseEngine({ noInitialRun: true });
        validator.FS.writeFile(saveStage, bytes);
        if (!validator._freeserf_web_read_save(0)) {
            throw new Error('This file is not a readable FreeSerf text save.');
        }
    }

    const actions = {
        async create() {
            const target = targetName(name.value, true);
            if (!target) return;
            const bytes = withStage(null, () => {
                if (!instance._freeserf_web_save()) throw new Error('Start or resume a game before saving.');
                return instance.FS.readFile(saveStage);
            });
            await storage.change([[target, bytes]]);
            refresh(target);
            return 'Saved to browser storage.';
        },
        async load() {
            if (!window.confirm('Load this save and replace the current game?')) return;
            const bytes = storage.read(list.value);
            await validateImport(bytes);
            const loaded = withStage(bytes, () => instance._freeserf_web_read_save(1));
            if (!loaded) throw new Error('Could not load this text save.');
            dialog.close();
        },
        async rename() {
            const current = renameSource;
            const selected = storage.list().find(save => save.name === current);
            if (!selected || /^autosave\.save$/i.test(current)) {
                throw new Error('Select a manual save to rename.');
            }
            if (saveFileName(renameName.value) === current) {
                closeRename();
                return 'The name is unchanged.';
            }
            const target = targetName(renameName.value, false);
            await storage.change([[target, storage.read(current), selected.time], [current, null]]);
            closeRename();
            refresh(target);
            return 'Renamed to “' + target + '”.';
        },
        async delete() {
            if (!window.confirm('Delete “' + list.value + '”?')) return;
            await storage.change([[list.value, null]]);
            refresh();
            return 'Save deleted.';
        },
        async export() {
            downloadSave(list.value, storage.read(list.value));
        },
        async import() {
            const selected = file.files[0];
            file.value = '';
            if (!selected || !selected.size || selected.size > maxSaveSize) {
                throw new Error('Choose a nonempty FreeSerf text save of 16 MB or less.');
            }
            const target = targetName(name.value || selected.name, true);
            if (!target) return;
            const bytes = new Uint8Array(await selected.arrayBuffer());
            await validateImport(bytes);
            await storage.change([[target, bytes]]);
            refresh(target);
            return 'Save imported to browser storage.';
        }
    };

    async function run(action) {
        if (fieldset.disabled) return;
        fieldset.disabled = true;
        status.textContent = '';
        try {
            status.textContent = await actions[action]() || '';
        } catch (error) {
            console.error(error);
            status.textContent = error instanceof Error
                ? error.message : 'The save operation failed.';
        } finally {
            fieldset.disabled = false;
            if (action === 'rename') {
                (renameForm.hidden ? editName : renameName).focus({ preventScroll: true });
            }
        }
    }

    editName.addEventListener('click', () => {
        renameSource = list.value;
        renameName.value = renameSource.replace(/\.save$/i, '');
        renameForm.hidden = false;
        renameName.focus();
        renameName.select();
    });
    renameForm.addEventListener('submit', event => {
        event.preventDefault();
        run('rename');
    });
    document.getElementById('cancelSaveRename').addEventListener('click', () => {
        closeRename();
        editName.focus();
    });
    list.addEventListener('change', () => {
        closeRename();
        refresh(list.value);
    });
    file.addEventListener('change', () => run('import'));
    dialog.addEventListener('click', event => {
        const action = event.target.closest('button')?.dataset.saveAction;
        if (action) {
            closeRename();
            run(action);
        }
    });
    dialog.addEventListener('cancel', event => {
        if (fieldset.disabled) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        closeRename();
        if (!dialog.open) instance.canvas.focus({ preventScroll: true });
    });
    return () => {
        if (dialog.open) return;
        status.textContent = storage.canWrite() ? '' :
            'Browser saves are read-only here. Check whether another tab has the game open.';
        name.value = '';
        refresh(list.value);
        dialog.showModal();
        fitDialog();
    };
}
