// SPDX-License-Identifier: GPL-3.0-or-later

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../web/mobile-controls.js'), 'utf8');
const { installTouchControls, pointerAction, gameRenderSize } = vm.runInNewContext(
    source + '\n({ installTouchControls, pointerAction, gameRenderSize })'
);

function setup() {
    const canvas = new EventTarget();
    const clicks = [];
    const zooms = [];
    let rect = { left: 10, top: 20, width: 400, height: 300 };
    canvas.getBoundingClientRect = () => rect;
    canvas.setPointerCapture = () => {};
    const reset = installTouchControls(canvas, (...args) => clicks.push(args),
        (...args) => zooms.push(args));

    function pointer(type, x, y, time, id = 1, pointerType = 'touch') {
        const event = new Event(type, { cancelable: true });
        Object.defineProperties(event, {
            pointerId: { value: id },
            pointerType: { value: pointerType },
            clientX: { value: x },
            clientY: { value: y },
            timeStamp: { value: time }
        });
        return canvas.dispatchEvent(event);
    }

    return { canvas, clicks, zooms, pointer, reset, resize: next => { rect = next; } };
}

test('tap tolerates small movements, maps coordinates, and leaves mouse events alone', () => {
    const { pointer, clicks, canvas } = setup();
    assert.equal(pointer('pointerdown', 210, 170, 100), false);
    pointer('pointermove', 212, 171, 121);
    pointer('pointerup', 210, 170, 145);
    assert.deepEqual(clicks, [[pointerAction.tap, 0.5, 0.5, 0, 0]]);
    assert.equal(pointer('pointerdown', 210, 170, 290, 1, 'mouse'), true);
    pointer('pointerup', 210, 170, 320, 1, 'mouse');
    assert.equal(clicks.length, 1);
    assert.equal(canvas.dispatchEvent(new Event('touchend', { cancelable: true })), false);
});

test('drag consumes the threshold and pans incrementally without a release click', () => {
    const { pointer, clicks } = setup();
    pointer('pointerdown', 110, 95, 100);
    pointer('pointermove', 116, 95, 115);
    assert.equal(clicks.length, 0);
    pointer('pointermove', 135, 95, 125);
    pointer('pointermove', 160, 95, 150);
    pointer('pointerup', 210, 95, 199);
    assert.deepEqual(clicks, [
        [pointerAction.panStart, 0.25, 0.25, 0, 0],
        [pointerAction.pan, 0.25, 0.25, 0.0625, 0],
        [pointerAction.pan, 0.25, 0.25, 0.125, 0]
    ]);
});

test('long press emits only the secondary action, and double tap uses the original action', () => {
    const { pointer, clicks } = setup();
    pointer('pointerdown', 110, 95, 100);
    pointer('pointerup', 110, 95, 620);
    pointer('pointerdown', 210, 170, 800);
    pointer('pointerup', 210, 170, 850);
    pointer('pointerdown', 210, 170, 1000);
    pointer('pointerup', 210, 170, 1050);
    assert.deepEqual(clicks.map(([action]) => action), [
        pointerAction.secondary, pointerAction.tap, pointerAction.tap, pointerAction.doubleTap
    ]);
});

test('pinch issues zoom steps and the remaining finger cannot pan or tap', () => {
    const { pointer, clicks, zooms } = setup();
    pointer('pointerdown', 110, 95, 100);
    pointer('pointerdown', 210, 95, 120, 2);
    pointer('pointermove', 223, 95, 140, 2);
    assert.deepEqual(zooms, []);
    pointer('pointermove', 235, 95, 160, 2);
    pointer('pointermove', 190, 95, 200, 2);
    pointer('pointerup', 190, 95, 205, 2);
    pointer('pointermove', 170, 95, 230);
    pointer('pointerup', 170, 95, 250);
    assert.deepEqual(zooms, [[1, 0.40625, 0.25], [-2, 0.35, 0.25]]);
    assert.deepEqual(clicks, []);
});

test('cancellation and resize suppress pending gestures and use the new canvas rect', () => {
    const { pointer, clicks, reset, resize } = setup();
    pointer('pointerdown', 110, 95, 100);
    pointer('pointercancel', 110, 95, 110);
    pointer('pointerup', 110, 95, 120);
    pointer('pointerdown', 110, 95, 140);
    reset();
    pointer('pointerup', 110, 95, 150);
    assert.deepEqual(clicks, []);
    resize({ left: 20, top: 10, width: 200, height: 150 });
    pointer('pointerdown', 120, 85, 200);
    pointer('pointerup', 120, 85, 220);
    assert.deepEqual(clicks, [[pointerAction.tap, 0.5, 0.5, 0, 0]]);
});


test('the mobile render size fits each stage aspect and keeps UI space', () => {
    for (const [width, height] of [[680, 330], [390, 560], [710, 230], [1440, 890]]) {
        const [frameWidth, frameHeight] = gameRenderSize(width, height);
        assert.ok(frameWidth >= 400 && frameWidth <= 1200);
        assert.ok(frameHeight >= 300 && frameHeight <= 1200);
        assert.ok(Math.abs(frameWidth / frameHeight - width / height) < 0.02);
    }
    for (const [width, height] of [[1400, 200], [100, 900], [800, 2000]]) {
        const [frameWidth, frameHeight] = gameRenderSize(width, height);
        assert.ok(frameWidth >= 400 && frameWidth <= 1200);
        assert.ok(frameHeight >= 300 && frameHeight <= 1200);
    }
});
