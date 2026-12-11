// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../web/save-manager.js'), 'utf8');
const { saveFileName, describeSave, createSaveStorage, saveDirectory } =
    vm.runInNewContext(source +
        '\n({ saveFileName, describeSave, createSaveStorage, saveDirectory })', { TextDecoder });

function storageFixture(writable = true) {
    const files = new Map();
    let complete;
    const fs = {
        analyzePath: path => ({ exists: files.has(path) }),
        readdir: () => Array.from(files.keys()).map(path => path.split('/').pop()),
        lstat: () => ({ mode: 1 }),
        isFile: mode => mode === 1,
        stat: path => ({ ...files.get(path) }),
        readFile: path => files.get(path).bytes.slice(),
        writeFile: (path, bytes) => files.set(path, {
            bytes: bytes.slice(), mtime: new Date(1), atime: new Date(1)
        }),
        unlink: path => files.delete(path),
        utime: (path, atime, mtime) => {
            files.get(path).atime = new Date(atime);
            files.get(path).mtime = new Date(mtime);
        },
        syncfs: (populate, callback) => {
            assert.equal(populate, false);
            complete = callback;
        }
    };
    return {
        storage: createSaveStorage(fs, writable), files,
        add: (name, bytes) => fs.writeFile(saveDirectory + '/' + name, bytes),
        finish: error => complete(error)
    };
}

test('save names remain portable and cannot target the autosave or escape the directory', () => {
    assert.equal(saveFileName('  Café.save  '), 'Café.save');
    for (const name of ['../save', 'dir\\save', 'autosave', 'AUTOSAVE.save', 'NUL', '.hidden']) {
        assert.throws(() => saveFileName(name));
    }
    assert.equal(describeSave(Buffer.from('[game 0]\ngame_type = 0\nmission_level = 2\n')), 'Mission 3');
});

test('commit acknowledgment waits for IndexedDB', async () => {
    const { storage, finish } = storageFixture();
    let completed = false;
    const promise = storage.change([['Test.save', [1]]]).then(() => { completed = true; });
    await Promise.resolve();
    assert.equal(completed, false);
    finish(null);
    await promise;
    assert.equal(completed, true);
    assert.deepEqual(storage.read('Test.save'), [1]);
});

test('failed overwrite and failed rename restore the original bytes and timestamp', async () => {
    const { storage, files, add, finish } = storageFixture();
    add('Test.save', [1]);
    for (const entries of [
        [['Test.save', [2]]],
        [['Renamed.save', [1], new Date(1)], ['Test.save', null]]
    ]) {
        const promise = storage.change(entries);
        await Promise.resolve();
        finish(new Error('Quota exceeded'));
        await assert.rejects(promise, /browser storage/);
        assert.deepEqual(storage.read('Test.save'), [1]);
        assert.equal(+files.get(saveDirectory + '/Test.save').mtime, 1);
        assert.equal(files.has(saveDirectory + '/Renamed.save'), false);
    }
});

test('read-only storage leaves restored saves intact', async () => {
    const { storage, add } = storageFixture(false);
    add('Test.save', [1]);
    await assert.rejects(storage.change([['Test.save', null]]), /unavailable/);
    assert.deepEqual(storage.read('Test.save'), [1]);
});
