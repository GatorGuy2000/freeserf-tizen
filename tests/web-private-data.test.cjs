// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const FreeSerf = require('../web/FreeSerf.js');

// SDL registers browser targets even when no game is started.
globalThis.document = {};
globalThis.window = {};
const engine = FreeSerf({
    noInitialRun: true,
    locateFile: () => 'data:application/wasm;base64,' +
        readFileSync(path.join(__dirname, '../web/FreeSerf.wasm')).toString('base64')
});

function archive(compressed) {
    const header = compressed ? 4 : 8;
    const offset = header + 4000 * 8;
    const bytes = Buffer.alloc(offset + 804);
    const write = compressed ? bytes.writeUInt32BE.bind(bytes) : bytes.writeUInt32LE.bind(bytes);
    write(4000, header - 4);
    write(804, header + 8);
    write(offset, header + 12);
    bytes.writeUInt32BE(804, offset);
    for (let i = 1; i <= 200; i++) bytes.writeUInt32BE(800, offset + 4 * i);
    return bytes;
}

test('the real DOS loader reads the raw entry count after the prefix', async () => {
    const { FS, _freeserf_web_check_original: check } = await engine;
    const bytes = archive(false);
    const stage = '/tmp/freeserf-original.pa';
    FS.writeFile(stage, bytes);
    assert.equal(bytes.readUInt32LE(0), 0);
    assert.equal(check(), 1);
    FS.writeFile(stage, bytes.subarray(0, -1));
    assert.equal(check(), 0);
    FS.writeFile(stage, Buffer.from('Unrelated bytes'));
    assert.equal(check(), 0);
});

test('the real DOS loader verifies the optional TPWM wrapper', async () => {
    const { FS, _freeserf_web_check_original: check } = await engine;
    const bytes = archive(true);
    const packed = Buffer.alloc(6 + bytes.length / 8 * 9);
    packed.write('TPWM');
    packed.writeUInt16LE(bytes.length, 4);
    for (let i = 0; i < bytes.length; i += 8) {
        bytes.copy(packed, 7 + i / 8 * 9, i, i + 8);
    }
    const stage = '/tmp/freeserf-original.pa';
    FS.writeFile(stage, packed);
    assert.equal(check(), 1);
    FS.writeFile(stage, packed.subarray(0, -1));
    assert.equal(check(), 0);
});
