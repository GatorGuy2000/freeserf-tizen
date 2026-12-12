// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const { validateOriginal } = require('../web/private-data.js');

function syntheticArchive(littleEndian) {
    const offset = 4 + 4000 * 8;
    const bytes = new ArrayBuffer(offset + 804);
    const view = new DataView(bytes);
    view.setUint32(0, 4000, littleEndian);
    view.setUint32(12, 804, littleEndian);
    view.setUint32(16, offset, littleEndian);
    view.setUint32(offset, 804);
    for (let entry = 1; entry <= 200; entry++) view.setUint32(offset + 4 * entry, 800);
    return bytes;
}

test('validates a synthetic archive and rejects truncated offsets and missing headers', () => {
    const bytes = syntheticArchive(true);
    validateOriginal(bytes);
    assert.throws(() => validateOriginal(bytes.slice(0, -1)), /readable original/);
    assert.throws(() => validateOriginal(new ArrayBuffer(0)), /readable original/);
});

test('accepts a TPWM wrapped index and rejects malformed wrapper data', () => {
    const raw = new Uint8Array(syntheticArchive(false));
    const packed = new Uint8Array(6 + raw.length / 8 * 9);
    packed.set(Buffer.from('TPWM'));
    new DataView(packed.buffer).setUint16(4, raw.length, true);
    for (let i = 0; i < raw.length; i += 8) packed.set(raw.subarray(i, i + 8), 7 + i / 8 * 9);
    validateOriginal(packed.buffer);
    assert.throws(() => validateOriginal(packed.buffer.slice(0, -1)), /readable original/);
});
