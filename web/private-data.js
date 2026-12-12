// SPDX-License-Identifier: GPL-3.0-or-later

const privateDataLimit = 64 * 1024 * 1024;
const originalFileName = /^spa[edfu]\.pa$/i;
const originalKey = 'SPAE.PA';
const originalStage = '/tmp/freeserf-original.pa';

class OriginalDataError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

function validateOriginal(instance, bytes) {
    if (!bytes.byteLength || bytes.byteLength > privateDataLimit) {
        throw new OriginalDataError('archive', 'The original file is empty or exceeds the 64 MiB limit.');
    }

    const { FS } = instance;
    let result;
    try {
        FS.writeFile(originalStage, new Uint8Array(bytes));
        result = instance._freeserf_web_check_original();
    } catch {
        result = -1;
    } finally {
        if (FS.analyzePath(originalStage).exists) FS.unlink(originalStage);
    }
    if (result === 0) {
        throw new OriginalDataError('archive', 'FreeSerf could not read the original archive. It may be unsupported, invalid or incomplete.');
    }
    if (result !== 1) {
        throw new OriginalDataError('engine', 'FreeSerf could not complete the archive check. Reload the app and try again.');
    }
}

async function privateDataDigest(bytes) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function accessPrivateData(mode, operation) {
    const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('serf-city-private-data', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('original');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction('original', mode);
            const getResult = operation(tx.objectStore('original'), tx);
            tx.oncomplete = () => resolve(getResult());
            tx.onabort = () => reject(tx.error || new OriginalDataError('write', 'The browser canceled the original-data transaction.'));
        });
    } finally {
        db.close();
    }
}

async function readPrivateData() {
    const record = await accessPrivateData('readonly', store => {
        const request = store.get(originalKey);
        return () => request.result;
    });
    if (!record) return null;
    const name = record.name ?? originalKey; // An existing v0.5 record has no name.
    if (!originalFileName.test(name) || !(record.bytes instanceof ArrayBuffer) ||
        record.bytes.byteLength > privateDataLimit ||
        record.digest !== await privateDataDigest(record.bytes)) {
        throw new OriginalDataError('integrity', 'The stored original failed its integrity check. Select a new copy.');
    }
    return { name, bytes: record.bytes };
}

async function storePrivateData({ name, bytes }) {
    const digest = await privateDataDigest(bytes);
    const original = new Uint8Array(bytes);
    let mismatch = false;
    try {
        await accessPrivateData('readwrite', (store, tx) => {
            store.put({ name, bytes, digest }, originalKey);
            const readback = store.get(originalKey);
            readback.onsuccess = () => {
                const saved = readback.result;
                if (saved?.name === name && saved.digest === digest &&
                    saved.bytes instanceof ArrayBuffer && saved.bytes.byteLength === bytes.byteLength &&
                    new Uint8Array(saved.bytes).every((byte, i) => byte === original[i])) return;
                mismatch = true;
                tx.abort();
            };
            return () => undefined;
        });
    } catch (error) {
        if (mismatch) {
            throw new OriginalDataError('integrity', 'The stored copy could not be verified. Any previous copy was kept.');
        }
        throw error;
    }
}

function removePrivateData() {
    return accessPrivateData('readwrite', store => {
        store.delete(originalKey);
        return () => undefined;
    });
}
