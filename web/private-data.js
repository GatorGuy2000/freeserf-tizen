// SPDX-License-Identifier: GPL-3.0-or-later

const privateDataLimit = 64 * 1024 * 1024;
const privateDataError = 'That file does not look like readable original SPAE.PA game data.';

function unpackOriginal(bytes) {
    const input = new Uint8Array(bytes);
    if (input.length < 8 || String.fromCharCode(...input.subarray(0, 4)) !== 'TPWM') {
        return new DataView(bytes);
    }
    // Match the DOS reader's optional TPWM wrapper and bounded 16-bit output length.
    const output = new Uint8Array(new DataView(bytes).getUint16(4, true));
    let source = 6;
    let target = 0;
    while (source < input.length) {
        const flags = input[source++];
        for (let bit = 0x80; bit; bit >>= 1) {
            if (source >= input.length || target >= output.length) throw new Error(privateDataError);
            if (flags & bit) {
                const code = input[source++];
                if (source >= input.length) throw new Error(privateDataError);
                const distance = ((code & 0xf0) << 4) | input[source++];
                const length = (code & 0xf) + 3;
                if (distance < length || distance > target || target + length > output.length) {
                    throw new Error(privateDataError);
                }
                output.set(output.subarray(target - distance, target - distance + length), target);
                target += length;
            } else {
                output[target++] = input[source++];
            }
        }
    }
    if (target !== output.length) throw new Error(privateDataError);
    return new DataView(output.buffer);
}

function validateOriginal(bytes) {
    if (bytes.byteLength < 4 || bytes.byteLength > privateDataLimit) throw new Error(privateDataError);
    const data = unpackOriginal(bytes);
    if (data.byteLength < 4) throw new Error(privateDataError);
    // TPWM outputs a big-endian Buffer in the original parser. Raw DOS archives are little-endian.
    const littleEndian = data.buffer === bytes;
    const count = data.getUint32(0, littleEndian);
    const tableEnd = 4 + count * 8;
    if (count < 3767 || tableEnd > data.byteLength) throw new Error(privateDataError);
    for (let at = 4; at < tableEnd; at += 8) {
        const size = data.getUint32(at, littleEndian);
        const offset = data.getUint32(at + 4, littleEndian);
        if (offset && (offset < tableEnd || offset + size > data.byteLength)) {
            throw new Error(privateDataError);
        }
    }
    // Entry 2 is the animation table, whose length and 200 offsets are big-endian.
    const size = data.getUint32(12, littleEndian);
    const offset = data.getUint32(16, littleEndian);
    if (!offset || size < 804 || data.getUint32(offset) !== size) throw new Error(privateDataError);
    for (let at = offset + 4; at < offset + 804; at += 4) {
        const animation = data.getUint32(at);
        if (animation < 800 || animation > size - 4) throw new Error(privateDataError);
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
            const result = operation(tx.objectStore('original'));
            tx.oncomplete = () => resolve(result.result);
            tx.onabort = () => reject(tx.error || result.error || new Error('Storage transaction canceled.'));
        });
    } finally {
        db.close();
    }
}

async function readPrivateData() {
    const record = await accessPrivateData('readonly', store => store.get('SPAE.PA'));
    if (!record) return null;
    if (!(record.bytes instanceof ArrayBuffer) || record.bytes.byteLength > privateDataLimit ||
        record.digest !== await privateDataDigest(record.bytes)) {
        throw new Error('The stored original file failed its integrity check. Select a new copy.');
    }
    validateOriginal(record.bytes);
    return record.bytes;
}

async function storePrivateData(bytes) {
    validateOriginal(bytes);
    const digest = await privateDataDigest(bytes);
    await accessPrivateData('readwrite', store => store.put({ bytes, digest }, 'SPAE.PA'));
}

function removePrivateData() {
    return accessPrivateData('readwrite', store => store.delete('SPAE.PA'));
}

if (typeof module !== 'undefined') module.exports = { validateOriginal };
