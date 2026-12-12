// SPDX-License-Identifier: GPL-3.0-or-later
/* The packager prepends the content-addressed RELEASE inventory. */
/* global RELEASE */

const scope = self.registration.scope;
const cachePrefix = 'serf-city-shell:' + scope;
const cacheName = cachePrefix + RELEASE.id;
const marker = new URL('.offline-complete', scope).href;
const indexURL = new URL('index.html', scope).href;
const resources = new Map(RELEASE.files.map(file => [new URL(file.path, scope).href, file]));

async function matches(response, file) {
    if (!response?.ok || response.redirected) return false;
    if (file.path.endsWith('.wasm') &&
        response.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/wasm') return false;
    const bytes = await response.clone().arrayBuffer();
    if (bytes.byteLength !== file.size) return false;
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('') === file.hash;
}

async function cacheStatus(cache) {
    if (!(await cache.match(marker))) return false;
    const checked = await Promise.all(Array.from(resources, async ([url, file]) =>
        matches(await cache.match(url), file)));
    return checked.every(Boolean);
}

async function download(url, file) {
    // Static hosts may redirect index.html to the canonical directory URL.
    const response = await fetch(url === indexURL ? scope : url, { cache: 'no-store', redirect: 'error' });
    if (!(await matches(response, file))) throw new Error('Invalid offline resource: ' + file.path);
    return response;
}

self.addEventListener('install', event => event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    if (await cacheStatus(cache)) return;
    try {
        // Serial writes keep an interrupted installation from leaving late writes after cleanup.
        for (const [url, file] of resources) await cache.put(url, await download(url, file));
        await cache.put(marker, new Response(String(Date.now())));
    } catch (error) {
        await caches.delete(cacheName);
        throw error;
    }
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
    // Keep the current build and the most recently completed predecessor.
    // A failed install never reaches activation. Do not touch other caches or IndexedDB.
    const older = [];
    for (const name of await caches.keys()) {
        if (!name.startsWith(cachePrefix) || name === cacheName) continue;
        const completion = await (await caches.open(name)).match(marker);
        older.push({ name, completed: completion ? Number(await completion.text()) : 0 });
    }
    older.sort((a, b) => b.completed - a.completed);
    await Promise.all(older.filter((entry, index) => !entry.completed || index > 0)
        .map(entry => caches.delete(entry.name)));
})()));

function recovery() {
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Serf City Offline</title>
<body><h1>Application files unavailable</h1>
<p>Reconnect to the internet and reload Serf City to restore the application files.
If reload fails while online, close every Serf City window and reopen it.</p>
<p>Your private game data and saves are stored separately.</p><a href="./">Try again</a></body></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function serve(url, navigation) {
    const file = resources.get(url);
    try {
        const cache = await caches.open(cacheName);
        const cached = await cache.match(url);
        if (await matches(cached, file)) return cached;
        const response = await download(url, file);
        await cache.put(url, response.clone());
        if (!(await cache.match(marker))) {
            const present = await Promise.all(Array.from(resources, async ([key, asset]) =>
                matches(await cache.match(key), asset)));
            if (present.every(Boolean)) await cache.put(marker, new Response(String(Date.now())));
        }
        return response;
    } catch {
        return navigation ? recovery() : new Response('Application resource unavailable', { status: 503 });
    }
}

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    url.search = '';
    if (request.mode === 'navigate' && (url.href === scope || url.href === indexURL)) {
        event.respondWith(serve(indexURL, true));
    } else if (resources.has(url.href)) {
        event.respondWith(serve(url.href, false));
    }
});

self.addEventListener('message', event => {
    const port = event.ports[0];
    if (!port || !event.source?.url.startsWith(scope)) return;
    if (event.data === 'verify-shell') {
        event.waitUntil((async () => {
            try {
                const cache = await caches.open(cacheName);
                // Repair evicted files online, but never substitute bytes from a different release.
                for (const [url, file] of resources) {
                    if (!(await matches(await cache.match(url), file))) {
                        await cache.put(url, await download(url, file));
                    }
                }
                if (!(await cache.match(marker))) {
                    await cache.put(marker, new Response(String(Date.now())));
                }
                port.postMessage({ complete: true, bytes: RELEASE.files.reduce((sum, file) => sum + file.size, 0) });
            } catch {
                port.postMessage({ complete: false });
            }
        })());
    } else if (event.data === 'apply-update') {
        event.waitUntil((async () => {
            try {
                const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                if (windows.some(client => client.id !== event.source.id && client.url.startsWith(scope))) {
                    port.postMessage({ blocked: true });
                    return;
                }
                if (!(await cacheStatus(await caches.open(cacheName)))) throw new Error('Update incomplete');
                await self.skipWaiting();
                port.postMessage({ applied: true });
            } catch {
                port.postMessage({ applied: false });
            }
        })());
    }
});
