// SPDX-License-Identifier: GPL-3.0-or-later
/* The packager prepends the content-addressed RELEASE inventory. */
/* global RELEASE, LEGACY, RECOVERY_PAGE */

const scope = self.registration.scope;
const cachePrefix = 'serf-city-shell:' + scope;
const cacheName = cachePrefix + RELEASE.id;
const marker = new URL('.offline-complete', scope).href;
const indexURL = new URL('index.html', scope).href;
const inventory = files => new Map(files.map(file => [new URL(file.path, scope).href, file]));
const resources = inventory(RELEASE.files);
const assetBase = new URL(RELEASE.assetRoot, scope).href;
const previousURL = new URL('previous/', scope).href;
const previousResources = LEGACY ? inventory(LEGACY.files) : null;

const diagnosticCache = 'serf-city-update:' + scope;
const diagnosticURL = new URL('.update-status', scope).href;

function mismatch(message, status, kind) {
    const error = new Error(message);
    error.status = status;
    error.kind = kind;
    return error;
}

async function verifyResponse(response, file) {
    if (!response) throw mismatch('Resource missing from cache.', null, 'missing');
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
        throw mismatch('Unexpected resource redirect.', response.status || null, 'redirect');
    }
    if (!response.ok) throw mismatch('Server rejected the resource request.', response.status, 'http');
    if (file.path.endsWith('.wasm') &&
        response.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/wasm') {
        throw mismatch('Unexpected WebAssembly Content-Type.', response.status, 'integrity');
    }
    const bytes = await response.clone().arrayBuffer();
    if (bytes.byteLength !== file.size) {
        throw mismatch('Resource length differs from the release inventory.', response.status, 'integrity');
    }
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    if (Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('') !== file.hash) {
        throw mismatch('Resource SHA-256 differs from the release inventory.', response.status, 'integrity');
    }
}

async function matches(response, file) {
    try {
        await verifyResponse(response, file);
        return true;
    } catch {
        return false;
    }
}

async function report(stage, verified, file, error) {
    const status = { revision: RELEASE.revision, stage, verified, total: resources.size,
        file: file?.path, kind: error?.kind, http: error?.status, message: error?.message };
    // Keep only the latest local report. Failure to report must not block installation.
    try {
        const cache = await caches.open(diagnosticCache);
        await cache.put(diagnosticURL, new Response(JSON.stringify(status)));
    } catch {}
    try {
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of clients) {
            if (client.url.startsWith(scope)) client.postMessage({ offlineUpdate: status });
        }
    } catch {}
}

async function cacheStatus(cache, files = resources) {
    if (!(await cache.match(marker))) return false;
    const checked = await Promise.all(Array.from(files, async ([url, file]) =>
        matches(await cache.match(url), file)));
    return checked.every(Boolean);
}

async function verifiedPrevious() {
    if (!LEGACY || !(await caches.has(cachePrefix + LEGACY.id))) return null;
    const cache = await caches.open(cachePrefix + LEGACY.id);
    return await cacheStatus(cache, previousResources) ? cache : null;
}

async function download(file) {
    // Directory URLs avoid the static host's index.html redirect. Each
    // resource is namespaced by its inventory, independently of edge caches.
    const url = new URL(file.download || file.path, assetBase);
    let response;
    try {
        response = await fetch(url, { cache: 'no-store', redirect: 'manual' });
    } catch {
        throw mismatch('Network request did not complete.', null, 'network');
    }
    if (response.type === 'opaqueredirect') {
        throw mismatch('Unexpected resource redirect.', null, 'redirect');
    }
    await verifyResponse(response, file);
    // Serve the cached bytes at their public app URLs, including navigation.
    return new Response(response.body, { headers: {
        'Content-Type': file.path === 'index.html' ? 'text/html; charset=utf-8' :
            response.headers.get('Content-Type') || 'application/octet-stream'
    } });
}

self.addEventListener('install', event => event.waitUntil((async () => {
    let verified = 0;
    let current;
    let cache;
    await report('downloading', verified);
    try {
        cache = await caches.has(cacheName) ? await caches.open(cacheName) : null;
        if (!cache || !(await cacheStatus(cache))) {
            // The original installed v0.5 launcher can activate a worker using
            // its existing message. Keep its verified shell and move network
            // recovery to the foreground to avoid install-time download failure.
            if (self.registration.active && await verifiedPrevious()) {
                await report('foreground recovery available', 0);
                return;
            }
            cache ??= await caches.open(cacheName);
            // Serial writes mean aborted installs leave no late pending writes.
            for (const [url, file] of resources) {
                current = file;
                await cache.put(url, await download(file));
                verified++;
                await report('downloading', verified);
            }
            current = undefined;
            await cache.put(marker, new Response(String(Date.now())));
        }
        await report('verified', resources.size);
    } catch (error) {
        await report('install failed', verified, current,
            error.kind ? error : mismatch('Could not write the application cache.', null, 'storage'));
        if (cache) await caches.delete(cacheName);
        throw error;
    }
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
    // Keep the current build and the most recently completed predecessor.
    // A failed install never reaches activation. Do not touch other caches or IndexedDB.
    if (!(await (await caches.open(cacheName)).match(marker))) {
        await report('foreground recovery active', 0);
        return;
    }
    const older = [];
    for (const name of await caches.keys()) {
        if (!name.startsWith(cachePrefix) || name === cacheName) continue;
        const completion = await (await caches.open(name)).match(marker);
        older.push({ name, completed: completion ? Number(await completion.text()) : 0 });
    }
    older.sort((a, b) => b.completed - a.completed);
    await Promise.all(older.filter((entry, index) => !entry.completed || index > 0)
        .map(entry => caches.delete(entry.name)));
    await report('active', resources.size);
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

async function previous(url) {
    const key = url === previousURL ? indexURL : new URL(url.slice(previousURL.length), scope).href;
    const file = previousResources?.get(key);
    const cache = LEGACY && await caches.open(cachePrefix + LEGACY.id);
    const saved = file && await cache.match(key);
    if (!file || !(await matches(saved, file))) {
        return new Response('Verified previous file unavailable.', { status: 503 });
    }
    if (key !== indexURL) return saved;
    // Keep the old shell's assets separate even if another window repairs v0.5.1.
    const html = (await saved.text()).replace('<head>', '<head><base href="' + previousURL + '">');
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function navigate() {
    const cache = await caches.open(cacheName);
    if (!(await cache.match(marker)) && await verifiedPrevious()) {
        return new Response(RECOVERY_PAGE, {
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
    }
    return serve(indexURL, true);
}

async function serve(url, navigation) {
    const file = resources.get(url);
    try {
        const cache = await caches.open(cacheName);
        const cached = await cache.match(url);
        if (await matches(cached, file)) return cached;
        const response = await download(file);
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
    if (request.method !== 'GET' || request.headers.has('X-Serf-Recovery')) return;
    const url = new URL(request.url);
    url.search = '';
    if (LEGACY && url.href.startsWith(previousURL)) {
        event.respondWith(previous(url.href));
    } else if (request.mode === 'navigate' && (url.href === scope || url.href === indexURL)) {
        event.respondWith(navigate());
    } else if (url.href.startsWith(assetBase)) {
        const canonical = new URL(url.href.slice(assetBase.length), scope).href;
        if (resources.has(canonical)) event.respondWith(serve(canonical, false));
    } else if (resources.has(url.href)) {
        event.respondWith(serve(url.href, false));
    }
});

self.addEventListener('message', event => {
    const port = event.ports[0];
    if (!port || !event.source?.url.startsWith(scope)) return;
    if (event.data === 'recovery-revision') {
        port.postMessage({ revision: RELEASE.revision });
    } else if (event.data === 'verify-shell') {
        event.waitUntil((async () => {
            try {
                const cache = await caches.open(cacheName);
                // Repair evicted files online, but never substitute bytes from a different release.
                for (const [url, file] of resources) {
                    if (!(await matches(await cache.match(url), file))) {
                        await cache.put(url, await download(file));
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
                if (!(await cacheStatus(await caches.open(cacheName))) && !(await verifiedPrevious())) {
                    throw new Error('Update incomplete');
                }
                await self.skipWaiting();
                port.postMessage({ applied: true });
            } catch {
                await report('activation failed', 0, undefined,
                    mismatch('The waiting update could not be activated or its cache is incomplete.', null, 'activation'));
                port.postMessage({ applied: false });
            }
        })());
    }
});
