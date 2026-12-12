// SPDX-License-Identifier: GPL-3.0-or-later

async function createReleaseEngine(options) {
    const integrity = document.querySelector('meta[name="wasm-integrity"]')?.content;
    if (!integrity) return FreeSerf(options);
    const assets = document.querySelector('meta[name="application-assets"]')?.content ?? '';
    const response = await fetch(assets + 'FreeSerf.wasm', { integrity });
    if (!response.ok) throw new Error('The application engine is unavailable.');
    const module = await WebAssembly.compile(await response.arrayBuffer());
    return FreeSerf({
        ...options,
        instantiateWasm(imports, receive) {
            const instance = new WebAssembly.Instance(module, imports);
            receive(instance, module);
            return instance.exports;
        }
    });
}

function setupOfflineLauncher(panel) {
    const state = { engine: false, shell: false, data: false, saves: false };
    const status = panel.querySelector('#offlineReady');
    const formStatus = panel.querySelector('#offlineMessage');
    const check = panel.querySelector('#offlineCheck');
    const update = panel.querySelector('#offlineUpdate');
    const refresh = panel.querySelector('#offlineReload');
    const diagnostics = panel.querySelector('#offlineDiagnostics');
    const revision = document.querySelector('meta[name="application-revision"]')?.content;
    let registration;
    let gameStarting = false;

    const quantity = bytes => (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
    function set(key, success, message) {
        state[key] = success;
        panel.querySelector('[data-offline="' + key + '"]').textContent = message;
        status.textContent = Object.values(state).every(Boolean)
            ? 'Ready for offline play on this device.'
            : 'Offline setup is incomplete.';
    }

    function ask(worker, command) {
        return new Promise((resolve, reject) => {
            const channel = new MessageChannel();
            const timeout = setTimeout(() => {
                channel.port1.close();
                reject(new Error('The offline check timed out.'));
            }, 20000);
            channel.port1.onmessage = event => {
                clearTimeout(timeout);
                channel.port1.close();
                resolve(event.data);
            };
            worker.postMessage(command, [channel.port2]);
        });
    }

    async function showEstimate() {
        const output = panel.querySelector('#offlineEstimate');
        try {
            const estimate = await navigator.storage?.estimate?.();
            const persistent = await navigator.storage?.persisted?.();
            const capacity = estimate ? quantity(estimate.usage) + ' used of about ' +
                quantity(estimate.quota) + '. ' : '';
            output.textContent = capacity + (persistent === undefined ? 'Persistence status unavailable.'
                : persistent ? 'Browser granted persistent storage.' : 'Browser-managed storage can be evicted.');
        } catch {
            output.textContent = 'Storage estimate unavailable.';
        }
    }

    async function verify() {
        if (!navigator.serviceWorker?.controller) {
            set('shell', false, registration?.active ? 'Cached setup available. Reload to verify.' :
                'Preparing the application cache. Stay online.');
            refresh.hidden = !registration?.active;
            return;
        }
        try {
            const result = await ask(navigator.serviceWorker.controller, 'verify-shell');
            set('shell', result.complete, result.complete ? 'Verified · ' + quantity(result.bytes) :
                'Files missing or incomplete. Reconnect and check again.');
        } catch {
            set('shell', false, 'Could not verify. Reconnect and check again.');
        }
    }

    function showDiagnostics(report) {
        const installed = revision ? 'Launcher ' + revision.slice(0, 12) + '.' : '';
        if (!report) {
            diagnostics.textContent = installed || 'No packaged revision.';
            return;
        }
        const update = report.revision ? 'Release ' + report.revision.slice(0, 12) + '.' : '';
        const progress = Number.isInteger(report.verified) ?
            report.verified + '/' + report.total + ' resources verified.' : '';
        const failure = [report.file, report.http ? 'HTTP ' + report.http : '',
            report.message].filter(Boolean).join(' · ');
        diagnostics.textContent = [installed, update, report.stage + '.', progress, failure]
            .filter(Boolean).join(' ');
    }

    async function loadDiagnostics() {
        try {
            const scope = registration?.scope ?? new URL('./', location.href).href;
            const cache = await caches.open('serf-city-update:' + scope);
            const result = await cache.match(new URL('.update-status', scope).href);
            if (result) showDiagnostics(await result.json());
        } catch {}
    }

    function showUpdate() {
        update.hidden = !registration?.waiting;
        panel.querySelector('#offlineUpdateStatus').textContent = registration?.waiting
            ? 'Update downloaded and verified.' : 'No downloaded update.';
    }

    function watch(worker) {
        const stateChange = () => {
            if (worker.state === 'installing') {
                panel.querySelector('#offlineUpdateStatus').textContent = 'Downloading and verifying update.';
                set('shell', state.shell, state.shell ? 'Current application cache verified.' : 'Downloading application files.');
            }
            if (worker.state === 'installed' || worker.state === 'activated') {
                showUpdate();
                if (!navigator.serviceWorker.controller && worker.state === 'activated') {
                    refresh.hidden = false;
                    set('shell', false, 'Files downloaded. Reload to verify offline readiness.');
                }
            } else if (worker.state === 'redundant') {
                panel.querySelector('#offlineUpdateStatus').textContent =
                    'Download did not complete. See the update diagnostics and try again.';
                loadDiagnostics();
            }
        };
        worker.addEventListener('statechange', stateChange);
        stateChange();
    }

    function showNetwork() {
        panel.querySelector('#offlineNetwork').textContent = navigator.onLine
            ? 'Browser reports a connection.' : 'Browser reports offline.';
    }

    async function initialize() {
        showNetwork();
        showEstimate();
        showDiagnostics();
        if (!document.body.hasAttribute('data-hosted') || !navigator.serviceWorker) {
            set('shell', false, 'Install the hosted HTTPS build to prepare for offline play.');
            check.disabled = true;
            return;
        }
        // A cold offline launch already has a controller. Do not make the
        // readiness check wait for a network-dependent registration refresh.
        if (navigator.serviceWorker.controller) await verify();
        try {
            registration = await navigator.serviceWorker.getRegistration() ||
                await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
            navigator.serviceWorker.addEventListener('message', event => {
                if (event.data?.offlineUpdate) showDiagnostics(event.data.offlineUpdate);
            });
            loadDiagnostics();
            registration.addEventListener('updatefound', () => {
                if (registration.installing) watch(registration.installing);
            });
            showUpdate();
            if (registration.installing) watch(registration.installing);
            if (!navigator.serviceWorker.controller) await verify();
        } catch {
            if (!navigator.serviceWorker.controller) {
                set('shell', false, 'Offline setup could not start. Reconnect and reload.');
            }
        }
    }

    check.addEventListener('click', async () => {
        check.disabled = true;
        formStatus.textContent = '';
        await verify();
        try {
            await registration?.update();
            showUpdate();
        } catch {
            formStatus.textContent = 'Update check unavailable. Try again when online.';
        }
        await showEstimate();
        check.disabled = false;
    });
    refresh.addEventListener('click', () => { if (!gameStarting) location.reload(); });
    update.addEventListener('click', async () => {
        if (gameStarting || !registration?.waiting || !window.confirm(
            'Install the verified update and reload? Close any other Serf City windows first.')) return;
        update.disabled = true;
        panel.closest('main').querySelector('#startButton').disabled = true;
        try {
            const replacement = registration.waiting;
            const result = await ask(replacement, 'apply-update');
            if (result.applied) {
                // Wait until the replacement actually controls this window.
                if (navigator.serviceWorker.controller === replacement) location.reload();
                else navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
                return;
            }
            formStatus.textContent = result.blocked ? 'Close other Serf City windows, then try again.'
                : 'The update is incomplete. The current version is still available.';
        } catch {
            formStatus.textContent = 'Update could not be applied. Try again when online.';
        }
        update.disabled = false;
        panel.closest('main').querySelector('#startButton').disabled = false;
    });
    panel.querySelector('#offlinePersist').addEventListener('click', async () => {
        try {
            formStatus.textContent = !navigator.storage?.persist ? 'This browser does not offer persistent storage.'
                : await navigator.storage.persist() ? 'Browser granted persistent storage.'
                : 'Browser did not grant persistent storage. Keep exported save backups.';
        } catch {
            formStatus.textContent = 'A persistent storage request could not be completed.';
        }
        await showEstimate();
    });

    window.addEventListener('online', showNetwork);
    window.addEventListener('offline', showNetwork);
    initialize();
    return { set, quantity, showEstimate, setPlaying(value) { gameStarting = value; panel.hidden = value; } };
}
