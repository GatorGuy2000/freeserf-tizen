// SPDX-License-Identifier: GPL-3.0-or-later
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const web = path.join(__dirname, '../web');
const base = new URL('https://example.github.io/freeserf-tizen/');
const manifest = JSON.parse(fs.readFileSync(path.join(web, 'manifest.webmanifest')));

test('manifest uses a stable scoped identity in the GitHub Pages subdirectory', () => {
    assert.equal(manifest.name, 'Serf City Mobile');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.orientation, 'any');
    for (const key of ['id', 'scope', 'start_url']) {
        assert.equal(new URL(manifest[key], base).href, base.href);
    }
    assert.deepEqual(manifest.icons.map(icon => icon.purpose), ['any', 'any', 'maskable']);
    for (const icon of [...manifest.icons, { src: 'icons/apple-touch.png', sizes: '180x180' },
        { src: 'icons/favicon.png', sizes: '32x32' }]) {
        assert.ok(new URL(icon.src, base).href.startsWith(base.href));
        const png = fs.readFileSync(path.join(web, icon.src));
        assert.equal(png.toString('ascii', 12, 16), 'IHDR');
        assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes);
    }
});

test('browser guidance is opt-in and hidden in standard or iOS standalone mode', () => {
    const source = fs.readFileSync(path.join(web, 'pwa.js'), 'utf8');
    for (const [match, iOS] of [[false, false], [true, false], [false, true]]) {
        const help = {};
        let standalone;
        vm.runInNewContext(source, {
            matchMedia: () => ({ matches: match, addEventListener() {} }),
            window: { addEventListener() {} },
            document: {
                getElementById: () => help,
                body: { classList: { toggle: (name, enabled) => {
                    assert.equal(name, 'standalone');
                    standalone = enabled;
                } } }
            },
            navigator: { standalone: iOS },
            location: { protocol: 'https:' },
        });
        assert.equal(standalone, match || iOS);
        assert.equal(help.hidden, standalone);
    }
});
